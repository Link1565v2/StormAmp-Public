// check_shuffle.py's JavaScript side: reads {cases: [{tracks, s, seed, start}], old: player.js's shuffle as it
// was before Shuffle Settings} on stdin, and prints {orders: [...], old: [...]}: each case's order through
// static/shuffle.js (seeded), and, for the cases with no settings, through the old code with the same numbers.
"use strict";
const path = require("path");
const ShuffleRule = require(path.join(__dirname, "..", "static", "shuffle.js"));

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => { input += d; });
process.stdin.on("end", () => {
  const job = JSON.parse(input);
  // the old player.js: a random track first (Math.floor(Math.random() * n), as every Shuffle button had it),
  // then shuffleAround. Its own source, with Math.random swapped for the seeded numbers.
  const oldOrder = (tracks, seed) => {
    const rand = ShuffleRule.seeded(seed);
    const fakeMath = Object.create(Math); fakeMath.random = rand;
    const made = new Function("Math", job.old + "\nreturn { shuffled, shuffleAround };")(fakeMath);
    const idx = tracks.map((_, k) => k);
    return made.shuffleAround(idx, Math.floor(rand() * tracks.length));
  };
  const out = { orders: [], old: [] };
  for (const c of job.cases) {
    out.orders.push(ShuffleRule.order(c.tracks, c.s, ShuffleRule.seeded(c.seed), c.start, c.now));
    out.old.push(ShuffleRule.empty(c.s) && c.start < 0 && c.tracks.length ? oldOrder(c.tracks, c.seed) : null);
  }
  // ★ with the favourite already playing: the queue's songs bumped (ShuffleRule.bump)
  if (job.bumps) out.bumps = job.bumps.map((b) => ShuffleRule.bump(b.queue, b.at, b.s));
  // many shuffles of one playlist, for the statistics (the same as Python's, checked there)
  if (job.many) {
    out.many = [];
    for (let seed = 1; seed <= job.many.n; seed++) out.many.push(ShuffleRule.order(job.many.tracks, job.many.s, ShuffleRule.seeded(seed), -1));
  }
  process.stdout.write(JSON.stringify(out));
});
