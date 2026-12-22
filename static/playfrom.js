"use strict";
// Play From… (2026-11-20): a song's ⋮ › Play From… lists the playlists it's in, and picking one opens
// that playlist and plays it from the song (its first place there), just as tapping the song on the
// playlist's page does: the songs after it follow in the playlist's order, or (Shuffle the Rest)
// shuffled, the song first. Which Plex playlists have it is what Add to Playlist's ticks already ask
// (/api/playlists/having, with listen: those shared only to listen to as well); the phone's own
// playlists (the Android app's, or the Windows app's "This PC" ones) are read on the device itself
// (local.js lmMineAll) and never sent to the server.
const PlayFrom = (() => {
  const plexSong = (t) => !!t && !t.local && !isTidal(t) && !isBook(t) && /^\d+$/.test(String(t.ratingKey ?? ""));
  // may this song's ⋮ offer it? A library song (online: Plex is asked), or any song when the device
  // has playlists of its own (a phone song can only be in those)
  const can = (t) => !!t && !isBook(t) && !isTidal(t) && ((plexSong(t) && !S.offline) || !!window.lmMineAll);

  // The playlists offered, from what the server and the device said: [{kind, id, name, n?}], the Plex
  // ones first (by name), then the device's. having: {pid: count}; titles: {pid: name}; phone: lmMineAll's.
  function offered(t, having, titles, phone) {
    const out = [];
    for (const [id, n] of Object.entries(having || {}))
      if (n > 0) out.push({ kind: "plex", id: String(id), name: titles?.[id] ?? plName(id) });
    out.sort((a, b) => a.name.localeCompare(b.name));
    const mine = [];
    for (const p of phone || []) {
      const at = phoneAt(p.items, t);
      if (at.i >= 0) mine.push({ kind: "phone", id: String(p.id), name: p.name, list: at.list, i: at.i });
    }
    mine.sort((a, b) => a.name.localeCompare(b.name));
    return out.concat(mine);
  }
  const plName = (id) => (S.playlists || []).find((p) => String(p.id) === String(id))?.title || "Playlist";
  // a phone playlist's songs as its page plays them (those that can be played), and where this song
  // first is among them (-1: not there)
  function phoneAt(items, t) {
    const list = (items || []).filter((x) => x.track).map((x) => x.track);
    return { list, i: list.findIndex((x) => String(x.ratingKey) === String(t.ratingKey)) };
  }

  // The open playlist's row to start from: this song's first place in it (-1: not there)
  const rowOf = (t) => (S.pv?.rows || []).findIndex((r) => String(r.t.ratingKey) === String(t.ratingKey));

  async function playPlex(pid, t, rest) {
    if (!(await confirmLeave())) return;
    await npPutAway();                               // (not #qClose: from Now Playing's queue it opened Now Playing again)
    if (S.app !== "play") await setApp("play", true);
    if (S.app !== "play") return;
    await openView(pid);
    if (S.pv?.pid !== String(pid)) return;          // (another page asked for meanwhile)
    const k = rowOf(t);
    if (k < 0) return toast(`“${t.title}” isn't in “${S.pv.title}” any more`, 5000);
    setShuffle(!!rest);
    pvPlayFrom(k);                                   // (as a tap on its row)
  }
  function playPhone(p, rest) {
    npPutAway();
    window.lmPlayFrom(p.id, p.name, p.list, p.i, rest);
  }

  async function choose(t) {
    let picked = null, rest = false, found = [];
    const how = `<div class="pf-how" style="margin:.4em 0" role="radiogroup" aria-label="How the rest play"><span style="display:flex;flex-wrap:wrap;gap:.4em 1.2em">` +
      `<label><input type="radio" name="pfHow" value="order" checked> In Order</label>` +
      `<label><input type="radio" name="pfHow" value="rest"> Shuffle the Rest</label></span></div>`;
    await dialog("Play From…", `<p class="apc-what">“${esc(t.title)}”${t.artist ? ` <span class="muted small">· ${esc(t.artist)}</span>` : ""}</p>` +
      how + `<p id="pfSay" class="muted small">Finding the playlists it's in…</p><ul class="apc-list" id="pfList"></ul>`, {
      ok: "", cancel: "Cancel",
      onOpen: async (b) => {
        const say = b.querySelector("#pfSay"), list = b.querySelector("#pfList");
        const asks = [];
        let unknown = 0, failed = "";
        asks.push(plexSong(t) && !S.offline
          ? api("/api/playlists/having", { ratingKeys: [String(t.ratingKey)], listen: true })
            .catch((e) => { failed = e.message; return null; })
          : Promise.resolve(null));
        asks.push(window.lmMineAll ? window.lmMineAll().catch(() => []) : Promise.resolve([]));
        const [r, phone] = await Promise.all(asks);
        if (!b.isConnected) return;                  // (closed meanwhile)
        unknown = r?.unknown?.length || 0;
        found = offered(t, r?.having, r?.titles, phone);
        list.innerHTML = found.map((p, k) => `<li><button type="button" class="apc-row apc-tap" data-pf="${k}">` +
          `<span class="apc-plus">▶</span><span class="apc-name">${esc(p.name)}</span>` +
          `<span class="apc-n muted small">${p.kind === "phone" ? esc(lmWords("On This Phone")) : ""}</span></button></li>`).join("");
        say.textContent = found.length ? `In ${plural(found.length, "playlist")}. Pick one to play it from this song.`
          : failed ? `Couldn't find its playlists (${failed}).` : "It isn't in any of your playlists.";
        b.querySelector(".pf-how").hidden = !found.length;     // (nothing to play: no choice of how)
        if (unknown) say.textContent += ` (${plural(unknown, "playlist")} couldn't be checked just now.)`;
        list.onclick = (ev) => {
          const x = ev.target.closest("[data-pf]"); if (!x) return;
          picked = found[+x.dataset.pf];
          rest = b.querySelector('input[name="pfHow"]:checked')?.value === "rest";
          $("#dlg").close();
        };
      },
    });
    if (!picked) return;
    if (picked.kind === "phone") return playPhone(picked, rest);
    return playPlex(picked.id, t, rest);
  }

  // the ⋮ menu's row (player.js trackMenu, localItems, playingItems)
  const menuItem = (t) => can(t) && ["Play From…", () => choose(t)];
  return { menuItem, can, offered, phoneAt, choose, playPlex, playPhone };   // (playPlex, playPhone: for tests/check_playfrom.js)
})();
window.PlayFrom = PlayFrom;
