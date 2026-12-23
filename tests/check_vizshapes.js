"use strict";
// check_vizshapes.py's node half (audit 2026-11-20): loads the REAL static/vizset.js, vizshapes.js, vizflow.js and
// vizmesh.js (in the page's order) into one context with a stand-in canvas and WebGL (calls that do nothing), builds
// VizFlow and VizMesh, and draws every shape VIZ_NAMES names straight from their SHAPES lists (no frame drawn, no
// GPU): each Waves shape over the mesh's whole grid, each Flow shape for a moment of music. Every one has to give
// geometry: numbers, not NaN, and not all in one spot. The only change to the files as loaded is one line before
// each one's closing `return { draw, ...` that hands its SHAPES out (the line is looked for; not found is a failure).
// Prints JSON: {"ok": bool, "problems": [...], "waves": n, "flow": n}.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const STATIC = path.join(__dirname, "..", "static");
const problems = [];

// ---------------------------------------------------------------- the stand-in page
const glStub = new Proxy(function () {}, {
  get(_, k) {
    if (k === Symbol.toPrimitive) return () => 0;
    if (typeof k === "string" && /^[A-Z_0-9]+$/.test(k)) return 1;   // (gl.VERTEX_SHADER and the like)
    if (k === "isContextLost") return () => false;
    if (k === "getShaderParameter" || k === "getProgramParameter") return () => true;
    if (k === "getAttribLocation") return () => 0;
    if (k === "drawingBufferWidth" || k === "drawingBufferHeight") return 360;
    return glStub;
  },
  apply() { return glStub; },
});
const ctx2d = new Proxy({}, { get: (_, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "getImageData" ? () => ({ data: new Uint8ClampedArray(4) }) : () => {}), set: () => true });
const canvas = () => ({ width: 640, height: 360, style: {}, getContext: (kind) => (kind === "2d" ? ctx2d : glStub),
  addEventListener() {}, removeEventListener() {}, getBoundingClientRect: () => ({ width: 640, height: 360, left: 0, top: 0 }) });
const store = {};
const sandbox = {
  console, Math, JSON, Date, Float32Array, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Uint8ClampedArray,
  Array, Object, Map, Set, WeakMap, Promise, Symbol, Number, String, Boolean, Error, RegExp, Infinity, NaN, isFinite, parseFloat, parseInt,
  setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0,
  performance: { now: () => 0 }, navigator: { userAgent: "node", hardwareConcurrency: 4 },
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
  document: { createElement: () => canvas(), getElementById: () => null, querySelector: () => null, body: { appendChild() {} }, addEventListener() {} },
  addEventListener() {}, devicePixelRatio: 1, innerWidth: 640, innerHeight: 360,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

function load(name, hook) {
  let src = fs.readFileSync(path.join(STATIC, name), "utf8");
  if (hook) {
    const n = src.split(hook.at).length - 1;
    if (n !== 1) { problems.push(`${name}: its closing "${hook.at.trim()}" was found ${n} times (want 1): can't reach its SHAPES`); return false; }
    src = src.replace(hook.at, hook.put + hook.at);
  }
  // (const at the top of a script isn't on the global object: hand the ones looked at here over by name)
  src += "\n;globalThis.__names = typeof VIZ_NAMES === 'undefined' ? globalThis.__names : VIZ_NAMES;";
  try { vm.runInContext(src, sandbox, { filename: name }); } catch (e) { problems.push(`${name} didn't load: ${e && e.stack || e}`); return false; }
  return true;
}

const ok = load("vizset.js") && load("vizshapes.js")
  && load("vizflow.js", { at: "  return { draw, title, art,", put: "  globalThis.__flowShapes = SHAPES;\n" })
  && load("vizmesh.js", { at: "  return { draw, lost:", put: "  globalThis.__meshShapes = SHAPES;\n" });

const fin = (x) => typeof x === "number" && Number.isFinite(x);
let nWaves = 0, nFlow = 0;
if (ok) {
  const NAMES = sandbox.__names;
  try { vm.runInContext("VizFlow(document.createElement('canvas'))", sandbox); } catch (e) { problems.push(`VizFlow(canvas) threw: ${e && e.stack || e}`); }
  try { vm.runInContext("VizMesh(document.createElement('canvas'))", sandbox); } catch (e) { problems.push(`VizMesh(canvas) threw: ${e && e.stack || e}`); }
  const mesh = sandbox.__meshShapes, flow = sandbox.__flowShapes;

  // ------------------------------------------------------------ Waves: (u, v, h) -> [x, y, z, ...]
  if (!Array.isArray(mesh)) problems.push("vizmesh.js: its SHAPES weren't reached");
  else {
    const names = NAMES.waveShapes;
    if (names.length !== mesh.length) problems.push(`VIZ_NAMES.waveShapes names ${names.length} shapes, vizmesh.js has ${mesh.length}`);
    names.forEach((name, i) => {
      const f = mesh[i];
      if (typeof f !== "function") { problems.push(`Waves ${i} "${name}": no shape there`); return; }
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      let bad = null;
      try {
        for (const h of [0, 0.5]) for (let r = 0; r < 36 && !bad; r++) for (let c = 0; c < 49; c++) {
          const p = f(c / 48, r / 35, h);
          if (!p || !fin(p[0]) || !fin(p[1]) || !fin(p[2])) { bad = `gives ${JSON.stringify(p && Array.from(p).slice(0, 3))} at u=${(c / 48).toFixed(2)} v=${(r / 35).toFixed(2)}`; break; }
          for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
        }
      } catch (e) { bad = `threw ${e && e.message || e}`; }
      if (!bad && Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) < 1e-3) bad = "is all in one spot";
      if (bad) problems.push(`Waves ${i} "${name}" ${bad}`);
      else nWaves++;
    });
  }

  // ------------------------------------------------------------ Flow: (levels, t, energy, bass) -> [polylines of [x, y]]
  if (!Array.isArray(flow)) problems.push("vizflow.js: its SHAPES weren't reached");
  else {
    const names = NAMES.shapes;
    if (names.length !== flow.length) problems.push(`VIZ_NAMES.shapes names ${names.length} shapes, vizflow.js has ${flow.length}`);
    const lv = new Float32Array(64).map((_, i) => 0.2 + 0.6 * Math.abs(Math.sin(i * 0.37)));
    names.forEach((name, i) => {
      const f = flow[i];
      if (typeof f !== "function") { problems.push(`Flow ${i} "${name}": no shape there`); return; }
      let bad = null, pts = 0;
      const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
      try {
        for (const t of [3, 12.5]) {
          const lines = f(lv, t, 0.5, 0.5);
          if (!Array.isArray(lines)) { bad = `gives ${typeof lines}, not lines`; break; }
          for (const line of lines) for (const p of line) {
            if (!p || !fin(p[0]) || !fin(p[1])) { bad = `gives a point ${JSON.stringify(p)}`; break; }
            pts++;
            for (let k = 0; k < 2; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
          }
          if (bad) break;
        }
      } catch (e) { bad = `threw ${e && e.message || e}`; }
      if (!bad && pts < 2) bad = "draws nothing";
      if (!bad && Math.max(hi[0] - lo[0], hi[1] - lo[1]) < 1e-3) bad = "is all in one spot";
      if (bad) problems.push(`Flow ${i} "${name}" ${bad}`);
      else nFlow++;
    });
  }
}
// ---------------------------------------------------------------- Flow's title and cover timing (vizSongStep)
{
  const rawStep = vm.runInContext("vizSongStep", sandbox), step = (s, dt, f, h, w) => rawStep(s, dt, f, h, w === undefined ? 3 : w), D = vm.runInContext("VIZ_DEFAULTS.flow", sandbox);
  const near = (a, b, what) => { if (Math.abs(a - b) > 1e-6) problems.push(`song timing: ${what}: ${a}, wanted ${b}`); };
  // the curve Flow had before these settings
  const before = (age) => (age < 0 ? 1 : Math.min(1, Math.max(0, 1 - age / 1.8, (age - 4.5) / 1.8)));
  const start = () => ({ stage: 1, waited: 0, held: 0, melt: 1 });
  if (D.wait !== 3 || D.fade !== 1.8 || D.hold !== 2.7) problems.push("song timing: the defaults moved from 3 s, 1.8 s and 2.7 s");
  for (const dt of [1 / 60, 1 / 144, 1 / 24, 0.1]) {
    const s = start();
    for (let i = 1; i * dt < 12; i++) { step(s, dt, D.fade, D.hold); near(s.melt, before(i * dt - 3), `defaults at ${(i * dt).toFixed(3)} s, ${dt}`); }
  }
  const runs = (fade, hold, dt) => {                          // seconds spent whole, and till it's gone
    const s = start(); let whole = 0, T = 0;
    while (s.stage && T < 100) { step(s, dt, fade, hold); T += dt; if (s.melt === 0) whole += dt; }
    return { whole, T, melt: s.melt };
  };
  for (const [fade, hold] of [[0, 0.5], [0, 5], [6, 0.5], [6, 30], [3, 1]]) {
    const r = runs(fade, hold, 0.01);
    if (Math.abs(r.T - (3 + 2 * fade + hold)) > 0.03) problems.push(`song timing: fade ${fade}, hold ${hold} took ${r.T}`);
    if (Math.abs(r.whole - hold) > 0.03) problems.push(`song timing: fade ${fade}, hold ${hold} whole for ${r.whole}`);
    near(r.melt, 1, "ends apart");
  }
  // Hide When Song Info Shows: off unless chosen, and both full-screen pages tell Flow when the corner's showing
  if (D.hideWithInfo !== false) problems.push("Hide When Song Info Shows should default to off");
  if (!fs.readFileSync(path.join(STATIC, "viz.js"), "utf8").includes("gv.cornerInfo?.(isFull && "))   // (since 012e2fe: (songShown || bare), a tap having put it away) problems.push("viz.js no longer tells Flow about the corner");
  if (!fs.readFileSync(path.join(STATIC, "tvviz.js"), "utf8").includes("gv.cornerInfo(!!songKey && infoShown)")) problems.push("tvviz.js no longer tells Flow about the corner");
  // full screen: a swipe changes the song (through the player's own command), the arrows the visualiser
  { const v = fs.readFileSync(path.join(STATIC, "viz.js"), "utf8");
    if (!v.includes('window.ppePcCmd?.(dx < 0 ? "next" : "prev")')) problems.push("viz.js: a full-screen swipe doesn't change the song");
    if (!v.includes('[[".vf-style-prev", -1], [".vf-style-next", 1]]')) problems.push("viz.js: the full-screen arrows don't change the visualiser"); }
  // Default Visualiser: Last Used unless chosen, and only the first showing after a start
  { const v = fs.readFileSync(path.join(STATIC, "viz.js"), "utf8"), tv = fs.readFileSync(path.join(STATIC, "tvviz.js"), "utf8");
    if (vm.runInContext("VIZ_DEFAULTS.startStyle", sandbox) !== "last") problems.push("Default Visualiser should default to Last Used");
    if (!v.includes("if (startPending) { startPending = false;") || !tv.includes("if (startPending) {")) problems.push("Default Visualiser isn't applied once at the start"); }
  // Holiday And Song Themes: the real viztheme.js, with a band's song playing in a holiday's season
  {
    vm.runInContext(fs.readFileSync(path.join(STATIC, "viztheme.js"), "utf8"), sandbox, { filename: "viztheme.js" });
    const C = vm.runInContext("VizCfg.c", sandbox), VT = vm.runInContext("VizTheme", sandbox), realNow = Date.now;
    if (C.themeMix !== "mix") problems.push("theme mix: the default should be Mix Them");
    for (const id of Object.keys(C.themes)) C.themes[id] = "off";
    C.themes.kiss = "band"; C.themes.christmas = "always"; VT.song("KISS", "KISS", "Test", "Test");
    const at = (mix, ms) => { C.themeMix = mix; Date.now = () => ms; VT.refresh(); const th = VT.now(), ex = VT.also(); return (th && th.id) + "+" + (ex ? ex.id : ""); };
    try {
      const want = [["mix", 0, "kiss+christmas"], ["song", 0, "kiss+"], ["holiday", 0, "christmas+"], ["turns", 0, "kiss+"], ["turns", 180000, "christmas+"], ["nonsense", 0, "kiss+christmas"]];
      for (const [mix, ms, w] of want) { const got = at(mix, ms + 1e12 - (1e12 % 360000)); if (got !== w) problems.push(`theme mix ${mix}: ${got}, wanted ${w}`); }
      C.themes.anzac = "always";
      for (const mix of ["mix", "turns", "song", "holiday"]) { const got = at(mix, 1e12); if (got !== "anzac+") problems.push(`theme mix ${mix} with ANZAC Day: ${got}`); }
    } finally { Date.now = realNow; }
  }
  // Theme controls and Showing Now: the real viztheme.js again, on a December day (Christmas in season)
  {
    const C = vm.runInContext("VizCfg.c", sandbox), VT = vm.runInContext("VizTheme", sandbox), realNow = Date.now;
    const SLOT = 180000, day = new Date(2026, 11, 10, 12).getTime();
    const even = day - (day % (2 * SLOT)), odd = even + SLOT;    // (the clock's 3-minute turns, even and odd)
    const clean = () => {
      for (const id of Object.keys(C.themes)) C.themes[id] = "off";
      C.themes.christmas = "season"; C.themes.metallica = "band";
      C.themeMix = "mix"; C.themeSongs = true; C.themeHolidays = true; C.themeLabel = true;
      for (const k of ["colours", "shapes", "effects"]) C.themeUse[k] = true;
    };
    const at = (ms) => { Date.now = () => ms; VT.refresh(); const th = VT.now(), ex = VT.also(); return (th ? th.id : "none") + "+" + (ex ? ex.id : ""); };
    const play = (ms, artist, title) => { Date.now = () => ms; VT.song(artist, artist, title, "Test Album"); };
    const is = (what, got, want) => { if (got !== want) problems.push(`theme controls, ${what}: ${got}, wanted ${want}`); };
    try {
      for (const [k, want] of [["themeSongs", true], ["themeHolidays", true], ["themeLabel", true]]) is(`default ${k}`, vm.runInContext(`VIZ_DEFAULTS.${k}`, sandbox), want);
      for (const k of ["colours", "shapes", "effects"]) is(`default ${k}`, vm.runInContext(`VIZ_DEFAULTS.themeUse.${k}`, sandbox), true);
      clean(); play(even, "Metallica", "One");
      is("mixed", at(even), "metallica+christmas");
      is("mixed name", VT.status().name, "Metallica + Christmas");
      is("mixed reason", VT.status().lines[0], "Metallica: this song's artist");
      is("mixed season", /^Christmas: in season, /.test(VT.status().lines[1]), true);
      C.themeSongs = false; is("song matching off", at(even), "christmas+");
      C.themeSongs = true; C.themeHolidays = false; is("holidays off", at(even), "metallica+");
      play(even, "Nobody", "Silent Night"); is("holidays off, a carol", at(even), "none+");
      is("nothing on says why", VT.status().lines[0], "This song has no theme, and holidays are off.");
      // Take Turns starts on the song's theme whatever the clock says, then the holiday's
      clean(); C.themeMix = "turns"; play(odd, "Metallica", "Fade To Black");
      is("turns, first", at(odd), "metallica+"); is("turns, second", at(odd + SLOT), "christmas+"); is("turns, third", at(odd + 2 * SLOT), "metallica+");
      // A theme set to Always is the song's side of When Both Apply
      clean(); C.themes.metallica = "always"; play(even, "Nobody", "Plain Song");
      is("Always, mixed", at(even), "metallica+christmas");
      C.themeMix = "song"; is("Always, song wins", at(even), "metallica+"); is("Always, song wins next turn", at(odd), "metallica+");
      is("held back said", VT.status().lines.some((l) => l === "Song's Theme Wins: Christmas held back."), true);
      C.themeMix = "holiday"; is("Always, holiday wins", at(even), "christmas+");
      // What a theme changes
      clean(); play(even, "Metallica", "Master"); at(even);
      is("colours on", !!VT.palNow, true);
      C.themeUse.colours = false; at(even); is("colours off", VT.palNow, null); is("colours off, still on", VT.id(), "metallica");
      is("what's off said", VT.status().lines.includes("Not changing: Colours."), true);
      C.themeUse.shapes = false; C.themeUse.effects = false; at(even);
      is("uses shapes", VT.uses("shapes"), false); is("uses effects", VT.uses("effects"), false); is("nothing changed: no name", VT.label(), null);
      clean(); C.themeLabel = false; at(even); is("Show Theme Name off", VT.label(), null);
      C.themeLabel = true; at(even); is("Show Theme Name on", VT.label(), "Metallica + Christmas");
      // kept through saving, and in the visualisers and the TV
      vm.runInContext("VizCfg.take({ themeSongs: false, themeUse: { effects: false } })", sandbox);
      is("kept: song matching", C.themeSongs, false); is("kept: effects", C.themeUse.effects, false); is("kept: colours", C.themeUse.colours, true);
      const src = (n) => fs.readFileSync(path.join(STATIC, n), "utf8");
      if (!src("vizmesh.js").includes('own && held < 0 && VizCfg.c.themeShapes !== "off" && VizTheme.uses("shapes")')) problems.push("Waves: a pinned shape should hold through a theme");
      if (!src("vizflow.js").includes('ts === "off" || !VizTheme.uses("shapes")')) problems.push("Flow: Theme Shapes isn't followed");
      for (const n of ["viz.js", "tvviz.js"]) if (!src(n).includes('th && VizTheme.uses("effects")') || !src(n).includes("VizTheme.label()")) problems.push(`${n}: Theme Effects or the theme's name is missing`);
    } finally { Date.now = realNow; clean(); }
  }
  // Time To Appear: nothing until it's up, then the same; a change while waiting counts what's already gone by
  for (const wait of [0, 0.5, 10, 30]) {
    const s = start(); let T = 0, first = -1;
    while (s.stage && T < 60) { step(s, 0.01, 1, 2, wait); T += 0.01; if (first < 0 && s.melt < 1) first = T; }
    if (Math.abs(first - wait) > 0.03) problems.push(`song timing: wait ${wait} began at ${first}`);
    if (Math.abs(T - (wait + 4)) > 0.03) problems.push(`song timing: wait ${wait} took ${T}`);
  }
  const lw = start(); step(lw, 2, 1.8, 2.7, 10); near(lw.melt, 1, "still waiting"); step(lw, 0.01, 1.8, 2.7, 1);
  if (lw.stage !== 2) problems.push("song timing: a wait shortened past the time gone by didn't start");
  // finished stays finished when the time is raised; out-of-range numbers are held in range
  const f = start(); for (let i = 0; i < 1000; i++) step(f, 0.01, 1.8, 2.7);
  step(f, 0.01, 6, 30); near(f.melt, 1, "a finished title coming back");
  const m = start(); step(m, 3.9, 1.8, 2.7); const was = m.melt; step(m, 1 / 60, 6, 2.7);
  if (Math.abs(m.melt - was) > 0.01) problems.push("song timing: a change mid-fade jumped");
  const w = start(); step(w, 50, -4, -4); near(w.melt, 1, "negative settings"); if (w.stage) problems.push("song timing: negative settings never ended");
}
console.log(JSON.stringify({ ok: problems.length === 0, problems, waves: nWaves, flow: nFlow }));
