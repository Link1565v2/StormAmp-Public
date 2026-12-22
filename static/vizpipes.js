"use strict";
// Pipes (2026-11-26): shiny pipes growing through a 3D grid, turning corners at ball joints, seen from one still
// angle (no camera turning: the user's). Once a screen's worth of space is full, one pipe heads off up, down, left or
// right into the next screen and the camera glides along with it (the user's, 2026-11-26); the next screen fills in new
// colours. The one before stays; the one before that fades to black as a whole and only then is unloaded (never
// pieces popping out one at a time). Never a fade-out and fresh start.
// Our own design, in the spirit of the old 3D pipes screensavers. WebGL (where there's none, Bars instead).
// - The screens: N×N×N boxes of cells. Left and right are along the screen (+x and -z together, at this camera's angle),
//   up and down are up and down. It wanders at most two screens left or right and one up or down from where it began
//   (so the numbers stay small: phones' GPUs), and never goes straight back the way it came.
// The music: louder grows them faster (quiet bits slow right down); a bass beat makes some pipes turn at their next
// joint (about a third of them, each beat), and a strong one can start a new pipe branching off one of them. Colours
// from a palette (VizCfg.c.pipes.colour: "any", a new one for each screen).
// With Reduce Motion on: slower, and the camera jumps to the next screen instead of panning.
// - Finished pieces are baked into one vertex buffer used as a ring (oldest out at the tail, newest in at the head:
//   one or two draws for all of them); only the pieces growing now are drawn on their own. Lighting is plain Blinn-Phong in the fragment shader: no big numbers, no sin() hashes
//   (16-bit mediump on phones overflowed those once: 1ddb347), highp where the GPU has it.
// Runs on the TVs too (Chrome 63): no ?. or ??, no catch without its (e).
// VizPipes(canvas) -> { draw(levels: 64 bands 0..1, beat: 0..1), lost(), next(), prev() } or null (no WebGL).

// ---- the grid (cut out and run by tests/check_vizscene.py)
const VIZ_PIPE_DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
// The next way a pipe at `at` going `dir` (an index of VIZ_PIPE_DIRS) goes: into a cell free(x, y, z) says is free,
// never straight back; on straight unless it's asked to turn (`turn`), or now and then by chance. box ({lo, hi}: cells):
// heading for that box, the ways that bring it nearer first. -1: boxed in.
function vizPipeNext(free, at, dir, turn, rnd, box) {
  const ok = (d) => { const v = VIZ_PIPE_DIRS[d]; return (dir < 0 || d !== (dir ^ 1)) && free(at[0] + v[0], at[1] + v[1], at[2] + v[2]); };
  if (box) {
    const near = [];
    for (let d = 0; d < 6; d++) {
      if (!ok(d)) continue;
      const k = d >> 1, up = !(d & 1);
      if ((up && at[k] < box.lo[k]) || (!up && at[k] > box.hi[k])) near.push(d);
    }
    if (near.length) return near.indexOf(dir) >= 0 && rnd() > 0.3 ? dir : near[Math.floor(rnd() * near.length) % near.length];
  }
  if (dir >= 0 && !turn && rnd() > 0.12 && ok(dir)) return dir;
  const side = [];
  for (let d = 0; d < 6; d++) if (d !== dir && ok(d)) side.push(d);
  if (side.length) return side[Math.floor(rnd() * side.length) % side.length];
  return dir >= 0 && ok(dir) ? dir : -1;
}
// The next screen's way: [dx, dy] in screens (right, up), from where it is (ix, iy) and the way it last went (last);
// at most two screens either side and one up or down from the first, never straight back.
function vizPipeScreen(ix, iy, last, rnd) {
  const all = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const ok = all.filter((m) => Math.abs(ix + m[0]) <= 2 && Math.abs(iy + m[1]) <= 1 && !(last && m[0] === -last[0] && m[1] === -last[1]));
  const from = ok.length ? ok : all.filter((m) => Math.abs(ix + m[0]) <= 2 && Math.abs(iy + m[1]) <= 1);
  return from[Math.floor(rnd() * from.length) % from.length];
}

function VizPipes(canvas, opts) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: true, premultipliedAlpha: false });
  if (!gl) return null;
  if (gl.isContextLost() === true) return null;   // (its WebGL lost just now: nothing made on it; viz.js makes a fresh one once it's given back)
  // (what it makes on the GPU, so free() can let it all go while it isn't showing: viz.js builds only the one shown, 2026-11-27)
  const made = new Map();
  const make = (kind, a) => { const o = gl["create" + kind](a); if (o) made.set(o, kind); return o; };
  // (free(): its programs, buffers and pictures deleted and its canvas shrunk to nothing (the drawing buffer went with it);
  // it's not drawn again after it: viz.js makes a fresh one when it's wanted again)
  const free = () => { made.forEach((k, o) => { try { gl["delete" + k](o); } catch (e) {} }); made.clear(); canvas.width = 1; canvas.height = 1; };
  const N = 12, FULL = Math.round(N * N * N * 0.28), MOST_PIPES = 9;
  const still = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };

  const VS = "attribute vec3 aP; attribute vec3 aN; attribute vec3 aC;\n" +
    "uniform mat4 uM; uniform mat4 uVP; uniform vec3 uTint; uniform float uUseTint;\n" +
    "varying vec3 vN; varying vec3 vW; varying vec3 vC;\n" +
    "void main() { vec4 w = uM * vec4(aP, 1.0); vW = w.xyz; vN = mat3(uM) * aN; vC = mix(aC, uTint, uUseTint); gl_Position = uVP * w; }";
  const FS = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n" +
    "varying vec3 vN; varying vec3 vW; varying vec3 vC;\n" +
    "uniform vec3 uEye; uniform float uFade;\n" +
    "void main() {\n" +
    "  vec3 n = normalize(vN); vec3 v = normalize(uEye - vW);\n" +
    "  vec3 l1 = normalize(vec3(0.5, 0.8, 0.35)); vec3 l2 = normalize(vec3(-0.6, -0.2, -0.5));\n" +
    "  float d = max(dot(n, l1), 0.0) * 0.75 + max(dot(n, l2), 0.0) * 0.25;\n" +
    "  float s = pow(max(dot(n, normalize(l1 + v)), 0.0), 40.0);\n" +
    "  float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.25;\n" +
    "  vec3 c = vC * (0.16 + 0.84 * d) + vec3(s * 0.85) + vC * rim;\n" +
    "  gl_FragColor = vec4(min(c, vec3(1.0)) * uFade, 1.0);\n" +
    "}";
  const sh = (type, src) => { const s = make("Shader", type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = make("Program");
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { free(); return null; }
  const at = (n) => gl.getAttribLocation(prog, n), un = (n) => gl.getUniformLocation(prog, n);
  const A = { p: at("aP"), n: at("aN"), c: at("aC") };
  const U = { m: un("uM"), vp: un("uVP"), tint: un("uTint"), use: un("uUseTint"), eye: un("uEye"), fade: un("uFade") };

  // ---- the shapes: a pipe piece along +x from 0 to 1, and a ball (9 floats a corner: where, which way it faces, colour)
  // (rounder where the device is good for it, 2026-12-19: opts.fine, 1 a phone, 2 a PC)
  const FINE = opts && opts.fine ? opts.fine : 0;
  const R = 0.25, RB = 0.34, SIDES = FINE > 1 ? 20 : FINE ? 16 : 12;
  const tube = [], ball = [];
  for (let i = 0; i < SIDES; i++) {
    const a0 = i / SIDES * Math.PI * 2, a1 = (i + 1) / SIDES * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    const q = [[0, c0, s0], [1, c0, s0], [1, c1, s1], [0, c0, s0], [1, c1, s1], [0, c1, s1]];
    for (const v of q) tube.push(v[0], v[1] * R, v[2] * R, 0, v[1], v[2], 1, 1, 1);
  }
  const LAT = FINE > 1 ? 8 : FINE ? 7 : 5, LON = FINE > 1 ? 16 : FINE ? 12 : 8;
  const sp = (i, j) => { const th = i / LAT * Math.PI, ph = j / LON * Math.PI * 2; return [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]; };
  for (let i = 0; i < LAT; i++) for (let j = 0; j < LON; j++) {
    const q = [sp(i, j), sp(i + 1, j), sp(i + 1, j + 1), sp(i, j), sp(i + 1, j + 1), sp(i, j + 1)];
    for (const v of q) ball.push(v[0] * RB, v[1] * RB, v[2] * RB, v[0], v[1], v[2], 1, 1, 1);
  }
  const mkBuf = (arr) => { const b = make("Buffer"); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW); return { b, n: arr.length / 9 }; };
  const tubeB = mkBuf(tube);                         // (the growing pieces; balls are only ever baked)
  // the finished pieces, a ring: room for two and a half screens full with a joint at most cells (the one filling, the
  // one before, one fading out, and the way between; short of room, the oldest would go sooner - forced counts those). Live: tail..head, or with wrapAt set, tail..wrapAt and then 0..head. items: each piece's place and the
  // cell it gives back when it goes (a tube: the cell it goes into; a pipe's first ball: the cell it starts in).
  const CAP = Math.round(2.5 * FULL * (tube.length + ball.length * 0.6));
  const baked = new Float32Array(CAP);
  let head = 0, tail = 0, wrapAt = -1, items = [], first = 0, forced = 0, bakeScr = 0;
  const bakedB = make("Buffer");
  gl.bindBuffer(gl.ARRAY_BUFFER, bakedB); gl.bufferData(gl.ARRAY_BUFFER, baked.byteLength, gl.DYNAMIC_DRAW);

  // ---- the cells in the world: the first screen's centred on 0, a cell 1 across
  const world = (c) => [c[0] - (N - 1) / 2, c[1] - (N - 1) / 2, c[2] - (N - 1) / 2];
  // a model matrix (column-major) putting the +x piece from cell `a` the way `dir` goes, `len` long
  function pieceM(a, dir, len) {
    const w = world(a), e = VIZ_PIPE_DIRS[dir];
    const u = e[0] ? [0, 1, 0] : [1, 0, 0], v = [e[1] * u[2] - e[2] * u[1], e[2] * u[0] - e[0] * u[2], e[0] * u[1] - e[1] * u[0]];
    return [e[0] * len, e[1] * len, e[2] * len, 0, u[0], u[1], u[2], 0, v[0], v[1], v[2], 0, w[0], w[1], w[2], 1];
  }
  const ballM = (a) => { const w = world(a); return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, w[0], w[1], w[2], 1]; };
  // the oldest piece goes (its cell given back); false: none left
  function eat() {
    if (first >= items.length) { head = tail = 0; wrapAt = -1; return false; }
    const it = items[first++];
    if (it.cell) give(it.cell);
    tail = it.o + it.n;
    if (wrapAt >= 0 && tail >= wrapAt) { tail = 0; wrapAt = -1; }
    if (first >= items.length) { head = tail = 0; wrapAt = -1; }
    if (first > 256) { items = items.slice(first); first = 0; }
    return true;
  }
  function bake(src, M, col, cell) {
    const L = src.length;
    for (;;) {                                         // (room for it all in one piece at the head)
      if (wrapAt < 0) {
        if (head + L <= CAP) break;
        if (tail >= L) { wrapAt = head; head = 0; continue; }
      } else if (head + L <= tail) break;
      if (!eat()) break;
      forced++;
    }
    if (head + L > CAP || (wrapAt >= 0 && head + L > tail)) return;
    for (let i = 0; i < L; i += 9) {
      const x = src[i], y = src[i + 1], z = src[i + 2], nx = src[i + 3], ny = src[i + 4], nz = src[i + 5], o = head + i;
      baked[o] = M[0] * x + M[4] * y + M[8] * z + M[12];
      baked[o + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
      baked[o + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
      // (the pieces are only ever stretched along their length, which their side normals don't point along)
      let a = M[0] * nx + M[4] * ny + M[8] * nz, b = M[1] * nx + M[5] * ny + M[9] * nz, c = M[2] * nx + M[6] * ny + M[10] * nz;
      const l = Math.hypot(a, b, c) || 1; a /= l; b /= l; c /= l;
      baked[o + 3] = a; baked[o + 4] = b; baked[o + 5] = c;
      baked[o + 6] = col[0]; baked[o + 7] = col[1]; baked[o + 8] = col[2];
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, bakedB); gl.bufferSubData(gl.ARRAY_BUFFER, head * 4, baked.subarray(head, head + L));
    items.push({ o: head, n: L, cell: cell || null, scr: bakeScr });   // (scr: which screen it belongs to)
    head += L;
  }

  // ---- the pipes
  // (occ: how many pieces hold each cell - a branch shares the cell it leaves from; cells: pieces holding one)
  let occ = new Map(), cells = 0, pipes = [], pal = "rainbow", tPal = 0;
  const rnd = Math.random;
  const key = (x, y, z) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
  const take = (c) => { const k = key(c[0], c[1], c[2]); occ.set(k, (occ.get(k) || 0) + 1); cells++; };
  const give = (c) => { const k = key(c[0], c[1], c[2]), n = occ.get(k) || 0; if (!n) return; if (n > 1) occ.set(k, n - 1); else occ.delete(k); cells--; };
  // the screen it's filling: its box (lo..hi, cells), where it is in screens (ix, iy), how many cells it's filled;
  // moving: one pipe (lead) on its way to the next box (to), the camera following
  let box, ix, iy, last, filled, moving = null, screens = 0, fading = null;
  const boxAt = (i, j) => { const o = [i * N, j * N, -i * N]; return { lo: o, hi: [o[0] + N - 1, o[1] + N - 1, o[2] + N - 1] }; };
  const inBox = (b, x, y, z) => x >= b.lo[0] && y >= b.lo[1] && z >= b.lo[2] && x <= b.hi[0] && y <= b.hi[1] && z <= b.hi[2];
  const freeIn = (b) => (x, y, z) => inBox(b, x, y, z) && !occ.has(key(x, y, z));
  // (on the way: anywhere between the two boxes)
  const span = (a, b) => ({ lo: [0, 1, 2].map((k) => Math.min(a.lo[k], b.lo[k])), hi: [0, 1, 2].map((k) => Math.max(a.hi[k], b.hi[k])) });
  const PALS = ["rainbow", "neon", "sunset", "ocean", "synthwave", "candy", "gold", "toxic", "ice", "fire", "forest", "redblue"];
  // (By The Theme, "theme:<one>": kept on, so VizPal gives the theme's colours while one's on; else as Any or that one)
  const base = (v) => String(v).replace(/^theme:/, ""), byTheme = (v) => /^theme:/.test(v) ? "theme:" : "";
  const newPal = () => { const C = VizCfg.c.pipes; pal = byTheme(C.colour) + (base(C.colour) === "any" ? PALS[Math.floor(rnd() * PALS.length) % PALS.length] : base(C.colour)); };
  function colour() {
    const v = VizCfg.c.pipes.colour;
    if (base(v) !== "any") pal = v;                    // (a palette picked in the settings: at once)
    else if (byTheme(v) !== byTheme(pal)) pal = byTheme(v) + base(pal);   // (By The Theme and Any swapped: at once)
    const c = VizPal.at(pal, tPal + rnd() * 0.15, true);
    tPal = (tPal + 0.23 + rnd() * 0.1) % 1;
    return [c[0] / 255, c[1] / 255, c[2] / 255];
  }
  function start(from, dir) {
    let c = from;
    const free = freeIn(box);
    if (!c) {
      for (let k = 0; k < 40 && !c; k++) { const t = [box.lo[0] + Math.floor(rnd() * N), box.lo[1] + Math.floor(rnd() * N), box.lo[2] + Math.floor(rnd() * N)]; if (free(t[0], t[1], t[2])) c = t; }
      if (!c) return false;
    }
    take(c);                                           // (a branch: it shares its parent's cell)
    bakeScr = screens;
    const p = { at: c, dir: -1, col: colour(), grow: 0, turn: false };
    p.dir = vizPipeNext(free, c, from ? dir : -1, !!from, rnd);
    if (p.dir < 0) { give(c); return false; }
    bake(ball, ballM(c), p.col, c);                    // (a ball where it starts, or where it branches off)
    const v = VIZ_PIPE_DIRS[p.dir];
    take([c[0] + v[0], c[1] + v[1], c[2] + v[2]]); filled++;
    pipes.push(p);
    return true;
  }
  // the screen's full: the others stop (a cap on each), one heads for the next screen
  function moveOn() {
    const m = vizPipeScreen(ix, iy, last, rnd), to = boxAt(ix + m[0], iy + m[1]);
    let lead = null;
    bakeScr = screens;
    for (const p of pipes) {
      if (!lead || p.grow > lead.grow) { if (lead) bake(ball, ballM(lead.at), lead.col); lead = p; }
      else bake(ball, ballM(p.at), p.col);
    }
    pipes = lead ? [lead] : [];
    moving = { lead, to, m, path: span(box, to) };
    track = { from: boxMid(box), mid: boxMid(to), p: 0 };
    if (lead) lead.turn = true;
    else arrive();
  }
  // into the next screen: it's the one filling now, in new colours; the rest start there
  function arrive() {
    const mv = moving;
    ix += mv.m[0]; iy += mv.m[1]; last = mv.m; box = mv.to; filled = 0; moving = null; screens++;
    // the screen two back fades out (one still fading: it goes now - well off-camera by then)
    if (fading) unload();
    if (first < items.length && items[first].scr <= screens - 2) fading = { scr: screens - 2, t: 0 };
    newPal();
    if (mv.lead) mv.lead.col = colour();
  }
  // the faded-out screen goes, all of it at once
  function unload() {
    while (first < items.length && items[first].scr <= fading.scr) eat();
    fading = null;
  }
  function reset() {
    occ = new Map(); cells = 0; pipes = []; head = tail = 0; wrapAt = -1; items = []; first = 0; forced = 0; bakeScr = 0;
    ix = 0; iy = 0; last = null; box = boxAt(0, 0); filled = 0; moving = null; screens = 0; fading = null;
    centre = boxMid(box).slice(); vel = [0, 0, 0]; mid1 = centre.slice(); vel1 = [0, 0, 0]; track = null;
    newPal(); tPal = rnd();
  }

  // ---- the camera: always the same angle (no turning), its centre following the screen being filled
  const yaw = 0.78;
  // track: the way from one screen's middle to the next's, p how far along the camera's aim has got (0..1)
  let lastT = 0, centre = [0, 0, 0], vel = [0, 0, 0], mid1 = [0, 0, 0], vel1 = [0, 0, 0], track = null;
  const FADE_S = 1.6, GLIDE_S = 0.5;                 // (seconds: an old screen fading out; each of the camera's two springs)
  // a critically damped spring (no overshoot) taking x (and its speed v) towards aim
  function spring(x, v, aim, dt) {
    const om = 2 / GLIDE_S, k = om * dt, ex = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
    for (let j = 0; j < 3; j++) {
      const ch = x[j] - aim[j], tmp = (v[j] + om * ch) * dt;
      v[j] = (v[j] - om * tmp) * ex;
      x[j] = aim[j] + (ch + tmp) * ex;
    }
  }
  const boxMid = (b) => world([(b.lo[0] + b.hi[0]) / 2, (b.lo[1] + b.hi[1]) / 2, (b.lo[2] + b.hi[2]) / 2]);
  const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
  function camera(aspect, at) {
    const pitch = 0.42, dist = 24 / Math.min(1, aspect * 1.05);
    const off = [Math.cos(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.sin(yaw) * Math.cos(pitch) * dist];
    const eye = [at[0] + off[0], at[1] + off[1], at[2] + off[2]];
    const f = [-off[0] / dist, -off[1] / dist, -off[2] / dist];
    let s = [-f[2], 0, f[0]];
    const sl = Math.hypot(s[0], s[1], s[2]); s = [s[0] / sl, s[1] / sl, s[2] / sl];
    const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]];
    const V = [s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0,
      -(s[0] * eye[0] + s[1] * eye[1] + s[2] * eye[2]), -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]), f[0] * eye[0] + f[1] * eye[1] + f[2] * eye[2], 1];
    const fov = 0.75, t = 1 / Math.tan(fov / 2), near = 1, far = 90;
    const P = [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0];
    return { vp: mul(P, V), eye };
  }
  reset();

  function bind(b) {
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.vertexAttribPointer(A.p, 3, gl.FLOAT, false, 36, 0);
    gl.vertexAttribPointer(A.n, 3, gl.FLOAT, false, 36, 12);
    gl.vertexAttribPointer(A.c, 3, gl.FLOAT, false, 36, 24);
  }
  const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

  function draw(lv, beat) {
    const now = performance.now(), dt = Math.min(0.1, Math.max(0.001, (now - (lastT || now - 16)) / 1000));
    lastT = now;
    const C = VizCfg.c.pipes, calm = still();
    let energy = 0;
    for (let i = 0; i < 64; i++) energy += lv[i];
    energy /= 64;
    // growing: cells a second
    const rate = C.speed * (calm ? 0.5 : 1) * (0.4 + 6 * Math.pow(energy, 1.3));
    if (beat) for (const p of pipes) if (rnd() < 0.35) p.turn = true;   // (about a third of them turn on a beat: not all, every time)
    if (beat > 0.55 && rnd() < 0.4 && pipes.length && pipes.length < MOST_PIPES && !moving) {   // (a strong beat: a branch off one of them)
      const p = pipes[Math.floor(rnd() * pipes.length) % pipes.length];
      start(p.at, p.dir);
    }
    // (on the way to the next screen: quicker, so a quiet bit doesn't keep it waiting)
    const speed = moving ? Math.max(rate * 1.5, 4 * C.speed) : rate;
    for (let i = pipes.length - 1; i >= 0; i--) {
      const p = pipes[i];
      p.grow += dt * speed;
      while (p.grow >= 1) {
        p.grow -= 1;
        bakeScr = moving && moving.lead === p ? screens + 1 : screens;   // (the lead's way there: the next screen's)
        const v = VIZ_PIPE_DIRS[p.dir], to = [p.at[0] + v[0], p.at[1] + v[1], p.at[2] + v[2]];
        bake(tube, pieceM(p.at, p.dir, 1), p.col, to);
        p.at = to;
        const there = moving && moving.lead === p && inBox(moving.to, to[0], to[1], to[2]);
        if (there) { arrive(); bakeScr = screens; }
        const lead = moving && moving.lead === p;
        const d = vizPipeNext(freeIn(lead ? moving.path : box), p.at, p.dir, p.turn, rnd, lead ? moving.to : null);
        p.turn = false;
        if (d !== p.dir) bake(ball, ballM(p.at), p.col);   // (a joint where it turns, or a cap where it ends)
        if (d < 0) { pipes.splice(i, 1); if (lead) { moving.lead = null; arrive(); } break; }
        p.dir = d;
        const w = VIZ_PIPE_DIRS[d];
        take([p.at[0] + w[0], p.at[1] + w[1], p.at[2] + w[2]]);
        if (!moving) filled++;
      }
    }
    if (!moving && filled >= FULL) moveOn();
    if (fading && (fading.t += dt / FADE_S) >= 1) unload();
    while (cells > FULL * 3.2 && eat()) forced++;      // (a safety net only: never expected)
    if (!moving) {
      const want = Math.max(1, Math.min(6, Math.round(C.count)));
      let tries = 0;
      while (pipes.length < want && tries++ < 4) if (!start(null)) break;
      if (!pipes.length) moveOn();                     // (no room left to start one: on to the next screen)
    }
    // the camera: its aim runs along a straight line from this screen's middle to the next one's - as far as the lead
    // pipe's tip has got (only ever forwards: its turns and zigzags don't shake it), then on to the middle at the
    // lead's speed - and it follows the aim through two damped springs, so it eases off and in, never lurching.
    // Reduce Motion: it stays put, then jumps to the next screen.
    if (calm) { centre = (moving ? track.from : boxMid(box)).slice(); vel = [0, 0, 0]; mid1 = centre.slice(); vel1 = [0, 0, 0]; }
    else {
      let aim = boxMid(box);
      if (track) {
        const tr = track, ax = [0, 1, 2].map((j) => tr.mid[j] - tr.from[j]), L2 = ax[0] * ax[0] + ax[1] * ax[1] + ax[2] * ax[2];
        const q = moving && moving.lead;
        if (q && q.dir >= 0) {
          const w = world(q.at), v = VIZ_PIPE_DIRS[q.dir];
          let d = 0;
          for (let j = 0; j < 3; j++) d += (w[j] + v[j] * q.grow - tr.from[j]) * ax[j];
          tr.p = Math.max(tr.p, Math.min(1, d / L2));
        } else tr.p = Math.min(1, tr.p + dt * Math.max(rate * 1.5, 4 * C.speed) / Math.sqrt(L2));
        aim = [0, 1, 2].map((j) => tr.from[j] + ax[j] * tr.p);
        if (tr.p >= 1 && !moving) track = null;
      }
      spring(mid1, vel1, aim, dt);
      spring(centre, vel, mid1, dt);
    }

    // ---- drawing
    const W = canvas.width, H = canvas.height;
    gl.viewport(0, 0, W, H);
    gl.clearColor(0.015, 0.018, 0.03, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CCW);
    gl.disable(gl.CULL_FACE);                          // (the pieces' winding isn't kept the same way round: drawn both sides)
    gl.useProgram(prog);
    gl.enableVertexAttribArray(A.p); gl.enableVertexAttribArray(A.n); gl.enableVertexAttribArray(A.c);
    const cam = camera(W / Math.max(1, H), centre);
    gl.uniformMatrix4fv(U.vp, false, cam.vp);
    gl.uniform3f(U.eye, cam.eye[0], cam.eye[1], cam.eye[2]);
    if (first < items.length) {
      bind(bakedB);
      gl.uniformMatrix4fv(U.m, false, ID); gl.uniform1f(U.use, 0);
      // (the fading screen is the oldest stretch: tail..E, darkening to the background; then the rest as they are)
      let E = tail;
      if (fading) { let k = first; while (k < items.length && items[k].scr <= fading.scr) k++; if (k > first) E = items[k - 1].o + items[k - 1].n; }
      const t = fading ? Math.min(1, fading.t) : 0, f = 1 - t * t * (3 - 2 * t);
      const seg = (a, b, fd) => { if (b > a) { gl.uniform1f(U.fade, fd); gl.drawArrays(gl.TRIANGLES, a / 9, (b - a) / 9); } };
      if (wrapAt < 0) { seg(tail, E, f); seg(E, head, 1); }
      else if (E >= tail) { seg(tail, E, f); seg(E, wrapAt, 1); seg(0, head, 1); }
      else { seg(tail, wrapAt, f); seg(0, E, f); seg(E, head, 1); }
    }
    gl.uniform1f(U.fade, 1);
    bind(tubeB.b);
    gl.uniform1f(U.use, 1);
    for (const p of pipes) if (p.grow > 0.001) {
      gl.uniformMatrix4fv(U.m, false, pieceM(p.at, p.dir, p.grow));
      gl.uniform3f(U.tint, p.col[0], p.col[1], p.col[2]);
      gl.drawArrays(gl.TRIANGLES, 0, tubeB.n);
    }
  }
  // (for tests/check_vizscene: how full it is, whether two pieces still showing share a cell, the screens)
  function stats() {
    let sum = 0, clash = 0, shown = 0;
    occ.forEach((n) => { sum += n; });
    const seen = {};
    for (let i = first; i < items.length; i++) if (items[i].cell && items[i].n === tube.length) { shown++; const k = items[i].cell.join(); if (seen[k]) clash++; seen[k] = 1; }
    return { cells, sum, clash, shown, full: FULL, cap: CAP, tail, head, wrapAt, ix, iy, screens, moving: !!moving, centre: centre.slice(), filled,
      forced, fading: fading ? fading.t : -1, oldest: first < items.length ? items[first].scr : -1, live: wrapAt < 0 ? head - tail : wrapAt - tail + head };
  }
  return { draw, lost: () => gl.isContextLost(), free: free, held: () => made.size, next: () => { reset(); }, prev: () => { reset(); }, stats };
}
