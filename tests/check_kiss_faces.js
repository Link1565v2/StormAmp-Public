"use strict";
// check_kiss_faces.py's node half (2026-11-25, the user: "The KISS faces in the KISS theme should never be distorted").
// Loads the REAL static/vizset.js, vizshapes.js, vizflow.js and vizmesh.js into one context with a stand-in WebGL that
// keeps what's drawn (each program's uniforms, each buffer sent), runs the visualisers' own draw() frame by frame on a
// clock this file drives (seeded random, made-up music), and measures the KISS faces (and the KISS logo) as they come out.
//  Flow:  the lines actually sent to the GPU, in screen pixels, at phone, desktop and TV canvas sizes, through every
//         Flow motion, coming in after another shape and going out before one: each frame's face is the face at rest
//         moved, turned and scaled evenly, nothing else (a similarity fit, and the distances between key points kept in
//         proportion). The trails: the field each frame is warped through (FLOW_FIELD, ported below) has to be a
//         similarity too while a face is coming, up, or its trails are still fading, so no echo of a face is bent.
//  Waves: each face's points in the model (before the camera) across frames and wildly uneven music: the distances
//         between them all kept in proportion (one rigid piece). Changing shape: with a face either side no point is a
//         blend of the two; shown by drawing the same change from (and to) two different shapes and getting the very
//         same face on screen. Screen sizes: the same frames at phone, desktop and TV sizes only scaled, never stretched.
// The only change to the files as loaded: one line before each one's closing `return { draw, ...` handing a few of its
// insides out (looked for; not found is a failure). STORMAMP_STATIC=<folder> loads the files from there instead (to
// see this check fail on older files).
// Prints JSON: {"ok": bool, "problems": [...], "flowFrames": n, "wavesFrames": n, "worst": {...}}.
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

const STATIC = process.env.STORMAMP_STATIC || path.join(__dirname, "..", "static");
const problems = [];
const say = (p) => { if (problems.length < 60) problems.push(p); };
const TOL = 2e-4;            // (worst miss allowed, as a share of the face's size: the GPU's float32 alone is ~1e-7)
const worst = { flowFit: 0, flowKeys: 0, flowTrails: 0, wavesRigid: 0, wavesSwap: 0, wavesBlend: 0, wavesSizes: 0 };
// the FLOW_FIELD shader's text (comments and spacing aside) that flowSource() below was ported from
const FIELD_HASH = "f04ba817377a";

// ---------------------------------------------------------------- a stand-in WebGL that remembers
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
// (a 2D canvas: what's set on it kept, as the palette reads fillStyle back; the rest does nothing)
const ctx2d = () => new Proxy({}, {
  get: (o, k) => (k in o ? o[k] : k === "measureText" ? () => ({ width: 10 }) : k === "getImageData" || k === "createImageData" ? () => ({ data: new Uint8ClampedArray(4 * 256) })
    : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {}),
  set: (o, k, v) => { o[k] = v; return true; } });
const THEME = { now: () => ({ id: "kiss", sky: 0 }), also: () => null, uses: () => true, palNow: null, gun() {} };

// a fresh page: the four files loaded, a seeded Math.random, a clock this file moves on
function page(w, h, seed, theme) {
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
  if (theme) sb.VizTheme = THEME;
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
  load("vizset.js"); load("vizshapes.js");
  load("vizflow.js", { at: "  return { draw, title, art,", put: "  globalThis.__flow = { SHAPES, src: FLOW_FIELD };\n" });
  load("vizmesh.js", { at: "  return { draw, lost:", put: "  globalThis.__mesh = { SHAPES, THEME_MESH, setT: (x) => { T = x; }, mixPoint: typeof mixPoint === 'undefined' ? null : mixPoint,\n" +
    "    force: (a, b, back) => { shapeA = a; shapeB = b; morph0 = (performance.now() - t0) / 1000 - (back || 0); morphLen = 3.5; nextShape = 1e9; } };\n" });
  return { sb, rec, canvas, tick: (dt) => { clock += dt * 1000; }, rnd };
}
const progWith = (pg, re) => pg.rec.progs.find((p) => p.sh.some((s) => re.test(s.src)));

// ---------------------------------------------------------------- geometry
// the best fit q ~ a*p + b, a complex (a turn and an even scale, no mirror): its worst miss, as a share of q's size
function simFit(P, Q) {
  const n = P.length; let px = 0, py = 0, qx = 0, qy = 0;
  for (let i = 0; i < n; i++) { px += P[i][0]; py += P[i][1]; qx += Q[i][0]; qy += Q[i][1]; }
  px /= n; py /= n; qx /= n; qy /= n;
  let re = 0, im = 0, pp = 0, qq = 0;
  for (let i = 0; i < n; i++) {
    const ax = P[i][0] - px, ay = P[i][1] - py, bx = Q[i][0] - qx, by = Q[i][1] - qy;
    re += ax * bx + ay * by; im += ax * by - ay * bx; pp += ax * ax + ay * ay; qq += bx * bx + by * by;
  }
  const ar = re / pp, ai = im / pp, size = Math.sqrt(qq / n) || 1;
  let miss = 0;
  for (let i = 0; i < n; i++) {
    const ax = P[i][0] - px, ay = P[i][1] - py;
    miss = Math.max(miss, Math.hypot(qx + ar * ax - ai * ay - Q[i][0], qy + ai * ax + ar * ay - Q[i][1]));
  }
  return { miss: miss / size, scale: Math.hypot(ar, ai) };
}
// the distances between key points (2D or 3D), each over the first pair's: the worst change from P to Q
function keyDrift(P, Q, idx) {
  const d = (A, i, j) => Math.hypot(A[i][0] - A[j][0], A[i][1] - A[j][1], (A[i][2] || 0) - (A[j][2] || 0));
  const r0 = d(P, idx[0], idx[1]), q0 = d(Q, idx[0], idx[1]);
  let w = 0;
  for (let i = 0; i < idx.length; i++) for (let j = i + 1; j < idx.length; j++) w = Math.max(w, Math.abs(d(Q, idx[i], idx[j]) / q0 - d(P, idx[i], idx[j]) / r0));
  return { drift: w, scale: q0 / r0 };
}
// points far enough apart to measure by (not one on top of another), spread through the list
function keysOf(P, want) {
  const out = [];
  for (let i = 0; i < P.length && out.length < want; i += Math.max(1, Math.floor(P.length / (want * 3)))) {
    if (out.every((j) => Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1], (P[i][2] || 0) - (P[j][2] || 0)) > 0.02 * spread(P))) out.push(i);
  }
  return out;
}
const spreadMemo = new WeakMap();
function spread(P) {
  if (spreadMemo.has(P)) return spreadMemo.get(P);
  let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const p of P) for (let k = 0; k < 2; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  const s = Math.max(hi[0] - lo[0], hi[1] - lo[1]) || 1; spreadMemo.set(P, s); return s;
}

// ---------------------------------------------------------------- Flow
// FLOW_FIELD (vizflow.js), ported: where each spot of the new frame is read from in the last (steps 1, fold 1, as the warp)
const fract = (x) => x - Math.floor(x), mix = (a, b, k) => a + (b - a) * k;
function flowSource(U, uv) {
  const A = U.aspect;
  let cx = (uv[0] - 0.5) * A, cy = uv[1] - 0.5;
  const r = Math.hypot(cx, cy), ang = Math.atan2(cy, cx);
  const seg = (Math.PI * 2) / 6; let fa = seg * fract(ang / seg); fa = Math.min(fa, seg - fa);
  cx = mix(cx, r * Math.cos(fa), U.kal); cy = mix(cy, r * Math.sin(fa), U.kal);
  cx = mix(cx, Math.abs(cx), U.mir);
  const a = U.rot + U.swirl * (0.7 - r) + U.twin * Math.sin(2 * ang) * (0.6 - r) + U.arms * Math.sin(5 * ang + r * 9 - U.t * 1.5);
  [cx, cy] = [Math.cos(a) * cx - Math.sin(a) * cy, Math.sin(a) * cx + Math.cos(a) * cy];
  const k = 1 + (U.zoom - 1 + U.ripple * Math.sin(r * 26 - U.t * 2.5) + U.bulge * (r - 0.3));
  cx *= k; cy *= k;
  [cx, cy] = [cx + U.wave * Math.sin(cy * 14 + U.t * 1.3), cy + U.wave * Math.cos(cx * 14 + U.t * 1.1)];
  cx /= A;
  return [cx + 0.5 + U.drift[0], cy + 0.5 + U.drift[1]];
}
// the face's centre lines out of the strip Flow sent (a pair either side of each point; the joins between lines unlit)
function centres(d, W, H) {
  const out = [];
  for (let i = 0; i + 5 < d.length; i += 6) {
    if (d[i + 2] <= 0 || d[i + 5] <= 0) continue;
    out.push([(((d[i] + d[i + 3]) / 2 + 1) / 2) * W, ((1 - (d[i + 1] + d[i + 4]) / 2) / 2) * H]);
  }
  return out;
}

// canvas sizes as viz.js / tvviz.js make them (Flow at most 1080 across full screen)
const SIZES = [["phone", 499, 1080], ["phone, turned", 1080, 499], ["in-app art box", 720, 720], ["desktop", 1080, 608], ["desktop, tall window", 900, 1000],
  ["TV", 1920, 1080], ["TV box", 1280, 720]];
const FLOW_NAMES = ["Star eye (KISS)", "Demon (KISS)", "Spaceman (KISS)", "Cat (KISS)", "The Fox (KISS)", "KISS logo",
  "Ace Frehley Les Paul (KISS)", "Gene Simmons Axe Bass (KISS)", "Cracked Mirror PS10 (KISS)"];
let flowFrames = 0, wavesFrames = 0;

function flowRun(sizeName, W, H, face, fname, motion, seed) {
  const pg = page(W, H, seed, false), F = pg.sb.__cfg.c.flow;
  const viz = vm.runInContext("VizFlow", pg.sb)(pg.canvas);
  const warp = progWith(pg, /uniform sampler2D prev/), shapeP = progWith(pg, /uniform float bright/);
  if (!warp || !shapeP) { say("Flow: its warp or shape program wasn't found"); return; }
  F.sparks = false; F.title = false; F.art = false; F.second = false; F.particles = false; F.lights = false; F.coverDrift = false; F.pictures = "off"; F.motion = motion;
  const lv = new Float32Array(64);
  const music = () => { for (let i = 0; i < 64; i++) lv[i] = pg.rnd() < 0.15 ? 0 : pg.rnd() ** 0.7; return pg.rnd() < 0.2 ? pg.rnd() : 0; };
  const where = `Flow ${fname} at ${sizeName} (${W}x${H}), motion ${motion < 0 ? "any" : motion}`;
  let rest = null, keys = null, tNow = 0, gone = null, left = 0;
  // something else (time for a ripple or swirl to bend the trails) for 3 s, the face for 6, something else for 8 (its trails
  // fading). A KISS face is shown alone: the one going fades out over 1.25 s, then the one coming fades in
  for (const [shape, secs] of [[0, 3], [face, 6], [3, 8]]) {
    F.shape = shape;
    for (let f = 0; f < secs * 30; f++) {
      pg.rec.bufs.length = 0;
      pg.tick(1 / 30); tNow += 1 / 30;
      viz.draw(lv, music());
      const strip = pg.rec.bufs.filter((b) => b.p === shapeP).pop();
      // (only the face in the strip: coming fully in, or going. Picked by hand (F.shape), a change is quick since 2026-12-11:
      // the one going is gone in 0.4 s (12 frames), not 1.25)
      const alone = shape === face ? f >= 38 : gone !== null && f < 11;
      const P = alone && strip ? centres(strip.d, W, H) : [];
      if (P.length) {
        flowFrames++;
        if (!rest) { rest = P; keys = keysOf(P, 12); }
        else if (P.length !== rest.length) say(`${where}, ${tNow.toFixed(2)} s: ${P.length} points drawn, ${rest.length} before: its parts changed`);
        else {
          const fit = simFit(rest, P), kd = keyDrift(rest, P, keys);
          worst.flowFit = Math.max(worst.flowFit, fit.miss); worst.flowKeys = Math.max(worst.flowKeys, kd.drift);
          if (fit.miss > TOL) say(`${where}, ${tNow.toFixed(2)} s: drawn ${(fit.miss * 100).toFixed(2)}% off its shape at rest (distorted)`);
          if (kd.drift > TOL) say(`${where}, ${tNow.toFixed(2)} s: the distances between its key points changed by ${(kd.drift * 100).toFixed(2)}%`);
        }
      }
      // the trails, from when the face is chosen until its last trail has faded right out (the warp's own fade each
      // frame, then less 0.006: its brightest left at full, followed down to nothing)
      const U = warp.vals;
      if (shape === face) left = 1; else if (left > 0) left = Math.max(0, left * U.decay - 0.006);
      if (shape === face || left > 0) {
        const A = [], B = [];
        for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
          const uv = [0.08 + (0.84 * i) / 8, 0.08 + (0.84 * j) / 8], q = flowSource(U, uv);
          A.push([(uv[0] - 0.5) * U.aspect, uv[1] - 0.5]); B.push([(q[0] - 0.5) * U.aspect, q[1] - 0.5]);
        }
        // (the face fades in over 1.25 s after the other fades out: the field has that long to straighten)
        const due = shape === face && f < 38;
        const fit = simFit(A, B);
        if (!due) worst.flowTrails = Math.max(worst.flowTrails, fit.miss);
        // (the new kinds of motion and the second motion in part of the screen (vizflow.js FAMILY, 2026-12-10) aren't
        // ported: they must be fully off whenever the trails are checked)
        if (!due && ((U.famW || 0) > 0 || (U.mixW || 0) > 0)) say(`${where}, ${tNow.toFixed(2)} s: a new kind of motion (${(U.famW || 0).toFixed(4)}) or a second motion (${(U.mixW || 0).toFixed(4)}) still on the trails`);
        if (!due && fit.miss > TOL) say(`${where}, ${tNow.toFixed(2)} s (${shape === face ? "face up" : "its trails fading"}): the trails bent ${(fit.miss * 100).toFixed(2)}% (swirl ${U.swirl.toFixed(4)}, ripples ${U.ripple.toFixed(4)}, kaleidoscope ${U.kal.toFixed(3)}, mirror ${U.mir.toFixed(3)}, lens ${U.bulge.toFixed(4)}, liquid ${U.wave.toFixed(4)}, butterfly ${U.twin.toFixed(3)}, pinwheel ${U.arms.toFixed(3)})`);
      }
    }
    if (shape === face) gone = tNow;
  }
  if (!rest) say(`${where}: the face was never drawn`);
  return rest;
}

// ---------------------------------------------------------------- Waves
const COLS = 49, ROWS = 36;
const cells = (f, h) => { const out = []; for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) out.push(f(c / (COLS - 1), r / (ROWS - 1), h(r, c))); return out; };
function wavesModel(me, k, name, rnd) {
  const f = me.SHAPES[k];
  if (!f.rigid) say(`Waves ${name}: not marked rigid (it would be morphed into the next shape)`);
  let rest = null, keys = null;
  for (let i = 0; i < 90; i++) {
    me.setT(i * 1.37);
    const uneven = i % 3 === 0 ? () => 0 : i % 3 === 1 ? () => 1 : () => rnd();         // (silence, flat out, and every cell its own)
    const P = cells(f, uneven).map((p) => [p[0], p[1], p[2]]);
    if (!rest) { rest = P; keys = keysOf(P, 40); continue; }
    const kd = keyDrift(rest, P, keys);
    worst.wavesRigid = Math.max(worst.wavesRigid, kd.drift);
    if (kd.drift > TOL) { say(`Waves ${name}, frame ${i}: the distances between its points changed by ${(kd.drift * 100).toFixed(2)}% (it bends with the music)`); break; }
    if (Math.abs(kd.scale - 1) > 0.35) say(`Waves ${name}, frame ${i}: scaled ${kd.scale.toFixed(2)}x`);
    wavesFrames++;
  }
  // changing shape: the face's side of mixPoint is always the face, scaled evenly
  if (!me.mixPoint) { say("vizmesh.js: no mixPoint() (changing shape can't be checked)"); return; }
  me.setT(5);
  const other = cells(me.SHAPES[0], () => 0.5), face = cells(f, () => 0.5);
  for (const going of [false, true]) for (let m = 0; m <= 1.0001; m += 0.05) {
    const mixed = face.map((q, i) => (going ? me.mixPoint(q, other[i], m, true) : me.mixPoint(other[i], q, m, true)));
    const faceShown = going ? m < 0.5 : m >= 0.5;
    if (!faceShown) continue;
    let s = null, w = 0;
    mixed.forEach((p, i) => { const q = face[i], l = Math.hypot(q[0], q[1], q[2]); if (l < 1e-6) return;
      const si = (p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) / (l * l); if (s === null) s = si;
      w = Math.max(w, Math.hypot(p[0] - s * q[0], p[1] - s * q[1], p[2] - s * q[2]) / l); });
    worst.wavesSwap = Math.max(worst.wavesSwap, w);
    if (w > TOL) say(`Waves ${name}, ${going ? "going" : "coming"} at ${m.toFixed(2)} of the change: ${(w * 100).toFixed(2)}% off the face scaled evenly (blended with the other shape)`);
  }
}
// draw() itself: the same change to (or from) the face, from two different shapes, has to show the very same face
const VS = 6;
function wavesFrame(pg, viz, lv) {
  pg.rec.bufs.length = 0; pg.tick(1 / 30);
  for (let i = 0; i < 64; i++) lv[i] = pg.rnd() ** 0.7;
  viz.draw(lv, pg.rnd() < 0.2 ? pg.rnd() : 0);
  const b = pg.rec.bufs.find((x) => x.d.length === COLS * ROWS * VS);   // (VS: values a point, 6 since 2026-12-10: the music there too)
  return b ? b.d : null;
}
function wavesBlend(k, name, going) {
  const runs = [0, 1].map((j) => {
    const pg = page(1080, 608, 99, true), viz = vm.runInContext("VizMesh", pg.sb)(pg.canvas), me = pg.sb.__mesh, lv = new Float32Array(64);
    for (let i = 0; i < 20; i++) wavesFrame(pg, viz, lv);                    // (settled in)
    me.force(going ? k : j ? 2 : 0, going ? (j ? 2 : 0) : k);
    const frames = []; for (let i = 0; i < 105; i++) frames.push(wavesFrame(pg, viz, lv));
    return frames;
  });
  // m (the change's eased progress) passes a half at 1.75 s: frames 53+ show only what's coming, 0-51 only what's going
  // (force sets a 3.5 s change, 2026-12-21: Waves' own usual is 6 s now, the swap by m the same whatever the length)
  let seen = 0;
  for (let i = 0; i < 105; i++) {
    const faceShown = going ? i <= 50 : i >= 54;
    if (!faceShown || !runs[0][i] || !runs[1][i]) continue;
    let w = 0, size = 0;
    for (let c = 0; c < COLS * ROWS; c++) { const o = c * VS; w = Math.max(w, Math.hypot(runs[0][i][o] - runs[1][i][o], runs[0][i][o + 1] - runs[1][i][o + 1])); size = Math.max(size, Math.abs(runs[0][i][o]), Math.abs(runs[0][i][o + 1])); }
    w /= size || 1;
    worst.wavesBlend = Math.max(worst.wavesBlend, w);
    if (w > TOL) { say(`Waves ${name}, ${going ? "going" : "coming in"}, frame ${i} of the change: it depends on the other shape by ${(w * 100).toFixed(2)}% (morphed with it)`); break; }
    wavesFrames++; seen++;
  }
  if (!seen) say(`Waves ${name}, ${going ? "going" : "coming in"}: no frame's points found to compare (the frame's array not the size looked for?)`);
}
// the same frames at every size: only scaled (and moved), never stretched
function wavesSizes(k, name) {
  const runs = SIZES.map(([sn, W, H]) => {
    const pg = page(W, H, 5, true), viz = vm.runInContext("VizMesh", pg.sb)(pg.canvas), me = pg.sb.__mesh, lv = new Float32Array(64);
    me.force(k, k, 100);
    const out = []; for (let i = 0; i < 40; i++) { const d = wavesFrame(pg, viz, lv); if (i % 4 === 3) out.push(d); }
    return { sn, W, H, out };
  });
  for (let f = 0; f < runs[0].out.length; f++) {
    const px = (r) => { const d = r.out[f], P = []; for (let c = 0; c < COLS * ROWS; c++) P.push([((d[c * VS] + 1) / 2) * r.W, ((1 - d[c * VS + 1]) / 2) * r.H]); return P; };
    const P0 = px(runs[0]);
    for (const r of runs.slice(1)) {
      const fit = simFit(P0, px(r));
      worst.wavesSizes = Math.max(worst.wavesSizes, fit.miss);
      if (fit.miss > TOL) say(`Waves ${name} at ${r.sn} (${r.W}x${r.H}) against ${runs[0].sn}: stretched ${(fit.miss * 100).toFixed(2)}%`);
      wavesFrames++;
    }
  }
}

// ---------------------------------------------------------------- run
try {
  const probe = page(640, 360, 1, false);
  vm.runInContext("VizFlow", probe.sb)(probe.canvas); vm.runInContext("VizMesh", probe.sb)(probe.canvas);
  const names = probe.sb.__names, fl = probe.sb.__flow, me = probe.sb.__mesh;
  if (!fl || !me || !names) throw new Error("the visualisers' insides weren't reached");
  const norm = fl.src.replace(/\/\/[^\n]*/g, "").replace(/\s+/g, " ").trim();
  const hash = crypto.createHash("sha1").update(norm).digest("hex").slice(0, 12);
  if (hash !== FIELD_HASH) say(`vizflow.js FLOW_FIELD changed (now ${hash}): port it again into flowSource() here, look at whether a new term bends the picture, then put the new hash in FIELD_HASH`);
  // Flow: the KISS theme's own shapes, by name, every one of them a face or the logo
  const kissFlow = FLOW_NAMES.map((n) => names.shapes.indexOf(n));
  if (kissFlow.some((k) => k < 0)) throw new Error("Flow's KISS shapes not all found by name");
  for (const [sn, W, H] of SIZES) {
    const motions = sn === "desktop" ? Array.from({ length: 18 }, (_, i) => i) : [-1, 3, 12];
    // (18-29: the new kinds, held (2026-12-10): on the desktop, with the first face only, to keep within the time)
    kissFlow.forEach((k, i) => { for (const m of motions.concat(sn === "desktop" && i === 0 ? Array.from({ length: 12 }, (_, j) => 18 + j) : [])) flowRun(sn, W, H, k, FLOW_NAMES[i], m, 7 + i * 31 + m * 3); });
  }
  // Waves: every shape the KISS theme shows
  const kissMesh = me.THEME_MESH.kiss;
  if (!kissMesh || kissMesh.length < 5) throw new Error("Waves' KISS shapes weren't found");
  for (const k of kissMesh) {
    const name = names.waveShapes[k] || `shape ${k}`;
    wavesModel(me, k, name, probe.rnd);
    wavesBlend(k, name, false); wavesBlend(k, name, true);
    wavesSizes(k, name);
  }
} catch (e) { say("didn't run: " + (e && e.stack || e)); }

console.log(JSON.stringify({ ok: !problems.length, problems, flowFrames, wavesFrames, worst }));
