"use strict";
// Phase 2's checks (check_player.js runs them): downloads to a folder, tags, Music on This PC and its playlists, PC
// playlists, Show On Discord (a stand-in Discord on a socket of its own: Linux only), cover lookup, Thunderstorm's
// picture folder. Everything in the throwaway folder and on 127.0.0.1.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const net = require("net");

const FIX = path.join(__dirname, "fixtures");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 15000, what = "it") {
  const end = Date.now() + ms;
  for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); }
}

module.exports = async function more(check, tmp) {
  const { Downloads, fitFor } = require("../src/downloads");
  const { readTags } = require("../src/tags");
  const { PcMusic, decode } = require("../src/pcmusic");
  const { PcPlaylists } = require("../src/pcplaylists");
  const { Discord, songFrom, artFrom, fit } = require("../src/discord");
  const { AlbumArt, fits, sameArtist } = require("../src/albumart");
  const { StormPics } = require("../src/stormpics");

  // ---------------------------------------------------------------- a stand-in StormAmp server for downloads
  const song = Buffer.alloc(300000); for (let i = 0; i < song.length; i++) song[i] = (i * 7) & 255;
  const plan = {};          // rk -> list of what each try does: "ok", "500", "slow", "quiet", "short"
  const asked = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    if (u.pathname === "/api/status") { res.end("{}"); return; }
    const m = /^\/api\/stream\/(\w[\w-]*)$/.exec(u.pathname);
    if (!m) { res.statusCode = 404; res.end(); return; }
    asked.push({ rk: m[1], q: u.search, whole: req.headers["x-stormamp-whole"], range: req.headers.range || "", cookie: req.headers.cookie || "" });
    const how = (plan[m[1]] || []).shift() || "ok";
    if (how === "500") { res.statusCode = 500; res.end(); return; }
    let from = 0;
    const r = /^bytes=(\d+)-$/.exec(req.headers.range || "");
    if (r) { from = Number(r[1]); res.statusCode = 206; res.setHeader("Content-Range", `bytes ${from}-${song.length - 1}/${song.length}`); }
    res.setHeader("Content-Length", song.length - from);
    if (how === "quiet") { res.flushHeaders(); res.write(song.subarray(from, from + 1000)); return; }   // (then nothing, never closed)
    if (how === "short") { res.write(song.subarray(from, from + 5000)); setTimeout(() => res.destroy(), 300); return; }
    if (how === "slow") {
      let at = from;
      const t = setInterval(() => { if (res.destroyed || at >= song.length) { clearInterval(t); res.end(); return; } res.write(song.subarray(at, at + 2000)); at += 2000; }, 50);
      req.on("close", () => clearInterval(t));
      return;
    }
    res.end(song.subarray(from));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  let folder = path.join(tmp, "Downloads A");
  const mk = (extra = {}) => new Downloads(() => base, async () => "sid=abc", () => folder, { manifestPath: path.join(tmp, "downloads.json"), ...extra });
  const done = (d, rk) => until(() => { const s = d.states.get(rk); return s && s !== "queued" && s !== "running" ? s : null; }, 20000, rk);

  await check("downloads: fetched whole, named by its rk, in the index, asked for as a whole MP3", async () => {
    const d = mk();
    d.save("101", "256");
    assert.equal(d.status("101"), "running");
    assert.equal(await done(d, "101"), "done:" + song.length);
    assert.deepEqual(fs.readFileSync(path.join(folder, "101")), song);
    assert.deepEqual(JSON.parse(d.saved()), ["101"]);
    assert.equal(JSON.parse(d.savedSizes())["101"], song.length);
    const a = asked.find((x) => x.rk === "101");
    assert.equal(a.q, "?fmt=mp3&kbps=256&whole=1"); assert.equal(a.whole, "1"); assert.equal(a.cookie, "sid=abc");
    assert.equal(d.status("101"), "done:" + song.length);
    assert.equal(d.status("101"), "", "a finished answer is given once");
    assert.ok(d.file("101"));
    d.save("101", "original");   // (there already: done at once, not fetched again)
    assert.equal(d.status("101"), "done:" + song.length);
    assert.ok(fs.readdirSync(folder).every((n) => !n.endsWith(".stormamp-part")));
  });
  await check("downloads: a failed try and one cut short are tried again, carrying on with Range", async () => {
    const d = mk();
    plan["102"] = ["500", "short"];
    d.save("102", "original");
    assert.equal(await done(d, "102"), "done:" + song.length);
    assert.deepEqual(fs.readFileSync(path.join(folder, "102")), song);
    const tries = asked.filter((x) => x.rk === "102");
    assert.equal(tries[0].q, "");
    assert.equal(tries[tries.length - 1].range, "bytes=5000-");
  });
  await check("downloads: a server gone quiet is let go and tried again", async () => {
    const d = mk({ quietMs: 600 });
    plan["103"] = ["quiet"];
    d.save("103", "original");
    assert.equal(await done(d, "103"), "done:" + song.length);
  });
  await check("downloads: Cancel stops one going, and one asked for again while stopping goes back in the queue", async () => {
    const d = mk();
    plan["104"] = ["slow"]; plan["105"] = ["slow", "ok"];
    d.save("104", "original");
    await until(() => d.states.get("104") === "running" && asked.some((x) => x.rk === "104"));
    await sleep(150);
    d.cancel("104");
    assert.equal(await done(d, "104"), "error:AbortError:stopped");
    assert.ok(!fs.existsSync(path.join(folder, "104")));
    d.save("105", "original");
    await until(() => asked.some((x) => x.rk === "105"));
    await sleep(150);
    d.cancel("105");
    await until(() => d.stopping.has("105") || d.states.get("105") === "error:AbortError:stopped", 5000, "the stop");
    d.save("105", "original");   // (wanted after all)
    assert.equal(await done(d, "105"), "done:" + song.length);
  });
  await check("downloads: a file of its name that isn't StormAmp's is left alone, and that download fails saying so", async () => {
    const d = mk();
    fs.writeFileSync(path.join(folder, "106"), "mine, not StormAmp's");
    d.save("106", "original");
    const s = await done(d, "106");
    assert.match(s, /^error:Error:There's a file called 106/);
    assert.equal(fs.readFileSync(path.join(folder, "106"), "utf8"), "mine, not StormAmp's");
    assert.ok(!d.delete("106"), "only StormAmp's are deleted");
    assert.ok(fs.existsSync(path.join(folder, "106")));
    assert.ok(!d.delete("../x"));
    d.save("../etc", "original");
    assert.equal(d.status("../etc"), "error:Error:bad track");
  });
  await check("downloads: deleted by hand leaves the index; Delete takes it away", async () => {
    const d = mk();
    fs.rmSync(path.join(folder, "102"));
    assert.ok(!JSON.parse(d.saved()).includes("102"));
    assert.ok(d.delete("103"));
    assert.ok(!fs.existsSync(path.join(folder, "103")));
    assert.deepEqual(JSON.parse(d.saved()).sort(), ["101", "105"]);
  });
  await check("downloads: the folder picker only takes an empty folder or a download folder", () => {
    const e = path.join(tmp, "empty"); fs.mkdirSync(e);
    assert.ok(fitFor(e)); assert.ok(fitFor(path.join(tmp, "not there yet")));
    assert.ok(fitFor(folder), "files named as downloads (106 too) are a download folder's");
    fs.rmSync(path.join(folder, "106"));
    fs.writeFileSync(path.join(e, "notes.txt"), "x");
    assert.ok(!fitFor(e));
  });
  await check("downloads: moved to another folder (only its own), refused over files already there", async () => {
    const d = mk();
    const to = path.join(tmp, "Downloads B");
    fs.mkdirSync(to); fs.writeFileSync(path.join(to, "105"), "someone's");
    await assert.rejects(d.moveTo(to, () => {}), /already has files named as downloads/);
    assert.ok(fs.existsSync(path.join(folder, "105")));
    fs.rmSync(path.join(to, "105"));
    fs.writeFileSync(path.join(folder, "keep.txt"), "not StormAmp's");
    let chosen = false;
    const n = await d.moveTo(to, () => { chosen = true; folder = to; });
    assert.equal(n, 2); assert.ok(chosen);
    assert.deepEqual(fs.readdirSync(to).sort(), ["101", "105"]);
    assert.ok(fs.existsSync(path.join(tmp, "Downloads A", "keep.txt")));
    assert.deepEqual(JSON.parse(d.saved()).sort(), ["101", "105"]);
    assert.ok(!JSON.parse(fs.readFileSync(path.join(tmp, "downloads.json"), "utf8")).Moving);
  });
  await check("downloads: a folder change cut short is put back, or finished, at the next start; crash leftovers swept", () => {
    const A = path.join(tmp, "Downloads B"), B = path.join(tmp, "Downloads C");
    fs.mkdirSync(B);
    // (as if the app died after moving 101 to its made-up name and 105 to its own name)
    fs.renameSync(path.join(A, "101"), path.join(B, "aaaa.stormamp-part"));
    fs.renameSync(path.join(A, "105"), path.join(B, "105"));
    const m = { Folder: A, Names: ["101", "105"], Parts: [], V: 6,
      Moving: { To: B, Files: { 101: { Part: "aaaa.stormamp-part", Size: song.length }, 105: { Part: "bbbb.stormamp-part", Size: song.length } } } };
    fs.writeFileSync(path.join(tmp, "downloads.json"), JSON.stringify(m));
    fs.writeFileSync(path.join(A, "cccc.stormamp-part"), "left by a crash");
    folder = A;   // (the settings still say the old folder: back they go)
    const d = mk();
    assert.deepEqual(JSON.parse(d.saved()).sort(), ["101", "105"]);
    assert.deepEqual(fs.readdirSync(A).sort(), ["101", "105"]);
    assert.deepEqual(fs.readdirSync(B), []);
    // ...and the same again with the settings saying the new folder: on they go
    fs.renameSync(path.join(A, "101"), path.join(B, "aaaa.stormamp-part"));
    fs.renameSync(path.join(A, "105"), path.join(B, "105"));
    fs.writeFileSync(path.join(tmp, "downloads.json"), JSON.stringify(m));
    folder = B;
    const d2 = mk();
    assert.deepEqual(JSON.parse(d2.saved()).sort(), ["101", "105"]);
    assert.deepEqual(fs.readdirSync(B).sort(), ["101", "105"]);
    assert.deepEqual(fs.readFileSync(path.join(B, "101")), song);
  });
  await check("downloads: a folder away (its drive unplugged) is never made again empty, and the index stays", () => {
    const gone = path.join(tmp, "drive", "Music");
    fs.writeFileSync(path.join(tmp, "downloads.json"), JSON.stringify({ Folder: gone, Names: ["1", "2"], Parts: [], V: 6 }));
    folder = gone;
    const d = mk();
    assert.throws(() => d.dir, /isn't there just now/);
    assert.deepEqual(JSON.parse(d.saved()), []);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmp, "downloads.json"), "utf8")).Names, ["1", "2"]);
    assert.ok(!fs.existsSync(gone));
    d.save("7", "original");
    return done(d, "7").then((s) => assert.match(s, /isn't there just now/));
  });
  srv.close();

  // ---------------------------------------------------------------- tags
  await check("tags: FLAC, MP3 (ID3 2.3 and 2.4), M4A, Ogg, Opus and WAV read, pictures found", () => {
    for (const f of ["song.flac", "song.mp3", "song.m4a"]) {
      const t = readTags(path.join(FIX, f), { wantPicture: true });
      assert.equal(t.title, "Tëst Song", f); assert.equal(t.artist, "Some Artist", f); assert.equal(t.albumArtist, "Album Person", f);
      assert.equal(t.album, "An Album", f); assert.equal(t.track, 3, f); assert.equal(t.disc, 2, f); assert.equal(t.year, 2019, f);
      assert.ok(Math.abs(t.durationMs - 2000) < 250, f + " " + t.durationMs);
      assert.ok(t.pic, f); assert.deepEqual(t.picture, fs.readFileSync(path.join(FIX, "cover.jpg")), f);
    }
    for (const f of ["song24.mp3", "song.ogg", "song.opus", "song.wav"]) {
      const t = readTags(path.join(FIX, f));
      assert.equal(t.title, "Tëst Song", f); assert.equal(t.artist, "Some Artist", f); assert.equal(t.album, "An Album", f);
      assert.ok(Math.abs(t.durationMs - 2000) < 250, f + " " + t.durationMs);
    }
    const junk = path.join(tmp, "junk.mp3"); fs.writeFileSync(junk, "not a song at all");
    assert.equal(readTags(junk).title, "");
    assert.equal(readTags(path.join(tmp, "nope.flac")).title, "");
  });

  // ---------------------------------------------------------------- Music on This PC
  const music = path.join(tmp, "My Music");
  const put = (from, to) => { fs.mkdirSync(path.dirname(path.join(music, to)), { recursive: true }); fs.copyFileSync(path.join(FIX, from), path.join(music, to)); };
  put("song.flac", "Album Person/An Album/03 Tëst Song.flac");
  put("song24.mp3", "Album Person/An Album/CD 2/01 Other.mp3");
  put("song.ogg", "Elsewhere/Ogg Thing.ogg");
  put("song.wav", ".hidden/Hidden.wav");
  fs.writeFileSync(path.join(music, "Elsewhere", "notes.txt"), "x");
  fs.copyFileSync(path.join(FIX, "cover.jpg"), path.join(music, "Elsewhere", "folder.jpg"));
  fs.writeFileSync(path.join(music, "Road Trip.m3u8"), "\uFEFF#EXTM3U\n#EXTINF:2,Album Person - Tëst Song\nAlbum Person/An Album/03 Tëst Song.flac\n"
    + "#EXTINF:2,x\nC:\\Users\\Someone\\Music\\Elsewhere\\Ogg Thing.ogg\n#EXTINF:2,Album Person - Tëst Song\nnot/here/at all.mp3\nhttp://radio.example/stream\n");
  const set = { MusicFolders: [music], LocalSearch: true, save() {} };
  const pm = new PcMusic(set, (pic) => Buffer.from(pic));
  const ask = async (fn, a = {}) => JSON.parse(await pm.call(fn, JSON.stringify(a)));
  await check("music on this PC: songs found in the chosen folder (hidden ones not), artists and albums", async () => {
    const st = await ask("status");
    assert.equal(st.granted, true); assert.equal(st.count, 3); assert.equal(st.pc, true);
    const tracks = await ask("tracks");
    assert.deepEqual(tracks.map((t) => t.title).sort(), ["Tëst Song", "Tëst Song", "Tëst Song"].sort());
    assert.ok(tracks.every((t) => /^lcl_\d+$/.test(t.ratingKey) && t.local && t.uri === "/__pc/l/" + t.ratingKey.slice(4)));
    const artists = await ask("artists");
    assert.deepEqual(artists.map((a) => a.name).sort(), ["Album Person", "Some Artist"]);
    const albums = await ask("albums");
    const an = albums.find((a) => a.title === "An Album" && a.tracks === 2);
    assert.ok(an, "a CD 2 folder counts as its album's: " + JSON.stringify(albums));
    const page = await ask("album", { key: an.key });
    assert.equal(page.tracks.length, 2);
    const ap = await ask("artist", { key: "album person" });
    assert.equal(ap.albums.length, 1);
  });
  await check("music on this PC: search by every word (accents and case don't count), files served only for its songs", async () => {
    const r = await ask("search", { q: "TEST song", n: 50 });
    assert.equal(r.tracks.length, 3); assert.deepEqual(r.totals.slice(2), [3]);
    assert.equal((await ask("search", { q: "zzz" })).tracks.length, 0);
    const t = (await ask("tracks"))[0];
    assert.ok(fs.existsSync(pm.fileFor(Number(t.ratingKey.slice(4)))));
    assert.equal(pm.fileFor(12345), null);
  });
  await check("music on this PC: .m3u8 playlists read now, by path, from another PC's path, by its #EXTINF", async () => {
    const pls = await ask("playlists");
    assert.equal(pls.length, 1); assert.equal(pls[0].title, "Road Trip"); assert.equal(pls[0].where, "My Music");
    const p = await ask("playlist", { id: pls[0].id });
    assert.equal(p.items.length, 4); assert.equal(p.found, 3); assert.equal(p.missing, 1);
    assert.deepEqual(p.items.map((i) => i.how || null), ["path", "near", "tags", null]);
    assert.equal(decode(Buffer.from([0xff, 0xfe, 0x41, 0, 0x42, 0])), "AB");
    assert.equal(decode(Buffer.from([0x63, 0x61, 0x66, 0xe9])), "café");
  });
  await check("music on this PC: covers from the file, else the folder's folder.jpg; none means none", async () => {
    const tracks = await ask("tracks");
    const r = await ask("art", { ids: tracks.map((t) => t.lart), size: 120 });
    const withArt = Object.values(r).filter(Boolean);
    assert.equal(withArt.length, 2, JSON.stringify(Object.keys(r)));   // (the FLAC's own picture; the Ogg's folder.jpg)
    assert.ok(withArt.every((u) => u.startsWith("data:image/jpeg;base64,")));
  });
  await check("music on this PC: no folder chosen, nothing but status answered", async () => {
    const none = new PcMusic({ MusicFolders: [], save() {} }, () => null);
    assert.deepEqual(JSON.parse(await none.call("tracks", "{}")), { error: "denied" });
    assert.equal(JSON.parse(await none.call("status", "{}")).granted, false);
  });

  // ---------------------------------------------------------------- PC playlists
  await check("PC playlists: PC and library songs side by side, no doubles, Tidal ones refused, kept with a .bak", async () => {
    const t = (await ask("tracks"))[0];
    const plex = { ratingKey: "555", title: "Plex Song", artist: "P", uri: "/x", lart: "1", thumb: "/t" };
    const r = await ask("pl.create", { name: "  My   Mix ", srv: "S1", tracks: [t, plex, { ratingKey: "9", tidal: "123" }, t] });
    assert.deepEqual([r.added, r.already, r.cant, r.name], [2, 1, 1, "My Mix"]);
    const list = await ask("pl.list");
    assert.equal(list.length, 1); assert.equal(list[0].phone, 1);
    const g = await ask("pl.get", { id: r.id, srv: "S1" });
    assert.equal(g.found, 2); assert.ok(!("uri" in g.items[1].track) && g.items[1].track.thumb === "/t");
    assert.equal((await ask("pl.get", { id: r.id, srv: "S2" })).items[1].why, "server");
    await assert.rejects(Promise.resolve().then(async () => { const x = await ask("pl.remove", { id: r.id, n: 0, was: "nope" }); if (x.error) throw new Error(x.error); }), /changed/);
    assert.equal((await ask("pl.move", { id: r.id, n: 0, was: g.items[0].was, to: 1 })).ok, true);
    assert.equal((await ask("pl.get", { id: r.id })).items[0].label, "P - Plex Song");
    assert.equal((await ask("pl.rename", { id: r.id, name: "Better" })).name, "Better");
    const file = path.join(process.env.STORMAMP_PLAYER_DATA, "pc-playlists.json");
    fs.writeFileSync(file, "{damaged");
    const again = new PcPlaylists(pm);
    assert.equal((await again.call("pl.list", {}))[0].name, "My Mix", "the copy before, from the .bak");
    assert.equal((await ask("pl.delete", { id: r.id })).ok, true);
  });

  // ---------------------------------------------------------------- Show On Discord
  await check("discord: the page's song taken only with a public cover address; long names cut", () => {
    assert.equal(artFrom("/nowart/abc", "http://10.0.0.2:8765"), null);
    assert.equal(artFrom("/nowart/abc", "https://music.example/"), "https://music.example/nowart/abc");
    assert.equal(artFrom("/api/thumb/1", "https://music.example"), null);
    assert.equal(artFrom("http://x.example/a.jpg", ""), null);
    assert.equal(songFrom("{nope", ""), undefined);
    assert.equal(songFrom('{"title":" "}', ""), null);
    assert.equal(songFrom('{"title":"A","playing":true,"durMs":1000}', "").playing, true);
    assert.equal(fit("x", 128), "x ");
    assert.equal([...fit("y".repeat(200), 128)].length, 128);
  });
  if (process.platform === "linux") {
    await check("discord: talks to Discord's socket: status shown, paused taken off, a wrong Application ID said", async () => {
      const dir = path.join(tmp, "run"); fs.mkdirSync(dir);
      process.env.STORMAMP_DISCORD_DIR = dir;
      const frames = []; let refuse = false;
      const server = net.createServer((c) => {
        let buf = Buffer.alloc(0);
        c.on("error", () => {});   // (the app letting go while this answers)
        c.on("data", (d) => {
          buf = Buffer.concat([buf, d]);
          while (buf.length >= 8 && buf.length >= 8 + buf.readUInt32LE(4)) {
            const op = buf.readUInt32LE(0), len = buf.readUInt32LE(4), o = JSON.parse(buf.toString("utf8", 8, 8 + len));
            buf = buf.subarray(8 + len);
            const send = (op2, x) => { const j = Buffer.from(JSON.stringify(x)); const h = Buffer.alloc(8); h.writeUInt32LE(op2, 0); h.writeUInt32LE(j.length, 4); c.write(Buffer.concat([h, j])); };
            if (op === 0) { if (refuse) { send(2, { code: 4000, message: "Invalid Client ID" }); c.end(); } else send(1, { evt: "READY", data: {} }); }
            else if (op === 1) { frames.push(o); send(1, { cmd: o.cmd, nonce: o.nonce, evt: null }); }
          }
        });
      });
      await new Promise((r) => server.listen(path.join(dir, "discord-ipc-0"), r));
      const set = { Discord: false, DiscordAppId: "", save() {} };
      const dc = new Discord(set, { find: async () => "https://covers.example/x.jpg" });
      dc.pauseGrace = 100;
      try {
        dc.setOn(true, "1234");
        await until(() => dc.state === "on", 8000, "connected");
        dc.now({ title: "Song", artist: "Band", album: "Record", durMs: 200000, posMs: 5000, playing: true, art: "https://a.example/c.jpg" });
        const f = await until(() => frames.find((x) => x.args.activity), 8000, "a status");
        assert.equal(f.cmd, "SET_ACTIVITY");
        assert.equal(f.args.activity.details, "Song"); assert.equal(f.args.activity.state, "Band");
        assert.equal(f.args.activity.assets.large_image, "https://a.example/c.jpg");
        assert.equal(f.args.activity.timestamps.end - f.args.activity.timestamps.start, 200000);
        dc.now({ title: "Song", artist: "Band", album: "Record", durMs: 200000, posMs: 6000, playing: false, art: null });
        await until(() => frames.length >= 2 && frames[frames.length - 1].args.activity === null, 12000, "taken off when paused");
        dc.setOn(false);
        dc.setOn(true, "9999"); refuse = true;
        await until(() => dc.state === "error", 8000, "the refusal");
        assert.equal(JSON.parse(dc.statusJson()).problem, "Invalid Client ID");
      } finally { dc.close(); server.close(); delete process.env.STORMAMP_DISCORD_DIR; }
    });
  } else console.log("skip  discord's socket (Linux only)");
  await check("covers: only the right artist's song or album is taken", async () => {
    assert.ok(sameArtist("Poppy", "Poppy & Grimes")); assert.ok(!sameArtist("Sleeping", "Sleeping with Sirens"));
    assert.ok(sameArtist("Florence + the Machine", "Florence and the Machine"));
    assert.ok(!fits({ artistName: "Poppy", trackName: "Fashion After All", collectionName: "Another Record" }, "Poppy", "Am I a Girl?", "Fashion After All", true));
    assert.ok(fits({ artistName: "Poppy", trackName: "Fashion After All", collectionName: "Another Record" }, "Poppy", "Am I a Girl?", "Fashion After All", false));
    assert.ok(fits({ artistName: "Poppy", trackName: "Fashion After All", collectionName: "Am I a Girl? (Deluxe)" }, "Poppy", "Am I a Girl?", "Fashion After All", true));
    let calls = 0;
    const fake = async () => { calls++; return { ok: true, json: async () => ({ results: [
      { artistName: "Joe", trackName: "Song", collectionName: "X", artworkUrl100: "https://is1.example/joe/100x100bb.jpg" },
      { artistName: "Band", trackName: "Song", collectionName: "Record", artworkUrl100: "https://is1.example/band/100x100bb.jpg" }] }) }; };
    const art = new AlbumArt(path.join(tmp, "discord-art.json"), fake);
    assert.equal(await art.find("Band", "Record", "Song"), "https://is1.example/band/600x600bb.jpg");
    const n = calls;
    assert.equal(await new AlbumArt(path.join(tmp, "discord-art.json"), fake).find("band", "record", "Song"), "https://is1.example/band/600x600bb.jpg");
    assert.equal(calls, n, "kept, not asked again");
    const down = new AlbumArt(path.join(tmp, "a2.json"), async () => ({ ok: false, status: 503 }));
    assert.equal(await down.find("Band", "Other", "Song"), null);
    assert.deepEqual(down.kept, {}, "an outage isn't kept as no cover");
  });

  // ---------------------------------------------------------------- Thunderstorm's picture folder
  await check("thunderstorm pictures: the folder's own pictures only, points kept beside them, nothing outside it", () => {
    const pics = path.join(tmp, "Storm Pics"); fs.mkdirSync(path.join(pics, "sub"), { recursive: true });
    fs.copyFileSync(path.join(FIX, "cover.jpg"), path.join(pics, "b.jpg"));
    fs.copyFileSync(path.join(FIX, "cover.jpg"), path.join(pics, "A.JPG"));
    fs.copyFileSync(path.join(FIX, "cover.jpg"), path.join(pics, "sub", "deep.jpg"));
    fs.writeFileSync(path.join(pics, "c.txt"), "x"); fs.writeFileSync(path.join(pics, "empty.png"), "");
    const set = { StormFolder: "", save() {} };
    const sp = new StormPics(set);
    assert.deepEqual(JSON.parse(sp.list()).files, []);
    sp.link(pics);
    assert.deepEqual(JSON.parse(sp.list()).files.map((f) => f.name), ["A.JPG", "b.jpg"]);
    assert.ok(sp.fileFor("b.jpg"));
    for (const bad of ["../Storm Pics/b.jpg", "sub/deep.jpg", "c.txt", "empty.png", "/etc/passwd"]) assert.equal(sp.fileFor(bad), null, bad);
    assert.ok(sp.savePoints("b.jpg", JSON.stringify({ name: "My storm", sites: [[10, 20, 150, -5], [1, 2, 3]], plain: false })));
    assert.deepEqual(JSON.parse(sp.list()).files[1].points, { sites: [[10, 20, 100, 0]], plain: false, name: "My storm" });
    assert.ok(!sp.savePoints("c.txt", "{}"));
    set.StormFolder = path.join(tmp, "gone");
    assert.match(JSON.parse(sp.list()).error, /isn't there/);
    sp.unlink(); assert.equal(set.StormFolder, "");
  });
};
