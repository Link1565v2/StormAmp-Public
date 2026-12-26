"use strict";
// check_viz_perf.py's node half: the visualisers' share of the 2026-11-27 audit's L29 (performance), the real files in
// a node vm with stand-ins, on a clock this file drives.
//  1. viz.js: Flow, Waves and Pipes made only for the one showing (asking whether one works here makes nothing), the
//     others let go when it changes, all of them half a minute after it stops showing; WebGL lost: Bars meanwhile,
//     and a fresh one made once it's given back.
//  2. vizflow.js, vizmesh.js, vizpipes.js: free() deletes everything each made on the GPU and shrinks its canvas.
//  3. vizmesh.js: the frame's arrays made once (mixPoint and hsv into the frame's own; both shapes still asked every
//     point), giving the very same numbers.
//  4. vizvapor.js: Grid Mountains' mountains drawn once a size; Neon City's Like Bars windows from two pictures a
//     building, not one a building a level; the same pixels as before (on a small stand-in canvas that really draws).
//  5. vizpsalm.js: a change of size makes its pictures again at once, but a size that keeps changing doesn't make them
//     every frame (stretched till it's held still a moment); pictures that only depend on their own size are kept.
//  6. viz.js itself, whole, with stand-ins for the page (the 2026-11-27 review of the above): none of the six files
//     asked for at launch, whatever was last showing; one that fails leaves Bars in its place and the rest working,
//     and is asked for again the next time Now Playing opens (once); the wait for them has an end; the WebGL one
//     that showed last is kept (Waves isn't made again each time it's come back to), one at most.
// STORMAMP_STATIC=<folder> loads the files from there instead (to see this fail on the files before the fixes).
const fs = require("fs"), path = require("path"), vm = require("vm");
const STATIC = process.env.STORMAMP_STATIC || path.join(__dirname, "..", "static");
const read = (f) => fs.readFileSync(path.join(STATIC, f), "utf8").replace(/\r\n/g, "\n");
// how many files viz.js reads once Now Playing opens (VIZ_LATER: more keep coming with each visualiser, 2026-12-26)
const LATER_N = (/const VIZ_LATER = \[([^\]]*)\]/.exec(read("viz.js"))[1].match(/"[^"]+"/g) || []).length;
let fails = 0;
const ok = (c, what) => { console.log(`  ${c ? "ok  " : "FAIL"} ${what}`); if (!c) fails++; };
const cut = (src, a, b, what) => { const i = src.indexOf(a), j = src.indexOf(b, i + 1); if (i < 0 || j < 0) { ok(false, `${what}: not found`); return ""; } return src.slice(i, j); };

// ---------------------------------------------------------------- 1. viz.js: only the one showing made
console.log("1. viz.js: Flow, Waves and Pipes made only while they show");
{
  const viz = read("viz.js");
  const part = cut(viz, "  // Flow, Waves and Pipes: made (flowOk", "\n  function webAudio()", "viz.js's WebGL ones");
  const made = [], freed = [], listen = {};
  const canvas = (name) => ({ name, addEventListener: (ev, f) => { listen[name + ":" + ev] = f; } });
  const kind = (name, cv) => { const o = { name, lostNow: false, lost: () => o.lostNow, free: () => { freed.push(name); }, draw() {} }; made.push(name); return o; };
  const T = { probes: 0, drawn: 0, filled: 0 };
  const W = {
    VizFlow: (cv) => kind("flow", cv), VizMesh: (cv) => kind("waves", cv), VizPipes: (cv) => kind("pipes", cv),
  };
  const doc = { createElement: () => ({ getContext: () => { T.probes++; return { getExtension: () => ({ loseContext() { T.lostProbe = true; } }) }; } }) };
  const mk = new Function("window", "document", "cvFlow", "cvWaves", "cvPipes", "T", "VizFlow", "VizMesh", "VizPipes", "cvGazer", "VizGazer", `
    let late = 2, style = "bars", raf = 1, titled = "x", flow, waves, pipes, gazer;
    const later = () => {}, lateHas = () => true, dlog = () => {}, console = { warn() {} }, timed = (n, f) => f(), shapeSaid = () => {}, flowGate = () => true, VIZ_NAMES = { shapes: [], waveShapes: [] }, VizQual = { fine: () => 0 };
    const art = {}, pickFill = () => { T.filled++; }, nextShown = () => {}, draw = () => { T.drawn++; };
    ${part}
    return { set style(s) { style = s; }, set raf(r) { raf = r; }, get titled() { return titled; }, glNow, glWorks, glLetGo, made: () => [flow, waves, pipes, gazer] };`);
  const V = mk(W, doc, canvas("flow"), canvas("waves"), canvas("pipes"), T, W.VizFlow, W.VizMesh, W.VizPipes, canvas("gazer"), (cv) => kind("gazer", cv));
  ok(V.glWorks("flow") && V.glWorks("gazer") && V.glWorks("waves") && V.glWorks("pipes") && !made.length, "asking whether each works here (the dropdown, the taps) makes none of them");
  ok(T.probes === 1 && T.lostProbe, "...WebGL asked about once, on a canvas of its own let go at once");
  V.style = "flow"; let gv = V.glNow(); V.glLetGo(gv);
  ok(made.join() === "flow" && gv && gv.name === "flow", "Flow shown: only Flow made");
  V.style = "waves"; gv = V.glNow(); V.glLetGo(gv);
  ok(made.join() === "flow,waves" && freed.join() === "flow" && V.made()[0] === undefined && V.titled === null, "on to Waves: Waves made, Flow let go (its things freed; its title handed again when it's back)");
  V.style = "bars"; gv = V.glNow(); V.glLetGo(gv);
  ok(freed.join() === "flow" && V.made()[1] && V.made()[0] === undefined && V.made()[2] === undefined, "on to Bars: Waves, the one that showed last, kept (not made again when it's come back to)");
  V.style = "waves"; gv = V.glNow(); V.glLetGo(gv);
  ok(made.join() === "flow,waves" && gv === V.made()[1], "...back to Waves: the same one, nothing made");
  V.style = "pipes"; V.glLetGo(V.glNow());
  ok(freed.join() === "flow,waves" && made.join() === "flow,waves,pipes", "on to Pipes: Waves let go then (one kept at most)");
  V.glLetGo(null); V.glLetGo(null);
  ok(freed.join() === "flow,waves" && V.made()[2], "Pipes, then none showing (each frame of Bars, the half minute's timer): Pipes kept, the other two gone");
  // (Star Gazer, 2026-12-19: as the others)
  V.style = "gazer"; gv = V.glNow(); V.glLetGo(gv);
  ok(gv && gv.name === "gazer" && freed.join() === "flow,waves,pipes" && !V.made()[2], "on to Star Gazer: it's made, Pipes let go");
  ok(listen["gazer:webglcontextlost"] && listen["gazer:webglcontextrestored"], "...and its canvas is watched for the GPU taking it back");
  V.style = "pipes"; V.glLetGo(V.glNow()); made.pop(); freed.length = 2; made.length = 3;
  ok(/const gv = glNow\(\), flowNow = !!gv;\n    glLetGo\(gv\);/.test(viz), "draw(): each frame, the ones not showing let go");
  {
    // sync()'s timer, run as it is: shown, then not (sync runs every 2 s while Now Playing's open: set once, never put off)
    const line = (/\n( *if \(show\) \{ clearTimeout\(glTimer\);[^\n]*)/.exec(cut(viz, "  function sync() {", "  function toggle()", "viz.js's sync()")) || [, ""])[1];
    const timers = [], S = { raf: 0, let: 0 };
    const run = new Function("setTimeout", "clearTimeout", "S", "glLetGo", `let glTimer = 0; return (show) => { const raf = S.raf; ${line}
 };`)(
      (f, ms) => { timers.push({ f, ms, on: true }); return timers.length; }, (t) => { if (timers[t - 1]) timers[t - 1].on = false; }, S, () => { S.let++; });
    run(true); run(false); run(false); run(false);
    const live = timers.filter((t) => t.on);
    ok(line && live.length === 1 && live[0].ms === 30000, "sync(): not showing (Now Playing closed, the visualiser off, the screen locked): one timer, half a minute, however often sync runs");
    if (live[0]) { live[0].on = false; live[0].f(); }
    ok(S.let === 1, "...then they're let go (but for the one that showed last: glLetGo)");
    run(false); run(true);
    ok(timers.filter((t) => t.on).length === 0, "...and shown again before then: the timer's called off");
  }
  ok(/const works = \(s\) => vizOn\(s\) && \(VIZ_GL\.includes\(s\) \? glWorks\(s\) : late < 2 \|\| lateHas\(s\)\);/.test(viz), "works() asks glWorks, which makes nothing");
  ok(/const canStep = \(\) => \(!raf && VIZ_GL\.indexOf\(style\) >= 0 \? style !== "gazer" && works\(style\) : !!stepper\(\)\);/.test(viz) && /function nextShown\(\) \{ const can = canStep\(\)/.test(viz),
    "the Next Shape buttons, while it isn't showing, don't make one just to ask");
  ok(/next: \(\) => \(raf \? stepNow\(\)\?\.next\(\) : undefined\)/.test(viz), "Settings' Next (Viz.next) makes nothing while it isn't showing");
  // lost and given back
  V.style = "waves"; gv = V.glNow(); V.glLetGo(gv);
  const lostOne = gv, f0 = freed.length;
  let prevented = false;
  listen["waves:webglcontextlost"]({ preventDefault: () => { prevented = true; } });
  gv.lostNow = true;
  ok(prevented && V.glNow() === null && !V.glWorks("waves"), "WebGL lost: asked to be given back; Bars in its place meanwhile, and it's passed over");
  V.glLetGo(null);
  const n = made.length;
  ok(V.glNow() === null && made.length === n, "...and not made again while it's lost");
  T.drawn = 0;
  listen["waves:webglcontextrestored"]();
  gv = V.glNow();
  ok(gv && gv.name === "waves" && made.length === n + 1 && !gv.lostNow && T.drawn === 1 && T.filled > 0, "given back: a fresh Waves made, drawn at once, the dropdown filled again");
  ok(gv !== lostOne && freed.slice(f0).filter((x) => x === "waves").length === 1, "...the old one told to let go first (free()), though it showed last");
  ok(["flow", "waves", "pipes"].every((s) => listen[s + ":webglcontextlost"] && listen[s + ":webglcontextrestored"]), "all three canvases listen for it");
}

// ---------------------------------------------------------------- 2. free(): everything made on the GPU deleted
console.log("2. free(): Flow, Waves and Pipes let go of all they made");
function countingGL() {
  const live = new Map(), R = { made: 0, deleted: 0, live, badDelete: 0 };
  const api = {
    getProgramParameter: () => true, getShaderParameter: () => true, getShaderInfoLog: () => "", getProgramInfoLog: () => "",
    getActiveUniform: () => ({ name: "u" }), getAttribLocation: () => 0, getUniformLocation: (p, n) => n, isContextLost: () => false,
  };
  for (const k of ["Buffer", "Texture", "Program", "Shader", "Framebuffer", "Renderbuffer"]) {
    api["create" + k] = () => { const o = { k }; live.set(o, k); R.made++; return o; };
    api["delete" + k] = (o) => { if (!o) return; if (!live.has(o) || live.get(o) !== k) R.badDelete++; live.delete(o); R.deleted++; };
  }
  const gl = new Proxy(api, { get(o, k) { if (k === "rec") return R; if (k in o) return o[k]; if (typeof k === "string" && /^[A-Z_0-9]+$/.test(k)) return 1; return () => ({}); } });
  return gl;
}
const ctx2d = () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === "getImageData" ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k === "createImageData" ? (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) : k === "measureText" ? () => ({ width: 10 }) : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
function glWorld(files) {
  let clock = 1000;
  const images = [];
  const sb = { console, Math, JSON, Date, Float32Array, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Uint8ClampedArray,
    Array, Object, Map, Set, WeakMap, Promise, Symbol, Number, String, Boolean, Error, RegExp, Infinity, NaN, isFinite, parseFloat, parseInt, Proxy,
    setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame: () => 0, performance: { now: () => clock }, navigator: { userAgent: "node" },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, matchMedia: () => ({ matches: false }),
    document: { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => ctx2d() }), addEventListener() {} },
    Image: function () { const im = { onload: null }; images.push(im); return im; }, addEventListener() {}, devicePixelRatio: 1 };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  for (const f of files) vm.runInContext(read(f), sb, { filename: f });
  return { sb, images, tick: () => { clock += 1000 / 60; } };
}
{
  const lv = new Float32Array(64).fill(0.5);
  for (const [name, files, ctor] of [["Flow", ["vizset.js", "vizshapes.js", "vizflow.js"], "VizFlow"], ["Waves", ["vizset.js", "vizshapes.js", "vizmesh.js"], "VizMesh"], ["Pipes", ["vizset.js", "vizpipes.js"], "VizPipes"]]) {
    const w = glWorld(files), gl = countingGL(), cv = { width: 640, height: 360, style: {}, getContext: () => gl, addEventListener() {} };
    const v = vm.runInContext(ctor, w.sb)(cv);
    if (!v || typeof v.free !== "function") { ok(false, `${name}: no free()`); continue; }
    for (let i = 0; i < 90; i++) { w.tick(); v.draw(lv, i % 30 ? 0 : 0.8); }
    if (v.title) { v.title("A Song", "An Artist"); for (let i = 0; i < 30; i++) { w.tick(); v.draw(lv, 0); } }
    cv.width = 1280; cv.height = 720; for (let i = 0; i < 5; i++) { w.tick(); v.draw(lv, 0); }   // (a new size: Flow's pictures made again)
    const R = gl.rec, before = R.live.size;
    v.free();
    for (const im of w.images) if (im.onload) im.onload();                                      // (a picture that comes after it's gone)
    ok(before > 0 && R.live.size === 0 && R.badDelete === 0, `${name}: free() deletes all ${before} things it had on the GPU (${R.made} made in all, ${R.live.size} left)`);
    ok(cv.width === 1 && cv.height === 1, `${name}: ...and shrinks its canvas (the drawing buffer goes with it)`);
    // (its WebGL lost as it's made: null, nothing made on it. Only a plain true counts: a stand-in's {} isn't "lost")
    const w2 = glWorld(files), gone = countingGL(), base = Object.create(gone);
    base.isContextLost = () => true;
    const lostGl = new Proxy(base, { get: (o, k) => (k === "isContextLost" ? o.isContextLost : gone[k]) });
    let v2, threw2 = null;
    try { v2 = vm.runInContext(ctor, w2.sb)({ width: 640, height: 360, style: {}, getContext: () => lostGl, addEventListener() {} }); } catch (e) { threw2 = e; }
    ok(!threw2 && v2 === null && gone.rec.made === 0, `${name}: made while its WebGL is lost: null (viz.js makes a fresh one once it's back), nothing made on it`);
  }
}

// ---------------------------------------------------------------- 3. Waves: the frame's arrays made once
console.log("3. Waves: each frame's points and colours into arrays made once");
{
  const src = read("vizmesh.js");
  const w = glWorld(["vizset.js", "vizshapes.js"]);
  const at = "  return { draw, lost:";
  const body = src.replace(at, "  globalThis.__m = { mixPoint, hsv };\n" + at);
  vm.runInContext(body, w.sb, { filename: "vizmesh.js" });
  const gl = countingGL();
  vm.runInContext("VizMesh", w.sb)({ width: 64, height: 36, getContext: () => gl, addEventListener() {} });
  const M = w.sb.__m;
  // the colours: the same as the table it was before
  const oldHsv = (h, s, v) => { h = ((h % 1) + 1) % 1; const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), x = v * (1 - (1 - f) * s); return [[v, x, p], [q, v, p], [p, v, x], [p, q, v], [x, p, v], [v, p, q]][i % 6]; };
  let worst = 0; const out = [0, 0, 0];
  for (let i = 0; i < 5000; i++) { const h = i / 997 - 2.3, s = (i % 13) / 12, v = (i % 7) / 6, a = oldHsv(h, s, v), b = M.hsv(h, s, v, out); if (b !== out) worst = 1; for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(a[c] - b[c])); }
  ok(worst === 0, "hsv() into the frame's array: the very same colours as before");
  // the mix: the same numbers, into the array given
  const oldMix = (a, b, m, swap) => { if (swap) { const going = m < 0.5, q = going ? a : b, k = going ? 1 - 2 * m : 2 * m - 1, s = 0.7 + 0.3 * k; return [q[0] * s, q[1] * s, q[2] * s, q[3] || 0, (q.length > 4 ? q[4] : 1) * k]; }
    const va = a.length > 4 ? a[4] : 1; return [a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m, a[2] + (b[2] - a[2]) * m, (a[3] || 0) + ((b[3] || 0) - (a[3] || 0)) * m, va + ((b.length > 4 ? b[4] : 1) - va) * m]; };
  let mw = 0, sameArr = true; const o5 = [0, 0, 0, 0, 0];
  for (let i = 0; i < 4000; i++) {
    const a = [Math.sin(i), Math.cos(i * 1.3), i % 5 - 2].concat(i % 3 ? [0.2] : []).concat(i % 4 ? [0.5] : []), b = [Math.cos(i * 0.7), i % 7 - 3, Math.sin(i * 2.1), 0.4].concat(i % 2 ? [0.9] : []);
    const m = i % 9 === 0 ? 1 : (i % 101) / 100, swap = i % 5 === 0;
    const want = oldMix(a, b, m, swap);
    const got = M.mixPoint(a, b, m, swap, o5);
    if (got !== o5) sameArr = false;
    for (let c = 0; c < 5; c++) mw = Math.max(mw, Math.abs(want[c] - got[c]));
  }
  ok(sameArr && mw < 1e-12, `mixPoint() into the frame's array: the same as before (worst ${mw})`);
  const loop = cut(src, "    // (both shapes still asked for every point", "    // (a C&C tower fully on", "Waves' frame loop");
  // (both shapes asked every point, as before: some keep state from call to call, so skipping one changes it later)
  // (2026-12-10: each point's colour by its kind, colKind, into colOut, and the kind going into colOld; palCol and hsv
  // into the array colKind is given, base0)
  // (audit 18 Dec: since 882f423 each shape's point goes through facing() (a shape with a camera of its own turned to
  // it) on its way into mixPoint, into ptA and ptB, made once outside the loop like the rest)
  ok(/mixPoint\(facing\(sA\(u, v, hA\), fa, ptA\), facing\(sB\(u, v, hB\), fb, ptB\), m, swap, mixed\)/.test(loop) && /\bptA = new Float32Array\(|\bptA = \[/.test(src) && !/\bptA = /.test(loop) && /colKind\(kindB, [^;]*, colOut\)/.test(loop) && /colKind\(kindA, [^;]*, colOld\)/.test(loop)
    && /const base0 = \(p, s, h, out\) => \(pal \? palCol\(p, C\.sat \* s, out\) : hsv\([^;]*, 1, out\)\);/.test(src),
    "the frame loop: the mix and each point's colour into arrays made once; both shapes still asked every point");
  ok(/hsv\(bh, 0\.7, [^;]*, bg1\);/.test(src) && /hsv\(bh \+ 0\.08, 0\.8, [^;]*, bg2\);/.test(src), "the background's two colours too");
}
{
  // (audit 11 Dec) Waves' Light Backgrounds: with it on and Colour Scheme Any, Ink On Paper (13) comes up now and then;
  // off, never. It was filtered out of a list it was never in, so the switch did nothing. 400 changes of colours each
  // way (Change Every 1 s, a second a frame, no Style): with it on, one in 13 is Ink, so never seeing it is about 1e-14
  const src = read("vizmesh.js"), at = "  return { draw, lost:";
  if (src.split(at).length !== 2) throw new Error("vizmesh.js: its closing return isn't the shape this check hooks");
  const seen = (light) => {
    const w = glWorld(["vizset.js", "vizshapes.js"]);
    vm.runInContext(src.replace(at, "  globalThis.__mood = () => moodNow;\n" + at), w.sb, { filename: "vizmesh.js" });
    const C = vm.runInContext("VizCfg.c", w.sb);
    C.every = 1; C.waves.mood = -1; C.waves.style = "off"; C.waves.lightBg = light; C.waves.scene = -2;
    const v = vm.runInContext("VizMesh", w.sb)({ width: 64, height: 36, style: {}, getContext: () => countingGL(), addEventListener() {} });
    const lv = new Float32Array(64).fill(0.4), got = new Set();
    for (let i = 0; i < 400; i++) { for (let k = 0; k < 60; k++) w.tick(); v.draw(lv, 0); got.add(w.sb.__mood()); }
    return got;
  };
  const on = seen(true), off = seen(false);
  ok(on.has(13) && !off.has(13) && off.size >= 10, `Waves' Light Backgrounds: Ink On Paper among the colours with it on (${[...on].sort((a, b) => a - b).join(",")}), never with it off (${[...off].sort((a, b) => a - b).join(",")})`);
}

// ---------------------------------------------------------------- 4. Vaporwave
console.log("4. Vaporwave: the mountains drawn once a size, two window pictures a building");
// a small canvas that really draws (solid colours, nearest-pixel copies), enough to compare the layers pixel for pixel
const colourIds = new Map(); const idOf = (s) => { if (!colourIds.has(s)) colourIds.set(s, colourIds.size + 1); return colourIds.get(s); };
let OPS = 0;
function pixCanvas() {
  const c = { _w: 1, _h: 1, px: new Uint32Array(1), style: {} };
  Object.defineProperty(c, "width", { get: () => c._w, set: (v) => { c._w = Math.max(0, v | 0); c.px = new Uint32Array(c._w * c._h); } });
  Object.defineProperty(c, "height", { get: () => c._h, set: (v) => { c._h = Math.max(0, v | 0); c.px = new Uint32Array(c._w * c._h); } });
  let x = null; c.getContext = () => x || (x = pix2d(c)); return c;
}
function pix2d(c) {
  const g = { fillStyle: "#000", globalAlpha: 1 };
  const put = (x, y, v) => { if (x >= 0 && y >= 0 && x < c._w && y < c._h) c.px[y * c._w + x] = v; };
  g.fillRect = (x, y, w, h) => { OPS++; const v = idOf(typeof g.fillStyle === "object" ? g.fillStyle.id : g.fillStyle + "@" + g.globalAlpha);
    const x0 = Math.round(x), y0 = Math.round(y), x1 = Math.round(x + w), y1 = Math.round(y + h);
    for (let yy = Math.max(0, Math.min(y0, y1)); yy < Math.min(c._h, Math.max(y0, y1)); yy++) for (let xx = Math.max(0, Math.min(x0, x1)); xx < Math.min(c._w, Math.max(x0, x1)); xx++) put(xx, yy, v); };
  g.clearRect = (x, y, w, h) => { OPS++; for (let yy = Math.max(0, Math.round(y)); yy < Math.min(c._h, Math.round(y + h)); yy++) for (let xx = Math.max(0, Math.round(x)); xx < Math.min(c._w, Math.round(x + w)); xx++) put(xx, yy, 0); };
  g.drawImage = (im, a, b, cc, d, e, f, gg, h) => { OPS++;
    let sx = 0, sy = 0, sw = im._w, sh = im._h, dx, dy, dw, dh;
    if (cc === undefined) { dx = a; dy = b; dw = sw; dh = sh; } else if (e === undefined) { dx = a; dy = b; dw = cc; dh = d; } else { sx = a; sy = b; sw = cc; sh = d; dx = e; dy = f; dw = gg; dh = h; }
    if (!(dw > 0 && dh > 0 && sw > 0 && sh > 0)) return;
    for (let y = Math.max(0, Math.round(dy)); y < Math.min(c._h, Math.round(dy + dh)); y++) for (let x = Math.max(0, Math.round(dx)); x < Math.min(c._w, Math.round(dx + dw)); x++) {
      const u = Math.floor(sx + (x - dx + 0.5) * sw / dw), v = Math.floor(sy + (y - dy + 0.5) * sh / dh);
      if (u >= 0 && v >= 0 && u < im._w && v < im._h && im.px[v * im._w + u]) put(x, y, im.px[v * im._w + u]);
    } };
  const grad = () => { const o = { stops: [], id: "grad", addColorStop(t, col) { o.stops.push(t + col); o.id = "grad:" + o.stops.join(); } }; return o; };
  g.createLinearGradient = grad; g.createRadialGradient = grad;
  g.createImageData = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
  g.putImageData = (img) => { OPS++; for (let i = 0; i < img.width * img.height; i++) c.px[i] = idOf(img.data[i * 4] + "," + img.data[i * 4 + 1] + "," + img.data[i * 4 + 2]); };
  for (const k of ["beginPath", "moveTo", "lineTo", "closePath", "arc", "save", "restore", "clip", "stroke", "fill", "setTransform", "translate", "scale", "rotate", "ellipse", "quadraticCurveTo", "bezierCurveTo"]) g[k] = () => { if (k === "fill" || k === "stroke") OPS++; };
  return g;
}
function vaporWorld(dir) {
  const made = [], clock = { t: 1000 };
  const sb = { console, Math, JSON, Date, Float32Array, Uint8Array, Uint32Array, Uint8ClampedArray, Array, Object, Map, Set, Number, String, Boolean, Error, RegExp, isFinite, parseInt, parseFloat,
    performance: { now: () => clock.t }, setTimeout: () => 0, localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false }), addEventListener() {},
    document: { createElement: () => { const c = pixCanvas(); made.push(c); return c; }, addEventListener() {} } };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  for (const f of ["vizset.js", "vizvapor.js"]) vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8") + (f === "vizset.js" ? "\n;this.VizCfg = VizCfg;" : "\n;this.VizVapor = VizVapor;"), sb, { filename: f });
  return { sb, made, clock };
}
const fnv = (a) => { let h = 2166136261; for (let i = 0; i < a.length; i++) { h ^= a[i]; h = Math.imul(h, 16777619); } return h >>> 0; };
function vaporRun(dir, scene, windows, frames, sizes) {
  const V = vaporWorld(dir), C = V.sb.VizCfg.c.vapor, g = pix2d(pixCanvas()), out = [];
  let cur = null;
  C.scene = scene; C.windows = windows; C.stars = true;
  for (let i = 0; i < frames; i++) {
    V.clock.t += 1000 / 60;
    const loud = Math.floor(i / 40) % 2 ? 0.95 : 0.15, lv = new Float32Array(64);
    for (let k = 0; k < 64; k++) lv[k] = Math.max(0, Math.min(1, loud * (0.6 + 0.4 * Math.sin(V.clock.t / 300 + k * 0.4 + i * 0.07))));
    let e = 0; for (const x of lv) e += x; e /= 64;
    const sz = sizes ? sizes(i) : [720, 405], o0 = OPS, n0 = V.made.length;
    V.sb.VizVapor.draw(g, { W: sz[0], H: sz[1], dpr: 1, t: V.clock.t / 1000, dt: 1 / 60, beat: i % 24 === 0 ? 1 : 0, energy: e, lv });
    // (a new size: its layers, made in a row - the sky's, the middle one, the near one, the city's strip...)
    const nw = V.made.slice(n0);
    if (nw.length >= 9 && nw[0]._w === nw[1]._w && nw[1]._w === nw[2]._w) cur = { mid: nw[1], strip: nw[3] };
    out.push({ mid: fnv(cur.mid.px), strip: fnv(cur.strip.px), ops: OPS - o0, canvases: V.made.length });
  }
  return out;
}
{
  const sizes = (i) => (i < 200 ? [720, 405] : i < 260 ? [405, 720] : [1080, 608]);
  const grid = vaporRun(STATIC, "grid", "still", 400, sizes);
  const gOps = grid.slice(100, 200).reduce((a, x) => a + x.ops, 0) / 100;
  ok(gOps < 150, `Grid Mountains: few draws a frame (${gOps.toFixed(0)}; the mountains had been 640 of them)`);
  const bars = vaporRun(STATIC, "city", "bars", 3600);
  // (the near row: two screens of buildings 7 to 15 pixels wide on a 320-pixel layer, so at most 92 of them; the rest of
  // the pictures, about 20, are the layers and the skies; one picture a building a level had been 650 in the first 10 s)
  const most = 2 * Math.ceil(640 / 7) + 30;
  ok(bars[3599].canvases <= most && bars[599].canvases < 150, `Neon City, Like Bars, a minute of music up and down: at most two pictures a building (${bars[599].canvases} made by 10 s, ${bars[3599].canvases} by 60 s; at most ${most})`);
  // the same pixels as the files before the fixes, where their copies are kept (rollback\)
  const ROLL = path.join(__dirname, "..", "rollback"), oldV = path.join(ROLL, "vizvapor.js.before-low-fixes-2026-11-27");
  if (fs.existsSync(oldV) && !process.env.STORMAMP_STATIC) {
    const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "vapor-old-"));
    fs.copyFileSync(path.join(STATIC, "vizset.js"), path.join(tmp, "vizset.js")); fs.copyFileSync(oldV, path.join(tmp, "vizvapor.js"));
    const g0 = vaporRun(tmp, "grid", "still", 400, sizes), b0 = vaporRun(tmp, "city", "bars", 600);
    const sameG = g0.every((x, i) => x.mid === grid[i].mid), sameB = b0.every((x, i) => x.strip === bars[i].strip);
    ok(sameG, "Grid Mountains' mountains: the very same pixels as before, frame by frame, through two changes of size");
    ok(sameB, `Neon City's Like Bars windows: the very same pixels as before, frame by frame (pictures made in 10 s: ${b0[599].canvases} before, ${bars[599].canvases} now)`);
    fs.rmSync(tmp, { recursive: true, force: true });
  } else console.log("  (skipped: the same pixels as before - the copies of the files before the fixes aren't here)");
}

// ---------------------------------------------------------------- 5. Psalms: a change of size
console.log("5. Psalms: a change of size");
{
  let canvases = 0;
  const clock = { t: 1000 };
  const scaled = [];
  const off = () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === "createImageData" ? (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) : k === "measureText" ? () => ({ width: 10 }) : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  const sb = { console, Math, JSON, Date, Float32Array, Uint8Array, Uint32Array, Uint8ClampedArray, Array, Object, Map, Set, Number, String, Boolean, Error, RegExp, isFinite, parseInt, parseFloat,
    performance: { now: () => clock.t }, setTimeout: () => 0, localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false }),
    document: { createElement: () => { canvases++; return { width: 0, height: 0, getContext: () => off() }; }, addEventListener() {} } };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  for (const f of ["vizset.js", "vizpsalm.js"]) vm.runInContext(read(f) + (f === "vizset.js" ? "\n;this.VizCfg = VizCfg;" : "\n;this.VizPsalm = VizPsalm;"), sb, { filename: f });
  const P = sb.VizPsalm, C = sb.VizCfg.c.psalm;
  const g = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === "scale" ? (x, y) => scaled.push([x, y]) : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  const frame = (w, h) => { clock.t += 1000 / 60; const lv = new Float32Array(64).fill(0.4); P.draw(g, { W: w, H: h, dpr: 1, t: clock.t / 1000, dt: 1 / 60, beat: 0, energy: 0.4, lv }); return P.stats(); };
  C.scene = "star"; C.verses = false;
  for (let i = 0; i < 60; i++) frame(720, 1280);
  let b0 = P.stats().builds;
  const c0 = canvases; frame(720, 1200);
  const st = P.stats();
  ok(st.builds === b0 + 1 && !st.stretched, "one change of size (held still since): its pictures made again at once, never stretched");
  ok(canvases - c0 === 2, `...the Star, its rays and the camels kept, not on their own size (${canvases - c0} pictures made: the sky and the hills)`);
  b0 = P.stats().builds; let stretched = 0;
  for (let i = 0; i < 180; i++) { const s = frame(1280 - i * 2, 720 + i); if (s.stretched) stretched++; }   // (a window dragged, 3 s)
  const during = P.stats().builds - b0;
  ok(during <= 8 && stretched > 150, `a size changing every frame for 3 s: made ${during} times (not 180), drawn stretched till then (${stretched} frames)`);
  for (let i = 0; i < 20; i++) frame(920, 900);
  const end = P.stats();
  ok(!end.stretched && end.builds > b0 + during, "held still: made again for it within 0.2 s, not stretched");
  ok(scaled.length >= stretched && scaled.some(([x, y]) => Math.abs(x - 1) > 1e-3 || Math.abs(y - 1) > 1e-3), "stretched with the canvas's own scale while the size is changing");
  b0 = P.stats().builds;
  for (let i = 0; i < 60; i++) frame(405, 720);
  const turned = P.stats(); for (let i = 0; i < 60; i++) frame(720, 405);
  ok(turned.builds === b0 + 1 && !turned.stretched && P.stats().builds === b0 + 2 && !P.stats().stretched, "a phone turned and back: made again at once each time (once a turn), never stretched");
}


// ---------------------------------------------------------------- 6. viz.js whole: the six files, and the one kept
console.log("6. viz.js: the six files read only when wanted, one failing, and the WebGL one that showed last kept");
// (audit 11 Dec: the VizTheme stand-in had no track(), which viz.js calls since 3 Dec, so this part died on a TypeError
// at "they come" and nothing after it ran. Now it has every member viztheme.js gives out (read off that file: one added
// there and not here fails below), and any other asked of it throws, named, rather than "is not a function" later)
const THEME_REAL = (() => {
  const src = read("viztheme.js"), out = new Set();
  const api = /const api = \{([^}]*)\};/.exec(src), ret = /\n  return Object\.assign\(api, \{\n([\s\S]*?)\n  \}\);\n\}\)\(\);/.exec(src);
  if (!api || !ret) throw new Error("viztheme.js: its api or closing return isn't the shape this check reads");
  for (const m of api[1].matchAll(/([A-Za-z_]\w*)\s*:/g)) out.add(m[1]);
  for (const m of ret[1].matchAll(/^    ([A-Za-z_]\w*)\s*[,:]/gm)) out.add(m[1]);
  return out;
})();
const THEME_STUB = { palNow: null, palPrev: null, palAt: 0, now: () => null, song() {}, track() {}, status: () => ({ lines: [] }), uses: () => false, label: () => "", fx() {},
  scenery() {}, showing() {}, gun() {}, refresh() {}, id: () => null, also: () => null, name: () => null, ids: () => [], pin() {}, toggle() {}, toggleMany() {}, onNow: () => [], pinned: () => [], none: () => false };
const themeMissing = new Set();
function themeStandIn() {
  return new Proxy(Object.assign({}, THEME_STUB), { get(o, k) {
    if (typeof k !== "string" || k in o) return o[k];
    themeMissing.add(k);
    throw new Error(`the VizTheme stand-in has no ${k} (viztheme.js ${THEME_REAL.has(k) ? "has" : "hasn't either"}): add it to THEME_STUB`);
  } });
}
{
  const lack = [...THEME_REAL].filter((k) => !(k in THEME_STUB));
  ok(THEME_REAL.size >= 20 && THEME_REAL.has("track") && !lack.length, `the VizTheme stand-in has every member viztheme.js gives out (${THEME_REAL.size}${lack.length ? "; not: " + lack.join(", ") : ""})`);
}
// the real vizset.js and viz.js in a page of stand-ins. o: store (what the device kept), npHidden (Now Playing shut:
// the default), touch and vizPhone (a phone's browser, the visualiser allowed there or not)
function vizPage(o) {
  const scripts = [], timers = [], log = [], drawn = [], made = [], freed = [];
  const el = (tag) => {
    const ev = {};
    const e = { tag, hidden: false, style: {}, dataset: {}, options: [], ev, classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
      addEventListener(n, f) { ev[n] = f; }, setAttribute() {}, after() {}, append() {}, prepend() {}, remove() { const i = scripts.indexOf(e); if (i >= 0) scripts.splice(i, 1); },
      appendChild(c) { if (c.tag === "script") { scripts.push(c); asked.push(c.src); } }, querySelector: () => el("x"),
      getContext: (k) => (k === "webgl" ? { getExtension: () => ({ loseContext() {} }) } : new Proxy({}, { get: () => () => ({}) })),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 300 }), contains: () => false,
      offsetParent: null, offsetLeft: 0, offsetTop: 0, offsetWidth: 300, offsetHeight: 300, clientWidth: 300, clientHeight: 300 };
    return e;
  };
  const asked = [], byId = {};
  const $ = (s) => byId[s] || (byId[s] = el(s));
  $("#np").hidden = o.npHidden !== false;
  const store = Object.assign({}, o.store);
  const sb = { console: { log() {}, warn() {} }, Math, JSON, Date, Float32Array, Uint32Array, Uint8Array, Array, Object, Map, Set, Number, String, Boolean, Error, RegExp, Promise, isFinite, parseInt, parseFloat,
    $, isTouch: () => !!o.touch, PS: { vizPhone: !!o.vizPhone }, S: { offline: false, pl: {} }, D: { el: { volume: 1 } }, toast() {}, remoteOn: () => false, curTrack: () => null, dlog: (s) => log.push(s),
    AudioContext: o.touch ? undefined : function () {}, OfflineAudioContext: function () {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem(k, v) { store[k] = v; }, removeItem(k) { delete store[k]; } },
    document: { hidden: false, body: el("body"), head: el("head"), createElement: el, addEventListener() {}, currentScript: { src: "http://x/viz.js?v=700" }, fullscreenEnabled: false },
    navigator: { userAgent: "node", userActivation: { hasBeenActive: true } },
    MutationObserver: function () { this.observe = () => {}; }, matchMedia: () => ({ matches: false, addEventListener() {} }),
    setTimeout: (f, ms) => { timers.push({ f, ms, on: true }); return timers.length; }, clearTimeout: (t) => { if (timers[t - 1]) timers[t - 1].on = false; }, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, performance: { now: () => 1000 }, devicePixelRatio: 1, addEventListener() {}, getSelection: () => ({ removeAllRanges() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => "#ff0000" }) };
  sb.window = sb; sb.globalThis = sb;
  sb.VizTheme = themeStandIn();
  sb.VizPal = { setAccent() {} };
  sb.fullControls = () => ({}); sb.fullControlsAdded = () => {};   // (the full-screen playback controls, fullctl.js)
  sb.AudioGraph = { get: () => ({ ctx: { state: "running", sampleRate: 48000, createAnalyser: () => ({ frequencyBinCount: 2048, fftSize: 4096, getFloatFrequencyData() {} }) }, out: { connect() {} } }) };
  sb.VizClassic = { trails: () => false, styles: ["bars", "spikes", "mist", "fire", "storm", "stars", "scope", "lava", "vapor", "psalm", "maze"], draw: (st) => { drawn.push(st); } };
  vm.createContext(sb);
  vm.runInContext(read("vizset.js") + "\n;VizCfg.c.christian = true; this.VizCfg = VizCfg; this.VIZ_STYLES = VIZ_STYLES;", sb, { filename: "vizset.js" });
  if (o.start) sb.VizCfg.c.startStyle = o.start;
  vm.runInContext("var VIZ_THEMES = [];\n" + read("vizpick.js"), sb, { filename: "vizpick.js" });
  sb.VizPick = (b, o) => { b.menu = o; return { refresh() {} }; };   // (the visualiser menu: its items (the real vizPickTree), as opening it gives them; no DOM here)
  vm.runInContext(read("vizqual.js") + "\n;this.VizQual = VizQual;", sb, { filename: "vizqual.js" });
  vm.runInContext(read("viz.js") + "\n;this.Viz = Viz;", sb, { filename: "viz.js" });
  // what each file brings when it comes (stand-ins: a WebGL one that says what's done to it)
  const kind = (name, bad) => () => { if (bad) throw new Error("no good"); const v = { name, lostNow: false, lost: () => v.lostNow, free() { freed.push(name); }, draw() { drawn.push(name); }, next() {} }; made.push(name); return v; };
  const brings = { "vizshapes.js": () => vm.runInContext("const VizShapes = {};", sb), "vizflow.js": () => { sb.VizFlow = kind("flow", o.badFlow); }, "vizmesh.js": () => { sb.VizMesh = kind("waves"); },
    "vizpipes.js": () => { sb.VizPipes = kind("pipes"); }, "vizvapor.js": () => vm.runInContext("const VizVapor = { draw() {} };", sb), "vizpsalm.js": () => vm.runInContext("const VizPsalm = { draw() {} };", sb), "vizmaze.js": () => vm.runInContext("const VizMaze = { draw() {} };", sb), "vizaqua.js": () => vm.runInContext("const VizAqua = { draw() {} };", sb), "vizbounce.js": () => vm.runInContext("const VizBounce = { draw() {} };", sb), "vizslice.js": () => vm.runInContext("const VizSlice = { draw() {} };", sb), "vizgazer.js": () => { sb.VizGazer = kind("gazer"); } };
  const P = { sb, scripts, asked, timers, log, drawn, made, freed, $, Viz: sb.Viz,
    // the files still coming: each comes, but for the ones named in fail (those fail). All in order, as the browser does
    land(fail = []) { for (const s of scripts.slice()) { if (s.done) continue; s.done = true; const f = s.src.replace(/\?.*$/, ""); if (fail.includes(f)) s.onerror(); else { brings[f](); s.onload(); } } },
    open(yes = true) { $("#np").hidden = !yes; sb.Viz.sync(); },
    frame() { drawn.length = 0; sb.Viz.draw(); return drawn.join(); },
    list() { const p = $("#npVizPick"); p.menu.opening(); return p.menu.tree().filter((it) => it.pick).map((it) => it.id.slice(2)); },
    timer(ms) { const t = timers.find((x) => x.on && x.ms === ms); if (t) { t.on = false; t.f(); } return !!t; } };
  return P;
}
{
  // at launch
  const bad = [];
  for (const style of ["bars", "lava", "vapor", "psalm", "maze", "flow", "waves", "pipes", "gazer"]) for (const on of ["0", "1"]) {
    const p = vizPage({ store: { "ppe.viz": on, "ppe.vizStyle": style } });
    if (p.asked.length) bad.push(`${style} ${on === "1" ? "on" : "off"}: ${p.asked.length}`);
  }
  ok(!bad.length, `started with Now Playing shut, each visualiser last showing, on and off: none of the eight files asked for${bad.length ? " (" + bad.join("; ") + ")" : ""}`);
  let p = vizPage({ store: { "ppe.viz": "0", "ppe.vizStyle": "flow" }, touch: true, vizPhone: false });
  ok(!p.asked.length, "a phone's browser with the visualiser not allowed there, Flow last showing: none");
  p.open();
  ok(!p.asked.length, "...nor when Now Playing opens there (no visualiser can show)");
  p = vizPage({ store: { "ppe.viz": "1", "ppe.vizStyle": "flow" } });
  p.open();
  ok(p.asked.length === LATER_N && p.asked[0] === "vizshapes.js?v=700" && !p.Viz.running(), "Now Playing opened: all " + LATER_N + " (Maze's too, 2026-12-05, Star Gazer's 2026-12-19) asked for, the shapes first, with the page's version; the visualiser waits");
  p.open(); p.open();
  ok(p.asked.length === LATER_N, "...once");
  p.land();
  ok(p.Viz.running() && p.frame() === "flow" && p.made.join() === "flow", "they come: Flow, as it was left, made and drawn");
}
{
  // one fails
  const p = vizPage({ store: { "ppe.viz": "1", "ppe.vizStyle": "flow" }, npHidden: false });
  let threw = null;
  try { p.land(["vizshapes.js", "vizpsalm.js"]); } catch (e) { threw = e; }
  ok(!threw && p.Viz.running(), `the shapes' file and Psalms' fail, the others come: nothing thrown, and the visualiser shows${threw ? " (" + threw + ")" : ""}`);
  let n = 0, got = "";
  for (let i = 0; i < 5; i++) { try { got = p.frame(); } catch (e) { n++; } }
  ok(!n && got === "bars" && !p.made.length, `Flow (it needs the shapes): Bars drawn in its place, every frame, nothing made (${n} of 5 frames threw)`);
  const l = p.list();
  ok(!l.includes("flow") && !l.includes("waves") && !l.includes("psalm") && l.includes("pipes") && l.includes("vapor") && l.includes("bars"),
    `the dropdown: no Flow, Waves or Psalms; Pipes, Vaporwave and the rest there (${l.join(", ")})`);
  p.Viz.show("psalm"); ok(p.Viz.style() === "flow", "Psalms can't be gone to");
  p.Viz.show("pipes"); ok(p.frame() === "pipes", "Pipes, whose file came, works");
  p.Viz.show("vapor"); ok(p.frame() === "vapor", "and Vaporwave");
  p.Viz.stepStyle(1); ok(p.Viz.style() === "aqua", `the next one on from Vaporwave: past Waves, round to Aquarium, the first (A to Z since 2 Dec; ${p.Viz.style()})`);
  p.Viz.show("lava"); p.Viz.stepStyle(1); p.Viz.stepStyle(1); p.Viz.stepStyle(1); p.Viz.stepStyle(1); p.Viz.stepStyle(1); ok(p.Viz.style() === "pipes", `...and on from Lava Lamp: Maze, Mist, Neon Slice (2026-12-26), Oscilloscope, Pipes (${p.Viz.style()})`);
  const a0 = p.asked.length;
  for (let i = 0; i < 5; i++) p.Viz.sync();
  ok(p.asked.length === a0, "while Now Playing stays open: not asked for again (sync runs every 2 s)");
  p.open(false); p.open(false);
  ok(p.asked.length === a0, "shut: nor then");
  p.open(); p.open(); p.Viz.sync();
  ok(p.asked.slice(a0).join() === "vizshapes.js?v=700,vizpsalm.js?v=700", "opened again: the two that failed asked for again, once, the shapes first");
  p.land(["vizpsalm.js"]);
  const l2 = p.list();
  ok(l2.includes("flow") && l2.includes("waves") && !l2.includes("psalm"), "the shapes come this time, Psalms not: Flow and Waves back in the dropdown, Psalms still out");
  p.Viz.show("flow"); ok(p.frame() === "flow", "...and Flow shows");
  const a1 = p.asked.length;
  p.Viz.sync(); p.open(false); p.open();
  ok(p.asked.slice(a1).join() === "vizpsalm.js?v=700", "shut and opened once more: only Psalms asked for");
  p.land(); p.Viz.show("psalm");
  ok(p.Viz.style() === "psalm" && p.frame() === "psalm" && p.scripts.length === LATER_N, `it comes: Psalms shows (the ones that failed taken out of the page: ${LATER_N} scripts in it, ${p.scripts.length})`);
  p.open(false); p.open();
  ok(p.asked.length === a1 + 1, "all here: nothing asked for any more");
}
{
  // Psalms showing when its file fails; one that can't be made
  let p = vizPage({ store: { "ppe.viz": "1", "ppe.vizStyle": "psalm" }, npHidden: false });
  p.land(["vizpsalm.js"]);
  ok(p.Viz.running() && p.frame() === "bars", "Psalms last showing, its file fails: Bars drawn, not nothing");
  p = vizPage({ store: { "ppe.viz": "1", "ppe.vizStyle": "flow" }, npHidden: false, badFlow: true });
  let threw = null;
  try { p.land(); } catch (e) { threw = e; }
  let n = 0, got = "";
  for (let i = 0; i < 3; i++) { try { got = p.frame(); } catch (e) { n++; } }
  ok(!threw && !n && got === "bars" && !p.list().includes("flow") && p.list().includes("waves"), "Flow throwing as it's made: Bars in its place, out of the dropdown, tried once; Waves still there");
}
{
  // the wait has an end
  let p = vizPage({ store: { "ppe.viz": "1", "ppe.vizStyle": "bars" }, npHidden: false });
  ok(p.asked.length === LATER_N && !p.Viz.running(), "the files slow to come: the visualiser waits...");
  const WAIT = +(/const LATE_WAIT = (\d+);/.exec(read("viz.js")) || [])[1];
  const waits = p.timers.filter((t) => t.on && t.ms === WAIT && WAIT >= 1000 && WAIT <= 10000);
  ok(waits.length === 1, `...but not for ever (${waits.map((t) => t.ms / 1000 + " s").join()})`);
  if (waits[0]) { waits[0].on = false; waits[0].f(); }
  ok(p.Viz.running() && p.frame() === "bars", "the wait's up: Bars shows without them");
  for (let i = 0; i < 3; i++) p.Viz.sync();
  ok(!p.list().includes("flow") && !p.list().includes("vapor"), "...the ones still coming not in the dropdown yet");
  p.land();
  ok(p.list().includes("flow") && p.list().includes("vapor") && p.list().includes("psalm"), "they come after all: in the dropdown");
  p.Viz.show("waves"); ok(p.frame() === "waves", "...and working");
  p = vizPage({ store: { "ppe.viz": "1", "ppe.vizStyle": "bars" }, npHidden: false, start: "flow" });
  const w = p.timers.find((t) => t.on && t.ms === WAIT); if (w) { w.on = false; w.f(); }
  ok(p.Viz.running() && p.Viz.style() === "bars" && p.frame() === "bars", "Default Visualiser Flow, its file slow: Bars meanwhile");
  p.land();
  ok(p.Viz.style() === "flow" && p.frame() === "flow", "...and Flow once it's come (the default isn't lost)");
  p = vizPage({ store: { "ppe.viz": "1", "ppe.vizStyle": "bars" }, npHidden: false, start: "waves" });
  p.land();
  ok(p.Viz.style() === "waves" && p.frame() === "waves" && !p.timers.some((t) => t.on && t.ms === WAIT), "the files come at once (the usual): Default Visualiser as ever, the wait's timer called off");
}
{
  // the one that showed last, kept
  const p = vizPage({ store: { "ppe.viz": "1", "ppe.vizStyle": "waves" }, npHidden: false });
  p.land();
  ok(p.frame() === "waves" && p.made.join() === "waves", "Waves showing");
  p.Viz.show("bars"); p.frame(); p.frame();
  p.Viz.show("lava"); p.frame();
  p.Viz.show("waves");
  ok(p.frame() === "waves" && p.made.join() === "waves" && !p.freed.length, "to Bars, Lava Lamp and back: the same Waves, not made again");
  p.open(false);
  ok(!p.Viz.running() && p.timer(30000) && !p.freed.length, "Now Playing shut for half a minute: Waves kept");
  p.sb.document.hidden = true; p.open(); p.sb.document.hidden = false; p.Viz.sync();
  ok(p.Viz.running() && p.frame() === "waves" && p.made.join() === "waves", "opened again (or the screen unlocked): the same Waves");
  p.Viz.show("flow"); p.frame();
  ok(p.made.join() === "waves,flow" && p.freed.join() === "waves", "on to Flow: Waves let go (never more than one kept besides the one showing)");
  p.Viz.show("pipes"); p.frame(); p.Viz.show("bars"); p.frame();
  ok(p.freed.join() === "waves,flow" && p.Viz.state().gl.made.join() === "pipes", "Pipes, then Bars: Flow gone, only Pipes kept");
  p.open(false); p.timer(30000);
  ok(p.Viz.state().gl.made.join() === "pipes", "...and after half a minute shut, still only Pipes");
}

ok(!themeMissing.size, `nothing asked of VizTheme that its stand-in lacks${themeMissing.size ? " (asked: " + [...themeMissing].join(", ") + ")" : ""}`);

console.log(fails ? `\n${fails} failed` : "\nall good");
process.exit(fails ? 1 : 0);
