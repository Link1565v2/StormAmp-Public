"use strict";
// The queue keeps itself filled (25 Nov 2026, the user: "repeating lists only store 500 songs and go
// down to 0 before refresh. Ideally it would dynamically refill itself on the fly"). The one rule for
// what Up Next holds; player.js (web, iPhone, the Windows app) and tv.js load this file, and the
// Android app's player has the same rule in Kotlin (QueueFill.kt). tests/check_queuefill.js runs the
// cases. Written for the TVs' older browsers (as tv.js is): no arrows, ?. or ??.
//
// Up Next is only a list: nothing here downloads anything (Tracks Ahead, its own setting, does that).
//
// A queue (pl) is { queue: [tracks], i: the one playing, base: [tracks] the list it was started from,
// in its own order (a playlist, an album...), fill: { order: [indexes into base], k: how many of them
// are in the queue already } (the pass being put in), passAt: [where in the queue each later pass
// starts], radioAt: where Keep Playing's songs start (or null), ords: the order each time round in the queue went in
// (null: as the list is; one more of them than passAt), for nums() below }.
//  - Up Next holds at most `max` songs still to come (Settings › Queue Size, 500 unless changed), filled
//    again after every song, so skipping doesn't run it down; and before the one playing, at most `prev`
//    (Earlier Songs Kept, 50) already played: older ones go from the front as it plays. (Since 2026-11-25
//    evening, the user on the phone: "The queue is still decreasing with each skip": max counted those too.)
//  - Repeat off (or this song): the list as it is (a 25-song playlist is 25 songs); a longer one is put
//    in as it plays, up to `max` at a time, and it ends at its last song. Then Keep Playing (player.js)
//    fills the rest with songs like it (`room` says how many).
//  - Repeat all: once the list's songs are all in, it goes round again as it plays: it never runs down.
//    Up Next holds the list once round at most (a 25-song list: 25 to come, not 500; one song: 1), since 14 Dec;
//    before that it was filled to `max` with the list again and again. Each time round with Shuffle on is a new shuffle
//    (the playlist's Shuffle Settings: `order`), never starting with the song that ended the last.
//  - Repeat turned off: the times round that haven't started yet go (and so do Keep Playing's songs
//    when it's turned on).
//  - Songs added by hand (Play Next, Add to Queue) play once; they aren't in the next time round.
//    Each is a copy of the song marked `byHand: true` (byHand() makes them; player.js puts them in), so one
//    that's also in the list is told from the list's own: until the review of 27 Nov it was only "not in the
//    list" that counted as added by hand, and Add to Queue of one of a long list's own songs was cut straight
//    back out. The mark is part of the song, so it's kept with the queue on the device and goes to the Android
//    app's player and back (QueueFill.kt reads the same mark). The list itself (base) never has marked songs.
var QueueFill = (function () {
  var MAX = { least: 50, most: 5000, normal: 500 };
  var PREV = { least: 0, most: 500, normal: 50 };
  var num = function (v, r) { v = Math.floor(Number(v)); return isFinite(v) ? Math.max(r.least, Math.min(r.most, v)) : r.normal; };
  function sizes(max, prev) {
    max = num(max, MAX); prev = num(prev, PREV);
    return { max: max, prev: prev };
  }
  // the same song (by its key: a copy of one, as the Android app's are, is the same song)
  var same = function (a, b) { return a === b || (!!a && !!b && a.ratingKey != null && String(a.ratingKey) === String(b.ratingKey)); };
  // added by hand (Play Next, Add to Queue): a copy of the song with the mark, never the list's own object
  var hand = function (t) { return !!t && t.byHand === true; };
  var copy = function (t, mark) {
    var o = {}, k;
    for (k in t) if (Object.prototype.hasOwnProperty.call(t, k) && k !== "byHand") o[k] = t[k];
    if (mark) o.byHand = true;
    return o;
  };
  function byHand(tracks) { var out = []; for (var k = 0; k < tracks.length; k++) out.push(copy(tracks[k], true)); return out; }
  // (for a list to go round: one of them in it is the song itself, not marked)
  var plain = function (t) { return hand(t) ? copy(t, false) : t; };
  var indexIn = function (base, t) { for (var j = 0; j < base.length; j++) if (same(base[j], t)) return j; return -1; };
  var straight = function (n) { var a = []; for (var k = 0; k < n; k++) a.push(k); return a; };
  // an order that's usable: indexes into base only
  function clean(order, n) {
    var out = [];
    for (var k = 0; k < (order ? order.length : 0); k++) { var x = order[k]; if (x === Math.floor(x) && x >= 0 && x < n) out.push(x); }
    return out;
  }

  // A new queue: base in `order` (null: as it is), the song at order[at] playing. Only `max` after it now.
  function start(base, order, at, max, prev) {
    var z = sizes(max, prev);
    base = base ? base.slice() : [];
    for (var j = 0; j < base.length; j++) base[j] = plain(base[j]);
    var ordered = !!order;
    order = order ? clean(order, base.length) : straight(base.length);
    at = Math.max(0, Math.min(order.length - 1, at | 0));
    var a = Math.max(0, at - z.prev), b = Math.min(order.length, at + 1 + z.max), q = [];
    for (var k = a; k < b; k++) q.push(base[order[k]]);
    return { queue: q, i: at - a, base: base, fill: { order: order, k: b }, passAt: [], radioAt: null, ords: [ordered ? order : null] };
  }

  // Keep pl filled. o: { repeat: "off" | "all" | "one", max, prev, order: function (base) { return
  // [indexes] } for the next time round (none: as it is) }. Changes pl; says { cut: how many went from
  // the front (anything that holds a place in the queue moves back that much), kept: how many of what
  // was left after that are still in it, in front of the ones put in (the Android app's player is told
  // that way), changed, room: how many more would fit, done: the list has no more to put in (with
  // Repeat off: Keep Playing's turn) }.
  function fill(pl, o) {
    var z = sizes(o.max, o.prev), q = pl.queue, changed = false, cut = 0, k, kept0;
    if (!pl.passAt) pl.passAt = [];
    if (pl.radioAt === undefined) pl.radioAt = null;
    pl.ords = ordsOf(pl);
    // (a short list on Repeat all: no more played ones kept than the rest of the list. 20 Dec 2026, the user: "it's still
    // showing multiple": one song on repeat had kept a copy of itself for every time it had played, up to 50)
    if (o.repeat === "all" && pl.base && pl.base.length && pl.base.length < z.max) z.prev = Math.min(z.prev, pl.base.length - 1);
    if (pl.i > z.prev) {
      cut = pl.i - z.prev;
      q.splice(0, cut); pl.i -= cut; changed = true;
      var kept = [];
      for (k = 0; k < pl.passAt.length; k++) if (pl.passAt[k] - cut > 0) kept.push(pl.passAt[k] - cut);
      pl.ords.splice(0, pl.passAt.length - kept.length);
      pl.passAt = kept;
      if (pl.radioAt != null) pl.radioAt = Math.max(0, pl.radioAt - cut);
    }
    kept0 = q.length;
    var base = pl.base || [], f = pl.fill;
    var cap = pl.i + 1 + ahead(pl, o.repeat, z.max);  // (the longest the queue is now: `max` still to come, or less)
    var cutTo = function (n) { if (n < q.length) { q.length = n; changed = true; } if (n < kept0) kept0 = n; };
    if (!f || !f.order) f = pl.fill = { order: [], k: 0 };
    if (q.length > cap) {                          // (Queue Size made smaller: the end goes, to be put in again later)
      var lastAt = pl.passAt.length ? pl.passAt[pl.passAt.length - 1] : 0;
      var gone = Math.max(0, Math.min(q.length, pl.radioAt != null ? pl.radioAt : q.length) - cap);
      // (cut through an earlier time round: the rest of that one goes in again first, then the next time round)
      var tail = [];
      if (gone && lastAt >= cap) {
        var end = q.length;
        for (k = 0; k < pl.passAt.length; k++) if (pl.passAt[k] >= cap && pl.passAt[k] < end) end = pl.passAt[k];
        if (pl.radioAt != null && pl.radioAt >= cap && pl.radioAt < end) end = pl.radioAt;
        for (k = cap; k < end; k++) { var at = indexIn(base, q[k]); if (at >= 0) tail.push(at); }
      }
      if (gone && lastAt < cap) {
        // (all from the time round being put in: the list's own songs give way from its end, to come again later.
        // Never a song added by hand - Add to Queue on a list longer than Queue Size put it past the end, and it
        // was cut straight back out, the list's last song then put in twice: audit 2026-11-27. They're kept even
        // past Queue Size, and the list carries on after them.)
        // (one added by hand: marked so, or - one from before the mark, or put in by something else - a song that
        // isn't in the list. An unmarked one that is in it, and is the list's song that would come there, is taken
        // as the list's: it comes again in its place)
        var stop = Math.max(pl.i, lastAt), end = pl.radioAt != null ? Math.min(pl.radioAt, q.length) : q.length, took = 0;
        for (k = end - 1; k > stop && took < gone; k--) {
          if (hand(q[k])) continue;                              // (added by hand: stays, one of the list's own too)
          if (f.k > 0 && same(q[k], base[f.order[f.k - 1]])) f.k--;
          else if (indexIn(base, q[k]) < 0) continue;            // (added by hand: stays)
          q.splice(k, 1); took++; changed = true;
          if (k < kept0) kept0 = k;
        }
        if (pl.radioAt != null) pl.radioAt -= took;
        cutTo(Math.max(cap, end - took));               // (Keep Playing's songs past it: put in again as there's room)
      } else {
        cutTo(cap);
        if (gone) f = pl.fill = { order: tail, k: 0 };
      }
      trimMarks(pl);
    }
    var later = -1;
    for (k = 0; k < pl.passAt.length; k++) if (pl.passAt[k] > pl.i) { later = k; break; }
    if (o.repeat === "all" && base.length) {
      if (pl.radioAt != null) {
        var r = Math.max(pl.radioAt, pl.i + 1);
        if (r < q.length) { cutTo(r); trimMarks(pl); }
        pl.radioAt = null;
      }
      var guard = 0;
      while (q.length < cap && guard++ < 10000) {
        if (f.k >= f.order.length) {
          var given = o.order ? o.order(base) : null, ord = clean(given || straight(base.length), base.length);
          if (!ord.length) { ord = straight(base.length); given = null; }
          // (not the song that ended the time before straight after it, if another can go first)
          var last = q[q.length - 1];
          if (ord.length > 1 && last && same(base[ord[0]], last)) {
            for (k = 1; k < ord.length; k++) if (!same(base[ord[k]], last)) { var x = ord[0]; ord[0] = ord[k]; ord[k] = x; break; }
          }
          f = pl.fill = { order: ord, k: 0 };
          pl.passAt.push(q.length); pl.ords.push(given ? ord : null);
        }
        var take = Math.min(f.order.length - f.k, cap - q.length);
        for (k = 0; k < take; k++) q.push(base[f.order[f.k + k]]);
        f.k += take; changed = true;
      }
    } else {
      if (o.repeat === "off" && later >= 0) {      // (the times round still to come go)
        cutTo(pl.passAt[later]); pl.passAt.length = later; pl.ords.length = later + 1;
        f = pl.fill = { order: [], k: 0 }; changed = true;
        if (pl.radioAt != null && pl.radioAt >= q.length) pl.radioAt = null;
      }
      if (pl.radioAt == null) {                     // (the rest of this time round, as it plays)
        var t = Math.min(f.order.length - f.k, cap - q.length);
        for (k = 0; k < t; k++) q.push(base[f.order[f.k + k]]);
        if (t > 0) { f.k += t; changed = true; }
      }
    }
    return { cut: cut, kept: Math.min(kept0, q.length), changed: changed, room: Math.max(0, cap - q.length), done: f.k >= f.order.length };
  }
  // How many songs Up Next holds still to come: Queue Size; on Repeat all, never more than the list once round
  // (14 Dec 2026, the user: "If the playlist ... is less than 500 tracks, just populate the list with the number
  // of songs. If the queue is one song repeating, just show the 1 song once, not 500 times"). A 25-song list shows
  // 25 to come (the song playing comes again as the 25th), a 1-song list 1; the next time round goes in as it plays,
  // so it still never runs out. Songs added by hand still to come are as well as those (they never give way).
  function ahead(pl, repeat, max) {
    var n = pl.base ? pl.base.length : 0;
    if (repeat !== "all" || !n || n >= max) return max;
    for (var k = pl.i + 1; k < pl.queue.length; k++) if (hand(pl.queue[k])) n++;
    return Math.min(max, n);
  }
  function trimMarks(pl) {
    var n = pl.queue.length, kept = [];
    for (var k = 0; k < pl.passAt.length; k++) if (pl.passAt[k] < n) kept.push(pl.passAt[k]);
    pl.passAt = kept;
    if (pl.ords) pl.ords.length = Math.min(pl.ords.length, kept.length + 1);
    if (pl.radioAt != null && pl.radioAt >= n) pl.radioAt = null;
  }

  // Keep Playing's songs, put at the end (where they start is kept, so Repeat all can take them away)
  function addRadio(pl, tracks, max) {
    var room = roomFor(pl, max);
    if (room <= 0 || !tracks || !tracks.length) return 0;
    if (pl.radioAt == null) pl.radioAt = pl.queue.length;
    var add = tracks.slice(0, room);
    for (var k = 0; k < add.length; k++) pl.queue.push(add[k]);
    return add.length;
  }

  // Shuffle turned on or off with a list to go by: what's played stays, the song playing carries on,
  // then any songs added by hand that aren't in the list, and after them the rest of the list, shuffled
  // (`order(base, at)`: the song at base[at] first) or in its own order from that song. Then fill() puts in
  // the rest. False: no list (the old way, then).
  function reshuffle(pl, on, order) {
    var base = pl.base;
    if (!base || !base.length || !pl.queue.length) return false;
    var cur = pl.queue[pl.i], at = -1, k;
    // the song playing in the list: the copy the queue's place in this time round says, else any
    var f = pl.fill && pl.fill.order ? pl.fill : null;
    if (f) for (k = Math.min(f.k, f.order.length) - 1; k >= 0; k--) if (same(base[f.order[k]], cur)) { at = f.order[k]; break; }
    if (at < 0) for (k = 0; k < base.length; k++) if (same(base[k], cur)) { at = k; break; }
    var ord;
    if (on) {
      ord = clean(order ? order(base, at) : null, base.length);
      if (!ord.length) ord = straight(base.length);
      if (at >= 0 && ord[0] !== at) { var w = ord.indexOf(at); if (w > 0) { ord.splice(w, 1); ord.unshift(at); } }
    } else ord = straight(base.length);
    // (songs added by hand that aren't in the list, still to come: kept, next after the song playing. Shuffle
    // threw them away with the rest of Up Next: audit 2026-11-27. Keep Playing's songs go, as before; one added
    // by hand that is in the list is kept too when it's marked so (byHand), and the list's own comes in its place
    // in the new order as well; an unmarked one only comes in its place.)
    var mine = [], upto = pl.radioAt != null ? Math.min(pl.radioAt, pl.queue.length) : pl.queue.length;
    for (k = pl.i + 1; k < upto; k++) if (hand(pl.queue[k]) || indexIn(base, pl.queue[k]) < 0) mine.push(pl.queue[k]);
    pl.queue.length = pl.i + 1;
    for (k = 0; k < mine.length; k++) pl.queue.push(mine[k]);
    var keep = [];
    for (k = 0; k < (pl.passAt || []).length; k++) if (pl.passAt[k] <= pl.i) keep.push(pl.passAt[k]);
    pl.ords = ordsOf(pl).slice(0, keep.length); pl.ords.push(on ? ord : null);
    pl.passAt = keep; pl.radioAt = null;
    // (a song added by hand, not in the list: the list from its start after it)
    pl.fill = { order: ord, k: at < 0 ? 0 : on ? 1 : at + 1 };
    return true;
  }

  // The orders of the times round in the queue, one for each (a queue kept before they were, 20 Dec 2026: the last is the
  // one being put in, the others taken to be as the list is)
  function ordsOf(pl) {
    var n = (pl.passAt || []).length + 1, f = pl.fill;
    if (pl.ords && pl.ords.length === n) return pl.ords;
    var out = [];
    for (var k = 0; k < n; k++) out.push(null);
    if (f && f.order && pl.base && f.order.length >= pl.base.length) out[n - 1] = f.order;
    return out;
  }
  // Each song's number on screen: its place in the list the queue was started from (as shuffled, with Shuffle on: in
  // that time round's order), so it's the same whatever Repeat is and however much of the queue is drawn (20 Dec 2026,
  // the user: "why does the numbering in the list change between repeat versions?"). 0: none (added by hand, or Keep
  // Playing's). Null: no list to go by. A song more than once in the list: the place after the one before it.
  function nums(pl) {
    var base = pl.base, q = pl.queue || [];
    if (!base || !base.length) return null;
    var key = function (t) { return t && t.ratingKey != null && t.ratingKey !== "" ? "k" + t.ratingKey : ""; };
    var ords = ordsOf(pl), marks = pl.passAt || [], out = [], kept = null, j, k, r;
    var listEnd = pl.radioAt != null ? pl.radioAt : q.length;
    for (j = 0; j < ords.length; j++) {
      var at = ords[j] === null && kept ? kept : {}, ord = ords[j], n = ord ? ord.length : base.length;
      if (at !== kept) {
        for (k = 0; k < n; k++) { var x = key(base[ord ? ord[k] : k]); if (x) (at[x] = at[x] || []).push(k + 1); }
        if (!ord) kept = at;
      }
      var a = j ? marks[j - 1] : 0, b = j < marks.length ? marks[j] : q.length, rows = [], first = -1;
      for (k = a; k < b; k++) {
        out[k] = 0;
        var w = k < listEnd && !hand(q[k]) ? at[key(q[k])] : null;
        if (w) { if (first < 0 && w.length === 1) first = rows.length; rows.push([k, w]); }
      }
      if (first < 0) first = 0;
      for (r = first; r < rows.length; r++) {
        var up = rows[r][1], last = r > first ? out[rows[r - 1][0]] : 0, got = up[0];
        for (k = 0; k < up.length; k++) if (up[k] > last) { got = up[k]; break; }
        out[rows[r][0]] = got;
      }
      for (r = first - 1; r >= 0; r--) {
        var down = rows[r][1], next = out[rows[r + 1][0]], had = down[down.length - 1];
        for (k = down.length - 1; k >= 0; k--) if (down[k] < next) { had = down[k]; break; }
        out[rows[r][0]] = had;
      }
    }
    return out;
  }

  // Which places in a queue a list on screen draws (null: all of them). A list shorter than Queue Size on Repeat all
  // has some of its songs in the queue twice (played, and coming round again), and the player needs them there for
  // Previous and for what's next: each is drawn once (20 Dec 2026). The song playing first, then the
  // one before it (the user, the same evening: "it hides the previous song"; its copy to come is left out till the queue
  // moves on, unless it's the very next), then what's coming in its order (so the next song is always the one shown
  // next), then those played that aren't coming yet. A song
  // added by hand still to come is always drawn. A list longer than Queue Size (`max` or more to come) is drawn as
  // it is: a song twice in it is one Shuffle Settings plays More Often. With Repeat off, only a queue that's nothing
  // but one song is drawn once. On Repeat One the queue is drawn the same as on Repeat all (the other songs greyed: player.js).
  function once(queue, i, repeat, max) {
    var n = queue ? queue.length : 0, seen = {}, count = 0, keys = [], k, show = [];
    if (n < 2 || !(i >= 0 && i < n)) return null;
    for (k = 0; k < n; k++) {
      var t = queue[k];
      keys.push(t && t.ratingKey != null && t.ratingKey !== "" ? "k" + t.ratingKey : null);
      if (keys[k] === null) count++;
      else if (!seen[keys[k]]) { seen[keys[k]] = 1; count++; }
    }
    if (count === n) return null;
    if (count > 1 && ((repeat !== "all" && repeat !== "one") || (n - i - 1 >= sizes(max, 0).max && count * 2 > n))) return null;
    seen = {};
    var fresh = function (k) { if (keys[k] === null) return true; if (seen[keys[k]]) return false; seen[keys[k]] = 1; return true; };
    fresh(i); show.push(i);
    if (i > 0 && !(i + 1 < n && keys[i + 1] !== null && keys[i + 1] === keys[i - 1]) && fresh(i - 1)) show.push(i - 1);
    for (k = i + 1; k < n; k++) if (hand(queue[k]) || fresh(k)) show.push(k);
    for (k = i - 1; k >= 0; k--) if (show.indexOf(k) < 0 && fresh(k)) show.push(k);
    show.sort(function (a, b) { return a - b; });
    return show.length === n ? null : show;
  }

  // How many songs are still to come (for tests and the screens)
  var left = function (pl) { return Math.max(0, pl.queue.length - pl.i - 1); };
  // How many more would fit in Up Next (Keep Playing asks this)
  var roomFor = function (pl, max) { return Math.max(0, sizes(max, 0).max - left(pl)); };
  return { MAX: MAX, PREV: PREV, sizes: sizes, start: start, fill: fill, addRadio: addRadio, reshuffle: reshuffle, once: once, nums: nums, left: left, room: roomFor, byHand: byHand, plain: plain };
})();
if (typeof module !== "undefined" && module.exports) module.exports = QueueFill;
