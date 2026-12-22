"use strict";
// check_flow_panel.py's node half (2026-12-11). Flow (static/vizflow.js, the real files, a stand-in WebGL, seeded random,
// made-up music), for the user's asks of 11 Dec:
//  Held:     "select the sub shapes etc in flow, like the G-Force control panel": a second shape, particles, light layer,
//            Two Motions At Once's part of the screen and colour bend each held to one (Settings' Which ... rows and the
//            Control Panel, vizpanel.js) stay that one, while the shape and motion picked stay too; let go (Any) they
//            change again; None (their switch off) none.
//  Reticle:  the crosshairs sweeping about the screen only ever with Command & Conquer on.
//  Too full: "one of those ugly full screen effects" (screenshots: the screen washed near white): read full, the trails
//            fade faster and the shapes are drawn dimmer; read dark, neither.
//  Panel:    the Control Panel's rows are Flow's settings, and the names lists are as long as Flow's own lists.
// Prints JSON: {"ok": bool, "problems": [...], ...}.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const STATIC = process.env.STORMAMP_STATIC || path.join(__dirname, "..", "static");
const problems = [];
const bad = (ok, p) => { if (!ok && problems.length < 60) problems.push(p); };
const notes = {};

function fakeGL(rec) {
  let cur = null;
  const unis = (p) => p.unis || (p.unis = [].concat(...p.sh.map((s) => {
    const out = [], re = /uniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+([^;]+);/g;
    let m; while ((m = re.exec(s.src))) out.push(...m[1].split(",").map((x) => x.trim().replace(/\[.*$/, "")));
    return out;
  })));
  const api = {
    createShader: () => ({ src: "" }), shaderSource: (s, src) => { s.src = src; }, compileShader() {}, getShaderParameter: () => true, getShaderInfoLog: () => "",
    createProgram: () => { const p = { sh: [], vals: {} }; rec.progs.push(p); return p; }, attachShader: (p, s) => p.sh.push(s), linkProgram() {}, getProgramInfoLog: () => "",
    getProgramParameter: (p, what) => (what === "ACTIVE_UNIFORMS" ? unis(p).length : true),
    getActiveUniform: (p, i) => ({ name: unis(p)[i] }), getUniformLocation: (p, name) => ({ p, name }), getAttribLocation: () => 0,
    useProgram: (p) => { cur = p; },
    uniform1f: (l, v) => { if (l && l.p) l.p.vals[l.name] = v; },
    uniform2f: (l, a, b) => { if (l && l.p) l.p.vals[l.name] = [a, b]; },
    bufferData: (target, data) => { if (data && typeof data === "object" && data.length !== undefined) rec.bufs.push({ p: cur, d: Float32Array.from(data) }); },
    isContextLost: () => false,
    readPixels: (x, y, w, h, f, t, arr) => { arr.fill(rec.level || 0); },
  };
  return new Proxy(api, { get(o, k) {
    if (k in o) return o[k];
    if (typeof k === "string" && /^[A-Z_0-9]+$/.test(k)) return k;
    return () => ({});
  } });
}
const ctx2d = () => new Proxy({}, {
  get: (o, k) => (k in o ? o[k] : k === "measureText" ? () => ({ width: 10 }) : k === "getImageData" || k === "createImageData" ? () => ({ data: new Uint8ClampedArray(4 * 256) })
    : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {}),
  set: (o, k, v) => { o[k] = v; return true; } });

function page(w, h, seed, themeId) {
  let clock = 1000, s = seed >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const M = Object.create(Math); M.random = rnd;
  const rec = { progs: [], bufs: [] };
  const gl = fakeGL(rec);
  const canvas = { width: w, height: h, style: {}, getContext: (kind) => (kind === "2d" ? ctx2d() : gl), addEventListener() {}, removeEventListener() {},
    getBoundingClientRect: () => ({ width: w, height: h, left: 0, top: 0 }) };
  const store = {};
  const sb = {
    console, Math: M, JSON, Date, Float32Array, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Uint8ClampedArray,
    Array, Object, Map, Set, WeakMap, Promise, Symbol, Number, String, Boolean, Error, RegExp, Infinity, NaN, isFinite, parseFloat, parseInt, Proxy,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0,
    performance: { now: () => clock }, navigator: { userAgent: "node", hardwareConcurrency: 4 },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    document: { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => ctx2d() }), getElementById: () => null, querySelector: () => null, body: { appendChild() {} }, addEventListener() {} },
    addEventListener() {}, devicePixelRatio: 1, innerWidth: w, innerHeight: h,
  };
  sb.VizTheme = { now: () => (themeId ? { id: themeId, name: themeId, sky: 0 } : null), also: () => null, uses: () => true, palNow: null, gun() {} };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  const load = (name, hook) => {
    let src = fs.readFileSync(path.join(STATIC, name), "utf8");
    if (hook) {
      const n = src.split(hook.at).length - 1;
      if (n !== 1) throw new Error(`${name}: its closing "${hook.at.trim()}" was found ${n} times (want 1)`);
      src = src.replace(hook.at, hook.put + hook.at);
    }
    vm.runInContext(src + "\n;globalThis.__cfg = typeof VizCfg === 'undefined' ? globalThis.__cfg : VizCfg;" +
      "\n;globalThis.__names = typeof VIZ_NAMES === 'undefined' ? globalThis.__names : VIZ_NAMES;", sb, { filename: name });
  };
  load("vizset.js"); sb.__cfg.c.christian = true; load("vizshapes.js");   // (Christian Visualisers And Themes on: its shapes too)
  load("vizflow.js", { at: "  return { draw, title, art,", put: "  globalThis.__fp = { SHAPES, PARTS, LIGHTS, MIXES, goesWith, parts, lights };\n" });
  const viz = vm.runInContext("VizFlow", sb)(canvas);
  const warp = rec.progs.find((p) => p.sh.some((x) => /uniform sampler2D prev/.test(x.src)));
  const shapeP = rec.progs.find((p) => p.sh.some((x) => /uniform float bright/.test(x.src)));
  if (!warp || !shapeP) throw new Error("Flow's warp or shape program wasn't found");
  return { sb, rec, viz, warp, shapeP, F: sb.__cfg.c.flow, fp: sb.__fp, names: sb.__names, tick: (dt) => { clock += dt * 1000; }, rnd };
}

function run(pg, secs, each) {
  const lv = new Float32Array(64);
  for (let f = 0; f < secs * 30; f++) {
    for (let i = 0; i < 64; i++) lv[i] = pg.rnd() < 0.15 ? 0 : pg.rnd() ** 0.7;
    pg.rec.bufs.length = 0; pg.tick(1 / 30);
    pg.viz.draw(lv, pg.rnd() < 0.2 ? 0.6 + 0.4 * pg.rnd() : 0);
    if (each && f % 30 === 29) each(pg.viz.now(), (f + 1) / 30);
  }
}
const quiet = (F) => { F.title = false; F.art = false; F.coverDrift = false; };

// ---------------------------------------------------------------- held, let go, none
{
  const pg = page(1280, 720, 7, null), F = pg.F, usual = pg.names.flowUsual;
  quiet(F);
  const crossK = pg.fp.PARTS.findIndex((x) => x.name === "crosshairs");
  // (a usual shape and one that goes with it as the second; held as the panel holds them)
  const sh = usual[0], s2 = usual.find((k) => k !== sh);
  Object.assign(F, { shape: sh, motion: 3, second: true, shape2: s2, particles: true, part: 5, lights: true, light: 2, mixes: true, split: 8, colourBends: true, bend: 3 });
  const off = { shape: 0, shape2: 0, motion: 0, part: 0, light: 0, split: 0, bend: 0 };
  let seen = 0;
  run(pg, 70, (n, s) => {
    if (s < 12) return;
    seen++;
    if (n.shape !== sh) off.shape++;
    if (n.shape2 !== s2) off.shape2++;
    if (n.motion !== 3) off.motion++;
    if (n.part !== 5) off.part++;
    if (n.light !== 2) off.light++;
    if (n.split !== 8) off.split++;
    if (n.bend !== 3) off.bend++;
  });
  for (const k of Object.keys(off)) bad(off[k] === 0, `held: the ${k} wasn't the one held in ${off[k]} of ${seen} seconds`);
  bad(pg.fp.parts.every((q) => q.k === 5) && pg.fp.lights.every((q) => q.k === 2), `held: only the held particles and light layer up (${pg.fp.parts.map((q) => q.k)} / ${pg.fp.lights.map((q) => q.k)})`);
  notes.held = off;
  // let go: Any again. The held particle fades within 1.5 s; others come and go; a split ends within 8 s
  Object.assign(F, { shape: -1, motion: -1, shape2: -1, part: -1, light: -1, split: -1, bend: -1 });
  const parts = new Set(), splits = new Set();
  let heldGone = 99;
  run(pg, 240, (n, s) => { if (n.part !== 5 && heldGone === 99) heldGone = s; parts.add(n.part); splits.add(n.split); });
  bad(heldGone <= 2, `let go: the held particle gone in ${heldGone} s (want 2 at most)`);
  bad([...parts].filter((k) => k >= 0).length >= 3, `let go: particles come and go by themselves again (${[...parts]})`);
  bad(splits.has(-1), `let go: Two Motions At Once not always up any more (${[...splits]})`);
  notes.letGo = { parts: [...parts], splits: [...splits] };
  // none: the switches off
  Object.assign(F, { particles: false, lights: false, mixes: false, second: false, colourBends: false });
  let some = 0;
  run(pg, 60, (n, s) => { if (s > 10 && (n.part >= 0 || n.light >= 0 || n.split >= 0 || n.shape2 >= 0 || n.bend >= 0)) some++; });
  bad(some === 0, `None: particles, lights, Two Motions, second shapes or bends still up in ${some} seconds`);
  // (a held one with its switch off: none, the switch wins)
  Object.assign(F, { part: 5, light: 2 });
  let held = 0;
  run(pg, 20, (n) => { if (n.part >= 0 || n.light >= 0) held++; });
  bad(held === 0, `None wins over a held one: ${held} seconds with one up`);
  bad(crossK >= 0, "the crosshairs particle is in Flow's list");
}

// ---------------------------------------------------------------- the crosshairs: Command & Conquer's only
{
  const runFor = (theme) => {
    const pg = page(1280, 720, 11, theme), F = pg.F; quiet(F);
    Object.assign(F, { mood: "voltage", partLife: 0.4 });
    const k = pg.fp.PARTS.findIndex((x) => x.name === "crosshairs"); let n = 0;
    run(pg, 900, () => { if (pg.fp.parts.some((q) => q.k === k)) n++; });
    return n;
  };
  const none = runFor(null), cnc = runFor("cnc");
  bad(none === 0, `the crosshairs particle came up ${none} seconds with no theme (Command & Conquer's only)`);
  bad(cnc > 0, "the crosshairs particle never came up with Command & Conquer on (still meant to, there)");
  notes.crosshairs = { none, cnc };
}

// ---------------------------------------------------------------- too full
{
  const look = (level, guard) => {
    const pg = page(1280, 720, 5, null), F = pg.F; quiet(F);
    Object.assign(F, { shape: pg.names.flowUsual[0], motion: 7, fillGuard: guard });
    pg.rec.level = level;
    run(pg, 6);
    return { gov: pg.viz.fill().gov, decay: pg.warp.vals.decay, bright: pg.shapeP.vals.bright };
  };
  const full = look(230, true), dark = look(10, true), offFull = look(230, false);
  bad(full.gov > 0.9, `read full: the guard up (${full.gov.toFixed(2)})`);
  bad(dark.gov < 0.01, `read dark: the guard down (${dark.gov.toFixed(3)})`);
  bad(full.decay < offFull.decay - 0.05, `read full: the trails fade faster (decay ${full.decay.toFixed(3)} against ${offFull.decay.toFixed(3)})`);
  bad(full.bright < offFull.bright * 0.6, `read full: the shapes drawn dimmer (${full.bright.toFixed(3)} against ${offFull.bright.toFixed(3)})`);
  notes.tooFull = { full, dark, offFull };
}

// ---------------------------------------------------------------- the panel's rows and the names
{
  const pg = page(640, 360, 1, null), N = pg.names, D = vm.runInContext("VIZ_DEFAULTS", pg.sb).flow;
  bad(N.parts.length === pg.fp.PARTS.length, `names: ${N.parts.length} particles named, Flow has ${pg.fp.PARTS.length}`);
  bad(N.lights.length === pg.fp.LIGHTS.length, `names: ${N.lights.length} light layers named, Flow has ${pg.fp.LIGHTS.length}`);
  bad(N.splits.length === pg.fp.MIXES.length, `names: ${N.splits.length} Two Motions named, Flow has ${pg.fp.MIXES.length}`);
  bad(N.bends.length === 5, `names: ${N.bends.length} bends (want none and four)`);
  bad(N.parts[pg.fp.PARTS.findIndex((x) => x.name === "crosshairs")] === null, "names: the crosshairs particle not listed (Command & Conquer's only)");
  const src = fs.readFileSync(path.join(STATIC, "vizpanel.js"), "utf8"), rowsSrc = fs.readFileSync(path.join(STATIC, "vizpick.js"), "utf8");   // (its rows: vizpick.js vizFlowPanelRows, the menu's too)
  const flowSrc = rowsSrc.slice(rowsSrc.indexOf("function vizFlowPanelRows"), rowsSrc.indexOf("function vizWavesPanelRows"));   // (Flow's; Waves' below)
  const wavesSrc = rowsSrc.slice(rowsSrc.indexOf("function vizWavesPanelRows"), rowsSrc.indexOf("function vizPanelAny"));
  const keys = [...flowSrc.matchAll(/\{ k: "(\w+)", label: "[^"]+"(?:, sw: "(\w+)")?/g)];
  bad(keys.length === 10, `panel: ${keys.length} rows read (want 10)`);
  for (const [, k, sw] of keys) {
    bad(k in D, `panel: its ${k} row isn't one of Flow's settings`);
    if (sw) bad(typeof D[sw] === "boolean", `panel: its ${k} row's switch ${sw} isn't one of Flow's switches`);
  }
  // (Waves' Control Panel, later on 2026-12-11: each row one of Waves' settings, its None a value it takes)
  const W = vm.runInContext("VIZ_DEFAULTS", pg.sb).waves, wk = [...wavesSrc.matchAll(/\{ k: "(\w+)", label: "[^"]+"/g)].map((m) => m[1]);
  bad(wk.join() === "shape,mood,palette,hue,style,scene,lines", `waves panel: its rows (${wk.join()})`);
  for (const k of wk) bad(k in W, `waves panel: its ${k} row isn't one of Waves' settings`);
  for (const k of ["shape2", "part", "light", "split", "bend"]) bad(D[k] === -1, `defaults: flow.${k} starts at Any (-1), not ${D[k]}`);
  const nope = /\?\.|\?\?|catch \{/.exec(src.replace(/\/\/.*$/gm, "").replace(/"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g, '""'));
  bad(!nope, `panel: TV-safe syntax (found "${nope && nope[0]}")`);
}

// ---------------------------------------------------------------- held values Flow can't use (audit 18 Dec)
{
  // (the crosshairs held, as a Hold All during a Command & Conquer song once saved it: only with that theme on)
  const crossUp = (theme) => {
    const pg = page(1280, 720, 13, theme), F = pg.F; quiet(F);
    const k = pg.fp.PARTS.findIndex((x) => x.name === "crosshairs");
    Object.assign(F, { particles: true, part: k });
    let n = 0, secs = 0;
    run(pg, 40, (now, s) => { if (s > 5) { secs++; if (pg.fp.parts.some((q) => q.k === k)) n++; } });
    return { n, secs };
  };
  const none = crossUp(null), cnc = crossUp("cnc");
  bad(none.n === 0, `the crosshairs held in the settings, no theme on: up in ${none.n} of ${none.secs} seconds (Command & Conquer's only: want none)`);
  bad(cnc.n === cnc.secs, `the crosshairs held with Command & Conquer on: up in ${cnc.n} of ${cnc.secs} seconds (want all: held there)`);
  // (a fraction, or one past the list's end, from a hand-made settings save: the usual changing ones, never an error)
  const tried = [];
  for (const k of ["shape2", "part", "light", "split"]) for (const v of [2.5, 0.5, 1e6, -3, "2", "x", null, undefined, NaN, Infinity]) {
    const pg = page(640, 360, 3, null), F = pg.F; quiet(F);
    Object.assign(F, { second: true, particles: true, lights: true, mixes: true });
    F[k] = v;
    let err = "";
    try { run(pg, 8); } catch (e) { err = String(e && e.message); }
    tried.push(k + "=" + v);
    bad(!err, `flow.${k} = ${JSON.stringify(v) || String(v)}: Flow threw (${err})`);
    if (v === 2.5 || v === 0.5) {
      const n = pg.viz.now();
      bad(k === "part" ? pg.fp.parts.every((q) => !q.held) : k === "light" ? pg.fp.lights.every((q) => !q.held) : n[k] === -1 || n[k] === Math.floor(n[k]),
        `flow.${k} = ${v}: taken as Any, nothing held (${JSON.stringify(n)})`);
    }
  }
  notes.heldOdd = { crosshairs: { none, cnc }, tried: tried.length };
}

// ---------------------------------------------------------------- the Control Panel itself (audit 18 Dec: vizpanel.js was
// never run here, only read). The real vizpick.js (its rows) and vizpanel.js beside the real Flow, on a stand-in page:
// the window's rows read out of the HTML it makes, its buttons pressed as a person would.
{
  const pg = page(1280, 720, 21, null), sb = pg.sb, F = pg.F; quiet(F);
  const crossK = pg.fp.PARTS.findIndex((x) => x.name === "crosshairs");
  let theme = null;
  sb.VizTheme.now = () => (theme ? { id: theme, name: "Command & Conquer", sky: 0 } : null);
  const toasts = [], timers = [];
  sb.toast = (s) => toasts.push(s);
  sb.setInterval = (f, ms) => { timers.push({ f, ms, on: true }); return timers.length; };
  sb.clearInterval = (id) => { if (timers[id - 1]) timers[id - 1].on = false; };
  const mkEl = (extra) => Object.assign({ hidden: false, dataset: {}, style: {}, textContent: "", disabled: false, value: "", parentNode: null, width: 1, height: 1,
    classList: { toggle() {}, add() {}, remove() {} }, focus() {}, setAttribute() {}, addEventListener() {}, remove() {}, getContext: () => ctx2d() }, extra || {});
  const body = mkEl({ appendChild(c) { c.parentNode = body; } });
  let rows = [];
  sb.document.body = body;
  sb.document.createElement = () => {
    const kept = {};
    const box = mkEl({ querySelector: (q) => kept[q] || (kept[q] = mkEl()), querySelectorAll: (q) => (q === ".fcp-row" ? rows : []) });
    Object.defineProperty(box, "innerHTML", { set(h) {
      rows = [...h.matchAll(/<div class="fcp-row" data-k="(\w+)">([\s\S]*?)<\/div>/g)].map((m) => {
        const sel = mkEl({ options: [] });
        Object.defineProperty(sel, "innerHTML", { set(o) { sel.options = [...o.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)].map((x) => [x[1], x[2]]); } });
        const steps = [...m[2].matchAll(/class="fcp-step" data-by="(-?1)"/g)].map((x) => mkEl({ dataset: { by: x[1] } }));
        const hold = /class="fcp-hold"/.test(m[2]) ? mkEl() : null, nowEl = mkEl();
        return mkEl({ dataset: { k: m[1] }, sel, steps, hold, nowEl, querySelector: (q) => (q === "select" ? sel : q === ".fcp-hold" ? hold : q === ".fcp-now" ? nowEl : null),
          querySelectorAll: (q) => (q === ".fcp-step" ? steps : []) });
      });
      box.all = kept;
    } });
    sb.__box = box;
    return box;
  };
  vm.runInContext(fs.readFileSync(path.join(STATIC, "vizpick.js"), "utf8") + "\n;" + fs.readFileSync(path.join(STATIC, "vizpanel.js"), "utf8") + "\n;globalThis.__panel = VizPanel;", sb, { filename: "vizpanel" });
  const P = sb.__panel, D = vm.runInContext("VIZ_DEFAULTS", sb).flow;
  // (what's showing: Flow's own now(); over: a part made up over it, where the real one would take minutes to come up)
  let over = null, up = true;
  P.attach("flow", () => (up ? Object.assign({}, pg.viz.now(), over || {}) : null), () => { up = true; });
  run(pg, 25);
  P.open("flow");
  const row = (k) => rows.find((r) => r.dataset.k === k), box = sb.__box;
  bad(rows.length === 10 && P.isOpen() && timers.length === 1 && timers[0].on && timers[0].ms === 600, `the window: ${rows.length} rows (want 10), open, its one timer going`);
  bad(row("motion").sel.value === "any" && row("part").sel.options.length === pg.names.parts.filter((n) => n != null).length + 2 && !row("part").sel.options.some((o) => o[0] === String(crossK)),
    `the Particles row lists Any, None and every named one, the crosshairs left out (${row("part").sel.options.length})`);
  bad(row("mood").hold === null && row("shape").hold !== null, "Mood has no Hold; the others have");
  // Hold: the one showing held; again: let go
  over = { part: 3, light: 1, split: 4, bend: 2 };
  const n0 = Object.assign({}, pg.viz.now(), over);
  // Copy What's Showing (2026-12-20): every row's part by name, the theme and Flow's speed, trails and flash
  const said = P.report();
  bad(typeof box.all[".fcp-copy"].onclick === "function" && /^Flow visualiser, /.test(said) && /\nTheme: None\n/.test(said) && said.includes("\nMotion: " + sb.vizPickCase(pg.names.motions[n0.motion]) + " (changing)")
    && said.includes("Particles: " + sb.vizPickCase(pg.names.parts[3])) && /Speed 1, Trails 0\.5, Flash On The Beat gentle/.test(said) && said.split("\n").length === 13, `Copy What's Showing: each part named (${JSON.stringify(said)})`);
  row("motion").hold.onclick();
  bad(F.motion === n0.motion && row("motion").sel.value === String(n0.motion) && row("motion").hold.textContent === "Let Change", `Hold on Motion: the one showing (${n0.motion}) held (${F.motion}), the button now Let Change`);
  row("motion").hold.onclick();
  bad(F.motion === -1 && row("motion").hold.textContent === "Hold", `Hold again: let go (${F.motion})`);
  row("part").hold.onclick();
  bad(F.part === 3 && F.particles === true, `Hold on Particles: the one showing held (${F.part})`);
  row("part").hold.onclick();
  // the crosshairs showing (Command & Conquer on): not held, by Hold or Hold All
  theme = "cnc"; over = { part: crossK, light: 1, split: 4, bend: 2 };
  timers[0].f();
  bad(/^Showing: /.test(row("part").nowEl.textContent), `the crosshairs up: the row still says something's showing ("${row("part").nowEl.textContent}")`);
  toasts.length = 0;
  row("part").hold.onclick();
  bad(F.part === -1 && toasts.length === 1 && /can't be held/.test(toasts[0]), `Hold with the crosshairs up: not held (flow.part ${F.part}), and said so ("${toasts.join("; ")}")`);
  toasts.length = 0;
  box.all[".fcp-all"].onclick();
  const n1 = Object.assign({}, pg.viz.now(), over);
  bad(F.part === -1, `Hold All with the crosshairs up: the particles left changing (flow.part ${F.part}; it was ${crossK}, then on every song after)`);
  bad(F.shape === n1.shape && F.motion === n1.motion && F.light === 1 && F.split === 4 && F.bend === 2 && F.background === n1.background && F.mood === D.mood && !toasts.length,
    `Hold All: every other row held at what's showing (shape ${F.shape}/${n1.shape}, motion ${F.motion}/${n1.motion}, light ${F.light}, split ${F.split}, bend ${F.bend}, background ${F.background}), Mood left, nothing said`);
  bad(row("light").sel.value === "1" && row("light").hold.textContent === "Let Change", "...and the rows show them held");
  // Let All Change
  F.particles = false;
  box.all[".fcp-free"].onclick();
  bad(["shape", "shape2", "motion", "split", "palette", "bend", "part", "light"].every((k) => F[k] === -1) && F.background === "any" && F.mood === "any" && F.particles === true && F.second === true,
    `Let All Change: every row back to Any, its switch on (${JSON.stringify(["shape", "motion", "split", "part", "light", "background"].map((k) => F[k]))}, particles ${F.particles})`);
  // the steps: from Any, the one after (or before) the one showing, held; round the ends
  theme = null; over = { motion: 2, light: 3 };
  timers[0].f();
  const mo = row("motion").sel.options.filter((o) => o[0] !== "any" && o[0] !== "none").map((o) => +o[0]);
  row("motion").steps[1].onclick();
  bad(F.motion === mo[mo.indexOf(2) + 1], `› on Motion from Any: the one after the one showing, held (${F.motion})`);
  row("motion").steps[0].onclick(); row("motion").steps[0].onclick();
  bad(F.motion === mo[mo.indexOf(2) - 1], `‹ twice: the one before it (${F.motion})`);
  row("light").steps[1].onclick();
  bad(F.light === 0 && F.lights === true, `› on Light Layer past the last: round to the first (${F.light})`);
  // None, from the list: its switch off, Hold greyed; Any: on again
  row("part").sel.value = "none"; row("part").sel.onchange();
  bad(F.particles === false && row("part").hold.disabled === true && row("part").nowEl.textContent === "Off", `None picked: the switch off, Hold greyed, "Off" (${F.particles}, "${row("part").nowEl.textContent}")`);
  row("part").sel.value = "any"; row("part").sel.onchange();
  bad(F.particles === true && F.part === -1 && row("part").hold.disabled === false, "Any picked: the switch on again");
  // the lists are made once, not again every 600 ms; again when the theme changes (its shapes join the Shape row's)
  const m0 = P.optsMade();
  for (let i = 0; i < 20; i++) timers[0].f();
  bad(P.optsMade() === m0, `20 ticks of the window's timer: no list made again (${P.optsMade() - m0}; it was 200: every row's, every tick)`);
  const shapes0 = row("shape").sel.options.length;
  theme = "cnc";
  timers[0].f(); timers[0].f();
  bad(P.optsMade() - m0 === 10 && row("shape").sel.options.length > shapes0, `a theme coming on: each row's list made once more (${P.optsMade() - m0}), the theme's shapes in the Shape row (${row("shape").sel.options.length} from ${shapes0})`);
  theme = null;
  // Flow not showing: said; closed: its timer stopped, nothing filled after
  up = false; timers[0].f();
  bad(box.all[".fcp-off"].hidden === false, "Flow not showing: the window says so");
  up = true;
  P.close();
  const m1 = P.optsMade(); theme = "cnc";
  bad(!P.isOpen() && box.hidden === true && timers.every((t) => !t.on), "closed: hidden, its timer stopped");
  timers[0].f();
  bad(P.optsMade() === m1, "closed: a late tick fills nothing");
  // viz.js closes it with Now Playing, and with the visualiser turned off
  const vsrc = fs.readFileSync(path.join(STATIC, "viz.js"), "utf8"), syncSrc = vsrc.slice(vsrc.indexOf("  function sync() {"), vsrc.indexOf("  function toggle() {"));
  bad(/if \(\(np\.hidden \|\| !on \|\| !can\) && typeof VizPanel !== "undefined" && VizPanel\.isOpen\(\)\) VizPanel\.close\(\);/.test(syncSrc), "viz.js: the Control Panel closed when Now Playing shuts or the visualiser's turned off (sync)");
  notes.panel = { rows: rows.length, listsMade: P.optsMade() };
}

console.log(JSON.stringify({ ok: problems.length === 0, problems, notes }));
