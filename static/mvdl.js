"use strict";
// Music videos from Tidal (the owner, with Tidarr connected): an artist's page and a song's
// ⋮ menu find Tidal's videos of them to download with Tidarr. Tidarr can only save into the
// music folder, so the server (mvmove.py) moves each to Plex's music videos folder when it
// arrives (an .mp4, "Artist - Title"), and Plex adds it to the artist. Settings › Tidarr ›
// Music videos shows how that's going, and finds the videos already in the music folder
// (the ones that came with albums) to move.
const MVDL = (() => {
  const on = () => !!S.can?.tidalDownload && !S.offline;   // (the owner, or those allowed: Settings › People)
  const marks = (v) => [
    v.song ? `<span class="mvd-tag good">your song</span>` : "",
    v.have ? `<span class="mvd-tag">you have it</span>` : v.haveOther ? `<span class="mvd-tag" title="You have a video of this song: another version (live, say)">you have another version</span>` : "",
    v.coming && !S.tdr[v.id] ? `<span class="mvd-tag s-processing">on its way</span>` : "",
    // (one that's finished and isn't expected any more has been moved: Plex is adding it)
    S.tdr[v.id] && !v.have ? `<span class="tdr-st s-${esc(S.tdr[v.id])}">${esc(S.tdr[v.id] === "finished" && !v.coming ? "moved: Plex is adding it"
      : S.tdr[v.id] === "finished" ? "downloaded: moving it…" : TDR_TEXT[S.tdr[v.id]] || S.tdr[v.id])}</span>` : "",
  ].join(" ");
  const row = (v, i, ticked) => `<label class="mvd-row">
      <input type="checkbox" data-i="${i}" ${ticked ? "checked" : ""} ${v.coming ? "disabled" : ""}>
      <span class="mvd-pic">${v.image ? `<img loading="lazy" alt="" src="${extImg("tidal", v.image)}">` : ""}</span>
      <span class="mvd-main"><span class="mvd-t">${esc(v.title)}${v.explicit ? ` <span class="mvd-e" title="Explicit">E</span>` : ""}</span>
        <span class="muted small">${[fmtDur(v.duration), v.year, v.album].filter(Boolean).map(esc).join(" · ")}</span>
        <span>${marks(v)}</span></span>
      <a class="find-link" href="https://listen.tidal.com/video/${encodeURIComponent(v.id)}" target="_blank" rel="noopener" title="Watch it on Tidal">▶ Tidal</a>
    </label>`;

  // the list to tick, and download the ticked ones; `artist`: the library's name for them
  async function choose(title, intro, vids, artist, tick, place) {
    try { Object.assign(S.tdr, Object.fromEntries(Object.entries(await api("/api/tidarr/states", { ids: vids.map((v) => v.id) })).filter(([, s]) => s))); } catch {}
    const body = await dialog(title, `<div class="td-page mvd-page">
      <p class="small">${intro}</p>
      ${vids.length ? `<div class="mvd-list">${vids.map((v, i) => row(v, i, tick(v))).join("")}</div>
      <p class="muted small">Tidarr saves them in your music folder; StormAmp then puts each ${mvGoesTo(place)} (as an .mp4, with an .nfo) and Plex adds it to ${esc(artist)}. That takes a few minutes after Tidarr's done.</p>` : ""}
      </div>`, { ok: vids.length ? "Download" : "", cancel: vids.length ? "Cancel" : "Close" });
    if (!body) return;
    const picked = [...body.querySelectorAll(".mvd-list input:checked")].map((b) => vids[+b.dataset.i]);
    if (!picked.length) return toast("Nothing ticked");
    tdrDownload(picked.map((v) => ({ kind: "video", id: v.id, title: v.title, artist, album: v.album || null, year: v.year || null })),
      picked.length === 1 ? `“${picked[0].title}”` : plural(picked.length, "video"), () => {});
  }

  async function forArtist(key, name) {
    toast(`Looking on Tidal for ${name}'s videos…`);
    let d;
    try { d = await api(`/api/tidarr/videos/artist/${key}`); } catch (e) { return toast(e.message, 8000); }
    const n = d.videos.length, want = d.videos.filter((v) => v.song && !v.have && !v.haveOther && !v.coming).length;
    choose(`Music videos of ${d.artist.library}`, !n ? `Tidal has no videos of ${esc(d.artist.name)}.` :
      `Tidal has ${plural(n, "video")} of ${esc(d.artist.name)}. Ticked: ${want ? `${want === 1 ? "the one" : `the ${want}`} of songs in your library you haven't a video of` : "none (you have the videos of all the songs in your library)"}.`,
      d.videos, d.artist.library, (v) => v.song && !v.have && !v.haveOther && !v.coming, d.mvPlace);   // (another version of one: not ticked)
  }

  async function forTrack(t) {
    toast(`Looking on Tidal for “${t.title}”…`);
    let d;
    try { d = await api(`/api/tidarr/videos/track/${t.ratingKey}`); } catch (e) { return toast(e.message, 8000); }
    const n = d.videos.length;
    choose(`Music video of “${d.track.title}”`, !n ? `Tidal has no video of “${esc(d.track.title)}” by ${esc(d.track.artist)}.` :
      `Tidal has ${n === 1 ? "a video" : plural(n, "video")} of “${esc(d.track.title)}” by ${esc(d.track.artist)}${d.have ? ` (you have ${d.have === 1 ? "one" : d.have} already)` : ""}.`,
      d.videos, d.track.artist, (v) => n === 1 && !v.have && !v.coming, d.mvPlace);
  }

  // ⋮ menus: a library song's
  // (with YouTube Music's too, one item for both: ytvideo.js, 16 Dec 2026)
  const menuItem = (t) => on() && !(typeof YTV !== "undefined" && YTV.both()) && !isTidal(t) && !isBook(t) && t.ratingKey && !String(t.ratingKey).startsWith("abs-")
    && ["Find music video on Tidal…", () => forTrack(t)];

  // ---- Settings › Tidarr › Music videos
  let pollTimer = null;
  const sizeText = (b) => b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`;
  function foundList(st, el) {
    const sc = st.scan;
    if (sc.running) return `<p class="muted small">Looking through the music folder… (a minute or two)</p>`;
    if (sc.error) return `<p class="notice bad">${sayHtml(sc.error)}</p>`;
    if (!sc.found) return "";
    if (!sc.found.length) return `<p class="small">No videos in the music folder.</p>`;
    return `<p class="small">${plural(sc.found.length, "video")} in the music folder. Ticked ones move when you press Move (ones the artist has a video of already aren't ticked):</p>
      <div class="mvd-list">${sc.found.map((x, i) => `<label class="mvd-row">
        <input type="checkbox" data-p="${i}" ${x.have ? "" : "checked"}>
        <span class="mvd-main"><span class="mvd-t">${esc(x.artist)} – ${esc(x.title)}</span>
          <span class="muted small">${[x.album, sizeText(x.size)].filter(Boolean).map(esc).join(" · ")}</span>
          ${x.have ? `<span class="muted small">Has one already: ${esc(x.have)}</span>` : ""}
          ${x.failed ? `<span class="notice bad small">${esc(x.failed)}</span>` : ""}</span></label>`).join("")}</div>`;
  }
  function statusHtml(st) {
    return [
      st.problem ? `<p class="notice bad">${sayHtml(st.problem)}</p>` : "",
      !st.ffmpeg ? `<p class="notice bad">ffmpeg isn't installed on this PC: Tidal's videos (.ts) can't be made .mp4 to move. Install it (winget install Gyan.FFmpeg) and restart StormAmp.</p>` : "",
      st.busy ? `<p class="small">Moving ${esc(st.busy)}…</p>` : "",
      st.expected ? `<p class="small">${plural(st.expected, "video")} on the way: each moves once Tidarr has it in the music folder.</p>` : "",
      st.failed ? `<p class="small">${plural(st.failed, "video")} couldn't be moved (see the list below).</p>` : "",
      st.moved.length ? `<h3>Moved lately</h3><ul class="mvd-moved small">${st.moved.slice(0, 8).map((m) =>
        `<li>${esc(m.artist)} – ${esc(m.title)} <span class="muted">${esc(new Date(m.at * 1000).toLocaleString())}</span></li>`).join("")}</ul>` : "",
    ].join("");
  }
  // the music videos folder's .nfo files (title, artist, album, year: as most there have):
  // the missing ones written, from the library's song each video is of
  async function nfoSection(el) {
    let d;
    try { d = await api("/api/tidarr/videos/nfo"); } catch (e) { el.innerHTML = `<p class="muted small">${esc(e.message)}</p>`; return; }
    d.wanted.forEach((x, i) => { x.i = i; });
    const missing = d.wanted.filter((x) => !x.redo).length, redo = d.wanted.length - missing;
    if (!d.wanted.length) { el.innerHTML = `<p class="muted small">Every music video has its .nfo file.</p>`; return; }
    el.innerHTML = `<h3>.nfo files</h3><p class="small">${missing ? `${plural(missing, "music video")} ${missing === 1 ? "has" : "have"} no .nfo file` : ""}${missing && redo ? ", and " : ""}${redo ? `${plural(redo, ".nfo file")} StormAmp wrote ${redo === 1 ? "has" : "have"} no album` : ""}.
      Each gets its title and artist, and the album and year of your library's song it's of (its first release).</p>
      <p><button type="button" class="ghost" id="mvdNfoGo">Write ${d.wanted.length === 1 ? "It" : `Them (${d.wanted.length})`}</button></p>
      ${nfoList(d.wanted.filter((x) => !x.redo), "No .nfo File")}${nfoList(d.wanted.filter((x) => x.redo), "An .nfo With No Album")}`;
    const write = async (btn, paths) => {
      btn.disabled = true;
      try {
        const r = await api("/api/tidarr/videos/nfo", paths ? { paths } : {});
        const plain = r.written.filter((x) => !x.album).length;
        toast(`Wrote ${plural(r.written.length, ".nfo file")}${plain ? ` (${plain} without an album: no song of theirs in your library by that title)` : ""}${r.failed.length ? `; ${r.failed.length} couldn't be written: ${r.failed[0].error}` : ""}`, 8000);
      } catch (e) { toast(e.message, 8000); }
      nfoSection(el);
    };
    el.querySelector("#mvdNfoGo").onclick = (ev) => write(ev.currentTarget, null);
    el.querySelectorAll(".mvd-nfo-one").forEach((b) => { b.onclick = () => write(b, [d.wanted[+b.dataset.i].path]); });
  }
  // the videos themselves, one list per kind (its row's Write does just that one): artist – title, and the file
  function nfoList(rows, head) {
    if (!rows.length) return "";
    return `<details class="mvd-nfo"${rows.length <= 12 ? " open" : ""}><summary class="small">${esc(head)} (${rows.length})</summary>
      <ul class="mvd-nfo-list small">${rows.map((x) => `<li><span class="mvd-main"><span class="mvd-t">${esc(x.artist)} – ${esc(x.title)}</span>
        <span class="muted">${esc(String(x.path).split(/[\\/]/).pop())}</span></span>
        <button type="button" class="ghost mvd-nfo-one" data-i="${x.i}">Write</button></li>`).join("")}</ul></details>`;
  }
  async function settings() {
    let st;
    try { st = await api("/api/tidarr/videos/status"); } catch (e) { return toast(e.message, 8000); }
    const draw = (b) => {
      b.querySelector("#mvdStatus").innerHTML = statusHtml(st);
      b.querySelector("#mvdFound").innerHTML = foundList(st);
      b.querySelector("#mvdScan").disabled = st.scan.running;
      $("#dlgOk").disabled = !st.scan.found?.length;
    };
    const poll = (b) => {
      clearTimeout(pollTimer);
      pollTimer = setTimeout(async () => {
        if (!$("#dlg").open || !b.isConnected) return;
        try { st = await api("/api/tidarr/videos/status"); } catch { return; }
        draw(b);
        if (st.scan.running || st.busy || st.expected) poll(b);
      }, 2000);
    };
    const body = await dialog("Music videos from Tidal", `<div class="td-page mvd-page">
      <p class="small">Music videos you download from Tidal (an artist's page, or a song's ⋮ menu: <i>Find music video on Tidal…</i>) land in your music folder, as Tidarr can only save there. StormAmp puts each ${mvGoesTo(st.mvPlace)} as it arrives: made an .mp4 (the same picture and sound), checked, then the original deleted; Plex then adds it to the artist. Videos that come with albums move too, unless the artist has that song's video already.</p>
      <div id="mvdStatus"></div>
      <div id="mvdNfo"></div>
      <p><button type="button" id="mvdScan" class="ghost">Look Through the Music Folder for Videos</button></p>
      <div id="mvdFound"></div></div>`, {
      ok: "Move Ticked", cancel: "Close",
      onOpen: (b) => {
        draw(b);
        nfoSection(b.querySelector("#mvdNfo"));
        if (st.busy || st.expected || st.scan.running) poll(b);
        b.querySelector("#mvdScan").onclick = async () => {
          try { st = await api("/api/tidarr/videos/scan", {}); } catch (e) { return toast(e.message, 8000); }
          draw(b); poll(b);
        };
      },
    });
    clearTimeout(pollTimer);
    $("#dlgOk").disabled = false;
    if (!body) return;
    const paths = [...body.querySelectorAll("#mvdFound input:checked")].map((b) => st.scan.found[+b.dataset.p].path);
    if (!paths.length) return toast("Nothing ticked");
    try {
      await api("/api/tidarr/videos/move", { paths });
      toast(`Moving ${plural(paths.length, "video")} (each is checked as it goes): Services › Tidarr › Music Videos shows how it's going`, 8000);
    } catch (e) { toast(e.message, 8000); }
  }

  return { on, forArtist, forTrack, menuItem, settings };
})();
