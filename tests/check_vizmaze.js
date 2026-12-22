// tests/check_vizmaze.py runs this: Maze (static/vizmaze.js), the real files in a node vm with stand-in canvases, on
// their own clock, fed made-up music. Prints one JSON line: { ok, problems: [...], notes: {...} }.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const STATIC = path.join(__dirname, "..", "static");
const read = (f) => fs.readFileSync(path.join(STATIC, f), "utf8").replace(/\r\n/g, "\n");
const problems = [], notes = {};
const bad = (c, what) => { if (!c) problems.push(what); };
const seeded = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ---- the stand-ins: a 2D canvas that counts what's asked of it, a page, a clock
function world(opt) {
  opt = opt || {};
  const count = { imageData: 0, canvases: 0, put: 0, rotate: 0, drawImage: 0, fillRect: 0 };
  const ctx2d = () => {
    let fill = "#000000";
    return { imageSmoothingEnabled: true,
      set fillStyle(x) { fill = /^#[0-9a-f]{6}$/i.test(x) ? x.toLowerCase() : /^#/.test(x) ? fill : "#808080"; }, get fillStyle() { return fill; },
      createImageData: (w, h) => { count.imageData++; return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
      getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(200) }),
      putImageData() { count.put++; }, drawImage() { count.drawImage++; }, fillRect() { count.fillRect++; }, clearRect() {}, save() {}, restore() {}, translate() {}, scale() {},
      rotate() { count.rotate++; }, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {} };
  };
  const clock = { t: 1000 }, M = {};
  for (const k of Object.getOwnPropertyNames(Math)) M[k] = Math[k];
  M.random = seeded(opt.seed || 7);
  const ctx = { console, Math: M, JSON, Date, Float32Array, Uint8Array, Uint8ClampedArray, Uint32Array, Int8Array, Int16Array, Int32Array, Array, Object, Map, Set, Number, String, isNaN,
    document: { createElement: () => { count.canvases++; return { width: 0, height: 0, getContext: (k) => (k === "2d" ? ctx2d() : null) }; } },
    localStorage: { getItem: () => null, setItem() {} }, performance: { now: () => clock.t },
    matchMedia: (q) => ({ matches: !!opt.reduce && /reduce/.test(q) }) };
  ctx.window = ctx;
  // (pictures: there at once, or (noPics) never)
  ctx.setTimeout = () => 0; ctx.pics = [];
  ctx.Image = function () { const im = { width: 185, height: 85, onload: null, onerror: null }; Object.defineProperty(im, "src", { set(v) { im._src = v; ctx.pics.push(v); if (opt.noPics) { if (im.onerror) im.onerror(); } else if (im.onload) im.onload(); }, get() { return im._src; } }); return im; };
  vm.createContext(ctx);
  for (const f of ["vizset.js", "vizmaze.js", "vizscene.js", "vizclassic.js"])
    vm.runInContext(read(f) + "\n;this.VizCfg = VizCfg; this.VizPal = VizPal; this.VIZ_STYLES = VIZ_STYLES; this.VIZ_EDIT = VIZ_EDIT; this.VIZ_DEFAULTS = VIZ_DEFAULTS; this.VIZ_MAZE_WALLS = VIZ_MAZE_WALLS; this.VIZ_COLOUR_USUAL = VIZ_COLOUR_USUAL;" +
      (f === "vizmaze.js" ? "this.VizMaze = VizMaze; this.vizMazeBuild = vizMazeBuild; this.vizMazeOpen = vizMazeOpen; this.vizMazeSteps = vizMazeSteps; this.vizMazeWalker = vizMazeWalker; this.vizMazeGlow = vizMazeGlow; this.VIZ_MAZE_PULSE = VIZ_MAZE_PULSE; this.VIZ_MAZE_BEAT_GAP = VIZ_MAZE_BEAT_GAP;" : "") +
      (f === "vizscene.js" ? "this.VizScene = VizScene;" : "") + (f === "vizclassic.js" ? "this.VizClassic = VizClassic;" : ""), ctx, { filename: f });
  ctx.clock = clock; ctx.count = count; ctx.g = ctx2d(); ctx.gCount = count;
  return ctx;
}
const lvBuf = new Float32Array(64);
// frames of it: `each(stats, i)` after every one. opt: w, h, lite, loud (0..1 or a function of seconds), beat (frames between, 0 none), fps
function run(W, secs, opt, each) {
  opt = opt || {};
  const fps = opt.fps || 60, cv = { width: opt.w || 720, height: opt.h || 405 };
  for (let i = 0; i < secs * fps; i++) {
    W.clock.t += 1000 / fps;
    const t = W.clock.t / 1000, loud = typeof opt.loud === "function" ? opt.loud(t) : opt.loud == null ? 0.6 : opt.loud;
    let energy = 0;
    for (let k = 0; k < 64; k++) { lvBuf[k] = Math.max(0, Math.min(1, loud * (0.6 + 0.4 * Math.sin(t * (1 + k * 0.13) + k)))); energy += lvBuf[k]; }
    energy /= 64;
    const beat = opt.beat && i % opt.beat === 0 ? 1 : 0;
    W.VizClassic.draw("maze", W.g, cv, { lite: !!opt.lite, W: cv.width, H: cv.height, dpr: 1, lv: lvBuf, pk: lvBuf, beat, energy, t, dt: 1 / fps, n: 64, step: 1 });
    if (each && each(W.VizMaze.stats(), i) === false) return i;
  }
  return -1;
}

// ---- 1. the mazes: closed round the edge, every cell reachable
{
  const W = world();
  let made = 0;
  for (const n of [6, 8, 12, 16, 20]) for (let seed = 1; seed <= 12; seed++) {
    const m = W.vizMazeBuild(n, seeded(seed * 31 + n), seed % 2 ? 0 : 0.06);
    made++;
    let edge = true;
    for (let i = 0; i < n; i++) edge = edge && m.V[i * (n + 1)] && m.V[i * (n + 1) + n] && m.H[i] && m.H[n * n + i];
    bad(edge, `a ${n} maze (seed ${seed}): closed all the way round`);
    const steps = W.vizMazeSteps(m, 0, 0);
    bad(Array.from(steps).every((d) => d >= 0), `a ${n} maze (seed ${seed}): every cell can be reached`);
    if (seed % 2) {
      let open = 0;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) open += (W.vizMazeOpen(m, x, y, 0) ? 1 : 0) + (W.vizMazeOpen(m, x, y, 1) ? 1 : 0);
      bad(open === n * n - 1, `a ${n} maze with no loops (seed ${seed}): one way between any two cells (${open} openings for ${n * n} cells)`);
    }
    // ---- 2. the walker in it
    const w = W.vizMazeWalker(m, 0, 0, seeded(seed)), gx = n - 1, gy = n - 1;
    let x = 0, y = 0, face = 0, found = -1, through = 0, k = 0;
    for (; k < 2 * n * n + 2; k++) {
      const d = w.next(face);
      if (d < 0) break;
      if (!W.vizMazeOpen(m, x, y, d)) through++;
      x += [1, 0, -1, 0][d]; y += [0, 1, 0, -1][d]; face = d;
      if (x !== w.x() || y !== w.y()) through++;
      if (x === gx && y === gy && found < 0) found = k + 1;
    }
    bad(!through, `the walker in a ${n} maze (seed ${seed}): never through a wall (${through})`);
    bad(found > 0 && found <= 2 * n * n, `the walker in a ${n} maze (seed ${seed}): finds the far corner within two steps a cell (${found})`);
    bad(k <= 2 * n * n && Array.from(w.seen).every(Boolean) && x === 0 && y === 0, `the walker in a ${n} maze (seed ${seed}): everywhere, back at the start, then stops (${k} steps)`);
  }
  notes.mazes = made;
}

// ---- 3. the light on the beat
{
  const W = world();
  const g = W.vizMazeGlow;
  let top = 0, jump = 0, prev = 0;
  for (let ms = 0; ms <= 3000; ms += 1000 / 60) { const v = g(ms); top = Math.max(top, v); jump = Math.max(jump, Math.abs(v - prev)); prev = v; }
  bad(g(0) === 0 && g(-5) === 0 && g(NaN) === 0 && g(5000) === 0, "the swell: nothing at the beat itself, before it or long after");
  bad(top <= 1 && top > 0.9 && jump < 0.2, `the swell: eased, never a jump (top ${top.toFixed(2)}, most in a frame ${jump.toFixed(3)})`);
  bad(W.VIZ_MAZE_PULSE <= 0.2 && W.VIZ_MAZE_BEAT_GAP >= 400, `at most a fifth brighter (${W.VIZ_MAZE_PULSE}), swells at least 400 ms apart (${W.VIZ_MAZE_BEAT_GAP})`);
  // a beat every frame, as loud as it gets
  let lo = 9, hi = 0, step = 0, was = null, rises = 0, lastRise = -1e9, gapMin = 1e9, up = false;
  run(W, 20, { loud: 1, beat: 1 }, (s, i) => {
    lo = Math.min(lo, s.light); hi = Math.max(hi, s.light);
    if (was != null) { step = Math.max(step, Math.abs(s.light - was) / was); const rising = s.light > was + 1e-9; if (rising && !up) { rises++; gapMin = Math.min(gapMin, (i - lastRise) * 1000 / 60); lastRise = i; } up = rising; }
    was = s.light;
  });
  bad(lo >= 0.8 - 1e-9 && hi <= 0.8 + W.VIZ_MAZE_PULSE + 1e-9 && hi > 0.9, `the light with a beat every frame: between its usual and ${W.VIZ_MAZE_PULSE} more (${lo.toFixed(3)}..${hi.toFixed(3)})`);
  bad(step < 0.04, `...never more than 4% in a frame (${(step * 100).toFixed(1)}%)`);
  bad(rises >= 10 && gapMin >= W.VIZ_MAZE_BEAT_GAP - 20, `...the swells at least ${W.VIZ_MAZE_BEAT_GAP} ms apart (${rises} of them, the closest ${Math.round(gapMin)} ms)`);
  notes.light = [+lo.toFixed(3), +hi.toFixed(3), +(step * 100).toFixed(1)];
  W.VizCfg.c.maze.pulse = 0; hi = 0;
  run(W, 5, { loud: 1, beat: 1 }, (s, i) => { if (i > 200) hi = Math.max(hi, s.light); });
  bad(Math.abs(hi - 0.8) < 1e-6, `Light On The Beat at 0: steady (${hi})`);
  const R = world({ reduce: true }); hi = 0; let roll = 0;
  R.VizCfg.c.maze.size = 8; R.VizCfg.c.maze.speed = 3;
  run(R, 240, { loud: 1, beat: 1, fps: 30 }, (s) => { hi = Math.max(hi, s.light); roll = Math.max(roll, Math.abs(s.roll)); });
  bad(Math.abs(hi - 0.8) < 1e-6 && roll === 0, `Reduce Motion: no swell, never turned over (${hi}, ${roll})`);
}

// ---- 4. the walk and the picture
{
  const W = world({ seed: 11 });
  W.VizCfg.c.maze.size = 8; W.VizCfg.c.maze.speed = 3;
  let lastCell = null, wrong = 0, crooked = 0, mazes0 = 0, gaps = 0, paceJump = 0, paceWas = null, checked = 0, mode = {};
  const m0 = { m: null };
  run(W, 300, { loud: (t) => (Math.floor(t / 7) % 2 ? 1 : 0.05), beat: 24, fps: 30 }, (s, i) => {
    const m = W.VizMaze._maze();
    mode[s.mode] = 1;
    if (m !== m0.m) { m0.m = m; lastCell = null; }
    if (lastCell && (lastCell[0] !== s.cx || lastCell[1] !== s.cy)) {
      const dx = s.cx - lastCell[0], dy = s.cy - lastCell[1], d = dx === 1 && !dy ? 0 : dx === -1 && !dy ? 2 : dy === 1 && !dx ? 1 : dy === -1 && !dx ? 3 : -1;
      if (d < 0 || !W.vizMazeOpen(m, lastCell[0], lastCell[1], d)) wrong++;
    }
    lastCell = [s.cx, s.cy];
    if (s.mode === "walk") { const q = s.ang / (Math.PI / 2); if (Math.abs(q - Math.round(q)) > 1e-9) crooked++; }
    if (!(s.x > 0 && s.y > 0 && s.x < s.n && s.y < s.n)) wrong++;
    if (paceWas != null) paceJump = Math.max(paceJump, Math.abs(s.pace - paceWas) / paceWas);
    paceWas = s.pace;
    if (i % 97 === 0) { const p = W.VizMaze._pix(); checked++; for (let k = 0; k < p.length; k++) if ((p[k] >>> 24) !== 255) { gaps++; break; } }
    mazes0 = s.mazes;
  });
  bad(!wrong, `the walk: only between cells open to each other, always inside the maze (${wrong} wrong)`);
  bad(!crooked, `walking: always square on, turns only at a cell's middle (${crooked} frames askew)`);
  bad(mode.walk && mode.turn && mode.out, `it walks, turns and leaves (${Object.keys(mode).join(", ")})`);
  bad(mazes0 >= 3, `a new maze each time the way out's found (${mazes0} in five minutes at Small, speed 3)`);
  bad(!gaps && checked > 50, `the picture: every pixel drawn, no gaps (${gaps} of ${checked} frames looked at)`);
  bad(paceJump < 0.02, `the pace as the music goes loud and quiet: never a jump (${(paceJump * 100).toFixed(2)}% the most in a frame)`);
  notes.walk = { mazes: mazes0, paceJump: +(paceJump * 100).toFixed(2) };
  // louder: a little quicker
  const pace = (loud) => { const X = world(); let p = 0; run(X, 8, { loud }, (s) => { p = s.pace; }); return p; };
  const quiet = pace(0), loud = pace(1);
  bad(loud > quiet * 1.1 && loud < quiet * 1.6, `louder: a little quicker (${quiet.toFixed(2)} -> ${loud.toFixed(2)})`);
  // the next-shape button, a new size
  const N = world();
  run(N, 3, {});
  const before = N.VizMaze.stats().mazes;
  N.VizMaze.next(true); run(N, 3, {});
  bad(N.VizMaze.stats().mazes === before + 1, "the next-shape button: a new maze, after a dip to dark");
  N.VizCfg.c.maze.size = 16; run(N, 3, {});
  bad(N.VizMaze.stats().mazes === before + 2 && N.VizMaze.stats().n === 16, `Maze Size changed: a new maze of that size (${N.VizMaze.stats().n})`);
  bad(N.VizMaze.stats().dip === 0, "...and back up out of the dark");
  // every size: drawn, small, its buffers made once
  for (const sz of [[720, 405], [405, 720], [1080, 1080], [640, 360], [1080, 2400], [2400, 1080], [1920, 1080]]) for (const lite of [false, true]) {
    const X = world();
    try {
      run(X, 2, { w: sz[0], h: sz[1], lite, beat: 24 });
      const s = X.VizMaze.stats(), px = s.bw * s.bh, most = lite ? 26000 : 60000, p = X.VizMaze._pix();
      bad(px <= most * 1.03 && s.bw <= (lite ? 208 : 320), `${sz.join("x")}${lite ? " (TV)" : ""}: a small picture (${s.bw}x${s.bh})`);
      bad(Math.abs(s.bw / s.bh - sz[0] / sz[1]) / (sz[0] / sz[1]) < 0.04, `${sz.join("x")}${lite ? " (TV)" : ""}: the screen's shape (${s.bw}x${s.bh})`);
      let gap = 0; for (let k = 0; k < p.length; k++) if ((p[k] >>> 24) !== 255) gap++;
      bad(!gap, `${sz.join("x")}${lite ? " (TV)" : ""}: no gaps (${gap} pixels)`);
      bad(X.count.imageData === 1 && X.count.put === 120, `${sz.join("x")}${lite ? " (TV)" : ""}: its buffer made once, not each frame (${X.count.imageData} for ${X.count.put} frames)`);
    } catch (e) { problems.push(`maze at ${sz.join("x")}${lite ? " (TV)" : ""}: ${e.message}`); }
  }
}

// ---- 5. flips, objects, looks, colours
{
  const W = world({ seed: 3 });
  W.VizCfg.c.maze.size = 8; W.VizCfg.c.maze.speed = 3;
  let turned = false, rate = 0, was = 0, ends = true, wasMaze = 0;
  run(W, 900, { fps: 30 }, (s) => {
    if (s.mazes === wasMaze) rate = Math.max(rate, Math.abs(s.roll - was));
    was = s.roll; wasMaze = s.mazes;
    if (s.roll !== 0) turned = true;
    if (turned && s.roll !== 0 && Math.abs(s.roll - Math.PI) < 1e-9) return false;
  });
  bad(turned, "Upside-Down Flips: walking into the arrows turns it over");
  bad(Math.abs(W.VizMaze.stats().roll - Math.PI) < 1e-9 && W.count.rotate > 0, "...all the way over, floor and ceiling swapped");
  bad(rate > 0 && rate < 0.1, `...smoothly (${rate.toFixed(3)} of a turn's radians a frame at most, at 30 a second)`);
  const F = world({ seed: 3 });
  F.VizCfg.c.maze.size = 8; F.VizCfg.c.maze.speed = 3; F.VizCfg.c.maze.flips = false; F.VizCfg.c.maze.objects = false;
  let roll = 0, drawn = 0;
  run(F, 300, { fps: 30 }, (s) => { roll = Math.max(roll, Math.abs(s.roll)); drawn = Math.max(drawn, s.drawn); });
  bad(roll === 0 && F.count.rotate === 0, "Upside-Down Flips off: never turned over");
  bad(drawn <= 1, `Floating Objects off: only the way out (${drawn})`);
  const O = world({ seed: 3 }); drawn = 0;
  run(O, 60, { fps: 30 }, (s) => { drawn = Math.max(drawn, s.drawn); });
  bad(drawn >= 3, `Floating Objects on: some in sight (${drawn})`);
  // the looks
  const L = world(), sum = (t) => { let a = 0; for (let i = 0; i < t.length; i += 37) a = (a * 31 + t[i]) >>> 0; return a; };
  const seen = {};
  for (const [k] of L.VIZ_MAZE_WALLS) { L.VizCfg.c.maze.walls = k; run(L, 0.5, {}); const t = L.VizMaze._tables(); seen[k] = [sum(t[0]), sum(t[1]), sum(t[2])].join(); bad(L.VizMaze.stats().style === k, `Walls ${k}: shown at once`); }
  bad(new Set(Object.values(seen)).size === 5 && L.VIZ_MAZE_WALLS.length === 5, "five looks, each its own walls, floor and ceiling");
  L.VizCfg.c.maze.colour = "own"; run(L, 0.5, {});
  const own = sum(L.VizMaze._tables()[0]);
  L.VizCfg.c.maze.colour = "ocean"; run(L, 0.5, {});
  const ocean = sum(L.VizMaze._tables()[0]);
  bad(ocean !== own && /ocean/.test(L.VizMaze.stats().tint), "a palette picked: the walls in its colours");
  L.VizCfg.c.maze.colour = "own"; run(L, 0.5, {});
  bad(sum(L.VizMaze._tables()[0]) === own && /own$/.test(L.VizMaze.stats().tint), "Own Colours: back to the look's own");
  L.VizCfg.c.maze.colour = "theme:own"; run(L, 0.5, {});
  bad(sum(L.VizMaze._tables()[0]) === own, "By The Theme, no theme on: the look's own");
  L.VizTheme = { palNow: "fire" }; vm.runInContext("var VizTheme = this.VizTheme;", L); run(L, 0.5, {});
  bad(sum(L.VizMaze._tables()[0]) !== own && /theme:own/.test(L.VizMaze.stats().tint), "By The Theme, a theme on: its colours");
  // Both, the usual: with a theme on, a maze in its colours, the next in the look's own; with none on, always its own
  {
    const Bo = world({ seed: 9 }); Bo.VizCfg.c.maze.size = 8; Bo.VizCfg.c.maze.walls = "brick";
    bad(Bo.VizCfg.c.maze.colour === "both", "Colours: Both to start with");
    const kinds = [];
    for (let k = 0; k < 4; k++) { run(Bo, 2.5, {}); kinds.push(/own$/.test(Bo.VizMaze.stats().tint) ? "own" : "theme"); Bo.VizMaze.next(); }
    bad(kinds.join() === "own,own,own,own", `Both, no theme on: the look's own every time (${kinds.join(" ")})`);
    Bo.VizTheme = { palNow: "fire" }; vm.runInContext("var VizTheme = this.VizTheme;", Bo);
    kinds.length = 0;
    for (let k = 0; k < 6; k++) { run(Bo, 2.5, {}); kinds.push(/own$/.test(Bo.VizMaze.stats().tint) ? "own" : "theme"); Bo.VizMaze.next(); }
    bad(kinds.every((x, i) => !i || x !== kinds[i - 1]) && kinds.indexOf("theme") >= 0, `Both, a theme on: its colours and the look's own, a maze each (${kinds.join(" ")})`);
  }
  const T = world({ seed: 5 }); T.VizCfg.c.maze.size = 8;
  const order = [];
  for (let k = 0; k < 11; k++) { run(T, 2.5, {}); order.push(T.VizMaze.stats().style); T.VizMaze.next(); }
  bad(order.every((s, i) => !i || s !== order[i - 1]), `Take Turns: never the same look twice running (${order.join(" ")})`);
  bad(new Set(order.slice(0, 5)).size === 5, "...each of the five before any comes again");
  notes.looks = order.slice(0, 5).join(" ");
}

// ---- 5b. Doom's theme: a few demons in the corridors, the status bar and pistol over it; plain Maze without it
{
  const theme = (id, shapes) => ({ palNow: null, id: () => id, uses: (k) => (k === "shapes" ? shapes : true) });
  const go = (W, secs) => { let demons = 0, hud = 0, doom = 0, frames = 0, picks = 0; run(W, secs, { fps: 30 }, (s) => { demons = Math.max(demons, s.demons); picks = Math.max(picks, s.picks); hud += s.hud ? 1 : 0; doom += s.doom ? 1 : 0; frames++; }); return { demons, hud, doom, frames, picks }; };
  const P = world({ seed: 4 }); P.VizCfg.c.maze.size = 8; P.VizCfg.c.maze.speed = 3;
  let r = go(P, 60);
  bad(!r.demons && !r.hud && !r.doom && !r.picks && !P.pics.length, `no theme: no demons, no status bar, its pictures never asked for (${JSON.stringify(r)})`);
  const D = world({ seed: 4 }); D.VizCfg.c.maze.size = 8; D.VizCfg.c.maze.speed = 3;
  D.VizTheme = theme("doom", true); vm.runInContext("var VizTheme = this.VizTheme;", D);
  const img0 = D.count.drawImage;
  r = go(D, 120);
  bad(D.pics.slice().sort().join() === "doom-demons.png,doom-hud.png,doom-pickups.png", `Doom on: its three pictures asked for, once (${D.pics.join(" ")})`);
  bad(r.demons >= 1 && r.demons <= 4, `Doom on: the odd demon in sight, never a crowd (${r.demons} at most at once)`);
  bad(r.hud === r.frames && D.count.drawImage - img0 >= r.frames * 3, `...and the status bar and pistol over every frame (${r.hud} of ${r.frames})`);
  bad(r.picks >= 1, `...and its pickups in place of the floating things (${r.picks} at most at once)`);
  { const Q = world({ seed: 4 }); Q.VizCfg.c.maze.objects = false; Q.VizTheme = theme("doom", true); vm.runInContext("var VizTheme = this.VizTheme;", Q);
    const q = go(Q, 20); bad(!q.picks && q.hud === q.frames, `Floating Objects off: no pickups, the bar still (${JSON.stringify(q)})`); }
  const th = D.VizMaze._things(); let kinds = 0; for (let i = 0; i < th.n; i++) if (th.kind[i] >= 7) kinds++;
  bad(kinds >= 3 && kinds <= 4, `three or four demons a maze (${kinds})`);
  { let flips = 0, was = -1, runMax = 0, cur = 0; run(D, 30, { fps: 30 }, (s) => { if (s.face !== was) { if (was >= 0) flips++; was = s.face; cur = 0; } cur++; runMax = Math.max(runMax, cur); });
    bad(flips >= 8 && flips <= 11 && runMax <= 95, `the face looks one way, then the other, about every three seconds (${flips} changes in 30 s)`); }
  { const U = world({ seed: 3 }); U.VizCfg.c.maze.size = 8; U.VizCfg.c.maze.speed = 3; U.VizTheme = theme("doom", true); vm.runInContext("var VizTheme = this.VizTheme;", U);
    let over = 0; run(U, 600, { fps: 30 }, (s) => { if (s.hud && s.roll !== 0) over++; });
    bad(!over, `Doom on: never upside down under the status bar (${over} frames)`);
    const N = world({ seed: 3 }); N.VizCfg.c.maze.size = 8; N.VizCfg.c.maze.speed = 3; let turned = false;
    run(N, 900, { fps: 30 }, (s) => { if (Math.abs(s.roll - Math.PI) < 1e-9) { turned = true; return false; } });
    N.VizTheme = theme("doom", true); vm.runInContext("var VizTheme = this.VizTheme;", N);
    let last = 1; run(N, 6, { fps: 30 }, (s) => { last = s.roll; });
    bad(turned && Math.abs(Math.sin(last / 2)) < 1e-6, `...and a maze already upside down turns back when Doom comes on (${last})`); }
  D.VizTheme.uses = () => false; r = go(D, 5);
  bad(!r.demons && !r.hud && !r.picks, "Doom's Shapes off: plain Maze");
  const Z = world({ seed: 4 }); Z.VizTheme = theme("zelda", true); vm.runInContext("var VizTheme = this.VizTheme;", Z);
  r = go(Z, 20);
  bad(!r.demons && !r.hud && Z.pics.join() === "zelda-pickups.png" && r.picks >= 1, `Zelda: its pickups only, no demons or bar (${Z.pics.join(" ")} ${JSON.stringify(r)})`);
  { const K = world({ seed: 4 }); K.VizTheme = theme("mario", true); vm.runInContext("var VizTheme = this.VizTheme;", K);
    r = go(K, 20); bad(!r.demons && !r.hud && !r.picks && !K.pics.length, "a theme with none of its own here: plain Maze"); }
  // (Doom mixed in behind another theme, 2026-12-12, the user's: "doesn't show the overlay or demons when mixed")
  const mixed = (ids, shapes) => ({ palNow: "zelda", id: () => ids[0], ids: () => ids.slice(), uses: (k) => (k === "shapes" ? shapes : true) });
  const M = world({ seed: 4 }); M.VizCfg.c.maze.size = 8; M.VizCfg.c.maze.speed = 3; M.VizTheme = mixed(["zelda", "doom"], true); vm.runInContext("var VizTheme = this.VizTheme;", M);
  r = go(M, 120);
  bad(r.demons >= 1 && r.hud === r.frames, `Doom mixed in after another theme: its demons and status bar still (${JSON.stringify(r)})`);
  { const M2 = world({ seed: 4 }); M2.VizTheme = mixed(["mario", "christmas"], true); vm.runInContext("var VizTheme = this.VizTheme;", M2);
    r = go(M2, 20); bad(!r.demons && !r.hud && !M2.pics.length, "two other themes mixed: plain Maze"); }
  M.VizTheme.uses = () => false; r = go(M, 5);
  bad(!r.demons && !r.hud, "Doom mixed in with Shapes off: plain Maze");
  const N = world({ seed: 4, noPics: true }); N.VizTheme = theme("doom", true); vm.runInContext("var VizTheme = this.VizTheme;", N);
  let threw = null; try { r = go(N, 20); } catch (e) { threw = e; }
  bad(!threw && !r.demons && !r.hud, `Doom on but its pictures didn't come: plain Maze, nothing thrown (${threw ? threw.message : "ok"})`);
  const R = world({ seed: 4, reduce: true }); R.VizTheme = theme("doom", true); vm.runInContext("var VizTheme = this.VizTheme;", R);
  r = go(R, 20);
  bad(r.hud === r.frames, "Reduce Motion: the status bar still, the pistol not bobbing");
}

// ---- 6. the wiring
{
  const W = world();
  const ids = W.VIZ_STYLES.map((s) => s[0]), names = W.VIZ_STYLES.map((s) => s[1]);
  bad(ids.indexOf("maze") >= 0 && names[ids.indexOf("maze")] === "Maze", "Maze is in VIZ_STYLES");
  bad(names.join() === names.slice().sort((a, b) => a.localeCompare(b)).join(), "VIZ_STYLES still A to Z");
  bad(W.VIZ_EDIT.some((e) => e[0] === "maze") && W.VIZ_EDIT.map((e) => e[1]).join() === W.VIZ_EDIT.map((e) => e[1]).sort((a, b) => a.localeCompare(b)).join(), "Maze has its settings page, the list still A to Z");
  const D = W.VIZ_DEFAULTS.maze;
  bad(D && D.walls === "turns" && D.colour === "both" && D.speed === 1 && D.size === 12 && D.pulse === 1 && D.objects === true && D.flips === true && D.map === false, "its defaults");
  bad(W.VIZ_DEFAULTS.shown.maze === true && W.VIZ_COLOUR_USUAL.maze === "own", "shown from the start; By The Theme's usual is its own colours");
  bad(W.VizScene.styles.indexOf("maze") >= 0 && W.VizClassic.styles.indexOf("maze") >= 0 && W.VizClassic.trails("maze"), "vizscene.js and vizclassic.js hand it its frames, at fewer pixels");
  const set = read("vizset.js"), panel = (/\$\{panel\("maze", `([\s\S]*?)`\)\}/.exec(set) || [, ""])[1];
  bad(panel.length > 200, "its settings panel");
  for (const k of ["maze.walls", "maze.colour", "maze.speed", "maze.size", "maze.pulse", "maze.objects", "maze.flips", "maze.map"]) bad(panel.indexOf('"' + k + '"') >= 0, `a setting for ${k}`);
  for (const lbl of ["Walls", "Colours", "Speed", "Maze Size", "Light On The Beat", "Floating Objects", "Upside-Down Flips", "Overhead Map", "Take Turns", "Both (Take Turns)", "By The Theme", "Own Colours"]) bad(panel.indexOf('"' + lbl + '"') >= 0, `"${lbl}" in Title Case`);
  for (const [, l] of W.VIZ_MAZE_WALLS.concat([[0, "Small"], [0, "Medium"], [0, "Large"]])) bad(/^[A-Z][a-z]+$/.test(l), `"${l}" in Title Case`);
  const viz = read("viz.js"), later = (/const VIZ_LATER = \[([^\]]*)\]/.exec(viz) || [, ""])[1];
  bad(later.indexOf('"vizmaze.js"') >= 0 && /maze: \["vizmaze\.js"\]/.test(viz), "viz.js reads vizmaze.js when it's wanted, and waits for it");
  bad(!/<script src="vizmaze\.js/.test(read("index.html")), "index.html doesn't read it at launch");
  bad(/style === "maze" && typeof VizMaze !== "undefined" \? VizMaze/.test(viz), "the next-shape buttons: a new maze");
  const tv = read("tv.html");
  bad(tv.indexOf('<script src="vizmaze.js">') >= 0 && tv.indexOf('<script src="vizmaze.js">') < tv.indexOf('<script src="vizscene.js">'), "tv.html loads vizmaze.js before vizscene.js");
  bad(/style === "maze" && typeof VizMaze !== "undefined"\) return VizMaze/.test(read("tvviz.js")), "the TV remote's up and down: a new maze");
  bad(read("sw.js").indexOf('"/vizmaze.js"') >= 0, "sw.js keeps vizmaze.js for offline");
  const pick = read("vizpick.js");
  bad(/maze: \{ k: "walls", auto: \["turns", "Take Turns"\], list: \(\) => VIZ_MAZE_WALLS \}/.test(pick) && /v === "maze" \? \[\["own", "Own Colours"\]\]/.test(pick) && /rows: \[\["both", "Both \(Take Turns\)"\]\]\.concat\(rows\), autos: 3/.test(pick), "the visualiser menu: its walls under it, its colours");
  const src = read("vizmaze.js");
  bad(!/microsoft|opengl|\bwindows\b/i.test(src.replace(/win9x maze/, "")), "no other maker's names in it");
  const pics = src.match(/"[^"]+\.(?:png|webp|jpg)"/g) || [];
  bad(pics.sort().join() === '"doom-demons.png","doom-hud.png","doom-pickups.png","zelda-pickups.png"', `no pictures but Doom's three and Zelda's pickups: everything else drawn in code (${pics.join(" ")})`);
  bad(read("sw.js").indexOf('"/doom-hud.png"') >= 0 && read("sw.js").indexOf('"/doom-demons.png"') >= 0 && read("sw.js").indexOf('"/doom-pickups.png"') >= 0 && fs.existsSync(path.join(STATIC, "doom-hud.png")) && fs.existsSync(path.join(STATIC, "doom-pickups.png")) && read("sw.js").indexOf('"/zelda-pickups.png"') >= 0 && fs.existsSync(path.join(STATIC, "zelda-pickups.png")), "sw.js keeps the themes' four pictures for offline, and they're there");
}

console.log(JSON.stringify({ ok: !problems.length, problems, notes }));
