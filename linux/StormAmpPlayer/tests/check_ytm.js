"use strict";
// YouTube Music uploads (check_player.js runs these): ytm.js against a stand-in helper (ytm-standin.js, under node),
// then, on Linux with helper/<arch>/stormamp-helper built (npm run helper), the real helper's ytm job: its first status, a look, signing
// out with nothing kept, Upload My File's refusals, an upload with no sign-in, and that it ends when the app does.
// No Google account and no network: the real helper is pointed at a stand-in StormAmp on 127.0.0.1.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 15000, what = "it") {
  const end = Date.now() + ms;
  for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); }
}

module.exports = async function ytm(check, tmp) {
  const { Ytm } = require("../src/ytm");
  const { helperPath } = require("../src/helper");

  await check("YouTube Music: no helper means no uploads offered, and every call refused", async () => {
    const y = new Ytm({ exe: path.join(tmp, "nothing-here"), dataDir: tmp, base: () => "", cookie: async () => null, web: () => "", confirm: async () => false });
    assert.strictEqual(y.available, false);
    assert.strictEqual(JSON.parse(y.status()).signedIn, false);
    assert.throws(() => y.signIn(), /aren't in this copy/);
    y.close();
  });

  await check("YouTube Music: ytm.js and a stand-in helper", async () => {
    const dir = path.join(tmp, "ytm-standin"); fs.mkdirSync(dir, { recursive: true });
    const logf = path.join(dir, "standin.log");
    const lines = () => (fs.existsSync(logf) ? fs.readFileSync(logf, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
    let cookie = "ppe=one", asked = [];
    const seen = [];
    const y = new Ytm({ exe: process.execPath, args: [path.join(__dirname, "ytm-standin.js")], dataDir: dir,
      base: () => "http://10.0.0.5:8775", cookie: async () => cookie, web: () => "https://music.example",
      confirm: async (to) => { asked.push(to); return true; } });
    y.on("changed", (j) => seen.push(JSON.parse(j)));
    assert.strictEqual(y.available, true);
    await until(() => seen.length > 0, 10000, "the first status");
    assert.strictEqual(seen[0].browser, "Chromium");
    // the address and cookie go first, before anything is asked
    await until(() => lines().some((m) => m.set), 10000, "the address sent");
    assert.deepStrictEqual(lines().find((m) => m.set).set, { base: "http://10.0.0.5:8775", web: "https://music.example", cookie: "ppe=one" });
    // looking asks the helper and answers at once with what it last said
    y.status();
    await until(() => JSON.parse(y.status()).note === "looked", 5000, "the look");
    // an op is sent after a changed cookie
    cookie = "ppe=two";
    y.upload();
    await until(() => y.running, 5000, "running");
    const ls = lines();
    const iSet = ls.findIndex((m) => m.set && m.set.cookie === "ppe=two"), iUp = ls.findIndex((m) => m.op === "upload");
    assert.ok(iSet >= 0 && iSet < iUp, "the new cookie went before the upload");
    // Upload My File: refused while going, and never "all of them"
    assert.throws(() => y.uploadSongs('["1"]'), /going already/);
    y.cancel();
    await until(() => !y.running, 5000, "stopped");
    assert.throws(() => y.uploadSongs('["abc", ""]'), /No song/);
    assert.throws(() => y.uploadSongs("not json"), /No song/);
    y.uploadSongs('["12", "x", 34]');
    await until(() => lines().some((m) => m.op === "uploadSongs"), 5000, "uploadSongs");
    assert.deepStrictEqual(lines().find((m) => m.op === "uploadSongs").songs, ["12", "34"]);
    // the app's question before a sign-in leaves, answered back by its number
    y.moveToServer();
    await until(() => JSON.parse(y.status()).move === "done", 5000, "the hand-over answered");
    assert.deepStrictEqual(asked, ["https://music.example"]);
    assert.ok(lines().some((m) => m.answer === 7 && m.yes === true));
    // stopped unexpectedly: said so, and started again
    const first = y.child;
    first.kill();
    await until(() => /stopped unexpectedly/.test(JSON.parse(y.status()).note || ""), 5000, "said it stopped");
    await until(() => y.child && y.child !== first && JSON.parse(y.json).browser === "Chromium", 10000, "started again");
    // closing: stdin ends, and the helper with it
    const c = y.child;
    y.close();
    await until(() => c.exitCode !== null, 5000, "the helper ending");
    assert.ok(lines().some((m) => m.ended));
    assert.throws(() => y.signIn(), /starting again/);
  });

  const exe = helperPath("", false);
  if (process.platform !== "linux" || !fs.existsSync(exe)) {
    console.log(`  (skipped the real helper: ${process.platform !== "linux" ? "Linux only" : "not built - npm run helper"})`);
    return;
  }

  await check("YouTube Music: the real helper (stormamp-helper ytm)", async () => {
    // a stand-in StormAmp: nothing waiting, and the relay told this person doesn't sync this way (409)
    const hits = [];
    const srv = http.createServer((q, r) => {
      hits.push(q.method + " " + q.url + " " + (q.headers.cookie || "") + " " + (q.headers["x-ppe"] || ""));
      if (q.url.startsWith("/api/ytm/relay/")) { r.writeHead(409); r.end("{}"); return; }
      r.writeHead(200, { "Content-Type": "application/json" }); r.end('{"songs":[]}');
    });
    await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
    const base = "http://127.0.0.1:" + srv.address().port;
    const dir = path.join(tmp, "ytm-real"); fs.mkdirSync(dir, { recursive: true });
    const home = path.join(tmp, "ytm-home");          // (the sign-in store: never the real ~/.local/share/stormamp)
    const was = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = home;
    const seen = [];
    const y = new Ytm({ exe, dataDir: dir, base: () => base, cookie: async () => "ppe=test", web: () => base, confirm: async () => false });
    process.env.XDG_DATA_HOME = was === undefined ? "" : was;
    if (was === undefined) delete process.env.XDG_DATA_HOME;
    y.on("changed", (j) => seen.push(JSON.parse(j)));
    try {
      await until(() => seen.length > 0, 20000, "the helper's first status");
      const s = seen[0];
      for (const k of ["signedIn", "account", "kept", "browser", "running", "note", "move", "error", "run", "relay"]) assert.ok(k in s, "status has " + k);
      assert.strictEqual(s.signedIn, false);
      assert.ok(/not encrypted/.test(s.kept) || s.kept === "" || typeof s.kept === "string");
      y.status();
      await sleep(300);
      y.signOut();
      await until(() => seen.length >= 2, 5000, "an answer to sign out");
      assert.throws(() => y.uploadSongs("[]"), /No song/);
      y.upload();
      await until(() => seen.some((x) => x.note && x.note !== "" && !x.running) && seen.length >= 4, 15000, "the upload refused");
      const last = seen[seen.length - 1];
      assert.strictEqual(last.running, false);
      assert.ok(last.note.length > 0, "it says why: " + JSON.stringify(last));
      assert.ok(!fs.existsSync(path.join(home, "stormamp")) || fs.readdirSync(path.join(home, "stormamp")).length === 0, "nothing kept");
      console.log("    upload with no sign-in said: " + last.note);
      const c = y.child;
      y.close();
      await until(() => c.exitCode !== null || c.signalCode !== null, 5000, "the helper ending with the app");
    } finally {
      y.close();
      srv.close();
    }
  });
};
