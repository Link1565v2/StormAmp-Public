// The "From ..." link in the play queue panel, when the panel was opened from Now Playing (2026-11-26).
// The user: "From the now playing screen I opened the queue menu, from there I clicked the hyperlink to
// the playlist. It froze the app ... Didn't minimise the player." The link closed Now Playing and then
// clicked the panel's close (X), which (the panel being Now Playing's) opened Now Playing again, over the
// playlist being drawn under it.
//
// The real code is cut out of static/player.js (the #npQueue and #qClose buttons, closeNowPlaying,
// npPutAway and the link's click handler) and of static/playfrom.js, and run against stand-in page
// elements. Run by tests/check_np_from_link.py.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", "static", f), "utf8").replace(/\r\n/g, "\n");
const player = read("player.js"), playfrom = read("playfrom.js"), css = read("style.css");
function between(src, start, end) {
  const at = src.indexOf(start);
  if (at < 0) throw new Error(`"${start.slice(0, 50)}" isn't in its file any more`);
  const e = src.indexOf(end, at + start.length);
  if (e < 0) throw new Error(`the end of "${start.slice(0, 50)}" isn't in its file any more`);
  return src.slice(at, e + end.length);
}
const fn = (name) => between(player, `function ${name}() {`, "\n}\n");
const real = [
  between(player, "let qFromNp = false;", "\n};\n"),                 // #npQueue
  between(player, '$("#qClose").onclick = () => {', "\n};\n"),
  fn("closeNowPlaying"), fn("npPutAway"),
  between(player, 'document.addEventListener("click", async (ev) => {\n  if (!ev.target.closest(".js-from"))', "\n});\n"),
].join("\n");

let fails = 0;
const ok = (cond, what, extra = "") => { if (!cond) fails++; console.log(`  ${cond ? "ok  " : "FAIL"} ${what}${cond || !extra ? "" : "  " + extra}`); };

function world({ pv = null, app = "play" } = {}) {
  const log = [];
  const el = (id, hidden) => {
    const cls = new Set();
    return { id, hidden, value: "", onclick: null,
      classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) },
      click() { log.push(["click", id]); this.onclick?.(); } };
  };
  const els = { "#np": el("#np", false), "#queue": el("#queue", true), "#pQueue": el("#pQueue"), "#npQueue": el("#npQueue"),
    "#qClose": el("#qClose"), "#viewPlaylist": el("#viewPlaylist", !pv), "#viewEditor": el("#viewEditor", true) };
  const body = el("body");
  let clickHandler = null;
  const S = { app, offline: false, pv, ed: null, playlists: [{ id: "20", title: "Huge" }] };
  const env = {
    S, log, window: {}, console,
    $: (q) => els[q] || (() => { throw new Error("no stand-in for " + q); })(),
    document: { body, addEventListener: (type, f) => { if (type === "click") clickHandler = f; } },
    requestAnimationFrame: (f) => setTimeout(f, 0), setTimeout,
    remoteOn: () => false, curTrack: () => ({ title: "Song" }),
    qFilterClearPanel: () => log.push(["qFilterClearPanel"]), npFilterClear: () => {}, npScrolls: [],
    renderQueue: () => log.push(["renderQueue"]),
    openNowPlaying: () => { log.push(["openNowPlaying"]); els["#np"].hidden = false; },
    fromSource: () => ({ kind: "playlist", id: "20", name: "Huge" }),
    confirmLeave: async () => true,
    setApp: async (m) => { S.app = m; },
    openView: async (id) => { log.push(["openView", id, els["#np"].hidden, els["#queue"].hidden]); },
    openPlaylist: async (id) => { log.push(["openPlaylist", id]); },
    showInLibrary: async () => log.push(["showInLibrary"]),
  };
  vm.createContext(env);
  vm.runInContext(real.replace(/^let qFromNp/m, "var qFromNp").replace(/^let npScrolls.*$/m, ""), env);
  const tap = async () => {
    await clickHandler({ target: { closest: (s) => (s === ".js-from" ? {} : null) }, preventDefault() {} });
    await new Promise((r) => setTimeout(r, 20));
  };
  return { S, log, els, env, tap };
}

(async () => {
  console.log("From Now Playing > Queue > the playlist's link:");
  {
    const w = world();
    w.els["#npQueue"].onclick();
    ok(w.els["#np"].hidden && !w.els["#queue"].hidden, "the queue button swaps Now Playing for the queue panel");
    await w.tap();
    ok(w.els["#np"].hidden, "Now Playing is put away (it used to open again)", JSON.stringify(w.log));
    ok(w.els["#queue"].hidden, "the queue panel is closed");
    ok(!w.log.some((e) => e[0] === "openNowPlaying"), "Now Playing isn't opened again");
    const ov = w.log.filter((e) => e[0] === "openView");
    ok(ov.length === 1 && ov[0][1] === "20", "the playlist is opened, once", JSON.stringify(ov));
    ok(ov[0]?.[2] === true && ov[0]?.[3] === true, "and only after the player and panel are out of the way");
    w.els["#qClose"].onclick();
    ok(w.els["#np"].hidden, "the panel's close (X) later doesn't bring Now Playing back");
  }
  {
    const w = world({ pv: { pid: "20", kind: "playlist", title: "Huge" } });
    w.els["#npQueue"].onclick(); await w.tap();
    ok(w.els["#np"].hidden && w.els["#queue"].hidden, "with that playlist already open: the player is put away");
    ok(!w.log.some((e) => e[0] === "openView"), "and the playlist isn't drawn all over again");
  }
  {
    const w = world();
    w.els["#queue"].hidden = false; w.els["#np"].hidden = true;   // (the panel from the player bar, not Now Playing)
    await w.tap();
    ok(w.els["#np"].hidden && w.els["#queue"].hidden && w.log.some((e) => e[0] === "openView"), "from the player bar's queue panel: the same");
  }
  {
    const w = world({ app: "edit" });
    w.els["#npQueue"].onclick(); await w.tap();
    ok(w.els["#np"].hidden && w.log.some((e) => e[0] === "openPlaylist"), "in Edit Mode: the player is put away and the playlist opens in the editor");
  }

  console.log("Play From... puts the player away the same way:");
  ok(!/#qClose"\)\.click\(\)/.test(playfrom), "playfrom.js no longer uses the panel's close (X) (which opened Now Playing again)");
  ok((playfrom.match(/npPutAway\(\)/g) || []).length >= 2, "both its ways (a Plex playlist, a phone one) use npPutAway");

  console.log("A phone's playlist rows:");
  ok(/#pvTbl tbody > tr \{ content-visibility: auto; contain-intrinsic-size: auto 40px; \}/.test(css),
    "rows off screen aren't laid out when a playlist opens (content-visibility)");
  // (audit 18 Dec: anywhere in that one rule, [^}]*: it was "within 200 characters", and the rule's columns grew past that)
  ok(/#pvTbl tr \{ display: grid;[^}]*padding: 7px 0; \}/.test(css), "a row is still 40px inside its 7px padding (the size kept for rows not drawn)");

  console.log(fails ? `\n${fails} failed` : "\nall ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
