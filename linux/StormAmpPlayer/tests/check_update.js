"use strict";
// Updates (check_player.js runs these): updater.js against a stand-in StormAmp answering /api/app/linux as app.py's
// linux_release does: the package for this copy's kind and arch taken, signed with a key of the check's own; another
// arch's never; one unsigned or changed on the way refused. Nothing installed: only downloaded and checked.
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");

module.exports = async function update(check, tmp) {
  const { Updater, installKind } = require("../src/updater");
  const path = require("path");

  await check("updates: how this copy was installed, from the system's own record of the package", async () => {
    const root = path.join(tmp, "fakeroot"), exe = "/opt/StormAmp Player/stormamp-player", app = { isPackaged: true };
    const was = process.env.APPIMAGE; delete process.env.APPIMAGE;
    try {
      assert.strictEqual(installKind({ isPackaged: false }, root, exe), "", "run from the source");
      assert.strictEqual(installKind(app, root, exe), "", "unpacked by hand: no record");
      fs.mkdirSync(path.join(root, "var/lib/pacman/local/stormamp-player-1.0.0-1"), { recursive: true });
      fs.writeFileSync(path.join(root, "var/lib/pacman/local/stormamp-player-1.0.0-1/files"), "%FILES%\nopt/\nopt/StormAmp Player/\nopt/StormAmp Player/stormamp-player\n");
      assert.strictEqual(installKind(app, root, exe), "pacman");
      assert.strictEqual(installKind(app, root, "/home/x/other/stormamp-player"), "", "another copy isn't the package's");
      fs.mkdirSync(path.join(root, "var/lib/dpkg/info"), { recursive: true });
      fs.writeFileSync(path.join(root, "var/lib/dpkg/info/stormamp-player.list"), "/.\n/opt\n/opt/StormAmp Player\n/opt/StormAmp Player/stormamp-player\n");
      assert.strictEqual(installKind(app, root, exe), "deb");
    } finally { if (was !== undefined) process.env.APPIMAGE = was; }
  });
  const { ServerApi } = require("../src/serverapi");

  await check("updates: this copy's own package (kind and arch) downloaded, checked and made ready", async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    const pub = publicKey.export({ format: "der", type: "spki" }).toString("base64");
    const files = { "appimage-x64": Buffer.alloc(5000, 1), "appimage-arm64": Buffer.alloc(4000, 2) };
    const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
    const sign = (k, v, b) => crypto.sign("sha256", Buffer.from(`StormAmpPlayerLinux|${k}|${v}|${b.length}|${sha(b)}`), { key: privateKey, dsaEncoding: "der" }).toString("base64");
    let manifest, served = [], tamper = false;
    const make = (v, how = {}) => {
      manifest = { version: v, packages: {} };
      for (const [k, b] of Object.entries(files))
        manifest.packages[k] = { size: b.length, sha256: sha(b), signature: how.unsigned ? "" : how.wrongArch ? sign(k === "appimage-x64" ? "appimage-arm64" : k, v, b) : sign(k, v, b) };
    };
    const srv = http.createServer((q, r) => {
      const u = new URL(q.url, "http://x");
      if (u.pathname === "/api/app/linux") { r.writeHead(200, { "Content-Type": "application/json" }); r.end(JSON.stringify(manifest)); return; }
      const m = /^\/api\/app\/linux\/([a-z]+-[a-z0-9]+)$/.exec(u.pathname);
      if (m && files[m[1]]) {
        served.push(m[1]);
        const b = tamper ? Buffer.alloc(files[m[1]].length, 9) : files[m[1]];
        r.writeHead(200, { "Content-Length": b.length }); r.end(b); return;
      }
      r.writeHead(404); r.end("{}");
    });
    await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
    const base = "http://127.0.0.1:" + srv.address().port;
    const said = [];
    const u = new Updater({ getVersion: () => "1.0.0", isPackaged: false }, new ServerApi(() => base, async () => null), () => true,
      (t, x) => said.push(t));
    u.kind = "appimage"; u.pkg = "appimage-" + process.arch; u.publicKey = pub;
    if (!files[u.pkg]) files[u.pkg] = Buffer.alloc(3000, 3);
    const run = async (fetch) => { u.busy = false; u.last = 0; u.check(true, fetch); while (u.busy) await new Promise((r) => setTimeout(r, 20)); return JSON.parse(u.info()); };
    try {
      make("1.0.0");
      assert.strictEqual((await run(false)).state, "current");
      make("1.0.1", { unsigned: true });
      assert.match((await run(false)).error, /isn't signed/);
      make("1.0.1", { wrongArch: true });
      assert.match((await run(false)).error, /isn't signed/, "another arch's signature never passes");
      make("1.0.1");
      const a = await run(false);
      assert.strictEqual(a.state, "available"); assert.strictEqual(a.name, "1.0.1");
      assert.ok(said.some((t) => /1\.0\.1/.test(t)), "told of it");
      tamper = true;
      assert.match((await run(true)).error, /didn't match/);
      assert.ok(!fs.readdirSync(u.dir).some((f) => f.endsWith(".part")), "a bad download thrown away");
      tamper = false; served = [];
      const r = await run(true);
      assert.strictEqual(r.state, "ready"); assert.strictEqual(u.ready(), "1.0.1");
      assert.deepStrictEqual(served, [u.pkg], "only this copy's own package fetched");
      assert.strictEqual(u.quietInstall, true);
    } finally { srv.close(); }
  });
};
