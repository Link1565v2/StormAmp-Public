"use strict";
// Bouncing Logo (2026-12-26, the user's ask: a visualiser after the old DVD player screensaver, with the reference video
// "Bouncing DVD Logo Screensaver 8K 60fps - 1 hour NO LOOP"): a logo drifting at 45 degrees on black, bouncing off the
// edges, a new colour on every wall it hits, and a little celebration when it goes into a corner exactly.
// From the video, frame by frame: one flat-coloured logo, about 17.5% of the screen's width; a steady 45 degrees, the same
// speed across and down (about a sixth of the width a second on a 16:9 screen); the colour changes the moment it touches a
// wall, to another soft, fairly light one (never the same twice running); plain black behind; nothing else moves.
// The logos (Settings: Logo, the user's: the DVD logo to start with, "also add the stormamp logo", "include the bluray logo
// and compact disk", "include the dvd audio one as well"): the DVD Video logo (static/bounce-dvd.png: cut from the user's
// reference video), the DVD Audio, Blu-ray Disc and Compact Disc Digital Audio logos (bounce-dvdaudio.png, bounce-bluray.png,
// bounce-cd.png: from the user's pictures in the media folder), the Windows 98 flag (bounce-windows.png, from the user's picture:
// its black parts tinted, as the others, its four panes kept in their own colours, since black would vanish on black), all
// white on clear and tinted here, and StormAmp's own mark (drawn from tools/logo-mark.svg's paths, so it's sharp at any
// size; its bolt a lighter shade of the same colour, the user's pick). Take Turns: the next one at the first wall hit
// after a minute. The next-shape button goes on to the next one now.
// The music, gently: a little quicker as it gets louder (the loudness smoothed over a couple of seconds, so the pace never
// stutters, at most VIZ_BOUNCE_LIFT quicker). Nothing on the beats: no flashes, no pulsing.
// A corner (both walls in the same moment, give or take a few pixels): the logo's colour glides round the colours for a
// couple of seconds and soft rings and a few sparks spread out from the corner. Never a flash. With Reduce Motion on, half
// the speed and no sparks or rings (just the colour glide).
// Very little to draw: black, one picture of the logo (made again only when its colour or size changes), so it runs on
// weak phones and TVs as it is; vizqual.js's lite just means fewer sparks. Written for the TVs' Chrome 63 (no ?. or ??).
// vizscene.js hands it its frames. Settings: VizCfg.c.bounce (vizset.js).

const VIZ_BOUNCE_LIFT = 0.3;                         // (the most the music quickens it: 30%)
// StormAmp's mark (tools/logo-mark.svg, 403 by 457): the letters and the bolt
const VIZ_BOUNCE_MARK = {
  w: 403, h: 457,
  letters: "M 132.625 0.000 L 277.539 0.000 L 219.760 97.107 L 162.711 96.958 C 142.853 96.907 130.928 102.773 130.928 123.150 L 130.928 123.697 C 130.928 142.636 134.897 146.858 156.835 152.839 L 183.373 160.075 L 127.092 254.095 C 62.017 244.984 0.000 236.660 0.000 148.384 L 0.000 116.058 C 0.000 32.369 49.370 0.000 132.625 0.000 Z " +
    "M 0.000 328.000 L 150.600 328.000 L 90.074 438.000 L 0.000 438.000 Z " +
    "M 346.835 214.881 C 383.644 224.778 403.000 254.682 403.000 296.305 L 403.000 335.083 C 403.000 407.787 361.735 437.999 283.268 437.999 L 135.088 437.999 L 241.397 328.000 L 263.000 328.000 C 280.500 328.000 288.891 321.500 288.891 308.500 C 288.891 300.500 284.400 295.360 274.773 289.583 Z",
  bolt: "M 297.746 0.186 L 392.600 0.870 C 361.816 50.707 325.259 100.543 289.900 150.940 L 385.600 147.900 C 292.458 250.930 193.315 353.960 97.880 456.990 L 97.010 456.990 C 134.084 383.687 180.100 310.383 220.300 237.080 L 151.716 242.339 Z"
};
// the logos from pictures (white on clear, 1024 wide), and the order Take Turns and the next-shape button go in
const VIZ_BOUNCE_PICS = { dvd: { src: "bounce-dvd.png", w: 1024, h: 455 }, dvdaudio: { src: "bounce-dvdaudio.png", w: 1024, h: 606 }, bluray: { src: "bounce-bluray.png", w: 1024, h: 540, k: 1.2 }, cd: { src: "bounce-cd.png", w: 1024, h: 619, k: 1.15 },
  // (two: the picture is two halves side by side, its black parts on the left (tinted) and its coloured panes on the right (kept as they are))
  win98: { src: "bounce-windows.png", w: 860, h: 745, two: true, k: 1.35 },
  // (the same flag all in the wall's colour, its panes a lighter shade of it: the user wanted both)
  win98mono: { src: "bounce-windows.png", w: 860, h: 745, two: true, mono: true, k: 1.35 } };   // (k: a little bigger, their strokes being finer)
const VIZ_BOUNCE_ORDER = ["dvd", "dvdaudio", "bluray", "cd", "win98", "win98mono", "storm"];

// A soft, fairly light colour for a wall hit (as the video's: pale cyan, lilac, butter, pink, tan, sage, sky, coral...),
// its hue at least 60 degrees from the last one's. rnd: 0..1 numbers. Returns [hue, sat, light].
function vizBounceColour(lastHue, rnd) {
  let h = rnd() * 360;
  if (lastHue != null) { const d = Math.abs(((h - lastHue) % 360 + 540) % 360 - 180); if (d < 60) h = (lastHue + 60 + rnd() * 240) % 360; }
  return [h, 0.45 + rnd() * 0.3, 0.6 + rnd() * 0.1];
}
function vizBounceRgb(c) {
  const h = c[0] / 360, s = c[1], l = c[2], q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t % 1 + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [Math.round(f(h + 1 / 3) * 255), Math.round(f(h) * 255), Math.round(f(h - 1 / 3) * 255)];
}

const VizBounce = (() => {
  const still = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  let seed = (Date.now() >>> 0) || 1;
  const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  // where it is (fractions of the room it has: 0..1 across and down, so a resize keeps its place), which way, its colour
  const S = { x: -1, y: 0, dx: 1, dy: 1, col: null, logo: "", turnAt: 0, t: 0, loud: 0, party: -1, px: 0, py: 0,
    hits: 0, corners: 0, sparks: [], held: "", heldFor: "", stats: {} };
  const P = {};                                       // the logos' pictures, each asked for when first wanted: { im, ok }
  let spr = null, spr2 = null, sprKey = "", paths = null;

  function ask(logo) {
    const pic = VIZ_BOUNCE_PICS[logo];
    if (!pic || P[logo] || typeof Image === "undefined") return;
    for (const k in P) if (VIZ_BOUNCE_PICS[k].src === pic.src) { P[logo] = P[k]; return; }   // (the two Windows 98 ones: one picture)
    const p = P[logo] = { im: new Image(), ok: false };
    p.im.onload = () => { p.ok = true; sprKey = ""; }; p.im.src = pic.src;
  }
  const picOk = (logo) => !!(P[logo] && P[logo].ok);
  function wanted() {
    const v = (VizCfg.c.bounce || {}).logo || "dvd";
    return VIZ_BOUNCE_ORDER.indexOf(v) >= 0 ? v : "turns";
  }
  const after = (logo) => VIZ_BOUNCE_ORDER[(VIZ_BOUNCE_ORDER.indexOf(logo) + 1) % VIZ_BOUNCE_ORDER.length];
  // the logo's size on this screen (by area: about 17.5% of a 16:9 screen's width, as the video's; never past 60% of the width or height)
  function size(W, H, logo, k) {
    const pic = VIZ_BOUNCE_PICS[logo] || VIZ_BOUNCE_PICS.dvd, ar = logo === "storm" ? VIZ_BOUNCE_MARK.w / VIZ_BOUNCE_MARK.h : pic.w / pic.h;
    // (the DVD logo as the video's; the other pictures about the same area, so a taller one is a little narrower)
    const base = (logo === "storm" ? 0.2 : 0.233 * Math.sqrt(ar / (1024 / 455)) * (pic.k || 1)) * Math.sqrt(W * H) * k;
    let w = base, h = w / ar;
    if (logo === "storm") { h = base * 0.9; w = h * ar; }
    const f = Math.min(1, W * 0.6 / w, H * 0.6 / h);
    return [Math.max(8, w * f), Math.max(4, h * f)];
  }
  // the logo's picture in its colour (made again only when the colour, the logo or the size changes)
  function sprite(logo, w, h, rgb, rgb2) {
    const key = logo + "|" + Math.round(w) + "|" + rgb.join() + "|" + (rgb2 ? rgb2.join() : "") + "|" + (picOk(logo) ? 1 : 0);
    if (key === sprKey && spr) return spr;
    if (typeof document === "undefined") return null;
    if (!spr) spr = document.createElement("canvas");
    const cw = Math.ceil(w) + 2, ch = Math.ceil(h) + 2;
    if (spr.width !== cw || spr.height !== ch) { spr.width = cw; spr.height = ch; }
    const g = spr.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.clearRect(0, 0, cw, ch);
    const css = (c) => "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")";
    if (logo === "storm") {
      if (!paths && typeof Path2D !== "undefined") paths = { letters: new Path2D(VIZ_BOUNCE_MARK.letters), bolt: new Path2D(VIZ_BOUNCE_MARK.bolt) };
      const k = h / VIZ_BOUNCE_MARK.h;
      g.setTransform(k, 0, 0, k, 1, 1);
      if (paths) { g.fillStyle = css(rgb); g.fill(paths.letters); g.fillStyle = css(rgb2 || rgb); g.fill(paths.bolt); }
      g.setTransform(1, 0, 0, 1, 0, 0);
    } else if (picOk(logo)) {
      g.imageSmoothingEnabled = true; if ("imageSmoothingQuality" in g) g.imageSmoothingQuality = "high";
      const pic = VIZ_BOUNCE_PICS[logo];
      g.drawImage(P[logo].im, 0, 0, pic.w, pic.h, 1, 1, w, h);
      g.globalCompositeOperation = "source-in"; g.fillStyle = css(rgb); g.fillRect(0, 0, cw, ch);
      g.globalCompositeOperation = "source-over";
      if (pic.two && !pic.mono) g.drawImage(P[logo].im, pic.w, 0, pic.w, pic.h, 1, 1, w, h);   // (its own colours over the tinted part)
      else if (pic.two) {                               // (one colour: the panes in a lighter shade of it, as StormAmp's bolt, so they still show)
        if (!spr2) spr2 = document.createElement("canvas");
        if (spr2.width !== cw || spr2.height !== ch) { spr2.width = cw; spr2.height = ch; }
        const q = spr2.getContext("2d");
        q.globalCompositeOperation = "source-over"; q.clearRect(0, 0, cw, ch);
        q.drawImage(P[logo].im, pic.w, 0, pic.w, pic.h, 1, 1, w, h);
        q.globalCompositeOperation = "source-in"; q.fillStyle = css(rgb2 || rgb); q.fillRect(0, 0, cw, ch);
        q.globalCompositeOperation = "source-over";
        g.drawImage(spr2, 0, 0);
      }
    } else return null;                                // (its picture not here yet: nothing for a moment)
    sprKey = key;
    return spr;
  }
  function newColour() { S.col = vizBounceColour(S.col ? S.col[0] : null, rnd); }
  function start() {
    S.x = 0.1 + rnd() * 0.8; S.y = 0.1 + rnd() * 0.8;
    S.dx = rnd() < 0.5 ? -1 : 1; S.dy = rnd() < 0.5 ? -1 : 1;
    newColour();
  }
  function swap() { S.logo = after(S.logo || "storm"); S.turnAt = S.t + 60; }

  function draw(g, f) {
    const W = f.W, H = f.H, C = VizCfg.c.bounce || {}, calm = still(), dt = Math.min(0.1, f.dt > 0 ? f.dt : 1 / 60);
    S.t += dt;
    const want = wanted();
    if (S.x < 0) start();
    if (S.held && S.heldFor !== want) S.held = "";      // (the setting changed since the arrows: the setting's)
    if (want !== "turns" && S.logo !== (S.held || want)) S.logo = S.held || want;
    if (want === "turns" && !S.logo) { S.logo = "dvd"; S.turnAt = S.t + 60; }
    ask(S.logo); ask(after(S.logo));                    // (the next one's picture ready before its turn, or the next-shape button)
    // the music: smoothed loudness, slow to rise and fall (so the pace never stutters)
    const music = calm ? 0 : clamp(C.music == null ? 1 : +C.music, 0, 1);
    const e = clamp(+f.energy || 0, 0, 1);
    S.loud += (e - S.loud) * Math.min(1, dt / 2);
    const sz = size(W, H, S.logo, clamp(+C.size || 1, 0.4, 2.5));
    const lw = sz[0], lh = sz[1], roomX = Math.max(1, W - lw), roomY = Math.max(1, H - lh);
    // the speed in pixels a second (the video's: about 0.28 of a 1080 screen's height a second, the same across and down)
    const sp = 0.208 * Math.sqrt(W * H) * clamp(+C.speed || 1, 0.1, 4) * (1 + VIZ_BOUNCE_LIFT * music * S.loud) * (calm ? 0.5 : 1);
    let x = S.x * roomX + S.dx * sp * dt, y = S.y * roomY + S.dy * sp * dt;
    let hitX = false, hitY = false;
    if (x <= 0) { x = -x; S.dx = 1; hitX = true; } else if (x >= roomX) { x = 2 * roomX - x; S.dx = -1; hitX = true; }
    if (y <= 0) { y = -y; S.dy = 1; hitY = true; } else if (y >= roomY) { y = 2 * roomY - y; S.dy = -1; hitY = true; }
    x = clamp(x, 0, roomX); y = clamp(y, 0, roomY);
    // a corner: both walls now, or the other wall within a few pixels of this one
    const near = Math.max(3, sp * dt * 1.5);
    const corner = (hitX && (hitY || y < near || y > roomY - near)) || (hitY && (x < near || x > roomX - near));
    if (hitX || hitY) {
      S.hits++;
      if (want === "turns" && S.t >= S.turnAt) swap();
      newColour();
      if (corner) {
        S.corners++; S.party = S.t;
        S.px = x < roomX / 2 ? 0 : W; S.py = y < roomY / 2 ? 0 : H;
        if (!calm && C.party !== false) {
          const n = f.lite ? 24 : 56;
          for (let i = 0; i < n; i++) {
            const a = Math.atan2(S.py ? -1 : 1, S.px ? -1 : 1) + (rnd() - 0.5) * 1.5, v = (0.15 + rnd() * 0.35) * Math.sqrt(W * H);
            S.sparks.push({ x: S.px, y: S.py, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, end: 1.6 + rnd() * 1.2, hue: rnd() * 360, r: (2.5 + rnd() * 3.5) * Math.sqrt(W * H) / 1000 });
          }
        }
      }
    }
    S.x = x / roomX; S.y = y / roomY;
    // its colour: the wall's, or round the colours for a while after a corner
    let col = S.col, partyAge = S.party >= 0 ? S.t - S.party : 99;
    const PARTY = 3;
    if (partyAge < PARTY) col = [(S.col[0] + partyAge * 120) % 360, 0.65, 0.65];
    const rgb = vizBounceRgb(col), rgb2 = vizBounceRgb([col[0], col[1] * 0.8, Math.min(0.88, col[2] + 0.15)]);
    // black, the rings and sparks, the logo
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    if (partyAge < PARTY && !calm && C.party !== false) {
      const R = Math.sqrt(W * W + H * H);
      g.lineWidth = Math.max(1.5, R / 400);
      for (let i = 0; i < 3; i++) {
        const u = partyAge / PARTY - i * 0.12;
        if (u <= 0 || u >= 1) continue;
        g.globalAlpha = 0.45 * (1 - u) * Math.min(1, u * 6);
        const c = vizBounceRgb([(col[0] + i * 50) % 360, 0.6, 0.65]);
        g.strokeStyle = "rgb(" + c.join() + ")";
        g.beginPath(); g.arc(S.px, S.py, u * R * 0.6, 0, Math.PI * 2); g.stroke();
      }
      g.globalAlpha = 1;
    }
    if (S.sparks.length) {
      const keep = [];
      for (const s of S.sparks) {
        s.life += dt; if (s.life >= s.end) continue;
        s.vx *= Math.pow(0.35, dt); s.vy = s.vy * Math.pow(0.35, dt) + 0.05 * Math.sqrt(W * H) * dt;
        s.x += s.vx * dt; s.y += s.vy * dt;
        const a = 1 - s.life / s.end;
        g.globalAlpha = 0.85 * a * a;
        const c = vizBounceRgb([s.hue, 0.7, 0.7]);
        g.fillStyle = "rgb(" + c.join() + ")";
        g.fillRect(s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
        keep.push(s);
      }
      S.sparks = keep; g.globalAlpha = 1;
    }
    const im = sprite(S.logo, lw, lh, rgb, S.logo === "storm" || S.logo === "win98mono" ? rgb2 : null);
    if (im) g.drawImage(im, Math.round(x) - 1, Math.round(y) - 1);
    S.stats = { logo: S.logo, x: x, y: y, w: lw, h: lh, dx: S.dx, dy: S.dy, sp: sp, hue: col[0], rgb: rgb, hits: S.hits, corners: S.corners,
      party: partyAge < PARTY, sparks: S.sparks.length, drawn: !!im, loud: S.loud };
  }
  // the next-shape buttons and the TV remote's up and down: the next logo (Take Turns: and its minute starts again)
  function step() {
    const v = wanted();
    if (v === "turns") swap(); else { S.held = after(S.logo || v); S.heldFor = v; S.logo = S.held; }
    newColour();
  }
  return { draw: draw, next: step, prev: step, stats: () => S.stats,
    _seed: (n) => { seed = n >>> 0; S.x = -1; S.hits = 0; S.corners = 0; S.sparks = []; S.party = -1; S.t = 0; S.logo = ""; S.held = ""; },
    _put: (x, y, dx, dy) => { S.x = x; S.y = y; S.dx = dx; S.dy = dy; } };
})();
