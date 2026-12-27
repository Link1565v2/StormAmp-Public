"use strict";
// Music videos (videos.py on the server: Plex's, matched to the songs).
// - Now Playing: a song with one plays it in the cover's square (a song with several
//   versions, say the original and a live one: the best for it, or the one chosen with the
//   versions button beside the film button, remembered for the song), and while it shows, the
//   video is what plays, its own sound and all: the song waits. Switched back to the cover
//   (the film button, remembered), Now Playing closed, or the app put away, the song carries
//   on from where the video was; back again, the video picks up from where the song is.
//   The player's controls (and the seek bar) work the video meanwhile. A tap on it pauses or plays it; the
//   full-screen button at the top of Now Playing takes it to full screen, and out of full screen is back to the
//   square (2026-12-05: the big view in between is only for where there's no full screen, an iPhone say).
// - An artist's page lists all of theirs; one of those plays over everything with its own
//   sound, the music paused, and the music carries on when it's closed.
// Music on another player (controlling one) shows the cover.
const MV = (() => {
  const btn = $("#npVideo");
  const byArtist = new Map();             // artistKey -> Promise of {videos, tracks} (or null)
  const known = new Map();                // artistKey -> the last {videos, tracks} the server gave (asking again failed: these)
  let cur = null;                         // an artist page's video showing: {t, wasPlaying, box, el}

  function artist(key) {
    if (!key || S.offline) return Promise.resolve(null);
    if (!byArtist.has(key)) {
      // (asking again failed, say the phone's network not back yet just after it woke: what was known
      // before, so the video showing isn't dropped for it)
      byArtist.set(key, api(`/api/videos/${key}`).then((d) => { if (d) known.set(key, d); return d; })
        .catch(() => { byArtist.delete(key); return known.get(key) || null; }));
      setTimeout(() => byArtist.delete(key), 60000);   // (asked again after a minute: a new video shows soon)
    }
    return byArtist.get(key);
  }
  // ---- a video this device can't play as it is (AV1 or Opus on an iPhone, say): Plex converts
  // it as it goes (HLS, H.264 and AAC: app.py _api_video_hls), 2026-11-16. Asked of the browser
  // by the file's format first; and a file that errors anyway gets the same, once.
  const CODEC = { av1: "av01.0.08M.08", vp9: "vp09.00.40.08", h264: "avc1.640028", hevc: "hvc1.1.6.L120.90",
    aac: "mp4a.40.2", opus: "opus", mp3: "mp3", ac3: "ac-3", eac3: "ec-3", flac: "flac" };
  const BOX = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/mp4", webm: "video/webm", mkv: "video/x-matroska" };
  const probe = document.createElement("video");
  const hlsOk = () => !!probe.canPlayType("application/vnd.apple.mpegurl");
  function asIs(v) {
    const vc = CODEC[(v.videoCodec || "").toLowerCase()], ac = CODEC[(v.audioCodec || "").toLowerCase()];
    if (!vc) return true;                          // (a format not known here: tried as it is)
    return !!probe.canPlayType(`${BOX[(v.container || "mp4").toLowerCase()] || "video/mp4"}; codecs="${ac ? `${vc}, ${ac}` : vc}"`);
  }
  const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const fileUrl = (a, v) => `/api/video/${a}/${v.ratingKey}`;
  const hlsUrl = (a, v, id) => `/api/video/${a}/${v.ratingKey}/hls/start.m3u8?s=${id}`;
  // Plex stops converting it (it would anyway, a little later)
  const hlsStop = (a, v, id) => { if (id) fetch(`/api/video/${a}/${v.ratingKey}/hls/stop?s=${id}`, { keepalive: true, headers: { "X-PPE": "1" } }).catch(() => {}); };
  // where an element gets it from: the file, or Plex's conversion; null: neither will play here
  function pick(a, v, convert = !asIs(v)) {
    if (!convert) return { src: fileUrl(a, v), hls: null };
    if (!hlsOk()) return null;
    const id = newId();
    return { src: hlsUrl(a, v, id), hls: id };
  }
  const NO_FORMAT = "This music video's format can't play on this device";

  // The server says when an artist's videos changed in Plex (a download landed, Plex looked
  // again): what's kept of them here is dropped, and the song playing looks again. (On the
  // first word, changes from before this page are just noted.)
  const told = new Map();
  let toldOnce = false;
  function changed(map) {
    if (!map || typeof map !== "object") return;
    let now = false;
    for (const [k, at] of Object.entries(map)) {
      const was = told.get(k);
      told.set(k, at);
      if (was === at || (was === undefined && !toldOnce)) continue;
      byArtist.delete(k); known.delete(k);
      if (curTrack()?.artistKey === k) now = true;
    }
    toldOnce = true;
    if (now) sync();
  }
  // a song's videos (a song can have several: say, the original and a remaster)
  async function forTrack(t) {
    if (!t || isTidal(t) || isBook(t)) return [];
    const d = await artist(t.artistKey);
    return d ? (d.tracks[t.ratingKey] || []).map((id) => d.videos.find((v) => v.ratingKey === id)).filter(Boolean) : [];
  }

  // ---- Now Playing's square
  const np = $("#np"), art = $("#npArt");
  let on = false;
  try { on = localStorage.getItem("ppe.mvOn") === "1"; } catch {}
  let has = false, hasFor = null, toldV = "";   // (for another app controlling this player: remoteState, below)
  // sq: the square's video {el, t, v, big (the enlarged box)}; own: the video is playing the
  // song now (the song itself paused); carry: the next song's video should play (the last
  // one was playing when the song changed)
  let sq = null, own = false, carry = false;
  // The app put away (2026-11-23: switching apps, the screen locked, minimised, another tab): the song takes
  // over at once, from where the video was, playing if it was (away). It has to be at once: Android's
  // WebView pauses a video the moment the page is hidden (tried on the emulator: 0.01 s later), and
  // Safari stops it too, so anything that waits first (asking the server for the artist's videos) finds
  // it already paused and the music would stop. A pause the page didn't ask for, just before, still
  // counts as playing (sysPaused). Back again, the video picks up from where the song is (backAt: when;
  // inside the Android app, once the app has said where its player is now, see fresh). awayBig: it was big.
  let backAt = 0, awayBig = false, handedAt = 0, takeTimer = 0;
  let pipBig = false, pipViz = false, toldApp = null;   // (picture-in-picture, below)
  // the whole screen can be had here (not on an iPhone, nor in an older Android app)
  const canFull = () => document.fullscreenEnabled !== false && !!document.documentElement?.requestFullscreen && (!window.StormAmpApp || !!window.StormAmpApp.fullScreenVideo);
  // a tap on the video in the square: pause or play (2026-12-05; it made it big before)
  const tapSquare = () => { if (sq && !sq.big) togglePlay(); };
  // A new song that has a video (2026-12-05): the song waits, silent, till its video can play, and the video then
  // starts from its beginning. (Before, the song began, stopped as the video took over a moment in, and the video
  // skipped to there.) hold: the song being held so; newT: the song the player has just gone on to. Let go after 8 s
  // if the video still can't play (the song plays, the video takes over when it can, as before), and by a press of
  // play / pause, the app put away or Now Playing closed.
  let hold = null, holdTimer = 0, lastT = null, newT = null, newAt = 0;
  function unhold(play) {
    if (!hold) return;
    hold = null; clearTimeout(holdTimer);
    if (play && !own && D.el.paused && !remoteOn()) songToggle();
  }
  const sysPaused = () => !!sq?.sysPauseAt && performance.now() - sq.sysPauseAt < 2000;
  // where the video is (while it's being loaded again after a lost read, where it's going: see the error handler)
  const vnow = () => (sq ? sq.reAt ?? sq.el.currentTime ?? 0 : 0);
  const bad = new Set();                  // videos that wouldn't play (this session): not offered again

  // The song's video to show: the version chosen for it (the versions button, remembered),
  // else the server's best for it (the one from its album, as live as it is, then by length).
  let picks = {};
  try { picks = JSON.parse(localStorage.getItem("ppe.mvPick")) || {}; } catch {}
  const best = (list, t) => list.find((v) => v.ratingKey === picks[t.ratingKey]) || list[0];
  function choose(t, v, list) {
    if (v === list[0]) delete picks[t.ratingKey]; else picks[t.ratingKey] = v.ratingKey;
    const ks = Object.keys(picks);
    for (const k of ks.slice(0, Math.max(0, ks.length - 500))) delete picks[k];
    try { localStorage.setItem("ppe.mvPick", JSON.stringify(picks)); } catch {}
    if (sq && sq.v !== v) { give(); hideSquare(true); }   // (the song carries on from the video; the other takes over from there)
    sync();
  }
  const verName = (v) => v.variant || v.title;
  const pickBtn = $("#npVideoPick");
  pickBtn.onclick = async () => {
    const t = curTrack();
    const list = (await forTrack(t)).filter((v) => !bad.has(v.ratingKey));
    if (curTrack() !== t || list.length < 2) return;
    const now = best(list, t);
    popMenu(pickBtn, list.map((v) => [`${v === now ? "✓ " : ""}${verName(v)} · ${fmtDur(v.duration)}${v.live ? " · live" : ""}`, () => choose(t, v, list)]));
  };
  // Where the song is in the video (2026-11-23): the server matches the two by their sound (mvalign.py),
  // sq.map: [[from, to, offset]] in the song's seconds (song time + offset = video time), with gaps where a
  // part of the song isn't in the video; [] when no part of it was found (another recording: a live video,
  // say), and then the lyrics aren't timed by it (untimed). Till it's known, or if it can't be (the server
  // without ffmpeg or NumPy, the files not on it), a video much longer than its song is taken to have an
  // intro that long. From the song's start, the video starts at its own (intro and all).
  const offset = () => {
    if (!sq) return 0;
    const extra = (sq.el.duration || sq.v.duration / 1000) - (sq.t.duration || 0) / 1000;
    return extra > 5 ? extra : 0;
  };
  const songLen = () => (sq?.t.duration || 0) / 1000;
  const mapped = () => (sq?.map?.length ? sq.map : null);
  function toVideo(sec) {
    if (sec < 1) return 0;
    const m = mapped();
    if (!m) return sec + offset();
    for (const [a, b, off] of m) {
      if (sec < a) return Math.max(0, a + off);    // (a part of the song cut from the video: on to where it goes on)
      if (sec < b) return Math.max(0, sec + off);
    }
    return Math.max(0, sec + m[m.length - 1][2]);
  }
  function toSong(vsec) {
    const m = mapped();
    let s = 0;
    if (!m) s = vsec - offset();
    else for (const [a, b, off] of m) {            // (before the song: its start; a scene with no song: where it stopped)
      if (vsec < a + off) break;
      s = Math.min(vsec - off, b);
    }
    return Math.max(0, Math.min(s, songLen() - 0.5));
  }
  function getMap(t, v) {
    const want = sq;
    api(`/api/video/${t.artistKey}/${v.ratingKey}/align/${t.ratingKey}`)
      .then((d) => {
        if (sq !== want || !Array.isArray(d?.segments)) return;
        // (it came after the video had started, placed the rough way: moved to where the song is by it)
        const at = own && !sq.el.seeking && sq.reAt == null ? toSong(sq.el.currentTime) : null;
        sq.map = d.segments;
        if (at != null && mapped()) {
          const nv = toVideo(at);
          if (Math.abs(nv - sq.el.currentTime) > 0.5) { try { sq.el.currentTime = nv; } catch {} onTime(); }
        }
      })
      .catch(() => {});                            // (the rough way, then)
  }

  async function sync() {
    const t = curTrack();
    if (t && t !== lastT) { if (lastT) { newT = t; newAt = performance.now(); } lastT = t; }
    if (hold && hold !== t) unhold(false);
    // (controlling another player: the film button is that player's, drawn by remote.js videoBtn)
    if (remoteOn() || !t) { unhold(false); has = false; hasFor = null; if (!remoteOn() || !window.ppeRemote?.videoBtn?.()) btn.hidden = true; pickBtn.hidden = true; hideSquare(true); tellRemote(); return; }
    if (sq && sq.t !== t) {                      // a different song: its own video (or none)
      if (own) carry = !sq.el.paused;
      release();                                 // (the song player has the new song already)
      hideSquare(true);
    }
    const list = (await forTrack(t)).filter((v) => !bad.has(v.ratingKey));
    if (curTrack() !== t || remoteOn()) return;
    has = !!list.length; hasFor = t;
    btn.hidden = !list.length;
    btn.classList.toggle("on", on && !!list.length);
    btn.setAttribute("aria-pressed", String(on));
    btn.title = !list.length ? "" : on ? "Show the cover (the song plays on)" : "Show the music video";
    pickBtn.hidden = !on || list.length < 2;
    if (list.length > 1) {
      const v = best(list, t);
      pickBtn.querySelector("span").textContent = list.length;
      pickBtn.title = `${list.length} versions of this video. Showing: ${verName(v)}`;
    }
    if (on && list.length && !np.hidden && !document.hidden) {
      if (!sq && !own && !hold && t === newT && performance.now() - newAt < 5000 && position() < 5) {
        hold = t; carry = true;
        if (!D.el.paused) songToggle();            // (not started yet: playState stops it when it does)
        holdTimer = setTimeout(() => unhold(true), 8000);
      }
      newT = null;
      showSquare(t, best(list, t));
    } else {
      unhold(false);                               // (carry is set: the song plays, just below)
      // (the video was playing and this song has none, or it isn't shown: the song plays, as the video was.
      // 2026-11-23: a video ending onto a song with no video left that song paused, in picture-in-picture too)
      const go = carry && !own;
      give(); hideSquare(); carry = false;
      if (go && D.el.paused && !remoteOn() && !document.hidden) songToggle();
    }
    tellRemote();
  }
  // This player's videos as another app controlling it sees them (remote.js stateNow, 17 Dec 2026): on (its film
  // button's choice), has (the song playing has a video it can show), shown (one's showing now). Told when it changes.
  // (has: also with Now Playing closed, when sync doesn't run, so it's looked up here for a new song, and told once known)
  const remoteState = () => { hasCheck(); return { on, has: has && hasFor === curTrack(), shown: !!sq && !sq.el.hidden }; };
  function hasCheck() {
    const t = curTrack();
    if (t === hasFor || remoteOn()) return;
    hasFor = t; has = false;
    if (t) forTrack(t).then((list) => { if (curTrack() !== t || hasFor !== t) return; has = list.some((v) => !bad.has(v.ratingKey)); tellRemote(); }).catch(() => {});
  }
  function tellRemote() {
    const k = JSON.stringify(remoteState());
    if (k === toldV) return;
    toldV = k;
    window.ppeRemote?.changed?.();
  }
  // ...and its "video" command: the same as a press of the film button here (kept, for every song with a video).
  // Turned on, Now Playing opens if it's closed, as it's only there that a song's video shows.
  function setOn(v) {
    v = !!v;
    if (v !== on) { on = v; try { localStorage.setItem("ppe.mvOn", on ? "1" : "0"); } catch {} }
    if (on && np.hidden && curTrack() && !remoteOn() && typeof openNowPlaying === "function") openNowPlaying();
    sync();
  }

  function showSquare(t, v) {
    if (!sq) {
      const el = document.createElement("video");
      el.className = "np-viz np-sqvid";
      el.muted = true; el.playsInline = true; el.preload = "auto";
      el.setAttribute("playsinline", "");
      el.title = "Tap to pause or play";
      const how = pick(t.artistKey, v);
      if (!how) {                                  // (can't play it, and nothing here plays Plex's conversion)
        bad.add(v.ratingKey);
        toast(NO_FORMAT, 6000);
        if (curTrack() === t) setTimeout(sync, 0);
        return;
      }
      sq = { el, t, v, big: null, hls: how.hls, src: how.src, played: false, sysPauseAt: 0, renews: 0, map: null, reAt: null, retried: [] };
      getMap(t, v);
      // (every pause asked for here is marked, so one with no mark is the system's: the page hidden)
      const stop = el.pause.bind(el);
      el.pause = () => { el.askedAt = performance.now(); stop(); };
      el.addEventListener("canplay", () => { if (sq?.el === el && !el.hidden && !own) take(); });
      el.addEventListener("timeupdate", () => { if (own && sq?.el === el) onTime(); });
      el.addEventListener("playing", () => { if (sq?.el === el) { sq.played = true; sq.sysPauseAt = 0; } });
      el.addEventListener("play", () => { if (own) renderPlayState(); tellApp(); });
      el.addEventListener("pause", () => {
        if (sq?.el === el && !(el.askedAt != null && performance.now() - el.askedAt < 500) && !el.ended) sq.sysPauseAt = performance.now();
        if (own) renderPlayState();
        tellApp();
      });
      el.addEventListener("ended", () => {
        if (!own || sq?.el !== el) return;
        if (S.mode.repeat === "one") { el.currentTime = 0; return void el.play().catch(() => {}); }   // (the song again, its video with it)
        carry = true; release(); step(1);        // on to the next song (its video, if it has one)
      });
      // It wouldn't play: the cover again (the song carrying on), and the artist's videos asked
      // for again. One whose file has gone (deleted, renamed) is left out by the server now:
      // the song's other video shows instead, if it has one, with nothing to say. Only a video
      // still there that can't play here is said so.
      el.addEventListener("error", async () => {
        if (sq?.el !== el) return;
        const st = sq.t, sv = sq.v;
        // A file that was playing and lost its read (2026-11-23: on the Fold, a jump far into an AV1 video, "PIPELINE_ERROR_READ"):
        // the same file again from that spot, the video keeping the song (handing over to the song and then to
        // Plex's conversion took seconds and lost the place). Twice in half a minute at most, then as below.
        const now = performance.now();
        sq.retried = sq.retried.filter((x) => now - x < 30000);
        if (!sq.hls && sq.played && sq.retried.length < 2) {
          sq.retried.push(now);
          const go = !el.paused || sysPaused(), at0 = vnow();
          sq.reAt = at0; sq.played = false;
          el.addEventListener("loadedmetadata", () => {
            if (sq?.el !== el) return;
            const at = sq.reAt ?? at0;
            sq.reAt = null;
            try { el.currentTime = Math.max(0, Math.min(at, (el.duration || at + 1) - 0.5)); } catch {}
            if (go && own) el.play().catch(() => give());
            if (own) onTime();
          }, { once: true });
          el.src = sq.src;
          return;
        }
        // Plex's conversion that played before and has stopped (Plex lets one go that isn't read for a
        // while: the app put away, then back): a new one, from where it was, twice at most
        if (sq.hls && sq.played && sq.renews < 2 && hlsOk()) {
          const wasOwn = own;
          if (own) give();                         // (the song keeps the place; the new one takes over from it)
          hlsStop(st.artistKey, sv, sq.hls);
          sq.renews++; sq.played = false;
          sq.hls = newId();
          el.src = hlsUrl(st.artistKey, sv, sq.hls);
          carry = (wasOwn && !D.el.paused) || !!hold;   // (review 5 Dec 2026: a song held for it still plays when it's ready)
          return;
        }
        // the file wouldn't play here after all: Plex's conversion of it instead, once
        if (!sq.hls && hlsOk()) {
          const wasOwn = own;
          if (own) give();
          sq.hls = newId();
          el.src = hlsUrl(st.artistKey, sv, sq.hls);
          carry = wasOwn || !!hold;                // (review 5 Dec 2026: a held song isn't left paused)
          return;
        }
        hlsStop(st.artistKey, sv, sq.hls);
        bad.add(sv.ratingKey);
        give(); hideSquare(true);
        byArtist.delete(st.artistKey);
        const still = (await forTrack(st)).some((x) => x.ratingKey === sv.ratingKey);
        if (still) toast("This music video won't play here");
        if (curTrack() === st) sync();
      });
      el.onclick = tapSquare;
      el.poster = art.currentSrc || art.src || "";   // (the cover, till the video's first frame)
      el.src = how.src;
      art.after(el);
    }
    if (sq.el.hidden) { sq.el.hidden = false; if (sq.el.readyState >= 3) take(); }
    place();
    Viz?.sync?.();
  }
  // drop: forget the video too (else it's kept, paused, to come back to)
  function hideSquare(drop = false) {
    if (!sq) return;
    release();                                   // (give() first, for the song to carry on from it)
    if (sq.big) shrink();
    sq.el.pause();
    sq.el.hidden = true;
    art.classList.remove("mv-under");
    if (drop) { hlsStop(sq.t.artistKey, sq.v, sq.hls); sq.el.removeAttribute("src"); sq.el.load(); sq.el.remove(); sq = null; }
    Viz?.sync?.();
    pipFill();
  }
  // the video exactly over the cover (the cover hidden under it, so none of it shows round the edges)
  const place = () => {
    const over = !!sq && !sq.el.hidden && !sq.big;
    art.classList.toggle("mv-under", over);
    if (over) Object.assign(sq.el.style, { left: `${art.offsetLeft}px`, top: `${art.offsetTop}px`, width: `${art.offsetWidth}px`, height: `${art.offsetHeight}px` });
  };

  // the video takes over from the song: from where the song is, playing if it was
  function take() {
    clearTimeout(takeTimer); takeTimer = 0;
    if (own || !sq || sq.el.hidden || document.hidden) return;
    if (!fresh()) { takeTimer = setTimeout(take, 150); return; }   // (the app hasn't said where its player is yet)
    if (sq.t !== curTrack()) { sync(); return; }   // (the song moved on while away)
    const el = sq.el;
    const playing = carry || !D.el.paused;
    carry = false;
    const at = hold === sq.t ? 0 : toVideo(position());   // (a new song held for it: from the video's start)
    hold = null; clearTimeout(holdTimer);
    if (!D.el.paused) songToggle();               // the song waits
    own = true;
    // (the seek bar, its times and the lock screen go by the video itself: player.js shownPos)
    mvOwn = { pos: () => toSong(vnow()), playing: () => !el.paused,
      vpos: () => vnow(), vlen: () => (isFinite(el.duration) && el.duration) || sq?.v.duration / 1000 || 0,
      vseek: (sec) => vAt(sec), toSong, untimed: () => !!sq?.map && !sq.map.length };
    el.muted = false;
    el.volume = Math.max(0, Math.min(1, volume));
    try { el.currentTime = Math.min(at, (el.duration || 1) - 0.5); } catch {}
    if (playing) el.play().catch(() => { give(); });   // (it couldn't: the song plays on)
    else if (!el.paused) el.pause();               // (Android's WebView starts again a video it paused itself)
    renderPlayState(); onTime();
    if (awayBig && !sq.big) { awayBig = false; enlarge(); }   // (big when the app was put away: big again)
    else if (document.body.classList.contains("pip") && !sq.big && !cur) { enlarge(); pipBig = true; }   // (still in the little window: alone in it again)
    tellApp();
  }
  // Inside the Android app, the app tells the page where its player is (native.js), but not while it's in
  // the background: back on screen, what the page knows may be from before (the song paused from the lock
  // screen since, or on to the next). So a video taking over just after waits for the app's word (it's asked
  // for at once), a second and a half at most.
  const fresh = () => !window.StormAmpApp || !backAt || (window.ppeNativeAt || 0) > backAt || performance.now() - backAt > 1500;
  // the song takes back over from the video: from where the video was, playing if it was
  function give(away = false) {
    if (!own || !sq) return;
    const el = sq.el, playing = !el.paused || (away && sysPaused()), at = toSong(vnow());
    release();
    el.pause();
    songSeek(at);
    if (playing && D.el.paused) { songToggle(); handedAt = performance.now(); }
    renderPlayState(); onTime();
    tellApp();
  }
  // just let go (the song player has moved on itself)
  function release() {
    if (!own) return;
    own = false; mvOwn = null;
    if (sq) { sq.el.muted = true; }
  }

  // the player's controls: the video's while it plays the song
  const songToggle = togglePlay, songSeek = seekTo;
  togglePlay = () => {
    if (!own) { unhold(false); return songToggle(); }
    sq.el.paused ? sq.el.play().catch(() => {}) : sq.el.pause();
  };
  seekTo = (sec) => {
    if (!own) return songSeek(sec);
    vAt(toVideo(Math.max(0, sec)));
  };
  // the video to a place in it (while it's being loaded again, where it goes once it's loaded)
  function vAt(sec) {
    const el = sq.el;
    sec = Math.max(0, Math.min(sec, (isFinite(el.duration) && el.duration ? el.duration : sec + 1) - 0.5));
    if (sq.reAt != null) sq.reAt = sec;
    else try { el.currentTime = sec; } catch {}
    onTime();
  }
  // the song started while the video plays it (a lock screen's or the car's ▶, a new song
  // loading): the song waits, the video plays
  function playState() {
    tellApp();                                   // (picture-in-picture showing the song, not a video: its button)
    if (!own) {                                  // (a new song held till its video is ready starts: it waits)
      if (hold && hold === curTrack() && !D.el.paused) songToggle();
      return;
    }
    if (sq.t !== curTrack()) {                   // a different song (next, previous, chosen): the
      carry = !sq.el.paused;                     // video gives way to it till its own is ready
      release(); sq.el.pause();
      return;
    }
    if (!D.el.paused) { songToggle(); if (sq.el.paused) sq.el.play().catch(() => {}); }
    sq.el.volume = Math.max(0, Math.min(1, volume));
  }

  // big: the same video over everything (so it carries on where it was)
  function enlarge() {
    if (!sq || sq.big) return;
    const box = document.createElement("div");
    box.className = "mv-box";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Music video");
    const full = canFull();
    box.innerHTML = `<div class="mv-top"><div class="mv-title">${esc(sq.v.title)}${sq.v.variant ? ` <span class="muted small">${esc(sq.v.variant)}</span>` : ""}</div>
      ${full ? `<button class="ghost icon mv-close mv-full" aria-label="Full screen" title="Full screen"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button>` : ""}
      <button class="ghost icon mv-close mv-x" aria-label="Back to Now Playing" title="Back (Esc)">✕</button></div>
      <div class="mv-stage"></div>
      <div class="muted small mv-note">Tap ✕ to go back.</div>`;
    sq.el.classList.replace("np-viz", "mv-video");
    sq.el.removeAttribute("style");
    box.querySelector(".mv-stage").append(sq.el);
    box.querySelector(".mv-x").onclick = shrink;
    // the song's seek bar and Previous, Play / Pause, Next under it (fullctl.js; Play / Pause was at the top before,
    // 2026-12-01). In full screen they and the top row are over the video, shown by a tap or the mouse moving and gone
    // after a while, as the full-screen visualiser's
    let idleT = 0;
    let idleAt = 0;
    const idle = () => { clearTimeout(idleT); idleAt = Date.now(); box.classList.add("idle"); };
    const wake = () => { box.classList.remove("idle"); clearTimeout(idleT); idleT = setTimeout(idle, 2500); };
    box.querySelector(".mv-stage").after(fullControls(wake));
    // (a press: were the controls hidden - not if still fading away: the tap was to hide them - and was it a finger?
    // Noted for the tap below, which is what shows or hides them; a press only keeps showing ones there)
    let tapIdle = false, tapTouch = false;
    box.addEventListener("pointerdown", (ev) => {
      tapTouch = ev.pointerType !== "mouse";
      tapIdle = box.classList.contains("idle") && Date.now() - idleAt >= 400;
      if (!tapTouch || !box.classList.contains("idle")) wake();
    }, true);
    box.addEventListener("pointermove", (ev) => { if (ev.pointerType !== "touch" && !(tapTouch && Date.now() - idleAt < 400)) wake(); });   // (not a finger's slip, nor a pen's just after its tap)
    box.addEventListener("fullscreenchange", wake);
    box.addEventListener("focusin", (ev) => { if (ev.target.matches(":focus-visible")) wake(); });   // (the keyboard: hidden buttons gone to are seen)
    const fb = box.querySelector(".mv-full");
    if (fb) fb.onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : box.requestFullscreen())?.catch?.(() => {}); };
    // a click on the video (2026-12-05): pause or play, as in the square. A finger's tap in full screen hides the
    // controls over it, or shows them (2026-12-19, the user's: it paused before; Play / Pause is among them), as the
    // full-screen visualiser's (viz.js toggleAll). Where there's no full screen nothing's over it: a tap pauses
    sq.el.onclick = () => {
      if (document.fullscreenElement === box && tapTouch) return tapIdle ? wake() : idle();
      togglePlay();
    };
    // (made full screen from Now Playing's top button: out of full screen is back to Now Playing, not the big view)
    box.addEventListener("fullscreenchange", () => {
      if (!sq || sq.big !== box || !sq.viaTop) return;
      if (document.fullscreenElement === box) sq.wasFull = true;
      else if (sq.wasFull) shrink();
    });
    document.body.append(box);
    fullControlsAdded(box);
    document.body.classList.add("mv-open");
    sq.big = box;
    place();
    playIcon();
    pipFill();
  }
  function shrink() {
    if (!sq?.big) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    sq.el.classList.replace("mv-video", "np-viz");
    art.after(sq.el);
    sq.big.remove(); sq.big = null; sq.viaTop = sq.wasFull = false;
    document.body.classList.remove("mv-open");
    sq.el.onclick = tapSquare;
    place();
    pipFill();
  }
  // Now Playing's full-screen button while the video's in the square (viz.js shows it and calls this, 2026-12-05):
  // big and the whole screen at once; where there's no full screen (an iPhone, an older app), just big
  const square = () => !!sq && !sq.el.hidden;
  function fullScreen() {
    if (!square()) return;
    if (!sq.big) { enlarge(); sq.viaTop = true; }
    const box = sq.big;
    if (!box.querySelector(".mv-full") || !box.requestFullscreen || document.fullscreenElement) return;
    try { box.requestFullscreen()?.catch?.(() => {}); } catch {}
  }
  function playIcon() {
    const pb = sq?.big?.querySelector(".mv-play"); if (!pb) return;
    const playing = !audio.paused;
    if (pb.dataset.on === String(playing)) return;
    pb.dataset.on = String(playing);
    pb.innerHTML = `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${playing ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M8 5v14l11-7z"}"/></svg>`;
  }

  btn.onclick = () => {
    if (remoteOn()) return void window.ppeRemote?.videoClick?.();   // (another player's videos: remote.js)
    on = !on;
    try { localStorage.setItem("ppe.mvOn", on ? "1" : "0"); } catch {}
    sync();
  };
  new MutationObserver(sync).observe(np, { attributes: true, attributeFilter: ["hidden"] });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) away();
    else { backAt = performance.now(); sync(); }
  });
  // put away: the song takes over now (see backAt), the video kept, paused, to come back to
  function away() {
    clearTimeout(takeTimer); takeTimer = 0;
    unhold(true);                                // (a song held for its video: it plays, the app's away)
    if (!sq || sq.el.hidden) return;
    awayBig = !!sq.big && !pipBig && !canFull();   // (where there's full screen, back to the square: it can't be asked for again without a tap)
    if (own) give(true);
    hideSquare();
    carry = false;
    tellRemote();
  }
  window.addEventListener("resize", place);
  if (window.ResizeObserver) new ResizeObserver(place).observe(art);   // (the cover loading, the layout changing)

  // ---- picture-in-picture (the Android app, 2026-11-23): the app goes into it when Home is pressed while a
  // video plays (it's told, tellApp), and says so (ppePip): the video big, nothing else showing; out of it,
  // as it was; the little window closed: the video stops (the song too, if it had only just taken over).
  function tellApp() {
    const A = window.StormAmpApp;
    if (!A?.videoState) return;
    const el = cur?.el || (sq && !sq.el.hidden ? sq.el : null);
    // (in the little window with no video, the visualiser or the cover in it: the song's play / pause for its
    // button, and the window's shape: wide for the visualiser, square for the cover)
    const song = !el && document.body.classList.contains("pip");
    const playing = song ? !!curTrack() && !audio.paused : !!el && !el.paused;
    const w = song ? (pipViz ? 16 : 1) : el?.videoWidth || 0, h = song ? (pipViz ? 9 : 1) : el?.videoHeight || 0;
    const now = `${playing}:${w}x${h}`;
    if (now === toldApp) return;
    toldApp = now;
    try { A.videoState(playing, w, h); } catch {}
  }
  // In the little window with no video in it (2026-11-23: on to a song with none): the visualiser full, if
  // it's on, else just the cover, filling it. Out of the little window, or a video in it again: as it was.
  function pipFill() {
    const inPip = document.body.classList.contains("pip");
    const fill = inPip && !cur && !sq?.big;
    const V = typeof Viz !== "undefined" ? Viz : null;   // (viz.js loads after this file)
    if (fill && !pipViz && V?.running?.() && !V.full()) { V.enterFull(false); pipViz = !!V.full(); }
    else if (!fill && pipViz) { pipViz = false; V?.leaveFull?.(); }
    document.body.classList.toggle("pip-art", fill && !V?.full?.());
    tellApp();
  }
  // The zoom (2026-11-23): the WebView keeps what's in view as its window grows, so coming back from the little
  // window left the whole page zoomed in (1.8x, on the emulator at the Fold's size). So no zooming in while it's
  // little and as it grows; then, at full size, the zoom put to exactly 1 and pinching in allowed again.
  const vpMeta = document.querySelector?.('meta[name="viewport"]'), vpWas = vpMeta?.content;
  let pipZoomTimer = 0;
  function pipZoom(state) {
    if (!vpMeta) return;
    clearTimeout(pipZoomTimer);
    vpMeta.content = `${vpWas}, maximum-scale=1`;
    if (state === "on") return;
    pipZoomTimer = setTimeout(() => {
      vpMeta.content = `${vpWas}, minimum-scale=1, maximum-scale=1`;
      // (never below 1 from here: put back as it was, it came out at 0.98 every other time. Pinching in still works)
      pipZoomTimer = setTimeout(() => { vpMeta.content = `${vpWas}, minimum-scale=1`; }, 200);
    }, 800);
  }
  window.ppePip = (state) => {
    if (state === "toggle") {                      // (the little window's pause / play)
      if (cur) cur.el.paused ? cur.el.play().catch(() => {}) : cur.el.pause();
      else if (curTrack()) togglePlay();          // (the video's, or the song's with no video showing)
      return;
    }
    document.body.classList.toggle("pip", state === "on");
    pipZoom(state);
    if (state === "on") {
      if (sq && !sq.el.hidden && !sq.big && !cur) { enlarge(); pipBig = true; }
      pipFill(); setTimeout(pipFill, 400);        // (the visualiser comes back a moment after the video goes)
      return;
    }
    if (pipBig) { pipBig = false; shrink(); }
    pipFill();
    if (state === "gone") {
      if (cur) cur.el.pause();
      if (own && !sq.el.paused) sq.el.pause();
      else if (!own && !D.el.paused && performance.now() - handedAt < 3000) songToggle();
    }
  };

  // Android's back / Esc: out of the big view, or the artist page's video
  function back() {
    if (cur) { close(true); return true; }
    if (sq?.big) { shrink(); return true; }
    return false;
  }

  const videoInfo = (v) => [fmtDur(v.duration), res(v)].filter(Boolean).join(" · ");
  function res(v) {
    const h = Math.min(v.width || 0, v.height || 0) || 0;
    if (/^(4k|2160)/i.test(v.resolution || "") || h >= 1600) return "4K";
    if (h >= 1000 || v.resolution === "1080") return "HD 1080p";
    if (h >= 700 || v.resolution === "720") return "HD 720p";
    return v.resolution ? (/^\d+$/.test(v.resolution) ? `${v.resolution}p` : v.resolution.toUpperCase()) : "";
  }

  // ---- an artist's page's video: over everything, with its own sound, what was playing
  // waiting (the song, or Now Playing's video) and carrying on when it's closed
  function open(artistKey, v) {
    close(false);
    const wasPlaying = !!curTrack() && !audio.paused && !remoteOn();
    const box = document.createElement("div");
    box.className = "mv-box";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Music video");
    box.innerHTML = `<div class="mv-top"><div class="mv-title">${esc(v.title)}${v.variant ? ` <span class="muted small">${esc(v.variant)}</span>` : ""}</div>
      <button class="ghost icon mv-close mv-x" aria-label="Close the video" title="Close (Esc)">✕</button></div>
      <video class="mv-video" controls autoplay playsinline preload="auto"></video>
      <div class="muted small mv-note"></div>`;
    const el = box.querySelector("video");
    // (older versions of the app have no full screen for it)
    if (window.StormAmpApp && !window.StormAmpApp.fullScreenVideo) el.setAttribute("controlsList", "nofullscreen");
    let how = pick(artistKey, v);
    if (how) el.src = how.src;
    el.volume = Math.max(0.05, Math.min(1, volume));
    document.body.append(box);
    document.body.classList.add("mv-open");
    cur = { wasPlaying, box, el, artistKey, v, hls: how?.hls || null };
    if (wasPlaying) togglePlay();
    box.querySelector(".mv-x").onclick = () => close(true);
    box.querySelector(".mv-note").textContent = videoInfo(v);
    el.addEventListener("ended", () => close(true));
    for (const ev of ["play", "pause", "loadedmetadata"]) el.addEventListener(ev, tellApp);
    el.addEventListener("error", () => {
      if (cur?.el !== el) return;
      if (!how?.hls && hlsOk()) {                  // (the file won't play here: Plex's conversion of it, once)
        how = pick(artistKey, v, true);
        cur.hls = how.hls;
        el.src = how.src;
        el.play().catch(() => {});
        return;
      }
      const e = el.error;
      box.querySelector(".mv-note").textContent = `This video won't play here${e?.code === 4 ? " (its format isn't supported on this device)" : ""}.`;
    });
    if (!how) box.querySelector(".mv-note").textContent = NO_FORMAT + ".";
    else el.play().catch(() => {});
  }
  // resume: what was playing carries on
  function close(resume) {
    if (!cur) return;
    const c = cur; cur = null;
    hlsStop(c.artistKey, c.v, c.hls);
    c.el.pause(); c.el.removeAttribute("src"); c.el.load();
    c.box.remove();
    document.body.classList.remove("mv-open");
    tellApp();
    if (resume && c.wasPlaying && curTrack() && audio.paused && !remoteOn()) togglePlay();
  }

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !document.fullscreenElement && (cur || sq?.big)) { ev.stopImmediatePropagation(); ev.preventDefault(); back(); }
  }, true);

  // An artist's page: their videos, as a row of pictures
  async function artistSection(key, into) {
    const d = await artist(key);
    const name = into.querySelector(".br-head .meta strong")?.textContent?.trim() || "the artist";
    // (every music video Tidal and YouTube Music have of theirs, in one list: ytvideo.js, 16 Dec 2026; with only one of
    // the two allowed, that one's)
    const yb = typeof YTV !== "undefined" && YTV.on();
    const more = yb ? `<button class="ghost small mv-ytall" title="Every music video ${MVDL.on() ? "Tidal and YouTube Music have" : "YouTube Music lists"} of theirs, into Plex's music videos folder: you see the list first">Download All Videos…</button>`
      : MVDL.on() ? `<button class="ghost small mv-more" title="Find this artist's videos on Tidal, to download with Tidarr">Find More on Tidal</button>` : "";
    if (!into.isConnected || (!d?.videos?.length && !more)) return;
    if (!d?.videos?.length) {
      const sec = document.createElement("section");
      sec.className = "mv-sec";
      sec.innerHTML = `<h3>Music videos ${more}</h3>`;
      sec.onclick = (ev) => {
        if (ev.target.closest(".mv-more")) return MVDL.forArtist(key, name);
        if (ev.target.closest(".mv-ytall")) return YTV.forArtistAll(key, name);
      };
      const head = into.querySelector(".br-head");
      head ? (into.querySelector(".top-tracks") || into.querySelector(".ar-found") || head).after(sec) : into.prepend(sec);   // (under Top Tracks: toptracks.js)
      return;
    }
    const songs = new Set(Object.values(d.tracks).flat());
    // (a song's versions together: by song, the original before live ones, then by year)
    const vids = [...d.videos].sort((a, b) => (songs.has(b.ratingKey) - songs.has(a.ratingKey))
      || (a.song || a.title).localeCompare(b.song || b.title) || (a.live - b.live) || String(a.year || "").localeCompare(String(b.year || "")) || a.title.localeCompare(b.title));
    const sec = document.createElement("section");
    sec.className = "mv-sec";
    sec.innerHTML = `<h3>Music videos <span class="muted small">${vids.length}</span> ${more}</h3>
      <div class="mv-row">${vids.map((v, i) => `<button class="ghost mv-card" data-i="${i}" title="${esc(v.title)}">
        <span class="mv-thumb">${v.thumb ? `<img loading="lazy" alt="" src="/api/video/${key}/${v.ratingKey}/thumb?s=240">` : ""}
        <span class="mv-dur">${esc(fmtDur(v.duration))}</span></span>
        <span class="mv-name">${esc(v.title)}</span><span class="muted small">${esc([v.variant, res(v)].filter(Boolean).join(" · "))}</span></button>`).join("")}</div>`;
    sec.onclick = (ev) => {
      if (ev.target.closest(".mv-more")) return MVDL.forArtist(key, name);
      if (ev.target.closest(".mv-ytall")) return YTV.forArtistAll(key, name);
      const b = ev.target.closest("[data-i]"); if (b) open(key, vids[+b.dataset.i]);
    };
    const head = into.querySelector(".br-head");
    head ? (into.querySelector(".top-tracks") || into.querySelector(".ar-found") || head).after(sec) : into.prepend(sec);   // (under Top Tracks: toptracks.js)
  }

  // a video playing on screen: Now Playing's (the square, or big) or an artist page's
  const videoPlaying = () => !!(cur && !cur.el.paused) || !!(sq && !sq.el.hidden && !sq.el.paused);
  return { sync, changed, playState, playIcon, back, open, close, showing: () => !!cur, owns: () => own, videoPlaying,
    covering: () => !!cur || !!(sq && !sq.el.hidden), square, fullScreen, artistSection, forTrack, remoteState, setOn };
})();
