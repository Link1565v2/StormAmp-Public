"use strict";
// Rip CD (18 Dec 2026): a full-screen panel over the app (activity.js PANES.rip), in the StormAmp app for Windows only -
// the one that can read a CD (window.StormAmpPC.rip; CdRip.cs) - and only for someone allowed to (S.can.rip, and
// ripLibrary / ripFolder for where to; ripcd.py checks again). The disc is found in the PC's drive, looked up on
// MusicBrainz (then gnudb; or skipped, or searched for by words), picked from and edited, then ripped: into one of Plex's music
// folders or a folder on this PC, in the format chosen, with how each track's reading went - and, with the drive's
// read offset put right, whether each track matches other people's rips on AccurateRip (AccurateRip.cs).
(() => {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
  const PREF = "ppe.rip";
  const signed = (n) => (n > 0 ? `+${n}` : String(n));
  const STATE_WORD = { waiting: "Waiting", reading: "Reading", encoding: "Making FLAC", saving: "Saving", done: "Done", failed: "Failed", cancelled: "Cancelled", skipped: "Skipped" };
  // a track read again (CdRip.Again), next to how it stands
  const AGAIN_WORD = { better: "Read Again: This One's Kept", same: "Read Again: No Better, First Kept", skipped: "Not Read Again: Skipped", cancelled: "Not Read Again: Cancelled", failed: "Couldn't Be Read Again" };

  async function call(path, body) {
    const opt = body === undefined ? { cache: "no-store" } : { method: "POST", headers: typeof postHeaders === "function" ? postHeaders() : { "Content-Type": "application/json", "X-PPE": "1" }, body: JSON.stringify(body) };
    const r = await fetch(path, { credentials: "same-origin", ...opt });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || `HTTP ${r.status}`); e.status = r.status; e.wait = d.wait || 0; throw e; }
    return d;
  }

  function mount(root) {
    const PC = window.StormAmpPC;
    const $ = (s) => root.querySelector(s);
    const main = $("#rMain");
    const can = (typeof S !== "undefined" && S.can) || {};
    let stopped = false;
    let drives = [], drive = null, info = null, found = null, pick = null, ed = null, ownedFor = "", owned = false;
    let arDisc = null, offNote = "";
    let asked = 0;              // (each look-up's number: one that's been left behind changes nothing)
    let outcome = "";           // (the disc's look-up: "found", "none", "down" (nobody could say), "skipped", "off")
    // the search for close matches, as MusicBrainz Picard has it (28 Dec 2026): {artist, album, state, list, error, open
    // (the one being fetched), on (the one in use)}. For this disc only.
    let close = null, closeAsked = 0;
    let sought = null;          // (what's typed in the search boxes: {a, b}, kept when the page is drawn again)
    // one track looked for by itself, for a mixtape or compilation nobody has listed (28 Dec 2026): {n, title, artist,
    // state, list, error, slow}, the one open
    let trk = null, trkAsked = 0;
    let own = null;             // (a cover of the person's own: {token, disc})
    // (28 Dec 2026) where this disc's been ripped to before, newest first, with its files still there: this computer's
    // folders from the app (CdRip.Ripped, 1.0.38), the library's from the server (ripcd.ripped). [] when it hasn't been
    let known = [];
    let pref = {};
    try { pref = JSON.parse(localStorage.getItem(PREF) || "{}") || {}; } catch { pref = {}; }
    const keep = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch { /* (this visit only) */ } };
    const before = window.ppeRip;

    if (!PC?.rip) { main.innerHTML = `<p class="muted">Rip CD works in the StormAmp app for Windows or Linux, on a computer with a CD drive.</p>`; return () => {}; }
    if (!can.rip) { main.innerHTML = `<p class="muted">The owner hasn't let you rip CDs.</p>`; return () => {}; }

    // (an app from 28 Dec 2026 on: Thorough reading, Skip This Track, Rip Bad Tracks Again and Past Rips)
    const canMend = typeof PC.ripAgain === "function";
    // (the panel's drawn again as the rip goes on, many times a minute: not under a button being pressed, or the press is lost)
    let held = false, later_ = null;
    const down = (e) => { held = !!e.target.closest?.("button"); };
    const up = () => { if (held) setTimeout(() => { held = false; const st = later_; later_ = null; if (st && !stopped) progress(st); }, 0); };
    root.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.ppeRip = (st) => { if (stopped) return; if (held) later_ = st; else progress(st); };
    // (audit 18 Dec: a release with no cover art. This was an inline onerror= on the picture, which the page's
    // Content-Security-Policy (script-src 'self') never runs, so a broken picture showed in place of "No cover")
    main.addEventListener("error", (ev) => {
      const img = ev.target;
      if (!(img instanceof HTMLImageElement) || !img.classList.contains("rcover")) return;
      img.replaceWith(Object.assign(document.createElement("span"), { className: "rcover none", textContent: "No cover" }));
    }, true);

    const MODES = [...(canMend ? [["thorough", "Thorough (For Damaged Discs, Slow)"]] : []), ["careful", "Careful (Reads Twice)"], ["fast", "Fast (Once, Retries Errors)"]];
    // (kept as "mode" since 28 Dec; before that, careful or not)
    const modeNow = () => (MODES.some(([k]) => k === pref.mode) ? pref.mode : pref.mode ? "careful" : pref.careful === false ? "fast" : "careful");
    const pastBtn = () => (canMend ? `<button type="button" class="ghost small" data-r="past">Past Rips</button>` : "");

    // ---- the drives, and the disc in each
    async function scan() {
      asked++;
      if (ed && $("#rArtist")) read();
      main.innerHTML = `<p class="muted">Looking for a CD…</p>`;
      let r;
      try { r = await PC.ripScan(); } catch (e) { r = { error: String(e?.message || e) }; }
      if (stopped) return;
      if (!Array.isArray(r)) { main.innerHTML = `<p class="err">${esc(r?.error || "Couldn't look at the CD drives")}</p>${again()}`; wire(); return; }
      drives = r;
      if (!drives.length) { main.innerHTML = `<p class="muted">This PC has no CD drive.</p>${again()}`; wire(); return; }
      const withDisc = drives.filter((d) => d.toc);
      drive = withDisc.find((d) => d.drive === pref.drive) || withDisc[0] || drives.find((d) => d.drive === pref.drive) || drives[0];
      if (drive.toc) start(); else noDisc();
    }
    // ---- every CD drive on this computer, with what it is and what's in it (28 Dec 2026: it was only the ones with
    // an audio CD, by letter alone)
    const inside = (d) => d.toc ? `Audio CD, ${d.tracks.filter((t) => t.audio).length} Tracks` : d.disc ? "Not an Audio CD" : "No Disc";
    const driveWord = (d) => `${d.drive}${d.model ? ` ${d.model}` : ""} · ${inside(d)}`;
    const drivePick = () => drives.length > 1
      ? `<select id="rDrive" aria-label="CD drive">${drives.map((d) => `<option value="${esc(d.drive)}"${d === drive ? " selected" : ""}>${esc(driveWord(d))}</option>`).join("")}</select>`
      : `<span class="muted">${esc(driveWord(drive))}</span>`;
    function noDisc() {
      asked++;
      main.innerHTML = `<div class="rcard rdisc"><div><b>CD Drive</b> ${drivePick()}</div>
          <span class="sp"></span>${pastBtn()}<button type="button" class="ghost small" data-r="scan">Look Again</button><button type="button" class="ghost small" data-r="eject">Eject</button></div>
        <div class="rcard"><p>${drive.disc ? `The disc in ${esc(drive.drive)} has no audio tracks to rip.` : `There's no audio CD in ${esc(drive.drive)}. Put one in, then press Look Again.`}</p></div>`;
      wire();
    }
    const again = () => `<p class="rbtns">${pastBtn()}<button type="button" class="ghost" data-r="scan">Look Again</button></p>`;

    // a disc just found in the drive: looked up, unless the person has turned that off
    async function start() {
      const d = drive;
      found = null; pick = null; outcome = "";
      close = null; closeAsked++; sought = null; trk = null; trkAsked++; ear = null;
      if (own && own.disc !== d.discid) own = null;
      arDisc = null; offNote = "";
      accurate(); offset();
      known = [];
      const n = ++asked;
      main.innerHTML = `<p class="muted">Checking whether you've ripped this CD before…</p>`;
      const got = Array.isArray(d.ripped) ? d.ripped : [];
      const lib = can.ripLibrary && d.discid ? await call(`/api/rip/ripped?discid=${encodeURIComponent(d.discid)}`).then((r) => r.places || [], () => []) : [];
      if (stopped || n !== asked) return;
      known = [...got, ...lib].sort((a, b) => (a.when < b.when ? 1 : a.when > b.when ? -1 : 0));
      if (known.length) {
        // (its names as they were last time, so nothing's looked up or typed again; ones being typed now are kept)
        if (!(ed && ed.disc_ === d.discid && !ed.ripped)) same(known[0]);
        return leave("before");
      }
      if (pref.auto !== false) return lookup();
      return leave("off");
    }

    // a disc ripped before: the page as it was then. All its tracks there: all ticked (Rip CD then asks what to do
    // with the old files); only some: just the ones that aren't
    function same(k) {
      const a = k.album || {}, was = new Map(k.tracks.map((t) => [t.n, t]));
      const audio = drive.tracks.filter((t) => t.audio), all = audio.every((t) => was.get(t.n)?.there);
      ed = { artist: a.artist || "", album: a.album || "", year: a.year || "", genre: a.genre || "", disc: a.disc || 1, discs: a.discs || 1, release: a.release || "", group: a.group || "", disc_: drive.discid,
             tracks: audio.map((t) => { const w = was.get(t.n) || {}; return { n: t.n, title: w.title || `Track ${t.n}`, artist: w.artist || "", recording: w.recording || "", on: all || !w.there, secs: t.secs }; }) };
    }
    function knownHtml() {
      if (!known.length) return "";
      const total = drive.tracks.filter((t) => t.audio).length, here = (k) => k.tracks.filter((t) => t.there).length;
      const rows = known.slice(0, 4).map((k) => `<li><b>${esc(k.album?.album)}</b> by ${esc(k.album?.artist)}: ${here(k) === total ? (total === 1 ? "its track" : `all ${total} tracks`) : `${here(k)} of ${total} tracks`}, ${esc((info?.formats || []).find((f) => f.key === k.format)?.label || k.format)}, ${esc(k.when)}`
        + `<br><span class="muted small">${k.dest === "library" ? `In the library, ${esc(k.name)}: ` : ""}${esc(k.folder)}</span></li>`).join("");
      const part = here(known[0]) < total;
      return `<div class="rcard rknown"><h2>Ripped Already</h2><ul>${rows}</ul>${known.length > 4 ? `<p class="muted small">And ${known.length - 4} more.</p>` : ""}
        <p class="muted small">${part ? "Only the tracks that aren't there yet are ticked." : "Press Rip CD to rip it again: if it's going to the same place under the same names, you're asked whether to replace the files or keep both."}${known[0].ownCover ? " It had a cover picture of your own: choose it again if you rip it again." : ""}</p></div>`;
    }

    // no look-up, or one left behind (Skip Lookup): straight to the names, those typed or found already kept
    async function leave(why) {
      const n = ++asked;
      if (!info) try { info = await call("/api/rip"); } catch { /* (FLAC alone is offered) */ }
      if (stopped || n !== asked) return;
      outcome = why;
      if (ed && ed.disc_ === drive.discid) draw(); else blank();
    }

    async function lookup() {
      const n = ++asked, d = drive;
      if (ed && $("#rArtist")) read();
      // (what's been typed or picked for this disc is kept when nothing's found, nobody answers, or it's skipped)
      const typed = ed && ed.disc_ === d.discid ? ed : null;
      draw(`<div class="rcard"><p class="rfound"><b>Looking Up…</b> <span class="muted" id="rLooking">Asking MusicBrainz about this disc.</span></p>
        <p class="rbtns"><button type="button" class="primary" data-r="skip">Skip Lookup</button></p></div>`);
      setTimeout(() => { if (n === asked && $("#rLooking")) $("#rLooking").textContent = "MusicBrainz is slow to answer: still trying, for up to a minute and a half. Skip it if you know this disc isn't there."; }, 8000);
      let f;
      try {
        const [r, i] = await Promise.all([call("/api/rip/lookup", { toc: d.toc }), info ? Promise.resolve(info) : call("/api/rip")]);
        info = i; f = r;
      } catch (e) {
        if (stopped || n !== asked) return;
        f = { releases: [], problems: [e.message] };
        if (!info) try { info = await call("/api/rip"); } catch { /* (said below) */ }
      }
      if (stopped || n !== asked) return;
      outcome = f.releases.length ? "found" : f.problems?.length ? "down" : "none";
      found = f; pick = null;
      if (outcome === "found") { if (close) close.on = ""; choose(0); } else if (typed) { ed = typed; draw(); } else blank();
    }

    // ---- close matches: releases like the words typed, closest first; one picked fills the page in. Its own part of
    // the page, filled in as it goes, so nothing typed elsewhere waits for it or is lost
    async function searchClose() {
      const artist = $("#rSA").value.trim(), album = $("#rSB").value.trim();
      if (!artist && !album) return toast2("Type an artist or an album to search for");
      const n = ++closeAsked;
      close = { artist, album, state: "asking", list: [], open: "", on: "" };
      fillClose();
      setTimeout(() => { if (n === closeAsked && close?.state === "asking") { close.slow = true; fillClose(); } }, 8000);
      try {
        const r = await call("/api/rip/search", { artist, album, tracks: drive.tracks.filter((t) => t.audio).length });
        if (stopped || n !== closeAsked) return;
        close.list = r.matches || [];
        close.state = close.list.length ? "found" : "none";
      } catch (e) {
        if (stopped || n !== closeAsked) return;
        close.state = "down"; close.error = e.message;
      }
      fillClose();
    }
    async function openClose(id) {
      const n = ++closeAsked, c = close;
      c.open = id; c.error = "";
      fillClose();
      try {
        const r = (await call("/api/rip/release", { id, toc: drive.toc })).release;
        if (stopped || n !== closeAsked) return;
        c.open = ""; c.on = id; pick = null;
        return use(r);
      } catch (e) {
        if (stopped || n !== closeAsked) return;
        c.open = ""; c.error = e.message;
      }
      fillClose();
    }
    function stopClose() {
      closeAsked++;
      if (close?.open) close.open = ""; else if (close) close.state = "skipped";
      fillClose();
    }
    // ---- one track by itself: a line under it with what to search for and what's like it; one picked names that track
    // alone. Filled in by itself too, so what's typed elsewhere stays
    const plain = (s) => (/^(unknown artist|various( artists)?|va|track \d+)?$/i.test(String(s || "").trim()) ? "" : String(s).trim());
    function openTrack(n) {
      trkAsked++;
      if (ear && !ear.all) ear.over = true;     // (one being analysed: let go)
      const was = trk?.n;
      root.querySelector(".rtrk")?.remove();
      trk = null;
      if (was === n) return;          // (pressed again: put away)
      const k = ed.tracks.findIndex((t) => t.n === n), row = $(`[data-find="${n}"]`)?.closest("tr");
      if (k < 0 || !row) return;
      trk = { n, title: plain($(`[data-title="${k}"]`).value), artist: plain($(`[data-artist="${k}"]`).value) || plain($("#rArtist").value), state: "", list: [] };
      row.insertAdjacentHTML("afterend", trkRow());
      fillTrack();
      if (canListen) analyse(trk); else if (trk.title) searchTrack(); else fillTrack();
    }
    const trkRow = () => `<tr class="rtrk"><td colspan="6"><div class="rsearch"><input id="rTT" placeholder="Title" value="${esc(trk.title)}" aria-label="Title to search for, track ${trk.n}"><input id="rTA" placeholder="Artist" value="${esc(trk.artist)}" aria-label="Artist to search for, track ${trk.n}">
      <button type="button" class="ghost small" data-r="findtrack">Search</button><button type="button" class="ghost small" data-r="closetrack">Close</button></div><div id="rTrk"></div></td></tr>`;
    async function searchTrack() {
      const t = trk;
      if (!t.title && !t.artist) return toast2("Type a title or an artist to search for");
      if (ear && !ear.all) ear.over = true;     // (searching by name instead)
      const n = ++trkAsked, secs = ed.tracks.find((x) => x.n === t.n)?.secs;
      Object.assign(t, { state: "asking", heard: false, list: [], error: "", slow: false, said: [t.title, t.artist].filter(Boolean).join(" · ") });
      fillTrack();
      setTimeout(() => { if (n === trkAsked && t.state === "asking") { t.slow = true; fillTrack(); } }, 8000);
      try {
        const r = await call("/api/rip/tracks", { title: t.title, artist: t.artist, secs });
        if (stopped || n !== trkAsked) return;
        t.list = r.matches || [];
        t.state = t.list.length ? "found" : "none";
      } catch (e) {
        if (stopped || n !== trkAsked) return;
        t.state = "down"; t.error = e.status === 404 ? "The StormAmp server needs a restart for this" : e.message;
      }
      fillTrack();
    }
    function fillTrack() {
      const x = $("#rTrk"), t = trk;
      if (!x || !t) return;
      const secs = ed.tracks.find((y) => y.n === t.n)?.secs || 0, n = t.list.length;
      const line = t.state === "hearing" ? `<b>Analysing Track ${t.n}…</b> <span class="muted">${ear?.hold ? `Shazam names about 3 songs a minute: asking again in ${ear.hold} s.` : "A few seconds are read from the disc, then named by their sound."}</span>`
        : t.state === "unheard" ? `${badge(t.failed ? "err" : "warn", t.failed ? "Couldn't Analyse It" : "Couldn't Tell From Its Sound")} <span class="${t.failed ? "err" : "muted"}">${esc(t.error || "Songs mixed into each other often can't be named.")}</span> <button type="button" class="ghost small" data-r="hearagain">Try Again</button> <span class="muted">Or, if you know some of its name, search for that.</span>`
        : t.state === "asking" ? `<b>Searching…</b> <span class="muted">${t.slow ? "MusicBrainz is slow to answer: still trying." : `Asking MusicBrainz for ${esc(t.said)}.`}</span>`
        : t.state === "none" ? `${badge("warn", "No Matches")} <span class="muted">Nothing like ${esc(t.said)} on MusicBrainz. Try fewer words, or only the title.</span>`
        : t.state === "down" ? `${badge("err", "Couldn't Search")} <span class="err">${esc(t.error)}</span>`
        : t.heard && t.state === "found" ? `${badge("ok", "Heard")} <span class="muted">${t.list[0].sure === false ? `Shazam is less sure of this one.${speed(t.list[0]) ? ` ${speed(t.list[0])}, as songs on mixtapes often do.` : ""}` : "This is what the track sounds like."} Choose it to use its title and artist.</span>`
        : t.state === "found" ? `${badge("ok", `Found ${n} Match${n === 1 ? "" : "es"}`)} <span class="muted">Closest first. This track is ${clock(secs)}. Choose one to use its title and artist.</span>`
        : `<span class="muted">This version of the StormAmp app can't analyse a track's sound: the Windows app needs to be 1.0.39 or later, the Linux app 1.0.7. Until then, search by name.</span>${typeof PC.checkUpdate === "function" ? ` <button type="button" class="ghost small" data-r="appupdate">Update App</button>` : ""}`;
      const rows = t.list.map((m, i) => `<tr><td class="${m.match >= 90 ? "ok" : m.match >= 70 ? "warn" : "muted"}">${t.heard ? "Heard" : `${m.match}%`}</td>`
        + `<td><button type="button" class="rlink" data-take="${i}">${esc(m.title)}</button>${m.note ? ` <span class="muted small">${esc(m.note)}</span>` : ""}</td><td>${esc(m.artist)}</td>`
        + `<td class="${m.secs && Math.abs(m.secs - secs) <= 4 ? "ok" : "muted"}">${m.secs ? clock(m.secs) : ""}</td><td>${esc([m.album, m.year].filter(Boolean).join(", "))}</td></tr>`).join("");
      x.innerHTML = `<p class="rfound small" role="status">${line}</p>`
        + (n ? `<div class="rclose"><table class="rtracks"><thead><tr><th>Match</th><th>Title</th><th>Artist</th><th>Length</th><th>On</th></tr></thead><tbody>${rows}</tbody></table></div>` : "");
      wire();
    }
    function takeTrack(m) {
      const k = ed.tracks.findIndex((t) => t.n === trk.n), n = trk.n;
      setTrack(k, m, "Found");
      openTrack(n);                             // (put away)
      $(`[data-find="${n}"]`)?.focus();
    }
    // ---- Find, by its sound (28 Dec 2026; 29 Dec, the owner: "if I knew what to search for, I wouldn't need to search":
    // Find itself does this first, there's no separate Listen). The app reads 12 seconds of it, the server has Shazam name
    // it (as Identify Song does). One track, or all with no name yet, one after another. Shazam answers about 3 asks a
    // minute (measured 29 Dec): the server says how long to wait, and the same few seconds are asked about again then.
    // An answer Shazam is less sure of (sped up or slowed down, as mixtapes are) is only used by itself when another
    // part of the track is the same song at the same speed; else it's offered. So is one for a track that has a name
    const canListen = typeof PC.ripClip === "function";
    let ear = null;                             // {n: the one being heard, all, left, named, missed: [n], maybe: [{n, m}], disc, why, over, hold: seconds until Shazam can be asked}
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const unnamed = () => ed.tracks.filter((t, k) => !plain($(`[data-title="${k}"]`)?.value ?? t.title)).map((t) => t.n);
    const hearing = (e) => !stopped && ear === e && !e.over && drive?.discid === e.disc && !!$("#rArtist");
    async function hear(e, n) {
      let silent = false, maybe = null;
      const show = () => (e.all ? fillEar() : fillTrack());
      for (const at of [35, 65]) {              // (a quiet or talked-over part: another is tried, once)
        const c = await Promise.race([PC.ripClip(drive.drive, n, at, e.disc), wait(70000).then(() => ({ error: "The CD drive didn't answer" }))]);
        if (!hearing(e)) return null;
        if (!c?.audio) throw new Error(c?.error || "The disc can't be read");
        for (let k = 0; ; k++) {
          for (; e.hold > 0; e.hold--) { show(); await wait(1000); if (!hearing(e)) return null; }
          show();
          try {
            const r = await call("/api/rip/name", { audio: c.audio }), m = r.match;
            if (!hearing(e)) return null;
            if (m && (m.sure !== false || maybe && maybe.title === m.title && maybe.artist === m.artist && Math.abs(maybe.speed - m.speed) < 0.5)) return { ...m, sure: true };
            if (m && !maybe) maybe = m;
            if (m && !e.all) return m;          // (one track: offered at once)
            silent = r.silent;
            break;
          } catch (x) {
            if (x.status === 404) x.message = "The StormAmp server needs a restart for this";
            if (!x.wait || k > 9) { x.stop = true; throw x; }
            e.hold = x.wait;
          }
        }
        if (!hearing(e)) return null;
      }
      return maybe || { none: true, silent };
    }
    // (one track: how it goes is said under it, with the search by name there for when its sound doesn't tell)
    async function analyse(t) {
      const e = ear = { all: false, n: t.n, disc: drive.discid, over: false }, mine = () => hearing(e) && trk === t;
      const typed = t.title;
      Object.assign(t, { state: "hearing", heard: false, failed: false, list: [], error: "" });
      fillTrack();
      try {
        const m = await hear(e, t.n);
        if (!mine()) return;
        e.over = true;
        const k = ed.tracks.findIndex((x) => x.n === t.n);
        if (m.none) Object.assign(t, { state: "unheard", error: m.silent ? "The parts of it that were read are silent." : "" });
        else if (m.sure === false || plain($(`[data-title="${k}"]`).value) || t.title !== typed) Object.assign(t, { state: "found", heard: true, list: [{ ...m, id: "", match: 100, note: "" }] });
        else { setTrack(k, m, "Found"); openTrack(t.n); return $(`[data-find="${t.n}"]`)?.focus(); }
      } catch (x) {
        if (!mine()) return;
        e.over = true;
        Object.assign(t, { state: "unheard", failed: true, error: `${x.message}.`.replace(/([.!?])\.$/, "$1") });
      }
      fillTrack();
    }
    async function listen(list) {
      if (ear?.all && !ear.over) return;
      if (trk) openTrack(trk.n);
      const e = ear = { all: true, left: list.length, of: list.length, named: 0, missed: [], maybe: [], disc: drive.discid, why: "", n: 0 };
      for (const n of list) {
        const k = ed.tracks.findIndex((t) => t.n === n);
        if (!unnamed().includes(n)) { e.left--; continue; }      // (named by hand meanwhile)
        e.n = n; fillEar();
        try {
          const m = await hear(e, n);
          if (!hearing(e)) break;
          if (m.none) e.missed.push(n);
          else if (m.sure === false) e.maybe.push({ n, m });
          else if (!plain($(`[data-title="${k}"]`).value)) { setTrack(k, m, "Found"); e.named++; }
        } catch (x) {
          if (!hearing(e)) break;
          e.why = `${x.message}.`.replace(/([.!?])\.$/, "$1");
          if (x.stop) break;
          e.missed.push(n);
        }
        e.left--;
      }
      e.over = true; e.n = 0;
      if (!stopped && ear === e && $("#rArtist")) fillEar();
    }
    function setTrack(k, m, word) {
      read();
      const t = ed.tracks[k];
      t.title = m.title; t.recording = m.id || ""; t.found = word;
      t.artist = !m.artist || m.artist === ed.artist ? "" : m.artist;
      $(`[data-title="${k}"]`).value = t.title; $(`[data-artist="${k}"]`).value = t.artist;
      const x = $(`[data-mark="${t.n}"]`);
      if (x) x.textContent = word;
    }
    function fillEar() {
      const busy = !!ear?.all && !ear.over;
      root.querySelectorAll("[data-find]").forEach((b) => { b.disabled = busy; b.textContent = busy && ear.n === +b.dataset.find ? "Analysing…" : "Find"; });
      const all = $('[data-r="hearall"]'), x = $("#rEar");
      if (all) all.textContent = busy ? "Stop Finding" : "Find All";
      if (!x) return;
      const e = ear?.all ? ear : null, nums = (l) => l.map((n) => `Track ${n}`).join(", ");
      x.hidden = !e;
      if (!e) return;
      x.innerHTML = busy ? `<b>Analysing Track ${e.n}…</b> <span class="muted">${e.of - e.left + 1} of ${e.of}, ${e.named} named so far. ${e.hold ? `Shazam's next turn is in ${e.hold} s: it names about 3 a minute. ` : ""}About ${mins(e.left / 3)} to ${mins(e.left * 2 / 3)} min left.</span>`
        : `${e.named ? badge("ok", `Named ${e.named} Track${e.named === 1 ? "" : "s"}`) : ""} ${e.missed.length ? `${badge("warn", "Couldn't Name")} <span class="muted">${nums(e.missed)}. Songs mixed into each other often can't be. Find beside one tries it again, or searches by name.</span>` : ""} ${e.why ? `<span class="err">${esc(e.why)}</span>` : ""}${e.maybe.length ? `<br>${badge("warn", "Check These")} <span class="muted">Shazam is less sure of them.</span>${e.maybe.length > 1 ? ` <button type="button" class="ghost small" data-maybe="all">Use All</button>` : ""}${e.maybe.map((x, i) => `<br>Track ${x.n}: <b>${esc(x.m.title)}</b>, ${esc(x.m.artist)} <span class="muted">${esc(speed(x.m))}</span> <button type="button" class="ghost small" data-maybe="${i}">Use</button>`).join("")}` : ""}`;
      x.querySelectorAll("[data-maybe]").forEach((b) => { b.onclick = () => {
        const all = b.dataset.maybe === "all", use = all ? e.maybe : [e.maybe[+b.dataset.maybe]];
        for (const { n, m } of use) { const k = ed.tracks.findIndex((t) => t.n === n); if (!all || unnamed().includes(n)) setTrack(k, m, "Found"); }
        e.maybe = e.maybe.filter((y) => !use.includes(y)); e.named += use.length;
        fillEar();
      }; });
    }
    const mins = (m) => Math.max(1, Math.round(m));
    const speed = (m) => (Math.abs(m.speed || 0) >= 0.3 ? `Plays ${Math.abs(m.speed)}% ${m.speed > 0 ? "faster" : "slower"} than the record` : "");
    const badge = (kind, word) => `<b class="${kind}">${esc(word)}</b>`;
    function closeHtml() {
      const c = close;
      if (!c) return "";
      const stop = `<button type="button" class="ghost small" data-r="stopclose">Skip</button>`;
      const n = c.list.length, said = [c.artist, c.album].filter(Boolean).join(" · ");
      const line = c.state === "asking" ? `<b>Searching…</b> <span class="muted">${c.slow ? "MusicBrainz is slow to answer: still trying." : `Asking MusicBrainz for ${esc(said)}.`}</span> ${stop}`
        : c.state === "skipped" ? `${badge("muted", "Search Skipped")}`
        : c.state === "none" ? `${badge("warn", "No Close Matches")} <span class="muted">Nothing like ${esc(said)} on MusicBrainz. Try fewer words, or only the artist.</span>`
        : c.state === "down" ? `${badge("err", "Couldn't Search")} <span class="err">${esc(c.error)}</span>`
        : `${badge("ok", `Found ${n} Close Match${n === 1 ? "" : "es"}`)} <span class="muted">Closest first. Choose one to use its names.</span>`;
      const tracks = drive.tracks.filter((t) => t.audio).length;
      const rows = c.list.map((m) => `<tr class="${m.id === c.on ? "on" : ""}"><td class="${m.match >= 90 ? "ok" : m.match >= 70 ? "warn" : "muted"}">${m.match}%</td>`
        + `<td><button type="button" class="rlink" data-close="${esc(m.id)}"${c.open ? " disabled" : ""}>${esc(m.title)}</button>${m.note ? ` <span class="muted small">${esc(m.note)}</span>` : ""}${m.id === c.open ? ` <span class="muted small">Getting Its Tracks…</span>` : ""}</td>`
        + `<td>${esc(m.artist)}</td><td class="${m.counts.includes(tracks) ? "ok" : "muted"}">${esc(m.counts.join(" + "))}</td><td>${esc(m.year || "")}</td><td>${esc(m.country)}</td><td>${esc(m.label)}</td><td>${esc(m.format)}</td></tr>`).join("");
      return `<p class="rfound small" role="status">${line}${c.open ? ` ${stop}` : ""}</p>${c.state === "found" && c.error ? `<p class="small err">${esc(c.error)}</p>` : ""}`
        + (n ? `<div class="rclose"><table class="rtracks"><thead><tr><th>Match</th><th>Album</th><th>Artist</th><th>Tracks</th><th>Year</th><th>Country</th><th>Label</th><th>Format</th></tr></thead><tbody>${rows}</tbody></table></div>` : "");
    }
    function fillClose() {
      const x = $("#rClose");
      if (!x) return;
      const top = x.querySelector(".rclose")?.scrollTop || 0;
      x.innerHTML = closeHtml();
      if (top && x.querySelector(".rclose")) x.querySelector(".rclose").scrollTop = top;
      wire();
    }

    // ---- AccurateRip: is the disc there (asked once a disc), and the drive's read offset (kept by the app, else
    // AccurateRip's list of drives). Each fills its own line in, so nothing typed in the page is lost.
    async function accurate() {
      const d = drive;
      if (!d?.ar) { arDisc = { state: "none" }; return; }
      try {
        const a = d.ar;
        const r = await call(`/api/rip/accuraterip?tracks=${a.tracks}&id1=${encodeURIComponent(a.id1)}&id2=${encodeURIComponent(a.id2)}&cddb=${encodeURIComponent(a.cddb)}`);
        const per = Array.from({ length: a.tracks }, (_, i) => (r.responses || []).reduce((s, x) => s + (+x.conf?.[i] || 0), 0));
        arDisc = r.found ? { state: "found", pressings: r.responses.length, most: Math.max(0, ...per) } : { state: "absent" };
      } catch (e) { arDisc = { state: "error", error: e.message }; }
      if (drive === d) fillAr();
    }
    function fillAr() {
      const x = $("#rArDisc");
      if (!x) return;
      const a = arDisc;
      x.className = "small " + (a?.state === "found" ? "ok" : a?.state === "error" ? "err" : "muted");
      x.textContent = !a ? "Asking AccurateRip…" : a.state === "found" ? `In AccurateRip: ${a.pressings} pressing${a.pressings === 1 ? "" : "s"}, up to ${a.most} rips to check each track against.`
        : a.state === "absent" ? "Not in AccurateRip yet, so the rip can't be checked against other people's."
        : a.state === "error" ? (/^Couldn't/.test(a.error) ? `${a.error}.` : `Couldn't ask AccurateRip (${a.error}).`) : "";
    }
    async function offset() {
      const d = drive;
      if (!d) return;
      if (typeof d.offset === "number") { d.off = d.offset; offNote = `Kept for this drive${d.model ? ` (${d.model})` : ""}.`; return fillOff(); }
      if (!d.model) { d.off = d.off ?? 0; offNote = `${typeof pcOS === "function" && pcOS() === "linux" ? "Linux" : "Windows"} didn't say what this drive is: set its read offset if you know it.`; return fillOff(); }
      try {
        const r = await call(`/api/rip/offset?model=${encodeURIComponent(d.model)}`);
        if (r.found) { d.off = r.offset; offNote = `From AccurateRip's list for the ${r.name} (${r.count} ${r.count === 1 ? "person agrees" : "people agree"}).`; }
        else { d.off = d.off ?? 0; offNote = `The ${d.model} isn't in AccurateRip's list: 0 until it's known. A rip that only matches shifted says what it should be.`; }
      } catch (e) { d.off = d.off ?? 0; offNote = `Couldn't get AccurateRip's list of drives (${e.message}).`; }
      if (drive === d) fillOff();
    }
    function fillOff() {
      const i = $("#rOff"), n = $("#rOffNote");
      if (i && document.activeElement !== i && drive?.off != null) i.value = drive.off;
      if (n) n.textContent = offNote;
    }

    function blank() {
      pick = null; trk = null; trkAsked++;
      ed = { artist: "", album: "", year: "", genre: "", disc: 1, discs: 1, release: "", group: "", disc_: drive.discid,
             tracks: drive.tracks.filter((t) => t.audio).map((t) => ({ n: t.n, title: `Track ${t.n}`, artist: "", recording: "", on: true, secs: t.secs })) };
      draw();
    }

    function choose(i) {
      pick = i;
      if (close) close.on = "";
      use(found.releases[i]);
    }

    function use(r) {
      trk = null; trkAsked++;
      const audio = drive.tracks.filter((t) => t.audio);
      ed = { artist: r.artist, album: r.title, year: r.year || "", genre: r.genre || "", disc: r.disc || 1, discs: r.discs || 1,
             release: r.source === "musicbrainz" ? r.id : "", group: r.group || "", cover: !!r.cover, disc_: drive.discid,
             has: r.tracks.length, tracks: audio.map((t, k) => {
               const m = r.tracks[k] || {};
               return { n: t.n, title: m.title || `Track ${t.n}`, artist: m.artist && m.artist !== r.artist ? m.artist : "", recording: m.recording || "", on: true, secs: t.secs };
             }) };
      draw();
    }

    // ---- the whole page: the disc, what it was found as, the album and tracks to edit, where it goes
    function draw(note) {
      const fmts = info?.formats || [{ key: "flac", label: "FLAC" }];
      const libOk = can.ripLibrary && info?.library && (info.folders || []).length;
      const dest = pref.dest === "folder" && can.ripFolder ? "folder" : libOk ? "library" : can.ripFolder ? "folder" : "library";
      const folder = (() => { try { return JSON.parse(PC.ripFolder()); } catch { return { folder: "" }; } })();
      const discLine = clock(drive.tracks.filter((t) => t.audio).reduce((a, t) => a + t.secs, 0));
      const rels = found?.releases || [];
      const relList = rels.map((r, i) => `<button type="button" class="rrel${i === pick ? " on" : ""}" data-pick="${i}">`
        + `<b>${esc(r.title)}</b><span>${esc(r.artist)}</span><span class="muted small">${esc([r.year, r.country, r.label, r.discs > 1 ? `Disc ${r.disc} of ${r.discs}` : "", r.format, r.source === "gnudb" ? "gnudb" : ""].filter(Boolean).join(" · "))}</span></button>`).join("");
      const how = outcome === "found" ? badge("ok", `Found ${rels.length} Release${rels.length === 1 ? "" : "s"}`) + ` <span class="muted">${found.how === "disc" ? "On MusicBrainz, by this disc's ID."
          : found.how === "toc" ? "On MusicBrainz, by its track lengths (no disc ID there yet): check it's the right one." : "On gnudb, not MusicBrainz: check the names."}</span>`
        : outcome === "none" ? badge("warn", "Not Found") + ` <span class="muted">MusicBrainz and gnudb don't have this disc. Search for close matches, type the names in, or rip it as it is.</span>`
        : outcome === "down" ? badge("err", "Couldn't Look It Up") + ` <span class="muted">Search again in a while, or rip it as it is.</span>`
        : outcome === "skipped" ? badge("muted", "Lookup Skipped") + ` <span class="muted">Type the names in, or rip it as it is.</span>`
        : outcome === "before" ? badge("ok", "Names From Last Time") + ` <span class="muted">As they were when you ripped it. Look it up if you'd like others.</span>`
        : badge("muted", "Not Looked Up") + ` <span class="muted">Look it up, type the names in, or rip it as it is.</span>`;
      const few = ed?.has != null && ed.has !== ed.tracks.length ? `<p class="rwarn">That release's disc has ${ed.has} track${ed.has === 1 ? "" : "s"} and yours has ${ed.tracks.length}: check it's the right one.</p>` : "";
      const cover = own ? `<img class="rcover" alt="Your cover picture" src="/api/rip/cover?own=${encodeURIComponent(own.token)}">`
        : ed?.release || ed?.group ? `<img class="rcover" alt="" src="/api/rip/cover?release=${encodeURIComponent(ed.release)}&group=${encodeURIComponent(ed.group)}">` : `<span class="rcover none">No cover</span>`;
      main.innerHTML = `
        <div class="rcard rdisc"><div><b>CD Drive</b> ${drivePick()} <span class="muted">${discLine}</span></div>
          <span class="sp"></span>${pastBtn()}<button type="button" class="ghost small" data-r="scan">Look Again</button><button type="button" class="ghost small" data-r="eject">Eject</button>
          <p id="rArDisc" class="small muted"></p></div>
        ${knownHtml()}${note ? note : `
        <div class="rcard"><h2>Which Release</h2><p class="rfound small" id="rHow" role="status">${how}${(outcome === "found" || outcome === "down") && found?.problems?.length ? ` <span class="err">${esc(found.problems.join("; "))}</span>` : ""}</p>
          <div class="rrels">${relList}</div>
          <div class="rlook"><button type="button" class="ghost" data-r="retry">${outcome === "off" || outcome === "skipped" || outcome === "before" ? "Look It Up" : "Search Again"}</button><button type="button" class="ghost" data-r="blank">Clear Names</button>
            <label class="rchk"><input type="checkbox" id="rAuto"${pref.auto === false ? "" : " checked"}> Look Discs Up Automatically</label></div>
          <h3>Search for Close Matches</h3>
          <div class="rsearch"><input id="rSA" placeholder="Artist" value="${esc(sought?.a ?? ed.artist)}" aria-label="Artist to search for"><input id="rSB" placeholder="Album" value="${esc(sought?.b ?? ed.album)}" aria-label="Album to search for">
            <button type="button" class="ghost" data-r="search">Find Close Matches</button></div>
          <div id="rClose">${closeHtml()}</div>${few}</div>
        <div class="rcard"><h2>Album</h2>
          <div class="ralbum"><div class="rcov">${cover}
            ${drive.ownCover ? `<button type="button" class="ghost small" data-r="cover">Choose Picture</button>${own ? `<button type="button" class="ghost small" data-r="nocover">Remove My Picture</button>` : ""}<input type="file" id="rCovFile" accept="image/*" hidden>`
              : `<span class="muted small">Update the StormAmp app to use your own cover picture.</span>`}</div><div class="rfields">
            <label>Artist<input id="rArtist" value="${esc(ed.artist)}" placeholder="Unknown Artist"></label>
            <label>Album<input id="rAlbum" value="${esc(ed.album)}" placeholder="Unknown Album, with the date and time"></label>
            <div class="rrow"><label>Year<input id="rYear" inputmode="numeric" maxlength="4" value="${esc(ed.year)}"></label>
              <label>Genre<input id="rGenre" value="${esc(ed.genre)}"></label>
              <label>Disc<input id="rDisc" inputmode="numeric" value="${ed.disc}"></label><label>Of<input id="rDiscs" inputmode="numeric" value="${ed.discs}"></label></div>
            <p id="rOwned" class="rwarn" hidden></p></div></div></div>
        <div class="rcard"><h2>Tracks <span class="sp"></span>${canListen ? `<button type="button" class="ghost small" data-r="hearall">Find All</button>` : ""}<button type="button" class="ghost small" data-r="all">All</button><button type="button" class="ghost small" data-r="none">None</button></h2>
          <p class="rfound small" id="rEar" role="status" hidden></p>
          <table class="rtracks"><thead><tr><th></th><th>#</th><th>Title</th><th>Artist (if not the album's)</th><th>Length</th><th></th></tr></thead><tbody>
          ${ed.tracks.map((t, k) => `<tr><td><input type="checkbox" data-on="${k}"${t.on ? " checked" : ""} aria-label="Rip track ${t.n}"></td><td>${t.n}</td>`
            + `<td><input data-title="${k}" value="${esc(t.title)}" aria-label="Track ${t.n} title"></td><td><input data-artist="${k}" value="${esc(t.artist)}" placeholder="${esc(ed.artist)}" aria-label="Track ${t.n} artist"></td>`
            + `<td class="muted">${clock(t.secs)}${known[0]?.tracks.some((w) => w.n === t.n && w.there) ? ` <span class="ok small">Ripped</span>` : ""}</td>`
            + `<td class="rfind"><span class="ok small" data-mark="${t.n}">${esc(t.found || "")}</span> <button type="button" class="ghost small" data-find="${t.n}" aria-label="Find what track ${t.n} is">Find</button></td></tr>${trk?.n === t.n ? trkRow() : ""}`).join("")}
          </tbody></table>
          <p class="muted small">A mixtape or compilation nobody has listed? ${canListen ? `<b>Find</b> works out what a track is from its sound: a few seconds are read from the disc, and a fingerprint of them (not the sound) goes to Shazam. <b>Find All</b> does every track with no name yet.` : "<b>Find</b> looks for one track by itself."}</p></div>
        <div class="rcard"><h2>Rip To</h2>
          ${can.ripLibrary ? `<div class="rradio"><label><input type="radio" name="rDest" value="library"${dest === "library" ? " checked" : ""}${libOk ? "" : " disabled"}> <b>Library</b></label>
            ${libOk ? `<select id="rLib" aria-label="Music folder">${info.folders.map((f) => `<option value="${f.id}"${+pref.lib === f.id ? " selected" : ""}>${esc(f.name)}</option>`).join("")}</select>
            <label class="rchk"><input type="checkbox" id="rScan"${pref.scan === false ? "" : " checked"}> Tell Plex Now</label>` : `<span class="muted small">Plex's music folder isn't reachable from the server.</span>`}</div>` : ""}
          ${can.ripFolder ? `<div class="rradio"><label><input type="radio" name="rDest" value="folder"${dest === "folder" ? " checked" : ""}> <b>Folder</b></label>
            <span class="rpath" id="rPath">${esc(folder.folder)}</span><button type="button" class="ghost small" data-r="folder">Change Folder</button>
            <label class="rchk"><input type="checkbox" id="rAF"${pref.albumFolders === false ? "" : " checked"}> Artist and Album Folders</label></div>` : ""}
          <div class="rrow ropts"><label>Format<select id="rFmt">${fmts.map((f) => `<option value="${esc(f.key)}"${(pref.format || "flac") === f.key ? " selected" : ""}>${esc(f.label)}</option>`).join("")}</select></label>
            <label>Reading<select id="rMode">${MODES.map(([k, w]) => `<option value="${k}"${k === modeNow() ? " selected" : ""}>${w}</option>`).join("")}</select></label>
            <label class="rchk"><input type="checkbox" id="rEject"${pref.eject ? " checked" : ""}> Eject When Done</label></div>
          <p class="muted small" id="rFmtNote"></p>
          <div class="rrow ropts"><label>Read Offset<input id="rOff" type="number" min="-3000" max="3000" step="1" inputmode="numeric" value="${drive.off ?? ""}" aria-describedby="rOffNote"></label>
            <label class="rchk"><input type="checkbox" id="rAR"${pref.ar === false ? "" : " checked"}> Check With AccurateRip</label></div>
          <p class="muted small" id="rOffNote"></p>
          <p class="rbtns"><button type="button" class="primary" data-r="rip">Rip CD</button></p></div>`}`;
      wire();
      fillAr();
      if (trk) fillTrack();
      fillEar();
      if (!note) { fmtNote(); checkOwned(); fillOff(); }
    }

    function fmtNote() {
      const f = $("#rFmt")?.value, d = root.querySelector('input[name="rDest"]:checked')?.value, n = $("#rFmtNote");
      if (!n) return;
      n.textContent = f === "flac" ? "FLAC is made on this PC: lossless, and no other program needed."
        : !info?.ffmpeg ? "The server has no ffmpeg, so it can only keep FLAC."
        : d === "folder" ? "Made from the FLAC by the server, then saved here: each track goes to the server and back."
        : "Made from the FLAC by the server as it files it.";
    }

    // (the library has this album already? The strict match New Releases uses: a deluxe or live edition is its own)
    async function checkOwned() {
      const a = ($("#rArtist")?.value || "").trim(), b = ($("#rAlbum")?.value || "").trim(), key = a + "\n" + b;
      const box = $("#rOwned");
      if (!box || !a || !b || known.some((k) => k.dest === "library")) { if (box) box.hidden = true; return; }
      if (key !== ownedFor) {
        ownedFor = key; owned = false;
        try { owned = (await call("/api/rip/owned", { artist: a, album: b })).owned; } catch { owned = false; }
      }
      if (stopped || ownedFor !== key || !$("#rOwned")) return;
      $("#rOwned").hidden = !owned;
      $("#rOwned").textContent = owned ? `Your library has ${b} by ${a} already. ${canMend ? "If these tracks are there under the same names, you're asked whether to replace them." : "Ripping it again adds another copy; a file already there is never replaced."}` : "";
    }

    function read() {
      ed.artist = $("#rArtist").value.trim(); ed.album = $("#rAlbum").value.trim(); ed.year = $("#rYear").value.trim(); ed.genre = $("#rGenre").value.trim();
      ed.disc = Math.max(1, parseInt($("#rDisc").value, 10) || 1); ed.discs = Math.max(ed.disc, parseInt($("#rDiscs").value, 10) || 1);
      root.querySelectorAll("[data-title]").forEach((x) => { ed.tracks[+x.dataset.title].title = x.value.trim(); });
      root.querySelectorAll("[data-artist]").forEach((x) => { ed.tracks[+x.dataset.artist].artist = x.value.trim(); });
      root.querySelectorAll("[data-on]").forEach((x) => { ed.tracks[+x.dataset.on].on = x.checked; });
    }

    function rip() {
      read();
      const dest = root.querySelector('input[name="rDest"]:checked')?.value;
      if (!dest) return toast2("Choose where to rip to");
      const tracks = ed.tracks.filter((t) => t.on);
      if (!tracks.length) return toast2("Choose at least one track");
      const off = Number($("#rOff").value.trim() || 0);
      if (!Number.isInteger(off) || Math.abs(off) > 3000) return toast2("The read offset is a whole number from -3000 to +3000");
      drive.off = off;
      pref = { ...pref, drive: drive.drive, dest, lib: dest === "library" ? +$("#rLib").value : pref.lib, format: $("#rFmt").value, mode: $("#rMode").value,
               eject: $("#rEject").checked, ar: $("#rAR").checked, scan: $("#rScan") ? $("#rScan").checked : pref.scan, albumFolders: $("#rAF") ? $("#rAF").checked : pref.albumFolders };
      keep();
      const artist = ed.artist || "Unknown Artist";
      const job = { drive: drive.drive, dest, folder: "", libFolder: pref.lib ?? -1, format: pref.format, mode: pref.mode, careful: pref.mode !== "fast", scan: pref.scan !== false,
                    eject: !!pref.eject, albumFolders: pref.albumFolders !== false, offset: off, model: drive.model || "", accuraterip: pref.ar !== false,
                    album: { artist, album: ed.album || unknownAlbum(), year: parseInt(ed.year, 10) || null, genre: ed.genre, disc: ed.disc, discs: ed.discs,
                             release: ed.release, group: ed.group, discid: drive.discid, ownCover: own?.token || "" },
                    tracks: tracks.map((t) => ({ n: t.n, title: t.title || `Track ${t.n}`, artist: t.artist || artist, recording: t.recording })) };
      begin(job);
    }

    // a rip begun; one whose tracks are there already is asked about first (28 Dec 2026): the server looks in the
    // library, the app in a folder (its status is then "clash"). An older app just leaves files that are there
    let waiting = null;                 // (the rip being asked about)
    async function begin(job, clash) {
      waiting = null;
      if (canMend && !clash && job.dest === "library") {
        const b = $('[data-r="rip"]');
        if (b) b.disabled = true;
        let had = null;
        const a = job.album;
        try {
          had = await call("/api/rip/there", { folder: job.libFolder, album: { albumArtist: a.artist, album: a.album, year: a.year, disc: +a.disc || 1, discs: Math.max(+a.disc || 1, +a.discs || 1), format: job.format },
                                               tracks: job.tracks.map((t) => ({ number: t.n, title: t.title })) });
        } catch { had = null; }         // (couldn't look: a file that's there is left as it is, and said)
        if (stopped || !$("#rArtist")) return;
        if (b) b.disabled = false;
        if (had?.there) return clashed(job, had);
      }
      const why = PC.ripStart(JSON.stringify({ ...job, clash: clash?.how || (canMend ? "ask" : ""), copy: clash?.copy || 0 }));
      if (why) { if (clash) draw(); return toast2(why); }
      waiting = job;
      progress(JSON.parse(PC.ripStatus()));
    }

    function clashed(job, st) {
      waiting = null;
      const n = st.there, all = n === st.of;
      main.innerHTML = `<div class="rcard"><h2>Ripped Already</h2>
        <p>${all ? (n === 1 ? "This track is" : `All ${n} tracks are`) : `${n} of these ${st.of} tracks ${n === 1 ? "is" : "are"}`} there already, in <b>${esc(st.where)}</b>${job.dest === "library" ? " in the library" : ""}.</p>
        ${st.replace ? `<p class="muted small"><b>Replace Files</b> puts the new files in place of the old ones, each once it's finished. The old ones can't be got back.</p>`
          : `<p class="muted small">Only the owner can replace files in the library.</p>`}
        ${st.copy ? `<p class="muted small"><b>Save In Another Folder</b> keeps both: the new files go in <b>${esc(st.as)}</b>, beside the old ones.${job.dest === "library" ? " The album's name is the same, so Plex may show them as one album with each track twice." : ""}</p>` : ""}
        <p class="rbtns"><button type="button" class="ghost" data-clash="">Cancel</button>${st.replace ? `<button type="button" class="ghost" data-clash="replace">Replace Files</button>` : ""}${st.copy ? `<button type="button" class="primary" data-clash="copy">Save In Another Folder</button>` : ""}</p></div>`;
      root.querySelectorAll("[data-clash]").forEach((b) => { b.onclick = () => {
        const how = b.dataset.clash;
        if (!how) return draw();
        begin(job, { how, copy: how === "copy" ? st.copy : 0 });
      }; });
    }

    // (nothing typed: named by when it was ripped, so two discs nobody knows don't share a folder)
    function unknownAlbum() {
      const d = new Date(), z = (x) => String(x).padStart(2, "0");
      return `Unknown Album (${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}.${z(d.getSeconds())})`;
    }

    // ---- a cover of the person's own: made a JPEG of 1400 at most here (any picture the app can show), kept by the
    // server for this rip, put in every file and beside them
    async function takeCover(file) {
      if (!file) return;
      const disc = drive.discid;
      try {
        const bmp = await createImageBitmap(file).catch(() => { throw new Error("That picture can't be opened: choose a JPEG or PNG"); });
        const k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
        const g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);      // (a see-through PNG: on white)
        g.drawImage(bmp, 0, 0, c.width, c.height);
        bmp.close?.();
        const r = await call("/api/rip/cover", { data: c.toDataURL("image/jpeg", 0.9).split(",")[1] });
        if (stopped || drive?.discid !== disc || !$("#rArtist")) return;
        own = { token: r.own, disc };
        read(); draw();
      } catch (e) { if (!stopped) toast2(e.message); }
    }

    function toast2(m) { if (typeof toast === "function") toast(m, 5000); else alert(m); }

    // ---- ripping, and how it went
    // past: a rip from before, shown the same way (nothing to press but going back and Copy Report)
    let shown = null;
    function progress(st, past) {
      if (!st || st.state === "idle") return;
      if (st.state === "clash") { if (waiting) clashed(waiting, st); return; }
      shown = st;
      const going = st.state === "reading";
      if (!going && !past && ed && st.done) ed.ripped = true;      // (this disc in again: as it was ripped, not as it was typed)
      const rows = (st.tracks || []).map((t) => `<tr class="rs-${esc(t.state)}"><td>${t.n}</td><td>${esc(t.title)}</td>`
        + `<td>${esc(STATE_WORD[t.state] || t.state)}${t.state === "reading" || t.state === "encoding" || t.state === "saving" ? ` <span class="muted">${Math.round(t.pct || 0)}%</span>` : ""}`
        + `${t.trying && t.state === "reading" ? `<br><span class="small warn">Rereading ${clock(t.trying.at)}, Try ${t.trying.n}</span>` : ""}`
        + `${going && canMend && t.state === "reading" ? `<br><button type="button" class="ghost small" data-skip="${t.n}">Skip This Track</button>` : ""}</td>`
        + `<td class="small">${t.report ? `<span class="${t.report === "Possible Errors" ? "err" : t.report === "Read Cleanly" ? "ok" : "warn"}">${esc(t.report)}</span>`
          + (t.bad ? ` · ${t.bad} unreadable sector${t.bad === 1 ? "" : "s"} left silent` : "") + (t.unsure ? ` · ${t.unsure} sector${t.unsure === 1 ? "" : "s"} unsure` : "")
          + (t.crc ? ` <span class="muted">CRC ${esc(t.crc)}</span>` : "") + arWord(t.ar, st) + (t.again ? ` · <span class="muted">${esc(AGAIN_WORD[t.again] || "")}${t.againWhy ? `: ${esc(t.againWhy)}` : ""}</span>` : "") + spotsHtml(t) : t.again && t.state === "skipped" ? `<span class="muted">${esc(AGAIN_WORD[t.again] || "")}${t.againWhy ? `: ${esc(t.againWhy)}` : ""}</span>` : ""}${t.note ? ` · <span class="warn">${esc(t.note)}</span>` : ""}${t.error ? `${t.report ? " · " : ""}<span class="err">${esc(t.error)}</span>` : ""}</td></tr>`).join("");
      const head = going ? `Ripping <span class="n">${esc(st.album)}</span> by <span class="n">${esc(st.artist)}</span>`
        : st.state === "done" ? `<span class="n">${esc(st.album)}</span>${st.failed || st.skipped ? [`${st.done} ripped`, st.failed ? `${st.failed} failed` : "", st.skipped ? `${st.skipped} skipped` : ""].filter(Boolean).join(", ") : " ripped"}`
        : st.state === "cancelled" ? `Cancelled${st.done ? `: ${st.done} track${st.done === 1 ? "" : "s"} finished and kept` : ""}`
        : `Couldn't rip it${st.error ? `: ${esc(st.error)}` : ""}`;
      const ar = st.ar || {};
      const arLine = ar.state === "asking" ? "Asking AccurateRip…"
        : ar.state === "found" ? (going ? `In AccurateRip: each track is checked as it's read (read offset ${signed(st.offset || 0)}).` : `AccurateRip: ${ar.matched} of ${ar.checked} track${ar.checked === 1 ? "" : "s"} accurate (read offset ${signed(st.offset || 0)}).`)
        : ar.state === "absent" ? "Not in AccurateRip, so there's nothing to check the rip against."
        : ar.state === "error" ? `Couldn't check with AccurateRip (${ar.error || "no answer"}).` : "";
      const n = st.doubtful || 0;
      const mend = !going && !past && canMend && n
        ? `<p class="rwarn">${n} track${n === 1 ? "" : "s"} may have errors or ${n === 1 ? "was" : "were"} skipped. Clean the disc if it's marked, put it back in, then read ${n === 1 ? "it" : "them"} again: slower, with up to 40 tries at each bad spot. A better read takes the file's place; otherwise the file stays as it is.
           <button type="button" class="ghost small" data-r="again">Rip Bad Tracks Again</button></p>` : "";
      const suggest = typeof ar.suggest === "number" && !going && !past
        ? `<p class="rwarn">These tracks match AccurateRip ${signed(ar.suggest - (st.offset || 0))} samples shifted. If this drive's read offset is really ${signed(ar.suggest)}, set it and rip again for files that match. (Another pressing of the same CD can also cause this.)
           ${st.model ? `<button type="button" class="ghost small" data-r="useoff" data-off="${ar.suggest}">Use ${signed(ar.suggest)} For This Drive</button>` : ""}</p>` : "";
      main.innerHTML = `<div class="rcard"><h2>${head}</h2>${past ? `<p class="muted small">Ripped ${esc(st.when || "")}, by ${esc(st.artist || "")}</p>` : ""}
        <div class="rbar"><i style="width:${Math.min(100, st.pct || 0)}%"></i></div>
        ${st.coverMissed ? `<p class="small warn">The cover picture couldn't be fetched, so these files have none.</p>` : ""}
        ${arLine ? `<p class="small ${ar.state === "found" && !going ? (ar.matched === ar.checked && ar.checked ? "ok" : "warn") : ar.state === "error" ? "err" : "muted"}">${esc(arLine)}</p>` : ""}${mend}${suggest}
        <p class="muted small">${st.dest === "library" ? "Into the library" : `Into ${esc(st.folder || "the folder")}`} · ${esc((info?.formats || []).find((f) => f.key === st.format)?.label || st.format)}</p>
        <table class="rtracks rprog"><tbody>${rows}</tbody></table>
        <p class="rbtns">${going ? `<button type="button" class="ghost" data-r="cancel">Cancel</button>`
          : past ? `<button type="button" class="ghost" data-r="copy">Copy Report</button><button type="button" class="ghost" data-r="past">Past Rips</button><button type="button" class="primary" data-r="scan">Back to Rip CD</button>`
          : `${st.dest === "folder" && st.done ? `<button type="button" class="ghost" data-r="open">Open Folder</button>` : ""}${canMend ? `<button type="button" class="ghost" data-r="copy">Copy Report</button>${pastBtn().replace(" small", "")}` : ""}<button type="button" class="ghost" data-r="eject">Eject</button><button type="button" class="primary" data-r="scan">Rip Another</button>`}</p></div>`;
      wire();
    }

    // where in a track to listen: its spots bad or unsure
    const span = (x) => (x.to - x.at < 1 ? clock(Math.floor(x.at)) : `${clock(Math.floor(x.at))} to ${clock(Math.ceil(x.to))}`) + (x.bad ? " (silent)" : "");
    function spotsHtml(t) {
      if (!t.spots?.length) return "";
      const more = (t.spotCount || t.spots.length) - 8;
      return `<br><span class="warn">Listen at ${t.spots.slice(0, 8).map((x) => esc(span(x))).join(", ")}${more > 0 ? ` and ${more} more` : ""}</span>`;
    }

    // the report as words, for Copy Report
    function reportText(st) {
      const ar = (t) => (!t.ar || st.ar?.state !== "found" ? "" : t.ar.state === "match" ? `, AccurateRip: accurate (${t.ar.conf} agree)` : t.ar.state === "shifted" ? `, AccurateRip: accurate only shifted ${signed(t.ar.shift)}` : t.ar.state === "nomatch" ? ", AccurateRip: not accurate" : ", not in AccurateRip");
      const lines = [`${st.album} by ${st.artist}`, `Ripped ${st.when || ""}${st.model ? ` with ${st.model}` : ""}, read offset ${signed(st.offset || 0)}`, ""];
      for (const t of st.tracks || []) {
        lines.push(`${String(t.n).padStart(2, "0")}. ${t.title}: ${[STATE_WORD[t.state] || t.state, t.report, t.bad ? `${t.bad} unreadable` : "", t.unsure ? `${t.unsure} unsure` : ""].filter(Boolean).join(", ")}${t.crc ? `, CRC ${t.crc}` : ""}${ar(t)}${t.error ? ` (${t.error})` : ""}`);
        if (t.again) lines.push(`    ${AGAIN_WORD[t.again] || ""}${t.againWhy ? `: ${t.againWhy}` : ""}`);
        for (const x of t.spots || []) lines.push(`    Listen at ${span(x)}`);
        if (t.spotCount > (t.spots || []).length) lines.push(`    and ${t.spotCount - t.spots.length} more`);
      }
      return lines.join("\n");
    }

    // ---- how the last rips went, kept by the app
    function past() {
      asked++; closeAsked++;
      if (ed && $("#rArtist")) read();
      shown = null;
      let all = [];
      try { all = JSON.parse(PC.ripReports()) || []; } catch { all = []; }
      main.innerHTML = `<div class="rcard"><h2>Past Rips</h2>
        ${all.length ? `<table class="rtracks rpast"><thead><tr><th>When</th><th>Album</th><th>How It Went</th></tr></thead><tbody>${all.map((r) => `<tr><td class="muted">${esc(r.when)}</td>`
          + `<td><button type="button" class="rlink" data-past="${esc(r.id)}">${esc(r.album)}</button> <span class="muted small">${esc(r.artist)}</span></td>`
          + `<td class="small">${esc([`${r.done || 0} ripped`, r.failed ? `${r.failed} failed` : "", r.skipped ? `${r.skipped} skipped` : "", r.state === "cancelled" ? "cancelled" : ""].filter(Boolean).join(", "))}`
          + `${r.doubtful ? ` · <span class="err">${r.doubtful} to Check</span>` : ` · <span class="ok">No Errors</span>`}</td></tr>`).join("")}</tbody></table>`
          : `<p class="muted">None yet. How each rip goes is kept here from now on: the last 30, on this computer.</p>`}
        <p class="rbtns"><button type="button" class="primary" data-r="scan">Back to Rip CD</button></p></div>`;
      wire();
    }

    // a track against AccurateRip (CdRip.ArCheck): only said once the disc's been asked about
    function arWord(a, st) {
      if (!a || st.ar?.state !== "found") return "";
      const sums = ` title="AccurateRip v1 ${esc(a.v1)}, v2 ${esc(a.v2)}"`;
      return a.state === "match" ? ` · <span class="ok"${sums}>Accurate (${a.conf} agree${a.v === 2 ? ", v2" : ""})</span>`
        : a.state === "shifted" ? ` · <span class="warn"${sums}>Accurate Only Shifted ${esc(signed(a.shift))}</span>`
        : a.state === "nomatch" ? ` · <span class="err"${sums}>Not Accurate</span> <span class="muted">(${a.others} other rip${a.others === 1 ? "" : "s"} differ)</span>`
        : ` · <span class="muted"${sums}>Not in AccurateRip</span>`;
    }

    // ---- the buttons
    function wire() {
      root.querySelectorAll("[data-r]").forEach((b) => { b.onclick = () => act(b.dataset.r); });
      root.querySelectorAll("[data-pick]").forEach((b) => { b.onclick = () => choose(+b.dataset.pick); });
      root.querySelectorAll("[data-skip]").forEach((b) => { b.onclick = () => { b.disabled = true; PC.ripSkip(+b.dataset.skip); }; });
      root.querySelectorAll("[data-past]").forEach((b) => { b.onclick = () => {
        let st = null;
        // (the rip the app did last: as it was left, so its bad tracks can still be read again)
        try { st = JSON.parse(PC.ripStatus()); } catch { st = null; }
        if (st?.tracks && st.id === b.dataset.past) return progress(st);
        try { st = JSON.parse(PC.ripReport(b.dataset.past)); } catch { st = null; }
        if (st?.tracks) progress(st, true); else toast2("That report can't be read any more");
      }; });
      const dr = $("#rDrive");
      if (dr) dr.onchange = () => { if ($("#rArtist")) read(); drive = drives.find((d) => d.drive === dr.value); pref.drive = drive.drive; keep(); if (drive.toc) { ed = null; start(); } else noDisc(); };
      const au = $("#rAuto"); if (au) au.onchange = () => { pref.auto = au.checked; keep(); };
      root.querySelectorAll("[data-close]").forEach((b) => { b.onclick = () => openClose(b.dataset.close); });
      for (const id of ["#rSA", "#rSB"]) { const x = $(id); if (x) x.oninput = () => { sought = { a: $("#rSA").value, b: $("#rSB").value }; }; if (x) x.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); searchClose(); } }; }
      root.querySelectorAll("[data-find]").forEach((b) => { b.onclick = () => openTrack(+b.dataset.find); });
      root.querySelectorAll("[data-take]").forEach((b) => { b.onclick = () => takeTrack(trk.list[+b.dataset.take]); });
      for (const id of ["#rTT", "#rTA"]) { const x = $(id); if (x) { x.oninput = () => { trk.title = $("#rTT").value.trim(); trk.artist = $("#rTA").value.trim(); }; x.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); searchTrack(); } }; } }
      const cf = $("#rCovFile"); if (cf) cf.onchange = () => takeCover(cf.files[0]);
      for (const id of ["#rArtist", "#rAlbum"]) { const x = $(id); if (x) x.onchange = () => checkOwned(); }
      root.querySelectorAll('input[name="rDest"]').forEach((x) => { x.onchange = fmtNote; });
      const f = $("#rFmt"); if (f) f.onchange = fmtNote;
    }

    async function act(k) {
      if (k === "scan") return scan();
      if (k === "eject") { PC.ripEject(drive?.drive || drives[0]?.drive || ""); main.innerHTML = `<p class="muted">Ejected. Put another CD in, then look again.</p>${again()}`; wire(); return; }
      if (k === "cancel") return PC.ripCancel();
      if (k === "past") return past();
      if (k === "again") {
        const why = PC.ripAgain();
        if (why) toast2(why);
        return;
      }
      if (k === "copy") {
        try { await navigator.clipboard.writeText(reportText(shown)); toast2("Report copied"); }
        catch { toast2("It couldn't be copied"); }
        return;
      }
      if (k === "open") return PC.ripOpenFolder();
      if (k === "useoff") {
        const st = JSON.parse(PC.ripStatus() || "{}"), n = +root.querySelector('[data-r="useoff"]')?.dataset.off;
        if (!st.model || !Number.isInteger(n)) return;
        PC.ripSetOffset(st.model, n);
        for (const d of drives) if (d.model === st.model) { d.offset = n; d.off = n; }
        return toast2(`Read offset ${signed(n)} kept for the ${st.model}. Rip again for files that match.`);
      }
      if (k === "rip") return rip();
      if (k === "all" || k === "none") { root.querySelectorAll("[data-on]").forEach((x) => { x.checked = k === "all"; }); return; }
      if (k === "blank") { if (close) close.on = ""; return blank(); }
      if (k === "retry") return lookup();
      if (k === "cover") return $("#rCovFile").click();
      if (k === "nocover") { own = null; read(); return draw(); }
      if (k === "skip") return leave("skipped");
      if (k === "search") return searchClose();
      if (k === "stopclose") return stopClose();
      if (k === "hearall") {
        if (ear?.all && !ear.over) { ear.over = true; ear.n = 0; return fillEar(); }
        const l = unnamed();
        return l.length ? listen(l) : toast2("Every track has a name already. Find beside one checks just that track");
      }
      if (k === "findtrack") return searchTrack();
      if (k === "hearagain") return analyse(trk);
      if (k === "appupdate") {                  // (asked for here: offered even after a "Later")
        toast2("Checking for an update…");
        PC.checkUpdate();
        for (let i = 0; i < 30; i++) {
          await wait(1000);
          let s = {};
          try { s = JSON.parse(PC.appUpdate()); } catch { }
          if (stopped) return;
          if (s.state === "available" || s.state === "ready") return window.ppeUpdate?.({ ...s, asked: true });
          if (s.state === "error") return toast2(`Couldn't update: ${s.error || "try again in a moment"}`);
          if (s.state === "current") return toast2("The StormAmp app is up to date");
        }
        return toast2("Couldn't check for an update: try again in a moment");
      }
      if (k === "closetrack") return openTrack(trk.n);
      if (k === "folder") {
        const r = await PC.ripPickFolder();
        if (r?.error) return toast2(r.error);
        if (r?.ok && $("#rPath")) $("#rPath").textContent = r.folder;
      }
    }

    // a rip already going (the panel closed and opened again): shown as it is; else the drives
    let now = null;
    try { now = JSON.parse(PC.ripStatus()); } catch { now = null; }
    if (now && now.state === "reading") { call("/api/rip").then((i) => { info = i; }).catch(() => {}); progress(now); } else scan();

    return () => {
      stopped = true; window.ppeRip = before;
      root.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }

  window.StormRip = { mount };
})();
