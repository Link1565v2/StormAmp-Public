// Before anything shows (static/boot.js), with the real code cut out of the file and run against a fake page: no
// browser, no network. Run by tests/check_pages.py.
//
// boot.js is mostly start-up wiring; what it decides is checked here: the iPhone home-screen app's look (and only
// there), where the Android loading logo sits (and a bad answer from the app), the search boxes' clear "x", and the
// Android app's home-address hand-over of what a request sends (which requests, how big, and every way it falls back
// to sending as usual).
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "boot.js"), "utf8").replace(/\r\n/g, "\n");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = b === null ? s.length : s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const run = (code, glob) => { const names = Object.keys(glob); new Function(...names, '"use strict";\n' + code)(...names.map((n) => glob[n])); };

const BARS = "(function () {\n  var app = window.StormAmpApp;\n  if (!app || !app.bars)";
const nameSrc = src.slice(0, src.indexOf("// Before anything shows"));
const iosSrc = cut(src, "(function () {\n  if (navigator.standalone", BARS, "boot.js's iPhone part");
const barsSrc = cut(src, BARS, "// Search boxes:", "boot.js's loading-logo part");
const clearSrc = cut(src, "// Search boxes:", "// The Android app sends", "boot.js's search-box part");
const homeSrc = cut(src, "// The Android app sends", null, "boot.js's home-address part");

const classes = () => { const s = new Set(); return { s, add: (c) => s.add(c), remove: (c) => s.delete(c), toggle: (c, on) => (on ? s.add(c) : s.delete(c)), contains: (c) => s.has(c) }; };
function doc({ viewport = "width=device-width", boot = true } = {}) {
  const props = {};
  const meta = viewport === null ? null : { c: viewport, getAttribute() { return this.c; }, setAttribute(k, v) { this.c = v; } };
  return { meta, props, listeners: {}, body: {}, hasBoot: boot,
    documentElement: { classList: classes(), style: { setProperty: (k, v) => { props[k] = v; } } },
    querySelector: (s) => (s === 'meta[name="viewport"]' ? meta : null),
    getElementById(id) { return id === "boot" && this.hasBoot ? {} : null; },
    addEventListener(n, f, o) { (this.listeners[n] = this.listeners[n] || []).push(f); } };
}

(async () => {
  console.log("The iPhone's home-screen app");
  {
    const d = doc();
    run(iosSrc, { navigator: { standalone: true }, document: d });
    ok(d.documentElement.classList.contains("ios-app") && d.meta.c === "width=device-width, viewport-fit=cover", "home-screen app: its look, and the page runs under the bars");
    const b = doc();
    run(iosSrc, { navigator: { standalone: undefined }, document: b });
    ok(!b.documentElement.classList.contains("ios-app") && b.meta.c === "width=device-width", "Safari (or anything else): left alone");
    const n = doc({ viewport: null });
    run(iosSrc, { navigator: { standalone: true }, document: n });
    ok(n.documentElement.classList.contains("ios-app"), "no viewport line on the page: still fine");
  }

  console.log("The Android app's name on the page");
  {
    const was = { bars() {} }, now = { bars() {} };
    let w = { PlaylistsApp: was };
    run(nameSrc, { window: w });
    ok(w.StormAmpApp === was, "an app from before 26 Dec 2026 (PlaylistsApp): used as StormAmpApp");
    w = { PlaylistsApp: was, StormAmpApp: now };
    run(nameSrc, { window: w });
    ok(w.StormAmpApp === now, "an app that has the new name: that one's used");
    w = {};
    run(nameSrc, { window: w });
    ok(!("StormAmpApp" in w), "a browser: no app");
  }

  console.log("The Android loading logo");
  {
    const win = (bars) => { const w = { StormAmpApp: bars === undefined ? undefined : { bars }, ls: {}, addEventListener(n, f) { this.ls[n] = f; }, removeEventListener(n, f) { if (this.ls[n] === f) delete this.ls[n]; } }; return w; };
    let d = doc(), w = win(() => JSON.stringify({ top: 24, bottom: 48 }));
    run(barsSrc, { window: w, document: d });
    ok(d.props["--boot-shift"] === "12px", "status bar 24, navigation bar 48: the logo moves down 12 (half the difference)");
    d = doc(); w = win(() => JSON.stringify({ top: 30 }));
    run(barsSrc, { window: w, document: d });
    ok(d.props["--boot-shift"] === "-15px", "no navigation bar said: up by half the status bar");
    d = doc(); w = win(() => "not json");
    run(barsSrc, { window: w, document: d });
    ok(!("--boot-shift" in d.props), "a muddled answer from the app: the logo is left where it is, no error");
    d = doc(); w = win(undefined);
    run(barsSrc, { window: w, document: d });
    ok(!("--boot-shift" in d.props) && !w.ls.resize, "a browser (no app): nothing done, nothing listened for");
    let n = 0;
    d = doc(); w = win(() => { n++; return JSON.stringify({ top: 0, bottom: 10 }); });
    run(barsSrc, { window: w, document: d });
    w.ls.resize();
    ok(n === 2, "the bars coming or going while it shows: placed again");
    d.hasBoot = false;
    w.ls.resize();
    ok(n === 2 && !w.ls.resize, "once the loading screen's gone: it stops listening");
  }

  console.log("A search box's clear x");
  {
    const d = doc();
    run(clearSrc, { document: d, Event: class { constructor(t, o) { this.type = t; this.bubbles = o && o.bubbles; } } });
    const box = (value, type = "search") => ({ tagName: "INPUT", type, value, sent: [], focused: false, classList: classes(),
      getBoundingClientRect: () => ({ left: 0, right: 200 }), dispatchEvent(e) { this.sent.push(e.type); }, focus() { this.focused = true; } });
    const click = (t, x) => { const e = { target: t, clientX: x, prevented: false, preventDefault() { this.prevented = true; } }; d.listeners.click[0](e); return e; };
    let t = box("abba"), e = click(t, 190);
    ok(t.value === "" && t.sent.join() === "input,search" && t.focused && e.prevented, "a tap on the x: emptied, as if cleared by hand (the results go back), and it keeps the focus");
    t = box("abba"); click(t, 165);
    ok(t.value === "abba" && !t.sent.length, "a tap in the text, just left of the x: left alone");
    t = box(""); click(t, 190);
    ok(!t.sent.length, "an empty box: nothing to clear");
    t = box("abba", "text"); click(t, 190);
    ok(t.value === "abba", "an ordinary text box isn't touched");
    t = box("abba"); t.classList.add("sa-clr-hover");
    d.listeners.mousemove[0]({ target: t, clientX: 50 });
    const off = !t.classList.contains("sa-clr-hover");
    d.listeners.mousemove[0]({ target: t, clientX: 195 });
    ok(off && t.classList.contains("sa-clr-hover"), "the pointer over the x lights it; away from it, it doesn't");
  }

  console.log("The Android app's home address");
  const ORIGIN = "https://music.example.com";
  function home({ route = true, stash = true, app = true, beacon = true } = {}) {
    const env = { sent: [], stashed: [], beacons: [], route };
    const fetch0 = async (input, init) => { env.sent.push({ input, init }); return { ok: true }; };
    const w = { fetch: fetch0 };
    if (app) w.StormAmpApp = { homeRoute: () => env.route, stashBody: stash ? (b) => { env.stashed.push(b); return "id" + env.stashed.length; } : undefined };
    const nav = beacon ? { sendBeacon: (u, d) => { env.beacons.push(u); return "real"; } } : {};
    class Req extends Request { constructor(input, init) { super(typeof input === "string" ? new URL(input, ORIGIN + "/") : input, init); } }
    run(homeSrc, { window: w, navigator: nav, location: { origin: ORIGIN, href: ORIGIN + "/" }, Request: Req, Headers, URL, btoa });
    env.fetch = w.fetch; env.nav = nav; env.wrapped = w.fetch !== fetch0;
    return env;
  }
  {
    const E = home();
    await E.fetch("/api/prefs", { method: "POST", headers: { "Content-Type": "application/json", "X-PPE": "1" }, body: '{"a":1}' });
    const s = E.sent[0];
    const h = s.init.headers;
    ok(E.stashed[0] === Buffer.from('{"a":1}').toString("base64") && h.get("X-PPE-Body") === "id1", "a POST while home answers: what it sends is handed to the app first, and named in X-PPE-Body");
    ok(s.input === ORIGIN + "/api/prefs" && s.init.method === "POST" && h.get("X-PPE") === "1" && h.get("Content-Type") === "application/json" && s.init.body === undefined,
      "...the request itself goes on to the same address, its own headers kept, with no body");
    await E.fetch("/api/ping", { method: "POST" });
    ok(E.sent[1].init.headers.get("X-PPE-Body") === "none" && E.stashed.length === 1, "nothing to send: \"none\", and nothing handed over");
    const big = new Uint8Array(70000).map((_, i) => i * 7);
    await E.fetch("/api/upload", { method: "PUT", body: big });
    ok(E.stashed[1] === Buffer.from(big).toString("base64"), "a body bigger than one piece of the copying (70 KB): handed over whole and exact");
    const n = E.sent.length;
    await E.fetch("/api/library");
    await E.fetch("/api/x", { method: "HEAD" });
    ok(E.sent[n].input === "/api/library" && E.sent[n + 1].init.method === "HEAD" && E.stashed.length === 2, "reading (GET, HEAD): sent as usual");
    await E.fetch("https://elsewhere.example.org/hook", { method: "POST", body: "x" });
    ok(E.sent[n + 2].input === "https://elsewhere.example.org/hook" && E.stashed.length === 2, "another site: sent as usual, nothing handed over");
    E.route = false;
    await E.fetch("/api/prefs", { method: "POST", body: "x" });
    ok(E.sent[n + 3].input === "/api/prefs" && E.stashed.length === 2, "home not answering just now: sent to the web address as usual");
    E.route = true;
    await E.fetch("/api/upload", { method: "POST", body: new Uint8Array((8 << 20) + 1) });
    ok(E.sent[n + 4].input === "/api/upload" && E.stashed.length === 2, "more than 8 MB: sent to the web address as usual");
    await E.fetch("/api/prefs", { method: "BAD METHOD" });
    ok(E.sent[n + 5].input === "/api/prefs", "a request that can't even be read: passed on as it came (its own error, not ours)");
  }
  {
    ok(!home({ stash: false }).wrapped && !home({ app: false }).wrapped, "a browser, or an older app with no hand-over: fetch isn't touched");
  }
  {
    const E = home();
    const r = E.nav.sendBeacon("/api/played", '{"k":1}');
    await new Promise((res) => setImmediate(res));
    ok(r === true && !E.beacons.length && E.sent[0].init.headers.get("X-PPE-Body") === "id1" && E.sent[0].init.keepalive === true,
      "a beacon as the page closes, while home answers: becomes a fetch that outlives the page");
    ok(E.nav.sendBeacon("https://elsewhere.example.org/x", "a") === "real" && E.beacons.length === 1, "...to another site: the real beacon");
    E.route = false;
    ok(E.nav.sendBeacon("/api/played", "a") === "real", "...home not answering: the real beacon");
  }

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
