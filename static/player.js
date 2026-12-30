"use strict";
// In-app player. Two audio "decks": the next track loads on the idle deck while the
// current one plays, so it can start the moment the current one ends (gapless) or
// overlap it (crossfade). Loudness levelling uses Plex's own analysis of each track.
// Volume, levelling and fades are all element volumes (no Web Audio), so playback
// keeps working in the background and on the phone's lock screen.

// ---------------------------------------------------------------- hand off to Plex
// Android: hand the track to the Plexamp app. Elsewhere: Plexamp on the same device if
// Plex can see one there, otherwise the track's page in Plex Web.
const isAndroid = /Android/i.test(navigator.userAgent);
const trackUri = (rk) => `server://${S.status.machineId}/com.plexapp.plugins.library/library/metadata/${rk}`;
const plexWeb = (page, key) => `https://app.plex.tv/desktop/#!/server/${S.status?.machineId}/${page}?key=${encodeURIComponent(key)}`;
const plexWebUrl = (rk) => plexWeb("details", "/library/metadata/" + rk);   // a track, album or artist
const plexPlaylistUrl = (id) => plexWeb("playlist", "/playlists/" + id);
// "Open in Plex ↗" for a page's header (none offline or before Plex is known)
// "⇱ Plex", as the player's button: the page opens in Plex Web
const plexLink = (url) => (S.offline || !S.status?.machineId ? ""
  : `<a class="ext-btn" href="${esc(url)}" target="_blank" rel="noopener" title="Open in Plex Web">⇱ Plex</a>`);
// the small square buttons by a title (each says what it does when pointed at)
const ICON = {
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l-1 6 4 4v2h-5v6l-1 1-1-1v-6H6v-2l4-4z"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5zM14 6.5l3 3"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  // Add to Playlist's buttons (2026-12-04, the owner's ask): a list's lines with a plus, before the words
  plAdd: '<svg class="pl-add-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h13M3 12h13M3 18h8M18 13v8M14 17h8"/></svg>',
  // Edit Mode (2026-11-18, the owner's ask): a playlist's three lines with a pencil over them,
  // as the favourite button has them with a play triangle
  plEdit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M3 12h13M3 18h8"/><path d="M14 21l.5-2.4 4.6-4.6a1.2 1.2 0 0 1 1.7 1.7l-4.6 4.6z"/></svg>',
};
const PL_ADD_SVG = ICON.plAdd;    // (by another name for local.js, whose own ICON hides this one)
const playBtn = (rk) => `<button class="play" data-play="${esc(rk)}" title="Play" aria-label="Play"><svg class="glyph" viewBox="0 0 24 24"><path d="M7 4.5v15l12.5-7.5z"/></svg></button>`;
const moreBtn = (rk) => (typeof addToBtn === "function" ? addToBtn(rk) : "") + `<button class="ghost more" data-more="${esc(rk)}" title="More" aria-label="More options">⋮</button>`;

async function checkPlayer() {
  try { S.plexamp = (await api("/api/player")).plexamp; } catch { S.plexamp = null; }
}
addEventListener("focus", () => { if (S.status && !S.offline) checkPlayer(); });  // Plexamp may have been opened or closed meanwhile

async function sendToPlex(t) {
  if (isTidal(t)) return void window.open(`https://listen.tidal.com/track/${encodeURIComponent(t.tidal)}`, "_blank", "noopener");
  if (!S.status?.machineId) return toast("Still connecting to Plex…");
  if (isAndroid) return void window.open(`https://listen.plex.tv/player/playback/playMedia?uri=${encodeURIComponent(trackUri(t.ratingKey))}`, "_blank", "noopener");
  if (!S.plexamp) return void window.open(plexWebUrl(t.ratingKey), "_blank", "noopener");
  try {
    const r = await api("/api/play", { ratingKey: t.ratingKey });
    toast(`Playing “${t.title}” in Plexamp${r.player ? ` on ${r.player}` : ""}`);
  } catch (e) {
    S.plexamp = null;
    toast(`${e.message}. Opening it in Plex Web instead.`, 6000);
    window.open(plexWebUrl(t.ratingKey), "_blank", "noopener");
  }
}

// ---------------------------------------------------------------- settings
// crossfade: seconds of overlap between tracks (0 = gapless). smart: never crossfade
// between consecutive tracks of one album (live and continuous albums stay seamless).
// level: "auto" (album gain when playing through an album, else track gain) | "track" |
// "album" | "off". report: Now Playing and play counts in Plex. quality: downloads, "original"
// or an MP3 bitrate, MP3_KBPS ("320" … "96": Plex's conversion; "mp3", from before there was a
// choice, is "320"). ahead: how many upcoming tracks to keep on the device (phones),
// aheadQuality: as quality, or "stream" (the default): what streaming would play now (aheadQ). stream: what plays when it isn't downloaded, as quality;
// streamMobile: the MP3 only on mobile data, originals on Wi-Fi.
// updateMobile (the Android app): its updates download on mobile data too, not only on Wi-Fi.
// vizPhone (a phone's browser): the visualiser, from the songs' copies on the phone (viz.js).
// autoplay: Keep Playing, more like the last songs when the queue runs out (radioTopUp; the app's in Hub.kt).
// queueMax / queuePrev: Queue Size and Earlier Songs Kept (queuefill.js: Up Next fills itself to that many, as it plays).
const PS = { crossfade: 0, smart: true, level: "off", report: true, quality: "original", ahead: isTouch() ? 5 : 0, aheadQuality: "stream",
  stream: "original", streamMobile: true, updateMobile: true, vizPhone: true, autoplay: true, autoArchive: true,
  queueMax: QueueFill.MAX.normal, queuePrev: QueueFill.PREV.normal };
try { Object.assign(PS, JSON.parse(localStorage.getItem("ppe.player")) || {}); } catch {}
const MP3_KBPS = ["320", "256", "192", "128", "96"];   // (as app.py's)
// (tracks ahead followed nothing before "stream" was a choice: the old default, Original, follows streaming now)
if (!PS.aheadV) { if (PS.aheadQuality === "original") PS.aheadQuality = "stream"; PS.aheadV = 1; }
// (the phone's visualiser was off unless turned on: on now, once, for phones that kept the old off)
if (!PS.vizPhoneV) { PS.vizPhone = true; PS.vizPhoneV = 1; }
for (const k of ["stream", "quality", "aheadQuality"]) if (!(k === "aheadQuality" && PS[k] === "stream") && PS[k] !== "original" && !MP3_KBPS.includes(PS[k])) PS[k] = PS[k] === "mp3" ? "320" : "original";
// a quality as the Android app takes it: one from before the choice of bitrates knows only "mp3"
const appQuality = (q) => q === "original" || typeof (window.StormAmpApp || window.StormAmpPC)?.kbps === "function" ? q : "mp3";
// what to add to a track's stream address for an MP3 of quality q
const mp3Query = (q) => `fmt=mp3&kbps=${q === "mp3" ? "320" : q}`;
// An iPhone's or iPad's browser can't seek in FLAC (it says it has, and plays on from where it
// was): asked for the original, it gets a FLAC as Apple Lossless, the same audio (app.py, remuxed.py)
const APPLE = !window.StormAmpApp && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
const origQuery = () => (APPLE ? "alac=1" : "");
const saveSettings = () => { try { localStorage.setItem("ppe.player", JSON.stringify(PS)); } catch {} };
// Plex's MP3 conversion in place of the original, by the Streaming setting (a browser only
// knows it's on mobile data on Android)
const smallStream = () => PS.stream !== "original" && (!PS.streamMobile || navigator.connection?.type === "cellular");
// the quality tracks are kept ahead at: their own setting, or (the default) what streaming plays now
const aheadQ = () => PS.aheadQuality !== "stream" ? PS.aheadQuality : smallStream() ? PS.stream : "original";
// Tidal songs (owner, with Tidarr: tidal.js) play whole through Tidarr's own player. They're
// queue tracks like the library's, with ratingKey "tidal-<id>" and `tidal` (the id): nothing
// about them goes to Plex (plays, ratings, info), and they aren't kept ahead for offline.
const isTidal = (t) => !!t?.tidal;
// A book's audio file (books.js): `book` its Audiobookshelf id, `start` where in the book the
// file starts. Played as it is (no levelling, crossfade, shuffle or repeat), not counted as a
// play in Plex, never kept ahead (they're big); where it's up to always goes back (reportNow).
const isBook = (t) => !!t?.book;
// A song on the phone itself (the Android app; local.js, LocalMusic.kt): ratingKey "lcl_<id>" (or "lcd_<n>"),
// `local`, played by the app from the phone. Nothing about it goes to the server: no info, lyrics, plays,
// ratings, radio or downloads, and its cover comes from the phone (localArtSrc).
const isLocal = (t) => !!t?.local;
// A song LENT by the person's phone (5 Dec 2026: Play Phone Songs On Other Devices; remote.js lends it, on the phone):
// `lent` {id, direct, via}, ratingKey "lent:<id>", and still `local` - so everything above holds for it (nothing to
// Plex, no info, lyrics, ratings, radio, downloads or tracks ahead). But it is NOT a file on this device: it plays
// straight from the phone (lent.direct) only where this page may fetch a plain http address - a page that is http
// itself, or an app that says its page may (lentDirect) - and otherwise, or after an error or 8 s without starting,
// from the server's copy (/api/lent/<id>) when the phone allowed that (lent.via). With neither it's a song that
// couldn't play. No cover comes with it, and the server is only ever told "A song from your phone" (lentHide).
const isLent = (t) => !!t?.lent && typeof t.lent.id === "string" && !!t.lent.id;
const isMine = (t) => isLocal(t) && !isLent(t);    // (a file on THIS device: the phone's or the PC's own)
// (review 5 Dec 2026: a page that is http itself no longer counts. The page's own security rules (media-src 'self')
// refuse a sound from another address, so every such song failed. Only an app saying its page may.)
const lentDirectOk = () => {
  try { return !!(window.StormAmpApp || window.StormAmpPC)?.lentDirect?.(); } catch { return false; }
};
const lentSrcs = (t) => {
  const a = [], l = t.lent;
  if (typeof l.direct === "string" && /^https?:\/\/[^\s"'<>]+$/.test(l.direct) && lentDirectOk()) a.push(l.direct);
  if (l.via === true && /^[A-Za-z0-9_-]{22,64}$/.test(l.id)) a.push(`/api/lent/${l.id}`);
  return a;
};
const lentHide = (t) => ({ ratingKey: `lent:${t.lent.id}`, local: true, lent: { id: t.lent.id }, title: "A song from your phone", artist: "", album: "", duration: t.duration });
// The queue's `from` names something of this device's own (a folder, album, playlist or search of its songs) when
// the queue was started with any of them in it: then it's never told to the server, even once they've all left the
// queue (audit 2026-11-27 L19). S.pl.lfrom says so (markFrom, where a queue starts); the names are kept on the
// device too (never sent anywhere), for a queue put back by the Android app's player (native.js) with the same name.
const LFROM_KEY = "ppe.localFroms";
const localFroms = new Set((() => { try { const a = JSON.parse(localStorage.getItem(LFROM_KEY)); return Array.isArray(a) ? a.filter((x) => typeof x === "string") : []; } catch { return []; } })());
function markFrom(pl = S.pl) {
  // (isMine, 5 Dec: a song lent by the phone isn't this device's own, and its queue's name came from the phone)
  pl.lfrom = !!pl.lfrom || (pl.queue || []).some(isMine) || (Array.isArray(pl.base) && pl.base.some(isMine));
  if (pl.lfrom && pl.from && !localFroms.has(pl.from)) {
    localFroms.add(pl.from);
    while (localFroms.size > 50) localFroms.delete(localFroms.values().next().value);
    try { localStorage.setItem(LFROM_KEY, JSON.stringify([...localFroms])); } catch {}
  }
}
const fromLocal = (pl = S.pl) => !!pl && (!!pl.lfrom || (pl.queue || []).some(isMine) || !!pl.from && localFroms.has(pl.from));
// where the playing track comes from, on the player bar and Now Playing
const srcTag = (t) => isBook(t) ? `<span class="src-tag book" title="An audiobook, from Audiobookshelf">Book</span>`
  : isLent(t) ? `<span class="src-tag local" title="Playing a song lent by your phone">From Your Phone</span>`
  : isLocal(t) ? `<span class="src-tag local" title="${lmWords("Playing from this phone")}">${window.StormAmpPC ? "PC" : "Phone"}</span>`
  : isTidal(t) ? `<span class="src-tag tidal" title="Playing from Tidal, through Tidarr">Tidal</span>`
  : `<span class="src-tag plex" title="Playing from your Plex library">Plex</span>`;
const streamSrc = (rk, offset = 0) => {
  if (String(rk).startsWith("tidal-")) return `/api/tidarr/play/${String(rk).slice(6)}`;   // (seeks by Range)
  // (a song on this PC, in the Windows app: the app plays it from its file; nothing goes to the server)
  if (window.StormAmpPC && /^lcl_\d+$/.test(rk)) return `/__pc/l/${String(rk).slice(4)}`;
  const q = [smallStream() ? mp3Query(PS.stream) : origQuery(), offset && `t=${offset}`].filter(Boolean).join("&");
  return `/api/stream/${rk}` + (q ? "?" + q : "");
};
// Plex's gain targets a quiet reference level, so most tracks are turned down a few dB.
// Tracks Plex hasn't analysed get about the library's typical gain instead of full volume.
const FALLBACK_DB = -7;

// ---------------------------------------------------------------- queue state
// From a playlist the rest of the list follows, from an album the rest of the album.
// The queue is a snapshot, so editing the playlist doesn't disturb it.
S.pl = { queue: [], i: -1, from: "" };
const curTrack = () => S.pl.queue[S.pl.i];
// Shuffle reorders the queue around the current track (first) and keeps the original
// order in S.pl.orig, so turning it off carries on from the same track in list order.
// Repeat: "off" | "all" (wrap at the ends) | "one". Both are remembered per browser.
S.mode = { shuffle: false, repeat: "off" };
try { Object.assign(S.mode, JSON.parse(localStorage.getItem("ppe.mode")) || {}); } catch {}
const shuffled = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function shuffleAround(tracks, i) { return [tracks[i], ...shuffled(tracks.filter((_, k) => k !== i))]; }
function nextIndex() {
  const n = S.pl.queue.length;
  if (S.pl.i + 1 < n) return S.pl.i + 1;
  return S.mode.repeat === "all" && n ? 0 : null;
}

// ---------------------------------------------------------------- decks
const mkDeck = () => { const el = new Audio(); el.preload = "auto"; return { el, t: null, i: -1, off: 0, level: 1, fade: 1, info: null, counted: false, failed: false, blob: null, token: null, wantAt: 0, wantFor: null }; };
const decks = [mkDeck(), mkDeck()];
let D = decks[0];                                 // the deck with the current track

// ---- Settings › Logging › Playback Logging (here: iPhones and other touchscreen browsers, and the Windows app; the
// Android app's own log is PlayLog.kt, with its switch in the same place): what the player does, into the server's log (POST /api/diag; sent every
// 15 s and on hiding/showing). Off unless turned on, on each device (2026-11-24). A song stored on the device is
// never named, and no line carries an address or file path: nothing personal of the device's reaches the server.
const diagOn = (isTouch() && !window.StormAmpApp) || !!window.StormAmpPC;     // (can this device log at all)
let diagWanted = false;
try { diagWanted = localStorage.getItem("ppe.playLogging") === "1"; } catch {}
function setDiagWanted(on) {
  diagWanted = !!on;
  if (!diagWanted) diagLines.length = 0;     // (what was waiting is dropped, never sent later)
  try { if (diagWanted) localStorage.setItem("ppe.playLogging", "1"); else localStorage.removeItem("ppe.playLogging"); } catch {}
}
// Settings' New Releases section (2026-12-18, the user: "I do want to avoid double ups. But I have a preference for
// tidal as it's higher quality"): which services tell this person of followed artists' new releases, and which comes
// first (follows.py's rule: once per service at most; a release told from the other first is told again, once, as
// "Now on Tidal"; one told from the first isn't told from the other). Theirs, on the server: Fol.d.services
// (tidal.js), Tidal first and both on till they change it. Only the services they may use show.
const REL_SVC = [["tidal", "Tidal", () => !!S.can?.tidal], ["ytm", "YouTube Music", () => !!S.can?.ytmSearch]];
const relSvcNow = () => (typeof Fol !== "undefined" && Fol.d?.services) || { order: REL_SVC.map(([k]) => k), on: { tidal: true, ytm: true } };
function relSettings(net, sw) {
  const mine = REL_SVC.filter(([, , can]) => can());
  if (!mine.length) return "";
  const sv = relSvcNow(), first = sv.order.find((k) => mine.some(([m]) => m === k)) || mine[0][0];
  const name = (k) => REL_SVC.find(([m]) => m === k)?.[1] || k;
  return `<h4 class="set-h">New Releases</h4>
    <div class="set-card">
      ${mine.map(([k, n]) => net(`From ${n}`, `Hear about new releases on ${n} from the artists you follow.${k === first && mine.length > 1 ? " Comes first." : ""}`,
        sw(`dRel_${k}`, sv.on?.[k] !== false), "label", `following follow artists new releases notify notifications ${n.toLowerCase()} toast`)).join("")}
      ${mine.length > 1 ? net("Tell Me First From", `A release on both is told once, from this one. If the other has it first, you're told again when this one has it ("Now on ${esc(name(first))}"); if this one has it first, the other's copy isn't told. Yours: on every device you sign in on.`,
        `<select id="dRelFirst">${mine.map(([k, n]) => `<option value="${k}"${k === first ? " selected" : ""}>${n}</option>`).join("")}</select>`,
        "div", "following new releases precedence order prefer preferred quality double ups duplicates tidal youtube music first") : ""}
    </div>`;
}
// (Settings opened before the page asked the server: theirs fetched now and the rows set to it, so Save never sends
// the defaults over what they chose)
function relRefresh(b) {
  if (!b.querySelector("[id^=dRel_]") || (typeof Fol !== "undefined" && Fol.d?.services) || typeof Fol === "undefined") return;
  api("/api/follow").then((d) => {
    Fol.d = d;
    const sv = d.services; if (!sv) return;
    for (const [k] of REL_SVC) { const x = b.querySelector(`#dRel_${k}`); if (x) x.checked = sv.on?.[k] !== false; }
    const sel = b.querySelector("#dRelFirst");
    if (sel) sel.value = sv.order.find((k) => sel.querySelector(`option[value="${k}"]`)) || sel.value;
  }).catch(() => {});
}
// (Settings' Save: sent only if it changed)
function relSave(body) {
  const sw = REL_SVC.filter(([k]) => body.querySelector(`#dRel_${k}`)), sel = body.querySelector("#dRelFirst");
  if (!sw.length) return;
  const sv = relSvcNow(), on = {};
  for (const [k] of sw) on[k] = body.querySelector(`#dRel_${k}`).checked;
  const order = sel ? [sel.value, ...sv.order.filter((k) => k !== sel.value)] : sv.order;
  if (sw.every(([k]) => on[k] === (sv.on?.[k] !== false)) && order.join() === sv.order.join()) return;
  api("/api/follow/services", { order, on }).then((d) => { if (typeof Fol !== "undefined") Fol.d = d; })
    .catch((e) => toast(`Couldn't save New Releases: ${e.message}`, 7000));
}
// Settings' Logging section: the one place for the switch, whichever device this is (none where there's no log)
function diagSettings(row, sw) {
  const A = window.StormAmpApp?.playLogging ? window.StormAmpApp : null;
  if (!A && !diagOn) return "";
  return `<h4 class="set-h">Logging</h4>
    <div class="set-card">${row("Playback Logging", `For tracking down playback problems on this device. Sends what the player does to StormAmp's server log.${A ? " In Android Auto, it adds the car's Wi-Fi readings and a Mark Glitch button." : ""} Library songs are named. Songs stored on this device never are.`,
      A ? sw("dPlayLog", A.playLogging()) : sw("dPlayLogWeb", diagWanted), "label", "log logs logging diagnostics debug glitch android auto car drive")}</div>`;
}
// Settings' Android Auto section, in the Android phone app only (2026-11-30: the car stopped listing StormAmp, and
// the way back is a setting inside Android Auto that nobody would find): one row, and a window of plain steps with
// a button that opens Android Auto's own settings.
// Check Each Drive (AutoCheck.kt, 2026-11-30): a quiet notification when a car connects and Android Auto doesn't pick
// StormAmp up. Needs Android's Nearby devices to hear the car's Bluetooth while StormAmp isn't running.
function carSettings(row, sw) {
  const A = window.StormAmpApp;
  if (!A?.androidAuto?.()) return "";
  const check = A.carCheck ? row("Check Each Drive", "When the phone connects to Android Auto and StormAmp isn't picked up, a quiet notification says so. "
      + (A.carCheckAllowed() ? "It can't see Android Auto's settings, only whether StormAmp turned up, so the cause may be something else."
        : "<b>Needs Nearby Devices</b>, so StormAmp hears the car connect."),
      sw("dCarCheck", A.carCheck()) + (A.carCheckAllowed() ? "" : ` <button type="button" id="dCarAllow">Allow Nearby Devices</button>`),
      "div", "android auto car check notify notification unknown sources missing bluetooth nearby devices") : "";
  return `<h4 class="set-h">Android Auto</h4>
    <div class="set-card">${row("StormAmp in the Car", "Not in your car's list of apps? A few taps on this phone put it back.",
      `<button type="button" id="dCar">Show Me How…</button>`, "div", "android auto car missing gone not showing launcher unknown sources developer drive")}${check}</div>`;
}
// Settings › Local Music › Play Phone Songs On Other Devices (5 Dec 2026, the Android phone app only: shown when the
// app has lendMode). Off unless chosen, on each phone. What each choice sends where is said plainly, for and against:
// in every one but Off the song's title, artist, album and length pass through the server. Kept by the app itself.
const LEND_MODES = [
  ["off", "Off", "Songs on this phone only ever play on this phone. Nothing about them leaves it."],
  ["direct", "Only Directly", "For: the song's sound goes straight from this phone to the other device; the server never holds it. "
    + "Against: only works at home, with both on the same Wi-Fi, and only to the StormAmp app on another Android phone or tablet (not browsers, iPhones, TVs or the Windows app). "
    + "The song's title, artist and album still pass through the server so the other device can show them."],
  ["both", "Directly When Possible, Otherwise Through The Server", "For: works on every device, anywhere. "
    + "Against: when it can't go directly, the song is uploaded to the StormAmp server (a short wait before it starts, and mobile data when you're out); "
    + "the server deletes its copy afterwards, within 6 hours at most. Title, artist and album pass through the server."],
];
const lendModeNow = () => {
  const A = window.StormAmpApp;
  if (typeof A?.lendMode !== "function") return null;
  let m = "off"; try { m = String(A.lendMode() || "off"); } catch {}
  return LEND_MODES.some(([v]) => v === m) ? m : "off";
};
function lendSettings(row) {
  const now = lendModeNow();
  if (now == null) return "";
  return row("Play Phone Songs On Other Devices", "While this phone is playing on another of your players (Play On…), the songs stored on this phone can play there too. "
      + "With any choice but Off, each song's title, artist, album and length pass through the StormAmp server on the way (it keeps them in memory only).",
    `<fieldset class="tdr-choice set-lend"><legend>Songs on this phone</legend>${LEND_MODES.map(([v, label, words]) =>
      `<label><input type="radio" name="dLend" value="${v}"${v === now ? " checked" : ""}><span><b>${label}</b><small>${words}</small></span></label>`).join("")}</fieldset>`,
    "div", "lend lent share phone songs local music play on other devices tv browser cast remote direct wifi wi-fi upload server privacy on this phone");
}
window.ppeCarHelp = () => carDialog();       // (the Android Auto check's Open Instructions)
function carDialog() {
  return dialog("StormAmp in the Car", `<div class="car-help">
    <p>StormAmp isn't from the Play Store, so Android Auto only shows it once you allow it. Do this while parked. It takes a minute, and you only do it once.</p>
    <p><button type="button" id="dCarOpen" class="primary">Open Android Auto Settings</button></p>
    <ol>
      <li>Tap the button above.</li>
      <li>Scroll to the very bottom and tap <b>Version</b> about 10 times, until it asks about developer settings. Tap <b>OK</b>.</li>
      <li>Tap the <b>⋮</b> at the top right, then <b>Developer settings</b>.</li>
      <li>Tick <b>Unknown sources</b>.</li>
      <li>Go back, tap <b>Customise launcher</b>, and tick <b>StormAmp</b>.</li>
      <li>Connect to the car again.</li>
    </ol>
    <p class="car-again"><b>If StormAmp ever disappears from the car,</b> come back here and go through these steps again. Android Auto sometimes forgets.</p>
    <p class="car-why"><b>Why all this?</b> The runaround is Google's doing, not StormAmp's. Android Auto hides every app that doesn't come from Google's Play Store, and tucks the switch that allows them out of sight. Nothing is wrong with StormAmp or your phone.</p>
    <p class="muted small"><b>Already ticked, and StormAmp is still missing?</b> Untick <b>Unknown sources</b>, tick it again, then look in <b>Customise launcher</b> once more.</p></div>`, {
    ok: "", cancel: "Close",
    onOpen: (b) => { b.querySelector("#dCarOpen").onclick = () => window.StormAmpApp?.openAndroidAuto?.(); },
  });
}
const diagName = (t) => (t?.local ? "a song on this device" : t?.title || "-");   // (nothing of the device's own music)
const diagLines = [];
// (the backstop for error messages: an address, or a path up to the next "|", as a name can have spaces)
const diagClean = (s) => String(s)
  .replace(/(?:blob:)?(?:https?|file|content):\/\/[^\s|]*/gi, "(an address)")
  .replace(/\/api\/[^\s|]*/g, "(an address)")
  .replace(/(?:\b[a-z]:\\|\\\\|\/storage\/|\/Users\/|\/home\/|\/var\/mobile\/)[^|]*/gi, "(a path) ");
function dlog(msg) {
  if (!diagOn || !diagWanted) return;
  diagLines.push(`${new Date().toTimeString().slice(0, 8)} ${diagClean(msg)}`);
  if (diagLines.length > 150) diagLines.shift();
}
function diagDeck(dk) {
  const el = dk.el, b = el.buffered, src = el.getAttribute("src") || "";
  return `${dk === D ? "cur" : "other"} "${diagName(dk.t).slice(0, 30)}" t=${el.currentTime.toFixed(1)} buf=${b.length ? b.end(b.length - 1).toFixed(0) : "-"}` +
    ` rs=${el.readyState} ns=${el.networkState} paused=${el.paused} ${src.startsWith("blob:") ? "copy" : src ? "stream" : "no-src"}` +
    `${el.error ? ` err=${el.error.code}` : ""}`;
}
const sessionNow = () => (navigator.audioSession ? `${navigator.audioSession.type}/${navigator.audioSession.state || "?"}` : "none");
function diagSend() {
  if (!diagOn || !diagWanted || !diagLines.length) return;
  const lines = diagLines.splice(0);
  fetch("/api/diag", { method: "POST", keepalive: true, headers: postHeaders(),   // (who this page is: app.js)
    body: JSON.stringify({ lines }) }).catch(() => { if (diagWanted) diagLines.unshift(...lines.slice(-100)); });
}
// What the page is holding (2026-11-19). Safari kills this web app after about sixty songs played in
// one page: the two kills in the log so far came at 63 songs (18 Nov, 4h02m) and 64 (19 Nov, 3h56m),
// and the most any page has survived is 54. Each time the page simply vanished - no "pagehide" - and
// came back needing a tap, carrying on from the remembered place. It is not how long the page has been
// up (one lived 18 hours), not how much was read (one read 6 GB in 15 minutes and lived: the same song
// over and over), not the visualiser (the 18 Nov kill never ran it) and not the IndexedDB fault
// (neither kill had it, and both pages that did survived). Nothing in the page is known to hold a song
// once it's done - every copy's URL is let go when the next one takes its place, every per-song
// listener is once-only, the visualiser keeps one song's levels and Web Audio one source per player -
// which leaves Safari's own memory for sixty-odd 20-30 MB copies read in and played. These counts say
// what the page holds as it goes, so the next kill can be read rather than guessed at. Every two
// minutes, phones only.
let blobsMade = 0, blobsGone = 0, mbMade = 0, songsPlayed = 0, songLast = null;
const pageUp = Date.now();
function pageHeld() {
  const q = S.pl.queue.length, el = document.querySelectorAll("*").length;
  return `page holds: ${songsPlayed} songs played, ${mbMade.toFixed(0)} MB made into copies, ${blobsMade - blobsGone} copy URLs open`
    + ` (${blobsMade} made, ${blobsGone} let go), queue ${q}, ${el} elements, up ${Math.round((Date.now() - pageUp) / 60000)} min`;
}
if (diagOn) {
  // (counted here rather than at each place a copy is made: one place, and it catches every one)
  const mk = URL.createObjectURL.bind(URL), rv = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (o) => { blobsMade++; mbMade += (o && o.size ? o.size : 0) / 1048576; return mk(o); };
  URL.revokeObjectURL = (u) => { blobsGone++; return rv(u); };
  for (const dk of decks) for (const ev of ["play", "playing", "pause", "waiting", "stalled", "ended", "error", "emptied", "abort", "seeking", "seeked"])
    dk.el.addEventListener(ev, () => {
      if (ev === "playing" && dk === D && dk.t && dk.t !== songLast) { songLast = dk.t; songsPlayed++; }
      dlog(`${ev}: ${diagDeck(dk)}`);
    });
  document.addEventListener("visibilitychange", () => {
    dlog(`page ${document.hidden ? "hidden" : "shown"} (session ${navigator.audioSession?.type || "none"}): ${diagDeck(D)}`);
    diagSend();
  });
  addEventListener("pagehide", () => { dlog("pagehide"); diagSend(); });
  let ticks = 0;
  setInterval(() => {
    if (!diagWanted || (D.el.paused && !diagLines.length)) return;
    if (++ticks % 8 === 1) dlog(pageHeld());        // (every 2 minutes, where the tick is logged at all)
    dlog(`tick: ${diagDeck(D)} session=${sessionNow()}`);
    diagSend();
  }, 15000);
  try { navigator.audioSession?.addEventListener("statechange", () => dlog(`audio session now ${sessionNow()}: ${diagDeck(D)}`)); } catch {}
}
const idle = () => (D === decks[0] ? decks[1] : decks[0]);
// Brave with Autoplay blocked for the site only lets audio start at the instant of a tap:
// not after loading, and never for the next track. No page can work around that, so say
// how to allow it (once per session; tapping ▶ always works meanwhile).
let blockedTold = false;
function playbackBlocked() {
  const fix = navigator.brave
    ? "In Brave: menu ⋮ › Settings › Site settings › Autoplay › allow it (also for this site under All sites)."
    : "Allow autoplay (sound) for this site in the browser's site settings.";
  toast(blockedTold ? "Playback blocked by the browser: tap ▶" : `The browser blocked playback, so tracks can't start by themselves. ${fix} Meanwhile, tap ▶.`,
    blockedTold ? 4000 : 20000);
  blockedTold = true;
}
let volume = 1, transTimer = null, fadeTimer = null, preloadTimer = null;
let resume = null;                                // {t, at}: a remembered track, not loaded yet (see restoreQueue)
// (an iPhone or iPad ignores an element's volume, so there it's a gain in Web Audio instead (eq.js
// AudioGraph, a gain per deck), made the first time the volume is turned down: 2026-11-16. That needs
// the playback audio session, which keeps Web Audio going with the screen locked, as the EQ does.)
const volByGraph = APPLE && !!window.AudioContext && !!navigator.audioSession;
const applyVol = (dk) => {
  const v = Math.max(0, Math.min(1, volume * dk.level * dk.fade));
  if (volByGraph && !dk.gain && volume < 1 && typeof AudioGraph === "object") AudioGraph.get();   // (makes dk.gain)
  if (!dk.gain) { dk.el.volume = v; return; }
  dk.el.volume = 1;
  dk.gain.gain.setTargetAtTime(v, dk.gain.context.currentTime, 0.015);
};

// Converted tracks (ALAC etc.) stream with no length: the position is the offset the
// stream was started from plus how far it has played, and seeking restarts it there.
const converted = (dk = D) => dk.el.duration === Infinity;  // NaN just means "not loaded yet"
// Now Playing's music video playing the song instead (mv.js): {pos(), playing()}
let mvOwn = null;
// Where the deck's clock really is (a converted stream counts from the offset it was started at)
const clockPos = (dk) => (dk.off || 0) + dk.el.currentTime;
// A place the deck is on its way to and hasn't reached (wantAt: set wherever a seek is left for the
// deck to be ready, seekWhenReady). A deck just given its src says 0:00 until that seek lands, so
// without this the bar dropped to the start and came back when the app was reopened at a remembered
// place - half a second of looking half baked (2026-11-19).
const pendingAt = (dk) => (dk.wantAt > 0 && dk.wantFor === dk.t && clockPos(dk) < dk.wantAt - 1 ? dk.wantAt : 0);
const position = (dk = D) => (dk === D && mvOwn ? mvOwn.pos() : dk === D && resume?.t === dk.t && !dk.el.getAttribute("src") ? resume.at
  : pendingAt(dk) || clockPos(dk));
const length = (dk = D) => (isFinite(dk.el.duration) ? dk.el.duration : (dk.t?.duration || 0) / 1000);
// What the seek bar, its times and the lock screen show (2026-11-23): while a music video plays the song (mv.js),
// the video's own time and length (a video is seldom the song exactly: an intro, a scene, an outro), else the
// song's. position() and length() stay the song's, for everything else (Plex, the place kept, the lyrics).
const shownPos = () => (mvOwn?.vpos ? mvOwn.vpos() : position());
const shownLen = () => (mvOwn?.vlen ? mvOwn.vlen() : length());
const seekShown = (sec) => (mvOwn?.vseek ? mvOwn.vseek(sec) : seekTo(sec));
const shownToSong = (sec) => (mvOwn?.toSong ? mvOwn.toSong(sec) : sec);
const audio = { get paused() { return mvOwn ? !mvOwn.playing() : D.el.paused; } };  // for the rest of the app

// Track info (loudness, rating, plays, lyrics) from Plex, or from the download.
const infoCache = new Map();
const infoAt = new Map();      // when each track's info last came live from Plex
const liveInfo = (rk) => api(`/api/track/${rk}`).then((i) => (infoAt.set(rk, Date.now()), i));
function infoFor(t) {
  const rk = t.ratingKey;
  if (isTidal(t) || isLocal(t)) return Promise.resolve(null);
  if (!infoCache.has(rk)) {
    const p = Offline.info(rk).then((i) => i || (S.offline ? null : liveInfo(rk)));
    infoCache.set(rk, p.catch(() => { infoCache.delete(rk); return null; }));
  }
  // never hold up playback for long on a slow connection
  return Promise.race([infoCache.get(rk), new Promise((r) => setTimeout(() => r(null), 2500))]);
}
// The rating and play count as Plex has them now, for Now Playing: a download's copy is as
// it was when it was saved, and they may have changed elsewhere (Plexamp, another device).
// Asked at most once a minute a track; null when nothing new came.
async function freshInfo(t) {
  const rk = t.ratingKey;
  if (isTidal(t) || isBook(t) || isLocal(t) || S.offline || Date.now() - (infoAt.get(rk) || 0) < 60000) return null;
  infoAt.set(rk, Date.now());
  const old = await infoFor(t);
  const i = await liveInfo(rk).catch(() => null);
  if (!i) { infoAt.delete(rk); return null; }
  const upd = { ...(old || {}), ...i };
  infoCache.set(rk, Promise.resolve(upd));
  if (D.t === t) D.info = upd;
  t.rating = upd.rating;
  Offline.noteInfo(rk, { rating: upd.rating, plays: upd.plays, lastPlayed: upd.lastPlayed });
  return old?.rating === upd.rating && old?.plays === upd.plays ? null : upd;
}
// Album gain keeps an album's own dynamics (quiet intros stay quiet); track gain evens
// out a mix. "auto" uses album gain when the neighbours in the queue are from the same album.
function levelFor(t, info, i) {
  if (PS.level === "off" || isBook(t)) return 1;
  const q = S.pl.queue;
  const sameAlbum = (k) => q[k] && t.albumKey && q[k].albumKey === t.albumKey;
  const album = PS.level === "album" || (PS.level === "auto" && !S.mode.shuffle && (sameAlbum(i - 1) || sameAlbum(i + 1)));
  let db = info ? (album ? info.albumGain ?? info.gain : info.gain ?? info.albumGain) : null;
  if (db == null) db = FALLBACK_DB;
  return Math.pow(10, Math.min(db, 0) / 20);  // only ever turned down: an element can't go above full volume
}

// An iPhone or iPad with the page hidden: the next song readied on the idle deck isn't put in its <audio> yet, only
// kept (dk.held) - iOS gave the lock screen to that silent player as soon as it had a song, 2026-11-17: the
// lock screen jumped and showed > about 3 s into each song, when the next was readied. It goes in when it's
// needed (sameDeck, unheld) or when the page shows again.
const srcOf = (dk) => dk.held || dk.el.getAttribute("src");
function unheld(dk) { if (dk.held) { const s = dk.held; dk.held = null; dk.el.src = s; } }
async function prepare(dk, t, i, offset = 0) {
  const token = (dk.token = {});
  dk.held = null;
  // (not even paused there: 2026-11-17 that alone, ~4 s into a song, brought the idle <audio> up on the lock screen -
  // its old place and > - for a moment. Nor the playing one, which the new song's address stops anyway: paused
  // with the page hidden, iOS can let the sound go - two quick lock-screen backs left it silent, the page asleep)
  const hold = APPLE && document.hidden && dk !== D;
  if (!(APPLE && document.hidden)) dk.el.pause();
  // (notYet: the <audio> still has the last song in it, its clock and length, until the new one's src goes in below -
  // the pause above fires a timeupdate meanwhile, and countPlay took the old song's place past halfway as a play of
  // this one: audit 2026-11-27)
  Object.assign(dk, { t, i, off: offset, fade: 1, counted: false, counting: false, failed: false, info: null, notYet: true, rereads: 0, rereading: false, fellBack: false, restreams: 0, waitSince: 0, clockAt: -1, clockSince: 0, clockKicks: 0, hand: null, handFor: null, lentK: 0 });
  // (a song lent by the phone: its own addresses, never a copy on this device or /api/stream - lentSrcs)
  const lent = isLent(t) ? lentSrcs(t) : null;
  const [info, src] = await Promise.all([infoFor(t), lent ? null : Offline.url(t.ratingKey)]);
  if (dk.token !== token) { if (src) URL.revokeObjectURL(src); return false; }  // replaced meanwhile
  if (dk.blob) URL.revokeObjectURL(dk.blob);
  dk.blob = src;
  dk.info = info;
  dk.level = levelFor(t, info, i);
  applyVol(dk);
  if (lent && !lent.length) {                      // (no way to it from here: a song that couldn't play - loadCurrent says so)
    dk.el.removeAttribute("src"); try { dk.el.load(); } catch {}
    dk.failed = true; dk.notYet = false;
    return true;
  }
  const addr = lent ? lent[0] : src || streamSrc(t.ratingKey, offset);
  if (hold && document.hidden && dk !== D) dk.held = addr;
  else { if (hold) dk.el.pause(); dk.el.src = addr; }   // (hold: shown meanwhile)
  dk.notYet = false;                               // (held: not in the <audio> yet either - countPlay checks that too)
  if (lent) lentWatch(dk, addr);
  return true;
}
// A lent song's next address (true: it's being tried), from where the last had got to: the server's copy after the
// phone's own didn't answer. And the 8 s it's given to answer, straight from the phone.
function lentNext(dk) {
  const t = dk.t; if (!isLent(t)) return false;
  const srcs = lentSrcs(t), k = (dk.lentK || 0) + 1;
  if (k >= srcs.length) return false;
  const at = dk.wantAt && dk.wantFor === t ? dk.wantAt : clockPos(dk) || 0;
  dk.lentK = k;
  dlog(`a lent song: its other address | ${diagDeck(dk)}`);
  if (dk.held) { dk.held = srcs[k]; return true; }
  dk.el.src = srcs[k];
  if (dk === D) { if (at > 0) seekWhenReady(dk, at); startDeck(dk); }
  return true;
}
function lentWatch(dk, src) {
  if (src.startsWith("/")) return;                 // (the server's copy: it waits for the phone to send it itself)
  const token = dk.token;
  setTimeout(() => {
    if (dk.token !== token || dk.held || dk.el.getAttribute("src") !== src || dk.el.readyState >= 1) return;
    if (lentNext(dk)) return;
    if (dk !== D) { dk.failed = true; return; }
    if (curTrack() === dk.t) songFailed(dk.t);
  }, 8000);
}
// The screen kept on while there's something to watch: a music video playing, or the visualiser
// showing with the music playing. Otherwise it sleeps as usual (the music plays on). In a browser
// the Screen Wake Lock (let go by the browser whenever the page is hidden: asked again when it's
// back); in the Android app its own (tvAwake: the window's keep-screen-on), and the Windows app's (screenAwake, 20 Dec
// 2026), which lets the screen sleep while it's minimised or in the tray: the page there still counts as showing.
let wakeLock = null, wakeAsking = false, wakeOn = false;
async function screenAwake() {
  const A = window.StormAmpApp, PC = window.StormAmpPC;
  const video = typeof MV !== "undefined" && !!MV.videoPlaying?.();
  const viz = typeof Viz !== "undefined" && !!Viz.running?.() && !D.el.paused;
  const want = !document.hidden && (video || viz);
  if (typeof A?.tvAwake === "function") {
    if (want !== wakeOn) { wakeOn = want; try { A.tvAwake(want); } catch {} }
    return;
  }
  if (PC?.screenAwake) {
    if (want !== wakeOn) { wakeOn = want; try { PC.screenAwake(want); } catch {} }
    return;
  }
  if (want && !wakeLock && !wakeAsking && navigator.wakeLock) {
    wakeAsking = true;
    try {
      const l = await navigator.wakeLock.request("screen");
      l.addEventListener("release", () => { if (wakeLock === l) wakeLock = null; });
      wakeLock = l;
    } catch {}                                     // (refused: low battery, say; asked again in a moment)
    wakeAsking = false;
  } else if (!want && wakeLock) {
    const l = wakeLock; wakeLock = null;
    l.release().catch(() => {});
  }
}
setInterval(screenAwake, 2000);
document.addEventListener("visibilitychange", screenAwake);

// Safari (iPhone): tell it this page plays music, so the music goes on with the phone locked. Left
// to itself ("auto"), a page that also uses Web Audio (the visualiser decoding a song) can be
// taken for game or interface sound, which iOS stops on the lock screen.
function playbackSession() {
  try { if (navigator.audioSession && navigator.audioSession.type !== "playback") navigator.audioSession.type = "playback"; } catch {}
}
// An iPhone or iPad lets a player start by itself (the next song, a handover) only once it's been started at a
// tap. 2026-11-12: the songs played on one player while the phone was locked (sameDeck), so the other had never
// been, and with the page shown again the next song on it was refused ("NotAllowedError", silence). So at each
// tap, a player not started yet is started and stopped there and then (its "play" not taken as a stray: blessing).
if (APPLE) {
  const bless = () => {
    for (const dk of decks) {
      if (dk.granted || !dk.el.paused) continue;
      dk.granted = true; dk.blessing = true;
      // (muted meanwhile: iOS gives the lock screen to the last player that started with sound, so an unmuted
      // start-and-stop here took it from the one playing - the lock screen then showing nothing, or that silent
      // player's own +-10 s buttons. A muted start still counts as started at a tap.)
      const was = dk.el.muted; dk.el.muted = true;
      const p = dk.el.play(); dk.el.pause();
      if (p && p.catch) p.catch(() => {});
      setTimeout(() => { dk.blessing = false; dk.el.muted = was; }, 1000);
      dlog(`player ${decks.indexOf(dk) + 1} allowed to start (a tap)`);
    }
  };
  for (const ev of ["touchend", "pointerup", "click", "keydown"]) document.addEventListener(ev, bless, { capture: true, passive: true });
  for (const dk of decks) dk.el.addEventListener("playing", () => { dk.granted = true; });
}
// refused: what to do instead when the browser won't start this deck (true: done)
function startDeck(dk, refused) {
  playbackSession();
  // AbortError: skipped before it started; NotSupportedError: the "error" event reports it
  dk.el.play().catch((e) => {
    dlog(`play() refused: ${e.name}: ${e.message} | ${diagDeck(dk)}`);
    if (e.name === "NotAllowedError" && APPLE) dk.granted = false;
    if (e.name === "NotAllowedError" && refused && refused()) return;
    if (e.name === "NotAllowedError") playbackBlocked();
    else if (!["AbortError", "NotSupportedError"].includes(e.name)) toast("Couldn't start playback: " + e.message);
  });
}

// A book (books.js): its files from file i, `at` seconds into it, in order and played through
function playBook(tracks, i, at, from) {
  setShuffle(false); setRepeat("off");
  S.pl = { queue: tracks.slice(), i: Math.max(0, i), from };
  resume = at > 0 ? { t: S.pl.queue[S.pl.i], at } : null;
  tidalFails = 0;
  loadCurrent();
}
// opts.shuf: the playlist whose Shuffle Settings each time round goes by (Repeat all with Shuffle on)
function playQueue(tracks, i, from, opts) {
  if (S.pl.queue.length && tracks !== S.pl.queue) keepQueue("replaced");   // (gettable back: recentQueues)
  i = Math.max(0, Math.min(i, tracks.length - 1));
  // (the same random numbers, used the same way, as shuffleAround: [tracks[i], ...shuffled(the rest)])
  const order = S.mode.shuffle ? [i, ...shuffled(tracks.map((_, k) => k).filter((k) => k !== i))] : null;
  startQueue(tracks, order, S.mode.shuffle ? 0 : i, from, opts?.shuf);
  tidalFails = 0;
  loadCurrent();
}
// A playlist started shuffled, in an order already made (app.js shufOrder: its Shuffle Settings, shuffle.js):
// indexes into tracks, a song played More Often more than once (the same track each time, so turning
// shuffle off finds it in the order before: S.pl.orig). Controlling another player, remote.js sends it there instead
// (13 Dec 2026: playlist Shuffle played here, the one place that didn't go through playQueue); opts.repeat: the
// repeat that player is to have too (★ Favourite: Repeat all), as here it's already set
function playShuffled(tracks, order, from, shuf, opts) {
  if (!order.length) return;
  if (S.pl.queue.length) keepQueue("replaced");
  setShuffle(true);
  startQueue(tracks, order, 0, from, shuf);
  tidalFails = 0;
  loadCurrent();
}
// ---- the queue keeps itself filled (queuefill.js, 2026-11-25): S.pl.base is the list it was started
// from, and Up Next is filled from it as it plays, to Queue Size (Repeat all: round and round, but never more
// than the list once round - 14 Dec; off: to
// its end, then Keep Playing). Only the list: nothing is downloaded for it (that's Tracks Ahead).
// The Android app's own player does the same itself (QueueFill.kt), so not here then.
const fillsHere = () => !window.StormAmpApp;
function startQueue(tracks, order, at, from, shuf) {
  const orig = S.mode.shuffle ? tracks.slice() : null;
  // (the Android app: the whole list goes to its player, which fills from it itself)
  // (markFrom: the whole list, before any of it's cut or filled from - `from` may name this device's own songs)
  if (!fillsHere()) { S.pl = { queue: order ? order.map((k) => tracks[k]) : tracks.slice(), i: at, from, orig, shuf: shuf || null, passAt: [], radioAt: null, fromList: true }; numberAs(S.pl.queue); markFrom(); return; }
  S.pl = Object.assign(QueueFill.start(tracks, order, at, PS.queueMax, PS.queuePrev), { from, orig, shuf: shuf || null, lfrom: tracks.some(isMine) });
  markFrom();
  refill();
}
// Each song's number in Up Next (QueueFill.nums: its place in the list; 0 none, null no list to go by). In the Android app
// the player has the list, and says them (native.js): kept by song, so an edit here moves them with it until it says again.
const qNums = () => (fillsHere() ? QueueFill.nums(S.pl) : S.pl.numOf ? S.pl.queue.map((t) => S.pl.numOf.get(t) || 0) : null);
function numberAs(list) {
  S.pl.numOf = new WeakMap();
  let n = 0;
  for (const t of list) if (t && !t.byHand && !S.pl.numOf.has(t)) S.pl.numOf.set(t, ++n);
}
// the order each new time round goes in: as the list is, or (Shuffle on) a new shuffle, by the
// playlist's Shuffle Settings when it has them (app.js puts window.ppeShufPass in place)
function passOrder(base, at) {
  if (!S.mode.shuffle) return null;
  if (S.pl.shuf && window.ppeShufPass) { try { const o = window.ppeShufPass(S.pl.shuf, base, at); if (o?.length) return o; } catch {} }
  const rest = shuffled(base.map((_, k) => k).filter((k) => k !== at));
  return at != null && at >= 0 ? [at, ...rest] : rest;
}
// A queue from somewhere else (kept on this device, another device's, a Recent Queue): the list it
// goes round is the songs in it, once each, in the order they're in.
function adoptQueue() {
  const seen = new Set(), base = [];
  for (const t of S.pl.queue) { const k = String(t?.ratingKey ?? ""); if (k && !seen.has(k)) { seen.add(k); base.push(QueueFill.plain(t)); } }   // (plain: one added by hand is in the list unmarked)
  S.pl.base = base; S.pl.fill = { order: base.map((_, k) => k), k: base.length }; S.pl.passAt = []; S.pl.radioAt = null; S.pl.ords = [null];
}
// Fill Up Next (true: the queue changed). Where songs went from the front, the decks' places move back.
let refilling = false;
let qCuts = 0;                                     // (songs cut off the front by refills, all told: qFind)
function refill() {
  if (!fillsHere() || refilling || !curTrack() || isBook(curTrack())) return false;
  refilling = true;
  try {
    if (!Array.isArray(S.pl.base)) adoptQueue();
    const r = QueueFill.fill(S.pl, { repeat: S.mode.repeat, max: PS.queueMax, prev: PS.queuePrev, order: (b) => passOrder(b, -1) });
    if (r.cut) { qCuts += r.cut; for (const dk of decks) if (dk.i >= 0) dk.i = dk.i >= r.cut ? dk.i - r.cut : -1; }
    if (r.done && r.room > 0) radioTopUp(r.room);
    return r.changed;
  } finally { refilling = false; }
}
// After a song starts: a little later, not while it's being switched to (a song taken from the front moves
// every place in the queue back, and what's starting it holds its place for a moment). With Queue Size's
// songs in it there are hundreds still to come, so the wait costs nothing.
let refillTimer = null;
function refillSoon() { clearTimeout(refillTimer); refillTimer = setTimeout(() => { refillTimer = null; if (refill()) queueChanged(); }, 3000); }
// a song put in the queue at k (n of them): the marks after it move on
// (put in: a mark at k moves on with what's after it; taken out (n < 0): a mark at k stays, on the next song)
function shiftMarks(k, n) {
  const moves = (p) => (n > 0 ? p >= k : p > k);
  if (S.pl.passAt) S.pl.passAt = S.pl.passAt.map((p) => (moves(p) ? p + n : p));
  if (S.pl.radioAt != null && moves(S.pl.radioAt)) S.pl.radioAt += n;
}
// Start the track at S.pl.i from the beginning (a jump, not a transition).
let loadSeq = 0;
// What started a song, for the diag log: the names of the functions that asked (2026-11-24, the iPhone: "The End Is
// Not the Answer" went back to the song before it at 2:07, with nothing in the log to say why)
function diagCallers() {
  // (past this one and loadCurrent; Chrome's starts with an "Error" line, Safari's doesn't)
  return (new Error().stack || "").split("\n").filter((l) => !/^Error\b/.test(l.trim())).slice(2, 6).map((l) => {
    l = l.trim().replace(/^at\s+/, "");
    const name = l.includes("@") ? l.split("@")[0] : /\s\(/.test(l) ? l.split(" ")[0] : "";
    return name || `line ${(l.match(/:(\d+):\d+\)?$/) || [])[1] || "?"}`;
  }).filter(Boolean).join(" < ") || "?";
}
async function loadCurrent() {
  const t = curTrack(); if (!t) return;
  refillSoon();
  if (diagOn && diagWanted) dlog(`load "${diagName(t).slice(0, 30)}" (${S.pl.i + 1} of ${S.pl.queue.length}) asked by ${diagCallers()}`);
  const seq = ++loadSeq;
  const at = resume?.t === t ? resume.at : 0;
  resume = null;
  D.wantAt = at; D.wantFor = t;                    // (where it's to start: kept if it can't load yet, see holdSong)
  clearTimeout(transTimer); transTimer = null; finishFade();
  const o = idle();
  const readied = o.t === t && o.i === S.pl.i && !o.failed && srcOf(o) && !o.off;
  // (not the playing one in the case below: its new song goes straight on. 2026-11-17: paused first, the lock screen
  // kept showing > for the song that then played)
  for (const dk of decks) if (!(APPLE && document.hidden)) dk.el.pause();   // (hidden on Apple: see prepare)
  if (readied) {
    // (an iPhone or iPad with the page hidden: next or previous on the lock screen. Safari lets a second player
    // started there play a few seconds and then pauses it - 2026-11-17, 7.5 s in - so the readied song moves onto
    // the player that was playing, as at the end of a song: sameDeck)
    if (APPLE && document.hidden) {
      sameDeck(o, D, S.pl.i, "page hidden: lock screen's song on the same player");
      if (at) seekWhenReady(D, at);
      return;
    }
    unheld(o);
    D = o;                                         // already loaded on the other deck
    D.wantAt = at; D.wantFor = t;                  // (the place belongs to the deck that's to be there)
    D.el.currentTime = at;
  } else {
    showTrack(t);                                  // feedback while it loads
    // another jump overtook this one (it may have taken the other deck, leaving this one's alone)
    if (!(await prepare(D, t, S.pl.i)) || seq !== loadSeq) return;
    if (D.failed && isLent(t)) return void songFailed(t);   // (a lent song with no way to it from here, 5 Dec)
    if (at) seekWhenReady(D, at);
  }
  D.counted = false; D.fade = 1; applyVol(D); newPlay(D);
  startDeck(D);
  showTrack(t);
  schedulePreload();
}
// Load the next track on the idle deck, a few seconds in (so it doesn't compete with
// the start of this one), ready to start instantly.
let preloadSeq = 0;
function schedulePreload() {
  clearTimeout(preloadTimer);
  const seq = ++preloadSeq;
  preloadTimer = setTimeout(async () => {
    const j = nextIndex();
    const o = idle();
    if (j == null || S.mode.repeat === "one" || holding(o)) return;   // (holding this song for a hand-over)
    const t = S.pl.queue[j];
    if (o.t === t && o.i === j && !o.failed) return;
    // being fetched ahead: wait for that copy instead of streaming it alongside (but not
    // past 30 s before this track ends)
    const left = Math.max(0, (length() - position() - 30) * 1000);
    await Promise.race([Offline.whenAhead(t.ratingKey), new Promise((r) => setTimeout(r, left))]);
    if (seq !== preloadSeq || S.pl.queue[j] !== t || (o.t === t && o.i === j && !o.failed) || holding(o)) return;
    prepare(o, t, j);
  }, 3000);
}

// Keep the next PS.ahead tracks of the queue on the device (see Offline.ahead), and the last
// AHEAD_BEHIND played (their copies kept, nothing fetched), so going back doesn't stream them.
const AHEAD_BEHIND = 3;
function updateAhead() {
  const cur = curTrack(), list = [], behind = [];
  if (cur && PS.ahead) {
    list.push(cur);
    const n = S.pl.queue.length;
    if (S.mode.repeat !== "one") for (let k = 1; k <= PS.ahead && k < n; k++) {
      let j = S.pl.i + k;
      if (j >= n) { if (S.mode.repeat !== "all") break; j -= n; }
      list.push(S.pl.queue[j]);
    }
    for (let k = 1; k <= AHEAD_BEHIND && S.pl.i - k >= 0; k++) behind.push(S.pl.queue[S.pl.i - k]);
  }
  const ok = (t) => t && !isTidal(t) && !isBook(t) && !isLocal(t);
  Offline.ahead(list.filter(ok), aheadQ(), !S.offline, behind.filter(ok));
}

// Gapless/crossfade: start the next deck `fadeSec` before this one ends.
function fadeFor(i, j) {
  if (!PS.crossfade) return 0;
  // (an iPhone or iPad plays one at a time: transition() stops the old song as the next starts, so switching
  // early for a fade only cut that much off the end of every song. No early switch there: audit 4 Dec)
  if (APPLE) return 0;
  const a = S.pl.queue[i], b = S.pl.queue[j];
  if (isBook(a) || isBook(b)) return 0;            // (a book's next part follows straight on)
  if (PS.smart && a && b && j === i + 1 && a.albumKey && a.albumKey === b.albumKey &&
      ((b.disc ?? 1) > (a.disc ?? 1) || ((b.disc ?? 1) === (a.disc ?? 1) && (b.track ?? 0) > (a.track ?? 0)))) return 0;
  return Math.min(PS.crossfade, length() / 3, (b?.duration || 0) / 3000);
}
function watchEnd() {
  if (transTimer || D.el.paused || S.mode.repeat === "one" || converted()) return;  // converted streams: wait for "ended"
  const j = nextIndex(); if (j == null) return;
  const xf = fadeFor(S.pl.i, j);
  const rem = length() - position();
  if (!(rem > 0) || rem > xf + 0.6) return;
  transTimer = setTimeout(() => transition(j, xf), Math.max(0, (rem - xf) * 1000 - 15));
}
function transition(j, xf) {
  clearTimeout(transTimer); transTimer = null;
  const o = idle(), old = D;
  countPlay(old, true);
  if (!(o.t === S.pl.queue[j] && o.i === j && !o.failed && srcOf(o))) {
    S.pl.i = j; return loadCurrent();              // not preloaded (queue changed): plain switch
  }
  if (APPLE && document.hidden) return sameDeck(o, old, j);
  unheld(o);
  S.pl.i = j; D = o;
  old.left = performance.now();
  // (only one playing at a time on an iPhone or iPad: the old one stopped before the next starts, no fade (its
  // volume can't be set there anyway). Elsewhere, the old one stuck, not playing out its end (waiting): stopped
  // first too. 2026-11-10: an iPhone started the next over one stuck at its end and played nothing from then on)
  if (!old.el.paused && (APPLE || old.el.readyState < 3)) {
    if (old.el.readyState < 3) dlog(`stuck at its end: stopped before the next | ${diagDeck(old)}`);
    old.el.pause(); xf = 0;
  }
  o.counted = false; o.fade = xf ? 0 : 1; applyVol(o); newPlay(o);
  // (refused: the song moves onto the player that was playing, as with the page hidden)
  startDeck(o, () => {
    if (D !== o || S.pl.i !== j || o.t !== S.pl.queue[j]) return false;
    D = old; sameDeck(o, old, j, "next song refused on the other player: on the same one");
    return true;
  });
  if (xf) crossfade(old, o, xf);                   // gapless: the old deck plays out its last moment
  showTrack(o.t);
  schedulePreload();
  refillSoon();
}
// An iPhone or iPad with the page hidden (locked, or Safari in the background): the next song on the SAME player.
// Safari there sometimes holds a second player that's started while hidden ("playing", ready, its clock at 0:00
// until the page shows again: 2026-11-11, Prison, Death of Me, Miss Nothing; a pause and play, and reading it
// again, didn't move it), where the one already playing carries on into a new song. So what was readied on the
// other deck (its song, its copy's address) moves onto this one, and the other's let go of it.
function sameDeck(o, dk, j, why = "page hidden: the next song on the same player") {
  const src = srcOf(o), keep = { t: o.t, i: o.i, off: o.off, info: o.info, level: o.level, blob: o.blob, lentK: o.lentK || 0 };
  o.token = {}; o.blob = null; o.t = null; o.i = -1; o.failed = false; o.handFor = null; o.held = null;
  if (o.el.getAttribute("src")) o.el.removeAttribute("src");                     // (its copy's address is this deck's now: not revoked with the other's next song)
  const oldBlob = dk.blob;
  dk.token = {};
  Object.assign(dk, keep, { fade: 1, counted: false, counting: false, failed: false, notYet: false, rereads: 0, rereading: false, fellBack: false,
    restreams: 0, waitSince: 0, clockAt: -1, clockSince: 0, clockKicks: 0, hand: null, handFor: null, wantAt: 0, wantFor: null });
  S.pl.i = j;
  refillSoon();
  applyVol(dk); newPlay(dk);
  dk.el.src = src;
  if (oldBlob && oldBlob !== src) URL.revokeObjectURL(oldBlob);
  dlog(`${why} | ${diagDeck(dk)}`);
  startDeck(dk);
  showTrack(dk.t);
  schedulePreload();
}
function crossfade(out, inn, sec) {
  finishFade();
  const t0 = performance.now();
  const tick = () => {
    const x = Math.min(1, (performance.now() - t0) / (sec * 1000));
    inn.fade = Math.sin(x * Math.PI / 2); out.fade = Math.cos(x * Math.PI / 2);  // equal power
    applyVol(inn); applyVol(out);
    if (x >= 1) finishFade();
  };
  fadeTimer = { id: setInterval(tick, 50), out, inn };
}
function finishFade() {
  if (!fadeTimer) return;
  clearInterval(fadeTimer.id);
  const { out, inn } = fadeTimer; fadeTimer = null;
  out.el.pause(); out.fade = 1; inn.fade = 1; applyVol(inn);
}

// a remembered track: start it where it was left once its length is known
// Settings › This App › StormAmp Server in the app: its web address and home one, and which it's using now
function srvInfo() {
  let i = null;
  try { i = window.StormAmpApp?.serverInfo ? JSON.parse(window.StormAmpApp.serverInfo()) : null; } catch {}
  if (!i) return "Where the app finds StormAmp.";
  if (!i.home) return `${esc(i.web)}. No home address: add one to play straight from it on your Wi-Fi.`;
  return `${esc(i.web)}, and at home ${esc(i.home)}. Using the ${i.atHome ? "home address now (it answers)" : "web address now (the home one doesn't answer here)"}.`;
}
// Settings › About: this app's version, the server's, and which address it's talking to now
// (where the app can update itself, its App Version row says what the updater's doing; Check For Updates itself is
// pinned at the foot of Settings, 2026-12-04: setFoot)
function aboutRows(app, pcs, row, net) {
  let appVer = "", where = location.origin, how = "";
  if (app) {
    try { appVer = "StormAmp for Android " + (JSON.parse(window.StormAmpApp.appUpdate()).installed || ""); } catch { appVer = "StormAmp for Android"; }
    let i = null;
    try { i = JSON.parse(window.StormAmpApp.serverInfo()); } catch {}
    if (i) { const home = i.home && i.atHome; where = home ? i.home : i.web; how = home ? "the home address" : "the web address"; }
  } else if (pcs) {
    appVer = `StormAmp for ${pcOS() === "linux" ? "Linux" : "Windows"} ${pcs.version || ""}`;
    const home = pcs.homeServer && pcs.atHome; where = home ? pcs.homeServer : pcs.server; how = home ? "the home address" : "the web address";
  }
  const row2 = (t, d, k) => row(t, d, "", "div", k);
  const canUpd = app ? !!window.StormAmpApp?.appUpdate : pcs ? !!window.StormAmpPC?.appUpdate : false;
  const verRow = canUpd
    ? net("App Version", `${esc(appVer.replace(/\s*\S*\d\S*$/, ""))} <span id="dUpdInfo"></span>`, "", "div", "about version app android windows update upgrade check")
    : appVer ? row2("App Version", esc(appVer), "about version app android windows") : "";
  return (verRow || row2("App Version", "In the browser: the screens come from the server, so they're the server's version.", "about version app browser"))
    + row2("Server Version", S.version ? `StormAmp ${esc(S.version)}` : noServer() ? "Not known while StormAmp doesn't answer." : "Shown once you're signed in.", "about version server")
    + row2("Connected To", noServer() ? `${esc(where)}: not answering now.` : `${esc(where)}${how ? `: ${how}` : ""}.`, "about connected server address home web url");
}
// Settings' foot (2026-12-04, the user's: "keep a check for updates button always visible, probably at the bottom"):
// pinned under every tab and search. What it checks is what this device can update: the Android or Windows app
// itself (its updater, as About's App Version row did before); in a browser the owner's server (Server Updates);
// anyone else in a browser, the screens themselves (the service worker's copy: they're the server's, so a reload
// brings any new ones).
function setFoot() {
  const appUpd = !!UPD();
  const what = appUpd ? "app" : S.server ? "server" : "web";
  return `<div class="set-foot needs-net" data-upd="${what}">
    <span id="dUpdFoot" class="muted small" aria-live="polite">${appUpd ? "" : what === "server" ? "This is StormAmp " + esc(S.server?.version || S.version || "") + "." : ""}</span>
    <span class="set-upd">${appUpd ? `<button type="button" id="dUpdNow" class="primary" hidden>Install Now</button><button type="button" id="dUpdCheck">Check For Updates</button>`
      : `<button type="button" id="dUpdWeb">Check For Updates</button>`}</span></div>`;
}
// (a browser's own check: is there a newer copy of the screens than this page has?)
async function webUpdCheck(btn, say) {
  btn.disabled = true; say.textContent = "Checking…";
  try {
    const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg) await reg.update();
    const r = await api("/api/session").catch(() => null);
    const v = r?.version || r?.server?.version || "";
    if ((reg && (reg.installing || reg.waiting)) || (v && S.version && v !== S.version)) {
      say.innerHTML = `A newer version is ready. <button type="button" class="primary" id="dUpdReload">Reload</button>`;
      say.querySelector("#dUpdReload").onclick = () => location.reload();
    } else say.textContent = `Up to date${S.version ? ` (StormAmp ${S.version})` : ""}.`;
  } catch (e) { say.textContent = `Couldn't check: ${e.message}`; }
  btn.disabled = false;
}
// Settings' search inside the windows Settings opens (2026-12-04): Visualisers, Themes and Notifications are built
// as usual but not shown (their dialog() is caught before it opens: nothing after it runs, none of their onOpen),
// and their rows are what's searched. Each found row says where it is, and Go To opens that window at it.
// (only windows that build their page straight away, with nothing fetched first: a window that waits on the server
// would be caught the next time anything opened a dialog)
const SET_DEEP = [["dViz", "vizSettings"], ["dThemes", "vizThemes"], ["dNotify", "notifyDialog"]];
function scrapeDialog(fnName) {
  const fn = window[fnName], real = window.dialog;
  if (typeof fn !== "function" || typeof real !== "function") return null;
  let got = null;
  window.dialog = (title, html) => { if (!got) got = { title, html }; return new Promise(() => {}); };   // (never answers: it stops there)
  try { fn()?.catch?.(() => {}); } catch {} finally { window.dialog = real; }
  return got;
}
function deepIndex(b) {
  const out = [], fold = TF.hay;   // (the Library search's spelling rules: textfold.js)
  for (const [btnId, fnName] of SET_DEEP) {
    const btn = b.querySelector("#" + btnId);
    if (!btn || btn.disabled) continue;
    const got = scrapeDialog(fnName);
    if (!got) continue;
    const t = document.createElement("template");
    t.innerHTML = got.html;
    const where = btn.closest(".set-row")?.querySelector(".set-text b")?.textContent.trim() || got.title;
    const tab = btn.closest("[data-tab]")?.dataset.tab || "";
    let head = "", nth = -1;
    for (const el of t.content.querySelectorAll(".set-h, .vz-panel, .set-row, .sd-row")) {
      if (el.matches(".set-h")) { head = el.textContent.trim(); continue; }
      if (el.matches(".vz-panel")) { head = t.content.querySelector(`#vzEdit option[value="${el.dataset.sec}"]`)?.textContent || el.dataset.sec; continue; }
      nth++;
      const hid = el.closest("[hidden]");
      if (hid && !hid.matches(".vz-panel")) continue;            // (a TV's rows and the like: not here)
      const title = el.querySelector("b")?.textContent.trim() || "";
      if (!title || el.querySelector("#vzEdit")) continue;
      const desc = el.querySelector("small")?.textContent.trim() || "";
      const opts = [...el.querySelectorAll("option")].map((o) => o.textContent.trim());
      out.push({ btnId, dlgTitle: got.title, nth, sec: el.closest(".vz-panel")?.dataset.sec || "", where, tab,
        path: [where, head].filter(Boolean).join(" › "), title, desc, opts, titleText: fold(title),
        text: fold([where, head, title, desc].join(" ")), optText: fold(opts.join(" ")) });
    }
  }
  return out;
}
// Go To: that window, scrolled to the row (its visualiser picked first), which flashes
function deepGo(b, it) {
  b.querySelector("#" + it.btnId)?.click();
  const t0 = Date.now();
  const look = () => {
    const body = $("#dlgBody");
    if ($("#dlg").open && $("#dlgTitle").textContent === it.dlgTitle && body) {
      if (it.sec) { const ed = body.querySelector("#vzEdit"); if (ed) { ed.value = it.sec; ed.dispatchEvent(new Event("change")); } }
      const r = body.querySelectorAll(".set-row, .sd-row")[it.nth];
      if (r) {
        r.scrollIntoView({ block: "center" });
        r.classList.remove("set-flash"); void r.offsetWidth; r.classList.add("set-flash");
        setTimeout(() => r.classList.remove("set-flash"), 2600);
      }
      return;
    }
    if (Date.now() - t0 < 4000) setTimeout(look, 60);
  };
  setTimeout(look, 60);
}
function seekWhenReady(dk, at) {
  const token = dk.token;
  dk.wantAt = at; dk.wantFor = dk.t;               // (so the bar shows there, not the deck's 0:00, until it lands)
  dk.el.addEventListener("loadedmetadata", () => {
    if (dk.token !== token || dk !== D) return;
    if (!converted(dk) || isLent(dk.t)) { dk.el.currentTime = at; return; }   // (a lent song is never Plex's converted stream)
    dk.off = Math.floor(at);
    dk.el.src = streamSrc(dk.t.ratingKey, dk.off);
    startDeck(dk);
  }, { once: true });
}
// An iPhone's Safari can stop reading a song's copy on the phone part way (a big one, a hi-res
// lossless song: seen at 56-69% in), and then waits there for ever, though the copy is whole
// (it played on to the end once the page was reopened and read it again). So: a copy that's
// caught up with what's been read of it, short of its end, is read again from there. More than
// three times in a song, and online, it streams instead.
const REREADS = 3;
async function rereadCopy(dk, from) {
  const at = from ?? dk.el.currentTime, rk = dk.t?.ratingKey, token = dk.token;
  if (!rk) return;
  if (dk.hand?.o) handCancel(dk, "not ready in time");
  dk.rereads++;
  dk.rereading = true;
  dk.rereadAt = at;
  dlog(`copy stopped at ${at.toFixed(1)} of ${dk.el.duration.toFixed(1)}: reading it again (${dk.rereads}) | ${diagDeck(dk)}`);
  let src = null;
  if (dk.rereads <= REREADS || S.offline) src = await Offline.url(rk).catch(() => null);
  if (dk.token !== token) { if (src) URL.revokeObjectURL(src); return; }   // (another track meanwhile)
  if (dk.blob) URL.revokeObjectURL(dk.blob);
  dk.blob = src;
  dk.off = 0;
  dk.el.src = src || streamSrc(rk);
  dk.el.addEventListener("playing", () => { if (dk.token === token) dk.rereading = false; }, { once: true });
  seekWhenReady(dk, at);
  startDeck(dk);
}
const isBlobCopy = (dk) => !!dk.blob && String(dk.blob).startsWith("blob:");
function copyWatch() {
  const dk = D, el = dk.el;
  if (!isBlobCopy(dk) || el.paused || dk.rereading || mvOwn || !isFinite(el.duration) || !el.duration) return;
  const b = el.buffered, now = el.currentTime;
  let end = -1;                                     // (the end of what's been read, where it's playing)
  for (let k = 0; k < b.length; k++) if (b.start(k) <= now + 0.5 && b.end(k) >= now - 0.5) end = b.end(k);
  if (end < 0 || end >= el.duration - 1 || now < end - 2) return;
  rereadCopy(dk);
}
setInterval(copyWatch, 1000);
// <copy-lost>
// The copies on the device when its storage gave out (Offline.onLost; 2026-11-24, the iPhone: "Sometimes" went
// silent 30 s in with its clock still running, and a pause and play, and starting it over, didn't bring the sound
// back; a stream did). On an iPhone or iPad the copy playing then, and one readied next, are played from elsewhere
// once they're playing: streamed from where they are (online), or the copy read afresh (offline)
const lostCopies = new Set();
if (APPLE && Offline.onLost) Offline.onLost(() => {
  for (const dk of decks) if (isBlobCopy(dk)) lostCopies.add(dk.blob);
  if (lostCopies.size) dlog(`storage gave out: ${lostCopies.size === 1 ? "a copy" : lostCopies.size + " copies"} to play from elsewhere | ${diagDeck(D)}`);
  lostWatch();
});
function lostWatch() {
  if (!lostCopies.size) return;
  for (const u of lostCopies) if (!decks.some((x) => x.blob === u)) lostCopies.delete(u);   // (let go meanwhile)
  const dk = D, el = dk.el;
  if (!isBlobCopy(dk) || !lostCopies.has(dk.blob) || el.paused || dk.rereading || mvOwn) return;
  lostCopies.delete(dk.blob);
  const at = el.currentTime;
  dlog(`copy from before the storage gave out: ${S.offline ? "reading it again" : "streaming it"} from ${at.toFixed(1)} | ${diagDeck(dk)}`);
  if (!S.offline) dk.rereads = Math.max(dk.rereads, REREADS);
  rereadCopy(dk, at);
}
setInterval(lostWatch, 1000);
// </copy-lost>
// A stream that hasn't started (or stopped coming) for 15 s, though it's meant to be playing: asked for
// again, from where it is, twice a song at most (2026-11-10: on the iPhone, songs that got no sound for a
// minute, then Safari gave up and they were skipped)
const RESTREAMS = 2;
function streamWatch() {
  const dk = D, el = dk.el;
  if (dk.blob || el.paused || el.error || S.offline || mvOwn || !el.getAttribute("src") || el.readyState >= 3) { dk.waitSince = 0; return; }
  if (!dk.waitSince) { dk.waitSince = Date.now(); return; }
  if (Date.now() - dk.waitSince < 15000 || dk.restreams >= RESTREAMS) return;
  dk.restreams++; dk.waitSince = 0;
  const at = position(dk), src = el.getAttribute("src").replace(/[?&]r=c?\d+$/, "");
  dlog(`no sound for 15 s: asking for it again (${dk.restreams}) at ${at.toFixed(1)} | ${diagDeck(dk)}`);
  el.src = src + (src.includes("?") ? "&" : "?") + "r=" + dk.restreams;   // (a new request, not one Safari's given up on)
  if (at > 1) seekWhenReady(dk, at);
  startDeck(dk);
}
setInterval(streamWatch, 1000);
// A song meant to be playing and ready (what it needs read), whose clock hasn't moved for 5 s (2026-11-11, the
// iPhone: Prison, started from its copy with the phone locked, "playing" with its clock at 0:00 for 10 minutes until
// a pause and play). First a pause and play (what fixed it); still stuck 5 s on, a copy's read again from there
// (rereadCopy) and a stream's asked for again; twice a song at most
const CLOCK_KICKS = 2;
function clockWatch() {
  const dk = D, el = dk.el, now = el.currentTime;
  if (el.paused || el.ended || el.seeking || el.error || dk.rereading || mvOwn || fadeTimer || el.readyState < 3 || !el.getAttribute("src")
      || !(Math.abs(now - dk.clockAt) <= 0.05)) { dk.clockAt = now; dk.clockSince = 0; return; }
  if (!dk.clockSince) { dk.clockSince = Date.now(); return; }
  if (Date.now() - dk.clockSince < 5000 || dk.clockKicks >= CLOCK_KICKS) return;
  dk.clockKicks++; dk.clockSince = 0;
  if (dk.clockKicks === 1) {
    dlog(`clock stuck at ${now.toFixed(1)} for 5 s: pause and play | ${diagDeck(dk)}`);
    el.pause(); startDeck(dk);
  } else if (dk.blob) {
    // (online, streamed from the server instead: reading the same copy again didn't start it, 2026-11-11 Miss Nothing)
    dlog(`clock still stuck at ${now.toFixed(1)}: ${S.offline ? "reading the copy again" : "streaming it instead"} | ${diagDeck(dk)}`);
    if (!S.offline) dk.rereads = Math.max(dk.rereads, REREADS);
    rereadCopy(dk, now);
  } else {
    const at = position(dk), src = el.getAttribute("src").replace(/[?&]r=c?\d+$/, "");
    dlog(`clock still stuck at ${at.toFixed(1)}: asking for it again | ${diagDeck(dk)}`);
    el.src = src + (src.includes("?") ? "&" : "?") + "r=c" + dk.clockKicks;
    if (at > 1) seekWhenReady(dk, at);
    startDeck(dk);
  }
}
setInterval(clockWatch, 1000);
for (const dk of decks) dk.el.addEventListener("waiting", () => { if (dk === D) copyWatch(); });
// The music taken away, not paused (2026-11-19, the iPhone: a call stopped it with the phone locked). With the sound
// stopped and the page hidden, Safari freezes the page within seconds (that day for 18 min 34 s, not one timer running),
// and the lock screen's buttons are handlers in the page, so until the app is opened nothing can answer them.
// 2026-11-24, the iPhone again: a call rang, the music carried on through the phone's speaker, it was paused by hand,
// and answering the call started it again. The log of that call:
//   11:18:03 pause: ... t=166.1 paused=false / play / playing      (stopped and started in the same instant: the ring)
//   11:18:05 pause: ... t=168.4 paused=true                        (paused by hand)
//   11:18:11 play / playing                                        (answered: started again, with no tap)
// The lock screen's "pause" and "play" both used to be togglePlay, so a "pause" reaching a player iOS had already
// stopped STARTED it. Now each does only what it says (lockCommand). A pause asked for here is also remembered
// (dk.stayPaused) until the page itself starts that player, so a start from outside the page is stopped again.
// And the page no longer starts the music itself after an interruption: it can't tell a call from Siri, so its
// retries could play over a ringing phone. If iOS brings the music back itself that's left alone; otherwise it
// waits at the same place for a press of play.
// Every pause and start the page asks for is marked here, so one with no mark came from iOS.
for (const dk of decks) {
  const el = dk.el, stop = el.pause.bind(el), start = el.play.bind(el);
  el.pause = () => { dk.askedAt = performance.now(); stop(); };
  el.play = () => { dk.startAskedAt = performance.now(); return start(); };
}
const askedPause = (dk) => dk.askedAt != null && performance.now() - dk.askedAt < 500;
const askedPlay = (dk) => dk.startAskedAt != null && performance.now() - dk.startAskedAt < 500;
const LOCK_ECHO = 1000;                            // (iOS's own "pause" command arriving with the pause it made)
// the current deck paused
function takenPause(dk) {
  const el = dk.el;
  if (dk !== D || dk.blessing) return;
  if (askedPause(dk)) { dk.stayPaused = true; dk.takenAt = 0; return; }   // (the page asked: a tap, the lock screen's ❚❚)
  if (!curTrack() || remoteOn() || mvOwn || fadeTimer || el.ended || el.error || !el.getAttribute("src")) return;
  dk.stayPaused = false; dk.takenAt = performance.now();
  dlog(`taken away at ${el.currentTime.toFixed(1)}, nothing here asked for it: left for iOS or a press of play | ${diagDeck(dk)}`);
}
// the current deck started
function takenPlay(dk) {
  if (dk !== D || dk.blessing) return;
  if (askedPlay(dk)) { dk.stayPaused = false; dk.takenAt = 0; return; }
  if (!APPLE || !dk.stayPaused || mvOwn) { dk.takenAt = 0; return; }
  dlog(`started from outside the page after a pause by hand: stopped again | ${diagDeck(dk)}`);
  dk.el.pause();
}
// the lock screen's (or headphones', or the car's) play or pause
function lockCommand(want) {
  if (!APPLE || remoteOn()) return togglePlay();   // (other devices as they were)
  const playing = mvOwn ? mvOwn.playing() : !D.el.paused;
  dlog(`lock screen asks: ${want} (${playing ? "playing" : "paused"}) | ${diagDeck(D)}`);
  if (want === "play" ? !playing : playing) return togglePlay();
  // play pressed while the player says it's playing: after an interruption iOS can mark it playing without sound
  // (2026-11-27: paused by a call at 09:03:41, the page frozen until 09:07:26, then "playing" at 63.4 while the lock
  // screen's play did nothing, until a pause and a play in the app). So a pause and a play, as those did.
  if (want === "play" && !mvOwn) { dlog(`lock screen play while playing: pause and play | ${diagDeck(D)}`); D.el.pause(); return startDeck(D); }
  // already paused by iOS and "pause" pressed some time after: that's the owner's, so it stays paused
  if (want === "pause" && !mvOwn && performance.now() - (D.takenAt || -1e9) > LOCK_ECHO) D.stayPaused = true;
}
// <handover>
// 2026-11-11: read again (rereadCopy), the music stops for a second or so (the iPhone's log: 28 times in 150 songs,
// lossless ones, Safari's reading stopping after some 20-50 MB, seconds into the song). So, as soon as the reading
// has stopped short of the end (not grown for HAND_WAIT s), the same copy is made ready on the other deck, a little
// before where that reading stopped; HAND_LEAD s before the music gets there, the song carries on from the other
// deck at the same moment (only one can play at a time on an iPhone: the first paused, the other started, nothing
// left to fetch). The next song is made ready again after (schedulePreload). If it isn't ready in time, rereadCopy
// as before. (bufEnd: the end of what's been read of a deck's copy where it's playing, -1 none; a test page can
// replace it)
// 2026-11-19: readying costs a whole re-read of the copy into memory (a lossless song, 187 MB, over a second), so it
// waits until the music is actually near the end of what's been read (HAND_NEAR). On a big copy Safari reads in bursts
// about 6 s apart, which looks stopped to HAND_WAIT every time: before this, it readied and let go every 6 s with a
// minute of music still read ahead, 200 MB of reads each round, which is what made the music stutter. And once it has
// let go because the reading carried on, it leaves it HAND_COOL s before readying again, so a thin margin can't churn.
const HAND_WAIT = 4, HAND_LEAD = 3, HAND_BACK = 12, HAND_NEAR = 25, HAND_COOL = 20;
// (deck o held for the current one's hand-over: not to be given the next song)
function holding(o) { return !!o.handFor && o.handFor === D && D.hand?.o === o; }
let bufEnd = (dk) => {
  const b = dk.el.buffered, now = dk.el.currentTime;
  let end = -1;
  for (let k = 0; k < b.length; k++) if (b.start(k) <= now + 0.5 && b.end(k) >= now - 0.5) end = b.end(k);
  return end;
};
function handWatch() {
  const dk = D, el = dk.el;
  if (dk.handFor) dk.handFor = null;               // (the current deck: nobody's spare now)
  if (!isBlobCopy(dk) || el.paused || dk.rereading || mvOwn || !isFinite(el.duration) || !el.duration) return;
  const end = bufEnd(dk), now = el.currentTime, h = dk.hand || (dk.hand = { end: -1, since: performance.now(), o: null, ready: false });
  if (end < 0) return;
  if (end >= el.duration - 1) { if (h.o) handCancel(dk, "read to its end after all"); return; }
  if (end > h.end + 0.5) {                         // (still reading: the other deck, if readied, for a stop further on)
    if (h.o && end > h.armedEnd + 5) handCancel(dk, `reading again, to ${end.toFixed(1)}`);
    h.end = end; h.since = performance.now();
  }
  if (!h.o && performance.now() - h.since > HAND_WAIT * 1000 && end - now > HAND_LEAD + 1 && end - now < HAND_NEAR
      && performance.now() - (dk.handCool || 0) > HAND_COOL * 1000) handArm(dk, end);
  if (h.o && h.ready && now >= h.at) {
    // (an iPhone's page hidden: no starting the other player there (sameDeck, above); read again on this one instead)
    if (APPLE && document.hidden) handCancel(dk, "page hidden: this player reads it again instead");
    else handOver(dk);
  }
}
async function handArm(dk, end) {
  const o = idle(), token = (o.token = {}), rk = dk.t?.ratingKey, h = dk.hand;
  if (!rk) return;
  const from = Math.max(dk.el.currentTime + 1, end - HAND_BACK);
  Object.assign(h, { o, ready: false, armedEnd: end, at: end - HAND_LEAD, from });
  o.el.pause();
  Object.assign(o, { t: dk.t, i: dk.i, off: 0, fade: 1, counted: dk.counted, counting: false, failed: false, notYet: false, info: dk.info, level: dk.level,
    rereads: dk.rereads, rereading: false, fellBack: false, restreams: 0, waitSince: 0, clockAt: -1, clockSince: 0, clockKicks: 0, play: dk.play, selfCounted: dk.selfCounted, hand: null, handFor: dk, held: null, handCool: 0 });   // (a next song held while locked is not this deck's now)
  applyVol(o);
  dlog(`copy read only to ${end.toFixed(1)} of ${dk.el.duration.toFixed(1)}: readying the other deck from ${from.toFixed(1)} | ${diagDeck(dk)}`);
  const src = await Offline.url(rk).catch(() => null);
  if (o.token !== token || dk.hand !== h) { if (src) URL.revokeObjectURL(src); return; }   // (let go meanwhile)
  if (!src) return handCancel(dk, "no copy");
  if (o.blob) URL.revokeObjectURL(o.blob);
  o.blob = src;
  o.el.addEventListener("loadedmetadata", () => {
    if (o.token !== token) return;
    o.el.addEventListener("seeked", () => {
      if (o.token !== token || dk.hand !== h) return;
      h.ready = true;
      dlog(`other deck ready at ${o.el.currentTime.toFixed(1)} | ${diagDeck(o)}`);
    }, { once: true });
    o.el.currentTime = from;
  }, { once: true });
  o.el.src = src;
}
function handOver(dk) {
  const h = dk.hand, o = h.o;
  dk.hand = null;
  if (D !== dk || o.handFor !== dk) return;
  const at = dk.el.currentTime;
  o.handFor = null;
  o.el.currentTime = at;
  dk.el.pause(); dk.left = performance.now();
  D = o;
  // (refused: back to this one, which carries on from where it was; rereadCopy as before)
  startDeck(o, () => {
    if (D !== o) return false;
    D = dk; dlog(`other deck refused: staying on this one at ${dk.el.currentTime.toFixed(1)}`); startDeck(dk);
    return true;
  });
  dlog(`over to the other deck at ${at.toFixed(1)}, read to ${h.armedEnd.toFixed(1)} on this one | ${diagDeck(o)}`);
  schedulePreload();
}
function handCancel(dk, why) {
  const h = dk.hand;
  if (!h || !h.o) return;
  const o = h.o;
  dk.hand = null;
  // (the reading carried on: leave it alone for HAND_COOL s rather than reading the whole copy again straight away)
  if (why.startsWith("reading again")) dk.handCool = performance.now();
  if (o.handFor !== dk) return;
  o.token = {}; o.handFor = null; o.held = null; o.el.pause(); o.t = null; o.i = -1;
  dlog(`other deck let go (${why}) | ${diagDeck(dk)}`);
  schedulePreload();
}
setInterval(handWatch, 250);
for (const dk of decks) dk.el.addEventListener("seeking", () => { if (dk === D && dk.hand?.o) handCancel(dk, "moved in the song"); });
// </handover>
function seekTo(sec) {
  dlog(`seekTo(${(+sec).toFixed(1)}) length=${length()} resume=${!!resume} converted=${converted()} | ${diagDeck(D)}`);
  sec = Math.max(0, Math.min(sec, length() - 0.5));
  if (resume && !D.el.getAttribute("src")) { resume.at = sec; savePos(true); onTime(); return; }  // not loaded yet
  clearTimeout(transTimer); transTimer = null; finishFade();
  D.wantAt = 0;                                    // (moved by hand: no earlier place to hold on the bar)
  if (!converted() || isLent(curTrack())) { D.el.currentTime = sec; return; }
  D.off = Math.floor(sec);
  D.el.src = streamSrc(curTrack().ratingKey, D.off);
  startDeck(D);
}
// (Repeat One: next and previous start the same song again - the user, 20 Dec 2026 - not the one beside it, which
// isn't what's playing over and over. on: whoever put a song next to play it now, a party's Play Now, does move on)
function step(d, on) {
  if (isBook(curTrack())) return void stepBook(d);
  if (S.mode.repeat === "one" && !on && curTrack()) { dlog("step on Repeat One: the song from its start"); return seekTo(0); }
  if (d < 0 && position() > 3) { seekTo(0); return; }  // like most players: restart first
  let j = S.pl.i + d;
  const n = S.pl.queue.length;
  if (j < 0 || j >= n) {
    if (S.mode.repeat !== "all" || !n) return;
    j = (j + n) % n;
  }
  countPlay(D, true);
  S.pl.i = j; loadCurrent();
}
// A book: next and back go by its chapters (its files, if it has none); past its last chapter
// is the next book in its series, before its first the previous one (at its last chapter).
// Back restarts the chapter first, as a song does.
const bookChaps = new Map();                      // book id -> its chapters [{start, title}] (books.js fills it)
async function chaptersOf(t) {
  if (!bookChaps.has(t.book)) {
    try { bookChaps.set(t.book, (await api(`/api/books/item/${encodeURIComponent(t.book)}`)).chapters || []); }
    catch { bookChaps.set(t.book, []); }
  }
  const ch = bookChaps.get(t.book);
  return ch.length ? ch : S.pl.queue.filter((x) => x.book === t.book).map((x) => ({ start: x.start || 0 }));
}
let bookStepping = false;
async function stepBook(d) {
  if (bookStepping) return;
  bookStepping = true;
  try {
    const t = curTrack();
    const at = (t.start || 0) + position();
    const ch = await chaptersOf(t);
    if (curTrack() !== t) return;
    let c = 0;
    ch.forEach((x, k) => { if (x.start <= at + 0.5) c = k; });
    const from = hereNow(), go = (sec) => { noteJump(from, sec); bookSeek(sec); };   // (a wrong tap: "Back to…")
    if (d > 0) return c + 1 < ch.length ? go(ch[c + 1].start) : await otherBook(t.book, 1);
    if (at - ch[c].start > 3) return go(ch[c].start);
    return c > 0 ? go(ch[c - 1].start) : await otherBook(t.book, -1);
  } finally { bookStepping = false; }
}
// `sec` seconds into the playing book: its file, and where in it
function bookSeek(sec) {
  const cur = curTrack(), q = S.pl.queue;
  let k = -1;                                      // (the book's file that `sec` is in: the last to start by then)
  q.forEach((x, j) => { if (x.book === cur.book && (x.start || 0) <= sec + 0.01 && (k < 0 || (x.start || 0) >= (q[k].start || 0))) k = j; });
  if (k < 0) k = S.pl.i;
  const off = Math.max(0, sec - (q[k].start || 0));
  if (k === S.pl.i && D.el.getAttribute("src") && !resume) { seekTo(off); if (D.el.paused) startDeck(D); return; }
  resume = off > 0 ? { t: q[k], at: off } : null;
  S.pl.i = k; loadCurrent();
}
async function otherBook(id, d) {
  let n;
  try { n = await api(`/api/books/near/${encodeURIComponent(id)}`); } catch (e) { return toast(e.message); }
  const b = d > 0 ? n.next : n.prev;
  if (!b) {
    return toast(n.series ? `${d > 0 ? "The last" : "The first"} book in ${n.series}`
      : `${d > 0 ? "The last" : "The first"} chapter: this book isn't in a series`);
  }
  toast(`${d > 0 ? "Next" : "Previous"} book: ${b.title}`);
  // the next: where they're up to in it (the start, if finished); the previous: its last chapter
  return bkPlay(b.id, d > 0 ? null : "last", true);
}
function restart() { D.counted = false; newPlay(D); seekTo(0); startDeck(D); }
function togglePlay() {
  if (!curTrack()) return;
  if (D.el.paused) { if (!D.el.getAttribute("src")) return void loadCurrent(); startDeck(D); }
  else { clearTimeout(transTimer); transTimer = null; finishFade(); D.el.pause(); }
}
// Another tab switched who's listening (app.js followTab): this tab's music stops with nothing told to Plex (it
// would go as the new person) and nothing saved or forgotten (the queue kept in this browser is theirs now)
function dropPlayer() {
  clearTimeout(transTimer); clearTimeout(preloadTimer); clearTimeout(saveTimer); clearTimeout(refillTimer); transTimer = null;
  clearTimeout(reportTimer); clearInterval(heartbeat); reportTimer = heartbeat = null; reported = null;
  for (const dk of decks) { try { dk.el.pause(); } catch {} dk.t = null; dk.token = null; dk.held = null; }
  S.pl = { queue: [], i: -1, from: "" };
}
function stopPlayer() {
  keptSay("stopped", "Stopped");
  reportStopped();
  clearTimeout(transTimer); clearTimeout(preloadTimer); clearTimeout(refillTimer); transTimer = null; finishFade();
  for (const dk of decks) { dk.el.pause(); dk.el.removeAttribute("src"); dk.el.load(); dk.t = null; dk.token = null; dk.held = null; }
  S.pl = { queue: [], i: -1, from: "" };
  resume = null; clearTimeout(saveTimer); forget(); updateAhead();
  $("#player").hidden = true; $("#queue").hidden = true; closeNowPlaying(); markPlaying();
  remoteChanged();
}

// ---- queue edits from menus
function playNext(tracks) {
  if (!curTrack()) return playQueue(tracks, 0, "Queue");
  tracks = QueueFill.byHand(tracks);               // (copies marked as added by hand: queuefill.js)
  S.pl.queue.splice(S.pl.i + 1, 0, ...tracks);
  shiftMarks(S.pl.i + 1, tracks.length);
  if (S.pl.orig) S.pl.orig.push(...tracks);
  toast(tracks.length === 1 ? `“${tracks[0].title}” plays next` : `${plural(tracks.length, "track")} play next`);
  queueChanged();
}
// (the end of the list as it is now: before the next time round of Repeat all, or Keep Playing's songs,
// when they're in the queue already. Added by hand, they play once.)
function addToQueue(tracks) {
  if (!curTrack()) return playQueue(tracks, 0, "Queue");
  // (copies marked as added by hand, so the queue's refill never takes one for the list's own and cuts it:
  // queuefill.js. The review of 27 Nov: one of a long playlist's own songs added again was said to be added, and wasn't.)
  tracks = QueueFill.byHand(tracks);
  const later = (S.pl.passAt || []).find((p) => p > S.pl.i);
  const radio = S.pl.radioAt != null && S.pl.radioAt > S.pl.i ? S.pl.radioAt : null;
  const at = later ?? radio ?? S.pl.queue.length;
  S.pl.queue.splice(at, 0, ...tracks);
  shiftMarks(at, tracks.length);
  if (S.pl.orig) S.pl.orig.push(...tracks);
  const what = tracks.length === 1 ? `“${tracks[0].title}”` : plural(tracks.length, "track");
  toast(later != null ? `${what} added: ${tracks.length === 1 ? "plays" : "play"} at the end of the list, before it goes round again`
    : radio != null ? `${what} added: ${tracks.length === 1 ? "plays" : "play"} at the end of the list, before Keep Playing's songs`
    : `Added ${what} to the end of the queue`);
  queueChanged();
}
function queueChanged() { refill(); renderNav(); renderQueue(); schedulePreload(); saveQueue(); updateAhead(); remoteChanged(); }

// ---- Keep Playing (2026-11-10, the user): once the queue's last song is playing (repeat off), more
// like the last few are added from the library (POST /api/radio: similar artists and what's played
// together, foryou.py), as the streaming services do. Not books, not offline, not Tidal-only queues.
// The Android app's own player does this itself (Hub.kt), so it carries on with the page asleep.
const libKey = (t) => !isBook(t) && /^\d+$/.test(String(t?.ratingKey || ""));
// Since 2026-11-25 (the user): not only once the last song is playing, but as soon as the list is all in the
// queue, the rest of Queue Size is filled with them (only listed: nothing's downloaded for them). The server
// gives at most 50 at a time; not one song at a time either: once there's room for 10, or fewer than 10 to come.
let radioBusy = false, radioDry = null;           // (radioDry: the song playing when none new were found: not asked again until another)
async function radioTopUp(room) {
  if (PS.autoplay === false || !fillsHere() || S.offline || radioBusy) return;
  const t = curTrack();
  if (!t || isBook(t) || S.mode.repeat !== "off" || radioDry === t) return;
  const f = S.pl.fill;
  if (f?.order && f.k < f.order.length) return;  // (the list isn't all in the queue yet)
  room = room ?? QueueFill.room(S.pl, PS.queueMax);
  if (!(room > 0) || (room < 10 && QueueFill.left(S.pl) >= 10)) return;
  const seen = new Set(), lib = [];
  for (const x of [...(S.pl.base || []), ...S.pl.queue]) if (libKey(x) && !seen.has(String(x.ratingKey))) { seen.add(String(x.ratingKey)); lib.push(x); }
  const seeds = S.pl.queue.filter(libKey);
  if (!seeds.length) return;
  radioBusy = true;
  let added = 0;
  try {
    const r = await api("/api/radio", { seeds: seeds.slice(-5).map((x) => x.ratingKey), exclude: lib.slice(-3000).map((x) => x.ratingKey), n: Math.min(50, room) });
    if (curTrack() !== t || S.mode.repeat !== "off") return;
    const atEnd = S.pl.i >= S.pl.queue.length - 1;
    added = QueueFill.addRadio(S.pl, (r.tracks || []).filter((x) => !seen.has(String(x?.ratingKey))), PS.queueMax);
    if (!added) { radioDry = t; return; }
    if (S.pl.orig) S.pl.orig.push(...S.pl.queue.slice(-added));
    queueChanged();
    if (atEnd && D.el.ended && D.t === t) transition(S.pl.i + 1, 0);   // (it finished while they were being found)
  } catch {} finally { radioBusy = false; }
  if (added && curTrack() === t) setTimeout(() => radioTopUp(), 0);   // (more room still: the next lot)
}
// Start Radio (a song's ⋮, an artist's page): that song, then ones like it; or an artist's
async function startRadio(t, artist) {
  if (S.offline) return;
  let r;
  try { r = await api("/api/radio", t ? { seeds: [t.ratingKey], exclude: [t.ratingKey], n: 30 } : { artist: artist.key, n: 30 }); }
  catch (e) { return toast(e.message, 6000); }
  const tracks = t ? [t, ...r.tracks] : r.tracks;
  if (tracks.length < 2) return toast("Nothing like that in the library to play");
  playQueue(tracks, 0, `Radio: ${t ? t.title : artist.title}`);
}
const radioItem = (t) => !S.offline && libKey(t) && ["Start Radio", () => startRadio(t)];
// Start a Party… from a song (party.js): its start screen, with this song chosen to play. Not a
// book's part, not offline, and not while in a party already (one each: that one's menus add to it)
const partyItem = (t) => !S.offline && t && !isBook(t) && !String(t.ratingKey || "").startsWith("abs-")
  && window.ppeParty && !window.ppeParty.inParty() && ["Start a Party…", () => window.ppeParty.open({ kind: "song", track: t })];
// ...and from an album or an artist (`kind`): `get` gives the songs (an album row's are fetched first)
const partyAlbumItem = (title, get, kind = "album") => !S.offline && window.ppeParty && !window.ppeParty.inParty() && ["Start a Party…", async () => {
  const tracks = (await get())?.filter((t) => t && !isBook(t));
  if (tracks?.length) window.ppeParty.open({ kind, title: title || (kind === "album" ? tracks[0].album : tracks[0].artist) || "", tracks });
}];

// ---------------------------------------------------------------- remembered queue
// Each device (each browser, or installed app) keeps its queue, the current track and how
// far into it you were. Next time the app opens they're back, paused; ▶ carries on.
// Closing the player (✕) forgets them.
// The list the queue fills from (queuefill.js: can be thousands of songs) is kept under its own key, BKEY, written
// only when it's another list - not on every song change with the rest (audit 2026-11-27). `baseId` ties the two.
const QKEY = "ppe.queue", PKEY = "ppe.pos", BKEY = "ppe.qbase";
let saveTimer = null, posSaved = 0, restored = false, baseSaved = null, baseSavedId = null;
function saveBase(base) {
  // (the same list, and still the one in BKEY - switching person swaps that key underneath: app.js setUser)
  if (base === baseSaved && baseSavedId) {
    let there = null; try { there = localStorage.getItem(BKEY); } catch {}
    if (there && there.startsWith(`{"id":"${baseSavedId}"`)) return baseSavedId;
  }
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  try { localStorage.setItem(BKEY, JSON.stringify({ id, tracks: base })); } catch { try { localStorage.removeItem(BKEY); } catch {} return null; }
  baseSaved = base; baseSavedId = id;
  return id;
}
function saveQueue() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const { queue, i, from, orig } = S.pl;
    if (!queue.length) return forget();
    // tracks once each, then the queue (and the unshuffled order) as positions in that list; the list it
    // fills from goes in BKEY (saveBase)
    // (the unshuffled order, with Shuffle on, is that whole list and what's been added since: its songs that aren't
    // in the queue are written as places in the list in BKEY, -1 for its first, -2 the next... - not each song over
    // again with every song change, which for 5,000 songs was 870 KB a time: the review of 27 Nov)
    const write = (q, k, o, fill) => {
      const ids = new Map(), tracks = [];
      const ix = (t) => { if (!ids.has(t)) { ids.set(t, tracks.length); tracks.push(t); } return ids.get(t); };
      const qi = q.map(ix);
      const baseId = fill && Array.isArray(S.pl.base) ? saveBase(S.pl.base) : null;
      const inBase = o && baseId ? new Map(S.pl.base.map((t, n) => [t, n])) : null;
      const oi = o ? o.map((t) => (ids.has(t) || !inBase?.has(t) ? ix(t) : -1 - inBase.get(t))) : null;
      const rec = { q: qi, i: k, from, orig: oi, tracks, ...(S.pl.lfrom ? { lfrom: true } : {}) };
      if (baseId) Object.assign(rec, { baseId, fill: S.pl.fill, passAt: S.pl.passAt || [], radioAt: S.pl.radioAt ?? null, shuf: S.pl.shuf || null,
        ords: (S.pl.ords || []).map((o) => (o && o === S.pl.fill?.order ? 1 : o)) });   // (1: the one in fill, not written twice)
      localStorage.setItem(QKEY, JSON.stringify(rec));
    };
    try { write(queue, i, orig, true); }
    catch {                                        // too big for this browser's storage: keep the part around this track
      const a = Math.max(0, i - 50);
      try { write(queue.slice(a, i + 1000), i - a, null, false); } catch {}
    }
    savePos(true);
  }, 300);
}
function savePos(now) {
  const t = curTrack(); if (!t) return;
  if (!now && Date.now() - posSaved < 5000) return;
  posSaved = Date.now();
  try { localStorage.setItem(PKEY, JSON.stringify({ rk: t.ratingKey, at: Math.floor(position()) })); } catch {}
}
function forget() { baseSaved = baseSavedId = null; try { localStorage.removeItem(QKEY); localStorage.removeItem(PKEY); localStorage.removeItem(BKEY); } catch {} }
// Called once the app knows whether it's online (start / goOffline in app.js).
function restoreQueue() {
  if (restored) return;
  restored = true;
  if (curTrack()) return;                          // already playing something
  let s, p;
  try { s = JSON.parse(localStorage.getItem(QKEY)); p = JSON.parse(localStorage.getItem(PKEY)); } catch { return; }
  if (!s || !Array.isArray(s.q) || !Array.isArray(s.tracks)) return;
  const pick = (a) => a.map((k) => s.tracks[k]);
  const queue = pick(s.q);
  if (!queue.length || queue.some((t) => !t?.ratingKey) || !(s.i >= 0 && s.i < queue.length)) return;
  // (the list it fills from, if it was kept - its own key now, or inside the queue's as before 2026-11-27: else
  // refill takes the queue as its list)
  let base = Array.isArray(s.base) ? pick(s.base) : null;
  if (!base && s.baseId) {
    let b = null; try { b = JSON.parse(localStorage.getItem(BKEY)); } catch {}
    if (b && b.id === s.baseId && Array.isArray(b.tracks)) { base = b.tracks; baseSaved = base; baseSavedId = b.id; }
  }
  // (the unshuffled order: places in the tracks, or - below 0 - in that list. All of it or none: without the list
  // it names, Shuffle turned off goes by the queue)
  const orig = Array.isArray(s.orig) ? s.orig.map((k) => (k >= 0 ? s.tracks[k] : base?.[-1 - k])) : null;
  S.pl = { queue, i: s.i, from: s.from || "", orig: orig && !orig.some((t) => !t?.ratingKey) ? orig : null, lfrom: !!s.lfrom };
  if (base && base.length && !base.some((t) => !t?.ratingKey) && s.fill && Array.isArray(s.fill.order)) {
    Object.assign(S.pl, { base, fill: { order: s.fill.order.filter((k) => Number.isInteger(k) && k >= 0 && k < base.length), k: s.fill.k | 0 },
      passAt: Array.isArray(s.passAt) ? s.passAt.filter((k) => Number.isInteger(k) && k > 0 && k < queue.length) : [],
      radioAt: Number.isInteger(s.radioAt) && s.radioAt >= 0 && s.radioAt <= queue.length ? s.radioAt : null, shuf: typeof s.shuf === "string" ? s.shuf : null });
    if (Array.isArray(s.ords)) S.pl.ords = s.ords.map((o) => (o === 1 ? S.pl.fill.order : Array.isArray(o) ? o.filter((k) => Number.isInteger(k) && k >= 0 && k < base.length) : null));
  }
  const t = curTrack();
  let at = p?.rk === t.ratingKey && p.at > 0 ? p.at : 0;
  if (t.duration && at > t.duration / 1000 - 5) at = 0;  // it had finished: start it again
  resume = { t, at };
  D.t = t; D.i = s.i;                              // not loaded: ▶ loads it (see togglePlay)
  showTrack(t);
  renderPlayState();
  onTime();
}
addEventListener("pagehide", () => savePos(true));
document.addEventListener("visibilitychange", () => { if (document.hidden) savePos(true); });

// ---------------------------------------------------------------- recent queues (getting one back)
// A queue is lost easily: Clear Up Next, Stop, playing something else over it, or another device
// sending one with Play on…. Just before any of those, a copy is kept - here on the device (so
// Undo works at once, and with no connection) and on the server (queues.py), so a queue lost on
// the phone can be brought back from the PC. The last RECENT are kept each way.
// Songs on this phone (local.js) stay here: the server's copy leaves them out, the device's keeps
// them, and Restore takes whichever has more of the queue.
// Each person's own on this device, and only the Plex server's they were kept from (audit 2026-11-27, M6: one list
// for everyone here, which the next person could see and play; and a server change left them, playing whatever the
// new server has under those numbers). The one list from before goes to whoever's here first.
const RECENT = 10;
let lastKept = null;                               // the one Undo brings back
const rkey = () => { try { return "ppe.recent." + (localStorage.getItem("ppe.uid") || "owner"); } catch { return "ppe.recent.owner"; } };
const srvHere = () => { try { return localStorage.getItem("ppe.server") || ""; } catch { return ""; } };
function recentOnDevice() {
  try {
    const old = localStorage.getItem("ppe.recent");
    if (old !== null) { if (localStorage.getItem(rkey()) === null) localStorage.setItem(rkey(), old); localStorage.removeItem("ppe.recent"); }
    const a = JSON.parse(localStorage.getItem(rkey())), now = srvHere();
    return Array.isArray(a) ? a.filter((r) => r && (!r.srv || !now || r.srv === now)) : [];
  } catch { return []; }
}
// What's kept of a song: enough to play it and to show the list (matches queues.py FIELDS)
const QF = ["ratingKey", "title", "artist", "album", "albumKey", "duration", "tidal", "image",
  "albumId", "artistId", "book", "start", "end", "series", "local", "localUri", "localId"];
const slimTrack = (t) => { const o = {}; for (const k of QF) if (t?.[k] !== undefined) o[k] = t[k]; return o; };
// `why`: replaced | cleared | stopped | loaded | archived (queues.py WHY). Settings › Auto Archive Queues
// off (this device's): none kept but the ones archived by hand (manual: Archive Queue, 2026-11-18).
function keepQueue(why, manual) {
  const { queue, i, from } = S.pl;
  if (!queue.length) return null;
  if (!manual && PS.autoArchive === false) return null;
  // (5 Dec: songs lent by the phone are in no kept queue, here or on the server: once the lend's over they couldn't
  // be played, and they're the phone's to name. The place is counted among the songs that are kept; with any left
  // out the queue goes by "Queue", as remote.js names one it has taken a device's own songs out of)
  const lentN = queue.filter(isLent).length;
  const kept = lentN ? queue.filter((t) => !isLent(t)) : queue;
  if (!kept.length) return null;
  const a = lentN ? Math.max(0, Math.min(queue.slice(0, Math.max(0, i)).filter((t) => !isLent(t)).length, kept.length - 1))
    : Math.max(0, Math.min(i, queue.length - 1));
  const rec = { id: "d" + Date.now().toString(36), at: Date.now() / 1000, why, from: lentN ? "Queue" : from || "",   // (this device's own copy)
    index: a, shuffled: !!S.mode.shuffle, device: deviceName(), tracks: kept.map(slimTrack), srv: srvHere(),
    ...(fromLocal() ? { lfrom: true } : {}) };
  lastKept = rec;
  try {
    const list = [rec, ...recentOnDevice().filter((x) => x.id !== rec.id)].slice(0, RECENT);
    while (list.length) {
      try { localStorage.setItem(rkey(), JSON.stringify(list)); break; }
      catch { list.pop(); }                        // too big for this browser: fewer of them
    }
  } catch {}
  // and on the server, so another device can bring it back (never the songs on this phone:
  // queues.py drops them, and says how many it left out)
  // (the server's copy has its own id: kept, so Delete on the toast can take that one too)
  // (nor the name of a folder, album or search on this device: a queue with any of its songs goes as "This PC" or
  // "On This Phone", as remote.js shows it; one with none of the library's isn't sent at all, audit 2026-11-20)
  const lib = rec.tracks.filter((t) => !t.local);
  // (or a name of this device's own, its songs gone from the queue since: L19)
  const local = lib.length < rec.tracks.length || !!rec.lfrom;
  rec.serverId = S.offline || !lib.length ? Promise.resolve(null)
    : api("/api/queues", { ...rec, from: local ? (window.StormAmpPC ? "This PC" : "On This Phone") : rec.from, tracks: lib,
      // (where it was up to, among the songs sent: one of this device's own playing means the next library song,
      // follow-up audit 2026-11-20; and how many were left out, for the list to say)
      index: Math.min(rec.tracks.slice(0, a).filter((t) => !t.local).length, lib.length - 1), left: rec.tracks.length - lib.length + lentN })
      .then((h) => h?.id || null).catch(() => null);
  return rec;
}
// Archived, and said so with Restore Queue (the usual way a queue comes back) and Delete Archived
// (2026-11-18, the owner's ask: not wanted kept at all - off this device and the server, once confirmed)
function keptSay(why, what) {
  const rec = keepQueue(why);
  if (!rec) return;
  toast(`${what} · Queue archived (${plural(rec.tracks.length, "song")})`, 8000,
    [["Restore Queue", () => restoreKept(rec)], ["Delete Archived", () => deleteKept(rec)]]);
}
// Archive Queue (Archived Queues' button): the queue as it is, kept now, whatever the setting
function archiveNow() {
  const rec = keepQueue("archived", true);
  if (!rec) return toast("There's no queue to archive");
  toast(`Queue archived (${plural(rec.tracks.length, "song")})`, 8000, ["Delete Archived", () => deleteKept(rec)]);
  return rec;
}
async function deleteKept(rec) {
  const ok = await dialog("Delete Archived Queue?",
    `<p>The queue just archived (${esc(plural(rec.tracks.length, "song"))}${rec.from ? `, from ${esc(rec.from)}` : ""}) won't be in Archived Queues any more, on this device or the others. This can't be undone.</p>`,
    { ok: "Delete", cancel: "Cancel" });
  if (!ok) return;
  try { localStorage.setItem(rkey(), JSON.stringify(recentOnDevice().filter((r) => r.id !== rec.id))); } catch {}
  if (lastKept === rec) lastKept = null;
  const sid = await rec.serverId;
  if (sid) {
    try { await api("/api/queues/forget", { id: sid }); }
    catch (e) { if (e.status !== 404) return toast(`Deleted here, but not on the server: ${e.message}`, 7000); }
  }
  toast("Archived queue deleted");
}
function restoreKept(rec) {
  const tracks = (rec.tracks || []).filter((t) => t?.ratingKey);
  if (!tracks.length) return toast("That queue has nothing left to play");
  const i = Math.max(0, Math.min(rec.index | 0, tracks.length - 1));
  // Controlling another player: the queue goes back on that one, from the same song, not here
  // (2026-11-17). Its own kept queues are in the list as well, each saying which player it was on.
  // (a name of this device's own - a folder, an album, a search here - doesn't go with it, even once its songs
  // have left the queue: "Queue", as remote.js names one it has taken this device's songs out of. L19)
  if (remoteOn() && ppeRemote.backThere(tracks, i, rec.lfrom || tracks.some(isLocal) ? "Queue" : rec.from || "", !!rec.shuffled)) return;
  // the queue playing now is archived first, as clearing or replacing one is (audit 2026-11-27 L20) - unless it's this
  // same queue (Restore Queue pressed twice), which would only be kept again
  const sameQ = S.pl.queue.length === tracks.length && S.pl.queue.every((t, k) => String(t?.ratingKey) === String(tracks[k].ratingKey));
  if (S.pl.queue.length && !sameQ) keepQueue("replaced");
  setShuffle(!!rec.shuffled);                      // (already in its order: not shuffled again)
  S.pl = { queue: tracks, i, from: rec.from || "", lfrom: !!rec.lfrom };
  markFrom();
  resume = { t: tracks[i], at: 0 };
  loadCurrent();
  toast(`Back to ${plural(tracks.length, "song")}${rec.from ? ` · ${rec.from}` : ""}`);
}
// The list: this device's and the server's together, newest first. The same queue kept both
// ways (the usual case) shows once, with whichever copy has more of it.
async function recentQueues() {
  let mine = [];
  try { mine = (await api("/api/queues")).queues || []; } catch {}
  const here = recentOnDevice().map((r) => ({ id: r.id, at: r.at, count: r.tracks.length, from: r.from,
    why: r.why, device: r.device, left: 0, here: true,
    title: r.tracks[r.index]?.title || "", artist: r.tracks[r.index]?.artist || "", albumKey: r.tracks[r.index]?.albumKey }));
  const out = [];
  for (const x of [...here, ...mine].sort((a, b) => b.at - a.at)) {
    // within half a minute, the same song playing and the same length: one queue, kept both ways
    const same = out.find((y) => Math.abs(y.at - x.at) < 30 && y.title === x.title
      && Math.abs(y.count - x.count) <= (y.left || 0) + (x.left || 0));
    if (!same) out.push(x);
    else if (x.count > same.count) Object.assign(same, x);
  }
  return out;
}
async function restoreRecent(id, here) {
  if (here) {
    const rec = recentOnDevice().find((r) => r.id === id);
    if (!rec) return toast("That queue isn't kept any more");
    return restoreKept(rec);
  }
  try { restoreKept(await api(`/api/queues/${encodeURIComponent(id)}`)); }
  catch (e) { toast(e.message); }
}
async function forgetRecent(id, here) {
  if (here) {
    try { localStorage.setItem(rkey(), JSON.stringify(recentOnDevice().filter((r) => r.id !== id))); } catch {}
    return;
  }
  try { await api("/api/queues/forget", { id }); } catch (e) { toast(e.message); }
}

// The Archived Queues window (the queue panel's Archived Queues button; was Recent Queues till 2026-11-18)
async function recentQueuesDialog() {
  const list = await recentQueues();
  const when = (at) => {
    const s = Date.now() / 1000 - at;
    return s < 90 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago`
      : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(at * 1000).toLocaleString();
  };
  const WHY = { replaced: "Played something else", cleared: "Cleared up next", stopped: "Stopped",
    loaded: "A queue sent from another player", party: "A party ended", archived: "Archived by hand" };
  // (Archive Queue: this device's queue; while another player's being controlled, that one's isn't here to keep)
  const canArchive = !!S.pl.queue.length && !remoteOn();
  const auto = PS.autoArchive !== false;
  const top = `<div class="rq-top"><button type="button" id="rqArchive" ${canArchive ? "" : "disabled"} title="${canArchive
    ? "Keep the queue as it is now, to bring back later" : remoteOn() ? "Archives this device's own queue: not while controlling another player" : "There's no queue to archive"}">Archive Queue</button>
    <span class="muted small">${auto ? "Queues are also archived on their own when they're replaced, cleared or stopped." : "Auto Archive Queues is off on this device (Settings › Playback)."}</span></div>`;
  const row = (x) => `<li class="rq-row">
    <button type="button" class="rq-go" data-rq="${esc(x.id)}" data-here="${x.here ? 1 : 0}">
      <span class="rq-main"><span>${esc(x.title || "A queue")}${x.artist ? ` · ${esc(x.artist)}` : ""}</span>
      <span class="muted small">${esc(plural(x.count, "song"))}${x.from ? ` · ${esc(x.from)}` : ""} · ${esc(WHY[x.why] || WHY.replaced)} · ${esc(when(x.at))}${x.here ? "" : ` · ${esc(x.device || "another device")}`}${x.left ? ` · ${x.left} on a phone left out` : ""}</span></span></button>
    <button type="button" class="ghost icon rq-x" data-rqx="${esc(x.id)}" data-here="${x.here ? 1 : 0}" title="Forget this one" aria-label="Forget this queue">✕</button></li>`;
  const body = await dialog("Archived Queues", top + (list.length
    ? `<p class="muted small">On this device and on the server, newest first.</p>
       <ul class="rq-list">${list.map(row).join("")}</ul>`
    : '<p class="muted">No queues have been archived yet.</p>'),
    { ok: "", cancel: "Close", onOpen: (b) => {
      b.onclick = (ev) => {
        if (ev.target.closest("#rqArchive")) {      // (kept, and the window again with it at the top)
          if (archiveNow()) { $("#dlgCancel").click(); setTimeout(recentQueuesDialog, 50); }
          return;
        }
        const go = ev.target.closest("[data-rq]");
        if (go) { $("#dlgCancel").click(); return restoreRecent(go.dataset.rq, go.dataset.here === "1"); }
        const x = ev.target.closest("[data-rqx]");
        if (x) { forgetRecent(x.dataset.rqx, x.dataset.here === "1"); x.closest(".rq-row").remove(); }
      };
    } });
  return body;
}

// ---------------------------------------------------------------- play counts
// A play counts once it's past halfway, as in Plexamp. Online, the position is reported
// to Plex right then and Plex counts it from that (see Now Playing below), so the play
// lands in Tautulli's history too. Offline, or if that report fails, the app counts it
// itself; offline plays are kept and sent later.
const HALF = 0.51;                                 // Plex counts a report from 50%
function countPlay(dk, leaving) {
  if (!PS.report || dk.counted || dk.counting || !dk.t || isTidal(dk.t) || isBook(dk.t) || isLocal(dk.t)) return;
  if (dk.notYet || dk.held) return;                // (its <audio> still has the last song's clock: prepare)
  const len = length(dk);
  if (!len || position(dk) < len * HALF) return;
  dk.counting = true;
  const t = dk.t, rk = t.ratingKey;
  const counted = () => {
    dk.counting = false;
    if (dk.t !== t) return;                        // the deck moved on meanwhile: the play still counted
    dk.counted = true;
    const info = infoCache.get(rk);
    infoCache.delete(rk);                          // the play count changed
    info?.then((i) => i && infoCache.set(rk, Promise.resolve({ ...i, plays: (i.plays || 0) + 1 })));
    if (!leaving && dk === D) renderNpInfo();
  };
  // (the play has an id of its own from the first time it's sent: kept with it if it has to wait, so the server
  // counts it once however often it's asked, 2026-11-21 - the first try had none, and its lost answer counted twice)
  const pid = Offline.playId(rk);
  const byApp = () => (dk.selfCounted = true, S.offline ? Promise.reject() : api("/api/scrobble", { ratingKey: rk, id: pid })).catch(() => Offline.queuePlay(rk, pid));
  if (S.offline) return void byApp().then(counted);
  sendTimeline(t, dk.el.paused ? "paused" : "playing", position(dk), dk.play)
    .then((ok) => (ok ? null : byApp())).then(counted);
}

// ---------------------------------------------------------------- Plex "Now Playing"
// Tells Plex what this device is playing (track, position, playing or paused), so it's
// listed on the Plex dashboard and in Tautulli like Plexamp. Every 10 s while playing,
// and straight after any change. Each play of a track is its own Plex session (ended with
// "stopped" before the next starts), so a repeated track counts again.
const deviceId = (() => {
  try {
    let id = localStorage.getItem("ppe.device");
    if (!id) { id = crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem("ppe.device", id); }
    return id;
  } catch { return "unsaved-" + Math.random().toString(36).slice(2); }
})();
function platformName() {
  const ua = navigator.userAgent;
  return /Android/i.test(ua) ? "Android" : /iPhone|iPad/i.test(ua) ? "iOS" : /Windows/i.test(ua) ? "Windows"
    : /Mac OS/i.test(ua) ? "macOS" : /Linux/i.test(ua) ? "Linux" : "Web";
}
function deviceName() {
  const ua = navigator.userAgent;
  const browser = /StormAmpPC\//.test(ua) ? "StormAmp" : navigator.brave ? "Brave" : /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${browser} on ${platformName()}`;
}
let playSeq = 0;                                   // numbers each play (deck.play), see newPlay
const newPlay = (dk) => { dk.play = ++playSeq; dk.selfCounted = false; };
// where Plex is told this deck is: kept under halfway once the app counted the play itself
// (offline or a failed report), so Plex doesn't count it a second time
const plexPos = (dk) => (dk.selfCounted ? Math.min(position(dk), length(dk) * 0.45) : position(dk));
let reported = null, reportTimer = null, heartbeat = null;   // reported: {t, play, at} as Plex last heard it
let tlChain = Promise.resolve();
// Reports go out one at a time, in order (a late "stopped" must not end the next play).
// Resolves to true if Plex took it. keepalive: still goes out while the app is closing.
function sendTimeline(t, state, sec, play) {
  if (!t?.duration) return Promise.resolve(false);
  const at = Math.max(0, Math.round(sec * 1000));
  const go = async () => {
    if (state !== "stopped" && reported && reported.play !== play) {
      // end the previous play first; if Plex didn't get that, try again next report
      if (!(await post(reported.t, "stopped", reported.at))) return false;
      reported = null;
    }
    const ok = await post(t, state, at);
    if (ok) reported = state === "stopped" ? null : { t, play, at };
    return ok;
  };
  const post = (tr, st, ms) => fetch("/api/timeline", { method: "POST", keepalive: true,
    headers: postHeaders(),                        // (who this page is: app.js)
    body: JSON.stringify({ ratingKey: String(tr.ratingKey), state: st, time: Math.min(ms, tr.duration), duration: tr.duration,
      device: deviceId, name: deviceName(), platform: platformName() }) }).then((r) => {
      // (the server away, behind the proxy: a 502 page; or Audiobookshelf away: 503)
      if (!r.ok && r.status >= 500 && isBook(tr)) Offline.queueBookPlace(tr.ratingKey, Math.min(ms, tr.duration), tr.duration);
      return r.ok;
    }, () => {
      // (no connection: a book's place is kept on the device, and sent once there is: Offline.flushPlaces)
      if (isBook(tr)) Offline.queueBookPlace(tr.ratingKey, Math.min(ms, tr.duration), tr.duration);
      return false;
    });
  return (tlChain = tlChain.then(go, go));
}
function reportNow() {
  clearTimeout(reportTimer); reportTimer = null;
  const t = curTrack();
  // (a book's go to Audiobookshelf, not Plex: always, whatever Plex hears; with no connection,
  // its place is kept on the device to send later)
  if (S.offline && isBook(t) && D.t === t && D.el.getAttribute("src")) {
    keepBookPlace();
    clearInterval(heartbeat);
    heartbeat = !D.el.paused ? setInterval(reportNow, 10000) : null;
    return;
  }
  if ((!PS.report && !isBook(t)) || S.offline || !t || D.t !== t || !D.el.getAttribute("src")) return;
  if (isTidal(t) || isLocal(t)) return reportStopped();   // (Plex hears only of its own tracks)
  const playing = !D.el.paused;
  sendTimeline(t, playing ? "playing" : "paused", plexPos(D), D.play);
  clearInterval(heartbeat);
  heartbeat = playing ? setInterval(reportNow, 10000) : null;
}
// after a change; short delay so a burst (pause, load, play) sends one report
function reportSoon() { clearTimeout(reportTimer); reportTimer = setTimeout(reportNow, 400); }
const keepBookPlace = () => Offline.queueBookPlace(D.t.ratingKey, Math.round(Math.min(position(D) * 1000, D.t.duration)), D.t.duration);
function reportStopped() {
  clearTimeout(reportTimer); clearInterval(heartbeat); reportTimer = heartbeat = null;
  if (S.offline && isBook(D.t) && D.el.getAttribute("src")) keepBookPlace();
  const r = reported;
  if (r && !S.offline) sendTimeline(r.t, "stopped", (r.t === D.t && D.play === r.play ? plexPos(D) : r.at / 1000), r.play);
}
addEventListener("pagehide", reportStopped);

// ---------------------------------------------------------------- deck events
// Only the current deck plays, apart from the one going out: in a crossfade, or for the last
// moment of a gapless change. Anything else is stopped: the phone's own controls can restart
// a finished deck, and one can play on past the length it gave.
// (rewound too, so if it's the next track it still starts from the beginning)
const stray = (dk) => dk !== D && fadeTimer?.out !== dk && !(performance.now() - (dk.left || 0) < 2000);
const silence = (dk) => { dk.el.pause(); if (dk.el.currentTime) dk.el.currentTime = 0; };
for (const dk of decks) {
  const el = dk.el;
  el.addEventListener("timeupdate", () => {
    if (dk === D) { onTime(); watchEnd(); countPlay(dk); savePos(); }
    else if (!el.paused && stray(dk)) silence(dk);
  });
  el.addEventListener("playing", () => { dk.wantAt = 0; if (dk === D) { reportSoon(); tidalFails = 0; } });
  el.addEventListener("play", () => { if (dk === D) { takenPlay(dk); renderPlayState(); } else if (fadeTimer?.out !== dk && !dk.blessing) silence(dk); });
  el.addEventListener("pause", () => { if (dk === D) { renderPlayState(); savePos(true); reportSoon(); takenPause(dk); } });
  el.addEventListener("seeked", () => { if (dk === D) reportSoon(); });
  el.addEventListener("ended", () => {
    if (dk !== D) return;                          // a deck we've already moved on from
    countPlay(dk, true);
    clearTimeout(transTimer); transTimer = null;
    if (S.mode.repeat === "one") return restart();
    const j = nextIndex();
    if (j == null) {                               // end of the queue
      radioTopUp();                                // (Keep Playing: plays on once they're found)
      reportStopped();
      const t = curTrack();
      // a book listened to its end: finished (the report says so too; this makes sure)
      if (isBook(t) && !S.offline) {
        api(`/api/books/finished/${encodeURIComponent(t.book)}`, { finished: true })
          .then(() => { if (booksShown() && S.bk.id === t.book) booksRender(); }, () => {});   // (its page: says so)
      }
      return renderPlayState();
    }
    transition(j, 0);
  });
  el.addEventListener("error", () => {
    if (!el.getAttribute("src")) return;
    // (a song lent by the phone, 5 Dec: the server's copy next, if the phone allowed one; and when it was the phone's
    // own address that failed, with nothing after it, the song couldn't play - StormAmp isn't what to wait for)
    if (isLent(dk.t)) {
      const phones = !String(el.getAttribute("src")).startsWith("/");
      if (lentNext(dk)) return;
      if (phones && dk === D) { if (curTrack() === dk.t) songFailed(dk.t); return; }
    }
    if (dk !== D) { dk.failed = true; return; }    // preload failed: handled when it's reached
    // (the song's copy on the device that can't be read, or read again (2026-11-10, on the iPhone: "not
    // supported"): streamed from where it was instead of skipped)
    if (dk.blob && !S.offline && !dk.fellBack) {
      dk.fellBack = true; dk.rereads = REREADS;
      // (not started yet: where it was to start (wantAt: a remembered place after a page load, 2026-11-11: it
      // started over from 0 instead))
      const from = dk.rereading ? dk.rereadAt : dk.wantAt || position(dk);
      dlog(`copy can't be read: streaming it from ${(+from || 0).toFixed(1)} | ${diagDeck(dk)}`);
      return void rereadCopy(dk, from);
    }
    // (StormAmp restarting, or still reading the library after starting: not the song's
    // fault, so it waits and plays that song then, rather than skipping through the queue)
    const t = curTrack(), at = dk.wantAt || position(dk), src = el.getAttribute("src");
    serverWait(!dk.blob).then((why) => {
      if (D !== dk || curTrack() !== t || el.getAttribute("src") !== src) return;   // moved on meanwhile
      if (why) holdSong(t, at, why);
      else songFailed(t);
    });
  });
}

// Is StormAmp unable to play anything just now? "loading" (just started: reading the
// library), "down" (not answering: restarting), or null (it's fine: the song's at fault)
// (streamed: the song comes from the server, not a copy on this device. Offline, such a song waits too - it used to
// be let go as "StormAmp's ready" once the app knew it was offline, and every song after it skipped. And Plex away
// with StormAmp up (plexOff) is "down" as well: each stream failed while the status said all was well, and the
// queue was skipped through, several songs a second. Audit 4 Dec)
async function serverWait(streamed = true) {
  if (S.offline) return streamed ? "down" : null;
  try {
    const r = await fetch("/api/status", { cache: "no-store" });
    if (!r.ok) return r.status >= 500 ? "down" : null;   // (Cloudflare's own page, with the server down)
    const s = await r.json();
    if (s.plexOff) return "down";
    return s.loading && !s.tracks ? "loading" : null;
  } catch { return "down"; }
}
// The song waits for StormAmp (up to 5 minutes), then plays from where it was
let songHold = null;                                   // {t, since}
function holdSong(t, at, why) {
  if (songHold?.t === t) return;                       // (already waiting: pressing play again failed too)
  songHold = { t, since: Date.now() };
  tellFailed(t, why === "loading" ? "loading" : "wait");
  renderPlayState();
  const again = async () => {
    if (songHold?.t !== t) return;
    if (curTrack() !== t || !D.el.error) { songHold = null; return; }   // moved on, or playing again
    const w = await serverWait();
    if (songHold?.t !== t || curTrack() !== t || !D.el.error) return;
    if (!w) {
      songHold = null; resume = { t, at };
      toast(`StormAmp's ready: playing “${t.title}”`, 3000);
      return void loadCurrent();
    }
    if (Date.now() - songHold.since > 5 * 60000) { songHold = null; tellFailed(t, "unreachable"); return renderPlayState(); }
    setTimeout(again, 3000);
  };
  setTimeout(again, 3000);
}
// A song that won't play (StormAmp's fine): on to the next
function songFailed(t) {
  if (isTidal(t) && t.fallback) {                // the library has it: play that instead
    useFallback(S.pl.i);
    tellFailed(t, "fallback");
    return loadCurrent(), queueChanged();
  }
  // never repeat or wrap onto a broken track: that would loop on errors; nor skip on and
  // on when Tidal isn't playing anything (Tidarr's sign-in gone, say)
  // (library songs too, since the audit of 4 Dec: with no limit, one bad moment ran through all of Up Next and the
  // place in the list was lost. Three in a row that won't play, of any kind, and the player stops where it is)
  const more = S.pl.i < S.pl.queue.length - 1;
  const stop = ++tidalFails >= 3;
  tellFailed(t, stop ? "stop" : more ? "skip" : "last");
  if (more && !stop) { S.pl.i++; loadCurrent(); }
  else renderPlayState();
}

// A song that wouldn't play, and what happened: "skip" (on to the next), "last" (nothing
// after it), "stop" (Tidal songs keep failing) or "fallback" (a Tidal song: the library's
// copy plays instead). For a Tidal song the server says why (an audio element can't).
let tidalFails = 0;   // songs in a row that wouldn't play (Tidal ones: with no copy to play instead)
function tellFailed(t, how) {
  const name = `“${t?.title || "that song"}”`;
  // (the Android app: StormAmp couldn't be reached, so it tries the same song again; see Hub.kt)
  if (how === "wait") return toast(`Can't reach StormAmp: trying ${name} again`, 5000);
  if (how === "loading") return toast(`StormAmp is reading the library: ${name} plays once that's done`, 8000);
  if (how === "unreachable") return toast(`Can't reach StormAmp, so the player has stopped. Press play to try again`, 8000);
  const msg = how === "fallback" ? `Tidal couldn't play ${name}, so your library's copy is playing`
    : how === "stop" ? (isTidal(t) ? `Couldn't play ${name}. Tidal songs keep failing, so the player has stopped`
      : `Couldn't play ${name}. Songs keep failing, so the player has stopped. Press play to try again`)
    : `Couldn't play ${name}` + (how === "skip" ? ", skipping it" : "");
  if (isTidal(t)) api(`/api/tidarr/play/${t.tidal}?check=1`).then((r) => toast(r.ok ? msg : `${msg} (${r.error})`, 8000), () => toast(msg, 6000));
  else toast(msg, 5000);
}
// queue position i: its Tidal song swapped for the library's copy it carries
function useFallback(i) {
  const t = S.pl.queue[i], fb = t?.fallback; if (!fb) return;
  S.pl.queue[i] = fb;
  const j = S.pl.orig ? S.pl.orig.indexOf(t) : -1;
  if (j >= 0) S.pl.orig[j] = fb;
}

// ---------------------------------------------------------------- player bar
// a phone song's cover, from the phone (the app's bridge: a data: address; asked once a song and size)
const localArts = new Map();
function localArtSrc(t, s) {
  const A = window.StormAmpApp || window.StormAmpPC, id = String(t?.lart || "");
  if (!id || !A?.localArt || isLent(t)) return "";   // (a lent song: no cover comes with it, and none of this device's is its)
  const k = id + "/" + s;
  if (!localArts.has(k)) { let u = ""; try { u = A.localArt(id, s) || ""; } catch {} if (localArts.size > 300) localArts.clear(); localArts.set(k, u); }
  return localArts.get(k);
}
const artSrc = (t, s) => isLocal(t) ? localArtSrc(t, s) : isTidal(t) ? (t.image ? extImg("tidal", t.image) : "") : (t?.albumKey ? (S.offline ? Offline.artUrl(t.albumKey) : `/api/thumb?a=${t.albumKey}&s=${s}`) : "");
// ---- Show On Discord: the Windows app puts this on the Discord running on that PC (Discord.cs).
// Only that app has the call, so nothing happens anywhere else, and it checks its own setting before
// passing anything on. A song's cover goes only when it is already a public address (Tidal, Spotify,
// YouTube Music); the library's own covers live on your StormAmp, which stays private, so for those the
// app looks one up by name instead.
const pubArt = (t) => !isLocal(t) && typeof t?.image === "string" && /^https:\/\//.test(t.image) ? t.image : "";
// A library song's own cover, at an address Discord can fetch (the server signs one for that cover
// alone: /api/nowart). Asked for once per song and kept, so a tick costs nothing; the status is sent
// again when the answer comes back. Nothing is asked unless Show On Discord is on.
const npArt = new Map();
function npArtFor(rk) {
  if (!rk) return "";
  const had = npArt.get(rk);
  if (had !== undefined) return had;
  npArt.set(rk, "");                       // (asked: not asked again while it's in the air)
  if (npArt.size > 300) npArt.delete(npArt.keys().next().value);
  api(`/api/nowart/${encodeURIComponent(rk)}`)
    .then((r) => { npArt.set(rk, r?.path || ""); if (r?.path) discordNow(true); })
    .catch(() => npArt.delete(rk));        // (offline, or the server said no: worth another go later)
  return "";
}
let discordAt = 0;
function discordNow(force) {
  const A = window.StormAmpPC;
  if (!A?.discordNowPlaying) return;
  const now = Date.now();
  if (!force && now - discordAt < 2000) return;    // (the app only sends on a real change anyway)
  discordAt = now;
  const t = curTrack();
  const here = t && !remoteOn() && !isLent(t)      // (a song lent by the phone: never named on Discord)
    ? { title: t.title || "", artist: t.artist || "", album: t.album || "",
        durMs: Math.round((length() || (t.duration || 0) / 1000) * 1000),
        posMs: Math.round(position() * 1000), playing: !audio.paused,
        art: pubArt(t), rk: isLocal(t) ? "" : String(t.ratingKey || "") }
    : null;
  // Whatever has music on: this player first, then any other of your players that is playing
  // (your phone, a TV - the server already knows, remote.js elsewhere()), and failing both, this
  // player's paused song. Nothing playing anywhere takes the status off your profile.
  const other = () => { try { return window.ppeRemote?.elsewhere?.() || null; } catch { return null; } };
  const show = here?.playing ? here : other() || here;
  // A song from your own library has no public cover of its own: ask the server for one (above).
  let on = false;
  // (discordOn: whether Show On Discord is on, in Windows apps that can say - discord() only says the app has the
  // setting, so the art link was asked of the server for every song with it off: audit 4 Dec)
  try { on = A.discordOn ? !!A.discordOn() : !!A.discord?.(); } catch {}
  if (show && !show.art && on) show.art = npArtFor(show.rk);
  try { A.discordNowPlaying(show ? JSON.stringify(show) : "{}"); } catch {}
}

function showTrack(t) {
  if (jump && !sameSpot(hereNow(), jump.p)) dropJump();
  remoteChanged();
  radioTopUp();
  $("#player").hidden = false;
  // (an Atmos song's tag before its title: the line under it is cut short and starts with where it plays from)
  const atm = typeof atmosTag === "function" && !isTidal(t) ? atmosTag(t) : "";
  if (atm) $("#pTitle").innerHTML = atm + esc(t.title); else $("#pTitle").textContent = t.title;
  $("#pSub").innerHTML = srcTag(t) + esc([t.artist, t.album].filter(Boolean).join(" · "));
  for (const b of [$("#pPlex"), $("#npPlex")]) {    // (the bar's and the full screen player's)
    b.title = isTidal(t) ? "Open this song in Tidal" : "Play this track in Plexamp or Plex instead";
    b.setAttribute("aria-label", isTidal(t) ? "Open in Tidal" : "Play in Plex");
    b.hidden = isBook(t) || isLocal(t);
  }
  npAddPlSync();
  $("#pSub").title = S.pl.from ? `Playing from ${S.pl.from}` : "";
  setArt($("#pArt"), t, 120);
  for (const el of mine(".js-dur")) el.textContent = fmtDur(t.duration);
  if (D.t !== t || !position()) {                  // (position(), not the deck's clock: a remembered place stays on the bar)
    for (const el of mine(".js-seek")) { el.value = 0; fill(el); }
    for (const el of mine(".js-cur")) el.textContent = "0:00";
  }
  renderNav();
  if ("mediaSession" in navigator) {
    Promise.resolve(artSrc(t, 480)).then((src) => {
      if (curTrack() !== t) return;
      lockMeta = { title: t.title, artist: t.artist, album: t.album,
        artwork: src ? [{ src: new URL(src, location.href).href, sizes: "480x480" }] : [] };
      navigator.mediaSession.metadata = new MediaMetadata(lockMeta);
    });
    lastPos = -10;                                 // (the new song's progress at once)
  }
  markPlaying();
  renderQueue();
  renderNowPlaying();
  saveQueue();
  updateAhead();
  discordNow(true);
}
async function setArt(img, t, size) {
  const src = await artSrc(t, size);
  img.src = src || "";
  img.style.visibility = src ? "visible" : "hidden";
}
const remoteChanged = () => window.ppeRemote?.changed();   // (remote.js: the person's other apps hear of it)
// Playing on another player (remote.js): Now Playing shows and drives that one, so this
// player's own updates leave Now Playing's controls alone
const remoteOn = () => !!window.ppeRemote?.active;
const mine = (sel) => [...document.querySelectorAll(sel)].filter((el) => !(remoteOn() && el.closest("#np")));
// The same for the ones onTime and renderNav set on every timeupdate (the time, the seek bars, ⏮ ⏭): the page's
// own, found once and again only if one's gone, not four whole-page queries each time (audit 2026-11-27 L29)
const mineSeen = new Map();
function mineFixed(sel) {
  let a = mineSeen.get(sel);
  if (!a || !a.length || a.some((x) => !x.el.isConnected)) {
    a = [...document.querySelectorAll(sel)].map((el) => ({ el, np: !!el.closest("#np") }));
    mineSeen.set(sel, a);
  }
  const away = remoteOn();
  return a.filter((x) => !(away && x.np)).map((x) => x.el);
}
let playDrawn = null;                              // (what the ▶/❚❚ buttons show: native.js redraws them when it's not the player's)
function renderPlayState() {
  MV.playState();                                  // (the song started while its video plays it)
  remoteChanged();
  const playing = !audio.paused;
  if (playing && MV.showing()) MV.close(false);   // the music started again: the artist page's video gives way
  MV.playIcon();
  // drawn icons: Android shows the ⏸ character as an emoji in a box
  const icon = playing ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M8 5v14l11-7z";
  for (const b of mine(".js-play")) b.innerHTML = `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}"/></svg>`;
  playDrawn = remoteOn() ? null : playing;
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = curTrack() ? (playing ? "playing" : "paused") : "none";
  discordNow(true);
  renderQueue();
}
let seeking = false, lastPos = 0, lockMeta = null, durVideo = false;
function onTime() {
  if (seeking) return;
  const d = shownLen(), at = shownPos();
  // (only what's changed is written: the time moves on once a second, timeupdate comes about four times)
  const cur = fmtDur(at * 1000) || "0:00", val = String(d ? Math.round(at / d * 1000) : 0);
  for (const el of mineFixed(".js-cur")) if (el.textContent !== cur) el.textContent = cur;
  for (const el of mineFixed(".js-seek")) if (el.value !== val) { el.value = val; fill(el); }
  if (mvOwn?.vlen || durVideo) {                  // (the length too: the video's while it plays, the song's after)
    durVideo = !!mvOwn?.vlen;
    const txt = fmtDur((durVideo ? d : (curTrack()?.duration || 0) / 1000) * 1000) || "0:00";
    for (const el of mineFixed(".js-dur")) if (el.textContent !== txt) el.textContent = txt;
  }
  renderNav();
  if (!remoteOn()) syncLyrics(position());
  discordNow();
  if ("mediaSession" in navigator && Math.abs(at - lastPos) > 4 && d) {   // lock-screen progress, now and then
    lastPos = at;
    try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(at, d), playbackRate: 1 }); } catch {}
  }
}

function setMode(name) {
  if (name === "shuffle") {
    S.mode.shuffle = !S.mode.shuffle;
    const cur = curTrack();
    // (a list to go by, queuefill.js: what's played stays, the rest of the list after the song, shuffled or in order)
    if (cur && fillsHere() && !isBook(cur) && QueueFill.reshuffle(S.pl, S.mode.shuffle, passOrder)) S.pl.orig = S.mode.shuffle ? S.pl.base.slice() : null;
    else if (cur && S.mode.shuffle) { S.pl.orig = S.pl.queue; S.pl.queue = shuffleAround(S.pl.queue, S.pl.i); S.pl.i = 0; if (!fillsHere()) numberAs(S.pl.queue); }
    else if (cur && S.pl.orig) { S.pl.queue = S.pl.orig; S.pl.i = S.pl.queue.indexOf(cur); S.pl.orig = null; if (!fillsHere()) numberAs(S.pl.queue); }
  } else S.mode.repeat = { off: "all", all: "one", one: "off" }[S.mode.repeat];
  try { localStorage.setItem("ppe.mode", JSON.stringify(S.mode)); } catch {}
  renderModes(); queueChanged();
}
// the favourite (app.js favPlay) sets repeat outright
function setRepeat(v) {
  if (S.mode.repeat === v) return;
  S.mode.repeat = v;
  try { localStorage.setItem("ppe.mode", JSON.stringify(S.mode)); } catch {}
  renderModes();
  if (refill()) queueChanged();                    // (Repeat all fills the queue round again; off takes that away)
  else { renderQueue(); remoteChanged(); }         // (the same songs, but Repeat One greys all but the one)
}
// Play / Shuffle buttons choose the mode outright
function setShuffle(on) {
  if (S.mode.shuffle === on) return;
  S.mode.shuffle = on; S.pl.orig = null;  // a new queue follows straight away
  try { localStorage.setItem("ppe.mode", JSON.stringify(S.mode)); } catch {}
  renderModes();
}
function renderModes() {
  remoteChanged();
  const rep = { off: "Repeat: off", all: "Repeat: all", one: "Repeat: this track" }[S.mode.repeat];
  for (const b of mine("button[data-mode]")) {
    const on = b.dataset.mode === "shuffle" ? S.mode.shuffle : S.mode.repeat !== "off";
    b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
    if (b.dataset.mode === "repeat") { b.title = rep; b.classList.toggle("one", S.mode.repeat === "one"); }
    else b.title = S.mode.shuffle ? "Shuffle: on" : "Shuffle: off";
  }
  renderNav();
}
function renderNav() {
  const wrap = S.mode.repeat === "all" && S.pl.queue.length > 1;
  const next = !wrap && S.pl.i >= S.pl.queue.length - 1, prev = !wrap && S.pl.i <= 0 && position() <= 3;
  for (const b of mineFixed(".js-next")) if (b.disabled !== next) b.disabled = next;
  for (const b of mineFixed(".js-prev")) if (b.disabled !== prev) b.disabled = prev;
}
// highlight the playing track wherever it's listed (playlist, album, search)
function markPlaying() {
  const rk = curTrack()?.ratingKey;
  for (const b of document.querySelectorAll("button.play[data-play]")) b.closest("tr, li")?.classList.toggle("playing", rk != null && (b.dataset.play === String(rk) || b.dataset.alt === String(rk)));
}

document.addEventListener("click", (ev) => {
  const b = ev.target.closest(".js-play, .js-prev, .js-next, button[data-mode]"); if (!b) return;
  if (remoteOn() && b.closest("#np")) {               // (Now Playing showing another player: that one)
    return ppeRemote.control(b.dataset.mode || (b.classList.contains("js-play") ? "toggle" : b.classList.contains("js-next") ? "next" : "prev"));
  }
  if (b.dataset.mode) setMode(b.dataset.mode);
  else if (b.classList.contains("js-play")) togglePlay();
  else step(b.classList.contains("js-next") ? 1 : -1);
});
// (called by name, not handed over: the Android app puts its own stopPlayer in place, native.js)
$("#pClose").onclick = $("#npStop").onclick = () => stopPlayer();
renderModes();
// the filled part of a slider (see input.slider in style.css)
const fill = (el) => {
  el.style.setProperty("--p", (el.value - el.min) / (el.max - el.min));
  if (el.id === "pVol" || el.id === "rVol" || el.id === "npVol") volShow();
};
for (const el of document.querySelectorAll("input.slider")) el.addEventListener("input", () => fill(el));
// A touch screen: a slider follows the finger from wherever it lands on it (an iPhone's own only
// drags from its small knob; anywhere else on it just jumps there), as "input" while it moves
// and "change" when it's let go, as a mouse gives them
if (isTouch()) for (const el of document.querySelectorAll("input.slider")) {
  let on = false;
  const to = (ev) => {
    const r = el.getBoundingClientRect(), x = ev.touches[0]?.clientX ?? ev.changedTouches[0].clientX;
    const min = +el.min || 0, max = +el.max || 100;
    const v = Math.round(min + Math.max(0, Math.min(1, (x - r.left) / r.width)) * (max - min));
    if (+el.value !== v) { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); }
  };
  el.addEventListener("touchstart", (ev) => { if (ev.touches.length !== 1) return; ev.preventDefault(); on = true; to(ev); }, { passive: false });
  el.addEventListener("touchmove", (ev) => { if (!on) return; ev.preventDefault(); to(ev); }, { passive: false });
  el.addEventListener("touchend", (ev) => { if (!on) return; on = false; ev.preventDefault(); el.dispatchEvent(new Event("change", { bubbles: true })); });
  el.addEventListener("touchcancel", () => { if (on) { on = false; el.dispatchEvent(new Event("change", { bubbles: true })); } });
}
$("#pVol").addEventListener("input", () => {
  volume = $("#pVol").value / 100; decks.forEach(applyVol); MV.playState(); remoteChanged();
  try { localStorage.setItem("ppe.vol", $("#pVol").value); } catch {}
  npVolShow();
});
// The player's volume changed somewhere else (in the app: another of your apps, the car, the
// phone's volume keys): show it on the sliders here, without telling the app again.
function showVolume(v) {
  if (!isFinite(v)) return;
  const pc = Math.round(Math.max(0, Math.min(1, v)) * 100);
  if (+$("#pVol").value === pc) return;
  $("#pVol").value = pc;
  volume = pc / 100;
  fill($("#pVol"));
  try { localStorage.setItem("ppe.vol", pc); } catch {}
  npVolShow();
  remoteChanged();                                   // (the person's other apps see it too)
}
// Can this device's own volume be set from the page at all? On an iPhone or iPad it can't:
// iOS leaves the volume to the hardware buttons and quietly ignores what the page asks for,
// so a slider there does nothing. Asked rather than guessed from the browser's name, so it
// rights itself if Apple ever allows it. (The volume of a player being CONTROLLED is a
// different thing and always works: that's a command sent to it, not this device's sound.)
// (2026-11-16: on the owner's iPhone the read-back said 0.5 and the sound didn't change - iOS
// now keeps the number and still ignores it. So an Apple device is taken at its word as well.)
// (2026-11-16, later: an iPhone with the playback audio session gets it through Web Audio, applyVol.)
const canSetVolume = volByGraph || !APPLE && (() => {
  try { const a = new Audio(); a.volume = 0.5; return a.volume !== 1; } catch { return false; }
})();
if (!canSetVolume) $("#pVolBtn")?.closest(".vol-wrap")?.setAttribute("hidden", "");

// Now Playing's volume row, for this player's own volume (remote.js fills it with the other
// player's while one is being controlled): the same slider, wherever the music is
function npVolShow() {
  const row = $("#npVolRow"); if (!row || remoteOn()) return;
  if (!canSetVolume) { row.hidden = true; return; }    // (iOS: it would do nothing)
  row.hidden = false;
  if (document.activeElement !== $("#npVol")) { $("#npVol").value = $("#pVol").value; fill($("#npVol")); }
  $("#npVolV").textContent = `${$("#pVol").value}%`;
}
$("#npVol")?.addEventListener("input", () => {
  if (remoteOn()) return;                              // (the controlled player's: remote.js)
  $("#pVol").value = $("#npVol").value;
  fill($("#pVol"));
  $("#pVol").dispatchEvent(new Event("input"));
});
// ---------------------------------------------------------------- volume behind a button
// The sliders are the same inputs as ever, now sitting in a flyout rather than in the bar.
const VOL_POPS = [["#pVolBtn", "#pVolPop", "#pVol", "#pVolV"], ["#rVolBtn", "#rVolPop", "#rVol", "#rVolV"],
  ["#npVolBtn", "#npVolPop", "#npVol", "#npVolV"]];             // (Now Playing's: in the stars' row)
function volShow() {
  for (const [b, , s, v] of VOL_POPS) {
    const btn = $(b), sl = $(s);
    if (!btn || !sl) continue;
    const n = Math.round(+sl.value);
    if ($(v)) $(v).textContent = `${n}%`;
    btn.classList.toggle("vol-0", n === 0);
    btn.classList.toggle("vol-lo", n > 0 && n < 50);
    btn.title = btn.getAttribute("aria-label") + `: ${n}%`;
  }
}
function volClose() {
  for (const [b, p] of VOL_POPS) {
    const e = $(p);
    if (e) e.hidden = true;
    $(b)?.setAttribute("aria-expanded", "false");
    $(b)?.classList.remove("on");
  }
}
for (const [b, p, s] of VOL_POPS) {
  $(b)?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const e = $(p), opening = e.hidden;
    volClose();
    if (!opening) return;
    e.hidden = false;
    // in a bar it hangs above the bar itself (so it never covers it): lined up with its button
    // where there's room, kept inside the bar where there isn't
    const bar = e.offsetParent;
    if (bar?.classList.contains("player")) {
      const at = $(b).getBoundingClientRect(), box = bar.getBoundingClientRect();
      e.style.left = Math.max(8, Math.min(at.left - box.left, box.width - e.offsetWidth - 8)) + "px";
      e.style.right = "auto";
    }
    $(b).setAttribute("aria-expanded", "true");
    $(b).classList.add("on");
    $(s)?.focus();                                   // (so the arrow keys work it straight away)
  });
}
document.addEventListener("click", (ev) => { if (!ev.target.closest(".vol-wrap")) volClose(); });
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") volClose(); });

try { const v = localStorage.getItem("ppe.vol"); if (v != null) { $("#pVol").value = v; volume = v / 100; } } catch {}
fill($("#pVol"));
// (seekWire: also a seek bar made later, the full-screen controls: fullctl.js, by ppeControlsAdded below)
for (const el of document.querySelectorAll(".js-seek")) seekWire(el);
function seekWire(el) {
  const there = () => remoteOn() && el.closest("#np");
  el.addEventListener("input", () => {
    if (there()) return ppeRemote.dragging(el.value / 1000);
    seeking = true; for (const c of mine(".js-cur")) c.textContent = fmtDur(el.value * shownLen());
  });
  el.addEventListener("change", () => {
    dlog(`seek bar ${el.id || "?"} change: value=${el.value} remote=${remoteOn()} inNp=${!!el.closest("#np")}`);
    const from = hereNow(there());
    if (there()) {
      noteJump(from, el.value / 1000 * ((ppeRemote.track()?.duration || 0) / 1000));
      return ppeRemote.control("seekTo", el.value / 1000);
    }
    const sec = el.value / 1000 * shownLen();       // (the video's time, while one plays the song)
    noteJump(from, from && from.off + shownToSong(sec));
    seekShown(sec); seeking = false;
  });
}
// Playback controls made after the page (fullctl.js, the full-screen visualiser's and a big video's): their seek bars
// wired, the lists onTime and renderNav keep found again, and drawn as the player bar's are now
window.ppeControlsAdded = (root) => {
  for (const el of root.querySelectorAll(".js-seek")) seekWire(el);
  mineSeen.clear();
  const play = $("#pPlay"), dur = $("#player .js-dur");
  for (const b of root.querySelectorAll(".js-play")) b.innerHTML = play.innerHTML;
  for (const d of root.querySelectorAll(".js-dur")) d.textContent = dur ? dur.textContent : "0:00";
  onTime();
};
// ---- "Back to 1:23:45" (2026-11-12, like the Kindle app's "Go back to page…"): after a jump in the same song or
// book (the seek bar dragged or tapped, a book's chapter skipped, a read-along line tapped) of JUMP_MIN seconds or
// more, a button under the seek bar for JUMP_SHOW ms goes back to where it was; then "Forward to…" undoes that.
// Here, in the Android app (its engine's seekTo and position) and controlling another player (Play on…)
const JUMP_MIN = 10, JUMP_SHOW = 10000;
var jump = null, jumpTimer = 0;                        // (var: showTrack may look before this runs) jump: { p: where to go, dir: "back" | "fwd" }
// where it is now: { rk, book, at (seconds: in the book, for a book), off (where its file starts in the book), remote }
function hereNow(remote = false) {
  if (remote) {
    const t = ppeRemote.track();
    return t ? { rk: t.ratingKey, book: null, at: ppeRemote.pos() || 0, off: 0, remote: true } : null;
  }
  const t = curTrack(); if (!t) return null;
  const off = t.book ? t.start || 0 : 0;
  return { rk: t.ratingKey, book: t.book || null, at: off + position(), off, remote: false };
}
function sameSpot(a, b) { return !!a && !!b && a.remote === b.remote && (a.book ? a.book === b.book : a.rk === b.rk); }
const clock = (s) => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`;
};
// (just before a jump: `from` where it was, `to` where it's going in the same terms, if known)
function noteJump(from, to) {
  if (!from || (to != null && isFinite(to) && Math.abs(to - from.at) < JUMP_MIN)) return;
  jump = { p: from, dir: "back" };
  showJump();
}
function dropJump() { jump = null; showJump(); }
function showJump() {
  clearTimeout(jumpTimer);
  for (const box of document.querySelectorAll(".p-seek")) {
    let w = box.querySelector(".seek-undo-w"), b = w?.querySelector(".seek-undo");
    if (!jump) { if (w) w.hidden = true; continue; }
    if (!w) {
      // (14 Dec: a ✕ beside it, to put it away without going back)
      w = document.createElement("span"); w.className = "seek-undo-w";
      b = document.createElement("button");
      b.type = "button"; b.className = "seek-undo";
      b.onclick = (ev) => { ev.stopPropagation(); undoJump(); };
      const x = document.createElement("button");
      x.type = "button"; x.className = "seek-undo-x"; x.textContent = "✕"; x.title = "Dismiss"; x.setAttribute("aria-label", "Dismiss");
      x.onclick = (ev) => { ev.stopPropagation(); dropJump(); };
      w.append(b, x);
      box.append(w);
    }
    // (the time as the seek bar shows it: in its file, for a book in several)
    b.textContent = `${jump.dir === "back" ? "↶ Back to" : "↷ Forward to"} ${clock(jump.p.at - jump.p.off)}`;
    w.hidden = false;
  }
  if (jump) jumpTimer = setTimeout(dropJump, JUMP_SHOW);
}
function undoJump() {
  const go = jump?.p, here = hereNow(!!go?.remote);
  if (!go || !sameSpot(here, go)) return dropJump();   // (something else is on now)
  if (go.remote) ppeRemote.control("seek", go.at);
  else if (go.book) bookSeek(go.at);
  else seekTo(go.at);
  jump = { p: here, dir: jump.dir === "back" ? "fwd" : "back" };
  showJump();
}
$("#pPlex").onclick = $("#npPlex").onclick = () => { const t = curTrack(); if (t) { D.el.pause(); sendToPlex(t); } };
// phone lock screen / headset buttons. Given again each time a player starts the current song: iOS ties the lock
// screen to the <audio> playing, and there are two (the decks), so the one a song moved onto could show its own
// +-10 s buttons instead of previous and next. No skip-by-seconds buttons are ever set: with those iOS shows them
// in place of previous and next.
// (the buttons given again each time: 2026-11-17 given once only, the iPhone's lock screen went back to skip 10 s
// after a song change. But nothing on a timer: a refresh 4 s into a song turned it to > and its bar stopped and
// jumped, while the song played on)
function lockControls() {
  if (!("mediaSession" in navigator)) return;
  const ms = navigator.mediaSession, set = (a, fn) => { try { ms.setActionHandler(a, fn); } catch {} };
  set("seekbackward", null); set("seekforward", null);
  set("play", () => lockCommand("play"));
  set("pause", () => lockCommand("pause"));
  set("previoustrack", () => step(-1));
  set("nexttrack", () => step(1));
  set("seekto", (d) => { dlog(`lock screen seek: ${d.seekTime}`); seekShown(d.seekTime); });
  const st = curTrack() ? (D.el.paused ? "paused" : "playing") : "none", was = ms.playbackState;
  // (never changed to "paused" and back to nudge it: 2026-11-17 the iPhone's lock screen kept the "paused" and
  // showed > while the song played)
  ms.playbackState = st;
  dlog(`lock screen given: ${st} (was ${was}) "${diagName(curTrack())}" t=${position().toFixed(1)}`);
  const d = shownLen(), at = shownPos();
  if (d) { lastPos = at; try { ms.setPositionState({ duration: d, position: Math.min(at, d), playbackRate: 1 }); } catch {} }
}
lockControls();
// (when a song starts playing, and when the page shows)
for (const dk of decks) dk.el.addEventListener("playing", () => { if (dk === D && !remoteOn()) lockControls(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  for (const dk of decks) if (dk !== D) unheld(dk);   // (the next song readied while hidden: into its player now)
  if (remoteOn() || !curTrack()) return;
  renderPlayState(); lockControls();
});
window.ppePcCmd = (c) => {
  const there = remoteOn();
  if (c === "toggle") return there ? ppeRemote.control("toggle") : curTrack() && togglePlay();
  if (c === "next" || c === "prev") return there ? ppeRemote.control(c) : curTrack() && step(c === "next" ? 1 : -1);
};
document.addEventListener("keydown", (ev) => {
  // Space: play/pause, when not typing and nothing else wants it
  const there = remoteOn();                          // (controlling another: that one)
  if (ev.key !== " " || (!there && $("#player").hidden) || $("#dlg").open) return;
  if (["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(document.activeElement.tagName)) return;
  ev.preventDefault();
  if (there) ppeRemote.control("toggle"); else togglePlay();
});

// ---------------------------------------------------------------- play queue
// Shows what's played (dimmed), the current track and what's next. Click to jump,
// ⤒ to play it next (straight after this one), ✕ to drop. Very long queues (All Music) show a window around the current track.
// The same list appears in the queue panel and on the Now Playing screen.
const Q_BEFORE = 30, Q_AFTER = 300;
$("#pQueue").onclick = () => {
  qFromNp = false;
  if (!$("#queue").hidden) qFilterClearPanel();
  $("#queue").hidden = !$("#queue").hidden;
  $("#pQueue").classList.toggle("on", !$("#queue").hidden);
  renderQueue(true);
};
// From Now Playing: the queue panel (its header has shuffle, repeat, Recent Queues, Clear Up Next
// and a party, which Now Playing's own Up Next doesn't), and closing it goes back to Now Playing.
let qFromNp = false;
$("#npQueue").onclick = () => {
  // Controlling another player: the panel below is this player's own queue and is away with the
  // player bar, so the button used to close Now Playing and show nothing. That player's queue is
  // Now Playing's own Up Next, so show that instead (2026-11-17).
  if (remoteOn()) { npTab = "next"; npRecentBtn(); return renderNowPlaying(); }
  closeNowPlaying();
  qFromNp = true;
  $("#queue").hidden = false; $("#pQueue").classList.add("on");
  renderQueue(true);
};
$("#qClose").onclick = () => {
  qFilterClearPanel();
  $("#queue").hidden = true; $("#pQueue").classList.remove("on");
  if (qFromNp) { qFromNp = false; if (curTrack()) openNowPlaying(); }
};
// The filter above each Up Next list (2026-11-25): words typed match the title, artist and album,
// any case and with or without accents ("beyonce" finds Beyoncé), every word somewhere in them.
// It only picks which rows are drawn: each row keeps its place in the queue (its number, and the
// index a tap, ⤒, ✕ or ⋮ acts on), so a song in the queue twice plays the copy tapped. The queue,
// its shuffle order, Recent Queues and what other players are sent are never touched. The whole
// queue is searched, songs already played too (greyed, as they are unfiltered); the song playing
// is always drawn in its place, a match or not, so where the matches are next to it shows.
// (18 Dec: the Library search's spelling rules, textfold.js: "lolo" finds LØLØ, "acdc" AC/DC, "pink" P!nk.
// TF.hayOf keeps each track's folded names, made again when Edit Info changes them)
function qMatcher(text) {
  const m = TF.matcher(text);
  if (!m) return null;
  return (t) => !!t && typeof t === "object" && m.hay(TF.hayOf(t, [t.title ?? "", t.artist ?? "", t.album ?? ""]));
}
const QF_MAX = 300;   // matches drawn at once (a very long queue): the ones around the song playing
// The filtered rows of a queue (row(t, k) draws entry k), and how many match; null when nothing's typed
// (shown: the places drawn when a repeating list's songs are drawn once each, QueueFill.once; null: all)
function qFilteredHtml(queue, i, text, row, shown = null) {
  const m = qMatcher(text); if (!m) return null;
  const hits = [];
  for (const k of shown || queue.keys()) if (m(queue[k])) hits.push(k);
  let p = hits.findIndex((k) => k >= i); if (p < 0) p = hits.length;
  const a = Math.max(0, Math.min(p - 50, hits.length - QF_MAX)), b = Math.min(hits.length, a + QF_MAX);
  const show = hits.slice(a, b);
  // the song playing, when it isn't a match itself, in its place among them (if that's among those drawn)
  const extra = i >= 0 && i < queue.length && !show.includes(i) &&
    (a === 0 || i > show[0]) && (b === hits.length || i < show[show.length - 1]);
  if (extra) { show.push(i); show.sort((x, y) => x - y); }
  const matches = (n) => `${n.toLocaleString()} ${n === 1 ? "match" : "matches"}`;
  const html = (a ? `<li class="q-more muted small">${matches(a).replace(" ", " earlier ")} not shown</li>` : "") +
    show.map((k) => { const r = row(queue[k], k); return k === i && extra ? r.replace('<li class="', '<li class="q-nomatch ') : r; }).join("") +
    (b < hits.length ? `<li class="q-more muted small">…and ${matches(hits.length - b).replace(" ", " more ")}: type more to narrow it</li>` : "") +
    (hits.length ? "" : `<li class="q-more muted small">Nothing in the queue matches “${esc(text.trim())}”.</li>`);
  return { html, n: hits.length };
}
// "3 of 412" beside the box (empty when nothing's typed)
function qFilterCount(el, r, total) { el.textContent = r ? `${r.n.toLocaleString()} of ${total.toLocaleString()}` : ""; }
// Where the list (and the page round it, on a phone) was when a filter starts, put back when it's cleared
const qFilterSaved = new Map();   // input → [[element, scrollTop]…]
function qFilterScrolls(list) {
  const out = [];
  for (let e = list; e; e = e.parentElement) out.push([e, e.scrollTop]);
  return out;
}
function qFilterInput(inp, list, render) {
  const on = !!inp.value.trim();
  // (the play queue panel sits on the player bar and shrinks with its list: held at its height while
  // filtered, or the box would move away under the pointer as the matches got fewer)
  const panel = list.closest?.(".queue");
  if (on && !qFilterSaved.has(inp)) {
    qFilterSaved.set(inp, qFilterScrolls(list));
    if (panel) panel.style.height = `${panel.offsetHeight}px`;
  }
  render();
  if (on) list.scrollTop = 0;
  else if (qFilterSaved.has(inp)) {
    if (panel) panel.style.height = "";
    for (const [e, top] of qFilterSaved.get(inp)) if (e.isConnected) e.scrollTop = top;
    qFilterSaved.delete(inp);
  }
}
// Cleared (the box's ✕, Escape, or the list being closed): the list as it was, where it was
function qFilterClear(inp, list, render) {
  if (!inp.value && !qFilterSaved.has(inp)) return;
  inp.value = "";
  qFilterInput(inp, list, render);
}
function qFilterWire(inp, list, render) {
  inp.addEventListener("input", () => qFilterInput(inp, list, render));
  inp.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && inp.value) { ev.preventDefault(); ev.stopPropagation(); qFilterClear(inp, list, render); }
    else if (ev.key === "Enter") inp.blur();        // (a phone's keyboard out of the way of the matches)
  });
}
const npFilterText = () => $("#npFilter").value;
const npFilterClear = () => qFilterClear($("#npFilter"), $("#npNext"), () => renderNowPlaying());
const qFilterClearPanel = () => qFilterClear($("#qFilter"), $("#qList"), () => renderQueue());
// Up Next shows Q_AFTER songs, and more as it's scrolled to its end (2026-11-25, the user: "the list has a
// hard end and then it says x number more"): qGrow, when the "…and N more" line comes into view.
let qShownMore = 0;
// (the places drawn: each song of a short list on Repeat all once - QueueFill.once)
// (Repeat One: only if the queue has been round, passAt; else a song twice in it is twice in the list it came from)
const qShown = () => QueueFill.once(S.pl.queue, S.pl.i, S.mode.repeat === "one" && !S.pl.passAt?.length ? "off" : S.mode.repeat, PS.queueMax);
function queueHtml(before, note = true, filter = "") {
  const { queue, i } = S.pl;
  const shown = qShown(), all = shown || [...queue.keys()], p = shown ? shown.indexOf(i) : i;
  const num = qNums();                             // (its place in the list, whatever Repeat is; none: a song added by hand)
  const a = Math.max(0, p - before), b = Math.min(all.length, p + 1 + Q_AFTER + qShownMore);
  // (Repeat One: the others stay listed, greyed, as they don't play until Repeat is changed - the user, 20 Dec 2026)
  const held = S.mode.repeat === "one";
  const row = (t, k) => `<li class="${k === i ? "playing" : held ? "q-held" : k < i ? "past" : ""}" data-q="${k}">` +
    `<span class="q-n">${k === i ? (D.el.paused ? "❚❚" : "▶") : num ? num[k] || "" : k + 1}</span>${listArt(t)}` +
    `<div class="meta"><div>${mvTag(t)}${esc(t.title)}</div><div class="muted small">${isTidal(t) ? srcTag(t) : ""}${songLinks(t, { touch: false })}</div></div>` +
    `<span class="muted small">${fmtDur(t.duration)}</span>` +
    (k === i || k === i + 1 ? `<span class="q-x"></span>` : `<button class="ghost q-x" data-qn="${k}" aria-label="Play Next" title="Play Next">⤒</button>`) +
    (k === i ? `<span class="q-x"></span>` : `<button class="ghost q-x" data-qx="${k}" aria-label="Remove From Queue" title="Remove From Queue">✕</button>`) +
    `<button class="ghost more q-x" data-qm="${k}" aria-label="More options" title="More">⋮</button></li>`;
  const f = qFilteredHtml(queue, i, filter, row, shown);
  if (f) return f.html;
  return (a && note ? `<li class="q-more muted small">${plural(a, "earlier track")} not shown</li>` : "") +
    all.slice(a, b).map((k) => row(queue[k], k)).join("") +
    (b < all.length ? `<li class="q-more q-grow muted small">…and ${plural(all.length - b, "more track")}</li>` : "");
}
// the next Q_AFTER put on when the list's "…and N more" is scrolled to (each list watched by one observer)
const qGrowSeen = new WeakMap();
function qGrow(list, again) {
  const end = list?.querySelector("li.q-grow");
  qGrowSeen.get(list)?.disconnect(); qGrowSeen.delete(list);
  if (!end || typeof IntersectionObserver === "undefined") return;
  const io = new IntersectionObserver((seen) => {
    if (!seen.some((e) => e.isIntersecting)) return;
    io.disconnect(); qGrowSeen.delete(list);
    qShownMore += Q_AFTER; again();
  }, { rootMargin: "0px 0px 400px 0px" });
  io.observe(end); qGrowSeen.set(list, io);
}
// "Playing from …" goes back there: the playlist of that name, or the album (when the queue
// came from the album the song is on). Worked out from the name, so it works for queues
// restored, sent from another player or kept by the phone's app too.
function fromSource(from = S.pl.from || "", t = curTrack()) {
  if (remoteOn() && arguments.length === 0) return fromSource(...ppeRemote.from());   // (Now Playing showing another)
  if (!from) return null;
  const lists = S.offline ? Offline.keptLists() : S.playlists || [];
  const p = lists.find((x) => x.title === from) || lists.find((x) => `Playlist: ${x.title}` === from);
  if (p) return { kind: "playlist", id: String(p.id), name: p.title };
  if (t?.albumKey && t.album === from && !S.offline) return { kind: "album", key: t.albumKey, name: from };
  return null;
}
const fromHtml = (prefix, from = S.pl.from, t = curTrack()) => {
  const s = fromSource(from, t);
  return s ? `${esc(prefix)} <a href="#" class="go js-from" title="Go to the ${s.kind}">${esc(s.name)}</a>` : esc(`${prefix} ${from}`);
};
// Now Playing and the queue panel both put away, to go to a page. Not with #qClose: when the panel
// was opened from Now Playing, closing it goes back there, so the "Playing from" link in the panel
// left the player full screen and drew the playlist under it (2026-11-26, the user: "It froze the
// app ... Didn't minimise the player"). Resolves once that's on screen, so the page (a playlist of
// thousands is a lot to draw) comes after the player has visibly gone, not in the same frame.
function npPutAway() {
  qFromNp = false;
  if (!$("#queue").hidden) { qFilterClearPanel(); $("#queue").hidden = true; $("#pQueue").classList.remove("on"); }
  closeNowPlaying();
  return new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0)));
}
window.npPutAway = npPutAway;
document.addEventListener("click", async (ev) => {
  if (!ev.target.closest(".js-from")) return;
  ev.preventDefault();
  const s = fromSource(); if (!s) return;
  if (s.kind === "album") { await npPutAway(); return showInLibrary({ view: "album", key: s.key, label: s.name }); }
  if (!(await confirmLeave())) return;
  await npPutAway();
  if (S.app === "edit" && !S.offline) return S.ed?.pid === s.id && !$("#viewEditor").hidden ? null : openPlaylist(s.id);
  if (S.app !== "play") await setApp("play", true);
  if (S.app !== "play") return;
  // already on show: left as it is (where it's scrolled to, its sort and filter), not drawn again
  if (S.pv?.pid === s.id && S.pv.kind === "playlist" && !$("#viewPlaylist").hidden) return;
  openView(s.id);
});
function renderQueue(scrollToCurrent) {
  const { queue, i } = S.pl;
  if (!$("#queue").hidden) {
    const shown = qShown(), total = shown ? shown.length : queue.length;
    const next = shown ? shown.filter((k) => k > i).map((k) => queue[k]) : queue.slice(i + 1);
    const left = next.reduce((a, t) => a + (t.duration || 0), 0);
    $("#qFrom").innerHTML = (S.pl.from ? `${fromHtml("From")} · ` : "") + esc(`${plural(total, "track")}` +
      (S.mode.repeat === "one" ? " · repeating this song" : next.length ? ` · ${next.length} up next (${fmtLong(left)})` : ""));
    if (scrollToCurrent) qShownMore = 0;            // (opened again: the first Q_AFTER, round the song playing)
    $("#qList").innerHTML = queueHtml(Q_BEFORE, true, $("#qFilter").value);
    qGrow($("#qList"), () => renderQueue());
    qFilterCount($("#qFilterN"), qFilteredHtml(queue, i, $("#qFilter").value, () => "", shown), total);
    $("#qClear").disabled = !next.length;
    if (scrollToCurrent) $("#qList").querySelector("li.playing")?.scrollIntoView({ block: "center" });
  }
  if (!$("#np").hidden && npTab === "next" && !remoteOn()) npNextRender();
}
function npNextRender() {
  const { queue, i } = S.pl;
  $("#npNext").innerHTML = queueHtml(1, false, npFilterText());
  qGrow($("#npNext"), npNextRender);
  const shown = qShown();
  qFilterCount($("#npFilterN"), qFilteredHtml(queue, i, npFilterText(), () => "", shown), shown ? shown.length : queue.length);
}
qFilterWire($("#qFilter"), $("#qList"), () => renderQueue());
qFilterWire($("#npFilter"), $("#npNext"), () => renderNowPlaying());
function qPlayNext(k) {
  const [t] = S.pl.queue.splice(k, 1);
  shiftMarks(k, -1);
  if (k < S.pl.i) S.pl.i--;
  S.pl.queue.splice(S.pl.i + 1, 0, t);
  shiftMarks(S.pl.i + 1, 1);
  toast(`“${t.title}” plays next`);
  queueChanged();
}
function qRemove(k) {
  const t = S.pl.queue[k];
  S.pl.queue.splice(k, 1);
  shiftMarks(k, -1);
  if (S.pl.orig) S.pl.orig = S.pl.orig.filter((o) => o !== t);
  if (k < S.pl.i) S.pl.i--;
  queueChanged();
}
// A song taken out of the queue by its key, from somewhere else: whoever added it in a party
// took it back (party.py sends the remote's "remove"). Only one that hasn't played: the song
// playing and the ones before it stay, so nobody can reach into what's already happened.
function removeKey(key) {
  const k = S.pl.queue.findIndex((t, n) => n > S.pl.i && t && String(t.ratingKey) === String(key));
  if (k < 0) return false;
  qRemove(k);
  return true;
}
// Where song t is in the queue now, expected at k: there, else the nearest place it's at (the same song object can be
// in the queue more than once: Repeat all, More Often), or -1 if it's gone
// (In the Android app the queue is the app's own, and every time it says what's in it - after each song, when it
// fills - the songs here are new objects (native.js ppeNative): none is ever "the same" then, and the menu's Play
// Next and Remove From Queue did nothing once a song had changed. There it's the nearest place with that song.)
function qFind(t, k) {
  const q = S.pl.queue;
  if (q[k] === t) return k;
  let best = -1;
  const nearest = (is) => { for (let n = 0; n < q.length; n++) if (is(q[n]) && (best < 0 || Math.abs(n - k) < Math.abs(best - k))) best = n; };
  nearest((x) => x === t);
  if (best < 0 && !fillsHere() && t?.ratingKey != null) nearest((x) => x && String(x.ratingKey) === String(t.ratingKey));
  return best;
}
function queueClick(ev) {
  const rm = ev.target.closest("button[data-rm]");   // (another player's queue: a song's ⋮)
  if (rm) { const t = window.ppeRemote?.upNextTrack(+rm.dataset.rm); if (t) popMenu(rm, playingItems(t)); return; }
  const rj = ev.target.closest("li[data-rj]");       // (another player's queue: play that one there)
  if (rj) return window.ppeRemote?.control("jump", +rj.dataset.rj);
  const m = ev.target.closest("button[data-qm]");
  if (m) {
    const k = +m.dataset.qm, t = S.pl.queue[k], cuts = qCuts; if (!t) return;
    // the queue's own (play it next, take it out), then what the player's ⋮ has. Each acts on the song the menu
    // was opened on, found again when chosen: a refill may have cut songs off the front meanwhile, and the
    // position it had would be its neighbour's then (audit 2026-11-27 L21). Gone from the queue: nothing done.
    const at = () => qFind(t, k - (qCuts - cuts));
    return popMenu(m, [k > S.pl.i + 1 && ["Play Next", () => { const n = at(); if (n > S.pl.i + 1) qPlayNext(n); }],
      k !== S.pl.i && ["Remove From Queue", () => { const n = at(); if (n >= 0 && n !== S.pl.i) qRemove(n); }],
      ...playingItems(t)]);
  }
  const n = ev.target.closest("button[data-qn]");
  if (n) return qPlayNext(+n.dataset.qn);
  const x = ev.target.closest("button[data-qx]");
  if (x) return qRemove(+x.dataset.qx);
  const li = ev.target.closest("li[data-q]"); if (!li) return;
  const k = +li.dataset.q;
  if (k === S.pl.i) return togglePlay();
  countPlay(D, true);
  S.pl.i = k; loadCurrent();
}
$("#qRecent").onclick = () => recentQueuesDialog();
// The same from Now Playing, beside Up Next / Lyrics: the only way to it while another player
// is being controlled (its play queue panel is this player's own, and away)
$("#npRecent").onclick = () => recentQueuesDialog();
function npRecentBtn() { $("#npRecent").hidden = npTab !== "next"; $("#npFilterBox").hidden = npTab !== "next"; }
$("#qList").onclick = queueClick;
$("#npNext").onclick = queueClick;
$("#qClear").onclick = () => {
  keptSay("cleared", "Cleared what was up next");
  const keep = S.pl.queue.slice(0, S.pl.i + 1);
  if (S.pl.orig) S.pl.orig = S.pl.orig.filter((o) => keep.includes(o));
  S.pl.queue = keep;
  Object.assign(S.pl, { base: [], fill: { order: [], k: 0 }, passAt: [], radioAt: null, ords: [null] });   // (nothing put back in: queuefill.js)
  queueChanged();
};

// ---------------------------------------------------------------- now playing screen
// opens on Up next each time; Lyrics is a tap away while it's open
let npTab = "next";
try { localStorage.removeItem("ppe.npTab"); } catch {}  // the tab used to be remembered
const lyricsCache = new Map();
// A tap that opens or closes Now Playing: done on the touch itself, with the browser's own mouse events after it
// stopped (2026-11-12). On the iPhone, a tap leaves an unseen pointer where it landed; when what it landed on then
// disappears (the player bar under Now Playing, Now Playing's ▾ as it closes), Safari kept re-checking under it
// with every change on the page (150 ms at a time, the visualiser stuttering) until the next tap moved it. With
// no mouse events, no pointer. (A swipe: the swipes' own; a mouse: the click)
function tapOnly(el, fn) {
  let t0 = null;
  el.addEventListener("touchstart", (ev) => { const p = ev.touches[0]; t0 = ev.touches.length === 1 ? { x: p.clientX, y: p.clientY, at: ev.timeStamp } : null; }, { passive: true });
  el.addEventListener("touchend", (ev) => {
    const s = t0, p = ev.changedTouches[0]; t0 = null;
    if (!s || !p || Math.hypot(p.clientX - s.x, p.clientY - s.y) > 10 || ev.timeStamp - s.at > 600) return;
    if (ev.cancelable) ev.preventDefault();
    fn();
  }, { passive: false });
  el.addEventListener("touchcancel", () => { t0 = null; });
  el.addEventListener("click", () => fn());
}
// The same for every plain tap on the iPhone (2026-11-12: a tap on a playlist or a song, its row then redrawn, had the
// app lagging and the visualiser stuttering too): the tap's mouse events stopped, its click sent here instead, so no
// pointer is left behind. Not for typing, pickers, sliders, videos (theirs stay the browser's own), a finger that
// moved or held, a tap that stops a scroll (the browser sends no click then either), or anything already handled.
// (localStorage ppe.nativeTaps = 1: off, the browser's own taps everywhere)
if (APPLE) (() => {
  let off = false; try { off = localStorage.getItem("ppe.nativeTaps") === "1"; } catch {}
  if (off) return;
  let t0 = null, scrolled = 0;
  document.addEventListener("scroll", () => { scrolled = performance.now(); }, { capture: true, passive: true });
  document.addEventListener("touchstart", (ev) => {
    const p = ev.touches[0];
    t0 = ev.touches.length === 1 && performance.now() - scrolled > 150 ? { x: p.clientX, y: p.clientY, at: ev.timeStamp, el: ev.target } : null;
  }, { capture: true, passive: true });
  document.addEventListener("touchcancel", () => { t0 = null; }, { capture: true, passive: true });
  document.addEventListener("touchend", (ev) => {
    const s = t0, p = ev.changedTouches[0]; t0 = null;
    if (!s || !p || ev.defaultPrevented || !ev.cancelable || ev.touches.length) return;
    if (Math.hypot(p.clientX - s.x, p.clientY - s.y) > 10 || ev.timeStamp - s.at > 600) return;
    const el = s.el instanceof Element ? s.el : s.el?.parentElement;
    if (!el || !el.isConnected || el.closest("input, textarea, select, option, label, video, audio, iframe, [contenteditable]:not([contenteditable=false])")) return;
    ev.preventDefault();
    if (document.activeElement && document.activeElement !== document.body && !document.activeElement.contains(el)) document.activeElement.blur?.();   // (a field typed in: let go, as a tap elsewhere would)
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true, view: window, detail: 1,
      clientX: p.clientX, clientY: p.clientY, screenX: p.screenX, screenY: p.screenY }));
  }, { passive: false });
})();
for (const el of [$("#pArt"), $("#pMeta")]) tapOnly(el, () => openNowPlaying());
tapOnly($("#npClose"), () => closeNowPlaying());
function openNowPlaying() {
  if (remoteOn()) return ppeRemote.openNp();
  if (!curTrack()) return;
  npTab = "next";
  npRecentBtn();
  $("#np").hidden = false;
  npCover();
  if (!$("#queue").hidden) qFilterClearPanel();
  $("#queue").hidden = true; $("#pQueue").classList.remove("on");
  renderNowPlaying();
  renderPlayState();                               // (its ▶/❚❚ may still be another player's, controlled before)
  onTime();
}
let npScrolls = [];
// Now Playing over the page (style.css: the page under it isn't drawn meanwhile); where its lists were scrolled to, kept
function npCover() {
  if (!document.body.classList.contains("np-open"))
    npScrolls = [...document.querySelectorAll(".layout, .layout *")].filter((e) => e.scrollTop || e.scrollLeft).map((e) => [e, e.scrollTop, e.scrollLeft]);
  document.body.classList.add("np-open");
}
function closeNowPlaying() {
  if (!$("#np").hidden) npFilterClear();           // (while it's still laid out, so its place can be put back)
  $("#np").hidden = true; document.body.classList.remove("np-open");
  for (const [e, top, left] of npScrolls) if (e.isConnected) { e.scrollTop = top; e.scrollLeft = left; }
  npScrolls = [];
}
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !$("#np").hidden && !$("#dlg").open) closeNowPlaying(); });
// Swipes (touch screens): up on the player bar opens Now Playing, down on Now Playing (scrolled
// to its top) puts it away; the window follows the finger, and a flick does it too
(() => {
  const np = $("#np");
  let g = null;   // the swipe: {x0, y0, opening, on (dragging), v (px/ms), ly, lt}
  const H = () => np.offsetHeight || innerHeight;
  const set = (y, anim) => {
    np.style.transition = anim ? "transform .22s ease-out" : "none";
    np.style.transform = y ? `translateY(${y}px)` : "";
  };
  const scrolled = (el) => {
    for (; el && el !== document.body; el = el.parentElement) { if (el.scrollTop > 0) return true; if (el === np) break; }
    return false;
  };
  // The play queue panel sits inside the player bar, so a touch in it used to count as a swipe
  // up on the bar: the panel's own buttons (Recent Queues, Clear Up Next) did nothing on a phone,
  // because the swipe took the tap and opened Now Playing instead (2026-11-17). Not a swipe.
  function start(ev, opening) {
    g = null;
    if (ev.touches.length !== 1 || ev.target.closest("input, select, textarea, #queue")) return;
    if (!opening && (np.hidden || scrolled(ev.target))) return;
    const p = ev.touches[0];
    g = { x0: p.clientX, y0: p.clientY, opening, on: false, v: 0, ly: p.clientY, lt: ev.timeStamp };
  }
  function move(ev) {
    if (!g) return;
    const p = ev.touches[0], dx = p.clientX - g.x0, dy = p.clientY - g.y0;
    if (!g.on) {
      if (Math.abs(dy) < 12 && Math.abs(dx) < 12) return;
      if (Math.abs(dx) > Math.abs(dy) || (g.opening ? dy > 0 : dy < 0)) { g = null; return; }   // (a scroll, not this)
      g.on = true;
      if (g.opening) { set(H()); openNowPlaying(); if (np.hidden) { set(0); g = null; return; } }
    }
    if (ev.cancelable) ev.preventDefault();
    const dt = ev.timeStamp - g.lt;
    if (dt > 0) { g.v = (p.clientY - g.ly) / dt; g.ly = p.clientY; g.lt = ev.timeStamp; }
    set(Math.max(0, g.opening ? H() + dy : dy));
  }
  function end() {
    const d = g; g = null;
    if (!d?.on) return;
    const y = new DOMMatrix(getComputedStyle(np).transform).m42;
    const shut = d.v > 0.5 || (d.v > -0.3 && y > H() * (d.opening ? 0.75 : 0.25));
    set(shut ? H() : 0, true);
    setTimeout(() => { if (g) return; if (shut) closeNowPlaying(); set(0); }, 240);
  }
  for (const bar of [$("#player"), $("#rbar")]) {
    bar.addEventListener("touchstart", (ev) => start(ev, true), { passive: true });
    bar.addEventListener("touchmove", move, { passive: false });
  }
  np.addEventListener("touchstart", (ev) => start(ev, false), { passive: true });
  np.addEventListener("touchmove", move, { passive: false });
  for (const el of [$("#player"), $("#rbar"), np]) { el.addEventListener("touchend", end); el.addEventListener("touchcancel", end); }
})();
$("#npTabs").onclick = (ev) => {
  const b = ev.target.closest("button[data-np]"); if (!b) return;
  npTab = b.dataset.np;
  npRecentBtn();
  renderNowPlaying();
};
// the Lyrics tab: "Read Along" while a book plays (its read-along text is what it shows)
function npLyricsTab(t) {
  const b = $('#npTabs [data-np="lyrics"]');
  // (a book's parts are "abs-…": another player's track, in the remote view, is only that)
  if (b) b.textContent = isBook(t) || String(t?.ratingKey || "").startsWith("abs-") ? "Read Along" : "Lyrics";
}
function renderNowPlaying() {
  if ($("#np").hidden) return;
  if (remoteOn()) return ppeRemote.renderNp();
  const t = curTrack(); if (!t) return closeNowPlaying();
  setArt($("#npArt"), t, 480);
  if (typeof atmosTag === "function" && !isTidal(t) && t.atmos) $("#npTitle").innerHTML = atmosTag(t) + esc(t.title); else $("#npTitle").textContent = t.title;
  $("#npArtist").textContent = t.artist; $("#npArtist").dataset.artist = t.artistKey || "";
  $("#npAlbum").textContent = t.album; $("#npAlbum").dataset.album = t.albumKey || "";
  $("#npFrom").innerHTML = srcTag(t) + (S.pl.from ? fromHtml("Playing from") : "");
  npAddPlSync();
  for (const b of $("#npTabs").children) b.classList.toggle("on", b.dataset.np === npTab);
  npLyricsTab(t);
  $("#npLyrics").hidden = npTab !== "lyrics";
  $("#npNext").hidden = npTab !== "next";
  renderNpInfo();
  npVolShow();
  MV.sync();
  if (npTab === "lyrics") renderLyrics(t);
  else npNextRender();
}
async function renderNpInfo() {
  const t = curTrack(); if (!t || $("#np").hidden || remoteOn()) return;
  // (the deck's copy, else asked for: in the Android app the deck never has one, and here it
  // may have given up waiting for Plex)
  const info = (D.t === t && D.info) || await infoFor(t);
  const kept = await Offline.quality(t.ratingKey);
  // (downloaded: one you downloaded, playing from the device; the app always plays its file. Kept ahead isn't: that's Streaming)
  const dl = isBook(t) ? null : window.StormAmpApp || D.t !== t ? Offline.has(t.ratingKey) : !!D.blob && await Offline.fromDownload(t.ratingKey);
  if (curTrack() !== t) return;
  $("#npRate").hidden = isTidal(t) || isBook(t) || isLocal(t);   // (Tidal songs, books and the phone's aren't Plex's to rate)
  if (isLent(t)) { $("#npInfo").innerHTML = `<span class="np-q" title="Playing a song lent by your phone">From Your Phone</span> ${esc(t.year ? String(t.year) : "")}`; return; }
  if (isLocal(t)) { $("#npInfo").innerHTML = `<span class="np-q dl" title="${lmWords("Playing the file on this phone")}">${lmWords("On This Phone")}</span> ${esc(t.year ? String(t.year) : "")}`; return; }
  if (isBook(t)) {
    const n = S.pl.queue.filter((x) => x.book === t.book).length;
    $("#npInfo").textContent = ["Audiobook", n > 1 ? `part ${S.pl.queue.filter((x) => x.book === t.book).indexOf(t) + 1} of ${n}` : ""].filter(Boolean).join(" · ");
    return;
  }
  renderStars(info?.rating);
  freshInfo(t).then((u) => u && curTrack() === t && renderNpInfo());
  const lv = PS.level === "off" ? "" : D.t === t ? ` · levelled ${(20 * Math.log10(D.level)).toFixed(1)} dB` : "";
  const q = qualityText(info, kept), how = dl ? "Downloaded" : "Streaming";   // (with the format: where it's playing from; no play count)
  const qt = q ? `${q.text} · ${how}` : how, qtt = (q ? q.title + ". " : "") + (dl ? "Playing the copy you downloaded, from this device" : "Playing from the server");
  $("#npInfo").innerHTML = `<span class="np-q${dl ? " dl" : ""}" title="${esc(qtt)}">${esc(qt)}</span> ` + esc([t.year, lv.replace(/^ · /, "")].filter(Boolean).join(" · "));
}
// The file's quality, as Plexamp shows it: "FLAC 24-bit 96 kHz" (lossless), "MP3 320 kbps"; with
// "→ MP3" when what plays is Plex's MP3 of it (a kept MP3 copy, or streaming MP3 for sure:
// in the app, "MP3 only on mobile data" depends on the phone's connection, which the page can't tell)
function qualityText(info, kept) {
  const codec = info?.codec; if (!codec) return null;
  const name = { pcm: "WAV", aac: "AAC", alac: "ALAC", vorbis: "OGG", opus: "OPUS", eac3: "E-AC-3" }[codec] || codec.toUpperCase();
  const lossless = /^(flac|alac|pcm|wav|aiff|ape|wavpack|dsd)/i.test(codec);
  const khz = info.samplingRate ? `${+(info.samplingRate / 1000).toFixed(1)} kHz` : "";
  const text = lossless ? [name, info.bitDepth && `${info.bitDepth}-bit`, khz].filter(Boolean).join(" ")
    : [name, info.bitrate && `${info.bitrate} kbps`].filter(Boolean).join(" ");
  const conv = kept ? kept !== "original" : window.StormAmpApp ? PS.stream !== "original" && !PS.streamMobile : smallStream();
  const kb = kept ? (kept === "mp3" ? "320" : kept) : PS.stream;
  const same = codec === "mp3" && +kb >= (info.bitrate || 0);   // (an MP3 file at no more than that: no change worth showing)
  return { text: text + (conv && !same ? ` → MP3 ${kb}` : ""),
    title: conv && !same ? `The file is ${text}; playing Plex's MP3 of it, at about ${kb} kbps` : `The file: ${text}` };
}
function renderStars(rating) {
  const stars = (rating || 0) / 2;
  $("#npRate").dataset.rating = rating || 0;   // (what a click compares with: what's shown)
  $("#npRate").innerHTML =[1, 2, 3, 4, 5].map((n) => `<button class="ghost star ${stars >= n ? "on" : stars >= n - 0.5 ? "half" : ""}" data-star="${n}" aria-label="${n} star${n > 1 ? "s" : ""}" title="${n} star${n > 1 ? "s" : ""}${stars === n ? " (click again to clear)" : ""}">★</button>`).join("");
}
$("#npRate").onclick = async (ev) => {
  const b = ev.target.closest("button[data-star]"); if (!b) return;
  const t = curTrack(); if (!t) return;
  if (S.offline) return toast("Ratings need a connection to Plex");
  if (isTidal(t)) return toast("Tidal songs can't be rated: they're not in Plex");
  if (isLent(t)) return toast("Songs from your phone can't be rated: they're not in Plex");
  if (isLocal(t)) return toast(lmWords("Songs on the phone can't be rated: they're not in Plex"));
  if (isBook(t)) return;
  const n = +b.dataset.star;
  const shown = +$("#npRate").dataset.rating || 0;
  const rating = shown === n * 2 ? -1 : n * 2;   // clicking the current rating clears it
  renderStars(rating < 0 ? null : rating);       // (at once; put back if Plex says no)
  try {
    await api("/api/rate", { ratingKey: t.ratingKey, rating });
    const info = await infoFor(t);
    const upd = { ...(info || {}), rating: rating < 0 ? null : rating };
    infoCache.set(t.ratingKey, Promise.resolve(upd));
    infoAt.set(t.ratingKey, Date.now());
    if (D.t === t) D.info = upd;
    t.rating = upd.rating;
    Offline.noteInfo(t.ratingKey, { rating: upd.rating });
    if (curTrack() === t) renderStars(upd.rating);
  } catch (e) {
    if (curTrack() === t) renderStars(shown);
    toast("Couldn't save the rating: " + e.message);
  }
};
// artist / album links go to the library browser
$("#npArtist").onclick = $("#npAlbum").onclick = (ev) => {
  ev.preventDefault();
  const a = ev.currentTarget;
  if (S.offline || !(a.dataset.artist || a.dataset.album)) return;
  closeNowPlaying();
  showInLibrary(a.dataset.album ? { view: "album", key: a.dataset.album, label: a.textContent } : { view: "artist", key: a.dataset.artist, label: a.textContent });
};

// ---- lyrics: timed (LRC) lines follow the music and can be clicked to jump there
let lyr = null, lyrLine = -1, lyrUserScroll = 0;
async function renderLyrics(t) {
  const box = $("#npLyrics");
  // (a book with no text when last looked: looked at again when the tab's opened, at most every 20 s, so text
  // made since shows without changing track)
  if (lyr?.rk === t.ratingKey && !(lyrBook(t) && !lyr.data && Date.now() - lyr.at > 20000)) return;
  lyr = { rk: t.ratingKey, data: null, t, at: Date.now() }; lyrLine = -1;
  clearTimeout(lyrWaitTimer);
  const bookId = lyrBook(t);
  box.innerHTML = `<p class="muted">${bookId ? "Loading…" : "Loading lyrics…"}</p>`;
  let data = null;
  try {
    if (bookId) {                                      // a book's read-along text (readalong.py), if it's been made
      if (!lyricsCache.get(t.ratingKey) && !S.offline) {
        const r = await api(raTextUrl(t.ratingKey)).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
        if (r) lyricsCache.set(t.ratingKey, r);       // (not kept when there's none: it may be made meanwhile)
      }
    } else if (!lyricsCache.has(t.ratingKey)) {
      const stored = await Offline.lyrics(t.ratingKey);
      const info = stored === undefined ? await infoFor(t) : null;
      lyricsCache.set(t.ratingKey, stored !== undefined ? stored : !info?.lyrics || S.offline ? null : await api(lyricsUrl(t.ratingKey, info)));
    }
    data = lyricsCache.get(t.ratingKey);
  } catch { data = null; }
  if (lyr?.rk !== t.ratingKey) return;
  lyr.data = data;
  const from = esc(data?.from || "Plex");
  if (!data && bookId) {
    box.innerHTML = `<p class="muted">No read-along text for this book yet.</p><p class="muted small">It can be made on the book's page (by whoever runs this StormAmp).</p>`;
    lyrWait(t, bookId, -1);
  }
  else if (!data) {
    const can = !S.offline && /^\d+$/.test(t.ratingKey);
    const gone = can && await lyrIsOff(t);              // (Remove Lyrics was used on it: the ways back)
    if (lyr?.rk !== t.ratingKey) return;
    box.innerHTML = `<p class="muted">${gone ? "Lyrics were removed for this song." : "No lyrics for this track."}</p>`;
    if (gone) lyrAgainBtns(t, box, { removed: true });
    else if (can) lyrFindBtn(t, box);
  }
  else if (data.timed) box.innerHTML = data.lines.map((l, k) => `<p class="lyr${l.p ? " lyr-p" : ""}${l.h ? " lyr-h" : ""}${l.w ? " lyr-w" : ""}" data-l="${k}" data-t="${l.t}"${l.w ? ` title="Read aloud, but not in the ebook: Whisper's words"` : ""}>${esc(l.text) || "♪"}</p>`).join("") +
    (data.book ? raSource(data) : `<p class="muted small lyr-src">Lyrics from ${from}</p>`);
  else box.innerHTML = `<div class="lyr-plain">${esc(data.text)}</div><p class="muted small lyr-src">Lyrics from ${from} (not timed)</p>`;
  if (data && !data.book && !S.offline && /^\d+$/.test(t.ratingKey)) lyrAgainBtns(t, box, data);
  if (data?.book && data.ebookState === "making") raLater(t);
  syncLyrics(remoteOn() ? ppeRemote.pos() : position());
}
// A book's read-along text: in its ebook's words when it has an EPUB that matches the narration
// (readalong.py, ebooktext.py), or Whisper's, as chosen here (kept on this device)
const raWords = () => { try { return localStorage.getItem("ppe.raWords") || "ebook"; } catch { return "ebook"; } };
const raTextUrl = (rk) => `/api/books/text/${rk}${raWords() === "whisper" ? "?w=whisper" : ""}`;
function raSource(d) {
  const pct = d.matched != null ? `${Math.floor(d.matched * 100)}%` : "";
  const flip = (to, label) => `<button type="button" class="link-btn" data-rawords="${to}">${label}</button>`;
  if (d.ebook) return `<p class="muted small lyr-src">Read-along text in the ebook's words, timed by Whisper's transcript (${pct} of the narration matched). ${flip("whisper", "Show Whisper's words")}</p>`;
  const why = d.ebookState === "ok" ? ` ${flip("ebook", "Show the ebook's words")}`
    : d.ebookState === "making" ? " Lining it up with the ebook…"
    : d.ebookState === "poor" ? ` (The ebook didn't match the narration well enough, ${pct}: another edition?)` : "";
  return `<p class="muted small lyr-src">Read-along text, made by Whisper from the narration (names can come out spelt wrong).${why}</p>`;
}
// (being lined up with its ebook: shown in its words once that's done)
let raLaterTimer = 0;
function raLater(t, tries = 0) {
  clearTimeout(raLaterTimer);
  raLaterTimer = setTimeout(async () => {
    if (lyr?.rk !== t.ratingKey || tries > 12) return;
    const r = await api(raTextUrl(t.ratingKey)).catch(() => null);
    if (lyr?.rk !== t.ratingKey || !r) return;
    if (r.ebookState === "making") return raLater(t, tries + 1);
    lyricsCache.set(t.ratingKey, r); lyr = null; renderLyrics(t);
  }, 5000);
}
function raSetWords(to) {
  try { localStorage.setItem("ppe.raWords", to); } catch {}
  for (const k of [...lyricsCache.keys()]) if (String(k).startsWith("abs-")) lyricsCache.delete(k);
  const t = lyr?.t;
  if (t) { lyr = null; renderLyrics(t); }
  if (typeof booksShown === "function" && booksShown() && S.bk.page === "book") bkReadFill(S.bk.id);
}
document.addEventListener("click", (ev) => { const b = ev.target.closest("[data-rawords]"); if (b) { ev.stopPropagation(); raSetWords(b.dataset.rawords); } }, true);
// A book's file (this player's, or another's in the remote view: just its "abs-<ino>-<book>")
const lyrBook = (t) => t?.book || (String(t?.ratingKey || "").match(/^abs-\d+-([\w-]+)$/) || [])[1] || null;
// No text yet for this file: while its book's text is being made (or waits its turn), look
// again every 15 s, and show it once this file's is done
let lyrWaitTimer = 0;
function lyrWait(t, bookId, had) {
  clearTimeout(lyrWaitTimer);
  lyrWaitTimer = setTimeout(async () => {
    if (lyr?.rk !== t.ratingKey || lyr.data) return;            // (another file on, or it's shown)
    if (document.hidden || S.offline) return lyrWait(t, bookId, had);
    let st;
    try { st = await api(`/api/books/readalong/${encodeURIComponent(bookId)}`); } catch { return lyrWait(t, bookId, had); }
    if (lyr?.rk !== t.ratingKey) return;
    const going = st.state === "making" || st.state === "queued";
    if (st.done !== had && st.done > 0) {                       // (a file's text is done: maybe this one's)
      const r = await api(raTextUrl(t.ratingKey)).catch(() => null);
      if (lyr?.rk !== t.ratingKey) return;
      if (r) { lyricsCache.set(t.ratingKey, r); lyr = null; return renderLyrics(t); }
    }
    if (going) lyrWait(t, bookId, st.done);
  }, 15000);
}
// Lyrics shown, but wrong (another song's, out of step...): "Find New Lyrics" looks online for
// others (the next best match each time; lyricsfind.py), kept on the server instead, for everyone.
// Ones picked over Plex's own: "Use Plex's Lyrics" goes back.
// "Remove Lyrics" takes them off the song, for everyone (nothing in Plex or the file is touched), and a search
// never brings the same ones back. A song they were removed from offers "Put Lyrics Back" (the same ones) and
// "Look For Lyrics Again" (others, online).
const lyrOff = new Map();      // tracks whose lyrics were removed (true) or are back (false), as last heard here
async function lyrIsOff(t) {
  const rk = t.ratingKey;
  if (lyrOff.has(rk)) return lyrOff.get(rk);
  // (a download's kept info is as it was when saved: asked live for those)
  const kept = await Offline.lyrics(rk).catch(() => undefined);
  const info = await (kept !== undefined ? liveInfo(rk) : infoFor(t)).catch(() => null);
  if (info) lyrOff.set(rk, !!info.lyricsOff);
  return !!info?.lyricsOff;
}
function lyrAgainBtns(t, box, data) {
  const row = document.createElement("p"); row.className = "lyr-again";
  const say = document.createElement("p"); say.className = "muted small";
  const btn = (label, title, body) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "ghost small"; b.textContent = label; b.title = title;
    b.onclick = async () => {
      for (const x of row.querySelectorAll("button")) x.disabled = true;
      b.textContent = body.again ? "Searching…" : body.remove ? "Removing…" : body.back ? "Putting Back…" : "Switching…"; say.textContent = "";
      try {
        const got = await api(`/api/lyrics/${t.ratingKey}/find`, body);
        lyrOff.set(t.ratingKey, !!got?.removed);
        lyrNew(t, got && (got.timed !== undefined) ? got : null);
      } catch (e) {
        for (const x of row.querySelectorAll("button")) x.disabled = false;
        b.textContent = label;
        say.textContent = e.status === 404 ? "No other lyrics found online for this song." : e.message;
      }
    };
    row.append(b);
  };
  if (data.removed) {
    btn("Put Lyrics Back", "Show the lyrics this song had before they were removed", { back: true });
    btn("Look For Lyrics Again", "Look online for other lyrics for this song (never the ones removed)", { again: true });
    return box.append(row, say);
  }
  btn("Find New Lyrics", "Look online for other lyrics for this song, in place of these (for everyone)", { again: true });
  if (data.plexToo) btn("Use Plex's Lyrics", "Go back to the lyrics Plex has for this song", { plex: true });
  btn("Remove Lyrics", "Wrong lyrics? Take them off this song, for everyone. They can be put back.", { remove: true });
  box.append(row, say);
}
// (new lyrics for a track: shown, and kept with its download)
function lyrNew(t, data) {
  lyricsCache.set(t.ratingKey, data); infoCache.delete(t.ratingKey);
  Offline.setLyrics(t.ratingKey, data);           // (when it is kept: else nothing)
  if (lyr?.rk === t.ratingKey) { lyr = null; renderLyrics(t); }
}
// a song Plex has no lyrics for: look online (lyricsfind.py); what's found is kept on the server
function lyrFindBtn(t, box) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "lyr-find"; b.textContent = "Find Lyrics Online";
  const say = document.createElement("p"); say.className = "muted small";
  box.append(b, say);
  b.onclick = async () => {
    b.disabled = true; b.textContent = "Searching…"; say.textContent = "";
    try {
      lyrNew(t, await api(`/api/lyrics/${t.ratingKey}/find`, {}));
    } catch (e) {
      b.disabled = false; b.textContent = "Find Lyrics Online";
      say.textContent = e.status === 404 ? "None found online for this song." : e.message;
    }
  };
}
function syncLyrics(at) {
  const t = remoteOn() ? ppeRemote.track() : curTrack();
  if (!lyr?.data?.timed || $("#np").hidden || npTab !== "lyrics" || lyr.rk !== t?.ratingKey) return;
  // a music video that isn't the song's recording (mv.js found no part of the song in it): no line is "now"
  if (!remoteOn() && mvOwn?.untimed?.()) {
    if (lyrLine !== -2) { $("#npLyrics").querySelector(".lyr.now")?.classList.remove("now"); lyrLine = -2; }
    return;
  }
  const lines = lyr.data.lines;
  let k = -1;
  for (let j = 0; j < lines.length && lines[j].t <= at + 0.25; j++) k = j;
  if (k === lyrLine) return;
  const box = $("#npLyrics");
  box.querySelector(".lyr.now")?.classList.remove("now");
  lyrLine = k;
  const p = box.querySelector(`.lyr[data-l="${k}"]`);
  if (!p) return;
  p.classList.add("now");
  if (Date.now() - lyrUserScroll > 4000) lyricsFollow(box, p);   // (unless you're reading ahead)
}
// The line sung now to the middle of the lyrics (2026-11-23): only the lyrics' own box scrolls, and only while
// it's on screen (half of it, at least). scrollIntoView scrolled everything around it too, so with the Lyrics
// tab open but Now Playing scrolled up to the cover, the screen kept jumping down to the lyrics.
const lyricsOnScreen = (box) => {
  const r = box.getBoundingClientRect(), h = window.innerHeight || document.documentElement.clientHeight;
  const seen = Math.min(r.bottom, h) - Math.max(r.top, 0);
  return r.height > 0 && seen >= Math.min(r.height, h) / 2;
};
function lyricsFollow(box, p) {
  if (!lyricsOnScreen(box)) return;
  const br = box.getBoundingClientRect(), pr = p.getBoundingClientRect();
  const top = box.scrollTop + (pr.top - br.top) - (box.clientHeight - pr.height) / 2;
  box.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}
$("#npLyrics").addEventListener("wheel", () => (lyrUserScroll = Date.now()), { passive: true });
$("#npLyrics").addEventListener("touchmove", () => (lyrUserScroll = Date.now()), { passive: true });
$("#npLyrics").onclick = (ev) => {
  const p = ev.target.closest(".lyr[data-t]"); if (!p) return;
  lyrUserScroll = 0;
  const from = hereNow(remoteOn());
  noteJump(from, from && from.off + +p.dataset.t);
  if (remoteOn()) ppeRemote.control("seek", +p.dataset.t); else seekTo(+p.dataset.t);
};

// ---------------------------------------------------------------- settings dialog
// the accent colours to pick from (the first: StormAmp's own)
const ACCENTS = [["#e5a00d", "Amber"], ["#ff6b1a", "Orange"], ["#e5394b", "Red"], ["#ec4f9a", "Pink"],
  ["#a066ff", "Purple"], ["#4c7dff", "Blue"], ["#1fb5d6", "Cyan"], ["#1fb58f", "Teal"], ["#5cb83c", "Green"], ["#c9b31a", "Gold"]];
const accName = (c) => (!c ? "Amber (StormAmp's own)" : ACCENTS.find((a) => a[0] === c)?.[1] || `Your own · ${c}`);
$("#npSettings").onclick = $("#btnSettings").onclick = () => playerSettings();

// The accent colour picker (from Settings, and back to it): the colours to pick from, and any
// colour of your own (a shade square, the hue, or its #hex; on a computer, a colour picked off
// the screen), starting from the colour you have now. The whole app takes it as you pick, and
// the preview shows it in the light theme and the dark (each nudged till it stands out); Save
// keeps it (for you, on every device), Cancel puts back what you had. Use It On (28 Dec 2026): Same On All Apps
// (the usual: all their apps but those with their own), or only one kind of app, this one or another (the
// TVs have no picker of their own); the colour shown is the one that app has now.
async function accentDialog() {
  const own = ACCENTS[0][0], here = Accent.kind();
  let where = Accent.own() ? here : "";                     // ("": all their apps)
  let pick = Accent.get();                                  // (null: StormAmp's own)
  const rgbOf = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
  const toHsv = (c) => {
    const [r, g, b] = rgbOf(c), mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
    let h = 0;
    if (d) h = 60 * (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
    return [h, mx ? d / mx : 0, mx];
  };
  const fromHsv = (h, s, v) => "#" + [5, 3, 1].map((n) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, "0");
  }).join("");
  let [h, s, v] = toHsv(pick || own);
  const pv = (theme) => `<div class="acc-pv acc-pv-${theme}"><b class="acc-pv-h">${theme === "light" ? "Light" : "Dark"}</b>
      <div class="acc-pv-li on"><span class="acc-pv-eq"><i></i><i></i><i></i></span><span>Now playing</span></div>
      <div class="acc-pv-li sel">Selected</div>
      <div class="acc-pv-bar"><i></i></div>
      <div class="acc-pv-ctl"><span class="acc-pv-btn">Play</span><span class="acc-pv-tog"></span><span class="acc-pv-link">Back</span></div></div>`;
  const ONLY = { android: "Only The Android App", iphone: "Only iPhone And iPad", windows: "Only The Windows App", linux: "Only The Linux App", browser: "Only Web Browsers", tv: "Only TVs" };
  const EVERY = { android: "The Android app on every phone you sign in on", iphone: "Every iPhone and iPad you sign in on",
    windows: "The Windows app on every PC you sign in on", linux: "The Linux app on every computer you sign in on", browser: "Every web browser you sign in on" };
  const whereOpts = [["", "Same On All Apps"], [here, `Only This App (${Accent.name(here)})`],
    ...Accent.kinds().filter((k) => k !== here).map((k) => [k, ONLY[k] || `Only ${Accent.name(k)}`])];
  const body = await dialog("Accent colour", `<div class="acc-dlg">
    <div class="acc-whererow"><label for="accWhere">Use It On</label>
      <select id="accWhere">${whereOpts.map(([k, n]) => `<option value="${k}"${k === where ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></div>
    <p class="small muted acc-wherenote" id="accWhereNote"></p>
    <div class="acc-pvs">${pv("light")}${pv("dark")}</div>
    <p class="acc-name"><span class="acc-chip"></span><b id="accName"></b></p>
    <div class="acc-sws">${ACCENTS.map(([c, n], i) => `<button type="button" class="acc-sw" data-c="${c}" style="background:${c}" title="${n}${i ? "" : " (StormAmp's own)"}" aria-label="${n}"></button>`).join("")}
      <button type="button" class="acc-sw acc-mine" hidden title="Your own" aria-label="Your own"></button></div>
    <h4 class="set-h">Your own</h4>
    <div class="acc-own">
      <div class="acc-sv" tabindex="0" role="slider" aria-label="Shade: arrows for lighter, darker, more or less colour"><i></i></div>
      <input type="range" class="acc-hue" min="0" max="359" step="1" aria-label="Hue">
      <div class="acc-hexrow"><label>#<input class="acc-hex" maxlength="7" spellcheck="false" autocomplete="off" aria-label="Hex colour"></label>
        ${window.EyeDropper ? `<button type="button" class="acc-eye">Pick from the Screen</button>` : ""}
        <button type="button" class="acc-def ghost">StormAmp's Own</button></div>
    </div></div>`, {
    ok: "Save",
    check: (b) => b.querySelector(".acc-hex")?.classList.contains("bad")
      ? "That isn't a colour: six of 0-9 and a-f, like e8a317 (or three, like fa0)." : "",
    onOpen: (b) => {
      const sv = b.querySelector(".acc-sv"), dot = sv.firstElementChild, hue = b.querySelector(".acc-hue"), hex = b.querySelector(".acc-hex");
      const mine = b.querySelector(".acc-mine");
      const note = b.querySelector("#accWhereNote");
      const show = (from) => {
        const c = pick || own, L = Accent.look(pick);
        Accent.show(!where || where === here ? pick : Accent.forKind(here));   // (another kind's: not on this one)
        const others = Object.keys(Accent.apps()).filter((k) => k !== here).map(Accent.name);
        note.textContent = !where ? (others.length ? `Apps with a colour of their own keep it: ${others.join(", ")}.` : "") + (Accent.own() ? " This app takes it again too." : "")
          : where === here ? `${EVERY[here]}, not your other apps.`
            : `${Accent.name(where)} only. This app stays as it is.`;
        for (const t of ["light", "dark"]) {
          const x = L[t];
          b.querySelector(`.acc-pv-${t}`).style.cssText = `--pa:${x.accent};--pi:${x.ink};--pso:${x.soft};--psel:${x.sel}`;
        }
        const preset = ACCENTS.some((a) => a[0] === c);
        for (const el of b.querySelectorAll(".acc-sw[data-c]")) el.classList.toggle("on", el.dataset.c === c);
        mine.hidden = preset; mine.classList.toggle("on", !preset); mine.style.background = c;
        b.querySelector("#accName").textContent = accName(pick);
        for (const el of b.querySelectorAll(".acc-chip")) el.style.background = c;
        sv.style.setProperty("--h", h);
        dot.style.left = `${s * 100}%`; dot.style.top = `${(1 - v) * 100}%`; dot.style.background = c;
        sv.setAttribute("aria-valuetext", c);
        if (from !== "hue") hue.value = Math.round(h) % 360;
        if (from !== "hex") hex.value = c.slice(1);
      };
      const take = (c) => (pick = c === own ? null : c);
      b.querySelector("#accWhere").onchange = (ev) => {     // (the colour that one has now)
        where = ev.target.value;
        pick = where ? Accent.forKind(where) : Accent.all();
        [h, s, v] = toHsv(pick || own);
        show();
      };
      const setHex = (c, from) => {                        // (a colour: the square and hue follow)
        take(c);
        const [h2, s2, v2] = toHsv(c);
        if (s2 > 0 && v2 > 0) h = h2;                       // (greys and black keep the hue they had)
        if (v2 > 0) s = s2;
        v = v2;
        show(from);
      };
      const setHsv = (from) => { take(fromHsv(h, s, v)); show(from); };
      b.querySelector(".acc-sws").onclick = (ev) => {
        const el = ev.target.closest(".acc-sw[data-c]");
        if (el) setHex(el.dataset.c);
      };
      b.querySelector(".acc-def").onclick = () => setHex(own);
      hue.oninput = () => { h = +hue.value; setHsv("hue"); };
      const at = (ev) => {
        const r = sv.getBoundingClientRect();
        s = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
        v = Math.min(1, Math.max(0, 1 - (ev.clientY - r.top) / r.height));
        setHsv();
      };
      sv.onpointerdown = (ev) => { ev.preventDefault(); sv.setPointerCapture(ev.pointerId); sv.focus(); at(ev); };
      sv.onpointermove = (ev) => { if (sv.hasPointerCapture(ev.pointerId)) at(ev); };
      sv.onkeydown = (ev) => {
        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[ev.key];
        if (!d) return;
        ev.preventDefault();
        const st = ev.shiftKey ? 0.1 : 0.02;
        s = Math.min(1, Math.max(0, s + d[0] * st)); v = Math.min(1, Math.max(0, v + d[1] * st));
        setHsv();
      };
      hex.oninput = () => {
        let t = hex.value.trim().replace(/^#/, "").toLowerCase();
        if (/^[0-9a-f]{3}$/.test(t)) t = t.replace(/./g, "$&$&");
        hex.classList.toggle("bad", !/^[0-9a-f]{6}$/.test(t));
        if (/^[0-9a-f]{6}$/.test(t)) setHex("#" + t, "hex");
      };
      // (left as typed, marked, when it isn't a colour: never put back over what was typed - 23 Dec 2026)
      hex.onblur = () => { const t = hex.value.trim().replace(/^#/, "").toLowerCase(); if (!t) { hex.classList.remove("bad"); hex.value = (pick || own).slice(1); } };
      hex.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); hex.blur(); } };
      const eye = b.querySelector(".acc-eye");
      if (eye) eye.onclick = async () => {
        try { const r = await new window.EyeDropper().open(); if (/^#[0-9a-f]{6}$/i.test(r.sRGBHex)) setHex(r.sRGBHex.toLowerCase()); } catch { /* (Esc) */ }
      };
      show();
    },
  });
  const changed = !where ? pick !== Accent.all() || Accent.own() : !(where in Accent.apps()) || pick !== Accent.forKind(where);
  if (body && changed) Accent.save(pick, where || undefined).catch((e) => toast(`Your accent colour couldn't be saved: ${e.message}`));
  Accent.show(Accent.get());                                // (Cancel, or no change: as it was)
  setTimeout(playerSettings);                               // (back where it was opened from)
}
// Settings › Tabs: the header's mode tabs, moved up and down, and each shown or hidden (those this person has)
async function tabsDialog() {
  const box = $("#modeSwitch");
  // (the ones this person has: as the page shows them with none hidden)
  const hid = [...box.querySelectorAll(":scope > .tab-off")];
  hid.forEach((b) => b.classList.remove("tab-off"));
  const has = new Set([...box.children].filter((b) => getComputedStyle(b).display !== "none").map((b) => b.dataset.app));
  hid.forEach((b) => b.classList.add("tab-off"));
  const shown = (k) => has.has(k);
  const name = (k) => box.querySelector(`:scope > [data-app="${k}"]`)?.getAttribute("aria-label") || k;
  let order = Tabs.get().filter(shown);
  let off = new Set(Tabs.off().filter(shown));
  const list = () => order.map((k, i) => `<li class="tabs-row${off.has(k) ? " tabs-hid" : ""}" data-k="${k}"><span class="tabs-n">${i + 1}</span><span class="tabs-name">${esc(name(k))}</span>` +
    `<label class="tabs-show"><input type="checkbox" data-show aria-label="Show ${esc(name(k))}" ${off.has(k) ? "" : "checked"}> Show</label>` +
    `<button type="button" class="ghost icon" data-mv="-1" aria-label="Move ${esc(name(k))} up" title="Move up" ${i ? "" : "disabled"}>↑</button>` +
    `<button type="button" class="ghost icon" data-mv="1" aria-label="Move ${esc(name(k))} down" title="Move down" ${i < order.length - 1 ? "" : "disabled"}>↓</button></li>`).join("");
  const body = await dialog("Tabs", `<p class="muted small">The header's tabs, first on the left; untick one to hide it. Yours: on every device you sign in on.</p>
    <ol class="tabs-list" id="tabsList">${list()}</ol>
    <p><button type="button" class="link-btn" id="tabsReset">Show All in the Usual Order</button></p>`, {
    ok: "Save",
    onOpen: (b) => {
      b.onchange = (ev) => {
        const cb = ev.target.closest("[data-show]");
        if (!cb) return;
        const k = cb.closest("[data-k]").dataset.k;
        if (!cb.checked && order.filter((x) => !off.has(x)).length <= 1) { cb.checked = true; return toast("Keep at least one tab showing"); }
        cb.checked ? off.delete(k) : off.add(k);
        cb.closest("li").classList.toggle("tabs-hid", !cb.checked);
      };
      b.onclick = (ev) => {
        const mv = ev.target.closest("[data-mv]");
        let key = null;
        if (ev.target.closest("#tabsReset")) { order = TABS.filter(shown); off = new Set(); }
        else if (mv) {
          key = mv.closest("[data-k]").dataset.k;
          const i = order.indexOf(key), j = i + +mv.dataset.mv;
          if (j < 0 || j >= order.length) return;
          [order[i], order[j]] = [order[j], order[i]];
        } else return;
        b.querySelector("#tabsList").innerHTML = list();
        // (the same button again, to keep moving it with the keyboard)
        const again = key && b.querySelector(`[data-k="${key}"] [data-mv="${mv.dataset.mv}"]`);
        if (again && !again.disabled) again.focus();
      };
    },
  });
  if (body) {
    // (tabs this person doesn't have keep their places among the others, after)
    const full = [...order, ...Tabs.get().filter((k) => !order.includes(k))];
    // (hidden ones this person doesn't have just now stay hidden)
    const offAll = [...off, ...Tabs.off().filter((k) => !shown(k))];
    Tabs.set(full, true).then(() => Tabs.setOff(offAll, true)).catch((e) => toast(`Your tabs couldn't be saved: ${e.message}`));
  }
  setTimeout(playerSettings);                               // (back where it was opened from)
}

// Settings › Playlist Sections (and the button by the Filter box): the sections of the playlist
// list on the left — Pinned, Playlists, Smart, Shared With Me, On Tidal and the rest — moved up
// and down, and each shown or hidden. Theirs, on every device they sign in on (app.js Groups).
// Only the sections this person has are listed; any others keep their place and stay as they are.
async function plSectionsDialog() {
  // the sections this person could see: the ones drawn now, plus the ones that come and go with
  // what's in them (empty just now, or hidden, so drawing nothing)
  const here = new Set([...$("#plList").querySelectorAll("[data-group]")].map((g) => g.dataset.group));
  const mine = new Set(["pinned", "plex", "smart", "shared", "albums", ...extKeys(),
    ...(window.lmPlGroup ? ["phone"] : [])]);
  const has = (k) => here.has(k) || mine.has(k) || Groups.hidden(k);
  const name = (k) => PL_GROUP_NAMES[k] || k;
  let order = Groups.full().filter(has);
  let off = new Set(Groups.off().filter(has));
  const list = () => order.map((k, i) => `<li class="tabs-row${off.has(k) ? " tabs-hid" : ""}" data-k="${k}"><span class="tabs-n">${i + 1}</span><span class="tabs-name">${esc(name(k))}</span>` +
    `<label class="tabs-show"><input type="checkbox" data-show aria-label="Show ${esc(name(k))}" ${off.has(k) ? "" : "checked"}> Show</label>` +
    `<button type="button" class="ghost icon" data-mv="-1" aria-label="Move ${esc(name(k))} up" title="Move up" ${i ? "" : "disabled"}>↑</button>` +
    `<button type="button" class="ghost icon" data-mv="1" aria-label="Move ${esc(name(k))} down" title="Move down" ${i < order.length - 1 ? "" : "disabled"}>↓</button></li>`).join("");
  const body = await dialog("Playlist Sections", `<p class="muted small">The sections of your playlist list, first at the top; untick one to hide it. Nothing is deleted — come back here to bring it back. Yours: on every device you sign in on.</p>
    <ol class="tabs-list" id="plSecList">${order.length ? list() : `<li class="muted small">No sections to arrange yet.</li>`}</ol>
    <p><button type="button" class="link-btn" id="plSecReset">Show All in the Usual Order</button></p>`, {
    ok: "Save",
    onOpen: (b) => {
      b.onchange = (ev) => {
        const cb = ev.target.closest("[data-show]");
        if (!cb) return;
        const k = cb.closest("[data-k]").dataset.k;
        cb.checked ? off.delete(k) : off.add(k);
        cb.closest("li").classList.toggle("tabs-hid", !cb.checked);
      };
      b.onclick = (ev) => {
        const mv = ev.target.closest("[data-mv]");
        let key = null;
        if (ev.target.closest("#plSecReset")) { order = PL_GROUPS.filter(has); off = new Set(); }
        else if (mv) {
          key = mv.closest("[data-k]").dataset.k;
          const i = order.indexOf(key), j = i + +mv.dataset.mv;
          if (j < 0 || j >= order.length) return;
          [order[i], order[j]] = [order[j], order[i]];
        } else return;
        b.querySelector("#plSecList").innerHTML = list();
        // (the same button again, to keep moving it with the keyboard)
        const again = key && b.querySelector(`[data-k="${key}"] [data-mv="${mv.dataset.mv}"]`);
        if (again && !again.disabled) again.focus();
      };
    },
  });
  if (body) {
    // (sections this person doesn't have just now keep their places among the others, after, and
    // stay hidden if they were: a service switched off and on again comes back as it was)
    const full = [...order, ...Groups.full().filter((k) => !order.includes(k))];
    const offAll = [...off, ...Groups.off().filter((k) => !has(k))];
    Groups.set(full.join() === PL_GROUPS.join() ? [] : full, offAll)
      .catch((e) => toast(`Your playlist sections couldn't be saved: ${e.message}`));
  }
  if (dlgFrom?.back) setTimeout(playerSettings);             // (opened from Settings: back there)
}
window.plSectionsDialog = plSectionsDialog;

// Settings › Self-Hosted Services (the owner): each of the services StormAmp works with that run
// on your own machines, its address (http:// or https:// from a drop-down: one typed or pasted
// into the box goes into the drop-down, and a port after the name into the port box, app.js urlBox) and key, saved and
// checked one at a time (POST /api/services). port: its usual one, said under its name.
const SELF_HOSTED = [
  { id: "tidarr", name: "Tidarr", key: "API key", keyHint: "In Tidarr: Settings", addr: "192.168.1.20", port: "8484",
    desc: "Your Tidal downloader: songs from your Tidal playlists that aren't in your library, and music videos." },
  { id: "audiobookshelf", name: "Audiobookshelf", addr: "192.168.1.20", port: "13378",
    desc: "Books: your audiobooks and ebooks. Each person signs in with their own account; another server means everyone signs in again." },
  { id: "transcriber", name: "Read-along transcriber", key: "Key", keyHint: "The file \"key\" in its folder", addr: "192.168.1.20", port: "9300",
    desc: "Makes audiobooks' read-along text (the transcriber folder), on a computer with an NVIDIA graphics card." },
  { id: "libation", name: "Libation helper", key: "Key", keyHint: "The file helper-key/key", addr: "192.168.1.30", port: "9310",
    desc: "Downloads people's Audible books into your audiobooks folder, beside Libation (the libation-helper folder)." },
];
async function servicesDialog() {
  const card = (s) => `<div class="set-card svc" data-svc="${s.id}">
      <div class="svc-head"><b>${esc(s.name)}</b><span class="svc-st muted small">Checking…</span></div>
      <small class="muted">${esc(s.desc)} Usual port: ${s.port}.</small>
      <div class="svc-line"><select class="svc-sch" aria-label="${esc(s.name)}: http or https"><option>http://</option><option>https://</option></select>
        <input class="svc-url" data-urlbox="1" placeholder="${esc(s.addr)}" aria-label="${esc(s.name)}: address" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url">${urlPortBox("", "", s.name, s.port)}</div>
      ${s.key ? `<div class="svc-line"><input class="svc-key" type="password" placeholder="${esc(s.keyHint)}" aria-label="${esc(s.name)}: ${esc(s.key)}" autocomplete="off" spellcheck="false"></div>` : ""}
      <p class="svc-warn small bad" hidden></p>
      <div class="svc-btns"><button type="button" class="primary svc-save">Save</button><button type="button" class="danger-ghost svc-forget" hidden>Disconnect</button></div>
      <p class="svc-msg small" hidden></p>
    </div>`;
  await dialog("Self-Hosted Services", `<p class="muted small">Where StormAmp finds the services that run on your own machines. Each is checked as it's saved. Leave the port empty for an address that has none (like https://books.example.com).</p>
    <div class="svc-list">${SELF_HOSTED.map(card).join("")}</div>`, {
    ok: "", cancel: "Close",
    onOpen: (b) => {
      // (saved: the boxes as saved. The first look, up to 15 s: not over anything already typed meanwhile)
      const show = (el, st, saved) => {
        const s = SELF_HOSTED.find((x) => x.id === el.dataset.svc);
        const url = el.querySelector(".svc-url"), key = el.querySelector(".svc-key");
        const typed = !saved && el.dataset.typed;
        if (st.url && !typed) urlBoxSet(url, st.url);
        if (key && !typed) key.value = "";
        if (key) key.placeholder = st.hasKey ? "Saved (paste a new one to change it)" : s.keyHint;
        if (saved) delete el.dataset.typed;
        const tag = el.querySelector(".svc-st");
        tag.className = `svc-st small ${st.ok ? "good" : st.url ? "bad" : "muted"}`;
        tag.textContent = st.ok ? `Connected${st.version ? ` · ${st.version}` : st.model ? ` · ${st.model}` : ""}` : st.url ? (st.error || "Not answering") : "Not set up";
        el.querySelector(".svc-forget").hidden = !st.url;
        warn(el, st.warning);
      };
      // (the server's warning for this one, under its address: plain http:// to somewhere outside the home network,
      // its key crossing the internet readable. The server has said so in /api/services since the audit's L12, and
      // nothing here showed it: the review of 27 Nov.)
      const warn = (el, w) => {
        const p = el.querySelector(".svc-warn");
        w = typeof w === "string" ? w.trim() : "";
        p.hidden = !w;
        p.textContent = w ? `Warning: ${w}${/[.!?]$/.test(w) ? "" : "."}` : "";
      };
      const say = (el, msg, bad) => { const m = el.querySelector(".svc-msg"); m.hidden = !msg; m.textContent = msg || ""; m.classList.toggle("bad", !!bad); };
      // (an http:// or https:// typed or pasted into the box: into the drop-down - app.js, for every data-urlbox)
      b.addEventListener("input", (ev) => { const el = ev.target.closest(".svc"); if (el) el.dataset.typed = "1"; });
      api("/api/services").then((all) => {
        b.querySelectorAll(".svc").forEach((el) => show(el, all[el.dataset.svc] || {}));
      }).catch((e) => b.querySelectorAll(".svc-st").forEach((t) => { t.textContent = e.message; t.className = "svc-st small bad"; }));
      const after = (id, st) => {                     // (the rest of the app, as each one's own set-up does)
        if (id === "tidarr" && S.server) {
          S.server.tidarr = !!st.hasKey;
          Object.assign(S.can || {}, { tidalSearch: !!st.hasKey, tidalPlay: !!st.hasKey, tidalDownload: !!st.hasKey, tidalAtmos: !!st.hasKey });
        }
      };
      b.addEventListener("click", async (ev) => {
        const btn = ev.target.closest(".svc-save, .svc-forget");
        if (!btn) return;
        const el = btn.closest(".svc"), id = el.dataset.svc, s = SELF_HOSTED.find((x) => x.id === id);
        const forget = btn.classList.contains("svc-forget");
        const whole = urlBoxValue(el.querySelector(".svc-url"));   // (its drop-down, box and port box, as one address)
        if (!forget && !whole) return say(el, "Type its address.", true);
        if (forget && !btn.dataset.armed) {          // (a second click to be sure: one dialog at a time here)
          btn.dataset.armed = "1"; btn.textContent = "Click Again to Disconnect";
          say(el, id === "audiobookshelf" ? "Everyone signed in to Books is signed out of it." : "Its address and key are forgotten.");
          setTimeout(() => { delete btn.dataset.armed; btn.textContent = "Disconnect"; }, 5000);
          return;
        }
        if (forget) { delete btn.dataset.armed; btn.textContent = "Disconnect"; }
        const body = forget ? { service: id, forget: true }
          : { service: id, url: whole, key: el.querySelector(".svc-key")?.value.trim() || "" };
        btn.disabled = true; say(el, forget ? "Disconnecting…" : "Checking…");
        try {
          const st = await api("/api/services", body);
          show(el, st, true); after(id, st);
          say(el, forget ? "Disconnected." : "Saved ✓");
          // (the answer to a save doesn't say whether the new address is one to warn about; the list does)
          if (!forget && !("warning" in st)) api("/api/services").then((all) => warn(el, all[id]?.warning)).catch(() => {});
        } catch (e) { say(el, e.message, true); }
        btn.disabled = false;
      });
    },
  });
}

// ---------------------------------------------------------------- Show On Discord (the Windows app)
// Discord lets a program on the same PC set what the person is "Listening to". It has no way for a
// server or a phone to do it, so this is the Windows app's own, and it only ever shows on the Discord
// signed in on this PC. The name Discord shows is the person's own Discord application's, which is why
// they have to make one (it is free, and takes a couple of minutes).
function discordWords(d) {
  if (!d.hasApp) return "Show what you're playing on your Discord profile, as Spotify does. Needs a free Discord application of your own: Set Up\u2026 says how.";
  if (!d.on) return "Off. Turn it on to show what you're playing on your Discord profile.";
  if (d.state === "error") return `<span class="bad">${esc(d.problem || "Discord wouldn't take that Application ID.")}</span>`;
  if (d.state === "on") return "On: your Discord profile shows what you're playing here.";
  return "On, but Discord isn't running on this PC. It starts showing as soon as Discord is open.";
}

async function discordDialog() {
  const A = window.StormAmpPC;
  let d = {};
  try { d = JSON.parse(A.discordStatus()); } catch {}
  const body = await dialog("Show On Discord", `<p class="muted small">Your Discord profile can show what you're playing here, the way it does for Spotify \u2014 the song, who it's by, the cover and a progress bar. It shows only while this app and Discord are both open on this PC, and only on the Discord signed in here.</p>
    <p class="muted small">Discord doesn't let anything but its own partners borrow the Spotify name, so what it shows is the name of a Discord application of your own. Making one is free:</p>
    <ol class="muted small dsc-steps">
      <li>Open <b>discord.com/developers/applications</b> and sign in.</li>
      <li><b>New Application</b>, and name it <b>StormAmp</b> \u2014 whatever you call it is what Discord shows after &ldquo;Listening to&rdquo;.</li>
      <li>On <b>General Information</b>, copy the <b>Application ID</b> (a long number) and paste it below.</li>
    </ol>
    <div class="set-row"><span class="set-text"><b>Application ID</b><small>Just the number. Never your Discord password or a token \u2014 StormAmp never asks for those.</small></span>
      <input type="text" id="dscId" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="e.g. 1234567890123456789" value="${esc(d.appId || "")}" style="min-width:15rem">
    </div>
    <p class="muted small">In Discord: <b>User Settings \u203a Activity Privacy</b>, and <b>Share your detected activities with others</b> has to be on.</p>
    <p class="muted small">Covers for songs in your library are looked up by name in Apple's public music search, because Discord has to be able to fetch the picture itself and your own StormAmp isn't open to the internet. The artist, album and title of what's playing go to Apple while this is on, and nothing else. Songs from Tidal, Spotify and YouTube Music use the cover those already provide.</p>`,
    { ok: "Save",
      // (said in the window, the ID left as typed to put right: 23 Dec 2026)
      check: (b) => { const v = (b.querySelector("#dscId").value || "").trim();
        return v && !/^\d{15,25}$/.test(v) ? "An Application ID is a long number \u2014 copy it from the Discord Developer Portal." : ""; } });
  if (!body) return;
  const id = (body.querySelector("#dscId").value || "").trim();
  A.setDiscord(id ? (d.on || !d.hasApp) : false, id);   // (the first ID pasted turns it on; cleared turns it off)
  toast(id ? "Saved. Your Discord shows what you play here." : "Show On Discord is off", 5000);
}

async function playerSettings() {
  dlgFrom = null;   // (Settings itself never has "‹ Settings")
  const est = await Offline.usage();
  const oldDl = Offline.other();     // (downloads from the Plex server used before: offline.js forServer)
  // (a web browser can't download (offline.js `can`, 2026-11-20): no Download quality; Remove All Downloads only
  // while it still has some from before, saying how much; an iPhone in a Safari tab is told how to get them)
  const canDl = Offline.can, nDl = Offline.all(), someDl = !!(nDl.tracks || nDl.lists || nDl.books);
  const app = !!window.StormAmpApp;
  const PCA = window.StormAmpPC;   // (the Windows app: its own settings, 2026-11-13)
  let pcs = null;
  try { pcs = PCA ? JSON.parse(PCA.pcSettings()) : null; } catch {}
  let dsc = null;   // Show On Discord (the Windows app only)
  try { dsc = PCA?.discord?.() ? JSON.parse(PCA.discordStatus()) : null; } catch {}
  // a row: title and a line of explanation on the left, its control on the right; `keys`: more words Search finds
  // it by (what's inside it, other spellings)
  const row = (title, desc, control, tag = "div", keys = "") =>
    `<${tag} class="set-row"${keys ? ` data-k="${esc(keys)}"` : ""}><span class="set-text"><b>${title}</b>${desc ? `<small>${desc}</small>` : ""}</span>${control}</${tag}>`;
  // (one that needs StormAmp itself: greyed out in offline mode, 2026-11-13)
  const net = (...a) => row(...a).replace('class="set-row"', 'class="set-row needs-net"');
  const signedIn = !$("#btnLogout").hidden;
  const sw = (id, on) => `<input type="checkbox" class="switch" id="${id}" ${on ? "checked" : ""}>`;
  const quality = (id) => `<select id="${id}"><option value="original">Original</option>${MP3_KBPS.map((k) =>
    `<option value="${k}">MP3 ${k} kbps${k === "320" ? " (best)" : k === "96" ? " (least data)" : ""}</option>`).join("")}</select>`;
  const body = await dialog("Settings", `<div class="settings set-tabbed">
    <div class="set-find"><input type="search" id="dFind" placeholder="Search Settings" aria-label="Search Settings" autocomplete="off" spellcheck="false">
      <div class="set-tabs" id="dSetTabs" role="tablist" aria-label="Settings sections"></div></div>
    <p id="dFindNone" class="muted small" hidden>No settings match.</p>
    ${noServer() ? `<p class="notice small set-offnote">Offline: the settings greyed out need StormAmp, so they wait till it's back. Accent colour, tab order, visualisers and themes change as usual, and are saved to StormAmp once you're back online.</p>` : ""}
    ${window.ppeRemote?.setHtml?.(row) || ""}
    <h4 class="set-h">Playback</h4>
    <div class="set-card">
      ${row("Crossfade", `At off, tracks play back to back with no gap.${app ? " The Android app plays gapless; crossfade isn't in it yet." : ""}`,
        `<span class="set-xf"><input id="dXf" type="range" class="slider" min="0" max="12" step="1" value="${PS.crossfade}"><span id="dXfV"></span></span>`, "div", "fade gap gapless")}
      ${row("Keep playing", `Once a playlist's songs are all in the queue, the rest of it fills with more like them: by similar artists and what's played together.${app ? "" : " Not after audiobooks, or with Repeat on."}`, sw("dAutoplay", PS.autoplay !== false), "label", "autoplay radio endless")}
      ${row("Queue Size", `How many songs Up Next holds, still to come. It fills itself up again after every song: on Repeat, the list goes round again and never runs out. A list shorter than this shows each song once (one song on repeat: just that one). Only listed: Tracks Ahead says what's downloaded. ${QueueFill.MAX.least} to ${QueueFill.MAX.most.toLocaleString()}.`,
        `<input type="number" id="dQueueMax" class="set-num" min="${QueueFill.MAX.least}" max="${QueueFill.MAX.most}" step="50" value="${QueueFill.sizes(PS.queueMax, PS.queuePrev).max}">`, "label", "queue length limit up next 500 songs repeat refill")}
      ${row("Earlier Songs Kept", `How many songs already played stay in the queue, to go back to. Older ones drop off the front. ${QueueFill.PREV.least} to ${QueueFill.PREV.most}.`,
        `<input type="number" id="dQueuePrev" class="set-num" min="${QueueFill.PREV.least}" max="${QueueFill.PREV.most}" step="10" value="${QueueFill.sizes(PS.queueMax, PS.queuePrev).prev}">`, "label", "queue history back previous played 50")}
      ${row("Auto Archive Queues", "Before a queue is replaced, cleared or stopped, a copy goes to Archived Queues (in the play queue), to bring back later. Off: only the queues you archive with Archive Queue are kept. On this device.",
        sw("dAutoArchive", PS.autoArchive !== false), "label", "recent queues undo restore history save")}
      ${row("Keep albums together", "No crossfade between consecutive tracks of the same album, so live and continuous albums play straight through.", sw("dSmart", PS.smart), "label")}
      ${row("Loudness levelling", "Uses Plex's loudness analysis. Automatic levels by album when you play through one, by track otherwise. It only turns tracks down.",
        `<select id="dLevel"><option value="off">Off</option><option value="auto">Automatic</option><option value="track">Track</option><option value="album">Album</option></select>`, "div", "volume normalise normalize replaygain loud quiet")}
      ${row("Equaliser", eqHere() ? (eqActive() ? `On: ${esc(EQ_PRESETS.find(([id]) => id === PS.eq.preset)?.[1] || "your own")}.` : "Off.") + " Bass, treble and the rest, as you like them."
        : window.StormAmpApp ? "Update the app to have it." : "In the Android app, on a computer, or on an iPhone: this browser would stop the music when the screen's off.",
        `<button type="button" id="dEq" ${eqHere() ? "" : "disabled"}>Equaliser…</button>`, "div", "eq equalizer bass treble presets")}
      ${net("Report to Plex", `Shows on the Plex dashboard and in Tautulli as “${esc(deviceName())}”, and counts plays once a track is past halfway.`, sw("dReport", PS.report), "label", "tautulli scrobble history plex")}
    </div>
    <h4 class="set-h">Streaming and Downloads</h4>
    <div class="set-card">
      ${net("Streaming quality", `For tracks that aren't downloaded. Plex converts to MP3, as Plexamp does; a FLAC is about 1,000 kbps. Plex's MP3s vary with the music, so the size is a guide.${app ? " The first time, a track's MP3 can take a few seconds to start while Plex converts it." : ""}`,
        quality("dStream"), "div", "bitrate mp3 flac kbps")}
      ${net("MP3 only on mobile data", "On Wi-Fi the originals play.", sw("dStreamMobile", PS.streamMobile), "label")}
      ${net("Keep tracks ahead", "The next tracks of the queue are fetched while you're online, so music keeps going through a dead zone. Each is kept for the next 3 songs after it's played (in case you go back), then deleted.",
        `<select id="dAhead">${[0, 1, 2, 3, 5, 8, 10].map((n) => `<option value="${n}">${n ? `${n} track${n > 1 ? "s" : ""}` : "Off"}</option>`).join("")}</select>`)}
      ${net("Tracks ahead quality", "Same as streaming unless you pick one.", quality("dAheadQ").replace("<option", `<option value="stream">Same as Streaming</option><option`))}
      ${canDl ? net("Download quality", esc(est), quality("dQuality")) : ""}
      ${Offline.needsInstall ? row("Downloads", "To download music and books on this iPhone or iPad, add StormAmp to the Home Screen (Safari's Share button › Add to Home Screen) and open it from there.", "", "div", "offline install home screen") : ""}
      ${oldDl ? row("Old Downloads", `${plural(oldDl.tracks, "song")} on this device ${oldDl.tracks === 1 ? "was" : "were"} downloaded from the Plex server used before. ${oldDl.tracks === 1 ? "It's" : "They're"} set aside (${oldDl.tracks === 1 ? "it" : "they"} can't play from this server)${canDl ? `, and nothing new can be downloaded until ${oldDl.tracks === 1 ? "it's" : "they're"} removed` : ""}.`,
        `<button type="button" id="dOldDl">Remove Old Downloads</button>`, "div", "downloads offline server") : ""}
      ${canDl ? row("Remove All Downloads", "Deletes everything downloaded on this device: every song, playlist, album and book. Your library and playlists aren't touched, and anything can be downloaded again.",
        `<button type="button" id="dPurge" class="danger">Remove All Downloads</button>`, "div", "delete clear purge wipe offline storage space")
      : someDl ? row("Remove All Downloads", `Downloading is for the StormAmp apps now, not web browsers. What this browser downloaded before still plays, and can be removed: this deletes all of it (every song, playlist, album and book). Your library and playlists aren't touched. ${esc(est)}`,
        `<button type="button" id="dPurge" class="danger">Remove All Downloads</button>`, "div", "delete clear purge wipe offline storage space") : ""}
    </div>
    <h4 class="set-h">Look</h4>
    <div class="set-card">
      ${row("Accent colour", `Yours: the same on all your apps, unless one has its own.${Accent.own() ? ` This app (${esc(Accent.name(Accent.kind()))}) has its own.` : ""}`,
        `<button type="button" id="dAccent" class="acc-cur"><span class="acc-chip"></span>${esc(accName(Accent.get()))}</button>`, "div", "color colour theme per app exceptions own")}
      ${Object.keys(Accent.apps()).length ? `<div class="set-row acc-apps" data-k="color colour per app exceptions own"><span class="set-text"><b>Apps With Their Own Colour</b><small>Each keeps its colour when you change the one for all your apps (${esc(accName(Accent.all()))}).</small></span>
        <ul class="acc-applist">${Object.keys(Accent.apps()).map((k) => `<li><span class="acc-chip" style="background:${Accent.forKind(k) || ACCENTS[0][0]}"></span><span>${esc(Accent.name(k))}${k === Accent.kind() ? " (this app)" : ""} · ${esc(accName(Accent.forKind(k)))}</span>
          <button type="button" class="ghost acc-follow" data-k="${k}" title="Use the same colour as all your apps again">Match All Apps</button></li>`).join("")}</ul></div>` : ""}
      ${row("Tabs", "The order of Playlists, Library, Books and the rest in the header, and which of them show. Yours: on every device you sign in on.", `<button type="button" id="dTabs">Change…</button>`)}
      ${row("Playlist Sections", "The order of Pinned, Playlists, Smart, Shared With Me and the rest in your playlist list, and which of them show. Yours: on every device you sign in on.", `<button type="button" id="dPlSec">Change…</button>`, "div", "sections groups arrange reorder hide playlists list headings")}
      ${row("Visualisers", "Colours, motion, shapes, song titles and more. Also: right-click (or long-press) a visualiser.", `<button type="button" id="dViz">Open…</button>`, "div", "visualizer animation waves")}
      ${row("Themes", "Holidays, games and films, and bands: their colours, shapes and effects in the visualisers.", `<button type="button" id="dThemes">Open…</button>`)}
      ${!app && isTouch() ? row("Visualiser on this phone (experimental)", "It reads the song's copy on the phone (downloaded, or kept ahead), so the music still plays on the lock screen. A song that's streaming (the first one played, say) is fetched once more for it as a small MP3, about 1 MB a minute. It uses more battery while it shows.", sw("dVizPhone", PS.vizPhone), "label") : ""}
    </div>
    ${relSettings(net, sw)}
    ${signedIn ? `<h4 class="set-h">Devices</h4>
    <div class="set-card">
      ${net("Play On…", "Play on another of your players: a TV, a phone, another browser, or a Chromecast.",
        `<button type="button" id="dDevices">Choose…</button>`, "div", "cast chromecast tv speaker remote connect device elsewhere")}
      ${net("Set Up a TV", "Sign a TV in as you: type in the code StormAmp shows on it. No typing with the remote.",
        `<button type="button" id="dTvSetup">Set Up…</button>`, "div", "tv television samsung code qr pair")}
      ${/Windows NT/.test(navigator.userAgent) && !PCA ? net("Windows App", "StormAmp as an app of its own on this PC: plays from the tray, media keys, downloads to a folder you choose, your own music folders.",
        `<button type="button" id="dGetPc">Get…</button>`, "div", "install download desktop program")
        : linuxDesktop() && !PCA ? net("Linux App", "StormAmp as an app of its own on this computer: plays from the tray, media keys, downloads to a folder you choose, your own music folders.",
        `<button type="button" id="dGetPc">Get…</button>`, "div", "install download desktop program appimage deb arch") : ""}
      ${net("Watch App", "StormAmp on a Wear OS watch (Galaxy Watch 4 and later, Pixel Watch): controls the phone's StormAmp, and plays songs it keeps on the watch.",
        `<button type="button" id="dGetWatch">Get…</button>`, "div", "wear os galaxy pixel watch smartwatch install download")}
      ${S.user?.owner ? net("Android TV App", "Put StormAmp on an Android TV box from here, over the box's debugging: no computer or adb needed.",
        `<button type="button" id="dTvApp">Manage…</button>`, "div", "android tv box google tv shield chromecast fire tv install adb sideload developer mode debugging manage") : ""}
      ${S.user?.owner || S.can?.tvApp ? net("Samsung TV App", "Put StormAmp on your Samsung TVs and keep it up to date, signed with your own Samsung certificates: in the background, with no passwords to type each time. In the StormAmp app for Windows or Linux the certificates stay on that computer.",
        `<button type="button" id="dSamsungTv">Manage…</button>`, "div", "samsung tv tizen install update sign certificate developer mode") : ""}
    </div>` : ""}
    ${app ? `<h4 class="set-h">This App</h4>
    <div class="set-card">${row("StormAmp Server", srvInfo(), `<button type="button" id="dApp">Change…</button>`, "div", "server address home web url change")}
      ${window.StormAmpApp?.notifyPrefs ? row("Notifications", "Downloads, uploads, syncs and backups as they go, new releases and app updates: each can be turned off.", `<button type="button" id="dNotify">Choose…</button>`) : ""}
      ${row("Update on mobile data", "The app updates itself from StormAmp (about 7 MB each time). Off: updates wait for Wi-Fi.", sw("dUpdMobile", PS.updateMobile), "label")}
</div>
    ${window.StormAmpApp?.localMusic?.() || typeof window.StormAmpApp?.lendMode === "function" ? `<h4 class="set-h">Local Music</h4>
    <div class="set-card">
      ${window.StormAmpApp?.localMusic?.() ? row("Search Music on This Phone", "Library search shows songs stored on this phone too, marked Phone. They're found and played on the phone: nothing about them goes to StormAmp. Android asks first. The songs themselves are in Library › On This Phone.", sw("dLocalSearch", window.StormAmpApp.localSearch()), "label", "local music phone files on this phone offline device storage") : ""}
      ${lendSettings(row)}
    </div>` : ""}` : ""}
    ${pcs ? `<h4 class="set-h">This App</h4>
    <div class="set-card">
      ${row("Download Folder", `Where downloaded songs are kept on this PC: <span id="dPcDl">${esc(pcs.downloadFolder)}</span>`,
        `<span class="set-upd"><button type="button" id="dPcDlOpen">Open</button><button type="button" id="dPcDlChange">Change…</button></span>`, "div", "downloads location where folder drive")}
      ${row("Close to Tray", "The window's ✕ puts StormAmp in the tray, and the music plays on. Quit from the tray icon's menu.", sw("dPcTray", pcs.closeToTray), "label", "minimise minimize background close")}
      ${dsc ? row("Show On Discord", discordWords(dsc), `<span class="set-upd">${sw("dPcDiscord", dsc.on)}<button type="button" id="dPcDiscordSet">${dsc.hasApp ? "Change…" : "Set Up…"}</button></span>`,
        "div", "discord rich presence listening to status profile game activity") : ""}
      ${PCA.startWithWindows ? (pcOS() === "linux" ? row("Start When I Sign In", "StormAmp opens in the tray when you sign in to this computer, ready to play and to tell you when downloads finish.", sw("dPcStart", PCA.startWithWindows()), "label", "startup boot login launch automatically autostart")
        : row("Start with Windows", "StormAmp opens in the tray when you sign in to Windows, ready to play and to tell you when downloads finish.", sw("dPcStart", PCA.startWithWindows()), "label", "startup boot login launch automatically")) : ""}
      ${PCA.notifyPrefs ? row("Notifications", "Downloads, uploads, syncs and backups when they finish, new releases and app updates, while StormAmp's open (or in the tray): each can be turned off.", `<button type="button" id="dNotify">Choose…</button>`) : ""}
      ${row("StormAmp Server", `Where the app finds StormAmp: ${esc(pcs.server)}` + (pcs.homeServer
        ? `<br>Home Address: ${esc(pcs.homeServer)}, ${pcs.atHome ? "answering: the music comes straight from there now" : "not answering here: the music comes from the address above"}.`
        : "<br>No Home Address: add the server's address on your home network for the music to come straight from there while it answers."),
        `<button type="button" id="dPcServer">Change…</button>`, "div", "server address home local network lan ip url change")}
    </div>
    <h4 class="set-h">Local Music</h4>
    <div class="set-card">
      ${row("Music Folders", `For Library › On This PC: <span id="dPcMf">${pcs.musicFolders.length ? esc(pcs.musicFolders.map((f) => f.name).join(" · ")) : "none chosen yet"}</span>. Only these are read, and nothing about them goes to StormAmp.`,
        `<button type="button" id="dPcMusic">Choose…</button>`, "div", "local music on this pc library folder files")}
      ${row("Search Music on This PC", "Library search shows songs from your music folders too, marked PC. They're found and played here: nothing about them goes to StormAmp.", sw("dLocalSearch", PCA.localSearch()), "label", "local music pc files on this pc offline")}
    </div>` : ""}
    ${carSettings(row, sw)}
    ${diagSettings(row, sw)}
    ${signedIn ? `<h4 class="set-h">Account</h4>
    <div class="set-card">
      ${net("Signed-In Devices", "Where you're signed in to StormAmp, and signing out the ones you don't use.",
        `<button type="button" id="dSessions">Open…</button>`, "div", "sign out sessions phones browsers")}
      ${net("Profile PIN", "Asked for when someone else on a shared device (a TV, a tablet) switches to you. Off until you set one.",
        `<button type="button" id="dOwnerPin">Choose…</button>`, "div", "pin lock profile switch password owner")}
      ${S.can?.apikeys ? net("API Keys", "Let Home Assistant and other home apps see and control your players, and choose what plays.",
        `<button type="button" id="dKeys">Open…</button>`, "div", "home assistant token integration voice") : ""}
      ${net("Switch Person", "Someone else using this device: they sign in as themselves.",
        `<button type="button" id="dWho">Switch…</button>`, "div", "user account change profile")}
      ${net("Log Out", `Signed in as ${esc(S.user?.name || "you")}. Log out on this device.`,
        `<button type="button" id="dLogout" class="danger">Log Out</button>`, "div", "sign out logout")}
    </div>` : ""}
    <h4 class="set-h">About</h4>
    <div class="set-card">
      ${net("Guide", `How everything works${S.server ? " and how to set it up" : ""}: the README that comes with StormAmp, searchable.`, `<button type="button" id="dGuide">Open</button>`, "div", "help manual readme documentation wiki how")}
      ${net("What's New", "What's changed in StormAmp lately, newest first, in everyday words.", `<button type="button" id="dNews">Open</button>`, "div", "changelog changes new updates release notes history")}
      ${aboutRows(app, pcs, row, net)}</div>
    ${S.server ? `<h4 class="set-h" data-group="server">Library</h4>
    <div class="set-card" data-k="stormamp owner server">
      ${net("Plex Server", `${esc(S.server.name)} · ${esc(S.server.url)}${S.server.ok ? "" : `<br><span class="bad">${esc(S.server.error)}</span>`}`, `<button type="button" id="dServer">Change…</button>`)}
      ${document.body.classList.contains("is-owner") ? net("Music Libraries", "Which of Plex's music libraries StormAmp uses, if it has more than one.", `<button type="button" id="dMusicLibs">Choose…</button>`, "div", "section several multiple second library tick plex") : ""}
      ${net("Information Providers", "Where Edit Info's Look Up gets song, album and artist details besides Plex's own agents: MusicBrainz, Wikipedia, Tidal, TheAudioDB, Last.fm, Discogs.", `<button type="button" id="dInfoProv">Open…</button>`, "div", "metadata musicbrainz discogs lastfm last.fm theaudiodb wikipedia cover art edit info lookup agents")}
      ${net("Folders", "Editor snapshots, the Plex database, the network folder and where music videos go.", `<button type="button" id="dFolders">Open…</button>`, "div", "music videos network folder snapshots database")}
      ${document.body.classList.contains("is-owner") ? net("Duplicate songs", "Songs in the library more than once: the same artist, title, version and length. Looks only; tidy up in Plex.", `<button type="button" id="dDupes">Scan…</button>`) : ""}
      ${document.body.classList.contains("is-owner") ? net("Deleted Songs", "Songs you deleted from the library: put them back, or remove their files for good.", `<button type="button" id="dDeleted">Open…</button>`, "div", "delete remove trash bin recycle undo restore put back") : ""}
      ${document.body.classList.contains("is-owner") ? net("Genres", "The genres Plex has on your albums: see which albums have one, and take it off them.", `<button type="button" id="dGenres">Open…</button>`) : ""}
    </div>
    <h4 class="set-h" data-group="server">Services</h4>
    <div class="set-card" data-k="stormamp owner server music services">
      ${net("Tidal", "Copy playlists to Tidal and keep them in step.", `<button type="button" id="dTidal">Open</button>`)}
      ${net("YouTube Music", "Copy playlists to YouTube Music, and upload songs it doesn't have.", `<button type="button" id="dYtm">Open</button>`)}
      ${net("Tidarr", (S.server.tidarr ? "Connected: download songs from your Tidal playlists that aren't in your library." : "Your Tidal downloader: get songs from your Tidal playlists that aren't in your library.") +
        " Its page is under Services.", `<button type="button" id="dTidarr">Open…</button>`, "div", "tidarr tidal downloader download address api key find network")}
      ${net("YouTube Music Downloads", "Download songs from YouTube Music's search results with yt-dlp, into your music folder.",
        `<button type="button" id="dYtdl">${S.can?.ytmDownload ? "Change…" : "Set Up…"}</button>`, "div", "yt-dlp ytdlp youtube download deno opus")}
      ${document.body.classList.contains("is-owner") ? net("Pay Back on Tidal", "Songs you play from your library also play on Tidal at the same time, muted, on the StormAmp PC: so the artist is paid for songs you downloaded.",
        `<button type="button" id="dTidalPay">Open…</button>`, "div", "tidarr royalties artist paid streams stream count support") : ""}
      ${net("Self-Hosted Services", "Where Tidarr, Audiobookshelf, the read-along transcriber and the Libation helper are: their addresses and keys.", `<button type="button" id="dSvc">Open…</button>`, "div", "audiobookshelf libation whisper readalong address key")}
      ${document.body.classList.contains("is-owner") && window.StormPicsUI ? row("AI Helper", "An AI (OpenAI, Claude, Gemini or Ollama on your own PC) the server can ask for help: for now, suggesting Thunderstorm's strike points.", `<button type="button" id="dAiHelper">Open…</button>`, "div", "ai artificial intelligence chatgpt openai claude anthropic gemini google ollama api key llm") : ""}
      ${document.body.classList.contains("is-owner") ? net("Push Notifications", "The Firebase project the phone app's job notifications come through: set it up here.", `<button type="button" id="dPushSetup">Open…</button>`, "div", "firebase fcm google push notifications phone android set up service account google-services") : ""}
    </div>
    <h4 class="set-h" data-group="server">People</h4>
    <div class="set-card" data-k="stormamp owner server">
      ${net("People", "What the others who use StormAmp can do: Books and Audible, Tidal, playlist backups and API keys.", `<button type="button" id="dPeople">Open…</button>`, "div", "permissions users access allow")}
      ${net("Playlist Backups", "Each night, your playlists (and whoever's you allow) as CSV and M3U files: the ones Import offers.", `<button type="button" id="dPbk">Open…</button>`)}
      ${document.body.classList.contains("is-owner") ? net("Year Videos For Everyone", "On 1 December, everyone's year so far as a video, and a notification when it's ready.", `<button type="button" id="dYvAuto">Open…</button>`) : ""}
    </div>
    <h4 class="set-h" data-group="server">Server</h4>
    <div class="set-card" data-k="stormamp owner">
      ${net("Dashboard", "What's playing everywhere, the server's health, the library in numbers and who's been listening to what.", `<button type="button" id="dDash">Open</button>`)}
      ${net("Server Updates", `This is StormAmp ${esc(S.server?.version || "")}. New versions: whether and when they're fetched and installed.`, `<button type="button" id="dUpdates">Open…</button>`, "div", "update upgrade version release beta roll back")}
      ${document.body.classList.contains("is-owner") ? net("Move StormAmp", "To another folder on the same computer, or to a new computer with your settings, people and sign-ins.", `<button type="button" id="dMove">Open…</button>`, "div", "migrate new pc computer transfer data folder relocate drive backup restore") : ""}
      ${net("Restart", "Restart StormAmp's server on the PC: after updating it, or if something's stuck.", `<button type="button" id="dRestart">Restart…</button>`, "div", "reboot stuck")}
    </div>` : ""}
    <div id="dFindDeep"></div>
    ${setFoot()}</div>`, {
    ok: "Save",
    onOpen: (b) => {
      relRefresh(b);
      window.ppeRemote?.setWire?.(b);                           // (the controlled device's section: remote.js)
      // a window of its own, with "‹ Settings" to come back here (app.js dialog)
      // (only for the window that one opens: cleared once it's done, or if it found nothing to show)
      const sub = (open) => () => { $("#dlg").close(); setTimeout(async () => {
        dlgFrom = { back: playerSettings, until: Date.now() + 20000 };
        try { await open(); } finally { dlgFrom = null; }
      }); };
      b.querySelector("#dAccent").onclick = sub(accentDialog);
      for (const el of b.querySelectorAll(".acc-follow")) el.onclick = async () => {   // (that app takes the colour for all again)
        el.disabled = true;
        try { await Accent.follow(el.dataset.k); } catch (e) { toast(`That couldn't be saved: ${e.message}`); }
        playerSettings();
      };
      b.querySelector("#dEq").onclick = sub(eqDialog);
      b.querySelector("#dTabs").onclick = sub(tabsDialog);
      b.querySelector("#dPlSec").onclick = sub(plSectionsDialog);
      const ipb = b.querySelector("#dInfoProv");
      if (ipb) ipb.onclick = sub(() => window.EditInfo.providersDialog());
      const dsb = b.querySelector("#dPcDiscordSet");
      if (dsb) dsb.onclick = sub(discordDialog);
      if (noServer()) for (const r of b.querySelectorAll(".needs-net")) {
        r.classList.add("net-off");
        r.title = "Needs a connection to StormAmp";
        for (const c of r.querySelectorAll("button, input, select")) c.disabled = true;
      }
      b.querySelector("#dLevel").value = PS.level;
      b.querySelector("#dStream").value = PS.stream;
      if (b.querySelector("#dQuality")) b.querySelector("#dQuality").value = PS.quality;
      // (asked twice, 2026-11-20: it can be many gigabytes, and hours to get back)
      if (b.querySelector("#dPurge")) b.querySelector("#dPurge").onclick = sub(async () => {
        const n = Offline.all();
        if (!n.tracks && !n.lists && !n.books) return toast("Nothing is downloaded on this device");
        const what = [n.tracks ? plural(n.tracks, "song") : "", n.lists ? plural(n.lists, "playlist or album").replace("playlist or albums", "playlists and albums") : "",
                      n.books ? plural(n.books, "book") : ""].filter(Boolean).join(", ");
        if (!(await dialog("Remove All Downloads?", `<p>Everything downloaded on this device will be deleted: ${esc(what)}.</p>
          <p class="muted">Your library, playlists and books themselves aren't touched: only the copies kept on this device.</p>`, { ok: "Remove All" }))) return;
        if (!(await dialog("Are You Sure?", `<p>This can't be undone. ${canDl ? "To have them with no connection again, everything would need downloading again." : "They can't be downloaded again in this browser."}</p>`,
          { ok: "Yes, Remove Everything", cancel: "Keep Them" }))) return;
        try { await Offline.removeAll(); toast("All downloads removed", 6000); }
        catch (e) { toast(e.message, 7000); }
      });
      const od = b.querySelector("#dOldDl");
      if (od) od.onclick = async () => {
        if (!od.dataset.sure) { od.dataset.sure = "1"; od.textContent = "Remove Them?"; return; }   // (asked twice)
        od.disabled = true;
        await Offline.removeOther();
        od.closest(".set-row")?.remove();
        toast("Old downloads removed");
      };
      b.querySelector("#dAhead").value = PS.ahead;
      b.querySelector("#dAheadQ").value = PS.aheadQuality;
      const xf = b.querySelector("#dXf"), show = () => { b.querySelector("#dXfV").textContent = xf.value === "0" ? "Off" : `${xf.value} s`; fill(xf); };
      xf.oninput = show; show();
      const srv = b.querySelector("#dServer");
      if (srv) srv.onclick = () => { $("#dlg").close(); startSetup(); };
      if (pcs) {
        b.querySelector("#dPcDlOpen").onclick = () => PCA.openDownloadFolder();
        b.querySelector("#dPcDlChange").onclick = async () => {
          const r = await PCA.chooseDownloadFolder();
          if (r?.error) return toast(r.error, 6000);
          if (!r?.ok) return;
          b.querySelector("#dPcDl").textContent = r.path;
          toast(r.moved ? `Downloads moved to ${r.path} (${plural(r.moved, "file")}) ✓` : `Downloads go to ${r.path} now ✓`, 6000);
        };
        b.querySelector("#dPcMusic").onclick = () => { $("#dlg").close(); window.LocalUI?.folders(); };
        b.querySelector("#dPcServer").onclick = () => { $("#dlg").close(); PCA.changeServer(); };
      }
      const appBtn = b.querySelector("#dApp");
      if (appBtn) appBtn.onclick = () => { $("#dlg").close(); window.StormAmpApp.changeServer(); };
      if (b.querySelector("#dUpdInfo")) {
        try { updShow(JSON.parse(UPD().appUpdate())); } catch {}
        b.querySelector("#dUpdCheck").onclick = () => { updShow({ ...updLast, state: "checking" }); UPD().checkUpdate(); };
        b.querySelector("#dUpdNow").onclick = () => {
          if (updLast.state === "available") { updAsked = updLast.name; updWant = true; UPD().downloadUpdate(); }
          else UPD().installUpdate();
        };
      }
      const webUpd = b.querySelector("#dUpdWeb");                // (the pinned Check For Updates in a browser: setFoot)
      // (the owner's: Server Updates, already looking, as its Check Now does)
      if (webUpd) webUpd.onclick = S.server ? sub(() => { api("/api/server/update", { action: "check" }).catch(() => {}); return serverUpdatesDialog(); })
        : () => webUpdCheck(webUpd, b.querySelector("#dUpdFoot"));
      b.querySelector("#dViz").onclick = sub(vizSettings);
      b.querySelector("#dThemes").onclick = sub(vizThemes);
      const su = b.querySelector("#dUpdates");
      if (su) su.onclick = sub(serverUpdatesDialog);
      const mvb = b.querySelector("#dMove");
      if (mvb) mvb.onclick = sub(moveStormAmp);
      const rs = b.querySelector("#dRestart");
      if (rs) rs.onclick = sub(restartServer);
      const svc = b.querySelector("#dSvc");
      if (svc) svc.onclick = sub(servicesDialog);
      const mlib = b.querySelector("#dMusicLibs");
      if (mlib) mlib.onclick = sub(musicLibrariesDialog);
      const fold = b.querySelector("#dFolders");
      if (fold) fold.onclick = sub(foldersDialog);
      // Tabs (2026-12-04, the user's: "the list is getting rather long"): each section (its heading and card) is a
      // tab, A to Z. The one last open comes back, on this device; Playback the first time.
      const find = b.querySelector("#dFind"), has = TF.wordIn;   // (the Library search's spelling rules: textfold.js)
      const page = b.querySelector(".settings"), strip = b.querySelector("#dSetTabs");
      $("#dlg").classList.add("dlg-settings");                  // (a steady height: it doesn't jump about from tab to tab)
      $("#dlg").addEventListener("close", () => $("#dlg").classList.remove("dlg-settings"), { once: true });
      // (27 Dec 2026, the user's "sort the settings menu better": no longer A to Z. The page's own order: everyone's
      // tabs first (Playback, Streaming and Downloads, Look ... Account, About), then the owner's server tabs
      // (data-group="server": Library, Services, People, Server) after a "Server" divider in the strip)
      const names = [], server = new Set();
      for (const h of page.querySelectorAll(":scope > .set-h")) {
        const card = h.nextElementSibling;
        if (!card?.classList.contains("set-card")) continue;
        const n = h.textContent.trim();
        h.dataset.tab = card.dataset.tab = n;
        if (h.dataset.group === "server") server.add(n);
        if (!names.includes(n)) names.push(n);
      }
      // (the device being controlled, remote.js setHtml: first, and never the tab kept as the last one open)
      const far = page.querySelector(":scope > .set-h[data-far]")?.dataset.tab;
      if (far) names.unshift(...names.splice(names.indexOf(far), 1));
      // (the divider and the server tabs as one piece, so a computer's wrapped strip never leaves "Server" on its own)
      const tabBtn = (n) => `<button type="button" role="tab" data-tab="${esc(n)}">${esc(n)}</button>`;
      const srvNames = names.filter((n) => server.has(n));
      strip.innerHTML = names.filter((n) => !server.has(n)).map(tabBtn).join("")
        + (srvNames.length ? `<span class="set-tabgrp" role="presentation"><span class="set-tabsep" aria-hidden="true">Server</span>${srvNames.map(tabBtn).join("")}</span>` : "");
      let tab = "";
      try { tab = localStorage.getItem("ppe.setTab") || ""; } catch {}
      // (their names until 23 Dec 2026, and until 27 Dec 2026)
      tab = { StormAmp: "Server", App: "This App", "Streaming and Data": "Streaming and Downloads", Plex: "Library", "Music Services": "Services" }[tab] || tab;
      if (!names.includes(tab)) tab = names.includes("Playback") ? "Playback" : names[0];
      const showTab = (n) => {
        tab = n;
        if (n !== far) try { localStorage.setItem("ppe.setTab", n); } catch {}
        for (const el of page.querySelectorAll(":scope > [data-tab]")) el.classList.toggle("set-on", el.dataset.tab === n);
        for (const t of strip.querySelectorAll("[data-tab]")) {
          const on = t.dataset.tab === n;
          t.setAttribute("aria-selected", on ? "true" : "false");
          t.tabIndex = on ? 0 : -1;
          // (in sight on a phone's strip; after it's drawn, the first time: the window isn't open yet)
          if (on) requestAnimationFrame(() => { strip.scrollLeft = Math.max(0, t.offsetLeft - strip.offsetLeft - (strip.clientWidth - t.offsetWidth) / 2); });
        }
        b.scrollTop = 0;
      };
      strip.onclick = (ev) => { const t = ev.target.closest("[data-tab]"); if (t) showTab(t.dataset.tab); };
      strip.onkeydown = (ev) => {                                 // (\u2190 \u2192 between tabs, as tabs go)
        const i = names.indexOf(tab), j = ev.key === "ArrowRight" ? i + 1 : ev.key === "ArrowLeft" ? i - 1 : ev.key === "Home" ? 0 : ev.key === "End" ? names.length - 1 : -2;
        if (j === -2 || j < 0 || j >= names.length) return;
        ev.preventDefault(); showTab(names[j]); strip.querySelector(`[data-tab="${CSS.escape(names[j])}"]`)?.focus();
      };
      showTab(tab);
      // Search: rows with every word typed (in their title, explanation, keywords or choices), from every tab, under
      // their tab's name (tapped: that tab); then rows inside the windows Settings opens (deepIndex), each with Go To.
      // Cleared: back to the tab that was open.
      let deep = null;
      const deepBox = b.querySelector("#dFindDeep");
      deepBox.onclick = (ev) => { const g = ev.target.closest("[data-go]"); if (g && deep) deepGo(b, deep[+g.dataset.go]); };
      page.addEventListener("click", (ev) => {
        const h = ev.target.closest(".settings.set-searching > .set-h[data-tab]");
        if (!h) return;
        find.value = ""; filter(); showTab(h.dataset.tab);
      });
      const filter = () => {
        const words = TF.words(find.value);
        page.classList.toggle("set-searching", words.length > 0);
        let any = false;
        b.querySelectorAll(".settings > .set-card").forEach((card) => {
          let first = true, shown = 0;
          card.querySelectorAll(":scope > .set-row").forEach((r) => {
            const opts = [...r.querySelectorAll("option")].map((o) => o.textContent).join(" ");
            const text = TF.hay(r.querySelector(".set-text").textContent, r.dataset.k || "", card.dataset.k || "", opts);
            const on = words.every((w) => has(text, w));
            r.hidden = !on;
            r.classList.toggle("set-first", on && first);
            if (on) { first = false; shown++; }
          });
          const h = card.previousElementSibling;
          card.hidden = !shown && words.length > 0;
          if (h?.classList.contains("set-h")) h.hidden = card.hidden;
          any ||= shown > 0;
        });
        let html = "";
        if (words.length) {
          if (!deep) deep = deepIndex(b);
          const groups = new Map();
          // (rows named for the words first, then ones that say them, then ones with them only among their choices,
          // which says which choice: "Lightning" is a colour in every visualiser's Colour)
          const rank = (it) => words.every((w) => has(it.titleText, w)) ? 0 : words.every((w) => has(it.text, w)) ? 1
            : words.every((w) => has(it.text, w) || has(it.optText, w)) ? 2 : -1;
          deep.forEach((it, i) => {
            const r = rank(it);
            if (r < 0) return;
            const g = groups.get(it.btnId) || groups.set(it.btnId, []).get(it.btnId);
            g.push([r, i]);
          });
          for (const [, all] of groups) {
            const list = all.sort((x, y) => x[0] - y[0] || x[1] - y[1]).slice(0, 40).map(([r, i]) => (deep[i].rank = r, i));
            const f = deep[list[0]];
            html += `<h4 class="set-h">${esc(f.tab ? `${f.tab} \u203a ${f.where}` : f.where)}</h4><div class="set-card set-deep">${list.map((i, k) => {
              const it = deep[i], sub = it.path.split(" \u203a ").slice(1).join(" \u203a ");
              const choice = it.rank === 2 ? it.opts.filter((o) => words.some((w) => has(TF.hay(o), w))).slice(0, 3).join(", ") : "";
              const says = choice ? `Choices include ${choice}.` : it.desc;
              return `<div class="set-row${k ? "" : " set-first"}"><span class="set-text"><b>${esc(it.title)}</b><small>${sub ? `<i>${esc(sub)}</i>${says ? " \u00b7 " : ""}` : ""}${esc(says)}</small></span>`
                + `<button type="button" data-go="${i}">Go To</button></div>`;
            }).join("")}</div>`;
            any = true;
          }
        }
        deepBox.innerHTML = html;
        b.querySelector("#dFindNone").hidden = any || !words.length;
        if (!words.length) showTab(tab);
      };
      find.oninput = filter;
      find.onkeydown = (ev) => { if (ev.key === "Enter") ev.preventDefault(); else if (ev.key === "Escape" && find.value) { ev.preventDefault(); ev.stopPropagation(); find.value = ""; filter(); } };
      if (!isTouch()) setTimeout(() => find.focus());
      const dev = b.querySelector("#dDevices");
      if (dev) dev.onclick = () => { $("#dlg").close(); setTimeout(() => window.ppeRemote?.open()); };
      const who = b.querySelector("#dWho");
      if (who) who.onclick = () => { $("#dlg").close(); openWho(); };
      const out = b.querySelector("#dLogout");
      if (out) out.onclick = () => { $("#dlg").close(); $("#btnLogout").click(); };
      const gpc = b.querySelector("#dGetPc");
      if (gpc) gpc.onclick = sub(() => offerWindowsApp(true));
      const gw = b.querySelector("#dGetWatch");
      if (gw) gw.onclick = sub(watchAppDialog);
      const gtv = b.querySelector("#dTvApp");
      if (gtv) gtv.onclick = sub(tvInstallDialog);
      const gstv = b.querySelector("#dSamsungTv");
      if (gstv) gstv.onclick = sub(samsungTvDialog);
      const ntf = b.querySelector("#dNotify");
      if (ntf) ntf.onclick = sub(notifyDialog);
      const car = b.querySelector("#dCar");
      if (car) car.onclick = sub(carDialog);
      const carAllow = b.querySelector("#dCarAllow");
      if (carAllow) carAllow.onclick = () => window.StormAmpApp.allowCarCheck();
      const sess = b.querySelector("#dSessions");
      if (sess) sess.onclick = sub(sessionsDialog);
      const opin = b.querySelector("#dOwnerPin");
      if (opin) opin.onclick = sub(ownerPinDialog);
      const tvs = b.querySelector("#dTvSetup");
      if (tvs) tvs.onclick = sub(() => tvSetupDialog());
      const keys = b.querySelector("#dKeys");
      if (keys) keys.onclick = sub(apiKeysDialog);
      const td = b.querySelector("#dTidal");
      if (td) td.onclick = () => { $("#dlg").close(); setTimeout(tidalDialog); };
      const yt = b.querySelector("#dYtm");
      if (yt) yt.onclick = () => { $("#dlg").close(); setTimeout(() => tidalDialog("ytm")); };
      const tdr = b.querySelector("#dTidarr");
      if (tdr) tdr.onclick = () => { $("#dlg").close(); setTimeout(tidarrDialog); };   // (Services › Tidarr, a page: tidal.js)
      const ytdl = b.querySelector("#dYtdl");
      if (ytdl && window.ytdlDialog) ytdl.onclick = sub(window.ytdlDialog);
      const dup = b.querySelector("#dDupes");
      if (dup) dup.onclick = sub(dupesDialog);
      const dels = b.querySelector("#dDeleted");
      if (dels) dels.onclick = sub(LibDel.page);
      const gen = b.querySelector("#dGenres");
      if (gen) gen.onclick = sub(genresDialog);
      const yva = b.querySelector("#dYvAuto");
      if (yva) yva.onclick = sub(fyAutoDialog);
      const aih = b.querySelector("#dAiHelper");
      if (aih) aih.onclick = sub(() => window.StormPicsUI.aiDialog());
      const psh = b.querySelector("#dPushSetup");
      if (psh) psh.onclick = sub(pushSetupDialog);
      const tpay = b.querySelector("#dTidalPay");
      if (tpay) tpay.onclick = sub(tidalPayDialog);
      const dash = b.querySelector("#dDash");     // (its own page: a new tab on a computer)
      if (dash) dash.onclick = () => openDash();   // (activity.js: a panel over the app on phones, so it isn't left)
      const gd = b.querySelector("#dGuide");       // (its own page too)
      if (gd) gd.onclick = () => openGuide();   // (activity.js: a panel over the app on phones, so it isn't left)
      const nw = b.querySelector("#dNews");        // (the guide's What's New: CHANGELOG.md)
      if (nw) nw.onclick = () => openGuide("CHANGELOG.md");
      const ppl = b.querySelector("#dPeople");
      if (ppl) ppl.onclick = sub(peopleDialog);
      const pbk = b.querySelector("#dPbk");
      if (pbk) pbk.onclick = sub(pbkDialog);
    },
  });
  if (!body) return;
  PS.crossfade = +body.querySelector("#dXf").value;
  PS.smart = body.querySelector("#dSmart").checked;
  PS.autoplay = body.querySelector("#dAutoplay").checked;
  {
    const z = QueueFill.sizes(body.querySelector("#dQueueMax").value, body.querySelector("#dQueuePrev").value);
    const moved = z.max !== PS.queueMax || z.prev !== PS.queuePrev;
    PS.queueMax = z.max; PS.queuePrev = z.prev;
    if (moved && refill()) queueChanged();           // (the queue follows straight away: queuefill.js)
  }
  PS.autoArchive = body.querySelector("#dAutoArchive").checked;
  relSave(body);
  PS.level = body.querySelector("#dLevel").value;
  PS.stream = body.querySelector("#dStream").value;
  PS.streamMobile = body.querySelector("#dStreamMobile").checked;
  const vp = body.querySelector("#dVizPhone");
  if (vp) PS.vizPhone = vp.checked;
  const upd = body.querySelector("#dUpdMobile");
  if (upd) PS.updateMobile = upd.checked;
  const wl = body.querySelector("#dPlayLogWeb");           // (kept on this device)
  if (wl && wl.checked !== diagWanted) setDiagWanted(wl.checked);
  const cc = body.querySelector("#dCarCheck");             // (kept by the app itself: AutoCheck)
  if (cc && cc.checked !== window.StormAmpApp.carCheck()) window.StormAmpApp.setCarCheck(cc.checked);
  const pl = body.querySelector("#dPlayLog");              // (kept by the app itself, for this phone: PlayLog)
  if (pl && pl.checked !== window.StormAmpApp.playLogging()) window.StormAmpApp.setPlayLogging(pl.checked);
  const ls = body.querySelector("#dLocalSearch");          // (kept by the app itself: LocalMusic; turned on, Android asks)
  const LA = window.StormAmpApp || window.StormAmpPC;
  if (ls && ls.checked !== LA.localSearch()) { LA.setLocalSearch(ls.checked); if (ls.checked) window.LocalUI?.ask(); }
  // Play Phone Songs On Other Devices (kept by the app itself, for this phone). Turned off: what's lent now is taken back.
  const lend = body.querySelector("input[name=dLend]:checked");
  if (lend && lendModeNow() != null && lend.value !== lendModeNow()) {
    try {
      window.StormAmpApp.setLendMode(lend.value);
      if (lend.value === "off") { if (window.ppeRemote?.lendOver) window.ppeRemote.lendOver(); else window.StormAmpApp.lendEnd?.(); }
    } catch {}
  }
  const pt = body.querySelector("#dPcTray");
  if (pt) window.StormAmpPC.setCloseToTray(pt.checked);
  const dd = body.querySelector("#dPcDiscord");
  if (dd) window.StormAmpPC.setDiscord(dd.checked, null);
  const ps = body.querySelector("#dPcStart");
  if (ps && ps.checked !== window.StormAmpPC.startWithWindows() && !window.StormAmpPC.setStartWithWindows(ps.checked))
    toast(pcOS() === "linux" ? "Couldn't change Start When I Sign In" : "Couldn't change Start with Windows", 6000);
  const wasReporting = PS.report;
  PS.report = body.querySelector("#dReport").checked;
  if (wasReporting && !PS.report) reportStopped();
  else if (PS.report) reportSoon();
  PS.quality = body.querySelector("#dQuality")?.value || PS.quality;
  PS.ahead = +body.querySelector("#dAhead").value;
  PS.aheadQuality = body.querySelector("#dAheadQ").value;
  saveSettings();
  updateAhead();
  radioTopUp();
  for (const dk of decks) if (dk.t) { dk.level = levelFor(dk.t, dk.info, dk.i); applyVol(dk); }
  renderNpInfo();
  if (typeof Viz !== "undefined") Viz.sync();
}

// This player's own playback settings, for the app controlling it (remote.js, 2026-12-19, the user's): what they are, told
// with its state, and one changed from there (cmd "set"). Only these, and only values Settings itself offers.
const remotePrefs = () => ({ crossfade: PS.crossfade, smart: !!PS.smart, level: PS.level, autoplay: PS.autoplay !== false, stream: PS.stream, streamMobile: !!PS.streamMobile });
function remotePrefsSet(a) {
  if (!a || typeof a !== "object") return false;
  const good = {
    crossfade: (v) => Number.isInteger(v) && v >= 0 && v <= 12,
    level: (v) => ["off", "auto", "track", "album"].includes(v),
    stream: (v) => v === "original" || MP3_KBPS.includes(v),
    smart: (v) => typeof v === "boolean", autoplay: (v) => typeof v === "boolean", streamMobile: (v) => typeof v === "boolean",
  };
  let any = false;
  for (const k of Object.keys(good)) if (Object.hasOwn(a, k) && good[k](a[k])) { PS[k] = a[k]; any = true; }
  if (!any) return false;
  // (as Save in Settings does)
  saveSettings();
  updateAhead();
  radioTopUp();
  for (const dk of decks) if (dk.t) { dk.level = levelFor(dk.t, dk.info, dk.i); applyVol(dk); }
  renderNpInfo();
  return true;
}

// Settings' App version: what the app's updater (Updater.kt; the Windows app's Updater.cs, 2026-11-13) says, as it
// says it; and its asking: "Update found: download now?", then, once downloaded, "Install now?"
let updLast = {}, updAsked = "", updWant = false;
const UPD = () => window.StormAmpApp?.appUpdate ? window.StormAmpApp : window.StormAmpPC?.appUpdate ? window.StormAmpPC : null;
const updMb = (s) => s.size > 0 ? `about ${Math.max(1, Math.round(s.size / 1048576))} MB` : "a few MB";
function updShow(s) {
  updLast = s || {};
  updPrompt();
  const info = document.querySelector("#dUpdInfo"); if (!info) return;
  const n = esc(s.name || "the new version");
  const say = {
    checking: "Checking…", current: "Up to date.", downloading: `Downloading ${n}…`,
    available: `${n} is out.`,
    wifi: `${n} is out: it downloads on Wi-Fi (Update on mobile data is off).`,
    // (Android asked "Update StormAmp?" and is still waiting for a yes: Updater.kt's `confirm`, fresh check 30 Nov.
    // Before, this said it would install by itself, which it can't until that's answered)
    ready: s.confirm ? `${n} is ready, and Android is waiting for you to say yes. Tap Install Now, then Update.`
      : s.pc ? `${n} is ready. It installs when you quit StormAmp, or now (StormAmp restarts: the music stops for a moment).`
      // (the phone: never by itself since 1 Dec - Android's own Update screen, from Install Now or the notification)
      : `${n} is ready. Install it now (Android's Update screen comes up; the app closes and stops the music), or from the “StormAmp update ready” notification after you leave the app.`,
    // (the phone hands the update to Android's installer screen, 1 Dec: some phones first ask which app opens it)
    installing: s.pc ? `Installing ${n}…` : `Installing ${n}… If Android asks which app to use, choose <b>Package Installer</b>.`, error: `Couldn't update: ${esc(s.error || "")}`,
  }[s.state] || "";
  info.innerHTML = `${esc(s.installed || "")}${say ? `<br>${say}` : ""}`;
  const foot = document.querySelector("#dUpdFoot");          // (the same words beside the pinned Check For Updates)
  if (foot) foot.innerHTML = say;
  const now = document.querySelector("#dUpdNow");
  now.hidden = s.state !== "ready" && s.state !== "available";
  now.textContent = s.state === "available" ? "Download" : "Install Now";
  document.querySelector("#dUpdCheck").disabled = ["checking", "downloading", "installing"].includes(s.state);
}
window.ppeUpdate = updShow;
function updLater() { try { return JSON.parse(localStorage.getItem("ppeUpdLater") || "{}"); } catch { return {}; } }
// the asking, once each (a "Later" for 6 hours); when the screen's busy (signing in, another
// dialog), a bit later. Opened from the app's update notification (s.asked): asked now, whatever came before
function updPrompt() {
  const s = updLast, name = s.name || "";
  const ask = s.state === "available" ? s.asked || name !== updAsked && !(updLater().name === name && Date.now() - updLater().at < 6 * 3600e3)
    : s.state === "ready" && (updWant || s.asked);
  if (!ask) return;
  if ($("#dlg").open || !$("#login").hidden) { clearTimeout(updPrompt.t); updPrompt.t = setTimeout(updPrompt, 5000); return; }
  if (s.asked) { s.asked = false; UPD()?.updateAskDone?.(); }
  const n = esc(name || "A new version");
  if (s.state === "available") {
    updAsked = name;
    dialog("Update found", `<p>StormAmp ${n} is out (${s.pc ? updMb(s) : "about 7 MB"}). Download it now?</p>`, { ok: "Download Now", cancel: "Later" }).then((b) => {
      if (b) { updWant = true; UPD().downloadUpdate(); toast(`Downloading ${name}…`); }
      else try { localStorage.setItem("ppeUpdLater", JSON.stringify({ name, at: Date.now() })); } catch {}
    });
  } else {
    updWant = false;
    dialog("Update downloaded", s.pc ? `<p>Install ${n} now? StormAmp restarts as the new version: the music stops for a moment.</p>
      <p class="muted">Or later: it installs when you quit StormAmp.</p>` : `<p>Install ${n} now? The app closes and the music stops while it updates.</p>
      <p class="muted">Or later: from the “StormAmp update ready” notification, or Settings › About.</p>
      <p class="muted">If Android asks which app to use, choose <b>Package Installer</b>, then tap Update.</p>`, { ok: "Install Now", cancel: "Later" })
      .then((b) => { if (b) UPD().installUpdate(); });
  }
}
if (UPD())        // (one found before the page was ready to hear it)
  setTimeout(() => { try { updShow(JSON.parse(UPD().appUpdate())); } catch {} }, 3000);

// ---------------------------------------------------------------- track menu (⋮)
// In someone else's party these two put the song in the party's queue instead of this device's
// (party.js wraps playNext and addToQueue), so every menu that offers them says so.
function qNextLabel(caps) {
  if (!window.ppeParty?.adding?.()) return caps ? "Play Next" : "Play next";
  return window.ppeParty.mayNext() ? "Play Next in the Party" : "Add to the Party";
}
// The menu row itself: left out where this party lets only the host play a song next, so
// the menu doesn't offer the same thing twice.
function qNextItem(fn, caps) {
  const p = window.ppeParty;
  if (p?.adding?.() && !p.mayNext()) return false;
  return [qNextLabel(caps), fn];
}
function qEndLabel(caps) {
  return window.ppeParty?.adding?.() ? "Add to the Party" : caps ? "Add to End of Queue" : "Add to end of queue";
}

// Play next, add to the end of the queue, go to album/artist, add to a playlist.
let menuEl = null;
function closeMenu() { menuEl?.remove(); menuEl = null; }
function trackMenu(btn, t, extra = []) {
  if (isLocal(t)) return popMenu(btn, [...localItems(t), ...extra]);
  if (isBook(t)) return popMenu(btn, [["Go to the book", () => goBooks({ page: "book", id: t.book })], ...extra]);
  const on = !S.offline;
  rowMenu(btn, {
    next: () => playNext([t]), end: () => addToQueue([t]),
    radio: radioItem(t),
    keep: songDlItem(t),
    // (offline: made once StormAmp's back. A Tidal song: yours if the library has it, else downloaded for the
    // playlist - tidal.js tdrAddToPlaylist)
    addPl: !isTidal(t) ? [addPlLabel([t]), () => addToPlaylist([t])]
      : on && (t.fallback ? [addPlLabel([t.fallback]), () => addToPlaylist([t.fallback])]
        : typeof tdrCanAddPl === "function" && tdrCanAddPl({ ...t, id: t.tidal }) && [addPlLabel(), () => tdrAddToPlaylist({ ...t, id: t.tidal })]),
    playFrom: window.PlayFrom?.menuItem(t),          // (playfrom.js)
    party: partyItem(t),
    album: on && t.albumKey && (() => goTo("track", t)),
    artist: on && t.artistKey && (() => goTo("artist", t)),
    follow: on && folFor(t),                         // (Follow Artist: tidal.js folItem)
    share: on && !isTidal(t) && /^\d+$/.test(String(t.ratingKey)) && (() => shareLinks("song", t.ratingKey, t.title)),
    info: on && infoItem(t),
    edit: on && window.EditInfo?.menuItem(t),
    video: on && MVDL.menuItem(t),
    videos: on && typeof YTV !== "undefined" && YTV.menuItem(t),   // (ytvideo.js)
    find: on && Object.keys(FIND).map((svc) => [`Find Song On ${FIND[svc][0]} ↗`, () => window.open(findUrl(svc, findQuery(t.artist, t.title)), "_blank", "noopener")]),
    extra,
    remove: window.LibDel?.menuItem(t),              // (the owner's: deleted.js)
  });
}
// a phone song's ⋮: the queue, and its album and artist on the phone (nothing that would tell the server of it)
function localItems(t, playing) {
  // (a song lent by the phone, on the device it's lent to, 5 Dec: only the queue. Its album and artist pages are the
  // phone's, and it goes in no playlist here: it isn't in Plex, nor a file on this device)
  if (isLent(t)) return playing ? [["From Your Phone: Not in Your Library", () => toast("This song is lent by your phone while it plays here. It isn't in Plex, so it can't be rated, shared or added to a playlist.", 7000)]]
    : [qNextItem(() => playNext([t])), [qEndLabel(), () => addToQueue([t])]];
  return [
    !playing && qNextItem(() => playNext([t])),
    !playing && [qEndLabel(), () => addToQueue([t])],
    t.lalbum && ["Go to album", () => { closeNowPlaying(); window.LocalUI?.go("lmAlbum", t.lalbum, t.album); }],
    t.lartist && ["Go to artist", () => { closeNowPlaying(); window.LocalUI?.go("lmArtist", t.lartist, t.artist); }],
    window.lmAddTo && ["Add to Playlist…", () => addToPlaylist([t])],     // (a phone playlist: local.js)
    window.PlayFrom?.menuItem(t),                    // (its phone playlists: playfrom.js)
    partyItem(t),                                    // (a phone song: on this phone's own player only)
  ];
}
// Settings › Restart (the owner): the server restarts (the tray app starts it again, or it
// starts a new copy of itself); this page waits for it to be back (a new start time), then
// reloads, so it has the server's new pages too.
async function restartServer() {
  let info;
  try { info = await api("/api/server/restart"); } catch (e) { return toast(e.message, 8000); }
  const body = await dialog("Restart the server", `<div class="td-page">
    <p>Restart StormAmp's server on ${esc(S.server?.name || "the PC")}? It's back in about ${info.tray ? 15 : 10} seconds, and this page reloads then.
    Music playing from it may stop for a moment, here and on other devices.</p>
    ${info.busy.length ? `<p class="notice bad">It's busy ${esc(info.busy.join(", "))}: restarting cuts that short.</p>` : ""}</div>`, { ok: "Restart" });
  if (!body) return;
  try { await api("/api/server/restart", {}); } catch (e) { return toast(e.message, 8000); }
  toast("Restarting the server…", 120000);
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    await new Promise((r) => setTimeout(r, 2000));
    try {
      const r = await fetch("/api/status", { cache: "no-store" });
      const s = r.ok ? await r.json() : null;
      if (s?.started && s.started !== info.started) {
        toast("Server restarted ✓", 3000);
        setTimeout(() => location.reload(), 800);
        return;
      }
    } catch {}        // (not back yet)
  }
  toast("The server isn't back after 2 minutes: on the PC, right-click StormAmp's tray icon › Show log", 20000);
}
// Settings › Server Updates (2026-11-13, updates.py): the server's version, a newer one when there is, and the owner's
// choices. Installing hands over to the tray app (StormAmp.exe), which stops the server, runs the installer, checks the
// new version answers (else puts the old one back); this page waits for it and reloads.
async function serverUpdatesDialog() {
  let st;
  try { st = await api("/api/server/update"); } catch (e) { return toast(e.message, 8000); }
  let timer = 0, drawn = "", backAsked = 0, devAsked = 0, gone = false;
  const MODES = [["off", "Off", "Never looks for new versions."], ["tell", "Tell Me", "Looks, and says here when there's a new version."],
    ["ask", "Download and Ask", "Fetches and checks a new version, then waits for you to install it."],
    ["auto", "Automatic", "Installs a new version by itself once nothing has played or been busy for 15 minutes."]];
  const when = (t) => t ? new Date(t * 1000).toLocaleString() : "never";
  const mb = (n) => `${Math.max(1, Math.round(n / 1048576))} MB`;
  const row = (title, desc, control) =>
    `<div class="set-row"><span class="set-text"><b>${title}</b>${desc ? `<small>${desc}</small>` : ""}</span>${control}</div>`;
  const html = (s) => {
    const a = s.available, r = s.result;
    let top = `<p>This is StormAmp <b>${esc(s.version)}</b>.</p>`;
    // (a server set to a feed of its own, rather than the project's releases: the development pathway,
    // where a build made on this PC is offered here without going out to GitHub and back - 2026-11-18)
    if (s.feed) top += `<p class="muted small">New versions are looked for at <code>${esc(s.feed)}</code>, not StormAmp's own releases. ` +
      `They're still only installed if they're signed with StormAmp's key.</p>`;
    // (a Linux server: a release's installer is for Windows, so a new version is told of, with how to get it)
    const how = s.how ? `<p>${esc(s.how.text)}</p><p>${s.how.commands.map((c) => `<code>${esc(c)}</code>`).join("<br>")}</p>` : "";
    if (s.cantCheck) top += `<p class="muted">${esc(s.cantCheck)}</p>`;
    else if (s.checking) top += `<p>Looking for a new version…</p>`;
    else if (a) {
      top += `<div class="notice"><p><b>StormAmp ${esc(a.version)}</b>${a.beta ? " (beta)" : ""} is out${s.how ? "" : `, ${mb(a.size)}`}.</p>` +
        (a.notes ? `<p style="white-space:pre-wrap">${esc(a.notes)}</p>` : "") +
        (s.how ? how : s.progress ? `<p>Fetching it… ${Math.floor(100 * s.progress[0] / Math.max(1, s.progress[1]))}%</p>`
          : a.ready ? `<p>Fetched and checked: ready to install. ${s.cantInstall ? `<br><span class="bad">${esc(s.cantInstall)}</span>` : "The server restarts, in about a minute."}</p>`
          : `<p class="muted">Not fetched yet.</p>`) +
        `<p>${s.how ? "" : a.ready ? `<button type="button" class="primary" data-act="install" ${s.cantInstall || s.applying ? "disabled" : ""}>Install Now</button>`
          : s.progress ? "" : `<button type="button" data-act="download">Download</button>`}
          <button type="button" data-act="skip" data-v="${esc(a.version)}">Skip This Version</button></p></div>`;
    } else top += `<p class="muted">Up to date. Last looked: ${esc(when(s.lastCheck))}.</p>`;
    if (s.error) top += `<p class="bad">${esc(s.error)}</p>`;
    if (r) top += `<p class="small ${r.ok ? "muted" : "bad"}">Last ${r.ok ? "" : "attempt "}(${esc(when(r.at))}): ${esc(r.message)}</p>`;
    const sel = (id, opts, cur) => `<select id="${id}">${opts.map(([v, l]) => `<option value="${v}" ${v === cur ? "selected" : ""}>${l}</option>`).join("")}</select>`;
    // Developer Mode (2026-11-20; updates.py DEV_MODE): for whoever's changing StormAmp's own code. On, their
    // files go straight onto this server and StormAmp's releases stop (the choices about them are put away,
    // unless it looks at builds of its own). Asked twice, either way: it changes where this server's files come from.
    const devSure = Date.now() - devAsked < 5000, noRel = s.developer && !s.feed;
    return top + `<div class="set-card">
      ${noRel ? "" : row("Updates", esc(MODES.find((m) => m[0] === s.mode)?.[2] || ""), sel("suMode", s.how ? MODES.slice(0, 2) : MODES, s.mode))}
      ${noRel ? "" : row("Which versions", s.channel === "beta" ? "Betas too: new things sooner, less tried." : "Stable releases only.", sel("suChan", [["stable", "Stable"], ["beta", "Beta"]], s.channel))}
      ${s.how ? "" : row("Developer Mode", s.developer
        ? "On. Your own work goes straight onto this server, and StormAmp's releases aren't looked for or installed. Turn it off to update from releases again: the next one replaces this server's files with its own."
        : "For people changing StormAmp's own code, or running a fork of it. Your own work goes straight onto this server, and StormAmp's releases stop, as an update would replace that work. Keeping up with new versions is then yours to do.",
        `<button type="button" data-act="developer" data-on="${s.developer ? 0 : 1}">${devSure ? `Tap Again to Turn ${s.developer ? "Off" : "On"}` : s.developer ? "Turn Off…" : "Turn On…"}</button>`)}
      ${s.cantCheck ? "" : row("Look now", "Asks for the newest version now.", `<button type="button" data-act="check" ${s.checking ? "disabled" : ""}>Check Now</button>`)}
      ${s.previous && !s.how ? row("Roll Back", `Put StormAmp ${esc(s.previous)} back, the version before this one (kept from the last update).`,
        `<button type="button" data-act="rollback" ${s.applying ? "disabled" : ""}>${Date.now() - backAsked < 5000 ? "Tap Again to Roll Back" : "Roll Back…"}</button>`) : ""}
    </div>`;
  };
  const draw = (b) => {
    const k = JSON.stringify(st) + (Date.now() - backAsked < 5000) + (Date.now() - devAsked < 5000);
    if (k === drawn) return;
    drawn = k;
    b.querySelector("#suBody").innerHTML = html(st);
  };
  // (installing / rolling back: the server goes away, then the new one answers; reload then)
  const waitBack = async (b, what) => {
    gone = true;
    clearInterval(timer);
    b.querySelector("#suBody").innerHTML = `<p>${esc(what)}… The server stops, the tray app installs it and starts it again, then checks it.
      This page reloads when it's back (usually within two minutes).</p>`;
    const t0 = Date.now();
    let down = false;
    while (Date.now() - t0 < 600000) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const r = await fetch("/api/status", { cache: "no-store" });
        if (r.ok && down) { setTimeout(() => location.reload(), 1500); return; }
        if (!r.ok) down = true;
      } catch { down = true; }
    }
    b.querySelector("#suBody").innerHTML = `<p class="bad">The server isn't back after 10 minutes. On the PC: the StormAmp tray icon › Show log, and updates\\update.log in its data folder.</p>`;
  };
  await dialog("Server Updates", `<div class="td-page sd-page" id="suBody"></div>`, { ok: "", cancel: "Close", onOpen: (b) => {
    draw(b);
    timer = setInterval(async () => {
      try { st = await api("/api/server/update"); draw(b); } catch {}
    }, 2000);
    const post = async (body) => {
      try { st = await api("/api/server/update", body); draw(b); return true; } catch (e) { toast(e.message, 8000); return false; }
    };
    b.onchange = (ev) => {
      if (ev.target.id === "suMode") post({ action: "prefs", mode: ev.target.value });
      if (ev.target.id === "suChan") post({ action: "prefs", channel: ev.target.value });
    };
    b.onclick = async (ev) => {
      const btn = ev.target.closest("[data-act]");
      if (!btn || gone) return;
      const act = btn.dataset.act;
      if (act === "rollback" && Date.now() - backAsked >= 5000) { backAsked = Date.now(); drawn = ""; draw(b); return; }
      if (act === "developer" && Date.now() - devAsked >= 5000) {
        devAsked = Date.now(); drawn = ""; draw(b);
        setTimeout(() => { drawn = ""; draw(b); }, 5100);
        return;
      }
      btn.disabled = true;
      const turnOn = btn.dataset.on === "1";
      const ok = await post(act === "developer" ? { action: act, on: turnOn } : { action: act, version: btn.dataset.v });
      if (act === "developer") { devAsked = 0; drawn = ""; draw(b); if (ok) toast(turnOn ? "Developer Mode is on" : "Developer Mode is off: looking for releases again", 6000); }
      if (ok && act === "install") waitBack(b, `Installing StormAmp ${st.available?.version || ""}`);
      if (ok && act === "rollback") waitBack(b, `Going back to StormAmp ${st.previous || ""}`);
    };
  } });
  clearInterval(timer);
  srvUpdBar();
}
// The bar under the header when there's a new server version (2026-11-13), for the owner, as Plex's web app shows
// its own: asked when the page opens and every 30 minutes. Later hides it for that version for a day.
async function srvUpdBar() {
  clearTimeout(srvUpdBar.t);
  srvUpdBar.t = setTimeout(srvUpdBar, 30 * 60e3);
  const bar = $("#srvUpd");
  if (!bar) return;
  let s = null;
  if (document.body.classList.contains("is-owner")) try { s = await api("/api/server/update"); } catch {}
  const a = s?.available;
  let later = {};
  try { later = JSON.parse(localStorage.getItem("ppeSrvUpdLater") || "{}"); } catch {}
  if (!a || s.cantCheck || s.applying || (later.v === a.version && Date.now() - later.at < 86400e3)) { bar.hidden = true; return; }
  const can = a.ready && !s.cantInstall;
  bar.innerHTML = `<span class="su-text">StormAmp <b>${esc(a.version)}</b>${a.beta ? " (beta)" : ""} ` +
    (a.ready ? "is ready to install" : s.progress ? "is downloading" : "is out") +
    (s.mode === "auto" && can ? ": it installs by itself once nothing's playing." : ".") + `</span>
    <button type="button" class="ghost small" data-u="more">What's New</button>
    ${can ? `<button type="button" class="primary small" data-u="install">Install Now</button>` : ""}
    <button type="button" class="ghost small" data-u="later">Later</button>`;
  bar.hidden = false;
  bar.onclick = async (ev) => {
    const u = ev.target.closest("[data-u]")?.dataset.u;
    if (u === "later") {
      try { localStorage.setItem("ppeSrvUpdLater", JSON.stringify({ v: a.version, at: Date.now() })); } catch {}
      bar.hidden = true;
    } else if (u === "more") serverUpdatesDialog();
    else if (u === "install") {
      const ok = await dialog("Install the Update", `<p>Install StormAmp ${esc(a.version)} now? The server stops while it installs, then starts
        again as the new version, usually within a minute or two. Music playing from it stops for a moment, here and on other devices.</p>
        <p class="muted">If the new version doesn't start properly, the one you have now is put back by itself.</p>`, { ok: "Install Now" });
      if (!ok) return;
      let was = null;
      try { was = (await api("/api/status")).started; } catch {}
      try { await api("/api/server/update", { action: "install" }); } catch (e) { return toast(e.message, 8000); }
      bar.innerHTML = `<span class="su-text">Installing StormAmp <b>${esc(a.version)}</b>… This page reloads when the server's back.</span>`;
      const t0 = Date.now();
      while (Date.now() - t0 < 600000) {
        await new Promise((r) => setTimeout(r, 3000));
        try {
          const r = await fetch("/api/status", { cache: "no-store" });
          const st = r.ok ? await r.json() : null;
          if (st?.started && st.started !== was) { location.reload(); return; }
        } catch {}            // (not back yet)
      }
      bar.innerHTML = `<span class="su-text bad">The server isn't back after 10 minutes. On the PC: StormAmp's tray icon › Show log.</span>`;
    }
  };
}
// The ⋮ on the player bar and Now Playing: the playing track's own menu (a Tidal song's
// is tidal.js's: download it, its pages on Tidal)
function playingMenu(btn) {
  const t = remoteOn() ? ppeRemote.track() : curTrack(); if (!t) return;
  popMenu(btn, playingItems(t));
}
// a song's ⋮ Follow Artist / Unfollow Artist: its main artist (the album's, as Go to artist; Tidal's first named)
const folFor = (t) => typeof folItem !== "function" || !t ? null
  : isTidal(t) ? folItem({ name: String(t.artist || "").split(",")[0].trim(), tidal: t.artistId })
  : folItem({ name: t.albumArtist || t.artist, lib: t.artistKey });
// what the player's ⋮ offers for a track (the playing one, or one in Up next)
function playingItems(t) {
  if (isBook(t) || String(t.ratingKey).startsWith("abs-")) {
    const id = t.book || String(t.ratingKey).replace(/^abs-\d+-/, "");   // (another player's: just its ratingKey)
    return [["Go to the book", () => { closeNowPlaying(); goBooks({ page: "book", id }); }],
      ["Mark Finished", () => bkFinish(id, true)]];
  }
  if (isLocal(t)) return localItems(t, true);
  return isTidal(t) ? tdrPlayingItems(t) : [
    radioItem(t),
    songDlItem(t),
    ...(S.offline ? [] : [
      [addPlLabel([t]), () => addToPlaylist([t])],
      window.PlayFrom?.menuItem(t),                  // (playfrom.js)
      partyItem(t),
      /^\d+$/.test(String(t.ratingKey)) && ["Share…", () => shareLinks("song", t.ratingKey, t.title)],
      t.albumKey && ["Go to album", () => { closeNowPlaying(); goTo("track", t); }],
      t.artistKey && ["Go to artist", () => { closeNowPlaying(); goTo("artist", t); }],
      folFor(t),
      infoItem(t),
      window.EditInfo?.menuItem(t),
      MVDL.menuItem(t),
      typeof YTV !== "undefined" && YTV.menuItem(t),   // (ytvideo.js)
      ...Object.keys(FIND).map((svc) => [`Find Song On ${FIND[svc][0]} ↗`, () => window.open(findUrl(svc, findQuery(t.artist, t.title)), "_blank", "noopener")]),
      window.LibDel?.menuItem(t),                    // (the owner's: deleted.js)
    ]),
  ];
}
$("#pMore").onclick = (ev) => playingMenu(ev.currentTarget);
$("#npMore").onclick = (ev) => playingMenu(ev.currentTarget);
// (12 Dec) Add to Playlist on the player bar and Now Playing, left of the queue button: the same window as the ⋮'s
// item, chosen by the same rules as playingItems - a Tidal song through tidal.js, a phone song only
// into the phone's own playlists (local.js: nothing goes to the server), a lent song or a book none.
function npAddPlFor(t) {
  if (!t || isBook(t) || String(t.ratingKey).startsWith("abs-")) return null;
  if (isLocal(t)) return !isLent(t) && window.lmAddTo ? { label: "Add to Playlist…", go: () => addToPlaylist([t]) } : null;
  if (S.offline) return null;
  if (isTidal(t)) {
    if (t.fallback) return { label: addPlLabel([t.fallback]), go: () => addToPlaylist([t.fallback]) };
    return typeof tdrCanAddPl === "function" && tdrCanAddPl({ ...t, id: t.tidal }) ? { label: addPlLabel(), go: () => tdrAddToPlaylist({ ...t, id: t.tidal }) } : null;
  }
  return { label: addPlLabel([t]), go: () => addToPlaylist([t]) };
}
function npAddPlTrack() { return remoteOn() ? ppeRemote.track() : curTrack(); }
// shown where it can do something; offline, a library song's button stays but CSS hides it (body.offline)
// so it's back with the connection without waiting for the next song
function npAddPlSync() {
  const t = npAddPlTrack(), a = npAddPlFor(t);
  const words = (a?.label || "Add to Playlist…").replace(/…$/, "");
  for (const b of document.querySelectorAll(".js-addpl")) {
    b.hidden = !a && !(S.offline && t && !isLocal(t) && !isBook(t) && !String(t.ratingKey).startsWith("abs-"));
    b.classList.toggle("np-phone", !!t && isLocal(t));
    b.title = words; b.setAttribute("aria-label", words);
  }
}
for (const b of document.querySelectorAll(".js-addpl")) b.onclick = (ev) => {
  ev.stopPropagation();
  const a = npAddPlFor(npAddPlTrack());
  if (a) a.go(); else toast(S.offline ? "Adding to a playlist needs a connection" : "This song can't go in a playlist");
};
// An album's or playlist's tracks into the queue: next, or at the end
function queueMenu(btn, tracks, extra = []) {
  popMenu(btn, [
    qNextItem(() => playNext(tracks)),
    [qEndLabel(), () => addToQueue(tracks)],
    ...extra,
  ]);
}

// ---------------------------------------------------------------- Get info
// A track's or an album's details, as Plex has them (as Plex's own Get Info): the file, its
// format and loudness, the person's own plays and rating. Where the files are on the server
// is only shown to the owner (others get just the name: the server sends no more).
const infoKey = (t) => (t && !S.offline && !isTidal(t) && !t.extOnly && /^\d+$/.test(String(t.ratingKey || "")) ? String(t.ratingKey) : null);
const infoItem = (t, label = "Get Info") => infoKey(t) && [label, () => showInfo(infoKey(t))];
const infoDate = (s) => (s ? new Date(s * 1000).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "");
const infoSize = (b) => (!b ? "" : b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const infoStars = (r) => (r == null || r < 0 ? "" : `<span class="info-stars" title="${r / 2} of 5">${[1, 2, 3, 4, 5].map((n) => `<span class="${r / 2 >= n ? "on" : r / 2 >= n - 0.5 ? "half" : ""}">★</span>`).join("")}</span>`);
const infoChannels = (n) => ({ 1: "Mono", 2: "Stereo", 6: "5.1", 8: "7.1" }[n] || (n ? `${n} channels` : ""));
const infoNum = (v, unit) => (v == null || v === "" || isNaN(+v) ? "" : `${(+v).toFixed(1)} ${unit}`);
function infoRows(rows) {
  rows = rows.filter(([, v]) => v !== "" && v != null && v !== false);
  return `<dl class="info-dl">${rows.map(([k, v, raw]) => `<dt>${esc(k)}</dt><dd${raw === "path" ? ' class="info-path"' : ""}>${raw === true ? v : esc(String(v))}</dd>`).join("")}</dl>`;
}
async function showInfo(key) {
  closeMenu();
  let d;
  try { d = await api(`/api/info/${encodeURIComponent(key)}`); } catch (e) { return toast("Couldn't get the info: " + e.message, 6000); }
  const f = d.file || {}, owner = !!S.status?.user?.owner, track = d.type === "track";
  const tags = [["Genre", d.genres], ["Style", d.styles], ["Mood", d.moods]].map(([k, v]) => [k, (v || []).join(", ")]);
  const pos = track && d.track != null ? (d.disc && d.disc !== 1 ? `Disc ${d.disc}, track ${d.track}` : `Track ${d.track}`) : "";
  const head = `<div class="info-head"><img class="art" alt="" src="/api/thumb?a=${encodeURIComponent(track ? d.albumKey : d.ratingKey)}&s=240">` +
    `<div class="meta"><strong>${esc(d.title)}</strong><div>${esc(d.artist || "")}</div>${track ? `<div class="muted small">${esc(d.album)}${d.year ? " · " + d.year : ""}</div>` : d.year ? `<div class="muted small">${d.year}</div>` : ""}</div></div>`;
  const about = track ? infoRows([
    ["Title", d.title], ["Artist", d.artist], d.albumArtist && d.albumArtist !== d.artist && ["Album artist", d.albumArtist],
    ["Album", d.album], ["Position", pos], ["Year", d.year || ""], ["Length", fmtDur(d.duration)], ...tags,
    ["Your rating", infoStars(d.rating), true], ["Plays", String(d.plays)], ["Last played", infoDate(d.lastPlayed)],
    d.skips && ["Skips", String(d.skips)], ["Added", infoDate(d.added)], ["Updated", infoDate(d.updated)],
  ].filter(Boolean)) : infoRows([
    ["Title", d.title], ["Artist", d.artist], ["Type", (d.formats || []).join(", ")], ["Year", d.year || ""],
    ["Released", d.released ? new Date(d.released + "T00:00").toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : ""],
    ["Label", d.label || ""], ...tags, ["Tracks", `${d.tracks}${d.played ? ` (${d.played} played)` : ""}`], ["Length", fmtLong(d.duration)],
    ["Your rating", infoStars(d.rating), true], ["Plays", String(d.plays)], ["Last played", infoDate(d.lastPlayed)],
    ["Added", infoDate(d.added)], ["Updated", infoDate(d.updated)],
  ]);
  const quality = [f.bitDepth && `${f.bitDepth}-bit`, f.samplingRate && `${+(f.samplingRate / 1000).toFixed(1)} kHz`].filter(Boolean).join(" · ");
  const media = track ? infoRows([
    [owner ? "Path" : "File", f.path || "", "path"], ["Size", infoSize(f.size)],
    ["Format", [String(f.container || "").toUpperCase(), f.codec && f.codec !== f.container ? String(f.codec).toUpperCase() : ""].filter(Boolean).join(" · ")],
    ["Bitrate", f.bitrate ? `${f.bitrate} kbps` : ""], ["Quality", quality], ["Channels", infoChannels(f.channels)],
    ["Loudness", infoNum(f.loudness, "LUFS")], ["Track gain", infoNum(f.gain, "dB")], ["Album gain", infoNum(f.albumGain, "dB")],
    ["Lyrics", f.lyrics === "timed" ? "Timed" : f.lyrics === "plain" ? "Yes" : "None"],
  ]) : infoRows([
    [owner ? "Folder" : "Folder name", f.folder || "", "path"], ["Size", infoSize(f.size)], ["Format", (f.kinds || []).join(", ")],
    ["Average bitrate", f.bitrate ? `${f.bitrate} kbps` : ""],
  ]);
  const summary = !track && d.summary ? `<h4 class="set-h">About</h4><p class="info-summary">${esc(d.summary)}</p>` : "";
  // the owner can go straight on to changing any of it (editinfo.js)
  const editable = !!window.EditInfo?.can();
  dialog(track ? "Track Info" : "Album Info",
    `<div class="info">${head}<h4 class="set-h">Details</h4>${about}<h4 class="set-h">${track ? "File" : "Files"}</h4>${media}${summary}</div>`,
    { ok: editable ? (track ? "Edit Song Info…" : "Edit Album…") : "", cancel: "Close" }).then((b) => { if (b) window.EditInfo.open(d.ratingKey); });
}
// The ⋮ of a song, an album or an artist, wherever it is (the library, Tidal, YouTube Music, a playlist, the queue):
// one order and one set of names, in this list only (30 Dec 2026; each place wrote out its own menu before). A place
// gives what its row can do: a function (it gets the name here), an item [name, function], a list of items, or nothing.
const MENU_ROWS = [["page", "Go to Album Page"], ["songs"], ["play", "Play"], ["shuffle", "Shuffle"], ["other"], ["preview", "Preview"], ["next"], ["end"],
  ["radio"], ["keep"], ["addPl", "Add to Playlist…"], ["playFrom"], ["party"], ["get", "Download This Song"], ["getAlbum", "Download Album"],
  ["lib", "Open In Your Library"], ["album", "Go to Album"], ["artist", "Go to Artist"], ["follow"], ["share", "Share…"], ["info"], ["edit"],
  ["video"], ["videos"], ["find"], ["extra"], ["out"], ["remove"]];
function rowMenu(btn, has) {
  popMenu(btn, MENU_ROWS.flatMap(([k, name]) => {
    const x = has[k];
    if (!x) return [];
    if (typeof x === "function") return [k === "next" ? qNextItem(x) : [k === "end" ? qEndLabel() : name, x]];
    return typeof x[1] === "function" ? [x] : x;
  }));
}
function popMenu(btn, items) {
  closeMenu();
  items = items.filter(Boolean);
  const sel = window.MSel?.menuItem(btn);          // (a song in a list that can select several: multisel.js)
  if (sel) items.push(sel);
  menuEl = document.createElement("div");
  menuEl.className = "menu";
  menuEl.innerHTML = items.map(([label], k) => `<button class="ghost" data-m="${k}">${esc(label)}</button>`).join("");
  document.body.appendChild(menuEl);
  const r = btn.getBoundingClientRect(), m = menuEl.getBoundingClientRect();
  menuEl.style.left = `${Math.max(8, Math.min(r.right - m.width, innerWidth - m.width - 8))}px`;
  menuEl.style.top = `${r.bottom + m.height + 8 > innerHeight ? Math.max(8, r.top - m.height - 4) : r.bottom + 4}px`;
  menuEl.onclick = (ev) => { const b = ev.target.closest("button[data-m]"); if (b) { closeMenu(); items[+b.dataset.m][1](); } };
}
document.addEventListener("pointerdown", (ev) => { if (menuEl && !menuEl.contains(ev.target) && !ev.target.closest(".more")) closeMenu(); });
addEventListener("resize", closeMenu);
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") closeMenu(); });

// ---------------------------------------------------------------- Player: what other files use
// What native.js (the Android app: its own player in place of <audio>) and remote.js (Play on…)
// use of the player, and the only way they reach it: each is read as it is now (a getter), and
// the ones they may replace or set have a setter too; setting any other throws ("use strict").
// native.js swaps in the app's engine (loadCurrent, seekTo, togglePlay... and the reports, the
// saving and the preloading it does itself); remote.js sends plays to the player it controls
// (playQueue, playShuffled, playNext, addToQueue, playBook). Added 2026-11-09: before, they used these names
// directly. A name either needs: add it here (and a setter only if it must be replaced).
const Player = Object.seal({
  get addToQueue() { return addToQueue; }, set addToQueue(v) { addToQueue = v; },
  get appQuality() { return appQuality; },
  get audio() { return audio; },
  get closeNowPlaying() { return closeNowPlaying; },
  get npCover() { return npCover; },
  get tapOnly() { return tapOnly; },
  get countPlay() { return countPlay; }, set countPlay(v) { countPlay = v; },
  get curTrack() { return curTrack; },
  get D() { return D; }, set D(v) { D = v; },
  get decks() { return decks; },
  get deviceId() { return deviceId; },
  get deviceName() { return deviceName; },
  get fill() { return fill; },
  get forget() { return forget; },
  get fromHtml() { return fromHtml; },
  get fromLocal() { return fromLocal; },
  get isBook() { return isBook; },
  get isTidal() { return isTidal; },
  get length() { return length; },
  get loadCurrent() { return loadCurrent; }, set loadCurrent(v) { loadCurrent = v; },
  get markPlaying() { return markPlaying; },
  get npLyricsTab() { return npLyricsTab; },
  get npRecentBtn() { return npRecentBtn; },
  qNums, qFilteredHtml, qFilterCount, npFilterText,
  get npTab() { return npTab; }, set npTab(v) { npTab = v; },
  get onTime() { return onTime; },
  get playBook() { return playBook; }, set playBook(v) { playBook = v; },
  get playDrawn() { return playDrawn; },
  get playerSettings() { return playerSettings; }, set playerSettings(v) { playerSettings = v; },
  get playNext() { return playNext; }, set playNext(v) { playNext = v; },
  get playQueue() { return playQueue; }, set playQueue(v) { playQueue = v; },
  get playShuffled() { return playShuffled; }, set playShuffled(v) { playShuffled = v; },
  get position() { return position; },
  get PS() { return PS; },
  get Q_AFTER() { return Q_AFTER; },
  get queueChanged() { return queueChanged; }, set queueChanged(v) { queueChanged = v; },
  get remoteOn() { return remoteOn; },
  get renderLyrics() { return renderLyrics; },
  get renderModes() { return renderModes; },
  get renderNav() { return renderNav; },
  get renderNowPlaying() { return renderNowPlaying; },
  get renderPlayState() { return renderPlayState; },
  get keepQueue() { return keepQueue; },
  get recentQueuesDialog() { return recentQueuesDialog; },
  get removeKey() { return removeKey; },
  get renderQueue() { return renderQueue; },
  get reportNow() { return reportNow; }, set reportNow(v) { reportNow = v; },
  get reportSoon() { return reportSoon; }, set reportSoon(v) { reportSoon = v; },
  get reportStopped() { return reportStopped; }, set reportStopped(v) { reportStopped = v; },
  get restart() { return restart; }, set restart(v) { restart = v; },
  get restored() { return restored; }, set restored(v) { restored = v; },
  get restoreQueue() { return restoreQueue; }, set restoreQueue(v) { restoreQueue = v; },
  get resume() { return resume; }, set resume(v) { resume = v; },
  get savePos() { return savePos; }, set savePos(v) { savePos = v; },
  get saveQueue() { return saveQueue; }, set saveQueue(v) { saveQueue = v; },
  get schedulePreload() { return schedulePreload; }, set schedulePreload(v) { schedulePreload = v; },
  get seekTo() { return seekTo; }, set seekTo(v) { seekTo = v; },
  get setArt() { return setArt; },
  get showVolume() { return showVolume; },
  get setMode() { return setMode; }, set setMode(v) { setMode = v; },
  get setRepeat() { return setRepeat; }, set setRepeat(v) { setRepeat = v; },
  get setShuffle() { return setShuffle; },
  get showTrack() { return showTrack; },
  get shuffleAround() { return shuffleAround; },
  get srcTag() { return srcTag; },
  get step() { return step; }, set step(v) { step = v; },
  get stepBook() { return stepBook; },
  get stopPlayer() { return stopPlayer; }, set stopPlayer(v) { stopPlayer = v; },
  get syncLyrics() { return syncLyrics; },
  get tellFailed() { return tellFailed; },
  get togglePlay() { return togglePlay; }, set togglePlay(v) { togglePlay = v; },
  get updateAhead() { return updateAhead; }, set updateAhead(v) { updateAhead = v; },
  get volume() { return volume; },
  get watchEnd() { return watchEnd; }, set watchEnd(v) { watchEnd = v; },
});
