"use strict";
// Remote control: "Play on…", like Spotify Connect (the server side is remote.py).
//
// - This browser is a player that the person's other StormAmp apps can see and control.
//   (Not inside the Android app: there the app's own player does that, even with the
//   screens closed: Remote.kt.)
// - From here, any of the person's other players can be controlled: the bar at the bottom
//   then shows and drives that one (#rbar, the same bar, saying "Playing on …"), and so does
//   Now Playing; playing a playlist, album or song plays it there. Choosing a player while
//   something's playing moves it there, as Spotify does.
//
// Only the person's own players: the server keeps them per signed-in person.
const Remote = (() => {
  const A = window.PlaylistsApp;
  const isPlayer = !A;                               // this page plays (in the app, the app does)
  // each tab its own player (kept through a reload: sessionStorage is the tab's)
  const tab = (() => {
    try {
      let t = sessionStorage.getItem("ppe.tab");
      if (!t) { t = Math.random().toString(36).slice(2, 8); sessionStorage.setItem("ppe.tab", t); }
      return t;
    } catch { return Math.random().toString(36).slice(2, 8); }
  })();
  const me = A ? (A.deviceId ? A.deviceId() : "") : `${Player.deviceId}.${tab}`.replace(/[^\w.-]/g, "").slice(0, 80);
  const KEY = "ppe.remote";
  const SPAN = [50, 1000];                           // a queue is sent as the part around its track
  const R = { on: false, devices: [], v: -1, skew: 0, heard: false, target: null, waitAfter: -1, sentQ: null, timer: null };
  try { R.target = sessionStorage.getItem(KEY) || null; } catch {}
  // (the app keeps it while the screens are closed: the lock screen goes on controlling it)
  try { if (A?.controlling) R.target = A.controlling() || (R.target === "cast" ? "cast" : null); } catch {}
  // the app's lock screen follows what's controlled here (not a Chromecast: Cast's own does)
  // (a Chromecast too: the app's media session follows it, Controlling.kt)
  const tellApp = () => { try { A?.control?.(R.target || "", target()?.name || ""); } catch {} };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const now = () => Date.now() / 1000 + R.skew;     // the server's clock
  // a Chromecast (cast.js): a player like the others, while connected; "cast" while it is,
  // "cast:<which>" in the list before it is
  const castDev = () => { const i = window.Cast?.info(); return i ? { id: "cast", kind: "cast", name: i.name, at: now(), state: i } : null; };
  const target = () => (R.target === "cast" ? castDev() : R.devices.find((d) => d.id === R.target) || null);
  // the one being controlled, or as last seen while it's briefly missing (StormAmp restarting)
  const shown = () => target() || (R.target && R.last?.id === R.target ? R.last : null);
  const others = () => R.devices.filter((d) => d.id !== me);
  const where = (d) => d ? d.name : "";
  // this browser's name for the person's other apps (renamed from any of them), else "Chrome on Windows"
  const myName = () => { try { return localStorage.getItem("ppe.deviceName") || Player.deviceName(); } catch { return Player.deviceName(); } };

  // GET without api()'s sign-in screen on a 401 (these run in the background)
  async function get(path) {
    const r = await fetch(path, { cache: "no-store" });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || `HTTP ${r.status}`); e.status = r.status; throw e; }
    return data;
  }
  const window_ = (queue, i) => {
    const a = Math.max(0, i - SPAN[0]);
    return { tracks: queue.slice(a, i + SPAN[1]), index: i - a };
  };

  // ---------------------------------------------------------------- this page as a player
  // (a song on this PC, in the Windows app: only that one's playing, nothing about it: local.js)
  // (still marked local, so the server keeps it out of the last place and the recent queues it keeps, and another
  // player moved to leaves it out: it couldn't be played anywhere else, audit 2026-11-27 L18)
  // (a song lent to this player by the person's phone, 5 Dec 2026 - player.js isLent: unnamed too, as "A song from your
  // phone" with only its lend's id, which the phone that lent it turns back into the song for its own screens)
  const hide = (t) => t?.lent && typeof t.lent.id === "string" ? { ratingKey: "lent:" + t.lent.id, local: true, lent: { id: t.lent.id }, title: "A song from your phone", artist: "", album: "", duration: t.duration }
    : t?.local ? { ratingKey: "pc", local: true, title: "A song on this PC", artist: "", album: "", duration: t.duration } : t;
  // (nor the name of a folder, album, playlist or search on this PC, even once its songs have left the queue: L19)
  // (a lent song isn't this PC's: its queue goes by the name the phone sent it with)
  const fromNow = () => S.pl.queue.some((t) => t?.local && !t.lent) || Player.fromLocal() ? "This PC" : S.pl.from || "";
  function stateNow() {
    const t = hide(Player.curTrack());
    return {
      track: t ? { ratingKey: t.ratingKey, title: t.title, artist: t.artist, album: t.album, albumKey: t.albumKey,
        duration: t.duration, tidal: t.tidal || undefined, image: t.image || undefined, local: t.local || undefined, lent: t.lent || undefined } : null,
      index: t ? S.pl.i : -1, count: S.pl.queue.length, from: fromNow(),
      playing: !!t && !Player.audio.paused, pos: t ? Math.round(Player.position() * 10) / 10 : 0, dur: t ? Player.length() : 0,
      shuffle: S.mode.shuffle, repeat: S.mode.repeat, volume: Player.volume,
      viz: window.VizRemote?.state?.() || undefined,     // (its visualiser, for the controller's menu: viz.js)
      prefs: typeof remotePrefs === "function" ? remotePrefs() : undefined,   // (its playback settings, for the controller's Settings: setHtml)
      video: typeof MV !== "undefined" && MV.remoteState ? MV.remoteState() : undefined,   // (its music videos: Now Playing's film button there, mv.js)
    };
  }
  // What's playing on the Chromecast this page is controlling, told to the server as a player of
  // its own (kind "cast", listed: false - Activity shows it; "Play on…" doesn't, as it couldn't be
  // asked for anything there). Nothing else can say: the Chromecast fetches the songs itself and
  // plays aren't reported to Plex while casting.
  let castSaid = null;
  function castState() {
    if (!isPlayer || !R.on) return;
    const i = R.target === "cast" ? window.Cast?.info?.() : null;
    const t = i?.track;
    if (!t && !castSaid) return;
    const id = "cast-" + ((i?.name || castSaid?.name || "chromecast").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "x");
    const sig = t ? `${t.ratingKey}|${i.playing}` : "";
    const who = i?.name || castSaid?.name || "Chromecast";
    // its song or whether it's playing changed, or it's been 10 s (so the position stays right)
    if (castSaid && castSaid.id === id && castSaid.sig === sig && Date.now() - castSaid.at < 10000) return;
    castSaid = t ? { id, name: who, sig, at: Date.now() } : null;
    const state = t ? { track: { ratingKey: t.ratingKey, title: t.title, artist: t.artist, album: t.album,
        albumKey: t.albumKey, duration: t.duration },
      index: i.index, count: i.count, from: i.from || "", playing: !!i.playing,
      pos: Math.round(i.pos * 10) / 10, dur: i.dur, shuffle: !!i.shuffle, repeat: i.repeat, volume: i.volume }
      : { track: null, index: -1, count: 0, from: "", playing: false, pos: 0, dur: 0 };
    api("/api/remote/state", { id, name: who, kind: "cast", listed: false, state })
      .catch(() => { castSaid = null; });
  }

  // Tell the server, soon (several changes at once go as one)
  function changed() {
    if (!isPlayer || !R.on) return;
    clearTimeout(R.timer);
    R.timer = setTimeout(sendState, 300);
  }
  async function sendState() {
    if (!R.on) return;
    const body = { id: me, name: myName(), kind: "web", state: stateNow() };
    // (5 Dec: only a page that may fetch straight from a phone says so - player.js lentDirectOk; the phone offers a
    // lent song's direct address to no other)
    // (review 5 Dec 2026: and "lent", that it knows a lent song at all - and so hides its name from the server. A
    // phone lends to no player that doesn't say so)
    if (typeof isLent === "function") { body.caps = typeof lentDirectOk === "function" && lentDirectOk() ? ["lent", "lent-direct"] : ["lent"]; body.state.caps = body.caps; }
    // the queue only when it changed (the same array and length as last time is the same queue)
    // (and its first and last songs: Queue Size refills the queue in place, one off the front and one on the end,
    // so past 50 songs neither its length nor the place changed again and it was never sent again - a phone
    // controlling this player showed an old stretch of it: audit 4 Dec. The same rule is in tv.js)
    const qk = (t) => (t ? String(t.ratingKey || t.id || "") : "");
    const q = S.pl.queue, sig = (S.mode.shuffle ? "s" : "") + q.length + ":" + S.pl.i + ":" + qk(q[0]) + ":" + qk(q[q.length - 1]);
    if (R.sentQ?.q !== q || R.sentQ.sig !== sig) {
      const w = window_(q, Math.max(0, S.pl.i));
      // (qn: each song's number in Up Next, for the one controlling this; taken off again in takeFrom)
      const nums = Player.qNums(), a = Math.max(0, S.pl.i) - w.index;
      body.queue = { ...w, tracks: w.tracks.map((t, k) => (nums ? { ...hide(t), qn: nums[a + k] || 0 } : hide(t))), from: fromNow(), shuffled: S.mode.shuffle };
      R.sentQ = { q, sig };
    }
    try { await api("/api/remote/state", body); } catch { R.sentQ = null; }
  }
  function run(cmd, arg) {
    const t = Player.curTrack();
    switch (cmd) {
      case "play": if (t && Player.audio.paused) Player.togglePlay(); break;
      case "pause": if (t && !Player.audio.paused) Player.togglePlay(); break;
      case "toggle": Player.togglePlay(); break;
      case "next": if (t) Player.step(1, arg === "on"); break;   // ("on": moves on even with Repeat One, a party's Play Now)
      case "prev": if (t) Player.step(-1); break;
      case "seek": if (t && isFinite(+arg)) Player.seekTo(+arg); break;
      case "jump": if (Number.isInteger(arg) && arg >= 0 && arg < S.pl.queue.length) { Player.countPlay(Player.D, true); S.pl.i = arg; Player.loadCurrent(); } break;
      case "shuffle": if (S.mode.shuffle !== !!arg) Player.setMode("shuffle"); break;
      case "repeat": if (["off", "all", "one"].includes(arg)) { Player.setRepeat(arg); Player.renderNav(); } break;
      case "volume": if (isFinite(+arg)) { $("#pVol").value = Math.round(Math.max(0, Math.min(1, +arg)) * 100); $("#pVol").dispatchEvent(new Event("input")); } break;
      case "load": loadHere(arg); break;
      case "add": if (Array.isArray(arg?.tracks) && arg.tracks.every((x) => x?.ratingKey)) (arg.next ? Player.playNext : Player.addToQueue)(arg.tracks); break;
      case "remove": if (arg?.ratingKey) Player.removeKey(arg.ratingKey); break;   // (a party: party.js)
      case "stop": Player.stopPlayer(); break;
      case "name": if (typeof arg === "string" && arg.trim()) { try { localStorage.setItem("ppe.deviceName", arg.trim().slice(0, 60)); } catch {} } break;
      case "set": if (typeof remotePrefsSet === "function" && remotePrefsSet(arg)) changed(); break;   // (its playback settings: player.js)
      case "viz": window.VizRemote?.apply(arg); break;   // (the visualiser, from the controller's menu: viz.js)
      case "video": if (typeof arg === "boolean" && typeof MV !== "undefined" && MV.setOn) MV.setOn(arg); break;   // (its film button: mv.js)
    }
  }
  // A queue from elsewhere, played here from its track `index`, `at` seconds in
  function loadHere(a) {
    // (real: a song this phone lent comes back as the phone's own song)
    let tracks = Array.isArray(a?.tracks) ? a.tracks.filter((x) => x?.ratingKey).map(real) : [];
    if (!tracks.length) return;
    let i = Math.max(0, Math.min(tracks.length - 1, a.index | 0));
    // (a lent song as another player names it - no way to fetch it, and not one this phone lent: only the phone it's
    // from can move it, so it's left out, and said; the place moves on to the next song that stays)
    if (tracks.some(bare)) {
      const all = tracks, gone = bare(all[i]);
      tracks = all.filter((x) => !bare(x));
      toast(`${plural(all.length - tracks.length, "song")} from your phone left out: only the phone can move them`, 6000);
      if (!tracks.length) return;
      i = Math.min(all.slice(0, i).filter((x) => !bare(x)).length, tracks.length - 1);
      if (gone) a = { ...a, at: 0 };
    }
    Player.keepQueue("loaded");                             // (the queue it replaces: Recent Queues)
    Player.setShuffle(!!a.shuffled);                        // (already in its order: not shuffled again)
    if (["off", "all", "one"].includes(a.repeat)) Player.setRepeat(a.repeat);
    S.pl = { queue: tracks, i, from: a.from || "" };
    Player.resume = a.at > 0 ? { t: tracks[i], at: a.at } : null;
    Player.loadCurrent();
  }

  // ---------------------------------------------------------------- the person's players
  // One long poll (a browser has only six connections to a server): commands for this
  // player from the person's other apps, and their players whenever those change.
  async function loop() {
    while (R.on) {
      if (document.hidden && !isPlayer) { await sleep(3000); continue; }   // (the app's screens, out of sight)
      // (no network as the phone says, or offline mode (app.js): nothing asked for until it's back, 2026-11-13)
      if (!navigator.onLine || typeof S === "object" && S?.offline) { await sleep(5000); continue; }
      try {
        const t0 = Date.now() / 1000;
        const r = await get(`/api/remote/poll?v=${R.v}` + (isPlayer ? `&id=${encodeURIComponent(me)}&after=${R.waitAfter}` : ""));
        R.skew = r.now - (t0 + Date.now() / 1000) / 2; R.heard = true;
        R.waitAfter = r.after;
        for (const c of r.cmds) { try { run(c.cmd, c.arg); } catch (e) { console.warn("remote", c.cmd, e); } }
        if (r.hello) { R.sentQ = null; sendState(); }   // (the server restarted: it needs telling again)
        else if (r.cmds.length) changed();
        R.v = r.v;
        if (r.devices) {
          R.devices = r.devices;
          render();
        }
      } catch (e) {
        if (!e.status && typeof lostServer === "function") lostServer();   // (no answer: offline mode? app.js)
        await sleep(e.status === 401 ? 60000 : 5000);
      }
    }
  }
  function start() {
    if (R.on || !me && isPlayer) return;
    R.on = true;
    if (isPlayer) {
      sendState();
      for (const dk of Player.decks) dk.el.addEventListener("seeked", changed);
      setInterval(() => { if (Player.curTrack() && !Player.audio.paused) changed(); }, 15000);   // (keeps the position right)
    }
    loop();
    setInterval(tick, 1000);
    setTimeout(contCheck, 2500);                     // (once the queue kept here is back: restoreQueue)
    tellApp();
    // the tab closed (or gone back from): off the list at once, not a minute later
    if (isPlayer) addEventListener("pagehide", () => {
      // (who this page is, as every other post says: not taken as whoever the browser's signed in as now, L22)
      try { fetch("/api/remote/bye", { method: "POST", keepalive: true, headers: postHeaders(), body: JSON.stringify({ id: me }) }); } catch {}
    });
    addEventListener("pageshow", (ev) => { if (ev.persisted) { R.sentQ = null; sendState(); } });   // (back again)
    // casting started from elsewhere: what's playing (here or where controlled) goes there.
    // Already playing there (the app opened again while it plays on): nothing moves, it just
    // becomes the player being controlled, so the bar has its buttons instead of nothing.
    window.Cast?.start(render, (already) => {
      if (R.target === "cast") return;
      // (unless music is playing here: then this one stays the player, and the Chromecast is
      // in Play on… to choose. A queue sitting here paused doesn't count.)
      if (already) { if (!playingOn(null)) setTarget("cast"); return; }
      choose("cast", trackOf(R.target || null) ? "move" : "join");
    });
    render();
  }

  // ---------------------------------------------------------------- carry on from another device
  // Continue where you left off (lastplace.py, 2026-11-16): StormAmp opened (or back on screen) with
  // nothing playing, and another of the person's devices played more lately than this one: a bar
  // offers its place. Continue brings its queue here, from that song and that spot, and it pauses
  // there if it's still playing. ✕: not offered again for that place (the next one is).
  const CONT_DAYS = 3;
  let contBusy = false, contAt = 0;
  const contGoneKey = "ppe.contGone";
  const playingHere = () => !!Player.curTrack() && !Player.audio.paused;
  function contHide() { $("#contBar")?.remove(); }
  async function contCheck() {
    if (contBusy || !me || document.hidden || R.target || playingHere() || (typeof S === "object" && S?.offline)) return;
    if (Date.now() - contAt < 20000) return;         // (asked lately: not on every flick back to it)
    contBusy = true; contAt = Date.now();
    try {
      const r = await get(`/api/remote/continue?id=${encodeURIComponent(me)}`);
      // (another player playing right now: the strip above the player has it, with Bring Here)
      if ((r.places || []).some((x) => x.live && x.playing)) return contHide();
      const p = (r.places || [])[0];
      let gone = ""; try { gone = localStorage.getItem(contGoneKey) || ""; } catch {}
      if (!p || p.at <= (r.mine || 0) + 30 || r.now - p.at > CONT_DAYS * 86400 || gone === `${p.id}@${Math.round(p.at)}`) return contHide();
      if (playingHere()) return;
      const here = Player.curTrack();                // (the same song at about the same spot is here already)
      if (here && here.ratingKey === p.track.ratingKey && Math.abs(Player.position() - p.pos) < 15) return contHide();
      contShow(p);
    } catch { /* (the server or the network: nothing offered) */ } finally { contBusy = false; }
  }
  function contShow(p) {
    contHide();
    const bar = document.createElement("div");
    bar.id = "contBar"; bar.className = "cont-bar"; bar.setAttribute("role", "status");
    const art = p.track.albumKey ? `<img class="cont-art" alt="" src="/api/thumb?a=${encodeURIComponent(p.track.albumKey)}&s=120">` : "";
    bar.innerHTML = `${art}<div class="cont-t"><span class="muted small">Carry on from ${esc(p.name || "another device")}${p.playing ? " (playing there now)" : ""}</span>` +
      `<span class="cont-song"><b>${esc(p.track.title)}</b>${p.track.artist ? ` <span class="muted">· ${esc(p.track.artist)}</span>` : ""}</span>` +
      `<span class="muted small">${p.pos > 1 ? `from ${fmtDur(p.pos * 1000)}` : "from the start"}${p.count > 1 ? ` · ${plural(p.count, "song")} in the queue` : ""}</span></div>` +
      `<button type="button" class="primary" data-cont>Continue</button>` +
      `<button type="button" class="ghost icon" data-cont-x aria-label="Not now" title="Not now">✕</button>`;
    // (audit 18 Dec L16: an inline onerror= is blocked by the page's Content-Security-Policy, so a cover that
    // didn't load stayed as a broken picture: a listener)
    const img = bar.querySelector(".cont-art");
    // (hidden, not removed: app.js's own "error" listener is asking for the copy kept with a download, and shows it)
    if (img) img.addEventListener("error", () => { img.style.visibility = "hidden"; });
    const pl = $("#player");
    bar.style.bottom = (pl && !pl.hidden ? pl.offsetHeight : 0) + 10 + "px";
    // (just above the player bar: a computer's layout shows it there as a strip, not over the list - style.css)
    if (pl?.parentNode === document.body) pl.before(bar); else document.body.append(bar);
    bar.querySelector("[data-cont-x]").onclick = () => {
      try { localStorage.setItem(contGoneKey, `${p.id}@${Math.round(p.at)}`); } catch {}
      contHide();
    };
    bar.querySelector("[data-cont]").onclick = async (ev) => {
      const btn = ev.currentTarget;                  // (null once the event's over: after the await)
      btn.disabled = true;
      try {
        const place = await api("/api/remote/continue", { from: p.id, id: me });
        contHide();
        setTarget(null);
        loadHere(place);
        toast(`Carrying on from ${p.name || "your other device"}`);
      } catch (e) { btn.disabled = false; toast(e.message || "Couldn't carry on from there", 6000); }
    };
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && R.on) setTimeout(contCheck, 1500); });

  // ---------------------------------------------------------------- controlling another
  // a Chromecast remembered from before a reload, and not connected now: forgotten
  function forgetCast() { if (R.target === "cast" && !castDev()) setTarget(null); }
  // (left: Leave It on …, the other player carries on as it is - with what's lent to it, until it stops: lendWatch)
  function setTarget(id, left) {
    const was = R.target;
    // (review 5 Dec 2026: the app is told the player is left BEFORE it hears nothing's controlled (tellApp), which
    // made it take everything back at once: the song there was cut off. An app that can't be told: taken back)
    let keep = !id && !!was && !!left && (R.lentTo === was || lentBy.size > 0) && typeof A?.lendLeave === "function";
    if (keep) { try { A.lendLeave(String(was)); } catch { keep = false; } }
    R.target = id;
    try { id ? sessionStorage.setItem(KEY, id) : sessionStorage.removeItem(KEY); } catch {}
    tellApp();
    if (!id && was) { if (keep) { R.lentLeft = was; R.lentGone = 0; try { sessionStorage.setItem(LEFT_KEY, was); } catch {} } else lendOver(); }
    render();
  }

  // ---------------------------------------------------------------- lending this phone's songs (5 Dec 2026)
  // Play Phone Songs On Other Devices (Settings › Local Music, the Android phone app only; Lend.kt). Off, or in an
  // app without it, a song on the phone is left out of anything sent to another player, as before. Otherwise the
  // app is asked to lend each one to that player, and what it gives back goes in the song's place: a stand-in with
  // a random id for this lend, where to fetch it (straight from the phone and/or through the server: the app
  // decides, from the setting and what the other player can do), and the song's title, artist, album and length.
  // Never its address on the phone, its cover, or the phone's own id for it. One the app gives nothing back for is
  // left out. A Chromecast is never lent to, nor are the Windows app's own songs lent (it has no such call).
  //
  // lentBy: lend id -> the phone's own song, for this phone's screens (the other player only ever says
  // "lent:<id>") and for bringing the queue back here. Kept for the tab (sessionStorage: on the phone only).
  const LEFT_KEY = "ppe.lentLeft";      // (the player left to carry on with lent songs: kept over a reload)
  const LENT_KEY = "ppe.lent", LENT_MAX = 3000, LENT_ID = /^[A-Za-z0-9_-]{22,64}$/;
  const lentBy = new Map();
  try { for (const [k, v] of JSON.parse(sessionStorage.getItem(LENT_KEY)) || []) if (LENT_ID.test(k) && v?.ratingKey) lentBy.set(k, v); } catch {}
  const lentSave = () => {
    while (lentBy.size > LENT_MAX) lentBy.delete(lentBy.keys().next().value);
    try { sessionStorage.setItem(LENT_KEY, JSON.stringify([...lentBy])); } catch { try { sessionStorage.removeItem(LENT_KEY); } catch {} }
  };
  // a track as another player names it, as this phone knows it (its own song, if this phone lent it)
  function real(t) {
    if (!t || !lentBy.size) return t;
    const rk = String(t.ratingKey || "");
    const id = typeof t.lent?.id === "string" ? t.lent.id : rk.startsWith("lent:") ? rk.slice(5) : "";
    return (id && lentBy.get(id)) || t;
  }
  // a lent song with no way to fetch it: the stand-in a player reports (hide), not one that can be played or sent on
  const bare = (x) => !!x?.lent && !x.lent.direct && x.lent.via !== true;
  const lendMode = () => {
    if (!A || typeof A.lend !== "function" || typeof A.lendMode !== "function") return "off";
    try { const m = A.lendMode(); return m === "direct" || m === "both" ? m : "off"; } catch { return "off"; }
  };
  // The app lends `songs` (this phone's own) to player d for a `cmd` ("load": a whole new queue; "add": more for
  // the one there). Same length back: what to send in each one's place, or null (left out).
  function lendOut(cmd, d, songs) {
    const none = songs.map(() => null);
    let got;
    try {
      const mine = R.devices.find((x) => x.id === me);
      const caps = Array.isArray(d.caps) ? d.caps : Array.isArray(d.state?.caps) ? d.state.caps : [];
      got = JSON.parse(A.lend(JSON.stringify({ id: d.id, kind: d.kind || "", caps: caps.filter((c) => typeof c === "string"),
        net: typeof d.net === "string" ? d.net : "", myNet: typeof mine?.net === "string" ? mine.net : "", cmd }), JSON.stringify(songs)));
    } catch (e) { console.warn("lend", e); return none; }
    if (!Array.isArray(got) || got.length !== songs.length) return none;
    const out = songs.map((t, n) => {
      const l = got[n]?.lent;
      if (!l || typeof l.id !== "string" || !LENT_ID.test(l.id)) return null;
      const direct = typeof l.direct === "string" && /^https?:\/\/[^\s"'<>]+$/.test(l.direct) ? l.direct : "";
      if (!direct && l.via !== true) return null;    // (no way to it at all: left out, and said)
      lentBy.set(l.id, t);
      // (made here, from the phone's own song: only these go, whatever the app's answer has in it)
      return { ratingKey: "lent:" + l.id, lent: { id: l.id, ...(direct ? { direct } : {}), ...(l.via === true ? { via: true } : {}) }, local: true,
        title: t.title || "", artist: t.artist || "", album: t.album || "", duration: t.duration || 0, ...(t.year ? { year: t.year } : {}) };
    });
    if (out.some(Boolean)) { R.lentTo = d.id; R.lentLeft = null; try { sessionStorage.removeItem(LEFT_KEY); } catch {} lentSave(); }
    return out;
  }
  // Playing elsewhere ended (back to this phone, stopped there, the player gone, or the setting turned off): the
  // app takes back everything it lent
  function lendOver() {
    R.lentTo = R.lentLeft = null; R.lentGone = 0;
    try { sessionStorage.removeItem(LEFT_KEY); } catch {}
    if (lentBy.size) { lentBy.clear(); try { sessionStorage.removeItem(LENT_KEY); } catch {} }
    try { if (typeof A?.lendEnd === "function") A.lendEnd(); } catch {}
  }
  // ...and one left playing by itself (Leave It on …): once it's gone or has nothing on
  function lendWatch() {
    if (R.lentLeft === undefined) { try { R.lentLeft = sessionStorage.getItem(LEFT_KEY) || null; } catch { R.lentLeft = null; } }
    if (!R.lentLeft || R.target === R.lentLeft) return;
    const d = R.devices.find((x) => x.id === R.lentLeft);
    if (d && d.live !== false && !d.state?.track) return lendOver();   // (it has stopped)
    // (gone, or not heard from: only after 30 s, as a controlled player - one missed look ended it mid-song)
    if (d && d.live !== false) { R.lentGone = 0; return; }
    R.lentGone = R.lentGone || Date.now();
    if (Date.now() - R.lentGone > 30000) lendOver();
  }

  async function send(cmd, arg, quiet) {
    // songs on the phone (local.js) stay on it: never sent to another player (nor so through the server)
    // (unless the phone lends them, above. One lent to THIS player by a phone goes on as it is, but not to a Chromecast)
    if (Array.isArray(arg?.tracks) && arg.tracks.some((x) => x?.local)) {
      const all = arg.tracks, k = arg.index | 0, cast = R.target === "cast";
      const own = (x) => !!x?.local && !x.lent;
      const d0 = cast ? null : target(), mode = d0 && all.some(own) ? lendMode() : "off";
      const lent = mode === "off" ? null : lendOut(cmd, d0, all.filter(own));
      let n = 0;
      // (what goes in each one's place; OUT: left out)
      const OUT = {}, sub = all.map((x) => (own(x) ? (lent && lent[n++]) || OUT : x?.local && (cast || bare(x)) ? OUT : x));
      const keep = sub.filter((x) => x !== OUT), orig = all.filter((x, j) => sub[j] !== OUT);
      // (review 5 Dec 2026: a player that doesn't say it knows lent songs - open since before them - is lent none)
      const caps0 = (Array.isArray(d0?.caps) ? d0.caps : Array.isArray(d0?.state?.caps) ? d0.state.caps : []);
      if (keep.length < all.length) toast(`${plural(all.length - keep.length, "song")} on this phone left out: they only play here` +
        (mode !== "off" && !caps0.includes("lent") ? ` (${d0?.name || "that device"} needs updating or reloading first)`
          : mode === "direct" ? ` (${d0?.name || "that device"} can't reach the phone directly)` : ""), 6000);
      if (!keep.length) return false;
      let index = orig.indexOf(all[k]);
      const moved = index < 0;
      if (moved) index = Math.max(0, orig.indexOf(all.slice(k + 1).find((x, j) => sub[k + 1 + j] !== OUT)));
      arg = { ...arg, tracks: keep, index, from: "Queue", ...(moved ? { at: 0 } : {}) };
    }
    if (R.target === "cast") return Cast.cmd(cmd, arg);
    const d = target(); if (!d) return false;
    try { await api("/api/remote/command", { to: d.id, cmd, arg }); return true; }
    catch (e) {
      if (!quiet) toast(e.status === 404 ? `${d.name} has gone (closed, or asleep).` : `Couldn't reach ${d.name}: ${e.message}`);
      if (e.status === 404) setTarget(null);
      return false;
    }
  }
  // what's playing on a player (here, or one of the others), to move it somewhere else
  async function takeFrom(id) {
    if (!id) {
      const t = Player.curTrack(); if (!t) return null;
      return { ...window_(S.pl.queue, S.pl.i), from: fromNow(), shuffled: S.mode.shuffle, repeat: S.mode.repeat, at: Player.position(), playing: !Player.audio.paused };
    }
    if (id === "cast") return Cast.take();
    const r = await get(`/api/remote/queue?id=${encodeURIComponent(id)}`);
    const st = r.state || {}, q = r.queue;
    if (!q?.tracks?.length || !st.track) return null;
    // the queue as last sent, with its track found again (it may have moved on since)
    let i = q.tracks.findIndex((x, k) => x.ratingKey === st.track.ratingKey && k >= q.index);
    if (i < 0) i = q.tracks.findIndex((x) => x.ratingKey === st.track.ratingKey);
    if (i < 0) return null;
    const at = (st.pos || 0) + (st.playing ? r.now - r.at : 0);
    // (real: the songs this phone lent it, as the phone's own again - for Up Next, and to bring or move the queue)
    const nums = q.tracks.every((x) => Number.isInteger(x?.qn)) ? q.tracks.map((x) => x.qn) : null;
    return { nums, tracks: q.tracks.map(({ qn, ...x }) => real(x)), index: i, from: q.from, shuffled: q.shuffled, at, playing: !!st.playing };
  }
  // Did it answer? A player reports what it's doing once it's done what it was told; one
  // that doesn't is switched off or asleep (or out of reach). `since`: the server's clock.
  async function answered(id, since, ms = 8000) {
    if (!id || id === "cast") return true;
    const heard = () => (R.devices.find((x) => x.id === id)?.at || 0) > since - 1.5;   // (this page's idea of the server's clock is close, not exact)
    for (const until = Date.now() + ms; Date.now() < until;) {
      if (heard()) return true;
      await sleep(300);
    }
    try { const r = await get("/api/remote/devices?v=-1"); R.devices = r.devices; } catch {}
    return heard();
  }
  const noAnswer = (name) => toast(`${name || "That player"} didn't answer: it may be switched off. Still playing where it was.`, 7000);
  // What's on a player now (null: here), as last heard
  const devOf = (id) => (id === "cast" ? castDev() : R.devices.find((d) => d.id === id));
  const trackOf = (id) => (id ? real(devOf(id)?.state?.track) || null : Player.curTrack() || null);
  const playingOn = (id) => (id ? !!devOf(id)?.state?.playing : !!Player.curTrack() && !Player.audio.paused);
  // Choose where to play (null: here). With a queue on both, the person says which carries
  // on (the list asks: see fillPanel): "move" takes this one's queue there (same track,
  // same spot, playing), "join" picks up the queue that's already there. Either way, if
  // something was playing, the one left behind pauses and the chosen one plays.
  async function choose(id, mode) {
    closePanel();
    if (id === me) id = null;
    forgetCast();
    if (id?.startsWith("cast:")) {                   // a Chromecast: connect to it first
      if (!(await Cast.connect(id.slice(5)))) return;
      id = "cast";
    }
    const from = R.target;
    if (id === from) return;
    // (back to driving this one, and the other carries on as it is: nothing moved, nothing paused)
    if (mode === "leave") { setTarget(id, true); return; }
    // (leaving a Chromecast: casting stops)
    const pauseFrom = () => (from === "cast" ? Cast.end() : from ? api("/api/remote/command", { to: from, cmd: "pause" }).catch(() => {})
      : (Player.curTrack() && !Player.audio.paused ? Player.togglePlay() : null));
    if (mode === "move") {
      let moving = null;
      try { moving = await takeFrom(from); } catch {}
      if (!moving) mode = "join";                   // (nothing to move after all)
      else if (id) {
        const name = where(devOf(id));
        setTarget(id);
        const t0 = now();
        if (id !== "cast") toast(`Starting on ${name}…`, 9000);
        if (!(await send("load", { ...moving, play: true }))) { setTarget(from); return; }
        // only once it's playing there does the one left behind stop
        if (!(await answered(id, t0))) { setTarget(from); return noAnswer(name); }
        await pauseFrom();
        toast(`Playing on ${where(target())}`);
        window.ppeParty?.followed?.(from || me, id);   // (a party there: it comes too, party.js)
        return;
      } else {
        loadHere(moving);                            // (first: Now Playing stays open, on this one now)
        setTarget(null);
        await pauseFrom();
        window.ppeParty?.followed?.(from, me);         // (Bring Here: and the party with it)
        return;
      }
    }
    // its own queue: what was playing here pauses, and that one carries on playing instead
    // (another of the person's players: once it's answered)
    const wasPlaying = playingOn(from);
    if (id && id !== "cast" && wasPlaying && !playingOn(id) && trackOf(id)) {
      const name = where(devOf(id));
      setTarget(id);
      const t0 = now();
      if (!(await send("play")) || !(await answered(id, t0))) { setTarget(from); return noAnswer(name); }
      await pauseFrom();
      return;
    }
    if (wasPlaying || from === "cast") await pauseFrom();
    setTarget(id);
    if (wasPlaying && !playingOn(id) && trackOf(id)) {
      if (id) send("play"); else Player.togglePlay();
    }
  }
  // A row chosen in the list: straight there, unless both have a queue (then ask). This one, while
  // another is being controlled, always asks (2026-11-18, the owner's ask): with nothing here it
  // brought the other's music over without a word, when the person may only want this one back
  // and the music left playing where it is.
  function picked(id) {
    const from = R.target || "";
    if (id === from || (id === me && !from)) return closePanel();
    if (!trackOf(from || null)) return choose(id || null, "join");
    const leaveable = (!id || id === me) && from && from !== "cast";
    if (!trackOf(id || null) && !leaveable) return choose(id || null, "move");
    R.ask = id;
    fillPanel();
  }
  // Playing from here (a playlist's Play, a song...) while controlling another: it plays there
  function playThere(tracks, i, from) {
    i = Math.max(0, i);
    let q = tracks, k = i;
    if (S.mode.shuffle) { q = Player.shuffleAround(tracks, i); k = 0; }
    send("load", { ...window_(q, k), from, shuffled: S.mode.shuffle, at: 0, play: true })
      .then((ok) => ok && toast(`Playing on ${where(target())}`));
  }
  // A playlist's Shuffle (player.js playShuffled): in the order already made from its Shuffle Settings, from the top
  // (13 Dec 2026, the user: Shuffle on a playlist while controlling another player played it here)
  // (audit 18 Dec: Repeat sent in "load" was only read by this web player and a Chromecast: a TV or the Android app
  // open since before then played the ★ Favourite once and stopped, while the toast said "and repeating". So the
  // "repeat" command, which every player knows, follows the load. It sets Repeat outright: one already there stays)
  function repThere(v) {
    if (v && R.target !== "cast") send("repeat", v, true);
    return true;
  }
  function shuffledThere(tracks, order, from, opts) {
    const q = (order || []).map((k) => tracks[k]).filter(Boolean);
    if (!q.length) return;
    const rep = ["off", "all", "one"].includes(opts?.repeat) ? { repeat: opts.repeat } : {};
    send("load", { ...window_(q, 0), from, shuffled: true, ...rep, at: 0, play: true })
      .then((ok) => ok && repThere(rep.repeat))
      .then((ok) => ok && toast(`Playing on ${where(target())}, shuffled${rep.repeat === "all" ? " and repeating" : ""}`));
  }
  // A book (books.js): there, from where they're up to, in order
  function bookThere(tracks, i, at, from) {
    send("load", { ...window_(tracks, Math.max(0, i)), from, shuffled: false, repeat: "off", at, play: true })
      .then((ok) => ok && repThere("off"))
      .then((ok) => ok && toast(`Playing on ${where(target())}`));
  }
  const pq0 = Player.playQueue, pn0 = Player.playNext, aq0 = Player.addToQueue, pb0 = Player.playBook;
  Player.playBook = (tracks, i, at, from) => (away() ? bookThere(tracks, i, at, from) : pb0(tracks, i, at, from));
  // (a Chromecast remembered from before a reload, not connected now: here)
  const away = () => !!R.target && (R.target !== "cast" || !!castDev());
  Player.playQueue = (tracks, i, from, opts) => (away() ? playThere(tracks, i, from) : pq0(tracks, i, from, opts));
  const ps0 = Player.playShuffled;
  Player.playShuffled = (tracks, order, from, shuf, opts) => (away() ? shuffledThere(tracks, order, from, opts) : ps0(tracks, order, from, shuf, opts));
  Player.playNext = (tracks) => (away() ? send("add", { tracks, next: true }).then((ok) => ok && toast(`Plays next on ${where(target())}`)) : pn0(tracks));
  Player.addToQueue = (tracks) => (away() ? send("add", { tracks, next: false }).then((ok) => ok && toast(`Added to the queue on ${where(target())}`)) : aq0(tracks));

  // ---------------------------------------------------------------- the remote bar (#rbar)
  const posOf = (d) => {
    const st = d?.state || {};
    const p = (st.pos || 0) + (st.playing ? now() - d.at : 0);
    return Math.max(0, Math.min(p, st.dur || p));
  };
  const KIND = {
    tv: '<svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
    phone: '<svg viewBox="0 0 24 24"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/></svg>',
    web: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>',
    cast: '<svg viewBox="0 0 24 24"><path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/><path d="M2 12a8 8 0 0 1 8 8M2 16a4 4 0 0 1 4 4"/><path d="M2 20h.01"/></svg>',
  };
  let artKey = null, dragging = false, hintGone = null;
  function render() {
    if (target()) R.last = target();
    // what's playing anywhere may have changed: Show On Discord follows it (player.js; it does
    // nothing unless this is the Windows app with the setting on)
    try { window.discordNow?.(); } catch {}
    const d = shown();
    const was = document.body.classList.contains("remote-on");
    // controlling another: the queue panel (this one's own) closes
    if (d && !was) $("#qClose").click();
    document.body.classList.toggle("remote-on", !!d);
    // Now Playing shows whichever is playing: back to this one's own when it's here again
    if (!d && was) {
      if (!$("#np").hidden) { npKey = null; Player.renderNowPlaying(); }
      Player.renderPlayState(); Player.renderModes(); Player.onTime();
    }
    $("#rbar").hidden = !d;
    // others playing, while this one isn't controlling them: the "Playing on…" hint
    // (2026-12-10: it stays while this one plays too, so the other is still a tap away; its ✕ puts
    // it away until that player stops or another one plays)
    const busy = !d && others().find((x) => x.state?.playing);
    if (hintGone && busy?.id !== hintGone) hintGone = null;
    $("#rhint").hidden = !busy || busy.id === hintGone;
    if (busy) $("#rhintText").textContent = `${real(busy.state.track)?.title || "Playing"} · on ${busy.name}`;
    $("#rhint").dataset.id = busy ? busy.id : "";
    for (const b of document.querySelectorAll(".js-devices")) {
      b.hidden = !R.on;
      b.classList.toggle("on", !!d);
    }
    if (!$("#devPanel").hidden) fillPanel();          // (open: keep it up to date)
    if (!d) return;
    const st = d.state || {}, t = real(st.track);    // (a song this phone lent it: by its own name)
    $("#rTitle").textContent = t ? t.title : "Nothing playing";
    $("#rSub").textContent = t ? [t.artist, t.album].filter(Boolean).join(" · ") : "Play something here and it plays there";
    $("#rWhere").innerHTML = whereHtml(d);
    const key = t ? t.albumKey || t.image || (t.lart ? "l:" + t.lart : "") : "";   // (lart: a phone song's cover, from the phone)
    if (key !== artKey) {
      artKey = key;
      if (t) Player.setArt($("#rArt"), t, 120); else { $("#rArt").src = ""; $("#rArt").style.visibility = "hidden"; }
    }
    $("#rPlay").innerHTML = `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${st.playing ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M8 5v14l11-7z"}"/></svg>`;
    $("#rShuffle").classList.toggle("on", !!st.shuffle);
    $("#rRepeat").classList.toggle("on", st.repeat && st.repeat !== "off");
    $("#rRepeat").classList.toggle("one", st.repeat === "one");
    $("#rRepeat").title = { off: "Repeat: off", all: "Repeat: all", one: "Repeat: this track" }[st.repeat || "off"];
    for (const b of [$("#rPrev"), $("#rNext"), $("#rPlay"), $("#rShuffle"), $("#rRepeat")]) b.disabled = !t;
    if (document.activeElement !== $("#rVol")) { $("#rVol").value = Math.round((st.volume ?? 1) * 100); Player.fill($("#rVol")); }
    renderNp();
    tick();
  }
  // "Playing on …" (the bar and Now Playing): tap for the list of players
  // (and Bring Here beside it, while there's something there to bring: the way back)
  const whereHtml = (d) => `<span class="r-wrow"><button type="button" class="r-where js-where" title="Play on…" aria-label="Playing on ${esc(d.name)}: choose another player">` +
    `${KIND[d.kind] || KIND.web}<span>Playing on ${esc(d.name)}</span><span class="r-caret" aria-hidden="true">▾</span></button>` +
    (d.state?.track ? `<button type="button" class="ghost r-bring js-bring" data-id="${esc(d.id)}" title="Play it here instead, from the same spot (it pauses there)">Bring Here</button>` : "") + "</span>";
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest(".js-bring");
    if (b) { ev.stopPropagation(); ev.preventDefault(); return void bring(b.dataset.id); }
    const w = ev.target.closest(".js-where"); if (!w) return;
    ev.stopPropagation(); ev.preventDefault();
    openPanel(w);
  }, true);

  // ---------------------------------------------------------------- Now Playing, for another
  // (player.js's Now Playing screen, drawn from what that player last said)
  let npKey = null, npQFor = null, npDrag = false;
  function openNp() {
    if (!shown()) return;
    Player.npTab = "next";
    Player.npRecentBtn();                            // (Recent Queues, beside Up Next / Lyrics)
    $("#np").hidden = false;
    Player.npCover();
    npKey = null; npQFor = null; npQSig = null;
    renderNp();
  }
  function renderNp() {
    if ($("#np").hidden) return;
    const d = shown(); if (!d) return;
    const st = d.state || {}, t = real(st.track);
    const key = d.id + "|" + (t ? t.ratingKey : "");
    if (key !== npKey) {
      npKey = key; npQFor = null; npQSig = null;
      if (t) Player.setArt($("#npArt"), t, 480); else { $("#npArt").src = ""; $("#npArt").style.visibility = "hidden"; }
      $("#npTitle").textContent = t ? t.title : "Nothing playing";
      $("#npArtist").textContent = t?.artist || ""; $("#npArtist").dataset.artist = t?.artistKey || "";
      $("#npAlbum").textContent = t?.album || ""; $("#npAlbum").dataset.album = t?.albumKey || "";
      $("#npRate").hidden = true;
      if (typeof npAddPlSync === "function") npAddPlSync();
      for (const el of document.querySelectorAll("#np .js-dur")) el.textContent = fmtDur((st.dur || (t?.duration || 0) / 1000) * 1000) || "0:00";
    }
    // its volume: always worth showing, even where this device's own volume can't be set
    // from the page (an iPhone), because this one is a command sent to the player over there
    const vol = $("#npVolRow");
    if (vol) {
      vol.hidden = typeof st.volume !== "number";
      if (!vol.hidden && document.activeElement !== $("#npVol")) {
        $("#npVol").value = Math.round(st.volume * 100);
        Player.fill($("#npVol"));
        $("#npVolV").textContent = `${Math.round(st.volume * 100)}%`;
      }
    }
    $("#npFrom").innerHTML = (t && Player.isTidal(t) ? Player.srcTag(t) : "") + (st.from ? Player.fromHtml("Playing from", st.from, t) : "");
    $("#npInfo").innerHTML = whereHtml(d);
    for (const b of $("#npTabs").children) b.classList.toggle("on", b.dataset.np === Player.npTab);
    Player.npLyricsTab(t);
    $("#npLyrics").hidden = Player.npTab !== "lyrics";
    $("#npNext").hidden = Player.npTab !== "next";
    if (Player.npTab === "lyrics") { if (t) Player.renderLyrics(t); else $("#npLyrics").innerHTML = ""; }
    else upNext(d);
    const icon = st.playing ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M8 5v14l11-7z";
    for (const b of document.querySelectorAll("#np .js-play")) b.innerHTML = `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}"/></svg>`;
    const rep = st.repeat || "off";
    for (const b of document.querySelectorAll("#np button[data-mode]")) {
      const on = b.dataset.mode === "shuffle" ? !!st.shuffle : rep !== "off";
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
      if (b.dataset.mode === "repeat") { b.title = { off: "Repeat: off", all: "Repeat: all", one: "Repeat: this track" }[rep]; b.classList.toggle("one", rep === "one"); }
      else b.title = st.shuffle ? "Shuffle: on" : "Shuffle: off";
    }
    for (const b of document.querySelectorAll("#np .js-play, #np .js-prev, #np .js-next, #np button[data-mode]")) b.disabled = !t;
    videoBtn();
    npTick(d);
  }
  // Now Playing's film button, for the player shown (17 Dec 2026): its music videos on or off there, as its own film
  // button has them (kept there, for every song with a video). Only while its song has a video it can show; a player
  // that doesn't say (an older one, the Android app's own player, a Chromecast) has none. False: not controlling one.
  function videoBtn() {
    const b = $("#npVideo"), d = shown();
    if (!b || !d) return false;
    const st = d.state || {}, v = st.video && typeof st.video === "object" ? st.video : null;
    const can = !!(st.track && v && v.has);
    b.hidden = !can;
    b.classList.toggle("on", can && !!v.on);
    b.setAttribute("aria-pressed", String(can && !!v.on));
    const who = d.name || "that player";
    const says = !can ? "Music video" : !v.on ? `Video Off on ${who}: tap to show the music video there`
      : v.shown ? `Video On on ${who}: tap to show the cover there instead` : `Video On on ${who} (it shows on its Now Playing): tap to turn it off`;
    b.title = says; b.setAttribute("aria-label", says);
    return true;
  }
  function videoClick() {
    const d = target(), v = d?.state?.video;
    if (!d || !v || !v.has) return;
    const on = !v.on;
    guess((s) => { s.video = { ...(s.video || {}), on, shown: on && !!s.video?.shown }; });
    send("video", on);
  }
  function npTick(d) {
    if ($("#np").hidden || npDrag) return;
    const dur = durOf(d), at = posOf(d);
    for (const el of document.querySelectorAll("#np .js-cur")) el.textContent = fmtDur(at * 1000) || "0:00";
    for (const el of document.querySelectorAll("#np .js-seek")) { el.value = dur ? Math.round(at / dur * 1000) : 0; Player.fill(el); }
    Player.syncLyrics(at);
  }
  const durOf = (d) => d?.state?.dur || (d?.state?.track?.duration || 0) / 1000;
  // Up next: its queue as it last sent it (a tap plays that one there)
  let npQTracks = null;                              // (the queue Up next shows, for its rows' ⋮)
  let npQ = null, npQSig = null;                     // (that queue as fetched, kept while only the filter changes)
  async function upNext(d) {
    const st = d.state || {}, t = st.track, box = $("#npNext");
    const sig = `${d.id}|${st.index ?? ""}|${st.count ?? ""}|${t?.ratingKey || ""}|${st.playing ? 1 : 0}|${st.repeat || ""}`;
    const filter = Player.npFilterText(), fsig = `${sig}|${filter}`;   // (Up Next's filter: player.js qFilteredHtml)
    if (npQFor === fsig) return;
    npQFor = fsig;
    let q = npQSig === sig ? npQ : null;
    if (!q && t) try { q = await takeFrom(d.id); } catch {}
    if (npQFor !== fsig || $("#np").hidden || !Player.remoteOn()) return;
    npQ = q; npQSig = sig;
    $("#npFilterN").textContent = "";
    if (!q?.tracks?.length) { box.innerHTML = `<li class="q-more muted small">${t ? "Its queue isn't known yet." : "Nothing playing there."}</li>`; return; }
    // (a short list on Repeat all there: each song drawn once, as this player's own: QueueFill.once)
    const i = q.index, shown = QueueFill.once(q.tracks, i, st.repeat, Player.PS.queueMax), all = shown || [...q.tracks.keys()];
    const p = all.indexOf(i), end = Math.min(all.length, p + 1 + Player.Q_AFTER),
      num = id => (q.nums ? q.nums[id] || "" : shown ? shown.indexOf(id) + 1 : null);   // (its own numbers; an older player's: as drawn)
    const base = Number.isInteger(st.index) ? st.index - i : null;   // (its own number for the first one here)
    npQTracks = q.tracks;
    // (as this player's own Up next: the artist and album link to their pages, ⋮ the player's menu)
    const row = (x, k) => {
      const cur = k === i;
      return `<li class="${cur ? "playing" : st.repeat === "one" ? "q-held" : k < i ? "past" : ""}"${!cur && base != null && base + k >= 0 ? ` data-rj="${base + k}"` : ""}>` +
        `<span class="q-n">${cur ? (st.playing ? "▶" : "❚❚") : num(k) ?? (base ?? 0) + k + 1}</span>${listArt(x)}` +
        `<div class="meta"><div>${mvTag(x)}${esc(x.title)}</div><div class="muted small">${Player.isTidal(x) ? Player.srcTag(x) : ""}${songLinks(x, { touch: false })}</div></div>` +
        `<span class="muted small">${fmtDur(x.duration)}</span>` +
        `<button class="ghost more q-x" data-rm="${k}" aria-label="More options" title="More">⋮</button></li>`;
    };
    // filtered: the whole of what it sent is searched (each row still jumps to its own place there)
    const f = Player.qFilteredHtml(q.tracks, i, filter, row, shown);
    Player.qFilterCount($("#npFilterN"), f, all.length);
    if (f) { box.innerHTML = f.html; return; }
    box.innerHTML = all.slice(p, end).map((k) => row(q.tracks[k], k)).join("") +
      (end < all.length ? `<li class="q-more muted small">…and ${plural(all.length - end, "more track")}</li>` : "");
  }
  // Now Playing's buttons while it shows another (player.js hands them here)
  function control(c, arg) {
    if (!shown()) return false;
    if (!target()) return true;                      // (briefly out of touch: nothing to tell)
    switch (c) {
      case "toggle": $("#rPlay").onclick(); break;
      case "next": $("#rNext").onclick(); break;
      case "prev": $("#rPrev").onclick(); break;
      case "shuffle": $("#rShuffle").onclick(); break;
      case "repeat": $("#rRepeat").onclick(); break;
      case "seekTo": npDrag = false; { const dur = durOf(target()); if (dur) control("seek", arg * dur); } break;
      case "seek": if (isFinite(+arg)) { guess((s) => { s.pos = +arg; }); send("seek", +arg); } break;
      case "jump": if (Number.isInteger(arg) && arg >= 0) { npQFor = null; send("jump", arg); } break;
    }
    return true;
  }
  function dragTo(frac) {
    npDrag = true;
    const at = frac * durOf(shown());
    for (const el of document.querySelectorAll("#np .js-cur")) el.textContent = fmtDur(at * 1000) || "0:00";
    for (const el of document.querySelectorAll("#np .js-seek")) Player.fill(el);
  }
  function tick() {
    if (playingHere() || R.target) contHide();       // (something's playing: no offer of another's)
    // gone (closed, asleep) for a while, not just StormAmp restarting: stop controlling it
    if (R.target && !target()) {
      R.lost = R.lost || Date.now();
      if (Date.now() - R.lost > 30000) { R.lost = 0; toast("The player you were controlling has gone."); setTarget(null); }
    } else R.lost = 0;
    castState();                                     // (the Chromecast this page controls, for Activity)
    lendWatch();                                     // (songs lent to a player left to carry on: taken back once it stops)
    const d = shown(); if (!d || dragging) return;
    const dur = d.state?.dur || (d.state?.track?.duration || 0) / 1000, at = posOf(d);
    $("#rCur").textContent = fmtDur(at * 1000) || "0:00";
    $("#rDur").textContent = fmtDur(dur * 1000) || "0:00";
    $("#rSeek").value = dur ? Math.round(at / dur * 1000) : 0; Player.fill($("#rSeek"));
    npTick(d);
  }
  // what the player does once told, shown at once (its own report follows)
  const guess = (f) => { const d = target(); if (d) { if (d.state?.playing) d.state.pos = posOf(d); d.at = now(); f(d.state || (d.state = {})); render(); } };
  $("#rPlay").onclick = () => { const p = target()?.state?.playing; guess((s) => { s.playing = !p; }); send(p ? "pause" : "play"); };
  $("#rNext").onclick = () => send("next");
  $("#rPrev").onclick = () => send("prev");
  $("#rShuffle").onclick = () => { const on = !target()?.state?.shuffle; guess((s) => { s.shuffle = on; }); send("shuffle", on); };
  $("#rRepeat").onclick = () => {
    const v = { off: "all", all: "one", one: "off" }[target()?.state?.repeat || "off"];
    guess((s) => { s.repeat = v; }); send("repeat", v);
  };
  $("#rSeek").oninput = () => {
    dragging = true; Player.fill($("#rSeek"));
    const d = target(), dur = d?.state?.dur || 0;
    $("#rCur").textContent = fmtDur($("#rSeek").value / 1000 * dur * 1000) || "0:00";
  };
  $("#rSeek").onchange = () => {
    dragging = false;
    const dur = target()?.state?.dur || 0; if (!dur) return;
    const sec = $("#rSeek").value / 1000 * dur;
    guess((s) => { s.pos = sec; }); send("seek", sec);
  };
  let volTimer = null;
  const volChanged = (el) => {
    Player.fill(el);
    const v = el.value / 100;
    if (el.id === "npVol") $("#npVolV").textContent = `${el.value}%`;
    const d = shown(); if (d?.state) d.state.volume = v;      // (shown at once; its own report follows)
    for (const other of [$("#rVol"), $("#npVol")]) if (other && other !== el) { other.value = el.value; Player.fill(other); }
    clearTimeout(volTimer);
    volTimer = setTimeout(() => send("volume", v, true), 150);
  };
  $("#rVol").oninput = () => volChanged($("#rVol"));
  // (nothing being controlled: it's this player's own volume, and player.js has that one)
  if ($("#npVol")) $("#npVol").oninput = () => { if (shown()) volChanged($("#npVol")); };
  for (const el of [$("#rArt"), $("#rMeta")]) Player.tapOnly(el, () => openNp());   // (a tap: no pointer left behind; player.js tapOnly)
  $("#rMore").onclick = (ev) => playingMenu(ev.currentTarget);
  // Stop: playback ends there (and anything waiting here), and this one stops controlling it
  $("#rStop").onclick = async () => {
    const d = target(), name = d ? where(d) : "";
    const ok = d ? await send("stop") : false;
    setTarget(null);
    if (S.pl.queue.length) Player.stopPlayer();
    if (ok) toast(`Stopped on ${name}`);
  };
  $("#rhintGo").onclick = () => { const id = $("#rhint").dataset.id; if (id) setTarget(id); };
  $("#rhintBring").onclick = () => bring($("#rhint").dataset.id);
  $("#rhintX").onclick = () => { hintGone = $("#rhint").dataset.id || null; $("#rhint").hidden = true; };
  // Bring Here (2026-11-16): another of the person's players' queue, here, from the same song and
  // spot, and it pauses there. Play on…'s "move" the other way round: the one it comes from is the
  // one being moved from, whether or not this one was controlling it.
  let bringing = false;
  async function bring(id) {
    if (!id || id === me || bringing) return;
    const d = devOf(id), name = where(d) || "the other player";
    if (!d?.state?.track) return toast(`Nothing's playing on ${name}`);
    bringing = true;
    closePanel();
    try {
      R.target = id;                                   // (choose moves from the one in charge)
      await choose(null, "move");
      if (!R.target && Player.curTrack()) toast(`Brought here from ${name}`);
    } finally { bringing = false; }
  }

  // ---------------------------------------------------------------- "Play on…"
  function closePanel() { $("#devPanel").hidden = true; R.ask = null; }
  const phoneName = () => { const n = R.devices.find((d) => d.id === me)?.name; return n ? `This phone (${n})` : "This phone"; };
  function openPanel(btn) {
    const p = $("#devPanel");
    if (!p.hidden) return closePanel();
    forgetCast();
    R.ask = null;
    fillPanel();
    p.hidden = false;
    place(p, btn);
    refresh();                                         // (what's there right now, not as last heard)
  }
  // Next to the button it came from (above it, or below one at the top), kept on screen;
  // else at the top right (from Settings)
  function place(p, btn) {
    const by = [btn, $("#rbar"), $("#player")].find((e) => e && e.offsetParent !== null && e.getBoundingClientRect().width);
    const r = by?.getBoundingClientRect();
    const w = p.offsetWidth, gap = 8;
    p.style.right = Math.min(Math.max(gap, r ? innerWidth - r.right : gap), Math.max(gap, innerWidth - w - gap)) + "px";
    const below = !r || r.top < innerHeight / 2;
    p.style.top = below ? (r ? r.bottom + 6 : 60) + "px" : "auto";
    p.style.bottom = below ? "auto" : Math.max(gap, innerHeight - r.top + 6) + "px";
    p.style.maxHeight = Math.max(160, (below ? innerHeight - (r ? r.bottom + 6 : 60) : r.top - 6) - gap) + "px";
  }
  // Ask the server now (the list otherwise follows changes as they're heard)
  async function refresh() {
    const b = $("#devRefresh");
    b?.classList.add("spin");
    try {
      const r = await get("/api/remote/devices?v=-1");
      R.devices = r.devices;
      R.skew = r.now - Date.now() / 1000; R.heard = true;
    } catch (e) { toast(`Couldn't get your players: ${e.message}`); }
    $("#devRefresh")?.classList.remove("spin");
    render();
  }
  function fillPanel() {
    const p = $("#devPanel");
    const ask = (id) => {                              // whose queue? (see picked)
      if (R.ask !== id) return "";
      const mine = trackOf(R.target || null), theirs = trackOf(id || null), here = !id;
      const away = here && R.target && R.target !== "cast" ? where(devOf(R.target)) || "the other player" : "";
      return `<div class="dev-ask">
        <button type="button" class="dev-opt" data-go="move" data-to="${esc(id)}"><strong>${here ? "Bring" : "Move"} “${esc(mine.title)}” ${here ? "here" : "there"}</strong>
          <span class="muted small">${here ? "Its queue plays here, from the same spot" : "This queue plays there, from the same spot"}</span></button>
        ${theirs ? `<button type="button" class="dev-opt" data-go="join" data-to="${esc(id)}"><strong>${here ? "Keep" : "Use"} “${esc(theirs.title)}”</strong>
          <span class="muted small">${here ? `Carry on with this device's own queue${away ? ` (${esc(away)} pauses)` : ""}` : "Play the queue already there"}</span></button>` : ""}
        ${away ? `<button type="button" class="dev-opt" data-go="leave" data-to=""><strong>Leave It on ${esc(away)}</strong>
          <span class="muted small">Stop controlling ${esc(away)}: it carries on as it is${theirs ? ", and nothing plays here" : ""}</span></button>` : ""}
      </div>`;
    };
    // what it's playing (its album art, with the kind of player on it), else the kind of player
    const icon = (kind, t) => t ? `<span class="dev-ic has-art">${listArt(t)}<span class="dev-kind">${KIND[kind] || KIND.web}</span></span>`
      : `<span class="dev-ic">${KIND[kind] || KIND.web}</span>`;
    const row = (id, kind, name, sub, on, rid) => `<div class="dev-line${devOf(id)?.live === false ? " dev-off" : ""}"><button type="button" class="dev-row${on ? " on" : ""}" data-dev="${esc(id)}">
      ${icon(kind, trackOf(id || null))}<span class="dev-main"><span class="dev-n">${esc(name)}</span>
      <span class="muted small">${esc(sub)}</span></span>${on ? '<span class="dev-tick">✓</span>' : ""}</button>${rid
        ? `<button type="button" class="ghost icon dev-ren" data-ren="${esc(rid)}" title="Rename" aria-label="Rename ${esc(name)}">✎</button>` : ""}</div>${ask(id)}`;
    const sub = (d) => d.live === false ? "Not answering: switched off?"
      : d.state?.track ? `${d.state.playing ? "Playing" : "Paused"}: ${real(d.state.track).title} · ${real(d.state.track).artist || ""}` : "Nothing playing";
    const here = Player.curTrack() ? `${!Player.audio.paused ? "Playing" : "Paused"}: ${Player.curTrack().title}` : "";
    const list = others();
    // Chromecasts: the one cast to; else (Chrome) one row that opens Chrome's Cast picker, or
    // (the app) each one on the network by name
    const cd = castDev(), CA = window.Cast;
    const casts = !CA ? "" : (cd ? row("cast", "cast", cd.name, sub(cd), R.target === "cast", null) : "") +
      (CA.picker ? (!cd && CA.available() ? row("cast:pick", "cast", "Chromecast…", "Choose one to cast to", false, null) : "")
        : CA.routes().filter((r) => !cd || r.name !== cd.name).map((r) => row("cast:" + r.id, "cast", r.name, "Chromecast", false, null)).join(""));
    p.innerHTML = `<div class="act-head"><strong>Play on</strong><span class="dev-tools"><button type="button" class="ghost icon" id="devRefresh" title="Refresh" aria-label="Refresh the list"><svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/></svg></button><button type="button" class="ghost" id="devClose" aria-label="Close">✕</button></span></div>
      ${row("", A ? "phone" : "web", A ? phoneName() : `This browser (${myName()})`, here, !R.target, me)}
      ${list.map((d) => row(d.id, d.kind, d.name, sub(d), d.id === R.target, d.id)).join("")}${casts}
      <p class="muted small dev-note">${list.length || casts ? "If both have a queue, you choose which one carries on."
        : "Your other StormAmp players show here while they're open: the TV app, StormAmp in a browser, the phone app."}</p>`;
    p.querySelector("#devClose").onclick = closePanel;
    p.querySelector("#devRefresh").onclick = (ev) => { ev.stopPropagation(); refresh(); };
    p.onclick = (ev) => {
      ev.stopPropagation();                          // (the list may be redrawn under the click)
      const go = ev.target.closest("[data-go]");
      if (go) return choose(go.dataset.to || null, go.dataset.go);
      const ren = ev.target.closest("[data-ren]");
      if (ren) return rename(ren.dataset.ren, R.devices.find((d) => d.id === ren.dataset.ren)?.name || (ren.dataset.ren === me ? myName() : ""));
      const b = ev.target.closest("[data-dev]"); if (b) picked(b.dataset.dev);
    };
  }
  // a player's name, as the person's apps show it: kept by the player itself
  async function rename(id, old) {
    closePanel();
    if (!id) return;
    let sent = false;
    const body = await dialog("Rename player", `<input id="devName" maxlength="60" style="width:100%" value="${esc(old)}" aria-label="Name">`, {
      ok: "Rename", onOpen: (b) => setTimeout(() => { const i = b.querySelector("#devName"); i.focus(); i.select(); }),
      // (another player's: told with the window open, so if it can't be, the name stays as typed - 23 Dec 2026)
      check: async (b) => {
        const n = b.querySelector("#devName").value.trim();
        if (!n || n === old || (id === me && isPlayer)) return "";
        try { await api("/api/remote/command", { to: id, cmd: "name", arg: n }); sent = true; }
        catch (e) { return e.status === 404 ? "That player has gone (closed, or asleep)." : e.message; }
      } });
    const name = body?.querySelector("#devName").value.trim();
    if (!name || name === old) return;
    if (id === me && isPlayer) { try { localStorage.setItem("ppe.deviceName", name); } catch {} changed(); return; }
    if (sent) toast(`Renamed to “${name}”`);
  }
  // Settings while another player's controlled (2026-12-19, the user's: "can there be a section to the remote device
  // settings"): a tab of its own, "On <its name>", first in Settings (player.js playerSettings). Only what that player says
  // it has: its name; volume; music videos; its visualiser and Picture Quality (a TV, a browser or the Windows app); its
  // playback settings (a browser or the Windows app, cmd "set"). Each goes there as it's changed, not with Save, and the
  // section follows what the player says. Not for a Chromecast: it has none of its own.
  const farDev = () => (R.on && R.target && R.target !== "cast" ? target() : null);
  const VIZ_OFF = "cover";
  function setHtml(row) {
    const d = farDev(); if (!d) return "";
    const st = d.state || {}, v = st.viz && typeof st.viz === "object" ? st.viz : null, p = st.prefs && typeof st.prefs === "object" ? st.prefs : null;
    const sel = (k, list, label) => `<select data-far="${k}" aria-label="${label}">${list.map(([x, n]) => `<option value="${esc(x)}">${esc(n)}</option>`).join("")}</select>`;
    const sw = (k) => `<input type="checkbox" class="switch" data-far="${k}">`;
    const slide = (k, max) => `<span class="set-xf"><input type="range" class="slider" data-far="${k}" min="0" max="${max}" step="1"><span data-farv="${k}"></span></span>`;
    const styles = v && typeof VIZ_STYLES !== "undefined" ? VIZ_STYLES.filter(([x]) => x === v.style || !Array.isArray(v.works) || v.works.includes(x)) : [];
    const kbps = typeof MP3_KBPS !== "undefined" ? MP3_KBPS : [];
    return `<h4 class="set-h" data-farid="${esc(d.id)}" data-far>On ${esc(where(d))}</h4>
    <div class="set-card" data-farcard>
      <p class="muted small set-farnote">You're controlling ${esc(where(d))}. These are its own settings, and change there straight away.</p>
      ${row("Name", "What your devices call it.", `<input type="text" data-far="name" maxlength="60" aria-label="Name">`, "div", "rename")}
      ${isFinite(st.volume) && st.volume !== null ? row("Volume", "", slide("volume", 100), "div", "loud quiet") : ""}
      ${st.video && typeof st.video === "object" ? row("Music Videos", "A song's video in place of its cover on Now Playing there, when it has one.", sw("video"), "label", "film") : ""}
      ${styles.length ? row("Visualiser", "Shows it there now, or the cover.", sel("style", [[VIZ_OFF, "Cover"], ...styles], "Visualiser"), "div", "visualizer animation") : ""}
      ${v && typeof v.quality === "string" && typeof VizQual !== "undefined" ? row("Picture Quality", "How finely its visualisers are drawn. Auto: as sharp as it manages smoothly.", sel("quality", VizQual.MODES, "Picture Quality"), "div", "visualiser resolution sharp battery") : ""}
      ${p ? row("Crossfade", "", slide("crossfade", 12), "div", "fade gap gapless") +
        row("Keep Albums Together", "No crossfade between consecutive tracks of the same album.", sw("smart"), "label") +
        row("Keep Playing", "More like the last songs once its queue runs out.", sw("autoplay"), "label", "autoplay radio") +
        row("Loudness Levelling", "", sel("level", [["off", "Off"], ["auto", "Automatic"], ["track", "Track"], ["album", "Album"]], "Loudness Levelling"), "div", "volume normalise") +
        row("Streaming Quality", "For songs that aren't downloaded there.", sel("stream", [["original", "Original"], ...kbps.map((k) => [k, `MP3 ${k} kbps`])], "Streaming Quality"), "div", "bitrate mp3 flac") +
        row("MP3 Only on Mobile Data", "On Wi-Fi the originals play.", sw("streamMobile"), "label") : ""}
    </div>`;
  }
  function setWire(b) {
    const card = b.querySelector("[data-farcard]"), head = b.querySelector("[data-farid]");
    if (!card || !head) return;
    const id = head.dataset.farid, sent = new Map();     // (what was just changed here: not put back by what it said before it heard)
    const held = new Set();                               // (a name it couldn't be told: left as typed till it's changed again, 23 Dec 2026)
    const dev = () => R.devices.find((d) => d.id === id) || null;
    const said = (d) => {
      const st = d.state || {}, v = st.viz || {}, p = st.prefs || {};
      return { name: d.name, volume: Math.round((+st.volume || 0) * 100), video: !!st.video?.on, style: v.open ? v.style : VIZ_OFF, quality: v.quality, ...p };
    };
    const words = (el) => {
      if (el.type === "range") el.style.setProperty("--p", +el.value / +el.max || 0);   // (its filled part)
      const o = card.querySelector(`[data-farv="${el.dataset.far}"]`);
      if (o) o.textContent = el.dataset.far === "volume" ? `${el.value}%` : +el.value ? `${el.value} s` : "Off";
    };
    const fill = () => {
      const d = dev(), now_ = d ? said(d) : {};
      card.classList.toggle("net-off", !d);
      if (d) {                                            // (renamed: its tab and heading too)
        const n = `On ${where(d)}`;
        for (const el of [head, b.querySelector(`#dSetTabs [data-tab="${CSS.escape(head.dataset.tab || "")}"]`)]) if (el && el.textContent !== n) el.textContent = n;
        const nt = card.querySelector(".set-farnote"), say = `You're controlling ${where(d)}. These are its own settings, and change there straight away.`;
        if (nt.textContent !== say) nt.textContent = say;
      }
      for (const el of card.querySelectorAll("[data-far]")) {
        const k = el.dataset.far;
        el.disabled = !d;                                 // (gone: closed, or asleep)
        if (!d || now_[k] === undefined) continue;
        if (sent.has(k) && performance.now() - sent.get(k) < 4000) continue;
        if (held.has(k)) continue;
        if (el === document.activeElement && (k === "name" || el.tagName === "SELECT" || el.matches(":active"))) continue;
        if (el.type === "checkbox") el.checked = !!now_[k]; else if (el.value !== String(now_[k])) el.value = String(now_[k]);
        words(el);
      }
    };
    const tell = async (k, cmd, arg) => {
      const d = dev(); if (!d) return;
      sent.set(k, performance.now());
      held.delete(k);
      try { await api("/api/remote/command", { to: id, cmd, arg }); }
      catch (e) {
        sent.delete(k);
        toast(e.status === 404 ? `${d.name} has gone (closed, or asleep).` : e.status === 400 ? "StormAmp Server needs restarting first (to know this one)." : `Couldn't reach ${d.name}: ${e.message}`);
        if (k === "name") { held.add(k); return; }       // (the name as typed stays, to send again)
        if (document.activeElement && card.contains(document.activeElement)) document.activeElement.blur();
        fill();
      }
    };
    const slideT = {};
    card.addEventListener("input", (ev) => {
      const el = ev.target.closest("input[type=range][data-far]"); if (!el) return;
      const k = el.dataset.far;
      words(el); sent.set(k, performance.now());
      clearTimeout(slideT[k]);                               // (a moment after it stops: not one for every step)
      slideT[k] = setTimeout(() => (k === "volume" ? tell(k, "volume", +el.value / 100) : tell(k, "set", { [k]: +el.value })), 250);
    });
    card.addEventListener("change", (ev) => {
      const el = ev.target.closest("[data-far]"); if (!el || el.type === "range") return;
      const k = el.dataset.far;
      if (k === "name") { const n = el.value.trim(); if (n && n !== dev()?.name) tell(k, "name", n); else if (!n) el.value = dev()?.name || ""; }
      else if (k === "video") tell(k, "video", el.checked);
      else if (k === "style") tell(k, "viz", el.value === VIZ_OFF ? { open: false, quiet: true } : { style: el.value, open: true, quiet: true });
      else if (k === "quality") tell(k, "viz", { quality: el.value, quiet: true });
      else tell(k, "set", { [k]: el.type === "checkbox" ? el.checked : el.value });
    });
    fill();
    const t = setInterval(() => (card.isConnected && $("#dlg").open ? fill() : clearInterval(t)), 1000);
  }
  for (const b of document.querySelectorAll(".js-devices")) b.onclick = (ev) => { ev.stopPropagation(); openPanel(b); };
  document.addEventListener("click", (ev) => { if (!$("#devPanel").hidden && !ev.target.closest("#devPanel")) closePanel(); });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") closePanel(); });

  return { start, changed, open: openPanel, get target() { return R.target; },
    // Activity's Control on one of your players: that one is the player the bar drives from now
    // (its own queue carries on; nothing is moved there)
    use: (id) => choose(id === me ? null : id, "join"),
    // Activity's Bring Here: that one's queue plays here instead (bring, above)
    bring: (id) => bring(id),
    mine: () => me,
    // the server's clock as this page reckons it (null until it's been heard from): activity.js
    // works out how far a song has got from it, so every device agrees instead of each counting
    // from when its own poll happened to come back
    serverNow: () => (R.heard ? now() : null),
    // for player.js, while another is being controlled: Now Playing shows and drives that one
    get active() { return !!shown(); }, control, dragging: dragTo, openNp, renderNp, videoBtn, videoClick,
    track: () => real(shown()?.state?.track) || null, pos: () => posOf(shown()),
    from: () => [shown()?.state?.from || "", real(shown()?.state?.track) || null],
    // (player.js, Settings: Play Phone Songs On Other Devices turned off - what's lent now is taken back)
    lendOver,
    // (app.js favAlready) undefined: this player's own; null: the other isn't heard from
    there: () => (away() ? target()?.state || null : undefined), tell: (cmd, arg) => send(cmd, arg),
    setHtml, setWire,                                 // (Settings' section for the one being controlled)
    targetName: () => where(shown()),                 // (the one being controlled: the visualiser menu says "On …")
    upNextTrack: (k) => npQTracks?.[k] || null,
    // A kept queue put back on the player being controlled (player.js restoreKept, from Recent
    // Queues): there, in the order it was kept, from the song that was playing. False if this
    // page isn't controlling another player after all, and the caller plays it here instead.
    backThere(tracks, i, from, shuffled) {
      if (!away()) return false;
      send("load", { ...window_(tracks, Math.max(0, i)), from, shuffled: !!shuffled, at: 0, play: true })
        .then((ok) => ok && toast(`Back to ${plural(tracks.length, "song")} on ${where(target())}`));
      return true;
    },
    // Show On Discord (player.js, the Windows app): another of this person's players with music
    // on, for when this one hasn't. Only one that's playing, and only one the server has heard
    // from lately, so a phone left paused or asleep doesn't keep a song on their profile.
    // The freshest wins if two are going.
    elsewhere() {
      const best = R.devices
        .filter((d) => d.id !== me && d.live && d.state?.playing && d.state.track?.title && !d.state.track.lent)   // (a lent song: never named on Discord)
        .sort((a, b) => (b.at || 0) - (a.at || 0))[0];
      if (!best) return null;
      const t = best.state.track;
      return { title: t.title || "", artist: t.artist || "", album: t.album || "",
        durMs: Math.round((best.state.dur || (t.duration || 0) / 1000) * 1000),
        posMs: Math.round(posOf(best) * 1000), playing: true, device: best.name || "",
        rk: String(t.ratingKey || "") };
    } };
})();
window.ppeRemote = Remote;
