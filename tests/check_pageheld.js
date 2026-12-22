// What the page is holding (2026-11-19): the counts that go into the server's log every two minutes,
// so the next time Safari kills the iPhone's web app the line before it says where the page stood.
//
// The real `pageHeld` and the counting wrapper are cut out of static/player.js and run here with a
// fake URL, a fake queue and a fake clock. Run by tests/check_pageheld.py.
"use strict";
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "static", "player.js"), "utf8");
const A = "let blobsMade = 0";
const B = "if (diagOn) {";
const held = src.slice(src.indexOf(A), src.indexOf(B, src.indexOf(A)));
if (!held.includes("function pageHeld()")) throw new Error("pageHeld isn't in player.js any more");

// the two lines that do the counting, cut out of the diagOn block
const WRAP = "URL.createObjectURL = (o)";
const wStart = src.lastIndexOf("const mk = URL.createObjectURL", src.indexOf(WRAP));
const wrap = src.slice(wStart, src.indexOf("\n", src.indexOf("URL.revokeObjectURL = (u)")));
for (const want of ["blobsMade++", "blobsGone++", "mbMade +="])
  if (!wrap.includes(want)) throw new Error(`${want} isn't in the counting cut out of player.js`);

// the song counter, as the diag listener does it
const COUNT = 'if (ev === "playing" && dk === D && dk.t && dk.t !== songLast) { songLast = dk.t; songsPlayed++; }';
if (!src.includes(COUNT)) throw new Error("the song counting isn't in player.js any more");

let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log(`  FAIL ${what}`); } else console.log(`  ok   ${what}`); };

// ---- the world it runs in
let now = 1000000;
const urls = [];
const fakeURL = { createObjectURL: (o) => { urls.push(o); return "blob:fake/" + urls.length; }, revokeObjectURL: () => {} };
const S = { pl: { queue: [] } };
const env = {
  S, URL: fakeURL,
  document: { querySelectorAll: () => ({ length: 1240 }) },
  Date: { now: () => now },
  D: { t: null },
};
const names = Object.keys(env);
const made = new Function(...names,
  `${held}\n${wrap}\n` +
  `const playing = (dk) => { const ev = "playing"; ${COUNT} };\n` +
  "return { pageHeld, playing, URL, counts: () => ({ blobsMade, blobsGone, mbMade, songsPlayed }) };")
  (...names.map((n) => env[n]));

console.log("a fresh page");
{
  ok(made.pageHeld() === "page holds: 0 songs played, 0 MB made into copies, 0 copy URLs open (0 made, 0 let go), queue 0, 1240 elements, up 0 min",
    "reads right with nothing played yet");
}

console.log("a copy read into memory and played");
{
  const u = made.URL.createObjectURL({ size: 26 * 1048576 });
  ok(u === "blob:fake/1", "the copy's URL still comes back from the real URL.createObjectURL");
  ok(made.counts().blobsMade === 1 && made.counts().mbMade > 25.9, "it is counted, with its size");
  ok(made.pageHeld().includes("26 MB made into copies, 1 copy URLs open (1 made, 0 let go)"), "the line says one is open");
  made.URL.revokeObjectURL(u);
  ok(made.pageHeld().includes("0 copy URLs open (1 made, 1 let go)"), "letting it go closes it");
}

console.log("the 19 November kill, replayed as counts");
{
  // 64 songs, each read whole into memory once and let go when the next took its place, 1851 MB in all
  const per = 1851 / 64, mb0 = made.counts().mbMade;
  for (let k = 0; k < 64; k++) {
    const t = { title: "song " + k };
    env.D.t = t; made.playing(env.D);
    const u = made.URL.createObjectURL({ size: per * 1048576 });
    if (k > 1) made.URL.revokeObjectURL(u);        // (two in hand at a time: the deck and the other deck)
  }
  S.pl.queue.length = 180;
  now += 3 * 3600000 + 56 * 60000;
  const line = made.pageHeld();
  console.log(`  ${line}`);
  ok(made.counts().songsPlayed === 64, "64 songs played, as the log of that page shows");
  ok(Math.abs(made.counts().mbMade - mb0 - 1851) < 1, "the 64 songs added 1851 MB, as the log of that page shows");
  ok(line.includes("up 236 min"), "up 3 h 56 m, as the log of that page shows");
  ok(line.includes("queue 180"), "the queue's length is in it");
  // the same song over and over (the 9:09 page: 6 GB read, 10 songs, and it lived) counts as few songs
  const before = made.counts().songsPlayed;
  for (let k = 0; k < 50; k++) made.playing(env.D);
  ok(made.counts().songsPlayed === before, "the same song starting again isn't a new song");
}

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall good");
