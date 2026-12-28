"use strict";
// Rip CD (18 Dec 2026): a full-screen panel over the app (activity.js PANES.rip), in the StormAmp app for Windows only -
// the one that can read a CD (window.StormAmpPC.rip; CdRip.cs) - and only for someone allowed to (S.can.rip, and
// ripLibrary / ripFolder for where to; ripcd.py checks again). The disc is found in the PC's drive, looked up on
// MusicBrainz (then gnudb, or a search by words), picked from and edited, then ripped: into one of Plex's music
// folders or a folder on this PC, in the format chosen, with how each track's reading went - and, with the drive's
// read offset put right, whether each track matches other people's rips on AccurateRip (AccurateRip.cs).
(() => {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
  const PREF = "ppe.rip";
  const signed = (n) => (n > 0 ? `+${n}` : String(n));
  const STATE_WORD = { waiting: "Waiting", reading: "Reading", encoding: "Making FLAC", saving: "Saving", done: "Done", failed: "Failed", cancelled: "Cancelled" };

  async function call(path, body) {
    const opt = body === undefined ? { cache: "no-store" } : { method: "POST", headers: typeof postHeaders === "function" ? postHeaders() : { "Content-Type": "application/json", "X-PPE": "1" }, body: JSON.stringify(body) };
    const r = await fetch(path, { credentials: "same-origin", ...opt });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || `HTTP ${r.status}`); e.status = r.status; throw e; }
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
    let last = null;            // (the search last made, for Try Again; null: the disc itself)
    let own = null;             // (a cover of the person's own: {token, disc})
    let pref = {};
    try { pref = JSON.parse(localStorage.getItem(PREF) || "{}") || {}; } catch { pref = {}; }
    const keep = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch { /* (this visit only) */ } };
    const before = window.ppeRip;

    if (!PC?.rip) { main.innerHTML = `<p class="muted">Rip CD works in the StormAmp app for Windows or Linux, on a computer with a CD drive.</p>`; return () => {}; }
    if (!can.rip) { main.innerHTML = `<p class="muted">The owner hasn't let you rip CDs.</p>`; return () => {}; }

    window.ppeRip = (st) => { if (!stopped) progress(st); };
    // (audit 18 Dec: a release with no cover art. This was an inline onerror= on the picture, which the page's
    // Content-Security-Policy (script-src 'self') never runs, so a broken picture showed in place of "No cover")
    main.addEventListener("error", (ev) => {
      const img = ev.target;
      if (!(img instanceof HTMLImageElement) || !img.classList.contains("rcover")) return;
      img.replaceWith(Object.assign(document.createElement("span"), { className: "rcover none", textContent: "No cover" }));
    }, true);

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
      if (drive.toc) lookup(); else noDisc();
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
          <span class="sp"></span><button type="button" class="ghost small" data-r="scan">Look Again</button><button type="button" class="ghost small" data-r="eject">Eject</button></div>
        <div class="rcard"><p>${drive.disc ? `The disc in ${esc(drive.drive)} has no audio tracks to rip.` : `There's no audio CD in ${esc(drive.drive)}. Put one in, then press Look Again.`}</p></div>`;
      wire();
    }
    const again = () => `<p class="rbtns"><button type="button" class="ghost" data-r="scan">Look Again</button></p>`;

    async function lookup(words) {
      const n = ++asked, d = drive;
      if (ed && $("#rArtist")) read();
      // (what's been typed for this disc is kept when nothing's found or nobody answers)
      const typed = ed && ed.disc_ === d.discid ? ed : null;
      if (own && own.disc !== d.discid) own = null;
      last = words || null;
      found = null; pick = null;
      if (!words) { arDisc = null; offNote = ""; accurate(); offset(); }
      draw(`<div class="rcard"><p class="muted" id="rLooking">Looking the disc up on MusicBrainz…</p>
        <p class="rbtns"><button type="button" class="ghost" data-r="skip">Type It In Instead</button></p></div>`);
      setTimeout(() => { if (n === asked && $("#rLooking")) $("#rLooking").textContent = "MusicBrainz is slow to answer: still trying, for up to a minute and a half…"; }, 8000);
      try {
        const [f, i] = await Promise.all([call("/api/rip/lookup", { toc: drive.toc, words: words || null }), info ? Promise.resolve(info) : call("/api/rip")]);
        info = i;
        if (n !== asked) return;
        found = f;
      } catch (e) {
        if (stopped || n !== asked) return;
        found = { releases: [], problems: [e.message] };
        if (!info) try { info = await call("/api/rip"); } catch { /* (said below) */ }
      }
      if (stopped || n !== asked) return;
      if (found.releases.length) choose(0); else if (typed) { ed = typed; draw(); } else blank();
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
      pick = null;
      ed = { artist: "", album: "", year: "", genre: "", disc: 1, discs: 1, release: "", group: "", disc_: drive.discid,
             tracks: drive.tracks.filter((t) => t.audio).map((t) => ({ n: t.n, title: `Track ${t.n}`, artist: "", recording: "", on: true, secs: t.secs })) };
      draw();
    }

    function choose(i) {
      pick = i;
      const r = found.releases[i];
      const audio = drive.tracks.filter((t) => t.audio);
      ed = { artist: r.artist, album: r.title, year: r.year || "", genre: r.genre || "", disc: r.disc || 1, discs: r.discs || 1,
             release: r.source === "musicbrainz" ? r.id : "", group: r.group || "", cover: !!r.cover, disc_: drive.discid,
             tracks: audio.map((t, k) => {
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
      const down = found?.problems?.length && !found.releases.length;      // (not "it isn't there": nobody could say)
      const rels = found?.releases || [];
      const relList = rels.map((r, i) => `<button type="button" class="rrel${i === pick ? " on" : ""}" data-pick="${i}">`
        + `<b>${esc(r.title)}</b><span>${esc(r.artist)}</span><span class="muted small">${esc([r.year, r.country, r.label, r.discs > 1 ? `Disc ${r.disc} of ${r.discs}` : "", r.format, r.source === "gnudb" ? "gnudb" : ""].filter(Boolean).join(" · "))}</span></button>`).join("");
      const how = !found ? "" : found.how === "disc" ? "Found on MusicBrainz by this disc's ID." : found.how === "toc" ? "Found on MusicBrainz by its track lengths (no disc ID there yet): check it's the right one."
        : found.how === "gnudb" ? "Not on MusicBrainz: found on gnudb. Check the names." : found.how === "search" ? "Found by searching MusicBrainz: check it's the right pressing."
        : down ? "Couldn't be looked up just now. Try again in a while, or rip it as it is."
        : "Not found. Search by name, type it in, or rip it as it is.";
      const cover = own ? `<img class="rcover" alt="Your cover picture" src="/api/rip/cover?own=${encodeURIComponent(own.token)}">`
        : ed?.release || ed?.group ? `<img class="rcover" alt="" src="/api/rip/cover?release=${encodeURIComponent(ed.release)}&group=${encodeURIComponent(ed.group)}">` : `<span class="rcover none">No cover</span>`;
      main.innerHTML = `
        <div class="rcard rdisc"><div><b>CD Drive</b> ${drivePick()} <span class="muted">${discLine}</span></div>
          <span class="sp"></span><button type="button" class="ghost small" data-r="scan">Look Again</button><button type="button" class="ghost small" data-r="eject">Eject</button>
          <p id="rArDisc" class="small muted"></p></div>
        ${note ? note : `
        <div class="rcard"><h2>Which Release</h2><p class="muted small">${esc(how)}${found?.problems?.length ? ` <span class="err">${esc(found.problems.join("; "))}</span>` : ""}</p>
          <div class="rrels">${relList}</div>
          <div class="rsearch"><input id="rSA" placeholder="Artist" value="${esc(pref.sa || ed?.artist || "")}" aria-label="Artist to search for"><input id="rSB" placeholder="Album" value="${esc(pref.sb || "")}" aria-label="Album to search for">
            <button type="button" class="ghost" data-r="search">Search</button><button type="button" class="ghost" data-r="blank">Type It In</button>${found?.problems?.length ? `<button type="button" class="ghost" data-r="retry">Try Again</button>` : ""}</div></div>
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
        <div class="rcard"><h2>Tracks <span class="sp"></span><button type="button" class="ghost small" data-r="all">All</button><button type="button" class="ghost small" data-r="none">None</button></h2>
          <table class="rtracks"><thead><tr><th></th><th>#</th><th>Title</th><th>Artist (if not the album's)</th><th>Length</th></tr></thead><tbody>
          ${ed.tracks.map((t, k) => `<tr><td><input type="checkbox" data-on="${k}"${t.on ? " checked" : ""} aria-label="Rip track ${t.n}"></td><td>${t.n}</td>`
            + `<td><input data-title="${k}" value="${esc(t.title)}" aria-label="Track ${t.n} title"></td><td><input data-artist="${k}" value="${esc(t.artist)}" placeholder="${esc(ed.artist)}" aria-label="Track ${t.n} artist"></td>`
            + `<td class="muted">${clock(t.secs)}</td></tr>`).join("")}
          </tbody></table></div>
        <div class="rcard"><h2>Rip To</h2>
          ${can.ripLibrary ? `<div class="rradio"><label><input type="radio" name="rDest" value="library"${dest === "library" ? " checked" : ""}${libOk ? "" : " disabled"}> <b>Library</b></label>
            ${libOk ? `<select id="rLib" aria-label="Music folder">${info.folders.map((f) => `<option value="${f.id}"${+pref.lib === f.id ? " selected" : ""}>${esc(f.name)}</option>`).join("")}</select>
            <label class="rchk"><input type="checkbox" id="rScan"${pref.scan === false ? "" : " checked"}> Tell Plex Now</label>` : `<span class="muted small">Plex's music folder isn't reachable from the server.</span>`}</div>` : ""}
          ${can.ripFolder ? `<div class="rradio"><label><input type="radio" name="rDest" value="folder"${dest === "folder" ? " checked" : ""}> <b>Folder</b></label>
            <span class="rpath" id="rPath">${esc(folder.folder)}</span><button type="button" class="ghost small" data-r="folder">Change Folder</button>
            <label class="rchk"><input type="checkbox" id="rAF"${pref.albumFolders === false ? "" : " checked"}> Artist and Album Folders</label></div>` : ""}
          <div class="rrow ropts"><label>Format<select id="rFmt">${fmts.map((f) => `<option value="${esc(f.key)}"${(pref.format || "flac") === f.key ? " selected" : ""}>${esc(f.label)}</option>`).join("")}</select></label>
            <label>Reading<select id="rCareful"><option value="1">Careful (Reads Twice)</option><option value="0"${pref.careful === false ? " selected" : ""}>Fast (Once, Retries Errors)</option></select></label>
            <label class="rchk"><input type="checkbox" id="rEject"${pref.eject ? " checked" : ""}> Eject When Done</label></div>
          <p class="muted small" id="rFmtNote"></p>
          <div class="rrow ropts"><label>Read Offset<input id="rOff" type="number" min="-3000" max="3000" step="1" inputmode="numeric" value="${drive.off ?? ""}" aria-describedby="rOffNote"></label>
            <label class="rchk"><input type="checkbox" id="rAR"${pref.ar === false ? "" : " checked"}> Check With AccurateRip</label></div>
          <p class="muted small" id="rOffNote"></p>
          <p class="rbtns"><button type="button" class="primary" data-r="rip">Rip CD</button></p></div>`}`;
      wire();
      fillAr();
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
      if (!box || !a || !b) { if (box) box.hidden = true; return; }
      if (key !== ownedFor) {
        ownedFor = key; owned = false;
        try { owned = (await call("/api/rip/owned", { artist: a, album: b })).owned; } catch { owned = false; }
      }
      if (stopped || ownedFor !== key || !$("#rOwned")) return;
      $("#rOwned").hidden = !owned;
      $("#rOwned").textContent = owned ? `Your library has ${b} by ${a} already. Ripping it again adds another copy; a file already there is never replaced.` : "";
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
      pref = { ...pref, drive: drive.drive, dest, lib: dest === "library" ? +$("#rLib").value : pref.lib, format: $("#rFmt").value, careful: $("#rCareful").value === "1",
               eject: $("#rEject").checked, ar: $("#rAR").checked, scan: $("#rScan") ? $("#rScan").checked : pref.scan, albumFolders: $("#rAF") ? $("#rAF").checked : pref.albumFolders };
      keep();
      const artist = ed.artist || "Unknown Artist";
      const job = { drive: drive.drive, dest, folder: "", libFolder: pref.lib ?? -1, format: pref.format, careful: pref.careful, scan: pref.scan !== false,
                    eject: !!pref.eject, albumFolders: pref.albumFolders !== false, offset: off, model: drive.model || "", accuraterip: pref.ar !== false,
                    album: { artist, album: ed.album || unknownAlbum(), year: parseInt(ed.year, 10) || null, genre: ed.genre, disc: ed.disc, discs: ed.discs,
                             release: ed.release, group: ed.group, discid: drive.discid, ownCover: own?.token || "" },
                    tracks: tracks.map((t) => ({ n: t.n, title: t.title || `Track ${t.n}`, artist: t.artist || artist, recording: t.recording })) };
      const why = PC.ripStart(JSON.stringify(job));
      if (why) return toast2(why);
      progress(JSON.parse(PC.ripStatus()));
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
    function progress(st) {
      if (!st || st.state === "idle") return;
      const going = st.state === "reading";
      const rows = (st.tracks || []).map((t) => `<tr class="rs-${esc(t.state)}"><td>${t.n}</td><td>${esc(t.title)}</td>`
        + `<td>${esc(STATE_WORD[t.state] || t.state)}${t.state === "reading" || t.state === "encoding" || t.state === "saving" ? ` <span class="muted">${Math.round(t.pct || 0)}%</span>` : ""}</td>`
        + `<td class="small">${t.report ? `<span class="${t.report === "Possible Errors" ? "err" : t.report === "Read Cleanly" ? "ok" : "warn"}">${esc(t.report)}</span>`
          + (t.bad ? ` · ${t.bad} unreadable sector${t.bad === 1 ? "" : "s"} left silent` : "") + (t.unsure ? ` · ${t.unsure} sector${t.unsure === 1 ? "" : "s"} unsure` : "")
          + (t.crc ? ` <span class="muted">CRC ${esc(t.crc)}</span>` : "") + arWord(t.ar, st) : ""}${t.error ? `${t.report ? " · " : ""}<span class="err">${esc(t.error)}</span>` : ""}</td></tr>`).join("");
      const head = going ? `Ripping <span class="n">${esc(st.album)}</span> by <span class="n">${esc(st.artist)}</span>`
        : st.state === "done" ? `${st.failed ? `${st.done} ripped, ${st.failed} failed` : `<span class="n">${esc(st.album)}</span> ripped`}`
        : st.state === "cancelled" ? `Cancelled${st.done ? `: ${st.done} track${st.done === 1 ? "" : "s"} finished and kept` : ""}`
        : `Couldn't rip it${st.error ? `: ${esc(st.error)}` : ""}`;
      const ar = st.ar || {};
      const arLine = ar.state === "asking" ? "Asking AccurateRip…"
        : ar.state === "found" ? (going ? `In AccurateRip: each track is checked as it's read (read offset ${signed(st.offset || 0)}).` : `AccurateRip: ${ar.matched} of ${ar.checked} track${ar.checked === 1 ? "" : "s"} accurate (read offset ${signed(st.offset || 0)}).`)
        : ar.state === "absent" ? "Not in AccurateRip, so there's nothing to check the rip against."
        : ar.state === "error" ? `Couldn't check with AccurateRip (${ar.error || "no answer"}).` : "";
      const suggest = typeof ar.suggest === "number" && !going
        ? `<p class="rwarn">These tracks match AccurateRip ${signed(ar.suggest - (st.offset || 0))} samples shifted. If this drive's read offset is really ${signed(ar.suggest)}, set it and rip again for files that match. (Another pressing of the same CD can also cause this.)
           ${st.model ? `<button type="button" class="ghost small" data-r="useoff" data-off="${ar.suggest}">Use ${signed(ar.suggest)} For This Drive</button>` : ""}</p>` : "";
      main.innerHTML = `<div class="rcard"><h2>${head}</h2>
        <div class="rbar"><i style="width:${Math.min(100, st.pct || 0)}%"></i></div>
        ${st.coverMissed ? `<p class="small warn">The cover picture couldn't be fetched, so these files have none.</p>` : ""}
        ${arLine ? `<p class="small ${ar.state === "found" && !going ? (ar.matched === ar.checked && ar.checked ? "ok" : "warn") : ar.state === "error" ? "err" : "muted"}">${esc(arLine)}</p>` : ""}${suggest}
        <p class="muted small">${st.dest === "library" ? "Into the library" : `Into ${esc(st.folder || "the folder")}`} · ${esc((info?.formats || []).find((f) => f.key === st.format)?.label || st.format)}</p>
        <table class="rtracks rprog"><tbody>${rows}</tbody></table>
        <p class="rbtns">${going ? `<button type="button" class="ghost" data-r="cancel">Cancel</button>`
          : `${st.dest === "folder" && st.done ? `<button type="button" class="ghost" data-r="open">Open Folder</button>` : ""}<button type="button" class="ghost" data-r="eject">Eject</button><button type="button" class="primary" data-r="scan">Rip Another</button>`}</p></div>`;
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
      const dr = $("#rDrive");
      if (dr) dr.onchange = () => { if ($("#rArtist")) read(); drive = drives.find((d) => d.drive === dr.value); pref.drive = drive.drive; keep(); if (drive.toc) { ed = null; lookup(); } else noDisc(); };
      const cf = $("#rCovFile"); if (cf) cf.onchange = () => takeCover(cf.files[0]);
      for (const id of ["#rArtist", "#rAlbum"]) { const x = $(id); if (x) x.onchange = () => checkOwned(); }
      root.querySelectorAll('input[name="rDest"]').forEach((x) => { x.onchange = fmtNote; });
      const f = $("#rFmt"); if (f) f.onchange = fmtNote;
    }

    async function act(k) {
      if (k === "scan") return scan();
      if (k === "eject") { PC.ripEject(drive?.drive || drives[0]?.drive || ""); main.innerHTML = `<p class="muted">Ejected. Put another CD in, then look again.</p>${again()}`; wire(); return; }
      if (k === "cancel") return PC.ripCancel();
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
      if (k === "blank") return blank();
      if (k === "retry") return lookup(last);
      if (k === "cover") return $("#rCovFile").click();
      if (k === "nocover") { own = null; read(); return draw(); }
      if (k === "skip") {
        const n = ++asked;
        if (!info) try { info = await call("/api/rip"); } catch { /* (FLAC alone is offered) */ }
        if (stopped || n !== asked) return;
        found = null;
        if (ed && ed.disc_ === drive.discid) return draw();
        return blank();
      }
      if (k === "search") {
        const a = $("#rSA").value.trim(), b = $("#rSB").value.trim();
        if (!b) return toast2("Type the album's name to search for");
        pref.sa = a; pref.sb = b; keep();
        return lookup({ artist: a, album: b });
      }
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

    return () => { stopped = true; window.ppeRip = before; };
  }

  window.StormRip = { mount };
})();
