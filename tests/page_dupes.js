// Duplicate Songs (static/dupes.js), with the real code cut out of the file and run against a fake dialog and a fake
// server: no browser, no network. Run by tests/check_pages.py.
//
// What's checked: which tab opens first, what each tab lists, the search box, showing them 150 at a time, the notes
// on each copy (twice on one album, same folder, mixed formats, which other tabs it's under), Show in File Explorer
// only where it can, and what Play and the album's name do.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "dupes.js"), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = b === null ? s.length : s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

const body = '"use strict";\n' + cut(src, "const DUP = {", null, "dupes.js") +
  "\nreturn { DUP, dupesDialog, dupN, dupMatches, dupRender, dupGroup, dupClick };";

// the dialog's insides, as dupRender finds them
function box() {
  const rect = () => ({ left: 0, right: 300, width: 300 });
  const els = {
    "#dupKinds": { innerHTML: "", scrollLeft: 0, querySelector: () => null, getBoundingClientRect: rect },
    "#dupWhat": { textContent: "" }, "#dupList": { innerHTML: "" }, "#dupFind": {},
  };
  return { els, querySelector: (s) => els[s] };
}

function dupes(answer) {
  const env = { toasts: [], calls: [], queued: null, shown: null, closed: false, appSet: null, S: { app: "edit" }, b: box() };
  const glob = {
    TF: require("../static/textfold.js"),   // (textfold.js: the shared spelling rules, loaded first on the page)
    toast: (m, ms) => env.toasts.push(m),
    api: async (p, b) => { env.calls.push([p, b]); if (answer instanceof Error) throw answer; return typeof answer === "function" ? answer(p, b) : answer; },
    dialog: async (title, html, opts) => { env.title = title; env.html = html; opts.onOpen(env.b); return true; },
    esc: (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
    fmtDur: (ms) => (ms ? `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, "0")}` : ""),
    plural: (n, w) => `${n} ${n === 1 ? w : w + "s"}`,
    $: (s) => (s === "#dlgBody" ? env.b : s === "#dlg" ? { close: () => { env.closed = true; } } : null),
    playQueue: (t, i, from) => { env.queued = [t, i, from]; },
    closeNowPlaying: () => {}, S: env.S, setApp: async (a) => { env.appSet = a; env.S.app = a; },
    showInLibrary: (x) => { env.shown = x; }, setTimeout, clearTimeout,
  };
  const names = Object.keys(glob);
  env.X = new Function(...names, body)(...names.map((n) => glob[n]));
  return env;
}
const t = (o) => ({ artist: "Band", title: "Song", album: "Album", albumKey: "a1", ratingKey: "r", format: "FLAC", duration: 200000, ...o });
const group = (kinds, tracks, o = {}) => ({ artist: "Band", title: "Song", kinds, tracks, ...o });
const target = (attrs) => ({ closest: (sel) => { const m = sel.match(/^\[data-(\w+)\]$/); return m && m[1] in attrs ? { dataset: attrs[m[1]] } : null; } });

(async () => {
  console.log("Opening it");
  {
    const E = dupes(new Error("Plex isn't answering"));
    await E.X.dupesDialog();
    ok(E.toasts.includes("Plex isn't answering") && !E.html, "the server can't answer: its words shown, no dialog");
  }
  {
    const d = { counts: { "same-album": 0, "same-folder": 0, formats: 2 }, groups: [group(["formats"], [t({ format: "FLAC" }), t({ format: "MP3" })])],
      extra: 1, tracks: 12345 };
    const E = dupes(d);
    await E.X.dupesDialog();
    ok(E.X.DUP.kind === "formats", "no same-album ones: it opens on the first tab that has some");
    ok(/1 song in the library more than once \(1 extra copy\)/.test(E.html) && /12,345 tracks/.test(E.html), "the summary counts read right (one song, one extra copy, 12,345 tracks)");
    const k = E.b.els["#dupKinds"].innerHTML;
    ok(!/data-k="same-file"/.test(k) && /data-k="same-album"/.test(k), "the Same File tab only shows when there are some (the others always do)");
    const E2 = dupes({ counts: {}, groups: [], extra: 0, tracks: 0 });
    await E2.X.dupesDialog();
    ok(E2.X.DUP.kind === "same-album" && /None: nothing to tidy here/.test(E2.b.els["#dupList"].innerHTML), "none at all: Same Album, and it says there's nothing to tidy");
  }

  console.log("What each tab lists");
  {
    const gs = [];
    for (let n = 0; n < 400; n++) gs.push(group(["same-album"], [t({ title: "S" + n, ratingKey: "a" + n }), t({ title: "S" + n, ratingKey: "b" + n })], { title: "S" + n }));
    gs.push(group(undefined, [t({ artist: "Zed", album: "One" }), t({ artist: "Zed", album: "Two", albumKey: "a2" })], { kind: "albums", artist: "Zed", title: "Old" }));
    const E = dupes({ counts: { "same-album": 400, albums: 1 }, groups: gs, extra: 401, tracks: 900 });
    await E.X.dupesDialog();
    let list = E.b.els["#dupList"].innerHTML;
    ok((list.match(/<section/g) || []).length === 150 && /Show 150 More/.test(list) && /250 not shown yet/.test(list), "400 to show: the first 150, and Show 150 More (250 not shown yet)");
    await E.X.dupClick({ target: target({ more: {} }) });
    await E.X.dupClick({ target: target({ more: {} }) });
    list = E.b.els["#dupList"].innerHTML;
    ok((list.match(/<section/g) || []).length === 400 && !/data-more/.test(list), "Show More twice: all 400, and no more button");
    E.X.DUP.kind = "albums"; E.X.dupRender(E.b);
    list = E.b.els["#dupList"].innerHTML;
    ok((list.match(/<section/g) || []).length === 1 && /Zed/.test(list), "a group saying only its one kind (as older answers did) is still under its tab");
    ok(/On different albums/.test(E.b.els["#dupWhat"].textContent), "each tab says what it means");
    E.X.DUP.kind = "same-album"; E.X.DUP.q = "s39"; E.X.dupRender(E.b);
    list = E.b.els["#dupList"].innerHTML;
    ok((list.match(/<section/g) || []).length === 11, "searching \"s39\": just the songs it's in (S39, S390 to S399)");
    E.X.DUP.q = "nothing like it"; E.X.dupRender(E.b);
    ok(/None match/.test(E.b.els["#dupList"].innerHTML), "a search that finds none says so");
    E.X.DUP.q = "";
    ok(E.X.dupMatches(gs[0]), "an empty search matches everything");
  }

  console.log("The notes on each copy");
  {
    const E = dupes({ counts: {}, groups: [], extra: 0, tracks: 0, reveal: false });
    await E.X.dupesDialog();
    E.X.DUP.kind = "same-album";
    const g = group(["same-album", "same-folder", "formats"], [
      t({ file: "M:\\Music\\Band\\Album\\01 Song.flac", format: "FLAC", disc: 2, track: 3, year: 1999 }),
      t({ file: "M:\\Music\\Band\\Album\\01 Song.m4a", format: "M4A" }),
      t({ albumKey: "a9", album: "Hits", file: "M:\\Music\\Band\\Hits\\05 Song.mp3", format: "MP3", artist: "Band feat. X" })]);
    const h = E.X.dupGroup(g, 0);
    const rows = h.split("<li").slice(1);
    ok(/twice on this album/.test(rows[0]) && /twice on this album/.test(rows[1]) && !/twice on this album/.test(rows[2]), "twice on one album: those two copies say so, the other album's doesn't");
    ok(/>same folder</.test(rows[0]) && />same folder</.test(rows[1]) && !/>same folder</.test(rows[2]), "two files in one folder: those say same folder (folder names compared ignoring case)");
    ok((h.match(/dup-fmt-mixed/g) || []).length === 3, "formats differ: every copy's format is marked");
    ok(/also: <span[^>]*>same folder<\/span> <span[^>]*>formats<\/span>/.test(h) && !/also:[^<]*<span[^>]*>same album/.test(h), "\"also:\" names its other tabs, not the one showing");
    ok(/disc 2, track 3/.test(rows[0]) && /1999/.test(rows[0]) && /· Band feat\. X/.test(rows[2]) && !/· Band</.test(rows[0]), "disc and track, the year, and the artist only where it differs from the group's");
    ok(!/data-reveal/.test(h), "a server that can't show files (not the StormAmp PC): no Show in File Explorer");
    ok(!/data-copypath/.test(h), "...and on Windows no Copy Path either");
    E.X.DUP.d.copyPath = true;
    ok((E.X.dupGroup(g, 0).match(/data-copypath=/g) || []).length === 3, "a Linux server: Copy Path on each file");
    E.X.DUP.d.copyPath = false;
    E.X.DUP.d.reveal = true;
    ok((E.X.dupGroup(g, 0).match(/data-reveal=/g) || []).length === 3, "...one that can: each file can be shown");
    const same = E.X.dupGroup(group(["same-file"], [t({ file: "M:\\A\\x.flac" }), t({ file: "m:\\a\\X.FLAC" })]), 0);
    ok(!/>same folder</.test(same), "the same file listed twice isn't \"another copy in the same folder\"");
    // (dupes.py sends albumKey as null when Plex gave none, and doesn't count those as one album)
    const noAlbum = E.X.dupGroup(group(["formats"], [t({ albumKey: null, format: "FLAC" }), t({ albumKey: null, format: "MP3" })]), 0);
    ok(!/twice on this album/.test(noAlbum), "two copies with no album key at all aren't \"twice on this album\"");
  }

  console.log("Play, the album, Show in File Explorer");
  {
    const g = group(["same-album"], [t({ ratingKey: "r1", album: "Album" }), t({ ratingKey: "r2", album: "Album" })], { title: "Song" });
    const E = dupes((p) => (p === "/api/library/reveal" ? {} : { counts: { "same-album": 1 }, groups: [g], extra: 1, tracks: 2 }));
    await E.X.dupesDialog();
    await E.X.dupClick({ target: target({ dplay: { dplay: "0:1" } }) });
    ok(E.queued && E.queued[1] === 1 && E.queued[0].length === 2 && E.queued[0][0] !== g.tracks[0] && E.queued[2] === "Duplicates: Song",
      "Play: all its copies queued (copies of them), from the one pressed, named for the song");
    await E.X.dupClick({ target: target({ dalbum: { dalbum: "0:1" } }) });
    ok(E.closed && E.appSet === "play" && E.shown.view === "album" && E.shown.key === "a1" && E.shown.focus === "r2", "the album's name: the dialog shuts, the player opens on that album, with that song picked out");
    await E.X.dupClick({ target: target({ reveal: { reveal: "M:\\x.flac" } }) });
    ok(E.calls.some((c) => c[0] === "/api/library/reveal" && c[1].file === "M:\\x.flac") && E.toasts.includes("Shown in File Explorer"), "Show in File Explorer asks the server for that file");
  }

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
