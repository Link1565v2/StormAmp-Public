"use strict";
// Inside the Android app (see android/): playback runs in the app's own player, which
// Android Auto, the lock screen and Bluetooth controls also drive. The web player's queue,
// screens and settings stay; only its engine is swapped here for one that hands everything
// to the app (window.PlaylistsApp) instead of <audio>. The app reports to Plex itself and
// remembers the queue, so those parts of player.js are switched off.
//
// App -> page: window.ppeNative(state) with {index, playing, pos, dur, repeat}, plus
// {queue, from, shuffled, orig} when the app changed the queue itself (e.g. from the car).
(() => {
  const A = window.PlaylistsApp;
  if (!A) return;
  document.documentElement.classList.add("in-app");
  if (A.saveTrack) document.documentElement.classList.add("app-dl");   // this version of the app downloads
  if (A.playsTidal) document.documentElement.classList.add("app-tidal");   // ...and plays Tidal songs (tidal.js)

  // the app's player as seen by player.js: one deck whose "audio element" is the app
  const N = { playing: false, pos: 0, dur: 0, at: Date.now(), loaded: false };
  const el = {
    get paused() { return !N.playing; },
    get currentTime() { return N.pos + (N.playing ? (Date.now() - N.at) / 1000 : 0); },
    set currentTime(s) { Player.seekTo(s); },
    get duration() { return N.dur || NaN; },
    getAttribute: (a) => (a === "src" && N.loaded ? "app" : null),
    removeAttribute() {}, load() {}, addEventListener() {},
    pause() { A.command("pause", ""); },
    play() { A.command("play", ""); return Promise.resolve(); },
    // player.js sets volume x loudness here; the app levels loudness itself, so only the
    // volume slider goes across
    get volume() { return Player.volume; },
    set volume(v) { A.command("volume", String(Player.volume)); },
  };
  const dk = { el, t: null, i: -1, off: 0, level: 1, fade: 1, info: null, counted: true, failed: false, blob: null, token: null };
  Player.D = dk;
  Player.decks.splice(0, Player.decks.length, dk);

  // queues go to the app whole; a jump within the queue the app already has is just the index
  let sentQueue = null, sentLen = -1;
  const send = (fn, extra) => {
    sentQueue = S.pl.queue; sentLen = S.pl.queue.length;
    // (passAt, radioAt: where the times round and Keep Playing's songs start, as the app said and an edit here moved
    // them; shuf: the playlist each time round is shuffled by, with its Shuffle Settings: the app's QueueFill)
    const shuf = S.pl.shuf || null;
    A[fn](JSON.stringify({ tracks: S.pl.queue, index: S.pl.i, from: S.pl.from, shuffled: S.mode.shuffle, orig: S.pl.orig || null,
      passAt: S.pl.passAt || [], radioAt: S.pl.radioAt ?? null, fromList: !!S.pl.fromList, shuf, shufSettings: shuf && window.ppeShufGet ? window.ppeShufGet(shuf) : null, ...extra }));
  };
  const loaded = (t, at) => {
    Object.assign(N, { loaded: true, pos: at, at: Date.now(), dur: (t.duration || 0) / 1000 });
    dk.t = t; dk.i = S.pl.i;
  };

  Player.loadCurrent = () => {
    const t = Player.curTrack(); if (!t) return;
    const at = Player.resume?.t === t ? Player.resume.at : 0;
    Player.resume = null;
    if (S.pl.queue === sentQueue && S.pl.queue.length === sentLen) A.command("jump", JSON.stringify({ index: S.pl.i, at }));
    else send("setQueue", { at, play: true });
    loaded(t, at);
    Player.showTrack(t);
  };
  Player.seekTo = (sec) => {
    sec = Math.max(0, Math.min(sec, Player.length() - 0.5));
    A.command("seek", String(sec));
    Object.assign(N, { pos: sec, at: Date.now() });
    Player.onTime();
  };
  // (a book's go by chapter, as in player.js: these buttons only, the app's own controls go by file)
  // (Repeat One: the song again, player.js step. "on": Hub.kt moves on all the same)
  Player.step = (d, on) => (Player.isBook(Player.curTrack()) ? void Player.stepBook(d)
    : S.mode.repeat === "one" && !on ? Player.seekTo(0) : A.command(d > 0 ? "next" : "prev", on ? "on" : ""));  // the app restarts the track first, like here
  Player.restart = () => Player.seekTo(0);
  Player.togglePlay = () => {
    if (!Player.curTrack()) return;
    if (!N.loaded) return Player.loadCurrent();
    A.command(N.playing ? "pause" : "play", "");
  };
  Player.stopPlayer = () => {
    A.command("stop", "");
    N.loaded = false; N.playing = false; dk.t = null; sentQueue = null;
    S.pl = { queue: [], i: -1, from: "" };
    Player.resume = null; Player.forget();
    $("#player").hidden = true; $("#queue").hidden = true; Player.closeNowPlaying(); Player.markPlaying();
  };
  $("#pClose").onclick = () => Player.stopPlayer();
  Player.queueChanged = () => { Player.renderNav(); Player.renderQueue(); send("updateQueue"); };
  const setMode0 = Player.setMode;
  Player.setMode = (name) => {
    // (an app that fills its queue itself shuffles it itself too, from the list it goes round: it sends the queue back)
    if (name === "shuffle" && A.queueFill && Player.curTrack()) {
      S.mode.shuffle = !S.mode.shuffle;
      try { localStorage.setItem("ppe.mode", JSON.stringify(S.mode)); } catch {}
      Player.renderModes();
      return A.command("shuffle", String(S.mode.shuffle));
    }
    setMode0(name); A.command("repeat", S.mode.repeat);
  };
  const setRepeat0 = Player.setRepeat;
  Player.setRepeat = (v) => { setRepeat0(v); A.command("repeat", S.mode.repeat); };
  const settings0 = Player.playerSettings;
  Player.playerSettings = async () => { await settings0(); A.settings(JSON.stringify({ ...Player.PS, stream: Player.appQuality(Player.PS.stream) })); };
  // the app does these itself
  Player.schedulePreload = Player.updateAhead = Player.watchEnd = () => {};
  Player.reportNow = Player.reportSoon = Player.reportStopped = () => {};
  Player.countPlay = () => {};
  Player.saveQueue = Player.savePos = () => {};

  // The app's queue outlives this page (it may have been playing in the car), so it wins;
  // otherwise a queue remembered by this page from before is handed to the app, paused.
  const restore0 = Player.restoreQueue;
  Player.restoreQueue = () => {
    let s = null;
    try { s = JSON.parse(A.state()); } catch {}
    if (s?.queue?.length) { Player.restored = true; return window.ppeNative(s); }
    restore0();
    const t = Player.curTrack();
    if (!t) return;
    const at = Player.resume?.t === t ? Player.resume.at : 0;
    send("setQueue", { at, play: false });
    loaded(t, at);
    Player.resume = null;
  };

  window.ppeNative = (s) => {
    window.ppeNativeAt = performance.now();        // (when the app last said: mv.js waits for it after being away)
    if (s.failed) {                                // a song the app couldn't play (see Hub.onPlayerError)
      Player.tellFailed(S.pl.queue[s.failed.index], s.failed.how || (s.failed.next ? "skip" : "last"));
      return;
    }
    if (s.queue) {
      // the order before shuffling, made of the queue's own track objects (turning shuffle
      // off finds the current track in it by identity, see setMode)
      let orig = null;
      if (s.shuffled && s.orig) {
        const pool = new Map();
        for (const t of s.queue) pool.has(t.ratingKey) ? pool.get(t.ratingKey).push(t) : pool.set(t.ratingKey, [t]);
        orig = s.orig.map((t) => pool.get(t.ratingKey)?.shift() || t);
      }
      S.pl = { queue: s.queue, i: s.index, from: s.from || "", orig, shuf: S.pl.shuf || null,
        passAt: Array.isArray(s.passAt) ? s.passAt : [], radioAt: Number.isInteger(s.radioAt) ? s.radioAt : null };
      // (each song's number in Up Next, from the app's copy of the list; an app from before 20 Dec 2026 doesn't say)
      if (Array.isArray(s.nums) && s.nums.length === s.queue.length) { S.pl.numOf = new WeakMap(); s.queue.forEach((t, k) => S.pl.numOf.set(t, s.nums[k])); }
      sentQueue = S.pl.queue; sentLen = s.queue.length;
      if (S.mode.shuffle !== !!s.shuffled) S.mode.shuffle = !!s.shuffled;
    }
    if (typeof s.volume === "number") Player.showVolume(s.volume);   // (the app's own volume: the sliders follow)
    const rep = !!s.repeat && s.repeat !== S.mode.repeat;   // (changed from the lock screen, the car or the watch)
    if (rep) S.mode.repeat = s.repeat;
    if (s.queue || s.repeat) { try { localStorage.setItem("ppe.mode", JSON.stringify(S.mode)); } catch {} Player.renderModes(); }
    const was = N.playing;
    if (s.index >= 0 && s.index < S.pl.queue.length) S.pl.i = s.index;
    Object.assign(N, { playing: !!s.playing, pos: s.pos || 0, at: Date.now(), loaded: s.index >= 0 });
    if (s.dur > 0) N.dur = s.dur;
    const t = Player.curTrack();
    if (s.index < 0 || !t) {                       // the app stopped (or has nothing)
      if (dk.t) { dk.t = null; S.pl = { queue: [], i: -1, from: "" }; $("#player").hidden = true; Player.closeNowPlaying(); Player.markPlaying(); }
      return;
    }
    try {
      if (dk.t !== t) { dk.t = t; dk.i = S.pl.i; if (!s.dur) N.dur = (t.duration || 0) / 1000; Player.showTrack(t); }
      else if (s.queue || rep) Player.renderQueue();
    } finally {
      // (the buttons as the app is: whenever they show otherwise, not just when it changed,
      // so they catch up even if something above went wrong)
      if (was !== N.playing || (Player.playDrawn !== N.playing && !Player.remoteOn())) Player.renderPlayState();
      Player.onTime();
    }
  };
  // back on screen (the app was in the background): the buttons as the app is now. The app says nothing
  // to the page while it's in the background, so what's here may be from before: it's asked where its
  // player is now (any command makes it say; "state" does nothing else), and once more if it hasn't
  // answered in half a second (the page can show a moment before the app is listening again).
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    const back = performance.now();
    A.command("state", "");
    setTimeout(() => { if ((window.ppeNativeAt || 0) < back) A.command("state", ""); }, 500);
    if (N.loaded && !Player.remoteOn() && Player.playDrawn !== N.playing) Player.renderPlayState();
  });

  // Android's back button: close what's open, step back, or let the app go to the background
  window.ppeBack = () => {
    if ($("#dlg").open) { $("#dlg").close(); return true; }
    if (MV.back()) return true;
    if (!$("#who").hidden && W.entered) { if (!$("#whoAdd").hidden) showWho(); else hideWho(); return true; }
    if (typeof menuEl !== "undefined" && menuEl) { closeMenu(); return true; }
    // (selecting songs: it ends, the page stays - audit 2026-12-11. Only when that list is the one on show: one on a page
    // under Now Playing or the queue panel is left, and Back closes what's over it first - review 2026-12-11)
    const ms = window.MSel, sw = ms?.on ? ms.where : null, npUp = !$("#np").hidden, qUp = !$("#queue").hidden;
    if (sw && (sw === "npNext" ? npUp : !npUp && (sw === "qList" ? qUp : !qUp))) { ms.stop(); return true; }
    if (!$("#np").hidden) { Player.closeNowPlaying(); return true; }
    if (!$("#queue").hidden) { $("#qClose").click(); return true; }
    if (nav.i > 0) { history.back(); return true; }   // the page before
    if (document.body.classList.contains("m-detail") && !$("#btnBack").hidden) { $("#btnBack").click(); return true; }
    return false;
  };

  A.settings(JSON.stringify({ ...Player.PS, stream: Player.appQuality(Player.PS.stream) }));
  A.command("repeat", S.mode.repeat);
})();
