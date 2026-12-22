"use strict";
// Psalms (2026-11-26): a visualiser from Jesus and the Holy Bible, drawn by hand in code (no pictures, nobody's
// artwork). Six scenes, taking turns or one picked in its settings, the next-shape button going on to the next:
// - The Good Shepherd: Jesus himself on a hillside at golden hour, a lamb across his shoulders, his flock round
//   him, the low sun's rays behind him turning slowly; his halo glows with the bass and the beats.
// - Rose Window: a cathedral's rose window in the dark, each ring of its glass lit by its own part of the music
//   (the middle by the bass, the outer roundels by the treble), coloured light falling from it to the floor, dust
//   drifting in the beams.
// - The Star: a starry night over Bethlehem, the Star over the stable, its rays swelling with the bass, the stable
//   lit warm inside, the wise men on their camels going along the far hills.
// - A New Song: an illuminated page of Psalm 96 by candlelight, a gold initial O with David's harp in it, its gold
//   leaf glowing with the music and a sheen going over it on the beats; the chant notes on its staff rise and fall
//   with the music.
// - The Covenant: after the flood, storm clouds parting, the dove flying with the olive leaf, the rainbow's seven
//   colours each lit by its own part of the music (red the bass, violet the treble), the ark on the mountain.
// - He Is Risen: Easter sunrise, the stone rolled away and light coming from the empty tomb, the three crosses empty
//   on the far hill, lilies in the garden, the sun rising slowly as the scene goes on.
// A short verse from the King James Version (public domain) comes in with each scene for a few seconds (Verses in its
// settings). The music: each scene's light comes from its own parts of the spectrum, and the light swells softly on
// the beats (vizPsalmGlow: eased in and out over a second or two, never a flash; none with Reduce Motion). Louder, and
// what moves (the camels, the dove, the dust, the birds) goes a little quicker.
// Easy going on phones and TVs (the Vaporwave lesson, 3682384): everything that stands still is drawn once when its
// scene comes in (only that scene's pictures kept, at most 1600 pixels across, 2560 on a good PC, 960 on a TV), and a frame is a few
// dozen draws. Seeded: a new size redraws the same scene. 2D canvas only, so it runs wherever Bars does, the TVs
// included; written for their Chrome 63 (no ?. or ??, no catch without its (e)). vizscene.js hands it its frames.

const VIZ_PSALM_SCENES = [["shepherd", "The Good Shepherd"], ["rose", "Rose Window"], ["star", "The Star"], ["song", "A New Song"], ["bow", "The Covenant"], ["tomb", "He Is Risen"]];
const VIZ_PSALM_TURN = 180;                          // (seconds each scene shows, taking turns)
// each scene's verse (KJV) and where it's from; A New Song's page is its own verse
const VIZ_PSALM_VERSES = {
  shepherd: ["I am the good shepherd: the good shepherd giveth his life for the sheep.", "John 10:11"],
  rose: ["Thy word is a lamp unto my feet, and a light unto my path.", "Psalm 119:105"],
  star: ["When they saw the star, they rejoiced with exceeding great joy.", "Matthew 2:10"],
  bow: ["I do set my bow in the cloud, and it shall be for a token of a covenant.", "Genesis 9:13"],
  tomb: ["He is not here: for he is risen, as he said.", "Matthew 28:6"],
};
const VIZ_PSALM_PAGE = "SING unto the LORD a new song: sing unto the LORD, all the earth. Sing unto the LORD, bless his name; shew forth his salvation from day to day. Declare his glory among the heathen, his wonders among all people.";
// How much the light swells `age` ms after a beat (0..1): up over 150 ms, easing away over a second or two.
function vizPsalmGlow(age) {
  if (!(age >= 0) || age > 2500) return 0;
  if (age < 150) { const u = age / 150; return u * u * (3 - 2 * u); }
  return Math.exp(-(age - 150) / 450);
}

const VizPsalm = (() => {
  const TAU = Math.PI * 2, PI = Math.PI;
  const still = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const css = (c, a) => (a == null || a >= 1 ? "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")" : "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + Math.max(0, a).toFixed(3) + ")");
  const mix = (c, d, f) => [0, 1, 2].map((i) => Math.round(c[i] + (d[i] - c[i]) * f));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // the layout's random numbers, seeded (mulberry32): laid out again, the same
  let seed = 1;
  const Q = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const SERIF = '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif';
  const KEYS = VIZ_PSALM_SCENES.map((s) => s[0]);
  const band = (lv, a, b) => { if (!lv) return 0; let s = 0, n = 0; for (let i = a; i < b && i < lv.length; i++) { s += lv[i] || 0; n++; } return n ? s / n : 0; };
  // seven parts of the spectrum, low to high (the rainbow's colours, the window's rings)
  const BANDS = [[0, 3], [3, 6], [6, 10], [10, 16], [16, 24], [24, 36], [36, 56]];

  const S = { started: false, scene: 0, override: -1, overrideFor: "", visit: -1, visitFor: "", visitFrom: -1, turnT: 0, dipAt: -1e9, dipTo: -1, sceneT: 0, loud: 0, b: [0, 0, 0, 0, 0, 0, 0], notes: [],
    beatAt: -1e9, glow: 0, mt: 0, spd: 1, flap: 0, camel: 0, sheenAt: -1e9, maxPx: 0, builds: 0, last: null, cap: 0, draw: {} };
  for (let i = 0; i < 16; i++) S.notes.push(0);
  let W0 = 0, H0 = 0, lite0 = null, sc = 1, L = null, Lkey = "", cap = null, capKey = "";
  // (the size the pictures were made for (Wb, Hb, liteB), and when; when the size last changed)
  let Wb = 0, Hb = 0, liteB = null, builtAt = -1e9, sizedAt = -1e9;
  // Pictures that depend only on their own size, not on where things are on the screen (the Star and its rays, the
  // camels, the dove, the sun's rays): kept through a change of size while that's the same, made again only when it
  // isn't (2026-11-27, audit L29: every picture had been made again on any change of size). Only the showing scene's.
  let keep = {}, keepWas = {};
  const kept = (name, key, make) => { const k = name + "|" + key; return (keep[k] = keep[k] || keepWas[k] || make()); };

  function cnv(w, h) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    S.maxPx = Math.max(S.maxPx, c.width * c.height);
    return c;
  }
  // a picture drawn on in screen units: the box x0, y0, w, h of the screen, kept at k (sc) of the screen's pixels
  function layer(x0, y0, w, h, k) {
    k = k || sc;
    const c = cnv(w * k, h * k), x = c.getContext("2d");
    x.setTransform(c.width / w, 0, 0, c.height / h, -x0 * c.width / w, -y0 * c.height / h);
    return { c: c, x: x, x0: x0, y0: y0, w: w, h: h };
  }
  const put = (g, ly) => g.drawImage(ly.c, ly.x0, ly.y0, ly.w, ly.h);
  const glows = {};
  // the birds going over (The Empty Tomb, The Good Shepherd). On a weak device drawn on a small strip of their own, then
  // that put on the screen: thin lines straight onto it cost as glowAt says
  function flock(g, f, m, col) {
    const W = f.W, H = f.H, bs = m * 0.014, lw = Math.max(1, m * 0.003), at = [];
    let lo = H, hi = 0;
    for (const b of L.birds) {
      const bx = (((b.o + S.mt * 0.012 * b.sp) % 1.2) + 1.2) % 1.2 * W - W * 0.1, by = H * b.y + Math.sin(S.mt * 0.2 + b.ph) * H * 0.01, fl = f.calm ? 0.4 : Math.sin(f.t * 6 * b.sp + b.ph);
      at.push([bx, by, fl]); lo = Math.min(lo, by); hi = Math.max(hi, by);
    }
    let x = g, y0 = 0, h = 0, c = null;
    if (S.cheap && at.length) {
      y0 = Math.floor(lo - bs - lw); h = Math.ceil(hi + bs + lw) - y0;
      c = S.sky || (S.sky = cnv(W, h)); x = c.getContext("2d");
      if (c.width !== Math.round(W) || c.height < h) { c.width = Math.round(W); c.height = h; }
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); x.setTransform(1, 0, 0, 1, 0, -y0);
    }
    x.strokeStyle = col; x.lineWidth = lw; x.beginPath();
    for (const p of at) {
      const bx = p[0], by = p[1], fl = p[2];
      x.moveTo(bx - bs, by - bs * 0.4 * fl); x.quadraticCurveTo(bx - bs * 0.4, by - bs * 0.5 * fl - bs * 0.2, bx, by); x.quadraticCurveTo(bx + bs * 0.4, by - bs * 0.5 * fl - bs * 0.2, bx + bs, by - bs * 0.4 * fl);
    }
    x.stroke();
    if (c) g.drawImage(c, 0, y0);
  }
  // a soft round glow (one gradient, one fill)
  function glowAt(g, cx, cy, r, col, a) {
    if (!(a > 0.002) || !(r > 0)) return;
    if (S.cheap) {
      // (a weak device: the same glow from a small picture of it, one a colour, stretched to size, 2026-12-19. A shape
      // with a gradient in it has the browser smooth the edges of everything in the frame, which cost far more than the
      // glow itself)
      const key = col.join(); let c = glows[key];
      if (!c) {
        c = glows[key] = cnv(128, 128); const x = c.getContext("2d"), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
        gr.addColorStop(0, css(col, 1)); gr.addColorStop(0.45, css(col, 0.4)); gr.addColorStop(1, css(col, 0));
        x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
      }
      const was = g.globalAlpha; g.globalAlpha = was * Math.min(1, a); g.drawImage(c, cx - r, cy - r, r * 2, r * 2); g.globalAlpha = was;
      return;
    }
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    gr.addColorStop(0, css(col, a)); gr.addColorStop(0.45, css(col, a * 0.4)); gr.addColorStop(1, css(col, 0));
    g.fillStyle = gr; g.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  const grad = (x, x0, y0, x1, y1, stops) => { const gr = x.createLinearGradient(x0, y0, x1, y1); for (const s of stops) gr.addColorStop(s[0], s[1]); return gr; };
  const tw = (x, s, fs) => { const m = x.measureText ? x.measureText(s) : null; return m && m.width > 0 ? m.width : s.length * fs * 0.5; };

  // ======== Rose Window
  const RC = { gold: "#e3a823", ruby: "#b5132f", blue: "#1d43b0", green: "#1f8a4c", violet: "#6b2d93", sky: "#2b8fc0" };
  function roseGeo(W, H) { const port = H > W * 1.15, R = port ? W * 0.42 : Math.min(W * 0.3, H * 0.31); return { port: port, R: R, cx: W / 2, cy: port ? H * 0.41 : H * 0.49, fy: port ? H * 0.8 : H * 0.86 }; }
  // a petal of glass: straight sides out from the ring inside it, a round end
  function petal(x, cx, cy, ri, rm, am, hw) {
    const px = cx + Math.cos(am) * rm, py = cy + Math.sin(am) * rm, rc = rm * Math.sin(hw);
    x.moveTo(cx + Math.cos(am - hw) * ri, cy + Math.sin(am - hw) * ri);
    x.lineTo(px + Math.cos(am - PI / 2) * rc, py + Math.sin(am - PI / 2) * rc);
    x.arc(px, py, rc, am - PI / 2, am + PI / 2);
    x.lineTo(cx + Math.cos(am + hw) * ri, cy + Math.sin(am + hw) * ri);
    x.arc(cx, cy, ri, am + hw, am - hw, true);
    x.closePath();
  }
  // the window's panes, each in one of five groups lit together: 0 the middle (bass), 1 and 2 the inner petals,
  // 3 the outer petals, 4 the roundels round the edge (treble)
  function roseCells(G) {
    const R = G.R, cx = G.cx, cy = G.cy, r0 = R * 0.2, r1 = R * 0.56, r2 = R * 0.84, cells = [];
    const P = (a, r) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    cells.push({ g: 0, col: RC.gold, at: [cx, cy], path: (x) => x.arc(cx, cy, r0, 0, TAU) });
    const hw1 = PI / 12 * 0.8, rm1 = r1 / (1 + Math.sin(hw1));
    for (let i = 0; i < 12; i++) {
      const am = i / 12 * TAU - PI / 2, q = P(am, rm1), rc = rm1 * Math.sin(hw1) * 0.5;
      cells.push({ g: 1 + (i % 2), col: i % 2 ? RC.blue : RC.ruby, at: P(am, (r0 + r1) / 2), path: (x) => petal(x, cx, cy, r0 * 1.12, rm1, am, hw1) });
      cells.push({ g: 1 + (i % 2), col: i % 2 ? RC.gold : RC.green, at: q, path: (x) => x.arc(q[0], q[1], rc, 0, TAU) });
    }
    const hw2 = PI / 24 * 0.78, rm2 = r2 / (1 + Math.sin(hw2)), cols2 = [RC.green, RC.violet, RC.gold, RC.sky];
    for (let i = 0; i < 24; i++) { const am = (i + 0.5) / 24 * TAU - PI / 2; cells.push({ g: 3, col: cols2[i % 4], at: P(am, (r1 + r2) / 2), path: (x) => petal(x, cx, cy, r1 * 1.06, rm2, am, hw2) }); }
    for (let i = 0; i < 24; i++) { const a = i / 24 * TAU - PI / 2, q = P(a, R * 0.925); cells.push({ g: 4, col: [RC.ruby, RC.blue, RC.gold][i % 3], at: q, path: (x) => x.arc(q[0], q[1], R * 0.048, 0, TAU) }); }
    return cells;
  }
  function glass(x, c, bright, R) {
    x.beginPath(); c.path(x);
    const col = hex(c.col);
    if (bright) {
      const gr = x.createRadialGradient(c.at[0], c.at[1], 0, c.at[0], c.at[1], R * 0.17);
      gr.addColorStop(0, css(mix(col, [255, 250, 230], 0.6))); gr.addColorStop(1, css(mix(col, [255, 255, 255], 0.1)));
      x.fillStyle = gr;
    } else x.fillStyle = css(mix(col, [8, 6, 10], 0.7));
    x.fill();
    x.strokeStyle = "#0c0a09"; x.lineWidth = R * 0.016; x.stroke();
  }
  // the cross in the middle pane
  function roseCross(x, G, bright) {
    const R = G.R, a = R * 0.13, b = R * 0.035;
    x.fillStyle = bright ? "#ff5a63" : "#3d0a12";
    x.fillRect(G.cx - b, G.cy - a, b * 2, a * 2); x.fillRect(G.cx - a, G.cy - b, a * 2, b * 2);
    x.strokeStyle = "#0c0a09"; x.lineWidth = R * 0.012; x.strokeRect(G.cx - b, G.cy - a, b * 2, a * 2); x.strokeRect(G.cx - a, G.cy - b, a * 2, b * 2);
  }
  function buildRose(W, H, f) {
    const G = roseGeo(W, H), R = G.R, cx = G.cx, cy = G.cy, base = layer(0, 0, W, H), x = base.x;
    x.fillStyle = grad(x, 0, 0, 0, H, [[0, "#1a1511"], [0.6, "#110d0b"], [1, "#070605"]]); x.fillRect(0, 0, W, H);
    // the stone: courses of blocks, each a little different
    const rh = Math.max(8, R * 0.2), bw = rh * 2.2, lw = Math.max(1, R * 0.007);
    for (let y = 0, row = 0; y < G.fy; y += rh, row++) {
      for (let bx = -((row % 2) * bw / 2); bx < W; bx += bw) {
        const v = Q();
        x.fillStyle = v < 0.5 ? "rgba(0,0,0," + (0.25 * v).toFixed(3) + ")" : "rgba(255,230,190," + (0.03 * (v - 0.5)).toFixed(3) + ")";
        x.fillRect(bx, y, bw, Math.min(rh, G.fy - y));
        x.fillStyle = "rgba(0,0,0,0.5)"; x.fillRect(bx, y, lw, Math.min(rh, G.fy - y)); x.fillRect(bx, y, bw, lw);
        x.fillStyle = "rgba(255,235,200,0.04)"; x.fillRect(bx + lw, y + lw, bw - lw, lw);
      }
    }
    // pillars at the sides (wide screens)
    if (!G.port) for (const s of [0, 1]) {
      const px = s ? W * 0.925 : 0, pw = W * 0.075;
      x.fillStyle = grad(x, px, 0, px + pw, 0, s ? [[0, "#0a0807"], [0.3, "#1e1813"], [1, "#0b0908"]] : [[0, "#0b0908"], [0.7, "#1e1813"], [1, "#0a0807"]]);
      x.fillRect(px, 0, pw, G.fy);
    }
    // the floor: flagstones going away
    x.fillStyle = grad(x, 0, G.fy, 0, H, [[0, "#0e0b09"], [1, "#050403"]]); x.fillRect(0, G.fy, W, H - G.fy);
    x.strokeStyle = "rgba(0,0,0,0.6)"; x.lineWidth = lw;
    x.beginPath();
    for (let k = 1; k < 7; k++) { const y = G.fy + (H - G.fy) * Math.pow(k / 7, 1.6); x.moveTo(0, y); x.lineTo(W, y); }
    const vy = G.fy - (H - G.fy) * 1.6;
    for (let i = -10; i <= 10; i++) { const bx = cx + i * W * 0.14; x.moveTo(cx + (bx - cx) * (G.fy - vy) / (H - vy), G.fy); x.lineTo(bx, H); }
    x.stroke();
    x.fillStyle = "rgba(255,230,190,0.05)"; x.fillRect(0, G.fy, W, lw);
    // the window: its moulding, the stone between the panes, the panes unlit
    const ring = x.createRadialGradient(cx, cy, R * 0.98, cx, cy, R * 1.16);
    ring.addColorStop(0, "#1a1511"); ring.addColorStop(0.35, "#4a4037"); ring.addColorStop(1, "#15110e");
    x.beginPath(); x.arc(cx, cy, R * 1.07, 0, TAU); x.strokeStyle = ring; x.lineWidth = R * 0.15; x.stroke();
    x.beginPath(); x.arc(cx, cy, R * 1.0, 0, TAU); x.fillStyle = "#2b241f"; x.fill();
    const cells = roseCells(G);
    for (const c of cells) glass(x, c, false, R);
    roseCross(x, G, false);
    x.strokeStyle = "#3a312a"; x.lineWidth = R * 0.022;
    for (const r of [R * 0.205, R * 0.585, R * 0.865, R * 0.995]) { x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.stroke(); }
    // the panes lit, a picture for each group
    const box = R * 1.02, spr = [];
    for (let gi = 0; gi < 5; gi++) {
      const s = layer(cx - box, cy - box, box * 2, box * 2);
      for (const c of cells) if (c.g === gi) glass(s.x, c, true, R);
      if (gi === 0) roseCross(s.x, G, true);
      spr.push(s);
    }
    // the dust in the beams
    const motes = [], n = f.lite ? 14 : 26;
    for (let i = 0; i < n; i++) motes.push({ u: Q(), v: Q() * 2 - 1, ph: Q() * TAU, sp: 0.5 + Q(), s: 0.7 + Q() * 0.8 });
    return { G: G, base: base, spr: spr, motes: motes, px: G.port ? cx + R * 0.6 : cx + R * 1.5, py: G.port ? H * 0.93 : H * 0.95 };
  }
  function drawRose(g, f) {
    const G = L.G, R = G.R, cx = G.cx, cy = G.cy;
    put(g, L.base);
    const lv = [S.b[0] * 0.7 + S.b[1] * 0.3, S.b[2], S.b[3], S.b[4], (S.b[5] + S.b[6]) / 2];
    const cloud = f.calm ? 0.9 : 0.82 + 0.18 * Math.sin(f.t * 0.13) * Math.sin(f.t * 0.071 + 1);   // (clouds passing outside)
    const lit = [];
    for (let gi = 0; gi < 5; gi++) { const a = clamp((0.28 + 0.72 * Math.min(1, lv[gi] * 1.25) + 0.18 * S.glow) * cloud, 0, 1); lit.push(+a.toFixed(3)); g.globalAlpha = a; put(g, L.spr[gi]); }
    g.globalAlpha = 1;
    g.globalCompositeOperation = "lighter";
    glowAt(g, cx, cy, R * 1.55, [255, 214, 150], (0.04 + 0.1 * S.loud + 0.07 * S.glow) * cloud);
    // the beams: ruby, sapphire and gold light falling to the floor
    const px = L.px, py = L.py, dx = px - cx, dy = py - cy, dl = Math.hypot(dx, dy) || 1, nx = -dy / dl, ny = dx / dl;
    const cols = [[255, 70, 90], [80, 120, 255], [255, 200, 90]], lvl = [lv[1], lv[2], lv[0]], beams = [];
    for (let k = 0; k < 3; k++) {
      const a0 = R * (-0.72 + 0.48 * k), a1 = a0 + R * 0.48, b0 = a0 * 1.5, b1 = a1 * 1.5, al = (0.03 + 0.1 * lvl[k] + 0.04 * S.glow) * cloud;
      beams.push(+al.toFixed(3));
      const gr = g.createLinearGradient(cx, cy, px, py);
      gr.addColorStop(0, css(cols[k], al * 0.3)); gr.addColorStop(0.3, css(cols[k], al)); gr.addColorStop(1, css(cols[k], al * 0.45));
      g.fillStyle = gr; g.beginPath();
      g.moveTo(cx + nx * a0, cy + ny * a0); g.lineTo(cx + nx * a1, cy + ny * a1); g.lineTo(px + nx * b1, py + ny * b1 * 0.35); g.lineTo(px + nx * b0, py + ny * b0 * 0.35); g.closePath(); g.fill();
      // where it falls
      g.save(); g.translate(px + nx * (b0 + b1) / 2, py + ny * (b0 + b1) / 2 * 0.35); g.scale(1, 0.3);
      glowAt(g, 0, 0, R * 0.6, cols[k], al * 2); g.restore();
    }
    // the dust drifting in them
    g.fillStyle = "#fff1d2";
    const ms = Math.max(1, 1.5 * (f.dpr || 1));
    for (const m of L.motes) {
      if (!f.calm) { m.u += f.dt * 0.01 * m.sp * S.spd; if (m.u > 1) m.u -= 1; }
      const u = 0.2 + 0.8 * m.u, w = R * 0.72 * (1 + 0.5 * u) * (m.v + 0.06 * Math.sin(f.t * 0.4 * m.sp + m.ph));
      g.globalAlpha = clamp((0.3 + 0.3 * Math.sin(f.t * m.sp + m.ph)) * (0.5 + S.loud) * cloud, 0, 0.85);
      g.fillRect(cx + dx * u + nx * w, cy + dy * u + ny * w * (1 - 0.65 * u), ms * m.s, ms * m.s);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    S.draw = { lit: lit, beams: beams };
  }

  // ======== The Star (Bethlehem)
  function starGeo(W, H) { const port = H > W * 1.15, m = Math.min(W, H); return { port: port, m: m, hz: H * (port ? 0.74 : 0.72), sx: W * (port ? 0.62 : 0.66), sy: H * (port ? 0.16 : 0.17) }; }
  const farY = (G, W, H, x) => G.hz - H * 0.045 - H * 0.028 * Math.sin(x / W * 5 + 1) - H * 0.016 * Math.sin(x / W * 13 + 2);
  const nearY = (G, W, H, x) => G.hz + H * 0.035 - H * 0.12 * Math.exp(-Math.pow((x / W - 0.2) / 0.17, 2)) - H * 0.012 * Math.sin(x / W * 7);
  // a ray of light: a long thin diamond from the middle, fading to its tip
  function ray(x, a, len, w0, a0) {
    const c = Math.cos(a), s = Math.sin(a), gr = x.createLinearGradient(0, 0, c * len, s * len);
    gr.addColorStop(0, "rgba(255,255,255," + a0 + ")"); gr.addColorStop(0.35, "rgba(220,232,255," + (a0 * 0.45).toFixed(3) + ")"); gr.addColorStop(1, "rgba(200,220,255,0)");
    x.fillStyle = gr; x.beginPath();
    x.moveTo(-c * w0, -s * w0); x.lineTo(-s * w0, c * w0); x.lineTo(c * len, s * len); x.lineTo(s * w0, -c * w0); x.closePath(); x.fill();
  }
  // a hooded figure kneeling or standing, a silhouette
  function figure(x, gx, gy, h, col, facing) {
    x.fillStyle = col; x.beginPath();
    x.moveTo(gx - h * 0.3, gy);
    x.bezierCurveTo(gx - h * 0.28, gy - h * 0.5, gx - h * 0.16, gy - h * 0.8, gx + facing * h * 0.02, gy - h * 0.8);
    x.bezierCurveTo(gx + h * 0.18, gy - h * 0.8, gx + h * 0.28, gy - h * 0.5, gx + h * 0.3, gy);
    x.closePath(); x.fill();
    x.beginPath(); x.arc(gx + facing * h * 0.07, gy - h * 0.86, h * 0.13, 0, TAU); x.fill();
  }
  function palmTree(x, bx, by, h, lean, col) {
    x.strokeStyle = col; x.fillStyle = col; x.lineCap = "round";
    const tx = bx + lean * h, ty = by - h;
    x.lineWidth = h * 0.05; x.beginPath(); x.moveTo(bx, by); x.quadraticCurveTo(bx + lean * h * 0.2, by - h * 0.6, tx, ty); x.stroke();
    x.lineWidth = h * 0.035;
    for (let k = 0; k < 7; k++) {
      const a = -PI / 2 + (k - 3) * 0.55, l = h * (0.42 + 0.06 * (k % 2));
      x.beginPath(); x.moveTo(tx, ty); x.quadraticCurveTo(tx + Math.cos(a) * l * 0.7, ty + Math.sin(a) * l * 0.7 - h * 0.08, tx + Math.cos(a) * l, ty + Math.sin(a) * l + l * 0.45); x.stroke();
    }
    x.lineCap = "butt";
  }
  // a wise man on his camel, walking (frame 0..3: where its legs are), facing right; u: its length
  function camel(x, u, fr) {
    const col = "#04071a", ph = fr / 4 * TAU;
    x.fillStyle = col; x.strokeStyle = col; x.lineCap = "round";
    x.lineWidth = u * 0.055;
    const legs = [[0.36, 0], [0.47, PI], [0.78, PI * 0.5], [0.89, PI * 1.5]];
    for (const l of legs) { const sw = Math.sin(ph + l[1]) * u * 0.07; x.beginPath(); x.moveTo(l[0] * u, 0.7 * u); x.quadraticCurveTo(l[0] * u + sw * 0.4, 0.95 * u, l[0] * u + sw, 1.18 * u); x.stroke(); }
    x.beginPath(); x.ellipse(0.62 * u, 0.66 * u, 0.32 * u, 0.13 * u, 0, 0, TAU); x.fill();
    x.beginPath(); x.ellipse(0.56 * u, 0.53 * u, 0.17 * u, 0.12 * u, 0, 0, TAU); x.fill();
    x.lineWidth = u * 0.09; x.beginPath(); x.moveTo(0.88 * u, 0.62 * u); x.quadraticCurveTo(1.08 * u, 0.66 * u, 1.12 * u, 0.42 * u); x.stroke();
    x.beginPath(); x.ellipse(1.18 * u, 0.4 * u, 0.085 * u, 0.045 * u, 0.15, 0, TAU); x.fill();
    x.lineWidth = u * 0.03; x.beginPath(); x.moveTo(0.31 * u, 0.62 * u); x.quadraticCurveTo(0.24 * u, 0.7 * u, 0.26 * u, 0.82 * u); x.stroke();
    // the rider: robe, head, crown, a gift held before him
    x.beginPath(); x.moveTo(0.46 * u, 0.5 * u); x.lineTo(0.52 * u, 0.22 * u); x.lineTo(0.64 * u, 0.22 * u); x.lineTo(0.72 * u, 0.56 * u); x.closePath(); x.fill();
    x.beginPath(); x.arc(0.58 * u, 0.17 * u, 0.05 * u, 0, TAU); x.fill();
    x.beginPath(); x.moveTo(0.535 * u, 0.13 * u); x.lineTo(0.54 * u, 0.06 * u); x.lineTo(0.56 * u, 0.1 * u); x.lineTo(0.58 * u, 0.04 * u); x.lineTo(0.6 * u, 0.1 * u); x.lineTo(0.62 * u, 0.06 * u); x.lineTo(0.625 * u, 0.13 * u); x.closePath(); x.fill();
    x.fillRect(0.66 * u, 0.3 * u, 0.06 * u, 0.05 * u);
    x.lineCap = "butt";
  }
  function buildStar(W, H, f) {
    const G = starGeo(W, H), m = G.m, base = layer(0, 0, W, H), x = base.x, dp = f.dpr || 1;
    x.fillStyle = grad(x, 0, 0, 0, G.hz, [[0, "#02030f"], [0.45, "#060e36"], [0.8, "#14215a"], [1, "#2b3a72"]]); x.fillRect(0, 0, W, H);
    // the Milky Way: a soft band of faint stars
    x.save(); x.lineCap = "round"; x.strokeStyle = "rgba(120,140,220,0.05)"; x.lineWidth = m * 0.28;
    x.beginPath(); x.moveTo(-W * 0.1, H * 0.06); x.lineTo(W * 1.1, H * 0.55); x.stroke(); x.restore();
    const ax = W * 1.2, ay = H * 0.49, al = Math.hypot(ax, ay);
    for (let i = 0, n = f.lite ? 350 : 700; i < n; i++) {
      const u = Q(), sp = (Q() + Q() + Q() - 1.5) * m * 0.09, px = -W * 0.1 + ax * u - ay / al * sp, py = H * 0.06 + ay * u + ax / al * sp;
      if (py > G.hz) continue;
      x.fillStyle = "rgba(220,228,255," + (0.05 + Q() * 0.18).toFixed(3) + ")"; x.fillRect(px, py, dp * (0.6 + Q() * 0.7), dp * (0.6 + Q() * 0.7));
    }
    // the stars, and the brightest kept apart to twinkle
    const tw = [];
    for (let i = 0, n = f.lite ? 140 : 240; i < n; i++) {
      const px = Q() * W, py = Q() * Q() * G.hz * 0.95, b = Q();
      if (b > 0.93 && tw.length < 16) { tw.push({ x: px, y: py, ph: Q() * TAU, sp: 0.6 + Q() * 1.6, big: tw.length < 6 }); continue; }
      x.fillStyle = "rgba(255,255,255," + (0.2 + b * 0.6).toFixed(3) + ")"; const s = dp * (b > 0.75 ? 1.6 : 1); x.fillRect(px, py, s, s);
    }
    // the far hills
    x.fillStyle = "#0a1130"; x.beginPath(); x.moveTo(0, H);
    for (let i = 0; i <= 60; i++) { const px = i / 60 * W; x.lineTo(px, farY(G, W, H, px)); }
    x.lineTo(W, H); x.closePath(); x.fill();
    // nearer: the hill with the town, the stable under the Star, palms, sheep
    const fore = layer(0, 0, W, H), y = fore.x;
    y.fillStyle = "#04060f"; y.beginPath(); y.moveTo(0, H);
    for (let i = 0; i <= 60; i++) { const px = i / 60 * W; y.lineTo(px, nearY(G, W, H, px)); }
    y.lineTo(W, H); y.closePath(); y.fill();
    const houses = [];
    for (let i = 0; i < 16; i++) houses.push({ x: W * (0.04 + 0.32 * Q()), w: m * (0.035 + 0.03 * Q()), h: m * (0.03 + 0.03 * Q()), dome: Q() < 0.25, win: Q(), tall: i === 5 });
    houses.sort((a, b) => nearY(G, W, H, a.x) - nearY(G, W, H, b.x));
    const lights = [];
    for (const hs of houses) {
      const gy = nearY(G, W, H, hs.x + hs.w / 2) + m * 0.012, hh = hs.tall ? hs.h * 2.2 : hs.h, top = gy - hh;
      y.fillStyle = "#070a1a"; y.fillRect(hs.x, top, hs.w, hh + m * 0.02);
      y.fillStyle = "#0d1228"; y.fillRect(hs.x, top, hs.w, Math.max(1, m * 0.003));
      if (hs.dome) { y.fillStyle = "#070a1a"; y.beginPath(); y.arc(hs.x + hs.w / 2, top, hs.w * 0.32, PI, TAU); y.fill(); }
      if (hs.win < 0.75) { const ws = Math.max(dp, hs.w * 0.14); lights.push([hs.x + hs.w * (0.25 + 0.4 * (hs.win > 0.4 ? 1 : 0)), top + hh * 0.35, ws]); }
    }
    y.globalCompositeOperation = "lighter";
    for (const l of lights) glowAt(y, l[0] + l[2] / 2, l[1] + l[2] / 2, l[2] * 5, [255, 170, 80], 0.3);
    y.globalCompositeOperation = "source-over"; y.fillStyle = "#ffc066";
    for (const l of lights) y.fillRect(l[0], l[1], l[2], l[2] * 1.3);
    // the stable: warm inside, the manger, Mary and Joseph kneeling
    const sw = m * 0.2, sh = m * 0.11, gx = G.sx, gy = nearY(G, W, H, gx) + m * 0.02;
    y.fillStyle = grad(y, 0, gy - sh, 0, gy, [[0, "#3c2410"], [1, "#6a3f16"]]); y.fillRect(gx - sw * 0.5, gy - sh * 0.82, sw, sh * 0.82);
    y.globalCompositeOperation = "lighter"; glowAt(y, gx, gy - sh * 0.25, sw * 0.75, [255, 190, 110], 0.55); y.globalCompositeOperation = "source-over";
    y.fillStyle = "#0b0704";
    for (const p of [-0.5, -0.02, 0.48]) y.fillRect(gx + p * sw, gy - sh * 0.85, sw * 0.035, sh * 0.85);
    y.beginPath(); y.moveTo(gx - sw * 0.66, gy - sh * 0.74); y.lineTo(gx - sw * 0.1, gy - sh * 1.12); y.lineTo(gx + sw * 0.66, gy - sh * 0.8); y.lineTo(gx + sw * 0.62, gy - sh * 0.7); y.lineTo(gx - sw * 0.1, gy - sh * 0.98); y.lineTo(gx - sw * 0.62, gy - sh * 0.66); y.closePath(); y.fill();
    y.fillStyle = "#4a2e12"; y.beginPath(); y.moveTo(gx - sw * 0.12, gy - sh * 0.24); y.lineTo(gx + sw * 0.12, gy - sh * 0.24); y.lineTo(gx + sw * 0.08, gy); y.lineTo(gx - sw * 0.08, gy); y.closePath(); y.fill();
    y.fillStyle = "#f0c068"; y.fillRect(gx - sw * 0.11, gy - sh * 0.28, sw * 0.22, sh * 0.05);
    y.globalCompositeOperation = "lighter"; glowAt(y, gx, gy - sh * 0.28, sw * 0.22, [255, 240, 200], 0.7); y.globalCompositeOperation = "source-over";
    figure(y, gx - sw * 0.27, gy, sh * 0.5, "#16204a", 1);
    figure(y, gx + sw * 0.28, gy, sh * 0.62, "#1f150b", -1);
    y.strokeStyle = "#1f150b"; y.lineWidth = Math.max(dp, sh * 0.03); y.beginPath(); y.moveTo(gx + sw * 0.38, gy); y.lineTo(gx + sw * 0.36, gy - sh * 0.7); y.stroke();
    y.fillStyle = "#04060f"; y.fillRect(gx - sw * 0.7, gy, sw * 1.4, H - gy);
    palmTree(y, gx - sw * 0.75, gy + m * 0.005, m * 0.2, -0.12, "#03050d");
    palmTree(y, gx + sw * 0.85, gy + m * 0.01, m * 0.15, 0.15, "#03050d");
    for (let i = 0; i < 5; i++) {
      const sx = W * (G.port ? 0.12 : 0.42) + i * m * 0.06 + Q() * m * 0.03, sy = H * (G.port ? 0.88 : 0.9) + Q() * H * 0.04, s = m * 0.022;
      y.fillStyle = "#15130f"; y.fillRect(sx - s * 0.55, sy + s * 0.3, s * 0.14, s * 0.6); y.fillRect(sx + s * 0.4, sy + s * 0.3, s * 0.14, s * 0.6);
      y.fillStyle = "#6f6c66";
      for (const b of [[-0.5, 0.05, 0.45], [0, -0.15, 0.55], [0.45, 0.05, 0.45], [-0.15, 0.2, 0.5], [0.25, 0.2, 0.45]]) { y.beginPath(); y.arc(sx + b[0] * s, sy + b[1] * s, b[2] * s, 0, TAU); y.fill(); }
      y.fillStyle = "rgba(200,205,225,0.35)"; y.beginPath(); y.arc(sx - s * 0.05, sy - s * 0.3, s * 0.4, PI, TAU); y.fill();
      y.fillStyle = "#1a1813"; y.beginPath(); y.ellipse(sx + s * 0.95, sy - s * 0.15, s * 0.3, s * 0.22, 0.3, 0, TAU); y.fill();
    }
    // the Star's pictures: its four long rays and core, and the shorter rays between (turning very slowly)
    const RS = m * 0.55, k = Math.min(1, (f.lite ? 256 : 400) / (RS * 2));
    const st = kept("star", RS + "," + k, () => {
      const st = layer(-RS, -RS, RS * 2, RS * 2, k);
      ray(st.x, PI / 2, RS, RS * 0.022, 0.95); ray(st.x, -PI / 2, RS * 0.45, RS * 0.02, 0.9); ray(st.x, 0, RS * 0.55, RS * 0.02, 0.9); ray(st.x, PI, RS * 0.55, RS * 0.02, 0.9);
      glowAt(st.x, 0, 0, RS * 0.07, [255, 255, 255], 1); glowAt(st.x, 0, 0, RS * 0.16, [200, 220, 255], 0.5);
      return st;
    });
    const sd = kept("between", RS + "," + k, () => {
      const sd = layer(-RS, -RS, RS * 2, RS * 2, k);
      for (let i = 0; i < 4; i++) ray(sd.x, PI / 4 + i * PI / 2, RS * 0.22, RS * 0.012, 0.7);
      for (let i = 0; i < 8; i++) ray(sd.x, PI / 8 + i * PI / 4, RS * 0.11, RS * 0.008, 0.5);
      return sd;
    });
    // the camels, walking
    const u = m * 0.075, cams = kept("camels", u + "," + Math.max(sc, 1), () => {
      const cams = [];
      for (let fr = 0; fr < 4; fr++) { const c = layer(0, 0, u * 1.35, u * 1.25, Math.max(sc, 1)); camel(c.x, u, fr); cams.push(c); }
      return cams;
    });
    seed = 4242;
    return { G: G, base: base, fore: fore, tw: tw, st: st, sd: sd, RS: RS, cams: cams, u: u, gx: gx, gy: gy, sw: sw, sh: sh };
  }
  function drawStar(g, f) {
    const G = L.G, W = f.W, H = f.H, m = G.m, dp = f.dpr || 1;
    put(g, L.base);
    // the twinkling stars
    g.fillStyle = "#ffffff";
    for (const s of L.tw) {
      const a = f.calm ? 0.8 : 0.55 + 0.45 * Math.sin(f.t * s.sp + s.ph), z = dp * (s.big ? 2 : 1.5);
      g.globalAlpha = a; g.fillRect(s.x - z / 2, s.y - z / 2, z, z);
      if (s.big) { g.globalAlpha = a * 0.45; g.fillRect(s.x - z * 2, s.y - dp * 0.4, z * 4, dp * 0.8); g.fillRect(s.x - dp * 0.4, s.y - z * 2, dp * 0.8, z * 4); }
    }
    g.globalAlpha = 1;
    // the Star, swelling with the bass; its light falling on the stable
    const bass = S.b[0] * 0.6 + S.b[1] * 0.4, p = 0.92 + 0.14 * bass + 0.07 * S.glow, RS = L.RS;
    g.globalCompositeOperation = "lighter";
    glowAt(g, G.sx, G.sy, m * (0.2 + 0.07 * bass + 0.05 * S.glow), [180, 200, 255], 0.16 + 0.12 * S.loud + 0.06 * S.glow);
    const bw = L.sw * 0.7, gr = g.createLinearGradient(0, G.sy, 0, L.gy), ba = 0.05 + 0.05 * S.loud + 0.03 * S.glow;
    gr.addColorStop(0, css([220, 230, 255], ba)); gr.addColorStop(1, css([255, 230, 180], ba * 0.6));
    g.fillStyle = gr; g.beginPath(); g.moveTo(G.sx - m * 0.008, G.sy); g.lineTo(G.sx + m * 0.008, G.sy); g.lineTo(L.gx + bw, L.gy - L.sh); g.lineTo(L.gx - bw, L.gy - L.sh); g.closePath(); g.fill();
    g.globalAlpha = clamp(0.82 + 0.18 * S.loud, 0, 1);
    g.drawImage(L.st.c, G.sx - RS * p, G.sy - RS * p, RS * 2 * p, RS * 2 * p);
    g.save(); g.translate(G.sx, G.sy); g.rotate(f.calm ? 0 : S.mt * 0.03);
    g.drawImage(L.sd.c, -RS * p, -RS * p, RS * 2 * p, RS * 2 * p); g.restore();
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    // the wise men on the far hills, going towards it
    const u = L.u, span = W + u * 6;
    S.camel += f.dt * W * 0.006 * S.spd;
    const xs = [];
    for (let i = 0; i < 3; i++) {
      const cx = ((S.camel + i * u * 1.55) % span) - u * 3, ph = cx / (u * 0.22), fr = ((Math.floor(ph) % 4) + 4) % 4;
      const cy = farY(G, W, H, cx + u * 0.6) - u * 1.18 + (f.calm ? 0 : Math.sin(ph * PI / 2) * u * 0.012);
      xs.push(Math.round(cx));
      put(g, { c: L.cams[fr].c, x0: cx, y0: cy, w: u * 1.35, h: u * 1.25 });
    }
    put(g, L.fore);
    // the stable's light, with the music
    g.globalCompositeOperation = "lighter";
    glowAt(g, L.gx, L.gy - L.sh * 0.3, L.sw * 0.9, [255, 190, 110], 0.08 + 0.14 * S.loud + 0.08 * S.glow);
    g.globalCompositeOperation = "source-over";
    S.draw = { star: +p.toFixed(3), light: +(0.16 + 0.12 * S.loud + 0.06 * S.glow + 0.08 + 0.14 * S.loud + 0.08 * S.glow).toFixed(3), camels: xs };
  }

  // ======== A New Song (the illuminated page)
  function songGeo(W, H) {
    const port = H > W * 1.15;
    let pw, ph;
    if (port) { pw = W * 0.86; ph = Math.min(H * 0.68, pw * 1.38); } else { ph = H * 0.86; pw = Math.min(W * 0.5, ph * 0.74); }
    const px = W / 2 - pw / 2, py = (port ? H * 0.44 : H * 0.47) - ph / 2;
    const ch = port ? H * 0.2 : H * 0.38, cw = ch * (port ? 0.2 : 0.17);
    const cand = port ? [[W * 0.1, H * 0.985], [W * 0.9, H * 0.985]] : [[px - W * 0.1, H * 0.97], [px + pw + W * 0.1, H * 0.97]];
    return { port: port, px: px, py: py, pw: pw, ph: ph, ch: ch, cw: cw, cand: cand };
  }
  // the gold of the page: the initial's frame and its O, the harp in it, the corners, the dots along the vines
  function goldShapes(x, P, bright) {
    x.fillStyle = bright ? grad(x, P.px, P.py, P.px + P.pw, P.py + P.ph, [[0, "#fff0b0"], [0.3, "#e7b442"], [0.55, "#fff6cc"], [0.8, "#d29a26"], [1, "#fff0b0"]]) : "#8c6a2c";
    x.strokeStyle = x.fillStyle;
    const ib = P.ib, ix = P.ix, iy = P.iy, oc = [ix + ib / 2, iy + ib / 2], r = ib * 0.33;
    x.lineWidth = ib * 0.06; x.strokeRect(ix, iy, ib, ib);
    x.lineWidth = ib * 0.12; x.beginPath(); x.arc(oc[0], oc[1], r, 0, TAU); x.stroke();
    // David's harp in the O
    x.lineWidth = ib * 0.035; x.lineCap = "round";
    const hx = oc[0] - r * 0.32, top = oc[1] - r * 0.48, bot = oc[1] + r * 0.46, tip = [oc[0] + r * 0.38, oc[1] - r * 0.08];
    x.beginPath(); x.moveTo(hx, bot); x.lineTo(hx, top); x.quadraticCurveTo(oc[0] + r * 0.05, oc[1] - r * 0.72, tip[0], tip[1]); x.lineTo(hx, bot); x.stroke();
    x.lineWidth = ib * 0.012; x.beginPath();
    for (let s = 1; s <= 5; s++) { const u = s / 6, sx = hx + (tip[0] - hx) * u, sy0 = top + (tip[1] - top) * u - r * 0.16 * Math.sin(u * PI), sy1 = bot + (tip[1] - bot) * u; x.moveTo(sx, sy0); x.lineTo(sx, sy1); }
    x.stroke(); x.lineCap = "butt";
    for (const c of P.corners) x.fillRect(c[0] - P.fs * 0.4, c[1] - P.fs * 0.4, P.fs * 0.8, P.fs * 0.8);
    for (const d of P.dots) { x.beginPath(); x.arc(d[0], d[1], P.fs * 0.17, 0, TAU); x.fill(); }
    x.fillRect(P.px + P.pw * 0.32, P.hy + P.fs * 0.45, P.pw * 0.36, Math.max(1, P.fs * 0.07));
  }
  function buildSong(W, H, f) {
    const P = songGeo(W, H), base = layer(0, 0, W, H), x = base.x, px = P.px, py = P.py, pw = P.pw, ph = P.ph;
    // the desk
    x.fillStyle = grad(x, 0, 0, 0, H, [[0, "#140b06"], [1, "#070402"]]); x.fillRect(0, 0, W, H);
    x.strokeStyle = "rgba(90,50,20,0.12)"; x.lineWidth = Math.max(1, H * 0.002);
    for (let i = 0; i < 30; i++) { const y = Q() * H; x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(W * 0.3, y + (Q() - 0.5) * H * 0.04, W * 0.7, y + (Q() - 0.5) * H * 0.04, W, y + (Q() - 0.5) * H * 0.02); x.stroke(); }
    // the page: its shadow, the parchment, darker to its edges, a few marks of age
    x.fillStyle = "rgba(0,0,0,0.55)"; x.fillRect(px + pw * 0.02, py + ph * 0.015, pw, ph);
    x.fillStyle = "#e6d3aa"; x.fillRect(px, py, pw, ph);
    const vg = x.createRadialGradient(px + pw / 2, py + ph / 2, Math.min(pw, ph) * 0.3, px + pw / 2, py + ph / 2, Math.max(pw, ph) * 0.75);
    vg.addColorStop(0, "rgba(255,245,215,0.25)"); vg.addColorStop(1, "rgba(120,80,30,0.45)");
    x.fillStyle = vg; x.fillRect(px, py, pw, ph);
    for (let i = 0; i < 160; i++) { x.fillStyle = "rgba(110,75,35," + (0.03 + Q() * 0.06).toFixed(3) + ")"; const s = pw * (0.002 + Q() * 0.006); x.fillRect(px + Q() * pw, py + Q() * ph, s, s); }
    // the words: Psalm 96, the LORD in red, the first three lines beside the initial; as much as fits, whole sentences
    let fs = pw * 0.05, lay = null;
    const mx = pw * 0.13, x0 = px + mx, x1 = px + pw - mx * 0.75, staffY = py + ph * 0.73;
    P.hy = py + ph * 0.1;
    for (let tries = 0; tries < 8 && !lay; tries++) {
      const lh = fs * 1.45, ib = lh * 3.1, sentences = VIZ_PSALM_PAGE.split(". ").map((s, i, a) => (i < a.length - 1 ? s + "." : s));
      x.font = fs + "px " + SERIF;
      for (let n = sentences.length; n >= 1 && !lay; n--) {
        const text = sentences.slice(0, n).join(" "), ws = text.split(" "), out = [], sp = tw(x, " ", fs);
        let line = 0, cx = 0, y = py + ph * 0.19 + fs, ok = true;
        for (const w of ws) {
          const ww = tw(x, w, fs), lim = line < 3 ? x1 - (x0 + ib + fs * 0.5) : x1 - x0;
          if (cx > 0 && cx + ww > lim) { line++; y += lh; cx = 0; }
          if (y > staffY - lh * 1.2) { ok = false; break; }
          out.push([w, (line < 3 ? x0 + ib + fs * 0.5 : x0) + cx, y]); cx += ww + sp;
        }
        if (ok) { lay = out; P.ib = ib; P.ix = x0; P.iy = py + ph * 0.19 - fs * 0.1; P.lh = lh; }
      }
      if (!lay) fs *= 0.9;
    }
    P.fs = fs;
    x.textBaseline = "alphabetic"; x.font = fs + "px " + SERIF;
    for (const w of lay) { x.fillStyle = /LORD/.test(w[0]) ? "#a3211b" : "#2a1a0e"; x.fillText(w[0], w[1], w[2]); }
    x.fillStyle = "#a3211b"; x.font = (fs * 0.95) + "px " + SERIF; x.textAlign = "center"; x.fillText("PSALM XCVI", px + pw / 2, P.hy); x.textAlign = "left";
    // the initial: blue ground, red frame, white dots (its gold drawn with the rest of the gold)
    x.fillStyle = "#1c347f"; x.fillRect(P.ix, P.iy, P.ib, P.ib);
    x.strokeStyle = "#9b1c1c"; x.lineWidth = P.ib * 0.04; x.strokeRect(P.ix + P.ib * 0.09, P.iy + P.ib * 0.09, P.ib * 0.82, P.ib * 0.82);
    x.fillStyle = "rgba(255,255,255,0.7)";
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2 === 0) { const d = P.ib * 0.025; x.fillRect(P.ix + P.ib * (0.17 + i * 0.22) - d / 2, P.iy + P.ib * (0.17 + j * 0.22) - d / 2, d, d); }
    // the vines down the margin and along the foot, with leaves, flowers and gold dots
    const vx = px + mx * 0.45, vy0 = py + ph * 0.08, vy1 = py + ph * 0.93, fy = py + ph * 0.93;
    P.dots = []; P.corners = [[vx, vy0], [vx, fy], [px + pw - mx * 0.45, fy]];
    x.strokeStyle = "#2f5d2a"; x.lineWidth = Math.max(1, fs * 0.09);
    x.beginPath(); x.moveTo(vx, vy0);
    for (let i = 1; i <= 40; i++) { const u = i / 40; x.lineTo(vx + Math.sin(u * 22) * mx * 0.12, vy0 + (vy1 - vy0) * u); }
    x.lineTo(px + pw - mx * 0.45, fy); x.stroke();
    for (let i = 0; i < 12; i++) {
      const u = (i + 0.5) / 12, ly = vy0 + (vy1 - vy0) * u, lx = vx + Math.sin(u * 22) * mx * 0.12, side = i % 2 ? 1 : -1;
      x.fillStyle = "#3d6b34"; x.beginPath(); x.ellipse(lx + side * fs * 0.45, ly, fs * 0.42, fs * 0.17, side * 0.6, 0, TAU); x.fill();
      if (i % 3 === 1) { x.fillStyle = i % 2 ? "#9b1c1c" : "#2a4aa0"; x.beginPath(); x.arc(lx - side * fs * 0.35, ly + fs * 0.3, fs * 0.2, 0, TAU); x.fill(); }
      else P.dots.push([lx - side * fs * 0.3, ly + fs * 0.25]);
    }
    for (let i = 0; i < 8; i++) { const lx = vx + (pw - mx * 0.9) * (i + 0.7) / 8.5; if (i % 2) P.dots.push([lx, fy - fs * 0.35]); else { x.fillStyle = "#3d6b34"; x.beginPath(); x.ellipse(lx, fy - fs * 0.3, fs * 0.38, fs * 0.15, -0.5, 0, TAU); x.fill(); } }
    // the chant's staff (four red lines), its C clef, Alleluia under it
    const sg = fs * 0.55, sx0 = x0, sx1 = x1;
    P.staff = { y: staffY, sg: sg, x0: sx0 + fs * 1.6, x1: sx1 - fs * 0.4 };
    x.strokeStyle = "#a3211b"; x.lineWidth = Math.max(1, fs * 0.06); x.beginPath();
    for (let i = 0; i < 4; i++) { x.moveTo(sx0, staffY + i * sg); x.lineTo(sx1, staffY + i * sg); }
    x.stroke();
    x.fillStyle = "#2a1a0e"; x.fillRect(sx0 + fs * 0.3, staffY + sg * 0.5, fs * 0.14, sg * 2); x.fillRect(sx0 + fs * 0.3, staffY + sg * 0.5, fs * 0.45, sg * 0.4); x.fillRect(sx0 + fs * 0.3, staffY + sg * 2.1, fs * 0.45, sg * 0.4);
    x.font = "italic " + (fs * 0.85) + "px " + SERIF; x.textAlign = "center";
    const syl = ["Al", "le", "lu", "ia."];
    for (let i = 0; i < 4; i++) x.fillText(syl[i], P.staff.x0 + (P.staff.x1 - P.staff.x0) * (i * 4 + 1) / 15, staffY + sg * 3 + fs * 1.3);
    x.textAlign = "left";
    goldShapes(x, P, false);
    // the candles: wax, a brass dish, the wick; their light on the desk
    for (const c of P.cand) {
      const cx = c[0], by = c[1], cw = P.cw, top = by - P.ch;
      x.globalCompositeOperation = "lighter"; glowAt(x, cx, by - P.ch * 0.2, P.ch * 0.9, [255, 160, 70], 0.12); x.globalCompositeOperation = "source-over";
      x.fillStyle = "#5a3c16"; x.beginPath(); x.ellipse(cx, by - cw * 0.12, cw * 1.25, cw * 0.28, 0, 0, TAU); x.fill();
      x.fillStyle = grad(x, cx - cw / 2, 0, cx + cw / 2, 0, [[0, "#cbb894"], [0.35, "#fff8e8"], [1, "#b9a57f"]]); x.fillRect(cx - cw / 2, top, cw, P.ch - cw * 0.12);
      x.fillStyle = "#fff3d8"; x.beginPath(); x.ellipse(cx, top, cw / 2, cw * 0.13, 0, 0, TAU); x.fill();
      x.fillStyle = "#efe2c4"; x.fillRect(cx - cw * 0.42, top, cw * 0.12, P.ch * 0.18); x.fillRect(cx + cw * 0.2, top, cw * 0.1, P.ch * 0.1);
      x.strokeStyle = "#1a120a"; x.lineWidth = Math.max(1, cw * 0.06); x.beginPath(); x.moveTo(cx, top); x.lineTo(cx, top - cw * 0.22); x.stroke();
    }
    // the gold lit, and a picture for its sheen
    const gb = [px - pw * 0.02, py - ph * 0.02, pw * 1.04, ph * 1.04];
    const gold = layer(gb[0], gb[1], gb[2], gb[3]); goldShapes(gold.x, P, true);
    const sheen = layer(gb[0], gb[1], gb[2], gb[3]);
    return { P: P, base: base, gold: gold, sheen: sheen };
  }
  function drawSong(g, f, now) {
    const P = L.P;
    put(g, L.base);
    // the gold glowing with the music, a sheen going over it on a beat (not more than one every 2.6 s)
    const ga = clamp(0.2 + 0.5 * S.loud + 0.3 * S.glow, 0, 1);
    g.globalAlpha = ga; put(g, L.gold); g.globalAlpha = 1;
    const su = (now - S.sheenAt) / 1400;
    let sheen = false;
    if (su >= 0 && su < 1 && !f.calm) {
      sheen = true;
      const sh = L.sheen, x = sh.x, cw = sh.c.width, chh = sh.c.height, p = -0.3 + su * 1.6;
      x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cw, chh);
      x.drawImage(L.gold.c, 0, 0);
      x.globalCompositeOperation = "source-in";
      const gr = x.createLinearGradient(cw * (p - 0.15), chh * (p - 0.15), cw * (p + 0.15), chh * (p + 0.15));
      gr.addColorStop(0, "rgba(255,255,240,0)"); gr.addColorStop(0.5, "rgba(255,255,240,0.9)"); gr.addColorStop(1, "rgba(255,255,240,0)");
      x.fillStyle = gr; x.fillRect(0, 0, cw, chh);
      x.restore();
      g.globalCompositeOperation = "lighter"; g.globalAlpha = Math.sin(PI * su) * 0.8 * clamp(VizCfg.c.psalm.glow, 0, 1); put(g, sh); g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    }
    // the chant notes: each its own part of the music, on the staff's lines and spaces
    const st = P.staff, n = S.notes.length, nz = st.sg * 0.82, pos = [];
    g.fillStyle = "#1c120a";
    for (let i = 0; i < n; i++) {
      const want = clamp(band(f.lv, 2 + i * 3, 5 + i * 3) * 1.5, 0, 1);
      S.notes[i] += (want - S.notes[i]) * Math.min(1, f.dt * (f.calm ? 2 : 5));
      const q = Math.round(S.notes[i] * 7), x = st.x0 + (st.x1 - st.x0) * i / (n - 1), y = st.y + st.sg * 3 - q * st.sg / 2;
      pos.push(q);
      g.fillRect(x - nz / 2, y - nz / 2, nz, nz);
    }
    // the candle flames, flickering with the treble; their light on the page
    const hi = (S.b[5] + S.b[6]) / 2;
    g.globalCompositeOperation = "lighter";
    glowAt(g, P.px + P.pw / 2, P.py + P.ph / 2, Math.max(P.pw, P.ph) * 0.75, [255, 190, 110], 0.04 + 0.07 * S.loud + 0.04 * S.glow);
    for (let k = 0; k < P.cand.length; k++) {
      const c = P.cand[k], cw = P.cw, fx = c[0], fy = c[1] - P.ch - cw * 0.2;
      const nse = f.calm ? 0 : Math.sin(f.t * 9.1 + k * 3) * 0.5 + Math.sin(f.t * 14.3 + k) * 0.3 + Math.sin(f.t * 23.7 + k * 7) * 0.2;
      const fh = cw * (1.5 + 0.35 * hi + 0.12 * nse), fw = cw * 0.38, sw = (f.calm ? 0 : Math.sin(f.t * 3.3 + k) * 0.06 + nse * 0.04) * fh;
      glowAt(g, fx, fy - fh * 0.4, cw * (3.2 + 0.8 * S.loud), [255, 170, 80], 0.18 + 0.1 * S.loud + 0.05 * nse);
      const gr = g.createRadialGradient(fx, fy - fh * 0.25, 0, fx, fy - fh * 0.35, fh * 0.75);
      gr.addColorStop(0, "rgba(255,255,235,1)"); gr.addColorStop(0.35, "rgba(255,214,120,0.95)"); gr.addColorStop(0.8, "rgba(255,120,30,0.6)"); gr.addColorStop(1, "rgba(255,90,20,0)");
      g.fillStyle = gr; g.beginPath(); g.moveTo(fx, fy);
      g.bezierCurveTo(fx - fw, fy - fh * 0.25, fx - fw * 0.45 + sw, fy - fh * 0.75, fx + sw, fy - fh);
      g.bezierCurveTo(fx + fw * 0.45 + sw, fy - fh * 0.75, fx + fw, fy - fh * 0.25, fx, fy);
      g.fill();
    }
    g.globalCompositeOperation = "source-over";
    S.draw = { gold: +ga.toFixed(3), notes: pos, sheen: sheen };
  }

  // ======== The Covenant (the rainbow and the dove)
  const BOW = ["#ff3b30", "#ff9500", "#ffd60a", "#34c759", "#30b0c7", "#3f5bd8", "#8e44ad"];
  function bowGeo(W, H) {
    const port = H > W * 1.15, m = Math.min(W, H), hz = H * (port ? 0.66 : 0.7);
    return { port: port, m: m, hz: hz, rcx: W * 0.5, rr: port ? W * 0.62 : Math.min(W * 0.44, H * 0.62), gx: W * (port ? 0.74 : 0.8), gy: H * (port ? 0.13 : 0.16) };
  }
  // the dove with the olive leaf in its beak, facing right; w: its wings (-1 down .. 1 up); d: its size
  function dove(x, d, w) {
    const wing = (ox, s, col) => {
      x.fillStyle = col; x.beginPath(); x.moveTo(ox, -d * 0.03);
      x.quadraticCurveTo(ox - d * 0.02, -d * 0.04 - d * 0.28 * w * s, ox - d * 0.12, -d * 0.05 - d * 0.44 * w * s);
      x.quadraticCurveTo(ox - d * 0.22, -d * 0.03 - d * 0.22 * w * s, ox - d * 0.16, d * 0.02);
      x.closePath(); x.fill();
    };
    wing(d * 0.04, 0.85, "#cfcac0");
    x.fillStyle = "#e9e6de"; x.beginPath(); x.moveTo(-d * 0.16, 0); x.lineTo(-d * 0.34, -d * 0.05); x.lineTo(-d * 0.35, d * 0.06); x.closePath(); x.fill();
    x.fillStyle = "#f7f5ef"; x.beginPath(); x.ellipse(0, 0, d * 0.2, d * 0.075, -0.08, 0, TAU); x.fill();
    x.beginPath(); x.arc(d * 0.19, -d * 0.05, d * 0.06, 0, TAU); x.fill();
    x.fillStyle = "#d9a04f"; x.beginPath(); x.moveTo(d * 0.24, -d * 0.06); x.lineTo(d * 0.29, -d * 0.04); x.lineTo(d * 0.24, -d * 0.025); x.closePath(); x.fill();
    x.fillStyle = "#222"; x.fillRect(d * 0.2, -d * 0.065, d * 0.014, d * 0.014);
    x.strokeStyle = "#4b6b2a"; x.lineWidth = d * 0.012; x.beginPath(); x.moveTo(d * 0.27, -d * 0.04); x.quadraticCurveTo(d * 0.34, -d * 0.02, d * 0.4, d * 0.05); x.stroke();
    x.fillStyle = "#7a9a40";
    for (const l of [[0.31, -0.02, 0.5], [0.35, 0.02, -0.4], [0.39, 0.05, 0.9]]) { x.beginPath(); x.ellipse(d * l[0], d * l[1], d * 0.035, d * 0.013, l[2], 0, TAU); x.fill(); }
    wing(0, 1, "#fbfaf6");
    x.strokeStyle = "rgba(160,150,140,0.5)"; x.lineWidth = d * 0.006; x.beginPath();
    for (let i = 1; i <= 3; i++) { x.moveTo(-d * 0.02 * i, -d * 0.02); x.lineTo(-d * (0.04 + 0.03 * i), -d * 0.04 - d * 0.3 * w * (1 - i * 0.12)); }
    x.stroke();
  }
  function buildBow(W, H, f) {
    const G = bowGeo(W, H), m = G.m, base = layer(0, 0, W, H), x = base.x;
    x.fillStyle = grad(x, 0, 0, 0, G.hz, [[0, "#1f2836"], [0.35, "#46566b"], [0.75, "#a6998a"], [1, "#f2d2a2"]]); x.fillRect(0, 0, W, H);
    glowAt(x, G.gx, G.gy, m * 0.55, [255, 226, 160], 0.55);
    // the storm clouds going, a gap where the light comes through
    for (let i = 0, n = f.lite ? 90 : 170; i < n; i++) {
      const cx = Q() * W * 1.2 - W * 0.1, cy = H * (0.0 + 0.32 * Q() * Q()), r = m * (0.06 + 0.1 * Q());
      if (Math.hypot(cx - G.gx, (cy - G.gy) * 1.3) < m * 0.16 + r * 0.6) continue;
      const lit = Math.max(0, 1 - Math.hypot(cx - G.gx, cy - G.gy) / (m * 0.6));
      const gr = x.createRadialGradient(cx, cy - r * 0.4, r * 0.1, cx, cy, r);
      gr.addColorStop(0, css(mix([92, 104, 120], [255, 222, 170], lit * 0.6), 0.85)); gr.addColorStop(0.5, css([58, 67, 80], 0.6)); gr.addColorStop(1, css([40, 47, 58], 0));
      x.save(); x.translate(cx, cy); x.scale(1.9, 1); x.translate(-cx, -cy); x.fillStyle = gr; x.fillRect(cx - r, cy - r, r * 2, r * 2); x.restore();
    }
    for (let i = 0; i < 6; i++) { const cy = G.hz - H * (0.03 + 0.12 * Q()), cx = Q() * W; x.fillStyle = "rgba(255,236,210,0.12)"; x.beginPath(); x.ellipse(cx, cy, W * (0.12 + 0.15 * Q()), H * 0.008, 0, 0, TAU); x.fill(); }
    // the light coming through the gap: a picture of its rays, made brighter with the music
    const rays = layer(0, 0, W, H, Math.min(sc, 0.5)), rx = rays.x;
    for (let i = 0; i < 7; i++) {
      const a = PI * (0.55 + 0.42 * i / 6) + (Q() - 0.5) * 0.06, wv = 0.025 + Q() * 0.03, len = Math.max(W, H) * 1.3;
      const gr = rx.createLinearGradient(G.gx, G.gy, G.gx + Math.cos(a) * len, G.gy + Math.sin(a) * len);
      gr.addColorStop(0, "rgba(255,236,190,0.3)"); gr.addColorStop(0.6, "rgba(255,236,190,0.08)"); gr.addColorStop(1, "rgba(255,236,190,0)");
      rx.fillStyle = gr; rx.beginPath(); rx.moveTo(G.gx, G.gy);
      rx.lineTo(G.gx + Math.cos(a - wv) * len, G.gy + Math.sin(a - wv) * len); rx.lineTo(G.gx + Math.cos(a + wv) * len, G.gy + Math.sin(a + wv) * len); rx.closePath(); rx.fill();
    }
    // nearer: the sea, Ararat with the ark on it, the shore with an olive tree
    const fore = layer(0, 0, W, H), y = fore.x;
    y.fillStyle = grad(y, 0, G.hz, 0, H, [[0, "#6a7a8a"], [0.3, "#3f4f60"], [1, "#151d26"]]); y.fillRect(0, G.hz, W, H - G.hz);
    y.fillStyle = "rgba(255,226,170,0.35)"; y.fillRect(0, G.hz, W, Math.max(1, H * 0.002));
    for (let i = 0; i < 40; i++) { const yy = G.hz + (H - G.hz) * Math.pow(Q(), 1.5), ww = W * (0.02 + 0.06 * Q()); y.fillStyle = "rgba(255,232,190," + (0.04 + 0.1 * Q()).toFixed(3) + ")"; y.fillRect(G.gx + (Q() - 0.5) * W * 0.3 - ww / 2, yy, ww, Math.max(1, H * 0.0025)); }
    const mt = (cx, peak, wide, col, snow) => {
      y.fillStyle = col; y.beginPath(); y.moveTo(cx - wide, G.hz + 1);
      for (let i = 0; i <= 30; i++) { const u = i / 30, px = cx - wide + u * wide * 2, h = Math.pow(1 - Math.abs(u * 2 - 1), 1.35) * peak * (1 + 0.04 * Math.sin(u * 40)); y.lineTo(px, G.hz - h); }
      y.lineTo(cx + wide, G.hz + 1); y.closePath(); y.fill();
      if (snow) { y.fillStyle = "rgba(235,238,245,0.8)"; y.beginPath(); y.moveTo(cx - wide * 0.16, G.hz - peak * 0.8); y.lineTo(cx, G.hz - peak * 1.01); y.lineTo(cx + wide * 0.18, G.hz - peak * 0.78); y.lineTo(cx + wide * 0.06, G.hz - peak * 0.84); y.lineTo(cx - wide * 0.04, G.hz - peak * 0.76); y.closePath(); y.fill(); }
    };
    const ax = W * (G.port ? 0.3 : 0.22), apk = H * (G.port ? 0.2 : 0.27), aw = W * (G.port ? 0.5 : 0.3);
    mt(ax + aw * 0.75, apk * 0.55, aw * 0.5, "#4a4f5a", false);
    mt(ax, apk, aw, "#3a3e48", true);
    // the ark resting on a shoulder of the mountain
    const kx = ax + aw * 0.28, ky = G.hz - apk * 0.52, kl = m * 0.1, kh = kl * 0.22;
    y.fillStyle = "#3b2a1c"; y.beginPath(); y.moveTo(kx - kl / 2, ky - kh); y.lineTo(kx + kl / 2, ky - kh); y.lineTo(kx + kl * 0.4, ky); y.lineTo(kx - kl * 0.4, ky); y.closePath(); y.fill();
    y.fillStyle = "#4e3826"; y.fillRect(kx - kl * 0.3, ky - kh * 1.9, kl * 0.6, kh * 0.9);
    y.fillStyle = "#2a1d12"; y.beginPath(); y.moveTo(kx - kl * 0.34, ky - kh * 1.9); y.lineTo(kx, ky - kh * 2.6); y.lineTo(kx + kl * 0.34, ky - kh * 1.9); y.closePath(); y.fill();
    y.fillStyle = "#ffd88a"; y.fillRect(kx - kl * 0.05, ky - kh * 1.6, kl * 0.1, kh * 0.4);
    // the shore and the olive tree
    const sy = H * (G.port ? 0.86 : 0.88);
    y.fillStyle = "#1a2418"; y.beginPath(); y.moveTo(W * 0.5, H); y.quadraticCurveTo(W * 0.7, sy, W * 1.02, sy - H * 0.02); y.lineTo(W, H); y.closePath(); y.fill();
    const tx = W * 0.86, ty = sy - H * 0.01, th = m * 0.18;
    y.strokeStyle = "#141b12"; y.lineCap = "round"; y.lineWidth = th * 0.07; y.beginPath(); y.moveTo(tx, ty); y.quadraticCurveTo(tx - th * 0.1, ty - th * 0.5, tx + th * 0.05, ty - th * 0.8); y.stroke(); y.lineCap = "butt";
    for (let i = 0; i < 14; i++) { const a = Q() * TAU, rr = th * 0.32 * Math.sqrt(Q()); y.fillStyle = i % 3 ? "#26331f" : "#3a4a2c"; y.beginPath(); y.ellipse(tx + th * 0.05 + Math.cos(a) * rr, ty - th * 0.9 + Math.sin(a) * rr * 0.6, th * 0.17, th * 0.11, 0, 0, TAU); y.fill(); }
    // the dove's pictures: eight steps of its wingbeat
    const d = m * 0.13, k = Math.max(sc, 1), dv = kept("dove", d + "," + k, () => {
      const dv = [];
      for (let i = 0; i < 8; i++) { const s = layer(-d * 0.6, -d * 0.6, d * 1.2, d * 1.2, k); dove(s.x, d, Math.sin(i / 8 * TAU)); dv.push(s); }
      return dv;
    });
    // glints on the sea under the light
    const glints = [];
    for (let i = 0; i < (f.lite ? 8 : 14); i++) glints.push({ x: G.gx + (Q() - 0.5) * W * 0.22, y: G.hz + (H - G.hz) * (0.05 + 0.5 * Q()), ph: Q() * TAU, sp: 0.8 + Q() * 1.5 });
    return { G: G, base: base, rays: rays, fore: fore, dv: dv, d: d, glints: glints };
  }
  function drawBow(g, f) {
    const G = L.G, W = f.W, H = f.H, dp = f.dpr || 1;
    put(g, L.base);
    // the bow set in the cloud: coming in slowly as the scene starts, each colour lit by its part of the music
    const come = clamp((S.sceneT - 1) / 6, 0, 1), bw = G.rr * 0.03, al = [];
    g.lineWidth = bw * 1.1;
    for (let i = 0; i < 7; i++) {
      const a = come * clamp(0.14 + 0.46 * Math.min(1, S.b[i] * 1.3) + 0.12 * S.glow, 0, 0.72);
      al.push(+a.toFixed(3));
      g.strokeStyle = css(hex(BOW[i]), a); g.beginPath(); g.arc(G.rcx, G.hz, G.rr - i * bw, PI, TAU); g.stroke();
    }
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = clamp(0.25 + 0.4 * S.loud + 0.15 * S.glow, 0, 1); put(g, L.rays); g.globalAlpha = 1;
    glowAt(g, G.gx, G.gy, G.m * 0.25, [255, 236, 190], 0.15 + 0.15 * S.loud + 0.1 * S.glow);
    g.globalCompositeOperation = "source-over";
    put(g, L.fore);
    g.fillStyle = "#fff2d0";
    for (const s of L.glints) { g.globalAlpha = clamp((0.25 + 0.35 * Math.sin(f.t * s.sp + s.ph)) * (0.6 + S.loud), 0, 0.9); g.fillRect(s.x, s.y, dp * 5, dp); }
    g.globalAlpha = 1;
    // the dove: a lazy flight across, its wings beating quicker as the music's louder, gliding now and then
    const T = S.mt, d = L.d, x = W * (0.5 + 0.3 * Math.sin(T * 0.07)), y = H * (G.port ? 0.34 : 0.38) + H * 0.05 * Math.sin(T * 0.13), face = Math.cos(T * 0.07) >= 0 ? 1 : -1;
    const glide = !f.calm && Math.sin(T * 0.31) > 0.7;
    if (!glide) S.flap += f.dt * (f.calm ? 0.8 : 1.1 + 2.4 * S.loud);
    const fr = glide ? 2 : ((Math.floor(S.flap * 8) % 8) + 8) % 8;
    g.save(); g.translate(x, y); g.scale(face, 1); g.rotate(Math.cos(T * 0.13) * 0.06);
    g.drawImage(L.dv[fr].c, -d * 0.6, -d * 0.6, d * 1.2, d * 1.2); g.restore();
    S.draw = { bow: al, dove: [Math.round(x), Math.round(y), fr] };
  }

  // ======== He Is Risen (the empty tomb at sunrise)
  function tombGeo(W, H) {
    const port = H > W * 1.15, m = Math.min(W, H), hz = H * (port ? 0.6 : 0.64);
    return { port: port, m: m, hz: hz, sx: W * (port ? 0.66 : 0.6), sr: m * 0.07, dx: W * (port ? 0.27 : 0.2), db: H * (port ? 0.83 : 0.86), dw: m * 0.16, dh: m * 0.22 };
  }
  function buildTomb(W, H, f) {
    const G = tombGeo(W, H), m = G.m, base = layer(0, 0, W, H), x = base.x, dp = f.dpr || 1;
    x.fillStyle = grad(x, 0, 0, 0, G.hz, [[0, "#121942"], [0.32, "#3a3870"], [0.62, "#9c5878"], [0.86, "#ee9468"], [1, "#ffd798"]]); x.fillRect(0, 0, W, H);
    for (let i = 0; i < 40; i++) { const py = Q() * Q() * G.hz * 0.4; x.fillStyle = "rgba(255,255,255," + (0.5 * (1 - py / (G.hz * 0.4))).toFixed(3) + ")"; x.fillRect(Q() * W, py, dp, dp); }
    for (let i = 0; i < 7; i++) {
      const cy = G.hz * (0.55 + 0.38 * Q()), cx = Q() * W, rw = W * (0.1 + 0.18 * Q()), rh = H * (0.006 + 0.01 * Q());
      x.fillStyle = grad(x, 0, cy - rh, 0, cy + rh, [[0, "rgba(255,180,160,0.25)"], [1, "rgba(255,220,160,0.55)"]]);
      x.beginPath(); x.ellipse(cx, cy, rw, rh, 0, 0, TAU); x.fill();
    }
    // the sun's rays: a fan, a small picture (soft, it's scaled up), turned slowly
    const RR = Math.max(W, H) * 1.1, rk = Math.min(1, (f.lite ? 256 : 512) / (RR * 2)), rays = kept("rays", RR + "," + rk, () => {
      const rays = layer(-RR, -RR, RR * 2, RR * 2, rk), rx = rays.x;
      for (let i = 0; i < 18; i++) {
        const a = i / 18 * TAU, wv = TAU / 18 * 0.22, gr = rx.createRadialGradient(0, 0, 0, 0, 0, RR);
        gr.addColorStop(0, "rgba(255,230,170,0.6)"); gr.addColorStop(1, "rgba(255,230,170,0)");
        rx.fillStyle = gr; rx.beginPath(); rx.moveTo(0, 0); rx.arc(0, 0, RR, a - wv, a + wv); rx.closePath(); rx.fill();
      }
      return rays;
    });
    // nearer: Golgotha with its three crosses empty, the garden, the rock with the tomb, the stone rolled away, lilies
    const fore = layer(0, 0, W, H), y = fore.x;
    const hx = W * (G.port ? 0.86 : 0.84), hp = m * 0.09;
    y.fillStyle = "#2c2038"; y.beginPath(); y.moveTo(W * 0.55, G.hz + 1);
    for (let i = 0; i <= 30; i++) { const u = i / 30, px = W * 0.55 + u * W * 0.6; y.lineTo(px, G.hz - hp * Math.exp(-Math.pow((px - hx) / (W * 0.13), 2))); }
    y.lineTo(W * 1.15, G.hz + 1); y.closePath(); y.fill();
    y.fillStyle = "#160f20";
    for (const c of [[-1, 0.75], [0, 1], [1, 0.75]]) {
      const cx = hx + c[0] * m * 0.045, top = G.hz - hp * Math.exp(-Math.pow((cx - hx) / (W * 0.13), 2)), ch = m * 0.075 * c[1], cw = Math.max(dp, ch * 0.07);
      y.fillRect(cx - cw / 2, top - ch, cw, ch + 2); y.fillRect(cx - ch * 0.28, top - ch * 0.78, ch * 0.56, cw);
    }
    y.fillStyle = grad(y, 0, G.hz, 0, H, [[0, "#3a2c3e"], [0.4, "#231a28"], [1, "#0e0a10"]]); y.fillRect(0, G.hz, W, H - G.hz);
    for (let i = 0; i < 6; i++) {
      const tx = W * (0.42 + 0.5 * Q()), ts = m * (0.04 + 0.04 * Q());
      y.fillStyle = "#1d1622"; y.fillRect(tx - ts * 0.06, G.hz - ts * 0.8, ts * 0.12, ts * 0.85);
      for (let j = 0; j < 5; j++) { y.beginPath(); y.ellipse(tx + (Q() - 0.5) * ts, G.hz - ts * (0.8 + 0.3 * Q()), ts * 0.35, ts * 0.22, 0, 0, TAU); y.fill(); }
    }
    // the path to the tomb
    y.fillStyle = "rgba(255,210,170,0.08)"; y.beginPath(); y.moveTo(G.dx - G.dw * 0.3, G.db); y.lineTo(G.dx + G.dw * 0.3, G.db); y.lineTo(G.dx + G.dw * 2.4, H); y.lineTo(G.dx - G.dw * 0.6, H); y.closePath(); y.fill();
    // the rock
    const rw = W * (G.port ? 0.62 : 0.44), rt = H * (G.port ? 0.5 : 0.4);
    y.fillStyle = grad(y, 0, rt, rw, H, [[0, "#4d4252"], [0.6, "#2e2534"], [1, "#1b151f"]]);
    y.beginPath(); y.moveTo(-2, H); y.lineTo(-2, rt + H * 0.02);
    const pts = [];
    for (let i = 0; i <= 12; i++) { const u = i / 12, px = u * rw, py = rt + H * 0.05 * Math.sin(u * 3.2) - H * 0.03 * (Q() - 0.5) + Math.pow(u, 4) * (G.db - rt) * 0.9; pts.push([px, py]); y.lineTo(px, py); }
    y.lineTo(rw * 1.04, G.db + H * 0.02); y.lineTo(rw * 1.1, H); y.closePath(); y.fill();
    y.strokeStyle = "rgba(255,190,150,0.22)"; y.lineWidth = Math.max(dp, m * 0.006); y.beginPath();
    for (let i = 0; i < pts.length - 3; i++) { if (i) y.lineTo(pts[i][0], pts[i][1]); else y.moveTo(pts[i][0], pts[i][1]); }
    y.stroke();
    // the doorway: dark, the grave clothes lying folded inside, a lit edge
    const dl = G.dx - G.dw / 2, dt = G.db - G.dh;
    y.fillStyle = "#3e3440"; y.beginPath(); y.moveTo(dl - G.dw * 0.1, G.db); y.lineTo(dl - G.dw * 0.1, dt + G.dw * 0.5); y.arc(G.dx, dt + G.dw * 0.5, G.dw * 0.6, PI, TAU); y.lineTo(dl + G.dw * 1.1, G.db); y.closePath(); y.fill();
    y.fillStyle = "#08060a"; y.beginPath(); y.moveTo(dl, G.db); y.lineTo(dl, dt + G.dw * 0.5); y.arc(G.dx, dt + G.dw * 0.5, G.dw * 0.5, PI, TAU); y.lineTo(dl + G.dw, G.db); y.closePath(); y.fill();
    y.fillStyle = "rgba(230,222,205,0.55)"; y.fillRect(G.dx - G.dw * 0.32, G.db - G.dh * 0.16, G.dw * 0.5, G.dh * 0.06); y.fillRect(G.dx + G.dw * 0.06, G.db - G.dh * 0.2, G.dw * 0.18, G.dh * 0.05);
    // the stone, rolled away
    const sr = m * 0.12, scx = G.dx + G.dw * 0.62 + sr, scy = G.db - sr * 0.98;
    const sg = y.createRadialGradient(scx + sr * 0.35, scy - sr * 0.3, sr * 0.1, scx, scy, sr);
    sg.addColorStop(0, "#7a6c72"); sg.addColorStop(0.6, "#463b44"); sg.addColorStop(1, "#211a21");
    y.fillStyle = sg; y.beginPath(); y.arc(scx, scy, sr, 0, TAU); y.fill();
    y.strokeStyle = "rgba(0,0,0,0.35)"; y.lineWidth = sr * 0.05; y.beginPath(); y.arc(scx, scy, sr * 0.72, 0, TAU); y.stroke();
    y.strokeStyle = "rgba(255,200,160,0.25)"; y.lineWidth = sr * 0.03; y.beginPath(); y.arc(scx, scy, sr * 0.98, -PI * 0.45, PI * 0.15); y.stroke();
    // grass and lilies along the front
    y.strokeStyle = "#10180f"; y.lineWidth = Math.max(dp, m * 0.004); y.beginPath();
    for (let i = 0; i < (f.lite ? 60 : 120); i++) { const gx = Q() * W, gh = m * (0.02 + 0.03 * Q()); y.moveTo(gx, H); y.quadraticCurveTo(gx + (Q() - 0.5) * gh, H - gh * 0.6, gx + (Q() - 0.5) * gh * 0.8, H - gh); }
    y.stroke();
    for (let i = 0; i < 5; i++) {
      const lx = W * (G.port ? 0.62 : 0.66) + i * m * 0.07 + Q() * m * 0.02, lh = m * (0.12 + 0.07 * Q()), top = H - lh;
      y.strokeStyle = "#2c4a26"; y.lineWidth = Math.max(dp, m * 0.006); y.beginPath(); y.moveTo(lx, H); y.quadraticCurveTo(lx - m * 0.01, H - lh * 0.5, lx, top); y.stroke();
      y.fillStyle = "#2c4a26"; y.beginPath(); y.ellipse(lx + m * 0.012, H - lh * 0.4, m * 0.03, m * 0.007, -0.7, 0, TAU); y.fill();
      for (const s of [-1, 1]) {
        const len = m * 0.06, w = m * 0.035;
        y.save(); y.translate(lx, top); y.rotate(s * 0.55 - PI / 2 + 0.25);
        y.fillStyle = grad(y, 0, 0, len, 0, [[0, "#cfc8b6"], [1, "#fbf7ec"]]);
        y.beginPath(); y.moveTo(0, -w * 0.12); y.quadraticCurveTo(len * 0.6, -w * 0.18, len, -w * 0.62); y.quadraticCurveTo(len * 0.9, 0, len, w * 0.62); y.quadraticCurveTo(len * 0.6, w * 0.18, 0, w * 0.12); y.closePath(); y.fill();
        y.strokeStyle = "rgba(240,200,80,0.7)"; y.lineWidth = Math.max(dp * 0.5, w * 0.04); y.beginPath(); y.moveTo(len * 0.4, 0); y.lineTo(len * 0.95, 0); y.stroke();
        y.restore();
      }
    }
    const birds = [];
    for (let i = 0; i < 4; i++) birds.push({ o: Q(), y: 0.14 + 0.07 * i + 0.04 * Q(), sp: 0.8 + 0.4 * Q(), ph: Q() * TAU });
    return { G: G, base: base, rays: rays, RR: RR, fore: fore, birds: birds };
  }
  function drawTomb(g, f) {
    const G = L.G, W = f.W, H = f.H, m = G.m;
    put(g, L.base);
    // the sun rising slowly through the scene's three minutes, then staying up
    const k = clamp(S.sceneT / 150, 0, 1), e = k * k * (3 - 2 * k), sy = G.hz + G.sr * 0.6 - e * (G.sr * 0.6 + m * 0.12);
    g.globalCompositeOperation = "lighter";
    glowAt(g, G.sx, sy, m * 0.7, [255, 200, 120], 0.3 + 0.2 * S.loud + 0.1 * S.glow);
    g.save(); g.translate(G.sx, sy); g.rotate(f.calm ? 0 : S.mt * 0.015);
    g.globalAlpha = clamp((0.1 + 0.25 * e) * (0.6 + 0.6 * S.loud) + 0.1 * S.glow, 0, 0.6);
    g.drawImage(L.rays.c, -L.RR, -L.RR, L.RR * 2, L.RR * 2); g.restore(); g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    g.fillStyle = "#fff2c8"; g.beginPath(); g.arc(G.sx, sy, G.sr, 0, TAU); g.fill();
    put(g, L.fore);
    // light from the empty tomb, with the music
    const ta = 0.14 + 0.28 * S.loud + 0.18 * S.glow, dcx = G.dx, dcy = G.db - G.dh * 0.42;
    g.globalCompositeOperation = "lighter";
    glowAt(g, dcx, dcy, G.dw * 1.6, [255, 236, 200], ta);
    g.save(); g.translate(dcx + G.dw * 0.4, G.db + G.dw * 0.15); g.scale(1, 0.28); glowAt(g, 0, 0, G.dw * 2.4, [255, 226, 180], ta * 0.9); g.restore();
    g.globalCompositeOperation = "source-over";
    // birds going over
    flock(g, f, m, "rgba(30,20,40,0.75)");
    S.draw = { sun: +e.toFixed(3), tomb: +ta.toFixed(3) };
  }

  // ======== The Good Shepherd (Jesus with a lamb on his shoulders, at golden hour)
  function shepGeo(W, H) {
    const port = H > W * 1.15, m = Math.min(W, H), hz = H * (port ? 0.62 : 0.64), fy = H * (port ? 0.88 : 0.93), u = H * (port ? 0.48 : 0.62);
    return { port: port, m: m, hz: hz, cx: W * (port ? 0.5 : 0.46), fy: fy, u: u, sx: W * (port ? 0.5 : 0.46), sy: hz - m * 0.02 };
  }
  // a sheep grazing or looking up, in daylight; s: its size; dir: which way it faces
  function sheep(x, sx, sy, s, dir, down) {
    x.fillStyle = "#3a2c22"; x.fillRect(sx - s * 0.5, sy + s * 0.25, s * 0.13, s * 0.55); x.fillRect(sx + s * 0.38, sy + s * 0.25, s * 0.13, s * 0.55);
    for (const b of [[-0.5, 0.05, 0.45], [0, -0.15, 0.55], [0.45, 0.05, 0.45], [-0.15, 0.2, 0.5], [0.25, 0.2, 0.45]]) {
      const gr = x.createRadialGradient(sx + b[0] * s, sy + (b[1] - 0.2) * s, 0, sx + b[0] * s, sy + b[1] * s, b[2] * s);
      gr.addColorStop(0, "#fff8ea"); gr.addColorStop(1, "#d8cbb4");
      x.fillStyle = gr; x.beginPath(); x.arc(sx + b[0] * s, sy + b[1] * s, b[2] * s, 0, TAU); x.fill();
    }
    x.fillStyle = "#3a2c22"; x.beginPath(); x.ellipse(sx + dir * s * 0.85, sy + (down ? s * 0.35 : -s * 0.2), s * 0.28, s * 0.2, dir * (down ? 0.9 : 0.3), 0, TAU); x.fill();
  }
  // Jesus: a white robe, a red mantle over his shoulder, a lamb across his shoulders held by its legs, his halo
  function shepherd(x, G) {
    const cx = G.cx, fy = G.fy, u = G.u, hcy = fy - u * 0.9;
    const skin = "#c99168", skinD = "#9c6a49", hair = "#5a3a24", robe = "#f1eadb", robeD = "#c9bda6", red = "#9e2b2b", redD = "#6e1b1d";
    // the halo (its glow drawn with the music)
    const hg = x.createRadialGradient(cx, hcy, u * 0.05, cx, hcy, u * 0.1);
    hg.addColorStop(0, "rgba(255,226,140,0.95)"); hg.addColorStop(0.85, "rgba(255,206,100,0.75)"); hg.addColorStop(1, "rgba(255,200,90,0)");
    x.fillStyle = hg; x.beginPath(); x.arc(cx, hcy, u * 0.1, 0, TAU); x.fill();
    x.strokeStyle = "rgba(255,240,190,0.9)"; x.lineWidth = u * 0.006; x.beginPath(); x.arc(cx, hcy, u * 0.093, 0, TAU); x.stroke();
    // the robe, down to his feet; its folds
    x.fillStyle = grad(x, cx - u * 0.18, 0, cx + u * 0.18, 0, [[0, "#fff6e4"], [0.25, robeD], [0.6, robe], [1, "#fff3dc"]]);
    x.beginPath(); x.moveTo(cx - u * 0.11, fy - u * 0.79);
    x.quadraticCurveTo(cx - u * 0.155, fy - u * 0.76, cx - u * 0.15, fy - u * 0.6); x.lineTo(cx - u * 0.18, fy - u * 0.02);
    x.quadraticCurveTo(cx, fy + u * 0.012, cx + u * 0.18, fy - u * 0.02); x.lineTo(cx + u * 0.15, fy - u * 0.6);
    x.quadraticCurveTo(cx + u * 0.155, fy - u * 0.76, cx + u * 0.11, fy - u * 0.79); x.closePath(); x.fill();
    x.strokeStyle = "rgba(140,120,95,0.35)"; x.lineWidth = u * 0.004; x.beginPath();
    for (const k of [-0.1, -0.04, 0.03, 0.09, 0.13]) { x.moveTo(cx + k * u, fy - u * 0.45); x.quadraticCurveTo(cx + k * u * 1.1, fy - u * 0.2, cx + k * u * 1.2, fy - u * 0.03); }
    x.stroke();
    // his sandalled feet
    for (const s of [-1, 1]) { x.fillStyle = skin; x.beginPath(); x.ellipse(cx + s * u * 0.045, fy - u * 0.004, u * 0.028, u * 0.011, 0, 0, TAU); x.fill(); x.fillStyle = "#5a3a22"; x.fillRect(cx + s * u * 0.045 - u * 0.022, fy - u * 0.009, u * 0.044, u * 0.004); }
    // the sash
    x.fillStyle = "#8a6a3a"; x.fillRect(cx - u * 0.145, fy - u * 0.505, u * 0.29, u * 0.014);
    // the red mantle: over his left shoulder, across to his right hip, down his side
    x.fillStyle = grad(x, cx - u * 0.2, fy - u * 0.8, cx + u * 0.15, fy, [[0, "#b8383a"], [0.5, red], [1, redD]]);
    x.beginPath(); x.moveTo(cx - u * 0.115, fy - u * 0.795);
    x.quadraticCurveTo(cx - u * 0.17, fy - u * 0.74, cx - u * 0.165, fy - u * 0.55); x.lineTo(cx - u * 0.19, fy - u * 0.03);
    x.quadraticCurveTo(cx - u * 0.1, fy - u * 0.015, cx - u * 0.03, fy - u * 0.03);
    x.quadraticCurveTo(cx + u * 0.05, fy - u * 0.25, cx + u * 0.152, fy - u * 0.44);
    x.quadraticCurveTo(cx + u * 0.04, fy - u * 0.55, cx - u * 0.03, fy - u * 0.77); x.closePath(); x.fill();
    x.strokeStyle = "rgba(60,10,12,0.45)"; x.lineWidth = u * 0.005; x.beginPath();
    x.moveTo(cx - u * 0.13, fy - u * 0.6); x.quadraticCurveTo(cx - u * 0.12, fy - u * 0.3, cx - u * 0.14, fy - u * 0.05);
    x.moveTo(cx - u * 0.06, fy - u * 0.55); x.quadraticCurveTo(cx - u * 0.04, fy - u * 0.3, cx - u * 0.07, fy - u * 0.05);
    x.moveTo(cx - u * 0.01, fy - u * 0.65); x.quadraticCurveTo(cx + u * 0.05, fy - u * 0.5, cx + u * 0.12, fy - u * 0.45);
    x.stroke();
    // the lamb's body across his shoulders, behind his neck
    for (const b of [[-0.135, 0.036, 0.8], [-0.095, 0.044, 0.815], [-0.05, 0.046, 0.83], [0.05, 0.046, 0.83], [0.095, 0.044, 0.815], [0.135, 0.036, 0.8], [0.0, 0.04, 0.85]]) {
      const bx = cx + b[0] * u, by = fy - u * b[2], gr = x.createRadialGradient(bx, by - b[1] * u * 0.4, 0, bx, by, b[1] * u);
      gr.addColorStop(0, "#fffaf0"); gr.addColorStop(1, "#d9ccb6");
      x.fillStyle = gr; x.beginPath(); x.arc(bx, by, b[1] * u, 0, TAU); x.fill();
    }
    // his hair, long to his shoulders
    x.fillStyle = hair; x.beginPath(); x.ellipse(cx, hcy - u * 0.008, u * 0.054, u * 0.072, 0, 0, TAU); x.fill();
    x.beginPath(); x.moveTo(cx - u * 0.052, hcy); x.quadraticCurveTo(cx - u * 0.062, fy - u * 0.83, cx - u * 0.05, fy - u * 0.8);
    x.lineTo(cx + u * 0.05, fy - u * 0.8); x.quadraticCurveTo(cx + u * 0.062, fy - u * 0.83, cx + u * 0.052, hcy); x.closePath(); x.fill();
    // his neck and face, gently lit; his beard; his eyes lowered
    x.fillStyle = skinD; x.fillRect(cx - u * 0.018, hcy + u * 0.05, u * 0.036, u * 0.04);
    const fg = x.createRadialGradient(cx - u * 0.01, hcy - u * 0.015, u * 0.005, cx, hcy, u * 0.065);
    fg.addColorStop(0, "#dba67c"); fg.addColorStop(0.7, skin); fg.addColorStop(1, skinD);
    x.fillStyle = fg; x.beginPath(); x.ellipse(cx, hcy, u * 0.043, u * 0.058, 0, 0, TAU); x.fill();
    x.fillStyle = hair; x.beginPath(); x.moveTo(cx - u * 0.044, hcy - u * 0.01); x.quadraticCurveTo(cx - u * 0.038, hcy - u * 0.05, cx, hcy - u * 0.058); x.quadraticCurveTo(cx + u * 0.038, hcy - u * 0.05, cx + u * 0.044, hcy - u * 0.01); x.lineTo(cx + u * 0.05, hcy - u * 0.07); x.lineTo(cx - u * 0.05, hcy - u * 0.07); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(cx - u * 0.043, hcy + u * 0.004);
    x.quadraticCurveTo(cx - u * 0.04, hcy + u * 0.06, cx, hcy + u * 0.088); x.quadraticCurveTo(cx + u * 0.04, hcy + u * 0.06, cx + u * 0.043, hcy + u * 0.004);
    x.quadraticCurveTo(cx + u * 0.03, hcy + u * 0.03, cx + u * 0.012, hcy + u * 0.022); x.quadraticCurveTo(cx, hcy + u * 0.03, cx - u * 0.012, hcy + u * 0.022);
    x.quadraticCurveTo(cx - u * 0.03, hcy + u * 0.03, cx - u * 0.043, hcy + u * 0.004); x.closePath(); x.fill();
    x.strokeStyle = "#3a2416"; x.lineWidth = u * 0.0035; x.lineCap = "round"; x.beginPath();
    for (const s of [-1, 1]) { x.moveTo(cx + s * u * 0.026, hcy - u * 0.006); x.quadraticCurveTo(cx + s * u * 0.017, hcy - u * 0.001, cx + s * u * 0.008, hcy - u * 0.006); }
    x.moveTo(cx - u * 0.003, hcy + u * 0.002); x.lineTo(cx - u * 0.005, hcy + u * 0.017);
    x.stroke();
    // his arms in their sleeves, his hands holding the lamb's legs at his chest
    x.strokeStyle = robe; x.lineWidth = u * 0.045;
    x.beginPath(); x.moveTo(cx + u * 0.125, fy - u * 0.74); x.quadraticCurveTo(cx + u * 0.15, fy - u * 0.62, cx + u * 0.045, fy - u * 0.645); x.stroke();
    x.strokeStyle = red;
    x.beginPath(); x.moveTo(cx - u * 0.125, fy - u * 0.74); x.quadraticCurveTo(cx - u * 0.15, fy - u * 0.62, cx - u * 0.045, fy - u * 0.645); x.stroke();
    x.strokeStyle = "#f4efe4"; x.lineWidth = u * 0.014;
    x.beginPath(); x.moveTo(cx - u * 0.1, fy - u * 0.79); x.quadraticCurveTo(cx - u * 0.07, fy - u * 0.7, cx - u * 0.035, fy - u * 0.65);
    x.moveTo(cx + u * 0.1, fy - u * 0.79); x.quadraticCurveTo(cx + u * 0.07, fy - u * 0.7, cx + u * 0.035, fy - u * 0.65); x.stroke();
    x.fillStyle = "#2a2018"; for (const s of [-1, 1]) x.fillRect(cx + s * u * 0.03 - u * 0.007, fy - u * 0.642, u * 0.014, u * 0.012);
    for (const s of [-1, 1]) { x.fillStyle = skin; x.beginPath(); x.arc(cx + s * u * 0.04, fy - u * 0.648, u * 0.02, 0, TAU); x.fill(); }
    x.lineCap = "butt";
    // the lamb's head, resting by his shoulder
    const lx = cx - u * 0.175, ly = fy - u * 0.825;
    x.fillStyle = "#e9dfcc"; x.beginPath(); x.ellipse(lx + u * 0.026, ly - u * 0.026, u * 0.022, u * 0.009, 0.7, 0, TAU); x.fill();
    x.fillStyle = "#f3ebdc"; x.beginPath(); x.ellipse(lx, ly, u * 0.042, u * 0.03, -0.35, 0, TAU); x.fill();
    x.fillStyle = "#2a2018"; x.beginPath(); x.arc(lx - u * 0.012, ly - u * 0.006, u * 0.0045, 0, TAU); x.fill();
    x.fillStyle = "#c9a090"; x.beginPath(); x.arc(lx - u * 0.037, ly + u * 0.008, u * 0.006, 0, TAU); x.fill();
  }
  function buildShep(W, H, f) {
    const G = shepGeo(W, H), m = G.m, base = layer(0, 0, W, H), x = base.x, dp = f.dpr || 1;
    x.fillStyle = grad(x, 0, 0, 0, G.hz, [[0, "#3f64a0"], [0.45, "#9bb0c8"], [0.78, "#f0c690"], [1, "#ffdca0"]]); x.fillRect(0, 0, W, H);
    for (let i = 0; i < 8; i++) {
      const cy = G.hz * (0.15 + 0.6 * Q()), cx = Q() * W, rw = W * (0.08 + 0.14 * Q()), rh = H * (0.01 + 0.015 * Q());
      x.fillStyle = grad(x, 0, cy - rh, 0, cy + rh, [[0, "rgba(255,250,240,0.55)"], [1, "rgba(255,205,150,0.45)"]]);
      x.beginPath(); x.ellipse(cx, cy, rw, rh, 0, 0, TAU); x.fill();
    }
    const hill = (c, y0, amp, fr, ph, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(0, H); for (let i = 0; i <= 50; i++) { const px = i / 50 * W; c.lineTo(px, y0 - amp * (0.6 * Math.sin(px / W * fr + ph) + 0.4 * Math.sin(px / W * fr * 2.3 + ph * 2))); } c.lineTo(W, H); c.closePath(); c.fill(); };
    hill(x, G.hz, H * 0.03, 4, 1, "#a7a07a");
    // the sun's rays from behind him: a small soft picture, turned slowly
    const RR = Math.max(W, H) * 1.1, rk = Math.min(1, (f.lite ? 256 : 512) / (RR * 2)), rays = kept("rays", RR + "," + rk, () => {
      const rays = layer(-RR, -RR, RR * 2, RR * 2, rk), rx = rays.x;
      for (let i = 0; i < 16; i++) {
        const a = i / 16 * TAU, wv = TAU / 16 * 0.2, gr = rx.createRadialGradient(0, 0, 0, 0, 0, RR);
        gr.addColorStop(0, "rgba(255,240,200,0.55)"); gr.addColorStop(1, "rgba(255,240,200,0)");
        rx.fillStyle = gr; rx.beginPath(); rx.moveTo(0, 0); rx.arc(0, 0, RR, a - wv, a + wv); rx.closePath(); rx.fill();
      }
      return rays;
    });
    // nearer: the hills he stands on, olive trees, the flock
    const fore = layer(0, 0, W, H), y = fore.x;
    hill(y, G.hz + H * 0.03, H * 0.035, 3, 2.2, "#8d9a5e");
    for (let i = 0; i < 5; i++) {
      const tx = W * (0.05 + 0.9 * Q()), ty = G.hz + H * 0.04, ts = m * (0.035 + 0.03 * Q());
      if (Math.abs(tx - G.cx) < m * 0.15) continue;
      y.fillStyle = "#4f5a36"; y.fillRect(tx - ts * 0.05, ty - ts * 0.6, ts * 0.1, ts * 0.7);
      for (let j = 0; j < 5; j++) { y.fillStyle = j % 2 ? "#6b7a4a" : "#5a6a3e"; y.beginPath(); y.ellipse(tx + (Q() - 0.5) * ts, ty - ts * (0.7 + 0.25 * Q()), ts * 0.35, ts * 0.22, 0, 0, TAU); y.fill(); }
    }
    y.fillStyle = grad(y, 0, G.hz + H * 0.05, 0, H, [[0, "#9aa865"], [0.5, "#6f8240"], [1, "#46582a"]]);
    y.beginPath(); y.moveTo(0, H); for (let i = 0; i <= 50; i++) { const px = i / 50 * W; y.lineTo(px, G.hz + H * 0.09 - H * 0.04 * Math.exp(-Math.pow((px - G.cx) / (W * 0.35), 2)) + H * 0.01 * Math.sin(px / W * 9)); } y.lineTo(W, H); y.closePath(); y.fill();
    const flock = [];
    for (let i = 0; i < (G.port ? 7 : 10); i++) {
      let sx = W * (0.04 + 0.92 * Q());
      if (Math.abs(sx - G.cx) < G.u * 0.22) sx += (sx < G.cx ? -1 : 1) * G.u * 0.25;
      const far = Q(), sy = G.hz + H * (0.11 + 0.2 * far), s = m * (0.02 + 0.03 * far);
      flock.push([sx, sy, s, Q() < 0.5 ? -1 : 1, Q() < 0.6]);
    }
    flock.sort((a, b) => a[1] - b[1]);
    for (const s of flock) sheep(y, s[0], s[1], s[2], s[3], s[4]);
    // Jesus, and the grass and flowers in front
    const fig = layer(0, 0, W, H), z = fig.x;
    shepherd(z, G);
    z.strokeStyle = "#3f5224"; z.lineWidth = Math.max(dp, m * 0.004); z.beginPath();
    for (let i = 0; i < (f.lite ? 70 : 140); i++) { const gx = Q() * W, gh = m * (0.02 + 0.035 * Q()); z.moveTo(gx, H); z.quadraticCurveTo(gx + (Q() - 0.5) * gh, H - gh * 0.6, gx + (Q() - 0.5) * gh * 0.8, H - gh); }
    z.stroke();
    for (let i = 0; i < 14; i++) { const fx = Q() * W, fyy = H - m * (0.01 + 0.04 * Q()); z.fillStyle = ["#d8343a", "#f2f0ea", "#e7b63a"][i % 3]; z.beginPath(); z.arc(fx, fyy, m * 0.007, 0, TAU); z.fill(); }
    const birds = [];
    for (let i = 0; i < 3; i++) birds.push({ o: Q(), y: 0.12 + 0.08 * i + 0.03 * Q(), sp: 0.8 + 0.4 * Q(), ph: Q() * TAU });
    return { G: G, base: base, rays: rays, RR: RR, fore: fore, fig: fig, birds: birds };
  }
  function drawShep(g, f) {
    const G = L.G, W = f.W, H = f.H, m = G.m, u = G.u, hcy = G.fy - u * 0.9, bass = S.b[0] * 0.6 + S.b[1] * 0.4;
    put(g, L.base);
    // the sun low behind him, its rays turning slowly, brighter with the music
    g.globalCompositeOperation = "lighter";
    glowAt(g, G.sx, G.sy, m * 0.6, [255, 214, 150], 0.3 + 0.2 * S.loud + 0.1 * S.glow);
    const ra = clamp(0.22 + 0.35 * S.loud + 0.12 * S.glow, 0, 0.7);
    g.save(); g.translate(G.sx, G.sy); g.rotate(f.calm ? 0 : S.mt * 0.012); g.globalAlpha = ra;
    g.drawImage(L.rays.c, -L.RR, -L.RR, L.RR * 2, L.RR * 2); g.restore(); g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    put(g, L.fore);
    // a soft light round him, then him; his halo glowing with the bass and the beats
    g.globalCompositeOperation = "lighter";
    glowAt(g, G.cx, G.fy - u * 0.5, u * 0.55, [255, 230, 180], 0.06 + 0.08 * S.loud + 0.05 * S.glow);
    g.globalCompositeOperation = "source-over";
    put(g, L.fig);
    const ha = 0.18 + 0.3 * bass + 0.2 * S.glow;
    g.globalCompositeOperation = "lighter";
    glowAt(g, G.cx, hcy, u * (0.16 + 0.04 * bass), [255, 220, 140], ha);
    g.globalCompositeOperation = "source-over";
    flock(g, f, m, "rgba(60,45,40,0.7)");
    S.draw = { halo: +ha.toFixed(3), rays: +ra.toFixed(3) };
  }

  const BUILD = { shepherd: buildShep, rose: buildRose, star: buildStar, song: buildSong, bow: buildBow, tomb: buildTomb };
  const DRAW = { shepherd: drawShep, rose: drawRose, star: drawStar, song: drawSong, bow: drawBow, tomb: drawTomb };

  // the verse coming in with a scene: the scene's name, the verse, where it's from (a picture made once)
  function caption(key, W, H, dpr) {
    const v = VIZ_PSALM_VERSES[key];
    if (!v) return null;
    const m = Math.min(W, H), fs = clamp(m * 0.042, 11 * dpr, 30 * dpr), cw = Math.min(W * 0.84, fs * 24), port = H > W * 1.15;
    const probe = cnv(4, 4).getContext("2d");
    probe.font = "italic " + fs + "px " + SERIF;
    const lines = [];
    let cur = "";
    for (const w of v[0].split(" ")) { const t = cur ? cur + " " + w : w; if (cur && tw(probe, t, fs) > cw) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    const ch = fs * (1.9 + lines.length * 1.35 + 1.4), pad = fs * 1.2, ly = layer(W / 2 - cw / 2, H * (port ? 0.1 : 0.07) - pad, cw, ch + pad * 2, 1), x = ly.x, mid = W / 2;
    // (a soft dark behind the words, so they read over anything)
    x.save(); x.translate(mid, ly.y0 + pad + ch / 2); x.scale(1, (ch / 2 + pad) / (cw * 0.5));
    const sm = x.createRadialGradient(0, 0, 0, 0, 0, cw * 0.5);
    sm.addColorStop(0, "rgba(0,0,0,0.42)"); sm.addColorStop(0.6, "rgba(0,0,0,0.28)"); sm.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = sm; x.fillRect(-cw * 0.5, -cw * 0.5, cw, cw); x.restore();
    x.textAlign = "center"; x.textBaseline = "alphabetic";
    x.shadowColor = "rgba(0,0,0,0.7)"; x.shadowBlur = fs * 0.6;
    x.fillStyle = "rgba(255,226,170,0.9)"; x.font = (fs * 0.55) + "px " + SERIF;
    const name = (VIZ_PSALM_SCENES.filter((s) => s[0] === key)[0] || ["", ""])[1].toUpperCase().split("").join(" ");
    let y = ly.y0 + pad + fs * 0.9;
    x.fillText(name, mid, y);
    x.fillStyle = "#fff6e2"; x.font = "italic " + fs + "px " + SERIF;
    y += fs * 0.5;
    for (const l of lines) { y += fs * 1.35; x.fillText(l, mid, y); }
    x.fillStyle = "rgba(255,236,200,0.85)"; x.font = (fs * 0.6) + "px " + SERIF;
    x.fillText(v[1] + " (KJV)", mid, y + fs * 1.3);
    return ly;
  }
  // how much of the verse shows, by how long the scene's been showing: in after 1.5 s, gone by 14 s
  const capAlpha = (t) => (t < 1.5 ? 0 : t < 3.5 ? (t - 1.5) / 2 : t < 12 ? 1 : t < 14 ? (14 - t) / 2 : 0);

  // (the scenes ticked in the visualiser menu, two or more, as places in KEYS (2026-12-02, the user's): taking turns with
  // just them; vizPool)
  function ticked(C) {
    const l = C.scene === "turns" ? vizPool(C, (k) => KEYS.indexOf(k) >= 0) : null;
    return l ? l.map((k) => KEYS.indexOf(k)) : null;
  }
  const tickSt = {};                                   // (vizPoolNew's: the ticked list last seen)
  const bag = {}, ALL = KEYS.map((k, i) => i);         // (Shuffle's, vizTurnNext)
  // the next in turn after i: the ticked ones', or all of them
  function after(C, i, by) {
    const r = ticked(C);
    if (!r) return (i + by + KEYS.length) % KEYS.length;
    const j = r.indexOf(i);
    return j < 0 ? r[by > 0 ? 0 : r.length - 1] : r[(j + by + r.length) % r.length];
  }
  // which scene: the one picked in the settings (or the next-shape button's), else taking turns
  function wanted(C) {
    if (S.override >= 0 && S.overrideFor === C.scene) return S.override;
    S.override = -1;
    const i = KEYS.indexOf(C.scene);
    return i >= 0 ? i : S.scene;
  }

  function draw(g, f) {
    const W = f.W, H = f.H, C = VizCfg.c.psalm, calm = still(), now = f.t * 1000;
    if (!(W > 0 && H > 0)) return;
    S.cheap = !!(f.cheap || f.lite);
    f = { W: W, H: H, dpr: f.dpr || 1, t: f.t, dt: Math.min(0.1, f.dt || 1 / 60), beat: f.beat || 0, energy: f.energy || 0, lv: f.lv, lite: !!f.lite, rich: f.rich || 0, calm: calm };
    // A new size: the scene's pictures made again for it, at once the first time. While it keeps changing (a window being
    // dragged bigger, a phone's bars coming and going) not every frame, as they were (2026-11-27, audit L29): once it's
    // held still 0.2 s, or half a second since they were last made; till then the ones there are, stretched to fit.
    if (W !== W0 || H !== H0 || f.lite !== lite0) { W0 = W; H0 = H; lite0 = f.lite; sizedAt = f.t; }
    if (L && (W !== Wb || H !== Hb || f.lite !== liteB) && (f.lite !== liteB || !(f.t - builtAt < 0.5) || !(f.t - sizedAt < 0.2) || f.t < builtAt)) L = null;
    // the music: loudness, the seven parts, the soft swell on a beat (none with Reduce Motion)
    S.loud += (Math.min(1, f.energy * 1.8) - S.loud) * Math.min(1, f.dt * 3);
    for (let i = 0; i < 7; i++) { const w = Math.min(1, band(f.lv, BANDS[i][0], BANDS[i][1]) * 1.3); S.b[i] += (w - S.b[i]) * Math.min(1, f.dt * (w > S.b[i] ? 10 : 2.5)); }
    if (f.beat > 0.5 && now - S.beatAt > 400) { S.beatAt = now; if (now - S.sheenAt > 2600) S.sheenAt = now; }
    S.glow = calm ? 0 : vizPsalmGlow(now - S.beatAt) * clamp(C.glow, 0, 1);
    S.spd = C.speed * (calm ? 0.5 : 1) * (0.5 + 1.0 * S.loud);
    S.mt += f.dt * S.spd;
    // the scene: a dip to dark and back when it changes
    let want = wanted(C);
    if (!S.started) {                                    // (taking turns: from a scene at random, not always the first, 2026-12-11)
      if (C.scene === "turns" && S.override < 0) { const r = ticked(C), from = r && r.length ? r : ALL; want = from[Math.floor(Math.random() * from.length)]; }
      S.started = true; S.scene = want; S.sceneT = 0;
    }
    const mine = ticked(C), tickedNow = vizPoolNew(tickSt, mine);   // (one just ticked: it, now; one not ticked up: on)
    // (one tapped in the menu, ticked or not, 2026-12-03: shown now, the ticks as they were, a turn while they take
    // turns; VizVisit)
    const vk = VizVisit.take("psalm"), sig = vizVisitSig(C, "scene");
    if (vk !== undefined && KEYS.indexOf(vk) >= 0) {
      S.visit = KEYS.indexOf(vk); S.visitFor = sig; S.visitFrom = S.dipTo >= 0 ? S.dipTo : S.scene; S.override = -1; S.turnT = 0;
      if (S.visit !== S.scene) { S.dipTo = S.visit; S.dipAt = now; } else S.dipTo = -1;
    } else if (S.visit >= 0 && S.visitFor !== sig) S.visit = -1;
    if (S.visit >= 0) {
      if ((mine || C.scene === "turns") && S.dipTo < 0) {
        S.turnT += f.dt;
        if (S.turnT > vizTurnFor(C, VIZ_PSALM_TURN)) { S.turnT = 0; S.dipTo = vizShuffleOn(C) ? vizTurnNext(bag, mine || ALL, mine ? S.visitFrom : S.visit) : mine ? mine[(mine.indexOf(S.visitFrom) + 1) % mine.length] : after(C, S.visit, 1); S.dipAt = now; S.visit = -1; }
      }
    }
    else if (mine && S.dipTo < 0 && (tickedNow != null ? tickedNow !== S.scene : mine.indexOf(S.scene) < 0)) { S.turnT = 0; S.dipTo = tickedNow != null ? tickedNow : mine[0]; S.dipAt = now; }
    else if (C.scene === "turns" && S.override < 0) { S.turnT += f.dt; if (S.turnT > vizTurnFor(C, VIZ_PSALM_TURN)) { S.turnT = 0; want = vizShuffleOn(C) ? vizTurnNext(bag, mine || ALL, S.scene) : after(C, S.scene, 1); S.dipTo = want; S.dipAt = now; } }   // (Shuffle on: a random order)
    else if (want !== S.scene && S.dipTo !== want) { S.dipTo = want; S.dipAt = now; }
    const dipAge = now - S.dipAt, DIP = 1600;
    if (S.dipTo >= 0 && dipAge >= DIP / 2) { S.scene = S.dipTo; S.dipTo = -1; S.sceneT = 0; }
    const dark = dipAge < DIP ? Math.sin(PI * Math.min(1, dipAge / DIP)) : 0;
    S.sceneT += f.dt;
    const key = KEYS[S.scene];
    // (only this scene's pictures kept: made when it comes in, in the dark of the dip)
    if (Lkey !== key || !L) {
      if (W !== Wb || H !== Hb || f.lite !== liteB) { Wb = W; Hb = H; liteB = f.lite; sc = Math.min(1, (f.lite ? 960 : f.rich > 1 ? 2560 : 1600) / Math.max(W, H)); cap = null; capKey = ""; }
      keepWas = Lkey === key ? keep : {}; keep = {};
      L = null; seed = 1126 + S.scene * 97; L = BUILD[key](W, H, f); Lkey = key; S.builds++; builtAt = f.t;
      keepWas = {};
    }
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    // (the pictures made for another size, still: drawn as they were made, stretched to this one)
    const stretch = W !== Wb || H !== Hb;
    if (stretch) { g.save(); g.scale(W / Wb, H / Hb); f.W = Wb; f.H = Hb; }
    DRAW[key](g, f, now);
    // the verse
    let ca = 0;
    if (C.verses && VIZ_PSALM_VERSES[key]) {
      ca = capAlpha(S.sceneT);
      if (ca > 0) {
        if (capKey !== key || !cap) { cap = caption(key, Wb, Hb, f.dpr); capKey = key; }
        if (cap) { g.globalAlpha = ca; put(g, cap); g.globalAlpha = 1; }
      }
    }
    if (stretch) { g.restore(); f.W = W; f.H = H; }
    S.cap = ca;
    if (dark > 0.001) { g.fillStyle = "rgba(0,0,0," + dark.toFixed(3) + ")"; g.fillRect(0, 0, W, H); }
    S.last = { scene: key, glow: S.glow, loud: S.loud, b: S.b.slice(), dark: dark, sceneT: S.sceneT, cap: ca, built: Lkey, builds: S.builds, sc: sc, stretched: stretch, kept: Object.keys(keep).length, maxPx: S.maxPx, mt: S.mt, draw: S.draw,
      layout: L && L.tw ? +(L.tw[0].x / Wb).toFixed(6) : L && L.motes ? +L.motes.length : 0 };
  }
  // the next-shape button: on to the next scene (or back), until the Scene setting changes
  function step(by) {
    S.visit = -1;                                    // (one tapped in the menu: the arrows on from it)
    const C = VizCfg.c.psalm, to = after(C, S.dipTo >= 0 ? S.dipTo : S.scene, by);
    if (C.scene !== "turns") { S.override = to; S.overrideFor = C.scene; }
    S.turnT = 0;
    S.dipTo = to; S.dipAt = performance.now();
  }
  return { draw: draw, next: () => step(1), prev: () => step(-1), stats: () => S.last,
    stepped: () => (S.override >= 0 && S.overrideFor === VizCfg.c.psalm.scene ? KEYS[S.override] : null), showing: () => KEYS[S.dipTo >= 0 ? S.dipTo : S.scene], unstep: () => { S.override = -1; } };   // (the arrows' scene, standing in for the one picked)
})();
