// tests/check_ahead_cap.py runs this. The iPhone reloading itself (2026-12-03): "Sultans of Swing", 228 MB of Apple
// Lossless, was kept ahead, held in the page twice over (the download, then its ArrayBuffer) and written as one value;
// Safari's storage gave out ("An internal error was encountered in the Indexed Database server") and the same song was
// tried again every 30-60 s until Safari closed the page (server.log, 13:58-14:07).
//
// The real offline.js, run as an iPhone's Home Screen app with an IndexedDB and fetch stand-in:
//   <raw-pieces>: a song is written in 8 MB pieces as it comes (no write bigger than a piece, no whole copy in the page),
//     plays back byte for byte, an older copy kept whole still plays, an older Blob copy is moved over in pieces, a
//     download cut off part way leaves no pieces and no record, and pieces with no record are cleared at start;
//   <ahead-cap>: a song over AHEAD_MAX_APPLE (400 MB) isn't read, stored or tried again; one whose storing breaks the
//     storage isn't tried again on that page;
//   and an Android/desktop browser keeps a big song as before (one Blob).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "../static/offline.js"), "utf8");

let fails = 0;
const ok = (cond, what) => { if (cond) console.log(`  ok   ${what}`); else { fails++; console.log(`  FAIL ${what}`); } };
const tick = () => new Promise((r) => setImmediate(r));
const MB = 1048576;

// a song's bytes: byte i is (i * 7 + seed) & 255, made in 1 MB chunks as it's read (never all at once)
const byteAt = (i, seed) => (i * 7 + seed) & 255;
function chunk(from, n, seed) { const c = new Uint8Array(n); for (let k = 0; k < n; k++) c[k] = byteAt(from + k, seed); return c; }

function run(ua, songs, opt = {}) {
  const w = { fetched: [], read: [], cancelled: [], puts: [], biggestPut: 0, timers: [], logs: [] };
  const dbs = { tracks: new Map(), ahead: new Map(), raw: new Map(), lists: new Map(), art: new Map(), plays: new Map(), kept: new Map(), ebooks: new Map(), places: new Map(), queue: new Map() };
  if (opt.seed) opt.seed(dbs);
  const req = (fn) => { const r = {}; setImmediate(() => { try { r.result = fn(); r.onsuccess && r.onsuccess(); } catch (e) { r.error = e; r.onerror && r.onerror(); } }); return r; };
  const unknown = () => { const e = new Error("An internal error was encountered in the Indexed Database server"); e.name = "UnknownError"; return e; };
  const inRange = (k, q) => (q && q.lo !== undefined ? k >= q.lo && k <= q.hi : k === q);
  const keyOf = (name, v) => (name === "raw" ? v.key : v.rk);
  const store = (name) => ({
    put: (v) => req(() => {
      if (opt.brokenPut && opt.brokenPut(name, v)) throw unknown();
      const n = v.buf ? v.buf.byteLength : 0;
      w.biggestPut = Math.max(w.biggestPut, n);
      w.puts.push([name, keyOf(name, v), n]);
      dbs[name].set(keyOf(name, v), v);
    }),
    get: (k) => req(() => dbs[name].get(k)),
    delete: (q) => req(() => { for (const k of [...dbs[name].keys()]) if (inRange(k, q)) dbs[name].delete(k); }),
    getAll: () => req(() => [...dbs[name].values()]),
    getAllKeys: () => req(() => [...dbs[name].keys()].sort()),
  });
  const db = { transaction: (name) => ({ objectStore: () => store(name) }), close() {} };
  const ctx = {
    console, Promise, Set, Map, Math, Date, JSON, Blob, DOMException, AbortController, Error, TypeError, Uint8Array, ArrayBuffer, String, Symbol,
    navigator: { userAgent: ua, platform: "iPhone", maxTouchPoints: 5, standalone: true, onLine: true },
    matchMedia: () => ({ matches: true }), localStorage: { getItem: () => "", setItem() {} },
    document: { addEventListener() {} }, addEventListener() {}, performance: { now: () => 0 },
    URL: { createObjectURL: (b) => { w.lastUrlBlob = b; return "blob:x"; } },
    IDBKeyRange: { bound: (lo, hi) => ({ lo, hi }) },
    setTimeout: (f, ms) => { if (ms >= 1000) { w.timers.push(f); return 1; } return setImmediate(f); }, clearTimeout() {},
    indexedDB: { open: () => { const r = {}; setImmediate(() => { r.result = db; r.onsuccess(); }); return r; } },
    origQuery: () => "alac=1", mp3Query: () => "", api: async () => ({}), lyricsUrl: () => "", toast() {}, S: { offline: false },
    dlog: (s) => w.logs.push(s),
    fetch: async (url) => {
      const rk = url.match(/stream\/(\w+)/)[1], s = songs[rk];
      w.fetched.push(rk);
      let at = 0;
      const cut = s.cutAt || s.size;
      return { ok: true, status: 200, headers: { get: (h) => (h === "content-length" ? String(s.size) : h === "content-type" ? "audio/mp4" : null) },
        body: {
          cancel: async () => { w.cancelled.push(rk); },
          getReader: () => ({
            read: async () => {
              if (at >= cut) { if (s.cutAt) { const e = new TypeError("Load failed"); throw e; } return { done: true }; }
              const n = Math.min(MB + 13, cut - at), c = s.zeros ? new Uint8Array(n) : chunk(at, n, s.seed || 0); at += n;   // (zeros: quick, for size alone)    // (odd-sized chunks: pieces cross them)
              if (at === n) w.read.push(rk);
              return { done: false, value: c };
            },
            releaseLock() {},
          }),
        },
        blob: async () => { w.read.push(rk); return new Blob([chunk(0, Math.min(s.size, 4 * MB), s.seed || 0)], { type: "audio/mp4" }); } };
    },
  };
  ctx.window = ctx;
  const Offline = vm.runInNewContext(source + "\nOffline", ctx);
  return { w, dbs, Offline };
}
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const settle = async (n = 400) => { for (let i = 0; i < n; i++) await tick(); };
const T = (rk) => ({ ratingKey: rk, title: rk });
async function sameBytes(blob, size, seed) {
  if (!blob || blob.size !== size) return false;
  const b = new Uint8Array(await blob.arrayBuffer());
  for (let i = 0; i < size; i += 4099) if (b[i] !== byteAt(i, seed)) return false;
  return b[size - 1] === byteAt(size - 1, seed);
}
const pieceKeys = (dbs, prefix) => [...dbs.raw.keys()].filter((k) => k.startsWith(prefix + "#")).sort();

(async () => {
  // 1. the iPhone: a 228 MB song (Sultans of Swing's size) now kept ahead, in pieces
  {
    const size = 228392845;
    const { w, dbs, Offline } = run(IPHONE, { sos: { size, zeros: true } });
    Offline.ahead([T("cur"), T("sos")], "original", true);
    await settle(3000);
    const rec = dbs.ahead.get("sos"), keys = pieceKeys(dbs, "ahead:sos");
    ok(rec && rec.raw && rec.pieces === Math.ceil(size / (8 * MB)) && rec.size === size, `iPhone: the 228 MB song is kept ahead, its record saying ${rec && rec.pieces} pieces`);
    ok(keys.length === rec?.pieces && keys[0] === "ahead:sos#0000", `iPhone: its pieces are stored as ahead:sos#0000... (${keys.length})`);
    ok(w.biggestPut <= 8 * MB, `iPhone: no write bigger than a piece (biggest ${(w.biggestPut / MB).toFixed(1)} MB)`);
    ok(!dbs.raw.has("ahead:sos"), "iPhone: nothing kept whole");
  }
  // 2. the iPhone: played back byte for byte (20 MB: three pieces, the last short)
  {
    const size = 20 * MB + 12345;
    const { dbs, Offline } = run(IPHONE, { s20: { size, seed: 9 } });
    Offline.ahead([T("cur"), T("s20")], "original", true);
    await settle(1000);
    ok(dbs.ahead.get("s20")?.pieces === 3, "iPhone: a 20 MB song is three pieces");
    ok(await sameBytes(await Offline.blob("s20"), size, 9), "iPhone: its sound read back is the same, byte for byte");
    ok((await Offline.url("s20")) === "blob:x", "iPhone: it plays (a URL to it in memory)");
  }
  // 3. a copy kept whole before still plays; an older Blob copy is moved over in pieces when it's played
  {
    const whole = chunk(0, 3 * MB, 5), old = new Blob([chunk(0, 9 * MB, 6)], { type: "audio/mp4" });
    const { dbs, Offline } = run(IPHONE, {}, { seed: (d) => {
      d.ahead.set("w", { rk: "w", raw: true, type: "audio/mp4", size: whole.length, srv: "" });
      d.raw.set("ahead:w", { key: "ahead:w", buf: whole.buffer });
      d.ahead.set("b", { rk: "b", blob: old, type: "audio/mp4", size: old.size, srv: "" });
    } });
    await Offline.init();
    ok(await sameBytes(await Offline.blob("w"), whole.length, 5), "an older copy kept whole still reads back the same");
    ok((await Offline.url("b")) === "blob:x", "an older Blob copy plays");
    await settle(400);
    ok(dbs.ahead.get("b")?.pieces === 2 && !dbs.ahead.get("b").blob && pieceKeys(dbs, "ahead:b").length === 2, "an older Blob copy is moved over to two pieces");
    ok(await sameBytes(await Offline.blob("b"), 9 * MB, 6), "and reads back the same from them");
  }
  // 4. a download cut off part way: no pieces left, no record
  {
    const { dbs, Offline } = run(IPHONE, { cut: { size: 30 * MB, cutAt: 17 * MB, seed: 1 } });
    Offline.ahead([T("cur"), T("cut")], "original", true);
    await settle(1000);
    ok(!dbs.ahead.has("cut") && pieceKeys(dbs, "ahead:cut").length === 0, `a song cut off part way leaves no record and no pieces (${pieceKeys(dbs, "ahead:cut").length} left)`);
  }
  // 5. pieces with no record (a page closed part way) cleared at start; a kept song's pieces left alone
  {
    const { dbs, Offline } = run(IPHONE, {}, { seed: (d) => {
      d.ahead.set("k", { rk: "k", raw: true, pieces: 1, type: "audio/mp4", size: 10, srv: "" });
      d.raw.set("ahead:k#0000", { key: "ahead:k#0000", buf: new ArrayBuffer(10) });
      d.raw.set("ahead:gone#0000", { key: "ahead:gone#0000", buf: new ArrayBuffer(10) });
      d.raw.set("ahead:gone#0001", { key: "ahead:gone#0001", buf: new ArrayBuffer(10) });
    } });
    await Offline.init();
    await settle(100);
    ok(dbs.raw.has("ahead:k#0000") && !dbs.raw.has("ahead:gone#0000") && !dbs.raw.has("ahead:gone#0001"), "pieces with no record are cleared at start, a kept song's left");
  }
  // 6. <ahead-cap>: a 500 MB song isn't read, stored or tried again; a 30 MB one after it still is
  {
    const { w, dbs, Offline } = run(IPHONE, { huge: { size: 500e6 }, small: { size: 30 * MB } });
    Offline.ahead([T("cur"), T("huge"), T("small")], "original", true);
    await settle(1500);
    ok(w.fetched.includes("huge") && !w.read.includes("huge") && w.cancelled.includes("huge"), "iPhone: a 500 MB song kept ahead is asked for, its body let go unread");
    ok(!dbs.ahead.has("huge") && pieceKeys(dbs, "ahead:huge").length === 0, "iPhone: nothing of the 500 MB song stored");
    ok(dbs.ahead.get("small")?.pieces === 4, "iPhone: the 30 MB song after it is still kept ahead");
    const before = w.fetched.length;
    for (const f of w.timers.splice(0)) f();
    Offline.ahead([T("cur2"), T("huge"), T("small")], "original", true);
    await settle(300);
    ok(w.fetched.slice(before).indexOf("huge") < 0, "iPhone: the too-big song isn't asked for again on that page");
  }
  // 7. the storage giving out on a piece: not tried again on that page, its pieces let go
  {
    let breaks = 0;
    const { w, dbs, Offline } = run(IPHONE, { sos: { size: 40 * MB, seed: 2 } }, { brokenPut: (name, v) => name === "raw" && v.key === "ahead:sos#0002" && ++breaks });
    Offline.ahead([T("cur"), T("sos")], "original", true);
    await settle(1500);
    ok(breaks === 1, "iPhone: the storage gave out on its third piece");
    for (const f of w.timers.splice(0)) f();
    Offline.ahead([T("cur2"), T("sos")], "original", true);
    await settle(1500);
    ok(breaks === 1 && w.fetched.filter((k) => k === "sos").length === 1, `iPhone: not fetched and stored again after the storage gave out (fetched ${w.fetched.filter((k) => k === "sos").length}x)`);
    ok(!dbs.ahead.has("sos"), "iPhone: no record for it");
  }
  // 8. Android Chrome: a big one is kept as before, one Blob, no pieces
  {
    const { w, dbs, Offline } = run(ANDROID, { big: { size: 4 * MB } });
    Offline.ahead([T("cur"), T("big")], "original", true);
    await settle(300);
    const rec = dbs.ahead.get("big");
    ok(w.read.includes("big") && rec && rec.blob && !rec.raw && dbs.raw.size === 0, "Android: kept ahead as one Blob, as before");
  }
  console.log(fails ? `${fails} FAILED` : "ahead cap and raw piece checks passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL " + (e.stack || e)); process.exit(1); });
