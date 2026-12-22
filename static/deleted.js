"use strict";
// Delete From Library (2026-12-19, the owner's ask; the owner only: the server refuses everyone else, whatever a page
// shows). In a song's ⋮, an album's ⋮ and page (all its songs at once) and the bar for several songs (multisel.js). Always asked first, with exactly what would go,
// as the server worked it out (/api/library/delete/look); the delete is then for that and nothing else (its sig).
// The files go to StormAmp's trash, not for good: Settings › StormAmp › Deleted Songs puts them back (deleted.py).
(() => {
  const size = (n) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
  const day = (s) => new Date(s * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const songs = (n) => plural(n, "song");
  const can = () => document.body.classList.contains("is-owner") && !S.offline && !S.plexOff;
  // only a song of the Plex library: not a phone's or PC's own, a book, nor one only on a service
  const key = (t) => (t && !t.extOnly && !isLocal(t) && !isBook(t) && !isTidal(t) && /^\d{1,15}$/.test(String(t.ratingKey ?? "")) ? String(t.ratingKey) : null);
  const named = (list, n = 6) => list.slice(0, n).map((x) => `“${esc(x)}”`).join(", ") + (list.length > n ? ` and ${list.length - n} more` : "");

  // ---- what the question says
  function askHtml(d, swap = true, album = null) {
    const ok = d.songs.filter((s) => !s.error), bad = d.songs.filter((s) => s.error), one = ok.length === 1;
    const copies = ok.filter((s) => s.copy);
    const line = (s) => `<li><b>${esc(s.title)}</b> <span class="muted">${esc(s.artist)}${s.album ? ` · ${esc(s.album)}` : ""}</span>` +
      (s.files.length > 1 ? ` <span class="muted small">(${s.files.length} files)</span>` : "") + `</li>`;
    const it = one ? "it" : "them", they = one ? "It comes" : "They come";
    const svc = [...new Set(d.synced.map((x) => `“${esc(x.name)}” on ${esc(x.service)}`))];
    // (with a copy taking every one's place, nothing comes off the owner's: those lines go while that's ticked)
    const off = ok.length && copies.length === ok.length ? ' class="del-off"' : "";
    return `<div class="del-page">` +
      (album ? `<p>The album <b>${esc(album.title)}</b> by ${esc(album.artist)}${ok.length ? `, ${bad.length ? `${ok.length} of its ${d.songs.length} songs` : one ? "its one song" : `all ${ok.length} songs`}. Covers and other files in its folder stay there` : ""}.</p>` : "") +
      (ok.length ? `<ul class="del-list">${ok.map(line).join("")}</ul>
        <p>${plural(d.files, "file")}, ${size(d.size)}. ${one ? "It goes" : "They go"} to StormAmp's trash${d.keep ? ` for ${d.keep} days, then ${one ? "its file is" : "the files are"} removed for good` : " until you empty it"}.
          Until then, <b>Put Back</b> is in Settings › StormAmp › Deleted Songs.</p>` +
        (d.playlists.length ? `<p${off}>${they} out of ${d.playlists.length === 1 ? "this playlist" : `${d.playlists.length} of your playlists`}: ${named(d.playlists.map((p) => p.title))}.</p>`
          : `<p class="muted">${one ? "It isn't" : "None are"} in any of your playlists.</p>`) +
        (d.others.playlists ? `<p>${d.others.people === 1 ? "Someone else has" : `${d.others.people} other people have`} ${one ? "it" : "some of them"} in ${plural(d.others.playlists, "playlist")}: Plex takes ${it} out of ${d.others.playlists === 1 ? "that" : "those"} too.</p>` : "") +
        (svc.length ? `<p${off}>At their next sync, ${one ? "it also comes" : "they also come"} off your synced playlists: ${svc.slice(0, 6).join(", ")}${svc.length > 6 ? ` and ${svc.length - 6} more` : ""}. Once that's happened, Put Back can't always put ${it} back there.</p>` : "") +
        (copies.length ? `<label class="del-swap"><input type="checkbox" id="delSwap"${swap ? " checked" : ""}><span>${one
          ? `Another copy stays in your library (${[copies[0].copy.album && `“${esc(copies[0].copy.album)}”`, esc(copies[0].copy.format)].filter(Boolean).join(", ")}). Put it in this one's place in my playlists`
          : `${copies.length} of them ${copies.length === 1 ? "has" : "have"} another copy staying in your library. Put ${copies.length === 1 ? "that in its place" : "those in their places"} in my playlists`}, so nothing comes off there.</span></label>` : "") +
        `<p class="muted small">StormAmp won't download ${it} again by itself. Copies already downloaded to phones stay on them.</p>` : "") +
      (bad.length ? `<div class="del-bad"><p>${ok.length ? `${songs(bad.length)} can't be deleted, and ${bad.length === 1 ? "stays" : "stay"}:` : "Nothing can be deleted:"}</p>
        <ul class="del-list">${bad.map((s) => `<li><b>${esc(s.title || "A song")}</b> <span class="muted">${esc(s.error)}</span></li>`).join("")}</ul></div>` : "") + `</div>`;
  }

  // an album: every song of it in the library now (read afresh, not from the page's copy)
  async function askAlbum(k) {
    if (!can()) return toast("Only the server's owner can delete songs, while connected", 5000);
    let d;
    try { d = await api(`/api/browse/album/${k}`); } catch (e) { return toast("Nothing was deleted: " + e.message, 8000); }
    return ask(d.tracks, { title: d.album.title, artist: d.album.artist });
  }

  async function ask(ts, album = null) {
    if (!can()) return toast("Only the server's owner can delete songs, while connected", 5000);
    const ids = [...new Set(ts.map(key).filter(Boolean))];
    if (!ids.length) return toast("None of these are in your Plex library");
    toast("Looking at what would go…", 60000);
    let d;
    try { d = await api("/api/library/delete/look", { ids }); } catch (e) { return toast("Nothing was deleted: " + e.message, 8000); }
    toastHide();
    let swap = null;
    const asked = dialog(d.count ? `Delete ${album && d.count === d.songs.length ? "This Album" : d.count === 1 ? "This Song" : songs(d.count).replace("song", "Song")} From the Library?` : "Can't Delete", askHtml(d, true, album), {
      ok: d.count ? `Delete ${songs(d.count).replace("song", "Song")}` : "", cancel: d.count ? "Cancel" : "Close",
      onOpen: (b) => {
        $("#dlgOk").classList.replace("primary", "danger");       // (red: it's the one that deletes)
        const s = b.querySelector("#delSwap"), show = () => b.querySelectorAll(".del-off").forEach((p) => { p.hidden = !!s?.checked; });
        if (s) { s.onchange = show; show(); }
      } });
    $("#dlgCancel").focus();                                      // (Enter by itself deletes nothing)
    const body = await asked;
    $("#dlgOk").classList.replace("danger", "primary");
    if (!body || !d.count) return;
    swap = !!body.querySelector("#delSwap")?.checked;
    const before = S.status?.loadedAt, turn = ++asks;
    toast("Deleting…", 60000);
    let j;
    try { j = await api("/api/library/delete", { ids, sig: d.sig, swap }); } catch (e) { return toast(e.message, 9000); }
    if (window.MSel?.on) MSel.stop();
    const id = j.id;
    const what = (l) => (l.length === 1 ? `“${l[0].title}”` : album && l.length === d.songs.length ? `the album “${album.title}”` : songs(l.length));
    let lost = 0, off = false;
    while (j?.state === "running") {
      // the files have gone: so are the songs from the page, while the playlists and Plex are seen to (most of a minute, at times)
      if (j.moved && !off) { off = true; takeOff(new Set(j.deleted.map((x) => x.rk))); refresh(before, false); }
      // (one asked for after this says how it's going instead; and one just finished is left up to be read)
      if (turn === asks && Date.now() > saidTill) toast(j.moved ? `Deleted ${what(j.deleted)}. ${j.step}…` : `${j.step}…${j.total > 1 && j.step.startsWith("Moving") ? ` ${j.done} of ${j.total}` : ""}`, 60000);
      await wait(off ? 900 : 400);
      try { const v = await api("/api/library/deleted"); j = (v.jobs || []).find((x) => x.id === id) || (v.job?.id === id ? v.job : null); lost = 0; }
      catch (e) { if (++lost > 20) return toast("Can't reach StormAmp to see how the delete went. Look in Settings › Deleted Songs.", 12000); }
    }
    if (!j) return toast("StormAmp restarted during the delete. Look in Settings › Deleted Songs for what went.", 12000);
    const gone = j.deleted || [], bad = j.failed || [], notes = j.notes || [];
    takeOff(new Set(gone.map((x) => x.rk)));
    if (turn !== asks) saidTill = Date.now() + 4000;
    const said = (gone.length ? `Deleted ${gone.length === 1 ? `“${gone[0].title}”` : album && !bad.length ? `the album “${album.title}” (${songs(gone.length)})` : songs(gone.length)}.` : "Nothing was deleted.") +
      (bad.length ? ` Couldn't delete ${bad.length === 1 ? `“${bad[0].title}”` : songs(bad.length)}: ${bad[0].error}.` : "") +
      (j.error ? ` It stopped part way: ${j.error}.` : "") + (notes.length ? ` ${notes.join(". ")}.` : "");
    toast(said, bad.length || notes.length || j.error ? 15000 : 10000, gone.length ? ["Undo", () => putBack(gone.map((x) => x.id))] : undefined);
    refresh(before);
  }
  let asks = 0, saidTill = 0;

  // off everything on screen, at once: the queue, the playlist open, and the library's rows
  function takeOff(rks) {
    if (!rks.size) return;
    drop(rks);
    if (S.pv?.kind === "playlist" && S.pv.tracks?.some((t) => rks.has(String(t.ratingKey)))) {
      S.pv.tracks = S.pv.tracks.filter((t) => !rks.has(String(t.ratingKey)));
      if (!$("#viewPlaylist").hidden) renderPv();
    }
    for (const el of document.querySelectorAll("#brBody [data-more], #brBody [data-play]"))
      if (rks.has(el.dataset.more || el.dataset.play)) el.closest("li")?.remove();
  }

  // off this device's queue: the songs still to come (the one playing is left to finish or skip)
  function drop(rks) {
    const q = S.pl?.queue;
    if (!Array.isArray(q) || !rks.size) return;
    let n = 0;
    for (let k = q.length - 1; k > S.pl.i; k--) {
      if (!rks.has(String(q[k]?.ratingKey))) continue;
      const [t] = q.splice(k, 1);
      shiftMarks(k, -1);
      if (S.pl.orig) S.pl.orig = S.pl.orig.filter((o) => o !== t);
      n++;
    }
    if (n) queueChanged();
  }

  // the page as it is now: the playlist open, the list's counts, and the library once the server has it without them
  // (lists false: the playlists aren't done yet, and would bring the songs back)
  async function refresh(before, lists = true) {
    if (lists && S.pv?.kind === "playlist" && S.pv.pid) pvReload().catch(() => {});
    if (lists) loadPlaylists().catch(() => {});
    for (let i = 0; i < 20; i++) {
      await wait(1000);
      try { const s = await api("/api/status"); if (!s.loading && s.loadedAt !== before) break; } catch { return; }
    }
    S.br.cache.clear();
    statusSoon(0);
    if (!S.br.stack?.length) return;
    // (an album or artist with nothing left has no page any more: back to the one before it)
    let moved = false;
    while (S.br.stack.length > 1) {
      const cur = S.br.stack[S.br.stack.length - 1];
      if (cur.view !== "album" && cur.view !== "artist") break;
      try { await api(`/api/browse/${cur.view}/${cur.key}`); break; }
      catch (e) { if (e.status !== 404 || S.br.stack[S.br.stack.length - 1] !== cur) break; }
      S.br.stack.pop(); moved = true;
    }
    if (!$("#tabBrowse")?.hidden) renderBrowse(moved ? undefined : $("#brBody")?.scrollTop);
  }

  async function act(b) {
    const d = await api("/api/library/deleted", b), r = d.did || {};
    return { d, r };
  }
  async function putBack(ids) {
    const before = S.status?.loadedAt;
    toast("Putting back…", 60000);
    try {
      const { d, r } = await act({ action: "back", ids });
      toast((r.back ? `${songs(r.back)} put back. ${r.back === 1 ? "It's" : "They're"} in your playlists again once Plex has read ${r.back === 1 ? "it" : "them"}, in a minute or so.` : "Nothing was put back.") +
        (r.failed?.length ? ` Couldn't for “${r.failed[0].title}”${r.failed.length > 1 ? ` and ${r.failed.length - 1} more` : ""}: ${r.failed[0].error}.` : ""), r.failed?.length ? 15000 : 8000);
      if (r.back) refresh(before);
      return d;
    } catch (e) { toast("Couldn't put back: " + e.message, 9000); return null; }
  }

  // ---- Settings › StormAmp › Deleted Songs
  const OFF = { due: "comes off at its next sync", off: "taken off", absent: "wasn't on it", failed: "couldn't be taken off", left: "stays on it" };
  const tooOld = (d, days) => (days ? d.items.filter((x) => x.state === "trash" && x.at < Date.now() / 1000 - days * 86400) : []);
  // songs deleted together from one album: one row, to put back or remove as one (the songs inside it)
  const groupKey = (x) => `${x.go || x.id}|${x.album}`;
  const inGroup = (d, g) => d.items.filter((x) => x.state === "trash" && x.go && groupKey(x) === g);
  function pageHtml(d, sure) {
    const bin = d.items.filter((x) => x.state === "trash"), ret = d.items.filter((x) => x.state === "returning" || x.state === "back"), gone = d.items.filter((x) => x.state === "gone");
    const row = (x) => `<li class="del-row" data-id="${x.id}"><div class="del-main"><b>${esc(x.title)}</b> <span class="muted">${esc(x.artist)}${x.album ? ` · ${esc(x.album)}` : ""}</span>
      <div class="muted small">Deleted ${day(x.at)}${x.until ? ` · removed for good ${day(x.until)}` : ""} · ${size(x.size)}${x.playlists.length ? ` · was in ${named(x.playlists, 3)}` : ""}</div>
      ${x.off.map((o) => `<div class="muted small">${esc(o.service)} “${esc(o.name)}”: ${OFF[o.state] || ""}${o.why ? ` (${esc(o.why)})` : ""}</div>`).join("")}
      ${x.error ? `<div class="small bad">${esc(x.error)}</div>` : ""}${x.note ? `<div class="small warn">${esc(x.note)}</div>` : ""}</div>`;
    const keep = d.choices.map((n) => `<option value="${n}"${n === d.keep ? " selected" : ""}>${n ? `${n} Days` : "Until I Empty It"}</option>`).join("");
    return `<p class="small muted">Songs you deleted from the library. Their files are in a hidden folder (.stormamp-deleted) in your music folder, so they still take up space until they're removed for good.</p>
      <label class="del-keep">Keep deleted songs for <select id="delKeep">${keep}</select></label>` +
      (ret.length ? `<h4>Put Back</h4><ul class="del-list">${ret.map((x) => row(x) + `<span class="muted small">${x.state === "back" ? "Back" : "Waiting for Plex…"}</span></li>`).join("")}</ul>` : "") +
      (bin.length ? `<h4>In the Trash <span class="muted small">${songs(bin.length)}, ${size(d.size)}</span></h4>
        ${sure ? `<div class="del-sure"><span>${sure.startsWith("keep:") ? `Keep them for ${sure.slice(5)} days? ${songs(tooOld(d, +sure.slice(5)).length)} deleted longer ago than that would be removed` : `Remove ${sure === "all" ? `all ${songs(bin.length)}` : sure.includes("|") ? `the ${songs(inGroup(d, sure).length)} from “${esc(inGroup(d, sure)[0]?.album || "")}”` : `“${esc(bin.find((x) => x.id === sure)?.title || "")}”`}`} for good${sure.startsWith("keep:") ? "." : "?"} This can't be undone.</span>
          <button type="button" class="danger" data-del-yes>Delete Now</button> <button type="button" class="ghost" data-del-no>Keep</button></div>`
        : `<div class="del-all"><button type="button" data-del-back="all">Put All Back</button> <button type="button" class="danger-ghost" data-del-now="all">Delete All Now…</button></div>`}
        <ul class="del-list">${bin.map((x) => {
          const btns = (v) => `<div class="del-btns"><button type="button" data-del-back="${esc(v)}">Put Back</button>
            <button type="button" class="danger-ghost" data-del-now="${esc(v)}">Delete Now…</button></div>`;
          const g = x.go && x.album ? inGroup(d, groupKey(x)) : [x];
          if (g.length < 2) return row(x) + btns(x.id) + `</li>`;
          if (g[0] !== x) return "";                       // (in its album's row)
          const by = [...new Set(g.map((y) => y.artist))];
          return `<li class="del-row del-album"><div class="del-main"><b>${esc(x.album)}</b> <span class="muted">${by.length === 1 ? esc(by[0]) : "Various artists"} · ${songs(g.length)}</span>
            <div class="muted small">Deleted ${day(x.at)}${x.until ? ` · removed for good ${day(x.until)}` : ""} · ${size(g.reduce((n, y) => n + y.size, 0))}</div></div>${btns(groupKey(x))}
            <details data-g="${esc(groupKey(x))}"><summary>Songs</summary><ul class="del-list">${g.map((y) => row(y) + btns(y.id) + `</li>`).join("")}</ul></details></li>`;
        }).join("")}</ul>` : `<p class="muted">Nothing in the trash.</p>`) +
      (gone.length ? `<details><summary>Removed For Good, Not Downloaded Again (${gone.length})</summary>
        <ul class="del-list">${gone.slice(0, 300).map((x) => `<li class="del-row" data-id="${x.id}"><div class="del-main"><b>${esc(x.title)}</b> <span class="muted">${esc(x.artist)}</span></div>
          <button type="button" data-del-allow="${x.id}" title="Find Missing Songs may download it again">Allow Downloads</button></li>`).join("")}</ul></details>` : "");
  }
  async function page() {
    let d, sure = null, timer = 0;
    try { d = await api("/api/library/deleted"); } catch (e) { return toast(e.message, 8000); }
    await dialog("Deleted Songs", `${d.items.length > 20 ? `<input type="search" id="delFind" class="del-find" placeholder="Artist, title or album" autocomplete="off" spellcheck="false">` : ""}
      <div class="del-page" id="delPage">${pageHtml(d)}</div>`, { ok: "", cancel: "Close", onOpen: (b) => {
      const el = b.querySelector("#delPage");
      const draw = () => {
        const at = b.scrollTop, open = new Set([...el.querySelectorAll("details[data-g][open]")].map((x) => x.dataset.g));
        el.innerHTML = pageHtml(d, sure);
        for (const x of el.querySelectorAll("details[data-g]")) x.open = open.has(x.dataset.g);
        find(); b.scrollTop = at; };
      const box = b.querySelector("#delFind");
      const find = () => {
        const m = box && TF.matcher(box.value.trim());       // (the Library search's spelling rules: textfold.js)
        for (const li of el.querySelectorAll("li[data-id]")) { const x = d.items.find((y) => y.id === li.dataset.id); li.hidden = !!(m && x && !m(x.artist, x.title, x.album)); }
        for (const li of el.querySelectorAll("li.del-album")) { li.hidden = !!m && ![...li.querySelectorAll("li[data-id]")].some((x) => !x.hidden); if (m && !li.hidden) li.querySelector("details").open = true; }
      };
      if (box) box.oninput = find;
      const ids = (v) => (v === "all" ? d.items.filter((x) => x.state === "trash").map((x) => x.id) : v.includes("|") ? inGroup(d, v).map((x) => x.id) : [v]);
      const run = async (body) => { try { d = (await act(body)).d; } catch (e) { toast(e.message, 9000); } sure = null; draw(); };
      // (put back ones finish by themselves: looked at again while any are waiting)
      timer = setInterval(async () => {
        if (!el.isConnected) return clearInterval(timer);
        if (sure || !d.items.some((x) => x.state === "returning")) return;
        try { d = await api("/api/library/deleted"); draw(); } catch { /* (next time) */ }
      }, 5000);
      el.onchange = (ev) => { if (ev.target.id !== "delKeep") return;
        const days = +ev.target.value;
        if (tooOld(d, days).length) { sure = `keep:${days}`; return draw(); }     // (some would go straight away: asked first)
        run({ action: "keep", days });
      };
      el.onclick = async (ev) => {
        const t = ev.target.closest("button"); if (!t) return;
        if (t.dataset.delNow) { sure = t.dataset.delNow; draw(); el.querySelector("[data-del-no]")?.focus(); el.querySelector(".del-sure")?.scrollIntoView({ block: "nearest" }); return; }
        if (t.hasAttribute("data-del-no")) { sure = null; return draw(); }
        el.querySelectorAll("button").forEach((x) => { x.disabled = true; });
        if (t.hasAttribute("data-del-yes") && sure.startsWith("keep:")) return run({ action: "keep", days: +sure.slice(5) });
        if (t.hasAttribute("data-del-yes")) return run({ action: "purge", ids: ids(sure) });
        if (t.dataset.delBack) { d = (await putBack(ids(t.dataset.delBack))) || d; return draw(); }
        if (t.dataset.delAllow) return run({ action: "allow", ids: [t.dataset.delAllow] });
        draw();
      };
    } });
    clearInterval(timer);
  }

  window.LibDel = {
    can, key, ask, askAlbum, page,
    albumItem: (k) => can() && /^\d{1,15}$/.test(String(k ?? "")) && ["Delete Album From Library…", () => askAlbum(k)],
    albumButton: () => (can() ? `<button class="link-btn" data-delalbum title="Delete all of this album's songs from the library (asked first; they can be put back)">Delete Album…</button>` : ""),
    menuItem: (t) => can() && key(t) && ["Delete From Library…", () => ask([t])],
    _t: { askHtml, pageHtml, drop },        // (tests: tests/check_deleted_page.py)
  };
})();
