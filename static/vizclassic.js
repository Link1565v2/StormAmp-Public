"use strict";
// The 2D visualisers, in the spirit of the classic desktop players': Bars (the spectrum, with
// lighting effects like an RGB keyboard's: colours moving across, cycling all together,
// breathing, bars lit as they jump, ripples from the middle on the beat, twinkling stars, or
// coloured by loudness; optionally lit in blocks, like keys, and glowing); Spikes (the spectrum as spikes round the middle,
// turning); Mist (the spectrum rising as a coloured haze); Fire (the spectrum as flames).
// viz.js gives them each frame: the bands (0..1), the falling peaks, a beat (0..1) and the time. Colours come from the palettes in vizset.js (VizPal).
const VizClassic = (() => {
  const TAU = Math.PI * 2;
  const WHITE = [255, 255, 255];
  const flash = new Float32Array(64), was = new Float32Array(64);   // (Reactive: each bar's)
  let ripples = [], stars = [], starDue = 0, kick = 0, turn = 0, shown = "";
  const css = (c, a = 1) => (a >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, a).toFixed(3)})`);
  const mix = (c, d, f) => [0, 1, 2].map((i) => Math.round(c[i] + (d[i] - c[i]) * f));
  const scale = (c, f) => c.map((x) => Math.min(255, Math.round(x * f)));

  // fade what's drawn towards clear, keeping `keep` of it (0: clear)
  function fade(g, W, H, keep) {
    if (keep <= 0.01) { g.clearRect(0, 0, W, H); return; }
    g.save();
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = `rgba(0,0,0,${(1 - keep).toFixed(3)})`;
    g.fillRect(0, 0, W, H);
    g.restore();
  }
  // how much of the last frame to keep, by the Trails setting (0..1), whatever the frame rate
  const keepFor = (trails, dt) => (trails <= 0 ? 0 : Math.pow(0.55 + 0.42 * trails, dt * 60));

  // ---- Bars
  function bars(g, f) {
    const { W, H, dpr, lv, pk, beat, t, dt, n, step } = f;
    const B = VizCfg.c.bars, P = B.colour, eff = B.effect, sp = B.speed;
    g.clearRect(0, 0, W, H);
    const pad = W * 0.06, base = H * 0.8, top = H * 0.1, full = base - top;
    const slot = (W - pad * 2) / n, bw = Math.max(1, slot * 0.7);
    const up = B.spread === "height" || P === "meter";            // (a level meter is by height)
    const moving = eff === "wave" || eff === "cycle";
    const breath = eff === "breathing" ? 0.3 + 0.7 * (0.5 - 0.5 * Math.cos(t * TAU * 0.2 * sp)) + 0.25 * kick : 1;
    const life = 1.5 / Math.sqrt(sp);
    if (eff === "ripple" && beat) ripples.push({ t0: t, p: Math.random() });
    ripples = eff === "ripple" ? ripples.filter((r) => t - r.t0 < life) : [];

    // a bar's colour at height y (0 bottom .. 1 top), as the effect has it now; and how lit
    // and how white it is
    const colour = (k, y, a) => {
      const fx = n > 1 ? k / (n - 1) : 0;
      let p = eff === "wave" ? fx * 0.75 - t * 0.12 * sp : eff === "cycle" ? t * 0.07 * sp : eff === "loudness" ? a : fx;
      if (up) p = y + (moving ? p : 0);
      let c = VizPal.at(P, p, moving);
      let lit = breath, white = 0;
      if (eff === "reactive") { lit = 0.3 + 0.7 * flash[k]; white = flash[k] * 0.45; }
      if (eff === "ripple") {
        lit = 0.45;
        const dx = Math.abs(fx - 0.5) * 2;
        for (const r of ripples) {
          const age = (t - r.t0) / life, d = Math.abs(dx - age * 1.15);
          if (d < 0.14) { const s = (1 - d / 0.14) * (1 - age); c = mix(c, VizPal.at(P, r.p, true), s); lit = Math.max(lit, 0.45 + 0.55 * s); white = Math.max(white, s * 0.35); }
        }
      }
      return mix(scale(c, lit), WHITE, white);
    };

    if (B.glow) g.shadowBlur = 12 * dpr;
    for (let k = 0; k < n; k++) {
      let a = 0, p = 0;
      for (let j = 0; j < step; j++) { a = Math.max(a, lv[k * step + j]); p = Math.max(p, pk[k * step + j]); }
      if (eff === "reactive") {
        if (a - was[k] > 0.05) flash[k] = Math.min(1, flash[k] + (a - was[k]) * 6);
        else flash[k] *= Math.pow(0.5, dt * 3 * sp);
      }
      was[k] = a;
      const x = pad + k * slot + (slot - bw) / 2;
      const h = a ** 1.5;
      const c0 = colour(k, 0, a), cTop = colour(k, up ? Math.max(0.05, h) : 0, a);
      if (B.glow) g.shadowColor = css(cTop);
      if (B.blocks) {
        const segs = 20, segH = full / segs, gap = Math.max(1, segH * 0.2);
        const lit = a > 0.02 ? Math.max(1, Math.round(h * segs)) : 0;
        for (let s = 0; s < segs; s++) {
          const y = base - (s + 1) * segH + gap / 2;
          if (s < lit) { g.fillStyle = css(colour(k, s / (segs - 1), a)); g.fillRect(x, y, bw, segH - gap); }
          else if (!B.glow) { g.fillStyle = css(colour(k, s / (segs - 1), a), 0.07); g.fillRect(x, y, bw, segH - gap); }   // (an unlit key)
        }
      } else {
        const bh = Math.max(2 * dpr, full * h);
        const gr = g.createLinearGradient(0, base, 0, up ? top : base - bh);
        if (up) for (let i = 0; i <= 4; i++) gr.addColorStop(i / 4, css(colour(k, i / 4, a)));
        else { gr.addColorStop(0, css(c0)); gr.addColorStop(1, css(mix(c0, WHITE, 0.35))); }
        g.fillStyle = gr;
        g.fillRect(x, base - bh, bw, bh);
      }
      g.shadowBlur = 0;
      if (B.reflect) {
        g.fillStyle = css(c0, 0.22);
        g.fillRect(x, base + 2 * dpr, bw, Math.min(H - base - 2 * dpr, full * h * 0.3));
      }
      if (B.peaks && p > 0.02) {                                   // the peak, falling
        g.fillStyle = css(mix(up ? colour(k, p ** 1.5, a) : c0, WHITE, 0.5));
        g.fillRect(x, base - Math.max(2 * dpr, full * p ** 1.5) - 4 * dpr, bw, 2 * dpr);
      }
      if (B.glow) g.shadowBlur = 12 * dpr;
    }
    g.shadowBlur = 0;

    if (eff === "starlight") {                                      // keys twinkling here and there
      starDue += 30 * sp * dt;
      while (starDue >= 1) { starDue--; stars.push({ k: Math.floor(Math.random() * n), y: Math.random(), t0: t, life: 0.5 + Math.random() * 0.9, p: Math.random() }); }
      stars = stars.filter((s) => t - s.t0 < s.life);
      const sh = B.blocks ? full / 20 : Math.max(3 * dpr, bw);
      for (const s of stars) {
        const b = Math.sin(Math.PI * (t - s.t0) / s.life);
        g.fillStyle = css(mix(VizPal.at(P, s.p, true), WHITE, 0.5), b * 0.9);
        const x = pad + s.k * slot + (slot - bw) / 2;
        g.fillRect(x, base - full * s.y - sh, bw, sh * 0.8);
      }
    } else stars = [];
  }

  // ---- Spikes: the spectrum as spikes round the middle (mirrored), turning with the music
  function spikes(g, f) {
    const { W, H, lv, t, dt } = f;
    const S = VizCfg.c.spikes, P = S.colour;
    fade(g, W, H, keepFor(S.trails, dt));
    const m = Math.min(W, H), cx = W / 2, cy = H / 2, r0 = m * (0.08 + 0.05 * kick), R = m * 0.4;
    const n = 48, all = n * 2, half = (TAU / all) * 0.42;
    g.save();
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < all; i++) {
      const b = i < n ? i : all - 1 - i, a = lv[b];
      if (a < 0.02) continue;
      const ang = turn + (i / all) * TAU, len = r0 + R * a ** 1.3;
      g.fillStyle = css(VizPal.at(P, i / all + t * 0.05, true), 0.55 + 0.45 * a);
      g.beginPath();
      g.moveTo(cx + Math.cos(ang - half) * r0, cy + Math.sin(ang - half) * r0);
      g.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
      g.lineTo(cx + Math.cos(ang + half) * r0, cy + Math.sin(ang + half) * r0);
      g.closePath();
      g.fill();
    }
    g.strokeStyle = css(VizPal.at(P, t * 0.05, true), 0.4 + 0.6 * kick);   // (the ring they grow from, bright on the beat)
    g.lineWidth = Math.max(1, m * 0.006);
    g.beginPath(); g.arc(cx, cy, r0, 0, TAU); g.stroke();
    g.restore();
  }

  // the picture so far, moved up `rise` (and `sway` across), blurred and faded: Mist and Fire
  function lift(g, cv, W, H, rise, sway, keep, blur) {
    g.save();
    g.globalCompositeOperation = "copy";
    g.globalAlpha = keep;
    if (blur > 0 && "filter" in g) g.filter = `blur(${blur.toFixed(2)}px)`;
    g.drawImage(cv, sway, -rise);
    g.restore();
  }

  // ---- Mist: the spectrum rising as a soft, coloured haze
  function mist(g, cv, f) {
    const { W, H, dpr, lv, t, dt } = f;
    const P = VizCfg.c.mist.colour;
    lift(g, cv, W, H, Math.max(1, H * 0.005 * dt * 60), Math.sin(t * 0.6) * 0.5 * dpr, Math.pow(0.97, dt * 60), f.lite ? 0 : 0.7 * dpr);
    g.save();
    g.globalCompositeOperation = "lighter";
    const pad = W * 0.04, k = (W - pad * 2) / 63, size = W / 600;
    for (let b = 0; b < 64; b++) {
      const a = lv[b];
      if (a < 0.04) continue;
      const x = pad + b * k + Math.sin(t * 1.3 + b) * 2 * dpr, y = H * 0.95 - a * H * 0.18;
      g.fillStyle = css(VizPal.at(P, (b / 63) * 0.6 + a * 0.4 + Math.sin(t * 0.15) * 0.1, false), 0.05 + 0.2 * a);
      g.beginPath();
      g.arc(x, y, (3 + 16 * a) * dpr * size, 0, TAU);
      g.fill();
    }
    g.restore();
  }

  // ---- Fire: the spectrum as flames, hotter (brighter) where it's louder
  function fire(g, cv, f) {
    const { W, H, dpr, lv, dt } = f;
    const P = VizCfg.c.fire.colour;
    lift(g, cv, W, H, Math.max(1, H * 0.014 * dt * 60), (Math.random() - 0.5) * 2 * dpr, Math.pow(0.9, dt * 60), f.lite ? 0 : 1.2 * dpr);
    g.save();
    g.globalCompositeOperation = "screen";                        // (brighter where flames cross, never a white wash)
    const slot = W / 64;
    for (let b = 0; b < 64; b++) {
      const a = lv[b];
      if (a < 0.03) continue;
      const fh = H * (0.02 + 0.16 * a ** 1.6) * (0.75 + 0.5 * Math.random()), x = b * slot + slot / 2;   // (flickering)
      const gr = g.createLinearGradient(0, H, 0, H - fh);
      gr.addColorStop(0, css(VizPal.at(P, 0.3 + 0.7 * a ** 1.5, false), 0.7));
      gr.addColorStop(0.6, css(VizPal.at(P, 0.2 + 0.4 * a, false), 0.35));
      gr.addColorStop(1, css(VizPal.at(P, 0.1, false), 0));
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(x, H, slot * (0.35 + 0.3 * a), fh, 0, Math.PI, TAU);
      g.fill();
    }
    g.restore();
  }

  // one frame of `style` on the 2D canvas
  function draw(style, g, cv, f) {
    if (style !== shown) { shown = style; g.clearRect(0, 0, f.W, f.H); ripples = []; stars = []; }
    kick = Math.max(f.beat || 0, kick * Math.pow(0.04, f.dt));
    turn = (turn + f.dt * (0.12 + f.energy * 0.5 + kick * 0.6)) % TAU;
    if (style === "spikes") spikes(g, f);
    else if (style === "mist") mist(g, cv, f);
    else if (style === "fire") fire(g, cv, f);
    else if (typeof VizScene !== "undefined" && VizScene.styles.indexOf(style) >= 0) VizScene.draw(style, g, cv, f);   // (Thunderstorm, Starfield, Oscilloscope, Lava Lamp: vizscene.js)
    else bars(g, f);
  }
  // (trails: the ones drawn at fewer pixels, for speed)
  return { draw, styles: ["bars", "spikes", "mist", "fire"].concat(typeof VizScene !== "undefined" ? VizScene.styles : []),
    trails: (s) => s === "mist" || s === "fire" || s === "storm" || s === "lava" || s === "scope" || s === "maze" };
})();
