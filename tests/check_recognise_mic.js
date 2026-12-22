// Identify Song's microphone (static/recognise.js): closed while Android or the browser is still asking for the
// microphone, the box lets it go as soon as the answer comes, instead of recording 12 s with nothing on screen
// (audit 2026-12-11, 41). And the usual way still records. Plain node, stand-ins for the page: no browser.
//   node tests/check_recognise_mic.js
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SRC = fs.readFileSync(path.join(__dirname, "..", "static", "recognise.js"), "utf8");
let fails = 0;
const check = (ok, what) => { console.log((ok ? "PASS  " : "FAIL  ") + what); if (!ok) fails++; };
const tick = () => new Promise((r) => setImmediate(r));
const settle = async () => { for (let i = 0; i < 20; i++) await tick(); };

function page() {
  const W = { recorders: 0, started: 0, tracks: [], asks: [], closeBox: null, body: null, timers: [] };
  const btn = { hidden: false, onclick: null };
  class MediaRecorder {
    constructor() { W.recorders++; this.state = "inactive"; }
    static isTypeSupported() { return true; }
    start() { this.state = "recording"; W.started++; }
    stop() { this.state = "inactive"; if (this.onstop) this.onstop(); }
  }
  const navigator = {
    userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/120",
    mediaDevices: {
      getUserMedia: () => new Promise((ok) => W.asks.push(ok)),
      enumerateDevices: async () => [],
    },
  };
  const window = { isSecureContext: true, MediaRecorder };
  const ctx = {
    window, navigator, MediaRecorder, console, S: { offline: false },
    $: (s) => (s === "#btnRecog" ? btn : { close() {} }),
    esc: (s) => String(s), toast() {}, thumbUrl: () => "", playQueue() {}, addToPlaylist() {}, topSearch() {},
    api: async (url) => (url === "/api/recognise" ? { ready: true, on: true, history: [] } : {}),
    dialog: (title, html, o) => new Promise((done) => {
      W.body = { isConnected: true, innerHTML: "", classList: { add() {} }, querySelector: () => null, onclick: null };
      W.closeBox = () => { W.body.isConnected = false; done(false); };
      o.onOpen(W.body);
    }),
    setInterval: (f) => { W.timers.push(f); return W.timers.length; }, clearInterval() {},
    Blob: class {}, FileReader: class {},
  };
  window.window = window;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: "recognise.js" });
  W.btn = btn;
  W.stream = () => {
    const t = { readyState: "live", label: "Microphone", stopped: false, stop() { this.stopped = true; this.readyState = "ended"; } };
    W.tracks.push(t);
    return { getTracks: () => [t], getAudioTracks: () => [t] };
  };
  W.listen = () => W.body.onclick({ target: { closest: () => ({ dataset: { rg: "listen" } }) } });
  return W;
}

(async () => {
  // closed while the permission question is up, then Allow
  let W = page();
  await W.btn.onclick();
  await settle();
  W.listen();
  await settle();
  check(W.asks.length === 1, "Listen asks for the microphone");
  W.closeBox();
  await settle();
  W.asks[0](W.stream());
  await settle();
  check(W.tracks.length === 1 && W.tracks[0].stopped, "closed before the answer: the microphone is let go at once");
  check(W.started === 0, "...and nothing is recorded");

  // the usual way: the box open, Allow: it records (and the microphone stays on while it does)
  W = page();
  await W.btn.onclick();
  await settle();
  W.listen();
  await settle();
  W.asks[0](W.stream());
  await settle();
  check(W.started === 1 && !W.tracks[0].stopped, "with the box open it records as before");

  console.log(fails ? `${fails} FAILED` : "All passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL  " + (e && e.stack || e)); process.exit(1); });
