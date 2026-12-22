// How finely the visualisers are drawn, and how often (static/vizqual.js, 19 Dec 2026; before that the TVs' own ladder in
// tvviz.js, 13 Dec 2026). The real file, whole, against made-up devices: each a screen that asks for a frame every so
// often and a drawing time that grows with the pixels, a frame that overruns waiting for the screen's next.
"use strict";
const fs = require("fs"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "static", "vizqual.js"), "utf8");
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const DAY = 86400000;
let store = {}, clock = 1e12;
const fresh = () => { store = {}; };
const lib = (nav) => new Function("localStorage", "navigator", "document", "matchMedia", "Date", src + "\nreturn VizQual;")(
  { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
  nav || {}, {}, undefined, { now: () => clock });
const DEV = {
  box: { kind: "tv", tizen: false, ios: false, mem: 2, cores: 4, good: false, weak: true },
  sam: { kind: "tv", tizen: true, ios: false, mem: 0, cores: 4, good: false, weak: true },
  pc: { kind: "pc", tizen: false, ios: false, mem: 8, cores: 12, good: true, weak: false },
  phone: { kind: "phone", tizen: false, ios: false, mem: 8, cores: 8, good: true, weak: false },
  old: { kind: "phone", tizen: false, ios: false, mem: 2, cores: 4, good: false, weak: true },
  iphone: { kind: "phone", tizen: false, ios: true, mem: 0, cores: 6, good: true, weak: false }
};
// o: dev, hz, cost(px, detail, secs) the whole frame's ms, js (the share of it the page itself sees, 0.4), style, kind,
// w, h, dpr, full, secs, mode, lib
function run(o) {
  const L = o.lib || lib(o.nav), logs = [];
  if (o.mode) L.set(o.mode);
  const dev = DEV[o.dev], q = L.make({ tv: dev.kind === "tv", dev: dev, store: "t.vizRes", log: (d) => logs.push(d) });
  const v = 1000 / (o.hz || 60), w = o.w || 1920, h = o.h || 1080, drawn = [], seen = [];
  let now = 1000, changes = 0, was = null;
  for (const end = now + (o.secs || 60) * 1000; now < end;) {
    let took = 0;
    if (q.tick(now)) {
      const Q = q.plan(o.style || "flow", o.kind || "gl", w, h, o.dpr || 1, o.full !== false, now);
      took = o.cost(Math.max(Q.w, Q.h), Q.detail, (now - 1000) / 1000);
      drawn.push([now, Q.w, Q.detail]);
      const t = Q.w + (Q.detail ? "+" : "");
      if (t !== was) { if (was) changes++; was = t; seen.push(t); }
      q.drew(now + 0.1, took * (o.js == null ? 0.4 : o.js));
    }
    now += Math.max(1, Math.ceil(took / v - 0.02)) * v;
  }
  clock += (o.secs || 60) * 1000;
  const tail = drawn.slice(-Math.min(200, drawn.length >> 1)), gaps = tail.slice(1).map((d, i) => d[0] - tail[i][0]);
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  return { px: tail[tail.length - 1][1], detail: tail[tail.length - 1][2], fps: 1000 / mean, uneven: gaps.filter((g) => Math.abs(g - mean) > v * 0.6).length / gaps.length,
    seen: seen, changes: changes, logs: logs, q: q, L: L, say: seen.join(" > ") + ", " + (1000 / mean).toFixed(0) + " a second" };
}
const grows = (at, px0, fixed) => (px, d) => (fixed || 0) + at * Math.pow(px / px0, 2) * (d ? 1 : 0.8);
let r, s;

console.log("strong devices: up to the screen's own pixels, no further");
fresh(); r = run({ dev: "pc", w: 2560, h: 1440, cost: grows(2, 2560) });
ok(r.px === 2560 && r.fps > 59, "a PC, 2560 screen, Flow: 2560 at 60 (" + r.say + ")");
ok(r.seen.length === 1, "...from the first frame, no climbing to see");
fresh(); r = run({ dev: "pc", w: 2560, h: 1440, dpr: 1.5, cost: grows(5, 3840) });
ok(r.px === 3840 && r.fps > 59, "a PC, 4K screen: 3840 at 60 (" + r.say + ")");
fresh(); r = run({ dev: "pc", w: 1280, h: 720, cost: grows(1, 1280) });
ok(r.px === 1280, "a 1280 window: 1280, never finer than the screen (" + r.say + ")");
fresh(); r = run({ dev: "phone", w: 915, h: 412, dpr: 3, hz: 120, cost: grows(6, 2560) });
ok(r.px >= 2500 && Math.abs(r.fps - 60) < 2, "a good phone, 120 a second screen: " + r.px + " at an even 60, not 120 (" + r.say + ")");
fresh(); r = run({ dev: "iphone", w: 852, h: 393, dpr: 3, cost: grows(3, 1920) });
ok(r.px > 1850 && r.px <= 1920, "an iPhone: up to 1920 and no more, for Safari's memory (" + r.say + ")");

console.log("a 144 a second PC screen");
fresh(); r = run({ dev: "pc", hz: 144, w: 2560, h: 1440, cost: grows(3, 2560) });
ok(r.fps > 140 && r.px === 2560, "with room: every one of them (" + r.say + ")");
fresh(); r = run({ dev: "pc", hz: 144, w: 2560, h: 1440, cost: grows(10, 2560) });
ok(Math.abs(r.fps - 72) < 2 && r.px === 2560 && r.uneven < 0.02, "can't do 144: an even 72 before a smaller picture (" + r.say + ")");

console.log("the Android TV box");
const box = grows(27, 800, 1);
fresh(); r = run({ dev: "box", cost: box });
ok(r.fps > 29 && r.fps < 31 && r.uneven < 0.02 && r.px >= 800, "Flow at 28 ms a frame: an even 30 rather than 60 that come when they can, the picture as it was or better (" + r.say + ")");
const kept = JSON.parse(store["t.vizRes"])["flow"];
ok(kept && kept.px, "...kept on the TV (" + JSON.stringify(kept) + ")");
s = run({ dev: "box", cost: box });
ok(s.px === r.px && s.changes === 0 && s.fps > 29, "...the next time it opens there: nothing changes (" + s.say + ")");
clock += 4 * DAY; s = run({ dev: "box", cost: box, secs: 90 });
ok(s.px === r.px && s.fps > 29, "...after 4 days it may try again, and settles the same (" + s.say + ")");
fresh(); r = run({ dev: "box", cost: grows(8, 800), secs: 90 });
ok(r.px > 960 && r.fps > 29 && r.uneven < 0.02, "8 ms at 800: climbs well past it (" + r.say + ")");
fresh(); r = run({ dev: "box", kind: "d2", style: "vapor", cost: () => 48, js: 0.2, secs: 120 });
ok(r.px >= 900 && r.fps > 19.5 && r.uneven < 0.05, "Vaporwave as it was on 17 Dec (50 ms whatever the size): the picture's kept, evenly (" + r.say + ")");
fresh(); r = run({ dev: "box", kind: "d2", style: "vapor", cost: grows(55, 960), secs: 120 });
ok(r.px < 960 && r.fps > 29, "55 ms at 960, less when smaller: down till it's an even 30 (" + r.say + ")");
ok(r.logs.some((d) => d.dir === "down"), "...each change a line in the server's log");

console.log("a Samsung of 2019, and worse");
fresh(); r = run({ dev: "sam", cost: grows(12, 800), js: 1, secs: 120 });
ok(r.fps > 29 && r.fps < 31 && r.uneven < 0.02 && r.px >= 960, "12 ms at 800: an even 30, sharper than the old 640 (" + r.say + ")");
fresh(); r = run({ dev: "sam", cost: grows(120, 480), js: 1, secs: 90 });
ok(r.px === 480 && r.uneven < 0.05, "a hopeless one: 480 at the least, and even (" + r.say + ")");

console.log("no hunting up and down");
for (const c of [10, 14, 18, 22, 26, 31, 36]) {
  fresh(); r = run({ dev: "box", cost: grows(c, 960), secs: 240 });
  const late = run({ dev: "box", cost: grows(c, 960), secs: 120 });
  ok(late.changes <= 1 && late.fps > 28.5 && late.uneven < 0.04, c + " ms at 960: settled, " + late.say + " (the first time: " + r.seen.join(" > ") + ")");
}
fresh(); r = run({ dev: "box", cost: (px, d, t) => grows(14, 960)(px, d) * (t > 60 && t < 63 ? 2.5 : 1), secs: 200 });
ok(r.fps > 29 && r.px >= 960, "one busy 3 seconds: not left with a worse picture or pace (" + r.say + ")");

console.log("phones: warmth, battery, the old ones");
fresh(); r = run({ dev: "phone", w: 915, h: 412, dpr: 3, cost: (px, d, t) => grows(9, 2560)(px, d) * (t > 200 ? 2.2 : 1), secs: 400 });
ok(r.fps > 59 && r.px < 2400 && r.px >= 1280, "warming up after 200 seconds: a little less sharp, still 60 (" + r.say + ")");
let sv = JSON.parse(store["t.vizRes"]).flow; ok(!sv.cap, "...and not held against it for days (" + JSON.stringify(sv) + ")");
fresh(); r = run({ dev: "old", w: 800, h: 360, dpr: 2, cost: grows(9, 960) });
ok(r.px >= 960 && r.px <= 1280 && r.fps > 58, "an old phone: " + r.px + " at 60 (" + r.say + ")");

console.log("the choice");
fresh(); r = run({ dev: "phone", w: 915, h: 412, dpr: 3, hz: 120, mode: "saver", cost: grows(6, 2560) });
ok(r.px <= 960 && Math.abs(r.fps - 30) < 1 && r.uneven < 0.02, "Battery Saver: 960 at the most, an even 30 (" + r.say + ")");
ok(store["ppe.vizQuality"] === "saver", "...kept on the device");
fresh(); r = run({ dev: "pc", w: 2560, h: 1440, mode: "balanced", cost: grows(2, 2560) });
ok(r.px === 1280 && Math.abs(r.fps - 60) < 1, "Balanced: 1280 at 60 (" + r.say + ")");
fresh(); r = run({ dev: "pc", w: 2560, h: 1440, mode: "sharp", cost: grows(24, 2560) });
ok(r.px === 2560 && Math.abs(r.fps - 30) < 1, "Sharpest on a PC that can't do 60 there: the full picture at an even 30 (" + r.say + ")");
fresh(); r = run({ dev: "pc", w: 2560, h: 1440, cost: grows(24, 2560) });
ok(r.px < 2560 && r.fps > 59, "Auto on the same one: a size down or two, at 60 (" + r.say + ")");
ok(!store["ppe.vizQuality"], "...Auto isn't kept, being the usual");

console.log("each visualiser its own, and nothing odd kept is trusted");
fresh(); run({ dev: "box", cost: box }); r = run({ dev: "box", style: "waves", cost: grows(5, 960), secs: 2 });
ok(r.seen[0] === "800", "Flow kept down: Waves still starts at its own (" + r.seen[0] + ")");
store["t.vizRes"] = '{"flow|gl":{"r":2,"cap":2}}'; r = run({ dev: "box", cost: box, secs: 5 }); ok(r.px >= 640, "the old ladder's record: left out");
store["t.vizRes"] = "nonsense"; r = run({ dev: "box", cost: box, secs: 5 }); ok(r.px >= 640, "a broken record: left out");

console.log(fails ? `\n${fails} failed` : "\nall good");
process.exit(fails ? 1 : 0);
