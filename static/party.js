"use strict";
// Parties (2026-11-16, server side party.py): one person's player is the one playing, and the
// people they invite add songs to its queue, which everyone watching sees change.
//
// The same file serves two pages:
//   - the app (index.html): the Party sheet, opened from the Party button. Starting one, ending
//     it, saving it as a playlist, or joining someone else's and adding to it.
//   - party.html, which a party's link (/party/<CODE>) opens: the same sheet for someone with no
//     account on this server ("a guest"). It never plays a note of music - the music comes out
//     of the host's player - so there is no <audio> on that page at all.
//
// It keeps nothing: the queue it shows is the one the host's player already tells the server
// (remote.py), and the party itself lives in the server's memory until the host ends it.
const Party = (() => {
  // the app's page, or party.html (a guest's). The app's files are plain scripts whose top-level
  // `const`s (Player, esc...) are globals without being on `window`, so they're asked for by name.
  const inApp = typeof Player !== "undefined";
  // a song's TV icon, it has a music video (app.js mvTag): in the app only (a guest's page has no way to know)
  const mvTagIf = (t) => (inApp && typeof mvTag === "function" ? mvTag(t) : "");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const P = { code: null, view: null, v: -1, rv: -1, on: false, open: false, list: null, busy: false,
              results: null, term: "", tidalNote: "", want: null, find: false, edit: false };

  // ---------------------------------------------------------------- talking to the server
  async function ask(path, body) {
    const opt = body === undefined ? { cache: "no-store" }
      : { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", "X-PPE": "1" },
          body: JSON.stringify(body) };
    const r = await fetch(path, opt);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || `HTTP ${r.status}`); e.status = r.status; throw e; }
    return data;
  }
  const say = (msg, ms) => (typeof toast === "function" ? toast(msg, ms) : pageToast(msg, ms));
  function pageToast(msg, ms = 3500) {                 // (party.html: no app.js there)
    let t = $("#pyToast");
    if (!t) {
      t = document.createElement("div");
      t.id = "pyToast";
      t.className = "toast";
      t.setAttribute("role", "status");
      document.body.appendChild(t);
      document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") t.hidden = true; });
    }
    t.textContent = msg;
    // (14 Dec: a ✕, and a tap anywhere on it, puts it away: it has no button of its own to hit by mistake)
    const x = document.createElement("button");
    x.type = "button"; x.className = "toast-x"; x.textContent = "✕"; x.title = "Dismiss";
    if (x.setAttribute) x.setAttribute("aria-label", "Dismiss");
    t.appendChild(x);
    t.onclick = () => { clearTimeout(pageToast.tm); t.hidden = true; };
    t.hidden = !msg;
    clearTimeout(pageToast.tm);
    pageToast.tm = setTimeout(() => { t.hidden = true; }, ms);
  }
  function note(msg) {
    const el = $("#pyNote");
    if (!el) return;
    el.textContent = msg || "";
    el.hidden = !msg;
  }
  const $ = (sel, root) => (root || document).querySelector(sel);
  const fmt = (ms) => {
    const s = Math.round((ms || 0) / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  // Someone's picture: their Plex one for those with an account (the server fetches it: the page
  // only ever has this party's key for it), over the first letter of their name in a circle - the
  // same colours as the app's own (app.js avatar) - which is what shows if there's no picture.
  const AV = ["#c2410c", "#0f766e", "#7c3aed", "#be185d", "#1d4ed8", "#4d7c0f", "#b45309", "#0e7490"];
  const face = (name, pic, cls = "") => {
    const n = String(name || "?");
    let h = 0;
    for (const c of n) h = (h * 31 + c.charCodeAt(0)) % 997;
    const img = pic && P.code && !noFace.has(pic) ? `<img alt="" decoding="async" data-k="${esc(pic)}" src="/api/party/face?code=${encodeURIComponent(P.code)}&k=${encodeURIComponent(pic)}">` : "";
    return `<span class="py-av${cls ? ` ${cls}` : ""}" style="background:${AV[h % AV.length]}" aria-hidden="true">${esc(n.charAt(0).toUpperCase())}${img}</span>`;
  };
  // (a picture that can't load goes, and the letter under it shows)
  // (and isn't asked for again on every redraw)
  const noFace = new Set();
  document.addEventListener("error", (ev) => {
    if (!ev.target?.matches?.(".py-av img")) return;
    noFace.add(ev.target.dataset.k);
    ev.target.remove();
  }, true);

  // ---------------------------------------------------------------- what we know
  const me = () => P.view?.me || null;
  const hosting = () => !!me()?.host;
  const inParty = () => !!P.code && !!P.view;
  // Hosting, from the very device the party is on: then queueing here IS queueing the party.
  // Anyone else - a member, or the host browsing on another device while the party plays on the
  // Fold - is "away", and what they queue from the library goes to the party instead.
  const elsewhere = () => !!P.view?.deviceId && P.view.deviceId !== window.ppeRemote?.mine?.();
  const onThisPlayer = () => hosting() && !elsewhere();
  // (the host can keep adding to themself for a while: then everyone else's library is just theirs)
  const mayAdd = () => P.view?.mayAdd !== false;
  const away = () => inParty() && !onThisPlayer() && mayAdd();
  // A cover, always from this server: an album of the library by its key, or a song from Tidal
  // by the address of its cover there (the page isn't allowed to load images from anywhere else,
  // and /api/tidal/img is the owner's - a guest in a party has no account at all).
  const cover = (t, size) => {
    const q = `code=${encodeURIComponent(P.code)}&s=${size || 120}`;
    return t?.albumKey ? `/api/party/cover?${q}&a=${encodeURIComponent(t.albumKey)}`
      : t?.image ? `/api/party/cover?${q}&u=${encodeURIComponent(t.image)}` : "";
  };

  // ---------------------------------------------------------------- what the party starts on
  // A party can be made out of something already there, instead of having to play it first:
  //   "now"    whatever that player is playing (how it always worked)
  //   "queue"  this page's own play queue - only this page has it, so it's sent to the player
  //            (the same load Play on… sends) before the party is started
  //   "pl:<id>" one of their playlists - the server puts that on the player (app.py)
  const theQueue = () => (inApp && typeof S !== "undefined" && Array.isArray(S.pl?.queue) ? S.pl.queue : []);
  function playOpts() {
    const out = [["now", "Whatever's playing"]];
    const q = theQueue();
    if (P.want?.kind === "song") out.unshift(["song", `“${P.want.track.title || "This song"}”`]);   // (a song's ⋮)
    if (P.want?.kind === "album" || P.want?.kind === "artist") {   // (an album's ⋮, an artist's)
      const n = P.want.tracks.length, name = P.want.title || (P.want.kind === "album" ? "This album" : "This artist");
      out.unshift([P.want.kind, `${P.want.kind === "album" ? "The album " : ""}“${name}” (${n} ${n === 1 ? "song" : "songs"})`]);
    }
    if (q.length) out.push(["queue", `This queue (${q.length} ${q.length === 1 ? "song" : "songs"})`]);
    const lists = (typeof S !== "undefined" && Array.isArray(S.playlists) ? S.playlists : []);
    for (const p of lists) out.push([`pl:${p.id}`, p.title]);
    // asked for a playlist that isn't on the list (not loaded yet): still offer it
    if (P.want?.kind === "playlist" && !lists.some((p) => String(p.id) === String(P.want.id))) {
      out.push([`pl:${P.want.id}`, P.want.title || "That playlist"]);
    }
    return out;
  }
  const playNow = () => (["song", "album", "artist", "queue"].includes(P.want?.kind) ? P.want.kind
    : P.want?.kind === "playlist" ? `pl:${P.want.id}` : "now");
  // the name to suggest: what it was asked for from (the person can change it, and an empty one
  // becomes the playlist's name on the server, or "<their name>'s Party")
  const suggestName = () => (["playlist", "album", "artist"].includes(P.want?.kind) ? (P.want.title || "")
    : P.want?.kind === "queue" ? ((typeof S !== "undefined" && !(typeof Player !== "undefined" && Player.fromLocal?.()) && S.pl?.from) || "").replace(/^Playlist: /, "") : "");
  // This page's queue, onto the player that's about to host: songs on this phone stay on it
  // (local.js), as everywhere else. Nothing to do if this page is the player.
  async function sendQueue(did) {
    if (did === window.ppeRemote?.mine?.()) return;
    const all = theQueue();
    await loadOn(did, all, S.pl.i | 0, (typeof Player !== "undefined" && Player.fromLocal?.() ? (window.StormAmpPC ? "This PC" : "On This Phone") : S.pl.from) || "Queue", !!(typeof S !== "undefined" && S.mode?.shuffle));
    const keep = all.filter((t) => t && !t.local && t.ratingKey);
    if (keep.length < all.length) {
      say(`${all.length - keep.length} song${all.length - keep.length === 1 ? "" : "s"} on this phone left out: they only play here`, 6000);
    }
  }

  // A song's or an album's ⋮ › Start a Party…: its songs, on the player that's about to host,
  // before it starts
  async function sendList(did, tracks, from) {
    if (did === window.ppeRemote?.mine?.()) return Player.playQueue(tracks, 0, from);
    if (tracks.every((t) => t.local)) throw new Error("Songs on this phone only play here: choose this phone to start the party on");
    await loadOn(did, tracks, 0, from, false);
  }

  // A list onto another player, from song `at` (phone songs left out: they only play here)
  async function loadOn(did, all, at, from, shuffled) {
    const keep = all.filter((t) => t && !t.local && t.ratingKey);
    if (!keep.length) throw new Error("Nothing in this queue can play on another player");
    at = Math.max(0, Math.min(at | 0, all.length - 1));
    let i = keep.indexOf(all[at]);
    if (i < 0) i = Math.max(0, keep.indexOf(all.slice(at + 1).find((t) => t && !t.local)));
    const a = Math.max(0, i - 50);                   // (the part around it, as remote.js sends one)
    await ask("/api/remote/command", { to: did, cmd: "load", arg: {
      tracks: keep.slice(a, i + 1000), index: i - a, from, shuffled, at: 0, play: true } });
  }

  // ---------------------------------------------------------------- the party's own screen
  function sheet() {
    let el = $("#partySheet");
    if (!el) {
      el = document.createElement("section");
      el.id = "partySheet";
      el.className = "py-sheet";
      el.setAttribute("aria-label", "Party");
      el.hidden = true;
      document.body.appendChild(el);
      el.addEventListener("click", click);
      el.addEventListener("submit", (ev) => { ev.preventDefault(); if (ev.target.id === "pyFind") find(); });
      el.addEventListener("input", (ev) => {
        if (ev.target.id !== "pyQ") return;
        P.term = ev.target.value;
        if (!P.term && P.results) { P.results = null; P.tidalNote = ""; render(); }
      });
      if (inApp) swipeAway(el);
    }
    return el;
  }

  // On a phone the sheet swipes down to close, as Now Playing does (player.js): from its top, or
  // anywhere once its list is scrolled to the top. It follows the finger; a flick does it too.
  function swipeAway(el) {
    let g = null;
    const phone = () => !matchMedia("(min-width: 760px)").matches;
    const set = (y, anim) => {
      el.style.transition = anim ? "transform .22s ease-out" : "none";
      el.style.transform = y ? `translateY(${y}px)` : "";
    };
    const scrolled = (t) => {
      for (; t && t !== el; t = t.parentElement) if (t.scrollTop > 0) return true;
      return false;
    };
    el.addEventListener("touchstart", (ev) => {
      g = null;
      if (!phone() || ev.touches.length !== 1 || ev.target.closest("input, select, textarea") || scrolled(ev.target)) return;
      const p = ev.touches[0];
      g = { x0: p.clientX, y0: p.clientY, on: false, v: 0, ly: p.clientY, lt: ev.timeStamp };
    }, { passive: true });
    document.addEventListener("touchmove", (ev) => {
      if (!g) return;
      const p = ev.touches[0], dx = p.clientX - g.x0, dy = p.clientY - g.y0;
      if (!g.on) {
        if (Math.abs(dy) < 12 && Math.abs(dx) < 12) return;
        if (Math.abs(dx) > Math.abs(dy) || dy < 0) { g = null; return; }   // (a scroll, not this)
        g.on = true;
        P.dragging = true;
      }
      if (ev.cancelable) ev.preventDefault();
      const dt = ev.timeStamp - g.lt;
      if (dt > 0) { g.v = (p.clientY - g.ly) / dt; g.ly = p.clientY; g.lt = ev.timeStamp; }
      set(Math.max(0, dy));
    }, { passive: false });
    const end = () => {
      const d = g; g = null;
      if (!d?.on) return;
      P.dragging = false;
      const y = new DOMMatrix(getComputedStyle(el).transform).m42, h = el.offsetHeight || innerHeight;
      const shut = d.v > 0.5 || (d.v > -0.3 && y > h * 0.25);
      set(shut ? h : 0, true);
      setTimeout(() => {
        if (g) return;
        if (shut) P.open = false;
        if (shut || P.redraw) { P.redraw = false; render(); }
        set(0);
      }, 240);
    };
    document.addEventListener("touchend", end);
    document.addEventListener("touchcancel", end);
  }

  function render() {
    partyBar();                                        // (not the sheet: safe mid-swipe)
    // (mid-swipe, a redraw would swap out what the finger is on and the drag would stall: after)
    if (P.dragging) { P.redraw = true; return; }
    mark();                                            // (the Party button lights while a party's on)
    const el = sheet();
    if (!P.open) { el.hidden = true; document.body.classList.remove("party-open"); return; }
    el.hidden = false;
    document.body.classList.add("party-open");
    // it redraws whole whenever the party changes, so keep what the person was doing: where
    // they'd scrolled to, what they'd typed, and the box they were typing in
    const was = $(".py-body", el), top = was ? was.scrollTop : 0;
    const had = document.activeElement && el.contains(document.activeElement) ? document.activeElement.id : "";
    el.innerHTML = inParty() ? partyHtml() : startHtml();
    const body = $(".py-body", el);
    if (body && top) body.scrollTop = top;
    for (const img of el.querySelectorAll("img.py-art, img.py-nowart")) {
      img.addEventListener("error", () => { img.removeAttribute("src"); img.classList.add("py-noart"); });
    }
    const q = $("#pyQ", el);
    if (q) { q.value = P.term; }
    if (had) { const back = $("#" + had, el); if (back) { back.focus(); if (back.setSelectionRange && back.value) back.setSelectionRange(back.value.length, back.value.length); } }
    note("");
  }

  // In the app the sheet sits over the screens, so the way back to the library has to be
  // obvious: a Close button in words (Escape and a tap outside do it too, below).
  const closeBtn = inApp ? '<button type="button" class="ghost py-close" data-py="close">Close</button>' : "";

  // Who can join, who can add, who can play next, and guests' Tidal: chosen at the start, and the
  // host can change them while it's on (Party Settings). `v`: the party now, or nothing (starting).
  function settingsRows(v) {
    const sel = (id, label, cur, opts) => `<label class="py-row"><span>${label}</span><select id="${id}" aria-label="${label}">
      ${opts.map(([k, t]) => `<option value="${k}"${k === cur ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    return `${sel("pyWho", "Who can join", v?.who || "server", [["server", "People on this StormAmp"], ["link", "Anyone with the link"]])}
      ${sel("pyAdders", "Who can add songs", v?.adders || "all", [["all", "Everyone in the party"], ["host", "Only me, for now"]])}
      ${sel("pyNext", "Who can play next", v?.next || "host", [["host", "Only me"], ["all", "Anyone in the party"]])}
      ${hostTidal() ? `<label class="py-row py-check"><input type="checkbox" id="pyGTidal"${v?.guestTidal ? " checked" : ""}>
        <span>Guests can search Tidal <span class="muted small">(those with the link and no account: for this
        party only, and only while it's on)</span></span></label>` : ""}`;
  }
  // (only a host who can search and play Tidal can lend it to guests: the server checks too)
  const hostTidal = () => typeof S !== "undefined" && !!(S.can?.tidalSearch && S.can?.tidalPlay);
  function editHtml(v) {
    return `<div class="py-edit"><strong class="py-sub">Party Settings</strong>
      <label class="py-row"><span>Name</span><input id="pyTitle" maxlength="60" value="${esc(v.title)}" aria-label="What to call the party"></label>
      ${settingsRows(v)}
      <p class="muted small">Closing it to guests takes any guests out of it. Changes show for everyone at once.</p>
      <div class="py-acts"><button type="button" class="primary" data-py="savesettings">Save Settings</button>
        <button type="button" class="ghost" data-py="editoff">Cancel</button></div></div>`;
  }

  function startHtml() {
    // In the app, and not in a party: start one on a player of yours, or join one here.
    const players = (P.list?.players || []);
    const others = (P.list?.parties || []).filter((x) => !x.hosting);
    const playing = players.filter((d) => d.playing);
    return `<div class="py-head"><strong>Party</strong>${closeBtn}</div>
      <div class="py-body">
        <p class="muted small">A party lets the people you invite add songs to whatever one of your players
          is playing. Everyone sees the queue change as it happens; playing, pausing and skipping stay yours.</p>
        <p class="muted small">It can start on what that player is already playing, or turn this queue or one
          of your playlists into a party: it's put on, then the party opens on it.</p>
        ${players.length ? `<label class="py-row"><span>On</span><select id="pyDev" aria-label="Which player">
            ${players.map((d) => `<option value="${esc(d.id)}"${d.playing && d === playing[0] ? " selected" : ""}>${esc(d.name)}${d.playing ? " (playing)" : ""}</option>`).join("")}
          </select></label>
          <label class="py-row"><span>Playing</span><select id="pyPlay" aria-label="What the party starts on">
            ${playOpts().map(([v, t]) => `<option value="${esc(v)}"${v === playNow() ? " selected" : ""}>${esc(t)}</option>`).join("")}
          </select></label>
          <label class="py-row"><span>Name</span><input id="pyTitle" maxlength="60" placeholder="My Party"
            value="${esc(suggestName())}" aria-label="What to call the party"></label>
          ${settingsRows(null)}
          <p class="muted small">Anyone with the link joins with no account, and can see and add songs only.
            A link never plays this server's music to them: it comes out of your player.</p>
          <div class="py-acts"><button type="button" class="primary" data-py="start">Start Party</button></div>`
        : `<p class="muted">Open StormAmp on the device you want the music to come out of (this browser counts),
             then start the party on it. Your players show here while they're open.</p>`}
        ${others.length ? `<div class="py-sep"></div><strong class="py-sub">Parties on now</strong>
          ${others.map((x) => `<div class="py-line"><span class="py-main"><span>${esc(x.title)}</span>
            <span class="muted small">${esc(x.host)} · ${x.people} ${x.people === 1 ? "person" : "people"}</span></span>
            <button type="button" class="ghost" data-py="join" data-code="${esc(x.code)}">${x.in ? "Open" : "Join"}</button></div>`).join("")}` : ""}
        <div class="py-sep"></div>
        <label class="py-row"><span>Party code</span><input id="pyCode" maxlength="8" placeholder="ABC123"
          autocomplete="off" spellcheck="false" aria-label="A party's code"></label>
        <div class="py-acts"><button type="button" class="ghost" data-py="joincode">Join by Code</button></div>
        <p class="py-note muted small" id="pyNote" hidden></p>
      </div>`;
  }

  function partyHtml() {
    const v = P.view, st = v.player.state || {}, cur = st.track || null;
    const q = v.queue || { tracks: [], index: 0 };
    const upNext = q.tracks.map((t, n) => ({ t, n })).filter((x) => x.n > q.index);
    const people = v.people.map((x) => `<span class="py-who${x.here ? "" : " away"}">${face(x.name, x.pic)}${esc(x.name)}${x.host ? " (host)" : ""}${
      hosting() && !x.host && x.mid ? `<button type="button" class="py-kick" data-py="kick" data-mid="${esc(x.mid)}"
        title="Take ${esc(x.name)} out of the party" aria-label="Take ${esc(x.name)} out of the party">✕</button>` : ""}</span>`).join("");
    const mine = (t) => hosting() || !!t.mine;         // (the server says whose each add is)
    // (into a playlist: a song of the library, for someone with playlists - not a guest. Tidal's
    // songs can't go into a Plex playlist, so the app's own menus don't offer it for them either)
    const toPl = (t, n) => (inApp && !me()?.guest && typeof addToPlaylist === "function" && /^\d+$/.test(String(t?.ratingKey || ""))
      ? `<button type="button" class="ghost icon py-topl" data-py="topl" data-n="${n}" title="Add to a Playlist"
          aria-label="Add ${esc(t.title || "it")} to a playlist">+</button>` : "");
    const row = (x) => `<li class="py-q${x.n === q.index ? " playing" : ""}">
      ${cover(x.t) ? `<img class="py-art" src="${esc(cover(x.t))}" alt="" loading="lazy">` : '<span class="py-art"></span>'}
      <span class="py-main"><span>${mvTagIf(x.t)}${esc(x.t.title)}</span>
        <span class="muted small">${esc(x.t.artist)}${x.t.by ? ` · added by ${face(x.t.by, x.t.byPic, "py-av-s")}${esc(x.t.by)}` : ""}</span></span>
      <span class="muted small py-dur">${fmt(x.t.duration)}</span>
      ${toPl(x.t, x.n)}
      ${mine(x.t) ? `<button type="button" class="ghost icon" data-py="take" data-key="${esc(x.t.ratingKey)}"
        title="Take it out of the queue" aria-label="Take ${esc(x.t.title)} out of the queue">✕</button>` : ""}</li>`;
    const waiting = (v.waiting || []);
    const waitHtml = waiting.length ? `<div class="py-wait"><strong class="py-sub">Waiting for ${esc(v.player.name)}</strong>
        <p class="muted small">${v.player.live ? "Added, but it hasn't put them in the queue yet."
          : `${esc(v.player.name)} isn't answering just now - asleep, or StormAmp isn't open on it. It gets these when it's back.`}</p>
        <ol class="py-list">${waiting.map((w) => `<li class="py-q waiting"><span class="py-art"></span>
          <span class="py-main"><span>${esc(w.title || "A song")}</span>
            <span class="muted small">${esc(w.artist || "")}${w.by ? ` · added by ${esc(w.by)}` : ""}</span></span>
          ${mine(w) ? `<button type="button" class="ghost icon" data-py="take" data-key="${esc(w.ratingKey)}"
            title="Take it back" aria-label="Take ${esc(w.title || "it")} back">✕</button>` : ""}</li>`).join("")}</ol></div>` : "";
    return `<div class="py-head"><strong>${esc(v.title)}</strong>
        <span class="muted small py-code">${esc(v.code)}</span>${closeBtn}</div>
      <div class="py-body">
        <div class="py-now">
          ${cover(cur, 240) ? `<img class="py-nowart" src="${esc(cover(cur, 240))}" alt="">` : '<span class="py-nowart"></span>'}
          <span class="py-main">
            <span class="muted small">${v.player.live ? (st.playing ? "Playing on" : "Paused on") : "Not answering:"} ${esc(v.player.name)}</span>
            <strong>${cur ? esc(cur.title) : "Nothing playing yet"}</strong>
            <span class="muted small">${cur ? esc(cur.artist || "") : ""}</span></span>
          ${cur ? toPl(nowTrack(), "now") : ""}
        </div>
        <p class="muted small py-people">${people}</p>
        ${hosting() ? `<div class="py-acts">${findBtn()}
            <button type="button" class="ghost" data-py="copy">Copy Link</button>
            <button type="button" class="ghost" data-py="save">Save As Playlist</button>
            <button type="button" class="ghost" data-py="edit">Party Settings</button>
            <button type="button" class="ghost" data-py="end">End Party</button></div>
          ${P.edit ? editHtml(v) : ""}
          ${searching() ? "" : `<p class="muted small">${v.who === "link" ? `Anyone with <code>${esc(location.origin)}/party/${esc(v.code)}</code>, or the code <strong>${esc(v.code)}</strong>, can join and add songs.`
            : `People signed in to this StormAmp can join from their Party button, or with the code <strong>${esc(v.code)}</strong>.`}</p>`}`
          : `<div class="py-acts">${findBtn()}<button type="button" class="ghost" data-py="leave">Leave Party</button></div>`}
        ${!mayAdd() ? `<p class="muted small">${esc(v.host)} is the only one adding songs just now.</p>`
          : inApp && !searching() ? `<p class="muted small">Find songs the way you always do - search, a playlist, an album.
            ${onThisPlayer() ? "What you queue here is the party's queue: this is the player it's on."
              : `Their ⋮ says ${esc(P.view?.mayNext ? "Add to the Party and Play Next in the Party" : "Add to the Party")}.`}</p>` : ""}
        ${showFind() ? `<form id="pyFind" class="py-find"><input id="pyQ" type="search" placeholder="Search for a song to add"
            autocomplete="off" spellcheck="false" aria-label="Search for a song to add">
          <button type="submit" class="primary">Search</button></form>` : ""}
        <p class="py-note muted small" id="pyNote" hidden></p>
        ${showFind() && P.results ? resultsHtml() : ""}
        ${waitHtml}
        <strong class="py-sub">Up next${upNext.length ? ` (${upNext.length})` : ""}</strong>
        <ol class="py-list">${upNext.length ? upNext.map(row).join("")
          : `<li class="muted small">Nothing queued up yet.${inApp ? "" : " Search for a song and add it."}</li>`}</ol>
        ${inApp ? '<p class="muted small">Close this and carry on in the library: the party keeps going, and\n          what you add there goes to it. The Party button brings this back.</p>' : ""}
      </div>`;
  }

  // Searching from the party screen itself. A guest's page is only this, so it's always there;
  // in the app the library is a tap away, so it waits behind a Search button.
  const showFind = () => mayAdd() && (!inApp || P.find);
  const searching = () => inApp && showFind();      // (in the app: then search sits under the buttons)
  const findBtn = () => (inApp && mayAdd()
    ? `<button type="button" class="ghost" data-py="find">${P.find ? "Hide Search" : "Search"}</button>`
    : "");

  // Plex's songs fold away when Tidal was searched too, as in the library's search, and the same choice (app.js PlexFold;
  // a guest's page has no app.js and no account, so there it's kept on their device)
  const plexShut = () => { if (typeof PlexFold !== "undefined") return PlexFold.shut("search");
    try { return localStorage.getItem("pyPlexShut") === "1"; } catch { return !!P.plexShut; } };
  function plexToggle() {
    if (typeof PlexFold !== "undefined") PlexFold.toggle("search");
    else { const on = !plexShut(); P.plexShut = on; try { localStorage.setItem("pyPlexShut", on ? "1" : "0"); } catch {} }
    render();
    $("#pyPlex")?.focus({ preventScroll: true });
  }
  function resultsHtml() {
    const line = (t, where) => `<li class="py-q">
      ${cover(t) ? `<img class="py-art" src="${esc(cover(t))}" alt="" loading="lazy">` : '<span class="py-art"></span>'}
      <span class="py-main"><span>${where ? "" : mvTagIf(t)}${esc(t.title)}</span>
        <span class="muted small">${esc(t.artist)}${t.album ? ` · ${esc(t.album)}` : ""}${where ? ` · ${esc(where)}` : ""}</span></span>
      ${P.view?.mayNext ? `<button type="button" class="ghost" data-py="next" data-key="${esc(t.ratingKey)}"
        title="Put it in next, before what's queued">Next</button>` : ""}
      <button type="button" class="ghost" data-py="add" data-key="${esc(t.ratingKey)}">Add</button></li>`;
    const lib = P.results.tracks || [], td = P.results.tidal || [];
    if (!lib.length && !td.length) return '<p class="muted small">Nothing found. Try fewer words.</p>';
    const shut = plexShut(), n = lib.length;
    if (n && (td.length || P.tidalNote)) return `<strong class="py-sub">Found</strong>
      <h4 class="br-sec plex-fold"><button type="button" id="pyPlex" data-py="plex" aria-expanded="${!shut}" title="${shut ? "Show" : "Hide"} what Plex has"><span
        class="svc-chev" aria-hidden="true">${shut ? "▸" : "▾"}</span>On Plex <span class="muted small">${shut ? "hidden: " : ""}${n} ${n === 1 ? "result" : "results"}</span></button></h4>
      ${shut ? "" : `<ol class="py-list">${lib.map((t) => line(t, "")).join("")}</ol>`}
      ${td.length ? `<h4 class="br-sec">On Tidal</h4><ol class="py-list">${td.map((t) => line(t, "Tidal")).join("")}</ol>` : ""}
      ${P.tidalNote ? `<p class="muted small">${esc(P.tidalNote)}</p>` : ""}`;
    return `<strong class="py-sub">Found</strong><ol class="py-list">
      ${lib.map((t) => line(t, "")).join("")}${td.map((t) => line(t, "Tidal")).join("")}</ol>
      ${P.tidalNote ? `<p class="muted small">${esc(P.tidalNote)}</p>` : ""}`;
  }

  // ---------------------------------------------------------------- doing things
  async function click(ev) {
    const b = ev.target.closest("[data-py]");
    if (!b) return;
    ev.stopPropagation();
    const what = b.dataset.py;
    if (P.busy) return;
    P.busy = true;
    b.disabled = true;
    try {
      if (what === "close") { P.open = false; render(); }
      else if (what === "find") { P.find = !P.find; render(); $("#pyQ")?.focus(); }
      else if (what === "plex") plexToggle();
      else if (what === "edit") { P.edit = !P.edit; render(); }
      else if (what === "editoff") { P.edit = false; render(); }
      else if (what === "savesettings") await saveSettings();
      else if (what === "start") await start();
      else if (what === "join") await join(b.dataset.code);
      else if (what === "joincode") await join(($("#pyCode")?.value || "").trim());
      else if (what === "add") await add(b.dataset.key);
      else if (what === "next") await add(b.dataset.key, true);
      else if (what === "take") await take(b.dataset.key);
      else if (what === "kick") await kick(b.dataset.mid);
      else if (what === "topl") await toPlaylist(b.dataset.n);
      else if (what === "leave") await leave();
      else if (what === "end") await end();
      else if (what === "save") await save();
      else if (what === "copy") await copyLink();
    } catch (e) {
      note(e.message);
      say(e.message, 6000);
    } finally {
      P.busy = false;
      b.disabled = false;
    }
  }

  async function start() {
    const did = $("#pyDev")?.value, title = $("#pyTitle")?.value || "", who = $("#pyWho")?.value || "server";
    const play = $("#pyPlay")?.value || "now";
    if (!did) throw new Error("Which player should the music come out of?");
    const body = { device: did, title, who, next: $("#pyNext")?.value || "host",
                   adders: $("#pyAdders")?.value || "all", guestTidal: !!$("#pyGTidal")?.checked };
    if (play.startsWith("pl:")) body.playlist = play.slice(3);   // (the server puts it on the player)
    else if (play === "queue") await sendQueue(did);             // (only this page has this queue)
    else if (play === "song" && P.want?.track) await sendList(did, [P.want.track], P.want.track.album || "Party");
    else if ((play === "album" || play === "artist") && P.want?.tracks?.length) await sendList(did, P.want.tracks, P.want.title || "Party");
    took(await ask("/api/party/start", body));
    P.want = null;
    say("Party started");
  }

  async function saveSettings() {
    const who = $("#pyWho")?.value || P.view.who;
    const guests = (P.view.people || []).filter((x) => x.guest).length;
    if (P.view.who === "link" && who === "server" && guests && typeof dialog === "function") {
      const sure = await dialog("Close the Party to Guests?",
        `<p>${guests} ${guests === 1 ? "guest is" : "guests are"} in it with the link. They'll be taken out, and the link stops working.</p>`,
        { ok: "Close to Guests" });
      if (!sure) return;
    }
    const r = await ask("/api/party/settings", { code: P.code, title: $("#pyTitle")?.value || "", who,
      next: $("#pyNext")?.value, adders: $("#pyAdders")?.value, guestTidal: !!$("#pyGTidal")?.checked });
    P.edit = false;
    took(r);
    say(r.guestsOut ? `Saved. ${r.guestsOut} ${r.guestsOut === 1 ? "guest" : "guests"} taken out` : "Party settings saved");
  }

  async function join(code) {
    if (!code) throw new Error("Type the party's code");
    took(await ask("/api/party/join", { code }));
    say(`Joined ${P.view.title}`);
  }

  async function add(key, next) {
    const t = (P.results?.tracks || []).concat(P.results?.tidal || []).find((x) => x.ratingKey === key);
    if (!t) throw new Error("Search again: that song's gone from the list");
    took(await ask("/api/party/add", { code: P.code, tracks: [t], next: !!next }));
    say(`${next ? "Next up" : "Added"}: “${t.title}”${P.view?.player?.live ? "" : ` · waiting for ${P.view?.player?.name || "the player"}`}`);
  }

  async function take(key) {
    took(await ask("/api/party/remove", { code: P.code, key }));
    say("Taken out of the queue");
  }

  // The song playing: the queue's own copy of it (all of what it carries), else what the player said
  function nowTrack() {
    const q = P.view?.queue || { tracks: [], index: 0 }, cur = P.view?.player?.state?.track;
    const t = q.tracks[q.index];
    return t && cur && String(t.ratingKey) === String(cur.ratingKey) ? t : cur;
  }
  async function toPlaylist(n) {
    const t = n === "now" ? nowTrack() : P.view?.queue?.tracks?.[+n];
    if (!t) return;
    const { by, mine, ...song } = t;                   // (the party's notes on it aren't the song's)
    await addToPlaylist([song]);
    // (the editor, opened with it added: the party screen would sit over it)
    if (typeof S !== "undefined" && S.app !== "play" && S.ed) { P.open = false; render(); }
  }

  async function kick(mid) {
    const x = (P.view?.people || []).find((p) => p.mid === mid);
    if (!x) return;
    const more = x.guest ? " As a guest they could come back with the link as someone new: closing the party to guests (Party Settings) stops that."
      : " They can't join it again.";
    const sure = typeof dialog === "function"
      ? await dialog(`Take ${x.name} Out of the Party?`, `<p>They're out of it at once.${esc(more)}</p>`, { ok: "Take Out" })
      : confirm(`Take ${x.name} out of the party?${more}`);
    if (!sure) return;
    const r = await ask("/api/party/kick", { code: P.code, member: mid });
    took(r);
    say(`${r.out} is out of the party`);
  }

  async function leave() {
    await ask("/api/party/leave", { code: P.code });
    stop();
    if (inApp) { await refreshList(); render(); }
    else { gone("You've left the party."); }
  }

  async function end() {
    const sure = typeof dialog === "function"
      ? await dialog("End Party?", "<p>The music carries on. Nobody can add to it any more.</p>", { ok: "End Party" })
      : confirm("End the party? The music carries on, but nobody can add to it any more.");
    if (!sure) return;
    await ask("/api/party/end", { code: P.code });
    stop();
    say("Party ended");
    if (inApp) { await refreshList(); render(); } else gone("The party is over.");
  }

  async function save() {
    const r = await ask("/api/party/save", { code: P.code, title: P.view.title });
    say(`Saved “${r.title}” — ${r.count} ${r.count === 1 ? "song" : "songs"}`);
    if (inApp && typeof loadPlaylists === "function") { try { await loadPlaylists(); } catch {} }
  }

  async function copyLink() {
    const link = `${location.origin}/party/${P.code}`;
    try { await navigator.clipboard.writeText(link); say("Link copied"); }
    catch { note(link); }
  }

  async function find() {
    const text = ($("#pyQ")?.value || "").trim();
    if (text.length < 2) return note("Type at least 2 characters");
    note("Searching…");
    try {
      const r = await ask(`/api/party/search?code=${encodeURIComponent(P.code)}&q=${encodeURIComponent(text)}`);
      P.results = r;
      P.term = text;
      P.tidalNote = r.tidalError ? `Tidal: ${r.tidalError}` : "";
      render();
    } catch (e) { note(e.message); }
  }

  // ---------------------------------------------------------------- following the party
  function took(view) {
    P.code = view.code;
    P.view = view;
    P.v = view.ver;
    P.rv = view.remoteVer;
    if (!P.on) { P.on = true; loop(); }
    render();
  }
  function stop() {
    P.on = false;
    P.code = null;
    P.view = null;
    P.v = -1;
    P.rv = -1;
    P.results = null;
  }
  async function loop() {
    const mine = P.code;
    while (P.on && P.code === mine) {
      try {
        const r = await ask(`/api/party/poll?code=${encodeURIComponent(mine)}&v=${P.v}&rv=${P.rv}`);
        if (!P.on || P.code !== mine) return;
        if (r.ended) {
          stop();
          if (inApp) { await refreshList(); render(); say("The party is over"); }
          else gone("The party is over.");
          return;
        }
        P.v = r.ver;
        P.rv = r.otherVer;
        if (r.view) { P.view = r.view; render(); }
      } catch (e) {
        if (e.status === 403 || e.status === 404) {
          const out = e.status === 403 && /took you out/.test(e.message);
          if (out && !inApp) { try { localStorage.setItem(`pyOut:${mine}`, "1"); } catch { /* (still out) */ } }
          stop();
          if (inApp) { await refreshList(); render(); if (out) say(e.message, 7000); }
          else gone(out ? `${e.message}.` : "You're not in the party any more.");
          return;
        }
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  }

  // ---------------------------------------------------------------- the app's Party button
  async function refreshList() {
    try { P.list = await ask("/api/party/list"); } catch { P.list = null; }
  }
  // `want`: {kind: "queue"}, {kind: "playlist", id, title}, {kind: "song", track} or {kind:
  // "album" / "artist", title, tracks} - the play queue's Start Party and a playlist's, song's,
  // album's or artist's ⋮ open the sheet with it chosen, so it's one step from there.
  async function openPanel(want) {
    if (P.open && !P.code && !want) { P.open = false; return render(); }
    P.want = want || null;
    P.open = true;
    if (!inParty()) {
      await refreshList();
      const mine = (P.list?.parties || []).find((x) => x.hosting || x.in);
      if (mine) { try { took(await ask(`/api/party/view?code=${encodeURIComponent(mine.code)}`)); } catch {} }
    }
    render();
    // already hosting one: a party is one each, so it can't be started from something else yet
    if (want && inParty() && hosting()) {
      say(`You're already hosting “${P.view.title}”. End it to start one from something else.`, 7000);
    }
  }
  // Already in one when the app opens: follow it, so the Party button says so and the queue
  // everyone else sees is kept up to date.
  async function joinLink(code) {
    code = String(code || "").toUpperCase();
    P.open = true;
    try {
      took(await ask("/api/party/join", { code }));
      say(`You're in ${P.view.title}`);
    } catch (e) {
      say(e.message, 7000);
      await refreshList();
      render();
    }
  }
  async function startUp() {
    if (!inApp) return;
    await refreshList();
    const mine = (P.list?.parties || []).find((x) => x.hosting || x.in);
    if (!mine) return mark();
    try {
      const view = await ask(`/api/party/view?code=${encodeURIComponent(mine.code)}`);
      P.code = view.code; P.view = view; P.v = view.ver; P.rv = view.remoteVer;
      if (!P.on) { P.on = true; loop(); }
    } catch {}
    mark();
  }
  function mark() {
    for (const b of document.querySelectorAll(".js-party")) b.classList.toggle("on", inParty());
    partyBar();
  }

  // ---------------------------------------------------------------- the party bar
  // In a party that isn't playing on this device, with nothing of this device's own playing (no
  // player bar, not controlling another player): a small bar in the player's place with the
  // party's song, and no controls - it isn't this device's to play. Tapping it opens the party.
  // Play Here (or anything else played on this device) brings the player bar back in its place;
  // when that's stopped, this comes back while the party's on. It's a bar of its own, so nothing
  // of the party's is ever left in the player's.
  function partyBar() {
    if (!inApp) return;
    const pl = $("#player"), rb = $("#rbar");
    const show = inParty() && !onThisPlayer() && (!pl || pl.hidden) && (!rb || rb.hidden);
    let bar = $("#pybar");
    if (!bar) {
      if (!show) return;
      bar = document.createElement("footer");
      bar.id = "pybar";
      bar.className = "pybar";
      bar.hidden = true;
      bar.innerHTML = `<button type="button" class="pybar-go" aria-label="Open the party">
        <img class="art pybar-art" alt="" decoding="async" hidden><span class="art pybar-art pybar-none"></span>
        <span class="pybar-meta"><span class="pybar-title"></span><span class="muted small pybar-sub"></span>
          <span class="pybar-where"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21 11 7l5 5z"/><path d="M15 3v2M19 5l-1.5 1.5M21 9h-2"/></svg><span></span></span></span>
        <svg class="pybar-up" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg></button>`;
      bar.querySelector("button").onclick = () => openPanel();
      if (rb || pl) (rb || pl).after(bar); else document.body.appendChild(bar);
    }
    if (!show) { bar.hidden = true; return; }
    const st = P.view.player?.state || {}, t = nowTrack();
    const title = t ? t.title || "A song" : "Nothing playing just now";
    const sub = t ? [t.artist, st.playing === false ? "paused" : ""].filter(Boolean).join(" · ") : "";
    const where = `${P.view.title}${P.view.player?.name ? ` · on ${P.view.player.name}` : ""}`;
    const src = t ? cover(t, 120) : "";
    // (only what changed is touched: the cover isn't reloaded on every update, so no flicker)
    const set = (sel, text) => { const e = bar.querySelector(sel); if (e.textContent !== text) e.textContent = text; };
    set(".pybar-title", title);
    set(".pybar-sub", sub);
    set(".pybar-where > span", where);
    const img = bar.querySelector("img.pybar-art");
    if (src) { if (img.getAttribute("src") !== src) img.src = src; img.hidden = false; } else img.hidden = true;
    bar.querySelector(".pybar-none").hidden = !!src;
    bar.querySelector("button").title = `${title}${t?.artist ? ` - ${t.artist}` : ""}: open ${P.view.title}`;
    bar.hidden = false;
  }
  // (this device's own player coming and going, Play on… taking over: the bar steps aside or back)
  if (inApp) {
    const watch = new MutationObserver(() => partyBar());
    for (const id of ["#player", "#rbar"]) { const e = $(id); if (e) watch.observe(e, { attributes: true, attributeFilter: ["hidden"] }); }
  }
  // In someone else's party, "Add to end of queue" and "Play next" in the app add to the party
  // instead of this device's own queue: that's where the music is. The host's own adds go to
  // their player as they always did (remote.js may have wrapped these first: it still does).
  if (inApp) {
    const aq0 = Player.addToQueue, pn0 = Player.playNext;
    // What the party needs of a song: its key, and for a Tidal song what the queue carries
    // (it isn't in the library to look up). Songs on this phone can't go: they play only here.
    const forParty = (t) => (String(t.ratingKey || "").startsWith("tidal-")
      ? { ratingKey: t.ratingKey, title: t.title, artist: t.artist, album: t.album,
          duration: t.duration, albumId: t.albumId, artistId: t.artistId, image: t.image, id: t.tidal }
      : { ratingKey: t.ratingKey });
    const toParty = async (tracks, next) => {
      const nx = next && !!P.view?.mayNext;            // (the host chose who may: party.py)
      const send = tracks.filter((t) => t && !t.local && t.ratingKey);
      if (!send.length) return say("Songs on this phone only play here, so they can't go to the party", 6000);
      if (send.length < tracks.length) say(`${tracks.length - send.length} song(s) on this phone left out`, 5000);
      try {
        const r = await ask("/api/party/add", { code: P.code, tracks: send.map(forParty), next: nx });
        took(r);
        const n = r.added ?? send.length, skip = r.skipped?.length || 0;
        const what = n === 1 && send.length === 1 ? `“${send[0].title}”` : `${n} ${n === 1 ? "song" : "songs"}`;
        say(`${what} ${nx ? "next up in" : "added to"} ${P.view.title}${skip ? ` (${skip} already in its queue, left out)` : ""}${next && !nx ? " (only the host can play a song next here)" : ""}`, next && !nx || skip ? 6000 : 4000);
      } catch (e) { say(e.message, 6000); }
    };
    // Hosting on this very player: a song already playing or still to come isn't queued again
    // (the server checks everyone else's: app.py _party_queued). One that's played can be.
    const once = (fn) => (tracks) => {
      if (!inParty() || !onThisPlayer() || !Array.isArray(tracks)) return fn(tracks);
      const there = new Set(theQueue().slice(Math.max(0, S.pl.i | 0)).map((t) => String(t?.ratingKey || "")));
      const keep = tracks.filter((t) => {
        const k = String(t?.ratingKey || "");
        if (k && there.has(k)) return false;
        there.add(k);
        return true;
      });
      if (!keep.length) {
        return say(tracks.length === 1 ? `“${tracks[0]?.title || "That song"}” is already in the party's queue`
          : "Those songs are already in the party's queue", 5000);
      }
      const r = fn(keep);
      if (keep.length < tracks.length) say(`${keep.length} added: ${tracks.length - keep.length} already in the party's queue, left out`, 6000);
      return r;
    };
    const aq1 = once(aq0), pn1 = once(pn0);
    // The host's Play Now: the song goes in first and plays, the rest of the queue after it as it
    // was. Already coming up? It moves to the front rather than being in twice. On another of
    // their players, the same as commands to it, in order: take it out, put it next, skip to it.
    const playNow = async (t, tracks, i, from) => {
      try {
        if (onThisPlayer()) {
          if (!S.pl.queue[S.pl.i]) return pq0(tracks, i, from);   // (nothing playing: just play it)
          Player.removeKey(t.ratingKey);
          pn0([t]);
          Player.step(1, true);
        } else {
          const to = P.view.deviceId, send = (cmd, arg) => ask("/api/remote/command", { to, cmd, arg });
          await send("remove", { ratingKey: t.ratingKey });
          await send("add", { tracks: [t], next: true });
          await send("next", "on");                  // (on: past Repeat One too)
        }
        say(`Playing “${t.title}” now`);
      } catch (e) { say(e.message, 6000); }
    };
    Player.addToQueue = (tracks) => (away() ? toParty(tracks, false) : aq1(tracks));
    Player.playNext = (tracks) => (away() ? toParty(tracks, true) : pn1(tracks));
    const pq0 = Player.playQueue;
    Player.playQueue = (tracks, i, from, how) => {
      const t = Array.isArray(tracks) ? tracks[Math.max(0, i | 0)] : null;
      if (!how?.song || !inParty() || !mayAdd() || !t || t.local) return pq0(tracks, i, from, how);
      songTapped(tracks, Math.max(0, i | 0), from, pq0, toParty, playNow);
    };
  }

  // A song tapped in the library, a playlist, search or an album while in a party: where should
  // it go? Someone in it: here, or the party (at the end, or next if the host lets them). The
  // host: a new queue for the party (from this song, in its list), or added to it, or next.
  // Play All, Shuffle and the like don't ask: only a song tapped ({song: true}) does.
  function choice(title, opts) {
    if (typeof dialog !== "function") return Promise.resolve(null);
    let got = null;
    const html = `<div class="py-choice">${opts.map(([k, label, sub]) => `<button type="button" class="ghost" data-choice="${k}">
        <strong>${esc(label)}</strong><span class="muted small">${esc(sub)}</span></button>`).join("")}</div>`;
    return dialog(title, html, { ok: "", cancel: "Cancel", onOpen: (body) => {
      for (const b of body.querySelectorAll("[data-choice]")) {
        b.onclick = () => { got = b.dataset.choice; $("#dlg").close(); };
      }
    } }).then(() => got);
  }
  async function songTapped(tracks, i, from, play, toParty, playNow) {
    const t = tracks[i], host = hosting(), here = onThisPlayer(), on = P.view?.player?.name || "the party's player";
    const opts = host
      ? [["now", "Play Now", "Straight away, first in the party's queue: the rest carries on after it"],
         ["new", "Start a New Queue", here ? "From this song, on this player: the party carries on with it"
          : `From this song, on ${on}: the party carries on with it`]]
      : [["here", "Play Here", "On this device, not in the party"]];
    opts.push(["add", "Add to the Party", "At the end of the party's queue"]);
    if (P.view?.mayNext) opts.push(["next", "Play Next in the Party", "Straight after the song that's playing"]);
    if (host && !here) opts.push(["here", "Play Here", "On this device, not in the party"]);
    const pick = await choice(`“${t.title || "This song"}”`, opts);
    if (pick === "here" || (pick === "new" && here)) return play(tracks, i, from);
    if (pick === "new") {
      try {
        await loadOn(P.view.deviceId, tracks, i, from, !!S.mode?.shuffle);
        say(`Playing on ${on}`);
      } catch (e) { say(e.message, 6000); }
      return;
    }
    if (pick === "add" || pick === "next") return toParty([t], pick === "next");
    if (pick === "now") return playNow(t, tracks, i, from);
  }
  // The host moved the party's music to another of their players (remote.js: Bring Here, or
  // Play on…'s move): the party goes with it, so adds and take-backs reach the one now playing.
  async function followed(fromId, toId) {
    if (!inParty() || !hosting() || !toId || toId === "cast" || fromId !== P.view.deviceId) return;
    try {
      took(await ask("/api/party/device", { device: toId }));
      say(`The party moved too: it's on ${P.view.player?.name || "this player"} now`, 5000);
    } catch (e) { say(`The music moved, but the party didn't: ${e.message}`, 7000); }
  }

  // ---------------------------------------------------------------- party.html (a guest's)
  function gone(why) {
    const el = $("#pyPage");
    if (!el) return;
    P.open = false;
    sheet().hidden = true;
    el.hidden = false;
    el.innerHTML = `<h1>StormAmp</h1><p>${esc(why)}</p>`;
  }
  // Someone with an account here: in as themself. The app on an Android phone (stormamp://, which
  // comes back here if it isn't installed), or the full site in this browser - signing in with Plex
  // first if need be (static/app.js keeps the party through that, then joins it).
  function waysIn(code) {
    const ua = navigator.userAgent;
    const android = /Android/i.test(ua) && !/\b(TV|AFT\w*|BRAVIA|SMART-TV)\b/i.test(ua);
    const app = android ? `<a class="btn" href="intent://link/party/${esc(code)}#Intent;scheme=stormamp;package=io.github.stormamp;S.browser_fallback_url=${encodeURIComponent(location.href)};end">Open in the StormAmp App</a>` : "";
    return `<p class="muted small">Have an account on this StormAmp? Join as yourself${android ? " - in the app, or here" : ""}.</p>
      <div class="py-acts">${app}<a class="btn${android ? "" : " primary"}" href="/?party=${esc(code)}">Sign In with Plex</a></div>`;
  }
  async function standalone() {
    const code = (location.pathname.split("/")[2] || "").toUpperCase();
    const page = $("#pyPage");
    try {                                              // already joined (the party cookie)
      const view = await ask(`/api/party/view?code=${encodeURIComponent(code)}`);
      page.hidden = true;
      P.open = true;
      took(view);
      return;
    } catch { /* not in it yet: join below */ }
    let out = false;
    try { out = localStorage.getItem(`pyOut:${code}`) === "1"; } catch { /* (no storage: let them try) */ }
    if (out) return gone("The person hosting took you out of this party.");
    let at;
    try { at = await ask(`/api/party/at?code=${encodeURIComponent(code)}`); }
    catch (e) {
      if (e.status !== 403) return gone(e.message);
      // a party for people on this server: signing in (or the app) is the way in
      page.hidden = false;
      page.innerHTML = `<h1>StormAmp</h1><p class="muted">${esc(e.message)}.</p>${waysIn(code)}`;
      return;
    }
    page.hidden = false;
    page.innerHTML = `<h1>${esc(at.title)}</h1>
      <p class="muted">${esc(at.host)} is playing. Join in and add songs to what's on —
        the music comes out of their player, not this page.</p>
      ${waysIn(code)}
      <div class="py-sep"></div>
      <strong class="py-sub">Or join as a guest</strong>
      <p class="muted small">No account needed: you can see the queue and add songs to it.</p>
      <label class="py-row"><span>Your name</span><input id="pyName" maxlength="40" placeholder="Your name"
        autocomplete="nickname" aria-label="Your name"></label>
      <div class="py-acts"><button type="button" class="primary" id="pyJoin"${at.full ? " disabled" : ""}>Join as Guest</button></div>
      <p class="py-note muted small" id="pyNote"${at.full ? "" : " hidden"}>${at.full ? "This party is full." : ""}</p>`;
    $("#pyJoin").onclick = async () => {
      const name = ($("#pyName").value || "").trim();
      if (!name) return note("Type a name, so people know who added what");
      $("#pyJoin").disabled = true;
      try {
        const view = await ask("/api/party/join", { code, name });
        page.hidden = true;
        P.open = true;
        took(view);
      } catch (e) { note(e.message); $("#pyJoin").disabled = false; }
    };
  }

  if (inApp) {
    for (const b of document.querySelectorAll(".js-party")) b.onclick = (ev) => { ev.stopPropagation(); openPanel(); };
    // the ways out, as the app's other panels have them
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && P.open && !$("#dlg")?.open) { P.open = false; render(); }   // (a dialog: only it)
    });
    document.addEventListener("click", (ev) => {
      // (a dialog the sheet opened - Take Out, End Party - isn't "outside": answering it keeps the sheet)
      if (P.open && !ev.target.closest("#partySheet, #dlg, #toast") && !ev.target.closest(".js-party, .js-party-queue, #pybar")) {
        P.open = false;
        render();
      }
    });
    // the play queue's Start Party: this queue, turned into a party
    for (const b of document.querySelectorAll(".js-party-queue")) {
      b.onclick = (ev) => { ev.stopPropagation(); openPanel({ kind: "queue" }); };
    }
  }
  // app.js and player.js word their menus from these: in someone else's party, "Add to end of
  // queue" and "Play next" put the song in the party's queue, not this device's.
  return { open: openPanel, start: startUp, standalone, inParty, code: () => P.code,
    adding: away, mayNext: () => !!P.view?.mayNext,
    title: () => P.view?.title || "the party", followed, joinLink };
})();
window.ppeParty = Party;
if (typeof Player === "undefined") Party.standalone();   // party.html: a party's own link page
