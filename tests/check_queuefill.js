// The queue keeps itself filled (2026-11-25): run by check_queuefill.py.
//
// static/queuefill.js (the one rule: web, iPhone, Windows app, TV) played through with stand-in songs, no
// browser, no network, no Plex. What it checks:
//  - a repeating list longer than Queue Size (3,000 songs, queue 500) played 10,000 songs on: Up Next never
//    empties, is 500 to come again after every song (skipping doesn't run it down: the user, 25 Nov evening),
//    never more than 50 before the song playing, and goes through the whole list in order, round and round
//    (every song, none skipped or twice in a time round);
//  - the same shuffled: each time round is a new order, every song once a time round, and never the song
//    that ended one time round straight after it;
//  - a 25-song playlist with Repeat off is 25 songs; on Repeat all it's 25 to come, not 500 (14 Dec), and on
//    as it plays; one song on Repeat all is in Up Next once; a queue filled to 500 the old way is cut to 25;
//    Repeat turned off then: the times round still to come go, the one playing ends at its last song;
//  - a 3,000-song list with Repeat off: put in as it plays, ending at its last song (done, for Keep Playing);
//  - Keep Playing's songs fill the room; turned to Repeat all, the ones not played yet go;
//  - Queue Size and Earlier Songs Kept as set (and kept in bounds); made smaller, the queue follows;
//  - Shuffle turned on and off mid-list: the song carries on, what's played stays, the rest of the list follows;
//  - songs added by hand play once, not every time round;
//  - fill() run again with nothing changed changes nothing.
"use strict";
const path = require("path");
const QF = require(path.join(__dirname, "..", "static", "queuefill.js"));

let fails = 0, passes = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log("FAIL  " + what); } };
const songs = (n, tag = "s") => Array.from({ length: n }, (_, k) => ({ ratingKey: `${tag}${k}`, title: `${tag} ${k}` }));
// a seeded random (mulberry32, as check_shuffle uses)
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffleOrder = (rand) => (base, at) => {
  const a = base.map((_, k) => k).filter((k) => k !== at);
  for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; }
  return at != null && at >= 0 ? [at, ...a] : a;
};
// play the next song: what the player does (the queue's place moves on, then fill)
const next = (pl, o) => { pl.i++; return QF.fill(pl, o); };

// ---- a repeating list longer than the cap, in order
{
  const base = songs(3000);
  const pl = QF.start(base, null, 0, 500, 50);
  const o = { repeat: "all", max: 500, prev: 50 };
  QF.fill(pl, o);
  ok(pl.queue.length === 501 && pl.i === 0, "3,000 songs: the queue starts with the song and 500 after it");
  const played = [pl.queue[pl.i]];
  let empty = false, over = false, back = false, short = 0;
  for (let n = 0; n < 10000; n++) {
    if (pl.i + 1 >= pl.queue.length) { empty = true; break; }
    next(pl, o);
    played.push(pl.queue[pl.i]);
    if (QF.left(pl) < 1) empty = true;
    if (QF.left(pl) > 500) over = true;
    if (QF.left(pl) < 500) short++;
    if (pl.i > 50) back = true;
  }
  ok(!empty, "Repeat all, 3,000 songs, queue 500: Up Next never runs out over 10,000 songs");
  ok(!over, "...and never holds more than Queue Size (500) still to come");
  ok(!short, `...and after every song (a skip too) it's 500 to come again: skipping doesn't run it down (${short} short)`);
  ok(!back, "...and never more than Earlier Songs Kept (50) before the song playing");
  ok(played.every((t, k) => t === base[k % 3000]), "...and plays the whole list in order, round and round (10,001 songs, 3 times round and more)");
}

// ---- the same, shuffled each time round
{
  const base = songs(300), rand = rng(7), ord = shuffleOrder(rand);
  const pl = QF.start(base, ord(base, -1), 0, 500, 50);
  const o = { repeat: "all", max: 500, prev: 50, order: (b) => ord(b, -1) };
  QF.fill(pl, o);
  const played = [pl.queue[pl.i]];
  for (let n = 0; n < 300 * 6 - 1; n++) { next(pl, o); played.push(pl.queue[pl.i]); }
  const rounds = [];
  for (let r = 0; r < 6; r++) rounds.push(played.slice(r * 300, r * 300 + 300));
  ok(rounds.every((r) => new Set(r).size === 300), "Shuffle + Repeat all: every song once each time round (6 times round)");
  ok(new Set(rounds.map((r) => r.map((t) => t.ratingKey).join())).size === 6, "...and each time round is a new order");
  ok(played.every((t, k) => k === 0 || t !== played[k - 1]), "...and never the same song twice in a row (not where one time round meets the next)");
  // the join, made to happen: an order that would put the last song first
  const two = songs(2), p2 = QF.start(two, [0, 1], 0, 50, 5);
  QF.fill(p2, { repeat: "all", max: 50, prev: 5, order: () => [1, 0] });
  ok(p2.queue.every((t, k) => k === 0 || t !== p2.queue[k - 1]), "A 2-song list shuffled: the song that ended a time round never starts the next");
}

// ---- a short playlist
{
  const base = songs(25);
  const pl = QF.start(base, null, 0, 500, 50);
  let r = QF.fill(pl, { repeat: "off", max: 500, prev: 50 });
  ok(pl.queue.length === 25 && r.done, "25 songs, Repeat off: the queue is the 25 songs");
  r = QF.fill(pl, { repeat: "all", max: 500, prev: 50 });
  ok(pl.queue.length === 26 && pl.queue.every((t, k) => t === base[k % 25]), "...Repeat all: 25 to come, not 500 (the list once round: the song playing comes again last), in order (14 Dec)");
  let low = 0, high = 0;
  for (let n = 0; n < 100; n++) { next(pl, { repeat: "all", max: 500, prev: 50 }); if (QF.left(pl) < 25) low++; if (QF.left(pl) > 25) high++; }
  ok(pl.queue.length === 50 && pl.queue[pl.i] === base[100 % 25] && pl.i === 24, "...100 songs on: still 25 to come, the rest of the list (24) before it and no more, the right song playing");
  ok(!low && !high && pl.queue.every((t, k) => t === base[(k + 100 - 24) % 25]), "...after every song exactly 25 to come, round and round in order: it never runs down");
  const was = pl.queue[pl.i];
  QF.fill(pl, { repeat: "off", max: 500, prev: 50 });
  ok(pl.queue[pl.i] === was && pl.queue.length - pl.i - 1 === 24, "...Repeat off then: the song carries on and the time round ends at its last song (24 to come)");
  ok(pl.queue[pl.queue.length - 1] === base[24], "...the last one is the list's last");
  QF.fill(pl, { repeat: "all", max: 500, prev: 50 });
  ok(QF.left(pl) === 25 && pl.queue.every((t, k) => k === 0 || t === base[(base.indexOf(pl.queue[k - 1]) + 1) % 25]), "...Repeat all again: filled again (25 to come), still in order");
  // one song on Repeat all: that song once in Up Next, not 500 times, and it still plays on and on
  const one = songs(1), p1 = QF.start(one, null, 0, 500, 50), o1 = { repeat: "all", max: 500, prev: 50 };
  QF.fill(p1, o1);
  ok(p1.queue.length === 2 && p1.queue.every((t) => t === one[0]), "One song, Repeat all: it's in Up Next once, not 500 times");
  let ran = false;
  for (let n = 0; n < 200; n++) { next(p1, o1); if (QF.left(p1) !== 1 || p1.queue[p1.i] !== one[0]) ran = true; }
  ok(!ran && p1.i === 0 && p1.queue.length === 2, "...and it plays on and on (200 times), still once in Up Next, with no copies of it piling up before it (20 Dec)");
  QF.fill(p1, { repeat: "one", max: 500, prev: 50 });
  const p1b = QF.start(one, null, 0, 500, 50);
  QF.fill(p1b, { repeat: "one", max: 500, prev: 50 });
  ok(p1b.queue.length === 1, "...Repeat One: just the song (the player repeats it)");
  // a list longer than Queue Size, Repeat all: still Queue Size to come (only a shorter list is shown once)
  const p500 = QF.start(songs(500), null, 0, 500, 50);
  QF.fill(p500, o1);
  ok(QF.left(p500) === 500, "A 500-song list, Repeat all: 500 to come (the song playing comes again at the end)");
  const p50 = QF.start(songs(80), null, 0, 50, 5);
  QF.fill(p50, { repeat: "all", max: 50, prev: 5 });
  ok(QF.left(p50) === 50, "An 80-song list, Queue Size 50: 50 to come");
}

// ---- a long list, Repeat off
{
  const base = songs(3000);
  const pl = QF.start(base, null, 10, 500, 50);
  const o = { repeat: "off", max: 500, prev: 50 };
  let r = QF.fill(pl, o);
  ok(pl.queue.length === 511 && pl.queue[pl.i] === base[10] && pl.i === 10 && !r.done, "3,000 songs from the 11th, Repeat off: the 10 before it, it and 500 after it now");
  const played = [pl.queue[pl.i]];
  while (pl.i + 1 < pl.queue.length) { r = next(pl, o); played.push(pl.queue[pl.i]); }
  ok(played.length === 2990 && played.every((t, k) => t === base[10 + k]), "...plays on to the list's last song, every song once, in order");
  ok(r.done && r.room > 0, "...then it's done, with room for Keep Playing");
  // Keep Playing
  const radio = songs(40, "r");
  const n = QF.addRadio(pl, radio, 500);
  ok(n === 40 && pl.radioAt === pl.queue.length - 40, "Keep Playing's songs go at the end, where they start kept");
  QF.fill(pl, o);
  ok(pl.queue.length === pl.radioAt + 40, "...Repeat off: they stay");
  next(pl, o); next(pl, o);
  QF.fill(pl, { repeat: "all", max: 500, prev: 50 });
  ok(pl.queue[pl.i] === radio[1] && pl.radioAt === null && pl.queue[pl.i + 1] === base[0], "Repeat all with Keep Playing's song playing: it carries on, the rest of them go, the list goes round again");
  ok(QF.left(pl) === 500, "...filled to 500 to come");
}

// ---- Keep Playing fills only the room
{
  const base = songs(480), pl = QF.start(base, null, 0, 500, 50);
  QF.fill(pl, { repeat: "off", max: 500, prev: 50 });
  ok(QF.addRadio(pl, songs(50, "r"), 500) === 21 && QF.left(pl) === 500 && QF.room(pl, 500) === 0, "Keep Playing: only as many as fit in Queue Size (479 to come: 21 of them)");
}

// ---- the settings
{
  ok(QF.sizes(undefined, undefined).max === 500 && QF.sizes().prev === 50, "Queue Size 500 and Earlier Songs Kept 50 unless changed");
  ok(QF.sizes(5, 9999).max === 50 && QF.sizes(99999, -3).max === 5000 && QF.sizes(1, -3).prev === 0 && QF.sizes(5000, 9999).prev === 500, "Settings kept in bounds (50 to 5,000; 0 to 500)");
  ok(QF.sizes(60, 500).prev === 500 && QF.sizes(60, 500).max === 60, "Earlier Songs Kept doesn't come out of Queue Size: they're kept as well as it"); 
  const base = songs(3000), pl = QF.start(base, null, 0, 1000, 200), o = { repeat: "all", max: 1000, prev: 200 };
  QF.fill(pl, o);
  for (let n = 0; n < 400; n++) next(pl, o);
  ok(pl.queue.length === 1201 && pl.i === 200, "Queue Size 1,000, Earlier Songs Kept 200: as set (200 before, 1,000 to come)");
  const cur = pl.queue[pl.i];
  QF.fill(pl, { repeat: "all", max: 300, prev: 20 });
  ok(pl.queue.length === 321 && pl.i === 20 && pl.queue[pl.i] === cur, "...made smaller (300, 20): the queue follows, the song still playing");
  for (let n = 0; n < 2000; n++) next(pl, { repeat: "all", max: 300, prev: 20 });
  ok(pl.queue.every((t, k) => k === 0 || t === base[(base.indexOf(pl.queue[k - 1]) + 1) % 3000]), "...and the list still goes on in order after it (nothing lost where it was cut)");
  // cut through an earlier time round: a queue kept from before 14 Dec (a 25-song list filled to 500 with it again
  // and again, on this device or another's), now filled the new way: 25 to come, nothing of it skipped
  for (const at of [0, 7, 24]) {
    const b25 = songs(25), p25 = QF.start(b25, null, 0, 500, 50);
    for (let n = 0; n < 500; n++) { if (n % 25 === 0) p25.passAt.push(p25.queue.length); p25.queue.push(b25[n % 25]); }
    p25.fill = { order: [...Array(25).keys()], k: 25 };
    for (let n = 0; n < at + 30; n++) p25.i++;                // (played on 30 and more the old way)
    const o25 = { repeat: "all", max: 500, prev: 20 };
    QF.fill(p25, o25);
    ok(QF.left(p25) === 25 && p25.i === 20, `A queue filled to 500 the old way (${at + 30} played): now 25 to come, 20 before it`);
    const heard = [p25.queue[p25.i]];
    for (let n = 0; n < 300; n++) { next(p25, o25); heard.push(p25.queue[p25.i]); }
    ok(QF.left(p25) === 25 && heard[0] === b25[(at + 30) % 25] && heard.every((t, k) => k === 0 || t === b25[(b25.indexOf(heard[k - 1]) + 1) % 25]),
      "...the rest of that time round still comes, then on round again in order");
  }
  const p0 = QF.start(songs(10), null, 5, 500, 0);
  QF.fill(p0, { repeat: "off", max: 500, prev: 0 });
  ok(p0.i === 0 && p0.queue.length === 5, "Earlier Songs Kept 0: nothing before the song playing");
}

// ---- Shuffle on and off mid-list
{
  const base = songs(100), rand = rng(3), ord = shuffleOrder(rand);
  const pl = QF.start(base, null, 0, 500, 50), o = { repeat: "off", max: 500, prev: 50 };
  QF.fill(pl, o);
  for (let n = 0; n < 9; n++) next(pl, o);
  const before = pl.queue.slice(0, pl.i + 1);
  ok(QF.reshuffle(pl, true, ord), "Shuffle on with a list");
  QF.fill(pl, o);
  ok(pl.queue.slice(0, pl.i + 1).every((t, k) => t === before[k]), "...what's played stays, the song carries on");
  ok(pl.queue.length === 10 + 99 && new Set(pl.queue.slice(pl.i)).size === 100, "...then the rest of the list, shuffled, each song once");
  for (let n = 0; n < 5; n++) next(pl, o);
  const cur = pl.queue[pl.i];
  QF.reshuffle(pl, false); QF.fill(pl, o);
  const at = base.indexOf(cur);
  ok(pl.queue[pl.i] === cur && pl.queue.slice(pl.i).every((t, k) => t === base[at + k]) && pl.queue.length - pl.i === 100 - at, "Shuffle off: from the same song, the list in its own order to its end");
  ok(QF.reshuffle({ queue: [base[0]], i: 0, base: null }, true) === false, "No list to go by: reshuffle leaves it to the old way");
}

// ---- added by hand
{
  const base = songs(5), pl = QF.start(base, null, 0, 50, 5), o = { repeat: "all", max: 50, prev: 5 };
  QF.fill(pl, o);
  pl.queue.splice(1, 0, { ratingKey: "extra", title: "extra" });
  pl.passAt = pl.passAt.map((p) => p + 1);         // (as player.js moves its marks for a song put in)
  QF.fill(pl, o);
  ok(QF.left(pl) === 5 && pl.queue[1].ratingKey === "extra", "A song added by hand (unmarked, as before the mark) to a 5-song list on Repeat all: kept, the list's last gives way (it comes again)");
  const p2 = QF.start(base, null, 0, 50, 5);
  QF.fill(p2, o);
  p2.queue.splice(1, 0, ...QF.byHand([{ ratingKey: "extra2", title: "extra2" }]));
  p2.passAt = p2.passAt.map((p) => p + 1);
  QF.fill(p2, o);
  ok(QF.left(p2) === 6 && p2.queue.slice(2).every((t, k) => t === base[(k + 1) % 5]), "...marked (as player.js and Hub.kt add them): as well as the list's 5 to come, none of them gives way");
  const seen = [];
  for (let n = 0; n < 200; n++) { next(pl, o); seen.push(pl.queue[pl.i]); }
  ok(seen.filter((t) => t.ratingKey === "extra").length === 1, "...it plays once, not every time round");
  const lib = seen.filter((t) => t.ratingKey !== "extra");
  ok(lib.every((t, k) => k === 0 || t === base[(base.indexOf(lib[k - 1]) + 1) % 5]), "...and the list after it carries on in order (none lost where the end gave way)");
}

// ---- added by hand to a list longer than Queue Size (audit 2026-11-27: Add to Queue's song was cut straight back
// out, and the list's last song then went in twice); and Shuffle keeping them (it threw Up Next's away)
{
  const base = songs(2000), o = { repeat: "off", max: 500, prev: 50 };
  const pl = QF.start(base, null, 0, 500, 50);
  QF.fill(pl, o);
  const add = { ratingKey: "mine", title: "mine" };
  pl.queue.push(add);                                // (as player.js addToQueue: the end, no time round or Keep Playing after)
  QF.fill(pl, o);
  ok(pl.queue.includes(add), "Add to Queue, 2,000-song list, Queue Size 500: the song added stays in Up Next");
  ok(QF.left(pl) === 500, "...which is still Queue Size to come (the list's last one gave way)");
  const heard = [];
  while (pl.i + 1 < pl.queue.length) { next(pl, o); heard.push(pl.queue[pl.i]); }
  const list = heard.filter((t) => t !== add);
  ok(heard.filter((t) => t === add).length === 1, "...it plays once");
  ok(list.length === 1999 && list.every((t, k) => t === base[k + 1]), "...and the whole list plays in order round it: none lost, none twice");
  const many = songs(600, "m"), p2 = QF.start(base, null, 0, 500, 50);
  QF.fill(p2, o);
  p2.queue.push(...many);
  QF.fill(p2, o);
  ok(many.every((t) => p2.queue.includes(t)) && p2.queue[1] === many[0], "600 added by hand to a 500 queue: all kept, next after the song playing");
  const h2 = [];
  while (p2.i + 1 < p2.queue.length) { next(p2, o); h2.push(p2.queue[p2.i]); }
  ok(h2.length === 2599 && h2.slice(0, 600).every((t, k) => t === many[k]) && h2.slice(600).every((t, k) => t === base[k + 1]),
    "...they play, then the list carries on from where it was, every song once");
  const rand = rng(11), p3 = QF.start(songs(50), null, 0, 500, 50);
  QF.fill(p3, o);
  const pn = songs(3, "n");
  p3.queue.splice(1, 0, ...pn);                       // (Play Next: three songs that aren't in the list)
  p3.queue.push({ ratingKey: "s7", title: "s 7" });   // (and one that is, at the end)
  QF.reshuffle(p3, true, shuffleOrder(rand)); QF.fill(p3, o);
  ok(pn.every((t, k) => p3.queue[1 + k] === t), "Shuffle on: songs added by hand (not in the list) are kept, next after the song playing");
  ok(p3.queue.length === 1 + 3 + 49 && new Set(p3.queue.slice(4).map((t) => t.ratingKey)).size === 49, "...then the rest of the list shuffled, each song once (one also added by hand plays in its place)");
  QF.reshuffle(p3, false); QF.fill(p3, o);
  ok(pn.every((t, k) => p3.queue[1 + k] === t), "Shuffle off: still kept");
}

// ---- one of the list's own songs added by hand (the review of 27 Nov: only a song that wasn't in the list counted
// as added by hand, so Add to Queue of a long playlist's own song - one played already, or one far ahead - was cut
// straight back out, with the toast saying it was added). What player.js puts in is a marked copy: QF.byHand.
{
  const base = songs(2000), o = { repeat: "off", max: 500, prev: 50 };
  for (const [what, n] of [["one played already (song 5)", 5], ["one far ahead (song 1,500)", 1500], ["the next one to be put in (song 521)", 521]]) {
    const pl = QF.start(base, null, 0, 500, 50);
    QF.fill(pl, o);
    for (let k = 0; k < 20; k++) next(pl, o);
    const [add] = QF.byHand([base[n]]);
    ok(add !== base[n] && add.byHand === true && add.ratingKey === base[n].ratingKey && !("byHand" in base[n]), `Added by hand, ${what}: a marked copy, the list's own left as it is`);
    pl.queue.push(add);                              // (as player.js addToQueue)
    QF.fill(pl, o);
    ok(pl.queue.indexOf(add) > pl.i, "...it stays in Up Next");
    ok(QF.left(pl) === 500, "...which is still Queue Size to come (the list's last one gave way)");
    const heard = [pl.queue[pl.i]];
    while (pl.i + 1 < pl.queue.length) { next(pl, o); heard.push(pl.queue[pl.i]); }
    const list = heard.filter((t) => t !== add);
    ok(heard.filter((t) => t === add).length === 1, "...it plays once as added");
    ok(list.length === 1980 && list.every((t, k) => t === base[20 + k]), "...and the list plays on in order round it, every song once, its own copy of that song too");
  }
  // Play Next of the list's own, then Queue Size made smaller: it's not taken for the list's
  const pl = QF.start(base, null, 0, 500, 50);
  QF.fill(pl, o);
  const [pn] = QF.byHand([base[400]]);
  pl.queue.splice(1, 0, pn);
  QF.fill(pl, { repeat: "off", max: 100, prev: 50 });
  ok(pl.queue[1] === pn && QF.left(pl) === 100, "Play Next of one of the list's own, Queue Size made smaller: still next");
  // Shuffle on and off: kept, and the list's own copy still comes in its place
  const p3 = QF.start(songs(50), null, 0, 500, 50), rand = rng(5);
  QF.fill(p3, o);
  const [mine] = QF.byHand([p3.base[7]]);
  p3.queue.push(mine);
  QF.reshuffle(p3, true, shuffleOrder(rand)); QF.fill(p3, o);
  ok(p3.queue[1] === mine && p3.queue.length === 51 && new Set(p3.queue.slice(2)).size === 49 && p3.queue.slice(2).includes(p3.base[7]),
    "Shuffle on: one of the list's own added by hand is kept next, and the list's 49 still follow, each once");
  QF.reshuffle(p3, false); QF.fill(p3, o);
  ok(p3.queue[1] === mine && p3.queue.slice(2).every((t, k) => t === p3.base[1 + k]), "Shuffle off: still kept, then the list in its own order");
  // a list is never made of marked songs (a queue started from songs that were added by hand somewhere else)
  const p4 = QF.start(QF.byHand(songs(3)), null, 0, 50, 5);
  ok(p4.base.every((t) => !("byHand" in t)) && p4.queue.every((t) => !("byHand" in t)) && QF.plain(base[0]) === base[0], "A list started from marked songs: they're the list's own, unmarked");
}

// ---- what a list on screen draws (20 Dec: each song of a short list on Repeat all once, though the player has some twice)
{
  const key = (q, s) => (s || q.map((_, k) => k)).map((k) => q[k].ratingKey), uniq = (a) => new Set(a).size === a.length;
  for (const [n, shuffled] of [[1, false], [2, false], [2, true], [25, false], [25, true], [499, true]]) {
    const base = songs(n), ord = shuffleOrder(rng(n + 1));
    const pl = QF.start(base, shuffled ? ord(base, -1) : null, 0, 500, 50);
    const o = { repeat: "all", max: 500, prev: 50, order: shuffled ? (b) => ord(b, -1) : null };
    QF.fill(pl, o);
    let bad = 0;
    for (let s = 0; s < Math.min(120, n * 4 + 10); s++) {
      // (before the fill too: it comes 3 s into a song)
      for (const when of [0, 1]) {
        if (when) QF.fill(pl, o);
        const show = QF.once(pl.queue, pl.i, "all", 500), keys = key(pl.queue, show);
        if (!uniq(keys) || !(show || [pl.i]).includes(pl.i)) bad++;
        if (pl.i >= 49 || n < 50) if (keys.length !== n && n < 50) bad++;
        // (the next song is the one drawn next)
        if (n > 1 && show && show[show.indexOf(pl.i) + 1] !== pl.i + 1) bad++;
        // (and the one before it is drawn above it, unless it's also the next or the same song)
        if (show && pl.i > 0 && ![pl.queue[pl.i], pl.queue[pl.i + 1]].includes(pl.queue[pl.i - 1]) && show[show.indexOf(pl.i) - 1] !== pl.i - 1) bad++;
      }
      pl.i++;
    }
    ok(!bad, `${n} song${n > 1 ? "s" : ""}${shuffled ? " shuffled" : ""} on Repeat all: the list on screen has each once, the one before, the playing one and the next in their places, all the way (${bad} wrong)`);
  }
  const a = songs(1)[0], b = songs(3, "b");
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  ok(same(QF.once(Array(500).fill(a), 4, "all", 500), [4]), "A queue of 500 copies of one song from before (or another device): drawn once");
  ok(same(QF.once([a, a, a], 1, "one", 500), [1]) && QF.once(songs(900), 60, "one", 500) === null && same(QF.once([a, a], 0, "off", 500), [0]), "...and on Repeat One one song's copies once, any other queue all there (greyed by player.js); with Repeat off, one song's copies once");
  ok(QF.once([b[0], b[1], b[0], b[2]], 0, "off", 500) === null, "Repeat off, a playlist with a song in it twice: drawn as it is");
  const [mine] = QF.byHand([b[1]]);
  ok(same(QF.once([b[0], mine, b[1], b[2], b[0]], 0, "all", 500), [0, 1, 2, 3]), "A song added by hand is drawn as well as the list's own");
  const big = songs(900), q = big.slice(0, 551); q[300] = big[60];
  ok(QF.once(q, 50, "all", 500) === null, "A list longer than Queue Size: drawn as it is (More Often plays a song twice)");
  ok(QF.once([], -1, "all", 500) === null && QF.once(big.slice(0, 5), 2, "all", 500) === null, "Nothing playing, or nothing twice: drawn as it is");
}

// ---- nothing to do
{
  const base = songs(25), pl = QF.start(base, null, 0, 500, 50), o = { repeat: "all", max: 500, prev: 50 };
  QF.fill(pl, o);
  const snap = JSON.stringify(pl);
  const r = QF.fill(pl, o);
  ok(!r.changed && JSON.stringify(pl) === snap, "fill() again with nothing new: nothing changes");
}

// ---- each song's number (nums): its place in the list, whatever Repeat is, round after round
for (const [n, max, prev, shuf] of [[25, 500, 50, false], [25, 500, 50, true], [900, 60, 20, false], [900, 60, 20, true], [2, 500, 50, true], [1, 500, 50, false]]) {
  const rand = rng(n + (shuf ? 1 : 0)), so = shuffleOrder(rand), base = songs(n);
  let cur = shuf ? so(base, -1) : null;
  const o = { repeat: "all", max, prev, order: () => (shuf ? so(base, -1) : null) };
  const pl = QF.start(base, cur, 0, max, prev);
  let bad = 0, want = 1;
  QF.fill(pl, o);
  for (let s = 0; s < n * 4 + 3; s++) {
    const a = QF.nums(pl), m = a.slice();
    // (the one playing counts up round the list; those after it follow on; and changing Repeat changes none of them)
    if (a[pl.i] !== want) bad++;
    for (let k = 1; k < a.length; k++) if (a[k] !== a[k - 1] % n + 1) bad++;
    if (!shuf && a.some((x, k) => base[x - 1] !== pl.queue[k])) bad++;
    const c = JSON.parse(JSON.stringify(pl));
    for (const repeat of ["one", "off", "all"]) { QF.fill(c, { ...o, repeat }); const b = QF.nums(c); for (let k = 0; k <= c.i; k++) if (b[k] !== m[k + pl.i - c.i]) bad++; }
    want = want % n + 1; next(pl, o);
  }
  ok(!bad, `${n} songs${shuf ? ", shuffled" : ""}: each keeps its number round after round and through every Repeat (${bad} wrong)`);
}
{
  const base = songs(30), pl = QF.start(base, null, 11, 500, 50), o = { repeat: "off", max: 500, prev: 50 };
  QF.fill(pl, o);
  pl.queue.splice(12, 0, ...QF.byHand([base[3], { ratingKey: "new" }]));
  QF.addRadio(pl, [{ ratingKey: "r1" }], 500);
  const a = QF.nums(pl);
  ok(a[11] === 12 && a[12] === 0 && a[13] === 0 && a[14] === 13 && a[a.length - 1] === 0, "...songs added by hand and Keep Playing's have none, and the list's carry on after them");
  pl.queue.splice(15, 1);
  ok(QF.nums(pl)[14] === 13 && QF.nums(pl)[15] === 15, "...and one taken out leaves the others' as they were");
  ok(QF.nums({ queue: base, i: 0 }) === null, "...and with no list to go by there are none");
  const d = [0, 1, 0, 2, 0].map((k) => base[k]), p2 = QF.start(d, null, 0, 500, 50);
  QF.fill(p2, { repeat: "all", max: 500, prev: 50 });
  ok(QF.nums(p2).slice(0, 5).join() === "1,2,3,4,5", "...and a song in the list three times has each place's own");
}

// ---- the Android app's copy (QueueFill.kt): the same steps, written down with what queuefill.js gives after each,
// for android/app/src/test/.../QueueFillTest.kt to replay (a plain JVM test, no phone). Every order a step uses is
// written in the case (made here with seeded numbers), so nothing random has to match. `--write` writes the file
// again after a change to queuefill.js; without it, the file must be what this makes now.
const fs = require("fs");
const CASES = path.join(__dirname, "..", "android", "app", "src", "test", "resources", "queuefill-cases.json.gz");
const zlib = require("zlib");
const fnv = (str) => { let h = 0x811c9dc5; for (let k = 0; k < str.length; k++) { h ^= str.charCodeAt(k); h = Math.imul(h, 0x01000193); } return h | 0; };
const affine = (n, [a, b]) => [...Array(n).keys()].map((k) => (a * k + b) % n);
const sum = (keys) => ({ n: keys.length, head: keys.slice(0, 3), tail: keys.slice(-3), hash: fnv(keys.join(",")) });
function makeCases() {
  return [...makeCases0(rng(2026), false), ...makeCases0(rng(2027), true)];
}
// hand: (2026-11-27) also songs added by hand - Play Next and Add to Queue, as player.js and Hub.kt put them in - and
// Shuffle with them there: two more queues of their own, so the first nine stay as they were
function makeCases0(rand, hand) {
  const out = [];
  const ri = (n) => Math.floor(rand() * n);
  // an order, written as [a, b]: k -> (a * k + b) % n, a and n with no common factor (QueueFillTest makes it the same way)
  const gcd = (x, y) => (y ? gcd(y, x % y) : x);
  const perm = (n) => { let a = 1 + ri(Math.max(1, n - 1)); while (gcd(a, n) !== 1) a = a % n + 1; return [a, ri(n)]; };
  const scen = hand ? [{ n: 900, max: 60, prev: 20, steps: 1000 }, { n: 30, max: 50, prev: 10, steps: 1000 }] : [
    { n: 3000, max: 500, prev: 50, steps: 1200 }, { n: 25, max: 500, prev: 50, steps: 800 }, { n: 7, max: 50, prev: 5, steps: 400 },
    { n: 2, max: 50, prev: 0, steps: 200 }, { n: 1, max: 50, prev: 10, steps: 100 }, { n: 600, max: 120, prev: 30, steps: 900 },
    { n: 40, max: 60, prev: 59, steps: 500 }, { n: 300, max: 5000, prev: 500, steps: 300 },
    { n: 12, max: 50, prev: 10, steps: 600, dup: 5 },          // (the same song more than once in the list: s0 to s4)
  ];
  let handN = 0;
  for (const sc of scen) {
    const keys = [...Array(sc.n).keys()].map((k) => `s${sc.dup ? k % sc.dup : k}`), base = keys.map((k) => ({ ratingKey: k }));
    const shuffledStart = rand() < 0.5;
    const order0 = shuffledStart ? perm(sc.n) : null, at0 = ri(sc.n);
    let max = sc.max, prev = sc.prev, repeat = ["off", "all", "one"][ri(3)];
    const pl = QF.start(base, order0 && affine(sc.n, order0), at0, max, prev);
    const c = { n: sc.n, dup: sc.dup || 0, start: { order: order0, at: at0, max, prev }, steps: [] };
    // (the queue as its length, its first and last 3 and an FNV-1a hash of all its keys joined by ","; the order as its hash)
    // (hand: which places in the queue hold a song marked as added by hand, as a hash)
    const snap = (r) => ({ queue: { ...sum(pl.queue.map((t) => t.ratingKey)), hand: fnv(pl.queue.map((t, k) => (t.byHand ? k : -1)).filter((k) => k >= 0).join(",")) }, i: pl.i, order: fnv(pl.fill.order.join(",")), orderN: pl.fill.order.length, k: pl.fill.k,
      passAt: fnv((pl.passAt || []).join(",")), passN: (pl.passAt || []).length, radioAt: pl.radioAt ?? null, nums: fnv(QF.nums(pl).join(",")), result: r || null });
    c.first = snap(null);
    let radioN = 0;
    for (let s = 0; s < sc.steps; s++) {
      const x = rand(), step = {};
      if (x < 0.06) { repeat = ["off", "all", "one"][ri(3)]; step.op = "fill"; }
      else if (x < 0.08) { max = [50, 60, 120, 500, 1000, 5000][ri(6)]; prev = [0, 5, 30, 50, 200, 500][ri(6)]; step.op = "fill"; }
      else if (x < 0.10 && pl.queue.length) {
        step.op = "reshuffle"; step.on = rand() < 0.5; step.order = step.on ? perm(sc.n) : null;
      } else if (x < 0.12) {
        step.op = "radio"; step.keys = [...Array(1 + ri(60))].map(() => `r${radioN++}`); step.max = max;
      } else if (hand && x < 0.20 && pl.queue.length) {
        // (added by hand: mostly songs not in the list, now and then one that is)
        step.op = "add"; step.next = rand() < 0.4;
        step.keys = [...Array(1 + ri(rand() < 0.2 ? 80 : 4))].map(() => (rand() < 0.15 ? `s${ri(sc.n)}` : `h${handN++}`));
        // (marked as added by hand, as player.js and Hub.kt do - all but a few: one put in without the mark, by
        // something older, is still told by not being in the list)
        step.mark = rand() < 0.85;
      } else if (pl.i + 1 < pl.queue.length) step.op = "next";
      else step.op = "fill";
      step.repeat = repeat; step.max = max; step.prev = prev;
      // the orders the next times round will take, if any start in this step (more than enough of them)
      step.orders = rand() < 0.5 ? [...Array(Math.min(12, Math.ceil(max / Math.max(1, sc.n)) + 2))].map(() => perm(sc.n)) : [];
      const queue = step.orders.map((o) => affine(sc.n, o));
      const o = { repeat, max, prev, order: () => (queue.length ? queue.shift() : null) };
      let r = null;
      if (step.op === "next") { pl.i++; r = QF.fill(pl, o); }
      else if (step.op === "fill") r = QF.fill(pl, o);
      else if (step.op === "reshuffle") { const ord = step.order && affine(sc.n, step.order); QF.reshuffle(pl, step.on, ord ? () => ord.slice() : null); r = QF.fill(pl, o); }
      else if (step.op === "radio") { step.added = QF.addRadio(pl, step.keys.map((k) => ({ ratingKey: k })), max); r = QF.fill(pl, o); }
      else if (step.op === "add") {
        // (where player.js and Hub.kt put them: Play Next after the song, Add to Queue at the end of the list as it is -
        // before the next time round, or Keep Playing's songs; the marks after it move on)
        const later = (pl.passAt || []).find((p) => p > pl.i), radio = pl.radioAt != null && pl.radioAt > pl.i ? pl.radioAt : null;
        const at = step.next ? pl.i + 1 : later ?? radio ?? pl.queue.length, n = step.keys.length;
        const add = step.keys.map((k) => ({ ratingKey: k }));
        pl.queue.splice(at, 0, ...(step.mark ? QF.byHand(add) : add));
        pl.passAt = (pl.passAt || []).map((p) => (p >= at ? p + n : p));
        if (pl.radioAt != null && pl.radioAt >= at) pl.radioAt += n;
        step.at = at;
        r = QF.fill(pl, o);
      }
      step.want = snap(r);
      c.steps.push(step);
    }
    out.push(c);
  }
  return out;
}
{
  const made = JSON.stringify(makeCases());
  if (process.argv.includes("--write")) { fs.mkdirSync(path.dirname(CASES), { recursive: true }); fs.writeFileSync(CASES, zlib.gzipSync(made, { level: 9 })); console.log("wrote " + CASES); }
  let kept = null; try { kept = zlib.gunzipSync(fs.readFileSync(CASES)).toString("utf8"); } catch {}
  ok(kept === made, "The Android app's cases (queuefill-cases.json.gz) are what queuefill.js gives now (else: node tests/check_queuefill.js --write)");
  const cs = JSON.parse(made);
  ok(cs.length === 11 && cs.reduce((n, c) => n + c.steps.length, 0) === 7000,
    "...7,000 steps over 11 queues (one with the same songs more than once in it, two with songs added by hand)");
  ok(cs.slice(9).reduce((n, c) => n + c.steps.filter((s) => s.op === "add").length, 0) > 100, "...over a hundred of them adding songs by hand");
  // and in all of them: never more than Queue Size (songs added by hand aside: they're never cut), never more than
  // Earlier Songs Kept before the song, and on Repeat all with a list, never run out
  let bad = 0;
  for (const c of cs) for (const s of c.steps) {
    const w = s.want, z = QF.sizes(s.max, s.prev);
    if ((!c.steps.some((x) => x.op === "add") && w.queue.n - w.i - 1 > z.max) || w.i > z.prev) bad++;
    if (s.repeat === "all" && w.queue.n - w.i - 1 < 1 && c.n > 0) bad++;
    if (s.repeat === "all" && s.op === "next" && !c.steps.some((x) => x.op === "add") && w.queue.n - w.i - 1 > Math.min(z.max, c.n)) bad++;
  }
  ok(!bad, "...and in every step: within Queue Size and Earlier Songs Kept, and on Repeat all never run out, nor more than the list once round");
}

console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
