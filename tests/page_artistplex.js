// Open In Plex on an artist's own Tidal and YouTube Music pages (static/tidal.js tdrArtistPage, static/ytmfind.js
// ytmArtistPage, 30 Dec 2026): one of the page's buttons (pagehead.js arHead), first of them, shown only when
// the library has them (the server's "inLibrary", a Plex ratingKey), and going to that Plex artist's page. The real code
// is cut out of each file and run with stand-ins for what it calls. Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cut = (src, from, to, what) => {
  const i = src.indexOf(from), j = i < 0 ? -1 : src.indexOf(to, i);
  if (i < 0 || j < 0) throw new Error(`${what} isn't in the shape this harness cuts`);
  return src.slice(i, j + to.length);
};
// the buttons under the picture and name (all of them in one place since 30 Dec 2026: pagehead.js arHead)
const rowOf = (h) => (h.match(/<div class="ar-acts">([\s\S]*?)<\/div>/) || [])[1] || "";
const arHead = new Function("esc", cut(fs.readFileSync(path.join(ROOT, "static", "pagehead.js"), "utf8").replace(/\r\n/g, "\n"), "const PH_KEY", "function phSet(", "pagehead.js's arHead").replace("function phSet(", "") + "\nreturn arHead;")(esc);
const btn = (h, text) => [...h.matchAll(/<button\b([^>]*)>([^<]*)<\/button>/g)].find((m) => m[2] === text);
const attrs = (s) => Object.fromEntries([...String(s).matchAll(/(data-[\w-]+|class|title)="([^"]*)"/g)].map((m) => [m[1], m[2]]));

// ---- Tidal
const tsrc = fs.readFileSync(path.join(ROOT, "static", "tidal.js"), "utf8");
const tcode = cut(tsrc, "const tdrMine = ", "</button>`;\n", "tidal.js's tdrMine") + "\n" +
  cut(tsrc, "function tdrArtistPage(d) {", "\n  return h;\n}", "tidal.js's tdrArtistPage") + "\nreturn tdrArtistPage;";
function tidal({ can = { tidal: true, tidalDownload: true }, ytv = true } = {}) {
  const g = { S: { can, br: { cache: new Map() } }, esc, arHead, tdrShown: [], tdrSplitAtmos: (x) => [x || [], []], tdrArt: () => "",
    tdrBadge: () => "", tdrArtistCanAddPl: () => false, ICON: {}, tdrListen: (k, id, t) => `<a class="find-link">${t}</a>`,
    svcFindBtn: () => "", folBtn: (id, n, on) => `<button class="ghost small" data-follow="${id}">${on ? "Following" : "Follow"}</button>`,
    adlCan: () => !!can.tidalDownload, adlBtn: (id) => can.tidalDownload ? `<button class="ghost small adl-btn" data-tdr-artdl="${id}">⬇ Download Releases</button>` : "",
    YTV: ytv ? { pageBtn: () => `<button type="button" class="ghost small ytv-pagebtn" data-ytv-page>Download All Videos…</button>` } : undefined,
    tdrTrackRow: () => "", songLinks: () => "", tdrAlbumRow: () => "", tdrAlbumSub: () => "", tdrAtmosSec: () => "" };
  return new Function(...Object.keys(g), tcode)(...Object.values(g));
}
const td = (o) => ({ id: "123", name: "Band", top: [], albums: [], following: false, ...o });

let h = tidal()(td({ inLibrary: "4321", libTitle: "The Band" }));
let b = btn(h, "Open In Plex");
ok(b && rowOf(h).includes("Open In Plex"), "Tidal, in Plex: an Open In Plex button, in the row with the others");
ok(b && attrs(b[1])["data-tdr-inplex"] === "artist" && attrs(b[1])["data-key"] === "4321" && attrs(b[1])["data-label"] === "The Band",
  "...going to that Plex artist's page (their ratingKey, the library's spelling)");
ok(b && /\bghost small\b/.test(attrs(b[1]).class) && btn(h, "Follow") && /\bghost small\b/.test(attrs(btn(h, "Follow")[1]).class),
  "...styled as Follow / Download Releases / Download All Videos… are (ghost small)");
ok(/^<button[^>]*data-tdr-inplex/.test(rowOf(h)), "...first of them");
const order = [...rowOf(h).matchAll(/>([^<>]+)<\/(?:button|a)>/g)].map((m) => m[1]).join(" | ");
ok(order === "Open In Plex | Follow | ⬇ Download Releases | Download All Videos… | Open On Tidal ↗", "...then Follow, the downloads and Tidal's own page: " + order);
ok(!/Open In Library/.test(h) && h.split("data-tdr-inplex").length === 2, "...and the old ✓ Open In Library link is gone");
h = tidal()(td({ inLibrary: null }));
ok(!/Open In Plex/.test(h) && /Follow/.test(rowOf(h)), "Tidal, not in Plex: no Open In Plex (the row still has Follow and the rest)");
ok(!/Open In Plex/.test(tidal()(td({ inLibrary: true }))), "an older server's yes/no (no ratingKey): nothing to open, no button");
h = tidal({ can: {}, ytv: false })(td({ inLibrary: "9" }));
ok(rowOf(h) && btn(h, "Open In Plex") && !/Follow|Download/.test(h), "nothing else allowed: the row is drawn for Open In Plex alone");
ok(/^<a class="find-link">Open On Tidal ↗<\/a>$/.test(rowOf(tidal({ can: {}, ytv: false })(td({})))), "...and with nothing allowed and not in Plex, only Tidal's own page");
ok(!/ar-btns/.test(arHead("", "Band", "", "")), "no buttons at all: no empty row");

// ---- YouTube Music
const ysrc = fs.readFileSync(path.join(ROOT, "static", "ytmfind.js"), "utf8");
const ycode = cut(ysrc, "const AP_SONGS = ", "return h + `</div>`;\n  };", "ytmfind.js's ytmArtistPage") + "\nreturn window.ytmArtistPage;";
function ytm({ fol = true, ytv = true } = {}) {
  const g = { S: { offline: false }, esc, arHead, window: {}, badge: () => "", YTM_IMG: () => "", dlOn: () => true, refreshStates() {}, setTimeout() {},
    ICON: {}, svcFindBtn: () => "", songRow: () => "", albumRow: () => "", videoRow: () => "",
    folNameBtn: fol ? (n, id) => `<button class="ghost small" data-folname="${id}">Follow</button>` : undefined,
    YTV: ytv ? { pageBtn: () => `<button type="button" class="ghost small ytv-pagebtn" data-ytv-page>Download All Videos…</button>` } : undefined };
  return new Function(...Object.keys(g), ycode)(...Object.values(g));
}
const yd = (o) => ({ id: "UC" + "a".repeat(22), name: "Band", songs: [], albums: [], videos: [], ...o });
h = ytm()(yd({ inLibrary: "4321", libTitle: "The Band" }));
b = btn(h, "Open In Plex");
ok(b && rowOf(h).includes("Open In Plex"), "YouTube Music, in Plex: an Open In Plex button, in the row with Follow and Download All Videos…");
ok(b && attrs(b[1])["data-ytm-myartist"] === "4321" && attrs(b[1])["data-label"] === "The Band", "...going to that Plex artist's page");
ok(b && /\bghost small\b/.test(attrs(b[1]).class) && /^<button[^>]*data-ytm-myartist/.test(rowOf(h)), "...styled as its neighbours, first in the row");
ok(!/Open In Library/.test(h) && h.split("data-ytm-myartist").length === 2, "...and the old ✓ Open In Library link is gone");
ok(!/Open In Plex/.test(ytm()(yd({}))), "YouTube Music, not in Plex: no Open In Plex");
h = ytm({ fol: false, ytv: false })(yd({ inLibrary: "7" }));
ok(btn(h, "Open In Plex") && rowOf(h), "nothing else to show: the row is drawn for Open In Plex alone");
// the click: the page's own handler takes data-ytm-myartist to the library artist (unchanged), and Tidal's data-tdr-inplex
ok(/if \(b\.dataset\.ytmMyartist\) \{[^}]*brGo\(\{ view: "artist", key: b\.dataset\.ytmMyartist/.test(ysrc), "YouTube Music's click opens the Plex artist page");
ok(/if \(b\.dataset\.tdrInplex\) \{\s*brGo\(\{ view: b\.dataset\.tdrInplex, key: b\.dataset\.key/.test(tsrc), "Tidal's click opens the Plex page it names");

console.log(fails ? `\n${fails} FAILED` : "\nall ok");
process.exit(fails ? 1 : 0);
