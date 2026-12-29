"use strict";
// Music videos from YouTube Music, downloaded with yt-dlp (16 Dec 2026: app.py /api/ytdl/videos, ytvideo.py) into
// where Tidal's are filed (Settings › Folders › Music Videos: Plex's music videos folder or alongside the music), then
// Plex adds them to the artist. One from the search's Videos (ytmfind.js) or a song's ⋮ menu; all of an artist's at
// once from their page (Download All Videos): a list to look over first, with a count, ticking what you haven't got.
// Who may: as YouTube Music's song downloads (Settings › People: ytm.download, which needs ytm.search).
const YTV = (() => {
  const on = () => !!S.can?.ytmDownload && !!S.can?.ytmSearch && !S.offline;
  const ST = { queued: "waiting to download", downloading: "downloading…", tagging: "filing it…",
    finished: "downloaded: Plex is adding it", failed: "download failed" };
  const isT = (v) => v.src === "tidal";
  const tdrSt = (v) => (isT(v) && typeof S.tdr === "object" ? S.tdr[v.id] : null);
  // live ones (the server's match key ends |1: ytvideo.match_key; else the title or album says so), which the list
  // can leave unticked (16 Dec 2026, the user's ask: "Untick Live Videos", kept on this device)
  const isLive = (v) => (v.k ? /\|1$/.test(v.k) : /\blive\b/i.test(`${v.title || ""} ${v.album || ""}`));
  const noLive = () => { try { return localStorage.getItem("ppe.ytvNoLive") === "1"; } catch { return false; } };
  const marks = (v) => [
    isLive(v) ? `<span class="mvd-tag">live</span>` : "",
    v.src ? `<span class="src-tag ${isT(v) ? "tidal" : "ytm"} in-row">${isT(v) ? "Tidal" : "YT Music"}</span>` : "",
    isT(v) && v.song ? `<span class="mvd-tag good">your song</span>` : "",
    isT(v) && v.haveOther && !v.have ? `<span class="mvd-tag" title="You have a video of this song: another version (live, say)">you have another version</span>` : "",
    isT(v) && v.coming && !tdrSt(v) ? `<span class="mvd-tag s-processing">on its way</span>` : "",
    tdrSt(v) && !v.have ? `<span class="tdr-st s-${esc(tdrSt(v))}">${esc(typeof TDR_TEXT !== "undefined" && TDR_TEXT[tdrSt(v)] || tdrSt(v))}</span>` : "",
    v.groupHad && !v.have ? `<span class="mvd-tag" title="You have this song's video from the other service">you have it (other copy)</span>` : "",
    v.official ? `<span class="mvd-tag good" title="YouTube Music lists it as the artist's official music video">official</span>` : "",
    v.have ? `<span class="mvd-tag">you have it</span>` : "",
    v.dupe && !v.have && !v.groupHad ? `<span class="mvd-tag" title="Another video of the same song is ticked instead">${v.otherSrc ? `also on ${esc(v.otherSrc)}` : "another copy"}</span>` : "",
    v.state && !(v.have && v.state === "finished") ? `<span class="tdr-st s-${v.state === "failed" ? "error" : v.state === "finished" ? "finished" : "processing"}">${esc(ST[v.state] || v.state)}</span>` : "",
  ].join(" ");
  const want = (v) => !v.have && !v.coming && !v.dupe && !v.groupHad && !(isT(v) && v.haveOther) && v.state !== "finished" && !tdrSt(v);
  const ticks = (v) => want(v) && !(noLive() && isLive(v));     // (as the list first ticks it)
  const row = (v, i) => `<label class="mvd-row">
      <input type="checkbox" data-i="${i}" ${ticks(v) ? "checked" : ""} ${v.coming || v.have ? "disabled" : ""}>
      <span class="mvd-pic">${v.image ? `<img loading="lazy" alt="" src="${extImg(isT(v) ? "tidal" : "ytm", v.image)}">` : ""}</span>
      <span class="mvd-main"><span class="mvd-t">${esc(v.clean || v.title)}</span>
        <span class="muted small">${[fmtDur(v.duration), isT(v) && v.year, isT(v) && v.album, v.clean && v.clean !== v.title ? v.title : ""].filter(Boolean).map(esc).join(" · ")}</span>
        <span>${marks(v)}</span></span>
      ${isT(v) ? `<a class="find-link" href="https://listen.tidal.com/video/${encodeURIComponent(v.id)}" target="_blank" rel="noopener" title="Watch it on Tidal">▶ Tidal</a>`
        : `<a class="find-link" href="https://music.youtube.com/watch?v=${encodeURIComponent(v.id)}" target="_blank" rel="noopener" title="Watch it on YouTube Music">▶ YT Music</a>`}
    </label>`;

  // the list, ticked: what's wanted; Download sends the ticked ones (batch: the Activity row they're counted under)
  async function choose(title, intro, d, batch, artist) {
    const vids = d.videos || [];
    const n = vids.length, had = vids.filter((v) => v.have).length;
    const count = (b) => {
      const k = b.querySelectorAll(".mvd-list input:checked").length;
      b.querySelector("[data-ytv-count]").textContent = `${k} of ${plural(n, "video")} ticked${had ? ` · you have ${had}` : ""}`;
      const ok = $("#dlgOk"); if (ok) { ok.disabled = !k; ok.textContent = k ? `Download ${k}` : "Download"; }
    };
    const body = await dialog(title, `<div class="td-page mvd-page ytv-page">
      ${d.problem ? `<p class="notice bad small">${sayHtml(d.problem)}</p>` : ""}
      <p class="small">${intro}</p>
      ${n ? `<p class="row small ytv-bar"><b data-ytv-count></b><span class="ytv-sp"></span>
          ${vids.some(isLive) ? `<label class="small" title="Leave live performances unticked (kept on this device)"><input type="checkbox" data-ytv-nolive ${noLive() ? "checked" : ""}> Untick Live Videos</label>` : ""}
          <button type="button" class="link-btn" data-ytv-all>Tick All</button> <button type="button" class="link-btn" data-ytv-none>Untick All</button></p>
        <div class="mvd-list">${vids.map(row).join("")}</div>
        <p class="muted small">${vids.some(isT) ? "Tidal's are downloaded with Tidarr and moved from your music folder; " : ""}${vids.some((v) => !isT(v)) ? "YouTube Music's are downloaded with yt-dlp, in the format chosen in Settings › YouTube Music Downloads; " : ""}each goes ${mvGoesTo(d.mvPlace)} with an .nfo, and Plex adds it to the artist. Ones you have (the same song and version) or that are already on their way are skipped. Activity shows how it's going.</p>` : ""}
      </div>`, { ok: n && !d.problem ? "Download" : "", cancel: n && !d.problem ? "Cancel" : "Close", onOpen: (b) => {
      if (!n) return;
      b.addEventListener("change", () => count(b));
      const nl = b.querySelector("[data-ytv-nolive]");
      if (nl) nl.onchange = () => {
        try { localStorage.setItem("ppe.ytvNoLive", nl.checked ? "1" : "0"); } catch {}
        // (ticked: every live one unticked; unticked again: the live ones that would be ticked anyway, ticked back)
        b.querySelectorAll(".mvd-list input[data-i]").forEach((x) => { const v = vids[+x.dataset.i]; if (isLive(v) && !x.disabled) x.checked = !nl.checked && want(v); });
        count(b);
      };
      b.querySelector("[data-ytv-all]").onclick = () => { b.querySelectorAll(".mvd-list input:not(:disabled)").forEach((x) => (x.checked = !(nl?.checked && isLive(vids[+x.dataset.i])))); count(b); };
      b.querySelector("[data-ytv-none]").onclick = () => { b.querySelectorAll(".mvd-list input").forEach((x) => (x.checked = false)); count(b); };
      count(b);
    } });
    const ok = $("#dlgOk"); if (ok) ok.disabled = false;
    if (!body) return;
    const picked = [...body.querySelectorAll(".mvd-list input:checked")].map((b) => vids[+b.dataset.i]);
    if (!picked.length) return toast("Nothing ticked");
    const name = (l) => (l.length === 1 ? `“${l[0].clean || l[0].title}”` : plural(l.length, "video"));
    const tid = picked.filter(isT), yt = picked.filter((v) => !isT(v));
    // (Tidal's through Tidarr, as mvdl.js sends them; YouTube Music's with yt-dlp)
    // (Tidal's first, waited for, so its message isn't lost under YouTube Music's: one message says both)
    if (tid.length) await tdrDownload(tid.map((v) => ({ kind: "video", id: v.id, title: v.title, artist: artist || v.filedAs || v.artist, album: v.album || null, year: v.year || null })),
      name(tid) + (yt.length ? " from Tidal" : ""), () => {});
    if (yt.length) download(yt, name(yt) + (tid.length ? " from YouTube Music" : ""), yt.length > 1 ? batch : null,
      false, tid.length ? ` ${name(tid)} from Tidal: asked of Tidarr.` : "");
  }

  async function download(vids, what, batch, again, also = "") {
    try {
      const r = await api("/api/ytdl/videos", { videos: vids, batch: batch || null, again: !!again });
      const skip = [r.have && `${r.have} you have`, r.already && `${r.already} already on the way`].filter(Boolean).join(", ");
      toast((r.queued ? `${what}: downloading ${r.queued === 1 && vids.length === 1 ? "it" : plural(r.queued, "video")} with yt-dlp${skip ? ` (skipped: ${skip})` : ""}. Activity shows how it's going.`
        : `${what}: nothing to download (${skip || "already done"})${also ? "." : ""}`) + also, 8000);
      window.dispatchEvent(new CustomEvent("ytv-states", { detail: r.states || {} }));
      return r;
    } catch (e) { toast(e.message, 8000); return null; }
  }

  const intro = (n, name, d) => !n ? `YouTube Music lists no music videos of ${esc(name)}.`
    : `YouTube Music lists ${plural(n, "music video")} of ${esc(name)}. Ticked: ${(() => { const k = d.videos.filter(ticks).length; return k ? (k === n ? "all of them" : `the ${k} you haven't got${noLive() && d.videos.some(isLive) ? ", not live" : ""}`) : "none (you have them all, or they're on their way)"; })()}.`;
  async function forArtistKey(key, name) {
    if (!on()) return;
    toast(`Looking on YouTube Music for ${name || "their"} videos…`, 30000);
    let d;
    try { d = await api(`/api/ytmfind/videos/artist/${encodeURIComponent(key)}`); } catch (e) { return toast(e.message, 8000); }
    $("#toast").hidden = true;
    const who = d.artist.library || d.artist.name || name;
    choose(`All Videos of ${who}`, intro(d.videos.length, d.artist.name || who, d), d, `All videos · ${who}`);
  }
  async function forName(name) {
    if (!on() || !name) return;
    toast(`Looking on YouTube Music for ${name}'s videos…`, 30000);
    let d;
    try { d = await api(`/api/ytmfind/videos/name?n=${encodeURIComponent(name)}`); } catch (e) { return toast(e.message, 8000); }
    $("#toast").hidden = true;
    const who = d.artist.library || d.artist.name || name;
    choose(`All Videos of ${who}`, intro(d.videos.length, d.artist.name || who, d), d, `All videos · ${who}`);
  }
  // a song's videos: a library song (by its ratingKey), or YouTube Music's (its artist and title)
  async function forSong(t) {
    if (!on()) return;
    toast(`Looking on YouTube Music for “${t.title}”…`, 30000);
    let d;
    try {
      d = t.ratingKey ? await api(`/api/ytmfind/videos/track/${encodeURIComponent(t.ratingKey)}`)
        : await api(`/api/ytmfind/videos/song?a=${encodeURIComponent((t.artists || [])[0] || t.artist || "")}&t=${encodeURIComponent(t.title)}`);
    } catch (e) { return toast(e.message, 8000); }
    $("#toast").hidden = true;
    const n = d.videos.length, tr = d.track;
    // (only the first is ticked: one video of a song is what's mostly wanted; the rest are other copies)
    d.videos.forEach((v, i) => { if (i) v.dupe = v.dupe || d.videos.slice(0, i).some((x) => !x.have); });
    choose(`Music Video of “${tr.title}”`, !n ? `YouTube Music has no video of “${esc(tr.title)}” by ${esc(tr.artist)}.`
      : `YouTube Music has ${n === 1 ? "a video" : plural(n, "video")} of “${esc(tr.title)}” by ${esc(tr.artist)}${d.videos.some((v) => v.have) ? " (you have it already)" : ""}.`, d, null);
  }
  // ---- Tidal's and YouTube Music's in one list (16 Dec 2026, the user's ask): an artist's, or a library song's. The
  // server marks each with the same key for the same song and version (ytvideo.match_key), so a song's videos from
  // both are together: one ticked (Tidal's first, then an official one), the rest marked as the other copy. With only
  // one of the two allowed here, it's that one's list.
  const tOn = () => typeof MVDL !== "undefined" && MVDL.on();
  const both = () => on() && tOn();
  function merge(tv, yv) {
    const groups = new Map();
    for (const v of [...tv.map((x) => ({ ...x, src: "tidal", clean: x.title })), ...yv.map((x) => ({ ...x, src: "ytm", dupe: false }))]) {
      const k = v.k || `${v.src}:${v.id}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(v);
    }
    const out = [];
    for (const g of groups.values()) {
      g.sort((a, b) => (isT(b) - isT(a)) || (!!b.official - !!a.official));
      const had = g.some((v) => v.have);
      const going = g.find((v) => v.coming || tdrSt(v) || v.state === "finished");
      let pick = null;
      for (const v of g) {
        if (had) { v.groupHad = !v.have; continue; }
        // (one of them already on its way: the others aren't ticked)
        if (going) { if (v !== going) { v.dupe = true; v.otherSrc = `${isT(going) ? "Tidal" : "YouTube Music"} (on its way)`; } continue; }
        if (!pick && !v.coming && !(isT(v) && v.haveOther) && !tdrSt(v) && v.state !== "finished") { pick = v; continue; }
        if (pick) { v.dupe = true; if (pick.src !== v.src) v.otherSrc = isT(pick) ? "Tidal" : "YouTube Music"; }
      }
      out.push(g);
    }
    out.sort((a, b) => (a.some((v) => v.have) - b.some((v) => v.have)) || (a[0].clean || a[0].title).localeCompare(b[0].clean || b[0].title));
    return out.flat();
  }
  async function asked(tUrl, yUrl) {
    const [t, y] = await Promise.allSettled([tUrl ? api(tUrl) : null, yUrl ? api(yUrl) : null]);
    const tv = t.value?.videos || [], yv = y.value?.videos || [];
    if (tv.length) {
      try { Object.assign(S.tdr, Object.fromEntries(Object.entries(await api("/api/tidarr/states", { ids: tv.map((v) => v.id) })).filter(([, x]) => x))); } catch {}
    }
    return { t: t.value, y: y.value, tv, yv, tErr: t.status === "rejected" ? t.reason?.message : null, yErr: y.status === "rejected" ? y.reason?.message : null };
  }
  const errs = (r) => [r.tErr && `Tidal: ${esc(r.tErr)}`, r.yErr && `YouTube Music: ${esc(r.yErr)}`, r.y?.problem && sayHtml(r.y.problem)].filter(Boolean);
  const tickedSay = (vids) => { const k = vids.filter(ticks).length; return k ? `Ticked: the ${k === 1 ? "one" : k} you haven't got${noLive() && vids.some(isLive) ? ", not live" : ""}${vids.some(isT) && vids.some((v) => !isT(v)) ? " (Tidal's copy where both have it)" : ""}.` : "Ticked: none (you have them all, or they're on their way)."; };
  async function forArtistAll(key, name) {
    if (!both()) return on() ? forArtistKey(key, name) : tOn() ? MVDL.forArtist(key, name) : null;
    toast(`Looking on Tidal and YouTube Music for ${name || "their"} videos…`, 30000);
    const r = await asked(`/api/tidarr/videos/artist/${encodeURIComponent(key)}`, `/api/ytmfind/videos/artist/${encodeURIComponent(key)}`);
    $("#toast").hidden = true;
    const vids = merge(r.tv, r.yv), who = r.t?.artist?.library || r.y?.artist?.library || name;
    const e = errs(r);
    choose(`All Videos of ${who}`, (vids.length ? `Tidal has ${plural(r.tv.length, "video")} of ${esc(who)}, YouTube Music ${r.yv.length}. ${tickedSay(vids)}` : `Neither Tidal nor YouTube Music has a video of ${esc(who)}.`)
      + (e.length ? `<br><span class="bad">${e.join("<br>")}</span>` : ""), { videos: vids }, `All videos · ${who}`, who);
  }
  // ---- Download All Videos on an artist's own Tidal or YouTube Music page (30 Dec 2026, the owner's ask). One the
  // library has: the very same list as their library page (forArtistAll, by the library's artist). One it hasn't:
  // Tidal's by their Tidal id (Tidal's page), and YouTube Music's by their page's id (YouTube Music's page) or else by
  // name (Tidal's page: as "All Videos of" does). Nothing is had of an artist the library hasn't got.
  const pageCan = (o) => (/^\d+$/.test(String(o.lib || "")) ? on() || tOn() : on() || (tOn() && !!o.tidal));
  const pageBtn = (o) => pageCan(o) ? `<button type="button" class="ghost small ytv-pagebtn" data-ytv-page data-name="${esc(o.name || "")}"` +
    ` data-lib="${esc(o.lib || "")}" data-lib-title="${esc(o.libTitle || "")}" data-tidal="${esc(o.tidal || "")}" data-ytm="${esc(o.ytm || "")}"` +
    ` title="Every music video ${o.tidal && tOn() && on() ? "Tidal and YouTube Music have" : o.tidal && tOn() && !on() ? "Tidal has" : "YouTube Music lists"} of theirs, into your music videos: you see the list first">Download All Videos…</button>` : "";
  async function forPage(o) {
    if (/^\d+$/.test(String(o.lib || ""))) return forArtistAll(o.lib, o.libTitle || o.name);
    const name = o.name || "";
    const tUrl = tOn() && /^\d+$/.test(String(o.tidal || "")) ? `/api/tidarr/videos/tidal/${encodeURIComponent(o.tidal)}` : null;
    const yUrl = !on() || !name ? null : o.ytm ? `/api/ytmfind/videos/channel/${encodeURIComponent(o.ytm)}?n=${encodeURIComponent(name)}`
      : `/api/ytmfind/videos/name?n=${encodeURIComponent(name)}`;
    if (!tUrl && !yUrl) return;
    const where = [tUrl && "Tidal", yUrl && "YouTube Music"].filter(Boolean);
    toast(`Looking on ${where.join(" and ")} for ${name || "their"} videos…`, 30000);
    const r = await asked(tUrl, yUrl);
    $("#toast").hidden = true;
    const vids = merge(r.tv, r.yv), e = errs(r);
    const counts = [tUrl && `Tidal ${r.tv.length}`, yUrl && `YouTube Music ${r.yv.length}`].filter(Boolean).join(", ");
    choose(`All Videos of ${name}`, (vids.length ? `${plural(vids.length, "video")} of ${esc(name)} (${counts}). ${tickedSay(vids)}`
      : `${where.length > 1 ? "Neither Tidal nor YouTube Music has" : `${where[0]} has no`} music video of ${esc(name)}.`)
      + (e.length ? `<br><span class="bad">${e.join("<br>")}</span>` : ""), { videos: vids, mvPlace: r.t?.mvPlace || r.y?.mvPlace }, `All videos · ${name}`, name);
  }
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest?.("[data-ytv-page]");
    if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const d = b.dataset;
    forPage({ name: d.name, lib: d.lib, libTitle: d.libTitle, tidal: d.tidal, ytm: d.ytm });
  }, true);         // (first: before the page's own handlers, which know nothing of it)

  async function forSongAll(t) {
    if (!both()) return on() ? forSong(t) : tOn() ? MVDL.forTrack(t) : null;
    toast(`Looking on Tidal and YouTube Music for “${t.title}”…`, 30000);
    const r = await asked(`/api/tidarr/videos/track/${encodeURIComponent(t.ratingKey)}`, `/api/ytmfind/videos/track/${encodeURIComponent(t.ratingKey)}`);
    $("#toast").hidden = true;
    const vids = merge(r.tv, r.yv), tr = r.t?.track || r.y?.track || t;
    const e = errs(r);
    choose(`Music Video of “${tr.title}”`, (vids.length ? `${plural(vids.length, "video")} of “${esc(tr.title)}” by ${esc(tr.artist || "")} (Tidal ${r.tv.length}, YouTube Music ${r.yv.length}). ${tickedSay(vids)}`
      : `Neither Tidal nor YouTube Music has a video of “${esc(tr.title)}”.`) + (e.length ? `<br><span class="bad">${e.join("<br>")}</span>` : ""), { videos: vids }, null, tr.artist);
  }

  // ⋮ menus: a library song's (not a Tidal one, an audiobook or a phone song). With Tidal's too, one item for both
  // (mvdl.js's own then stands aside: MVDL.menuItem checks YTV.both)
  const menuItem = (t) => on() && t && !isTidal(t) && !isBook(t) && /^\d+$/.test(String(t.ratingKey || "")) &&
    (both() ? ["Find Music Video…", () => forSongAll(t)] : ["Find Music Video on YouTube Music…", () => forSong(t)]);
  return { on, both, choose, download, forArtistKey, forArtistAll, forName, forSong, forSongAll, menuItem, merge, ST, pageBtn, forPage };
})();
