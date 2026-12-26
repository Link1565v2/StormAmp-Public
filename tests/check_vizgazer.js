// tests/check_vizgazer.py runs this: Star Gazer (static/vizgazer.js), the real file in a node vm on a stand-in WebGL
// that keeps what it's told, on its own clock. Prints one JSON line: { ok, problems: [...], notes: {...} }.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const STATIC = path.join(__dirname, "..", "static");
const read = (f) => fs.readFileSync(path.join(STATIC, f), "utf8").replace(/\r\n/g, "\n");
const problems = [], notes = {};
const bad = (c, what) => { if (!c) problems.push(what); };
const seeded = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function world(opt) {
  opt = opt || {};
  const clock = { t: 1000 }, G = { draws: 0, bytes: 0, nan: 0, u: {}, data: [], tex: 0, made: 0, gone: 0 };
  const num = (v) => { for (const x of v) if (!isFinite(x)) G.nan++; };
  const gl = new Proxy({
    getProgramParameter: () => true, isContextLost: () => false, getError: () => 0, getAttribLocation: () => 0,
    getUniformLocation: (p, n) => n,
    bufferData: (t, d) => { if (d.length) { num(d); G.bytes += d.byteLength; G.data.push(d); } },
    texImage2D: (...a) => { if (a.length === 9) G.tex += a[3] * a[4] * 4; else G.tex += a[5].width * a[5].height * 4; },
    drawArrays: () => { G.draws++; }, drawElements: () => { G.draws++; },
    uniformMatrix3fv: (n, f, m) => { num(m); G.u[n] = Array.from(m); },
    uniform1f: (n, ...v) => { num(v); G.u[n] = v; }, uniform2f: (n, ...v) => { num(v); G.u[n] = v; }, uniform3f: (n, ...v) => { num(v); G.u[n] = v; }, uniform4f: (n, ...v) => { num(v); G.u[n] = v; },
    uniform1fv: (n, v) => { num(v); G.u[n] = Array.from(v); },
  }, { get: (o, k) => (k in o ? o[k] : /^[A-Z_0-9]+$/.test(String(k)) ? String(k) : /^create/.test(String(k)) ? () => { G.made++; return {}; } : /^delete/.test(String(k)) ? () => { G.gone++; } : () => ({})) });
  const M = {};
  for (const k of Object.getOwnPropertyNames(Math)) M[k] = Math[k];
  M.random = seeded(opt.seed || 5);
  const c2 = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const ctx = { console, Math: M, JSON, Date, Float32Array, Uint8Array, Uint16Array, Array, Object, Map, Set, Number, String, isFinite, isNaN, Infinity, parseInt,
    document: { createElement: () => ({ width: 0, height: 0, getContext: () => c2 }) }, localStorage: { getItem: () => null, setItem() {} }, performance: { now: () => clock.t },
    matchMedia: (q) => ({ matches: !!opt.reduce && /reduce/.test(q) }), setTimeout: () => 0 };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("vizset.js") + "\n;this.VizCfg = VizCfg; this.VIZ_STYLES = VIZ_STYLES; this.VIZ_EDIT = VIZ_EDIT; this.VIZ_GL = VIZ_GL; this.VIZ_DEFAULTS = VIZ_DEFAULTS;", ctx);
  vm.runInContext(read("vizgazer.js") + "\n;this.VizGazer = VizGazer; this.KEEP = VIZ_GAZER_KEEP; this.glow = vizGazerGlow; this.wait = vizGazerWait; this.STARS = VIZ_GAZER_STARS; this.GAP = VIZ_GAZER_GAP;", ctx);
  const canvas = { width: opt.w || 1920, height: opt.h || 1080, getContext: (k) => (/webgl/.test(k) && !opt.none ? gl : null) };
  const V = ctx.VizGazer(canvas, { fine: opt.fine || 0 }), lv = new Float32Array(64);
  // frames of it, each(stats, i) after every one; loud: 0..1 or of seconds; beat: frames between
  const run = (secs, o, each) => {
    o = o || {};
    const fps = o.fps || 30;
    for (let i = 0; i < secs * fps; i++) {
      clock.t += 1000 / fps;
      const l = typeof o.loud === "function" ? o.loud(i / fps) : o.loud == null ? 0.5 : o.loud;
      lv.fill(l); V.draw(lv, o.beat && i % o.beat === 0 ? 1 : 0);
      if (each) each(V.stats(), i, i / fps);
    }
  };
  return { V, G, ctx, run, canvas, cfg: ctx.VizCfg.c.gazer, clock };
}

// ---- no WebGL: none made (Bars shows)
bad(world({ none: true }).V === null, "no WebGL: none made");

// ---- the sky: all of it on the dome, no bad numbers, small in memory, a few draws however many stars
{
  const W = world({ fine: 2 });
  W.run(2);
  const st = W.V.stats(), stars = W.G.data.find((d) => d.length === st.all * 8);
  bad(st.all > 10000 && !!stars, "its stars in one buffer (" + st.all + ")");
  let off = 0, dim = 0;
  for (let i = 0; stars && i < stars.length; i += 8) { if (Math.abs(Math.hypot(stars[i], stars[i + 1], stars[i + 2]) - 1) > 1e-3) off++; if (stars[i + 3] > 0 && (stars[i + 3] > 1 || stars[i + 4] < 0 || stars[i + 4] >= 1)) dim++; }
  bad(!off && !dim, "every star on the dome, its brightness and number in range (" + off + ", " + dim + ")");
  W.G.draws = 0; const made = W.G.made, bytes = W.G.bytes, shots = W.V.stats().shots;
  W.run(60, { beat: 15 }, () => {});
  const f = 60 * 30;
  bad(W.G.draws <= f * 7 && W.G.draws >= f * 6, "six draws a frame, seven with a shooting star (" + (W.G.draws / f).toFixed(2) + ")");
  bad(W.G.made === made, "nothing made while it runs"); bad(W.G.bytes - bytes < 64 * f, "nor anything big sent to the graphics chip");
  bad(W.V.stats().shots > shots, "a shooting star or more in a minute");
  bad(W.G.nan === 0, "no bad numbers sent (" + W.G.nan + ")");
  bad(W.G.tex <= 5.6 * 1048576, "its pictures: at most about 5 MB (" + (W.G.tex / 1048576).toFixed(1) + ")"); notes.mb = +((W.G.tex + W.G.bytes) / 1048576).toFixed(1);
  bad(!W.V.next && !W.V.prev, "nothing to step to (the next-shape buttons and the TV's up and down leave it alone)");
  // a real pair against the sky's own place: the Southern Cross is near the pole's side it should be, never setting from Brisbane
  const cross = W.ctx.STARS[0], d = cross[1] * Math.PI / 180, a = cross[0] * 15 * Math.PI / 180, v = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  let lo = 9, hi = -9;
  W.cfg.speed = 3;
  W.run(230, { fps: 10 }, () => { const m = W.G.u.sky, up = m[2] * v[0] + m[5] * v[1] + m[8] * v[2]; lo = Math.min(lo, up); hi = Math.max(hi, up); });
  const alt = (x) => Math.asin(x) * 180 / Math.PI;
  bad(Math.abs(alt(lo) - (27.5 - 26.9)) < 1 && Math.abs(alt(hi) - (27.5 + 26.9)) < 1, "Acrux circles the pole, " + alt(lo).toFixed(1) + " to " + alt(hi).toFixed(1) + " degrees up (27.5 -+ 26.9)");
  const held = W.V.held(); W.V.free();
  bad(held > 0 && W.V.held() === 0 && W.canvas.width === 1, "let go: everything of its given back, its canvas shrunk");
}
// ---- calm: the view never jumps, at any speed or size, over a long listen; the pole stays by the view
for (const [w, h] of [[1920, 1080], [1080, 2340], [900, 900], [960, 540]]) {
  // the camera still, as it starts out: the landscape never moves, the sky does (2026-12-19, the user's: "static landscape, moving sky")
  const T = world({ w, h }); let cam = null, sky = null, moved = 0, turned = 0;
  T.run(300, { fps: 10, beat: 5 }, () => { const c = T.G.u.cam.join(), s = T.G.u.sky.join(); if (cam && c !== cam) moved++; if (sky && s !== sky) turned++; cam = c; sky = s; });
  bad(T.cfg.camera === "still" && moved === 0 && turned === 2999, `${w}x${h}: the camera still, the sky turning every frame (${moved}, ${turned})`);
  const W = world({ w, h });
  W.cfg.speed = 3; W.cfg.camera = "pan"; W.cfg.look = "pole";
  let was = null, most = 0, far = 0;
  W.run(1500, { fps: 20, beat: 11, loud: (t) => 0.5 + 0.5 * Math.sin(t * 7) }, () => {
    const c = W.G.u.cam, s = W.G.u.sky, look = [c[2], c[5], c[8]], m = [look[0], look[1], look[2], s[0], s[1], s[2], s[3], s[4], s[5]];
    if (was) for (let i = 0; i < 9; i++) most = Math.max(most, Math.abs(m[i] - was[i]));
    was = m; far = Math.max(far, Math.abs(Math.atan2(-look[0], -look[1])) * 180 / Math.PI);
  });
  bad(most < 0.0075, `${w}x${h}: no jump in 25 minutes at 3 times the speed (the most a frame: ${most.toFixed(4)})`);
  bad(far < 36, `${w}x${h}: never panned more than 35 degrees from the pole (${far.toFixed(1)})`);
  bad(W.G.nan === 0, `${w}x${h}: no bad numbers`);
}
{
  const W = world(); let was = null, most = 0; const see = () => { const c = W.G.u.cam; if (was) for (let i = 0; i < 9; i++) most = Math.max(most, Math.abs(c[i] - was[i])); was = c; };
  W.V._at(0, 85); W.run(2, {}, see); W.cfg.camera = "pan"; W.run(12, {}, see); W.cfg.camera = "still"; W.run(12, {}, see); const rest = was.join(); W.run(1, {}, see);
  bad(most < 0.03 && was.join() === rest, "Camera changed: it glides across (" + most.toFixed(4) + " a frame at most), then stands still");
}
// ---- the sky's motion against the textbook's sums (altitude and azimuth from a star's hour angle), and which way it goes in each
// view: rising in the east, setting in the west (2026-12-19, the user's: "not really accurate sky movement")
for (const sky of ["south", "north"]) for (const look of ["east", "west", "pole"]) {
  const W = world(), R = Math.PI / 180, la = (sky === "south" ? -27.5 : 45) * R; W.cfg.sky = sky; W.cfg.look = look; W.cfg.shooting = 0;
  let off = 0, up = 0, n = 0; const was = {};
  W.run(60, { fps: 5 }, (st) => {
    const m = W.G.u.sky, c = W.G.u.cam;
    W.ctx.STARS.forEach((s, i) => {
      const a = s[0] * 15 * R, d = s[1] * R, H = st.turn * R - a, v = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
      const p = [0, 1, 2].map((k) => m[k] * v[0] + m[3 + k] * v[1] + m[6 + k] * v[2]);
      const z = Math.sin(d) * Math.sin(la) + Math.cos(d) * Math.cos(la) * Math.cos(H), e = -Math.cos(d) * Math.sin(H), no = Math.sin(d) * Math.cos(la) - Math.cos(d) * Math.cos(H) * Math.sin(la);
      off = Math.max(off, Math.hypot(p[0] - e, p[1] - no, p[2] - z));
      const q = [0, 1, 2].map((k) => c[k] * p[0] + c[3 + k] * p[1] + c[6 + k] * p[2]), seen = q[2] > 0 && Math.abs(q[0]) < q[2] && Math.abs(q[1]) < q[2] && p[2] > 0;
      if (seen && was[i] != null) { n++; if (p[2] > was[i]) up++; }
      was[i] = seen ? p[2] : null;
    });
  });
  bad(off < 1e-5, `${sky}, ${look}: every bright star where the sums put it (${off.toExponential(1)} out at most)`);
  bad(n > 500 && (look === "east" ? up / n > 0.85 : look === "west" ? up / n < 0.15 : up / n > 0.2 && up / n < 0.8), `${sky}, ${look}: ${Math.round(100 * up / n)}% of what's in view climbing`);
}
// ---- the music: soft. A hard on-off every half second never moves the stars' or the Milky Way's light quickly
{
  const W = world();
  let wb = null, ww = null, jb = 0, jw = 0, hi = 0, lo = 9;
  W.run(60, { fps: 60, beat: 30, loud: (t) => (Math.floor(t * 2) % 2 ? 1 : 0) }, (s, i, t) => {
    if (t > 5) { jb = Math.max(jb, Math.abs(s.bands[3] - wb) * 60); jw = Math.max(jw, Math.abs(s.way - ww) * 60); hi = Math.max(hi, s.way); lo = Math.min(lo, s.way); }
    wb = s.bands[3]; ww = s.way;
  });
  bad(jw < 0.45 && (hi - lo) / hi < 0.2, `the Milky Way on a hard on-off: eased (${jw.toFixed(2)} a second, ${(100 * (hi - lo) / hi).toFixed(0)}% between)`);
  bad(jb * 0.85 < 2.8, `the stars too (${(jb * 0.85).toFixed(2)} of their light a second at most)`);
  W.cfg.music = 0; const a = []; W.run(4, { loud: 0 }, (s) => a.push(s.way)); W.run(4, { loud: 1 }, (s) => a.push(s.way));
  bad(Math.max(...a) - Math.min(...a) < 1e-9, "Follow The Music at 0: the Milky Way stays as it is");
}
// ---- the shooting stars: small, short, eased, never close together, none at 0
{
  for (const often of [0.5, 1]) {
    const W = world({ seed: 11 }); W.cfg.shooting = often;
    const at = []; let n = W.V.stats().shots, len = 0, was = 0, up = 0, long = 0, t0 = 0;
    W.run(1200, { beat: 14, fps: 30 }, (s, i, t) => {
      if (s.shots !== n) { n = s.shots; at.push(t); }
      if (s.shooting) len = Math.max(len, s.shotLen);
      if (s.shotLit > 0 && was === 0) t0 = t; if (s.shotLit === 0 && was > 0) long = Math.max(long, t - t0);
      up = Math.max(up, s.shotLit); was = s.shotLit;
    });
    let near = 99;
    for (let i = 1; i < at.length; i++) near = Math.min(near, at[i] - at[i - 1]);
    bad(near >= W.ctx.GAP - 0.05, `How Often ${often}: never two within ${W.ctx.GAP} s, on a beat every half second (${near.toFixed(1)})`);
    bad(len < 0.18 && long < 1.7 && up <= 1, `small and short: ${(100 * len).toFixed(0)}% of the screen's longer side, ${long.toFixed(1)} s at most`);
    notes["shots a minute at " + often] = +(at.length / 20).toFixed(1);
    bad(at.length / 20 > 2 && at.length / 20 < 13, `How Often ${often}: ${(at.length / 20).toFixed(1)} a minute`);
  }
  const W = world(); W.cfg.shooting = 0; W.run(300, { beat: 10 }); bad(W.V.stats().shots === 0, "Shooting Stars at 0: none, beats or not");
  bad(W.ctx.wait(0, () => 0.5) === Infinity && W.ctx.wait(1, () => 0) >= W.ctx.GAP, "the wait to the next");
}
// ---- Dusk To Dawn: comes and goes smoothly, dark for most of it
{
  const g = world().ctx.glow; let most = 0, dark = 0, was = g(0.9999);
  for (let i = 0; i < 4200; i++) { const x = g(i / 4200); for (const k of [0, 1]) { most = Math.max(most, Math.abs(x[k] - was[k])); bad(x[k] >= 0 && x[k] <= 1, "its light in range"); } if (Math.max(x[0], x[1]) < 0.02) dark++; was = x; }
  bad(most < 0.004, "no jump in it, round its end too (" + most.toFixed(4) + " a tenth of a second)"); bad(dark > 4200 * 0.25, "properly dark in between");
  const W = world(); W.cfg.night = "whole"; W.V._at(10, 5, 0.08); W.run(1); bad(W.G.u.glow[0] > 0.9 && W.G.u.glow[1] < 0.5, "dusk: lit in the west");
  W.cfg.night = "deep"; W.run(0.2); bad(W.G.u.glow[0] === 0 && W.G.u.glow[1] === 0, "Deep Night: no light at all");
}
// ---- Reduce Motion: slower, no pan, no twinkle, no shooting stars on the beat
{
  const W = world({ reduce: true }); W.cfg.camera = "pan"; const p0 = W.V.stats().pan, t0 = W.V.stats().turn;
  W.run(10); const d = (W.V.stats().turn - t0 + 360) % 360;
  bad(W.V.stats().pan === p0 && d > 1 && d < 4 && W.G.u.look[1] === 0, "Reduce Motion: no pan, no twinkle, the sky at about a third of its speed (" + d.toFixed(1) + " degrees in 10 s)");
}
// ---- the choices, and a weak device's
{
  const W = world();
  W.run(0.2); bad(W.V.stats().land === "hills", "hills to start with");
  W.cfg.land = "mountains"; W.cfg.sky = "north"; W.cfg.look = "pole"; W.run(0.2); bad(W.V.stats().land === "mountains" && W.G.u.cam[5] > 0.5, "mountains; the Northern Sky looks north");
  W.cfg.land = "none"; W.run(0.2); bad(W.G.u.ground[0] === 0, "None: no haze along the bottom");
  W.V.quality({ cheap: true, scale: 1 }); W.run(0.1); bad(W.V.stats().stars < W.V.stats().all * 0.6, "a weak device: fewer stars"); W.V.quality({ scale: 1 }); W.run(0.1); bad(W.V.stats().stars === W.V.stats().all, "...all of them on a better one");
  // (made again: carries on from where the sky was)
  const t = W.V.stats().turn; const V2 = W.ctx.VizGazer(W.canvas, {}); bad(V2.stats().turn === t, "made again: the sky carries on");
}
// ---- the wiring
{
  const W = world(), js = read("vizgazer.js").replace(/^\s*\/\/.*$/gm, "").replace(/\/\/ .*$/gm, "");
  bad(!/\?\.[a-z(\[]|\?\?|catch\s*\{|\.\.\.|\.flat\(|replaceAll|\*\*/i.test(js), "nothing Chrome 63 (the 2019 Samsung) can't read");
  bad(W.ctx.VIZ_STYLES.some((s) => s[0] === "gazer" && s[1] === "Star Gazer") && W.ctx.VIZ_EDIT.some((s) => s[0] === "gazer") && W.ctx.VIZ_GL.indexOf("gazer") >= 0 && W.ctx.VIZ_DEFAULTS.shown.gazer === true, "in the lists, with its switch");
  const set = read("vizset.js"), panel = set.slice(set.indexOf('${panel("gazer"'), set.indexOf('${panel("scope"'));
  for (const k of Object.keys(W.ctx.VIZ_DEFAULTS.gazer)) bad(panel.indexOf('"gazer.' + k + '"') >= 0, "a row for gazer." + k);
  const viz = read("viz.js"), tv = read("tvviz.js"), page = read("tv.html");
  bad(/VIZ_LATER = \[[^\]]*"vizgazer\.js"/.test(viz) && /gazer: \["vizgazer\.js"\]/.test(viz), "viz.js reads the file when it's wanted");
  bad(/vizgazer\.js"><\/script>[\s\S]*tvviz\.js"/.test(page) && read("sw.js").indexOf('"/vizgazer.js"') >= 0, "tv.html loads it before tvviz.js; the app keeps it for offline");
  for (const [n, s] of [["viz.js", viz], ["tvviz.js", tv]]) bad(/style === "gazer" && gazerOk\(\) \? gazer/.test(s) && /gv === gazer \? cvGazer/.test(s) && /uses\("effects"\) && !\(gv && gv === gazer\)/.test(s) && /themeTold && vizThemed\(shown\)/.test(s) && /function vizThemed\(style\) \{ return style !== "gazer" &&/.test(fs.readFileSync(path.join(__dirname, "..", "static", "vizset.js"), "utf8")), n + " shows it on its own canvas, no theme's effects or name over it");
  bad((tv.match(/<canvas( hidden)?><\/canvas>/g) || []).length === 7 && /cvFx = cs\[6\]/.test(tv), "tvviz.js: a canvas for each, the effects' the last");
  bad(/return gv && gv\.next \? gv : null;/.test(tv) && /return v && v\.next \? v : null;/.test(viz), "one with nothing to step to isn't stepped (the TVs' Starfield too)");
}
console.log(JSON.stringify({ ok: !problems.length, problems, notes }));
