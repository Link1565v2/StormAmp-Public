// A song's end the TV's player doesn't tell of (2026-11-25): the Samsung RU7100 sat silent at the end of
// "Barely Breathing" for a minute, its <audio> still "playing", and no "ended" came, so nothing played on.
//
// The real songEnded, tvEndMissed and the once-a-second check are cut out of static/tv.js and run here
// with a fake <audio>, a fake queue and a fake clock. Run by tests/check_tv_end.py.
"use strict";
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "static", "tv.js"), "utf8").replace(/\r\n/g, "\n");
const A = "function songEnded() {";
const B = "}, 1000);\n";
const a = src.indexOf(A), b = src.indexOf(B, a);
if (a < 0 || b < 0) throw new Error("songEnded and the end check aren't in tv.js as expected any more");
const cut = src.slice(a, b + B.length);
for (const want of ['audio.addEventListener("ended", songEnded)', "function tvEndMissed(w, s)", "event: \"end-missed\""])
  if (!cut.includes(want)) throw new Error(`${want} isn't in the cut from tv.js`);
// isLent (a song lent by the phone), taken from tv.js too: the end check's log line uses it (since 4 Dec, cf6f65a;
// missing here, every case below threw and none of them ran until the 11 Dec audit)
const lentLine = /^var isLent = function \(t\) \{.*\};$/m.exec(src);
if (!lentLine) throw new Error("isLent isn't in tv.js as expected any more");
const isLent = new Function(lentLine[0] + "\nreturn isLent;")();

let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log(`  FAIL ${what}`); } else console.log(`  ok   ${what}`); };

function world(o) {
  o = o || {};
  let now = 1000000, tick = null;
  const listeners = {};
  const audio = {
    paused: false, ended: false, seeking: false, currentTime: 0, duration: 190.2, readyState: 4, networkState: 2,
    _src: "/api/stream/417964",
    getAttribute: (k) => (k === "src" ? audio._src : null),
    addEventListener: (ev, f) => { (listeners[ev] = listeners[ev] || []).push(f); },
    fire: (ev) => (listeners[ev] || []).forEach((f) => f()),
    play: () => { audio.paused = false; audio.ended = false; return Promise.resolve(); },
  };
  const queue = o.queue || [{ ratingKey: "417964", title: "Barely Breathing", duration: 190124 }, { ratingKey: "403089", title: "Running Up That Hill", duration: 222402 }];
  const diags = [], nexts = [];
  const P = { queue, i: 0, repeat: o.repeat || "all", fails: 0, triedMp3: false, playId: 1 };
  // (as tv.js's P.next and P.load: the next song, a new playId; at the queue's end with Repeat off, paused)
  P.next = (auto) => {
    nexts.push(auto);
    if (P.i + 1 < P.queue.length) P.i++;
    else if (P.repeat === "all" || !auto) P.i = 0;
    else { audio.paused = true; return; }
    P.playId++; audio.currentTime = 0; audio.ended = false; audio.paused = false;
    audio.duration = P.queue[P.i].duration / 1000; audio._src = "/api/stream/" + P.queue[P.i].ratingKey;
  };
  // (the server's log: POST /api/diag with a line, as the web player's Playback Logging; what's sent is kept)
  function XHR() {
    this.h = {};
    this.open = (m, u) => { this.m = m; this.u = u; };
    this.setRequestHeader = (k, v) => { this.h[k] = v; };
    this.send = (body) => diags.push(this.m === "POST" && this.u === "/api/diag" && this.h["X-PPE"] === "1" ?
      JSON.parse(body).lines.join(" | ") : `(sent wrongly: ${this.m} ${this.u})`);
  }
  // who's listening: signed in (a person on a TV with sign-ins), unless o.who says otherwise
  const W = { auth: o.auth !== undefined ? o.auth : true, profiles: [{ slot: 1, name: "Owner" }] };
  const S = { me: o.me !== undefined ? o.me : 1 };
  const env = {
    P, audio, cur: () => P.queue[P.i], reported: null, S, W, isLent,
    person: (slot) => W.profiles.filter((u) => u.slot === slot)[0],
    setInterval: (f) => { tick = f; return 1; },
    Date: { now: () => now },
    XMLHttpRequest: XHR,
  };
  const names = Object.keys(env);
  const made = new Function(...names, `${cut}\nreturn { tvEndMissed, songEnded };`)(...names.map((n) => env[n]));
  const run = (secs) => { for (let k = 0; k < secs; k++) { now += 1000; if (o.moving && !audio.paused) audio.currentTime += 1; tick(); } };
  return { made, audio, P, diags, nexts, run, at: () => now };
}

console.log("tvEndMissed on its own");
{
  const w = { id: -1, pos: 0, since: 0, endedSince: 0 };
  const f = world().made.tvEndMissed;
  let t = 0, pos = 100, r = [];
  for (let k = 0; k < 10; k++) { r.push(f(w, { id: 1, pos: pos, dur: 190.2, len: 190.1, ended: false, now: t })); pos += 1; t += 1000; }
  ok(r.every((x) => x === null), "a song playing on (its place moving) is never one");
  const w2 = { id: -1, pos: 0, since: 0, endedSince: 0 };
  r = []; t = 0;
  for (let k = 0; k < 10; k++) { r.push(f(w2, { id: 1, pos: 120, dur: 190.2, len: 190.1, ended: false, now: t })); t += 1000; }
  ok(r.every((x) => x === null), "a stall mid-song (2:00, not moving for 10 s) is left to the player");
  const w3 = { id: -1, pos: 0, since: 0, endedSince: 0 };
  r = []; t = 0;
  for (let k = 0; k <= 4; k++) { r.push(f(w3, { id: 1, pos: 189.4, dur: 190.2, len: 190.1, ended: false, now: t })); t += 1000; }
  ok(r.slice(0, 4).every((x) => x === null) && r[4] === "stuck", "stuck within 3 s of the end: \"stuck\" after 4 s, not before");
  ok(f(w3, { id: 2, pos: 189.4, dur: 190.2, len: 190.1, ended: false, now: t }) === null, "a new song (another id) starts the count again");
  const w4 = { id: -1, pos: 0, since: 0, endedSince: 0 };
  ok(f(w4, { id: 1, pos: 195.2, dur: 260, len: 190.1, ended: false, now: 0 }) === null, "5 s past the library's length, the player knowing the song is longer: not cut (audit L24)");
  ok(f(w4, { id: 1, pos: 259, dur: 260, len: 190.1, ended: false, now: 1000 }) === null, "nor near the player's own end, still moving");
  ok(f(w4, { id: 1, pos: 265.2, dur: 260, len: 190.1, ended: false, now: 2000 }) === "past", "5 s past the player's length (the longer) is \"past\"");
  const w4b = { id: -1, pos: 0, since: 0, endedSince: 0 };
  ok(f(w4b, { id: 1, pos: 195.2, dur: 180, len: 190.1, ended: false, now: 0 }) === "past", "the player thinking it shorter: 5 s past the library's length is \"past\"");
  const w4c = { id: -1, pos: 0, since: 0, endedSince: 0 };
  ok(f(w4c, { id: 1, pos: 240, dur: Infinity, len: 190.1, ended: false, now: 0 }) === null, "no length from the player: a short library length doesn't cut it at 5 s past, nor 50");
  ok(f(w4c, { id: 1, pos: 250.2, dur: Infinity, len: 190.1, ended: false, now: 1000 }) === "past", "but 60 s past it is \"past\"");
  const w5 = { id: -1, pos: 0, since: 0, endedSince: 0 };
  ok(f(w5, { id: 1, pos: 195.2, dur: 260, len: 0, ended: false, now: 0 }) === null, "with no length from the library, never \"past\"");
  const w6 = { id: -1, pos: 0, since: 0, endedSince: 0 };
  r = [];
  for (let k = 0; k <= 2; k++) r.push(f(w6, { id: 1, pos: 50, dur: 190.2, len: 190.1, ended: true, now: k * 1000 }));
  ok(r[0] === null && r[1] === null && r[2] === "flag", "the player saying it ended with no \"ended\": \"flag\" after 2 s");
  const w7 = { id: -1, pos: 0, since: 0, endedSince: 0 };
  r = [];
  for (let k = 0; k <= 6; k++) r.push(f(w7, { id: 1, pos: 200, dur: Infinity, len: 0, ended: false, now: k * 1000 }));
  ok(r.every((x) => x === null), "a stream with no length anywhere (Plex's MP3 as it converts) is never cut short");
}

console.log("25 November again: the RU7100 stuck at the end of Barely Breathing, still \"playing\"");
{
  const W = world();
  // playing on to the end, a second at a time (185 -> 190)
  for (let k = 0; k < 5; k++) { W.audio.currentTime = 185.1 + k; W.run(1); }
  ok(W.nexts.length === 0, "nothing while it plays to the end");
  // stuck there: the place stops moving, paused stays false, no "ended"
  let secs = 0;
  while (!W.nexts.length && secs < 30) { W.audio.currentTime = 190.1; W.run(1); secs++; }
  ok(secs >= 4 && secs <= 6, `it's noticed ${secs} s after the place stopped moving (4 to 6 s), not a minute`);
  ok(W.nexts.length === 1 && W.nexts[0] === true, "it goes on to the next song, as \"ended\" would (once)");
  ok(W.P.i === 1 && W.P.playId === 2, "the next song is the one playing");
  ok(W.diags.length === 1 && /event=end-missed/.test(W.diags[0]) && /how=stuck/.test(W.diags[0]) && /rk=417964/.test(W.diags[0]) &&
     /pos=190\.1/.test(W.diags[0]) && /dur=190\.2/.test(W.diags[0]) && /len=190\.1/.test(W.diags[0]),
     "the server's log is told how, with the song, its place and both lengths: " + (W.diags[0] || "(nothing)"));
  for (let k = 0; k < 10; k++) { W.audio.currentTime += 1; W.run(1); }
  ok(W.nexts.length === 1 && W.diags.length === 1, "and the next song, playing on, isn't touched");
}

console.log("a song lent by the phone, stuck at its end");
{
  const W = world({ queue: [{ ratingKey: "lent:ab12", lent: { id: "ab12" }, local: true, title: "A song from your phone", duration: 190124 },
                            { ratingKey: "403089", title: "Running Up That Hill", duration: 222402 }] });
  W.audio._src = "/api/lent/ab12";
  for (let k = 0; k < 8; k++) { W.audio.currentTime = 190.1; W.run(1); }
  ok(W.nexts.length === 1, "it goes on to the next song");
  ok(W.diags.length === 1 && /rk=lent /.test(W.diags[0]) && !/ab12/.test(W.diags[0]), "the log names no phone song, only \"lent\": " + (W.diags[0] || "(nothing)"));
}

console.log("the server's log only once the TV is signed in");
{
  for (const [o, what] of [[{ me: null }, "nobody chosen yet"], [{ me: 2 }, "someone no longer on the TV"],
                           [{ me: null, auth: false }, "no sign-ins on this server, but not started yet"]]) {
    const W = world(o);
    for (let k = 0; k < 7; k++) { W.audio.currentTime = 190.1; W.run(1); }
    ok(W.nexts.length === 1 && W.diags.length === 0, `${what}: it still goes on, and nothing is sent`);
  }
  const L = world({ me: "local", auth: false });
  for (let k = 0; k < 7; k++) { L.audio.currentTime = 190.1; L.run(1); }
  ok(L.diags.length === 1 && /^tv event=end-missed how=stuck/.test(L.diags[0]), "a server with no sign-ins: sent (" + (L.diags[0] || "nothing") + ")");
}

console.log("the player's own \"ended\" and the check never both go on");
{
  const W = world();
  W.audio.currentTime = 190.2; W.audio.ended = true; W.audio.paused = true;
  W.audio.fire("ended");
  ok(W.nexts.length === 1, "\"ended\" goes on to the next song");
  // (a second "ended" for the same song, as a TV might send late)
  W.P.playId--; W.audio.fire("ended"); W.P.playId++;
  ok(W.nexts.length === 1, "a second one for the same song does nothing");
  const V = world();
  V.audio.currentTime = 190.1;
  for (let k = 0; k < 6; k++) { V.audio.currentTime = 190.1; V.run(1); }
  const n = V.nexts.length;
  V.P.playId--; V.audio.fire("ended"); V.P.playId++;
  ok(n === 1 && V.nexts.length === 1, "\"ended\" coming late after the check went on does nothing");
}

console.log("paused, seeking, Repeat One, and the end of the queue");
{
  const W = world();
  W.audio.currentTime = 190.1; W.audio.paused = true;
  W.run(10);
  ok(W.nexts.length === 0 && W.diags.length === 0, "paused at the end (by the person): nothing");
  W.audio.paused = false; W.audio.seeking = true;
  W.run(10);
  ok(W.nexts.length === 0, "seeking: nothing");
  const R = world({ repeat: "one" });
  R.audio.currentTime = 190.1;
  R.run(6);
  ok(R.nexts.length === 0 && R.audio.currentTime === 0 && R.P.playId === 2 && R.diags.length === 1, "Repeat One: the same song from the start, as \"ended\" does");
  const E = world({ repeat: "off", queue: [{ ratingKey: "417964", title: "Barely Breathing", duration: 190124 }] });
  E.audio.currentTime = 190.1;
  E.run(6);
  ok(E.nexts.length === 1 && E.audio.paused, "the queue's last song, Repeat off: it stops there");
  E.run(10);
  ok(E.nexts.length === 1 && E.diags.length === 1, "and stays stopped (not gone on from again)");
  // played again from the start: its end counts again
  E.audio.currentTime = 0; E.audio.play(); E.audio.fire("playing");
  E.audio.currentTime = 190.2; E.audio.ended = true; E.audio.paused = true; E.audio.fire("ended");
  ok(E.nexts.length === 2, "the last song played again: its \"ended\" counts again");
}

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall passed");
