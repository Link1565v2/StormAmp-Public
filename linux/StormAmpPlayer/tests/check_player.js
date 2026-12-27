"use strict";
// Checks of the Linux player's parts that run without Electron (plain Node 20+):
//   node tests/check_player.js
// Settings and Saved Servers, address checks, update signatures and versions, /__pc/ file answers by range, the home
// address's proof, resumed downloads; then check_more.js (phase 2: downloads to a folder, tags, Music on This PC, PC
// playlists, Discord, covers, Thunderstorm's pictures), check_ytm.js (YouTube Music uploads) and check_rip.js (Rip CD). Everything in a throwaway folder (STORMAMP_PLAYER_DATA) and on 127.0.0.1.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sa-player-check-"));
process.env.STORMAMP_PLAYER_DATA = path.join(tmp, "data");

const { Settings } = require("../src/settings");
const { clean, publicHttp } = require("../src/address");
const { signed, cmp } = require("../src/updater");
const { fileResponse } = require("../src/files");
const { Home } = require("../src/home");
const { ServerApi } = require("../src/serverapi");

let n = 0;
async function check(name, fn) {
  try { await fn(); n++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n     ", e && e.stack || e); process.exitCode = 1; }
}

(async () => {
  await check("settings: saved, read back, .bak kept", () => {
    const s = new Settings(); s.Server = "https://a.example"; s.save(); s.save();
    assert.equal(Settings.load().Server, "https://a.example");
    assert.ok(fs.existsSync(Settings.file + ".bak"));
  });
  await check("settings: a broken file falls back to the copy before", () => {
    fs.writeFileSync(Settings.file, "{nope");
    assert.equal(Settings.load().Server, "https://a.example");
  });
  await check("saved servers: last used first, no doubles, at most 8", () => {
    const s = new Settings();
    for (let i = 0; i < 12; i++) s.use(`https://s${i}.example`, i === 3 ? "http://10.0.0.3:8765" : "");
    s.use("https://S5.example", "");
    assert.equal(s.Server, "https://S5.example");
    assert.equal(s.Servers.length, 8);
    assert.equal(s.Servers[0].Web, "https://S5.example");
    assert.equal(s.Servers.filter((x) => x.Web.toLowerCase() === "https://s5.example").length, 1);
    s.forget("https://s11.example");
    assert.ok(!s.Servers.some((x) => x.Web === "https://s11.example"));
  });
  await check("addresses: tidied, refused with why", () => {
    assert.equal(clean("music.example.com/").v, "http://music.example.com");
    assert.equal(clean("https://Music.Example.com:8443/x").v, "https://music.example.com:8443");
    assert.equal(clean("").v, "");
    assert.ok(clean("http://host:99999").err);
    assert.ok(clean("ftp://x.example").err);
  });
  await check("addresses: public plain http spotted, home ones not", () => {
    for (const a of ["http://music.example.com", "http://8.8.8.8:8765", "http://[2001:db8::1]"]) assert.ok(publicHttp(a), a);
    for (const a of ["https://music.example.com", "http://192.168.1.10:8765", "http://10.0.0.5", "http://172.20.1.1",
      "http://100.100.1.1", "http://localhost:8765", "http://nas", "http://box.local", "http://pc.ts.net", "http://[::1]:8765", "http://[fd00::1]"])
      assert.ok(!publicHttp(a), a);
  });
  await check("versions compared as numbers", () => {
    assert.ok(cmp("1.0.10", "1.0.9") > 0);
    assert.ok(cmp("1.0.0", "1.0") === 0);
    assert.ok(cmp("x", "0.0.1") < 0);
  });
  await check("update signatures: only StormAmpPlayerLinux|kind|... with the key", () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    const pub = publicKey.export({ format: "der", type: "spki" }).toString("base64");
    const sha = "ab".repeat(32);
    const sign = (t) => crypto.sign("sha256", Buffer.from(t), { key: privateKey, dsaEncoding: "der" }).toString("base64");
    const good = sign(`StormAmpPlayerLinux|appimage-x64|1.0.1|1234|${sha}`);
    assert.ok(signed("appimage-x64", "1.0.1", 1234, sha.toUpperCase(), good, pub));
    assert.ok(!signed("deb-x64", "1.0.1", 1234, sha, good, pub), "another kind");
    assert.ok(!signed("appimage-arm64", "1.0.1", 1234, sha, good, pub), "another arch");
    assert.ok(!signed("appimage-x64", "1.0.2", 1234, sha, good, pub), "another version");
    assert.ok(!signed("appimage-x64", "1.0.1", 1234, sha, sign(`StormAmpPlayer|1.0.1|1234|${sha}`), pub), "a Windows signature");
    assert.ok(!signed("appimage-x64", "1.0.1", 1234, sha, "not base64!!", pub));
    assert.ok(!signed("appimage-x64", "1.0.1", 1234, sha, good), "the real key never passes a test signature");
  });
  await check("/__pc/ files: whole, by range, 8 MB at most, 416", async () => {
    const f = path.join(tmp, "12345");
    const data = Buffer.concat([Buffer.from("fLaC"), crypto.randomBytes(9 * 1024 * 1024)]);
    fs.writeFileSync(f, data);
    let r = fileResponse(f, null);
    assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "audio/flac");
    assert.equal(Number(r.headers.get("content-length")), data.length);
    r = fileResponse(f, "bytes=10-19");
    assert.equal(r.status, 206); assert.equal(r.headers.get("content-range"), `bytes 10-19/${data.length}`);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), data.subarray(10, 20));
    r = fileResponse(f, "bytes=0-");
    assert.equal(Number(r.headers.get("content-length")), 8 * 1024 * 1024);
    r = fileResponse(f, "bytes=-4");
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), data.subarray(data.length - 4));
    assert.equal(fileResponse(f, `bytes=${data.length}-`).status, 416);
    assert.equal(fileResponse(path.join(tmp, "nothing"), null).status, 404);
  });

  // a stand-in StormAmp: /api/home/secret on the "web" address, /api/home/proof and a file on the "home" one
  const SECRET = "s3cret", SID = "0123456789abcdef";
  const big = crypto.randomBytes(300000);
  let proofWrong = false;
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    if (u.pathname === "/api/home/secret") {
      if (!/sid=1/.test(req.headers.cookie || "")) { res.writeHead(401); return res.end(); }
      res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ sid: SID, secret: SECRET }));
    }
    if (u.pathname === "/api/home/proof") {
      const proof = crypto.createHmac("sha256", proofWrong ? "other" : SECRET).update(u.searchParams.get("n")).digest("hex");
      res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ proof }));
    }
    if (u.pathname === "/file") {
      const m = /bytes=(\d+)-/.exec(req.headers.range || "");
      const from = m ? Number(m[1]) : 0;
      if (from >= big.length) { res.writeHead(416); return res.end(); }
      res.writeHead(m ? 206 : 200, m ? { "Content-Range": `bytes ${from}-${big.length - 1}/${big.length}` } : {});
      return res.end(big.subarray(from));
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;

  await check("home address: used only once it proves it's this server", async () => {
    const s = new Settings({ Server: base, HomeServer: base.replace("127.0.0.1", "localhost") });
    s.save = () => {};
    const h = new Home(s, async () => "sid=1");
    await h.checkNow();
    assert.ok(h.atHome);
    assert.equal(h.base, s.HomeServer);
    proofWrong = true; s.HomeSid = ""; h._secretAskedAt = 0;
    const h2 = new Home(s, async () => "sid=1");
    await h2.checkNow();
    assert.ok(!h2.atHome);
    assert.equal(h2.base, base);
    proofWrong = false;
  });
  await check("home address: not signed in, not used", async () => {
    const s = new Settings({ Server: base, HomeServer: base.replace("127.0.0.1", "localhost") });
    s.save = () => {};
    const h = new Home(s, async () => null);
    await h.checkNow();
    assert.ok(!h.atHome);
  });
  await check("downloads carry on from what's there, and start again after a 416", async () => {
    const api = new ServerApi(() => base, async () => null);
    const to = path.join(tmp, "dl.part");
    fs.writeFileSync(to, big.subarray(0, 1000));
    await api.download("/file", to);
    assert.deepEqual(fs.readFileSync(to), big);
    fs.writeFileSync(to, Buffer.concat([big, Buffer.from("extra")]));
    await api.download("/file", to);
    assert.deepEqual(fs.readFileSync(to), big);
  });
  srv.close();
  await require("./check_more")(check, tmp);
  await require("./check_ytm")(check, tmp);
  await require("./check_rip")(check, tmp);
  await require("./check_update")(check, tmp);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${n} checks passed${process.exitCode ? ", some FAILED" : ""}`);
})();
