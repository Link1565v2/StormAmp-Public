"use strict";
// Genres (Settings › StormAmp › Genres, the owner's; 2026-12-07, the user: take "Religious" off Skillet, Red and the
// rest). Every genre Plex has on the library's albums (app.py genres_read: read from Plex a genre at a time, kept a
// day), the albums with one, and Remove: that genre taken off the albums ticked (and their artists, if they have it),
// each one's genres locked so Plex's next refresh doesn't put it back.
// (audit 2026-12-11, 31: Put Back - the last Remove put back as it was, app.py genre_put_back. backSure: asked; backBusy: doing it)
const GEN = { list: null, q: "", genre: null, albums: [], off: new Set(), artists: true, sure: false, busy: false, backSure: false, backBusy: false };

async function genresDialog() {
  let d;
  toast("Reading the genres from Plex…");
  try { d = await api("/api/genres"); } catch (e) { return toast(e.message, 8000); }
  Object.assign(GEN, { list: d, q: "", genre: null, albums: [], off: new Set(), sure: false, busy: false, backSure: false, backBusy: false });
  await dialog("Genres", `<div class="gen-page" id="genPage"></div>`, {
    ok: "", cancel: "Close",
    onOpen: (b) => {
      const page = b.querySelector("#genPage");
      genDraw(page);
      page.addEventListener("click", (ev) => genClick(ev, page));
      page.addEventListener("input", (ev) => {
        if (ev.target.id === "genFind") { GEN.q = ev.target.value.trim(); genDrawList(page); }
      });
      page.addEventListener("change", (ev) => {
        const t = ev.target;
        if (t.id === "genArtists") GEN.artists = t.checked;
        else if (t.dataset.album) { t.checked ? GEN.off.delete(t.dataset.album) : GEN.off.add(t.dataset.album); GEN.sure = false; genDrawGo(page); }
      });
    },
  });
}

const genWhen = (at) => new Date(at * 1000).toLocaleString(undefined, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
const genN = (n, one, many = one + "s") => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function genDraw(page) {
  if (!GEN.genre) {
    page.innerHTML = `<p class="small muted">The genres Plex has on your albums, read ${esc(genWhen(GEN.list.at))}. Tap one to see its albums
      and take it off them.</p>
      <div class="gen-tools"><input id="genFind" type="search" placeholder="Find a genre" autocomplete="off" spellcheck="false" value="${esc(GEN.q)}">
      <button type="button" class="ghost" data-gen-fresh>Read Again From Plex</button></div>
      <div id="genBack" class="gen-back"></div><div id="genList" class="gen-list"></div>`;
    genDrawBack(page);
    return genDrawList(page);
  }
  page.innerHTML = `<button type="button" class="link-btn" data-gen-back>‹ All Genres</button>
    <h4 class="gen-h">${esc(GEN.genre)} <span class="muted small">${genN(GEN.albums.length, "album")}</span></h4>
    <p class="small muted">Untick any that should keep it. Remove takes ${esc(GEN.genre)} off the albums ticked, in Plex, and locks their
      genres so Plex doesn't put it back when it refreshes them (Edit Info can unlock them). Their other genres stay.</p>
    <label class="gen-art"><input type="checkbox" id="genArtists" ${GEN.artists ? "checked" : ""}> Their Artists Too <span class="muted small">(where the artist has it)</span></label>
    <div class="gen-albums">${GEN.albums.map((a) => `<label class="gen-album"><input type="checkbox" data-album="${esc(a.key)}" ${GEN.off.has(a.key) ? "" : "checked"}>` +
      `${art(a.thumb)}<span class="meta"><b>${esc(a.title)}</b><span class="muted small">${esc(a.artist)}${a.year ? ` · ${a.year}` : ""} · ${esc(a.genres.join(", "))}</span></span></label>`).join("")}</div>
    <div class="row gen-go" id="genGo"></div><p class="small" id="genSaid" hidden></p><div id="genBack" class="gen-back"></div>`;
  genDrawGo(page);
  genDrawBack(page);
}

// the last Remove, and Put Back for it (asked first, in place: a dialog would close this one)
function genDrawBack(page) {
  const box = page.querySelector("#genBack");
  if (!box) return;
  const r = GEN.list?.lastRemoval;
  if (!r) { box.innerHTML = ""; return; }
  // (what's still to put back: after a Put Back where some failed, only those)
  const on = [r.albums && genN(r.albums, "album"), r.artists && genN(r.artists, "artist")].filter(Boolean).join(" and ") || "nothing";
  const what = `${esc(r.genre)} on ${on}`;
  box.innerHTML = `<p class="small muted">Last removed: ${esc(r.genre)}, from ${on}` +
    `${r.at ? `, ${esc(genWhen(r.at))}` : ""}.</p><div class="row">` +
    (GEN.backBusy ? `<span class="muted small">Putting it back in Plex…</span>`
      : GEN.backSure ? `<span class="small">Put ${what} back, as they were before?</span>` +
        `<button type="button" class="primary" data-gen-back-yes>Yes, Put It Back</button><button type="button" class="ghost" data-gen-back-no>Cancel</button>`
      : `<button type="button" class="ghost" data-gen-putback>Put Back</button>`) + `</div>`;
}

function genDrawList(page) {
  const box = page.querySelector("#genList");
  if (!box) return;
  const m = TF.matcher(GEN.q);   // (the Library search's spelling rules: textfold.js)
  const gs = GEN.list.genres.filter((g) => !m || m(g.title));
  box.innerHTML = gs.length ? gs.map((g) => `<button type="button" class="gen-row" data-genre="${esc(g.title)}"><b>${esc(g.title)}</b>` +
    `<span class="muted small">${genN(g.albums, "album")}</span><span class="chev">›</span></button>`).join("")
    : `<p class="muted small">${GEN.list.genres.length ? "No genre like that." : "Plex has no genres on your albums."}</p>`;
}

function genDrawGo(page) {
  const go = page.querySelector("#genGo");
  if (!go) return;
  const n = GEN.albums.length - GEN.off.size;
  go.innerHTML = GEN.busy ? `<span class="muted small">Taking it off in Plex…</span>`
    : !n ? `<span class="muted small">No albums ticked.</span>`
    : GEN.sure ? `<span class="small">Take ${esc(GEN.genre)} off ${genN(n, "album")}${GEN.artists ? " and their artists" : ""}?</span>` +
      `<button type="button" class="danger" data-gen-yes>Yes, Remove It</button><button type="button" class="ghost" data-gen-no>Cancel</button>`
    : `<button type="button" class="danger" data-gen-remove>Remove From ${genN(n, "Album")}</button>`;
}

async function genClick(ev, page) {
  const t = ev.target;
  if (t.closest("[data-gen-back]")) { GEN.genre = null; return genDraw(page); }
  if (t.closest("[data-gen-fresh]")) {
    t.disabled = true; t.textContent = "Reading…";
    try { GEN.list = await api("/api/genres?fresh=1"); } catch (e) { toast(e.message, 8000); }
    return genDraw(page);
  }
  const row = t.closest("[data-genre]");
  if (row) {
    let d;
    try { d = await api(`/api/genres/albums?g=${encodeURIComponent(row.dataset.genre)}`); } catch (e) { return toast(e.message, 8000); }
    Object.assign(GEN, { genre: d.genre, albums: d.albums, off: new Set(), sure: false });
    return genDraw(page);
  }
  if (t.closest("[data-gen-remove]")) { GEN.sure = true; return genDrawGo(page); }
  if (t.closest("[data-gen-no]")) { GEN.sure = false; return genDrawGo(page); }
  if (t.closest("[data-gen-putback]")) { GEN.backSure = true; return genDrawBack(page); }
  if (t.closest("[data-gen-back-no]")) { GEN.backSure = false; return genDrawBack(page); }
  if (t.closest("[data-gen-back-yes]")) {
    // (the removal shown, by its id and time: if another window has removed or put back since, the server refuses -
    // 409 - and the page is read again, rather than putting back one that isn't the one shown)
    const lr = GEN.list?.lastRemoval;
    if (!lr) return;
    GEN.backSure = false; GEN.backBusy = true; genDrawBack(page);
    let r;
    try { r = await api("/api/genres/putback", { id: lr.id || "", at: lr.at, genre: lr.genre }); }
    catch (e) {
      GEN.backBusy = false;
      if (e.status === 409) { try { GEN.list = await api("/api/genres"); } catch { /* (as it was) */ } genDraw(page); }
      else genDrawBack(page);
      return toast("Couldn't put it back: " + e.message, 8000);
    }
    GEN.backBusy = false;
    try { GEN.list = await api("/api/genres"); } catch { GEN.list = { ...GEN.list, lastRemoval: null }; }
    const back = [r.albums && genN(r.albums, "album"), r.artists && genN(r.artists, "artist")].filter(Boolean).join(" and ");
    toast((back ? `Put ${r.genre} back on ${back}.` : `Couldn't put ${r.genre} back.`) +
      (r.failed?.length ? ` Couldn't for ${genN(r.failed.length, "of them", "of them")}: ${r.failed.slice(0, 5).map((f) => `${f.title} (${f.error})`).join("; ")}.` : "") +
      (r.left ? " Press Put Back again to try those again." : ""), r.failed?.length ? 12000 : 8000);
    if (GEN.genre === r.genre) {                       // (its albums page: read again, with them back on it)
      try { const d = await api(`/api/genres/albums?g=${encodeURIComponent(r.genre)}`); Object.assign(GEN, { albums: d.albums, off: new Set(), sure: false }); } catch { /* (as it was) */ }
    }
    return genDraw(page);
  }
  if (t.closest("[data-gen-yes]")) {
    const keys = GEN.albums.map((a) => a.key).filter((k) => !GEN.off.has(k)), said = page.querySelector("#genSaid");
    GEN.busy = true; GEN.sure = false; genDrawGo(page);
    let r;
    try { r = await api("/api/genres/remove", { genre: GEN.genre, albums: keys, artists: GEN.artists }); }
    catch (e) { GEN.busy = false; genDrawGo(page); said.hidden = false; said.textContent = e.message; return; }
    GEN.busy = false;
    const g = GEN.genre;
    try { GEN.list = await api("/api/genres"); } catch { /* (the list as it was) */ }
    const left = GEN.albums.filter((a) => GEN.off.has(a.key));
    Object.assign(GEN, { albums: left, off: new Set(left.map((a) => a.key)) });
    genDraw(page);
    const s2 = page.querySelector("#genSaid");
    s2.hidden = false;
    s2.textContent = `Took ${g} off ${genN(r.albums, "album")}` + (r.artists ? ` and ${genN(r.artists, "artist")}` : "") + "." +
      (r.artistsKept ? ` ${genN(r.artistsKept, "artist")} kept it, as another album of theirs still has it.` : "") +
      (r.failed.length ? ` Couldn't for ${genN(r.failed.length, "of them", "of them")}: ${r.failed.slice(0, 5).map((f) => `${f.title} (${f.error})`).join("; ")}` : "");
  }
}
