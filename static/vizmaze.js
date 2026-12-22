"use strict";
// Maze (2026-12-05, the user's: "based on win9x maze"): our own take on the first-person 3D maze screensavers of
// 1990s PCs. A camera walks by itself through a maze made at random: straight along the corridors, a smooth quarter
// turn at corners and junctions, round at dead ends, exploring until it finds the way out (a glowing sunburst), then a
// new maze is made (also after five minutes, and with the next-shape button).
// Everything is drawn here in code: the brick, stone, tile, wood and hedge walls, their floors and ceilings and the
// floating things are our own (nobody's pictures, textures or logos).
// The music, gently (as the other scenes): the light swells a little on the beats (vizMazeGlow: eased in and out,
// at most VIZ_MAZE_PULSE of the way brighter, never more than two a second, none with Reduce Motion); the walk is a
// little quicker when it's louder (the loudness smoothed over a second or two, so the pace never stutters); the
// floating gems, stars, orbs, rings and notes each swell with their own part of the spectrum and spin faster when it's
// louder. Walking into the pair of arrows turns the maze upside down (Upside-Down Flips; never with Reduce Motion); the things in it
// turn over with it, so they still show the right way up.
// Themes: only Doom's and Zelda's have anything of their own here (the user's: "don't want to go crazy on theming on
// this one"): Doom's demons in the corridors and its status bar and pistol over the picture, and both's pickups in
// place of the floating things (2026-12-12, the user's pictures; shapesOn, below).
// Easy going on phones and TVs: a little picture (at most 320 across, about 60,000 pixels; 208 across and 26,000 on a
// TV) worked out a pixel at a time and drawn up sharp, so the chunky look is also what keeps it quick. Its buffers are
// made once for a size; a frame makes nothing new. 2D canvas only, so it runs wherever Bars does, the TVs included;
// written for their Chrome 63 (no ?. or ??, no catch without its (e)). vizscene.js hands it its frames.
// Settings: VizCfg.c.maze (vizset.js).

const VIZ_MAZE_PULSE = 0.18;                         // (the most a beat brightens the light)
const VIZ_MAZE_BEAT_GAP = 500;                       // (ms between two swells, at least)
const VIZ_MAZE_MAX = 300;                            // (seconds in one maze, at most)
// How much the light swells `age` ms after a beat (0..1): up over 150 ms, easing away over a second or so.
function vizMazeGlow(age) {
  if (!(age >= 0) || age > 2500) return 0;
  if (age < 150) { const u = age / 150; return u * u * (3 - 2 * u); }
  return Math.exp(-(age - 150) / 420);
}
// A maze of n by n cells with thin walls between them. V[y * (n + 1) + x]: a wall on the west side of cell (x, y)
// (x = n: the east edge); H[y * n + x]: one on its north side (y = n: the south edge). Every cell can be reached from
// every other; `loops` (0..1) of the inner walls are then taken out as well, so there are a few ways round.
function vizMazeBuild(n, rnd, loops) {
  const V = new Uint8Array((n + 1) * n), H = new Uint8Array(n * (n + 1)), seen = new Uint8Array(n * n), stack = new Int32Array(n * n);
  V.fill(1); H.fill(1);
  let sp = 0, x = Math.floor(rnd() * n) % n, y = Math.floor(rnd() * n) % n;
  seen[y * n + x] = 1; stack[sp++] = y * n + x;
  while (sp) {
    const c = stack[sp - 1]; x = c % n; y = (c - x) / n;
    let cnt = 0, pick = -1;
    for (let d = 0; d < 4; d++) {
      const nx = x + (d === 0 ? 1 : d === 2 ? -1 : 0), ny = y + (d === 1 ? 1 : d === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= n || ny >= n || seen[ny * n + nx]) continue;
      cnt++; if (rnd() * cnt < 1) pick = d;
    }
    if (pick < 0) { sp--; continue; }
    if (pick === 0) V[y * (n + 1) + x + 1] = 0; else if (pick === 2) V[y * (n + 1) + x] = 0; else if (pick === 1) H[(y + 1) * n + x] = 0; else H[y * n + x] = 0;
    x += pick === 0 ? 1 : pick === 2 ? -1 : 0; y += pick === 1 ? 1 : pick === 3 ? -1 : 0;
    seen[y * n + x] = 1; stack[sp++] = y * n + x;
  }
  for (let k = Math.floor((loops || 0) * 2 * n * (n - 1)); k > 0; k--) {
    if (rnd() < 0.5) V[(Math.floor(rnd() * n) % n) * (n + 1) + 1 + Math.floor(rnd() * (n - 1)) % (n - 1)] = 0;
    else H[(1 + Math.floor(rnd() * (n - 1)) % (n - 1)) * n + Math.floor(rnd() * n) % n] = 0;
  }
  return { n: n, V: V, H: H };
}
// Whether cell (x, y) is open towards d (0 east, 1 south, 2 west, 3 north)
function vizMazeOpen(m, x, y, d) {
  const n = m.n;
  return d === 0 ? !m.V[y * (n + 1) + x + 1] : d === 2 ? !m.V[y * (n + 1) + x] : d === 1 ? !m.H[(y + 1) * n + x] : !m.H[y * n + x];
}
// How many steps each cell is from (sx, sy), walking: an Int16Array, n * n
function vizMazeSteps(m, sx, sy) {
  const n = m.n, dist = new Int16Array(n * n).fill(-1), q = new Int32Array(n * n);
  let a = 0, b = 0;
  dist[sy * n + sx] = 0; q[b++] = sy * n + sx;
  while (a < b) {
    const c = q[a++], x = c % n, y = (c - x) / n;
    for (let d = 0; d < 4; d++) {
      if (!vizMazeOpen(m, x, y, d)) continue;
      const k = (y + (d === 1 ? 1 : d === 3 ? -1 : 0)) * n + x + (d === 0 ? 1 : d === 2 ? -1 : 0);
      if (dist[k] < 0) { dist[k] = dist[c] + 1; q[b++] = k; }
    }
  }
  return dist;
}
// The walker: explores from (sx, sy), never through a wall. next(facing): the way it goes now (0..3), preferring cells
// it hasn't been in (straight on a little more often than not), else back the way it came; -1 once it's been
// everywhere and is back at the start. So it always finds the way out, in at most two steps a cell.
function vizMazeWalker(m, sx, sy, rnd) {
  const n = m.n, seen = new Uint8Array(n * n), stack = new Int8Array(n * n + 1);
  let sp = 0, x = sx, y = sy;
  seen[sy * n + sx] = 1;
  return {
    x: () => x, y: () => y, seen: seen,
    next: (facing) => {
      let cnt = 0, pick = -1, ahead = false;
      for (let d = 0; d < 4; d++) {
        if (!vizMazeOpen(m, x, y, d)) continue;
        if (seen[(y + (d === 1 ? 1 : d === 3 ? -1 : 0)) * n + x + (d === 0 ? 1 : d === 2 ? -1 : 0)]) continue;
        cnt++; if (d === facing) ahead = true;
        if (rnd() * cnt < 1) pick = d;
      }
      if (cnt) {
        if (ahead && rnd() < 0.5) pick = facing;
        stack[sp++] = pick;
      } else {
        if (!sp) return -1;
        pick = (stack[--sp] + 2) & 3;
      }
      x += pick === 0 ? 1 : pick === 2 ? -1 : 0; y += pick === 1 ? 1 : pick === 3 ? -1 : 0;
      seen[y * n + x] = 1;
      return pick;
    } };
}

const VizMaze = (() => {
  const PI = Math.PI, TS = 32, TM = TS - 1, TT = TS * TS, LV = 32, SP = 24;
  const still = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const ease = (u) => u * u * (3 - 2 * u);
  const band = (lv, a, b) => { if (!lv) return 0; let s = 0, c = 0; for (let i = a; i < b && i < lv.length; i++) { s += lv[i] || 0; c++; } return c ? s / c : 0; };
  // ---- the textures, drawn here (32 by 32, each joining up with itself at its edges)
  const hash = (x, y, s) => { let h = Math.imul(x & 255, 374761393) ^ Math.imul(y & 255, 668265263) ^ Math.imul(s + 1, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  // (soft noise on a lattice `cell` texels apart, going round at the edges)
  const soft = (x, y, cell, s) => {
    const w = TS / cell, gx = x / cell, gy = y / cell, x0 = Math.floor(gx), y0 = Math.floor(gy), u = gx - x0, v = gy - y0;
    const a = hash(x0 % w, y0 % w, s), b = hash((x0 + 1) % w, y0 % w, s), c = hash(x0 % w, (y0 + 1) % w, s), d = hash((x0 + 1) % w, (y0 + 1) % w, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const tex = (fn) => { const t = new Uint8Array(TT * 3); for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) { const c = fn(x, y), o = (y * TS + x) * 3; t[o] = clamp(c[0], 0, 255); t[o + 1] = clamp(c[1], 0, 255); t[o + 2] = clamp(c[2], 0, 255); } return t; };
  const lit = (c, k) => [c[0] + k, c[1] + k, c[2] + k];
  const dim = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  const brick = (x, y) => {
    const row = y >> 3, off = row & 1 ? 8 : 0, bx = (x + off) & 15, by = y & 7, id = ((x + off) >> 4) & 1;
    if (by === 7 || bx === 15) return lit([170, 162, 148], hash(x, y, 1) * 22 - 11);
    const v = hash(id, row, 2) * 40 - 20, nz = hash(x, y, 3) * 18 - 9, edge = by === 0 ? 16 : by === 6 ? -16 : bx === 0 ? 10 : bx === 14 ? -12 : 0;
    return [156 + v + nz + edge, 66 + v * 0.5 + nz * 0.6 + edge * 0.6, 46 + v * 0.3 + nz * 0.5 + edge * 0.5];
  };
  const stone = (x, y) => {
    const row = y >> 4, by = y & 15, cut = row ? 20 : 12, id = x < cut ? 0 : 1, bx = x < cut ? x : x - cut, bw = x < cut ? cut : TS - cut;
    if (by === 15 || bx === bw - 1) return lit([50, 52, 60], hash(x, y, 4) * 14);
    const v = hash(id, row, 5) * 30 - 15, nz = soft(x, y, 4, 6) * 26 - 13 + hash(x, y, 7) * 14 - 7, edge = by === 0 || bx === 0 ? 18 : by === 14 || bx === bw - 2 ? -18 : 0;
    return [120 + v + nz + edge, 121 + v + nz + edge, 130 + v + nz + edge];
  };
  const tile = (x, y) => {
    const bx = x & 15, by = y & 15, alt = ((x >> 4) + (y >> 4)) & 1;
    if (bx === 15 || by === 15) return [206, 208, 202];
    const base = alt ? [228, 224, 206] : [38, 138, 150], edge = bx === 0 || by === 0 ? 22 : bx === 14 || by === 14 ? -26 : 0, shine = bx > 2 && bx < 6 && by > 2 && by < 5 ? 34 : 0;
    return lit(base, edge + shine + hash(x, y, 8) * 8 - 4);
  };
  const wood = (x, y) => {
    const bx = x & 7, pl = x >> 3;
    if (bx === 0) return [48, 30, 16];
    const v = hash(pl, 0, 9) * 28 - 14, grain = (hash(x, y >> 2, 10) * 20 - 10) + Math.sin((y + hash(pl, 1, 11) * 40) * 0.3927 + x * 0.9817) * 7, nail = bx === 4 && (y === 3 || y === 28) ? -60 : 0, edge = bx === 1 ? 12 : bx === 7 ? -14 : 0;
    const k = v + grain + nail + edge;
    return [140 + k, 96 + k * 0.8, 54 + k * 0.6];
  };
  const hedge = (x, y) => {
    const a = soft(x, y, 8, 12), b = soft(x, y, 4, 13), h = hash(x, y, 14), k = (a * 0.6 + b * 0.4 - 0.5) * 70 + (h > 0.86 ? 34 : h < 0.2 ? -26 : 0);
    return [40 + k * 0.5, 108 + k, 44 + k * 0.45];
  };
  const checker = (x, y) => {
    const bx = x & 15, by = y & 15, alt = ((x >> 4) + (y >> 4)) & 1;
    if (bx === 0 || by === 0) return [60, 54, 50];
    return lit(alt ? [204, 194, 172] : [104, 34, 34], hash(x, y, 15) * 14 - 7);
  };
  const flags = (x, y) => {
    const row = y >> 4, bx = (x + (row ? 9 : 0)) & 15, by = y & 15;
    if (bx === 0 || by === 0) return [44, 42, 44];
    const v = hash((x + (row ? 9 : 0)) >> 4, row, 16) * 26 - 13, nz = soft(x, y, 4, 17) * 22 - 11 + hash(x, y, 18) * 10 - 5;
    return [112 + v + nz, 106 + v + nz, 98 + v + nz];
  };
  const small = (x, y) => {
    const bx = x & 7, by = y & 7, alt = ((x >> 3) + (y >> 3)) & 1;
    if (bx === 0 || by === 0) return [150, 156, 160];
    return lit(alt ? [232, 236, 238] : [70, 118, 190], hash(x, y, 19) * 8 - 4 + (bx === 1 || by === 1 ? 12 : 0));
  };
  const boards = (x, y) => { const c = wood(y, x); return [c[0] * 0.82, c[1] * 0.8, c[2] * 0.78]; };
  const grass = (x, y) => { const c = hedge((x + 11) & TM, (y + 5) & TM); return [c[0] * 1.25 + 14, c[1] * 1.1 + 12, c[2] * 0.9]; };
  const plaster = (x, y) => lit([196, 190, 176], soft(x, y, 8, 20) * 20 - 10 + hash(x, y, 21) * 8 - 4);
  const vault = (x, y) => dim(stone(x, y), 0.55);
  const panels = (x, y) => {
    const bx = x & 15, by = y & 15;
    if (bx === 0 || by === 0) return [120, 124, 128];
    return lit([212, 214, 210], (bx % 4 === 2 && by % 4 === 2 ? -40 : 0) + hash(x, y, 22) * 6 - 3);
  };
  const beams = (x, y) => { const by = y & 15; if (by < 4) return lit([70, 44, 24], (by === 0 ? 14 : by === 3 ? -14 : 0) + hash(x, y, 23) * 10 - 5); return dim(wood(x, y), 0.62); };
  const sky = (x, y) => { const h = hash(x, y, 24), k = soft(x, y, 8, 25) * 14; return h > 0.985 ? [230, 232, 255] : h > 0.97 ? [120, 130, 190] : [12 + k * 0.4, 18 + k * 0.6, 44 + k]; };
  // each look: its walls, floor and ceiling (made the first time it's wanted)
  const LOOKS = { brick: [brick, checker, plaster], stone: [stone, flags, vault], tile: [tile, small, panels], wood: [wood, boards, beams], hedge: [hedge, grass, sky] };
  const KEYS = ["brick", "stone", "tile", "wood", "hedge"];
  const made = {};
  const look = (k) => { if (!made[k]) made[k] = LOOKS[k].map(tex); return made[k]; };

  // ---- the floating things, drawn here (24 by 24; 0 clear, 1 dark .. 4 bright)
  const sprite = (fn) => { const s = new Uint8Array(SP * SP); for (let y = 0; y < SP; y++) for (let x = 0; x < SP; x++) s[y * SP + x] = fn(x - 11.5, y - 11.5, x, y); return s; };
  const SPR = [
    sprite((dx, dy) => { const ax = Math.abs(dx), k = ax / 8.5 + Math.abs(dy) / 11; return k >= 1 ? 0 : k > 0.86 ? 1 : dy < -3 ? (dx < 0 ? 4 : 3) : (dx < 0 ? 3 : 2); }),            // gem
    sprite((dx, dy) => { const r = Math.sqrt(dx * dx + dy * dy), w = 2 * PI / 5; let t = (Math.atan2(dy, dx) + PI / 2 + 4 * PI) % w / w; t = Math.abs(t - 0.5) * 2; const R = 4.4 + 6.4 * Math.pow(1 - t, 1.3); return r >= R ? 0 : r > R - 1.2 ? 1 : r < 3 ? 4 : t < 0.5 ? 3 : 2; }),   // star
    sprite((dx, dy) => { const r = Math.sqrt(dx * dx + dy * dy), h = Math.sqrt((dx + 3.5) * (dx + 3.5) + (dy + 4) * (dy + 4)); return r >= 10.5 ? 0 : h < 3 ? 4 : h < 7.5 ? 3 : r > 9 ? 1 : 2; }),   // orb
    sprite((dx, dy) => { const r = Math.sqrt(dx * dx + dy * dy), h = Math.sqrt((dx + 5.5) * (dx + 5.5) + (dy + 6) * (dy + 6)); return r < 6 || r >= 10.8 ? 0 : r < 6.9 || r > 9.9 ? 1 : h < 2.6 ? 4 : dx + dy < -2 ? 3 : 2; }),   // ring
    sprite((dx, dy, x, y) => { const ex = (x - 8.5) / 4.6, ey = (y - 17.5) / 3.5; if (ex * ex + ey * ey < 1) return ex + ey < -0.5 ? 4 : 3; if (x >= 12 && x <= 13 && y >= 4 && y <= 18) return 3; const f = 4 + (x - 13) * 0.9; return x > 13 && x <= 18 && y >= f && y <= f + 3 ? 2 : 0; }),   // note
    sprite((dx, dy, x, y) => { const ax = Math.abs(dx); if (y >= 2 && y <= 10 && ax < (y - 2) * 0.8 + 0.6) return ax < 1.5 ? 4 : 3; if (y >= 13 && y <= 21 && ax < (21 - y) * 0.8 + 0.6) return ax < 1.5 ? 3 : 2; return 0; }),   // the arrows (upside down)
    sprite((dx, dy) => { const r = Math.sqrt(dx * dx + dy * dy); if (r < 5.5) return 4; if (r < 7) return 3; return r < 11.5 && Math.abs(Math.sin(4 * Math.atan2(dy, dx))) < 0.38 ? (r > 9.5 ? 2 : 3) : 0; }),   // the way out
  ];
  const FLIP = 5, GOAL = 6, CYBER = 7, MANC = 8, CACO = 9;
  // ---- Doom's theme (2026-12-05, the user's: "the odd cacodemon, cyberdemon etc come up", the status bar and pistol
  // over it): the demons Vaporwave's Doom scenes use (doom-demons.png, the user's own pictures: vizvapor.js DEMON),
  // standing or floating in the corridors, and the status bar and pistol from the user's screenshot (doom-hud.png:
  // the bar 320x32, the pistol under it). While Doom's theme is on with its Shapes (Theme Settings). Both read
  // when first wanted; until they've come, plain Maze. Whenever Doom's anywhere in the mix (2026-12-12, the user's: it
  // didn't show mixed with another theme), not only leading it; the other theme's colours go on as they were.
  const DCELL = [[0, 0, 51, 64], [52, 0, 107, 80], [160, 0, 25, 26]];   // (Cyberdemon, Mancubus, Cacodemon on the sheet)
  const DTALL = [0.86, 0.72, 0.4];                    // (how tall each stands, the wall 1)
  const HUD_BAR = [0, 0, 320, 32], HUD_GUN = [0, 32, 70, 53], HUD_FACE = [145, 33], HUD_LOOK = 3;   // (the face's panel on the bar: from, width; seconds it looks each way)
  const DM = { img: null, pix: null, w: 0, h: 0, hud: null, hudOk: false, asked: false };
  // (the themes in the mix now, with their Shapes on: [] for none)
  function shapesOn() {
    try {
      if (typeof VizTheme === "undefined" || !VizTheme.uses("shapes")) return [];
      if (VizTheme.ids) return VizTheme.ids();
      const id = VizTheme.id && VizTheme.id(); return id ? [id] : [];
    } catch (e) { return []; }
  }
  function doomAsk() {
    if (DM.asked || typeof Image === "undefined") return;
    DM.asked = true;
    const again = function () { setTimeout(function () { DM.asked = false; }, 30000); };   // (not loaded, offline say: tried again in a while)
    const a = new Image();
    a.onload = function () {
      try {
        const c = document.createElement("canvas"); c.width = a.width; c.height = a.height;
        const x = c.getContext("2d"); x.drawImage(a, 0, 0);
        DM.pix = new Uint32Array(x.getImageData(0, 0, a.width, a.height).data.buffer); DM.w = a.width; DM.h = a.height; DM.img = a;
      } catch (e) { again(); }
    };
    a.onerror = again; a.src = "doom-demons.png";
    const b = new Image();
    b.onload = function () { DM.hud = b; DM.hudOk = true; };
    b.onerror = again; b.src = "doom-hud.png";
  }
  // ---- a theme's pickups in place of the floating things (2026-12-12, the user's pictures): while its theme's in the
  // mix with its Shapes on. Doom's (doom-pickups.png, the user's sheet as it came: its cyan and teal see-through) lie
  // on the floor, the ones with frames going round them as in the game; Zelda's (zelda-pickups.png, cut from the user's
  // picture on its own pixel grid, the white round them see-through) float and bob like the usual things. Each item:
  // its frames [x, y, w, h], four going there and back; still with Reduce Motion. Two themes with pickups in the mix:
  // every other thing each's. Read when first wanted; until then the usual things.
  const PK_GAP = 0.17;                                // (a frame's time, seconds)
  const PKF = (xs, y, w, h) => xs.map((x) => [x, y, w, h]);
  const PICK_DOOM = [
    PKF([1], 15, 62, 24), PKF([64], 15, 63, 12), PKF([128], 15, 54, 14), PKF([183], 15, 54, 16), PKF([238], 15, 62, 16), PKF([301], 15, 54, 16), PKF([356], 15, 61, 36),   // (weapons)
    PKF([1], 66, 9, 11), PKF([11], 66, 28, 16), PKF([40], 66, 15, 7), PKF([56], 66, 32, 12), PKF([89], 66, 12, 27), PKF([102], 66, 54, 21), PKF([157], 66, 17, 12), PKF([175], 66, 32, 21), PKF([208], 66, 22, 29),   // (ammo)
    PKF([1, 16, 31, 46], 110, 14, 18), PKF([61, 78, 95, 112], 110, 16, 15), PKF([129], 110, 14, 15), PKF([144], 110, 14, 15), PKF([159], 110, 14, 15),   // (health and armour)
    PKF([174], 110, 28, 19), PKF([203], 110, 28, 19), PKF([232], 110, 28, 19), PKF([261, 293], 110, 31, 17), PKF([325, 357], 110, 31, 17),
    PKF([389, 415, 441, 467], 110, 25, 25), PKF([493, 519, 545, 571], 110, 25, 25),
    PKF([1], 150, 24, 47), PKF([26, 52, 78, 104], 150, 25, 25), PKF([130, 156, 182, 208], 150, 25, 25), PKF([234, 263], 150, 28, 13), PKF([292, 321, 350, 379], 150, 28, 27),   // (powerups)
    PKF([408], 150, 28, 19), PKF([437], 150, 28, 19), PKF([466], 150, 28, 19),
    PKF([1, 16], 212, 14, 16), PKF([31, 46], 212, 14, 16), PKF([61, 76], 212, 14, 16), PKF([91, 105], 212, 13, 16), PKF([119, 133], 212, 13, 16), PKF([147, 161], 212, 13, 16),   // (keys)
  ];
  const PICK_ZELDA = [
    PKF([8], 43, 18, 18), PKF([32], 43, 17, 18), PKF([54], 43, 18, 18), PKF([77], 43, 18, 18), PKF([100], 43, 18, 18), PKF([123], 44, 18, 17),   // (sword, shield, fairy, compass, Triforce, cucco)
    PKF([42], 68, 18, 16), PKF([65], 68, 18, 16), PKF([88], 68, 18, 16),   // (hearts)
    PKF([9], 88, 16, 18), PKF([32], 88, 16, 18), PKF([55], 88, 16, 18), PKF([81], 89, 10, 16), PKF([104], 89, 10, 16), PKF([127], 89, 10, 16),   // (potions, rupees)
  ];
  // (size: the sheet's pixels to a wall's height)
  const PKS = {
    doom: { src: "doom-pickups.png", key: [0xffff00, 0x808000], size: 72, floor: true, items: PICK_DOOM, pix: null, w: 0, asked: false },
    zelda: { src: "zelda-pickups.png", key: null, size: 50, floor: false, items: PICK_ZELDA, pix: null, w: 0, asked: false },
  };
  function pkAsk(pk) {
    if (pk.asked || typeof Image === "undefined") return;
    pk.asked = true;
    const again = function () { setTimeout(function () { pk.asked = false; }, 30000); };
    const p = new Image();
    p.onload = function () {
      try {
        const c = document.createElement("canvas"); c.width = p.width; c.height = p.height;
        const x = c.getContext("2d"); x.drawImage(p, 0, 0);
        const px = new Uint32Array(x.getImageData(0, 0, p.width, p.height).data.buffer);
        if (pk.key) for (let i = 0; i < px.length; i++) if (pk.key.indexOf(px[i] & 0xffffff) >= 0) px[i] = 0;
        pk.pix = px; pk.w = p.width;
      } catch (e) { again(); }
    };
    p.onerror = again; p.src = pk.src;
  }
  function pkFrame(fr, calm) {
    if (calm || fr.length < 2) return fr[0];
    const t = Math.floor(S.t / (fr.length === 2 ? PK_GAP * 1.7 : PK_GAP));
    return fr.length === 4 ? fr[[0, 1, 2, 3, 2, 1][t % 6]] : fr[t % fr.length];
  }
  const OWN = [[80, 220, 255], [255, 214, 64], [255, 96, 120], [140, 255, 140], [200, 150, 255], [255, 255, 255], [255, 236, 150]];
  const SCALE = [0.34, 0.36, 0.3, 0.34, 0.36, 0.42, 0.5, 0, 0, 0];
  const MAXO = 26;

  // ---- what's kept between frames
  const B = { bw: 0, bh: 0, cv: null, gx: null, img: null, pix: null, z: null, tx: null, fl: 1 };
  const WT = new Uint32Array(LV * TT), FT = new Uint32Array(LV * TT), CT = new Uint32Array(LV * TT);
  const ramp = new Uint8Array(16 * 3), sc = new Uint32Array(5);
  const O = { n: 0, x: new Float32Array(MAXO), y: new Float32Array(MAXO), kind: new Uint8Array(MAXO), band: new Uint8Array(MAXO), ph: new Float32Array(MAXO), lvl: new Float32Array(MAXO),
    on: new Uint8Array(MAXO), col: new Uint8Array(MAXO * 3), depth: new Float32Array(MAXO), order: new Uint8Array(MAXO), pk: new Uint8Array(MAXO) };
  const MP = { cv: null, gx: null, px: 0, cell: 0, key: "" };
  const S = { m: null, w: null, n: 0, style: "", last: "", bag: [], cx: 0, cy: 0, tx: 0, ty: 0, u: 0, face: 0, ang: 0, a0: 0, a1: 0, turnU: 1, turnDur: 0.55, mode: "walk",
    gx: 0, gy: 0, age: 0, t: 0, beatAt: -1e9, es: 0, dip: 1, dipDir: -1, roll: 0, rollFrom: 0, rollTo: 0, rollU: 1, mazes: 0, tintKey: "", tintAt: -1, sizeWas: 0, glow: 0, swell: 0, left: 0, themed: false, doom: false, pks: [], bob: 0, shown: 0,
    stats: { n: 0, style: "", mode: "", x: 0, y: 0, cx: 0, cy: 0, ang: 0, roll: 0, mazes: 0, bw: 0, bh: 0, glow: 0, light: 0, objs: 0, drawn: 0, demons: 0, picks: 0, pickPx: 0, doom: false, hud: false, face: 0, dip: 0, pace: 0, tint: "" } };
  const rnd = Math.random;

  // ---- colours: each texture's own, or (a palette picked, or a theme on under By The Theme) that palette's
  function tintId() {
    let v = String(VizCfg.c.maze.colour || "both");
    // (Both, the usual, the user's 2026-12-05: while a theme's on, one maze in its colours, the next in the look's own)
    if (v === "both") v = S.themed ? "theme:own" : "own";
    if (v.slice(0, 6) === "theme:") { if (typeof VizTheme !== "undefined" && VizTheme.palNow) return v; v = v.slice(6); }
    return v === "own" ? null : v;
  }
  function table(dst, src, tinted, k) {
    for (let i = 0; i < TT; i++) {
      let r = src[i * 3], g = src[i * 3 + 1], b = src[i * 3 + 2];
      if (tinted) { const lum = (r * 0.3 + g * 0.59 + b * 0.11) / 255, o = Math.min(15, Math.floor(lum * 16)) * 3, m = (0.45 + 0.55 * lum) * k; r = ramp[o] * m; g = ramp[o + 1] * m; b = ramp[o + 2] * m; }
      for (let l = 0; l < LV; l++) { const s = l / (LV - 1); dst[l * TT + i] = (0xff000000 | ((b * s) & 255) << 16 | ((g * s) & 255) << 8 | ((r * s) & 255)) >>> 0; }
    }
  }
  function retint(id) {
    const t = look(S.style);
    if (id) for (let i = 0; i < 16; i++) { const c = VizPal.at(id, i / 15, false); ramp[i * 3] = c[0]; ramp[i * 3 + 1] = c[1]; ramp[i * 3 + 2] = c[2]; }
    table(WT, t[0], !!id, 1); table(FT, t[1], !!id, 0.8); table(CT, t[2], !!id, 0.7);
    for (let i = 0; i < O.n; i++) {
      if (O.kind[i] >= CYBER) continue;               // (Doom's demons: their own picture's colours)
      let c = OWN[O.kind[i]];
      if (id && O.kind[i] < FLIP) { const p = VizPal.at(id, (i * 0.19) % 1, true); c = [p[0] + (255 - p[0]) * 0.3, p[1] + (255 - p[1]) * 0.3, p[2] + (255 - p[2]) * 0.3]; }
      O.col[i * 3] = c[0]; O.col[i * 3 + 1] = c[1]; O.col[i * 3 + 2] = c[2];
    }
  }
  function tintCheck(force) {
    if (!force && S.t - S.tintAt < 0.33) return;
    S.tintAt = S.t;
    const id = tintId();
    const key = S.style + "|" + (id ? id + ":" + VizPal.at(id, 0.1, false).join() + VizPal.at(id, 0.5, false).join() + VizPal.at(id, 0.9, false).join() : "own");
    if (key !== S.tintKey) { S.tintKey = key; retint(id); }
  }

  // ---- a new maze
  const sizeNow = () => clamp(Math.round(+VizCfg.c.maze.size || 12), 6, 20);
  function nextStyle() {
    const want = VizCfg.c.maze.walls;
    if (KEYS.indexOf(want) >= 0) return want;
    if (!S.bag.length) { S.bag = KEYS.slice(); for (let i = S.bag.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const x = S.bag[i]; S.bag[i] = S.bag[j]; S.bag[j] = x; } if (S.bag[S.bag.length - 1] === S.style && S.bag.length > 1) S.bag.reverse(); }
    return S.bag.pop();
  }
  function newMaze() {
    const n = sizeNow(), m = vizMazeBuild(n, rnd, 0.06);
    const sx = Math.floor(rnd() * n) % n, sy = Math.floor(rnd() * n) % n, steps = vizMazeSteps(m, sx, sy);
    let far = 0; for (let i = 0; i < n * n; i++) if (steps[i] > far) far = steps[i];
    // the way out: one of the cells a good way from the start
    let cnt = 0, goal = 0;
    for (let i = 0; i < n * n; i++) if (steps[i] >= far * 0.6) { cnt++; if (rnd() * cnt < 1) goal = i; }
    S.m = m; S.n = n; S.sizeWas = n; S.w = vizMazeWalker(m, sx, sy, rnd);
    S.cx = S.tx = sx; S.cy = S.ty = sy; S.u = 0; S.gx = goal % n; S.gy = (goal - S.gx) / n;
    let f = 0; for (let d = 0; d < 4; d++) if (vizMazeOpen(m, sx, sy, d)) { f = d; break; }
    S.face = f; S.ang = f * PI / 2; S.mode = "walk"; S.turnU = 1; S.age = 0; S.mazes++;
    S.roll = 0; S.rollFrom = 0; S.rollTo = 0; S.rollU = 1;
    S.style = nextStyle(); S.themed = !S.themed;
    // the floating things: the way out, a pair of arrows or two, the rest one in about ten cells; no two in a cell
    const taken = new Uint8Array(n * n); taken[sy * n + sx] = 1; taken[goal] = 1;
    O.n = 0;
    const put = (cell, kind) => { const i = O.n++; O.x[i] = cell % n + 0.5; O.y[i] = Math.floor(cell / n) + 0.5; O.kind[i] = kind; O.band[i] = 2 + (i * 7) % 40; O.ph[i] = rnd() * 6.28; O.lvl[i] = 0; O.on[i] = 1; O.pk[i] = (cell * 7 + S.mazes * 13 + i * 5) & 255; };   // (pk: which theme pickup, picked without the dice so the mazes stay as they were)
    const free = () => { for (let k = 0; k < 40; k++) { const c = Math.floor(rnd() * n * n) % (n * n); if (!taken[c]) { taken[c] = 1; return c; } } return -1; };
    put(goal, GOAL);
    // (Doom's demons: always given their cells, shown only while its theme is on)
    for (let k = 0; k < (n >= 12 ? 4 : 3); k++) { const c = free(); if (c >= 0) put(c, k === 1 ? CYBER : k === 3 ? MANC : CACO); }
    for (let k = n >= 12 ? 2 : 1; k > 0; k--) { const c = free(); if (c >= 0) put(c, FLIP); }
    for (let k = Math.min(MAXO - O.n, Math.round(n * n / 10)); k > 0; k--) { const c = free(); if (c >= 0) put(c, Math.floor(rnd() * 5) % 5); }
    S.tintKey = ""; tintCheck(true);
    MP.key = "";
    arrive(true);
  }
  // at the middle of a cell: what's there, then which way now
  function arrive(first) {
    const calm = still(), C = VizCfg.c.maze;
    if (!first) for (let i = 0; i < O.n; i++) {
      if (!O.on[i] || Math.floor(O.x[i]) !== S.cx || Math.floor(O.y[i]) !== S.cy) continue;
      if (O.kind[i] === FLIP) { if (C.flips === false || calm || (S.doom && DM.hudOk)) continue; S.rollFrom = S.roll; S.rollTo += PI; S.rollU = 0; }
      else if (O.kind[i] >= CYBER) { if (!S.doom || !DM.pix) continue; }
      else if (O.kind[i] < FLIP && C.objects === false) continue;
      O.on[i] = 0;
    }
    if (MP.gx && MP.key) { MP.gx.fillStyle = "rgba(255,255,255,0.16)"; MP.gx.fillRect(S.cx * MP.cell + 2, S.cy * MP.cell + 2, MP.cell - 1, MP.cell - 1); }
    if (S.cx === S.gx && S.cy === S.gy) { S.mode = "out"; S.dipDir = 1; return; }
    const d = S.w.next(S.face);
    if (d < 0) { S.mode = "out"; S.dipDir = 1; return; }
    S.tx = S.cx + (d === 0 ? 1 : d === 2 ? -1 : 0); S.ty = S.cy + (d === 1 ? 1 : d === 3 ? -1 : 0);
    if (d === S.face) { S.mode = "walk"; return; }
    const by = (d - S.face + 4) & 3;
    S.a0 = S.ang; S.a1 = S.ang + (by === 1 ? PI / 2 : by === 3 ? -PI / 2 : rnd() < 0.5 ? PI : -PI);
    S.turnU = 0; S.turnDur = by === 2 ? 0.95 : 0.55; S.face = d; S.mode = "turn";
  }
  function move(dt, pace) {
    if (S.mode === "turn") {
      S.turnU += dt * pace / S.turnDur;
      if (S.turnU >= 1) { S.turnU = 1; S.ang = S.face * PI / 2; S.mode = "walk"; S.u = 0; } else S.ang = S.a0 + (S.a1 - S.a0) * ease(S.turnU);
    } else if (S.mode === "walk") {
      S.u += dt * pace * 1.25;
      if (S.u >= 1) { const over = S.u - 1; S.cx = S.tx; S.cy = S.ty; S.u = 0; arrive(false); if (S.mode === "walk") S.u = Math.min(0.9, over); }
    }
    if (S.rollU < 1) { S.rollU = Math.min(1, S.rollU + dt / 1.8); S.roll = S.rollFrom + (S.rollTo - S.rollFrom) * ease(S.rollU); if (S.rollU >= 1) { S.rollTo = S.rollTo % (2 * PI); S.roll = S.rollTo; } }
  }

  // ---- the picture
  function size(W, H, lite) {
    const most = lite ? 26000 : 60000;
    let bw = Math.min(lite ? 208 : 320, Math.floor(Math.sqrt(most * W / H))) & ~1;
    bw = Math.max(48, bw);
    const bh = Math.max(32, Math.round(bw * H / W) & ~1);
    if (B.cv && B.bw === bw && B.bh === bh) return;
    if (!B.cv) { B.cv = document.createElement("canvas"); B.gx = B.cv.getContext("2d"); }
    B.cv.width = bw; B.cv.height = bh; B.bw = bw; B.bh = bh;
    B.img = B.gx.createImageData(bw, bh); B.pix = new Uint32Array(B.img.data.buffer); B.z = new Float32Array(bw); B.tx = new Uint8Array(bw);
    B.fl = 0.77 * Math.max(bw, bh * 0.8);
  }
  function render(light, lv, calm) {
    const bw = B.bw, bh = B.bh, half = bh >> 1, fl = B.fl, pix = B.pix, zb = B.z, tb = B.tx, m = S.m, n = S.n, V = m.V, H = m.H, n1 = n + 1;
    const px = S.cx + (S.tx - S.cx) * S.u + 0.5, py = S.cy + (S.ty - S.cy) * S.u + 0.5;
    const dx = Math.cos(S.ang), dy = Math.sin(S.ang), rx = -dy, ry = dx, top = (LV - 1) * light;
    // upside down (past halfway round), the things are drawn turned over too, so they come out the right way up (the ones
    // that stand on the floor standing on what then shows as the floor)
    const inv = Math.cos(S.roll) < 0;
    let nearest = half;
    // each column's wall: how far, and where along it
    for (let x = 0; x < bw; x++) {
      const k = (x + 0.5 - bw / 2) / fl, vx = dx + rx * k, vy = dy + ry * k;
      let mx = Math.floor(px), my = Math.floor(py);
      const ddx = vx === 0 ? 1e30 : Math.abs(1 / vx), ddy = vy === 0 ? 1e30 : Math.abs(1 / vy), stx = vx < 0 ? -1 : 1, sty = vy < 0 ? -1 : 1;
      let sdx = vx < 0 ? (px - mx) * ddx : (mx + 1 - px) * ddx, sdy = vy < 0 ? (py - my) * ddy : (my + 1 - py) * ddy, side = 0, dist = 0;
      for (let guard = 0; guard < 64; guard++) {
        if (sdx < sdy) { dist = sdx; side = 0; if (V[my * n1 + mx + (stx > 0 ? 1 : 0)]) break; mx += stx; sdx += ddx; }
        else { dist = sdy; side = 1; if (H[(my + (sty > 0 ? 1 : 0)) * n + mx]) break; my += sty; sdy += ddy; }
        if (mx < 0 || my < 0 || mx >= n || my >= n) break;
      }
      if (dist < 0.02) dist = 0.02;
      zb[x] = dist;
      const hit = side ? px + dist * vx : py + dist * vy;
      tb[x] = (Math.floor((hit - Math.floor(hit)) * TS) & TM) + (side ? TS : 0);
      if (fl / dist / 2 < nearest) nearest = fl / dist / 2;
    }
    // the floor and the ceiling, a row at a time (what the walls cover: left out, all but a pixel or two)
    for (let y = half + Math.max(0, Math.floor(nearest) - 1); y < bh; y++) {
      const p = y - half + 0.5, dist = 0.5 * fl / p, sx = dist * rx / fl, sy = dist * ry / fl;
      let fx = px + dist * dx - sx * bw / 2, fy = py + dist * dy - sy * bw / 2;
      const lev = Math.min(LV - 1, Math.floor(top * 0.9 * Math.max(0.1, 1 / (1 + 0.09 * dist * dist)))) * TT, limit = fl / (2 * (p + 1.5));
      const of = y * bw, oc = (bh - 1 - y) * bw;
      for (let x = 0; x < bw; x++) {
        if (zb[x] > limit) { const i = lev + (((fy * TS) & TM) << 5) + ((fx * TS) & TM); pix[of + x] = FT[i]; pix[oc + x] = CT[i]; }
        fx += sx; fy += sy;
      }
    }
    // the walls over them, a column at a time
    for (let x = 0; x < bw; x++) {
      const dist = zb[x], side = tb[x] >= TS, lh = fl / dist, y0f = half - lh / 2, y0 = y0f < 0 ? 0 : Math.ceil(y0f), y1 = Math.min(bh, Math.ceil(half + lh / 2)), st = TS / lh;
      const lev = Math.min(LV - 1, Math.floor(top * (side ? 0.76 : 1) * Math.max(0.1, 1 / (1 + 0.09 * dist * dist)))) * TT + (tb[x] & TM);
      let tp = (y0 - y0f) * st;
      for (let y = y0, o = y0 * bw + x; y < y1; y++, o += bw) { pix[o] = WT[lev + ((tp & TM) << 5)]; tp += st; }
    }
    // the floating things, the farthest first
    const C = VizCfg.c.maze;
    let cnt = 0, nDemon = 0, nPick = 0, pickPx = 0;
    for (let i = 0; i < O.n; i++) {
      if (!O.on[i]) continue;
      const kd = O.kind[i];
      if (kd >= CYBER ? !(S.doom && DM.pix) : kd === FLIP ? (C.flips === false || calm || (S.doom && DM.hudOk)) : kd < FLIP && C.objects === false) continue;
      const ox = O.x[i] - px, oy = O.y[i] - py, dep = ox * dx + oy * dy;
      if (dep < 0.24 || dep > 11) continue;
      O.depth[i] = dep;
      let j = cnt++;
      while (j > 0 && O.depth[O.order[j - 1]] < dep) { O.order[j] = O.order[j - 1]; j--; }
      O.order[j] = i;
    }
    for (let q = 0; q < cnt; q++) {
      const i = O.order[q], kd = O.kind[i], dep = O.depth[i], lat = (O.x[i] - px) * rx + (O.y[i] - py) * ry;
      if (kd >= CYBER) {
        // a demon off the sheet: standing on the floor (the Cacodemon floating), lit by how far it is
        const cell = DCELL[kd - CYBER], ht = DTALL[kd - CYBER] * fl / dep, wd = ht * cell[2] / cell[3], dpx = DM.pix, dw = DM.w;
        const x0 = bw / 2 + lat / dep * fl - wd / 2, y0 = kd === CACO ? half - ht / 2 - 0.06 * Math.sin(O.ph[i] * 0.5 + i) * fl / dep : inv ? half - 0.5 * fl / dep : half + 0.5 * fl / dep - ht;
        const xa = Math.max(0, Math.ceil(x0)), xb = Math.min(bw - 1, Math.floor(x0 + wd)), ya = Math.max(0, Math.ceil(y0)), yb = Math.min(bh - 1, Math.floor(y0 + ht));
        const m = Math.round(256 * Math.min(1, 1.2 * light / (1 + 0.05 * dep * dep))), dith = Math.round(clamp((dep - 0.24) / 0.6, 0, 1) * 4);
        nDemon++;
        for (let x = xa; x <= xb; x++) {
          if (zb[x] <= dep) continue;
          const u = Math.min(cell[2] - 1, Math.floor((x - x0) / wd * cell[2])), tx = cell[0] + (inv ? cell[2] - 1 - u : u);
          for (let y = ya; y <= yb; y++) {
            const v = Math.min(cell[3] - 1, Math.floor((y - y0) / ht * cell[3])), c = dpx[(cell[1] + (inv ? cell[3] - 1 - v : v)) * dw + tx];
            if ((c >>> 24) < 128 || (dith < 4 && ((x + y * 2) & 3) >= dith)) continue;
            pix[y * bw + x] = (0xff000000 | (((c >> 16 & 255) * m >> 8) << 16) | (((c >> 8 & 255) * m >> 8) << 8) | ((c & 255) * m >> 8)) >>> 0;
          }
        }
        continue;
      }
      if (kd < FLIP && S.pks.length) {
        // a theme's pickup: its own picture's colours, a little bigger with its part of the music; Doom's on the floor
        const pk = S.pks[i % S.pks.length], cell = pkFrame(pk.items[O.pk[i] % pk.items.length], calm), fit = Math.min(1, 0.8 * pk.size / cell[2]);
        const grow = (1 + 0.12 * O.lvl[i]) * fit / pk.size * fl / dep, ht = cell[3] * grow, wd = cell[2] * grow, dpx = pk.pix, dw = pk.w;
        const x0 = bw / 2 + lat / dep * fl - wd / 2, y0 = pk.floor ? (inv ? half - 0.5 * fl / dep : half + 0.5 * fl / dep - ht) : half - ht / 2 - 0.07 * Math.sin(O.ph[i] * 0.6 + i) * fl / dep;
        const xa = Math.max(0, Math.ceil(x0)), xb = Math.min(bw - 1, Math.floor(x0 + wd)), ya = Math.max(0, Math.ceil(y0)), yb = Math.min(bh - 1, Math.floor(y0 + ht));
        const m = Math.round(256 * Math.min(1, 1.2 * light / (1 + 0.05 * dep * dep))), dith = Math.round(clamp((dep - 0.24) / 0.6, 0, 1) * 4);
        nPick++;
        for (let x = xa; x <= xb; x++) {
          if (zb[x] <= dep) continue;
          const u = Math.min(cell[2] - 1, Math.floor((x - x0) / wd * cell[2])), tx = cell[0] + (inv ? cell[2] - 1 - u : u);
          for (let y = ya; y <= yb; y++) {
            const v = Math.min(cell[3] - 1, Math.floor((y - y0) / ht * cell[3])), c = dpx[(cell[1] + (inv ? cell[3] - 1 - v : v)) * dw + tx];
            if ((c >>> 24) < 128 || (dith < 4 && ((x + y * 2) & 3) >= dith)) continue;
            pix[y * bw + x] = (0xff000000 | (((c >> 16 & 255) * m >> 8) << 16) | (((c >> 8 & 255) * m >> 8) << 8) | ((c & 255) * m >> 8)) >>> 0; pickPx++;
          }
        }
        continue;
      }
      const sz = SCALE[kd] * (1 + 0.28 * O.lvl[i]) * fl / dep, cs = kd === GOAL ? 1 : Math.cos(O.ph[i]), wd = Math.max(1, sz * Math.max(0.18, Math.abs(cs)));
      const cxs = bw / 2 + lat / dep * fl, cys = half - 0.07 * Math.sin(O.ph[i] * 0.6 + i) * fl / dep, x0 = cxs - wd / 2, y0 = cys - sz / 2;
      const xa = Math.max(0, Math.ceil(x0)), xb = Math.min(bw - 1, Math.floor(x0 + wd)), ya = Math.max(0, Math.ceil(y0)), yb = Math.min(bh - 1, Math.floor(y0 + sz));
      if (xa > xb || ya > yb) continue;
      const br = Math.min(1, 1.25 * light / (1 + 0.05 * dep * dep)) * (kd === GOAL ? 1 : 0.92), dith = Math.round(clamp((dep - 0.24) / 0.6, 0, 1) * 4), spr = SPR[kd];
      for (let s = 1; s < 5; s++) {
        const f = s === 1 ? 0.4 : s === 2 ? 0.72 : 1, wh = s === 4 ? 0.6 : 0;
        const r = (O.col[i * 3] + (255 - O.col[i * 3]) * wh) * f * br, g = (O.col[i * 3 + 1] + (255 - O.col[i * 3 + 1]) * wh) * f * br, b = (O.col[i * 3 + 2] + (255 - O.col[i * 3 + 2]) * wh) * f * br;
        sc[s] = (0xff000000 | (b & 255) << 16 | (g & 255) << 8 | (r & 255)) >>> 0;
      }
      for (let x = xa; x <= xb; x++) {
        if (zb[x] <= dep) continue;
        let tx = Math.min(SP - 1, Math.floor((x - x0) / wd * SP)); if ((cs < 0) !== inv) tx = SP - 1 - tx;
        for (let y = ya; y <= yb; y++) {
          const ty = Math.min(SP - 1, Math.floor((y - y0) / sz * SP)), k = spr[(inv ? SP - 1 - ty : ty) * SP + tx];
          if (!k || (dith < 4 && ((x + y * 2) & 3) >= dith)) continue;
          pix[y * bw + x] = sc[k];
        }
      }
    }
    S.stats.drawn = cnt; S.stats.demons = nDemon; S.stats.picks = nPick; S.stats.pickPx = pickPx;
    B.gx.putImageData(B.img, 0, 0);
  }
  // the map (Overhead Map): the walls, where it's been, the way out and the walker, in a corner
  function map(g, W, H, lift) {
    const n = S.n, want = Math.round(clamp(Math.min(W, H) * 0.27, 70, 300)), cell = Math.max(3, Math.floor((want - 3) / n)), px = cell * n + 3, key = S.mazes + ":" + px;
    if (MP.key !== key) {
      if (!MP.cv) { MP.cv = document.createElement("canvas"); MP.gx = MP.cv.getContext("2d"); }
      MP.cv.width = px; MP.cv.height = px; MP.px = px; MP.cell = cell; MP.key = key;
      const x = MP.gx;
      x.clearRect(0, 0, px, px);
      x.fillStyle = "rgba(0,0,0,0.55)"; x.fillRect(0, 0, px, px);
      x.fillStyle = "rgba(255,255,255,0.16)";
      for (let i = 0; i < n * n; i++) if (S.w.seen[i]) x.fillRect((i % n) * cell + 2, Math.floor(i / n) * cell + 2, cell - 1, cell - 1);
      x.fillStyle = "rgba(235,235,235,0.9)";
      for (let cy = 0; cy < n; cy++) for (let cx = 0; cx <= n; cx++) if (S.m.V[cy * (n + 1) + cx]) x.fillRect(cx * cell + 1, cy * cell + 1, 1, cell + 1);
      for (let cy = 0; cy <= n; cy++) for (let cx = 0; cx < n; cx++) if (S.m.H[cy * n + cx]) x.fillRect(cx * cell + 1, cy * cell + 1, cell + 1, 1);
    }
    const pad = Math.round(Math.min(W, H) * 0.03), ox = pad, oy = H - pad - px - lift;
    g.drawImage(MP.cv, ox, oy);
    g.fillStyle = "#ffe696";
    g.fillRect(ox + S.gx * cell + 1 + cell * 0.3, oy + S.gy * cell + 1 + cell * 0.3, Math.max(2, cell * 0.4), Math.max(2, cell * 0.4));
    const mx = ox + 1.5 + (S.cx + (S.tx - S.cx) * S.u + 0.5) * cell, my = oy + 1.5 + (S.cy + (S.ty - S.cy) * S.u + 0.5) * cell, r = Math.max(3, cell * 0.55);
    g.fillStyle = "#ff5a5a";
    g.beginPath();
    g.moveTo(mx + Math.cos(S.ang) * r, my + Math.sin(S.ang) * r);
    g.lineTo(mx + Math.cos(S.ang + 2.5) * r * 0.8, my + Math.sin(S.ang + 2.5) * r * 0.8);
    g.lineTo(mx + Math.cos(S.ang - 2.5) * r * 0.8, my + Math.sin(S.ang - 2.5) * r * 0.8);
    g.closePath(); g.fill();
  }

  function draw(g, f) {
    const W = f.W, H = f.H, C = VizCfg.c.maze, calm = still(), dt = Math.min(0.1, f.dt > 0 ? f.dt : 1 / 60), energy = clamp(+f.energy || 0, 0, 1);
    if (!(W > 0 && H > 0)) return;
    size(W, H, !!f.lite);
    // (not drawn for a while - another visualiser, Now Playing shut - comes back in from the dark)
    const now = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    if (now - S.shown > 1500 && S.m) { S.dip = 1; if (S.dipDir <= 0) S.dipDir = -1; }
    S.shown = now;
    S.t += dt;
    if (!S.m || (S.sizeWas !== sizeNow() && S.dipDir <= 0 && S.mode !== "out")) { if (!S.m) newMaze(); else { S.mode = "out"; S.dipDir = 1; } }
    if (KEYS.indexOf(C.walls) >= 0 && C.walls !== S.style) { S.style = C.walls; S.tintKey = ""; }
    tintCheck(false);
    const on = shapesOn(); S.doom = on.indexOf("doom") >= 0; if (S.doom) doomAsk();
    S.pks.length = 0; for (let k = 0; k < on.length; k++) { const pk = PKS[on[k]]; if (pk) { pkAsk(pk); if (pk.pix) S.pks.push(pk); } }
    // the status bar stays the right way up, so no flips under it: an upside-down maze turns back
    if (S.doom && DM.hudOk && Math.abs(Math.sin(S.rollTo / 2)) > 0.5) { S.rollFrom = S.roll; S.rollTo += PI; S.rollU = 0; }
    // the music: the loudness smoothed (the pace), a beat's swell of the light, each thing's own part of the spectrum
    S.es += (energy - S.es) * Math.min(1, dt / 1.5);
    // (a new swell starts from what's left of the last one, so the light never drops back first)
    if (f.beat && !calm && (S.t - S.beatAt) * 1000 >= VIZ_MAZE_BEAT_GAP) { S.left = S.swell; S.beatAt = S.t; }
    const age = (S.t - S.beatAt) * 1000;
    S.swell = calm ? 0 : Math.max(vizMazeGlow(age), S.left * Math.exp(-age / 420));
    S.glow = S.swell * clamp(+C.pulse, 0, 1);
    const light = 0.8 + VIZ_MAZE_PULSE * S.glow, pace = clamp(+C.speed || 1, 0.25, 3) * (calm ? 0.6 : 1) * (0.9 + 0.45 * S.es);
    for (let i = 0; i < O.n; i++) {
      if (!O.on[i]) continue;
      const want = calm ? 0 : O.kind[i] === GOAL ? band(f.lv, 0, 6) : band(f.lv, O.band[i], O.band[i] + 4);
      O.lvl[i] += (clamp(want * 1.6, 0, 1) - O.lvl[i]) * Math.min(1, dt * 7);
      O.ph[i] += dt * (calm ? 0.8 : 1.2 + 2.6 * S.es);
    }
    S.age += dt;
    if (S.age > VIZ_MAZE_MAX && S.dipDir <= 0 && S.mode !== "out") { S.mode = "out"; S.dipDir = 1; }
    // the dip to dark between mazes
    if (S.dipDir > 0) { S.dip = Math.min(1, S.dip + dt / 0.8); if (S.dip >= 1) { newMaze(); S.dipDir = -1; } }
    else if (S.dip > 0) S.dip = Math.max(0, S.dip - dt / 0.9);
    move(dt, pace);
    render(light, f.lv, calm);
    // drawn up sharp; turned over, big enough to cover the corners as it goes round
    const smooth = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = false;
    const a = S.roll % (2 * PI);
    if (a === 0) g.drawImage(B.cv, 0, 0, W, H);
    else {
      const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), k = Math.max((W * c + H * s) / W, (W * s + H * c) / H);
      g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
      g.save(); g.translate(W / 2, H / 2); g.rotate(a); g.scale(k, k); g.drawImage(B.cv, -W / 2, -H / 2, W, H); g.restore();
    }
    g.imageSmoothingEnabled = smooth;
    // Doom's status bar and pistol over it (the bar its own shape, in the middle, its ends drawn out to the sides on a
    // wide screen; the pistol bobbing a little with the walk, not with Reduce Motion), there through the dip to dark
    const hud = S.doom && DM.hudOk, bar = hud ? Math.round(Math.min(W / 10, H * 0.16)) : 0;
    if (C.map) map(g, W, H, bar);
    if (S.dip > 0) { g.fillStyle = "rgba(0,0,0," + S.dip.toFixed(3) + ")"; g.fillRect(0, 0, W, H); }
    if (hud) {
      const k = bar / HUD_BAR[3], bwid = bar * 10, x0 = Math.round((W - bwid) / 2), gw = HUD_GUN[2] * k, gh = HUD_GUN[3] * k;
      if (!calm && S.mode === "walk") S.bob += dt * pace * 1.25 * PI;
      const sway = calm ? 0 : Math.sin(S.bob) * 3 * k, dip = calm ? 0 : Math.abs(Math.cos(S.bob)) * 2.5 * k;
      g.imageSmoothingEnabled = false;
      g.drawImage(DM.hud, HUD_GUN[0], HUD_GUN[1], HUD_GUN[2], HUD_GUN[3], Math.round(W / 2 - gw / 2 + sway), Math.round(H - bar - gh + dip + k), Math.round(gw), Math.round(gh));
      if (x0 > 0) { g.drawImage(DM.hud, 0, 0, 2, HUD_BAR[3], 0, H - bar, x0, bar); g.drawImage(DM.hud, HUD_BAR[2] - 2, 0, 2, HUD_BAR[3], x0 + bwid, H - bar, W - x0 - bwid, bar); }
      g.drawImage(DM.hud, 0, 0, HUD_BAR[2], HUD_BAR[3], x0, H - bar, bwid, bar);
      // (the face looks one way, then the other, the user's 2026-12-05: its panel drawn again mirrored, every other turn)
      S.stats.face = Math.floor(S.t / HUD_LOOK) & 1;
      if (S.stats.face) { g.save(); g.translate(x0 + (2 * HUD_FACE[0] + HUD_FACE[1]) * k, 0); g.scale(-1, 1); g.drawImage(DM.hud, HUD_FACE[0], 0, HUD_FACE[1], HUD_BAR[3], HUD_FACE[0] * k, H - bar, HUD_FACE[1] * k, bar); g.restore(); }
      g.imageSmoothingEnabled = smooth;
    }
    const st = S.stats;
    st.n = S.n; st.style = S.style; st.mode = S.mode; st.cx = S.cx; st.cy = S.cy; st.x = S.cx + (S.tx - S.cx) * S.u + 0.5; st.y = S.cy + (S.ty - S.cy) * S.u + 0.5; st.ang = S.ang; st.roll = S.roll;
    st.mazes = S.mazes; st.bw = B.bw; st.bh = B.bh; st.glow = S.glow; st.light = light; st.objs = O.n; st.dip = S.dip; st.pace = pace; st.doom = S.doom; st.hud = !!hud; st.tint = S.tintKey;
  }
  // the next-shape buttons and the TV remote's up and down: a new maze now
  function step() { if (S.m && S.dipDir <= 0) { S.mode = "out"; S.dipDir = 1; } }
  return { draw: draw, next: step, prev: step, stats: () => S.stats, _maze: () => S.m, _goal: () => [S.gx, S.gy], _things: () => O, _pix: () => B.pix, _seen: () => (S.w ? S.w.seen : null), _tables: () => [WT, FT, CT] };
})();
