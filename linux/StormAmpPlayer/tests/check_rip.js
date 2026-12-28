"use strict";
// Rip CD (check_player.js runs these): the page's request checked as CdRip.Parse checks it, rip.js against a stand-in
// helper (rip-standin.js, under node), the bridge leaving Rip CD out without the helper, then, on Linux with the helper
// built (npm run helper), the real helper's rip job: the drives looked for (none on a computer without one), and a rip
// of a drive that isn't there ending "failed" with why, never left "reading". No disc, no StormAmp.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 15000, what = "it") {
  const end = Date.now() + ms;
  for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); }
}

module.exports = async function rip(check, tmp) {
  const { Rip, why } = require("../src/rip");
  const { helperPath } = require("../src/helper");
  const { makeBridge } = require("../src/bridge");

  const good = () => ({ drive: "sr0", dest: "library", folder: "", libFolder: 0, format: "flac", careful: true, offset: 6, model: "ASUS DRW-24F1MT",
    album: { artist: "The Testers", album: "Tests", year: 2019, disc: 1, discs: 1 }, tracks: [{ n: 2, title: "Two" }, { n: 1, title: "One" }] });

  await check("rip CD: the page's request checked as the Windows app checks it", async () => {
    assert.strictEqual(why(good(), "/home/x/Music/StormAmp Rips"), "");
    const bad = (f) => { const j = good(); f(j); return why(j, "/home/x/Music/StormAmp Rips"); };
    assert.match(bad((j) => { j.dest = "elsewhere"; }), /library or to a folder/);
    assert.match(bad((j) => { j.format = "mp4"; }), /isn't a format/);
    assert.match(bad((j) => { j.dest = "folder"; j.folder = "/tmp/other"; }), /Choose the folder/);
    assert.strictEqual(bad((j) => { j.dest = "folder"; j.folder = "/home/x/Music/StormAmp Rips"; }), "");
    assert.strictEqual(bad((j) => { j.dest = "folder"; }), "");
    assert.match(why({ ...good(), dest: "folder" }, "relative/folder"), /Choose the folder/);
    assert.match(bad((j) => { j.tracks = []; }), /at least one/);
    assert.match(bad((j) => { j.tracks.push({ n: 1, title: "Again" }); }), /twice/);
    assert.match(bad((j) => { j.tracks[0].title = " "; }), /number and title/);
    assert.match(bad((j) => { j.album.album = ""; }), /artist and name/);
    assert.match(bad((j) => { j.offset = 3001; }), /between -3000 and \+3000/);
    assert.match(bad((j) => { j.drive = "D:"; }), /CD drives/);
    assert.match(bad((j) => { j.drive = "../sda"; }), /CD drives/);
    assert.match(why(null), /what to rip/);
  });

  await check("rip CD: rip.js and a stand-in helper", async () => {
    const dir = path.join(tmp, "rip-standin"); fs.mkdirSync(dir, { recursive: true });
    const logf = path.join(dir, "standin.log");
    const lines = () => (fs.existsSync(logf) ? fs.readFileSync(logf, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
    let saved = 0;
    const set = { rips: "/home/x/Music/StormAmp Rips", RipFolder: "", RipOffsets: { "ASUS DRW-24F1MT": 6 }, save() { saved++; } };
    const r = new Rip({ exe: process.execPath, args: [path.join(__dirname, "rip-standin.js")], dataDir: dir, base: () => "http://10.0.0.5:8775",
      cookie: async () => "ppe=one", set });
    const seen = [], refused = [];
    r.on("changed", (j) => seen.push(JSON.parse(j)));
    r.on("refused", (w) => refused.push(w));
    assert.strictEqual(r.available, true);
    assert.strictEqual(r.child, null, "not started until it's asked for");
    assert.strictEqual(JSON.parse(r.status()).state, "idle");
    // the drives, each with the offset kept for its model
    const drives = await r.scan();
    assert.ok(r.child, "started by the first call");
    assert.deepStrictEqual(drives.map((d) => [d.drive, d.offset]), [["sr0", 6]]);
    assert.strictEqual(drives[0].ripped[0].folder, "/x", "where the disc was ripped before goes on to the page");
    assert.ok(lines().some((m) => m.set && m.set.cookie === "ppe=one" && m.set.base === "http://10.0.0.5:8775"));
    // (28 Dec) a few seconds of a track, to be named by its sound: two asked for at once each get their own
    const clips = await Promise.all([r.clip("sr0", 3, 35, "disc"), r.clip("sr0", 4, 65, "disc")]);
    assert.deepStrictEqual(clips.map((c) => c.audio), ["UklGRg==sr03at35", "UklGRg==sr04at65"]);
    // refused at once, never sent
    assert.match(r.start("{"), /what to rip/);
    assert.match(r.start(JSON.stringify({ ...good(), format: "mp4" })), /isn't a format/);
    assert.ok(!lines().some((m) => m.op === "start"));
    // begun: shown reading at once, then as the helper says, the folder given being the app's own
    const job = good(); job.offset = 12;
    assert.strictEqual(r.start(JSON.stringify(job)), "");
    const st = JSON.parse(r.status());
    assert.strictEqual(st.state, "reading");
    assert.deepStrictEqual(st.tracks.map((t) => t.n), [1, 2]);
    assert.strictEqual(r.running, true);
    assert.match(r.start(JSON.stringify(job)), /being ripped already/);
    await until(() => JSON.parse(r.status()).state === "done", 5000, "the rip done");
    const sent = lines().find((m) => m.op === "start");
    assert.strictEqual(sent.folder, "/home/x/Music/StormAmp Rips");
    assert.strictEqual(set.RipOffsets["ASUS DRW-24F1MT"], 12, "the offset ripped with kept for the drive");
    assert.ok(saved >= 1);
    // (28 Dec) the track being read skipped, by its number only; bad tracks read again; how rips went, from the helper's files
    r.skip(NaN); r.skip(0); r.skip(2);
    assert.strictEqual(r.again(), "");
    await until(() => refused.length === 1, 5000, "the helper's no");
    assert.match(refused.pop(), /needs reading again/);
    assert.strictEqual(JSON.parse(r.status()).state, "done", "how the rip went still shown");
    assert.deepStrictEqual(lines().filter((m) => m.op === "skip").map((m) => m.track), [2]);
    assert.strictEqual(r.reports(), "[]");
    fs.mkdirSync(path.join(dir, "rip-reports"));
    for (const [n, a] of [["20261228-101010", "One"], ["20261228-111111", "Two"]]) fs.writeFileSync(path.join(dir, "rip-reports", `rip-${n}.json`), JSON.stringify({ id: n, album: a, done: 3, tracks: [] }));
    fs.writeFileSync(path.join(dir, "rip-reports", "rip-20261228-121212.json"), "{half");
    assert.deepStrictEqual(JSON.parse(r.reports()).map((x) => x.album), ["Two", "One"]);
    assert.strictEqual(JSON.parse(r.report("20261228-101010")).album, "One");
    assert.strictEqual(r.report("../../standin"), "");
    // a refusal from the helper: back to idle, and said
    assert.strictEqual(r.start(JSON.stringify({ ...good(), album: { artist: "A", album: "Refuse Me" } })), "");
    await until(() => refused.length === 1, 5000, "the refusal");
    assert.strictEqual(JSON.parse(r.status()).state, "idle");
    // eject only a drive by its kernel name, and not while ripping
    r.eject("../../dev/sda");
    r.eject("sr0");
    await until(() => lines().some((m) => m.op === "eject"), 5000, "eject sent");
    assert.deepStrictEqual(lines().filter((m) => m.op === "eject").map((m) => m.drive), ["sr0"]);
    // offsets: only sensible ones kept
    r.setOffset("ASUS DRW-24F1MT", 99999); r.setOffset("", 3);
    assert.strictEqual(set.RipOffsets["ASUS DRW-24F1MT"], 12);
    const c = r.child;
    r.close();
    await until(() => c.exitCode !== null, 5000, "the helper ending");
    assert.ok(lines().some((m) => m.ended));
  });

  await check("rip CD: without the helper, the page gets no rip calls (so it doesn't offer Rip CD)", async () => {
    const fake = (avail) => ({ set: {}, downloads: {}, music: {}, rip: { available: avail }, ytm: { available: false } });
    const without = makeBridge(fake(false)), withIt = makeBridge(fake(true));
    assert.deepStrictEqual(Object.keys(without.sync).filter((k) => k.startsWith("rip")), []);
    assert.ok(!("ripScan" in without.later) && !("ripPickFolder" in without.later));
    for (const k of ["rip", "ripStart", "ripStatus", "ripSetOffset", "ripCancel", "ripSkip", "ripAgain", "ripReports", "ripReport", "ripEject", "ripFolder", "ripOpenFolder"]) assert.ok(k in withIt.sync, k);
    assert.ok("ripScan" in withIt.later && "ripClip" in withIt.later && !("ripClip" in without.later) && "ripPickFolder" in withIt.later);
  });

  const exe = helperPath("", false);
  if (process.platform !== "linux" || !fs.existsSync(exe)) {
    console.log(`  (skipped the real helper's rip job: ${process.platform !== "linux" ? "Linux only" : "not built - npm run helper"})`);
    return;
  }

  await check("rip CD: the real helper (stormamp-helper rip)", async () => {
    const dir = path.join(tmp, "rip-real"); fs.mkdirSync(dir, { recursive: true });
    const set = { rips: path.join(tmp, "Rips"), RipFolder: "", RipOffsets: {}, save() { } };
    const r = new Rip({ exe, dataDir: dir, base: () => "http://127.0.0.1:9", cookie: async () => null, set });
    try {
      const drives = await r.scan();
      assert.ok(Array.isArray(drives), "an array: " + JSON.stringify(drives));
      const real = fs.existsSync("/sys/block") ? fs.readdirSync("/sys/block").filter((n) => /^sr\d$/.test(n)) : [];
      assert.deepStrictEqual(drives.map((d) => d.drive).sort(), real.sort());
      console.log(`    drives: ${JSON.stringify(drives)}`);
      // a drive that isn't there: ends failed, with why
      const job = { ...good(), drive: "sr9", dest: "folder" };
      assert.strictEqual(r.start(JSON.stringify(job)), "");
      await until(() => JSON.parse(r.status()).state === "failed", 15000, "the rip failing");
      const st = JSON.parse(r.status());
      assert.match(st.error, /sr9/);
      console.log("    a missing drive said: " + st.error);
      assert.strictEqual(st.folder, path.join(set.rips, "The Testers", "[2019] Tests"), "the album's folder named as on Windows");
      assert.ok(!fs.existsSync(path.join(set.rips, "The Testers")), "nothing made for a disc that wasn't read");
      const c = r.child;
      r.close();
      await until(() => c.exitCode !== null || c.signalCode !== null, 6000, "the helper ending with the app");
    } finally { r.close(); }
  });
};
