"use strict";
// Neon Slice (2026-12-26, the user asked for one after the VR rhythm-slicing games): our own take on them.
// A dark neon stage running away from the viewer; glowing cubes fly in on the beat, one light blade on each side (one
// warm, one cool) cuts each cube of its colour as it comes in, the halves tumble away with sparks, and the lights,
// lasers and the floor's glow move with the music. Everything here is drawn in code and is our own: no game's name,
// logo, note markings, art, music or stage (the cubes carry a plain glowing diamond, nothing more).
// In time with the music: the beats are followed as a steady tick (the time between beats learned, a missed beat
// carried by the tick), and a cube set off on a tick arrives on a later tick, so the cuts land on the beat while the
// tempo holds.
// Gently, for the eyes (as the other scenes): the lights swell a little on the beats (vizSliceGlow: eased in and out,
// at most VIZ_SLICE_PULSE of the way brighter, never closer than VIZ_SLICE_BEAT_GAP, none with Reduce Motion); the
// lasers sweep slowly; a cut's spark is small and fades in a quarter of a second; nothing flashes the whole screen.
// Easy going on phones and TVs: a few dozen filled shapes a frame, no shadows or filters, glows from little pictures made
// once; with lite (vizqual.js: a weak device, a TV) fewer frames, lasers and sparks and no blade trails. 2D canvas only,
// so it runs wherever Bars does; written for the TVs' Chrome 63 (no ?. or ??, no catch without its (e)).
// vizscene.js hands it its frames. Settings: VizCfg.c.slice (vizset.js).

const VIZ_SLICE_PULSE = 0.22;                        // (the most a beat brightens the lights)
const VIZ_SLICE_BEAT_GAP = 400;                      // (ms between two swells, at least)
// the stages (Settings › Neon Slice › Stage, and the visualiser menu); "turns": the next one with the next-shape button
// and every few minutes
const VIZ_SLICE_STAGES = [["tunnel", "Light Tunnel"], ["pillars", "Pillar Hall"], ["arena", "Open Arena"]];
// the blades' colours: [value, label, warm, cool]; "theme:" in front: a theme's colours while one is on
const VIZ_SLICE_COLOURS = [["ember", "Ember And Ice", [255, 74, 38], [38, 168, 255]], ["rose", "Rose And Mint", [255, 70, 150], [50, 240, 175]],
  ["gold", "Gold And Violet", [255, 186, 36], [150, 86, 255]], ["lime", "Lime And Magenta", [150, 255, 60], [255, 56, 220]]];
const VIZ_SLICE_BUSY = [["calm", "Calm"], ["some", "Normal"], ["busy", "Busy"]];
// How much the lights swell `age` ms after a beat (0..1): up over 250 ms, easing away over a second or so.
function vizSliceGlow(age) {
  if (!(age >= 0) || age > 2500) return 0;
  if (age < 250) { const u = age / 250; return u * u * (3 - 2 * u); }
  return Math.exp(-(age - 250) / 450);
}

const VizSlice = (() => {
  const TAU = Math.PI * 2, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const still = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
  const band = (lv, a, b) => { if (!lv) return 0; let s = 0, c = 0; for (let i = a; i < b && i < lv.length; i++) { s += lv[i] || 0; c++; } return c ? s / c : 0; };
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const rgba = (c, a) => "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + clamp(a, 0, 1).toFixed(3) + ")";
  const mixc = (a, b, u) => [Math.round(a[0] + (b[0] - a[0]) * u), Math.round(a[1] + (b[1] - a[1]) * u), Math.round(a[2] + (b[2] - a[2]) * u)];
  const STAGES = VIZ_SLICE_STAGES.map((s) => s[0]);

  // ---- the world: x right, y up, z away from the viewer (the eye at 0,0,0)
  const FLOOR = -1.4, ZHIT = 2.9, ZFOG = 64, HALF = 0.19;           // (ZHIT: where the cubes are cut; HALF: half a cube)
  const LANES_X = [-0.78, -0.26, 0.26, 0.78], LANES_Y = [-0.78, -0.3, 0.18];
  const HILT = [[-0.5, -0.95, 0.85], [0.5, -0.95, 0.85]], BLADE = 2.6;
  const S = { t: 0, W: 0, H: 0, F: 1, tall: 1, cx: 0, cy: 0, es: 0, bass: 0, beatAt: -99, swell: 0, left: 0, glow: 0, dip: 0, dipDir: -1, shown: 0,
    stage: "tunnel", bag: [], stageAt: 0, scroll: 0, period: 0.5, lastBeat: -99, nextTick: 0, ticks: 0, lastSide: 0, sideAt: [-9, -9],
    hue: 0, hueTo: 0, beats: 0, cuts: 0, spawned: 0, stats: {} };
  const CUBES = [], HALVES = [], SPARKS = [];
  const BL = [0, 1].map((side) => ({ side, dir: rest(side), hilt: HILT[side].slice(), base: null, keys: [], last: side ? 0 : Math.PI, trail: [], busyTo: -9, fidgetAt: 0, cutAt: null,
    ph: [0, 1, 2, 3, 4].map(() => Math.random() * TAU) }));
  let SPR = null;                                    // (the glows: little pictures made once)

  function rest(side) { const d = [side ? 0.42 : -0.42, 0.32, 1], l = Math.hypot(d[0], d[1], d[2]); return [d[0] / l, d[1] / l, d[2] / l]; }
  function norm(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }

  // the glow pictures: a soft round one (white, tinted by drawing it with "lighter" over a colour), and the floor's
  function sprites() {
    SPR = {};
    const c = canvas(64, 64), x = c.getContext("2d"), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,255,255,0.45)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    SPR.dot = c;
    SPR.tint = {};
  }
  // a glow in one colour, kept (a few colours at most: the pair, and a theme's)
  function glowOf(col) {
    col = col.map((x) => Math.min(255, Math.round(x / 16) * 16));   // (near colours share one: a theme's fading in makes no new picture each frame)
    const key = col.join();
    let c = SPR.tint[key];
    if (!c) {
      const keys = Object.keys(SPR.tint); if (keys.length > 12) delete SPR.tint[keys[0]];
      c = canvas(64, 64); const x = c.getContext("2d"), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, rgba(mixc(col, [255, 255, 255], 0.5), 1)); gr.addColorStop(0.3, rgba(col, 0.5)); gr.addColorStop(1, rgba(col, 0));
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
      SPR.tint[key] = c;
    }
    return c;
  }
  // the back of the stage: dark, a little lighter towards the far end (made small once for a size, drawn up)
  let BACK = null;
  function backdrop(W, H) {
    const w = 160, h = Math.max(48, Math.round(160 * H / W));
    if (BACK && BACK.width === w && BACK.height === h) return;
    BACK = canvas(w, h);
    const x = BACK.getContext("2d"), gr = x.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, "#05030d"); gr.addColorStop(0.46, "#0d0820"); gr.addColorStop(0.5, "#120a26"); gr.addColorStop(1, "#030208");
    x.fillStyle = gr; x.fillRect(0, 0, w, h);
  }

  // the pair's two glows, one fading into the other by u (0 warm .. 1 cool), at the alpha already set
  function glow2(g, cols, u, x, y, w, h) {
    const a = g.globalAlpha;
    if (u < 0.99) { g.globalAlpha = a * (1 - u); g.drawImage(glowOf(cols[0]), x, y, w, h); }
    if (u > 0.01) { g.globalAlpha = a * u; g.drawImage(glowOf(cols[1]), x, y, w, h); }
    g.globalAlpha = a;
  }
  // ---- the colours: the pair (warm, cool) now
  function pair() {
    const v = String((VizCfg.c.slice && VizCfg.c.slice.colours) || "theme:ember");
    const own = VIZ_SLICE_COLOURS.find((p) => p[0] === v.replace(/^theme:/, "")) || VIZ_SLICE_COLOURS[0];
    if (v.slice(0, 6) === "theme:" && typeof VizTheme !== "undefined" && VizTheme.palNow && typeof VizPal !== "undefined" && (typeof vizThemed === "undefined" || vizThemed("slice"))) {
      // (a theme's colours, made bright enough to glow: the warmer end for the left blade, the other for the right)
      const lift = (c) => { const m = Math.max(c[0], c[1], c[2], 1), k = 255 / m; return c.map((x) => Math.round(Math.min(255, x * k))); };
      const a = lift(VizPal.at(v, 0.15, false)), b = lift(VizPal.at(v, 0.85, false));
      return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 90 ? [a, own[3]] : [a, b];
    }
    return [own[2], own[3]];
  }

  // ---- the beat as a steady tick
  function beatIn(now) {
    const gap = now - S.lastBeat;
    if (gap > 0.28 && gap < 2.4) {
      // (a beat every other tick, or two in a tick: still the same tempo)
      // (a gap of two or three beats, one or two not heard, is that many beats at the tempo it has)
      let g = gap; const m = Math.round(gap / S.period);
      if (m >= 2 && Math.abs(gap / m - S.period) < S.period * 0.15) g = gap / m;
      else { while (g > S.period * 1.6 && g > 0.56) g /= 2; while (g < S.period * 0.62 && g < 1.2) g *= 2; }
      if (g > 0.3 && g < 1.2) S.period += (g - S.period) * 0.25;
    }
    S.lastBeat = now;
    // (the tick follows the beat: the next one a period on, unless one is due very soon anyway)
    if (S.nextTick - now > S.period * 0.35) S.nextTick = now + S.period;
  }
  // a tick: a cube (or a pair) set off to arrive on a later beat. Normal: one on every beat while the music is on;
  // Calm: every other beat; Busy: every beat, pairs more often, and an extra one on the half beat when it's loud
  function tick(now, busy, music, calm) {
    S.ticks++;
    const C = VizCfg.c.slice, live = now - S.lastBeat < S.period * 4, r = Math.random;
    if (S.es < 0.04 && !live) return;                // (quiet: no cubes)
    if (busy === "calm" && S.ticks % 2) return;
    if (!live && r() > 0.6) return;                  // (beats not heard for a while: fewer, the tick going on)
    const v = 13 * clamp(+C.speed || 1, 0.4, 2.5) * (calm ? 0.6 : 1), travel = 3.1 * 13 / v;
    const k = Math.max(1, Math.ceil(travel / S.period)), arrive = now + k * S.period, loud = Math.min(1, S.es * 1.5);
    const both = r() < (busy === "busy" ? 0.55 : busy === "calm" ? 0.12 : 0.35) * (0.5 + 0.5 * loud);
    spawn(arrive, v, both ? [0, 1] : [r() < 0.7 ? 1 - S.lastSide : S.lastSide]);
    if (busy === "busy" && loud > 0.5 && r() < 0.5) spawn(arrive + S.period / 2, v, [1 - S.lastSide]);
  }
  function spawn(arrive, v, sides) {
    const used = [], both = sides.length > 1;
    for (let i = 0; i < sides.length; i++) {
      let side = sides[i];
      if (arrive - S.sideAt[side] < 0.3) { if (both) continue; side = 1 - side; if (arrive - S.sideAt[side] < 0.3) continue; }
      if (CUBES.length >= (S.lite ? 20 : 36)) break;
      // (warm cubes mostly in the left lanes, cool in the right; a pair never in the same place)
      let lx, ly, n = 0;
      do { lx = Math.random() < 0.7 ? (side ? 2 + Math.floor(Math.random() * 2) : Math.floor(Math.random() * 2)) : Math.floor(Math.random() * 4); ly = Math.random() < 0.55 ? 1 : Math.floor(Math.random() * 3); n++; }
      while (n < 6 && used.indexOf(lx * 3 + ly) >= 0);
      used.push(lx * 3 + ly);
      // the cut: across from where this blade's last one ended (down then up, left then right), a little different each time
      const bl = BL[side], a = bl.last + Math.PI + (Math.random() - 0.5) * 1.1;
      bl.last = a;
      CUBES.push({ x: LANES_X[lx], y: LANES_Y[ly], arrive, v, side, a, planned: false, spin: (Math.random() - 0.5) * 0.3 });
      S.sideAt[side] = arrive; S.lastSide = side; S.spawned++;
    }
  }

  // ---- 3D: a cube's faces, a solid cut in two, drawing a solid
  const CUBE_FACES = (() => {
    const v = (x, y, z) => [x * HALF, y * HALF, z * HALF];
    return [
      { n: [0, 0, -1], p: [v(-1, -1, -1), v(1, -1, -1), v(1, 1, -1), v(-1, 1, -1)] },
      { n: [0, 0, 1], p: [v(1, -1, 1), v(-1, -1, 1), v(-1, 1, 1), v(1, 1, 1)] },
      { n: [-1, 0, 0], p: [v(-1, -1, 1), v(-1, -1, -1), v(-1, 1, -1), v(-1, 1, 1)] },
      { n: [1, 0, 0], p: [v(1, -1, -1), v(1, -1, 1), v(1, 1, 1), v(1, 1, -1)] },
      { n: [0, 1, 0], p: [v(-1, 1, -1), v(1, 1, -1), v(1, 1, 1), v(-1, 1, 1)] },
      { n: [0, -1, 0], p: [v(-1, -1, 1), v(1, -1, 1), v(1, -1, -1), v(-1, -1, -1)] }];
  })();
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // half of the cube on the side n points to (keep: +1) or away (-1), with its cut face (the cap, glowing)
  function halfOf(n, keep) {
    const faces = [], cut = [];
    for (let f = 0; f < CUBE_FACES.length; f++) {
      const P = CUBE_FACES[f].p, out = [];
      for (let i = 0; i < P.length; i++) {
        const a = P[i], b = P[(i + 1) % P.length], da = dot(a, n) * keep, db = dot(b, n) * keep;
        if (da >= 0) out.push(a);
        if ((da >= 0) !== (db >= 0)) { const u = da / (da - db), q = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]; out.push(q); cut.push(q); }
      }
      if (out.length >= 3) faces.push({ n: CUBE_FACES[f].n, p: out, cap: false });
    }
    if (cut.length >= 3) {
      // (the cut face's corners in order round its middle, in the cut's own plane)
      const m = [0, 0, 0]; for (let i = 0; i < cut.length; i++) { m[0] += cut[i][0] / cut.length; m[1] += cut[i][1] / cut.length; m[2] += cut[i][2] / cut.length; }
      const e1 = norm(Math.abs(n[2]) < 0.9 ? [-n[1], n[0], 0] : [1, 0, 0]), e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
      const pts = cut.map((q) => ({ q, a: Math.atan2(dot([q[0] - m[0], q[1] - m[1], q[2] - m[2]], e2), dot([q[0] - m[0], q[1] - m[1], q[2] - m[2]], e1)) }));
      pts.sort((p1, p2) => p1.a - p2.a);
      const ring = []; for (let i = 0; i < pts.length; i++) { const q = pts[i].q, l = ring[ring.length - 1]; if (!l || Math.abs(l[0] - q[0]) + Math.abs(l[1] - q[1]) + Math.abs(l[2] - q[2]) > 1e-6) ring.push(q); }
      if (ring.length >= 3) faces.push({ n: [-n[0] * keep, -n[1] * keep, -n[2] * keep], p: ring, cap: true });
    }
    return faces;
  }
  // a rotation (3 by 3, rows) turned on by `ang` round `ax`
  function turn(R, ax, ang) {
    const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c, x = ax[0], y = ax[1], z = ax[2];
    const Q = [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
    const o = new Array(9);
    for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) o[r * 3 + k] = Q[r * 3] * R[k] + Q[r * 3 + 1] * R[3 + k] + Q[r * 3 + 2] * R[6 + k];
    return o;
  }
  const rot = (R, p) => [R[0] * p[0] + R[1] * p[1] + R[2] * p[2], R[3] * p[0] + R[4] * p[1] + R[5] * p[2], R[6] * p[0] + R[7] * p[1] + R[8] * p[2]];
  const PX = [0, 0];
  function proj(x, y, z) { PX[0] = S.cx + x * S.F / z; PX[1] = S.cy - y * S.F / z; return PX; }
  // a solid (faces in its own space) at pos, turned by R: the faces toward the viewer, dark glass with bright edges, the
  // cut face glowing; `a`: how much it shows (the fog, fading out)
  function solid(g, faces, pos, R, col, a, mark) {
    if (a <= 0.01) return;
    for (let f = 0; f < faces.length; f++) {
      const F = faces[f], nn = R ? rot(R, F.n) : F.n, P = F.p;
      const w0 = R ? rot(R, P[0]) : P[0];
      if (dot(nn, [pos[0] + w0[0], pos[1] + w0[1], pos[2] + w0[2]]) >= 0) continue;     // (facing away)
      let near = false;
      g.beginPath();
      for (let i = 0; i < P.length; i++) {
        const w = R ? rot(R, P[i]) : P[i], z = pos[2] + w[2];
        if (z < 0.3) { near = true; break; }
        const p = proj(pos[0] + w[0], pos[1] + w[1], z);
        if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]);
      }
      if (near) continue;
      g.closePath();
      // (lit from above and the front: the top and front a little lighter than the sides and bottom)
      const lit = F.cap ? 1 : 0.1 + 0.14 * Math.max(0, -nn[2]) + 0.1 * Math.max(0, nn[1]);
      g.fillStyle = F.cap ? rgba(mixc(col, [255, 255, 255], 0.55), 0.92 * a) : rgba(mixc([10, 8, 20], col, lit), 0.95 * a);
      g.fill();
      g.strokeStyle = rgba(mixc(col, [255, 255, 255], 0.25), 0.9 * a);
      g.stroke();
      // the front face's mark: a plain glowing diamond (our own; no arrows)
      if (mark && F.n[2] === -1 && !F.cap) {
        const c = proj(pos[0], pos[1], pos[2] - HALF), r = HALF * 0.42 * S.F / (pos[2] - HALF);
        g.beginPath(); g.moveTo(c[0], c[1] - r); g.lineTo(c[0] + r, c[1]); g.lineTo(c[0], c[1] + r); g.lineTo(c[0] - r, c[1]); g.closePath();
        g.fillStyle = rgba(mixc(col, [255, 255, 255], 0.6), 0.95 * a); g.fill();
      }
    }
  }

  // ---- the blades, held as a person would: the hand (hilt) reaches toward each cube as the wrist swings the blade
  // through it, with a wind-up, a follow-through past the cube and a loose way back; between cuts the arms never quite
  // keep still (a wobble of a few sines, the hands dipping a little on the beat) and now and then shift to a new ready
  // pose. The wobble all but stops at the moment of a cut, so the blade still goes through the cube. None of the wobble or
  // the shifting with Reduce Motion.
  const lerp3 = (a, b, e) => [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e];
  const add3 = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const towards = (from, to) => norm([to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
  // a ready pose: the hand near its usual place, the blade up and out, a little different each time (aimed partway at
  // `at`, the next cube of its colour, when one is coming)
  function ready(side, at) {
    const r = Math.random, H0 = HILT[side];
    const h = [H0[0] + (r() - 0.5) * 0.18, H0[1] + (r() - 0.5) * 0.14 + 0.03, H0[2] + (r() - 0.3) * 0.12];
    let d = rest(side);
    d = norm([d[0] + (r() - 0.5) * 0.45, d[1] + (r() - 0.4) * 0.5, d[2]]);
    if (at) d = norm(lerp3(d, towards(h, at), 0.4 + r() * 0.3));
    return { d, h };
  }
  function nextFor(side, after) {
    let best = null;
    for (let i = 0; i < CUBES.length; i++) { const c = CUBES[i]; if (c.side === side && c.arrive > after && (!best || c.arrive < best.arrive)) best = c; }
    return best;
  }
  // the blade's way of going for a cube: wind-up, the cut (through the cube at its arrival), follow-through, back to ready
  function plan(bl, cube, now) {
    const r = Math.random, here = pose(bl, now), H0 = HILT[bl.side];
    cube.a += (r() - 0.5) * 0.45;                    // (never quite the same angle twice; the cut follows the blade)
    const C = [cube.x, cube.y, ZHIT], u = [Math.cos(cube.a), Math.sin(cube.a), 0], s = 0.55 + r() * 0.4, half = 0.05 + r() * 0.05;
    // (the hand reaches out toward the cube, further for a far one, pulled back along the cut before it and carried on after)
    const hc = [H0[0] + (cube.x - H0[0]) * (0.25 + r() * 0.2), H0[1] + (cube.y - H0[1]) * (0.2 + r() * 0.15) + 0.08, H0[2] + 0.1 + r() * 0.1];
    const hw = add3(hc, u, -(0.1 + r() * 0.1)), he = add3(hc, u, 0.12 + r() * 0.12);
    const d0 = towards(hw, add3(C, u, -s)), d1 = towards(he, add3(C, u, s));
    const over = towards(add3(he, u, 0.08), [C[0] + u[0] * s * (1.7 + r() * 0.6), C[1] + u[1] * s * (1.7 + r() * 0.6) - 0.15, C[2] - 0.3]);
    const t0 = cube.arrive - half, lead = Math.max(now + 0.04, t0 - 0.05 - r() * 0.12);
    const nx = nextFor(bl.side, cube.arrive + 0.05), back = ready(bl.side, nx ? [nx.x, nx.y, ZHIT] : null);
    bl.keys = [{ t: now, d: here.d, h: here.h }, { t: lead, d: lerp3(here.d, d0, 0.85), h: lerp3(here.h, hw, 0.8) }, { t: t0, d: d0, h: hw, cut: 1 },
      { t: cube.arrive + half, d: d1, h: he }, { t: cube.arrive + half + 0.1 + r() * 0.08, d: over, h: add3(he, u, 0.06) },
      { t: cube.arrive + 0.45 + r() * 0.3, d: back.d, h: back.h }];
    bl.cutAt = [t0 - 0.04, cube.arrive + half];
    bl.busyTo = cube.arrive + half;
    cube.planned = true;
  }
  // between cuts: now and then a shift to another ready pose
  function fidget(bl, now) {
    const K = bl.keys;
    if ((K.length && now < K[K.length - 1].t) || now < bl.fidgetAt) return;
    const r = Math.random, nx = nextFor(bl.side, now), here = pose(bl, now), to = ready(bl.side, nx ? [nx.x, nx.y, ZHIT] : null);
    bl.keys = [{ t: now, d: here.d, h: here.h }, { t: now + 0.25 + r() * 0.35, d: to.d, h: to.h }];
    bl.fidgetAt = now + 0.4 + r() * 1.3;
  }
  // where the blade is going at `now` by its plan (hand and direction), before the wobble
  function pose(bl, now) {
    const K = bl.keys;
    if (!K.length) return { d: bl.base ? bl.base.d : rest(bl.side), h: bl.base ? bl.base.h : HILT[bl.side] };
    if (now >= K[K.length - 1].t) return { d: K[K.length - 1].d, h: K[K.length - 1].h };
    if (now <= K[0].t) return { d: K[0].d, h: K[0].h };
    for (let i = 1; i < K.length; i++) if (now < K[i].t) {
      const a = K[i - 1], b = K[i], u = (now - a.t) / Math.max(1e-3, b.t - a.t);
      // (the cut itself quick and even; the rest eased)
      const e = a.cut ? u : u * u * (3 - 2 * u);
      return { d: norm(lerp3(a.d, b.d, e)), h: lerp3(a.h, b.h, e) };
    }
    return { d: K[K.length - 1].d, h: K[K.length - 1].h };
  }
  const wob = (t, p) => Math.sin(t * 1.7 + p) * 0.55 + Math.sin(t * 3.9 + p * 1.3) * 0.3 + Math.sin(t * 7.3 + p * 2.1) * 0.15;
  function move(bl, now, calm) {
    if (!calm) fidget(bl, now);
    const P = pose(bl, now); bl.base = P;
    // (the wobble: more when it's louder, hardly any through a cut)
    const inCut = bl.cutAt && now > bl.cutAt[0] && now < bl.cutAt[1];
    const A = calm ? 0 : (0.035 + 0.045 * Math.min(1, S.es * 1.5)) * (inCut ? 0.12 : 1), ph = bl.ph;
    const t = now * (0.9 + 0.25 * bl.side);
    bl.dir = norm([P.d[0] + wob(t, ph[0]) * A * 1.4, P.d[1] + wob(t, ph[1]) * A * 1.4, P.d[2]]);
    const dipb = calm ? 0 : S.swell * 0.025;
    bl.hilt = [P.h[0] + wob(t, ph[2]) * A * 0.9, P.h[1] + wob(t, ph[3]) * A * 0.7 - dipb, P.h[2] + wob(t, ph[4]) * A * 0.5];
  }
  // a quad strip piece in perspective, from p to q, `w` wide at 1 away
  function beam(g, p, q, w) {
    const a = proj(p[0], p[1], p[2]), ax = a[0], ay = a[1], b = proj(q[0], q[1], q[2]), bx = b[0], by = b[1];
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    const wa = w * S.F / p[2], wb = w * S.F / q[2];
    g.beginPath(); g.moveTo(ax + nx * wa, ay + ny * wa); g.lineTo(bx + nx * wb, by + ny * wb); g.lineTo(bx - nx * wb, by - ny * wb); g.lineTo(ax - nx * wa, ay - ny * wa); g.closePath(); g.fill();
  }
  function drawBlade(g, bl, col, lite, light) {
    const H = bl.hilt, d = bl.dir, T = [H[0] + d[0] * BLADE, H[1] + d[1] * BLADE, H[2] + d[2] * BLADE];
    // the trail of the last tenth of a second or so
    if (!lite && bl.trail.length > 1) {
      for (let i = 1; i < bl.trail.length; i++) {
        const p = bl.trail[i - 1], q = bl.trail[i], age = S.t - q.t;
        if (age > 0.16) continue;
        const a = proj(p.m[0], p.m[1], p.m[2]), ax = a[0], ay = a[1], b = proj(p.e[0], p.e[1], p.e[2]), bx = b[0], by = b[1];
        const c2 = proj(q.e[0], q.e[1], q.e[2]), cx = c2[0], cy = c2[1], d2 = proj(q.m[0], q.m[1], q.m[2]);
        g.fillStyle = rgba(col, 0.15 * (1 - age / 0.16));
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(cx, cy); g.lineTo(d2[0], d2[1]); g.closePath(); g.fill();
      }
    }
    // the handle: dark, with a light ring
    const B = [H[0] - d[0] * 0.3, H[1] - d[1] * 0.3, H[2] - d[2] * 0.3];
    g.fillStyle = "#1c1c26"; beam(g, B, H, 0.032);
    g.fillStyle = rgba(col, 0.9); beam(g, [H[0] - d[0] * 0.04, H[1] - d[1] * 0.04, H[2] - d[2] * 0.04], H, 0.036);
    // the blade: a wide soft glow, a narrower one, and a white-hot core
    g.globalCompositeOperation = "lighter";
    g.fillStyle = rgba(col, 0.16 * light); beam(g, H, T, 0.04);
    g.fillStyle = rgba(col, 0.5 * light); beam(g, H, T, 0.015);
    g.globalCompositeOperation = "source-over";
    g.fillStyle = rgba(mixc(col, [255, 255, 255], 0.8), 1); beam(g, H, T, 0.006);
  }

  // ---- a cube cut
  function slice(cube, cols, calm) {
    const n = [-Math.sin(cube.a), Math.cos(cube.a), 0], u = [Math.cos(cube.a), Math.sin(cube.a), 0], pos = [cube.x, cube.y, ZHIT];
    for (let k = -1; k <= 1; k += 2) {
      const push = (calm ? 0.35 : 0.55 + Math.random() * 0.35) * k;
      HALVES.push({ faces: halfOf(n, k), pos: pos.slice(), R: [1, 0, 0, 0, 1, 0, 0, 0, 1], side: cube.side,
        vel: [n[0] * push + u[0] * 0.6, n[1] * push + u[1] * 0.6 + 0.4, -cube.v * 0.05],
        ax: norm([u[0] * k + (Math.random() - 0.5) * 0.4, u[1] * k + (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.6]), spin: (calm ? 1.2 : 2.5 + Math.random() * 2.5), life: 0, end: 1.1 });
    }
    if (!calm) {
      const sparks = S.lite ? 6 : 14;
      for (let i = 0; i < sparks && SPARKS.length < (S.lite ? 40 : 110); i++) {
        const a = Math.random() * TAU, sp = 1 + Math.random() * 2.4;
        SPARKS.push({ p: pos.slice(), v: [u[0] * 1.6 + Math.cos(a) * sp, u[1] * 1.6 + Math.sin(a) * sp + 0.8, -cube.v * 0.1 - Math.random()], side: cube.side, life: 0, end: 0.35 + Math.random() * 0.35 });
      }
    }
    S.flash = { p: pos, side: cube.side, t: S.t };
    S.cuts++;
  }

  // ---- the stage
  function stageNow() {
    const want = (VizCfg.c.slice && VizCfg.c.slice.stage) || "turns";
    return STAGES.indexOf(want) >= 0 ? want : "turns";
  }
  function nextStage() {
    if (!S.bag.length) { S.bag = STAGES.filter((s) => s !== S.stage); for (let i = S.bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = S.bag[i]; S.bag[i] = S.bag[j]; S.bag[j] = x; } }
    return S.bag.pop();
  }
  // a line in perspective from (x1,y1,z1) to (x2,y2,z2), added to the path being made
  function seg(g, x1, y1, z1, x2, y2, z2) {
    if (z1 < 0.3 && z2 < 0.3) return;
    if (z1 < 0.3) { const u = (0.3 - z1) / (z2 - z1); x1 += (x2 - x1) * u; y1 += (y2 - y1) * u; z1 = 0.3; }
    if (z2 < 0.3) { const u = (0.3 - z2) / (z1 - z2); x2 += (x1 - x2) * u; y2 += (y1 - y2) * u; z2 = 0.3; }
    let p = proj(x1, y1, z1); g.moveTo(p[0], p[1]); p = proj(x2, y2, z2); g.lineTo(p[0], p[1]);
  }
  const fogAt = (z) => clamp((ZFOG - z) / 22, 0, 1) * clamp((z - 0.6) / 1.5, 0, 1);
  function stage(g, W, H, cols, light, lite, calm) {
    const st = S.stage, F = S.F, lw = Math.max(1, F / 600);
    // the lights' colour: warm and cool taking turns slowly (S.hue: 0 warm .. 1 cool, eased)
    const main = mixc(cols[0], cols[1], S.hue), other = mixc(cols[1], cols[0], S.hue);
    // the glow at the far end
    const vx = S.cx, vy = S.cy, R = Math.max(W, H) * 0.55;
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = clamp(0.2 * light * (0.7 + 0.5 * S.es), 0, 0.45);
    glow2(g, cols, S.hue, vx - R * 0.8, vy - R * 0.4, R * 1.6, R * 0.8);
    g.globalAlpha = 1;
    // the floor: one tidy track the cubes come down (a dark runway, its edges in the blades' colours, faint lane lines and
    // bars coming toward the viewer, all fading in from far off and out before they reach the viewer); nothing loose
    // beside it
    const TW = 1.3, Z0 = 1.6, Z1 = ZFOG * 0.6, gap = lite ? 4 : 2, off = S.scroll % gap;
    g.globalCompositeOperation = "source-over";
    g.fillStyle = "rgba(14,10,30,0.7)";
    { g.beginPath(); let p = proj(-TW, FLOOR, Z0); g.moveTo(p[0], p[1]); p = proj(TW, FLOOR, Z0); g.lineTo(p[0], p[1]); p = proj(TW, FLOOR, Z1); g.lineTo(p[0], p[1]); p = proj(-TW, FLOOR, Z1); g.lineTo(p[0], p[1]); g.closePath(); g.fill(); }
    g.globalCompositeOperation = "lighter";
    g.lineWidth = lw;
    g.beginPath(); for (let x = -1; x <= 1; x++) seg(g, x * TW / 1.5, FLOOR, Z0 + 1, x * TW / 1.5, FLOOR, Z1);
    g.strokeStyle = rgba(main, 0.07 * light); g.stroke();
    for (let z = gap - off + Z0; z < Z1; z += gap) {
      const a = fogAt(z) * clamp((z - Z0) / 3, 0, 1);
      if (a <= 0.02) continue;
      g.beginPath(); seg(g, -TW, FLOOR, z, TW, FLOOR, z); g.strokeStyle = rgba(main, 0.2 * a * light); g.stroke();
    }
    for (let sd = 0; sd < 2; sd++) {
      const x = sd ? TW : -TW;
      // (fading in from the viewer's end, in steps, so the edges don't run into the blades)
      const zs = [Z0, 2.4, 3.4, 5, Z1], fa = [0.15, 0.4, 0.75, 1];
      for (let q = 0; q < 4; q++) {
        g.fillStyle = rgba(cols[sd], 0.6 * fa[q] * light); beam(g, [x, FLOOR, zs[q]], [x, FLOOR, zs[q + 1]], 0.018);
        if (!lite) { g.fillStyle = rgba(cols[sd], 0.12 * fa[q] * light); beam(g, [x, FLOOR, zs[q]], [x, FLOOR, zs[q + 1]], 0.08); }
      }
    }
    // the floor's glow under the cutting place
    g.globalAlpha = clamp(0.35 * light * (0.6 + 0.8 * S.bass), 0, 0.8);
    { const zc = ZHIT + 0.8, c = proj(0, FLOOR, zc), gw = 2.2 * S.F / zc; glow2(g, cols, S.hue, c[0] - gw, c[1] - gw * 0.22, gw * 2, gw * 0.44); }
    g.globalAlpha = 1;
    // the floor's two edge strips
    g.fillStyle = rgba(other, 0.55 * light);
    beam(g, [-3.2, FLOOR, 0.9], [-3.2, FLOOR, ZFOG * 0.7], 0.03); beam(g, [3.2, FLOOR, 0.9], [3.2, FLOOR, ZFOG * 0.7], 0.03);
    if (!lite) { g.fillStyle = rgba(other, 0.14 * light); beam(g, [-3.2, FLOOR, 0.9], [-3.2, FLOOR, ZFOG * 0.7], 0.12); beam(g, [3.2, FLOOR, 0.9], [3.2, FLOOR, ZFOG * 0.7], 0.12); }
    // the stage's own: frames coming by (Light Tunnel), pillars down the sides (Pillar Hall), or a great ring far off
    // with the lasers (Open Arena; the lasers on the other two as well, fewer)
    const ring = 7, roff = S.scroll % ring;
    if (st === "tunnel") {
      const n = lite ? 5 : 8;
      for (let pass = lite ? 1 : 0; pass < 2; pass++) {
        for (let i = 0; i < n; i++) {
          const z = ring - roff + i * ring, a = fogAt(z);
          if (a <= 0.01) continue;
          const col = i % 2 ? other : main;
          const top = 2.6 * S.tall;
          g.beginPath(); seg(g, -3.2, FLOOR, z, -3.2, top, z); seg(g, -3.2, top, z, 3.2, top, z); seg(g, 3.2, top, z, 3.2, FLOOR, z);
          g.lineWidth = pass ? lw * 2.2 : lw * 9; g.strokeStyle = rgba(col, (pass ? 0.7 : 0.1) * a * light); g.stroke();
        }
      }
    } else if (st === "pillars") {
      const n = lite ? 5 : 9;
      for (let i = 0; i < n; i++) {
        const z = ring * 0.6 - (S.scroll % (ring * 0.6)) + i * ring * 0.6, a = fogAt(z);
        if (a <= 0.01) continue;
        for (let s = -1; s <= 1; s += 2) {
          g.fillStyle = rgba(s < 0 ? main : other, 0.75 * a * light); beam(g, [s * 2.6, FLOOR, z], [s * 2.6, 3.4 * S.tall, z], 0.035);
          if (!lite) { g.fillStyle = rgba(s < 0 ? main : other, 0.12 * a * light); beam(g, [s * 2.6, FLOOR, z], [s * 2.6, 3.4 * S.tall, z], 0.16); }
        }
      }
    } else {
      // (a ring far off, turning slowly, in pieces that light with the levels)
      const z = 40, rr = 5.5, segs = lite ? 16 : 28, spin = S.t * (calm ? 0.05 : 0.12);
      for (let pass = lite ? 1 : 0; pass < 2; pass++) {
        g.lineWidth = pass ? lw * 3 : lw * 10;
        for (let i = 0; i < segs; i++) {
          const a0 = spin + i / segs * TAU, a1 = a0 + TAU / segs * 0.7, lvl = clamp(S.ring ? S.ring[i % S.ring.length] : 0.5, 0, 1);
          g.beginPath(); seg(g, Math.cos(a0) * rr, 0.8 * S.tall + Math.sin(a0) * rr * S.tall, z, Math.cos(a1) * rr, 0.8 * S.tall + Math.sin(a1) * rr * S.tall, z);
          g.strokeStyle = rgba(i % 2 ? main : other, (pass ? 0.45 + 0.5 * lvl : 0.12) * light); g.stroke();
        }
      }
    }
    // the lasers, sweeping slowly
    // (up into the dark from behind the far end of the track, fanning out: never across the floor)
    const nl = st === "arena" ? (lite ? 3 : 5) : (lite ? 0 : 2);
    if (nl) {
      for (let s = -1; s <= 1; s += 2) {
        const o = proj(s * 2.2, FLOOR + 0.3, ZFOG * 0.62), ox = o[0], oy = o[1];
        for (let i = 0; i < nl; i++) {
          const sw = calm ? 0 : Math.sin(S.t * (0.25 + i * 0.07) + i * 1.7 + (s > 0 ? 1 : 0)) * 0.22;
          const ang = -Math.PI / 2 + s * (0.12 + i * 0.2) + sw, L = Math.max(W, H) * 1.4, ex = ox + Math.cos(ang) * L, ey = oy + Math.sin(ang) * L;
          const wdt = Math.max(1, F / 500) * (1 + i * 0.3);
          g.fillStyle = rgba(s < 0 ? main : other, 0.22 * light);
          g.beginPath(); g.moveTo(ox, oy); g.lineTo(ex - wdt * 6 * Math.sin(ang), ey + wdt * 6 * Math.cos(ang)); g.lineTo(ex + wdt * 6 * Math.sin(ang), ey - wdt * 6 * Math.cos(ang)); g.closePath(); g.fill();
        }
      }
    }
    g.globalCompositeOperation = "source-over";
  }

  // ---- a frame
  function place(W, H) {
    S.W = W; S.H = H;
    S.F = Math.min(W * 0.62, H * 0.95); S.cx = W / 2; S.cy = H * (W >= H ? 0.46 : 0.5);
    S.tall = Math.max(1, H / W * 0.9);                 // (an upright screen: the stage taller, so its top isn't empty)
  }
  function draw(g, f) {
    const W = f.W, H = f.H, C = VizCfg.c.slice || {}, calm = still(), dt = Math.min(0.1, f.dt > 0 ? f.dt : 1 / 60), energy = clamp(+f.energy || 0, 0, 1);
    if (!(W > 0 && H > 0)) return;
    if (!SPR) sprites();
    const lite = !!f.lite; S.lite = lite;
    if (W !== S.W || H !== S.H) place(W, H);
    backdrop(W, H);
    // (not drawn for a while - another visualiser, Now Playing shut - comes back in from the dark, nothing left mid-air)
    const nowMs = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    if (nowMs - S.shown > 1500 && S.shown) { S.dip = 1; S.dipDir = -1; CUBES.length = HALVES.length = SPARKS.length = 0; BL.forEach((b) => { b.keys = []; b.base = null; b.dir = rest(b.side); b.hilt = HILT[b.side].slice(); b.trail = []; }); }
    if (!S.shown) { S.stage = stageNow() === "turns" ? nextStage() : stageNow(); S.stageAt = 0; }
    S.shown = nowMs;
    S.t += dt;
    const now = S.t, music = calm ? 0 : clamp(C.music == null ? 1 : +C.music, 0, 1);
    // the music: loudness and bass smoothed, a beat's swell of the lights
    S.es += (energy - S.es) * Math.min(1, dt / 1.2);
    S.bass += (clamp(band(f.lv, 0, 6) * 1.4, 0, 1) - S.bass) * Math.min(1, dt * 4);
    if (!S.ring || S.ring.length !== 28) S.ring = new Float32Array(28);
    for (let i = 0; i < 28; i++) S.ring[i] += (clamp(band(f.lv, i * 2, i * 2 + 2) * 1.6, 0, 1) - S.ring[i]) * Math.min(1, dt * 5);
    if (f.beat) {
      beatIn(now); S.beats++;
      if (!calm && (now - S.beatAt) * 1000 >= VIZ_SLICE_BEAT_GAP) { S.left = S.swell; S.beatAt = now; }
      if (S.beats % 16 === 0) S.hueTo = 1 - S.hueTo;          // (the lights turn from warm to cool, or back, every 16 beats)
    }
    S.hue += (S.hueTo - S.hue) * Math.min(1, dt / 2);
    const age = (now - S.beatAt) * 1000;
    S.swell = calm ? 0 : Math.max(vizSliceGlow(age), S.left * Math.exp(-age / 450));
    S.glow = S.swell * music;
    const light = (0.78 + 0.22 * Math.min(1, S.es * 1.5) * (0.3 + 0.7 * music)) * (1 + VIZ_SLICE_PULSE * S.glow);
    // the tick: a cube or two set off on it
    if (S.nextTick < now - 1) S.nextTick = now;
    while (now >= S.nextTick) { tick(S.nextTick, C.busy || "some", music, calm); S.nextTick += S.period; }
    // the stage: a new one now and then with Take Turns (and the next-shape button), through a dip to dark
    if (S.dipDir <= 0 && stageNow() !== "turns" && stageNow() !== S.stage) S.dipDir = 1;
    S.stageAt += dt;
    if (stageNow() === "turns" && S.stageAt > 240 && S.dipDir <= 0) S.dipDir = 1;
    if (S.dipDir > 0) { S.dip = Math.min(1, S.dip + dt / 0.7); if (S.dip >= 1) { S.stage = stageNow() === "turns" ? nextStage() : stageNow(); S.stageAt = 0; S.dipDir = -1; } }
    else if (S.dip > 0) S.dip = Math.max(0, S.dip - dt / 0.9);
    const speed = 13 * clamp(+C.speed || 1, 0.4, 2.5) * (calm ? 0.6 : 1);
    S.scroll += dt * speed * (0.35 + 0.25 * S.es);
    const cols = pair();
    // the blades: each takes the next cube of its colour coming in
    for (let i = 0; i < CUBES.length; i++) {
      const c = CUBES[i], bl = BL[c.side];
      if (!c.planned && c.arrive - now < 0.5 && now >= bl.busyTo - 0.05) plan(bl, c, now);
    }
    for (let b = 0; b < 2; b++) {
      const bl = BL[b]; move(bl, now, calm);
      const Hh = bl.hilt;
      bl.trail.push({ t: now, m: [Hh[0] + bl.dir[0] * BLADE * 0.35, Hh[1] + bl.dir[1] * BLADE * 0.35, Hh[2] + bl.dir[2] * BLADE * 0.35], e: [Hh[0] + bl.dir[0] * BLADE, Hh[1] + bl.dir[1] * BLADE, Hh[2] + bl.dir[2] * BLADE] });
      while (bl.trail.length > 12 || (bl.trail.length && now - bl.trail[0].t > 0.2)) bl.trail.shift();
    }
    // the cubes: in, and cut as they arrive
    for (let i = CUBES.length - 1; i >= 0; i--) { const c = CUBES[i]; if (now >= c.arrive) { slice(c, cols, calm); CUBES.splice(i, 1); } }
    for (let i = HALVES.length - 1; i >= 0; i--) {
      const h = HALVES[i]; h.life += dt;
      h.vel[1] -= 3.2 * dt; h.pos[0] += h.vel[0] * dt; h.pos[1] += h.vel[1] * dt; h.pos[2] += h.vel[2] * dt;
      h.R = turn(h.R, h.ax, h.spin * dt);
      if (h.life > h.end || h.pos[2] < 0.8 || h.pos[1] < FLOOR - 0.6) HALVES.splice(i, 1);
    }
    for (let i = SPARKS.length - 1; i >= 0; i--) {
      const s = SPARKS[i]; s.life += dt; s.v[1] -= 5 * dt;
      s.p[0] += s.v[0] * dt; s.p[1] += s.v[1] * dt; s.p[2] += s.v[2] * dt;
      if (s.life > s.end || s.p[2] < 0.5) SPARKS.splice(i, 1);
    }

    // ---- the picture
    g.setTransform(1, 0, 0, 1, 0, 0);
    const smooth = g.imageSmoothingEnabled; g.imageSmoothingEnabled = true;
    g.drawImage(BACK, 0, 0, W, H);
    stage(g, W, H, cols, light, lite, calm);
    g.lineWidth = Math.max(1, S.F / 700);
    g.lineJoin = "round";
    // far to near: the cubes, the halves
    const things = [];
    for (let i = 0; i < CUBES.length; i++) { const c = CUBES[i]; things.push({ z: ZHIT + (c.arrive - now) * c.v, c }); }
    for (let i = 0; i < HALVES.length; i++) things.push({ z: HALVES[i].pos[2], h: HALVES[i] });
    things.sort((a, b) => b.z - a.z);
    for (let i = 0; i < things.length; i++) {
      const o = things[i];
      if (o.c) {
        const c = o.c, a = fogAt(o.z), bob = calm ? 0 : Math.sin(now * 2 + c.x * 3) * 0.02;
        if (a > 0.01) solid(g, CUBE_FACES, [c.x, c.y + bob, o.z], null, cols[c.side], a, true);
      } else {
        const h = o.h, a = h.life > h.end - 0.45 ? (h.end - h.life) / 0.45 : 1;
        solid(g, h.faces, h.pos, h.R, cols[h.side], a, false);
      }
    }
    // the sparks (short streaks, one path a colour) and a cut's small glow
    g.globalCompositeOperation = "lighter";
    if (S.flash && now - S.flash.t < 0.25) {
      const fp = S.flash.p, p = proj(fp[0], fp[1], fp[2]), r = 0.55 * S.F / fp[2] * (1 + (now - S.flash.t) * 2);
      g.globalAlpha = 0.5 * (1 - (now - S.flash.t) / 0.25); g.drawImage(glowOf(cols[S.flash.side]), p[0] - r, p[1] - r, r * 2, r * 2); g.globalAlpha = 1;
    }
    g.lineWidth = Math.max(1, S.F / 450);
    for (let side = 0; side < 2; side++) {
      g.beginPath();
      for (let i = 0; i < SPARKS.length; i++) { const s = SPARKS[i]; if (s.side === side) seg(g, s.p[0], s.p[1], s.p[2], s.p[0] - s.v[0] * 0.03, s.p[1] - s.v[1] * 0.03, s.p[2] - s.v[2] * 0.03); }
      g.strokeStyle = rgba(mixc(cols[side], [255, 255, 255], 0.5), 0.9); g.stroke();
    }
    g.globalCompositeOperation = "source-over";
    // the blades, nearest of all
    drawBlade(g, BL[0], cols[0], lite, light); drawBlade(g, BL[1], cols[1], lite, light);
    if (S.dip > 0) { g.fillStyle = "rgba(0,0,0," + S.dip.toFixed(3) + ")"; g.fillRect(0, 0, W, H); }
    g.imageSmoothingEnabled = smooth;
    const st = S.stats;
    st.stage = S.stage; st.cubes = CUBES.length; st.halves = HALVES.length; st.sparks = SPARKS.length; st.cuts = S.cuts; st.spawned = S.spawned; st.period = S.period;
    st.glow = S.glow; st.light = light; st.dip = S.dip; st.lite = lite; st.hue = S.hue; st.beats = S.beats;
  }
  // the next-shape buttons and the TV remote's up and down: the next stage (with Take Turns; a held stage stays)
  function step() { if (S.dipDir <= 0 && stageNow() === "turns") S.dipDir = 1; }
  return { draw: draw, next: step, prev: step, stats: () => S.stats, _blades: () => BL, _cubes: () => CUBES };
})();
