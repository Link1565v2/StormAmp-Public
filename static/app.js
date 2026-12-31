"use strict";
// StormAmp's main front end. Edit Mode's playlist edits stay local until "Apply to Plex".

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDur = (ms) => { if (!ms) return ""; const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const fmtLong = (ms) => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
const plural = (n, w) => `${n} ${n === 1 ? w : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : w + "s"}`;

// who this page started as (the first /api/status): sent with every change, so a change made from a tab still
// showing someone else, after the browser's sign-in became another person's, is refused, not made as them (audit
// 2026-11-20; followTab then starts the tab again as whoever it is now)
let pageUid = null;
// (a post's headers: also for the ones sent with fetch itself, keepalive ones as the page closes - the timeline,
// diag and remote "bye" went without who the page is till audit 2026-11-27 L22)
const postHeaders = () => ({ "Content-Type": "application/json", "X-PPE": "1", ...(pageUid ? { "X-PPE-Uid": pageUid } : {}) });
async function api(path, body) {
  const opt = body === undefined ? {} : { method: "POST", headers: postHeaders(), body: JSON.stringify(body) };
  let r;
  try { r = await fetch(path, opt); } catch (e) { lostServer(); throw e; }   // (no answer at all: offline mode?)
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) showLogin(data.error === "Please log in" ? "" : data.error);
  if (!r.ok) {
    // (the proxy in front answering for a server that's off, with its own page, not the server's
    // JSON (which can be a 502 too: Plex away): as good as no connection)
    if (serverAway(r.status) && !data.error) { lostServer(); throw new TypeError(`The server's out of reach (HTTP ${r.status})`); }
    const e = new Error(data.error || `HTTP ${r.status}`); e.status = r.status; e.data = data; throw e;
  }
  return data;
}
// a track's lyrics, with their version when they were found online (it's cached a day: new ones, a new URL)
function lyricsUrl(rk, info) { return `/api/lyrics/${rk}${info?.lv ? `?v=${info.lv}` : ""}`; }
// the proxy in front (Cloudflare etc.) answering for a server that's off or out of reach
const serverAway = (s) => (s >= 502 && s <= 504) || (s >= 520 && s <= 530);

// ---------------------------------------------------------------- the accent colour
// Each person's own (their prefs on the server, so it follows them to every device; kept on
// this one too, to show from the start). One colour, made into the theme's accent for light and
// dark: nudged darker (lighter) till it stands out from the background, with white on it
// (black on light colours), and its soft tints mixed into the background. The logo's bolt and
// "Amp" (--logo, style.css .brand.logo) take it too, as StormLight's logo takes its menu colour;
// with none chosen they stay Plex orange. Its style is kept here as well (ppe.accentCss), for
// boot.js to put up before the loading screen's logo shows.
// One colour for all their apps ("accent"), unless an app has its own (28 Dec 2026, the user: "per app,
// either through exceptions or universally"): prefs "accentApps", by the kind of app (kind() below: the
// Android app, the iPhone and iPad, the Windows app, the Linux app, web browsers; the TVs in tv.js). So a
// new Windows PC takes the Windows app's colour. "own" there is StormAmp's amber; a kind not there takes
// "accent". This device shows its kind's (ppe.accent), and keeps both as read (ppe.accentPrefs).
const Accent = (() => {
  const LIGHT_BG = [246, 246, 244], DARK_BG = [22, 22, 21], WHITE = [255, 255, 255], BLACK = [20, 20, 20];
  const LIGHT_TEXT = [29, 29, 27], DARK_TEXT = [236, 235, 230], LOGO = "#e5a00d";      // (style.css's --text; the logo's orange)
  const ok = (c) => (typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null);
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const hex = (c) => "#" + c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("");
  const mix = (a, b, f) => a.map((x, i) => x + (b[i] - x) * f);
  const lum = (c) => {
    const l = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
  };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  function vars(c, bg, toward, soft, sel, text) {
    let a = c;
    for (let i = 0; i < 25 && contrast(a, bg) < 3; i++) a = mix(a, toward, 0.08);
    const ink = contrast(a, WHITE) >= 3 ? "#ffffff" : "#141414";      // (white where it reads; black on light colours)
    // the logo: the accent as it stands out here, but Plex orange for StormAmp's own amber (as it's
    // always been) and for a grey so near the text colour that the bolt would vanish into the S
    const grey = Math.max(...a) - Math.min(...a) < 0.25 * Math.max(...a, 1);
    const logo = hex(c) === LOGO || (grey && contrast(a, text) < 1.6) ? LOGO : hex(a);
    return { accent: hex(a), ink, soft: hex(mix(a, bg, soft)), sel: hex(mix(a, bg, sel)), logo };
  }
  const css = (v) => `--accent: ${v.accent}; --accent-ink: ${v.ink}; --accent-soft: ${v.soft}; --sel: ${v.sel}; --logo: ${v.logo};`;
  // StormAmp's own (style.css's)
  const OWN = { light: { accent: "#c77700", ink: "#ffffff", soft: "#fbeed8", sel: "#fdf1dc", logo: LOGO },
    dark: { accent: "#e5a00d", ink: "#1a1400", soft: "#3a2c0c", sel: "#3a2f17", logo: LOGO } };
  // how a colour comes out in the light theme and the dark
  const look = (c) => ((c = ok(c)) ? { light: vars(rgb(c), LIGHT_BG, BLACK, 0.84, 0.88, LIGHT_TEXT), dark: vars(rgb(c), DARK_BG, WHITE, 0.78, 0.8, DARK_TEXT) } : OWN);
  let el = document.getElementById("accentStyle"), saved = null;   // (boot.js's, put up early)
  try { saved = ok(localStorage.getItem("ppe.accent")); } catch {}
  let all = saved, apps = {};                        // (the server's, as last read)
  const tidyApps = (m) => Object.fromEntries(Object.entries(m && typeof m === "object" ? m : {})
    .filter(([k, v]) => KINDS[k] && (v === "own" || ok(v))).map(([k, v]) => [k, v === "own" ? v : ok(v)]));
  const KINDS = { android: "Android app", iphone: "iPhone and iPad", windows: "Windows app", linux: "Linux app", browser: "Web browsers", tv: "TVs" };
  try { const k = JSON.parse(localStorage.getItem("ppe.accentPrefs") || "null"); if (k) { all = ok(k.all); apps = tidyApps(k.apps); } } catch {}
  // the kind of app this page is in (auth.py Prefs.ACCENT_APPS). (Not called as this file loads: pcOS and
  // addedToHome are further down.)
  const kind = () => (window.StormAmpApp ? "android" : window.StormAmpPC ? pcOS() || "windows"
    : /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "iphone" : "browser");
  const forKind = (k) => (k in apps ? (apps[k] === "own" ? null : apps[k]) : all);
  // show it (null: StormAmp's own amber)
  function show(c) {
    c = ok(c);
    if (!c) { el?.remove(); el = null; return; }
    if (!el) { el = document.createElement("style"); el.id = "accentStyle"; }
    document.head.append(el);                          // (last: over style.css's)
    const l = look(c), light = css(l.light), dark = css(l.dark);
    el.textContent = `:root { ${light} }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ${dark} } }
:root[data-theme="dark"] { ${dark} }`;
  }
  // (what boot.js puts up next time: this person's own, not one being tried in Settings)
  const keep = () => { try { saved && el ? localStorage.setItem("ppe.accentCss", el.textContent) : localStorage.removeItem("ppe.accentCss"); } catch {} };
  // this person's (from the server, or chosen): shown and kept here; save: to the server too
  async function set(c, save) {
    saved = ok(c);
    show(saved);
    try { saved ? localStorage.setItem("ppe.accent", saved) : localStorage.removeItem("ppe.accent"); } catch {}
    keep();
    if (save) await savePref({ accent: saved });
  }
  const shown = () => {
    try { localStorage.setItem("ppe.accentPrefs", JSON.stringify({ all, apps })); } catch {}
    if (!document.querySelector("#dlg[open] .acc-dlg")) set(forKind(kind()));   // (not over one being tried in Settings)
    else { saved = forKind(kind()); try { saved ? localStorage.setItem("ppe.accent", saved) : localStorage.removeItem("ppe.accent"); } catch {} }
  };
  // the server's prefs (/api/prefs): the colour for all their apps, and the apps with their own
  function take(p) {
    if (!p || typeof p !== "object") return;
    all = ok(p.accent); apps = tidyApps(p.accentApps);
    shown();
  }
  // chosen in Settings: for all their apps (no `only`: and this kind of app follows it again, if it had its
  // own), or only for that kind of app (`only`: one of KINDS, this one or another)
  async function save(c, only) {
    c = ok(c);
    const k = kind(), body = {};
    if (only) { apps[only] = c || "own"; body.accentApps = { [only]: c || "own" }; }
    else { all = c; body.accent = c; if (k in apps) { delete apps[k]; body.accentApps = { [k]: null }; } }
    shown();
    const r = await savePref(body);
    if (r) take(r);
  }
  // that kind of app takes the colour for all again
  async function follow(k) {
    delete apps[k];
    shown();
    const r = await savePref({ accentApps: { [k]: null } });
    if (r) take(r);
  }
  // read again on coming back to the app (changed on another of their devices meanwhile): at most once a minute
  let readAt = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || S.offline || !S.user || Date.now() - readAt < 60000) return;
    readAt = Date.now();
    api("/api/prefs").then(take, () => {});
  });
  show(saved);
  keep();
  return { show, set, take, save, follow, look, get: () => saved, all: () => all, apps: () => ({ ...apps }),
    kind, kinds: () => Object.keys(KINDS), own: () => kind() in apps, name: (k) => KINDS[k] || k, forKind };
})();

// ---------------------------------------------------------------- login
const isPhone = () => matchMedia("(max-width: 820px)").matches;
const isTouch = () => matchMedia("(pointer: coarse)").matches;

// The cover over the app until the server has said who's here (index.html #boot): then the
// app, the sign-in or Who's listening shows, with no glimpse of the app before it.
function bootDone() { const b = $("#boot"); if (b) b.remove(); }
setTimeout(bootDone, 15000);                       // (whatever happens, never stuck behind it)
function showLogin(err) {
  bootDone();
  $("#loginErr").textContent = err || "";
  $("#loginErr").hidden = !err;
  if (!$("#login").hidden) return;
  $("#login").hidden = false;
}
// Sign in with Plex: off to Plex's own sign-in page, which sends the browser back here
// with ?plexlogin=1 (see finishPlexLogin)
$("#plexBtn").onclick = async () => {
  $("#plexBtn").disabled = true;
  try { location.href = (await api("/api/plex/start", {})).url; }
  catch (e) { showLogin(e.message); $("#plexBtn").disabled = false; }
};
// Choosing the Plex server (first run, or the owner changing it), like Tautulli: sign in
// with Plex, then pick one of your servers or type its address. Back here with ?plexsetup=1.
async function startSetup() {
  try { location.href = (await api("/api/setup/start", {})).url; }
  catch (e) { if ($("#login").hidden) toast(e.message, 8000); else showLogin(e.message); }
}
$("#setupBtn").onclick = startSetup;
$("#restoreBtn").onclick = () => bringStormAmp();   // (movepage.js: another computer's StormAmp, brought here)
function serverPicker(r, err, pick, addr) {
  return `${err ? `<p class="bad small">${esc(err)}</p>` : ""}
    <p class="muted small">Signed in to Plex as ${esc(r.account)}. Pick your Plex server, or type its address. Plex's usual port is 32400; leave the port empty for an address that has none (like https://plex.example.com).</p>
    ${r.servers.map((s) => `<label><input type="radio" name="srv" value="${esc(s.id)}" ${s.id === pick ? "checked" : ""}>
      <span>${esc(s.name)}${s.thisPC ? " (this PC)" : ""}${s.current ? " · in use now" : ""}<br>
      <span class="muted small">${esc(s.addresses.join(", ") || "no addresses listed")}</span></span></label>`).join("")}
    <label><input type="radio" name="srv" value="" ${pick === "" ? "checked" : ""}> <span>Address</span>
      ${urlBox("srvAddr", addr, { placeholder: "192.168.1.20", auto: true, label: "Plex server's address", cls: "srv-addr", port: "32400" })}</label>
    <p class="muted small">Choosing a different server signs everyone out (they sign in again with Plex) and reads its library afresh.</p>`;
}
async function finishSetup() {
  history.replaceState(null, "", location.pathname);  // drop ?plexsetup=1
  let r;
  try { r = await api("/api/setup/servers", {}); }
  catch (e) { await dialog("Plex Server", `<p class="bad">${esc(e.message)}</p>`, { ok: "", cancel: "Close" }); return true; }
  const def = r.servers.find((s) => s.current) || r.servers.find((s) => s.thisPC) || r.servers[0];
  let err = "", pick = def ? def.id : "", addr = "";
  for (;;) {
    const body = await dialog("Choose Your Plex Server", serverPicker(r, err, pick, addr), {
      ok: "Connect",
      onOpen: (b) => {
        b.querySelector("#srvAddr").oninput = b.querySelector("#srvAddrSch").onchange = () => { b.querySelector('input[name=srv][value=""]').checked = true; };
      },
    });
    if (!body) return true;                        // cancelled: carry on as before
    pick = body.querySelector("input[name=srv]:checked")?.value ?? "";
    addr = urlBoxValue(body.querySelector("#srvAddr"));   // (kept, as typed, for the dialog again if it won't do)
    try {
      toast("Connecting…", 20000);
      await api("/api/setup/connect", pick ? { id: pick } : { address: addr });
      location.replace(location.pathname);         // start afresh on the chosen server
      return false;
    } catch (e) { err = e.message; $("#toast").hidden = true; }
  }
}
// The owner's folders: where Editor snapshots go, the Plex database (read for hidden repeat
// entries), and where Plex's own files are from here - the prefix pairs and any folder pointed
// somewhere by hand (paths.py). Empty means the default.
// at "files": opened from a message that Plex's folder can't be seen, so straight to where it's said. Saving tells the
// page (ppe-folders), so that message goes once it's put right.
// Settings › Library › Music Libraries (24 Dec 2026, the owner's): which of Plex's music libraries StormAmp uses, for a server
// with several. The songs, albums and artists of the ticked ones are shown as one library.
async function musicLibrariesDialog() {
  let d;
  try { d = await api("/api/musiclibraries"); } catch (e) { return toast(e.message, 8000); }
  const libs = d.libraries || [];
  const row = (x) => `<label class="lib-pick"><input type="checkbox" data-lib="${esc(x.key)}" ${x.on ? "checked" : ""} ${libs.length < 2 ? "disabled" : ""}>
    <span><b>${esc(x.title)}</b>${x.songs == null ? "" : ` <span class="muted small">${plural(x.songs, "song")}</span>`}
    ${(x.paths || []).map((p) => `<span class="muted small lib-path">${esc(p)}</span>`).join("")}</span></label>`;
  const ticked = (b) => [...b.querySelectorAll("[data-lib]")].filter((c) => c.checked).map((c) => c.dataset.lib);
  let askedFor = null;                                // (the ticks someone would be signed out by: Save again does it)
  const body = await dialog("Music Libraries", `
    <p class="muted small">${libs.length > 1 ? "The Plex music libraries StormAmp uses, shown as one. One you make in Plex later is used too, until you untick it here."
      : "Plex has one music library, so there's nothing to choose. Make another in Plex and it's used as well; it can be unticked here."}</p>
    <div class="lib-picks">${libs.map(row).join("")}</div>
    ${libs.length > 1 ? `<p class="muted small">Unticked: its songs aren't in the Library, search, Made for You or New Releases, and downloads and
      Dolby Atmos leave its folders alone. Nothing is deleted. Playlists that have its songs keep them.</p>
    <p class="muted small">Someone you share Plex with needs every ticked library shared with them to use StormAmp.</p>` : ""}`,
  libs.length < 2 ? { ok: "", cancel: "Close" } : { ok: "Save", check: async (b) => {
    const on = ticked(b), key = on.join();
    if (!on.length) return "Tick at least one music library.";
    const r = await api("/api/musiclibraries", { on, sure: askedFor === key });
    if (r.ask?.length) {
      askedFor = key;
      return `${r.ask.join(", ")} would be signed out of StormAmp: not every library you've ticked is shared with them in Plex. Share it with them first, or press Save again to do it anyway.`;
    }
  } });
  if (body && libs.length > 1) toast("Saved. The library is being put together again: a moment.");
}

async function foldersDialog(at) {
  let f;
  try { f = await api("/api/folders"); } catch (e) { return toast(e.message, 8000); }
  let err = "", v = { snapshots: f.snapshots, plexDb: f.plexDb };
  let pairs = (f.pathMap || []).map((x) => ({ ...x }));
  let over = { ...(f.folderFor || {}) };
  let place = f.mvPlace || "folder";                 // (where music videos go: mvmove.py, 27 Dec 2026)
  // (back from Network Folder: what was typed here and not saved yet, with what that window changed since)
  const was = S.foldersTyped;
  S.foldersTyped = null;
  if (was && at === "back") {
    const from = (x) => (x.from || "").trim().toLowerCase(), same = (x, y) => x.from === y.from && x.to === y.to;
    const now = (f.pathMap || []).filter((y) => !was.base.some((z) => same(y, z)));
    const gone = was.base.filter((z) => !(f.pathMap || []).some((y) => same(y, z)));
    pairs = [...was.pairs.filter((x) => !gone.some((z) => same(x, z)) && !now.some((y) => from(y) === from(x))), ...now];
    v = was.v; over = was.over; place = was.place || place;
  }
  const read = (b) => {                               // (what's in the boxes now)
    v = { snapshots: b.querySelector("#fSnaps").value.trim(), plexDb: b.querySelector("#fDb").value.trim() };
    place = b.querySelector("[name=fMvPlace]:checked")?.value || place;
    for (const el of b.querySelectorAll("[data-for]")) {
      const k = el.dataset.for, val = el.value.trim();
      if (val) over[k] = val; else delete over[k];
    }
  };
  const linux = (f.defaults?.snapshots || "").startsWith("/");      // (a Linux server's own paths)
  const mark = (ok) => ok ? `<span class="f-ok" title="StormAmp can see it">✓</span>`
    : `<span class="f-no" title="StormAmp can't see it from here">✗</span>`;
  const pairRows = () => pairs.map((x, i) => `<div class="f-pair" data-i="${i}">
      <input class="f-from" placeholder="Plex says, e.g. /data/music" value="${esc(x.from || "")}">
      <span class="muted">→</span>
      <input class="f-to" placeholder="here, e.g. ${linux ? "/music" : "M:\\Music"}" value="${esc(x.to || "")}">
      <button type="button" class="ghost icon f-rm" aria-label="Remove" title="Remove">✕</button></div>`).join("")
    || `<p class="muted small f-none">None: Plex's paths are this PC's paths.</p>`;
  const folderRow = (x, key) => `<div class="f-folder">
      <div class="small"><b>${esc(x.name || "Music videos")}</b> <span class="muted">${esc(x.plex || "not set in Plex")}</span></div>
      <div class="f-folder-in"><input data-for="${esc(key)}" placeholder="${esc(x.path || "")}" value="${esc(over[key] || "")}">${mark(x.seen ?? x.ok)}</div></div>`;
  for (;;) {
    const body = await dialog("Folders", `${err ? `<p class="bad small">${esc(err)}</p>` : ""}
      <p class="muted small">The backups Import offers are the ones in the Playlist Backups folders (Settings › Playlist Backups).</p>
      <h4>Editor Snapshots</h4>
      <input id="fSnaps" style="width:100%" placeholder="${esc(f.defaults.snapshots)}" value="${esc(v.snapshots)}">
      <p class="muted small">Where a playlist's contents are saved before each change or delete. Empty: the app's own backups folder (shown). Snapshots already saved stay where they are.</p>
      <h4>Plex Database</h4>
      <input id="fDb" style="width:100%" placeholder="${esc(f.defaults.plexDb)}" value="${esc(v.plexDb)}">
      <p class="muted small">${f.plexElsewhere ? "Not used: Plex runs on another machine." :
        `Read (never written) to find hidden repeat entries in playlists. Empty: found automatically (shown)${f.plexDbFound ? "." : ", but it isn't there."}`}</p>
      <h4>Music Videos</h4>
      <div class="row f-mvplace">
        <label><input type="radio" name="fMvPlace" value="folder" ${place !== "alongside" ? "checked" : ""} ${f.mvPlaceFixed ? "disabled" : ""}> <span>Separate Folder</span></label>
        <label><input type="radio" name="fMvPlace" value="alongside" ${place === "alongside" ? "checked" : ""} ${f.mvPlaceFixed ? "disabled" : ""}> <span>Alongside The Music</span></label></div>
      <p class="muted small">Where music videos go once they're downloaded (YouTube Music's) or moved out of the music folder (Tidarr's). <b>Separate Folder</b>: Plex's music videos folder${f.video?.plex ? ` (<code>${esc(f.video.plex)}</code>)` : ", set in Plex under Settings › Extras › Global music videos path (none yet)"}, one folder per artist, as “Artist - Title”. <b>Alongside The Music</b>: in your music library, beside the song's own file, named after it with “-video” at the end, which is how Plex links a video to its song; one with no song in your library goes in the artist's folder. Either way an .nfo goes beside each. Videos already in place stay where they are.${f.mvPlaceFixed ? " <b>Set for this server in StormAmp Server Setup</b>: change it there." : ""}</p>
      <h4>Where Plex's Files Are</h4>
      <p><button type="button" id="fNet">${[...(f.music || []), f.video?.plex ? f.video : { seen: true }].some((x) => !(x.seen ?? x.ok)) ? "Find My Music Folder" : "Network Folder…"}</button>
        <span class="muted small">On another computer or a NAS? This finds it and signs in to it for you.</span></p>
      <p class="muted small">Plex says where a song's file is in <i>its</i> world - the same PC, a Docker container (<code>/data/music</code>), a NAS. Where StormAmp sees the same files somewhere else, say so here. It's needed for ${esc((f.needsFiles || []).join(", "))}. Playing and the visualiser don't need it: StormAmp gets those songs from Plex.</p>
      <div id="fPairs">${pairRows()}</div>
      <p><button type="button" id="fAdd" class="ghost">Add a Pair</button></p>
      ${(f.music || []).length || f.video?.plex ? `<h4>Each Folder</h4>
      <p class="muted small">What the pairs work out to. Type a path to point one somewhere else; empty uses the pairs. ${linux ? "This server runs on Linux, so it has to be a folder on that machine (in Docker, one its container was given), like <code>/music</code>. For a folder on another computer, use the button above instead."
        : "Network paths (<code>\\\\server\\Music</code>) are fine."}</p>
      ${(f.music || []).map((x) => folderRow(x, x.plex)).join("")}
      ${f.video?.plex ? folderRow({ ...f.video, name: "Music videos" }, f.video.plex) : ""}` : ""}`,
      { ok: "Save", onOpen: (b) => {
        const wire = () => {
          b.querySelectorAll(".f-rm").forEach((x) => { x.onclick = () => { pairs.splice(+x.closest(".f-pair").dataset.i, 1); redraw(); }; });
          b.querySelectorAll(".f-pair").forEach((row) => {
            const i = +row.dataset.i;
            row.querySelector(".f-from").oninput = (e) => { pairs[i].from = e.target.value; };
            row.querySelector(".f-to").oninput = (e) => { pairs[i].to = e.target.value; };
          });
        };
        const redraw = () => { b.querySelector("#fPairs").innerHTML = pairRows(); wire(); };
        b.querySelector("#fAdd").onclick = () => { pairs.push({ from: "", to: "" }); redraw(); };
        wire();
        b.querySelector("#fNet").onclick = () => {
          read(b);
          S.foldersTyped = { v, over, place, pairs: pairs.map((x) => ({ ...x })), base: (f.pathMap || []).map((x) => ({ ...x })) };
          setGoOpen("Folders › Network Folder", () => foldersDialog("back"), "Folders");
        };
        if (at === "files") setTimeout(() => {                 // (once it's open: the first folder StormAmp can't see)
          const box = b.querySelector(".f-folder:has(.f-no) input");
          (box?.closest(".f-folder") || b.querySelector("#fPairs")).scrollIntoView({ block: "center" });
          box?.focus({ preventScroll: true });
        });
      } });
    if (!body) return;
    read(body);
    pairs = pairs.filter((x) => (x.from || "").trim() || (x.to || "").trim());
    try {
      f = await api("/api/folders", { snapshots: v.snapshots, plexDb: v.plexDb, pathMap: pairs, folderFor: over,
        ...(f.mvPlaceFixed ? {} : { mvPlace: place }) });
      S.backups = null;                            // Import reads the folders afresh
      document.dispatchEvent(new Event("ppe-folders"));
      return toast("Folders saved");
    } catch (e) { err = e.message; }
  }
}
// The owner's playlist backups (playlistbackup.py): each night, their playlists and those of
// whoever they allow (Settings › People), as CSV and M3U files in <folder>\<person>.
async function pbkDialog() {
  let d, err = "", v = null, timer = null;
  try { d = await api("/api/playlist-backups"); } catch (e) { return toast(e.message, 8000); }
  const when = (x) => x ? new Date(x * 1000).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
  const list = () => {
    const j = d.job;
    return (j ? `<p class="small">Backing up ${esc((d.people.find((p) => p.uid === j.now) || {}).name || "…")} (${Math.min(j.done.length + 1, j.uids.length)} of ${j.uids.length})…</p>` : "") +
      `<div class="pb-list">${d.people.map((p) => {
        const l = p.last, going = j && j.now === p.uid;
        return `<div class="pb-row"><div class="pb-who"><b>${esc(p.name)}</b>${p.folder !== p.name ? ` <span class="muted small">(folder: ${esc(p.folder)})</span>` : ""}
          <div class="small ${l && !l.ok ? "bad" : "muted"}">${going ? "Backing up now…" : !l ? "Not backed up yet" : l.ok
            ? `${esc(when(l.at))}: ${l.playlists} playlist${l.playlists === 1 ? "" : "s"}, ${l.songs} songs`
            : `${esc(when(l.at))}: ${esc(l.error || "failed")}`}</div></div>
          <button type="button" data-pbrun="${esc(p.uid)}"${j ? " disabled" : ""}>Back Up Now</button></div>`;
      }).join("")}</div>`;
  };
  for (;;) {
    v = v || { csv: d.csv === d.defaults.csv ? "" : d.csv, m3u: d.m3u === d.defaults.m3u ? "" : d.m3u, on: d.on };
    const body = await dialog("Playlist Backups", `${err ? `<p class="bad small">${esc(err)}</p>` : ""}
      <p class="small">Every music playlist of yours, and of whoever you allow in Settings › People, saved as a CSV and an M3U file: each person's in a folder of their own inside these. Nothing's deleted; each backup adds dated files.</p>
      <label class="pb-on"><input type="checkbox" id="pbOn"${v.on ? " checked" : ""}> Back up each night, after ${d.hour} am</label>
      <h4>CSV Folder</h4>
      <input id="pbCsv" style="width:100%" placeholder="${esc(d.defaults.csv)}" value="${esc(v.csv)}">
      <h4>M3U Folder</h4>
      <input id="pbM3u" style="width:100%" placeholder="${esc(d.defaults.m3u)}" value="${esc(v.m3u)}">
      <p class="muted small">Empty: the folder shown (where the nightly backups go). Import offers the CSV files in the CSV folder and the M3U files in the M3U folder, with their subfolders.</p>
      <h4>Whose <button type="button" class="link-btn" data-pbrun="">Back Up Everyone Now</button></h4>
      <div id="pbList">${list()}</div>`,
      { ok: "Save", onOpen: (b) => {
        const draw = () => { const el = b.querySelector("#pbList"); if (el) el.innerHTML = list(); b.querySelectorAll('[data-pbrun=""]').forEach((x) => { x.disabled = !!d.job; }); };
        const poll = async () => {
          clearTimeout(timer);
          if (!$("#dlg").open) return;
          try { d = { ...d, ...(await api("/api/playlist-backups")) }; } catch {}
          draw();
          if (d.job) timer = setTimeout(poll, 2500);
        };
        b.addEventListener("click", async (ev) => {
          const btn = ev.target.closest("[data-pbrun]");
          if (!btn) return;
          btn.disabled = true;
          try {
            const r = await api("/api/playlist-backups/run", btn.dataset.pbrun ? { uid: btn.dataset.pbrun } : {});
            d = { ...d, ...r };
            toast(r.started ? "Backing up…" : "A backup is going already");
          } catch (e) { toast(e.message, 8000); }
          draw(); timer = setTimeout(poll, 1500);
        });
        if (d.job) timer = setTimeout(poll, 2500);
      } });
    clearTimeout(timer);
    if (!body) return;
    v = { csv: body.querySelector("#pbCsv").value.trim(), m3u: body.querySelector("#pbM3u").value.trim(), on: body.querySelector("#pbOn").checked };
    try {
      d = await api("/api/playlist-backups", v);
      S.backups = null;                            // Import reads the folders afresh
      return toast("Playlist backups saved");
    } catch (e) { err = e.message; }
  }
}
async function finishPlexLogin() {
  history.replaceState(null, "", location.pathname);  // drop ?plexlogin=1
  let r;
  try { r = await api("/api/plex/finish", homeFinishBody()); }
  catch (e) { showLogin(e.message); return false; }
  if (r.pick) { bootDone(); homePick(r.users, { ask: r.ask, cancel: () => showLogin("") }); return false; }   // (a Plex Home: Select User)
  return true;
}
$("#btnLogout").onclick = async () => {
  if (!(await confirmLeave())) return;
  // (the phone app: its push address off this person, so their jobs aren't sent to a signed-out phone)
  if (window.StormAmpApp?.notifyPrefs) await api("/api/push/forget", { device: window.StormAmpApp.deviceId() }).catch(() => {});
  stopPlayer();                                    // ends Now Playing in Plex too
  try { window.StormAmpApp?.lendEnd?.(); } catch {}   // (phone songs lent to another device: withdrawn, remote.js)
  await api("/api/logout", {});
  location.reload();
};
// Settings › Notifications, in the phone app (2026-11-11; Notify.kt): a switch for each kind of notification this
// person can get: the server's jobs (pushed through Google, once the owner's set that up) and the app's own two
// (new releases, app updates). Each change is kept at once.
async function notifyDialog() {
  let d;
  const NA = window.StormAmpApp?.notifyPrefs ? window.StormAmpApp : window.StormAmpPC;   // (the Windows app's too, 2026-11-13)
  try { d = JSON.parse(NA.notifyPrefs()); } catch { return toast("Couldn't read the notification settings"); }
  const pushed = ["tidarr", "upload", "sync", "backup", "audible", "readalong", "aihelper"];
  const row = (k) => `<label class="sd-row"><span class="sd-what"><b>${esc(k.name)}</b></span><input type="checkbox" data-kind="${esc(k.id)}"${k.on ? " checked" : ""}></label>`;
  const jobs = d.kinds.filter((k) => pushed.includes(k.id)), own = d.kinds.filter((k) => !pushed.includes(k.id));
  await dialog("Notifications", `<div class="td-page sd-page">
    ${jobs.length ? `<p class="small">Jobs on the StormAmp server, ${d.pc ? "when they finish (the ones going show on the tray icon)" : "as they go and when they end"}. Only your own.</p>
      ${d.push ? "" : `<p class="small bad">These need Google's push set up on the StormAmp server (the owner does it once): until then they don't arrive.</p>`}
      <div class="sd-list">${jobs.map(row).join("")}</div>` : ""}
    <p class="small"${jobs.length ? ` style="margin-top:14px"` : ""}>Looked for by the app itself, every few hours.</p>
    <div class="sd-list">${own.map(row).join("")}</div>
    <p class="muted small">${d.pc ? (pcOS() === "linux" ? "Only while StormAmp's open or in the tray (Settings › This App › Start When I Sign In keeps it there). Your desktop's own notification settings can also silence them."
      : "Only while StormAmp's open or in the tray (Settings › This App › Start with Windows keeps it there). Windows' own Settings › System › Notifications can also silence them.")
      : "Android's own settings for StormAmp can also silence each kind, or all of them."}</p></div>`, { ok: "", cancel: "Close", onOpen: (b) => {
    b.onchange = (ev) => { const c = ev.target.closest("[data-kind]"); if (c) NA.setNotify(c.dataset.kind, c.checked); };
  } });
}
// Settings › Profile PIN (Owner PIN, audit 2026-11-20; anyone's own since 27 Nov, M12): this person's own, off until
// set. Once set, someone else on a device where they're signed in (Who's Listening) needs it to switch to them.
// Changing or turning it off needs the old one.
async function ownerPinDialog() {
  let d, r = null;
  try { d = await api("/api/my-pin"); } catch (e) { return toast(e.message, 8000); }
  const box = (id, label) => `<label class="small">${label}<br><input id="${id}" type="password" inputmode="numeric" autocomplete="off" maxlength="12" pattern="[0-9]*"></label>`;
  const b = await dialog("Profile PIN", `<div class="td-page">
    <p class="small">${d.set ? "A PIN is set: switching to you on a shared device asks for it." : "No PIN: anyone on a device where you're signed in can switch to you."}
    4 to 12 digits.${d.set ? " Leave the new PIN empty to turn it off." : ""}</p>
    ${d.set ? box("opCur", "Current PIN") + "<br>" : ""}${box("opNew", d.set ? "New PIN" : "PIN")}</div>`,
    { ok: d.set ? "Save" : "Set PIN", onOpen: enterIsOk,
      check: async (x) => {                        // (a wrong PIN: said in the window, what's typed left in it)
        const cur = x.querySelector("#opCur")?.value.trim() || "", pin = x.querySelector("#opNew").value.trim();
        if (!d.set && !pin) return "";
        try { r = await api("/api/my-pin", { current: cur, pin }); } catch (e) { return e.message; }
      } });
  if (b && r) toast(r.set ? "PIN saved" : "PIN turned off", 5000);
}
// Setting up a TV from this phone (audit 2026-11-27, M15; tizen/launcher.js, app.py TV_CODE_CHARS). The TV shows a
// code (ABC-DEF-GHJ); typed in here (Settings › Devices › Set Up a TV, or the box that comes up by itself while a
// TV's waiting, tvWatch), the server signs the TV in as whoever typed it, once the TV has checked it's really this
// server. The QR code on the TV opens the Android app here with the code filled in (stormamp://link/tvsetup/...).
const tvCodeOk = (c) => /^[2-9A-HJ-NP-Z]{9}$/.test(String(c || "").replace(/[\s-]/g, "").toUpperCase());
const tvShown = (c) => { const s = String(c || "").replace(/[\s-]/g, "").toUpperCase(); return `${s.slice(0, 3)}-${s.slice(3, 6)}-${s.slice(6)}`; };
async function tvSetupDialog(code = "", tv = null, say = "") {
  W.tvSkip = W.tvSkip || new Set();
  W.tvAsking = true;
  const b = await dialog(tv ? "A TV Is Waiting" : "Set Up a TV", `<div class="td-page">
    ${say ? `<p class="small" style="color:var(--danger,#e66)">${esc(say)}</p>` : ""}
    <p class="small">${tv ? `${esc(tv.name || "A TV")} on your network is waiting to be set up.` : "Open StormAmp on the TV: it shows a code."}
    Type the code it shows, and the TV signs in as you.</p>
    <input id="tvCode" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="13" placeholder="ABC-DEF-GHJ"
      value="${esc(code ? tvShown(code) : "")}" style="font-size:1.4em;letter-spacing:.15em;text-transform:uppercase;width:100%;box-sizing:border-box"></div>`,
    { ok: "Set Up", cancel: tv ? "Not Now" : "Cancel", onOpen: (x) => { enterIsOk(x); setTimeout(() => x.querySelector("#tvCode")?.focus(), 50); } });
  W.tvAsking = false;
  if (!b) { if (tv) W.tvSkip.add(tv.id); return; }
  const typed = b.querySelector("#tvCode").value;
  const again = (say) => keepBack(() => tvSetupDialog(typed, tv, say));   // (asked again with its way back)
  if (!tvCodeOk(typed)) return again("A TV's code is nine letters and numbers, like ABC-DEF-GHJ.");
  let r;
  try { r = await api("/api/tvsetup/claim", { code: typed }); }
  catch (e) { return again(e.message); }   // (too many tries too: said with the code as typed)
  W.tvSkip.add(r.id);
  toast(`Setting up ${r.name || "the TV"}…`, 20000);
  for (let i = 0; i < 40; i++) {                   // (the TV checks every couple of seconds: a minute or so at most)
    await new Promise((ok) => setTimeout(ok, 1500));
    let st;
    try { st = (await api(`/api/tvsetup/status?id=${r.id}`)).state; } catch { continue; }
    if (st === "done") return toast(`${r.name || "The TV"} is set up as you.`, 6000);
    if (st === "wrong") return again("That isn't the code the TV shows. Check it and try again.");
    if (st === "gone") return toast("The TV stopped waiting. Start again on the TV.", 8000);
  }
  toast("The TV didn't answer. Check it's still showing the code, and try again.", 8000);
}
// (the box that comes up by itself: a TV on the network said it's waiting. Asked every 15 seconds while the page is
// in view; one turned down isn't asked about again till the page is reloaded)
function tvWatch() {
  if (W.tvWatching || !S.user) return;
  W.tvWatching = true;
  W.tvSkip = W.tvSkip || new Set();
  const look = async () => {
    if (document.hidden || W.tvAsking || $("#dlg").open || S.offline || !S.user) return;
    let tvs;
    try { tvs = (await api("/api/tvsetup/waiting")).tvs || []; } catch { return; }
    const tv = tvs.find((t) => !W.tvSkip.has(t.id));
    if (tv && !W.tvAsking && !$("#dlg").open) tvSetupDialog("", tv);
  };
  setTimeout(look, 3000);
  setInterval(look, 15000);
}
// Settings › Signed-In Devices (2026-11-11): where this person is signed in to StormAmp (their own only: the
// server's /api/sessions), each with what it's on, when it signed in and when it was last used; any but this
// one can be signed out, or all the others at once (asked twice: the button says how many first).
async function sessionsDialog() {
  let d;
  try { d = await api("/api/sessions"); } catch (e) { return toast(e.message, 8000); }
  const day = (s) => {
    if (!s) return "";
    const a = new Date(s * 1000), n = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(a).setHours(0, 0, 0, 0)) / 864e5);
    return n <= 0 ? "today" : n === 1 ? "yesterday" : a.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  };
  const row = (x) => `<div class="sd-row"><div class="sd-what"><b>${esc(x.device || "A device (signed in before this list was kept)")}</b>` +
    `${x.current ? ` <span class="sd-here">This Device</span>` : ""}<div class="muted small">${x.since ? `Signed in ${day(x.since)} · ` : ""}Last used ${day(x.seen)}</div></div>` +
    `${x.current ? "" : `<button type="button" class="danger-ghost" data-end="${esc(x.id)}">Sign Out</button>`}</div>`;
  const list = (ss) => {
    const others = ss.filter((x) => !x.current).length;
    return `<div class="sd-list">${ss.map(row).join("") || `<p class="muted">Nobody's signed in (this PC needs no sign-in).</p>`}</div>` +
      (others > 1 ? `<p class="dlg-end"><button type="button" class="danger-ghost" id="sdOthers" data-n="${others}">Sign Out Everywhere Else</button></p>` : "");
  };
  await dialog("Signed-In Devices", `<div class="td-page sd-page">
    <p class="small">Where you're signed in to StormAmp. A device stays signed in for 30 days after it was last used. Sign out any you don't know or no longer use; that device then has to sign in with Plex again.</p>
    <div id="sdBody">${list(d.sessions)}</div></div>`, { ok: "", cancel: "Close", onOpen: (b) => {
    b.onclick = async (ev) => {
      const one = ev.target.closest("[data-end]"), all = ev.target.closest("#sdOthers");
      if (!one && !all) return;
      if (all && !all.dataset.sure) {               // (asked twice: first it says how many)
        all.dataset.sure = "1"; all.textContent = `Sign Out ${all.dataset.n} Devices?`;
        return;
      }
      (one || all).disabled = true;
      try {
        const r = await api("/api/sessions/end", one ? { id: one.dataset.end } : { others: true });
        b.querySelector("#sdBody").innerHTML = list(r.sessions);
        toast(r.ended === 1 ? "Signed out 1 device" : `Signed out ${r.ended} devices`);
      } catch (e) {
        toast(e.message, 8000);
        try { b.querySelector("#sdBody").innerHTML = list((await api("/api/sessions")).sessions); } catch {}
      }
    };
  } });
}
// Settings › Services › Push Notifications (the owner's, 2026-12-23): the Firebase project the phone apps' job
// notifications come through, set up here instead of by copying two files into the server's private folder
// (push.py set_app/set_key, app.py _api_push_setup). The key goes to the server once and is never shown back:
// only which project each file is from.
async function pushSetupDialog() {
  let st;
  try { st = await api("/api/push/setup"); } catch (e) { return toast(e.message, 8000); }
  const words = (s) => {
    const both = s.app && s.key;
    return {
      app: s.app ? `Saved: Firebase project ${esc(s.app)}.` : s.appProblem ? `<span class="bad">${esc(s.appProblem)}.</span>` : "Not chosen yet.",
      key: s.key ? `Saved and kept protected: Firebase project ${esc(s.key)}.` : "Not chosen yet.",
      state: s.ready ? (both && s.app !== s.key ? `<span class="bad">The two files are from different Firebase projects (${esc(s.app)} and ${esc(s.key)}): choose both from the same one.</span>`
          : `Ready. ${s.phones === 1 ? "1 phone has" : `${s.phones} phones have`} signed up for notifications; each phone signs up when the app's next opened.`)
        : "Not set up: the phone apps' job notifications won't arrive until both files are chosen.",
    };
  };
  await dialog("Push Notifications", `<div class="td-page psh-page">
    <p class="small">The StormAmp phone app can show your server's downloads, uploads, syncs and backups as they go, even while it's closed. They come through Google's push service (Firebase Cloud Messaging), with a Firebase project of your own (free). Only a blank nudge goes through Google: the app then asks this server what's changed, so no song, book or playlist name leaves it.</p>
    <p class="small" id="pshState" aria-live="polite"></p>
    <ol class="small">
      <li>At <a href="https://console.firebase.google.com" target="_blank" rel="noopener">console.firebase.google.com</a>, <b>Create a project</b> (any name; Google Analytics isn't needed).</li>
      <li>In the project, <b>Add app › Android</b>, with the package name <code>${esc(st.package)}</code>. Download <b>google-services.json</b>. The rest of that page's steps (adding Firebase to the app's build) aren't needed.</li>
      <li><b>Project settings › Service accounts › Generate new private key</b>. It downloads the server key.</li>
      <li>Choose the two files below, then open the StormAmp app once on each phone.</li>
    </ol>
    <div class="set-row"><span class="set-text"><b>App Details</b><span class="small">google-services.json: not secret; the app is handed it. <span id="pshApp"></span></span></span>
      <button type="button" id="pshAppPick">Choose File…</button></div>
    <div class="set-row"><span class="set-text"><b>Server Key</b><span class="small">The private key file: it stays on this server, protected, and isn't shown again. Delete the downloaded copy once it's saved. <span id="pshKey"></span></span></span>
      <button type="button" id="pshKeyPick">Choose File…</button></div>
    <input type="file" id="pshFile" accept=".json,application/json" hidden>
    <p class="small" id="pshSaid" aria-live="polite"></p>
    <div class="row"><button type="button" id="pshCheck">Check</button><button type="button" id="pshOff" class="danger">Turn Off</button></div></div>`, {
    ok: "", cancel: "Close",
    onOpen: (b) => {
      const $b = (s) => b.querySelector(s), file = $b("#pshFile"), said = $b("#pshSaid");
      const show = (s) => {
        st = s; const w = words(s);
        $b("#pshApp").innerHTML = w.app; $b("#pshKey").innerHTML = w.key; $b("#pshState").innerHTML = w.state;
        $b("#pshCheck").disabled = !s.ready; $b("#pshOff").disabled = !s.app && !s.key && !s.appProblem;
        if (s.said) said.textContent = s.said;
      };
      const send = async (body, btn) => {
        btn.disabled = true; said.textContent = "A moment…";
        try { show(await api("/api/push/setup", body)); }
        catch (e) { said.textContent = e.message; }
        finally { btn.disabled = false; show(st); }
      };
      let which = "", whichBtn = null;
      const pick = (kind, btn) => () => { which = kind; whichBtn = btn; file.value = ""; file.click(); };
      $b("#pshAppPick").onclick = pick("app", $b("#pshAppPick"));
      $b("#pshKeyPick").onclick = pick("key", $b("#pshKeyPick"));
      file.onchange = async () => {
        const f = file.files?.[0];
        if (!f || !which) return;
        if (f.size > 200000) { said.textContent = "That file's too big to be a Firebase file."; return; }
        let text;
        try { text = await f.text(); } catch { said.textContent = "That file couldn't be read."; return; }
        await send({ [which]: text }, whichBtn);
      };
      $b("#pshCheck").onclick = (ev) => send({ check: true }, ev.currentTarget);
      let sure = false;
      $b("#pshOff").onclick = (ev) => {
        const btn = ev.currentTarget;
        if (!sure) {
          sure = true; btn.textContent = "Yes, Turn Off";
          said.textContent = "Turn push notifications off? Both files are removed from the server, and phones stop getting job notifications.";
          return;
        }
        sure = false; btn.textContent = "Turn Off";
        send({ off: true }, btn);
      };
      show(st);
    },
  });
}

// Settings › API Keys (2026-11-12): keys for Home Assistant and the like (the server's auth.py and API_KEY_PATHS):
// each person's own, named, "play" (control, and choose what plays: playlists, songs by name), "control" (see and
// control their players) or "read" (see what's playing only);
// never their library, playlists or settings. A new key is shown once, to copy; any can be revoked (asked twice).
async function apiKeysDialog() {
  let d;
  try { d = await api("/api/apikeys"); } catch (e) { return toast(e.message, 8000); }
  const day = (s) => s ? new Date(s * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
  const what = { play: "Controls and Chooses Music", control: "Sees and Controls Playback", read: "Sees What's Playing", tvapps: "Updates the Samsung TV App" };
  const row = (x) => `<div class="sd-row"><div class="sd-what"><b>${esc(x.name)}</b> <span class="sd-here">${esc(what[x.scope] || x.scope)}</span>` +
    `<div class="muted small">Made ${day(x.since)} · ${x.seen ? `Last used ${day(x.seen)}` : "Not used yet"}</div></div>` +
    `<button type="button" class="danger-ghost" data-revoke="${esc(x.id)}">Revoke</button></div>`;
  const list = (ks) => ks.length ? `<div class="sd-list">${ks.map(row).join("")}</div>` : `<p class="muted small">No keys yet.</p>`;
  await dialog("API Keys", `<div class="td-page sd-page ak-page">
    <p class="small">Let Home Assistant and other home apps see what's playing on your StormAmp players, and control them. A key only reaches your own players. Only a Controls and Chooses Music key can see your playlists and song names, to play them ("play In The End from my Favourites"); no key can change playlists or reach your settings.</p>
    <div id="akBody">${list(d.keys)}</div>
    <div class="ak-new">
      <input id="akName" maxlength="60" placeholder="Name, e.g. Home Assistant" aria-label="Key name">
      <select id="akScope" aria-label="What the key can do"><option value="control">Sees and Controls Playback</option><option value="play">Controls and Chooses Music</option><option value="read">Sees What's Playing Only</option>${S.user?.owner || S.can?.tvApp ? `<option value="tvapps">Updates the Samsung TV App Only</option>` : ""}</select>
      <button type="button" id="akMake">Create Key</button>
    </div>
    <div id="akShow" hidden>
      <p class="small"><b>Copy this key now:</b> it's only shown this once. If it's lost, revoke it and make another.</p>
      <div class="share-row"><input id="akKey" readonly aria-label="The new key"><button type="button" id="akCopy">Copy Key</button></div>
      <p class="muted small">In Home Assistant, add the StormAmp integration with this key and StormAmp's address: <b>${esc(shareBase())}</b></p>
    </div>
    <h4 class="ak-ha">Home Assistant</h4>
    <p class="small">StormAmp's integration shows each of your players in Home Assistant, with what's on it and its controls. Unzip it into Home Assistant's config folder (it makes <code>custom_components/stormamp</code>), restart Home Assistant, then add StormAmp under Devices &amp; Services with a key from here.</p>
    ${window.StormAmpApp ? `<p class="muted small">Download it from StormAmp in a browser on your computer: Settings › API Keys.</p>`
      : `<p class="dlg-end" style="justify-content:flex-start"><button type="button" id="akHa">Download for Home Assistant</button></p>`}
    </div>`, { ok: "", cancel: "Close", onOpen: (b) => {
    const body = b.querySelector("#akBody"), name = b.querySelector("#akName"), make = b.querySelector("#akMake");
    const ha = b.querySelector("#akHa");   // (a plain download: the server's /api/apikeys/homeassistant.zip)
    if (ha) ha.onclick = () => { location.href = "/api/apikeys/homeassistant.zip"; };
    b.querySelector("#akCopy").onclick = async (ev) => {
      const inp = b.querySelector("#akKey"), c = ev.currentTarget;
      try { await navigator.clipboard.writeText(inp.value); c.textContent = "Copied ✓"; }
      catch { inp.select(); c.textContent = isTouch() ? "Copy It From the Box" : "Press Ctrl+C"; }
    };
    make.onclick = async () => {
      if (!name.value.trim()) { name.focus(); return toast("Give the key a name first"); }
      make.disabled = true;
      try {
        const r = await api("/api/apikeys", { name: name.value, scope: b.querySelector("#akScope").value });
        body.innerHTML = list(r.keys);
        b.querySelector("#akKey").value = r.key;
        b.querySelector("#akCopy").textContent = "Copy Key";
        b.querySelector("#akShow").hidden = false;
        name.value = "";
      } catch (e) { toast(e.message, 8000); }
      make.disabled = false;
    };
    body.onclick = async (ev) => {
      const btn = ev.target.closest("[data-revoke]");
      if (!btn) return;
      if (!btn.dataset.sure) { btn.dataset.sure = "1"; btn.textContent = "Revoke It?"; return; }   // (asked twice)
      btn.disabled = true;
      try { body.innerHTML = list((await api("/api/apikeys/revoke", { id: btn.dataset.revoke })).keys); toast("Key revoked"); }
      catch (e) { toast(e.message, 8000); try { body.innerHTML = list((await api("/api/apikeys")).keys); } catch {} }
    };
  } });
}
// Someone else signed in on this device: start them with an empty queue (their own
// queue is kept on their own device). Downloads stay, they're per device.
function setUser(u, serverId) {
  S.user = u;
  if (pageUid === null && u?.id) pageUid = String(u.id);   // (from the first answer that says who: see api())
  $("#btnLogout").title = u ? `Signed in as ${u.name}` : "";
  if (typeof bkNameShow === "function") bkNameShow();   // (books.js: the name easter eggs)
  document.body.classList.toggle("not-owner", !!u && !u.owner);
  let prev = null;
  try { prev = localStorage.getItem("ppe.uid"); localStorage.setItem("ppe.uid", u.id); } catch {}
  // ...or the app now uses another Plex server: the queue's tracks were the old one's
  let prevServer = null;
  try { prevServer = localStorage.getItem("ppe.server"); if (serverId) localStorage.setItem("ppe.server", serverId); } catch {}
  if (serverId && typeof Offline !== "undefined" && Offline.forServer) Offline.forServer(serverId);   // (another server's downloads: set aside)
  if (prevServer && serverId && prevServer !== serverId) {
    // (everyone's on this device, not only the queue playing: each person's kept queue and Recent Queues were the
    // old server's songs too, audit 2026-11-27 M6)
    try {
      const old = [];
      for (let n = 0; n < localStorage.length; n++) {
        const k = localStorage.key(n);
        if (/^ppe\.(queue|pos|qbase|recent)(\.|$)/.test(k)) old.push(k);
      }
      for (const k of old) localStorage.removeItem(k);
    } catch {}
  } else if (prev && prev !== u.id) {
    // their own queue from when they last listened here (kept when switching: whoSwitch), or none
    try {
      for (const k of ["ppe.queue", "ppe.pos", "ppe.qbase"]) {      // (ppe.qbase: the list it fills from, player.js)
        const mine = localStorage.getItem(`${k}.${u.id}`);
        if (mine) { localStorage.setItem(k, mine); localStorage.removeItem(`${k}.${u.id}`); } else localStorage.removeItem(k);
      }
    } catch {}
  }
}

// The app's on another Plex server than this device's downloads were made from (offline.js forServer): they're
// set aside, and the person's asked, once for that server, whether to remove them or keep them hidden (2026-11-20).
// Either way it can be done later: Settings > Old Downloads.
let oldDlAsking = false;
async function askOldDownloads() {
  const o = Offline.other();
  let srv = "";
  try { srv = localStorage.getItem("ppe.server") || ""; if (localStorage.getItem("ppe.dlAsked") === srv) return; } catch { return; }
  if (!o || !srv || oldDlAsking || S.offline) return;
  if ($("#dlg").open) return void setTimeout(askOldDownloads, 5000);   // (another question's up: after it)
  oldDlAsking = true;
  const yes = await dialog("Old Downloads", `<p>StormAmp is using a different Plex server now. ${plural(o.tracks, "song")} downloaded on this device ${o.tracks === 1 ? "is" : "are"} from the one before, and can't play from this one.</p>
    <p><b>Remove Them</b> frees the space${Offline.can ? " and lets you download from this server" : ""}. <b>Keep Them Hidden</b> leaves them on the device, out of sight, in case you go back to the old server: ${Offline.can ? "nothing new can be downloaded until they're removed" : "they can be removed any time"} (Settings › Old Downloads).</p>`,
    { ok: "Remove Them", cancel: "Keep Them Hidden" });
  oldDlAsking = false;
  try { localStorage.setItem("ppe.dlAsked", srv); } catch {}
  if (yes) { await Offline.removeOther(); toast("Old downloads removed"); }
  else toast("Kept, hidden. Remove them any time in Settings › Old Downloads", 8000);
}

// ---------------------------------------------------------------- who's listening
// Like Plex's profiles: everyone who signs in on this device stays signed in on it (app.py
// keeps each person's session in its own cookie). With more than one, StormAmp asks who's
// listening when it opens, unless this device opens as someone (the default, kept here).
// Switching is in Settings and the header's avatar. Each person has their own playlists,
// pins, favourite, plays and queue; the TV app (tv.js) does the same.
const W = { profiles: [], current: null, max: 8, entered: false, me: null, manage: false, armed: null, linkTimer: null };
const store = (st) => ({
  get: (k) => { try { return st().getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? st().removeItem(k) : st().setItem(k, v); } catch {} },
});
const lstore = store(() => localStorage), sstore = store(() => sessionStorage);
const whoPerson = (slot) => W.profiles.find((u) => u.slot === slot);
const AV_COLOURS = ["#c2410c", "#0f766e", "#7c3aed", "#be185d", "#1d4ed8", "#4d7c0f", "#b45309", "#0e7490"];
function avatar(u) {
  const n = String(u.name || "?");
  let h = 0;
  for (const c of n) h = (h * 31 + c.charCodeAt(0)) % 997;
  return `<span class="av" style="background:${AV_COLOURS[h % AV_COLOURS.length]}">${esc(n.charAt(0).toUpperCase())}</span>`;
}
async function loadProfiles() {
  const r = await api("/api/profiles");
  W.profiles = r.profiles || []; W.current = r.current; W.max = r.max || 8;
  const def = lstore.get("ppe.defaultProfile");
  if (def && r.authRequired && !whoPerson(def)) lstore.set("ppe.defaultProfile", null);  // (removed, or their sign-in ended)
  renderWhoBtn();
  return r;
}
// At start: false when it's asking who's listening, or switching (the page reloads)
async function whoStart(s) {
  try { await loadProfiles(); } catch { return true; }
  if (!W.profiles.length) return true;
  let chosen = sstore.get("ppe.chosen");
  if (chosen === "current" && W.current) { chosen = W.current; sstore.set("ppe.chosen", chosen); }
  if (chosen && chosen === W.current && s.loggedIn) return true;      // (chosen since this tab or app opened)
  if (!chosen) {
    const def = lstore.get("ppe.defaultProfile");
    const pick = def && whoPerson(def) ? def : W.profiles.length === 1 ? W.profiles[0].slot : null;
    if (pick && pick === W.current && s.loggedIn) { sstore.set("ppe.chosen", pick); return true; }
    if (pick) { await whoSwitch(pick); return false; }
  }
  showWho();
  return false;
}
function showWho() {
  bootDone();
  W.manage = false; W.armed = null;
  clearTimeout(W.linkTimer);
  $("#whoAdd").hidden = true;
  $("#whoPeople").hidden = $("#whoOpts").hidden = false;
  $("#whoClose").hidden = !W.entered;
  renderWho();
  $("#who").hidden = false;
}
function hideWho() { clearTimeout(W.linkTimer); $("#who").hidden = true; }
function renderWho() {
  const def = lstore.get("ppe.defaultProfile") || "";
  $("#whoTitle").textContent = W.manage ? "Remove someone from this device" : "Who's listening?";
  $("#whoPeople").innerHTML = W.profiles.map((u) => {
    const sub = W.manage ? (W.armed === u.slot ? "Click again to remove" : "Remove")
      : W.entered && u.slot === W.me ? "Listening now" : u.owner ? "Owner" : "";
    return `<button type="button" class="who-p${W.manage ? " manage" : ""}" data-slot="${esc(u.slot)}">${avatar(u)}<span class="n">${esc(u.name)}</span><span class="s">${esc(sub)}</span></button>`;
  }).join("") + (!W.manage && W.profiles.length < W.max
    ? `<button type="button" class="who-p add" data-add="1"><span class="av">+</span><span class="n">Add Someone</span><span class="s">Sign In with Plex</span></button>` : "");
  $("#whoDefault").innerHTML = `<option value="">Ask who's listening</option>` +
    W.profiles.map((u) => `<option value="${esc(u.slot)}">Open as ${esc(u.name)}</option>`).join("");
  $("#whoDefault").value = def;
  $("#whoDefault").disabled = W.manage;
  $("#whoManage").textContent = W.manage ? "Done" : "Remove someone…";
  $("#whoManage").hidden = !W.profiles.length;
}
function renderWhoBtn() {
  const u = W.entered && whoPerson(W.me), b = $("#btnWho");
  b.hidden = !u || W.profiles.length < 2;
  if (!u) return;
  b.innerHTML = avatar(u);
  b.title = `${u.name} is listening: switch`;
}
$("#whoPeople").onclick = (ev) => {
  const b = ev.target.closest(".who-p"); if (!b) return;
  if (b.dataset.add) return whoAdd();
  const slot = b.dataset.slot;
  if (!W.manage) return whoChoose(slot);
  if (W.armed !== slot) { W.armed = slot; return renderWho(); }
  whoForget(slot);
};
$("#whoDefault").onchange = () => {
  const slot = $("#whoDefault").value || null, u = slot && whoPerson(slot);
  lstore.set("ppe.defaultProfile", slot);
  toast(u ? `StormAmp will open as ${u.name} on this device` : "StormAmp will ask who's listening when it opens");
};
$("#whoManage").onclick = () => { W.manage = !W.manage; W.armed = null; renderWho(); };
$("#whoClose").onclick = hideWho;
$("#btnWho").onclick = () => openWho();
async function openWho() {
  try { await loadProfiles(); } catch (e) { return toast(e.message); }
  showWho();
}
async function whoChoose(slot) {
  if (W.entered && slot === W.me) return hideWho();                    // (already them)
  if (!W.entered && slot === W.current) { sstore.set("ppe.chosen", slot); hideWho(); return start(); }
  await whoSwitch(slot);
}
// Leaving this person: their queue is kept for when they're back (see setUser), and Plex is
// told the music stopped while still signed in as them
async function leavePerson() {
  if (!W.entered) return true;
  if (!(await confirmLeave())) return false;
  try {
    const id = S.user?.id;
    let q = null, p = null, b = null;
    if (window.StormAmpApp) {                        // the Android app's player has the queue
      const st = JSON.parse(window.StormAmpApp.state());
      if (st?.queue?.length && st.index >= 0) {
        q = JSON.stringify({ q: st.queue.map((_, k) => k), i: st.index, from: st.from || "", orig: null, tracks: st.queue });
        p = JSON.stringify({ rk: st.queue[st.index].ratingKey, at: Math.floor(st.pos || 0) });
      }
    } else {
      if (curTrack()) savePos(true);
      q = localStorage.getItem("ppe.queue"); p = localStorage.getItem("ppe.pos"); b = localStorage.getItem("ppe.qbase");
    }
    if (id) for (const [k, v] of [["ppe.queue", q], ["ppe.pos", p], ["ppe.qbase", b]]) v ? localStorage.setItem(`${k}.${id}`, v) : localStorage.removeItem(`${k}.${id}`);
  } catch {}
  stopPlayer();
  await new Promise((r) => setTimeout(r, 500));       // (the "stopped" to Plex goes as them)
  return true;
}
async function whoSwitch(slot) {
  const u = whoPerson(slot);
  // (they set a PIN: Settings › Profile PIN, audit 2026-11-20 and M12. Asked for, and checked, before whoever's listening
  // is let go of - `check` changes nothing on the server: it was asked once their music had been stopped and their
  // queue put away, so a wrong tile and Cancel cost them both, deep review 2026-11-21)
  let pin;
  try { await api("/api/profiles/switch", { slot, check: true }); }
  catch (e) {
    if (!(e.status === 403 && e.data?.pin)) return switchFailed(e);
    // (a wrong PIN: said in the window, the PIN as typed - 23 Dec 2026)
    pin = await askPin(`${u ? u.name + "'s" : "Their"} PIN, to listen as them:`,
      (p) => api("/api/profiles/switch", { slot, check: true, pin: p }).then(() => "", (e2) => e2.message));
    if (!pin) return showWho();                    // (changed their mind: nothing's been touched)
  }
  if (!(await leavePerson())) return;
  toast(`Switching to ${u ? u.name : "them"}…`, 10000);
  try { await api("/api/profiles/switch", pin ? { slot, pin } : { slot }); }
  catch (e) { return switchFailed(e); }
  sstore.set("ppe.chosen", slot);
  try { localStorage.setItem("ppe.switched", String(Date.now())); } catch {}   // (this browser's other tabs: followTab)
  window.StormAmpApp?.userChanged?.();               // (Android Auto shows their playlists)
  location.replace(location.pathname);                // a fresh start as them
}
async function askPin(say, check) {
  const b = await dialog("PIN", `<p>${esc(say)}</p>
    <input id="pinIn" type="password" inputmode="numeric" autocomplete="off" maxlength="12" pattern="[0-9]*">`,
    { ok: "Switch", onOpen: (x) => { enterIsOk(x); setTimeout(() => x.querySelector("#pinIn")?.focus(), 50); },
      check: check && ((x) => check(x.querySelector("#pinIn").value.trim())) });
  return b ? b.querySelector("#pinIn").value.trim() : null;
}
// Enter in a dialog's box presses its OK (the form's first button is Cancel, which is what Enter pressed).
function enterIsOk(body) {
  body.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); $("#dlg form").requestSubmit($("#dlgOk")); }   // (as OK: its check, if it has one)
  });
}
async function switchFailed(e) {
  toast(e.message + (e.status === 401 ? " Add them again to sign in." : ""), 6000);
  try { await loadProfiles(); } catch {}
  return showWho();
}
// Another tab of this browser switched who's listening, or signed in as someone else (2026-11-20). The sign-in is
// the browser's, not the tab's, so from then this tab's requests went as the new person while it still showed the
// old one: their ratings, playlist changes and plays, under the wrong name. Now it follows: its music stops
// (nothing told to Plex, nothing saved or forgotten: the kept queue is the new person's by now) and it starts again
// as whoever's signed in. Changes not yet applied to a playlist go: they were the other person's to make.
function followTab() {
  if (W.gone) return;
  W.gone = true;
  if (typeof dropPlayer === "function") dropPlayer();
  sstore.set("ppe.chosen", "current");
  location.replace(location.pathname);
}
window.addEventListener("storage", (ev) => {
  if (!S.user) return;                                // (not started as anyone yet: nothing to be wrong about)
  if (ev.key === "ppe.switched" || (ev.key === "ppe.uid" && ev.newValue && ev.newValue !== S.user.id)) followTab();
});
async function whoForget(slot) {
  const u = whoPerson(slot), me = slot === (W.entered ? W.me : W.current);
  if (me && !(await leavePerson())) return;
  try { await api("/api/profiles/forget", { slot }); }
  catch (e) { return toast("Couldn't remove them: " + e.message); }
  if (u) { try { for (const k of ["ppe.queue", "ppe.pos", "ppe.qbase"]) localStorage.removeItem(`${k}.${u.id}`); } catch {} }
  if (lstore.get("ppe.defaultProfile") === slot) lstore.set("ppe.defaultProfile", null);
  if (me) { sstore.set("ppe.chosen", null); window.StormAmpApp?.userChanged?.(); return location.replace(location.pathname); }
  toast(`${u ? u.name : "They"} can't listen on this device now (until they sign in again)`);
  try { await loadProfiles(); } catch {}
  W.armed = null;
  if (W.profiles.length < 2) W.manage = false;
  renderWho();
}
// Adding someone: a code for plex.tv/link (on their own phone: it can't pick up whoever is
// signed in to Plex in this browser), or Plex's page here
async function whoAdd() {
  $("#whoPeople").hidden = $("#whoOpts").hidden = true;
  $("#whoAdd").hidden = false;
  $("#whoTitle").textContent = "Add someone";
  $("#whoCode").textContent = "····";
  $("#whoAddNote").textContent = "Getting a code…";
  try {
    const r = await api("/api/plex/tvstart", {});
    $("#whoCode").textContent = r.code;
    $("#whoAddNote").textContent = "Waiting for them to sign in…";
    const until = Date.now() + 14 * 60 * 1000;
    const poll = () => {
      W.linkTimer = setTimeout(async () => {
        if ($("#whoAdd").hidden || $("#who").hidden) return;
        if (Date.now() > until) { $("#whoAddNote").textContent = "That code ran out: go Back and try again."; return; }
        let r;
        try { r = await api("/api/plex/finish", homeFinishBody()); }
        catch (e) {
          if (e.status === 401 || !e.status) return poll();     // not yet
          $("#whoAddNote").textContent = e.message;
          return;
        }
        if (r.pick) { hideWho(); return homePick(r.users, { ask: r.ask, leave: true, cancel: () => openWho() }); }   // (a Plex Home)
        // signed in as them now: Plex was playing as the one before, so stop that
        if (W.entered) { stopPlayer(); }
        sstore.set("ppe.chosen", "current");
        window.StormAmpApp?.userChanged?.();
        location.replace(location.pathname);
      }, 4000);
    };
    poll();
  } catch (e) { $("#whoAddNote").textContent = "Couldn't get a code: " + e.message; }
}
$("#whoAddBack").onclick = () => { showWho(); };

// ---------------------------------------------------------------- Plex Home: Select User (26 Dec 2026)
// An account in a Plex Home picks which of its users to be, managed ones too, as in Plex's own apps: just after
// Plex's sign-in (finishPlexLogin, whoAdd), and from Switch User in Activity once in (activity.js). A Home PIN is
// asked for here; so is a StormAmp Profile PIN, for a Home user with no Home PIN (app.py plex_home_pick says which).
// "Always use this account": this device picks them by itself at the next sign-in (when no PIN's needed), and opens
// as them (Who's Listening's default). The device's Plex Home sign-in is kept by the server, so switching is instant.
const HOME_ALWAYS = "ppe.homeAlways";
function homeFinishBody() { return { home: true, ...(lstore.get(HOME_ALWAYS) ? { always: lstore.get(HOME_ALWAYS) } : {}) }; }
async function homeSwitch() {
  let r;
  try { r = await api("/api/plex/home"); } catch (e) { return toast(e.message, 8000); }
  homePick(r.users, { leave: true, cancel: () => {} });
}
// opt: ask (a Home user's id: their PIN asked for at once - the device always uses them), leave (someone may be
// listening on this page: their music stopped and queue kept first, leavePerson), cancel (Cancel pressed)
function homePick(users, opt = {}) {
  let el = $("#homePick");
  if (!el) {
    el = document.createElement("section");
    el.id = "homePick"; el.className = "login home-pick";
    document.body.appendChild(el);
  }
  const always = lstore.get(HOME_ALWAYS) || "";
  const tile = (u) => {
    const sub = u.current ? "Listening now" : u.managed ? "Managed Account" : u.admin ? "Admin" : "";
    const face = u.face ? `<img class="av" alt="" src="/api/plex/home/face?id=${encodeURIComponent(u.id)}" data-letter="${esc(u.name)}">` : avatar(u);
    return `<button type="button" class="who-p" data-hid="${esc(u.id)}">${face}<span class="n">${esc(u.name)}</span><span class="s">${u.pin ? '<span class="home-lock" title="Asks for a PIN" aria-label="Asks for a PIN">🔒</span> ' : ""}${esc(sub)}</span></button>`;
  };
  el.innerHTML = `<div class="login-card who-card">
    <div class="brand logo" aria-label="StormAmp"><span class="brand-mark" aria-hidden="true"></span><span>Storm<span class="amp">Amp</span></span></div>
    <h2>Select User</h2>
    <div class="who-people">${users.map(tile).join("")}</div>
    <label class="home-always"><input type="checkbox" id="homeAlways"${always && users.some((u) => u.id === always) ? " checked" : ""}> Always use this account</label>
    <p class="err small" id="homeErr" hidden></p>
    <div class="who-btns"><button type="button" class="ghost" id="homeCancel">Cancel</button></div>
  </div>`;
  el.hidden = false;
  $("#login").hidden = true;                          // (Select User is the sign-in's next step)
  el.querySelectorAll("img.av").forEach((im) => { im.onerror = () => { im.outerHTML = avatar({ name: im.dataset.letter }); }; });
  const busy = (on) => el.querySelectorAll("button").forEach((b) => { b.disabled = on; });
  const say = (m) => { $("#homeErr").textContent = m || ""; $("#homeErr").hidden = !m; };
  el.querySelector("#homeCancel").onclick = () => { el.hidden = true; opt.cancel?.(); };
  const pick = async (id) => {
    const u = users.find((x) => x.id === id);
    if (!u) return;
    if (u.current) { el.hidden = true; return opt.cancel?.(); }       // (already them)
    say("");
    let pin = null;
    if (u.pin) {
      // (asked, and checked, before anyone's music is stopped: `check` signs nobody in)
      pin = await askPin(`${u.name}'s ${u.pin === "plex" ? "Plex Home PIN" : "PIN"}:`,
        (p) => api("/api/plex/home/pick", { id, pin: p, check: true }).then(() => "", (e) => e.message));
      if (!pin) return;
    }
    if (opt.leave && !(await leavePerson())) return;
    busy(true);
    toast(`Switching to ${u.name}…`, 10000);
    let r;
    try { r = await api("/api/plex/home/pick", pin ? { id, pin } : { id }); }
    catch (e) { busy(false); say(e.message); return; }        // (a Home user without this server's music, say)
    if ($("#homeAlways").checked) { lstore.set(HOME_ALWAYS, id); if (r.slot) lstore.set("ppe.defaultProfile", r.slot); }
    else if (lstore.get(HOME_ALWAYS)) { lstore.set(HOME_ALWAYS, null); lstore.set("ppe.defaultProfile", null); }   // (what ticking it set)
    sstore.set("ppe.chosen", "current");
    try { localStorage.setItem("ppe.switched", String(Date.now())); } catch {}   // (this browser's other tabs: followTab)
    window.StormAmpApp?.userChanged?.();               // (Android Auto shows their playlists)
    location.replace(location.pathname);                // a fresh start as them
  };
  el.querySelector(".who-people").onclick = (ev) => { const b = ev.target.closest("[data-hid]"); if (b) pick(b.dataset.hid); };
  setTimeout(() => el.querySelector(".who-p")?.focus(), 50);
  if (opt.ask) pick(opt.ask);
}
$("#whoPlex").onclick = async () => {
  if (!(await leavePerson())) return;
  sstore.set("ppe.chosen", "current");                // back from Plex's page: in as them
  try { location.href = (await api("/api/plex/start", {})).url; }
  catch (e) { $("#whoAddNote").textContent = e.message; }
};

// ---------------------------------------------------------------- a message that names a setting opens it
// Where music videos go (Settings › Folders › Music Videos, 27 Dec 2026: mvmove.py), for the pages' words. place: the
// server's "mvPlace" (Separate Folder, "folder", when it isn't known).
function mvGoesTo(place) {
  return place === "alongside" ? "beside its song in your music library (named after the song's file, ending “-video”; one with no song there goes in the artist's folder)"
    : "in Plex's music videos folder as “Artist - Title”";
}
// The user's rule (24 Dec 2026): never just say "it's in Settings › Folders"; put a button there that opens it.
// sayHtml(msg): the message as HTML, with that button after it (back: the name of the window it's in, on window, to
// come back to). A toast gets its button by itself. These are all the owner's, so only the owner sees the button.
const SET_GO = {
  "Folders › Network Folder": () => netFolderDialog(),
  "Folders": () => foldersDialog("files"),
  "Information Providers": () => window.EditInfo.providersDialog(),
  "People": () => peopleDialog(),
  "Deleted Songs": () => LibDel.page(),
  "Music Libraries": () => musicLibrariesDialog(),
  "AI Helper": () => window.StormPicsUI.aiDialog(),
  "Move StormAmp": () => moveStormAmp(),
  "Playlist Backups": () => pbkDialog(),
  "YouTube Music Downloads": () => window.ytdlDialog(),
  "Self-Hosted Services": () => servicesDialog(),
  "Tidal": () => tidalDialog("tidal"),
  "YouTube Music": () => tidalDialog("ytm"),
  "Spotify": () => tidalDialog("spotify"),
};
const SET_GO_RE = new RegExp(`Settings › (?:(?:Library|Services|People|Server|Plex) › )?(${Object.keys(SET_GO).join("|")})`);
const setGoIn = (msg) => document.body.classList.contains("is-owner") ? SET_GO_RE.exec(String(msg ?? ""))?.[1] : undefined;
const setGoLabel = (go, msg) => go !== "Folders › Network Folder" ? `Open ${go}` : /\bfind\b/i.test(msg) ? "Find My Music Folder" : "Open Network Folder";
function sayHtml(msg, back = "", label = "") {
  const go = setGoIn(msg);
  return esc(msg) + (go ? `<button type="button" class="set-go" data-setgo="${esc(go)}" data-setback="${esc(back)}" data-setlabel="${esc(label)}">${esc(setGoLabel(go, msg))}</button>` : "");
}
// (back: the window to come back to, with "‹ label" at its top)
function setGoOpen(name, back, label) {
  if ($("#dlg").open) $("#dlg").close();
  setTimeout(async () => {
    if (back) dlgFrom = { back, until: Date.now() + 20000, label };
    try { await SET_GO[name](); } finally { dlgFrom = null; }
  });
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest?.("[data-setgo]");
  if (b) setGoOpen(b.dataset.setgo, window[b.dataset.setback], b.dataset.setlabel);
});

let toastTimer;
// act: [label, fn], a button on it (Undo, say)
// act: a button [label, fn], or a list of them
// Every toast can be put away (14 Dec, "they need to get out of my way"): its ✕, a swipe sideways or down, Escape,
// or - one with no button of its own - a tap anywhere on it. A tap on the words of one WITH a button (Undo, Show)
// does nothing: only the button itself does its thing. One toast at a time, the new one in the old one's place.
let toastSwiped = false;
function toastHide() {
  clearTimeout(toastTimer);
  const t = $("#toast"); t.hidden = true; t.style.transform = t.style.opacity = ""; t.classList.remove("toast-drag");
}
function toast(msg, ms = 3500, act) {
  const go = act ? null : setGoIn(msg);               // (it says to change a setting: a button that opens it)
  if (go) { act = [setGoLabel(go, msg), () => setGoOpen(go)]; ms = Math.max(ms, 10000); }
  const t = $("#toast"), acts = !act ? [] : Array.isArray(act[0]) ? act : [act];
  t.textContent = ""; t.style.transform = t.style.opacity = ""; t.classList.remove("toast-drag"); toastSwiped = false;
  const m = document.createElement("span");
  m.className = "toast-msg"; m.textContent = msg;
  t.append(m);
  for (const a of acts) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "toast-act"; b.textContent = a[0];
    b.onclick = (ev) => { ev.stopPropagation(); if (toastSwiped) { toastSwiped = false; return; } toastHide(); a[1](); };
    t.append(b);
  }
  const x = document.createElement("button");
  x.type = "button"; x.className = "toast-x"; x.textContent = "✕"; x.title = "Dismiss"; x.setAttribute("aria-label", "Dismiss");
  x.onclick = (ev) => { ev.stopPropagation(); toastHide(); };
  t.append(x);
  t.classList.toggle("toast-has-act", acts.length > 0);
  // (just above the player, however tall it is: the fixed 84 px sat over a phone's two-row player, 14 Dec. Under Now
  // Playing, or with no player, the style sheet's own place)
  const pl = $("#player");
  t.style.bottom = pl && !pl.hidden && pl.offsetHeight && !document.body.classList.contains("np-open") ? pl.offsetHeight + 10 + "px" : "";
  t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(toastHide, ms);
}
(() => {
  const t = $("#toast");
  if (!t) return;
  let d = null;                                       // { x, y, id, dx, dy, on } while a finger or the mouse is down on it
  t.addEventListener("pointerdown", (ev) => {
    if (ev.button > 0) return;
    d = { x: ev.clientX, y: ev.clientY, id: ev.pointerId, dx: 0, dy: 0, on: false };
    toastSwiped = false;
  });
  t.addEventListener("pointermove", (ev) => {
    if (!d || ev.pointerId !== d.id) return;
    d.dx = ev.clientX - d.x; d.dy = Math.max(0, ev.clientY - d.y);
    if (!d.on && Math.hypot(d.dx, d.dy) > 8) {
      d.on = true; toastSwiped = true; t.classList.add("toast-drag");
      try { t.setPointerCapture(d.id); } catch { /* (gone already) */ }
    }
    if (!d.on) return;
    const side = Math.abs(d.dx) >= d.dy;
    t.style.transform = side ? `translateX(calc(-50% + ${d.dx}px))` : `translate(-50%, ${d.dy}px)`;
    t.style.opacity = String(Math.max(0.15, 1 - (side ? Math.abs(d.dx) / 160 : d.dy / 80)));
  });
  const up = (ev) => {
    if (!d || ev.pointerId !== d.id) return;
    const was = d; d = null;
    if (!was.on) return;
    if (ev.type === "pointerup" && (Math.abs(was.dx) > 60 || was.dy > 30)) return toastHide();
    t.classList.remove("toast-drag"); t.style.transform = t.style.opacity = "";   // (not far enough: back it goes)
  };
  t.addEventListener("pointerup", up);
  t.addEventListener("pointercancel", up);
  // (a tap: one with no button of its own goes; one with Undo or Show stays, so a near miss doesn't lose it)
  t.addEventListener("click", () => {
    if (toastSwiped) { toastSwiped = false; return; }
    if (!t.classList.contains("toast-has-act")) toastHide();
  });
  // (Escape puts it away too, and still does whatever else it does - closing Now Playing, a menu)
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !t.hidden) toastHide(); }, true);
})();

// ---------------------------------------------------------------- dialog
// A window opened from Settings (dlgFrom, set by player.js's settings menu for the next
// dialog only, and only for a few seconds, in case that window never comes) has "‹ Settings",
// which closes it as Cancel would and opens Settings again.
// check(body): run when OK is pressed, with the window still open. It answers what's wrong (words, or it throws), and
// the window stays as it is, everything typed in it kept, with that said under it; nothing (or "") and it closes as OK
// did. The user's rule (23 Dec 2026): a box is never emptied, or put back as it was, because what's in it won't do.
let dlgFrom = null;   // { back, until }
let dlgOn = null;     // (the last window's way back: keepBack)
// The user's rule (27 Dec 2026): every page opened from Settings can go back. A page that closes and opens itself (or
// the next step) again keeps its "‹ Settings" with keepBack(open), as sub() in player.js gives it the first time.
function keepBack(open) {
  const was = dlgOn;
  if (was) dlgFrom = { back: was.back, label: was.label, until: Date.now() + 20000 };
  return Promise.resolve().then(open).finally(() => { if (was) dlgFrom = null; });
}
function dialog(title, html, { ok = "OK", cancel = "Cancel", onOpen, check } = {}) {
  const from = dlgFrom && Date.now() < dlgFrom.until ? dlgFrom.back : null, fromName = (from && dlgFrom.label) || "Settings";
  dlgFrom = null;
  dlgOn = from ? { back: from, label: fromName } : null;
  return new Promise((resolve) => {
    const d = $("#dlg");
    const back = $("#dlgBack");
    back.hidden = !from;
    back.textContent = `‹ ${fromName}`;
    back.onclick = from ? () => { d.close(); setTimeout(from); } : null;
    $("#dlgTitle").textContent = title;
    // (a fresh body each time: the last dialog's listeners go with the old one, audit 2026-11-17)
    const old = $("#dlgBody"), fresh = old.cloneNode(false);
    // (a video or sound in the box before - the year video's - stops with it: taken off the page, it plays on unseen)
    for (const m of old.querySelectorAll("video, audio")) { try { m.pause(); } catch { /* (not playing) */ } }
    old.replaceWith(fresh);
    fresh.innerHTML = html;
    $("#dlgOk").textContent = ok;
    $("#dlgOk").hidden = !ok;
    $("#dlgCancel").textContent = cancel || "Close";
    if (onOpen) onOpen($("#dlgBody"));
    const form = d.querySelector("form"), okBtn = $("#dlgOk");
    okBtn.disabled = false;
    // (with a check, Enter in a box is OK, as enterIsOk makes it: the form's first button, which Enter would press, is
    // Cancel - and that would close it, with what was typed)
    if (check) fresh.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.defaultPrevented && e.target.tagName === "INPUT" && !["checkbox", "radio", "button"].includes(e.target.type)) {
        e.preventDefault(); form.requestSubmit(okBtn);
      }
    });
    form.onsubmit = !check ? null : async (ev) => {
      if (ev.submitter && ev.submitter !== okBtn) return;          // (Cancel: as ever)
      ev.preventDefault();
      if (okBtn.disabled) return;
      const body = $("#dlgBody");
      okBtn.disabled = true;
      let err;
      try { err = await check(body); } catch (e) { err = e?.message || String(e); }
      okBtn.disabled = false;
      if (!d.open || $("#dlgBody") !== body) return;               // (closed, or another window, meanwhile)
      let p = body.querySelector(":scope > .dlg-err");
      if (err) {
        if (!p) { p = document.createElement("p"); p.className = "dlg-err notice bad small"; p.setAttribute("role", "alert"); body.append(p); }
        p.textContent = err;
        p.scrollIntoView({ block: "nearest" });
        return;
      }
      p?.remove();
      d.close("ok");
    };
    // (not a late close event of the dialog before, come once this one is open)
    d.onclose = () => { if (!d.open) { navOver(null); resolve(d.returnValue === "ok" ? $("#dlgBody") : null); } };
    d.returnValue = "";
    d.showModal();
    navOver(title === "Settings" || from ? "settings" : null);   // (a refresh opens Settings again: navRestore)
  });
}

// ---------------------------------------------------------------- address boxes
// An address that has to start http:// or https:// (the user's ask, 23 Dec 2026): the scheme is a drop-down in front
// of the box, never typed. A whole address typed or pasted in has its http:// or https:// moved into the drop-down
// (the listener below, for any input with data-urlbox and the drop-down just before it). What's saved is still the
// whole address (urlBoxValue), so every address saved before reads back as it was.
// The port has its own box after it (the user's ask, 23 Dec 2026), which can be left empty: then the address is used as
// typed, so a whole address with its port, or one with none (https://music.example.com), still works. A port pasted or
// typed after the name (":8484") moves into the port box; typing ":" at the end of the name goes to the port box.
const URL_SCHEME = /^\s*(https?):\/\//i;
const URL_PORT = /^(|.*[^:]):(\d{1,5})$/;           // (the name's own ":port" - not IPv6's colons, which are in [ ])
// an address split up: scheme ("http://", or "" with none), the name (and any path), the port ("" with none)
function urlSplit(value) {
  const v = String(value || "").trim(), m = URL_SCHEME.exec(v);
  const rest = v.replace(URL_SCHEME, ""), cut = rest.search(/[/?#]/);
  const host = cut < 0 ? rest : rest.slice(0, cut), path = cut < 0 ? "" : rest.slice(cut);
  const p = URL_PORT.exec(host);
  return { sch: m ? `${m[1].toLowerCase()}://` : "", name: (p ? p[1] : host) + path, port: p ? p[2] : "" };
}
// (auto: a first choice, "Either", for an address the server tries both ways - the Plex server's)
// (port: the service's usual port, said beside the box by each caller's own text. Never shown in the empty box: empty
// means no port, and the number there in grey would look filled in)
function urlBox(id, value = "", { placeholder = "", dflt = "http://", label = "Address", cls = "", auto = false, port = "" } = {}) {
  const u = urlSplit(value), sch = u.sch || (auto ? "" : dflt);
  return `<span class="url-box${cls ? ` ${cls}` : ""}"><select id="${id}Sch" class="url-sch" aria-label="${esc(label)}: http or https">` +
    (auto ? `<option value=""${sch ? "" : " selected"}>Either</option>` : "") +
    ["http://", "https://"].map((o) => `<option${o === sch ? " selected" : ""}>${o}</option>`).join("") + `</select>` +
    `<input id="${id}" class="url-rest" data-urlbox="1" value="${esc(u.name)}" ` +
    `placeholder="${esc(urlSplit(placeholder).name)}" aria-label="${esc(label)}" autocomplete="off" autocapitalize="off" ` +
    `spellcheck="false" inputmode="url">` + urlPortBox(`${id}Port`, u.port, label, port) + `</span>`;
}
// the port box itself (Self-Hosted Services draws its rows without urlBox, so it's on its own)
function urlPortBox(id, value, label, port) {
  return `<span class="url-colon" aria-hidden="true">:</span><input${id ? ` id="${id}"` : ""} class="url-port" value="${esc(value || "")}" ` +
    `placeholder="Port" aria-label="${esc(label)}: port${port ? ` (usually ${esc(port)}; leave empty for none)` : " (leave empty for none)"}" ` +
    `inputmode="numeric" maxlength="5" autocomplete="off" spellcheck="false">`;
}
const urlPortOf = (input) => (input?.parentElement?.querySelector(".url-port") || null);
// the whole address from an urlBox's input (its drop-down's scheme, what's typed, and the port box if it has one);
// "" when nothing is. A port in the port box wins over one typed after the name.
function urlBoxValue(input) {
  const u = urlSplit((input?.value || "").trim().replace(/\/+$/, ""));
  if (!u.name) return "";
  const sel = input?.previousElementSibling, pb = urlPortOf(input);
  const port = (pb?.value || "").trim().replace(/^:/, "") || u.port;
  const cut = u.name.search(/[/?#]/), host = cut < 0 ? u.name : u.name.slice(0, cut), path = cut < 0 ? "" : u.name.slice(cut);
  return (sel?.tagName === "SELECT" ? sel.value : "http://") + host + (port ? `:${port}` : "") + path;
}
// (just what's in the three, even half filled: to draw them again as they were typed)
function urlBoxRaw(input) {
  const sel = input?.previousElementSibling, port = (urlPortOf(input)?.value || "").trim();
  return (sel?.tagName === "SELECT" ? sel.value : "") + (input?.value || "").trim() + (port ? `:${port}` : "");
}
// (set from code, e.g. Find On Network's pick: the drop-down, the box and the port box)
function urlBoxSet(input, value) {
  const u = urlSplit(value), sel = input?.previousElementSibling, pb = urlPortOf(input);
  if (u.sch && sel?.tagName === "SELECT") sel.value = u.sch;
  if (pb) { input.value = u.name; pb.value = u.port; }
  else input.value = u.name + (u.port ? `:${u.port}` : "");
}
// typed or pasted: the scheme into the drop-down; a ":port" after the name into the port box once it's whole
// (pasted, or the box left), so typing "192.168.1.20:8484" a key at a time isn't pulled apart half way
function urlBoxTidy(i, whole) {
  const m = URL_SCHEME.exec(i.value), sel = i.previousElementSibling;
  if (m) { if (sel?.tagName === "SELECT") sel.value = `${m[1].toLowerCase()}://`; i.value = i.value.slice(m[0].length); }
  const pb = urlPortOf(i);
  if (!pb || !whole) return;
  const u = urlSplit(i.value);
  if (u.port) { i.value = u.name; pb.value = u.port; }
}
document.addEventListener("input", (ev) => {
  const i = ev.target;
  if (i?.classList?.contains("url-port")) { const d = i.value.replace(/\D/g, ""); if (d !== i.value) i.value = d; return; }
  if (!i?.dataset?.urlbox) return;
  const pb = urlPortOf(i);
  // (":" typed at the end of the name: on to the port box, the ":" being the one shown between them)
  if (pb && ev.data === ":" && i.selectionStart === i.value.length && !/[/?#\[]/.test(i.value)) {
    i.value = i.value.slice(0, -1); pb.focus(); pb.select?.(); return;
  }
  urlBoxTidy(i, ev.inputType === "insertFromPaste" || ev.inputType === "insertReplacementText" || ev.inputType === "insertFromDrop");
}, true);
document.addEventListener("change", (ev) => { if (ev.target?.dataset?.urlbox) urlBoxTidy(ev.target, true); }, true);

// ---------------------------------------------------------------- state
// (S.offline with S.plexOff: StormAmp answers but Plex doesn't. Plex's music is as it is offline, the downloads; what
// doesn't need Plex - Books, the music services, Settings - carries on. 2026-11-23)
const noServer = () => S.offline && !S.plexOff;
const S = {
  plexOff: false,
  playlists: [],
  ext: { tidal: [], ytm: [], spotify: [] },   // the owner's own playlists on each service (see openExt)
  ed: null,          // current editor, see openEditor()
  imp: null,         // current import result
  backups: null,
  uid: 0,
  pins: [],          // the person's pinned playlists, in the order pinned: Plex ids, "tidal:…", "ytm:…"
  fav: null,         // the person's favourite (a Plex playlist's id): the header's ★ plays it
};
const newRow = (t, itemId = null) => ({ uid: ++S.uid, itemId, t });
// The streaming services: the owner's own playlists there show in the list (view-only,
// played from the library), songs can be added to them, and each has its own mode
// (tidal.js) for the copies of Plex playlists kept there.
const SVC = {
  tidal: { key: "tidal", name: "Tidal", track: (id) => `https://tidal.com/track/${encodeURIComponent(id)}`,
    playlist: (id) => `https://tidal.com/playlist/${encodeURIComponent(id)}` },
  ytm: { key: "ytm", name: "YouTube Music", track: (id) => `https://music.youtube.com/watch?v=${encodeURIComponent(id)}`,
    playlist: (id) => `https://music.youtube.com/playlist?list=${encodeURIComponent(id)}` },
  spotify: { key: "spotify", name: "Spotify", track: (id) => `https://open.spotify.com/track/${encodeURIComponent(id)}`,
    playlist: (id) => `https://open.spotify.com/playlist/${encodeURIComponent(id)}` },
};
const isSvc = (app) => Object.hasOwn(SVC, app);

// "viewEmpty" is home: the library browser beside the playlist list. Phones show only the
// list there; "viewLibrary" is the same browser as its own screen (phones' Browse button).
function setView(v, keepFull) {
  // (a computer's full-window playlist list, showPlFull: any page shown ends it)
  if (!keepFull) document.body.classList.remove("pl-full");
  // a service's page is the home of its mode (on phones too: it lists the playlists itself)
  const tidalHome = v === "viewEmpty" && isSvc(S.app);
  if (tidalHome) S.tdPid = null;
  const home = v === "viewEmpty" && !tidalHome;
  const shown = home ? "viewLibrary" : tidalHome ? "viewTidal" : v;
  for (const id of ["viewLibrary", "viewPlaylist", "viewEditor", "viewImport", "viewTidal", "viewBooks"]) $("#" + id).hidden = id !== shown;
  // phones show either the playlist list or the open view, never both
  // (a phone's playlist list is hidden while a page is open, which loses its scroll: kept, and
  // put back when it's shown again)
  const side = $(".side"), sideWas = side.offsetParent !== null;
  if (sideWas) S.plScroll = $("#plList").scrollTop;
  document.body.classList.toggle("m-detail", !home);
  if (!sideWas && side.offsetParent !== null && S.plScroll) {
    const y = S.plScroll;
    $("#plList").scrollTop = y;
    requestAnimationFrame(() => { $("#plList").scrollTop = y; });   // (after the list is drawn again)
  }
  $("#btnBack").hidden = home || (shown === "viewTidal" && !S.tdPid);
  if (!home) $("#main").scrollTop = 0;
  if (shown === "viewLibrary") mountBrowse("home");
  if (shown === "viewTidal") { S.tdDone = tidalRender(); navRecord(); }
  if (shown === "viewBooks") { S.bkDone = booksRender(); navRecord(); }   // (books.js)
  renderApp();
}
const booksShown = () => !$("#viewBooks").hidden;
// the Library tab is lit while the library's showing in Player mode (on a phone, as its own
// screen; at home a phone shows the playlists), Playlists otherwise
const libShown = () => S.app === "play" && !$("#viewLibrary").hidden && !plFull() && (!isPhone() || document.body.classList.contains("m-detail"));
// a computer's Playlists tab (2026-11-18, the owner's ask): the playlists as a page of their own, across the
// whole window, rather than only the list beside the library. Picking one, the Library tab or the logo goes
// back to the usual list-beside-the-page. (Phones' home is the list already.) It's the same list in Edit
// Mode (app: "play" or "edit"; else the mode that's on).
const plFull = () => document.body.classList.contains("pl-full") && !isPhone();
async function showPlFull(scroll, app) {
  const want = app || (S.app === "edit" ? "edit" : "play");
  if (!(await confirmLeave())) return false;
  if (S.app !== want) await setApp(want, true);
  if (S.app !== want) return false;               // (the editor's changes were kept)
  S.ed = null; S.imp = null; S.pv = null; S.pickFor = null;
  $("#drawer").hidden = true;
  document.body.classList.add("pl-full");          // (before setView, so the page it records is this one)
  setView("viewEmpty", true);
  renderPlaylists();
  $("#plList").scrollTop = scroll || 0;
  navRecord();
  return true;
}
// the Library tab: the library page in Player mode (beside the playlists on a computer)
async function goLibrary() {
  if (!(await confirmLeave())) return false;
  if (S.app !== "play") await setApp("play", true);
  if (S.app !== "play") return false;             // (the editor's changes were kept)
  S.ed = null; S.imp = null; S.pv = null; S.pickFor = null;
  $("#drawer").hidden = true;
  renderPlaylists();
  setView(isPhone() ? "viewLibrary" : "viewEmpty");
  return true;
};
$("#btnBack").onclick = async () => {
  if (!(await confirmLeave())) return;
  S.ed = null; S.imp = null; S.pv = null;
  $("#drawer").hidden = true;
  setView("viewEmpty");
  renderPlaylists();
};
// the StormAmp mark: home (the playlists and library; a service's own page in its mode).
// On phones it stands in for the back button above.
$("#btnHome").onclick = () => { closeNowPlaying?.(); $("#btnBack").onclick(); };
$("#btnHome").onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); $("#btnHome").click(); } };

// ---- back / forward: each page (a playlist, a library page, home) is a browser history
// entry, so the ‹ › buttons, the mouse's back button, Alt+←, a swipe back and Android's back
// button all step through the pages visited.
const nav = { i: 0, max: 0, going: false, hold: false, quiet: false };
function navPlace() {
  if (S.imp || (S.ed && !S.ed.pid)) return null;    // imports and new playlists aren't places
  // a service's page: its home, or a playlist's songs there
  // (find: what's typed in the page's own find box, so coming back to it - another tab and back, back/forward, a
  // refresh - has it still: 2026-12-05, the owner's ask. Not part of navKey: typing in it is the same page)
  const fd = (f) => (f ? { find: f } : {});
  if (!$("#viewTidal").hidden && isSvc(S.app)) return { kind: "td", svc: S.app, pid: S.tdPid, scroll: $("#viewTidal").scrollTop,
    ...fd(S.tdPid && S.td?.svc === S.app ? S.td.q : "") };
  if (booksShown()) return { kind: "books", page: S.bk.page, id: S.bk.page === "home" ? null : S.bk.id, lib: S.bk.lib,
    view: S.bk.view, q: S.bk.page === "home" && S.bk.q.length >= 2 ? S.bk.q : "" };
  if (plFull() && (S.app === "play" || S.app === "edit")) return { kind: "plfull", app: S.app, scroll: $("#plList").scrollTop };
  if (S.ed) return { kind: "pl", pid: S.ed.pid, dl: "pl-" + S.ed.pid, ...fd($("#rowFilter").value) };   // the same entry in Player and Editor
  if (S.pv?.kind === "ext") return { kind: "ext", svc: S.pv.svc, id: S.pv.extId, scroll: scrollerOf($("#pvWrap")).scrollTop, ...fd($("#pvFilter").value) };
  if (S.pv) return { kind: "pl", pid: S.pv.pid, dl: S.pv.dlId, scroll: scrollerOf($("#pvWrap")).scrollTop, ...fd($("#pvFilter").value) };
  return { kind: "lib", detail: document.body.classList.contains("m-detail"), q: $("#brFilter").value.trim(),
    stack: S.br.stack.map(({ view, key, label, find }) => ({ view, key, label, ...(find ? { find } : {}) })), scroll: brScroll() };
}
// (what's typed in a find box isn't another page: an artist page's, kept with its level, neither)
const navKey = (p) => p && JSON.stringify({ ...p, scroll: 0, find: undefined, ...(p.stack ? { stack: p.stack.map((l) => ({ ...l, find: undefined })) } : {}) });
// a playlist's page opened again (another tab and back, back/forward, a refresh): what was typed in its find box, back in it
function navFindPut(p) {
  if (!p.find) return;
  if (S.pv && $("#pvFilter").value !== p.find) { $("#pvFilter").value = p.find; renderPv(); }
  else if (S.ed && $("#rowFilter").value !== p.find) { $("#rowFilter").value = p.find; renderEditor(); }
}
// (an entry: its number, the page, whose it is - a refresh as someone else doesn't go to it - and Settings open over it)
const navWho = () => (S.user?.id != null ? String(S.user.id) : "");
const navSt = (i, p, st) => ({ nav: i, place: p, who: navWho(), ...(st?.over ? { over: st.over } : {}) });
// after going somewhere: a new entry, or the same one brought up to date (its scroll)
// (`here`: the entry there is now is made this page, whatever it was - a refresh's start page: navRestore)
function navRecord(here) {
  if (nav.going || nav.hold) return;                // (going back or forward: that entry is already the one)
  const p = navPlace(); if (!p) return;
  tabKeep(p);
  const st = history.state;
  if (here || !st?.place || navKey(st.place) === navKey(p)) history.replaceState(navSt(st?.nav ?? 0, p, st), "");
  else if (st.place.kind === "lib" && p.kind === "lib" && st.place.q && p.q && p.stack.length === 1 && st.place.stack.length === 1)
    history.replaceState(navSt(st.nav, p, st), "");   // typing a search: one entry, not one per letter
  else if (st.place.kind === "books" && p.kind === "books" && st.place.page === "home" && p.page === "home" && st.place.q && p.q)
    history.replaceState(navSt(st.nav, p, st), "");   // (the same for a books search)
  else { nav.i = st.nav + 1; nav.max = nav.i; history.pushState(navSt(nav.i, p), ""); }
  navButtons();
  navKeep();
}
// ---- Refresh comes back to the page that was open (2026-12-04, the owner's ask: "whatever that was: settings,
// album, search"). A reload keeps the browser's history entry, and the entry already says which page it is
// (navPlace, as back and forward use), so starting up goes there instead of the start page: a playlist, an album or
// artist, a search and its results, Made for You and the year, On This Phone, Books and a book, a service's pages
// and playlists, with how far down it was scrolled; and Settings is opened again if it was open (its tab is the
// device's own: ppe.setTab). Each tab or window has its own entry, so each comes back to its own page.
// The apps (Android, Windows, an iPhone's home-screen one) start afresh after an update, or when the phone has put
// them away, with no entry to go by: for them the page is also kept on the device (NAV_KEPT), and used if the app
// was last on screen under ten minutes ago. Later than that is a fresh start: the start page. A browser tab never
// uses the kept copy (it's the device's, not the tab's: a new tab would open on another tab's page).
// Nothing is put in the address, and nothing's sent anywhere: the entry and the copy stay on the device.
// A page that's gone since (a deleted playlist), a different person, a link being opened, no connection: the start
// page, with nothing said.
const NAV_KEPT = "ppe.place", NAV_KEPT_MS = 10 * 60000;
const navLoaded = history.state;                    // (the entry as the page was loaded: a reload's still has its page)
const navApp = () => !!(window.StormAmpPC || window.StormAmpApp || addedToHome());
function navKeep() {
  if (nav.hold || !navApp()) return;
  const st = history.state;
  lstore.set(NAV_KEPT, st?.place ? JSON.stringify({ place: st.place, who: st.who, over: st.over, t: Date.now() }) : null);
}
// (Settings, or a window opened from it, is open over the page - or shut again: noted on the entry, no new one)
function navOver(v) {
  const st = history.state;
  if (!st?.place || (st.over || null) === (v || null)) return;
  const { over, ...rest } = st;
  history.replaceState(v ? { ...rest, over: v } : rest, "");
  navKeep();
}
// leaving (a reload, the app put away): the entry's scroll as it is now, and the kept copy's time
// (a browser may not keep a change made to the entry while the page is going - Chrome's reload came back with the
// scroll from before, tried 2026-12-04 - so the scroll is also left in the tab's own storage: navBootTake)
function navFlush() {
  if (nav.hold) return;
  const st = history.state, p = navPlace();
  if (st?.place && p && navKey(st.place) === navKey(p)) {
    history.replaceState({ ...st, place: p }, "");
    sstore.set("ppe.scroll", JSON.stringify({ k: navKey(p), y: p.scroll || 0 }));
  } else sstore.set("ppe.scroll", null);
  navKeep();
}
addEventListener("pagehide", navFlush);
document.addEventListener("visibilitychange", () => { if (document.hidden) navFlush(); });
// starting up: the page to come back to, once (null: none - the start page as usual)
let navBootUsed = false;
function navBootTake() {
  if (navBootUsed) return null;
  navBootUsed = true;
  let b = navLoaded?.place ? navLoaded : null;
  if (b) {
    try {
      const y = JSON.parse(sstore.get("ppe.scroll") || "null");
      if (y && y.k === navKey(b.place) && "scroll" in b.place) b = { ...b, place: { ...b.place, scroll: y.y } };
    } catch {}
  }
  if (!b && navApp()) {
    try {
      const k = JSON.parse(lstore.get(NAV_KEPT) || "null"), age = k ? Date.now() - k.t : -1;
      if (k?.place && age >= 0 && age < NAV_KEPT_MS) b = k;
    } catch {}
  }
  if (!b || typeof b.place !== "object") return null;
  if (location.search || sstore.get("ppe.link")) return null;      // (opened for something else: a link, a notification)
  if (b.who != null && b.who !== navWho()) return null;             // (someone else's page)
  return b;
}
async function navRestore(b) {
  const p = b.place;
  let ok = false;
  nav.hold = true; nav.quiet = true;
  // (a tap or a key while it's finding its way back: the person is going somewhere themselves. That's recorded from
  // then on, and this doesn't take them home or make their page "the page that was open" after: audit 4 Dec)
  let theirs = false;
  const took = () => { theirs = true; nav.hold = false; nav.quiet = false; };
  const evs = ["pointerdown", "keydown"];
  for (const e of evs) addEventListener(e, took, { capture: true, once: true });
  // (a server that's slow to answer: the page is left to come, and going about is recorded again)
  try { ok = await Promise.race([navRestore1(p), new Promise((r) => setTimeout(() => r(true), 20000))]); } catch (e) { console.error(e); }
  for (const e of evs) removeEventListener(e, took, { capture: true });
  if (theirs) return;
  if (!ok) { try { await navHome(p); } catch (e) { console.error(e); } }
  nav.hold = false; nav.quiet = false;
  navRecord(true);
  if (b.over === "settings" && typeof playerSettings === "function" && !$("#dlg").open) playerSettings();
  else if (!$("#dlg").open) navOver(null);
}
// (true: the page is showing, with what it shows read; false: it couldn't be)
async function navRestore1(p) {
  if (!["lib", "pl", "ext", "td", "books", "plfull"].includes(p.kind)) return false;
  if (p.kind === "lib" && !(Array.isArray(p.stack) && p.stack.length && p.stack.every((l) => l && typeof l.view === "string"))) return false;
  if (p.kind === "td" && (!svcKeys().includes(p.svc) || noServer())) return false;
  if (p.kind === "ext" && !isSvc(p.svc)) return false;
  if (p.kind === "books" && document.body.classList.contains("no-books")) return false;
  // (the mode it was in: a playlist open in Edit Mode comes back in it, as the mode itself is kept: ppe.app)
  const want = p.kind === "pl" && S.app === "edit" ? "edit" : "play";
  if (p.kind !== "td" && p.kind !== "plfull" && S.app !== want) { await setApp(want, true); if (S.app !== want) return false; }
  if (!(await navGo(p))) return false;
  if (p.kind === "pl") return !!(S.pv || S.ed);
  if (p.kind === "ext") return !!S.pv;
  if (p.kind === "lib") { await S.br.done; return !S.br.failed; }
  if (p.kind === "books") { await S.bkDone; return !$("#bkPage [data-bkretry]"); }
  if (p.kind === "td") { await S.tdDone; return !$("#tdPage #tdRetry"); }
  return true;
}
async function navHome(p) {
  if (p.kind === "td" && isSvc(S.app)) await setApp("play", true);
  S.ed = null; S.imp = null; S.pv = null; S.pickFor = null;
  $("#drawer").hidden = true;
  $("#brFilter").value = ""; $("#tsInput").value = "";
  S.br.stack = [{ view: "artists" }];
  renderPlaylists();
  setView("viewEmpty");
}
// (a page that can't be opened: said, but not while a refresh is finding its way back - that's the start page, quietly)
const navSay = (...a) => { if (nav.quiet) $("#toast").hidden = true; else toast(...a); };
function navButtons() {
  $("#navBack").disabled = nav.i <= 0;
  $("#navFwd").disabled = nav.i >= nav.max;
}
async function navGo(p) {
  nav.going = true;
  try { return await navGo1(p); } finally { nav.going = false; }
}
async function navGo1(p) {
  if (p.kind === "books") return goBooks(p);
  if (p.kind === "plfull") return isPhone() ? ($("#btnBack").onclick(), true) : showPlFull(p.scroll, p.app);
  if (!(await confirmLeave())) return false;
  if (p.kind === "td") {
    if (S.app !== p.svc) await setApp(p.svc, true);
    if (S.app !== p.svc) return false;
    S.ed = null; S.imp = null; S.pv = null; S.pickFor = null;
    $("#drawer").hidden = true;
    S.tdPid = p.pid;
    S.tdScroll = p.scroll || 0;                     // (put back once the page is drawn: tidalRender)
    S.tdFindNext = p.find || "";                    // (and its find box: tidalRender)
    setView("viewTidal");
    renderPlaylists();
    return true;
  }
  // a playlist is Player's (or Editor's), not a service mode's
  if ((p.kind === "ext" || p.kind === "pl") && isSvc(S.app)) {
    await setApp("play", true);
    if (isSvc(S.app)) return false;
  }
  if (p.kind === "ext") {
    if (noServer()) return false;
    await openExt(p.svc, p.id);
    if (S.pv) navFindPut(p);
    if (S.pv) scrollerOf($("#pvWrap")).scrollTop = p.scroll || 0;
    return true;
  }
  if (p.kind === "pl") {
    const stored = p.dl && Offline.list(p.dl);
    if (!p.pid || (S.offline && stored)) { if (!stored) return false; S.ed = null; showView(fromStored(stored)); }
    else if (S.app === "edit") await openPlaylist(p.pid);
    else await openView(p.pid);
    navFindPut(p);
    if (S.pv) scrollerOf($("#pvWrap")).scrollTop = p.scroll || 0;
    return true;
  }
  S.ed = null; S.imp = null; S.pv = null; S.pickFor = null;
  $("#drawer").hidden = true;
  $("#brFilter").value = p.q || "";
  S.br.stack = p.stack.map((l) => ({ ...l }));
  S.br.stack[S.br.stack.length - 1].scroll = p.scroll || 0;
  renderPlaylists();
  setView(p.detail && isPhone() ? "viewLibrary" : "viewEmpty");
  return true;
}
addEventListener("popstate", async (ev) => {
  const st = ev.state; if (!st?.place) return;
  nav.i = st.nav; nav.max = Math.max(nav.max, nav.i);
  navButtons();
  if (!(await navGo(st.place))) {   // kept the editor's changes (or the page is gone): stay put
    const p = navPlace();
    if (p) { nav.i = st.nav + 1; nav.max = nav.i; history.pushState(navSt(nav.i, p), ""); navButtons(); }
  }
  navKeep();
});
if (history.state?.nav != null) nav.i = nav.max = history.state.nav;   // reloaded: forward is gone
$("#navBack").onclick = () => history.back();
$("#navFwd").onclick = () => history.forward();
// Refresh: in the StormAmp apps (Windows, Android) and in one added to a home screen (an
// iPhone's Safari web app, or any installed one), none of which has a refresh of its own -
// a browser tab does, so there it stays hidden. Reloading stops whatever is playing, so it
// asks first if something is. (Android plays in its own service, so reloading the page
// there leaves the music playing.)
const addedToHome = () => {
  try {
    return navigator.standalone === true                            // (iPhone and iPad: Safari's own)
      || matchMedia("(display-mode: standalone), (display-mode: minimal-ui), (display-mode: fullscreen)").matches;
  } catch { return false; }
};
$("#navReload").hidden = !(window.StormAmpPC || window.StormAmpApp || addedToHome());
$("#navReload").onclick = async () => {
  const playing = typeof audio !== "undefined" && !audio.paused;
  if (playing && !(await dialog("Refresh StormAmp?", "<p>Refreshing stops what's playing.</p>", { ok: "Refresh" }))) return;
  location.reload();
};
// ---- Full Screen, the whole app (the Windows app only, 20 Dec 2026: StormAmpPC.setFullScreen, FullScreen.cs): this
// button or F11, which the app takes itself. A browser has an F11 of its own. Esc leaves it, once there's nothing else
// for Esc to do: a window, menu or panel open, a selection, a search box with something in it, or a full-screen
// visualiser or video goes first, and the next Esc leaves full screen. Which of them it is isn't listed here: if
// anything on the page was shown, hidden or taken away by the key, it was for that.
(() => {
  const A = window.StormAmpPC, b = $("#navFull");
  if (!A?.setFullScreen || !A.fullScreen) return;       // (a browser, the phone, or the Windows app from before it)
  let on = false, pageAt = -1e9, esc = null;
  const paint = (v) => {
    on = !!v;
    b.title = on ? "Exit Full Screen (F11 or Esc)" : "Full Screen (F11)";
    b.setAttribute("aria-label", on ? "Exit Full Screen" : "Full Screen");
    b.querySelector("path").setAttribute("d", on ? "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" : "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5");
  };
  window.ppeFull = paint;                               // (the app says when it changes)
  b.hidden = false;
  paint(A.fullScreen());
  b.onclick = () => { A.setFullScreen(!on); b.blur(); };   // (not left with the keyboard: Space is play / pause)
  document.addEventListener("fullscreenchange", () => { pageAt = performance.now(); });
  const changed = (r) => (r.type === "attributes" ? r.oldValue !== r.target.getAttribute(r.attributeName)
    : r.target === document.body && [...r.removedNodes].some((n) => n.nodeType === 1));
  addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    esc?.mo.disconnect(); esc = null;
    const t = ev.target;
    if (!on || ev.repeat || ev.isComposing || document.fullscreenElement || performance.now() - pageAt < 400
      || document.querySelector("dialog[open]") || t?.tagName === "SELECT" || (/^(INPUT|TEXTAREA)$/.test(t?.tagName || "") && t.value && !/^(checkbox|radio|range|button)$/.test(t.type))) return;
    const e = esc = { ev, seen: false };
    e.mo = new MutationObserver((rs) => { e.seen ||= rs.some(changed); });
    e.mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: ["hidden", "open", "class"] });
    setTimeout(() => e.mo.disconnect());
  }, true);
  addEventListener("keydown", (ev) => {                 // (last of all: not reached if something kept the key to itself)
    if (!esc || esc.ev !== ev) return;
    const used = ev.defaultPrevented || esc.seen || esc.mo.takeRecords().some(changed);
    esc.mo.disconnect(); esc = null;
    if (!used) A.setFullScreen(false);
  });
})();
// keep the current entry's scroll position up to date, for coming back to it
let navScrollTimer;
for (const el of [$("#pvWrap"), $("#brBody"), $("#viewTidal"), $("#viewPlaylist"), $("#viewLibrary")]) el.addEventListener("scroll", () => {
  clearTimeout(navScrollTimer);
  navScrollTimer = setTimeout(() => { const st = history.state, p = navPlace(); if (st?.place && navKey(st.place) === navKey(p)) history.replaceState({ ...st, place: p }, ""); }, 300);
}, { passive: true });

// Go to an artist or album in the library browser (from menus and Now Playing).
async function showInLibrary(level) {
  if (!(await confirmLeave())) return;
  S.ed = null; S.imp = null; S.pv = null; S.pickFor = null;
  $("#drawer").hidden = true;
  $("#brFilter").value = "";
  S.br.stack = [{ view: "artists" }, level];
  renderPlaylists();
  setView(isPhone() ? "viewLibrary" : "viewEmpty");
}

// ---------------------------------------------------------------- player / editor
// The app opens as a player: playlists are view-only there (sorting and finding don't
// change them). Editor is the playlist editor. The same playlist stays open when you
// switch, and the music keeps playing.
S.app = "play";
try { S.app = { edit: "edit", tidal: "tidal", ytm: "ytm", spotify: "spotify" }[localStorage.getItem("ppe.app")] || "play"; } catch {}
// the services this person has (the owner: all), in the Services tab's order, and the one last open there
const svcKeys = () => Object.keys(SVC).filter((k) => S.server || ({ tidal: S.can?.tidalSync, ytm: S.can?.ytm, spotify: S.can?.spotify })[k]);
function lastSvc() {
  let k = null;
  try { k = localStorage.getItem("ppe.svc"); } catch {}
  return svcKeys().includes(k) ? k : svcKeys()[0] || "tidal";
}
// The mode buttons: icon and word while the header has room for them all; failing that,
// snugger (no "StormAmp" word, tighter buttons); then with the search box as its magnifier
// too; failing that, on a tablet or an opened foldable, on a row of their own under the
// header (the search box back); icons only when none of that fits (a phone, a narrow window)
const MODES_ROW_MIN = 600;      // px wide: a row of their own from here (a phone's height is better spent on the list)
// What the header's fit depends on, read without making the page lay itself out: the same as when it
// was last fitted, renderApp (every page change) leaves it be. Each fit measures the header a few
// times, and every one of those lays out the whole page: with a long playlist on it, a phone took a
// good part of a second each time a playlist opened (2026-11-17). Anything else that changes the
// header (the status line, the favourite, a resize) fits it again regardless.
// (the width as the resize watcher below last saw it: reading innerWidth itself lays the page out)
let fitKey = "", pageW = 0;
const fitNow = () => [pageW, document.body.className.split(" ").filter((c) => /^(mode-|offline$|is-owner$)/.test(c)).sort().join(),
  ...[...($("#modeSwitch")?.children || [])].map((x) => x.dataset.app + (x.hidden ? "-" : "") + (x.classList.contains("tab-off") ? "x" : "") + (x.classList.contains("on") ? "*" : "")),
  ...["#btnWho", "#btnDevices", "#btnFav", "#navReload", "#navFull", "#btnParty", "#btnBack", "#btnRefreshLib"].map((q) => $(q)?.hidden ? 0 : 1),
  S.fav ? $("#btnFav .fav-name")?.textContent || "" : ""].join("|");
function fitModes(always = true) {
  const h = $("header.top"), b = document.body;
  if (!always && fitKey && fitKey === fitNow()) return;
  if (!h || !h.offsetWidth) return;
  fitKey = fitNow();
  const over = () => h.scrollWidth > h.clientWidth + 1 ||
    [...h.children].some((el) => el.offsetParent && el.getBoundingClientRect().right > h.getBoundingClientRect().right + 1) || wrapped();
  // (with the modes on a row of their own the header wraps: the rest of it on more than one row
  // doesn't fit either, as on a folded phone's front screen, 2026-11-15)
  const wrapped = () => {
    const rs = [...h.children].filter((el) => el.offsetParent && !el.matches(".mode-switch, .spacer, .lib-status"))
      .map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0);
    const first = Math.min(...rs.map((r) => r.bottom));
    return rs.some((r) => r.top >= first - 1);
  };
  // (measured without the library's status line: the words come first, it has what's left)
  // (tabs this person hid, but none of the rest showing - offline mode shows only some, or one
  // was taken away since: the first hidden one that can show, shown for now - 2026-11-15 audit)
  const box = $("#modeSwitch");
  if (box?.offsetParent && ![...box.children].some((x) => x.offsetParent)) {
    for (const x of box.querySelectorAll(":scope > .tab-off")) {
      x.classList.remove("tab-off");
      if (x.offsetParent) break;
      x.classList.add("tab-off");
    }
  }
  b.classList.remove("modes-compact", "modes-snug", "modes-row", "modes-row-icons", "ts-icon");
  b.classList.add("fitting-modes");
  let fit = !over();
  if (!fit) { b.classList.add("modes-snug"); fit = !over(); }
  // (the page's own width: a WebView's innerWidth can still be the old one just after a fold, 2026-11-16)
  const narrow = (document.documentElement.clientWidth || innerWidth) < MODES_ROW_MIN;
  if (!fit && !narrow) { b.classList.add("ts-icon"); fit = !over(); }
  if (!fit && !narrow) {
    b.classList.remove("modes-snug", "ts-icon");
    b.classList.add("modes-row");
    fit = !over();
    if (!fit) b.classList.remove("modes-row");
  }
  // a phone (2026-11-16, the owner's ask): two rows, the search box filling the top one beside the
  // buttons and the tabs on a row of their own under it, with their words where they fit, else icons
  if (!fit && narrow) {
    b.classList.add("modes-row");
    fit = !over();
    if (!fit) { b.classList.add("modes-row-icons"); fit = !over(); }
    if (!fit) b.classList.remove("modes-row", "modes-row-icons");
  }
  if (!fit) b.classList.remove("modes-snug", "ts-icon");
  b.classList.remove("fitting-modes");
  b.classList.toggle("modes-compact", !fit);
  // the favourite's name on its button too, where there's still room (2026-11-10)
  b.classList.toggle("fav-named", fit && !!S.fav && !!$("#btnFav .fav-name")?.textContent);
  if (b.classList.contains("fav-named") && over()) b.classList.remove("fav-named");
  // and the status line only if there's room to read it (not "67,353 t…")
  b.classList.remove("status-squeezed");
  const st = $("#libStatus");
  if (st?.offsetParent && st.getBoundingClientRect().width < Math.min(st.scrollWidth, 150)) b.classList.add("status-squeezed");
}
function renderApp() {
  const ed = S.app === "edit";
  document.body.classList.toggle("mode-edit", ed);
  document.body.classList.toggle("mode-tidal", isSvc(S.app));   // (either service's mode)
  // (Edit Mode is the Playlists tab put into editing, so Playlists is the tab that's lit in it)
  const on = libShown() ? "lib" : booksShown() ? "books" : isSvc(S.app) ? "svc" : ed ? "play" : S.app;
  for (const b of $("#modeSwitch").children) b.classList.toggle("on", b.dataset.app === on);
  renderEditMode(ed);
  $(".side").classList.toggle("vm-on", isPhone() || plFull());
  fitModes(false);                                 // (after the tab that's on is lit: it's bolder, so wider)
}
async function setApp(mode, keepView) {
  if (mode === S.app) return;
  if (!(await confirmLeave())) return;
  // (Services › StormLight's and Tidarr's pages aren't playlists: not carried to the mode switched to. tidal.js OWN_PIDS)
  const pid = S.app === "edit" ? S.ed?.pid : isSvc(S.app) ? (OWN_PIDS.includes(S.tdPid) ? null : S.tdPid) : S.pv?.pid;
  S.app = mode;
  try { localStorage.setItem("ppe.app", mode); if (isSvc(mode)) localStorage.setItem("ppe.svc", mode); } catch {}
  renderApp();
  S.ed = null; S.imp = null; S.pv = null; S.pickFor = null; S.tdPid = null;
  $("#drawer").hidden = true;
  if (keepView) return;
  if (pid && !(mode === "edit" && !inEditor(pid))) return mode === "edit" ? openPlaylist(pid) : isSvc(mode) ? openTidalSongs(pid) : openView(pid);
  setView("viewEmpty"); renderPlaylists();
}
// ---- Edit Mode (2026-11-18, the owner's ask): the playlists and their pages put into editing,
// rather than an Editor tab of its own. It's the same editor as before (S.app "edit"): only the
// way in has changed, from a tab to this switch - the playlist's three lines with a pencil over
// them, beside the Filter box and on a playlist's own page. Off is the ordinary playing side again.
const editMode = () => S.app === "edit";
function renderEditMode(ed = editMode()) {
  const btn = $("#btnEditMode");
  if (!btn) return;
  btn.classList.toggle("on", ed);
  btn.setAttribute("aria-pressed", ed ? "true" : "false");
  btn.title = ed ? "Edit Mode is on: turn it off to play these playlists" : "Edit Mode: reorder songs, add and remove them";
}
async function setEditMode(on) {
  if (editMode() === !!on) return true;
  const want = on ? "edit" : "play";
  // the playlists across the whole window stay that: the same list, now in (or out of) Edit Mode
  if (plFull()) return !!(await showPlFull($("#plList").scrollTop, want));
  await setApp(want);                              // (the playlist open stays open, in the other mode)
  if (S.app !== want) return false;                // (the editor's changes were kept: staying put)
  // nothing open on a computer: its playlists across the window, as the Playlists tab gives
  if (!S.pv && !S.ed && !S.imp && !isPhone()) await showPlFull(undefined, want);
  return true;
}
for (const id of ["#btnEditMode", "#edEditMode"]) {
  const b = $(id); if (!b) continue;
  b.onclick = async () => {
    try { await setEditMode(id === "#btnEditMode" ? !editMode() : false); }
    catch (e) { console.error(e); toast(`Couldn't switch Edit Mode: ${e?.message || e}`, 8000); }
  };
}
$("#modeSwitch").onclick = async (ev) => {
  const b = ev.target.closest("button[data-app]"); if (!b) return;
  // (a switch that goes wrong says so, rather than leaving the page as it was without a word)
  try { await modeSwitched(b); }
  catch (e) {
    console.error(e);
    toast(`Couldn't open ${b.getAttribute("aria-label") || b.dataset.app}: ${e?.message || e}`, 12000);
  }
};
// Each tab keeps its own place (2026-11-16, the owner's ask): leaving one remembers where it was
// (navPlace, as back/forward does: the page and how far down), and its button brings that back.
// Tapping the tab that's on goes to its front page instead (and forgets its place). For this
// visit only: a reload starts each at its front page.
S.tabPlace = {};
// (kept up to date as pages change, not only when a tab's button is pressed: a search typed on another tab goes to the
// library without its button, and the Library tab then brought back the page it was left on before - the search
// gone, 2026-12-05)
function tabKeep(p = navPlace()) {
  if (!p || nav.going || nav.hold) return;
  const t = curTab();
  S.tabPlace[t] = t === "play" ? { ...p, app: S.app } : p;
}
// (Edit Mode isn't a tab: in it, the tab is still Playlists)
const curTab = () => libShown() ? "lib" : booksShown() ? "books" : isSvc(S.app) ? "svc" : S.app === "edit" ? "play" : S.app;
async function tabFront(t) {
  delete S.tabPlace[t];
  if (t === "lib") {
    if (!(await confirmLeave())) return;
    $("#brFilter").value = ""; $("#tsInput").value = "";
    S.br.stack.length = 1; S.br.stack[0].scroll = 0;
    return goLibrary();
  }
  if (t === "books") return goBooks();
  if (t === "svc") return tidalDialog(S.app);
  // (Playlists: in Edit Mode it stays in Edit Mode - showPlFull keeps the mode that's on)
  if (t === "play" && !isPhone()) return showPlFull();
  return $("#btnBack").onclick();                  // (Playlists: their list)
}
async function tabBack(t, p) {
  // (Playlists: Edit Mode is part of the place it was left in, so it comes back in it)
  const want = t === "svc" ? null : t === "play" ? (p.app === "edit" ? "edit" : "play") : "play";
  if (want && S.app !== want) {
    await setApp(want, true);
    if (S.app !== want) return true;               // (the editor's changes were kept: staying put)
  }
  try { return !!(await navGo1(p)); } catch (e) { console.error(e); return false; }
}
async function modeSwitched(b) {
  const t = b.dataset.app, from = curTab();
  if (t !== "lib") addToEnd();                     // (adding songs: done, on leaving the library)
  if (t === from) return tabFront(t);
  const here = navPlace();
  // (the Playlists tab remembers whether Edit Mode was on where it was left, as well as where)
  if (here) S.tabPlace[from] = from === "play" ? { ...here, app: S.app } : here;
  else delete S.tabPlace[from];
  if (S.tabPlace[t] && (await tabBack(t, S.tabPlace[t]))) return;
  delete S.tabPlace[t];                            // (gone since, or couldn't open: its usual page)
  if (b.dataset.app === "lib") return goLibrary();
  if (b.dataset.app === "books") return goBooks();
  // (Library and Books are Player mode's pages too, so from either, Playlists is a page change,
  // not a mode change: setApp would see Player already on and do nothing)
  if (b.dataset.app === "play" && !isSvc(S.app) && (libShown() || booksShown())) {
    // back to the playlists: on a phone their list; on a computer the whole window of them (it
    // was the one last open, or the filter beside the library, which looked like nothing happened)
    return isPhone() ? $("#btnBack").onclick() : showPlFull();
  }
  if (b.dataset.app === "svc") return isSvc(S.app) ? tidalDialog(S.app) : setApp(lastSvc());   // (Services: the one last open)
  await setApp(b.dataset.app);
  // (Playlists from another mode with no playlist to reopen: the full list, not the library)
  if (t === "play" && S.app === "play" && !S.pv && !S.ed && !S.imp && !isPhone()) await showPlFull(undefined, "play");
}
addEventListener("resize", () => { pageW = innerWidth; renderApp(); });
// (a phone folded or unfolded, or turned, while the app was in the background: fitted again when it's
// back, and whenever the page's width changes, which the resize event can miss)
document.addEventListener("visibilitychange", () => { if (!document.hidden) fitModes(); });
if (typeof ResizeObserver === "function") {
  // (by the width measured, not innerWidth: in the Android app, folding the phone could leave innerWidth at the
  // open width when this came, so it looked unchanged, and the open screen's tabs-on-a-row stayed on the front
  // screen. And once more a moment later, when the fold's settled, 2026-11-16)
  let fitW = 0, again = 0;
  new ResizeObserver((es) => {
    const w = Math.round(es[0]?.contentRect?.width || document.documentElement.clientWidth);
    pageW = w;
    if (w === fitW) return;
    fitW = w; fitModes();
    clearTimeout(again); again = setTimeout(fitModes, 400);
  }).observe(document.documentElement);
}
document.fonts?.ready.then(fitModes);

// ---------------------------------------------------------------- status
// Polled every minute too: the server re-reads the library by itself when it changes in Plex.
let statusTimer = null;
function statusSoon(ms) { clearTimeout(statusTimer); statusTimer = setTimeout(pollStatus, ms); }
async function pollStatus() {
  if (S.offline) return;                           // (offline mode: start() polls again once it's back)
  try {
    const s = await api("/api/status");
    const reread = !!(S.status && S.status.loadedAt !== s.loadedAt);
    if (reread) S.br.cache.clear();  // library re-read: browse data is stale
    if (typeof MV !== "undefined") MV.changed(s.videosChanged);             // an artist's videos changed in Plex
    if (!s.plexOff) mvSongsSeen(s.videosChanged);                           // (and the lists' TV icon with them)
    S.status = s;
    if (s.plexOff) return plexOffNow();             // (Plex stopped while this was open)
    if (pageUid === null && s.user?.id) pageUid = String(s.user.id);
    dlAutoUpdate(s);                                // (downloaded playlists, once a re-read's been seen)
    let txt;
    if (s.error) txt = `Library error: ${s.error}`;
    else if (s.loading && !s.tracks) txt = "Loading music library…";
    else txt = `${s.tracks.toLocaleString()} tracks` + (s.loadedAt ? ` · cached ${new Date(s.loadedAt * 1000).toLocaleString()}` : "") + (s.loading ? " · refreshing…" : "");
    $("#libStatus").textContent = txt; fitModes();
    $("#btnRefreshLib").disabled = s.loading;
    if (S.br.failed && s.tracks && !s.loading) renderBrowse();  // browser opened before the library was ready
    // the library read again (a song just downloaded scanned into Plex, a tag fixed): the
    // Library page on screen drawn from it, so what's new shows up without searching again
    // (2026-11-17). Where it is on the page is kept.
    else if (reread && !document.hidden && $("#tabBrowse") && !$("#tabBrowse").hidden && S.br.stack?.length)
      renderBrowse(brScroll());
    statusSoon(s.loading || !s.tracks ? 1500 : 60000);
  } catch (e) {
    if (e.status === 401) return;  // login screen is up; start() polls again after login
    if (S.offline) return;         // (offline mode: start() polls again once it's back)
    $("#libStatus").textContent = "Can't reach the editor server: " + e.message;
    statusSoon(4000);
  }
}
$("#btnRefreshLib").onclick = async () => {
  try { await api("/api/library/refresh", {}); } catch (e) { return toast("Couldn't re-read the library: " + e.message, 6000); }
  toast("Re-reading the library from Plex…"); statusSoon(500);
};

// ---------------------------------------------------------------- playlists sidebar
// A playlist's poster as set in Plex (or Plex's collage of its covers). The poster's version
// is in the address, so a new poster shows at once despite the browser's cache.
const posterSrc = (p, size) => (p?.thumb && !S.offline ? `/api/thumb?p=${p.id}&v=${p.thumb.split("/").pop()}&s=${size}` : "");
// ---- pins: kept for each person on the server (so they follow them to every device), and
// on this device too for when there's no connection
const PIN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l-1 6 4 4v2h-5v6l-1 1-1-1v-6H6v-2l4-4z"/></svg>';
try { S.pins = JSON.parse(localStorage.getItem("ppe.pins") || "[]"); } catch { S.pins = []; }
try { S.fav = localStorage.getItem("ppe.fav") || null; } catch {}
const isPinned = (key) => S.pins.includes(String(key));
function keepPins(pins) {
  S.pins = pins.map(String);
  try { localStorage.setItem("ppe.pins", JSON.stringify(S.pins)); } catch { /* (just not kept here) */ }
}
function keepFav(id) {
  S.fav = id || null;
  try { S.fav ? localStorage.setItem("ppe.fav", S.fav) : localStorage.removeItem("ppe.fav"); } catch { /* (just not kept here) */ }
  // (the Android app's car button, for when it can't ask the server: PlaybackService.keptFavourite)
  try { window.StormAmpApp?.favourite?.(S.fav || ""); } catch { /* (an older app) */ }
  favRender();
}
// ---- the order of the header's mode tabs (Playlists, Library, Books...): each person's, on every
// device they sign in on (prefs "tabs"); kept here too, to be in order from the start
// (the default order; auth.py Prefs.TABS. "edit" was a tab of its own until 2026-11-18: editing
// is now Edit Mode, a switch on the playlists themselves, so it has no tab to order or hide)
const TABS = ["play", "lib", "books", "svc"];
// (Tidal, YouTube Music and Spotify had a tab each until 2026-11-15: one saved order with them has
// Services where the first of them was)
const OLD_SVC_TABS = ["tidal", "ytm", "spotify"];
const Tabs = {
  full(t) {
    t = Array.isArray(t) ? t.map((k) => (OLD_SVC_TABS.includes(k) ? "svc" : k)) : [];
    t = t.filter((k, i) => TABS.includes(k) && t.indexOf(k) === i);
    return [...t, ...TABS.filter((k) => !t.includes(k))];
  },
  get() {
    let t = null;
    try { t = JSON.parse(localStorage.getItem("ppe.tabs") || "null"); } catch {}
    return Tabs.full(t);
  },
  apply(t = Tabs.get()) {
    const box = $("#modeSwitch"); if (!box) return;
    for (const k of t) { const b = box.querySelector(`:scope > [data-app="${k}"]`); if (b) box.append(b); }
    const off = Tabs.off();
    for (const b of box.children) b.classList.toggle("tab-off", off.includes(b.dataset.app));
  },
  // the ones this person has hidden (prefs "tabsOff", 2026-11-15): kept here too, hidden from the start
  off() {
    let t = null;
    try { t = JSON.parse(localStorage.getItem("ppe.tabsOff") || "null"); } catch {}
    return Array.isArray(t) ? TABS.filter((k) => t.includes(k) || (k === "svc" && t.some((x) => OLD_SVC_TABS.includes(x)))) : [];
  },
  async setOff(t, save = false) {
    const off = TABS.filter((k) => Array.isArray(t) && t.includes(k));
    try { off.length ? localStorage.setItem("ppe.tabsOff", JSON.stringify(off)) : localStorage.removeItem("ppe.tabsOff"); } catch {}
    Tabs.apply();
    if (typeof fitModes === "function") fitModes();
    // (the tab that's open, hidden: the first one showing instead)
    const box = $("#modeSwitch"), on = box?.querySelector(":scope > button.on");
    if (on?.classList.contains("tab-off")) [...box.children].find((b) => b.offsetParent && !b.classList.contains("tab-off"))?.click();
    if (save) await savePref({ tabsOff: off.length ? off : null });
  },
  async set(t, save = false) {
    const full = Tabs.full(t), def = full.join() === TABS.join();
    try { def ? localStorage.removeItem("ppe.tabs") : localStorage.setItem("ppe.tabs", JSON.stringify(full)); } catch {}
    Tabs.apply(full);
    if (typeof fitModes === "function") fitModes();
    if (save) await savePref({ tabs: def ? null : full });
  },
};
Tabs.apply();

// ---- Changes made in offline mode (2026-11-13): kept on this device (each person's own) and made once
// StormAmp's back, before anything's read from it. Their prefs (accent colour, tab order, the visualisers',
// pins, the favourite: the last of each), and songs added to and removed from Plex playlists, in the order
// made. Each is made to the playlist as Plex has it then, as when online: a song added that's in it by then
// isn't added twice, one removed that's gone already is left be.
const Later = (() => {
  const key = () => { try { return "ppe.later." + (localStorage.getItem("ppe.uid") || "owner"); } catch { return "ppe.later.owner"; } };
  // (the Plex server each change was made on, audit 2026-11-27 M5: a playlist's number means another playlist on
  // another server, so a change made for one is never made on the next. app.js setUser keeps the one in use.)
  const srvNow = () => { try { return localStorage.getItem("ppe.server") || ""; } catch { return ""; } };
  const PL_PREFS = ["pins", "favourite", "shuffle"];   // (the prefs that name playlists)
  const read = () => {
    try {
      const v = JSON.parse(localStorage.getItem(key()) || "null");
      if (v && typeof v === "object") return { prefs: v.prefs && typeof v.prefs === "object" ? v.prefs : {}, ops: Array.isArray(v.ops) ? v.ops : [],
        psrv: typeof v.psrv === "string" ? v.psrv : "", ptries: v.ptries > 0 ? v.ptries : 0, pfirst: v.pfirst > 0 ? v.pfirst : 0 };
    } catch {}
    return { prefs: {}, ops: [], psrv: "", ptries: 0, pfirst: 0 };
  };
  // false when this device couldn't keep it (its storage full, or none): never then said to be saved for later
  // (audit 2026-11-27 L22: it was swallowed, and the change lost while the page said it was kept)
  const write = (v) => {
    try { Object.keys(v.prefs).length || v.ops.length ? localStorage.setItem(key(), JSON.stringify(v)) : localStorage.removeItem(key()); return true; }
    catch { return false; }
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // (StormAmp answered, but not for good: restarting, Plex not there yet, busy, signed out, or a page showing
  // someone else. Kept, and tried again in a minute; before 27 Nov these were thrown away, audit M5)
  const notYet = (e) => !e.status || e.status === 401 || e.status === 408 || e.status === 409 || e.status === 429 || e.status >= 500;
  // (signed out, or no answer at all: nothing else would go either, so the rest isn't asked for now)
  const allStop = (e) => !e.status || e.status === 401;
  // (but not for ever. StormAmp says 502 for things that never will go, too: a playlist deleted in Plex while this
  // device was offline was asked for every minute from then on, and every change behind it waited with it: the
  // review of 27 Nov. So each change counts the times StormAmp answered "not yet" and when the first was, and
  // after TRIES of them and LONG it's taken as final: dropped and said, as a final answer is. Both, so Plex being
  // away for a few minutes loses nothing. And one playlist's "not yet" doesn't hold up the next playlist's.)
  const TRIES = 5, LONG = 3600000;
  // (only answers that say the change itself failed count: "not just now" - 503, StormAmp starting or Plex not
  // reachable, which can last hours on a PC where Plex only starts when someone signs in; 408; 429 - never does,
  // or a morning without Plex threw away everyone's offline changes. Second review, 27 Nov)
  const counts = (e) => e.status !== 503 && e.status !== 408 && e.status !== 429;
  const tried = (o) => { o.tries = (o.tries || 0) + 1; if (!o.first) o.first = Date.now(); };
  const givenUp = (tries, first) => tries >= TRIES && Date.now() - first >= LONG;
  let retry = null, told = false;
  const again = (e) => {
    if (e.status && !retry) {
      // (said once, not every minute it's tried)
      if (!told) toast("Back online, but StormAmp couldn't take the changes you made offline just yet: they're kept, and tried again in a minute.", 8000);
      told = true;
      retry = setTimeout(() => { retry = null; Later.send(); }, 60000);
    }
  };
  let sending = null;
  async function flush() {
    const v = read(), now = srvNow();
    // made for another Plex server than this one now: not made here (and said so)
    const gone = v.ops.filter((o) => o.srv && now && o.srv !== now);
    const plGone = v.psrv && now && v.psrv !== now ? PL_PREFS.filter((k) => k in v.prefs) : [];
    if (gone.length || plGone.length) {
      const w = read(), ids = new Set(gone.map((o) => o.id));
      w.ops = w.ops.filter((o) => !ids.has(o.id));
      for (const k of plGone) delete w.prefs[k];
      write(w);
      v.ops = v.ops.filter((o) => !ids.has(o.id));
      for (const k of plGone) delete v.prefs[k];
      toast(`${plural(gone.length + plGone.length, "change")} made offline ${gone.length + plGone.length === 1 ? "was" : "were"} for another Plex server than the one StormAmp uses now, so ${gone.length + plGone.length === 1 ? "it wasn't" : "they weren't"} made.`, 10000);
    }
    const prefKeys = Object.keys(v.prefs);
    if (!prefKeys.length && !v.ops.length) return;
    const bad = [];
    let saved = 0, unsure = 0, held = null;
    if (prefKeys.length) {
      let keep = false;
      try { await api("/api/prefs", v.prefs); saved++; }
      catch (e) {
        if (notYet(e)) {
          if (allStop(e)) return again(e);
          const w = read();
          if (counts(e)) { w.ptries++; w.pfirst ||= Date.now(); write(w); }
          if (counts(e) && givenUp(w.ptries, w.pfirst)) bad.push(`your settings (${e.message})`);
          else { keep = true; held = e; }            // (kept; the playlists' changes are still tried)
        } else bad.push(`your settings (${e.message})`);
      }
      if (!keep) {
        const w = read();                            // (one changed again meanwhile: that one's still to send)
        for (const k of prefKeys) if (same(w.prefs[k], v.prefs[k])) delete w.prefs[k];
        w.ptries = 0; w.pfirst = 0;
        write(w);
      }
    }
    for (const pid of [...new Set(v.ops.map((o) => o.pid))]) {
      const ops = v.ops.filter((o) => o.pid === pid), ids = new Set(ops.map((o) => o.id));
      try {
        const res = await pvChange(pid, (items) => {
          let changed = false;
          for (const o of ops) {
            if (o.kind === "remove") {
              let i;
              // (a playlist's songs as shown here don't say which entry each is, so it's by how many copies there
              // were: fewer now means this remove has been done already)
              if (o.copies && items.filter((x) => x.ratingKey === o.rk).length < o.copies) i = -1;
              else i = items[o.pos]?.ratingKey === o.rk ? o.pos : items.findIndex((x) => x.ratingKey === o.rk);
              if (i >= 0) { items.splice(i, 1); changed = true; }
            } else if (!items.some((x) => x.ratingKey === o.rk)) { items.push({ ratingKey: o.rk }); changed = true; }
          }
          return changed ? items : null;
        });
        saved++;
        if (res && !res.r.verified) unsure++;
      } catch (e) {
        if (notYet(e)) {
          if (allStop(e)) return again(e);           // (away again, or signed out: the rest kept for next time)
          const w = read(), mine = w.ops.filter((o) => ids.has(o.id));
          if (counts(e)) { mine.forEach(tried); write(w); }
          // (not for good, as far as StormAmp says: this playlist's are kept, and the next playlist's still tried)
          if (!counts(e) || !mine.some((o) => givenUp(o.tries, o.first))) { held = e; continue; }
        }
        bad.push(`“${ops[0].title}” (${e.message})`);
      }
      const w = read(); w.ops = w.ops.filter((o) => !ids.has(o.id)); write(w);
    }
    if (held) again(held); else told = false;
    if (bad.length) toast(`Back online, but these changes made offline couldn't be saved: ${bad.join("; ")}`, 12000);
    else if (held) return;                           // (said by again(), the first time)
    else if (unsure) toast("Back online: your offline changes are saved, but a playlist's read-back didn't match. Please check it in the editor.", 10000);
    else if (saved) toast("Back online: the changes you made offline are saved ✓", 6000);
  }
  return {
    pref(o) {
      const v = read(), sh = o.shuffle && { ...(v.prefs.shuffle || {}), ...o.shuffle };   // (Shuffle Settings: a playlist at a time, each kept)
      const aa = o.accentApps && { ...(v.prefs.accentApps || {}), ...o.accentApps };       // (an app's own accent colour: a kind at a time)
      // (playlists named by another server's prefs still waiting: those go, as they'd name the wrong ones now)
      if (v.psrv && v.psrv !== srvNow() && Object.keys(o).some((k) => PL_PREFS.includes(k))) for (const k of PL_PREFS) delete v.prefs[k];
      Object.assign(v.prefs, o); if (sh) v.prefs.shuffle = sh; if (aa) v.prefs.accentApps = aa;
      if (Object.keys(o).some((k) => PL_PREFS.includes(k))) v.psrv = srvNow();
      return write(v);                               // (false: not kept)
    },
    // these were saved straight to the server just now: an older value of the same ones still waiting here (kept
    // during a blip) is let go, or the next start sent it over the newer one - pin X kept, pin Y saved, reopen:
    // Y unpinned (audit 4 Dec). Shuffle Settings: only the playlists just saved
    saved(o) {
      const v = read();
      let ch = false;
      for (const k of Object.keys(o || {})) {
        if (!(k in v.prefs)) continue;
        if ((k === "shuffle" || k === "accentApps") && o[k] && v.prefs[k] && typeof v.prefs[k] === "object") {
          for (const p of Object.keys(o[k])) delete v.prefs[k][p];
          if (!Object.keys(v.prefs[k]).length) delete v.prefs[k];
        } else delete v.prefs[k];
        ch = true;
      }
      if (ch) write(v);
    },
    // a playlist change: {pid, title, kind: "add" | "remove", rk, pos?, t?}; its id (for Undo), null if it
    // couldn't be kept on this device
    op(o) { return Later.ops([o])?.[0] ?? null; },
    // several at once, all kept or none: their ids, or null
    ops(list) {
      const v = read();
      for (const o of list) { o.id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; o.pid = String(o.pid); o.rk = String(o.rk); o.srv = srvNow(); v.ops.push(o); }
      return write(v) ? list.map((o) => o.id) : null;
    },
    drop(id) { const v = read(), n = v.ops.length; v.ops = v.ops.filter((o) => o.id !== id); write(v); return v.ops.length < n; },
    waiting() { const v = read(); return v.ops.length + Object.keys(v.prefs).length; },
    // a playlist's tracks as they'll be, with its changes still to be made
    view(pid, tracks) {
      const ops = read().ops.filter((o) => o.pid === String(pid));
      if (!ops.length || !Array.isArray(tracks)) return tracks;
      const out = tracks.slice();
      for (const o of ops) {
        if (o.kind === "remove") {
          const i = String(out[o.pos]?.ratingKey) === o.rk ? o.pos : out.findIndex((t) => String(t.ratingKey) === o.rk);
          if (i >= 0) out.splice(i, 1);
        } else if (o.t && !out.some((t) => String(t.ratingKey) === o.rk)) out.push(o.t);
      }
      return out;
    },
    send() { return (sending ||= flush().finally(() => { sending = null; })); },
  };
})();
// A pref saved: to StormAmp, or with no connection, kept for when it's back (null then)
async function savePref(o) {
  if (!S.offline) {
    try { const r = await api("/api/prefs", o); Later.saved(o); return r; }
    catch (e) { if (e.status) throw e; }           // (no answer: kept, as offline)
  }
  if (!Later.pref(o)) throw new Error(LATER_FULL);
  return null;
}
const LATER = "saved to StormAmp once you're back online";
const LATER_FULL = "this device's storage is full, so it couldn't be kept to save once you're back online";

// ---- each playlist's Shuffle Settings (20 Nov 2026; the rule: shuffle.js): a Favourite Song (first), a
// Favourite Artist (one of theirs first, with no Favourite Song; or all of theirs first), songs and artists played More Often, Much
// More Often, Less Often or Never in Shuffle, and Recently Added First. The person's own, on the server
// (prefs "shuffle", by playlist id), so every player they use shuffles it the same way. A phone song's
// part (its id, or an artist only phone songs have) never goes there: it's kept on this device, as are a
// phone playlist's settings, and put with the rest here.
const Shuf = (() => {
  const uid = () => { try { return localStorage.getItem("ppe.uid") || "owner"; } catch { return "owner"; } };
  const load = (k) => { try { const v = JSON.parse(localStorage.getItem(k + uid()) || "null"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
  const keep = (k, v) => { try { Object.keys(v).length ? localStorage.setItem(k + uid(), JSON.stringify(v)) : localStorage.removeItem(k + uid()); } catch {} };
  const SRV = "ppe.shuf.", HERE = "ppe.shufhere.";   // (the server's, as last read; this device's own)
  let srv = load(SRV);
  const phoneKey = (k) => /^lc[ld]_/.test(String(k));
  const blank = (s) => !s || ShuffleRule.empty(s);
  const tidy = (s) => {
    const o = {};
    if (s.song) o.song = String(s.song);
    if (s.artist) o.artist = String(s.artist);
    if (s.artist && s.artistAll === true) o.artistAll = true;
    if (s.recent) o.recent = s.recent;
    if (s.recent && ShuffleRule.WITHIN.includes(s.recentWithin)) o.recentWithin = s.recentWithin;
    if (s.recent && s.recentFirst === true) o.recentFirst = true;
    if (s.songs && Object.keys(s.songs).length) o.songs = { ...s.songs };
    if (s.artists && Object.keys(s.artists).length) o.artists = { ...s.artists };
    return Object.keys(o).length ? o : null;
  };
  return {
    // a playlist's settings, the server's and this device's together ({} for none)
    get(pid) {
      if (!pid) return {};
      const a = srv[pid] || {}, b = load(HERE)[pid] || {};
      return tidy({ song: b.song || a.song, artist: b.artist || a.artist, artistAll: b.artist ? b.artistAll : a.artistAll, recent: a.recent || b.recent,
        recentWithin: a.recent ? a.recentWithin : b.recentWithin, recentFirst: a.recent ? a.recentFirst : b.recentFirst,
        songs: { ...(a.songs || {}), ...(b.songs || {}) }, artists: { ...(a.artists || {}), ...(b.artists || {}) } }) || {};
    },
    has(pid) { return !blank(this.get(pid)); },
    take(m) { if (m && typeof m === "object") { srv = m; keep(SRV, srv); } },
    // set them: `tracks` (the playlist's) say which artists are only phone songs'. Phone playlists ("ph-"): all here.
    async set(pid, s, tracks) {
      s = tidy(s || {}) || {};
      const mine = new Set((tracks || []).filter((t) => t.local).map((t) => String(t.ratingKey)));
      const phoneSong = (k) => phoneKey(k) || mine.has(String(k));
      const all = /^ph-/.test(pid), onPhone = (name) => {
        const theirs = (tracks || []).filter((t) => ShuffleRule.norm(t.artist) === ShuffleRule.norm(name));
        return theirs.length > 0 && theirs.every((t) => t.local || phoneKey(t.ratingKey));
      };
      const there = {}, here = {};
      for (const f of ["song", "artist", "recent"]) if (s[f]) {
        const local = all || (f === "song" && phoneSong(s[f])) || (f === "artist" && onPhone(s[f]));
        (local ? here : there)[f] = s[f];
        if (f === "artist" && s.artistAll) (local ? here : there).artistAll = true;   // (it goes with the artist)
        if (f === "recent") Object.assign(local ? here : there, { recentWithin: s.recentWithin, recentFirst: s.recentFirst });   // (and these with recent)
      }
      for (const [f, phone] of [["songs", phoneSong], ["artists", onPhone]]) for (const [k, v] of Object.entries(s[f] || {})) {
        const box = all || phone(k) ? here : there;
        (box[f] ||= {})[k] = v;
      }
      const h = load(HERE);
      if (tidy(here)) h[pid] = tidy(here); else delete h[pid];
      keep(HERE, h);
      if (all) return;
      const send = tidy(there);
      const before = srv[pid];
      if (send) srv[pid] = send; else delete srv[pid];
      keep(SRV, srv);
      try {
        const r = await savePref({ shuffle: { [pid]: send } });
        if (r) this.take(r.shuffle || {});
        else toast(`Shuffle Settings: ${LATER}`);
      } catch (e) {
        if (before) srv[pid] = before; else delete srv[pid];
        keep(SRV, srv);
        throw e;
      }
    },
    reset(pid) { return this.set(pid, {}, []); },
    // the playing order of `tracks` (in the playlist's order) started shuffled, as indexes
    order(pid, tracks, start) { return ShuffleRule.order(tracks, this.get(pid), Math.random, start); },
  };
})();
// a playlist started shuffled, with its Shuffle Settings
// (controlling another player: it plays there, remote.js; opts.repeat goes with it)
function playPlaylistShuffled(pid, tracks, from, opts) {
  playShuffled(tracks, Shuf.order(pid, tracks), from, pid, opts);
}
// each new time round of a queue on Repeat all with Shuffle on, by its playlist's Shuffle Settings (player.js passOrder)
window.ppeShufPass = (pid, tracks, at) => Shuf.order(String(pid), tracks, at >= 0 ? at : undefined);
window.ppeShufGet = (pid) => Shuf.get(String(pid)) || null;   // (...and in the Android app, its player: native.js)

async function loadPins() {
  try {
    const p = await api("/api/prefs");
    keepPins(p.pins || []); keepFav(p.favourite); Accent.take(p); Tabs.set(p.tabs); Tabs.setOff(p.tabsOff);
    // the playlist list's sections: their order, and the hidden ones. (A StormAmp from before
    // them says nothing about either, rather than null for "as usual": then this device's own
    // are kept, so arranging them still works until the server's restarted.)
    if (p.plGroups !== undefined || p.plGroupsOff !== undefined) Groups.take(p.plGroups, p.plGroupsOff);
    if (p.plexShut !== undefined) PlexFold.take(p.plexShut);   // (Plex's results folded away or not; the same for a StormAmp from before it)
    if (typeof VizCfg !== "undefined") VizCfg.take(p.viz);   // (the visualisers' settings: the person's)
    if (p.shuffle !== undefined) { Shuf.take(p.shuffle || {}); if (S.pv) pvShufRender(); }   // (playlists' Shuffle Settings)
  } catch { /* (as kept on this device) */ }
}

// ---- the favourite: one playlist the header's ★ plays (the Android app's car screens too),
// from a random track, shuffled and repeating
const favTitle = () => (S.playlists.find((p) => String(p.id) === S.fav) || Offline.keptLists().find((p) => String(p.id) === S.fav))?.title || "";
function favRender() {
  const t = favTitle();
  for (const b of document.querySelectorAll(".js-fav")) {   // (the header's, on phones too; the ones by Filter and the Library's search are unshown)
    b.classList.toggle("unset", !S.fav);
    b.title = S.fav ? `Play ${t || "your favourite playlist"}: shuffled, repeating` : "Play your favourite playlist (none yet: ☆ Favourite at the top of a playlist)";
  }
  const ln = $("#libFav .fav-name");                 // (the library's, by its title: its name)
  if (ln) ln.textContent = S.fav ? t || "Favourite" : "Favourite Playlist";
  const nm = $("#btnFav .fav-name");
  if (nm) { nm.textContent = S.fav ? t : ""; fitModes(); }
  if (S.pv) {
    const f = $("#pvFav"), on = !!S.pv.pid && S.pv.pid === S.fav;
    f.hidden = !S.pv.pid || S.pv.kind !== "playlist";
    f.textContent = on ? "★ Favourite" : "☆ Favourite"; f.setAttribute("aria-pressed", on);
    f.classList.toggle("is-on", on);
    f.title = on ? "Your favourite: the ☰★ button at the top plays it. Click to unset it" : "Make this your favourite: the ☰★ button at the top plays it, shuffled and repeating";
  }
}
async function setFav(id) {
  const before = S.fav;
  keepFav(id);
  let r;
  try { r = await savePref({ favourite: id }); if (r) keepFav(r.favourite); }
  catch (e) { keepFav(before); return toast("Couldn't change the favourite: " + e.message); }
  favRender();
  toast((id ? `“${favTitle()}” is your favourite: the ☰★ button at the top plays it` : "No favourite now") + (r ? "" : ` (${LATER})`), r ? 4000 : 6000);
}
async function favPlay() {
  const id = S.fav;
  if (!id) return toast("No favourite yet: open a playlist and click ☆ Favourite at the top of it", 7000);
  let title = favTitle(), tracks;
  try {
    if (S.offline) throw Object.assign(new Error("offline"), { status: 0 });
    const d = await api(`/api/playlists/${id}`);
    title = d.playlist.title; tracks = d.items.map(stripItem);
    Offline.keep(String(id), title, d.playlist.smart, tracks);       // for when there's no connection
  } catch (e) {
    if (e.status) return toast("Couldn't load your favourite: " + e.message);
    const k = Offline.list("pl-" + id) || (await Offline.kept(String(id)));   // no connection: what's downloaded
    tracks = k?.tracks || [];
  }
  tracks = tracks.filter(playable);
  if (!tracks.length) return toast(S.offline ? `None of “${title}” is downloaded` : `“${title}” has nothing to play`);
  if (favAlready(title, tracks)) return;
  const there = window.ppeRemote?.there?.() !== undefined;   // (controlling another player: it says where, remote.js)
  // (audit 18 Dec: Repeat All was turned on here before that test, so pressing ★ for the TV or another player also
  // set this device's own Repeat, refilled its own paused queue and, in the Android app, told the phone's player.
  // The player being controlled is told to repeat by remote.js, with the load.)
  if (!there) setRepeat("all");
  playPlaylistShuffled(String(id), tracks, title, { repeat: "all" });   // (with its Shuffle Settings)
  if (!there) toast(`★ ${title}: shuffled, repeating`);
}
// Already playing the favourite (here, or on the player being controlled: the same playlist,
// the same tracks)? Then it isn't started again: shuffle and repeat are turned on if they
// were off, and it plays if it was paused.
function favAlready(title, tracks) {
  const key = (t) => String(t?.ratingKey || "td:" + (t?.tidal || ""));
  const keys = new Set(tracks.map(key));
  const there = window.ppeRemote?.there?.();
  let st;
  if (there !== undefined) {                       // (controlling another player)
    if (!there || there.from !== title || (there.count != null && there.count < tracks.length) || !keys.has(key(there.track))) return false;
    st = { shuffle: !!there.shuffle, repeat: there.repeat, playing: !!there.playing };
    if (!st.shuffle) ppeRemote.tell("shuffle", true);
    if (st.repeat !== "all") ppeRemote.tell("repeat", "all");
    if (!st.playing) ppeRemote.tell("play");
  } else {
    // (its list before shuffling: a song played More Often is in the queue more than once; the queue, filled to Queue Size, goes round more than once)
    const was = S.pl.base?.length ? S.pl.base : S.pl.orig || S.pl.queue;
    if (!curTrack()) return false;                   // (nothing playing or paused: stopped, whatever's remembered)
    if (S.pl.from !== title || was.length !== tracks.length || !was.every((t) => keys.has(key(t)))) return false;
    st = { shuffle: S.mode.shuffle, repeat: S.mode.repeat, playing: !audio.paused };
    if (!st.shuffle) setMode("shuffle");           // (the track playing carries on; the rest shuffled)
    setRepeat("all");
    // its Favourite Song or Artist not playing now (and next): moved up, if the person says so
    const b = ShuffleRule.bump(S.pl.queue, S.pl.i, Shuf.get(String(S.fav)));
    if (b) { favBump(title, !st.playing); return true; }
    if (!st.playing) togglePlay();
  }
  toast(st.shuffle && st.repeat === "all" && st.playing ? `★ ${title} is already playing, shuffled and repeating`
    : `★ ${title}: carrying on, shuffled and repeating`);
  return true;
}
// ★ with the favourite already playing here and its Shuffle Settings have a Favourite Song or Artist
// (22 Nov 2026, the user): the Favourite Song to now playing, the rest pushed down, then one of the
// Favourite Artist's (ShuffleRule.bump), once the person says so. Not: it carries on as before.
async function favBump(title, paused) {
  const sets = () => Shuf.get(String(S.fav));
  const b = ShuffleRule.bump(S.pl.queue, S.pl.i, sets()), q = S.pl.queue;
  const o = q.map((_, k) => k), moved = [];
  for (const [f, to] of b.moves) { const v = o.splice(f, 1)[0]; o.splice(to, 0, v); moved.push(q[v]); }
  const s = sets(), was = curTrack(), nowChanges = b.order[b.at] !== S.pl.i;
  const lines = moved.map((t, k) => `<p>“${esc(t.title)}”${t.artist ? ` by ${esc(t.artist)}` : ""}, ` +
    `${String(t.ratingKey) === String(s.song) ? "your Favourite Song" : "one of your Favourite Artist’s"}: ` +
    `${k === 0 && nowChanges ? "plays now" : "plays next"}.</p>`).join("") +
    (nowChanges ? `<p>“${esc(was.title)}” moves down, to play after ${moved.length > 1 ? "them" : "it"}.</p>` : "");
  const ok = await dialog(`Change the Queue?`, `<p>${esc(title)} is already playing.</p>` + lines,
    { ok: "Change the Queue", cancel: "Leave It" });
  // (looked at again: a song may have ended, or something else been started, while it asked)
  const c = ok && S.pl.from === title ? ShuffleRule.bump(S.pl.queue, S.pl.i, sets()) : null;
  if (!c) {
    if (paused && curTrack()) togglePlay();
    return toast(`★ ${title}: carrying on, shuffled and repeating`);
  }
  const q2 = S.pl.queue, change = c.order[c.at] !== S.pl.i;
  S.pl.queue = c.order.map((k) => q2[k]); S.pl.i = c.at;
  if (change) loadCurrent(); else if (paused) togglePlay();
  queueChanged();
  toast(`★ ${title}: “${curTrack().title}” ${change ? "playing now" : "carries on"}, shuffled and repeating`);
}
for (const b of document.querySelectorAll(".js-fav")) b.onclick = () => favPlay();
$("#pvFav").onclick = () => setFav(S.pv.pid === S.fav ? null : S.pv.pid);
try { favRender(); } catch { /* (once the lists are known) */ }
async function togglePin(key) {
  key = String(key);
  const before = S.pins, pin = !isPinned(key);
  keepPins(pin ? [...before, key] : before.filter((k) => k !== key));
  pinRefresh();
  try { const r = await savePref({ pins: S.pins }); if (r) keepPins(r.pins); else toast(`${pin ? "Pinned" : "Unpinned"}: ${LATER}`); }
  catch (e) { keepPins(before); toast("Couldn't change the pins: " + e.message); }
  pinRefresh();
}
// the Pin / Unpin button on the playlist page and in the editor
function pinBtn(sel, key) {
  const b = $(sel);
  b.hidden = !key || noServer() && String(key).includes(":");   // (offline: Plex's, kept for later)
  b.dataset.key = key || "";
  const on = !!key && isPinned(key);
  b.classList.toggle("is-on", on);
  b.textContent = on ? "Pinned To Top" : "Pin To Top"; b.setAttribute("aria-pressed", on);
  b.title = on ? "Pinned: click to take it off the top of your playlists" : "Pin it to the top of your playlists";
}
function pinRefresh() {
  renderPlaylists();
  if (S.pv) pinBtn("#pvPin", S.pv.pid || (S.pv.extId ? `${S.pv.svc}:${S.pv.extId}` : ""));
  if (S.ed) pinBtn("#edPin", S.ed.pid);
}
async function loadPlaylists() {
  const pins = loadPins();
  S.playlists = await api("/api/playlists");
  S.playlistsAt = Date.now();
  Offline.keepLists(S.playlists);                  // listed with no connection too
  await pins;
  renderPlaylists(); favRender();
  if (extKeys().length) loadExtLists();            // the owner's, once signed in to the services
}
// A service's playlists are fetched only once wanted: its group in the list opened, one of
// them pinned, a search of the list, or Add to playlist (all). Then kept up to date.
S.extLoaded = {};
async function loadExt(k, quiet = false) {
  try { S.ext[k] = await api(`/api/${k}/lists`); }
  catch (e) {
    S.ext[k] = [];
    // (not signed in there, or a server from before that service: nothing to show, and nothing to say)
    if (!quiet && ![401, 403, 404].includes(e.status)) toast(`Couldn't list your ${SVC[k].name} playlists: ` + e.message, 8000);
  }
  S.extLoaded[k] = true;
}
// the services whose playlists show: the owner's own, all; others allowed Tidal see its (Settings › People)
const extKeys = () => S.server ? Object.keys(SVC) : [];   // (the owner's Tidal and YouTube Music playlists: theirs only)
const needExt = (k) => S.extLoaded[k] || groupIsOpen(k) || S.pins.some((p) => String(p).startsWith(k + ":"));
async function loadExtLists(all) {
  if (!extKeys().length) return;
  await Promise.all(extKeys().filter((k) => all || needExt(k)).map((k) => loadExt(k)));
  renderPlaylists();
}
const ensureExt = () => (extKeys().some((k) => !S.extLoaded[k]) ? loadExtLists(true) : Promise.resolve());
// Add to Playlist's: the owner's, and (2026-11-17) everyone else's own on each service they're allowed and
// signed in to (the server's /api/<service>/lists is already theirs). Only there: not in their playlist list
const addExtKeys = () => (noServer() ? [] : svcKeys());
const ensureAddExt = () => Promise.all(addExtKeys().filter((k) => !S.extLoaded[k]).map((k) => loadExt(k, !S.server)));

// The list's groups fold away (each one's state kept on this device). Smart and the services
// start folded. While the list is being searched, they're all open.
const GROUP_SHUT = { smart: 1, tidal: 1, ytm: 1, spotify: 1 };
let groupState = (() => { try { return JSON.parse(localStorage.getItem("ppe.plGroups")) || {}; } catch { return {}; } })();
const groupIsOpen = (g) => !!$("#plFilter").value.trim() || (g in groupState ? !!groupState[g] : !GROUP_SHUT[g]);
// a group's heading (with how many are in it, when known) and, when open, its playlists
const plGroup = (g, label, html, n) => `<li class="group gh${groupIsOpen(g) ? " open" : ""}" data-group="${g}" role="button" tabindex="0" aria-expanded="${groupIsOpen(g)}">` +
  `<span class="caret" aria-hidden="true">▸</span><span>${label}</span>${n != null ? `<span class="gn">${n.toLocaleString()}</span>` : ""}</li>` + (groupIsOpen(g) ? html : "");
function toggleGroup(g) {
  if ($("#plFilter").value.trim()) return;           // (all open while searching)
  groupState = { ...groupState, [g]: !groupIsOpen(g) };
  try { localStorage.setItem("ppe.plGroups", JSON.stringify(groupState)); } catch {}
  renderPlaylists();
  if (SVC[g] && groupIsOpen(g) && !S.extLoaded[g]) loadExt(g).then(renderPlaylists);
}
// ---- The list's sections themselves (2026-11-16): the order they come in and which are hidden,
// the person's own, so they're the same on every device they sign in on (prefs "plGroups" and
// "plGroupsOff", kept on this device too). Settings > Playlist Sections and the button by Filter
// arrange them (player.js plSectionsDialog). Hidden is only hidden: the dialog brings one back,
// and the list says how many are away.
// PL_GROUPS is the usual order. A section added to StormAmp later won't be in anyone's saved
// order: it falls in at its usual place, just after whichever section before it they do have.
// One that's gone (a service switched off, say) simply doesn't draw, and keeps its place in case
// it's back.
const PL_GROUPS = ["pinned", "plex", "smart", "shared", "tidal", "ytm", "spotify", "phone", "albums"];
const PL_GROUP_NAMES = {
  pinned: "Pinned", plex: "Playlists", smart: "Smart", shared: "Shared With Me", tidal: "On Tidal",
  ytm: "On YouTube Music", spotify: "On Spotify", phone: "Phone Playlists", albums: "Downloads",
};
const Groups = (() => {
  const rd = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
  const wr = (k, v) => { try { v.length ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch {} };
  let order = rd("ppe.plOrder"), off = rd("ppe.plOff");
  // their order, with every section they haven't arranged put in at its usual place
  // (it goes in after all of the sections that usually come before it, wherever they've been
  // moved to, so it isn't dropped in the middle of an order of someone's own)
  const full = () => {
    const out = order.filter((k, i) => order.indexOf(k) === i);
    for (const g of PL_GROUPS) {
      if (out.includes(g)) continue;
      const before = PL_GROUPS.slice(0, PL_GROUPS.indexOf(g)).filter((x) => out.includes(x));
      out.splice(before.length ? Math.max(...before.map((x) => out.indexOf(x))) + 1 : 0, 0, g);
    }
    return out;
  };
  return {
    full,
    order: () => order.slice(),
    off: () => off.slice(),
    hidden: (g) => off.includes(g),
    // as the server (or this device) has them; the list is drawn again by the caller
    take(o, h) {
      order = Array.isArray(o) ? o.filter((x) => typeof x === "string") : [];
      off = Array.isArray(h) ? h.filter((x) => typeof x === "string") : [];
      wr("ppe.plOrder", order); wr("ppe.plOff", off);
    },
    // (offline: kept and sent once StormAmp's back, like the other prefs)
    async set(o, h) {
      this.take(o, h);
      renderPlaylists();
      return savePref({ plGroups: order.length ? order : null, plGroupsOff: off.length ? off : null });
    },
  };
})();
const extImg = (svc, u) => u ? `/api/${svc}/img?u=${encodeURIComponent(u)}` : "";
// A song's album art, small, for lists (a blank square when there's none). With no
// connection it's the copy downloads keep of each album's (offArt), where there is one.
function listArt(t, svc) {
  if (t?.local) {                                     // (a phone song's cover: from the phone, player.js localArtSrc)
    const u = typeof localArtSrc === "function" ? localArtSrc(t, 120) : "";
    return u ? `<img class="l-art" src="${esc(u)}" alt="" draggable="false">` : `<span class="l-art"></span>`;
  }
  if (S.offline && !t?.tidal && !svc && t?.albumKey) return `<img class="l-art" data-off-art="${esc(t.albumKey)}" alt="" draggable="false">`;
  const src = t?.tidal ? extImg("tidal", t.image) : svc && t?.image ? extImg(svc, t.image)
    : t?.albumKey && !S.offline ? `/api/thumb?a=${encodeURIComponent(t.albumKey)}&s=120` : "";
  return src ? `<img class="l-art" src="${esc(src)}" alt="" loading="lazy" decoding="async" draggable="false">` : `<span class="l-art"></span>`;
}
// Covers from the device, for those marked data-off-art="<albumKey>" (lists drawn with no
// connection): filled in as they're added to the page, wherever that is. One look each per album.
const offArts = new Map();   // albumKey -> Promise of its object URL ("" for none kept)
function offArt(img) {
  const k = img.dataset.offArt;
  img.removeAttribute("data-off-art");
  img.style.visibility = "hidden";                 // (until it's there: no empty frame)
  if (!offArts.has(k)) offArts.set(k, Offline.artUrl(k).catch(() => ""));
  offArts.get(k).then((u) => { if (u) { img.src = u; img.style.visibility = ""; } });
}
new MutationObserver((muts) => {
  for (const m of muts) for (const n of m.addedNodes) {
    if (n.nodeType !== 1) continue;
    if (n.matches("img[data-off-art]")) offArt(n);
    else if (n.firstElementChild) n.querySelectorAll("img[data-off-art]").forEach(offArt);
  }
}).observe(document.documentElement, { childList: true, subtree: true });
// a cover that won't load shows as the plain square, not a broken picture (here, as the
// page's rules don't let an image's own onerror run)
document.addEventListener("error", (e) => {
  if (!(e.target instanceof HTMLImageElement)) return;
  // (an album's cover from the server: the copy kept with a download, if there is one. Losing the connection
  // part way, offline mode isn't on yet, so the server's is asked for: 2026-11-13)
  const pk = /\/api\/thumb\?p=(\d+)/.exec(e.target.getAttribute("src") || "");
  if (pk && !e.target.dataset.offTried) {
    const img = e.target;
    img.dataset.offTried = "1";
    Offline.artUrl("pl-" + pk[1]).then((u) => { if (u) { img.src = u; img.style.visibility = ""; } }).catch(() => {});
  }
  const ak = /\/api\/thumb\?a=(\d+)/.exec(e.target.getAttribute("src") || "");
  if (ak && !e.target.dataset.offTried) {
    const img = e.target;
    img.dataset.offTried = "1";
    Offline.artUrl(ak[1]).then((u) => { if (u) { img.src = u; img.style.visibility = ""; } }).catch(() => {});
  }
  if (e.target.matches("img.l-art, #actPanel img.art")) e.target.style.visibility = "hidden";
  if (e.target.classList.contains("pl-art")) {
    const blank = document.createElement("span");
    blank.className = "pl-art";
    e.target.replaceWith(blank);
  }
}, true);
function renderPlaylists() {
  const fm = TF.matcher($("#plFilter").value);   // (the Library search's spelling rules: textfold.js)
  const cur = isSvc(S.app) ? S.tdPid : S.ed?.pid || S.pv?.pid;
  const dlMark = (id) => (Offline.list(id) ? `<span class="dl-mark" title="Downloaded">↓</span>` : "");
  const art = (p) => posterSrc(p, 120) ? `<img class="pl-art" src="${posterSrc(p, 120)}" alt="" loading="lazy" decoding="async">` : `<span class="pl-art"></span>`;
  const pinB = (key) => noServer() && String(key).includes(":") ? "" : `<button class="pin-b ${isPinned(key) ? "is-on" : ""}" data-pin="${esc(key)}" aria-label="${isPinned(key) ? "Unpin" : "Pin"}" title="${isPinned(key) ? "Unpin" : "Pin to the top"}">${PIN_SVG}</button>`;
  // pinned ones (as found: those not in this list, or filtered out, are left out) under "Pinned"
  // at the top, in the order pinned, and not again below
  // (with Pinned hidden they stay where they'd otherwise be, rather than going missing)
  const pinTop = (key) => !Groups.hidden("pinned") && isPinned(key);
  const pinned = (items, key) => {
    if (Groups.hidden("pinned")) return [[], items];
    const at = new Map(items.map((p) => [String(key(p)), p]));
    const top = S.pins.filter((k) => at.has(k)).map((k) => at.get(k));
    return [top, items.filter((p) => !isPinned(key(p)))];
  };
  const pinGroup = (html, n) => (html ? plGroup("pinned", "Pinned", html, n) : "");
  // (shared: with them, whose and how; theirs, with how many: 2026-11-10)
  const shMark = (p) => p.shared && p.noFrom ? "" : p.shared ? `<span class="sh-from muted small"> · ${esc(p.shared.from)}</span>`
    : p.sharedWith ? `<span class="sh-mark" title="Shared with ${people(p.sharedWith)}">${SHARE_SVG}</span>` : "";
  const liTitle = (p) => p.shared ? `Shared by ${p.shared.from}${p.readOnly ? " (to listen to)" : p.shared.mode === "full" ? " (full rights)" : " (you can change its songs)"}`
    : p.smart ? `Smart playlist (rules-based${S.app === "edit" ? ", read-only here" : ""})` : "";
  const li = (p) => `<li data-id="${p.id}" class="${p.smart ? "smart" : ""} ${p.id === cur ? "on" : ""}" title="${esc(liTitle(p))}">${art(p)}<span class="t">${esc(p.title)}${shMark(p)}</span>${dlMark("pl-" + p.id)}${pinB(p.id)}<span class="n">${p.count.toLocaleString()}</span>${plMoreB(p)}</li>`;
  // (a downloaded album: its cover; from the device with no connection)
  const dlArt = (l) => l.kind !== "album" || !l.ref ? `<span class="pl-art"></span>`
    : S.offline ? `<img class="pl-art" data-off-art="${esc(l.ref)}" alt="">` : `<img class="pl-art" src="/api/thumb?a=${encodeURIComponent(l.ref)}&s=120" alt="" loading="lazy" decoding="async">`;
  const dlLi = (l) => `<li data-dl="${esc(l.id)}" class="${S.pv?.dlId === l.id ? "on" : ""}">${dlArt(l)}<span class="t">${esc(l.title)}</span><span class="n">${l.tracks.length.toLocaleString()}</span></li>`;
  const match = (title) => !fm || fm(title);
  // each section's HTML by its key, drawn in this person's order with the hidden ones left out,
  // and a line at the end saying how many are away (it opens the dialog that brings them back)
  const inOrder = (parts) => {
    const mine = Groups.full();
    const away = mine.filter((g) => Groups.hidden(g) && parts[g]).length;
    return mine.filter((g) => !Groups.hidden(g)).map((g) => parts[g] || "").join("") +
      (away ? `<li class="group-note pl-hid muted small" role="button" tabindex="0" title="Bring them back: Edit Sections">` +
        `${away} section${away === 1 ? "" : "s"} hidden · Edit Sections</li>` : "");
  };
  // downloaded albums, after Downloaded Songs (single songs: offline.js)
  const dlLists = () => Offline.lists().filter((l) => (l.kind === "album" || l.kind === "songs") && match(l.title))
    .sort((a, b) => (b.kind === "songs") - (a.kind === "songs"));
  const dlGroup = (albums) => plGroup("albums", albums.some((l) => l.kind === "songs") ? "Downloads" : "Downloaded albums", albums.map(dlLi).join(""), albums.length);
  if (S.offline && !(S.plexOff && isSvc(S.app))) {
    // every playlist as last seen with a connection (each opens to its downloaded tracks),
    // then the downloaded albums
    const known = Offline.keptLists();
    const ids = new Set(known.map((p) => p.id));
    const all = known.concat(Offline.lists().filter((l) => l.kind === "playlist" && !ids.has(l.ref))
      .map((l) => ({ id: l.ref, title: l.title, smart: false }))).filter((p) => match(p.title));
    const offLi = (p) => {
      const n = Offline.list("pl-" + p.id)?.tracks.filter((t) => Offline.has(t.ratingKey)).length ?? Offline.keptCount(p.id);
      return `<li data-id="${esc(p.id)}" class="${p.id === cur ? "on" : ""} ${n ? "" : "none-here"}" title="${n == null ? "Its tracks weren't kept on this device: open it once with a connection" : `${plural(n, "track")} downloaded`}">` +
        `${Offline.list("pl-" + p.id) ? `<img class="pl-art" data-off-art="pl-${esc(p.id)}" alt="">` : `<span class="pl-art"></span>`}<span class="t">${esc(p.title)}</span>${dlMark("pl-" + p.id)}<span class="n">${n ?? ""}</span>${plMoreB(p)}</li>`;
    };
    const [top, rest] = pinned(all, (p) => p.id);
    const reg = rest.filter((p) => !p.smart).sort((a, b) => a.title.localeCompare(b.title)), smart = rest.filter((p) => p.smart);
    const albums = dlLists();
    $("#plList").innerHTML = inOrder({
      pinned: pinGroup(top.map(offLi).join(""), top.length),
      plex: reg.length ? plGroup("plex", "Playlists", reg.map(offLi).join(""), reg.length) : "",
      smart: smart.length ? plGroup("smart", "Smart", smart.map(offLi).join(""), smart.length) : "",
      albums: albums.length ? dlGroup(albums) : "",
      phone: window.lmPlGroup?.(match) || "",
    }) + (all.length || albums.length ? "" : `<li class="group">Nothing downloaded</li>`);
    return;
  }
  // (the services' modes: only their own, which are what's copied)
  const [topPl, vis] = pinned(S.playlists.filter((p) => match(p.title) && !(p.shared && (isSvc(S.app) || (S.app === "edit" && !inEditor(p.id))))), (p) => p.id);
  const reg = vis.filter((p) => !p.smart && !p.shared).sort((a, b) => a.title.localeCompare(b.title));
  const smart = vis.filter((p) => p.smart && !p.shared);
  const sharedIn = vis.filter((p) => p.shared).sort((a, b) => a.title.localeCompare(b.title));
  // (under a sub-heading for each person sharing, by name; their name not said again on each)
  const sharedBy = (list) => [...new Set(list.map((p) => p.shared.from))].sort((a, b) => a.localeCompare(b)).map((who) => {
    const theirs = list.filter((p) => p.shared.from === who);
    return `<li class="sh-owner"><span>${esc(who)}</span><span class="gn">${theirs.length.toLocaleString()}</span></li>` + theirs.map((p) => li({ ...p, noFrom: true })).join("");
  }).join("");
  const albums = S.app === "play" ? dlLists() : [];
  const extLi = (k) => (p) => `<li data-ext="${k}:${esc(p.id)}" data-copy="${esc(p.copyOf || "")}" class="${S.pv?.svc === k && S.pv.extId === p.id ? "on" : ""}" title="${p.copyOf
      ? `The copy of your Plex playlist kept on ${SVC[k].name} (view-only)` : `Made on ${SVC[k].name} (view-only): songs in your library play here`}">` +
    `${p.image ? `<img class="pl-art" src="${extImg(k, p.image)}" alt="" loading="lazy" decoding="async">` : `<span class="pl-art"></span>`}<span class="t">${esc(p.name)}` +
    `${p.copyOf ? ` <span class="muted small">· copy</span>` : ""}</span>${pinB(`${k}:${p.id}`)}<span class="n">${p.count.toLocaleString()}</span></li>`;
  // the pinned ones from Plex and the services together, in the order pinned
  const topExt = Object.keys(SVC).flatMap((k) => S.ext[k].filter((p) => match(p.name) && pinTop(`${k}:${p.id}`))
    .map((p) => ({ key: `${k}:${p.id}`, html: extLi(k)(p) })));
  const topAll = topPl.map((p) => ({ key: String(p.id), html: li(p) })).concat(topExt)
    .sort((a, b) => S.pins.indexOf(a.key) - S.pins.indexOf(b.key));
  const top = topAll.map((x) => x.html).join("");
  // a service's group: shown for the owner until it's known to have none (fetched when opened)
  const extGroup = (k) => {
    const loaded = S.extLoaded[k];
    const l = S.ext[k].filter((p) => match(p.name) && !pinTop(`${k}:${p.id}`)).sort((a, b) => a.name.localeCompare(b.name));
    if (loaded && !l.length) return "";
    return plGroup(k, `On ${SVC[k].name}`, loaded ? l.map(extLi(k)).join("") : `<li class="group-note muted small">Loading…</li>`, loaded ? l.length : null);
  };
  const parts = {
    pinned: pinGroup(top, topAll.length),
    plex: reg.length || !fm ? plGroup("plex", "Playlists", reg.map(li).join(""), reg.length) : "",
    smart: smart.length ? plGroup("smart", `Smart${S.app === "edit" ? " (read-only)" : ""}`, smart.map(li).join(""), smart.length) : "",
    shared: sharedIn.length ? plGroup("shared", "Shared with me", sharedBy(sharedIn), sharedIn.length) : "",
    phone: window.lmPlGroup?.(match) || "",
    albums: albums.length ? dlGroup(albums) : "",
  };
  for (const k of extKeys()) parts[k] = extGroup(k);
  $("#plList").innerHTML = inOrder(parts);
}
$("#plFilter").oninput = () => { renderPlaylists(); if ($("#plFilter").value.trim()) ensureExt(); };
$("#btnPlSections").onclick = () => window.plSectionsDialog?.();
$("#plList").onkeydown = (e) => {
  const g = e.target.closest?.("[data-group]"); if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); return toggleGroup(g.dataset.group); }
  if (e.target.closest?.(".pl-hid") && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); window.plSectionsDialog?.(); }
};
$("#plList").onclick = async (e) => {
  if (e.target.closest(".pl-hid")) return window.plSectionsDialog?.();
  const gh = e.target.closest("[data-group]");
  if (gh) return toggleGroup(gh.dataset.group);
  const pb = e.target.closest("[data-pin]");
  if (pb) return togglePin(pb.dataset.pin);
  const mb = e.target.closest("[data-plmore]");
  if (mb) return plMenu(mb, mb.dataset.plmore);
  const li = e.target.closest("li[data-id], li[data-dl], li[data-ext]");
  if (!li || !(await confirmLeave())) return;
  if (li.dataset.ext) {
    const [svc, id] = li.dataset.ext.split(/:(.*)/);
    if (li.dataset.copy && S.app === svc) return openTidalSongs(li.dataset.copy);
    if (S.app !== "play") await setApp("play", true);   // view-only: shown in Player mode
    return S.app === "play" && openExt(svc, id);       // (unless the editor's changes were kept)
  }
  if (li.dataset.dl) {
    const l = Offline.list(li.dataset.dl);
    return S.offline ? openView(l.id) : showInLibrary({ view: "album", key: l.ref, label: l.album || l.title });
  }
  if (isSvc(S.app)) return openTidalSongs(li.dataset.id);
  S.app === "play" ? openView(li.dataset.id) : openPlaylist(li.dataset.id);
};
// ---- a Plex playlist's ⋮ in the list: what its page offers, without opening it first
const plMoreB = (p) => isSvc(S.app) ? "" : `<button class="ghost more pl-more" data-plmore="${esc(p.id)}" title="More" aria-label="More options for ${esc(p.title)}">⋮</button>`;
// its tracks: those shown, if it's the one open; else from the server (offline: the downloaded ones)
async function plTracks(id) {
  if (S.pv?.kind === "playlist" && S.pv.pid === String(id) && S.pv.tracks) return S.pv.tracks;
  if (S.offline) return (Later.view(id, Offline.list("pl-" + id)?.tracks || (await Offline.kept(String(id)))?.tracks) || []).filter((t) => Offline.has(t.ratingKey));
  const slow = setTimeout(() => toast("Loading playlist…", 120000), 600);
  try {
    const d = await api(`/api/playlists/${id}`);
    return d.items.map(stripItem);
  } catch (e) { toast("Couldn't load the playlist: " + e.message, 6000); return null; }
  // (audit 18 Dec: the toast's own text now ends with its ✕ button's, so the whole of it never matched and "Loading
  // playlist…" stayed up for its two minutes: the message alone is compared)
  finally { clearTimeout(slow); if ($("#toast .toast-msg")?.textContent === "Loading playlist…") toastHide(); }
}
// A playlist's Shuffle Settings (Shuf): `tracks` are its songs as they'd play (in its order)
const SHUF_LEVELS = [["more", "More Often (2×)"], ["much", "Much More Often (4×)"], ["less", "Less Often"], ["never", "Never in Shuffle"]];
// (`was`: the dialog's choices not saved yet, coming back from picking a song on the playlist's page)
async function shufDialog(pid, title, tracks, was) {
  if (!pid) return toast("This list has no Shuffle Settings of its own");
  tracks = (tracks || []).filter((t) => t && t.ratingKey != null);
  const cur = Shuf.get(pid);
  const s = was || { song: cur.song || "", artist: cur.artist || "", artistAll: !!cur.artistAll, recent: cur.recent || "",
    recentWithin: cur.recentWithin || "", recentFirst: !!cur.recentFirst,
    songs: { ...(cur.songs || {}) }, artists: { ...(cur.artists || {}) } };
  const byKey = new Map(tracks.map((t) => [String(t.ratingKey), t]));
  const artists = [...new Map(tracks.filter((t) => t.artist).map((t) => [ShuffleRule.norm(t.artist), t.artist])).values()]
    .sort((a, b) => a.localeCompare(b));
  const songName = (k) => { const t = byKey.get(String(k)); return t ? `${t.title} — ${t.artist}` : "(not in the playlist now)"; };
  const hasArtist = (n) => artists.some((a) => ShuffleRule.norm(a) === ShuffleRule.norm(n));
  const opt = (v, label, on) => `<option value="${esc(v)}"${on ? " selected" : ""}>${esc(label)}</option>`;
  const artistOpts = (on) => opt("", "None", !on) + (on && !hasArtist(on) ? opt(on, `${on} (not in the playlist now)`, true) : "") +
    artists.map((a) => opt(a, a, ShuffleRule.norm(a) === ShuffleRule.norm(on))).join("");
  const withinOpts = () => [["", "All of Them"], ["d7", "Added in the Last Week"], ["d30", "Added in the Last 30 Days"],
    ["d90", "Added in the Last 90 Days"], ["d365", "Added in the Last Year"], ["n10", "The Newest 10"], ["n25", "The Newest 25"],
    ["n50", "The Newest 50"], ["n100", "The Newest 100"]]
    .map(([v, l]) => `<option value="${v}"${v === (s.recentWithin || "") ? " selected" : ""}${v[0] === "d" && s.recent === "playlist" ? " disabled" : ""}>${l}</option>`).join("");
  const levelSel = (kind, k, v) => `<select data-lv="${kind}" data-key="${esc(k)}" aria-label="How often">` +
    SHUF_LEVELS.map(([l, n]) => opt(l, n, l === v)).join("") + `</select>`;
  const list = () => {
    const rows = [
      ...Object.entries(s.artists).map(([k, v]) => ["artists", k, `<strong>${esc(k)}</strong> <span class="muted small">artist${hasArtist(k) ? "" : ", not in the playlist now"}</span>`, v]),
      ...Object.entries(s.songs).map(([k, v]) => ["songs", k, `${esc(songName(k))} <span class="muted small">song</span>`, v]),
    ];
    return rows.length ? rows.map(([kind, k, label, v]) => `<li class="tabs-row shuf-row"><span class="tabs-name">${label}</span>${levelSel(kind, k, v)}` +
      `<button type="button" class="ghost icon" data-rm="${kind}" data-key="${esc(k)}" title="Take it off" aria-label="Take it off">✕</button></li>`).join("")
      : `<li class="muted small">None yet: every song as likely as the next.</li>`;
  };
  // (21 Nov 2026: set out as Settings is - sections of cards, each row a name and a line about it with its
  // control on the right - in place of fields with a paragraph under each. The settings and their names are the same.)
  const row = (name, about, control, tag = "div", attr = "") =>
    `<${tag} class="set-row"${attr}><span class="set-text"><b>${name}</b><small>${about}</small></span>${control}</${tag}>`;
  const sw = (id, on, able) => `<input type="checkbox" class="switch" id="${id}"${on ? " checked" : ""}${able ? "" : " disabled"}>`;
  const body = await dialog("Shuffle Settings", `<div class="settings shuf-dlg">
    <p class="muted small shuf-about">How “${esc(title)}” plays when it's shuffled, wherever you play it. Playing it in order isn't changed.</p>
    <h4 class="set-h">Plays First</h4>
    <div class="set-card">
      ${row("Favourite Song", "Always first. Choose… takes you to the playlist to tap it.", `<span class="shuf-pick">
        <span class="shuf-name${s.song ? "" : " muted"}">${s.song ? esc(songName(s.song)) : "None"}</span>
        <button type="button" id="shSongPick">Choose…</button>
        <button type="button" class="ghost icon" id="shSongClear" title="No Favourite Song" aria-label="No Favourite Song"${s.song ? "" : " hidden"}>✕</button></span>`,
        "div", ` id="shSongRow"`)}
      ${row("Favourite Artist", "One of their songs plays first (after the Favourite Song).", `<select id="shArtist">${artistOpts(s.artist)}</select>`, "label")}
      ${row("All Their Songs First, Then the Rest", "Every song of theirs, shuffled, before anyone else's.", sw("shArtistAll", s.artistAll, s.artist), "label", ` id="shArtistAllRow"`)}
    </div>
    <h4 class="set-h">New Songs</h4>
    <div class="set-card">
      ${row("Recently Added First", "New songs come up sooner: newest by when Plex got them, or the last ones added to the playlist.",
        `<select id="shRecent">${opt("", "Off", !s.recent)}${opt("library", "Newest in Library", s.recent === "library")}${opt("playlist", "Last Added to Playlist", s.recent === "playlist")}</select>`, "label")}
      ${row("Which Songs", "Which count as new. The rest shuffle as usual.", `<select id="shWithin"${s.recent ? "" : " disabled"}>${withinOpts()}</select>`, "label", ` id="shWithinRow"`)}
      ${row("Start With the Newest", "The newest one plays first (after the Favourite Song).", sw("shRecentFirst", s.recentFirst, s.recent), "label", ` id="shRecentFirstRow"`)}
    </div>
    <h4 class="set-h">Play More or Less Often</h4>
    <div class="set-card shuf-often">
      <ul class="shuf-levels small">
        <li><b>More Often</b><span>Twice in each pass through the playlist</span></li>
        <li><b>Much More Often</b><span>Four times in each pass</span></li>
        <li><b>Less Often</b><span>Tends to come later</span></li>
        <li><b>Never in Shuffle</b><span>Left out (Play still plays it)</span></li>
      </ul>
      <p class="muted small">A song's own setting wins over its artist's.</p>
      <ul class="tabs-list" id="shList">${list()}</ul>
      <div class="shuf-add"><select id="shAddArtist" aria-label="Add an artist">${opt("", "Add Artist…", true)}${artists.map((a) => opt(a, a)).join("")}</select>
        <button type="button" id="shAddSong">Add Song…</button></div>
    </div>
    <div class="shuf-reset"><span class="muted small">Clear all of this playlist's Shuffle Settings.</span>
      <button type="button" class="danger-ghost" id="shReset">Reset</button></div></div>`, {
    ok: "Save",
    onOpen: (b) => {
      // (a row whose control is off is shown faded: it needs the one above it set first)
      const fade = () => {
        b.querySelector("#shArtistAllRow").classList.toggle("is-off", !s.artist);
        for (const id of ["#shWithinRow", "#shRecentFirstRow"]) b.querySelector(id).classList.toggle("is-off", !s.recent);
      };
      fade();
      b.onchange = (ev) => {
        const e = ev.target;
        if (e.id === "shArtist") { s.artist = e.value; b.querySelector("#shArtistAll").disabled = !e.value; fade(); }
        else if (e.id === "shArtistAll") s.artistAll = e.checked;
        else if (e.id === "shRecent") {
          s.recent = e.value;
          if (s.recent === "playlist" && /^d/.test(s.recentWithin)) s.recentWithin = "";   // (no dates there)
          b.querySelector("#shWithin").innerHTML = withinOpts();
          b.querySelector("#shWithin").disabled = b.querySelector("#shRecentFirst").disabled = !s.recent;
          fade();
        }
        else if (e.id === "shWithin") s.recentWithin = e.value;
        else if (e.id === "shRecentFirst") s.recentFirst = e.checked;
        else if (e.dataset.lv) s[e.dataset.lv][e.dataset.key] = e.value;
        else if (e.id === "shAddArtist") {
          if (!e.value) return;
          const same = Object.keys(s.artists).find((k) => ShuffleRule.norm(k) === ShuffleRule.norm(e.value));
          if (!same) s.artists[e.value] = "more";
          e.value = "";
          b.querySelector("#shList").innerHTML = list();
        }
      };
      b.onclick = async (ev) => {
        const rm = ev.target.closest("[data-rm]");
        if (rm) { delete s[rm.dataset.rm][rm.dataset.key]; b.querySelector("#shList").innerHTML = list(); return; }
        if (ev.target.closest("#shSongClear")) {
          s.song = "";
          const n = b.querySelector(".shuf-name"); n.textContent = "None"; n.classList.add("muted");
          b.querySelector("#shSongClear").hidden = true;
          return;
        }
        const pick = ev.target.closest("#shSongPick, #shAddSong");
        if (pick) { $("#dlg").close(); return void shufPick(pid, title, s, pick.id === "shSongPick" ? "song" : "add"); }
        if (!ev.target.closest("#shReset")) return;
        $("#dlg").close();
        try { await Shuf.reset(pid); toast(`“${title}”: Shuffle Settings cleared`); }
        catch (e) { toast("Couldn't clear the Shuffle Settings: " + e.message, 6000); }
        pvShufRender(); renderPlaylists();
      };
    },
  });
  if (!body) return;
  try {
    await Shuf.set(pid, { song: s.song || null, artist: s.artist || null, artistAll: !!(s.artist && s.artistAll), recent: s.recent || null,
      recentWithin: (s.recent && s.recentWithin) || null, recentFirst: !!(s.recent && s.recentFirst), songs: s.songs, artists: s.artists }, tracks);
    toast(Shuf.has(pid) ? `“${title}”: Shuffle Settings saved` : `“${title}”: no Shuffle Settings`);
  } catch (e) { toast("Couldn't save the Shuffle Settings: " + e.message, 6000); }
  pvShufRender(); renderPlaylists();
}
// Picking a song for the Shuffle Settings on the playlist's own page (its Find in Playlist to narrow it down):
// a tap (or click) on a song picks it, and the dialog comes back with it and the rest as they were
async function shufPick(pid, title, s, what) {
  if (pvShufId() !== pid) { await openView(pid); if (pvShufId() !== pid) return; }
  S.shufPick = { pid, title, s, what };
  $("#pvPickText").textContent = what === "song" ? `Tap the song to play first when “${title}” is shuffled`
    : `Tap a song to play more or less often in “${title}”`;
  $("#pvPick").hidden = false;
  document.body.classList.add("pv-picking");
  $("#pvFilter").focus();
}
function shufPickEnd(t) {
  const p = S.shufPick; if (!p) return;
  S.shufPick = null;
  $("#pvPick").hidden = true;
  document.body.classList.remove("pv-picking");
  if ($("#pvFilter").value) { $("#pvFilter").value = ""; renderPv(); }   // (what was typed to find it: the whole playlist again)
  if (t) {
    const k = String(t.ratingKey);
    if (p.what === "song") p.s.song = k;
    else if (!p.s.songs[k]) p.s.songs[k] = "more";
  }
  shufDialog(p.pid, p.title, pvShufTracks(), p.s);
}
$("#pvPickCancel").onclick = () => shufPickEnd(null);
// (first, before the rows' own clicks: while picking, a row is picked, not played)
for (const type of ["click", "dblclick"]) $("#pvBody").addEventListener(type, (ev) => {
  if (!S.shufPick) return;
  const tr = ev.target.closest("tr[data-k]"); if (!tr) return;
  ev.stopImmediatePropagation(); ev.preventDefault();
  if (type === "dblclick") return;
  const row = S.pv.rows[+tr.dataset.k]?.t, t = row && (S.pv.kind === "ext" ? pvSong(row) : row);
  if (!t || t.extOnly || t.ratingKey == null || !pvPlayable(row)) return toast("That one isn't in your library, so it can't be picked");
  shufPickEnd(t);
}, true);
// the playlist on show: its Shuffle Settings' id, and the mark on its Shuffle button when it has some
function pvShufId() {
  const v = S.pv; if (!v) return null;
  if (v.kind === "playlist" && v.pid) return String(v.pid);
  if (v.kind === "ext" && v.extId) return `${v.svc}:${v.extId}`;
  return null;
}
function pvShufTracks() {
  return S.pv ? S.pv.tracks.filter(pvPlayable).map((t) => (S.pv.kind === "ext" ? pvSong(t) : t)).filter(Boolean) : [];
}
function pvShufRender() {
  const b = $("#pvShufSet"); if (!b) return;
  const id = pvShufId(), on = !!id && Shuf.has(id);
  if (S.shufPick && S.shufPick.pid !== id) { S.shufPick = null; $("#pvPick").hidden = true; document.body.classList.remove("pv-picking"); }   // (gone elsewhere: not picking now)
  b.hidden = !id;
  b.classList.toggle("is-on", on);
  b.title = on ? "Shuffle Settings: this playlist has some (its shuffle starts or weights songs its own way)" : "Shuffle Settings";
  $("#pvShuffle").classList.toggle("shuf-set", on);
  $("#pvShuffle").title = on ? "Shuffle, with this playlist's Shuffle Settings" : "";
}
// a song's ⋮ in a playlist: its part of the playlist's Shuffle Settings
function pvShufItems(btn, row) {
  const pid = pvShufId(), t = S.pv.kind === "ext" ? pvSong(row) : row;
  if (!pid || !t || t.extOnly || t.ratingKey == null) return [];
  const k = String(t.ratingKey), cur = Shuf.get(pid), lv = cur.songs?.[k] || "";
  const save = async (s, said) => {
    try { await Shuf.set(pid, s, pvShufTracks()); toast(said); } catch (e) { toast("Couldn't save the Shuffle Settings: " + e.message, 6000); }
    pvShufRender(); renderPlaylists();
  };
  return [
    cur.song === k ? ["✓ Playlist's Favourite Song", () => save({ ...cur, song: null }, `No Favourite Song for “${S.pv.title}” now`)]
      : ["Set as Playlist's Favourite Song", () => save({ ...cur, song: k }, `“${t.title}” plays first when “${S.pv.title}” is shuffled`)],
    [`How Often in Shuffle${lv ? ": " + SHUF_LEVELS.find(([l]) => l === lv)[1] : ""}…`, () => setTimeout(() => popMenu(btn, [
      ...SHUF_LEVELS.map(([l, n]) => [`${l === lv ? "✓ " : ""}${n}`, () => save({ ...cur, songs: { ...(cur.songs || {}), [k]: l } }, `“${t.title}”: ${n}`)]),
      [`${lv ? "" : "✓ "}As Often as the Rest`, () => { const songs = { ...(cur.songs || {}) }; delete songs[k]; save({ ...cur, songs }, `“${t.title}”: as often as the rest`); }],
    ]))],
  ];
}
$("#pvShufSet").onclick = () => shufDialog(pvShufId(), S.pv?.title || "", pvShufTracks());
function plMenu(btn, id) {
  const p = S.playlists.find((x) => String(x.id) === String(id)) || Offline.keptLists().find((x) => String(x.id) === String(id))
    || { id, title: Offline.list("pl-" + id)?.title || "Playlist", smart: false };
  const dlId = "pl-" + id, job = Offline.job(dlId), stored = Offline.list(dlId);
  const songs = async () => { const t = (await plTracks(id))?.filter(playable); if (t && !t.length) toast(S.offline ? "None of these tracks are downloaded" : "Nothing in it to play"); return t?.length ? t : null; };
  const play = async (shuffle) => {
    const t = await songs(); if (!t) return;
    if (shuffle) return playPlaylistShuffled(String(id), t, p.title);   // (with its Shuffle Settings)
    setShuffle(false);
    playQueue(t, 0, p.title);
  };
  const entry = async () => { const t = await plTracks(id); return t && { id: dlId, kind: "playlist", ref: String(id), title: p.title, tracks: t }; };
  const edit = async () => {
    if (S.app !== "edit") { await setApp("edit", true); if (S.app !== "edit") return; }
    if (await confirmLeave()) openPlaylist(String(id));
  };
  const del = async () => {
    const t = await plTracks(id); if (!t) return;
    let r = null;
    const body = await dialog("Delete Playlist?", `<p>Delete <strong>${esc(p.title)}</strong> (${plural(t.length, "track")}) from Plex.</p><p class="muted small">Its track list is saved to the editor's backups folder first, so you can import it back.</p><p>Type the playlist name to confirm:</p><input id="dConfirm" style="width:100%">`, { ok: "Delete",
      // (in the window, which stays open with the name as typed: the user's rule, 23 Dec 2026)
      check: async (b) => {
        if (b.querySelector("#dConfirm").value.trim() !== p.title) return "That isn't its name: nothing's deleted. Type it exactly as shown.";
        try { r = await api("/api/playlists/delete", { playlistId: String(id) }); } catch (err) { return "Couldn't delete: " + err.message; }
      } });
    if (!body || !r) return;
    if (S.pv?.pid === String(id) || S.ed?.pid === String(id)) { S.pv = null; S.ed = null; setView("viewEmpty"); }
    await loadPlaylists();
    toast(`Deleted. Backup saved: ${r.snapshot}`, 8000);
  };
  popMenu(btn, [
    ["Play", () => play(false)],
    ["Shuffle", () => play(true)],
    [Shuf.has(String(id)) ? "Shuffle Settings… ●" : "Shuffle Settings…", async () => { const t = await plTracks(id); if (t) shufDialog(String(id), p.title, t); }],
    qNextItem(async () => { const t = await songs(); if (t) playNext(t); }, true),
    [qEndLabel(true), async () => { const t = await songs(); if (t) addToQueue(t); }],
    !S.offline && window.ppeParty && ["Start a Party…", () => window.ppeParty.open({ kind: "playlist", id: String(id), title: p.title })],
    job ? ["Stop Download", () => Offline.cancel(dlId)]
      : !stored ? !S.offline && Offline.can && ["Download", async () => { const e = await entry(); if (e) toggleDownload(e); }]
      : !S.offline && Offline.can && ["Update Download", async () => {
          const e = await entry(); if (!e) return;
          if (dlState(e.id, e.tracks).stale) toggleDownload(e); else toast("The download is up to date");
        }],
    !job && stored && ["Remove Download", () => removeDownload({ id: dlId, title: p.title })],
    !S.offline && inEditor(id) && [p.smart || p.readOnly ? "Open in Edit Mode" : "Edit This Playlist", edit],
    [isPinned(id) ? "Unpin" : "Pin to Top", () => togglePin(String(id))],             // (offline: kept for later)
    !S.offline && !p.shared && S.playlists.some((x) => String(x.id) === String(id)) && ["Share…", () => sharePlaylist(p)],
    !S.offline && p.shared && ["Remove From My Playlists…", () => leaveShared(p)],
    !S.offline && !p.smart && !p.shared && ["Delete Playlist…", del],          // (only its owner deletes it)
  ]);
}
// ---- sharing a playlist with other people who use StormAmp (2026-11-10; app.py /api/shares): each
// to listen to, or to change its songs too. It stays theirs: its name, poster and deleting it too
// (deleting it: theirs alone, even with full rights; the others can take it off their own list).
const people = (n) => `${n} ${n === 1 ? "person" : "people"}`;
// (in the Editor: their own, and those shared with them with full rights; the rest aren't there at all)
const inEditor = (id) => { const p = S.playlists.find((x) => String(x.id) === String(id)); return !p?.shared || p.shared.mode === "full"; };
const SHARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 13.2l7.6 4.6M15.8 6.2l-7.6 4.6"/></svg>';
const SHARE_SVG = `<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 13.2l7.6 4.6M15.8 6.2l-7.6 4.6"/></svg>`;
async function sharePlaylist(p) {
  let d;
  try { d = await api(`/api/shares?playlistId=${encodeURIComponent(p.id)}`); }
  catch (e) { return toast("Couldn't load who it's shared with: " + e.message, 6000); }
  if (!d.people.length) return dialog("Share Playlist", `<p>Nobody else uses StormAmp yet. Once someone has signed in with Plex, you can share it with them here.</p>`, { ok: "", cancel: "Close" });
  const opt = (v, l, cur) => `<option value="${v}" ${cur === v ? "selected" : ""}>${l}</option>`;
  const rows = d.people.map((x) => `<div class="set-row"><span class="set-text"><b>${esc(x.name)}</b></span>
    <select data-person="${esc(x.id)}" aria-label="${esc(x.name)}">${opt("", "Not shared", d.with[x.id] || "")}${opt("read", "Can listen", d.with[x.id])}${d.smart ? "" : opt("edit", "Can listen and edit songs", d.with[x.id])}${opt("full", "Full rights", d.with[x.id])}</select></div>`).join("");
  const body = await dialog(`Share “${p.title}”`, `<p class="muted small">It stays yours. ${d.smart ? "" : "<b>Edit songs</b>: they can add and remove songs from the playlist's page. "}<b>Full rights</b>: they can also open it in the Editor, rename it, and change its description and poster. Only you can delete it, and only you choose who it's shared with; they can take it off their own playlists. Changes are backed up to your backups folder first.</p>
    <div class="set-card">${rows}</div>`, { ok: "Save" });
  if (!body) return;
  const want = {};
  for (const s of body.querySelectorAll("select[data-person]")) if (s.value) want[s.dataset.person] = s.value;
  try {
    const r = await api("/api/shares", { playlistId: String(p.id), with: want });
    const n = Object.keys(r.with).length;
    toast(n ? `“${p.title}” is shared with ${people(n)}` : `“${p.title}” isn't shared any more`);
    await loadPlaylists();
  } catch (e) { toast("Couldn't share it: " + e.message, 6000); }
}
async function leaveShared(p) {
  const ok = await dialog("Remove Shared Playlist?", `<p>Take <strong>${esc(p.title)}</strong> off your playlists? It stays ${esc(p.shared.from)}'s; they can share it with you again.</p>`, { ok: "Remove" });
  if (!ok) return;
  try {
    await api("/api/shares/leave", { playlistId: String(p.id) });
    if (S.pv?.pid === String(p.id) || S.ed?.pid === String(p.id)) { S.pv = null; S.ed = null; setView("viewEmpty"); }
    await loadPlaylists();
    toast("Removed from your playlists");
  } catch (e) { toast("Couldn't remove it: " + e.message, 6000); }
}
$("#btnNew").onclick = async () => {
  if (!(await confirmLeave())) return;
  openEditor({ pid: null, title: "New playlist", items: [], smart: false });
  $("#edTitle").select();
};
$("#btnImport").onclick = async () => { if (await confirmLeave()) openImport(); };

async function confirmLeave() {
  if (!S.ed || !isDirty()) return true;
  return !!(await dialog("Discard Changes?", `<p>“${esc(S.ed.title)}” has changes that haven't been applied to Plex.</p>`, { ok: "Discard", cancel: "Keep Editing" }));
}
window.addEventListener("beforeunload", (e) => { if (S.ed && isDirty() && !W.gone) { e.preventDefault(); e.returnValue = ""; } });

// ---------------------------------------------------------------- playlist view (player mode)
// Sorting here changes what you see and the order it plays in; Find only finds (the whole
// playlist still plays). Neither changes the playlist. Offline, it's the downloaded copy
// and only downloaded tracks play.
let openSeq = 0;                                   // (the latest playlist asked for: openView, openExt, openPlaylist)
async function openView(id, fresh = false) {
  addToEnd();                                      // (adding songs: done)
  const seq = ++openSeq;
  // (a playlist's id, or a download's own: "pl-…", or a downloaded album "al-…" or the songs)
  const stored = Offline.list(String(id).startsWith("pl-") ? id : "pl-" + id) || Offline.list(String(id));
  if (S.offline) return stored ? showView(fromStored(stored)) : openKept(id);
  // Opened before on this device: shown at once from the copy kept then (all its tracks), and
  // brought up to date when the server answers, if it's changed. (A big playlist is a lot to
  // fetch on mobile data: before, nothing showed until it had all come.)
  const k = fresh || String(id).startsWith("pl-") ? null : await Offline.kept(String(id)).catch(() => null);
  if (seq !== openSeq) return;                      // (another's been asked for since)
  let early = null;
  if (k?.tracks?.length) {
    showView({ pid: String(id), dlId: "pl-" + id, kind: "playlist", title: k.title, smart: k.smart,
      thumb: k.thumb, summary: k.summary, tracks: k.tracks });
    early = S.pv;
  }
  const slow = early ? 0 : setTimeout(() => toast("Loading playlist…", 120000), 600);
  try {
    const d = await api(`/api/playlists/${id}`);
    clearTimeout(slow);
    if (seq !== openSeq) return;
    if (!early) $("#toast").hidden = true;
    const tracks = d.items.map(stripItem);
    const v = { pid: String(id), dlId: "pl-" + id, kind: "playlist", title: d.playlist.title, smart: d.playlist.smart,
      readOnly: !!d.playlist.readOnly, shared: d.playlist.shared || null, thumb: d.playlist.thumb, summary: d.playlist.summary, tracks,
      waiting: d.waiting || [] };
    plSharedNow(id, v);
    if (!early) showView(v);
    else if (S.pv === early) pvUpToDate(v);                // (still open: not if they've moved on)
    Offline.keep(String(id), d.playlist.title, d.playlist.smart, tracks,   // for when there's no connection
      { thumb: d.playlist.thumb, summary: d.playlist.summary });           // (and next time it's opened)
  } catch (e) {
    clearTimeout(slow);
    if (seq !== openSeq) return;
    if (early) {                                          // (the copy from last time stays up)
      // (a refresh coming back to it, and the server says it's gone: not left up - the start page, navRestore)
      if (nav.quiet && e.status) { if (S.pv === early) S.pv = null; return; }
      if (S.pv === early) toast(e.status ? "Couldn't update the playlist: " + e.message : "Can't reach the server: showing the playlist as it was last time", 6000);
      return;
    }
    if (!e.status && stored) { toast("Can't reach the server: showing the downloaded copy"); return showView(fromStored(stored)); }
    if (!e.status && (await Offline.kept(String(id)))) { toast("Can't reach the server: showing the downloaded tracks"); return openKept(id); }
    navSay("Couldn't open playlist: " + e.message);
  }
}
// What the server says now of how it's shared (its owner may have changed it since the list was
// loaded): the list's entry follows, so Add to Playlist, the ⋮ menu and the Editor go by it too
function plSharedNow(id, v) {
  const p = (S.playlists || []).find((x) => String(x.id) === String(id));
  if (!p || (!p.shared && !v.shared)) return;
  if (!!p.readOnly === v.readOnly && JSON.stringify(p.shared || null) === JSON.stringify(v.shared)) return;
  if (v.shared) p.shared = v.shared; else delete p.shared;
  p.readOnly = v.readOnly;
  renderPlaylists();
}
// Back on screen after a while away: the playlists listed again, quietly (one shared since, or its
// rights changed, shows without reloading)
document.addEventListener("visibilitychange", () => {
  if (document.hidden || S.offline || !S.playlistsAt || Date.now() - S.playlistsAt < 120000) return;
  S.playlistsAt = Date.now();
  loadPlaylists().catch(() => {});
});
// The server's answer for the playlist on show from the copy kept last time: drawn again only
// if something's different (its tracks, their plays and ratings, its name, poster or blurb),
// keeping the sort and the filter.
function pvUpToDate(v) {
  const p = S.pv;
  const same = p.title === v.title && p.smart === v.smart && p.thumb === v.thumb && p.summary === v.summary &&
    !!p.readOnly === v.readOnly && JSON.stringify(p.shared || null) === JSON.stringify(v.shared) &&
    JSON.stringify(p.tracks) === JSON.stringify(v.tracks) && JSON.stringify(p.waiting || []) === JSON.stringify(v.waiting || []);
  if (same) {                                       // (the kept copy's songs stay: given the entries' own ids, ITEM_ID)
    if (typeof ITEM_ID !== "undefined") v.tracks.forEach((t, i) => { const id = ITEM_ID.get(t); if (id && p.tracks[i]) ITEM_ID.set(p.tracks[i], id); });
    return;
  }
  Object.assign(p, { title: v.title, smart: v.smart, readOnly: v.readOnly, shared: v.shared, thumb: v.thumb, summary: v.summary, tracks: v.tracks,
    waiting: v.waiting || [] });
  renderPlaylists();
  renderPv();
}
// With no connection: a playlist as last opened with one, with only its downloaded tracks.
async function openKept(id) {
  const k = await Offline.kept(String(id));
  if (!k) return toast("This playlist's tracks weren't kept on this device: open it once with a connection first", 7000);
  showView({ pid: String(id), dlId: null, kind: "playlist", title: k.title, smart: k.smart, summary: k.summary, tracks: k.tracks.filter((t) => Offline.has(t.ratingKey)) });
}
// A playlist made on a service: songs that are in the library play as usual; the rest show
// greyed out with a link to them there.
async function openExt(svc, id) {
  const name = SVC[svc].name;
  if (noServer()) return navSay(`${name} playlists need a connection: they're read from ${name} each time`, 6000);
  addToEnd();                                      // (adding songs: done)
  const seq = ++openSeq;
  const slow = setTimeout(() => toast(`Reading the playlist from ${name}… (a long one takes a while the first time)`, 180000), 600);
  try {
    const d = await api(`/api/${svc}/lists/${encodeURIComponent(id)}`);
    clearTimeout(slow);
    if (seq !== openSeq) return;
    $("#toast").hidden = true;
    showView({ pid: null, dlId: null, kind: "ext", svc, extId: d.playlist.id, title: d.playlist.name, smart: false,
      art: extImg(svc, d.playlist.image), summary: d.playlist.description, tracks: d.tracks, copyOf: d.playlist.copyOf });
    tdrStart();                                     // (Tidal: how its songs stand in Tidarr)
  } catch (e) { clearTimeout(slow); if (seq === openSeq) navSay(`Couldn't open the ${name} playlist: ` + e.message, 8000); }
}
const fromStored = (l) => ({ pid: l.kind === "playlist" ? l.ref : null, dlId: l.id, kind: l.kind, title: l.title, smart: false, tracks: l.tracks,
  thumb: l.thumb, summary: l.summary });
function showView(v) {
  if (v.kind === "playlist" && v.pid) v = { ...v, tracks: Later.view(v.pid, v.tracks) };   // (changes made offline, still to make)
  S.pv = { ...v, sort: "", desc: false, rows: [] };
  $("#pvBlurb").classList.remove("open");
  $("#pvSort").value = ""; $("#pvFilter").value = "";
  setView("viewPlaylist");
  renderPlaylists();
  renderPv();
  navRecord();
}
const pvSorters = {
  plays: (a, b) => (b.plays || 0) - (a.plays || 0) || sorters.artist(a, b),
  lastPlayed: (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0),
  rating: (a, b) => (b.rating || 0) - (a.rating || 0) || sorters.artist(a, b),
};
function pvRows(find = true) {
  const v = S.pv;
  let rows = v.tracks.map((t, i) => ({ t, n: i + 1 }));
  const m = find ? TF.matcher($("#pvFilter").value) : null;
  if (mvOnly()) rows = rows.filter((r) => mvHas(r.t));     // (Only Songs With Videos: what plays too, unlike Find)
  if (m) rows = rows.filter((r) => m.hay(TF.hayOf(r.t, [r.t.title, r.t.artist, r.t.album])));
  if (v.sort) { const f = pvSorters[v.sort] || sorters[v.sort]; rows = rows.slice().sort((a, b) => f(a.t, b.t)); }
  if (v.desc) rows = rows.slice().reverse();
  return rows;
}
// Music on the device itself (local.js): "this phone" in the Android app, "this PC" in the Windows one (2026-11-13)
const lmWords = (s) => !window.StormAmpPC ? s : String(s)
  .replace(/\b(this|the) phone's\b/g, "$1 PC's").replace(/\b(this|the) phone\b/g, "$1 PC").replace(/\bThis Phone\b/g, "This PC")
  .replace(/\bPhone Playlist/g, "PC Playlist").replace(/\bphone playlist/g, "PC playlist").replace(/\bphone songs\b/g, "PC songs")
  .replace(/\bphone song\b/g, "PC song").replace(/\bon the phone\b/g, "on the PC");
const playable = (t) => !t.extOnly && (!S.offline || Offline.has(t.ratingKey) || !!t.local || (S.plexOff && (isBook(t) || isTidal(t))));   // (a phone song: on the phone)
// in the open playlist: a Tidal playlist's songs can play from Tidal too (tidal.js pvSong)
const pvPlayable = (t) => (S.pv?.kind === "ext" && pvSongPlayable(t)) || playable(t);
const pvKey = (t) => (S.pv?.kind === "ext" ? pvSong(t) : t).ratingKey;
// a row's play button; data-alt is its other version, so the row shows as playing either way
function pvBtn(t) {
  if (S.pv?.kind !== "ext" || !pvSongPlayable(t)) return playBtn(pvKey(t));
  const alt = isTidal(pvSong(t)) ? (t.extOnly ? "" : t.ratingKey) : pvSong(t, true).ratingKey;
  return playBtn(pvKey(t)).replace("<button ", `<button data-alt="${esc(alt)}" `);
}
// a YouTube Music playlist's song that isn't in the library: ▶ plays it on YouTube Music
// (in the YouTube Music app on a phone, if it's installed)
const ytmPlay = (v, t) => (v.kind === "ext" && v.svc === "ytm" && !t.unavailable && t.ext
  ? `<a class="yt-play" href="${esc(SVC.ytm.track(t.ext))}" target="_blank" rel="noopener" title="Play on YouTube Music" aria-label="Play on YouTube Music">` +
    `<svg class="glyph" viewBox="0 0 24 24"><path d="M7 4.5v15l12.5-7.5z"/></svg></a>` : "");
const openYtm = (id) => window.open(SVC.ytm.track(id), "_blank", "noopener");
const pvTag = (t) => (S.pv?.kind === "ext" && isTidal(pvSong(t)) ? `<span class="src-tag tidal" title="Plays from Tidal">Tidal</span>` : "");
// (.ar-hid: some of its buttons may be hidden, so style.css can't count them)
const arOdd = (id) => $(id).classList.toggle("ar-odd", document.querySelectorAll(`${id} > button:not([hidden]):not(.hide-m), ${id} > span > :is(button, a)`).length % 2 === 1);
function renderPv() {
  const v = S.pv; if (!v) return;
  const rows = (v.rows = pvRows()), mvs = mvOnly() ? v.tracks.filter(mvHas) : null;
  mvOnlyShow();
  const total = v.tracks.reduce((a, t) => a + (t.duration || 0), 0);
  $("#pvTitle").textContent = v.title;
  $("#pvMeta").textContent = `${v.shared ? `Shared by ${v.shared.from} · ` : ""}${v.kind === "album" ? "Album · " : v.smart ? "Smart playlist · " : v.kind === "ext" ? (v.copyOf ? `${SVC[v.svc].name} copy · ` : `On ${SVC[v.svc].name} · `) : ""}${plural(v.tracks.length, "track")} · ${fmtLong(total)}` +
    (S.offline ? ` · offline, ${v.tracks.filter(playable).length} downloaded` : "") +
    (v.kind === "ext" ? ` · ${v.tracks.filter(playable).length.toLocaleString()} in your library` : "") + (mvs ? ` · ${mvs.length.toLocaleString()} with videos` : "");
  const poster = v.art || posterSrc({ id: v.pid, thumb: v.thumb }, 240);
  if (poster) { $("#pvArt").src = poster; $("#pvArt").style.visibility = "visible"; }
  else setArt($("#pvArt"), v.tracks.find((t) => t.albumKey), 240);   // no poster (or offline): the first cover
  if (!poster && S.offline && v.kind === "playlist" && v.pid)          // (offline: its poster, if the download kept it)
    Offline.artUrl("pl-" + v.pid).then((u) => { if (u && S.pv === v) { $("#pvArt").src = u; $("#pvArt").style.visibility = "visible"; } }).catch(() => {});
  $("#pvBlurb").textContent = v.summary || "";
  $("#pvBlurb").hidden = !v.summary;
  $("#pvEdit").hidden = S.offline || !v.pid;
  pinBtn("#pvPin", v.pid || (v.extId ? `${v.svc}:${v.extId}` : ""));
  favRender();
  if (v.pid || v.extId) S.lastView = { pid: v.pid, svc: v.svc, extId: v.extId };   // (for the Playlists tab)
  $("#pvPlex").innerHTML = v.pid ? plexLink(plexPlaylistUrl(v.pid)).replace("⇱ Plex", "Open In Plex Web ↗") : v.extId
    ? `<a class="ext-btn" href="${esc(SVC[v.svc].playlist(v.extId))}" target="_blank" rel="noopener" title="${v.svc === "ytm" ? "Play it on" : "Open it in"} ${SVC[v.svc].name}">Open ${v.svc === "ytm" ? "In" : "On"} ${SVC[v.svc].name} ↗</a>` : "";
  $("#pvExt").innerHTML = v.extId ? tdrHead() : "";
  $("#pvShare").hidden = S.offline || v.kind !== "playlist" || !v.pid || !!v.shared || !S.playlists.some((p) => String(p.id) === v.pid && !p.shared);
  if (!$("#pvEdit").hidden && v.shared && v.shared.mode !== "full") $("#pvEdit").hidden = true;
  $("#pvEdit").title = v.smart ? "Edit Mode (a smart playlist can't be changed)" : v.readOnly ? "Edit Mode (it's shared with you to listen to)" : "Edit Mode: reorder, find duplicates and more";
  $("#pvAdd").hidden = !pvEditable();
  // (two to a row on a phone, an odd one out given the first row, as arHead's: style.css .ar-odd)
  arOdd("#pvActs");
  $("#pvPlay").disabled = $("#pvShuffle").disabled = $("#pvQueue").disabled = !(mvs || v.tracks).some(pvPlayable);  // whole playlist, found or not
  $("#pvDir").textContent = v.desc ? "↑ Reversed" : "↓ Reverse";
  $("#pvDir").classList.toggle("on", v.desc);
  renderPvDownload();
  pvShufRender();
  renderPvWaiting();
  const plain = !v.sort && !v.desc;
  const sv = SVC[v.svc];
  // (how many digits the longest number has: the phone layout makes its column that wide, style.css)
  $("#pvTbl").style.setProperty("--pv-dig", String(plain ? rows.reduce((m, r) => Math.max(m, r.n || 0), 0) : rows.length).length);
  $("#pvBody").innerHTML = rows.map((r, k) => r.t.extOnly
    ? `<tr data-k="${k}" class="${pvPlayable(r.t) ? "ext-play" : ytmPlay(v, r.t) ? "ext-yt" : "unavail"}" title="${r.t.unavailable ? `No longer on ${sv.name}` : pvPlayable(r.t) ? `Not in your library: plays from ${sv.name}` : `Not in your library: ${v.svc === "ytm" ? "plays" : "open it"} on ${sv.name}`}">` +
      `<td class="c-num"><span class="pos">${plain ? r.n : k + 1}</span>${pvPlayable(r.t) ? pvBtn(r.t) : ytmPlay(v, r.t)}</td><td class="c-art">${listArt(r.t, v.svc)}</td>` +
      `<td class="c-title">${r.t.unavailable ? `<span class="muted">(no longer on ${sv.name})</span>` : pvTag(r.t) + esc(r.t.title)}${tdrNote(r.t)}</td>` +
      `<td class="c-artist">${esc(r.t.artist)}<span class="m-album"> · ${esc(r.t.album)}</span></td><td class="c-album">${esc(r.t.album)}</td>` +
      `<td class="c-plays"></td><td class="c-dur">${fmtDur(r.t.duration)}</td><td class="c-more">${r.t.unavailable ? ""
        : v.svc === "ytm" ? `<a class="find-link" href="${esc(sv.track(r.t.ext))}" target="_blank" rel="noopener" title="Play on YouTube Music" style="white-space:nowrap">YT ↗</a>`
        : `${tdrBtn(r.t)}<a class="find-link" href="${esc(sv.track(r.t.ext))}" target="_blank" rel="noopener" title="Open on ${sv.name}" aria-label="Open on ${sv.name}">↗</a>`}</td></tr>`
    : `<tr data-k="${k}" class="${playable(r.t) ? "" : "unavail"}" title="${playable(r.t) ? "" : "Not downloaded"}">` +
    `<td class="c-num"><span class="pos">${plain ? r.n : k + 1}</span>${pvBtn(r.t)}</td><td class="c-art">${listArt(r.t)}</td>` +
    `<td class="c-title">${mvTag(r.t)}${pvTag(r.t)}${goLink("track", r.t.title)}${Offline.has(r.t.ratingKey) ? `<span class="dl-mark" title="Downloaded">↓</span>` : ""}</td>` +
    `<td class="c-artist">${goLink("artist", r.t.artist)}<span class="m-album"> · ${goLink("album", r.t.album)}</span></td><td class="c-album">${goLink("album", r.t.album)}</td>` +
    `<td class="c-plays">${r.t.plays || ""}</td><td class="c-dur">${fmtDur(r.t.duration)}</td><td class="c-more">${moreBtn(r.t.ratingKey)}</td></tr>`).join("") ||
    `<tr><td></td><td></td><td colspan="6" class="muted">${mvs && !mvs.length && v.tracks.length ? "None of these songs has a music video." : v.tracks.length ? "Nothing matches." : "This playlist is empty."}</td></tr>`;
  markPlaying();
}
// Tidal songs added to this playlist that aren't in the library yet (2026-11-28, tidalwait.py): Tidarr is
// downloading them, and each goes in at its place once Plex has it. Shown above the songs, never among them:
// they aren't in the Plex playlist yet, so nothing that reads it (the syncs, the TV, a share) sees them.
function renderPvWaiting() {
  const v = S.pv, box = $("#pvWaiting");
  const w = v?.kind === "playlist" && v.pid ? v.waiting || [] : [];
  box.hidden = !w.length;
  clearTimeout(renderPvWaiting.t);
  if (!w.length) { box.innerHTML = ""; return; }
  const named = (rk) => v.tracks.find((t) => String(t.ratingKey) === String(rk))?.title;
  const where = (x) => {
    const a = String(x.after ?? "");
    if (!a) return "at the start";
    const n = a.startsWith("t:") ? w.find((y) => y.tid === a.slice(2))?.title : named(a);
    return n ? `after “${esc(n)}”` : `as song ${(x.index ?? 0) + 1}`;
  };
  const can = !S.offline && !v.readOnly && !v.smart;
  const tag = (x) => String(x.tid || "").startsWith("y:") ? `<span class="src-tag ytm in-row">YT Music</span>` : `<span class="src-tag tidal in-row">Tidal</span>`;
  box.innerHTML = `<h4>Waiting for Download (${w.length})</h4><p class="muted small">Songs from Tidal or YouTube Music added to this playlist. Each goes in ` +
    `at its place once it's downloaded and Plex has it, usually within a few minutes.</p><ul>` +
    w.map((x) => `<li${x.late ? ` class="late"` : ""}>${tag(x)}<span class="pw-t">${esc(x.title)}` +
      `<span class="muted small"> · ${esc(x.artist)} · ${x.late ? "Hasn't come in yet" : x.error ? esc(x.error) : "Downloading"} · goes ${where(x)}</span></span>` +
      (can ? `<button class="ghost small" data-pw-remove="${esc(x.id)}" title="Don't put it in this playlist">Remove</button>` : "") + `</li>`).join("") + `</ul>`;
  // (looked at again each minute while it's on show: once one's in, the playlist is read again)
  renderPvWaiting.t = setTimeout(async () => {
    if (S.pv !== v || document.hidden || S.offline) return;
    const d = await api(`/api/playlists/${v.pid}`).catch(() => null);
    if (d && S.pv === v && (JSON.stringify(d.waiting || []) !== JSON.stringify(v.waiting) || d.items.length !== v.tracks.length)) {
      pvReload().catch(() => { if (S.pv === v) renderPvWaiting(); });   // (in place: Find, sort, scroll and ticks kept)
    }
    else if (S.pv === v) renderPvWaiting();
  }, 60000);
}
$("#pvWaiting").onclick = async (ev) => {
  const b = ev.target.closest("[data-pw-remove]"); if (!b || !S.pv?.pid) return;
  const v = S.pv;
  b.disabled = true;
  try {
    const r = await api(`/api/playlists/${v.pid}/tidal/remove`, { id: b.dataset.pwRemove });
    v.waiting = r.waiting || [];
    toast("Taken off the waiting list. If it's already downloading, it still comes into your library");
  } catch (e) { toast("Couldn't remove it: " + e.message, 6000); }
  if (S.pv === v) renderPvWaiting();
};
$("#pvBlurb").onclick = () => $("#pvBlurb").classList.toggle("open");  // long ones are cut to a few lines
$("#pvSort").onchange = () => { S.pv.sort = $("#pvSort").value; S.pv.desc = false; renderPv(); };
$("#pvDir").onclick = () => { S.pv.desc = !S.pv.desc; renderPv(); };
// (audit 2026-11-27, M18: every key rebuilt every row, 5,000 of them for a 5,000-song playlist. A long list now
// waits for a pause in the typing; a short one still answers each key)
function typed(rows, f) {
  clearTimeout(typed.t);
  if (rows <= 500) return f();
  typed.t = setTimeout(f, 180);
}
$("#pvFilter").oninput = () => typed(S.pv?.tracks.length || 0, renderPv);
document.querySelector("#pvTbl thead").onclick = (ev) => {
  const th = ev.target.closest("th[data-sort]"); if (!th) return;
  const k = th.dataset.sort;
  if (S.pv.sort === k) S.pv.desc = !S.pv.desc; else { S.pv.sort = k; S.pv.desc = false; }
  $("#pvSort").value = k;
  renderPv();
};
// play from row k of what's shown. Like Spotify, Find in playlist only finds the track:
// the whole playlist (in the order shown) plays from there. Offline: only downloaded tracks.
// `other`: that row plays its other version (Tidal's instead of the library's, or back)
function pvPlayFrom(k, shuffle, other) {
  const rows = pvRows(false).filter((r) => pvPlayable(r.t));
  if (!rows.length) return toast("None of these tracks are downloaded");
  if (k != null && !pvPlayable(S.pv.rows[k].t)) return toast(`That song isn't in your library: its link opens it on ${SVC[S.pv.svc].name}`);
  let i = k == null ? 0 : rows.findIndex((r) => r.n === S.pv.rows[k].n);
  if (i < 0) return toast("That track isn't downloaded");
  const song = (r) => {
    if (S.pv.kind !== "ext") return r.t;
    if (other && r.n === S.pv.rows[k].n) return isTidal(pvSong(r.t)) ? r.t : pvSong(r.t, true);
    return pvSong(r.t);
  };
  if (shuffle && k == null) {                     // (Shuffle: in the playlist's own order, then its Shuffle Settings)
    const inOrder = rows.slice().sort((a, b) => a.n - b.n).map(song);
    playPlaylistShuffled(pvShufId(), inOrder, S.pv.title);
    return mvOnlyPlayed();
  }
  if (shuffle != null) { setShuffle(shuffle); if (shuffle) i = Math.floor(Math.random() * rows.length); }
  playQueue(rows.map(song), i, S.pv.title, { song: k != null && shuffle == null, shuf: pvShufId() });
  mvOnlyPlayed();
}
$("#pvPlay").onclick = () => pvPlayFrom(null, false);
$("#pvShuffle").onclick = () => pvPlayFrom(null, true);
$("#pvQueue").onclick = (ev) => {   // in the order shown, like Play (only downloaded ones offline)
  const tracks = pvRows(false).map((r) => r.t).filter(pvPlayable).map((t) => (S.pv.kind === "ext" ? pvSong(t) : t));
  if (!tracks.length) return toast("None of these tracks are downloaded");
  queueMenu(ev.currentTarget, tracks);
};
$("#pvEdit").onclick = () => setEditMode(true);   // (this playlist, in Edit Mode)
$("#pvShare").onclick = () => { const p = S.playlists.find((x) => String(x.id) === S.pv?.pid); if (p) sharePlaylist(p); };

// ---- quick edits in Player mode: add songs, remove one (anything more is the editor's). Each is
// the same checked write as Apply (a backup first, then a read-back), made to the playlist as
// Plex has it right then, so changes made elsewhere meanwhile aren't lost.
const pvEditable = () => S.app === "play" && !S.offline && S.pv?.kind === "playlist" && !!S.pv.pid && !S.pv.smart && !S.pv.readOnly;
// (a Plex playlist as last listed: online, or kept on the device for offline)
const plInfo = (pid) => (S.playlists || []).find((p) => String(p.id) === String(pid)) || Offline.keptLists().find((p) => String(p.id) === String(pid)) || null;
// may a song be taken out of the open playlist? Offline too (made once StormAmp's back), if it's known as one
// that can be changed
const pvRemovable = () => {
  if (!S.offline) return pvEditable();
  const p = S.pv?.kind === "playlist" && S.pv.pid ? plInfo(S.pv.pid) : null;
  return !!p && !p.smart && !p.readOnly && !S.pv.smart && !S.pv.readOnly;
};
// change(items): the new list ({itemId, ratingKey} kept, {ratingKey} added), or null for no change
async function pvChange(pid, change) {
  const d = await api(`/api/playlists/${pid}`);
  const desired = change(d.items.map((t) => ({ itemId: t.itemId, ratingKey: t.ratingKey })));
  if (!desired) return null;
  const r = await api("/api/apply", { playlistId: pid, title: d.playlist.title, expected: d.items.map((t) => t.itemId), removeHidden: [], desired });
  if (S.pv?.pid === String(pid)) await pvReload().catch(() => {});
  try {                                    // the list's counts (only Plex's change)
    S.playlists = await api("/api/playlists");
    Offline.keepLists(S.playlists); renderPlaylists();
  } catch { /* (the count shows right next time) */ }
  return { r, name: d.playlist.title };
}
// the open playlist drawn again, where it was on the page
function pvKeepScroll() {
  const sc = [...document.querySelectorAll("#pvWrap, #viewPlaylist, main")].map((el) => [el, el.scrollTop]);
  renderPv();
  for (const [el, y] of sc) el.scrollTop = y;
}
// the open playlist again, as it is in Plex now, where it was on the page
async function pvReload() {
  const v = S.pv;
  const d = await api(`/api/playlists/${v.pid}`);
  if (S.pv !== v) return;
  v.tracks = d.items.map(stripItem);
  if (v.kind === "playlist") v.waiting = d.waiting || [];        // (and the songs waiting for their download: renderPvWaiting)
  Offline.keep(v.pid, d.playlist.title, d.playlist.smart, v.tracks);
  const sc = [...document.querySelectorAll("#pvWrap, #viewPlaylist, main")].map((el) => [el, el.scrollTop]);
  renderPv();
  for (const [el, y] of sc) el.scrollTop = y;
}
async function pvRemove(k) {
  const v = S.pv, row = v.rows[k]; if (!row) return;
  const t = row.t, at = row.n - 1;
  if (S.offline) {                                 // (kept for later: gone from the page now)
    const i = v.tracks[at] === t ? at : v.tracks.indexOf(t);
    if (i < 0) return;
    // (how many of that song there were: sent again after a reply that never came, it can't take out the
    // playlist's other copy of the same song, audit 2026-11-20)
    const copies = v.tracks.filter((x) => String(x.ratingKey) === String(t.ratingKey)).length;
    const id = Later.op({ pid: v.pid, title: v.title, kind: "remove", rk: t.ratingKey, pos: i, copies });
    if (!id) return toast(`“${t.title}” wasn't removed from “${v.title}”: ${LATER_FULL}`, 8000);
    v.tracks.splice(i, 1);
    pvKeepScroll();
    return toast(`Removed “${t.title}” from “${v.title}”: ${LATER}`, 8000, ["Undo", () => {
      if (!Later.drop(id)) return toast("It's already been saved: add it back once you're online");
      if (S.pv === v) { v.tracks.splice(i, 0, t); pvKeepScroll(); }
      toast(`Put “${t.title}” back`);
    }]);
  }
  let pos = -1, had = 0;
  try {
    const res = await pvChange(v.pid, (items) => {
      had = items.filter((x) => x.ratingKey === t.ratingKey).length;   // (for Undo: how many copies there were)
      pos = items[at]?.ratingKey === t.ratingKey ? at : items.findIndex((x) => x.ratingKey === t.ratingKey);
      return pos < 0 ? null : items.filter((_, i) => i !== pos);
    });
    if (!res) return toast(`“${t.title}” isn't in this playlist any more`);
    if (!res.r.verified) return toast(`Removed “${t.title}”, but the read-back didn't match. Please check it in the editor.`, 8000);
    toast(`Removed “${t.title}” from “${res.name}”`, 8000, ["Undo", () => pvPutBack(v.pid, t, pos, had)]);
  } catch (e) { toast("Couldn't remove it: " + e.message, 6000); }
}
// (had: how many copies the playlist had before one was removed. With two, the one left made Undo say "already
// back" and put nothing back: audit 4 Dec)
async function pvPutBack(pid, t, pos, had = 1) {
  try {
    const res = await pvChange(pid, (items) => items.filter((x) => x.ratingKey === t.ratingKey).length >= had ? null
      : items.slice(0, pos).concat([{ ratingKey: t.ratingKey }], items.slice(pos)));
    toast(!res ? `“${t.title}” is already back` : res.r.verified ? `Put “${t.title}” back ✓` : `Put back, but the read-back didn't match. Please check it in the editor.`);
  } catch (e) { toast("Couldn't put it back: " + e.message, 6000); }
}
// + Add songs (2026-11-17; it was a dialog of search results): the library itself, every page of it,
// with its links, play buttons and ⋮ menus as ever, and a + beside each song's ⋮ that adds the song
// to the end of the playlist in Plex at once. ✓ once it's in; one added now can be tapped to take it
// out again (one that was in before can't: that's the playlist's ⋮). An album's Add to Playlist… adds
// its songs that aren't in yet. A bar says which playlist, with Done back to it; going to another
// tab or opening a playlist ends it too. One change at a time, each to the playlist as the one before
// left it (pvChange reads it again from Plex).
S.addTo = null;
$("#pvAdd").onclick = () => addToStart();
async function addToStart() {
  const v = S.pv; if (!pvEditable()) return;
  const a = { pid: String(v.pid), title: v.title, have: new Set(v.tracks.map((t) => String(t.ratingKey))),
    added: new Set(), busy: new Set(), chain: Promise.resolve() };
  const before = $("#brFilter").value;
  $("#brFilter").value = ""; tsInput.value = "";
  S.br.stack.length = 1;
  S.addTo = a;                                     // (before the library's drawn, so its songs have the +)
  if (!(await goLibrary())) { S.addTo = null; $("#brFilter").value = before; return; }
  S.addTo = a;
  addToBar();
  renderBrowse(0);
  // the search, ready to type in: the header's where it's shown, else the library's own
  setTimeout(() => { const t = $("#tsInput"); (t.offsetParent ? t : $("#brFilter")).focus(); }, 60);
}
function addToEnd() {
  if (!S.addTo) return;
  S.addTo = null;
  addToBar();
  // (the search was the adding's: gone with it, and one still waiting to run never does - left in the header's
  // box, clearing it later searched the library, which went there from the playlist)
  clearTimeout(tsTimer); clearTimeout(brTimer);
  tsInput.value = ""; $("#brFilter").value = "";
  if (document.activeElement === tsInput) tsInput.blur();
  closeTopSearch();
  S.br.stack.length = 1; S.br.stack[0].scroll = 0;
}
function addToBtn(rk) {
  const a = S.addTo; rk = String(rk ?? "");
  if (!a || !/^\d+$/.test(rk)) return "";
  const st = a.busy.has(rk) ? "busy" : a.added.has(rk) ? "new" : a.have.has(rk) ? "in" : "";
  const say = { busy: "Changing…", new: "Added: tap to take it out again", in: `Already in “${a.title}”` }[st] || `Add to “${a.title}”`;
  return `<button type="button" class="ghost addto${st ? " " + st : ""}" data-addto="${esc(rk)}" title="${esc(say)}" aria-label="${esc(say)}"${st === "busy" ? " disabled" : ""}>` +
    (st === "busy" ? "…" : st ? "✓" : "+") + `</button>`;
}
function addToPaint(rk) {
  for (const b of document.querySelectorAll(`[data-addto="${CSS.escape(String(rk))}"]`)) b.outerHTML = addToBtn(rk);
}
function addToBar() {
  const bar = $("#addToBar"), a = S.addTo;
  bar.hidden = !a;
  if (!a) return void (bar.innerHTML = "");
  bar.innerHTML = `<span class="addto-what">Adding to <b>${esc(a.title)}</b>` +
    `<span class="muted small addto-n">${a.added.size ? `${plural(a.added.size, "song")} added` : "Tap + beside a song to add it"}</span></span>` +
    `<button type="button" class="primary" data-addtodone>Done</button>`;
}
// one change to the playlist, after any still going: songs (ratingKeys) in, or out
function addToChange(rks, out) {
  const a = S.addTo; if (!a) return;
  for (const rk of rks) { a.busy.add(rk); addToPaint(rk); }
  a.chain = a.chain.then(async () => {
    const want = new Set(rks);
    let res = null, put = [];
    try {
      res = await pvChange(a.pid, (items) => {
        if (out) return items.some((x) => want.has(String(x.ratingKey))) ? items.filter((x) => !want.has(String(x.ratingKey))) : null;
        const there = new Set(items.map((x) => String(x.ratingKey)));
        put = rks.filter((rk) => !there.has(rk));     // (one in Plex already, from elsewhere: in, but not "added")
        return put.length ? items.concat(put.map((rk) => ({ ratingKey: rk }))) : null;
      });
      for (const rk of rks) {
        if (out) { a.added.delete(rk); a.have.delete(rk); } else { if (put.includes(rk)) a.added.add(rk); a.have.add(rk); }
      }
      if (res && !res.r.verified) toast(`Changed, but the read-back didn't match. Please check “${a.title}” in the editor.`, 7000);
      else if (!out && rks.length > 1) toast(`Added ${plural(put.length, "song")} to “${a.title}”`);
    } catch (e) {
      toast(`Couldn't ${out ? "take it out of" : "add to"} “${a.title}”: ${e.message}`, 7000);
    }
    for (const rk of rks) { a.busy.delete(rk); if (S.addTo === a) addToPaint(rk); }
    if (S.addTo === a) addToBar();
  });
}
function addToMany(tracks) {
  const a = S.addTo;
  const rks = [...new Set(tracks.map((t) => String(t.ratingKey)))].filter((rk) => /^\d+$/.test(rk) && !a.have.has(rk) && !a.busy.has(rk));
  if (!rks.length) return toast(`All of these are already in “${a.title}”`);
  addToChange(rks, false);
}
// (caught before the rows' own taps, so a + never plays the song or opens anything)
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-addto], [data-addtodone]");
  if (!b || !S.addTo) return;
  ev.preventDefault(); ev.stopPropagation();
  if (b.hasAttribute("data-addtodone")) {
    const pid = S.addTo.pid;
    addToEnd();
    return void openView(pid, true);
  }
  const a = S.addTo, rk = b.dataset.addto;
  if (a.busy.has(rk)) return;
  if (a.added.has(rk)) return addToChange([rk], true);
  if (a.have.has(rk)) return toast(`Already in “${a.title}”`);
  addToChange([rk], false);
}, true);
$("#pvPin").onclick = $("#edPin").onclick = (ev) => togglePin(ev.currentTarget.dataset.key);
$("#edDetails").onclick = () => editDetails(S.ed.pid);
$("#edArt").onclick = () => editDetails(S.ed.pid);
// The playlist's poster beside its name in the Editor (none for a new playlist, or when it has
// no poster yet: Plex makes the collage once it has tracks).
function renderEdArt() {
  const e = S.ed, img = $("#edArt");
  const src = e?.pid ? posterSrc({ id: e.pid, thumb: e.thumb }, 120) : "";
  if (src && img.getAttribute("src") !== src) img.src = src;
  img.hidden = !src;
}

// A playlist's poster and description ("blurb"), changed in Plex straight away (they're
// not part of the track edits, so there's nothing to Apply). A picture - a file, or one of
// the playlist's artists' pictures in Plex (2026-12-08) - is cropped to a square first
// (drag to move it, the slider, wheel or a pinch to zoom; cropFrame) and sent as a JPEG of
// at most 1000 px. Adjust Current Picture crops the poster Plex has now (or, once one's chosen,
// that one again from its original, where the crop was left); "Plex's collage" goes back to the
// one Plex makes from the playlist.
async function editDetails(pid) {
  let info;
  try { info = (await api(`/api/playlists/${pid}`)).playlist; }
  catch (e) { return toast("Couldn't open playlist: " + e.message); }
  let poster = null, collage = false, crop = null, last = null;   // (last: the picture last cropped, {url, name, view})
  let saved = null;                                                 // (Plex's answer to Save: its check)
  const urls = [];                                                  // (chosen files' object URLs, let go when it closes)
  const body = await dialog("Poster & Blurb", `<p class="muted small">For “${esc(info.title)}”. Changes go to Plex as soon as you save.</p>` +
    `<div class="pd-row" id="dPosterRow"><img id="dPoster" class="pd-poster" alt=""><div class="pd-btns">` +
    `<button type="button" id="dPick">Choose Picture…</button><input id="dFile" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden>` +
    `<button type="button" id="dAdjust" class="ghost">Adjust Current Picture</button>` +
    `<button type="button" id="dCollage" class="ghost">Use Plex's Collage</button><span id="dPosterNote" class="muted small"></span></div></div>` +
    `<div id="dArtists" class="pd-artists" hidden><div class="small muted">Or one of its artists' pictures in Plex:</div><div class="pd-arts" id="dArts"></div></div>` +
    `<div id="dCrop" class="pd-crop" hidden><div class="pd-frame" id="dFrame" tabindex="0" aria-label="The picture: drag it to move it, zoom with the slider"><img id="dCropImg" alt="" draggable="false"></div>` +
    `<div class="pd-zoom"><span class="muted small">Zoom</span><input id="dZoom" type="range" min="0.25" max="8" step="any" value="1" aria-label="Zoom"></div>` +
    `<div class="muted small">Drag to move it; zoom with the slider, the mouse wheel or two fingers.</div>` +
    `<div class="pd-cropbtns"><button type="button" id="dCropOk">Use This Crop</button><button type="button" id="dCropNo" class="ghost">Cancel Crop</button></div></div>` +
    `<label class="small" for="dBlurb">Description</label><textarea id="dBlurb" class="pd-blurb" rows="6" maxlength="10000"></textarea>`, {
    ok: "Save",
    // (sent with the window open: if Plex won't take it, the blurb and the picture stay to try again. 23 Dec 2026)
    check: async (b) => {
      if (crop) { try { poster = crop.jpeg(1000); collage = false; } catch {} }   // (Save with the crop still open: as it's shown)
      const summary = b.querySelector("#dBlurb").value.replace(/\r\n/g, "\n");
      const req = { playlistId: pid };
      if (summary !== (info.summary || "")) req.summary = summary;
      if (poster) req.poster = poster;
      else if (collage) req.collage = true;
      if (Object.keys(req).length === 1) return "";
      try { saved = await api("/api/playlists/details", req); } catch (e) { return "Couldn't save: " + e.message; }
    },
    onOpen: (b) => {
      const img = b.querySelector("#dPoster"), note = b.querySelector("#dPosterNote");
      const src = posterSrc(info, 240);
      img.src = src || ""; img.style.visibility = src ? "visible" : "hidden";
      b.querySelector("#dBlurb").value = info.summary || "";
      const showCrop = (on) => { b.querySelector("#dCrop").hidden = !on; b.querySelector("#dPosterRow").hidden = on; b.querySelector("#dArtists").hidden = on || !b.querySelector("#dArts").children.length; };
      const adjust = b.querySelector("#dAdjust");
      adjust.hidden = !src;
      const startCrop = async (url, name, view) => {
        note.textContent = "Loading the picture…";
        try {
          crop = await cropFrame(b.querySelector("#dFrame"), b.querySelector("#dCropImg"), b.querySelector("#dZoom"), url, view);
        } catch { note.textContent = ""; crop = null; return toast(`${name} couldn't be read`); }
        crop.from = { url, name };
        note.textContent = "";
        showCrop(true);
      };
      adjust.onclick = () => last ? startCrop(last.url, last.name, last.view)
        : startCrop(posterSrc(info, 1000), "The current picture");
      b.querySelector("#dCropOk").onclick = () => {
        try { poster = crop.jpeg(1000); } catch { return toast("That picture couldn't be cropped"); }
        last = { ...crop.from, view: crop.view() };
        collage = false; crop = null; adjust.hidden = false;
        img.src = "data:image/jpeg;base64," + poster; img.style.visibility = "visible";
        note.textContent = "Cropped: Save sends it to Plex";
        showCrop(false);
      };
      b.querySelector("#dCropNo").onclick = () => { crop = null; showCrop(false); };
      b.querySelector("#dPick").onclick = () => b.querySelector("#dFile").click();
      b.querySelector("#dFile").onchange = (ev) => {
        const f = ev.target.files[0]; if (!f) return;
        const url = URL.createObjectURL(f); urls.push(url);
        startCrop(url, "That picture");
        ev.target.value = "";            // (the same file again opens it again)
      };
      b.querySelector("#dCollage").onclick = () => {
        poster = null; collage = true; last = null;
        img.style.visibility = "hidden"; adjust.hidden = true;
        note.textContent = "Plex's collage of the covers";
      };
      // the playlist's artists with a picture in Plex, the most songs first (Plex's collage is drawn from these)
      if (!S.offline) api(`/api/playlists/${pid}/artists`).then((r) => {
        const arts = (r.artists || []).slice(0, 12), box = b.querySelector("#dArts");
        if (!arts.length || !box.isConnected) return;
        box.innerHTML = arts.map((a, i) => `<button type="button" class="pd-art" data-i="${i}" title="${esc(a.title)}: ${a.songs} song${a.songs === 1 ? "" : "s"}">` +
          `<img alt="" loading="lazy" decoding="async" src="/api/thumb?u=${encodeURIComponent(a.thumb)}&s=120"><span>${esc(a.title)}</span></button>`).join("");
        box.onclick = (ev) => {
          const btn = ev.target.closest(".pd-art"); if (!btn) return;
          const a = arts[+btn.dataset.i];
          startCrop(`/api/thumb?u=${encodeURIComponent(a.thumb)}&s=1000`, `${a.title}'s picture`);
        };
        if (b.querySelector("#dCrop").hidden) b.querySelector("#dArtists").hidden = false;
      }).catch(() => {});
    },
  });
  setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 0);
  if (!body || !saved) return;
  const r = saved;
  toast(r.verified ? "Saved to Plex" : "Plex took it, but reading it back didn't match: check the playlist in Plex", r.verified ? 3500 : 8000);
  const p = r.playlist;
  const pl = S.playlists.find((x) => x.id === p.id);
  if (pl) Object.assign(pl, { thumb: p.thumb, summary: p.summary });
  if (S.pv?.pid === p.id) { Object.assign(S.pv, { thumb: p.thumb, summary: p.summary }); renderPv(); }
  if (S.ed?.pid === p.id) { S.ed.thumb = p.thumb; renderEdArt(); }
  renderPlaylists();
}
// A square crop of the picture at `url` in `frame` (a square box, its <img> `pic`): dragged with a mouse, a finger or the
// arrow keys; zoomed with `zoom` (a range, 1 = the picture's short side fills the square, its min the whole picture at
// half the square's width, 2026-12-18), the wheel, a pinch or +/-. Zoomed in, it always covers the square; zoomed out
// past that, it can be moved about inside it, and a blurred, darkened copy of the whole picture fills the rest - drawn
// the same way in the square and in the JPEG, so what's saved is what's shown. `view` (from an earlier one's view()):
// start zoomed and placed as that was, else the whole short side, centred. Resolves once loaded to { jpeg(max), view() }: jpeg, the crop as base64 JPEG, at most `max` px
// (never bigger than the picture's own pixels it covers); view, { z, fx, fy } (the square's centre as a share of the picture).
function cropFrame(frame, pic, zoom, url, view) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onerror = () => reject(new Error("bad image"));
    im.onload = () => {
      const W = im.naturalWidth, H = im.naturalHeight;
      if (!W || !H) return reject(new Error("bad image"));
      let z = 1, ox = 0, oy = 0;                                   // (the picture's top left, in the frame's px)
      const F = () => frame.clientWidth || 260;
      const k = () => F() / Math.min(W, H) * z;                     // (frame px per picture px)
      const clamp = () => {
        const f = F(), s = k();
        // (bigger than the square that way: it stays covered; smaller, zoomed out: anywhere inside it)
        const fit = (o, len) => len >= f ? Math.min(0, Math.max(f - len, o)) : Math.max(0, Math.min(f - len, o));
        ox = fit(ox, W * s); oy = fit(oy, H * s);
      };
      // the fill round it, zoomed out: the whole picture covering the square, shrunk to 12 px and blown up again (a blur
      // that looks the same at any size and needs no canvas filter, which older Safari lacks), then darkened
      const tiny = document.createElement("canvas"); tiny.width = tiny.height = 12;
      { const t = tiny.getContext("2d"), c = 12 / Math.min(W, H); t.imageSmoothingQuality = "high"; t.drawImage(im, (12 - W * c) / 2, (12 - H * c) / 2, W * c, H * c); }
      const soft = document.createElement("canvas"); soft.width = soft.height = 48;
      { const t = soft.getContext("2d"); t.imageSmoothingQuality = "high"; t.drawImage(tiny, 0, 0, 48, 48); }
      const backdrop = (g, n) => {
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(soft, 0, 0, n, n);
        g.fillStyle = "rgba(0, 0, 0, 0.35)"; g.fillRect(0, 0, n, n);
      };
      let back = frame.querySelector("canvas.pd-back");
      if (!back) { back = document.createElement("canvas"); back.className = "pd-back"; frame.prepend(back); }
      const drawBack = () => { const n = Math.max(1, Math.round(F() * (window.devicePixelRatio || 1))); back.width = back.height = n; backdrop(back.getContext("2d"), n); };
      const draw = () => { clamp(); pic.style.transform = `translate(${ox}px, ${oy}px) scale(${k()})`; zoom.value = z; };
      const zoomTo = (nz, cx = F() / 2, cy = F() / 2) => {          // (keeping the point under cx, cy where it is)
        nz = Math.min(+zoom.max, Math.max(+zoom.min, nz));
        const s = k(), px = (cx - ox) / s, py = (cy - oy) / s;
        z = nz; const s2 = k(); ox = cx - px * s2; oy = cy - py * s2; draw();
      };
      pic.src = url; pic.style.width = W + "px"; pic.style.height = H + "px";
      // the slider: all the way left, the whole picture at half the square's width (its long side across half of it, so
      // a square picture can be shrunk too); 1, its short side fills the square; all the way right, 8 times that
      zoom.min = Math.min(W, H) / Math.max(W, H) / 2;
      if (view) z = Math.min(+zoom.max, Math.max(+zoom.min, +view.z || 1));
      const place = () => {                                         // (centred, or where `view` had it)
        const f = F(), s = k(), fx = view ? view.fx : 0.5, fy = view ? view.fy : 0.5;
        ox = f / 2 - fx * W * s; oy = f / 2 - fy * H * s; draw(); drawBack();
      };
      place(); requestAnimationFrame(place);                        // (again once the frame's on show: its size)
      zoom.value = z;
      zoom.oninput = () => zoomTo(+zoom.value);
      const pts = new Map(); let pinch = null;
      const pair = () => { const [a, c] = [...pts.values()]; return { d: Math.hypot(a[0] - c[0], a[1] - c[1]), mid: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2] }; };
      const at = (ev) => { const r = frame.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
      frame.onpointerdown = (ev) => {
        try { frame.setPointerCapture(ev.pointerId); } catch {} pts.set(ev.pointerId, at(ev)); pinch = pts.size === 2 ? pair() : null; ev.preventDefault();
      };
      frame.onpointermove = (ev) => {
        if (!pts.has(ev.pointerId)) return;
        const was = pts.get(ev.pointerId), now = at(ev);
        pts.set(ev.pointerId, now);
        if (pts.size === 1) { ox += now[0] - was[0]; oy += now[1] - was[1]; draw(); return; }
        if (pts.size !== 2) return;
        const now2 = pair();
        if (pinch && pinch.d > 0) { ox += now2.mid[0] - pinch.mid[0]; oy += now2.mid[1] - pinch.mid[1]; zoomTo(z * now2.d / pinch.d, now2.mid[0], now2.mid[1]); }
        pinch = now2;
      };
      frame.onpointerup = frame.onpointercancel = (ev) => { pts.delete(ev.pointerId); pinch = pts.size === 2 ? pair() : null; };
      frame.onwheel = (ev) => { ev.preventDefault(); const [x, y] = at(ev); zoomTo(z * Math.exp(-ev.deltaY * 0.0015), x, y); };
      frame.onkeydown = (ev) => {
        const step = ev.shiftKey ? 40 : 10, mv = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[ev.key];
        if (mv) { ox += mv[0]; oy += mv[1]; draw(); }
        else if (ev.key === "+" || ev.key === "=") zoomTo(z * 1.1);
        else if (ev.key === "-") zoomTo(z / 1.1);
        else return;
        ev.preventDefault();
      };
      resolve({
        jpeg(max) {
          clamp();
          const s = k(), side = F() / s;                            // (the square, in picture px)
          const out = Math.max(1, Math.round(Math.min(max, side)));
          const c = document.createElement("canvas"); c.width = c.height = out;
          const g = c.getContext("2d");
          backdrop(g, out);                                          // (round it zoomed out, and under a PNG's see-through parts)
          g.imageSmoothingQuality = "high";
          const r = out / F();                                       // (output px per frame px: the frame as shown)
          g.drawImage(im, ox * r, oy * r, W * s * r, H * s * r);
          return c.toDataURL("image/jpeg", 0.9).split(",")[1];
        },
        view() { clamp(); const f = F(), s = k(); return { z, fx: (f / 2 - ox) / (W * s), fy: (f / 2 - oy) / (H * s) }; },
      });
    };
    im.src = url;
  });
}
$("#pvBody").addEventListener("click", (ev) => {
  const tr = ev.target.closest("tr[data-k]"); if (!tr) return;
  const k = +tr.dataset.k;
  const go = ev.target.closest("a[data-go]");
  if (go) { ev.preventDefault(); return void goTo(go.dataset.go, S.pv.rows[k].t); }
  const more = ev.target.closest(".more");
  if (more) {
    // a Tidal playlist's song in the library: play this one's other version
    const t = S.pv.rows[k].t, tidalNow = S.pv.kind === "ext" && isTidal(pvSong(t));
    if (S.pv.kind === "ext" && S.pv.svc === "ytm" && t.svcId)
      return trackMenu(more, t, [["Play on YouTube Music ↗", () => openYtm(t.svcId)]]);
    return trackMenu(more, t, [...(S.pv.kind === "ext" && pvSongPlayable(t) && !t.extOnly
      ? [[tidalNow ? "Play Your Library's Copy" : "Play Tidal's Version", () => pvPlayFrom(k, null, true)]]
      : pvRemovable() ? [["Remove From This Playlist", () => pvRemove(k)]] : []), ...pvShufItems(more, t)]);
  }
  const dl = ev.target.closest(".tdr-dl");
  if (dl) return tdrMenu(dl, S.pv.rows[k].t);
  if (ev.target.closest("a")) return;            // (its own link)
  if (!pvPlayable(S.pv.rows[k].t)) {             // not in the library: its link opens it on the service
    const t = S.pv.rows[k].t;
    if (isTouch() && S.pv.kind === "ext" && S.pv.svc === "ytm" && t.ext && !t.unavailable) openYtm(t.ext);
    return;
  }
  if (ev.target.closest(".play") || isTouch()) pvPlayFrom(k);
});
$("#pvBody").addEventListener("dblclick", (ev) => {
  const tr = ev.target.closest("tr[data-k]");
  if (tr && !ev.target.closest("button, a")) { getSelection()?.removeAllRanges(); pvPlayFrom(+tr.dataset.k); }
});
// a track's title, artist and album as links to its pages in the library (plain text
// offline, and on touch screens, where a tap on the row plays it: the ⋮ menu has them there)
const goLink = (what, text) => (S.offline || isTouch() ? esc(text)
  : `<a href="#" class="go" data-go="${what}" title="${what === "track" ? "Show it on its album" : `Go to the ${what}`}">${esc(text)}</a>`);
// (`go`: how to open the page: showInLibrary, or brGo when already in the library)
// ---- share links (2026-11-10): a song's, an album's or an artist's. A StormAmp link opens its page (for people who
// use StormAmp: anyone else gets the sign-in, nothing plays for them); and the same one on Tidal, found by the server.
const shareBase = () => (S.status?.publicUrl || location.origin).replace(/\/$/, "");
async function shareLinks(kind, key, name) {
  const mine = `${shareBase()}/link/${kind}/${encodeURIComponent(key)}`, send = !!navigator.share;   // (the phone app opens /link/ itself)
  api("/api/link-preview", { kind, key: String(key) }).catch(() => {});   // (its preview in chat apps)
  const row = (id, val, copy, sendId) => `<div class="share-row"><input id="${id}" readonly value="${esc(val)}" aria-label="${esc(copy)}">` +
    `<button id="${id}C" ${val ? "" : "disabled"}>${esc(copy)}</button>${send ? `<button id="${id}S" class="ghost" ${val ? "" : "disabled"}>Send…</button>` : ""}</div>`;
  await dialog(`Share “${name}”`, `<p class="muted small">The StormAmp link opens it for people who use StormAmp (they sign in first).</p>` +
    row("shMine", mine, "Copy StormAmp Link") +
    (S.can?.tidalSearch ? row("shTidal", "", "Copy Tidal Link") + `<p id="shTidalMsg" class="muted small">Finding it on Tidal…</p>` : ""),
  { ok: "", cancel: "Close", onOpen: (b) => {
    const wire = (id) => {
      const inp = b.querySelector("#" + id), c = b.querySelector(`#${id}C`), s = b.querySelector(`#${id}S`);
      c.onclick = async () => {
        try { await navigator.clipboard.writeText(inp.value); c.textContent = "Copied ✓"; }
        catch { inp.select(); c.textContent = isTouch() ? "Copy It From the Box" : "Press Ctrl+C"; }
      };
      if (s) s.onclick = () => navigator.share({ title: name, url: inp.value }).catch(() => {});
    };
    wire("shMine");
    if (!S.can?.tidalSearch) return;
    wire("shTidal");
    api(`/api/tidal-link?kind=${kind}&key=${encodeURIComponent(key)}`).then((r) => {
      b.querySelector("#shTidal").value = r.url;
      b.querySelectorAll("#shTidalC, #shTidalS").forEach((x) => { x.disabled = false; });
      b.querySelector("#shTidalMsg").hidden = true;
    }).catch((e) => { b.querySelector("#shTidalMsg").textContent = e.message; });
  } });
}
// a StormAmp link opened (?song=, ?album=, ?artist=): kept through signing in, then its page shown
const linkOk = (kind, key) => (kind === "party" ? /^[A-Za-z0-9]{6}$/.test(String(key || ""))
  : kind === "tvsetup" ? tvCodeOk(key)              // (a TV's QR code, through the Android app: tvSetupDialog)
  : ["song", "album", "artist"].includes(kind) && /^\d+$/.test(String(key || "")));
function linkKeep() {
  const q = new URLSearchParams(location.search), k = ["song", "album", "artist", "party", "tvsetup"].find((x) => linkOk(x, q.get(x)));
  if (!k) return;
  if (q.get("inapp") === "0") { try { sessionStorage.setItem("ppe.link", k + ":" + q.get(k)); } catch {} return history.replaceState(history.state, "", location.pathname); }
  try { sessionStorage.setItem("ppe.link", k + ":" + q.get(k)); } catch {}
  history.replaceState(history.state, "", location.pathname);
  offerOpenInApp(k, q.get(k));
}
// (an Android phone's browser, not the app or a TV: a bar to open the link in the app instead; with no app
// there, the browser just comes back here. stormamp://link/... is the app's, whatever the server's address)
function offerOpenInApp(kind, key) {
  const ua = navigator.userAgent;
  if (!/Android/i.test(ua) || window.StormAmpApp || /(StormAmp|Playlists)App\//.test(ua) || /\b(TV|AFT\w*|BRAVIA|SMART-TV)\b/i.test(ua)) return;
  const back = `${location.origin}/?${kind}=${key}&inapp=0`;
  const bar = document.createElement("div");
  bar.className = "app-bar";
  bar.innerHTML = `<span>Open this in the StormAmp app?</span>` +
    `<a class="btn" href="intent://link/${kind}/${key}#Intent;scheme=stormamp;package=io.github.stormamp;S.browser_fallback_url=${encodeURIComponent(back)};end">Open in App</a>` +
    `<button class="ghost" aria-label="Close">✕</button>`;
  bar.querySelector("button").onclick = () => bar.remove();
  bar.querySelector("a").addEventListener("click", () => setTimeout(() => bar.remove(), 500));
  document.body.append(bar);
}
// (the Android app, given a link while this page is open: app/MainActivity)
window.ppeOpenLink = (kind, key) => {
  if (!linkOk(kind, key)) return;
  try { sessionStorage.setItem("ppe.link", kind + ":" + key); } catch {}
  linkOpen();
};
async function linkOpen() {
  let l = null;
  try { l = sessionStorage.getItem("ppe.link"); } catch {}
  if (!l || !S.user || S.offline) return;
  try { sessionStorage.removeItem("ppe.link"); } catch {}
  const [kind, key] = l.split(":");
  if (kind === "party") return window.ppeParty?.joinLink(key);   // (a party's link: in it as yourself)
  if (kind === "tvsetup") return tvSetupDialog(key);              // (a TV's QR code: its code filled in)
  for (let i = 0; ; i++) {                          // (the library may still be loading: a minute at most)
    try {
      const place = await api(`/api/link-place?kind=${kind}&key=${key}`);
      if (S.app !== "play") await setApp("play", true);
      return showInLibrary(place);
    } catch (e) {
      if (e.status !== 503 || i >= 30) return toast("Couldn't open the link: " + e.message, 6000);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
async function goTo(what, t, go = showInLibrary) {
  if (what !== "artist") {
    if (t.albumKey) go({ view: "album", key: t.albumKey, label: t.album, focus: what === "track" ? t.ratingKey : null });
    return;
  }
  // the album's artist, unless the track's own artist (on a compilation, say) has a page
  let a = { key: t.artistKey, title: t.albumArtist || t.artist };
  if (t.artist && t.artist.toLowerCase() !== (t.albumArtist || "").toLowerCase()) {
    try {
      const d = await api("/api/browse/search?q=" + encodeURIComponent(t.artist));
      a = d.artists.find((x) => x.title.toLowerCase() === t.artist.toLowerCase()) || a;
    } catch {}
  }
  if (a.key) go({ view: "artist", key: a.key, label: a.title });
}

// A song's "Artist · Album" in a list, each a link to its page: the library's, or Tidal's for
// a Tidal song (`tidal`: a row of Tidal's own, by its albumId and artistId). `album: false`
// for the artist alone; `touch: false` where a tap on the row plays it (plain text on touch
// screens there, as goLink). Plain text offline, or with no page to go to.
const songLinked = new Map();   // link id -> {t, tidal}
let songLinkN = 0;
function songLinks(t, { album = true, touch = true, tidal = isTidal(t) } = {}) {
  const link = songLinker(t, { touch, tidal });
  // (the Atmos tag after the names, never beside a Plex/Tidal/Phone tag that may come before them)
  return link("artist", t.artist) + (album && t.album ? " · " + link("album", t.album) : "") + (tidal ? "" : atmosTag(t, true));
}
// A library song that is Dolby Atmos (4 Dec 2026, plex.py track_from_meta: its codec), or a stereo FLAC made from
// Atmos (atmosconv.py, app.py _mark_atmos), flagged so it's easy to tell apart
const atmosTag = (t, after = false) => !t?.atmos ? "" : t.atmos === "stereo"
  ? `<span class="src-tag atmos made in-row${after ? " after" : ""}" title="Made stereo from a Dolby Atmos download (StormAmp's Atmos conversion): often much quieter than the stereo release">Atmos</span>`
  : `<span class="src-tag atmos in-row${after ? " after" : ""}" title="A Dolby Atmos file (E-AC-3/AC-4/TrueHD): most browsers and phones can't play it">Dolby Atmos</span>`;
// ---- The TV icon (4 Dec 2026, the user: "show a little tv icon in all lists for songs that have videos"): a library
// song with a music video (app.py mv_songs: the same matching as Now Playing's) gets a small TV at the end of its
// title, there only to say so. Which songs is asked once (/api/videos/songs, not a song at a time), kept on this
// device for offline, and asked again when the server says an artist's videos changed (pollStatus). A row drawn
// before it's known gets an empty placeholder, filled in when it comes (mvPaint). A phone's own songs never have
// one, and are never asked about; a Tidal or YouTube Music row goes by the library copy it found (t.lib).
const MVS = { set: null, told: null, asked: false, timer: 0 };
try { const a = JSON.parse(localStorage.getItem("ppe.mvSongs") || "null"); if (Array.isArray(a)) MVS.set = new Set(a.map(String)); } catch {}
try {
  const w = JSON.parse(localStorage.getItem("ppe.mvWhere") || "null");
  for (const k of ["albums", "artists"]) if (Array.isArray(w?.[k])) MVS[k] = new Set(w[k].map(String));
} catch {}
const MV_TV_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="7" width="19" height="13" rx="2.5"/><path d="M8 2.5l4 4.5 4-4.5"/></svg>`;
const MV_TV_SAYS = "Has A Music Video";
function mvRk(t) {
  if (!t || t.local || t.extOnly) return "";
  if (!t.lib && (isTidal(t) || isBook(t))) return "";
  const k = t.lib?.ratingKey ?? t.ratingKey;
  return k != null && /^\d+$/.test(String(k)) ? String(k) : "";
}
function mvTag(t) {
  const rk = mvRk(t);
  if (!rk) return "";
  if (!MVS.set) return `<span class="mv-tag" data-mv="${rk}" hidden></span>`;
  return MVS.set.has(rk) ? `<span class="mv-tag" data-mv="${rk}" role="img" aria-label="${MV_TV_SAYS}" title="${MV_TV_SAYS}">${MV_TV_SVG}</span>` : "";
}
// the rows already drawn, as the set now says (one that lost its video hides its TV)
function mvPaint(root = document) {
  if (!MVS.set) return;
  for (const el of root.querySelectorAll(".mv-tag[data-mv]")) {
    const on = MVS.set.has(el.dataset.mv);
    if (on && !el.firstChild) { el.innerHTML = MV_TV_SVG; el.setAttribute("role", "img"); el.setAttribute("aria-label", MV_TV_SAYS); el.title = MV_TV_SAYS; }
    el.hidden = !on;
  }
}
// (pollStatus: the server's videosChanged) asked again when it differs from the last; first time at once
function mvSongsSeen(changed) {
  const k = JSON.stringify(changed || {});
  if (MVS.asked && MVS.told === k) return;
  const first = MVS.told === null;
  MVS.told = k; MVS.asked = true;
  clearTimeout(MVS.timer);
  MVS.timer = setTimeout(mvSongsLoad, first ? 0 : 1500);
}
async function mvSongsLoad() {
  let d;
  try { d = S.offline ? null : await api("/api/videos/songs"); } catch { d = null; }
  if (!d || !Array.isArray(d.songs)) { MVS.asked = false; return; }   // (asked again with the next status)
  if (!d.ready) MVS.asked = false;                                     // (still being made: what there is so far)
  if (!d.ready && MVS.set) return;                                     // (keeps what this device had till it's done)
  const was = mvSig();
  MVS.set = new Set(d.songs.map(String));
  MVS.albums = Array.isArray(d.albums) ? new Set(d.albums.map(String)) : null;
  MVS.artists = Array.isArray(d.artists) ? new Set(d.artists.map(String)) : null;
  try {
    localStorage.setItem("ppe.mvSongs", JSON.stringify(d.songs));
    localStorage.setItem("ppe.mvWhere", JSON.stringify({ albums: d.albums || null, artists: d.artists || null }));
  } catch {}
  mvPaint();
  mvOnlyShow();
  if (S.mvOnly && was !== mvSig()) mvOnlyRedraw();
}
// ---- Only Songs With Videos (30 Dec 2026, the owner's ask: "all music lists in the plex library - search results,
// playlists, artists, albums - have a tick box to show only songs with videos, and when you press play it only plays
// those, same with the add to playlist button"). One tick for all of them (#brMvOnly over the library's pages,
// #pvMvOnly on a playlist's), so it stays on from an artist to their album; until it's unticked or the app is opened
// again, never kept (the library would look half gone next time). While it's on, whatever acts on a list acts on what's
// shown: Play, Shuffle, Queue, Add to Playlist. Playing from one turns Now Playing's video on (mvOnlyPlayed). A
// download is still the whole album or playlist: it's kept in step with it. The library's search and an artist's own
// are cut down by the server ("mv=1"), before its limits.
const MV_ONLY_VIEWS = new Set(["artists", "artist", "album", "fymix", "fyyear", "rdList"]);
const mvSig = () => JSON.stringify([MVS.set, MVS.albums, MVS.artists].map((s) => (s ? [...s] : null)));
const mvOnly = () => !!(S.mvOnly && MVS.set?.size);
const mvHas = (t) => !!MVS.set?.has(mvRk(t));
const mvBr = () => mvOnly() && !S.offline && MV_ONLY_VIEWS.has(S.br.stack[S.br.stack.length - 1].view);   // (on, for the library page showing)
const mvCut = (ts) => (mvBr() ? ts.filter(mvHas) : ts);
const mvAlbums = (as) => (mvBr() && MVS.albums ? as.filter((a) => MVS.albums.has(String(a.key))) : as);
const mvNone = `<p class="muted">None of these songs has a music video.</p>`;
function mvOnlyShow() {
  const some = !!MVS.set?.size, view = S.br.stack[S.br.stack.length - 1].view;
  $("#brMvOnly").hidden = !some || S.offline || !MV_ONLY_VIEWS.has(view);
  $("#pvMvOnly").hidden = !some;
  for (const b of document.querySelectorAll(".mv-only input")) b.checked = mvOnly();
}
function mvOnlyRedraw() {
  for (const k of [...S.br.cache.keys()]) if (/[?&]mv=1/.test(k)) S.br.cache.delete(k);
  if (S.pv) pvKeepScroll();
  if (!$("#tabBrowse").hidden) renderBrowse(brScroll());
}
document.addEventListener("change", (ev) => {
  if (!ev.target.closest?.(".mv-only")) return;
  S.mvOnly = ev.target.checked;
  mvOnlyShow();
  mvOnlyRedraw();
});
// a list was played with it on: their videos, in Now Playing (as its film button turns them on)
function mvOnlyPlayed() {
  if (mvOnly() && !S.offline && typeof MV !== "undefined" && !remoteOn()) MV.setOn(true);
}
// link(kind, text): `text` as a link to the song's "track" (on its album), "album" or
// "artist" page (plain text where there's none)
function songLinker(t, { touch = true, tidal = isTidal(t) } = {}) {
  const plain = S.offline || t?.local || (!touch && isTouch());   // (a phone song: its pages are local.js's, from its ⋮)
  if (songLinked.size > 3000) songLinked.clear();
  const id = String(++songLinkN);
  songLinked.set(id, { t, tidal });
  const has = (kind) => (tidal ? (kind === "artist" ? t.artistId : !tidal || kind === "album" ? t.albumId : null)
    : (kind === "artist" ? t.artistKey || t.albumKey : t.albumKey));
  return (kind, text) => (!text ? "" : plain || !has(kind) ? esc(text)
    : `<a href="#" class="go" data-golink="${kind}" data-sl="${id}" title="${kind === "track" ? "Show it on its album" : `Go to the ${kind}`}">${esc(text)}</a>`);
}
document.addEventListener("click", (ev) => {
  const a = ev.target.closest?.("a[data-golink]"); if (!a) return;
  ev.preventDefault(); ev.stopPropagation();       // (not the row's own click: playing it, say)
  const e = songLinked.get(a.dataset.sl); if (!e) return;
  const { t, tidal } = e, kind = a.dataset.golink;
  const inLib = !!a.closest("#brBody");             // already in the library: as its next page
  if (!inLib) closeNowPlaying?.();
  if (t.book) return goBooks({ page: "book", id: t.book });   // (an audiobook's: its page)
  if (tidal) {
    const level = kind === "album" ? { view: "tdrAlbum", key: t.albumId, label: t.album }
      : { view: "tdrArtist", key: t.artistId, label: t.artist.split(",")[0] };
    return inLib ? brGo(level) : showInLibrary(level);
  }
  goTo(kind, t, inLib ? brGo : showInLibrary);
}, true);

// ---- downloads: one button that downloads, shows progress (click to stop), updates
// the download when the playlist has changed, or removes it.
function dlState(id, tracks) {
  const job = Offline.job(id), l = Offline.list(id);
  if (job) return { job, label: job.ctrl.signal.aborted ? "Stopping…" : job.waiting ? "Waiting to download… (stop)"
    : Offline.away(job) ? `Waiting for the server… ${job.done + job.failed} of ${job.total} (stop)`
    // (its songs all here, or none to fetch: the covers and the tidying left. It said "Downloading 0 of 0…": 2026-11-11)
    : job.done + job.failed >= job.total ? "Finishing up… (stop)" : `Downloading ${job.done + job.failed} of ${job.total}… (stop)` };
  // (a web browser can't download: nothing to offer (off: its button isn't shown); what it already has is
  // "Downloaded", to remove, never out of date: offline.js `can`, 2026-11-20)
  if (!Offline.can) return l ? { stored: l, stale: false, label: "Downloaded ✓" } : { off: true, label: "" };
  if (!l) return { label: "↓ Download" };
  const missing = tracks.filter((t) => !Offline.has(t.ratingKey)).length;
  const changed = l.tracks.length !== tracks.length || l.tracks.some((t, i) => t.ratingKey !== tracks[i]?.ratingKey);
  const stale = !S.offline && (missing || changed);
  // (the same songs, some not on the device yet: a download cut short, so "Finish", not "Update")
  return { stored: l, stale, label: !stale ? "Downloaded ✓"
    : `↓ ${changed ? "Update" : "Finish"} Download${missing ? ` (${missing} to fetch)` : ""}` };
}
async function toggleDownload(entry) {
  const st = dlState(entry.id, entry.tracks);
  if (st.job) return Offline.cancel(entry.id);
  if (st.stored && !st.stale) return removeDownload(entry);
  if (S.offline || !Offline.can) return;
  if (!st.stored && !isSecureContext) toast("Downloads play here without using the network. To open the app with no connection at all, it needs an HTTPS address (see the README).", 9000);
  Offline.download(entry, PS.quality);
}
// Downloaded playlists kept up to date by themselves, each time the library's been read again
// from Plex (the server does that when the music there changes: new songs, say), as seen here,
// or since this device last looked (it was closed then). Each downloaded playlist is checked
// against Plex; one that's changed is updated as "Update download" does: new songs fetched,
// and songs no longer in it deleted unless another download (or Downloaded Songs) has them.
// A playlist that's gone from Plex keeps its download. Only once a pass got through is that
// re-read marked done on this device (ppe.dlAutoAt), so one cut short is tried again.
let dlAutoBusy = false;
async function dlAutoUpdate(s) {
  if (dlAutoBusy || S.offline || !Offline.can || !s?.loadedAt || s.loading) return;
  let done = null;
  try { done = Number(localStorage.getItem("ppe.dlAutoAt")) || null; } catch { /* (then each time) */ }
  if (done === s.loadedAt) return;
  const mine = Offline.lists().filter((l) => l.kind === "playlist" && l.ref);
  dlAutoBusy = true;
  try {
    for (const l of mine) {
      if (Offline.job(l.id)) continue;               // (being downloaded already)
      let d;
      try { d = await api(`/api/playlists/${l.ref}`); }
      catch (e) { if (e.status === 404) continue; return; }   // (gone from Plex: kept; else next time)
      const tracks = d.items.map(stripItem);
      Offline.keep(String(l.ref), d.playlist.title, d.playlist.smart, tracks, { thumb: d.playlist.thumb, summary: d.playlist.summary });
      if (!dlState(l.id, tracks).stale && (l.thumb || null) === (d.playlist.thumb || null) && (l.summary || "") === (d.playlist.summary || "")) continue;
      // (quietly: toasts are for downloads you start yourself, 2026-11-16; the button still shows it going)
      Offline.download({ id: l.id, kind: "playlist", ref: l.ref, title: d.playlist.title, tracks,
        thumb: d.playlist.thumb || null, summary: d.playlist.summary || "" }, PS.quality, { quiet: true });
    }
    try { localStorage.setItem("ppe.dlAutoAt", String(s.loadedAt)); } catch { /* (just not kept) */ }
  } finally { dlAutoBusy = false; }
}
async function removeDownload(entry) {
  if (await dialog("Remove Download?", `<p>Remove “${esc(entry.title)}” from this device? Tracks that another download also has are kept.</p>`, { ok: "Remove" })) await Offline.remove(entry.id);
}
// ⋮ menus: a song's download (kept with the other single songs, in Downloaded Songs: offline.js)
function songDlItem(t) {
  const rk = String(t?.ratingKey || "");
  if (!/^\d+$/.test(rk) || isTidal(t) || t.extOnly) return null;
  if (Offline.isSong(rk)) return ["Remove Download", () => Offline.removeSong(rk)];
  if (S.offline || !Offline.can || Offline.has(rk)) return null;   // (already on the device, in another download; or a web browser)
  return ["Download Song", () => Offline.downloadSongs([t], PS.quality)];
}
// ... and an album's (from its page, or its row in a list: its tracks fetched first)
function albumDlItem(key) {
  const id = "al-" + key;
  if (Offline.job(id)) return ["Stop Download", () => Offline.cancel(id)];
  if (Offline.list(id)) return [albumDl(key)?.stale ? "Update Download" : "Remove Download", () => albumDownload(key)];
  return S.offline || !Offline.can ? null : ["Download Album", () => albumDownload(key)];
}
async function albumDownload(key) {
  let d;
  try { d = await brGet(`/api/browse/album/${key}`); } catch (e) { return toast(e.message, 6000); }
  const a = d.album;
  return toggleDownload({ id: "al-" + a.key, kind: "album", ref: a.key, album: a.title, title: `${a.title} · ${a.artist}`, tracks: d.tracks });
}
// An artist's songs: their own releases (not Appears On), in the order their page shows them, each
// release's tracks in order; a song again on a later release (a single, on the album before it) once
async function artistTracks(key) {
  const d = await brGet(`/api/browse/artist/${key}`);
  const albums = d.sections.filter((s) => s.name !== "Appears On").flatMap((s) => s.albums);
  const each = new Array(albums.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, albums.length) }, async () => {
    while (next < albums.length) { const i = next++; each[i] = (await brGet(`/api/browse/album/${albums[i].key}`)).tracks; }
  }));
  // (the same song on two albums, a deluxe edition say, once: the same title and length within 3 s; a live
  // version or another mix of that title, its own length, kept)
  const seen = new Map(), name = (t) => (t.title || "").toLowerCase().replace(/\s+/g, " ").trim();
  return { title: d.artist.title, tracks: mvCut(each.flat()).filter((t) => {
    const n = name(t), ds = seen.get(n) || [], dur = t.duration || 0;
    if (ds.some((x) => Math.abs(x - dur) <= 3000)) return false;
    seen.set(n, ds.concat([dur])); return true;
  }) };
}
// play an artist ("ar") or an album ("al") from the start, or shuffled
async function playLib(kind, key, shuffle) {
  let title, tracks;
  try {
    if (kind === "al") { const d = await brGet(`/api/browse/album/${key}`); title = d.album.title; tracks = mvCut(d.tracks); }
    else ({ title, tracks } = await artistTracks(key));
  } catch (e) { return toast(e.message, 6000); }
  tracks = tracks.filter(playable);
  if (!tracks.length) return toast(`“${title}” has nothing to play`);
  setShuffle(shuffle);
  playQueue(tracks, shuffle ? Math.floor(Math.random() * tracks.length) : 0, title);
  if (mvBr()) mvOnlyPlayed();
}
// an artist row's ⋮ (the library's lists, in Player mode)
function artistMenu(btn, key, name) {
  const tracks = async () => { try { return (await artistTracks(key)).tracks.filter(playable); } catch (e) { toast(e.message, 6000); return null; } };
  const on = !S.offline;
  rowMenu(btn, {
    page: ["Go to Artist Page", () => brGo({ view: "artist", key, label: name })],
    play: on && (() => playLib("ar", key, false)), shuffle: on && (() => playLib("ar", key, true)),
    next: on && (async () => { const t = await tracks(); if (t?.length) playNext(t); }),
    end: on && (async () => { const t = await tracks(); if (t?.length) addToQueue(t); }),
    follow: window.folItem?.({ name, lib: key }),   // (Follow Artist: tidal.js)
  });
}
// an album row's ⋮ (the library's lists, in Player mode)
function albumMenu(btn, key, title = "", by = null) {
  const tracks = async () => { try { return mvCut((await brGet(`/api/browse/album/${key}`)).tracks); } catch (e) { toast(e.message, 6000); return null; } };
  const on = !S.offline;
  rowMenu(btn, {
    page: () => brGo({ view: "album", key, label: title }),
    songs: [S.alOpen.has(String(key)) ? "Hide Songs" : "Show Songs Here", () => alToggle(key)],
    play: on && (() => playLib("al", key, false)), shuffle: on && (() => playLib("al", key, true)),
    next: on && (async () => { const t = await tracks(); if (t) playNext(t); }),
    end: on && (async () => { const t = await tracks(); if (t) addToQueue(t); }),
    // (8 Dec: the same window as a song's and the album page's, all its songs in track order)
    addPl: [addPlLabel(), async () => { const t = await tracks(); if (t?.length) addToPlaylist(t); }],
    party: partyAlbumItem(title, tracks),
    get: albumDlItem(key),
    follow: by && window.folItem?.(by),             // (Follow Artist: tidal.js)
    edit: window.EditInfo?.albumItem(key),          // (the owner only: editinfo.js)
    remove: window.LibDel?.albumItem(key),          // (the owner only: deleted.js)
  });
}
const dlShort = (st) => st.job || st.stale ? "" : st.stored ? " dl-short dl-have" : " dl-short";
// a download button: its label, and while downloading, filling up as it goes (a bar along its foot)
function dlPaint(b, id, st) {
  const p = Offline.progress(id);
  b.classList.toggle("dl-going", p != null);
  b.style.setProperty("--dl", p ?? 0);
  if (p != null) b.setAttribute("aria-valuenow", Math.round(p * 100)); else b.removeAttribute("aria-valuenow");
  b.textContent = st.label;
  // (on a phone, Download and Downloaded are icons; an update or a download under way keeps its words: style.css "icons on a phone")
  const short = !st.job && !st.stale;
  b.classList.toggle("dl-short", short);
  b.classList.toggle("dl-have", short && !!st.stored);
}
function renderPvDownload() {
  const v = S.pv, b = $("#pvDownload");
  const st = dlState(v.dlId, v.tracks);
  dlPaint(b, v.dlId, st);
  if (!st.job && !st.stale) b.setAttribute("aria-label", st.stored ? "Downloaded: tap to remove" : "Download");
  else b.removeAttribute("aria-label");
  b.hidden = !v.dlId || !v.tracks.length || !!st.off;
  b.disabled = S.offline && !st.stored;
  b.title = st.stored && !st.stale ? "Click to remove the download" : "";
  // (out of date, the button updates it: taking it off the device is beside it)
  $("#pvDlRemove").hidden = b.hidden || !st.stored || !st.stale || !!st.job;
}
$("#pvDlRemove").onclick = () => removeDownload({ id: S.pv.dlId, title: S.pv.title });
$("#pvDownload").onclick = () => {
  const v = S.pv;
  toggleDownload({ id: v.dlId, kind: v.kind, ref: v.pid, title: v.title, tracks: v.tracks,
    ...(v.kind === "playlist" && v.pid ? { thumb: v.thumb || null, summary: v.summary || "" } : {}) });
};
let dlRender = 0;
Offline.onChange(() => {
  renderPlaylists();
  if (S.pv && !$("#viewPlaylist").hidden) {
    renderPvDownload();
    if (!Offline.job(S.pv.dlId)) { clearTimeout(dlRender); dlRender = setTimeout(renderPv, 100); }  // ↓ marks, once it's finished
  }
  const cur = S.br.stack[S.br.stack.length - 1];
  if (cur?.view === "album" && !$("#tabBrowse").hidden) { const b = $("#brBody [data-dlalbum]"); const st = albumDl(cur.key); if (b && st) dlPaint(b, "al-" + cur.key, st); }
});

// ---------------------------------------------------------------- editor
async function openPlaylist(pid, extra) {
  if (!inEditor(pid)) return navSay("It's shared with you without full rights, so it isn't in the Editor");
  // big smart playlists (All Music) take Plex a while to assemble
  addToEnd();                                      // (adding songs: done)
  const seq = ++openSeq;
  const slow = setTimeout(() => toast("Loading playlist…", 120000), 600);
  try {
    const d = await api(`/api/playlists/${pid}`);
    clearTimeout(slow);
    if (seq !== openSeq) return;
    $("#toast").hidden = true;
    openEditor({ pid, title: d.playlist.title, thumb: d.playlist.thumb, items: d.items, smart: d.playlist.smart, hidden: d.hiddenDuplicates,
      readOnly: !!d.playlist.readOnly, shared: d.playlist.shared || null, ...extra });
  } catch (e) { clearTimeout(slow); if (seq === openSeq) navSay("Couldn't open playlist: " + e.message); }
}

function openEditor({ pid, title, thumb, items, smart, hidden, readOnly, shared }) {
  const rows = items.map((t) => newRow(t, t.itemId));
  S.ed = {
    // (smart: can't be changed here, a smart playlist or one shared with them to listen to; isSmart: which)
    pid, smart: smart || !!readOnly, isSmart: smart, shared: shared || null, title, thumb, origTitle: pid ? title : null,
    startTitle: title,                             // (a new one: its name as it opened, so a name typed counts as a change)
    expected: items.map((t) => t.itemId),
    origRows: rows.slice(), rows, hidden: hidden || [], removeHidden: new Set(),
    hist: [], fut: [], sel: new Set(), anchor: null,
  };
  $("#edTitle").value = title;
  $("#rowFilter").value = "";
  setView("viewEditor");
  renderPlaylists();
  renderEditor();
  plsLoad();                                       // (its syncs, plsync.js: the section folded under its name)
  navRecord();
}

// unsaved changes: the songs and name (edDirty), or the syncs held in its Sync section (plsync.js)
function isDirty() { return edDirty() || plsDirty(); }
function edDirty() {
  const e = S.ed; if (!e) return false;
  if (!e.pid) return e.rows.length > 0 || e.title.trim() !== String(e.startTitle || "").trim();
  if (e.title.trim() !== e.origTitle || e.removeHidden.size) return true;
  if (e.rows.length !== e.origRows.length) return true;
  return e.rows.some((r, i) => r !== e.origRows[i]);
}

function diffSummary() {
  const e = S.ed;
  const keep = new Set(e.rows.filter((r) => r.itemId).map((r) => r.itemId));
  const removed = e.origRows.filter((r) => !keep.has(r.itemId));
  const added = e.rows.filter((r) => !r.itemId);
  const kept = e.rows.filter((r) => r.itemId).map((r) => r.itemId);
  const origKept = e.origRows.filter((r) => keep.has(r.itemId)).map((r) => r.itemId);
  const reordered = kept.some((id, i) => id !== origKept[i]) || (added.length && e.rows.some((r, i) => !r.itemId && i < e.rows.length - added.length));
  return { removed, added, reordered, renamed: e.pid && e.title.trim() !== e.origTitle, hidden: e.removeHidden.size };
}

function edit(fn) {
  const e = S.ed;
  e.hist.push({ rows: e.rows.slice(), title: e.title, removeHidden: new Set(e.removeHidden) });
  if (e.hist.length > 200) e.hist.shift();
  e.fut = [];
  fn(e);
  renderEditor();
}
function undo() { const e = S.ed; if (!e?.hist.length) return; e.fut.push({ rows: e.rows, title: e.title, removeHidden: e.removeHidden }); restore(e.hist.pop()); }
function redo() { const e = S.ed; if (!e?.fut.length) return; e.hist.push({ rows: e.rows, title: e.title, removeHidden: e.removeHidden }); restore(e.fut.pop()); }
function restore(s) { const e = S.ed; e.rows = s.rows; e.title = s.title; e.removeHidden = s.removeHidden; $("#edTitle").value = e.title; renderEditor(); }

function visibleRows() {
  const m = TF.matcher($("#rowFilter").value);
  if (!m) return S.ed.rows;
  return S.ed.rows.filter((r) => m.hay(TF.hayOf(r.t, [r.t.title, r.t.artist, r.t.album])));
}

function renderEditor(rowsToo = true) {
  const e = S.ed;
  const ro = e.smart;
  const total = e.rows.reduce((a, r) => a + (r.t.duration || 0), 0);
  $("#edMeta").textContent = `${plural(e.rows.length, "track")} · ${fmtLong(total)}${e.shared ? ` · shared by ${e.shared.from}${e.shared.mode === "full" ? ", full rights" : ro ? ", to listen to" : ""}` : ro ? " · smart playlist, read-only" : ""}${e.pid ? "" : " · not in Plex yet"}`;
  $("#edPlex").innerHTML = e.pid ? plexLink(plexPlaylistUrl(e.pid)).replace("⇱ Plex", "Open In Plex Web ↗") : "";
  pinBtn("#edPin", e.pid);
  const notFull = !!e.shared && e.shared.mode !== "full";
  $("#edDetails").hidden = !e.pid || notFull;          // (its name, poster and blurb: its owner's, unless full rights)
  renderEdArt();
  $("#edTitle").disabled = ro || notFull;
  for (const id of ["btnApply", "btnRevert", "btnDedupe", "btnMerge", "btnAdd", "selSort", "btnDeletePl", "btnUndo", "btnRedo"]) $("#" + id).disabled = ro;
  // (shared with them: the bin takes it off their playlists instead; only its owner deletes it)
  const bin = $("#btnDeletePl"), binLabel = e.shared ? "Remove From My Playlists…" : "Delete Playlist…";
  bin.hidden = !e.pid || (ro && !e.shared);
  bin.disabled = ro && !e.shared;
  bin.textContent = binLabel;
  $("#btnUndo").disabled = ro || !e.hist.length;
  $("#btnRedo").disabled = ro || !e.fut.length;
  const dirty = isDirty(), syncDirty = plsDirty();
  // (a read-only one can't take song changes, but its syncs can still change: a smart playlist copied out, say)
  $("#btnApply").disabled = (ro && !syncDirty) || !dirty;
  // Cancel (2026-12-18, the owner's ask): a new playlist's is always there, to throw it away; an existing one's
  // takes it back to what's saved, once there's something to take back
  $("#btnRevert").disabled = e.pid ? (ro && !syncDirty) || !dirty : false;
  $("#btnRevert").title = e.pid ? "Throw away the changes not yet applied: back to what's saved in Plex" : "Throw this new playlist away: nothing is made in Plex";
  if (dirty) {
    const d = diffSummary(); const bits = [];
    if (!e.pid) bits.push("new playlist");
    else if (edDirty()) {
      if (d.added.length) bits.push(`+${d.added.length}`);
      if (d.removed.length) bits.push(`−${d.removed.length}`);
      if (d.reordered) bits.push("reordered");
      if (d.renamed) bits.push("renamed");
      if (d.hidden) bits.push(`${d.hidden} hidden dupes`);
    }
    if (syncDirty) bits.push("sync");
    $("#edDirty").textContent = "Unsaved: " + bits.join(", ");
  }
  $("#edDirty").hidden = !dirty;
  arOdd("#edActs");
  plsRender();

  const n = $("#edNotice");
  if (e.hidden?.length && !ro) {
    n.className = "notice";
    n.innerHTML = `Plex has ${plural(e.hidden.length, "extra entry")} in this playlist that its API doesn't show (the same track added twice). ` +
      (e.removeHidden.size ? `<strong>${e.removeHidden.size} marked for removal.</strong>` : `Use <em>Find duplicates</em> to remove them.`);
    n.hidden = false;
  } else n.hidden = true;
  if (!rowsToo) return;

  const rows = visibleRows();
  const filtered = rows !== e.rows;
  const pos = new Map(e.rows.map((r, i) => [r.uid, i + 1]));
  $("#tbody").innerHTML = rows.map((r) =>
    `<tr data-uid="${r.uid}" draggable="${!ro && !filtered}" class="${e.sel.has(r.uid) ? "sel" : ""} ${r.itemId ? "" : "new"}" title="${esc(r.t.file)}">` +
    `<td class="c-num"><span class="pos">${pos.get(r.uid)}</span></td><td class="c-art"><span class="art-play">${listArt(r.t)}${playBtn(r.t.ratingKey)}</span></td><td class="c-title">${mvTag(r.t)}${esc(r.t.title)}</td>` +
    `<td class="c-artist">${esc(r.t.artist)}<span class="m-album"> · ${esc(r.t.album)}</span></td><td class="c-album">${esc(r.t.album)}</td>` +
    `<td class="c-year">${r.t.year ?? ""}</td><td class="c-dur">${fmtDur(r.t.duration)}</td>` +
    `<td class="c-handle">${ro || filtered ? "" : `<span class="handle" draggable="false" title="Drag to reorder">≡</span>`}</td></tr>`).join("");
  renderSelBar();
  markPlaying();
}

function renderSelBar() {
  const e = S.ed; const n = e.sel.size;
  $("#selBar").classList.toggle("empty", !n);  // keeps its space on desktop so rows don't jump mid-drag
  $("#selCount").textContent = `${n} selected`;
  for (const id of ["btnSelUp", "btnSelDown", "btnSelTop", "btnSelBottom", "btnSelRemove"]) $("#" + id).disabled = e.smart;
  for (const tr of $("#tbody").children) tr.classList.toggle("sel", e.sel.has(+tr.dataset.uid));
}

$("#edTitle").oninput = () => { S.ed.title = $("#edTitle").value; renderEditor(false); };   // (the name: the rows stay as they are)
$("#rowFilter").oninput = () => typed(S.ed?.rows.length || 0, renderEditor);
$("#btnUndo").onclick = undo;
$("#btnRedo").onclick = redo;
// Cancel (was Revert; 2026-12-18, the owner's ask): asks first if anything would be lost, then a new playlist is
// thrown away (nothing was made in Plex: only Apply to Plex makes it), and an existing one is read again from Plex as
// it's saved - songs, name and its syncs. Nothing is written anywhere.
$("#btnRevert").onclick = async () => {
  const e = S.ed; if (!e) return;
  if (isDirty() && !(await dialog(e.pid ? "Discard Changes?" : "Discard New Playlist?", e.pid
    ? `<p>The changes to “${esc(e.origTitle)}” that haven't been applied to Plex are thrown away, and it goes back to how it's saved.</p>`
    : `<p>“${esc(e.title.trim() || "New playlist")}” isn't made: nothing was put in Plex.</p>`, { ok: "Discard", cancel: "Keep Editing" }))) return;
  if (S.ed !== e) return;
  if (e.pid) return openPlaylist(e.pid);
  S.ed = null;
  setView("viewEmpty"); renderPlaylists();
};

// selection
$("#tbody").addEventListener("click", (ev) => {
  const tr = ev.target.closest("tr[data-uid]"); if (!tr || ev.target.closest(".handle")) return;
  const e = S.ed; const uid = +tr.dataset.uid;
  if (ev.target.closest(".play")) {
    const vis = visibleRows();
    return void playQueue(vis.map((r) => r.t), vis.findIndex((r) => r.uid === uid), `Playlist: ${e.title}`, { song: true });
  }
  const vis = visibleRows().map((r) => r.uid);
  if (isTouch() && !ev.shiftKey) {
    e.sel.has(uid) ? e.sel.delete(uid) : e.sel.add(uid); e.anchor = uid;  // tap toggles: no Ctrl on a phone
  } else if (ev.shiftKey && e.anchor != null) {
    const a = vis.indexOf(e.anchor), b = vis.indexOf(uid);
    if (!(ev.ctrlKey || ev.metaKey)) e.sel.clear();
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) e.sel.add(vis[i]);
  } else if (ev.ctrlKey || ev.metaKey) {
    e.sel.has(uid) ? e.sel.delete(uid) : e.sel.add(uid); e.anchor = uid;
  } else { e.sel = new Set([uid]); e.anchor = uid; }
  renderSelBar();
});
$("#btnSelClear").onclick = () => { S.ed.sel.clear(); renderSelBar(); };
const selected = () => S.ed.rows.filter((r) => S.ed.sel.has(r.uid));
$("#btnSelRemove").onclick = () => removeSelected();
function removeSelected() {
  if (!S.ed.sel.size || S.ed.smart) return;
  edit((e) => { e.rows = e.rows.filter((r) => !e.sel.has(r.uid)); e.sel.clear(); });
}
function nudge(dir) {
  // move each selected row one step, keeping selected blocks together
  edit((e) => {
    const r = e.rows.slice();
    const idx = r.map((x, i) => (e.sel.has(x.uid) ? i : -1)).filter((i) => i >= 0);
    if (dir < 0) { for (const i of idx) if (i > 0 && !e.sel.has(r[i - 1].uid)) [r[i - 1], r[i]] = [r[i], r[i - 1]]; }
    else { for (const i of idx.reverse()) if (i < r.length - 1 && !e.sel.has(r[i + 1].uid)) [r[i + 1], r[i]] = [r[i], r[i + 1]]; }
    e.rows = r;
  });
  const first = $("#tbody tr.sel");
  if (first) first.scrollIntoView({ block: "nearest" });
}
$("#btnSelUp").onclick = () => nudge(-1);
$("#btnSelDown").onclick = () => nudge(1);
$("#btnSelTop").onclick =() => edit((e) => { const s = selected(); e.rows = s.concat(e.rows.filter((r) => !e.sel.has(r.uid))); });
$("#btnSelBottom").onclick = () => edit((e) => { const s = selected(); e.rows = e.rows.filter((r) => !e.sel.has(r.uid)).concat(s); });
$("#btnSelNew").onclick = async () => {
  const s = selected(); if (!s.length) return;
  let name = "", r = null;
  const body = await dialog("Copy to a New Playlist", `<p>${plural(s.length, "selected track")} will go into a new playlist in Plex.</p>
    <p><input id="dNewName" style="width:100%" value="${esc(S.ed.title)} (part)"></p>
    <label><input type="checkbox" id="dMove" ${S.ed.smart ? "disabled" : ""}> Also remove them from “${esc(S.ed.title)}” (as an unsaved change you can still undo)</label>`, { ok: "Create Playlist",
    check: async (b) => {                          // (made with the window open: a failure leaves the name as typed)
      name = b.querySelector("#dNewName").value.trim();
      if (!name) return "The new playlist needs a name.";
      try { r = await api("/api/apply", { playlistId: null, title: name, desired: s.map((x) => ({ ratingKey: x.t.ratingKey })) }); }
      catch (e) { return "Couldn't create the playlist: " + e.message; }
    } });
  if (!body || !r) return;
  const move = body.querySelector("#dMove").checked;
  toast(r.verified ? `Created “${name}” with ${plural(r.liveCount, "track")} ✓` : `Created “${name}” but the read-back didn't match. Please check it.`, 6000);
  await loadPlaylists();
  if (move) removeSelected();
};

// keyboard
document.addEventListener("keydown", (ev) => {
  if (!S.ed || $("#viewEditor").hidden || $("#dlg").open) return;
  const inField = ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName);
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z" && !inField) { ev.preventDefault(); ev.shiftKey ? redo() : undo(); }
  else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "y" && !inField) { ev.preventDefault(); redo(); }
  else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "a" && !inField) { ev.preventDefault(); S.ed.sel = new Set(visibleRows().map((r) => r.uid)); renderSelBar(); }
  else if (ev.key === "Delete" && !inField) removeSelected();
  else if (ev.key === "Escape" && !inField) { S.ed.sel.clear(); renderSelBar(); }
});

// drag & drop reorder
let dragUids = null;
$("#tbody").addEventListener("dragstart", (ev) => {
  const tr = ev.target.closest("tr[data-uid]"); if (!tr) return;
  const e = S.ed; const uid = +tr.dataset.uid;
  if (!e.sel.has(uid)) { e.sel = new Set([uid]); e.anchor = uid; renderSelBar(); }
  dragUids = new Set(e.sel);
  ev.dataTransfer.effectAllowed = "move";
  ev.dataTransfer.setData("text/plain", String(uid));
});
function clearDrop() { for (const el of document.querySelectorAll(".drop-before,.drop-after")) el.classList.remove("drop-before", "drop-after"); }
$("#tbody").addEventListener("dragover", (ev) => {
  if (!dragUids) return;
  const tr = ev.target.closest("tr[data-uid]"); if (!tr) return;
  ev.preventDefault();
  clearDrop();
  const r = tr.getBoundingClientRect();
  tr.classList.add(ev.clientY < r.top + r.height / 2 ? "drop-before" : "drop-after");
  const sc = scrollerOf($("#tblWrap")), w = sc.getBoundingClientRect();
  if (ev.clientY < w.top + 40) sc.scrollTop -= 20; else if (ev.clientY > w.bottom - 40) sc.scrollTop += 20;
});
$("#tbody").addEventListener("dragend", () => { dragUids = null; clearDrop(); });
$("#tbody").addEventListener("drop", (ev) => {
  ev.preventDefault();
  const tr = ev.target.closest("tr[data-uid]");
  const before = tr?.classList.contains("drop-before");
  clearDrop();
  if (!tr || !dragUids) return;
  const moving = dragUids; dragUids = null;
  moveRows(moving, +tr.dataset.uid, before);
});

function moveRows(moving, target, before) {
  if (moving.has(target)) return;
  edit((e) => {
    const s = e.rows.filter((r) => moving.has(r.uid));
    const rest = e.rows.filter((r) => !moving.has(r.uid));
    const at = rest.findIndex((r) => r.uid === target) + (before ? 0 : 1);
    rest.splice(at, 0, ...s);
    e.rows = rest;
  });
}

// Handle drag: pointer events, so it works with a finger as well as a mouse
// (phones don't support HTML5 drag and drop). A finger has to rest on the handle a moment
// first, so a scroll that happens to start on a handle scrolls instead of moving tracks.
let hd = null, hold = null;
const HOLD_MS = 250, HOLD_SLOP = 10;   // how long, and how far (px) the finger may wander meanwhile
$("#tbody").addEventListener("pointerdown", (ev) => {
  const h = ev.target.closest(".handle"); if (!h) return;
  if (ev.pointerType === "mouse") { ev.preventDefault(); return hdStart(h, ev); }
  holdCancel();
  h.classList.add("holding");
  hold = { h, id: ev.pointerId, x: ev.clientX, y: ev.clientY, timer: setTimeout(() => {
    const p = hold; hold = null;
    p.h.classList.remove("holding");
    navigator.vibrate?.(15);
    hdStart(p.h, { pointerId: p.id, clientY: p.y });
  }, HOLD_MS) };
});
function holdCancel() {
  if (!hold) return;
  clearTimeout(hold.timer); hold.h.classList.remove("holding"); hold = null;
}
// once a drag is under way the finger moves tracks, not the page
$("#tbody").addEventListener("touchmove", (ev) => { if (hd) ev.preventDefault(); }, { passive: false });
function hdStart(h, ev) {
  const tr = h.closest("tr"); const e = S.ed; const uid = +tr.dataset.uid;
  if (!e.sel.has(uid)) { e.sel = new Set([uid]); e.anchor = uid; renderSelBar(); }
  hd = { moving: new Set(e.sel), y: ev.clientY, target: null, before: false, timer: null };
  try { h.setPointerCapture(ev.pointerId); } catch {}   // the finger may have lifted just now
  document.body.classList.add("dragging");
  hd.timer = setInterval(() => {  // auto-scroll near the edges
    const sc = scrollerOf($("#tblWrap")), w = hdBox();
    if (hd.y < w.top + 50) sc.scrollTop -= 14; else if (hd.y > w.bottom - 50) sc.scrollTop += 14;
    hdTarget();
  }, 30);
}
// where the songs show: on a phone, between what stays at the top (pagehead.js) and the selection bar along the bottom
function hdBox() {
  const r = scrollerOf($("#tblWrap")).getBoundingClientRect(), bar = $("#selBar").getBoundingClientRect();
  return { left: r.left, width: r.width, top: isPhone() ? Math.max(r.top, $("#viewEditor .ph-bar").getBoundingClientRect().bottom) : r.top,
    bottom: isPhone() && bar.height ? Math.min(r.bottom, bar.top) : r.bottom };
}
function hdTarget() {
  clearDrop();
  const w = hdBox(), rows = $("#tbody").getBoundingClientRect();   // (past either end of the songs: the first or last of them)
  const el = document.elementFromPoint(w.left + w.width / 2, Math.min(Math.max(hd.y, w.top + 1, rows.top + 1), w.bottom - 1, rows.bottom - 1));
  const tr = el?.closest("#tbody tr[data-uid]");
  hd.target = null;
  if (!tr || hd.moving.has(+tr.dataset.uid)) return;
  const r = tr.getBoundingClientRect();
  hd.before = hd.y < r.top + r.height / 2;
  hd.target = +tr.dataset.uid;
  tr.classList.add(hd.before ? "drop-before" : "drop-after");
}
$("#tbody").addEventListener("pointermove", (ev) => {
  if (hold && ev.pointerId === hold.id) { hold.y = ev.clientY; if (Math.hypot(ev.clientX - hold.x, ev.clientY - hold.y) > HOLD_SLOP) holdCancel(); }
  if (hd) { hd.y = ev.clientY; hdTarget(); }
});
function hdEnd(commit) {
  if (!hd) return;
  clearInterval(hd.timer); clearDrop();
  document.body.classList.remove("dragging");
  const d = hd; hd = null;
  if (commit && d.target != null) moveRows(d.moving, d.target, d.before);
}
$("#tbody").addEventListener("pointerup", () => { holdCancel(); hdEnd(true); });
$("#tbody").addEventListener("pointercancel", () => { holdCancel(); hdEnd(false); });

// sort
const sorters = {
  artist: (a, b) => cmp(a.artist, b.artist) || cmp(a.album, b.album) || (a.disc ?? 0) - (b.disc ?? 0) || (a.track ?? 0) - (b.track ?? 0),
  album: (a, b) => cmp(a.album, b.album) || (a.disc ?? 0) - (b.disc ?? 0) || (a.track ?? 0) - (b.track ?? 0),
  title: (a, b) => cmp(a.title, b.title),
  year: (a, b) => (a.year ?? 0) - (b.year ?? 0) || sorters.artist(a, b),
  duration: (a, b) => a.duration - b.duration,
  addedAt: (a, b) => (a.addedAt ?? 0) - (b.addedAt ?? 0),
};
const cmp = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), undefined, { sensitivity: "base", numeric: true });
function applySort(kind, desc = false) {
  edit((e) => {
    if (kind === "reverse") e.rows = e.rows.slice().reverse();
    else if (kind === "shuffle") { const r = e.rows.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } e.rows = r; }
    else { const f = sorters[kind]; e.rows = e.rows.slice().sort((a, b) => (desc ? -1 : 1) * f(a.t, b.t)); }
  });
}
$("#selSort").onchange = () => { const v = $("#selSort").value; $("#selSort").value = ""; if (v) applySort(v); };
let lastSort = null;
document.querySelector("#tbl thead").onclick = (ev) => {
  const th = ev.target.closest("th[data-sort]"); if (!th || S.ed.smart) return;
  const k = th.dataset.sort; const desc = lastSort === k; lastSort = desc ? null : k;
  applySort(k, desc);
};

// duplicates
$("#btnDedupe").onclick = async () => {
  const e = S.ed;
  let groups;
  try { groups = await api("/api/duplicates", { tracks: e.rows.map((r) => r.t), sameSong: true }); }
  catch (err) { return toast("Couldn't look for duplicates: " + err.message, 6000); }
  const hidden = e.hidden || [];
  if (!groups.length && !hidden.length) return toast("No duplicates found");
  const tk = (r) => `${esc(r.t.artist)} – ${esc(r.t.title)} <span class="muted">[${esc(r.t.album)} · ${fmtDur(r.t.duration)}]</span>`;
  let html = "";
  if (hidden.length) {
    const byKey = new Map(e.rows.map((r) => [r.t.ratingKey, r]));
    html += `<div class="grp"><label><input type="checkbox" id="dHidden" ${e.removeHidden.size ? "checked" : ""}> <span>Remove ${plural(hidden.length, "hidden repeat entry")} that Plex keeps but doesn't show. The visible copy stays where it is.</span></label>
      <ul>${hidden.slice(0, 15).map((h) => `<li>${byKey.get(h.ratingKey) ? tk(byKey.get(h.ratingKey)) : esc(h.ratingKey)}</li>`).join("")}${hidden.length > 15 ? `<li>…and ${hidden.length - 15} more</li>` : ""}</ul></div>`;
  }
  const dups = groups.map((g, gi) => [g, gi]).filter(([g]) => g.kind === "exact" || g.kind === "song");
  // Sections where every group is kept by default and the "other" recordings can be dropped.
  // flag(g) marks which positions those are; label(g, k) is the chip text for each track.
  const optional = [
    { kind: "live", name: "live", title: "Live and studio versions", flag: (g) => g.live,
      label: (g, k) => (g.live[k] ? "live" : "studio"), what: "the live version",
      help: "The same song as both a live and a studio recording." },
    { kind: "version", name: "ver", title: "Alternative versions", flag: (g) => g.alt,
      label: (g, k) => g.labels[k], what: "the alternative version",
      help: "The original song alongside remixes, acoustic, stripped, demo and other versions. Removing them always keeps the original." },
  ].map((s) => ({ ...s, groups: groups.map((g, gi) => [g, gi]).filter(([g]) => g.kind === s.kind) })).filter((s) => s.groups.length);
  if (dups.length) {
    html += `<h4>Duplicates</h4><p class="muted small">The same recording more than once (remixes, live and other versions are never counted here). Tick a group to keep only the chosen copy.</p>`;
    html += dups.map(([g, gi]) => `<div class="grp"><label><input type="checkbox" class="dGrp" data-g="${gi}" ${g.kind === "exact" ? "checked" : ""}> <strong>${g.kind === "exact" ? "Same track" : "Same song"}</strong></label>` +
      g.positions.map((p, k) => `<label style="margin-left:22px"><input type="radio" name="keep${gi}" value="${p}" ${k === 0 ? "checked" : ""}> <span>#${p + 1} ${tk(e.rows[p])}</span></label>`).join("") + `</div>`).join("");
  }
  for (const s of optional) {
    html += `<h4>${s.title}</h4><p class="muted small">${s.help} Everything is kept unless you choose otherwise.</p>
      <label class="grp"><input type="checkbox" id="dAll-${s.name}"> <strong>Remove ${s.what.replace("the ", "every ")} below</strong></label>`;
    html += s.groups.map(([g, gi]) => {
      const n = s.flag(g).filter(Boolean).length;
      return `<div class="grp">` +
        g.positions.map((p, k) => `<div style="margin:2px 0"><span class="chip ${s.flag(g)[k] ? "review" : "exact"}">${esc(s.label(g, k))}</span> #${p + 1} ${tk(e.rows[p])}</div>`).join("") +
        `<div class="row"><label><input type="radio" name="${s.name}${gi}" value="keep" checked> Keep all</label>` +
        `<label><input type="radio" name="${s.name}${gi}" value="drop"> Remove ${s.what}${n > 1 ? "s" : ""}</label></div></div>`;
    }).join("");
  }
  const body = await dialog("Duplicates", html, {
    ok: "Apply to List",
    onOpen: (b) => {
      for (const s of optional) {
        const all = b.querySelector(`#dAll-${s.name}`);
        const radio = (gi, v) => b.querySelector(`input[name=${s.name}${gi}][value=${v}]`);
        all.onchange = () => { for (const [, gi] of s.groups) radio(gi, all.checked ? "drop" : "keep").checked = true; };
        b.addEventListener("change", (ev) => {
          if (new RegExp(`^${s.name}\\d+$`).test(ev.target.name || "")) all.checked = s.groups.every(([, gi]) => radio(gi, "drop").checked);
        });
      }
    },
  });
  if (!body) return;
  edit((e) => {
    const h = body.querySelector("#dHidden");
    if (h) e.removeHidden = h.checked ? new Set(hidden.map((x) => x.itemId)) : new Set();
    const drop = new Set();
    for (const cb of body.querySelectorAll(".dGrp:checked")) {
      const g = groups[+cb.dataset.g];
      const keep = +body.querySelector(`input[name=keep${cb.dataset.g}]:checked`).value;
      for (const p of g.positions) if (p !== keep) drop.add(e.rows[p].uid);
    }
    for (const s of optional) {
      for (const [g, gi] of s.groups) {
        if (body.querySelector(`input[name=${s.name}${gi}]:checked`).value === "drop")
          g.positions.forEach((p, k) => { if (s.flag(g)[k]) drop.add(e.rows[p].uid); });
      }
    }
    e.rows = e.rows.filter((r) => !drop.has(r.uid));
    e.sel.clear();
  });
};

// merge
$("#btnMerge").onclick = async () => {
  const others = S.playlists.filter((p) => p.id !== S.ed.pid).sort((a, b) => (a.smart - b.smart) || a.title.localeCompare(b.title));
  const body = await dialog("Merge In Playlists", `<p class="muted small">Their tracks are added to the end of “${esc(S.ed.title)}”. Tracks already in it are skipped (Plex can't hold the same track twice).</p>` +
    others.map((p) => `<label><input type="checkbox" value="${p.id}"> ${esc(p.title)} <span class="muted">${p.count.toLocaleString()}${p.smart ? " · smart" : ""}</span></label>`).join(""), { ok: "Merge" });
  if (!body) return;
  const ids = [...body.querySelectorAll("input:checked")].map((c) => c.value);
  if (!ids.length) return;
  const have = new Set(S.ed.rows.map((r) => r.t.ratingKey));
  const add = []; let skipped = 0;
  for (const id of ids) {
    let d;
    try { d = await api(`/api/playlists/${id}`); }
    catch (err) { return toast(`Couldn't read “${others.find((p) => String(p.id) === id)?.title || "a playlist"}”: ${err.message}. Nothing was merged.`, 7000); }
    for (const t of d.items) { if (have.has(t.ratingKey)) { skipped++; continue; } have.add(t.ratingKey); add.push(newRow(stripItem(t))); }
  }
  edit((e) => { e.rows = e.rows.concat(add); });
  toast(`Added ${plural(add.length, "track")}` + (skipped ? `, skipped ${skipped} already present` : ""));
};
// (a playlist entry's own id, kept beside the song rather than on it - the songs go in the queue, the offline copy and
// comparisons without it - so selecting songs can tell two copies of one song apart: multisel.js, review 2026-12-11)
const ITEM_ID = new WeakMap();
const stripItem = (t) => { const { itemId, ...rest } = t; if (itemId != null) ITEM_ID.set(rest, String(itemId)); return rest; };

// split
$("#btnSplit").onclick = async () => {
  const e = S.ed;
  if (!e.rows.length) return;
  let list = [];
  const body = await dialog("Split Into New Playlists", `<p class="muted small">Creates new playlists in Plex. “${esc(e.title)}” itself isn't changed.</p>
    <label><input type="radio" name="how" value="artist" checked> One playlist per artist</label>
    <label><input type="radio" name="how" value="album"> One playlist per album</label>
    <label><input type="radio" name="how" value="chunk"> Chunks of <input id="dChunk" type="number" min="1" value="100" style="width:80px"> tracks</label>
    <label><input type="radio" name="how" value="year"> One playlist per decade</label>
    <p><label>Skip groups smaller than <input id="dMin" type="number" min="1" value="1" style="width:70px"> tracks</label></p>`, { ok: "Preview",
    check: (b) => {                                // (none that size: said with the numbers left as typed)
      const how = b.querySelector("input[name=how]:checked").value;
      const size = Math.max(1, +b.querySelector("#dChunk").value || 100);
      const min = Math.max(1, +b.querySelector("#dMin").value || 1);
      const groups = new Map();
      e.rows.forEach((r, i) => {
        const k = how === "artist" ? r.t.artist || "Unknown artist" : how === "album" ? `${r.t.album || "Unknown album"}` :
          how === "year" ? (r.t.year ? `${Math.floor(r.t.year / 10) * 10}s` : "Unknown year") : `Part ${Math.floor(i / size) + 1}`;
        if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r);
      });
      list = [...groups].filter(([, rs]) => rs.length >= min).map(([k, rs]) => ({ name: `${e.title} – ${k}`, rows: rs }));
      return list.length ? "" : "No groups that size: try a smaller number.";
    } });
  if (!body || !list.length) return;
  const existing = new Set(S.playlists.map((p) => p.title));
  const ok = await dialog(`Create ${list.length} ${list.length === 1 ? "Playlist" : "Playlists"}?`, `<ul>${list.slice(0, 60).map((g) => `<li>${esc(g.name)} <span class="muted">${g.rows.length}</span>${existing.has(g.name) ? ' <span class="bad">(name already exists)</span>' : ""}</li>`).join("")}${list.length > 60 ? `<li>…and ${list.length - 60} more</li>` : ""}</ul>`, { ok: `Create ${list.length}` });
  if (!ok) return;
  let good = 0, bad = [];
  for (const [i, g] of list.entries()) {
    toast(`Creating ${i + 1} of ${list.length}…`, 60000);
    try { const r = await api("/api/apply", { playlistId: null, title: g.name, desired: g.rows.map((x) => ({ ratingKey: x.t.ratingKey })) }); r.verified ? good++ : bad.push(g.name + " (read-back mismatch)"); }
    catch (err) { bad.push(`${g.name}: ${err.message}`); }
  }
  await loadPlaylists();
  if (bad.length) dialog("Split Finished With Problems", `<p>${good} created OK.</p><ul>${bad.map((b) => `<li class="bad">${esc(b)}</li>`).join("")}</ul>`, { ok: "", cancel: "Close" });
  else toast(`Created ${plural(good, "playlist")} ✓`);
};

// export
$("#btnExport").onclick = async () => {
  const body = await dialog("Export", `<label><input type="radio" name="fmt" value="csv" checked> CSV (same columns as your backups, re-importable)</label>
    <label><input type="radio" name="fmt" value="m3u"> M3U8 (file paths, for other players)</label>`, { ok: "Download" });
  if (!body) return;
  const fmt = body.querySelector("input:checked").value;
  const rows = S.ed.rows;
  let text;
  if (fmt === "csv") {
    const q = (v) => /[",\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? "");
    text = "﻿playlist_order,metadata_id,title,metadata_type,duration_ms,file_path\r\n" +
      rows.map((r, i) => [i + 1, r.t.ratingKey, r.t.title, "track", r.t.duration, r.t.file].map(q).join(",")).join("\r\n") + "\r\n";
  } else {
    text = "#EXTM3U\r\n" + rows.map((r) => `#EXTINF:${Math.round(r.t.duration / 1000)},${r.t.artist} - ${r.t.title}\r\n${r.t.file}`).join("\r\n") + "\r\n";
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  a.download = `${S.ed.title.replace(/[<>:"/\\|?*]/g, "_")}.${fmt === "csv" ? "csv" : "m3u8"}`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

// add tracks drawer
$("#btnAdd").onclick = () => { $("#drawer").hidden = false; showDrawerTab(S.drawerTab || "search"); };
$("#btnDrawerClose").onclick = () => ($("#drawer").hidden = true);
// The same window as a computer's search beside the page (8 Dec 2026, the owner's ask): the header's search from
// Playlists (not Edit Mode), Books or Services shows the library's results here rather than leaving the page; the
// Library tab still shows them on its own page. "side" is that; otherwise it's Add tracks (the Editor's) or Pick a match.
S.drawerSide = false;
function drawerHead(side) {
  S.drawerSide = side;
  if (!S.pickFor) $("#drawerTitle").textContent = side ? "Search" : "Add tracks";
  $("#drawerTabs").hidden = side;
  if (side) $("#tabSearch").hidden = true;
  $("#btnDrawerFull").hidden = !drawerFullOk();
}
const drawerSideOn = () => S.drawerSide && !$("#drawer").hidden && $("#tabBrowse").parentNode === $("#drawer");
// Open Full Page: from that smaller window to the library's own page with the same search (Add tracks' Search tab's
// words, or the page the browser's on: search, artist or album). Leaving the Editor asks first if it has changes, as
// the Library tab does. Not for Pick a match (that would end the import) or on phones (the window is the whole screen).
const drawerFullOk = () => !isPhone() && !S.pickFor && (S.drawerSide || !!S.ed);
$("#btnDrawerFull").onclick = async () => {
  if (!drawerFullOk()) return void ($("#btnDrawerFull").hidden = true);
  const words = !S.drawerSide && S.drawerTab !== "browse", f = $("#brFilter").value, stack = S.br.stack.slice();
  if (words) { $("#brFilter").value = $("#searchBox").value.trim(); S.br.stack.length = 1; }
  tabKeep();                                       // (the tab it was on still brings back its page)
  if (!(await goLibrary())) { $("#brFilter").value = f; S.br.stack = stack; }   // (stayed: the Editor's changes kept)
};
let searchTimer, searchSeq = 0;
$("#searchBox").oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 200); };
async function runSearch() {
  const q = $("#searchBox").value.trim();
  if (q.length < 2) { $("#searchResults").innerHTML = ""; $("#searchHint").textContent = "Type at least 2 characters."; return; }
  const seq = ++searchSeq;
  let res;
  try { res = await api("/api/search?q=" + encodeURIComponent(q)); }
  catch (e) { if (seq === searchSeq) $("#searchHint").textContent = "Couldn't search: " + e.message; return; }
  if (seq !== searchSeq) return;
  S.searchRes = res;
  $("#searchHint").textContent = res.length >= 50 ? "First 50 results. Narrow the search for more." : plural(res.length, "result");
  renderSearch();
}
function renderSearch() {
  const pick = S.pickFor; // import row being matched manually, or null for editor add
  const have = new Set(S.ed && !pick ? S.ed.rows.map((r) => r.t.ratingKey) : []);
  $("#searchResults").innerHTML = (S.searchRes || []).map((t, i) => `<li><div class="meta"><div>${mvTag(t)}${esc(t.title)}</div><div class="muted small">${esc(t.artist)} · ${esc(t.album)} ${t.year ? "· " + t.year : ""} · ${fmtDur(t.duration)}</div></div>` +
    playBtn(t.ratingKey) + `<button data-i="${i}" ${have.has(t.ratingKey) ? "disabled" : ""}>${pick ? "Use" : have.has(t.ratingKey) ? "In List" : "Add"}</button></li>`).join("");
  markPlaying();
}
$("#searchResults").onclick = (ev) => {
  const pb = ev.target.closest(".play");
  if (pb) return void playQueue([S.searchRes.find((t) => String(t.ratingKey) === pb.dataset.play)], 0, "Search", { song: true });
  const b = ev.target.closest("button[data-i]"); if (!b) return;
  pickOrAdd([S.searchRes[+b.dataset.i]]);
  renderSearch();
};

// Add tracks after the selection (or at the end), skipping ones already in the list,
// since Plex can't hold a track twice. One undo step. Import matching uses the track instead.
function pickOrAdd(tracks) {
  if (S.addTo && !S.ed && !S.pickFor) return addToMany(tracks);
  if (S.pickFor) { setImportChoice(S.pickFor, tracks[0]); S.pickFor = null; $("#drawer").hidden = true; return; }
  if (!S.ed) return addToPlaylist(tracks);
  if (S.ed.smart) return toast(S.ed.isSmart ? "Smart playlists can't be edited" : "It's shared with you to listen to, not to change");
  const have = new Set(S.ed.rows.map((r) => r.t.ratingKey));
  const add = tracks.filter((t, i) => !have.has(t.ratingKey) && tracks.findIndex((x) => x.ratingKey === t.ratingKey) === i);
  if (!add.length) return toast(tracks.length === 1 ? "Already in this playlist" : "All of these are already in this playlist");
  edit((e) => {
    const sel = e.rows.map((r, i) => (e.sel.has(r.uid) ? i : -1)).filter((i) => i >= 0);
    const at = sel.length ? Math.max(...sel) + 1 : e.rows.length;
    e.rows = e.rows.slice(0, at).concat(add.map((t) => newRow(t)), e.rows.slice(at));
  });
  if (tracks.length > 1) toast(`Added ${plural(add.length, "track")}` + (add.length < tracks.length ? ` (${tracks.length - add.length} already in the list)` : ""));
}

// From the home page: choose a playlist, open it with the tracks added (unsaved, as
// usual), and keep browsing in its Add tracks drawer. In player mode the tracks go
// straight to the end of the playlist in Plex instead.
// The playlists a song can be added to: Plex's, then the owner's own playlists on each
// service ("tidal:<id>", "ytm:<id>"; not the copies of Plex playlists, which follow Plex).
function addTargets() {
  const known = S.playlists?.length ? S.playlists : S.offline ? Offline.keptLists() : [];   // (offline: as last listed)
  // (one shared with them to change, "edit" or "full", can have songs added; "read" is readOnly)
  const plex = known.filter((p) => !p.smart && !p.readOnly).sort((a, b) => a.title.localeCompare(b.title))
    .map((p) => `<option value="${p.id}">${esc(p.title)} (${p.count})</option>`).join("");
  const ext = addExtKeys().map((k) => {     // (adding to them: their own)
    // (nor ones synced both ways: their Plex half is offered, 2026-11-21)
    const opts = (S.offline ? [] : S.ext[k]).filter((p) => !p.copyOf && !p.bothWith).sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => `<option value="${k}:${esc(p.id)}">${esc(p.name)} (${p.count})</option>`).join("");
    return opts ? `<optgroup label="On ${SVC[k].name}">${opts}</optgroup>` : "";
  }).join("");
  return ext ? `<optgroup label="Plex">${plex}</optgroup>${ext}` : plex;
}
// (in the Android app, the phone's own playlists too: local.js. A song on the phone can only go in those)
const phoneOnly = (tracks) => tracks.some((t) => isLocal(t));
const plexChoices = (tracks) => (phoneOnly(tracks) ? "" : `${S.offline ? "" : `<option value="new">New playlist…</option>`}${addTargets()}`) + (window.lmAddOpts?.() || "");
// (2026-11-25) the menu's name for addToPlaylist: where it opens the list to tick (addChecks), a song can
// come out as well as go in, so it says so. Edit Mode, the service pages, offline and phone songs only add.
function addPlLabel(tracks) {
  return S.app === "play" && !S.offline && !(tracks && phoneOnly(tracks)) ? "Add/Remove From Playlist…" : "Add to Playlist…";
}
async function addToPlaylist(tracks) {
  // (5 Dec: a song lent by a phone while it plays here isn't in Plex, nor a file on this device: refused, whichever
  // way it was asked for - a whole list with some in it goes without them)
  if (tracks.some((t) => t?.lent)) {
    const n = tracks.filter((t) => t?.lent).length;
    tracks = tracks.filter((t) => !t?.lent);
    toast(`${plural(n, "song")} lent by your phone can't go in a playlist: ${n === 1 ? "it isn't" : "they aren't"} in Plex`, 6000);
    if (!tracks.length) return;
  }
  if (S.app === "play" || S.offline || phoneOnly(tracks)) return quickAdd(tracks);
  await ensureAddExt();
  const opts = plexChoices(tracks);
  const what = tracks.length === 1 ? `“${esc(tracks[0].title)}”` : plural(tracks.length, "track");
  const body = await dialog("Add to Playlist", `<p>Add ${what} to:</p><select id="dTarget" style="width:100%">${opts}</select>` +
    `<p class="muted small">A Plex playlist opens with the tracks added. Nothing changes in Plex until you press Apply to Plex. A Tidal, YouTube Music or Spotify playlist gets them straight away.</p>`, { ok: "Add" });
  if (!body) return;
  const id = body.querySelector("#dTarget").value;
  if (id.startsWith("phone:")) return window.lmAddTo(id, tracks);
  const svc = id.match(/^(tidal|ytm|spotify):(.+)$/);
  if (svc) return extAdd(svc[1], svc[2], tracks);
  if (id === "new") openEditor({ pid: null, title: "New playlist", items: [], smart: false });
  else await openPlaylist(id);
  if (!S.ed) return;  // couldn't open it (already reported)
  pickOrAdd(tracks);
  $("#drawer").hidden = false;
  showDrawerTab("browse");
  if (id === "new") $("#edTitle").select();
}

// Player mode: append to a playlist in Plex right away (same checked write as Apply:
// a backup first, then a read-back). Tracks already in it are skipped.
async function quickAdd(tracks) {
  if (!phoneOnly(tracks) && !S.offline) return addChecks(tracks);
  const opts = plexChoices(tracks);
  const what = tracks.length === 1 ? `“${esc(tracks[0].title)}”` : plural(tracks.length, "track");
  const uniq = tracks.filter((t, i) => tracks.findIndex((x) => x.ratingKey === t.ratingKey) === i);
  let made = null;
  const body = await dialog("Add to Playlist", `<p>Add ${what} to the end of:</p><select id="dTarget" style="width:100%">${opts}</select>` +
    `<p id="dNewWrap" hidden><input id="dNew" style="width:100%" placeholder="New playlist name"></p>`, {
    ok: "Add",
    check: async (b) => {                          // (said in the window, the name as typed: 23 Dec 2026)
      const id = b.querySelector("#dTarget").value, nm = b.querySelector("#dNew").value.trim();
      if ((id === "new" || id === "phone:new") && !nm) return "The new playlist needs a name.";
      if (id !== "new") return "";
      if (S.offline) return "A new playlist needs a connection.";
      try { made = await api("/api/apply", { playlistId: null, title: nm, desired: uniq.map((t) => ({ ratingKey: t.ratingKey })) }); }
      catch (e) { return "Couldn't make the playlist: " + e.message; }
    },
    onOpen: (b) => {
      const sel = b.querySelector("#dTarget");
      if (S.lastAddTo && [...sel.options].some((o) => o.value === S.lastAddTo)) sel.value = S.lastAddTo;
      const upd = () => { b.querySelector("#dNewWrap").hidden = sel.value !== "new" && sel.value !== "phone:new"; };
      sel.onchange = upd; upd();
    },
  });
  if (!body) return;
  const id = body.querySelector("#dTarget").value;
  if (id.startsWith("phone:")) return window.lmAddTo(id, tracks, body.querySelector("#dNew").value.trim());
  const svc = id.match(/^(tidal|ytm|spotify):(.+)$/);
  if (svc) return extAdd(svc[1], svc[2], tracks);
  if (S.offline) {                                 // (kept for later; on the page now if it's open)
    if (id === "new") return toast("A new playlist needs a connection");
    const name = plInfo(id)?.title || "the playlist";
    const have = new Set((S.pv?.pid === id ? S.pv.tracks : []).map((t) => String(t.ratingKey)));
    const add = uniq.filter((t) => !have.has(String(t.ratingKey)));
    if (!add.length) return toast(uniq.length === 1 ? `Already in “${name}”` : `All of these are already in “${name}”`);
    if (!Later.ops(add.map((t) => ({ pid: id, title: name, kind: "add", rk: t.ratingKey, t }))))
      return toast(`Nothing was added to “${name}”: ${LATER_FULL}`, 8000);
    S.lastAddTo = id;
    if (S.pv?.kind === "playlist" && S.pv.pid === id) { S.pv.tracks.push(...add); pvKeepScroll(); }
    return toast(`Added ${plural(add.length, "track")} to “${name}”: ${LATER}`, 6000);
  }
  try {
    let r, name, added = uniq.length;
    if (id === "new") {
      name = body.querySelector("#dNew").value.trim();
      r = made;                                    // (made in the window: its check)
    } else {
      const d = await api(`/api/playlists/${id}`);
      name = d.playlist.title;
      const have = new Set(d.items.map((t) => t.ratingKey));
      const add = uniq.filter((t) => !have.has(t.ratingKey));
      if (!add.length) return toast(uniq.length === 1 ? `Already in “${name}”` : `All of these are already in “${name}”`);
      added = add.length;
      r = await api("/api/apply", {
        playlistId: id, title: name, expected: d.items.map((t) => t.itemId), removeHidden: [],
        desired: d.items.map((t) => ({ itemId: t.itemId, ratingKey: t.ratingKey })).concat(add.map((t) => ({ ratingKey: t.ratingKey }))),
      });
      S.lastAddTo = id;
    }
    toast(r.verified ? `Added ${plural(added, "track")} to “${name}” ✓` + (added < uniq.length ? ` (${uniq.length - added} already there)` : "")
      : `Added to “${name}”, but the read-back didn't match. Please check it in the editor.`, 6000);
    await loadPlaylists();
    if (S.pv?.pid === String(r.playlistId)) openView(S.pv.pid, true);   // (fresh: not the copy from before the add)
  } catch (e) { toast("Couldn't add: " + e.message, 6000); }
}

// Add to Playlist as a list to tick (2026-11-16, like YouTube's "Save to"): the playlists they can add
// to, ticked where the songs already are (part-ticked if some of them are). The services' and the phone's
// playlists are below, a tap each to pick them. Nothing changes while it's open (2026-12-04): Done makes
// every change asked for (each Plex one the same checked write as Apply, a backup first), Cancel none.
// wait (2026-12-04): a Tidal or YouTube Music song the library hasn't got, in this same list ({title, add(pid)}:
// tidal.js tdrAddToPlaylist, ytmfind.js addPl). Each playlist ticked asks the server to put it in (downloaded
// first, then waiting beside the playlist). Plex playlists only: a new one can't be made empty, and the
// services' and phone's lists take library songs.
async function addChecks(tracks, wait = null) {
  if (!wait) await ensureAddExt();
  const uniq = wait ? [] : tracks.filter((t, i) => tracks.findIndex((x) => x.ratingKey === t.ratingKey) === i);
  const keys = uniq.map((t) => String(t.ratingKey));
  const them = wait || uniq.length === 1 ? "it" : "them";
  const what = wait ? `“${esc(wait.title)}”` : uniq.length === 1 ? `“${esc(uniq[0].title)}”` : plural(uniq.length, "song");
  const lists = (S.playlists || []).filter((p) => !p.smart && !p.readOnly).sort((a, b) => a.title.localeCompare(b.title));
  if (S.lastAddTo) { const i = lists.findIndex((p) => String(p.id) === S.lastAddTo); if (i > 0) lists.unshift(...lists.splice(i, 1)); }
  const row = (p) => `<li><label class="apc-row"><input type="checkbox" data-apc="${esc(String(p.id))}" disabled><span class="apc-name">${esc(p.title)}` +
    `${p.shared ? `<span class="muted small"> · ${esc(p.shared.from)}</span>` : ""}</span><span class="apc-n muted small">${p.count}</span></label></li>`;
  const tap = (v, name, n) => `<li><button type="button" class="apc-row apc-tap" data-apx="${esc(v)}" aria-pressed="false"><span class="apc-plus">+</span>` +
    `<span class="apc-name">${esc(name)}</span><span class="apc-n muted small">${n ?? ""}</span></button></li>`;
  const ext = wait ? "" : addExtKeys().map((k) => {
    const l = (S.ext[k] || []).filter((p) => !p.copyOf && !p.bothWith).sort((a, b) => a.name.localeCompare(b.name));   // (as addTargets)
    return l.length ? `<h4 class="apc-h">On ${SVC[k].name}</h4><ul class="apc-list">` + l.map((p) => tap(`${k}:${p.id}`, p.name, p.count)).join("") + "</ul>" : "";
  }).join("");
  const tpl = document.createElement("template"); tpl.innerHTML = `<select>${window.lmAddOpts?.() || ""}</select>`;
  const phone = [...tpl.content.querySelectorAll("option")].filter((o) => o.value !== "phone:new");
  // (the Windows app's own music: "On This PC", lmWords)
  const phoneHtml = window.lmAddOpts && !wait ? `<h4 class="apc-h">${lmWords("On This Phone")}</h4><ul class="apc-list">` +
    phone.map((o) => tap(o.value, o.textContent)).join("") + tap("phone:new", lmWords("New Phone Playlist…")) + "</ul>" : "";
  // What a box shows: as it was (dataset.n: how many of them it has) or changed to
  const now = (box) => box.indeterminate ? "part" : box.checked ? "on" : "off";
  const was = (box) => box.dataset.new ? "off" : !+box.dataset.n ? "off" : +box.dataset.n >= keys.length ? "on" : "part";
  let newN = 0;
  const body = await dialog("Add/Remove From Playlist", `<p class="apc-what">${what}</p>` +
    (lists.length > 8 ? `<input id="apcFind" type="search" placeholder="Find a playlist" style="width:100%">` : "") +
    `<p id="apcSay" class="muted small">${wait ? waitNote(wait) : `Checking which have ${them}…`}</p>` +
    (wait ? "" : `<div class="apc-new"><button type="button" id="apcNew">New Playlist…</button><span id="apcNewWrap" hidden><input id="apcNewName" placeholder="New playlist name">` +
    `<button type="button" id="apcMake" class="primary">Create</button></span></div>`) +
    `<ul class="apc-list" id="apcList">${lists.map(row).join("")}</ul>${ext}${phoneHtml}` +
    `<p id="apcPend" class="muted small" hidden></p>`, {
    ok: "Done", cancel: "Cancel",
    onOpen: async (b) => {
      const say = b.querySelector("#apcSay"), list = b.querySelector("#apcList"), find = b.querySelector("#apcFind");
      // (Enter in the box pressed Cancel, the form's first button, and every tick was thrown away: audit 4 Dec)
      if (find) find.onkeydown = (ev) => { if (ev.key === "Enter") ev.preventDefault(); };
      if (find) find.oninput = () => {
        const m = TF.matcher(find.value);
        for (const li of b.querySelectorAll(".apc-list li")) li.hidden = !!m && !m(li.textContent);
      };
      const pend = b.querySelector("#apcPend");
      const counted = () => {
        const n = [...b.querySelectorAll("[data-apc]")].filter((x) => now(x) !== was(x)).length + b.querySelectorAll(".apc-on").length;
        pend.hidden = !n;
        pend.textContent = `${plural(n, "change")} to make. Done makes ${n === 1 ? "it" : "them"}, Cancel leaves everything as it was.`;
      };
      const mark = (box, n) => { box.checked = n > 0 && n >= keys.length; box.indeterminate = n > 0 && n < keys.length; box.dataset.n = n; box.dataset.last = now(box); };
      list.onchange = (ev) => {
        const box = ev.target.closest("[data-apc]"); if (!box) return;
        // (part-ticked: a tap adds it to all, the next takes it out of all, the next leaves it as it was)
        if (was(box) === "part" && box.checked && box.dataset.last === "off") { box.checked = false; box.indeterminate = true; }
        box.dataset.last = now(box);
        counted();
      };
      // (a service's or the phone's: picked here, added on Done)
      b.onclick = (ev) => {
        const x = ev.target.closest("[data-apx]"); if (!x) return;
        const on = x.classList.toggle("apc-on");
        x.setAttribute("aria-pressed", on); x.querySelector(".apc-plus").textContent = on ? "✓" : "+";
        counted();
      };
      if (wait) {                                       // (none has it: it's not in the library yet)
        for (const box of list.querySelectorAll("[data-apc]")) { mark(box, 0); box.disabled = false; }
        return;
      }
      const nb = b.querySelector("#apcNew"), wrap = b.querySelector("#apcNewWrap"), nm = b.querySelector("#apcNewName"), mk = b.querySelector("#apcMake");
      nb.onclick = () => { wrap.hidden = false; nb.hidden = true; nm.focus(); };
      // (a new one is a row ticked here, made on Done)
      const make = () => {
        const name = nm.value.trim(); if (!name) return toast("The new playlist needs a name");
        list.insertAdjacentHTML("afterbegin", row({ id: `new:${++newN}`, title: name, count: "New" }));
        const box = list.querySelector("[data-apc]");
        box.dataset.new = name; box.dataset.n = 0; box.checked = true; box.dataset.last = "on"; box.disabled = false;
        nm.value = ""; wrap.hidden = true; nb.hidden = false;
        counted();
      };
      mk.onclick = make;
      nm.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); make(); } };
      try {
        const r = await api("/api/playlists/having", { ratingKeys: keys });
        for (const box of list.querySelectorAll("[data-apc]")) {
          if (box.dataset.n !== undefined) continue;          // (made here meanwhile)
          mark(box, r.having[box.dataset.apc] || 0); box.disabled = r.unknown.includes(box.dataset.apc);
        }
        const n = Object.values(r.having).filter((x) => x > 0).length;
        say.textContent = n ? `In ${plural(n, "playlist")}. Tick to add, untick to take ${them} out.` : "In none of your playlists yet. Tick one to add.";
      } catch (e) {
        for (const box of list.querySelectorAll("[data-apc]")) { if (box.dataset.n === undefined) { mark(box, 0); box.disabled = false; } }
        say.textContent = `Couldn't tell which have ${them} already (${e.message}). Ticking one adds what isn't there.`;
      }
      counted();
    },
  });
  if (!body) return;                                     // (Cancel: nothing changed)
  const name = (box) => box.dataset.new || box.closest("li").querySelector(".apc-name").firstChild.textContent;
  const todo = [...body.querySelectorAll("[data-apc]")].filter((x) => now(x) !== was(x) && now(x) !== "part")
    .map((x) => ({ pid: x.dataset.apc, name: name(x), add: x.checked, made: !!x.dataset.new }));
  const later = [...body.querySelectorAll(".apc-on")].map((x) => x.dataset.apx);
  if (wait) return todo.length && waitAll(todo, wait);
  if (todo.length) {
    if (todo.length > 1) toast(`Changing ${plural(todo.length, "playlist")}…`, 60000);
    const done = { made: [], add: [], out: [] }, odd = [], bad = [];
    for (const c of todo) {
      try {
        let r;
        if (c.made) r = await api("/api/apply", { playlistId: null, title: c.name, desired: uniq.map((t) => ({ ratingKey: t.ratingKey })) });
        else {
          const d = await api(`/api/playlists/${c.pid}`);
          const have = new Set(d.items.map((t) => String(t.ratingKey)));
          const kept = d.items.filter((t) => c.add || !keys.includes(String(t.ratingKey))).map((t) => ({ itemId: t.itemId, ratingKey: t.ratingKey }));
          const more = c.add ? uniq.filter((t) => !have.has(String(t.ratingKey))).map((t) => ({ ratingKey: t.ratingKey })) : [];
          if (!more.length && kept.length === d.items.length) { if (c.add) S.lastAddTo = c.pid; continue; }   // (as asked already)
          r = await api("/api/apply", { playlistId: c.pid, title: d.playlist.title, expected: d.items.map((t) => t.itemId),
            removeHidden: [], desired: kept.concat(more) });
        }
        done[c.made ? "made" : c.add ? "add" : "out"].push(c.name);
        if (!r.verified) odd.push(c.name);
        if (c.add) S.lastAddTo = String(r.playlistId || c.pid);
      } catch (e) { bad.push(`“${c.name}” (${e.message})`); }
    }
    const q = (l) => apcAnd(l.map((n) => `“${n}”`));
    const said = [done.made.length && `Made ${q(done.made)} with ${them}`, done.add.length && `Added to ${q(done.add)}`,
      done.out.length && `Taken out of ${q(done.out)}`].filter(Boolean).join(". ");
    toast((said ? said + (odd.length ? "" : " ✓") : "") +
      (odd.length ? `${said ? ". " : ""}The read-back didn't match for ${q(odd)}. Please check ${odd.length === 1 ? "it" : "them"} in the editor.` : "") +
      (bad.length ? `${said || odd.length ? " " : ""}Couldn't change ${bad.join(", ")}.` : "") || "Nothing needed changing", bad.length || odd.length ? 9000 : 5000);
    if (said || odd.length) {
      await loadPlaylists().catch(() => {});
      if (S.pv?.kind === "playlist" && S.pv.pid) openView(S.pv.pid, true);
    }
  }
  for (const v of later) {                               // (one by one: a service may ask which song it is)
    if (v.startsWith("phone:")) await window.lmAddTo(v, tracks);
    else { const svc = v.match(/^(tidal|ytm|spotify):(.+)$/); if (svc) await extAdd(svc[1], svc[2], tracks); }
  }
}
// (“A”, “B” and “C”)
const apcAnd = (l) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`;
// (addChecks' wait: the line under the song, and what Done did)
const waitNote = (w) => w.album ? `${plural(w.album, "song")}, in ${w.order || "the album's order"}. The ones you have go straight in; the rest are ` +
  `downloaded from ${w.svc} first and go in once they're in your library, usually within a few minutes. Songs already in a playlist stay where they are.` +
  (w.skip ? ` ${plural(w.skip, "song")} can't be downloaded, so ${w.skip === 1 ? "it's" : "they're"} left out.` : "")
  : `You don't have this song yet, so it's downloaded from ${w.svc} first. ` +
  "Tick a playlist and it goes in once it's in your library, usually within a few minutes.";
// What became of it (POST /api/playlists/<pid>/tidal or /ytm), in plain words. A song already downloading or
// downloaded isn't downloaded again (app.tidarr_download, ytdl.request): this one waits for that same download.
// pl: the playlists it was asked into, as said (the first one's answer says how the download went).
function waitSay(r, w, pl = `“${r.title}”`) {
  if (r.album) return waitSayAlbum(r, w, pl);
  const song = `“${w.title}”`, dl = r.download || {};
  if (r.already) return `${song} is already in ${pl}`;
  if (r.added) return r.verified ? `Added ${song} to ${pl} ✓` : `Added ${song} to ${pl}, but the read-back didn't match. Please check it.`;
  const later = `It'll be added to ${pl} once it's in your library.`;
  if (dl.queued) return `Downloading ${song} from ${w.svc}. ${later}`;
  if (dl.repeats?.some((x) => x.failed)) return `${song} couldn't be downloaded before, so it isn't tried again. ${pl}'s page says what happened.`;
  if (dl.repeats?.length) return `${song} was downloaded before, so it isn't downloaded again. ${later} If it doesn't show up, look in Recently Downloaded.`;
  const done = Object.values(dl.states || {}).some((s) => s === "finished");
  return `${song} is already ${done ? "downloaded" : "downloading"}, so it isn't downloaded twice. ${later}`;
}
// A Tidal or YouTube Music album into a playlist (2026-12-08: tidal.js tdrAlbumAddToPlaylist, ytmfind.js
// ytmAlbumAddPl). The same tick list as a service song's, and each song in turn through that song's own call
// (post(pid, t, where): POST /api/playlists/<pid>/tidal or /ytm): the library's go straight in, the rest download
// and wait. Each goes after the one before it ("after": that song's ratingKey, or waitKey(t) - "t:<its waiting
// id>" - while it waits: tidalwait.anchor), so the album keeps its order whichever arrives first. One already in
// the playlist stays where it is, and the next goes after the one before that.
async function svcAlbumAdd(d, { svc, items, skip, post, waitKey, order, download }) {
  if (!(S.playlists || []).some((p) => !p.smart && !p.readOnly)) return toast("You have no playlists to add it to yet");
  await addChecks([], { title: d.title, svc, album: items.length, skip, order, download, add: async (pid) => {
    const r = { album: true, title: "", added: 0, unsure: 0, already: 0, waiting: 0, failed: [], have: [] };
    let after = null, first = null;                   // (null: the first goes at the end, "end": true)
    for (const t of items) {
      try {
        const x = await post(pid, t, after ? { after } : { end: true });
        r.title = x.title || r.title;
        // (where it already was: the next goes after the last one put. Your copy of it, there already: one to offer
        // to download anyway, 2026-12-09)
        if (x.already) { r.already++; if (elseCopy(t)) r.have.push(t); continue; }
        if (x.added) { x.verified ? r.added++ : r.unsure++; after = t.lib?.ratingKey ? String(t.lib.ratingKey) : null; }
        else { r.waiting++; after = waitKey(t); }
      } catch (e) {
        first ??= e;
        if (/already waiting/i.test(e.message)) { r.already++; after = waitKey(t); }
        else r.failed.push(`“${t.title}” (${e.message})`);
      }
    }
    if (r.failed.length === items.length) throw first;  // (none went: the playlist's trouble, said as one song's)
    return r;
  } });
}
// (a service's song whose library copy, if the page knows it, is on another release - its single's, say - or not known:
// one worth downloading anyway. One whose copy is from this same album isn't: that would be a second copy)
const elseCopy = (t) => !t.lib || svcAlbumKey(t.lib.album) !== svcAlbumKey(t.album);
const svcAlbumKey = (a) => String(a || "").toLowerCase().replace(/\s*[([][^)\]]*[)\]]\s*/g, " ").replace(/\s+-\s+(single|ep)\s*$/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// An artist's songs from several releases (2026-12-08: Tidal's and YouTube Music's, for Add to Playlist), each once:
// the same title and length within 3 s, as artistTracks. Albums fetched 4 at a time; get(x) -> its songs.
async function releasesSongs(rels, get) {
  const each = new Array(rels.length), bad = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, rels.length) }, async () => {
    while (next < rels.length) { const i = next++; try { each[i] = await get(rels[i]); } catch (e) { each[i] = []; bad.push(rels[i].title); } }
  }));
  const seen = new Map(), name = (t) => (t.title || "").toLowerCase().replace(/\s+/g, " ").trim();
  return { bad, songs: each.flat().filter((t) => {
    const n = name(t), ds = seen.get(n) || [], dur = t.duration || 0;
    if (ds.some((x) => Math.abs(x - dur) <= 3000)) return false;
    seen.set(n, ds.concat([dur])); return true;
  }) };
}
// (an album's or artist's, svcAlbumAdd: what became of its songs in one playlist)
function waitSayAlbum(r, w, pl) {
  const bits = [r.added && `${plural(r.added, "song")} added${r.unsure ? "" : " ✓"}`,
    r.unsure && `${plural(r.unsure, "song")} added, but the read-back didn't match (please check it)`,
    r.waiting && `${plural(r.waiting, "song")} downloading from ${w.svc}, going in once ${r.waiting === 1 ? "it's" : "they're"} in your library`,
    r.already && `${plural(r.already, "song")} already there`,
    r.failed.length && `couldn't add ${r.failed.join(", ")}`].filter(Boolean);
  return `“${w.title}” to ${pl}: ${bits.join("; ") || "nothing to add"}.`;
}
async function waitAll(todo, w) {
  const ok = [], bad = [];
  if (w.album) toast(`Adding “${w.title}”…`, 180000);    // (a song at a time: a while for a long one)
  for (const c of todo.filter((x) => x.add)) {
    try { ok.push([await w.add(c.pid), c.name, c.pid]); S.lastAddTo = c.pid; }
    catch (e) { bad.push(`“${c.name}” (${e.message})`); }
  }
  // (said by what became of it in each: one line for the lot used the first playlist's answer for all of them,
  // "already in A and B" when B had just had it added: audit 4 Dec)
  const how = (r) => r.already ? "already" : r.added ? (r.verified ? "added" : "unsure") : "later";
  const msg = w.album ? ok.map(([r, n]) => waitSayAlbum(r, w, `“${n}”`)).join(" ") : ["added", "unsure", "already", "later"].map((h) => {
    const g = ok.filter(([r]) => how(r) === h);
    return g.length ? waitSay(g[0][0], w, apcAnd(g.map(([, n]) => `“${n}”`))) : "";
  }).filter(Boolean).join(" ");
  const no = bad.length ? `Couldn't add it to ${bad.join(", ")}.` : "";
  // Already in the playlist (the library's copy of it is: its single's, say), and nothing downloaded for it: offered
  // to download it from the service anyway (2026-12-09, the user: "the download should still have the option to
  // continue"). w.download(songs): the service's own download, which asks first about one downloaded before.
  const have = !w.download ? [] : w.album ? [...new Map(ok.flatMap(([r]) => r.have || []).map((t) => [String(t.id), t])).values()]
    : ok.some(([r]) => r.already) && w.song && elseCopy(w.song) ? [w.song] : [];
  const act = have.length ? [have.length === 1 && !w.album ? "Download Anyway" : `Download ${have.length} Anyway`, () => w.download(have.filter(Boolean))] : undefined;
  toast([msg, no].filter(Boolean).join(" "), act ? 12000 : ok.some(([r]) => r.waiting) || bad.length ? 9000 : 5000, act);
  if (ok.some(([r]) => r.added)) await loadPlaylists().catch(() => {});
  // (the playlist that's open, if it went in there: shown with it, as before the tick list - audit 4 Dec. A song that
  // waits for its download too: read again, its "Waiting for Download" box shows, and with it the minute's look that
  // puts it in once it's come - audit 2026-12-11, the usual case for a song you haven't got). Read again in place
  // (pvReload: Find, the sort, the scroll and any selection kept), not opened afresh.
  const went = (r) => !!(r.added || r.waiting || !r.already);
  const here = S.pv?.kind === "playlist" && S.pv.pid;
  if (here && ok.some(([r, , pid]) => went(r) && String(pid) === String(here))) await pvReload().catch(() => {});
}

// Add to one of the owner's playlists on a service, straight away. The server finds each
// song there; any it isn't sure of come back to pick from first (nothing is added until then).
async function extAdd(svc, id, tracks, picks = {}) {
  const sv = SVC[svc];
  const name = S.ext[svc].find((p) => p.id === id)?.name || `the ${sv.name} playlist`;
  const slow = setTimeout(() => toast(`Finding the song${tracks.length === 1 ? "" : "s"} on ${sv.name}…`, 180000), 400);
  let r;
  try { r = await api(`/api/${svc}/lists/${encodeURIComponent(id)}/add`, { ratingKeys: tracks.map((t) => t.ratingKey), picks }); }
  catch (e) { clearTimeout(slow); $("#toast").hidden = true; return toast(`Couldn't add to ${sv.name}: ` + e.message, 8000); }
  clearTimeout(slow); $("#toast").hidden = true;
  S.lastAddTo = `${svc}:${id}`;
  if (r.choose) {
    const more = await extPick(svc, r.choose, r.none, name);
    return more && extAdd(svc, id, tracks, { ...picks, ...more });
  }
  const titles = (l) => l.map((x) => `“${x.title ?? x}”`).join(", ");
  const parts = [];
  if (r.already) parts.push(`${plural(r.already, "song")} already there`);
  if (r.none.length) parts.push(`not on ${sv.name}: ${titles(r.none)}`);
  if (r.unavailable.length) parts.push(`${sv.name} won't play here: ${titles(r.unavailable)}`);
  const head = r.added ? `Added ${plural(r.added, "song")} to “${r.playlist}” on ${sv.name}` : `Nothing added to “${r.playlist}”`;
  toast(r.verified ? head + (r.added ? " ✓" : "") + (parts.length ? ` (${parts.join("; ")})` : "")
    : `${head}, but the read-back didn't show them all. Please check it on ${sv.name}.`, parts.length || !r.verified ? 9000 : 5000);
  if (S.server) loadExtLists(); else loadExt(svc, true);   // its count has changed (someone else's: just theirs)
  if (S.pv?.kind === "ext" && S.pv.svc === svc && S.pv.extId === id) openExt(svc, id);
}
// Pick the service's song for each one it wasn't sure of: {ratingKey: id, or null to leave it out}
async function extPick(svc, songs, none, name) {
  const sv = SVC[svc];
  const song = (s) => `<div class="td-card"><div><b>${esc(s.title)}</b><br><span class="muted small">${esc(s.artist)} · ${esc(s.album)} · ${fmtDur(s.duration)}</span></div>
    ${s.cands.map((c) => `<label class="td-cand"><input type="radio" name="tp${esc(s.ratingKey)}" value="${esc(c.id)}" ${c.id === s.id ? "checked" : ""}>
      <span class="td-main"><span class="td-t">${esc(c.title)}</span>
        <span class="muted small">${esc(c.artist)} · ${esc(c.album)} · ${fmtDur(c.duration)}${c.explicit ? " · Explicit" : ""}</span></span>
      <a class="find-link" href="${esc(sv.track(c.id))}" target="_blank" rel="noopener" title="Listen on ${sv.name}">Listen ↗</a></label>`).join("")}
    <label class="td-cand"><input type="radio" name="tp${esc(s.ratingKey)}" value=""><span class="td-main"><span class="td-t">Don't add this one</span></span></label></div>`;
  const body = await dialog(`Which Song on ${sv.name}?`, `<div class="td-page">
    <p class="small">${sv.name} has more than one song that could be ${songs.length === 1 ? "this one" : "these"}. Pick the right one${songs.length === 1 ? "" : "s"} to add to “${esc(name)}”. Listen ↗ opens it on ${sv.name}. Your pick is also used for your ${sv.name} backups.</p>
    ${songs.map(song).join("")}
    ${none.length ? `<p class="small muted">Not on ${sv.name}, so not added: ${none.map((x) => `“${esc(x.title)}”`).join(", ")}</p>` : ""}</div>`, { ok: "Add" });
  if (!body) return null;
  return Object.fromEntries(songs.map((s) => [s.ratingKey, body.querySelector(`input[name="tp${CSS.escape(s.ratingKey)}"]:checked`)?.value || null]));
}

// ---------------------------------------------------------------- browse library
// Artists > artist page (sections like Plex: Albums, Singles & EPs, …) > album tracks.
S.br = { stack: [{ view: "artists" }], cache: new Map() };
const thumbUrl = (p, s = 120) => `/api/thumb?u=${encodeURIComponent(p)}&s=${s}`;
const art = (p, cls = "") => p ? `<img class="art ${cls}" loading="lazy" decoding="async" alt="" src="${thumbUrl(p)}">` : `<span class="art ${cls}"></span>`;

$("#drawerTabs").onclick = (ev) => {
  const b = ev.target.closest("button[data-tab]"); if (b) showDrawerTab(b.dataset.tab);
};
function showDrawerTab(tab) {
  S.drawerTab = tab;
  for (const b of $("#drawerTabs").children) b.classList.toggle("on", b.dataset.tab === tab);
  $("#tabSearch").hidden = tab !== "search";
  drawerHead(false);
  if (tab === "browse") mountBrowse("drawer");
  else { $("#tabBrowse").hidden = true; $("#searchBox").focus(); }
}
// One browser, moved between the home page and the Add tracks drawer, so it keeps its place.
const brScroll = () => scrollerOf($("#brBody")).scrollTop;      // (pagehead.js)
function mountBrowse(where) {
  const pane = $("#tabBrowse");
  const host = where === "home" ? $("#homeBrowse") : $("#drawer");
  if (pane.parentNode !== host) {
    const scroll = brScroll();
    host.appendChild(pane);
    S.br.stack[S.br.stack.length - 1].scroll = scroll;
  }
  pane.hidden = false;
  renderBrowse();
}

async function brGet(path) {
  if (!S.br.cache.has(path)) S.br.cache.set(path, await api(path));
  return S.br.cache.get(path);
}
function brGo(level) {
  const top = S.br.stack[S.br.stack.length - 1];
  if (top.view === level.view && top.key === level.key) return;   // (clicked again while it loads)
  top.scroll = brScroll();
  S.br.stack.push(level); renderBrowse(0);
}
function brBack(depth) { S.br.stack.length = depth + 1; renderBrowse(); }

function renderBrowse(scroll) { return (S.br.done = renderBrowse1(scroll)); }   // (the latest one: navRestore waits for it)
async function renderBrowse1(scroll) {
  const cur = S.br.stack[S.br.stack.length - 1];
  const seq = (S.br.seq = (S.br.seq || 0) + 1);
  const q = $("#brFilter").value.trim();
  mvOnlyShow();
  const rootLabel = q.length >= 2 ? `Search “${q}”` : "Artists";
  // (a page of Tidal's is marked in the crumbs too, so it's plain where you are: tidal.js tdrBadge)
  const crumbMark = (l) => (String(l.view || "").startsWith("tdr") && typeof tdrBadge === "function" ? tdrBadge()
    : String(l.view || "").startsWith("ytm") ? `<span class="src-tag ytm in-row" title="On YouTube Music">YT Music</span>` : "");
  $("#brCrumbs").innerHTML = S.br.stack.map((l, i) => i === S.br.stack.length - 1
    ? `<span>${esc(l.label || rootLabel)}${crumbMark(l)}</span>` : `<a href="#" data-depth="${i}">${esc(l.label || rootLabel)}</a>${crumbMark(l)}`).join(" › ");
  const body = $("#brBody");
  let html;
  S.br.failed = false;
  // a page that's slow to come (Tidal's, mostly): say so, rather than leave the last one up
  const slow = setTimeout(() => {
    if (seq === S.br.seq) body.innerHTML = `<p class="muted">Loading${cur.view.startsWith("tdr") ? " from Tidal" : cur.view.startsWith("ytm") ? " from YouTube Music" : ""}…</p>`;
  }, 150);
  const phone = typeof lmRender === "function" && cur.view.startsWith("lm");   // (On This Phone, local.js: no connection needed)
  if (S.offline && !phone) {
    clearTimeout(slow);
    const local = typeof lmRow === "function", find = cur.view === "artists" && q.length >= 2;
    const slot = find && local ? lmFindSlot(q) : "";
    body.innerHTML = (cur.view === "artists" && local && !find ? lmRow() : "") + slot +
      `<p class="muted">The music library needs a connection${!local ? "" : lmWords(!find ? ": songs on this phone still play"
        : slot ? ": only songs on this phone are searched" : ". To find songs on this phone, turn on Settings › Search Music on This Phone")}. Downloaded playlists and albums are in the list${isPhone() ? "" : " on the left"}.</p>`;
    if (slot) lmFind(q);
    return;
  }
  try {
    if (phone) html = await lmRender(cur);
    else if (cur.view === "artists") html = q.length >= 2 ? brSearch(await brGet("/api/browse/search?q=" + encodeURIComponent(q) + (mvBr() ? "&mv=1" : "")), q)
      : (typeof rdRow === "function" ? rdRow() : "") + folRow() + fyRow() + (typeof lmRow === "function" ? lmRow() : "") + brArtists(await brGet("/api/browse/artists"));   // (Recently Downloaded, the owner's: recent.js; Following: tidal.js; Made for You: foryou.js; On This Phone: local.js)
    else if (cur.view === "artist") html = brArtist(await brGet(`/api/browse/artist/${cur.key}`));
    else if (cur.view === "following") html = folPage(await api("/api/follow"));   // (tidal.js)
    else if (cur.view === "foryou" || cur.view.startsWith("fy")) html = await fyRender(cur);   // (Made for You: foryou.js)
    else if (cur.view.startsWith("rd")) html = await rdRender(cur);   // (Recently Downloaded, the owner's: recent.js)
    else if (cur.view === "tdrArtist") html = tdrArtistPage(await brGet(`/api/tidarr/artist?id=${cur.key}`));   // (Tidal's: tidal.js)
    else if (cur.view === "tdrAlbum") html = tdrAlbumPage(await brGet(`/api/tidarr/album?id=${cur.key}`));
    else if (cur.view === "ytmAlbum") html = ytmAlbumPage(await brGet(`/api/ytmfind/album/${encodeURIComponent(cur.key)}`));   // (YouTube Music's: ytmfind.js)
    else if (cur.view === "ytmArtist") html = ytmArtistPage(await brGet(`/api/ytmfind/channel/${encodeURIComponent(cur.key)}`));
    else html = brAlbum(await brGet(`/api/browse/album/${cur.key}`));
  } catch (e) { html = `<p class="muted">${esc(e.message)}</p>`; S.br.failed = true; }
  clearTimeout(slow);
  if (seq !== S.br.seq) return;
  const typing = window.ArtistFind?.hold();
  body.innerHTML = html;
  phWrap(body);                        // (its top apart from what scrolls under it: pagehead.js)
  topSearchShow();
  if (cur.view === "artist" && !S.br.failed && !S.pickFor && playerBrowse()) {
    window.TopTracks?.show(cur.key, body);   // (their most popular songs, under the header: toptracks.js)
    MV.artistSection(cur.key, body);   // (mv.js)
    tdrLibArtist(cur.key, body);       // (what Tidal has of theirs that the library hasn't: tidal.js)
    if (typeof ytmLibArtist === "function") ytmLibArtist(cur.key, body);   // (and YouTube Music's: ytmfind.js)
  }
  if (cur.view === "artists" && q.length >= 2) { bkFind(q); tdrFind(q); if (typeof lmFind === "function") lmFind(q); if (typeof ytmFind === "function") ytmFind(q); }   // (books too: books.js; Tidal's, with Tidarr: tidal.js; the phone's: local.js)
  else if (tdrOnPage()) tdrWatchShown();
  window.ArtistFind?.show(cur, body);   // (an artist's page: the box that searches only theirs, artistfind.js)
  typing?.();
  scrollerOf(body).scrollTop = scroll ?? cur.scroll ?? 0;
  if ($("#tabBrowse").parentNode === $("#homeBrowse")) navRecord();  // a page of its own (not Add tracks)
  if (cur.focus) {   // came from a track's title: show that track
    const li = body.querySelector(`.play[data-play="${cur.focus}"]`)?.closest("li");
    cur.focus = null;
    if (li) { li.scrollIntoView({ block: "center" }); li.classList.add("flash"); }
  }
  markPlaying();
}

// ---- View (2026-11-18, the owner's ask): as Windows Explorer's - List, Tiles, Grid, Large Grid - for the
// library's pages, the playlists where they're a page (a phone's list, a computer's full window) and the
// books. Each kind keeps its own, on this device (a phone and a computer want different ones). The pages
// draw the same rows whichever it is; style.css lays them out (body's data-vm-*), and in the grids the
// pictures are fetched bigger (vmArt).
const VM_KINDS = { lib: "vmLib", pl: "vmPl", books: "vmBooks" };
const VM_MODES = [["list", "List"], ["tiles", "Tiles"], ["grid", "Grid"], ["large", "Large Grid"]];
const VM_ICON = {
  list: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  tiles: '<rect x="3" y="4" width="5" height="5" rx="1"/><rect x="3" y="15" width="5" height="5" rx="1"/><path d="M11 6.5h10M11 17.5h10"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  large: '<rect x="3" y="3" width="18" height="12" rx="1.5"/><path d="M3 19h18"/>',
};
function vmGet(k) {
  try { const v = localStorage.getItem("ppe.vm." + k); if (VM_MODES.some(([m]) => m === v)) return v; } catch {}
  return "tiles";
}
const vmName = (k) => VM_MODES.find(([m]) => m === vmGet(k))[1];
const vmIcon = (m) => `<svg viewBox="0 0 24 24" aria-hidden="true">${VM_ICON[m]}</svg>`;
const vmBtn = (k) => `<button type="button" class="ghost icon js-vm" data-vm="${k}" aria-label="View: ${vmName(k)}" title="View: ${vmName(k)}">${vmIcon(vmGet(k))}</button>`;
// in the grids, the pictures' bigger sizes (the server's: 60, 120, 240, 480); back to their own out of them
const VM_ROOTS = { lib: "#brBody", pl: "#plList", books: "#bkPage" };
function vmArt(k) {
  const root = $(VM_ROOTS[k]); if (!root) return;
  const m = vmGet(k), s = m === "large" ? "480" : m === "grid" ? "240" : "";
  for (const img of root.querySelectorAll('img[src*="/api/thumb?"]')) {
    const was = img.getAttribute("src");
    if (s && !img.dataset.vmS) img.dataset.vmS = (was.match(/[?&]s=(\d+)/) || [])[1] || "120";
    const now = s ? was.replace(/([?&]s=)\d+/, "$1" + s) : img.dataset.vmS ? was.replace(/([?&]s=)\d+/, "$1" + img.dataset.vmS) : was;
    if (now !== was) img.setAttribute("src", now);
  }
}
function vmApply() {
  for (const [k, d] of Object.entries(VM_KINDS)) { document.body.dataset[d] = vmGet(k); vmArt(k); }
  for (const b of document.querySelectorAll(".js-vm")) {
    b.innerHTML = vmIcon(vmGet(b.dataset.vm));
    b.title = `View: ${vmName(b.dataset.vm)}`; b.setAttribute("aria-label", b.title);
  }
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest(".js-vm"); if (!b) return;
  ev.stopPropagation();
  const k = b.dataset.vm, on = vmGet(k);
  popMenu(b, VM_MODES.map(([m, label]) => [`${m === on ? "✓ " : " "}${label}`, () => {
    try { localStorage.setItem("ppe.vm." + k, m); } catch {}
    vmApply();
  }]));
});
// (each page drawn again: its pictures at the grid's size)
for (const k of Object.keys(VM_ROOTS)) {
  const root = $(VM_ROOTS[k]);
  if (root) new MutationObserver(() => { if (vmGet(k) === "grid" || vmGet(k) === "large") vmArt(k); }).observe(root, { childList: true, subtree: true });
}
vmApply();

// (in the player, a play button on the cover, showing on hovering the row, as Plexamp's: what = "ar:<key>" or "al:<key>")
const rowArt = (thumb, cls, what, title) => playerBrowse()
  ? `<span class="art-pw">${art(thumb, cls)}<button type="button" class="row-play" data-rowplay="${what}" aria-label="Play ${esc(title)}" title="Play"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg></button></span>`
  : art(thumb, cls);
const artistRow = (a) => `<div class="br-row" data-artist="${a.key}" data-label="${esc(a.title)}">${rowArt(a.thumb, "round", "ar:" + a.key, a.title)}` +
  `<div class="meta"><div>${esc(a.title)}</div><div class="muted small">${plural(a.albums, "release")}</div></div>` +
  // (16 Dec, the user's ask: an artist's ⋮ too, with Follow Artist)
  (playerBrowse() ? `<button class="ghost more" data-armore="${a.key}" title="More" aria-label="More options">⋮</button>` : "") +
  `<span class="chev">›</span></div>`;
// (2026-12-08, the owner's ask, as Tidal's and YouTube Music's: in the player, a tap shows the album's songs
// under its row, and its page is in its ⋮, Go to Album Page. Edit Mode and picking still open the page)
const albumRow = (a, sub) => { const open = playerBrowse() && S.alOpen.has(String(a.key));
  return `<div class="br-row${playerBrowse() ? " al-row" : ""}" data-album="${a.key}" data-label="${esc(a.title)}"${a.artist ? ` data-al-by="${esc(a.artist)}" data-al-bykey="${esc(a.artistKey || "")}"` : ""}${playerBrowse() ? ` aria-expanded="${open}" title="${open ? "Hide its songs" : "Show its songs"}"` : ""}>${rowArt(a.thumb, "", "al:" + a.key, a.title)}` +
  `<div class="meta"><div>${esc(a.title)}${Offline.list("al-" + a.key) ? `<span class="dl-mark" title="Downloaded">↓</span>` : ""}</div><div class="muted small">${sub}</div></div>` +
  (S.pickFor || playerBrowse() ? "" : `<button class="ghost" data-addalbum="${a.key}" title="Add the whole release${S.ed ? "" : " to a playlist"}">+ Add${S.ed ? "" : "…"}</button>`) +
  // (12 Dec, the owner's ask: + Playlist on an album's row too, left of its ⋮ - the whole album, as the ⋮'s item)
  (playerBrowse() && !S.offline ? `<button class="ghost small" data-alb-addpl="${a.key}" aria-label="Add Album to Playlist" title="Add the whole album to a playlist">${ICON.plAdd}<span class="hide-m"> Playlist</span></button>` : "") +
  (playerBrowse() ? `<button class="ghost more" data-albmore="${a.key}" title="More" aria-label="More options">⋮</button>` : "") +
  `<span class="chev">${playerBrowse() ? (open ? "▾" : "▸") : "›"}</span></div>` + (open ? alSongs(a.key) : ""); };
// an album's songs, under its row (albumRow), as on its page: tap or double-click plays on through the album
S.alOpen = new Set();
const alSongs = (key) => {
  key = String(key);
  const d = S.br.cache.get(`/api/browse/album/${key}`);
  const wrap = (inner) => `<ul class="results al-inal" data-al-inalbum="${esc(key)}">${inner}</ul>`;
  if (d && !Array.isArray(d.tracks)) { S.br.cache.delete(`/api/browse/album/${key}`); return wrap(`<li class="muted small">Couldn't get its songs. Tap the album to try again.</li>`); }
  if (!d) { setTimeout(() => alLoad(key), 0); return wrap(`<li class="muted small">Getting its songs…</li>`); }
  return wrap(mvCut(d.tracks).map((t) => alTrkRow(t, d.album)).join("") || `<li class="muted small">None of these songs has a music video.</li>`);
};
const alLoading = new Set();
async function alLoad(key) {
  if (alLoading.has(key)) return;
  alLoading.add(key);
  let err = null;
  try { await brGet(`/api/browse/album/${key}`); } catch (e) { err = e.message; }
  alLoading.delete(key);
  for (const ul of document.querySelectorAll(`[data-al-inalbum="${CSS.escape(key)}"]`))
    ul.outerHTML = err ? `<ul class="results al-inal" data-al-inalbum="${esc(key)}"><li class="muted small">${esc(err)}</li></ul>` : alSongs(key);
}
function alToggle(key) {
  key = String(key);
  const on = !S.alOpen.has(key);
  on ? S.alOpen.add(key) : S.alOpen.delete(key);
  for (const row of document.querySelectorAll(`.al-row[data-album="${CSS.escape(key)}"]`)) {
    row.nextElementSibling?.matches?.("[data-al-inalbum]") && row.nextElementSibling.remove();
    if (on) row.insertAdjacentHTML("afterend", alSongs(key));
    const c = row.querySelector(".chev"); if (c) c.textContent = on ? "▾" : "▸";
    row.setAttribute("aria-expanded", on);
    row.title = on ? "Hide its songs" : "Show its songs";
  }
}
const addLabel = (inList) => (S.pickFor ? "Use" : inList ? "In list" : S.ed ? "Add" : "Add to…");
// the browser on the player's home page: play buttons and a ⋮ menu instead of Add
const playerBrowse = () => (S.app === "play" || drawerSideOn()) && !S.ed && !S.pickFor;   // (and the search beside a Services page)
const trackAction = (t, i, inList) => playerBrowse() ? moreBtn(t.ratingKey)
  : `<button data-t="${i}" ${inList ? "disabled" : ""}>${addLabel(inList)}</button>`;
const albumDl = (key) => { const d = S.br.cache.get(`/api/browse/album/${key}`); return d && dlState("al-" + key, d.tracks); };

function brArtists(list) {
  if (mvBr() && MVS.artists) list = list.filter((a) => MVS.artists.has(String(a.key)));
  S.br.artists = list;
  return list.map(artistRow).join("");
}
// search box: artists, albums and songs by their own names
let brTimer;
$("#brFilter").oninput = () => {
  clearTimeout(brTimer);
  brTimer = setTimeout(() => { S.br.stack.length = 1; renderBrowse(0); }, 200);  // results replace whatever page was open
};

// The header's library search, on every page (as Plex has it): its words become the
// library's search. From elsewhere in the player it goes to the library; in the Editor, with
// a playlist open, to Add tracks' library; where the header's tight, the magnifier opens it
// over the header.
const tsInput = $("#tsInput");
let tsTimer;
tsInput.oninput = () => { clearTimeout(tsTimer); tsTimer = setTimeout(() => topSearch(tsInput.value.trim() ? tsInput.value : ""), 250); };
tsInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { tsInput.value ? (tsInput.value = "", tsInput.oninput()) : closeTopSearch(); }
  else if (e.key === "Enter") { clearTimeout(tsTimer); topSearch(tsInput.value); if (isTouch()) tsInput.blur(); }
});
tsInput.addEventListener("blur", () => { if (!tsInput.value.trim()) setTimeout(closeTopSearch, 150); });
$("#tsOpen").onclick = () => { document.body.classList.add("ts-open"); tsInput.focus(); };
$("#tsClose").onclick = () => closeTopSearch();
function closeTopSearch() { document.body.classList.remove("ts-open"); }
// Now Playing's search (top left, computers only: style.css .np-search): a moment after typing stops, or on
// Enter, Now Playing closes and the words go to the header's box above, focused with the caret at the end, so
// typing carries straight on there and the library's own search shows the results (Play, Add to Queue and the
// rest as ever). Escape clears it (the hand-over too), then leaves it; the next Escape closes Now Playing as usual. Space and the
// other keys type, as in any box (the player's shortcuts skip boxes).
const npSearch = $("#npSearch");
let npsTimer;
function npSearchGo() {
  clearTimeout(npsTimer);
  const q = npSearch.value;
  if (!q.trim()) return;
  npSearch.value = "";
  closeNowPlaying();
  clearTimeout(tsTimer);
  tsInput.value = q;
  if (!tsInput.offsetParent) document.body.classList.add("ts-open");   // (a tight header: its box opened over it)
  tsInput.focus();
  tsInput.setSelectionRange(q.length, q.length);
  topSearch(q);
}
npSearch.oninput = () => { clearTimeout(npsTimer); npsTimer = setTimeout(npSearchGo, 450); };
npSearch.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); clearTimeout(npsTimer); npSearch.value ? (npSearch.value = "") : npSearch.blur(); }
  else if (e.key === "Enter") { e.preventDefault(); npSearchGo(); }
});
npSearch.addEventListener("blur", () => { clearTimeout(npsTimer); npSearch.value = ""; });
async function topSearch(q) {
  if (S.app === "edit" && S.ed) {
    $("#drawer").hidden = false;
    drawerHead(false);
    $("#brFilter").value = q;
    S.br.stack.length = 1;
    if (S.drawerTab !== "browse" || $("#tabBrowse").parentNode !== $("#drawer")) return showDrawerTab("browse");
    return renderBrowse(0);
  }
  const before = $("#brFilter").value;
  $("#brFilter").value = q;
  if (libShown() || (!isPhone() && S.app === "play" && !$("#viewLibrary").hidden && !plFull())) {
    S.br.stack.length = 1;
    return renderBrowse(0);
  }
  // (a computer, from another page in Player Mode, Books or Services: the search beside it, the page left as it is;
  // emptied, it goes. Edit Mode's other pages and phones go to the library as before.)
  if (!isPhone() && S.app !== "edit") {
    $("#brFilter").value = q;
    S.br.stack.length = 1;
    if (!q.trim()) { if (drawerSideOn()) $("#drawer").hidden = true; return; }
    $("#drawer").hidden = false;
    drawerHead(true);
    return mountBrowse("drawer");
  }
  // (from another tab - the Playlists page across the window too, where the results used to be drawn out of sight
  // under it: where that tab was, kept for its button, with how far down)
  tabKeep();
  S.br.stack.length = 1;
  if (!(await goLibrary())) $("#brFilter").value = before;    // (stayed: the Editor's changes kept)
}
// (and back the other way: the box shows the library's search as it is, after back/forward)
function topSearchShow() {
  if (document.activeElement !== tsInput && $("#tabBrowse").parentNode === $("#homeBrowse")) tsInput.value = $("#brFilter").value;
}

// The music services' sections under the library's search ("On Tidal", "On YouTube Music", 2026-11-28): each folds
// away from its heading (this device remembers which), and a folded one isn't asked until it's opened. Folded until
// opened (4 Dec): kept as 0 once opened, 1 folded. A library artist's On Tidal and On YouTube Music too ("tidalArtist",
// "ytmArtist": 7 Dec, the owner's ask: left open, every artist's opens; folded, every artist's stays folded).
const SVC_FOLD = "ppe.svcFold";
function svcFolded(k) { try { return JSON.parse(localStorage.getItem(SVC_FOLD) || "{}")[k] !== 0; } catch { return true; } }
function svcSetFold(k, on) {
  try { const o = JSON.parse(localStorage.getItem(SVC_FOLD) || "{}"); o[k] = on ? 1 : 0; localStorage.setItem(SVC_FOLD, JSON.stringify(o)); } catch {}
}
const svcHead = (k, title, extra = "") => { const f = svcFolded(k);
  return `<h4 class="br-sec svc-fold" data-svc-fold="${k}" role="button" tabindex="0" aria-expanded="${!f}" title="${f ? "Show" : "Hide"} ${esc(title.replace(/^On /, ""))}'s results">` +
    `<span class="svc-chev" aria-hidden="true">${f ? "▸" : "▾"}</span>${esc(title)}${f ? ` <span class="muted small">hidden: not searched</span>` : extra}</h4>`; };
function svcFoldToggle(h) {
  const k = h.dataset.svcFold, q = ($("#brFilter")?.value || "").trim();
  svcSetFold(k, !svcFolded(k));
  if (k === "tidal") tdrFind(q);
  else if (k === "ytm" && typeof ytmFind === "function") ytmFind(q);
}
document.addEventListener("click", (ev) => { const h = ev.target.closest("[data-svc-fold]"); if (h) svcFoldToggle(h); });
// Plex's own results, where they're shown with Tidal's or YouTube Music's (31 Dec 2026, the user's ask): "On Plex" over
// them folds them away as those two do, open until it's folded. The person's own (prefs "plexShut": the places folded),
// so it's the same on every device, and kept on this device too. Two places, as the services have: "search" (the library's
// search wherever it's shown, and a party's) and "artist" (an artist's page and the search on it), so folding the search
// doesn't open every artist with their albums away. Always drawn, only hidden (style.css .plex-shut), so nothing's asked
// again and ticked songs are still counted by the selection's bar. With neither service there, no heading: never hidden.
const PlexFold = (() => {
  const KEY = "ppe.plexShut";
  let shut = (() => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } })();
  const isShut = (k) => shut.includes(k);
  const inner = (k, n, what) => `<span class="svc-chev" aria-hidden="true">${isShut(k) ? "▸" : "▾"}</span>On Plex ` +
    `<span class="muted small">${isShut(k) ? "hidden: " : ""}${plural(n, what)}</span>`;
  const tip = (k) => `${isShut(k) ? "Show" : "Hide"} what Plex has`;
  const paint = () => {
    for (const h of document.querySelectorAll("[data-plex-fold]")) {
      const k = h.dataset.plexFold, b = h.firstElementChild;
      h.classList.toggle("plex-shut", isShut(k));
      b.setAttribute("aria-expanded", !isShut(k)); b.title = tip(k);
      b.innerHTML = inner(k, +h.dataset.n, h.dataset.what);
    }
  };
  const keep = (v) => { shut = v; try { v.length ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY); } catch {} paint(); };
  return {
    shut: isShut,
    // html under its heading: k the place, n how many there are of what
    wrap: (k, n, html, what = "result") => `<h4 class="br-sec plex-fold${isShut(k) ? " plex-shut" : ""}" data-plex-fold="${k}" data-n="${n}" data-what="${what}">` +
      `<button type="button" aria-expanded="${!isShut(k)}" title="${tip(k)}">${inner(k, n, what)}</button></h4>${html}<i class="plex-end" hidden></i>`,
    take(v) { keep(Array.isArray(v) ? v.filter((x) => typeof x === "string") : []); },
    toggle(k) {
      keep(isShut(k) ? shut.filter((x) => x !== k) : [...shut, k]);
      // (offline: kept, and sent once StormAmp's back, as the other prefs are)
      savePref({ plexShut: shut.length ? shut : null }).catch((e) => toast(`Kept on this device only: ${e.message}`, 6000));
    },
  };
})();
document.addEventListener("click", (ev) => { const h = ev.target.closest("[data-plex-fold] > button")?.parentNode; if (h) PlexFold.toggle(h.dataset.plexFold); });
// Find On YouTube Music on Tidal's album and artist pages, Find On Tidal on YouTube Music's album page (2026-12-18, the
// owner's ask): the library's search for it, that service's section opened if it was folded (kept open, as opening it
// by hand would), and scrolled to. svcFindBtn(svc, q): the button, or nothing where that service can't be searched.
const svcFindCan = (svc) => !S.offline && !S.pickFor && (svc === "tidal" ? !!S.can?.tidalSearch : !!S.can?.ytmSearch);
const svcFindBtn = (svc, q) => !svcFindCan(svc) || !String(q || "").trim() ? "" : `<button type="button" class="link-btn" data-find-on="${svc}" ` +
  `data-q="${esc(String(q).trim())}" title="Search ${svc === "tidal" ? "Tidal" : "YouTube Music"} for it">Find On ${svc === "tidal" ? "Tidal" : "YouTube Music"}</button>`;
function svcFindOn(svc, q) {
  if (svcFolded(svc)) svcSetFold(svc, false);
  $("#brFilter").value = q;
  S.br.stack.length = 1;
  renderBrowse(0);
  const t0 = Date.now(), id = svc === "tidal" ? "#brTidal" : "#brYtm";
  const look = () => { const el = $(id); if (el) el.scrollIntoView({ block: "start", behavior: "smooth" }); else if (Date.now() - t0 < 3000) setTimeout(look, 100); };
  setTimeout(look, 100);
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-find-on]");
  if (!b) return;
  ev.preventDefault(); ev.stopPropagation();
  svcFindOn(b.dataset.findOn, b.dataset.q);
}, true);
document.addEventListener("keydown", (ev) => {
  const h = (ev.key === "Enter" || ev.key === " ") && ev.target.closest?.("[data-svc-fold]");
  if (h) { ev.preventDefault(); svcFoldToggle(h); }
});

// a song found in the library, by the search or an artist page's own (artistfind.js): i, where it is in S.br.found.tracks
const brSongRow = (t, i, have) => `<li${playerBrowse() ? ` class="al-trk" data-play-row="${esc(t.ratingKey)}"` : ""}>${listArt(t)}<div class="meta"><div>${mvTag(t)}${esc(t.title)}</div><div class="muted small">${songLinks(t)}${t.year ? " · " + t.year : ""}</div></div>` +
  `<span class="muted small">${fmtDur(t.duration)}</span>${playBtn(t.ratingKey)}` +
  // (+ Playlist on every song result, as Tidal's and YouTube Music's have)
  (playerBrowse() && !S.offline ? `<button class="ghost small" data-br-addpl="${i}" aria-label="Add to Playlist" title="Add it to a playlist">${ICON.plAdd}<span class="hide-m"> Playlist</span></button>` : "") +
  `${trackAction(t, i, have.has(t.ratingKey))}</li>`;
function brSearch(d, q) {
  S.br.found = d;
  const [na, nal, nt] = d.totals;
  const more = (shown, total) => (total > shown ? ` <span class="muted small">first ${shown} of ${total}</span>` : ` <span class="muted small">${total}</span>`);
  const have = new Set(S.ed && !S.pickFor ? S.ed.rows.map((r) => r.t.ratingKey) : []);
  const svcs = mvBr() ? "" : tdrFindSlot(q) + (typeof ytmFindSlot === "function" ? ytmFindSlot(q) : "");   // (Tidal's and YouTube Music's: ytmfind.js)
  const sec = svcs ? "br-sec br-sub" : "br-sec";       // (under On Plex, as those two's are under theirs)
  let h = "", np = 0;
  // your playlists by title (in the player: elsewhere this is for adding songs), those
  // starting with it first
  if (playerBrowse() && !S.offline) {
    const lm = TF.matcher(q), lq = TF.fold(q), starts = (p) => TF.fold(p.title).startsWith(lq);
    const pls = (lm ? S.playlists.filter((p) => lm(p.title)) : [])
      .sort((a, b) => (starts(b) - starts(a)) || a.title.localeCompare(b.title));
    const shown = pls.slice(0, 20);
    np = pls.length;
    if (pls.length) h += `<h4 class="${sec}">Playlists${more(shown.length, pls.length)}</h4>` + shown.map((p) =>
      `<div class="br-row" data-openpl="${esc(p.id)}">${posterSrc(p, 120) ? `<img class="art" loading="lazy" decoding="async" alt="" src="${posterSrc(p, 120)}">` : `<span class="art"></span>`}` +
      `<div class="meta"><div>${esc(p.title)}</div><div class="muted small">${plural(p.count, "track")}${p.smart ? " · smart" : ""}</div></div><span class="chev">›</span></div>`).join("");
  }
  // nothing had every word, so the word that isn't in any of Plex's names (a featured artist,
  // usually) was left out: said once, above the results it did find
  let left = "";
  if ((na || nal || nt) && d.ignored?.length)
    left = `<p class="muted small">Nothing matches every word, so ${d.ignored.map((w) => `“${esc(w)}”`).join(" and ")} ` +
      `${d.ignored.length > 1 ? "were" : "was"} left out.</p>`;
  if (!svcs) h += left;                                // (else over On Plex, so it's said folded too)
  if (na) h += `<h4 class="${sec}">Artists${more(d.artists.length, na)}</h4>` + d.artists.map(artistRow).join("");
  if (nal) h += `<h4 class="${sec}">Albums${more(d.albums.length, nal)}</h4>` +
    d.albums.map((a) => albumRow(a, `${esc(a.artist)}${a.year ? " · " + a.year : ""} · ${plural(a.tracks, "track")}`)).join("");
  if (nt) h += `<h4 class="${sec}">Songs${more(d.tracks.length, nt)}</h4><ul class="results">` +
    d.tracks.map((t, i) => brSongRow(t, i, have)).join("") + `</ul>`;
  if (mvBr()) return h || `<p class="muted">No song with a music video matches “${esc(q)}”.</p>`;   // (the library's only: none of the services', the books or the phone's)
  if (h && svcs) h = left + PlexFold.wrap("search", np + na + nal + nt, h);
  return (h || `<p class="muted">Nothing in your ${bkFindOn() ? "music " : ""}library matches “${esc(q)}”.</p>`) +
    (typeof lmFindSlot === "function" ? lmFindSlot(q) : "") + bkFindSlot(q) + svcs;
}

function brArtist(d) {
  const player = !S.pickFor && playerBrowse();
  // (their On Tidal and On YouTube Music go under these: tidal.js tdrLibArtist, ytmfind.js ytmLibArtist)
  const secs = d.sections.map((s) => ({ ...s, albums: mvAlbums(s.albums) })).filter((s) => s.albums.length);
  const fold = secs.length && player && !mvBr() && (S.can?.tidal || (S.can?.ytmSearch && !S.offline));
  const albums = secs.map((s) => `<h4 class="br-sec${fold ? " br-sub" : ""}">${esc(s.name)} <span class="muted small">${s.albums.length}</span></h4>` +
    s.albums.map((a) => albumRow(a, `${s.name === "Appears On" ? esc(a.artist) + " · " : ""}${a.year ?? ""}${a.year ? " · " : ""}${plural(a.tracks, "track")}`)).join("")).join("");
  return arHead(art(d.artist.thumb, "round big"), d.artist.title, "",
    // (Add to Playlist, 2026-12-08: their own releases' songs, each once, as Play does - artistTracks)
    (player ? `<button class="link-btn" data-addartist title="All their songs (their own releases, not Appears On), each once">${ICON.plAdd}${addPlLabel().replace("Add to", "Add To")}</button>` : "") +
    // (Follow: filled in by tidal.js tdrLibArtist, or ytmfind.js for someone with YouTube Music but not Tidal.
    // 2026-12-15, the user: it was on On Tidal's heading, under all their albums)
    (player ? `<span class="fol-slot" data-fol-slot></span>` : "") +
    (S.pickFor || S.offline ? "" : `${window.EditInfo?.button("Change this artist's name, biography, genres or picture in Plex", "Edit Artist") || ""}<button class="link-btn" data-sharelink>Share…</button>`) +
    // (Plex's own site: named in full, as Tidal's and YouTube Music's artist pages have an Open In Plex that comes here)
    plexLink(plexWebUrl(d.artist.key)).replace("⇱ Plex", "Open In Plex Web ↗"),
    (player ? `<div class="row pv-actions"><button class="primary" data-playartist>▶ Play</button><button data-shuffleartist>Shuffle</button>` +
      `<button class="ghost" data-radioartist title="Songs by this artist and ones like them">Radio</button>` +
      `<button class="ghost" data-queueartist title="Play next, or add to the end of the queue"><span class="hide-m">Add to Queue…</span><span class="show-m">Queue…</span></button></div>` : "")) +
    (secs.length || !mvBr() ? "" : mvNone) +
    (fold ? PlexFold.wrap("artist", secs.reduce((n, s) => n + s.albums.length, 0), albums, "release") : albums);
}

// an album's song in the player, on its page or under its row (alSongs)
const alTrkRow = (t, a) => `<li class="al-trk" data-play-row="${esc(t.ratingKey)}"><span class="br-n"><span class="pos">${t.track ?? ""}</span>${playBtn(t.ratingKey)}</span>` +
  `<div class="meta"><div>${mvTag(t)}${atmosTag(t)}${esc(t.title)}</div>${t.artist !== a?.artist ? `<div class="muted small">${esc(t.artist)}</div>` : ""}</div>` +
  `<span class="muted small">${fmtDur(t.duration)}</span>${libAddPlBtn(t.ratingKey)}${moreBtn(t.ratingKey)}</li>`;
// + Playlist on a library song's row, just left of its ⋮ (12 Dec, the owner's ask: the ⋮ is always the furthest
// right, as on Tidal's and YouTube Music's rows). Icon alone on a phone. #brBody's click: data-lib-addpl
const libAddPlBtn = (rk) => (S.offline ? "" : `<button class="ghost small" data-lib-addpl="${esc(rk)}" aria-label="Add to Playlist" ` +
  `title="Add it to a playlist">${ICON.plAdd}<span class="hide-m"> Playlist</span></button>`);
function brAlbum(d) {
  const a = d.album, whole = d.tracks;             // (whole: its download's, whatever is shown)
  d = { ...d, tracks: mvCut(whole) };
  const have = new Set(S.ed && !S.pickFor ? S.ed.rows.map((r) => r.t.ratingKey) : []);
  const missing = d.tracks.filter((t) => !have.has(t.ratingKey)).length;
  const discs = new Set(d.tracks.map((t) => t.disc || 1)).size > 1;
  let lastDisc = null;
  const player = !S.pickFor && playerBrowse();
  return arHead(art(a.thumb, "big"), a.title,
    `<div><a href="#" data-artist="${a.artistKey}" data-label="${esc(a.artist)}">${esc(a.artist)}</a></div>` +
    `<div class="muted small">${esc(a.section)}${a.year ? " · " + a.year : ""} · ${plural(a.tracks, "track")} · ${fmtLong(a.duration)}${atmosTag((d.tracks || []).find((t) => t.atmos), true)}</div>`,
    (player ? `<button class="link-btn" data-addall>${ICON.plAdd}${S.addTo ? `<span class="ar-long">Add Album To “${esc(S.addTo.title)}”</span>` : addPlLabel().replace("Add to", "Add To")}</button>` : "") +
    (S.offline ? "" : `<button class="link-btn" data-albuminfo>Get Info</button>${window.EditInfo?.button("Change any of this album's details in Plex: title, album artist, release date, record label, review, tags, cover and background", "Edit Album") || ""}<button class="link-btn" data-sharelink>Share…</button>${S.pickFor ? "" : window.LibDel?.albumButton() || ""}`) +
    // (Plex's own site: Tidal's and YouTube Music's album pages have an Open In Plex that comes here)
    plexLink(plexWebUrl(a.key)).replace("⇱ Plex", "Open In Plex Web ↗") +
    // the other way round from Tidal's "Open In Plex": this album on Tidal (its other editions too)
    (S.offline || S.pickFor || !S.can?.tidal ? "" : `<button class="link-btn" data-tdr-find="${esc(a.artist.split(",")[0] + " " + a.title)}" title="Search Tidal for this album">Find On Tidal</button>`),
    (S.pickFor ? "" : `<div class="row pv-actions">` + (player ? `<button class="primary" data-playall>▶ Play</button><button data-shuffleall>Shuffle</button>` +
      `<button class="ghost" data-queueall title="Play next, or add to the end of the queue"><span class="hide-m">Add to Queue…</span><span class="show-m">Queue…</span></button>` +
      (dlState("al-" + a.key, whole).off ? "" : `<button class="ghost${Offline.progress("al-" + a.key) != null ? " dl-going" : ""}${dlShort(dlState("al-" + a.key, whole))}" data-dlalbum style="--dl:${Offline.progress("al-" + a.key) ?? 0}">${esc(dlState("al-" + a.key, whole).label)}</button>`) :
      !S.ed ? `<button class="primary" data-addall>Add Album to…</button>` :
      `<button class="primary" data-addall ${missing ? "" : "disabled"}>${missing ? (missing === d.tracks.length ? "Add All" : `Add ${missing} not in list`) : "All in List"}</button>`) + `</div>`)) +
    `<ul class="results${player ? " al-list" : ""}">` +
    d.tracks.map((t, i) => {
      const disc = discs && t.disc !== lastDisc ? `<li class="br-disc">Disc ${t.disc || 1}</li>` : "";
      lastDisc = t.disc;
      const inList = have.has(t.ratingKey);
      if (player) return disc + alTrkRow(t, a);
      return disc + `<li><span class="br-n">${t.track ?? ""}</span><div class="meta"><div>${mvTag(t)}${atmosTag(t)}${esc(t.title)}</div>` +
        `${t.artist !== a.artist ? `<div class="muted small">${songLinks(t, { album: false })}</div>` : ""}</div>` +
        `<span class="muted small">${fmtDur(t.duration)}</span>${playBtn(t.ratingKey)}${trackAction(t, i, inList)}</li>`;
    }).join("") + `</ul>` + (d.tracks.length ? "" : mvNone) +
    (player ? `<div class="foot muted al-foot"><span class="hide-m">Double-click a track to play from there · ⋮ for play next, queue and more</span><span class="show-m">Tap a track to play from there</span></div>` : "");
}

$("#brBody").addEventListener("dblclick", (ev) => {
  const li = ev.target.closest(".al-trk");
  if (li && !ev.target.closest("button, a")) { getSelection()?.removeAllRanges(); li.querySelector(".play")?.click(); }
});
// ---- swipe left on a song to take it out of a playlist (2026-11-22): the playlist page, Edit Mode and Phone
// Playlists. Touch only: these are touch events, which a mouse never sends (a mouse has the ⋮ menu). A scroll can't
// remove anything: nothing's decided until the finger has gone SWIPE_SLOP px, and then it's a swipe only if it went
// left at least twice as far as it went up or down; anything else is a scroll for the rest of that touch. As it
// goes, a red Remove shows behind the song; past the threshold it goes bright, and letting go there asks first
// (onRemove's dialog: true if it was taken out). Short of it, or Cancel, the song slides back. A touch that starts
// near either edge of the screen is left to the phone's own back gesture, and one on a drag handle to the handle.
const SWIPE_SLOP = 12, SWIPE_EDGE = 24;
const swipeAt = (w) => Math.max(96, Math.min(160, w * 0.4));   // how far left (px) for a row w px wide
function swipeAxis(dx, dy) {        // null until it's gone far enough to tell; then "x" (a swipe left) or "y" (not one)
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (Math.max(ax, ay) < SWIPE_SLOP) return null;
  return dx < 0 && ax >= 2 * ay ? "x" : "y";
}
function swipeToRemove(body, rowSel, canSwipe, onRemove) {
  let s = null, eatClick = 0;
  const paint = (st, dx) => {
    const r = st.rect, w = Math.min(Math.max(0, -dx), r.width);
    for (const c of st.row.children) c.style.transform = dx ? `translateX(${dx}px)` : "";
    st.bg.style.cssText = `left:${r.right - w}px;top:${r.top}px;width:${w}px;height:${r.height}px`;
    st.bg.classList.toggle("go", -dx >= st.at);
  };
  const back = (st) => {               // slid back into place, the red gone
    st.row.classList.add("swipe-back");
    paint(st, 0);
    setTimeout(() => { st.bg.remove(); st.row.classList.remove("swipe-back", "swiping"); for (const c of st.row.children) c.style.transform = ""; }, 220);
  };
  const touch = (ev, st) => [...ev.touches, ...ev.changedTouches].find((t) => t.identifier === st.id);
  body.addEventListener("touchstart", (ev) => {
    if (s) { const st = s; s = null; if (st.axis === "x") back(st); return; }   // (a second finger: not a swipe)
    if (ev.touches.length !== 1) return;
    const row = ev.target.closest?.(rowSel), p = ev.touches[0];
    if (!row || !body.contains(row) || ev.target.closest(".handle, input, select, textarea, [contenteditable]")) return;
    if (p.clientX < SWIPE_EDGE || p.clientX > innerWidth - SWIPE_EDGE || !canSwipe(row)) return;
    s = { row, id: p.identifier, x0: p.clientX, y0: p.clientY, axis: null, dx: 0 };
  }, { passive: true });
  body.addEventListener("touchmove", (ev) => {
    const st = s; if (!st) return;
    const p = touch(ev, st); if (!p) return;
    const dx = p.clientX - st.x0, dy = p.clientY - st.y0;
    if (!st.axis) {
      st.axis = swipeAxis(dx, dy);
      if (!st.axis) return;
      if (st.axis === "y") { s = null; return; }                 // a scroll: left to the page
      st.rect = st.row.getBoundingClientRect(); st.at = swipeAt(st.rect.width);
      st.bg = document.createElement("div"); st.bg.className = "swipe-rm"; st.bg.innerHTML = "<span>Remove</span>";
      document.body.append(st.bg); st.row.classList.add("swiping");
    }
    if (ev.cancelable) ev.preventDefault();                       // (a swipe: the page stays still)
    st.dx = Math.min(0, dx);
    paint(st, st.dx);
  }, { passive: false });
  body.addEventListener("touchend", async (ev) => {
    const st = s; if (!st || !touch(ev, st)) return;
    s = null;
    if (st.axis !== "x") return;
    eatClick = Date.now() + 600;                                  // (the swipe isn't a tap on the song)
    if (-st.dx < st.at) return back(st);
    paint(st, -st.at);
    let gone = false;
    try { gone = !!(await onRemove(st.row)); } catch (e) { toast("Couldn't remove it: " + e.message, 6000); }
    if (gone && !st.row.isConnected) st.bg.remove(); else back(st);
  });
  body.addEventListener("touchcancel", () => { const st = s; s = null; if (st?.axis === "x") back(st); });
  body.addEventListener("click", (ev) => { if (Date.now() < eatClick) { eatClick = 0; ev.preventDefault(); ev.stopPropagation(); } }, true);
}
// "Remove Song?" before a swipe takes one out
const swipeAsk = (t, from, after = "") => dialog("Remove Song?",
  `<p>Take <strong>${esc(t.title)}</strong>${t.artist ? ` by ${esc(t.artist)}` : ""} out of <strong>${esc(from)}</strong>?</p>${after}`, { ok: "Remove" });
// the playlist page: a Plex playlist that can be changed (one shared with full rights too; offline, kept for later)
swipeToRemove($("#pvBody"), "tr[data-k]", (tr) => S.pv?.kind === "playlist" && pvRemovable() && !!S.pv.rows?.[+tr.dataset.k] && !S.pv.rows[+tr.dataset.k].t.extOnly,
  async (tr) => {
    const v = S.pv, k = +tr.dataset.k, row = v?.rows?.[k]; if (!row) return false;
    if (!(await swipeAsk(row.t, v.title)) || S.pv !== v || v.rows[k] !== row) return false;
    await pvRemove(k);
    return true;
  });
// Edit Mode: an unsaved change like Remove (nothing changes in Plex until Apply); Undo puts it back where it was
swipeToRemove($("#tbody"), "tr[data-uid]", (tr) => editMode() && !!S.ed && !S.ed.smart && S.ed.rows.some((r) => r.uid === +tr.dataset.uid),
  async (tr) => {
    const e = S.ed, uid = +tr.dataset.uid, row = e?.rows.find((r) => r.uid === uid); if (!row) return false;
    if (!(await swipeAsk(row.t, e.title || "this playlist", `<p class="muted small">It's an unsaved change until you Apply.</p>`)) || S.ed !== e) return false;
    const at = e.rows.indexOf(row); if (at < 0) return false;
    edit((x) => { x.rows = x.rows.filter((r) => r.uid !== uid); x.sel.delete(uid); });
    toast(`Took out “${row.t.title}”: Apply to save it`, 8000, ["Undo", () => {
      if (S.ed !== e || e.rows.some((r) => r.uid === uid)) return;
      edit((x) => { x.rows.splice(Math.min(at, x.rows.length), 0, row); });
    }]);
    return true;
  });
// pull down to refresh (touch screens): from the top of a scrolled area, a pull runs `run` (2026-11-22: shared
// by the library and the sync pages). `what()`: what's refreshed, as the tip says it ("the library"); `busy()`:
// what it says while it's going. The tip goes where `place` puts it.
function pullToRefresh(body, place, what, busyText, run) {
  const PULL = 64;
  const tip = document.createElement("div");
  tip.className = "br-pull"; tip.setAttribute("aria-live", "polite");
  place(tip);
  let y0 = null, dy = 0, busy = false;
  const show = (h, text) => { tip.style.height = h + "px"; tip.textContent = text; tip.classList.toggle("on", h > 0); };
  body.addEventListener("touchstart", (e) => {
    y0 = !busy && scrollerOf(body).scrollTop <= 0 && e.touches.length === 1 && !S.offline && what() ? e.touches[0].clientY : null; dy = 0;
  }, { passive: true });
  body.addEventListener("touchmove", (e) => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0 || scrollerOf(body).scrollTop > 0) { show(0, ""); return; }
    const h = Math.min(PULL + 16, dy * 0.5);
    show(h, h >= PULL ? `Let go to refresh ${what()}` : `Pull to refresh ${what()}`);
  }, { passive: true });
  const end = async () => {
    if (y0 == null) return;
    y0 = null;
    if (dy * 0.5 < PULL) return show(0, "");
    busy = true;
    tip.classList.add("busy"); show(40, busyText());
    try { await run(); }
    finally { busy = false; tip.classList.remove("busy"); show(0, ""); }
  };
  body.addEventListener("touchend", end, { passive: true });
  body.addEventListener("touchcancel", () => { y0 = null; if (!busy) show(0, ""); }, { passive: true });
}
// the library: re-read from Plex, then the page shown again with what's new
pullToRefresh($("#brBody"), (tip) => $("#brBody").before(tip), () => "the library", () => "Refreshing the library from Plex…", async () => {
  try {
    const before = S.status?.loadedAt;
    await api("/api/library/refresh", {});
    // (the server re-reads in the background: wait until it's done, a few minutes at most)
    for (let i = 0; i < 240; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const st = await api("/api/status");
      if (!st.loading && st.loadedAt !== before) break;
    }
    S.br.cache.clear();
    await renderBrowse();
    statusSoon(0);
    toast("Library refreshed");
  } catch (err) { toast(`Couldn't refresh the library: ${err.message}`, 6000); }
});
$("#brCrumbs").onclick = (ev) => {
  const a = ev.target.closest("a[data-depth]"); if (!a) return;
  ev.preventDefault(); brBack(+a.dataset.depth);
};
$("#brBody").onclick = async (ev) => {
  if (tdrClick(ev) || bkFindClick(ev) || window.ytmPageClick?.(ev) || window.TopTracks?.click(ev)) return;
  const cur = S.br.stack[S.br.stack.length - 1];
  const ap = ev.target.closest("[data-br-addpl]");
  if (ap) { ev.stopPropagation(); const t = S.br.found?.tracks?.[+ap.dataset.brAddpl]; return void (t && addToPlaylist([t])); }
  if (ev.target.closest("[data-sharelink]") && (cur.view === "album" || cur.view === "artist")) {
    const d = S.br.cache.get(`/api/browse/${cur.view}/${cur.key}`);
    return shareLinks(cur.view, cur.key, (cur.view === "album" ? d?.album?.title : d?.artist?.title) || cur.label || "");
  }
  const rp = ev.target.closest("[data-rowplay]");
  if (rp) { ev.preventDefault(); const [k, key] = rp.dataset.rowplay.split(":"); return playLib(k, key, false); }
  if (ev.target.closest("[data-playartist], [data-shuffleartist]")) return playLib("ar", cur.key, !!ev.target.closest("[data-shuffleartist]"));
  if (ev.target.closest("[data-radioartist]")) {
    const d = S.br.cache.get(`/api/browse/artist/${cur.key}`);
    return startRadio(null, { key: cur.key, title: d?.artist?.title || cur.label || "" });
  }
  if (ev.target.closest("[data-addartist]")) {
    let d; try { d = await artistTracks(cur.key); } catch (e) { return toast(e.message, 6000); }
    const songs = d.tracks.filter(playable);
    return songs.length ? addToPlaylist(songs) : toast(`${d.title} has no songs to add`);
  }
  const qr = ev.target.closest("[data-queueartist]");
  if (qr) {
    let d; try { d = await artistTracks(cur.key); } catch (e) { return toast(e.message, 6000); }
    const songs = d.tracks.filter(playable), who = S.br.cache.get(`/api/browse/artist/${cur.key}`)?.artist?.title || cur.label || "";
    return queueMenu(qr, songs, [partyAlbumItem(who, () => songs, "artist")]);
  }
  // (a song of an album opened under its row: that album's, alSongs)
  const inAl = ev.target.closest("[data-al-inalbum]")?.dataset.alInalbum;
  const album = inAl ? S.br.cache.get(`/api/browse/album/${inAl}`) : cur.view === "album" ? S.br.cache.get(`/api/browse/album/${cur.key}`) : null;
  const list = album ? mvCut(album.tracks) : S.br.found?.tracks || [];   // (Only Songs With Videos: what's shown)
  // (an album's row: a tap on a phone plays from it, as a playlist's does)
  const pb = ev.target.closest(".play") || (isTouch() && !ev.target.closest("button, a") && ev.target.closest(".al-trk")?.querySelector(".play"));
  if (pb) {
    const i = list.findIndex((t) => String(t.ratingKey) === pb.dataset.play);
    // (Only Songs With Videos: a found song plays on through the others found, not on to songs without one)
    album ? playQueue(list, i, album.album.title, { song: true }) : mvBr() ? playQueue(list, i, "Search", { song: true }) : playQueue([list[i]], 0, "Search", { song: true });
    return void (mvBr() && mvOnlyPlayed());
  }
  const arm = ev.target.closest("[data-armore]");
  if (arm) return artistMenu(arm, arm.dataset.armore, arm.closest("[data-artist]")?.dataset.label || "");
  const am = ev.target.closest("[data-albmore]");
  if (am) {
    // (its artist, for Follow Artist: the row's, else the artist page it's on)
    const r = am.closest("[data-album]"), by = r?.dataset.alBy ? { name: r.dataset.alBy, lib: r.dataset.alBykey || null }
      : cur.view === "artist" ? { name: S.br.cache.get(`/api/browse/artist/${cur.key}`)?.artist?.title || cur.label, lib: cur.key } : null;
    return albumMenu(am, am.dataset.albmore, r?.dataset.label || "", by);
  }
  const alp = ev.target.closest("[data-alb-addpl]");   // (an album's row: albumRow)
  if (alp) {
    try { const t = mvCut((await brGet(`/api/browse/album/${alp.dataset.albAddpl}`)).tracks); if (t?.length) addToPlaylist(t); } catch (e) { toast(e.message, 6000); }
    return;
  }
  const mb = ev.target.closest(".more");
  if (mb) return trackMenu(mb, list.find((t) => String(t.ratingKey) === mb.dataset.more));
  const lap = ev.target.closest("[data-lib-addpl]");   // (an album's song: libAddPlBtn)
  if (lap) { const t = list.find((x) => String(x.ratingKey) === lap.dataset.libAddpl); return void (t && addToPlaylist([t])); }
  const qa = ev.target.closest("[data-queueall]");
  if (qa) return !list.length ? toast("None of these songs has a music video") : queueMenu(qa, list, [partyAlbumItem(album.album.title, () => list), albumDlItem(album.album.key), !S.offline && ["Get Info", () => showInfo(album.album.key)]]);
  if (ev.target.closest("[data-albuminfo]")) return showInfo(album.album.key);
  if (ev.target.closest("[data-delalbum]") && cur.view === "album") return window.LibDel?.askAlbum(cur.key);
  // Edit Info (the owner only: editinfo.js, and the server refuses it to anyone else)
  if (ev.target.closest("[data-editinfo]") && (cur.view === "album" || cur.view === "artist")) return window.EditInfo?.open(cur.key);
  if (ev.target.closest("[data-playall], [data-shuffleall]")) {
    const sh = !!ev.target.closest("[data-shuffleall]");
    if (!list.length) return toast("None of these songs has a music video");
    setShuffle(sh);
    playQueue(list, sh ? Math.floor(Math.random() * list.length) : 0, album.album.title);
    return void (mvBr() && mvOnlyPlayed());
  }
  if (ev.target.closest("[data-dlalbum]")) {
    const a = album.album;
    return toggleDownload({ id: "al-" + a.key, kind: "album", ref: a.key, album: a.title, title: `${a.title} · ${a.artist}`, tracks: album.tracks });
  }
  const tb = ev.target.closest("button[data-t]");
  if (tb) { await pickOrAdd([list[+tb.dataset.t]]); return renderBrowse(); }
  if (ev.target.closest("button[data-addall]")) { if (!list.length) return toast("None of these songs has a music video"); await pickOrAdd(list); return renderBrowse(); }
  const ab = ev.target.closest("button[data-addalbum]");
  if (ab) { pickOrAdd(mvCut((await brGet(`/api/browse/album/${ab.dataset.addalbum}`)).tracks)); return; }
  const pl = ev.target.closest("[data-openpl]");
  if (pl) { if (!(await confirmLeave())) return; return openView(pl.dataset.openpl); }
  const r = ev.target.closest("[data-artist], [data-album]"); if (!r) return;
  ev.preventDefault();
  if (r.dataset.artist) {
    // from an album, the artist link goes to that artist's page rather than stacking up
    if (cur.view === "album" && S.br.stack.length > 2 && S.br.stack[S.br.stack.length - 2].key === r.dataset.artist) return brBack(S.br.stack.length - 2);
    brGo({ view: "artist", key: r.dataset.artist, label: r.dataset.label });
  } else if (r.classList.contains("al-row") && playerBrowse()) alToggle(r.dataset.album);
  else brGo({ view: "album", key: r.dataset.album, label: r.dataset.label });
};

// apply
$("#btnApply").onclick = async () => {
  const e = S.ed;
  const title = e.title.trim();
  if (!title) return toast("The playlist needs a name");
  if (!e.rows.length && !e.pid) return toast("Add some tracks first");
  // (only its syncs changed: nothing is written to Plex's playlist, the syncs alone are changed - plsync.js)
  const songs = !e.pid || edDirty(), syncs = plsPending(e);
  const d = diffSummary();
  const li = (r) => `<li>${esc(r.t.artist)} – ${esc(r.t.title)}</li>`;
  const list = (rs) => `<ul>${rs.slice(0, 12).map(li).join("")}${rs.length > 12 ? `<li>…and ${rs.length - 12} more</li>` : ""}</ul>`;
  let html;
  if (!e.pid) html = `<p>Create <strong>${esc(title)}</strong> in Plex with ${plural(e.rows.length, "track")}.</p>` +
    (S.playlists.some((p) => p.title === title) ? `<p class="bad">A playlist with this name already exists. Plex allows it, but you'll have two.</p>` : "");
  else {
    html = `<p>Changes to <strong>${esc(e.origTitle)}</strong>:</p>`;
    if (d.renamed) html += `<p>Rename to <strong>${esc(title)}</strong></p>`;
    if (d.added.length) html += `<p class="ok">Add ${plural(d.added.length, "track")}</p>` + list(d.added);
    if (d.removed.length) html += `<p class="bad">Remove ${plural(d.removed.length, "track")}</p>` + list(d.removed);
    if (d.hidden) html += `<p class="bad">Remove ${plural(d.hidden, "hidden repeat entry")}</p>`;
    if (d.reordered) html += `<p>Change the track order</p>`;
    if (songs) html += `<p class="muted small">A copy of the playlist as it is now is saved to the editor's backups folder first. Afterwards the playlist is read back from Plex to check it matches exactly.</p>`;
    else html += `<p class="muted small">Its songs and name aren't changed.</p>`;
  }
  html += plsSummaryHtml(e);
  // (audit 18 Dec: the sync-only question said "Save"; the button pressed is Apply to Plex, and plsync.js says "at Apply")
  if (!(await dialog(songs ? "Apply to Plex?" : "Apply Sync Changes?", html, { ok: e.pid ? "Apply" : "Create" }))) return;
  $("#btnApply").disabled = true;
  if (songs) toast("Writing to Plex…", 60000);
  let r = null;
  try {
    if (songs) r = await api("/api/apply", {
      playlistId: e.pid, title, expected: e.pid ? e.expected : undefined,
      desired: e.rows.map((x) => ({ itemId: x.itemId, ratingKey: x.t.ratingKey })),
      removeHidden: [...e.removeHidden],
    });
    $("#toast").hidden = true;
    const pid = r ? r.playlistId : e.pid;
    if (songs) await loadPlaylists();
    // the syncs once the playlist is saved (a new one: once Plex has made it, with its id)
    const said = syncs.length ? (toast("Changing its syncs…", 60000), await plsApply(syncs, pid)) : [];
    $("#toast").hidden = true;
    await openPlaylist(pid);
    const n = $("#edNotice");
    const syncHtml = said.length ? `<div class="small">${said.map(([ok, line]) => `<div class="${ok ? "" : "bad"}">${ok ? "✓" : "✗"} ${esc(line)}</div>`).join("")}</div>` : "";
    n.hidden = false;
    n.className = "notice " + ((!r || r.verified) && said.every(([ok]) => ok) ? "good" : "bad");
    n.innerHTML = (r ? (r.verified ? `✓ Saved and checked against Plex: ${plural(r.liveCount, "track")}, in this exact order.` :
      `✗ Plex's copy doesn't match what was sent. What you see below is what Plex has now.` + (r.snapshot ? ` The previous version is saved in <code>${esc(r.snapshot)}</code>. Import it to restore.` : "")) +
      `<div class="muted small">${r.log.map(esc).join(" · ")}</div>` : "") + syncHtml;
  } catch (err) {
    $("#toast").hidden = true;
    renderEditor();
    dialog("Couldn't Apply", `<p class="bad">${esc(err.message)}</p>` + (err.status === 409 ? `<p>Reload the playlist to get the current version. Your edits here will be lost.</p>` : ""), { ok: err.status === 409 ? "Reload" : "", cancel: "Close" })
      .then((b) => { if (b && e.pid) openPlaylist(e.pid); });
  }
};

// a delete on both sides, followed till it's done (each step as the server says it); its failure thrown with the reason
async function delJobWait(job, where) {
  const until = Date.now() + 5 * 60 * 1000;
  let miss = 0;
  while (Date.now() < until) {
    await new Promise((ok) => setTimeout(ok, 1500));
    let j;
    try { j = await api(`/api/playlists/delete/${job}`); miss = 0; }
    catch (err) {
      if (err.status === 404) throw err;
      if (++miss >= 8) throw new Error(`Lost touch with the server while deleting (${err.message}). Look at the playlists to see where it got to`);
      continue;
    }
    if (j.state === "done") return j;
    if (j.state === "failed") throw new Error(j.error || "It didn't finish");
    toast(j.step || `Deleting on ${where.join(" and ")}…`, 60000);
  }
  throw new Error("It's taking longer than five minutes: the server's log says where it got to");
}
$("#btnDeletePl").onclick = async () => {
  const e = S.ed;
  if (e?.shared) {                                   // (someone else's: off their own list, not deleted)
    if (!(await confirmLeave())) return;
    return leaveShared(S.playlists.find((x) => String(x.id) === String(e.pid)) || { id: e.pid, title: e.origTitle, shared: e.shared });
  }
  // (2026-12-18, the owner's ask: "an option to delete a playlist on both sides") each service it syncs with (as saved:
  // plsync.js), to tick: its playlist there deleted too and the sync stopped, before Plex's. None ticked to start with.
  const linked = Object.entries(e.sync?.svcs || {}).filter(([, x]) => x.orig.mode !== "off" && x.st?.signedIn);
  const also = linked.length ? `<p class="small" style="margin:10px 0 4px">Also delete it on:</p>` + linked.map(([k, x]) =>
    `<label class="td-check"><input type="checkbox" name="dAlso" value="${esc(k)}"> ${esc(SVC[k]?.name || k)} <span class="muted small">(${esc(PLS_WAY[x.orig.mode](SVC[k]?.name || k))}${x.orig.mode === "copy" && !(x.st?.results?.[e.pid]?.at) ? ", not copied yet" : ""})</span></label>`).join("") +
    `<p class="muted small">Ticked: its playlist there is deleted${linked.some(([k]) => k === "spotify") ? " (on Spotify: taken out of your library)" : ""} and it stops syncing. Not ticked: it's left as it is there, and stops syncing. There's no backup of the service's copy.</p>` : "";
  const body = await dialog("Delete Playlist?", `<p>Delete <strong>${esc(e.origTitle)}</strong> (${plural(e.origRows.length, "track")}) from Plex.</p><p class="muted small">Its track list is saved to the editor's backups folder first, so you can import it back.</p>${also}<p>Type the playlist name to confirm:</p><input id="dConfirm" style="width:100%">`, { ok: "Delete",
    check: (b) => b.querySelector("#dConfirm").value.trim() !== e.origTitle ? "That isn't its name: nothing's deleted. Type it exactly as shown." : "" });
  if (!body) return;
  const services = [...body.querySelectorAll("input[name=dAlso]:checked")].map((x) => x.value);
  const where = services.map((k) => SVC[k]?.name || k);
  try {
    if (services.length) toast(`Deleting on ${where.join(" and ")}, then in Plex…`, 60000);
    let r = await api("/api/playlists/delete", { playlistId: e.pid, services });
    // (with services: a job on the server, followed here - a slow service never times out the page's own request, and
    // a failure comes back with its reason. 2026-12-18, after the first real try only said "out of reach")
    if (r.job) r = await delJobWait(r.job, where);
    if (S.ed === e) { S.ed = null; setView("viewEmpty"); }
    await loadPlaylists();
    toast(`Deleted${where.length ? ` in Plex and on ${where.join(" and ")}` : ""}. Backup saved: ${r.snapshot}`, 8000);
  } catch (err) {
    // (the job's own words already say what couldn't be done: as they are)
    toast(/^(Couldn't|Deleted on|Lost touch|It's taking)/.test(err.message) ? err.message : "Couldn't delete: " + err.message, 12000);
    if (services.length && S.ed === e) plsLoad();
  }
};

// ---------------------------------------------------------------- import
async function openImport() {
  S.ed = null; renderPlaylists();
  setView("viewImport");
  if (!S.backups) {
    $("#bkInfo").textContent = "Reading backup folders…";
    try { S.backups = await api("/api/backups"); } catch (e) { $("#bkInfo").textContent = e.message; return; }
  }
  $("#bkSource").innerHTML = S.backups.map((s, i) => `<option value="${i}">${esc(s.label)}</option>`).join("");
  fillBkNames();
  const opts = `<option value="">Choose a playlist…</option>` + S.playlists.filter((p) => !p.smart && !p.shared).sort((a, b) => a.title.localeCompare(b.title)).map((p) => `<option value="${p.id}">${esc(p.title)}</option>`).join("");
  $("#tgtReplace").innerHTML = opts; $("#tgtAppend").innerHTML = opts;
}
function fillBkNames() {
  const src = S.backups[+$("#bkSource").value];
  $("#bkName").innerHTML = (src?.playlists || []).map((p, i) => `<option value="${i}">${esc(p.name)} · ${plural(p.snapshots.length, "snapshot")}</option>`).join("");
  fillBkSnaps();
}
function fillBkSnaps() {
  const p = S.backups[+$("#bkSource").value]?.playlists[+$("#bkName").value];
  $("#bkSnap").innerHTML = (p?.snapshots || []).map((s, i) => `<option value="${i}">${esc(s.ts ? s.ts.slice(0, 16) : s.path.split("\\").pop())}${i === 0 ? " (newest)" : ""}</option>`).join("");
  $("#bkInfo").textContent = p ? `${plural(p.snapshots.length, "snapshot")}` : "No backups found.";
}
$("#bkSource").onchange = fillBkNames;
$("#bkName").onchange = fillBkSnaps;
$("#btnMatchBackup").onclick = () => {
  const p = S.backups[+$("#bkSource").value]?.playlists[+$("#bkName").value];
  const s = p?.snapshots[+$("#bkSnap").value];
  if (s) runImport({ path: s.path });
};
$("#btnMatchUpload").onclick = async () => {
  const f = $("#upFile").files[0]; if (!f) return toast("Choose a file first");
  const buf = new Uint8Array(await f.arrayBuffer());
  let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  runImport({ filename: f.name, data: btoa(bin) });
};

async function runImport(body) {
  $("#impResult").hidden = true;
  S.imp = null;
  $("#btnMatchBackup").disabled = $("#btnMatchUpload").disabled = true;
  toast("Matching against your library…", 120000);
  try {
    const r = await api("/api/import", body);
    $("#btnMatchBackup").disabled = $("#btnMatchUpload").disabled = false;
    $("#toast").hidden = true;
    S.imp = { ...r, filter: "all" };
    // choice per entry: track or null (skip); review rows start unconfirmed
    const seen = new Set();
    S.imp.rows = r.entries.map((e, i) => {
      const m = r.results[i];
      const choice = m.status === "none" ? null : r.tracks[m.ratingKey] || null;
      return { e, m, choice, confirmed: m.status === "exact" || m.status === "high" || m.status === "none" };
    });
    for (const row of S.imp.rows) { row.dup = !!row.choice && seen.has(row.choice.ratingKey); if (row.choice) seen.add(row.choice.ratingKey); }
    $("#tgtName").value = r.name;
    const same = S.playlists.find((p) => !p.smart && !p.shared && p.title === r.name);
    if (same) { $("#tgtReplace").value = same.id; $("#tgtAppend").value = same.id; }
    renderImport();
    $("#impResult").hidden = false;
  } catch (e) {
    $("#btnMatchBackup").disabled = $("#btnMatchUpload").disabled = false;
    $("#toast").hidden = true; toast("Import failed: " + e.message, 8000);
  }
}

// a playlist of the person's own (not smart) by this name, ignoring case; and the first
// "Name (1)", "Name (2)"... that's free
const impClash = (name) => S.playlists.find((p) => !p.smart && !p.shared && p.title.trim().toLowerCase() === name.trim().toLowerCase());
function impFreeName(name) {
  for (let n = 1; ; n++) if (!impClash(`${name} (${n})`)) return `${name} (${n})`;
}

function recomputeDups() {
  const seen = new Set();
  for (const row of S.imp.rows) { row.dup = !!row.choice && seen.has(row.choice.ratingKey); if (row.choice) seen.add(row.choice.ratingKey); }
}

function renderImport() {
  const I = S.imp;
  const c = { exact: 0, high: 0, review: 0, none: 0 };
  for (const r of I.rows) c[r.m.status]++;
  const unconf = I.rows.filter((r) => !r.confirmed).length;
  const willAdd = I.rows.filter((r) => r.choice && !r.dup).length;
  const dups = I.rows.filter((r) => r.dup).length;
  $("#impSummary").innerHTML = `<strong>${esc(I.name)}</strong> <span class="muted">${esc(I.kind)} · ${plural(I.rows.length, "entry")}</span>
    <span class="chip exact">${c.exact} exact</span><span class="chip high">${c.high} high</span><span class="chip review">${c.review} review</span><span class="chip none">${c.none} not found</span>
    ${unconf ? `<span class="dirty">${unconf} still to confirm</span>` : ""}`;
  $("#tgtInfo").textContent = `${plural(willAdd, "track")} will be used` + (dups ? `, ${dups} repeat${dups === 1 ? "" : "s"} dropped` : "") + (c.none ? `, ${I.rows.filter((r) => !r.choice).length} skipped` : "");
  $("#btnAcceptAll").disabled = !unconf;
  for (const b of $("#impFilter").children) b.classList.toggle("on", b.dataset.f === I.filter);

  const show = I.rows.map((r, i) => [r, i]).filter(([r]) =>
    I.filter === "all" || (I.filter === "attention" ? (!r.confirmed || !r.choice || r.dup) : r.m.status === I.filter));
  const limit = 600;
  $("#impBody").innerHTML = show.slice(0, limit).map(([r, i]) => {
    const e = r.e, m = r.m;
    const src = `<div>${esc(e.display || e.title)}</div>` + (e.album ? `<div class="muted small">${esc(e.album)}</div>` : "") + (e.file ? `<div class="src-file">${esc(e.file)}</div>` : "");
    const opts = m.candidates.map((c) => I.tracks[c.ratingKey]).filter(Boolean);
    if (r.choice && !opts.some((t) => t.ratingKey === r.choice.ratingKey)) opts.unshift(r.choice);
    const sel = `<select data-i="${i}">` + opts.map((t) => `<option value="${t.ratingKey}" ${r.choice?.ratingKey === t.ratingKey ? "selected" : ""}>${esc(t.artist)} – ${esc(t.title)} [${esc(t.album)}${t.year ? " " + t.year : ""}] ${fmtDur(t.duration)}</option>`).join("") +
      `<option value="" ${r.choice ? "" : "selected"}>— skip this entry —</option></select>`;
    const chip = r.dup ? `<span class="chip dup">repeat</span>` : !r.choice ? `<span class="chip skip">skip</span>` : `<span class="chip ${m.status}">${m.status}</span>`;
    const why = `<div class="why">${esc(m.method)}${m.status !== "exact" && m.score ? " · " + m.score.toFixed(2) : ""}${r.dup ? " · already matched above, will be dropped" : ""}</div>`;
    const conf = !r.confirmed ? `<button class="ghost" data-confirm="${i}">Confirm</button>` : "";
    return `<tr class="${r.confirmed ? "" : "unconfirmed"}"><td class="c-num">${i + 1}</td><td>${src}</td><td>${chip}${why}</td><td><div class="row">${sel}</div><div class="row">${conf}<button class="ghost" data-search="${i}">Search Library…</button>${r.choice ? "" : findLinks(e.artist || e.title ? findQuery(e.artist, e.title) : findQuery("", e.display))}${r.choice?.file ? `<span class="src-file">${esc(r.choice.file)}</span>` : ""}</div></td></tr>`;
  }).join("") + (!show.length ? `<tr><td></td><td colspan="3" class="muted">Nothing here. ${I.filter === "attention" ? "Every entry is matched and confirmed." : ""}</td></tr>` : "") + (show.length > limit ?`<tr><td></td><td colspan="3" class="muted">Showing the first ${limit} of ${show.length}. Use the filters to see the rest.</td></tr>` : "");
}
$("#impFilter").onclick = (ev) => { const b = ev.target.closest("button[data-f]"); if (b) { S.imp.filter = b.dataset.f; renderImport(); } };
$("#impBody").onchange = (ev) => {
  const s = ev.target.closest("select[data-i]"); if (!s) return;
  const row = S.imp.rows[+s.dataset.i];
  row.choice = s.value ? S.imp.tracks[s.value] : null; row.confirmed = true;
  recomputeDups(); renderImport();
};
$("#impBody").onclick = (ev) => {
  const c = ev.target.closest("button[data-confirm]");
  if (c) { S.imp.rows[+c.dataset.confirm].confirmed = true; renderImport(); return; }
  const s = ev.target.closest("button[data-search]");
  if (s) {
    const row = S.imp.rows[+s.dataset.search];
    S.pickFor = row; $("#drawer").hidden = false; $("#drawerTitle").textContent = "Pick a match"; drawerHead(false);
    $("#searchBox").value = [row.e.artist, row.e.title].filter(Boolean).join(" ") || row.e.display; runSearch(); $("#searchBox").focus();
  }
};
// Search Tidal / YouTube Music for a song (for ones not in the library): artist and title,
// without "(feat. …)" and tags like "(Explicit)" that only get in the way of a search
const findTidy = (s) => String(s || "").replace(/\s*[([](?:feat|ft|explicit|clean)\b[^)\]]*[)\]]/gi, "")
  .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+[^-–()[\]]*/gi, " ");
const findQuery = (artist, title) => [findTidy(artist), findTidy(title)].join(" ").replace(/\s+/g, " ").trim();
const FIND = { tidal: ["Tidal", "https://tidal.com/search?q="], ytm: ["YouTube Music", "https://music.youtube.com/search?q="] };
const findUrl = (svc, q) => FIND[svc][1] + encodeURIComponent(q);
const findLinks = (q) => q ? Object.keys(FIND).map((svc) =>
  `<a class="find-link" href="${esc(findUrl(svc, q))}" target="_blank" rel="noopener" title="Search ${FIND[svc][0]} for “${esc(q)}”">${svc === "ytm" ? "YT Music" : FIND[svc][0]} ↗</a>`).join("") : "";

function setImportChoice(row, t) {
  S.imp.tracks[t.ratingKey] = t;
  row.choice = t; row.confirmed = true; recomputeDups(); renderImport();
  $("#drawerTitle").textContent = "Add tracks";
}
$("#btnAcceptAll").onclick = async () => {
  const n = S.imp.rows.filter((r) => !r.confirmed).length;
  if (!(await dialog("Accept All Suggestions?", `<p>Use the top suggestion for the ${plural(n, "entry")} still waiting for review. You can still change any row afterwards.</p>`, { ok: "Accept" }))) return;
  for (const r of S.imp.rows) r.confirmed = true;
  renderImport();
};

$("#btnImpContinue").onclick = async () => {
  const I = S.imp;
  if (!I) return;
  const unconf = I.rows.filter((r) => !r.confirmed).length;
  if (unconf) return toast(`${unconf} rows still need a look. Confirm them or use “Accept all suggestions”.`, 5000);
  const tracks = I.rows.filter((r) => r.choice && !r.dup).map((r) => r.choice);
  if (!tracks.length) return toast("No matched tracks to use");
  let mode = document.querySelector("input[name=tgt]:checked").value, pid = null;
  let name = $("#tgtName").value.trim() || I.name;
  if (mode === "new") {
    // a playlist by that name already: add what it's missing, or a new one, "Name (1)"
    const clash = impClash(name);
    if (clash) {
      const d = await api(`/api/playlists/${clash.id}`).catch(() => null);
      const have = new Set((d?.items || []).map((t) => t.ratingKey));
      const missing = d ? tracks.filter((t) => !have.has(t.ratingKey)).length : null;
      const alt = impFreeName(name);
      const body = await dialog(`“${clash.title}” Already Exists`,
        `<p>You already have a playlist called “${esc(clash.title)}”${d ? ` (${plural(d.items.length, "song")})` : ""}.
          ${missing === 0 ? `All ${plural(tracks.length, "matched song")} are already in it.` : missing === tracks.length ? `None of the ${plural(tracks.length, "matched song")} are in it.` : missing ? `${missing} of the ${plural(tracks.length, "matched song")} ${missing === 1 ? "isn't" : "aren't"} in it.` : ""}</p>
         <p><label class="inline"><input type="radio" name="impClash" value="add" ${missing === 0 ? "" : "checked"}>
           Add the missing songs to “${esc(clash.title)}” (the songs already in it stay as they are)</label></p>
         <p><label class="inline"><input type="radio" name="impClash" value="new" ${missing === 0 ? "checked" : ""}>
           Import as a new playlist called</label> <input id="impAltName" value="${esc(alt)}"></p>`, { ok: "Continue",
        check: (b) => {                            // (that one taken too: said, the name left to change)
          if (b.querySelector("input[name=impClash]:checked").value === "add") return "";
          const n = b.querySelector("#impAltName").value.trim() || alt;
          return impClash(n) ? `There's already a playlist called “${n}”: choose another name.` : "";
        } });
      if (!body) return;
      if (body.querySelector("input[name=impClash]:checked").value === "add") { mode = "append"; pid = clash.id; }
      else name = body.querySelector("#impAltName").value.trim() || alt;
    }
  }
  if (mode === "new") {
    openEditor({ pid: null, title: name, items: [] });
    S.ed.rows = tracks.map((t) => newRow(t));
    renderEditor();
    toast("Review the list, then press Apply to create it in Plex");
    return;
  }
  pid = pid || $(mode === "replace" ? "#tgtReplace" : "#tgtAppend").value;
  if (!pid) return toast("Choose the playlist to " + (mode === "replace" ? "replace" : "add to"));
  await openPlaylist(pid);
  const e = S.ed;
  if (!e || e.pid !== pid) return;                 // (it couldn't be opened: said so)
  const inIt = new Set(e.rows.map((r) => r.t.ratingKey));
  const add = tracks.filter((t) => !inIt.has(t.ratingKey));
  if (mode === "append" && !add.length) return toast(`Nothing to add: every matched song is already in “${e.title}”.`, 6000);
  edit((ed) => {
    if (mode === "replace") {
      // reuse existing entries where the track is already there, so Plex only moves them
      const byKey = new Map(ed.rows.map((r) => [r.t.ratingKey, r]));
      ed.rows = tracks.map((t) => byKey.get(t.ratingKey) || newRow(t));
    } else {
      ed.rows = ed.rows.concat(add.map((t) => newRow(t)));
    }
  });
  toast(mode === "append" ? `${plural(add.length, "missing song")} added to the end of “${e.title}” as unsaved changes. Review, then Apply.`
    : `Loaded into “${e.title}” as unsaved changes. Review, then Apply.`, 6000);
};

// ---------------------------------------------------------------- boot
let starting = null;
function start() {                                 // (never two at once: audit 2026-11-20)
  return starting ||= startOnce().finally(() => { starting = null; });
}
async function startOnce() {
  const back = S.offline && W.entered;             // (offline mode since it lost the connection: the screen's kept)
  if (!back) renderApp();
  let s;
  try { s = await api("/api/session"); }
  catch (e) {
    if (back && !e.status) { toast("Still can't reach StormAmp: still in offline mode"); return lookForServer(); }
    // No answer at all: offline mode, whether or not anything's downloaded (2026-11-18). It used to take a
    // download to switch, so opening with the server off - the page itself coming from the copy the service
    // worker keeps, so there's no browser error either - left an ordinary-looking but empty app saying nothing.
    if (e.data?.asleep) return void (location.href = "/asleep.html");   // (moved to another computer: its page says so)
    if (!e.status) { if (S.offline) toast("Still can't reach StormAmp"); return goOffline(); }
    $("#libStatus").textContent = "Can't reach the server: " + e.message;
    return bootDone();
  }
  const pxOff = !!(s.plex?.off && !s.plex.setup && s.loggedIn), wasPlexOff = S.plexOff;
  if (S.offline && !pxOff) { S.offline = S.plexOff = false; document.body.classList.remove("offline", "plex-off"); offBar(false); clearTimeout(backTimer); }
  if (back && !pxOff) toast(wasPlexOff ? "Plex is back" : "StormAmp's back: online again");
  $("#btnLogout").hidden = !s.authRequired;
  const px = s.plex || { ok: true };
  $("#plexBtn").hidden = px.setup;                 // nothing to sign in to yet
  $("#setupBtn").hidden = px.ok;
  $("#restoreBtn").hidden = !s.restore;
  $("#setupBtn").textContent = px.setup ? "Set up: choose your Plex server" : "Choose another Plex server…";
  $("#setupNote").hidden = px.ok;
  $("#setupNote").textContent = px.setup
    ? "First, connect the app to your Plex server. Sign in with the Plex account that owns it."
    : px.error || "";
  S.server = s.server;
  S.arrived = !!s.arrived;
  S.version = s.version || s.server?.version || S.version;   // (Settings › About)
  S.can = s.can || {};                             // what this person may do (the owner: all that's set up)
  S.plexHome = !!s.plexHome;                       // (this device came in by a Plex Home: Switch User in Activity)
  S.atmos = s.atmos || {};                         // Tidarr's Dolby Atmos setting, and whether they're made stereo here
  document.body.classList.toggle("is-owner", !!S.server);
  document.body.classList.toggle("can-ytm", !!S.can?.ytm);     // (their own YouTube Music: Settings › People)
  document.body.classList.toggle("can-tidalsync", !!S.can?.tidalSync);   // (their own Tidal: Settings › People)
  document.body.classList.toggle("can-spotify", !!S.can?.spotify);       // (their own Spotify: Settings › People)
  document.body.classList.toggle("no-books", !S.server && !S.can.books);   // (Books: the owner's to allow)
  fitModes();                                      // (the owner has more modes)
  if (typeof actPoll === "function") actPoll();      // the header's Activity
  if (typeof srvUpdBar === "function") srvUpdBar();  // a new server version, for the owner (as Plex shows its own)
  if (isSvc(S.app) && !svcKeys().includes(S.app)) { S.app = svcKeys().length && !noServer() ? lastSvc() : "play"; renderApp(); }
  if (s.authRequired && !px.setup && !W.entered && !(await whoStart(s))) return;
  if (!s.loggedIn) return showLogin();
  if (!px.ok) $("#libStatus").textContent = px.error;
  setUser(s.user, px.id);
  bootDone();
  if (typeof actPoll === "function") actPoll();      // (now it's known who: theirs)
  W.entered = true; W.me = W.current;
  renderWhoBtn();
  window.ppeRemote?.start();                       // Play on… (remote.js)
  window.ppeParty?.start();                        // a party already on, hosted or joined (party.js)
  // (a refresh: back to the page that was open, navRestore below; nothing's recorded as a new page meanwhile)
  const boot = back || pxOff ? null : navBootTake();
  if (boot) nav.hold = true;
  if (!back) setView("viewEmpty");
  restoreQueue();
  if (pxOff) { Offline.flushPlaces(); return plexOffNow(); }   // (nothing of Plex's to read, or to send plays or changes to, yet)
  updateAhead();                                   // back online: carry on fetching ahead
  pollStatus();
  checkPlayer();
  Offline.flushPlays();
  Offline.flushPlaces();                           // (books: where they got to with no connection)
  Offline.resume();                                // downloads the page was in the middle of (reloaded, or the server was away)
  Later.send().catch(() => {}).then(() => loadPlaylists()).catch((e) => toast("Couldn't load playlists: " + e.message, 8000));
  if (px.ok && s.loggedIn && S.user) setTimeout(offerAndroidApp, 2500);   // (on an Android phone's browser: the app, if there's one published)
  if (px.ok && s.loggedIn && S.user) setTimeout(() => offerWindowsApp(), 2500);   // (on a Windows PC's browser: the same)
  linkOpen();                                      // (a link kept while they signed in or chose who's listening)
  if (boot) navRestore(boot);
  tvWatch();                                       // (a TV waiting to be set up: the box for its code)
}
// On an Android phone or tablet in its browser (not in the app, not a TV), signed in, the Plex server there: the
// Android app offered, if one's published here. The server only answers someone the Plex server's music is shared
// with (and only if there's a music library: apk_allowed in app.py); anything else, nothing offered. Not Now (or
// Download): not asked again for 30 days (2026-11-10)
async function offerAndroidApp() {
  const ua = navigator.userAgent, KEY = "ppe.apkOffer";
  if (S.offline || !S.user || !/Android/i.test(ua) || window.StormAmpApp || /(StormAmp|Playlists)App\//.test(ua) || /\b(TV|AFT\w*|BRAVIA|SMART-TV)\b/i.test(ua)) return;
  try { if (Date.now() - Number(localStorage.getItem(KEY) || 0) < 30 * 864e5) return; } catch { return; }
  let rel;
  try { rel = await api("/api/app/android"); } catch { return; }
  if (!rel?.versionCode || $("#dlg").open) return;
  const mb = rel.size ? ` (${(rel.size / 1048576).toFixed(0)} MB)` : "";
  const ok = await dialog("Get the Android App",
    `<p>StormAmp has an app for Android${esc(mb)}: it keeps playing in the background, shows on your lock screen and works with Android Auto.</p>` +
    "<p>Once it's downloaded, open it to install. If Android asks, allow your browser to install apps.</p>",
    { ok: "Download", cancel: "Not Now" });
  try { localStorage.setItem(KEY, String(Date.now())); } catch {}
  if (ok) location.href = "/api/app/android.apk";
}
// Which StormAmp app for computers this page is in: "linux" (it says so: StormAmpPC.platform, 27 Dec 2026), "windows"
// (the Windows app has no such call), or "" (neither: a browser, or a phone).
function pcOS() {
  const P = window.StormAmpPC;
  if (!P) return "";
  try { return P.platform && P.platform() === "linux" ? "linux" : "windows"; } catch { return "windows"; }
}
// A Linux computer's browser (not a phone's, not a Chromebook's, not a TV's)
const linuxDesktop = () => /\bLinux\b|X11/.test(navigator.userAgent) && !/Android|CrOS|\b(TV|SMART-TV|Tizen|webOS|Web0S|NetCast|HbbTV|BRAVIA|Roku)\b|SmartTV|GoogleTV|AFT[A-Z]|CrKey|Mobile/i.test(navigator.userAgent);
// On a Windows PC in its browser (not in the app), signed in: the Windows app offered (2026-11-13), as the Android
// one is: once a month, if one's published here and the server lets this person have it (apk_allowed). From
// Settings (asked: true): any time, saying so if there isn't one. On a Linux computer's browser: the Linux app.
async function offerWindowsApp(asked) {
  const ua = navigator.userAgent, KEY = "ppe.pcAppOffer";
  if (!/Windows NT/.test(ua) && linuxDesktop()) return offerLinuxApp(asked);
  if (!asked && (S.offline || !S.user || !/Windows NT/.test(ua) || window.StormAmpPC || /StormAmpPC\//.test(ua))) return;
  if (!asked) try { if (Date.now() - Number(localStorage.getItem(KEY) || 0) < 30 * 864e5) return; } catch { return; }
  let rel;
  try { rel = await api("/api/app/windows"); } catch (e) { if (asked) toast(e.message, 6000); return; }
  if (!rel?.setupSize) { if (asked) toast("There's no Windows app published on this StormAmp yet", 6000); return; }
  if (!asked && $("#dlg").open) return;
  const ok = await dialog("Get the Windows App",
    `<p>StormAmp has an app for Windows (${esc(String(Math.max(1, Math.round(rel.setupSize / 1048576))))} MB): it plays from the tray with the window closed, works with your keyboard's media keys, keeps downloads in a folder you choose, plays music from your own folders, and tells you when downloads finish.</p>` +
    "<p>Once it's downloaded, open StormAmpPlayerSetup.exe. If Windows says it doesn't recognise it, choose More info › Run anyway. It may also fetch Microsoft's .NET 8 if this PC hasn't it.</p>",
    { ok: "Download", cancel: "Not Now" });
  try { localStorage.setItem(KEY, String(Date.now())); } catch {}
  if (ok) location.href = "/api/app/windows-setup.exe";
}
// The same for a Linux computer (27 Dec 2026: linux/StormAmpPlayer). All three kinds of package, for x64 or arm64,
// to choose from; the one ticked first is the one picked last time on this browser, or else the one that suits the
// distro where the browser says which (few do: some Firefox builds say Ubuntu, Debian or Fedora), or else the
// AppImage, which runs on any of them. Each kind shows how to install it, and again once the download's started.
const LINUX_PKGS = {
  appimage: { name: "AppImage", ext: "AppImage", what: "Runs on any Linux, no installing. It updates itself, without a password." },
  deb: { name: "Debian / Ubuntu / Mint package (.deb)", ext: "deb", what: "Installs like any other app on Debian, Ubuntu, Linux Mint, Pop!_OS and the like. Updates ask for your password." },
  pacman: { name: "Arch / Manjaro package (.pkg.tar.xz)", ext: "pkg.tar.xz", what: "Installs like any other app on Arch, Manjaro, EndeavourOS and the like. Updates ask for your password." },
};
function linuxPkgFor(ua) {
  if (/Ubuntu|Debian|Mint|Pop!?_?OS|elementary|Raspbian|Zorin|Kali/i.test(ua)) return "deb";
  if (/\bArch\b|Manjaro|EndeavourOS|Garuda|CachyOS/i.test(ua)) return "pacman";
  return "appimage";
}
// (what to do with the file once it's downloaded; `file` is its name as the server sends it). Each command has a Copy
// button beside it (28 Dec 2026), handled by linuxCopyClicks.
function linuxInstallSteps(kind, file) {
  const f = `~/Downloads/${file}`;
  const cmd = (c) => `<code>${esc(c)}</code> <button type="button" class="lp-copy" data-cmd="${esc(c)}" style="padding:1px 8px;font-size:.85em">Copy</button>`;
  if (kind === "deb") return `<ol class="small"><li>Open <b>${esc(file)}</b> from your Downloads: your software installer opens it, and <b>Install</b> asks for your password.</li>
    <li>Or in a terminal: ${cmd(`sudo apt install ${f}`)}</li>
    <li>StormAmp is then in your apps menu.</li></ol>`;
  if (kind === "pacman") return `<ol class="small"><li>In a terminal: ${cmd(`sudo pacman -U ${f}`)}</li>
    <li>StormAmp is then in your apps menu.</li></ol>`;
  return `<ol class="small"><li>Make it able to run: in your file manager, its Properties › Permissions › <b>Allow executing file as program</b>; or in a terminal: ${cmd(`chmod +x ${f}`)}</li>
    <li>Open it (double-click, or ${cmd(f)} in the terminal). Keep it where it is, or move it somewhere of your own first, like <code>~/Applications</code>: it updates itself there.</li>
    <li>If it won't start on Ubuntu or Mint, install FUSE 2 once: ${cmd("sudo apt install libfuse2t64")} (on older ones <code>libfuse2</code>).</li></ol>`;
}
// The Copy buttons in a box's install steps: the clipboard, or (a page on plain http, where browsers keep it from pages)
// a hidden box copied the old way; if neither works, the command is selected for Ctrl+C.
function linuxCopyClicks(b) {
  b.addEventListener("click", async (ev) => {
    const btn = ev.target.closest(".lp-copy");
    if (!btn) return;
    ev.preventDefault();
    const text = btn.dataset.cmd;
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {}
    if (!ok) {
      const t = document.createElement("textarea");
      t.value = text; t.setAttribute("readonly", ""); t.style.cssText = "position:fixed;left:-9999px;top:0";
      b.appendChild(t); t.select();
      try { ok = document.execCommand("copy"); } catch {}
      t.remove();
    }
    if (ok) { btn.textContent = "Copied ✓"; setTimeout(() => { btn.textContent = "Copy"; }, 2000); }
    else { const c = btn.previousElementSibling; const r = document.createRange(); r.selectNodeContents(c); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); btn.textContent = "Press Ctrl+C"; }
  });
}
async function offerLinuxApp(asked) {
  const ua = navigator.userAgent, KEY = "ppe.linuxAppOffer", PICK = "ppe.linuxPkg";
  if (!asked && (S.offline || !S.user || window.StormAmpPC || /StormAmpPC\//.test(ua))) return;
  if (!asked) try { if (Date.now() - Number(localStorage.getItem(KEY) || 0) < 30 * 864e5) return; } catch { return; }
  let rel;
  try { rel = await api("/api/app/linux"); } catch (e) { if (asked) toast(e.message, 6000); return; }
  const P = rel?.packages || {};
  if (!Object.keys(P).length) { if (asked) toast("There's no Linux app published on this StormAmp yet", 6000); return; }
  let arch = /aarch64|arm64|armv8/i.test(ua) ? "arm64" : "x64";
  try { const h = await navigator.userAgentData?.getHighEntropyValues?.(["architecture"]); if (h?.architecture === "arm") arch = "arm64"; } catch {}
  const has = (k, a) => !!P[`${k}-${a}`];
  if (!Object.keys(LINUX_PKGS).some((k) => has(k, arch))) arch = arch === "x64" ? "arm64" : "x64";
  let kind = "";
  try { kind = localStorage.getItem(PICK) || ""; } catch {}
  if (!LINUX_PKGS[kind]) kind = linuxPkgFor(ua);
  if (!has(kind, arch)) kind = Object.keys(LINUX_PKGS).find((k) => has(k, arch));
  if (!asked && $("#dlg").open) return;
  const ver = rel.version || "";
  const file = () => `StormAmpPlayer-${ver}-${arch}.${LINUX_PKGS[kind].ext}`;
  const mb = (k, a) => has(k, a) ? `${Math.max(1, Math.round(P[`${k}-${a}`].size / 1048576))} MB` : "not published";
  const draw = (b) => {
    for (const r of b.querySelectorAll("input[name=linuxPkg]")) {
      r.disabled = !has(r.value, arch);
      r.checked = r.value === kind;
      r.closest("label").querySelector(".lp-mb").textContent = mb(r.value, arch);
    }
    b.querySelector(".lp-steps").innerHTML = `<p class="small" style="margin-bottom:2px"><b>Installing it:</b></p>` + linuxInstallSteps(kind, file());
  };
  const ok = await dialog("Get the Linux App",
    `<p>StormAmp has an app for Linux${ver ? ` (version ${esc(ver)})` : ""}: it plays from the tray with the window closed, works with your keyboard's media keys and your desktop's media controls, keeps downloads in a folder you choose, and plays music from your own folders.</p>` +
    Object.entries(LINUX_PKGS).map(([k, x]) => `<label class="rradio" style="display:block;margin:6px 0"><input type="radio" name="linuxPkg" value="${k}"> <b>${esc(x.name)}</b> (<span class="lp-mb"></span>): ${esc(x.what)}</label>`).join("") +
    `<p class="small">Its kind of processor: <label class="rradio"><input type="radio" name="linuxArch" value="x64"${arch === "x64" ? " checked" : ""}> x64 (Intel / AMD)</label>
      <label class="rradio"><input type="radio" name="linuxArch" value="arm64"${arch === "arm64" ? " checked" : ""}> arm64 (ARM, like a Raspberry Pi 4 or 5)</label></p>` +
    `<div class="lp-steps"></div>`,
    { ok: "Download", cancel: "Not Now", onOpen: (b) => {
      draw(b);
      linuxCopyClicks(b);
      b.onchange = (ev) => {
        if (ev.target.name === "linuxPkg") kind = ev.target.value;
        else if (ev.target.name === "linuxArch") { arch = ev.target.value; if (!has(kind, arch)) kind = Object.keys(LINUX_PKGS).find((k) => has(k, arch)) || kind; }
        else return;
        draw(b);
      };
    } });
  try { localStorage.setItem(KEY, String(Date.now())); } catch {}
  if (!ok || !has(kind, arch)) return;
  try { localStorage.setItem(PICK, kind); } catch {}
  location.href = `/api/app/linux/${kind}-${arch}`;
  // (the steps again, as the box went with the click: the download goes on behind this)
  setTimeout(() => dialog("Installing the Linux App",
    `<p>${esc(file())} is downloading (${mb(kind, arch)}). Once it's done:</p>` + linuxInstallSteps(kind, file()), { ok: "", cancel: "Close", onOpen: linuxCopyClicks }), 400);
}
// The watch app (2026-11-13: Settings › Devices › Watch App): its download, and how to put it on a watch. Wear OS
// only installs apps from its Play Store or over adb (wireless debugging), so the first install is from the phone (Install on Watch) or by hand; after that it updates itself.
async function watchAppDialog() {
  let rel;
  try { rel = await api("/api/app/watch"); } catch (e) { toast(e.message, 6000); return; }
  if (!rel?.size) { toast("There's no watch app published on this StormAmp yet", 6000); return; }
  const mb = Math.max(1, Math.round(rel.size / 1048576));
  const PA = window.StormAmpApp;
  if (PA?.watchFind) {                     // (the phone app: it installs it on the watch itself, no PC)
    const go = await dialog("Get the Watch App",
      `<p>StormAmp for Wear OS watches (Galaxy Watch 4 and later, Pixel Watch), version ${esc(rel.versionName || "")}, ${mb} MB. ` +
      "It shows and controls StormAmp on this phone, and can keep songs on the watch to play through earbuds or its speaker.</p>" +
      "<p>This phone can put it on your watch over the Wi-Fi, using the watch's Wireless debugging: no computer needed.</p>" +
      `<p class="muted small">Or <a href="/api/app/watch.apk">download the APK</a> to install it some other way.</p>`,
      { ok: "Install on Watch", cancel: "Close" });
    if (go) setTimeout(() => keepBack(watchInstallDialog));
    return;
  }
  const ok = await dialog("Get the Watch App",
    `<p>StormAmp for Wear OS watches (Galaxy Watch 4 and later, Pixel Watch), version ${esc(rel.versionName || "")}, ${mb} MB. ` +
    "It shows and controls StormAmp on your phone, and can keep songs on the watch to play through earbuds or its speaker. " +
    "The phone needs the StormAmp app too: the watch signs in through it.</p>" +
    "<p>Watches only install apps from their own Play Store or over wireless debugging, so this one goes on by hand:</p>" +
    "<ol>" +
    "<li>On the watch: Settings › About watch › Software information (Pixel: System › About › Versions). Tap Software version (or Build number) until Developer options turn on.</li>" +
    "<li>Settings › Developer options: turn on ADB debugging and Wireless debugging. The watch and the computer or phone doing the install must be on the same Wi-Fi.</li>" +
    "<li>Wireless debugging › Pair new device shows an address and a code. On a computer with Android's platform tools:" +
    "<br><code>adb pair &lt;address&gt; &lt;code&gt;</code><br><code>adb connect &lt;the watch's address:port&gt;</code><br><code>adb install -r StormAmpWatch.apk</code>" +
    "<br>Or from a phone, with an app that installs to watches over wireless debugging.</li>" +
    "<li>Turn Wireless debugging off again when it's done.</li></ol>" +
    "<p>A new version goes on the same way, and the watch keeps its songs and settings.</p>",
    { ok: "Download", cancel: "Close" });
  if (ok) location.href = "/api/app/watch.apk";
}
// Install on Watch (2026-11-13, the phone app's WatchInstall.kt): finds watches with Wireless debugging on, pairs with the
// code the watch shows, and installs the watch app from the server. The list is drawn again only when it changes (so a
// code being typed isn't lost); where it's at is asked every half second while the dialog's open.
async function watchInstallDialog() {
  const PA = window.StormAmpApp;
  let timer = 0, drawn = "", autoFor = "";
  const st = () => { try { return JSON.parse(PA.watchState()); } catch { return { phase: "error", error: "The app didn't answer", watches: [] }; } };
  const busy = (p) => ["pairing", "downloading", "connecting", "installing"].includes(p);
  const say = {
    looking: "", pairing: "Pairing…", paired: "Paired ✓", downloading: "Getting the watch app from StormAmp…",
    connecting: "Connecting to the watch…", installing: "Installing on the watch… (this takes a minute)",
  };
  const row = (w, s) => {
    const name = esc(w.id) + ` <span class="muted small">${esc(w.host)}</span>`;
    let act;
    if (w.connect && w.paired) act = `<button type="button" class="primary" data-install="${esc(w.host)}:${w.connect}" ${busy(s.phase) ? "disabled" : ""}>Install</button>`;
    else if (w.pair) act = `<span class="wi-pair"><input type="text" inputmode="numeric" maxlength="6" placeholder="Code" data-code="${esc(w.id)}" aria-label="Pairing code">` +
      `<button type="button" data-pair="${esc(w.id)}" data-at="${esc(w.host)}:${w.pair}" ${busy(s.phase) ? "disabled" : ""}>Pair</button></span>`;
    else act = `<span class="muted small">On the watch: Wireless debugging › Pair new device</span>`;
    return `<div class="sd-row"><div class="sd-what"><b>⌚ ${name}</b></div>${act}</div>`;
  };
  const draw = (b) => {
    const s = st();
    const ws = s.watches || [];
    const key = JSON.stringify(ws.map((w) => [w.id, w.host, w.pair, w.connect, w.paired])) + busy(s.phase);
    if (key !== drawn) {
      drawn = key;
      // (codes being typed carried over: pairing starting, or failing, draws the list again - and emptied them. 23 Dec 2026)
      const list = b.querySelector("#wiList"), typed = {};
      for (const i of list.querySelectorAll("input[data-code]")) typed[i.dataset.code] = i.value;
      const had = document.activeElement?.dataset?.code;
      list.innerHTML = ws.length ? ws.map((w) => row(w, s)).join("")
        : `<p class="muted">Looking for watches with Wireless debugging on…</p>`;
      for (const i of list.querySelectorAll("input[data-code]")) {
        if (typed[i.dataset.code]) i.value = typed[i.dataset.code];
        if (had && i.dataset.code === had) i.focus();
      }
    }
    let msg = s.phase === "error" ? `<span class="bad">${esc(s.error)}</span>`
      : s.phase === "done" ? `StormAmp ${esc(s.detail)} is on ${esc(s.watch || "the watch")} ✓ It's in the watch's app list.` +
        "<br>Turn Wireless debugging off on the watch now (Settings › Developer options)."
      : (say[s.phase] || "") + (s.phase === "installing" && s.detail ? ` (version ${esc(s.detail)})` : "");
    b.querySelector("#wiStatus").innerHTML = msg;
    // (once paired, it installs as soon as the watch's connect address shows: that's what pairing was for)
    if (s.phase === "paired" && autoFor) {
      const w = ws.find((x) => x.id === autoFor && x.connect);
      if (w) { autoFor = ""; PA.watchInstall(w.host, w.connect); }
    }
  };
  await dialog("Install on Watch", `<div class="td-page sd-page">
    <ol class="small">
      <li>On the watch, the first time: Settings › About watch › Software information (Pixel: System › About › Versions). Tap Software version (or Build number) until Developer options turn on.</li>
      <li>Settings › Developer options: turn on <b>ADB debugging</b> and <b>Wireless debugging</b>. The watch and this phone must be on the same Wi-Fi.</li>
      <li>The first time, also open Wireless debugging › <b>Pair new device</b> on the watch, and type the code it shows here.</li>
    </ol>
    <div id="wiList"></div>
    <details class="small"><summary>Not found? Type the watch's addresses instead</summary>
      <p class="muted">The Wi-Fi may hide it. The watch shows them: Pair new device shows the pairing address and code; Wireless debugging itself shows the IP address and port to install to.</p>
      <p class="wi-pair"><input type="text" id="wiPairAt" placeholder="Pairing address, like 192.168.1.40:41235" style="width:auto;flex:1">
        <input type="text" inputmode="numeric" maxlength="6" placeholder="Code" id="wiPairCode"><button type="button" id="wiPairGo">Pair</button></p>
      <p class="wi-pair"><input type="text" id="wiInstAt" placeholder="IP address and port, like 192.168.1.40:38411" style="width:auto;flex:1">
        <button type="button" id="wiInstGo">Install</button></p>
    </details>
    <p id="wiStatus" class="small" aria-live="polite"></p></div>`, { ok: "", cancel: "Close", onOpen: (b) => {
    PA.watchFind();
    timer = setInterval(() => draw(b), 500);
    draw(b);
    b.onclick = (ev) => {
      const inst = ev.target.closest("[data-install]"), pr = ev.target.closest("[data-pair]");
      const hp = (v) => { const m = /^\s*([\d.]+|\[?[0-9a-f:]+\]?):(\d{2,5})\s*$/i.exec(v || ""); return m ? [m[1].replace(/[[\]]/g, ""), Number(m[2])] : null; };
      if (ev.target.id === "wiPairGo") {
        const at = hp(b.querySelector("#wiPairAt").value), code = b.querySelector("#wiPairCode").value.trim();
        if (!at) return toast("Type the pairing address as the watch shows it, like 192.168.1.40:41235");
        if (!/^\d{6}$/.test(code)) return toast("Type the 6-digit code the watch shows");
        PA.watchPair("typed-" + at[0], at[0], at[1], code);
        return;
      }
      if (ev.target.id === "wiInstGo") {
        const at = hp(b.querySelector("#wiInstAt").value);
        if (!at) return toast("Type the IP address and port Wireless debugging shows, like 192.168.1.40:38411");
        PA.watchInstall(at[0], at[1]);
        return;
      }
      if (inst) {
        const [h, p] = inst.dataset.install.split(":");
        PA.watchInstall(h, Number(p));
      } else if (pr) {
        const code = (b.querySelector(`[data-code="${CSS.escape(pr.dataset.pair)}"]`)?.value || "").trim();
        if (!/^\d{6}$/.test(code)) return toast("Type the 6-digit code the watch shows");
        const [h, p] = pr.dataset.at.split(":");
        autoFor = pr.dataset.pair;
        PA.watchPair(pr.dataset.pair, h, Number(p), code);
      }
    };
  } });
  clearInterval(timer);
  try { PA.watchStop(); } catch {}
}
// Install on Android TV (27 Dec 2026, the server's tvinstall.py; owner only): the server puts the Android app on an Android
// TV box with Google's adb, fetched from Google when the owner asks (Get ADB) or one already on the server. Works from
// any page (a browser, the Windows or Linux app, the phone app). Where it's at is asked every second while it's open.
async function tvInstallDialog() {
  let s;
  try { s = await api("/api/tvinstall"); } catch (e) { return toast(e.message, 8000); }
  let timer = 0, drawn = "";
  const FROM = { chosen: "the one you chose", fetched: "fetched from Google", path: "on the server's PATH", sdk: "Android Studio's" };
  const busyNow = () => s.busy;
  const adbPart = () => s.adb
    ? `<p class="small muted">Using adb ${esc(s.version || "")} (${esc(FROM[s.adbFrom] || s.adbFrom)}). <a href="#" id="tiAdbMore">Change…</a></p>`
    : `<p>To do this the server needs <b>adb</b>, Android's own tool for installing apps (part of Google's platform tools). StormAmp can't come with it: Google's licence doesn't allow that.</p>` +
      (s.canFetch ? `<p><button type="button" class="primary" id="tiGet">Get ADB</button> <span class="small muted">fetches it from Google (about 7 MB) into StormAmp's data folder. By getting it you accept <a href="${esc(s.licence)}" target="_blank" rel="noopener">Google's terms for the platform tools</a>.</span></p>`
       : s.canApt ? `<p><button type="button" class="primary" id="tiGet">Get ADB</button> <span class="small muted">installs it on the server with apt-get (Google has no copy for this kind of computer).${s.docker ? " In Docker it lasts until the container is made again." : ""}</span></p>`
       : `<p>Install it on the server${s.command ? ` with <code>${esc(s.command)}</code>` : ""}, then choose <b>Check Again</b>.</p><p><button type="button" id="tiRecheck">Check Again</button></p>`);
  const pathPart = () => `<p class="wi-pair small" id="tiPathRow" ${s.adb && !s.chosen ? "hidden" : ""}><input type="text" id="tiPath" placeholder="Or the full path to an adb already on the server" value="${esc(s.chosen || "")}" style="width:auto;flex:1">` +
    `<button type="button" id="tiPathGo">Use This</button>${s.chosen ? `<button type="button" id="tiPathClear">Look for One</button>` : ""}${s.adbFrom === "fetched" ? `<button type="button" id="tiRemove">Remove Google's Copy</button>` : ""}</p>`;
  const row = (f) => {
    const name = `${esc(f.name.replace(/^adb-/, ""))} <span class="muted small">${esc(f.host)}:${f.port}</span>`;
    const act = f.kind === "pair"
      ? `<span class="wi-pair"><input type="text" inputmode="numeric" maxlength="6" placeholder="Code" data-code="${esc(f.host)}:${f.port}" aria-label="Pairing code"><button type="button" data-pair="${esc(f.host)}:${f.port}" ${busyNow() ? "disabled" : ""}>Pair</button></span>`
      : `<button type="button" class="primary" data-install="${esc(f.host)}:${f.port}" ${busyNow() || !s.apk ? "disabled" : ""}>Install</button>`;
    return `<div class="sd-row"><div class="sd-what"><b>📺 ${name}</b>${f.kind === "pair" ? ' <span class="sd-here">Pairing</span>' : ""}</div>${act}</div>`;
  };
  const draw = (b) => {
    const key = JSON.stringify([s.adb, s.adbFrom, s.chosen, s.version, s.busy, s.apk, s.found]);
    if (key !== drawn) {
      drawn = key;
      const typed = {};
      for (const i of b.querySelectorAll("input[data-code]")) typed[i.dataset.code] = i.value;
      b.querySelector("#tiAdb").innerHTML = adbPart() + pathPart();
      b.querySelector("#tiFind").hidden = !s.adb;
      b.querySelector("#tiList").innerHTML = s.found?.length ? s.found.map(row).join("") : "";
      for (const i of b.querySelectorAll("input[data-code]")) if (typed[i.dataset.code]) i.value = typed[i.dataset.code];
      for (const x of b.querySelectorAll("#tiInstGo, #tiPairGo, #tiLook")) x.disabled = s.busy || !s.adb || (x.id === "tiInstGo" && !s.apk);
    }
    const pct = s.progress && s.phase === "fetching" ? ` ${s.progress}%` : "";
    b.querySelector("#tiStatus").innerHTML = s.phase === "error" ? `<span class="bad">${esc(s.error)}</span>`
      : s.phase === "done" ? `${esc(s.detail)} ✓<br>Turn its debugging off again now if you like (Settings › Device Preferences › Developer options). StormAmp updates itself from here on.`
      : s.phase === "allow" ? `<b>${esc(s.detail)}</b>`
      : s.phase === "idle" ? (s.apk ? "" : `<span class="bad">There's no Android app published on this StormAmp yet.</span>`)
      : esc(s.detail || "") + pct;
  };
  const go = async (b, what, body) => {
    try { s = await api(`/api/tvinstall/${what}`, body || {}); } catch (e) { toast(e.message, 8000); }
    draw(b);
  };
  const hp = (v, dflt) => { const m = /^\s*([A-Za-z0-9.\-]+|\[[0-9a-f:]+\])(?::(\d{1,5}))?\s*$/i.exec(v || ""); return m && (m[2] || dflt) ? [m[1].replace(/[[\]]/g, ""), Number(m[2] || dflt)] : null; };
  await dialog("Install on Android TV", `<div class="td-page sd-page">
    <div id="tiAdb"></div>
    <p class="small">Puts StormAmp on an Android TV, Google TV, box or stick over its developer mode, from the server: no Play Store, no USB stick. Once it's on, StormAmp updates itself.</p>
    <details class="small td-fold" ${s.found?.length ? "" : "open"}><summary>Turning on developer mode (once)</summary>
      <p><b>1. Become a developer.</b> Find the build number and select it seven times, until it says <i>You are now a developer</i>:</p>
      <ul>
        <li><b>Google TV</b> (Chromecast with Google TV, newer Sony, TCL, Hisense): Settings › System › About › <b>Android TV OS build</b>.</li>
        <li><b>Android TV</b> (older TVs, NVIDIA Shield, Mi Box and most boxes): Settings › Device Preferences › About › <b>Build</b>.</li>
        <li><b>Fire TV</b>: Settings › My Fire TV › About › select the <b>device's name</b> (Fire TV Stick, say).</li>
      </ul>
      <p><b>2. Turn on debugging.</b> In <b>Developer options</b> (Google TV: Settings › System; Android TV: Settings › Device Preferences; Fire TV: Settings › My Fire TV):</p>
      <ul>
        <li><b>Network debugging</b> if it has it (NVIDIA Shield, many boxes), otherwise <b>USB debugging</b> (Google TV and most others; it works over the network too). Fire TV: <b>ADB debugging</b>.</li>
        <li>Android 11 and later can use <b>Wireless debugging</b> instead, with a pairing code: see below.</li>
      </ul>
      <p><b>3. Find its address</b> if Look on the Network doesn't find it: Settings › Network &amp; Internet › your Wi-Fi or Ethernet shows its <b>IP address</b> (Fire TV: My Fire TV › About › Network). The TV and this server must be on the same network.</p>
      <p><b>4. Install.</b> Choose Install below. The TV asks <i>Allow USB debugging?</i> (or <i>Allow network debugging?</i>): tick <b>Always allow from this computer</b>, then OK, and choose Install again if it gave up waiting.</p>
      <p class="muted">You can turn debugging off again afterwards: StormAmp updates itself from then on.</p>
    </details>
    <div id="tiFind">
      <div id="tiList"></div>
      <p class="small">${s.docker ? `<span class="muted">StormAmp in Docker can't look on the network for TVs: type the TV's address.</span>` : `<button type="button" id="tiLook">Look on the Network</button>`}</p>
      <p class="wi-pair"><input type="text" id="tiInstAt" placeholder="The TV's address, like 192.168.1.50 (port 5555 unless you add one)" style="width:auto;flex:1">
        <button type="button" class="primary" id="tiInstGo">Install</button></p>
      <details class="small"><summary>Wireless debugging with a pairing code</summary>
        <p class="muted">On the TV: Wireless debugging › Pair device with pairing code shows an address and a code. Pair once, then Install with the IP address and port the Wireless debugging screen itself shows.</p>
        <p class="wi-pair"><input type="text" id="tiPairAt" placeholder="Pairing address, like 192.168.1.50:41235" style="width:auto;flex:1">
          <input type="text" inputmode="numeric" maxlength="6" placeholder="Code" id="tiPairCode"><button type="button" id="tiPairGo">Pair</button></p>
      </details>
    </div>
    <p id="tiStatus" class="small" aria-live="polite"></p></div>`, { ok: "", cancel: "Close", onOpen: (b) => {
    draw(b);
    timer = setInterval(async () => { try { s = await api("/api/tvinstall"); draw(b); } catch {} }, 1000);
    b.onclick = (ev) => {
      const t = ev.target, inst = t.closest("[data-install]"), pr = t.closest("[data-pair]");
      if (t.id === "tiGet") return go(b, "adb");
      if (t.id === "tiRecheck") return go(b, "adbpath", { path: s.chosen || "" });
      if (t.id === "tiAdbMore") { ev.preventDefault(); b.querySelector("#tiPathRow").hidden = false; return; }
      if (t.id === "tiPathGo") return go(b, "adbpath", { path: b.querySelector("#tiPath").value });
      if (t.id === "tiPathClear") return go(b, "adbpath", { path: "" });
      if (t.id === "tiRemove") return go(b, "adbremove");
      if (t.id === "tiLook") return go(b, "find");
      if (t.id === "tiInstGo") {
        const at = hp(b.querySelector("#tiInstAt").value, 5555);
        if (!at) return toast("Type the TV's address, like 192.168.1.50 or 192.168.1.50:5555");
        return go(b, "install", { host: at[0], port: at[1] });
      }
      if (t.id === "tiPairGo") {
        const at = hp(b.querySelector("#tiPairAt").value), code = b.querySelector("#tiPairCode").value.trim();
        if (!at) return toast("Type the pairing address as the TV shows it, like 192.168.1.50:41235");
        if (!/^\d{6}$/.test(code)) return toast("Type the 6-digit code the TV shows");
        return go(b, "pair", { host: at[0], port: at[1], code });
      }
      if (inst) { const [h, p] = inst.dataset.install.split(/:(?=\d+$)/); return go(b, "install", { host: h, port: Number(p) }); }
      if (pr) {
        const code = (b.querySelector(`[data-code="${CSS.escape(pr.dataset.pair)}"]`)?.value || "").trim();
        if (!/^\d{6}$/.test(code)) return toast("Type the 6-digit code the TV shows");
        const [h, p] = pr.dataset.pair.split(/:(?=\d+$)/);
        return go(b, "pair", { host: h, port: Number(p), code });
      }
    };
  } });
  clearInterval(timer);
}
// The Samsung TV app from the server (27 Dec 2026, samsungtv.py; owner only): Samsung's Tizen tools (found, or fetched
// when the owner asks), the owner's signing certificates (pointed at where they are; only their passwords are kept,
// encrypted), the TVs, and Update: signed and installed in the background. Asked every second while it's open.
// In the StormAmp app for Windows or Linux (27 Dec 2026, tvsign/) it's all done by that app, on that computer: the
// certificates and their passwords never reach the server (StormAmpPC.tvState / tvCall, answered by ppeTvDone). In a
// browser it's the owner's server doing it (samsungtv.py), until that goes.
const tvCalls = {};
let tvCallN = 0;
window.ppeTvDone = (id, json) => { const f = tvCalls[id]; delete tvCalls[id]; if (f) f(json); };
async function samsungTvDialog() {
  const PC = window.StormAmpPC;
  const viaApp = (() => { try { return !!(PC && typeof PC.tvSign === "function" && PC.tvSign()); } catch { return false; } })();
  if (!viaApp && !S.user?.owner) {
    return dialog("Samsung TV App", `<p>Putting StormAmp on your own Samsung TVs is done by the StormAmp app on your computer (Windows or Linux), so your Samsung certificates stay on that computer.</p>
      <p class="small">Open StormAmp in that app, then Settings › Devices › Samsung TV App. Get the app from Settings › Devices.</p>`, { ok: "", cancel: "Close" });
  }
  const call = (what, body) => !viaApp ? api(`/api/samsungtv/${what}`, body || {}) : new Promise((res, rej) => {
    const id = ++tvCallN;
    tvCalls[id] = (json) => {
      let o; try { o = JSON.parse(json); } catch { o = { error: "The app gave an answer StormAmp couldn't read" }; }
      if (o && o.error) rej(new Error(o.error)); else res(o);
    };
    try { PC.tvCall(id, what, JSON.stringify(body || {})); } catch (e) { delete tvCalls[id]; rej(e); }
  });
  const state = async () => viaApp ? JSON.parse(PC.tvState()) : api("/api/samsungtv");
  // (the words that differ: this computer, or the server)
  const W = viaApp ? { here: "this computer", from: "from this computer", kept: "kept encrypted on this computer, and never sent to the server" }
    : { here: "the server", from: "from here", kept: "kept encrypted on the server" };
  let s, certs = null, adding = false, drawn = "";
  try { s = await state(); } catch (e) { return toast(e.message, 8000); }
  let timer = 0;
  const FROM = { chosen: "the folder you chose", fetched: "fetched from Samsung", found: `found on ${W.here}` };
  const when = (t) => t ? new Date(t * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
  const addrs = () => (s.addresses || []).map((a) => `<b>${esc(a)}</b>`).join(" or ") || (viaApp ? "this computer's address" : "this server's address");
  const tizenPart = () => s.tizen
    ? `<p class="small muted">Using Samsung's Tizen tools in ${esc(s.tizen)} (${esc(FROM[s.tizenFrom] || s.tizenFrom)}). <a href="#" id="stTizMore">Change…</a></p>`
    : `<p>To sign and install the TV app ${W.here} needs Samsung's <b>Tizen command line tools</b> (Tizen Studio's). StormAmp can't come with them.</p>` +
      (s.canFetch ? `<p><button type="button" class="primary" id="stGet">Get Tizen CLI</button> <span class="small muted">fetches Samsung's installer (about ${s.fetchMB} MB) and installs it into StormAmp's ${viaApp ? "own folder on this computer" : "data folder"}. By getting it you accept <a href="${esc(s.licence)}" target="_blank" rel="noopener">Samsung's Tizen Studio licence</a>.</span></p>`
        : `<p class="small">Samsung has no Tizen tools for this kind of computer. Install Tizen Studio on one it supports (Windows, or 64-bit Intel/AMD Linux) and ${viaApp ? "use the StormAmp app" : "run StormAmp"} there.</p>`);
  const pathPart = () => `<p class="wi-pair small" id="stPathRow" ${s.tizen && !s.chosen ? "hidden" : ""}><input type="text" id="stPath" placeholder="Or the tizen-studio folder already on ${W.here}" value="${esc(s.chosen || "")}" style="width:auto;flex:1">` +
    `<button type="button" id="stPathGo">Use This</button>${s.chosen ? `<button type="button" id="stPathClear">Look for One</button>` : ""}${s.tizenFrom === "fetched" ? `<button type="button" id="stRemove">Remove Samsung's Copy</button>` : ""}</p>`;
  const profPart = () => (s.profiles.length ? `<div class="sd-list">${s.profiles.map((p) => `<div class="sd-row"><div class="sd-what"><b>🔏 ${esc(p.name)}</b>` +
      `<div class="muted small">${esc(p.folder)} · ${p.duids ? `${p.duids} TV${p.duids === 1 ? "" : "s"} listed` : "TVs listed unknown"} · passwords saved ${when(p.since)}</div></div>` +
      `<button type="button" data-reprof="${esc(p.name)}">Change…</button><button type="button" class="danger-ghost" data-forget="${esc(p.name)}">Forget</button></div>`).join("")}</div>`
      : `<p class="small">Choose the folder with your Samsung certificates (<code>author.p12</code> and <code>distributor.p12</code>, made with Tizen Studio's Certificate Manager), and type their two passwords once. The certificates stay where they are; StormAmp keeps only the passwords, ${W.kept}, and uses them only to sign the TV app.</p>`) +
    (adding || !s.profiles.length ? `<div class="st-add">${certs === null ? `<p class="small muted">Looking for certificates…</p>` :
      (certs.length ? `<p class="small">Found on ${W.here}:</p>${certs.map((c, i) => `<label class="small st-cert"><input type="radio" name="stCert" value="${i}" ${i === 0 ? "checked" : ""}> <b>${esc(c.name)}</b> <span class="muted">${esc(c.folder)}${c.duids.length ? ` · ${c.duids.length} TV${c.duids.length === 1 ? "" : "s"}` : ""}</span></label>`).join("")}` +
        `<label class="small st-cert"><input type="radio" name="stCert" value="typed" ${certs.length ? "" : "checked"}> Another folder:</label>` : `<p class="small muted">None found on ${W.here}: type the folder they're in.</p>`) +
      `<p class="wi-pair"><input type="text" id="stFolder" placeholder="The folder with author.p12 and distributor.p12" style="width:auto;flex:1"></p>` +
      `<p class="wi-pair"><input type="text" id="stName" maxlength="40" placeholder="Name, e.g. My TVs" style="width:auto;flex:1"></p>` +
      `<p class="wi-pair"><input type="password" id="stAuthPw" autocomplete="off" placeholder="Author certificate password" style="width:auto;flex:1"></p>` +
      `<p class="wi-pair"><input type="password" id="stDistPw" autocomplete="off" placeholder="Distributor certificate password" style="width:auto;flex:1"></p>` +
      `<p><button type="button" class="primary" id="stSaveProf">Save</button>${s.profiles.length ? ` <button type="button" id="stCancelProf">Cancel</button>` : ""}</p>`}</div>`
      : `<p><button type="button" id="stAddProf">Add Certificates…</button></p>`);
  const tvRow = (t) => {
    const profs = s.profiles.length > 1 ? `<select data-tvprof="${esc(t.id)}" aria-label="Certificates for ${esc(t.name)}">${s.profiles.map((p) => `<option ${p.name === t.profile ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>` : "";
    const got = t.installed ? `StormAmp ${esc(t.installed)} ${W.from} ${when(t.at)}` : `Not installed ${W.from} yet`;
    return `<div class="sd-row"><div class="sd-what"><b>📺 ${esc(t.name)}</b>${t.behind && t.installed ? ' <span class="sd-here">Update Available</span>' : ""}` +
      `<div class="muted small">${esc(t.host)}${t.model ? ` · ${esc(t.model)}` : ""}${t.tizen ? ` · Tizen ${esc(t.tizen)}` : ""} · ${got}</div></div>${profs}` +
      `<button type="button" data-check="${esc(t.id)}" ${s.busy ? "disabled" : ""}>Check</button>` +
      `<button type="button" class="primary" data-update="${esc(t.id)}" ${s.busy || !s.tizen || !s.profiles.length ? "disabled" : ""}>${t.installed ? "Update" : "Install"}</button>` +
      `<button type="button" class="danger-ghost" data-rmtv="${esc(t.id)}" aria-label="Remove ${esc(t.name)}">Remove</button></div>`;
  };
  const foundRow = (f) => `<div class="sd-row"><div class="sd-what"><b>📺 ${esc(f.name || f.model || f.host)}</b>` +
    `<div class="muted small">${esc(f.host)}${f.model ? ` · ${esc(f.model)}` : ""}${f.devMode ? ((s.addresses || []).includes(f.devIp) ? ` · Developer Mode: ${W.here}` : ` · Developer Mode: ${esc(f.devIp || "on")}`) : " · Developer Mode off"}</div></div>` +
    `<button type="button" data-addfound="${esc(f.host)}" data-name="${esc(f.name || "")}">Add</button></div>`;
  const draw = (b) => {
    const key = JSON.stringify([s.tizen, s.tizenFrom, s.chosen, s.profiles, s.tvs, s.found, s.busy, s.phase === "looking", s.auto, certs, adding, s.appOk]);
    if (key !== drawn) {
      drawn = key;
      const keep = {};
      for (const i of b.querySelectorAll(".st-add input[type=text], .st-add input[type=password], #stAddAt")) keep[i.id] = i.value;
      const radio = b.querySelector("input[name=stCert]:checked")?.value;
      b.querySelector("#stTizen").innerHTML = tizenPart() + pathPart();
      b.querySelector("#stProfs").innerHTML = profPart();
      b.querySelector("#stTvs").innerHTML = s.tvs.length ? `<div class="sd-list">${s.tvs.map(tvRow).join("")}</div>` : `<p class="small muted">No TVs yet: add one below.</p>`;
      b.querySelector("#stFound").innerHTML = (s.busy && s.phase === "looking"
        ? `<p class="small st-looking" aria-live="polite"><span class="st-spin" aria-hidden="true"></span> Looking on the network… <span id="stLookPct"></span> <button type="button" id="stLookStop">Cancel</button></p>` : "") +
        (s.found?.length ? `<div class="sd-list">${s.found.map(foundRow).join("")}</div>` : "");
      for (const [id, v] of Object.entries(keep)) { const i = b.querySelector("#" + id); if (i) i.value = v; }
      if (radio) { const r = b.querySelector(`input[name=stCert][value="${radio}"]`); if (r) r.checked = true; }
      b.querySelector("#stAll").disabled = s.busy || !s.tizen || !s.profiles.length || !s.tvs.length;
      const look = b.querySelector("#stLook");
      if (look) look.disabled = s.busy;
      b.querySelector("#stAuto").checked = !!s.auto;
    }
    const pct = s.progress && s.phase === "fetching" ? ` ${s.progress}%` : "";
    const lp = b.querySelector("#stLookPct");
    if (lp) lp.textContent = s.progress ? `${s.progress}%` : "";
    const res = (s.results || []).map((r) => `<li class="${r.ok ? "" : "bad"}"><b>${esc(r.name)}</b>: ${esc(r.msg)}</li>`).join("");
    b.querySelector("#stStatus").innerHTML = (s.phase === "looking" ? "" : s.phase === "error" ? `<span class="bad">${esc(s.error)}</span>`
      : !s.appOk ? `<span class="bad">${viaApp ? "The TV app's files haven't come from the server yet." : "This server hasn't got the TV app's files (its tizen folder)."}</span>`
      : esc(s.detail || "") + pct + (s.busy ? " …" : "")) + (res ? `<ul class="small">${res}</ul>` : "");
  };
  const go = async (b, what, body) => {
    try { s = await call(what, body); } catch (e) { toast(e.message, 8000); return false; }
    draw(b);
    return true;
  };
  const findCerts = async (b) => {
    try { certs = (await call("certs", {})).found || []; } catch (e) { certs = []; toast(e.message, 8000); }
    draw(b);
    const f = b.querySelector("#stFolder"), n = b.querySelector("#stName");
    if (certs.length && f && !f.value) { f.value = certs[0].folder; if (n && !n.value) n.value = certs[0].name; }
  };
  await dialog("Samsung TV App", `<div class="td-page sd-page st-page">
    <p class="small">Puts StormAmp on your Samsung TVs ${W.from}, and keeps it up to date: signed with your own Samsung certificates and installed over each TV's Developer Mode, in the background. StormAmp's TV app is ${esc(s.app || "?")} on the server.${viaApp ? "" : " (The StormAmp app for Windows or Linux can do this too, keeping the certificates on that computer.)"}</p>
    <h4 class="set-h">Samsung's Tools</h4><div id="stTizen"></div>
    <h4 class="set-h">Signing</h4><div id="stProfs"></div>
    <h4 class="set-h">TVs</h4>
    <details class="small"><summary>Setting up a TV (once)</summary><ol>
      <li>On the TV, open <b>Apps</b>. Newer TVs (2021 and later): go to <b>App Settings</b> at the bottom of Apps.</li>
      <li>Type <b>1 2 3 4 5</b>: with the remote's number keys, or its <b>123</b> button's on-screen keypad (or the SmartThings app's remote).</li>
      <li>Turn <b>Developer mode</b> On, set <b>Host PC IP</b> to ${addrs()}, then OK.</li>
      <li>Restart the TV (hold the power button until it turns off and on again).</li>
      <li>Add it below, then Check. Your certificates must list the TV: make them in Certificate Manager with it connected.</li></ol></details>
    <div id="stTvs"></div>
    <p class="wi-pair"><input type="text" id="stAddAt" placeholder="A TV's address, like 192.168.1.40" style="width:auto;flex:1"><button type="button" id="stAddGo">Add</button>
      ${s.docker ? "" : `<button type="button" id="stLook">Look on the Network</button>`}</p>
    <div id="stFound"></div>
    <p><button type="button" class="primary" id="stAll">Update All TVs</button></p>
    <label class="set-row st-auto"><span class="set-text"><b>Update the TVs by Themselves</b><small>${viaApp ? "While this app is open, when" : "When"} the server brings a newer TV app, it's put on each TV that's on, checked every half hour. Never while a TV is playing.</small></span><input type="checkbox" class="switch" id="stAuto"></label>
    <div id="stStatus" class="small" aria-live="polite"></div></div>`, { ok: "", cancel: "Close", onOpen: (b) => {
    draw(b);
    if (!s.profiles.length) findCerts(b);
    timer = setInterval(async () => { try { s = await state(); draw(b); } catch {} }, 1000);
    b.onchange = (ev) => {
      const t = ev.target;
      if (t.id === "stAuto") return go(b, "auto", { on: t.checked });
      if (t.name === "stCert") {
        const c = certs?.[Number(t.value)];
        b.querySelector("#stFolder").value = c ? c.folder : "";
        if (c) b.querySelector("#stName").value = c.name;
      }
      if (t.dataset.tvprof) return go(b, "edittv", { tv: t.dataset.tvprof, profile: t.value });
    };
    b.onclick = async (ev) => {
      const t = ev.target;
      if (t.id === "stGet") return go(b, "tizen");
      if (t.id === "stTizMore") { ev.preventDefault(); b.querySelector("#stPathRow").hidden = false; return; }
      if (t.id === "stPathGo") return go(b, "tizenpath", { path: b.querySelector("#stPath").value });
      if (t.id === "stPathClear") return go(b, "tizenpath", { path: "" });
      if (t.id === "stRemove") return go(b, "tizenremove");
      if (t.id === "stAddProf") { adding = true; drawn = ""; draw(b); return findCerts(b); }
      if (t.id === "stCancelProf") { adding = false; drawn = ""; return draw(b); }
      if (t.dataset.reprof) {
        const p = s.profiles.find((x) => x.name === t.dataset.reprof);
        adding = true; drawn = ""; certs = certs || []; draw(b);
        b.querySelector("#stFolder").value = p.folder; b.querySelector("#stName").value = p.name;
        const typed = b.querySelector('input[name=stCert][value="typed"]'); if (typed) typed.checked = true;
        b.querySelector("#stAuthPw").placeholder = "Author password (empty: keep the saved one)";
        b.querySelector("#stDistPw").placeholder = "Distributor password (empty: keep the saved one)";
        return;
      }
      if (t.id === "stSaveProf") {
        const v = (id) => b.querySelector(id).value;
        t.disabled = true;
        const ok = await go(b, "profile", { name: v("#stName").trim(), folder: v("#stFolder").trim(), author: v("#stAuthPw"), distributor: v("#stDistPw") });
        t.disabled = false;
        if (ok) { adding = false; drawn = ""; draw(b); toast(`Saved: the passwords are ${W.kept}`); }
        return;
      }
      if (t.dataset.forget) {           // (asked twice: the passwords go; the certificate files aren't touched)
        if (!t.dataset.sure) { t.dataset.sure = "1"; t.textContent = "Forget Passwords?"; return; }
        return go(b, "forgetprofile", { name: t.dataset.forget });
      }
      if (t.id === "stAddGo") {
        const at = b.querySelector("#stAddAt").value.trim();
        if (!at) return toast("Type the TV's address, like 192.168.1.40");
        if (await go(b, "addtv", { host: at })) b.querySelector("#stAddAt").value = "";
        return;
      }
      if (t.id === "stLook") return go(b, "find");
      if (t.id === "stLookStop") { t.disabled = true; t.textContent = "Stopping…"; return go(b, "findstop"); }
      if (t.dataset.addfound) return go(b, "addtv", { host: t.dataset.addfound, name: t.dataset.name });
      if (t.dataset.check) return go(b, "check", { tv: t.dataset.check });
      if (t.dataset.update) return go(b, "update", { tvs: [t.dataset.update] });
      if (t.dataset.rmtv) {             // (asked twice: off the list only; StormAmp stays on the TV)
        if (!t.dataset.sure) { t.dataset.sure = "1"; t.textContent = "Remove From List?"; return; }
        return go(b, "removetv", { tv: t.dataset.rmtv });
      }
      if (t.id === "stAll") return go(b, "update", {});
    };
  } });
  clearInterval(timer);
}
// The bar under the header while there's no server: what can still be done here, and the ways out - Try Again,
// and, in the Windows app, the server's address (it may be the address that's wrong, not the server that's off).
function offBar(on) {
  const bar = $("#offlineNote");
  if (!on) { bar.hidden = true; return; }
  // (only what's downloaded decides the words: Music on This PC is offered in the Windows app whether or not
  // any folders have been chosen for it, so it can't stand for "there's something to play")
  const some = Offline.lists().length || Offline.books().length;
  $("#offText").textContent = S.plexOff
    ? (some ? "Plex is off. Your downloads, Books and music services still work; the rest of your library waits until it's back."
      : "Plex is off. Books and music services still work; your library waits until it's back.")
    : some
    ? "StormAmp can't be reached. Your downloads play as usual; everything else waits until it's back."
    : "StormAmp can't be reached. Nothing's downloaded here, so there's nothing of StormAmp's to play until it's back.";
  $("#btnOffServer").hidden = S.plexOff || !window.StormAmpPC?.changeServer;
  bar.hidden = false;
}
$("#btnOffServer").onclick = () => window.StormAmpPC?.changeServer();
function goOffline() {
  bootDone();
  S.offline = true;
  document.body.classList.add("offline");
  document.body.classList.toggle("offline-books", Offline.books().length > 0);   // (Books: the downloaded ones)
  offBar(true);
  $("#libStatus").textContent = "Offline";
  if (S.app !== "play") { S.app = "play"; renderApp(); } else fitModes();
  setView("viewEmpty");
  renderPlaylists();
  restoreQueue();
  updateAhead();                                   // stop fetching, keep what's there
  lookForServer();
}
// Losing the connection while it's in use (2026-11-13): a request with no answer has the server asked twice more (a
// blip isn't enough), then it's offline mode, saying so: the screen and the music as they are, the downloads
// playable, covers from the device. Looked for every 15 s; once it answers, back online by itself.
let lostCheck = null, backTimer = 0, lostHidden = false;
// (in the background with nothing playing, the phone or Windows lets the connection go: not offline
// mode for that, but asked again once the app's back on screen, 2026-11-15)
const idleHidden = () => document.hidden && (typeof audio === "undefined" || audio.paused);
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !lostHidden) return;
  lostHidden = false;
  lostServer(true);
});
function lostServer(woke = false) {
  if (S.offline || lostCheck || !W.entered) return;
  if (idleHidden()) { lostHidden = true; return; }
  if (!navigator.onLine && !woke) return void offlineNow();   // (no network at all, as the phone says: no need to ask)
  lostCheck = (async () => {
    // (just back on screen: the network may take a few seconds to come back)
    if (woke) for (let n = 0; n < 10 && !navigator.onLine; n++) await new Promise((ok) => setTimeout(ok, 500));
    for (let n = 0; n < (woke ? 3 : 2); n++) {
      if (await serverAnswers()) { if (woke) statusSoon(0); return; }
      await new Promise((ok) => setTimeout(ok, 2000));
    }
    if (!S.offline) offlineNow();
  })().finally(() => { lostCheck = null; });
}
async function serverAnswers() {
  try {
    const r = await fetch("/api/find", { cache: "no-store", ...(AbortSignal.timeout ? { signal: AbortSignal.timeout(6000) } : {}) });
    return r.ok;                                   // (the proxy's 502 for a server that's off: not answering)
  } catch { return false; }
}
function offlineNow() {
  S.offline = true;
  clearTimeout(statusTimer);
  document.body.classList.add("offline");
  document.body.classList.toggle("offline-books", Offline.books().length > 0);
  offBar(true);
  $("#libStatus").textContent = "Offline";
  fitModes();                                      // (offline's tabs: fitted, and never none)
  toast(Offline.lists().length || Offline.books().length
    ? "Can't reach StormAmp: switched to offline mode. Your downloads still play, and playlist and look changes are saved once it's back."
    : "Can't reach StormAmp: switched to offline mode. Nothing's downloaded, so only what's already loaded can play.", 8000);
  renderPlaylists();                               // (the downloaded ones)
  if (S.pv && document.querySelector("#viewPlaylist:not([hidden])")) renderPv();   // (its buttons as offline: no Tidarr, no Share)
  updateAhead();                                   // stop fetching, keep what's there
  lookForServer();
}
// StormAmp answers but Plex doesn't (2026-11-23): the downloads, as offline, with the rest of StormAmp still there
function plexOffNow() {
  if (S.plexOff) return lookForServer();
  S.offline = S.plexOff = true;
  clearTimeout(statusTimer);
  document.body.classList.add("offline", "plex-off");
  offBar(true);
  $("#libStatus").textContent = "Plex is off";
  fitModes();
  renderPlaylists();
  if (S.pv && document.querySelector("#viewPlaylist:not([hidden])")) renderPv();
  updateAhead();                                   // stop fetching Plex's songs, keep what's there
  if (extKeys().length) loadExtLists();
  lookForServer();
}
// What the server says of Plex now, or null if the server itself doesn't answer
async function plexNow() {
  try {
    const r = await fetch("/api/session", { cache: "no-store", ...(AbortSignal.timeout ? { signal: AbortSignal.timeout(6000) } : {}) });
    return r.ok ? (await r.json()).plex || {} : null;
  } catch { return null; }
}
// (with no network at all, as the phone says (airplane mode, Wi-Fi and mobile data off): not looked for, nothing
// sent; its "online" event starts it again)
function lookForServer() {
  clearTimeout(backTimer);
  if (!navigator.onLine) return;
  backTimer = setTimeout(async () => {
    if (!S.offline) return;
    if (!navigator.onLine) return;
    if (S.plexOff) {
      const px = await plexNow();
      if (px?.off) return lookForServer();         // (still off)
      if (px) return void start();                 // (Plex is back)
      S.plexOff = false;                           // (now StormAmp itself isn't answering: plain offline mode)
      document.body.classList.remove("plex-off");
      document.body.classList.toggle("offline-books", Offline.books().length > 0);
      offBar(true);
      $("#libStatus").textContent = "Offline";
      if (S.app !== "play") { S.app = "play"; renderApp(); } else fitModes();
      renderPlaylists();
      return lookForServer();
    }
    if (await serverAnswers()) start(); else lookForServer();
  }, 15000);
}
// back online: pick up where the server is, without interrupting the music
$("#btnRetry").onclick = () => start();
// (a network again: the server asked quietly first, as it may take a moment to answer on it)
addEventListener("online", async () => {
  clearTimeout(backTimer);                         // (one way back at a time: two start()s sent the plays twice, audit 2026-11-20)
  if (!S.offline) return;
  if (await serverAnswers()) start(); else lookForServer();
});
addEventListener("offline", () => lostServer());   // (the phone says it has no connection: checked, then offline mode)
if ("serviceWorker" in navigator && isSecureContext) navigator.serviceWorker.register("/sw.js").catch(() => {});
addEventListener("DOMContentLoaded", async () => {
  linkKeep();                                        // (a share link: opened once signed in)
  await Offline.init();
  const q = new URLSearchParams(location.search);
  if (q.has("plexlogin") && !(await finishPlexLogin())) return;
  if (q.has("plexsetup") && !(await finishSetup())) return;
  await start();
  linkOpen();
  if (S.arrived) { S.arrived = false; moveStormAmp(); }   // (just moved here from another computer: what to check)
  if (q.has("tidal")) tidalReturn(q.get("tidal"));  // back from signing in to Tidal
  if (q.has("spotify")) tidalReturn(q.get("spotify"), "spotify");  // ...or to Spotify
  folLoad();                                         // (new releases from artists they follow: tidal.js)
  if (q.has("releases")) { history.replaceState(null, "", location.pathname); folOpen(); }   // (the app's notification)
  if (q.has("carhelp")) { history.replaceState(null, "", location.pathname); window.ppeCarHelp?.(); }   // (the Android Auto check's)
});
