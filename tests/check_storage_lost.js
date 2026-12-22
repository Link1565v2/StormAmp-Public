// The iPhone's storage giving out mid-song (2026-11-24, "Sometimes" by Grey Daze). The log of it
// (the server's log, <data folder>\logs\server.log, phone clock):
//   16:23:23 playing: cur "Sometimes" t=0.0 buf=207 rs=4 ... copy          (from its copy on the phone)
//   16:23:54 ahead fetch failed: "Miss the Misery": UnknownError: An internal error was encountered in the Indexed Database server
//   16:24:15 pause t=51.0 / 16:24:17 play / 16:24:27 seekTo(0.0) / 16:24:34 seekTo(0.0)   (silent: by hand, no help)
//   16:25:22 ahead fetch failed: "Miss the Misery": InvalidStateError: ... The database connection is closing.
// The clock ran on with no sound until a stream was played instead. That the silence came from the
// storage giving out is the likely cause, not a proven one: only the real iPhone can show it.
//
// Checks, through the real code cut out of offline.js (<storage-lost>) and player.js (<copy-lost>), with a
// fake IndexedDB and fake decks: the storage is opened again after it gives out (before, every call failed
// until the page was reloaded), player.js is told once, and the copy playing then is streamed from where it
// is (read afresh offline), a paused one once it plays, a readied next one once it's reached.
//
// Run by tests/run_all.py. Node only, no browser.
"use strict";
const fs = require("fs");
const path = require("path");

const cut = (file, a, b) => {
  const src = fs.readFileSync(path.join(__dirname, "..", "static", file), "utf8");
  const from = src.indexOf(a), to = src.indexOf(b);
  if (from < 0 || to < from) throw new Error(`${a} isn't in ${file} any more`);
  return { src, block: src.slice(from, to) };
};
const off = cut("offline.js", "// <storage-lost>", "// </storage-lost>");
if (!/onLost: \(f\) => lostFns\.push\(f\)/.test(off.src)) throw new Error("Offline.onLost isn't offered any more");
if (!/catch \(e\) \{\s*if \(brokeDb\(e\)\) storageLost\(e\.name\);/.test(off.src)) throw new Error("the ahead fetch doesn't tell storageLost any more");
const ply = cut("player.js", "const isBlobCopy", "// </copy-lost>");

let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log(`  FAIL ${what}`); } else console.log(`  ok   ${what}`); };
const tick = () => new Promise((r) => setImmediate(r));

// ---------------------------------------------------------------- offline.js, a fake IndexedDB
function fakeIdb() {
  const w = { opens: 0, dbs: [], broken: false, closing: false };
  const request = (fn) => {
    const r = {};
    setImmediate(() => {
      if (w.broken) { r.error = new DOMException("An internal error was encountered in the Indexed Database server", "UnknownError"); r.onerror?.(); }
      else { r.result = fn(); r.onsuccess?.(); }
    });
    return r;
  };
  w.indexedDB = {
    open() {
      w.opens++;
      const d = { closed: false, close() { this.closed = true; },
        transaction(name) {
          if (this.closed || (w.closing && this === w.dbs[0]))
            throw new DOMException("Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing.", "InvalidStateError");
          return { objectStore: () => ({ get: (k) => request(() => ({ k, from: name })), put: () => request(() => 1),
            delete: () => request(() => undefined), getAll: () => request(() => []), getAllKeys: () => request(() => []) }) };
        } };
      w.dbs.push(d);
      const r = {};
      setImmediate(() => { r.result = d; r.onsuccess?.(); });
      return r;
    },
  };
  return w;
}
function loadOffline(w) {
  const logs = [];
  const f = new Function("indexedDB", "dlog", "DOMException",
    `let dbp = null;\n${off.block}\nreturn { db, get, put, onLost: (f) => lostFns.push(f), storageLost };`);
  return { api: f(w.indexedDB, (s) => logs.push(s), DOMException), logs };
}

async function offlineChecks() {
  console.log("offline.js: the storage opened again after it gives out");
  {
    const w = fakeIdb(), { api, logs } = loadOffline(w);
    let told = 0; api.onLost(() => told++);
    ok((await api.get("tracks", "1"))?.k === "1", "reads before it gives out");
    w.broken = true;                                   // 16:23:54: the internal error
    let e1 = null; try { await api.put("raw", {}); } catch (e) { e1 = e; }
    ok(e1?.name === "UnknownError", "the write that met it fails as before (the song's left to stream)");
    ok(told === 1, "player.js is told");
    ok(logs.some((s) => /storage given out \(UnknownError\)/.test(s)), "and the log says so");
    w.broken = false; w.closing = true;                // the old connection: "closing" for ever
    ok((await api.get("tracks", "2"))?.k === "2", "the next read works: a new connection");
    ok(w.opens === 2, "opened exactly once more");
    ok(w.dbs[0].closed, "the old connection is closed");
  }
  {
    const w = fakeIdb(), { api } = loadOffline(w);
    let told = 0; api.onLost(() => told++);
    await api.get("tracks", "1");
    w.closing = true;                                  // 16:25:22: "The database connection is closing"
    ok((await api.get("tracks", "3"))?.k === "3", "a connection that's closing: opened afresh and the read still works");
    ok(told === 1 && w.opens === 2, "told once, opened once more");
  }
  {
    const w = fakeIdb(), { api } = loadOffline(w);
    let told = 0; api.onLost(() => told++);
    await api.get("tracks", "1");
    w.dbs[0].onclose();                                // closed by the browser
    ok(told === 1, "closed by the browser: told");
    ok((await api.get("tracks", "4"))?.k === "4" && w.opens === 2, "and opened again next time");
    w.dbs[1].onclose();                                // again within 10 s
    ok(told === 1, "told at most once in 10 s");
    w.dbs[0].onclose();                                // an old connection's close: not news
    ok(told === 1, "an old connection's close is left alone");
  }
}

// ---------------------------------------------------------------- player.js, fake decks
function loadPlayer({ apple = true, offline = false } = {}) {
  const logs = [], rereads = [];
  let lostFn = null;
  const mk = (blob, t) => ({ blob, rereads: 0, rereading: false, el: { paused: false, currentTime: t, duration: 206.7, buffered: { length: 0 } } });
  const decks = [mk("blob:sometimes", 30.7), mk("blob:aoe", 0)];
  const w = { decks, D: decks[0], mvOwn: null };
  const S = { offline };
  const f = new Function("APPLE", "Offline", "decks", "w", "S", "dlog", "diagDeck", "rereadCopy", "setInterval", "REREADS",
    `const D_ = () => w.D;\n${ply.block.replace(/\bD\b/g, "w.D").replace(/\bmvOwn\b/g, "w.mvOwn")}\nreturn { lostWatch };`);
  const p = f(apple, { onLost: (fn) => { lostFn = fn; } }, decks, w, S, (s) => logs.push(s), () => "",
    (dk, at) => rereads.push({ dk, at, streamed: dk.rereads >= 3 }), () => 0, 3);
  return { ...p, w, decks, logs, rereads, lost: () => lostFn && lostFn("UnknownError"), hasFn: () => !!lostFn };
}

function playerChecks() {
  console.log("player.js: the copies playing when it gave out");
  {
    const p = loadPlayer();
    p.lost();                                          // 16:23:54, "Sometimes" playing at 30.7
    ok(p.rereads.length === 1 && p.rereads[0].dk === p.decks[0], "the song playing is played from elsewhere at once");
    ok(p.rereads[0]?.at === 30.7, "from where it was (30.7 s), not from the start");
    ok(p.rereads[0]?.streamed, "streamed (online), not the same copy read again");
    ok(p.logs.some((s) => /storage gave out: 2 copies/.test(s)) && p.logs.some((s) => /streaming it from 30\.7/.test(s)), "the log says so");
    p.w.D.blob = "blob:sometimes-stream"; p.lostWatch();
    ok(p.rereads.length === 1, "only once");
    // the readied next song's copy is from before too: when it's reached and playing
    p.w.D = p.decks[1]; p.decks[1].el.currentTime = 0.4; p.lostWatch();
    ok(p.rereads.length === 2 && p.rereads[1].dk === p.decks[1] && p.rereads[1].streamed, "the next song readied before it gave out: streamed once it's playing");
    // a copy made afterwards is left alone
    p.decks[0].blob = "blob:new"; p.w.D = p.decks[0]; p.lostWatch();
    ok(p.rereads.length === 2, "a copy made since is left alone");
  }
  {
    const p = loadPlayer();
    p.decks[0].el.paused = true;
    p.lost();
    ok(p.rereads.length === 0, "paused: not started by this");
    p.lostWatch();
    ok(p.rereads.length === 0, "still paused: still left");
    p.decks[0].el.paused = false; p.lostWatch();
    ok(p.rereads.length === 1 && p.rereads[0].streamed, "pressed play: streamed from there");
  }
  {
    const p = loadPlayer({ offline: true });
    p.lost();
    ok(p.rereads.length === 1 && !p.rereads[0].streamed, "offline: the copy read afresh (nothing to stream)");
  }
  {
    const p = loadPlayer();
    p.decks[0].blob = null; p.decks[1].blob = null;     // streaming already
    p.lost();
    ok(p.rereads.length === 0, "a stream is left alone");
  }
  {
    const p = loadPlayer();
    p.w.mvOwn = {}; p.lost();
    ok(p.rereads.length === 0, "a music video playing: left alone");
  }
  {
    const p = loadPlayer({ apple: false });
    ok(!p.hasFn(), "not an iPhone or iPad: nothing changed there");
  }
}

// ---------------------------------------------------------------- player.js, what started a song (diag log)
function callerChecks() {
  console.log("player.js: the log says what started a song");
  const c = cut("player.js", "function diagCallers()", "async function loadCurrent()");
  if (!/dlog\(`load "\$\{diagName\(t\)\.slice\(0, 30\)\}" \(\$\{S\.pl\.i \+ 1\} of \$\{S\.pl\.queue\.length\}\) asked by \$\{diagCallers\(\)\}`\)/.test(c.src))
    throw new Error("loadCurrent doesn't log what asked for it any more");
  const run = (stack) => new Function("Error", `${c.block}\nreturn diagCallers();`)(function () { this.stack = stack; });
  // Safari's (the iPhone's) form: name@address:line:col, an unnamed one just @address
  const safari = "diagCallers@https://x/player.js?v=1:450:20\nloadCurrent@https://x/player.js?v=1:460:3\n" +
    "@https://x/player.js?v=1:2103:3\nqueueTap@https://x/player.js?v=1:2090:5\ndispatch@https://x/app.js:10:1";
  ok(run(safari) === "line 2103 < queueTap < dispatch", `Safari's form: ${run(safari)}`);
  const v8 = "Error\n    at diagCallers (file:///p.js:450:20)\n    at loadCurrent (file:///p.js:460:3)\n" +
    "    at HTMLUListElement.<anonymous> (file:///p.js:2103:3)\n    at file:///p.js:9:9";
  ok(run(v8) === "HTMLUListElement.<anonymous> < line 9", `Chrome's form: ${run(v8)}`);
  ok(!/https?:|file:/.test(run(safari) + run(v8)), "no addresses in it");
  ok(run(undefined) === "?", "no stack: ?");
}

(async () => {
  await offlineChecks();
  playerChecks();
  callerChecks();
  if (fails) { console.log(`\n${fails} check(s) failed`); process.exit(1); }
  console.log("\nall checks passed");
})().catch((e) => { console.log(`  FAIL ${e.stack || e}`); process.exit(1); });
