// Run offline.js with an IndexedDB stand-in and the Windows bridge.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "../static/offline.js"), "utf8");

function request(result, fails = false) {
  const r = { result, error: new Error("fixture read failed") };
  queueMicrotask(() => fails ? r.onerror() : r.onsuccess());
  return r;
}

async function exercise(failures) {
  const claims = [], removed = [];
  let reads = 0, listings = 0;
  // (1: a finished download. 2: a record made up for a file found there, which has no quality.)
  const records = [{ rk: "1", inApp: true, quality: "original", size: 1234 }, { rk: "2", inApp: true, quality: null, size: 99 }];
  const storage = {
    transaction: () => ({ objectStore: (name) => ({
      getAllKeys: () => request(name === "tracks" ? ["1", "2"] : []),
      getAll: () => name === "tracks" ? request(records, ++reads <= failures) : request([]),
      delete: (key) => { removed.push(key); return request(undefined); }
    }) })
  };
  const bridge = {
    saveTrack() {}, setDownloadLists() {},
    claimDownloads(json) { claims.push(JSON.parse(json)); },     // (as the Windows app 1.0.18 has it; later ones have none)
    savedTracks() { listings++; return '["1"]'; }
  };
  const context = {
    window: { StormAmpPC: bridge }, document: { addEventListener() {} }, addEventListener() {},
    indexedDB: { open: () => request(storage) }, clearTimeout() {}, setTimeout() {}
  };
  const offline = vm.runInNewContext(source + "\nOffline", context);
  await offline.init();
  assert.equal(reads, 2);
  if (failures === 1) {
    assert.deepEqual(claims, [["1"]]);
    assert.deepEqual(removed, ["2"]);
    assert.equal(listings, 1);
  } else {
    assert.deepEqual(claims, []);
    assert.deepEqual(removed, []);
    assert.equal(listings, 0);
  }
}

// the app since 1.0.19 has no such call: nothing is claimed, and the page takes the app's own list
async function newer() {
  const removed = [];
  const storage = { transaction: () => ({ objectStore: (name) => ({
    getAllKeys: () => request(name === "tracks" ? ["1", "2"] : []), getAll: () => request([]),
    delete: (key) => { removed.push(key); return request(undefined); } }) }) };
  const context = {
    window: { StormAmpPC: { saveTrack() {}, setDownloadLists() {}, savedTracks: () => '["1"]' } },
    document: { addEventListener() {} }, addEventListener() {}, indexedDB: { open: () => request(storage) }, clearTimeout() {}, setTimeout() {}
  };
  await vm.runInNewContext(source + "\nOffline", context).init();
  assert.deepEqual(removed, ["2"]);
}

// (review 5 Dec 2026) a file with no record here is only deleted if THIS address asked for it. Another address's
// downloads share the app's folder: they were deleted without a word after the first download at a new address
async function strays() {
  const deleted = [];
  const storage = { transaction: () => ({ objectStore: (name) => ({
    getAllKeys: () => request(name === "tracks" ? ["1"] : []), getAll: () => request([]),
    delete: () => request(undefined) }) }) };
  const kept = { "ppe.dlMine": '["8"]' };
  const context = {
    window: { StormAmpPC: { saveTrack() {}, setDownloadLists() {}, savedTracks: () => '["1","7","8"]', deleteTrack: (rk) => deleted.push(rk) } },
    localStorage: { getItem: (k) => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = String(v); } },
    document: { addEventListener() {} }, addEventListener() {}, indexedDB: { open: () => request(storage) }, clearTimeout() {}, setTimeout() {}
  };
  await vm.runInNewContext(source + "\nOffline", context).init();
  assert.deepEqual(deleted, ["8"]);                              // (7: another address's, left alone)
  assert.deepEqual(JSON.parse(kept["ppe.dlMine"]).sort(), ["1", "8"]);   // (the ones recorded here are this address's)
}

Promise.all([exercise(1), exercise(2), newer(), strays()]).then(() => console.log("Download migration checks passed"));
