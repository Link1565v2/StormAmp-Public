// tests/check_vizscene.py runs this: the basic visualisers (vizscene.js: Thunderstorm, Starfield, Oscilloscope,
// Lava Lamp; vizvapor.js: Vaporwave; vizpsalm.js: Psalms; vizpipes.js: Pipes), the real files in a node vm with stand-in canvases and WebGL, on their own clock,
// fed made-up music. Prints one JSON line: { ok, problems: [...], notes: {...} }.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const STATIC = path.join(__dirname, "..", "static");
const read = (f) => fs.readFileSync(path.join(STATIC, f), "utf8").replace(/\r\n/g, "\n");
const problems = [], notes = {};
const bad = (c, what) => { if (!c) problems.push(what); };

// ---- JavaScript without its comments, strings and regular expressions (audit 4 Dec, for the Chrome 63 check): each
// string left as "", a template as ("" + (what its ${} hold) + ""), a regular expression as /x/ (theirs listed in regs),
// so what's left is code only and still parses. A "/" starts a regular expression where a value can't end.
function bare(src) {
  const regs = [];
  let out = "", i = 0;
  const n = src.length;
  const last = () => { const m = /([\w$]+|[^\s\w$])\s*$/.exec(out.slice(-80)); return m ? m[1] : ""; };
  const KEYWORD = /^(return|typeof|case|in|of|do|else|void|delete|throw|new|instanceof|yield|await)$/;
  function str(q) { i++; while (i < n && src[i] !== q) { if (src[i] === "\\") i++; i++; } i++; out += '""'; }
  function template() {
    i++; out += '(""';
    while (i < n && src[i] !== "`") {
      if (src[i] === "\\") { i += 2; continue; }
      if (src[i] === "$" && src[i + 1] === "{") { i += 2; out += " + ("; code("}"); i++; out += ")"; continue; }
      if (src[i] === "\n") out += "\n";              // (lines kept, so a finding's line number is the file's)
      i++;
    }
    i++; out += ' + "")';
  }
  function code(until) {
    let depth = 0;
    while (i < n) {
      const c = src[i], d = src[i + 1];
      if (until && c === until && !depth) return;
      if (c === "/" && d === "/") { while (i < n && src[i] !== "\n") i++; continue; }
      if (c === "/" && d === "*") { const e = src.indexOf("*/", i + 2); out += " " + src.slice(i, e < 0 ? n : e).replace(/[^\n]/g, ""); i = e < 0 ? n : e + 2; continue; }
      if (c === '"' || c === "'") { str(c); continue; }
      if (c === "`") { template(); continue; }
      if (c === "/") {
        const p = last();
        if (!p || KEYWORD.test(p) || !/^[\w$)\]]/.test(p)) {
          const from = i; let cls = false; i++;
          while (i < n && (cls || src[i] !== "/") && src[i] !== "\n") { if (src[i] === "\\") i++; else if (src[i] === "[") cls = true; else if (src[i] === "]") cls = false; i++; }
          i++; regs.push(src.slice(from, i));
          while (i < n && /[a-z]/.test(src[i])) i++;
          out += "/x/"; continue;
        }
      }
      if (c === "{") depth++; else if (c === "}") depth--;
      out += c; i++;
    }
  }
  code("");
  return { code: out, regs };
}
// What in it the 2019 Samsung TVs' Chrome 63 can't read or hasn't got ([] none): b from bare()
function chrome63(b) {
  const c = b.code, found = [];
  const look = (re, what) => { const m = re.exec(c); if (m) found.push(what + " (line " + c.slice(0, m.index).split("\n").length + ": " + m[0].trim() + ")"); };
  look(/\?\.(?!\d)/, "?.");
  look(/\?\?/, "??");
  look(/(\|\||&&)=/, "||= or &&=");
  look(/\bcatch\s*\{/, "catch { without its (e)");
  look(/(?<![\w$.])\d\w*_\w*/, "a number with _ in it");
  look(/\bBigInt\b|(?<![\w$.])\d+n\b/, "BigInt");
  look(/\bclass\s+[\w$]+[^{;]*\{|(?<![\w$)\]])#[a-zA-Z_]/, "a class (its fields aren't looked into here: Chrome 63 has no class fields)");
  look(/\bObject\s*\.\s*(fromEntries|hasOwn)\b/, "Object.fromEntries / Object.hasOwn");
  look(/\.\s*(flatMap|flat|allSettled|matchAll|replaceAll|trimStart|trimEnd|findLast|findLastIndex|replaceChildren|toggleAttribute)\s*\(/, "a method Chrome 63 hasn't got");
  look(/\b(globalThis|structuredClone|queueMicrotask|AbortController)\b/, "something Chrome 63 hasn't got");
  for (const r of b.regs) if (/\(\?<[a-zA-Z_$]/.test(r)) found.push("a named group in a regular expression: " + r);
  return found;
}

// ---- a stand-in 2D canvas: records what's drawn
function ctx2d(tag) {
  const rec = { tag, calls: {}, radial: 0, moveTo: 0, alphaMax: 0, fills: [] };
  const grad = () => ({ addColorStop() {} });
  const g = new Proxy({}, {
    get(o, k) {
      if (k === "rec") return rec;
      if (k in o) return o[k];
      if (k === "createRadialGradient") return () => { rec.radial++; return grad(); };
      if (k === "createLinearGradient") return grad;
      if (k === "createImageData") return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (k === "moveTo") return () => { rec.moveTo++; };
      return (...a) => { rec.calls[k] = (rec.calls[k] || 0) + 1; };
    },
    set(o, k, v) { o[k] = v; if (k === "globalAlpha") rec.alphaMax = Math.max(rec.alphaMax, v); return true; },
  });
  return g;
}
// (the browser's own colour parsing, for vizset.js's palettes: #rrggbb only)
function parsingCtx() { let v = "#000000"; return { set fillStyle(x) { v = /^#[0-9a-f]{6}$/i.test(x) ? x.toLowerCase() : "#808080"; }, get fillStyle() { return v; } }; }

function world(reduce, pic) {
  const clock = { t: 1000 };
  const doc = { createElement: () => ({ width: 0, height: 0, getContext: (k) => (k === "2d" ? Object.assign(ctx2d("off"), parsingCtx()) : null) }) };
  const ctx = {
    console, Math, JSON, Date, Float32Array, Uint8Array, Uint8ClampedArray, Uint32Array, Array, Object, Map, Set, Number, String, isNaN,
    document: doc, localStorage: { getItem: () => null, setItem() {} },
    performance: { now: () => clock.t },
    matchMedia: (q) => ({ matches: !!reduce && /reduce/.test(q) }),
  };
  ctx.window = ctx;
  // (pic: a stand-in for Thunderstorm's picture, there at once; without it, no Image at all - the drawn sky)
  if (pic) ctx.Image = function () { const im = { naturalWidth: 1448, naturalHeight: 1086, width: 1448, height: 1086, onload: null };
    Object.defineProperty(im, "src", { set(v) { im._src = v; if (im.onload) im.onload(); }, get() { return im._src; } }); return im; };
  // (palettes: the parse in vizset.js asks a 2D context to normalise a colour)
  doc.createElement = () => ({ width: 0, height: 0, getContext: (k) => (k === "2d" ? new Proxy(parsingCtx(), { get(o, p) { if (p in o) return o[p]; if (p === "createRadialGradient" || p === "createLinearGradient") return () => ({ addColorStop() {} }); if (p === "createImageData") return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }); return () => { ctx.ops = (ctx.ops || 0) + 1; }; }, set(o, p, v) { o[p] = v; return true; } }) : null) });
  vm.createContext(ctx);
  for (const f of ["vizset.js", "vizvapor.js", "vizpsalm.js", "vizscene.js", "vizclassic.js", "vizpipes.js"]) vm.runInContext(read(f) + "\n;this.VizCfg = VizCfg; this.VizPal = VizPal; " + (f === "vizscene.js" ? "this.VizScene = VizScene; this.vizStormStrike = vizStormStrike; this.vizStormFlash = vizStormFlash; this.VIZ_STORM_GAP = VIZ_STORM_GAP; this.VIZ_STORM_CAP = VIZ_STORM_CAP; this.VIZ_STORM_SITES = VIZ_STORM_SITES; this.vizStormSite = vizStormSite; this.vizStormView = vizStormView; this.vizStormFrame = vizStormFrame; this.vizStormShape = vizStormShape; this.vizStormAnim = vizStormAnim; this.VIZ_STORM_PICS = VIZ_STORM_PICS; this.VIZ_STORM_PIC = VIZ_STORM_PIC; this.VIZ_STORM_TURN = VIZ_STORM_TURN; this.VIZ_STORM_THEME = VIZ_STORM_THEME; this.VIZ_STORM_XMAS = VIZ_STORM_XMAS; this.VIZ_STORM_SKY = VIZ_STORM_SKY; this.vizStormSky = vizStormSky;" : "") + (f === "vizpipes.js" ? "this.VizPipes = VizPipes; this.vizPipeNext = vizPipeNext; this.vizPipeScreen = vizPipeScreen; this.VIZ_PIPE_DIRS = VIZ_PIPE_DIRS;" : "") + (f === "vizclassic.js" ? "this.VizClassic = VizClassic;" : "") + (f === "vizpsalm.js" ? "this.VizPsalm = VizPsalm; this.VIZ_PSALM_SCENES = VIZ_PSALM_SCENES; this.VIZ_PSALM_TURN = VIZ_PSALM_TURN; this.VIZ_PSALM_VERSES = VIZ_PSALM_VERSES; this.VIZ_PSALM_PAGE = VIZ_PSALM_PAGE; this.vizPsalmGlow = vizPsalmGlow;" : "") + (f === "vizvapor.js" ? "this.VizVapor = VizVapor; this.VIZ_VAPOR_SCENES = VIZ_VAPOR_SCENES; this.VIZ_VAPOR_TURN = VIZ_VAPOR_TURN; this.vizVaporLift = vizVaporLift;" : "") + (f === "vizset.js" ? "this.VIZ_STYLES = VIZ_STYLES; this.VIZ_EDIT = VIZ_EDIT; this.VIZ_GL = VIZ_GL; this.VIZ_DEFAULTS = VIZ_DEFAULTS;" : ""), ctx, { filename: f });
  ctx.clock = clock;
  return ctx;
}
// made-up music: quiet (0..1 loudness), a beat every `every` ms
function music(loud, t) {
  const lv = new Float32Array(64);
  for (let b = 0; b < 64; b++) lv[b] = Math.max(0, Math.min(1, loud * (0.9 - b / 100) * (0.8 + 0.2 * Math.sin(t / 300 + b))));
  return lv;
}

// ---- 1. Thunderstorm's lightning limits: never more than one strike in 1.5 s, eased, capped
{
  const W = world(false);
  const st = { last: -1e9 };
  let strikes = [], t = 0;
  for (let i = 0; i < 60 * 60; i++) { t += 1000 / 60; if (W.vizStormStrike(st, t, i % 20 === 0 ? 1 : 0, 0.25)) strikes.push(t); }   // (a full beat every 333 ms)
  let minGap = Infinity;
  for (let i = 1; i < strikes.length; i++) minGap = Math.min(minGap, strikes[i] - strikes[i - 1]);
  bad(minGap >= 1500, `lightning strikes ${minGap.toFixed(0)} ms apart (never under 1500)`);
  let maxIn1s = 0;
  for (const s of strikes) maxIn1s = Math.max(maxIn1s, strikes.filter((x) => x >= s && x < s + 1000).length);
  bad(maxIn1s <= 1, `${maxIn1s} strikes in one second (at most 1; the photosensitivity guideline allows 3)`);
  notes.strikesPerMinute = strikes.length;
  let peak = 0, step = 0, prev = 0;
  for (let a = 0; a <= 2000; a += 1000 / 60) { const v = W.vizStormFlash(a); peak = Math.max(peak, v); step = Math.max(step, Math.abs(v - prev)); prev = v; }
  bad(W.vizStormFlash(0) === 0, "a flash starts from nothing (no jump to bright)");
  bad(peak <= 1.0001 && peak > 0.9, `the flash's own curve peaks at ${peak.toFixed(2)}`);
  const capStep = step * W.VIZ_STORM_CAP;
  bad(capStep <= 0.06, `the flash changes by ${capStep.toFixed(3)} of white in a frame at most (under 0.06)`);
  bad(W.VIZ_STORM_CAP <= 0.25, "a flash at most a quarter of the way to white");
  bad(W.vizStormFlash(1700) === 0 && W.vizStormFlash(-5) === 0, "no flash before a strike or long after");
  notes.flashStepPerFrame = +capStep.toFixed(3);
}

// run one of the 2D ones for `secs` at the given loudness: what the main canvas saw
function run2d(W, style, secs, loud, opt) {
  opt = opt || {};
  const g = ctx2d("main"), cv = { width: opt.w || 720, height: opt.h || 405 };
  let frames = 0, moves = 0, radial = 0;
  for (let i = 0; i < secs * 60; i++) {
    W.clock.t += 1000 / 60;
    const lv = music(loud, W.clock.t), beat = opt.beats && i % 24 === 0 ? 1 : 0;
    let energy = 0; for (const x of lv) energy += x; energy /= 64;
    const m0 = g.rec.moveTo, r0 = g.rec.radial;
    W.VizClassic.draw(style, g, cv, { lite: !!opt.lite, W: cv.width, H: cv.height, dpr: 1, lv, pk: lv, beat, energy, t: W.clock.t / 1000, dt: 1 / 60, n: 64, step: 1 });
    if (i > 60) { moves += g.rec.moveTo - m0; radial += g.rec.radial - r0; frames++; }
  }
  return { moves: moves / frames, radial, rec: g.rec };
}

// ---- 2. every 2D one draws, every size, the TV's lite way too, without throwing
{
  const W = world(false);
  for (const s of ["storm", "stars", "scope", "lava"]) for (const sz of [[720, 405], [405, 720], [1080, 1080], [640, 360]]) for (const lite of [false, true]) {
    try { run2d(W, s, 1, 0.6, { w: sz[0], h: sz[1], lite, beats: true }); } catch (e) { problems.push(`${s} at ${sz.join("x")}${lite ? " (TV)" : ""}: ${e.message}`); }
  }
  for (const s of ["storm", "stars", "scope", "lava", "vapor", "psalm"]) bad(W.VizClassic.styles.indexOf(s) >= 0, `VizClassic hands ${s} its frames`);
  for (const sc of ["shepherd", "rose", "star", "song", "bow", "tomb", "turns"]) for (const sz of [[720, 405], [405, 720], [1080, 1080], [640, 360], [1080, 2400], [2400, 1080]]) for (const lite of [false, true]) {
    W.VizCfg.c.psalm.scene = sc;
    try { run2d(W, "psalm", 2, 0.6, { w: sz[0], h: sz[1], lite, beats: true }); } catch (e) { problems.push(`psalm ${sc} at ${sz.join("x")}${lite ? " (TV)" : ""}: ${e.message}`); }
  }
  for (const sc of ["grid", "drive", "city", "sea", "turns"]) for (const sz of [[720, 405], [405, 720], [1080, 1080], [640, 360]]) for (const lite of [false, true]) {
    W.VizCfg.c.vapor.scene = sc; W.VizCfg.c.vapor.scanlines = lite;
    try { run2d(W, "vapor", 1.5, 0.6, { w: sz[0], h: sz[1], lite, beats: true }); } catch (e) { problems.push(`vapor ${sc} at ${sz.join("x")}${lite ? " (TV)" : ""}: ${e.message}`); }
  }
  for (const shape of ["line", "circle", "xy"]) { W.VizCfg.c.scope.shape = shape; try { run2d(W, "scope", 0.5, 0.5); } catch (e) { problems.push(`scope ${shape}: ${e.message}`); } }
}

// ---- 3. the rain gets heavier with loudness; lightning lights the sky only without Reduce Motion
{
  const W = world(false);
  W.VizCfg.c.storm.lightning = false;
  const quiet = run2d(W, "storm", 2, 0.1).moves, loud = run2d(W, "storm", 2, 0.9).moves;
  bad(loud > quiet * 2, `rain: ${loud.toFixed(0)} drops loud against ${quiet.toFixed(0)} quiet (should be well over twice)`);
  notes.rainQuietLoud = [Math.round(quiet), Math.round(loud)];
  W.VizCfg.c.storm.lightning = true;
  const lit = run2d(W, "storm", 8, 0.8, { beats: true });
  bad(lit.radial > 0, "with lightning on and beats, the sky's lit");
  const R = world(true);
  const calm = run2d(R, "storm", 8, 0.8, { beats: true });
  bad(calm.radial === 0, `Reduce Motion: no flash over the sky (${calm.radial} drawn)`);
  W.VizCfg.c.storm.flash = 0;
  const none = run2d(W, "storm", 8, 0.8, { beats: true });
  bad(none.radial === 0, "Flash Brightness at 0: no flash");
}

// ---- 3b. Thunderstorm: the user's picture behind it, each bolt out of its clouds onto its mountains (2026-11-26)
{
  const W = world(false, true);
  bad(/storm-night\.webp/.test(read("vizscene.js")), "Thunderstorm loads storm-night.webp");
  bad(fs.existsSync(path.join(STATIC, "storm-night.webp")) && fs.statSync(path.join(STATIC, "storm-night.webp")).size < 400000, "static/storm-night.webp is there (and small)");
  bad(/"\/storm-night\.webp"/.test(read("sw.js")), "sw.js keeps the picture for offline");
  // the places: from high in the clouds down onto the skyline, nowhere near the tall trees on the left
  for (const t of W.VIZ_STORM_SITES) bad(t[1] >= 15 && t[1] <= 35 && t[3] >= 38 && t[3] <= 50 && t[3] - t[1] >= 6 && t[2] >= 18 && t[0] >= 15, `a strike place in the clouds and onto the mountains: ${t.join(",")}`);
  // every screen shape: only places that show, never the same one twice running, and some always there
  for (const [w, h] of [[1280, 720], [720, 405], [1080, 1080], [405, 720], [390, 844], [1024, 768]]) {
    const v = W.vizStormView(w, h, 1448, 1086);
    bad(v.w >= w - 0.5 && v.h >= h - 0.5 && Math.abs(v.w / v.h - 1448 / 1086) < 1e-6, `${w}x${h}: the picture fills the screen, never stretched`);
    let last = -1, outside = 0, same = 0, used = new Set();
    for (let i = 0; i < 300; i++) {
      const k = W.vizStormSite(v, w, h, last, Math.random);
      if (k < 0) { outside++; break; }
      const t = W.VIZ_STORM_SITES[k];
      for (let j = 0; j < 4; j += 2) { const x = v.x + t[j] / 100 * v.w, y = v.y + t[j + 1] / 100 * v.h; if (x < 0 || x > w || y < 0 || y > h) outside++; }
      if (k === last) same++;
      last = k; used.add(k);
    }
    bad(outside === 0 && same === 0 && used.size >= 3, `${w}x${h}: strikes only where they show, never the same twice running (${used.size} places used, ${outside} off screen, ${same} repeats)`);
  }
  // a phone held upright: the picture across to what it's of (its fx), still filling the screen, never a gap; every
  // picture and Christmas version keeps at least two strike places there (2026-12-01, the user's: "looks pretty bad")
  {
    const v0 = W.vizStormView(390, 844, 1448, 1086), vk = W.vizStormView(390, 844, 1448, 1086, 72), vEdge = W.vizStormView(390, 844, 1448, 1086, 100);
    bad(Math.abs(v0.x - (390 - v0.w) / 2) < 1e-6 && Math.abs(vk.x + 0.72 * vk.w - 195) < 1e-6 && vEdge.x + vEdge.w >= 390 - 1e-6 && vEdge.x + vEdge.w < 391 && W.vizStormView(1920, 1080, 1448, 1086, 90).x === 0,
      "fx: the middle without it, across to it upright (Mario's castle), at most to the picture's edge, no gap; a wide screen as before");
    const few = [], picDim = (f) => { const b = fs.readFileSync(path.join(STATIC, f)), c = b.toString("ascii", 12, 16);
      return c === "VP8X" ? [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)] : c === "VP8L" ? [1 + (b.readUInt32LE(21) & 0x3fff), 1 + ((b.readUInt32LE(21) >> 14) & 0x3fff)]
        : [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]; };
    bad(picDim("storm-night.webp").join() === "1448,1086" && picDim("storm-stark.webp").join() === "1672,941", "picDim: a picture's size from its webp header");
    for (const k of W.VIZ_STORM_PICS) for (const xm of [false, true]) {
      const e = xm ? W.VIZ_STORM_XMAS[k] : W.VIZ_STORM_PIC[k];
      if (!e) continue;
      const [pw, ph] = picDim(e.file);
      const sites = xm && e.sites || W.VIZ_STORM_PIC[k].sites, fx = xm && e.fx != null ? e.fx : W.VIZ_STORM_PIC[k].fx, keep = xm && e.keep || W.VIZ_STORM_PIC[k].keep;
      bad(fx == null || fx >= 0 && fx <= 100, `${k}${xm ? " (Christmas)" : ""}: fx a percent across (${fx})`);
      bad(!keep || keep[0] >= 0 && keep[1] <= 100 && keep[1] - keep[0] >= 20, `${k}${xm ? " (Christmas)" : ""}: keep a span across (${keep})`);
      // Whole Scene (keep): the span all there on the square art box and upright, never smaller than the whole picture
      if (keep) for (const [w, h] of [[720, 720], [390, 844]]) {
        const v = W.vizStormView(w, h, pw, ph, fx, keep);
        bad(v.x + keep[0] / 100 * v.w >= -0.5 && v.x + keep[1] / 100 * v.w <= w + 0.5 && (v.w >= w - 0.5 || v.h >= h - 0.5),
          `${k}${xm ? " (Christmas)" : ""} ${w}x${h}: what it's of all shows (${keep}), shrunk at most to the whole picture`);
      }
      // and on a screen wider than the picture, all of it top to bottom, in the middle; Fill Screen still fills, so the
      // two differ there (2026-12-04, the user's: the switch did nothing on a PC's wide screen); a screen nearly the
      // picture's shape (under a tenth of its height cut) just fills, no slivers at the sides
      if (keep) for (const [w, h] of [[1920, 1080], [2560, 1080], [3440, 1440], [1280, 720]]) {
        const v = W.vizStormView(w, h, pw, ph, fx, keep), f = W.vizStormView(w, h, pw, ph, fx, null), cut = 1 - (h / ph) / (w / pw);
        bad(f.w >= w - 0.5 && f.h >= h - 0.5, `${k}${xm ? " (Christmas)" : ""} ${w}x${h}: Fill Screen fills`);
        if (cut > 0.1) bad(Math.abs(v.h - h) < 0.5 && Math.abs(v.y) < 0.5 && Math.abs(v.x - (w - v.w) / 2) < 0.5 && v.w < w - 1 && Math.abs(v.w / v.h - pw / ph) < 1e-6,
          `${k}${xm ? " (Christmas)" : ""} ${w}x${h}: Whole Scene shows the whole picture top to bottom, in the middle`);
        else bad(Math.abs(v.w - f.w) < 0.5 && Math.abs(v.x - f.x) < 0.5, `${k}${xm ? " (Christmas)" : ""} ${w}x${h}: nearly the picture's shape, so it fills`);
      }
      for (const [w, h] of [[1920, 1080], [2560, 1080]]) if (keep) {
        const v = W.vizStormView(w, h, pw, ph, fx, keep), seen = new Set();
        for (let i = 0; i < 200; i++) { const n = W.vizStormSite(v, w, h, -1, Math.random, sites); if (n >= 0) seen.add(n); }
        if (seen.size < 2) few.push(`${k}${xm ? "-xmas" : ""} ${w}x${h} whole: ${seen.size}`);
      }
      for (const [w, h] of [[390, 844], [1080, 2400], [720, 720]]) for (const kp of [null, keep]) {
        const v = W.vizStormView(w, h, pw, ph, fx, kp), seen = new Set();
        for (let i = 0; i < 200; i++) { const n = W.vizStormSite(v, w, h, -1, Math.random, sites); if (n >= 0) seen.add(n); }
        if (seen.size < 2) few.push(`${k}${xm ? "-xmas" : ""} ${w}x${h}: ${seen.size}`);
      }
    }
    bad(!few.length, `every picture keeps two strike places on a phone held upright and a square (${few.join("; ") || "all do"})`);
    bad(W.VIZ_DEFAULTS.storm.fit === "whole" && /sel\("storm\.fit", \[\["whole", "Whole Scene"\], \["fill", "Fill Screen"\]\]\)/.test(read("vizset.js")), "Settings: Picture Fit, Whole Scene to start, or Fill Screen");
    // and a button for it while Thunderstorm shows, by the dropdown and in full screen (2026-12-01, the user's)
    const vz = read("viz.js");
    bad(/id="npVizFit"[^>]*aria-label="Adjust Picture"/.test(read("index.html")) && /class="ghost icon vf-fit" aria-label="Adjust Picture"/.test(vz)
      && /btnFit\.hidden = btnFull\.hidden \|\| !storm/.test(vz) && /data-fit="whole">Whole Scene<\/button><button type="button" data-fit="fill">Fill Screen</.test(vz)
      && ["Move Up", "Move Left", "Move Right", "Move Down", "Zoom Out", "Zoom In"].every((l) => vz.indexOf(`aria-label="${l}"`) >= 0) && /data-do="reset">Reset</.test(vz)
      && /VizCfg\.c\.storm\.frame\[k\] = /.test(vz) && /id="vzFrameReset">Reset All</.test(read("vizset.js")) && W.VIZ_DEFAULTS.storm.frame && typeof W.VIZ_DEFAULTS.storm.frame === "object",
      "Adjust Picture while Thunderstorm shows (by the dropdown and in full screen): Whole Scene or Fill Screen, move, zoom, Reset; Reset All in Settings");
    // the person's framing: zoomed about the middle then moved, kept per picture and kind of screen; nonsense ignored
    {
      const v = { x: -100, y: 0, w: 1000, h: 750 }, same = W.vizStormFrame(v, 800, 750, [0, 0, 1]), z = W.vizStormFrame(v, 800, 750, [0.1, -0.1, 2]);
      const odd = [null, "x", [1], [NaN, 0, 1], [0, 0, "2"]].every((f) => W.vizStormFrame(v, 800, 750, f) === v), big = W.vizStormFrame(v, 800, 750, [5, 5, 50]);
      bad(same.x === -100 && same.w === 1000 && z.w === 2000 && Math.abs(z.x - (400 - 500 * 2 + 80)) < 1e-9 && Math.abs(z.y - (375 - 375 * 2 - 75)) < 1e-9 && odd && big.w === 3000 && Math.abs(big.x - (400 - 500 * 3 + 480)) < 1e-9,
        "vizStormFrame: as fitted at [0,0,1]; zoomed about the middle then moved; out of range held to 3x and 0.6 of the screen; nonsense ignored");
      bad(W.vizStormShape(390, 844) === "tall" && W.vizStormShape(720, 720) === "square" && W.vizStormShape(1920, 1080) === "wide" && W.vizStormShape(1024, 768) === "square",
        "vizStormShape: upright, square (a tablet, the cover) or wide");
    }
  }
  // drawn: the bolts start at the place's cloud and the main one ends on its mountain; branches stop above it
  let strikes = 0, wrong = 0, low = 0;
  const seen = new Set();
  const g = ctx2d("main"), cv = { width: 1280, height: 720 };
  for (let i = 0; i < 60 * 40; i++) {
    W.clock.t += 1000 / 60;
    const lv = music(0.8, W.clock.t);
    W.VizClassic.draw("storm", g, cv, { lite: false, W: 1280, H: 720, dpr: 1, lv, pk: lv, beat: i % 24 === 0 ? 1 : 0, energy: 0.5, t: W.clock.t / 1000, dt: 1 / 60, n: 64, step: 1 });
    const L = W.VizScene.stormLast();
    if (L && !seen.has(L)) {
      seen.add(L); strikes++;
      const t = W.VIZ_STORM_SITES[L.site], v = L.view;
      if (!t) { wrong++; continue; }
      const at = (j) => [v.x + t[j] / 100 * v.w, v.y + t[j + 1] / 100 * v.h];
      if (Math.hypot(L.from[0] - at(0)[0], L.from[1] - at(0)[1]) > 1 || Math.hypot(L.to[0] - at(2)[0], L.to[1] - at(2)[1]) > 1 || Math.abs(L.ends[0] - L.to[1]) > 1) wrong++;
      for (let j = 1; j < L.ends.length; j++) if (L.ends[j] > L.to[1] + 1) low++;
    }
  }
  bad(strikes >= 10 && wrong === 0, `bolts from the picture's clouds onto its mountains (${strikes} strikes, ${wrong} wrong)`);
  bad(low === 0, `no branch reaches below where the bolt lands (${low})`);
  bad((g.rec.calls.drawImage || 0) > 60 * 30, "the picture's drawn every frame");
  notes.stormStrikesIn40s = strikes;
}

// ---- 3b2. Thunderstorm's other pictures (the user's, 2026-11-30): picked, taking turns, the next-shape button
{
  const W = world(false, true), C = W.VizCfg.c.storm, sw = read("sw.js"), set = read("vizset.js");
  bad(C.pic === "theme", `By The Theme is the usual picture (${C.pic})`);
  bad(W.VIZ_STORM_PICS[0][0] === "night" && W.VIZ_STORM_PICS.length === 98, "ninety-eight pictures, the night mountains first");
  W.VizCfg.c.christian = true;   // (The Cross among them: Christian Visualisers And Themes on here; off below)
  for (const [k, name] of W.VIZ_STORM_PICS) {
    const P = W.VIZ_STORM_PIC[k], f = P && P.file;
    bad(!!f && fs.existsSync(path.join(STATIC, f)) && fs.statSync(path.join(STATIC, f)).size < 400000, `${name}: ${f} is there (and small)`);
    bad(!!f && sw.indexOf('"/' + f + '"') >= 0, `${name}: sw.js keeps it for offline`);
    bad(P.sites.length >= 7 && P.sites.every((t) => t.every((n) => n >= 0 && n <= 100) && t[3] - t[1] >= 4), `${name}: its strike places come down out of the sky (${P.sites.length})`);
  }
  // a picture that moves (the Gold Coast's sea, the user's GIF, 2026-12-02): its frame sheet there and kept offline (under
  // 2.5 MB), its part inside the picture; drawn, the frame steps on with the time
  // (KISS's, 864x648: its pieces apart, each inside the picture and its place in a frame, none over another)
  for (const [P, iw, ih] of [[W.VIZ_STORM_PIC.goldcoast, 960, 720], [W.VIZ_STORM_XMAS.goldcoast, 960, 720], [W.VIZ_STORM_PIC.kiss, 864, 648], [W.VIZ_STORM_XMAS.kiss, 864, 648]]) {
    const A = P.anim, f = A && path.join(STATIC, A.file), pp = A && (A.parts || [[A.x, A.y, A.w, A.h, 0, 0]]);
    bad(!!pp && pp.every(([x, y, w, h, cx, cy], j) => x >= 0 && y >= 0 && x + w <= iw && y + h <= ih && cx >= 0 && cy >= 0 && cx + w <= A.w && cy + h <= A.h
      && pp.every((q, m) => m === j || cx + w <= q[4] || q[4] + q[2] <= cx || cy + h <= q[5] || q[5] + q[3] <= cy)), `${P.file}: its moving pieces inside the picture, apart in the sheet`);
    bad(!!A && fs.existsSync(f) && fs.statSync(f).size < 2500000 && sw.indexOf('"/' + A.file + '"') >= 0 && A.n <= A.cols * Math.ceil(A.n / A.cols)
      && (!A.seq || A.seq.every((j) => Number.isInteger(j) && j >= 0 && j < A.n) && new Set(A.seq).size === A.n) && A.fps > 0, `${P.file}: its moving part's frames (${A && A.file}) there, small enough, kept offline`);
  }
  {
    const calls = [], fake = { drawImage: (...a) => calls.push(a) }, A = W.VIZ_STORM_PIC.goldcoast.anim, v = { x: 10, y: 20, w: 1920, h: 1440 };
    const i0 = W.vizStormAnim(fake, A, {}, v, 960, 720, 0), i1 = W.vizStormAnim(fake, A, {}, v, 960, 720, 80 * 5 + 1), c = calls[1];
    bad(i0 === 0 && i1 === 5 && c[1] === (5 % 6) * A.w + 2 && c[2] === 2 && Math.abs(c[5] - (10 + (A.x + 2) * 2)) < 1e-9 && Math.abs(c[7] - (A.w - 4) * 2) < 1e-9,
      `vizStormAnim: frame by the time (${i0}, ${i1}), from its place in the sheet onto its part of the picture`);
    const X = Object.assign({}, A, { n: 3, fps: 20, seq: [0, 0, 1, 2, 2] }), t = (k) => W.vizStormAnim(fake, X, {}, v, 960, 720, k * 50 + 1);   // (a play order: some frames held two ticks)
    bad(X.seq.every((j, k) => t(k) === j) && t(X.seq.length) === X.seq[0], "vizStormAnim: a play order, each tick its own frame, round again at the end");
    const KA = W.VIZ_STORM_PIC.kiss.anim, n0 = calls.length, kf = W.vizStormAnim(fake, KA, {}, { x: 0, y: 0, w: 864, h: 648 }, 864, 648, 80 * 10 + 1), c2 = calls[n0 + 1], p1 = KA.parts[1];
    bad(kf === 10 && calls.length - n0 === KA.parts.length && c2[1] === KA.w + p1[4] + 2 && c2[2] === KA.h + p1[5] + 2 && c2[5] === p1[0] + 2 && c2[6] === p1[1] + 2 && c2[7] === p1[2] - 4,
      `vizStormAnim: each moving piece from its place in the frame onto its place in the picture (${calls.length - n0} of ${KA.parts.length})`);
  }
  // their Christmas versions (the user's, 2026-12-01): each for a picture here, there and small, kept for offline; its
  // own places, if any, as good
  for (const [k, X] of Object.entries(W.VIZ_STORM_XMAS)) {
    const f = X.file;
    bad(!!W.VIZ_STORM_PIC[k] && !!f && fs.existsSync(path.join(STATIC, f)) && fs.statSync(path.join(STATIC, f)).size < 400000 && sw.indexOf('"/' + f + '"') >= 0,
      `${k}'s Christmas version: ${f} is there (and small), kept for offline`);
    if (X.sites) bad(X.sites.length >= 7 && X.sites.every((t) => t.every((n) => n >= 0 && n <= 100) && t[3] - t[1] >= 4), `${k}'s Christmas version: its own strike places come down out of the sky`);
  }
  bad(/sel\("storm\.pic", abc\(\[\["theme", "By The Theme"\], \["turns", "Take Turns"\]\]\.concat\(VIZ_STORM_PICS\.filter\(\(\[k\]\) => !\(typeof VIZ_STORM_PIC !== "undefined" && VIZ_STORM_PIC\[k\] && VIZ_STORM_PIC\[k\]\.gone\)\)\), 2\)\)/.test(set), "Settings: a Picture choice with By The Theme, Take Turns and every picture (but a person's own since deleted)");   // (A to Z past the first two, 2026-12-02)
  const g = ctx2d("main"), cv = { width: 1280, height: 720 };
  const frames = (secs, cb) => { for (let i = 0; i < secs * 60; i++) { W.clock.t += 1000 / 60; const lv = music(0.8, W.clock.t);
    W.VizClassic.draw("storm", g, cv, { lite: false, W: 1280, H: 720, dpr: 1, lv, pk: lv, beat: i % 24 === 0 ? 1 : 0, energy: 0.5, t: W.clock.t / 1000, dt: 1 / 60, n: 64, step: 1 }); if (cb) cb(); } };
  // each one picked: it shows (after a dip to dark), and every bolt is from its own places
  for (const [k, name] of W.VIZ_STORM_PICS) {
    C.pic = k; frames(2.5);
    const st = W.VizScene.stormPic(); let wrong = 0, n = 0; const seen = new Set();
    frames(15, () => { const L = W.VizScene.stormLast(); if (L && !seen.has(L)) { seen.add(L); n++; const t = W.VIZ_STORM_PIC[k].sites[L.site], v = L.view;
      if (L.pic !== k || !t || Math.hypot(L.from[0] - (v.x + t[0] / 100 * v.w), L.from[1] - (v.y + t[1] / 100 * v.h)) > 1) wrong++; } });
    // (Vegeta: flashes only, never a bolt drawn; the others always their bolts)
    let drawn = 0; frames(6, () => { drawn = Math.max(drawn, W.VizScene.stormBolts()); });
    bad(W.VIZ_STORM_PIC[k].bolts === false ? drawn === 0 : drawn > 0, `${name}: ${W.VIZ_STORM_PIC[k].bolts === false ? "flashes, no bolts" : "bolts drawn"} (${drawn})`);
    bad(st.key === k && st.shown && st.dark < 0.01 && n >= 4 && wrong === 0, `${name} picked: it shows, bolts from its own places (${st.key}, ${n} strikes, ${wrong} wrong)`);
  }
  // a change dips to dark and back
  C.pic = "hyrule"; frames(0.4); const mid = W.VizScene.stormPic().dark; frames(2);
  bad(mid > 0.5 && W.VizScene.stormPic().dark < 0.01, `a new picture comes in through a dip to dark (${mid.toFixed(2)} part way)`);
  // taking turns: a new one each 3 minutes, round them all
  C.pic = "turns"; const order = []; let last = "";
  for (let i = 0; i < W.VIZ_STORM_PICS.length * W.VIZ_STORM_TURN + 30; i += 5) { frames(5); const k = W.VizScene.stormPic().key; if (k !== last) { order.push(k); last = k; } }
  bad(new Set(order).size === W.VIZ_STORM_PICS.length && order.length >= W.VIZ_STORM_PICS.length, `Take Turns: each in turn (${order.join(", ")})`);
  // Picture Duration (storm.turnFor, 2026-12-03): 30 seconds, a new one about every 30 s; back to 3 minutes after
  { C.pic = "turns"; C.turnFor = 30; frames(40); let n = 0, l = W.VizScene.stormPic().key; for (let i = 0; i < 300; i += 5) { frames(5); const k = W.VizScene.stormPic().key; if (k !== l) { n++; l = k; } }
    C.turnFor = 180; bad(n >= 8 && n <= 11, `Picture Duration 30 seconds: ${n} changes in 5 minutes`); }
  // the next-shape button: on to the next, then back; held until the Picture setting changes
  C.pic = "bliss"; frames(2.5); W.VizScene.storm.next(); frames(2.5);
  const nx = W.VizScene.stormPic().key; W.VizScene.storm.prev(); frames(2.5); const bk = W.VizScene.stormPic().key;
  C.pic = "termina"; frames(2.5);
  bad(nx === "ruins" && bk === "bliss" && W.VizScene.stormPic().key === "termina", `next-shape: on to the next picture and back, then the setting again (${nx}, ${bk}, ${W.VizScene.stormPic().key})`);
  // the Command & Conquer, Zelda, Doom, KISS, Linkin Park, Christmas and Dragon Ball Z themes: their own pictures, taking turns, whatever's picked; the next-shape button
  // round them; back to the picked one when the theme ends; none with Theme Pictures off or the theme's Shapes off
  // (2026-12-01, the user's)
  let th = null, shapes = true;
  W.VizTheme = { id: () => th, uses: (p) => p !== "shapes" || shapes };
  for (const [id, set] of Object.entries({ cnc: ["yuri", "allied", "soviet", "tiberium", "dominator", "weather", "nuke", "juggernaut", "apocalypse", "nod", "mammoth", "invasion", "kirov"], zelda: ["hyrule", "ruins", "termina", "terminav", "ganon", "grave", "hylia"], doom: ["doom"], kiss: ["kiss"], linkinpark: ["lp"], christmas: ["xmas", "xstreet", "xmarket", "xcity", "xrink", "whoville", "crumpit"],
    dbz: ["vegeta", "capsule", "cell", "namek", "kai", "trunks"], deftones: ["deftones"], tdg: ["tdg"], halo: ["halo", "valhalla", "gulch"], mario: ["mario", "delfino"], sonic: ["sonic"], sims: ["sims"],
    rangers: ["rangers"], australia: ["uluru", "brisbane", "goldcoast", "perth", "adelaide", "sydney", "melbourne"], halloween: ["halloween", "fvj1", "fvj2", "fvj3", "fvj4"], christian: ["cross"], gta: ["oceanview", "grove"], hp: ["hogwarts"], fvj: ["fvj1", "fvj2", "fvj3", "fvj4"], codegeass: ["damocles", "guren", "gawain", "zero"], gundam: ["char", "amuro", "ms08"], yugioh: ["yugi", "obelisk", "ra", "redeyes", "blueeyes", "magician", "trio"], fourthwing: ["fourthwing"], marvel: ["stark", "mansion"] })) {
    bad(W.VIZ_STORM_THEME[id].join() === set.join(), `${id}: its pictures are ${set.join(", ")}`);
    C.pic = "theme"; th = null; frames(2.5); th = id; frames(2.5);
    const first = W.VizScene.stormPic().key, order = [first]; let last = first, off = 0;
    for (let i = 0; i < Math.max(3, set.length) * W.VIZ_STORM_TURN + 30; i += 5) { frames(5); const k = W.VizScene.stormPic().key; if (set.indexOf(k) < 0) off++; if (k !== last) { order.push(k); last = k; } }
    bad(set.indexOf(first) >= 0 && off === 0 && new Set(order).size === set.length, `${id} theme: its own pictures in turn (${order.join(", ")}; ${off} others)`);
    W.VizScene.storm.next(); frames(2.5); const nx = W.VizScene.stormPic().key;
    bad(set.indexOf(nx) >= 0 && (set.length === 1 || nx !== last), `${id} theme: next-shape goes round its pictures (${last} to ${nx})`);
    th = null; frames(2.5);
    bad(W.VizScene.stormPic().key === "night", `${id} theme over: By The Theme back to the night mountains (${W.VizScene.stormPic().key})`);
    // (a picture picked: it, whatever theme is on; the user's, 2026-12-01)
    const mine = set.indexOf("bliss") < 0 ? "bliss" : "night"; th = id; C.pic = mine; frames(2.5); const kp = W.VizScene.stormPic().key; frames(W.VIZ_STORM_TURN + 10);
    bad(kp === mine && W.VizScene.stormPic().key === mine, `${id} theme with ${mine} picked: ${mine} shows and stays (${kp}, ${W.VizScene.stormPic().key})`);
    C.pic = "theme"; th = null; frames(2.5);
    th = id; C.themePics = false; frames(2.5); const k1 = W.VizScene.stormPic().key; C.themePics = true;
    shapes = false; frames(2.5); const k2 = W.VizScene.stormPic().key; shapes = true;
    bad(k1 === "night" && k2 === "night", `${id} theme: none with Theme Pictures off (${k1}) or its Shapes off (${k2})`);
  }
  th = null; C.pic = "night"; frames(2.5);
  // The Cross only with Christian Visualisers And Themes (2026-12-01, the user's): off, picked shows the night mountains,
  // taking turns and the next-shape button pass it by, and it's out of the Picture lists; on, it shows
  {
    const H = W.VizCfg.c; H.christian = false; C.shuffle = false;   // (in order: the one after Seaside Plaza, passing it by)
    C.pic = "cross"; frames(2.5); const pk = W.VizScene.stormPic().key;
    C.pic = "plaza"; frames(2.5); W.VizScene.storm.next(); frames(2.5); const nx = W.VizScene.stormPic().key;
    C.pic = "oceanview"; frames(2.5); C.pic = "plaza"; frames(2.5); C.pic = "turns"; frames(W.VIZ_STORM_TURN + 15); const tn = W.VizScene.stormPic().key;
    H.christian = true; C.pic = "cross"; frames(2.5); const on = W.VizScene.stormPic().key; C.shuffle = true;
    bad(pk === "night" && nx === "night" && tn === "night" && on === "cross"
      && /VIZ_STORM_PICS\.filter\(\(\[v\]\) => !vizHolyHid\("pic", v\)/.test(read("vizpick.js")) && /el\.dataset\.k === "storm\.pic" \? "pic"/.test(set),
      `The Cross: hidden with Christian Visualisers And Themes off (picked ${pk}, next after Seaside Plaza ${nx}, turns ${tn}), shown with it on (${on})`);
    C.pic = "night"; frames(2.5);
  }
  // Christmas versions: a picture picked, or a theme's own with Christmas alongside, shows its Christmas version (with
  // the version's own strike places, or the usual one's); none with Christmas Versions off, Christmas's Shapes off, or
  // Christmas over; a picture without one stays as it is (2026-12-01, the user's)
  {
    const xmasRun = (secs) => { frames(secs); return W.VizScene.stormPic(); };
    C.snow = false; th = "christmas"; C.pic = "kiss"; const kp = xmasRun(2.5);
    C.xmasPics = false; const kOff = xmasRun(2.5); C.xmasPics = true; const kBack = xmasRun(2.5);
    shapes = false; const kNoShapes = xmasRun(2.5); shapes = true; xmasRun(2.5);
    th = null; const kOver = xmasRun(0.4).xmas, kOverDark = W.VizScene.stormPic().dark; const kAfter = xmasRun(2.5);
    C.pic = "theme"; th = "kiss"; W.VizTheme.also = () => ({ id: "christmas" }); const kSong = xmasRun(2.5); delete W.VizTheme.also;
    th = "christmas"; C.pic = "xmas"; const nightX = xmasRun(2.5);
    bad(kp.key === "kiss" && kp.xmas && kp.shown && !kOff.xmas && kBack.xmas && !kNoShapes.xmas && kOver && kOverDark > 0.5 && !kAfter.xmas && kSong.key === "kiss" && kSong.xmas && nightX.key === "xmas" && !nightX.xmas,
      `Christmas versions: KISS picked at Christmas (${kp.xmas}), not with Christmas Versions off (${kOff.xmas}) or its Shapes off (${kNoShapes.xmas}), a dip to dark when Christmas ends (${kOverDark.toFixed(2)}) then the usual (${kAfter.xmas}); a KISS song at Christmas (${kSong.key}, ${kSong.xmas}); the North Pole has none (${nightX.xmas})`);
    // strikes from the version's own places (Bliss), or the usual one's (Allies)
    for (const [k, own] of [["bliss", true], ["allied", false]]) {
      C.pic = k; frames(2.5); let n = 0, wrong = 0; const seen = new Set([W.VizScene.stormLast()]);
      const sites = own ? W.VIZ_STORM_XMAS[k].sites : W.VIZ_STORM_PIC[k].sites;
      frames(15, () => { const L = W.VizScene.stormLast(); if (L && !seen.has(L)) { seen.add(L); n++; const t = sites[L.site], v = L.view;
        if (L.pic !== k || !L.xmas || !t || Math.hypot(L.from[0] - (v.x + t[0] / 100 * v.w), L.from[1] - (v.y + t[1] / 100 * v.h)) > 1) wrong++; } });
      bad(n >= 4 && wrong === 0, `${k}'s Christmas version: bolts from ${own ? "its own" : "the usual one's"} places (${n} strikes, ${wrong} wrong)`);
    }
    // Adjust Picture: the Christmas Allies moved and zoomed (its own key, this screen's kind); strikes land on it so
    {
      const fk = W.VizScene.stormFrameKey(), nextStrike = () => { const l0 = W.VizScene.stormLast(); let L = null; frames(15, () => { const l = W.VizScene.stormLast(); if (!L && l && l !== l0 && l.site >= 0) L = l; }); return L; };
      const plain = nextStrike(); C.frame = { [fk]: [0.02, 0.05, 1.2] }; const moved = nextStrike(); C.frame = {};
      const t = moved && W.VIZ_STORM_PIC.allied.sites[moved.site], v = moved && moved.view;
      bad(/^allied-xmas\|(tall|square|wide)$/.test(fk) && plain && moved && Math.abs(v.w - plain.view.w * 1.2) < 0.01 && t && Math.hypot(moved.from[0] - (v.x + t[0] / 100 * v.w), moved.from[1] - (v.y + t[1] / 100 * v.h)) < 1,
        `Adjust Picture: the picture showing (${fk}) zoomed and moved as kept, its bolts from its moved clouds`);
    }
    th = null; C.snow = true; C.pic = "night"; frames(2.5);
    bad(W.VIZ_DEFAULTS.storm.xmasPics === true && /sw\("storm\.xmasPics"\)/.test(set), "Settings: Christmas Versions, on to start");
  }
  // Christmas: a snowstorm, round flakes instead of rain streaks (its Effects on; Snow At Christmas on); rain again
  // with it off, with Christmas's Effects off, or another theme (2026-12-01, the user's)
  const arcs = () => g.rec.calls.arc || 0;
  const snowRun = () => { const a0 = arcs(), l0 = W.VizScene.stormLast(); frames(1); return { snow: W.VizScene.stormSnow(), arcs: arcs() - a0 }; };
  const strikesIn = (secs) => { const seen = new Set([W.VizScene.stormLast()]); let n = 0; frames(secs, () => { const L = W.VizScene.stormLast(); if (!seen.has(L)) { seen.add(L); n++; } }); return n; };
  th = "christmas"; const xs = snowRun(); C.snow = false; const off = snowRun(); C.snow = true;
  shapes = true; W.VizTheme.uses = (p) => p !== "effects"; const nofx = snowRun(); W.VizTheme.uses = (p) => p !== "shapes" || shapes;
  th = "doom"; const other = snowRun(); W.VizTheme.also = () => ({ id: "christmas" }); const held = snowRun(); delete W.VizTheme.also;
  th = null; const plain = snowRun();
  bad(xs.snow && xs.arcs > 200 && !off.snow && off.arcs === 0 && !nofx.snow && !other.snow && held.snow && !plain.snow && plain.arcs === 0,
    `Christmas: a snowstorm (${xs.arcs} flakes drawn), rain with Snow At Christmas off (${off.snow}), its Effects off (${nofx.snow}), another theme (${other.snow}); with Christmas alongside a song's (${held.snow}); none without (${plain.snow})`);
  {
    // (2026-12-03, the user's, on a PC: flakes popping in and out) the music's level jumping each frame, loud then silent:
    // how many flakes drawn changes only a little from one frame to the next
    th = "christmas"; let last = -1, most = 0, n = 0;
    for (let i = 0; i < 180; i++) {
      W.clock.t += 1000 / 60; const loudNow = i % 2 ? 1 : 0, lv = music(loudNow, W.clock.t), a0 = arcs();
      W.VizClassic.draw("storm", g, cv, { lite: false, W: 1280, H: 720, dpr: 1, lv, pk: lv, beat: 0, energy: loudNow * 0.6, t: W.clock.t / 1000, dt: 1 / 60, n: 64, step: 1 });
      n = arcs() - a0; if (i > 60 && last >= 0) most = Math.max(most, Math.abs(n - last)); last = n;
    }
    th = null;
    bad(n > 100 && most <= 15, `snowstorm: the loudness jumping each frame moves how many flakes show by ${most} at most a frame (${n} drawn)`);
  }
  th = "christmas"; const snowStrikes = strikesIn(10); C.snow = false; const rainStrikes = strikesIn(10); C.snow = true; th = null;
  bad(snowStrikes === 0 && rainStrikes >= 2, `no lightning in the snowstorm (${snowStrikes} strikes), back with Snow At Christmas off (${rainStrikes})`);
  bad(W.VIZ_DEFAULTS.storm.snow === true && /sw\("storm\.snow"\)/.test(set), "Settings: Snow At Christmas, on to start");
  bad(W.VIZ_DEFAULTS.storm.themePics === true && /sw\("storm\.themePics"\)/.test(set), "Settings: Theme Pictures, on to start");
}

// ---- 3x. Vaporwave's Christmas versions (2026-12-02): on with the Christmas theme's Shapes, over any look (Clock Town's
// and the C&C bases' roofs too), Santa hats on the characters; off with Christmas Versions (Thunderstorm's switch, on both
// pages) off, Shapes off or Plain held; always with Christmas held as a look; coming and going in a dip
{
  const W = world(false, true), V = () => W.VizVapor.stats(), C = W.VizCfg.c.vapor, ST = W.VizCfg.c.storm;   // (the sprites' pictures there)
  let th = null, also = null, shapes = true;
  W.VizTheme = { id: () => th, uses: (p) => p !== "shapes" || shapes, also: () => also };
  const go = (sc, look, secs) => {
    C.scene = sc; C.lookGrid = C.lookDrive = C.lookCity = C.lookSea = "";
    if (look) C["look" + sc[0].toUpperCase() + sc.slice(1)] = look;
    try { run2d(W, "vapor", secs || 2.5, 0.5); } catch (e) { problems.push(`Vaporwave at Christmas, ${sc} ${look || ""}: ${e.message}`); }
    return V().xmas;
  };
  bad(!go("grid").on, "Vaporwave: no Christmas version without the Christmas theme");
  th = "christmas";
  const gr = go("grid");
  bad(gr.on && /peaks/.test(gr.seen) && !/tree/.test(gr.seen), `Grid Mountains at Christmas: snowy peaks, no tree (the user's) (${gr.seen})`);
  const ci = go("city");
  bad(ci.on && /roofs/.test(ci.seen), `Neon City at Christmas: snow and lights on the roofs (${ci.seen})`);
  for (const lk of ["zelda", "cnc:soviet", "cnc:allied", "cnc:yuri", "doom", "mario"]) { const q = go("city", lk); bad(q.on && /roofs/.test(q.seen), `Neon City (${lk}) at Christmas: snow and lights on the roofs`); }
  C.windows = "bars"; const cb = go("city"); C.windows = "still";
  bad(cb.on && /roofs/.test(cb.seen), "Neon City at Christmas with Audio Spectrum windows: the roofs too");
  const hatted = {};
  for (const [sc, lk] of [["grid", "doom"], ["grid", "rangers"], ["grid", "dbz"], ["grid", "mario"], ["drive", "mario"], ["drive", "zelda"], ["drive", "dbz:green"], ["city", "rangers"], ["sea", "zelda"]]) {
    const q = go(sc, lk); hatted[sc + ":" + lk] = q.hats;
    bad(q.on && q.hats >= 1, `${sc} with ${lk}'s look at Christmas: Santa hats on its characters (${q.hats})`);
  }
  notes.vaporXmasHats = hatted;
  for (const sc of ["drive", "sea"]) bad(go(sc).on, `${sc} at Christmas`);
  const dr = go("drive");
  bad(dr.on && /trees/.test(dr.seen) && /roofs/.test(dr.seen), `Sunset Drive at Christmas: fir trees for the palms, snow on the roofs (${dr.seen})`);
  bad(/sleigh-car/.test(dr.seen), `Sunset Drive at Christmas: the Grinch in Santa's sleigh in the car's place (${dr.seen})`);
  for (const lk of ["mario", "zelda", "cnc:soviet"]) { const q = go("drive", lk); bad(q.on && !/sleigh-car/.test(q.seen), `Sunset Drive (${lk}) at Christmas: its own in the car's place, not the sleigh`); }
  bad(read("sw.js").indexOf('"/xmas-sleigh.png"') > 0 && fs.existsSync(path.join(STATIC, "xmas-sleigh.png")), "the sleigh's picture there and kept offline");
  const dz = go("drive", "zelda");
  bad(dz.on && !/roofs/.test(dz.seen), `Sunset Drive with Zelda's castle at Christmas: no roof snow on the castle (${dz.seen})`);
  ST.xmasPics = false;
  bad(!go("grid").on && !go("city").on, "Vaporwave: Christmas Versions off, none");
  ST.xmasPics = true;
  bad(!go("grid", "plain").on, "Vaporwave: Plain held, no Christmas version");
  shapes = false; bad(!go("grid").on, "Vaporwave: the Christmas theme's Shapes off, none"); shapes = true;
  th = "kiss"; also = "christmas"; bad(go("grid").on, "Vaporwave: a KISS song at Christmas, its Christmas version too"); also = null;
  th = null; bad(go("sea", "christmas").on, "Vaporwave: Christmas held as Pastel Sea's look, at any time");
  ST.xmasPics = false; bad(go("sea", "christmas").on, "Vaporwave: Christmas held as a look, even with Christmas Versions off"); ST.xmasPics = true;
  th = "christmas"; go("grid", "", 2); th = null;
  run2d(W, "vapor", 0.3, 0.5); const mid = V();
  run2d(W, "vapor", 1, 0.5); const after = V();
  bad(mid.xmas.on && mid.dark > 0.2 && !after.xmas.on, `Vaporwave: Christmas going in a dip to dark (${mid.xmas.on}, ${mid.dark.toFixed(2)}, ${after.xmas.on})`);
  for (const sc of ["grid", "drive", "city", "sea"]) bad(W.vizVaporLooks(sc).some((l) => l[0] === "christmas" && l[1] === "Christmas"), `the menu: Christmas among ${sc}'s looks`);
  const setSrc = read("vizset.js");
  bad((setSrc.match(/sw\("storm\.xmasPics"\)/g) || []).length === 2, "Settings: Christmas Versions on Thunderstorm's page and Vaporwave's, one switch");
  th = null;
}

// ---- 3c. Vaporwave: four scenes; louder, faster; the neon's soft flare on beats; stars and shooting stars; scanlines
{
  const W = world(false), V = () => W.VizVapor.stats(), C = W.VizCfg.c.vapor;
  bad(W.VIZ_VAPOR_SCENES.map((x) => x[0]).join() === "grid,drive,city,sea", "the four scenes: Grid Mountains, Sunset Drive, Neon City, Pastel Sea");
  // louder, faster: every scene
  for (const sc of ["grid", "drive", "city", "sea"]) {
    C.scene = sc;
    run2d(W, "vapor", 2, 0.1);
    const q0 = V().off; run2d(W, "vapor", 5, 0.1); const quiet = V().off - q0;
    run2d(W, "vapor", 2, 0.9);
    const l0 = V().off; run2d(W, "vapor", 5, 0.9); const loud = V().off - l0;
    bad(V().scene === sc, `${sc}: it shows (${V().scene})`);
    bad(loud > quiet * 2.5, `${sc}: faster when louder (${loud.toFixed(1)} against ${quiet.toFixed(1)})`);
    if (sc === "grid") notes.vaporQuietLoud = [+quiet.toFixed(1), +loud.toFixed(1)];
  }
  // the flare: from nothing, eased, gone in 1.5 s; the neon lines only (their brightness), a small step a frame
  let peak = 0, step = 0, prev = 0;
  for (let a = 0; a <= 2000; a += 1000 / 60) { const v = W.vizVaporLift(a); peak = Math.max(peak, v); step = Math.max(step, Math.abs(v - prev)); prev = v; }
  bad(W.vizVaporLift(0) === 0 && W.vizVaporLift(1600) === 0 && peak <= 1.0001, "the flare starts from nothing and is gone after 1.5 s");
  bad(step * 0.35 <= 0.12, `the neon's brightness changes by ${(step * 0.35).toFixed(3)} a frame at most`);
  const code = read("vizvapor.js");
  bad(/a = 0\.75 \+ 0\.35 \* S\.lift/.test(code) && !/fillRect\(0, 0, W, H\)[^\n]*lift/.test(code), "the flare brightens the neon only, never the whole screen");
  C.scene = "grid"; C.flicker = 1;
  let lifted = 0;
  for (let i = 0; i < 8; i++) { run2d(W, "vapor", 0.5, 0.8, { beats: true }); if (V().lift > 0.01) lifted++; }
  bad(lifted > 0, "the neon flares on the beats");
  C.flicker = 0; lifted = 0;
  for (let i = 0; i < 8; i++) { run2d(W, "vapor", 0.5, 0.8, { beats: true }); if (V().lift > 0) lifted++; }
  bad(lifted === 0, "Neon Flicker at 0: no flare");
  C.flicker = 1;
  // shooting stars: now and then with Stars on (the sea's at dusk now, the user's: stars there too); never with Stars
  // off or Reduce Motion
  const shots = (w, sc, secs) => { w.VizCfg.c.vapor.scene = sc; run2d(w, "vapor", 1.5, 0.5); let n = 0, was = false; for (let i = 0; i < secs * 4; i++) { run2d(w, "vapor", 0.25, 0.5); const on = w.VizVapor.stats().shoot; if (on && !was) n++; was = on; } return n; };
  const night = shots(W, "city", 90);
  bad(night >= 3, `shooting stars at night (${night} in 90 s)`);
  const dusk = shots(W, "sea", 90);
  bad(dusk >= 3, `shooting stars over the sea at dusk (${dusk} in 90 s)`);
  C.stars = false; bad(shots(W, "grid", 60) === 0, "Stars off: no shooting stars"); C.stars = true;
  const R = world(true);
  bad(shots(R, "grid", 60) === 0, "Reduce Motion: no shooting stars");
  let rlift = 0, rq = 0;
  R.VizCfg.c.vapor.scene = "drive";
  for (let i = 0; i < 8; i++) { run2d(R, "vapor", 0.5, 0.8, { beats: true }); rlift = Math.max(rlift, R.VizVapor.stats().lift); }
  run2d(R, "vapor", 2, 0.9); const r0 = R.VizVapor.stats().off; run2d(R, "vapor", 5, 0.9); rq = R.VizVapor.stats().off - r0;
  bad(rlift === 0, "Reduce Motion: no flare");
  C.scene = "drive"; run2d(W, "vapor", 2, 0.9); const w0 = V().off; run2d(W, "vapor", 5, 0.9); const full = V().off - w0;
  bad(Math.abs(rq / full - 0.5) < 0.05, `Reduce Motion: half the speed (${(rq / full).toFixed(2)})`);
  // scanlines only when asked for: a line under each row of pixels
  C.scene = "city"; C.scanlines = false;
  // (since 19 Dec 2026 drawn once a size on a strip of their own, that laid over each frame: one picture, not 270 bars)
  const offR = run2d(W, "vapor", 1, 0.5).rec.calls, off = offR.drawImage || 0;
  C.scanlines = true;
  const onR = run2d(W, "vapor", 1, 0.5).rec.calls, on = onR.drawImage || 0;
  bad(V().scanlines && on - off >= 50 && Math.abs((onR.fillRect || 0) - (offR.fillRect || 0)) < 120, `Scanlines: their strip laid over each frame (${on - off} more pictures drawn in a second)`);
  const vsrc = fs.readFileSync(path.join(STATIC, "vizvapor.js"), "utf8");
  bad(/for \(let y = 0; y < PH; y\+\+\) x\.fillRect\(0, \(y \+ 1\) \* rh/.test(vsrc) && /S\.linesKey !== H \+ "\|" \+ PH/.test(vsrc), "...a line under each row of pixels, made again when the size changes");
  C.scanlines = false;
  bad(W.VIZ_DEFAULTS.vapor.scanlines === false && W.VIZ_DEFAULTS.vapor.scene === "turns", "to start: taking turns, no scanlines");
  // taking turns: a new scene after its 3 minutes, through a soft dip (no jump to dark)
  const T = world(false);
  T.VizCfg.c.vapor.scene = "turns";
  run2d(T, "vapor", 1, 0.5);
  const first = T.VizVapor.stats().scene;
  let darkStep = 0, prevDark = 0, seen = new Set([first]);
  const g = ctx2d("main"), cv = { width: 640, height: 360 };
  for (let i = 0; i < (T.VIZ_VAPOR_TURN * 2 + 10) * 60; i++) {
    T.clock.t += 1000 / 60;
    const lv = music(0.5, T.clock.t);
    T.VizClassic.draw("vapor", g, cv, { lite: false, W: 640, H: 360, dpr: 1, lv, pk: lv, beat: 0, energy: 0.3, t: T.clock.t / 1000, dt: 1 / 60, n: 64, step: 1 });
    const st = T.VizVapor.stats(); seen.add(st.scene);
    darkStep = Math.max(darkStep, Math.abs(st.dark - prevDark)); prevDark = st.dark;
  }
  bad(seen.size >= 3, `Take Turns: on to the next scene every ${T.VIZ_VAPOR_TURN / 60} minutes (${[...seen].join(", ")})`);
  bad(darkStep <= 0.05, `the change dips softly to dark and back (${darkStep.toFixed(3)} a frame at most)`);
  // Scene Duration (vapor.turnFor, 2026-12-03): 30 seconds, all four in two minutes
  {
    const Q = world(false); Q.VizCfg.c.vapor.scene = "turns"; Q.VizCfg.c.vapor.turnFor = 30;
    run2d(Q, "vapor", 1, 0.5); const s2 = new Set();
    for (let i = 0; i < 125 * 10; i++) { Q.clock.t += 100; const lv = music(0.5, Q.clock.t); Q.VizClassic.draw("vapor", g, cv, { lite: false, W: 640, H: 360, dpr: 1, lv, pk: lv, beat: 0, energy: 0.3, t: Q.clock.t / 1000, dt: 0.1, n: 64, step: 1 }); s2.add(Q.VizVapor.stats().scene); }
    bad(s2.size === 4, `Scene Duration 30 seconds: all four scenes in about two minutes (${[...s2].join(", ")})`);
  }
  // Neon City (the user's: its windows crawled and popped about, and random neon outlines): the skyline goes by,
  // each building keeping its own windows all the way across, through loud music and beats; no neon outlines
  C.scene = "city"; C.windows = "still";
  run2d(W, "vapor", 2, 0.2);
  const p0 = V().pat, off0 = V().off; let same = 0, popped = [];
  for (let i = 0; i < 12; i++) {
    run2d(W, "vapor", 0.5, i % 2 ? 0.95 : 0.1, { beats: true });
    const p = V().pat;
    for (const k in p) if (k in p0) { if (p[k] === p0[k]) same++; else popped.push(k); }
  }
  bad(V().off - off0 > 1 && same > 20 && popped.length === 0, `Neon City: the buildings go by, each with the same windows lit all the way across (${same} seen again the same, ${popped.length} changed)`);
  const cityFn = code.slice(code.indexOf("function building("), code.indexOf("// the water below the horizon"));
  bad(cityFn.length > 100 && !/neon\(/.test(cityFn) && /hash\(b\.seed \+ ci \* 13\.7, ri \* 7\.31\)/.test(cityFn), "Neon City: no neon outlines; a window is picked by its place on its building, never on the screen");
  bad(!/glint[^]*?S\.lift/.test(code.slice(code.indexOf("function glint("), code.indexOf("function sea("))), "the sun's glint on the water never flares with the beat");
  // the scroll glides (the user's: smoother): each row of buildings slid on by its part-pixel at full size
  bad(/g\.drawImage\(src\[li\], sx\[li\], top, PW \+ 2, hz - top, dx, /.test(cityFn) && /const dx = -part\[li\] \* W \/ PW/.test(cityFn), "Neon City's buildings glide by part-pixels, never whole scaled-up pixels");
  bad(V().rows === 3, "Neon City: its three rows of buildings each drawn once and kept");
  // (the user's: the palms and the city very demanding): few draws a frame (they'd been hundreds of little ones,
  // every window, every palm pixel, every row of the water); and no sun's glint on the city's water (the
  // buildings are in front of the sun)
  {
    const g = ctx2d("main"), cv = { width: 720, height: 405 };
    const perFrame = (scene, windows) => {
      C.scene = scene; C.windows = windows || "still"; run2d(W, "vapor", 2, 0.6, { beats: true });
      const o0 = W.ops || 0; let mainCalls = 0;
      for (let i = 0; i < 120; i++) {
        W.clock.t += 1000 / 60; const lv = music(0.6, W.clock.t); let energy = 0; for (const x of lv) energy += x; energy /= 64;
        const c0 = Object.values(g.rec.calls).reduce((a, b) => a + b, 0);
        W.VizClassic.draw("vapor", g, cv, { W: 720, H: 405, dpr: 1, lv, pk: lv, beat: i % 24 === 0 ? 1 : 0, energy, t: W.clock.t / 1000, dt: 1 / 60, n: 64, step: 1 });
        mainCalls += Object.values(g.rec.calls).reduce((a, b) => a + b, 0) - c0;
      }
      return Math.round(((W.ops || 0) - o0 + mainCalls) / 120);
    };
    const cityOps = perFrame("city"), seaOps = perFrame("sea"), driveOps = perFrame("drive"), barsOps = perFrame("city", "bars");
    notes.vaporDrawsPerFrame = { city: cityOps, sea: seaOps, drive: driveOps, cityBars: barsOps };
    bad(cityOps < 150 && seaOps < 150 && driveOps < 200 && barsOps < 250, `Vaporwave goes easy: few draws a frame (Neon City ${cityOps}, Pastel Sea ${seaOps}, Sunset Drive ${driveOps}, Like Bars ${barsOps})`);
    C.scene = "sea"; run2d(W, "vapor", 60, 0.9, { beats: true }); C.scene = "drive"; run2d(W, "vapor", 60, 0.9, { beats: true });
    bad(V().sprites > 0 && V().sprites <= 161, `the palms' pictures are kept, and never more than so many (${V().sprites})`);
    C.windows = "still";
  }
  bad(!/glint\(/.test(code.slice(code.indexOf("function city("), code.indexOf("// the water below the horizon"))), "no sun's glint on Neon City's water: the buildings are in front of the sun");
  // (the user's, still stuttery): the skyline goes at a steady pace, frame to frame, though the frames come
  // unevenly and the music jumps between loud and quiet with beats; its reflection glides with it
  {
    const g = ctx2d("main"), cv = { width: 720, height: 405 }, steps = [];
    let prev = V().coff;
    for (let i = 0; i < 600; i++) {
      const dt = i % 2 ? 0.023 : 0.010, loud = Math.floor(i / 24) % 2 ? 0.95 : 0.05;
      W.clock.t += dt * 1000;
      const lv = music(loud, W.clock.t); let energy = 0; for (const x of lv) energy += x; energy /= 64;
      W.VizClassic.draw("vapor", g, cv, { W: 720, H: 405, dpr: 1, lv, pk: lv, beat: i % 24 === 0 ? 1 : 0, energy, t: W.clock.t / 1000, dt, n: 64, step: 1 });
      const c = V().coff; if (i > 120) steps.push(c - prev); prev = c;
    }
    let worst = 0; for (let i = 1; i < steps.length; i++) worst = Math.max(worst, Math.abs(steps[i] - steps[i - 1]) / Math.max(1e-9, steps[i - 1]));
    bad(steps.length && Math.min.apply(null, steps) > 0 && worst < 0.08, `Neon City scrolls steadily: frame to frame its step changes by at most 8% (${(worst * 100).toFixed(1)}%)`);
  }
  bad(/g\.drawImage\(S\.refl\[li\], 0, hz, PW \+ 2, deep - hz, dx, Y/.test(cityFn) && /const dx = -part\[li\] \* W \/ PW/.test(cityFn) && /S\.coff \* 6 \* par\[li\]/.test(cityFn), "Neon City's reflection glides by part-pixels with its buildings");
  // Sunset Drive's car: clear of the song info over the bottom of the screen (the user's), at every screen shape
  C.scene = "drive";
  for (const sz of [[720, 405], [405, 720], [640, 360], [1080, 1080]]) {
    run2d(W, "vapor", 0.5, 0.5, { w: sz[0], h: sz[1] });
    const cb = V().car;
    bad(cb[1] <= 0.77 && cb[0] > 0.56, `Sunset Drive's car above the song info, on the road at ${sz.join("x")} (${cb.map((x) => x.toFixed(2)).join(" to ")} down)`);
  }
  // the palms (the user's: on a phone held upright they filled the screen): sized by the height, but never more than
  // 0.8 of the width, in both palm scenes
  bad(/const palmUnit = \(\) => Math\.min\(PH, PW \* 0\.8\);/.test(code) && (code.match(/palmUnit\(\)/g) || []).length >= 2 && !/palm\([^;]*PH \* [0-9.]+ \* s/.test(code) && !/palm\(ng, [^;]*, PH \* 0\./.test(code), "the palms are never sized by a tall screen's height");
  C.scene = "city";
  // Windows: Like Bars: lit from the bottom up with the music, more when loud, quick up and slow down
  C.windows = "bars";
  run2d(W, "vapor", 2, 0.05); const quietLit = V().lit;
  run2d(W, "vapor", 2, 0.9); const loudLit = V().lit;
  let fall = [];
  for (let i = 0; i < 6; i++) { run2d(W, "vapor", 0.1, 0.05); fall.push(V().lit); }
  bad(loudLit > quietLit * 3 && loudLit > 40, `Windows: Like Bars: more lit when loud (${quietLit} quiet, ${loudLit} loud)`);
  bad(fall[0] > quietLit && fall[5] < fall[0], `...and they go out slowly when it goes quiet (${fall.join(", ")})`);
  bad(W.VIZ_DEFAULTS.vapor.windows === "still", "Windows: Static to start");
  C.windows = "still";
  // a change of size (a phone turned, full screen) draws the same scene: never new clouds or stars (new clouds
  // jumping in looked like flashing)
  C.scene = "sea";
  run2d(W, "vapor", 1, 0.5, { w: 720, h: 405 });
  const before = V();
  run2d(W, "vapor", 1 / 60, 0.5, { w: 405, h: 720 }); run2d(W, "vapor", 1 / 60, 0.5, { w: 1080, h: 608 });
  const after = V(), cx0 = before.clouds.split(",").map(Number), cx1 = after.clouds.split(",").map(Number);
  bad(after.stars === before.stars && cx1.length === 7 && cx1.every((x, i) => Math.abs(x - cx0[i]) < 0.01), `a change of size keeps the stars and the clouds where they were (${before.clouds} then ${after.clouds})`);
  // the next-shape button: on to the next scene; a picked scene stays picked until the setting changes
  const N = world(false);
  N.VizCfg.c.vapor.scene = "grid"; run2d(N, "vapor", 1, 0.5);
  N.VizVapor.next(); run2d(N, "vapor", 2, 0.5);
  bad(N.VizVapor.stats().scene === "drive", `next shape: Grid Mountains on to Sunset Drive (${N.VizVapor.stats().scene})`);
  N.VizVapor.prev(); N.VizVapor.prev(); run2d(N, "vapor", 2, 0.5);
  bad(N.VizVapor.stats().scene === "sea", `back twice: round to Pastel Sea (${N.VizVapor.stats().scene})`);
  N.VizCfg.c.vapor.scene = "city"; run2d(N, "vapor", 2, 0.5);
  bad(N.VizVapor.stats().scene === "city", "picking a scene in the settings wins over the button");
  N.VizCfg.c.vapor.scene = "turns"; run2d(N, "vapor", 1, 0.5); const b0 = N.VizVapor.stats().scene;
  N.VizVapor.next(); run2d(N, "vapor", 2, 0.5); const b1 = N.VizVapor.stats().scene;
  run2d(N, "vapor", N.VIZ_VAPOR_TURN + 5, 0.5);
  bad(b1 !== b0 && N.VizVapor.stats().scene !== b1, "taking turns, the button jumps on and the turns carry on");
}

// ---- 4. Starfield: one steady speed, never with the music (the user's: it stuttered), a quarter with Reduce Motion
// (read from the source: its stars aren't reachable from outside)
{
  const src = read("vizscene.js");
  bad(/const speed = C\.speed \* \(calm \? 0\.25 : 1\) \* 0\.6;/.test(src), "Starfield: one steady speed, a quarter with Reduce Motion");
  const body = src.slice(src.indexOf("function starfield("), src.indexOf("// ---- Oscilloscope"));
  bad(!/energy|kick|beat/.test(body.replace(/\/\/[^\n]*/g, "")), "Starfield's speed and streaks never follow the music (no energy, kick or beat)");
  bad(/s\.a \+= \(lv\[s\.b\] - s\.a\) \* Math\.min\(1, dt \* 4\)/.test(body) && !/lineWidth = [^\n]*\ba\b \*/.test(body), "its glow follows the music smoothly, and never its size");
  const R = world(true);
  try { run2d(R, "stars", 1, 0.5); run2d(R, "lava", 1, 0.5); run2d(R, "scope", 1, 0.5); } catch (e) { problems.push("Reduce Motion: " + e.message); }
}

// ---- 5. the pipes' grid: never into a taken cell or out of the grid, never straight back
{
  const W = world(false), N = 10;
  let s = 3; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  let moves = 0, wrong = 0, boxed = 0;
  for (let run = 0; run < 30; run++) {
    const occ = new Uint8Array(N * N * N);
    for (let p = 0; p < 12; p++) {
      let at = [Math.floor(rnd() * N), Math.floor(rnd() * N), Math.floor(rnd() * N)];
      if (occ[(at[2] * N + at[1]) * N + at[0]]) continue;
      occ[(at[2] * N + at[1]) * N + at[0]] = 1;
      let dir = -1;
      for (let k = 0; k < 400; k++) {
        const free = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < N && y < N && z < N && !occ[(z * N + y) * N + x];
        const d = W.vizPipeNext(free, at, dir, rnd() < 0.2, rnd);
        if (d < 0) { boxed++; break; }
        if (dir >= 0 && d === (dir ^ 1)) wrong++;
        const v = W.VIZ_PIPE_DIRS[d], nx = [at[0] + v[0], at[1] + v[1], at[2] + v[2]];
        if (nx.some((c) => c < 0 || c >= N) || occ[(nx[2] * N + nx[1]) * N + nx[0]]) wrong++;
        occ[(nx[2] * N + nx[1]) * N + nx[0]] = 1; at = nx; dir = d; moves++;
      }
    }
  }
  bad(wrong === 0, `pipes went somewhere they can't ${wrong} times (into a taken cell, out of the grid or back on themselves)`);
  bad(boxed > 0, "pipes do get boxed in and stop");
  // heading for another box: every step brings it nearer while it can, and it gets there
  let reached = 0, away = 0;
  for (let run = 0; run < 40; run++) {
    const box = { lo: [12, 0, -12], hi: [23, 11, -1] }, taken = new Set();
    let at = [Math.floor(rnd() * 12), Math.floor(rnd() * 12), Math.floor(rnd() * 12)], dir = -1;
    const free = (x, y, z) => x >= 0 && y >= 0 && z >= -12 && x < 24 && y < 12 && z < 12 && !taken.has(x + "," + y + "," + z);
    const dist = (c) => [0, 1, 2].reduce((a, k) => a + Math.max(0, box.lo[k] - c[k], c[k] - box.hi[k]), 0);
    for (let k = 0; k < 200; k++) {
      if (dist(at) === 0) { reached++; break; }
      const d = W.vizPipeNext(free, at, dir, false, rnd, box);
      if (d < 0) break;
      const v = W.VIZ_PIPE_DIRS[d], nx = [at[0] + v[0], at[1] + v[1], at[2] + v[2]];
      if (dist(nx) > dist(at)) away++;
      taken.add(at.join()); at = nx; dir = d;
    }
  }
  bad(reached === 40 && away === 0, `a pipe heading for the next screen gets there, never stepping away (${reached} of 40 got there, ${away} steps away)`);
  // the next screen's way: up, down, left or right, never straight back, at most 2 across and 1 up or down
  let ix = 0, iy = 0, lastM = null, back = 0, outside = 0;
  const seenWays = new Set();
  for (let k = 0; k < 2000; k++) {
    const m = W.vizPipeScreen(ix, iy, lastM, rnd);
    if (lastM && m[0] === -lastM[0] && m[1] === -lastM[1]) back++;
    if (Math.abs(m[0]) + Math.abs(m[1]) !== 1) outside++;
    ix += m[0]; iy += m[1]; lastM = m; seenWays.add(m.join());
    if (Math.abs(ix) > 2 || Math.abs(iy) > 1) outside++;
  }
  bad(back === 0, `the next screen is never straight back (${back} times)`);
  bad(outside === 0, `one screen at a time, at most 2 across and 1 up or down from the first (${outside} times not)`);
  bad(seenWays.size === 4, `all four ways get used (${[...seenWays].join(" ")})`);
  notes.pipeMoves = moves;
}

// ---- 6. Pipes in a stand-in WebGL: louder grows faster, a fresh start when full, never past its buffer, Reduce Motion
function fakeGL() {
  const R = { sources: [], sub: [], eyes: [], draws: [], fades: [], overflow: 0, outside: 0, bound: null, fade: 1 };
  const gl = new Proxy({}, {
    get(o, k) {
      if (k === "rec") return R;
      if (typeof k === "string" && /^[A-Z_]+$/.test(k)) return 1;
      if (k === "getProgramParameter") return () => true;
      if (k === "isContextLost") return () => false;
      if (k === "getAttribLocation") return () => 0;
      if (k === "shaderSource") return (s, src) => R.sources.push(src);
      if (k === "createBuffer") return () => ({ isBuffer: true, size: 0 });
      if (k === "bindBuffer") return (t, b) => { if (!b || !b.isBuffer) R.badBind = (R.badBind || 0) + 1; R.bound = b; };   // (a real browser throws: TypeError)
      if (k === "bufferData") return (t, d) => { if (!R.bound) return; R.bound.size = typeof d === "number" ? d : d.byteLength; if (typeof d === "number") R.ring = R.bound; };
      if (k === "bufferSubData") return (t, off, arr) => { R.sub.push([off, arr.length]); if (!R.bound || off + arr.byteLength > R.bound.size) R.overflow++; };
      if (k === "uniform1f") return (u, v) => { if (u === "uFade") R.fade = v; };
      if (k === "uniform3f") return (u, a, b, c) => { if (u === "uEye") R.eyes.push([a, b, c]); };
      if (k === "getUniformLocation") return (p, n) => n;
      if (k === "drawArrays") return (m, first, count) => {
        if (!R.bound || first < 0 || count < 0 || (first + count) * 36 > R.bound.size || first % 1 || count % 1) R.outside++;
        if (R.bound === R.ring) { R.draws.push([first, count]); R.fades.push(R.fade); }
      };
      return () => ({});
    },
  });
  return gl;
}
function runPipes(reduce, loud, secs, each) {
  const W = world(reduce), gl = fakeGL();
  const p = W.VizPipes({ width: 640, height: 360, getContext: () => gl });
  let floats = 0;
  for (let i = 0; i < secs * 60; i++) {
    W.clock.t += 1000 / 60;
    const before = gl.rec.sub.length;
    gl.rec.draws = []; gl.rec.fades = [];
    p.draw(music(loud, W.clock.t), loud > 0.5 && i % 30 === 0 ? 0.8 : 0);
    for (const [, n] of gl.rec.sub.slice(before)) floats += n;
    if (each) each(p, gl.rec, i);
  }
  return { floats, gl: gl.rec, p };
}
{
  const quiet = runPipes(false, 0.1, 10), loud = runPipes(false, 0.8, 10);
  bad(loud.floats > quiet.floats * 2, `pipes grow faster when it's louder (${loud.floats} against ${quiet.floats} floats in 10 s)`);
  // once full, the oldest pieces go as new ones grow: never a fade-out and fresh start (the user's, 2026-11-26)
  let over = 0, clash = 0, sumOff = 0, maxShown = 0, tails = new Set(), lastMin = 0, fullAt = -1, emptied = 0, wraps = 0, turned = 0, screens = 0, far = 0, pans = 0;
  let off0 = null, popped = 0, unloads = 0, prevFade = -1, prevTail = 0, maxLive = 0, fadeJump = 0, prevMin = 1, fadedFrames = 0;
  let jerk = 0, jerkMoving = 0;
  const long = runPipes(false, 0.9, 300, (p, R, i) => {
    const st = p.stats();
    if (st.cells > st.full * 2.6 + 30) over++;
    maxLive = Math.max(maxLive, st.live / st.cap);
    // old screens: they go only once faded right out, all at once (never pieces popping out one at a time)
    if (st.tail !== prevTail && i) { unloads++; if (prevFade < 0.98) popped++; }
    prevTail = st.tail; prevFade = st.fading;
    const mn = R.fades.length ? Math.min(...R.fades) : 1;
    if (mn < 1) fadedFrames++;
    if (mn < 1 && prevMin < 1 && Math.abs(mn - prevMin) > 0.04) fadeJump++;
    prevMin = mn;
    // the camera glides: its speed never changes sharply from one frame to the next
    if (i > 1) {
      const E = R.eyes, n = E.length, v1 = [0, 1, 2].map((k) => E[n - 1][k] - E[n - 2][k]), v0 = [0, 1, 2].map((k) => E[n - 2][k] - E[n - 3][k]);
      const j = Math.hypot(v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]);
      jerk = Math.max(jerk, j); if (st.moving) jerkMoving = Math.max(jerkMoving, j);
    }
    screens = st.screens;
    if (Math.abs(st.ix) > 2 || Math.abs(st.iy) > 1) far++;
    const e = R.eyes[R.eyes.length - 1], off = [e[0] - st.centre[0], e[1] - st.centre[1], e[2] - st.centre[2]];
    if (!off0) off0 = off; else if (Math.hypot(off[0] - off0[0], off[1] - off0[1], off[2] - off0[2]) > 1e-6) turned++;
    if (i && Math.hypot(...[0, 1, 2].map((k) => R.eyes[R.eyes.length - 1][k] - R.eyes[R.eyes.length - 2][k])) > 1e-6) pans++;
    if (st.sum !== st.cells) sumOff++;
    clash += st.clash;
    maxShown = Math.max(maxShown, st.shown);
    if (fullAt < 0 && st.cells >= st.full) fullAt = i;
    if (fullAt >= 0 && st.shown < st.full * 0.5) emptied++;
    if (fullAt >= 0) tails.add(st.tail);
    if (st.wrapAt >= 0) wraps++;
    if (i > 170 * 60) lastMin += R.sub.length ? 1 : 0;
  });
  bad(fullAt > 0, `the space fills (${(fullAt / 60).toFixed(0)} s in)`);
  bad(screens >= 3, `full screens move on to the next one (${screens} in 5 minutes of loud music)`);
  bad(far === 0, "never more than 2 screens across or 1 up or down from the first");
  bad(turned === 0, `the camera follows but never turns: always the same angle (${turned} frames turned)`);
  bad(pans > 60, `the camera pans to follow (${pans} frames moving)`);
  notes.pipesScreensIn5Min = screens;
  bad(emptied === 0, `once full it never empties: no fresh start (${emptied} frames under half full)`);
  bad(unloads >= 3, `old screens are unloaded (${unloads} times)`);
  bad(popped === 0, `an old screen goes only once it's faded right out, all at once (${popped} times not)`);
  bad(fadedFrames > 60 && fadeJump === 0, `old screens fade out gradually (${fadedFrames} frames fading, ${fadeJump} sudden steps)`);
  bad(long.p.stats().forced === 0, `nothing ever pushed out early for room (${long.p.stats().forced} pieces)`);
  bad(jerk < 0.01, `the camera glides: its speed never changes sharply (worst ${jerk.toFixed(4)} a frame)`);
  notes.pipesCameraJerk = +jerk.toFixed(4); notes.pipesBufferMostUsed = +maxLive.toFixed(2); notes.pipesUnloads = unloads;
  bad(wraps > 0, "the ring wraps round its buffer");
  bad(long.gl.outside === 0, `every draw inside its buffer (${long.gl.outside} not)`);
  bad(over === 0, `never more than about two and a half screens of pipes kept (${over} frames over)`);
  bad(sumOff === 0, `each cell's count adds up (${sumOff} frames off)`);
  bad(clash === 0, `no two pipe pieces showing in one cell (${clash} found)`);
  notes.pipesFullAfterS = Math.round(fullAt / 60);
  bad(!loud.gl.badBind && !long.gl.badBind, `bindBuffer only ever given a buffer (${loud.gl.badBind || 0} times not: a real browser throws)`);
  bad(long.gl.overflow === 0, `never written past the end of its buffer (${long.gl.overflow} times)`);
  // Reduce Motion: the camera never glides - it's always right on the screen's middle or the lead pipe (a jump)
  let glides = 0;
  runPipes(true, 0.9, 120, (p, R) => { const st = p.stats(), e = R.eyes; if (e.length > 1 && st.moving) { const d = Math.hypot(...[0, 1, 2].map((k) => e[e.length - 1][k] - e[e.length - 2][k])); if (d > 0 && d < 0.5) glides++; } });
  bad(glides === 0, `Reduce Motion: the camera jumps, never glides (${glides} gliding frames)`);
  const fsrc = loud.gl.sources.find((s) => /gl_FragColor/.test(s)) || "";
  bad(/GL_FRAGMENT_PRECISION_HIGH/.test(fsrc) && /precision mediump float/.test(fsrc), "Pipes' fragment shader: highp where the GPU has it, else mediump");
  bad(!/sin\(|fract\(/.test(fsrc) && !/\d{4,}\./.test(fsrc), "no sin() hash or big numbers in Pipes' fragment shader (16-bit phones: 1ddb347)");
  // a forced fresh start
  long.p.next();
  const st0 = long.p.stats();
  bad(st0.shown === 0 && st0.cells === 0, "Next Shape starts the pipes afresh");
}

// ---- 3c2. Vaporwave's skyline for the themes (2026-11-27, the user's: planes and the like lined up with it): each scene
// says where its horizon and skyline are and draws what stands in front of the sky; a theme's sky things go behind
// that (drawn on their own canvas, put under the rest); without Vaporwave, as before
{
  const W = world(false), C = W.VizCfg.c;
  vm.runInContext(read("viztheme.js") + "\n;this.VizTheme = VizTheme;", W, { filename: "viztheme.js" });
  const HZ = { grid: 0.58, drive: 0.56, city: 0.62, sea: 0.6 }, PICS = { grid: 1, drive: 2, city: 3, sea: 1 };
  bad(W.VizVapor.scenery() === null, "no skyline before Vaporwave has drawn");
  for (const sc of Object.keys(HZ)) {
    C.vapor.scene = sc; run2d(W, "vapor", 2, 0.5);
    const s = W.VizVapor.scenery();
    bad(!!s && s.scene === sc, `${sc}: its skyline`);
    if (!s) continue;
    bad(Math.abs(s.hz - HZ[sc]) < 0.01, `${sc}: the horizon where it's drawn (${s.hz.toFixed(3)})`);
    bad(s.top > 0 && s.top <= s.hz, `${sc}: the skyline's top above the horizon (${s.top.toFixed(3)})`);
    if (sc === "sea") bad(s.top === s.hz, "Pastel Sea: nothing standing on its horizon");
    else bad(s.top < s.hz - 0.03, `${sc}: the skyline stands up off the horizon (${s.top.toFixed(3)})`);
    const m = ctx2d("mask"); s.front(m, 720, 405);
    bad(m.rec.calls.drawImage === PICS[sc] && m.rec.calls.fillRect === 1, `${sc}: what's in front drawn (${m.rec.calls.drawImage} pictures, ${m.rec.calls.fillRect} ground)`);
  }
  // a theme on Vaporwave: its sky things on their own canvas, put under the rest ("destination-over"), what's in front cut out
  const fxRun = (id, vapor, secs) => {
    for (const k of Object.keys(C.themes)) C.themes[k] = "off";
    C.themes[id] = "always"; C.themeSongs = true; C.themeHolidays = true; W.VizTheme.refresh(); W.VizTheme.song("Nobody", "Nobody", "Test", "Test");
    const ops = [], g = new Proxy(ctx2d("fx"), { set(o, k, v) { o[k] = v; if (k === "globalCompositeOperation") ops.push(v); return true; },
      get(o, k) { const f = o[k]; return k === "drawImage" ? (...a) => { ops.push("draw:" + ops[ops.length - 1]); return f(...a); } : f; } });
    const cv = { width: 720, height: 405 };
    for (let i = 0; i < secs * 60; i++) {
      W.clock.t += 1000 / 60;
      const lv = music(0.5, W.clock.t);
      W.VizTheme.scenery(vapor ? W.VizVapor.scenery() : null);
      W.VizTheme.now();                              // (as viz.js does each frame: the theme now)
      W.VizTheme.fx(g, 720, 405, 1 / 60, i % 30 === 0 ? 0.6 : 0, 0.5, false, false);
      if (vapor) W.VizClassic.draw("vapor", ctx2d("main"), cv, { W: 720, H: 405, dpr: 1, lv, pk: lv, beat: 0, energy: 0.5, t: W.clock.t / 1000, dt: 1 / 60, n: 64, step: 1 });
    }
    return { on: !!W.VizTheme.now(), under: ops.filter((o) => o === "draw:destination-over").length };
  };
  C.vapor.scene = "drive";
  for (const id of ["topgun", "ssp", "halloween", "doom", "july4", "anzac"]) {
    const on = fxRun(id, true, 6), off = fxRun(id, false, 3);
    bad(on.on, `${id}: the theme's on for the test`);
    bad(on.under > 100, `${id} on Vaporwave: its sky things go behind the skyline (${on.under} frames)`);
    bad(off.under === 0, `${id} elsewhere: drawn as before, nothing put under (${off.under})`);
  }
  const vt = read("viztheme.js");
  bad(/if \(scen\) Object\.assign\(p, \{ side: true,/.test(vt) && /if \(scen\) \{ const from = Math\.random\(\) < 0\.5 \? -1 : 1; Object\.assign\(p, \{ side: true,/.test(vt), "on Vaporwave the F-14s and the Silversun Pickups plane fly across side-on");
  bad(/y: alongSky\(-0\.07, 0\.01\)/.test(vt) && /y: alongSky\(-0\.06, 0\.02\)/.test(vt) && /batY = \(\) => \(scen \? alongSky\(/.test(vt), "the planes and bats fly along the skyline");
  // where along: the skyline's usual height, between its top and the horizon; on the open sea just over the horizon
  for (const sc of Object.keys(HZ)) {
    C.vapor.scene = sc; run2d(W, "vapor", 2, 0.5);
    const s = W.VizVapor.scenery();
    bad(s.line >= s.top && s.line <= s.hz, `${sc}: the skyline's usual height between its top and the horizon (${s.top.toFixed(3)} ${s.line.toFixed(3)} ${s.hz.toFixed(3)})`);
    if (sc === "city") bad(s.line - s.top > 0.08, `Neon City: the planes' height well below the tallest building (${s.line.toFixed(3)} against ${s.top.toFixed(3)})`);
    if (sc === "sea") bad(s.line === s.hz, "Pastel Sea: along the horizon");
  }
  for (const f of ["viz.js", "tvviz.js"]) bad(/VizTheme\.scenery\(style === "vapor" && typeof VizVapor !== "undefined" && VizVapor\.scenery \? VizVapor\.scenery\(\)[^\n]*\n\s*: style === "storm" && typeof VizScene !== "undefined" && VizScene\.stormScenery \? VizScene\.stormScenery\(\) : null\)/.test(read(f)), `${f} tells the theme Vaporwave's skyline, and Thunderstorm's picture's sky`);
}

// ---- 3c2b. Thunderstorm's sky for the flyers (2026-12-04, the user's: Top Gun's jets across the sky, not over the whole
// picture): each picture's open sky (a band) and the skyline below it; the flyers (jets, planes, bats, dragons) keep to the
// band and go behind what stands in front; everything else (glows, fireworks, stars) as before
{
  const W = world(false, true), C = W.VizCfg.c, S = W.VIZ_STORM_SKY, t0 = Date.now();
  vm.runInContext(read("viztheme.js") + "\n;this.VizTheme = VizTheme;", W, { filename: "viztheme.js" });
  for (const [k] of W.VIZ_STORM_PICS) for (const xm of [false, true]) {
    const e = xm ? S[k + "-xmas"] : S[k], nm = k + (xm ? " (Christmas)" : "");
    if (xm && !e) continue;
    bad(!!e, nm + ": its sky traced");
    if (!e) continue;
    bad(e[0] >= 0 && e[0] < e[1] && e[1] <= 100, nm + ": the band's top above its bottom (" + e[0] + ".." + e[1] + ")");
    bad(e[2].length === 21 && e[2].every((y) => y >= 0 && y <= 100), nm + ": the skyline, 21 heights across");
    bad(!e[3] || e[3].every((p) => p[0] >= 0 && p[0] <= 100 && p[1] >= 0 && p[1] <= 100), nm + ": its tips in the picture");
  }
  for (const k of Object.keys(S)) bad(!!W.VIZ_STORM_PIC[k.replace(/-xmas$/, "")], k + ": a picture of that name");
  const v = W.vizStormView(720, 405, 1448, 1086), sky = W.vizStormSky(v, 720, 405, "night", false);
  bad(!!sky && sky.flyOnly && sky.band[0] < sky.band[1] && sky.band[0] > 0 && sky.band[1] < 1, "Night Mountains: a band of sky, for the flyers only");
  const m = ctx2d("mask"); sky.front(m, 720, 405);
  bad(m.rec.calls.fill === 1, "what stands in front of the sky: filled in (" + m.rec.calls.fill + ")");
  bad(W.vizStormSky(v, 720, 405, "nothere", false) === null && W.vizStormSky(null, 720, 405, "night", false) === null, "no picture, or one not traced: no sky (as before)");
  { const was = S["mammoth-xmas"]; S["mammoth-xmas"] = [10, 20, Array(21).fill(30)];
    bad(Math.abs(W.vizStormSky(v, 720, 405, "mammoth", true).band[0] - (v.y + 0.1 * v.h) / 405) < 1e-9 && W.vizStormSky(v, 720, 405, "mammoth", false).band[0] !== W.vizStormSky(v, 720, 405, "mammoth", true).band[0], "a Christmas picture with its own sky");
    S["mammoth-xmas"] = was; }
  C.storm.pic = "night";
  const fxRun = (id, storm, secs) => {
    for (const k of Object.keys(C.themes)) C.themes[k] = "off";
    C.themes[id] = "always"; C.themeSongs = true; C.themeHolidays = true; W.VizTheme.refresh(); W.VizTheme.song("Nobody", "Nobody", "Test", "Test");
    const ops = [], g = new Proxy(ctx2d("fx"), { set(o, k, v) { o[k] = v; if (k === "globalCompositeOperation") ops.push(v); return true; },
      get(o, k) { const f = o[k]; return k === "drawImage" ? (...a) => { ops.push("draw:" + ops[ops.length - 1]); return f(...a); } : f; } });
    const cv = { width: 720, height: 405 };
    for (let i = 0; i < secs * 60; i++) {
      W.clock.t += 1000 / 60;
      const lv = music(0.5, W.clock.t);
      if (storm) W.VizClassic.draw("storm", ctx2d("main"), cv, { lite: false, W: 720, H: 405, dpr: 1, lv, pk: lv, beat: 0, energy: 0.5, t: W.clock.t / 1000, dt: 1 / 60, n: 64, step: 1 });
      W.VizTheme.showing(storm ? "storm" : "bars"); W.VizTheme.scenery(storm ? W.VizScene.stormScenery() : null);
      W.VizTheme.now();
      W.VizTheme.fx(g, 720, 405, 1 / 60, i % 30 === 0 ? 0.6 : 0, 0.5, false, false);
    }
    return { on: !!W.VizTheme.now(), under: ops.filter((o) => o === "draw:destination-over").length };
  };
  fxRun("topgun", true, 1);
  bad(!!W.VizScene.stormScenery() && W.VizScene.stormScenery().flyOnly, "Thunderstorm: its picture's sky, for the themes");
  for (const id of ["topgun", "ssp", "halloween", "fourthwing"]) {
    const on = fxRun(id, true, 2), off = fxRun(id, false, 1);
    bad(on.on, id + ": the theme's on for the test");
    bad(on.under > 90, id + " on Thunderstorm: its flyers go behind what stands in front of the sky (" + on.under + " frames)");
    bad(off.under === 0, id + " elsewhere: drawn as before, nothing put under (" + off.under + ")");
  }
  for (const id of ["july4", "anzac", "doom", "australia"]) {
    const on = fxRun(id, true, 1);
    bad(on.under === 0, id + " on Thunderstorm: no flyers, drawn as before (" + on.under + ")");
  }
  const vt = read("viztheme.js");
  bad(/if \(!scen \|\| \(scen\.flyOnly && !fly\)\) return g;/.test(vt) && /GY = scen && !scen\.flyOnly \?/.test(vt) && /if \(scen\.band\) return rnd\(scen\.band\[0\], scen\.band\[1\]\)/.test(vt), "the flyers only, in the band; the ground as before");
  bad((vt.match(/skyFor\(g, true\)/g) || []).length === 4, "bats, dragons, the Silversun Pickups plane and the F-14s are the flyers");
  notes.stormSkyTestS = (Date.now() - t0) / 1000;
}

// ---- 3c3. Doom's hellscape on Vaporwave (2026-11-27, the user's: red/orange hues): while Doom's theme is on with its
// Colours; changed in the dark of a dip, never a jump; no stars or shooting stars in it; back to the usual after
{
  const W = world(false), C = W.VizCfg.c.vapor, V = () => W.VizVapor.stats();
  let id = null, colours = true;
  W.VizTheme = { id: () => id, uses: (k) => k === "colours" && colours };
  C.scene = "grid"; run2d(W, "vapor", 2, 0.5);
  bad(V().look === "usual", `no theme: the usual look (${V().look})`);
  id = "doom";
  // a frame at a time: the look changes only while dark
  let changedAt = -1, darkThen = 0, maxDark = 0;
  for (let i = 0; i < 120; i++) {
    run2d(W, "vapor", 1 / 60, 0.5);
    maxDark = Math.max(maxDark, V().dark);
    if (changedAt < 0 && V().look === "doom") { changedAt = i; darkThen = V().dark; }
  }
  bad(changedAt > 20 && changedAt < 60, `Doom: the hellscape comes in after a moment (frame ${changedAt})`);
  bad(darkThen > 0.95, `Doom: it changes while the screen's dark (${darkThen.toFixed(2)})`);
  bad(V().look === "doom" && V().dark < 0.01, "Doom: the hellscape showing, the dark gone");
  for (const sc of ["drive", "city", "sea", "grid"]) { C.scene = sc; run2d(W, "vapor", 2, 0.5); bad(V().look === "doom" && V().scene === sc, `Doom: ${sc} in the hellscape`); }
  C.stars = true; let shot = 0; for (let i = 0; i < 120; i++) { run2d(W, "vapor", 0.5, 0.5); if (V().shoot) shot++; }
  bad(shot === 0, `Doom: no shooting stars in the hellscape (${shot})`);
  colours = false; run2d(W, "vapor", 2, 0.5);
  bad(V().look === "usual", "Doom with its Colours off: the usual look");
  colours = true; run2d(W, "vapor", 2, 0.5); id = "marvel"; run2d(W, "vapor", 2, 0.5);
  bad(V().look === "usual", "another theme: the usual look");
  // a theme that throws, or none at all: the usual look, never stopping Vaporwave
  W.VizTheme = { id: () => { throw new Error("x"); }, uses: () => true }; run2d(W, "vapor", 2, 0.5);
  bad(V().look === "usual", "a theme that throws: the usual look");
  const code = read("vizvapor.js");
  bad(/looksAs\(\["doom"\], "colours"\) \? LOOK_DOOM : LOOK/.test(code) && /ids\.indexOf\(VizTheme\.id\(\)\) >= 0 && VizTheme\.uses\(part\)/.test(code), "the hellscape follows Doom's Colours switch");
}

// ---- 3c4. Doom's demons on Vaporwave (2026-11-27, the user's own pictures, full colour): a Cyberdemon on the horizon
// (Grid Mountains; behind the skyline in Sunset Drive), no Mancubus (taken off), three Cacodemons in every sky; only with
// Doom's theme and its Shapes; none until the picture's there, and none (never an error) where there's no Image
{
  const W = world(false, true), C = W.VizCfg.c.vapor, V = () => W.VizVapor.stats();
  let id = "doom", shapes = true;
  W.VizTheme = { id: () => id, uses: (k) => (k === "shapes" ? shapes : true) };
  const want = { grid: 4, drive: 4, city: 3, sea: 3 };
  for (const sc of Object.keys(want)) { C.scene = sc; run2d(W, "vapor", 2, 0.5); bad(V().demons === want[sc], `Doom, ${sc}: ${want[sc]} demons (${V().demons})`); }
  shapes = false; run2d(W, "vapor", 1, 0.5); bad(V().demons === 0, `Doom with its Shapes off: no demons (${V().demons})`);
  shapes = true; id = "marvel"; run2d(W, "vapor", 1, 0.5); bad(V().demons === 0, `another theme: no demons (${V().demons})`);
  const N = world(false), NC = N.VizCfg.c.vapor;
  N.VizTheme = { id: () => "doom", uses: () => true };
  NC.scene = "city"; run2d(N, "vapor", 1, 0.5); bad(N.VizVapor.stats().demons === 0, "no Image (or not loaded yet): no demons, no error");
  const code = read("vizvapor.js");
  bad(/DPIC\.img\.src = "doom-demons\.png"/.test(code) && fs.existsSync(path.join(STATIC, "doom-demons.png")), "the demons' picture is there (static/doom-demons.png)");
  bad(read("sw.js").indexOf('"/doom-demons.png"') >= 0, "sw.js keeps the demons' picture for offline");
  bad(/return looksAs\(\["doom"\], "shapes"\);/.test(code), "the demons follow Doom's Shapes switch");
  bad(!/demon\([^)]*"manc"/.test(code), "no Mancubus in Neon City (the user's)");
  const drive = code.slice(code.indexOf("function drive("), code.indexOf("function drive(") + 3000);
  bad(drive.indexOf("cyberdemon(hz, f);") >= 0 && drive.indexOf("cyberdemon(hz, f);") < drive.indexOf("mg.drawImage(skyline, 0, 0);"), "Sunset Drive: the Cyberdemon behind the skyline");
}

// ---- 3c5. Mario's pieces on Vaporwave (2026-11-27, the user's own six pictures): Bowser on the horizon, Goombas and
// Koopas on the grid floor, pipes, piranhas and fire flowers along the road, pipes in the sea; only with Mario's (or
// Everlong's) theme and its Shapes; none with Doom's demons, none (never an error) where there's no Image
{
  const W = world(false, true), C = W.VizCfg.c.vapor, V = () => W.VizVapor.stats();
  let id = "mario", shapes = true;
  W.VizTheme = { id: () => id, uses: (k) => (k === "shapes" ? shapes : true) };
  const least = { grid: 4, drive: 3, city: 1, sea: 2 };
  for (const sc of Object.keys(least)) { C.scene = sc; run2d(W, "vapor", 2, 0.5); bad(V().mario >= least[sc], `Mario, ${sc}: at least ${least[sc]} pieces (${V().mario})`); }
  id = "everlong64"; C.scene = "grid"; run2d(W, "vapor", 1, 0.5); bad(V().mario >= 4, `Everlong: Mario's pieces too (${V().mario})`);
  id = "mario"; shapes = false; run2d(W, "vapor", 1, 0.5); bad(V().mario === 0, `Mario with its Shapes off: none (${V().mario})`);
  shapes = true; id = "doom"; run2d(W, "vapor", 1, 0.5); bad(V().mario === 0 && V().demons > 0, `Doom: demons, no Mario (${V().mario})`);
  id = "marvel"; run2d(W, "vapor", 1, 0.5); bad(V().mario === 0, `another theme: none (${V().mario})`);
  const N = world(false), NC = N.VizCfg.c.vapor;
  N.VizTheme = { id: () => "mario", uses: () => true };
  NC.scene = "drive"; run2d(N, "vapor", 1, 0.5); bad(N.VizVapor.stats().mario === 0, "no Image (or not loaded yet): no Mario, no error");
  const code = read("vizvapor.js");
  bad(/MPIC\.img\.src = "mario-sprites\.png"/.test(code) && fs.existsSync(path.join(STATIC, "mario-sprites.png")), "Mario's picture is there (static/mario-sprites.png)");
  bad(read("sw.js").indexOf('"/mario-sprites.png"') >= 0, "sw.js keeps Mario's picture for offline");
  const drive = code.slice(code.indexOf("function drive("), code.indexOf("function drive(") + 3000);
  bad(drive.indexOf("bowser(mg") >= 0 && drive.indexOf("bowser(mg") < drive.indexOf("mg.drawImage(skyline, 0, 0);"), "Sunset Drive: Bowser behind the skyline");
  bad(/const ROADSIDE = \["piranha", "piranha", "flower", "flower"\];/.test(code), "Sunset Drive: no palms with Mario's, only piranha pipes and fire flowers (the user's)");
  const gridCode = code.slice(code.indexOf("function grid("), code.indexOf("function grid(") + 1200);
  bad(gridCode.indexOf("bowser(mg") >= 0 && gridCode.indexOf("bowser(mg") < gridCode.indexOf("mg.drawImage(mountains("), "Grid Mountains: Bowser behind the mountains (the user's)");
  // Mario's clouds never overlap (the user's): a long while drifting, going round many times
  { C.scene = "sea"; id = "mario"; let hit = 0; for (let i = 0; i < 40; i++) { run2d(W, "vapor", 3, 0.5); if (V().mcHit) hit++; } bad(hit === 0, `Pastel Sea: Mario's clouds never overlap (${hit} of 40 checks)`);
    bad(V().mcFront <= 4, `Pastel Sea: four Mario clouds at most (${V().mcFront})`); }
  bad(/MARIO_CLOUDS = 4/.test(code) && /Math\.min\(2, Math\.round\(c\.img\.width \* 0\.7/.test(code), "Mario's clouds: four, a little smaller, never over twice the picture (the user's)");
  { const at = code.indexOf("sun(g, W * sunX"), q = code.indexOf("for (const q of mcDraw) mario(g, \"cloud\"", at); bad(at > 0 && q > at && q - at < 400, "Pastel Sea: Mario's clouds in front of the sun (the user's)"); }
  const cityAt = code.indexOf("function city("), cityCode = code.slice(cityAt, code.indexOf("function sea(", cityAt));
  bad(cityCode.indexOf("mario(g, \"qblock\", PW * 0.27") >= 0 && cityCode.indexOf("mario(g, \"qblock\"") < cityCode.indexOf("g.drawImage(src[li]"), "Neon City: the ? Block off to the left, behind the buildings (the user's)");
  bad(cityCode.indexOf("bowser(") < 0 && /mario\(g, "qblock"/.test(cityCode) && /qblock: \[103, 34, 16, 16\]/.test(code), "Neon City: no Bowser, a ? Block for the moon (the user's)");
  const seaCode = code.slice(code.indexOf("function sea("), code.indexOf("function sea(") + 2500);
  bad(seaCode.indexOf("pipeAt(") < 0 && /mario\(bg, "cloud"/.test(seaCode) && /cloud3: \[86, 34, 16, 12\]/.test(code), "Pastel Sea: no pipes, Mario's clouds (the user's)");
  // the car in Sunset Drive: Mario in his kart (the user's), the usual car otherwise
  bad(/kart: \[169, 0, 28, 30\]/.test(code) && /mario\(c, "kart"/.test(code.slice(code.indexOf("function car("), code.indexOf("function car(") + 900)), "Sunset Drive: Mario's kart for the car");
  // a piranha: down in its pipe, then up, then down; up and still with Reduce Motion
  bad(W.VizVapor._piranhaUp && W.VizVapor._piranhaUp(0, false) === 0 && W.VizVapor._piranhaUp(3, false) === 1 && W.VizVapor._piranhaUp(0, true) === 1, "piranha plants come up and go down (up and still with Reduce Motion)");
}

// ---- 3c6. The Morphin Grid (2026-11-28, the user's): Grid Mountains' floor lines in the Rangers' colours while Power
// Rangers' theme is on with its Colours; the usual neon otherwise
{
  const W = world(false), C = W.VizCfg.c.vapor, V = () => W.VizVapor.stats();
  let id = "rangers", cols = true;
  W.VizTheme = { id: () => id, uses: (k) => (k === "colours" ? cols : true) };
  C.scene = "grid"; run2d(W, "vapor", 1, 0.5); bad(V().morphin === true, "Power Rangers: the Morphin Grid");
  cols = false; run2d(W, "vapor", 1, 0.5); bad(V().morphin === false, "Power Rangers with its Colours off: the usual grid");
  cols = true; id = "mario"; run2d(W, "vapor", 1, 0.5); bad(V().morphin === false, "another theme: the usual grid");
  id = "rangers"; C.scene = "drive"; run2d(W, "vapor", 1, 0.5); bad(V().morphin === true, "Sunset Drive's grid in the Morphin colours too (the user's)");
  C.scene = "city"; run2d(W, "vapor", 1, 0.5); bad(V().morphin === false, "Neon City has no grid");
  const code = read("vizvapor.js");
  bad(/const MORPHIN = \["#ff2b2b", "#2f7dff", "#ffd52b", "#ff5fb8", "#7c8496"\]/.test(code), "the Morphin Grid: red, blue, yellow, pink, black (the user's)");
}

// ---- 3c7. Power Rangers' pieces on Vaporwave (2026-11-28, the Genesis sprite sheets the user found): the Megazord
// behind the mountains and the skyline, the Dragonzord out at sea, Goldar flying through the palms; only with the
// theme and its Shapes; none (never an error) where there's no Image
{
  const W = world(false, true), C = W.VizCfg.c.vapor, V = () => W.VizVapor.stats();
  let id = "rangers", shapes = true;
  W.VizTheme = { id: () => id, uses: (k) => (k === "shapes" ? shapes : true) };
  const least = { grid: 1, drive: 1, city: 2, sea: 1 };
  for (const sc of Object.keys(least)) { C.scene = sc; run2d(W, "vapor", 4, 0.5); bad(V().rangers >= least[sc], `Power Rangers, ${sc}: at least ${least[sc]} (${V().rangers})`); }
  // no flying Goldar (taken off, the user's): Sunset Drive has just the Megazord, Pastel Sea just the Dragonzord
  C.scene = "drive"; let most = 0; for (let i = 0; i < 20; i++) { run2d(W, "vapor", 2, 0.5); most = Math.max(most, V().rangers); } bad(most === 1, `Sunset Drive: no flying Goldar (${most} drawn at most)`);
  bad(!/function goldar\(/.test(read("vizvapor.js")), "no flying Goldar in the code");
  // the zords out of Waves (the user's, 2026-11-28): the Power Rangers list keeps just the logo, 71 and the coins
  { const m = /rangers: \[([^\]]*)\]/.exec(read("vizmesh.js")); bad(m && m[1].trim() === "88, 71, ...powerCoinIds", `Waves: no zords in the Power Rangers shapes (${m && m[1]})`); }
  // Flow's power coins see-through, as Waves draws them: the traced lines only, no picture laid over
  { const fl = read("vizflow.js"); bad(!/power-coins\.png/.test(fl) && !/power-coins\.png/.test(read("sw.js")) && /VizShapes\.POWER_COINS\.map/.test(fl), "Flow: the power coins see-through, lines only"); }
  bad(/const k = demonUnit\(\) \* 1\.3, water = hz/.test(read("vizvapor.js")), "Pastel Sea: the Dragonzord bigger (the user's)");
  shapes = false; run2d(W, "vapor", 1, 0.5); bad(V().rangers === 0, `Power Rangers with its Shapes off: none (${V().rangers})`);
  shapes = true; id = "mario"; run2d(W, "vapor", 1, 0.5); bad(V().rangers === 0, `another theme: none (${V().rangers})`);
  const N = world(false), NC = N.VizCfg.c.vapor;
  N.VizTheme = { id: () => "rangers", uses: () => true };
  NC.scene = "sea"; run2d(N, "vapor", 1, 0.5); bad(N.VizVapor.stats().rangers === 0, "no Image (or not loaded yet): none, no error");
  const code = read("vizvapor.js");
  bad(/RPIC\.img\.src = "rangers-sprites\.png"/.test(code) && fs.existsSync(path.join(STATIC, "rangers-sprites.png")), "the Rangers' picture is there (static/rangers-sprites.png)");
  bad(read("sw.js").indexOf('"/rangers-sprites.png"') >= 0, "sw.js keeps the Rangers' picture for offline");
  const g0 = code.indexOf("function grid("), gc = code.slice(g0, code.indexOf("mg.drawImage(mountains(", g0) + 30);
  const c0 = code.indexOf("function city("), cc = code.slice(c0, code.indexOf("function sea(", c0));
  bad(cc.indexOf("cityFight(g") >= 0 && cc.indexOf("cityFight(g") < cc.indexOf("g.drawImage(src[li]"), "Neon City: Goldar and the Dragonzord fighting behind the buildings (the user's)");
  bad(code.indexOf("by = Math.min(hz - 2, Math.round(S.line + 34 * k)); k = Math.min(k, (by - 4) / 97);") >= 0, "Neon City's fighters bigger, standing down at the horizon, legs behind the buildings, never off the top (the user's)");
  // the fight: each strikes in turn, the other hurt as it lands; a breather between
  { const F = W.VizVapor._fightAt, at = (t) => { const m = F(t); return m.g + "/" + m.d; };
    bad(at(0.3) === "goldarStand/dragon" && at(0.7) === "goldarReady/dragon" && at(1.1) === "goldarSwing/dragon" && at(2.5) === "goldarHurt/dragonPunch" && at(2.9) === "goldarHurt/dragonHit" && at(4) === "goldarStand/dragon",
      `Neon City's fight: Goldar winds up and cuts, the Dragonzord is hit; then it strikes back (${[0.3, 0.7, 1.1, 2.5, 2.9, 4].map(at).join(" ")})`);
    let jump = 0, prev = F(0); for (let t = 0; t < 4.4; t += 1 / 60) { const m = F(t); jump = Math.max(jump, Math.abs(m.gs - prev.gs), Math.abs(m.ds - prev.ds)); prev = m; }
    bad(jump < 3.5, `the fighters step smoothly (a lunge is quick), never jump (${jump.toFixed(2)} a frame at most)`); }
  { const M = W.VizVapor._megaAt, at = (t) => M(t).key;
    bad(at(1) === "mega" && ["mega", "mega2", "mega3", "mega4"].indexOf(at(4)) >= 0 && at(7.7) === "megaRaise" && ["megaBolt", "megaRaise"].indexOf(at(8.5)) >= 0 && M(12).flip === true && M(4).flip === false,
      `the Megazord stands, walks, raises the Power Sword with lightning, walks back (${[1, 4, 7.7, 8.5, 12].map(at).join(" ")})`);
    let seen = {}; for (let t = 8; t < 9; t += 0.01) seen[at(t)] = 1; bad(seen.megaBolt && seen.megaRaise, "the sword crackles (lightning on and off)");
    let jump = 0, px = M(0).x; for (let t = 0; t < 14; t += 1 / 60) { jump = Math.max(jump, Math.abs(M(t).x - px)); px = M(t).x; } bad(jump < 0.003, `he walks smoothly (${jump.toFixed(4)} a frame)`); }
  bad(code.indexOf("const by = Math.min(hz + 2, Math.round(top + d[3] * k * 0.22))") >= 0 && code.indexOf("megazord(mg, hz, f, mountains(L, hz));") >= 0 && code.indexOf("megazord(mg, hz, f, skyline);") >= 0, "the Megazord stands up over the skyline where he is (the user's)");
  bad(gc.indexOf("megazord(mg") >= 0, "Grid Mountains: the Megazord behind the mountains");
  const d0 = code.indexOf("function drive("), dc = code.slice(d0, d0 + 3000);
  bad(dc.indexOf("megazord(mg") >= 0 && dc.indexOf("megazord(mg") < dc.indexOf("mg.drawImage(skyline, 0, 0);"), "Sunset Drive: the Megazord behind the skyline");
}

// ---- 3c8. Dragon Ball Z's Great Ape on Vaporwave (2026-11-28, the Oozaru sheet the user found): Vegeta's (the user's:
// just him), behind the mountains, the skyline and the buildings, not on the beach (the user's); only with the
// theme and its Shapes; he stands and rages (no half Galick Gun), still with Reduce Motion; Saiyan pods over Pastel Sea
{
  const W = world(false, true), C = W.VizCfg.c.vapor, V = () => W.VizVapor.stats();
  let id = "dbz", shapes = true;
  W.VizTheme = { id: () => id, uses: (k) => (k === "shapes" ? shapes : true) };
  for (const sc of ["grid", "city"]) {
    C.scene = sc; run2d(W, "vapor", 4, 0.5);
    bad(V().oozaru === 1 && /^veg/.test(V().ozPose), `Dragon Ball Z, ${sc}: Vegeta's Great Ape (${V().oozaru} ${V().ozPose})`);
  }
  C.scene = "sea"; run2d(W, "vapor", 4, 0.5); bad(V().oozaru === 0, `Dragon Ball Z, Pastel Sea: no Vegeta on the beach (${V().oozaru})`);
  bad(V().shenron === 0, `Shenron only in Sunset Drive (${V().shenron})`);
  C.scene = "drive"; run2d(W, "vapor", 4, 0.5);
  bad(V().oozaru === 0 && V().shenron === 1, `Dragon Ball Z, Sunset Drive: Shenron in Vegeta's place (${V().oozaru} ${V().shenron})`);
  bad(fs.existsSync(path.join(STATIC, "shenron.png")) && read("sw.js").indexOf('"/shenron.png"') > 0, "Shenron's picture there and kept offline");
  // before Sunset Drive changes scene: a flash, Shenron gone, the seven Dragon Balls scattering, then the dip
  W.VizVapor.next(); run2d(W, "vapor", 0.12, 0.5);
  bad(V().wish && V().flash > 0.3 && V().scene === "drive", `the wish: a flash first, still Sunset Drive (${V().wish} ${V().flash} ${V().scene})`);
  run2d(W, "vapor", 0.8, 0.5);
  bad(V().shenron === 0 && V().balls === 7 && V().flash === 0 && V().scene === "drive", `Shenron gone, seven Dragon Balls (${V().shenron} ${V().balls} ${V().scene})`);
  let left = 7, gone = false;
  for (let i = 0; i < 40 && V().scene === "drive"; i++) { run2d(W, "vapor", 0.1, 0.5); if (V().scene === "drive") { if (V().balls > left) gone = true; left = V().balls; } }
  bad(!gone && left < 7 && V().scene === "city", `the balls scatter off the sky, then the scene changes (${left} left, ${V().scene})`);
  bad(fs.existsSync(path.join(STATIC, "dragon-balls.png")) && read("sw.js").indexOf('"/dragon-balls.png"') > 0, "the Dragon Balls' picture there and kept offline");
  // by chance, the red Shenron and the Black Star Dragon Balls instead (each time Sunset Drive comes round)
  for (const f of ["shenron-red.png", "dragon-balls-black.png"]) bad(fs.existsSync(path.join(STATIC, f)) && read("sw.js").indexOf('"/' + f + '"') > 0, `${f} there and kept offline`);
  C.scene = "grid"; run2d(W, "vapor", 2, 0.5); C.scene = "drive"; run2d(W, "vapor", 2, 0.5); W.VizVapor._shenRed(true); run2d(W, "vapor", 0.5, 0.5);
  bad(V().shenron === 1 && V().shenKind === "red", `the red Shenron (${V().shenron} ${V().shenKind})`);
  W.VizVapor.next(); run2d(W, "vapor", 1, 0.5);
  bad(V().shenron === 0 && V().balls === 7 && V().shenKind === "red", `the red one's wish: the Black Star balls (${V().balls} ${V().shenKind})`);
  run2d(W, "vapor", 4, 0.5);
  const kinds = {};
  for (let i = 0; i < 30; i++) { C.scene = i % 2 ? "drive" : "city"; run2d(W, "vapor", 4, 0.5); if (V().scene === "drive") kinds[V().shenKind] = 1; }
  bad(kinds.red && kinds.green, `green or red by chance each time (${Object.keys(kinds)})`);
  // Grid Mountains: Goten and Trunks do every step of the fusion dance, a flash, then Gotenks fights and stays
  {
    const fa = W.VizVapor._fuseAt, order = [];
    for (let u = 0; u < 60; u += 0.05) { const m = fa(u, false), k = m.kids !== undefined ? "k" + m.kids : m.fight ? "fight" : "gk"; if (order[order.length - 1] !== k) order.push(k); }
    bad(order.join(" ") === "k0 k1 k2 k3 k4 k5 k6 k7 k8 fight", `the fusion: all eight steps, fingers touching, then fighting on (${order.join(" ")})`);
    const seenAt = new Set(); for (let u = 300; u < 310; u += 0.05) seenAt.add(fa(u, false).gk);
    bad(fa(500, false).fight && [6, 7, 8, 9, 12, 13, 14, 15, 16, 17].every((n) => seenAt.has(n)) && !seenAt.has(5) && fa(0, true).gk === 0, `Gotenks goes through all his moves over and over, no standing loop; with Reduce Motion just him standing (${[...seenAt]})`);
    for (const f of ["fusion-dance.png", "gotenks.png"]) bad(fs.existsSync(path.join(STATIC, f)) && read("sw.js").indexOf('"/' + f + '"') > 0, `${f} there and kept offline`);
    C.scene = "city"; run2d(W, "vapor", 2, 0.5); bad(V().fuse === 0, `no fusion outside Grid Mountains (${V().fuse})`);
    C.scene = "grid"; let fl = 0, poses = {};
    for (let i = 0; i < 200; i++) { run2d(W, "vapor", 0.1, 0.5); if (V().scene === "grid") { fl = Math.max(fl, V().flash); poses[V().fusePose.replace(/\d/g, "")] = 1; } }
    bad(poses.kids && poses["gotenks-fight"] && fl > 0.5 && V().fuse === 1, `on Grid Mountains: the kids, a flash, Gotenks (${Object.keys(poses)} ${fl})`);
  }
  // coming in: as the dip lifts on Sunset Drive, a flash, and only then Shenron
  C.scene = "city"; run2d(W, "vapor", 4, 0.5); C.scene = "drive";
  let inFlash = 0, seenBefore = false, seenAt = -1;
  for (let i = 0; i < 90; i++) { run2d(W, "vapor", 1 / 60, 0.5); if (V().scene !== "drive") continue; inFlash = Math.max(inFlash, V().flash); if (V().shenron && seenAt < 0) { seenAt = i; seenBefore = inFlash < 0.5; } }
  bad(inFlash > 0.5 && seenAt > 0 && !seenBefore, `Shenron flashes in (flash ${inFlash}, shown ${seenAt}, before the flash ${seenBefore})`);
  C.scene = "city"; run2d(W, "vapor", 4, 0.5);   // (where the turns below start from)
  C.scene = "turns"; W.VizVapor.next(); W.VizVapor.next(); W.VizVapor.next(); run2d(W, "vapor", 3, 0.5);
  bad(V().scene === "drive" && !V().wish && V().shenron === 1, `taking turns: Sunset Drive, Shenron back (${V().scene} ${V().wish} ${V().shenron})`);
  {
    const R = world(true, true), RC = R.VizCfg.c.vapor; R.VizTheme = W.VizTheme; RC.scene = "drive"; run2d(R, "vapor", 2, 0.5);
    R.VizVapor.next(); run2d(R, "vapor", 0.12, 0.5);
    bad(!R.VizVapor.stats().wish && R.VizVapor.stats().flash === 0, `Reduce Motion: no flash, no wish (${R.VizVapor.stats().wish})`);
  }
  const at = W.VizVapor._ozAt, seen = {};
  for (let t = 0; t < 8; t += 0.05) seen[at(t).key] = 1;
  const code = read("vizvapor.js"), keys = /const OOZ = \{([^}]*)\}/.exec(code)[1].match(/(\w+): \[/g).map((k) => k.slice(0, -3));
  bad(keys.join(" ") === "veg vegRoar vegPound" && keys.every((k) => seen[k]), `only Vegeta, every pose used (${keys.join(" ")})`);
  bad(at(1).key === "veg" && /^veg(Roar|Pound)$/.test(at(6).key) && at(7.5).key === "veg", "stands, rages, stands");
  bad(!/ssTurn|baby|vegLean|vegCrouch/.test(code), "no Super Saiyan, Baby Vegeta or half Galick Gun");
  bad(fs.existsSync(path.join(STATIC, "oozaru-sprites.png")) && read("sw.js").indexOf('"/oozaru-sprites.png"') > 0, "the Great Ape's sheet there and kept offline");
  // two Saiyan pods over Pastel Sea (the user's eye-pod sheet): one way, a while later the other, facing the way they fly
  const pa = W.VizVapor._podsAt, hz = 110;
  const p1 = pa(3, hz), p2 = pa(19, hz), p3 = pa(10, hz);
  bad(p1 && p2 && !p3, "the pods: a pass, then a gap");
  bad(p1 && p2 && Math.cos(p1.angle) > 0.9 && Math.cos(p2.angle) < -0.9 && Math.sin(p1.angle) > 0 && Math.sin(p2.angle) > 0, "the pods: left to right, then right to left, coming down a little towards the horizon");
  bad(p1 && p1.y < hz && pa(5.9, hz).y < hz, "the pods: in the sky, over the horizon");
  bad(/const POD = \[\[0, 0, 40, 31, 28, 16\]/.test(code) && /west \? -1 : 1/.test(code) && /c\.scale\(-1, 1\)/.test(code) && !/rotate\(p\.angle/.test(code), "the sheet's own east-facing frames, mirrored going west, not turned");
  bad(fs.existsSync(path.join(STATIC, "saiyan-pod.png")) && read("sw.js").indexOf('"/saiyan-pod.png"') > 0, "the pods' frames there and kept offline");
  let most = 0; C.scene = "sea"; for (let i = 0; i < 40; i++) { run2d(W, "vapor", 3, 0.5); most = Math.max(most, V().pods); } bad(most === 2, `Pastel Sea: the two pods fly over (${most} at most)`);
  C.scene = "drive"; most = 0; for (let i = 0; i < 10; i++) { run2d(W, "vapor", 8, 0.5); most = Math.max(most, V().pods); } bad(most === 0, `Sunset Drive: no pods (${most})`);
  // Goku on the Flying Nimbus over Pastel Sea (the user's sheet), never on screen with the pods (the user's): he flies
  // only between their passes, starting and finishing off screen, each way in turn
  const na = W.VizVapor._nimbusAt;
  { let both = 0, nim = 0, east = 0, west = 0;
    for (let t = 0; t < 64; t += 0.02) { const a = pa(t, hz), n = na(t, hz); if (a && n) both++; if (n) { nim++; if (n.east) east++; else west++; } }
    bad(both === 0 && nim > 0 && east > 0 && west > 0, `Goku on the Nimbus: never with the pods, both ways (${both} together, ${east} east, ${west} west)`); }
  { const pw = W.VizVapor.stats().pw, ends = [na(8.001, hz), na(13.999, hz), na(24.001, hz), na(29.999, hz)];
    bad(ends.every((n) => n && (n.x < -0.15 * pw || n.x > 1.15 * pw)), "Goku on the Nimbus: comes on and goes off the screen's edges"); }
  bad(fs.existsSync(path.join(STATIC, "nimbus.png")) && read("sw.js").indexOf('"/nimbus.png"') > 0, "the Nimbus frames there and kept offline");
  most = 0; C.scene = "sea"; for (let i = 0; i < 40; i++) { run2d(W, "vapor", 3, 0.5); most = Math.max(most, V().nimbus); } bad(most === 1, `Pastel Sea: Goku flies over (${most} at most)`);
  // Kame House out on Pastel Sea's water (the user's picture, cut out by Codex), drawn as it is, with a reflection and surf
  C.scene = "sea"; run2d(W, "vapor", 2, 0.5); bad(V().kame === 1, `Pastel Sea: Kame House on the water (${V().kame})`);
  bad(V().seaPalms === 0, `Pastel Sea: no palms with Dragon Ball Z, Kame House the focus (${V().seaPalms})`);
  C.scene = "grid"; run2d(W, "vapor", 2, 0.5); bad(V().kame === 0, `Grid Mountains: no Kame House (${V().kame})`);
  bad(fs.existsSync(path.join(STATIC, "kame-house.png")) && read("sw.js").indexOf('"/kame-house.png"') > 0, "Kame House's picture there and kept offline");
  shapes = false; C.scene = "grid"; run2d(W, "vapor", 1, 0.5); bad(V().oozaru === 0, `Dragon Ball Z with its Shapes off: none (${V().oozaru})`);
  shapes = true; id = "rangers"; run2d(W, "vapor", 1, 0.5); bad(V().oozaru === 0, `another theme: none (${V().oozaru})`);
}

// ---- 3c9. Christian's on Vaporwave (2026-11-28, a request the user passed on): only with the theme and its Shapes. A cross
// on Grid Mountains' peak with the sun's rays; a dove over Sunset Drive now and then, and before its scene change a
// beam of light onto the road, a flash as it ends, then the dip; neon crosses on Neon City's tallest buildings; Jesus
// walking out over Pastel Sea towards the sun; the stars making a cross now and then. Reduce Motion: no beam, flash or dove
{
  const W = world(false, true), C = W.VizCfg.c.vapor, V = () => W.VizVapor.stats();
  let id = "christian", shapes = true;
  W.VizTheme = { id: () => id, uses: (k) => (k === "shapes" ? shapes : true) };
  const has = (w) => V().holy.split(" ").indexOf(w) >= 0;
  C.scene = "grid"; run2d(W, "vapor", 4, 0.5);
  bad(has("cross") && has("rays") && V().oozaru === 0 && V().fuse === 0, `Christian, Grid Mountains: the cross on the peak, the sun's rays (${V().holy})`);
  C.scene = "city"; run2d(W, "vapor", 4, 0.5);
  let neon = 0; for (let i = 0; i < 20; i++) { run2d(W, "vapor", 1, 0.5); neon = Math.max(neon, V().holy.split(" ").filter((x) => x === "neon").length); }
  bad(neon >= 1 && !has("cross"), `Neon City: a neon cross on the tallest buildings (${neon} at most)`);
  C.scene = "sea"; let walk = 0, gap = 0;
  for (let i = 0; i < 40; i++) { run2d(W, "vapor", 1, 0.5); if (V().scene === "sea") { if (has("jesus")) walk++; else gap++; } }
  bad(walk > 15 && gap > 2 && V().kame === 0, `Pastel Sea: Jesus walking on the water, then a while without (${walk} on, ${gap} off)`);
  const hw = W.VizVapor._holyWalk, a = hw(1, false), b = hw(15, false);
  bad(a && b && b.z > a.z && !hw(28, false) && hw(30.2, false) && hw(30.2, false).z < 1.1, "he walks away towards the sun, gone a while, then again from near");
  bad(hw(5, true).z === hw(500, true).z && hw(5, true).step === 0, "with Reduce Motion: him standing still on the water");
  C.scene = "drive"; run2d(W, "vapor", 4, 0.5);
  let dove = 0; for (let i = 0; i < 40; i++) { run2d(W, "vapor", 0.5, 0.5); if (has("dove")) dove++; }
  bad(dove > 3 && dove < 30 && V().shenron === 0, `Sunset Drive: a dove over now and then (${dove} of 40)`);
  // before the scene change: the beam coming down, then a flash as it ends, then the dip (still Sunset Drive until then)
  W.VizVapor.next(); run2d(W, "vapor", 0.5, 0.5);
  bad(V().wish && has("beam") && V().flash === 0 && V().scene === "drive" && !has("dove"), `the beam of light, no flash yet, no dove (${V().holy} ${V().flash})`);
  let fl = 0; for (let i = 0; i < 40 && V().scene === "drive"; i++) { run2d(W, "vapor", 0.1, 0.5); if (V().scene === "drive") fl = Math.max(fl, V().flash); }
  bad(fl > 0.5 && V().scene === "city", `a flash as it ends, then Neon City (${fl} ${V().scene})`);
  // coming in: no flash (that's Shenron's)
  C.scene = "drive"; let inFl = 0; for (let i = 0; i < 120; i++) { run2d(W, "vapor", 1 / 60, 0.5); if (V().scene === "drive" && !V().wish) inFl = Math.max(inFl, V().flash); }
  bad(inFl === 0, `no flash coming in to Sunset Drive (${inFl})`);
  // the stars' cross, now and then, at night
  let st = 0, no = 0; for (let i = 0; i < 70; i++) { run2d(W, "vapor", 1, 0.5); if (has("stars")) st++; else no++; }
  bad(st > 3 && no > st * 2, `the stars make a cross now and then (${st} of 70)`);
  {
    const R = world(true, true), RC = R.VizCfg.c.vapor; R.VizTheme = W.VizTheme; RC.scene = "drive"; run2d(R, "vapor", 2, 0.5);
    let d = 0; for (let i = 0; i < 40; i++) { run2d(R, "vapor", 0.5, 0.5); if (R.VizVapor.stats().holy.indexOf("dove") >= 0) d++; }
    R.VizVapor.next(); run2d(R, "vapor", 0.5, 0.5);
    bad(d === 0 && !R.VizVapor.stats().wish && R.VizVapor.stats().flash === 0 && R.VizVapor.stats().holy.indexOf("beam") < 0, `Reduce Motion: no dove, beam or flash (${d})`);
    RC.scene = "grid"; run2d(R, "vapor", 3, 0.5); bad(R.VizVapor.stats().holy.indexOf("cross") >= 0, "Reduce Motion: the cross still there");
  }
  shapes = false; C.scene = "grid"; run2d(W, "vapor", 3, 0.5); bad(V().holy === "", `Christian with its Shapes off: none (${V().holy})`);
  shapes = true; id = "dbz"; run2d(W, "vapor", 1, 0.5); bad(V().holy === "", `another theme: none (${V().holy})`);
  const mesh = read("vizmesh.js"), flow = read("vizflow.js");
  bad(/christian: holyIds/.test(mesh) && /christian: \[holyCross, holyDove, holyFish, holyThorns, holyHands, chiRho\]/.test(flow), "Christian's Waves and Flow shapes");
  const kind = flow.slice(flow.indexOf("const KIND = new Map()"), flow.indexOf("const KIND = new Map()") + 3000), cross = /function holyCross\(.*/.exec(flow)[0];
  bad(!/holyCross/.test(kind) && /holyDove/.test(kind) && !/\bt\b|\brot|\bturn\b/.test(cross.replace("function holyCross(lv, t, e, bass)", "")), "Flow's cross always upright: no theme motion, never turned");
}

// ---- 3c10. Halo's on Vaporwave (2026-11-28, the user's picture, Pastel Sea first): the ring rising out of the sea in the
// middle of every scene, graded to its colours, no sun; only with the theme and its Shapes
{
  const W = world(false, true), C = W.VizCfg.c.vapor, V = () => W.VizVapor.stats();
  let id = "halo", shapes = true;
  W.VizTheme = { id: () => id, uses: (k) => (k === "shapes" ? shapes : true) };
  C.scene = "sea"; run2d(W, "vapor", 4, 0.5);
  bad(V().ring === 1 && V().sunX === 0, `Halo, Pastel Sea: the ring and no sun (${V().ring} ${V().sunX})`);
  for (const sc of ["grid", "drive", "city"]) { C.scene = sc; run2d(W, "vapor", 4, 0.5); bad(V().scene === sc && V().ring === 1 && V().sun === false, `Halo, ${sc}: the ring and no sun (${V().ring} ${V().sun})`); }
  { const code = read("vizvapor.js"); bad(/HRING\[key\] = c/.test(code) && /lum\(hex\(L\.sky\[3\]\)\)/.test(code), "each scene's ring graded to its own colours, darker scenes more"); }
  shapes = false; C.scene = "sea"; run2d(W, "vapor", 3, 0.5); bad(V().ring === 0 && V().sunX === 0.62, `Halo with its Shapes off: no ring, the sun where it was (${V().ring} ${V().sunX})`);
  shapes = true; id = "dbz"; run2d(W, "vapor", 1, 0.5); bad(V().ring === 0 && V().sunX === 0.62, `another theme: no ring (${V().ring})`);
  C.scene = "grid"; run2d(W, "vapor", 3, 0.5); bad(V().ring === 0 && V().sun === true, `another theme, Grid Mountains: the sun, no ring (${V().ring} ${V().sun})`);
  bad(fs.existsSync(path.join(STATIC, "halo-ring.png")) && read("sw.js").indexOf('"/halo-ring.png"') > 0, "the ring's picture there and kept offline");
}

// ---- 3c11. Zelda's on Vaporwave (2026-11-28, the user's pictures): the Triforce for the sun on Grid Mountains and Sunset
// Drive (Pastel Sea keeps its sun; Neon City is Clock Town with the moon), Link on his horse for the car and the castle for the skyline on Sunset Drive, Link's boat on Pastel
// Sea; only with the theme and its Shapes; still with Reduce Motion
{
  const W = world(false, true), C = W.VizCfg.c.vapor, V = () => W.VizVapor.stats();
  let id = "zelda", shapes = true;
  W.VizTheme = { id: () => id, uses: (k) => (k === "shapes" ? shapes : true) };
  const want = { grid: "1,0,0,0", drive: "1,1,1,0", city: "0,0,0,0", sea: "0,0,0,1" };
  for (const sc of Object.keys(want)) { C.scene = sc; run2d(W, "vapor", 4, 0.5); bad(V().scene === sc && V().zelda === want[sc], `Zelda, ${sc}: Triforce, Link, castle, boat ${V().zelda} (want ${want[sc]})`); }
  C.scene = "city"; run2d(W, "vapor", 2, 0.5);
  bad(V().clockTown, "Zelda Neon City builds the Clock Town strips");
  C.scene = "sea"; run2d(W, "vapor", 2, 0.5); bad(V().sun && V().cFront > 0, `Pastel Sea: its clouds in front of the sun (the user's; ${V().cFront})`);
  C.scene = "grid"; run2d(W, "vapor", 2, 0.5); const th = read("viztheme.js");
  bad(W.VizVapor.triShown() && /!rings\.some\(\(r\) => r\.kind === "tri"\) && !triHere\(\)/.test(th) && /r\.kind === "tri" && triHere\(\)/.test(th), "the theme's Triforce moment left out while Vaporwave shows the Triforce (the user's)");
  C.scene = "drive"; run2d(W, "vapor", 3, 0.5); const fr = new Set(); for (let i = 0; i < 30; i++) { run2d(W, "vapor", 0.05, 0.5); fr.add(V().zFrame); }
  bad([0, 1, 2, 3].every((n) => fr.has(n)), `Link's horse goes through its four walk frames (${[...fr]})`);
  { const R = world(true, true), RC = R.VizCfg.c.vapor; R.VizTheme = W.VizTheme; RC.scene = "drive"; run2d(R, "vapor", 3, 0.5); const s = new Set(); for (let i = 0; i < 20; i++) { run2d(R, "vapor", 0.1, 0.5); s.add(R.VizVapor.stats().zFrame); } bad(s.size === 1 && s.has(0), `Reduce Motion: Link's horse standing still (${[...s]})`); }
  shapes = false; run2d(W, "vapor", 2, 0.5); bad(V().zelda === "0,0,0,0", `Zelda with its Shapes off: none (${V().zelda})`);
  shapes = true; id = "mario"; run2d(W, "vapor", 2, 0.5); bad(V().zelda === "0,0,0,0", `another theme: none (${V().zelda})`);
  for (const f of ["zelda-horse.png", "zelda-castle.png", "zelda-boat.png", "zelda-clock-town.png"]) bad(fs.existsSync(path.join(STATIC, f)) && read("sw.js").indexOf('"/' + f + '"') > 0, `${f} there and kept offline`);
}

// ---- 3c13. A look held for one scene (2026-12-01, the user's: picked in the visualiser menu): that theme's look in that
// scene only, whatever the theme is, the other scenes left to the theme; its random pick held too
{
  const W = world(false, true), C = W.VizCfg.c.vapor, V = () => W.VizVapor.stats();
  let id = "kiss";
  W.VizTheme = { id: () => id, uses: () => true };
  const has = (w) => (V().cnc || "").split(" ").indexOf(w) >= 0;
  C.lookCity = "zelda"; C.scene = "city"; run2d(W, "vapor", 3, 0.5);
  bad(V().clockTown, "Clock Town held for Neon City: there, with another theme on");
  C.scene = "grid"; run2d(W, "vapor", 3, 0.5);
  bad(V().zelda === "0,0,0,0", `...and not in Grid Mountains (${V().zelda})`);
  const sides = {};
  for (const sd of ["soviet", "allied", "yuri"]) {
    C.lookCity = "cnc:" + sd; let all = true;
    for (let i = 0; i < 4; i++) { C.scene = "grid"; run2d(W, "vapor", 2, 0.5); C.scene = "city"; run2d(W, "vapor", 2, 0.5); if (!has(sd)) all = false; }
    sides[sd] = all;
  }
  bad(sides.soviet && sides.allied && sides.yuri, `C&C Soviet, Allies or Yuri held: the same side every visit (${JSON.stringify(sides)})`);
  C.lookCity = "";
  for (const sh of ["carrier", "dread"]) {
    C.lookSea = "cnc:" + sh; let all = true;
    for (let i = 0; i < 4; i++) { C.scene = "grid"; run2d(W, "vapor", 2, 0.5); C.scene = "sea"; run2d(W, "vapor", 2, 0.5); if (!has(sh === "dread" ? "dreadnought" : "carrier")) all = false; }
    bad(all, `Pastel Sea's ${sh} held: every visit`);
  }
  C.lookSea = "";
  for (const col of ["green", "red"]) {
    C.lookDrive = "dbz:" + col; let all = true;
    for (let i = 0; i < 4; i++) { C.scene = "grid"; run2d(W, "vapor", 6, 0.5); C.scene = "drive"; run2d(W, "vapor", 2, 0.5); if (V().scene !== "drive" || V().shenKind !== col) all = false; }
    bad(all, `Sunset Drive's ${col} Shenron held: every visit (${V().scene}, ${V().shenKind})`);
  }
  C.lookDrive = "";
  id = "zelda"; C.lookCity = "plain"; C.scene = "city"; run2d(W, "vapor", 3, 0.5);
  bad(!V().clockTown, "Plain held for Neon City: no Clock Town with Zelda's theme on");
  C.scene = "grid"; run2d(W, "vapor", 3, 0.5);
  bad(V().zelda === "1,0,0,0", `...Grid Mountains still Zelda's, by the theme (${V().zelda})`);
  C.lookCity = ""; C.scene = "city"; run2d(W, "vapor", 3, 0.5);
  bad(V().clockTown, "By The Theme again: Clock Town with Zelda's theme");
  id = "kiss"; C.lookGrid = "doom"; C.scene = "grid"; run2d(W, "vapor", 4, 0.5);
  bad(V().demons > 0, `Doom held for Grid Mountains: its demons there (${V().demons})`);
  C.lookGrid = "";
}

// ---- 3c12. Command & Conquer's on Vaporwave (2026-11-28, the user's go-ahead; sprites from the user's model downloads):
// the Obelisk on Grid Mountains' peak firing now and then, Tiberium on the floor, the ion cannon; the Mammoth tank for the
// car and the Kirov on Sunset Drive; the hammer and sickle for Neon City's sun (the user's picture) and Tesla coils on its rooftops; an Allied
// aircraft carrier on Pastel Sea (the user's). No theme Tiberium overlay over them (the user's). Only with the theme and its Shapes; Reduce Motion: no beams, strikes or arcs
{
  const W = world(false, true), C = W.VizCfg.c.vapor, V = () => W.VizVapor.stats();
  let id = "cnc", shapes = true;
  W.VizTheme = { id: () => id, uses: (k) => (k === "shapes" ? shapes : true) };
  const has = (w) => V().cnc.split(" ").indexOf(w) >= 0;
  const want = { grid: ["obelisk", "tib"], drive: ["tank", "kirov"], city: ["plants"], sea: [] };
  for (const sc of Object.keys(want)) { C.scene = sc; run2d(W, "vapor", 4, 0.5); bad(V().scene === sc && want[sc].every(has), `Command & Conquer, ${sc}: ${want[sc]} (${V().cnc})`); }
  C.scene = "city"; run2d(W, "vapor", 2, 0.5); W.VizVapor._side(0); run2d(W, "vapor", 0.5, 0.5); const sov = ["soviet", "hammer", "tesla"].every(has) && !has("allied") && !has("eagle");
  W.VizVapor._side(1); run2d(W, "vapor", 0.5, 0.5); const ally = ["allied", "eagle", "prism"].every(has) && !has("soviet") && !has("hammer"); W.VizVapor._side(2); run2d(W, "vapor", 0.5, 0.5); const yuri = ["yuri", "yurilogo", "psychic"].every(has) && !has("soviet") && !has("allied") && !has("hammer") && !has("eagle"); W.VizVapor._side(0); run2d(W, "vapor", 0.2, 0.5);
  bad(sov && ally && yuri, `Neon City: the Soviets' base with the hammer and sickle and Tesla coils, the Allies' with the eagle and Prism Towers, or Yuri's with his emblem and Psychic Towers (the user's) (${sov}, ${ally}, ${yuri})`);
  { const beams = [[0, "arc"], [1, "prismbeam"], [2, "arc"]].map(([s, w]) => { W.VizVapor._side(s); let n = 0; for (let i = 0; i < 30; i++) { run2d(W, "vapor", 1 / 60, 0.8, { beats: true }); if (has(w)) n++; } return n; }); W.VizVapor._side(0); bad(beams.every(n => n > 0), `Neon City: Tesla arcs, Prism beams and Yuri's psychic arcs fire on the beat (${beams})`); }
  { const sides = new Set(); for (let i = 0; i < 24; i++) { C.scene = "grid"; run2d(W, "vapor", 2, 0.5); C.scene = "city"; run2d(W, "vapor", 2, 0.5); sides.add(has("allied") ? "a" : has("soviet") ? "s" : has("yuri") ? "y" : "?"); } bad(sides.has("a") && sides.has("s") && sides.has("y") && !sides.has("?"), `Neon City: Soviets, Allies or Yuri, a fresh pick each visit (${[...sides]})`); }
  C.scene = "city"; run2d(W, "vapor", 2, 0.5); { let yard = 0; for (let i = 0; i < 240; i++) { run2d(W, "vapor", 0.5, 0.5); if (has("yard")) yard++; } bad(yard > 0, `Neon City: the naval shipyard out on the water as the quay goes by (${yard} of 240)`); }
  C.scene = "sea"; run2d(W, "vapor", 3, 0.5); bad(has("carrier") !== has("dreadnought"), `Pastel Sea: the carrier or the dreadnought, one of them (${V().cnc})`);
  W.VizVapor._ship(1); run2d(W, "vapor", 0.2, 0.5); const dr = has("dreadnought") && !has("carrier"); W.VizVapor._ship(0); run2d(W, "vapor", 0.2, 0.5);
  bad(dr && has("carrier") && !has("dreadnought"), "the dreadnought and the carrier take turns (the user's)");
  const picks = new Set(); for (let i = 0; i < 12; i++) { C.scene = "grid"; run2d(W, "vapor", 2, 0.5); C.scene = "sea"; run2d(W, "vapor", 2, 0.5); picks.add(has("dreadnought") ? "d" : "c"); }
  bad(picks.size === 2, `a fresh pick each time Pastel Sea comes up (${[...picks]})`);
  C.scene = "grid"; run2d(W, "vapor", 2, 0.5); let beam = 0, ion = 0;
  for (let i = 0; i < 500; i++) { run2d(W, "vapor", 0.1, 0.5); if (has("beam")) beam++; if (has("ion")) ion++; }
  bad(beam > 0 && beam < 100 && ion > 0 && ion < 60, `the Obelisk fires now and then, the ion cannon too (${beam}, ${ion} of 500 over 50 s)`);
  {
    const R = world(true, true), RC = R.VizCfg.c.vapor; R.VizTheme = W.VizTheme; RC.scene = "grid"; run2d(R, "vapor", 2, 0.5);
    let n = 0; for (let i = 0; i < 300; i++) { run2d(R, "vapor", 0.2, 0.5); const s = R.VizVapor.stats().cnc; if (/beam|ion|arc/.test(s)) n++; }
    bad(n === 0 && /obelisk/.test(R.VizVapor.stats().cnc), `Reduce Motion: the Obelisk there, no beams or strikes (${n})`);
  }
  const th = read("viztheme.js"); run2d(W, "vapor", 0.2, 0.5);
  bad(W.VizVapor.cncShown() && th.indexOf("if (cncHere() ||") > th.indexOf('case "cnc": {') && th.indexOf("if (cncHere() ||") - th.indexOf('case "cnc": {') < 300, "the theme's Tiberium overlay left off while Vaporwave shows Command & Conquer (the user's)");
  shapes = false; run2d(W, "vapor", 2, 0.5); bad(V().cnc === "", `Command & Conquer with its Shapes off: none (${V().cnc})`);
  shapes = true; id = "zelda"; run2d(W, "vapor", 2, 0.5); bad(V().cnc === "", `another theme: none (${V().cnc})`);
  for (const f of ["cnc-obelisk.png", "cnc-mammoth.png", "cnc-kirov.png", "cnc-hammer.png", "cnc-carrier.png", "cnc-dreadnought.png", "cnc-soviet-plants.png", "cnc-allied-plants.png", "cnc-allied-logo.png", "cnc-yuri-plants.png", "cnc-yuri-logo.png"]) bad(fs.existsSync(path.join(STATIC, f)) && read("sw.js").indexOf('"/' + f + '"') > 0, `${f} there and kept offline`);
}

// ---- 3d. Psalms: five scenes; each one's light from its own parts of the music; the soft swell on the beats (never a
// flash, none with Reduce Motion); the verses; taking turns and the next-shape button; few draws a frame; only the
// showing scene's pictures kept, and never too big; nothing but its own drawing (no pictures from anywhere)
{
  const W = world(false), V = () => W.VizPsalm.stats(), C = W.VizCfg.c.psalm;
  bad(W.VIZ_PSALM_SCENES.map((x) => x[0]).join() === "shepherd,rose,star,song,bow,tomb", "Psalms' six scenes: The Good Shepherd, Rose Window, The Star, A New Song, The Covenant, He Is Risen");
  bad(W.VIZ_DEFAULTS.psalm.scene === "turns" && W.VIZ_DEFAULTS.psalm.verses === true && W.VIZ_DEFAULTS.psalm.glow === 1 && W.VIZ_DEFAULTS.psalm.speed === 1, "Psalms to start: taking turns, verses on");
  // the swell on a beat: from nothing, eased, gone
  let peak = 0, step = 0, prev = 0;
  for (let a = 0; a <= 3000; a += 1000 / 60) { const v = W.vizPsalmGlow(a); peak = Math.max(peak, v); step = Math.max(step, Math.abs(v - prev)); prev = v; }
  bad(W.vizPsalmGlow(0) === 0 && W.vizPsalmGlow(2600) === 0 && W.vizPsalmGlow(-5) === 0 && peak <= 1.0001 && peak > 0.9, "the swell starts from nothing and is gone after 2.5 s");
  bad(step <= 0.2, `the swell's own curve changes by at most 0.2 a frame (${step.toFixed(3)})`);
  notes.psalmGlowStep = +step.toFixed(3);
  // each scene: louder music, more light
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const measure = { shepherd: (d) => d.halo + d.rays, rose: (d) => sum(d.lit) + sum(d.beams), star: (d) => d.light, song: (d) => d.gold + sum(d.notes) / 50, bow: (d) => sum(d.bow), tomb: (d) => d.tomb };
  const react = {};
  for (const sc of ["shepherd", "rose", "star", "song", "bow", "tomb"]) {
    C.scene = sc;
    run2d(W, "psalm", 9, 0.05); const q = measure[sc](V().draw);
    run2d(W, "psalm", 3, 0.9); const l = measure[sc](V().draw);
    react[sc] = [+q.toFixed(2), +l.toFixed(2)];
    bad(V().scene === sc, `the ${sc} scene shows when picked (${V().scene})`);
    bad(l > q * 1.25, `${sc}: louder music, more light (${q.toFixed(2)} quiet, ${l.toFixed(2)} loud)`);
  }
  notes.psalmQuietLoud = react;
  // A New Song: the chant notes go up with the music; the rainbow's colours each their own part
  C.scene = "song"; run2d(W, "psalm", 3, 0.05); const nq = sum(V().draw.notes); run2d(W, "psalm", 3, 0.9); const nl = sum(V().draw.notes);
  bad(nl > nq + 10, `A New Song: the chant notes rise with the music (${nq} quiet, ${nl} loud)`);
  bad(V().draw.notes.every((n) => n >= 0 && n <= 7 && n === Math.round(n)), "the chant notes sit on the staff's lines and spaces");
  // the swell: with beats, some; Glow On The Beat at 0, none
  C.scene = "rose"; let gl = 0;
  for (let i = 0; i < 8; i++) { run2d(W, "psalm", 0.5, 0.6, { beats: true }); gl = Math.max(gl, V().glow); }
  bad(gl > 0.3, `the light swells on the beats (${gl.toFixed(2)})`);
  C.glow = 0; gl = 0;
  for (let i = 0; i < 8; i++) { run2d(W, "psalm", 0.5, 0.6, { beats: true }); gl = Math.max(gl, V().glow); }
  bad(gl === 0, "Glow On The Beat at 0: no swell");
  C.glow = 1;
  // louder, things move a little quicker
  run2d(W, "psalm", 2, 0.05); let m0 = V().mt; run2d(W, "psalm", 5, 0.05); const mq = V().mt - m0;
  run2d(W, "psalm", 2, 0.9); m0 = V().mt; run2d(W, "psalm", 5, 0.9); const ml = V().mt - m0;
  bad(ml > mq * 1.4, `louder, the dove and the rest go quicker (${mq.toFixed(1)} quiet, ${ml.toFixed(1)} loud)`);
  // Reduce Motion: no swell, half as quick, no sheen
  const R = world(true), RC = R.VizCfg.c.psalm;
  RC.scene = "song"; let rg = 0, sheen = false;
  for (let i = 0; i < 10; i++) { run2d(R, "psalm", 0.5, 0.8, { beats: true }); rg = Math.max(rg, R.VizPsalm.stats().glow); sheen = sheen || R.VizPsalm.stats().draw.sheen; }
  run2d(R, "psalm", 2, 0.9); m0 = R.VizPsalm.stats().mt; run2d(R, "psalm", 5, 0.9); const rm = R.VizPsalm.stats().mt - m0;
  bad(rg === 0 && !sheen, "with Reduce Motion: no swell on the beats, no sheen on the gold");
  bad(Math.abs(rm - ml / 2) < ml * 0.1, `with Reduce Motion: half as quick (${rm.toFixed(1)} against ${ml.toFixed(1)})`);
  // the sheen on the gold: on a beat, not more than one every 2.6 s
  {
    const S2 = world(false); S2.VizCfg.c.psalm.scene = "song"; run2d(S2, "psalm", 2, 0.5);
    let on = 0, starts = 0, was = false;
    for (let i = 0; i < 600; i++) { run2d(S2, "psalm", 1 / 60, 0.7, { beats: true }); const s = S2.VizPsalm.stats().draw.sheen; if (s) on++; if (s && !was) starts++; was = s; }
    bad(starts >= 2 && starts <= 5, `the sheen goes over the gold on the beats, at most one every 2.6 s (${starts} in 10 s)`);
  }
  // the verses: in a little after the scene comes, gone after about 14 s; none on A New Song (its page is one); none when off
  {
    const T = world(false), TC = T.VizCfg.c.psalm, cap = () => T.VizPsalm.stats().cap;
    TC.scene = "star"; run2d(T, "psalm", 1, 0.5); TC.scene = "rose"; run2d(T, "psalm", 1, 0.5);
    run2d(T, "psalm", 5, 0.5); const mid = cap(); run2d(T, "psalm", 10, 0.5); const after = cap();
    bad(mid === 1 && after === 0, `a scene's verse shows for a while as it comes in (${mid} at 5 s, ${after} at 15 s)`);
    TC.scene = "song"; run2d(T, "psalm", 6, 0.5);
    bad(cap() === 0, "no verse over A New Song's page");
    TC.verses = false; TC.scene = "tomb"; run2d(T, "psalm", 6, 0.5);
    bad(cap() === 0, "Verses off: none");
    for (const k of ["shepherd", "rose", "star", "bow", "tomb"]) bad(T.VIZ_PSALM_VERSES[k] && /^[A-Z][^"]+[.]$/.test(T.VIZ_PSALM_VERSES[k][0]) && /^[A-Z][a-z]+ \d+:\d+$/.test(T.VIZ_PSALM_VERSES[k][1]), `${k}'s verse and where it's from`);
    bad(/^SING unto the LORD a new song/.test(T.VIZ_PSALM_PAGE), "A New Song's page: Psalm 96");
  }
  // few draws a frame (the Vaporwave lesson: phones and TVs), every scene
  {
    const g = ctx2d("main"), cv = { width: 720, height: 405 }, ops = {};
    for (const sc of ["shepherd", "rose", "star", "song", "bow", "tomb"]) {
      C.scene = sc; C.verses = true; run2d(W, "psalm", 4, 0.6, { beats: true });
      const o0 = W.ops || 0; let mainCalls = 0;
      for (let i = 0; i < 120; i++) {
        W.clock.t += 1000 / 60; const lv = music(0.6, W.clock.t); let energy = 0; for (const x of lv) energy += x; energy /= 64;
        const c0 = Object.values(g.rec.calls).reduce((a, b) => a + b, 0);
        W.VizClassic.draw("psalm", g, cv, { W: 720, H: 405, dpr: 1, lv, pk: lv, beat: i % 24 === 0 ? 1 : 0, energy, t: W.clock.t / 1000, dt: 1 / 60, n: 64, step: 1 });
        mainCalls += Object.values(g.rec.calls).reduce((a, b) => a + b, 0) - c0;
      }
      ops[sc] = Math.round(((W.ops || 0) - o0 + mainCalls) / 120);
    }
    notes.psalmDrawsPerFrame = ops;
    bad(Object.keys(ops).every((k) => ops[k] < 120), `Psalms goes easy: few draws a frame (${JSON.stringify(ops)})`);
    const b0 = V().builds; run2d(W, "psalm", 10, 0.6, { beats: true });
    bad(V().builds === b0 && V().built === "tomb", "a scene's pictures are made once when it comes in, not every frame; only the showing scene's kept");
  }
  // the pictures' size: never more than 1600 pixels across (960 on a TV)
  {
    const P = world(false); P.VizCfg.c.psalm.scene = "turns";
    for (const sc of ["shepherd", "rose", "star", "song", "bow", "tomb"]) { P.VizCfg.c.psalm.scene = sc; run2d(P, "psalm", 1.5, 0.5, { w: 1080, h: 2400 }); }
    const st = P.VizPsalm.stats();
    bad(Math.abs(st.sc * 2400 - 1600) < 1 && st.maxPx <= 1600 * 720 * 1.01, `on a tall phone: kept at ${(st.sc * 100).toFixed(0)}%, the biggest picture ${st.maxPx} pixels`);
    const T = world(false);
    for (const sc of ["shepherd", "rose", "star", "song", "bow", "tomb"]) { T.VizCfg.c.psalm.scene = sc; run2d(T, "psalm", 1.5, 0.5, { w: 1920, h: 1080, lite: true }); }
    bad(T.VizPsalm.stats().maxPx <= 960 * 540 * 1.01, `on a TV: the biggest picture ${T.VizPsalm.stats().maxPx} pixels (at most 960 x 540)`);
  }
  // seeded: a new size and back, the same stars
  {
    const P = world(false); P.VizCfg.c.psalm.scene = "star";
    run2d(P, "psalm", 1.5, 0.5, { w: 720, h: 405 }); const a = P.VizPsalm.stats().layout;
    run2d(P, "psalm", 0.5, 0.5, { w: 405, h: 720 }); run2d(P, "psalm", 0.5, 0.5, { w: 720, h: 405 });
    bad(a > 0 && P.VizPsalm.stats().layout === a, "a new size and back: the same scene, never new stars");
  }
  // Take Turns: on to the next every 3 minutes; the next-shape button; picking a scene wins
  {
    const T = world(false), seen = new Set(), g = ctx2d("main"), cv = { width: 640, height: 360 };
    T.VizCfg.c.psalm.scene = "turns";
    for (let i = 0; i < (T.VIZ_PSALM_TURN * 6 + 10) * 10; i++) {
      T.clock.t += 100; const lv = music(0.4, T.clock.t);
      T.VizClassic.draw("psalm", g, cv, { lite: false, W: 640, H: 360, dpr: 1, lv, pk: lv, beat: 0, energy: 0.3, t: T.clock.t / 1000, dt: 0.1, n: 64, step: 1 });
      seen.add(T.VizPsalm.stats().scene);
    }
    bad(seen.size === 6, `Take Turns: all six, one every ${T.VIZ_PSALM_TURN / 60} minutes (${[...seen].join(", ")})`);
    // Scene Duration (psalm.turnFor, 2026-12-03): 30 seconds, all six in three minutes
    const Q = world(false), s2 = new Set(); Q.VizCfg.c.psalm.scene = "turns"; Q.VizCfg.c.psalm.turnFor = 30;
    for (let i = 0; i < (30 * 6 + 10) * 10; i++) { Q.clock.t += 100; const lv = music(0.4, Q.clock.t); Q.VizClassic.draw("psalm", g, cv, { lite: false, W: 640, H: 360, dpr: 1, lv, pk: lv, beat: 0, energy: 0.3, t: Q.clock.t / 1000, dt: 0.1, n: 64, step: 1 }); s2.add(Q.VizPsalm.stats().scene); }
    bad(s2.size === 6, `Scene Duration 30 seconds: all six in about three minutes (${[...s2].join(", ")})`);
    // Shuffle (2026-12-03, the user's): vizTurnNext, a random order, each once a round, never twice running, the same
    // answer asked again; one stepped past keeps its turn; on to start, in Settings for all three, and used by all three
    {
      const st = {}, L = [0, 1, 2, 3, 4, 5]; let cur = 0, same = true; const seq = [0];
      for (let i = 0; i < 300; i++) { const a = Q.vizTurnNext(st, L, cur); if (Q.vizTurnNext(st, L, cur) !== a) same = false; cur = a; seq.push(cur); }
      let rounds = true, twice = false, inOrder = 0;
      for (let i = 1; i + 5 <= seq.length; i += 5) if (new Set(seq.slice(i, i + 5)).size !== 5) rounds = false;
      for (let i = 1; i < seq.length; i++) { if (seq[i] === seq[i - 1]) twice = true; if (seq[i] === (seq[i - 1] + 1) % 6) inOrder++; }
      bad(same && rounds && !twice && inOrder < 200, `Shuffle: each once a round, never twice running, not the list in order (${seq.slice(0, 16).join(" ")}...; ${inOrder} of 300 in order)`);
      const s3 = {}, n = Q.vizTurnNext(s3, L, 0), other = L.find((x) => x !== 0 && x !== n);
      bad(Q.vizTurnNext(s3, L, other) === n, "Shuffle: the next one, stepped past with the arrows, still has its turn");
      const set = read("vizset.js");
      bad(["storm", "vapor", "psalm"].every((v) => Q.VIZ_DEFAULTS[v].shuffle === true && set.indexOf(`sw("${v}.shuffle")`) >= 0)
        && ["vizscene.js", "vizvapor.js", "vizpsalm.js"].every((f) => /vizShuffleOn\(C\) \? vizTurnNext\(/.test(read(f))), "Shuffle: on to start, in Settings, and used by Thunderstorm, Vaporwave and Psalms");
    }
    const N = world(false);
    N.VizCfg.c.psalm.scene = "rose"; run2d(N, "psalm", 1, 0.5);
    N.VizPsalm.next(); run2d(N, "psalm", 2, 0.5);
    bad(N.VizPsalm.stats().scene === "star", `next shape: Rose Window on to The Star (${N.VizPsalm.stats().scene})`);
    N.VizPsalm.prev(); N.VizPsalm.prev(); run2d(N, "psalm", 2, 0.5);
    bad(N.VizPsalm.stats().scene === "shepherd", `back twice: back to The Good Shepherd (${N.VizPsalm.stats().scene})`);
    N.VizCfg.c.psalm.scene = "bow"; run2d(N, "psalm", 2, 0.5);
    bad(N.VizPsalm.stats().scene === "bow", "picking a scene in the settings wins over the button");
    // the change: a dip to dark and back, never a jump
    N.VizPsalm.next(); let maxStep = 0, pd = N.VizPsalm.stats().dark;
    for (let i = 0; i < 150; i++) { run2d(N, "psalm", 1 / 60, 0.5); const d = N.VizPsalm.stats().dark; maxStep = Math.max(maxStep, Math.abs(d - pd)); pd = d; }
    bad(maxStep < 0.06, `a scene change dips to dark and back gently (${maxStep.toFixed(3)} a frame at most)`);
  }
  // all its own drawing: no pictures, fonts or anything fetched
  const code = read("vizpsalm.js");
  bad(!/new Image|\.src\s*=|https?:|url\(|fetch\(|XMLHttpRequest/.test(code), "Psalms draws everything itself: no pictures or anything fetched");
}

// ---- 3e. Thunderstorm lets its pictures go (2026-12-03, the iPhone reloading itself): going round 20 pictures keeps
// only the one showing (and its moving part) plus the one coming, and none once another visualiser's shown
{
  const W = world(false, true);
  const live = new Set();
  W.Image = function () {
    const im = { naturalWidth: 1448, naturalHeight: 1086, width: 1448, height: 1086, onload: null };
    Object.defineProperty(im, "src", { set(v) { im._src = v; live.add(im); if (im.onload) im.onload(); }, get() { return im._src; } });
    im.removeAttribute = (a) => { if (a === "src") { im._src = ""; live.delete(im); } };
    return im;
  };
  const C = W.VizCfg.c.storm; C.pic = "night";
  let most = 0;
  run2d(W, "storm", 2.5, 0.5);
  for (let i = 0; i < 20; i++) { W.VizScene.storm.next(); run2d(W, "storm", 2.5, 0.5); most = Math.max(most, live.size); }
  bad(most <= 4, `Thunderstorm keeps at most the picture showing, the one coming and their moving parts (most at once: ${most})`);
  bad(W.VizScene.stormPic().shown, "the picture showing is still drawn after the others are let go");
  run2d(W, "stars", 0.5, 0.5);
  bad(live.size === 0, `none kept once another visualiser's shown (${live.size} left)`);
  run2d(W, "storm", 2.5, 0.5);
  bad(W.VizScene.stormPic().shown && live.size >= 1, "back to Thunderstorm: its picture loads again");
}

// ---- 3f. the audit of 4 Dec 2026
// A ticked pair with one of them hidden is the other alone, not every picture (item 25)
{
  const W = world(false, true), C = W.VizCfg.c.storm;
  const P = (pool, ok) => W.vizPool({ pool }, ok);
  bad(P(["a"]) === null && P([]) === null && P(["a", "a"]) === null, "vizPool: none or one ticked is no list (its own setting holds it)");
  bad(JSON.stringify(P(["a", "b", "a"])) === '["a","b"]', "vizPool: two ticked take turns");
  bad(JSON.stringify(P(["a", "b"], (x) => x !== "b")) === '["a"]', "vizPool: two ticked, one hidden now: the other alone (it was null: everything took turns)");
  bad(P(["a", "b"], () => false) === null, "vizPool: two ticked, neither can show: no list");
  W.VizCfg.c.christian = false; C.pic = "turns"; C.pool = ["cross", "goldcoast"]; C.turnFor = 10; C.lightning = false;
  const seen = new Set();
  for (let i = 0; i < 45; i++) { run2d(W, "storm", 1, 0.5); const p = W.VizScene.stormPic(); if (p && p.key) seen.add(p.key); }
  bad(seen.size === 1 && seen.has("goldcoast"), `The Cross and one other ticked, Christian Visualisers And Themes off: just the other shows (saw ${Array.from(seen).join(", ")})`);
  W.VizCfg.c.christian = true; seen.clear();
  for (let i = 0; i < 45; i++) { run2d(W, "storm", 1, 0.5); const p = W.VizScene.stormPic(); if (p && p.key) seen.add(p.key); }
  bad(seen.size === 2 && seen.has("cross") && seen.has("goldcoast"), `...and on again: the two take turns (saw ${Array.from(seen).join(", ")})`);
}
// A Thunderstorm picture that didn't load is tried again in a while (item 26), and its pictures are let go when it's
// left for one vizscene.js doesn't draw, or the visualiser's put away (item 27: VizScene.away, asked by viz.js and tvviz.js)
{
  const W = world(false, true), C = W.VizCfg.c.storm, timers = [], live = new Set();
  let failing = true, asked = 0;
  W.setTimeout = (f, ms) => { timers.push({ f, ms }); return timers.length; };
  W.Image = function () {
    const im = { naturalWidth: 1448, naturalHeight: 1086, width: 1448, height: 1086, onload: null, onerror: null };
    Object.defineProperty(im, "src", { set(v) { im._src = v; asked++; if (failing) { if (im.onerror) im.onerror(); } else { live.add(im); if (im.onload) im.onload(); } }, get() { return im._src; } });
    im.removeAttribute = (a) => { if (a === "src") { im._src = ""; live.delete(im); } };
    return im;
  };
  C.pic = "goldcoast"; C.lightning = false;
  run2d(W, "storm", 1, 0.5);
  const first = asked;
  run2d(W, "storm", 3, 0.5);
  bad(first >= 1 && asked === first && !W.VizScene.stormPic().shown, `a picture that didn't load: the drawn sky, and not asked for every frame (${first} then ${asked})`);
  bad(timers.length >= 1 && timers.every((t) => t.ms >= 10000), `...but tried again in a while (${timers.length} timers)`);
  failing = false;
  for (const t of timers.splice(0)) t.f();
  run2d(W, "storm", 1, 0.5);
  bad(asked > first && W.VizScene.stormPic().shown, "...and shown once it loads (it was never asked for again while it was the one held)");
  // let go
  bad(typeof W.VizScene.away === "function", "VizScene.away is there for viz.js and tvviz.js");
  bad(live.size >= 1, "Thunderstorm's picture is held while it shows");
  if (!W.VizScene.away) W.VizScene.away = () => {};      // (so the rest still runs, and says what's missing)
  W.VizScene.away();
  bad(live.size === 0, `left for Bars, Flow, Waves, Pipes, the cover or Now Playing closed: its pictures let go (${live.size} left)`);
  W.VizScene.away();                                   // (asked every frame by viz.js while another's up: nothing more to do)
  run2d(W, "storm", 1, 0.5);
  bad(W.VizScene.stormPic().shown && live.size >= 1, "back to Thunderstorm: its picture loads again");
  run2d(W, "stars", 0.5, 0.5); W.VizScene.away(); const g0 = run2d(W, "stars", 0.2, 0.5).rec.calls.clearRect || 0;
  bad(g0 === 0, "away() while another of vizscene.js's own shows leaves it be (no fresh start each frame)");
  for (const [f, re] of [["viz.js", /VizScene\.styles\.indexOf\(style\) < 0\) VizScene\.away\(\);/], ["tvviz.js", /VizScene\.styles\.indexOf\(style\) < 0\) VizScene\.away\(\);/],
    ["viz.js", /if \(!raf\) \{ glLetGo\(null\); if \(typeof VizScene !== "undefined" && VizScene\.away\) VizScene\.away\(\); \}/], ["tvviz.js", /if \(!isOpen && typeof VizScene !== "undefined" && VizScene\.away\) VizScene\.away\(\);/]])
    bad(re.test(read(f)), `${f} asks VizScene.away (${String(re).slice(1, 50)}...)`);
}
// Saved Lists and picture framings with two devices open (item 9), and a refused save said (item 3). Two devices, each
// the real vizset.js, over one stand-in StormAmp.
const waits = [];
waits.push((async () => {
  const server = { viz: null, refuse: false, down: false, posts: 0 };
  const copy = (o) => JSON.parse(JSON.stringify(o));
  const device = (app) => {
    const W = world(false), d = { W, timers: new Map(), n: 0, toasts: [] };
    W.setTimeout = (f) => { d.timers.set(++d.n, f); return d.n; };
    W.clearTimeout = (id) => { d.timers.delete(id); };
    W.toast = (m) => { d.toasts.push(m); };
    W.api = (path, body) => {
      if (path !== "/api/prefs") return Promise.reject(new Error("not asked for here: " + path));
      if (server.down) return Promise.reject(new TypeError("no answer"));
      if (body === undefined) return Promise.resolve(copy({ pins: [], viz: server.viz }));
      server.posts++;
      if (server.refuse) return Promise.reject(Object.assign(new Error("The visualiser settings aren't right"), { status: 400 }));
      server.viz = copy(body.viz);
      return Promise.resolve({ ok: true });
    };
    if (app) W.savePref = (o) => W.api("/api/prefs", o).catch((e) => { if (e.status) throw e; return null; });   // (as app.js: no answer, kept for later)
    // vizset.js again, now those are there (world() ran it before them; VizCfg asks for them when it saves, by name)
    d.cfg = W.VizCfg;
    d.settle = async () => { for (let k = 0; k < 8; k++) { const t = Array.from(d.timers.values()); d.timers.clear(); for (const f of t) f(); await new Promise((r) => setImmediate(r)); } };
    return d;
  };
  const pc = device(true), phone = device(true);
  // the phone saves a list; the PC, open since before, changes a setting
  phone.cfg.c.flow.pool = [1, 2]; phone.cfg.c.flow.saved.Chill = [1, 2]; phone.cfg.save(); await phone.settle();
  bad(server.viz && server.viz.flow.saved.Chill && server.viz.flow.saved.Chill.join() === "1,2", "a list saved on the phone reaches StormAmp");
  pc.cfg.c.every = 30; pc.cfg.save(); await pc.settle();
  bad(server.viz.every === 30 && !!server.viz.flow.saved.Chill, "the PC, open since before, changes a setting: the phone's saved list is still on StormAmp (its whole older copy wiped it)");
  bad(!!pc.cfg.c.flow.saved.Chill, "...and the PC has the list now too");
  phone.cfg.take(copy(server.viz));
  bad(!!phone.cfg.c.flow.saved.Chill && phone.cfg.c.every === 30, "...and the phone keeps it at its next settings read");
  // (audit 11 Dec) Flow's and Waves' Saved Lists' looks go by key too: the PC used to send its whole older looks, so the
  // phone's look lost all but its name
  const FL = [20, 14, "infernal", "alternate"], WL = [7, 0.07, "theme", 13, "dots", "fire"];
  phone.cfg.c.flow.saved.Party = []; phone.cfg.c.flow.looks.Party = FL.slice(); phone.cfg.c.waves.saved.Sea = []; phone.cfg.c.waves.looks.Sea = WL.slice(); phone.cfg.save(); await phone.settle();
  bad(!!server.viz.flow.looks.Party && !!server.viz.waves.looks.Sea, "looks saved on the phone (Flow's and Waves') reach StormAmp");
  pc.cfg.c.beat = 1.3; pc.cfg.save(); await pc.settle();
  bad(String(server.viz.flow.looks.Party) === String(FL) && String(server.viz.waves.looks.Sea) === String(WL) && !!server.viz.flow.saved.Party,
    "the PC, open since before, changes a setting: the phone's looks are still on StormAmp, not only their names");
  bad(String(pc.cfg.c.flow.looks.Party) === String(FL) && String(pc.cfg.c.waves.looks.Sea) === String(WL), "...and the PC has the looks now too");
  delete phone.cfg.c.flow.saved.Party; delete phone.cfg.c.flow.looks.Party; phone.cfg.save(); await phone.settle();
  pc.cfg.c.beat = 1.4; pc.cfg.save(); await pc.settle();
  bad(!server.viz.flow.looks.Party && !pc.cfg.c.flow.looks.Party && !!server.viz.waves.looks.Sea, "a look deleted on the phone: gone, the PC's next change doesn't bring it back, the other look kept");
  pc.cfg.take(Object.assign(copy(server.viz), { flow: Object.assign(copy(server.viz.flow), { looks: { Ghost: [1, 2, "any", "alternate"] } }) }));
  bad(!pc.cfg.c.flow.looks.Ghost, "a look with no Saved List of its name isn't kept");
  pc.cfg.reset(); await pc.settle();
  bad(String(pc.cfg.c.waves.looks.Sea) === String(WL) && !!pc.cfg.c.waves.saved.Sea && String(server.viz.waves.looks.Sea) === String(WL) && pc.cfg.c.beat === 1,
    "Back to the Defaults: Saved Lists and their looks kept (here and on StormAmp), the rest back");
  pc.cfg.c.beat = 1.4; pc.cfg.save(); await pc.settle();
  // framings from both
  pc.cfg.c.storm.frame["kiss|wide"] = [0.1, 0, 1.2]; pc.cfg.save(); await pc.settle();
  phone.cfg.c.storm.frame["bliss|tall"] = [0, 0.2, 1.5]; phone.cfg.save(); await phone.settle();
  bad(!!server.viz.storm.frame["kiss|wide"] && !!server.viz.storm.frame["bliss|tall"], "a framing made on each device: both kept");
  pc.cfg.c.beat = 1.5; pc.cfg.save(); await pc.settle();
  bad(Object.keys(server.viz.storm.frame).length === 2 && Object.keys(pc.cfg.c.storm.frame).length === 2, "...and still after the PC's next change");
  // one changed on both: the last to save wins, the rest untouched
  pc.cfg.c.storm.frame["kiss|wide"] = [0.3, 0, 1]; pc.cfg.save(); await pc.settle();
  bad(server.viz.storm.frame["kiss|wide"][0] === 0.3 && !!server.viz.storm.frame["bliss|tall"], "a framing changed: the change kept, the other one too");
  // deleted on the phone: the PC's older copy doesn't bring it back
  delete phone.cfg.c.flow.saved.Chill; phone.cfg.save(); await phone.settle();
  bad(!server.viz.flow.saved.Chill, "a list deleted on the phone is gone from StormAmp");
  pc.cfg.c.every = 0; pc.cfg.save(); await pc.settle();
  bad(!server.viz.flow.saved.Chill && !pc.cfg.c.flow.saved.Chill, "...and the PC's next change doesn't bring it back");
  // Reset All on one: its framings go, there and on StormAmp
  pc.cfg.c.storm.frame = {}; pc.cfg.save(); await pc.settle();
  bad(Object.keys(server.viz.storm.frame).length === 0, "Reset All's framings cleared: cleared on StormAmp (not put back from its copy)");
  // a save StormAmp turns down is said, and what was made here isn't lost to the next settings read
  server.refuse = true;
  pc.cfg.c.flow.saved.Mine = [3, 4]; pc.cfg.save(); await pc.settle();
  bad(pc.toasts.length === 1 && /not saved/i.test(pc.toasts[0]) && /aren't right/.test(pc.toasts[0]), `a refused save is said (${JSON.stringify(pc.toasts)})`);
  pc.cfg.c.beat = 1.1; pc.cfg.save(); await pc.settle();
  bad(pc.toasts.length === 1, "...once, not for every change a slider sends");
  pc.cfg.take(copy(server.viz));
  bad(!!pc.cfg.c.flow.saved.Mine, "...and the list made here outlives the next settings read");
  server.refuse = false;
  pc.cfg.c.beat = 1.2; pc.cfg.save(); await pc.settle();
  bad(!!server.viz.flow.saved.Mine, "...and goes up with the next save that's taken");
  // no answer at all: nothing said (app.js keeps it for later), and sent as it is
  const quiet = device(true); server.down = true;
  quiet.cfg.c.beat = 2; quiet.cfg.save(); await quiet.settle();
  bad(quiet.toasts.length === 0, `no answer (offline): not said as a refusal (${JSON.stringify(quiet.toasts)})`);
  server.down = false;
  // a TV (no savePref: api itself): a refusal said there too
  const tv = device(false); server.refuse = true;
  tv.cfg.c.beat = 0.9; tv.cfg.save(); await tv.settle();
  bad(tv.toasts.length === 1, `a TV's refused save is said (${JSON.stringify(tv.toasts)})`);
  server.refuse = false;
  notes.vizSaves = server.posts;
})().catch((e) => { problems.push("the two-device check threw: " + (e && e.stack || e)); }));
// The rest of the audit's, by their text (pages that need a browser or a TV to run)
{
  const has = (f, re, what) => bad(re.test(read(f)), `${f}: ${what}`);
  has("viz.js", /function showingNow\(\) \{\n\s*if \(!on \|\| !raf\) return \{\};/, "the menu's Showing asks only while it's drawing (no WebGL built at launch, item 12)");
  for (const f of ["tvviz.js", "tvmv.js"]) has(f, /var back0 = window\.ppeBack;\n\s*if \(back0\) window\.ppeBack = function \(\) \{ if \((isOpen|showing)\) \{ (close|backOut)\(\); return true; \} return back0\(\); \};/, "Android TV's Back puts it away first (item 14)");
  has("tv.js", /var sig = P\.queue\.length \+ ":" \+ P\.i \+ ":" \+ qk\(P\.queue\[0\]\) \+ ":" \+ qk\(P\.queue\[P\.queue\.length - 1\]\);/, "the queue's sent again when its first or last song changes (item 16)");
  has("tv.js", /var qk = function \(t\) \{ return t \? String\(t\.ratingKey \|\| t\.id \|\| ""\) : ""; \};/, "...by the song's key, as remote.js");
  has("tvmv.js", /var more = P\.i \+ 1 < P\.queue\.length \|\| P\.repeat === "all";\n\s*close\(false\);\n\s*carry = more;\n\s*P\.next\(true\);/, "the last song's video isn't carried into again with Repeat off (item 18)");
  has("tvviz.js", /if \(flow && own\(c\.flow\) !== flowWas\) flow\.next\(\);\n\s*if \(waves && own\(c\.waves\) !== wavesWas\) waves\.next\(\);/, "Flow and Waves start afresh only for a change of their own (item 28)");
  bad(!/\n\s*if \(flow\) flow\.next\(\);\n\s*if \(waves\) waves\.next\(\);/.test(read("tvviz.js")), "tvviz.js: not for every set");
  has("viz.js", /remTell\(go \? \{ set: VizCfg\.c, style: p\.v, open: true, quiet: true \} : \{ set: VizCfg\.c, quiet: true \}\)/, "the menu's changes are sent quiet: no toast on the TV for each (item 28)");
  has("tv.js", /P\.repeat = arg; saveMode\(\); renderModes\(\);\n\s*if \(tvFill\(\)\) saveQueue\(\);\n\s*renderNext\(\);/, "Repeat from the phone refills the queue, as the TV's own button (item 29)");
  has("tv.js", /P\.radioAt = null;[^\n]*\n\s*P\.shuf = null;[^\n]*\n\s*P\.load\(true, list\[i\] === keep/, "a queue loaded from the phone doesn't keep the last playlist's Shuffle Settings (item 29)");
  has("vizpick.js", /if \(!open \|\| dlgUp\(\)\) return;/, "the menu's keys are the dialog's while one's up over it (item 30)");
}

// ---- 7. wiring: the lists, the settings, the pages, the older TVs' JavaScript
{
  const W = world(false);
  const ids = W.VIZ_STYLES.map((s) => s[0]);
  for (const s of ["storm", "stars", "scope", "lava", "vapor", "psalm", "pipes"]) {
    bad(ids.indexOf(s) >= 0, `${s} is in VIZ_STYLES`);
    bad(W.VIZ_EDIT.some((e) => e[0] === s), `${s} has its own settings page`);
    bad(typeof W.VIZ_DEFAULTS[s] === "object", `${s} has its defaults`);
  }
  bad(W.VIZ_GL.join() === "flow,waves,pipes,gazer", "the WebGL ones: Flow, Waves, Pipes, Star Gazer");
  const set = read("vizset.js");
  for (const s of ["storm", "stars", "scope", "lava", "vapor", "psalm", "pipes"]) bad(set.indexOf('${panel("' + s + '"') >= 0, `${s}'s settings panel`);
  for (const [k, l] of W.VIZ_PSALM_SCENES) bad(set.indexOf('["' + k + '", "' + l + '"]') >= 0, `Psalms' Scene setting offers ${l}`);
  for (const lbl of ["Psalms", "The Good Shepherd", "Rose Window", "The Star", "A New Song", "The Covenant", "He Is Risen", "Glow On The Beat", "Verses"]) bad(set.indexOf('"' + lbl + '"') >= 0, `"${lbl}" in Title Case`);
  for (const [k, l] of W.VIZ_VAPOR_SCENES) bad(set.indexOf('["' + k + '", "' + l + '"]') >= 0, `Vaporwave's Scene setting offers ${l}`);
  for (const lbl of ["Thunderstorm", "Starfield", "Oscilloscope", "Lava Lamp", "Pipes", "Flash Brightness", "How Often", "Pipes At Once", "Any (Changing)", "Vaporwave", "Take Turns", "Neon Flicker", "Scanlines", "Grid Mountains", "Sunset Drive", "Neon City", "Pastel Sea", "Windows", "Static", "Audio Spectrum"])
    bad(set.indexOf('"' + lbl + '"') >= 0, `"${lbl}" in Title Case`);
  for (const page of ["index.html", "tv.html"]) {
    const h = read(page), at = (f) => h.search(new RegExp('<script src="' + f.replace(".", "\\.") + '[?"]'));
    bad(at("vizscene.js") >= 0 && at("vizscene.js") < at("vizclassic.js"), `${page} loads vizscene.js before vizclassic.js`);
    if (page === "index.html") {   // (2026-11-27, M21: these are read by viz.js once Now Playing opens, after the page's own)
      const later = (/const VIZ_LATER = \[([^\]]*)\]/.exec(read("viz.js")) || [, ""])[1];
      for (const f of ["vizpipes.js", "vizvapor.js", "vizpsalm.js"]) bad(later.indexOf('"' + f + '"') >= 0 && at(f) < 0, `viz.js reads ${f} when it's wanted (not the page at launch)`);
      continue;
    }
    bad(at("vizpipes.js") >= 0 && at("vizpipes.js") < at(page === "tv.html" ? "tvviz.js" : "viz.js"), `${page} loads vizpipes.js`);
    bad(at("vizvapor.js") >= 0 && at("vizvapor.js") < at("vizclassic.js"), `${page} loads vizvapor.js`);
    bad(at("vizpsalm.js") >= 0 && at("vizpsalm.js") < at("vizscene.js"), `${page} loads vizpsalm.js`);
  }
  const sw = read("sw.js");
  bad(sw.indexOf('"/vizscene.js"') >= 0 && sw.indexOf('"/vizpipes.js"') >= 0 && sw.indexOf('"/vizvapor.js"') >= 0, "sw.js keeps vizscene.js, vizpipes.js and vizvapor.js for offline");
  bad(sw.indexOf('"/vizpsalm.js"') >= 0, "sw.js keeps vizpsalm.js for offline");
  // (audit 4 Dec: every script tv.html loads, not four of them: vizset.js had gained a ?., vizflow.js 35 ||= and
  // vizshapes.js / vizmesh.js flatMap and Object.fromEntries, any one of which stops the 2019 TV reading the file.
  // The code is looked at without its comments, strings and regular expressions (bare, below), so a "?." in a
  // comment or a string doesn't count and one in a template's ${} does.)
  const tvScripts = []; read("tv.html").replace(/<script src="([^"?]+)/g, (m, f) => { tvScripts.push(f); return m; });
  bad(tvScripts.length >= 10 && ["vizset.js", "vizshapes.js", "vizflow.js", "vizmesh.js", "tv.js", "tvviz.js", "tvmv.js"].every((f) => tvScripts.indexOf(f) >= 0), `tv.html's scripts found (${tvScripts.length})`);
  notes.chrome63Scanned = tvScripts.length;
  for (const f of tvScripts) {
    const b = bare(read(f));
    let parses = true; try { new vm.Script(b.code); } catch (e) { parses = false; }
    bad(parses, `${f}: read rightly by this check (its code without comments and strings still parses)`);
    const found = chrome63(b);
    bad(!found.length, `${f}: nothing the 2019 TVs' Chrome 63 can't run (${found.join("; ")})`);
    bad(!b.regs.some((r) => /\(\?<[=!]/.test(r)), `${f}: no lookbehind in a regular expression (older iPhones' Safari)`);
  }
  // (and the check itself: it finds each of them in a line of code, and none in comments, strings or regular expressions)
  {
    const each = { "a?.b": "?.", "a ?? b": "??", "a ||= b": "||=", "a &&= b": "&&=", "a ??= b": "??", "try { x(); } catch { y(); }": "catch {", "Object.fromEntries(e)": "Object.fromEntries",
      "l.flatMap(f)": ".flatMap(", "l.flat()": ".flat(", "globalThis.x": "globalThis", "Promise.allSettled(l)": ".allSettled(", "s.matchAll(r)": ".matchAll(", "s.replaceAll(a, b)": ".replaceAll(",
      "const n = 1_000;": "1_000", "const n = 10n;": "BigInt", "BigInt(4)": "BigInt", "class A { x = 1; }": "class", "const s = `${a?.b}`;": "?.", "/(?<year>\\d+)/.test(s)": "named group" };
    for (const src of Object.keys(each)) bad(chrome63(bare(src)).some((x) => x.indexOf(each[src]) >= 0), `the Chrome 63 check finds ${each[src]} in: ${src}`);
    const fine = 'const a = b ? .5 : 1; // a?.b ?? c ||= d\n/* x.flatMap(y) */ const s = "a?.b ?? globalThis", t = \'l.flat()\', u = `1_000 ${a || b} ?.`, r = /a?.b??/.test(s) ? x / 2 / y : z; a = a || {}; function f() { try { g(); } catch (e) {} } const n = x1_2 + o.at_1;';
    bad(!chrome63(bare(fine)).length, `the Chrome 63 check passes code with none of them (${chrome63(bare(fine)).join("; ")})`);
  }
  for (const f of ["viz.js", "tvviz.js"]) {
    const s = read(f);
    bad(/pipesOk/.test(s) && /cvPipes/.test(s), `${f} shows Pipes on its own canvas`);
    bad(/VIZ_GL\.indexOf\(style\) >= 0 && !glNow\(\)/.test(s), `${f}: Bars instead of any WebGL one where there's no WebGL`);
  }
  const v = read("viz.js");
  bad(/vizLongPress\(\[cv, cvFlow, cvWaves, cvPipes, cvGazer\]/.test(v), "a long press on Pipes opens its settings");
  bad(/cvPipes\.onclick = cvGazer\.onclick = \((?:ev)?\) => \{/.test(v), "a tap on Pipes: song info in full screen, the next one otherwise");
  // (audit 18 Dec: it wanted the call to end at label; since 11 Dec (b60aec9) the words and names layers go in with them.
  // What matters: every canvas, Pipes' among them, is among what goes into the full-screen box)
  const inFull = (/\n    vin\.prepend\(([^)\n]*)\);/.exec(v) || ["", ""])[1].split(",").map((x) => x.trim());
  bad(["cv", "cvFlow", "cvWaves", "cvPipes", "cvFx", "label"].every((x) => inFull.indexOf(x) >= 0), `Pipes goes into full screen (and so slides with the swipe down): with every canvas and the label (${inFull.join(", ") || "not found"})`);
  bad(/style === "psalm" && typeof VizPsalm !== "undefined" \? VizPsalm/.test(v), "the next-shape buttons step Psalms' scenes");
  bad(/const stepper = \(\) => stepNow\(\) \|\| \(style === "storm" && typeof VizScene !== "undefined" && VizScene\.storm \? VizScene\.storm : style === "vapor"/.test(v) && /function shapeStep\(by\) \{\s*const g = stepper\(\);[\s\S]*?shapeSaid\(stepName\(g\)\)/.test(v), "the next-shape buttons step Thunderstorm's pictures and Vaporwave's scenes, and say the name of the one stepped to (2026-12-03)");
  bad(/style === "storm" && typeof VizScene !== "undefined" && VizScene\.storm\) return VizScene\.storm;/.test(read("tvviz.js")), "the TV remote steps Thunderstorm's pictures");
}

// (the checks that wait on something: the two devices', 4 Dec)
Promise.all(waits).then(() => { console.log(JSON.stringify({ ok: !problems.length, problems, notes })); });
