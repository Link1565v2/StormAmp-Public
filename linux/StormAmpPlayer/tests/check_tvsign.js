"use strict";
// The Samsung TV app installer (tvsign.js) against a stand-in helper (tvsign-standin.js, under node), and the bridge
// leaving it out without the helper. Plain Node, any computer:
//   node tests/check_tvsign.js
// The real work (signing, TVs, the relay) is tvsign/'s, checked by tvsign/selftest; the real helper's tvsign job is
// tried on Linux by hand (tvsign/README.md).
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 15000, what = "it") {
  const end = Date.now() + ms;
  for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); }
}

let n = 0;
async function check(name, fn) {
  try { await fn(); n++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n     ", e && e.stack || e); process.exitCode = 1; }
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sa-tvsign-check-"));
  const { TvSign } = require("../src/tvsign");
  const { makeBridge } = require("../src/bridge");

  await check("tvsign: tvsign.js and a stand-in helper", async () => {
    const dir = path.join(tmp, "standin"); fs.mkdirSync(dir, { recursive: true });
    const logf = path.join(dir, "standin.log");
    const lines = () => (fs.existsSync(logf) ? fs.readFileSync(logf, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
    const told = [];
    const t = new TvSign({ exe: process.execPath, args: [path.join(__dirname, "tvsign-standin.js")], dataDir: dir,
      base: () => "http://192.168.1.5:8775", cookie: async () => "ppe=one", tell: (fn, id, json) => told.push([fn, id, JSON.parse(json)]) });
    const seen = [];
    t.on("changed", (j) => seen.push(JSON.parse(j)));
    assert.strictEqual(t.available, true);
    assert.ok(t.child, "started with the app, not at the first call (automatic updates and the relay need it)");
    await until(() => seen.length > 0, 10000, "the first state");
    assert.strictEqual(JSON.parse(t.state()).where, "app");
    // the server's address and the cookie, before any call
    await until(() => lines().some((m) => m.set), 10000, "set");
    assert.deepStrictEqual(lines().find((m) => m.set).set, { base: "http://192.168.1.5:8775", web: "", cookie: "ppe=one" });
    // calls answered by ppeTvDone with the call's own id, whatever order the helper answers in
    t.call(41, "addtv", JSON.stringify({ host: "192.168.1.40", name: "" }));
    t.call(42, "addtv", JSON.stringify({ host: "a b" }));
    t.call(43, "certs", "{}");
    await until(() => told.length === 3, 10000, "three answers");
    const by = Object.fromEntries(told.map(([fn, id, r]) => [id, [fn, r]]));
    assert.ok(told.every(([fn]) => fn === "ppeTvDone"));
    assert.strictEqual(by[41][1].tvs[0].host, "192.168.1.40");
    assert.match(by[42][1].error, /address/);
    assert.strictEqual(by[43][1].found[0].name, "TVs");
    assert.strictEqual(JSON.parse(t.state()).tvs.length, 1, "the state as last sent");
    assert.ok(seen.some((s) => s.tvs && s.tvs.length === 1), "every change to the page (ppeTv)");
    const sent = lines().filter((m) => Number.isInteger(m.call));
    assert.deepStrictEqual(sent.map((m) => m.action), ["addtv", "addtv", "certs"]);
    assert.ok(sent.every((m) => !("op" in m)), "calls sent as {call, action, args}");
    // something the app doesn't do: refused here, never sent
    t.call(44, "rm -rf", "{}");
    await until(() => told.length === 4, 5000, "the refusal");
    assert.match(told[3][2].error, /isn't something/);
    assert.ok(!lines().some((m) => m.action === "rm -rf"));
    // nonsense arguments: sent as {}
    t.call(45, "check", "[1,2");
    await until(() => told.length === 5, 5000, "check");
    assert.deepStrictEqual(lines().find((m) => m.call && m.action === "check").args, {});
    const c = t.child;
    t.close();
    await until(() => c.exitCode !== null, 5000, "the helper ending");
    assert.ok(lines().some((m) => m.ended));
  });

  await check("tvsign: a helper that stops answers the calls waiting, with why", async () => {
    const dir = path.join(tmp, "standin2"); fs.mkdirSync(dir, { recursive: true });
    const told = [];
    const t = new TvSign({ exe: process.execPath, args: [path.join(__dirname, "tvsign-standin.js")], dataDir: dir,
      base: () => "", cookie: async () => null, tell: (fn, id, json) => told.push([fn, id, JSON.parse(json)]) });
    await until(() => t.child, 5000, "start");
    await sleep(200);
    t.calls.set(99, (r) => told.push(["ppeTvDone", 99, JSON.parse(r)]));   // (a call still waiting when it stops)
    t.send({ call: 1, action: "die", args: {} });
    await until(() => told.length === 1, 5000, "the waiting call answered");
    assert.match(told[0][2].error, /stopped unexpectedly/);
    t.close();
  });

  await check("tvsign: without the helper, the page gets no tv calls (so it doesn't offer the installer)", async () => {
    const fake = (tv) => ({ set: {}, downloads: {}, music: {}, rip: { available: false }, ytm: { available: false }, ...(tv ? { tvsign: { available: true } } : {}) });
    const without = makeBridge(fake(false)), withIt = makeBridge(fake(true));
    assert.deepStrictEqual(Object.keys(without.sync).filter((k) => k.startsWith("tv")), []);
    for (const k of ["tvSign", "tvState", "tvCall"]) assert.ok(k in withIt.sync, k);
    assert.strictEqual(withIt.sync.tvSign(), true);
  });

  await check("tvsign: the same calls as the Windows app's Bridge.cs", async () => {
    const cs = fs.readFileSync(path.join(__dirname, "..", "..", "..", "windows", "StormAmpPlayer", "Bridge.cs"), "utf8");
    for (const k of ["tvSign", "tvState", "tvCall"]) assert.ok(new RegExp(`public \\w+ ${k}\\(`).test(cs), k + " in Bridge.cs");
  });

  console.log(`\n${n} checks passed`);
})();
