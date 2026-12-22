"use strict";
// check_band_solids.py's node half (2026-11-25, the user: Waves shapes are solid 3D, a slab or a built model, never
// flat; "Logos to be 3d as previous"). Loads the REAL static/vizset.js, vizshapes.js and vizmesh.js with a stand-in
// WebGL, and for every Waves shape of the Bullet For My Valentine and Three Days Grace themes, at many moments with
// made-up music:
//  - not flat: the points it shows reach at least MIN_DEPTH in depth (front to back), at every moment;
//  - not a relief: a relief (vizmesh relief()) is a height field, each point at its own cell's place across the screen
//    and only its depth changing; here no more than a tenth of the points shown may sit at their cell's place;
//  - the logos are the solids they were before 2026-11-25 (built from the simplified outlines: two rows per outline).
// STORMAMP_STATIC=<folder> loads the files from there instead (to see this fail on older files).
// Prints JSON: {"ok": bool, "problems": [...], "checked": n}.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const STATIC = process.env.STORMAMP_STATIC || path.join(__dirname, "..", "static");
const MIN_DEPTH = 0.05;
const problems = [];
const say = (p) => { if (problems.length < 60) problems.push(p); };

const gl = new Proxy({}, { get: (o, k) => (typeof k === "string" && /^[A-Z_0-9]+$/.test(k) ? k
  : k === "getShaderParameter" || k === "getProgramParameter" ? () => true : k === "getShaderInfoLog" || k === "getProgramInfoLog" ? () => ""
  : () => ({})) });
const ctx2d = () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === "measureText" ? () => ({ width: 10 })
  : k === "getImageData" || k === "createImageData" ? () => ({ data: new Uint8ClampedArray(4 * 256) })
  : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
let clock = 1000, seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const M = Object.create(Math); M.random = rnd;
const canvas = { width: 800, height: 450, style: {}, getContext: (kind) => (kind === "2d" ? ctx2d() : gl), addEventListener() {}, removeEventListener() {},
  getBoundingClientRect: () => ({ width: 800, height: 450, left: 0, top: 0 }) };
const store = {};
const sb = {
  console, Math: M, JSON, Date, Float32Array, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Uint8ClampedArray,
  Array, Object, Map, Set, WeakMap, Promise, Symbol, Number, String, Boolean, Error, RegExp, Infinity, NaN, isFinite, parseFloat, parseInt, Proxy,
  setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0,
  performance: { now: () => clock }, navigator: { userAgent: "node", hardwareConcurrency: 4 },
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
  document: { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => ctx2d() }), getElementById: () => null, querySelector: () => null, body: { appendChild() {} }, addEventListener() {} },
  addEventListener() {}, devicePixelRatio: 1, innerWidth: 800, innerHeight: 450,
};
sb.window = sb; sb.globalThis = sb;
vm.createContext(sb);
function load(name, hook) {
  let src = fs.readFileSync(path.join(STATIC, name), "utf8");
  if (hook) {
    const n = src.split(hook.at).length - 1;
    if (n !== 1) throw new Error(`${name}: its closing "${hook.at.trim()}" was found ${n} times (want 1)`);
    src = src.replace(hook.at, hook.put + hook.at);
  }
  vm.runInContext(src + "\n;globalThis.__shapes = typeof VizShapes === 'undefined' ? globalThis.__shapes : VizShapes;" +
    "\n;globalThis.__names = typeof VIZ_NAMES === 'undefined' ? globalThis.__names : VIZ_NAMES;", sb, { filename: name });
}
let checked = 0;
try {
  load("vizset.js"); load("vizshapes.js");
  load("vizmesh.js", { at: "  return { draw, lost:", put: "  globalThis.__mesh = { SHAPES, THEME_MESH, COLS, ROWS, setT: (x) => { T = x; } };\n" });
  sb.VizMesh(canvas);
  const { SHAPES, THEME_MESH, COLS, ROWS, setT } = sb.__mesh;
  const names = (sb.__names && sb.__names.waveShapes) || [];
  const ids = [...new Set([...(THEME_MESH.bfmv || []), ...(THEME_MESH.tdg || [])])];
  if (ids.length < 8) say(`only ${ids.length} BFMV and Three Days Grace shapes found in THEME_MESH (want 8 or more)`);
  let t = 3;
  for (const id of ids) {
    const f = SHAPES[id], label = `Waves shape ${id} (${names[id] || "?"})`;
    if (typeof f !== "function") { say(`${label}: not a shape`); continue; }
    for (let k = 0; k < 24; k++) {
      t += 0.37 + 0.05 * (k % 5);
      setT(t);
      const loud = k % 3 === 0 ? 1 : k % 3 === 1 ? 0 : 0.5;
      let zmin = Infinity, zmax = -Infinity, shown = 0, onGrid = 0;
      // (a whole frame first, so a shape that redraws once a frame has its frame; then each cell asked again, quiet)
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) f(c / (COLS - 1), r / (ROWS - 1), loud * rnd());
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const u = c / (COLS - 1), v = r / (ROWS - 1), a = f(u, v, 0);
        const vis = a.length > 4 ? a[4] : 1;
        if (vis <= 0.01) continue;
        shown++;
        zmin = Math.min(zmin, a[2]); zmax = Math.max(zmax, a[2]);
        if (Math.abs(a[0] - (u - 0.5) * 2.5) < 1e-6 && Math.abs(a[1] - (0.5 - v) * 1.9) < 1e-6) onGrid++;
      }
      checked++;
      if (!shown) { say(`${label} at t=${t.toFixed(2)}: nothing shown`); continue; }
      if (zmax - zmin < MIN_DEPTH) say(`${label} at t=${t.toFixed(2)}: flat (depth ${(zmax - zmin).toFixed(3)}, want ${MIN_DEPTH} or more)`);
      if (onGrid > shown / 10) say(`${label} at t=${t.toFixed(2)}: a relief (${onGrid} of ${shown} points at their own cell's place, only their depth set)`);
    }
  }
  // the logos: the solids from before 2026-11-25 (logoSolid of the simplified outlines), the new wordmarks the same way
  const V = sb.__shapes;
  const want = { bfmv: [["BFMV_LOGO_W", 1.2]], tdg: [["TDG_LOGO_W", 1], ["TDG_2018_W", 0.9], ["TDG_2024", 0.9]] };
  for (const [theme, list] of Object.entries(want)) for (const [key, scale] of list) {
    const L = V[key];
    if (!L) { say(`vizshapes.js has no ${key}`); continue; }
    // logoSolid puts the first outline's points along the front row from the grid's first cell. The model turns about
    // the upright and lifts as a whole, which keeps the distances between them and their heights apart: so one of the
    // theme's shapes must have, between its first cell and each of the next four, the outline's distance and height apart
    const cell = (k) => [k / (COLS - 1), 0];
    const found = (THEME_MESH[theme] || []).some((id) => {
      setT(t += 1);
      SHAPES[id](0, 0, 0);
      const p0 = SHAPES[id](...cell(0), 0.5);
      for (let k = 1; k <= 4; k++) {
        const p = SHAPES[id](...cell(k), 0.5), a = L[0][0], b = L[0][k];
        const want = Math.hypot(b[0] - a[0], b[1] - a[1]) * scale, got = Math.hypot(p[0] - p0[0], p[1] - p0[1], p[2] - p0[2]);
        if (Math.abs(got - want) > 1e-6 || Math.abs((p[1] - p0[1]) - (b[1] - a[1]) * scale) > 1e-6) return false;
      }
      return true;
    });
    if (!found) say(`${key}: no ${theme} Waves shape is the solid built from it (its first point not at the grid's first cell)`);
  }
} catch (e) {
  say("could not load or run the visualisers: " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e));
}
console.log(JSON.stringify({ ok: problems.length === 0, problems, checked }));
