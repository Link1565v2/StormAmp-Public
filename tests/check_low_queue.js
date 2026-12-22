// The play queue's smaller fixes from the 2026-11-27 audit, in the web page (L19-L22, L29). Run by
// tests/check_low_queue.py.
//
// This cuts the real code out of static/player.js, remote.js and app.js and runs it with stand-ins (no browser, no
// network), then does the same with the code as it was (rollback/*.before-low-fixes-2026-11-27, when it's there) to
// show each case failed before.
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
const maybe = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + a.length); return i < 0 || j < 0 ? "" : src.slice(i, j); };
const QueueFill = require(path.join(ROOT, "static", "queuefill.js"));

const NOW = { p: read("static/player.js"), r: read("static/remote.js"), a: read("static/app.js") };
const OLD = { p: read("rollback/player.js.before-low-fixes-2026-11-27"), r: read("rollback/remote.js.before-low-fixes-2026-11-27"),
  a: read("rollback/app.js.before-low-fixes-2026-11-27") };
const haveOld = OLD.p && OLD.r && OLD.a;

function storage(full) {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (full) { const e = new Error("The quota has been exceeded."); e.name = "QuotaExceededError"; throw e; } m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); } };
}
const song = (k, extra) => ({ ratingKey: String(k), title: "Song " + k, artist: "A", album: "Album", albumKey: "900", duration: 200000, ...extra });
const mine = (k) => song("lcl_" + k, { local: true, title: "My own " + k });

// ---------------------------------------------------------------- the queue code, cut out of player.js
function queueCode(src, over) {
  const body = [
    "let qCuts = 0, refilling = false, resume = null;",
    cut(src, "const isLocal = ", "// where the playing track", "isLocal"),
    cut(src, "const fillsHere = ", "// the order each new time round", "startQueue"),
    cut(src, "function refill() {", "// After a song starts", "refill"),
    cut(src, "function shiftMarks(", "// Start the track at S.pl.i", "shiftMarks"),
    cut(src, "const RECENT = 10;", "// Archived, and said so", "keepQueue"),
    cut(src, "function restoreKept(", "// The list: this device's", "restoreKept"),
    cut(src, "function qPlayNext(", "// A song taken out", "qPlayNext"),
    maybe(src, "function qFind(", "function queueClick("),
    cut(src, "function queueClick(", '$("#qRecent")', "queueClick"),
    "return { startQueue, keepQueue, restoreKept, queueClick, refill, fromLocal: typeof fromLocal === 'function' ? fromLocal : () => false };",
  ].join("\n");
  const sent = [], toasts = [], menus = [];
  const S = { pl: { queue: [], i: -1, from: "" }, mode: { shuffle: false, repeat: "off" }, offline: false };
  const env = {
    S, PS: { queueMax: 50, queuePrev: 0, autoArchive: true }, localStorage: storage(false), window: { StormAmpPC: {} },
    api: (p, b) => { sent.push({ p, b }); return Promise.resolve({ id: "s1" }); }, toast: (m) => toasts.push(m),
    plural: (n, w) => `${n} ${n === 1 ? w : w + "s"}`, deviceName: () => "Chrome on Windows", QueueFill,
    curTrack: () => S.pl.queue[S.pl.i], isBook: () => false, adoptQueue: () => {}, passOrder: () => null, decks: [],
    radioTopUp: () => {}, remoteOn: () => false, ppeRemote: null, setShuffle: () => {}, loadCurrent: () => {},
    queueChanged: () => {}, popMenu: (_, items) => menus.push(items.filter(Boolean)), playingItems: () => [],
    togglePlay: () => {}, countPlay: () => {}, D: {}, lmWords: (s) => s, isTidal: () => false,
    ...over,
  };
  const names = Object.keys(env);
  const api = new Function(...names, body)(...names.map((n) => env[n]));
  return Object.assign(api, { S, sent, toasts, menus, env });
}
function remoteCode(src, Player, S) {
  const body = cut(src, "const hide = ", "function stateNow", "remote.js hide") + "\nreturn { hide, fromNow };";
  return new Function("S", "Player", body)(S, Player);
}

let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
// each case: true if it's as it should be. Run on the code now (must be) and as it was (should not have been)
function both(what, test) {
  let now; try { now = test(NOW); } catch (e) { now = false; console.log("  (" + e.message + ")"); }
  ok(now, what);
  if (!haveOld) return;
  let was; try { was = test(OLD); } catch { was = false; }
  ok(!was, "   ...and the code before didn't" + (was ? " (it did: this check doesn't show the fix)" : ""));
}

// ---------------------------------------------------------------- L18 / L19: what goes to the server
console.log("L18/L19: this PC's songs and names, never the server's:");
both("the stand-in for a song on this PC is marked local", (c) => {
  const q = queueCode(c.p), R = remoteCode(c.r, q, q.S);
  return R.hide(mine(1)).local === true && R.hide(mine(1)).ratingKey === "pc";
});
both("a folder's name goes to the server as \"This PC\" once its songs have left the queue (Recent Queues)", (c) => {
  const q = queueCode(c.p);
  q.startQueue([song(1), song(2), mine(3)], null, 0, "My USB Stick");
  q.S.pl.queue = q.S.pl.queue.filter((t) => !t.local);           // (taken out of the queue)
  q.keepQueue("replaced");
  const b = q.sent.find((x) => x.p === "/api/queues")?.b;
  return !!b && b.from === "This PC" && !JSON.stringify(q.sent).includes("My USB Stick");
});
both("...and as the queue's `from` told to the person's other players (remote.js)", (c) => {
  const q = queueCode(c.p);
  q.startQueue([song(1), song(2), mine(3)], null, 0, "My USB Stick");
  q.S.pl.queue = q.S.pl.queue.filter((t) => !t.local);
  const P = { fromLocal: q.fromLocal };
  return remoteCode(c.r, P, q.S).fromNow() === "This PC";
});
{
  const q = queueCode(NOW.p);
  q.startQueue([song(1), song(2)], null, 0, "Friday");
  q.keepQueue("replaced");
  ok(q.sent[0]?.b.from === "Friday" && remoteCode(NOW.r, { fromLocal: q.fromLocal }, q.S).fromNow() === "Friday",
    "a playlist of the library's still goes by its name");
}

// (the review of 27 Nov) an archived queue put back on another player being controlled: its name went with it
const BEFORE = read("rollback/player.js.before-review-fixes-2026-11-27");
{
  const there = (src, rec) => {
    const got = [];
    const q = queueCode(src, { remoteOn: () => true, ppeRemote: { backThere: (tracks, i, from) => { got.push(from); return true; } } });
    q.restoreKept(rec);
    return got[0];
  };
  const usb = { tracks: [song(1), song(2)], index: 0, from: "My USB Stick", lfrom: true };   // (its own songs gone from it since)
  ok(there(NOW.p, usb) === "Queue", "an archived queue named after a folder here, put back on another player: it goes as \"Queue\"");
  ok(there(NOW.p, { tracks: [song(1), mine(2)], index: 0, from: "My USB Stick" }) === "Queue", "...and so does one with this device's songs still in it");
  ok(there(NOW.p, { tracks: [song(1), song(2)], index: 0, from: "Friday" }) === "Friday", "a playlist of the library's still goes by its name");
  if (BEFORE) ok(there(BEFORE, usb) === "My USB Stick", "   (the code before sent the folder's name)");
}

// ---------------------------------------------------------------- L20
console.log("L20: restoring an archived queue keeps the one playing:");
both("the queue playing is archived before the restored one replaces it", (c) => {
  const q = queueCode(c.p);
  q.startQueue([song(1), song(2)], null, 0, "Friday");
  const rec = { tracks: [song(7), song(8)], index: 0, from: "Saturday" };
  q.restoreKept(rec);
  const list = JSON.parse(q.env.localStorage.getItem("ppe.recent.owner") || "[]");
  return q.S.pl.queue[0].ratingKey === "7" && list[0]?.tracks.map((t) => t.ratingKey).join() === "1,2"
    && q.sent.some((x) => x.p === "/api/queues" && x.b.from === "Friday");
});
{
  const q = queueCode(NOW.p);
  const rec = { tracks: [song(7), song(8)], index: 0, from: "Saturday" };
  q.restoreKept(rec); q.restoreKept(rec);
  ok(q.sent.length === 0, "restoring the same queue twice doesn't archive it as well");
}

// ---------------------------------------------------------------- L21
console.log("L21: an open ⋮ menu after a refill has cut songs off the front:");
const menuCase = (c, label) => {
  const q = queueCode(c.p);
  const list = [...Array(20)].map((_, k) => song(100 + k));
  q.startQueue(list, null, 0, "Friday");
  q.S.pl.i = 5;                                                  // (played on)
  const t = q.S.pl.queue[8];
  q.queueClick({ target: { closest: (sel) => (sel === "button[data-qm]" ? { dataset: { qm: "8" } } : null) } });
  q.refill();                                                    // (5 cut off the front, the menu still open)
  const item = q.menus[0].find((x) => x[0].toLowerCase() === label.toLowerCase());   // (the labels became Title Case)
  item[1]();
  return { q, t };
};
both("\"Remove from queue\" takes out the song it was opened on, not its neighbour", (c) => {
  const { q, t } = menuCase(c, "Remove from queue");
  return !q.S.pl.queue.includes(t) && q.S.pl.queue.length === 19 - 5;
});
both("\"Play next\" moves that song too", (c) => {
  const { q, t } = menuCase(c, "Play next");
  return q.S.pl.queue[q.S.pl.i + 1] === t;
});
{
  const q = queueCode(NOW.p);
  q.startQueue([...Array(20)].map((_, k) => song(100 + k)), null, 0, "Friday");
  q.S.pl.i = 5;
  q.queueClick({ target: { closest: (sel) => (sel === "button[data-qm]" ? { dataset: { qm: "8" } } : null) } });
  const t = q.S.pl.queue[8];
  q.S.pl.queue = q.S.pl.queue.filter((x) => x !== t);           // (gone meanwhile: taken out elsewhere)
  const n = q.S.pl.queue.length;
  q.menus[0].find((x) => x[0].toLowerCase() === "remove from queue")[1]();
  ok(q.S.pl.queue.length === n, "...and once it's gone from the queue, nothing else is taken out");
}

// (the review of 27 Nov) in the Android app the queue's songs are new objects every time the app says what's in it
// (native.js ppeNative), so the song the menu was opened on was never found again
{
  const appCase = (src, label, round) => {
    const q = queueCode(src);
    const list = [...Array(20)].map((_, k) => song(100 + (round ? k % 5 : k)));     // (round: the same 5 songs four times over)
    q.S.pl = { queue: list, i: 5, from: "Friday" };
    q.env.window.PlaylistsApp = {};                                // (in the app: its own player fills the queue)
    const t = q.S.pl.queue[8];
    q.queueClick({ target: { closest: (sel) => (sel === "button[data-qm]" ? { dataset: { qm: "8" } } : null) } });
    // the app played on and says its queue again: one gone from the front, every song a new object
    q.S.pl = { queue: list.slice(1).map((x) => ({ ...x })), i: 5, from: "Friday" };
    q.menus[0].find((x) => x[0].toLowerCase() === label)[1]();
    return { q, t };
  };
  const removed = (src, round) => { const { q } = appCase(src, "remove from queue", round); return q.S.pl.queue.length === 18 && q.S.pl.queue[7].ratingKey !== (round ? "103" : "108") && q.S.pl.queue[6].ratingKey === (round ? "102" : "107"); };
  ok(removed(NOW.p), "in the Android app, after a song change: Remove From Queue still takes out the song the menu was opened on");
  ok(removed(NOW.p, true), "...the nearest one, when the same song is in the queue several times");
  const { q, t } = appCase(NOW.p, "play next");
  ok(q.S.pl.queue[q.S.pl.i + 1].ratingKey === t.ratingKey && q.S.pl.queue.length === 19, "...and Play Next moves it");
  if (BEFORE) ok(!removed(BEFORE), "   (the code before did nothing then)");
  // on the web the songs are the same objects: one that's gone is still gone, not another with its key
  const w = queueCode(NOW.p);
  w.startQueue([...Array(20)].map((_, k) => song(100 + k % 5)), null, 0, "Friday");
  w.S.pl.i = 5;
  w.queueClick({ target: { closest: (sel) => (sel === "button[data-qm]" ? { dataset: { qm: "8" } } : null) } });
  const gone = w.S.pl.queue[8];
  w.S.pl.queue = w.S.pl.queue.map((x) => ({ ...x })).filter((_, k) => k !== 8);
  const n = w.S.pl.queue.length;
  w.menus[0].find((x) => x[0].toLowerCase() === "remove from queue")[1]();
  ok(w.S.pl.queue.length === n && gone.ratingKey === "103", "on the web, a song gone from the queue: still nothing else taken out for it");
}

// ---------------------------------------------------------------- L22
console.log("L22: who the page is, and storage full:");
both("the timeline, diag and remote \"bye\" posts send postHeaders() (with X-PPE-Uid)", (c) =>
  [[c.p, 'fetch("/api/timeline"'], [c.p, 'fetch("/api/diag"'], [c.r, 'fetch("/api/remote/bye"']].every(([s, a]) => {
    const i = s.indexOf(a); return i >= 0 && s.slice(i, i + 200).includes("headers: postHeaders()");
  }));
{
  const ph = new Function(cut(NOW.a, "let pageUid = null;", "async function api(", "postHeaders") + "pageUid = '7'; return postHeaders();")();
  ok(ph["X-PPE-Uid"] === "7" && ph["X-PPE"] === "1", "postHeaders() has the page's own person in it");
}
function laterCode(src, full) {
  const i = src.indexOf("async function savePref"), l = src.indexOf("const LATER_FULL", i);
  const end = src.indexOf("\n", l >= 0 ? l : src.indexOf("const LATER", i));
  const body = cut(src, "const Later = (() => {", "async function savePref", "Later") + src.slice(i, end) + "\nreturn { Later, savePref };";
  const env = { localStorage: storage(full), S: { offline: true }, toast: () => {}, api: () => Promise.reject(new Error("no")),
    pvChange: () => null, plural: (n, w) => `${n} ${w}` };
  return new Function(...Object.keys(env), body)(...Object.values(env));
}
async function later() {
  const run = async (c) => {
    const L = laterCode(c.a, true);
    let threw = false;
    try { await L.savePref({ pins: ["1"] }); } catch { threw = true; }
    return threw && !L.Later.op({ pid: 1, title: "X", kind: "add", rk: 5 });
  };
  ok(await run(NOW), "storage full: a setting offline isn't said to be kept, nor a playlist change (none kept)");
  if (haveOld) ok(!(await run(OLD).catch(() => false)), "   ...and the code before said both were");
  const L = laterCode(NOW.a, false);
  ok((await L.savePref({ pins: ["1"] })) === null && !!L.Later.op({ pid: 1, title: "X", kind: "add", rk: 5 }) && L.Later.waiting() === 2,
    "with room, both are kept as before");
}

// ---------------------------------------------------------------- L29
console.log("L29: the time and seek bars on each timeupdate:");
function timeCode(src) {
  const body = ["let seeking = false, lastPos = 0, lockMeta = null, durVideo = false, mvOwn = null;",
    // (audit 18 Dec: "\nconst mine = (sel) =>", the helper itself at the start of its line: "const mine = " alone had
    // come to match a line inside relSettings, further up)
    cut(src, "\nconst mine = (sel) =>", "let playDrawn", "mine"), cut(src, "function onTime()", "\nfunction setMode", "onTime"),
    cut(src, "function renderNav()", "// highlight the playing", "renderNav"), "return { onTime };"].join("\n");
  const S = { pl: { queue: [song(1), song(2)], i: 0 }, mode: { repeat: "off" } };
  let at = 0, queries = 0, writes = 0;
  const el = (cls, inNp) => {
    const o = { cls, isConnected: true, closest: (s) => (s === "#np" && inNp ? {} : null), _t: "", _v: "0", _d: false };
    Object.defineProperty(o, "textContent", { get: () => o._t, set: (v) => { writes++; o._t = String(v); } });
    Object.defineProperty(o, "value", { get: () => o._v, set: (v) => { writes++; o._v = String(v); } });
    Object.defineProperty(o, "disabled", { get: () => o._d, set: (v) => { writes++; o._d = !!v; } });
    return o;
  };
  const els = [];
  for (const np of [false, true]) for (const c of ["js-cur", "js-seek", "js-dur", "js-next", "js-prev"]) els.push(el(c, np));
  const document = { querySelectorAll: (sel) => { queries++; return els.filter((e) => "." + e.cls === sel); } };
  const env = { S, document, remoteOn: () => false, shownLen: () => 200, shownPos: () => at, fmtDur: (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; },
    fill: () => {}, curTrack: () => S.pl.queue[S.pl.i], syncLyrics: () => {}, position: () => at, discordNow: () => {}, navigator: {} };
  const api = new Function(...Object.keys(env), body)(...Object.values(env));
  return { tick: (t) => { at = t; api.onTime(); }, counts: () => ({ queries, writes }), shown: () => els.map((e) => [e._t, e._v, e._d].join("|")).join(";") };
}
{
  const play = (src) => { const c = timeCode(src); for (let k = 0; k < 400; k++) c.tick(k * 0.25); return c; };   // (100 s, four a second)
  const now = play(NOW.p), n = now.counts();
  console.log(`  now: ${n.queries} whole-page queries and ${n.writes} writes for 400 timeupdates`);
  ok(n.queries <= 10, "the elements are found once, not on every timeupdate");
  if (haveOld) {
    const was = play(OLD.p), w = was.counts();
    console.log(`  before: ${w.queries} queries and ${w.writes} writes`);
    ok(w.queries >= 1600, "   (the code before made four on every one)");
    ok(was.shown() === now.shown(), "what's on screen at the end is the same as before");
    ok(n.writes < w.writes / 2, "...with fewer writes (only what changed)");
  }
}

later().then(() => {
  if (!haveOld) console.log("  (no rollback copies: the code before wasn't run)");
  console.log(fails ? `\n${fails} failed` : "\nall as they should be");
  process.exit(fails ? 1 : 0);
}, (e) => { console.log("FAIL " + e.stack); process.exit(1); });
