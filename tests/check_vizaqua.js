// tests/check_vizaqua.py runs this: Aquarium (static/vizaqua.js), the real files in a node vm with stand-in canvases,
// on their own clock, fed made-up music. Prints one JSON line: { ok, problems: [...], notes: {...} }.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const STATIC = path.join(__dirname, "..", "static");
const read = (f) => fs.readFileSync(path.join(STATIC, f), "utf8").replace(/\r\n/g, "\n");
const problems = [], notes = {};
const bad = (c, what) => { if (!c) problems.push(what); };
const seeded = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ---- the stand-ins: a 2D canvas that takes anything asked of it (and counts some), a page, a clock
function world(opt) {
  opt = opt || {};
  const count = { canvases: 0, drawImage: 0 };
  const grad = { addColorStop() {} };
  const ctx2d = () => new Proxy({ imageSmoothingEnabled: true, globalAlpha: 1, globalCompositeOperation: "source-over" }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "createLinearGradient" || k === "createRadialGradient") return () => grad;
      if (k === "createImageData") return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (k === "drawImage") return () => { count.drawImage++; };
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; } });
  const clock = { t: 1000 }, M = {};
  for (const k of Object.getOwnPropertyNames(Math)) M[k] = Math[k];
  M.random = seeded(opt.seed || 7);
  const ctx = { console, Math: M, JSON, Date, Float32Array, Uint8Array, Uint8ClampedArray, Int16Array, Int32Array, Array, Object, Map, Set, Number, String, isNaN, parseInt,
    document: { createElement: () => { count.canvases++; return { width: 0, height: 0, getContext: (k) => (k === "2d" ? ctx2d() : null) }; } },
    localStorage: { getItem: () => null, setItem() {} }, performance: { now: () => clock.t },
    // (pictures: there at once, or (noPics) never)
    Image: function () { const im = { width: 2000, height: 1000, onload: null }; Object.defineProperty(im, "src", { set(v) { im._src = v; ctx.pics.push(v); if (!opt.noPics && im.onload) im.onload(); }, get() { return im._src; } }); return im; },
    pics: [],
    matchMedia: (q) => ({ matches: !!opt.reduce && /reduce/.test(q) }) };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ["vizset.js", "vizaqua.js", "vizscene.js", "vizclassic.js"])
    vm.runInContext(read(f) + "\n;this.VizCfg = VizCfg; this.VIZ_STYLES = VIZ_STYLES; this.VIZ_EDIT = VIZ_EDIT; this.VIZ_DEFAULTS = VIZ_DEFAULTS;" +
      (f === "vizaqua.js" ? "this.VizAqua = VizAqua; this.vizAquaGlow = vizAquaGlow; this.VIZ_AQUA_GLOW = VIZ_AQUA_GLOW; this.VIZ_AQUA_BEAT_GAP = VIZ_AQUA_BEAT_GAP; this.VIZ_AQUA_COUNTS = VIZ_AQUA_COUNTS;" : "") +
      (f === "vizscene.js" ? "this.VizScene = VizScene;" : "") + (f === "vizclassic.js" ? "this.VizClassic = VizClassic;" : ""), ctx, { filename: f });
  ctx.clock = clock; ctx.count = count; ctx.g = ctx2d();
  return ctx;
}
// frames at 60 a second; music: levels swaying, a beat every `beatEvery` frames (0: none)
function run(w, frames, o) {
  o = o || {};
  const W = o.W || 1280, H = o.H || 720, lv = new Float32Array(64), out = [];
  for (let i = 0; i < frames; i++) {
    w.clock.t += 1000 / 60;
    const t = w.clock.t / 1000;
    for (let b = 0; b < 64; b++) lv[b] = Math.max(0, 0.45 - b * 0.005 + 0.25 * Math.sin(t * 2 + b * 0.3));
    const beat = o.beatEvery && i % o.beatEvery === 0 ? 0.9 : 0;
    // (through vizclassic.js, as viz.js and tvviz.js draw it)
    w.VizClassic.draw("aqua", w.g, {}, { W, H, dt: 1 / 60, lv, beat, energy: o.quiet ? 0 : 0.5 + 0.3 * Math.sin(t * 0.5), lite: !!o.lite });
    out.push(JSON.parse(JSON.stringify(w.VizAqua.stats())));
  }
  return out;
}

// ---- the light on the beat, for photosensitivity: eased, capped, beats apart, never a jump
{
  const w = world();
  const s = run(w, 900, { beatEvery: 6 });   // (a beat asked for 10 times a second)
  let maxGlow = 0, maxStep = 0, rises = 0, lastRise = -1e9, minGap = 1e9, prev = s[0];
  for (let i = 1; i < s.length; i++) {
    maxGlow = Math.max(maxGlow, s[i].glow);
    maxStep = Math.max(maxStep, Math.abs(s[i].light - prev.light));
    if (s[i].glow > prev.glow + 1e-6 && !(prev.glow > s[i - 2 >= 0 ? i - 2 : 0].glow + 1e-6)) { rises++; minGap = Math.min(minGap, (i - lastRise) * 1000 / 60); lastRise = i; }
    prev = s[i];
  }
  notes.glow = { maxGlow: +maxGlow.toFixed(3), maxLightStep: +maxStep.toFixed(4), swells: rises, minGapMs: Math.round(minGap) };
  bad(maxGlow <= 1 + 1e-9, "a beat's swell is at most 1 (it's then scaled to VIZ_AQUA_GLOW)");
  bad(w.VIZ_AQUA_GLOW <= 0.2, "the light brightens at most 20% on a beat (VIZ_AQUA_GLOW " + w.VIZ_AQUA_GLOW + ")");
  bad(Math.max.apply(null, s.map((x) => x.light)) <= 1 * (1 + w.VIZ_AQUA_GLOW) + 1e-9, "the light never past its cap");
  bad(maxStep < 0.03, "the light changes only a little from one frame to the next (" + maxStep.toFixed(4) + ")");
  bad(minGap >= w.VIZ_AQUA_BEAT_GAP - 20, "swells at least " + w.VIZ_AQUA_BEAT_GAP + " ms apart (" + Math.round(minGap) + ")");
  bad(w.vizAquaGlow(0) === 0 && w.vizAquaGlow(100) > 0 && w.vizAquaGlow(100) < 1 && w.vizAquaGlow(2900) < 0.01, "a swell eases in from nothing and fades away");
  bad(s[s.length - 1].fish >= 5, "fish in the tank, with the anemone's pair (" + s[s.length - 1].fish + ")");
  bad(w.pics.indexOf("aqua-reef.webp") >= 0 && w.pics.indexOf("aqua-fish.webp") >= 0 && s[s.length - 1].tank && s[s.length - 1].sheet, "the tank's picture and the fish sheet asked for");
  bad(s[s.length - 1].home, "a 16:9 screen: the anemone on it, the pair at home");
  bad(s[s.length - 1].rays === 0 && !s[s.length - 1].caustics, "Light Rays off to start with");
  bad(s[s.length - 1].bubbles > 5, "bubbles rising (" + s[s.length - 1].bubbles + ")");
  bad(s[s.length - 1].dip === 0, "in from the dark at the start, then none");
  // (nothing made per frame: its canvases are made once for a tank)
  const made = w.count.canvases;
  run(w, 300, { beatEvery: 20 });
  bad(w.count.canvases === made, "no canvas made frame by frame (" + (w.count.canvases - made) + " more)");
}
// ---- Reduce Motion, and Follow The Music at 0: no swell, slower, no darts
{
  const w = world({ reduce: true });
  const s = run(w, 600, { beatEvery: 30 });
  bad(s.every((x) => x.glow === 0), "Reduce Motion: no swell on the beats");
  bad(s[s.length - 1].pace < 0.7, "Reduce Motion: the fish swim slower (" + s[s.length - 1].pace.toFixed(2) + ")");
  const w2 = world();
  w2.VizCfg.c.aqua.music = 0;
  const s2 = run(w2, 600, { beatEvery: 30 });
  bad(s2.every((x) => x.glow === 0), "Follow The Music at 0: no swell");
}
// ---- the pace follows the loudness, smoothed: never a jump
{
  const w = world();
  const loud = run(w, 600, {}), quiet = run(world(), 600, { quiet: true });
  let jump = 0;
  for (let i = 1; i < loud.length; i++) jump = Math.max(jump, Math.abs(loud[i].pace - loud[i - 1].pace));
  bad(loud[599].pace > quiet[599].pace, "a little quicker when it's louder");
  bad(jump < 0.01, "the pace never jumps from frame to frame (" + jump.toFixed(4) + ")");
}
// ---- sizes: vizqual.js's steps make nothing again; a new shape of screen does; lite
{
  const w = world();
  run(w, 60, { W: 1920, H: 1080 });
  const seed = w.VizAqua.stats().seed, made = w.count.canvases, sprH = w.VizAqua.stats().sprH;
  bad(sprH === 1080, "the fish's pictures made at the size they're drawn (" + sprH + ")");
  run(w, 30, { W: 1600, H: 900 }); run(w, 30, { W: 1280, H: 720, lite: true }); run(w, 30, { W: 1920, H: 1080 });
  bad(w.count.canvases === made && w.VizAqua.stats().sprH === sprH && w.VizAqua.stats().seed === seed, "the picture coming down and up a size, lite on and off: the same fish, nothing made again");
  w.VizCfg.c.aqua.rays = true;
  const l = run(w, 300, { W: 1280, H: 720, lite: true }).pop();
  bad(l.rays === 2 && !l.caustics && l.bubbles <= 61, "Light Rays on, lite: two beams, no ripples on the gravel, fewer bubbles (" + JSON.stringify([l.rays, l.caustics, l.bubbles]) + ")");
  const r = run(w, 60, { W: 1920, H: 1080 }).pop();
  bad(r.rays === 5 && r.caustics, "Light Rays on: five beams and the ripples");
  run(w, 30, { W: 412, H: 915 });
  const up = w.VizAqua.stats();
  bad(w.count.canvases > made && up.seed === seed, "turned upright: the same fish, their pictures made again for the new shape");
  bad(up.view && up.view[2] > 0 && up.view[1] < 0, "upright: the tank's foot on the screen's foot, water carried on above, the left heap kept (" + JSON.stringify(up.view) + ")");
  const none = world({ noPics: true });
  const n = run(none, 60, {}).pop();
  bad(n.fish === 0 && !n.tank, "the pictures not there (yet): water and bubbles, no fish, nothing broken");
}
// ---- the next-shape buttons: a dip to dark and a new tank; Fish: few to lots
{
  const w = world();
  run(w, 120, {});
  const seed = w.VizAqua.stats().seed, sets = w.VizAqua.stats().sets;
  w.VizAqua.next();
  const s = run(w, 200, {});
  bad(s.some((x) => x.dip > 0.9), "next: dips to dark");
  bad(s[s.length - 1].seed !== seed && s[s.length - 1].sets === sets + 1 && s[s.length - 1].dip === 0, "...then a new set of fish comes in");
  const few = world(), lots = world();
  few.VizCfg.c.aqua.fish = "few"; lots.VizCfg.c.aqua.fish = "lots";
  const a = run(few, 900, {}).pop().fish, b = run(lots, 900, {}).pop().fish;
  bad(a < b, "Fish: Few fewer than Lots (" + a + ", " + b + ")");
  lots.VizCfg.c.aqua.fish = "few";
  bad(run(lots, 900, {}).pop().fish <= a + 1, "Fish changed: the tank keeps going with the new number");
  const off = world();
  off.VizCfg.c.aqua.bubbles = false; off.VizCfg.c.aqua.rays = false;
  const o = run(off, 300, {}).pop();
  bad(o.bubbles === 0 && o.rays === 0 && !o.caustics, "Bubbles and Light Rays off: none");
}
// ---- the wiring
{
  const w = world();
  bad(w.VIZ_STYLES.some((s) => s[0] === "aqua" && s[1] === "Aquarium") && w.VIZ_EDIT.some((s) => s[0] === "aqua" && s[1] === "Aquarium"), "in the visualiser lists");
  const names = w.VIZ_STYLES.map((s) => s[1]);
  bad(names.join() === names.slice().sort((a, b) => a.localeCompare(b)).join(), "the visualisers still A to Z");
  bad(w.VIZ_DEFAULTS.aqua && w.VIZ_DEFAULTS.shown.aqua === true, "its settings and its switch (on)");
  bad(w.VizScene.styles.indexOf("aqua") >= 0 && w.VizClassic.styles.indexOf("aqua") >= 0, "vizscene.js and vizclassic.js draw it");
  const set = read("vizset.js"), viz = read("viz.js"), tvv = read("tvviz.js"), tv = read("tv.html"), vh = read("viz.html"), sw = read("sw.js"), me = read("vizaqua.js");
  const panel = set.slice(set.indexOf('${panel("aqua"'), set.indexOf("`)}", set.indexOf('${panel("aqua"')));
  const labels = (panel.match(/row\("([^"]+)"/g) || []).map((x) => x.slice(5, -1));
  bad(labels.join() === "Fish,Speed,Follow The Music,Bubbles,Light Rays", "its settings page (" + labels.join(", ") + ")");
  bad(labels.every((l) => l.split(" ").every((x) => /^[A-Z]/.test(x))), "its labels in Title Case");
  bad(/aqua: \["vizaqua\.js"\]/.test(viz) && /"vizaqua\.js"/.test(viz.slice(viz.indexOf("VIZ_LATER"), viz.indexOf("VIZ_LATER") + 400)), "viz.js reads the file when it's wanted");
  bad(/style === "aqua" && typeof VizAqua !== "undefined" \? VizAqua/.test(viz) && /style === "aqua" && typeof VizAqua !== "undefined"\) return VizAqua/.test(tvv), "the next-shape buttons and the TV remote make a new tank");
  bad(tv.indexOf('<script src="vizaqua.js"></script>') >= 0 && tv.indexOf("vizaqua.js") < tv.indexOf("vizscene.js") && vh.indexOf("/vizaqua.js") >= 0, "tv.html and viz.html load it before vizscene.js");
  bad(sw.indexOf('"/vizaqua.js"') >= 0 && sw.indexOf('"/aqua-reef.webp"') >= 0 && sw.indexOf('"/aqua-fish.webp"') >= 0, "sw.js keeps it and its pictures");
  bad(fs.existsSync(path.join(STATIC, "aqua-reef.webp")) && fs.existsSync(path.join(STATIC, "aqua-fish.webp")), "its pictures are there");
  bad(!/microsoft|windows|\bxp\b|plus!/i.test(me), "no other maker's names in it");
  bad(!/\?\.|\?\?|catch \{/.test(me.replace(/\/\/.*$/gm, "")), "nothing the 2019 TVs' Chrome 63 can't read (?. ?? catch {})");
}

console.log(JSON.stringify({ ok: !problems.length, problems, notes }));
