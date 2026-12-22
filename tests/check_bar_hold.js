// The player bar jumping back to 0:00 when the app is reopened (2026-11-19).
//
// What the owner saw: closing the app and opening it again, the song and the place in it come
// back and play on, but for a moment the bar and the time beside it drop to the start and then
// jump to the right place again.
//
// Why: the place remembered for a song that isn't loaded yet is `resume`, and position() reports
// it - but the moment play is pressed, loadCurrent() clears `resume`, gives the deck its src and
// leaves the seek to land when the deck has read the song's metadata. In that window the deck's
// own clock is 0, so position() said 0:00, and showTrack() wiped the bar outright as well.
//
// This replays that, through the real functions cut out of static/player.js, with fake decks and
// no browser: the code as it is now, against the code as it was before the fix (made from it by
// the OLD_POS lines below, as the file read before 19 Nov 2026). Every value the bar and the time
// are given is recorded. The old code must show the start; the new must never leave the place.
//
// Run by tests/run_all.py.
"use strict";
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "static", "player.js"), "utf8");
const cut = (a, b, what) => {
  const i = src.indexOf(a);
  const j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in player.js in the shape this harness cuts");
  return src.slice(i, j);
};

// ---- the real code, cut out of static/player.js
const POS = cut("// Converted tracks (ALAC etc.)", "\nconst audio = {", "position()");
const ONTIME = cut("let seeking = false, lastPos = 0", "\n\nfunction setMode(", "onTime()");
const BAR = cut("  if (D.t !== t || !position()) {", "  renderNav();", "showTrack()'s wiping of the bar");
const SEEKTO = cut("function seekTo(sec) {", "\nfunction step(", "seekTo()");
const READY = cut("function seekWhenReady(dk, at) {", "\n// An iPhone's Safari can stop reading", "seekWhenReady()");
for (const [b, want, what] of [[POS, "pendingAt", "position()"], [READY, "wantAt", "seekWhenReady()"], [SEEKTO, "wantAt", "seekTo()"]])
  if (!b.includes(want)) throw new Error(what + " no longer holds the fix (" + want + ")");

// ---- the same code as it was before the fix
const OLD_POS = 'const position = (dk = D) => (dk === D && mvOwn ? mvOwn.pos() : dk === D && resume?.t === dk.t && !dk.el.getAttribute("src") ? resume.at\n  : (dk.off || 0) + dk.el.currentTime);';
const oldPos = POS.replace(/\/\/ Where the deck's clock really is[\s\S]*?: pendingAt\(dk\) \|\| clockPos\(dk\)\);/, OLD_POS);
if (oldPos === POS) throw new Error("couldn't make the old position() out of the new one");
const oldBar = BAR.replace("if (D.t !== t || !position()) {", "if (!D.el.currentTime || D.t !== t) {");
if (oldBar === BAR) throw new Error("couldn't make the old showTrack() bar check out of the new one");
const oldReady = READY.replace(/\n  dk\.wantAt = at; dk\.wantFor = dk\.t;[^\n]*/, "");
if (oldReady === READY) throw new Error("couldn't make the old seekWhenReady() out of the new one");
const oldSeekTo = SEEKTO.replace(/\n  D\.wantAt = 0;[^\n]*/, "");
if (oldSeekTo === SEEKTO) throw new Error("couldn't make the old seekTo() out of the new one");

let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

// ---- the world the cut code runs in
function world(which) {
  const old = which === "old";
  const body = (old ? oldPos : POS) + "\n" + ONTIME + "\n" + (old ? oldReady : READY) + "\n" + (old ? oldSeekTo : SEEKTO)
    + "\nfunction showTrackBar(t) {\n" + (old ? oldBar : BAR) + "\n}\n"
    + "return { onTime, showTrackBar, seekTo, seekWhenReady, length, position,"
    + " setResume: (v) => { resume = v; } };";

  const W = { seen: [], src: null };
  const el = {
    currentTime: 0, duration: NaN, paused: true, _l: {},
    getAttribute: (a) => (a === "src" ? W.src : null),
    addEventListener(name, fn) { (el._l[name] = el._l[name] || []).push(fn); },
    fire(name) { const l = el._l[name] || []; el._l[name] = []; for (const f of l) f(); },
    pause() { el.paused = true; },
  };
  const track = { ratingKey: "404668", title: "Come Said the Boy", duration: 240000 };
  const dk = { el, t: null, i: -1, off: 0, token: null, wantAt: 0, wantFor: null };
  W.el = el; W.dk = dk; W.track = track;
  // what the bar and the time beside it are given, every time they're drawn
  const seekEls = [{ value: 0 }, { value: 0 }];                 // the player bar's slider and Now Playing's
  const curEls = [{ textContent: "0:00" }, { textContent: "0:00" }];
  const mine = (sel) => (sel === ".js-seek" ? seekEls : sel === ".js-cur" ? curEls : []);
  const fmt = (ms) => {
    const s = Math.floor((+ms || 0) / 1000);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  };
  const env = {
    D: dk, resume: null, transTimer: null, mine, mineFixed: mine, fill: () => {}, fmtDur: fmt,
    isLent: (t) => !!t?.lent && typeof t.lent.id === "string" && !!t.lent.id,   // (audit 18 Dec: as player.js has it, since lent songs, 5 Dec)
    renderNav: () => {}, remoteOn: () => false, syncLyrics: () => {}, discordNow: () => {},
    navigator: {}, dlog: () => {}, savePos: () => {}, curTrack: () => track,
    finishFade: () => {}, clearTimeout: () => {}, diagDeck: () => "",
    streamSrc: (rk, off) => "/api/stream/" + rk + (off ? "?o=" + off : ""),
    startDeck: () => {},
  };
  const names = Object.keys(env);
  const made = new Function(...names, body)(...names.map((n) => env[n]));
  W.api = made;
  // what the bar shows now, as seconds into the song (the slider is 0-1000 of the length)
  W.draw = (why) => {
    const d = made.length(), v = seekEls[0].value;
    W.seen.push({ why, at: d && isFinite(d) ? (v / 1000) * d : (v / 1000) * 240, text: curEls[0].textContent,
      both: seekEls[1].value === v && curEls[1].textContent === curEls[0].textContent });
  };
  return W;
}

// ---- the reopening, step by step: the same for both
// `converted` is an ALAC-style stream, which has no length and restarts at an offset when sought
function reopen(W, { at = 95, converted = false, byHand = 0 } = {}) {
  const { api, el, dk, track } = W;
  // 1. the app opens: restoreQueue finds the queue and the place, nothing loaded yet
  api.setResume({ t: track, at });
  dk.t = track; dk.i = 0;
  if (converted) el.duration = Infinity;
  api.showTrackBar(track);                        // (the player comes on screen here: nothing drawn before it)
  api.onTime(); W.draw("opened");
  // 2. play: loadCurrent takes the place off `resume` and hands it to the deck
  api.setResume(null);
  dk.wantAt = at; dk.wantFor = track;
  api.showTrackBar(track); W.draw("the song shown again");
  api.onTime(); W.draw("play pressed");
  // 3. the deck is given the song and starts reading it: its own clock is 0 until the seek lands
  dk.token = {};
  api.seekWhenReady(dk, at);
  W.src = "/api/stream/" + track.ratingKey;
  el.currentTime = 0;
  for (let k = 0; k < 3; k++) { api.onTime(); W.draw("reading it (clock 0:00)"); }
  if (byHand) {                                   // the owner drags the bar before it has started
    api.seekTo(byHand);
    if (!converted) el.currentTime = byHand;      // (a converted stream is asked for again at the offset)
    api.onTime(); W.draw("dragged by hand");
    return;
  }
  // 4. the song's metadata arrives: the seek lands (a converted stream restarts at the offset)
  el.fire("loadedmetadata");
  if (!converted) el.currentTime = at;
  api.onTime(); W.draw("seek landed");
  // 5. playing on
  dk.wantAt = 0;                                  // (player.js does this on the deck's "playing")
  el.currentTime = converted ? 1 : at + 1;
  api.onTime(); W.draw("playing on");
}

function run(name, opts, expectHold) {
  console.log("\n" + name);
  for (const which of ["old", "new"]) {
    const W = world(which);
    reopen(W, opts);
    console.log("  " + which + ": " + W.seen.map((s) => s.text + " @ " + s.why).join("  |  "));
    const at = opts.at == null ? 95 : opts.at;
    const dropped = W.seen.filter((s) => s.at < at - 2);
    if (expectHold && which === "old") ok(dropped.length > 0, "the old code showed the start of the song");
    if (expectHold && which === "new") {
      ok(dropped.length === 0, "the new code never leaves the remembered place");
      ok(W.seen.every((s) => s.both), "the mini player bar and Now Playing both show it");
      ok(W.seen.every((s) => s.text !== "0:00"), "the time beside the bar never says 0:00");
    }
    if (!expectHold) {
      const last = W.seen[W.seen.length - 1];
      ok(Math.abs(last.at - opts.byHand) < 2, which + ": a drag by hand wins over the remembered place (" + last.text + ")");
    }
  }
}

console.log("Reopening the app at 1:35 of a 4:00 song, and what the bar is given:");
run("a streamed song", { at: 95 }, true);
run("a converted (ALAC) song, which restarts at an offset", { at: 95, converted: true }, true);
run("dragged by hand to 0:20 before it had started", { at: 95, byHand: 20 }, false);
run("dragged by hand to 0:20, a converted song", { at: 95, converted: true, byHand: 20 }, false);

// ---- a copy that stopped part way is read again from there (rereadCopy): same window, same fault
console.log("\na song whose copy is read again from 2:00 (the iPhone's stopped reads)");
for (const which of ["old", "new"]) {
  const W = world(which);
  const { api, el, dk, track } = W;
  dk.t = track; dk.i = 0; dk.token = {}; W.src = "blob:x"; el.duration = 240; el.currentTime = 120;
  api.onTime(); W.draw("playing at 2:00");
  // what rereadCopy does: a fresh src read from the start, and the place left for when it's ready
  dk.off = 0; W.src = "blob:y"; el.currentTime = 0;
  api.seekWhenReady(dk, 120);
  api.onTime(); W.draw("reading it again (clock 0:00)");
  el.fire("loadedmetadata"); el.currentTime = 120;
  api.onTime(); W.draw("back where it was");
  console.log("  " + which + ": " + W.seen.map((s) => s.text + " @ " + s.why).join("  |  "));
  const dropped = W.seen.filter((s) => s.at < 118);
  ok(which === "old" ? dropped.length > 0 : dropped.length === 0,
    which === "old" ? "the old code dropped to the start" : "the new code holds 2:00 through the re-read");
}

console.log(fails ? "\n" + fails + " wrong" : "\nall as it should be");
process.exit(fails ? 1 : 0);
