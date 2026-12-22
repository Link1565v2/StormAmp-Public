"use strict";
// How finely the visualisers are drawn, and how often, on this device (2026-12-19, the owner's: better looking on the
// weaker ones "while also keeping a steady and pleasant framerate", and sharper on PCs and good phones). One controller
// for the app and the website (viz.js) and the TVs (tvviz.js: it had its own ladder of sizes from 13 Dec; the PC and
// the phones had fixed ones, Flow and Waves at most 1080 pixels across however good the screen).
// - A ladder for each kind of drawing: [pixels across, detail]. Detail 0 is the lighter way of drawing it (fewer drops,
//   a coarser motion, the scene behind drawn smaller), 1 the whole thing. The size is in the screen's own pixels, so no
//   level is finer than the screen, nor than the device's memory is good for (most).
// - It starts from a guess for the device, goes up a level only after a few seconds on time with room to spare, and comes
//   down after two bad spells (one, if it's very bad). Where each visualiser settles is kept on the device (store), so
//   next time it opens there. A level it came down from isn't tried again for CAP_DAYS days, or, where it had run well
//   for a couple of minutes first (a phone warming up), for ten minutes.
// - Coming down a level that makes nothing quicker is taken back: the time's going on something else (the TV box's
//   Vaporwave came down from 960 to 720 pixels on 17 Dec and stayed at 20 a second all the same). The detail, then the
//   pace, gives instead.
// - Frames come evenly: every one of the screen's, every other one, and so on, never a mix. A phone's 120 a second screen
//   is drawn at 60 (heat, battery); a PC's at all it has, halved before the picture's made any smaller. On a TV the
//   picture comes first: an even 30 sooner than a smaller one.
// - The person's choice (mode, kept on this device: a screen's own matter): auto, saver (Battery Saver), balanced, sharp
//   (Sharpest). Auto is Battery Saver while the battery's at 20% or less and not charging.
// Written for the TVs' older browsers (Samsung 2019 = Chrome 63), as tvviz.js.
var VizQual = (function () {
  var LEVELS = {
    d2: [[720, 0], [840, 0], [960, 0], [960, 1], [1280, 1], [1600, 1], [1920, 1], [2560, 1], [3200, 1], [3840, 1]],
    trails: [[600, 0], [700, 0], [800, 0], [960, 0], [960, 1], [1080, 1], [1280, 1], [1600, 1], [1920, 1], [2560, 1], [3200, 1], [3840, 1]],
    points: [[640, 1], [800, 1], [960, 1], [1280, 1], [1600, 1], [1920, 1]],   // (Starfield on a TV, vizstars.js: next to nothing to fill, so it starts near the top)
    gl: [[480, 0], [560, 0], [640, 0], [800, 0], [960, 0], [1080, 0], [1280, 0], [1280, 1], [1600, 1], [1920, 1], [2560, 1], [3200, 1], [3840, 1]]
  };
  var MODES = [["auto", "Auto"], ["saver", "Battery Saver"], ["balanced", "Balanced"], ["sharp", "Sharpest"]];
  var KEY = "ppe.vizQuality", CAP_DAYS = 3, WARM_MS = 600000, WINDOW = 2000, SETTLE = 1500, P30 = 1000 / 30;
  var get = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
  var put = function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* */ } };
  var known = function (m) { for (var i = 0; i < MODES.length; i++) if (MODES[i][0] === m) return true; return false; };
  var mode = get(KEY), subs = [], low = false;
  if (!known(mode)) mode = "auto";
  function set(m) {
    if (!known(m) || m === mode) return;
    mode = m; put(KEY, m === "auto" ? null : m);
    for (var i = 0; i < subs.length; i++) try { subs[i](); } catch (e) { /* */ }
  }
  // (the battery, where the browser says: Android's and the PC's do, Safari doesn't; an iPhone in Low Power Mode only
  // gives 30 frames a second, which the pace follows by itself)
  try {
    if (typeof navigator !== "undefined" && navigator.getBattery) navigator.getBattery().then(function (b) {
      var look = function () { var was = low; low = !b.charging && b.level <= 0.2; if (was !== low && mode === "auto") for (var i = 0; i < subs.length; i++) try { subs[i](); } catch (e) { /* */ } };
      look(); b.addEventListener("levelchange", look); b.addEventListener("chargingchange", look);
    }, function () { /* */ });
  } catch (e) { /* */ }

  // what this device is, as near as a page can tell. kind: "tv", "phone" or "pc"
  function device(tv) {
    var n = typeof navigator !== "undefined" ? navigator : {}, ua = n.userAgent || "", ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && n.maxTouchPoints > 1);
    var mem = n.deviceMemory || 0, cores = n.hardwareConcurrency || 4, tizen = /Tizen/.test(ua);
    var phone = !tv && (ios || /Android/.test(ua) || (n.maxTouchPoints > 0 && typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches));
    var good = ios || (cores >= 6 && (!mem || mem >= 6)), weak = !!tv || (!ios && (cores < 4 || (mem > 0 && mem <= 3)));
    return { kind: tv ? "tv" : phone ? "phone" : "pc", tizen: tizen, ios: ios, mem: mem, cores: cores, good: !weak && good, weak: weak };
  }
  // the most pixels across worth holding in this device's memory (an iPhone's Safari reloads a page that takes too much:
  // 3 Dec; its own 2D pictures were already up to 1920 across before this)
  function mostFor(dev, kind) {
    if (dev.kind === "tv") return kind === "d2" ? 3840 : 1920;
    if (dev.ios) return 1920;
    if (dev.weak) return 1280;
    if (dev.kind === "phone") return !dev.mem || dev.mem >= 6 ? (kind === "gl" ? 2560 : 3200) : 1920;
    return !dev.mem || dev.mem >= 8 ? 3840 : 2560;
  }

  // o: { tv, store (where the levels are kept), log (told of each change: {dir, px, ...}), dev (tests') }
  function make(o) {
    var dev = o.dev || device(!!o.tv), tv = dev.kind === "tv";
    var id = null, kind = "d2", lv = 0, cap = 99, top = 0, floor = 0, scr = 1920, full = false;
    // gaps: the screen's own frames (vs: ms apart, the quickest it has settled to); pace: ms a frame it's drawn at
    var last = 0, raws = [], vs = 0, calm = 0, rawNow = 16.7, div = 1, slow = 0, due = 0, lastDraw = 0;
    var win = null, badRun = 0, goodMs = 0, settle = 0, since = 0, trial = null, fixed = false, warmAt = 0, gap = 0, cost = 0, slowWait = 30000;
    var eff = function () { return mode === "auto" && low ? "saver" : mode; };
    var lad = function () { return LEVELS[kind]; };
    var pace = function () { return slow || (vs || 16.7) * div; };
    // the number of the screen's frames to a drawn one that comes nearest `ms` from above (with a little to spare)
    var divFor = function (ms) { return Math.max(1, Math.ceil(ms / (vs || 16.7) - 0.12)); };
    var minDiv = function () {                        // (the quickest pace for this device and choice)
      if (eff() === "saver" || dev.tizen) return divFor(P30);
      if (dev.kind === "pc" && eff() !== "balanced") return 1;
      return Math.max(1, Math.floor(1000 / 57 / (vs || 16.7) + 0.02));   // (90 a second: all; 120, 144: every other one)
    };
    function saved() { var s = null; try { s = JSON.parse(get(o.store)); } catch (e) { s = null; } return s && typeof s === "object" && s.v === 2 ? s : { v: 2 }; }
    function save(capNow) {
      if (eff() !== "auto") return;                   // (what Auto's learnt is Auto's)
      var s = saved(), was = s[id] || {}, L = lad()[lv];
      var e = { px: L[0], d: L[1] };
      if (capNow) { e.cap = L[0]; e.cd = L[1]; e.at = Date.now(); } else if (was.cap) { e.cap = was.cap; e.cd = was.cd; e.at = was.at; }
      if (div > minDiv() && divFor(P30) === div) { e.slow = 1; e.sat = Date.now(); }
      if (fixed) e.fixed = 1;
      s[id] = e; put(o.store, JSON.stringify(s));
    }
    var at = function (px, d) { var L = lad(), k = 0; for (var i = 0; i < L.length; i++) if (L[i][0] < px || (L[i][0] === px && L[i][1] <= d)) k = i; return k; };
    function limits() {
      var L = lad(), most = mostFor(dev, kind), m = eff(), n = L.length - 1;
      if (m === "saver") most = Math.min(most, 960); else if (m === "balanced") most = Math.min(most, 1280);
      top = 0;
      for (var i = 0; i <= n; i++) { if (L[i][0] > most) break; top = i; if (L[i][0] >= scr && L[i][1]) break; }   // (no finer than the screen)
      if (m === "saver") while (top > 0 && L[top][1]) top--;
      floor = Math.min(top, at(tv ? 0 : Math.min(960, scr * 0.5), 1));   // (a phone's or PC's picture isn't made coarser than this for 60 a second: 30 first)
    }
    function load(now) {
      limits();
      var m = eff(), e = m === "auto" ? saved()[id] : null, start;
      if (m === "sharp" || m === "balanced") start = top;
      else if (m === "saver") start = Math.min(top, at(800, 0));
      else start = tv ? at(kind === "points" ? 1280 : kind === "d2" ? 960 : 800, kind === "points" || (kind === "d2" && !dev.tizen) ? 1 : 0)
        : at(dev.weak ? 960 : dev.good ? (dev.kind === "pc" ? 2560 : 1600) : 1280, dev.weak ? 0 : 1);
      cap = 99; fixed = false; slow = 0; div = minDiv();
      if (e && e.px) {
        start = at(e.px, e.d);
        if (e.cap && Date.now() - (e.at || 0) < CAP_DAYS * 86400000) { cap = at(e.cap, e.cd); fixed = !!e.fixed; }
        if (e.slow && Date.now() - (e.sat || 0) < CAP_DAYS * 86400000) div = Math.max(div, divFor(P30));
      }
      lv = Math.max(0, Math.min(start, top, cap));
      restart(now);
    }
    function restart(now) { win = null; badRun = 0; goodMs = 0; settle = now + SETTLE; since = now; trial = null; due = 0; gap = pace(); warmAt = 0; }
    function tell(dir, why) {
      var L = lad()[lv];
      if (o.log) o.log({ dir: dir, why: why, px: L[0], detail: L[1], gapMs: Math.round(gap), drawMs: cost.toFixed(1), fps: Math.round(1000 / pace()), vs: (vs || 16.7).toFixed(1) });
    }
    function go(to, dir, why, now) { lv = to; win = null; badRun = 0; goodMs = 0; settle = now + SETTLE; since = now; tell(dir, why); }
    var slower = function () { var d30 = divFor(P30); return div < d30 ? (pace() < 10.5 && dev.kind === "pc" ? Math.min(d30, Math.max(div + 1, divFor(13.5))) : d30) : 0; };

    // it can't keep up: what gives
    function down(avg, now) {
      var keepsPic = tv || eff() === "sharp", d = slower(), L = lad();
      goodMs = 0;
      if (trial && avg > trial.avg * 0.93) {           // (the last step down made nothing quicker: taken back, and not tried again)
        // (one size can be too little to show: a frame waits for the screen's next, so 44 ms and 34 both come out as 50.
        // So two more are tried before it's called no help)
        if (!trial.last && trial.n < 3 && lv > 0 && L[lv - 1][0] >= L[trial.from][0] * 0.7) { trial.n++; go(lv - 1, "down", "late", now); return; }
        var light = trial.from, orig = trial.from, tried = trial.last;
        fixed = true; lv = orig; trial = null;
        if (!tried) while (light > 0 && L[light][1]) light--;
        if (light !== orig && L[light][0] >= L[orig][0] * 0.6) { cap = light; go(light, "down", "detail", now); trial = { from: orig, avg: avg, last: true }; save(true); return; }
        cap = lv; if (d) { div = d; go(lv, "pace", "fixed", now); } else hold(avg, now); save(true); return;
      }
      trial = null;
      if (fixed) { if (d) { div = d; go(lv, "pace", "fixed", now); } else hold(avg, now); save(true); return; }
      if (d && (keepsPic || (pace() < 10.5 && dev.kind === "pc") || lv <= floor)) { div = d; go(lv, "pace", "late", now); save(false); return; }
      if (lv > 0) {
        // (ran well here for a couple of minutes, then didn't: warm, or something else is busy. Not kept against it for days)
        var warm = since && now - since > 120000, from = lv;
        warmAt = warm ? now + WARM_MS : 0;
        cap = lv - 1; go(lv - 1, "down", warm ? "warm" : "late", now); trial = { from: from, avg: avg, n: 1 };
        if (!warm) save(true);
        return;
      }
      hold(avg, now);
    }
    // the pace it can really do, evenly (20 a second, say): better than 30 that come when they can
    function hold(avg, now) {
      var v = vs || 16.7, p = Math.min(100, Math.ceil(avg / v - 0.15) * v);
      if (p > pace() * 1.05) { slow = p; go(lv, "pace", "slow", now); } else { badRun = 0; win = null; settle = now + SETTLE; }
    }
    function judge(now, g, took) {
      cost += (took - cost) * 0.08;
      gap += (Math.min(g, 200) - gap) * 0.1;
      if (now < settle || g > 400) { win = null; return; }   // (a stop: a song loading, the tab away)
      if (!win) win = { t0: now, n: 0, sum: 0, late: 0 };
      var P = pace();
      win.n++; win.sum += g; if (g > P * 1.45) win.late++;
      if (now - win.t0 < WINDOW || win.n < 12) return;
      var avg = win.sum / win.n, miss = win.late / win.n, took2 = now - win.t0;
      win = null;
      var bad = avg > P * 1.2 || miss > 0.18;
      if (bad) { goodMs = 0; badRun++; if (badRun >= 2 || avg > P * 1.7) down(avg, now); return; }
      badRun = 0;
      if (trial) trial = null;                         // (it helped)
      var room = avg < P * 1.1 && miss < 0.05 && cost < P * 0.5;
      goodMs = room ? goodMs + took2 : 0;
      if (!room) return;
      if (warmAt && now > warmAt) { cap = 99; warmAt = 0; }
      // (slowed to a held pace: after half a minute with room, back to the usual one, once in a while)
      if (slow) { if (goodMs > slowWait && cost < P30 * 0.4) { slowWait *= 3; slow = 0; go(lv, "pace", "try", now); } return; }
      if (!fixed && lv < Math.min(top, cap) && goodMs > (tv && rawNow > 20 ? 5000 : 3500)) { go(lv + 1, "up", "", now); save(false); }
    }
    return {
      // the style now and where it's shown (w, h in CSS pixels, dpr the screen's): the size and detail to draw it at.
      // (lite: fewer drops, a coarser grid; cheap: the same picture drawn a quicker way, always on a weak device; rich: finer
      // than usual, 1 a good phone, 2 a good PC)
      plan: function (style, k, w, h, dpr, isFull, now) {
        var key = style + (isFull || tv ? "" : "|small"), s = Math.max(w, h) * (dpr || 1);
        if (key !== id || k !== kind) { id = key; kind = k; scr = s; full = !!isFull; load(now); }
        else if (Math.abs(s - scr) > 1) { scr = s; limits(); if (lv > top) lv = top; settle = Math.max(settle, now + SETTLE); }
        var L = lad()[lv], scale = Math.min(dpr || 1, L[0] / Math.max(w, h)), rich = 0;
        if (L[1] && !dev.weak && eff() !== "saver" && eff() !== "balanced") rich = dev.kind === "pc" && dev.good ? 2 : dev.good ? 1 : 0;
        return { scale: scale, w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)), px: L[0], detail: L[1], lite: !L[1], cheap: dev.weak || !L[1], rich: rich, level: lv };
      },
      // each of the browser's frames: whether to draw on this one
      tick: function (now) {
        if (last) {
          var g = now - last;
          if (g > 0 && g < 200) {
            raws.push(g); rawNow += (g - rawNow) * 0.1;
            if (raws.length >= 21) {
              var m = raws.sort(function (a, b) { return a - b; })[10]; raws = [];
              // (quicker than it was: the screen's changed, or the first look was at a busy moment)
              if (vs && m > 3 && m < vs * 0.85) { var was30 = div === divFor(P30) && div > minDiv(); vs = m; div = was30 ? divFor(P30) : minDiv(); slow = 0; due = 0; win = null; settle = Math.max(settle, now + 500); }
            }
          }
        }
        last = now;
        // (the first few frames of all: nothing drawn, to see how often the screen really asks. Measured while drawing, a
        // TV box held to 20 a second by the drawing itself looked like a 20 a second screen, with room to spare)
        if (!vs) {
          if (raws.length < 9 && ++calm < 40) return false;
          raws.sort(function (a, b) { return a - b; });
          var s3 = raws.slice(2, 7), t3 = 0; for (var i = 0; i < s3.length; i++) t3 += s3[i];
          vs = s3.length ? Math.max(3.5, Math.min(34, t3 / s3.length)) : 16.7; raws = [];
          div = div > 1 && id ? Math.max(minDiv(), divFor(P30)) : minDiv(); lastDraw = 0;
        }
        var P = pace(), v = vs;
        if (P > v * 1.5 && rawNow < P * 0.75) {
          if (due && now < due - v / 2) return false;
          due = due && now - due < P ? due + P : now + P;
        }
        return true;
      },
      // a frame's been drawn, its drawing having taken `took` ms here
      drew: function (now, took) { var g = lastDraw ? now - lastDraw : 0; lastDraw = now; if (g) judge(now, g, took); },
      // not shown for a while, or shown again
      rest: function () { last = 0; lastDraw = 0; due = 0; raws = []; rawNow = vs || 16.7; win = null; settle = 0; },
      // (the choice, or the battery, changed)
      again: function () { id = null; },
      pace: pace, refresh: function () { return vs || 16.7; }, device: dev,
      now: function () { return { px: lad()[lv][0], detail: lad()[lv][1], level: lv, cap: cap, top: top, pace: pace(), gap: gap, cost: cost, fixed: fixed, mode: eff() }; }
    };
  }

  // how much finer than usual the shapes and lettering made once can be here: 0 as usual, 1 (a good phone), 2 (a good PC)
  function fine() { var d = device(false); return d.good ? (d.kind === "pc" ? 2 : 1) : 0; }

  // a 2D canvas given another size without losing what's on it (the ones that draw over their last frame - Fire, Mist,
  // Spikes, the scope's trails - went blank for a moment at each change)
  var spare = null;
  function size2d(cv, g, w, h) {
    if (cv.width === w && cv.height === h) return false;
    var keep = cv.width > 1 && cv.height > 1 && w > 1 && h > 1;
    if (keep) try {
      if (!spare) spare = document.createElement("canvas");
      spare.width = cv.width; spare.height = cv.height; spare.getContext("2d").drawImage(cv, 0, 0);
    } catch (e) { keep = false; }
    cv.width = w; cv.height = h;
    if (keep) { g.drawImage(spare, 0, 0, w, h); spare.width = spare.height = 1; }
    return true;
  }
  return { make: make, set: set, mode: function () { return mode; }, saving: function () { return mode === "auto" && low; }, MODES: MODES, LEVELS: LEVELS,
    onChange: function (f) { subs.push(f); }, size2d: size2d, device: device, fine: fine };
})();
