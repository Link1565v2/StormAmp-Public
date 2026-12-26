// tests/check_vizslice.py runs this: Neon Slice (static/vizslice.js), the real files in a node vm with stand-in canvases,
// on their own clock, fed made-up music. Prints one JSON line: { ok, problems: [...], notes: {...} }.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const STATIC = path.join(__dirname, "..", "static");
const read = (f) => fs.readFileSync(path.join(STATIC, f), "utf8").replace(/\r\n/g, "\n");
const problems = [], notes = {};
const bad = (c, what) => { if (!c) problems.push(what); };
const seeded = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ---- the stand-ins: a 2D canvas that takes anything asked of it (counting what's drawn), a page, a clock
function world(opt) {
  opt = opt || {};
  const count = { canvases: 0, ops: 0, nan: false };
  const grad = { addColorStop() {} };
  const ctx2d = () => new Proxy({ imageSmoothingEnabled: true, globalAlpha: 1, globalCompositeOperation: "source-over", lineWidth: 1 }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "createLinearGradient" || k === "createRadialGradient") return () => grad;
      return (...a) => { count.ops++; if (a.some((v) => typeof v === "number" && !isFinite(v))) count.nan = true; };
    },
    set(t, k, v) { t[k] = v; if (k === "globalAlpha" && !(v >= 0 && v <= 1)) count.badAlpha = v; return true; } });
  const clock = { t: 1000 }, M = {};
  for (const k of Object.getOwnPropertyNames(Math)) M[k] = Math[k];
  M.random = seeded(opt.seed || 7);
  const ctx = { console, Math: M, JSON, Date, Float32Array, Uint8Array, Uint8ClampedArray, Int16Array, Int32Array, Uint16Array, isFinite, Array, Object, Map, Set, Number, String, isNaN, parseInt,
    document: { createElement: () => { count.canvases++; return { width: 0, height: 0, addEventListener() {}, getContext: (k) => (k === "2d" ? ctx2d() : null) }; } },
    localStorage: { getItem: () => null, setItem() {} }, performance: { now: () => clock.t },
    matchMedia: (q) => ({ matches: !!opt.reduce && /reduce/.test(q) }) };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ["vizset.js", "vizslice.js", "vizscene.js", "vizclassic.js"])
    vm.runInContext(read(f) + "\n;this.VizCfg = VizCfg; this.VIZ_STYLES = VIZ_STYLES; this.VIZ_EDIT = VIZ_EDIT; this.VIZ_DEFAULTS = VIZ_DEFAULTS;" +
      (f === "vizslice.js" ? "this.VizSlice = VizSlice; this.vizSliceGlow = vizSliceGlow; this.VIZ_SLICE_PULSE = VIZ_SLICE_PULSE; this.VIZ_SLICE_BEAT_GAP = VIZ_SLICE_BEAT_GAP; this.VIZ_SLICE_STAGES = VIZ_SLICE_STAGES;" : "") +
      (f === "vizscene.js" ? "this.VizScene = VizScene;" : "") + (f === "vizclassic.js" ? "this.VizClassic = VizClassic;" : ""), ctx, { filename: f });
  ctx.clock = clock; ctx.count = count; ctx.g = ctx2d();
  return ctx;
}
// frames at 60 a second; music: levels swaying, a beat at `bpm` (0: none), `miss`: that share of beats not heard
function run(w, frames, o) {
  o = o || {};
  const W = o.W || 1280, H = o.H || 720, lv = new Float32Array(64), out = [], beats = [];
  const per = o.bpm ? 60 / o.bpm : 0;
  w.nb = w.nb || 0;
  for (let i = 0; i < frames; i++) {
    w.clock.t += 1000 / 60;
    w.tt = (w.tt || 0) + 1 / 60;
    const t = w.tt;
    for (let b = 0; b < 64; b++) lv[b] = o.quiet ? 0 : Math.max(0, 0.45 - b * 0.005 + 0.25 * Math.sin(t * 2 + b * 0.3));
    let beat = 0;
    if (per && t >= w.nb) { w.nb += per; if (!(o.miss && w.Math.random() < o.miss)) { beat = 0.9; beats.push(t); } }
    else if (!per) w.nb = t;
    w.VizClassic.draw("slice", w.g, {}, { W, H, dt: 1 / 60, lv, beat, energy: o.quiet ? 0 : 0.5 + 0.2 * Math.sin(t * 0.5), lite: !!o.lite });
    out.push(JSON.parse(JSON.stringify(w.VizSlice.stats())));
  }
  out.beats = beats;
  return out;
}

// ---- the cubes come in time: cut on the beat, the blades go to them, the halves and sparks go away again
{
  const w = world();
  const cutAt = [];
  let last = 0;
  const s = run(w, 60 * 40, { bpm: 120 });
  for (let i = 0; i < s.length; i++) { if (s[i].cuts > last) cutAt.push((i + 1) / 60); last = s[i].cuts; }
  const end = s[s.length - 1];
  bad(Math.abs(end.period - 0.5) < 0.02, "the tempo learned: 120 a minute is a beat every 0.5 s (" + end.period.toFixed(3) + ")");
  // (after the first few seconds, each cut lands on a beat: within a frame or two of one)
  const beats = s.beats, late = cutAt.filter((t) => t > 10);
  const off = late.map((t) => Math.min.apply(null, beats.map((b) => Math.abs(b - t))));
  const onBeat = off.filter((d) => d < 0.05).length;
  notes.cuts = { n: late.length, onBeat, worst: +Math.max.apply(null, off).toFixed(3) };
  bad(late.length >= 25 && onBeat >= late.length * 0.95, "the cuts land on the beat (" + onBeat + " of " + late.length + ")");
  bad(end.cuts === end.spawned - end.cubes, "every cube that came in was cut (" + end.cuts + " of " + (end.spawned - end.cubes) + ")");
  bad(Math.max.apply(null, s.map((x) => x.halves)) <= 2 * 36 + 4 && Math.max.apply(null, s.map((x) => x.sparks)) <= 110 && Math.max.apply(null, s.map((x) => x.cubes)) <= 36, "never too many things at once");
  // (Normal: a cube on every beat, now and then a pair)
  notes.perBeat = +(end.spawned / s.beats.length).toFixed(2);
  bad(end.spawned >= s.beats.length * 0.95, "a cube on every beat (" + end.spawned + " for " + s.beats.length + " beats)");
  // (the blades never hold still between cuts: a person holding them)
  { const b = w.VizSlice._blades()[0], d0 = b.dir.slice(); run(w, 20, { bpm: 120 }); notes.wobble = +Math.hypot(b.dir[0] - d0[0], b.dir[1] - d0[1], b.dir[2] - d0[2]).toFixed(3); bad(notes.wobble > 0.005, "the blades move like held ones, never frozen"); }
  bad(!w.count.nan && w.count.badAlpha === undefined, "no broken numbers drawn");
  // the blades: each cube cut by its own blade, the blade's tip near the cube when it's cut
  const w2 = world({ seed: 11 });
  run(w2, 60 * 8, { bpm: 128 });
  let near = 0, all = 0;
  for (let i = 0; i < 60 * 20; i++) {
    const cubes = w2.VizSlice._cubes().map((c) => ({ c, a: c.arrive })), now = w2.tt + 1 / 60;
    const due = cubes.filter((x) => x.a <= now && x.a > now - 1 / 60);
    if (due.length) {
      run(w2, 0, {});
      for (const d of due) {
        const bl = w2.VizSlice._blades()[d.c.side], H = bl.hilt;
        // (the blade's line passes near the cube's middle as it's cut)
        const C = [d.c.x - H[0], d.c.y - H[1], 2.9 - H[2]], k = C[0] * bl.dir[0] + C[1] * bl.dir[1] + C[2] * bl.dir[2];
        const dist = Math.hypot(C[0] - bl.dir[0] * k, C[1] - bl.dir[1] * k, C[2] - bl.dir[2] * k);
        all++; if (dist < 0.4) near++;
      }
    }
    run(w2, 1, { bpm: 128 });
  }
  notes.bladeNear = near + "/" + all;
  bad(all >= 10 && near >= all * 0.85, "the blade is at the cube when it's cut (" + near + " of " + all + ")");
  // a beat not heard now and then: the tick carries on, the tempo holds
  const w3 = world({ seed: 5 });
  const m = run(w3, 60 * 30, { bpm: 100, miss: 0.3 });
  bad(Math.abs(m[m.length - 1].period - 0.6) < 0.03, "a third of the beats missed: the tempo still right (" + m[m.length - 1].period.toFixed(3) + ")");
  bad(m[m.length - 1].spawned > 20, "...and the cubes keep coming (" + m[m.length - 1].spawned + ")");
  // quiet: no cubes
  const q = world();
  const qs = run(q, 60 * 10, { quiet: true });
  bad(qs[qs.length - 1].spawned === 0, "no music: no cubes");
  // two minutes: no canvas made frame by frame
  const made = w.count.canvases; run(w, 60 * 120, { bpm: 140 });
  bad(w.count.canvases - made <= 2, "two minutes: no canvas made frame by frame (" + (w.count.canvases - made) + ")");
}

// ---- the lights on the beat, for photosensitivity: eased, capped, beats apart, never a jump
{
  const w = world();
  const s = run(w, 900, { bpm: 600 });   // (a beat asked for 10 times a second)
  let maxGlow = 0, maxStep = 0, rises = 0, lastRise = -1e9, minGap = 1e9;
  for (let i = 2; i < s.length; i++) {
    maxGlow = Math.max(maxGlow, s[i].glow);
    maxStep = Math.max(maxStep, Math.abs(s[i].light - s[i - 1].light));
    if (s[i].glow > s[i - 1].glow + 1e-6 && !(s[i - 1].glow > s[i - 2].glow + 1e-6)) { rises++; minGap = Math.min(minGap, (i - lastRise) * 1000 / 60); lastRise = i; }
  }
  notes.glow = { maxGlow: +maxGlow.toFixed(3), maxLightStep: +maxStep.toFixed(4), swells: rises, minGapMs: Math.round(minGap) };
  bad(maxGlow <= 1 + 1e-9, "a beat's swell is at most 1 (then scaled to VIZ_SLICE_PULSE)");
  bad(w.VIZ_SLICE_PULSE <= 0.25, "the lights brighten at most 25% on a beat (VIZ_SLICE_PULSE " + w.VIZ_SLICE_PULSE + ")");
  bad(Math.max.apply(null, s.map((x) => x.light)) <= 1 + w.VIZ_SLICE_PULSE + 1e-9, "the lights never past their cap");
  bad(maxStep < 0.03, "the lights change only a little from one frame to the next (" + maxStep.toFixed(4) + ")");
  bad(minGap >= w.VIZ_SLICE_BEAT_GAP - 20, "swells at least " + w.VIZ_SLICE_BEAT_GAP + " ms apart (" + Math.round(minGap) + ")");
  bad(w.vizSliceGlow(0) === 0 && w.vizSliceGlow(100) > 0 && w.vizSliceGlow(100) < 1 && w.vizSliceGlow(2900) < 0.01, "a swell eases in from nothing and fades away");
  const r = world({ reduce: true }), rs = run(r, 600, { bpm: 120 });
  bad(rs.every((x) => x.glow === 0) && rs[rs.length - 1].sparks === 0, "Reduce Motion: no swells, no sparks");
  const z = world(); z.VizCfg.c.slice.music = 0;
  bad(run(z, 600, { bpm: 120 }).every((x) => x.glow === 0), "Follow The Music at 0: no swells");
}

// ---- the stages, lite, sizes
{
  const w = world();
  w.VizCfg.c.slice.stage = "pillars";
  const a = run(w, 30, { bpm: 120 }).pop();
  bad(a.stage === "pillars" && a.dip === 0 || a.dip < 1, "a stage picked shows (" + a.stage + ")");
  w.VizCfg.c.slice.stage = "arena";
  const b = run(w, 150, { bpm: 120 });
  bad(b.some((x) => x.dip > 0.95) && b[b.length - 1].stage === "arena" && b[b.length - 1].dip === 0, "another stage picked: through the dark to it");
  w.VizCfg.c.slice.stage = "turns"; run(w, 10, {}); const was = w.VizSlice.stats().stage; w.VizSlice.next();
  const c = run(w, 150, { bpm: 120 }).pop();
  bad(c.stage !== was && c.dip === 0, "Take Turns: the next-shape button goes to another stage (" + was + " to " + c.stage + ")");
  const t = run(w, 60 * 250, { W: 320, H: 180, bpm: 120 });
  bad(t[t.length - 1].stage !== c.stage, "...and so do four minutes");
  for (const st of ["tunnel", "pillars", "arena"]) for (const lite of [false, true]) {
    const o = world({ seed: 3 }); o.VizCfg.c.slice.stage = st;
    run(o, 300, { bpm: 128, lite, W: 1920, H: 1080 });
    const ops = o.count.ops; run(o, 60, { bpm: 128, lite, W: 1920, H: 1080 });
    notes["ops_" + st + (lite ? "_lite" : "")] = Math.round((o.count.ops - ops) / 60);
    bad(!o.count.nan, st + (lite ? " (lite)" : "") + ": no broken numbers");
  }
  bad(notes.ops_tunnel_lite < notes.ops_tunnel && notes.ops_arena_lite < notes.ops_arena, "lite draws less");
  for (const [W, H] of [[412, 915], [1920, 1080], [2560, 1080], [200, 120]]) {
    const o = world(); run(o, 200, { bpm: 128, W, H });
    bad(!o.count.nan, W + "x" + H + ": no broken numbers");
  }
}

// ---- the wiring
{
  const w = world();
  bad(w.VIZ_STYLES.some((s) => s[0] === "slice" && s[1] === "Neon Slice") && w.VIZ_EDIT.some((s) => s[0] === "slice" && s[1] === "Neon Slice"), "in the visualiser lists");
  const names = w.VIZ_STYLES.map((s) => s[1]), edits = w.VIZ_EDIT.map((s) => s[1]);
  bad(names.join() === names.slice().sort((a, b) => a.localeCompare(b)).join(), "the visualisers still A to Z");
  bad(w.VIZ_DEFAULTS.slice && w.VIZ_DEFAULTS.shown.slice === true, "its settings and its switch (on)");
  bad(w.VizScene.styles.indexOf("slice") >= 0 && w.VizClassic.styles.indexOf("slice") >= 0, "vizscene.js and vizclassic.js draw it");
  const set = read("vizset.js"), viz = read("viz.js"), tvv = read("tvviz.js"), tv = read("tv.html"), vh = read("viz.html"), sw = read("sw.js"), me = read("vizslice.js"), pick = read("vizpick.js");
  const panel = set.slice(set.indexOf('${panel("slice"'), set.indexOf("`)}", set.indexOf('${panel("slice"')));
  const labels = (panel.match(/row\("([^"]+)"/g) || []).map((x) => x.slice(5, -1));
  bad(labels.join() === "Stage,Colours,Cubes,Speed,Follow The Music", "its settings page (" + labels.join(", ") + ")");
  bad(labels.every((l) => l.split(" ").every((x) => /^[A-Z]/.test(x))), "its labels in Title Case");
  bad(/slice: \["vizslice\.js"\]/.test(viz) && /"vizslice\.js"/.test(viz.slice(viz.indexOf("VIZ_LATER"), viz.indexOf("VIZ_LATER") + 400)), "viz.js reads the file when it's wanted");
  bad(/style === "slice" && typeof VizSlice !== "undefined" \? VizSlice/.test(viz) && /style === "slice" && typeof VizSlice !== "undefined"\) return VizSlice/.test(tvv), "the next-shape buttons and the TV remote go to the next stage");
  bad(/slice: \{ k: "stage", auto: \["turns", "Take Turns"\]/.test(pick), "its stages in the visualiser menu");
  bad(tv.indexOf('<script src="vizslice.js"></script>') >= 0 && tv.indexOf("vizslice.js") < tv.indexOf("vizscene.js") && vh.indexOf("/vizslice.js") >= 0 && vh.indexOf("/vizslice.js") < vh.indexOf("/vizscene.js"), "tv.html and viz.html load it before vizscene.js");
  bad(sw.indexOf('"/vizslice.js"') >= 0, "sw.js keeps it");
  bad(!/beat ?saber|beat games|oculus|meta quest/i.test(me + panel), "no game's or maker's names in it");
  bad(!/\?\.|\?\?|catch \{|\.\.\.[a-z]/i.test(me.replace(/\/\/.*$/gm, "")), "nothing the 2019 TVs' Chrome 63 can't read (?. ?? catch {} spread)");
}

console.log(JSON.stringify({ ok: !problems.length, problems, notes }));
