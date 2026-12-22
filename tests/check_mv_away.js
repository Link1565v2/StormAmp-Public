// Music videos and the app put away (2026-11-23): static/mv.js run whole, with stand-ins for the page around
// it (no browser, no network), going to the background and back the ways each platform does it.
//
// What the Android emulator showed (a plain <video> in the app's WebView, its events logged): the WebView
// pauses a playing video the moment the page is hidden. Code run straight from "visibilitychange" (or after
// a microtask) still sees it playing; after one network round trip it's already paused. Coming back, the
// WebView plays again a video it paused itself.
//
//   node tests/check_mv_away.js [path/to/mv.js]      (run by tests/check_mvaway.py; another mv.js: an old
//                                                      copy, to see these fail on it)
"use strict";
const fs = require("fs");
const path = require("path");

const file = process.argv[2] || path.join(__dirname, "..", "static", "mv.js");
const src = fs.readFileSync(file, "utf8");
const tvSrc = fs.readFileSync(path.join(__dirname, "..", "static", "tvmv.js"), "utf8");

let fails = 0;
const ok = (cond, what, more) => {
  if (!cond) { fails++; console.log(`  FAIL ${what}${more !== undefined ? `  (${JSON.stringify(more)})` : ""}`); }
  else console.log(`  ok   ${what}`);
};

// ---- a fake clock: setTimeout and performance.now go by it; run(ms) moves it on
function clock() {
  const C = { now: 1000, timers: [], id: 0 };
  C.setTimeout = (fn, ms = 0) => { const t = { fn, at: C.now + Math.max(0, ms), id: ++C.id, dead: false }; C.timers.push(t); return t.id; };
  C.clearTimeout = (id) => { for (const t of C.timers) if (t.id === id) t.dead = true; };
  C.run = async (ms = 0) => {
    const until = C.now + ms;
    for (;;) {
      await new Promise((r) => setImmediate(r));          // (promises settle first)
      const next = C.timers.filter((t) => !t.dead && t.at <= until).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!next) break;
      C.now = next.at; next.dead = true; next.fn();
    }
    C.now = until;
    await new Promise((r) => setImmediate(r));
  };
  return C;
}

// ---- a fake DOM, as little as mv.js needs
function world(opts = {}) {
  const C = clock();
  const W = { viewport: { content: "width=device-width, initial-scale=1" }, C, hidden: false, apiCalls: 0, apiFails: false, apiDelay: 50, toasts: [], appSaid: [], pipNative: [] };
  const listeners = {};
  const on = (o) => {
    o._l = {};
    o.addEventListener = (ev, fn) => { (o._l[ev] = o._l[ev] || []).push(fn); };
    o.fire = (ev) => { for (const fn of o._l[ev] || []) fn({ target: o }); };
    return o;
  };
  const el = (tag = "div") => on({
    tagName: tag.toUpperCase(), hidden: false, style: {}, dataset: {}, title: "", textContent: "", innerHTML: "",
    offsetLeft: 0, offsetTop: 0, offsetWidth: 300, offsetHeight: 300, currentSrc: "/art.jpg", src: "", poster: "",
    _attr: {}, _kids: [], parent: null,
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); },
      toggle(c, f) { const on = f === undefined ? !this._s.has(c) : !!f; on ? this._s.add(c) : this._s.delete(c); return on; },
      replace(a, b) { if (this._s.delete(a)) this._s.add(b); } },
    setAttribute(k, v) { this._attr[k] = String(v); }, getAttribute(k) { return k in this._attr ? this._attr[k] : null; },
    removeAttribute(k) { delete this._attr[k]; },
    querySelector() { return el(); }, querySelectorAll() { return []; },
    after(x) { x.parent = this.parent; }, append(x) { x.parent = this; }, prepend() {}, remove() { this.parent = null; },
    get isConnected() { return true; },
  });
  // a <video>: the element's own pause is what the system uses; mv.js may wrap .pause
  const video = () => {
    const v = el("video");
    Object.assign(v, { paused: true, ended: false, currentTime: 0, duration: 200, readyState: 0, muted: false, volume: 1,
      videoWidth: 1920, videoHeight: 1080, error: null, playsInline: false, preload: "" });
    let src = "";
    // (a new src: loading it pauses it, as the spec says; then its metadata, then it can play)
    Object.defineProperty(v, "src", { get: () => src, set: (s) => {
      src = s; v._attr.src = s; v.readyState = 0; v.srcs.push(s);
      if (!v.paused) { v.paused = true; C.setTimeout(() => v.fire("pause"), 0); }
      v.currentTime = 0;
      C.setTimeout(() => { if (v.src === s) { v.readyState = 1; v.fire("loadedmetadata"); } }, 10);
      C.setTimeout(() => { if (v.src === s) { v.readyState = 4; v.fire("canplay"); } }, 20);
    } });
    v.srcs = [];
    v.load = () => {};
    v.canPlayType = (t) => (/av01/.test(t) ? "" : "probably");   // (AV1 not, as on an iPhone; HLS yes)
    v.play = () => {
      if (v.refuse) return Promise.reject(new Error("NotAllowedError"));
      if (v.paused) { v.paused = false; C.setTimeout(() => { v.fire("play"); v.fire("playing"); }, 0); }
      return Promise.resolve();
    };
    v.sysPause = () => { if (!v.paused) { v.paused = true; C.setTimeout(() => v.fire("pause"), 0); } };   // (the WebView's, or Safari's)
    v.pause = v.sysPause;
    v.tick = (s) => { if (!v.paused) v.currentTime += s; };
    W.videos.push(v);
    return v;
  };
  W.videos = [];
  const byId = { "#npVideo": el("button"), "#npVideoPick": el("button"), "#np": el(), "#npArt": el("img") };
  byId["#npVideoPick"].querySelector = () => ({ textContent: "" });
  const document = on({
    get hidden() { return W.hidden; },
    get visibilityState() { return W.hidden ? "hidden" : "visible"; },
    createElement: (t) => (t === "video" ? video() : el(t)),
    body: el("body"), fullscreenEnabled: false, fullscreenElement: null,
    querySelector: (q) => (/viewport/.test(q) ? W.viewport : null),
  });
  W.document = document;
  // the song: one track, its player (D) with a clock of its own
  const track = { ratingKey: "100", title: "Song", artistKey: "50", duration: 200000 };
  const song = { paused: true, at: 0 };
  W.song = song; W.track = track;
  W.D = { el: { get paused() { return song.paused; } } };
  W.vids = { videos: [{ ratingKey: "700", title: "Song (Official Video)", duration: 200000, videoCodec: opts.codec || "h264", audioCodec: "aac", container: "mp4" }],
    tracks: { 100: ["700"] } };
  const app = opts.app ? {
    videoState: (p, w, h) => { W.appSaid.push(p); W.appShape = `${w}x${h}`; },
    fullScreenVideo: true,
  } : undefined;
  const env = {
    $: (q) => byId[q] || el(),
    document, window: { PlaylistsApp: app, ppeNativeAt: 0, Player: undefined, addEventListener() {} },
    localStorage: { getItem: (k) => (k === "ppe.mvOn" ? "1" : null), setItem() {} },
    MutationObserver: class { constructor(fn) { W.npObserver = fn; } observe() {} },
    ResizeObserver: undefined,
    crypto: { getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 256) | 0; return a; } },
    performance: { now: () => C.now },
    setTimeout: C.setTimeout, clearTimeout: C.clearTimeout,
    fetch: () => Promise.resolve({}),
    api: (u) => {
      if (/\/align\//.test(u)) {                  // (where the song is in the video: mvalign.py's answer, or none)
        W.alignAsked = u;
        return new Promise((ok, no) => C.setTimeout(() => (W.align ? ok(JSON.parse(JSON.stringify(W.align))) : no(new Error("404"))), W.alignDelay || 10));
      }
      W.apiCalls++;
      return new Promise((ok, no) => C.setTimeout(() => (W.apiFails ? no(new Error("network")) : ok(JSON.parse(JSON.stringify(W.vids)))), W.apiDelay));
    },
    S: { offline: false, mode: { repeat: "off" } }, curTrack: () => W.cur || track, isTidal: () => false, isBook: () => false, remoteOn: () => false,
    toast: (m) => W.toasts.push(m), D: W.D, audio: W.D.el,
    position: () => song.at, volume: 1, Viz: opts.viz || null, MVDL: { on: () => false },
    // (on to the next song: the player's, then mv.js hears of it, as player.js's showTrack does)
    renderPlayState: () => {}, onTime: () => {}, popMenu: () => {},
    step: (n) => { W.steps.push(n); if (W.next) { W.cur = W.next; W.next = null; song.at = 0; W.api_.MV.sync(); } },
    esc: (s) => String(s), fmtDur: () => "3:20",
    // (the playback controls under a big video, fullctl.js: a plain element here)
    fullControls: () => el("div"), fullControlsAdded: () => {},
  };
  // the player's own controls (mv.js takes them over while its video plays the song)
  const pre = `let togglePlay = () => { W.song.paused = !W.song.paused; W.toggles++; }, seekTo = (s) => { W.song.at = s; W.seeks.push(s); }, mvOwn = null;`;
  W.toggles = 0; W.seeks = []; W.steps = [];
  const names = Object.keys(env);
  const made = new Function("W", ...names, `${pre}\n${src}\nreturn { MV, get mvOwn() { return mvOwn; }, togglePlay: () => togglePlay() };`);
  W.S = env.S;
  W.api_ = made(W, ...names.map((n) => env[n]));
  W.window = env.window;
  W.byId = byId;
  W.square = () => W.videos.find((v) => v.className === "np-viz np-sqvid" || v.className === "mv-video np-sqvid" || /sqvid/.test(v.className || ""));
  W.hide = () => { W.hidden = true; document.fire("visibilitychange"); };
  W.show = () => { W.hidden = false; document.fire("visibilitychange"); };
  return W;
}

// Now Playing open with its video showing and playing the song, at 30 s
async function playing(opts = {}) {
  const W = world(opts);
  W.align = opts.align || null;
  W.alignDelay = opts.alignDelay || 0;
  W.song.paused = false; W.song.at = 30;
  W.api_.MV.sync();
  await W.C.run(200);
  const v = W.square();
  return { W, v };
}

(async () => {
  console.log("Now Playing's video, the app put away and back:");
  {
    const { W, v } = await playing();
    ok(v && !v.hidden && !v.paused && W.song.paused, "set up: the video plays the song, the song waits");
    ok(v && Math.abs(v.currentTime - 30) < 0.01, "set up: from where the song was", v?.currentTime);
  }

  // 1. Android: the WebView pauses the video right after "hidden". After the first minute the artist's videos
  //    were asked for again first (a network round trip), by which time it was paused: the music stopped.
  for (const late of [false, true]) {
    const { W, v } = await playing();
    await W.C.run(late ? 61000 : 1000);              // (late: the minute's up, the artist's videos asked again)
    v.currentTime = 95;
    W.hide();
    W.C.setTimeout(() => v.sysPause(), 0);             // the WebView: straight after the event (after its microtasks)
    await W.C.run(500);
    ok(!W.song.paused, `Android, put away ${late ? "after a minute" : "in the first minute"}: the song plays on`, { song: W.song });
    ok(Math.abs(W.song.at - 95) < 0.6, `  ...from where the video was (95 s)`, W.song.at);
    ok(v.paused, "  ...the video paused");
    // back, the song at 140 s by now
    W.song.at = 140;
    W.show();
    await W.C.run(500);
    ok(!v.hidden && !v.paused && W.song.paused, "  back: the video plays again, the song waits", { hidden: v.hidden, paused: v.paused, song: W.song.paused });
    ok(Math.abs(v.currentTime - 140) < 0.6, "  ...from where the song got to (140 s)", v.currentTime);
  }

  // 2. iPhone: Safari's pause can come just before "hidden"
  {
    const { W, v } = await playing();
    v.currentTime = 60;
    v.sysPause();
    await W.C.run(10);
    W.hide();
    await W.C.run(300);
    ok(!W.song.paused && Math.abs(W.song.at - 60) < 0.6, "iPhone, Safari's pause first: the song still takes over from 60 s", W.song);
  }

  // 3. paused by hand, then put away: stays paused, same place
  {
    const { W, v } = await playing();
    v.currentTime = 70;
    W.api_.togglePlay();                              // (the player's ❚❚: the video's while it plays the song)
    await W.C.run(3000);
    W.hide(); await W.C.run(300);
    ok(W.song.paused && Math.abs(W.song.at - 70) < 0.6, "paused by hand then put away: stays paused at 70 s", W.song);
    W.show(); await W.C.run(500);
    ok(!v.hidden && v.paused && Math.abs(v.currentTime - 70) < 0.6, "  back: the video there, paused at 70 s", { hidden: v.hidden, paused: v.paused, t: v.currentTime });
  }

  // 4. back with the network not there yet: the video isn't dropped
  {
    const { W, v } = await playing();
    await W.C.run(61000);
    W.hide(); W.C.setTimeout(() => v.sysPause(), 0); await W.C.run(500);
    W.apiFails = true;
    W.song.at = 50;
    W.show(); await W.C.run(1000);
    ok(!W.byId["#npVideo"].hidden && !v.hidden && !v.paused, "back with the server not answering yet: the video comes back anyway",
      { button: W.byId["#npVideo"].hidden, hidden: v.hidden, paused: v.paused });
  }

  // 5. the Android app: back on screen, what the app said last is from before it went away
  {
    const { W, v } = await playing({ app: true });
    W.window.ppeNativeAt = W.C.now;
    W.hide(); W.C.setTimeout(() => v.sysPause(), 0); await W.C.run(500);
    ok(!W.song.paused, "Android app: put away, the song plays on in the app's player");
    // the song was paused from the lock screen at 80 s; the page still thinks it plays, at the old place
    const stale = { ...W.song };
    W.show();
    await W.C.run(100);
    ok(!v.hidden && v.paused && W.song.paused === stale.paused, "  back: the video waits for the app's word first", { paused: v.paused, song: W.song });
    W.song.paused = true; W.song.at = 80; W.window.ppeNativeAt = W.C.now;   // (the app answers)
    await W.C.run(500);
    ok(v.paused && Math.abs(v.currentTime - 80) < 0.6, "  ...then it's where the app's player is: paused at 80 s", { paused: v.paused, t: v.currentTime });
  }
  {
    const { W, v } = await playing({ app: true });
    W.hide(); W.C.setTimeout(() => v.sysPause(), 0); await W.C.run(500);
    W.show();
    await W.C.run(2000);                              // (an older app that never answers: after 1.5 s anyway)
    ok(!v.hidden && !v.paused, "Android app that doesn't answer: the video carries on after a moment anyway");
  }

  // 6. Plex's conversion stopped while away (iPhone: HLS)
  {
    const { W, v } = await playing({ codec: "av1" });
    const first = v.src;
    ok(/\/hls\/start\.m3u8\?s=/.test(first), "a video the device can't play as it is: Plex converts it (HLS)", first);
    v.error = { code: 2 };
    v.fire("error");
    await W.C.run(300);
    ok(v.src !== first && /\/hls\/start\.m3u8\?s=/.test(v.src) && !W.toasts.length, "its conversion gone (played before): a new one, nothing said", { src: v.src, toasts: W.toasts });
    ok(!v.hidden && !v.paused, "  ...and it plays on", { hidden: v.hidden, paused: v.paused });
    let n = 0;
    for (; n < 4 && W.square() && !W.toasts.length; n++) { const vv = W.square(); vv.fire("error"); await W.C.run(300); }
    ok(W.toasts.length === 1, "one that keeps failing is given up on, said once", W.toasts);
  }

  // 7. picture-in-picture (the Android app)
  {
    const { W, v } = await playing({ app: true });
    ok(W.appSaid.at(-1) === true, "the app is told a video plays (so Home puts it in the little window)", W.appSaid);
    W.window.ppePip?.("on");
    ok(W.document.body.classList.contains("pip") && v.parent && v.parent !== W.byId["#np"], "in the little window: the video big, alone", W.document.body.classList._s);
    ok(!v.paused, "  ...playing on");
    W.window.ppePip?.("toggle"); await W.C.run(50);
    ok(v.paused, "  its button pauses it");
    W.window.ppePip?.("toggle"); await W.C.run(50);
    ok(!v.paused, "  ...and plays it");
    W.window.ppePip?.("off");
    ok(!W.document.body.classList.contains("pip"), "  back to full size: as it was");
    W.window.ppePip?.("on");
    W.window.ppePip?.("gone"); await W.C.run(50);
    W.hide(); await W.C.run(300);
    ok(v.paused && W.song.paused, "  the little window closed: the video stops, the song doesn't start", { v: v.paused, song: W.song.paused });
    const { W: W2, v: v2 } = await playing({ app: true });
    W2.window.ppePip?.("on");
    W2.hide(); W2.C.setTimeout(() => v2.sysPause(), 0); await W2.C.run(50);          // (closed: the page hidden first this time)
    W2.window.ppePip?.("gone"); await W2.C.run(300);
    ok(v2.paused && W2.song.paused, "  ...the same with the page hidden first", { v: v2.paused, song: W2.song.paused });
    const { W: W3, v: v3 } = await playing({ app: true });
    W3.window.ppePip?.("on");
    W3.hide(); W3.C.setTimeout(() => v3.sysPause(), 0); await W3.C.run(300);          // (the screen locked in the little window)
    ok(!W3.song.paused, "  the screen locked with it in the little window: the song plays on");
    W3.song.at = 120;
    W3.show(); W3.window.ppeNativeAt = W3.C.now + 1; await W3.C.run(500);   // (unlocked, still in the little window; the app answers)
    ok(!v3.paused && W3.song.paused && Math.abs(v3.currentTime - 120) < 0.6 && v3.parent !== null,
      "  unlocked, still in the little window: the video again, alone, from the song's place", { paused: v3.paused, t: v3.currentTime, big: v3.parent !== null });
  }

  // 8. where the song is in the video (mvalign.py): an intro of 7 s, a scene of 8 s after the song's 60 s
  {
    const { W, v } = await playing({ align: { segments: [[0, 60, 7], [60, 200, 15]] } });
    ok(/\/api\/video\/50\/700\/align\/100$/.test(W.alignAsked || ""), "the server is asked where the song is in the video", W.alignAsked);
    const o = W.api_.mvOwn;
    ok(Math.abs(v.currentTime - 37) < 0.01, "the video takes over from the song's 30 s at its 37 s (after the intro)", v.currentTime);
    ok(o?.vpos && Math.abs(o.vpos() - 37) < 0.01 && o.vlen() === 200, "the seek bar goes by the video: at 37 s of its 200 s", o && [o.vpos?.(), o.vlen?.()]);
    ok(Math.abs(o.pos() - 30) < 0.01, "  ...while the song's place (Plex, the lyrics) is 30 s", o.pos());
    v.currentTime = 70;
    ok(Math.abs(o.pos() - 60) < 0.01, "in the scene (video 70 s): the song's place holds at 60 s", o.pos());
    v.currentTime = 80;
    ok(Math.abs(o.pos() - 65) < 0.01, "after it (video 80 s): the song's 65 s", o.pos());
    v.currentTime = 3;
    ok(o.pos() === 0, "in the intro: the song's start", o.pos());
    o.vseek(150);
    ok(v.currentTime === 150 && Math.abs(o.pos() - 135) < 0.01, "the seek bar moved to 150 s: the video's 150 s (the song's 135 s)", [v.currentTime, o.pos()]);
    W.api_.togglePlay(); await W.C.run(50);       // (paused, then the cover: the song carries on from 135 s)
    W.byId["#npVideo"].onclick(); await W.C.run(200);
    ok(Math.abs(W.song.at - 135) < 0.01 && !W.api_.mvOwn, "back to the cover: the song from 135 s, the seek bar the song's again", [W.song.at, !!W.api_.mvOwn]);
    ok(!o.untimed(), "  the lyrics were timed by it");
  }
  {
    const { W, v } = await playing({ align: { segments: [[0, 60, 7], [60, 200, 15]] }, alignDelay: 2000 });
    ok(Math.abs(v.currentTime - 30) < 0.01, "the answer slow: the video starts the rough way (at 30 s)", v.currentTime);
    await W.C.run(2000);                            // (it's played 2 s more meanwhile, by the clock: the fake doesn't move)
    ok(Math.abs(v.currentTime - 37) < 0.01 && Math.abs(W.api_.mvOwn.pos() - 30) < 0.01, "  then moved to where the song is by it (37 s)", v.currentTime);
  }
  {
    const { W } = await playing({ align: { segments: [] } });
    ok(W.api_.mvOwn?.untimed?.() === true, "a video that isn't the song's recording: the lyrics aren't timed by it");
  }
  {
    const { W, v } = await playing();               // (no answer: the rough way, a video no longer than the song)
    ok(Math.abs(v.currentTime - 30) < 0.01 && W.api_.mvOwn?.untimed?.() === false, "no answer from the server: as before, lyrics timed", v.currentTime);
  }

  // 10. a jump far into the video and the read lost (the Fold, 2026-11-23: PIPELINE_ERROR_READ on an AV1 file): the
  //     song took over, then Plex's conversion seconds later, and the place was lost
  {
    const { W, v } = await playing();
    const o = W.api_.mvOwn, file = v.src;
    o.vseek(150);
    v.error = { code: 2 }; v.fire("error");
    ok(v.src === file && W.song.paused && W.api_.mvOwn, "a far jump, the read lost: the same file again, the song not started", { src: v.src, song: W.song.paused, own: !!W.api_.mvOwn });
    ok(Math.abs(o.vpos() - 150) < 0.01, "  ...the seek bar stays where it was jumped to while it loads", o.vpos());
    o.vseek(160);                                   // (dragged again meanwhile)
    await W.C.run(200);
    ok(Math.abs(v.currentTime - 160) < 0.01 && !v.paused && W.song.paused, "  then it plays on from there (160 s, dragged again meanwhile)", { t: v.currentTime, paused: v.paused, song: W.song.paused });
    v.fire("error"); await W.C.run(200);
    ok(v.src === file && !v.paused, "  a second time: the file again", v.src);
    v.fire("error"); await W.C.run(200);
    ok(/\/hls\//.test(v.src), "  a third within half a minute: Plex's conversion instead, as before", v.src);
  }
  {
    const { W, v } = await playing();
    v.sysPause(); await W.C.run(10);                 // (Chromium may pause it with the error)
    v.currentTime = 120; v.error = { code: 2 }; v.fire("error");
    await W.C.run(200);
    ok(!v.paused && Math.abs(v.currentTime - 120) < 0.01 && W.song.paused, "  the same with the video paused by the error itself", { paused: v.paused, t: v.currentTime });
  }

  // 11. a video ending onto a song with no video (2026-11-23: that song stayed paused, in the little window too)
  const next = { ratingKey: "101", title: "Next", artistKey: "50", duration: 180000 };
  {
    const { W, v } = await playing({ app: true });
    W.next = next;
    W.song.paused = true;                            // (the song's player waits while the video plays it)
    v.ended = true; v.paused = true; v.fire("ended"); await W.C.run(300);
    ok(W.steps.length === 1 && !W.song.paused, "the video ended, the next song has none: it plays", { steps: W.steps, song: W.song.paused });
  }
  {
    const { W, v } = await playing({ app: true });   // (20 Dec: Repeat One, the video again, not the next song)
    W.S.mode.repeat = "one"; W.next = next;
    v.currentTime = 180; v.ended = true; v.paused = true; v.fire("ended"); await W.C.run(300);
    ok(W.steps.length === 0 && v.currentTime === 0 && !v.paused, "Repeat One: the video ended, it plays again", { steps: W.steps, t: v.currentTime, paused: v.paused });
  }
  {
    const { W, v } = await playing({ app: true });
    W.window.ppePip("on");
    W.next = next;
    v.ended = true; v.paused = true; v.fire("ended"); await W.C.run(600);
    const cl = W.document.body.classList;
    ok(!W.song.paused && cl.contains("pip") && cl.contains("pip-art"), "  in the little window: it plays, the cover filling the window", [...cl._s]);
    ok(W.appSaid.at(-1) === true && W.appShape === "1x1", "  the app told it plays (its button: Pause), the window square", [W.appSaid.at(-1), W.appShape]);
    W.window.ppePip("toggle"); await W.C.run(50);
    ok(W.song.paused, "  the little window's button pauses the song");
    W.api_.MV.playState();
    ok(W.appSaid.at(-1) === false, "  ...and the app hears it's paused (its button: Play)", W.appSaid.at(-1));
    W.window.ppePip("off");
    ok(!cl.contains("pip-art") && !cl.contains("pip"), "  out of it: Now Playing as it was", [...cl._s]);
  }
  {
    let full = false, screen = null;
    const viz = { running: () => true, full: () => full, enterFull: (s) => { full = true; screen = s; }, leaveFull: () => { full = false; }, sync() {} };
    const { W, v } = await playing({ app: true, viz });
    W.window.ppePip("on");
    ok(!full, "the visualiser on, a video in the little window: the video, not the visualiser");
    W.next = next;
    v.ended = true; v.paused = true; v.fire("ended"); await W.C.run(600);
    ok(full && screen === false && !W.document.body.classList.contains("pip-art"), "  on to a song with no video: the visualiser fills the window (not the whole screen)", { full, screen, cl: [...W.document.body.classList._s] });
    ok(W.appShape === "16x9", "  ...the window wide", W.appShape);
    W.window.ppePip("off");
    ok(!full, "  out of it: the visualiser back in Now Playing");
  }

  // 12. the page's zoom after the little window (it came back zoomed in, 2026-11-23)
  {
    const { W } = await playing({ app: true });
    const was = W.viewport.content;
    W.window.ppePip("on");
    ok(/maximum-scale=1/.test(W.viewport.content) && !/minimum-scale/.test(W.viewport.content), "the little window: no zooming in", W.viewport.content);
    W.window.ppePip("off");
    ok(/maximum-scale=1/.test(W.viewport.content), "  coming back: still none as the window grows", W.viewport.content);
    await W.C.run(850);
    ok(/minimum-scale=1, maximum-scale=1/.test(W.viewport.content), "  at full size: the zoom put to exactly 1", W.viewport.content);
    await W.C.run(300);
    ok(W.viewport.content === `${was}, minimum-scale=1`, "  then pinching in allowed again, never below 1", W.viewport.content);
    W.window.ppePip("on"); W.window.ppePip("off"); await W.C.run(400); W.window.ppePip("on"); await W.C.run(2000);
    ok(/maximum-scale=1/.test(W.viewport.content) && !/minimum/.test(W.viewport.content), "  back into it just after: stays held", W.viewport.content);
    W.window.ppePip("gone"); await W.C.run(1100);
    ok(W.viewport.content === `${was}, minimum-scale=1`, "  the little window closed: the same", W.viewport.content);
  }

  // 9. the TV: paused away, carries on back
  {
    const at = tvSrc.indexOf("var awayPlaying");
    const end = tvSrc.indexOf("\n  });", at) + 6;
    ok(at > 0, "tvmv.js: the put-away block is there");
    const L = {};
    const doc = { hidden: false, addEventListener: (e, f) => { L[e] = f; } };
    const v = { paused: false, pause() { this.paused = true; }, play() { this.paused = false; return Promise.resolve(); } };
    new Function("document", "video", "showing", tvSrc.slice(at, end))(doc, v, { t: 1 });
    doc.hidden = true; L.visibilitychange();
    ok(v.paused, "TV: put away, the video pauses");
    doc.hidden = false; L.visibilitychange();
    ok(!v.paused, "  back: it carries on");
    v.pause(); doc.hidden = true; L.visibilitychange(); doc.hidden = false; L.visibilitychange();
    ok(v.paused, "  one paused before stays paused");
  }

  console.log(fails ? `\n${fails} failed` : "\nall ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("CRASH " + (e.stack || e)); process.exit(2); });
