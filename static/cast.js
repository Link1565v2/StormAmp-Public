"use strict";
// Chromecast: a player in "Play on…" (remote.js) like the person's other StormAmp players.
//
// The Chromecast plays with Google's own media player (the Default Media Receiver), fetching
// each song from StormAmp itself. It has no sign-in cookie, so song and cover addresses carry
// a stream key (app.py /api/streamkey, as the TV app's do). Tidal songs are left out: they
// play through Tidarr, which a Chromecast can't reach.
//
// It's given the queue a part at a time (a message to it can't hold a long one): the songs
// around the one playing, then the next ones as it gets near the end of what it has, for as
// long as this page (or the phone app) is open. A short queue (60 or fewer) goes in whole.
//
// Two ways to reach one, the same here otherwise:
// - In Chrome or Edge, on the https address: Google's Cast library (Chrome's own Cast
//   picker chooses the device).
// - In the Android app: the app's own Cast code (CastLink.kt), which lists the Chromecasts
//   on the network, so they show in "Play on…" by name.
const Cast = (() => {
  const A = window.PlaylistsApp;
  const AHEAD = 25, BEFORE = 5, WHOLE = 60, LOW = 5;
  // Nothing heard from the Chromecast for this long: the position stops running on here. It would
  // otherwise keep counting while the app is out of touch (asleep, the session gone) and end up
  // minutes out, on a song that finished long ago. The app sends its position every second while
  // a screen is open (CastLink tick), and the whole of what it's doing every 10 seconds.
  const STALE = 15;
  const C = { full: [], seq: 0, from: "", shuffled: false, orig: null, repeat: "off", lastId: 0, whole: false,
    st: null, was: false, busy: false, key: "", keyExp: 0 };
  const KEPT = "ppe.cast";
  let B = null;                                      // how the Chromecast is reached (see the end)
  let onChange = () => {};
  // Casting started from elsewhere (the phone's media output panel, Chrome's Cast menu): what's
  // playing goes there (remote.js). Opening the page (or the app) with a Chromecast already
  // playing is onNew(true) instead: nothing moves, it's just the player being controlled, so
  // the bar has it rather than nothing at all.
  let onNew = () => {}, seenNone = false, connecting = false;

  // ---------------------------------------------------------------- the queue kept here
  function save() {
    try {
      sessionStorage.setItem(KEPT, JSON.stringify({ full: C.full, seq: C.seq, from: C.from, shuffled: C.shuffled, orig: C.orig,
        repeat: C.repeat, lastId: C.lastId, whole: C.whole }));
    } catch {}
  }
  try { Object.assign(C, JSON.parse(sessionStorage.getItem(KEPT)) || {}); } catch {}
  const changed = () => { save(); onChange(); };
  const cur = () => (C.st ? C.full.findIndex((e) => e.id === C.st.currentId) : -1);

  async function key() {
    if (C.key && C.keyExp * 1000 - Date.now() > 2 * 3600e3) return C.key;
    try { const r = await api("/api/streamkey"); C.key = r.key; C.keyExp = r.exp; } catch {}
    return C.key;
  }
  // A song as the Chromecast is given it. Formats it can't play (ALAC, say) the server
  // converts to MP3, whole, so it can still be seeked in (whole=1; ignored for the rest).
  const TYPES = { ".flac": "audio/flac", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".m4b": "audio/mp4", ".mp4": "audio/mp4", ".ogg": "audio/ogg",
    ".opus": "audio/ogg", ".wav": "audio/wav" };
  function item(e, k) {
    const t = e.t, ext = (String(t.file || "").match(/\.\w+$/) || [""])[0].toLowerCase();
    const sk = k ? "&k=" + encodeURIComponent(k) : "";
    return {
      url: `${location.origin}/api/stream/${encodeURIComponent(t.ratingKey)}?whole=1${sk}`, type: TYPES[ext] || "audio/mpeg",
      title: t.title || "", artist: t.artist || "", album: t.album || "", duration: (t.duration || 0) / 1000,
      image: t.albumKey ? `${location.origin}/api/thumb?a=${encodeURIComponent(t.albumKey)}&s=480${sk}` : "",
      id: e.id, rk: String(t.ratingKey), ak: t.albumKey || "", secs: (t.duration || 0) / 1000,
    };
  }
  // Repeat all is the Chromecast's own only when it has the whole queue; otherwise the queue
  // is given to it again from the start as it nears the end (extend)
  const recvRepeat = () => (C.repeat === "one" ? "one" : C.repeat === "all" && C.whole ? "all" : "off");

  // The queue from track k, `at` seconds in
  // (audit 11 Dec, L32: a queue given whole while an extend was still waiting on the Chromecast: the extend then set
  // lastId to the old queue's, and nothing was added again. Each loadAt is a new generation; an extend from before it
  // leaves lastId and busy alone)
  let gen = 0;
  async function loadAt(k, at, play) {
    const g = ++gen;
    const n = C.full.length;
    C.whole = n <= WHOLE;
    const lo = C.whole ? 0 : Math.max(0, k - BEFORE), hi = C.whole ? n : Math.min(n, k + AHEAD);
    const part = C.full.slice(lo, hi), kk = await key();
    C.lastId = part[part.length - 1].id;
    C.busy = true;
    try { await B.load({ items: part.map((e) => item(e, kk)), start: k - lo, at: at || 0, play: play !== false, repeat: recvRepeat() }); }
    finally { if (g === gen) C.busy = false; }
    changed();
    extend();                                        // (already near the end of the queue)
  }
  // Near the end of what it has: the next part
  async function extend() {
    const st = C.st;
    if (!st || C.busy || !C.full.length || st.idle) return;
    const j = cur(), L = C.full.findIndex((e) => e.id === C.lastId), n = C.full.length;
    if (j < 0 || L < 0) return;
    if ((L >= j ? L - j : L + n - j) > LOW) return;
    let add;
    if (L + 1 < n) add = C.full.slice(L + 1, L + 1 + AHEAD);
    else if (C.repeat === "all" && !C.whole) add = C.full.slice(0, AHEAD);   // round again
    else return;
    C.busy = true;
    const g = gen;
    try { const kk = await key(); await B.insert(add.map((e) => item(e, kk)), null); if (g === gen) { C.lastId = add[add.length - 1].id; save(); } }
    catch (e) { console.warn("cast: couldn't add the next songs", e); }
    if (g === gen) C.busy = false;
  }
  // `ended`: casting has really stopped (the session ended), not just out of touch for now - the
  // app resuming, or the session coming back. Out of touch, the queue is kept, so control picks up
  // where it was instead of starting again with nothing.
  function status(st, ended = true) {
    const fresh = !!st && !C.st && seenNone && !connecting && !!st.idle;
    // the first thing heard, and it's already playing there (the app or the tab opened again
    // while it plays on): take it up as the player being controlled
    const going = !!st && !C.st && !C.was && !connecting && !st.idle;
    if (st) { C.st = { ...st, at: Date.now() }; C.was = true; }
    else {
      C.st = null; seenNone = true;
      if (C.was && ended) { C.was = false; C.full = []; C.orig = null; C.lastId = 0; }   // casting has stopped
    }
    pickUp();
    extend();
    changed();
    if (fresh) onNew();
    else if (going) onNew(true);
  }

  // The queue as the Chromecast has it, when this page has none: so Up next, the cover and
  // moving it elsewhere work after the app (or the tab) was closed and opened again while it
  // played on. Only what it's holding, which is the songs around the one playing.
  function pickUp() {
    const items = C.st?.items;
    if (C.full.length || !items?.length || !items.some((x) => x.title)) return;
    C.full = items.filter((x) => x.title).map((x) => ({
      id: x.id ?? ++C.seq,
      t: { ratingKey: x.rk || "", title: x.title || "", artist: x.artist || "", album: x.album || "",
           albumKey: x.ak || "", duration: Math.round((x.secs || 0) * 1000) },
    }));
    C.seq = Math.max(C.seq, ...C.full.map((e) => e.id || 0));
    C.lastId = C.full[C.full.length - 1].id;
    C.whole = false; C.orig = null; C.from = C.from || "";
    save();
  }

  // ---------------------------------------------------------------- as a player
  // What it's playing, for the remote bar and "Play on…"
  function info() {
    const st = C.st; if (!st) return null;
    const j = cur(), m = st.meta || {};
    const t = j >= 0 ? C.full[j].t : m.title ? { ratingKey: m.rk || "", title: m.title, artist: m.artist || "", album: m.album || "",
                                                  albumKey: m.ak || "", duration: (st.dur || 0) * 1000 } : null;
    const heard = (Date.now() - st.at) / 1000;      // (how long ago; STALE: it stops running on)
    const pos = (st.pos || 0) + (st.playing ? Math.min(heard, STALE) : 0);
    const dur = st.dur || (t?.duration || 0) / 1000;
    return { name: st.name, track: t, playing: !!st.playing && !!t, pos: dur ? Math.min(pos, dur) : pos, dur, stale: heard > STALE,
      shuffle: C.shuffled, repeat: C.repeat, volume: st.volume ?? 1, from: C.from, index: j, count: C.full.length };
  }
  // A queue sent to it ("load", as remote.js sends the others)
  async function load(a) {
    const tracks = (a?.tracks || []).filter((t) => t?.ratingKey && !t.local);   // (the phone's own songs: only on the phone, local.js)
    let k = Math.max(0, Math.min(tracks.length - 1, a?.index | 0)), at = a?.at || 0;
    const ok = tracks.filter((t) => !t.tidal);
    if (!ok.length) { toast("Tidal songs can't play on a Chromecast"); return false; }
    let i = ok.indexOf(tracks[k]);
    if (i < 0) { i = Math.max(0, ok.indexOf(tracks.slice(k + 1).find((t) => !t.tidal))); at = 0; }   // (it was Tidal's)
    if (ok.length < tracks.length) toast(`${plural(tracks.length - ok.length, "Tidal song")} left out: a Chromecast can't play them`, 6000);
    // (L32 too: the Chromecast not taking it left this page with the new queue and the old one playing there, so it was
    // never topped up again: the queue as it was is put back)
    const was = { full: C.full, from: C.from, shuffled: C.shuffled, orig: C.orig, repeat: C.repeat, lastId: C.lastId, whole: C.whole };
    const full = C.full = ok.map((t) => ({ t, id: ++C.seq }));
    C.from = a.from || ""; C.shuffled = !!a.shuffled; C.orig = null;
    if (["off", "all", "one"].includes(a.repeat)) C.repeat = a.repeat;
    try { await loadAt(i, at, a.play !== false); }
    catch (e) { if (C.full === full) { Object.assign(C, was); save(); } throw e; }
    return true;
  }
  async function shuffle(on) {
    const j = cur();
    if (j < 0 || on === C.shuffled) { C.shuffled = on; return; }
    const e = C.full[j], at = info().pos, playing = C.st.playing;
    if (on) {
      C.orig = C.full.slice();
      const rest = C.full.filter((x) => x !== e);
      for (let i = rest.length - 1; i > 0; i--) { const r = Math.floor(Math.random() * (i + 1)); [rest[i], rest[r]] = [rest[r], rest[i]]; }
      C.full = [e, ...rest];
    } else if (C.orig) { C.full = C.orig; C.orig = null; }
    C.shuffled = on;
    await loadAt(Math.max(0, C.full.indexOf(e)), at, playing);
  }
  async function jump(i) {
    const e = C.full[i]; if (!e) return;
    const it = C.st.items?.find((x) => x.id === e.id);
    if (it) await B.op("jump", it.itemId); else await loadAt(i, 0, true);
  }
  // Play next / add to the end: there too, if it already has the songs around the place
  async function add(a) {
    const es = (a?.tracks || []).filter((t) => t?.ratingKey && !t.tidal && !t.local).map((t) => ({ t, id: ++C.seq }));
    if (!es.length) return;
    const j = cur();
    if (j < 0) { C.full = es; C.from = "Queue"; C.shuffled = false; C.orig = null; return loadAt(0, 0, true); }
    if (C.orig) C.orig.push(...es);
    const kk = await key(), items = es.map((e) => item(e, kk));
    const lastLoaded = (id) => C.lastId === id;
    if (a.next) {
      const after = C.full[j + 1];
      const wasEnd = lastLoaded(C.full[j].id);
      C.full.splice(j + 1, 0, ...es);
      const it = after && C.st.items?.find((x) => x.id === after.id);
      if (it) return B.insert(items, it.itemId);
      if (wasEnd || !after) { await B.insert(items, null); C.lastId = es[es.length - 1].id; return; }
      return loadAt(j, info().pos, C.st.playing);       // (where to put them there is unknown: from here again)
    }
    const wasEnd = lastLoaded(C.full[C.full.length - 1].id);
    C.full.push(...es);
    if (wasEnd) { await B.insert(items, null); C.lastId = es[es.length - 1].id; }
    // (else they're given to it when it gets there)
  }
  async function cmd(c, arg) {
    if (c === "load" && B) return load(arg).catch((e) => { toast("The Chromecast didn't take that: " + (e?.description || e?.message || e?.code || e), 6000); return false; });
    if (!B || !C.st) return false;
    const st = C.st;
    try {
      switch (c) {
        case "play":
          if (st.idle) { if (!C.full.length) return false; await loadAt(Math.max(0, cur()), 0, true); break; }
          await B.op("play"); break;
        case "pause": await B.op("pause"); break;
        case "toggle": return cmd(st.playing ? "pause" : "play");
        case "next": if (C.repeat === "one" && arg !== "on") await B.op("seek", 0); else await B.op("next"); break;   // (Repeat One: the song again, as player.js step)
        case "prev": if (C.repeat === "one" || (info()?.pos || 0) > 3) await B.op("seek", 0); else await B.op("prev"); break;
        case "seek": if (isFinite(+arg)) await B.op("seek", +arg); break;
        case "volume": if (isFinite(+arg)) await B.op("volume", Math.max(0, Math.min(1, +arg))); break;
        case "repeat": if (["off", "all", "one"].includes(arg)) { C.repeat = arg; await B.op("repeat", recvRepeat()); } break;
        case "shuffle": await shuffle(!!arg); break;
        case "jump": if (Number.isInteger(arg)) await jump(arg); break;
        case "add": await add(arg); break;
        case "stop": end(); break;
      }
    } catch (e) {
      toast("The Chromecast didn't take that: " + (e?.description || e?.message || e?.code || e), 6000);
      B.refresh?.();                                 // (what is it doing? the page may think it's casting when it isn't)
      return false;
    }
    changed();
    return true;
  }
  // What's playing there, to move it elsewhere
  function take() {
    const j = cur(), i = info();
    if (j < 0 || !i) return null;
    return { tracks: C.full.map((e) => e.t), index: j, from: C.from, shuffled: C.shuffled, repeat: C.repeat, at: i.pos, playing: i.playing };
  }
  function end() { B?.end(); }

  // ---------------------------------------------------------------- Chrome / Edge
  // Google's Cast library, loaded only where it can work: Chrome or Edge, on https
  function webCast() {
    if (A || !window.isSecureContext || !/\b(Chrome|Edg)\//.test(navigator.userAgent) || /\bwv\b|Electron/.test(navigator.userAgent)) return null;
    const W = { picker: true, ready: false };
    let ctx = null, player = null;
    const session = () => ctx?.getCurrentSession() || null;
    const media = () => session()?.getMediaSession() || null;
    const RM = () => ({ off: chrome.cast.media.RepeatMode.OFF, all: chrome.cast.media.RepeatMode.ALL, one: chrome.cast.media.RepeatMode.SINGLE });
    function mediaInfo(x) {
      const m = new chrome.cast.media.MediaInfo(x.url, x.type);
      m.streamType = chrome.cast.media.StreamType.BUFFERED;
      if (x.duration) m.duration = x.duration;
      const md = new chrome.cast.media.MusicTrackMediaMetadata();
      md.title = x.title; md.artist = x.artist; md.albumName = x.album;
      if (x.image) md.images = [new chrome.cast.Image(x.image)];
      m.metadata = md;
      m.customData = { id: x.id, rk: x.rk, ak: x.ak, secs: x.secs };
      return m;
    }
    function queueItem(x) {
      const q = new chrome.cast.media.QueueItem(mediaInfo(x));
      q.autoplay = true; q.preloadTime = 20;
      return q;
    }
    const call = (f) => new Promise((ok, no) => f(ok, no));
    function report() {
      const s = session();
      if (!s || !player) return status(null);
      const m = media(), mi = player.mediaInfo || m?.media || null, md = mi?.metadata || {};
      const state = player.playerState || m?.playerState || "IDLE";
      status({
        name: s.getCastDevice()?.friendlyName || "Chromecast",
        playing: !!mi && !player.isPaused && state !== "IDLE",
        idle: !mi || state === "IDLE",
        pos: player.currentTime || 0, dur: player.duration || mi?.duration || 0, volume: player.volumeLevel ?? 1,
        currentId: mi?.customData?.id ?? null,
        meta: mi ? { title: md.title || "", artist: md.artist || "", album: md.albumName || "",
                     rk: mi.customData?.rk || "", ak: mi.customData?.ak || "" } : null,
        items: m?.items ? m.items.map((q) => { const c = q.media?.customData || {}, d = q.media?.metadata || {};
          return { itemId: q.itemId, id: c.id, rk: c.rk || "", ak: c.ak || "", secs: c.secs || q.media?.duration || 0,
                   title: d.title || "", artist: d.artist || "", album: d.albumName || "" }; }) : null,
      });
    }
    window.__onGCastApiAvailable = (ok) => {
      if (!ok || !window.cast?.framework) return;
      const f = cast.framework;
      ctx = f.CastContext.getInstance();
      ctx.setOptions({ receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID, autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED });
      player = new f.RemotePlayer();
      new f.RemotePlayerController(player).addEventListener(f.RemotePlayerEventType.ANY_CHANGE, report);
      ctx.addEventListener(f.CastContextEventType.CAST_STATE_CHANGED, () => { onChange(); report(); });
      ctx.addEventListener(f.CastContextEventType.SESSION_STATE_CHANGED, report);
      W.ready = true;
      report();
    };
    const s = document.createElement("script");
    s.src = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
    s.async = true;
    document.head.append(s);
    W.refresh = () => report();
    W.available = () => W.ready && ctx.getCastState() !== cast.framework.CastState.NO_DEVICES_AVAILABLE;
    W.routes = () => [];
    W.connect = async () => { try { await ctx.requestSession(); report(); return !!session(); } catch { return false; } };   // (cancelled: false)
    W.end = () => ctx?.endCurrentSession(true);
    W.load = (a) => {
      const req = new chrome.cast.media.LoadRequest(mediaInfo(a.items[a.start]));
      const qd = new chrome.cast.media.QueueData();
      qd.items = a.items.map(queueItem); qd.startIndex = a.start; qd.repeatMode = RM()[a.repeat];
      req.queueData = qd; req.currentTime = a.at || 0; req.autoplay = a.play;
      return session().loadMedia(req);
    };
    W.insert = (items, before) => call((ok, no) => {
      const m = media(); if (!m) return no(new Error("nothing is playing there"));
      const r = new chrome.cast.media.QueueInsertItemsRequest(items.map(queueItem));
      if (before != null) r.insertBefore = before;
      m.queueInsertItems(r, ok, no);
    });
    W.op = (name, arg) => {
      if (name === "volume") return session().setVolume(arg);
      return call((ok, no) => {
        const m = media(); if (!m) return no(new Error("nothing is playing there"));
        if (name === "play") m.play(null, ok, no);
        else if (name === "pause") m.pause(null, ok, no);
        else if (name === "next") m.queueNext(ok, no);
        else if (name === "prev") m.queuePrev(ok, no);
        else if (name === "jump") m.queueJumpToItem(arg, ok, no);
        else if (name === "repeat") m.queueSetRepeatMode(RM()[arg], ok, no);
        else if (name === "seek") { const r = new chrome.cast.media.SeekRequest(); r.currentTime = arg; m.seek(r, ok, no); }
        else ok();
      });
    };
    return W;
  }

  // ---------------------------------------------------------------- the Android app
  // The app finds the Chromecasts and talks to them (CastLink.kt); it tells this page what
  // it hears through window.ppeCast({routes}, {status}, {connected}).
  function appCast() {
    if (!A?.castStart) return null;
    const P = { picker: false, list: [], waiting: null };
    window.ppeCast = (ev) => {
      if (Array.isArray(ev?.routes)) P.list = ev.routes;
      if (ev && "connected" in ev && P.waiting) { const w = P.waiting; P.waiting = null; w(!!ev.connected); }
      if (ev?.failed) toast("The Chromecast didn't take that: " + ev.failed, 6000);
      // the position every second while a screen is open: the rest of what's known stays as it was
      if (ev?.tick) { if (C.st) status({ ...C.st, ...ev.tick }, false); return; }
      if (ev && "status" in ev) status(ev.status, !!ev.ended); else onChange();
    };
    P.available = () => P.list.length > 0;
    P.routes = () => P.list;
    P.connect = (id) => new Promise((res) => {
      P.waiting = res;
      A.castConnect(id);
      setTimeout(() => { if (P.waiting === res) { P.waiting = null; res(false); toast("Couldn't connect to the Chromecast"); } }, 25000);
    });
    P.end = () => A.castEnd();
    const call = (name, arg) => {
      let r = {};
      try { r = JSON.parse(A.castCmd(name, JSON.stringify(arg ?? null)) || "{}"); } catch (e) { r = { error: e.message }; }
      return r.error ? Promise.reject(new Error(r.error)) : Promise.resolve();
    };
    P.refresh = () => { call("status").catch(() => {}); };
    P.load = (a) => call("load", a);
    P.insert = (items, before) => call("insert", { items, before });
    P.op = (name, arg) => call(name, arg);
    A.castStart();
    return P;
  }

  return {
    // remote.js: f is called whenever anything here changes
    // and n when casting starts from elsewhere
    // n(already): casting has started somewhere else (already: it's playing there already)
    start(f, n) {
      onChange = f; if (n) onNew = n;
      if (!B) {
        B = appCast() || webCast();
        // Back on screen after a while: ask afresh rather than carry on from a position that may be
        // long out of date (the app's screens closed, the phone asleep).
        addEventListener("visibilitychange", () => { if (!document.hidden) B?.refresh?.(); });
      }
    },
    // for tests: a pretend Chromecast (make(status) returns one shaped like webCast's)
    useForTests(make) { B = make(status); onChange(); },
    get picker() { return !!B?.picker; },              // Chrome's own picker chooses the device
    available: () => !!B?.available(),
    routes: () => B?.routes() || [],
    connected: () => !!C.st,
    // connected, and its first word heard (the app says it's connected just before)
    async connect(id) {
      if (!B) return false;
      connecting = true;
      try {
        if (!(await B.connect(id))) return false;
        for (let i = 0; i < 100 && !C.st; i++) await new Promise((r) => setTimeout(r, 100));
        if (!C.st) toast("The Chromecast connected but isn't answering");
        return !!C.st;
      } finally { connecting = false; }
    },
    end, info, cmd, take,
  };
})();
window.Cast = Cast;
