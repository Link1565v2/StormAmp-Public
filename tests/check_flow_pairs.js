"use strict";
// check_flow_pairs.py's node half (2026-11-25). Flow (static/vizflow.js), the real files, with a stand-in WebGL that keeps
// what's drawn, on a clock this file drives (seeded random, made-up music):
//  Pairs:   the user: "more thoughtful on which objects appear together. Some clash and just look messy" (they chose
//           curated pairs). Over long runs of the usual shapes: never more than two shapes drawn at once; a second shape
//           only ever with one it's paired with (goesWith); two busy ones never cross-faded together; and second shapes
//           still come up.
//  Mirror:  "the custom theme shapes shouldn't have the half mirror thing applied to them" (the kaleidoscope too, they
//           chose): the warp's mirror and kaleidoscope are 0 on every frame a theme's own shape is drawn, under each of
//           those motions and under changing ones; the usual shapes still get them.
//  Motion:  faces and logos wander (they're seen to move about), never further off the screen than they were drawn
//           before, at Wild; objects throw out their burst (a draw of its own before the shapes); Off: neither.
//           (That the KISS faces and logo, and the instruments, stay their exact shape whatever moves them:
//           check_kiss_faces.py.)
// Prints JSON: {"ok": bool, "problems": [...], "frames": n, "pairs": n, ...}.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const STATIC = process.env.STORMAMP_STATIC || path.join(__dirname, "..", "static");
const problems = [];
const say = (p) => { if (problems.length < 60) problems.push(p); };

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
  sb.VizTheme = { now: () => (themeId ? { id: themeId, sky: 0 } : null), also: () => null, uses: () => true, palNow: null, gun() {} };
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
  load("vizflow.js", { at: "  return { draw, title, art,", put: "  globalThis.__fp = { SHAPES, KIND, solo, goesWith, apart, BUSY, now: () => ({ a: shapeA, b: shapeB, c: shapeC, mix: shapeMix, cMix }) };\n" });
  const viz = vm.runInContext("VizFlow", sb)(canvas);
  const warp = rec.progs.find((p) => p.sh.some((x) => /uniform sampler2D prev/.test(x.src)));
  const shapeP = rec.progs.find((p) => p.sh.some((x) => /uniform float bright/.test(x.src)));
  if (!warp || !shapeP) throw new Error("Flow's warp or shape program wasn't found");
  return { sb, rec, viz, warp, shapeP, F: sb.__cfg.c.flow, fp: sb.__fp, names: sb.__names, tick: (dt) => { clock += dt * 1000; }, rnd };
}
let frames = 0;
// one frame: made-up music (a beat now and then), what was drawn
function frame(pg, lv, dt) {
  for (let i = 0; i < 64; i++) lv[i] = pg.rnd() < 0.15 ? 0 : pg.rnd() ** 0.7;
  pg.rec.bufs.length = 0; pg.tick(dt);
  pg.viz.draw(lv, pg.rnd() < 0.2 ? 0.6 + 0.4 * pg.rnd() : 0);
  frames++;
  const s = pg.fp.now(), one = pg.fp.apart(s.a, s.b);
  const wA = one ? Math.max(0, 1 - 2 * s.mix) : 1 - s.mix, wB = one ? Math.max(0, 2 * s.mix - 1) : s.mix;
  const strips = pg.rec.bufs.filter((b) => b.p === pg.shapeP);
  return { s, wA, wB, wC: s.c >= 0 ? s.cMix * 0.7 : 0, U: pg.warp.vals, strips };
}
const shown = (w) => w > 0.01;

// ---------------------------------------------------------------- pairs
let pairs = 0, pairFrames = 0;
function pairRun(seed, secs) {
  const pg = page(1280, 720, seed, null), lv = new Float32Array(64), nm = pg.names.shapes;
  pg.F.title = false; pg.F.art = false; pg.F.second = true; pg.F.shape = -1;
  let lastC = -1;
  for (let f = 0; f < secs * 30; f++) {
    const { s, wA, wB, wC } = frame(pg, lv, 1 / 30);
    const on = [[s.a, wA], [s.b, wB], [s.c, wC]].filter(([k, w]) => k >= 0 && shown(w));
    const ks = [...new Set(on.map(([k]) => k))];
    const at = `seed ${seed}, ${(f / 30).toFixed(1)} s`;
    if (ks.length > 2) say(`pairs ${at}: ${ks.length} shapes at once (${ks.map((k) => nm[k]).join(", ")})`);
    if (shown(wC)) {
      pairFrames++;
      if (s.c !== lastC) { pairs++; lastC = s.c; }
      for (const [k, w] of [[s.a, wA], [s.b, wB]]) if (shown(w) && k !== s.c && !pg.fp.goesWith(k, s.c)) say(`pairs ${at}: ${nm[s.c]} drawn with ${nm[k]}, not a pair`);
    } else lastC = -1;
    if (shown(wA) && shown(wB) && s.a !== s.b && pg.fp.BUSY.includes(s.a) && pg.fp.BUSY.includes(s.b)) say(`pairs ${at}: two busy shapes cross-faded together (${nm[s.a]}, ${nm[s.b]})`);
  }
}

// ---------------------------------------------------------------- mirror
const MOTION_MIR = 12, MOTION_KAL = 7;
let mirrorFrames = 0;
function mirrorRun(seed, name, motion, themeId) {
  const pg = page(1280, 720, seed, themeId), lv = new Float32Array(64), nm = pg.names.shapes;
  const k = nm.indexOf(name), ring = nm.indexOf("Ring");
  if (k < 0) { say(`mirror: no shape named ${name}`); return; }
  if (!pg.fp.solo(k)) say(`mirror: ${name} isn't a theme's own shape`);
  pg.F.title = false; pg.F.art = false; pg.F.second = false; pg.F.motion = motion;
  const where = `${name}, motion ${motion < 0 ? "any" : motion}`;
  let usualMir = 0, usualKal = 0;
  for (const [shape, secs] of [[ring, 5], [k, 40], [ring, 10]]) {
    pg.F.shape = shape;
    for (let f = 0; f < secs * 30; f++) {
      const { s, wA, wB, U } = frame(pg, lv, 1 / 30);
      const own = [[s.a, wA], [s.b, wB]].some(([x, w]) => x === k && shown(w));
      if (own) {
        mirrorFrames++;
        if (U.mir > 1e-6 || U.kal > 1e-6) { say(`mirror: ${where}, drawn with mirror ${U.mir.toFixed(3)}, kaleidoscope ${U.kal.toFixed(3)}`); return; }
      }
      if (shape === ring && f === secs * 30 - 1 && f > 200) { usualMir = U.mir; usualKal = U.kal; }
    }
  }
  if (motion === MOTION_MIR && usualMir < 0.9) say(`mirror: the Ring after ${name}, motion ${motion}: mirror ${usualMir.toFixed(3)} (the usual shapes keep it)`);
  if (motion === MOTION_KAL && usualKal < 0.9) say(`mirror: the Ring after ${name}, motion ${motion}: kaleidoscope ${usualKal.toFixed(3)} (the usual shapes keep it)`);
}
// a theme on, its own shapes only, motions changing: no reflection on any frame one is drawn
function mirrorTheme(seed, themeId, secs) {
  const pg = page(1280, 720, seed, themeId), lv = new Float32Array(64);
  pg.F.title = false; pg.F.art = false; pg.F.shape = -1; pg.F.motion = -1; pg.sb.__cfg.c.themeShapes = "only";
  for (let f = 0; f < secs * 30; f++) {
    const { s, wA, wB, U } = frame(pg, lv, 1 / 30);
    const own = [[s.a, wA], [s.b, wB]].some(([x, w]) => x >= 0 && pg.fp.solo(x) && shown(w));
    if (own) { mirrorFrames++; if (U.mir > 1e-6 || U.kal > 1e-6) { say(`mirror: theme ${themeId}, ${(f / 30).toFixed(1)} s: ${pg.names.shapes[s.b]} drawn with mirror ${U.mir.toFixed(3)}, kaleidoscope ${U.kal.toFixed(3)}`); return; } }
  }
}

// ---------------------------------------------------------------- motion
let moved = 0;
// the shape's own strip (the last one sent with the shape program): its middle and its reach, in clip space
const spanOf = (d) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, m = 0;
  for (let i = 0; i < d.length; i += 3) { if (d[i + 2] <= 0) continue; const x = d[i], y = d[i + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); m = Math.max(m, Math.abs(x), Math.abs(y)); }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, reach: m, ok: x1 >= x0 }; };
function motionRun(k, amt, secs) {
  const pg = page(1280, 720, 3 + k, null), lv = new Float32Array(64);
  pg.F.title = false; pg.F.art = false; pg.F.second = false; pg.F.sparks = false; pg.F.motion = 0; pg.F.themeMotion = amt;
  pg.F.shape = k;
  let cx0 = 1e9, cx1 = -1e9, cy0 = 1e9, cy1 = -1e9, reach = 0, burst = 0, n = 0;
  for (let f = 0; f < secs * 15; f++) {
    const { s, wB, strips } = frame(pg, lv, 1 / 15);
    if (s.b !== k || s.mix < 1 || !strips.length) continue;
    const sp = spanOf(strips[strips.length - 1].d);
    if (!sp.ok) continue;
    n++; cx0 = Math.min(cx0, sp.cx); cx1 = Math.max(cx1, sp.cx); cy0 = Math.min(cy0, sp.cy); cy1 = Math.max(cy1, sp.cy); reach = Math.max(reach, sp.reach);
    if (strips.length > 1) burst++;
  }
  return { n, travel: Math.hypot(cx1 - cx0, cy1 - cy0), reach, burst };
}

try {
  const probe = page(640, 360, 1, null), nm = probe.names.shapes, fp = probe.fp;
  if (!fp) throw new Error("Flow's insides weren't reached");
  if (fp.SHAPES.length !== nm.length) say(`Flow has ${fp.SHAPES.length} shapes, VIZ_NAMES.shapes names ${nm.length}`);
  // every pair goesWith allows: two usual shapes, not both busy, nothing that fills the screen
  for (let a = 0; a < nm.length; a++) for (let b = 0; b < nm.length; b++) if (fp.goesWith(a, b)) {
    if (fp.solo(a) || fp.solo(b)) say(`goesWith pairs a theme's own shape: ${nm[a]} + ${nm[b]}`);
    if (fp.BUSY.includes(a) && fp.BUSY.includes(b)) say(`goesWith pairs two busy shapes: ${nm[a]} + ${nm[b]}`);
    for (const x of ["Spiral", "Starburst", "Lissajous", "DNA helix", "Square tunnel", "Infinity", "Saturn", "Jupiter", "Black Hole", "Galaxy"])
      if (nm[a] === x || nm[b] === x) say(`goesWith pairs ${x}, which is never paired: ${nm[a]} + ${nm[b]}`);
  }
  // (six seeds: with 2026-12-10's many more usual shapes, three runs' count was mostly luck; the rate stayed the same)
  // (eighteen shorter runs, 2026-12-11: six long ones still swung 7 to 14 on the same rate as the usual shapes changed)
  for (const seed of [11, 29, 47, 5, 8, 13, 21, 34, 55, 89, 3, 7, 17, 19, 23, 31, 37, 41]) pairRun(seed, 134);
  if (pairs < 8) say(`only ${pairs} second shapes came up in 40 minutes (they should still come now and then)`);
  for (const [name, th] of [["Pumpkin", "halloween"], ["Bat", "halloween"], ["Majora's Mask", "zelda"], ["Zelda logo", "zelda"], ["Mjolnir", "marvel"], ["Star eye (KISS)", "kiss"]])
    for (const m of [MOTION_MIR, MOTION_KAL, 8, -1]) mirrorRun(5, name, m, th);
  for (const th of ["halloween", "christmas", "marvel", "mario", "kiss"]) mirrorTheme(9, th, 200);
  // motion, by kind
  const kinds = { face: [], logo: [], object: [] };
  fp.SHAPES.forEach((f, i) => { const kd = fp.KIND.get(f); if (kd) kinds[kd].push(i); });
  if (kinds.face.length < 10 || kinds.logo.length < 20 || kinds.object.length < 40) say(`too few shapes with a kind: ${Object.entries(kinds).map(([k, v]) => k + " " + v.length).join(", ")}`);
  for (const kd of ["face", "logo", "object"]) for (const k of kinds[kd]) {
    if (!fp.solo(k)) say(`${nm[k]} has a kind (${kd}) but isn't a theme's own shape`);
    const off = motionRun(k, 0, 10), wild = motionRun(k, 1.6, 10), lively = kd === "face" ? motionRun(k, 1, 10) : null;
    if (!off.n || !wild.n) { say(`${nm[k]}: not drawn`); continue; }
    moved++;
    if (wild.reach > Math.max(1, off.reach) + 0.01) say(`${nm[k]} (${kd}) at Wild reaches ${wild.reach.toFixed(3)} of the screen (Off: ${off.reach.toFixed(3)}): moved off it`);
    if (off.burst) say(`${nm[k]}: a burst drawn with Theme Shape Motion off`);
    if (kd === "object" && wild.burst < wild.n * 0.9) say(`${nm[k]} (object): its burst on ${wild.burst} of ${wild.n} frames`);
    if (kd !== "object" && wild.burst) say(`${nm[k]} (${kd}): a burst drawn (only objects have one)`);
    if (kd === "face" && lively.travel < off.travel + 0.05 && lively.travel < 0.15) say(`${nm[k]} (face) hardly wanders at Lively: ${lively.travel.toFixed(3)} (Off: ${off.travel.toFixed(3)})`);
  }
} catch (e) { say("didn't run: " + (e && e.stack || e)); }
console.log(JSON.stringify({ ok: problems.length === 0, problems, frames, pairs, pairFrames, mirrorFrames, moved }));
