"use strict";
// check_flow_pulse.py's page half (2026-12-20): the real vizset.js, vizshapes.js and vizflow.js in a real browser with no
// window, on a clock this drives, with made-up music and seeded chance. It looks at what's drawn, frame by frame, and
// writes its findings as JSON into the page. window.PULSE_CASES: what to draw (the .py's list).
let CLK = 1000, seed = 1, T = 0, viz = null, cv = null, pal = null, lastBeat = -9, bassAvg = 0, noise = 77;
performance.now = () => CLK;
const mix32 = (s) => { let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; return mix32(seed); };
window.VizTheme = { now: () => (pal ? { id: pal, name: pal } : null), also: () => null, uses: () => true, get palNow() { return pal; }, set palNow(v) {}, gun() {} };
const lv = new Float32Array(64), raw = new Float32Array(64);
// a made-up song, 120 beats a minute: a kick, a snare, the bands swaying; smoothed, and its beats found, as viz.js does
function music(dt) {
  noise = (noise + 1) | 0;
  const k = Math.exp(-(T % 0.5) * 9), s = Math.exp(-((T + 0.5) % 1) * 12), up = 1 - Math.pow(0.3, dt * 60), fall = 1 - Math.pow(0.82, dt * 60);
  let bass = 0;
  for (let i = 0; i < 64; i++) {
    raw[i] = Math.min(1, (0.34 + 0.22 * Math.sin(T * 1.3 + i * 0.4) + 0.12 * mix32(noise * 64 + i)) * (1 - i / 130) + (i < 8 ? 0.45 * k : 0) + (i > 18 ? 0.3 * s * (1 - i / 90) : 0));
    lv[i] += (raw[i] - lv[i]) * (raw[i] > lv[i] ? up : fall);
    if (i < 6) bass += raw[i] / 6;
  }
  const b = bass > 0.3 && bass > bassAvg * 1.25 && T - lastBeat > 0.35 ? Math.min(1, (bass / Math.max(0.05, bassAvg) - 1) * 2) : 0;
  if (b) lastBeat = T;
  bassAvg += (bass - bassAvg) * (1 - Math.pow(0.95, dt * 60));
  return b;
}
const step = (fps) => { const dt = 1 / fps; T += dt; CLK += dt * 1000; viz.draw(lv, music(dt)); };
const look = document.createElement("canvas"), lg = look.getContext("2d", { willReadFrequently: true });
const lum = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
const USUAL = JSON.stringify(VizCfg.c.flow);
function one(c) {
  if (viz) viz.free();
  seed = c.seed || 1; T = 0; CLK = 1000; lastBeat = -9; bassAvg = 0; noise = 77; lv.fill(0); pal = c.pal || null;
  Object.assign(VizCfg.c.flow, JSON.parse(USUAL), { title: false, art: false, coverDrift: false, second: false, mixes: false, particles: false, lights: false, sparks: false,
    colourBends: false, background: "black" }, c.F);
  cv = document.createElement("canvas"); cv.width = cv.height = look.width = look.height = 256;
  viz = VizFlow(cv);
  if (!viz) throw new Error("no WebGL here");
  const fps = c.fps || 60;
  for (let i = 0; i < 6 * fps; i++) step(fps);
  // four seconds, 20 looks at each: how bright it is as a whole (the most less the least in each second, as a share of
  // the usual), and how much of it is hard edges
  const secs = [];
  let edges = 0, ne = 0;
  for (let s = 0; s < 4; s++) {
    const m = [];
    for (let k = 0; k < 20; k++) {
      for (let f = 0; f < fps / 20; f++) step(fps);
      lg.drawImage(cv, 0, 0);
      const d = lg.getImageData(0, 0, 256, 256).data;
      let a = 0;
      for (let i = 0; i < d.length; i += 4) a += lum(d, i);
      m.push(a / 65536 / 255);
      if (k % 5 === 0) {
        let e = 0;
        for (let y = 0; y < 255; y++) for (let x = 0; x < 255; x++) { const i = (y * 256 + x) * 4, l = lum(d, i); if (Math.abs(lum(d, i + 4) - l) + Math.abs(lum(d, i + 1024) - l) > 50) e++; }
        edges += e / 65025; ne++;
      }
    }
    secs.push((Math.max(...m) - Math.min(...m)) / Math.max(0.02, m.reduce((x, y) => x + y, 0) / m.length));
  }
  return { name: c.name, pulse: +(secs.reduce((x, y) => x + y, 0) / secs.length).toFixed(3), edges: +(edges / ne).toFixed(3) };
}
let out;
try { out = { cases: window.PULSE_CASES.map(one) }; } catch (e) { out = { error: String((e && e.stack) || e) }; }
document.body.innerHTML = "";
const pre = document.createElement("pre"); pre.id = "pulse"; pre.textContent = "PULSE" + JSON.stringify(out) + "ESLUP"; document.body.appendChild(pre);
