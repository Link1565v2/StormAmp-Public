"use strict";
// A playlist's Shuffle Settings (20 Nov 2026): the one rule for the order a playlist plays in when
// it's started shuffled. The web screens (player.js / app.js) and the TV (tv.js) load this file; the
// same rule is written again in Kotlin (android .../ShuffleRule.kt: Android Auto and the watch) and
// Python (shuffle_rule.py: the server, when Home Assistant or another device starts a playlist), and
// tests/check_shuffle.py runs the same cases through all of them and wants the same answers.
// Written for the TVs' older browsers (as tv.js is): no arrows, ?. or ??.
//
// A playlist's settings (each person's own: prefs "shuffle", by playlist id; null or {} for none):
//   song:    a song's ratingKey: it plays first (the Favourite Song: first dibs)
//   artist:  an artist's name: with no Favourite Song in the list, one of theirs plays first
//   artistAll: true: all of the Favourite Artist's songs before anyone else's (after the Favourite Song)
//   songs:   {ratingKey: level}, artists: {name: level}  (a song's own level wins over its artist's)
//   recent:  "library" (newest in the library first: Plex's addedAt) | "playlist" (the songs last
//            added to the playlist, at its end, first) | null
//   recentWithin: which songs count as new: "d7" "d30" "d90" "d365" (added in the last so many days:
//            "library" only) or "n10" "n25" "n50" "n100" (the newest so many); none: all of them, as before
//   recentFirst: true: the newest song (that isn't Never in Shuffle) plays first (after the Favourite Song)
// Levels: "more" (twice in a pass), "much" (four times), "less" (once, nearer the end), "never"
// (left out of shuffled play; Play in order still plays it).
//
// The order (as indexes into the tracks given; a song More Often comes up more than once):
//  - No settings: exactly as before them: a random song first (or the one asked for), then the
//    rest in a Fisher-Yates shuffle.
//  - Otherwise: first the song asked for (start), else the Favourite Song, else the newest (Start
//    With the Newest), else a random one of the Favourite Artist's. Then every copy of every song (More Often: 2, Much More: 4, the rest 1,
//    Never: 0) gets a place, a number from 0 to 1, and they're played in order of it. A song's
//    copies are spread over the pass, one in each half (or quarter): copy j of c is at (j + u) / c.
//    Less Often's is at the square root of u (so later, on the whole). Recently Added First makes
//    the newest song's place a quarter of what it'd be, the oldest's as it is, and those between
//    in step; with recentWithin, only the new ones (newest a quarter, up to nearly as it is), the rest
//    as they are, and with none new, none. With artistAll, the Favourite Artist's songs all come before the rest: theirs are placed
//    as above among themselves, then everyone else's (1 is added to the others' places). Then the same
//    song is never twice in a row, if anything else can go between.
// u is rand() (0 <= u < 1), taken in that order and no other: one for the Favourite Artist's pick
// (when that's used), then one per copy, song by song, so the same rand() gives the same order
// everywhere.
var ShuffleRule = (function () {
  var COUNT = { more: 2, much: 4, less: 1, never: 0 };
  var WITHIN = { d7: { days: 7 }, d30: { days: 30 }, d90: { days: 90 }, d365: { days: 365 },
    n10: { count: 10 }, n25: { count: 25 }, n50: { count: 50 }, n100: { count: 100 } };
  // (what's trimmed off a name's ends: the same set in shuffle_rule.py and ShuffleRule.kt, written out, as each
  // language's own trim differed - a tag starting with a byte-order mark: audit 2026-12-11, 34)
  var TRIM = /^[\t\n\v\f\r \x1c-\x1f\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\t\n\v\f\r \x1c-\x1f\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$/g;
  var norm = function (s) { return String(s == null ? "" : s).replace(TRIM, "").toLowerCase(); };
  var keyOf = function (t) { return t && t.ratingKey != null ? String(t.ratingKey) : ""; };
  var has = function (o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); };
  var size = function (o) { var n = 0; for (var k in o) if (has(o, k)) n++; return n; };

  // no settings that change anything (then a playlist shuffles exactly as it did before them)
  function empty(s) {
    return !s || (!s.song && !s.artist && !s.recent && !size(s.songs) && !size(s.artists));
  }
  // a track's level: its own, else its artist's, else ""
  function level(t, s) {
    var k = keyOf(t);
    if (s.songs && has(s.songs, k) && has(COUNT, s.songs[k])) return s.songs[k];
    var a = {}, n;
    for (n in s.artists || {}) if (has(s.artists, n) && has(COUNT, s.artists[n])) a[norm(n)] = s.artists[n];
    n = norm(t && t.artist);
    return has(a, n) ? a[n] : "";
  }
  // the Fisher-Yates shuffle player.js has always used (from the end, j = floor(u * (i + 1)))
  function fisherYates(a, rand) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
  }

  // `now`: seconds since 1970 (for "added in the last so many days"; the tests give one)
  function order(tracks, s, rand, start, now) {
    var n = tracks.length, i, j, k;
    rand = rand || Math.random;
    now = now == null ? Date.now() / 1000 : now;
    start = start == null ? -1 : start;
    if (!n) return [];
    if (empty(s)) {                                  // (as before: player.js shuffleAround)
      var at = start >= 0 && start < n ? start : Math.floor(rand() * n), rest = [];
      for (i = 0; i < n; i++) if (i !== at) rest.push(i);
      return [at].concat(fisherYates(rest, rand));
    }
    var lv = [], c = [], all = 0;
    for (i = 0; i < n; i++) { lv.push(level(tracks[i], s)); c.push(lv[i] ? COUNT[lv[i]] : 1); all += c[i]; }
    if (!all) for (i = 0; i < n; i++) { lv[i] = ""; c[i] = 1; }   // (every song Never: the levels don't count)
    // Recently Added First: the new ones, newest first (fresh), each one's place scaled by 0.25 (the newest)
    // up to 1 (the oldest). All of them new (no recentWithin, or all within it): k / (n - 1), as before it.
    var f = [], fresh = [];
    for (i = 0; i < n; i++) f.push(1);
    if (s.recent === "library" || s.recent === "playlist") {
      var by = [], w = has(WITHIN, s.recentWithin) ? WITHIN[s.recentWithin] : null;
      var added = function (x) { return Number(tracks[x].addedAt) || 0; };
      for (i = 0; i < n; i++) by.push(i);
      by.sort(function (a, b) {                     // (newest first; the same date: later in the playlist first)
        if (s.recent === "library" && added(a) !== added(b)) return added(b) - added(a);
        return b - a;
      });
      fresh = by;
      if (w && w.days && s.recent === "library") {
        fresh = [];
        for (k = 0; k < n; k++) if (added(by[k]) >= now - w.days * 86400) fresh.push(by[k]);
      } else if (w && w.count) fresh = by.slice(0, w.count);
      if (fresh.length === n) { if (n > 1) for (k = 0; k < n; k++) f[by[k]] = 0.25 + 0.75 * (k / (n - 1)); }
      else for (k = 0; k < fresh.length; k++) f[fresh[k]] = 0.25 + 0.75 * (k / fresh.length);
    }
    // first: the song asked for, else the Favourite Song, else the newest, else one of the Favourite Artist's
    var first = start >= 0 && start < n ? start : -1;
    if (first < 0 && s.song) for (i = 0; i < n; i++) if (keyOf(tracks[i]) === String(s.song)) { first = i; break; }
    if (first < 0 && s.recentFirst === true) for (k = 0; k < fresh.length; k++) if (c[fresh[k]] > 0) { first = fresh[k]; break; }
    if (first < 0 && s.artist) {
      var mine = [], theirs = [], fa = norm(s.artist);
      for (i = 0; i < n; i++) if (norm(tracks[i].artist) === fa) { theirs.push(i); if (c[i] > 0) mine.push(i); }
      if (!mine.length) mine = theirs;
      if (mine.length) first = mine[Math.floor(rand() * mine.length)];
    }
    // All Their Songs First: everyone else's after the Favourite Artist's
    var after = [];
    for (i = 0; i < n; i++) after.push(s.artist && s.artistAll === true && norm(tracks[i].artist) !== norm(s.artist) ? 1 : 0);
    var items = [], seq = 0;
    for (i = 0; i < n; i++) {
      for (j = 0; j < c[i]; j++) {
        if (i === first && j === 0) continue;       // (it's first already: its other copies still have places)
        var u = rand();
        var place = lv[i] === "less" ? Math.sqrt(u) : (j + u) / c[i];
        items.push({ i: i, key: place * f[i] + after[i], seq: seq++ });
      }
    }
    items.sort(function (a, b) { return a.key - b.key || a.seq - b.seq; });
    var out = first >= 0 ? [first] : [];
    for (k = 0; k < items.length; k++) out.push(items[k].i);
    // never the same song twice in a row: the second swapped with the next one that's different, or with
    // none (the pass ends with it), moved back to the first place between two others
    for (k = 1; k < out.length; k++) {
      if (out[k] !== out[k - 1]) continue;
      var x = out[k];
      for (j = k + 1; j < out.length; j++) if (out[j] !== x) break;
      if (j < out.length) { out[k] = out[j]; out[j] = x; continue; }
      out.splice(k, 1);
      for (j = 1; j <= out.length; j++) if (out[j - 1] !== x && (j === out.length || out[j] !== x)) break;
      out.splice(j <= out.length ? j : k, 0, x);
    }
    return out;
  }

  // ★ Play Favourite pressed with the favourite already playing (22 Nov 2026, the user): its Favourite
  // Song is bumped to now playing, the rest pushed down (the song that was playing next); then one of
  // the Favourite Artist's straight after it (or to now playing, with no Favourite Song). `queue`: the
  // tracks as queued now, `at`: the one playing. What's moved is the first coming up (after `at`, then
  // from the start, which repeat comes round to); an artist's Never in Shuffle songs only if they've
  // nothing else. One already in its place stays. null: no change (no Favourite Song or Artist, or
  // they're in place already: then ★ is just as it was before this). Else {order: indexes into queue,
  // at: where the one playing now is in it, moves: [[from, to], ...]: taken out at from, put in at to,
  // in turn (as Android's moveMediaItem)}.
  function bump(queue, at, s) {
    var n = queue.length, out = [], moves = [], cur = at, i;
    if (!s || !n || !(at >= 0 && at < n) || (!s.song && !s.artist)) return null;
    for (i = 0; i < n; i++) out.push(i);
    var find = function (from, skip, ok) {          // the first from `from` on, round to the start, that's ok
      for (var k = 0; k < n; k++) { var p = (from + k) % n; if (p !== skip && ok(queue[out[p]])) return p; }
      return -1;
    };
    var move = function (p, to) {                   // (to: in the list as it'll be)
      var v = out.splice(p, 1)[0]; out.splice(to, 0, v); moves.push([p, to]);
    };
    var isSong = function (t) { return keyOf(t) === String(s.song); };
    if (s.song && !isSong(queue[out[cur]])) {
      var p = find(cur + 1, cur, isSong);
      if (p >= 0) { var to = p < cur ? cur - 1 : cur; move(p, to); cur = to; }
    }
    if (s.artist) {
      var fa = norm(s.artist), here = !!s.song && isSong(queue[out[cur]]), slot = here ? cur + 1 : cur;
      var theirs = function (t) { return norm(t && t.artist) === fa; };
      if (!(slot < n && theirs(queue[out[slot]]))) {
        var skip = here ? cur : -1;
        var q = find(slot % n, skip, function (t) { return theirs(t) && level(t, s) !== "never"; });
        if (q < 0) q = find(slot % n, skip, theirs);
        if (q >= 0) {
          var dest = q < slot ? slot - 1 : slot;
          if (!here) cur = dest; else if (q < cur) cur--;
          move(q, dest);
        }
      }
    }
    return moves.length ? { order: out, at: cur, moves: moves } : null;
  }

  // a seeded rand() for the tests (mulberry32): the same numbers in JavaScript, Kotlin and Python
  function seeded(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  return { order: order, bump: bump, empty: empty, level: level, norm: norm, seeded: seeded, LEVELS: ["more", "much", "less", "never"],
    WITHIN: ["d7", "d30", "d90", "d365", "n10", "n25", "n50", "n100"] };
})();
if (typeof module !== "undefined" && module.exports) module.exports = ShuffleRule;
