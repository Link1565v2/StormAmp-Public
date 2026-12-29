// Music videos from Tidal (static/mvdl.js), with the real code cut out of the file and run against stand-ins:
// a fake server (api), a fake dialog that reads back the tick boxes it was drawn with, and Tidarr's download call.
// Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "mvdl.js"), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

const code = cut(src, "const MVDL = (() => {", "\n})();", "mvdl.js's MVDL") + "\n})();";

// the tick boxes in some drawn HTML, as a page would have them
function boxes(html) {
  return [...String(html).matchAll(/<input type="checkbox"([^>]*)>/g)].map((m) => {
    const a = m[1], data = {};
    for (const d of a.matchAll(/data-(\w+)="([^"]*)"/g)) data[d[1]] = d[2];
    return { dataset: data, checked: /\bchecked\b/.test(a), disabled: /\bdisabled\b/.test(a) };
  });
}
function elem() {
  const kids = {};
  return { innerHTML: "", disabled: false, isConnected: true, kids,
    querySelector(q) { return kids[q] || (kids[q] = elem()); },
    // (the .nfo list's own Write buttons, as drawn: kept so a check can press one)
    querySelectorAll(q) {
      if (q !== ".mvd-nfo-one") return [];
      return (this.ones = [...String(this.innerHTML).matchAll(/<button[^>]*class="[^"]*mvd-nfo-one[^"]*"[^>]*data-i="(\d+)"[^>]*>/g)]
        .map((m) => ({ dataset: { i: m[1] }, disabled: false })));
    } };
}

function load({ can = true, offline = false, server = {} } = {}) {
  const env = { calls: [], toasts: [], downloads: [], dialogs: [], timers: 0 };
  env.S = { can: { tidalDownload: can }, offline, tdr: {} };
  env.api = async (p, body) => {
    env.calls.push([p, body]);
    const r = server[p];
    if (r instanceof Error) throw r;
    return typeof r === "function" ? r(body) : r;
  };
  const dlgOk = { disabled: false }, dlg = { open: true };
  env.$ = (q) => (q === "#dlgOk" ? dlgOk : q === "#dlg" ? dlg : null);
  env.dlgOk = dlgOk;
  env.dialog = async (title, html, opt) => {
    const d = { title, html, opt, ticks: boxes(html), parts: {} };
    env.dialogs.push(d);
    const b = { querySelector: (q) => d.parts[q] || (d.parts[q] = elem()),
      querySelectorAll(q) {
        if (q === ".mvd-list input:checked") return d.ticks.filter((t) => t.checked);
        if (q === "#mvdFound input:checked") return boxes(b.querySelector("#mvdFound").innerHTML).filter((t) => t.checked && "p" in t.dataset);
        return [];
      } };
    opt.onOpen?.(b);
    if (env.act) await env.act(d, b);
    return env.cancel ? null : b;
  };
  env.toast = (m) => env.toasts.push(m);
  env.esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  env.plural = (n, w) => `${n} ${n === 1 ? w : w + "s"}`;
  env.mvGoesTo = (place) => place === "alongside" ? "beside its song" : "in Plex's music videos folder";   // (app.js's)
  env.fmtDur = (ms) => (ms ? `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}` : "");
  env.extImg = (k, u) => `/ext/${k}/${u}`;
  env.TDR_TEXT = { queue: "waiting", processing: "downloading" };
  env.tdrDownload = (items, what) => env.downloads.push({ items, what });
  env.isTidal = (t) => !!t.tidal;
  env.isBook = (t) => !!t.book;
  env.setTimeout = () => ++env.timers;
  env.clearTimeout = () => {};
  const names = ["S", "api", "$", "dialog", "toast", "esc", "plural", "mvGoesTo", "fmtDur", "extImg", "TDR_TEXT", "tdrDownload", "isTidal", "isBook", "setTimeout", "clearTimeout"];
  env.M = new Function(...names, code + "\nreturn MVDL;")(...names.map((n) => env[n]));
  return env;
}
const err = (m) => new Error(m);
// (forArtist and forTrack hand on to the list without waiting for it: let it finish)
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const vid = (id, x = {}) => ({ id, title: "Video " + id, duration: 200000, year: 2001, album: "Album " + id, ...x });

(async () => {
  console.log("Who sees it");
  {
    ok(load().M.on() && !load({ can: false }).M.on() && !load({ offline: true }).M.on(),
      "only someone allowed to download from Tidal, and only while online");
    const M = load().M;
    ok(Array.isArray(M.menuItem({ ratingKey: "123" })) && M.menuItem({ ratingKey: "123" })[0] === "Find music video on Tidal…",
      "a library song's menu has Find music video on Tidal…");
    ok(!M.menuItem({ ratingKey: "1", tidal: true }) && !M.menuItem({ ratingKey: "1", book: true }) && !M.menuItem({ ratingKey: "abs-9" }) && !M.menuItem({}),
      "not for a Tidal song, an audiobook, an Audiobookshelf item, or one with no library key");
    ok(!load({ can: false }).M.menuItem({ ratingKey: "123" }), "not offered to someone who isn't allowed");
  }

  console.log("An artist's videos");
  {
    const videos = [vid("a", { song: true }), vid("b", { song: true, have: true }), vid("c", { song: true, haveOther: true }),
      vid("d", { song: true, coming: true }), vid("e")];
    const E = load({ server: { "/api/tidarr/videos/artist/77": { artist: { library: "The Band", name: "The Band (Tidal)" }, videos },
      "/api/tidarr/states": { a: "", e: "queue" } } });
    await E.M.forArtist(77, "The Band"); await settle();
    const d = E.dialogs[0], ticked = d.ticks.filter((t) => t.checked).map((t) => videos[+t.dataset.i].id);
    ok(ticked.join() === "a", "ticked: only a song in the library with no video of it yet (not one you have, have another version of, or is on its way)");
    ok(d.ticks[3].disabled, "one already on its way can't be ticked");
    ok(/Ticked: the one of songs in your library/.test(d.html), "the message says how many are ticked");
    ok(E.S.tdr.e === "queue" && !("a" in E.S.tdr), "Tidarr's state is kept for those it knows, not for an empty one");
    ok(E.downloads.length === 1 && E.downloads[0].what === "“Video a”", "Download: the ticked one goes to Tidarr, named");
    const it = E.downloads[0].items[0];
    ok(it.kind === "video" && it.id === "a" && it.artist === "The Band" && it.album === "Album a" && it.year === 2001,
      "...as a video, under the library's name for the artist (not Tidal's), with its album and year");
  }
  {
    const E = load({ server: { "/api/tidarr/videos/artist/5": { artist: { library: "X", name: "X" }, videos: [vid("a", { album: "", year: 0 }), vid("b")] },
      "/api/tidarr/states": err("Tidarr's down") } });
    E.act = (d) => { d.ticks.forEach((t) => (t.checked = true)); };
    await E.M.forArtist(5, "X"); await settle();
    ok(E.dialogs.length === 1, "Tidarr not answering about states: the list still opens");
    ok(E.downloads[0].what === "2 videos" && E.downloads[0].items[0].album === null && E.downloads[0].items[0].year === null,
      "two ticked: both go, and a missing album or year is sent as nothing, not blank");
  }
  {
    const E = load({ server: { "/api/tidarr/videos/artist/5": { artist: { library: "X", name: "X" }, videos: [vid("a", { song: true })] }, "/api/tidarr/states": {} } });
    E.act = (d) => { d.ticks.forEach((t) => (t.checked = false)); };
    await E.M.forArtist(5, "X"); await settle();
    ok(E.downloads.length === 0 && E.toasts.includes("Nothing ticked"), "nothing ticked: nothing downloaded, and it says so");
    const C = load({ server: { "/api/tidarr/videos/artist/5": { artist: { library: "X", name: "X" }, videos: [vid("a", { song: true })] }, "/api/tidarr/states": {} } });
    C.cancel = true;
    await C.M.forArtist(5, "X"); await settle();
    ok(C.downloads.length === 0, "Cancel: nothing downloaded");
  }
  {
    const E = load({ server: { "/api/tidarr/videos/artist/5": { artist: { library: "X", name: "X" }, videos: [] }, "/api/tidarr/states": {} } });
    await E.M.forArtist(5, "X"); await settle();
    ok(E.dialogs[0].opt.ok === "" && E.dialogs[0].opt.cancel === "Close" && /Tidal has no videos/.test(E.dialogs[0].html),
      "no videos: says so, with only a Close button");
    const F = load({ server: { "/api/tidarr/videos/artist/5": err("Tidal isn't signed in") } });
    await F.M.forArtist(5, "X"); await settle();
    ok(F.dialogs.length === 0 && F.toasts.includes("Tidal isn't signed in"), "the server says no: its reason is shown, no list");
  }

  console.log("A song's video");
  {
    const one = load({ server: { "/api/tidarr/videos/track/9": { track: { title: "Song", artist: "Her" }, videos: [vid("a")] }, "/api/tidarr/states": {} } });
    await one.M.forTrack({ ratingKey: 9, title: "Song" }); await settle();
    ok(one.dialogs[0].ticks[0].checked, "Tidal has just the one: it's ticked");
    const two = load({ server: { "/api/tidarr/videos/track/9": { track: { title: "Song", artist: "Her" }, videos: [vid("a"), vid("b")] }, "/api/tidarr/states": {} } });
    two.cancel = true;
    await two.M.forTrack({ ratingKey: 9, title: "Song" }); await settle();
    ok(two.dialogs[0].ticks.every((t) => !t.checked), "Tidal has more than one: none ticked, they choose");
    const have = load({ server: { "/api/tidarr/videos/track/9": { track: { title: "Song", artist: "Her" }, have: 1, videos: [vid("a", { have: true })] }, "/api/tidarr/states": {} } });
    have.cancel = true;
    await have.M.forTrack({ ratingKey: 9, title: "Song" }); await settle();
    ok(!have.dialogs[0].ticks[0].checked && /you have one already/.test(have.dialogs[0].html), "the one they have already: not ticked, and it says they have it");
  }

  console.log("Where a download has got to");
  {
    const E = load({ server: { "/api/tidarr/videos/artist/5": { artist: { library: "X", name: "X" }, videos: [vid("a", { coming: true }), vid("b")] },
      "/api/tidarr/states": { a: "finished", b: "finished" } } });
    E.cancel = true;
    await E.M.forArtist(5, "X"); await settle();
    const h = E.dialogs[0].html;
    ok(h.includes("downloaded: moving it…") && h.includes("moved: Plex is adding it"),
      "finished and still expected: being moved; finished and not expected any more: moved, Plex is adding it");
  }

  console.log("Settings › Tidarr › Music videos");
  const found = [{ path: "L:/a.ts", artist: "A", title: "One", size: 2.5e9 }, { path: "L:/b.ts", artist: "B", title: "Two", size: 40e6, have: "Two.mp4" }];
  const status = (x = {}) => ({ ffmpeg: true, moved: [], scan: { found }, ...x });
  {
    const E = load({ server: { "/api/tidarr/videos/status": status(), "/api/tidarr/videos/nfo": { wanted: [] }, "/api/tidarr/videos/move": {} } });
    let html = "";
    E.act = (d, b) => { html = b.querySelector("#mvdFound").innerHTML; };
    await E.M.settings();
    ok(/2\.5 GB/.test(html) && /40 MB/.test(html), "sizes shown in GB from a gigabyte up, MB below");
    const moved = E.calls.find((c) => c[0] === "/api/tidarr/videos/move");
    ok(moved && moved[1].paths.join() === "L:/a.ts", "Move: only the ticked ones; one whose artist has that video already starts unticked");
    ok(E.dlgOk.disabled === false, "the dialog's button is left working afterwards");
  }
  {
    const E = load({ server: { "/api/tidarr/videos/status": status(), "/api/tidarr/videos/nfo": { wanted: [] } } });
    E.act = (d, b) => { const f = b.querySelector("#mvdFound"); f.innerHTML = f.innerHTML.replace(/ checked/g, ""); };
    await E.M.settings();
    ok(!E.calls.some((c) => c[0] === "/api/tidarr/videos/move") && E.toasts.includes("Nothing ticked"), "nothing ticked: nothing moved, and it says so");
  }
  {
    const E = load({ server: { "/api/tidarr/videos/status": status({ ffmpeg: false, scan: { found: [] } }), "/api/tidarr/videos/nfo": { wanted: [] } } });
    E.cancel = true;
    let st = "", ok1;
    E.act = (d, b) => { st = b.querySelector("#mvdStatus").innerHTML; ok1 = E.dlgOk.disabled; };
    await E.M.settings();
    ok(/ffmpeg isn't installed/.test(st), "no ffmpeg on the PC: it says so");
    ok(ok1 === true, "nothing found to move: the Move button can't be pressed");
  }
  {
    const E = load({ server: { "/api/tidarr/videos/status": status({ scan: { running: true } }), "/api/tidarr/videos/nfo": { wanted: [] } } });
    E.cancel = true;
    let scanOff;
    E.act = (d, b) => { scanOff = b.querySelector("#mvdScan").disabled; };
    await E.M.settings();
    ok(scanOff === true && E.timers > 0, "a look through the folder running: its button is off, and the page keeps checking");
  }
  {
    const wanted = [{ redo: false }, { redo: false }, { redo: true }];
    const E = load({ server: { "/api/tidarr/videos/status": status(), "/api/tidarr/videos/nfo": (b) => (b ? { written: [{ album: "A" }, {}], failed: [] } : { wanted }) } });
    E.cancel = true;
    let nfo;
    E.act = async (d, b) => { await new Promise((r) => setImmediate(r)); nfo = b.querySelector("#mvdNfo"); };
    await E.M.settings();
    ok(/2 music videos have no \.nfo file, and 1 \.nfo file StormAmp wrote has no album/.test(nfo.innerHTML) && /Them \(3\)/.test(nfo.innerHTML),
      ".nfo files: the missing ones and the ones without an album counted apart, and the button says how many");
    await nfo.querySelector("#mvdNfoGo").onclick({ currentTarget: {} });
    ok(E.toasts.some((t) => t === "Wrote 2 .nfo files (1 without an album: no song of theirs in your library by that title)"),
      "Write Them: says how many were written, and how many had no album");
  }
  {
    const wanted = [{ path: "M:\\MV\\A\\A - One.mp4", artist: "A", title: "One", redo: false },
      { path: "M:\\MV\\B\\B - <Two>.mkv", artist: "B", title: "<Two>", redo: false },
      { path: "M:\\MV\\C\\C - Three.mp4", artist: "C", title: "Three", redo: true }];
    const E = load({ server: { "/api/tidarr/videos/status": status(), "/api/tidarr/videos/nfo": (b) => (b ? { written: [{ album: "A" }], failed: [] } : { wanted }) } });
    E.cancel = true;
    let nfo;
    E.act = async (d, b) => { await new Promise((r) => setImmediate(r)); nfo = b.querySelector("#mvdNfo"); };
    await E.M.settings();
    const h = nfo.innerHTML;
    ok(/No \.nfo File \(2\)/.test(h) && /An \.nfo With No Album \(1\)/.test(h) && h.indexOf("A \u2013 One") < h.indexOf("An .nfo With No Album")
      && h.indexOf("C \u2013 Three") > h.indexOf("An .nfo With No Album"),
      ".nfo list: the videos named, the missing ones and the ones without an album each in a list of their own");
    ok(h.includes("B - &lt;Two&gt;.mkv") && h.includes("B \u2013 &lt;Two&gt;") && !h.includes("<Two>"), ".nfo list: each one's file name shown, and names escaped");
    const two = nfo.ones.find((x) => x.dataset.i === "1");
    await two.onclick();
    ok(JSON.stringify(E.calls.filter(([p, b]) => p === "/api/tidarr/videos/nfo" && b).map(([, b]) => b)) === JSON.stringify([{ paths: ["M:\\MV\\B\\B - <Two>.mkv"] }]),
      ".nfo list: a row's Write writes just that video");
  }
  {
    const E = load({ server: { "/api/tidarr/videos/status": err("StormAmp is restarting") } });
    await E.M.settings();
    ok(E.dialogs.length === 0 && E.toasts.includes("StormAmp is restarting"), "the server can't say how it's going: its reason shown, no dialog");
  }

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
