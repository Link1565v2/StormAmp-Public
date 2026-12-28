"use strict";
// StormAmp on a TV (tv.html; the Samsung TV app in tizen/ opens it). Made for a remote:
// the arrows move between what's on screen, OK chooses, Back goes back (and leaves the app
// from Home), and the remote's play/pause, next, previous, fast-forward and rewind keys work
// everywhere. Plays Plex playlists, the library (artists > albums) and the person's favourite
// (shuffled from a random track, repeating), and tells Plex what's playing like the other
// StormAmp players do.
//
// Written for the TVs' older browsers (Samsung's 2019 TVs are Chrome 63): no ?. or ??, no
// Array.flat, Object.fromEntries or String.replaceAll.

// ---------------------------------------------------------------- helpers
var $ = function (s) { return document.querySelector(s); };
var esc = function (s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
};
var fmt = function (ms) {
  var s = Math.max(0, Math.round((ms || 0) / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  s = s % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
};
var plural = function (n, w) { return n.toLocaleString() + " " + w + (n === 1 ? "" : "s"); };
var get = function (o, k, d) { return o && o[k] != null ? o[k] : d; };

function api(path, body) {
  var opt = body === undefined ? { credentials: "same-origin" }
    : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-PPE": "1" }, body: JSON.stringify(body) };
  return fetch(path, opt).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (data) {
      if (!r.ok) { var e = new Error(data.error || "HTTP " + r.status); e.status = r.status; e.pin = !!data.pin; throw e; }
      return data;
    });
  });
}
var toastTimer = null;
var toastAt = 0;
function toast(msg, ms) {
  var t = $("#toast");
  t.textContent = msg; t.hidden = false; toastAt = Date.now();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.hidden = true; }, ms || 3500);
}
// (14 Dec, every toast put away easily: a remote has no pointer for a ✕, so the next button pressed puts it away -
// and still does what it does. Not the press that brought it up, still held or repeating, for a moment)
document.addEventListener("keydown", function () {
  var t = $("#toast");
  if (t && !t.hidden && Date.now() - toastAt > 700) { clearTimeout(toastTimer); t.hidden = true; }
}, true);
var albumArt = function (key, size) { return key ? "/api/thumb?a=" + encodeURIComponent(key) + "&s=" + (size || 240) : ""; };
var thumbArt = function (path, size) { return path ? "/api/thumb?u=" + encodeURIComponent(path) + "&s=" + (size || 240) : ""; };
var posterArt = function (p, size) {
  return p && p.thumb ? "/api/thumb?p=" + p.id + "&v=" + encodeURIComponent(String(p.thumb).split("/").pop()) + "&s=" + (size || 240) : "";
};

// pictures load once they're near the screen (a library's worth of artists at once would
// swamp the TV)
var lazyObs = "IntersectionObserver" in window ? new IntersectionObserver(function (es) {
  es.forEach(function (e) {
    if (!e.isIntersecting) return;
    var img = e.target; lazyObs.unobserve(img);
    img.src = img.getAttribute("data-src");
  });
}, { rootMargin: "600px" }) : null;
function lazy(root) {
  [].forEach.call(root.querySelectorAll("img[data-src]"), function (img) {
    img.onerror = function () { img.style.visibility = "hidden"; };
    if (lazyObs) lazyObs.observe(img); else img.src = img.getAttribute("data-src");
  });
}
// a song's album art in a track list (an album's own list doesn't need it: its cover is at the top)
var trkArt = function (t) {
  var src = albumArt(t.albumKey, 120);
  return '<span class="ta">' + (src ? '<img alt="" data-src="' + esc(src) + '">' : "") + "</span>";
};
var tileArt = function (src, ph) {
  // the placeholder (a note, or an artist's initial) shows until the picture covers it, or if there's none
  return '<div class="art"><div class="ph">' + (ph || "♪") + "</div>" + (src ? '<img alt="" data-src="' + esc(src) + '">' : "") + "</div>";
};

// ---------------------------------------------------------------- icons
var ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M6 6h2v12H6zM9.5 12 18 18V6z"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24"><path d="M10.6 9.2 5.4 4 4 5.4l5.2 5.2zM14.5 4l2 2L4 18.6 5.4 20 18 7.5l2 2V4zm.3 9.4-1.4 1.4 3.1 3.1-2 2.1H20v-5.5l-2 2z"/></svg>',
  repeat: '<svg viewBox="0 0 24 24"><path d="M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z"/></svg>',
};

// ---------------------------------------------------------------- state
var S = {
  playlists: [], pins: [], fav: null, me: null,   // me: who's listening (their slot on this TV)
  screen: null, stack: [],            // the screen shown, and the ones to go Back to: [{screen, focus}]
  list: null,                         // the open playlist or album: {kind, id, title, tracks}
  artists: null,
};

// ---------------------------------------------------------------- screens and Back
var TOPS = ["home", "library", "search"];
function show(id, keepStack) {
  if (S.screen && !keepStack) S.stack.push({ screen: S.screen, focus: document.activeElement, scroll: scroller(S.screen) && scroller(S.screen).scrollTop,
    list: S.screen === "list" ? S.list : null });   // (which list it was: there's one list screen, audit 11 Dec L29)
  [].forEach.call(document.querySelectorAll(".screen"), function (s) { s.hidden = s.id !== id; });
  S.screen = id;
  [].forEach.call(document.querySelectorAll(".tab"), function (t) { t.classList.toggle("on", t.getAttribute("data-tab") === id); });
  $(".top").hidden = id === "np" || id === "signin" || id === "who";
  renderMini();
}
var scroller = function (id) { var el = document.getElementById(id); return el && el.classList.contains("scroll") ? el : null; };
function goTop(tab) {
  S.stack = [];
  S.screen = null;
  show(tab);
  var sc = scroller(tab); if (sc) sc.scrollTop = 0;
  if (tab === "library") loadArtists();
  if (tab === "search") return focusEl($("#searchQ"));
  focusFirst();
}
function back() {
  if (!$("#toast").hidden) $("#toast").hidden = true;
  if (S.screen === "signin") { clearTimeout(signinTimer); W.adding = false; }
  if (S.screen === "who") { W.manage = false; W.home = false; }
  if (S.screen === "artist" && artistWords()) return artistAll();   // (their search first: all their music again)
  var prev = S.stack.pop();
  if (!prev && !S.me) return leave();   // (before anyone's chosen: Who's listening, or signing in)
  if (!prev) {
    if (S.screen !== "home") return goTop("home");
    return leave();
  }
  // (audit 11 Dec, L29: open a list, Now Playing, "Playing from" another list, Back, Back: the list screen showed,
  // and played, the other one. The one that was there is put back, as far down as it was shown)
  var focusAt = null;
  if (prev.screen === "list" && prev.list && prev.list !== S.list) {
    focusAt = prev.focus && prev.focus.getAttribute ? prev.focus.getAttribute("data-i") : null;
    renderList(prev.list, prev.list.shown);
  }
  show(prev.screen, true);
  var sc = scroller(prev.screen); if (sc && prev.scroll != null) sc.scrollTop = prev.scroll;
  var again = focusAt != null ? document.querySelector('#listTracks .trk[data-i="' + focusAt + '"]') : null;
  if (again) focusEl(again);
  else if (prev.focus && document.body.contains(prev.focus) && visible(prev.focus)) focusEl(prev.focus);
  else focusFirst();
}
// Back from Home: leave the app (the TV app's own page asks the TV to close it)
// In StormAmp's Android app on an Android TV (MainActivity opens this page there), the app is
// window.StormAmpApp: its Back comes here (ppeBack), and leaving puts the app away.
// (an app from before 26 Dec 2026 calls itself PlaylistsApp)
if (!window.StormAmpApp && window.PlaylistsApp) window.StormAmpApp = window.PlaylistsApp;
var APP = window.StormAmpApp && window.StormAmpApp.tvLeave ? window.StormAmpApp : null;
window.ppeBack = function () { back(); return true; };
// The Android app's updater (Updater.kt, on a TV): an update is about to install, which closes the app
window.ppeUpdate = function (u) {
  if (u && u.state === "installing") toast("Update found: installing StormAmp " + (u.name || "") + ". It will close for a moment: open it again once it's done.", 15000);
};
if (APP && APP.appUpdate) setTimeout(function () { try { window.ppeUpdate(JSON.parse(APP.appUpdate())); } catch (e) {} }, 0);   // (one that started before this page loaded)
function leave() {
  if (APP) { try { APP.tvLeave(); } catch (e) { /* */ } return; }
  try { if (window.tizen) return tizen.application.getCurrentApplication().exit(); } catch (e) { /* (not on a TV) */ }
  if (history.length > 1) history.back();
}
// Another StormAmp server (23 Dec 2026): the TV app's own page lists the ones used before (../tizen/launcher.js, which
// the Android TV app has too). Only there: a Samsung TV app from before 1.0.6 has no such list, nor has a browser. The
// newer one says so as it opens this page (#tvapp=2), which is two steps on from its list.
if (/[#&]tvapp=2\b/.test(location.hash || "")) try { sessionStorage.setItem("tv.app", "2"); } catch (e) { /* */ }
// The TV app's own id (launcher 1.0.7, #tvlid=): the server's told who's listening under it, so the app's
// launch screen, before this page, can be in their accent colour next time (tvlook.py)
var tvLid = (/[#&]tvlid=([0-9a-f]{32})\b/.exec(location.hash || "") || [])[1] || "";
try { if (tvLid) sessionStorage.setItem("tv.lid", tvLid); else tvLid = sessionStorage.getItem("tv.lid") || ""; } catch (e) { /* */ }
var canChange = !!(APP && APP.tvChangeServer);
if (!APP) try { canChange = sessionStorage.getItem("tv.app") === "2" && history.length > 2; } catch (e) { /* */ }
function changeServer() {
  try { audio.pause(); } catch (e) { /* */ }
  if (APP) return APP.tvChangeServer();
  history.go(-2);
}
$("#whoServer").hidden = $("#signinServer").hidden = !canChange;
$("#whoServer").onclick = $("#signinServer").onclick = changeServer;

// ---------------------------------------------------------------- moving with the arrows
function visible(el) {
  if (el.hidden || el.offsetParent === null) return false;
  var r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}
function focusables() {
  var scope = [].slice.call(document.querySelectorAll("#" + S.screen + " .f"));
  if (!$(".top").hidden) scope = scope.concat([].slice.call(document.querySelectorAll(".top .f")));
  if (!$("#mini").hidden) scope.push($("#mini"));
  return scope.filter(visible);
}
function focusEl(el) {
  if (!el) return;
  if (!el.hasAttribute("tabindex") && el.tagName !== "BUTTON") el.setAttribute("tabindex", "0");
  el.focus();
  reveal(el);
}
function focusFirst() {
  var sc = document.getElementById(S.screen);
  var all = sc ? [].filter.call(sc.querySelectorAll(".f"), visible) : [];
  // (a search box only when there's nothing else: OK on it opens the TV's keyboard)
  focusEl(all.filter(function (el) { return el.tagName !== "INPUT"; })[0] || all[0] || focusables()[0]);
}
// keep the focused thing on screen (the screens scroll only this way: there are no scrollbars)
function reveal(el) {
  var sc = el.closest(".scroll");
  if (!sc) return;
  var r = el.getBoundingClientRect(), box = sc.getBoundingClientRect(), pad = box.height * 0.18;
  if (r.top < box.top + pad) sc.scrollTop -= box.top + pad - r.top;
  else if (r.bottom > box.bottom - pad) sc.scrollTop += r.bottom - (box.bottom - pad);
  if (sc.scrollTop < 60 && r.top - box.top < box.height * 0.5) sc.scrollTop = 0;   // near the top: all the way
}
// the nearest thing in that direction, favouring things in line with this one
function move(dir) {
  var cur = document.activeElement;
  var all = focusables();
  if (!cur || all.indexOf(cur) < 0) return focusEl(all[0]);
  // (16 Dec: the player bar was only reached by stepping down through everything on the page. Now it's a ring:
  // ↑ from the tabs along the top goes round to the player bar, and ↓ from the bar goes round to the tabs again,
  // to the one that's on. ↑ from the bar still goes into the page, to what's just above it)
  var mini = $("#mini");
  if (dir === "up" && all.indexOf(mini) >= 0 && cur.closest(".top")) return focusEl(mini);
  if (dir === "down" && cur === mini) {
    var tabs = [].filter.call(document.querySelectorAll(".top .tab"), function (t) { return all.indexOf(t) >= 0; });
    var tab = tabs.filter(function (t) { return t.classList.contains("on"); })[0] || tabs[0];
    if (tab) return focusEl(tab);
  }
  var a = cur.getBoundingClientRect();
  var ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  var best = null, bestScore = Infinity, screen = document.getElementById(S.screen);
  all.forEach(function (el) {
    if (el === cur) return;
    var b = el.getBoundingClientRect();
    var bx = b.left + b.width / 2, by = b.top + b.height / 2;
    var main, side;
    if (dir === "left") { if (b.right > a.left + 4) return; main = a.left - b.right; side = Math.abs(by - ay); }
    else if (dir === "right") { if (b.left < a.right - 4) return; main = b.left - a.right; side = Math.abs(by - ay); }
    else if (dir === "up") { if (b.bottom > a.top + 4) return; main = a.top - b.bottom; side = Math.max(0, b.left - a.right, a.left - b.right); }
    else { if (b.top < a.bottom - 4) return; main = b.top - a.bottom; side = Math.max(0, b.left - a.right, a.left - b.right); }
    // left/right stay on their row; up/down may cross columns
    if ((dir === "left" || dir === "right") && Math.abs(by - ay) > Math.max(a.height, b.height) * 0.6) return;
    var score = Math.max(0, main) + side * 2 + Math.abs(bx - ax) * 0.05;   // (centres break ties)
    if ((dir === "up" || dir === "down") && screen && !screen.contains(el)) score += 1e6;   // header / mini: only when nothing in the screen
    if (score < bestScore) { bestScore = score; best = el; }
  });
  if (best) focusEl(best);
}

// ---------------------------------------------------------------- keys
var KEY = { 37: "left", 38: "up", 39: "right", 40: "down" };
var MEDIA_KEYS = ["MediaPlayPause", "MediaPlay", "MediaPause", "MediaStop", "MediaFastForward", "MediaRewind", "MediaTrackNext", "MediaTrackPrevious"];
try { if (window.tizen && tizen.tvinputdevice) tizen.tvinputdevice.registerKeyBatch(MEDIA_KEYS); } catch (e) { /* (not on a TV) */ }
document.addEventListener("keydown", function (ev) {
  var k = ev.keyCode;
  if (S.screen === "signin" && KEY[k] == null && k !== 13 && k !== 10009) return;
  var typing = document.activeElement && document.activeElement.tagName === "INPUT";
  if (typing) {
    if (k === 65376 || (k === 13 && ev.target.value && ev.target.getAttribute("data-done"))) {   // the TV keyboard's Done
      ev.preventDefault(); ev.target.blur(); return focusFirstResult();
    }
    if (k === 13) { ev.target.setAttribute("data-done", "1"); return; }       // (OK: the TV opens its keyboard)
    if (k === 65385) { ev.preventDefault(); return; }                          // keyboard's Cancel: stay here
    if (k === 40) { ev.preventDefault(); ev.target.blur(); return focusFirstResult(); }   // ↓: to the results
    if (k === 8 || k === 37 || k === 39 || (k >= 48 && k <= 90) || k === 32) return;   // editing the text
  }
  if (KEY[k]) { ev.preventDefault(); return move(KEY[k]); }
  if (k === 13) {                                    // OK
    var el = document.activeElement;
    if (el && el.classList.contains("f") && el.tagName !== "BUTTON") { ev.preventDefault(); el.click(); }
    return;
  }
  if (k === 10009 || k === 27 || k === 8) { ev.preventDefault(); return back(); }   // Back (Esc / Backspace on a PC)
  if (k === 10252 || k === 179) { ev.preventDefault(); return P.toggle(); }       // play/pause
  if (k === 415) { ev.preventDefault(); return P.play(); }
  if (k === 19) { ev.preventDefault(); return P.pause(); }
  if (k === 413) { ev.preventDefault(); return P.pause(); }
  if (k === 417) { ev.preventDefault(); return P.seekBy(15); }
  if (k === 412) { ev.preventDefault(); return P.seekBy(-15); }
  if (k === 10233 || k === 176) { ev.preventDefault(); return P.next(); }
  if (k === 10232 || k === 177) { ev.preventDefault(); return P.prev(); }
});

// ---------------------------------------------------------------- the player
var audio = $("#audio");
var P = {
  queue: [], i: -1, from: "", orig: null,
  shuffle: false, repeat: "off",
  fails: 0, triedMp3: false,
};
try {
  var m = JSON.parse(localStorage.getItem("tv.mode") || "{}");
  if (typeof m.shuffle === "boolean") P.shuffle = m.shuffle;
  if (["off", "all", "one"].indexOf(m.repeat) >= 0) P.repeat = m.repeat;
} catch (e) { /* (defaults) */ }
var saveMode = function () { try { localStorage.setItem("tv.mode", JSON.stringify({ shuffle: P.shuffle, repeat: P.repeat })); } catch (e) { /* */ } };
var cur = function () { return P.queue[P.i]; };
// Stop (from the remote): playback ends, the queue is let go of (not kept for next time), and
// Now Playing closes
P.stop = function () {
  // (audit 11 Dec, L28: the visualiser was left up over nothing; a music video is put away by tvmv.js's own "stop")
  if (window.TvViz && TvViz.isOpen()) TvViz.close();
  keepQueue("stopped");                 // (gettable back: Recent Queues on the app's screens)
  reportStopped();
  audio.pause(); audio.removeAttribute("src"); try { audio.load(); } catch (e) { /* */ }
  P.queue = []; P.i = -1; P.from = ""; P.orig = null; P.resumeAt = 0; P.fails = 0; P.base = null; P.fill = null; P.passAt = []; P.radioAt = null; P.ords = null;
  try { if (S.me) { localStorage.removeItem(queueKey()); localStorage.removeItem(posKey()); } } catch (e) { /* */ }
  if (S.screen === "np") {        // (back to the page before it: never Now Playing again, nor out of the app)
    while (S.stack.length && S.stack[S.stack.length - 1].screen === "np") S.stack.pop();
    if (S.stack.length) back(); else goTop("home");
  }
  renderMini(); renderPlaying(); renderNext(); markPlaying(); remoteChanged();
};
// Recent queues (queues.py): just before this TV's queue is replaced, cleared or stopped, a copy
// goes to the server, so it can be brought back from any of this person's StormAmp screens.
// (The TV keeps no list of its own: its storage is small and there's no window to show one in.)
var QF = ["ratingKey", "title", "artist", "album", "albumKey", "duration", "tidal", "image",
  "albumId", "artistId", "book", "start", "end", "series"];
function keepQueue(why) {
  if (!P.queue.length || !S.me) return;
  // (5 Dec: songs lent by a phone are never kept: they aren't the server's to name, and couldn't be played again.
  // The place is counted among the songs that are sent, and how many were left out goes with it, as player.js does)
  var own = function (t) { return !isLent(t) && !(t && t.local); };
  var mine = P.queue.filter(own);
  if (!mine.length) return;
  var tracks = mine.map(function (t) {
    var o = {}; for (var k = 0; k < QF.length; k++) if (t && t[QF[k]] !== undefined) o[QF[k]] = t[QF[k]];
    return o;
  });
  var left = P.queue.length - mine.length;
  var body = { tracks: tracks, index: Math.max(0, Math.min(P.queue.slice(0, Math.max(0, P.i)).filter(own).length, mine.length - 1)),
    from: left ? "Queue" : P.from || "", why: why, shuffled: !!P.shuffle, device: lsGet("tv.name") || "The TV" };
  if (left) body.left = left;
  api("/api/queues", body)["catch"](function () { /* (not kept: never stops playing) */ });
}
// ---- A song lent by the person's phone (5 Dec 2026: Play Phone Songs On Other Devices, remote.js on the phone):
// `lent` {id, direct, via}, still marked `local`. It plays straight from the phone (lent.direct) only where this
// page may fetch a plain http address - a page that is http itself, or the Android TV app saying its WebView lets
// it - and otherwise, or after an error or 8 s without starting, from the server's copy (/api/lent/<id>, with the
// stream key as /api/stream has it) when the phone allowed that (lent.via). Nothing about it goes to Plex, the
// recent queues or the log, and the server is told only "A song from your phone" (lentHide).
var isLent = function (t) { return !!(t && t.lent && typeof t.lent.id === "string" && t.lent.id); };
// (review 5 Dec 2026: an http page no longer counts - its own security rules refuse a sound from another address)
var lentDirectOk = function () {
  try { return !!(window.StormAmpApp && window.StormAmpApp.lentDirect && window.StormAmpApp.lentDirect()); } catch (e) { return false; }
};
function lentSrcs(t) {
  var a = [], l = t.lent;
  if (typeof l.direct === "string" && /^https?:\/\/[^\s"'<>]+$/.test(l.direct) && lentDirectOk()) a.push(l.direct);
  if (l.via === true && /^[A-Za-z0-9_-]{22,64}$/.test(l.id)) a.push("/api/lent/" + l.id + (SK.key ? "?k=" + encodeURIComponent(SK.key) : ""));
  return a;
}
var lentHide = function (t) {
  return isLent(t) ? { ratingKey: "lent:" + t.lent.id, local: true, lent: { id: t.lent.id }, title: "A song from your phone", artist: "", album: "", duration: t.duration } : t;
};
// the lent song's next address (true: it's being tried), from where the last one had got to
var lentTimer = null;
function lentNext(t) {
  var srcs = lentSrcs(t), k = (P.lentK || 0) + 1;
  if (k >= srcs.length) return false;
  var at = audio.currentTime || P.lentAt || 0;
  lentPlay(t, srcs, k, at, true);
  return true;
}
function lentPlay(t, srcs, k, at, play) {
  P.lentK = k; P.lentAt = at || 0;
  var src = srcs[k];
  audio.src = src;
  if (at) audio.currentTime = at;
  if (play) audio.play().catch(function () { /* (see the error event) */ });
  clearTimeout(lentTimer); lentTimer = null;
  // (straight from the phone: 8 s to answer, then the next way, or it couldn't be played)
  if (src.charAt(0) !== "/") lentTimer = setTimeout(function () {
    lentTimer = null;
    if (cur() !== t || audio.getAttribute("src") !== src || audio.readyState >= 1) return;
    if (!lentNext(t)) tvFailed(t);
  }, 8000);
}

function shuffled(a) {
  a = a.slice();
  for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
// shuffle reorders the queue around the track playing (first); off goes back to the order before
function shuffleAround(tracks, i) { return [tracks[i]].concat(shuffled(tracks.filter(function (_, k) { return k !== i; }))); }

P.start = function (tracks, i, from, opts) {
  opts = opts || {};
  if (!tracks.length) return toast("Nothing to play");
  P.startGen++;                                     // (a shuffled start still reading the settings: not now, startShuffled)
  if (P.queue.length && tracks !== P.queue) keepQueue("replaced");
  if (opts.shuffle != null) P.shuffle = opts.shuffle;
  if (opts.repeat) P.repeat = opts.repeat;
  saveMode();
  i = Math.max(0, Math.min(i || 0, tracks.length - 1));
  // (the same random numbers, used the same way, as shuffleAround)
  var rest = []; for (var k = 0; k < tracks.length; k++) if (k !== i) rest.push(k);
  if (P.shuffle) tvStartQueue(tracks, [i].concat(shuffled(rest)), 0, opts.shuf);
  else tvStartQueue(tracks, null, i, null);
  P.from = from || "";
  P.fails = 0;
  P.load(true);
  if (opts.openNp !== false) openNp();
};
// A playlist started shuffled, with the person's Shuffle Settings for it (shuffle.js, as the other players
// have it: a Favourite Song first, songs played More Often more than once, and so on)
// (17 Dec 2026: by the settings as they are now, read fresh first, freshPrefs: a change made on the phone or computer
// counts here straight away. Up to 2.5 s for them, then as last read. Another start meanwhile wins)
P.startGen = 0;
P.startShuffled = function (pid, tracks, from, opts) {
  if (!tracks.length) return toast("Nothing to play");
  var gen = ++P.startGen;
  freshPrefs(5000, 2500).then(function () { if (gen === P.startGen) tvShuffledNow(pid, tracks, from, opts); });
};
function tvShuffledNow(pid, tracks, from, opts) {
  var order = ShuffleRule.order(tracks, (S.shuf || {})[pid] || null, Math.random);
  if (P.queue.length) keepQueue("replaced");
  P.shuffle = true;
  if (opts.repeat) P.repeat = opts.repeat;
  saveMode();
  tvStartQueue(tracks, order, 0, pid);
  P.from = from || "";
  P.fails = 0;
  P.load(true);
  if (opts.openNp !== false) openNp();
}
// ---- the queue keeps itself filled (queuefill.js, 2026-11-25), as the other players do: up to 500 songs,
// 50 of them before the one playing (the TV has no settings for them: those two as usual); on Repeat all
// the list goes round again as it plays, a new shuffle each time round with Shuffle on. Only the list.
function tvStartQueue(tracks, order, at, shuf) {
  var q = QueueFill.start(tracks, order, at);
  P.queue = q.queue; P.i = q.i; P.base = q.base; P.fill = q.fill; P.passAt = []; P.radioAt = null; P.ords = q.ords;
  P.orig = P.shuffle ? tracks.slice() : null; P.shuf = shuf || null;
}
function tvPassOrder(base, at) {
  if (!P.shuffle) return null;
  var s = P.shuf ? (S.shuf || {})[P.shuf] : null;
  if (s) { try { return ShuffleRule.order(base, s, Math.random, at >= 0 ? at : undefined); } catch (e) { /* (plain, then) */ } }
  var rest = []; for (var k = 0; k < base.length; k++) if (k !== at) rest.push(k);
  rest = shuffled(rest);
  return at >= 0 ? [at].concat(rest) : rest;
}
// a queue from somewhere else (kept, another player's): its songs once each are the list it goes round
function tvAdopt() {
  var seen = {}, base = [], k;
  for (k = 0; k < P.queue.length; k++) { var t = P.queue[k], rk = t ? String(t.ratingKey) : ""; if (rk && !seen[rk]) { seen[rk] = 1; base.push(t); } }
  var ord = []; for (k = 0; k < base.length; k++) ord.push(k);
  P.base = base; P.fill = { order: ord, k: base.length }; P.passAt = []; P.radioAt = null; P.ords = null;
}
function tvFill() {
  if (!cur()) return false;
  if (!P.base) tvAdopt();
  return QueueFill.fill(P, { repeat: P.repeat, order: function (b) { return tvPassOrder(b, -1); } }).changed;
}
// (a song put in at k, n of them: the marks after it move on; taken out (n < 0): one at k stays)
function tvShift(k, n) {
  var moves = function (p) { return n > 0 ? p >= k : p > k; };
  P.passAt = (P.passAt || []).map(function (p) { return moves(p) ? p + n : p; });
  if (P.radioAt != null && moves(P.radioAt)) P.radioAt += n;
}
P.load = function (play, at) {
  var t = cur(); if (!t) return;
  if (tvFill()) renderNext();
  reportStopped();
  P.triedMp3 = false;
  if (P.keyTried && P.keyTried !== t) P.keyTried = null;   // (another song: its own one try with a new key, L30)
  clearTimeout(lentTimer); lentTimer = null;
  if (isLent(t)) {                                   // (a song lent by the phone: its own addresses, above)
    var srcs = lentSrcs(t);
    P.playId = (P.playId || 0) + 1;
    if (!srcs.length) {                              // (no way to it from this TV: a song that couldn't play)
      audio.pause(); audio.removeAttribute("src"); try { audio.load(); } catch (e) { /* */ }
      renderTrack(); saveQueue();
      return tvFailed(t);
    }
    lentPlay(t, srcs, 0, at, play);
    renderTrack(); saveQueue();
    return;
  }
  audio.src = streamUrl(t.ratingKey, false);
  P.playId = (P.playId || 0) + 1;
  if (at) audio.currentTime = at;
  if (play) audio.play().catch(function () { /* (see the error event) */ });
  renderTrack(); saveQueue();
};
P.toggle = function () { if (!cur()) return; if (audio.paused) P.play(); else P.pause(); };
P.play = function () { if (!cur()) return; if (!audio.getAttribute("src")) return P.load(true, P.resumeAt); audio.play().catch(function () {}); };
P.pause = function () { audio.pause(); };
P.seekBy = function (s) { if (cur() && audio.duration) audio.currentTime = Math.max(0, Math.min(audio.duration - 1, audio.currentTime + s)); };
// Repeat One: next and previous (a button, not a song's end or one that won't play) start the song again, as player.js step
P.restart = function () { if (audio.getAttribute("src")) audio.currentTime = 0; else P.resumeAt = 0; };
P.next = function (auto) {
  if (!P.queue.length) return;
  if (P.repeat === "one" && !auto) return P.restart();
  if (P.i + 1 < P.queue.length) P.i++;
  else if (P.repeat === "all" || !auto) P.i = 0;
  else { audio.pause(); reportNow(); return renderTrack(); }
  P.load(true);
};
P.prev = function () {
  if (!P.queue.length) return;
  if (P.repeat === "one") return P.restart();
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  P.i = P.i > 0 ? P.i - 1 : P.repeat === "all" ? P.queue.length - 1 : 0;
  P.load(true);
};
P.toggleShuffle = function () {
  var t = cur();
  P.shuffle = !P.shuffle;
  if (t && P.base && QueueFill.reshuffle(P, P.shuffle, tvPassOrder)) { P.orig = P.shuffle ? P.base.slice() : null; tvFill(); }
  else if (t && P.shuffle) { P.orig = P.queue.slice(); P.queue = shuffleAround(P.queue, P.i); P.i = 0; }
  else if (t && P.orig) { P.queue = P.orig; P.i = Math.max(0, P.queue.indexOf(t)); P.orig = null; }
  saveMode(); renderModes(); saveQueue(); renderNext();
};
P.cycleRepeat = function () {
  P.repeat = { off: "all", all: "one", one: "off" }[P.repeat]; saveMode(); renderModes();
  if (tvFill()) saveQueue();                        // (Repeat all: the list round again; off: that taken away)
  renderNext();
};

// a song's end: the next one (or the same again, Repeat One). Once a song (P.playId), whether the
// player's own "ended" or the check below says so first
function songEnded() {
  if (P.endedFor === P.playId) return;
  P.endedFor = P.playId;
  P.fails = 0;
  if (P.repeat === "one") { audio.currentTime = 0; P.playId++; reported = null; audio.play().catch(function () {}); return; }
  P.next(true);
}
audio.addEventListener("ended", songEnded);
// (the last song, played again after the queue ran out: its end counts again)
audio.addEventListener("playing", function () { if (P.endedFor === P.playId && !audio.ended) P.endedFor = null; });
// A song's end the TV's player doesn't tell of (25 Nov 2026, the Samsung RU7100: "Barely Breathing",
// a FLAC in MP4 from Tidal, sat silent at its end for a minute, the player still "playing", and no
// "ended" came, so nothing played on). Checked every second while it plays, and gone on from as
// "ended" would, with a line in the server's log saying how (tvDiag, event=end-missed), so the
// next one can be read. How: "stuck", within 3 s of the end and not moving for 4 s; "past", still
// going 5 s past the longer of the two lengths (the player's and the library's), or 60 s past the
// library's when the player has none (a library length that's short never cuts a song the player
// knows is longer: audit 2026-11-27, L24); "flag", the player says it has
// ended but for 2 s hasn't said so with "ended". (A stall before then isn't one: the player carries
// on from that once it can.) w: what it saw last; s: what it sees now (pos, dur: the player's;
// len: the library's, 0 if not known; id: the song's P.playId; now: ms).
function tvEndMissed(w, s) {
  if (w.id !== s.id) { w.id = s.id; w.pos = s.pos; w.since = s.now; w.endedSince = null; }
  if (Math.abs(s.pos - w.pos) > 0.05) { w.pos = s.pos; w.since = s.now; }
  if (!s.ended) w.endedSince = null;
  else if (w.endedSince == null) w.endedSince = s.now;
  if (s.ended && s.now - w.endedSince >= 2000) return "flag";
  var end = isFinite(s.dur) && s.dur > 0 ? s.dur : s.len;
  if (end > 0 && s.pos >= end - 3 && s.now - w.since >= 4000) return "stuck";
  var known = isFinite(s.dur) && s.dur > 0, longest = Math.max(known ? s.dur : 0, s.len);
  if (s.len > 0 && s.pos >= longest + (known ? 5 : 60)) return "past";
  return null;
}
// A line in the server's log (logs/server.log), for working out what a TV did: the end check here,
// tvviz.js and tvmv.js. Sent as the web player's Playback Logging is (POST /api/diag, which keeps it to a
// few posts a minute for each person), and only once the TV is signed in: before that, nothing is sent.
function tvDiag(o) {
  if (!S.me || (W.auth && !person(S.me))) return;
  var q = [];
  for (var k in o) q.push(k + "=" + encodeURIComponent(o[k]));
  try {
    var x = new XMLHttpRequest();
    x.open("POST", "/api/diag");
    x.setRequestHeader("Content-Type", "application/json"); x.setRequestHeader("X-PPE", "1");
    x.send(JSON.stringify({ lines: ["tv " + q.join(" ")] }));
  } catch (e) { /* */ }
}
var endW = { id: -1, pos: 0, since: 0, endedSince: null };
setInterval(function () {
  var t = cur();
  if (!t || !audio.getAttribute("src") || P.endedFor === P.playId || audio.seeking || (audio.paused && !audio.ended)) { endW.id = -1; return; }
  var s = { id: P.playId, pos: audio.currentTime || 0, dur: audio.duration, ended: !!audio.ended, now: Date.now(),
    len: /^\d+$/.test(String(t.ratingKey)) && t.duration > 0 ? t.duration / 1000 : 0 };
  var how = tvEndMissed(endW, s);
  if (!how) return;
  tvDiag({ event: "end-missed", how: how, rk: isLent(t) ? "lent" : t.ratingKey, pos: s.pos.toFixed(1), dur: isFinite(s.dur) ? s.dur.toFixed(1) : String(s.dur),
    len: s.len.toFixed(1), ready: audio.readyState, net: audio.networkState, mp3: P.triedMp3 ? 1 : 0 });
  songEnded();
}, 1000);
// The TV plays <audio> with its own media player, which fetches the song without this
// page's sign-in cookie, so song addresses carry a stream key (app.py /api/streamkey),
// fetched on start and renewed hourly (each lasts 12 hours). (Audit 11 Dec, L30: a fetch that fails is tried again
// a minute later, not an hour; coming back to the app looks too (a TV asleep for over 12 hours); and a song that
// won't load is tried once more with a new key (audio "error" below), as an <audio> can't say it was a 401.)
// force: a new one even if this one has hours left.
var SK = { key: "", exp: 0 }, skRetry = 0;
function streamKey(force) {
  if (!W.auth) return Promise.resolve("");
  if (!force && SK.key && SK.exp * 1000 - Date.now() > 2 * 3600 * 1000) return Promise.resolve(SK.key);
  return api("/api/streamkey").then(function (r) { clearTimeout(skRetry); skRetry = 0; SK = { key: r.key, exp: r.exp }; return r.key; },
    function () { clearTimeout(skRetry); skRetry = S.me ? setTimeout(function () { skRetry = 0; streamKey(); }, 60000) : 0; return SK.key; });
}
setInterval(function () { streamKey(); }, 3600 * 1000);
function streamUrl(rk, mp3) {
  var q = [];
  if (mp3) q.push("fmt=mp3");
  if (SK.key) q.push("k=" + encodeURIComponent(SK.key));
  return "/api/stream/" + rk + (q.length ? "?" + q.join("&") : "");
}
// a track the TV can't play: once more as MP3 (Plex converts it), else on to the next.
// Unless StormAmp itself can't play anything yet (restarting, or reading the library after
// starting): then the same song, from where it was, once it can (like player.js holdSong)
function tvServerWait(done) {
  fetch("/api/status", { cache: "no-store", credentials: "same-origin" }).then(function (r) {
    if (!r.ok) return done(r.status >= 500 ? "down" : null);
    return r.json().then(function (s) { done(s.loading && !s.tracks ? "loading" : null); });
  }).catch(function () { done("down"); });
}
var tvHold = null;
function tvHoldSong(t, at, why) {
  if (tvHold && tvHold.t === t) return;
  tvHold = { t: t, since: Date.now() };
  toast(why === "loading" ? "StormAmp is reading the library: “" + t.title + "” plays once that's done" : "Can't reach StormAmp: trying “" + t.title + "” again", 6000);
  function again() {
    if (!tvHold || tvHold.t !== t) return;
    if (cur() !== t || !audio.error) { tvHold = null; return; }
    tvServerWait(function (w) {
      if (!tvHold || tvHold.t !== t || cur() !== t || !audio.error) return;
      if (!w) { tvHold = null; P.load(true, at); return; }
      if (Date.now() - tvHold.since > 5 * 60000) { tvHold = null; toast("Can't reach StormAmp, so the player has stopped", 8000); return; }
      setTimeout(again, 3000);
    });
  }
  setTimeout(again, 3000);
}
audio.addEventListener("error", function () {
  var t = cur(); if (!t || !audio.getAttribute("src")) return;
  var src = audio.getAttribute("src"), at = audio.currentTime || 0;
  if (isLent(t)) {
    clearTimeout(lentTimer); lentTimer = null;
    if (lentNext(t)) return;                         // (straight from the phone failed: the server's copy, if allowed)
    if (src.charAt(0) !== "/") return tvFailed(t);   // (the phone's own address: nothing of StormAmp's to wait for)
  }
  tvServerWait(function (why) {
    if (cur() !== t || audio.getAttribute("src") !== src) return;
    if (why) return tvHoldSong(t, at, why);
    // (L30: the key may have run out - a TV asleep for hours - or the server restarted with new keys: once for this
    // song, a new key and the same song from where it was; only a key that changed is worth it. Once a song, not once
    // a play: a file broken at 2:10 played, failed and came round again for ever. Cleared in P.load, another song loaded)
    if (W.auth && !isLent(t) && P.keyTried !== t) {
      P.keyTried = t;
      var old = SK.key;
      return streamKey(true).then(function (k) {
        if (cur() !== t || audio.getAttribute("src") !== src) return;
        if (k && k !== old) P.load(true, at); else tvFailed(t);
      });
    }
    tvFailed(t);
  });
});
function tvFailed(t) {
  if (!P.triedMp3 && !isLent(t)) {                   // (a lent song isn't Plex's to convert)
    P.triedMp3 = true;
    audio.src = streamUrl(t.ratingKey, true);
    audio.play().catch(function () {});
    return;
  }
  P.fails++;
  if (P.fails >= 5) { toast("Can't play these tracks: is StormAmp reachable?", 6000); P.fails = 0; return; }
  toast("Couldn't play “" + t.title + "”: skipping it");
  // (audit 11 Dec, L25: only if it's still this song: Next, or a queue sent from the phone, in the 1.2 s had its new song skipped too)
  var id = P.playId;
  setTimeout(function () { if (cur() === t && P.playId === id) P.next(true); }, 1200);
}
["play", "pause", "playing"].forEach(function (ev) { audio.addEventListener(ev, function () { P.fails = ev === "playing" ? 0 : P.fails; renderPlaying(); reportSoon(); }); });
// (Android TV: the screen's kept on while it plays, so the screensaver doesn't come on, hide the
// app and with it pause the music; it can come on again once it's stopped)
if (APP && APP.tvAwake) ["play", "pause", "ended", "emptied"].forEach(function (ev) {
  audio.addEventListener(ev, function () { try { APP.tvAwake(!audio.paused); } catch (e) { /* */ } });
});
audio.addEventListener("timeupdate", function () { renderProgress(); savePosSoon(); });
audio.addEventListener("seeked", function () { remoteChanged(); });

// the queue survives the app closing (paused where it was), each person their own
var queueKey = function () { return "tv.queue." + S.me; };
function saveQueue() {
  try {
    if (!S.me) return;
    if (P.queue.length > 3000) return localStorage.removeItem(queueKey());
    var fill = P.base && P.base.length <= 3000;    // (the list it fills from, too: queuefill.js)
    localStorage.setItem(queueKey(), JSON.stringify({ queue: P.queue, i: P.i, from: P.from, orig: P.orig && P.orig.length <= 3000 ? P.orig : null, at: audio.currentTime || 0,
      base: fill ? P.base : null, fill: fill ? P.fill : null, passAt: fill ? P.passAt : null, radioAt: fill ? P.radioAt : null, shuf: P.shuf || null }));
  } catch (e) { /* (too big for the TV's storage: just not kept) */ }
  savePos();                                         // (the place in it as well, so the two agree)
}
// ...and while it plays, every 5 s just the place in the song, a few bytes under its own key - not the whole queue
// and the list it fills from again (audit 2026-11-27); restoreQueue takes it when it's the same song
var posKey = function () { return "tv.pos." + S.me; };
function savePos() {
  try { var t = cur(); if (S.me && t) localStorage.setItem(posKey(), JSON.stringify({ rk: String(t.ratingKey), at: audio.currentTime || 0 })); } catch (e) { /* */ }
}
var posTimer = null;
function savePosSoon() { if (!posTimer) posTimer = setTimeout(function () { posTimer = null; savePos(); }, 5000); }
function restoreQueue() {
  try {
    var q = JSON.parse(localStorage.getItem(queueKey()) || "null");
    if (!q && localStorage.getItem("tv.queue")) {   // (from before each person had their own)
      q = JSON.parse(localStorage.getItem("tv.queue"));
      localStorage.removeItem("tv.queue");
    }
    if (!q || !q.queue || !q.queue.length) return;
    P.queue = q.queue; P.i = Math.max(0, Math.min(q.i || 0, q.queue.length - 1)); P.from = q.from || ""; P.orig = q.orig || null;
    // (the list it fills from; else, from its songs: tvAdopt)
    var ok = q.base && q.base.length && q.fill && q.fill.order;
    P.base = ok ? q.base : null; P.fill = ok ? q.fill : null; P.passAt = ok && q.passAt ? q.passAt : []; P.radioAt = ok ? q.radioAt : null; P.ords = null;
    P.shuf = typeof q.shuf === "string" ? q.shuf : null;
    P.resumeAt = q.at || 0;
    var p = null; try { p = JSON.parse(localStorage.getItem(posKey()) || "null"); } catch (e) { /* */ }
    var t = P.queue[P.i];
    if (p && t && p.rk === String(t.ratingKey) && p.at > 0) P.resumeAt = p.at;
    renderTrack();
  } catch (e) { /* (nothing kept) */ }
}

// ---------------------------------------------------------------- telling Plex
// Like the other StormAmp players: "playing" every 10 s and after each change, "paused",
// and "stopped" before the next track, so Plex shows it under Now Playing and counts plays.
var deviceId = (function () {
  try {
    var id = localStorage.getItem("tv.device");
    if (!id) { id = "tv-" + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem("tv.device", id); }
    return id;
  } catch (e) { return "tv-unsaved-" + Math.random().toString(36).slice(2); }
})();
var reported = null, reportTimer = null, heartbeat = null;
function post(t, state, ms) {
  if (!t || !t.duration || isLent(t) || t.local) return Promise.resolve(false);   // (a phone's song: never told to Plex)
  return fetch("/api/timeline", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-PPE": "1" },
    body: JSON.stringify({ ratingKey: String(t.ratingKey), state: state, time: Math.max(0, Math.min(Math.round(ms), t.duration)), duration: t.duration,
      device: deviceId, name: APP ? "StormAmp on Android TV" : "StormAmp on Samsung TV", platform: APP ? "Android TV" : "Tizen" }) }).then(function (r) { return r.ok; }, function () { return false; });
}
function reportNow() {
  clearTimeout(reportTimer); reportTimer = null;
  var t = cur();
  if (!t || !audio.getAttribute("src")) return;
  var playing = !audio.paused;
  post(t, playing ? "playing" : "paused", audio.currentTime * 1000);
  reported = { t: t, at: audio.currentTime * 1000, play: P.playId };
  clearInterval(heartbeat);
  heartbeat = playing ? setInterval(reportNow, 10000) : null;
}
function reportSoon() { clearTimeout(reportTimer); reportTimer = setTimeout(reportNow, 400); }
function reportStopped() {
  clearTimeout(reportTimer); clearInterval(heartbeat); reportTimer = heartbeat = null;
  if (reported) post(reported.t, "stopped", reported.at);
  reported = null;
}
addEventListener("pagehide", function () { reportStopped(); saveQueue(); });

// ---------------------------------------------------------------- now playing
$("#npShuffle").innerHTML = ICON.shuffle;
$("#npPrev").innerHTML = ICON.prev;
$("#npNext").innerHTML = ICON.next;
$("#npPlay").innerHTML = ICON.play;
$("#npRepeat").innerHTML = ICON.repeat;
$("#npPlay").onclick = function () { P.toggle(); };
$("#npPrev").onclick = function () { P.prev(); };
$("#npNext").onclick = function () { P.next(); };
$("#npShuffle").onclick = function () { P.toggleShuffle(); };
$("#npRepeat").onclick = function () { P.cycleRepeat(); };
$("#mini").onclick = function () { openNp(); };
function openNp() {
  if (!cur()) return;
  if (S.screen !== "np") show("np");
  renderTrack();
  focusEl($("#npPlay"));
}
function renderTrack() {
  remoteChanged();
  var t = cur();
  renderMini();
  if (!t) return;
  var art = albumArt(t.albumKey, 480);
  $("#npArt").src = art; $("#npArt").style.visibility = art ? "" : "hidden";
  $("#npBg").style.backgroundImage = art ? "url('" + art + "')" : "";
  $("#npTitle").textContent = t.title || "";
  $("#npArtist").textContent = t.artist || "";
  $("#npAlbum").textContent = (t.album || "") + (t.year ? " · " + t.year : "");
  renderFrom();
  $("#npDur").textContent = fmt(t.duration);
  renderModes(); renderPlaying(); renderProgress(); renderNext(); markPlaying();
}
// "Playing from …" goes back there (OK on it): the playlist of that name, or the song's album
var fromSource = function () {
  if (!P.from) return null;
  var p = S.playlists.filter(function (x) { return x.title === P.from; })[0];
  if (p) return { pl: p.id };
  var t = cur();
  return t && t.albumKey && t.album === P.from ? { album: t.albumKey } : null;
};
function renderFrom() {
  var html = isLent(cur()) ? "From Your Phone" : !P.from ? "" : fromSource() ? '<button class="f np-src">Playing from ' + esc(P.from) + "</button>" : esc("Playing from " + P.from);
  if (html !== fromShown) $("#npFrom").innerHTML = fromShown = html;   // (unchanged: it keeps the focus)
}
var fromShown = null;
$("#npFrom").onclick = function () {
  var s = fromSource(); if (!s) return;
  if (s.pl) openPlaylist(s.pl); else openAlbum(s.album);
};
function renderNext() {
  var n = P.repeat === "one" ? null : P.queue[P.i + 1] || (P.repeat === "all" ? P.queue[0] : null);
  $("#npNext2").textContent = n ? "Next: " + n.title + " · " + n.artist : "";
}
function renderModes() {
  remoteChanged();
  $("#npShuffle").classList.toggle("on", P.shuffle);
  $("#npRepeat").classList.toggle("on", P.repeat !== "off");
  $("#npRepeat").innerHTML = ICON.repeat + (P.repeat === "one" ? '<span class="one">1</span>' : "");
  $("#npShuffle").title = "Shuffle: " + (P.shuffle ? "on" : "off");
  $("#npRepeat").title = { off: "Repeat: off", all: "Repeat: all", one: "Repeat: this track" }[P.repeat];
}
function renderPlaying() {
  remoteChanged();
  var playing = !audio.paused;
  $("#npPlay").innerHTML = playing ? ICON.pause : ICON.play;
  $("#miniState").textContent = playing ? "▶" : "❚❚";
}
function renderProgress() {
  var t = cur(); if (!t) return;
  var dur = audio.duration && isFinite(audio.duration) ? audio.duration * 1000 : t.duration || 0;
  var at = audio.getAttribute("src") ? audio.currentTime * 1000 : (P.resumeAt || 0) * 1000;
  var pct = dur ? Math.min(100, at / dur * 100) + "%" : "0";
  $("#npBar").style.width = pct; $("#miniBar").style.width = pct;
  $("#npAt").textContent = fmt(at);
}
function renderMini() {
  var t = cur(), m = $("#mini");
  m.hidden = !t || S.screen === "np" || S.screen === "signin" || S.screen === "who";
  if (!t) return;
  $("#miniArt").src = albumArt(t.albumKey, 120);
  $("#miniTitle").textContent = t.title || "";
  $("#miniArtist").textContent = (t.artist || "") + (P.from ? " · " + P.from : "");
  renderQuick();
}
function markPlaying() {
  var t = cur(), rk = t ? String(t.ratingKey) : "";
  [].forEach.call(document.querySelectorAll(".trk[data-rk]"), function (r) { r.classList.toggle("playing", r.getAttribute("data-rk") === rk); });
}

// ---------------------------------------------------------------- home
// (tvAccent, the TV in this person's accent colour: tvaccent.js, loaded first for the splash)
function loadHome() {
  return Promise.all([
    api("/api/playlists"),
    api("/api/prefs").catch(function () { return { pins: [], favourite: null }; }),
  ]).then(function (r) {
    S.playlists = r[0]; S.pins = r[1].pins || []; S.fav = r[1].favourite || null; S.shuf = r[1].shuffle || {};
    prefsAt = Date.now();
    // the visualisers as this person has them (their settings, and their accent colour for
    // the ones in it), as on their phone and computer
    if (typeof VizCfg !== "undefined" && r[1].viz) VizCfg.take(r[1].viz);
    // (the TVs' own colour, if the person gave them one: Settings › Look › Accent colour › Use It On, auth.py accentApps)
    tvAccentFrom(r[1]);
    if (tvLid) api("/api/tvlook/set", { id: tvLid }).catch(function () { /* (an older StormAmp: the launch screen stays orange) */ });
    renderHome();
  });
}
// The person's ★ Favourite and Shuffle Settings read again (17 Dec 2026, the user: a Favourite Song taken out of a
// playlist's Shuffle Settings still came first on the TV. It read them once, when it started, and a TV runs for days).
// Before each shuffled start (unless read in the last maxAge ms), on coming back to the app, and every 5 minutes, so
// each time round a Repeat queue goes, and the ★, go by them as they are now. waitMs: as last read if no answer by
// then (and if StormAmp can't be reached at all). Pins and the rest of the home screen: as loadHome left them.
var prefsAt = 0, prefsGo = null, tvAccWas;
// the colour the TVs take: their own, if the person gave them one (Settings › Look › Accent colour › Use It On:
// auth.py accentApps), or the one for all their apps. Changed on their phone: here at the next read (28 Dec 2026)
function tvAccentFrom(p) {
  var aa = p.accentApps || {}, acc = aa.hasOwnProperty("tv") ? (aa.tv === "own" ? null : aa.tv) : p.accent;
  if (acc === tvAccWas) return;
  tvAccWas = acc;
  if (window.TvViz) TvViz.accent(acc);
  tvAccent(acc);
}
function freshPrefs(maxAge, waitMs) {
  if (!S.me) return Promise.resolve();
  if (maxAge && Date.now() - prefsAt < maxAge) return Promise.resolve();
  if (!prefsGo) prefsGo = api("/api/prefs").then(function (p) {
    prefsGo = null; prefsAt = Date.now();
    var fav = p.favourite || null, was = S.fav;
    S.shuf = p.shuffle || {}; S.fav = fav;
    tvAccentFrom(p);
    if (String(fav) !== String(was)) renderQuick();
  }, function () { prefsGo = null; });
  if (!waitMs) return prefsGo;
  return new Promise(function (ok) { var t = setTimeout(ok, waitMs); prefsGo.then(function () { clearTimeout(t); ok(); }); });
}
setInterval(function () { if (!document.hidden) freshPrefs(); }, 5 * 60 * 1000);
var byId = function (id) { return S.playlists.filter(function (p) { return String(p.id) === String(id); })[0]; };
function plTile(p) {
  return '<button class="f tile" data-pl="' + esc(p.id) + '">' + tileArt(posterArt(p, 240)) +
    '<div class="t">' + esc(p.title) + '</div><div class="s">' + (p.smart ? "Smart · " : "") + plural(p.count || 0, "track") + "</div></button>";
}
function renderQuick() {
  if (!$("#quick")) return;
  var fav = S.fav && byId(S.fav), t = cur(), html = "";
  if (fav) html += '<button class="f wide fav" id="playFav">' + '<div class="art">' + (posterArt(fav, 240) ? '<img alt="" src="' + esc(posterArt(fav, 240)) + '">' : "") +
    '<span class="star">★</span></div><div class="txt"><div class="k">★ Favourite</div><div class="t">' + esc(fav.title) +
    '</div><div class="s">Shuffled from a random track, repeating</div></div></button>';
  if (t) html += '<button class="f wide" id="openNp"><div class="art"><img alt="" src="' + esc(albumArt(t.albumKey, 240)) + '"></div><div class="txt"><div class="k">' +
    (audio.paused ? "Paused" : "Now playing") + '</div><div class="t">' + esc(t.title) + '</div><div class="s">' + esc(t.artist) + (P.from ? " · " + esc(P.from) : "") + "</div></div></button>";
  if (!fav) html += '<div class="wide muted" style="background:none">No favourite yet: open a playlist and choose ☆ Favourite.</div>';
  var had = document.activeElement && document.activeElement.id;
  $("#quick").innerHTML = html;
  if (had === "playFav" || had === "openNp") { var el = document.getElementById(had); if (el) el.focus(); }
  var pf = $("#playFav"); if (pf) pf.onclick = playFavourite;
  var on = $("#openNp"); if (on) on.onclick = openNp;
}
function renderHome() {
  renderQuick();
  var pinned = S.pins.map(byId).filter(Boolean);
  $("#pinnedHead").hidden = !pinned.length;
  $("#pinned").innerHTML = pinned.map(plTile).join("");
  var reg = S.playlists.filter(function (p) { return !p.smart; }).sort(function (a, b) { return a.title.localeCompare(b.title); });
  var smart = S.playlists.filter(function (p) { return p.smart; });
  $("#playlists").innerHTML = reg.concat(smart).map(plTile).join("");
  lazy($("#home"));
}
$("#home").addEventListener("click", function (ev) {
  var b = ev.target.closest("[data-pl]");
  if (b) openPlaylist(b.getAttribute("data-pl"));
});
function playFavourite() {
  toast("Loading your favourite…", 20000);
  freshPrefs(5000, 2500).then(function () {        // (the ★ and its Shuffle Settings as they are now, set elsewhere too)
    if (!S.fav) { toast("No favourite yet: open a playlist and choose ☆ Favourite"); throw null; }
    return api("/api/playlists/" + S.fav);
  }).then(function (d) {
    var tracks = d.items.filter(function (t) { return !t.extOnly; });
    $("#toast").hidden = true;
    if (favBump(d.playlist.title, tracks)) return;
    P.startShuffled(String(S.fav), tracks, d.playlist.title, { repeat: "all" });
  }).catch(function (e) { if (e) toast("Couldn't load your favourite: " + e.message, 6000); });
}
// ★ with the favourite already playing and its Shuffle Settings have a Favourite Song or Artist (22 Nov
// 2026, the user): it isn't started again; the Favourite Song goes to now playing, the rest pushed down,
// then one of the Favourite Artist's (ShuffleRule.bump), straight away (the phones and computers ask
// first). With neither set, ★ starts it again as it always has. True: dealt with here.
function favBump(title, tracks) {
  var s = (S.shuf || {})[String(S.fav)] || null;
  if (!s || !(s.song || s.artist) || !cur() || P.from !== title) return false;
  var keys = {}, was = P.base && P.base.length ? P.base : P.orig || P.queue, k;   // (the list: the queue goes round more than once)
  for (k = 0; k < tracks.length; k++) keys[String(tracks[k].ratingKey)] = 1;
  if (was.length !== tracks.length) return false;
  for (k = 0; k < was.length; k++) if (!keys[String(was[k].ratingKey)]) return false;
  if (!P.shuffle) P.toggleShuffle();
  P.repeat = "all"; saveMode(); renderModes();
  var b = ShuffleRule.bump(P.queue, P.i, s), q = P.queue;
  if (!b) {
    if (audio.paused) P.play();
    toast("★ " + title + " is already playing, shuffled and repeating");
    return true;
  }
  var change = b.order[b.at] !== P.i;
  P.queue = b.order.map(function (x) { return q[x]; }); P.i = b.at;
  if (change) P.load(true); else { if (audio.paused) P.play(); saveQueue(); }
  renderNext();
  toast("★ " + title + ": “" + cur().title + "” " + (change ? "playing now" : "carries on") + ", shuffled and repeating");
  return true;
}

// ---------------------------------------------------------------- a playlist or an album
var PAGE = 200;   // tracks shown at a time (a 60,000-track playlist would stall the TV)
function openList(l) {
  renderList(l, 0);
  show("list");
  scroller("list").scrollTop = 0;
  focusEl($("#listPlay"));
}
// the list screen made for l, its songs shown a page at a time up to upTo (Back to it: as far as it was)
function renderList(l, upTo) {
  S.list = l;
  S.list.shown = 0;
  $("#listKind").textContent = l.kind === "album" ? "Album" + (l.artist ? " · " + l.artist : "") : l.kind === "top" ? l.artist || "" : l.smart ? "Smart playlist" : "Playlist";
  $("#listTitle").textContent = l.title;
  var total = l.tracks.reduce(function (s, t) { return s + (t.duration || 0); }, 0);
  $("#listMeta").textContent = plural(l.tracks.length, "track") + " · " + fmt(total) + (l.year ? " · " + l.year : "");
  $("#listArt").src = l.art || ""; $("#listArt").style.visibility = l.art ? "" : "hidden";
  $("#listTracks").innerHTML = "";
  renderFavBtn();
  moreTracks();
  while (l.shown < Math.min(upTo || 0, l.tracks.length)) moreTracks();
}
function moreTracks() {
  var l = S.list, from = l.shown, to = Math.min(l.tracks.length, from + PAGE);
  var old = $("#listTracks .more"); if (old) old.remove();
  var html = "";
  for (var i = from; i < to; i++) {
    var t = l.tracks[i];
    html += '<button class="f trk" data-i="' + i + '" data-rk="' + esc(t.ratingKey) + '"><span class="n">' + (l.kind === "album" && t.track ? t.track : i + 1) +
      '</span>' + (l.kind === "album" ? "" : trkArt(t)) + '<span class="tt"><div>' + esc(t.title) + '</div><div class="a">' + esc(t.artist) + (l.kind === "album" ? "" : " · " + esc(t.album)) +
      '</div></span><span class="d">' + fmt(t.duration) + "</span></button>";
  }
  if (to < l.tracks.length) html += '<button class="f trk more" data-more="1">Show More (' + (l.tracks.length - to).toLocaleString() + " more)</button>";
  $("#listTracks").insertAdjacentHTML("beforeend", html);
  lazy($("#listTracks"));
  l.shown = to;
  markPlaying();
}
$("#listTracks").addEventListener("click", function (ev) {
  var b = ev.target.closest(".trk"); if (!b) return;
  if (b.getAttribute("data-more")) {
    var i = S.list.shown;
    moreTracks();
    return focusEl(document.querySelector('.trk[data-i="' + i + '"]'));
  }
  P.start(S.list.tracks, +b.getAttribute("data-i"), S.list.title, { shuffle: false });
});
$("#listPlay").onclick = function () { P.start(S.list.tracks, 0, S.list.title, { shuffle: false }); };
$("#listShuffle").onclick = function () {
  if (S.list.kind === "playlist") return P.startShuffled(String(S.list.id), S.list.tracks, S.list.title, {});   // (its Shuffle Settings)
  P.start(S.list.tracks, Math.floor(Math.random() * S.list.tracks.length), S.list.title, { shuffle: true });
};
function renderFavBtn() {
  var l = S.list, b = $("#listFav");
  b.hidden = !l || l.kind !== "playlist";
  if (b.hidden) return;
  var on = String(l.id) === String(S.fav);
  b.textContent = on ? "★ Favourite" : "☆ Favourite";
  b.classList.toggle("is-fav", on);
}
$("#listFav").onclick = function () {
  var id = String(S.list.id), on = id === String(S.fav);
  api("/api/prefs", { favourite: on ? null : id }).then(function (r) {
    S.fav = r.favourite || null;
    renderFavBtn(); renderQuick();
    toast(S.fav ? "“" + S.list.title + "” is your favourite: it's first on Home" : "No favourite now");
  }).catch(function (e) { toast("Couldn't change the favourite: " + e.message); });
};
function openPlaylist(id) {
  var p = byId(id);
  toast("Loading " + (p ? p.title : "playlist") + "…", 30000);
  api("/api/playlists/" + id).then(function (d) {
    $("#toast").hidden = true;
    openList({ kind: "playlist", id: id, title: d.playlist.title, smart: d.playlist.smart, art: posterArt(p || { id: id, thumb: d.playlist.thumb }, 480),
      tracks: d.items.filter(function (t) { return !t.extOnly; }) });
  }).catch(function (e) { toast("Couldn't open the playlist: " + e.message, 6000); });
}

// ---------------------------------------------------------------- library
function loadArtists() {
  if (S.artists) return;
  $("#artists").innerHTML = '<div class="muted">Loading…</div>';
  api("/api/browse/artists").then(function (a) {
    S.artists = a;
    $("#artists").innerHTML = a.map(function (x) {
      return '<button class="f tile" data-artist="' + esc(x.key) + '">' + tileArt(thumbArt(x.thumb, 240), esc((x.title || "?").charAt(0))) +
        '<div class="t">' + esc(x.title) + '</div><div class="s">' + plural(x.albums, "album") + "</div></button>";
    }).join("");
    lazy($("#library"));
    if (S.screen === "library" && !document.activeElement.closest("#library")) focusFirst();
  }).catch(function (e) { $("#artists").innerHTML = '<div class="muted">Couldn\'t load the library: ' + esc(e.message) + "</div>"; });
}
$("#library").addEventListener("click", function (ev) {
  var b = ev.target.closest("[data-artist]");
  if (b) openArtist(b.getAttribute("data-artist"));
});
function openArtist(key) {
  api("/api/browse/artist/" + key).then(function (d) {
    $("#artistTitle").textContent = d.artist.title;
    AF.key = key; AF.name = d.artist.title;
    $("#artistQ").placeholder = "Search only " + d.artist.title;
    artistReset();
    $("#artistSections").innerHTML = d.sections.map(function (s) {
      return "<h2>" + esc(s.name) + '</h2><div class="grid">' + s.albums.map(function (a) {
        return '<button class="f tile" data-album="' + esc(a.key) + '">' + tileArt(albumArt(a.key, 240)) + '<div class="t">' + esc(a.title) +
          '</div><div class="s">' + (a.year || "") + (a.year ? " · " : "") + plural(a.tracks, "track") + "</div></button>";
      }).join("") + "</div>";
    }).join("");
    lazy($("#artist"));
    show("artist");
    scroller("artist").scrollTop = 0;
    focusFirst();
    topTracks(key, d.artist.title);
  }).catch(function (e) { toast("Couldn't open the artist: " + e.message); });
}
// The search box on their page (2026-12-27, as the app's artist pages have): only their music, as you type (app.py
// /api/browse/artist/<key>/find). With words in it, what's found is shown in place of their albums; Back brings those
// back, and Back again leaves the page. OK on a song plays it, then the rest of the songs found, as Search does.
var AF = { key: null, name: "", timer: null, seq: 0, found: null, waiting: false, go: false };
var artistWords = function () { return $("#artistQ").value.trim(); };
function artistReset() {
  clearTimeout(AF.timer); AF.seq++; AF.found = null; AF.waiting = AF.go = false;
  $("#artistQ").value = "";
  artistDraw();
}
function artistAll() { artistReset(); scroller("artist").scrollTop = 0; focusFirst(); }
$("#artistQ").addEventListener("input", function () {
  clearTimeout(AF.timer); AF.go = false;
  AF.waiting = artistWords().length > 1;
  AF.timer = setTimeout(artistSearch, 450);
});
$("#artistQ").addEventListener("blur", function () { $("#artistQ").removeAttribute("data-done"); });
function artistSearch() {
  var q = artistWords(), seq = ++AF.seq;
  clearTimeout(AF.timer);
  if (q.length < 2) { AF.found = null; AF.waiting = false; return artistDraw(q ? "Type at least two letters." : ""); }
  AF.waiting = true;
  $("#artistNote").textContent = "Searching…"; $("#artistNote").hidden = false;
  api("/api/browse/artist/" + AF.key + "/find?q=" + encodeURIComponent(q)).then(function (d) {
    if (seq !== AF.seq) return;           // (a newer search, or another artist)
    AF.found = d; AF.waiting = false;
    var none = !d.albums.length && !d.tracks.length;
    artistDraw(none ? "Nothing of theirs in your library matches “" + q + "”." : "Press Back for all their music.");
    var here = document.activeElement;
    if (AF.go && S.screen === "artist" && (here === $("#artistQ") || !visible(here))) focusFirstResult();   // (not if they've moved on)
    AF.go = false;
  }).catch(function (e) {
    if (seq !== AF.seq) return;
    AF.found = null; AF.waiting = AF.go = false;
    artistDraw("Couldn't search: " + e.message);
    if (S.screen === "artist" && !visible(document.activeElement)) focusEl($("#artistQ"));
  });
}
function artistDraw(note) {
  var d = AF.found;
  $("#artistFound").innerHTML = d ? foundAlbums(d.albums, d.totals[0]) + foundSongs(d.tracks, d.totals[1]) : "";
  $("#artistFound").hidden = !d; $("#artistSections").hidden = !!d;
  $("#artistNote").textContent = note || ""; $("#artistNote").hidden = !note;
  lazy($("#artistFound"));
  markPlaying();
}
// Top Tracks (2026-12-12: app.py artist_top): the library's songs of the artist's list, as a tile above their
// albums that opens them as a list. Tidal's own aren't here: the TV plays the library only.
S.topFor = null;
function topTracks(key, name) {
  S.topFor = key;
  api("/api/browse/artist/" + key + "/top").then(function (d) {
    var tracks = (d.items || []).filter(function (x) { return x.lib; }).map(function (x) { return x.lib; });
    if (S.topFor !== key || !tracks.length || $("#artistSections [data-top-tracks]")) return;
    S.topList = { kind: "top", id: "top-" + key, title: "Top Tracks", artist: name, art: albumArt(tracks[0].albumKey, 480), tracks: tracks };
    $("#artistSections").insertAdjacentHTML("afterbegin", '<h2>Top Tracks</h2><div class="grid"><button class="f tile" data-top-tracks="1">' +
      tileArt(albumArt(tracks[0].albumKey, 240)) + '<div class="t">Top Tracks</div><div class="s">' + plural(tracks.length, "song") + "</div></button></div>");
    lazy($("#artist"));
  }).catch(function () { /* (no list: just their albums) */ });
}
$("#artist").addEventListener("click", function (ev) {
  if (ev.target.closest("[data-top-tracks]") && S.topList) return openList(S.topList);
  var b = ev.target.closest("[data-album]");
  if (b) return openAlbum(b.getAttribute("data-album"));
  b = ev.target.closest("[data-song]");
  if (b && AF.found) P.start(AF.found.tracks, +b.getAttribute("data-song"), "Search: " + artistWords(), { shuffle: false });
});
function openAlbum(key) {
  api("/api/browse/album/" + key).then(function (d) {
    openList({ kind: "album", id: key, title: d.album.title, artist: d.album.artist, year: d.album.year, art: albumArt(key, 480), tracks: d.tracks });
  }).catch(function (e) { toast("Couldn't open the album: " + e.message); });
}

// ---------------------------------------------------------------- search
// The Plex library only (artists, albums, songs: app.py /api/browse/search), as you type.
// OK on a song plays it, then the rest of the songs found.
var searchTimer = null, searchSeq = 0;
S.found = null;
$("#searchQ").addEventListener("input", function () {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 450);
});
$("#searchQ").addEventListener("blur", function () { $("#searchQ").removeAttribute("data-done"); });
function runSearch() {
  var q = $("#searchQ").value.trim(), seq = ++searchSeq;
  if (q.length < 2) {
    $("#searchResults").innerHTML = ""; S.found = null;
    $("#searchNote").textContent = "Type at least two letters.";
    return;
  }
  $("#searchNote").textContent = "Searching…";
  api("/api/browse/search?q=" + encodeURIComponent(q)).then(function (d) {
    if (seq !== searchSeq) return;        // (a newer search is on its way)
    S.found = d;
    renderSearch(q);
  }).catch(function (e) { if (seq === searchSeq) $("#searchNote").textContent = "Couldn't search: " + e.message; });
}
// (a search's albums and songs: Search's, and an artist's page's)
var foundCount = function (shown, total) { return total > shown ? " (first " + shown + " of " + total.toLocaleString() + ")" : " (" + total + ")"; };
function foundAlbums(albums, total) {
  return !albums.length ? "" : "<h2>Albums" + foundCount(albums.length, total) + '</h2><div class="grid">' + albums.map(function (a) {
    return '<button class="f tile" data-album="' + esc(a.key) + '">' + tileArt(albumArt(a.key, 240)) + '<div class="t">' + esc(a.title) +
      '</div><div class="s">' + esc(a.artist || "") + (a.year ? " · " + a.year : "") + "</div></button>";
  }).join("") + "</div>";
}
function foundSongs(tracks, total) {
  return !tracks.length ? "" : "<h2>Songs" + foundCount(tracks.length, total) + '</h2><div class="tracks">' + tracks.map(function (t, i) {
    return '<button class="f trk" data-song="' + i + '" data-rk="' + esc(t.ratingKey) + '"><span class="n">' + (i + 1) +
      '</span>' + trkArt(t) + '<span class="tt"><div>' + esc(t.title) + '</div><div class="a">' + esc(t.artist) + " · " + esc(t.album) +
      '</div></span><span class="d">' + fmt(t.duration) + "</span></button>";
  }).join("") + "</div>";
}
function renderSearch(q) {
  var d = S.found, tot = d.totals || [0, 0, 0];
  var html = "";
  if (d.artists.length) html += "<h2>Artists" + foundCount(d.artists.length, tot[0]) + '</h2><div class="grid artists">' + d.artists.map(function (x) {
    return '<button class="f tile" data-artist="' + esc(x.key) + '">' + tileArt(thumbArt(x.thumb, 240), esc((x.title || "?").charAt(0))) +
      '<div class="t">' + esc(x.title) + '</div><div class="s">' + plural(x.albums, "album") + "</div></button>";
  }).join("") + "</div>";
  html += foundAlbums(d.albums, tot[1]) + foundSongs(d.tracks, tot[2]);
  $("#searchResults").innerHTML = html;
  $("#searchNote").textContent = html ? "" : "Nothing in your library matches “" + q + "”.";
  lazy($("#search"));
  markPlaying();
}
function focusFirstResult() {
  if (S.screen === "artist") {
    if (AF.waiting) { AF.go = true; artistSearch(); return focusEl($("#artistQ")); }   // (Done, or ↓, before it's searched: there once it has)
    var at = [].filter.call(document.querySelectorAll("#artistFound .f, #artistSections .f"), visible)[0];
    return focusEl(at || $("#artistQ"));
  }
  var first = [].filter.call(document.querySelectorAll("#searchResults .f"), visible)[0];
  if (first) focusEl(first); else focusEl($("#searchQ"));
}
$("#searchResults").addEventListener("click", function (ev) {
  var b = ev.target.closest("[data-artist], [data-album], [data-song]"); if (!b) return;
  if (b.getAttribute("data-artist")) return openArtist(b.getAttribute("data-artist"));
  if (b.getAttribute("data-album")) return openAlbum(b.getAttribute("data-album"));
  P.start(S.found.tracks, +b.getAttribute("data-song"), "Search: " + $("#searchQ").value.trim(), { shuffle: false });
});

// ---------------------------------------------------------------- header
[].forEach.call(document.querySelectorAll(".tab"), function (t) {
  t.onclick = function () { goTop(t.getAttribute("data-tab")); };
});
function tick() {
  var d = new Date();
  $("#clock").textContent = d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
}
tick(); setInterval(tick, 10000);

// ---------------------------------------------------------------- signing in
// The TV shows a short code to type in at plex.tv/link on a phone (as Plexamp does); the
// server signs the TV in once that's done (app.py /api/plex/tvstart).
var signinTimer = null, signinUntil = 0;
function signIn(adding) {
  if (adding === true) { W.adding = true; show("signin"); }      // from Who's listening: Back goes back there
  else if (S.screen !== "signin") { S.stack = []; S.screen = null; show("signin"); }
  $("#signinBack").hidden = !W.adding;
  $("#newCode").hidden = true;
  $("#signinNote").textContent = "Getting a code…";
  api("/api/plex/tvstart", {}).then(function (r) {
    $("#code").textContent = r.code;
    $("#signinNote").textContent = "Waiting for you to sign in…";
    signinUntil = Date.now() + 14 * 60 * 1000;
    pollSignin();
  }).catch(function (e) { $("#signinNote").textContent = "Couldn't get a code: " + e.message; $("#newCode").hidden = false; focusEl($("#newCode")); });
}
function pollSignin() {
  clearTimeout(signinTimer);
  if (Date.now() > signinUntil) { $("#signinNote").textContent = "That code ran out."; $("#newCode").hidden = false; return focusEl($("#newCode")); }
  signinTimer = setTimeout(function () {
    api("/api/plex/finish", homeBody()).then(function (r) {
      if (r.pick) return homeShow(r.users, r.ask);              // (a Plex Home: Select User)
      ssSet("tv.chosen", "current");     // in as whoever just signed in (they join this TV's people)
      location.reload();
    }).catch(function (e) {
      if (S.screen !== "signin") return;                             // (gone back)
      if (e.status === 401 || !e.status) return pollSignin();      // not yet (or no connection for a moment)
      $("#signinNote").textContent = e.message;
      $("#newCode").hidden = false; focusEl($("#newCode"));
    });
  }, 4000);
}
$("#newCode").onclick = function () { signIn(); };

// ---------------------------------------------------------------- who's listening
// Like Plex's profiles: everyone who signs in on this TV stays signed in on it (app.py keeps
// each person's session in its own cookie), StormAmp opens as this TV's default person or
// asks, and the button by the clock switches. Each person has their own playlists, pins,
// favourite, plays and queue.
var W = { auth: false, profiles: [], current: null, max: 8, manage: false, armed: null, adding: false };
var lsGet = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
var lsSet = function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* */ } };
var ssGet = function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } };
var ssSet = function (k, v) { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { /* */ } };
var person = function (slot) { return W.profiles.filter(function (u) { return u.slot === slot; })[0]; };
var AV_COLOURS = ["#c2410c", "#0f766e", "#7c3aed", "#be185d", "#1d4ed8", "#4d7c0f", "#b45309", "#0e7490"];
function avatar(u, id) {
  var n = String(u.name || "?"), h = 0;
  for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) % 997;
  return '<span class="av"' + (id ? ' id="' + id + '"' : "") + ' style="background:' + AV_COLOURS[h % AV_COLOURS.length] + '">' +
    esc(n.charAt(0).toUpperCase()) + "</span>";
}
function loadProfiles() {
  return api("/api/profiles").then(function (r) {
    W.auth = r.authRequired; W.profiles = r.profiles || []; W.current = r.current; W.max = r.max || 8;
    var def = lsGet("tv.default");
    if (def && W.auth && !person(def)) lsSet("tv.default", null);   // (they were removed, or their sign-in ended)
    // (Switch User on Who's Listening: this TV came in by a Plex Home, app.js homePick's)
    return !W.auth ? r : api("/api/session").then(function (s) { W.plexHome = !!s.plexHome; return r; }, function () { return r; });
  });
}
function showWho(fromHeader) {
  W.manage = false; W.armed = null; W.home = false;
  if (fromHeader) show("who");
  else { S.stack = []; S.screen = null; show("who"); }
  renderWho();
  var at = W.current && document.querySelector('.person[data-slot="' + W.current + '"]');
  focusEl(at || $(".person"));
}
function renderWho() {
  if (W.home) return renderHomeUsers();
  var def = lsGet("tv.default") || "";
  $("#whoTitle").textContent = W.manage ? "Remove someone from this TV" : "Who's listening?";
  var html = W.profiles.map(function (u) {
    var sub = W.manage ? (W.armed === u.slot ? "Press OK again to remove" : "OK to remove")
      : u.slot === S.me ? "Listening now" : u.owner ? "Owner" : "";
    return '<button class="f person' + (W.manage ? " manage" : "") + '" data-slot="' + esc(u.slot) + '">' + avatar(u) +
      '<div class="n">' + esc(u.name) + '</div><div class="s">' + esc(sub) + "</div></button>";
  }).join("");
  if (!W.manage && W.profiles.length < W.max)
    html += '<button class="f person add" data-add="1"><span class="av">+</span><div class="n">Add Someone</div><div class="s">Sign In with Plex</div></button>';
  $("#people").innerHTML = html;
  $("#whoDefHead").hidden = $("#whoDefault").hidden = W.manage;
  $("#whoDefault").innerHTML = W.manage ? "" : ['<button class="f btn' + (def ? "" : " on") + '" data-def="">Ask Who\'s Listening</button>'].concat(
    W.profiles.map(function (u) {
      return '<button class="f btn' + (def === u.slot ? " on" : "") + '" data-def="' + esc(u.slot) + '">Open as ' + esc(u.name) + "</button>";
    })).join("");
  $("#whoManage").textContent = W.manage ? "Done" : "Remove Someone…";
  $("#whoManage").hidden = false;
  $("#whoServer").hidden = W.manage || !canChange;
  $("#whoHome").hidden = W.manage || !W.plexHome;
}
$("#people").addEventListener("click", function (ev) {
  var b = ev.target.closest(".person"); if (!b) return;
  if (b.getAttribute("data-hid")) return homeChoose(b.getAttribute("data-hid"));
  if (b.getAttribute("data-add")) return signIn(true);
  var slot = b.getAttribute("data-slot");
  if (!W.manage) return choose(slot);
  if (W.armed !== slot) { W.armed = slot; renderWho(); return focusEl(document.querySelector('.person[data-slot="' + slot + '"]')); }
  forget(slot);
});
$("#whoDefault").addEventListener("click", function (ev) {
  if (ev.target.closest("[data-always]")) {      // (Select User's Always Use This Account)
    H.always = !H.always; renderHomeUsers();
    return focusEl($("#whoDefault [data-always]"));
  }
  var b = ev.target.closest("[data-def]"); if (!b) return;
  var slot = b.getAttribute("data-def") || null, u = slot && person(slot);
  lsSet("tv.default", slot);
  renderWho();
  focusEl(document.querySelector('#whoDefault [data-def="' + (slot || "") + '"]'));
  toast(u ? "StormAmp will open as " + u.name + " on this TV" : "StormAmp will ask who's listening when it opens");
});
$("#whoManage").onclick = function () {
  W.manage = !W.manage; W.armed = null;
  renderWho();
  focusEl(W.manage ? $(".person") : $("#whoManage"));
};
$("#whoBtn").onclick = function () {
  loadProfiles().then(function () { showWho(true); }, function () { showWho(true); });
};
function renderWhoBtn() {
  var u = W.auth && person(S.me);
  $("#whoBtn").hidden = !u;
  if (!u) return;
  $("#whoAv").outerHTML = avatar(u, "whoAv");
  $("#whoName").textContent = u.name;
}
function choose(slot, pin) {
  if (slot === S.me) return goTop("home");                       // (already them)
  if (!S.me && slot === W.current) { ssSet("tv.chosen", slot); return enter(); }
  var u = person(slot);
  // (the owner's PIN, asked before anything is said or changed: the profile says when it's needed)
  if (u && u.pin && !pin) {
    var first = null;
    try { first = window.prompt(u.name + "'s PIN:", ""); } catch (x) {}
    if (!first) { if (first === null) toast("This profile has a PIN. If no box came up, switch to it on a phone or browser.", 8000); return; }
    pin = first.trim();
  }
  toast("Switching to " + (u ? u.name : "them") + "…", 10000);
  api("/api/profiles/switch", pin ? { slot: slot, pin: pin } : { slot: slot }).then(function () {
    ssSet("tv.chosen", slot);
    location.reload();      // (a fresh start as them: their playlists, pins, favourite and queue)
  }).catch(function (e) {
    if (e.pin) {      // (the owner set a PIN, audit 2026-11-20: the TV's own box for it, if it has one)
      var typed = null;
      try { typed = window.prompt(pin ? e.message : (u ? u.name : "The owner") + "'s PIN:", ""); } catch (x) {}
      if (typed) return choose(slot, typed.trim());
      if (typed === null && !pin) { toast("This profile has a PIN. If no box came up, switch to it on a phone or browser.", 8000); }
    }
    else toast(e.message + (e.status === 401 ? " Add them again to sign in." : ""), 6000);
    loadProfiles().then(function () {
      if (S.screen === "who") { renderWho(); focusFirst(); }
      else if (!S.me) showWho(false);
    });
  });
}
function forget(slot) {
  var u = person(slot);
  api("/api/profiles/forget", { slot: slot }).then(function () {
    lsSet("tv.queue." + slot, null);
    if (lsGet("tv.default") === slot) lsSet("tv.default", null);
    if (slot === S.me || slot === W.current) { ssSet("tv.chosen", null); return location.reload(); }
    toast((u ? u.name : "They") + " was removed from this TV");
    return loadProfiles().then(function () {
      W.armed = null;
      if (!W.profiles.length) W.manage = false;
      renderWho(); focusFirst();
    });
  }).catch(function (e) { toast("Couldn't remove them: " + e.message); });
}

// ---------------------------------------------------------------- Plex Home: Select User (26 Dec 2026)
// As in Plex's own apps (and app.js homePick): an account in a Plex Home picks which of its users to be, managed ones
// too, just after plex.tv/link, and from Switch User on Who's Listening once in. A Home PIN (or a StormAmp Profile PIN,
// app.py plex_home_pick says which) is asked for in the TV's own box. "Always Use This Account": this TV picks them
// by itself next time (when no PIN's needed) and opens as them.
var H = { users: [], always: false };
function homeBody() { var a = lsGet("tv.homeAlways"); return a ? { home: true, always: a } : { home: true }; }
var whoHome = document.createElement("button");
whoHome.className = "f btn quiet"; whoHome.id = "whoHome"; whoHome.hidden = true; whoHome.textContent = "Switch User…";
$("#whoManage").parentNode.insertBefore(whoHome, $("#whoManage"));
whoHome.onclick = function () {
  api("/api/plex/home").then(function (r) { homeShow(r.users, null); }).catch(function (e) { toast(e.message, 6000); });
};
function homeShow(users, ask) {
  clearTimeout(signinTimer);
  var a = lsGet("tv.homeAlways");
  H.users = users || []; H.always = !!(a && H.users.some(function (u) { return u.id === a; }));
  W.home = true; W.manage = false;
  show("who", true);                // (not pushed: Back goes to where it was before, never a used code or this list again)
  renderHomeUsers();
  var at = document.querySelector("#people .person");
  focusEl(at);
  if (ask) homeChoose(ask);
}
// (named apart from the home screen's renderHome: with the same name this one, coming later, replaced it, and the
// TV's home screen showed no playlists; 27 Dec 2026)
function renderHomeUsers() {
  $("#whoTitle").textContent = "Select User";
  $("#people").innerHTML = H.users.map(function (u) {
    var sub = u.current ? "Listening now" : u.managed ? "Managed Account" : u.admin ? "Admin" : "";
    var face = u.face ? '<img class="av" alt="" src="/api/plex/home/face?id=' + encodeURIComponent(u.id) + '">' : avatar(u);
    return '<button class="f person" data-hid="' + esc(u.id) + '">' + face + '<div class="n">' + esc(u.name) +
      '</div><div class="s">' + (u.pin ? "\uD83D\uDD12 " : "") + esc(sub) + "</div></button>";
  }).join("");
  [].forEach.call(document.querySelectorAll("#people img.av"), function (im) {
    im.onerror = function () { var u = H.users.filter(function (x) { return im.parentNode.getAttribute("data-hid") === x.id; })[0]; im.outerHTML = avatar(u || {}); };
  });
  $("#whoDefHead").hidden = true;
  $("#whoDefault").hidden = false;
  $("#whoDefault").innerHTML = '<button class="f btn' + (H.always ? " on" : "") + '" data-always="1">' + (H.always ? "\u2713 " : "") + "Always Use This Account</button>";
  $("#whoManage").hidden = $("#whoServer").hidden = $("#whoHome").hidden = true;
}
function homeChoose(id, pin) {
  var u = H.users.filter(function (x) { return x.id === id; })[0];
  if (!u) return;
  if (u.current) return back();                                  // (already them)
  if (u.pin && !pin) {
    var first = null;
    try { first = window.prompt(u.name + (u.pin === "plex" ? "'s Plex Home PIN:" : "'s PIN:"), ""); } catch (x) {}
    if (!first) { if (first === null) toast("This user has a PIN. If no box came up, pick them on a phone or browser.", 8000); return; }
    pin = first.trim();
  }
  toast("Switching to " + u.name + "…", 10000);
  api("/api/plex/home/pick", pin ? { id: id, pin: pin } : { id: id }).then(function (r) {
    if (H.always) { lsSet("tv.homeAlways", id); if (r.slot) lsSet("tv.default", r.slot); }
    else if (lsGet("tv.homeAlways")) { lsSet("tv.homeAlways", null); lsSet("tv.default", null); }   // (what ticking it set)
    ssSet("tv.chosen", "current");
    location.reload();      // (a fresh start as them: their playlists, pins, favourite and queue)
  }).catch(function (e) {
    if (e.pin) {
      var typed = null;
      try { typed = window.prompt(e.message + ":", ""); } catch (x) {}
      if (typed) return homeChoose(id, typed.trim());
      return;
    }
    toast(e.message, 8000);
  });
}

// ---------------------------------------------------------------- start
function enter() {
  S.me = W.auth ? W.current : "local";
  renderWhoBtn();
  restoreQueue();
  S.stack = []; S.screen = null;
  show("home");
  return Promise.all([loadHome(), streamKey()]).then(function () { focusFirst(); remoteStart(); });
}

// ---------------------------------------------------------------- remote control
// "Play on…" (remote.py, static/remote.js): the person's other StormAmp apps (their phone,
// a browser) see this TV, what it's playing, and control it: play, pause, skip, seek,
// shuffle, repeat, volume, and whole queues sent here to play. Only while this person's
// using the TV (each person's players are their own).
var RC = { on: false, after: -1, timer: null, sentQ: null, gen: 0, beat: null };
function tvName() {
  var n = lsGet("tv.name");
  if (n) return n;
  if (APP && APP.tvModel) { try { return APP.tvModel(); } catch (e) { /* */ } }
  var m = /Tizen (\d+)/.exec(navigator.userAgent);
  return m && +m[1] >= 6 ? "Samsung TV (QA75Q60B)" : m ? "Samsung TV (UA55RU7100)" : "Samsung TV";
}
function remoteChanged() {
  if (!RC || !RC.on) return;             // (RC is set further down: not while the page loads)
  clearTimeout(RC.timer);
  RC.timer = setTimeout(remoteSend, 300);
}
function remoteState() {
  var t = lentHide(cur()), d = audio.duration;     // (a lent song: unnamed, see lentHide)
  return {
    track: t ? { ratingKey: t.ratingKey, title: t.title, artist: t.artist, album: t.album, albumKey: t.albumKey, duration: t.duration,
      local: t.local || undefined, lent: t.lent || undefined } : null,
    index: t ? P.i : -1, count: P.queue.length, from: P.from || "",
    playing: !!t && !audio.paused, pos: t ? Math.round((audio.getAttribute("src") ? audio.currentTime : P.resumeAt || 0) * 10) / 10 : 0,
    dur: t ? (isFinite(d) && d > 0 ? d : (t.duration || 0) / 1000) : 0,
    shuffle: P.shuffle, repeat: P.repeat, volume: audio.volume,
    viz: window.TvViz && TvViz.remote ? TvViz.remote() : undefined   // (its visualiser, for the controlling app's menu)
  };
}
function remoteSend() {
  var body = { id: deviceId, name: tvName(), kind: "tv", state: remoteState() };
  // (5 Dec: only a TV that may fetch straight from a phone says so; the phone offers that way to no other)
  // (review 5 Dec 2026: and "lent", that it knows a lent song at all - and so hides its name from the server. A
  // phone lends to no player that doesn't say so: a page open since before lent songs would have named them)
  body.caps = lentDirectOk() ? ["lent", "lent-direct"] : ["lent"]; body.state.caps = body.caps;
  // (audit 4 Dec: and its first and last songs. The queue refills in place (queuefill.js), one off the front and one
  // on the end, so past 50 songs neither its length nor the place changed again and it was never sent again: the
  // phone controlling this TV showed an old stretch of it, and Continue elsewhere started from one. The same rule
  // is in remote.js)
  var qk = function (t) { return t ? String(t.ratingKey || t.id || "") : ""; };
  var sig = P.queue.length + ":" + P.i + ":" + qk(P.queue[0]) + ":" + qk(P.queue[P.queue.length - 1]);
  if (!RC.sentQ || RC.sentQ.q !== P.queue || RC.sentQ.sig !== sig) {
    var a = Math.max(0, P.i - 50);
    // (qn: each song's number in Up Next, for the one controlling this: remote.js)
    var nums = QueueFill.nums(P);
    body.queue = { tracks: P.queue.slice(a, P.i + 1000).map(function (t, k) {
      var h = lentHide(t), c = {}; if (!nums || !h) return h;
      for (var x in h) c[x] = h[x];
      c.qn = nums[a + k] || 0; return c;
    }), index: Math.max(0, P.i - a), from: P.from || "", shuffled: P.shuffle };
    RC.sentQ = { q: P.queue, sig: sig };
  }
  return api("/api/remote/state", body).catch(function () { RC.sentQ = null; });
}
function remoteWait(gen) {
  if (!RC.on || gen !== RC.gen) return;
  api("/api/remote/wait?id=" + encodeURIComponent(deviceId) + "&after=" + RC.after).then(function (r) {
    if (!RC.on || gen !== RC.gen) return;               // (switched off meanwhile: see remoteBye)
    RC.after = r.after;
    r.cmds.forEach(function (c) { try { remoteRun(c.cmd, c.arg); } catch (e) { /* (a bad command: the rest still run) */ } });
    if (r.hello) { RC.sentQ = null; remoteSend(); }    // (the server restarted: it needs telling again)
    else if (r.cmds.length) remoteChanged();
    remoteWait(gen);
  }, function (e) { setTimeout(function () { remoteWait(gen); }, e.status === 401 ? 60000 : 5000); });
}
function remoteStart() {
  if (RC.on || !S.me) return;
  RC.on = true;
  var gen = ++RC.gen;
  RC.after = -1; RC.sentQ = null;
  remoteSend().then(function () { remoteWait(gen); });
  if (!RC.beat) RC.beat = setInterval(function () { if (RC.on && cur() && !audio.paused) remoteChanged(); }, 15000);   // (keeps the position right)
}
// The TV switched off (to standby, where it may keep StormAmp running) or StormAmp put away:
// it pauses and leaves the person's list of players at once, so it isn't offered to play
// on; back on, it's there again
function remoteBye() {
  if (!RC.on) return;
  RC.on = false; RC.gen++;
  clearTimeout(RC.timer);
  api("/api/remote/bye", { id: deviceId }).catch(function () {});
}
document.addEventListener("visibilitychange", function () {
  if (document.hidden) { if (!audio.paused) audio.pause(); remoteBye(); }
  else { remoteStart(); streamKey(); freshPrefs(); }   // (L30: back after a long sleep: a new key before the next song, if it's near its end;
  // and the ★ and Shuffle Settings as they are now, changed elsewhere meanwhile: freshPrefs)
});
var remoteVizAt = 0;   // (when a Stop from another player put the visualiser away: remoteRun "stop" and "load")
var plexOnly = function (a) { return (a || []).filter(function (t) { return t && t.ratingKey && !t.tidal; }); };   // (the TV plays the Plex library only)
function remoteRun(cmd, arg) {
  var t = cur();
  if (cmd === "play") { if (t && audio.paused) P.play(); }
  else if (cmd === "pause") { if (t) P.pause(); }
  else if (cmd === "toggle") P.toggle();
  else if (cmd === "next") { if (t) P.next(arg === "on"); }   // ("on": a party's Play Now, past Repeat One)
  else if (cmd === "prev") { if (t) P.prev(); }
  else if (cmd === "seek") {
    if (t && isFinite(+arg)) { if (audio.getAttribute("src")) audio.currentTime = Math.max(0, +arg); else P.resumeAt = Math.max(0, +arg); }
  }
  else if (cmd === "jump") { if (arg >= 0 && arg < P.queue.length) { P.i = arg | 0; P.load(true); } }
  else if (cmd === "shuffle") { if (P.shuffle !== !!arg) P.toggleShuffle(); }
  else if (cmd === "repeat") {
    if (["off", "all", "one"].indexOf(arg) >= 0) {
      P.repeat = arg; saveMode(); renderModes();
      if (tvFill()) saveQueue();
      renderNext();                                  // (audit 4 Dec: as the TV's own Repeat button, P.cycleRepeat: Repeat all, the list round again; off, that taken away)
    }
  }
  else if (cmd === "volume") { if (isFinite(+arg)) audio.volume = Math.max(0, Math.min(1, +arg)); }
  else if (cmd === "name") { if (typeof arg === "string" && arg.trim()) lsSet("tv.name", arg.trim().slice(0, 60)); }
  else if (cmd === "stop") {
    // (13 Dec 2026, the user: Stop and then a new song from the phone left the visualiser closed. Stop still puts it
    // away (L28: not over nothing); a queue sent within 2 minutes brings it back, as it was)
    var vizWas = !!(window.TvViz && TvViz.isOpen());
    P.stop();
    remoteVizAt = vizWas ? Date.now() : 0;
  }
  else if (cmd === "viz") { if (window.TvViz) TvViz.apply(arg); }   // (the visualiser's settings, sent from the app)
  else if (cmd === "load") {
    var all = (arg && arg.tracks) || [], keep = all[Math.max(0, arg.index | 0)];
    var list = plexOnly(all);
    if (!list.length) return toast("Nothing here the TV can play (Tidal songs play on the phone or computer)", 6000);
    if (P.queue.length) keepQueue("loaded");      // (a queue sent from another player replaces this one; audit 11 Dec L31: only once it will)
    P.startGen++;                                 // (a shuffled start here still reading the settings: not now)
    var i = Math.max(0, list.indexOf(keep));
    P.shuffle = !!arg.shuffled;
    // (audit 18 Dec: Repeat sent with the queue - the ★ Favourite from a phone, "shuffled and repeating" - wasn't read here)
    if (["off", "all", "one"].indexOf(arg.repeat) >= 0) P.repeat = arg.repeat;
    saveMode();
    P.orig = null; P.queue = list; P.i = i; P.from = arg.from || ""; P.fails = 0; P.base = null; P.fill = null; P.passAt = []; P.radioAt = null; P.ords = null;
    P.shuf = null;                                // (audit 4 Dec: nor the last playlist's Shuffle Settings: with Shuffle on, each time round went by them)
    P.load(true, list[i] === keep && arg.at > 0 ? arg.at : 0);
    openNp();
    if (remoteVizAt && Date.now() - remoteVizAt < 120000 && window.TvViz && !TvViz.isOpen() && S.screen === "np") TvViz.open();
    remoteVizAt = 0;
  }
  else if (cmd === "remove") {   // (a song out of the queue: a party, party.py)
    if (arg && arg.ratingKey) {
      var rk = String(arg.ratingKey);
      for (var n = P.i + 1; n < P.queue.length; n++) {
        if (P.queue[n] && String(P.queue[n].ratingKey) === rk) {
          var gone = P.queue.splice(n, 1)[0];
          tvShift(n, -1);
          if (P.orig) P.orig = P.orig.filter(function (o) { return o !== gone; });
          saveQueue(); renderNext();
          break;
        }
      }
    }
  }
  else if (cmd === "add") {
    var add = plexOnly(arg && arg.tracks);
    if (!add.length) return;
    if (!cur()) return P.start(add, 0, "Queue", { openNp: false });
    // (at the end of the list as it is now: before Repeat all's next time round, if it's in the queue already)
    var later = -1; for (var w = 0; w < (P.passAt || []).length; w++) if (P.passAt[w] > P.i) { later = P.passAt[w]; break; }
    var at = arg.next ? P.i + 1 : later >= 0 ? later : P.queue.length;
    P.queue.splice.apply(P.queue, [at, 0].concat(add)); tvShift(at, add.length);
    tvFill();
    if (P.orig) P.orig = P.orig.concat(add);
    saveQueue(); renderNext();
    toast(add.length === 1 ? "“" + add[0].title + "” " + (arg.next ? "plays next" : "added to the queue") : add.length + " songs " + (arg.next ? "play next" : "added to the queue"));
  }
}
function start() {
  loadProfiles().then(function (r) {
    if (!r.authRequired) return enter();
    if (!W.profiles.length) return signIn();
    var chosen = ssGet("tv.chosen");
    if (chosen === "current" && W.current) { chosen = W.current; ssSet("tv.chosen", chosen); }
    if (chosen && chosen === W.current) return enter();          // (chosen this time the app's open)
    if (!chosen) {
      var def = lsGet("tv.default");
      var pick = def && person(def) ? def : W.profiles.length === 1 ? W.profiles[0].slot : null;
      if (pick) return choose(pick);
    }
    showWho(false);
  }).catch(function (e) {
    toast("Can't reach StormAmp: " + e.message + ". Trying again…", 9000);
    setTimeout(start, 10000);
  });
}
// Set up from a phone (audit 2026-11-27, M15): the TV app's launcher opens this page with a one-time ticket
// (tv.html#tvsetup=...), which becomes a sign-in as whoever typed the TV's code in on their phone.
function setupTicket() {
  var m = /[#&]tvsetup=([A-Za-z0-9_-]{20,64})/.exec(location.hash || "");
  if (!m) return null;
  try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* */ }
  return m[1];
}
(function () {
  var t = setupTicket();
  if (!t) return start();
  api("/api/tvsetup/finish", { ticket: t }).then(function (r) {
    ssSet("tv.chosen", "current");
    toast("Signed in as " + get(r.user, "name", "you") + ".", 5000);
    start();
  }).catch(function (e) { toast(e.message, 9000); start(); });
})();
