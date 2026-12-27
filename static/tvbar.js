"use strict";
// A player bar over the full-screen visualiser and music videos (tv.html), for remotes with no play/pause key
// (28 Dec 2026, the user: "impossible to play/pause without exiting fullscreen" on the modern remotes).
// - OK (the remote's centre button; Enter on a PC) brings it up, Play/Pause chosen. ◀ ▶ move along it,
//   OK presses the one chosen. ▲ ▼ do nothing while it's up (they only keep it up).
// - It goes after a few seconds with no key pressed; each key keeps it up for longer.
// - Back puts the bar away first; Back again leaves full screen, as before.
// - With it away, the keys are as they were (tvviz.js: ◀ ▶ the next visualiser, ▲ ▼ its next shape;
//   tvmv.js: ◀ ▶ 10 s). The media keys work whether it's up or not, and it shows their change.
// Its keys come before tvviz.js's and tvmv.js's: on window, while those are on document.
// Written for the TVs' older browsers, as tv.js.
var TvBar = (function () {
  var WAIT = 5000;
  var SKIP = 10;
  var R10 = '<svg viewBox="0 0 24 24"><path d="M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z"/>' +
    '<text x="12" y="16.2" text-anchor="middle" font-size="6.5" font-weight="700">' + SKIP + '</text></svg>';
  var F10 = '<svg viewBox="0 0 24 24"><path d="M12 5V2l5 4-5 4V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z"/>' +
    '<text x="12" y="16.2" text-anchor="middle" font-size="6.5" font-weight="700">' + SKIP + '</text></svg>';
  var el = document.createElement("div");
  el.className = "tvbar"; el.hidden = true;
  el.innerHTML = '<div class="tvbar-text"><b class="tvbar-title"></b><span class="tvbar-artist"></span></div>' +
    '<div class="tvbar-line"><span class="tvbar-at">0:00</span><div class="tvbar-track"><div class="tvbar-fill"></div></div>' +
    '<span class="tvbar-len">0:00</span></div>' +
    '<div class="tvbar-btns">' +
    '<button class="tvbar-b" data-do="prev" title="Previous">' + ICON.prev + '</button>' +
    '<button class="tvbar-b" data-do="back" title="Back ' + SKIP + ' Seconds">' + R10 + '</button>' +
    '<button class="tvbar-b tvbar-play" data-do="toggle" title="Play/Pause">' + ICON.play + '</button>' +
    '<button class="tvbar-b" data-do="fwd" title="Forward ' + SKIP + ' Seconds">' + F10 + '</button>' +
    '<button class="tvbar-b" data-do="next" title="Next">' + ICON.next + '</button>' +
    '</div>';
  document.body.appendChild(el);
  var btns = [].slice.call(el.querySelectorAll(".tvbar-b"));
  var PLAY = 2;
  var at = PLAY, shown = false, shownAt = 0, hideTimer = 0, tick = 0;

  var mvVideo = function () { return document.querySelector(".tvmv video"); };
  var vidUp = function () { return !!(window.TvMv && TvMv.isOpen()); };
  // full screen: the visualiser or a music video up
  var active = function () { return !!((window.TvViz && TvViz.isOpen()) || vidUp()); };

  function choose(i) {
    at = Math.max(0, Math.min(btns.length - 1, i));
    for (var k = 0; k < btns.length; k++) btns[k].classList.toggle("on", k === at);
  }
  function render() {
    if (!shown) return;
    if (!active()) return hide();
    var t = cur(), v = vidUp() ? mvVideo() : null, m = v || audio;
    el.querySelector(".tvbar-title").textContent = (v && document.querySelector(".tvmv-title") && document.querySelector(".tvmv-title").textContent) || (t && t.title) || "";
    el.querySelector(".tvbar-artist").textContent = (t && t.artist) || "";
    var len = isFinite(m.duration) && m.duration > 0 ? m.duration : (!v && t && t.duration ? t.duration / 1000 : 0);
    var now = Math.max(0, m.currentTime || 0);
    el.querySelector(".tvbar-at").textContent = fmt(now * 1000);
    el.querySelector(".tvbar-len").textContent = len ? fmt(len * 1000) : "";
    el.querySelector(".tvbar-fill").style.width = (len ? Math.min(100, now / len * 100) : 0) + "%";
    var playing = !m.paused;
    var p = btns[PLAY];
    if (p.getAttribute("data-on") !== String(playing)) { p.setAttribute("data-on", String(playing)); p.innerHTML = playing ? ICON.pause : ICON.play; }
  }
  // kept up for another few seconds (each key)
  function keep() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, WAIT);
  }
  function show() {
    shown = true; shownAt = Date.now();
    el.hidden = false;
    document.body.classList.add("tvbar-on");
    choose(PLAY);
    render();
    clearInterval(tick); tick = setInterval(render, 500);
    keep();
  }
  function hide() {
    if (!shown) return;
    shown = false;
    el.hidden = true;
    document.body.classList.remove("tvbar-on");
    clearTimeout(hideTimer); clearInterval(tick);
  }
  function press() {
    var d = btns[at].getAttribute("data-do");
    if (d === "toggle") P.toggle();
    else if (d === "prev") P.prev();
    else if (d === "next") P.next();
    else if (d === "back") P.seekBy(-SKIP);
    else if (d === "fwd") P.seekBy(SKIP);
    setTimeout(render, 60);
    setTimeout(render, 400);
  }

  window.addEventListener("keydown", function (ev) {
    var k = ev.keyCode;
    if (!active()) { hide(); return; }
    if (!shown) {
      if (k !== 13) return;                          // (the other keys: as they were)
      ev.preventDefault(); ev.stopImmediatePropagation();
      return show();
    }
    keep();
    if (k === 37 || k === 39) { ev.preventDefault(); ev.stopImmediatePropagation(); return choose(at + (k === 39 ? 1 : -1)); }
    if (k === 38 || k === 40) { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
    if (k === 13) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      if (Date.now() - shownAt < 450) return;        // (the press that brought it up, still held and repeating)
      return press();
    }
    if (k === 10009 || k === 27 || k === 8 || k === 4) { ev.preventDefault(); ev.stopImmediatePropagation(); return hide(); }   // (4: Android's Back, if a box sends it as a key)
    setTimeout(render, 60);                          // (a media key: on to tv.js / tvmv.js, the bar shows its change)
  }, true);
  // StormAmp's Android app on a TV box hands Back to window.ppeBack (MainActivity), not as a key: the bar first
  var back0 = window.ppeBack;
  if (back0) window.ppeBack = function () { if (shown && active()) { hide(); return true; } return back0(); };

  return { show: show, hide: hide, isShown: function () { return shown; }, chosen: function () { return btns[at].getAttribute("data-do"); } };
})();
