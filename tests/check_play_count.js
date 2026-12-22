// A play counted for the song you jump to (audit 2026-11-27, H3).
//
// Listening past halfway of one song and jumping to another (a list row, Up Next, Previous, a remote jump) gave the
// new song a play at once, and a second one when it really got past halfway. loadCurrent pauses the player and
// prepare() at once gives the deck the new song, uncounted, then waits for its details and its copy. The pause
// fires a timeupdate (the HTML spec's pause steps do), and in that wait the deck said "new song" while its <audio>
// still had the old song's clock and length - so countPlay saw "past 51%" and reported it for the new song.
//
// This cuts the real prepare(), countPlay(), position() and length() out of static/player.js and replays that with
// a fake <audio> that fires timeupdate on pause as a browser does: the code as it is now, and as it was before the
// fix (the notYet guard taken out). Every play sent to Plex is recorded.
//
// Run by tests/run_all.py (check_play_count.py).
"use strict";
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "static", "player.js"), "utf8");
const cut = (a, b, what) => {
  const i = src.indexOf(a), j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in player.js in the shape this harness cuts");
  return src.slice(i, j);
};
const POS = cut("// Converted tracks (ALAC etc.)", "\nconst audio = {", "position()");
const PREPARE = cut("async function prepare(", "\n// The screen kept on", "prepare()");
const COUNT = cut("const HALF = ", "\n\n// ----", "countPlay()");
const GUARD = "  if (dk.notYet || dk.held) return;";
if (!COUNT.includes(GUARD)) throw new Error("countPlay() no longer holds the fix (notYet)");
const OLD_COUNT = COUNT.replace(new RegExp("\\n" + GUARD.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[^\\n]*"), "");
if (OLD_COUNT === COUNT) throw new Error("couldn't make the old countPlay() out of the new one");

let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const later = (ms) => new Promise((r) => setTimeout(r, ms));

function world(which) {
  const sent = [];
  const el = {
    currentTime: 0, duration: NaN, paused: true, _src: null, _l: {},
    getAttribute: (a) => (a === "src" ? el._src : null),
    removeAttribute: () => { el._src = null; },
    set src(v) { el._src = v; el.currentTime = 0; el.duration = NaN; },   // (a new src: the clock and length start again)
    get src() { return el._src; },
    addEventListener(n, f) { (el._l[n] = el._l[n] || []).push(f); },
    fire(n) { for (const f of el._l[n] || []) f(); },
    // (the HTML spec's internal pause steps: if it was playing, a task fires timeupdate, then pause)
    pause() { if (!el.paused) { el.paused = true; setTimeout(() => { el.fire("timeupdate"); el.fire("pause"); }, 0); } },
  };
  const dk = { el, t: null, i: -1, off: 0, level: 1, fade: 1, info: null, counted: false, failed: false, blob: null, token: null, wantAt: 0, wantFor: null };
  const env = {
    D: dk, resume: null, APPLE: false, document: { hidden: false }, URL: { revokeObjectURL: () => {} },
    // (audit 18 Dec: as player.js has it, since lent songs, 5 Dec; none of this check's songs is lent)
    isLent: (t) => !!t?.lent && typeof t.lent.id === "string" && !!t.lent.id, lentSrcs: () => { throw new Error("no lent song in this check"); },
    infoFor: () => later(30).then(() => ({ plays: 3 })),              // (the song's details: over the network)
    Offline: { url: () => later(10).then(() => null), playId: (rk) => "p-" + rk, queuePlay: () => {} },
    levelFor: () => 1, applyVol: () => {}, streamSrc: (rk) => "/api/stream/" + rk,
    PS: { report: true }, S: { offline: false }, isTidal: () => false, isBook: () => false, isLocal: () => false,
    infoCache: new Map(), renderNpInfo: () => {}, api: () => Promise.resolve({}),
    sendTimeline: (t, state, pos) => { sent.push({ rk: t.ratingKey, pos: Math.round(pos) }); return Promise.resolve(true); },
  };
  const body = POS + "\n" + PREPARE + "\n" + (which === "old" ? OLD_COUNT : COUNT) + "\nreturn { prepare, countPlay, position, length };";
  const names = Object.keys(env);
  const api = new Function(...names, body)(...names.map((n) => env[n]));
  el.addEventListener("timeupdate", () => api.countPlay(dk));        // (the deck events: player.js "deck events")
  return { api, el, dk, sent };
}

const A = { ratingKey: "101", title: "Song A", duration: 200000 }, B = { ratingKey: "202", title: "Song B", duration: 240000 };

async function jump(which, { atA = 150 } = {}) {
  const W = world(which), { api, el, dk } = W;
  // A playing, 2:30 of 3:20 in (past halfway) and already counted, as it would be by then
  await api.prepare(dk, A, 0);
  el.duration = 200; el.currentTime = atA; el.paused = false;
  api.countPlay(dk);
  await later(5);
  const forA = W.sent.filter((s) => s.rk === "101").length;
  // jump to B: loadCurrent pauses the decks, prepare gives the deck B and waits for its details and copy
  el.pause();
  const p = api.prepare(dk, B, 1);
  await later(5);                                    // (the pause's timeupdate fires in that wait)
  await p;
  dk.counted = false;                                // (loadCurrent, once prepare is done: D.counted = false)
  const atOnce = W.sent.filter((s) => s.rk === "202").length;
  // B plays: its own clock, under halfway, then past it
  el.duration = 240; el.paused = false;
  for (const s of [10, 60, 110, 125, 130, 200]) { el.currentTime = s; el.fire("timeupdate"); await later(1); }
  const forB = W.sent.filter((s) => s.rk === "202");
  console.log(`  ${which}: plays sent - A ${forA}, B straight after the jump ${atOnce}, B in all ${forB.length} (at ${forB.map((s) => s.pos + " s").join(", ")})`);
  return { forA, atOnce, forB };
}

(async () => {
  console.log("Past halfway of A (2:30 of 3:20), then a jump to B (4:00):");
  const was = await jump("old"), now = await jump("new");
  ok(was.atOnce === 1 && was.forB.length === 2, "(the code before: B got a play the moment it was jumped to, and another later)");
  ok(now.forA === 1, "A's play counted once");
  ok(now.atOnce === 0, "B gets no play from A's place");
  ok(now.forB.length === 1 && now.forB[0].pos >= 0.51 * 240, "B gets its one play when it really passes halfway");

  console.log("\nUnder halfway of A (0:40), then the jump:");
  const under = await jump("new", { atA: 40 });
  ok(under.forA === 0 && under.atOnce === 0 && under.forB.length === 1, "nothing for A, B counted once, later");

  console.log(fails ? "\n" + fails + " wrong" : "\nall as it should be");
  process.exit(fails ? 1 : 0);
})();
