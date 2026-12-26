// tests/check_vizbounce.py runs this: Bouncing Logo (static/vizbounce.js), the real files in a node vm with stand-in
// canvases, on their own clock, fed made-up music. Prints one JSON line: { ok, problems: [...], notes: {...} }.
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
      if (k === "getImageData") return (x, y, w, h) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 3; i < d.length; i += 4) d[i] = (i >> 2) % w > w / 8 && (i >> 2) % w < w * 7 / 8 ? 255 : 0; return { width: w, height: h, data: d }; };
      if (k === "drawImage") return () => { count.drawImage++; };
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; } });
  // (a WebGL that takes anything, counting what's made and drawn)
  const glOf = (n) => new Proxy({}, { get: (t, k) => {
    if (/^[A-Z_0-9]+$/.test(String(k))) return String(k);
    if (/^create/.test(String(k))) return () => { n.glMade = (n.glMade || 0) + 1; return {}; };
    if (k === "drawElements") return () => { n.glDrawn = (n.glDrawn || 0) + 1; };
    if (k === "uniformMatrix4fv") return (l, f, m) => { n.at.push([m[12], m[13], m[14]]); if (Array.from(m).some((v) => !isFinite(v))) n.nan = true; };
    return () => (/^get(Shader|Program)Parameter$/.test(String(k)) ? true : 1); } });
  count.at = [];
  const clock = { t: 1000 }, M = {};
  for (const k of Object.getOwnPropertyNames(Math)) M[k] = Math[k];
  M.random = seeded(opt.seed || 7);
  const ctx = { console, Math: M, JSON, Date, Float32Array, Uint8Array, Uint8ClampedArray, Int16Array, Int32Array, Uint16Array, isFinite, Array, Object, Map, Set, Number, String, isNaN, parseInt,
    document: { createElement: () => { count.canvases++; return { width: 0, height: 0, addEventListener() {}, getContext: (k) => (k === "2d" ? ctx2d() : k === "webgl" && !opt.noGl ? glOf(count) : null) }; } },
    localStorage: { getItem: () => null, setItem() {} }, performance: { now: () => (clock.t += opt.slow || 0) },   // (slow: every look at the clock costs this many ms)
    // (pictures: there at once, or (noPics) never)
    Image: function () { const im = { width: 2000, height: 1000, onload: null }; Object.defineProperty(im, "src", { set(v) { im._src = v; ctx.pics.push(v); if (!opt.noPics && im.onload) im.onload(); }, get() { return im._src; } }); return im; },
    pics: [], Path2D: function () {},
    matchMedia: (q) => ({ matches: !!opt.reduce && /reduce/.test(q) }) };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ["vizset.js", "vizbounce.js", "vizscene.js", "vizclassic.js"])
    vm.runInContext(read(f) + "\n;this.VizCfg = VizCfg; this.VIZ_STYLES = VIZ_STYLES; this.VIZ_EDIT = VIZ_EDIT; this.VIZ_DEFAULTS = VIZ_DEFAULTS; this.vizThemed = vizThemed;" +
      (f === "vizbounce.js" ? "this.VizBounce = VizBounce; this.VIZ_BOUNCE_LIFT = VIZ_BOUNCE_LIFT; this.vizBounceColour = vizBounceColour; this.VIZ_BOUNCE_LOGOS = VIZ_BOUNCE_LOGOS; this.VIZ_BOUNCE_PICS = VIZ_BOUNCE_PICS;" : "") +
      (f === "vizscene.js" ? "this.VizScene = VizScene;" : "") + (f === "vizclassic.js" ? "this.VizClassic = VizClassic;" : ""), ctx, { filename: f });
  ctx.clock = clock; ctx.count = count; ctx.g = ctx2d();
  return ctx;
}
// frames at 60 a second, through vizclassic.js as viz.js and tvviz.js draw it; energy: o.energy(i) or a slow sway
function run(w, frames, o) {
  o = o || {};
  const W = o.W || 1280, H = o.H || 720, lv = new Float32Array(64), out = [];
  for (let i = 0; i < frames; i++) {
    w.clock.t += 1000 / 60;
    const e = o.energy ? o.energy(i) : 0.5 + 0.3 * Math.sin(i / 60);
    w.VizClassic.draw("bounce", w.g, {}, { W, H, dt: 1 / 60, lv, beat: i % 30 === 0 ? 0.9 : 0, energy: e, lite: !!o.lite });
    out.push(JSON.parse(JSON.stringify(w.VizBounce.stats())));
  }
  return out;
}

// ---- it stays on the screen, at 45 degrees, at the reference video's speed, a new colour on every wall
{
  const w = world({ seed: 3 }); w.VizBounce._seed(3);
  const s = run(w, 60 * 120, { energy: () => 0 });
  let out = 0, diag = 0, hitsSeen = 0, sameCol = 0, nearHue = 0;
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1], b = s[i];
    if (b.x < -0.01 || b.y < -0.01 || b.x + b.w > 1280.01 || b.y + b.h > 720.01) out++;
    if (b.hits === a.hits) { if (Math.abs(Math.abs(b.x - a.x) - Math.abs(b.y - a.y)) > 0.01) diag++; if (b.hue !== a.hue && !b.party) sameCol++; }
    else { hitsSeen++; const d = Math.abs(((b.hue - a.hue) % 360 + 540) % 360 - 180); if (!a.party && !b.party && d < 59.9) nearHue++; }
  }
  bad(!out, "never off the screen (" + out + " frames out)");
  bad(!diag, "always 45 degrees: as far across as down each frame (" + diag + " frames not)");
  bad(!sameCol, "its colour changes only at a wall (" + sameCol + " frames otherwise)");
  bad(!nearHue, "each new colour's hue at least 60 degrees from the last (" + nearHue + " too near)");
  const sp = s[10].sp / Math.sqrt(1280 * 720);
  bad(Math.abs(sp - 0.208) < 0.01, "quiet music: the reference's speed, about 0.208 x the screen's size a second (" + sp.toFixed(3) + ")");
  bad(Math.abs(s[10].w / 1280 - 0.175) < 0.01, "the DVD logo about 17.5% of a 16:9 screen's width, as the video's (" + (s[10].w / 1280).toFixed(3) + ")");
  notes.hits2min = hitsSeen; notes.corners2min = s[s.length - 1].corners;
  bad(hitsSeen > 20, "it reaches the walls (" + hitsSeen + " hits in two minutes)");
  bad(s.every((x) => x.drawn), "drawn every frame (its picture here at once)");
  bad(s.every((x) => x.rgb.every((v) => v >= 40 && v <= 245)) && s.every((x) => (x.rgb[0] + x.rgb[1] + x.rgb[2]) / 3 > 90), "soft, fairly light colours, never black or white");
}
// ---- the music: at most VIZ_BOUNCE_LIFT quicker, eased (never a jump), none with Follow The Music at 0
{
  const w = world({ seed: 4 }); w.VizBounce._seed(4);
  const s = run(w, 60 * 20, { energy: (i) => (i % 120 < 60 ? 1 : 0) });   // (loud and quiet a second each: as harsh as music gets)
  const base = 0.208 * Math.sqrt(1280 * 720);
  const most = Math.max.apply(null, s.map((x) => x.sp)), jump = Math.max.apply(null, s.slice(1).map((x, i) => Math.abs(x.sp - s[i].sp) / base));
  bad(most <= base * (1 + w.VIZ_BOUNCE_LIFT) + 1e-6 && w.VIZ_BOUNCE_LIFT <= 0.3, "louder: at most 30% quicker (" + (most / base).toFixed(3) + ")");
  bad(jump < 0.004, "the pace eased, never a jump (most " + (jump * 100).toFixed(2) + "% in a frame)");
  const q = world({ seed: 4 }); q.VizBounce._seed(4); q.VizCfg.c.bounce.music = 0;
  const t = run(q, 600, { energy: () => 1 });
  bad(t.every((x) => Math.abs(x.sp - base) < 1e-6), "Follow The Music at 0: always the same speed");
  bad(s.every((x, i) => i === 0 || x.hits !== s[i - 1].hits || x.hue === s[i - 1].hue || x.party), "nothing on the beats: the colour changes only at walls");
}
// ---- a corner: the celebration; Reduce Motion: half the speed, no sparks or rings
{
  const corner = (opt) => {
    const w = world(opt); w.VizBounce._seed(5); run(w, 1, {});
    const st = w.VizBounce.stats(), rx = 1280 - st.w, ry = 720 - st.h, d = 60;
    w.VizBounce._put(d / rx, d / ry, -1, -1);
    return run(w, 120, { energy: () => 0 });
  };
  const s = corner({ seed: 5 });
  bad(s[s.length - 1].corners === 1 && s.some((x) => x.party) && s.some((x) => x.sparks > 0), "into a corner: counted, and the celebration with its sparks");
  const r = corner({ seed: 5, reduce: true });
  bad(r[r.length - 1].corners === 1 && r.some((x) => x.party) && r.every((x) => x.sparks === 0), "with Reduce Motion: the colour glide only, no sparks");
  bad(Math.abs(r[5].sp / s[5].sp - 0.5) < 0.01, "with Reduce Motion: half the speed");
  const off = world({ seed: 5 }); off.VizCfg.c.bounce.party = false; off.VizBounce._seed(5); run(off, 1, {});
  { const st = off.VizBounce.stats(); off.VizBounce._put(60 / (1280 - st.w), 60 / (720 - st.h), -1, -1); }
  bad(run(off, 120, { energy: () => 0 }).every((x) => x.sparks === 0), "Corner Celebration off: no sparks");
  // (the glide: hue moving smoothly, no flicker: at most a few degrees a frame)
  const g = s.filter((x) => x.party);
  bad(g.slice(1).every((x, i) => Math.abs(((x.hue - g[i].hue) % 360 + 540) % 360 - 180) < 5), "the corner's colour glide is smooth, never a flash");
}
// ---- the logos: DVD to start with, StormAmp, Take Turns, the next-shape button; little made each frame
{
  const w = world({ seed: 6 }); w.VizBounce._seed(6);
  bad(w.VizCfg.c.bounce.logo === "dvd", "the DVD logo to start with (the user's)");
  let s = run(w, 30, {});
  bad(s[29].logo === "dvd" && w.pics.indexOf("bounce-dvd.png") >= 0, "the DVD logo shown, its picture asked for");
  w.VizBounce.next(); s = run(w, 5, {});
  bad(s[4].logo === "dvdaudio" && w.VizCfg.c.bounce.logo === "dvd" && w.pics.indexOf("bounce-dvdaudio.png") >= 0, "the next-shape button: the DVD Audio logo, the setting left as it was");
  w.VizBounce.next(); s = run(w, 5, {}); bad(s[4].logo === "bluray" && w.pics.indexOf("bounce-bluray.png") >= 0, "...then the Blu-ray logo");
  w.VizBounce.next(); s = run(w, 5, {}); bad(s[4].logo === "cd" && w.pics.indexOf("bounce-cd.png") >= 0, "...then the Compact Disc logo");
  w.VizBounce.next(); s = run(w, 5, {}); bad(s[4].logo === "win95name", "...then Windows 95 With Name");
  w.VizBounce.next(); s = run(w, 5, {}); bad(s[4].logo === "win98" && w.pics.indexOf("bounce-windows.png") >= 0, "...then the Windows 98 flag");
  w.VizBounce.next(); s = run(w, 5, {}); bad(s[4].logo === "win98name", "...then Windows 98 With Name");
  w.VizBounce.next(); s = run(w, 5, {}); bad(s[4].logo === "xp", "...then Windows XP");
  w.VizBounce.next(); s = run(w, 5, {}); bad(s[4].logo === "xpname", "...then Windows XP With Name");
  w.VizBounce.next(); s = run(w, 5, {}); bad(s[4].logo === "enron", "...then Enron's");
  w.VizBounce.next(); s = run(w, 5, {}); bad(s[4].logo === "apple", "...then Apple's");
  w.VizBounce.next(); s = run(w, 5, {}); bad(s[4].logo === "storm", "...then StormAmp's");
  w.VizBounce.next(); s = run(w, 5, {}); bad(s[4].logo === "dvd", "...and round to the DVD logo");
  w.VizBounce.next(); s = run(w, 5, {});
  w.VizCfg.c.bounce.logo = "storm"; s = run(w, 5, {});
  bad(s[4].logo === "storm", "picked StormAmp: StormAmp's");
  w.VizCfg.c.bounce.logo = "dvd"; s = run(w, 5, {});
  bad(s[4].logo === "dvd", "the setting changed after the arrows: the setting's");
  const t = world({ seed: 6 }); t.VizCfg.c.bounce.logo = "turns"; t.VizBounce._seed(6);
  s = run(t, 60 * 150, {});
  const swaps = s.slice(1).filter((x, i) => x.logo !== s[i].logo);
  bad(s[0].logo === "dvd" && swaps.length >= 2 && swaps.every((x) => x.hits > 0) && swaps[0].logo === "dvdaudio" && swaps[1].logo === "bluray", "Take Turns: the next one after a minute, at a wall (" + swaps.map((x) => x.logo).join() + " in 2.5 minutes)");
  for (const lg of ["dvdaudio", "bluray", "cd", "win95name", "win98", "win98name", "xp", "xpname", "enron", "apple"]) { const o = world({ seed: 9 }); o.VizCfg.c.bounce.logo = lg; o.VizBounce._seed(9); const r = run(o, 300, {});
    bad(r.every((x) => x.drawn && x.logo === lg && x.x + x.w <= 1280.01 && x.y + x.h <= 720.01), lg + ": shown, on the screen");
    const k = o.VIZ_BOUNCE_PICS[lg].k || 1; bad(Math.abs(r[5].w * r[5].h / (s[0].w * s[0].h) / (k * k) - 1) < 0.02, lg + ": the DVD logo's area, times its k squared"); }
  const m = world({ seed: 7 }); m.VizBounce._seed(7); run(m, 10, {});
  const made = m.count.canvases, di = m.count.drawImage; run(m, 600, { energy: () => 0.3 });
  bad(m.count.canvases === made, "no canvases made frame by frame");
  notes.drawImagePerFrame = +((m.count.drawImage - di) / 600).toFixed(2);
  bad((m.count.drawImage - di) / 600 < 4, "a few drawImage calls a frame (" + notes.drawImagePerFrame + ")");
  const p = world({ seed: 8 }); p.VizBounce._seed(8);
  const ph = run(p, 600, { W: 412, H: 915 });
  bad(ph.every((x) => x.x >= -0.01 && x.x + x.w <= 412.01 && x.y + x.h <= 915.01), "an upright phone: stays on the screen");
  bad(ph[1].w / 412 > 0.25 && ph[1].w / 412 < 0.6, "an upright phone: the logo a fair size (" + (ph[1].w / 412).toFixed(2) + " of the width)");
}
// ---- wired in: the lists, its settings, the menu, viz.js and the TV, sw.js
{
  const w = world({});
  bad(w.VIZ_STYLES.some((s) => s[0] === "bounce" && s[1] === "Bouncing Logo") && w.VIZ_EDIT.some((s) => s[0] === "bounce"), "in the visualiser lists");
  bad(w.VIZ_DEFAULTS.bounce && w.VIZ_DEFAULTS.shown.bounce === true, "its settings and its switch (on)");
  bad(w.VizScene.styles.indexOf("bounce") >= 0 && w.VizClassic.styles.indexOf("bounce") >= 0, "vizscene.js and vizclassic.js draw it");
  const set = read("vizset.js"), viz = read("viz.js"), tvv = read("tvviz.js"), tv = read("tv.html"), vh = read("viz.html"), sw = read("sw.js"), pick = read("vizpick.js");
  const panel = set.slice(set.indexOf('${panel("bounce"'), set.indexOf("`)}", set.indexOf('${panel("bounce"')));
  for (const k of ["logo", "size", "speed", "music", "party"]) bad(panel.indexOf('"bounce.' + k + '"') >= 0, "Settings has bounce." + k);
  bad(/bounce: \{ k: "logo"/.test(pick), "the visualiser menu lists the logos");
  bad(/bounce: \["vizbounce\.js"\]/.test(viz) && /"vizbounce\.js"/.test(viz.slice(viz.indexOf("VIZ_LATER"), viz.indexOf("VIZ_LATER") + 400)), "viz.js reads the file when it's wanted");
  bad(/style === "bounce" && typeof VizBounce !== "undefined" \? VizBounce/.test(viz) && /style === "bounce" && typeof VizBounce !== "undefined"\) return VizBounce/.test(tvv), "the next-shape buttons and the TV remote swap the logo");
  bad(tv.indexOf('<script src="vizbounce.js"></script>') >= 0 && tv.indexOf("vizbounce.js") < tv.indexOf("vizscene.js") && vh.indexOf("/vizbounce.js") >= 0, "tv.html and viz.html load it before vizscene.js");
  for (const f of ["bounce-dvd.png", "bounce-dvdaudio.png", "bounce-bluray.png", "bounce-cd.png", "bounce-windows.png", "bounce-windows98.png", "bounce-windows95.png", "bounce-windowsxp.png", "bounce-windowsxp-flag.png", "bounce-enron.png", "bounce-apple.png"]) bad(sw.indexOf('"/' + f + '"') >= 0 && fs.existsSync(path.join(STATIC, f)), "sw.js keeps " + f + ", and it's there");
  bad(sw.indexOf('"/vizbounce.js"') >= 0, "sw.js keeps vizbounce.js");
  bad(!/\?\.|\?\?/.test(read("vizbounce.js").replace(/\/\/.*$/gm, "").replace(/"[^"\n]*"/g, '""')), "no ?. or ?? (the TVs' Chrome 63)");
}
console.log(JSON.stringify({ ok: problems.length === 0, problems, notes }));
