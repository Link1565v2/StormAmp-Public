// Download All Videos on an artist's own Tidal and YouTube Music pages (static/ytvideo.js YTV.pageBtn / forPage,
// 30 Dec 2026), with the real code cut out of the file and run against stand-ins: a fake server (api), a fake dialog
// that keeps what it was drawn with, and the page's click caught as the document's. Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "ytvideo.js"), "utf8");
const i = src.indexOf("const YTV = (() => {"), j = src.indexOf("\n})();", i);
if (i < 0 || j < 0) throw new Error("ytvideo.js's YTV isn't in the shape this harness cuts");
const code = src.slice(i, j) + "\n})();\nreturn YTV;";
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function load({ ytm = true, tidal = true, server = {} } = {}) {
  const env = { calls: [], dialogs: [], toasts: [], clicks: [], mvdl: [] };
  const S = { can: { ytmDownload: ytm, ytmSearch: ytm, tidalDownload: tidal }, offline: false, tdr: {} };
  const api = async (p, body) => {
    env.calls.push(p);
    const r = Object.entries(server).find(([k]) => p.startsWith(k))?.[1];
    if (r instanceof Error) throw r;
    return typeof r === "function" ? r(p, body) : r ?? {};
  };
  const document = { addEventListener: (t, fn, cap) => env.clicks.push({ t, fn, cap }) };
  const dialog = async (title, html) => { env.dialogs.push({ title, html }); return null; };
  const toast = (m) => env.toasts.push(m);
  const $ = () => ({ hidden: false });
  const MVDL = { on: () => tidal && !S.offline, forArtist: (k, n) => env.mvdl.push([k, n]) };
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const g = { S, api, document, dialog, toast, $, MVDL, esc, plural, fmtDur: () => "3:00", extImg: () => "", sayHtml: esc,
    mvGoesTo: () => "into the music videos folder", localStorage: { getItem: () => null, setItem() {} },
    tdrDownload: async () => {}, isTidal: () => false, isBook: () => false, window: { dispatchEvent() {} }, CustomEvent: class {} };
  env.YTV = new Function(...Object.keys(g), code)(...Object.values(g));
  env.click = (data) => {
    const b = { dataset: data, closest: (q) => (q === "[data-ytv-page]" ? b : null) };
    const ev = { target: { closest: (q) => b.closest(q) }, preventDefault() {}, stopPropagation() { ev.stopped = true; } };
    env.clicks.forEach((c) => c.t === "click" && c.fn(ev));
    return ev;
  };
  return env;
}
const attrs = (html) => Object.fromEntries([...String(html).matchAll(/data-([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
const tick = () => new Promise((r) => setTimeout(r, 0));

(async () => {
  // ---- the button: who sees it, and what it carries
  let e = load();
  let h = e.YTV.pageBtn({ name: "A & B", tidal: "123", lib: "" });
  ok(/>Download All Videos…<\/button>/.test(h) && attrs(h).tidal === "123" && attrs(h).name === "A &amp; B",
    "Tidal page, artist not in Plex: the button, Title Case, with their Tidal id and name (escaped)");
  ok(/Tidal and YouTube Music have/.test(h), "its hint says both are looked in, when both are allowed");
  ok(e.clicks.some((c) => c.t === "click" && c.cap === true), "its click is caught first (capture), before the page's own handlers");
  ok(load({ ytm: false, tidal: false }).YTV.pageBtn({ name: "X", tidal: "1" }) === "", "no button when neither download is allowed");
  ok(load({ ytm: false }).YTV.pageBtn({ name: "X", ytm: "UC" + "a".repeat(22) }) === "",
    "YouTube Music page, not in Plex, only Tidal allowed: no button (Tidal isn't guessed at by name)");
  ok(load({ ytm: false }).YTV.pageBtn({ name: "X", ytm: "UC" + "a".repeat(22), lib: "55" }) !== "",
    "...but one in Plex: the button (their library page's list, Tidal's)");
  ok(/Tidal has/.test(load({ ytm: false }).YTV.pageBtn({ name: "X", tidal: "1" })), "Tidal only: its hint says Tidal");

  // ---- in Plex: the very same list as their library page (forArtistAll, by the library's artist)
  e = load({ server: { "/api/tidarr/videos/artist/": { artist: { library: "Band" }, videos: [] }, "/api/ytmfind/videos/artist/": { artist: { library: "Band" }, videos: [] }, "/api/tidarr/states": {} } });
  let ev = e.click(attrs(e.YTV.pageBtn({ name: "band", tidal: "9", lib: "4321", libTitle: "Band" })));
  await tick(); await tick();
  ok(ev.stopped, "the click goes no further");
  ok(e.calls.includes("/api/tidarr/videos/artist/4321") && e.calls.includes("/api/ytmfind/videos/artist/4321") && !e.calls.some((c) => c.includes("/tidal/")),
    "in Plex: asks for the library artist's videos (as their Plex page does), not by Tidal id");
  ok(e.dialogs[0]?.title === "All Videos of Band", "...titled with the library's spelling");

  // ---- Tidal page, not in Plex: Tidal's by their Tidal id, YouTube Music's by name, one list
  const tv = [{ id: "77", title: "Song One", k: "band|songone|0" }];
  const yv = [{ id: "vidSong0001", title: "Band - Song One (Official Video)", k: "band|songone|0", official: true },
    { id: "vidSong0002", title: "Band - Song Two", k: "band|songtwo|0" }];
  e = load({ server: { "/api/tidarr/videos/tidal/": { artist: { name: "Band", library: null }, videos: tv, mvPlace: "plex" },
    "/api/ytmfind/videos/name": { artist: { name: "Band" }, videos: yv }, "/api/tidarr/states": {} } });
  e.click(attrs(e.YTV.pageBtn({ name: "Band", tidal: "123", lib: "" })));
  await tick(); await tick();
  ok(e.calls.includes("/api/tidarr/videos/tidal/123") && e.calls.includes("/api/ytmfind/videos/name?n=Band"),
    "Tidal page, not in Plex: Tidal's by their Tidal id and YouTube Music's by name");
  const d = e.dialogs[0];
  ok(d && d.title === "All Videos of Band" && /3 videos of Band \(Tidal 1, YouTube Music 2\)/.test(d.html), "one list of all three, counted");
  ok((d.html.match(/checked/g) || []).length === 2 && /also on Tidal/.test(d.html),
    "Song One ticked once (Tidal's copy), YouTube Music's copy marked as the other; Song Two ticked");

  // ---- YouTube Music page, not in Plex: that very artist's, by their page's id; no Tidal
  const ch = "UC" + "b".repeat(22);
  e = load({ server: { "/api/ytmfind/videos/channel/": { artist: { name: "Band" }, videos: yv } } });
  e.click(attrs(e.YTV.pageBtn({ name: "Band", ytm: ch, lib: "" })));
  await tick(); await tick();
  ok(e.calls.includes(`/api/ytmfind/videos/channel/${ch}?n=Band`) && !e.calls.some((c) => c.startsWith("/api/tidarr/")),
    "YouTube Music page, not in Plex: by their page's id, Tidal not asked");
  ok(/YouTube Music 2/.test(e.dialogs[0]?.html || ""), "...its list shown");

  // ---- nothing found, and a failure, said
  e = load({ server: { "/api/tidarr/videos/tidal/": new Error("Tidal videos: down"), "/api/ytmfind/videos/name": { artist: {}, videos: [] } } });
  e.click(attrs(e.YTV.pageBtn({ name: "Nobody", tidal: "5" })));
  await tick(); await tick();
  ok(/Neither Tidal nor YouTube Music has/.test(e.dialogs[0]?.html || "") && /Tidal: Tidal videos: down/.test(e.dialogs[0]?.html || ""),
    "none found: said, and Tidal's failure shown");

  console.log(fails ? `\n${fails} FAILED` : "\nall ok");
  process.exit(fails ? 1 : 0);
})();
