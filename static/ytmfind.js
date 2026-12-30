"use strict";
// YouTube Music in the library's search (2026-11-28): "On YouTube Music", after "On Tidal". Its songs
// and albums (searched by the server signed out: app.py /api/ytmfind), each marked if the library has it.
// ▶ Preview opens its own screen with YouTube's player on it - nothing of StormAmp's laid over it or
// playing beside it, as YouTube's embed rules ask - and Download (the owner, or those allowed:
// Settings › People) has the server fetch the song's audio with yt-dlp into the music folder,
// tagged, for Plex to add (ytdl.py). The section folds away like Tidal's (app.js svcHead), and a
// folded one isn't searched.
(() => {
  const on = () => !!S.can?.ytmSearch && !S.pickFor && !S.offline;
  const dlOn = () => !!S.can?.ytmDownload && !S.offline;
  const YTM_IMG = (u) => (u ? extImg("ytm", u) : "");
  const ST_TEXT = { queued: "waiting to download", downloading: "downloading…", tagging: "tagging…",
    finished: "downloaded: Plex is adding it", failed: "download failed" };
  let found = null;                // {q, d, error}
  const seen = {};                 // id -> song shown (for its buttons)
  const albums = {};               // album id -> {d, error, open}
  const st = {};                   // id -> {state, error, note}
  const albumById = {};             // album id -> album shown (search or artist page: for Download Album)
  let poll = null;
  let artistSec = null;            // the artist page's section (ytmLibArtist), drawn again with the search's
  const vst = {};                  // music video id -> {state, error, note} (ytvideo.js, 16 Dec 2026)
  const vOn = () => typeof YTV !== "undefined" && YTV.on();

  window.ytmFindSlot = (q) => (on() && q.length >= 2 ? `<div id="brYtm" class="ytm-sec"></div>` : "");
  const head = (extra = "") => svcHead("ytm", "On YouTube Music", extra);

  window.ytmFind = async (q) => {
    const el = $("#brYtm");
    if (!el) return;
    if (svcFolded("ytm")) { el.innerHTML = head(); return; }
    if (found?.q === q && found.d) return render();
    found = { q, d: null, error: null };
    el.innerHTML = head() + `<p class="muted small">Searching YouTube Music…</p>`;
    try { found.d = await api("/api/ytmfind?q=" + encodeURIComponent(q)); }
    catch (e) { found.error = e.message; }
    if (found?.q === q) render();
  };

  const stTag = (id, have) => {
    const s = st[id];
    if (!s?.state || (have && s.state === "finished")) return "";
    const text = s.state === "finished" && s.note ? s.note : ST_TEXT[s.state] || s.state;
    return ` <span class="tdr-st s-${esc(s.state === "failed" ? "error" : s.state === "finished" ? "finished" : "processing")}"` +
      `${s.error ? ` title="${esc(s.error)}"` : ""}>${esc(text)}</span>`;
  };
  const badge = (have) => `<span class="src-tag ytm in-row" title="${have ? "On YouTube Music. You have this in your library too" : "On YouTube Music, not in your library"}">YT Music</span>`;
  const art = (u) => (u ? `<img class="l-art" loading="lazy" decoding="async" alt="" src="${YTM_IMG(u)}">` : `<span class="l-art"></span>`);

  // An artist here, by their page's id (2026-12-27, the user: "youtube music results need an artist page like tidal"):
  // the first one credited with a page, for "Go to ..." in a ⋮; and a row's artists, each with a page a link to it
  const mainOf = (x) => (x?.credits || []).find((c) => c.id) || null;
  const goArtist = (id, name) => brGo({ view: "ytmArtist", key: id, label: name });
  const onTheirs = (id) => { const c = S.br.stack[S.br.stack.length - 1]; return c?.view === "ytmArtist" && c.key === id; };
  const goItem = (x) => { const c = mainOf(x); return c && !onTheirs(c.id) && [`Go to ${c.name}`, () => goArtist(c.id, c.name)]; };
  const artistsHtml = (x) => (x.credits || []).length ? x.credits.map((c) => c.id && !onTheirs(c.id)
    ? `<a href="#" data-ytm-goartist="${esc(c.id)}" data-label="${esc(c.name)}">${esc(c.name)}</a>` : esc(c.name)).join(", ") : esc(x.artist || "");

  function songRow(t, num) {
    seen[t.id] = t;
    const busy = ["queued", "downloading", "tagging"].includes(st[t.id]?.state);
    const done = st[t.id]?.state === "finished";
    return `<li class="ytm-song" data-ytm-id="${esc(t.id)}">${num != null ? `<span class="br-n">${num || ""}</span>` : art(t.image)}` +
      `<div class="meta"><div>${t.lib && typeof mvTag === "function" ? mvTag(t.lib) : ""}${badge(!!t.lib)}${esc(t.title)}${stTag(t.id, !!t.lib)}</div>` +
      `<div class="muted small">${[artistsHtml(t), num == null && esc(t.album || ""), t.explicit && "Explicit"].filter(Boolean).join(" · ")}</div></div>` +
      `<span class="muted small hide-m">${fmtDur(t.duration)}</span>` +
      // (at phone width the buttons are just their signs, so the song's name has room)
      (t.lib ? `<button class="ghost small" data-ytm-mine="${esc(t.id)}" title="You have it: play your library's copy" aria-label="Play Yours">✓<span class="hide-m"> Play Yours</span></button>` : "") +
      `<button class="link-btn" data-ytm-preview="${esc(t.id)}" title="Play it in YouTube's own player, on a screen of its own" aria-label="Preview">▶<span class="hide-m"> Preview</span></button>` +
      (plOn(t) ? `<button class="ghost small" data-ytm-addpl="${esc(t.id)}" aria-label="Add to Playlist" title="${t.lib ? "Add your library's copy to a playlist"
        : "Add it to a playlist: it's downloaded first, waits on the playlist's page, and goes in once Plex has it"}">${ICON.plAdd}<span class="hide-m"> Playlist</span></button>` : "") +
      (dlOn() && !t.lib ? (() => { const word = done ? "Downloaded" : busy ? "Downloading" : st[t.id]?.state === "failed" ? "Try Again" : "Download";
        return `<button class="ghost small" data-ytm-dl="${esc(t.id)}" ${busy || done ? "disabled" : ""} aria-label="${word}"` +
          ` title="Download the song's audio into your music folder, with yt-dlp"><span class="hide-m">${word}</span><span class="show-m">${done ? "✓" : busy ? "…" : st[t.id]?.state === "failed" ? "↻" : "⬇"}</span></button>`; })() : "") +
      `<button class="ghost more" data-ytm-more="${esc(t.id)}" title="More" aria-label="More options">⋮</button></li>`;
  }
  // (2026-12-08) a tap shows its songs under it, as Tidal's now; its page is in its ⋮, Go to Album Page
  // (o: Following's New Releases row, tidal.js folPage - 26 Dec 2026, the user: "the tidal ones and yt releases should
  // be the exact same features": its own line under the title (Now on, Also on), and Dismiss before the ⋮)
  function albumRow(a, f) {
    f = f && typeof f === "object" ? f : null;          // (not .map's index)
    albumById[a.id] = a;
    const o = albums[a.id];
    return `<div class="ytm-album${f ? " ytm-fol" : ""}"${f ? ` data-ytm-fol="${esc(a.id)}"` : ""}><div class="br-row" data-ytm-album="${esc(a.id)}" aria-expanded="${!!o?.open}" title="${o?.open ? "Hide its songs" : "Show its songs"}">${a.image ? `<img class="art" loading="lazy" decoding="async" alt="" src="${YTM_IMG(a.image)}">` : `<span class="art"></span>`}` +
      `<div class="meta"><div>${badge(!!a.inLibrary)}${a.new ? `<span class="tdr-new">New</span>` : ""}${esc(a.title)}</div><div class="muted small">` +
      (f ? f.sub || "" : `${[onTheirs(mainOf(a)?.id) && a.credits.length < 2 ? "" : artistsHtml(a), a.year && esc(a.year), a.type !== "Album" && esc(a.type || ""), a.explicit && "Explicit"].filter(Boolean).join(" · ")}` +
      `${a.incomplete ? ` · <b>you have ${a.libTracks} of ${a.of}</b>` : a.inLibrary ? " · you have it" : ""}`) + `</div></div>` +
      // (the download as Tidal's: "⬇ Album", 2026-12-08)
      (dlOn() && !a.inLibrary ? `<button class="ghost" data-ytm-dlalbum="${esc(a.id)}" title="Download every song on it, with yt-dlp">⬇ ${esc(a.type || "Album")}</button>` : "") +
      (f?.extra || "") + `<button class="ghost more" data-ytm-almore="${esc(a.id)}" title="More" aria-label="More options">⋮</button>` +
      `<span class="chev">${o?.open ? "▾" : "▸"}</span></div>` +
      (o?.open ? (o.error ? `<p class="muted small">${esc(o.error)}</p>` : !o.d ? `<p class="muted small">Getting its songs…</p>`
        : `<ul class="results ytm-tracks" data-ytm-inalbum="${esc(a.id)}">${o.d.tracks.map((t) => songRow(t, t.number)).join("")}</ul>`) : "") + `</div>`;
  }

  // A music video (16 Dec 2026: the search's Videos): Preview, and Download Video into Plex's music videos folder
  // (ytvideo.js / ytvideo.py)
  const vBusy = (id) => ["queued", "downloading", "tagging"].includes(vst[id]?.state);
  function videoRow(v) {
    seen[v.id] = { ...v, isVideo: true };
    const s = vst[v.id]?.state, busy = vBusy(v.id), done = s === "finished" || v.have;
    const tag = v.have && s !== "failed" ? ` <span class="tdr-st s-finished">you have it</span>` : s ? ` <span class="tdr-st s-${s === "failed" ? "error" : s === "finished" ? "finished" : "processing"}"` +
      `${vst[v.id].error ? ` title="${esc(vst[v.id].error)}"` : ""}>${esc(s === "finished" && vst[v.id].note ? vst[v.id].note : YTV.ST[s] || s)}</span>` : "";
    const word = done ? (v.have && s !== "finished" ? "You Have It" : "Downloaded") : busy ? "Downloading" : s === "failed" ? "Try Again" : "Download Video";
    return `<li class="ytm-song ytm-video" data-ytm-id="${esc(v.id)}">` +
      (v.image ? `<img class="l-art ytm-vthumb" loading="lazy" decoding="async" alt="" src="${YTM_IMG(v.image)}">` : `<span class="l-art"></span>`) +
      `<div class="meta"><div>${badge(false)}${esc(v.clean || v.title)}${tag}</div>` +
      `<div class="muted small">${[artistsHtml(v), v.official && "Official video", v.clean && v.clean !== v.title && esc(v.title)].filter(Boolean).join(" · ")}</div></div>` +
      `<span class="muted small hide-m">${v.duration ? fmtDur(v.duration) : ""}</span>` +
      `<button class="link-btn" data-ytm-preview="${esc(v.id)}" title="Watch it in YouTube's own player, on a screen of its own" aria-label="Preview">▶<span class="hide-m"> Preview</span></button>` +
      (vOn() ? `<button class="ghost small" data-ytm-vdl="${esc(v.id)}" ${busy || done ? "disabled" : ""} aria-label="${word}" title="Download the video with yt-dlp into your music videos">` +
        `<span class="hide-m">${word}</span><span class="show-m">${done ? "✓" : busy ? "…" : s === "failed" ? "↻" : "⬇"}</span></button>` : "") +
      `<button class="ghost more" data-ytm-vmore="${esc(v.id)}" title="More" aria-label="More options">⋮</button></li>`;
  }
  const dlVideo = async (v) => {
    const r = await YTV.download([v], `“${v.clean || v.title}”`, null, vst[v.id]?.state === "failed");
    if (r) Object.assign(vst, Object.fromEntries(Object.entries(r.states || {}).filter(([, x]) => x)));
    redrawRows(); screenStatus(); refreshStates();
  };
  function videoMenu(btn, v) {
    const who = (v.artists || [])[0] || v.artist;
    rowMenu(btn, {
      preview: () => preview(seen[v.id]),
      get: vOn() && !v.have && !vBusy(v.id) && vst[v.id]?.state !== "finished" && [vst[v.id]?.state === "failed" ? "Try Again" : "Download Video", () => dlVideo(v)],
      artist: goItem(v),
      follow: window.folItem?.({ name: who, ytm: (v.credits || [])[0]?.id }),
      videos: vOn() && who && [`All Videos of ${who}…`, () => YTV.forName(who)],
      out: ["Open In YouTube Music ↗", () => window.open(ytmUrl(v.id), "_blank", "noopener")],
    });
  }
  window.addEventListener("ytv-states", (ev) => { Object.assign(vst, Object.fromEntries(Object.entries(ev.detail || {}).filter(([, x]) => x))); redrawRows(); refreshStates(); });

  // ---- a library artist's page (4 Dec 2026): "On YouTube Music" under "On Tidal" (both below the library's albums,
  // 7 Dec), folded until opened and asked only then; this device remembers it open or folded for every artist
  // (app.js svcFolded "ytmArtist"), with what YouTube Music has of theirs that the library hasn't, marked as in the search
  // (app.py ytm_find_marked) and with the same buttons.
  const YTM_LIB_FOLD = "ytmArtist", YTM_LIB_SHOW = 8, YTM_LIB_ALBUMS = 30;
  window.ytmLibArtist = (key, into) => {
    if (!on()) return;
    into.querySelector(".ytm-lib")?.remove();
    const sec = document.createElement("section");
    sec.className = "ytm-lib ytm-sec";
    const folded = () => svcFolded(YTM_LIB_FOLD);
    const here = () => { const cur = S.br.stack[S.br.stack.length - 1]; return sec.isConnected && cur.view === "artist" && cur.key === key; };
    const head = (open, rest = "") => `<h4 class="br-sec svc-fold" data-ytm-libfold role="button" tabindex="0" aria-expanded="${open}" ` +
      `title="${open ? "Hide" : "Show"} what YouTube Music has of theirs"><span class="svc-chev" aria-hidden="true">${open ? "▾" : "▸"}</span>On YouTube Music${rest}</h4>`;
    let d = null, err = null, asking = false, all = false, allAls = false, shownAls = [], name = "";
    // Follow, for someone who may search YouTube Music but not browse Tidal (On Tidal's heading has it for the
    // rest), folded or open (2026-12-09: one Follow for both; by name, tidal.js folNameBtn)
    const label = S.br.stack[S.br.stack.length - 1]?.label || "";
    const folAny = () => !S.can?.tidal && (label || name) && typeof folNameBtn === "function" ? folNameBtn(label || name) : "";
    // (in the header beside their name when it has the slot, app.js brArtist: 2026-12-15, the user; else here as before)
    const slot = () => into.querySelector(".br-head [data-fol-slot]");
    const fol = () => slot() ? "" : folAny();
    const paint = () => {
      const s = slot(), cur = S.br.stack[S.br.stack.length - 1];
      if (s && !S.can?.tidal && cur?.view === "artist" && cur.key === key) s.innerHTML = folAny();
      if (!here()) { if (artistSec?.sec === sec) artistSec = null; return; }
      if (folded()) { sec.innerHTML = head(false, ` <span class="muted small">hidden: not looked up</span>${fol() && `<span class="tdr-lib-page">${fol()}</span>`}`); return; }
      if (!d) { sec.innerHTML = head(true, ` <span class="muted small">${asking ? "looking…" : esc(err || "YouTube Music has nothing of theirs to show")}</span>`); return; }
      // (newest first, as On Tidal's above: 2026-12-18, the user. YouTube Music gives only a year, so one year's keep
      // its own order)
      const newest = (xs) => [...xs].sort((a, b) => (parseInt(b.year, 10) || 0) - (parseInt(a.year, 10) || 0));
      const songs = d.songs.filter((t) => !t.lib), als = newest(d.albums.filter((a) => !a.inLibrary));
      const have = d.songs.length - songs.length + d.albums.length - als.length, miss = songs.length + als.length;
      const shown = all ? songs : songs.slice(0, YTM_LIB_SHOW);
      // (all of YouTube Music's music videos of theirs, looked over first: ytvideo.js, 16 Dec 2026)
      const allv = vOn() ? `<button type="button" class="ghost small" data-ytm-allvids title="Every music video ${typeof MVDL !== "undefined" && MVDL.on() ? "Tidal and YouTube Music have" : "YouTube Music lists"} of theirs, into your music videos: you see the list first">⬇<span class="hide-m"> Download</span> All Videos…</button>` : "";
      let h = head(true, ` <span class="muted small">${!d.songs.length && !d.albums.length ? "nothing found of theirs"
        : miss ? `${miss} not in Plex${have ? ` · you have ${have}` : ""}` : "you have them all"}` +
        `${d.albums.some((a) => a.incomplete) ? ` · ${d.albums.filter((a) => a.incomplete).length} incomplete` : ""}</span>` +
        // (2026-12-08: what's shown here, all of it, into a playlist: addArtistPl)
        (miss && !S.offline && dlOn() || fol() || allv || d.id ? `<span class="tdr-lib-page">${fol()}` + (miss && !S.offline && dlOn() ? `<button type="button" class="ghost small" data-ytm-artpl ` +
          `title="The albums and songs shown here, into a playlist: downloaded with yt-dlp first">${ICON.plAdd}<span class="hide-m">Add to </span>Playlist…</button>` : "") + allv +
          // (their whole page, as On Tidal's Tidal Page: when it's known which of the name is theirs)
          (d.id ? `<a href="#" class="small" data-ytm-goartist="${esc(d.id)}" data-label="${esc(name || label)}">YouTube Music Page ›</a>` : "") + `</span>` : ""));
      if (d.note && miss) h += `<p class="muted small">${esc(d.note)}</p>`;
      // (their own page has every album, single and EP: hundreds for some, 2026-12-24)
      shownAls = allAls ? als : als.slice(0, YTM_LIB_ALBUMS);
      if (als.length) h += `<h4 class="br-sec br-sub">Albums</h4>` + shownAls.map(albumRow).join("") +
        (als.length > shownAls.length ? `<div class="br-row bk-more" data-ytm-libmoreal><div class="meta"><div>${als.length - shownAls.length} more not in Plex</div></div><span class="chev">›</span></div>` : "");
      // (in Plex with fewer songs than here, 2026-12-09: open one for its songs, the missing ones to download)
      const part = newest(d.albums.filter((a) => a.incomplete));
      if (part.length) h += `<h4 class="br-sec br-sub" title="In Plex, but with fewer songs than on YouTube Music: open one for the missing songs">Incomplete in Plex</h4>` + part.map(albumRow).join("");
      if (songs.length) h += `<h4 class="br-sec br-sub">Songs</h4><ul class="results">${shown.map((t) => songRow(t)).join("")}</ul>` +
        (songs.length > shown.length ? `<div class="br-row bk-more" data-ytm-libmore><div class="meta"><div>${songs.length - shown.length} more not in Plex</div></div><span class="chev">›</span></div>` : "");
      sec.innerHTML = h;
      if (dlOn()) refreshStates();
    };
    const ask = async () => {
      if (d || asking) return;
      asking = true; err = null; paint();
      try { const r = await api(`/api/ytmfind/artist/${encodeURIComponent(key)}`); d = { songs: r.songs || [], albums: r.albums || [], note: r.note || "", id: r.id || null }; name = r.name || name; }
      catch (e) { err = e.message; }
      asking = false;
      window.ArtistFind?.known("ytm", key, d?.id, err);          // (for the page's search box)
      paint();
    };
    const toggle = () => { svcSetFold(YTM_LIB_FOLD, !folded()); paint(); if (!folded()) ask(); };
    sec.addEventListener("click", (ev) => {
      if (ev.target.closest("[data-ytm-libmore]")) { ev.stopPropagation(); all = true; return void paint(); }
      if (ev.target.closest("[data-ytm-libmoreal]")) { ev.stopPropagation(); allAls = true; return void paint(); }
      if (ev.target.closest("[data-ytm-allvids]")) { ev.stopPropagation(); return void YTV.forArtistAll(key, name || label); }
      if (ev.target.closest("[data-ytm-artpl]")) { ev.stopPropagation(); return void (d && addArtistPl(name, d.songs.filter((t) => !t.lib), shownAls)); }
      if (ev.target.closest("[data-ytm-libfold]") && !ev.target.closest("button, a")) return void toggle();
      click(ev);
    });
    sec.addEventListener("keydown", (ev) => {
      if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches?.("[data-ytm-libfold]")) { ev.preventDefault(); toggle(); }
    });
    artistSec = { sec, paint };
    // (under Tidal's section, else where Tidal's would go: at the end, under the library's albums)
    const after = into.querySelector(".tdr-lib");
    after ? after.after(sec) : phIn(into).append(sec);
    paint();
    if (!folded()) ask();
  };

  function render() {
    const el = $("#brYtm"), f = found;
    if (!el || !f) return;
    if (svcFolded("ytm")) { el.innerHTML = head(); return; }
    if (f.error) { el.innerHTML = head() + `<p class="muted small">${esc(f.error)}</p>`; return; }
    const { songs = [], albums: als = [], videos: vids = [], artists: arts = [] } = f.d;
    let h = head(dlOn() ? ` <span class="muted small">preview, or download with yt-dlp</span>` : ` <span class="muted small">preview in YouTube's player</span>`);
    if (arts.length) h += `<h4 class="br-sec br-sub">Artists</h4>` + arts.map(artistRow).join("");
    if (songs.length) h += `<h4 class="br-sec br-sub">Songs</h4><ul class="results">${songs.map((t) => songRow(t)).join("")}</ul>`;
    if (als.length) h += `<h4 class="br-sec br-sub">Albums</h4>` + als.map(albumRow).join("");
    if (vids.length) h += `<h4 class="br-sec br-sub">Videos</h4><ul class="results">${vids.map(videoRow).join("")}</ul>`;
    if (!songs.length && !als.length && !vids.length && !arts.length) h += `<p class="muted small">YouTube Music has nothing for “${esc(f.q)}”.</p>`;
    el.innerHTML = h;
    el.onclick = click;
    if (dlOn()) refreshStates();
  }

  // ---- an artist's own page (27 Dec 2026), as Tidal's (tidal.js tdrArtistPage): app.js renderBrowse "ytmArtist". Known by
  // their page's id, so it's them and not another of the same name.
  const AP_SONGS = 10, AP_ALBUMS = 30, apAll = new Set();     // (what's shown in full, this visit: "<id>|<which>")
  const ytmArtistUrl = (id) => `https://music.youtube.com/channel/${encodeURIComponent(id)}`;
  const mineBtn = (a, cls, text, title = "You have them: open their page in your library") => a.inLibrary ? `<button class="${cls}" data-ytm-myartist="${esc(a.inLibrary)}" data-label="${esc(a.libTitle || a.name)}" title="${esc(title)}">${text}</button>` : "";
  const artistRow = (a) => `<div class="br-row" data-ytm-goartist="${esc(a.id)}" data-label="${esc(a.name)}">` +
    (a.image ? `<img class="art round" loading="lazy" decoding="async" alt="" src="${YTM_IMG(a.image)}">` : `<span class="art round"></span>`) +
    `<div class="meta"><div>${badge(!!a.inLibrary)}${esc(a.name)}</div><div class="muted small">Artist on YouTube Music</div></div>` +
    mineBtn(a, "ghost small", "✓ Open In Library") +
    `<button class="ghost more" data-ytm-armore="${esc(a.id)}" data-label="${esc(a.name)}" title="More" aria-label="More options">⋮</button><span class="chev">›</span></div>`;
  const newestFirst = (xs) => [...xs].sort((a, b) => (parseInt(b.year, 10) || 0) - (parseInt(a.year, 10) || 0));
  const apGroups = (d) => [["Albums", (a) => a.type !== "Single" && a.type !== "EP"], ["EPs & Singles", (a) => a.type === "Single" || a.type === "EP"]]
    .map(([n, f]) => [n, newestFirst(d.albums.filter(f))]);
  window.ytmArtistPage = (d) => {
    const more = (which, all, most) => {
      const full = apAll.has(`${d.id}|${which}`) || all.length <= most;
      return [full ? all : all.slice(0, most), full ? "" : `<div class="br-row bk-more" data-ytm-apmore="${esc(`${d.id}|${which}`)}"><div class="meta"><div>${all.length - most} more</div></div><span class="chev">›</span></div>`];
    };
    const addOn = !S.pickFor && !S.offline && (d.songs.some((t) => t.lib || dlOn()) || (dlOn() && d.albums.length));
    setTimeout(() => refreshStates(), 0);
    let h = `<div class="ytm-sec ytm-page" data-ytm-artpage="${esc(d.id)}">` + arHead(
      d.image ? `<img class="art round big" alt="" src="${YTM_IMG(d.image)}">` : `<span class="art round big"></span>`, d.name,
      `<div class="muted small">${badge(!!d.inLibrary)}${d.fans ? esc(d.fans) : ""}</div>`,
      // (the buttons in the order Tidal's page has them. Open In Plex: first, when the library has them; it was a small
      // "✓ Open In Library" link, 30 Dec 2026. Download All Videos: as their library page's, ytvideo.js YTV.pageBtn)
      mineBtn(d, "ghost small", "Open In Plex", "They're in your Plex library: open their page there") +
      (addOn ? `<button class="link-btn" data-ytm-artistpl="${esc(d.id)}" title="Their songs, from the releases you choose: the ones you haven't got are downloaded with yt-dlp first">${ICON.plAdd}Add To Playlist…</button>` : "") +
      (typeof folNameBtn === "function" && !S.offline ? folNameBtn(d.name, d.id) : "") +
      (typeof YTV !== "undefined" && !S.pickFor ? YTV.pageBtn({ name: d.name, ytm: d.id, lib: /^\d+$/.test(String(d.inLibrary || "")) ? d.inLibrary : "", libTitle: d.libTitle }) : "") +
      `<a class="find-link" href="${esc(ytmArtistUrl(d.id))}" target="_blank" rel="noopener">Open In YouTube Music ↗</a>${svcFindBtn("tidal", d.name)}`);
    const [songs, moreSongs] = more("songs", d.songs, AP_SONGS);
    if (songs.length) h += `<h4 class="br-sec">Popular on YouTube Music <span class="muted small">${d.songs.length}</span></h4><ul class="results">${songs.map((t) => songRow(t)).join("")}</ul>${moreSongs}`;
    for (const [n, all] of apGroups(d)) {
      const [als, rest] = more(n, all, AP_ALBUMS);
      if (als.length) h += `<h4 class="br-sec">${esc(n)} <span class="muted small">${all.length}</span></h4>` + als.map(albumRow).join("") + rest;
    }
    if (d.videos.length) h += `<h4 class="br-sec">Videos <span class="muted small">${d.videos.length}</span></h4><ul class="results">${d.videos.map(videoRow).join("")}</ul>`;
    if (!d.songs.length && !d.albums.length && !d.videos.length) h += `<p class="muted">YouTube Music has nothing by ${esc(d.name)} to show here.</p>`;
    return h + `</div>`;
  };
  const apData = (id) => S.br.cache.get(`/api/ytmfind/channel/${encodeURIComponent(id)}`);
  // Add to Playlist… on it: which of theirs (as Tidal's), then as a library artist's On YouTube Music does (addArtistPl)
  async function artistPl(id) {
    const d = apData(id); if (!d) return;
    const kinds = [...apGroups(d).map(([n, l]) => [n, l, []]), ["Popular Songs", [], d.songs]].filter(([, al, tr]) => al.length || tr.length);
    const body = await dialog("Add to Playlist", `<p>What of ${esc(d.name)}'s to add? Each song goes in once.</p>` +
      kinds.map(([n, al, tr], i) => `<label class="td-row td-check"><input type="checkbox" value="${i}"${i ? "" : " checked"}> ${esc(n)} (${al.length || tr.length})</label>`).join(""),
      { ok: "Next", check: (b) => (b.querySelector("input:checked") ? "" : "Tick at least one") });
    if (!body) return;
    const on = [...body.querySelectorAll("input:checked")].map((x) => kinds[+x.value]);
    addArtistPl(d.name, on.flatMap((k) => k[2]), on.flatMap((k) => k[1]));
  }
  // what an artist page's search box found of theirs (artistfind.js). own: on a library artist's page, only what the
  // library hasn't
  window.ytmFindIn = (d, own) => {
    const songs = d.songs.filter((t) => !own || !t.lib), als = d.albums.filter((a) => !own || !a.inLibrary), vids = d.videos.filter((v) => !own || !v.have);
    if (!songs.length && !als.length && !vids.length) return "";
    const h4 = (n, l) => `<h4 class="br-sec${own ? " br-sub" : ""}">${n} <span class="muted small">${l.length}</span></h4>`;
    return `<div class="ytm-sec ytm-page">` + (als.length ? h4("Albums", als) + als.map(albumRow).join("") : "") +
      (songs.length ? h4("Songs", songs) + `<ul class="results">${songs.map((t) => songRow(t)).join("")}</ul>` : "") +
      (vids.length ? h4("Videos", vids) + `<ul class="results">${vids.map(videoRow).join("")}</ul>` : "") + `</div>`;
  };
  // (an album's songs opened or closed on either: its rows there drawn again)
  const pagePaint = (id) => {
    for (const el of document.querySelectorAll(".ytm-page .ytm-album")) {
      const a = el.querySelector("[data-ytm-album]")?.dataset.ytmAlbum;
      if (a === id && albumById[a]) el.outerHTML = albumRow(albumById[a]);
    }
  };

  async function refreshStates() {
    clearTimeout(poll);
    const shown = Object.keys(seen).filter((id) => document.querySelector(`.ytm-sec [data-ytm-id="${CSS.escape(id)}"], #ytmScreen[data-id="${CSS.escape(id)}"]`));
    const ids = shown.filter((id) => !seen[id].isVideo), vids = shown.filter((id) => seen[id].isVideo && vOn());
    if (!ids.length && !vids.length) return;
    let got, vgot;
    try {
      [got, vgot] = await Promise.all([ids.length ? api("/api/ytdl/states", { ids }) : {}, vids.length ? api("/api/ytdl/states", { ids: vids, videos: true }) : {}]);
    } catch { return; }
    const changed = [];
    for (const [map, res] of [[st, got], [vst, vgot]]) {
      for (const [id, s] of Object.entries(res || {})) {
        if (JSON.stringify(map[id] || null) !== JSON.stringify(s || null)) { changed.push(id); if (s) map[id] = s; else delete map[id]; }
      }
    }
    // (only the rows that changed are drawn again: a whole new list under the pointer loses a click)
    for (const id of changed) {
      for (const li of document.querySelectorAll(`.ytm-sec li[data-ytm-id="${CSS.escape(id)}"]`))
        li.outerHTML = seen[id].isVideo ? videoRow(seen[id]) : songRow(seen[id], li.querySelector(".br-n") ? seen[id].number : undefined);
    }
    if (changed.length) screenStatus();
    if ([...Object.values(st), ...Object.values(vst)].some((s) => ["queued", "downloading", "tagging"].includes(s.state))) poll = setTimeout(refreshStates, 4000);
  }

  async function download(body, what) {
    try {
      const r = await api("/api/ytdl/download", body);
      Object.assign(st, Object.fromEntries(Object.entries(r.states || {}).filter(([, s]) => s)));
      toast(r.queued ? `${what}: downloading with yt-dlp. Plex adds it once it's in the music folder.`
        : `${what}: already downloaded or on its way`, 5000);
    } catch (e) { toast(e.message, 8000); }
    render(); artistSec?.paint(); screenStatus();
    refreshStates();
  }
  const dlSong = (t) => download({ songs: [t], again: st[t.id]?.state === "failed" }, `“${t.title}”`);
  // (songs already in the playlist as your library's copy: downloaded anyway when asked, app.js waitAll, 2026-12-09)
  const dlAnyway = (ts) => ts.length && download({ songs: ts.map((t) => ({ ...t, lib: null })) }, ts.length === 1 ? `“${ts[0].title}”` : plural(ts.length, "song"));

  // A song you haven't got, into a Plex playlist (2026-11-28, as Tidal's: tidal.js tdrAddToPlaylist): Plex can only
  // hold its own library's songs, so it's downloaded with yt-dlp and waits beside the playlist ("Waiting for
  // Download" on its page), going in at the end once Plex has it. One you have goes in as any library song.
  const plOn = (t) => !S.offline && (t.lib ? typeof addToPlaylist === "function" : dlOn());
  async function addPl(t) {
    if (t.lib) return void addToPlaylist([t.lib]);
    if (S.offline) return toast("Adding a YouTube Music song needs a connection: it's downloaded first");
    if (!(S.playlists || []).some((p) => !p.smart && !p.readOnly)) return toast("You have no playlists to add it to yet");
    // (2026-12-04) the same tick list as any song's Add to Playlist (app.js addChecks)
    await addChecks([], { title: t.title, svc: "YouTube Music", song: t, download: dlAnyway, add: async (pid) => {
      const r = await api(`/api/playlists/${pid}/ytm`, { song: t, end: true });
      Object.assign(st, Object.fromEntries(Object.entries(r.download?.states || {}).filter(([, s]) => s)));
      return r;
    } });
    for (const li of document.querySelectorAll(`.ytm-sec li[data-ytm-id="${CSS.escape(t.id)}"]`))
      li.outerHTML = songRow(t, li.querySelector(".br-n") ? t.number : undefined);
    screenStatus();
    refreshStates();
  }

  // A whole album into a playlist (2026-12-08, as Tidal's: tidal.js tdrAlbumAddToPlaylist). One the library has
  // all of is just its songs; else each song through the same call as one song's, in the album's order (app.js svcAlbumAdd).
  const VID = /^[A-Za-z0-9_-]{11}$/;
  const albumData = async (id) => { try { return await brGet(`/api/ytmfind/album/${encodeURIComponent(id)}`); } catch (e) { toast(e.message, 6000); return null; } };
  async function addAlbumPl(d) {
    if (S.offline) return toast("Adding a YouTube Music album needs a connection: its songs are downloaded first");
    const items = (d.tracks || []).filter((t) => t.lib || (dlOn() && VID.test(t.id || "")));
    if (!items.length) return toast(`None of “${d.title}” can be added: you haven't got it, and you can't download from YouTube Music`);
    const skip = d.tracks.length - items.length;
    if (items.every((t) => t.lib)) {
      if (skip) toast(`${plural(skip, "song")} of “${d.title}” can't be downloaded, so ${skip === 1 ? "it's" : "they're"} left out`, 6000);
      return void addToPlaylist(items.map((t) => t.lib));
    }
    await svcAlbumAdd(d, { svc: "YouTube Music", items, skip, waitKey: (t) => `t:y:${t.id}`, download: dlAnyway, post: async (pid, t, where) => {
      const r = await api(`/api/playlists/${pid}/ytm`, { song: t, ...where });
      Object.assign(st, Object.fromEntries(Object.entries(r.download?.states || {}).filter(([, s]) => s)));
      return r;
    } });
    redrawRows();
    refreshStates();
  }
  // (every row of a song on show drawn again: its download's state)
  const redrawRows = () => {
    for (const li of document.querySelectorAll(".ytm-sec li[data-ytm-id], .ytm-fol li[data-ytm-id]")) {
      const t = seen[li.dataset.ytmId];
      if (t) li.outerHTML = t.isVideo ? videoRow(t) : songRow(t, li.querySelector(".br-n") ? t.number : undefined);
    }
  };
  // (several selected at once: multisel.js) a song's own checks, and the same calls as one song's or an album's
  window.YtmSel = {
    song: (id) => seen[id] || null,
    // (audit 18 Dec: never a video - the search's Videos rows are kept in `seen` beside the songs, and one sent here
    // went to the song download in place of its own Download Video; multisel.js doesn't tick them either)
    canDl: (t) => !t.isVideo && dlOn() && !t.lib && VID.test(t.id || "") && !["queued", "downloading", "tagging", "finished"].includes(st[t.id]?.state),
    canAdd: (t) => !t.isVideo && !t.lib && !S.offline && dlOn() && VID.test(t.id || ""),
    download: (ts, skip = 0) => download({ songs: ts }, plural(ts.length, "song") + (skip ? ` (${skip} left out: yours already, on the way, or not from YouTube Music)` : "")),
    addPl: (ts, title) => addAlbumPl({ title, tracks: ts }),
    // (a whole release: Following's New Releases rows, tidal.js folPage, 26 Dec 2026)
    canAlbum: () => dlOn(),
    dlAlbum: (a) => dlAlbum(a),
    // (Following's rows: drawn by albumRow, so the same as the search's - its songs under it, its ⋮ - kept to draw
    // again when its songs open or close)
    shown: () => refreshStates(),                 // (rows just put on the page by artistfind.js)
    folRow: (a, f) => { folRows[a.id] = { a, f }; return albumRow(a, f); },
  };
  const folRows = {};
  const folPaint = () => {
    for (const el of document.querySelectorAll("[data-ytm-fol]")) {
      const r = folRows[el.dataset.ytmFol];
      if (r) el.outerHTML = albumRow(r.a, r.f);
    }
  };
  // What YouTube Music has of an artist that the library hasn't (a library artist's On YouTube Music), into a playlist
  // (2026-12-08): their albums' songs in the order shown, then their songs, each once (app.js releasesSongs).
  async function addArtistPl(name, songs, als) {
    if (S.offline) return toast("Adding from YouTube Music needs a connection: the songs are downloaded first");
    if (als.length) toast(`Getting ${plural(als.length, "album")} from YouTube Music…`, 120000);
    const { songs: all, bad } = await releasesSongs([...als, { id: null, title: "", songs }],
      async (a) => (a.id ? (await brGet(`/api/ytmfind/album/${encodeURIComponent(a.id)}`)).tracks || [] : a.songs));
    if (als.length) $("#toast").hidden = true;
    if (bad.length) toast(`Couldn't get ${apcAnd(bad.map((t) => `“${t}”`))} from YouTube Music: left out`, 8000);
    const items = all.filter((t) => t.lib || (dlOn() && VID.test(t.id || "")));
    if (!items.length) return toast("Nothing here can be added");
    const skip = all.length - items.length;
    if (items.every((t) => t.lib)) return void addToPlaylist(items.map((t) => t.lib));
    await svcAlbumAdd({ title: name ? `${name} on YouTube Music` : "On YouTube Music" }, { svc: "YouTube Music", items, skip, order: "the order shown",
      waitKey: (t) => `t:y:${t.id}`, download: dlAnyway, post: async (pid, t, where) => {
        const r = await api(`/api/playlists/${pid}/ytm`, { song: t, ...where });
        Object.assign(st, Object.fromEntries(Object.entries(r.download?.states || {}).filter(([, s]) => s)));
        return r;
      } });
    redrawRows();
    refreshStates();
  }
  // An album's own page (2026-12-08: the library's browser, app.js renderBrowse "ytmAlbum"), as Tidal's.
  const ytmAlbumUrl = (id) => `https://music.youtube.com/browse/${encodeURIComponent(id)}`;
  window.ytmAlbumPage = (d) => {
    albumById[d.id] = { ...albumById[d.id], ...d };
    const a = albumById[d.id];
    const mine = d.tracks.filter((t) => t.lib).length;
    const addOn = !S.pickFor && !S.offline && d.tracks.some((t) => t.lib || dlOn());
    setTimeout(() => { if (dlOn()) refreshStates(); }, 0);
    // (the top of the page: app.js arHead, as the library's own album page and Tidal's)
    return `<div class="ytm-sec ytm-page" data-ytm-page="${esc(d.id)}">` + arHead(
      d.image ? `<img class="art big" alt="" src="${YTM_IMG(d.image)}">` : `<span class="art big"></span>`, d.title,
      `<div>${artistsHtml(d)}</div>` +
      `<div class="muted small">${badge(!!a.inLibrary || (mine && mine === d.tracks.length))}${[d.type || "Album", d.year, plural(d.tracks.length, "track"), d.explicit && "Explicit"].filter(Boolean).map(esc).join(" · ")}</div>` +
      (mine ? `<div class="muted small">${mine === d.tracks.length ? "You have this album" : `You have ${mine} of these`}</div>` : ""),
      (a.inLibrary ? `<button class="ghost small" data-ytm-inlib="${esc(d.id)}" title="You have this album: open your own copy">Open In Plex</button>` : "") +
      (addOn ? `<button class="link-btn" data-ytm-albumpl="${esc(d.id)}" title="${mine === d.tracks.length ? "Add your library's copies to a playlist"
        : "Add its songs to a playlist: the ones you haven't got are downloaded with yt-dlp first"}">${ICON.plAdd}${mine === d.tracks.length ? addPlLabel().replace("Add to", "Add To") : "Add To Playlist…"}</button>` : "") +
      (dlOn() && !a.inLibrary && mine < d.tracks.length ? `<button class="ghost" data-ytm-dlalbum="${esc(d.id)}" title="Download every song on it, with yt-dlp">⬇ Download Album</button>` : "") +
      `<a class="find-link" href="${esc(ytmAlbumUrl(d.id))}" target="_blank" rel="noopener">Open In YouTube Music ↗</a>` +
      svcFindBtn("tidal", `${String(d.artist || "").split(/,| & /)[0]} ${d.title}`),   // (Find On Tidal: app.js svcFindBtn)
      mine ? `<div class="row pv-actions"><button class="primary" data-ytm-playmine>▶ Play Yours${mine < d.tracks.length ? ` (${mine})` : ""}</button></div>` : "") +
      `<ul class="results ytm-tracks" data-ytm-inalbum="${esc(d.id)}">${d.tracks.map((t) => songRow(t, t.number)).join("")}</ul></div>`;
  };
  // (its clicks: app.js's #brBody hands them here)
  window.ytmPageClick = (ev) => { if (!ev.target.closest(".ytm-page, .ytm-fol")) return false; click(ev); return true; };
  const goAlbum = (id) => { const a = albumById[id]; brGo({ view: "ytmAlbum", key: id, label: a?.title || "Album" }); };
  function toggleSongs(id) {
    const o = (albums[id] ||= { d: null, error: null, open: false });
    o.open = !o.open;
    render(); artistSec?.paint(); folPaint(); pagePaint(id);
    if (o.open && !o.d) {
      (async () => {
        try { o.d = await brGet(`/api/ytmfind/album/${encodeURIComponent(id)}`); } catch (e) { o.error = e.message; }
        render(); artistSec?.paint(); folPaint(); pagePaint(id);
      })();
    }
  }
  function albumMenu(btn, a) {
    const f = btn.closest("[data-ytm-fol]") && folRows[a.id]?.f?.artist;
    rowMenu(btn, {
      page: () => goAlbum(a.id),
      songs: [albums[a.id]?.open ? "Hide Songs" : "Show Songs Here", () => toggleSongs(a.id)],
      addPl: !S.pickFor && !S.offline && (async () => { const d = await albumData(a.id); if (d) addAlbumPl(d); }),
      getAlbum: dlOn() && !a.inLibrary && (() => dlAlbum(a)),
      lib: a.inLibrary && (() => brGo({ view: "album", key: a.inLibrary, label: a.title })),
      // (Following's rows: the artist followed, as Tidal's rows have - 26 Dec 2026, the user: "add Go to artist")
      artist: f ? [f.label, f.go] : goItem(a),
      follow: window.folItem?.({ name: (a.credits || [])[0]?.name || String(a.artist || "").split(",")[0].trim(), ytm: (a.credits || [])[0]?.id }),     // (by name on YouTube Music: tidal.js)
      out: ["Open In YouTube Music ↗", () => window.open(ytmAlbumUrl(a.id), "_blank", "noopener")],
    });
  }
  function songMenu(btn, t) {
    const state = st[t.id]?.state;
    rowMenu(btn, {
      other: t.lib && ["Play Yours", () => playMine(btn, t)],
      preview: () => preview(t),
      addPl: plOn(t) && (t.lib ? [addPlLabel([t.lib]), () => addPl(t)] : () => addPl(t)),
      get: dlOn() && !t.lib && !["queued", "downloading", "tagging", "finished"].includes(state) && (state === "failed" ? ["Try Again", () => dlSong(t)] : () => dlSong(t)),
      lib: t.lib?.albumKey && (() => brGo({ view: "album", key: t.lib.albumKey, label: t.lib.album, focus: t.lib.ratingKey })),
      album: t.albumId && /^MPREb_/.test(t.albumId) && !btn.closest(`[data-ytm-page="${CSS.escape(t.albumId)}"]`) && (() => goAlbum(t.albumId)),
      artist: goItem(t),
      follow: window.folItem?.({ name: (t.artists || [])[0] || String(t.artist || "").split(",")[0].trim(), ytm: (t.credits || [])[0]?.id }),
      // (its music video, and all of the artist's: ytvideo.js, 16 Dec 2026)
      video: vOn() && ["Find Music Video…", () => YTV.forSong(t)],
      videos: vOn() && (t.artists || [])[0] && [`All Videos of ${t.artists[0]}…`, () => YTV.forName(t.artists[0])],
      out: ["Open In YouTube Music ↗", () => window.open(ytmUrl(t.id), "_blank", "noopener")],
    });
  }
  async function dlAlbum(a) {
    if (await dialog("Download Album?", `<p>Download every song on “${esc(a.title)}”${a.artist ? ` by ${esc(a.artist)}` : ""} with yt-dlp, into your music folder?</p>`, { ok: "Download" }))
      download({ album: a.id }, `“${a.title}”`);
  }
  // Play Yours: in an album (opened here, or its page), your copies of it from this one on; else just this one
  function playMine(b, t) {
    const al = b.closest("[data-ytm-inalbum]")?.dataset.ytmInalbum;
    const d = al && (S.br.cache.get(`/api/ytmfind/album/${encodeURIComponent(al)}`) || albums[al]?.d);
    const mine = d ? d.tracks.filter((x) => x.lib) : [t];
    const i = Math.max(0, mine.findIndex((x) => x.id === t.id));
    playQueue(mine.map((x) => x.lib), i, d ? d.title : "Search", { song: !d });
  }

  async function click(ev) {
    const b = ev.target.closest("button, [data-ytm-goartist], [data-ytm-apmore], [data-ytm-album]");
    if (!b) return;
    if (b.dataset.ytmGoartist) {
      ev.preventDefault(); ev.stopPropagation();
      // (from their album, back to their page rather than one more on top: as Tidal's)
      const st = S.br.stack, prev = st[st.length - 2];
      if (st[st.length - 1].view === "ytmAlbum" && prev?.view === "ytmArtist" && prev.key === b.dataset.ytmGoartist) return void brBack(st.length - 2);
      return void goArtist(b.dataset.ytmGoartist, b.dataset.label);
    }
    if (b.dataset.ytmApmore) { ev.stopPropagation(); apAll.add(b.dataset.ytmApmore); return void renderBrowse(brScroll()); }
    if (b.dataset.ytmMyartist) { ev.stopPropagation(); return void brGo({ view: "artist", key: b.dataset.ytmMyartist, label: b.dataset.label }); }
    if (b.dataset.ytmArtistpl) { ev.stopPropagation(); return void artistPl(b.dataset.ytmArtistpl); }
    if (b.dataset.ytmArmore) {
      ev.stopPropagation();
      const id = b.dataset.ytmArmore, who = b.dataset.label;
      return void popMenu(b, [["Go to Artist Page", () => goArtist(id, who)], window.folItem?.({ name: who, ytm: id }),
        ["Open in YouTube Music ↗", () => window.open(ytmArtistUrl(id), "_blank", "noopener")]]);
    }
    if (b.dataset.ytmPreview) return void preview(seen[b.dataset.ytmPreview]);
    if (b.dataset.ytmMine) { const t = seen[b.dataset.ytmMine]; return void (t?.lib && playMine(b, t)); }
    if (b.dataset.ytmMore) { ev.stopPropagation(); const t = seen[b.dataset.ytmMore]; return void (t && songMenu(b, t)); }
    if (b.dataset.ytmAlmore) { ev.stopPropagation(); const a = albumById[b.dataset.ytmAlmore]; return void (a && albumMenu(b, a)); }
    if (b.dataset.ytmAlbumpl) { const d = await albumData(b.dataset.ytmAlbumpl); if (d) addAlbumPl(d); return; }
    if (b.dataset.ytmInlib) { const a = albumById[b.dataset.ytmInlib]; if (a?.inLibrary) brGo({ view: "album", key: a.inLibrary, label: a.title }); return; }
    if (b.dataset.ytmPlaymine) {
      const d = S.br.cache.get(`/api/ytmfind/album/${encodeURIComponent(b.closest("[data-ytm-page]").dataset.ytmPage)}`);
      const mine = (d?.tracks || []).filter((x) => x.lib);
      if (mine.length) playQueue(mine.map((x) => x.lib), 0, d.title);
      return;
    }
    if (b.dataset.ytmDl) { const t = seen[b.dataset.ytmDl]; if (t) dlSong(t); return; }
    if (b.dataset.ytmVdl) { const v = seen[b.dataset.ytmVdl]; if (v) dlVideo(v); return; }
    if (b.dataset.ytmVmore) { ev.stopPropagation(); const v = seen[b.dataset.ytmVmore]; return void (v && videoMenu(b, v)); }
    if (b.dataset.ytmAddpl) { const t = seen[b.dataset.ytmAddpl]; if (t) addPl(t); return; }
    if (b.dataset.ytmDlalbum) {
      ev.stopPropagation();
      const a = albumById[b.dataset.ytmDlalbum];
      if (a) dlAlbum(a);
      return;
    }
    if (b.dataset.ytmAlbum) { ev.stopPropagation(); toggleSongs(b.dataset.ytmAlbum); }
  }

  // ---- the preview screen: YouTube's player alone on it (its embed rules: visible, at least 200x200,
  // nothing over it, its own controls). StormAmp's own playing stops while it's open, and closes it.
  // Not in the Android app: it hands its bridge to every frame in the page, so no other site's frame
  // goes in it (as Tidal's player, tidal.js tdrEmbed) - YouTube Music opens instead.
  const ytmUrl = (id) => `https://music.youtube.com/watch?v=${encodeURIComponent(id)}`;
  function preview(t) {
    if (!t) return;
    if (window.StormAmpApp) return void window.open(ytmUrl(t.id), "_blank", "noopener");
    if (curTrack() && !audio.paused) togglePlay();
    $("#tdrEmbed")?.remove();
    let el = $("#ytmScreen");
    if (!el) { el = document.createElement("div"); el.id = "ytmScreen"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); document.body.appendChild(el); }
    el.dataset.id = t.id;
    el.setAttribute("aria-label", `YouTube Music: ${t.title}`);
    const origin = encodeURIComponent(location.origin);
    el.innerHTML = `<div class="ytm-bar"><button type="button" class="ghost" data-ytm-close>✕ Close</button>` +
      `<span class="ytm-bar-t">${badge(!!t.lib)}Preview</span></div>` +
      `<div class="ytm-stage"><div class="ytm-frame"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(t.id)}?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=${origin}" ` +
      `title="YouTube's player" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>` +
      `<div class="ytm-info"><h3>${esc(t.title)}</h3><p class="muted">${[t.artist, t.album].filter(Boolean).map(esc).join(" · ")}</p>` +
      `<p id="ytmScreenErr" class="notice bad" hidden></p>` +
      `<div class="row ytm-acts"><span id="ytmScreenDl"></span>` +
      `<a class="find-link" href="${esc(ytmUrl(t.id))}" target="_blank" rel="noopener">Open in YouTube Music ↗</a></div>` +
      `<p class="muted small">A preview in YouTube's own player. It plays only while this screen is open and on show: not with the screen off, in the background, in the car or with StormAmp's visualisers.</p></div></div>`;
    el.querySelector("[data-ytm-close]").onclick = closePreview;
    const frame = el.querySelector("iframe");
    frame.onload = () => frame.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "https://www.youtube-nocookie.com");
    document.documentElement.classList.add("ytm-open");
    screenStatus();
    el.querySelector("[data-ytm-close]").focus();
  }
  function screenStatus() {
    const el = $("#ytmScreen"), slot = $("#ytmScreenDl");
    if (!el || !slot) return;
    const t = seen[el.dataset.id];
    if (!t) return;
    if (t.isVideo) {                    // (a music video: Download Video, ytvideo.js)
      const s = vst[t.id]?.state, busy = vBusy(t.id), done = s === "finished" || t.have;
      slot.innerHTML = !vOn() ? "" : `<button type="button" class="primary" data-ytm-svdl ${busy || done ? "disabled" : ""}>` +
        `${done ? (t.have && s !== "finished" ? "You Have It" : "Downloaded") : busy ? "Downloading" : s === "failed" ? "Try Again" : "Download Video"}</button>` +
        (s ? ` <span class="tdr-st s-${s === "failed" ? "error" : s === "finished" ? "finished" : "processing"}"${vst[t.id].error ? ` title="${esc(vst[t.id].error)}"` : ""}>${esc(YTV.ST[s] || s)}</span>` : "");
      const vb = slot.querySelector("[data-ytm-svdl]");
      if (vb) vb.onclick = () => dlVideo(t);
      return;
    }
    const s = st[t.id]?.state;
    slot.innerHTML = t.lib ? `<span class="muted small">You have this in your library.</span>`
      : !dlOn() ? "" : `<button type="button" class="primary" data-ytm-sdl ${["queued", "downloading", "tagging", "finished"].includes(s) ? "disabled" : ""}>` +
        `${s === "finished" ? "Downloaded" : ["queued", "downloading", "tagging"].includes(s) ? "Downloading" : s === "failed" ? "Try Again" : "Download"}</button>${stTag(t.id, false)}`;
    if (plOn(t)) slot.insertAdjacentHTML("afterbegin", `<button type="button" class="ghost" data-ytm-spl>${ICON.plAdd}Add to Playlist…</button> `);
    const b = slot.querySelector("[data-ytm-sdl]");
    if (b) b.onclick = () => dlSong(t);
    const a = slot.querySelector("[data-ytm-spl]");
    if (a) a.onclick = () => addPl(t);
  }
  function closePreview() {
    $("#ytmScreen")?.remove();
    document.documentElement.classList.remove("ytm-open");
  }
  window.ytmClosePreview = closePreview;
  window.addEventListener("message", (ev) => {
    const frame = $("#ytmScreen iframe");
    if (ev.origin !== "https://www.youtube-nocookie.com" || !frame || ev.source !== frame.contentWindow) return;
    let d = ev.data;
    try { if (typeof d === "string") d = JSON.parse(d); } catch { return; }
    if (d?.event !== "onError") return;
    const why = { 2: "it isn't a video it knows", 5: "the browser can't play it", 100: "it's gone or private",
      101: "its owner doesn't let other apps play it", 150: "its owner doesn't let other apps play it", 153: "it wasn't told where it's being played" }[d.info];
    const e = $("#ytmScreenErr");
    if (e) { e.hidden = false; e.textContent = `YouTube won't play this one here${why ? `: ${why}` : ""}. Open it in YouTube Music instead.`; }
  });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && $("#ytmScreen") && !$("#dlg").open) closePreview(); });
  for (const dk of decks) dk.el.addEventListener("play", () => { if ($("#ytmScreen")) closePreview(); });

  // The spare account downloads may use (30 Dec 2026: app.py ytdl_login_save): who it is, and how to add it. Signed in
  // in a private window that's then closed, so no browser renews that sign-in and ends the copy here (yt-dlp's advice)
  function spareHtml(l) {
    const on = !!l?.on;
    return `<p class="small">Sometimes YouTube refuses to answer without a sign-in: its "not a bot" check, or an age-restricted song. StormAmp can then use a spare account's. It's used only when YouTube refuses, for anyone you let download.</p>
      ${on ? `<p class="small">✓ Signed in${l.user ? ` as <b>${esc(l.user)}</b>` : ""} <button type="button" id="dYtdlForget" class="ghost small">Forget It</button></p>` : ""}
      ${l?.problem ? `<p class="notice bad small">${esc(l.problem)}.</p>` : ""}
      <details id="dYtdlSpare"><summary>${on ? "Copy the Sign-In Again" : "Add a Spare Account"}</summary>
        <p class="notice small"><b>Not your main account.</b> An account used this way can be banned, so use one you can lose. What you copy is that account's whole YouTube session: StormAmp keeps it encrypted and never shows it again.</p>
        <ol class="small td-steps">
          <li>On a computer, open a new <b>private window</b> (Incognito or InPrivate), go to <b>music.youtube.com</b> and sign in with the spare account only.</li>
          <li>Press <b>F12</b>, pick the <b>Network</b> tab and type <code>browse</code> in its <b>Filter</b> box.</li>
          <li>In YouTube Music, click <b>Home</b> or <b>Library</b>. A row starting <code>browse?</code> appears.</li>
          <li>Right-click it › <b>Copy</b> (<b>Copy Value</b> in Firefox) › <b>Copy as cURL</b>. If there are two, either will do.</li>
          <li>Close the private window. <b>Don't sign out first</b>: that ends the sign-in you copied.</li>
          <li>Paste it here and press <b>Use This Sign-In</b>.</li>
        </ol>
        <textarea id="dYtdlCookie" rows="3" style="width:100%;margin-top:10px" spellcheck="false" autocomplete="off" aria-label="The spare account's sign-in" placeholder="Paste everything Copy as cURL copied"></textarea>
        <p class="row"><button type="button" id="dYtdlCookieGo">Use This Sign-In</button></p>
        <p id="dYtdlSpareSaid" class="muted small" role="status"></p>
      </details>`;
  }

  // its buttons, in Settings' window and on Services' page alike. done(status): the server's answer, to draw again with
  function wireSpare(b, done) {
    const use = b.querySelector("#dYtdlCookieGo");
    if (use) use.onclick = async () => {
      const box = b.querySelector("#dYtdlCookie"), said = b.querySelector("#dYtdlSpareSaid");
      use.disabled = true; said.className = "muted small"; said.textContent = "Checking it with YouTube Music…";
      try {
        // (only the sign-in is sent, found in what was pasted: tidal.js)
        const s = await api("/api/ytdl/login", { cookie: tdCookieFrom(box.value), ...tdAccountFrom(box.value) });
        box.value = ""; b.querySelector("#dYtdlSpare").open = false;
        done(s); toast("The spare account is ready for downloads");
      } catch (e) { use.disabled = false; said.className = "bad small"; said.textContent = e.message; }
    };
    const out = b.querySelector("#dYtdlForget");
    if (out) out.onclick = async () => {
      out.disabled = true;
      try { done(await api("/api/ytdl/login", { forget: true })); } catch (e) { out.disabled = false; toast(e.message, 8000); }
    };
  }

  // The same on Services › YouTube Music (the owner's, 30 Dec 2026: tidal.js tdOverview), a card of its own. That page
  // is drawn again as syncs go, so the card is the one element, put back each time: what's pasted in it stays
  let spareCard = null, spareWas = null;
  window.ytdlSpareCard = async function ytdlSpareCard(host) {
    if (!host) return;
    if (!spareCard) {
      spareCard = document.createElement("details");
      spareCard.className = "td-card td-signcard ytdl-spare";
    }
    host.replaceChildren(spareCard);
    const draw = (l) => {
      spareWas = JSON.stringify(l);
      spareCard.innerHTML = `<summary><h3>Spare Google Account</h3><span class="muted small">For downloads · ${
        l?.problem ? "needs a look" : l?.on ? `signed in${l.user ? ` as <b>${esc(l.user)}</b>` : ""}` : "none added"}</span></summary>${spareHtml(l)}`;
      wireSpare(spareCard, (s) => draw(s.login));
    };
    if (spareWas === null) spareCard.innerHTML = `<summary><h3>Spare Google Account</h3></summary>`;
    try {
      const l = (await api("/api/ytdl")).login;
      if (JSON.stringify(l) !== spareWas && !spareCard.querySelector("#dYtdlCookie")?.value) draw(l);
    } catch (e) { if (spareWas === null) spareCard.innerHTML = `<summary><h3>Spare Google Account</h3></summary><p class="bad small">${esc(e.message)}</p>`; }
  };

  // ---- Settings › YouTube Music Downloads (the owner): yt-dlp and Deno, the format, the folder
  window.ytdlDialog = async function ytdlDialog() {
    let s;
    try { s = await api("/api/ytdl"); } catch (e) { return toast(e.message, 8000); }
    const ready = !!s.ytdlp;
    const radio = (name, val, label, cur) => `<label class="td-row td-check"><input type="radio" name="${name}" value="${val}" ${cur === val ? "checked" : ""}> ${label}</label>`;
    const body = (x) => `<div class="td-page ytdl-page">
      <p class="small">Songs from <b>On YouTube Music</b> in the library's search get a <b>Download</b> button: StormAmp has yt-dlp fetch the song's best audio on this PC, tags it from YouTube Music (title, artists, album, year, number, cover) and saves it in your music folder the way Tidarr does (Artist › [Year] Album › 01. Title), and has Plex look at it.</p>
      <p class="notice small">Downloading from YouTube goes against YouTube's terms of service. StormAmp never gives yt-dlp the Google sign-in your playlists use (yt-dlp warns an account used with it can be banned). A spare account can be added below.</p>
      <h3>Tools</h3>
      <p class="small">yt-dlp: ${x.ytdlp ? `<b>${esc(x.ytdlp)}</b>` : "not installed"}<br>Deno (yt-dlp needs it for YouTube): ${x.deno ? `<b>${esc(x.deno)}</b>` : "not installed"}<br>ffmpeg: ${x.ffmpeg ? "found" : `<span class="bad">not found</span>`}</p>
      ${x.installing ? `<p class="muted small">Installing ${x.installing === "ytdlp" ? "yt-dlp" : "Deno"}…</p>` : ""}
      ${x.installError ? `<p class="notice bad small">${esc(x.installError)}</p>` : ""}
      <p class="muted small">Both are kept in StormAmp's data folder (tools), fetched from their own GitHub releases and checked against the SHA-256 each release lists. Nothing is installed into Windows.</p>
      <p class="row"><button type="button" id="dYtdlInstall" ${x.installing ? "disabled" : ""}>${x.ytdlp && x.deno ? "Reinstall Both" : "Install yt-dlp and Deno"}</button>
        ${x.ytdlp ? `<button type="button" id="dYtdlUpdate" class="ghost" ${x.installing ? "disabled" : ""}>Update yt-dlp</button>` : ""}</p>
      <p id="dYtdlSaid" class="muted small">${x.updateSaid ? `Last update check: ${esc(x.updateSaid)}` : ""}</p>
      <h3>Saved As</h3>
      ${radio("ytdlFmt", "original", "Keep the original (Opus, or AAC in .m4a, as YouTube sends it: nothing lost, smaller)", x.settings.format)}
      ${radio("ytdlFmt", "flac", "Convert to FLAC (to match the library: bigger files, no better sound)", x.settings.format)}
      ${x.folders.length > 1 ? `<h3>Folder</h3><select id="dYtdlFolder" style="width:100%">${x.folders.map((f) => `<option value="${esc(f.path)}" ${(x.settings.folder || x.folders[0].path) === f.path ? "selected" : ""}>${esc(f.path)} (${esc(f.name)})</option>`).join("")}</select>`
        : `<p class="small">${x.folders[0]?.path ? `Saved in: <b>${esc(x.folders[0].path)}</b>` : sayHtml("StormAmp can't see Plex's music folder from here, so there's nowhere to save songs. Say where it is in Settings › Folders.", "ytdlDialog", "YouTube Music Downloads")}</p>`}
      <h3>Music Videos</h3>
      <p class="small">Music videos (the search's <b>Videos</b>, a song's ⋮ <i>Find Music Video…</i>, or <b>Download All Videos</b> on an artist's page) go ${mvGoesTo(x.mvPlace)} with an .nfo, like Tidal's.</p>
      ${radio("ytdlVid", "h264", "Plays everywhere: H.264 up to 1080p, in an .mp4 (every TV plays it as it is, the 2019 Samsung too, which can't play AV1)", x.settings.video || "h264")}
      ${radio("ytdlVid", "h264-720", "Smaller: H.264 up to 720p, in an .mp4", x.settings.video)}
      ${radio("ytdlVid", "best", "Best picture: up to 4K (VP9 before AV1), in an .mkv. Bigger; older TVs have Plex convert it as they play", x.settings.video)}
      <h3>Keeping yt-dlp Working</h3>
      <p class="small">YouTube changes often and yt-dlp breaks with it, so it updates itself before downloading when it hasn't for 6 hours.</p>
      ${radio("ytdlCh", "nightly", "Nightly (what yt-dlp itself advises: fixes arrive soonest)", x.settings.channel)}
      ${radio("ytdlCh", "stable", "Stable (released about monthly)", x.settings.channel)}
      <h3>Spare Google Account</h3>
      ${spareHtml(x.login)}
      ${x.recent?.length ? `<h3>Lately</h3><ul class="ytdl-recent small">${x.recent.slice(0, 8).map((r) => `<li>${esc(r.title || r.id)}${r.artist ? ` <span class="muted">· ${esc(r.artist)}</span>` : ""}` +
        ` <span class="tdr-st s-${r.state === "failed" ? "error" : r.state === "finished" ? "finished" : "processing"}"${r.error ? ` title="${esc(r.error)}"` : ""}>${esc(r.state === "finished" && r.note ? r.note : ST_TEXT[r.state] || r.state)}</span>${r.error ? `<br><span class="muted">${esc(r.error)}</span>` : ""}</li>`).join("")}</ul>` : ""}
    </div>`;
    let timer = null, keepOpen = false;
    const wire = (b) => {
      const put = async (o) => { try { s = await api("/api/ytdl/settings", o); } catch (e) { toast(e.message, 8000); } };
      b.querySelectorAll("input[name=ytdlFmt]").forEach((r) => (r.onchange = () => put({ format: r.value })));
      b.querySelectorAll("input[name=ytdlCh]").forEach((r) => (r.onchange = () => put({ channel: r.value })));
      b.querySelectorAll("input[name=ytdlVid]").forEach((r) => (r.onchange = () => put({ video: r.value })));
      const f = b.querySelector("#dYtdlFolder");
      if (f) f.onchange = () => put({ folder: f.value });
      // (what's typed or pasted, and the open steps, are kept when it's drawn again)
      const redraw = () => {
        const typed = b.querySelector("#dYtdlCookie")?.value || "";
        keepOpen = !!b.querySelector("#dYtdlSpare")?.open;
        b.innerHTML = body(s);
        const box = b.querySelector("#dYtdlCookie"), steps = b.querySelector("#dYtdlSpare");
        if (box) box.value = typed;
        if (steps && keepOpen) steps.open = true;
        wire(b);
      };
      wireSpare(b, (x) => { s = x; redraw(); });
      const follow = () => { clearTimeout(timer); timer = setTimeout(async () => {
        if (!b.isConnected) return;
        try { s = await api("/api/ytdl"); } catch { return; }
        redraw();
        if (s.installing) follow(); else if (s.ytdlp && S.can) S.can.ytmDownload = true;   // (the owner's: theirs at once, not at the next status)
      }, 1500); };
      const ins = b.querySelector("#dYtdlInstall");
      if (ins) ins.onclick = async () => { try { s = await api("/api/ytdl/install", { which: "all" }); } catch (e) { return toast(e.message, 8000); } redraw(); follow(); };
      const up = b.querySelector("#dYtdlUpdate");
      if (up) up.onclick = async () => {
        up.disabled = true; b.querySelector("#dYtdlSaid").textContent = "Updating yt-dlp…";
        try { s = await api("/api/ytdl/update", {}); redraw(); b.querySelector("#dYtdlSaid").textContent = s.said || ""; }
        catch (e) { up.disabled = false; b.querySelector("#dYtdlSaid").textContent = e.message; }
      };
      if (s.installing) follow();
    };
    await dialog("YouTube Music Downloads", body(s), { ok: "", cancel: "Close", onOpen: wire });
    clearTimeout(timer);
    if (!ready && s.ytdlp && S.can) S.can.ytmDownload = true;
  };
})();
