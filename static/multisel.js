"use strict";
// Select several songs at once (2026-12-08, the owner's ask: "need multi select so I can highlight multiple songs to
// add to/remove from a playlist among other things that can be batched, like downloads etc").
//
// Where: a playlist's page, an album's page (and albums opened under their rows), search results (the library's,
// On Tidal's, On YouTube Music's), Made for You, On This Phone, and the queue (beside the player and in Now Playing).
// The playlist editor has had its own selection all along (app.js), and is left as it is.
// How: a long press on a song (touch), or Ctrl-click / Shift-click (mouse), or Select in a song's ⋮. While selecting,
// a tap or click on a song ticks it, Shift-click ticks a run of them, Ctrl+A or Select All ticks every one shown,
// Esc or Cancel stops. A bar at the bottom says how many and has what can be done to them all at once.
// Each action uses the one-song code it stands for (addToPlaylist's tick list, playNext, Offline.downloadSongs,
// tdrDownload, ytmfind's download...), so its checks, duplicates, the offline Later queue and the rest hold as ever.
// A mixed selection: each action does the songs it can, and says how many it left out and why; a button is greyed
// only when it can do none of them.
// Ticks survive the list changing under them (2026-12-18, the owner's ask: "the multi select needs to survive filter
// changes"): each tick is kept by the song, not its row, so a Find or filter, clearing it, a new search, re-sorting or
// the list drawn again keeps it, and a row that comes back shows ticked. The actions do every ticked song, hidden ones
// too, and the bar says how many are hidden ("5 Selected (2 Hidden)"); Only Showing does just the ones showing.
(() => {
  const M = { on: false, ad: null, scope: null, sel: new Map(), anchor: null, timer: 0, only: false };
  const songs = (n) => plural(n, "song");

  // ---- the lists: where their rows are, and what each row is
  // A playlist's song is keyed by the song and which copy of it it is (a playlist can have a song twice), never by its
  // place: read again under the ticks (Undo, a sync, another device's change), the songs move, and the ticks stay on
  // the same songs (audit 2026-12-11, 9: keyed by place, they slid onto others). The keys are worked out once a pass.
  const songId = (t) => (t.ratingKey != null && t.ratingKey !== "" ? "r" + t.ratingKey : "e" + (t.ext ?? "") + "|" + (t.title ?? ""));
  let pvK = null;
  function pvKeys() {
    const v = S.pv, tr = v?.tracks || [];
    if (pvK && pvK.v === v && pvK.tr === tr && pvK.len === tr.length) return pvK.keys;
    // (the playlist entry's own id where it's known - app.js ITEM_ID - so a copy of a song taken out elsewhere doesn't
    // hand its tick to the other copy (review 2026-12-11); else the song and which copy, in order: alts, always worked
    // out, for a tick made before the ids were known - the copy kept on the device, drawn before the server answered)
    const ids = typeof ITEM_ID !== "undefined" ? ITEM_ID : null, seen = new Map();
    const alts = tr.map((t) => { const id = songId(t), c = seen.get(id) || 0; seen.set(id, c + 1); return `pv${id}#${c}`; });
    const keys = tr.map((t, i) => { const e = ids?.get(t); return e ? `pvi${e}` : alts[i]; });
    pvK = { v, tr, len: tr.length, keys, alts };
    return keys;
  }
  const pvItem = (tr) => {
    const r = S.pv?.rows?.[+tr.dataset.k];
    return r ? { key: pvKeys()[r.n - 1], src: "pv", t: r.t, n: r.n } : null;
  };
  // (the playlist read again: each tick moved to its song where it is now; one gone from the playlist is dropped.
  // True if anything changed)
  function remap() {
    pvK = null;
    if (M.on && M.ad?.queue && Array.isArray(S.pl?.queue)) return qRemap();
    if (!M.on || M.ad?.id !== "pvBody" || !Array.isArray(S.pv?.tracks)) return false;
    const keys = pvKeys(), tr = S.pv.tracks;
    let at = null, alt = null, changed = false;
    for (const [k, it] of [...M.sel]) {
      if (keys[it.n - 1] === k && tr[it.n - 1] === it.t) continue;
      at ??= new Map(keys.map((x, i) => [x, i]));
      let i = at.get(k);
      // (ticked by song and copy before the entries' ids came: found that way, and keyed by its id from now on. One
      // ticked by its id that's gone is gone: never moved to another copy)
      if (i == null && !k.startsWith("pvi")) { alt ??= new Map(pvK.alts.map((x, j) => [x, j])); i = alt.get(k); }
      M.sel.delete(k);
      if (i != null && !M.sel.has(keys[i])) { it.t = tr[i]; it.n = i + 1; it.key = keys[i]; M.sel.set(keys[i], it); }
      if (M.anchor === k) M.anchor = i != null ? keys[i] : null;
      changed = true;
    }
    return changed;
  }
  // a library song's row in the library browser: found in the lists the page was drawn from
  function libTrack(li, rk) {
    const cur = S.br.stack[S.br.stack.length - 1];
    const same = (t) => t && String(t.ratingKey) === rk;
    const inAl = li.closest("[data-al-inalbum]")?.dataset.alInalbum;
    const lists = [inAl && S.br.cache.get(`/api/browse/album/${inAl}`)?.tracks,
      cur?.view === "album" && S.br.cache.get(`/api/browse/album/${cur.key}`)?.tracks,
      S.br.found?.tracks,
      (cur?.view === "fymix" || cur?.view === "fyyear") && typeof fyList === "function" && fyList()];
    for (const l of lists) { const t = Array.isArray(l) && l.find(same); if (t) return t; }
    for (const d of S.br.cache.values()) {                 // (anything else the page was drawn from)
      for (const l of [d?.tracks, d?.popular, d?.top]) { const t = Array.isArray(l) && l.find(same); if (t) return t; }
    }
    return null;
  }
  const brRow = (el) => {
    const li = el.closest?.("li");
    if (!li || !$("#brBody").contains(li) || S.pickFor) return null;
    // (audit 18 Dec: a YouTube Music video's row is a "ytm-song" too, and was ticked and sent as a song - to the song
    // download, not its own Download Video. Videos aren't selected.)
    if (li.matches(".ytm-video")) return null;
    if (li.matches(".al-trk[data-play-row]") || li.matches("li.ytm-song[data-ytm-id]") || li.querySelector(":scope > [data-tdr-track]")) return li;
    return null;
  };
  function brItem(li) {
    const lm = li.querySelector(":scope > [data-lm-more]");
    if (lm) {
      // (audit 18 Dec: a phone or PC song was keyed by its row number, which a new search hands to another song: its
      // tick stopped showing, it was still acted on, and ticked again it was acted on twice. Keyed by the song's own
      // id now ("lcl_…", the device's - never sent to the server). The row number is kept only in a list that holds
      // the song more than once (a phone playlist can), where it's what tells the copies apart.)
      const i = +lm.dataset.lmMore, t = window.LocalUI?.trackAt?.(i);
      return t ? { key: window.LocalUI.repeated?.(t) ? `lm${i}:${t.ratingKey}` : `lm:${t.ratingKey}`, src: "lm", t } : null;
    }
    if (li.dataset.ytmId) { const t = window.YtmSel?.song(li.dataset.ytmId); return t ? { key: "yt" + t.id, src: "ytm", t } : null; }
    const td = li.querySelector(":scope > [data-tdr-track]");
    if (td) { const t = S.tdrSeen?.tracks?.[td.dataset.tdrTrack]; return t ? { key: "td" + t.id, src: "tdr", t } : null; }
    const rk = li.dataset.playRow, t = rk && libTrack(li, rk);
    return t ? { key: "lib" + rk, src: "lib", t } : null;
  }
  // A queue's song: keyed by its place counted from the queue's start as it was (player.js qCuts: the songs Up Next's
  // refill has cut off the front since), so a refill trimming earlier songs doesn't move or lose the ticks (review
  // 2026-12-11; keyed by the place now, they went to "not showing")
  const qCut = () => (typeof qCuts !== "undefined" ? qCuts : 0);
  const qKey = (k, t) => `q${k + qCut()}|${t.ratingKey}`;
  const qItem = (li) => {
    const k = +li.dataset.q, t = S.pl.queue[k];
    return t ? { key: qKey(k, t), src: "q", t, k } : null;
  };
  // (the queue changed under the ticks: each found where it is now - its place, else the nearest place with that song,
  // as qFind; one that's gone is dropped)
  function qRemap() {
    const q = S.pl.queue, cut = qCut();
    let changed = false;
    for (const [key, it] of [...M.sel]) {
      const abs = +key.slice(1, key.indexOf("|")), rk = String(it.t?.ratingKey);
      let k = abs - cut;
      if (!(q[k] && String(q[k].ratingKey) === rk)) {
        let best = -1;
        for (let n = 0; n < q.length; n++) if (q[n] && String(q[n].ratingKey) === rk && (best < 0 || Math.abs(n - k) < Math.abs(best - k))) best = n;
        k = best;
      }
      const nk = k >= 0 ? qKey(k, q[k]) : null;
      if (nk === key && it.k === k && it.t === q[k]) continue;
      M.sel.delete(key);
      if (nk && !M.sel.has(nk)) { Object.assign(it, { key: nk, k, t: q[k] }); M.sel.set(nk, it); }
      if (M.anchor === key) M.anchor = nk;
      changed = true;
    }
    return changed;
  }
  // (find: the list's own Find or filter box, if it has something typed: what hides ticked songs)
  const boxWord = (sel, word) => () => ($(sel)?.value || "").trim() ? word : "";
  const qAd = (id, box) => ({ id, el: () => $("#" + id), row: (el) => el.closest?.("li[data-q]"), item: qItem, scope: () => "queue", queue: true,
    find: boxWord(box, "the filter") });
  const ADS = [
    { id: "pvBody", el: () => $("#pvBody"), row: (el) => el.closest?.("tr[data-k]"), item: pvItem, scope: () => S.pv, find: () => boxWord("#pvFilter", "Find")() || (typeof mvOnly === "function" && mvOnly() ? "Only Songs With Videos" : "") },
    { id: "brBody", el: () => $("#brBody"), row: brRow, item: brItem, scope: () => S.br.stack[S.br.stack.length - 1], find: () => (typeof mvBr === "function" && mvBr() ? "Only Songs With Videos" : $("#brBody .plex-shut") ? "On Plex being folded away" : "") },
    qAd("qList", "#qFilter"), qAd("npNext", "#npFilter"),
  ];
  const adOf = (el) => ADS.find((a) => a.el()?.contains(el) && a.row(el));
  const rows = () => (M.ad ? [...M.ad.el().querySelectorAll("tr, li")].filter((r) => M.ad.row(r) === r) : []);
  // (the rows on show, in the list's order as it is now: filtered, sorted. Not a closed album's songs under its row)
  const shown = () => rows().filter((r) => r.getClientRects().length);
  const keyOf = (row) => M.ad.item(row)?.key;

  // ---- what each song can have done to it
  const isExtOnly = (it) => it.src === "pv" && it.t.extOnly;
  // the library's (or the phone's) song, for a playlist
  function libOf(it) {
    const t = it.t;
    if (it.src === "tdr" || it.src === "ytm") return t.lib || null;
    if (isExtOnly(it) || isBook(t)) return null;
    if (it.src === "q") return isTidal(t) ? t.fallback || null : t.ratingKey != null ? t : null;
    return t;
  }
  // the song as it goes in the queue
  function queueOf(it) {
    const t = it.t;
    if (it.src === "tdr") return t.lib || tdrCanStream(t) ? tdrQueueTrack(t) : null;
    if (it.src === "ytm") return t.lib && playable(t.lib) ? t.lib : null;
    if (it.src === "pv") return pvPlayable(t) ? (S.pv?.kind === "ext" ? pvSong(t) : t) : null;
    return playable(t) ? t : null;
  }
  // a Plex song this device can download (the app's On This Phone downloads)
  const phoneDl = (it) => {
    const t = libOf(it), rk = String(t?.ratingKey || "");
    return t && !t.local && /^\d+$/.test(rk) && !isTidal(t) && !t.extOnly && !Offline.has(rk) ? t : null;
  };
  const dlCan = () => !S.offline && !!Offline.can;
  // a Tidal song to download with Tidarr: its Tidal id
  function tidalId(it) {
    if (!S.can?.tidalDownload || S.offline) return null;
    const t = it.t;
    if (it.src === "tdr") return !t.lib && !tdrNoGet(t) && /^\d+$/.test(String(t.id || "")) ? String(t.id) : null;
    if (isExtOnly(it) && S.pv.svc === "tidal") return !t.unavailable && !t.atmos && /^\d+$/.test(String(t.ext || "")) ? String(t.ext) : null;
    return null;
  }
  // a YouTube Music song to download with yt-dlp
  function ytmSong(it) {
    if (!S.can?.ytmDownload || S.offline) return null;
    const t = it.t;
    if (it.src === "ytm") return window.YtmSel?.canDl(t) ? t : null;
    if (isExtOnly(it) && S.pv.svc === "ytm" && !t.unavailable && /^[A-Za-z0-9_-]{11}$/.test(String(t.ext || "")))
      return { id: t.ext, title: t.title, artist: t.artist, album: t.album, duration: t.duration };
    return null;
  }
  // into a playlist: the library's songs, else a Tidal or YouTube Music song that's downloaded first and waits
  const svcAddable = (it) => !libOf(it) && !S.offline &&
    ((it.src === "tdr" && tdrCanAddPl(it.t)) || (it.src === "ytm" && !!window.YtmSel?.canAdd(it.t)));
  const plAddable = (it) => !!libOf(it) || svcAddable(it);
  // a song of the Plex library itself, for the owner to delete from it (deleted.js)
  const delKey = (it) => window.LibDel?.key(libOf(it)) || null;
  const pvRows = () => M.ad?.id === "pvBody" && S.pv?.kind === "playlist" && pvRemovable();

  // ---- the bar
  let bar = null;
  const BTN = (act, label, n, total, show = true) => !show ? "" :
    `<button type="button" class="${act === "cancel" ? "ghost" : ""}" data-ms="${act}" ${n ? "" : "disabled"}` +
    `${n && n < total ? ` title="${n} of the ${total} can"` : ""}>${label}${n && n < total ? ` <span class="msel-of">(${n})</span>` : ""}</button>`;
  function render() {
    if (!M.on) { room(0); bar?.remove(); bar = null; return; }
    const it = picked(), n = it.length, all = M.sel.size, vis = showingCount(), hid = all - vis;
    if (!hid) M.only = false;
    const cnt = (f) => it.filter(f).length;
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "mselBar"; bar.className = "msel-bar"; bar.setAttribute("role", "toolbar"); bar.setAttribute("aria-label", "Selected songs");
      bar.onclick = (ev) => { const b = ev.target.closest("[data-ms]"); if (b && !b.disabled) act(b.dataset.ms); };
      document.body.append(bar);
    }
    const q = M.ad.queue;
    // (Cancel beside the count: on a phone the actions scroll sideways, and Cancel mustn't scroll away)
    // (ticked songs a Find or filter hides are done too, unless Only Showing's pressed: the bar says how many are hidden)
    const hidTip = esc(`${songs(hid)} ${hid === 1 ? "is" : "are"} ticked but ${hidWhy()}`);
    const html = `<div class="msel-top"><span class="msel-n">${M.only ? `${vis} of ${all}` : all} Selected</span>` +
      (hid ? `<span class="msel-hid muted small" title="${hidTip}">(${hid} Hidden${M.only ? `: left out` : ""})</span>` : "") +
      `${BTN("cancel", "Cancel", 1, 1)}</div><div class="msel-acts">` +
      (hid ? `<button type="button" class="ghost${M.only ? " on" : ""}" data-ms="only" aria-pressed="${M.only}" title="${M.only ?
        `Do all ${all}, hidden ones too` : `Do just the ${vis} showing`}">Only Showing</button>` : "") +
      BTN("all", "Select All", 1, 1) +
      (q ? BTN("qnext", "Play Next", cnt((x) => qAt(x) !== S.pl.i), n) + BTN("qrm", "Remove From Queue", cnt((x) => qAt(x) !== S.pl.i), n)
        : BTN("next", "Play Next", cnt((x) => !!queueOf(x)), n) + BTN("end", "Add to Queue", cnt((x) => !!queueOf(x)), n)) +
      BTN("pl", S.app === "play" && !S.offline ? "Add/Remove From Playlist" : "Add to Playlist", cnt(plAddable), n) +
      BTN("pvrm", "Remove From This Playlist", cnt((x) => !x.t.extOnly), n, pvRows()) +
      BTN("dl", "Download", cnt((x) => !!phoneDl(x)), n, dlCan() && !q) +
      BTN("tdr", "Get From Tidal", cnt((x) => !!tidalId(x)), n, !!S.can?.tidalDownload && !S.offline && it.some((x) => x.src === "tdr" || (isExtOnly(x) && S.pv?.svc === "tidal"))) +
      BTN("ytm", "Get From YouTube Music", cnt((x) => !!ytmSong(x)), n, !!S.can?.ytmDownload && !S.offline && it.some((x) => x.src === "ytm" || (isExtOnly(x) && S.pv?.svc === "ytm"))) +
      BTN("del", "Delete From Library", cnt((x) => !!delKey(x)), n, !!window.LibDel?.can() && !q && it.some((x) => !!delKey(x))) +
      `</div>`;
    // (only when it's changed: the list's drawn again often - a download's state, the next song - and a button made
    // again under the pointer could lose a click)
    if (html !== bar.dataset.html) { bar.innerHTML = html; bar.dataset.html = html; }
    // (above the player bar, or at the bottom of Now Playing)
    const np = M.ad.id === "npNext", pl = $("#player");
    bar.style.bottom = (np || !pl || pl.hidden ? 0 : pl.offsetHeight) + 10 + "px";
    bar.classList.toggle("msel-np", np);
    room(bar.offsetHeight + 16);
    mark();
  }
  // room under the list while the bar's over its end (the list's own scrolling box, or the page's)
  let roomed = null;
  function room(px) {
    if (roomed) { roomed.el.style.paddingBottom = roomed.was; roomed = null; }
    if (!px || !M.ad) return;
    let el = M.ad.el();
    while (el && el !== document.body && !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
    if (!el || el === document.body) el = document.scrollingElement || document.documentElement;
    roomed = { el, was: el.style.paddingBottom };
    el.style.paddingBottom = `${(parseFloat(getComputedStyle(el).paddingBottom) || 0) + px}px`;
  }
  function mark() {
    if (!M.ad) return;
    remap();
    for (const r of rows()) r.classList.toggle("msel", M.on && M.sel.has(keyOf(r)));
    M.ad.el()?.classList.toggle("msel-mode", M.on);
    allBox();
  }

  // ---- selecting
  function start(ad, row) {
    if (M.on && M.ad !== ad) stop();
    if (!M.on) {
      Object.assign(M, { on: true, ad, scope: ad.scope(), sel: new Map(), anchor: null, only: false });
      watch();
    }
    if (row) toggle(row, true);
    render();
  }
  function stop() {
    if (!M.on) return;
    const ad = M.ad;
    M.on = false; M.sel = new Map(); M.only = false;
    for (const r of ad.el()?.querySelectorAll(".msel") || []) r.classList.remove("msel");
    ad.el()?.classList.remove("msel-mode");
    M.ad = null; obs?.disconnect(); clearInterval(M.timer);
    render(); allBox();
  }
  function toggle(row, on) {
    remap();
    const it = M.ad.item(row);
    if (!it) return toast("That one can't be selected");
    if (on ?? !M.sel.has(it.key)) M.sel.set(it.key, it); else M.sel.delete(it.key);
    M.anchor = it.key;
  }
  // (Shift: the run between the last one clicked and this one, as the list shows now - filtered and sorted. The rows a
  // filter hides in between aren't ticked; the last one clicked hidden now: this one's ticked, and starts the next run)
  function range(row) {
    remap();
    const all = shown(), keys = all.map(keyOf);
    const a = keys.indexOf(M.anchor), b = keys.indexOf(keyOf(row));
    if (a < 0 || b < 0) return toggle(row, true);
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) { const it = M.ad.item(all[i]); if (it) M.sel.set(it.key, it); }
  }
  function selectAll() { remap(); for (const r of shown()) { const it = M.ad.item(r); if (it) M.sel.set(it.key, it); } render(); }
  // drawn again (a filter, a sort, a download's state, the next song): the ticks put back and the bar's counts made
  // again (how many a filter hides); another page: it ends
  let obs = null;
  function watch() {
    obs?.disconnect();
    obs = new MutationObserver(() => { if (!still()) return stop(); render(); });
    obs.observe(M.ad.el(), { childList: true, subtree: true });
    clearInterval(M.timer);
    M.timer = setInterval(() => { if (!still()) stop(); }, 1000);
  }
  const still = () => M.on && M.ad.scope() === M.scope && !!M.ad.el()?.getClientRects().length && (M.ad.id !== "brBody" || !S.pickFor);

  // A tick box at the start of every song's row, always there with a mouse (2026-12-08, the owner's ask: "show little
  // boxes to the left like in windows explorer but always"). A click on one ticks it, starting a selection; Shift-click
  // ticks a run. Put in each row as it's drawn (rows are drawn again often: a filter, a download's state, the next song).
  // Not on a touch screen: a long press starts selecting there.
  const fine = () => matchMedia("(pointer: fine)").matches;
  function boxes() {
    if (!fine()) return;
    pvK = null;
    for (const ad of ADS) {
      const el = ad.el(); if (!el) continue;
      for (const r of el.querySelectorAll("tr[data-k], li")) {
        if (ad.row(r) !== r) continue;
        const at = r.tagName === "TR" ? r.firstElementChild : r;
        if (!at || at.firstElementChild?.classList.contains("msel-box") || !ad.item(r)) continue;
        const b = document.createElement("span");
        b.className = "msel-box"; b.title = "Select";
        at.prepend(b);
      }
    }
  }
  // and one in the playlist table's header that ticks (or unticks) them all (2026-12-10, the owner's ask: "add a Select
  // All checkbox in the header"): ticked when every song is, a dash when only some are
  function allBox() {
    const th = $("#pvTbl thead th.c-num");
    if (!th) return;
    let b = th.querySelector(":scope > .msel-all");
    if (!fine()) { b?.remove(); return; }
    if (!b) {
      b = document.createElement("span");
      b.className = "msel-box msel-all"; b.setAttribute("role", "checkbox");
      th.prepend(b);
    }
    const ad = ADS[0], on = M.on && M.ad === ad;
    pvK = null;
    const n = on ? shown().filter((r) => M.sel.has(keyOf(r))).length : 0;
    const all = on && n > 0 && n === shown().filter((r) => ad.item(r)).length;
    b.classList.toggle("on", all); b.classList.toggle("part", n > 0 && !all);
    b.setAttribute("aria-checked", all ? "true" : n ? "mixed" : "false");
    b.title = all ? "Select None" : "Select All";
  }
  function allClick() {
    const ad = ADS[0];
    if (!ad.el()?.getClientRects().length) return;
    // (ticked when every song showing is: Select None unticks those, and leaves any Find hides)
    if (M.on && M.ad === ad && $("#pvTbl .msel-all.on")) { remap(); for (const r of shown()) M.sel.delete(keyOf(r)); return M.sel.size ? render() : stop(); }
    if (!M.on || M.ad !== ad) start(ad);
    selectAll();
    if (!M.sel.size) stop();
  }
  let boxPend = 0;
  const boxSoon = () => { if (!boxPend) boxPend = requestAnimationFrame(() => { boxPend = 0; boxes(); allBox(); }); };
  for (const ad of ADS) { const el = ad.el(); if (el) new MutationObserver(boxSoon).observe(el, { childList: true, subtree: true }); }
  matchMedia("(pointer: fine)").addEventListener?.("change", boxSoon);
  boxSoon();

  // clicks, before the lists' own (on the document, so before any list's own capturing ones: foryou.js)
  document.addEventListener("click", (ev) => {
    if (Date.now() < (M.swallow || 0)) { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
    if (ev.target.closest?.("#pvTbl thead .msel-all")) { ev.preventDefault(); ev.stopImmediatePropagation(); return allClick(); }
    const ad = adOf(ev.target); if (!ad) return;
    const row = ad.row(ev.target);
    const mod = ev.ctrlKey || ev.metaKey || ev.shiftKey, box = !!ev.target.closest(".msel-box");
    if (!(M.on && M.ad === ad) && !(mod && !isTouch()) && !box) return;
    if (S.shufPick && ad.id === "pvBody") return;          // (picking a song for Shuffle Settings: its own)
    ev.preventDefault(); ev.stopImmediatePropagation();
    getSelection()?.removeAllRanges();
    if (!M.on || M.ad !== ad) return start(ad, row);
    if (ev.shiftKey && M.anchor != null) range(row); else toggle(row);
    if (!M.sel.size) return stop();
    render();
  }, true);
  document.addEventListener("dblclick", (ev) => {
    if (M.on && adOf(ev.target) === M.ad) { ev.preventDefault(); ev.stopImmediatePropagation(); }
  }, true);
  // a long press (touch): selecting starts with that song
  let press = null;
  document.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType === "mouse" || ev.button > 0) return;
    const ad = adOf(ev.target); if (!ad) return;
    const row = ad.row(ev.target);
    clearTimeout(press?.t);
    press = { x: ev.clientX, y: ev.clientY, t: setTimeout(() => {
      press = null;
      M.swallow = Date.now() + 700;                       // (the tap that ends the press isn't a tap)
      navigator.vibrate?.(15);
      if (M.on && M.ad === ad) { toggle(row); M.sel.size ? render() : stop(); } else start(ad, row);
    }, 480) };
  }, true);
  const unpress = () => { clearTimeout(press?.t); press = null; };
  document.addEventListener("pointermove", (ev) => { if (press && Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > 10) unpress(); }, true);
  for (const type of ["pointerup", "pointercancel", "scroll"]) document.addEventListener(type, unpress, true);
  document.addEventListener("contextmenu", (ev) => { if (adOf(ev.target) && (M.on || isTouch())) ev.preventDefault(); }, true);
  document.addEventListener("keydown", (ev) => {
    if (!M.on || ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName) || $("#dlg")?.open) return;
    if (ev.key === "Escape") stop();
    else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "a") { ev.preventDefault(); selectAll(); }
  });

  // ---- doing it
  // the ticked songs: the ones showing in the list's order, then the ones a Find or filter hides (or a search no longer
  // shows) in their own order - a playlist's or the queue's places, else the order they were ticked. All of them are
  // done (2026-12-18, the owner's "needs to survive filter changes"; until then hidden ones were left out - audit
  // 2026-12-11, 10); with Only Showing pressed, just the ones showing
  function picked() {
    if (!M.on) return [];
    remap();
    const order = new Map(shown().map((r, i) => [keyOf(r), i]));
    const vis = [...M.sel.values()].filter((x) => order.has(x.key)).sort((a, b) => order.get(a.key) - order.get(b.key));
    if (M.only) return vis;
    const at = (x) => x.n ?? x.k ?? Infinity;
    const hid = [...M.sel.values()].filter((x) => !order.has(x.key));
    return vis.concat(hid.map((x, i) => [x, i]).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map((p) => p[0]));
  }
  function showingCount() {
    const on = new Set(shown().map(keyOf));
    let n = 0;
    for (const k of M.sel.keys()) if (on.has(k)) n++;
    return n;
  }
  const hidWhy = () => { const w = M.ad?.find?.(); return w ? `hidden by ${w}` : "not showing"; };
  const left = (n, why) => n ? ` ${songs(n)} left out: ${why}.` : "";
  const qAt = (it) => qFind(it.t, it.k);
  async function act(a) {
    if (a === "cancel") return stop();
    if (a === "all") return selectAll();
    if (a === "only") { M.only = !M.only; return render(); }
    const it = picked(), hid = M.sel.size - showingCount();
    if (!it.length) return toast(hid ? `None of the ticked songs are showing: ${songs(hid)} ${hidWhy()}. Press Only Showing again to do them too.` : "Nothing is ticked");
    if (a === "next" || a === "end") {
      const ts = it.map(queueOf).filter(Boolean);
      if (!ts.length) return toast("None of these can play here");
      (a === "next" ? playNext : addToQueue)(ts);
      if (ts.length < it.length) toast(`${songs(ts.length)} ${a === "next" ? "play next" : "added to the queue"}.${left(it.length - ts.length, "not in your library, or not downloaded")}`, 6000);
      return stop();
    }
    if (a === "qnext" || a === "qrm") return queueBatch(a, it);
    if (a === "pl") return addToPl(it);
    if (a === "pvrm") return pvBatchRemove(it, hid);
    // (asked first, with exactly what would go; the ticks stay until it's done, so Cancel loses nothing)
    if (a === "del") {
      const ts = it.filter(delKey).map(libOf);
      if (!ts.length) return toast("None of these are in your Plex library");
      if (ts.length < it.length) toast(`${left(it.length - ts.length, "not in your Plex library").trim()}`, 4000);
      return window.LibDel.ask(ts);
    }
    if (a === "dl") {
      const ts = it.map(phoneDl).filter(Boolean);
      if (!ts.length) return toast("These are all on this device already, or can't be downloaded");
      stop();
      Offline.downloadSongs(ts, PS.quality);
      const skip = it.length - ts.length;
      if (skip) setTimeout(() => toast(`Downloading ${songs(ts.length)}.${left(skip, "already on this device, or not in your library")}`, 6000), 300);
      return;
    }
    if (a === "tdr") {
      const ids = [...new Set(it.map(tidalId).filter(Boolean))];
      if (!ids.length) return toast("None of these can be downloaded from Tidal");
      const inBrowse = M.ad.id === "brBody";            // (search's rows drawn again with their state, as one song's)
      stop();
      const skip = it.length - ids.length;
      if (skip) toast(`${left(skip, "already yours, or not on Tidal").trim()}`, 4000);
      return tdrDownload(ids.map((id) => ({ kind: "track", id })), songs(ids.length), inBrowse ? () => renderBrowse() : undefined);
    }
    if (a === "ytm") {
      const ts = it.map(ytmSong).filter(Boolean);
      if (!ts.length) return toast("None of these can be downloaded from YouTube Music");
      stop();
      return window.YtmSel.download(ts, it.length - ts.length);
    }
  }

  // Add/Remove From Playlist: the library's songs in the usual tick list; then a Tidal or YouTube Music song you
  // haven't got in that service's own (downloaded first, waiting beside the playlist), as their albums do
  async function addToPl(it) {
    const lib = it.map(libOf).filter(Boolean), tdr = it.filter((x) => x.src === "tdr" && svcAddable(x)).map((x) => x.t),
      ytm = it.filter((x) => x.src === "ytm" && svcAddable(x)).map((x) => x.t);
    const skip = it.length - lib.length - tdr.length - ytm.length;
    if (!lib.length && !tdr.length && !ytm.length) return toast("None of these can go in a playlist");
    stop();
    if (skip) toast(`${left(skip, "not in your library, and can't be downloaded").trim()}`, 6000);
    if (lib.length) await addToPlaylist(lib);
    if (tdr.length) await tdrAlbumAddToPlaylist({ title: `${songs(tdr.length)} from Tidal`, items: tdr });
    if (ytm.length) await window.YtmSel.addPl(ytm, `${songs(ytm.length)} from YouTube Music`);
  }

  // Remove From This Playlist: one checked write for them all (pvRemove's, a song at a time); offline, each kept
  // for later as one song's is
  async function pvBatchRemove(it, hid = 0) {
    const v = S.pv;
    const out = it.filter((x) => x.src === "pv" && !x.t.extOnly).map((x) => ({ t: x.t, at: x.n - 1, id: (typeof ITEM_ID !== "undefined" && ITEM_ID.get(x.t)) || null }))
      .sort((a, b) => a.at - b.at);
    if (!out.length) return toast("None of these are your library's songs in this playlist");
    if (!pvRemovable() || v.kind !== "playlist") return toast("This playlist can't be changed");
    // (ticked ones Find hides: the question says they go too - or, with Only Showing, that they stay in)
    const hidNote = !hid ? "" : M.only
      ? `<p class="muted">${hid} more ticked ${hid === 1 ? "song is" : "songs are"} ${hidWhy()}: ${hid === 1 ? "it stays" : "they stay"} in.</p>`
      : `<p class="muted">${hid === 1 ? "1 of them is" : `${hid} of them are`} ${hidWhy()}.</p>`;
    if ((out.length > 1 || hid) && !(await dialog("Remove From Playlist?", `<p>Take ${songs(out.length)} out of “${esc(v.title)}”?</p>${hidNote}`, { ok: "Remove" }))) return;
    stop();
    if (S.offline) {
      let n = 0;
      for (const { t, at } of out.slice().reverse()) {        // (from the end, so the places before stay right)
        const i = v.tracks[at] === t ? at : v.tracks.indexOf(t);
        if (i < 0) continue;
        const copies = v.tracks.filter((x) => String(x.ratingKey) === String(t.ratingKey)).length;
        if (!Later.op({ pid: v.pid, title: v.title, kind: "remove", rk: t.ratingKey, pos: i, copies })) { toast(`Only ${n} removed: ${LATER_FULL}`, 8000); break; }
        v.tracks.splice(i, 1); n++;
      }
      pvKeepScroll();
      return n && toast(`Removed ${songs(n)} from “${v.title}”: ${LATER}`, 8000);
    }
    let gone = [];
    try {
      const res = await pvChange(v.pid, (items) => { const r = removeFrom(items, out); gone = r.gone; return r.keep; });
      if (!res) return toast("None of them are in this playlist any more");
      const missed = out.length - gone.length;
      if (!res.r.verified) return toast(`Removed ${songs(gone.length)}, but the read-back didn't match. Please check it in the editor.`, 8000);
      toast(`Removed ${songs(gone.length)} from “${res.name}”${missed ? ` (${missed} weren't in it any more)` : ""}`, 8000,
        ["Undo", () => pvBatchPutBack(v.pid, gone)]);
    } catch (e) { toast("Couldn't remove them: " + e.message, 6000); }
  }
  // (the playlist as Plex has it now, less these: each at its place, or the nearest copy of it if it's moved meanwhile.
  // {keep: the list left, or null for no change; gone: [{t, pos}]})
  function removeFrom(items, out) {
    const used = new Set(), gone = [];
    for (const { t, at, id } of out) {
      const rk = String(t.ratingKey);
      // (its own entry, by id, where that's known: gone already, nothing else is taken in its place)
      if (id) { const p = items.findIndex((x, i) => String(x.itemId) === id && !used.has(i)); if (p >= 0) { used.add(p); gone.push({ t, pos: p }); } continue; }
      let p = items[at] && String(items[at].ratingKey) === rk && !used.has(at) ? at : -1;
      if (p < 0) {
        let best = -1;
        items.forEach((x, i) => { if (String(x.ratingKey) === rk && !used.has(i) && (best < 0 || Math.abs(i - at) < Math.abs(best - at))) best = i; });
        p = best;
      }
      if (p >= 0) { used.add(p); gone.push({ t, pos: p }); }
    }
    return { keep: gone.length ? items.filter((_, i) => !used.has(i)) : null, gone };
  }
  async function pvBatchPutBack(pid, gone) {
    try {
      const res = await pvChange(pid, (items) => {
        const back = items.slice();
        for (const g of gone.slice().sort((a, b) => a.pos - b.pos)) back.splice(Math.min(g.pos, back.length), 0, { ratingKey: g.t.ratingKey });
        return back;
      });
      toast(res.r.verified ? `Put ${songs(gone.length)} back ✓` : "Put back, but the read-back didn't match. Please check it in the editor.");
    } catch (e) { toast("Couldn't put them back: " + e.message, 6000); }
  }

  // the queue's own: Play Next (moved up, in their order) and Remove From Queue. The song playing stays where it is.
  function queueBatch(a, it) {
    const at = it.map((x) => qAt(x)).filter((k) => k >= 0 && k !== S.pl.i);
    const ks = [...new Set(at)].sort((x, y) => y - x);
    if (!ks.length) return toast("Nothing to change: that's the song playing");
    const moved = [];
    for (const k of ks) {                                   // (from the end, so the places before stay right)
      const [t] = S.pl.queue.splice(k, 1);
      shiftMarks(k, -1);
      if (k < S.pl.i) S.pl.i--;
      moved.unshift(t);
      if (a === "qrm" && S.pl.orig) S.pl.orig = S.pl.orig.filter((o) => o !== t);
    }
    if (a === "qnext") { S.pl.queue.splice(S.pl.i + 1, 0, ...moved); shiftMarks(S.pl.i + 1, moved.length); }
    stop();
    queueChanged();
    toast(a === "qnext" ? `${songs(moved.length)} play next` : `Removed ${songs(moved.length)} from the queue`);
  }

  $("#pvSelect")?.addEventListener("click", () => (M.on && M.ad?.id === "pvBody" ? stop() : window.MSel.startIn("pvBody")));

  // ---- Select, in a song's ⋮ (player.js popMenu): where its row is one of these lists'
  window.MSel = {
    menuItem(btn) {
      const ad = btn && adOf(btn);
      if (!ad || (M.on && M.ad === ad)) return null;
      const row = ad.row(btn);
      return ad.item(row) ? ["Select", () => start(ad, row)] : null;
    },
    // (the playlist page's Select button: selecting starts with nothing ticked)
    startIn(id) { const ad = ADS.find((a) => a.id === id); if (ad) start(ad, null); },
    get on() { return M.on; },
    // (which list it's on: pvBody, brBody, qList or npNext - native.js ppeBack)
    get where() { return M.on ? M.ad?.id || null : null; },
    stop,
    // (tests: tests/check_multisel.py)
    count: () => M.sel.size,
    _t: { delKey, libOf, queueOf, phoneDl, tidalId, ytmSong, svcAddable, plAddable, removeFrom, act, picked, barHtml: () => bar?.innerHTML || "" },
  };
})();
