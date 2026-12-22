"use strict";
// Harness for check_multisel.py: runs the real static/multisel.js in node with stand-ins for the page around it,
// and checks what each kind of song can have done to it, and the batch remove's one write.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

// (node check_multisel.js <file>: runs another copy, e.g. the one from before a fix, to see the checks fail on it)
const src = fs.readFileSync(process.argv[2] || path.join(__dirname, "..", "static", "multisel.js"), "utf8");
let bad = 0;
const ok = (cond, what) => { console.log(`${cond ? "ok  " : "BAD "} ${what}`); if (!cond) bad++; };

// ---- a small stand-in page: elements with children, classes, data-, closest and querySelectorAll for the few
// selectors multisel.js asks for (its selection, tick boxes and bar are run for real against it, below)
const matchOne = (e, s) => {
  s = s.trim();
  let m;
  if (s === "#pvTbl thead .msel-all") return e.cls.has("msel-all");
  if ((m = /^(\w+)?\[data-([\w-]+)\]$/.exec(s))) return (!m[1] || e.tagName === m[1].toUpperCase()) && m[2].replace(/-(\w)/g, (_, c) => c.toUpperCase()) in e.dataset;
  if ((m = /^\.([\w-]+)$/.exec(s))) return e.cls.has(m[1]);
  if (/^\w+$/.test(s)) return e.tagName === s.toUpperCase();
  // (a tag, classes and data- attributes together, as the library browser's rows are asked for:
  // "li.ytm-song[data-ytm-id]", ".al-trk[data-play-row]")
  if (s && (m = /^(\w+)?((?:\.[\w-]+)*)((?:\[data-[\w-]+\])*)$/.exec(s))) {
    return (!m[1] || e.tagName === m[1].toUpperCase())
      && m[2].split(".").filter(Boolean).every((k) => e.cls.has(k))
      && (m[3].match(/data-[\w-]+/g) || []).every((d) => d.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase()) in e.dataset);
  }
  return false;
};
const matches = (e, sel) => sel.split(",").some((s) => matchOne(e, s));
class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase(); this.dataset = {}; this.children = []; this.parentElement = null; this.style = {};
    this.cls = new Set(); this.attrs = {}; this.innerHTML = ""; this.offsetHeight = 40; this.value = "";
    const c = this.cls;
    this.classList = { toggle: (k, on) => ((on ?? !c.has(k)) ? c.add(k) : c.delete(k)), add: (k) => c.add(k), remove: (k) => c.delete(k), contains: (k) => c.has(k) };
  }
  set className(v) { this.cls.clear(); for (const k of String(v).split(/\s+/)) if (k) this.cls.add(k); }
  get className() { return [...this.cls].join(" "); }
  append(...xs) { for (const x of xs) { x.remove(); x.parentElement = this; this.children.push(x); } }
  appendChild(x) { this.append(x); return x; }
  prepend(x) { x.remove(); x.parentElement = this; this.children.unshift(x); }
  remove() { const p = this.parentElement; if (p) { p.children = p.children.filter((x) => x !== this); this.parentElement = null; } }
  get firstElementChild() { return this.children[0] || null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  contains(el) { for (let e = el; e; e = e.parentElement) if (e === this) return true; return false; }
  getClientRects() { return this.unshown ? [] : [1]; }   // (unshown: in the page but not on show, as a closed album's songs)
  closest(sel) { for (let e = this; e; e = e.parentElement) if (matches(e, sel)) return e; return null; }
  matches(sel) { return matches(this, sel); }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  querySelectorAll(sel) { return sel.startsWith(":scope > ") ? this.children.filter((c) => matches(c, sel.slice(9))) : this.all().filter((e) => matches(e, sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
const page = { listeners: {}, mos: [] };
const body = new El("body"), scroller = new El("html");
const pvBody = new El("tbody"), pvTh = new El("th"), pvFilter = new El("input");
pvTh.cls.add("c-num");
const qList = new El("ul"), qFilter = new El("input");
const brBody = new El("div");                          // (the library browser: search results, phone songs, service rows)
const DOM = { "#pvBody": pvBody, "#pvTbl thead th.c-num": pvTh, "#pvFilter": pvFilter, "#qList": qList, "#qFilter": qFilter, "#brBody": brBody };

const S = { can: {}, offline: false, pv: null, br: { stack: [], cache: new Map() }, pl: { queue: [], i: 0 } };
const have = new Set(["9002"]);                        // (on this device already)
const ctx = {
  console, Map, Set, Math, String, Number, JSON, Date, Array, Object, Promise, setTimeout, clearTimeout,
  setInterval: () => 0, clearInterval() {},
  S, document: { addEventListener(type, f) { (page.listeners[type] ||= []).push(f); }, querySelectorAll: () => [], activeElement: null,
    createElement: (t) => new El(t), body, scrollingElement: scroller },
  $: (sel) => {
    if (sel === "#pvTbl .msel-all.on") { const b = pvTh.querySelector(":scope > .msel-all"); return b && b.cls.has("on") ? b : null; }
    return DOM[sel] || null;
  },
  getComputedStyle: () => ({}), getSelection: () => null,
  plural: (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`,
  isBook: (t) => !!t.book, isTidal: (t) => !!t.tidal,
  playable: (t) => !t.extOnly && (!S.offline || have.has(String(t.ratingKey)) || !!t.local),
  pvPlayable: (t) => !t.extOnly, pvSong: (t) => t,
  tdrCanStream: () => false, tdrQueueTrack: (t) => t.lib || { ratingKey: "tidal-" + t.id, tidal: t.id },
  tdrNoGet: (t) => !!t.atmos, tdrCanAddPl: (t) => !!S.can.tidalDownload && !S.offline && /^\d+$/.test(String(t.id)),
  Offline: { can: true, has: (rk) => have.has(String(rk)) },
  toast() {}, isTouch: () => false,
  matchMedia: () => ({ matches: true, addEventListener() {} }), requestAnimationFrame: (f) => setTimeout(f, 0),
  MutationObserver: class { constructor(f) { this.f = f; this.on = false; page.mos.push(this); } observe() { this.on = true; } disconnect() { this.on = false; } },
};
ctx.window = ctx;
ctx.ITEM_ID = new WeakMap();                           // (app.js: a playlist entry's own id, beside its song)
ctx.qCuts = 0;                                         // (player.js: songs Up Next's refill has cut off the front)
vm.createContext(ctx);
// (audit 18 Dec: YtmSel is the real one, cut out of static/ytmfind.js with the few things it uses beside it - it was a
// stand-in here, so a video row passing for a song went unseen. ytSeen: the rows YouTube Music has drawn, by id;
// ytSent: what was sent to its song download)
const ytmSrc = fs.readFileSync(path.join(__dirname, "..", "static", "ytmfind.js"), "utf8");
const ytmSel = /\n  window\.YtmSel = \{[\s\S]*?\n  \};/.exec(ytmSrc);
ok(!!ytmSel, "ytmfind.js: YtmSel found, to run as it is");
ctx.ytSeen = {}; ctx.ytSent = [];
vm.runInContext(`(() => {
  const seen = ytSeen, st = {}, VID = /^[A-Za-z0-9_-]{11}$/, dlOn = () => !!S.can?.ytmDownload && !S.offline;
  const download = (what) => { ytSent.push(...what.songs); }, addAlbumPl = () => {};
  ${ytmSel ? ytmSel[0] : ""}
})();`, ctx);
vm.runInContext(src, ctx);
const T = ctx.MSel._t;

const lib = { ratingKey: "9001", title: "Halo" };
const libHave = { ratingKey: "9002", title: "Yellow" };
const phone = { ratingKey: "local-5", title: "Voice Memo", local: true };
const book = { ratingKey: "9100", title: "Chapter 1", book: "b1" };
const tdOnly = { id: "77001", title: "Halo (Tidal Only)", lib: null };
const tdAtmos = { id: "77003", title: "Halo (Atmos)", lib: null, atmos: true };
const tdMine = { id: "77002", title: "Halo", lib };
const ytOnly = { id: "bbbbbbbbbb2", title: "Halo (Live)", lib: null };
const ytMine = { id: "aaaaaaaaaa1", title: "Halo", lib };
const it = (src, t, extra = {}) => ({ key: src + (t.id || t.ratingKey), src, t, ...extra });

// what goes in a playlist
ok(T.libOf(it("lib", lib)) === lib, "a library song goes in a playlist as itself");
ok(T.libOf(it("tdr", tdMine)) === lib && T.libOf(it("ytm", ytMine)) === lib, "a Tidal or YouTube Music song you have goes in as your copy");
ok(T.libOf(it("tdr", tdOnly)) === null && T.libOf(it("ytm", ytOnly)) === null, "one you haven't got isn't a library song");
ok(T.libOf(it("lib", book)) === null, "a book chapter never goes in a playlist");
ok(T.libOf(it("lm", phone)) === phone, "a phone song goes to the playlist window (its phone playlists)");
ok(T.libOf(it("q", { ratingKey: "tidal-1", tidal: "1", fallback: lib })) === lib, "a Tidal song in the queue goes in as your copy");

// downloads
ok(!T.svcAddable(it("tdr", tdOnly)), "Tidal-only: no download-and-add without the Tidal download grant");
S.can = { tidalDownload: true, ytmDownload: true };
ok(T.svcAddable(it("tdr", tdOnly)) && T.svcAddable(it("ytm", ytOnly)), "with the grants, a service song you haven't got can be added (downloaded first)");
ok(!T.svcAddable(it("tdr", tdMine)), "one you have goes in as yours, not downloaded again");
ok(T.tidalId(it("tdr", tdOnly)) === "77001", "Get From Tidal: its Tidal id");
ok(T.tidalId(it("tdr", tdMine)) === null, "Get From Tidal: not one you have");
ok(T.tidalId(it("tdr", tdAtmos)) === null, "Get From Tidal: not an Atmos one Tidarr won't get");
ok(T.tidalId(it("lib", lib)) === null, "Get From Tidal: not a library song");
ok(T.ytmSong(it("ytm", ytOnly)) === ytOnly && T.ytmSong(it("ytm", ytMine)) === null, "Get From YouTube Music: only ones you haven't got");
S.pv = { kind: "ext", svc: "ytm" };
const ytRow = { extOnly: true, ext: "cccccccccc3", title: "Song", artist: "A", album: "B", duration: 1 };
ok(T.ytmSong(it("pv", ytRow, { n: 1 }))?.id === "cccccccccc3", "a YouTube Music playlist's song you haven't got: downloaded by its video id");
ok(T.tidalId(it("pv", ytRow, { n: 1 })) === null, "...and never sent to Tidarr");
S.pv = { kind: "ext", svc: "tidal" };
ok(T.tidalId(it("pv", { extOnly: true, ext: "123", title: "x" }, { n: 1 })) === "123", "a Tidal playlist's song you haven't got: downloaded by its Tidal id");
ok(T.ytmSong(it("pv", { extOnly: true, ext: "123", title: "x" }, { n: 1 })) === null, "...and never sent to yt-dlp");
S.can = { tidalDownload: false, ytmDownload: false };
ok(T.tidalId(it("tdr", tdOnly)) === null && T.ytmSong(it("ytm", ytOnly)) === null, "no grant, no service downloads");
S.can = { tidalDownload: true, ytmDownload: true };
S.offline = true;
ok(T.tidalId(it("tdr", tdOnly)) === null && T.ytmSong(it("ytm", ytOnly)) === null && !T.svcAddable(it("tdr", tdOnly)), "offline: no service downloads or adds");
S.offline = false;
ok(T.phoneDl(it("lib", lib)) === lib, "Download: a library song not on this device");
ok(T.phoneDl(it("lib", libHave)) === null, "Download: not one already on it");
ok(T.phoneDl(it("lm", phone)) === null, "Download: never a phone song (it's on the phone)");
ok(T.phoneDl(it("tdr", tdOnly)) === null, "Download: never a Tidal-only song");

// the queue
S.pv = { kind: "playlist" };
ok(T.queueOf(it("lib", lib)) === lib && T.queueOf(it("pv", lib, { n: 1 })) === lib, "Play Next / Add to Queue: library songs");
ok(T.queueOf(it("ytm", ytOnly)) === null, "Play Next: a YouTube Music song you haven't got can't play here");
ok(T.queueOf(it("ytm", ytMine)) === lib, "Play Next: one you have plays your copy");
S.offline = true;
ok(T.queueOf(it("lib", lib)) === null && T.queueOf(it("lib", libHave)) === libHave, "offline: only songs on this device");
S.offline = false;

// Remove From This Playlist: one write for them all
const items = ["1", "2", "3", "2", "4"].map((rk, i) => ({ itemId: "i" + i, ratingKey: rk }));
let r = T.removeFrom(items, [{ t: { ratingKey: "2" }, at: 1 }, { t: { ratingKey: "4" }, at: 4 }]);
ok(JSON.stringify(r.keep.map((x) => x.itemId)) === JSON.stringify(["i0", "i2", "i3"]), "removes the copy at its place, not the other copy of the same song");
ok(r.gone.map((g) => g.pos).join() === "1,4", "says where each was (for Undo)");
r = T.removeFrom(items, [{ t: { ratingKey: "2" }, at: 3 }, { t: { ratingKey: "2" }, at: 1 }]);
ok(r.keep.map((x) => x.ratingKey).join() === "1,3,4", "both copies selected: both go");
r = T.removeFrom([{ itemId: "a", ratingKey: "9" }, ...items], [{ t: { ratingKey: "3" }, at: 2 }]);
ok(r.keep.length === 5 && !r.keep.some((x) => x.ratingKey === "3"), "a song moved since (one added before it elsewhere): its nearest copy goes, nothing else");
r = T.removeFrom(items, [{ t: { ratingKey: "8" }, at: 0 }]);
ok(r.keep === null && !r.gone.length, "gone from the playlist already: no write at all");

// ---- selecting on a playlist's page, run for real: the ticks, the list read again under them, and Find
// (audit 2026-12-11, 9 and 10)
const asked = [], wrote = [];
let serverItems = null;
let answer = true;
Object.assign(ctx, {
  esc: (s) => String(s), pvRemovable: () => true, pvKeepScroll() {}, LATER: "saved for later", LATER_FULL: "full",
  Later: { op: () => 1 },
  async dialog(title, html) { asked.push(html); return answer; },
  // (Plex's playlist is the page's: the change is worked out on it, as pvChange does, and kept)
  async pvChange(pid, change) {
    // (Plex's list: the page's, or one changed elsewhere meanwhile - serverItems)
    const items = serverItems || S.pv.tracks.map((t, i) => ({ itemId: ctx.ITEM_ID.get(t) || "i" + i, ratingKey: t.ratingKey }));
    const keep = change(items);
    if (!keep) return null;
    wrote.push({ before: items.map((x) => x.ratingKey), after: keep.map((x) => x.ratingKey) });
    return { r: { verified: true }, name: S.pv.title };
  },
});
const song = (rk, title = "Song " + rk) => ({ ratingKey: String(rk), title, artist: "A", album: "B" });
// the playlist drawn, as app.js renderPv does (Find keeps only the matching rows; data-k is the row's place on show)
function draw() {
  const q = pvFilter.value.trim().toLowerCase();
  S.pv.rows = S.pv.tracks.map((t, i) => ({ t, n: i + 1 })).filter((r) => !q || `${r.t.title} ${r.t.artist} ${r.t.album}`.toLowerCase().includes(q));
  if (S.pv.desc) S.pv.rows.reverse();                  // (sorted the other way: renderPv's order)
  for (const c of pvBody.children.slice()) c.remove();
  S.pv.rows.forEach((r, k) => {
    const tr = new El("tr"); tr.dataset.k = String(k); tr.rk = r.t.ratingKey;
    const td = new El("td"); td.cls.add("c-num"); tr.append(td);
    pvBody.append(tr);
  });
  for (const mo of page.mos) if (mo.on) mo.f([]);     // (the page's MutationObservers hear of it)
}
const rowOf = (rk, copy = 0) => pvBody.children.filter((r) => r.rk === String(rk))[copy];
const click = (target, mods = {}) => {
  for (const f of page.listeners.click || []) f({ target, ctrlKey: false, metaKey: false, shiftKey: false, ...mods, preventDefault() {}, stopImmediatePropagation() {} });
};
const tick = (rk, copy = 0) => click(rowOf(rk, copy).children[0]);
const ticked = () => pvBody.children.filter((r) => r.cls.has("msel")).map((r) => r.rk);
const barEl = () => body.children.find((c) => c.attrs.id === "mselBar" || c.id === "mselBar") || body.children.find((c) => c.cls.has("msel-bar"));
const barText = () => (barEl()?.innerHTML || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const press = async (act) => { barEl().onclick({ target: { closest: () => ({ dataset: { ms: act }, disabled: false }) } }); await new Promise((r) => setTimeout(r, 0)); };

(async () => {
  S.can = {}; S.offline = false; S.app = "play";
  // 9: the list read again with songs put back above the ticked ones (Undo, a sync): the ticks stay on their songs
  S.pv = { kind: "playlist", pid: "50", title: "P", tracks: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => song(n)), rows: [] };
  draw();
  ctx.MSel.startIn("pvBody");
  tick(5); tick(6);
  ok(ticked().join() === "5,6", "ticks show on the songs clicked");
  S.pv.tracks = [10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => song(n));   // (pvReload: new tracks on the same S.pv)
  draw();
  ok(ticked().join() === "5,6", `read again with 3 songs above them: the ticks stay on the same songs (shown ticked: ${ticked().join()})`);
  ok(/\b2 Selected\b/.test(barText()), "...and the bar still says 2 Selected");
  answer = true; asked.length = 0; wrote.length = 0;
  await press("pvrm");
  const w = wrote[0], gone = [];
  if (w) { const left = w.after.slice(); for (const x of w.before) { const i = left.indexOf(x); if (i >= 0) left.splice(i, 1); else gone.push(x); } }
  ok(!!w && gone.join() === "5,6", `Remove takes exactly the songs shown ticked (took ${gone.join() || "none"})`);

  // a song in the playlist twice: the second copy ticked stays the second copy when the list moves
  S.pv = { kind: "playlist", pid: "51", title: "Q", tracks: [1, 2, 1, 3].map((n) => song(n)), rows: [] };
  draw();
  ctx.MSel.startIn("pvBody");
  tick(1, 1);
  S.pv.tracks = [9, 1, 2, 1, 3].map((n) => song(n));
  draw();
  const tk = pvBody.children.map((r, i) => (r.cls.has("msel") ? i : -1)).filter((i) => i >= 0);
  ok(tk.join() === "3", `two copies of a song: the second copy's tick stays on the second copy (row ${tk.join()})`);
  wrote.length = 0;
  await press("pvrm");
  ok(wrote[0] && wrote[0].after.join() === "9,1,2,3", `...and Remove takes that copy, not the first (left ${wrote[0]?.after.join()})`);

  // a ticked song taken out elsewhere: its tick goes, and nothing else gets it
  S.pv = { kind: "playlist", pid: "52", title: "R", tracks: [1, 2, 3, 4].map((n) => song(n)), rows: [] };
  draw();
  ctx.MSel.startIn("pvBody");
  tick(2); tick(4);
  S.pv.tracks = [1, 3, 4].map((n) => song(n));
  draw();
  ok(ticked().join() === "4" && /\b1 Selected\b/.test(barText()), `a ticked song gone from the playlist: its tick is dropped, not moved (shown ticked: ${ticked().join()})`);
  ctx.MSel.stop();

  // 10, as changed 2026-12-18 (the owner: "the multi select needs to survive filter changes"): songs ticked, then
  // hidden by Find, stay ticked and are done too; the bar says how many are hidden; Only Showing does just those showing
  const F = () => [song(1), song(2), song(3), song(4, "Live One"), song(5, "Live Two"), song(6)];
  S.pv = { kind: "playlist", pid: "53", title: "F", tracks: F(), rows: [] };
  pvFilter.value = ""; draw();
  ctx.MSel.startIn("pvBody");
  tick(1); tick(2); tick(3);
  pvFilter.value = "live"; draw();
  ok(ctx.MSel.on && ctx.MSel.count() === 3 && /\b3 Selected \(3 Hidden\)/.test(barText()), `filtered: the selection stays, and the bar says so straight away ("${barText().slice(0, 60)}")`);
  await press("all");                                   // (Select All: the rows showing)
  ok(ticked().join() === "4,5", "Select All ticks the 2 songs showing");
  const allB = pvTh.querySelector(":scope > .msel-all");
  ok(!!allB && allB.cls.has("on"), "the header box shows all ticked (every song showing is)");
  ok(/\b5 Selected \(3 Hidden\)/.test(barText()) && /Only Showing/.test(barText()), `the bar: 5 Selected (3 Hidden), and Only Showing ("${barText().slice(0, 80)}")`);
  pvFilter.value = ""; draw();
  ok(ticked().join() === "1,2,3,4,5" && /\b5 Selected\b/.test(barText()) && !/Hidden|Only Showing/.test(barText()), `Find cleared: all 5 show ticked (${ticked().join()})`);
  pvFilter.value = "live"; draw();
  asked.length = 0; wrote.length = 0; answer = true;
  await press("pvrm");
  ok(asked.length === 1 && /Take 5 songs/.test(asked[0]) && /3 of them are hidden by Find/.test(asked[0]), `the Remove question says 5, 3 of them hidden by Find (${asked[0] || "not asked"})`);
  ok(wrote[0] && wrote[0].after.join() === "6", `all 5 ticked are removed, hidden ones too (left ${wrote[0]?.after.join()})`);

  // Only Showing: just the ones showing are done, and the question says the hidden ones stay in
  S.pv = { kind: "playlist", pid: "55", title: "F2", tracks: F(), rows: [] };
  pvFilter.value = ""; draw();
  ctx.MSel.startIn("pvBody");
  tick(1); tick(2); tick(3);
  pvFilter.value = "live"; draw();
  tick(4); tick(5);
  await press("only");
  ok(/\b2 of 5 Selected\b/.test(barText()), `Only Showing: the bar says 2 of 5 ("${barText().slice(0, 60)}")`);
  asked.length = 0; wrote.length = 0; answer = true;
  await press("pvrm");
  ok(asked.length === 1 && /Take 2 songs/.test(asked[0]) && /3 more ticked songs are hidden by Find: they stay in/.test(asked[0]), `...the Remove question says 2, and that 3 stay in (${asked[0] || "not asked"})`);
  ok(wrote[0] && wrote[0].after.join() === "1,2,3,6", `...only the 2 showing are removed (left ${wrote[0]?.after.join()})`);

  // one shown, one hidden: asked first, so the hidden one isn't a surprise
  S.pv = { kind: "playlist", pid: "54", title: "G", tracks: [song(1), song(2, "Live")], rows: [] };
  pvFilter.value = ""; draw();
  ctx.MSel.startIn("pvBody");
  tick(1);
  pvFilter.value = "live"; draw();
  tick(2);
  asked.length = 0; wrote.length = 0; answer = false;
  await press("pvrm");
  ok(asked.length === 1 && /Take 2 songs/.test(asked[0]) && /1 of them is hidden by Find/.test(asked[0]) && !wrote.length, "one song showing, one hidden: asked first, and No removes nothing");
  // Select None (the header box) unticks the ones showing, and leaves the hidden one ticked
  click(pvTh.querySelector(":scope > .msel-all"));
  ok(ctx.MSel.on && ctx.MSel.count() === 1 && !ticked().length, "Select None unticks the songs showing; the one Find hides stays ticked");
  pvFilter.value = ""; draw();
  ok(ticked().join() === "1", "Find cleared: the hidden tick shows again");
  ctx.MSel.stop();

  // Shift-click over a filtered list: the run as it shows, not the songs hidden in between; sorting keeps the ticks
  S.pv = { kind: "playlist", pid: "56", title: "R", tracks: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => song(n, n % 2 ? "Odd " + n : "Even " + n)), rows: [] };
  pvFilter.value = "even"; draw();
  ctx.MSel.startIn("pvBody");
  tick(2);
  click(rowOf(6).children[0], { shiftKey: true });
  ok(ticked().join() === "2,4,6", `Shift-click with Find: the run as shown (${ticked().join()})`);
  pvFilter.value = ""; draw();
  ok(ticked().join() === "2,4,6" && ctx.MSel.count() === 3, `Find cleared: the songs between weren't ticked (${ticked().join()})`);
  S.pv.desc = true; draw();
  ok(ticked().join() === "6,4,2" && /\b3 Selected\b/.test(barText()), `sorted the other way: the same songs ticked (${ticked().join()})`);
  click(rowOf(7).children[0], { shiftKey: true });          // (anchor still 2, the last plain click: 7 down to 2 as shown now)
  ok(ticked().join() === "7,6,5,4,3,2", `Shift-click in the sorted order: the run as it shows now (${ticked().join()})`);
  S.pv.desc = false;
  ctx.MSel.stop();
  ok(!ctx.MSel.on && ctx.MSel.count() === 0, "Cancel (stop) clears the selection");
  pvFilter.value = "";

  // ---- review 2026-12-11 (c): copies of a song told apart by their own playlist entry ids, not by order
  const withIds = (pairs) => pairs.map(([rk, id]) => { const t = song(rk); ctx.ITEM_ID.set(t, id); return t; });
  S.pv = { kind: "playlist", pid: "60", title: "D", tracks: withIds([[1, "a"], [2, "b"], [1, "c"], [3, "d"]]), rows: [] };
  draw();
  ctx.MSel.startIn("pvBody");
  tick(1, 0);                                           // (the first copy: entry a)
  S.pv.tracks = withIds([[2, "b"], [1, "c"], [3, "d"]]);  // (that copy taken out on another device)
  draw();
  ok(!ticked().length && /\b0 Selected\b/.test(barText()), `the ticked copy taken out elsewhere: its tick goes, not onto the other copy (shown ticked: ${ticked().join() || "none"})`);
  ctx.MSel.stop();
  S.pv = { kind: "playlist", pid: "61", title: "E", tracks: withIds([[1, "a"], [2, "b"], [1, "c"], [3, "d"]]), rows: [] };
  draw();
  ctx.MSel.startIn("pvBody");
  tick(1, 1);                                           // (the second copy: entry c)
  serverItems = [{ itemId: "b", ratingKey: "2" }, { itemId: "c", ratingKey: "1" }, { itemId: "d", ratingKey: "3" }];   // (Plex: a gone meanwhile)
  wrote.length = 0;
  await press("pvrm");
  ok(wrote[0] && wrote[0].after.join() === "2,3", `Remove takes the entry ticked, by its id, though the list moved (left ${wrote[0]?.after.join()})`);
  S.pv = { kind: "playlist", pid: "62", title: "H", tracks: withIds([[1, "a"], [2, "b"], [1, "c"]]), rows: [] };
  draw();
  ctx.MSel.startIn("pvBody");
  tick(1, 0);
  serverItems = [{ itemId: "b", ratingKey: "2" }, { itemId: "c", ratingKey: "1" }];          // (entry a gone meanwhile)
  wrote.length = 0;
  await press("pvrm");
  ok(!wrote.length, "the entry ticked gone meanwhile: the other copy isn't taken instead");
  serverItems = null;
  ctx.MSel.stop();

  // ---- review 2026-12-11 (d): queue ticks stay when Up Next's refill trims songs off the front
  S.pl = { queue: [101, 102, 103, 104, 105, 106, 107, 108, 109, 110].map((n) => song(n)), i: 5, orig: null };
  Object.assign(ctx, { qFind: (t, k) => (S.pl.queue[k] === t ? k : S.pl.queue.indexOf(t)), shiftMarks() {}, queueChanged() {} });
  const drawQ = (from) => {
    for (const c of qList.children.slice()) c.remove();
    for (let k = from; k < S.pl.queue.length; k++) { const li = new El("li"); li.dataset.q = String(k); li.rk = S.pl.queue[k].ratingKey; qList.append(li); }
    for (const mo of page.mos) if (mo.on) mo.f([]);
  };
  const qTicked = () => qList.children.filter((r) => r.cls.has("msel")).map((r) => r.rk);
  drawQ(3);
  ctx.MSel.startIn("qList");
  click(qList.children.find((r) => r.rk === "108")); click(qList.children.find((r) => r.rk === "109"));
  ok(qTicked().join() === "108,109", "queue: ticks show on the songs clicked");
  S.pl.queue = S.pl.queue.slice(2); S.pl.i = 3; ctx.qCuts += 2;   // (a refill cut 2 songs off the front)
  drawQ(1);
  ok(qTicked().join() === "108,109" && /\b2 Selected\b/.test(barText()) && !/Hidden/.test(barText()),
    `queue trimmed at the front: the ticks stay on their songs (shown ticked: ${qTicked().join() || "none"}; "${barText().slice(0, 60)}")`);
  await press("qrm");
  ok(!S.pl.queue.some((t) => t.ratingKey === "108" || t.ratingKey === "109") && S.pl.queue.length === 6, "Remove From Queue takes those two songs");
  ctx.MSel.stop();

  // ---- audit 18 Dec: the library browser (search results), which nothing here ran. Phone and PC songs across new
  // searches, a list with a song twice, a closed album's songs, and YouTube Music's video rows.
  // LocalUI: local.js's own `repeated`, cut out of it, over a stand-in list (L.list: what the phone part last drew)
  const L = { list: [] };
  const lmSrc = fs.readFileSync(path.join(__dirname, "..", "static", "local.js"), "utf8");
  const rep = /\n    repeated: \(t\) => \{[\s\S]*?\n    \},/.exec(lmSrc);
  ok(!!rep, "local.js: LocalUI.repeated found, to run as it is");
  ctx.lmL = L;
  vm.runInContext(`(() => { const L = lmL, rep = { of: null, twice: new Set() };
    window.LocalUI = { trackAt: (i) => L.list?.[i] || null, ${rep ? rep[0] : ""} }; })();`, ctx);
  const queued = [];
  Object.assign(ctx, { addToQueue: (ts) => queued.push(...ts), playNext: (ts) => queued.push(...ts) });
  const lsong = (id, title = "Phone " + id) => ({ ratingKey: "lcl_" + id, title, artist: "A", album: "B", local: true });
  // the phone part of a search drawn, as local.js lmFind does: the list replaced, each row numbered by its place in it
  const drawLm = (list) => {
    L.list = list;
    for (const c of brBody.children.slice()) c.remove();
    list.forEach((t, i) => {
      const li = new El("li"); li.className = "al-trk"; li.dataset.playRow = t.ratingKey; li.rk = t.ratingKey;
      const more = new El("button"); more.dataset.lmMore = String(i);
      li.append(more); brBody.append(li);
    });
    for (const mo of page.mos) if (mo.on) mo.f([]);
  };
  const brTicked = () => brBody.children.filter((r) => r.cls.has("msel")).map((r) => r.rk);
  const brRowOf = (rk, copy = 0) => brBody.children.filter((r) => r.rk === rk)[copy];
  const ctrl = (row) => click(row, { ctrlKey: true });
  const X = lsong(7, "Abacus"), A1 = lsong(1), B1 = lsong(2), C1 = lsong(3), D1 = lsong(4);
  S.br.stack = [{ view: "search" }];                    // (a new search keeps the same browse level: the selection's scope)
  S.can = {}; S.offline = false; S.pv = null;
  drawLm([A1, B1, C1, X]);                             // (search "ab": X is the 4th row)
  ctrl(brRowOf(X.ratingKey));
  ok(ctx.MSel.on && brTicked().join() === X.ratingKey, "search: a phone song ticked shows ticked");
  drawLm([X, D1]);                                     // (search "abc": X is the 1st row now)
  ok(brTicked().join() === X.ratingKey, `a new search that still lists it: it shows ticked (shown ticked: ${brTicked().join() || "none"})`);
  ok(/\b1 Selected\b/.test(barText()) && !/Hidden/.test(barText()), `...counted once, and not as hidden ("${barText().slice(0, 50)}")`);
  click(brRowOf(D1.ratingKey));                        // (selecting already: a plain click ticks)
  ok(ctx.MSel.count() === 2, "another one ticked: 2 Selected");
  drawLm([D1]);                                        // (a search that no longer lists X)
  ok(/\b2 Selected \(1 Hidden\)/.test(barText()), `a search without it: still ticked, said as hidden ("${barText().slice(0, 50)}")`);
  drawLm([C1, X, D1]);
  ok(brTicked().join() === [X.ratingKey, D1.ratingKey].join() && ctx.MSel.count() === 2, `listed again, at another place: ticked again, still counted once (${ctx.MSel.count()} selected)`);
  queued.length = 0;
  await press("end");
  ok(queued.length === 2 && queued.filter((t) => t === X).length === 1 && queued.includes(D1), `Add to Queue takes each ticked song once (queued: ${queued.map((t) => t.title).join(", ")})`);
  ok(queued.every((t) => t.local && /^lcl_/.test(t.ratingKey)), "...the phone's own songs, as they are");
  // a list that holds a song twice (a phone playlist can): each copy its own tick
  drawLm([A1, X, B1, X]);
  ctrl(brRowOf(X.ratingKey, 1));
  const tw = brBody.children.map((r, i) => (r.cls.has("msel") ? i : -1)).filter((i) => i >= 0);
  ok(tw.join() === "3" && ctx.MSel.count() === 1, `a song in the list twice: only the copy ticked shows ticked (row ${tw.join()})`);
  ctx.MSel.stop();
  // a closed album's songs are in the page but not on show: ticked, they count as hidden, not as showing
  drawLm([A1, B1, C1]);
  ctrl(brRowOf(A1.ratingKey)); click(brRowOf(B1.ratingKey));
  brRowOf(B1.ratingKey).unshown = true;
  for (const mo of page.mos) if (mo.on) mo.f([]);
  ok(/\b2 Selected \(1 Hidden\)/.test(barText()), `a ticked song in a closed album (in the page, not on show) is said as hidden ("${barText().slice(0, 50)}")`);
  ctx.MSel.stop();

  // YouTube Music: a song's row is selected, a video's row never is (it has its own Download Video)
  const ySong = { id: "sssssssss01", title: "Song", lib: null }, yVid = { id: "vvvvvvvvv01", title: "Video", isVideo: true };
  ctx.ytSeen[ySong.id] = ySong; ctx.ytSeen[yVid.id] = yVid;
  for (const c of brBody.children.slice()) c.remove();
  for (const t of [ySong, yVid]) {
    const li = new El("li"); li.className = t.isVideo ? "ytm-song ytm-video" : "ytm-song"; li.dataset.ytmId = t.id; li.rk = t.id;
    brBody.append(li);
  }
  S.can = { ytmDownload: true };
  ctrl(brRowOf(yVid.id));
  ok(!ctx.MSel.on, "a YouTube Music video's row can't be ticked");
  ok(ctx.MSel.menuItem(brRowOf(yVid.id)) === null && !!ctx.MSel.menuItem(brRowOf(ySong.id)), "...nor does its More menu offer Select; a song's does");
  ctrl(brRowOf(ySong.id));
  ok(ctx.MSel.on && ctx.MSel.count() === 1, "a YouTube Music song's row can");
  await press("all");
  ok(ctx.MSel.count() === 1 && brTicked().join() === ySong.id, "Select All takes the song, not the video");
  ctx.ytSent.length = 0;
  await press("ytm");
  ok(ctx.ytSent.length === 1 && ctx.ytSent[0] === ySong, `Get From YouTube Music sends the song only (sent: ${ctx.ytSent.map((t) => t.title).join(", ") || "nothing"})`);
  ok(!ctx.YtmSel.canDl(yVid) && !ctx.YtmSel.canAdd(yVid) && ctx.YtmSel.canDl(ySong) && ctx.YtmSel.canAdd(ySong),
    "ytmfind.js's own checks: a video is never a song to download or add; a song is");
  ok(T.ytmSong({ key: "yt" + yVid.id, src: "ytm", t: yVid }) === null && !T.svcAddable({ key: "yt" + yVid.id, src: "ytm", t: yVid }),
    "...so even handed one, neither Get From YouTube Music nor Add to Playlist takes a video");
  ctx.MSel.stop();
  S.can = {};

  // Delete From Library (the owner's, the real static/deleted.js): only the Plex library's own songs, never by itself
  ctx.document.body = body; ctx.isLocal = (t) => !!t.local; ctx.esc = (x) => String(x ?? ""); ctx.TF = { matcher: () => null };
  const dels = [], dlg = [];
  ctx.api = async (p, b) => { dels.push([p, b]); return { sig: "s", keep: 30, count: 1, files: 1, size: 5e6, others: { playlists: 0, people: 0 }, playlists: [], synced: [],
    songs: [{ rk: "1", title: "<Song>", artist: "A", album: "B", error: null, files: ["x"], copy: null }] }; };
  ctx.toastHide = () => {}; ctx.dialog = async (title, html) => { dlg.push(title, html); return null; };   // (Cancel pressed)
  DOM["#dlgOk"] = DOM["#dlgCancel"] = { classList: { replace() {} }, focus() {} };
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "static", "deleted.js"), "utf8"), ctx);
  ok(!ctx.LibDel.can() && !ctx.LibDel.menuItem(lib), "Delete From Library: not offered to anyone but the owner");
  body.cls.add("is-owner");
  ok(ctx.LibDel.can() && ctx.LibDel.menuItem(lib)[0] === "Delete From Library…", "...and is to the owner");
  const no = [phone, book, { ratingKey: "tidal-5", tidal: "5" }, ytRow, { ratingKey: "abs-1" }, null, {}];
  ok(no.every((t) => !ctx.LibDel.menuItem(t)), "...not for a song on the phone, a book, nor one only on a service");
  ok(T.delKey(it("ytm", ytMine)) === "9001" && T.delKey(it("ytm", ytOnly)) === null, "a service's row: its library song, if there is one");
  S.offline = true;
  ok(!ctx.LibDel.menuItem(lib), "...nor offline");
  S.offline = false;
  ctx.document.activeElement = null;
  await ctx.LibDel.ask([lib, phone, lib, libHave]);
  ok(dels.length === 1 && dels[0][0] === "/api/library/delete/look" && dels[0][1].ids.join() === "9001,9002", "what would go is looked up first, each song once");
  ok(dlg[0] === "Delete This Song From the Library?" && dels.length === 1, "Cancel: nothing is deleted");
  // a whole album: its songs as the library has them now, not the page's; and the owner's only
  const pageApi = ctx.api;
  dels.length = dlg.length = 0;
  ctx.api = async (p, b) => (p === "/api/browse/album/77" ? { album: { title: "Al<b>um", artist: "A" }, tracks: [lib, libHave] } : pageApi(p, b));
  ok(ctx.LibDel.albumItem("77")[0] === "Delete Album From Library…" && !!ctx.LibDel.albumButton() && !ctx.LibDel.albumItem("tdr-7"), "an album's menu and page offer it, for the library's albums");
  await ctx.LibDel.askAlbum("77");
  ok(dels.length === 1 && dels[0][1].ids.join() === "9001,9002" && dlg[0] === "Delete This Album From the Library?", "all its songs are looked up, and asked about as the album");
  const gi = (id, go, album) => ({ id, go, album, title: "T" + id, artist: "A", at: 1, size: 1e6, state: "trash", playlists: [], off: [] });
  const ph = ctx.LibDel._t.pageHtml({ items: [gi("a", "j1", "One"), gi("b", "j1", "One"), gi("c", "j1", "Two"), gi("d", "j2", "One")], keep: 30, choices: [30], size: 4e6 }, null);
  ok((ph.match(/del-album/g) || []).length === 1 && ph.includes('data-del-back="j1|One"') && ["a", "b", "c", "d"].every((x) => ph.split(`data-del-back="${x}"`).length === 2),
    "Deleted Songs: an album's songs deleted together are one row, each still there by itself");
  body.cls.delete("is-owner");
  ok(!ctx.LibDel.albumItem("77") && !ctx.LibDel.albumButton(), "...and not to anyone but the owner");

  console.log(bad ? `\n${bad} BAD` : "\nall ok");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("BAD  the selection checks stopped: " + (e && e.stack || e)); process.exit(1); });
