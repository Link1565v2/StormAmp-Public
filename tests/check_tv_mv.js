// Music videos on the TV (static/tvmv.js), 2026-11-25: the 2019 Samsung can't play AV1, and nearly all the
// music videos are AV1 with Opus, so each one showed "This music video won't play on the TV". Now a video the
// TV says it can't play goes to Plex's conversion (HLS) from the start, a file that errors anyway gets it once,
// the conversion is stopped when the video goes, and each way is told to the server's log.
//
// The real tvmv.js runs here with a stand-in page: a fake <video>, fake buttons, a fake api(). Run by
// tests/check_tv_mv.py.
"use strict";
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "static", "tvmv.js"), "utf8");
// tv.js's rule for an end the player doesn't tell of (tvEndMissed), which tvmv.js's own end check uses (audit 11 Dec, L33)
const tvSrc = fs.readFileSync(path.join(__dirname, "..", "static", "tv.js"), "utf8").replace(/\r\n/g, "\n");
const emA = tvSrc.indexOf("function tvEndMissed(w, s) {"), emB = tvSrc.indexOf("\n}\n", emA);
if (emA < 0 || emB < 0) throw new Error("tvEndMissed isn't in tv.js as expected any more");
const tvEndMissed = new Function(tvSrc.slice(emA, emB + 3) + "\nreturn tvEndMissed;")();
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log(`  FAIL ${what}`); } else console.log(`  ok   ${what}`); };
const flush = () => new Promise((r) => setTimeout(r, 0));

function el(tag) {
  const cls = new Set(), ls = {};
  const e = {
    tag, hidden: false, children: [], attrs: {}, style: {}, textContent: "", innerHTML: "", parentNode: null,
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), toggle: (c, on) => { if (on === undefined ? !cls.has(c) : on) cls.add(c); else cls.delete(c); }, contains: (c) => cls.has(c) },
    addEventListener: (ev, f) => { (ls[ev] = ls[ev] || []).push(f); },
    fire: (ev) => (ls[ev] || []).forEach((f) => f({})),
    querySelector: () => el("x"),
    insertBefore: (n) => { n.parentNode = e; e.children.push(n); },
    appendChild: (n) => { n.parentNode = e; e.children.push(n); },
    setAttribute: (k, v) => { e.attrs[k] = v; }, getAttribute: (k) => (e.attrs[k] === undefined ? null : e.attrs[k]),
    removeAttribute: (k) => { delete e.attrs[k]; },
  };
  return e;
}

async function world(o) {
  const row = el("div"), viz = el("button"), play = el("button");
  row.appendChild(viz);
  const video = el("video");
  Object.assign(video, {
    paused: true, currentTime: 0, duration: NaN, volume: 1, error: null,
    canPlayType: (t) => (o.can(t) ? "maybe" : ""),
    play: () => { video.paused = false; video.fire("play"); return Promise.resolve(); },
    pause: () => { video.paused = true; }, load: () => {},
  });
  Object.defineProperty(video, "src", { get: () => video.attrs.src, set: (v) => { video.attrs.src = v; video.srcs.push(v); } });
  video.srcs = [];
  const box = el("div");
  box.querySelector = (q) => (q === "video" ? video : el("x"));
  const xhrs = [], diags = [], toasts = [];
  function XHR() { this.open = (m, u) => { this.u = u; }; this.setRequestHeader = () => {}; this.send = () => xhrs.push(this.u); }
  const track = { ratingKey: "429571", title: "Until the End", artist: "Breaking Benjamin", artistKey: "300", duration: 252500 };
  const vid = Object.assign({ ratingKey: "900", title: "Until the End (Official Video)", duration: 255000, container: "mp4", videoCodec: "av1", audioCodec: "opus" }, o.video || {});
  const ls = { "tv.mvOn": "1" };
  const audio = { paused: false, currentTime: 42, volume: 0.8, pause: () => { audio.paused = true; } };
  const calls = [];
  // (as tv.js's: Previous reads the song's own place)
  const P = { toggle() {}, play() { audio.paused = false; calls.push("play"); }, pause() {}, seekBy() {}, repeat: "all", i: 0, queue: [track, track],
    next(auto) { calls.push("next"); }, prev() { if (audio.currentTime > 3) { audio.currentTime = 0; calls.push("restart"); } else calls.push("back"); } };
  const ticks = [];
  let now = 5e6;
  const env = {
    document: { createElement: (t) => (t === "div" ? box : t === "button" ? el("button") : el(t)), body: el("body"), activeElement: null, addEventListener: () => {} },
    $: (q) => (q === "#npViz" ? viz : play),
    lsGet: (k) => (k in ls ? ls[k] : null), lsSet: (k, v) => { ls[k] = v; },
    api: (u) => (/^\/api\/videos\//.test(u) ? Promise.resolve({ videos: [vid], tracks: { [track.ratingKey]: [vid.ratingKey] } }) : Promise.reject(new Error("no"))),
    cur: () => track, audio, P, S: { screen: "np" }, SK: { key: "K.1+2/3" },
    toast: (m) => toasts.push(m), focusEl: () => {}, ICON: { play: "", pause: "" },
    renderPlaying: () => {}, renderTrack: () => {}, remoteChanged: () => {},
    remoteState: () => ({}), remoteRun: () => {}, tvDiag: (d) => diags.push(d),
    XMLHttpRequest: XHR, window: {},
    setInterval: (f) => { ticks.push(f); return ticks.length; }, Date: { now: () => now }, tvEndMissed,
  };
  const names = Object.keys(env);
  const TvMv = new Function(...names, `${src}\nreturn TvMv;`)(...names.map((n) => env[n]));
  TvMv.sync();
  await flush(); await flush();
  const run = (secs, moving) => { for (let k = 0; k < secs; k++) { now += 1000; if (moving && !video.paused) video.currentTime += 1; ticks.forEach((f) => f()); } };
  return { TvMv, video, row, xhrs, diags, toasts, audio, P, calls, run };
}
const K = "k=" + encodeURIComponent("K.1+2/3");

(async () => {
  console.log("the 2019 Samsung: AV1 with Opus it can't play, HLS it can");
  {
    const W = await world({ can: (t) => /mpegurl/i.test(t) });
    ok(W.row.classList.contains("seven"), "the video button shows, and the row knows to fit seven");
    ok(W.video.srcs.length === 1 && /^\/api\/video\/300\/900\/hls\/start\.m3u8\?s=[0-9a-f]{24}&/.test(W.video.srcs[0]) && W.video.srcs[0].endsWith(K),
      "it goes straight to Plex's conversion, with the stream key: " + W.video.srcs[0]);
    ok(W.diags.some((d) => d.event === "mv-convert" && d.why === "format" && d.vc === "av1" && d.hlsOk === 1), "the server's log is told why");
    W.video.fire("playing");
    ok(W.diags.some((d) => d.event === "mv-playing" && d.via === "hls"), "and that it played, converted");
    const sid = /s=([0-9a-f]+)/.exec(W.video.srcs[0])[1];
    W.TvMv.close(true);
    ok(W.xhrs.some((u) => u === `/api/video/300/900/hls/stop?s=${sid}`), "put away: Plex is told to stop converting it");
    ok(W.video.getAttribute("src") === null, "and the video lets go of it");
  }

  console.log("a TV that says it can play the file, but can't after all");
  {
    const W = await world({ can: () => true });
    ok(W.video.srcs.length === 1 && W.video.srcs[0] === "/api/video/300/900?" + K, "the file first, with the key");
    W.video.error = { code: 4 }; W.video.fire("error");
    ok(W.video.srcs.length === 2 && /\/hls\/start\.m3u8\?s=[0-9a-f]{24}&k=/.test(W.video.srcs[1]), "then Plex's conversion, once");
    ok(W.diags.some((d) => d.event === "mv-convert" && d.why === "error" && d.err === 4), "the log says the file failed (code 4)");
    ok(W.toasts.length === 0, "nothing said yet");
    const sid = /s=([0-9a-f]+)/.exec(W.video.srcs[1])[1];
    W.video.fire("error");
    ok(W.video.srcs.length === 2, "the conversion failing too: not tried again");
    ok(W.toasts.length === 1 && /won't play/.test(W.toasts[0]), "it says the video won't play (the song carries on)");
    ok(W.xhrs.includes(`/api/video/300/900/hls/stop?s=${sid}`), "and the conversion is stopped");
    ok(W.diags.some((d) => d.event === "mv-failed"), "and the log says so");
  }

  console.log("an H.264 video the TV plays as it is");
  {
    const W = await world({ can: (t) => !/av01|opus/.test(t), video: { videoCodec: "h264", audioCodec: "aac" } });
    ok(W.video.srcs.length === 1 && !/hls/.test(W.video.srcs[0]), "the file, as before");
    ok(!W.diags.some((d) => d.event === "mv-convert"), "no conversion asked for");
    W.TvMv.close(true);
    ok(!W.xhrs.some((u) => /\/hls\/stop/.test(u)), "and nothing to stop when it goes");
  }

  console.log("a TV with no HLS either");
  {
    const W = await world({ can: () => false });
    ok(W.video.srcs.length === 1 && !/hls/.test(W.video.srcs[0]), "it tries the file (no conversion it could play)");
    W.video.error = { code: 4 }; W.video.fire("error");
    ok(W.video.srcs.length === 2 && /hls/.test(W.video.srcs[1]), "and still tries the conversion once, in case canPlayType was wrong");
  }

  // (audit 11 Dec) the video up, started at the song's place (0:42), playing
  const started = async (o) => {
    const W = await world(Object.assign({ can: (t) => !/av01|opus/.test(t), video: { videoCodec: "h264", audioCodec: "aac" } }, o || {}));
    W.video.onloadedmetadata();
    return W;
  };
  console.log("Previous while a video's up (audit 11 Dec, L24)");
  {
    const W = await started();
    ok(W.TvMv.isOpen() && W.video.currentTime === 42 && !W.video.paused, "the video is up, from the song's place, playing");
    W.video.currentTime = 100;
    W.P.prev();
    ok(W.video.currentTime === 0 && W.TvMv.isOpen() && W.calls.indexOf("back") < 0, "well into it: the first press goes to its start, the video still up");
    W.video.currentTime = 2;
    W.P.prev();
    ok(!W.TvMv.isOpen() && W.calls[W.calls.length - 1] === "back", "in its first 3 s: the song before (the video put away first)");
    const V = await started();
    V.audio.currentTime = 1;                                // (the song's own place, waiting underneath, near its start)
    V.video.currentTime = 100;
    V.P.prev();
    ok(V.TvMv.isOpen() && V.video.currentTime === 0 && V.calls.indexOf("back") < 0, "by the video's place, not the song's waiting underneath");
  }

  console.log("a video that errors after playing a while (audit 11 Dec, L26)");
  {
    const W = await started();
    W.video.currentTime = 120; W.video.fire("timeupdate");
    W.P.pause();
    W.video.error = { code: 3 }; W.video.fire("error");
    ok(W.video.srcs.length === 2 && /hls/.test(W.video.srcs[1]), "Plex's conversion, once");
    W.video.paused = true;                                  // (a new address: the player starts paused)
    W.video.onloadedmetadata();
    ok(W.video.currentTime === 120, "it goes on from where the video got to (2:00), not where it was opened (0:42): " + W.video.currentTime);
    ok(W.video.paused, "and stays paused, as the person had it");
    W.video.currentTime = 150; W.video.fire("timeupdate");
    W.video.fire("error");
    ok(!W.TvMv.isOpen() && W.audio.currentTime === 150, "the conversion failing too: the song from where the video got to (2:30): " + W.audio.currentTime);
    ok(W.audio.paused && W.calls.indexOf("play") < 0, "paused, as the video was");
    const Q = await started();
    Q.video.currentTime = 80; Q.video.fire("timeupdate");
    Q.video.error = { code: 3 }; Q.video.fire("error"); Q.video.paused = true; Q.video.onloadedmetadata();
    ok(Q.video.currentTime === 80 && !Q.video.paused, "one that was playing: from 1:20, playing");
    Q.video.fire("error");
    ok(Q.audio.currentTime === 80 && !Q.audio.paused, "and the song after it, playing, from 1:20");
  }

  console.log("a video's end its player doesn't tell of (audit 11 Dec, L33)");
  {
    const W = await started();
    W.video.duration = 255;
    W.video.currentTime = 100;
    W.run(10);
    ok(W.calls.indexOf("next") < 0 && W.TvMv.isOpen(), "a stall mid-video (1:40, not moving for 10 s) is left to the player");
    W.run(10, true);
    ok(W.calls.indexOf("next") < 0, "playing on: nothing");
    W.video.currentTime = 254.6;
    let secs = 0;
    while (W.calls.indexOf("next") < 0 && secs < 30) { W.run(1); secs++; }
    ok(secs >= 4 && secs <= 6, "stuck at its end: noticed " + secs + " s after it stopped moving (4 to 6)");
    ok(W.calls.filter((c) => c === "next").length === 1 && !W.TvMv.isOpen(), "it goes on to the next song, once, as \"ended\" would");
    ok(W.diags.some((d) => d.event === "mv-end-missed" && d.how === "stuck" && d.rk === "900"), "the server's log is told how");
    W.video.fire("ended");
    ok(W.calls.filter((c) => c === "next").length === 1, "\"ended\" coming late does nothing more");
    const E = await started();
    E.video.duration = 255; E.video.currentTime = 255; E.video.paused = true; E.video.ended = true;
    E.video.fire("ended");
    E.run(5);
    ok(E.calls.filter((c) => c === "next").length === 1, "its own \"ended\" and the check never both go on");
    const Pz = await started();
    Pz.video.duration = 255; Pz.video.currentTime = 254.6; Pz.video.paused = true;
    Pz.run(10);
    ok(Pz.calls.indexOf("next") < 0, "paused at the end (by the person): nothing");
    const R = await started();
    R.P.repeat = "one"; R.video.duration = 255; R.video.currentTime = 254.6;
    R.run(6);
    ok(R.calls.indexOf("next") < 0 && R.video.currentTime === 0 && R.TvMv.isOpen(), "Repeat One: the video again from its start");
    R.video.currentTime = 254.6; R.run(6);
    ok(R.video.currentTime === 0 && R.diags.filter((d) => d.event === "mv-end-missed").length === 2, "and again the next time round");
  }

  if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
  console.log("\nall passed");
})().catch((e) => { console.log("  FAIL " + (e && e.stack || e)); process.exit(1); });
