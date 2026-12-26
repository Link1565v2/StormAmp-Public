"use strict";
// Aquarium (2026-12-26, the user's ask: an aquarium visualiser after the old PC reef-tank screensaver, then "make it
// closer. Not pixel art, 3d"): a reef tank seen straight on through the glass, as those screensavers had it: a still,
// photo-real tank (static/aqua-reef.webp: rock heaped left and right with corals, clams and an anemone, open water in the
// middle, pale gravel along the front) and 3D-rendered fish swimming across it (static/aqua-fish.webp: eight kinds, side
// on, facing right). Both pictures are StormAmp's own, made for it with an image generator (2026-12-26; the first
// pictures are kept in C:\StormAmp Media\Aquarium): nobody's screenshots, models or textures.
// The fish: each swims with its whole body, its picture drawn in thin strips along a spine that a swimming wave runs
// down from the head to the tail, side to side as a real one's does (see drawFish); they come in from either side, cross at their own depth (the far ones smaller and hazier), now and then turn round (the
// picture narrowing through the turn, as a 3D fish seen side on does), drift up and down, and leave; a clownfish pair
// stays at the anemone. A stream of bubbles rises from the rock. The next-shape buttons: a new set of fish.
// The music, gently (as the other scenes): the fish swim a little quicker when it's louder (the loudness smoothed over a
// second or two, so the pace never stutters); on a beat one or two of them dart ahead for a moment; the bubbles come
// faster with the music and a few more on a beat. Light Rays (off to start with: the screensavers had none): soft light
// coming down and its ripples on the gravel, following the levels and swelling a little on the beats (vizAquaGlow: eased
// in and out, at most VIZ_AQUA_GLOW brighter, never more than one in VIZ_AQUA_BEAT_GAP ms, none with Reduce Motion).
// Never a flash.
// Easy going on phones and TVs: a frame is the tank's picture, the fish's pictures (made once for a size, from the sheet, at
// the size they're drawn; 16 strips a fish, 9 in lite) and the bubbles: drawImage only, nothing clipped or stroked on the big canvas. Lite
// (vizqual.js's lower levels): fewer fish and bubbles, two beams, no ripples. 2D canvas only, so it runs wherever Bars
// does, the TVs included; written for their Chrome 63 (no ?. or ??, no catch without its (e)). vizscene.js hands it its
// frames. Settings: VizCfg.c.aqua (vizset.js).

const VIZ_AQUA_GLOW = 0.15;                          // (the most a beat brightens the light coming down)
const VIZ_AQUA_BEAT_GAP = 600;                       // (ms between two swells, at least)
// How much the light swells `age` ms after a beat (0..1): up over 200 ms, easing away over a second or so.
function vizAquaGlow(age) {
  if (!(age >= 0) || age > 3000) return 0;
  if (age < 200) { const u = age / 200; return u * u * (3 - 2 * u); }
  return Math.exp(-(age - 200) / 500);
}
// The tank's picture (1920 by 1080): where the gravel starts, the anemone, the bubbles' stone, and which part to keep on
// an upright screen (0 left .. 1 right: the tall heap on the left)
const VIZ_AQUA_TANK = { src: "aqua-reef.webp", w: 1920, h: 1080, gravel: 960, anem: [1330, 745], bub: [800, 880], upright: 0.22 };
// The fish on the sheet (aqua-fish.webp, 2000 by 1000): box [x, y, w, h], the tail's base [x, y], length (of the tank's
// height, near the glass), speed (tank heights a second), where they keep (0 top .. 1 the gravel)
const VIZ_AQUA_FISH = [
  { id: "trigger", box: [50, 125, 400, 249], base: [124, 258], L: 0.192, v: 0.06, lo: 0.15, hi: 0.8 },
  { id: "powder", box: [557, 126, 386, 248], base: [628, 252], L: 0.18, v: 0.075, lo: 0.1, hi: 0.75 },
  { id: "idol", box: [1045, 81, 409, 338], base: [1206, 262], L: 0.204, v: 0.055, lo: 0.1, hi: 0.7 },
  { id: "hawk", box: [1554, 142, 393, 216], base: [1640, 266], L: 0.132, v: 0.05, lo: 0.4, hi: 0.85 },
  { id: "ytang", box: [61, 614, 378, 278], base: [140, 758], L: 0.168, v: 0.065, lo: 0.15, hi: 0.8 },
  { id: "regal", box: [558, 639, 386, 234], base: [630, 753], L: 0.18, v: 0.075, lo: 0.1, hi: 0.75 },
  { id: "clown", box: [1056, 627, 387, 247], base: [1137, 760], L: 0.108, v: 0.05, lo: 0.3, hi: 0.8 },
  { id: "emperor", box: [1553, 612, 395, 276], base: [1622, 745], L: 0.216, v: 0.045, lo: 0.15, hi: 0.7 }
];
const VIZ_AQUA_SHEET = "aqua-fish.webp";
// how many fish (the clownfish pair at the anemone as well)
const VIZ_AQUA_COUNTS = [["few", "Few"], ["some", "Some"], ["lots", "Lots"]];

const VizAqua = (() => {
  const PI = Math.PI, TAU = PI * 2;
  const still = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const band = (lv, a, b) => { if (!lv) return 0; let s = 0, c = 0; for (let i = a; i < b && i < lv.length; i++) { s += lv[i] || 0; c++; } return c ? s / c : 0; };
  const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
  const HAZE = "rgba(70,165,200,";                      // (the water's colour, for the far fish)
  const LAYERS = [{ k: 0.6, haze: 0.4 }, { k: 0.8, haze: 0.18 }, { k: 1, haze: 0 }];
  const COUNT = { few: 4, some: 7, lots: 12 };
  const S = { z: 1, lite: false, seed: 0, A: 1, H: 0, W: 0, sprH: 0, t: 0, es: 0, lvl: 0, beatAt: -99, swell: 0, left: 0, glow: 0, dip: 1, dipDir: -1, shown: 0, sets: 0, fishSet: null, stats: {} };
  const P = { tank: null, sheet: null, tankOk: false, sheetOk: false, asked: false };
  let V = null;          // where the tank's picture goes on this screen: { s, dx, dy, gravel, anem:[x,y], bub:[x,y], home } (tank heights)
  let F = [];            // the fish
  let BUB = [];          // the bubbles
  let SPR = {};          // the fish's pictures by id + layer
  let BS = [];           // bubble pictures
  let FX = null;         // the beam and the ripples' strip (Light Rays)

  function ask() {
    if (P.asked || typeof Image === "undefined") return;
    P.asked = true;
    const t = new Image(); t.onload = () => { P.tankOk = true; }; t.src = VIZ_AQUA_TANK.src; P.tank = t;
    const s = new Image(); s.onload = () => { P.sheetOk = true; S.sprH = 0; }; s.src = VIZ_AQUA_SHEET; P.sheet = s;
  }
  // where the tank goes: as big as it needs to be to fill the width (and on an upright screen at least 62% of the height),
  // its foot on the screen's foot; above it, its top rows drawn on up (water). The parts it matters to know, in tank heights.
  function view(W, H) {
    const T = VIZ_AQUA_TANK, up = H > W;
    const s = Math.max(W / T.w, (up ? 0.62 : 1) * H / T.h);
    const dx = (W - T.w * s) * (up ? T.upright : 0.5), dy = H - T.h * s;
    V = { s: s, dx: dx, dy: dy, gravel: (dy + T.gravel * s) / H, anem: [(dx + T.anem[0] * s) / H, (dy + T.anem[1] * s) / H], bub: [(dx + T.bub[0] * s) / H, (dy + T.bub[1] * s) / H] };
    const A = W / H;
    if (V.bub[0] < 0.08 * A || V.bub[0] > 0.92 * A) V.bub[0] = A * 0.45;   // (its stone off the screen: a stream in the open water)
    V.home = V.anem[0] > 0.05 * A && V.anem[0] < 0.95 * A;                // (the anemone on the screen: the pair stays there)
  }
  // the tank picture's top colour (the water at the surface), once
  function topColour() {
    if (P.top) return P.top;
    P.top = [64, 170, 232];
    try { const c = canvas(1, 1), x = c.getContext("2d"); x.drawImage(P.tank, 0, 0, VIZ_AQUA_TANK.w, 60, 0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; if (d[3]) P.top = [d[0], d[1], d[2]]; } catch (e) { /* */ }
    return P.top;
  }
  // ---- the pictures made from the sheet for this size: each fish's body and tail, for each depth
  function sprites(H) {
    SPR = {};
    const sh = P.sheet;
    for (let i = 0; i < VIZ_AQUA_FISH.length; i++) for (let l = 0; l < LAYERS.length; l++) {
      const sp = VIZ_AQUA_FISH[i], b = sp.box, bx = sp.base[0];
      const sc = sp.L * H * LAYERS[l].k * S.z / b[2];
      const cut = (x0, x1) => {
        const w = (x1 - x0) * sc, h = b[3] * sc, cv = canvas(w + 2, h + 2), c = cv.getContext("2d");
        c.imageSmoothingEnabled = true;
        try { c.drawImage(sh, x0, b[1], x1 - x0, b[3], 1, 1, w, h); } catch (e) { /* */ }
        if (LAYERS[l].haze) { c.globalCompositeOperation = "source-atop"; c.fillStyle = HAZE + LAYERS[l].haze + ")"; c.fillRect(0, 0, cv.width, cv.height); }
        return cv;
      };
      // (the whole fish: drawn in strips along a bending spine, see drawFish)
      SPR[sp.id + l] = { whole: cut(b[0], b[0] + b[2]), sc: sc, cx: b[0] + b[2] / 2, cy: b[1] + b[3] / 2, b: b, base: sp.base, uT: (b[0] + b[2] - bx) / b[2] };
    }
    BS = [];
    for (let i = 0; i < 4; i++) {
      const r = Math.max(1.5, H * (0.0022 + i * 0.0016)), cv = canvas(r * 2 + 2, r * 2 + 2), c = cv.getContext("2d"), m = r + 1;
      const g = c.createRadialGradient(m - r * 0.3, m - r * 0.35, r * 0.05, m, m, r);
      g.addColorStop(0, "rgba(255,255,255,0.85)"); g.addColorStop(0.25, "rgba(220,250,255,0.25)"); g.addColorStop(0.8, "rgba(200,240,255,0.12)"); g.addColorStop(1, "rgba(235,255,255,0.7)");
      c.fillStyle = g; c.beginPath(); c.arc(m, m, r, 0, TAU); c.fill();
      BS.push({ cv: cv, r: r });
    }
    S.sprH = H;
  }
  // the light coming down: a soft beam; the ripples' light on the gravel: a strip going round at its ends
  function effects() {
    const b = canvas(32, 128), bc = b.getContext("2d"), bi = bc.createImageData(32, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 32; x++) {
      const d = (x - 15.5) / 12, a = Math.exp(-d * d * 2) * Math.pow(1 - y / 128, 1.4), o = (y * 32 + x) * 4;
      bi.data[o] = 230; bi.data[o + 1] = 255; bi.data[o + 2] = 240; bi.data[o + 3] = Math.round(a * 255);
    }
    bc.putImageData(bi, 0, 0);
    const w = 256, h = 64, cv = canvas(w, h), c = cv.getContext("2d"), im = c.createImageData(w, h), r = rng(5), k = [];
    for (let i = 0; i < 5; i++) k.push([(1 + Math.floor(r() * 4)) * TAU / w, (r() - 0.5) * 0.4, r() * TAU, (1 + Math.floor(r() * 3)) * TAU / w]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = 0; i < k.length; i++) s += Math.sin(x * k[i][0] + y * k[i][1] + k[i][2] + Math.sin(x * k[i][3] + y * 0.11 + i) * 1.6);
      const a = Math.pow(Math.max(0, 1 - Math.abs(s) / 1.1), 3), o = (y * w + x) * 4;
      im.data[o] = 220; im.data[o + 1] = 255; im.data[o + 2] = 235; im.data[o + 3] = Math.round(a * 200);
    }
    c.putImageData(im, 0, 0);
    const rays = [], rr = rng(11);
    for (let i = 0; i < 5; i++) rays.push({ x: 0.1 + 0.8 * ([1, 3, 0, 4, 2][i] + rr() * 0.7) / 5, w: 0.08 + rr() * 0.1, ph: rr() * TAU, sp: 0.04 + rr() * 0.05, a: 0.6 + rr() * 0.4 });
    FX = { beam: b, caus: cv, rays: rays };
  }
  // ---- the fish: where each is and where it's going (positions in tank heights: x 0..A, y 0..1)
  const kindOf = (id) => { for (let i = 0; i < VIZ_AQUA_FISH.length; i++) if (VIZ_AQUA_FISH[i].id === id) return VIZ_AQUA_FISH[i]; return VIZ_AQUA_FISH[0]; };
  const lenOf = (f) => f.sp.L * LAYERS[f.layer].k * S.z;
  const yFor = (f, u) => 0.06 + (f.sp.lo + u * (f.sp.hi - f.sp.lo)) * (V.gravel - 0.16);
  function spawn(f, rnd, side) {
    f.layer = rnd() < 0.3 ? 0 : rnd() < 0.5 ? 1 : 2;
    f.dir = side || (rnd() < 0.5 ? 1 : -1);
    f.x = f.dir > 0 ? -lenOf(f) * 0.8 : S.A + lenOf(f) * 0.8;
    f.y = f.ty = yFor(f, rnd());
    f.v = f.sp.v * (0.8 + rnd() * 0.4) * (0.6 + 0.4 * LAYERS[f.layer].k);
    f.turnAt = 3 + rnd() * 10; f.yAt = 2 + rnd() * 5; f.wait = 0; f.turn = -1; f.dart = 0; f.vy = 0;
  }
  function stock(n) {
    const rnd = rng(S.seed * 31 + 7), kinds = ["trigger", "powder", "idol", "hawk", "ytang", "regal", "emperor", "clown"];
    F = [];
    // (a mix: every kind before any comes twice)
    const start = Math.floor(rnd() * kinds.length);
    for (let i = 0; i < n; i++) {
      const f = { sp: kindOf(kinds[(start + i) % kinds.length]), ph: rnd() * TAU };
      spawn(f, rnd, 0);
      if (i < Math.ceil(n * 0.6)) f.x = (0.1 + rnd() * 0.8) * S.A; else f.wait = rnd() * 8;   // (some in the tank at the start, the rest on their way)
      F.push(f);
    }
    for (let i = 0; i < 2; i++) {
      const f = { sp: kindOf("clown"), ph: rnd() * TAU, home: true, hp: (i ? PI : 0) + rnd() * 0.5, hr: 0.05 + i * 0.015, hy: i ? -0.035 : -0.085 };
      spawn(f, rnd, 0); f.layer = 2; f.dir = i ? -1 : 1; f.x = V.anem[0] + Math.sin(f.hp) * f.hr; f.y = f.ty = V.anem[1] + f.hy;
      F.push(f);
    }
  }
  function swim(f, dt, pace, rnd, calm) {
    const L = lenOf(f), A = S.A;
    if (f.wait > 0) { f.wait -= dt; if (f.wait <= 0) spawn(f, rnd, rnd() < 0.5 ? 1 : -1); return; }
    f.dart = Math.max(0, f.dart - dt * 0.9);
    if (f.turn >= 0) { f.turn += dt / 0.8; if (f.turn >= 1) { f.turn = -1; f.dir = -f.dir; } }
    const sp = f.v * pace * (1 + (calm ? 0 : 0.9 * f.dart * f.dart)) * (f.turn >= 0 ? 0.25 + 0.75 * Math.abs(Math.cos(f.turn * PI)) : 1);
    f.x += f.dir * sp * dt * (f.turn > 0.5 ? -1 : 1);
    f.ph += dt * (4.5 + 3.5 * sp / Math.max(0.01, f.v));
    f.yAt -= dt; if (f.yAt <= 0) { f.yAt = 3 + rnd() * 6; f.ty = clamp(f.ty + (rnd() - 0.5) * 0.22, yFor(f, 0), yFor(f, 1)); }
    const dy = (f.ty - f.y) * Math.min(1, dt * 0.5);
    f.vy = dy / Math.max(dt, 0.001); f.y += dy;
    f.turnAt -= dt;
    if (f.turnAt <= 0 && f.turn < 0) { f.turnAt = 6 + rnd() * 12; if (f.x > A * 0.15 && f.x < A * 0.85 && rnd() < 0.4) f.turn = 0; }
    if ((f.dir > 0 && f.x > A + L) || (f.dir < 0 && f.x < -L)) { f.wait = 0.5 + rnd() * 4; f.x = -9; }
  }
  function home(f, dt, pace, t) {
    // (to and fro over the anemone, turning at each end)
    const goal = V.anem[0] + Math.sin(t * 0.3 * pace + f.hp) * f.hr;
    if (f.turn >= 0) { f.turn += dt / 0.7; if (f.turn >= 1) { f.turn = -1; f.dir = -f.dir; } }
    else if ((goal - f.x) * f.dir < -0.004) f.turn = 0;
    f.x += (goal - f.x) * Math.min(1, dt * 1.5);
    f.y = V.anem[1] + f.hy + Math.sin(t * 0.55 + f.hp) * 0.01; f.vy = 0; f.wait = 0;
    f.ph += dt * 5;
  }
  // a fish at (x, y) screen pixels, m times the size its pictures were made at: dir 1 right, -1 left; turn 0..1 through a
  // turn (the picture narrowing to its edge and out again the other way), ph the tail's sweep, a slight tilt with its climb
  function drawFish(g, p, x, y, dir, turn, ph, vy, kick, m) {
    const sx = turn >= 0 ? Math.cos(turn * PI) : 1, flip = dir * (sx < 0 ? -1 : 1) * Math.max(0.32, Math.abs(sx));   // (never thinner than a third: no flat card on its edge)
    const tilt = clamp(-vy * 2.5, -0.18, 0.18) * dir, c = Math.cos(tilt), s = Math.sin(tilt);
    g.setTransform(c * flip * m, s * flip * m, -s * m, c * m, x, y);
    // the whole fish swims as a real one does, seen side on: its body bends side to side, towards and away from us
    // (never up and down), a wave running from the head to the tail, the head nearly still, the bend growing towards
    // the tail fin, which swings furthest. From the side that shows as each part of the body growing narrower as it
    // turns across our view, and a touch bigger as it swings our way, smaller going away. So: the picture in thin
    // strips side by side, each as wide as that part's angle lets it look (the cosine of it) and a little taller or
    // shorter about the middle line. Nothing turned or moved up and down, so the outline stays smooth.
    const cv = p.whole, sc = p.sc, bw = cv.width, bh = cv.height;
    const N = S.lite ? 9 : 16, sw = bw / N, amp = Math.min(1.5, 1 + 0.5 * kick), K = 2.2, uT = p.uT;
    const left = -(p.cx - p.b[0]) * sc - 1, top = -(p.cy - p.b[1]) * sc - 1, mid = top + bh / 2;
    let ex = left + bw;
    for (let i = N - 1; i >= 0; i--) {
      const u = (N - i - 0.5) / N, th = ph - u * K;
      // (how far this part is turned: the body a little, more towards the tail; the tail fin up to about 50 degrees)
      const ang = (u > uT ? 0.85 : 0.08 + 0.45 * u * u) * amp * Math.sin(th);
      const dw = sw * Math.cos(ang), sy = 1 + (u > uT ? 0.07 : 0.03 * u) * Math.sin(th + 0.6) * amp, h = bh * sy;
      ex -= dw;
      g.drawImage(cv, i * sw, 0, sw + 0.6, bh, ex, mid - h / 2, dw + 0.6, h);
    }
  }

  function newSet() { S.seed = ((Math.random() * 1e9) >>> 0) || 1; S.sets++; S.fishSet = null; }
  function draw(g, f) {
    const W = f.W, H = f.H, C = VizCfg.c.aqua || {}, calm = still(), dt = Math.min(0.1, f.dt > 0 ? f.dt : 1 / 60), energy = clamp(+f.energy || 0, 0, 1);
    if (!(W > 0 && H > 0)) return;
    ask();
    const now = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    if (now - S.shown > 1500 && S.shown) { S.dip = 1; if (S.dipDir <= 0) S.dipDir = -1; }
    S.shown = now;
    if (!S.seed) newSet();
    const lite = !!f.lite;
    S.lite = lite;
    // (a new shape of screen: the tank placed again; the fish's pictures made again only for a much bigger picture, or a
    // new shape, never for vizqual.js coming down a size or lite coming and going, so its steps cost no pause)
    const A0 = W / H, reshape = !V || Math.abs(A0 - S.A) / A0 > 0.01;
    if (reshape) { S.A = A0; S.z = clamp(A0 / 1.2, 0.6, 1); }
    if (reshape || W !== S.W || H !== S.H) { view(W, H); S.W = W; S.H = H; }
    if (P.sheetOk && (reshape || !S.sprH || H > S.sprH * 1.3)) sprites(H);
    if (!FX) effects();
    const want = (C.fish || "some") + ":" + S.seed;
    if (S.fishSet !== want) { S.fishSet = want; stock(Math.round((COUNT[C.fish] || 7) * (lite ? 0.7 : 1))); BUB = []; }
    else if (reshape) for (let i = 0; i < F.length; i++) { const fi = F[i]; if (fi.home) fi.x = V.anem[0] + Math.sin(fi.hp) * fi.hr; else if (fi.x > S.A + 0.3 && fi.wait <= 0) fi.x = S.A * 0.5; fi.y = Math.min(fi.y, V.gravel - 0.08); fi.ty = Math.min(fi.ty, V.gravel - 0.08); }
    const k = H, m = H / Math.max(1, S.sprH);   // (k: screen pixels in a tank height; m: the fish's pictures to this size)
    S.t += dt;
    // the music: loudness smoothed (the pace, the bubbles), the levels smoothed (the light), a beat's swell and darts
    S.es += (energy - S.es) * Math.min(1, dt / 1.5);
    S.lvl += (band(f.lv, 0, 40) - S.lvl) * Math.min(1, dt);
    const music = calm ? 0 : clamp(C.music == null ? 1 : +C.music, 0, 1);
    if (f.beat && !calm && (S.t - S.beatAt) * 1000 >= VIZ_AQUA_BEAT_GAP) {
      S.left = S.swell; S.beatAt = S.t;
      for (let i = 0, n = 1 + (Math.random() < 0.4 ? 1 : 0); i < n; i++) { const fi = F[Math.floor(Math.random() * F.length)]; if (fi && !fi.home && fi.wait <= 0) fi.dart = Math.max(fi.dart, music); }
      if (C.bubbles !== false) for (let i = 0; i < Math.round(5 * music); i++) bubble(true);
    }
    const age = (S.t - S.beatAt) * 1000;
    S.swell = calm ? 0 : Math.max(vizAquaGlow(age), S.left * Math.exp(-age / 500));
    S.glow = S.swell * music;
    const pace = clamp(+C.speed || 1, 0.25, 3) * (calm ? 0.5 : 1) * (0.8 + 0.55 * S.es * (0.4 + 0.6 * music));
    // the dip to dark between sets of fish
    if (S.dipDir > 0) { S.dip = Math.min(1, S.dip + dt / 0.8); if (S.dip >= 1) { newSet(); S.dipDir = -1; } }
    else if (S.dip > 0) S.dip = Math.max(0, S.dip - dt / 0.9);
    const rnd = Math.random;
    for (let i = 0; i < F.length; i++) { const fi = F[i]; if (fi.home && V.home) home(fi, dt, pace, S.t); else swim(fi, dt, pace, rnd, calm); }
    // the bubbles: a stream from the stone, quicker with the music
    if (C.bubbles !== false) {
      S.bubT = (S.bubT || 0) + dt * (calm ? 3 : 4 + 12 * S.es * (0.3 + 0.7 * music));
      while (S.bubT >= 1) { S.bubT -= 1; bubble(false); }
    } else BUB.length = 0;
    for (let i = BUB.length - 1; i >= 0; i--) {
      const b = BUB[i];
      b.y -= b.v * dt; b.ph += dt * b.w; b.x += Math.sin(b.ph) * 0.02 * dt;
      if (b.y < 0.012) BUB.splice(i, 1);
    }
    // ---- the picture
    g.setTransform(1, 0, 0, 1, 0, 0);
    const smooth = g.imageSmoothingEnabled; g.imageSmoothingEnabled = true;
    const T = VIZ_AQUA_TANK;
    if (P.tankOk) {
      const s = V.s, sx = Math.max(0, -V.dx / s), sw = Math.min(T.w - sx, W / s), sy = Math.max(0, -V.dy / s), ty = Math.max(0, V.dy);
      g.drawImage(P.tank, sx, sy, sw, T.h - sy, Math.max(0, V.dx), ty, sw * s, H - ty);
      if (ty > 0) {
        // (an upright screen: the water carried on up in the picture's own top colour, a little lighter towards the
        // surface, fading down over the picture's top so there's no edge)
        const c = topColour(), fade = Math.min(H * 0.12, (H - ty) * 0.3);
        const gr = g.createLinearGradient(0, 0, 0, ty + fade);
        gr.addColorStop(0, "rgb(" + Math.min(255, c[0] + 30) + "," + Math.min(255, c[1] + 25) + "," + Math.min(255, c[2] + 12) + ")");
        gr.addColorStop(ty / (ty + fade), "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")");
        gr.addColorStop(1, "rgba(" + c[0] + "," + c[1] + "," + c[2] + ",0)");
        g.fillStyle = gr; g.fillRect(0, 0, W, ty + fade);
      }
    } else {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#3aa6e8"); gr.addColorStop(1, "#3cb8b0");
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    }
    const light = (0.55 + 0.45 * clamp(S.lvl * 2.2, 0, 1) * (0.3 + 0.7 * music)) * (1 + VIZ_AQUA_GLOW * S.glow);
    const rays = C.rays === true;
    if (rays) {
      g.globalCompositeOperation = "lighter";
      for (let i = 0, nr = lite ? 2 : FX.rays.length; i < nr; i++) {
        const r = FX.rays[i], x = (r.x * S.A + 0.05 * Math.sin(S.t * r.sp + r.ph)) * k;
        g.globalAlpha = clamp(0.06 * r.a * light * (0.8 + 0.2 * Math.sin(S.t * r.sp * 3 + r.ph)), 0, 0.2);
        g.setTransform(1, 0, -0.18, 1, x, 0);
        g.drawImage(FX.beam, -r.w * k / 2, 0, r.w * k, H * V.gravel);
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (!lite) {
        const y0 = H * (V.gravel - 0.005), hh = H - y0, tw = H * 0.9;
        for (let l = 0; l < 2; l++) {
          g.globalAlpha = clamp((l ? 0.16 : 0.22) * light, 0, 0.35);
          const off = ((S.t * (l ? -0.021 : 0.017) * (0.7 + 0.6 * S.es)) * tw) % tw;
          for (let x = off - tw; x < W; x += tw) g.drawImage(FX.caus, x, y0 + l * hh * 0.1, tw, hh);
        }
      }
      g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    }
    // the fish, the far ones first, the bubbles among the middle ones
    let nFish = 0;
    for (let l = 0; l < 3; l++) {
      if (P.sheetOk && S.sprH) for (let i = 0; i < F.length; i++) {
        const fi = F[i];
        if (fi.layer !== l || fi.wait > 0) continue;
        const p = SPR[fi.sp.id + l];
        if (!p) continue;
        drawFish(g, p, fi.x * k, fi.y * k + Math.sin(fi.ph * 0.12) * k * 0.003, fi.dir, fi.turn, fi.ph, fi.vy || 0, fi.dart, m);
        nFish++;
      }
      if (l === 1) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        for (let i = 0; i < BUB.length; i++) { const b = BUB[i], s = BS[b.s]; if (!s) continue; const w = s.cv.width * m; g.drawImage(s.cv, b.x * k - w / 2, b.y * k - w / 2, w, w); }
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (S.dip > 0) { g.fillStyle = "rgba(0,0,0," + S.dip.toFixed(3) + ")"; g.fillRect(0, 0, W, H); }
    g.imageSmoothingEnabled = smooth;
    const st = S.stats;
    st.fish = nFish; st.bubbles = BUB.length; st.sprH = S.sprH; st.rays = rays ? (lite ? 2 : FX.rays.length) : 0; st.caustics = rays && !lite;
    st.dip = S.dip; st.glow = S.glow; st.light = light; st.pace = pace; st.sets = S.sets; st.seed = S.seed; st.lite = lite; st.tank = P.tankOk; st.sheet = P.sheetOk;
    st.view = V ? [+V.s.toFixed(4), Math.round(V.dx), Math.round(V.dy)] : null; st.home = !!(V && V.home);
  }
  function bubble(puff) {
    if (!V || BUB.length > (S.lite ? 60 : 140)) return;
    const s = Math.floor(Math.random() * Math.random() * 4);
    BUB.push({ x: V.bub[0] + (Math.random() - 0.5) * 0.008, y: V.bub[1] - (puff ? Math.random() * 0.02 : 0), v: 0.1 + 0.04 * s + Math.random() * 0.03, s: s, ph: Math.random() * TAU, w: 3 + Math.random() * 3 });
  }
  // the next-shape buttons and the TV remote's up and down: a new set of fish (through a dip to dark)
  function step() { if (S.dipDir <= 0) S.dipDir = 1; }
  return { draw: draw, next: step, prev: step, stats: () => S.stats, _seed: (n) => { S.seed = n >>> 0; S.fishSet = null; } };
})();
