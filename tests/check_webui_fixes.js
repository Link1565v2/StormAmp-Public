"use strict";
// Harness for check_webui_fixes.py (audit 18 Dec 2026): the real functions, cut out of static/app.js, dashboard.js and
// rip.js and run in node with stand-ins around them. No browser, no network, no server.
//  - the ★ Favourite while controlling another player doesn't turn Repeat All on here (app.js favPlay);
//  - "Loading playlist…" clears itself when the playlist has loaded, though a toast now carries a ✕ (app.js plTracks,
//    with the real toast and toastHide), and a failure's own message is left up;
//  - a cover that doesn't load: the dashboard's plain tile and Rip CD's "No cover" come from "error" listeners (an
//    inline onerror= is never run under the page's Content-Security-Policy), and no page script writes an inline
//    handler at all.
// (node check_webui_fixes.js <folder> runs it on another copy of static/, e.g. from before the fixes, to see it fail.)
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const STATIC = process.argv[2] || path.join(__dirname, "..", "static");
const read = (f) => fs.readFileSync(path.join(STATIC, f), "utf8").replace(/\r\n/g, "\n");
let bad = 0;
const ok = (cond, what) => { console.log(`${cond ? "ok  " : "BAD "} ${what}`); if (!cond) bad++; };
const cut = (src, re, what) => { const m = re.exec(src); ok(!!m, `${what} found, to run as it is`); return m ? m[0] : ""; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// a very small element: children, text, classes
class El {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.parent = null; this.text = ""; this.className = ""; this.hidden = false; this.style = {}; this.dataset = {}; this.attrs = {}; }
  get classList() {
    const set = () => new Set(this.className.split(/\s+/).filter(Boolean)), put = (s) => { this.className = [...s].join(" "); };
    return { contains: (k) => set().has(k), add: (k) => put(set().add(k)), remove: (k) => { const s = set(); s.delete(k); put(s); },
      toggle: (k, on) => { const s = set(); (on ?? !s.has(k)) ? s.add(k) : s.delete(k); put(s); } };
  }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(""); }
  set textContent(v) { this.children = []; this.text = String(v); }
  append(...xs) { for (const x of xs) { x.parent = this; this.children.push(x); } }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  replaceWith(x) { const p = this.parent; if (!p) return; x.parent = p; p.children[p.children.indexOf(this)] = x; this.parent = null; }
  get parentNode() { return this.parent; }
}

(async () => {
  const app = read("app.js");

  // ---- the ★ Favourite
  {
    const did = [];
    let there;
    const ctx = { console, Object, Error, String,
      S: { fav: "5", offline: false }, favTitle: () => "Fav",
      api: async () => ({ playlist: { title: "Fav", smart: false }, items: [{ ratingKey: "1" }, { ratingKey: "2" }] }),
      stripItem: (x) => x, Offline: { keep() {}, list: () => null, kept: async () => null }, playable: () => true, favAlready: () => false,
      setRepeat: (v) => did.push("repeat here " + v), toast: (m) => did.push("toast " + m),
      playPlaylistShuffled: (id, tracks, title, opts) => did.push(`play ${id} ${tracks.length} repeat=${opts?.repeat}`) };
    ctx.window = { ppeRemote: { there: () => there } };
    vm.createContext(ctx);
    vm.runInContext(cut(app, /\nasync function favPlay\(\) \{[\s\S]*?\n\}\n/, "app.js favPlay") + "\n;globalThis.favPlay = favPlay;", ctx);
    there = undefined;                                  // (playing on this device)
    await ctx.favPlay();
    ok(did.join(" | ") === "repeat here all | play 5 2 repeat=all | toast ★ Fav: shuffled, repeating", `★ here: Repeat All set here, played shuffled, and said (${did.join(" | ")})`);
    did.length = 0; there = "TV";                       // (controlling the TV: remote.js plays it there, and says where)
    await ctx.favPlay();
    ok(!did.some((d) => d.startsWith("repeat here")), `★ while controlling another player: this device's own Repeat is left alone (${did.join(" | ")})`);
    ok(did.join(" | ") === "play 5 2 repeat=all", "...and the queue is still sent with Repeat All, for the player being controlled");
  }

  // ---- "Loading playlist…" clears itself
  {
    const t = new El("div"); t.hidden = true;
    let slowMs = 0, fail = null;
    const ctx = { console, setTimeout, clearTimeout, Array, String, Error,
      S: { pv: null, offline: false }, stripItem: (x) => x,
      document: { createElement: (tag) => new El(tag), body: new El("body") },
      $: (q) => (q === "#toast" ? t : q === "#toast .toast-msg" ? t.children.find((c) => c.classList.contains("toast-msg")) || null : null),
      api: async () => { await wait(slowMs); if (fail) throw new Error(fail); return { items: [{ ratingKey: "1" }] }; } };
    vm.createContext(ctx);
    vm.runInContext("let toastTimer = null, toastSwiped = false;\n" + cut(app, /\nfunction toastHide\(\) \{[\s\S]*?\n\}\n/, "app.js toastHide")
      + cut(app, /\nconst SET_GO = \{[\s\S]*?\n\};\nconst SET_GO_RE = .*\nconst setGoIn = .*\nconst setGoLabel = .*\n/, "app.js setGoIn")   // (a message that names a setting)
      + cut(app, /\nfunction toast\(msg, ms = 3500, act\) \{[\s\S]*?\n\}\n/, "app.js toast") + cut(app, /\nasync function plTracks\(id\) \{[\s\S]*?\n\}\n/, "app.js plTracks")
      + "\n;globalThis.plTracks = plTracks; globalThis.toast = toast; globalThis.toastHide = toastHide;", ctx);
    slowMs = 900;
    const p = ctx.plTracks("7");
    await wait(750);
    ok(!t.hidden && /^Loading playlist…/.test(t.textContent), `a slow playlist: "Loading playlist…" shows (${t.hidden ? "nothing showing" : t.textContent})`);
    ok(t.textContent !== "Loading playlist…", "(the toast's whole text carries its ✕ button's too: why the old comparison never matched)");
    const got = await p;
    ok(Array.isArray(got) && got.length === 1 && t.hidden === true, `once it has loaded, the toast is put away (${t.hidden ? "hidden" : "still showing: " + t.textContent})`);
    slowMs = 900; fail = "Plex didn't answer";
    const got2 = await ctx.plTracks("7");
    ok(got2 === null && !t.hidden && /Couldn't load the playlist: Plex didn't answer/.test(t.textContent), "a failure: its own message stays up, not hidden with the loading one");
    ctx.toastHide();
    slowMs = 0; fail = null;
    ctx.toast("Something else");
    await ctx.plTracks("7");
    ok(!t.hidden && /^Something else/.test(t.textContent), "a quick playlist: another toast showing is left alone");
    ctx.toastHide();
  }

  // ---- covers that don't load: listeners, never inline handlers
  {
    const dash = read("dashboard.js");
    class Img extends El { constructor() { super("img"); } }
    const ctx = { console, encodeURIComponent, HTMLImageElement: Img, document: { createElement: (tag) => new El(tag) } };
    vm.createContext(ctx);
    vm.runInContext(cut(dash, /\n  const art = \(key, size = 240\) => [^\n]*\n/, "dashboard.js art") + cut(dash, /\n  function noArt\(ev\) \{[\s\S]*?\n  \}\n/, "dashboard.js noArt")
      + "\n;globalThis.art = art; globalThis.noArt = typeof noArt === 'function' ? noArt : null;", ctx);
    const html = ctx.art("5");
    ok(/<img data-art /.test(html) && !/onerror/i.test(html), "the dashboard's cover carries no inline onerror (marked data-art for the listener)");
    const box = new El("div"), img = new Img(), other = new Img();
    img.dataset.art = ""; box.append(img, other);
    if (ctx.noArt) { ctx.noArt({ target: img }); ctx.noArt({ target: other }); ctx.noArt({ target: new El("video") }); }
    ok(box.children[0].tagName === "SPAN" && box.children[0].className === "noart" && box.children[1] === other, "a cover that didn't load becomes the plain tile; another picture is left alone");
    ok(/main\.addEventListener\("error", noArt, true\)/.test(dash), "the dashboard listens for it on its own part of the page (capturing: \"error\" doesn't bubble)");

    const rip = read("rip.js");
    const main = { on: {}, addEventListener(type, f, capture) { this.on[type] = { f, capture }; } };
    const rctx = { console, Object, main, HTMLImageElement: Img, document: { createElement: (tag) => new El(tag) } };
    vm.createContext(rctx);
    vm.runInContext(cut(rip, /\n    main\.addEventListener\("error", \(ev\) => \{[\s\S]*?\n    \}, true\);\n/, "rip.js's cover listener"), rctx);
    const rbox = new El("div"), cover = new Img(), plain = new Img();
    cover.className = "rcover"; rbox.append(cover, plain);
    main.on.error?.f({ target: cover }); main.on.error?.f({ target: plain });
    ok(main.on.error?.capture === true && rbox.children[0].tagName === "SPAN" && rbox.children[0].className === "rcover none" && rbox.children[0].textContent === "No cover" && rbox.children[1] === plain,
      "Rip CD: a release with no cover art shows \"No cover\"");
    ok(!/onerror/i.test(cut(rip, /\n      const cover = [^\n]*\n/, "rip.js's cover")), "...and its picture carries no inline onerror");
    // (the page's Content-Security-Policy runs no inline handler: none may be written by any page script or page)
    const inline = [];
    for (const f of fs.readdirSync(STATIC).filter((x) => /\.(js|html)$/.test(x))) {
      read(f).split("\n").forEach((line, i) => { if (/\son(error|load|click|change|input|submit|toggle|key[a-z]+|mouse[a-z]+|pointer[a-z]+|touch[a-z]+|focus|blur)=["'\\$]/i.test(line)) inline.push(`${f}:${i + 1}`); });
    }
    ok(!inline.length, `no page writes an inline event handler (on…=), which the Content-Security-Policy never runs${inline.length ? ": " + inline.join(", ") : ""}`);
    // Activity's covers are hidden by app.js's own "error" listener
    ok(/e\.target\.matches\("img\.l-art, #actPanel img\.art"\)/.test(app), "Activity's covers that don't load are hidden by app.js's listener");
  }

  console.log(bad ? `\n${bad} BAD` : "\nall ok");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("BAD  the checks stopped: " + (e && e.stack || e)); process.exit(1); });
