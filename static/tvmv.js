"use strict";
// Music videos on the TV (tv.html), as the web app's Now Playing has them (mv.js; videos.py
// on the server: Plex's, matched to the songs).
// - A song with one has the film button on Now Playing. It plays the video full screen, with
//   its own sound, from where the song is: the song waits. Back goes back to the song, from
//   where the video was. The choice is kept (this TV): while it's on, each song with a video
//   plays it (the next one too, when a video ends).
// - While a video shows: OK brings up the player bar (tvbar.js; play/pause from there), ◀ ▶ skip 10 s; the play/pause, next and previous keys,
//   and Play on… from the phone or computer, work the video (next and previous, the songs).
// - The TV's media player fetches the video without this page's sign-in, so its address has
//   the stream key (tv.js SK), as the songs' do.
// Written for the TVs' older browsers, as tv.js.
var TvMv = (function () {
  var btn = document.createElement("button");
  btn.className = "f ctl-b"; btn.id = "npVideo"; btn.title = "Music video"; btn.hidden = true;
  btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 6h12v12H3zM15 10.5l6-3.5v10l-6-3.5z"/></svg>';
  $("#npViz").parentNode.insertBefore(btn, $("#npViz").nextSibling);
  var el = document.createElement("div");
  el.className = "tvmv"; el.hidden = true;
  el.innerHTML = '<video></video>' +
    '<div class="tvmv-song"><div class="tvmv-text"><b class="tvmv-title"></b><span class="tvmv-artist"></span>' +
    '<small>OK controls · ◀ ▶ 10 s · Back for the song</small></div></div>';
  document.body.appendChild(el);
  var video = el.querySelector("video"), song = el.querySelector(".tvmv-song");

  var on = lsGet("tv.mvOn") === "1";
  // the visualiser was up when a video took its place: it comes back for the next song without one, and when the video's
  // put away by hand (13 Dec 2026, the user: changing the song from the phone left the TV's visualiser closed)
  var vizBack = false;
  function vizReturn() {
    if (!vizBack || showing || !cur() || S.screen !== "np" || !window.TvViz || TvViz.isOpen()) return;
    vizBack = false;
    TvViz.open();
  }
  var byArtist = {};          // artistKey -> {at, p: Promise of {videos, tracks} or null}
  var bad = {};               // videos that wouldn't play (this visit): not offered again
  var showing = null;         // {t, v}: the video up
  var carry = false;          // the next song's video should play (the last one ended playing)
  var songTimer = 0;
  var mvIds = 0;              // each load of a video, for the end check below

  function artist(key) {
    var c = byArtist[key];
    if (!c || Date.now() - c.at > 60000) {
      c = byArtist[key] = { at: Date.now(), p: api("/api/videos/" + key).then(null, function () { delete byArtist[key]; return null; }) };
    }
    return c.p;
  }
  // a song's videos (none for an audiobook's file), the best for it first
  function forTrack(t) {
    if (!t || !t.artistKey || !/^\d+$/.test(String(t.ratingKey))) return Promise.resolve([]);
    return artist(t.artistKey).then(function (d) {
      if (!d) return [];
      return (d.tracks[t.ratingKey] || []).map(function (id) { return d.videos.filter(function (v) { return v.ratingKey === id; })[0]; })
        .filter(function (v) { return v && !bad[v.ratingKey]; });
    });
  }
  // (the server puts each song's best first: the one from its album, as live as it is, then by length)
  var best = function (list, t) {
    return list[0];
  };
  // A video the TV can't play as it is (AV1 or Opus: the 2019 Samsung, 25 Nov 2026, "This music video won't
  // play"): Plex converts it as it goes (HLS, H.264 and AAC: app.py _api_video_hls), as the web app has it
  // (mv.js). Asked of the TV by the file's format first; a file that errors anyway gets the same, once. The
  // TV's media player has no sign-in, so the stream key goes on the address (and the server puts it on
  // every address in the playlists it hands back). Each way is noted in the server's log (POST /api/diag, once the TV is signed in).
  var CODEC = { av1: "av01.0.08M.08", vp9: "vp09.00.40.08", h264: "avc1.640028", hevc: "hvc1.1.6.L120.90",
    aac: "mp4a.40.2", opus: "opus", mp3: "mp3", ac3: "ac-3", eac3: "ec-3", flac: "flac" };
  var BOX = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/mp4", webm: "video/webm", mkv: "video/x-matroska" };
  var can = function (type) { try { return !!video.canPlayType(type); } catch (e) { return false; } };
  var hlsOk = function () { return can("application/vnd.apple.mpegurl") || can("application/x-mpegURL"); };
  function asIs(v) {
    var vc = CODEC[(v.videoCodec || "").toLowerCase()], ac = CODEC[(v.audioCodec || "").toLowerCase()];
    if (!vc) return true;                          // (a format not known here: tried as it is)
    return can((BOX[(v.container || "mp4").toLowerCase()] || "video/mp4") + '; codecs="' + (ac ? vc + ", " + ac : vc) + '"');
  }
  var keyQ = function () { return SK.key ? "k=" + encodeURIComponent(SK.key) : ""; };
  var fileUrl = function (a, v) { return "/api/video/" + a + "/" + v.ratingKey + (keyQ() ? "?" + keyQ() : ""); };
  var hlsUrl = function (a, v, id) { return "/api/video/" + a + "/" + v.ratingKey + "/hls/start.m3u8?s=" + id + (keyQ() ? "&" + keyQ() : ""); };
  function newId() { var s = ""; for (var i = 0; i < 24; i++) s += Math.floor(Math.random() * 16).toString(16); return s; }
  // Plex stops converting it (it would anyway, a little later)
  function hlsStop(s) {
    if (!s || !s.hls) return;
    var id = s.hls; s.hls = null;
    try { var x = new XMLHttpRequest(); x.open("GET", "/api/video/" + s.t.artistKey + "/" + s.v.ratingKey + "/hls/stop?s=" + id); x.setRequestHeader("X-PPE", "1"); x.send(); } catch (e) { /* */ }
  }
  var mvDiag = function (ev, s, more) {
    var o = { event: ev, rk: s.v.ratingKey, vc: s.v.videoCodec || "?", ac: s.v.audioCodec || "?", box: s.v.container || "?", hlsOk: hlsOk() ? 1 : 0 };
    for (var k in more || {}) o[k] = more[k];
    tvDiag(o);
  };

  // a video much longer than its song likely has an intro: the song's time t is the video's t + that
  var offset = function () {
    if (!showing) return 0;
    var vd = isFinite(video.duration) && video.duration > 0 ? video.duration : showing.v.duration / 1000;   // (Plex's conversion may not know it yet)
    var extra = vd - (showing.t.duration || 0) / 1000;
    return extra > 5 ? extra : 0;
  };
  // (2026-11-23) better: where the song is in the video, matched by their sound on the server (mvalign.py, as
  // mv.js): showing.map [[from, to, offset]] in song seconds, song + offset = video; the rough way till then
  var mapOf = function () { return showing && showing.map && showing.map.length ? showing.map : null; };
  var toVideo = function (s) {
    var m = mapOf(), i;
    if (s < 1) return 0;
    if (!m) return s + offset();
    for (i = 0; i < m.length; i++) {
      if (s < m[i][0]) return Math.max(0, m[i][0] + m[i][2]);
      if (s < m[i][1]) return Math.max(0, s + m[i][2]);
    }
    return Math.max(0, s + m[m.length - 1][2]);
  };
  var toSong = function (vs) {
    var m = mapOf(), s = 0, i;
    if (!m) s = vs - offset();
    else for (i = 0; i < m.length && vs >= m[i][0] + m[i][2]; i++) s = Math.min(vs - m[i][2], m[i][1]);
    return Math.max(0, Math.min(s, (showing ? showing.t.duration || 0 : 0) / 1000 - 0.5));
  };

  // the song playing has changed (or Now Playing opened): the button, and its video if it's on
  function sync() {
    var t = cur();
    if (showing && showing.t !== t) close(false);        // (the song player has the new song already)
    if (!t) { vizBack = false; btn.hidden = true; btn.parentNode.classList.remove("seven"); return; }   // (stopped: not back)
    forTrack(t).then(function (list) {
      if (cur() !== t) return;
      var had = !btn.hidden;
      btn.hidden = !list.length;
      btn.parentNode.classList.toggle("seven", !btn.hidden);   // (the row's gaps narrow so all seven stay round: tv.css)
      btn.classList.toggle("on", on && !!list.length);
      if (had && btn.hidden && document.activeElement === btn) focusEl($("#npPlay"));
      if (had === btn.hidden) remoteChanged();         // (the app controlling this TV shows its film button only for a song with a video)
      if (on && list.length && !showing && S.screen === "np") show(t, best(list, t));
      else { carry = false; vizReturn(); }
    });
  }

  function show(t, v) {
    if (window.TvViz && TvViz.isOpen()) { vizBack = true; TvViz.close(); }
    var playing = carry || !audio.paused, at = audio.currentTime || 0;   // (where the song is: the video starts there)
    carry = false;
    // (want: playing or paused, as the person last had it; reached: the song's place the video got to, once started)
    showing = { t: t, v: v, songAt: at, wasPlaying: playing, want: playing, reached: null, hls: null, triedHls: false, told: false, id: ++mvIds };
    audio.pause();
    video.volume = audio.volume;
    var started = false, mine = showing;
    // the file as it is, or Plex's conversion of it (again from the song's place, once it knows the length). (Audit 11 Dec,
    // L26: after it had played a while, from the place it reached and as it was, playing or paused; not from where it opened)
    mine.load = function (hls) {
      if (mine.reached != null) { at = mine.songAt = mine.reached; mine.reached = null; }
      playing = mine.wasPlaying = mine.want;
      mine.id = ++mvIds;
      started = mine.started = false;
      if (hls) { mine.triedHls = true; mine.hls = newId(); video.src = hlsUrl(t.artistKey, v, mine.hls); }
      else video.src = fileUrl(t.artistKey, v);
    };
    var convert = !asIs(v) && hlsOk();
    if (convert) mvDiag("mv-convert", mine, { why: "format" });
    mine.load(convert);
    api("/api/video/" + t.artistKey + "/" + v.ratingKey + "/align/" + t.ratingKey).then(function (d) {
      if (showing !== mine || !d || !d.segments) return;
      var at2 = started ? toSong(video.currentTime || 0) : null;   // (started the rough way: moved to the song's place by it)
      showing.map = d.segments;
      if (at2 !== null && mapOf()) { var nv = toVideo(at2); if (Math.abs(nv - video.currentTime) > 0.5) { try { video.currentTime = nv; } catch (e) { /* */ } } }
    }, function () { /* (the rough way, then) */ });
    video.onloadedmetadata = function () {
      if (started || !showing || showing.v !== v) return;
      started = mine.started = true;
      var vd = isFinite(video.duration) && video.duration > 0 ? video.duration : v.duration / 1000 || 1;
      try { video.currentTime = Math.max(0, Math.min(toVideo(at), vd - 0.5)); } catch (e) { /* */ }
      if (playing) video.play().catch(function () { /* (see the error event) */ });
      remoteChanged();
    };
    el.querySelector(".tvmv-title").textContent = v.title || t.title || "";
    el.querySelector(".tvmv-artist").textContent = t.artist || "";
    el.hidden = false;
    flashSong();
    remoteChanged();
  }
  // back to the song: from where the video was, playing if it was (resume), or just put away
  function close(resume) {
    if (!showing) return;
    var playing = !video.paused, at = toSong(video.currentTime || 0);
    hlsStop(showing);
    showing = null;
    video.onloadedmetadata = null;
    video.pause(); video.removeAttribute("src"); try { video.load(); } catch (e) { /* */ }
    el.hidden = true;
    clearTimeout(songTimer);
    if (resume && cur()) {
      try { audio.currentTime = at; } catch (e) { /* */ }
      if (playing) P.play();
    }
    renderPlaying(); remoteChanged();
  }
  // the song's name in the corner for a few seconds (and on pausing)
  function flashSong() {
    song.classList.remove("fading");
    clearTimeout(songTimer);
    songTimer = setTimeout(function () { song.classList.add("fading"); }, 5000);
  }

  // the video's end: the next song (its video, if it has one), or this one again (Repeat One). Once a load or a time round
  // (showing.id), whether the player said "ended" or the check below saw it
  var endedFor = 0;
  function videoEnded() {
    if (!showing || endedFor === showing.id) return;
    endedFor = showing.id;
    if (P.repeat === "one") { showing.id = ++mvIds; video.currentTime = 0; video.play().catch(function () {}); return; }
    // (audit 4 Dec: the last song with Repeat off - P.next(true) stays on it, stopped - isn't carried into: its video
    // came up again, playing, and so on for ever. The same test as P.next's. It comes back up paused, as the song is)
    var more = P.i + 1 < P.queue.length || P.repeat === "all";
    close(false);
    carry = more;
    P.next(true);
  }
  video.addEventListener("ended", videoEnded);
  // (audit 11 Dec, L33) tv.js's check for an end the player doesn't tell of looks at the song only, which waits paused
  // under the video. The same rule (tv.js tvEndMissed: stuck at the end, well past its length, or "ended" unsaid), once a
  // second while the video plays; gone on from as "ended" would, and told to the server's log (mv-end-missed)
  var endW = { id: -1, pos: 0, since: 0, endedSince: null };
  setInterval(function () {
    var s0 = showing;
    if (!s0 || !s0.started || !video.getAttribute("src") || endedFor === s0.id || video.seeking || (video.paused && !video.ended) ||
        typeof tvEndMissed !== "function") { endW.id = -1; return; }
    var s = { id: s0.id, pos: video.currentTime || 0, dur: video.duration, ended: !!video.ended, now: Date.now(),
      len: s0.v.duration > 0 ? s0.v.duration / 1000 : 0 };
    var how = tvEndMissed(endW, s);
    if (!how) return;
    mvDiag("mv-end-missed", s0, { how: how, pos: s.pos.toFixed(1), dur: isFinite(s.dur) ? s.dur.toFixed(1) : String(s.dur), len: s.len.toFixed(1) });
    videoEnded();
  }, 1000);
  video.addEventListener("error", function () {
    if (!showing || !video.getAttribute("src")) return;
    var err = video.error ? video.error.code : 0;
    // the file wouldn't play here after all: Plex's conversion of it instead, once
    if (!showing.triedHls) { mvDiag("mv-convert", showing, { why: "error", err: err }); showing.load(true); return; }
    mvDiag("mv-failed", showing, { err: err, played: showing.told ? 1 : 0 });
    bad[showing.v.ratingKey] = true;
    delete byArtist[showing.t.artistKey];
    var t = showing.t, at = showing.reached != null ? showing.reached : showing.songAt, was = showing.want;
    close(false);                                    // (the song carries on from where the video got to: L26)
    if (cur() === t) { try { audio.currentTime = at; } catch (e) { /* */ } if (was) P.play(); }
    toast("This music video won't play on the TV", 5000);
    sync();
  });
  video.addEventListener("timeupdate", function () { if (showing && showing.started) showing.reached = toSong(video.currentTime || 0); });
  video.addEventListener("play", function () { renderPlaying(); remoteChanged(); });
  video.addEventListener("playing", function () {
    if (showing && !showing.told) { showing.told = true; mvDiag("mv-playing", showing, { via: showing.hls ? "hls" : "file" }); }
  });
  video.addEventListener("pause", function () { renderPlaying(); remoteChanged(); if (showing) flashSong(); });

  btn.onclick = function () { setOn(!on); };
  function setOn(v) {
    on = !!v;
    lsSet("tv.mvOn", on ? "1" : null);
    btn.classList.toggle("on", on && !btn.hidden);
    if (on) sync(); else { close(true); vizReturn(); }
    remoteChanged();
  }

  // the player's controls work the video while it's up
  var p0 = { toggle: P.toggle, play: P.play, pause: P.pause, seekBy: P.seekBy, prev: P.prev, restart: P.restart };
  P.toggle = function () { if (!showing) return p0.toggle(); if (video.paused) P.play(); else P.pause(); };
  P.play = function () { if (!showing) return p0.play(); showing.want = true; video.play().catch(function () {}); };
  P.pause = function () { if (!showing) return p0.pause(); showing.want = false; video.pause(); };
  // Previous (audit 11 Dec, L24): tv.js's reads the song's place, which waits paused under the video. Over 3 s into
  // the song (by the video's place): from its start; else the song before (the video put away; its own comes up if on)
  P.restart = function () {                            // (Repeat One's next and previous too)
    if (!showing) return p0.restart();
    try { video.currentTime = toVideo(0); } catch (e) { /* */ }
    flashSong();
  };
  P.prev = function () {
    if (!showing) return p0.prev();
    if (P.repeat === "one" || toSong(video.currentTime || 0) > 3) return P.restart();
    close(false);
    try { audio.currentTime = 0; } catch (e) { /* */ }
    return p0.prev();
  };
  P.seekBy = function (s) {
    if (!showing) return p0.seekBy(s);
    if (video.duration) video.currentTime = Math.max(0, Math.min(video.duration - 1, video.currentTime + s));
    flashSong();
  };
  // Play on… sees the video's place in the song, and its seek goes there
  var state0 = remoteState;
  remoteState = function () {
    var s = state0();
    if (showing && s.track) { s.playing = !video.paused; s.pos = Math.round(toSong(video.currentTime || 0) * 10) / 10; }
    // (its music videos, for the controlling app's film button, 17 Dec 2026: on, the song has one, one's up)
    s.video = { on: on, has: !!cur() && !btn.hidden, shown: !!showing };
    return s;
  };
  var run0 = remoteRun;
  remoteRun = function (cmd, arg) {
    if (showing && cmd === "seek" && isFinite(+arg)) { try { video.currentTime = toVideo(Math.max(0, +arg)); } catch (e) { /* */ } return; }
    if (showing && cmd === "volume" && isFinite(+arg)) video.volume = Math.max(0, Math.min(1, +arg));
    if (showing && cmd === "stop") close(false);          // (the video put away, then the song stopped too)
    // the film button pressed from the app controlling this TV (kept, as a press here is). Turned on, Now Playing comes
    // up if it isn't (only there does a song's video show); Back on the TV turns it off again, as ever
    if (cmd === "video") {
      if (typeof arg !== "boolean") return;
      if (arg && cur() && S.screen !== "np") { on = true; lsSet("tv.mvOn", "1"); openNp(); }
      return setOn(arg);
    }
    return run0(cmd, arg);
  };
  var playing0 = renderPlaying;
  renderPlaying = function () {
    playing0();
    if (!showing) return;
    var p = !video.paused;
    $("#npPlay").innerHTML = p ? ICON.pause : ICON.play;
    $("#miniState").textContent = p ? "▶" : "❚❚";
  };
  var track0 = renderTrack;
  renderTrack = function () { track0(); sync(); };

  // the remote, while a video's up (before tv.js's keys; the media keys go on to it)
  document.addEventListener("keydown", function (ev) {
    if (!showing) return;
    var k = ev.keyCode;
    if (k === 13) { ev.preventDefault(); ev.stopImmediatePropagation(); P.toggle(); return flashSong(); }
    if (k === 37 || k === 39) { ev.preventDefault(); ev.stopImmediatePropagation(); return P.seekBy(k === 39 ? 10 : -10); }
    if (k === 38 || k === 40) { ev.preventDefault(); ev.stopImmediatePropagation(); return flashSong(); }
    if (k === 10009 || k === 27 || k === 8) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      backOut();
    }
  }, true);
  // Back: the video off (the choice too), the song on from where it was
  function backOut() {
    on = false; lsSet("tv.mvOn", null); btn.classList.remove("on");
    close(true);
    remoteChanged();
    vizReturn();
    if (S.screen === "np") focusEl(btn);
  }
  // (audit 4 Dec: StormAmp's Android app on a TV box hands Back to window.ppeBack (MainActivity), not as a key, and
  // tv.js's went back a screen underneath and left the video up. Back puts it away first, as the key above; as viz.js)
  var back0 = window.ppeBack;
  if (back0) window.ppeBack = function () { if (showing) { backOut(); return true; } return back0(); };
  // put away (Home on the remote, another app): paused where it is; back, it carries on from there if it was
  // playing (2026-11-23: before, it stayed paused till OK)
  var awayPlaying = false;
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { awayPlaying = !!showing && !video.paused; if (showing) video.pause(); return; }
    if (awayPlaying && showing) { var pr = video.play(); if (pr && pr.then) pr.then(null, function () { /* */ }); }
    awayPlaying = false;
  });

  return { sync: sync, close: close, isOpen: function () { return !!showing; },
    state: function () { return { on: on, open: !!showing, video: showing && showing.v.ratingKey, at: video.currentTime, paused: video.paused, button: !btn.hidden }; } };
})();
