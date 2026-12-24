"use strict";
// The web app's fixes from the 11 Dec 2026 audit (item 38 and 25), with the real code cut out of the files and run
// against stand-ins (plain node, no browser, no server):
//  - a Tidal / YouTube Music song added to the open playlist that waits for its download: the playlist is read again,
//    so its "Waiting for Download" box (and the minute's look that puts it in) shows (app.js waitAll)
//  - the year video stops when its box closes, and when another box opens over it (foryou.js fyShareVideo, app.js dialog)
//  - "told when your video is ready" carries on after a box was open at a look (foryou.js fyWatchLoop)
//  - Android Back while selecting songs ends the selection, and stays on the page (native.js ppeBack)
//  - a Dashboard / Guide stylesheet that didn't come is asked for again next open (activity.js paneFiles)
//  - Title Case menu labels (tidal.js, ytmfind.js, app.js)
// node tests/check_web_1211.js --before: runs the copies from before the fixes (rollback\), to see the checks fail.
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const BEFORE = process.argv.includes("--before");
const read = (f) => fs.readFileSync(BEFORE ? path.join(ROOT, "rollback", `${f}.before-audit-2026-12-11`) : path.join(ROOT, "static", f), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let bad = 0;
const ok = (cond, what) => { console.log(`${cond ? "ok  " : "BAD "} ${what}`); if (!cond) bad++; };
const tick = () => new Promise((r) => setTimeout(r, 0));
const app = read("app.js"), fy = read("foryou.js"), nat = read("native.js"), act = read("activity.js");

(async () => {
  // ---- waitAll: the open playlist read again when a song went in, or waits for its download
  {
    const code = cut(app, "async function waitAll(todo, w) {", "\n// Add to one of the owner's playlists on a service", "app.js waitAll");
    const run = async (answer, { album = false, open = "7" } = {}) => {
      const env = { opened: [], reloaded: 0, loaded: 0 };
      const S = { pv: open ? { kind: "playlist", pid: open } : null };
      // (read again in place - pvReload, which keeps Find, the sort, the scroll and any selection - never openView,
      // which starts the page afresh: review of 2026-12-11)
      const f = new Function("S", "toast", "loadPlaylists", "openView", "pvReload", "waitSay", "waitSayAlbum", "apcAnd", "elseCopy", code + "\nreturn waitAll;")(
        S, () => {}, async () => { env.loaded++; }, (pid, again) => env.opened.push([pid, again]), async () => { env.reloaded++; },
        () => "said", () => "said", (l) => l.join(" and "), () => true);
      await f([{ pid: "7", name: "P", add: true }, { pid: "8", name: "Q", add: false }], { album, title: "x", svc: "Tidal", add: async () => answer });
      return env;
    };
    let e = await run({ download: { queued: true } });
    ok(e.reloaded === 1 && !e.opened.length, "a song waiting for its download, added to the open playlist: read again in place (its Waiting for Download box shows; Find, sort, scroll kept)");
    e = await run({ album: true, added: 0, unsure: 0, already: 0, waiting: 3, failed: [], have: [] }, { album: true });
    ok(e.reloaded === 1 && !e.opened.length, "an album's songs all waiting for their download: read again in place too");
    e = await run({ added: true, verified: true });
    ok(e.reloaded === 1 && !e.opened.length && e.loaded === 1, "a song that went straight in: read again in place, and the playlists' counts too");
    e = await run({ already: true });
    ok(!e.reloaded && !e.opened.length, "a song already in it: nothing read again");
    e = await run({ download: { queued: true } }, { open: "9" });
    ok(!e.reloaded && !e.opened.length, "another playlist open: it's left as it is");
    // pvReload, the in-place read: brings the songs waiting for their download with it
    const rl = cut(app, "async function pvReload() {", "\nasync function pvRemove(", "app.js pvReload");
    const v = { kind: "playlist", pid: "7", tracks: [], waiting: [] };
    let drawn = 0;
    const S = { pv: v };
    const pvReload = new Function("S", "api", "stripItem", "Offline", "document", "renderPv", rl + "\nreturn pvReload;")(
      S, async () => ({ playlist: { title: "P", smart: false }, items: [{ ratingKey: "1", itemId: 5 }], waiting: [{ id: "w1", title: "Song" }] }),
      (t) => t, { keep() {} }, { querySelectorAll: () => [] }, () => { drawn++; });
    await pvReload();
    ok(S.pv === v && v.waiting.length === 1 && v.waiting[0].id === "w1" && drawn === 1, "read again in place: the songs waiting for their download come with it (the Waiting box and its minute's look)");
  }

  // ---- the year video: paused when its box closes
  {
    const code = cut(fy, "async function fyShareVideo(d) {", "\n// the songs on the page shown now", "foryou.js fyShareVideo");
    const mk = (id) => ({ id, hidden: true, textContent: "", isConnected: true, paused: 0, attrs: { src: "" }, onclick: null,
      pause() { this.paused++; }, load() {}, removeAttribute(k) { delete this.attrs[k]; } });
    const els = {}; for (const id of ["fyVid", "fyVidMsg", "fyVidShare", "fyVidSave", "fyVidInfo", "fyVidAgain"]) els[id] = mk(id);
    let closeBox;
    const dialog = (t, h, o) => new Promise((res) => { o.onOpen({ querySelector: (s) => els[s.slice(1)] }); closeBox = () => res(null); });
    const timers = [];
    const ls = new Map();
    const localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)) };
    const fns = new Function("dialog", "api", "toast", "localStorage", "setTimeout", "window", "navigator", "$", "document", "fetch",
      code + "\nreturn { fyShareVideo, fyWatchLoop, fyWatch };")(
      dialog, async () => ({ state: "ready", url: "/v.mp4", madeAt: 0 }), () => {}, localStorage, (f, ms) => timers.push([f, ms]), {}, {},
      () => ({ open: false }), { hidden: false }, null);
    const p = fns.fyShareVideo({ plays: 5, year: 2026 });
    await tick(); await tick();
    ok(els.fyVid.attrs.src !== undefined && !els.fyVid.hidden, "the year video shows in its box");
    closeBox(); await p;
    ok(els.fyVid.paused >= 1, "Close: the year video is paused (it played on, unseen, before)");
  }

  // ---- app.js dialog: another box opened over one with a video pauses it
  {
    const code = cut(app, "let dlgFrom = null;", "\n// ---------------------------------------------------------------- state", "app.js dialog");
    const vid = { paused: 0, pause() { this.paused++; } };
    const mkBody = (media) => ({ innerHTML: "", querySelectorAll: (s) => (/video/.test(s) ? media : []), cloneNode() { return mkBody([]); },
      replaceWith(x) { D["#dlgBody"] = x; } });
    const D = { "#dlg": { open: true, showModal() {}, close() {}, querySelector: () => ({}) }, "#dlgBack": {}, "#dlgTitle": {}, "#dlgBody": mkBody([vid]), "#dlgOk": {}, "#dlgCancel": {} };
    const document = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], activeElement: null };
    const dialog = new Function("$", "navOver", "document", code + "\nreturn dialog;")((s) => D[s], () => {}, document);
    dialog("Settings", "<p>x</p>", {});
    ok(vid.paused >= 1, "a box opened in place of the year video's: the video is paused");
  }

  // ---- told when the video is ready: a box open at a look doesn't end it
  {
    const code = cut(fy, "const FY_WATCH = ", "setTimeout(fyWatchLoop, 3000);", "foryou.js fyWatchLoop");
    const ls = new Map([["stormamp.yvWatch", "[2026]"]]);
    const localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)) };
    const timers = [], toasts = [], dlg = { open: false };
    let state = "making";
    const f = new Function("localStorage", "setTimeout", "$", "document", "api", "toast", "fyShareVideo", code + "\nreturn fyWatchLoop;")(
      localStorage, (fn, ms) => timers.push(fn), () => dlg, { hidden: false }, async () => ({ state }), (m) => toasts.push(m), () => {});
    const loop = f();
    const step = async () => { const fn = timers.shift(); if (fn) fn(); for (let i = 0; i < 5; i++) await tick(); };
    await tick();
    dlg.open = true;                                     // (Settings open at the first look)
    await step();
    ok(timers.length === 1, "a box open at a look: looked at again later, not given up");
    dlg.open = false; state = "ready";
    await step();
    ok(toasts.some((m) => /video is ready/.test(m)), "...and once it's closed, told the video is ready");
    await loop;
  }

  // ---- Android Back while selecting
  {
    const code = cut(nat, "window.ppeBack = () => {", "\n  A.settings(", "native.js ppeBack");
    const env = { back: 0, stopped: 0, npClosed: 0 };
    const window = { MSel: { on: true, where: "pvBody", stop() { env.stopped++; this.on = false; } } };
    const els = { "#dlg": { open: false }, "#who": { hidden: true }, "#np": { hidden: true }, "#queue": { hidden: true } };
    const Player = { closeNowPlaying() { env.npClosed++; els["#np"].hidden = true; } };
    new Function("window", "$", "MV", "W", "showWho", "hideWho", "closeMenu", "Player", "nav", "history", "document", code)(
      window, (s) => els[s] || { hidden: true, open: false }, { back: () => false }, { entered: false }, () => {}, () => {}, () => {}, Player, { i: 2 }, { back() { env.back++; } },
      { body: { classList: { contains: () => false } } });
    const r = window.ppeBack();
    ok(r === true && env.stopped === 1 && env.back === 0, "Back while selecting songs: the selection ends, the page stays");
    window.ppeBack();
    ok(env.back === 1, "Back again: the page before, as ever");
    // selecting on the playlist, with Now Playing over it: Back closes Now Playing, the selection stays
    Object.assign(window.MSel, { on: true, where: "pvBody" }); els["#np"].hidden = false; env.stopped = 0;
    window.ppeBack();
    ok(env.npClosed === 1 && env.stopped === 0 && window.MSel.on, "selecting on a page under Now Playing: Back closes Now Playing, the selection stays (review 2026-12-11)");
    // selecting in Now Playing's own Up Next: Back ends the selection first
    Object.assign(window.MSel, { on: true, where: "npNext" }); els["#np"].hidden = false; env.npClosed = 0;
    window.ppeBack();
    ok(env.stopped === 1 && env.npClosed === 0, "selecting in Now Playing's Up Next: Back ends the selection first");
  }

  // ---- the Dashboard / Guide stylesheet: asked for again after one that didn't come
  {
    const code = cut(act, "const PANES = {", "async function openPane(", "activity.js paneFiles");
    const head = { kids: [], appendChild(x) { x.parent = head; this.kids.push(x); return x; } };
    const mk = (tag) => ({ tag, remove() { head.kids = head.kids.filter((k) => k !== this); } });
    const document = {
      head, createElement: mk,
      querySelector: (s) => (/^link\[href\^="(.*)"\]$/.test(s) ? head.kids.find((k) => k.tag === "link" && k.href.startsWith(RegExp.$1)) || null : null),
    };
    const window = {};
    const Pane = { loads: {} };
    const paneFiles = new Function("document", "window", "Pane", code + "\nreturn paneFiles;")(document, window, Pane);
    const p1 = paneFiles("dash");
    const link1 = head.kids.find((k) => k.tag === "link"), sc1 = head.kids.find((k) => k.tag === "script");
    link1.onerror?.(); sc1.onerror();                    // (no connection: neither came)
    await p1.catch(() => {});
    paneFiles("dash");
    const links = head.kids.filter((k) => k.tag === "link");
    ok(links.length === 1 && links[0] !== link1, "the stylesheet that didn't come is asked for again on the next open");
  }

  // ---- Title Case: menu labels
  {
    const files = ["app.js", "tidal.js", "ytmfind.js", "foryou.js", "native.js", "activity.js", "multisel.js", "player.js"];
    const lower = /\[\s*["`](Open in your library|Download this song|Download the album|Remove from this playlist|Get info|Go to the album|Play Tidal's version)\b|"Play your library's copy"|"Get info \(your library's copy\)"|label = "Get info"/;
    const hits = files.filter((f) => lower.test(read(f)));
    ok(!hits.length, `menu labels in Title Case (${hits.length ? "lower case in " + hits.join(", ") : "none lower case"})`);
  }

  console.log(bad ? `\n${bad} BAD` : "\nall ok");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("BAD  stopped: " + (e && e.stack || e)); process.exit(1); });
