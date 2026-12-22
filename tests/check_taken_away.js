// A call on the iPhone (2026-11-24): replays the ring, a pause by hand and answering, through the real code cut
// out of player.js. The log of that call (the server's log, <data folder>\logs\server.log):
//   11:18:03 pause: ... t=166.1 paused=false / play / playing      (the ring: stopped and started in one instant)
//   11:18:05 pause: ... t=168.4 paused=true                        (paused by hand)
//   11:18:11 play / playing                                        (answered: started again, no tap)
// These are simulated iOS events: only a real call on the real iPhone proves what iOS sends.
//
// Run by tests/run_all.py. Node only, no browser: fake decks, a fake clock.
"use strict";
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "static", "player.js"), "utf8");
const from = src.indexOf("// Every pause and start the page asks for is marked here");
const to = src.indexOf("// <handover>");
if (from < 0 || to < from) throw new Error("the interruption block isn't in player.js any more");
const block = src.slice(from, to);
for (const want of ["takenPause", "takenPlay", "lockCommand", "askedPause", "askedPlay"])
  if (!block.includes(want)) throw new Error(`${want} isn't in the block cut out of player.js`);
for (const [what, re] of [
  ["the lock screen's play", /set\("play", \(\) => lockCommand\("play"\)\)/],
  ["the lock screen's pause", /set\("pause", \(\) => lockCommand\("pause"\)\)/],
  ["the deck's play event", /addEventListener\("play", \(\) => \{ if \(dk === D\) \{ takenPlay\(dk\);/],
  ["the deck's pause event", /addEventListener\("pause", [^\n]*takenPause\(dk\)/],
]) if (!re.test(src)) throw new Error(`${what} isn't wired up in player.js`);
if (/takenWake|takenTry/.test(src)) throw new Error("the page restarts the music by itself again");

let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log(`  FAIL ${what}`); } else console.log(`  ok   ${what}`); };

function world(opts = {}) {
  const W = { now: 60000, log: [], hidden: !!opts.hidden, remote: false, mv: opts.mv || null, track: { title: "Figured You Out" }, toggles: 0 };
  const el = {
    paused: false, ended: false, error: null, currentTime: 166.1, readyState: 4, networkState: 2,
    buffered: { length: 1, start: () => 0, end: () => 229 },
    getAttribute: () => "blob:copy",
    pause() { const was = this.paused; this.paused = true; if (!was) W.queue.push("pause"); },
    play() { const was = this.paused; this.paused = false; if (was) W.queue.push("play"); return Promise.resolve(); },
  };
  W.queue = [];
  const dk = { el, t: W.track };
  W.dk = dk;
  const env = {
    decks: [dk], D: dk, APPLE: opts.apple !== false, performance: { now: () => W.now },
    curTrack: () => W.track, remoteOn: () => W.remote, mvOwn: W.mv, fadeTimer: null,
    dlog: (m) => W.log.push(m),
    diagDeck: (d) => `t=${d.el.currentTime.toFixed(1)} paused=${d.el.paused}`,
    // (player.js's own togglePlay, in short)
    togglePlay: () => { W.toggles++; if (el.paused) el.play(); else el.pause(); },
    startDeck: (d) => { W.starts = (W.starts || 0) + 1; d.el.play(); },
  };
  const names = Object.keys(env);
  W.api = new Function(...names, `${block}\nreturn { takenPause, takenPlay, lockCommand };`)(...names.map((n) => env[n]));
  // the media events, delivered after the code that caused them, as a browser does
  W.flush = () => { while (W.queue.length) { const e = W.queue.shift(); if (e === "pause") W.api.takenPause(dk); else W.api.takenPlay(dk); } };
  W.wait = (ms) => { W.flush(); W.now += ms; };
  W.tap = () => { env.togglePlay(); W.flush(); };                  // the app's ▶/❚❚
  W.lock = (cmd) => { W.api.lockCommand(cmd); W.flush(); };        // a Media Session command
  W.iosPause = () => { if (!el.paused) { el.paused = true; W.queue.push("pause"); } };   // iOS stops it (native pause)
  W.iosResume = () => { if (el.paused) { el.paused = false; W.queue.push("play"); } W.flush(); };   // iOS starts it
  W.playing = () => !el.paused;
  return W;
}

console.log("the call as logged: iOS stops it and sends pause as it rings");
{
  const W = world();
  W.iosPause(); W.lock("pause");
  ok(!W.playing(), "the ring: a pause command to a stopped player doesn't start it (the reported fault)");
  W.wait(6000); W.lock("pause");
  ok(!W.playing(), "answering: another pause command still doesn't start it");
}

console.log("paused by hand, then the call is answered and ended");
{
  const W = world();
  W.tap(); ok(!W.playing(), "paused by hand");
  W.wait(6000); W.lock("pause");
  ok(!W.playing(), "answering (a pause command): stays paused");
  W.wait(100); W.iosResume();
  ok(!W.playing(), "iOS starting it itself: stopped again");
  ok(W.log.some((l) => l.startsWith("started from outside")), "the log says so");
  W.wait(60000); W.iosResume();
  ok(!W.playing(), "hanging up, iOS starting it again: still paused");
}

console.log("paused on the lock screen, then a call");
{
  const W = world({ hidden: true });
  W.lock("pause"); ok(!W.playing(), "paused");
  W.wait(5000); W.iosResume();
  ok(!W.playing(), "iOS's resume after the call doesn't undo it");
}

console.log("a call with no pause by hand");
{
  const W = world({ hidden: true });
  W.iosPause(); W.flush();
  W.wait(60000);
  ok(!W.playing(), "the page doesn't start it by itself during the call");
  W.iosResume();
  ok(W.playing(), "iOS bringing it back after the call is left alone");
}
{
  const W = world({ hidden: true });
  W.iosPause(); W.flush(); W.wait(60000);
  W.hidden = false;
  ok(!W.playing(), "if iOS doesn't, opening StormAmp doesn't start it during a call");
  W.tap();
  ok(W.playing(), "one press of play carries on");
  ok(W.dk.el.currentTime === 166.1, "from the same place");
}

console.log("iOS's own pause command arriving just before or after its pause keeps the resume");
{
  const W = world({ hidden: true });
  W.iosPause(); W.lock("pause"); W.wait(30000); W.iosResume();
  ok(W.playing(), "pause event first: iOS can still bring it back");
}
{
  const W = world({ hidden: true });
  W.iosPause(); W.api.lockCommand("pause"); W.flush(); W.wait(30000); W.iosResume();
  ok(W.playing(), "command first: iOS can still bring it back");
}
{
  const W = world({ hidden: true });
  W.iosPause(); W.flush(); W.wait(5000); W.lock("pause"); W.wait(5000); W.iosResume();
  ok(!W.playing(), "a pause pressed seconds into an interruption counts as by hand");
}

console.log("play still plays");
{
  const W = world();
  W.tap(); W.wait(2000); W.lock("play");
  ok(W.playing(), "the lock screen's play starts it");
  W.wait(2000); W.lock("play");
  ok(W.playing(), "play on a playing player doesn't pause it");
  ok(W.log.some((l) => l.startsWith("lock screen play while playing")) && W.starts === 1, "it gets a pause and a play instead");
}

console.log("the real call of 27 Nov: paused by iOS, page frozen, woken \"playing\" with no sound");
{
  const W = world({ hidden: true });
  W.dk.el.currentTime = 63.3;
  W.iosPause(); W.flush();                         // 09:03:41 pause, taken away
  W.wait(223000);                                  // frozen until 09:07:26
  W.dk.el.paused = false;                          // iOS marks it playing as the page wakes (no sound)
  W.queue.length = 0;
  const pausesBefore = W.log.length;
  W.lock("play");                                  // the lock screen's play, delivered on waking
  ok(W.starts === 1 && W.playing(), "the lock screen's play pauses and plays it, as the two taps in the app did");
  ok(W.log.length > pausesBefore && !W.dk.stayPaused, "and it isn't left held as a pause by hand");
  W.wait(2000); W.iosPause(); W.flush(); W.wait(2000); W.iosResume();
  ok(W.playing(), "after a play by hand, the pause is forgotten");
}

console.log("not an iPhone: the same as before");
{
  const W = world({ apple: false });
  W.lock("pause"); ok(W.toggles === 1 && !W.playing(), "pause toggles");
  W.wait(1000); W.lock("play"); ok(W.toggles === 2 && W.playing(), "play toggles");
  W.wait(1000); W.lock("pause"); W.wait(1000); W.iosResume();
  ok(W.playing(), "a start from outside isn't stopped");
}

console.log("a music video and another player");
{
  let vPlaying = true;
  const W = world({ mv: { playing: () => vPlaying } });
  W.lock("play");
  ok(W.toggles === 0, "a playing video isn't toggled by play");
  W.lock("pause");
  ok(W.toggles === 1, "pause goes to the video");
  vPlaying = false; W.lock("pause");
  ok(W.toggles === 1, "pause on a paused video doesn't start it");
}
{
  const W = world(); W.remote = true;
  W.lock("pause");
  ok(W.toggles === 1, "controlling another player: the command goes through as before");
}

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall good");
