"use strict";
// The header's Activity: what's going on, like Plex's own. The owner sees everyone's, each
// with whose it is; everyone else sees their own (what they're playing, their read-along
// text and Tidarr downloads, downloads to this device). Music playing anywhere on the Plex
// server (StormAmp, Plexamp, Plex...) and books and Tidal songs in StormAmp, Tidal and YouTube Music syncs,
// uploads to YouTube Music, Tidarr's downloads, audiobooks' read-along text being made, a library re-read,
// Audiobookshelf's library scans (theirs, from Refresh library; the owner sees its own ones too), and downloads to this
// device. The badge counts what's going on now; finished syncs and uploads stay listed for
// 15 minutes. Asked every 15 s, every 3 s while something's going on or the panel is open,
// and not while the page is hidden.
const Act = { data: null, at: 0, timer: null, open: false, mine: (() => { try { return localStorage.getItem("ppe.actMine") === "1"; } catch { return false; } })() };

const actAgo = (t) => {
  const s = Math.max(0, Date.now() / 1000 - t);
  return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`;
};
const actBar = (value, max) => max ? `<progress max="${max}" value="${Math.min(value, max)}"></progress>` : `<progress></progress>`;
const actDownloading = (x) => ["queued", "downloading", "processing"].includes(x.state);
const actLocal = () => (typeof Offline !== "undefined" && Offline.jobs ? Offline.jobs() : []);

// what's going on now (the badge)
// (an answer missing its lists, e.g. {} when a 200 reply wasn't JSON, or an older server's: empty
// lists, so nothing below trips over it; audit 2026-11-27)
function actFix(d) {
  if (!d || typeof d !== "object") return null;
  for (const k of ["playing", "syncs", "downloads", "ytdl"]) if (!Array.isArray(d[k])) d[k] = [];
  return d;
}

function actCount(d) {
  d = actFix(d);
  if (!d) return actLocal().length;
  return d.playing.length + d.syncs.filter((s) => s.running).length
    + (d.ytmUploads ? d.ytmUploads.filter((u) => u.running).length : d.uploads?.running ? 1 : 0)
    + d.downloads.filter(actDownloading).length + (d.library ? 1 : 0) + actLocal().length + (d.readalong?.going.length || 0)
    + (d.scans || []).filter((x) => x.going).length + (d.audible?.job ? 1 : 0)
    + d.ytdl.filter((x) => ACT_YT_BUSY.includes(x.state)).length;
}

// songs Plex dropped from their playlists by itself (app.py playlistwatch.py, 4 Dec): to put back once the library has
// the same song again, or to clear; the new ones count on the button until the panel's opened
const actDrops = () => Act.data?.drops || [];
const actDropsNew = () => actDrops().filter((x) => x.new).length;
// the owner's AI helper: its model retired, about to be, or switched (aihelp.py, 27 Dec 2026), until cleared or put right
const actAi = () => Act.data?.aiNote || null;
// new releases from artists they follow, not seen yet (tidal.js Fol: Library › Following)
const actReleases = () => (typeof Fol !== "undefined" && Fol.d ? Fol.d.news.filter((x) => !x.seen) : []);

// The owner's Mine / Everyone switch (10 Dec 2026, the owner's ask; kept on this device): Mine keeps only what's theirs,
// both in the menu and in the button's count. Whose each is: "uid" (playing, syncs, uploads) or "by" (downloads,
// read-along text, scans); one with neither is the server's own, so the owner's. Playing needs "owner" itself (no uid
// there is someone on Plex who doesn't use StormAmp).
const ACT_OWNER = "owner";
const ACT_YT_BUSY = ["queued", "downloading", "tagging"];
function actView(d) {
  d = actFix(d);
  if (!d || !d.everyone || !Act.mine) return d;
  const mineBy = (x) => !x.by || x.by === ACT_OWNER, mineUid = (x) => !x.uid || x.uid === ACT_OWNER;
  const ra = d.readalong, au = d.audible;
  return { ...d, mineOnly: true,
    playing: d.playing.filter((x) => x.uid === ACT_OWNER),
    syncs: d.syncs.filter(mineUid),
    ytmUploads: d.ytmUploads ? d.ytmUploads.filter(mineUid) : d.ytmUploads,
    downloads: d.downloads.filter(mineBy),
    ytdl: d.ytdl.filter(mineBy),
    readalong: ra ? { ...ra, going: (ra.going || []).filter(mineBy), ended: (ra.ended || []).filter(mineBy) } : ra,
    scans: (d.scans || []).filter(mineBy),
    audible: au ? { ...au, job: au.job && (!au.job.uids?.length || au.job.uids.includes(ACT_OWNER)) ? au.job : null,
      recent: (au.recent || []).filter(mineUid) } : au };
}

function actRender() {
  const d = actView(Act.data), n = actCount(d), rel = actReleases().length + actDropsNew() + (actAi() ? 1 : 0), btn = $("#btnActivity");
  btn.classList.toggle("busy", n > 0);
  const badge = btn.querySelector(".act-n");
  badge.textContent = n + rel > 99 ? "99+" : n + rel;      // (the releases count too, till cleared)
  badge.hidden = !(n + rel);
  btn.title = [n ? `Activity: ${plural(n, "thing")} going on` : "Activity: nothing going on", actReleases().length && plural(actReleases().length, "new release"),
    actDropsNew() && `${plural(actDropsNew(), "song")} Plex dropped from your playlists`, actAi() && "a message about AI Helper"].filter(Boolean).join(", ");
  if (Act.open) { $("#actPanel").innerHTML = actPanel(d); actQuickFit(); }
}

// a Tidarr download's bar: how far (newer Tidarrs say: tiddl's "Total Progress"), else just busy;
// held up by Tidal's limit: when it tries again
function dlProg(x) {
  if (x.retryAt && x.retryAt > Date.now()) {
    return `<div class="muted small">Tidal asked it to wait: trying again in ${fmtDur(x.retryAt - Date.now()) || "a moment"}</div>`;
  }
  if (x.state !== "downloading" && x.state !== "processing") return "";
  if (x.state === "processing" || !x.progress) return actBar();
  const [done, of] = x.progress;
  return `<div class="act-prog">${actBar(done, of)}<span class="muted small">${Math.floor((done / of) * 100)}%</span></div>`;
}

// the kind of player (as remote.js's Play on… draws them), for Activity's device line
const DEV_IC = {
  tv: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
  phone: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/></svg>',
  web: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>',
  cast: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/><path d="M2 12a8 8 0 0 1 8 8M2 16a4 4 0 0 1 4 4"/><path d="M2 20h.01"/></svg>',
  other: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="14" r="4"/><path d="M12 6h.01"/></svg>',
};
function actPanel(d) {
  d = actFix(d);
  const sec = (title, rows) => (rows ? `<section><h4>${title}</h4>${rows}</section>` : "");
  // How long ago the server worked these out, by its own clock where it's known (remote.js keeps
  // the difference): Activity's answer is cached for a few seconds and each device polls at its own
  // moment, so counting from when this page's poll came back put two devices seconds apart.
  const srv = window.ppeRemote?.serverNow?.();
  const since = !d ? 0 : Math.max(0, (srv != null ? srv - d.at : Date.now() / 1000 - Act.at) * 1000);
  const owner = !!d?.everyone, all = owner && !d.mineOnly, who = (name) => (all && name ? esc(name) : "");   // (all: names shown)
  // (the owner's: by person, theirs first)
  const plays = !d ? [] : d.playing.slice().sort((a, b) => (a.uid === "owner" ? 0 : 1) - (b.uid === "owner" ? 0 : 1) || (a.user || "").localeCompare(b.user || ""));
  const playing = !d ? "" : plays.map((p) => {
    const at = p.state === "playing" ? p.offset + since : p.offset;
    const book = p.kind === "book", bookId = book ? p.ratingKey.replace(/^abs-\d+-/, "") : "";
    const go = book ? `data-act="book" data-iid="${esc(bookId)}" title="Open the book"`
      : /^\d+$/.test(p.ratingKey) ? `data-act="track" data-rk="${esc(p.ratingKey)}" data-album="${esc(p.albumKey)}" data-album-title="${esc(p.album)}" title="Show it in the library"` : "";
    const art = p.image ? esc(p.image) : p.albumKey ? `/api/thumb?a=${encodeURIComponent(p.albumKey)}&s=60` : "";
    // the device, on a line of its own (2026-11-16): which player it is matters most
    const here = p.playerId && p.playerId === window.ppeRemote?.mine?.();
    const dev = p.player ? `<div class="act-dev">${DEV_IC[p.playerKind] || DEV_IC[p.cast ? "cast" : ""] || DEV_IC.other}` +
      `<span class="act-dev-n">${esc(p.player)}${here ? ' <span class="act-here">(this device)</span>' : ""}</span>` +
      ((extra) => extra.length ? `<span class="act-dev-who">· ${extra.join(" · ")}</span>` : "")(
        [all && p.user ? who(p.user) : "", p.product && !(p.player || "").includes(p.product) ? esc(p.product) : ""].filter(Boolean)) + "</div>"
      : all && p.user ? `<div class="muted small">${who(p.user)}</div>` : "";
    // one of your own StormAmp players: take it over from here (the bar drives it). A Chromecast
    // only takes commands from the page casting to it, so Control shows there and nowhere else.
    const casting = p.cast && window.Cast?.connected?.();
    const mine = p.uid && p.uid === S.user?.id && p.playerId && p.playerId !== window.ppeRemote?.mine?.();
    const control = mine && (p.canControl || casting)
      ? `<span class="act-btns"><button type="button" class="ghost act-ctl" data-ctl="${casting ? "cast" : esc(p.playerId)}" title="Control ${esc(p.player)} from here">Control</button>` +
        `<button type="button" class="ghost act-ctl" data-bring="${casting ? "cast" : esc(p.playerId)}" title="Play it here instead, from the same spot (it pauses on ${esc(p.player)})">Bring Here</button></span>` : "";
    return `<div class="act-row${go ? " act-go" : ""}" ${go}>
      ${art ? `<img class="art" alt="" src="${art}">` : `<span class="art"></span>` /* (audit 18 Dec: no inline onerror=, the page's CSP never ran it: app.js's "error" listener hides a cover that didn't load, #actPanel img.art) */}
      <div class="act-main"><div class="act-t">${p.state === "paused" ? "⏸ " : ""}${esc(p.title)}</div>
        <div class="muted small">${book ? "Audiobook · " : p.kind === "tidal" ? "Tidal · " : ""}${esc(p.artist)}${p.album && !book ? ` · ${esc(p.album)}` : ""}</div>
        ${dev}
        <div class="act-prog">${actBar(at, p.duration)}<span class="muted small">${fmtDur(at) || "0:00"} / ${fmtDur(p.duration)}</span></div></div>${control}</div>`;
  }).join("") + (d.playingError ? `<div class="act-row bad small">Couldn't ask Plex: ${esc(d.playingError)}</div>` : "");
  const syncs = !d ? "" : d.syncs.map((s) => {
    const p = s.progress;
    if (s.running) {
      const counting = p?.total && p.step?.startsWith("Finding");
      return `<div class="act-row act-go" data-act="svc" data-svc="${s.svc}" title="Open ${esc(s.name)}"><div class="act-main">
        <div class="act-t">${s.find ? `Finding missing songs for ${esc(s.name)} playlists` : s.both ? `Syncing both ways with ${esc(s.name)}` : s.down ? `Bringing playlists back from ${esc(s.name)} to Plex` : `Syncing to ${esc(s.name)}`}${who(s.who) && s.uid !== "owner" ? ` <span class="muted small">· for ${who(s.who)}</span>` : ""}</div>
        <div class="muted small">${p ? `${esc(p.title || "")} (${p.index + 1} of ${p.count})${p.step ? `: ${esc(p.step)}` : ""}${counting ? ` ${p.done} / ${p.total}` : ""}` : "Starting…"}</div>
        ${counting ? actBar(p.done, p.total) : actBar()}</div></div>`;
    }
    if (s.find) {           // (Find Missing Songs, findmissing.py: what it found and sent to download)
      const bits = [s.found ? `${s.found} found for you to download` : "", s.queued ? `${s.queued} sent to download` : "", s.added ? `${s.added} downloaded and added` : "",
        s.notFound ? `${s.notFound} not found` : "", s.unsure ? `${s.unsure} only maybe found` : "", s.inLibrary ? `${s.inLibrary} in your library under other tags` : "",
        s.deleted ? `${s.deleted} deleted from the library (left alone)` : ""].filter(Boolean);
      return `<div class="act-row act-go" data-act="svc" data-svc="${s.svc}" title="Open ${esc(s.name)}"><div class="act-main">
      <div class="act-t">${s.error ? "⚠ " : "✓ "}Missing songs looked for (${esc(s.name)} → Plex) <span class="muted small">·${who(s.who) && s.uid !== "owner" ? ` for ${who(s.who)} ·` : ""} ${actAgo(s.at)}</span></div>
      <div class="small ${s.error ? "bad" : "muted"}">${plural(s.count, "playlist")}${bits.length ? `: ${bits.join(", ")}` : ": nothing new"}${s.error ? ` · ${esc(s.error)}` : ""}</div></div></div>`;
    }
    return `<div class="act-row act-go" data-act="svc" data-svc="${s.svc}" title="Open ${esc(s.name)}"><div class="act-main">
      <div class="act-t">${s.error ? "⚠ " : "✓ "}${s.both ? `${esc(s.name)} ⇄ Plex` : s.down ? `${esc(s.name)} → Plex` : esc(s.name)} sync finished <span class="muted small">·${who(s.who) && s.uid !== "owner" ? ` for ${who(s.who)} ·` : ""} ${actAgo(s.at)}</span></div>
      <div class="small ${s.error ? "bad" : "muted"}">${plural(s.count, "playlist")}${s.failed ? `, ${s.failed} failed` : ""}${s.error ? `: ${esc(s.error)}` : ""}</div></div></div>`;
  }).join("");
  // everyone's YouTube Music uploads (an older server: only the owner's, as d.uploads)
  const ups = !d ? [] : d.ytmUploads || (d.uploads ? [d.uploads] : []);
  const upWho = (u) => [u.here === false ? (all && u.uid !== "owner" ? "from their own computer" : "from your computer") : "", who(u.who) && u.uid !== "owner" ? `for ${who(u.who)}` : ""].filter(Boolean).join(" · ");
  const uploads = ups.map((u) => `<div class="act-row act-go" data-act="svc" data-svc="ytm" title="Open YouTube Music"><div class="act-main">${u.running
    ? `<div class="act-t">Uploading to YouTube Music${upWho(u) ? ` <span class="muted small">· ${upWho(u)}</span>` : ""}</div>
       <div class="muted small">${u.done < u.total ? `${u.done + 1} of ${u.total}${u.title ? `, “${esc(u.title)}”` : ""}` : esc(u.step)}${u.found ? ` · ${u.found} ready` : ""}</div>
       ${u.done < u.total ? actBar(u.done, u.total) : actBar()}`
    : `<div class="act-t">${u.errors.length ? "⚠ " : "✓ "}Uploads finished <span class="muted small">·${upWho(u) ? ` ${upWho(u)} ·` : ""} ${actAgo(u.endedAt)}</span></div>
       <div class="small ${u.errors.length ? "bad" : "muted"}">${plural(u.found, "upload")} ready and used${u.waiting ? `, ${u.waiting} still processing` : ""}${u.errors.length ? `, ${u.errors.length} failed` : ""}</div>`}
       ${u.errors.length ? `<ul class="act-errs small bad">${u.errors.slice(0, 20).map((e) => `<li>${esc(e)}</li>`).join("")}${u.errors.length > 20 ? `<li>…and ${u.errors.length - 20} more</li>` : ""}</ul>` : ""}</div></div>`).join("");
  const dls = !d ? "" : d.downloads.map((x) => `<div class="act-row"><div class="act-main">
      <div class="act-t">${esc(x.title || `Tidal ${x.type || "item"} ${x.id}`)}</div>
      <div class="muted small">${esc(x.artist || "")}${x.type === "album" ? " · album" : ""}${who(x.who) ? ` · for ${who(x.who)}` : ""}</div>
      ${dlProg(x)}</div>
      <span class="act-st s-${esc(x.state)}">${esc(x.state)}</span></div>`).join("")
    + (d.downloadsError ? `<div class="act-row bad small">Couldn't ask Tidarr: ${esc(d.downloadsError)}</div>` : "");
  // YouTube Music's songs and music videos downloading with yt-dlp (16 Dec 2026): one row each, or one for an artist's
  // videos all at once (Download All Videos: ytvideo.js) with how many of them are done
  const ytWord = { queued: "waiting", downloading: "downloading", tagging: "filing", finished: "done", failed: "failed" };
  const ytRows = !d ? "" : d.ytdl.map((x) => x.batch ? `<div class="act-row"><div class="act-main">
      <div class="act-t">${x.state === "finished" ? "✓ " : x.state === "failed" ? "⚠ " : ""}${esc(x.batch)}</div>
      <div class="muted small">${x.done + x.failed < x.total ? `${x.done + x.failed} of ${plural(x.total, "video")}${x.going ? ` · now: ${esc(x.going)}` : ""}`
        : `${plural(x.done, "video")} downloaded${x.had ? ` (${x.had} you had)` : ""}${x.failed ? `, ${x.failed} failed` : ""}`}${who(x.who) ? ` · for ${who(x.who)}` : ""}</div>
      ${x.done + x.failed < x.total ? actBar(x.done + x.failed, x.total) : ""}
      ${x.errors?.length ? `<ul class="act-errs small bad">${x.errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : ""}</div>
      <span class="act-st s-${ACT_YT_BUSY.includes(x.state) ? "downloading" : x.state === "failed" ? "error" : esc(x.state)}">${esc(ytWord[x.state] || x.state)}</span></div>`
    : `<div class="act-row"><div class="act-main">
      <div class="act-t">${esc(x.title || x.id)}</div>
      <div class="muted small">${[x.artist, x.kind === "video" ? "music video" : "song", who(x.who) && `for ${who(x.who)}`].filter(Boolean).join(" · ")}${x.note ? ` · ${esc(x.note)}` : ""}</div>
      ${x.error ? `<div class="small bad">${esc(x.error)}</div>` : x.state === "downloading" || x.state === "tagging" ? actBar() : ""}</div>
      <span class="act-st s-${x.state === "tagging" ? "downloading" : x.state === "failed" ? "error" : esc(x.state)}">${esc(ytWord[x.state] || x.state)}</span></div>`).join("");
  const local = actLocal().map((j) => `<div class="act-row"><div class="act-main">
      <div class="act-t">${esc(j.title || "Download")}</div>
      <div class="muted small">${j.waiting ? "Waiting to download" : j.away ? `Waiting for the server to come back (${j.done + j.failed} of ${j.total})` : j.done + j.failed >= j.total ? "Finishing up: covers and tidying" : `Downloading ${j.done + j.failed} of ${j.total}`}</div>
      ${j.waiting ? "" : actBar(j.done + j.failed + (j.part || 0), j.total)}</div>
      <button class="link-btn" data-dlstop="${esc(j.id)}" title="${j.waiting ? "Don't download it" : "Stop this download (what's saved stays)"}"${j.stopping ? " disabled" : ""}>${j.stopping ? "Stopping…" : "Stop"}</button></div>`).join("");
  const ra = d?.readalong, raPct = (x) => `${Math.floor(x.progress * 100)}%`;
  const reading = !ra ? "" : ra.going.map((x) => `<div class="act-row act-go" data-act="book" data-iid="${esc(x.iid)}" title="Open the book"><div class="act-main">
      <div class="act-t">${esc(x.title || "A book")}${who(x.who) ? ` <span class="muted small">· for ${who(x.who)}</span>` : ""}</div>
      <div class="muted small">${x.place === 0 ? `Making its read-along text · ${typeof RA_STAGE !== "undefined" && RA_STAGE[x.stage] ? RA_STAGE[x.stage] : raPct(x)}${x.files > 1 ? ` · file ${Math.min(x.done + 1, x.files)} of ${x.files}` : ""}`
        : `Waiting its turn (${plural(x.place, "book")} first)${x.progress ? ` · ${raPct(x)} made already` : ""}`}</div>
      ${x.place === 0 ? actBar(x.progress * 1000, 1000) : ""}</div></div>`).join("")
    + ra.ended.map((x) => `<div class="act-row act-go" data-act="book" data-iid="${esc(x.iid)}" title="Open the book"><div class="act-main">
      <div class="act-t">${x.result === "done" ? "✓ " : x.result === "failed" ? "⚠ " : ""}${esc(x.title || "A book")} <span class="muted small">·${who(x.who) ? ` for ${who(x.who)} ·` : ""} ${actAgo(x.at)}</span></div>
      <div class="small ${x.result === "failed" ? "bad" : "muted"}">${x.result === "done" ? "Read-along text made" : x.result === "stopped" ? "Read-along text stopped" : `Read-along text failed: ${esc(x.error || "")}`}</div></div></div>`).join("");
  const lib = (d?.library ? `<div class="act-row"><div class="act-main"><div class="act-t">Re-reading the library from Plex</div>${actBar()}</div></div>` : "")
    + (d?.scans || []).map((x) => {
      const by = x.by ? (who(x.who) ? `asked for by ${who(x.who)}` : all ? "" : "you asked for it") : "Audiobookshelf's own";
      const found = x.added == null ? "" : x.added > 0 ? `${plural(x.added, "new book")}` : x.added < 0 ? `${plural(-x.added, "book")} fewer` : "no new books";
      return `<div class="act-row act-go" data-act="books" title="Open Books"><div class="act-main">${x.going
        ? `<div class="act-t">Scanning ${esc(x.name)} in Audiobookshelf</div><div class="muted small">${[by, `since ${actAgo(x.start)}`].filter(Boolean).join(" · ")}</div>${actBar()}`
        : `<div class="act-t">✓ ${esc(x.name)} scanned <span class="muted small">· ${actAgo(x.end)}</span></div><div class="muted small">${[found, by].filter(Boolean).join(" · ")}</div>`}</div></div>`;
    }).join("");
  const au = d?.audible;
  const auRows = !au ? "" : (au.job ? `<div class="act-row act-go" data-act="audible" title="Open Books › Audible"><div class="act-main">
      <div class="act-t">${au.job.phase === "downloading" ? esc(au.job.title || "A book") : au.job.phase === "scanning" ? "Looking in Audible for new books" : au.job.phase === "starting" ? "Starting" : "Reading Libation's list"}${who(au.job.who) ? ` <span class="muted small">· for ${who(au.job.who)}</span>` : ""}</div>
      <div class="muted small">${au.job.phase === "downloading" ? `Downloading from Audible${au.job.of > 1 ? ` · ${au.job.n} of ${au.job.of}` : ""} · since ${actAgo(au.job.bookStarted)}` : `since ${actAgo(au.job.started)}`}</div>
      ${actBar()}</div></div>` : "")
    + au.recent.map((x) => `<div class="act-row act-go" data-act="audible" title="Open Books › Audible"><div class="act-main">
      <div class="act-t">${x.ok ? "✓ " : "⚠ "}${esc(x.title || x.asin)} <span class="muted small">·${who(x.who) ? ` for ${who(x.who)} ·` : ""} ${actAgo(x.at)}</span></div>
      <div class="small ${x.ok ? "muted" : "bad"}">${x.ok ? "Downloaded from Audible" : `Couldn't download: ${esc(x.error || "")}`}</div></div></div>`).join("")
    + (au.error && all ? `<div class="act-row bad small">Couldn't ask the Libation helper: ${esc(au.error)}</div>` : "");
  const rels = actReleases();
  // (YouTube Music's too, 2026-12-09: follows.py; opened on its own album page)
  const relRows = rels.map((x) => `<div class="act-row act-go" data-act="release" data-id="${esc(x.id)}" data-label="${esc(x.title)}"${x.src === "ytm" ? ` data-src="ytm"` : ""} title="Open it on ${x.src === "ytm" ? "YouTube Music" : "Tidal"}">
      ${x.image ? `<img class="art" alt="" src="${esc(x.src === "ytm" ? extImg("ytm", x.image) : x.image)}">` : `<span class="art"></span>` /* (as above: app.js's listener) */}
      <div class="act-main"><div class="act-t">${esc(x.title)}</div>
        <div class="muted small">${x.nowOn ? `Now on ${x.src === "ytm" ? "YouTube Music" : "Tidal"}: ${esc(x.artistName || x.artist)}` : `New from ${esc(x.artistName || x.artist)}`} · ${esc(tdrType(x.type) || "Album")}${x.src === "ytm" ? " · YouTube Music" : ""}${x.inLibrary ? " · you have it" : ""}</div></div>
      <button class="link-btn act-x" data-relclear="${esc(x.id)}" title="Clear it from here (it stays in Library › Following)" aria-label="Clear">✕</button></div>`).join("");
  const relSec = rels.length ? `<section><h4 class="act-h">New Releases <span class="muted small">artists you follow</span>` +
    `<button class="link-btn" data-relclear="" title="Clear them all from here (they stay in Library › Following)">Clear</button></h4>${relRows}</section>` : "";
  const drops = actDrops();
  const dropRows = drops.map((x) => `<div class="act-row act-drop"><div class="act-main">
      <div class="act-t">${x.new ? `<span class="tdr-new">New</span> ` : ""}${esc(x.song.title)} <span class="muted small">· ${esc(x.song.artist)}</span></div>
      <div class="muted small">Dropped from “${esc(x.playlist)}” · ${actAgo(x.at)}${x.match ? " · back in your library" : ""}</div></div>
      ${x.match ? `<button class="ghost small" data-dropback="${esc(x.id)}" title="Put the library's copy back where it was in “${esc(x.playlist)}”">Put Back</button>` : ""}
      <button class="link-btn act-x" data-dropclear="${esc(x.id)}" title="Clear it from here" aria-label="Clear">✕</button></div>`).join("");
  const dropSec = drops.length ? `<section><h4 class="act-h">Dropped by Plex <span class="muted small">gone from your library</span>` +
    `<button class="link-btn" data-dropclear="" title="Clear them all from here">Clear</button></h4>${dropRows}</section>` : "";
  const ai = owner && actAi();
  const aiSec = ai ? `<section><h4 class="act-h">AI Helper</h4><div class="act-row"><div class="act-main"><div>${esc(ai.text)}.</div></div>
      <button class="ghost small" data-aiopen="1">Open AI Helper</button>
      <button class="link-btn act-x" data-aiclear="1" title="Clear it from here" aria-label="Clear">✕</button></div></section>` : "";
  const body = aiSec + dropSec + relSec + sec("Playing now", playing) + sec("Syncs", syncs) + sec("Uploads", uploads) + sec("Tidarr downloads", dls) + sec("YouTube Music downloads", ytRows) + sec("Audible downloads", auRows) + sec("Read-along text", reading)
    + sec("Downloads to this device", local) + sec("Library", lib);
  const whose = !d ? `<span class="muted small">Asking…</span>`
    : owner ? `<span class="seg act-seg" role="group" aria-label="Whose to show"><button type="button" data-actmine="1" class="${d.mineOnly ? "on" : ""}" aria-pressed="${!!d.mineOnly}">Mine</button>`
      + `<button type="button" data-actmine="0" class="${d.mineOnly ? "" : "on"}" aria-pressed="${!d.mineOnly}">Everyone</button></span>`
    : `<span class="muted small">Yours</span>`;
  return actQuick() + `<div class="act-head"><b>Activity</b>${whose}</div>`
    + (body || `<p class="muted act-none">Nothing going on${d && !all ? " for you" : ""}.</p>`);
}

async function actPoll() {
  clearTimeout(Act.timer);
  if (!(S.server || S.user) || noServer()) { Act.data = null; actRender(); return; }   // (signed in: the owner or anyone)
  if (!document.hidden) {
    try {
      Act.data = actFix(await api("/api/activity"));
      Act.at = Date.now() / 1000;
      actDropsTell();
      actAiTell();
      if (typeof MV !== "undefined") MV.changed(Act.data?.videosChanged);   // (sooner than /api/status says it)
    } catch { /* (shown as it was; tried again shortly) */ }
    try { actRender(); } catch (e) { console.warn("Activity couldn't draw", e); }   // (never so that it stops asking)
  }
  Act.timer = setTimeout(actPoll, Act.open || actCount(Act.data) ? 3000 : 15000);
}

// new songs Plex dropped: said once as the page learns of them; seen once the panel has shown them
function actDropsTell() {
  const n = actDropsNew();
  if (n && n !== Act.dropsTold && !Act.open)
    toast(n === 1 ? `Plex dropped “${actDrops().find((x) => x.new).song.title}” from a playlist` : `Plex dropped ${n} songs from your playlists`,
      12000, ["Show", () => actToggle(true)]);
  Act.dropsTold = n;
}
// AI Helper's model retired or going: said once on this device, with a button that opens the setting
function actAiTell() {
  const x = actAi();
  if (!x || Act.open) return;
  try { if (localStorage.getItem("ppe.aiTold") === x.id) return; localStorage.setItem("ppe.aiTold", x.id); } catch { return; }
  toast(`${x.text}.`, 15000, ["Open AI Helper", () => window.StormPicsUI?.aiDialog()]);
}
function actDropsSeen() {
  if (!actDropsNew()) return;
  api("/api/drops/seen", {}).then((r) => { if (Act.data) Act.data.drops = r.drops; Act.dropsTold = 0; }).catch(() => {});
}

// Quick Settings, the menu's top section (10 Dec 2026, the owner's asks), Activity under it. The header keeps Activity
// and Settings, and the favourite (Play <its name>), Identify Song (What's This Song?, recognise.js) and Party are here instead, on every screen (style.css hides their
// header buttons); each is the header's own button, pressed: one place for what it does. The owner's
// Dashboard is here on every screen (as Settings › Dashboard › Open).
// Phones have Settings here as well (10 Dec 2026), so their header is just the search and Activity.
// (Rip CD, 18 Dec 2026: rip.js. Only in the StormAmp app for Windows - the one that can read a CD - and only for someone
// allowed to rip (Settings › People: Rip CDs, and Rip To Library or Rip To Folder))
const ACT_RIP_IC = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3a9 9 0 0 1 9 9"/></svg>`;
const canRip = () => !!(window.StormAmpPC?.rip && S.can?.rip && !S.offline);
const ACT_DASH_IC = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15a8 8 0 0 1 16 0"/><path d="M12 15l4-5"/><path d="M3 19h18"/></svg>`;
// (Switch User, 26 Dec 2026: this device came in by a Plex Home - app.js homePick, Plex's own Select User)
const ACT_SWITCH_IC = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M17 4l3 3-3 3"/><path d="M20 7h-5"/><path d="M19 14l-3 3 3 3"/><path d="M16 17h5"/></svg>`;
function actQuick() {
  const one = (id, label, on) => {
    const b = $("#" + id);
    if (!b || b.hidden) return "";
    const svg = b.querySelector("svg")?.outerHTML || "";
    return `<button type="button" class="ghost${on ? " on" : ""}" data-actq="${id}" title="${esc(b.title)}">${svg}<span>${esc(label)}</span></button>`;
  };
  const row = (one("btnFav", (typeof favTitle === "function" && favTitle()) ? `Play ${favTitle()}` : "Favourite", false)
    + one("btnRecog", "Identify Song", false)
    + one("btnParty", "Party", $("#btnParty")?.classList.contains("on")))
    + (canRip() ? `<button type="button" class="ghost" data-actrip title="Rip an audio CD in this PC's drive into your library or a folder">${ACT_RIP_IC}<span>Rip CD</span></button>` : "")
    + (S.plexHome && !S.offline ? `<button type="button" class="ghost" data-actswitch title="Be another user of your Plex Home">${ACT_SWITCH_IC}<span>Switch User</span></button>` : "")
    + (S.server ? `<button type="button" class="ghost" data-actdash title="What's playing everywhere, the server's health and the library in numbers">${ACT_DASH_IC}<span>Dashboard</span></button>` : "");
  // (phones: Settings as a little gear at the heading's right, opposite Quick Settings - its header button is hidden there)
  const gearSvg = $("#btnSettings")?.querySelector("svg")?.outerHTML || "";
  const gear = isPhone() ? `<button type="button" class="ghost icon act-gear" data-actq="btnSettings" aria-label="Settings" title="Settings">${gearSvg}</button>` : "";
  return row || gear ? `<div class="act-head act-qs-head"><b>Quick Settings</b>${gear}</div>` + (row ? `<div class="act-quick" style="--qn: ${(row.match(/<button /g) || []).length}">${row}</div>` : "") : "";
}
// (one row while every label's words fit whole; else two rows, as even as they go: a phone's own bigger text, 10 Dec)
function actQuickFit() {
  const q = $("#actPanel .act-quick");
  if (!q) return;
  const n = q.children.length;
  q.style.setProperty("--qn", n);
  const over = () => [...q.querySelectorAll("button:not([data-actq=btnFav]) span")].some((x) => x.scrollWidth > x.clientWidth + 1);
  if (n > 3 && over()) q.style.setProperty("--qn", Math.ceil(n / 2));
}

// The Dashboard (dashboard.js) and the Guide and What's New (guide.js), 2026-12-10: on phones and in the StormAmp
// apps a full-screen panel over the app, never a page of their own there - going to dashboard.html or guide.html
// left the app, and coming back opened it again from the start (the place, the queue, and a browser's or an
// iPhone's playing, lost). With a mouse, a tab of their own still. Close (or Esc, or Android's Back) ends the
// panel's updates and listeners with it. One panel at a time: opening another replaces it. The panel is a modal
// <dialog>, so it shows over Settings (itself one) when opened from there, and closing it goes back to Settings.
const Pane = { el: null, stop: null, loads: {} };
const PANES = {
  dash: { css: "/dashboard.css", js: "/dashboard.js", api: () => window.StormDash, cls: "dash-ov dashv", label: "Dashboard",
    html: () => `<div class="dh"><img src="/icons/icon-192.png" alt=""><div><h1>Dashboard</h1><div class="sub" id="dSub">StormAmp</div></div>`
      + `<span class="sp"></span><span class="sub" id="dAt"></span><button type="button" class="dclose ghost" data-paneclose>Close</button></div>`
      + `<div class="dmain" id="dMain"><p class="muted">Loading…</p></div>` },
  guide: { css: "/guide.css", js: "/guide.js", api: () => window.StormGuide, cls: "guide-ov gv", label: "StormAmp Guide",
    html: () => `<div class="gh" id="gHead"><img src="/icons/icon-192.png" alt=""><div><h1>StormAmp Guide</h1><div class="sub" id="gSub">For whoever runs StormAmp</div></div>`
      + `<button type="button" id="gToc" class="ghost small" aria-expanded="false" aria-controls="gTocNav">Contents</button>`
      + `<div class="gsearch" role="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`
      + `<input id="gQ" type="search" placeholder="Search the guide" autocomplete="off" spellcheck="false" aria-label="Search the guide" aria-controls="gRes" aria-autocomplete="list">`
      + `<kbd>/</kbd><div class="gres" id="gRes" role="listbox" hidden></div></div><span class="sp hide-s"></span>`
      + `<button type="button" class="gclose ghost small" data-paneclose>Close</button></div>`
      + `<div class="gwrap"><nav class="gtoc" id="gTocNav" aria-label="Contents"></nav><article class="gdoc" id="gDoc"><p class="muted">Loading…</p></article></div>` },
  rip: { css: "/rip.css", js: "/rip.js", api: () => window.StormRip, cls: "rip-ov ripv", label: "Rip CD",
    html: () => `<div class="rh"><span class="rh-ic">${ACT_RIP_IC}</span><div><h1>Rip CD</h1><div class="sub" id="rSub">An audio CD in this PC's drive</div></div>`
      + `<span class="sp"></span><button type="button" class="ghost" data-paneclose>Close</button></div>`
      + `<div class="rmain" id="rMain"><p class="muted">Looking for a CD…</p></div>` },
};
function paneFiles(k) {
  const P = PANES[k];
  if (Pane.loads[k]) return Pane.loads[k];
  const v = (document.querySelector('script[src*="activity.js"]')?.getAttribute("src") || "").split("?")[1] || "";
  const q = v ? "?" + v : "";
  if (!document.querySelector(`link[href^="${P.css}"]`)) {
    const l = document.createElement("link"); l.rel = "stylesheet"; l.href = P.css + q;
    // (one that didn't come is taken out, so the next open asks again: left in, it was never asked for again and the
    // panel drew without it until a reload - audit 2026-12-11)
    l.onerror = () => l.remove();
    document.head.appendChild(l);
  }
  return (Pane.loads[k] = P.api() ? Promise.resolve() : new Promise((ok, no) => {
    const sc = document.createElement("script"); sc.src = P.js + q;
    sc.onload = ok; sc.onerror = () => { Pane.loads[k] = null; sc.remove(); no(new Error("no connection")); };
    document.head.appendChild(sc);
  }));
}
async function openPane(k, opts) {
  closePane();
  const P = PANES[k];
  const el = Pane.el = document.createElement("dialog");
  el.className = "pane-ov " + P.cls;
  el.setAttribute("aria-label", P.label);
  // (full screen at once, before its stylesheet has come: not the app's usual dialog box)
  el.style.cssText = "position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;border-radius:0;background:var(--bg);color:var(--text);overflow:auto";
  el.innerHTML = P.html();
  el.querySelector("[data-paneclose]").onclick = closePane;
  el.addEventListener("cancel", (ev) => { ev.preventDefault(); if (Pane.el === el) closePane(); });   // (Esc; the guide's search box keeps its own)
  document.body.appendChild(el);
  el.showModal();
  document.body.classList.add("pane-open");
  try { await paneFiles(k); }
  catch {
    if (Pane.el === el) (el.querySelector("#dMain, #gDoc, #rMain") || el).innerHTML = `<p class="muted">Couldn't open it: no connection to StormAmp.</p>`;
    return;
  }
  if (Pane.el === el) Pane.stop = P.api().mount(el, { inApp: true, ...opts });
}
function closePane() {
  if (!Pane.el) return false;
  try { Pane.stop?.(); } catch { /* (gone with it) */ }
  try { Pane.el.close(); } catch { /* (not open) */ }
  Pane.el.remove(); Pane.el = null; Pane.stop = null;
  document.body.classList.remove("pane-open");
  return true;
}
const inAppPane = () => isTouch() || !!window.StormAmpApp;
function openDash() {
  if (!inAppPane()) { window.open("/dashboard.html", "_blank"); return; }
  openPane("dash");
}
// the Guide (doc: README.md) or another page of it, What's New being CHANGELOG.md; a link in it to another opens
// that one in the same panel
function openGuide(doc = "README.md", hash = "") {
  if (!inAppPane()) { window.open(doc === "README.md" ? "/guide.html" : "/guide.html?doc=" + encodeURIComponent(doc), "_blank"); return; }
  openPane("guide", { doc, hash, open: (d, h) => openGuide(d, h) });
}
{ const back0 = window.ppeBack; if (back0) window.ppeBack = () => closePane() || back0(); }   // (it's over everything, Settings too: it first)

function actToggle(open = !Act.open) {
  Act.open = open;
  const panel = $("#actPanel"), btn = $("#btnActivity");
  panel.hidden = !open;
  btn.setAttribute("aria-expanded", open);
  if (!open) return actDropsSeen();          // (shown: not new any more, once it's closed)
  actRender();
  if (typeof folLoad !== "undefined") folLoad().then(() => Act.open && actRender());   // (the new releases, fresh)
  // under the button, its right edge in line with the button's, and kept on screen
  const r = btn.getBoundingClientRect(), w = panel.offsetWidth;
  panel.style.top = `${r.bottom + 6}px`;
  panel.style.right = `${Math.max(8, Math.min(innerWidth - r.right, innerWidth - w - 8))}px`;
  actPoll();
}
$("#btnActivity").onclick = (ev) => { ev.stopPropagation(); actToggle(); };
document.addEventListener("pointerdown", (ev) => {
  if (Act.open && !ev.target.closest("#actPanel, #btnActivity")) actToggle(false);
});
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && Act.open) actToggle(false); });
addEventListener("resize", () => { if (Act.open) actToggle(false); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) actPoll(); });
$("#actPanel").onclick = async (ev) => {
  // (a phone's row of the header's buttons: the menu closes, then the button does what it does)
  const mine = ev.target.closest("[data-actmine]");
  if (mine) {
    ev.stopPropagation();
    Act.mine = mine.dataset.actmine === "1";
    try { localStorage.setItem("ppe.actMine", Act.mine ? "1" : "0"); } catch { /* (this visit only) */ }
    actRender();
    return;
  }
  if (ev.target.closest("[data-actrip]")) {
    ev.stopPropagation();
    actToggle(false);
    if (canRip()) openPane("rip");
    return;
  }
  if (ev.target.closest("[data-actswitch]")) {
    ev.stopPropagation();
    actToggle(false);
    homeSwitch();
    return;
  }
  if (ev.target.closest("[data-actdash]")) {
    ev.stopPropagation();
    actToggle(false);
    openDash();
    return;
  }
  const quick = ev.target.closest("[data-actq]");
  if (quick) {
    ev.stopPropagation();
    actToggle(false);
    $("#" + quick.dataset.actq)?.click();
    return;
  }
  if (ev.target.closest("[data-aiopen]")) { ev.stopPropagation(); actToggle(false); return window.StormPicsUI?.aiDialog(); }
  if (ev.target.closest("[data-aiclear]")) {
    ev.stopPropagation();
    try { await api("/api/aihelper/seen", {}); if (Act.data) Act.data.aiNote = null; } catch (e) { toast(e.message, 7000); }
    return actRender();
  }
  // a song Plex dropped: put back where it was (the library's copy of it), or cleared from here
  const back = ev.target.closest("[data-dropback]"), dclr = ev.target.closest("[data-dropclear]");
  if (back || dclr) {
    ev.stopPropagation();
    (back || dclr).disabled = true;
    // (found before asking: the 3 s poll landing mid-request took it off the list, and the toast read "undefined")
    const x = back ? actDrops().find((y) => y.id === back.dataset.dropback) : null;
    try {
      const r = back ? await api("/api/drops/putback", { id: back.dataset.dropback })
        : await api("/api/drops/clear", dclr.dataset.dropclear ? { id: dclr.dataset.dropclear } : {});
      if (back) {
        const song = x ? `“${x.song.title}”` : "The song", pl = x ? `“${x.playlist}”` : "its playlist";
        toast(r.already ? `${song} is already back in ${pl}`
          : r.verified === false ? `Put back in ${pl}, but the read-back didn't match. Please check it in the editor.`
            : `Put ${song} back in ${pl} ✓`, 6000);
        if (typeof loadPlaylists === "function") loadPlaylists().catch(() => {});
      }
      if (Act.data) Act.data.drops = r.drops;
    } catch (e) { toast(e.message, 7000); }
    actRender();
    return;
  }
  // a new release cleared (or all of them): seen, so off here and the button's number
  const clr = ev.target.closest("[data-relclear]");
  if (clr) {
    ev.stopPropagation();
    clr.disabled = true;
    try { Fol.d = await api("/api/follow/seen", clr.dataset.relclear ? { id: clr.dataset.relclear } : {}); Fol.told = folKey(Fol.d); }
    catch (e) { toast(e.message, 6000); }
    actRender(); folRowPaint();
    return;
  }
  const stop = ev.target.closest("[data-dlstop]");
  if (stop) { stop.disabled = true; stop.textContent = "Stopping…"; return Offline.cancel(stop.dataset.dlstop); }
  // Control on one of your own players: the bar drives that one from now on (not the song's page)
  const bring = ev.target.closest("[data-bring]");
  if (bring) {
    ev.stopPropagation();
    actToggle(false);
    return window.ppeRemote?.bring?.(bring.dataset.bring);
  }
  const ctl = ev.target.closest("[data-ctl]");
  if (ctl) {
    ev.stopPropagation();
    actToggle(false);
    return window.ppeRemote?.use?.(ctl.dataset.ctl);
  }
  const row = ev.target.closest(".act-go"); if (!row) return;
  actToggle(false);
  closeNowPlaying?.();
  if (row.dataset.act === "svc") return tidalDialog(row.dataset.svc);
  if (row.dataset.act === "book") return goBooks({ page: "book", id: row.dataset.iid });
  if (row.dataset.act === "books") return goBooks();
  if (row.dataset.act === "audible") return goBooks({ page: "audible" });
  if (row.dataset.act === "release") {      // (Tidal's page for it, from Following; seen now)
    api("/api/follow/seen", { id: row.dataset.id }).then((x) => { Fol.d = x; Fol.told = folKey(x); actRender(); }).catch(() => {});
    if (!(await goLibrary())) return;
    $("#brFilter").value = "";
    S.br.stack = [{ view: "artists" }, { view: "following", label: "Following" },
      { view: row.dataset.src === "ytm" ? "ytmAlbum" : "tdrAlbum", key: row.dataset.id, label: row.dataset.label }];
    return renderBrowse(0);
  }
  if (row.dataset.act === "track" && row.dataset.album) {
    if (isSvc(S.app) || S.app === "edit") await setApp("play", true);
    showInLibrary({ view: "album", key: row.dataset.album, label: row.dataset.albumTitle, focus: row.dataset.rk });
  }
};
if (typeof Offline !== "undefined") Offline.onChange(actRender);
// started once it's known who's signed in: see app.js
if (S.server || S.user) actPoll();
