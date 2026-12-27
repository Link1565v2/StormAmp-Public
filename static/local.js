"use strict";
// Music on the phone itself (2026-11-12), in the Android app only (LocalMusic.kt does the work):
// Library › On This Phone, by artist, album and song, and the phone's .m3u/.m3u8 playlists (read
// afresh each time one's opened, never copied into StormAmp's); and, if Settings says, the phone's
// songs in library search, marked Phone. They play in the app's own player like the library's.
//
// Nothing about them goes to the server: names, paths, tags and plays stay on the phone. The phone
// is asked through the app (StormAmpApp.localCall, answered by ppeLocalDone), the app's player
// leaves them out of what it tells the server (Hub.kt, Remote.kt), and player.js asks nothing of
// the server for them (isLocal). As a last guard, any request this page makes that carries a phone
// song (its "lcl_" key, a content:// link or "local":true) is stopped here, and said so in the log.
//
// Phone Playlists (2026-11-12): playlists made here and kept by the app on the phone (PhonePlaylists.kt),
// holding phone songs and the library's together. Never sent to the server or put in Plex: the library's
// songs in them play as usual (Plex hears of those as of any), but the playlist itself, its name and what's
// in it, stays on the phone ("lpl_" ids, stopped by the guard too). They play "from" Phone Playlist.
// In the Windows app (2026-11-13: window.StormAmpPC, PcMusic.cs and PcPlaylists.cs) the same, as Music on This PC:
// the songs in the folders the person has chosen (never the whole PC), and PC Playlists. The words say "this PC"
// there (lmWords, app.js: names and titles kept as they are, `esc` marking them so), and choosing a folder is the
// PC's "allowing".
((escG, toastG, dialogG) => {
  const A = window.StormAmpApp || window.StormAmpPC;
  if (!A || typeof A.localMusic !== "function" || !A.localMusic()) return;
  const PC = !window.StormAmpApp;
  // (anything from the music, the person's names: marked so "phone" in them stays as it is)
  const esc = PC ? (s) => escG(s).replace(/hone/gi, (m) => m[0] + "\u2063" + m.slice(1)) : escG;
  const W = PC ? (h) => lmWords(h).replace(/\u2063/g, "") : (h) => h;
  const toast = (m, ...r) => toastG(W(m), ...r);
  const dialog = (t, h, o) => dialogG(W(t), W(h), o);
  document.body.classList.add("has-local");          // (offline mode keeps the Library tab for On This Phone: style.css)

  // ---------------------------------------------------------------- the guard on the way out
  const MARKS = [/\blc[ld]_\d+/, /\blpl_\d+/, /content:\/\//i, /"local"\s*:\s*true/];
  const text = (x) => {
    if (x == null) return "";
    if (typeof x === "string") return x;
    if (x instanceof URLSearchParams) return x.toString();
    if (typeof FormData !== "undefined" && x instanceof FormData) return [...x.entries()].map((e) => e.join("=")).join("&");
    if (x instanceof Blob || x instanceof ArrayBuffer || ArrayBuffer.isView(x)) return "";   // (files and audio: none of ours)
    try { return String(x); } catch { return ""; }
  };
  const carries = (...xs) => xs.some((x) => { const s = text(x); return !!s && MARKS.some((m) => m.test(s)); });
  const G = { blocked: 0 };
  const stop = (url) => {
    G.blocked++;
    console.warn(W("[StormAmp] Not sent: it's about music on this phone, which stays on it:"), String(url).split("?")[0]);
  };
  const fetch0 = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const url = typeof input === "string" ? input : input?.url ?? String(input);
    if (carries(url, init?.body)) { stop(url); return Promise.reject(new TypeError("That's about music on this phone, so it isn't sent to StormAmp")); }
    return fetch0(input, init);
  };
  const open0 = XMLHttpRequest.prototype.open, send0 = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, url, ...rest) { this.__lmUrl = url; return open0.call(this, m, url, ...rest); };
  XMLHttpRequest.prototype.send = function (body) {
    if (carries(this.__lmUrl, body)) { stop(this.__lmUrl); throw new TypeError("That's about music on this phone, so it isn't sent to StormAmp"); }
    return send0.call(this, body);
  };
  if (navigator.sendBeacon) {
    const beacon0 = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, data) => (carries(url, data) ? (stop(url), false) : beacon0(url, data));
  }

  // ---------------------------------------------------------------- asking the phone
  let seq = 0;
  const waiting = new Map();
  window.ppeLocalDone = (id, data) => { const w = waiting.get(id); if (w) { waiting.delete(id); w(data); } };
  const ask0 = (start) => new Promise((res) => { const id = ++seq; waiting.set(id, res); try { start(id); } catch (e) { waiting.delete(id); res({ error: e.message }); } });
  const call = (fn, arg = {}) => ask0((id) => A.localCall(id, fn, JSON.stringify(arg))).then((d) => {
    if (d?.error) { const e = new Error(d.error === "denied" ? (PC ? "No music folder is chosen on this PC" : "StormAmp isn't allowed to read the music on this phone") : d.error); e.denied = d.error === "denied"; throw e; }
    return d;
  });
  const L = { st: null, tab: "artists", list: [], from: "", cache: new Map(), refused: null };
  try { L.tab = localStorage.getItem("ppe.lmTab") || "artists"; } catch {}
  const cached = async (fn, arg) => {
    const k = fn + JSON.stringify(arg || {});
    const c = L.cache.get(k);
    if (c && Date.now() - c.at < 60000) return c.d;
    const d = await call(fn, arg);
    L.cache.set(k, { d, at: Date.now() });
    return d;
  };
  const forget = () => L.cache.clear();
  async function status() { try { L.st = await call("status"); } catch { L.st = { granted: false }; } return L.st; }

  // Android's question (only when asked for: opening On This Phone, or turning on its search in Settings),
  // after StormAmp's own word on why (2026-11-12, as the owner asked). "Not Now" asks nothing, and opening
  // On This Phone doesn't put it again while the app's open (its Allow Access button does)
  async function explain() {
    const ok = await dialog("Access to Music on This Device", `<p>StormAmp requires permission to access the music and audio files stored on this device in order to play them.</p>` +
      `<p>No information about the files on your device is transmitted to StormAmp's servers. This permission is used solely to enable this feature.</p>` +
      `<p class="muted small">Android will request your permission next.</p>`, { ok: "Continue", cancel: "Not Now" });
    if (!ok) L.notNow = true;
    return !!ok;
  }
  async function ask() {
    try { if (A.localGranted()) { forget(); await status(); return true; } } catch {}
    if (PC) {                                         // (on a PC: a music folder chosen)
      const r = await ask0((id) => A.localPickFolder(id));
      if (r?.error) toast(r.error, 6000);
      forget(); await status();
      return !!L.st?.granted;
    }
    if (!(await explain())) { L.refused = null; return false; }
    const r = await ask0((id) => A.localAsk(id));
    L.refused = r?.granted ? null : r?.forever ? "forever" : "no";
    forget(); await status();
    return !!r?.granted;
  }

  // ---------------------------------------------------------------- pieces
  const PHONE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.2"/><path d="M10.5 18.5h3"/></svg>`;
  const PC_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4" width="19" height="12.5" rx="1.8"/><path d="M8.5 20.5h7"/><path d="M12 16.5v4"/></svg>`;
  const ICON = PC ? PC_SVG : PHONE_SVG;
  const tag = PC ? `<span class="src-tag local" title="In your music folders on this PC">PC</span>` : `<span class="src-tag local" title="Stored on this phone">Phone</span>`;
  const img = (id, cls = "") => id ? `<img class="art ${cls}" alt="" data-lm-art="${esc(id)}">` : `<span class="art ${cls}"></span>`;
  const mark = PC ? (s) => String(s ?? "").replace(/hone/gi, (m) => m[0] + "\u2063" + m.slice(1)) : (s) => s;
  const lim = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  const artistRow = (a) => `<div class="br-row" data-lm-artist="${esc(a.key)}" data-label="${esc(a.name)}">${img(a.lart, "round")}` +
    `<div class="meta"><div>${esc(a.name)}</div><div class="muted small">${plural(a.albums, "album")} · ${plural(a.tracks, "song")}</div></div><span class="chev">›</span></div>`;
  const albumRow = (a) => `<div class="br-row" data-lm-album="${esc(a.key)}" data-label="${esc(a.title)}">${img(a.lart)}` +
    `<div class="meta"><div>${esc(a.title)}</div><div class="muted small">${esc(a.artist)}${a.year ? " · " + a.year : ""} · ${plural(a.tracks, "song")}</div></div><span class="chev">›</span></div>`;
  // a song in L.list (index i): its play button and ⋮ as the library's have
  // (a library song, in a phone playlist: its own cover and tag)
  const artOf = (t) => t.local ? img(t.lart, "l-art") : artSrc(t, 120) ? `<img class="art l-art" alt="" loading="lazy" decoding="async" src="${artSrc(t, 120)}">` : `<span class="art l-art"></span>`;
  const away = (t) => S.offline && !t.local && !Offline.has(t.ratingKey);   // (offline: a library song not downloaded)
  const trackRow = (t, i, { num = false, sub = true } = {}) => `<li class="al-trk${away(t) ? " lm-away" : ""}" data-play-row="${esc(t.ratingKey)}"${away(t) ? ` title="Not downloaded"` : ""}>` +
    (num ? `<span class="br-n"><span class="pos">${t.track || ""}</span>${playBtn(t.ratingKey)}</span>` : artOf(t)) +
    `<div class="meta"><div>${mvTag(t)}${esc(t.title)}</div>${sub ? `<div class="muted small">${t.local ? tag : srcTag(t)} ${esc([t.artist, t.album].filter(Boolean).join(" · "))}</div>` : ""}</div>` +
    `<span class="muted small">${t.duration ? fmtDur(t.duration) : ""}</span>${num ? "" : playBtn(t.ratingKey)}` +
    `<button class="ghost more" data-lm-more="${i}" title="More" aria-label="More options">⋮</button></li>`;
  const actions = (n) => n ? `<div class="row pv-actions"><button class="primary" data-lm-playall>▶ Play</button><button data-lm-shuffle>Shuffle</button>` +
    `<button class="ghost" data-lm-queue title="Play next, or add to the end of the queue"><span class="hide-m">Add to Queue…</span><span class="show-m">Queue…</span></button></div>` : "";
  const head = (artHtml, title, lines, n, links = n ? `<button class="link-btn" data-lm-addall>${PL_ADD_SVG}Add to Playlist…</button>` : "") =>
    `<div class="br-head al-head">${artHtml}<div class="meta"><strong>${esc(title)}</strong>` +
    lines.map((l) => `<div class="muted small">${l}</div>`).join("") + (links ? `<div class="pv-links small">${links}</div>` : "") + `</div>${actions(n)}</div>`;

  // the covers: asked for as they come into view, a few at a time (each is made on the phone)
  let artObs = null;
  const artWant = new Set();
  let artTimer = null;
  function artFill(root) {
    const els = root.querySelectorAll("img[data-lm-art]:not([src])");
    if (!els.length) return;
    if (!artObs) artObs = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) { artObs.unobserve(e.target); artWant.add(e.target); }
      if (artWant.size && !artTimer) artTimer = setTimeout(artLoad, 30);
    }, { rootMargin: "300px" });
    for (const el of els) artObs.observe(el);
  }
  async function artLoad() {
    artTimer = null;
    const els = [...artWant].slice(0, 40);
    for (const el of els) artWant.delete(el);
    const size = 120;
    const ids = [...new Set(els.map((el) => el.dataset.lmArt))];
    let got = {};
    try { got = await cached("art", { ids, size }); } catch {}
    for (const el of els) { const u = got[el.dataset.lmArt]; if (u) el.src = u; else el.removeAttribute("data-lm-art"); }
    if (artWant.size) artTimer = setTimeout(artLoad, 30);
  }

  // ---------------------------------------------------------------- Library's row, and the pages
  window.lmRow = () => (S.pickFor || !playerBrowse() ? "" : W(
    `<div class="br-row lm-row" data-lm-open><span class="art round lm-ico">${ICON}</span><div class="meta"><div>On This Phone</div>` +
    `<div class="muted small">${PC ? "Music in your folders on this PC" : "Music stored on this phone"}: artists, albums, songs and playlists</div></div><span class="chev">›</span></div>`));

  const askCard = () => {
    if (PC) return `<div class="lm-page"><div class="br-head"><span class="art round big lm-ico">${ICON}</span><div class="meta"><strong>On This PC</strong>` +
      `<div class="muted small">Songs and playlists in your music folders on this PC, played here. They stay on the PC: nothing about them is sent to StormAmp.</div></div></div>` +
      `<p>Choose the folder your music is in. Only the folders you choose are read, never the whole PC; you can add more, or take one out, later.</p>` +
      `<p class="row"><button class="primary" data-lm-folder>Choose Music Folder…</button></p></div>`;
    const forever = L.refused === "forever";   // (known once Android's been asked this time: it says no at once)
    return `<div class="lm-page"><div class="br-head"><span class="art round big lm-ico">${PHONE_SVG}</span><div class="meta"><strong>On This Phone</strong>` +
      `<div class="muted small">Songs and playlists stored on this phone, played here. They stay on the phone: nothing about them is sent to StormAmp.</div></div></div>` +
      `<p>${forever ? "Android won't ask again. To use music on this phone, allow StormAmp to read music and audio in Android's settings for the app."
        : L.st?.asked ? "StormAmp isn't allowed to read the music on this phone." : "StormAmp needs Android's permission to read the music on this phone."}</p>` +
      `<p class="row">${forever ? `<button class="primary" data-lm-settings>Open Android Settings</button> <button data-lm-recheck>Check Again</button>`
        : `<button class="primary" data-lm-ask>Allow Access</button>`}</p></div>`;
  };

  async function root() {
    let st = await status();
    // opening it is asking for it: Android's question the first time (afterwards, a button)
    if (!PC && !st.granted && !st.asked && !L.notNow) { await ask(); st = L.st || st; }
    await loadMine();
    if (!st.granted) return askCard() + (L.mine.length ? `<div class="lm-page">${mineSection()}</div>` : "");
    const tabs = [["artists", "Artists"], ["albums", "Albums"], ["songs", "Songs"], ["playlists", "Playlists"], ...(PC ? [["folders", "Folders"]] : [])];
    if (!PC && L.tab === "folders") L.tab = "artists";
    let h = `<div class="lm-page"><div class="lm-top"><div class="seg lm-tabs">${tabs.map(([k, l]) => `<button type="button" data-lm-tab="${k}" class="${L.tab === k ? "on" : ""}">${l}</button>`).join("")}</div>` +
      `<span class="muted small">${plural(st.count || 0, "song")} on this phone</span>` +
      `<button type="button" class="ghost small" data-lm-rescan title="Look at the phone's music again">Refresh</button></div>`;
    if (L.tab === "albums") {
      const a = await cached("albums");
      h += a.length ? a.map(albumRow).join("") : `<p class="muted">No albums on this phone.</p>`;
    } else if (L.tab === "songs") {
      const t = await cached("tracks");
      L.list = t; L.from = "On This Phone";
      const n = Math.min(t.length, L.more || 300);
      h += t.length ? actions(t.length) + `<ul class="results">${t.slice(0, n).map((x, i) => trackRow(x, i)).join("")}</ul>` +
        (n < t.length ? `<p><button data-lm-more-songs>Show More (${t.length - n})</button></p>` : "") : `<p class="muted">No songs on this phone.</p>`;
    } else if (L.tab === "playlists") {
      const p = await cached("playlists");
      h += mineSection() + `<h4 class="br-sec">Playlist Files</h4>` + (p.length ? p.map((x) => `<div class="br-row" data-lm-pl="${esc(x.id)}" data-label="${esc(x.title)}"><span class="art lm-ico">${PL_SVG}</span>` +
        `<div class="meta"><div>${esc(x.title)}</div><div class="muted small">${esc(x.where)}</div></div><span class="chev">›</span></div>`).join("")
        : `<p class="muted">No .m3u or .m3u8 playlists found on this phone.</p>`);
      const fs = L.st.folders || [];
      if (PC) h += `<p class="muted small">The .m3u and .m3u8 playlists in your music folders (Folders).</p>`;
      else h += `<h4 class="br-sec">Playlist Folders</h4><p class="muted small">Android lists most playlists by itself. If one isn't here, choose the folder it's in: ` +
        `StormAmp then looks there too (and in its folders), and can play songs from there that Android doesn't list.</p>` +
        fs.map((f) => `<div class="br-row lm-folder"><div class="meta"><div>${esc(f.name)}</div></div><button class="ghost" data-lm-unfolder="${esc(f.uri)}">Remove</button></div>`).join("") +
        `<p><button data-lm-folder>Choose Folder…</button></p>`;
    } else if (L.tab === "folders") {               // (the Windows app: the music folders chosen)
      const fs = L.st.folders || [];
      h += `<p class="muted small">StormAmp reads only these folders (and the folders in them): never the rest of the PC. Nothing about them is sent to StormAmp.</p>` +
        fs.map((f) => `<div class="br-row lm-folder"><div class="meta"><div>${esc(f.name)}</div></div><button class="ghost" data-lm-unfolder="${esc(f.uri)}">Remove</button></div>`).join("") +
        `<p><button data-lm-folder>Add Folder…</button></p>`;
    } else {
      const a = await cached("artists");
      h += a.length ? a.map(artistRow).join("") : `<p class="muted">No music on this phone.</p>`;
    }
    return h + `</div>`;
  }
  const PL_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15V6"/><path d="M18.5 18a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"/><path d="M12 12H3"/><path d="M16 6H3"/><path d="M12 18H3"/></svg>`;

  async function artistPage(cur) {
    const d = await cached("artist", { key: cur.key });
    L.list = d.tracks; L.from = d.name; L.artist = d;
    return `<div class="lm-page">` + head(img(d.tracks[0]?.lart, "round big"), d.name, [`${tag} ${plural(d.albums.length, "album")} · ${plural(d.tracks.length, "song")}`], d.tracks.length) +
      (d.albums.length ? `<h4 class="br-sec">Albums <span class="muted small">${d.albums.length}</span></h4>` + d.albums.map(albumRow).join("") : "") +
      `<h4 class="br-sec">Songs <span class="muted small">${d.tracks.length}</span></h4><ul class="results">${d.tracks.map((t, i) => trackRow(t, i)).join("")}</ul></div>`;
  }
  // the page's search box (artistfind.js): this artist's own, from what the page has. Nothing leaves the phone
  window.lmArtistFind = (q) => {
    const m = TF.matcher(q), d = L.artist; if (!m || !d) return "";
    const al = d.albums.filter((a) => m(a.title)), tr = d.tracks.map((t, i) => [t, i]).filter(([t]) => m([t.title, t.album, (t.artist || "").replace(d.name, "")].filter(Boolean).join(" ")));   // (a guest's name, not their own)
    return W((al.length ? `<h4 class="br-sec">Albums <span class="muted small">${al.length}</span></h4>` + al.map(albumRow).join("") : "") +
      (tr.length ? `<h4 class="br-sec">Songs <span class="muted small">${tr.length}</span></h4><ul class="results">${tr.map(([t, i]) => trackRow(t, i)).join("")}</ul>` : ""));
  };
  window.lmArtFill = (el) => artFill(el);
  async function albumPage(cur) {
    const d = await cached("album", { key: cur.key });
    const a = d.album;
    L.list = d.tracks; L.from = a.title;
    const discs = new Set(d.tracks.map((t) => t.disc || 1)).size > 1;
    let last = null;
    return `<div class="lm-page">` + head(img(a.lart, "big"), a.title,
      [`<a href="#" data-lm-artist="${esc(a.lartist)}" data-label="${esc(a.artist)}">${esc(a.artist)}</a>`,
        `${tag} ${a.year ? a.year + " · " : ""}${plural(a.tracks, "song")}${a.duration ? " · " + fmtLong(a.duration) : ""}`], d.tracks.length) +
      `<ul class="results al-list">${d.tracks.map((t, i) => {
        const disc = discs && t.disc !== last ? `<li class="br-disc">Disc ${t.disc || 1}</li>` : ""; last = t.disc;
        return disc + trackRow(t, i, { num: true, sub: t.artist !== a.artist });
      }).join("")}</ul></div>`;
  }
  // read now, every time it's opened (the file may have changed): never kept in StormAmp's playlists
  async function playlistPage(cur) {
    const d = await call("playlist", { id: cur.key });
    const found = d.items.filter((x) => x.track).map((x) => x.track);
    L.list = found; L.from = d.title;
    let k = 0;
    const rows = d.items.map((x) => x.track ? trackRow(x.track, k++)
      : `<li class="lm-missing" title="${esc(x.entry)}"><span class="l-art"></span><div class="meta"><div>${esc(x.label || x.entry.split(/[\\/]/).pop())}</div>` +
        `<div class="muted small">Not on this phone: ${esc(lim(x.entry, 90))}</div></div></li>`).join("");
    return `<div class="lm-page">` + head(`<span class="art big lm-ico">${PL_SVG}</span>`, d.title,
      [`${tag} ${esc(d.where)}`, `${plural(d.found, "song")}${d.missing ? ` · ${d.missing} not on this phone` : ""} · read from the file just now`], found.length) +
      (d.items.length ? `<ul class="results">${rows}</ul>` : `<p class="muted">This playlist is empty.</p>`) + `</div>`;
  }

  // ---------------------------------------------------------------- Phone Playlists (PhonePlaylists.kt)
  const srv = () => S.status?.machineId || "";
  L.mine = [];
  async function loadMine() {
    let l;
    try { l = await call("pl.list"); } catch { return L.mine; }
    const was = JSON.stringify(L.mine);
    L.mine = Array.isArray(l) ? l : [];
    if (JSON.stringify(L.mine) !== was && typeof renderPlaylists === "function") try { renderPlaylists(); } catch {}
    return L.mine;
  }
  const mineRow = (p) => `<div class="br-row" data-lm-mine="${esc(p.id)}" data-label="${esc(p.name)}"><span class="art lm-ico">${PL_SVG}</span>` +
    `<div class="meta"><div>${esc(p.name)}</div><div class="muted small">${plural(p.count, "song")}</div></div><span class="chev">›</span></div>`;
  const mineSection = () => `<h4 class="br-sec">Phone Playlists</h4>` +
    (L.mine.length ? L.mine.map(mineRow).join("") : `<p class="muted small">Playlists made here and kept on this phone, with songs on the phone and from your library together. ` +
      `Nothing about them goes to StormAmp. Add songs to one from a song's ⋮ › Add to Playlist…</p>`) +
    `<p><button data-lm-newpl>New Playlist…</button></p>`;
  const WHY = { gone: "Not on this phone any more", noperm: PC ? "On this PC: no music folder is chosen now" : "On this phone: StormAmp isn't allowed to read its music", server: "From another library" };
  const dlIdOf = (id) => "ph-" + id;
  const libSongs = (d) => d.items.filter((x) => x.kind === "plex" && x.track && /^\d+$/.test(String(x.track.ratingKey))).map((x) => x.track);
  const dlEntry = (id, d) => ({ id: dlIdOf(id), kind: "phone", ref: id, title: d.name, tracks: libSongs(d) });
  // (the same songs as downloaded, in another order: as downloaded, so it isn't "Update" for a move alone)
  const asKept = (e) => {
    const l = Offline.list(e.id); if (!l) return e;
    const rks = new Set(e.tracks.map((t) => String(t.ratingKey)));
    return l.tracks.length === rks.size && l.tracks.every((t) => rks.has(String(t.ratingKey))) ? { ...e, tracks: l.tracks } : e;
  };
  const dlLabel = (e) => {
    const st = dlState(e.id, asKept(e).tracks);
    return st.job || st.stored ? st.label : `↓ Download Library Songs (${e.tracks.length.toLocaleString()})`;
  };
  // a downloaded one brought up to date (not for a new order alone: the playlist itself says the order)
  async function dlSync(id, d) {
    if (S.offline || !Offline.can || Offline.job(dlIdOf(id))) return;
    const l = Offline.list(dlIdOf(id)); if (!l) return;
    d = d || await call("pl.get", { id, srv: srv() }).catch(() => null); if (!d) return;
    const e = dlEntry(id, d), was = new Set(l.tracks.map((t) => String(t.ratingKey)));
    const same = e.tracks.length === was.size && e.tracks.every((t) => was.has(String(t.ratingKey)));
    if (same && l.title === e.title && e.tracks.every((t) => Offline.has(t.ratingKey))) return;
    Offline.download(e, PS.quality, { quiet: true });   // (brought up to date by itself: no toast)
  }
  // the button as the download goes
  Offline.onChange(() => {
    const b = document.querySelector("#brBody [data-lm-dl]");
    if (b && L.dl) b.textContent = dlLabel(L.dl);
  });
  async function minePage(cur) {
    const d = await call("pl.get", { id: cur.key, srv: srv() });
    L.dl = dlEntry(cur.key, d);
    setTimeout(() => dlSync(cur.key, d));
    const found = [];
    L.mineAt = [];          // (each song's entry in the playlist, for Move and Remove)
    const rows = d.items.map((x) => {
      if (!x.track) return `<li class="lm-missing"><span class="l-art"></span><div class="meta"><div>${esc(x.label)}</div>` +
        `<div class="muted small">${esc(WHY[x.why] || "Can't be played")}</div></div><button class="ghost small" data-lm-mrm="${x.n}" data-was="${esc(x.was)}">Remove</button></li>`;
      L.mineAt.push(x);
      return trackRow(x.track, found.push(x.track) - 1);
    }).join("");
    L.list = found; L.from = "Phone Playlist"; L.mineD = d;
    const nPhone = d.items.filter((x) => x.kind !== "plex").length;
    return `<div class="lm-page">` + head(`<span class="art big lm-ico">${PL_SVG}</span>`, d.name,
      [`${tag} Phone Playlist · ${plural(d.items.length, "song")}${nPhone && nPhone < d.items.length ? ` (${nPhone} on the phone)` : ""}` +
        `${d.missing ? ` · ${d.missing} can't be played` : ""}`, "Kept on this phone only"], found.length,
      (L.dl.tracks.length && ((!S.offline && Offline.can) || Offline.list(L.dl.id)) ? `<button class="link-btn" data-lm-dl>${esc(dlLabel(L.dl))}</button>` : "") +
      `<button class="link-btn" data-lm-rename>Rename…</button><button class="link-btn" data-lm-delete>Delete…</button>`) +
      (d.items.length ? `<ul class="results">${rows}</ul>` : `<p class="muted">This playlist is empty. Add songs from a song's ⋮ › Add to Playlist…</p>`) + `</div>`;
  }
  // act(name): what's done with it, with the window still open - so a name it won't take, or a failure, is said there
  // and the name stays as typed (23 Dec 2026). The answer is act's (or the name, with none).
  async function askName(title, was = "", act = null) {
    let got = null;
    const body = await dialog(title, `<p><input id="dLmName" style="width:100%" maxlength="120" placeholder="Playlist name" value="${esc(was)}"></p>`,
      { ok: "Save", onOpen: (b) => setTimeout(() => b.querySelector("#dLmName")?.select()),
        check: async (b) => {
          const n = b.querySelector("#dLmName").value.trim();
          if (!n) return "The playlist needs a name.";
          if (!act) { got = n; return ""; }
          try { got = await act(n); } catch (e) { return e.message; }
        } });
    return body ? got : null;
  }
  const said = (r) => `Added ${plural(r.added, "song")} to “${mark(r.name)}” ✓` + (r.already ? ` (${r.already} already there)` : "") +
    (r.cant ? ` · ${r.cant} can't go in a phone playlist (only songs on the phone or in your library can)` : "");
  // app.js's Add to Playlist: the phone's ones as choices, and adding to them
  window.lmAddOpts = () => W(`<optgroup label="Phone Playlists (on this phone)">` +
    L.mine.map((p) => `<option value="phone:${esc(p.id)}">${esc(p.name)} (${p.count})</option>`).join("") +
    `<option value="phone:new">New phone playlist…</option></optgroup>`);
  window.lmAddTo = async (value, tracks, name) => {
    const id = String(value).replace(/^phone:/, "");
    // (5 Dec: a song lent by a phone to this player isn't a file on this device, nor in the library: in no playlist here)
    if (tracks.some((t) => t?.lent)) {
      tracks = tracks.filter((t) => !t?.lent);
      if (!tracks.length) return toast("Songs lent by your phone can't go in a playlist here", 6000);
    }
    try {
      let r;
      if (id === "new") {
        r = name ? await call("pl.create", { name, tracks, srv: srv() })
          : await askName("New Phone Playlist", "", (n) => call("pl.create", { name: n, tracks, srv: srv() }));
        if (!r) return;
      } else { r = await call("pl.add", { id, tracks, srv: srv() }); dlSync(id); }   // (downloaded: the new library songs fetched)
      toast(r.added || !r.already ? said(r) : tracks.length === 1 ? `Already in “${mark(r.name)}”` : `All of these are already in “${mark(r.name)}”`, 6000);
      S.lastAddTo = "phone:" + r.id;
      await loadMine();
      const cur = S.br?.stack?.[S.br.stack.length - 1];
      if (cur?.view?.startsWith("lm") && !$("#viewLibrary").hidden) renderBrowse();
    } catch (e) { toast("Couldn't add: " + e.message, 6000); }
  };
  // Play From… (playfrom.js, 2026-11-20): the phone's own playlists with what's in each, read here on the
  // phone (nothing about them or the song goes to StormAmp), and one played from a song in it. `list` and
  // `i` are as the playlist's page has them (its songs that can be played, L.list), so it's as a tap there.
  window.lmMineAll = async () => {
    await loadMine();
    const all = await Promise.all(L.mine.map((p) => call("pl.get", { id: p.id, srv: srv() }).then((d) => ({ id: p.id, name: p.name, items: d.items || [] }), () => null)));
    return all.filter(Boolean);
  };
  window.lmPlayFrom = (id, name, list, i, rest) => {
    window.LocalUI.go("lmMine", id, name);
    if (!rest) return play(list, i, "Phone Playlist");
    if (S.offline) {           // (the rest shuffled: what play() does offline, then shuffle on)
      const want = list[i]; list = list.filter((t) => !away(t)); i = list.indexOf(want);
      if (i < 0) return toast("That song isn't downloaded");
    }
    setShuffle(true);
    playQueue(list, i, "Phone Playlist");
  };
  // the main list of playlists: a group for the phone's (app.js renderPlaylists)
  window.lmPlGroup = (match) => {
    const l = L.mine.filter((p) => match(p.name));
    return l.length ? plGroup("phone", W("Phone Playlists"), l.map((p) => `<li data-lmpl="${esc(p.id)}" data-label="${esc(p.name)}" title="${W("Kept on this phone")}">` +
      `<span class="pl-art lm-plart">${PL_SVG}</span><span class="t">${esc(p.name)}</span>${Offline.list(dlIdOf(p.id)) ? `<span class="dl-mark" title="Its library songs are downloaded">↓</span>` : ""}<span class="n">${p.count.toLocaleString()}</span></li>`).join(""), l.length) : "";
  };
  $("#plList").addEventListener("click", (ev) => {
    const li = ev.target.closest("li[data-lmpl]"); if (!li) return;
    ev.preventDefault(); ev.stopPropagation();
    window.LocalUI.go("lmMine", li.dataset.lmpl, li.dataset.label);
  }, true);
  loadMine();

  // renderBrowse (app.js) hands the "lm…" pages here
  window.lmRender = async (cur) => {
    let h;
    try {
      h = cur.view === "lmArtist" ? await artistPage(cur) : cur.view === "lmAlbum" ? await albumPage(cur)
        : cur.view === "lmPlaylist" ? await playlistPage(cur) : cur.view === "lmMine" ? await minePage(cur) : await root();
    } catch (e) {
      if (e.denied) { L.st = { ...(L.st || {}), granted: false }; h = askCard(); }
      else h = `<div class="lm-page"><p class="muted">${esc(e.message)}</p></div>`;
    }
    setTimeout(() => { artFill($("#brBody")); markPlaying(); });
    return W(h);
  };

  // ---------------------------------------------------------------- library search's phone part
  const on = () => { try { return A.localSearch() && A.localGranted(); } catch { return false; } };
  window.lmFindSlot = (q) => (playerBrowse() && q.length >= 2 && on() ? `<div id="brLocal" class="lm-page"></div>` : "");
  let findSeq = 0;
  window.lmFind = async (q) => {
    const el = $("#brLocal"); if (!el) return;
    const my = ++findSeq;
    let d;
    try { d = await call("search", { q, n: 50 }); } catch { return; }
    if (my !== findSeq || !document.body.contains(el)) return;
    const [na, nal, nt] = d.totals || [0, 0, 0];
    if (!na && !nal && !nt) return;
    L.list = d.tracks; L.from = `Search: ${q}`;
    const more = (shown, total) => ` <span class="muted small">${total > shown ? `first ${shown} of ${total}` : total}</span>`;
    el.innerHTML = W(`<h4 class="br-sec lm-sec">${tag} On This Phone</h4>` +
      (na ? `<h4 class="br-sec br-sub">Artists${more(d.artists.length, na)}</h4>` + d.artists.map(artistRow).join("") : "") +
      (nal ? `<h4 class="br-sec br-sub">Albums${more(d.albums.length, nal)}</h4>` + d.albums.map(albumRow).join("") : "") +
      (nt ? `<h4 class="br-sec br-sub">Songs${more(d.tracks.length, nt)}</h4><ul class="results">${d.tracks.map((t, i) => trackRow(t, i)).join("")}</ul>` : ""));
    artFill(el); markPlaying();
  };

  // ---------------------------------------------------------------- taps (before app.js's own, for these pages only)
  const page = (ev) => ev.target.closest(".lm-page, [data-lm-open]");
  const play = (list, i, from, shuffle) => {
    if (S.offline) {
      const want = list[i], ok = list.filter((t) => !away(t));
      if (!shuffle && want && away(want)) return toast("That song isn't downloaded");
      if (!ok.length && list.length) return toast("None of these songs are on the phone or downloaded");
      i = Math.max(0, ok.indexOf(want)); list = ok;
    }
    if (!list.length) return toast("Nothing here to play");
    setShuffle(!!shuffle);
    playQueue(list, shuffle ? Math.floor(Math.random() * list.length) : Math.max(0, i), from);
  };
  // swipe left on a phone playlist's song (app.js swipeToRemove, touch only): asked first, taken out on the device
  // itself, then Undo adds it again and moves it back to where it was
  const swipeMine = (li) => {
    const cur = S.br.stack[S.br.stack.length - 1], b = li.querySelector("[data-lm-more]");
    const i = b ? +b.dataset.lmMore : -1;
    return cur?.view === "lmMine" && i >= 0 && !li.closest("#brLocal") && L.mineAt?.[i] && L.list?.[i] ? { cur, x: L.mineAt[i], t: L.list[i] } : null;
  };
  swipeToRemove($("#brBody"), "li.al-trk", (li) => !!swipeMine(li), async (li) => {
    const m = swipeMine(li); if (!m) return false;
    const { cur, x, t } = m, name = L.mineD?.name || cur.label || "this playlist";
    if (!(await swipeAsk(t, name)) || S.br.stack[S.br.stack.length - 1] !== cur) return false;
    await call("pl.remove", { id: cur.key, n: x.n, was: x.was });   // (a playlist changed meanwhile: it says so, and nothing's taken out)
    await loadMine(); await renderBrowse();
    toast(`Removed “${t.title}” from “${name}”`, 8000, ["Undo", async () => {
      try {
        const r = await call("pl.add", { id: cur.key, tracks: [t], srv: srv() });
        if (!r.added) return toast(r.already ? `“${t.title}” is already back` : `Couldn't put “${t.title}” back`, 6000);
        const d = await call("pl.get", { id: cur.key, srv: srv() }), last = d.items.length - 1;
        if (x.n < last) await call("pl.move", { id: cur.key, n: last, was: d.items[last].was, to: x.n });
        await loadMine();
        if (S.br.stack[S.br.stack.length - 1] === cur) await renderBrowse();
        toast(`Put “${t.title}” back ✓`);
      } catch (e) { toast("Couldn't put it back: " + e.message, 6000); }
    }]);
    return true;
  });
  $("#brBody").addEventListener("click", async (ev) => {
    if (!page(ev)) return;
    const t = ev.target;
    const hit = (sel) => t.closest(sel);
    let b;
    if (hit("[data-lm-open]")) { ev.preventDefault(); ev.stopPropagation(); return brGo({ view: "lm", label: W("On This Phone") }); }
    // (links and buttons elsewhere in a slot's rows aren't ours)
    if (!t.closest("[data-lm-tab], [data-lm-artist], [data-lm-album], [data-lm-pl], [data-lm-more], [data-lm-playall], [data-lm-shuffle], [data-lm-queue], " +
      "[data-lm-ask], [data-lm-settings], [data-lm-recheck], [data-lm-folder], [data-lm-unfolder], [data-lm-rescan], [data-lm-more-songs], " +
      "[data-lm-mine], [data-lm-newpl], [data-lm-addall], [data-lm-mrm], [data-lm-rename], [data-lm-delete], [data-lm-dl], .play, .al-trk")) return;
    ev.preventDefault(); ev.stopPropagation();
    if ((b = hit("[data-lm-tab]"))) { L.tab = b.dataset.lmTab; L.more = 0; try { localStorage.setItem("ppe.lmTab", L.tab); } catch {} return renderBrowse(0); }
    if ((b = hit("[data-lm-artist]"))) return brGo({ view: "lmArtist", key: b.dataset.lmArtist, label: b.dataset.label });
    if ((b = hit("[data-lm-album]"))) return brGo({ view: "lmAlbum", key: b.dataset.lmAlbum, label: b.dataset.label });
    if ((b = hit("[data-lm-pl]"))) return brGo({ view: "lmPlaylist", key: b.dataset.lmPl, label: b.dataset.label });
    if ((b = hit("[data-lm-mine]"))) return brGo({ view: "lmMine", key: b.dataset.lmMine, label: b.dataset.label });
    if ((b = hit("[data-lm-more]"))) {
      const i = +b.dataset.lmMore;
      const cur = S.br.stack[S.br.stack.length - 1];
      // (in a phone playlist: moving it, taking it out)
      const x = cur?.view === "lmMine" && !b.closest("#brLocal") ? L.mineAt?.[i] : null;
      const change = (fn, to) => call(fn, { id: cur.key, n: x.n, was: x.was, to }).then(() => (loadMine(), renderBrowse()), (e) => toast(e.message, 6000));   // (renderBrowse: minePage brings its download up to date)
      const last = (L.mineD?.items.length || 1) - 1;
      return trackMenu(b, L.list[i], x ? [
        x.n > 0 && ["Move Up", () => change("pl.move", x.n - 1)],
        x.n < last && ["Move Down", () => change("pl.move", x.n + 1)],
        x.n > 1 && ["Move to Top", () => change("pl.move", 0)],
        x.n < last - 1 && ["Move to Bottom", () => change("pl.move", last)],
        ["Remove from Playlist", () => change("pl.remove")],
      ] : []);
    }
    if (hit("[data-lm-newpl]")) {
      const r = await askName("New Phone Playlist", "", (n) => call("pl.create", { name: n, tracks: [], srv: srv() })); if (!r) return;
      await loadMine(); return brGo({ view: "lmMine", key: r.id, label: r.name });
    }
    if (hit("[data-lm-addall]")) return addToPlaylist(L.list.slice());
    if ((b = hit("[data-lm-mrm]"))) {
      const cur = S.br.stack[S.br.stack.length - 1];
      await call("pl.remove", { id: cur.key, n: +b.dataset.lmMrm, was: b.dataset.was }).catch((e) => toast(e.message, 6000));
      loadMine(); return renderBrowse();
    }
    if (hit("[data-lm-dl]")) {
      if (!L.dl) return;
      if (S.offline && !Offline.job(L.dl.id)) return toast("Downloading needs a connection");
      return toggleDownload(asKept(L.dl));                   // (app.js: download, stop, or (downloaded) remove)
    }
    if (hit("[data-lm-rename]")) {
      const cur = S.br.stack[S.br.stack.length - 1];
      const r = await askName("Rename Playlist", L.mineD?.name || cur.label, (n) => call("pl.rename", { id: cur.key, name: n })); if (!r) return;
      cur.label = r.name; await loadMine(); return renderBrowse();
    }
    if (hit("[data-lm-delete]")) {
      const cur = S.br.stack[S.br.stack.length - 1];
      const ok = await dialog("Delete Playlist?", `<p>Delete “${esc(L.mineD?.name || cur.label)}”? It's kept only on this phone, so it can't be brought back. ` +
        `The songs themselves stay where they are.</p>`, { ok: "Delete" });
      if (!ok) return;
      try { await call("pl.delete", { id: cur.key }); } catch (e) { return toast(e.message, 6000); }
      const had = !!Offline.list(dlIdOf(cur.key));
      if (Offline.job(dlIdOf(cur.key))) Offline.cancel(dlIdOf(cur.key));
      if (had) await Offline.remove(dlIdOf(cur.key)).catch(() => {});   // (its songs: kept if another download has them)
      await loadMine(); toast(had ? "Deleted, and its download" : "Deleted");
      S.br.stack.pop(); return renderBrowse();
    }
    if (hit("[data-lm-playall]")) return play(L.list, 0, L.from, false);
    if (hit("[data-lm-shuffle]")) return play(L.list, 0, L.from, true);
    if ((b = hit("[data-lm-queue]"))) return queueMenu(b, L.list, []);
    if (hit("[data-lm-ask]")) { await ask(); return renderBrowse(); }
    if (hit("[data-lm-settings]")) return A.localAppSettings();
    if (hit("[data-lm-recheck]")) { forget(); L.refused = null; return renderBrowse(); }
    if (hit("[data-lm-folder]")) {
      const r = await ask0((id) => A.localPickFolder(id));
      if (r?.error) toast(r.error, 6000); else if (r?.ok) toast(PC ? `“${mark(r.name)}” is one of your music folders now ✓` : `StormAmp looks for playlists in “${r.name}” too`, 6000);
      if (r?.ok && PC) await call("rescan").catch(() => {});
      forget(); return renderBrowse();
    }
    if ((b = hit("[data-lm-unfolder]"))) {
      if (PC && !(await dialog("Remove Music Folder?", `<p>StormAmp stops reading “${esc(b.dataset.lmUnfolder)}”. The folder and its songs stay as they are on the PC.</p>`, { ok: "Remove" }))) return;
      await call("removeFolder", { uri: b.dataset.lmUnfolder }).catch(() => {}); forget(); return renderBrowse();
    }
    if (hit("[data-lm-rescan]")) { forget(); await call("rescan").catch(() => {}); toast("Looked at the phone's music again"); return renderBrowse(); }
    if (hit("[data-lm-more-songs]")) { L.more = (L.more || 300) + 500; return renderBrowse(); }
    // a song: its play button, or (on a phone) the row
    const pb = hit(".play") || (isTouch() && !hit("button, a") && hit(".al-trk")?.querySelector(".play"));
    if (pb) {
      // (a search's songs are the slot's own list; elsewhere the page's)
      const i = L.list.findIndex((x) => String(x.ratingKey) === pb.dataset.play);
      if (i >= 0) play(L.list, i, L.from, false);
    }
  }, true);

  // when the app comes back (Android's settings changed, files added): looked at afresh
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    forget();
    const cur = S.br?.stack?.[S.br.stack.length - 1];
    if (cur?.view?.startsWith("lm") && !$("#viewLibrary").hidden) renderBrowse();
  });

  // for player.js (Settings, a phone song's ⋮) and tests
  const rep = { of: null, twice: new Set() };       // (LocalUI.repeated's count, for the list it was made from)
  window.LocalUI = {
    ask: () => ask().then((ok) => { if (!ok) toast(PC ? "No music folder chosen: PC songs won't show in search" : L.refused === "forever" ? "Android won't ask again: allow StormAmp to read music in Android's settings for the app" : "Not allowed: phone songs won't show in search", 8000); return ok; }),
    // (Settings › This App › Music Folders, in the Windows app)
    folders: () => { L.tab = "folders"; goLibrary().then((ok) => ok && (S.br.stack.length = 1, brGo({ view: "lm", label: W("On This Phone") }))); },
    go: (view, key, label) => { goLibrary().then((ok) => ok && (S.br.stack.length = 1, brGo({ view: "lm", label: W("On This Phone") }), brGo({ view, key, label }))); },
    get blocked() { return G.blocked; },
    trackAt: (i) => L.list?.[i] || null,           // (a song's row, by its index: multisel.js)
    // (audit 18 Dec, for multisel.js: is this song in the list on show more than once? Only then does its row number
    // tell its copies apart; counted once for each list)
    repeated: (t) => {
      if (rep.of !== L.list) {
        const once = new Set(), twice = new Set();
        for (const x of L.list || []) { const k = String(x?.ratingKey); (once.has(k) ? twice : once).add(k); }
        rep.of = L.list; rep.twice = twice;
      }
      return rep.twice.has(String(t?.ratingKey));
    },
  };
})(esc, toast, dialog);
