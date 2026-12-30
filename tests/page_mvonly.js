// Only Songs With Videos (static/app.js, 30 Dec 2026): the tick box over the library's pages and a playlist's, with the
// real code cut out of the file and run against stand-ins. Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "static", "app.js"), "utf8");
const cut = (a, b) => {
  const i = src.indexOf(a), j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(`app.js isn't in the shape this harness cuts (${a})`);
  return src.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const code = cut("function mvRk(t) {", "function mvTag(t) {") + cut("const MV_ONLY_VIEWS", "// link(kind, text)")
  + cut("function pvRows(find = true) {", "// Music on the device itself")
  + "\nreturn { mvOnly, mvBr, mvCut, mvAlbums, mvHas, mvOnlyShow, mvOnlyPlayed, pvRows };";

function load({ videos = ["1", "3"], view = "album", offline = false, remote = false } = {}) {
  const env = { drawn: [], video: [], change: null, boxes: { "#brMvOnly": { hidden: true }, "#pvMvOnly": { hidden: true } }, inputs: [{ checked: false }, { checked: false }], find: "" };
  const S = { offline, br: { stack: [{ view }], cache: new Map([["/api/browse/search?q=a&mv=1", 1], ["/api/browse/search?q=a", 2]]) }, pv: null };
  const g = { S, MVS: { set: videos && new Set(videos), albums: new Set(["10"]), artists: new Set(["20"]) },
    isTidal: (t) => !!t.tidal, isBook: () => false, remoteOn: () => remote, MV: { setOn: (v) => env.video.push(v) },
    $: (q) => env.boxes[q] || (q === "#pvFilter" ? { value: env.find } : { hidden: false, scrollTop: 0 }),
    document: { querySelectorAll: () => env.inputs, addEventListener: (t, f) => { if (t === "change") env.change = f; } },
    brScroll: () => 0, renderBrowse: () => env.drawn.push("library"), pvKeepScroll: () => env.drawn.push("playlist"),
    TF: { matcher: (w) => (w ? { hay: (h) => h.includes(w) } : null), hayOf: (t) => t.title }, pvSorters: {}, sorters: {} };
  Object.assign(env, { S }, new Function(...Object.keys(g), code)(...Object.values(g)));
  env.tick = (on) => env.change({ target: { checked: on, closest: (q) => (q === ".mv-only" ? {} : null) } });
  return env;
}
const T = [{ ratingKey: "1", title: "one" }, { ratingKey: "2", title: "two" }, { ratingKey: "3", title: "three" }, { ratingKey: "9", tidal: true, title: "four" }, { ratingKey: "x", tidal: true, lib: { ratingKey: 3 }, title: "five" }];
const names = (ts) => ts.map((t) => t.title).join();

let e = load();
e.mvOnlyShow();
ok(!e.boxes["#brMvOnly"].hidden && !e.boxes["#pvMvOnly"].hidden && !e.mvOnly(), "both boxes show, unticked");
ok(e.mvCut(T).length === 5 && e.mvAlbums([{ key: 10 }, { key: 11 }]).length === 2, "unticked: every song and album");
e.S.pv = { tracks: T, sort: "", desc: false };
e.tick(true);
ok(e.mvOnly() && e.inputs.every((b) => b.checked), "ticked on one page: ticked on both");
ok(e.drawn.join() === "playlist,library", "...and what's open is drawn again");
ok(!e.S.br.cache.has("/api/browse/search?q=a&mv=1") && e.S.br.cache.has("/api/browse/search?q=a"), "...its searches asked again, the others kept");
ok(names(e.mvCut(T)) === "one,three,five", "only the songs with a video (a Tidal row by the library's copy; one with none left out)");
ok(e.mvAlbums([{ key: 10 }, { key: 11 }]).length === 1, "only the albums with one");
ok(e.pvRows(true).map((r) => r.n).join() === "1,3,5" && e.pvRows(false).map((r) => r.n).join() === "1,3,5", "a playlist: shown and played alike, each with its own number");
e.find = "three";
ok(e.pvRows(true).length === 1 && e.pvRows(false).length === 3, "...and Find only finds: all of those with videos still play");
e.mvOnlyPlayed();
ok(e.video.join() === "true", "playing one turns the video on");
e.tick(false);
e.mvOnlyPlayed();
ok(e.mvCut(T).length === 5 && e.pvRows(false).length === 5 && e.video.length === 1, "unticked: all of them again, and the video's left as it is");

e = load({ view: "tdrArtist" }); e.tick(true);
ok(e.boxes["#brMvOnly"].hidden && !e.mvBr() && e.mvCut(T).length === 5, "a Tidal page: no box, nothing cut");
e = load({ videos: [] }); e.S.mvOnly = true; e.mvOnlyShow();
ok(e.boxes["#brMvOnly"].hidden && e.boxes["#pvMvOnly"].hidden && !e.mvOnly(), "no music videos at all: no box, and it can't be stuck on");
e = load({ videos: null }); e.S.mvOnly = true; e.mvOnlyShow();
ok(e.boxes["#pvMvOnly"].hidden && !e.mvOnly(), "not known yet: no box");
e = load({ remote: true }); e.tick(true); e.mvOnlyPlayed();
ok(e.video.length === 0, "controlling another player: this one's video is left alone");
e = load({ offline: true }); e.tick(true); e.mvOnlyPlayed();
ok(e.video.length === 0 && e.boxes["#brMvOnly"].hidden && !e.boxes["#pvMvOnly"].hidden, "offline: playlists can still be cut down, no video asked for");

console.log(fails ? `\n${fails} FAILED` : "\nall ok");
process.exit(fails ? 1 : 0);
