"use strict";
// The search box on an artist's page (2026-12-27, the user: "add a search on artist pages that searches only their stuff
// in all cases"): the library's, Tidal's, YouTube Music's and On This Phone's pages alike (app.js renderBrowse calls
// show once the page is drawn). Its words are kept with the page (its level's "find"), so back, another tab and a
// refresh come back to it. While it has any, the rest of the page is hidden under it (style.css .ar-finding), not
// taken away, and emptied it's all there again.
// What's searched: a library artist's albums and songs, and the songs crediting them on others' (GET
// /api/browse/artist/<key>/find); with their On Tidal or On YouTube Music open, what those have that the library hasn't;
// a Tidal artist's (/api/tidarr/artistfind) and a YouTube Music artist's (/api/ytmfind/channel/<id>/find) by their id,
// so never another artist's of the same name; the phone's from what it already read (local.js lmArtistFind).
// The rows are each place's own (app.js brSongRow and albumRow, tidal.js, ytmfind.js), so everything on them works.
window.ArtistFind = (() => {
  const VIEWS = { artist: "songs and albums", tdrArtist: "songs and albums on Tidal", ytmArtist: "songs, albums and videos on YouTube Music", lmArtist: "songs and albums" };
  const SVC = { tdr: { fold: "tidalArtist", name: "Tidal", least: 2 }, ytm: { fold: "ytmArtist", name: "YouTube Music", least: 2 } };
  const ids = new Map();            // "tdr|<library artist>" -> their id there (null: not there; {err}: it couldn't be asked), once the page's section knows
  const errs = new Map();           // path -> what went wrong (asked again when typed again)
  let timer = null, seq = 0;
  const top = () => S.br.stack[S.br.stack.length - 1];

  // where to look, for this page: [{svc, path (none: not known yet), folded, err}]
  function parts(cur, q) {
    const e = encodeURIComponent(q);
    if (cur.view === "lmArtist") return [{ svc: "lm" }];
    if (cur.view === "tdrArtist") return [{ svc: "tdr", path: `/api/tidarr/artistfind?id=${cur.key}&q=${e}` }];
    if (cur.view === "ytmArtist") return [{ svc: "ytm", path: `/api/ytmfind/channel/${cur.key}/find?q=${e}` }];
    const out = [{ svc: "lib", path: `/api/browse/artist/${cur.key}/find?q=${e}${mvBr() ? "&mv=1" : ""}` }];
    if (mvBr()) return out;          // (Only Songs With Videos, app.js: the library's only)
    if (S.pickFor || !playerBrowse()) return out;
    for (const [svc, may] of [["tdr", S.can?.tidal], ["ytm", S.can?.ytmSearch]]) {
      if (!may) continue;
      if (svcFolded(SVC[svc].fold)) { out.push({ svc, folded: true }); continue; }
      const id = ids.get(`${svc}|${cur.key}`);
      if (id === undefined) out.push({ svc });
      else if (id?.err) out.push({ svc, err: id.err });
      else if (id) out.push({ svc, path: svc === "tdr" ? `/api/tidarr/artistfind?id=${id}&q=${e}` : `/api/ytmfind/channel/${id}/find?q=${e}` });
    }
    return out;
  }
  const count = (n) => ` <span class="muted small">${n}</span>`;
  // (beside: Tidal's or YouTube Music's are shown under it, so it folds as the page's own does: app.js PlexFold)
  function libHtml(d, beside) {
    S.br.found = { artists: [], albums: d.albums, tracks: d.tracks };       // (the rows' clicks look their song up here)
    const [na, nt] = d.totals, more = (n, all) => (all > n ? count(`first ${n} of ${all}`) : count(all));
    const have = new Set(S.ed && !S.pickFor ? S.ed.rows.map((r) => r.t.ratingKey) : []);
    const sub = beside ? " br-sub" : "";
    const h = (na ? `<h4 class="br-sec${sub}">Albums${more(d.albums.length, na)}</h4>` +
        d.albums.map((a) => albumRow(a, [esc(a.artist), a.year, plural(a.tracks, "track")].filter(Boolean).join(" · "))).join("") : "") +
      (nt ? `<h4 class="br-sec${sub}">Songs${more(d.tracks.length, nt)}</h4><ul class="results">${d.tracks.map((t, i) => brSongRow(t, i, have)).join("")}</ul>` : "");
    return h && beside ? PlexFold.wrap("artist", na + nt, h) : h;
  }
  // (own: on a library artist's page, only what the library hasn't: the rest is above)
  function tdrHtml(d, own) {
    const al = d.albums.filter((a) => !own || !a.inLibrary), tr = d.tracks.filter((t) => !own || !t.lib), sub = own ? " br-sub" : "";
    return (al.length ? `<h4 class="br-sec${sub}">Albums${count(al.length)}</h4>` + al.map((a) => tdrAlbumRow(a, tdrAlbumSub(a, true), own)).join("") : "") +
      (tr.length ? `<h4 class="br-sec${sub}">Songs${count(tr.length)}</h4><ul class="results">${tr.map((t) => tdrTrackRow(t, songLinks(t, { tidal: true }), null, own)).join("")}</ul>` : "");
  }
  const partHtml = (p, d, own, beside) => p.svc === "lib" ? libHtml(d, beside) : p.svc === "tdr" ? tdrHtml(d, own) : window.ytmFindIn(d, own);

  // what's found so far; false: nothing to show yet (the page's own part is still being asked for)
  function draw(cur, found, q, force) {
    const own = cur.view === "artist";
    const none = `<p class="muted">Nothing of theirs${own ? " in your library" : ""} matches “${esc(q)}”.</p>`;
    let h = "";
    const all = parts(cur, q), beside = all.some((p) => SVC[p.svc] && q.length >= SVC[p.svc].least);
    for (const p of all) {
      const side = own && p.svc !== "lib", sv = SVC[p.svc], head = (rest) => (side ? `<h4 class="br-sec">On ${sv.name}${rest || ""}</h4>` : "");
      if (p.svc === "lm") { h += window.lmArtistFind?.(q) || none; continue; }
      if (sv && q.length < sv.least) { if (!side) h += `<p class="muted small">Type at least ${sv.least} letters.</p>`; continue; }
      if (p.folded) {
        h += `<h4 class="br-sec svc-fold" data-arf-open="${sv.fold}" role="button" tabindex="0" aria-expanded="false" title="Search their music on ${sv.name} too">` +
          `<span class="svc-chev" aria-hidden="true">▸</span>On ${sv.name} <span class="muted small">hidden: not searched</span></h4>`;
        continue;
      }
      const d = p.path && S.br.cache.get(p.path), err = p.err || (p.path && errs.get(p.path));
      if (d) {
        const x = partHtml(p, d, side, beside);
        h += side ? head(x ? "" : ` <span class="muted small">nothing more of theirs matches</span>`) + x : x || none;
      } else if (err) h += head() + `<p class="muted small">${esc(err)}</p>`;
      else {
        if (!side && !force) return false;
        h += head() + `<p class="muted small">Searching${sv ? ` ${sv.name}` : ""}…</p>`;
      }
    }
    found.innerHTML = h;
    if (typeof lmArtFill === "function" && cur.view === "lmArtist") lmArtFill(found);
    window.YtmSel?.shown?.();
    if (typeof tdrWatchShown === "function" && cur.view === "tdrArtist") tdrWatchShown();
    markPlaying();
    return true;
  }
  function run(cur, box, now) {
    const my = ++seq, found = $("#brBody .ar-found"), q = (cur.find || "").trim().slice(0, 200);
    if (!found) return;
    found.parentElement?.classList.toggle("ar-finding", !!q);   // (style.css hides what's beside it)
    if (!q) { found.innerHTML = ""; return; }
    const still = () => my === seq && found.isConnected && top() === cur;
    if (!draw(cur, found, q, now)) setTimeout(() => { if (still() && !S.br.cache.get(parts(cur, q)[0].path)) draw(cur, found, q, true); }, 200);
    for (const p of parts(cur, q)) {
      if (!p.path || S.br.cache.has(p.path) || (SVC[p.svc] && q.length < SVC[p.svc].least)) continue;
      errs.delete(p.path);
      brGet(p.path).catch((e) => { errs.set(p.path, e.message); }).then(() => { if (still()) draw(cur, found, q, true); });
    }
  }
  const boxOf = () => $("#brBody .ar-find");

  // the box, under the page's header (and what was typed in it, searched again: from what's kept, so at once)
  function show(cur, body) {
    const head = VIEWS[cur.view] && !S.br.failed && body.querySelector(".br-head");
    if (!head) return;
    body.querySelector(".ar-find")?.remove(); body.querySelector(".ar-found")?.remove();
    const name = head.querySelector("strong")?.textContent.trim() || "this artist";
    const box = document.createElement("div"), found = document.createElement("div");
    box.className = "ar-find"; found.className = "ar-found";
    box.innerHTML = `<input type="search" id="arFind" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" maxlength="200" ` +
      `placeholder="Search only ${esc(name)}…" aria-label="Search only ${esc(name)}'s ${VIEWS[cur.view]}">`;
    const inp = box.firstElementChild;
    inp.value = cur.find || "";
    // (in the page's bar, beside Keep Top, in place of its Find on this page: pagehead.js)
    body.querySelector(".ph-bar > .ph-find")?.remove();
    body.querySelector(".ph-bar").prepend(box); phUnder(body, found);
    const typed = () => { cur.find = inp.value; };
    inp.addEventListener("input", () => { typed(); clearTimeout(timer); timer = setTimeout(() => go(cur, box), 250); });
    inp.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); typed(); clearTimeout(timer); go(cur, box); if (isTouch()) inp.blur(); }
      else if (ev.key === "Escape") { ev.stopPropagation(); if (inp.value) { ev.preventDefault(); inp.value = ""; typed(); clearTimeout(timer); go(cur, box); } else inp.blur(); }
    });
    const open = (ev) => {
      const h = ev.target.closest("[data-arf-open]"); if (!h) return;
      ev.preventDefault(); ev.stopPropagation();
      svcSetFold(h.dataset.arfOpen, false);
      renderBrowse(brScroll());       // (the page's own section opens too, and says who they are there: known)
    };
    found.addEventListener("click", open);
    found.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") open(ev); });
    if (cur.find) run(cur, box, true);
  }
  function go(cur, box) {
    if (!box.isConnected || top() !== cur) return;
    run(cur, box);
    if ($("#tabBrowse").parentNode === $("#homeBrowse")) navRecord();      // (this page's entry, with its words)
  }
  // the page about to be drawn again under someone typing: the box they're in, back as it was
  function hold() {
    const a = document.activeElement;
    if (a?.id !== "arFind") return () => {};
    const at = [a.selectionStart, a.selectionEnd], cur = top();
    return () => {
      const b = $("#arFind");
      if (b && top() === cur) { b.focus({ preventScroll: true }); try { b.setSelectionRange(...at); } catch {} }
    };
  }
  // a library artist's id on a service, from the page's section once it's looked them up (null: not there; err: why it
  // couldn't be)
  function known(svc, key, id, err) {
    const k = `${svc}|${key}`, was = ids.get(k);
    ids.set(k, err ? { err } : id || null);
    const cur = top(), box = boxOf();
    if (was !== ids.get(k) && box && cur?.view === "artist" && cur.key === key && (cur.find || "").trim()) run(cur, box, true);
  }
  return { show, known, hold, on: (el) => !!el?.closest?.(".ar-found") };
})();
