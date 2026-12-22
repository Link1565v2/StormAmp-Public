// Offline changes and kept queues (audit 2026-11-27, M5 and M6), with the real code cut out of static/app.js and
// static/player.js, a fake localStorage, and stand-ins for the server. Run by tests/run_all.py (check_later_queues.py).
//
// M5: the Later queue (changes made offline) threw away everything StormAmp answered with an error, even a passing
// one (restarting, Plex not there yet, busy, signed out); and its playlist changes didn't say which Plex server they
// were for. Now a passing error keeps them (and tries again in a minute), a final one drops them as before, and a
// change made for another server is never made on this one.
// M6: Recent Queues were one list for everyone on the device, and a Plex server change only cleared the queue
// playing. Now each person has their own, each says which server it was kept from, and a server change clears
// everyone's.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const app = fs.readFileSync(path.join(ROOT, "static", "app.js"), "utf8");
const player = fs.readFileSync(path.join(ROOT, "static", "player.js"), "utf8");
const cut = (src, a, b, what) => {
  const i = src.indexOf(a), j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return src.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

function storage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    m, get length() { return m.size; }, key: (n) => [...m.keys()][n] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); },
  };
}
const plural = (n, w) => `${n} ${n === 1 ? w : w + "s"}`;

// ---------------------------------------------------------------- M5: the Later queue
function later(src, ls, server) {
  const body = cut(src, "const Later = (() => {", "// A pref saved:", "app.js's Later") + "\nreturn Later;";
  const env = {
    localStorage: ls, toasts: [], timers: [], calls: [], plural, clock: 1e12,
    Date: { now: () => env.clock },
    toast(m) { env.toasts.push(m); },
    setTimeout(f, ms) { env.timers.push(ms); return 1; },
    async api(p, b) { env.calls.push(["api", p, b]); if (env.fail || env.failApi) throw env.fail || env.failApi; return {}; },
    async pvChange(pid, f) {
      env.calls.push(["pv", pid]);
      if (env.fail) throw env.fail;
      if (env.failPid && env.failPid[pid]) throw env.failPid[pid];
      f([{ ratingKey: "1" }]); return { r: { verified: true } };
    },
  };
  const names = ["localStorage", "toast", "setTimeout", "api", "pvChange", "plural", "Date"];
  env.Later = new Function(...names, body)(...names.map((n) => env[n]));
  return env;
}
const err = (status, message = "nope") => Object.assign(new Error(message), { status });
const fresh = (server = "srvA") => storage({ "ppe.uid": "plex:1", "ppe.server": server });

(async () => {
  console.log("M5: changes made offline");
  for (const [what, e] of [["no answer at all", err(0)], ["StormAmp restarting (503)", err(503, "Starting up")],
    ["Plex not there yet (502)", err(502)], ["a server error (500)", err(500)], ["busy (429)", err(429)],
    ["signed out (401)", err(401)], ["a page showing someone else (409)", err(409)]]) {
    const ls = fresh(), L = later(app, ls);
    L.Later.op({ pid: 7, title: "Road Trip", kind: "add", rk: 55 });
    L.Later.pref({ accent: "#e5a00d" });
    L.fail = e;
    await L.Later.send();
    ok(L.Later.waiting() === 2, `${what}: both changes kept for later`);
    if (e.status) ok(L.timers.includes(60000) && L.toasts.some((t) => /kept, and tried again/.test(t)), `...said so, and tried again in a minute`);
    L.fail = null;
    await L.Later.send();
    ok(L.Later.waiting() === 0 && L.calls.some((c) => c[0] === "pv" && c[1] === "7"), "...and made once StormAmp takes them");
  }
  {
    const ls = fresh(), L = later(app, ls);
    L.Later.op({ pid: 7, title: "Road Trip", kind: "add", rk: 55 });
    L.fail = err(404, "That playlist isn't there");
    await L.Later.send();
    ok(L.Later.waiting() === 0 && L.toasts.some((t) => /couldn't be saved/.test(t)), "a final no (404): dropped and said so, as before");
  }
  {
    const ls = fresh("srvA"), L = later(app, ls);
    L.Later.op({ pid: 7, title: "Road Trip", kind: "add", rk: 55 });
    L.Later.pref({ pins: ["7"], accent: "#123456" });
    ok(JSON.parse(ls.getItem("ppe.later.plex:1")).ops[0].srv === "srvA", "a change says which Plex server it was made on");
    ls.setItem("ppe.server", "srvB");             // (StormAmp moved to another Plex server meanwhile)
    await L.Later.send();
    ok(!L.calls.some((c) => c[0] === "pv"), "the Plex server changed: the playlist change isn't made on the new one");
    const sent = L.calls.find((c) => c[1] === "/api/prefs");
    ok(sent && !("pins" in sent[2]) && sent[2].accent === "#123456", "...nor the pins (another server's playlists); the colour still is");
    ok(L.Later.waiting() === 0 && L.toasts.some((t) => /another Plex server/.test(t)), "...and it's said why");
  }
  {
    const ls = fresh("srvA"), L = later(app, ls);
    L.Later.op({ pid: 9, title: "Gym", kind: "remove", rk: 1, pos: 0 });
    await L.Later.send();
    ok(L.calls.some((c) => c[0] === "pv" && c[1] === "9") && L.Later.waiting() === 0, "the same server: made as before");
    const old = JSON.stringify({ prefs: {}, ops: [{ id: "x", pid: "9", title: "Gym", kind: "add", rk: "2" }] });   // (kept before 27 Nov: no server)
    ls.setItem("ppe.later.plex:1", old);
    await L.Later.send();
    ok(L.Later.waiting() === 0 && L.calls.filter((c) => c[0] === "pv").length === 2, "one kept before this (no server said): made, as it was");
  }
  // The review of 27 Nov: StormAmp says 502 for things that never will go as well (a playlist deleted in Plex while
  // the device was offline), and that one change was asked for every minute for ever, every change behind it waiting.
  const gone = () => err(502, "Plex: GET /playlists/77 -> HTTP 404");
  const stuck = (src) => {
    const ls = fresh(), L = later(src, ls);
    L.Later.op({ pid: 77, title: "Deleted Since", kind: "add", rk: 1 });
    L.Later.op({ pid: 88, title: "Still There", kind: "add", rk: 2 });
    L.failPid = { 77: gone() };
    return L;
  };
  {
    const L = stuck(app);
    await L.Later.send();
    ok(L.calls.some((c) => c[0] === "pv" && c[1] === "88") && L.Later.waiting() === 1,
      "a playlist that can't be changed (502) doesn't hold up the next playlist's change");
    ok(L.timers.length === 1 && L.toasts.length === 1 && /kept, and tried again/.test(L.toasts[0]), "...its own is kept, said once, and tried again in a minute");
    for (let n = 2; n <= 8; n++) { L.clock += 60000; await L.Later.send(); }      // (every minute; the test's timers never run, so by hand)
    ok(L.Later.waiting() === 1 && L.toasts.length === 1, "tried 8 times in 8 minutes: still kept (Plex may only be away), and not said again each time");
    L.clock += 3600000;
    await L.Later.send();
    ok(L.Later.waiting() === 0 && L.toasts.some((t) => /couldn't be saved/.test(t) && /Deleted Since/.test(t)),
      "still not after an hour and five tries: taken as final, dropped and named");
    const n = L.calls.length;
    await L.Later.send();
    ok(L.calls.length === n, "...and not asked for again");
  }
  {
    // a long time, but only tried twice (the page was shut): tried again first
    const L = stuck(app);
    await L.Later.send();
    L.clock += 86400000;
    await L.Later.send();
    ok(L.Later.waiting() === 1, "a day later but only its second try: still kept");
    L.failPid = null;
    await L.Later.send();
    ok(L.Later.waiting() === 0 && L.toasts.some((t) => /are saved/.test(t)), "...and made when StormAmp takes it after all");
  }
  {
    // "not just now" (503: StormAmp starting, or Plex not reachable - hours, on a PC where Plex starts when someone
    // signs in) never counts towards giving up: second review, 27 Nov
    const L = stuck(app);
    L.failPid = { 77: err(503, "Can't reach the Plex server") };
    for (let n = 1; n <= 8; n++) { await L.Later.send(); L.clock += 60000; }
    L.clock += 3 * 3600000;
    await L.Later.send();
    ok(L.Later.waiting() === 1 && !L.toasts.some((t) => /couldn't be saved/.test(t)),
      "Plex away for three hours (503 each minute): the change is still kept, nothing dropped");
    L.failPid = null;
    await L.Later.send();
    ok(L.Later.waiting() === 0, "...and made once Plex is back");
  }
  {
    // the settings can't be saved (a 500 every time): the playlist change still goes, and the settings give up in the end
    const ls = fresh(), L = later(app, ls);
    L.Later.pref({ accent: "#e5a00d" });
    L.Later.op({ pid: 7, title: "Road Trip", kind: "add", rk: 55 });
    L.failApi = err(500, "Broken");
    await L.Later.send();
    ok(L.calls.some((c) => c[0] === "pv" && c[1] === "7") && L.Later.waiting() === 1, "settings StormAmp can't take just yet (500) don't hold up a playlist's change");
    for (let n = 0; n < 5; n++) { L.clock += 60000; await L.Later.send(); }
    ok(L.Later.waiting() === 1, "...and are kept and tried again");
    L.clock += 3600000;
    await L.Later.send();
    ok(L.Later.waiting() === 0 && L.toasts.some((t) => /couldn't be saved: your settings/.test(t)), "...until an hour and five tries: then dropped and said");
    L.failApi = null;
    L.Later.pref({ accent: "#123456" });
    L.failApi = err(500, "Broken");
    L.clock += 60000;
    await L.Later.send();
    ok(L.Later.waiting() === 1, "a setting changed after that starts its count again");
  }
  {
    // signed out (401) or no answer: nothing else is asked for, and it doesn't count as a try
    for (const e of [err(401), err(0)]) {
      const L = stuck(app);
      L.failPid = { 77: e };
      for (let n = 0; n < 7; n++) { await L.Later.send(); L.clock += 3600000; }
      ok(L.Later.waiting() === 2 && !L.calls.some((c) => c[1] === "88"), `${e.status || "no answer"}: everything kept however often and long, the rest not asked for`);
    }
  }
  const b4 = path.join(ROOT, "rollback", "app.js.before-review-fixes-2026-11-27");
  if (fs.existsSync(b4)) {
    const L = stuck(fs.readFileSync(b4, "utf8"));
    await L.Later.send();
    ok(!L.calls.some((c) => c[1] === "88") && L.Later.waiting() === 2, "(the code before: the next playlist's change waited behind it)");
  }
  const before = path.join(ROOT, "rollback", "app.js.before-laterqueues-2026-11-27");
  if (fs.existsSync(before)) {
    const ls = fresh(), L = later(fs.readFileSync(before, "utf8"), ls);
    L.Later.op({ pid: 7, title: "Road Trip", kind: "add", rk: 55 });
    L.fail = err(503, "Starting up");
    await L.Later.send();
    ok(L.Later.waiting() === 0, "(the code before: a 503 threw the change away)");
  }

  // ---------------------------------------------------------------- M6: kept queues
  console.log("M6: queues kept on the device");
  const recentSrc = cut(player, "// Each person's own on this device", "// Archived, and said so", "player.js's Recent Queues");
  function recent(ls) {
    const env = { localStorage: ls, S: { pl: { queue: [], i: 0, from: "" }, mode: { shuffle: false }, offline: true }, PS: {},
      deviceName: () => "This phone", api: async () => ({}), window: {},
      isLent: (t) => !!t?.lent && typeof t.lent.id === "string" && !!t.lent.id,   // (audit 18 Dec: as player.js has it, since lent songs, 5 Dec)
      fromLocal: () => false };                     // (player.js: the queue's name isn't this device's own; check_low_queue)
    const names = Object.keys(env);
    return Object.assign(env, new Function(...names, recentSrc + "\nreturn { recentOnDevice, keepQueue };")(...names.map((n) => env[n])));
  }
  const song = (k) => ({ ratingKey: String(k), title: "Song " + k });
  const ls = storage({ "ppe.uid": "plex:1", "ppe.server": "srvA" });
  let R = recent(ls);
  R.S.pl = { queue: [song(1), song(2)], i: 0, from: "Road Trip" };
  R.keepQueue("cleared");
  ok(R.recentOnDevice().length === 1 && R.recentOnDevice()[0].srv === "srvA", "a kept queue says which Plex server it's from");
  ls.setItem("ppe.uid", "plex:2");                 // (someone else listening on this device now)
  R = recent(ls);
  ok(R.recentOnDevice().length === 0, "someone else on the same device doesn't see it");
  R.S.pl = { queue: [song(3)], i: 0, from: "Gym" };
  R.keepQueue("stopped");
  ls.setItem("ppe.uid", "plex:1");
  R = recent(ls);
  ok(R.recentOnDevice().length === 1 && R.recentOnDevice()[0].from === "Road Trip", "...and theirs isn't in the first person's");
  ls.setItem("ppe.server", "srvB");
  ok(recent(ls).recentOnDevice().length === 0, "on another Plex server, the old server's kept queues aren't offered");
  const ls2 = storage({ "ppe.uid": "plex:5", "ppe.server": "srvA", "ppe.recent": JSON.stringify([{ id: "d1", tracks: [song(9)], from: "Old" }]) });
  const R2 = recent(ls2);
  ok(R2.recentOnDevice().length === 1 && ls2.getItem("ppe.recent") === null && ls2.getItem("ppe.recent.plex:5") !== null,
    "the one list from before goes to whoever's here first, and the shared one's gone");
  ls2.setItem("ppe.uid", "plex:6");
  ok(recent(ls2).recentOnDevice().length === 0, "...not to the next person");

  // setUser: a Plex server change clears everyone's kept queues on the device
  const setUserSrc = cut(app, "function setUser(u, serverId) {", "// The app's on another Plex server than this device's downloads", "app.js's setUser");
  const ls3 = storage({ "ppe.uid": "plex:1", "ppe.server": "srvA", "ppe.queue": "{}", "ppe.pos": "{}", "ppe.qbase": "{}",
    "ppe.queue.plex:2": "{}", "ppe.pos.plex:2": "{}", "ppe.qbase.plex:2": "{}", "ppe.recent.plex:1": "[]", "ppe.recent.plex:2": "[]",
    "ppe.queueSize": "50", "ppe.later.plex:2": "{}", "ppe.tabs": "[]" });
  const env = { localStorage: ls3, S: {}, $: () => ({}), document: { body: { classList: { toggle() {} } } } };
  const names = Object.keys(env);
  new Function(...names, "let pageUid = null;\n" + setUserSrc + "\nreturn setUser;")(...names.map((n) => env[n]))({ id: "plex:1", name: "One" }, "srvB");
  const left = [...ls3.m.keys()].sort();
  ok(!left.some((k) => /^ppe\.(queue|pos|qbase|recent)(\.|$)/.test(k)), "a Plex server change: everyone's kept queue and Recent Queues on the device go");
  ok(["ppe.queueSize", "ppe.later.plex:2", "ppe.tabs", "ppe.server", "ppe.uid"].every((k) => left.includes(k)) && ls3.getItem("ppe.server") === "srvB",
    "...and nothing else (settings, offline changes: those check the server themselves)");

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
