// Saving the queue on the device without writing the whole list it fills from every time (audit 2026-11-27).
//
// The web player (static/player.js saveQueue) wrote the queue, and with it the list it fills from (queuefill.js:
// can be thousands of songs), to localStorage on every song change. Now that list has its own key, ppe.qbase,
// written only when it's another list; the queue's record says which one by `baseId`. The TV (static/tv.js) wrote
// its whole queue every 5 s while playing; now that's only the place in the song, under tv.pos.<person>.
//
// This cuts the real code out of both files, runs it with a fake localStorage that counts what's written, and
// does the same with the code as it was (rollback/*.before-queuefix-2026-11-27, if it's there) to show the
// difference. Then it checks that what was saved comes back: the list, the place, a list kept the old way,
// and a list key that's someone else's (switching person swaps it) not taken.
//
// Run by tests/run_all.py (check_queue_save.py).
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (p) => { try { return fs.readFileSync(path.join(ROOT, p), "utf8"); } catch { return null; } };
const cut = (src, a, b, what) => {
  const i = src.indexOf(a), j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return src.slice(i, j);
};

let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

function storage() {
  const m = new Map(), writes = {};
  return {
    m, writes,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { v = String(v); m.set(k, v); (writes[k] = writes[k] || { n: 0, bytes: 0 }); writes[k].n++; writes[k].bytes += v.length; },
    removeItem: (k) => { m.delete(k); },
    bytes() { return Object.values(writes).reduce((n, w) => n + w.bytes, 0); },
    reset() { for (const k of Object.keys(writes)) delete writes[k]; },
  };
}
const song = (k) => ({ ratingKey: String(k), title: "Song " + k, duration: 200000, parentTitle: "Album " + (k % 40), grandparentTitle: "Artist " + (k % 13) });
const LIST = [...Array(2000)].map((_, k) => song(1000 + k));

// ---------------------------------------------------------------- the web player
function web(src, ls) {
  const body = cut(src, "const QKEY", '\naddEventListener("pagehide"', "player.js's remembered queue")
    + "\nreturn { saveQueue, restoreQueue, forget, resumed: () => resume };";
  const S = { pl: { queue: [], i: -1, from: "" } };
  const env = {
    S, localStorage: ls, D: { t: null, i: -1 }, resume: null,
    setTimeout: (f) => { f(); return 0; }, clearTimeout: () => {}, curTrack: () => S.pl.queue[S.pl.i] || null, position: () => 42,
    showTrack: () => {}, renderPlayState: () => {}, onTime: () => {},
  };
  const names = Object.keys(env);
  const api = new Function(...names, body)(...names.map((n) => env[n]));
  api.S = env.S; api.env = env;
  return api;
}
const playing = (list, at) => ({ queue: list.slice(at, at + 30), i: 0, from: "playlist:7", orig: null, base: list,
  fill: { order: list.map((_, k) => k), k: at + 30 }, passAt: [], radioAt: null });

function webRun(src, label) {
  const ls = storage(), w = web(src, ls);
  w.S.pl = playing(LIST, 0);
  w.saveQueue();
  ls.reset();
  for (let k = 0; k < 20; k++) { w.S.pl.i++; w.saveQueue(); }       // 20 songs played on
  const bytes = ls.bytes(), base = (ls.writes["ppe.qbase"] || { n: 0 }).n;
  console.log(`  ${label}: 20 song changes wrote ${bytes.toLocaleString()} characters (the list's own key ${base} times)`);
  return { ls, bytes, base };
}

const NEW_P = read("static/player.js"), OLD_P = read("rollback/player.js.before-queuefix-2026-11-27");
console.log("The web player, playing on through a 2,000-song list:");
const now = webRun(NEW_P, "now");
ok(now.base === 0, "the list isn't written again while it's the same list");
ok(now.bytes < 20 * 30000, "...so each song change writes only the queue, not the 2,000 songs");
if (OLD_P) {
  const was = webRun(OLD_P, "before");
  ok(was.bytes > 10 * now.bytes, "(the code before wrote over ten times as much)");
}

console.log("\nIt comes back when the app opens again:");
{
  const ls = storage(), w = web(NEW_P, ls);
  w.S.pl = playing(LIST, 100);
  w.S.pl.i = 3; w.S.pl.passAt = [10]; w.S.pl.radioAt = 20;
  w.saveQueue();
  const r = web(NEW_P, ls); r.restoreQueue();
  const pl = r.S.pl;
  ok(pl.queue.length === 30 && pl.i === 3 && pl.queue[3].ratingKey === "1103", "the queue and the song in it");
  ok(Array.isArray(pl.base) && pl.base.length === 2000 && pl.base[1999].ratingKey === "2999", "the 2,000-song list it fills from");
  ok(pl.fill && pl.fill.k === 130 && pl.fill.order.length === 2000 && pl.passAt[0] === 10 && pl.radioAt === 20, "where it was in that list, and its marks");
  ok(r.resumed() && r.resumed().at === 42, "and the place in the song");
  // (playing on after it came back: the list isn't written again)
  ls.reset(); pl.i++; r.saveQueue();
  ok(!ls.writes["ppe.qbase"], "playing on after it came back doesn't write the list again");
  // another list: written once, and that's the one that comes back
  const other = [...Array(300)].map((_, k) => song(5000 + k));
  ls.reset(); r.S.pl = playing(other, 0); r.saveQueue(); r.S.pl.i++; r.saveQueue();
  ok((ls.writes["ppe.qbase"] || {}).n === 1, "another list: written once");
  const r2 = web(NEW_P, ls); r2.restoreQueue();
  ok(r2.S.pl.base && r2.S.pl.base.length === 300 && r2.S.pl.base[0].ratingKey === "5000", "...and that one comes back");
  // someone else's list key swapped in underneath (app.js setUser): never taken as this queue's list, and rewritten
  const rec = JSON.parse(ls.getItem("ppe.queue"));
  ls.setItem("ppe.qbase", JSON.stringify({ id: "someone-else", tracks: [song(9)] }));
  const r3 = web(NEW_P, ls); r3.restoreQueue();
  ok(r3.S.pl.queue.length === 30 && !r3.S.pl.base, "a list key that isn't this queue's: the queue back, without that list");
  ls.reset(); r2.S.pl.i++; r2.saveQueue();
  ok((ls.writes["ppe.qbase"] || {}).n === 1 && JSON.parse(ls.getItem("ppe.qbase")).id === JSON.parse(ls.getItem("ppe.queue")).baseId,
    "...and the next save, finding it isn't theirs, writes their list again");
  ok(rec.baseId && !rec.base, "(the queue's record names the list, it doesn't hold it)");
  w.forget();
  ok(!ls.getItem("ppe.queue") && !ls.getItem("ppe.pos") && !ls.getItem("ppe.qbase"), "closing the player forgets all three");
}
if (OLD_P) {
  // a queue kept by the code before (the list inside the record) still comes back
  const ls = storage(), w = web(OLD_P, ls);
  w.S.pl = playing(LIST, 0); w.saveQueue();
  const r = web(NEW_P, ls); r.restoreQueue();
  ok(r.S.pl.base && r.S.pl.base.length === 2000 && r.S.pl.queue.length === 30, "a queue saved the old way still comes back, with its list");
}

// ---- with Shuffle on (the review of 27 Nov): the order before shuffling - the whole list, and what's been added
// since - went into the queue's record song by song on every song change, so the list was written every time after
// all (and kept twice). Now its songs that aren't in the queue are places in the list's own key.
console.log("\nThe same with Shuffle on:");
const BEFORE_P = read("rollback/player.js.before-review-fixes-2026-11-27");
const shuffled = (list, at) => {
  const order = list.map((_, k) => (k * 7) % list.length);          // (2,000 and 7 share no factor: every song once)
  return { queue: order.slice(at, at + 30).map((k) => list[k]), i: 0, from: "playlist:7", orig: list.slice(), base: list,
    fill: { order, k: at + 30 }, passAt: [], radioAt: null };
};
function shufRun(src, label) {
  const ls = storage(), w = web(src, ls);
  w.S.pl = shuffled(LIST, 0);
  w.saveQueue();
  ls.reset();
  for (let k = 0; k < 20; k++) { w.S.pl.i++; w.saveQueue(); }
  console.log(`  ${label}: 20 song changes wrote ${ls.bytes().toLocaleString()} characters`);
  return { ls, bytes: ls.bytes() };
}
{
  const s = shufRun(NEW_P, "now");
  ok(s.bytes < 2 * now.bytes, "each song change writes little more than with Shuffle off, not the 2,000 songs");
  ok(s.ls.getItem("ppe.queue").length < s.ls.getItem("ppe.qbase").length / 4, "...and the list is kept once, not twice");
  if (BEFORE_P) ok(shufRun(BEFORE_P, "before").bytes > 10 * s.bytes, "(the code before wrote over ten times as much)");
  // it comes back: the order before shuffling whole, the queue's own songs the same ones in both, and the songs
  // added by hand (their mark too: queuefill.js byHand) and Keep Playing's
  const ls = storage(), w = web(NEW_P, ls);
  w.S.pl = shuffled(LIST, 100);
  const mine = { ...LIST[5], byHand: true }, radio = song(9001);
  w.S.pl.queue.splice(1, 0, mine); w.S.pl.queue.push(radio); w.S.pl.radioAt = 31;
  w.S.pl.orig.push(mine, radio);
  w.saveQueue();
  const r = web(NEW_P, ls); r.restoreQueue();
  const pl = r.S.pl;
  ok(Array.isArray(pl.orig) && pl.orig.length === 2002 && pl.orig.every((t, k) => t.ratingKey === (k < 2000 ? LIST[k] : k === 2000 ? mine : radio).ratingKey),
    "the order before shuffling comes back whole: the list, then what was added");
  ok(pl.queue.every((t) => pl.orig.includes(t)), "...the queue's songs the very same ones in it (Shuffle off finds the song playing there)");
  ok(pl.queue[1].byHand === true && pl.queue[1].ratingKey === mine.ratingKey && pl.orig[2000] === pl.queue[1] && !pl.base.some((t) => t.byHand),
    "a song added by hand is still marked so, and only that one");
  // the list's key gone (or someone else's): no order before shuffling, rather than half of one
  ls.setItem("ppe.qbase", JSON.stringify({ id: "someone-else", tracks: [song(9)] }));
  const r2 = web(NEW_P, ls); r2.restoreQueue();
  ok(r2.S.pl.queue.length === 32 && r2.S.pl.orig === null, "without its list: the queue back, and no order before shuffling (not part of one)");
  if (BEFORE_P) {
    const ls2 = storage(), w2 = web(BEFORE_P, ls2);
    w2.S.pl = shuffled(LIST, 100); w2.saveQueue();
    const r3 = web(NEW_P, ls2); r3.restoreQueue();
    ok(r3.S.pl.orig && r3.S.pl.orig.length === 2000 && r3.S.pl.orig[1999].ratingKey === "2999" && r3.S.pl.base.length === 2000,
      "a shuffled queue saved before this still comes back, with its order before shuffling");
    // and one saved now, read by the code before (a page not yet reloaded): the queue, without that order
    const r4 = web(BEFORE_P, ls); ls.setItem("ppe.qbase", JSON.stringify({ id: JSON.parse(ls.getItem("ppe.queue")).baseId, tracks: LIST }));
    r4.restoreQueue();
    ok(r4.S.pl.queue.length === 32 && r4.S.pl.orig === null, "(one saved now, opened by the code before: the queue comes back, just without that order)");
  }
}

// ---------------------------------------------------------------- the TV
function tv(src, ls) {
  const body = cut(src, "var queueKey", "\n// ---------------------------------------------------------------- telling Plex", "tv.js's saved queue")
    + "\nreturn { saveQueue: saveQueue, savePosSoon: savePosSoon, restoreQueue: restoreQueue };";
  const timers = [];
  const P = { queue: LIST.slice(0, 500), i: 0, from: "playlist:7", orig: null, base: LIST, fill: { order: LIST.map((_, k) => k), k: 500 }, passAt: [], radioAt: null };
  const env = { S: { me: "u1" }, P, audio: { currentTime: 0 }, localStorage: ls, setTimeout: (f) => { timers.push(f); return timers.length; },
    cur: () => P.queue[P.i], renderTrack: () => {} };
  const names = Object.keys(env);
  const api = new Function(...names, body)(...names.map((n) => env[n]));
  Object.assign(api, { P, audio: env.audio, tick: () => { while (timers.length) timers.shift()(); } });
  return api;
}
const NEW_T = read("static/tv.js"), OLD_T = read("rollback/tv.js.before-queuefix-2026-11-27");
function tvRun(src, label) {
  const ls = storage(), t = tv(src, ls);
  t.saveQueue(); ls.reset();
  for (let s = 1; s <= 60; s++) { t.audio.currentTime = s * 5; t.savePosSoon(); t.tick(); }   // five minutes playing
  const q = (ls.writes["tv.queue.u1"] || { n: 0 }).n;
  console.log(`  ${label}: five minutes of one song wrote ${ls.bytes().toLocaleString()} characters (the whole queue ${q} times)`);
  return { ls, t, q, bytes: ls.bytes() };
}
console.log("\nThe TV, playing a 500-song queue from a 2,000-song list:");
const tnow = tvRun(NEW_T, "now");
ok(tnow.q === 0 && (tnow.ls.writes["tv.pos.u1"] || {}).n === 60, "every 5 s only the place in the song is written");
if (OLD_T) {
  const twas = tvRun(OLD_T, "before");
  ok(twas.q === 60 && twas.bytes > 100 * tnow.bytes, "(the code before wrote the whole queue every time)");
}
{
  const { ls } = tnow;
  const r = tv(NEW_T, ls); r.P.queue = []; r.restoreQueue();
  ok(r.P.queue.length === 500 && r.P.base.length === 2000 && r.P.resumeAt === 300, "the TV opening again: the queue, its list, and 5:00 into the song");
  // the place kept is for another song (it played on after the queue was last written): the queue's own place
  ls.setItem("tv.pos.u1", JSON.stringify({ rk: "nope", at: 99 }));
  const r2 = tv(NEW_T, ls); r2.P.queue = []; r2.restoreQueue();
  ok(r2.P.resumeAt === 0, "a place kept for another song isn't used");
  // a queue change writes the queue and the place together
  const w = tv(NEW_T, ls); w.audio.currentTime = 77; w.P.i = 4; w.saveQueue();
  const r3 = tv(NEW_T, ls); r3.P.queue = []; r3.restoreQueue();
  ok(r3.P.i === 4 && r3.P.resumeAt === 77, "a queue change: the queue and the place saved together");
}

console.log(fails ? "\n" + fails + " wrong" : "\nall as it should be");
process.exit(fails ? 1 : 0);
