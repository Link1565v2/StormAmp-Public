// Chromecast (static/cast.js), audit 11 Dec 2026 L32: a new queue given to it while the next songs were still being
// added to the old one (extend waiting on the Chromecast) left this page thinking the old queue's last song was the
// last one it had, so nothing was added again; the same when the Chromecast didn't take a new queue at all.
// The real Cast code is cut out of the file and run against a pretend Chromecast, as tests/page_cast.js does.
// Plain node: node tests/check_cast_race.js (also run by tests/check_cast_race.py).
"use strict";
const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "static", "cast.js"), "utf8").replace(/\r\n/g, "\n");
const i0 = src.indexOf("const Cast = (() => {"), i1 = src.indexOf("\n})();\nwindow.Cast", i0);
if (i0 < 0 || i1 < 0) throw new Error("cast.js's Cast isn't in the shape this check cuts");
const code = src.slice(i0, i1) + "\n})();";
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const flush = async () => { for (let k = 0; k < 10; k++) await new Promise((r) => setImmediate(r)); };

function load() {
  const m = new Map();
  const env = { toasts: [], sent: [], pending: [] };
  const globals = {
    window: {}, sessionStorage: { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) },
    api: async () => ({ key: "K1", exp: 1e12 }), toast: (s) => env.toasts.push(s), plural: (n, w) => `${n} ${n === 1 ? w : w + "s"}`,
    location: { origin: "https://music.example" }, Date: { now: () => 1000e3 }, navigator: { userAgent: "node" },
    document: { hidden: false, head: { append() {} }, createElement: () => ({}) }, addEventListener() {}, setTimeout: () => 0,
    console: { warn() {} },
  };
  const names = Object.keys(globals);
  env.Cast = new Function(...names, code + "\nreturn Cast;")(...names.map((n) => globals[n]));
  env.B = {
    fail: null, hold: false,
    async load(a) { env.sent.push(["load", a]); if (env.B.fail) throw env.B.fail; },
    insert(items, before) { env.sent.push(["insert", items, before]); return env.B.hold ? new Promise((r) => env.pending.push(r)) : Promise.resolve(); },
    async op(name, arg) { env.sent.push(["op", name, arg]); },
    refresh() {}, end() {}, available: () => true, routes: () => [],
  };
  env.Cast.useForTests((status) => { env.status = status; return env.B; });
  env.Cast.start(() => {}, () => {});
  return env;
}
const tracks = (n, tag) => Array.from({ length: n }, (_, i) => ({ ratingKey: String(tag + i), title: "Song " + i, file: "/m/" + i + ".flac", duration: 200000 }));
const loads = (E) => E.sent.filter((s) => s[0] === "load").map((s) => s[1]);
const inserts = (E) => E.sent.filter((s) => s[0] === "insert");
const playing = (E, load, idx) => E.status({ name: "Lounge", playing: true, idle: false, pos: 10, dur: 200, currentId: load.items[idx].id });

(async () => {
  console.log("a new queue while the next songs are still going in (L32)");
  {
    const E = load();
    await E.Cast.cmd("load", { tracks: tracks(100, 1000), index: 0 });
    E.B.hold = true;
    playing(E, loads(E)[0], 21);                             // (4 left of the 25 it has: the next ones go in, and wait)
    await flush();
    ok(inserts(E).length === 1, "near the end of what it has: the next songs sent");
    E.B.hold = false;
    await E.Cast.cmd("load", { tracks: tracks(100, 5000), index: 0 });   // (a new queue sent while that waits)
    E.pending.forEach((r) => r()); await flush();
    const second = loads(E)[1];
    ok(second && second.items[0].rk === "5000", "the new queue is given to it");
    playing(E, second, 21);
    await flush();
    const ins = inserts(E);
    ok(ins.length === 2 && ins[1][1][0].rk === "5025", "near the end of the new one: its next songs are sent (" + (ins[1] ? ins[1][1][0].rk : "nothing") + ")");
  }
  {
    const E = load();
    await E.Cast.cmd("load", { tracks: tracks(100, 1000), index: 0 });
    const first = loads(E)[0];
    E.B.fail = new Error("not now");
    ok(!(await E.Cast.cmd("load", { tracks: tracks(100, 5000), index: 0 })), "a new queue the Chromecast doesn't take: refused");
    E.B.fail = null;
    playing(E, first, 21);                                   // (it plays on with the old one)
    await flush();
    const ins = inserts(E);
    ok(ins.length === 1 && ins[0][1][0].rk === "1025", "the old one, still playing there, is topped up as before (" + (ins[0] ? ins[0][1][0].rk : "nothing") + ")");
  }

  if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
  console.log("\nall passed");
})().catch((e) => { console.log("  FAIL " + (e && e.stack || e)); process.exit(1); });
