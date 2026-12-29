"use strict";
// Top Tracks on a library artist's page (2026-12-12, the owner's ask; the list itself: app.py artist_top,
// toptracks.py). Under the Play row, above the albums: Tidal's popular songs for them first (the library's
// copy where it has one, Tidal's own where not, marked as Tidal's and with its Preview, Playlist and Download
// as anywhere else), then the library's by Plex's popularity, then by this person's own plays. The first 10,
// Show More for the rest (up to 25). Playing one plays on through the list (Tidal's through Tidarr, where this
// person may stream it). The library's rows are the usual song rows: ⋮, + Playlist, multi-select (multisel.js
// finds them in the page's cached list: d.tracks). Fetched after the page is drawn, so it never holds it up.
(function () {
  const SHOW = 10;
  const open = new Set();            // (artists whose list is shown in full, this visit)
  let cur = null;                    // { key, title, items } of the page showing

  const url = (key) => `/api/browse/artist/${key}/top`;
  const here = (key) => { const c = S.br.stack[S.br.stack.length - 1]; return c && c.view === "artist" && c.key === key; };
  const inList = (el) => !!el?.closest?.(".top-tracks");

  function libRow(x, n) {
    const t = x.lib, rk = String(t.ratingKey);
    return `<li class="al-trk top-trk" data-play-row="${esc(rk)}"><span class="br-n"><span class="pos">${n}</span>${playBtn(rk)}</span>` +   // (no cover: Tidal's rows have none to show, and the two line up)
      `<div class="meta"><div>${atmosTag(t)}${esc(t.title)}</div><div class="muted small">${esc(t.album || "")}</div></div>` +
      `${mvTag(t)}<span class="muted small">${fmtDur(t.duration)}</span>${libAddPlBtn(rk)}${moreBtn(rk)}</li>`;   // (+ Playlist left of the ⋮, which is always the furthest right: app.js)
  }
  // (Tidal's own: its row as on Tidal's pages, tidal.js, with Tidal's mark - + Playlist and Download, then the ⋮
  // the furthest right: 12 Dec, the owner's ask)
  // (12 Dec) a row here is two lines, so the TV (a song with a video) goes beside the length, centred on the row, not
  // on the title's line: the library's rows draw it there (libRow), Tidal's are moved
  const TV = /<span class="mv-tag"[^>]*>(?:<svg[\s\S]*?<\/svg>)?<\/span>/;
  const tidalRow = (x, n) => {
    let h = tdrTrackRow(x, esc(x.album || ""), n, true).replace("<li>", `<li class="top-trk">`);
    const tv = h.match(TV), at = h.indexOf(`</div></div><span class="muted small">`);
    if (tv && at > 0) h = h.replace(tv[0], "").replace(`</div></div><span class="muted small">`, `</div></div>${tv[0]}<span class="muted small">`);
    return h;
  };

  const kept = (items) => (mvBr() ? items.filter(mvHas) : items);   // (Only Songs With Videos: app.js)
  function html(d) {
    const all = open.has(d.artist.key), items = kept(d.items);
    if (!items.length) return "";
    const n = all ? items.length : Math.min(SHOW, items.length);
    const playable = items.some((x) => x.lib || (typeof tdrCanStream === "function" && tdrCanStream(x)));
    return `<h4 class="br-sec top-head">Top Tracks <span class="muted small">${items.length}</span>` +
      (playable && !S.offline ? `<button type="button" class="ghost small" data-top-play title="Play these, from the top">▶ Play</button>` : "") + `</h4>` +
      `<ul class="results al-list top-list">` + items.slice(0, n).map((x, i) => (x.lib ? libRow(x, i + 1) : tidalRow(x, i + 1))).join("") + `</ul>` +
      (items.length > SHOW ? `<button type="button" class="ghost small top-more" data-top-more>${all ? "Show Less" : `Show More (${items.length - SHOW})`}</button>` : "");
  }
  const draw = (sec, d) => { sec.innerHTML = html(d); };

  // the section, under the page's header (app.js renderBrowse, a library artist's page in the player)
  async function show(key, into) {
    into.querySelector(".top-tracks")?.remove();
    const head = into.querySelector(".br-head");
    if (!head) return;
    const sec = document.createElement("section");
    sec.className = "top-tracks";
    let d = S.br.cache.get(url(key));
    if (!d) sec.innerHTML = `<h4 class="br-sec top-head">Top Tracks</h4><p class="muted small top-wait">Finding their most popular songs…</p>`;
    head.after(sec);
    if (!d) {
      try { d = await brGet(url(key)); } catch { d = null; }
      if (!sec.isConnected || !here(key)) return;
    }
    if (d && d.tidal === "pending") later(key, into, 0);   // (Tidal's part not found yet: asked again soon)
    if (!d || !d.items?.length) return sec.remove();
    d.tracks = d.items.filter((x) => x.lib).map((x) => x.lib);   // (the library's songs, for multisel.js and ⋮)
    cur = { key, title: d.artist.title, items: d.items };
    draw(sec, d);
    if (typeof markPlaying === "function") markPlaying();
  }
  // (16 Dec) the server finds each artist's Tidal list in the background (topcache.py), and one opened with none yet
  // goes next: the library's list shows now, and it's asked again every 4 seconds (for up to a minute) till the
  // server has an answer; the list is drawn again only if Tidal's songs came.
  const asking = new Set();          // (artists being asked about again: one at a time each)
  function later(key, into, n) {
    if (n === 0 && asking.has(key)) return;
    if (n >= 15) return asking.delete(key);
    asking.add(key);
    setTimeout(async () => {
      if (!here(key) || !into.isConnected) return asking.delete(key);
      let d;
      try { d = await api(url(key)); } catch { return asking.delete(key); }
      if (d.tidal === "pending") return later(key, into, n + 1);
      asking.delete(key);
      S.br.cache.set(url(key), d);
      if (here(key) && into.isConnected && d.items?.some((x) => x.why === "tidal")) show(key, into);
    }, 4000);
  }

  // the list as a queue: the library's copies, and Tidal's where this person may stream it (tidal.js tdrQueueTrack)
  function queue() {
    return kept(cur?.items || []).filter((x) => (x.lib ? playable(x.lib) : typeof tdrCanStream === "function" && tdrCanStream(x)))
      .map((x) => tdrQueueTrack(x));
  }
  function play(key, shuffle) {
    const q = queue();
    if (!q.length) return toast("Nothing here can play just now");
    const i = key ? q.findIndex((t) => String(t.ratingKey) === String(key)) : shuffle ? Math.floor(Math.random() * q.length) : 0;
    playQueue(q, Math.max(i, 0), `${cur.title} · Top Tracks`, { song: !!key });
    if (mvBr()) mvOnlyPlayed();
  }
  const libAt = (rk) => cur?.items.find((x) => x.lib && String(x.lib.ratingKey) === String(rk))?.lib;

  // the library's rows and the heading's buttons (app.js #brBody's click, first): true if it was one of these
  function click(ev) {
    if (!inList(ev.target) || !cur) return false;
    const sec = ev.target.closest(".top-tracks");
    if (ev.target.closest("[data-top-more]")) {
      ev.preventDefault();
      open.has(cur.key) ? open.delete(cur.key) : open.add(cur.key);
      const d = S.br.cache.get(url(cur.key));
      if (d) draw(sec, d);
      if (!open.has(cur.key)) sec.scrollIntoView({ block: "nearest" });
      if (typeof markPlaying === "function") markPlaying();
      return true;
    }
    if (ev.target.closest("[data-top-play]")) { ev.preventDefault(); setShuffle(false); play(null, false); return true; }
    const ap = ev.target.closest("[data-lib-addpl]");
    if (ap) { ev.preventDefault(); ev.stopPropagation(); const t = libAt(ap.dataset.libAddpl); if (t) addToPlaylist([t]); return true; }
    const mb = ev.target.closest(".more[data-more]");
    if (mb) { ev.preventDefault(); const t = libAt(mb.dataset.more); if (t) trackMenu(mb, t); return true; }
    // (a phone: a tap on the row plays from it, as an album's does)
    const pb = ev.target.closest(".play[data-play]") ||
      (isTouch() && !ev.target.closest("button, a") && ev.target.closest(".al-trk")?.querySelector(".play[data-play]"));
    if (pb && !pb.dataset.tdrRow) { ev.preventDefault(); play(pb.dataset.play, false); return true; }
    return false;
  }

  window.TopTracks = {
    show, click, inList,
    // (tidal.js tdrClick: a Tidal row of this list plays on through the whole list)
    items: () => cur?.items || [], title: () => (cur ? `${cur.title} · Top Tracks` : "Top Tracks"),
  };
})();
