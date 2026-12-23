// Back to Plex (2026-11-15): the person's own playlists on Tidal or YouTube Music, copied to a
// Plex playlist of their own and kept in step (downsync.py). Shown on the service's page under
// the Plex playlists copied the other way; a playlist's songs open as "from:<its id>" in
// S.tdPid (tidal.js tidalRender). The service's copies of Plex playlists aren't offered here,
// and these Plex copies aren't offered the other way.

// where a song stands, brought back (downsync.DownSync.match): mark (tidal.js's look), name, meaning
const BK_STATE = {
  in: ["✓", "In Plex", "In the Plex copy: this library song"],
  review: ["?", "To Review", "Maybe in the library, but not surely: choose the library song, or leave it off"],
  none: ["✗", "Not in Library", "Not in your library, so not in the Plex copy"],
  unavailable: ["⊘", "Not Playable", "{N} has it in the playlist, but won't play it here"],
  skip: ["–", "Left Off", "Left out of the Plex copy (your choice)"],
  dupe: ["=", "Twice", "In the playlist twice: Plex has it once"],
};
const BK_CLASS = { in: "on", review: "review", none: "none", unavailable: "unavailable", skip: "skip", dupe: "dup" };
const bkMark = (s) => `<span class="td-mark s-${BK_CLASS[s]}" title="${esc(tdT(BK_STATE[s][2]))}" aria-label="${esc(BK_STATE[s][1])}">${BK_STATE[s][0]}</span>`;
const bkSid = () => (S.tdPid || "").startsWith("from:") ? S.tdPid.slice(5) : null;
// (after an await: still on that playlist's page? If not, the page moved on is left alone - 2026-11-15 audit)
const bkStill = (sid) => !!S.td?.back && bkSid() === sid;
// songs not in the library: downloaded (app.py sync_download), for those allowed (Settings › People) - Tidal's
// with Tidarr, YouTube Music's own version with yt-dlp (2026-11-30, the reverse of Upload Missing)
const bkCanGet = () => !noServer() && (sv().key === "tidal" ? !!S.can?.tidalDownload : sv().key === "ytm" && !!S.can?.ytmDownload);
const bkGetOk = (id) => sv().key === "tidal" ? /^\d+$/.test(id || "") : /^[A-Za-z0-9_-]{11}$/.test(id || "");
const bkGetWith = () => sv().key === "tidal" ? "Tidarr" : "yt-dlp";
const BK_BIG = 25;          // (more than this at once: asked again, with the count, before it's sent)
// a sync's ✗ songs sent to download (where "from" | "both", id its playlist or link); a big lot asks first
async function bkGetMissing(el, where, id, ids) {
  if (ids.length > BK_BIG && el.dataset.sure !== String(ids.length)) {
    el.dataset.sure = String(ids.length);
    el.textContent = `Yes, Download All ${ids.length}`;
    el.disabled = false;
    toast(`That's ${plural(ids.length, "song")} to download with ${bkGetWith()}. Press again to go ahead.`, 8000);
    return false;
  }
  // (200 at a time, all of them: only the first 200 were ever sent, the same ones each press, while the button
  // said "All N": audit 4 Dec)
  let r = null;
  for (let a = 0; a < ids.length; a += 200) {
    const x = await api(tdApi(`/${where}/download`), { id, songs: ids.slice(a, a + 200) });
    r = !r ? x : { ...r, asked: (r.asked || 0) + (x.asked || 0), skipped: (r.skipped || 0) + (x.skipped || 0), queued: (r.queued || 0) + (x.queued || 0),
      already: (r.already || 0) + (x.already || 0), repeats: [...(r.repeats || []), ...(x.repeats || [])], states: { ...(r.states || {}), ...(x.states || {}) },
      waits: r.waits || x.waits };
  }
  for (const [k, x] of Object.entries(r.states || {})) if (x && sv().key === "tidal") S.tdr[k] = x;
  const what = ids.length === 1 ? "It" : plural(r.asked, "song");
  const left = [r.skipped ? `${r.skipped} skipped (in your library by now, or not missing)` : "",
    r.repeats?.length ? `${r.repeats.length} downloaded before: left out` : "",
    r.already ? `${r.already} on the way already` : ""].filter(Boolean).join("; ");
  toast(!r.asked ? "Nothing to download: those are in your library by now, or not missing"
    : `${what} sent to ${bkGetWith()}${left ? ` (${left})` : ""}. ${r.waits ? "They go in the Plex playlist, in their places, once they're in your library."
      : "Tick the playlist to bring it back, and they go in once they're in your library."}`, 9000);
  return true;
}
// YouTube Music (and Spotify) songs not in the library (✗, or ? to review): looked up on Tidal, as strictly as
// the copies to Tidal look songs up (app.py tidal_match), and downloaded with Tidarr - for those
// allowed to download. What was found is kept while the page is open: YouTube song id -> {status,
// id, cands} | {searching} | {error}, and "queued" once sent to Tidarr.
const bkTidalFindOn = () => sv().key !== "tidal" && !!S.can?.tidalDownload && !noServer();
const bkMiss = (s) => s.state === "none" || s.state === "review";
const BK_FOUND = {};
async function bkFindOne(s) {
  BK_FOUND[s.id] = { searching: true };
  try { BK_FOUND[s.id] = await api("/api/tidarr/match", { title: s.title, artist: s.artist, album: s.album, duration: s.duration }); }
  catch (e) { BK_FOUND[s.id] = { error: e.message }; }
}
const bkSureOne = (f) => f && f.status === "auto" && f.id && !f.queued ? f.cands.find((c) => c.id === f.id && !c.atmos) : null;
function bkFoundHtml(f, i) {
  if (f.searching) return `<div class="muted small">Looking on Tidal…</div>`;
  if (f.error) return `<div class="bad small">${esc(f.error)}</div>`;
  if (f.queued) return `<div class="small">Downloading with Tidarr: it goes in the Plex copy once it's in your library.</div>`;
  if (f.status === "none") return `<div class="muted small">Not found on Tidal.</div>`;
  const sure = bkSureOne(f);
  const cands = sure ? [sure] : f.cands.filter((c) => !c.atmos).slice(0, 4);    // (Atmos-only editions: Tidarr can't get those)
  if (!cands.length) return `<div class="muted small">Tidal only has it in Dolby Atmos, which Tidarr can't download.</div>`;
  return `<div class="small">${sure ? "On Tidal:" : "Maybe on Tidal (check it's the same song):"}</div>` + cands.map((c) =>
    `<div class="td-row" style="gap:6px;margin-top:4px;flex-wrap:wrap"><span style="flex:1;min-width:0">${bkBrief(c)}${c.explicit ? ` <span class="muted small">(explicit)</span>` : ""}</span>
      <button type="button" class="bk-tget" data-i="${i}" data-tid="${esc(c.id)}">Download</button></div>`).join("");
}

// a playlist's last time brought back, in marks
function bkResult(r, chosen = true) {
  if (!chosen) return `<span class="muted">Not brought back to Plex</span>`;
  if (r?.paused) return `<span class="warn">${esc(r.paused.why)}</span>`;      // (into someone else's playlist: 2026-12-20)
  if (!r || !r.at) return `<span class="muted">Not synced yet</span>`;
  if (r.count == null) return `${r.error ? `<span class="bad">${esc(r.error)}</span><br>` : ""}<span class="muted">tried ${tidalWhen(r.at)}</span>`;
  const bits = [`${bkMark("in")} ${r.in} of ${r.count} in Plex`];
  for (const [k, w] of [["review", "to review"], ["none", "not in library"], ["unavailable", "not playable"], ["skip", "left off"], ["dupe", "twice"]])
    if (r[k]) bits.push(`${bkMark(k)} ${r[k]} ${w}`);
  const note = !r.plexId && !r.error ? `<br><span class="muted">No Plex copy yet: it's made once one of its songs is in the library</span>` : "";
  return (r.error ? `<span class="${r.held ? "warn" : "bad"}">${esc(r.error)}</span><br>` : "") +
    `<span class="td-counts">${bits.join(" ")}</span> <span class="muted">· synced ${tidalWhen(r.at)}${r.getting?.length ? ` · ${plural(r.getting.length, "download")} on the way` : r.waiting ? " · waiting for downloads" : ""}</span>${note}`;
}

function bkProgress(d) {
  const p = d?.progress;
  if (!d?.running) return "";
  return (p && p.count ? `<div class="small"><b>${esc(p.title || "")}</b> <span class="muted">(${p.index + 1} of ${p.count})</span>: bringing back to Plex…</div>` : `<span class="muted">Starting…</span>`)
    + `<progress></progress>`;
}

// ---------------------------------------------------------------- on the overview
// (2026-11-21) One list of every playlist, in Plex and on the service, each once, with how it syncs:
// not at all, copied one way (Plex's to the service, or the service's to Plex), or both ways. A copy
// isn't listed apart from what it's a copy of; one synced both ways is listed once, on the side it
// came from. Changing from one way to another is asked about first, saying what happens to songs.
async function tdAllSection() {
  const box = $("#tdAll");
  if (!box || !S.td) return;
  const svc = S.td.svc, N = sv().name, st = S.td.st;
  const sec = (html) => tdSec("lists", "Playlists", html);
  if (!st.signedIn) {
    box.innerHTML = sec(`<p class="muted small">Sign in to ${N} above to sync your playlists with it.</p>`);
    return tdHoldDone(false);
  }
  // (drawn again after a change: the list as it was, its menus held, while the new one loads - tdRefresh, 2026-12-08)
  const held = S.tdHold;
  if (held?.html && held.svc === svc) {
    box.innerHTML = held.html;
    box.querySelectorAll("select, button, input").forEach((x) => { x.disabled = true; });
    $("#viewTidal").scrollTop = held.y;
  } else box.innerHTML = sec(`<p class="muted">Loading your ${N} playlists…</p>`);
  let lists = [];
  if (st.down) {                                      // (an older server: no way back, so none of theirs)
    const fresh = S.tdListsFresh; S.tdListsFresh = false;     // (a pull to refresh: read from the service now)
    try { lists = await api(tdApi(fresh ? "/lists?fresh=1" : "/lists")); }
    catch (e) { if (S.td?.svc === svc && $("#tdAll")) box.innerHTML = sec(`<p class="bad small">${esc(e.message)}</p>`); return tdHoldDone(false); }
  }
  // (2026-11-21) how each Plex playlist syncs with the person's other services, said on its row, and To Plex and Both
  // Ways greyed for one another service writes into: pid -> [[service, "copy" | "back" | "both"], ...]
  const elsewhere = new Map();
  const others = await Promise.all(svcKeys().filter((k) => k !== svc).map((k) => api(`/api/${k}`).then((o) => [k, o]).catch(() => null)));
  for (const [k, o] of others.filter(Boolean)) {
    if (!o?.signedIn) continue;
    const put = (pid, how) => pid && elsewhere.set(String(pid), [...(elsewhere.get(String(pid)) || []), [k, how]]);
    for (const pid of o.playlists || []) put(pid, "copy");
    for (const sid of o.down?.playlists || []) put(o.down.results?.[sid]?.plexId, "back");
    for (const L of Object.values(o.both?.links || {})) put(L.plexId, "both");
  }
  if (S.td?.svc !== svc || !$("#tdAll")) return tdHoldDone(false);
  box.innerHTML = sec(tdAllHtml(lists, elsewhere));
  tdHoldDone();
}
// how it syncs with another service, in words
const tdElseWords = (ways) => ways.map(([k, how]) => how === "both" ? `Both Ways with ${SVC[k].name}`
  : how === "copy" ? `copied to ${SVC[k].name}` : `a copy of a ${SVC[k].name} playlist`).join(" · ");

// what's going on, whichever of the three ways is syncing
function tdAllProgress(s) {
  if (s.running || s.upload?.running) return tidalProgress(s);
  if (s.down?.running) return bkProgress(s.down);
  if (s.both?.running) return bkProgress(s.both);
  return s.allRunning ? `<span class="muted small">Syncing…</span><progress></progress>` : "";
}

// the ways a playlist can sync, for its row: [value, label, why it can't be chosen]. One that syncs already can go
// either way (2026-11-25: turned round, direction.py), except a smart playlist or one shared with them, which can't
// take songs from the service. One not synced yet: only from the side it's on.
// (2026-12-08, the user's rule) writtenBy: the other services that write into the Plex playlist (To Plex from them, or
// Both Ways with them). Copies out of Plex may go to any number of services, whatever else the playlist does; To Plex
// and Both Ways only where no other service writes it (two would undo each other), so for one that another does, only
// Not Synced and To the service are offered.
const tdWays = (r, writtenBy = "") => {
  const N = sv().name, to = ["copy", `To ${N}`], back = ["back", "To Plex"], both = ["both", "Both Ways"];
  // (someone else's, shared with them: only ever out of Plex - 2026-12-20, the owner's rule, kept by the server:
  // direction.py refuse_into. A sync into it from before is paused: switched to that, or turned off)
  if (r.unshared) return [["off", "Not Synced"], to];
  if (r.paused) return [["off", "Not Synced"], ...(r.paused.shared ? [to] : []), [...(r.mode === "both" ? both : back), "paused"]];
  if (r.shared) return [["off", "Not Synced"], to];
  if (writtenBy && r.side === "p" && (r.mode === "off" || r.mode === "copy")) return [["off", "Not Synced"], to];
  const why = r.smart ? "not for a smart playlist" : "";
  if (r.mode === "both") return [["off", "Not Synced"], to, back, both];
  if (r.mode === "copy") return [["off", "Not Synced"], to, why ? ["back", "To Plex", why] : back, ...(why ? [] : [both])];
  if (r.mode === "back") return [["off", "Not Synced"], to, back, both];
  return [["off", "Not Synced"], r.side === "p" ? to : back, ...(why ? [] : [both])];
};
// (a Plex playlist copied to the service, deleted in Plex: kept copied, stopped, or its copy brought back into Plex)
const tdGoneWays = () => [["copy", `To ${sv().name}`], ["off", "Not Synced"], ["back", "To Plex"]];

function tdAllHtml(lists, elsewhere = new Map()) {
  const st = S.td.st, N = sv().name, ytm = sv().key === "ytm";
  const d = st.down || { playlists: [], results: {} }, b = st.both || { links: {} };
  const links = Object.entries(b.links || {});
  const linkedP = new Set(links.map(([, L]) => L.plexId).filter(Boolean)), linkedS = new Set(links.map(([, L]) => L.svcId).filter(Boolean));
  const plexCopies = new Set(d.plexCopies || []), copies = new Set(st.playlists || []), backs = new Set(d.playlists || []);
  const plexIds = new Set(S.playlists.map((p) => String(p.id)));
  const rows = [
    ...links.map(([lid, L]) => ({ side: L.origin === "service" ? "s" : "p", mode: "both", lid, L, paused: L.paused, name: L.name || "" })),
    ...S.playlists.filter((p) => !linkedP.has(p.id) && !plexCopies.has(p.id)).map((p) => ({ side: "p", id: p.id, name: p.title || "", count: p.count,
      smart: p.smart, shared: p.shared, machine: p.machineId || "", mode: copies.has(p.id) ? "copy" : "off" })),
    ...lists.filter((p) => !p.copyOf && !linkedS.has(p.id)).map((p) => ({ side: "s", id: p.id, name: p.name || "", count: p.count,
      mode: backs.has(p.id) ? "back" : "off", paused: backs.has(p.id) ? d.results?.[p.id]?.paused : null })),
    // (copied to the service, then deleted in Plex - a sync found it gone: listed, to stop it or bring it back, 2026-11-22;
    // only when the server says so, never from S.playlists alone, which is empty while it loads)
    // (audit 18 Dec: kept on purpose. Since 18 Dec a sync that finds it gone stops the copy itself, so this row is
    // only met when that stop failed, or for a mark saved before then and not synced since: still the way out then)
    ...[...copies].filter((id) => !plexIds.has(String(id)) && st.results?.[id]?.plexGone)
      .map((id) => ({ side: "p", id, name: st.results[id].title || "", mode: "copy", deleted: true })),
    // (someone else's, not shared with them any more: its copy is left as it is, and it's listed to turn off)
    ...[...copies].filter((id) => !plexIds.has(String(id)) && st.results?.[id]?.unshared && !st.results[id].plexGone)
      .map((id) => ({ side: "p", id, name: st.results[id].title || "A shared playlist", mode: "copy", unshared: st.results[id].unshared })),
  ].sort((x, y) => ((x.mode === "off") - (y.mode === "off")) || x.name.localeCompare(y.name) || (x.side === "p" ? -1 : 1));
  const where = (r) => r.deleted ? `<span class="warn">Deleted in Plex</span>` : r.unshared ? `<span class="warn">${esc(r.unshared)} doesn't share it with you any more</span>` : r.side === "p" ? (r.smart ? "Smart playlist in Plex" : r.shared ? `In Plex · shared by ${esc(r.shared.from)}` : "In Plex") : `On ${N}`;
  const plexOf = (r) => r.L ? r.L.plexId : r.side === "p" ? r.id : null;     // (its Plex half, either side)
  const away = (r) => elsewhere.get(String(plexOf(r) || "")) || null;
  const status = (r) => (r.mode === "both" ? bwResult(r.L, r.lid) : r.mode === "copy" ? tidalResult(st.results[r.id], true) + tdLiveHtml(r, st)
    : r.mode === "back" ? bkResult(d.results[r.id], true) + tdLiveHtml(r, st) : away(r) ? `<span class="muted">${esc(tdElseWords(away(r)).replace(/^./, (c) => c.toUpperCase()))}</span>` : `<span class="muted">Not synced</span>`)
    + (r.mode !== "off" && away(r) ? ` <span class="muted">· also ${esc(tdElseWords(away(r)))}</span>` : "");
  // (2026-12-08, the user's rule) the other services that write into its Plex half (To Plex from them, or Both Ways
  // with them): it can still be copied To this service, but not To Plex or Both Ways here too. One not synced here
  // is in a group of its own below, its menu offering only To this service; one only copied out elsewhere is with the rest
  const writtenBy = (r) => (away(r) || []).filter(([, how]) => how !== "copy").map(([k]) => SVC[k].name).join(" and ");
  const apart = (r) => r.mode === "off" && !!writtenBy(r);
  const open = (r) => r.mode === "both" ? `both:${r.lid}` : r.side === "p" ? r.id : `from:${r.id}`;
  // (each row's status kept, to be filled in again as a pull reads it: tdLiveRows)
  const rowKey = (r) => `${r.mode}:${r.lid || r.id}`;
  S.td.allRows = new Map(rows.map((r) => [rowKey(r), () => status(r)]));
  const row = (r) => `
      <li data-title="${esc(r.name.toLowerCase())}" data-key="${esc(rowKey(r))}">
        <button type="button" class="td-open" data-pid="${esc(open(r))}" ${r.deleted || r.unshared ? "disabled" : ""}>
          <span class="td-name">${esc(r.name)} <span class="muted small">${where(r)}${r.count != null ? ` · ${plural(r.count, "song")}` : ""}</span></span>
          <span class="small">${status(r)}</span>
        </button>
        <select class="td-mode" aria-label="How ${esc(r.name)} syncs" data-mode="${r.mode}" data-side="${r.side}"
          ${r.lid ? `data-lid="${esc(r.lid)}"` : `data-id="${esc(r.id)}"`} data-machine="${esc(r.machine || "")}" ${r.deleted ? `data-gone="1"` : ""}>
          ${(r.deleted ? tdGoneWays() : tdWays(r, writtenBy(r))).map(([v, t, no]) => `<option value="${v}" ${v === r.mode ? "selected" : ""} ${no ? "disabled" : ""}>${esc(no ? `${t} (${no})` : t)}</option>`).join("")}
        </select>
      </li>`;
  const here = rows.filter((r) => !apart(r)), gone = rows.filter(apart);
  // (2026-12-08, the user's ask) in groups by where each comes from: Plex's own, the service's, Plex's smart playlists
  // (copied out only), then those another service brings in or keeps Both Ways (below); synced first in each, as before
  const smart = (r) => r.side === "p" && !!r.smart;
  const groups = [["On Plex", here.filter((r) => r.side === "p" && !smart(r))], [`On ${N}`, here.filter((r) => r.side === "s")],
    ["Plex Smart Playlists", here.filter(smart)]];
  const theirs = rows.some((r) => r.shared || r.paused);
  const any = st.playlists?.length || d.playlists?.length || links.length;
  const busy = tdBusy(st);
  const nightly = (st.nightly !== false) && (!st.down || d.nightly !== false) && (!st.both || b.nightly !== false);
  const last = [st.lastRun, d.lastRun, b.lastRun].filter(Boolean)
    .sort((x, y) => new Date(typeof y === "number" ? y * 1000 : String(y).replace(" ", "T")) - new Date(typeof x === "number" ? x * 1000 : String(x).replace(" ", "T")))[0];
  const [gShare, gSongs] = b.guard || [33, 10];
  const [dShare, dSongs] = b.guardDefault || [33, 10];
  return `
    <p class="muted small td-lead">Choose how each playlist syncs: <b>To ${N}</b> keeps a copy of a Plex playlist on ${N}, <b>To Plex</b> brings one of yours on ${N} into Plex, <b>Both Ways</b> keeps the two as one. A synced playlist can be turned round to go the other way.</p>
    <div class="td-card">
      <div class="td-row"><button type="button" id="tdSyncAll" class="primary" ${any && !busy ? "" : "disabled"}>Sync Now</button>
        <label class="td-check"><input type="checkbox" id="tdNightlyAll" ${nightly ? "checked" : ""}> Sync every night</label>
        <span class="muted small">${last ? `Last nightly sync ${esc(tidalWhen(last))}` : ""}</span></div>
      <div id="tdAllProg">${tdAllProgress(st)}</div>
    </div>
    ${theirs ? `<p class="muted small">Playlists shared with you only go <b>To ${N}</b>: only a playlist's owner can sync ${N} into it (To Plex or Both Ways).</p>` : ""}
    ${tdFilterBox("tdAllWrap", st.both ? `<button type="button" id="bwNew">New Playlist</button>` : "")}
    <div id="tdAllWrap">
      ${here.length ? groups.map(([title, rs]) => rs.length ? `<div class="td-sec td-sub td-awaygrp"><h4>${esc(title)}</h4>
        <ul class="td-lists td-all">${rs.map(row).join("")}</ul></div>` : "").join("") : `<p class="muted small">No playlists yet.</p>`}
      ${gone.length ? `<div class="td-sec td-sub td-awaygrp"><h4>Synced With Another Service</h4>
        <p class="muted small">Brought in from another service, or Both Ways with one: these can be copied To ${N} as well, but not To Plex or Both Ways here, as only one service can write into a Plex playlist.</p>
        <ul class="td-lists td-all">${gone.map(row).join("")}</ul></div>` : ""}
    </div>
    ${st.both ? tdFold("Settings", `
      <p class="small" style="margin:0 0 4px">Hold a sync back when a playlist would lose</p>
      <div class="td-row">
        <input id="bwShare" type="number" min="1" max="100" step="1" value="${gShare}" style="width:4.5em" aria-label="Percent of the playlist"> <span class="small">% of the playlist or</span>
        <input id="bwSongs" type="number" min="1" max="10000" step="1" value="${gSongs}" style="width:4.5em" aria-label="Songs"> <span class="small">songs</span></div>
      <p class="muted small">Whichever is fewer (at least 3 songs for a one-way copy). Every way holds back: a copy on ${N}, a copy in Plex, and Both Ways. A held playlist says so; its page has Sync Anyway.</p>
      <div class="td-row"><button type="button" id="bwGuard">Save</button>
        ${gShare !== dShare || gSongs !== dSongs ? `<button type="button" id="bwGuardReset" class="ghost">Back to ${dShare}% or ${dSongs}</button>` : ""}</div>`) : ""}
    ${tdFold("How It Works", `
      <p class="muted small"><b>To ${N}:</b> a copy of the Plex playlist, kept on ${N} so you still have it if Plex is down. Plex is the master: songs added, removed or moved in Plex are done on ${N} too, every night and when you press Sync Now. A new ${N} playlist is made for it (${ytm ? "private" : "unlisted"}, with the same name); the first sync looks up every song, so it takes a while${ytm ? ". Open a playlist to upload the songs YouTube Music doesn't have" : ""}.</p>
      <p class="muted small"><b>To Plex:</b> one of your own ${N} playlists, copied to a Plex playlist of the same name. ${N} is the master. Only songs surely in your library go in; the rest are listed in the playlist, to choose or leave off${[bkCanGet() ? (ytm ? "download YouTube Music's own version with yt-dlp (Download Missing, the reverse of Upload Missing; never a song already in your library or one to review)" : "download with Tidarr (Download Missing; never a song already in your library or one to review)") : "", bkTidalFindOn() ? "find on Tidal and download with Tidarr" : ""].filter(Boolean).map((x) => ", or " + x).join("")}.${bkCanGet() ? " Both Ways playlists have Download Missing too." : ""}</p>
      <p class="muted small"><b>Both Ways:</b> one playlist in Plex and on ${N}, kept as one: add, remove or move songs on either side and the other follows. When both sides changed the order or the name, the side it came from wins; each playlist's page can say otherwise. If a side loses too many songs since the last sync (Settings), or is deleted, nothing is changed until you say so. New Playlist makes an empty one in both.</p>
      <p class="muted small"><b>Turning one round:</b> choose To Plex on a playlist copied to ${N}, or To ${N} on one brought into Plex, and the other side is the master from then on: the same two playlists, nothing made again. It shows first what would come off and go on. By default it merges first: one sync both ways gives each side the other's songs, then it's one way. Songs the new master can't have (not in your library, or not on ${N}) are treated as any unmatched song: they aren't on the copy, so they come off it, and the usual hold-back still holds a sync that would take off a lot. A Plex playlist another service already copies into can't be turned round here too.</p>
      <p class="muted small"><b>More than one service:</b> any Plex playlist can be copied To ${N} and to your other services at once, each copy kept in step on its own: one Both Ways with another service, or brought in from one, too. Only one service can write into a Plex playlist, so one brought in from another service, or Both Ways with one, can't be To Plex or Both Ways here as well (only To ${N} is offered for it): two would undo each other.</p>
      <p class="muted small">Each playlist is listed once: a copy is listed as what it's a copy of. Changing how one syncs asks first. Not Synced stops keeping it in step; both playlists stay as they are.</p>`)}`;
}

// ---------------------------------------------------------------- one playlist's songs
function bkPage() {
  const b = S.td.back, N = sv().name;
  $("#tdPage").innerHTML = `
    <p class="td-crumb"><a href="#" id="tdHome">‹ ${TD_HOME[sv().key]}</a></p>
    ${tdNote()}
    <div class="ed-head"><h2>${esc(b.name)}</h2><span class="muted small">from ${N}, back to Plex</span></div>
    <div id="bkHead"></div>
    <div id="bkProg">${bkProgress(S.td.st.down)}</div>
    <div class="td-row td-filters" id="bkFilters"></div>
    <ol class="td-songs" id="bkSongs"></ol>`;
  bkList();
}

const bkBrief = (t) => `${esc(t.title)} <span class="muted">${esc([t.artist, t.album].filter(Boolean).join(" · "))}${t.duration ? ` · ${fmtDur(t.duration)}` : ""}</span>`;

function bkList() {
  const b = S.td.back, d = S.td.st.down, N = sv().name;
  const n = {};
  for (const s of b.songs) n[s.state] = (n[s.state] || 0) + 1;
  const busy = !S.td.st.signedIn || d.running;
  const get = bkCanGet() ? b.songs.filter((s) => s.state === "none" && bkGetOk(s.id)) : [];
  const find = bkTidalFindOn() ? b.songs.filter((s) => bkMiss(s) && !BK_FOUND[s.id]) : [];
  const sure = bkTidalFindOn() ? b.songs.filter((s) => bkMiss(s) && bkSureOne(BK_FOUND[s.id])) : [];
  const off = b.chosen ? d.results?.[bkSid()]?.paused : null;
  if (off) $("#bkHead").innerHTML = tdPausedBox(off);
  else $("#bkHead").innerHTML = `
    <div class="small">${bkResult(b.result, b.chosen)}</div>
    <div class="td-row">
      ${b.chosen ? `<button type="button" id="bkSyncOne" class="primary" ${busy ? "disabled" : ""}>Sync This Playlist</button>`
        : `<button type="button" id="bkKeep" class="primary" ${busy ? "disabled" : ""}>Bring Back to Plex and Sync</button>`}
      ${b.chosen && b.result?.held ? `<button type="button" id="bkForce" ${busy ? "disabled" : ""} title="Take the songs out of the Plex copy as ${esc(N)} has it now">Sync Anyway</button>` : ""}
      ${get.length ? `<button type="button" id="bkGetAll" title="Download ${sv().key === "ytm" ? "YouTube Music's own version of " : ""}each song your library hasn't got (✗) with ${bkGetWith()}: they go in the Plex copy once they're in the library. Songs to review aren't downloaded">Download Missing (${get.length})</button>` : ""}
      ${S.td.st.both ? `<button type="button" id="bkBoth" class="ghost" title="Edit it on either side from now on: Plex and ${N} kept as one">Sync Both Ways</button>` : ""}
      ${find.length ? `<button type="button" id="bkFindAll" title="Look each song your library hasn't got (and each to review) up on Tidal, to download with Tidarr">Find Missing on Tidal (${find.length})</button>` : ""}
      ${sure.length ? `<button type="button" id="bkGetSure" title="Download, with Tidarr, each song surely found on Tidal (the ones that are only maybe are left for you to check)">Download Sure Ones from Tidal (${sure.length})</button>` : ""}
    </div>
    ${b.chosen ? fmBox("from:" + bkSid()) : ""}
    <p class="muted small">Changes here go in the Plex copy at its next sync.</p>`;
  const f = S.td.bkFilter || "all";
  const chips = [["all", "All", b.songs.length], ["fix", "Needs a Look", (n.review || 0) + (n.none || 0)],
    ...Object.keys(BK_STATE).filter((k) => n[k]).map((k) => [k, BK_STATE[k][1], n[k]])];
  $("#bkFilters").innerHTML = chips.filter(([k, , c]) => c || k === "all").map(([k, label, c]) =>
    `<button type="button" class="td-chip bk-chip ${k === f ? "on" : ""}" data-f="${k}">${BK_STATE[k] ? bkMark(k) + " " : ""}${esc(label)} <span class="muted">${c}</span></button>`).join("");
  const pass = (s) => f === "all" || s.state === f || (f === "fix" && ["review", "none"].includes(s.state));
  $("#bkSongs").innerHTML = b.songs.map((s, i) => pass(s) ? bkSongRow(s, i) : "").join("") || `<li class="td-song muted small" style="padding:10px">Nothing here.</li>`;
}

function bkSongRow(s, i) {
  const acts = [];
  if (s.state === "review") for (const c of s.cands || []) acts.push(`<button type="button" class="bk-use" data-i="${i}" data-rk="${esc(c.ratingKey)}">Use ${bkBrief(c)}</button>`);
  if (s.state === "none" && bkCanGet() && bkGetOk(s.id)) acts.push(`<button type="button" class="bk-get" data-i="${i}" title="Download ${sv().key === "ytm" ? "YouTube Music's own version" : "it"} with ${bkGetWith()}">Download</button>`);
  const found = bkTidalFindOn() && bkMiss(s) ? BK_FOUND[s.id] : null;
  if (bkTidalFindOn() && bkMiss(s) && !found) acts.push(`<button type="button" class="bk-find" data-i="${i}">Find on Tidal</button>`);
  if (["in", "review", "none"].includes(s.state)) acts.push(`<button type="button" class="ghost bk-off" data-i="${i}">Leave Off</button>`);
  if (s.picked) acts.push(`<button type="button" class="ghost bk-again" data-i="${i}" title="Forget your choice, and look it up in the library again">Look Again</button>`);
  const lib = s.lib && s.state === "in" && (tdNorm(s.lib.title) !== tdNorm(s.title) || tdNorm(s.lib.album) !== tdNorm(s.album))
    ? `<div class="muted small">In Plex as ${bkBrief(s.lib)}${s.how === "manual" ? " (your choice)" : ""}</div>`
    : s.how === "manual" ? `<div class="muted small">(your choice)</div>` : "";
  return `<li class="td-song"><div class="td-row" style="padding:8px 10px;gap:8px;align-items:flex-start">${bkMark(s.state)}
      <div style="flex:1;min-width:0"><div>${bkBrief(s)}</div>${lib}${found ? bkFoundHtml(found, i) : ""}
      ${acts.length ? `<div class="td-row" style="gap:6px;margin-top:6px;flex-wrap:wrap">${acts.join("")}</div>` : ""}</div></div></li>`;
}

async function bkAgain(note) {
  const sid = bkSid();
  const [st, back] = await Promise.all([api(tdApi()), api(tdApi(`/from/songs/${encodeURIComponent(sid)}`))]);
  if (bkSid() !== sid || !S.td) return;
  S.td.st = st; S.td.back = back;
  if (note) toast(note);
  bkList();
  if ($("#bkProg")) $("#bkProg").innerHTML = bkProgress(st.down);
  tdWatch();
}

async function bkDownload(songs, sid) {
  const r = await api("/api/tidarr/download", { items: songs.map((s) => ({ kind: "track", id: s.id })) });
  for (const [id, st] of Object.entries(r.states || {})) if (st) S.tdr[id] = st;
  const what = songs.length === 1 ? `“${songs[0].title}”` : plural(songs.length, "song");
  // (brought back: synced again by itself once the library has them, not only at night)
  let waits = false;
  try { await api(tdApi("/from/waiting"), { id: sid }); waits = true; } catch { /* not brought back yet */ }
  const rep = r.repeats?.length ? ` (${r.repeats.length} downloaded before: left out)` : "";   // (the server's, 2026-11-16)
  toast(`${r.queued ? `${what} queued in Tidarr${r.already ? ` (${r.already} already there)` : ""}${rep}` : r.repeats?.length && !r.already ? "Downloaded before, so left out" : "Already in Tidarr's queue"}. ${waits
    ? "They go in the Plex copy once they're in the library." : "Tick the playlist to bring it back, and they go in once they're in the library."}`, 8000);
}

$("#tdPage").addEventListener("click", async (ev) => {
  const el = ev.target.closest("button");
  if (!el || !S.td) return;
  const go = async (fn) => { el.disabled = true; try { await fn(); } catch (e) { el.disabled = false; toast(e.message, 8000); } };
  const d = S.td.st.down, sid = bkSid();
  if (el.id === "bkSync") return go(async () => {
    const st = await api(tdApi("/from/sync"), {});
    if (!S.td) return;
    S.td.st.down = st;
    const pr = $("#bkProg");
    if (pr) pr.innerHTML = bkProgress(st);
    tdWatch();
  });
  if (el.classList.contains("bk-chip")) { S.td.bkFilter = el.dataset.f; return bkList(); }
  if (!sid || !S.td.back) return;
  const s = S.td.back.songs[el.dataset.i];
  if (el.id === "bkKeep") return go(async () => {
    await api(tdApi("/from/playlists"), { ids: [...d.playlists, sid], nightly: d.nightly });
    await api(tdApi("/from/sync"), { ids: [sid] });
    await bkAgain(`Bringing “${S.td.back.name}” back to Plex…`);
  });
  if (el.id === "bkSyncOne") return go(async () => { await api(tdApi("/from/sync"), { ids: [sid] }); await bkAgain("Syncing…"); });
  if (el.id === "bkForce") return go(async () => { await api(tdApi("/from/sync"), { ids: [sid], force: true, held: S.td.back.result?.held || null }); await bkAgain("Syncing…"); });
  if (el.id === "bkGetAll") return go(async () => {
    if (await bkGetMissing(el, "from", sid, S.td.back.songs.filter((x) => x.state === "none" && bkGetOk(x.id)).map((x) => x.id))) await bkAgain();
  });
  if (el.id === "bkFindAll") return go(async () => {
    for (const x of S.td.back.songs.filter((y) => bkMiss(y) && !BK_FOUND[y.id])) {
      if (!bkStill(sid)) return;                    // (moved on)
      await bkFindOne(x);
      if (bkStill(sid)) bkList();
    }
  });
  if (el.id === "bkGetSure") return go(async () => {
    const songs = S.td.back.songs.filter((x) => bkMiss(x) && bkSureOne(BK_FOUND[x.id]));
    await bkDownload(songs.map((x) => ({ id: BK_FOUND[x.id].id, title: x.title })), sid);
    for (const x of songs) BK_FOUND[x.id].queued = true;
    if (bkStill(sid)) bkList();
  });
  if (!s) return;
  if (el.classList.contains("bk-find")) return go(async () => { BK_FOUND[s.id] = { searching: true }; bkList(); await bkFindOne(s); if (bkStill(sid)) bkList(); });
  if (el.classList.contains("bk-tget")) return go(async () => {
    await bkDownload([{ id: el.dataset.tid, title: s.title }], sid);
    BK_FOUND[s.id] = { ...BK_FOUND[s.id], queued: true };
    if (bkStill(sid)) bkList();
  });
  if (el.classList.contains("bk-get")) return go(async () => { await bkGetMissing(el, "from", sid, [s.id]); await bkAgain(); });
  const pick = el.classList.contains("bk-use") ? el.dataset.rk : el.classList.contains("bk-off") ? null : el.classList.contains("bk-again") ? "auto" : undefined;
  if (pick === undefined) return;
  return go(async () => {
    await api(tdApi("/from/choose"), { id: s.id, ratingKey: pick });
    await bkAgain(pick === null ? "Saved: left out of the Plex copy" : pick === "auto" ? "Looked up again" : "Saved: it goes in the Plex copy at the next sync");
  });
});

$("#tdPage").addEventListener("change", async (ev) => {
  const el = ev.target;
  if (!S.td?.st.down) return;
  const d = S.td.st.down;
  if (el.closest(".bk-tick")) {
    const ids = [...document.querySelectorAll("#bkLists .bk-tick input:checked")].map((x) => x.value);
    try {
      S.td.st.down = await api(tdApi("/from/playlists"), { ids, nightly: d.nightly });
      if ($("#bkSync")) $("#bkSync").disabled = !ids.length || S.td.st.down.running;
      const li = el.closest("li");
      li.querySelector(".td-open > .small").innerHTML = bkResult(S.td.st.down.results[li.dataset.sid], el.checked);
      toast(el.checked ? "Brought back to Plex from the next sync" : "No longer kept in step (the Plex copy stays)");
    } catch (e) { el.checked = !el.checked; toast(e.message, 8000); }
  }
  if (el.id === "bkNightly") {
    try { S.td.st.down = await api(tdApi("/from/playlists"), { ids: d.playlists, nightly: el.checked }); }
    catch (e) { el.checked = !el.checked; toast(e.message, 8000); }
  }
});

// ---------------------------------------------------------------- Both Ways (twoway.py)
// A Plex playlist and one on the service kept as one, edited on either side. Listed above Back to
// Plex; a link's page opens as "both:<its id>" in S.tdPid. Its songs are listed as the other ways' pages
// list theirs (2026-11-22: only the one-sided ones were), in order as at the last sync, with filters; the
// ones on one side say why, with what can be done about them.
const bwLid = () => (S.tdPid || "").startsWith("both:") ? S.tdPid.slice(5) : null;
// (a link made or ended: the service's playlists as Add to Playlist and the list know them fetched
// again, since which are synced both ways - offered only as their Plex half - has changed)
const bwExtAgain = () => { const k = sv().key; if (S.extLoaded?.[k] && typeof loadExt === "function") loadExt(k, true).then(() => renderPlaylists()).catch(() => {}); };
const BW_WHY = { review: "? maybe on {N}: choose it, to send it across", none: "✗ not found on {N}", skip: "– left off {N} (your choice)",
  refused: "⊘ {N} wouldn't take it", twice: "= the same {N} song as another one in the playlist", unavailable: "⊘ {N} won't play it here",
  withdrawn: "⊘ {N} withdrew it: stays in Plex" };
const BW_WHY_S = { review: "? maybe in your library: choose it, to send it across", none: "✗ not in your library", unavailable: "⊘ not playable (or a video): stays on {N}",
  skip: "– left out of Plex (your choice)", dupe: "= the same library song as another one in the playlist" };

// (a pull on the list of playlists, or Refresh Songs / a pull on its page: what's changed on each Both Ways playlist
// since its last sync, as read then - shown with its result until it syncs again, 2026-11-22)
const bwLive = () => (S.bwLive ||= {});
function bwNoteLive(lid, at, r) {
  const c = { plexAdded: 0, svcAdded: 0, plexGone: 0, svcGone: 0 };
  for (const s of r.songs || []) {
    if (s.since === "added") s.side === "plex" ? c.plexAdded++ : c.svcAdded++;
    else if (s.since === "gone") { if (s.from !== "service") c.plexGone++; if (s.from !== "plex") c.svcGone++; }
  }
  bwLive()[`${sv().key}:${lid}`] = { at, readAt: r.readAt, ...c };
}
function bwLiveHtml(L, lid) {
  const x = lid && bwLive()[`${sv().key}:${lid}`];
  if (!x || x.at !== L.at) return "";
  if (x.error) return `<br><span class="bad">Couldn't read it just now: ${esc(x.error)}</span><span class="muted"> · read ${tidalWhen(x.readAt)}</span>`;
  const N = sv().name, bits = [x.svcAdded && `+${x.svcAdded} on ${N}`, x.plexAdded && `+${x.plexAdded} in Plex`,
    x.svcGone && `−${x.svcGone} on ${N}`, x.plexGone && `−${x.plexGone} in Plex`].filter(Boolean);
  return `<br><span class="${bits.length ? "warn" : "muted"}">${bits.length ? `Since the last sync: ${bits.join(" · ")}, carried across at the next sync`
    : "Nothing changed since the last sync"} · read ${tidalWhen(x.readAt)}</span>`;
}

// (a pull on the list: every sync read now, Service.refresh_all - kept with the sync it was read after, and shown
// on each row until that playlist syncs again)
function tdNoteLive(svc, st, now) {
  const at = (r) => r?.at ?? null;
  S.tdLive = { ...(S.tdLive || {}), [svc]: { readAt: now.readAt,
    copies: Object.fromEntries(Object.entries(now.copies || {}).map(([k, v]) => [k, { ...v, syncAt: at(st.results?.[k]) }])),
    back: Object.fromEntries(Object.entries(now.back || {}).map(([k, v]) => [k, { ...v, syncAt: at(st.down?.results?.[k]) }])) } };
  for (const [lid, v] of Object.entries(now.both || {})) {
    const L = st.both?.links?.[lid];
    if (!L) continue;
    if (v.error) bwLive()[`${svc}:${lid}`] = { at: L.at, readAt: now.readAt, error: v.error };
    else bwLive()[`${svc}:${lid}`] = { at: L.at, readAt: now.readAt, ...v };
  }
}
// (each row's status drawn again in place, with what a pull has read so far)
function tdLiveRows() {
  for (const li of document.querySelectorAll("#tdAll li[data-key]")) {
    const f = S.td?.allRows?.get(li.dataset.key), box = li.querySelector(".td-open > .small");
    if (f && box) box.innerHTML = f();
  }
}
function tdLiveHtml(r, st) {
  const N = sv().name, all = S.tdLive?.[sv().key];
  if (!all || !(r.mode === "copy" || r.mode === "back")) return "";
  const x = (r.mode === "copy" ? all.copies : all.back)[r.id];
  const syncAt = r.mode === "copy" ? st.results?.[r.id]?.at : st.down?.results?.[r.id]?.at;
  if (!x || (x.syncAt ?? null) !== (syncAt ?? null)) return "";
  const when = ` · read ${tidalWhen(all.readAt)}`;
  if (x.error) return `<br><span class="bad">Couldn't read it just now: ${esc(x.error)}</span><span class="muted">${when}</span>`;
  const have = r.mode === "copy" ? `${plural(x.plex, "song")} in Plex${x.svc != null ? ` · ${x.svc} on ${N}` : ""}`
    : `${plural(x.svc, "song")} on ${N}${x.plex != null ? ` · ${x.plex} in Plex` : ""}`;
  const bits = r.mode === "copy"
    ? [x.toGo && `${x.toGo} to go on ${N}`, x.toFind && `${x.toFind} new in Plex to look up`, x.toCome && `${x.toCome} to come off ${N}`]
    : [x.toGo && `${x.toGo} to go into Plex`, x.toCome && `${x.toCome} to come out of Plex`];
  const b = bits.filter(Boolean);
  return `<br><span class="${b.length ? "warn" : "muted"}">Now: ${have}${b.length ? ` · ${b.join(" · ")} at the next sync` : " · in step"}${x.copyRead === false ? ` (the ${N} copy isn't read while it syncs)` : ""}</span><span class="muted">${when}</span>`;
}

function bwResult(L, lid) {
  if (L.paused) return `<span class="warn">${esc(L.paused.why)}</span>`;
  // (changing how it syncs, once one more sync both ways is done: twoway.TwoWay.switch_after_sync)
  const sw = L.switching ? `<span class="muted">Syncing both ways once, then ${L.switching === "copy" ? `copied to ${sv().name}` : L.switching === "back" ? "copied to Plex" : "not synced"}…</span><br>`
    : L.switchError ? `<span class="warn">${esc(L.switchError)}</span><br>` : "";
  if (!L.at) return sw + `<span class="muted">Not synced yet</span>`;
  const c = L.counts || {};
  const bits = c.total != null ? [`⇄ ${c.both} on both`, c.plexOnly ? `${c.plexOnly} only in Plex` : "", c.svcOnly ? `${c.svcOnly} only on ${sv().name}` : ""].filter(Boolean) : [];
  return (L.error ? `<span class="${L.held ? "warn" : "bad"}">${esc(L.error)}</span><br>` : "") +
    sw + (bits.length ? `<span class="td-counts">${bits.join(" · ")}</span> ` : "") + `<span class="muted">· synced ${tidalWhen(L.at)}${L.getting?.length ? ` · ${plural(L.getting.length, "download")} on the way` : L.waiting ? " · waiting for downloads" : ""}</span>` + bwLiveHtml(L, lid);
}

function bwPage() {
  const lid = bwLid(), b = S.td.st.both, L = b?.links[lid], N = sv().name;
  if (!L) { $("#tdPage").innerHTML = `<p class="td-crumb"><a href="#" id="tdHome">‹ ${TD_HOME[sv().key]}</a></p><p class="muted">That playlist doesn't sync both ways any more.</p>`; return; }
  const busy = !S.td.st.signedIn || b.running;
  const one = (s, side) => {
    const why = tdT((side === "p" ? BW_WHY : BW_WHY_S)[s.why] || s.why || "");
    const acts = [];
    for (const c of s.cands || []) acts.push(`<button type="button" class="bw-use" data-side="${side}" data-key="${esc(side === "p" ? s.rk : s.sid)}" data-pick="${esc(side === "p" ? c.id : c.ratingKey)}">Use ${bkBrief(c)}</button>`);
    if (side === "s" && s.why === "none" && bkCanGet() && bkGetOk(s.sid)) acts.push(`<button type="button" class="bw-get" data-sid="${esc(s.sid)}" title="Download ${sv().key === "ytm" ? "YouTube Music's own version" : "it"} with ${bkGetWith()}">Download</button>`);
    const findable = side === "s" && bkTidalFindOn() && ["none", "review"].includes(s.why);
    const found = findable ? BK_FOUND[s.sid] : null;
    if (findable && !found) acts.push(`<button type="button" class="bw-find" data-sid="${esc(s.sid)}">Find on Tidal</button>`);
    const mark = `<span class="td-mark s-${s.why === "review" ? "review" : "none"}" title="${esc(side === "p" ? "Only in Plex" : `Only on ${N}`)}">${esc(/^\S(?= )/.test(why) ? why[0] : "✗")}</span>`;
    return `<li class="td-song"><div class="td-row" style="padding:8px 10px;gap:8px;align-items:flex-start">${mark}
      <div style="flex:1;min-width:0"><div>${s.title ? bkBrief(s) : `<span class="muted">(${esc(N)} item ${esc(s.sid || s.rk)})</span>`}</div>
      <div class="muted small">${esc(side === "p" ? "Only in Plex: " : `Only on ${N}: `)}${esc(why.replace(/^\S /, ""))}</div>${found ? bwFoundHtml(found, s.sid) : ""}
      ${acts.length ? `<div class="td-row" style="gap:6px;margin-top:6px;flex-wrap:wrap">${acts.join("")}</div>` : ""}</div></div></li>`;
  };
  const both = (s) => `<li class="td-song"><div class="td-row" style="padding:8px 10px;gap:8px;align-items:flex-start">
      <span class="td-mark s-on" title="On both sides" aria-label="On both sides">⇄</span><div style="flex:1;min-width:0">${bkBrief(s)}</div></div></li>`;
  // (Refresh Songs: changed on a side since the last sync, as read just now - the next sync carries it across)
  const since = (s) => {
    const on = s.side === "plex" ? "Plex" : N, other = s.side === "plex" ? N : "Plex";
    const note = s.since === "added"
      ? (s.unavailable ? `Added on ${N} since the last sync: ${N} won't play it here, so it stays on ${N}`
        : `Added ${s.side === "plex" ? "in" : "on"} ${on} since the last sync: goes to ${other} at the next sync`)
      : s.from === "both" ? "Taken off both since the last sync"
      : `Taken off ${s.from === "plex" ? "Plex" : N} since the last sync${s.side === "both" ? `: comes off ${s.from === "plex" ? N : "Plex"} at the next sync` : ""}`;
    return `<li class="td-song"><div class="td-row" style="padding:8px 10px;gap:8px;align-items:flex-start">
      <span class="td-mark s-review" title="${esc(note)}" aria-label="${esc(note)}">${s.since === "added" ? "+" : "−"}</span>
      <div style="flex:1;min-width:0"><div>${s.title ? bkBrief(s) : `<span class="muted">(${esc(N)} item ${esc(s.sid || s.rk)})</span>`}</div>
      <div class="muted small">${esc(note)}</div></div></div></li>`;
  };
  // (every song, as at the last sync: fetched once per sync - bwSongsLoad - with the one-sided ones' own entries,
  // which carry their choices, used for those)
  const sg = S.td.bwSongs?.id === lid && S.td.bwSongs.at === L.at ? S.td.bwSongs : null;
  if (!sg && L.at) bwSongsLoad(lid, L.at);
  const po = new Map((L.plexOnly || []).map((s) => [s.rk, s])), so = new Map((L.svcOnly || []).map((s) => [s.sid, s]));
  const rows = sg ? sg.songs : [];
  const n = { both: 0, plex: 0, service: 0 };
  let changed = 0;
  for (const s of rows) s.since ? changed++ : n[s.side]++;
  const f = S.td.bwFilter || "all";
  const pass = (s) => f === "all" || (f === "since" ? !!s.since : !s.since && (s.side === f || (f === "fix" && s.side !== "both")));
  const chips = [["all", "All", rows.length], ["since", "Since Last Sync", changed], ["fix", "Needs a Look", n.plex + n.service], ["both", "On Both", n.both],
    ["plex", "Only in Plex", n.plex], ["service", `Only on ${N}`, n.service]].filter(([k, , c]) => c || k === "all");
  const read = sg?.readAt ? `<p class="muted small">Read ${tidalWhen(sg.readAt)}${changed ? ` · ${plural(changed, "change")} since the last sync, carried across at the next one` : " · nothing changed since the last sync"}${sg.read && (!sg.read.plex || !sg.read.service) ? ` · the ${!sg.read.plex ? "Plex" : N} playlist isn't there to read` : ""}</p>` : "";
  const list = !L.at ? "" : !sg ? `<p class="muted small">Getting the songs…</p>` : `${read}
    <div class="td-row td-filters">${chips.map(([k, label, c]) =>
      `<button type="button" class="td-chip bw-chip ${k === f ? "on" : ""}" data-f="${k}">${esc(label)} <span class="muted">${c}</span></button>`).join("")}</div>
    <ol class="td-songs bw-songs">${rows.map((s) => !pass(s) ? "" : s.since ? since(s) : s.side === "both" ? both(s)
      : s.side === "plex" ? one(po.get(s.rk) || s, "p") : one(so.get(s.sid) || s, "s")).join("")
      || `<li class="td-song muted small" style="padding:10px">Nothing here.</li>`}</ol>`;
  $("#tdPage").innerHTML = `
    <p class="td-crumb"><a href="#" id="tdHome">‹ ${TD_HOME[sv().key]}</a></p>
    ${tdNote()}
    <div class="ed-head"><h2>${esc(L.name || "")}</h2><span class="muted small">Plex ⇄ ${N} · from ${L.origin === "service" ? N : "Plex"}</span></div>
    ${L.paused ? tdPausedBox(L.paused) : ""}
    <div class="td-row" ${L.paused ? "hidden" : ""}><label for="bwWins" class="small">When both change the order or the name</label>
      <select id="bwWins" aria-label="Which side wins">
        <option value="" ${!L.wins ? "selected" : ""}>${L.origin === "service" ? N : "Plex"} wins (where it came from)</option>
        <option value="plex" ${L.wins === "plex" ? "selected" : ""}>Plex wins</option>
        <option value="service" ${L.wins === "service" ? "selected" : ""}>${N} wins</option>
      </select></div>
    <div class="small" ${L.paused ? "hidden" : ""}>${bwResult(L, lid)}</div>
    <div class="td-row" ${L.paused ? "hidden" : ""}>
      <button type="button" id="bwSyncOne" class="primary" ${busy ? "disabled" : ""}>Sync This Playlist</button>
      ${L.held ? `<button type="button" id="bwForce" ${busy ? "disabled" : ""} title="${L.held.gone ? "Make the deleted one again from the other" : "Do what the sync was held back from: the songs gone from one side go from the other too"}">Sync Anyway</button>` : ""}
      ${L.at ? `<button type="button" id="bwRefresh" ${!S.td.st.signedIn || S.td.bwReading ? "disabled" : ""} title="Read both playlists now, to see what's changed on either since the last sync (nothing is synced)">${S.td.bwReading ? "Refreshing…" : "Refresh Songs"}</button>` : ""}
      ${bwGet(L).length ? `<button type="button" id="bwGetAll" title="Download ${sv().key === "ytm" ? "YouTube Music's own version of " : ""}each song only on ${N} that your library hasn't got (✗) with ${bkGetWith()}: they go in the Plex playlist once they're in the library. Songs to review aren't downloaded">Download Missing (${bwGet(L).length})</button>` : ""}
      <button type="button" id="bwUnlink" class="ghost">Stop Syncing Both Ways</button>
    </div>
    ${L.paused ? "" : fmBox("both:" + lid)}
    <div id="bwProg">${bkProgress(b)}</div>
    ${L.at && !L.paused && !(L.plexOnly || []).length && !(L.svcOnly || []).length && !L.error && !changed ? `<p class="muted small">Every song is on both sides${sg?.readAt ? "" : " (as at the last sync: Refresh Songs reads them now)"}.</p>` : ""}
    ${list}`;
}

// a link's songs (twoway.TwoWay.songs), once per sync of it; the page drawn again when they come. live (Refresh
// Songs): both playlists read now, with what's changed since the last sync - kept until the next sync of it
async function bwSongsLoad(lid, at, live) {
  if (!live && S.td.bwSongsAsked === `${lid}@${at}`) return;
  S.td.bwSongsAsked = `${lid}@${at}`;
  if (live) { S.td.bwReading = true; if (bwLid() === lid) bwPage(); }
  try {
    const r = await api(tdApi(`/both/songs/${encodeURIComponent(lid)}${live ? "?live=1" : ""}`));
    if (!S.td) return;
    S.td.bwSongs = { id: lid, at, songs: r.songs || [], readAt: r.readAt, read: r.read };
    if (live) bwNoteLive(lid, at, r);   // (for the sync asked about: a newer one asks again)
  } catch (e) { if (S.td && !live) S.td.bwSongsAsked = null; toast(e.message, 8000); }
  finally { if (S.td) { if (live) S.td.bwReading = false; if (bwLid() === lid) bwPage(); } }
}
async function tdModeChange(t) {
  const N = sv().name, st = S.td.st, from = t.dataset.mode, to = t.value, side = t.dataset.side;
  const name = t.closest("li")?.querySelector(".td-name")?.firstChild?.textContent.trim() || "It";
  const L = t.dataset.lid ? st.both?.links[t.dataset.lid] : null;
  if (from === to) return;
  if (t.dataset.gone) {
    // (deleted in Plex: Service.plex_gone stops copying it, and with To Plex brings its copy back - 2026-11-22)
    const ok = await dialog("Change How It Syncs?", to === "off"
      ? `<p>“${esc(name)}” was deleted in Plex. It stops being copied to ${esc(N)}: its copy there stays, as one of your ${esc(N)} playlists.</p>`
      : `<p>“${esc(name)}” was deleted in Plex. Its copy on ${esc(N)} is brought back into Plex at the next sync, and ${esc(N)} is the master from now on (To Plex).</p>`,
      { ok: to === "off" ? "Stop" : "Bring Back" });
    if (!ok) { t.value = from; return; }
    t.disabled = true;
    try {
      await api(tdApi("/plexgone"), { id: t.dataset.id, then: to });
      toast(to === "off" ? `“${name}” isn't copied to ${N} now (its copy there stays)` : `“${name}” comes back into Plex at the next sync`);
      bwExtAgain();
      return await tdRefresh();
    } catch (e) { t.value = from; t.disabled = false; toast(e.message, 8000); }
    return;
  }
  // (2026-12-20: a paused sync into someone else's playlist: turned off, or switched to come out of Plex)
  const paused = L ? L.paused : from === "back" ? st.down?.results?.[t.dataset.id]?.paused : null;
  if (paused) {
    t.disabled = true;
    try { if (!(await tdPausedChange(sv().key, from, t.dataset.lid || t.dataset.id, name, to))) { t.value = from; t.disabled = false; } }
    catch (e) { t.value = from; t.disabled = false; toast(e.message, 8000); }
    return;
  }
  // (2026-11-25: one synced one way turned round - after the deleted-in-Plex one above, whose To Plex brings it back)
  if ((from === "copy" && to === "back") || (from === "back" && to === "copy")) return tdTurn(t, from, to, name);
  // (asked first: stopping one synced both ways, or changing between two ways; not from or to Not Synced
  // one way, which changes no songs)
  const c = L?.counts || {};
  // (2026-11-21: from Both Ways, one more sync both ways first is offered - ticked - so the two match and
  // the one that becomes the copy has nothing of its own to lose; done on the server, then the change)
  const first = (what) => `<label class="td-check" style="margin:10px 0 6px"><input type="checkbox" id="tdSyncFirst" checked> Sync both ways once first, so both sides match</label>
    <p class="muted small">${what}</p>`;
  const ask = from === "both" && to === "off" ? `<p>“${esc(name)}” stops syncing: it stays in Plex and on ${esc(N)}, but neither is kept in step with the other any more.</p>` +
      first("Without that, each stays as it is now, with any differences.")
    : from === "both" && to === "copy" ? `<p>“${esc(name)}” is copied from Plex to ${esc(N)} from now on: Plex is the master.</p>` +
      first(`Without that, the ${esc(N)} playlist is made to match Plex at its next sync${c.svcOnly ? `, so the ${plural(c.svcOnly, "song")} only on ${esc(N)} at the last sync come off it` : ", and songs added only on " + esc(N) + " since the last sync come off it"}.`)
    : from === "both" && to === "back" ? `<p>“${esc(name)}” is copied from ${esc(N)} to Plex from now on: ${esc(N)} is the master.</p>` +
      first(`Without that, the Plex playlist is made to match ${esc(N)} at its next sync${c.plexOnly ? `, so the ${plural(c.plexOnly, "song")} only in Plex at the last sync come out of it` : ", and songs added only in Plex since the last sync come out of it"}.`)
    : to === "both" && from !== "off" ? `<p>“${esc(name)}” syncs both ways from now on, in place of ${from === "copy" ? `being copied to ${esc(N)}` : "being copied to Plex"}: a change on either side goes to the other. The first sync puts the two together and takes nothing out: the order and the name come from whichever has more songs.</p>`
    : "";
  // (2026-11-25: which side it counts as coming from, theirs to choose - the side that wins a tie if it syncs both ways again)
  const originAsk = from === "both" && (to === "copy" || to === "back") ? tdOriginPick(to === "copy" ? "plex" : "service", L?.origin) : "";
  const answer = ask ? await dialog("Change How It Syncs?", ask + originAsk, { ok: from === "both" && to === "off" ? "Stop" : "Change" }) : true;
  if (!answer) { t.value = from; return; }
  const syncFirst = from === "both" && !!answer.querySelector?.("#tdSyncFirst")?.checked;
  const origin = answer.querySelector?.("#tdOrigin")?.value || undefined;
  t.disabled = true;
  const ids = (list, add, drop) => [...new Set([...(list || []).filter((x) => x !== drop), ...(add ? [add] : [])])];
  try {
    if (from === "both" && syncFirst) {
      await api(tdApi("/both/unlink"), { id: t.dataset.lid, then: to === "off" ? null : to, syncFirst: true, origin });
      toast(`Syncing “${name}” both ways once, then it's ${to === "off" ? "not synced" : to === "copy" ? `copied to ${N}` : "copied to Plex"}`);
      bwExtAgain();
      return await tdRefresh();
    }
    if (from === "both") await api(tdApi("/both/unlink"), { id: t.dataset.lid, then: to === "off" ? null : to, origin });
    else if (to === "both") await api(tdApi("/both/link"), side === "p" ? { plexId: t.dataset.id } : { svcId: t.dataset.id });
    else if (side === "p") await api(tdApi("/playlists"), { ids: ids(st.playlists, to === "copy" ? t.dataset.id : null, t.dataset.id), machineId: t.dataset.machine || st.machineId, nightly: st.nightly });
    else await api(tdApi("/from/playlists"), { ids: ids(st.down?.playlists, to === "back" ? t.dataset.id : null, t.dataset.id), nightly: st.down?.nightly ?? true });
    toast(to === "off" ? `“${name}” isn't synced now (it stays as it is${from === "both" ? " on both sides" : ""})`
      : to === "both" ? `“${name}” syncs both ways now` : to === "copy" ? `“${name}” is copied to ${N} from the next sync` : `“${name}” is copied to Plex from the next sync`);
    bwExtAgain();
    await tdRefresh();
  } catch (e) { t.value = from; t.disabled = false; toast(e.message, 8000); }
}

// ---- a sync into someone else's playlist, from before the owner's rule (2026-12-20): paused by the server
// (direction.paused), nothing written to either side, until it's switched to come out of Plex or turned off
function tdPausedBox(p) {
  const N = sv().name;
  return `<p class="notice">${esc(p.why)}.</p><div class="td-row">
    ${p.shared ? `<button type="button" id="tdPausedCopy" class="primary">Switch To Plex → ${esc(N)}</button>` : ""}
    <button type="button" id="tdPausedOff">Turn Off</button></div>`;
}
// asked first, with what it would change read now (direction.py preview: only reads). mode: how it synced ("both", id the
// link; "back", id the service's playlist). The answer {} or null (no), as plsync.js plsAsk's
async function tdPausedAsk(k, mode, id, name, to, ok) {
  const N = SVC[k].name;
  if (to === "off") {
    const yes = await dialog("Turn Off This Sync?", `<p>“${esc(name)}” stops syncing with ${esc(N)}. The ${esc(N)} playlist and the Plex one both stay as they are.</p>`, { ok: ok || "Turn Off" });
    return yes ? { merge: false, syncFirst: false } : null;
  }
  let pv = null;
  try { toast(`Reading “${name}” in Plex and on ${N}…`); pv = await api(`/api/${k}/direction/preview`, { mode, id }); $("#toast").hidden = true; }
  catch (e) {
    // (one never synced isn't on both sides: nothing on the service to change)
    if (!(mode === "both" && e.status === 400)) { toast(e.message, 8000); return null; }
  }
  const list = (l) => !l?.count ? "" : `<details><summary>${plural(l.count, "song")}</summary>
    <ul class="small" style="max-height:12em;overflow:auto;margin:4px 0;padding-left:1.2em">${l.songs.map((x) => `<li>${esc(x.title || "(no title)")}${x.artist ? ` <span class="muted">— ${esc(x.artist)}</span>` : ""}</li>`).join("")}
    ${l.count > l.songs.length ? `<li class="muted">…and ${l.count - l.songs.length} more</li>` : ""}</ul></details>`;
  const yes = await dialog("Switch To Plex → " + N + "?", `<p>“${esc(name)}” is copied from Plex to your ${esc(N)} from now on. The Plex playlist is never changed by it${pv ? `, and it's the same ${esc(N)} playlist: nothing is made again` : ""}.</p>
    ${!pv ? `<p class="small">A copy is made on ${esc(N)} at the next sync.</p>`
      : `${pv.on.count ? `<p class="small"><b>Go onto ${esc(N)}</b> at the next sync: ${plural(pv.on.count, "song")}.</p>${list(pv.on)}` : ""}
    ${pv.off.count ? `<p class="small"><b>Come off ${esc(N)}</b> at the next sync, as they aren't in the Plex playlist (or can't be matched to it):${pv.off.count >= pv.limit
      ? ` <span class="warn">that's at least your hold-back (${plural(pv.limit, "song")}), so that sync holds back until you press Sync Anyway on the playlist's page.</span>` : ""}</p>${list(pv.off)}` : `<p class="small">Nothing comes off ${esc(N)}.</p>`}
    ${pv.unknown ? `<p class="small muted">${plural(pv.unknown, "song")} in Plex ${pv.unknown === 1 ? "hasn't" : "haven't"} been looked up on ${esc(N)} yet: the first sync does it.</p>` : ""}`}`, { ok: ok || "Switch" });
  return yes ? { merge: false, syncFirst: false } : null;
}
// true once it's done; false: they said no
async function tdPausedChange(k, mode, id, name, to) {
  if (!(await tdPausedAsk(k, mode, id, name, to))) return false;
  const st = S.td.st, N = SVC[k].name;
  if (mode === "both") await api(`/api/${k}/both/unlink`, { id, then: to === "off" ? null : "copy" });
  else if (to === "off") await api(`/api/${k}/from/playlists`, { ids: (st.down?.playlists || []).filter((x) => String(x) !== String(id)), nightly: st.down?.nightly ?? true });
  else await api(`/api/${k}/direction`, { mode: "back", id, merge: false, machineId: st.machineId });
  toast(to === "off" ? `“${name}” isn't synced now (both playlists stay as they are)` : `“${name}” is copied to ${N} from the next sync`);
  bwExtAgain();
  await tdRefresh();
  return true;
}

// the side a playlist counts as coming from (its ties, if it ever syncs both ways): theirs to choose, the master by default
function tdOriginPick(master, now) {
  const N = sv().name, pick = now === "plex" || now === "service" ? now : master;
  const opt = (v) => `<option value="${v}" ${v === pick ? "selected" : ""}>${v === "plex" ? "Plex" : esc(N)}${v === master ? " (the master from now on)" : ""}</option>`;
  return `<p class="small" style="margin:10px 0 0"><label for="tdOrigin">It came from</label>
    <select id="tdOrigin">${opt(master)}${opt(master === "plex" ? "service" : "plex")}</select></p>
    <p class="muted small">If it ever syncs both ways, the side it came from wins when both sides change its order or name.</p>`;
}

// (2026-11-25) a one-way sync turned round: To Plex on one copied to the service, or To the service on one brought
// back into Plex. What it would do is read first (direction.py preview) and shown, with the merge first ticked.
async function tdTurn(t, from, to, name) {
  const N = sv().name, st = S.td.st;
  const src = to === "back" ? N : "Plex", dst = to === "back" ? "Plex" : N;
  t.disabled = true;
  let pv;
  try {
    toast(`Reading “${name}” in Plex and on ${N}…`);
    pv = await api(tdApi("/direction/preview"), { mode: from, id: t.dataset.id });
  } catch (e) { t.value = from; t.disabled = false; toast(e.message, 8000); return; }
  const list = (l) => !l.count ? "" : `<details><summary>${plural(l.count, "song")}</summary>
    <ul class="small" style="max-height:12em;overflow:auto;margin:4px 0;padding-left:1.2em">${l.songs.map((x) => `<li>${esc(x.title || "(no title)")}${x.artist ? ` <span class="muted">— ${esc(x.artist)}</span>` : ""}</li>`).join("")}
    ${l.count > l.songs.length ? `<li class="muted">…and ${l.count - l.songs.length} more</li>` : ""}</ul></details>`;
  const off = (l) => l.count ? `<p class="small"><b>Come off ${esc(dst)}</b> at the next sync:${l.count >= pv.limit
    ? ` <span class="warn">that's at least your hold-back (${plural(pv.limit, "song")}), so that sync holds back until you press Sync Anyway on the playlist's page.</span>` : ""}</p>${list(l)}`
    : `<p class="small">Nothing comes off ${esc(dst)}.</p>`;
  const on = pv.on.count ? `<p class="small"><b>Go onto ${esc(dst)}</b> at the next sync: ${plural(pv.on.count, "song")}.</p>` : "";
  const stuck = to === "back" && pv.stuck.count ? `<p class="small">${plural(pv.stuck.count, "song")} on ${esc(N)} aren't surely in your library: they stay on ${esc(N)} and are listed on the playlist's page to choose${bkCanGet() ? " or download" : ""}, as in any copy into Plex.</p>${list(pv.stuck)}` : "";
  // (songs in Plex never looked up on the service: by the merge first, turned round to Plex; by the first sync, turned
  // round to the service)
  const unknown = !pv.unknown ? "" : to === "back"
    ? `<p class="small muted">${plural(pv.unknown, "song")} only in Plex haven't been looked up on ${esc(N)} yet: the merge looks them up first, and any it can't find come off Plex at the next sync (not counted above). Without the merge, they come off.</p>`
    : `<p class="small muted">${plural(pv.unknown, "song")} in Plex haven't been looked up on ${esc(N)} yet: the first sync does it, and any it can't find aren't on the ${esc(N)} copy.</p>`;
  const html = `<p>“${esc(name)}” is copied from ${esc(src)} to ${esc(dst)} from now on: ${esc(src)} is the master, in place of ${esc(dst)}. The same two playlists: nothing is made again.</p>
    <label class="td-check" style="margin:10px 0 6px"><input type="checkbox" id="tdMerge" checked> Merge first: sync both ways once, so each side gets the other's songs, then one way</label>
    <div id="tdWithMerge">
      ${pv.merge.toSource.count ? `<p class="small"><b>Go onto ${esc(src)} first</b> (only on ${esc(dst)} now): ${plural(pv.merge.toSource.count, "song")}.</p>${list(pv.merge.toSource)}` : ""}
      ${on}${off(pv.merge.off)}
      ${pv.merge.off.count ? `<p class="muted small">Those can't be found ${to === "back" ? `on ${esc(N)}` : "in your library"}, so the ${esc(dst)} copy won't have them.</p>` : ""}
    </div>
    <div id="tdNoMerge" hidden>${on}${off(pv.off)}</div>
    ${stuck}${unknown}
    ${tdOriginPick(pv.origin)}`;
  const answer = await dialog("Turn It Round?", html, { ok: "Change", onOpen: (body) => {
    const box = body.querySelector("#tdMerge");
    box?.addEventListener("change", () => { body.querySelector("#tdWithMerge").hidden = !box.checked; body.querySelector("#tdNoMerge").hidden = box.checked; });
  } });
  if (!answer) { t.value = from; t.disabled = false; return; }
  const merge = !!answer.querySelector("#tdMerge")?.checked;
  try {
    await api(tdApi("/direction"), { mode: from, id: t.dataset.id, merge, origin: answer.querySelector("#tdOrigin")?.value, machineId: st.machineId });
    toast(merge ? `Merging “${name}” both ways once, then it's copied from ${src} to ${dst}` : `“${name}” is copied from ${src} to ${dst} from the next sync`);
    bwExtAgain();
    await tdRefresh();
  } catch (e) { t.value = from; t.disabled = false; toast(e.message, 8000); }
}

// a link's songs only on the service that the library hasn't got (✗), to download
const bwGet = (L) => bkCanGet() ? (L.svcOnly || []).filter((s) => s.why === "none" && bkGetOk(s.sid)) : [];

// (as bkFoundHtml, with this page's Download buttons)
const bwFoundHtml = (f, sid) => bkFoundHtml(f, 0).replaceAll('class="bk-tget" data-i="0"', `class="bw-tget" data-sid="${esc(sid)}"`);

async function bwAgain(note) {
  const st = await api(tdApi());
  if (!S.td) return;
  S.td.st = st;
  if (note) toast(note);
  if (bwLid()) bwPage();
  tdWatch();
}

$("#tdPage").addEventListener("click", async (ev) => {
  const el = ev.target.closest("button");
  if (!el || !S.td?.st?.both) return;
  const go = async (fn) => { el.disabled = true; try { await fn(); } catch (e) { el.disabled = false; toast(e.message, 8000); } };
  const lid = bwLid();
  if (el.id === "tdPausedCopy" || el.id === "tdPausedOff") return go(async () => {
    const mode = lid ? "both" : "back", id = lid || bkSid(), name = lid ? S.td.st.both.links[lid]?.name : S.td.back?.name;
    if (await tdPausedChange(sv().key, mode, id, name || "It", el.id === "tdPausedOff" ? "off" : "copy")) $("#tdHome")?.click();
    else el.disabled = false;
  });
  if (el.classList.contains("bw-chip")) { S.td.bwFilter = el.dataset.f; return bwPage(); }
  if (el.id === "bwRefresh") { const L = S.td.st.both.links[lid]; if (L) bwSongsLoad(lid, L.at, true); return; }
  if (el.id === "bwGuard" || el.id === "bwGuardReset") return go(async () => {
    const [ds, dn] = S.td.st.both.guardDefault || [33, 10];
    const share = el.id === "bwGuard" ? Number($("#bwShare").value) : ds, songs = el.id === "bwGuard" ? Number($("#bwSongs").value) : dn;
    if (!Number.isInteger(share) || !Number.isInteger(songs)) throw new Error("Whole numbers, please");
    S.td.st.both = await api(tdApi("/both/guard"), { share, songs });
    toast(`Held back when a side loses ${share}% of a playlist or ${plural(songs, "song")}, whichever is fewer`);
    tidalRender();
  });
  // (2026-11-21) every service's Sync Now at once: each runs its three ways in turn; one not signed in, or
  // with nothing set to sync, is said and the rest still go
  if (el.id === "tdSyncEvery") return go(async () => {
    const started = [], skipped = [];
    for (const k of svcKeys()) {
      try { await api(`/api/${k}/syncall`, {}); started.push(SVC[k].name); }
      catch (e) {
        // (not signed in to it comes back as a 400 too - 401 is the page's Plex sign-in - so told by its words)
        skipped.push(`${SVC[k].name} ${[401, 403].includes(e.status) || /sign in/i.test(e.message) ? "isn't signed in" : e.status === 400 ? "has nothing set to sync"
          : e.status === 409 ? "is syncing already" : `didn't start (${e.message})`}`);
      }
    }
    toast((started.length ? `Syncing ${started.join(", ")}` : "Nothing started") + (skipped.length ? `. ${skipped.join("; ")}.` : ""), 8000);
    if (!S.td) return;
    S.td.st = await api(tdApi());
    if ($("#tdAllProg")) $("#tdAllProg").innerHTML = tdAllProgress(S.td.st);
    tdWatch();
  });
  if (el.id === "tdSyncAll") return go(async () => {
    await api(tdApi("/syncall"), {});
    S.td.st = await api(tdApi());
    if ($("#tdAllProg")) $("#tdAllProg").innerHTML = tdAllProgress(S.td.st);
    tdWatch();
  });
  if (el.id === "bwSync") return go(async () => { await api(tdApi("/both/sync"), {}); await bwAgain("Syncing…"); });
  if (el.id === "bwNew") {
    const N = sv().name;
    let made = null;
    const body = await dialog("New Playlist In Both", `<p class="muted small">Made empty in Plex and on ${esc(N)}, then kept as one.</p>
      <input id="bwNewName" maxlength="200" placeholder="Playlist name" aria-label="New playlist name" autocomplete="off" style="width:100%">`,
      { ok: "Make It", onOpen: (b) => setTimeout(() => b.querySelector("#bwNewName")?.focus(), 50),
        // (made with the window open: a failure is said there, the name as typed - 23 Dec 2026)
        check: async (b) => {
          const n = b.querySelector("#bwNewName").value.trim();
          if (!n) return "Give the new playlist a name.";
          try { made = await api(tdApi("/both/new"), { name: n }); } catch (e) { return e.message; }
        } });
    const name = body?.querySelector("#bwNewName")?.value.trim();
    if (!body || !made) return;
    const r = made;
    return go(async () => {
      S.playlists = await api("/api/playlists");      // (the new Plex one, in the list)
      if (typeof renderPlaylists === "function") renderPlaylists();
      toast(`“${name}” made in Plex and on ${N}: add songs on either side`);
      openTidalSongs(`both:${r.id}`);
    });
  }
  if (el.id === "tdBoth" || el.id === "bkBoth") return go(async () => {
    const r = await api(tdApi("/both/link"), el.id === "tdBoth" ? { plexId: S.tdPid } : { svcId: bkSid() });
    openTidalSongs(`both:${r.id}`);
  });
  if (!lid) return;
  if (el.id === "bwSyncOne" || el.id === "bwForce") return go(async () => {
    // (Sync Anyway: with the hold as it's shown here, so that and no more is let through, 2026-11-21)
    const force = el.id === "bwForce";
    await api(tdApi("/both/sync"), { ids: [lid], force, held: force ? S.td.st.both?.links[lid]?.held || null : null });
    await bwAgain("Syncing…");
  });
  if (el.id === "bwUnlink") {
    const L = S.td.st.both.links[lid];
    if (!(await dialog("Stop Syncing Both Ways?", `<p>“${esc(L.name || "")}” stays in Plex and on ${esc(sv().name)} as it is now, but neither is kept in step with the other any more.</p>`, { ok: "Stop" }))) return;
    return go(async () => { await api(tdApi("/both/unlink"), { id: lid }); S.tdPid = null; tidalRender(); });
  }
  if (el.classList.contains("bw-use")) return go(async () => {
    if (el.dataset.side === "p") await api(tdApi("/choose"), { ratingKey: el.dataset.key, id: el.dataset.pick });
    else await api(tdApi("/from/choose"), { id: el.dataset.key, ratingKey: el.dataset.pick });
    try { await api(tdApi("/both/sync"), { ids: [lid] }); } catch (e) { toast(e.message, 8000); }
    await bwAgain("Saved: it goes across now");
  });
  const one = (sid) => (S.td.st.both.links[lid]?.svcOnly || []).find((x) => x.sid === sid);
  const here = () => !!S.td && bwLid() === lid;      // (after an await: still on this playlist's page?)
  if (el.classList.contains("bw-find")) return go(async () => {
    const s = one(el.dataset.sid);
    if (!s) return bwPage();                        // (gone from the list since: the page as it is now)
    BK_FOUND[s.sid] = { searching: true }; bwPage();
    await bkFindOne({ ...s, id: s.sid });
    if (here()) bwPage();
  });
  if (el.id === "bwGetAll") return go(async () => {
    const L = S.td.st.both.links[lid];
    if (!L) return bwPage();
    if (await bkGetMissing(el, "both", lid, bwGet(L).map((s) => s.sid))) await bwAgain();
  });
  if (el.classList.contains("bw-get")) return go(async () => {
    const s = one(el.dataset.sid);
    if (!s) return bwPage();
    await bkGetMissing(el, "both", lid, [s.sid]);
    await bwAgain();
  });
  if (el.classList.contains("bw-tget")) return go(async () => {
    const s = one(el.dataset.sid);
    if (!s) return bwPage();
    const tid = el.classList.contains("bw-tget") ? el.dataset.tid : s.sid;
    const r = await api("/api/tidarr/download", { items: [{ kind: "track", id: tid }] });
    for (const [id, x] of Object.entries(r.states || {})) if (x) S.tdr[id] = x;
    await api(tdApi("/both/waiting"), { id: lid });
    if (BK_FOUND[s.sid]) BK_FOUND[s.sid].queued = true;
    toast(`“${s.title}” ${r.queued ? "queued in Tidarr" : r.repeats?.length ? "was downloaded before" : "is already in Tidarr's queue"}: it goes in Plex once it's in your library.`, 8000);
    if (here()) bwPage();
  });
});
$("#tdPage").addEventListener("change", async (ev) => {
  const t = ev.target;
  if (t.matches("select.td-mode")) return tdModeChange(t);
  if (t.id === "tdNightlyAll") {                     // (all three ways' nightly sync at once)
    const on = t.checked, st = S.td.st;
    try {
      await api(tdApi("/playlists"), { ids: st.playlists || [], machineId: st.machineId, nightly: on });
      if (st.down) await api(tdApi("/from/playlists"), { ids: st.down.playlists || [], nightly: on });
      if (st.both) await api(tdApi("/both/nightly"), { nightly: on });
      toast(on ? "Synced every night" : "Not synced every night: only when you press Sync Now");
      await tdRefresh();
    } catch (e) { t.checked = !on; toast(e.message, 8000); }
    return;
  }
  if (t.closest(".bw-tick")) {
    const N = sv().name;
    if (t.dataset.lid) {                              // (unticked: stop syncing it, asked first)
      const L = S.td.st.both?.links[t.dataset.lid];
      if (!L || !(await dialog("Stop Syncing Both Ways?", `<p>“${esc(L.name || "")}” stays in Plex and on ${esc(N)} as it is now, but neither is kept in step with the other any more.</p>`, { ok: "Stop" }))) {
        t.checked = true; return;
      }
      t.disabled = true;
      try { await api(tdApi("/both/unlink"), { id: t.dataset.lid }); toast(`“${L.name || ""}” no longer syncs both ways`); bwExtAgain(); await tdRefresh(); }
      catch (e) { t.disabled = false; t.checked = true; toast(e.message, 8000); }
      return;
    }
    if (!t.checked) return;
    t.disabled = true;
    const name = t.closest("li")?.querySelector(".td-name")?.firstChild?.textContent.trim() || "It";
    try {
      await api(tdApi("/both/link"), t.dataset.plex ? { plexId: t.dataset.plex } : { svcId: t.dataset.svc });
      toast(`“${name}” syncs both ways now`);
      bwExtAgain();
      await tdRefresh();
    } catch (e) { t.disabled = false; t.checked = false; toast(e.message, 8000); }
    return;
  }
  if (ev.target.id === "bwWins") {
    const lid = (S.tdPid || "").startsWith("both:") ? S.tdPid.slice(5) : null, was = S.td.st.both.links[lid]?.wins || "";
    try {
      S.td.st.both = await api(tdApi("/both/wins"), { id: lid, wins: ev.target.value || null });
      toast(`${ev.target.selectedOptions[0].textContent.replace(/ \(.*/, "")} when both change it`);
    } catch (e) { ev.target.value = was; toast(e.message, 8000); }
    return;
  }
  if (ev.target.id !== "bwNightly") return;
  try { S.td.st.both = await api(tdApi("/both/nightly"), { nightly: ev.target.checked }); }
  catch (e) { ev.target.checked = !ev.target.checked; toast(e.message, 8000); }
});

// ---------------------------------------------------------------- Find Missing Songs (findmissing.py, 2026-12-18)
// Per playlist synced into Plex (brought back, "from:<id>", or both ways, "both:<id>"): after each sync, the songs your
// library hasn't got (✗) are looked for on Tidal or YouTube Music. Only the playlist's own songs from its own service
// (a Tidal playlist's with Tidarr, a YouTube Music playlist's with yt-dlp) download by themselves (the user's rule,
// 18 Dec 2026); a sure match on another service (every Spotify song) is offered with Download, and goes nowhere until
// pressed. They go in the playlist, in their places, once Plex has them. Only for those allowed to download
// (Settings › People): the choices offered are the ones the server says this person may use.
const FM_SOURCES = { "tidal-ytm": "Tidal, Then YouTube Music", tidal: "Tidal (Tidarr)", ytm: "YouTube Music (yt-dlp)" };
const FM_RESULT = { queued: "On its way", notfound: "Not found", unsure: "Only maybe found: left for you", inlibrary: "Found, and your library has that version under other tags: choose it in the list",
  before: "Downloaded before: left out", deleted: "Deleted from the library: not downloaded again by itself", error: "Couldn't look this time: looked for again at the next sync", found: "Found" };
const fmAs = (t) => t ? `${esc(t.title || "")} · ${esc(t.artist || "")}${t.album ? ` · ${esc(t.album)}` : ""}${t.duration ? ` · ${fmtDur(t.duration)}` : ""}` : "";
const FM_ON = { tidal: "Tidal", ytm: "YouTube Music" };
function fmRunHtml(r) {
  if (!r?.at) return `<span class="muted">Not looked yet: it looks after the playlist's next sync, or press Find Now.</span>`;
  const on = Object.entries(r.found_on || {}).map(([k, n]) => `${n} on ${FM_ON[k] || k}`).join(", ");
  const found = (r.songs || []).filter((s) => s.result === "found");
  const bits = [r.found ? `${r.found} found${on ? ` (${on})` : ""}, waiting for you to press Download` : "", r.queued ? `${r.queued} sent to download` : "",
    r.already ? `${r.already} already downloading` : "", r.onTheWay ? `${r.onTheWay} on the way` : "",
    r.addedAll ? `${r.addedAll} downloaded and added so far` : "", r.notFound ? `${r.notFound} not found` : "",
    r.unsure ? `${r.unsure} only maybe found (left for you)` : "", r.inLibrary ? `${r.inLibrary} in your library under other tags` : "",
    r.deleted ? `${r.deleted} deleted from the library (left alone)` : "",
    r.left ? `${r.left} more at the next sync` : ""].filter(Boolean);
  const list = (r.songs || []).length ? `<details class="small"><summary>Songs Looked For (${r.songs.length})</summary><ul class="small" style="margin:4px 0 0 18px;padding:0">${
    r.songs.map((s) => `<li>${esc(s.title)} <span class="muted">${esc(s.artist || "")} · ${esc(FM_RESULT[s.result] || s.result)}${s.src && ["queued", "found"].includes(s.result) ? ` (${FM_ON[s.src] || s.src})` : ""}</span>${
      s.result === "found" ? `<div class="td-row" style="gap:6px;flex-wrap:wrap;margin:2px 0 4px"><span class="muted">as ${fmAs(s.as)}</span> <button type="button" class="fm-get" data-sid="${esc(s.sid)}" title="Download this version with ${s.src === "tidal" ? "Tidarr" : "yt-dlp"}: check it's the same song first">Download</button></div>` : ""}</li>`).join("")}</ul></details>` : "";
  const all = found.length > 1 ? `<button type="button" class="fm-getall" title="Download every song found, each as listed under Songs Looked For">Download All Found (${found.length})</button>` : "";
  return (r.error ? `<span class="warn">${esc(r.error)}</span><br>` : "") +
    `<span class="muted">Looked ${tidalWhen(r.at)}${bits.length ? ": " + bits.join(" · ") : ": nothing missing to look for"}</span>${all ? `<div class="td-row" style="margin-top:4px">${all}</div>` : ""}${list}`;
}
function fmBox(key) {
  const f = S.td?.st?.find;
  if (!f || noServer()) return "";
  const cur = f.settings?.[key] || "";
  const choices = f.choices || [];
  if (!choices.length && !cur) return "";          // (not allowed to download: nothing offered)
  const opts = ["", ...new Set([...choices, ...(cur ? [cur] : [])])];
  const running = f.running;
  return `<div class="td-find" data-key="${esc(key)}" style="margin:8px 0">
    <div class="td-row" style="gap:6px;flex-wrap:wrap"><label for="fmSource" class="small">Find Missing Songs</label>
      <select id="fmSource" aria-label="Find missing songs on" title="After each sync, look for the songs your library hasn't got (✗). Only this playlist's own songs from its own service download by themselves; a song found on another service is listed for you to Download. They go in the playlist, in their places, once Plex has them. Songs to review are never looked for">
        ${opts.map((o) => `<option value="${o}" ${o === cur ? "selected" : ""}>${o ? esc(FM_SOURCES[o]) + (!choices.includes(o) ? " (not allowed now)" : "") : "Off"}</option>`).join("")}
      </select>
      ${cur ? `<button type="button" id="fmNow" ${running ? "disabled" : ""}>${running ? "Finding…" : "Find Now"}</button>` : ""}
    </div>
    ${cur ? `<div class="small">${fmRunHtml(f.runs?.[key])}</div>` : ""}</div>`;
}
const fmRedraw = () => (S.tdPid || "").startsWith("both:") ? bwPage() : bkSid() && S.td?.back ? bkList() : null;
async function fmWatch(key) {
  // (while it looks: asked every few seconds, then the page drawn again with what it found)
  for (let i = 0; i < 200; i++) {
    await new Promise((ok) => setTimeout(ok, 3000));
    if (!S.td || !document.querySelector(`.td-find[data-key="${CSS.escape(key)}"]`)) return;
    try { S.td.st.find = await api(tdApi("/find")); } catch { return; }
    if (!S.td.st.find.running) break;
  }
  if (key.startsWith("from:") && bkSid() === key.slice(5)) return bkAgain();
  if (key.startsWith("both:") && typeof bwAgain === "function" && bwLid() === key.slice(5)) return bwAgain();
  fmRedraw();
}
$("#tdPage").addEventListener("change", async (ev) => {
  const el = ev.target;
  if (el.id !== "fmSource") return;
  const key = el.closest(".td-find")?.dataset.key, was = S.td?.st?.find?.settings?.[key] || "";
  if (!key) return;
  try {
    S.td.st.find = await api(tdApi("/find"), { key, source: el.value || null });
    toast(el.value ? `Missing songs are looked for on ${FM_SOURCES[el.value].replace(/ \(.*/, "")} after each sync` : "Missing songs aren't looked for any more");
    fmRedraw();
  } catch (e) { el.value = was; toast(e.message, 8000); }
});
$("#tdPage").addEventListener("click", async (ev) => {
  const get = ev.target.closest(".fm-get, .fm-getall");
  if (get) {
    const key = get.closest(".td-find")?.dataset.key;
    const run = S.td?.st?.find?.runs?.[key];
    const sids = get.classList.contains("fm-getall") ? (run?.songs || []).filter((s) => s.result === "found").map((s) => s.sid) : [get.dataset.sid];
    if (!key || !sids.length) return;
    if (sids.length > BK_BIG && get.dataset.sure !== String(sids.length)) {     // (a big lot: pressed again, with the count)
      get.dataset.sure = String(sids.length);
      get.textContent = `Yes, Download All ${sids.length}`;
      return toast(`That's ${plural(sids.length, "song")} to download. Press again to go ahead.`, 8000);
    }
    get.disabled = true;
    try {
      const r = await api(tdApi("/find/download"), { key, songs: sids });
      S.td.st.find = r.find;
      toast(!r.queued && !r.already ? "Nothing sent: those are in your library by now, or no longer missing"
        : `${plural(r.queued + r.already, "song")} on the way${r.skipped ? ` (${r.skipped} skipped: in your library by now, or no longer missing)` : ""}. They go in the playlist, in their places, once they're in your library.`, 9000);
      fmRedraw();
    } catch (e) { get.disabled = false; toast(e.message, 8000); }
    return;
  }
  const el = ev.target.closest("#fmNow");
  if (!el) return;
  const key = el.closest(".td-find")?.dataset.key;
  el.disabled = true;
  try {
    S.td.st.find = await api(tdApi("/find/now"), { key });
    toast("Looking for the missing songs…");
    fmRedraw();
    fmWatch(key);
  } catch (e) { el.disabled = false; toast(e.message, 8000); }
});
