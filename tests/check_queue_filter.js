// Up Next's filter (2026-11-25): run by check_queue_filter.py.
//
// The real code is cut out of static/player.js (the filter, queueHtml, queueClick, qPlayNext, qRemove) and
// driven with a fake queue: no browser, no network, no Plex. What it checks:
//  - matching: any case, with or without accents, every word somewhere in the title, artist or album;
//    nothing typed (or only spaces) draws the list exactly as before;
//  - a song in the queue twice: both copies show, each with its own number, and a tap on the second plays
//    the second (the queue's index moves there, not to the first copy); ⤒ and ✕ act on the row tapped;
//  - the song playing is drawn in its place even when it isn't a match (marked q-nomatch), and isn't
//    counted; songs already played are searched too and drawn greyed (past);
//  - the count ("n of total"), the "no matches" line (what was typed is escaped), and a long queue: at
//    most 300 matches drawn, around the song playing, quickly;
//  - the filter never changes the queue, its shuffle order (orig) or the index;
//  - a changed title (Edit Info) is matched as it is now;
//  - clearing puts the list's (and the page's) scroll back where it was before the filter started;
//  - remote.js's Up Next (another player's queue) goes through the same filter.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..", "static");
const player = fs.readFileSync(path.join(root, "player.js"), "utf8").replace(/\r\n/g, "\n");
const remote = fs.readFileSync(path.join(root, "remote.js"), "utf8").replace(/\r\n/g, "\n");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8").replace(/\r\n/g, "\n");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const cut = (src, a, b, what) => {
  const i = src.indexOf(a), j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return src.slice(i, j);
};
const filterSrc = cut(player, "// The filter above each Up Next list", "// \"Playing from …\" goes back there", "the filter and queueHtml (player.js)");
const editSrc = cut(player, "function qPlayNext(k)", "// A song taken out of the queue by its key", "qPlayNext/qRemove (player.js)");
const marksSrc = cut(player, "function shiftMarks(k, n)", "// Start the track at S.pl.i", "shiftMarks (player.js)");
const clickSrc = cut(player, "function queueClick(ev)", "$(\"#qRecent\").onclick", "queueClick (player.js)");
const escSrc = cut(app, "const esc = ", "\n", "esc (app.js)");
const pluralSrc = cut(app, "const plural = ", "\n", "plural (app.js)");

let fails = 0, passes = 0;
const ok = (cond, what) => { if (cond) passes++; else { fails++; console.log("FAIL  " + what); } };
for (const [name, src] of [["player.js", player], ["remote.js", remote]]) {
  let err = null;
  try { new vm.Script(src, { filename: name }); } catch (e) { err = e; }
  ok(!err, `${name} loads${err ? ": " + err.message : ""}`);
}

// ---- a fake page round the cut-out code
const els = {};
const el = (id) => els[id] || (els[id] = { id, value: "", textContent: "", innerHTML: "", scrollTop: 0, isConnected: true, parentElement: null, on: {},
  addEventListener(t, fn) { (this.on[t] = this.on[t] || []).push(fn); }, blur() {} });
const ctx = {
  console, WeakMap, Map, String, Math, Number, Array, Object, JSON,
  $: (sel) => el(sel.replace(/^#/, "")),
  S: { pl: { queue: [], i: 0, orig: null }, mode: { repeat: "off" } }, PS: { queueMax: 500 },
  QueueFill: require(path.join(root, "queuefill.js")),
  D: { el: { paused: false } },
  listArt: () => "", srcTag: () => "", isTidal: () => false, fmtDur: () => "3:00",
  songLinks: (t) => `${t.artist} · ${t.album}`, mvTag: () => "",
  toast: () => {}, popMenu: () => {}, playingItems: () => [],
  calls: [],
};
ctx.togglePlay = () => ctx.calls.push("toggle");
ctx.countPlay = () => {};
ctx.loadCurrent = () => ctx.calls.push("load:" + ctx.S.pl.i);
ctx.queueChanged = () => ctx.calls.push("changed");
ctx.qNums = () => ctx.QueueFill.nums(ctx.S.pl);
ctx.renderQueue = () => {}; ctx.renderNowPlaying = () => {};
vm.createContext(ctx);
ctx.self = ctx;   // (textfold.js, loaded first on the page: the shared spelling rules, 18 Dec)
vm.runInContext(fs.readFileSync(path.join(root, "textfold.js"), "utf8"), ctx);
vm.runInContext(`${escSrc}\n${pluralSrc}\nconst Q_AFTER = 300;\n${filterSrc}\n${editSrc}\n${marksSrc}\n${clickSrc}\n` +
  "this.api = { qMatcher, qFilteredHtml, qFilterCount, qFilterInput, qFilterClear, queueHtml, queueClick };", ctx);
const P = ctx.api;

const T = (title, artist, album, key) => ({ title, artist, album, ratingKey: key });
const rows = (h) => [...h.matchAll(/<li class="([^"]*)" data-q="(\d+)"><span class="q-n">([^<]*)<\/span>/g)].map((m) => ({ cls: m[1], k: +m[2], n: m[3] }));

// ---- matching
const m = (q, t) => !!P.qMatcher(q)?.(t);
ok(P.qMatcher("") === null && P.qMatcher("   ") === null, "nothing typed is no filter");
ok(m("beyonce", T("Halo", "Beyoncé", "I Am... Sasha Fierce")), "accents don't matter (beyonce → Beyoncé)");
ok(m("BEYONCÉ", T("Halo", "beyonce", "x")), "case and accents either way (BEYONCÉ → beyonce)");
ok(m("sigur ros", T("Hoppípolla", "Sigur Rós", "Takk...")), "two words, accented (sigur ros → Sigur Rós)");
ok(m("hoppipolla takk", T("Hoppípolla", "Sigur Rós", "Takk...")), "words across title and album");
ok(!m("halo metallica", T("Halo", "Beyoncé", "x")), "every word has to be there");
ok(m("motley", T("Kickstart My Heart", "Mötley Crüe", "Dr. Feelgood")), "umlauts (motley → Mötley)");
ok(m("feelgood", T("Kickstart My Heart", "Mötley Crüe", "Dr. Feelgood")), "album matches");
ok(!m("x", null) && !m("x", "string"), "a missing entry is never a match");

// ---- a queue with a duplicate
const halo = T("Halo", "Beyoncé", "Sasha Fierce", "1");
const q = [T("One", "U2", "Achtung Baby", "2"), halo, T("Creep", "Radiohead", "Pablo Honey", "3"), T("Yellow", "Coldplay", "Parachutes", "4"),
  T("Clocks", "Coldplay", "A Rush of Blood", "5"), halo, T("Fix You", "Coldplay", "X&Y", "6"), T("Halo (Live)", "Beyonce", "Live", "7")];
ctx.S.pl = { queue: q.slice(), i: 3, orig: q.slice().reverse() };
const before = JSON.stringify(ctx.S.pl);
const plain = P.queueHtml(1, false, "");
ok(plain === P.queueHtml(1, false) && plain === P.queueHtml(1, false, "  "), "no filter draws the list exactly as before");

let f = P.qFilteredHtml(ctx.S.pl.queue, 3, "halo", (t, k) => `<li class="" data-q="${k}">`);
ok(f.n === 3, `"halo" matches 3 (both copies of Halo and Halo (Live)), got ${f.n}`);
let h = P.queueHtml(1, false, "halo"), r = rows(h);
ok(JSON.stringify(r.map((x) => x.k)) === "[1,3,5,7]", `rows in queue order with the song playing in its place: ${JSON.stringify(r.map((x) => x.k))}`);
ok(r[0].cls.includes("past") && r[0].n === "2", "a match already played is drawn greyed, numbered as in the queue (2)");
ok(r[1].cls.includes("playing") && r[1].cls.includes("q-nomatch") && r[1].n === "▶", "the song playing, not a match, is drawn lit and marked");
ok(r[2].n === "6" && r[3].n === "8", "matches show their places in the queue (6, 8)");
ok(/data-qn="5"/.test(h) && /data-qx="5"/.test(h) && /data-qm="5"/.test(h), "⤒, ✕ and ⋮ on the second copy act on entry 5");
ok(JSON.stringify(ctx.S.pl) === before, "drawing the filter changed nothing in the queue, its order or index");
const count = { textContent: "" };
P.qFilterCount(count, f, ctx.S.pl.queue.length);
ok(count.textContent === "3 of 8", `count reads "3 of 8": "${count.textContent}"`);
P.qFilterCount(count, null, 8);
ok(count.textContent === "", "no count with no filter");

// a tap on the second Halo plays that one, not the first
const tap = (k, btn) => P.queueClick({ target: { closest: (s) => {
  if (btn && s === `button[data-${btn}]`) return { dataset: { [btn]: String(k) } };
  if (!btn && s === "li[data-q]") return { dataset: { q: String(k) } };
  return null;
} } });
ctx.calls = [];
tap(5);
ok(ctx.S.pl.i === 5 && ctx.calls.includes("load:5"), `a tap on the second copy plays entry 5 (index ${ctx.S.pl.i})`);
ctx.S.pl.i = 3; ctx.calls = [];
tap(1);
ok(ctx.S.pl.i === 1, "a tap on the first copy plays entry 1");
ctx.S.pl.i = 3; ctx.calls = [];
tap(3);
ok(ctx.calls.includes("toggle") && ctx.S.pl.i === 3, "a tap on the song playing pauses/plays it");
// ✕ on the second copy takes out that one: the first stays where it was
ctx.S.pl = { queue: q.slice(), i: 3, orig: null };
tap(5, "qx");
ok(ctx.S.pl.queue.length === 7 && ctx.S.pl.queue[1] === halo && ctx.S.pl.queue.indexOf(halo, 2) === -1 && ctx.S.pl.i === 3, "✕ on the second copy removes entry 5 only");
ctx.S.pl = { queue: q.slice(), i: 3, orig: null };
tap(7, "qn");
ok(ctx.S.pl.queue[4].title === "Halo (Live)" && ctx.S.pl.i === 3, "⤒ on a match moves that entry to play next");

// no matches: says so, escaped
ctx.S.pl = { queue: q.slice(), i: 3, orig: null };
h = P.queueHtml(1, false, "<img src=x>");
ok(/Nothing in the queue matches/.test(h) && !/<img/.test(h) && rows(h).length === 1, "no matches: says so (escaped), the song playing still shown");

// an edited title is matched as it is now
const ed = T("Old Name", "A", "B", "9");
ctx.S.pl = { queue: [ed], i: 0, orig: null };
ok(P.qFilteredHtml(ctx.S.pl.queue, 0, "old", () => "").n === 1, "matches before an edit");
ed.title = "Nouvelle Chanson";
ok(P.qFilteredHtml(ctx.S.pl.queue, 0, "old", () => "").n === 0 && P.qFilteredHtml(ctx.S.pl.queue, 0, "nouvelle", () => "").n === 1, "an edited title matches as it is now");

// ---- a long queue: fast, at most 300 drawn, around the song playing
const big = [];
for (let k = 0; k < 20000; k++) big.push(T(`Song ${k} ${k % 3 ? "Love" : "Rock"}`, `Artíst ${k % 50}`, `Album ${k % 400}`, String(k)));
ctx.S.pl = { queue: big, i: 12000, orig: null };
const bigBefore = big.slice();
let t0 = Date.now();
h = P.queueHtml(1, false, "love");
const first = Date.now() - t0;
t0 = Date.now();
for (let n = 0; n < 10; n++) P.queueHtml(1, false, n % 2 ? "love artist 7" : "love");
const again = (Date.now() - t0) / 10;
r = rows(h);
ok(r.length <= 301, `at most 300 matches drawn (and the song playing): ${r.length}`);
ok(r.some((x) => x.k === 12000 && x.cls.includes("playing")), "the song playing is among them");
ok(r[0].k < 12000 && r[r.length - 1].k > 12000, "they're around the song playing");
ok(/earlier matches not shown/.test(h) && /more matches: type more to narrow it/.test(h), "the matches not drawn are said");
ok(first < 1500 && again < 300, `20,000 songs: first filter ${first} ms, then ${again.toFixed(1)} ms a keystroke`);
ok(big.length === 20000 && big.every((t, k) => t === bigBefore[k]), "the long queue is unchanged");
// matches near the start: from the first one
ctx.S.pl.i = 0;
r = rows(P.queueHtml(1, false, "rock"));
ok(r[0].k === 0 && r.length <= 301, "song playing at the start: matches from the start");
ctx.S.pl.i = 19999;
r = rows(P.queueHtml(1, false, "song 5"));
ok(r[r.length - 1].k === 19999, "song playing at the end: it's drawn last, after the matches before it");

// ---- Repeat One greys all but the song; its copies on Repeat all aren't drawn (20 Dec)
ctx.S.pl = { queue: q.slice(), i: 3, orig: null }; ctx.S.mode.repeat = "one";
h = P.queueHtml(30); r = rows(h);
ok(r.length === q.length && r.every((x) => x.cls === (x.k === 3 ? "playing" : "q-held")), "Repeat One: every song still listed, all but the one playing greyed (q-held)");
ctx.S.mode.repeat = "off";
ok(rows(P.queueHtml(30)).length === q.length && !/q-held/.test(P.queueHtml(30)), "...Repeat off again: the queue as it was, none greyed for it");
ctx.S.pl = { queue: [q[0], q[2], q[3], q[0], q[2], q[3]], i: 2, orig: null, base: [q[0], q[2], q[3]], fill: { order: [0, 1, 2], k: 3 }, passAt: [3] }; ctx.S.mode.repeat = "all";
r = rows(P.queueHtml(30));
ok(r.map((x) => x.k).join() === "1,2,3" && r[0].cls === "past" && r[1].cls === "playing" && r[0].n === "2" && r[2].n === "1", "Repeat all, 3 songs with the next time round in: each drawn once, the last one played above and the next one next, rows acting on their own places, numbered by their place in the list");
ok(rows(P.queueHtml(30, true, "coldplay")).length === 1, "...and the filter finds each once");
ctx.S.mode.repeat = "off";

// ---- clearing puts the scroll back
const page = { scrollTop: 800, isConnected: true, parentElement: null };
const list = { scrollTop: 1234, isConnected: true, parentElement: page };
const inp = { value: "" };
let renders = 0;
inp.value = "co"; P.qFilterInput(inp, list, () => renders++);
ok(list.scrollTop === 0, "filtering starts at the top of the matches");
list.scrollTop = 50; page.scrollTop = 0;
inp.value = "col"; P.qFilterInput(inp, list, () => renders++);
P.qFilterClear(inp, list, () => renders++);
ok(inp.value === "" && list.scrollTop === 1234 && page.scrollTop === 800 && renders === 3, `clearing puts the list (1234) and page (800) back: ${list.scrollTop}, ${page.scrollTop}`);
list.scrollTop = 99;
P.qFilterClear(inp, list, () => renders++);
ok(list.scrollTop === 99 && renders === 3, "clearing with nothing typed does nothing");

// ---- the page and the other player's Up Next
ok(/id="qFilter"/.test(html) && /id="npFilter"/.test(html) && /id="qFilterN"/.test(html) && /id="npFilterN"/.test(html), "index.html has both boxes and their counts");
ok(/type="search" id="qFilter" placeholder=/.test(html) && /type="search" id="npFilter" placeholder=/.test(html), "both are search boxes with a placeholder (the clear ✕ needs one)");
ok(/Player\.qFilteredHtml\(q\.tracks, i, filter, row, shown\)/.test(remote) && /npFilterText\(\)/.test(remote), "another player's Up Next goes through the same filter");
ok(/function closeNowPlaying\(\) \{\n  if \(!\$\("#np"\)\.hidden\) npFilterClear\(\)/.test(player), "closing Now Playing clears its filter first");
ok(/\$\("#qClose"\)\.onclick = \(\) => \{\n  qFilterClearPanel\(\)/.test(player), "closing the play queue clears its filter");

console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
