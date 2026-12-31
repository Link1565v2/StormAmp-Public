// On Plex (static/app.js PlexFold, 31 Dec 2026): the library's results fold away where Tidal's or YouTube Music's are
// shown with them. The real code cut out of the files and run with stand-ins. Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", "static", f), "utf8").replace(/\r\n/g, "\n");
const app = read("app.js"), arf = read("artistfind.js"), party = read("party.js"), css = read("style.css");
const cut = (src, a, b) => {
  const i = src.indexOf(a), j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(`not in the shape this harness cuts (${a})`);
  return src.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const esc = (s) => String(s ?? "");
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const text = (h) => h.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

function load({ kept = null, tidal = true, ytm = true, mv = false, player = true, fail = null } = {}) {
  const m = new Map(kept ? [["ppe.plexShut", kept]] : []), sent = [], said = [];
  const g = { localStorage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) },
    document: { querySelectorAll: () => [], addEventListener() {} }, plural, esc, toast: (t) => said.push(t),
    savePref: async (o) => { sent.push(o); if (fail) throw new Error(fail); },
    S: { br: {}, playlists: [], can: { tidal, ytmSearch: ytm } }, mvBr: () => mv, playerBrowse: () => player, TF: { matcher: () => null, fold: (x) => x },
    tdrFindSlot: () => (tidal ? "<TIDAL>" : ""), ytmFindSlot: () => (ytm ? "<YTM>" : ""), lmFindSlot: () => "<PHONE>", bkFindSlot: () => "<BOOKS>", bkFindOn: () => false,
    artistRow: () => "<row>", albumRow: () => "<row>", brSongRow: () => "<row>", mvAlbums: (x) => x, mvNone: "<none>", arHead: () => "<HEAD>", art: () => "",
    ICON: {}, addPlLabel: () => "", window: {}, plexLink: () => "", plexWebUrl: () => "" };
  const code = cut(app, "const PlexFold = (() => {", 'document.addEventListener("click", (ev) => { const h = ev.target.closest("[data-plex-fold]') +
    cut(app, "function brSearch(d, q) {", "// an album's song in the player, on its page") + "\nreturn { PlexFold, brSearch, brArtist };";
  return { m, sent, said, ...new Function(...Object.keys(g), code)(...Object.values(g)) };
}
const D = { totals: [1, 2, 30], artists: [1], albums: [1, 2], tracks: [1, 2, 3], ignored: ["ft"] };
const inside = (h) => cut(h, "</button></h4>", '<i class="plex-end"');

(async () => {
  let e = load(), h = e.brSearch(D, "a");
  ok(/data-plex-fold="search"/.test(h) && /<button type="button" aria-expanded="true"/.test(h) && !/plex-shut/.test(h), "with Tidal and YouTube Music: On Plex, a button, open to begin with");
  ok(/On Plex 33 results/.test(text(h)), "...saying how many, every one found, not only those drawn");
  ok(/Artists/.test(inside(h)) && /Songs/.test(inside(h)) && !/PHONE|BOOKS|TIDAL|YTM/.test(inside(h)), "...over the library's only: the phone's, books and the services' are outside it");
  ok(h.indexOf("left out") >= 0 && h.indexOf("left out") < h.indexOf("data-plex-fold"), "...with a word left out said above it, so it's seen folded too");
  e.PlexFold.toggle("search"); h = e.brSearch(D, "a");
  ok(/plex-shut/.test(h) && /aria-expanded="false"/.test(h) && /On Plex hidden: 33 results/.test(text(h)), "folded: says so, and still how many");
  ok(e.m.get("ppe.plexShut") === '["search"]' && JSON.stringify(e.sent) === '[{"plexShut":["search"]}]', "...kept on the device and sent as the person's own");
  ok(!e.PlexFold.shut("artist"), "...an artist's page isn't folded by it");
  e.PlexFold.toggle("search");
  ok(!e.m.has("ppe.plexShut") && e.sent[1].plexShut === null, "opened again: nothing kept");
  ok(load({ kept: '["artist"]' }).PlexFold.shut("artist") && !load({ kept: "{bad" }).PlexFold.shut("search"), "the device's copy is read at the start; a broken one is open");
  e.PlexFold.take(["artist"]); ok(e.PlexFold.shut("artist"), "another device's choice is taken"); e.PlexFold.take(null); ok(!e.PlexFold.shut("artist"), "...and its opening");
  ok(/if \(p\.plexShut !== undefined\) PlexFold\.take/.test(app), "a StormAmp from before it doesn't wipe the device's own");
  e = load({ fail: "no" }); e.PlexFold.toggle("search"); await new Promise((r) => setImmediate(r));
  ok(e.PlexFold.shut("search") && e.said.length === 1, "not saved: still folded here, and said");

  const only = load({ kept: '["search","artist"]', tidal: false, ytm: false });
  ok(!/plex-fold|plex-shut|br-sub/.test(only.brSearch(D, "a")), "neither service: as it always was, even with it kept folded");
  ok(!/plex-fold|TIDAL/.test(load({ kept: '["search"]', mv: true }).brSearch(D, "a")), "Only Songs With Videos: the library's only, so nothing's folded");
  h = load().brSearch({ totals: [0, 0, 0], artists: [], albums: [], tracks: [] }, "zz");
  ok(!/plex-fold/.test(h) && /Nothing in your/.test(h) && /TIDAL/.test(h), "nothing found: said, with nothing to fold");
  ok(/plex-fold/.test(load({ tidal: false }).brSearch(D, "a")) && /plex-fold/.test(load({ ytm: false }).brSearch(D, "a")), "either one alone is enough");

  const A = { artist: { title: "X", key: "1" }, sections: [{ name: "Albums", albums: [{}, {}] }, { name: "Appears On", albums: [{}] }] };
  h = load({ kept: '["artist"]' }).brArtist(A);
  ok(/data-plex-fold="artist"/.test(h) && /On Plex hidden: 3 releases/.test(text(h)), "an artist's page: their releases, by its own setting");
  ok(!/plex-fold/.test(load({ player: false }).brArtist(A)) && !/plex-fold/.test(load({ mv: true }).brArtist(A)) && !/plex-fold/.test(load({ tidal: false, ytm: false }).brArtist(A)),
    "...not where Tidal's and YouTube Music's aren't (adding songs, only videos, neither allowed)");

  ok(/PlexFold\.wrap\("artist", na \+ nt, h\)/.test(arf), "an artist's own search: the same setting as their page");
  ok(/\.plex-shut ~ :has\(~ \.plex-end\) \{ display: none !important; \}/.test(css), "style.css hides from the heading to its end");

  // a party's search: the same setting in the app, the device's own on a guest's page
  const P = (results, PF, note = "") => {
    const src = cut(party, "  const plexShut = () =>", "  function plexToggle()") + cut(party, "  function resultsHtml() {", "  // ---------------------------------------------------------------- doing things");
    const g = { P: { results, tidalNote: note, view: {} }, esc, cover: () => "", mvTagIf: () => "", localStorage: { getItem: () => null }, ...(PF ? { PlexFold: PF } : {}) };
    return new Function(...Object.keys(g), src + "\nreturn resultsHtml();")(...Object.values(g));
  };
  const L = [{ ratingKey: "1", title: "Mine" }], T = [{ ratingKey: "tidal-1", title: "Theirs" }];
  ok(/aria-expanded="true"/.test(P({ tracks: L, tidal: T })) && /Mine/.test(P({ tracks: L, tidal: T })), "a guest's page: open");
  h = P({ tracks: L, tidal: T }, { shut: () => true });
  ok(!/Mine/.test(h) && /Theirs/.test(h) && /On Plex hidden: 1 result\b/.test(text(h)), "a party in the app, folded: Tidal's only, and how many are hidden");
  ok(!/plex-fold/.test(P({ tracks: L, tidal: [] }, { shut: () => true })) && /Mine/.test(P({ tracks: L, tidal: [] }, { shut: () => true })), "...Plex's only: as it was");
  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})();
