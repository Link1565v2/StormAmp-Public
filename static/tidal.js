"use strict";
// The streaming services' mode (Tidal, YouTube Music): copies of chosen Plex
// playlists kept on the service (see tidal.py, ytmusic.py). The owner signs in here; the
// server keeps the copies in step nightly. Each playlist opens to every song and how it
// stands on the service, and songs it couldn't match for sure are put right there. On
// YouTube Music, songs it doesn't have can be uploaded from the library.

const tidalWhen = (t) => t ? new Date(typeof t === "number" ? t * 1000 : t.replace(" ", "T")).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const sv = () => SVC[isSvc(S.app) ? S.app : "tidal"];       // the service of the mode open
const tdApi = (p = "") => `/api/${sv().key}${p}`;
const tdT = (text) => text.replaceAll("{N}", sv().name);
const TD_HOME = { tidal: "Tidal", ytm: "YouTube Music", spotify: "Spotify" };

// where a song stands (_song in app.py): mark, short name, what it means
const TD_STATE = {
  on: ["✓", "On {N}", "In the {N} copy"],
  next: ["↻", "Next Sync", "Goes on {N} at the next sync"],
  review: ["?", "To Review", "Not sure it's the right song: check it"],
  none: ["✗", "Not Found", "Not found on {N}"],
  unavailable: ["⊘", "Not Playable", "{N} has it, but won't play it here"],
  skip: ["–", "Left Off", "Left off {N} (your choice)"],
  dup: ["=", "Twice", "In the playlist twice: {N} has it once"],
  uploading: ["⇡", "Uploading", "Your file is being uploaded to {N}"],
  new: ["…", "Not Looked Up", "Looked up on {N} at the next sync"],
};
const tdState = (state, i) => tdT(TD_STATE[state][i]);
const tdNorm = (x) => String(x || "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "");
const tdMark = (state) => `<span class="td-mark s-${state}" title="${esc(tdState(state, 2))}" aria-label="${esc(tdState(state, 1))}">${TD_STATE[state][0]}</span>`;

// a playlist's last sync, in marks
function tidalResult(r, chosen = true) {
  const N = sv().name;
  if (!chosen) return `<span class="muted">Not kept on ${N}</span>`;
  if (!r || !r.at) return `<span class="muted">Not synced yet</span>`;
  // a sync that failed before it got as far as counting anything: only what went wrong
  if (r.tracks == null) return `${r.error ? `<span class="${r.held ? "warn" : "bad"}">${esc(r.error)}</span><br>` : ""}<span class="muted">tried ${tidalWhen(r.at)}</span>`;
  const bits = [`${tdMark("on")} ${r.onTidal} of ${r.tracks} on ${N}`];
  if (r.review) bits.push(`${tdMark("review")} ${r.review} to review`);
  if (r.uploading) bits.push(`${tdMark("uploading")} ${r.uploading} uploading`);
  if (r.none) bits.push(`${tdMark("none")} ${r.none} not found`);
  if (r.unavailable?.length) bits.push(`${tdMark("unavailable")} ${r.unavailable.length} not playable`);
  if (r.skip) bits.push(`${tdMark("skip")} ${r.skip} left off`);
  return (r.error ? `<span class="${r.held ? "warn" : "bad"}">${esc(r.error)}</span><br>` : "") +
    `<span class="td-counts">${bits.join(" ")}</span> <span class="muted">· synced ${tidalWhen(r.at)}</span>`;
}

function tidalProgress(st) {
  const p = st.progress, u = st.upload;
  let out = "";
  if (st.running) {
    const counting = p?.total && p.step.startsWith("Finding");
    out += !p ? `<span class="muted">Starting…</span>`
      : `<div class="small"><b>${esc(p.title || "")}</b> <span class="muted">(${p.index + 1} of ${p.count})</span>: ${esc(p.step)}${counting ? ` ${p.done} / ${p.total}` : ""}…</div>` +
        (counting ? `<progress max="${p.total}" value="${p.done}"></progress>` : `<progress></progress>`);
  }
  if (u?.running) {
    const sending = u.done < u.total;
    out += `<div class="small"><b>Uploads</b>: ${sending ? `${u.done + 1} of ${u.total}${u.title ? `, “${esc(u.title)}”` : ""}` : esc(u.step)}${!sending && u.found ? ` (${u.found} ready)` : ""}…</div>` +
      (sending ? `<progress max="${u.total}" value="${u.done}"></progress>` : `<progress></progress>`);
  }
  return out;
}
// what the last uploads came to
function tdUploadNote(u) {
  const bits = [`${plural(u.found, "upload")} ready and used`];
  if (u.waiting) bits.push(`${u.waiting} still being processed by YouTube Music (press Look again on ${u.waiting === 1 ? "it" : "them"} later)`);
  if (u.errors.length) bits.push(`${u.errors.length} failed: ${u.errors.join("; ")}`);
  return (u.errors.length ? "!" : "") + "Uploads done: " + bits.join(", ");
}

// ---------------------------------------------------------------- the page
// The Services tab (the header's one tab for them all, 2026-11-15): a tab for each service this
// person has. Just its name when there's only the one.
// (Services › StormLight's page: S.tdPid, as a playlist's page has, though no playlist's id looks like it. 22 Dec 2026)
const MQ_PID = "stormlight";
// (Services › Tidarr's page, the owner's, the same way: 23 Dec 2026, the user's ask. Before, a window from Settings)
const TDR_PID = "tidarr";
// (Services › AI Helper, the owner's: 27 Dec 2026, the user's ask. The same form as Settings › Services': stormpicsui.js)
const AI_PID = "aihelper";
const OWN_PIDS = [MQ_PID, TDR_PID, AI_PID];

function tdSvcTabs() {
  const keys = svcKeys(), own = OWN_PIDS.includes(S.tdPid);
  if (keys.length < 2 && !S.server) return `<div class="ed-head"><h2>${TD_HOME[sv().key]}</h2></div>`;
  return `<nav class="svc-tabs" role="tablist" aria-label="Services">${keys.map((k) =>
    `<button type="button" role="tab" data-svc-tab="${k}" aria-selected="${k === sv().key && !own}">${esc(TD_HOME[k])}</button>`).join("")}` +
    // (the owner's: Tidarr, the Tidal downloader; StormLight, the VR cinema, signed in with people's own Plex sign-in;
    // each a page of its own. Never anyone else's: the server keeps their set-up to the owner too)
    `${S.server ? `<button type="button" role="tab" data-tidarr-tab="1" aria-selected="${S.tdPid === TDR_PID}">Tidarr</button>` +
      `<button type="button" role="tab" data-stormlight-tab="1" aria-selected="${S.tdPid === MQ_PID}">StormLight</button>` +
      `<button type="button" role="tab" data-ai-tab="1" aria-selected="${S.tdPid === AI_PID}">AI Helper</button>` : ""}</nav>`;
}
// (a phone's tab row scrolls sideways: the selected tab scrolled into it)
function tdTabShown(page) {
  const nav = page.querySelector(".svc-tabs"), tab = nav?.querySelector('[aria-selected="true"]');
  if (!tab) return;
  if (tab.offsetLeft + tab.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = tab.offsetLeft + tab.offsetWidth - nav.clientWidth;
  else if (tab.offsetLeft < nav.scrollLeft) nav.scrollLeft = tab.offsetLeft;
}

// Services › StormLight (the owner, 2026-12-22; a page of its own, not a window, the same day): StormLight, the Plex
// cinema for VR headsets, shows StormAmp on its screen, signed in with the Plex sign-in the person already has there,
// after asking them once in the headset (app.py stormlight_signin). Here: each one signed in, whose, to sign out, and
// the switch for all of it. Drawn by tidalRender (and tdRefresh) when S.tdPid is MQ_PID.
async function stormlightPage() {
  const page = $("#tdPage");
  clearInterval(tdPoll);                           // (no service's sync watched from here)
  if (!S.server) { S.tdPid = null; return tidalRender(); }
  let d;
  try { d = await api("/api/stormlight"); } catch (e) {
    if (S.tdPid === MQ_PID) page.innerHTML = `${tdSvcTabs()}<p class="bad">${esc(e.message)}</p><p><button id="tdRetry">Try Again</button></p>`;
    return;
  }
  if (S.tdPid !== MQ_PID || !isSvc(S.app)) return;    // moved on meanwhile
  const day = (s) => {
    if (!s) return "";
    const a = new Date(s * 1000), n = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(a).setHours(0, 0, 0, 0)) / 864e5);
    return n <= 0 ? "today" : n === 1 ? "yesterday" : a.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  };
  const row = (x) => `<div class="sd-row"><div class="sd-what"><b>${esc(x.device)}</b><div class="small">${esc(x.name)}</div>` +
    `<div class="muted small">${x.since ? `Signed in ${day(x.since)} · ` : ""}Last used ${day(x.seen)}</div></div>` +
    `<button type="button" class="danger-ghost" data-mq-end="${esc(x.id)}" data-uid="${esc(x.uid)}">Disconnect</button></div>`;
  // (Disconnect stops that person signing in from StormLight again, as it keeps their Plex sign-in: until Allow Again)
  const blockedRow = (x) => `<div class="sd-row"><div class="sd-what"><b>${esc(x.name)}</b>` +
    `<div class="muted small">Disconnected ${day(x.at)}: can't sign in from StormLight</div></div>` +
    `<button type="button" class="ghost" data-mq-allow="${esc(x.uid)}">Allow Again</button></div>`;
  const body = (d) => `
    <div class="mq-switch"><label class="td-check"><input type="checkbox" id="mqAllow" ${d.allowed ? "checked" : ""}>
      <b>Allow Sign-In From StormLight</b></label>
      <p class="muted small" id="mqNote">${d.allowed ? "Anyone with your music in Plex can open StormAmp in StormLight, after saying yes once in their headset."
        : "Off: StormLight can't sign in, and no one is signed in from it."}</p></div>
    <h3>Signed In</h3>
    ${d.connections.length ? `<div class="sd-list">${d.connections.map(row).join("")}</div>`
      : `<p class="muted small">${d.allowed ? "No StormLight is signed in yet." : "None: it's turned off."}</p>`}
    ${d.blocked?.length ? `<h3>Disconnected</h3><div class="sd-list">${d.blocked.map(blockedRow).join("")}</div>` : ""}`;
  page.innerHTML = `${tdSvcTabs()}
    <div class="mq-page">
      <p class="small">StormLight is a Plex cinema for VR headsets and PCs. It can show StormAmp on its big screen, with the
      visualisers, signed in with the Plex sign-in the person already has there. Each headset or PC is listed here once it's connected.
      Disconnect signs that person out of StormLight and keeps them out until you choose Allow Again.</p>
      <div id="mqBody">${body(d)}</div>
    </div>`;
  tdTabShown(page);
  const b = page.querySelector(".mq-page");
  const show = (r) => { d = r; if (b.isConnected) b.querySelector("#mqBody").innerHTML = body(r); };
  b.addEventListener("change", async (ev) => {
    if (ev.target.id !== "mqAllow") return;
    const allow = ev.target.checked;
    if (!allow && d.connections.length && !ev.target.dataset.sure) {   // (asked twice: it signs them out)
      ev.target.checked = true;
      ev.target.dataset.sure = "1";
      b.querySelector("#mqNote").innerHTML = `<b class="bad">Untick again to turn it off: ${d.connections.length === 1
        ? "the StormLight signed in is" : `all ${d.connections.length} StormLights signed in are`} signed out too.</b>`;
      return;
    }
    ev.target.disabled = true;
    try { show(await api("/api/stormlight", { allow })); } catch (e) { toast(e.message, 8000); ev.target.checked = !allow; ev.target.disabled = false; }
  });
  b.addEventListener("click", async (ev) => {
    const again = ev.target.closest("[data-mq-allow]");
    if (again) {
      again.disabled = true;
      try { show(await api("/api/stormlight", { unblock: again.dataset.mqAllow })); }
      catch (e) { toast(e.message, 8000); try { show(await api("/api/stormlight")); } catch {} }
      return;
    }
    const btn = ev.target.closest("[data-mq-end]");
    if (!btn) return;
    if (!btn.dataset.sure) {                         // (asked twice, as Self-Hosted Services' Disconnect is)
      btn.dataset.sure = "1"; btn.textContent = "Click Again to Disconnect";
      setTimeout(() => { if (btn.isConnected) { delete btn.dataset.sure; btn.textContent = "Disconnect"; } }, 5000);
      return;
    }
    btn.disabled = true;
    try {
      show(await api("/api/stormlight", { disconnect: btn.dataset.mqEnd, uid: btn.dataset.uid }));
      toast("Disconnected. They can't sign in from StormLight again until you choose Allow Again.");
    } catch (e) { toast(e.message, 8000); try { show(await api("/api/stormlight")); } catch {} }
  });
}

// Services › AI Helper (the owner's): the form Settings › Services › AI Helper opens in a window, as a page
async function aiHelperPage() {
  const page = $("#tdPage");
  clearInterval(tdPoll);                           // (no service's sync watched from here)
  if (!S.server) { S.tdPid = null; return tidalRender(); }
  let f;
  try { f = await StormPicsUI.aiForm(); } catch (e) {
    if (S.tdPid === AI_PID) page.innerHTML = `${tdSvcTabs()}<p class="bad">${esc(e.message)}</p><p><button id="tdRetry">Try Again</button></p>`;
    return;
  }
  if (S.tdPid !== AI_PID || !isSvc(S.app)) return;    // moved on meanwhile
  page.innerHTML = `${tdSvcTabs()}<div class="mq-page">${f.html(`<button type="button" id="aiSave" class="primary">Save</button>`)}</div>`;
  tdTabShown(page);
  f.wire(page.querySelector(".mq-page"));
}

// Each section of a service's page folds away: open or shut kept on this device, for each service
// and section ("ppe.tdSecs": {"<service>.<section>": true/false}). Open to begin with.
const TD_SECS = "ppe.tdSecs";
function tdSecOpen(id, dflt = true) {
  try { const v = JSON.parse(localStorage.getItem(TD_SECS) || "{}")[`${sv().key}.${id}`]; return v == null ? dflt : !!v; }
  catch { return dflt; }
}
const tdSec = (id, title, html, sub = false) =>
  `<details class="td-sec${sub ? " td-sub" : ""}" data-sec="${id}" ${tdSecOpen(id) ? "open" : ""}><summary>${sub ? `<h4>${title}</h4>` : `<h3>${title}</h3>`}</summary>${html}</details>`;
// (2026-11-21: the three playlist sections - Plex Playlists to X, X to Plex, Sync Both Ways - laid out
// alike: a line saying what it does, the Sync Now card, a filter, the ticked list, then the longer
// explanation folded away under How It Works)
const tdFold = (title, html) => `<details class="td-fold"><summary>${title}</summary>${html}</details>`;
const tdFilterBox = (list, extra = "") =>
  `<div class="td-row td-filterrow"><input type="search" placeholder="Filter playlists" class="td-filter td-grow" data-list="${list}" aria-label="Filter playlists">${extra}</div>`;
document.addEventListener("toggle", (ev) => {
  const d = ev.target;
  if (!d.matches?.("details.td-sec[data-sec]") || !d.isConnected) return;   // (the Tidarr page keeps its own)
  try {
    const all = JSON.parse(localStorage.getItem(TD_SECS) || "{}");
    all[`${sv().key}.${d.dataset.sec}`] = d.open;
    localStorage.setItem(TD_SECS, JSON.stringify(all));
  } catch { /* (just not kept on this device) */ }
}, true);

S.tdPid = null;          // the playlist open on the page, or null for the overview
S.td = null;             // {svc, st, songs (the open playlist), filter, q, open (ratingKey)}
let tdPoll = null;

function openTidalSongs(pid) {
  if (!S.tdPid && !$("#viewTidal").hidden) S.tdHomeScroll = $("#viewTidal").scrollTop;   // (for coming back: tidalRender)
  S.tdPid = String(pid);
  setView("viewTidal");
  renderPlaylists();
}

// setView shows the page; this fills it
async function tidalRender() {
  const page = $("#tdPage");
  if (S.tdPid === "marquee") S.tdPid = MQ_PID;       // (a place kept from before StormLight had its new name)
  const pid = S.tdPid, svc = sv().key;
  if (pid || S.tdHold?.svc !== svc) { tdHoldDone(false); page.innerHTML = `<p class="muted">Loading…</p>`; }   // (held: see tdRefresh)
  if (pid === MQ_PID) return stormlightPage();          // (Services › StormLight: its own page, not a service's)
  if (pid === TDR_PID) return tidarrPage();          // (Services › Tidarr: the same)
  if (pid === AI_PID) return aiHelperPage();         // (Services › AI Helper: the same)
  try {
    const st = await api(tdApi());
    if (!S.playlists.length) S.playlists = await api("/api/playlists");
    const from = pid?.startsWith("from:") ? pid.slice(5) : null;      // (brought back to Plex: tidalback.js)
    const link = pid?.startsWith("both:");                          // (Both Ways: tidalback.js)
    const songs = pid && !from && !link ? await api(tdApi(`/songs/${encodeURIComponent(pid)}`)) : null;
    const back = from ? await api(tdApi(`/from/songs/${encodeURIComponent(from)}`)) : null;
    if (S.tdPid !== pid || S.app !== svc) return;      // moved on meanwhile
    // (q, the find box: kept as the filter is, drawn again for the same playlist; or as the place it's gone back to had it,
    // another tab and back, back/forward: S.tdFindNext, app.js navGo1. 2026-12-05)
    const same = S.td?.svc === svc && S.td?.songs?.pid === pid;
    const q = S.tdFindNext ?? (same ? S.td.q : "");
    S.tdFindNext = null;
    S.td = { svc, st, songs, back, filter: same ? S.td.filter : "all", q, open: null,
      bkFilter: S.td?.svc === svc && S.td?.back?.id === from ? S.td.bkFilter : "all" };
  } catch (e) {
    if (S.tdPid === pid && S.app === svc) { tdHoldDone(false); page.innerHTML = `<p class="bad">${esc(e.message)}</p><p><button id="tdRetry">Try Again</button></p>`; }
    return;
  }
  pid?.startsWith("both:") ? bwPage() : S.td.back ? bkPage() : pid ? tdSongsPage() : tdOverview();
  // where it was scrolled to: going back or forward to it, or back to the list from a playlist
  const y = S.tdScroll ?? (pid ? null : S.tdHomeScroll);
  S.tdScroll = null;
  if (!pid) S.tdHomeScroll = null;
  if (y) $("#viewTidal").scrollTop = y;
  tdWatch();
}

// the overview's Playlists list drawn again after tdRefresh held it (or not, `back` false: given up): its filter put
// back as it was, then the page scrolled to where it was, and let go of its held height
function tdHoldDone(back = true) {
  const h = S.tdHold;
  S.tdHold = null;
  if ($("#tdPage")) $("#tdPage").style.minHeight = "";
  if (!h || !back) return;
  const f = $("#tdAll .td-filter[data-list]");
  if (f && h.filter) { f.value = h.filter; f.dispatchEvent(new Event("input", { bubbles: true })); }
  const v = $("#viewTidal"), top = v.getBoundingClientRect().top;
  v.scrollTop = h.y;
  for (const [key, was] of h.rows || []) {
    const li = [...$("#tdAll")?.querySelectorAll("li[data-key]") || []].find((x) => x.dataset.key === key && !x.hidden);
    if (li) { v.scrollTop += li.getBoundingClientRect().top - top - was; break; }
  }
}

// the page brought up to date where it stands (after uploads, a sync, a pick): a playlist's
// songs redrawn in place, so the scroll, filter, search and an open song all stay; the
// overview drawn again at the same scroll
// (what's typed in the page's boxes and not saved is put into the new ones: 23 Dec 2026. What calls this is mostly
// something in the background, a sync ending or coming back to the window, and it wiped a pasted sign-in or key)
async function tdRefresh(note) {
  const was = [...$("#tdPage").querySelectorAll("input[id]:not([type=checkbox]):not([type=radio]):not([type=search]), textarea[id]")];
  const on = document.activeElement;
  await tdRefresh1(note);
  for (const o of was) {
    if (o.isConnected || o.value === o.defaultValue) continue;     // (not drawn again, or nothing typed)
    const n = document.getElementById(o.id);
    if (!n || n.value !== n.defaultValue) continue;
    n.value = o.value;
    for (let d = n.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
    if (o === on && document.activeElement === document.body) n.focus({ preventScroll: true });
  }
}
async function tdRefresh1(note) {
  if (note) S.tdNote = note;
  if (S.tdPid === MQ_PID) return stormlightPage();
  // (Services › Tidarr: never drawn again from here. Coming back to the window after copying Tidarr's key, with a
  // sync going, drew the page again and emptied its boxes: the user's report, 23 Dec 2026. Its own Save and
  // Disconnect draw it again themselves)
  if (S.tdPid === TDR_PID) return;
  if (S.tdPid === AI_PID) return;                  // (Services › AI Helper: the same, its key box)
  if (!S.tdPid || !S.td?.songs) {
    S.tdScroll = $("#viewTidal").scrollTop;
    // (2026-12-08, the user's ask: a playlist's sync changed on the overview used to jump the page to the top - it was
    // wiped to "Loading…" and its list drawn again. Now the list stays as it is, its menus held, the page kept as tall,
    // till the new one is in, which goes back to the same place with the same filter: tdHoldDone)
    if (!S.tdPid && $("#tdAll")) {
      const page = $("#tdPage");
      // (and where the rows on screen are: a playlist just synced moves up among the synced ones, so the page is kept on
      // the same rows, not just the same scroll - a few of them, as the changed one's own row is no longer the same)
      const v = $("#viewTidal"), top = v.getBoundingClientRect().top;
      const rows = [...$("#tdAll").querySelectorAll("li[data-key]")].filter((li) => !li.hidden && li.getBoundingClientRect().bottom > top)
        .slice(0, 8).map((li) => [li.dataset.key, li.getBoundingClientRect().top - top]);
      S.tdHold = { svc: S.td?.svc, y: v.scrollTop, rows, html: $("#tdAll").innerHTML, filter: $("#tdAll .td-filter[data-list]")?.value || "" };
      page.style.minHeight = page.offsetHeight + "px";
    }
    return tidalRender();
  }
  const pid = S.tdPid, svc = S.td.svc;
  const st = await api(tdApi());
  if (S.tdPid !== pid || S.app !== svc || !S.td?.songs) return;
  S.td.st = st;
  if ($("#tdProg")) $("#tdProg").innerHTML = tidalProgress(st);
  await tdSongsAgain();
  const n = tdNote(), crumb = $("#tdPage .td-crumb");
  if (n && crumb) {                               // (the songs kept where they are on screen)
    const v = $("#viewTidal"), h = v.scrollHeight;
    $("#tdPage").querySelectorAll(":scope > .notice").forEach((x) => x.remove());
    crumb.insertAdjacentHTML("afterend", n);
    if (v.scrollTop) v.scrollTop += v.scrollHeight - h;
  }
  tdWatch();
}

function tdNote() {
  const n = S.tdNote; S.tdNote = "";
  return n ? `<p class="notice ${n.startsWith("!") ? "bad" : "good"}">${esc(n.replace(/^!/, ""))}</p>` : "";
}

// signed in: who as, with Sign Out tucked under Settings (with the owner's app details, for the owner)
function tdSignedIn(name, st, more = "") {
  return `
      <div class="td-card">
        <div class="td-row"><span>Signed in to ${name}${st.user?.name ? ` as <b>${esc(st.user.name)}</b>` : ""}${st.user?.country ? ` (${esc(st.user.country)})` : ""}</span></div>
        <details class="small td-settings"><summary>Settings</summary>${more}
          <div class="td-row"><span class="muted">Your playlists stay on ${name} after signing out.</span>
            <span class="spacer"></span><button type="button" id="tdOut" class="ghost">Sign Out</button></div></details>
      </div>`;
}

// signing in to Tidal: the owner's own Tidal app, then Tidal's sign-in page. Anyone else the
// owner allows signs in to their own Tidal account through the owner's app: just the button
function tdTidalSetup(st) {
  if (!document.body.classList.contains("is-owner")) return st.signedIn ? tdSignedIn("Tidal", st) : !st.clientId ? `
      <div class="td-card"><p class="notice">The owner hasn't set up Tidal in StormAmp yet, so there's nothing to sign in with. Ask them to.</p></div>` : `
      <div class="td-card"><h3>Sign In</h3>
        <p class="muted small">Sign in with your own Tidal account: your copies go there. Any Tidal subscription works.</p>
        <div class="td-row"><button type="button" id="tdIn" class="primary">Sign In with Tidal</button>
          <span class="muted small">Opens Tidal's sign-in page, then comes back here.</span></div>
        <p class="muted small">If Tidal shows error 11102, it doesn't know this address yet: ask the owner to add <code>${esc(st.redirect)}</code> to their Tidal app's redirect URIs, then try again.</p>
      </div>`;
  const client = `<div class="td-row"><label for="tdClient">Client ID</label>
    <input id="tdClient" class="td-grow" value="${esc(st.clientId)}" autocomplete="off" spellcheck="false"> <button type="button" id="tdClientSave">Save</button></div>`;
  if (st.signedIn) return tdSignedIn("Tidal", st, `
          <p class="muted">Your Tidal app. Others you allow (Settings › People) sign in to their own Tidal account through it.</p>${client}
          <p class="muted">Redirect URI for this address: <code>${esc(st.redirect)}</code></p>`);
  return `
      <div class="td-card"><h3>Set Up</h3>
        <ol class="td-steps">
          <li>At <a href="https://developer.tidal.com/dashboard" target="_blank" rel="noopener">developer.tidal.com</a>, open your app, then <b>Settings</b> › <b>Edit</b>.</li>
          <li>Under <b>Redirect URIs</b>, add exactly this address, then <b>Save</b>:
            <div class="td-copy"><code id="tdRedirect">${esc(st.redirect)}</code> <button type="button" id="tdCopy">Copy</button></div>
            <span class="muted small">Tidal sends you back to it after sign-in. Each address you use this app from needs its own (this is the one for the address you're on now).</span></li>
          <li>Turn on these scopes: <code>${esc(st.scopes.split(" ").join(", "))}</code>, then <b>Save</b>.</li>
          <li>Copy the app's <b>Client ID</b> into the box below and press Save (the client secret isn't needed).</li>
          <li>Press <b>Sign in with Tidal</b>.</li>
        </ol>${client}
        <div class="td-row"><button type="button" id="tdIn" class="primary" ${st.clientId ? "" : "disabled"}>Sign In with Tidal</button>
          <span class="muted small">${st.clientId ? "Opens Tidal's sign-in page, then comes back here. Tidal shows error 11102 if the redirect URI (step 2) isn't saved on your app." : "Save the client ID first."}</span></div>
      </div>`;
}

// someone else's Spotify (not the owner): through the owner's Spotify app, or one of their own
// (2026-11-15: the owner's needs the owner to have Premium and takes only 5 people; theirs needs
// theirs). st.ownApp: they've set one up; st.ownerApp: the owner has one
function tdSpotifyTheirs(st, client, okAddress, badAddress) {
  const steps = `
        <p class="notice small">Spotify only lets an app like StormAmp in while the account that made the app has <b>Spotify Premium</b> (it stops working if Premium lapses).</p>
        ${badAddress}
        <ol class="td-steps">
          <li>At <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">developer.spotify.com</a>, sign in with your Premium account and press <b>Create App</b>. Any name and description will do.</li>
          <li>Under <b>Redirect URIs</b>, add exactly this address:
            <div class="td-copy"><code id="tdRedirect">${esc(st.redirect)}</code> <button type="button" id="tdCopy">Copy</button></div>
            <span class="muted small">Spotify sends you back to it after sign-in. Each address you sign in from needs its own (this is the one for the address you're on now).</span></li>
          <li>Under <b>Which API/SDKs are you planning to use?</b>, tick <b>Web API</b>, then <b>Save</b>.</li>
          <li>If you'll sign in with a different Spotify account from the one that made the app, add its email address in the app's <b>Settings</b> › <b>User Management</b>.</li>
          <li>Copy the app's <b>Client ID</b> into the box below and press Save (the client secret isn't needed).</li>
        </ol>${client}`;
  const back = st.ownApp && st.ownerApp ? `
        <div class="td-row"><span class="muted small">Or sign in through the owner's Spotify app, as before.</span>
          <span class="spacer"></span><button type="button" id="tdClientClear" class="ghost">Use the Owner's App</button></div>` : "";
  const signIn = `
        <div class="td-row"><button type="button" id="tdIn" class="primary" ${(st.ownApp || st.ownerApp) && okAddress ? "" : "disabled"}>Sign In with Spotify</button>
          <span class="muted small">${!(st.ownApp || st.ownerApp) ? "Save the client ID first." : !okAddress ? "Open StormAmp at its https address first." : "Opens Spotify's sign-in page, then comes back here."}</span></div>`;
  if (st.signedIn) return tdSignedIn("Spotify", st, st.ownApp ? `
          <p class="muted">Signed in through your own Spotify app. Changing it signs you out here.</p>${client}
          <p class="muted">Redirect URI for this address: <code>${esc(st.redirect)}</code></p>${back}` : `
          <details class="small"><summary>Use My Own Spotify App</summary>
            <p class="muted">You're signed in through the owner's Spotify app. With your own (it needs your own Premium) you don't count toward its 5 people. Saving one signs you out here, to sign in through it.</p>${steps}</details>`);
  if (st.ownApp || !st.ownerApp) return `
      <div class="td-card"><h3>Set Up</h3>
        <p class="muted small">${st.ownApp ? "You sign in through your own Spotify app." : "The owner hasn't set up a Spotify app for StormAmp, so you need your own (it's free to make, but needs Spotify Premium)."} Your copies go to your Spotify account.</p>
        ${steps}${signIn}${back}
      </div>`;
  return `
      <div class="td-card"><h3>Sign In</h3>
        <p class="muted small">Sign in with your own Spotify account: your copies go there. Spotify only lets in people the owner has added to their Spotify app (at most 5), so if Spotify refuses you, ask them to add the email address of your Spotify account, or use your own app (below).</p>
        ${badAddress}${signIn}
        <p class="muted small">If Spotify says "INVALID_CLIENT: Invalid redirect URI", it doesn't know this address yet: ask the owner to add <code>${esc(st.redirect)}</code> to their Spotify app's redirect URIs, then try again.</p>
        <details class="small"><summary>Use My Own Spotify App</summary>
          <p class="muted">Instead of the owner's: needs your own Spotify Premium, and you don't count toward the owner's 5 people.</p>${steps}</details>
      </div>`;
}

// signing in to Spotify: the owner's own Spotify app (developer.spotify.com), then Spotify's sign-in
// page, as Tidal's. Spotify only lets an app like this in for 5 people, each added to it in its
// owner's dashboard, and only while its owner has Premium; the redirect URI must be https (or
// http://127.0.0.1 on the StormAmp PC itself), so the page says when the address it's on won't do.
function tdSpotifySetup(st) {
  const owner = document.body.classList.contains("is-owner");
  const okAddress = /^https:\/\//.test(st.redirect) || /^http:\/\/127\.0\.0\.1[:/]/.test(st.redirect);
  const badAddress = okAddress ? "" : `<p class="notice bad small">Spotify won't send you back to this address (<code>${esc(st.redirect)}</code>): it only takes https addresses, or <code>http://127.0.0.1</code> on the StormAmp PC itself. Open StormAmp at its https address to sign in.</p>`;
  const client = `<div class="td-row"><label for="tdClient">Client ID</label>
    <input id="tdClient" class="td-grow" value="${esc(st.clientId)}" autocomplete="off" spellcheck="false"> <button type="button" id="tdClientSave">Save</button></div>`;
  if (!owner) return tdSpotifyTheirs(st, client, okAddress, badAddress);
  if (st.signedIn) return tdSignedIn("Spotify", st, `
          <p class="muted">Your Spotify app.</p>${client}
          <p class="muted">Redirect URI for this address: <code>${esc(st.redirect)}</code></p>
          <p class="muted">Others you allow (Settings › People) sign in through this app too. Spotify only lets 5 people use it, each added under <b>User Management</b> in the app's dashboard, and only while your account has Premium.</p>`);
  return `
      <div class="td-card"><h3>Set Up</h3>
        <p class="notice small">Spotify only lets an app like StormAmp in while the account that made the app has <b>Spotify Premium</b> (it stops working if Premium lapses), and for at most 5 people, each added to it by you.</p>
        ${badAddress}
        <ol class="td-steps">
          <li>At <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">developer.spotify.com</a>, sign in and press <b>Create App</b>. Any name and description will do.</li>
          <li>Under <b>Redirect URIs</b>, add exactly this address:
            <div class="td-copy"><code id="tdRedirect">${esc(st.redirect)}</code> <button type="button" id="tdCopy">Copy</button></div>
            <span class="muted small">Spotify sends you back to it after sign-in. Each address you sign in from needs its own (this is the one for the address you're on now).</span></li>
          <li>Under <b>Which API/SDKs are you planning to use?</b>, tick <b>Web API</b>, then <b>Save</b>.</li>
          <li>In the app's <b>Settings</b> › <b>User Management</b>, add the email address of each Spotify account that will sign in (yours too, if it isn't the one that made the app).</li>
          <li>Copy the app's <b>Client ID</b> into the box below and press Save (the client secret isn't needed).</li>
          <li>Press <b>Sign In with Spotify</b>.</li>
        </ol>${client}
        <div class="td-row"><button type="button" id="tdIn" class="primary" ${st.clientId && okAddress ? "" : "disabled"}>Sign In with Spotify</button>
          <span class="muted small">${!st.clientId ? "Save the client ID first." : !okAddress ? "Open StormAmp at its https address first." : "Opens Spotify's sign-in page, then comes back here."}</span></div>
        <p class="muted small">StormAmp asks to read and change your playlists, and to know your account's country (to find songs that play there). It can only see the songs of playlists you made or collaborate on, so only those are offered.</p>
      </div>`;
}

// signing in to YouTube Music: a YouTube session, kept by StormAmp or on your own computer -
// it's what syncs your playlists, and what uploads songs. (Not a Google sign-in: YouTube Music
// has refused those from StormAmp since August 2025.)
function tdYtmSetup(st) {
  if (st.missing) return `<div class="td-card"><p class="notice bad">${esc(st.missing)}</p></div>`;
  const w = st.window, b = st.browser || {};
  const isOwner = document.body.classList.contains("is-owner");   // (the sign-in window is on the StormAmp PC)
  const noWin = !!st.noWindow;                    // (a Linux server with no browser or screen: no sign-in window there)
  // A Linux server on its plain http address: a sign-in is only taken there if the owner chose to allow it
  const overHttp = !!st.plainHttp && location.protocol === "http:";
  const httpNote = !overHttp ? "" : (st.plainHttp.on || isOwner ? "" : `<p class="notice small">This page is on StormAmp's plain http address, where it doesn't take a YouTube sign-in. Open its https address, or ask the owner to allow it.</p>`)
    + (!isOwner ? "" : `<label class="td-check"><input type="checkbox" id="tdPlainHttp" ${st.plainHttp.on ? "checked" : ""}>
        <span><b>Allow Sign-Ins over http at Home</b> <span class="muted small">This page is on StormAmp's plain http address. A sign-in sent from here crosses your home network unencrypted, so anyone able to watch that network could take it and use the YouTube account. With this off, it's only taken at StormAmp's https address. For everyone who uses this server; never from outside your network.</span></span></label>`);
  const who = (u) => u?.name ? ` as <b>${esc(u.name)}</b>${u.handle ? ` <span class="muted">(${esc(u.handle)})</span>` : ""}` : "";
  // (a sign-in YouTube Music has stopped taking: signed out, whatever's kept)
  const lapsed = (l, again) => `
        <p class="notice bad">YouTube Music signed StormAmp out (${esc(l.at)}).${l.error ? ` <span class="small">${esc(l.error)}</span>` : ""}</p>
        <div class="td-row">${again}<span class="spacer"></span></div>`;
  // in the StormAmp app for Windows: its own browser sign-in, handed straight to StormAmp (no
  // copying cookies out of a browser's developer tools)
  const hereIn = tdPcApp() && typeof window.StormAmpPC?.ytmSignInForServer === "function";
  const phone = tdPhone();
  const droid = phone && tdAndroid();             // (a phone that can hand one over: Firefox + Cookie-Editor)
  const blocked = phone && !droid;                // (an iPhone or iPad: a computer's needed)
  const uploads =st.session && st.sessionLapsed && w?.state !== "open" ? `
        <div class="td-row"><span>${tdMark("none")} Signed out${who(st.sessionUser)}</span>
          <span class="spacer"></span><button type="button" id="tdWindowOut" class="ghost">Forget It</button></div>${lapsed(st.sessionLapsed,
          `<button type="button" id="tdRenew" ${st.renewing ? "disabled" : ""}>${st.renewing ? "Renewing…" : "Renew Now"}</button>
          ${noWin && !phone ? `${hereIn ? `<button type="button" id="tdSignInHere" class="primary">Sign In Again Here</button>` : ""}<span class="muted small">If Renew Now doesn't bring it back, press Forget It and copy a new sign-in from your browser.</span>`
            : droid ? `<span class="muted small">Renew now works from anywhere. If it doesn't bring it back, press Forget It and copy a new sign-in from Firefox on this phone.</span>`
            : phone ? `<span class="muted small">Renew now works from anywhere. ${TD_PHONE.split(":")[0]}.</span>` : `${hereIn ? `<button type="button" id="tdSignInHere" class="primary">Sign In Again Here</button>` : ""}
          ${isOwner || !hereIn ? `<button type="button" id="tdWindowIn" ${hereIn ? "" : "class=\"primary\""}>Sign In Again</button>` : ""} <span class="muted small">Renew now works from anywhere (the browser runs hidden on the StormAmp PC).${hereIn ? " Sign in again here opens your own browser on this computer." : ""}${isOwner || !hereIn ? " Sign in again opens the sign-in window on the StormAmp PC itself." : ""}</span>`}`)}`
    : st.session && w?.state !== "open" ? `
        <div class="td-row"><span>${tdMark("on")} Signed in${who(st.sessionUser)}</span>
          <span class="spacer"></span>${b.moved && !phone && !noWin ? `<button type="button" id="tdWindowIn" class="ghost">Switch to ${esc(b.window)}</button>` : ""}
          <button type="button" id="tdRenew" ${st.renewing ? "disabled" : ""} title="Renews the sign-in from the StormAmp PC's sign-in profile (works from anywhere)">${st.renewing ? "Renewing…" : "Renew Now"}</button>
          <button type="button" id="tdWindowOut" class="ghost">Sign Out</button></div>`
    : w?.state === "open" ? `
        <div class="td-row"><span><b>The sign-in window${w.browser ? ` (${esc(w.browser)})` : ""} is open on the StormAmp PC.</b> Sign in to YouTube Music there (if it already shows you signed in, that's normal: nothing to do there), then close the window: StormAmp takes a fresh copy of the sign-in when it closes.</span></div>`
    : blocked ? `
        <p class="muted small">Not signed in. ${TD_PHONE.split(":")[0]}.</p>`
    : droid ? `${w?.error ? `<p class="notice bad">${esc(w.error)}</p>` : ""}${httpNote}
        <details class="td-paste" open>
          <summary>Copy the Sign-In from Firefox on This Phone</summary>
          <p class="muted small">Google won't let an app sign in to YouTube for you, so the sign-in is made in Firefox and copied across - once; StormAmp keeps it from lapsing afterwards.</p>
          <p class="notice small"><b>What you're handing over.</b> That line is your YouTube session: anything holding it can act as you on YouTube - your history, subscriptions, playlists and uploads. StormAmp keeps it encrypted and never shows it again${isOwner ? "" : ", but it's kept on the StormAmp PC, which is someone else's machine: whoever runs it could read it"}. Cookie-Editor can see it too while it's installed, so remove it when you're done (step 6).</p>
          <ol class="small td-steps">
            <li>Install <b>Firefox</b> from the Play Store.</li>
            <li>In Firefox, open the menu (<b>⋮</b>) › <b>Add-ons</b> (or <b>Extensions</b>), find <b>Cookie-Editor</b> (by cgagnier) and add it.</li>
            <li>In Firefox, open <b>music.youtube.com</b> and sign in with the account your playlists${st.mayUpload ? " and uploads" : ""} should use.</li>
            <li>Still on music.youtube.com, open the menu (<b>⋮</b>) › <b>Extensions</b> › <b>Cookie-Editor</b>, press <b>Export</b> and pick <b>Header String</b>. It's copied.</li>
            <li>Come back here, paste it in the box below and press <b>Use This Sign-In</b>.</li>
            <li>In Firefox, remove Cookie-Editor (menu › Add-ons › Cookie-Editor › Remove). <b>Don't sign out of YouTube in Firefox</b>: that ends the sign-in StormAmp now holds.</li>
          </ol>
          <textarea id="tdCookie" rows="3" spellcheck="false" autocomplete="off" placeholder="VISITOR_INFO1_LIVE=...; SID=...; SAPISID=...; __Secure-3PAPISID=..."></textarea>
          <div class="td-row"><button type="button" id="tdCookieGo" class="primary">Use This Sign-In</button>
            <span class="muted small">It's kept like every other secret here, and never shown again.</span></div>
        </details>`
    : `${w?.error ? `<p class="notice bad">${esc(w.error)}</p>` : ""}
        ${hereIn ? `<div class="td-row"><button type="button" id="tdSignInHere" class="primary">Sign In with This Computer's Browser</button>
          <span class="muted small">Your own browser opens at Google's sign-in page. Sign in, close it, and the sign-in goes to StormAmp - nothing of it is kept on this computer.</span></div>`
          : isOwner || noWin ? "" : `<p class="muted small">Easiest: open this page in the StormAmp app for Windows or Linux, which signs you in with a button. Without either, copy the sign-in from a browser instead (below).</p>`}
        ${isOwner && !noWin ? `<div class="td-row"><button type="button" id="tdWindowIn" ${hereIn ? "" : "class=\"primary\""}>Sign In to YouTube Music</button>
          <span class="muted small">Opens a sign-in window${b.window ? ` of ${esc(b.window)}` : ""} on the StormAmp PC (not on this device, if you're elsewhere). Sign in there, then close it.</span></div>` : ""}
        ${httpNote}
        <details class="td-paste" ${noWin && !hereIn ? "open" : ""}>
          <summary>${noWin && !hereIn ? "Copy the Sign-In from a Browser" : `Or Copy the Sign-In from a Browser${hereIn || isOwner ? "" : " (without the computer app)"}`}</summary>
          ${isOwner && !noWin ? `<p class="muted small">You're the owner, so <b>Sign In to YouTube Music</b> above does this for you in a window on the StormAmp PC. This way is for signing in from some other computer's browser instead.</p>` : ""}
          <p class="muted small">Google only takes uploads from a signed-in YouTube Music session, and it won't let an app sign in for you (it answers "This browser or app may not be secure"). So make the sign-in in your own browser and hand it over - once; StormAmp keeps it from lapsing afterwards.</p>
          <p class="notice small"><b>What you're handing over.</b> What you copy holds your YouTube session: anything holding it can act as you on YouTube - your history, subscriptions, playlists and uploads - so treat it as the account itself, not as permission to upload. It's kept encrypted on ${isOwner ? (noWin ? "the StormAmp server" : "this PC") : "the StormAmp PC, which is someone else's machine: whoever runs it could read it"}, used only for your own uploads, and never shown again.
            To end it, sign out of YouTube Music in the browser you copied it from - that stops it everywhere, here included. <b>Forget It</b> here only removes this copy.</p>
          <ol class="small td-steps">
            <li>Open <b>music.youtube.com</b> in your own browser and sign in with the account your uploads should go to.
              <div class="td-row"><a class="btn-link" href="https://music.youtube.com/" target="_blank" rel="noopener">Open YouTube Music ↗</a>
                <span class="muted small">In your usual browser${tdPcApp() || tdPcOld() ? ", outside this app" : ""} - the sign-in has to be a real browser's.</span></div></li>
            <li>On that page, open the developer tools and pick the <b>Network</b> tab: press <b>F12</b>, or - if you haven't an F12 key to press, on a tablet or over a remote desktop - use the browser's own menu (⋮ &rsaquo; More tools &rsaquo; Developer tools), or right-click the page and choose <b>Inspect</b>.</li>
            <li>In the Network tab's <b>Filter</b> box, type <code>browse</code>. That hides everything but the rows you want.</li>
            <li>In YouTube Music, click <b>Library</b>. A row starting <code>browse?</code> appears; if there are several, any of them will do. (None? Click <b>Home</b>, then <b>Library</b> again.)</li>
            <li>Right-click that row &rsaquo; <b>Copy</b> (<b>Copy Value</b> in Firefox) &rsaquo; <b>Copy as cURL</b> (if there are two, cmd or bash, either will do). No need to look for anything in it: StormAmp finds the sign-in itself.</li>
            <li>Paste all of it here and press <b>Use This Sign-In</b>. Only the sign-in is sent to StormAmp; the rest is dropped.</li>
          </ol>
          <textarea id="tdCookie" rows="3" spellcheck="false" autocomplete="off" placeholder="Paste everything Copy as cURL copied (or just the cookie: line)"></textarea>
          <div class="td-row"><button type="button" id="tdCookieGo" class="primary">Use This Sign-In</button>
            <span class="muted small">It's kept like every other secret here, and never shown again. Signing out of YouTube Music in that browser ends it.</span></div>
        </details>`;
  // which browser: the one renewed from, and the one a sign-in window would be
  // (the sign-in window runs on the StormAmp PC, so it's the owner's; everyone hands over a
  // session from their own browser instead)
  const browserNote = noWin || (!b.window && !b.session) ? "" : `
        <p class="muted small">${b.session ? `Kept up from ${esc(b.session)} on the StormAmp PC.` : ""}${
          b.moved ? ` To use ${esc(b.window)} instead, press ${st.sessionLapsed ? "Sign in again" : `Switch to ${esc(b.window)}`} and sign in once in its window, on the PC (the sign-in so far keeps working until you do).` : ""}${
          b.why ? ` The sign-in window uses ${esc(b.window)}: ${esc(b.why)}.` : ""}</p>`;
  // How uploads work for you. Google only takes uploads from a signed-in YouTube session, and
  // whoever holds that session can act as your whole YouTube account - so this is a real choice,
  // not a setting, and it's put plainly. The third way is only offered where it works: in a
  // StormAmp app on your own computer (the Windows app today), which signs in there, keeps the
  // sign-in there and uploads from there. Nowhere else shows that button.
  const way = st.uploadWay || "";
  const pcHere = tdPcApp();
  const mayUpload = !!st.mayUpload;            // (the owner always; anyone else with the upload grant)
  const pick = (v, label, note) => `
        <label class="td-check td-way"><input type="radio" name="tdWay" value="${v}" ${way === v ? "checked" : ""} ${blocked ? "disabled" : ""}>
          <span><b>${label}</b> <span class="muted small">${note}</span></span></label>`;
  const chooser = `
        ${blocked ? `<p class="notice small">${TD_PHONE}</p>` : way ? "" : `<p class="notice small">Choose where your YouTube sign-in is kept.${droid ? " On this phone, Kept by StormAmp is the one that works: the sign-in is copied from Firefox." : ""}</p>`}
        ${pick("none", "Not At All", "No YouTube sign-in is kept anywhere - so nothing syncs either: a YouTube sign-in is the only thing YouTube Music takes.")}
        ${pick("server", "Kept by StormAmp",
               `You hand your YouTube sign-in to StormAmp${isOwner ? "" : ", on someone else's machine"}. It keeps it there and uses it to sync your playlists${mayUpload ? " and upload songs" : ""}, with nothing of yours open.`)}
        ${pcHere ? pick("pc", "On This Computer",
               `Your YouTube sign-in stays on this computer and never goes to StormAmp. Your playlists sync through this app${mayUpload ? ", and it uploads from here" : ""} - so only while it's open.`)
          : `<p class="muted small">${tdPcOld()
               ? "There's a third way - keeping your sign-in on this computer - but this app is too old for it. Update it in Settings, and the choice appears here."
               : "There's a third way: keep your sign-in on your own computer, with the StormAmp app for Windows or Linux syncing from there, so StormAmp never holds it. Open this page in that app to choose it."}</p>`}`;
  // Only the way they've picked is spelled out: with nothing picked, showing one way's
  // instructions underneath would be answering the question for them.
  const chosen = way === "pc" ? `<div id="tdPcPanel">${tdPcPanel()}</div>`
    : way === "none" ? `<p class="muted small">Nothing of a YouTube sign-in is kept for you, so your playlists aren't synced.</p>`
    : way === "server" ? uploads + browserNote : "";
  // Folded away once signed in (a big card, for a choice made once), with where it's kept and
  // whether it's signed in on its one line. Opened or closed by hand, it stays so until the
  // sign-in changes (signing in folds it; signing out opens it).
  const signed = way === "pc" ? !!st.signedIn : way === "server" && !!(st.session && !st.sessionLapsed);
  if (S.tdSignWas !== signed) { S.tdSignWas = signed; S.tdSignOpen = null; }
  const open = S.tdSignOpen ?? !signed;
  const wayName = { none: "Not at all", server: "Kept by StormAmp", pc: "On this computer" }[way] || "Not chosen yet";
  const state = signed ? `${tdMark("on")} Signed in${way === "server" ? who(st.sessionUser) : ""}`
    : !way || way === "none" ? "" : `${tdMark("none")} Not signed in`;
  return `
      <details class="td-card td-signcard"${open ? " open" : ""}><summary><h3>Your YouTube Sign-In</h3>
        <span class="muted small">${wayName}${state ? ` · ${state}` : ""}</span></summary>
        <p class="muted small">YouTube Music only takes a signed-in YouTube session - it has refused a Google sign-in from apps like StormAmp since August 2025 - and Google won't let an app make that session for you. So you sign in to YouTube in a real browser, and choose who keeps the sign-in: it's what syncs your playlists${mayUpload ? " and uploads songs YouTube Music doesn't have" : ""}, and whoever holds it can act as your whole YouTube account.</p>
        ${chooser + chosen}${mayUpload ? "" : `
        <p class="muted small">The owner hasn't let you upload songs, so songs YouTube Music hasn't are left out of the copy.</p>`}</details>`;
}

// ---------------------------------------------------------------- uploads from this computer
// The app on this computer does them itself (ytmclient): it signs in here, keeps the sign-in
// here, uploads to Google from here, and tells StormAmp only which upload turned out to be which
// song. S.pcYtm is what it last said (ppeYtm, below); window.StormAmpPC.ytmStatus() is the same
// thing asked for outright, for the first draw.
const tdPcApp = () => { try { return !!window.StormAmpPC?.ytmUploads?.(); } catch { return false; } };
// In a StormAmp app, but one from before uploads could be done here: say so, rather than telling
// somebody already in the app to open the app.
// A phone or tablet (the Android app, or a phone's browser): no YouTube sign-in can be made on
// one - Google refuses a sign-in page inside an app, and a phone's browser has no developer tools
// to copy one out of - so where it's kept, and signing in, are left to a desktop PC (or Mac)
const tdPhone = () => !!window.StormAmpApp || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);     // (an iPad asking for the desktop site)
const TD_PHONE = "Signing in to YouTube, and changing where your sign-in is kept, need a computer (any browser, even a borrowed one) or an Android phone: Google won't let an iPhone hand over a YouTube sign-in. Syncing, uploads and Renew Now all work from here.";
// An Android phone can, though: Firefox for Android runs add-ons, and the Cookie-Editor add-on copies the
// sign-in out as the same cookie line a desktop's developer tools show (2026-11-28, for someone with no
// computer at all). So on Android, Kept by StormAmp and the paste box are offered, with steps for that.
const tdAndroid = () => !!window.StormAmpApp || /Android/i.test(navigator.userAgent);
const tdPcOld = () => { try { return !!window.StormAmpPC && !window.StormAmpPC.ytmUploads; } catch { return false; } };

// The sign-in out of whatever was pasted (2026-12-23): a browser's Copy as cURL (Brave, Chrome and Edge hide
// Copy request headers on YouTube Music's rows), request headers, a Copy as fetch (Node.js), the Headers panel selected by hand (a name, then
// its value on the next line), or just the cookie line. Found here in the page, so nothing else
// that was pasted (the authorization line, say) is sent anywhere. Throws what to do instead.
function tdCookieFrom(text, phone) {
  const t = (text || "").trim(), lines = t.split(/\r?\n/);
  const again = phone ? "In Firefox, on music.youtube.com, press Export in Cookie-Editor and pick Header String."
    : "In the Network tab, right-click a row starting browse? and pick Copy, then Copy as cURL.";
  if (!t) throw new Error(phone ? "Paste the sign-in from Cookie-Editor first" : "Paste what Copy as cURL copied first");
  const header = (l) => /^\s*:?[a-z][\w-]*:(\s|$)/i.test(l);
  let got = [], m;
  if (/^curl\s/i.test(t)) {
    // each option's value as the shell would read it: cmd's "..." (^ before anything odd, "" or \" for a quote),
    // bash's '...', or its $'...' (what's used when there's a ! or a ' in it, with \u0021 and the like)
    const c = t.includes('^"') ? t.replace(/\^([\s\S])/g, "$1") : t;
    for (const o of c.matchAll(/\s(-b|--cookie|-H|--header)\s+(?:"((?:\\[\s\S]|""|[^"\\])*)"|\$'((?:\\[\s\S]|[^'\\])*)'|'([^']*)')/g)) {
      const v = o[2] !== undefined ? o[2].replace(/\\([\s\S])|""/g, (_, x) => x || '"')
        : o[3] !== undefined ? o[3].replace(/\\(?:u([\da-f]{4})|x([\da-f]{2})|([\s\S]))/gi, (_, u, x, ch) => ch || String.fromCharCode(parseInt(u || x, 16)))
        : o[4];
      if (/^-(b|-cookie)$/.test(o[1])) got.push(v);
      else if ((m = /^cookie:\s*([\s\S]*)$/i.exec(v))) got.push(m[1]);
    }
  } else if ((m = /["']cookie["']\s*:\s*("(?:[^"\\]|\\.)*")/i.exec(t))) {
    try { got = [JSON.parse(m[1])]; } catch { /* (not one after all) */ }
  } else if (lines.slice(1).some(header) || lines.some((l) => /^\s*:?[a-z][\w-]*:?\s*$/i.test(l)) || /^(GET|POST)\s/.test(t)) {
    lines.forEach((l, i) => {
      if (/^\s*cookie:?\s*$/i.test(l)) got.push(lines[i + 1] || "");
      else if ((m = /^\s*cookie:\s*(.+)$/i.exec(l))) got.push(m[1]);
    });
  } else if (!header(t) || /^cookie:/i.test(t)) got = [lines.join("").replace(/^cookie:\s*/i, "")];   // (the line alone, wrapped or not)
  const cookie = got.map((c) => c.trim().replace(/;$/, "")).filter((c) => c.includes("=")).join("; ");
  if (!cookie) throw new Error(`There's no sign-in in what was pasted. ${again}`);
  if (!["SAPISID", "__Secure-3PAPISID"].every((n) => new RegExp(`(^|;)\\s*${n}=[^;\\s]`).test(cookie)))
    throw new Error(`That isn't from a signed-in YouTube Music page. Check you're signed in there, then copy it again. ${again}`);
  return cookie;
}

// Which of the browser's Google accounts (and which channel) the pasted request was for: without it
// YouTube Music answers for the first one, or as signed out
function tdAccountFrom(text) {
  const t = (text || "").replace(/\^/g, ""), is = (name, digits) => new RegExp(`${name}["']?\\s*:?\\s*["']?(${digits})\\b`, "i").exec(t)?.[1];
  return { authuser: is("x-goog-authuser", "\\d{1,2}"), pageid: is("x-goog-pageid", "\\d{5,30}") };
}

function tdPcState() {
  if (!tdPcApp()) return null;
  if (!S.pcYtm) { try { S.pcYtm = JSON.parse(window.StormAmpPC.ytmStatus()); } catch { return null; } }
  return S.pcYtm;
}

function tdPcPanel() {
  const y = tdPcState(), st = S.td?.st;
  if (!y && !tdPcApp()) return st?.relay?.online
    ? `<p class="small">${tdMark("on")} Done in the StormAmp app on your computer, which is open now: your playlists sync through it, with your sign-in kept there. Uploads are started from that app.</p>`
    : `<p class="notice small">Done in the StormAmp app on your computer, which isn't open just now. Your playlists sync through it (your sign-in is kept there, not here), so syncing waits until it's open and signed in to YouTube Music.</p>`;
  if (!y) return `<p class="notice bad">This app can't reach its uploads just now.</p>`;
  const waiting = st?.pendingHere;
  const synced = Object.values(st?.results || {}).some((r) => r?.at);
  const r = y.run;
  const note = y.note ? `<p class="notice small">${esc(y.note)}</p>` : "";
  const errs = (r?.errors || []).length ? `<ul class="small">${r.errors.slice(0, 8).map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : "";
  const failed = (st?.clientErrors || []).length
    ? `<details class="small"><summary>${plural(st.clientErrors.length, "song")} wouldn't upload</summary>
         <ul>${st.clientErrors.map((e) => `<li>${esc(e.error || "")}</li>`).join("")}</ul></details>` : "";
  if (y.running) return `${note}
        <div class="td-row"><span>${esc(r?.step || "Uploading")}${r?.title ? `: ${esc(r.title)}` : ""}</span>
          <span class="spacer"></span><button type="button" id="tdPcStop" class="ghost">Stop</button></div>
        <p class="muted small">${r ? `${r.done} of ${r.total} sent · ${r.found} used${r.waiting ? ` · ${r.waiting} still being processed` : ""}` : ""}</p>${errs}`;
  if (!y.signedIn) return `${note}${y.error ? `<p class="notice bad">${esc(y.error)}</p>` : ""}
        <div class="td-row"><button type="button" id="tdPcIn" class="primary" ${y.browser ? "" : "disabled"}>Sign In to YouTube Music</button>
          <span class="muted small">${y.browser
            ? `Opens ${esc(y.browser)} on this computer at Google's sign-in page, in a window of StormAmp's own (not your everyday one). Sign in with the account your uploads should go to, then close it.`
            : "This needs Microsoft Edge, Google Chrome, Brave or Chromium on this computer, and none of them is installed."}</span></div>
        <p class="muted small">The sign-in stays on this computer, ${esc(y.kept || "")}. It is never sent to StormAmp, and signing out of YouTube Music in that browser ends it everywhere.</p>`;
  return `${note}${y.error ? `<p class="notice bad">${esc(y.error)}</p>` : ""}
        <div class="td-row"><span>${tdMark("on")} Signed in on this computer${y.account ? ` as <b>${esc(y.account)}</b>` : ""}</span>
          <span class="spacer"></span><button type="button" id="tdPcOut" class="ghost">Sign Out</button></div>${tdPcRelay(y)}
        ${st?.mayUpload === false ? "" : `<div class="td-row"><button type="button" id="tdPcGo" ${waiting ? "class=\"primary\"" : "disabled"}>Upload Waiting Songs${waiting ? ` (${waiting})` : ""}</button>
          <span class="muted small">${waiting ? "Sends your own file of each song YouTube Music hasn't, from here. YouTube Music takes a few minutes to process each one."
            : !synced ? "Nothing to upload yet: StormAmp finds out which songs YouTube Music hasn't got by syncing your playlists, and they haven't been synced."
            : "Nothing is waiting: every song in the playlists you're copying is either on YouTube Music or left off on purpose."}</span></div>`}
        <p class="muted small">Kept on this computer, ${esc(y.kept || "")}. Syncing${st?.mayUpload === false ? "" : " and uploads"} only happen while this app is open - that's the trade for StormAmp never holding your sign-in.</p>${failed}`;
}

// Syncing goes through this app too (ytmclient/Relay.cs): YouTube Music refuses a Google sign-in
// from StormAmp, so StormAmp hands this app each YouTube Music call its sync makes, and it makes
// them with the session kept here. Only the calls a sync makes; never the session itself.
function tdPcRelay(y) {
  const r = y.relay;
  if (!r) return "";
  const bad = r.refused ? `<p class="notice bad small">This app refused ${plural(r.refused, "call")} from StormAmp that a sync doesn't make. That shouldn't happen: tell StormAmp's owner.</p>` : "";
  return r.connected ? `
        <p class="small">${tdMark("on")} Your playlists sync through this app${r.served ? ` (${plural(r.served, "YouTube Music call")} made since it opened)` : ""}. StormAmp asks, this app makes each call with the sign-in kept here, and the sign-in never goes to StormAmp. Syncing waits whenever this app is closed.</p>${bad}`
    : `
        <p class="notice small">Not syncing through this app yet${r.note ? `: ${esc(r.note)}` : "."}</p>${bad}`;
}

// what the app on this computer says as it goes (MainForm: ppeYtm)
window.ppeYtm = function (y) {
  const was = S.pcYtm;
  S.pcYtm = y;
  if (S.app !== "ytm" || !S.td) return;
  const panel = document.querySelector("#tdPcPanel");
  if (was?.running && !y.running) return tdRefresh();   // a run ended: the counts have changed
  if (panel) panel.innerHTML = tdPcPanel();
};

// (2026-11-21: one Playlists list, every playlist once, each with how it syncs - in place of a
// section for each way, where one playlist could show in all three: tidalback.js tdAllSection)
function tdOverview() {
  const { st } = S.td;
  $("#tdPage").innerHTML = `
    ${svcKeys().length > 1 ? `<div class="td-every"><button type="button" id="tdSyncEvery" ${tdBusy(st) ? "disabled" : ""}
      title="Sync Now on every service you're signed in to: ${esc(svcKeys().map((k) => SVC[k].name).join(", "))}">Sync Everything</button></div>` : ""}
    ${tdSvcTabs()}
    ${tdNote()}
    ${tdSec("account", st.signedIn ? "Account" : "Sign In", sv().key === "ytm" ? tdYtmSetup(st) : sv().key === "spotify" ? tdSpotifySetup(st) : tdTidalSetup(st))}
    <section id="tdAll"></section>`;
  tdAllSection();
}

// the songs that could be uploaded: not found on YouTube Music (or it won't play them)
// Uploads done On This Computer: the app there does them - pressed in the app, or asked for from
// anywhere else (a phone) while the app is open, which collects the request (tdPcAsk)
const tdPcUploads = () => S.td.svc === "ytm" && S.td.st.uploadWay === "pc" && S.td.st.mayUpload !== false;
const tdPcAsk = () => !tdPcApp() && !!S.td.st.relay?.takesUploads;
const tdMissing = () => S.td.svc === "ytm" && (S.td.st.uploads || (tdPcUploads() && (tdPcApp() || tdPcAsk())))
  ? S.td.songs.songs.filter((s) => s.state === "none" || s.state === "unavailable") : [];

function tdSongsPage() {
  const { songs: d } = S.td;
  const N = sv().name, r = d.result;
  $("#tdPage").innerHTML = `
    <p class="td-crumb"><a href="#" id="tdHome">‹ ${TD_HOME[sv().key]}</a></p>
    ${tdNote()}
    <div class="ed-head"><h2>${esc(d.title)}</h2>${r?.tidalId ? `<span class="t-icons"><a class="ext-btn" href="${esc(sv().playlist(r.tidalId))}" target="_blank" rel="noopener" title="Open on ${N}">⇱ ${N}</a></span>` : ""}</div>
    <div id="tdHead">${tdSongsHead()}</div>
    <div id="tdProg">${tidalProgress(S.td.st)}</div>
    <div class="td-row td-filters" id="tdFilters"></div>
    <input id="tdFind" type="search" placeholder="Find a song" class="td-filter" value="${esc(S.td.q || "")}">
    <ol class="td-songs" id="tdSongs"></ol>`;
  tdSongList();
}

// the counts (as the songs stand now, not as the last sync left them) and the buttons
function tdSongsHead() {
  const { st, songs: d } = S.td;
  const N = sv().name;
  const n = {};
  for (const s of d.songs) n[s.state] = (n[s.state] || 0) + 1;
  const r = d.result && { ...d.result, review: n.review || 0, none: n.none || 0, skip: n.skip || 0, uploading: n.uploading || 0 };
  const sure = d.songs.filter((s) => s.state === "review" && s.id);
  const missing = tdMissing();
  const busy = !st.signedIn || st.running;
  return `
    <div class="small">${tidalResult(r, d.chosen)}${r?.checked ? ` <span class="muted">· checked on ${N} ${tidalWhen(r.checked)}</span>` : ""}</div>
    <div class="td-row">
      ${d.chosen ? `<button type="button" id="tdSyncOne" class="primary" ${busy ? "disabled" : ""}>Sync This Playlist</button>`
        : `<button type="button" id="tdKeep" class="primary" ${busy ? "disabled" : ""}>Keep on ${N} and Sync</button>`}
      ${d.chosen && r?.held ? `<button type="button" id="tdForce" ${busy ? "disabled" : ""} title="Take those songs off the ${N} copy: it's made to match Plex">Sync Anyway</button>` : ""}
      ${st.both && !S.playlists.find((p) => p.id === S.tdPid)?.smart && !S.playlists.find((p) => p.id === S.tdPid)?.shared ? `<button type="button" id="tdBoth" class="ghost" title="Edit it on either side from now on: Plex and ${N} kept as one">Sync Both Ways</button>` : ""}
      ${r?.tidalId ? `<button type="button" id="tdCheck" ${busy ? "disabled" : ""} title="Read the ${N} copy to see which songs are really there">Check on ${N}</button>` : ""}
      ${sure.length ? `<button type="button" id="tdAcceptAll" title="Use the suggested song for each one to review">Use the Suggestions (${sure.length})</button>` : ""}
      ${missing.length && tdPcUploads() && tdPcAsk() ? `<button type="button" id="tdAskAll" title="Your computer uploads your own file of every song waiting - this playlist's and those in the other playlists you copy">Upload Waiting Songs${st.pendingHere ? ` (${st.pendingHere})` : ""}</button>`
        : missing.length && tdPcUploads() ? `<button type="button" id="tdPcUploadAll" title="Uploads your own file of every song waiting, from this computer - this playlist's and those in the other playlists you copy">Upload Waiting Songs${st.pendingHere ? ` (${st.pendingHere})` : ""}</button>`
        : missing.length ? `<button type="button" id="tdUploadAll" title="Upload your own file of each song YouTube Music doesn't have${st.upload?.running ? " (added to the uploads going now)" : ""}">Upload Missing (${missing.length})</button>` : ""}
    </div>
    ${st.signedIn ? "" : `<p class="notice">${sv().key === "ytm" && st.uploadWay === "pc"
      ? `Your playlists sync through the StormAmp app on your computer, and it isn't open (or isn't signed in to YouTube Music) just now. Open it, then sync.`
      : sv().key === "ytm"
      ? `Choose where your YouTube sign-in is kept, and sign in, on the ${TD_HOME.ytm} page to sync or put songs right.`
      : `Sign in to ${N} (on the ${TD_HOME[sv().key]} page) to sync or put songs right.`}</p>`}`;
}

// the filter chips and the songs they let through
function tdSongList() {
  const d = S.td.songs, f = S.td.filter, qm = TF.matcher(S.td.q);   // (the Library search's spelling rules: textfold.js)
  if ($("#tdHead")) $("#tdHead").innerHTML = tdSongsHead();
  const n = {};
  for (const s of d.songs) n[s.state] = (n[s.state] || 0) + 1;
  const fix = (n.review || 0) + (n.none || 0) + (n.unavailable || 0);
  const chips = [["all", "All", d.songs.length], ["fix", "Needs a Look", fix],
    ...Object.keys(TD_STATE).filter((k) => n[k]).map((k) => [k, tdState(k, 1), n[k]])];
  if (!chips.some(([k, , c]) => k === f && c)) S.td.filter = "all";
  $("#tdFilters").innerHTML = chips.filter(([k, , c]) => c || k === "all").map(([k, label, c]) =>
    `<button type="button" class="td-chip ${k === S.td.filter ? "on" : ""}" data-f="${k}">${TD_STATE[k] ? tdMark(k) + " " : ""}${esc(label)} <span class="muted">${c}</span></button>`).join("");
  const pass = (s) => (S.td.filter === "all" || s.state === S.td.filter || (S.td.filter === "fix" && ["review", "none", "unavailable"].includes(s.state))) &&
    (!qm || qm(s.title, s.artist, s.album));
  const rows = d.songs.map((s, i) => pass(s) ? tdSongRow(s, i) : "").join("");
  const open = S.td.open && [...$("#tdSongs").querySelectorAll(".td-song.open")].find((li) => li.dataset.rk === S.td.open);
  const pick = open && { radio: open.querySelector("input[type=radio]:checked")?.value, link: open.querySelector(".td-link")?.value,
    msg: open.querySelector(".td-msg")?.outerHTML };
  $("#tdSongs").innerHTML = rows || `<li class="muted td-empty">No songs here.</li>`;
  const now = pick && [...$("#tdSongs").querySelectorAll(".td-song.open")].find((li) => li.dataset.rk === S.td.open);
  if (now) {
    if (pick.radio !== undefined) for (const r of now.querySelectorAll("input[type=radio]")) r.checked = r.value === pick.radio;
    if (pick.link && now.querySelector(".td-link")) now.querySelector(".td-link").value = pick.link;
    if (pick.msg && now.querySelector(".td-msg")) now.querySelector(".td-msg").outerHTML = pick.msg;
  }
}

function tdSongRow(s, i) {
  const t = s.tidal;
  const differs = t && (tdNorm(t.title) !== tdNorm(s.title) || tdNorm(t.artist) !== tdNorm(s.artist));
  const fixLabel = { on: "Change", next: "Change", dup: "Change", skip: "Change", new: "Look up", review: "Check", none: "Find", unavailable: "Find another", uploading: "Change" }[s.state];
  const why = s.state === "uploading" ? { queued: "Waiting its turn to upload", sending: "Uploading your file now",
    processing: `Uploaded: waiting for ${sv().name} to process it (a few minutes)` }[s.upload] || tdState("uploading", 2) : tdState(s.state, 2);
  const link = songLinker(s, { tidal: false });     // (the Plex song: its library pages)
  return `<li class="td-song s-${s.state} ${S.td.open === s.ratingKey ? "open" : ""}" data-rk="${esc(s.ratingKey)}" data-i="${i}">
    <div class="td-line">
      ${tdMark(s.state)}
      ${S.offline ? "" : playBtn(s.ratingKey)}
      <div class="td-main">
        <div class="td-t">${link("track", s.title)}</div>
        <div class="muted small">${link("artist", s.artist)}${s.album ? ` · ${link("album", s.album)}` : ""} · ${fmtDur(s.duration)}</div>
        ${t && (differs || s.state === "review") ? `<div class="small td-to">${sv().name}: ${esc(t.title)} — ${esc(t.artist)} <span class="muted">${esc(t.album || "")}${t.duration ? ` · ${fmtDur(t.duration)}` : ""}</span>${t.uploaded ? ` <span class="muted">· your upload</span>` : ""}</div>` : ""}
        ${s.state === "on" ? "" : `<div class="small td-why s-${s.state}">${esc(why)}</div>`}
      </div>
      ${S.td.st.signedIn ? `<button type="button" class="td-fix ghost" aria-expanded="${S.td.open === s.ratingKey}">${fixLabel}${S.td.open === s.ratingKey ? " ▴" : " ▾"}</button>` : ""}
    </div>
    ${S.td.open === s.ratingKey ? tdPanel(s) : ""}
  </li>`;
}

// choosing the service's song for one Plex song
function tdPanel(s) {
  const N = sv().name;
  const name = "tdc" + s.ratingKey;
  // opens a search for the song on the service: ⇱ (opens it there, as ⇱ Plex) and a magnifying glass
  const search = `<a class="ext-btn td-search" href="${esc(findUrl(sv().key, findQuery(s.artist, s.title)))}" target="_blank" rel="noopener" title="Search ${N} for this song" aria-label="Search ${N} for this song">⇱ <svg class="mag" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg> ${N}</a>`;
  if (s.state === "new") return `<div class="td-panel"><p class="small">Not looked up on ${N} yet (new to the playlist, or changed in Plex). The next sync does it, or:</p>
    <div class="td-row"><button type="button" class="td-lookup primary">Look It Up Now</button> ${search}</div><p class="td-msg small"></p></div>`;
  const cand = (c) => `<label class="td-cand">
    <input type="radio" name="${esc(name)}" value="${esc(c.id)}" ${s.id === c.id && s.status !== "skip" ? "checked" : ""}>
    <span class="td-main"><span class="td-t">${esc(c.title)}</span>
      <span class="muted small">${esc(c.artist)} · ${esc(c.album)} · ${fmtDur(c.duration)}${c.explicit ? " · Explicit" : ""}${c.atmos ? " · Dolby Atmos only" : c.hasAtmos ? " · Dolby Atmos" : ""}${c.uploaded ? " · your upload" : ""}</span></span>
    <a class="find-link" href="${esc(sv().track(c.id))}" target="_blank" rel="noopener" title="Listen on ${N}">Listen ↗</a></label>`;
  const picked = s.tidal && !s.cands.some((c) => c.id === s.id) ? [{ ...s.tidal, id: s.id }] : [];
  // your own file of it, for any song not already using one: one YouTube Music hasn't, or
  // instead of the version it has
  const mine = s.state !== "uploading" && s.state !== "new" && !s.tidal?.uploaded;
  const upload = S.td.svc === "ytm" && S.td.st.uploads && mine
    ? `<button type="button" class="td-upload" title="Upload your own file of this song to YouTube Music, and use it${S.td.st.upload?.running ? " (added to the uploads going now)" : ""}">Upload My Version</button>`
    : tdPcUploads() && mine
    ? (tdPcApp() ? `<button type="button" class="td-pcupload" title="Upload your own file of this song to YouTube Music from this computer, and use it">Upload My Version</button>`
        : tdPcAsk() ? `<button type="button" class="td-askupload" title="Your computer uploads your own file of this song to YouTube Music, and it's used">Upload My Version</button>`
        : `<p class="small muted">${S.td.st.relay?.online
            ? "The StormAmp app on your computer is too old to upload when asked from here: update it (Settings in the app), or upload from it."
            : "Your uploads are done by the StormAmp app on your computer, and it isn't open just now. Open it, and you can upload from here."}</p>`) : "";
  return `<div class="td-panel">
    <p class="small muted">${s.cands.length || picked.length ? `Pick the right ${N} song, then Save.` : `${N} found nothing like it.`} Listen ↗ opens the song on ${N}.</p>
    ${[...picked, ...s.cands].map(cand).join("")}
    <label class="td-cand"><input type="radio" name="${esc(name)}" value="" ${s.status === "skip" ? "checked" : ""}>
      <span class="td-main"><span class="td-t">Leave it off ${N}</span></span></label>
    <div class="td-row"><label class="small" for="tdLink${i18nId(s.ratingKey)}">Or paste the ${N} link</label>
      <input id="tdLink${i18nId(s.ratingKey)}" class="td-link td-grow" placeholder="${sv().key === "ytm" ? "https://music.youtube.com/watch?v=…" : sv().key === "spotify" ? "https://open.spotify.com/track/…" : "https://tidal.com/track/…"}" autocomplete="off"></div>
    <div class="td-row"><button type="button" class="td-save primary">Save</button>
      <button type="button" class="td-lookup" title="Search ${N} again for this song">Look Again</button> ${upload} ${search}</div>
    <p class="td-msg small"></p>
  </div>`;
}
const i18nId = (rk) => String(rk).replace(/\W/g, "");

function tdRedraw(li) {
  const s = S.td.songs.songs[li.dataset.i];
  li.outerHTML = tdSongRow(s, li.dataset.i);
}

// keep the page up to date while something goes on in the background (a sync, uploads, a
// sign-in); reload it when that's done
const tdBusy = (s) => s.allRunning || Object.values(s.both?.links || {}).some((L) => L?.switching) || s.running || s.down?.running || s.both?.running || s.upload?.running || s.window?.state === "open" || s.checking;
// what's said once something's over: `was` as the page last showed it, `s` as it is now
function tdDoneNote(was, s) {
  if (was.allRunning && !s.allRunning) {         // (Sync Now for all three ways: tidalback.js tdAllSection)
    const errs = [...Object.values(s.results || {}), ...Object.values(s.down?.results || {}), ...Object.values(s.both?.links || {})]
      .filter((r) => r?.error).map((r) => r.error);
    return errs.length ? `!Synced, but ${plural(errs.length, "playlist")} didn't: ${errs[0]}` : "Sync finished";
  }
  if (was.both?.running && !was.running) {
    const L = Object.entries(s.both?.links || {}).filter(([k, x]) => x?.error && x.at !== was.both.links?.[k]?.at);
    return L.length ? `!Synced, but ${plural(L.length, "playlist")} didn't: ${L[0][1].error}` : "Synced both ways";
  }
  if (was.down?.running && !was.running) {
    const bad = Object.entries(s.down?.results || {}).filter(([k, r]) => r?.error && r.at !== was.down.results?.[k]?.at);
    return bad.length ? `!Brought back, but ${plural(bad.length, "playlist")} didn't sync: ${bad[0][1].error}` : "Brought back to Plex";
  }
  if (was.running) {
    // a playlist whose result changed and has an error: the sync didn't do it, whatever else it did
    const bad = Object.entries(s.results || {}).filter(([k, r]) => r?.error && r.at !== was.results?.[k]?.at);
    return bad.length ? `!Sync finished, but ${plural(bad.length, "playlist")} didn't sync: ${bad[0][1].error}` : "Sync finished";
  }
  if (was.upload?.running && s.upload) return tdUploadNote(s.upload);
  if (s.session && !was.session) return "Signed in to YouTube Music";
  if (was.sessionLapsed && s.session && !s.sessionLapsed) return "Signed in again: StormAmp renewed the sign-in";
  return "";
}
function tdWatch() {
  clearInterval(tdPoll);
  const busy = tdBusy;
  if (!S.td || !busy(S.td.st)) return;
  const svc = S.td.svc, was = S.td.st;
  let fails = 0, asking = false;
  const gone = () => S.app !== svc || $("#viewTidal").hidden || S.td?.svc !== svc || OWN_PIDS.includes(S.tdPid);
  const poll = (tdPoll = setInterval(async () => {
    if (gone()) return clearInterval(poll);
    if (asking) return;                            // (the last check's still out: a slow phone, say)
    asking = true;
    try {
      const s = await api(tdApi());
      if (gone() || tdPoll !== poll) return clearInterval(poll);
      const el = $("#tdProg");
      if (el) el.innerHTML = tidalProgress(s);
      if ($("#bkProg")) $("#bkProg").innerHTML = bkProgress(s.down);
      if ($("#bwProg")) $("#bwProg").innerHTML = bkProgress(s.both);
      if ($("#tdAllProg")) $("#tdAllProg").innerHTML = tdAllProgress(s);
      // a song's upload moved on (sent, processed, paired): the open playlist's songs again
      const ups = JSON.stringify(s.upload?.running ? s.upload.states || {} : {});
      // (not while a song's choices are open: a pick not saved yet would be lost; caught up after)
      if (S.td?.songs && S.tdPid && ups !== S.td.ups && busy(s)) {
        if (S.td.ups === undefined) S.td.ups = ups;
        else if (!S.td.open) { S.td.ups = ups; await tdSongsAgain(); }
      }
      fails = 0;
      if (busy(s)) return;
      clearInterval(poll);
      S.tdNote = tdDoneNote(was, s);
      await tdRefresh(); loadExtLists();
    // (a check that failed: a blip, or the phone had the app paused. Tried again; after a minute of them it
    // stops, and coming back to the app picks it up again: below)
    } catch { if (++fails >= 30) clearInterval(poll); }
    finally { asking = false; }
  }, 2000));
}
// back on screen (the phone app brought back, the tab shown again): the page caught up with what happened
// meanwhile, and followed again if it's still going
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !S.td || S.app !== S.td.svc || $("#viewTidal").hidden || !tdBusy(S.td.st)) return;
  if (OWN_PIDS.includes(S.tdPid)) return;          // (Tidarr's or StormLight's page: no service's sync shown on it)
  const svc = S.td.svc, was = S.td.st;
  let s;
  try { s = await api(tdApi()); } catch { return tdWatch(); }
  if (!S.td || S.td.svc !== svc || S.td.st !== was) return;     // (moved on, or caught up already)
  if (tdBusy(s)) { S.td.st = s; if ($("#tdProg")) $("#tdProg").innerHTML = tidalProgress(s); return tdWatch(); }
  clearInterval(tdPoll);
  await tdRefresh(tdDoneNote(was, s)); loadExtLists();
});

function tdChosen() {
  return [...$("#tdLists").querySelectorAll("input[type=checkbox]:checked")].map((x) => x.value);
}

async function tdSync(ids, held = null) {
  const was = S.td.st;
  // (held: Sync Anyway on a copy held back, with the hold as it's shown here - so that and no more is let through)
  await api(tdApi("/sync"), ids ? { ids, machineId: S.td.songs.machineId, ...(held ? { force: true, held } : {}) } : {});
  S.td.st = await api(tdApi());
  if (!S.td.st.running) { await tdRefresh(tdDoneNote({ ...was, running: true }, S.td.st)); return loadExtLists(); }   // (that quick)
  $("#tdProg").innerHTML = tidalProgress(S.td.st);
  for (const id of ["tdSync", "tdSyncOne", "tdForce", "tdCheck", "tdKeep"]) if ($("#" + id)) $("#" + id).disabled = true;
  tdWatch();
}

// Upload the library's own files of these songs to YouTube Music (in the background)
// (while uploads are going, these join the end of them)
// the open playlist's songs read again, where they stand now (an open song stays open)
async function tdSongsAgain() {
  const pid = S.tdPid;
  const d = await api(tdApi(`/songs/${encodeURIComponent(pid)}`));
  if (S.tdPid !== pid || !S.td?.songs || d.pid !== pid || $("#viewTidal").hidden) return;
  S.td.songs = d;
  tdSongList();
}

async function tdUpload(songs) {
  const one = songs.length === 1, going = !!S.td.st.upload?.running;
  const found = one && songs[0].tidal && songs[0].state !== "none";
  if (!(await dialog(one ? "Upload This Song?" : `Upload ${songs.length} Songs?`, `<p>${one ? `“${esc(songs[0].title)}”` : plural(songs.length, "song")} from your library ${one ? "goes" : "go"} to your YouTube Music uploads (only you can see them)${going ? ", after the uploads already going" : ""}.</p>${found ? `
    <p>Your version is then used in the copy instead of the one YouTube Music has.</p>` : ""}
    <p class="muted small">YouTube Music takes a few minutes to process each one. Once it has, the upload is used for this playlist's copy at the next sync. Your original file is sent if YouTube Music takes its format; otherwise an MP3 made by Plex.</p>`, { ok: going ? "Add to Uploads" : "Upload" }))) return;
  const r = await api(tdApi("/upload"), { ratingKeys: songs.map((s) => s.ratingKey) });
  S.td.st = r;
  S.td.ups = JSON.stringify(r.upload?.states || {});
  S.td.open = null;                                // (the song's choices, if it was one: done with)
  if (S.td.songs) await tdSongsAgain().catch(() => {});
  if (going) {
    const already = songs.length - r.added;
    toast(r.added ? `${plural(r.added, "song")} added to the uploads${already ? ` (${already} already in them)` : ""}`
      : `${one ? "It's" : "They're"} already in the uploads`);
  }
  $("#tdProg").innerHTML = tidalProgress(S.td.st);
  tdWatch();
}

// copy text, or select it to copy by hand
async function tdCopy(btn, text, el) {
  try { await navigator.clipboard.writeText(text); btn.textContent = "Copied"; }
  catch { getSelection().selectAllChildren(el); btn.textContent = "Press Ctrl+C"; }
}

$("#tdPage").addEventListener("click", async (ev) => {
  let el = ev.target.closest("button, a#tdHome, a#tdRetry");
  if (el?.dataset.svcTab) {                                                     // (the Services tab's own tabs)
    if (OWN_PIDS.includes(S.tdPid)) {            // (from StormLight's or Tidarr's page: that service's own page, not it again)
      S.tdPid = null;
      if (el.dataset.svcTab === S.app) { setView("viewTidal"); return renderPlaylists(); }
    }
    return el.dataset.svcTab === S.app ? null : setApp(el.dataset.svcTab);
  }
  if (el?.dataset.stormlightTab) return S.tdPid === MQ_PID ? null : openTidalSongs(MQ_PID);
  if (el?.dataset.tidarrTab) return S.tdPid === TDR_PID ? null : openTidalSongs(TDR_PID);
  if (el?.dataset.aiTab) return S.tdPid === AI_PID ? null : openTidalSongs(AI_PID);
  if (ev.target.closest(".mq-page, .tdr-own")) return;   // (their own buttons and boxes: stormlightPage, tidarrPage)
  // a click on a song's line, away from its links: as its Change / Find button (not when
  // it ends a text selection)
  if (!el && !ev.target.closest("a, input, label, select") && !getSelection()?.toString())
    el = ev.target.closest(".td-line")?.querySelector(".td-fix") || null;
  if (!el || !S.td && el.id !== "tdRetry") return;
  if (el.closest("#bkSongs, #bkFilters, #bkHead, .bw-songs")) return;      // (a playlist brought back to Plex: tidalback.js)
  const page = $("#tdPage"), N = sv().name;
  const go = async (fn) => { el.disabled = true; try { await fn(); } catch (e) { el.disabled = false; toast(e.message, 8000); } };
  const signOut = async (title, text, path, note) => {
    if (!(await dialog(title, `<p>${text}</p>`, { ok: "Sign Out" }))) return;
    return go(async () => { await api(tdApi(path), {}); S.tdNote = note; tidalRender(); loadExtLists(); });
  };
  if (el.id === "tdRetry") return tidalRender();
  if (el.id === "tdHome") { ev.preventDefault(); S.tdPid = null; setView("viewTidal"); return renderPlaylists(); }
  if (el.id === "tdCopy") return tdCopy(el, S.td.st.redirect, $("#tdRedirect"));
  if (el.id === "tdClientClear") {               // (Spotify, someone else's: the owner's app again)
    if (S.td.st.signedIn && !(await dialog("Use the Owner's Spotify App?", "<p>You're signed out here, to sign in again through the owner's app.</p>", { ok: "Use the Owner's App" }))) return;
    return go(async () => { await api(tdApi("/client"), { clientId: "" }); S.tdNote = "Using the owner's Spotify app"; tidalRender(); });
  }
  if (el.id === "tdClientSave") return go(async () => {
    if (sv().key === "spotify" && S.td.st.signedIn && !document.body.classList.contains("is-owner") && $("#tdClient").value.trim() !== S.td.st.clientId
        && !(await dialog("Use This Spotify App?", "<p>You're signed out here, to sign in again through it.</p>", { ok: "Save" }))) return;
    await api(tdApi("/client"), { clientId: $("#tdClient").value });
    S.tdNote = "Client ID saved"; tidalRender();
  });
  // Tidal
  if (el.id === "tdIn") return go(async () => { location.href = (await api(tdApi("/start"), {})).url; });
  if (el.id === "tdOut") { const N = sv().name; return signOut(`Sign Out of ${N}?`, `The copies stay on ${N}, but aren't kept in step until you sign in again.`, "/signout", `Signed out of ${N}`); }
  // YouTube Music
  if (el.id === "tdSignInHere") {
    const pc = window.StormAmpPC;
    try { pc.ytmSignInForServer(); } catch (e) { return toast(e.message, 8000); }
    el.disabled = true;
    toast("Your browser is opening: sign in there, then close it.", 8000);
    let move = "going";
    for (let i = 0; i < 1200 && move === "going"; i++) {      // (as long as they take: up to 10 minutes)
      await new Promise((r) => setTimeout(r, 500));
      try { move = JSON.parse(pc.ytmStatus()).move; } catch { move = null; }
    }
    if (move === "done") toast("Signed in: StormAmp keeps your sign-in now, and nothing of it is kept on this computer.", 6000);
    else if (move !== "going") toast(`Not signed in: ${move}`, 10000);
    return tidalRender();
  }
  if (el.id === "tdWindowIn") return go(async () => { await api(tdApi("/window/start"), {}); tidalRender(); });
  // a YouTube Music session from your own browser: handed over once, then kept from lapsing here
  if (el.id === "tdCookieGo") return go(async () => {
    const box = document.querySelector("#tdCookie");
    const cookie = tdCookieFrom(box?.value, tdPhone());
    await api(tdApi("/session"), { cookie, ...tdAccountFrom(box?.value) });
    if (box) box.value = "";                       // (not left sitting in the page)
    toast("YouTube Music is ready for uploads");
    tidalRender();
  });
  if (el.id === "tdRenew") return go(async () => {     // (waits for it: the browser is hidden on the PC for about 20 s)
    el.disabled = true; el.textContent = "Renewing…";
    try { await api(tdApi("/window/renew"), {}); } catch (e) { el.textContent = "Renew Now"; throw e; }
    let s;
    do { await new Promise((r) => setTimeout(r, 1500)); s = await api(tdApi()); } while (s.checking);
    S.tdNote = s.renewed?.ok ? "Renewed the sign-in" : `!Couldn't renew the sign-in: ${s.renewed?.error || "see the server log"}`;
    tidalRender();
  });
  if (el.id === "tdWindowOut") return signOut("Sign Out for Uploads?", "Songs can't be uploaded until you sign in again. Your uploads stay on YouTube Music.",
    "/window/signout", "Signed out for uploads");
  // uploads done by the app on this computer (the sign-in never leaves it)
  if (el.id === "tdPcIn") return go(async () => { window.StormAmpPC.ytmSignIn(); });
  if (el.id === "tdPcGo") return go(async () => { window.StormAmpPC.ytmUpload(); });
  if (el.id === "tdPcStop") return go(async () => { window.StormAmpPC.ytmCancel(); });
  if (el.id === "tdPcOut") return go(async () => {
    if (!(await dialog("Sign Out of YouTube Music?", `<p>This computer forgets the sign-in, so nothing can be uploaded until you sign in again. Your uploads stay on YouTube Music.</p>
      <p class="muted small">It doesn't end the YouTube session itself: signing out of YouTube Music in the browser you signed in with does that, everywhere at once.</p>`,
      { ok: "Sign Out" }))) return;
    window.StormAmpPC.ytmSignOut();
  });
  // both
  if (el.id === "tdSync") return go(() => tdSync());
  if (el.classList.contains("td-open")) return openTidalSongs(el.dataset.pid);
  if (el.id === "tdSyncOne") return go(() => tdSync([S.tdPid]));
  if (el.id === "tdForce") return go(() => tdSync([S.tdPid], S.td.songs.result?.held || null));
  if (el.id === "tdKeep") return go(async () => {
    await api(tdApi("/playlists"), { ids: [...S.td.st.playlists, S.tdPid], machineId: S.td.songs.machineId, nightly: S.td.st.nightly });
    S.td.songs.chosen = true;
    await tdSync([S.tdPid]);
  });
  if (el.id === "tdCheck") return go(async () => {
    toast(`Reading the ${N} copy…`, 60000);
    const d = await api(tdApi(`/songs/${encodeURIComponent(S.tdPid)}?check=1`));
    $("#toast").hidden = true;
    S.td.songs = d;
    const on = d.songs.filter((s) => s.state === "on").length;
    S.tdNote = `Checked on ${N}: ${plural(on, "song")} there`;
    tdSongsPage();
  });
  if (el.id === "tdAcceptAll") return go(async () => {
    const keys = S.td.songs.songs.filter((s) => s.state === "review" && s.id).map((s) => s.ratingKey);
    const r = await api(tdApi("/accept"), { ratingKeys: keys });
    await tdRefresh(`${plural(r.accepted, "song")} will go to ${N} at the next sync`);
  });
  if (el.id === "tdAskAll") {
    el.disabled = true;
    try { await api(tdApi("/client/ask"), { all: true }); } catch (e) { el.disabled = false; return toast(e.message, 8000); }
    return toast("Your computer is uploading them: Activity shows it as it goes.", 6000);
  }
  if (el.id === "tdPcUploadAll") {
    try { window.StormAmpPC.ytmUpload(); } catch (e) { return toast(e.message, 8000); }
    return toast("Uploading from this computer: it's shown on the YouTube Music page as it goes.", 6000);
  }
  if (el.id === "tdUploadAll") return go(() => tdUpload(tdMissing()).finally(() => { el.disabled = false; }));
  if (el.dataset.f) { S.td.filter = el.dataset.f; S.td.open = null; return tdSongList(); }
  const li = el.closest(".td-song");
  if (!li) return;
  const s = S.td.songs.songs[li.dataset.i];
  const msg = (text, cls) => { const m = li.querySelector(".td-msg"); if (m) { m.textContent = text; m.className = "td-msg small " + cls; } };
  if (el.classList.contains("play")) {
    // your Plex copy, and the rest of the Plex playlist after it (only the library's fields:
    // `tidal` here is the service's song, which the player would take for a Tidal track)
    const plex = (x) => ({ ratingKey: x.ratingKey, title: x.title, artist: x.artist, album: x.album, duration: x.duration,
      albumKey: x.albumKey, artistKey: x.artistKey, albumArtist: x.albumArtist });
    return playQueue(S.td.songs.songs.map(plex), +li.dataset.i, S.td.songs.title, { song: true });
  }
  if (el.classList.contains("td-fix")) {
    const was = page.querySelector(".td-song.open");
    S.td.open = S.td.open === s.ratingKey ? null : s.ratingKey;
    if (was && was !== li) tdRedraw(was);
    return tdRedraw(li);
  }
  if (el.classList.contains("td-upload")) {
    try { await tdUpload([s]); } catch (e) { msg(e.message, "bad"); }
    return;
  }
  if (el.classList.contains("td-askupload")) {
    // from a phone: the app on their computer collects the request and uploads it from there
    el.disabled = true;
    try { await api(tdApi("/client/ask"), { ratingKeys: [s.ratingKey] }); } catch (e) { el.disabled = false; return msg(e.message, "bad"); }
    return msg("Your computer is uploading it: Activity shows it as it goes, and it's used once YouTube Music has processed it.", "ok");
  }
  if (el.classList.contains("td-pcupload")) {
    // from this computer: the app here uploads it with the sign-in kept here (ytmclient)
    const pc = window.StormAmpPC;
    if (typeof pc?.ytmUploadSongs !== "function")
      return msg("This app is too old to upload one song: update it in Settings. Upload Waiting Songs, above, works now.", "bad");
    try {
      await api(tdApi("/client/want"), { ratingKey: s.ratingKey });
      pc.ytmUploadSongs(JSON.stringify([String(s.ratingKey)]));
    } catch (e) { return msg(e.message, "bad"); }
    el.disabled = true;
    return msg("Uploading it from this computer: Activity shows it as it goes, and the song's used once YouTube Music has processed it.", "ok");
  }
  if (el.classList.contains("td-lookup")) {
    el.disabled = true; msg(`Searching ${N}…`, "muted");
    try {
      Object.assign(s, await api(tdApi("/lookup"), { pid: S.tdPid, ratingKey: s.ratingKey }));
      tdSongList();
      const now = page.querySelector(`.td-song[data-i="${li.dataset.i}"] .td-msg`);
      if (now) { now.textContent = `Looked up: ${tdState(s.state, 2)}`; now.className = "td-msg small ok"; }
    } catch (e) { el.disabled = false; msg(e.message, "bad"); }
    return;
  }
  if (el.classList.contains("td-save")) {
    const link = li.querySelector(".td-link").value.trim();
    const pick = li.querySelector("input[type=radio]:checked");
    if (!link && !pick) return msg("Pick one first, or paste a link", "bad");
    el.disabled = true; msg("Saving…", "muted");
    try {
      const r = await api(tdApi("/choose"), { ratingKey: s.ratingKey, id: link || pick.value || null });
      const d = await api(tdApi(`/songs/${encodeURIComponent(S.tdPid)}`));   // where it stands now
      if (d.pid !== S.tdPid) return;
      S.td.songs = d;
      S.td.open = null;
      tdSongList();
      const now = d.songs[li.dataset.i];
      toast(r.track ? `Saved: ${now?.state === "on" ? `already on ${N}` : `it goes on ${N} at the next sync`}` : `Saved: left off ${N}`);
    } catch (e) { el.disabled = false; msg(e.message, "bad"); }
  }
});
$("#tdPage").addEventListener("change", async (ev) => {
  const el = ev.target, N = sv().name;
  if (el.closest(".td-tick")) {
    try {
      const ids = tdChosen();
      await api(tdApi("/playlists"), { ids, machineId: el.dataset.machine, nightly: S.td.st.nightly });
      S.td.st.playlists = ids;
      if ($("#tdSync")) $("#tdSync").disabled = !ids.length || S.td.st.running;
      const li = el.closest("li");
      li.querySelector(".td-open > .small").innerHTML = tidalResult(S.td.st.results[li.dataset.pid], el.checked);
      toast(el.checked ? `Kept on ${N} from the next sync` : `No longer kept in step (the ${N} copy stays)`);
    } catch (e) { el.checked = !el.checked; toast(e.message, 8000); }
  }
  if (el.id === "tdPlainHttp") {
    try { await api(tdApi("/plainhttp"), { on: el.checked }); tidalRender(); }
    catch (e) { el.checked = !el.checked; toast(e.message, 8000); }
    return;
  }
  if (el.id === "tdNightly") {
    try { await api(tdApi("/playlists"), { ids: S.td.st.playlists, machineId: S.td.st.machineId, nightly: el.checked }); S.td.st.nightly = el.checked; }
    catch (e) { el.checked = !el.checked; toast(e.message, 8000); }
  }
  // how uploads work for you. Moving away from "StormAmp uploads for me" throws away the sign-in
  // it was holding, so that one is asked about first: it can't be undone without signing in again.
  if (el.name === "tdWay") {
    const was = S.td.st.uploadWay || "";
    const way = el.value;
    if (was === "server" && S.td.st.session && !(await dialog("Change Where Your Sign-In Is Kept?",
      `<p>StormAmp forgets the YouTube sign-in it's holding for you${way === "pc" ? ", and your playlists sync through this app instead (sign in to it here)" : ", so your playlists stop syncing"}.</p>
       <p class="muted small">Your copies and uploads stay on YouTube Music. To have StormAmp keep it again you'd sign in again.</p>`,
      { ok: "Change It" }))) {
      el.checked = false;
      for (const r of $("#tdPage").querySelectorAll("input[name=tdWay]")) r.checked = r.value === was;
      return;
    }
    // from this computer to StormAmp, in the app that holds the sign-in: it's moved across
    // (handed over, then forgotten here) rather than signed in to again
    const pc = window.StormAmpPC;
    let here = null;
    try { here = was === "pc" && way === "server" && typeof pc?.ytmMoveToServer === "function" ? JSON.parse(pc.ytmStatus()) : null; } catch { }
    if (here?.signedIn) {
      if (!(await dialog("Move Your Sign-In to StormAmp?",
        `<p>The YouTube sign-in on this computer${here.account ? ` (${esc(here.account)})` : ""} goes to StormAmp, which keeps it and syncs${S.td.st.mayUpload ? " and uploads" : ""} with it - and this computer forgets it.</p>
         <p class="muted small">Whoever holds it can act as your whole YouTube account. It only goes over StormAmp's https address.</p>`,
        { ok: "Move It" }))) {
        for (const r of $("#tdPage").querySelectorAll("input[name=tdWay]")) r.checked = r.value === was;
        return;
      }
      toast("Moving your sign-in to StormAmp…", 4000);
      try { pc.ytmMoveToServer(); } catch (e) { toast(e.message, 8000); return tidalRender(); }
      let move = "going";
      for (let i = 0; i < 120 && move === "going"; i++) {
        await new Promise((r) => setTimeout(r, 500));
        try { move = JSON.parse(pc.ytmStatus()).move; } catch { move = null; }
      }
      if (move === "done") toast("Your sign-in is kept by StormAmp now, and forgotten on this computer.", 6000);
      else toast(move === "going" ? "Still moving: it's shown here once it's done." : `Not moved (nothing changed): ${move}`, 10000);
      S.tdNote = "";
      return tidalRender();
    }
    try { await api(tdApi("/way"), { way }); S.tdNote = ""; tidalRender(); }
    catch (e) { toast(e.message, 8000); tidalRender(); }
  }
});
// the sign-in card opened or closed by hand: kept so while the page re-draws
$("#tdPage").addEventListener("click", (ev) => {
  const sum = ev.target.closest(".td-signcard > summary");
  if (sum) S.tdSignOpen = !sum.parentElement.open;
});
$("#tdPage").addEventListener("input", (ev) => {
  if (ev.target.id === "tdFind") { S.td.q = ev.target.value; tdSongList(); }
  // (each section's filter: the list it's for in data-list, 2026-11-21)
  if (ev.target.matches("input.td-filter[data-list]")) {
    const f = TF.matcher(ev.target.value), box = document.getElementById(ev.target.dataset.list);
    if (!box) return;
    for (const li of box.querySelectorAll("li[data-title]")) li.hidden = !!f && !f(li.dataset.title);
    // (a sub-section - Smart Playlists, Shared With Me - with nothing left in it hidden too; it was
    // looking for an old class, so they never were)
    for (const sec of box.querySelectorAll(".td-sec.td-sub")) sec.hidden = !!f && !sec.querySelector("li[data-title]:not([hidden])");
  }
  if (ev.target.classList.contains("td-link") && ev.target.value.trim()) {
    for (const r of ev.target.closest(".td-panel").querySelectorAll("input[type=radio]")) r.checked = false;
  }
});

// open a service's page
async function tidalDialog(svc = "tidal") { S.tdPid = null; if (S.app !== svc) await setApp(svc); else setView("viewTidal"); }

// back from signing in on Tidal's (or Spotify's) page (/?tidal=ok, or what went wrong)
function tidalReturn(result, svc = "tidal") {
  history.replaceState(null, "", location.pathname);
  S.tdNote = result === "ok" ? `Signed in to ${SVC[svc].name}. Tick the playlists to keep there, then Sync Now.` : "!" + result;
  tidalDialog(svc);
}

// ---------------------------------------------------------------- Tidarr
// Settings › People (the owner): what each other person may do (app.py GRANTS), in groups by
// what it's for. One with "of" means nothing without that one ticked (greyed till it is).
const PEOPLE_GROUPS = [
  { name: "Books", grants: [
    ["books", "Books", "Audiobooks and ebooks from Audiobookshelf, with their own Audiobookshelf account."],
    ["readalong", "Make Read-Along Text", "Make new read-along text for an audiobook, with the transcriber. Not needed to read it: everyone with Books sees read-along text that's already made.", "books"],
    ["audible", "Audible", "Link their own Audible account: its books download into the library, through Libation.", "books"],
  ] },
  { name: "Tidal", grants: [
    ["tidal.search", "Search", "Tidal's results when searching the library, Tidal's artist and album pages, and following artists for their new releases."],
    ["tidal.play", "Play", "Play whole songs from Tidal, through Tidarr."],
    ["tidal.download", "Download", "Download songs, albums and music videos, with Tidarr."],
    ["tidal.atmos", "Download Dolby Atmos", "Also download Tidal's Dolby Atmos-only editions (Tidarr gets them only if its tiddl atmos_filter allows Atmos). Releases with stereo as well download in stereo either way. Without this, Atmos-only editions have no Download button and the server refuses them.", "tidal.download"],
    ["tidal.sync", "Sync Playlists", "Copy their playlists to their own Tidal account, kept up as yours are. They sign in with their own Tidal account, through your Tidal app (Tidal › Set Up)."],
  ] },
  { name: "Spotify", grants: [
    ["spotify", "Spotify", "Copy their playlists to their own Spotify account, kept up as yours are. They sign in with their own Spotify account, through your Spotify app - which Spotify only lets 5 people use, each added to it in your Spotify developer dashboard (Spotify › Set Up)."],
  ] },
  { name: "YouTube Music", grants: [
    ["ytm", "YouTube Music", "Copy their playlists to their own YouTube Music, kept up as yours are. They choose who keeps their YouTube sign-in: StormAmp, or the StormAmp app on their own computer."],
    ["ytm.upload", "Upload Songs", "Upload songs YouTube Music doesn't have to their own account, with the YouTube sign-in they already use for syncing. Without this, they can still sync.", "ytm"],
    ["ytm.search", "Search", "YouTube Music's songs and albums when searching the library, and previews in YouTube's own player. Searched signed out: nobody's YouTube sign-in is used."],
    ["ytm.download", "Download", "Download songs and albums from those results with yt-dlp, into your music folder (Settings › YouTube Music Downloads).", "ytm.search"],
  ] },
  { name: "CDs", grants: [
    ["rip", "Rip CDs", "Rip audio CDs in the StormAmp app for Windows or Linux, looked up on MusicBrainz with their covers. Tick where they may rip to as well: one of these is needed."],
    ["rip.library", "Rip To Library", "Put what they rip into one of your Plex music folders (they choose which), named as Tidarr's downloads are.", "rip"],
    ["rip.folder", "Rip To Folder", "Keep what they rip in a folder of their choosing on their own PC. Formats other than FLAC are made by the server.", "rip"],
  ] },
  { name: "Samsung TVs", grants: [
    ["tvapp", "Samsung TV App", "Put StormAmp on their own Samsung TVs from the StormAmp app on their computer (Windows or Linux), signed with their own Samsung certificates, which stay on that computer. The server only hands out the TV app's files, and passes on an update asked for with their own API key."],
  ] },
  { name: "Playlists", grants: [
    ["backups", "Playlist Backups", "Their playlists saved each night as CSV and M3U files, in a folder of their own (Settings › Playlist Backups)."],
  ] },
  { name: "Home Apps", grants: [
    ["apikeys", "API Keys", "Make API keys so Home Assistant and other home apps can see and control their own players (Settings › API Keys). Turned off, their keys are locked for 30 days, then deleted; turned back on before then, they work again."],
  ] },
];
// (a person's API keys, under their permissions: how many, and if locked, when they're deleted)
function ppKeys(u) {
  const k = u.keys || {};
  if (!k.count) return "";
  const when = k.deleteAt ? new Date(k.deleteAt * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
  const n = `${k.count} API key${k.count === 1 ? "" : "s"}`;
  return `<div class="pp-keys small"><span class="${k.locked ? "bad" : "muted"}">${k.locked ? `${n}, locked: deleted on ${esc(when)}` : n}</span>` +
    ` <button type="button" class="danger-ghost" data-wipe="${esc(u.id)}">Delete Keys</button></div>`;
}
async function peopleDialog() {
  let d;
  try { d = await api("/api/people"); } catch (e) { return toast(e.message, 8000); }
  const box = (u, [g, label, tip, of]) => `<label class="pp-g${of ? " pp-sub" : ""}" data-of="${of || ""}" title="${esc(tip)}">` +
    `<input type="checkbox" data-u="${esc(u.id)}" data-g="${g}"${u.grants.includes(g) ? " checked" : ""}> ${label}</label>`;
  // Someone the library is shared with who has never opened StormAmp: what's ticked for them
  // waits until they sign in, and takes hold the moment they do.
  const person = (u) => `<div class="pp-person${u.signedIn === false ? " pp-waiting" : ""}"><div class="pp-name">${esc(u.name)}` +
    `${u.signedIn === false ? ` <span class="pp-tag muted small">Hasn't signed in yet</span>` : ""}</div><div class="pp-grid">` +
    PEOPLE_GROUPS.map((grp) => `<div class="pp-grp">${grp.name}</div><div class="pp-opts">${grp.grants.map((x) => box(u, x)).join("")}</div>`).join("") +
    `</div><div class="pp-keybox" data-u="${esc(u.id)}">${ppKeys(u)}</div></div>`;
  const warn = [d.libation ? "" : "Audible does nothing until the Libation helper is set up (Books › Audible).",
    d.tidarr ? "" : "Tidal's Search, Play and Download do nothing until Tidarr is connected (Services › Tidarr)."].filter(Boolean);
  const body = await dialog("People", `<div class="td-page pp-page">
    <p class="small">What the others who sign in to StormAmp can do, besides playing your library and their own playlists. You can always do everything.</p>
    <details class="pp-key"><summary class="small">What Each One Does</summary>
      ${PEOPLE_GROUPS.map((grp) => `<h4 class="pp-key-h">${grp.name}</h4><ul class="small muted">${grp.grants.map(([, l, t, of]) =>
        `<li><b>${l}:</b> ${esc(t)}${of ? ` <i>Needs ${esc(PEOPLE_GROUPS.flatMap((x) => x.grants).find((x) => x[0] === of)[1])}.</i>` : ""}</li>`).join("")}</ul>`).join("")}
      <p class="muted small">Your Tidal and YouTube Music playlists, setting up Audiobookshelf, Libation, Tidal, Tidarr, the sign-in window on the StormAmp PC, the backup folders, syncing your own playlists' copies and removing read-along text stay yours.</p>
    </details>
    ${warn.map((w) => `<p class="small bad">${esc(w)}</p>`).join("")}
    ${d.plexError ? `<p class="small bad">${esc(d.plexError)}</p>` : ""}
    ${d.people.length ? `<div class="pp-list">${d.people.map(person).join("")}</div>`
      : `<p class="muted">No one else yet. Share your library with someone in Plex and they show here, ready to be allowed things before they ever sign in.</p>`}
    <p class="pp-foot muted small">Everyone your Plex library is shared with is here, signed in or not.
      <button type="button" class="link-btn" id="ppAgain">Check Again</button></p></div>`,
  { ok: d.people.length ? "Save" : "", cancel: d.people.length ? "Cancel" : "Close", onOpen: (b) => {
    const sync = () => b.querySelectorAll(".pp-person").forEach((p) => {
      p.querySelectorAll(".pp-sub").forEach((l) => {
        const on = p.querySelector(`[data-g="${l.dataset.of}"]`).checked;
        l.classList.toggle("off", !on); l.querySelector("input").disabled = !on;
      });
    });
    b.addEventListener("change", sync); sync();
    // just shared with someone in Plex: ask plex.tv again rather than wait for the kept answer
    b.querySelector("#ppAgain").onclick = async (ev) => {
      ev.target.disabled = true;
      try { await api("/api/people/refresh", {}); $("#dlg")?.close(); keepBack(peopleDialog); }
      catch (e) { ev.target.disabled = false; toast(e.message, 8000); }
    };
    // Delete Keys: at once (not on Save), asked twice
    b.addEventListener("click", async (ev) => {
      const w = ev.target.closest("[data-wipe]"); if (!w) return;
      if (!w.dataset.sure) { w.dataset.sure = "1"; w.textContent = "Delete Them for Good?"; return; }
      w.disabled = true;
      try {
        const r = await api("/api/people/apikeys/wipe", { id: w.dataset.wipe });
        const u = r.people.find((x) => x.id === w.dataset.wipe);
        const boxEl = b.querySelector(`.pp-keybox[data-u="${CSS.escape(w.dataset.wipe)}"]`);
        if (boxEl) boxEl.innerHTML = u ? ppKeys(u) : "";
        toast("API keys deleted");
      } catch (e) { w.disabled = false; toast(e.message, 8000); }
    });
  } });
  if (!body) return;
  let n = 0;
  try {
    for (const u of d.people) {
      // (one greyed out is kept as it was: ticking its parent again brings it back)
      const want = [...body.querySelectorAll(`input[data-u="${CSS.escape(u.id)}"]:checked`)].map((c) => c.dataset.g).sort();
      if (want.join() === [...u.grants].sort().join()) continue;
      await api("/api/people", { id: u.id, grants: want });
      n++;
    }
    toast(n ? `Saved (${n === 1 ? "1 person" : `${n} people`})` : "Nothing changed");
  } catch (e) { toast(e.message, 9000); }
}

// The owner's Tidal downloader (tidarr.py): its address and API key
// the Tidarr page's sections, open or folded, kept on this device ("ppe.tdSecs" as the services' pages, "tidarr.<id>")
function tdrSecOpen(id, dflt = true) {
  try { const v = JSON.parse(localStorage.getItem(TD_SECS) || "{}")[`tidarr.${id}`]; return v == null ? dflt : !!v; } catch { return dflt; }
}
document.addEventListener("toggle", (ev) => {
  const d = ev.target;
  if (!d?.dataset?.tdrsec) return;
  try { const o = JSON.parse(localStorage.getItem(TD_SECS) || "{}"); o[`tidarr.${d.dataset.tdrsec}`] = d.open; localStorage.setItem(TD_SECS, JSON.stringify(o)); } catch {}
}, true);
// Services › Tidarr (the owner's page, 23 Dec 2026: before, a window from Settings). Drawn by tidalRender and
// tdRefresh when S.tdPid is TDR_PID. What's typed is never cleared or put back as it was saved when it won't do:
// the reason shows under the boxes and the text stays to be put right (the user's rule, the same day).
async function tidarrPage() {
  const page = $("#tdPage");
  clearInterval(tdPoll);                           // (no service's sync watched from here)
  if (!S.server) { S.tdPid = null; return tidalRender(); }
  let st;
  try { st = await api("/api/tidarr"); } catch (e) {
    if (S.tdPid === TDR_PID) page.innerHTML = `${tdSvcTabs()}<p class="bad">${esc(e.message)}</p><p><button id="tdRetry">Try Again</button></p>`;
    return;
  }
  if (S.tdPid !== TDR_PID || !isSvc(S.app)) return;    // moved on meanwhile
  // (what's typed and not saved yet: kept, so the page drawn again for any reason - another tab and back - shows it
  // as it was typed. Let go once it's saved, or Tidarr is disconnected)
  const typed = S.tdrTyped || {};
  // (4 Dec 2026, tidied: three sections that fold away, each with one line saying what it's for and the longer
  // explanation folded under More; Disconnect apart at the end. atmosSection fills Dolby Atmos.)
  const sec = (id, title, html) => `<details class="td-sec tdr-sec" data-tdrsec="${id}" ${tdrSecOpen(id) ? "open" : ""}><summary><h3>${title}</h3></summary>${html}</details>`;
  const conn = st.ok ? `<p class="tdr-conn good">● Connected</p>`
    : st.error ? `<p class="notice bad">${esc(st.error)}</p>` : `<p class="tdr-conn muted">Not connected</p>`;
  page.innerHTML = `${tdSvcTabs()}<div class="td-page tdr-page tdr-own">
    ${sec("conn", "Connection", `${conn}
      <p class="small td-lead">Songs and albums you haven't got download through <a href="https://github.com/cstaelen/tidarr" target="_blank" rel="noopener">Tidarr</a> into your music folder, and play here once Plex has them.</p>
      <p class="small muted">Tidarr's usual port is 8484. Leave the port empty for an address that has none (like https://tidarr.example.com).</p>
      <div class="tdr-fields">
        <label for="dTdrUrl">Address</label>
        <div class="tdr-addr">${urlBox("dTdrUrl", typed.url ?? st.url, { placeholder: "192.168.1.20", label: "Tidarr's address", port: "8484" })}
          <button type="button" id="dTdrScan" class="ghost">Find On Network</button></div>
        <label for="dTdrKey">API Key</label>
        <input id="dTdrKey" type="password" autocomplete="off" spellcheck="false" value="${esc(typed.key || "")}" placeholder="${st.hasKey ? "Saved (paste a new one to change it)" : "In Tidarr: Settings"}">
      </div>
      <div id="dTdrFound" class="tdr-found" hidden></div>
      <p id="dTdrMsg" class="small tdr-msg" hidden></p>
      <p class="tdr-btns"><button type="button" id="dTdrSave" class="primary">Save</button>
        ${st.hasKey || st.url ? `<button type="button" id="dTdrForget" class="danger-ghost">Disconnect Tidarr</button>` : ""}</p>
      ${tdFold("More", `<p class="muted small">Set Tidarr's own Plex settings (PLEX_URL, PLEX_TOKEN, PLEX_LIBRARY) so Plex scans as soon as a download finishes; otherwise new songs appear at Plex's next scheduled scan.</p>
        <p class="muted small">Find On Network looks for Tidarr on its usual port, 8484, of each machine on this server's own home network, and lists only those that answer as Tidarr does.</p>`)}`)}
    ${st.hasKey ? `${sec("videos", "Music Videos", `<p class="small td-lead">Find videos on an artist's page or in a song's ⋮ menu. They're moved where your music videos go (Plex's music videos folder, or alongside the music) as they arrive.</p>
      <p class="tdr-btns"><button type="button" id="dTdrVideos" class="ghost">Music Videos…</button></p>`)}
    ${sec("atmos", "Dolby Atmos", `<p class="small td-lead">Releases Tidal has only in Dolby Atmos (when Tidarr's tiddl has <code>atmos_filter = "allow"</code>) can't be played by browsers or most phones, so StormAmp makes each a stereo FLAC as it arrives.</p>
      <label class="tdr-switch"><input type="checkbox" id="dTdrAtmos"> Make Dolby Atmos downloads stereo</label>
      <fieldset class="tdr-choice"><legend>Volume of the stereo copies</legend>
        <label><input type="radio" name="dTdrLoud" value="match"><span><b>As loud as stereo releases</b><small>About -9 LUFS. A limiter gently holds the few peaks that would go over.</small></span></label>
        <label><input type="radio" name="dTdrLoud" value="peak"><span><b>Louder, as far as the peaks allow</b><small>Nothing changed but the volume.</small></span></label>
        <label><input type="radio" name="dTdrLoud" value="off"><span><b>As they come</b><small>Quiet: Atmos is mixed far quieter than stereo.</small></span></label>
      </fieldset>
      ${tdFold("More", `<p class="muted small">Each album is measured as a whole and every song on it gets the same boost, so its quiet and loud songs keep their balance. The Atmos original goes to the Recycle Bin (on a network drive, which has none, or one whose Recycle Bin is off or too small, into a hidden .atmos-originals folder for 30 days), and Plex looks at the album again. Atmos songs already in your library are only converted by Convert Now.</p>`)}
      <div id="dTdrAtmosSt"></div>
      <p class="tdr-btns"><button type="button" id="dTdrAtmosRun" class="ghost">Convert Now</button></p>
      <div id="dTdrAtmosAsk" class="notice" hidden><p class="small">Every Dolby Atmos song in your music folder is made a stereo FLAC, and the Atmos file goes to the Recycle Bin (or, on a network drive or one whose Recycle Bin is off or too small, into .atmos-originals for 30 days). Plex takes each stereo copy as a new song: ratings, plays and playlist places of the Atmos ones don't carry over.</p>
        <p class="tdr-btns"><button type="button" id="dTdrAtmosGo" class="primary">Convert</button> <button type="button" id="dTdrAtmosNo" class="ghost">Not Now</button></p></div>`)}` : ""}</div>`;
  tdTabShown(page);
  const b = page.querySelector(".tdr-own");
  const urlIn = b.querySelector("#dTdrUrl"), keyIn = b.querySelector("#dTdrKey");
  const keep = () => { S.tdrTyped = { url: urlBoxRaw(urlIn), key: keyIn.value }; };
  b.querySelector(".tdr-fields").addEventListener("input", keep);
  b.querySelector(".tdr-fields").addEventListener("change", keep);
  const say = (msg, bad) => { const m = b.querySelector("#dTdrMsg"); m.hidden = !msg; m.textContent = msg || ""; m.classList.toggle("bad", !!bad); };
  const can = (on) => {                            // (the rest of the app, as it was with the window)
    S.server.tidarr = on;
    Object.assign(S.can || {}, { tidalSearch: on, tidalPlay: on, tidalDownload: on, tidalAtmos: on });
    if (S.pv?.kind === "ext") renderPv();
  };
  b.querySelector("#dTdrSave").onclick = async (ev) => {
    const url = urlBoxValue(urlIn);
    if (!url) { say("Type Tidarr's address, or use Find On Network.", true); return urlIn.focus(); }
    ev.target.disabled = true; say("Checking…");
    try {
      await api("/api/tidarr/setup", { url, key: keyIn.value.trim() });
      S.tdrTyped = null;
      can(true);
      toast("Connected to Tidarr ✓");
      if (b.isConnected) return tidarrPage();      // (drawn again: Music Videos and Dolby Atmos show once it has a key)
    } catch (e) { if (b.isConnected) say(e.message, true); }   // (the address and key stay as typed)
    ev.target.disabled = false;
  };
  for (const i of [urlIn, keyIn]) i.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); b.querySelector("#dTdrSave").click(); } });
  const f = b.querySelector("#dTdrForget");
  if (f) f.onclick = async () => {
    if (!f.dataset.sure) {                         // (asked twice, as Self-Hosted Services' Disconnect is)
      f.dataset.sure = "1"; f.textContent = "Click Again to Disconnect";
      setTimeout(() => { if (f.isConnected) { delete f.dataset.sure; f.textContent = "Disconnect Tidarr"; } }, 5000);
      return;
    }
    f.disabled = true;
    try {
      await api("/api/tidarr/forget", {});
      S.tdrTyped = null;
      can(false);
      toast("Tidarr disconnected");
      if (b.isConnected) return tidarrPage();
    } catch (e) { if (b.isConnected) say(e.message, true); f.disabled = false; }
  };
  // Find On Network (POST /api/tidarr/scan): the Tidarrs on this server's home network, one to pick
  const found = b.querySelector("#dTdrFound"), scan = b.querySelector("#dTdrScan");
  scan.onclick = async () => {
    scan.disabled = true;
    found.hidden = false;
    found.innerHTML = `<p class="tdr-now busy small">Looking for Tidarr on your network…</p>`;
    try {
      const r = await api("/api/tidarr/scan", {});
      if (!b.isConnected) return;
      const where = `${r.looked.join(", ")}, port ${r.ports.join(", ")}`;
      found.innerHTML = r.found.length
        ? `<p class="small">${r.found.length === 1 ? "Found one Tidarr" : `Found ${r.found.length} Tidarrs`} (looked on ${esc(where)}):</p>
          <ul class="tdr-pick">${r.found.map((x) => `<li><span><b>${esc(x.url.replace(URL_SCHEME, ""))}</b>
            <span class="muted small">${x.saved ? "the one saved now" : x.auth ? "has a password set" : "no password set"}</span></span>
            <button type="button" class="ghost" data-tdr-use="${esc(x.url)}">Use This</button></li>`).join("")}</ul>`
        : `<p class="small bad">No Tidarr answered on ${esc(where)}. Type its address instead.</p>`;
    } catch (e) { if (b.isConnected) found.innerHTML = `<p class="small bad">${esc(e.message)}</p>`; }
    scan.disabled = false;
  };
  found.onclick = (ev) => {
    const use = ev.target.closest("[data-tdr-use]");
    if (!use) return;
    urlBoxSet(urlIn, use.dataset.tdrUse);
    keep();
    found.hidden = true;
    say(st.hasKey && urlBoxValue(urlIn).toLowerCase() !== (st.url || "").toLowerCase()
      ? "Paste Tidarr's API key too (a new address isn't sent the saved one), then Save." : "Now paste Tidarr's API key (in Tidarr: Settings), then Save.");
    keyIn.focus();
  };
  const v = b.querySelector("#dTdrVideos");
  if (v) v.onclick = () => MVDL.settings();
  if (b.querySelector("#dTdrAtmos")) atmosSection(b);
}
// (Settings' Tidarr row, and anything else that used to open the window: Services › Tidarr)
async function tidarrDialog() {
  if (!S.server) return;
  if (!isSvc(S.app)) await setApp(lastSvc(), true);
  if (isSvc(S.app)) openTidalSongs(TDR_PID);
}

// Settings › Tidarr › Dolby Atmos (atmosconv.py): the switch, what's been made stereo, and
// Convert Now (the whole music folder: Atmos songs from before too, which Plex then has as new songs)
function atmosSection(b) {
  const box = b.querySelector("#dTdrAtmos"), st = b.querySelector("#dTdrAtmosSt"), run = b.querySelector("#dTdrAtmosRun");
  let timer = null;
  // a converted song from its path: "...\Artist\[2026] Album\01. Title.flac"
  const song = (p) => {
    const bits = String(p || "").split(/[\\/]/);
    return { title: (bits.at(-1) || "").replace(/\.[^.]+$/, "").replace(/^\d+[\s.\-_]+/, ""),
      album: (bits.at(-2) || "").replace(/^\[\d{4}\]\s*/, ""), artist: bits.at(-3) || "" };
  };
  const when = (t) => { const d = new Date(t * 1000), today = new Date();
    return d.toDateString() === today.toDateString() ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
      : d.toLocaleDateString([], { day: "numeric", month: "short" }); };
  const row = (p, right, sub2 = "") => { const x = song(p);
    return `<li><div class="meta"><div class="tdr-t">${esc(x.title)}</div><div class="muted small">${esc([x.artist, x.album].filter(Boolean).join(" · "))}</div>` +
      `${sub2}</div><div class="tdr-r small">${right}</div></li>`; };
  const paint = (s) => {
    box.checked = s.on;
    for (const r of b.querySelectorAll("input[name=dTdrLoud]")) { r.checked = r.value === (s.loud || "match"); r.disabled = !s.on; }
    const notes = [];
    if (!s.ffmpeg) notes.push(`<p class="notice bad small">ffmpeg isn't installed on this PC, so nothing can be converted.</p>`);
    if (s.problem) notes.push(`<p class="notice bad small">${sayHtml(s.problem)}</p>`);
    const now = s.busy ? `Converting ${esc(song(s.busy).title || s.busy)}…` : s.run.running ? "Looking through the music folder…"
      : s.run.error ? `Convert Now failed: ${sayHtml(s.run.error)}`
      : s.run.result ? `Last Convert Now: ${plural(s.run.result.done, "song")} made stereo${s.run.result.failed ? `, ${s.run.result.failed} couldn't be` : ""}${s.run.result.waiting ? `, ${s.run.result.waiting} still downloading` : ""}.` : "";
    if (now) notes.push(`<p class="tdr-now small${s.busy || s.run.running ? " busy" : ""}">${now}</p>`);
    // (each list folds away, kept per device: what's been made stereo starts folded, what couldn't be starts open)
    const list = (id, title, n, rows, open) => `<details class="tdr-fold" data-tdrsec="${id}" ${tdrSecOpen(id, open) ? "open" : ""}>` +
      `<summary class="tdr-listhead"><h4>${title}</h4><span class="tdr-count">${n}</span></summary><ul class="tdr-list">${rows}</ul></details>`;
    if (s.done.length) notes.push(list("done", "Made Stereo Lately", s.done.length, s.done.map((x) =>
      row(x.to, `${x.gain ? `<span class="tdr-gain" title="Raised by ${x.gain} dB">+${Math.round(x.gain)} dB</span>` : ""}<span class="muted">${esc(when(x.at))}</span>`)).join(""), false));
    // Atmos originals kept in .atmos-originals (a drive with no Recycle Bin, any Linux server): Put Back
    if (s.kept?.length) notes.push(list("kept", "Atmos Originals Kept", s.kept.length, s.kept.map((x) =>
      row(x.from, `<span class="muted">until ${esc(when(x.until))}</span> <button type="button" class="ghost small" data-atmosback="${esc(x.path)}" title="Puts the Dolby Atmos original back in the album. The stereo copy is kept for ${s.keepDays} days, then deleted">Put Back</button>`)).join(""), false));
    if (s.failed.length) notes.push(list("failed", "Couldn't Be Converted", s.failed.length, s.failed.map((x) =>
      row(x.path, `<span class="tdr-bad">Left as it is</span>`, `<div class="tdr-why small">${esc(x.error)}</div>`)).join(""), true));
    if (!s.done.length && !s.failed.length && !now) notes.push(`<p class="muted small">None made stereo yet. Atmos songs already in your library wait for Convert Now.</p>`);
    st.innerHTML = notes.join("");
    run.disabled = !!(s.run.running || s.busy || !s.ffmpeg);
    clearTimeout(timer);
    if ((s.run.running || s.busy) && b.isConnected) timer = setTimeout(load, 2000);
  };
  const load = async () => { try { paint(await api("/api/tidarr/atmos")); } catch (e) { st.textContent = e.message; } };
  box.onchange = async () => { try { paint(await api("/api/tidarr/atmos", { on: box.checked })); } catch (e) { toast(e.message, 8000); } };
  for (const r of b.querySelectorAll("input[name=dTdrLoud]"))
    r.onchange = async () => { try { paint(await api("/api/tidarr/atmos", { loud: r.value })); } catch (e) { toast(e.message, 8000); } };
  st.onclick = async (ev) => {
    const btn = ev.target.closest("[data-atmosback]");
    if (!btn) return;
    btn.disabled = true;
    try { paint(await api("/api/tidarr/atmos/putback", { held: btn.dataset.atmosback })); toast("The Atmos original is back. Convert Now would make it stereo again.", 6000); }
    catch (e) { btn.disabled = false; toast(e.message, 8000); }
  };
  const ask = b.querySelector("#dTdrAtmosAsk");
  run.onclick = () => { ask.hidden = false; };                 // (asked first, here: a dialog would close this one)
  b.querySelector("#dTdrAtmosNo").onclick = () => { ask.hidden = true; };
  b.querySelector("#dTdrAtmosGo").onclick = async () => {
    ask.hidden = true;
    try { paint(await api("/api/tidarr/atmos/run", {})); } catch (e) { toast(e.message, 8000); }
  };
  const again = () => { if (box.isConnected) load(); else document.removeEventListener("ppe-folders", again); };
  document.addEventListener("ppe-folders", again);             // (Folders saved: can it see the folder now?)
  load();
}

// Downloading from an "On Tidal" playlist: songs not in the library get ⬇ (the song, or its
// album); the header, Download missing. Each row shows how Tidarr is getting on, and the view
// is read again until Plex has the new songs (they then play like the rest).
S.tdr = {};               // what Tidarr's queue says of each song or album asked for: Tidal id -> state
let tdrTimer = null;
// (downloading: the owner, or those allowed in Settings › People; S.can says, with Tidarr connected)
const tdrInTidal = () => S.pv?.kind === "ext" && S.pv.svc === "tidal";
const tdrOn = () => !!(S.can?.tidalDownload && tdrInTidal()) && !noServer();   // (offline: Tidarr's out of reach)
const tdrState = (t) => S.tdr[t.ext] || (t.albumId && S.tdr[t.albumId]) || null;
const TDR_TEXT = { queued: "queued in Tidarr", downloading: "downloading…", processing: "Tidarr is filing it…",
  finished: "downloaded: waiting for Plex", error: "download failed (⬇ to try again)" };
// not in the library, and not on its way already (asked for alone or with its album)
const tdrMissing = () => S.pv.tracks.filter((t) => t.extOnly && !t.unavailable && !tdrNoGet(t) && (!tdrState(t) || tdrState(t) === "error"));
// Dolby Atmos: an "Atmos edition" (Atmos only) Tidarr gets only if its tiddl allows Atmos
// (atmos_filter "allow" or "only": S.atmos.tidarr), and StormAmp then makes it stereo (atmosconv.py,
// S.atmos.stereo); its player can't play one either way. A song or album that has Atmos as well as
// stereo is tagged too.
const tdrAtmosGets = () => S.atmos?.tidarr === "allow" || S.atmos?.tidarr === "only";
// Downloading an Atmos-only edition is a permission of its own (4 Dec 2026, app.py tidal.atmos: the owner always has
// it; the server refuses it too, _atmos_refused). One with stereo as well downloads in stereo, for anyone.
const tdrAtmosBarred = (t) => !S.can?.tidalAtmos && !!t.atmos;
const tdrNoGet = (t) => (!!t.atmos && !tdrAtmosGets()) || tdrAtmosBarred(t);   // (Atmos only, and Tidarr won't get it; or not allowed)
function atmosNote(t) {
  if (tdrAtmosBarred(t) && !(t.atmos && !tdrAtmosGets()))
    return "Dolby Atmos only: the owner hasn't let you download Dolby Atmos. Look for the stereo edition";
  if (!t.atmos) return S.atmos?.tidarr === "allow" || S.atmos?.tidarr === "only"
    ? "Also in Dolby Atmos: Tidarr may get the Atmos version" + (S.atmos?.stereo ? ", which StormAmp then makes stereo" : "")
    : "Also in Dolby Atmos (Tidarr gets the stereo version)";
  return tdrAtmosGets()
    ? "Dolby Atmos only: Tidarr gets it as Atmos" + (S.atmos?.stereo ? ", and StormAmp makes it a stereo FLAC" : ", which browsers and most phones can't play") + ". Tidal's own player here can't play it."
    : "Dolby Atmos only: Tidarr can't download or play it (its tiddl allows stereo only). Look for the stereo edition";
}
const tdrAtmos = (t) => t.atmos || t.hasAtmos
  ? ` <span class="tdr-st s-atmos${t.atmos ? " only" : ""}" title="${esc(atmosNote(t))}">${t.atmos ? "Dolby Atmos only" : "Dolby Atmos"}</span>` : "";
function tdrNote(t) {
  const st = tdrOn() && tdrState(t);
  return (st ? ` <span class="tdr-st s-${esc(st)}">${esc(TDR_TEXT[st] || st)}</span>` : "") + tdrAtmos(t);
}
const tdrBtn = (t) => tdrOn() && !t.unavailable && !tdrNoGet(t)
  ? `<button type="button" class="tdr-dl ghost" title="Download with Tidarr" aria-label="Download with Tidarr">⬇</button>` : "";
function tdrHead() {
  const n = tdrOn() ? tdrMissing().length : 0;
  return (n ? ` <button type="button" id="pvTidarr" class="link-btn">⬇ Download Missing (${n.toLocaleString()})</button>` : "") +
    (tdrPlays() ? `<span class="muted"> · </span><button type="button" id="pvSrc" class="link-btn" title="Where its songs play from">` +
      `▶ ${tdrSrc() === "tidal" ? "All from Tidal" : "Your Library First"} ▾</button>` : "");
}

// A Tidal playlist plays either the library's copies where it has them (Tidal's for the rest)
// or every song from Tidal, through Tidarr's player; the choice is kept (this browser only).
// A song's ⋮ plays the other version of it.
const tdrPlays = () => tdrInTidal() && tdrStreams() && !noServer();
function tdrSrc() { try { return localStorage.getItem("ppe.tdrSrc") === "tidal" ? "tidal" : "plex"; } catch { return "plex"; } }
// what plays for a row of the open Tidal playlist: the library's track, or Tidal's version
function pvSong(t, forceTidal) {
  if (!tdrPlays()) return t;
  const id = t.extOnly ? t.ext : t.svcId;
  if (!/^\d+$/.test(id || "") || t.unavailable || t.atmos || t.svcAtmos) return t;
  if (!t.extOnly && !forceTidal && tdrSrc() !== "tidal") return t;
  return { ratingKey: "tidal-" + id, tidal: id, title: t.title, artist: t.artist, album: t.album, duration: t.duration,
    image: null, albumId: (t.extOnly ? t.albumId : t.svcAlbumId) || null, artistId: null,
    fallback: t.extOnly ? null : t };              // (played instead if Tidal can't: player.js)
}
const pvSongPlayable = (t) => tdrPlays() && /^\d+$/.test((t.extOnly ? t.ext : t.svcId) || "") && !t.unavailable && !t.atmos && !t.svcAtmos;   // (Tidal's ids are numbers)
$("#pvExt").addEventListener("click", (ev) => {
  const b = ev.target.closest("#pvSrc"); if (!b) return;
  const pick = (v) => () => { try { localStorage.setItem("ppe.tdrSrc", v); } catch {} renderPv(); };
  popMenu(b, [
    [`${tdrSrc() === "plex" ? "✓ " : ""}Your library first (Tidal for the rest)`, pick("plex")],
    [`${tdrSrc() === "tidal" ? "✓ " : ""}All from Tidal`, pick("tidal")],
  ]);
});

// `after`: what to redraw once asked (else the open playlist)
// One downloaded before (the same song, alone or on its album: the server keeps what's come, 2026-11-16)
// is left out; asked first whether to download it again
async function tdrDownload(items, what, after, again = false) {
  const v = S.pv;
  try {
    const r = await api("/api/tidarr/download", { items, ...(again ? { again: true } : {}) });
    for (const [id, st] of Object.entries(r.states)) if (st) S.tdr[id] = st;
    const reps = r.repeats || [];
    if (reps.length && !r.queued && !r.already) {
      const one = reps.length === 1 && items.length === 1, when = (x) => x.at ? new Date(x.at * 1000).toLocaleDateString() : "before";
      const said = one ? `${esc(what)} was downloaded ${reps[0].at ? "on " + when(reps[0]) : "before"}${reps[0].kind === "track" && reps[0].as === "album" ? ", on its album" : ""}.`
        : `${reps.length === items.length ? (reps.length === 1 ? "It" : "All of these") : `${reps.length} of these`} ${reps.length === 1 ? "was" : "were"} downloaded before.`;
      // (inLibrary: the server looked and the library has it; otherwise it was downloaded under an hour ago, or Tidal couldn't say)
      // (maybe: not matched in the library, but something of that name by that artist is there. Those were fetched again
      // unasked at every press till the audit of 4 Dec, and a second copy came of it)
      const there = reps.every((x) => x.inLibrary) ? "It's in your library."
        : reps.some((x) => x.maybe) ? "StormAmp can't match it in your library now, but something of that name by that artist is there: it may be yours under another name."
        : "It's in your library, or will be once Plex has found it.";
      const ok = await dialog("Already Downloaded", `<p>${said} ${there}</p>` +
        `<p class="muted small">Download it again only if it's missing or something went wrong with it.</p>`, { ok: "Download Again", cancel: "Don't" });
      if (ok) return tdrDownload(reps.map((x) => items.find((i) => String(i.id) === String(x.id))).filter(Boolean), what, after, true);
      return;
    }
    const refetched = r.again?.length ? (items.length === 1 ? " (it wasn't in your library any more)" : ` (${r.again.length} downloaded before but not in your library any more)`) : "";
    const left = refetched + (reps.length ? ` (${reps.length} downloaded before: left out)` : "") +
      (r.atmos?.length ? ` (${r.atmos.length} in Dolby Atmos left out: the owner hasn't let you download Atmos)` : "");
    toast(r.queued ? `${what} queued in Tidarr${r.already ? ` (${r.already} already there)` : ""}${left}` : `Already in Tidarr's queue${left}`);
    if (after) after();
    else if (S.pv === v) { v.tdrSince = Date.now(); renderPv(); tdrWatch(); }
  } catch (e) { toast("Tidarr: " + e.message, 8000); }
}
function tdrMenu(btn, t) {
  popMenu(btn, [
    ["Download This Song", () => tdrDownload([{ kind: "track", id: t.ext }], `“${t.title}”`)],
    t.albumId && [`Download the Album “${t.album}”`, () => tdrDownload([{ kind: "album", id: t.albumId }], `The album “${t.album}”`)],
  ]);
}
async function tdrAll() {
  const miss = tdrMissing();
  const albums = [...new Set(miss.map((t) => t.albumId).filter(Boolean))];
  const coming = S.pv.tracks.filter((t) => t.extOnly && tdrState(t) && tdrState(t) !== "error").length;
  const body = await dialog("Download Missing Songs", `<div class="td-page">
    <p>${plural(miss.length, "song")} in “${esc(S.pv.title)}” ${miss.length === 1 ? "isn't" : "aren't"} in your library${coming ? ` (besides ${coming} already on the way)` : ""}. Download with Tidarr:</p>
    <label class="td-cand"><input type="radio" name="dTdrWhat" value="track" checked><span class="td-main"><span class="td-t">Just the songs</span></span></label>
    ${albums.length ? `<label class="td-cand"><input type="radio" name="dTdrWhat" value="album"><span class="td-main"><span class="td-t">Their whole albums</span>
      <span class="muted small">${plural(albums.length, "album")}</span></span></label>` : ""}
    <p class="muted small">Tidarr saves them to your music folder; they play here once Plex has them.</p></div>`, { ok: "Download" });
  if (!body) return;
  if (body.querySelector("input[name=dTdrWhat]:checked").value === "album") {
    const loose = miss.filter((t) => !t.albumId).map((t) => ({ kind: "track", id: t.ext }));
    return tdrDownload([...albums.map((id) => ({ kind: "album", id })), ...loose], plural(albums.length, "album"));
  }
  tdrDownload(miss.map((t) => ({ kind: "track", id: t.ext })), plural(miss.length, "song"));
}

// on opening an On Tidal playlist: how its songs stand in Tidarr (from before, too)
function tdrStart() {
  if (!tdrOn()) return;
  S.pv.tdrSince = Date.now();
  tdrTick();
}
function tdrWatch() { clearTimeout(tdrTimer); tdrTimer = setTimeout(tdrTick, 5000); }
async function tdrTick() {
  const v = S.pv;
  if (!tdrOn()) return;
  const rows = () => v.tracks.filter((t) => t.extOnly);
  const ids = [...new Set(rows().flatMap((t) => [t.ext, t.albumId]).filter(Boolean))];
  if (!ids.length) return;
  try {
    const st = await api("/api/tidarr/states", { ids });
    if (S.pv !== v) return;
    let changed = false;
    for (const [id, s] of Object.entries(st)) {
      if ((S.tdr[id] || null) !== s) { changed = true; if (s) S.tdr[id] = s; else delete S.tdr[id]; }
    }
    // downloaded: read the playlist again (now and then) until Plex has them
    if (rows().some((t) => tdrState(t) === "finished") && Date.now() - (v.tdrRead || 0) > 20000) {
      v.tdrRead = Date.now();
      const d = await api(`/api/tidal/lists/${encodeURIComponent(v.extId)}`);
      if (S.pv !== v) return;
      v.tracks = d.tracks;
      changed = true;
    }
    if (changed) renderPv();
  } catch { return; }       // (Tidarr down: said when you next ask it for something)
  const going = rows().some((t) => ["queued", "downloading", "processing", "finished"].includes(tdrState(t)));
  if (going && S.pv === v && Date.now() - v.tdrSince < 60 * 60000) tdrWatch();
}
$("#pvExt").addEventListener("click", (ev) => { if (ev.target.closest("#pvTidarr")) tdrAll(); });

// Tidal in the library browser (owner, with Tidarr connected): below the library's search
// results, Tidal's artists, albums and songs, and from them Tidal artist and album pages (in
// the browser's own trail, so Back works). What the library hasn't got downloads with
// Tidarr; what it has plays from the library. Tidal lets other apps play only 30-second
// previews, so "▶ Tidal" opens Tidal's own player. Asked separately, so the library's
// results never wait for Tidal.
S.tdrFind = null;          // {q, d (the results), error}
S.tdrSeen = { tracks: {}, albums: {} };   // what's been shown, by Tidal id (for its buttons)
let tdrShown = [], tdrShownTimer = null;  // the ids on screen, to follow their downloads
const tdrFindOn = () => !!(S.can?.tidalSearch && !S.pickFor);
const tdrFindSlot = (q) => tdrFindOn() && q.length >= 2 ? `<div id="brTidal"></div>` : "";
const tdrOnPage = () => /^tdr/.test(S.br.stack[S.br.stack.length - 1].view);
async function tdrFind(q) {
  const el = $("#brTidal");
  if (!el) return;
  if (svcFolded("tidal")) { el.innerHTML = svcHead("tidal", "On Tidal"); return; }   // (folded: not searched, app.js)
  if (S.tdrFind?.q === q && S.tdrFind.d) return tdrFindRender();
  S.tdrFind = { q, d: null, error: null, at: S.status?.loadedAt };   // (at: the library as it was then)
  el.innerHTML = svcHead("tidal", "On Tidal") + `<p class="muted small">Searching Tidal…</p>`;
  try { S.tdrFind.d = await api("/api/tidarr/search?q=" + encodeURIComponent(q)); }
  catch (e) { S.tdrFind.error = e.message; }
  if (S.tdrFind?.q === q) tdrFindRender();
}
// search for this (the library's and Tidal's results), as if typed in the search box
function tdrSearchFor(q) {
  $("#brFilter").value = q;
  S.br.stack.length = 1;
  renderBrowse(0);
}

// (have: it's in the library now, so a finished download has nothing left to say: it said "waiting
// for Plex" for good, as Tidarr keeps it as finished, 2026-11-16)
const tdrSt = (id, have) => S.tdr[id] && !(have && S.tdr[id] === "finished") ? ` <span class="tdr-st s-${esc(S.tdr[id])}">${esc(TDR_TEXT[S.tdr[id]] || S.tdr[id])}</span>` : "";
// ▶ a preview in Tidal's own player, docked in the corner (tdrEmbed)
const tdrPlay = (kind, id, title, label = "▶ Preview", cls = "link-btn tdr-play") => `<button class="${cls}" data-tdr-embed="${kind}" ` +
  `data-id="${esc(id)}" data-title="${esc(title)}" title="Play Tidal's 30-second preview">${label}</button>`;
const tdrListen = (kind, id, label = "▶ Tidal", cls = "find-link tdr-play") => `<a class="${cls}" href="https://listen.tidal.com/${kind}/${encodeURIComponent(id)}" ` +
  `target="_blank" rel="noopener" title="Play in Tidal's own player">${label}</a>`;
// Whole songs play in StormAmp's player through Tidarr's own player (player.js isTidal), and
// in the Android app's from the version that can (app-tidal); in an older one, Tidal's preview.
const tdrStreams = () => !!S.can?.tidalPlay && (!document.documentElement.classList.contains("in-app")
  || document.documentElement.classList.contains("app-tidal"));
// a Tidal song as a queue track, or the library's copy if it has one
const tdrQueueTrack = (t, image) => t.lib || { ratingKey: "tidal-" + t.id, tidal: t.id, title: t.title, artist: t.artist,
  album: t.album, duration: t.duration, image: image || S.tdrSeen.albums[t.albumId]?.image || null,
  albumId: t.albumId || null, artistId: t.artistId || null };
// the ⋮ menu for a playing Tidal song (player.js playingMenu)
function tdrPlayingItems(t) {
  const who = t.artist.split(",")[0], go = (level) => { closeNowPlaying(); showInLibrary(level); };
  return [
    S.can?.tidalDownload && !tdrNoGet(t) && ["Download This Song", () => tdrDownload([{ kind: "track", id: t.tidal }], `“${t.title}”`, () => {})],
    S.can?.tidalDownload && t.albumId && !tdrNoGet(t) && [`Download the Album “${t.album}”`, () => tdrDownload([{ kind: "album", id: t.albumId }], `The album “${t.album}”`, () => {})],
    !S.offline && (t.fallback ? [addPlLabel([t.fallback]), () => addToPlaylist([t.fallback])]       // (yours: as any of yours)
      : tdrCanAddPl({ ...t, id: t.tidal }) && [addPlLabel(), () => tdrAddToPlaylist({ ...t, id: t.tidal })]),
    t.albumId && ["Go to the Album", () => go({ view: "tdrAlbum", key: t.albumId, label: t.album })],
    t.artistId && [`Go to ${who}`, () => go({ view: "tdrArtist", key: t.artistId, label: who })],
    folItem({ name: who, tidal: t.artistId }),
    partyItem(t),
    ["Open in Tidal ↗", () => window.open(`https://listen.tidal.com/track/${encodeURIComponent(t.tidal)}`, "_blank", "noopener")],
    t.fallback && infoItem(t.fallback, "Get Info (Your Library's Copy)"),
  ];
}
// On Tidal, not in your library: the same badge as the player bar's source tag (player.js
// srcTag), so a Tidal album, song, artist or page is never taken for one of your own. It goes
// on Tidal's page headers, the breadcrumb (app.js) and Tidal's rows where they sit among the
// library's (search results, a library artist's "On Tidal", Following) - not on every row of a
// page that already carries it in its header and breadcrumb (2026-11-17).
const tdrBadge = (have) => `<span class="src-tag tidal in-row" title="${have ? "On Tidal. You have this in your library too" : "On Tidal, not in your library"}">Tidal</span>`;
// Open your own copy of a Tidal album, song or artist: app.py marks each with "inLibrary", the
// ratingKey of the Plex album/artist it matched, and a song's "lib" is the library's own track.
// (Where only some of an album's songs are yours the album itself has no copy to open: each
// song you have has its own tick to its album instead.)
const tdrMine = (view, key, label, { cls = "ghost", focus = "", text = "Open In Library", title = "Open your library's own copy" } = {}) =>
  // (a ratingKey is a number: an older server answering a newer page says only yes/no, and
  // there's nothing to open then)
  !key || !/^\d+$/.test(String(key)) ? "" : `<button class="${cls} tdr-mine" data-tdr-inplex="${esc(view)}" data-key="${esc(key)}" data-label="${esc(label || "")}"` +
    `${focus ? ` data-focus="${esc(focus)}"` : ""} title="${esc(title)}">${text}</button>`;
// a song you have: the tick opens the library's copy on its own album
const tdrMineTick = (t) => tdrMine("album", t.lib?.albumKey, t.lib?.album, { cls: "link-btn tdr-have tick", focus: t.lib?.ratingKey,
  text: "✓", title: "In your library: open it there (play plays yours, the menu has Tidal's)" })
  || `<span class="tdr-have" title="In your library: ▶ plays yours (⋮ for Tidal's)">✓</span>`;
const tdrArt = (url, cls = "") => url ? `<img class="art ${cls}" src="${extImg("tidal", url)}" alt="" loading="lazy" decoding="async">` : `<span class="art ${cls}"></span>`;
const tdrType = (t) => t === "EP" ? "EP" : t && t !== "ALBUM" ? t[0] + t.slice(1).toLowerCase() : "";
function tdrTrackRow(t, sub, num, mark = true) {
  S.tdrSeen.tracks[t.id] = t;
  tdrShown.push(t.id, t.albumId);
  return `<li>${num != null ? `<span class="br-n">${num || ""}</span>` : ""}<div class="meta"><div>${t.lib ? mvTag(t.lib) : ""}${mark ? tdrBadge(!!t.lib) : ""}${esc(t.title)}${tdrSt(t.id, !!t.lib) || (t.albumId ? tdrSt(t.albumId, !!t.lib) : "")}${tdrAtmos(t)}</div>` +
    `${sub || t.explicit ? `<div class="muted small">${[sub, t.explicit && "Explicit"].filter(Boolean).join(" · ")}</div>` : ""}</div>` +
    `<span class="muted small">${fmtDur(t.duration)}</span>` +
    (t.lib ? tdrMineTick(t) : "") +
    // (data-alt: Tidal's version of one you have, so the row shows as playing either way)
    (t.lib || (tdrStreams() && !t.atmos) ? playBtn(t.lib ? t.lib.ratingKey : "tidal-" + t.id)
      .replace("<button ", `<button data-tdr-row="${esc(t.id)}" ${t.lib ? `data-alt="tidal-${esc(t.id)}" ` : ""}`)
      : tdrPlay("track", t.id, `${t.title} · ${t.artist}`, `▶<span class="hide-m"> Preview</span>`)) +
    // (+ Playlist and Download on the row itself, not only in ⋮: icons alone at phone width)
    (!S.pickFor && !S.offline && (t.lib ? true : tdrCanAddPl(t)) ? `<button class="ghost small" data-tdr-addpl="${esc(t.id)}" aria-label="Add to Playlist" title="${t.lib
      ? "Add your library's copy to a playlist" : "Add it to a playlist: it's downloaded with Tidarr first, waits on the playlist's page, and goes in once Plex has it"}">${ICON.plAdd}<span class="hide-m"> Playlist</span></button>` : "") +
    (S.can?.tidalDownload && !t.lib && !tdrNoGet(t) && /^\d+$/.test(String(t.id || "")) ? (() => {
      const st = S.tdr[t.id], busy = st && st !== "finished" && st !== "error", word = st === "finished" ? "Downloaded" : busy ? "Downloading" : st === "error" ? "Try Again" : "Download";
      return `<button class="ghost small" data-tdr-dl="${esc(t.id)}" ${busy || st === "finished" ? "disabled" : ""} aria-label="${word}" title="Download it with Tidarr, into your music folder">` +
        `<span class="hide-m">${word}</span><span class="show-m">${st === "finished" ? "✓" : busy ? "…" : st === "error" ? "↻" : "⬇"}</span></button>`; })() : "") +
    `<button class="ghost more" data-tdr-track="${esc(t.id)}" title="More" aria-label="More options">⋮</button></li>`;
}
// what can play of a Tidal song: Tidal's version (through Tidarr), unless it's Atmos only
const tdrCanStream = (t) => tdrStreams() && !t.atmos && /^\d+$/.test(t.id || "");   // (Tidal's ids are numbers)
// Tidal's version of a song as a queue track, with the library's copy (if any) to fall back on
const tdrTidalTrack = (t, image) => ({ ...tdrQueueTrack({ ...t, lib: null }, image), fallback: t.lib || null });
// the ⋮ menu of a Tidal song in the browser (search, artist and album pages)
// A Tidal song you haven't got, into a Plex playlist (2026-11-28, tidalwait.py): Plex can only hold its own
// library's songs, so it's downloaded with Tidarr and waits beside the playlist ("Waiting for Download" on its
// page), going in at the end once Plex has it. The syncs only ever see it once it's a Plex song like any other.
const tdrCanAddPl = (t) => !!S.can?.tidalDownload && !S.offline && /^\d+$/.test(String(t?.id || "")) && !tdrNoGet(t);
// (2026-12-04) the same tick list as any song's Add to Playlist (app.js addChecks), with Plex's playlists in it
async function tdrAddToPlaylist(t) {
  if (S.offline) return toast("Adding a Tidal song needs a connection: it's downloaded first");
  if (!(S.playlists || []).some((p) => !p.smart && !p.readOnly)) return toast("You have no playlists to add it to yet");
  await addChecks([], { title: t.title, svc: "Tidal", song: t, download: tdrDlAnyway,
    add: (pid) => api(`/api/playlists/${pid}/tidal`, { id: String(t.id), end: true }) });
}
// A whole Tidal album into a playlist (2026-12-08, the owner's ask: "same function as download and add a song
// ... but for albums"). One the library has all of is just its songs, as a library album's Add to Playlist. Else
// the same tick list, each song through the same call as one song's, in the album's order (app.js svcAlbumAdd).
const tdrAlbumCanAddPl = (d) => !S.pickFor && !S.offline && !!d?.items?.length &&
  (d.items.every((t) => t.lib) || d.items.some((t) => t.lib || tdrCanAddPl(t)));
async function tdrAlbumAddToPlaylist(d) {
  if (S.offline) return toast("Adding a Tidal album needs a connection: its songs are downloaded first");
  const items = d.items.filter((t) => t.lib || tdrCanAddPl(t));
  if (!items.length) return toast(`None of “${d.title}” can be added: Tidarr can't download it`);
  const skip = d.items.length - items.length;
  if (items.every((t) => t.lib)) {
    if (skip) toast(`${plural(skip, "song")} of “${d.title}” can't be downloaded, so ${skip === 1 ? "it's" : "they're"} left out`, 6000);
    return addToPlaylist(items.map((t) => t.lib));
  }
  await svcAlbumAdd(d, { svc: "Tidal", items, skip, waitKey: (t) => `t:${t.id}`, download: tdrDlAnyway,
    post: (pid, t, where) => api(`/api/playlists/${pid}/tidal`, { id: String(t.id), ...where }) });
}
// (songs already in the playlist as your library's copy: downloaded from Tidal anyway when asked, app.js waitAll)
const tdrDlAnyway = (ts) => ts.length && tdrDownload(ts.map((t) => ({ kind: "track", id: String(t.id) })),
  ts.length === 1 ? `“${ts[0].title}”` : plural(ts.length, "song"), () => {});
// A Tidal artist into a playlist (2026-12-08, the owner's ask): the releases of the kinds ticked (Atmos editions
// left out), every song on them in the order their page lists them, each once (app.js releasesSongs), then as an
// album's: the library's straight in, the rest downloaded with Tidarr and waiting (svcAlbumAdd).
const tdrArtistCanAddPl = () => !S.pickFor && !S.offline && (!!S.can?.tidalDownload || !!S.can?.tidal);
async function tdrArtistAddPl(id, name) {
  if (S.offline) return toast("Adding from Tidal needs a connection");
  let d;
  try { d = await brGet(`/api/tidarr/artist?id=${id}`); } catch (e) { return toast(e.message, 6000); }
  name = name || d.name || "them";
  const kinds = [["albums", "Albums", (a) => a.type === "ALBUM" || !a.type, true], ["eps", "EPs & Singles", (a) => a.type === "EP" || a.type === "SINGLE", false],
    ["other", "Other Releases", (a) => a.type && !["ALBUM", "EP", "SINGLE"].includes(a.type), false]];
  const stereo = (d.albums || []).filter((a) => !a.atmos);
  if (!stereo.length) return toast(`Tidal has no releases by ${name} to add`);
  const body = await dialog(`Add ${name} to a Playlist`, `<div class="td-page"><p class="muted small">Every song on the releases you tick, ` +
    `in the order their Tidal page lists them, each once. The ones you have go straight in; the rest are ${S.can?.tidalDownload ? "downloaded with Tidarr first" : "left out (you can't download from Tidal)"}. ` +
    `Dolby Atmos editions are left out. You choose the playlists next.</p>` +
    kinds.map(([k, label, f, on]) => { const n = stereo.filter(f).length; return n ? `<label class="td-cand"><input type="checkbox" name="tapWhat" value="${k}" ${on ? "checked" : ""}>` +
      `<span class="td-main"><span class="td-t">${label}</span><span class="muted small">${plural(n, "release")}</span></span></label>` : ""; }).join("") + `</div>`, { ok: "Next" });
  if (!body) return;
  const picked = new Set([...body.querySelectorAll("input[name=tapWhat]:checked")].map((x) => x.value));
  const rels = stereo.filter((a) => kinds.some(([k, , f]) => picked.has(k) && f(a)));
  if (!rels.length) return toast("Tick at least one kind of release");
  toast(`Getting ${plural(rels.length, "release")} from Tidal…`, 120000);
  const { songs, bad } = await releasesSongs(rels, async (a) => (await brGet(`/api/tidarr/album?id=${a.id}`)).items || []);
  $("#toast").hidden = true;
  if (bad.length) toast(`Couldn't get ${apcAnd(bad.map((t) => `“${t}”`))} from Tidal: left out`, 8000);
  const items = songs.filter((t) => t.lib || tdrCanAddPl(t));
  if (!items.length) return toast(`None of ${name}'s songs can be added`);
  const skip = songs.length - items.length;
  if (items.every((t) => t.lib)) {
    if (skip) toast(`${plural(skip, "song")} can't be downloaded, so ${skip === 1 ? "it's" : "they're"} left out`, 6000);
    return addToPlaylist(items.map((t) => t.lib));
  }
  await svcAlbumAdd({ title: name }, { svc: "Tidal", items, skip, order: "the order of their releases", waitKey: (t) => `t:${t.id}`, download: tdrDlAnyway,
    post: (pid, t, where) => api(`/api/playlists/${pid}/tidal`, { id: String(t.id), ...where }) });
}
// An album row's songs, opened in the list under it (2026-12-08, the owner's ask: YouTube Music's albums opened in
// place and Tidal's only on a page of their own; now both do both). The row itself still opens its page. Which
// are open is kept while StormAmp's open, so a list drawn again (a download's state, say) keeps them open.
const tdrOpenAl = new Set();
const tdrAlbumSongs = (id) => {
  let d = S.br.cache.get(`/api/tidarr/album?id=${id}`);
  // (an answer without its songs isn't kept: said, and asked again next time it's opened)
  if (d && !Array.isArray(d.items)) { S.br.cache.delete(`/api/tidarr/album?id=${id}`); tdrOpenAl.delete(id);
    return `<ul class="results tdr-inal" data-tdr-inalbum="${esc(id)}"><li class="muted small">Tidal didn't send its songs. Tap it to try again.</li></ul>`; }
  if (!d) { setTimeout(() => tdrLoadSongs(id), 0); return `<ul class="results tdr-inal" data-tdr-inalbum="${esc(id)}"><li class="muted small">Getting its songs…</li></ul>`; }
  const discs = new Set(d.items.map((t) => t.disc)).size > 1;
  let lastDisc = null;
  return `<ul class="results tdr-inal" data-tdr-inalbum="${esc(id)}">` + d.items.map((t) => {
    const disc = discs && t.disc !== lastDisc ? `<li class="br-disc">Disc ${t.disc}</li>` : "";
    lastDisc = t.disc;
    return disc + tdrTrackRow(t, t.artist !== d.artist ? songLinks(t, { tidal: true, album: false }) : "", t.number, false);
  }).join("") + `</ul>`;
};
const tdrLoading = new Set();
async function tdrLoadSongs(id) {
  if (tdrLoading.has(id)) return;
  tdrLoading.add(id);
  let err = null;
  try { await brGet(`/api/tidarr/album?id=${id}`); } catch (e) { err = e.message; }
  tdrLoading.delete(id);
  for (const ul of document.querySelectorAll(`[data-tdr-inalbum="${CSS.escape(id)}"]`))
    ul.outerHTML = err ? `<ul class="results tdr-inal" data-tdr-inalbum="${esc(id)}"><li class="muted small">${esc(err)}</li></ul>` : tdrAlbumSongs(id);
}
function tdrToggleSongs(id) {
  const on = !tdrOpenAl.has(id);
  on ? tdrOpenAl.add(id) : tdrOpenAl.delete(id);
  for (const row of document.querySelectorAll(`.br-row[data-tdr-expand="${CSS.escape(id)}"]`)) {
    row.nextElementSibling?.matches?.("[data-tdr-inalbum]") && row.nextElementSibling.remove();
    if (on) row.insertAdjacentHTML("afterend", tdrAlbumSongs(id));
    const c = row.querySelector(".chev"); if (c) c.textContent = on ? "▾" : "▸";
    row.setAttribute("aria-expanded", on);
    row.title = on ? "Hide its songs" : "Show its songs";
  }
}
// an album row's ⋮ (Tidal's search, artist pages, Following, a library artist's On Tidal)
function tdrAlbumMenu(btn, a, redraw) {
  const get = async () => { try { return await brGet(`/api/tidarr/album?id=${a.id}`); } catch (e) { toast(e.message, 6000); return null; } };
  const play = async (sh) => {
    const d = await get(); if (!d) return;
    const q = d.items.filter((x) => x.lib || tdrCanStream(x)).map((x) => tdrQueueTrack(x, d.image));
    if (!q.length) return toast(`Nothing of “${d.title}” can play here`);
    setShuffle(sh);
    playQueue(q, sh ? Math.floor(Math.random() * q.length) : 0, d.title);
  };
  const who = (a.artist || "").split(",")[0];
  popMenu(btn, [
    ["Go to Album Page", () => brGo({ view: "tdrAlbum", key: a.id, label: a.title })],
    [tdrOpenAl.has(a.id) ? "Hide Songs" : "Show Songs Here", () => tdrToggleSongs(a.id)],
    !S.offline && (tdrStreams() || a.inLibrary) && ["Play", () => play(false)],
    !S.offline && (tdrStreams() || a.inLibrary) && ["Shuffle", () => play(true)],
    !S.pickFor && !S.offline && (a.inLibrary || (S.can?.tidalDownload && !tdrNoGet(a))) &&
      ["Add to Playlist…", async () => { const d = await get(); if (d) tdrAlbumAddToPlaylist(d); }],
    S.can?.tidalDownload && !a.inLibrary && !tdrNoGet(a) && ["Download Album", () => tdrDownload([{ kind: "album", id: a.id }], `The album “${a.title}”`, redraw)],
    a.inLibrary && ["Open In Library", () => brGo({ view: "album", key: a.inLibrary, label: a.libTitle || a.title })],
    a.artistId && who && [`Go to ${who}`, () => brGo({ view: "tdrArtist", key: a.artistId, label: who })],
    folItem({ name: who, tidal: a.artistId }),
    ["Open in Tidal ↗", () => window.open(`https://listen.tidal.com/album/${encodeURIComponent(a.id)}`, "_blank", "noopener")],
  ]);
}
function tdrSongMenu(b, t, cur, redraw, playFrom) {
  const who = t.artist.split(",")[0];
  const one = t.lib || tdrCanStream(t) ? [tdrQueueTrack(t)] : null;
  popMenu(b, [
    t.lib && tdrCanStream(t) && ["Play Tidal's Version", () => playFrom(t, true)],
    one && qNextItem(() => playNext(one)),
    one && [qEndLabel(), () => addToQueue(one)],
    t.lib && [addPlLabel([t.lib]), () => addToPlaylist([t.lib])],
    !t.lib && tdrCanAddPl(t) && [addPlLabel(), () => tdrAddToPlaylist(t)],
    one && partyItem(one[0]),
    t.lib?.albumKey && ["Open In Your Library", () => brGo({ view: "album", key: t.lib.albumKey, label: t.lib.album, focus: t.lib.ratingKey })],
    t.lib && infoItem(t.lib, "Get Info (Your Library's Copy)"),
    S.can?.tidalDownload && !t.lib && !tdrNoGet(t) && ["Download This Song", () => tdrDownload([{ kind: "track", id: t.id }], `“${t.title}”`, redraw)],
    S.can?.tidalDownload && t.albumId && !tdrNoGet(t) && [`Download the Album “${t.album}”`, () => tdrDownload([{ kind: "album", id: t.albumId }], `The album “${t.album}”`, redraw)],
    t.albumId && cur.view !== "tdrAlbum" && ["Go to the Album", () => brGo({ view: "tdrAlbum", key: t.albumId, label: t.album })],
    t.artistId && cur.view !== "tdrArtist" && [`Go to ${who}`, () => brGo({ view: "tdrArtist", key: t.artistId, label: who })],
    folItem({ name: who, tidal: t.artistId }),
    ["Open in Tidal ↗", () => window.open(`https://listen.tidal.com/track/${encodeURIComponent(t.id)}`, "_blank", "noopener")],
  ]);
}
function tdrAlbumRow(a, sub, mark = true, extra = "") {
  S.tdrSeen.albums[a.id] = a;
  tdrShown.push(a.id);
  // (2026-12-08, the owner's ask: a tap shows its songs under it; its page is in its ⋮, Go to Album Page)
  return `<div class="br-row tdr-row" data-tdr-expand="${esc(a.id)}" aria-expanded="${tdrOpenAl.has(a.id)}" title="${tdrOpenAl.has(a.id) ? "Hide its songs" : "Show its songs"}" data-label="${esc(a.title)}">${tdrArt(a.image)}` +
    `<div class="meta"><div>${mark ? tdrBadge(!!a.inLibrary) : ""}${a.new ? `<span class="tdr-new" title="Out in the last year">New</span>` : ""}${esc(a.title)}${tdrSt(a.id, !!a.inLibrary)}${tdrAtmos(a)}</div><div class="muted small">${sub}</div></div>` +
    (a.inLibrary ? tdrMine("album", a.inLibrary, a.libTitle || a.title, { cls: "ghost small tdr-have", text: "✓ Open In Library", title: "You have this album: open your own copy" })
      : tdrNoGet(a) || !S.can?.tidalDownload ? "" : `<button class="ghost" data-tdr-album="${esc(a.id)}" title="Download it with Tidarr">⬇ ${tdrType(a.type) || "Album"}</button>`) +
    extra + `<button class="ghost more" data-tdr-almore="${esc(a.id)}" title="More" aria-label="More options">⋮</button>` +
    `<span class="chev">${tdrOpenAl.has(a.id) ? "▾" : "▸"}</span></div>` + (tdrOpenAl.has(a.id) ? tdrAlbumSongs(a.id) : "");
}
const tdrAlbumSub = (a, artist) => [artist && esc(a.artist), a.year && esc(a.year), a.tracks && plural(a.tracks, "track"),
  esc(tdrType(a.type)), a.explicit && "Explicit"].filter(Boolean).join(" · ");
const tdrArtistRow = (a) => `<div class="br-row" data-tdr-goartist="${esc(a.id)}" data-label="${esc(a.name)}">${tdrArt(a.image, "round")}` +
  `<div class="meta"><div>${tdrBadge(!!a.inLibrary)}${esc(a.name)}</div><div class="muted small">Artist on Tidal</div></div>` +
  tdrMine("artist", a.inLibrary, a.libTitle || a.name, { cls: "ghost small tdr-have", text: "✓ Open In Library", title: "You have them: open their page in your library" }) +
  // (16 Dec: a ⋮ for Follow Artist, for those who may follow)
  (folCan() ? `<button class="ghost more" data-tdr-armore="${esc(a.id)}" data-label="${esc(a.name)}" title="More" aria-label="More options">⋮</button>` : "") +
  `<span class="chev">›</span></div>`;

// Tidal's Dolby Atmos editions (its separate albums, and their songs, with no stereo under them) in a section of their
// own after the rest, wherever Tidal's results are listed (4 Dec). A release in stereo with Atmos as well isn't one:
// it stays in its usual place, with its Dolby Atmos tag.
const tdrSplitAtmos = (list) => [list.filter((x) => !x.atmos), list.filter((x) => x.atmos)];
const tdrAtmosSec = (albumRows, songRows = [], cls = "br-sec") => albumRows.length || songRows.length
  ? `<h4 class="${cls} tdr-atmos-sec">Dolby Atmos <span class="muted small">${albumRows.length + songRows.length}</span></h4>` +
    albumRows.join("") + (songRows.length ? `<ul class="results">${songRows.join("")}</ul>` : "") : "";

function tdrFindRender() {
  const el = $("#brTidal"), f = S.tdrFind;
  if (!el || !f) return;
  if (svcFolded("tidal")) { el.innerHTML = svcHead("tidal", "On Tidal"); return; }
  if (f.error) { el.innerHTML = svcHead("tidal", "On Tidal") + `<p class="muted small">${esc(f.error)}</p>`; return; }
  const { albums, tracks, artists = [] } = f.d;
  tdrShown = [];
  let h = svcHead("tidal", "On Tidal", S.can?.tidalDownload ? ` <span class="muted small">download with Tidarr</span>` : "");
  if (artists.length) h += `<h4 class="br-sec br-sub">Artists</h4>` + artists.map(tdrArtistRow).join("");
  const [al, alAtmos] = tdrSplitAtmos(albums), [tr, trAtmos] = tdrSplitAtmos(tracks);
  if (al.length) h += `<h4 class="br-sec br-sub">Albums</h4>` + al.map((a) => tdrAlbumRow(a, tdrAlbumSub(a, true))).join("");
  if (tr.length) h += `<h4 class="br-sec br-sub">Songs</h4><ul class="results">` +
    tr.map((t) => tdrTrackRow(t, songLinks(t, { tidal: true }))).join("") + `</ul>`;
  h += tdrAtmosSec(alAtmos.map((a) => tdrAlbumRow(a, tdrAlbumSub(a, true))),
    trAtmos.map((t) => tdrTrackRow(t, songLinks(t, { tidal: true }))), "br-sec br-sub");
  if (!albums.length && !tracks.length && !artists.length) h += `<p class="muted small">Tidal has nothing for “${esc(f.q)}”.</p>`;
  el.innerHTML = h;
  tdrWatchShown();
}

// A library artist's page (app.js renderBrowse): their releases on Tidal that the library
// hasn't, newest first, the last year's marked New and first (app.py tidal_lib_artist). Each
// opens Tidal's page for it (to play, or download with Tidarr). Folded until opened, and this
// device remembers it open or folded for every artist (app.js svcFolded, "tidalArtist"): Tidal
// isn't asked while it's folded. Below the library's albums (7 Dec, the owner's ask), with YouTube
// Music's under it. Nothing shows when this person may not browse Tidal.
const TDR_LIB_SHOW = 4;    // (older ones shown before "N more")
const TDR_LIB_FOLD = "tidalArtist";
function tdrLibArtist(key, into) {
  if (!S.can?.tidal || S.pickFor) return;
  into.querySelector(".tdr-lib")?.remove();
  const sec = document.createElement("section");
  sec.className = "tdr-lib";
  const folded = () => svcFolded(TDR_LIB_FOLD);
  const here = () => { const cur = S.br.stack[S.br.stack.length - 1]; return sec.isConnected && cur.view === "artist" && cur.key === key; };
  const head = (open, rest = "") => `<h4 class="br-sec svc-fold" data-tdr-libfold role="button" tabindex="0" aria-expanded="${open}" ` +
    `title="${open ? "Hide" : "Show"} what Tidal has of theirs"><span class="svc-chev" aria-hidden="true">${open ? "▾" : "▸"}</span>On Tidal${rest}</h4>`;
  let d = null, all = false, asking = false;
  const row = (a) => tdrAlbumRow(a, tdrAlbumSub(a, false) + (a.incomplete ? ` · <b>you have ${a.libTracks} of ${a.of}</b>` : ""));
  // Follow on the heading folded too (9 Dec: since the fold of 4 Dec it only showed once On Tidal was
  // opened, so it looked gone). Folded, Tidal isn't asked: already followed is known by name from
  // Fol.d, and otherwise Tidal's artist is looked up only when Follow is pressed (folLib).
  const ent = S.br.stack[S.br.stack.length - 1];
  const folHere = () => {
    if (d) return folBtn(d.artist.id, d.artist.name,
      Fol.d ? Fol.d.artists.some((a) => String(a.id) === String(d.artist.id)) : d.following);
    const f = folFind(ent?.label);
    return f ? folBtn(f.id, f.name, true)
      : `<button type="button" class="ghost small fol-btn" data-fol-lib title="Hear about their new releases">☆ Follow</button>`;
  };
  // (Follow is in the header, beside their name: app.js brArtist's slot. 2026-12-15, the user: on this heading it was
  // under all their albums. Without the slot, on the heading as before)
  const slot = () => into.querySelector(".br-head [data-fol-slot]");
  const folHead = () => slot() ? "" : folHere();
  const folSlot = () => {
    const s = slot();
    const cur = S.br.stack[S.br.stack.length - 1];
    if (!s || cur?.view !== "artist" || cur.key !== key) return;     // (not here(): the first paint is before sec is in)
    s.innerHTML = folHere();
    s.onclick = (ev) => { const fl = ev.target.closest("[data-fol-lib]"); if (fl) { ev.stopPropagation(); if (!fl.disabled) folLib(fl); } };
  };
  const folLib = async (b) => {
    b.disabled = true; b.textContent = "Looking…";
    let r = d;
    if (!r) { try { r = await api(`/api/tidarr/libartist/${encodeURIComponent(key)}`); } catch { r = null; } }
    if (!here()) return;
    if (!r?.artist) {       // (Tidal hasn't got them: by name on YouTube Music, when this person may search it)
      const nm = ent?.label || $(".br-head strong")?.textContent || "";
      if (!S.can?.ytmSearch || !nm) { paint(); return toast("Tidal hasn't got them, so there's no one to follow", 7000); }
      await folByName(nm);
      return void (here() && paint());     // (★ Following, by their name: folHere)
    }
    d = r;
    if (Fol.d ? Fol.d.artists.some((a) => String(a.id) === String(r.artist.id)) : r.following) {
      paint(); return toast(`You already follow ${r.artist.name}`);
    }
    try { Fol.d = await api("/api/follow", { id: r.artist.id, name: r.artist.name, on: true }); }
    catch (e) { paint(); return toast(e.message, 7000); }
    d.following = true;
    if (typeof actRender !== "undefined") actRender();
    paint();
    toast(`Following ${r.artist.name}: you'll hear about their new releases`);
  };
  const paint = () => {
    folSlot();
    if (folded()) { sec.innerHTML = head(false, ` <span class="muted small">hidden: not looked up</span>${folHead() && `<span class="tdr-lib-page">${folHead()}</span>`}`); return; }
    if (!d) { sec.innerHTML = head(true, ` <span class="muted small">${asking ? "looking…" : "Tidal has nothing of theirs to show"}</span>`); return; }
    // (incomplete: ones you have only some of the songs of, 2026-12-09: their own part, after what's not in Plex)
    const part = d.missing.filter((a) => a.incomplete), [stereo, atmos] = tdrSplitAtmos(d.missing.filter((a) => !a.incomplete));
    const fresh = stereo.filter((a) => a.new), older = stereo.filter((a) => !a.new);
    const shown = all ? older : older.slice(0, TDR_LIB_SHOW);
    const nMiss = d.total - d.have;   // (releases, not rows: an Atmos edition is the same release)
    sec.innerHTML = head(true, ` <span class="muted small">${nMiss ? `${nMiss} not in Plex` : "you have them all"}` +
      `${nMiss && d.have ? ` · you have ${d.have}` : ""}${part.length ? ` · ${part.length} incomplete` : ""}</span>` +
      `<span class="tdr-lib-page">${folHead()}${adlBtn(d.artist.id, d.artist.name)}` +
      (tdrArtistCanAddPl() ? `<button type="button" class="ghost small" data-tdr-artpl="${esc(d.artist.id)}" data-name="${esc(d.artist.name)}" ` +
        `title="Their songs on Tidal, from the releases you choose, into a playlist">${ICON.plAdd}<span class="hide-m">Add to </span>Playlist…</button>` : "") +
      `<a href="#" class="small" data-tdr-goartist="${esc(d.artist.id)}" data-label="${esc(d.artist.name)}">Tidal Page ›</a></span>`) +
      (fresh.length ? `<div class="tdr-newbox">${fresh.map(row).join("")}</div>` : "") +
      shown.map(row).join("") +
      (older.length > shown.length ? `<div class="br-row bk-more" data-tdr-libmore><div class="meta"><div>${older.length - shown.length} more not in Plex</div></div><span class="chev">›</span></div>` : "") +
      (part.length ? `<h4 class="br-sec br-sub" title="In Plex, but with fewer songs than on Tidal">Incomplete in Plex</h4>${part.map(row).join("")}` : "") +
      tdrAtmosSec(atmos.map(row), [], "br-sec br-sub");
  };
  const ask = async () => {
    if (d || asking) return;
    asking = true; paint();
    let r = null, err = null;
    try { r = await api(`/api/tidarr/libartist/${encodeURIComponent(key)}`); } catch (e) { err = e.message; /* (said as nothing to show) */ }
    asking = false;
    window.ArtistFind?.known("tdr", key, r?.artist?.id, err);      // (for the page's search box)
    if (!here()) return;
    if (r?.artist) d = r;
    paint();
  };
  const toggle = () => { svcSetFold(TDR_LIB_FOLD, !folded()); paint(); if (!folded()) ask(); };
  sec.addEventListener("click", (ev) => {
    if (ev.target.closest("[data-tdr-libmore]")) { ev.stopPropagation(); all = true; paint(); return; }
    const fl = ev.target.closest("[data-fol-lib]");
    if (fl) { ev.stopPropagation(); if (!fl.disabled) folLib(fl); return; }
    if (ev.target.closest("[data-tdr-libfold]") && !ev.target.closest("button, a")) toggle();
  });
  sec.addEventListener("keydown", (ev) => {
    if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches?.("[data-tdr-libfold]")) { ev.preventDefault(); toggle(); }
  });
  paint();
  if (!folded()) ask();
  // (at the end: under the library's albums; YouTube Music's goes under this)
  into.append(sec);
}

// ---- following artists: their new releases on Tidal and YouTube Music (app.py /api/follow, follows.py)
// (2026-12-09, the owner's: one Follow for both, Tidal's first. An artist Tidal hasn't got, or anyone
// who may search YouTube Music but not Tidal, follows by name: folByName, id "y:..." on the server.)
// Follow on an artist's page (the library's, or Tidal's); Library › Following lists New
// Releases (newest first; ones not shown before marked New) and who's followed. When there
// are new ones it hasn't shown, the page says so as it opens (and every half hour after),
// each release only until its toast's Dismiss or Show: then it's "told" on the server, for
// every device of theirs (2026-12-07, the owner's: it popped up on every load until Following
// was opened). The Android app notifies of them in the background (FollowCheck.kt), and its
// notification opens Following (window.ppeReleases).
const Fol = { d: null, told: "", timer: null };
const folFresh = (d) => (d?.news || []).filter((r) => !r.seen && !r.told), folKey = (d) => folFresh(d).map((r) => r.id).join(",");
// (a release's service by name; "Now on Tidal": one told before from a service they put lower, Settings › New Releases)
const folSvc = (r) => (r.src === "ytm" ? "YouTube Music" : "Tidal");
const folTold = (ids) => api("/api/follow/told", { ids }).then((x) => { Fol.d = x; }).catch(() => {});
const folBtn = (id, name, on) => `<button type="button" class="ghost small fol-btn${on ? " on" : ""}" data-follow="${esc(id)}" data-name="${esc(name)}" ` +
  `title="${on ? "You hear about their new releases. Click to stop" : "Hear about their new releases"}">${on ? "★ Following" : "☆ Follow"}</button>`;
// one already followed, by their name (as the page names them), else nothing
const folFind = (name) => {
  const n = String(name || "").trim().toLowerCase();
  return (n && Fol.d?.artists?.find((a) => String(a.name || "").trim().toLowerCase() === n)) || null;
};
// Follow by name (YouTube Music's section on a library artist's page, for someone who may not browse Tidal)
// (home: from their own YouTube Music page, its id, so it's them who's followed and not another of the name)
const folNameBtn = (name, home = "") => { const f = folFind(name);
  return f ? folBtn(f.id, f.name, true) : `<button type="button" class="ghost small fol-btn" data-fol-name="${esc(name)}"${home ? ` data-fol-home="${esc(home)}"` : ""} title="Hear about their new releases">☆ Follow</button>`; };
async function folByName(name, home) {
  let d;
  try { d = await api("/api/follow", { id: "ytm", name, on: true, ...(home ? { home } : {}) }); }
  catch (e) { return toast(e.message, 7000); }
  Fol.d = d;
  actRender();
  for (const x of document.querySelectorAll(`[data-fol-name="${CSS.escape(name)}"]`)) x.outerHTML = folBtn(d.id, name, true);
  toast(`Following ${name}: you'll hear about their new releases on YouTube Music`);
}
// ⋮ Follow Artist / Unfollow Artist (2026-12-16, the user's ask: songs', albums' and artists' ⋮, wherever they are).
// who: { name, tidal: a Tidal artist id, lib: a library artist key, ytm: their YouTube Music page's id }, the main artist only (a song's album artist,
// Tidal's first named). Followed or not as Fol.d has it as the menu opens; the same follow as the page's button.
const folCan = () => !!(S.can?.tidal || S.can?.ytmSearch) && !S.offline && !noServer();
function folWho(who) {
  const id = who.tidal != null && String(who.tidal);
  return (id && Fol.d?.artists?.find((a) => String(a.id) === id)) || folFind(who.name);
}
function folItem(who) {
  if (!who?.name || !folCan()) return null;
  return [folWho(who) ? "Unfollow Artist" : "Follow Artist", () => folMenuGo(who)];
}
async function folMenuGo(who) {
  if (!Fol.d) { try { Fol.d = await api("/api/follow"); } catch (e) { return toast(e.message, 7000); } }
  const f = folWho(who), on = !f;
  let id = f?.id, name = f?.name || who.name;
  if (on) {
    id = who.tidal != null && S.can?.tidal ? String(who.tidal) : null;
    // (a library artist: Tidal's artist for them, as the page's Follow finds them; else by name on YouTube Music)
    if (!id && who.lib && S.can?.tidal) {
      let r = null; try { r = await api(`/api/tidarr/libartist/${encodeURIComponent(who.lib)}`); } catch {}
      if (r?.artist) { id = String(r.artist.id); name = r.artist.name; }
      if (r?.artist && Fol.d.artists.some((a) => String(a.id) === id)) return toast(`You already follow ${name}`);
    }
    if (!id && !S.can?.ytmSearch) return toast("Tidal hasn't got them, so there's no one to follow", 7000);
  }
  let d;
  try { d = await api("/api/follow", { id: id || "ytm", name, on, ...(on && !id && who.ytm ? { home: who.ytm } : {}) }); }
  catch (e) { return toast(e.message, 7000); }
  Fol.d = d; id = d.id || id;
  if (typeof actRender !== "undefined") actRender();
  folRowPaint();
  // (every Follow button showing for them, the library page's header one too)
  for (const x of document.querySelectorAll(`[data-follow="${CSS.escape(id)}"]`)) x.outerHTML = folBtn(id, name, on);
  if (on) for (const x of document.querySelectorAll(`[data-fol-name="${CSS.escape(who.name)}"]`)) x.outerHTML = folBtn(id, name, true);
  const head = $("#brBody .br-head strong")?.textContent.trim().toLowerCase();
  if (on && [who.name, name].some((n) => String(n).trim().toLowerCase() === head))
    for (const x of document.querySelectorAll("#brBody [data-fol-lib]")) x.outerHTML = folBtn(id, name, true);
  S.br.cache.delete(`/api/tidarr/artist?id=${id}`);
  toast(on ? `Following ${name}: you'll hear about their new releases` : `Stopped following ${name}`);
}
// (from player.js and app.js, which load first)
window.folItem = folItem;
async function folLoad() {
  clearTimeout(Fol.timer);
  Fol.timer = setTimeout(folLoad, 30 * 60000);
  if (!(S.can?.tidal || S.can?.ytmSearch) || noServer()) return;
  try { Fol.d = await api("/api/follow"); } catch { return; }
  // (only ones not seen and not told; and the same ones only once while the page is open)
  const fresh = folFresh(Fol.d), n = fresh.length, key = folKey(Fol.d);
  if (n && key !== Fol.told && !folShown()) {
    const x = fresh[0], ids = fresh.map((r) => String(r.id));
    toast(n === 1 ? (x.nowOn ? `Now on ${folSvc(x)}: “${x.title}” by ${x.artistName}` : `New from ${x.artistName}: “${x.title}”`)
      : `${n} new releases from artists you follow`, 12000,
      [["Show", () => { folTold(ids); folOpen(); }], ["Dismiss", () => folTold(ids)]]);
  }
  Fol.told = key;
  folRowPaint();
  if (typeof actRender !== "undefined") actRender();
}
const folShown = () => S.br.stack[S.br.stack.length - 1]?.view === "following" && libShown();
async function folOpen() {
  if (!(await goLibrary())) return;
  $("#brFilter").value = "";
  S.br.stack = [{ view: "artists" }, { view: "following", label: "Following" }];
  renderBrowse(0);
}
window.ppeReleases = folOpen;
// the library's first page: Following, with how many new
function folRow() {
  const d = Fol.d;
  if (!d || (!d.artists.length && !d.news.length) || S.pickFor || !playerBrowse()) return "";
  return `<div class="br-row fol-row" data-folopen><span class="art round fol-star">★</span><div class="meta"><div>Following` +
    `${d.unseen ? ` <span class="tdr-new">${d.unseen} New</span>` : ""}</div><div class="muted small">` +
    `${plural(d.artists.length, "artist")}: their new releases</div></div><span class="chev">›</span></div>`;
}
function folRowPaint() {
  const el = $("#brBody .fol-row"), html = folRow();
  if (el) html ? (el.outerHTML = html) : el.remove();
  else if (html && S.br.stack.length === 1 && $("#brFilter").value.trim().length < 2) $("#brBody").insertAdjacentHTML("afterbegin", html);
}
// Library › Following
function folPage(d) {
  Fol.d = d;
  tdrShown = [];
  const sub = (a) => [esc(a.artistName || a.artist), a.year && esc(a.year), a.tracks && plural(a.tracks, "track"), esc(tdrType(a.type)),
    a.explicit && "Explicit"].filter(Boolean).join(" · ");
  let h = `<div class="br-head"><span class="art round big fol-star">★</span><div class="meta"><strong>Following</strong>` +
    `<div class="muted small">New releases on Tidal and YouTube Music from the artists you follow, as StormAmp finds them (it looks every few hours). Ones already in Plex are left out.` +
    ` Follow an artist on their page.</div></div></div>`;
  // (YouTube Music's: its album page, app.js "ytmAlbum")
  // (26 Dec 2026, the user: "the tidal ones and yt releases should be the exact same features": ytmfind.js's own album
  // row - its songs under it on a tap, its ⋮, its download - with Following's line and Dismiss; the plain row below
  // only if ytmfind.js isn't there)
  const ytmRow = (a) => window.YtmSel?.folRow ? window.YtmSel.folRow({ ...a, type: tdrType(a.type) || "Album", new: !a.seen },
    { sub: subAlso(a), extra: dismiss(a), artist: ytmGo(a) }) : ytmPlain(a);
  // (its ⋮'s Go to: the artist's YouTube Music page where it's known, else their Tidal page)
  const ytmGo = (a) => {
    const who = a.artistName || String(a.artist || "").split(",")[0].trim(), ch = (a.ych || [])[0];
    // (27 Dec 2026: StormAmp's own page for them, first: the row is YouTube Music's)
    return ch && S.can?.ytmSearch ? { label: `Go to ${who}`, go: () => brGo({ view: "ytmArtist", key: ch, label: who }) }
      : /^\d+$/.test(a.artistId || "") ? { label: `Go to ${who}`, go: () => brGo({ view: "tdrArtist", key: a.artistId, label: who }) } : null;
  };
  const ytmPlain = (a) => `<div class="br-row" data-fol-ytm="${esc(a.id)}" data-label="${esc(a.title)}" title="Open it (from YouTube Music)">` +
    `${a.image ? `<img class="art" loading="lazy" decoding="async" alt="" src="${extImg("ytm", a.image)}">` : `<span class="art"></span>`}` +
    `<div class="meta"><div><span class="src-tag ytm in-row" title="${a.inLibrary ? "On YouTube Music. You have this in your library too" : "On YouTube Music, not in your library"}">YT Music</span>` +
    `${a.seen ? "" : `<span class="tdr-new">New</span>`}${esc(a.title)}</div>` +
    `<div class="muted small">${subAlso(a)}</div></div>` +
    // (its download, as Tidal's rows have: 26 Dec 2026, the user: "add the download button" - ytmfind.js's Download Album)
    (window.YtmSel?.canAlbum() && !a.inLibrary ? `<button class="ghost" data-fol-ytmdl="${esc(a.id)}" data-label="${esc(a.title)}" data-artist="${esc(a.artistName || a.artist || "")}" title="Download every song on it, with yt-dlp">⬇ ${tdrType(a.type) || "Album"}</button>` : "") +
    dismiss(a) + `<span class="chev">›</span></div>`;
  // (26 Dec 2026, the user: "need a way to dismiss new releases": off New Releases for good - follows.py forget, which
  // keeps it known, so it isn't told again. This service's copy only: "If I dismiss a YTMusic release I still want to
  // see the tidal release if I didn't download the YT one and vice versa" - the other's is then listed in its place)
  const dismiss = (a) => `<button class="ghost" data-fol-dismiss="${esc(a.id)}" data-label="${esc(a.title)}" title="Dismiss ${folSvc(a)}'s: take it off New Releases" aria-label="Dismiss">✕</button>`;
  // (the same release on a service they put lower, told of first: a link to it under the one they put first)
  const also = (a) => (a.also || []).map((o) => o.src === "ytm" ? `<a href="#" class="fol-also" data-fol-ytm="${esc(o.id)}" data-label="${esc(a.title)}">Also on YouTube Music</a>`
    : `<a href="#" class="fol-also" data-fol-tdr="${esc(o.id)}" data-label="${esc(a.title)}">Also on Tidal</a>`).join(" · ");
  // ("Now on Tidal" first, where a narrow row still shows it: told before from a service they put lower)
  const subAlso = (a) => [a.nowOn && `<b class="fol-now" title="You were told of it from another service first">Now on ${folSvc(a)}</b>`, sub(a), also(a)].filter(Boolean).join(" · ");
  // (each in a box of its own, as YouTube Music's are: so on the PC's two-column page both are full width, and Tidal's
  // songs open under it inside its box - 26 Dec 2026, the user: "the tidal lines are glitching")
  const [news, newsAtmos] = tdrSplitAtmos(d.news), newRow = (a) => a.src === "ytm" ? ytmRow(a)
    : `<div class="fol-tdr">${tdrAlbumRow({ ...a, new: !a.seen }, subAlso(a), true, dismiss(a))}</div>`;
  h += `<h4 class="br-sec">New Releases <span class="muted small">${news.length}</span></h4>`;
  h += news.length ? news.map(newRow).join("")
    : `<p class="muted small">None yet: they show here when an artist you follow puts out something new that isn't in Plex yet.</p>`;
  h += tdrAtmosSec(newsAtmos.map(newRow));
  h += `<h4 class="br-sec">Artists <span class="muted small">${d.artists.length}</span></h4>`;
  // (one followed by name, on YouTube Music: their page there, once it's known which of the name they are)
  h += d.artists.length ? d.artists.map((a) => a.id.startsWith("y:")
    ? `<div class="br-row"${a.ytm && S.can?.ytmSearch ? ` data-fol-ytmart="${esc(a.ytm)}" data-label="${esc(a.name)}"` : ""}><div class="meta"><div>${esc(a.name)}</div><div class="muted small">YouTube Music</div></div>${folBtn(a.id, a.name, true)}` +
      `${a.ytm && S.can?.ytmSearch ? `<span class="chev">›</span>` : ""}</div>`
    : `<div class="br-row" data-tdr-goartist="${esc(a.id)}" data-label="${esc(a.name)}">` +
    `<div class="meta"><div>${esc(a.name)}</div></div>${folBtn(a.id, a.name, true)}<span class="chev">›</span></div>`).join("")
    : `<p class="muted small">You don't follow anyone yet.</p>`;
  if (d.unseen) setTimeout(() => api("/api/follow/seen", {}).then((x) => { Fol.d = x; Fol.told = folKey(x); actRender(); }).catch(() => {}), 1500);
  return h;
}
// Follow / Following, wherever it is (every button for that artist follows)
document.addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-follow]"), o = ev.target.closest("[data-folopen]");
  if (o) { ev.preventDefault(); ev.stopPropagation(); return folOpen(); }
  // (Dismiss on a New Releases row: the button, not the row)
  const dm = ev.target.closest("[data-fol-dismiss]");
  if (dm) {
    ev.preventDefault(); ev.stopPropagation();
    if (dm.disabled) return;
    dm.disabled = true;
    const was = (Fol.d?.news || []).find((x) => x.id === dm.dataset.folDismiss);
    try { Fol.d = await api("/api/follow/forget", { id: dm.dataset.folDismiss }); }
    catch (e) { dm.disabled = false; return toast(e.message, 7000); }
    Fol.told = folKey(Fol.d);
    actRender();
    if (folShown()) renderBrowse($("#brBody").scrollTop);
    const left = was?.key && Fol.d.news.find((x) => x.key === was.key && x.artistId === was.artistId && folSvc(x) !== folSvc(was));
    return toast(left ? `Dismissed ${dm.dataset.label || "it"} from ${folSvc(was)}. ${folSvc(left)}'s is still listed`
      : `Dismissed ${dm.dataset.label || "it"}${was ? ` from ${folSvc(was)}` : ""}: it won't come up again from there`, 5000);
  }
  // (a YouTube Music row's download: the button, not the row)
  const yd = ev.target.closest("[data-fol-ytmdl]");
  if (yd) { ev.preventDefault(); ev.stopPropagation(); return void window.YtmSel?.dlAlbum({ id: yd.dataset.folYtmdl, title: yd.dataset.label, artist: yd.dataset.artist }); }
  // (an Also on Tidal link inside a YouTube Music row: the link, not the row)
  const tr = !b && ev.target.closest("[data-fol-tdr]");
  const nb = !b && !tr && ev.target.closest("[data-fol-name]"), yr = !b && !nb && !tr && ev.target.closest("[data-fol-ytm]");
  if (tr) { ev.preventDefault(); ev.stopPropagation(); return brGo({ view: "tdrAlbum", key: tr.dataset.folTdr, label: tr.dataset.label }); }
  if (nb) { ev.preventDefault(); ev.stopPropagation(); if (!nb.disabled) { nb.disabled = true; folByName(nb.dataset.folName, nb.dataset.folHome).finally(() => { nb.disabled = false; }); } return; }
  if (yr) { ev.preventDefault(); ev.stopPropagation(); return brGo({ view: "ytmAlbum", key: yr.dataset.folYtm, label: yr.dataset.label }); }
  const ya = !b && ev.target.closest("[data-fol-ytmart]");
  if (ya) { ev.preventDefault(); ev.stopPropagation(); return brGo({ view: "ytmArtist", key: ya.dataset.folYtmart, label: ya.dataset.label }); }
  if (!b) return;
  ev.preventDefault(); ev.stopPropagation();
  const id = b.dataset.follow, name = b.dataset.name, on = !b.classList.contains("on");
  b.disabled = true;
  try { Fol.d = await api("/api/follow", { id, name, on }); }
  catch (e) { b.disabled = false; return toast(e.message, 7000); }
  actRender();
  for (const x of document.querySelectorAll(`[data-follow="${CSS.escape(id)}"]`)) x.outerHTML = folBtn(id, name, on);
  toast(on ? `Following ${name}: you'll hear about their new releases` : `Stopped following ${name}`);
  S.br.cache.delete(`/api/tidarr/artist?id=${id}`);
}, true);

// a Tidal artist: their most popular songs, then their releases newest first
function tdrArtistPage(d) {
  tdrShown = [];
  // (Dolby Atmos editions: their own section at the end, tdrAtmosSec)
  const groups = [["Albums", (a) => a.type === "ALBUM" || !a.type], ["EPs & Singles", (a) => a.type === "EP" || a.type === "SINGLE"],
    ["Other", (a) => a.type && !["ALBUM", "EP", "SINGLE"].includes(a.type)]].map(([n, f]) => [n, (a) => !a.atmos && f(a)]);
  const [top, topAtmos] = tdrSplitAtmos(d.top);
  let h = `<div class="br-head">${tdrArt(d.image, "round big")}<div class="meta">` +
    `<div class="title-row"><strong>${esc(d.name)}</strong><span class="t-icons">${tdrBadge(!!d.inLibrary)}</span></div>` +
    `<div class="pv-links small">${tdrArtistCanAddPl() && d.albums?.length ? `<button class="link-btn" data-tdr-artpl="${esc(d.id)}" data-name="${esc(d.name)}" ` +
      `title="Their songs, from the releases you choose: the ones you haven't got are downloaded with Tidarr first">${ICON.plAdd}Add to Playlist…</button>` : ""}` +
    `${tdrListen("artist", d.id, "Open on Tidal ↗")}${svcFindBtn("ytm", d.name)}</div>` +
    // (Download All Videos: as their library page's, ytvideo.js YTV.pageBtn, 30 Dec 2026. Open In Plex: a button in this
    // row, first, when the library has an artist of that name (app.py's "inLibrary", search's matching); it was a small
    // "✓ Open In Library" link beside Open on Tidal that went unnoticed, 30 Dec 2026)
    ((mb, vb) => mb || S.can?.tidal && "following" in d || adlCan() || vb ? `<div class="row">${mb}${S.can?.tidal && "following" in d ? folBtn(d.id, d.name, d.following) : ""}${adlBtn(d.id, d.name)}${vb}</div>` : "")(
      tdrMine("artist", d.inLibrary, d.libTitle || d.name, { cls: "ghost small", text: "Open In Plex", title: "They're in your Plex library: open their page there" }),
      typeof YTV !== "undefined" && !S.pickFor ? YTV.pageBtn({ name: d.name, tidal: d.id, lib: /^\d+$/.test(String(d.inLibrary || "")) ? d.inLibrary : "", libTitle: d.libTitle }) : "") + `</div></div>`;
  const topRow = (t) => tdrTrackRow(t, songLinks({ ...t, artist: "" }, { tidal: true }).replace(/^ · /, ""), null, false);
  if (top.length) h += `<h4 class="br-sec">Popular on Tidal</h4><ul class="results">` + top.map(topRow).join("") + `</ul>`;
  for (const [name, test] of groups) {
    const list = d.albums.filter(test);
    if (list.length) h += `<h4 class="br-sec">${name} <span class="muted small">${list.length}</span></h4>` +
      list.map((a) => tdrAlbumRow(a, tdrAlbumSub(a, a.artistId !== d.id), false)).join("");
  }
  h += tdrAtmosSec(d.albums.filter((a) => a.atmos).map((a) => tdrAlbumRow(a, tdrAlbumSub(a, a.artistId !== d.id), false)), topAtmos.map(topRow));
  if (!d.top.length && !d.albums.length) h += `<p class="muted">Tidal has nothing by ${esc(d.name)} to play here.</p>`;
  return h;
}

// ---- an artist's releases downloaded with Tidarr (2026-12-07; app.py tidal_artist_dl, artistdl.py the rules).
// Download Releases on the artist's Tidal page and on the library artist's On Tidal heading opens a dialog: All
// Releases or Studio Albums Only (never live; EPs, singles and compilations only if ticked: Include Singles / EPs /
// Compilations, 7 Dec), Skip Acoustic with either, and the list of
// what will be queued (and what's left out, and why) before Download. Only what was listed is queued.
const adlCan = () => !!S.can?.tidalDownload && !noServer();
const adlBtn = (id, name) => adlCan() ? `<button type="button" class="ghost small adl-btn" data-tdr-artdl="${esc(id)}" data-name="${esc(name)}" ` +
  `title="Download their albums, EPs and singles with Tidarr: choose which first"${adlBusy.has(String(id)) ? " disabled>Queuing…" : ">⬇ Download Releases"}</button>` : "";
async function adlOpen(id, name) {
  let shown = null, seq = 0;
  const body = await dialog(`Download ${name}`, `<div class="td-page adl">
    <p class="muted small">Download their releases on Tidal with Tidarr. Anything in your library, already in Tidarr or downloaded before is left out.</p>
    <label class="td-cand"><input type="radio" name="adlWhat" value="all" checked><span class="td-main"><span class="td-t">All Releases</span>
      <span class="muted small">Albums, EPs, singles, compilations and live releases</span></span></label>
    <label class="td-cand"><input type="radio" name="adlWhat" value="studio"><span class="td-main"><span class="td-t">Studio Albums Only</span>
      <span class="muted small">Never live releases (Live, Live At…, Unplugged, In Concert). Singles, EPs and compilations only if ticked below</span>
      </span></label>
    <div class="adl-inc">${[["singles", "Include Singles"], ["eps", "Include EPs"], ["compilations", "Include Compilations"]].map(([v, t]) =>
      `<label><input type="checkbox" name="adlInc" value="${v}" disabled> ${t}</label>`).join("")}</div>
    <label class="td-cand"><input type="checkbox" name="adlAcoustic"><span class="td-main"><span class="td-t">Skip Acoustic</span>
      <span class="muted small">Leave out anything with “Acoustic” in its title</span></span></label>
    <div class="adl-list" aria-live="polite"><p class="muted small">Looking on Tidal…</p></div></div>`, {
    ok: "Download", cancel: "Cancel",
    onOpen: (el) => {
      const ok = $("#dlgOk");
      // The old list stays (dimmed) while the new one loads, in a box of fixed height, so the dialog never jumps
      // under the pointer; quick clicks wait a moment and ask once.
      let wait = 0;
      const look = async () => {
        const n = ++seq, out = el.querySelector(".adl-list");
        shown = null; ok.disabled = true;
        out.classList.add("busy");
        let r;
        try { r = await api("/api/tidarr/artistdl", adlOpts(el, id)); }
        catch (e) { if (n === seq) { out.classList.remove("busy"); out.innerHTML = `<p class="muted small">${esc(e.message)}</p>`; } return; }
        if (n !== seq || !el.isConnected) return;
        const open = !!out.querySelector("details[open]"), top = out.scrollTop;
        out.classList.remove("busy");
        shown = r.get;
        ok.disabled = !r.get.length;
        ok.textContent = r.get.length ? `Download ${r.get.length}` : "Download";
        const row = (x) => `<li><span>${esc(x.title)}</span> <span class="muted small">${[x.year && esc(x.year), esc(tdrType(x.type) || "Album"),
          x.tracks && plural(x.tracks, "track"), x.libTracks && `you have ${x.libTracks} of ${x.of}`, x.atmos && "Dolby Atmos", x.why && `<b>${esc(x.why)}</b>`].filter(Boolean).join(" · ")}</span></li>`;
        out.innerHTML = (r.get.length ? `<p><b>${plural(r.get.length, "release")} to download:</b></p><ul class="adl-rows">${r.get.map(row).join("")}</ul>`
          : `<p>Nothing to download with these choices.</p>`) +
          (r.skipped.length ? `<details class="td-fold"><summary>${plural(r.skipped.length, "release")} left out</summary>` +
            `<ul class="adl-rows">${r.skipped.map(row).join("")}</ul></details>` : "");
        if (open) out.querySelector("details")?.setAttribute("open", "");
        out.scrollTop = top;
      };
      const incs = () => { const st = el.querySelector("input[name=adlWhat]:checked")?.value === "studio";
        for (const x of el.querySelectorAll("input[name=adlInc]")) x.disabled = !st; };
      el.addEventListener("change", () => {
        incs(); shown = null; ok.disabled = true; el.querySelector(".adl-list").classList.add("busy");
        clearTimeout(wait); wait = setTimeout(look, 250);
      });
      look();
    },
  });
  $("#dlgOk").disabled = false;
  seq++;
  if (!body || !shown?.length) return;
  // Queuing takes a few seconds (Tidal is asked again, then Tidarr once per release): say so at once, and keep the
  // button busy until it's done, so a second Download isn't started on top of the first.
  adlBusy.add(String(id)); adlMark();
  toast(`Queuing ${plural(shown.length, "release")} by ${name} in Tidarr…`, 60000);
  try {
    const r = await api("/api/tidarr/artistdl", { ...adlOpts(body, id), go: true, ids: shown.map((x) => x.id) });
    const dl = r.download || {};
    for (const [k, st] of Object.entries(dl.states || {})) if (st) S.tdr[k] = st;
    const left = [dl.already && `${dl.already} already in Tidarr`, dl.repeats?.length && `${dl.repeats.length} downloaded before`,
      dl.atmos?.length && `${dl.atmos.length} in Dolby Atmos you can't download`].filter(Boolean).join(", ");
    toast(dl.queued ? `${plural(dl.queued, "release")} by ${name} queued in Tidarr${left ? ` (${left}: left out)` : ""}`
      : `Nothing new queued${left ? `: ${left}` : ""}`, 8000);
  } catch (e) { toast("Tidarr: " + e.message, 8000); }
  finally { adlBusy.delete(String(id)); adlMark(); }
}
const adlBusy = new Set();
const adlMark = () => { for (const b of document.querySelectorAll("[data-tdr-artdl]")) {
  const on = adlBusy.has(b.dataset.tdrArtdl);
  b.disabled = on; b.textContent = on ? "Queuing…" : "⬇ Download Releases"; } };
const adlOpts = (el, id) => ({ id, choice: el.querySelector("input[name=adlWhat]:checked")?.value || "all",
  acoustic: !!el.querySelector("input[name=adlAcoustic]")?.checked,
  include: [...el.querySelectorAll("input[name=adlInc]:checked:not(:disabled)")].map((x) => x.value) });
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-tdr-artdl]");
  if (!b) return;
  ev.preventDefault(); ev.stopPropagation();
  if (adlBusy.has(b.dataset.tdrArtdl)) return toast("Still queuing their releases in Tidarr…");
  adlOpen(b.dataset.tdrArtdl, b.dataset.name || "");
}, true);

// a Tidal album: its songs, to download (all of it, or one) or play
function tdrAlbumPage(d) {
  tdrShown = [d.id];
  S.tdrSeen.albums[d.id] = d;
  const discs = new Set(d.items.map((t) => t.disc)).size > 1;
  const mine = d.items.filter((t) => t.lib).length;
  const streams = tdrStreams() && d.items.some((t) => !t.atmos);
  let lastDisc = null;
  return `<div class="br-head al-head">${tdrArt(d.image, "big")}<div class="meta">` +
    `<div class="title-row"><strong>${esc(d.title)}</strong><span class="t-icons">${tdrBadge(!!d.inLibrary)}${tdrSt(d.id, !!d.inLibrary)}${tdrAtmos(d)}</span></div>` +
    `<div>${d.artistId ? `<a href="#" data-tdr-goartist="${esc(d.artistId)}" data-label="${esc(d.artist)}">${esc(d.artist)}</a>` : esc(d.artist)}</div>` +
    `<div class="muted small">${[esc(tdrType(d.type) || "Album"), d.year && esc(d.year), plural(d.items.length, "track"), d.explicit && "Explicit"].filter(Boolean).join(" · ")}</div>` +
    `<div class="pv-links small">${tdrAlbumCanAddPl(d) ? `<button class="link-btn" data-tdr-albumpl="${esc(d.id)}" title="${mine === d.items.length ? "Add your library's copies to a playlist"
      : "Add its songs to a playlist: the ones you haven't got are downloaded with Tidarr first"}">${ICON.plAdd}${mine === d.items.length ? addPlLabel() : "Add to Playlist…"}</button>` : ""}` +
    `${svcFindBtn("ytm", `${String(d.artist || "").split(",")[0]} ${d.title}`)}` +   // (Find On YouTube Music: app.js svcFindBtn)
    `${d.inLibrary ? `<span class="muted">You have this album</span>` : mine ? `<span class="muted">You have ${mine} of these${mine < d.items.length ? " (each ✓ opens yours)" : ""}</span>` : ""}</div>` +
    (d.atmos ? `<div class="muted small">This is the Dolby Atmos edition: ${tdrAtmosGets()
      ? (S.atmos?.stereo ? "Tidarr gets it as Atmos, and StormAmp makes it a stereo FLAC. " : "Tidarr gets it as Atmos, which browsers and most phones can't play. ")
      : "Tidarr can't download or play it. "}` +
      `<a href="#" data-tdr-stereo="${esc(d.artist.split(",")[0] + " " + d.title)}">Find the stereo edition</a></div>` : "") + `</div>` +
    `<div class="row pv-actions">` + (streams ? `<button class="primary" data-tdr-playall>▶ Play</button><button data-tdr-playall="shuffle">Shuffle</button>`
      : (mine ? `<button class="primary" data-tdr-playall>▶ Play Yours${mine < d.items.length ? ` (${mine})` : ""}</button>` : "") +
        tdrPlay("album", d.id, `${d.title} · ${d.artist}`, "▶ Preview on Tidal", mine ? "" : "primary")) +
    ((d.inLibrary && mine === d.items.length) || tdrNoGet(d) || !S.can?.tidalDownload ? "" : `<button class="ghost" data-tdr-album="${esc(d.id)}" title="Download the album with Tidarr">⬇ Download Album</button>`) +
    tdrMine("album", d.inLibrary, d.libTitle || d.title,            // (on a phone the buttons share the width: the short label there)
      { text: "✓ <span class=\"hide-m\">Open </span>In Library", title: "You have this album: open your own copy" }) +
    `</div></div><ul class="results">` +
    d.items.map((t) => {
      const disc = discs && t.disc !== lastDisc ? `<li class="br-disc">Disc ${t.disc}</li>` : "";
      lastDisc = t.disc;
      // (app.py _same_album: "elsewhere", the library has this song only on another release; "single",
      // it has it on a single of its own too)
      const have = t.elsewhere != null ? (t.single ? "You have the single version" : t.elsewhere ? `You have it on “${esc(t.elsewhere)}”` : "You have it on another release")
        : t.single ? (t.lib ? "You also have the single version" : "You have a single version") : "";
      const sub = [t.artist !== d.artist && songLinks(t, { tidal: true, album: false }),
        have && `<span title="${t.lib ? "The ✓ is this album's copy" : "Not this album's copy: Download gets it"}">${have}</span>`].filter(Boolean).join(" · ");
      return disc + tdrTrackRow(t, sub, t.number, false);
    }).join("") + `</ul>`;
}

// the browser's clicks on Tidal's rows and buttons: true if it was one
function tdrClick(ev) {
  const b = ev.target.closest("[data-tdr-embed], [data-tdr-row], [data-tdr-playall], [data-tdr-album], [data-tdr-track], [data-tdr-goartist], [data-tdr-goalbum], [data-tdr-stereo], [data-tdr-inplex], [data-tdr-find], [data-tdr-addpl], [data-tdr-albumpl], [data-tdr-dl], [data-tdr-expand], [data-tdr-almore], [data-tdr-armore], [data-tdr-artpl]");
  if (!b) return false;
  ev.preventDefault();
  if (b.dataset.tdrStereo) return tdrSearchFor(b.dataset.tdrStereo), true;
  if (b.dataset.tdrFind) return tdrSearchFor(b.dataset.tdrFind), true;      // ("Find On Tidal", from a library album's page)
  // your own copy of a Tidal album, song or artist: its page in the library, on top of Tidal's
  if (b.dataset.tdrInplex) {
    brGo({ view: b.dataset.tdrInplex, key: b.dataset.key, label: b.dataset.label, ...(b.dataset.focus ? { focus: b.dataset.focus } : {}) });
    return true;
  }
  if (b.dataset.tdrEmbed) return tdrEmbed(b.dataset.tdrEmbed, b.dataset.id, b.dataset.title), true;
  if (b.dataset.tdrArtpl) { ev.stopPropagation(); return tdrArtistAddPl(b.dataset.tdrArtpl, b.dataset.name), true; }
  const cur = S.br.stack[S.br.stack.length - 1];
  // (a song in an album opened in the list plays on through that album: tdrAlbumSongs)
  const inAl = b.closest("[data-tdr-inalbum]")?.dataset.tdrInalbum;
  const page = inAl ? S.br.cache.get(`/api/tidarr/album?id=${inAl}`) : cur.view === "tdrAlbum" ? S.br.cache.get(`/api/tidarr/album?id=${cur.key}`) : null;
  const redraw = () => (tdrOnPage() ? renderBrowse($("#brBody").scrollTop) : tdrFindRender());
  // a song plays on through its album, or the artist's popular songs (from a search, alone);
  // the library's copies where it has them, Tidal's (through Tidarr) where not; `tidal`:
  // Tidal's version of song t, even though the library has it (its ⋮)
  const playFrom = (t, tidal, sh) => {
    // (found by the page's own search box, artistfind.js: alone, as from any search)
    const artist = cur.view === "tdrArtist" && !window.ArtistFind?.on(b) ? S.br.cache.get(`/api/tidarr/artist?id=${cur.key}`) : null;
    // (a Tidal song in a library artist's Top Tracks: on through that list, toptracks.js)
    const top = !page && window.TopTracks?.inList(b) ? TopTracks.items() : null;
    const list = page ? page.items : top || (artist ? artist.top : [t]);
    const queue = list.filter((x) => x.lib || tdrCanStream(x))
      .map((x) => (tidal && x.id === t.id ? tdrTidalTrack(x, page?.image) : tdrQueueTrack(x, page?.image)));
    if (!queue.length) return;
    const key = t && (t.lib && !tidal ? t.lib.ratingKey : "tidal-" + t.id);
    const i = key ? queue.findIndex((x) => x.ratingKey === key) : sh ? Math.floor(Math.random() * queue.length) : 0;
    playQueue(queue, Math.max(i, 0), page ? page.title : top ? TopTracks.title() : artist ? artist.name : "Search", { song: !!t && !sh });
  };
  if (b.dataset.tdrRow || b.dataset.tdrPlayall != null) {
    const sh = b.dataset.tdrPlayall === "shuffle";
    if (b.dataset.tdrPlayall != null) setShuffle(sh);
    playFrom(S.tdrSeen.tracks[b.dataset.tdrRow], false, sh);
  } else if (b.dataset.tdrAlbum) {
    const a = S.tdrSeen.albums[b.dataset.tdrAlbum];
    tdrDownload([{ kind: "album", id: a.id }], `The album “${a.title}”`, redraw);
  } else if (b.dataset.tdrExpand) {
    ev.stopPropagation();
    tdrToggleSongs(b.dataset.tdrExpand);
  } else if (b.dataset.tdrAlmore) {
    ev.stopPropagation();
    const a = S.tdrSeen.albums[b.dataset.tdrAlmore];
    if (a) tdrAlbumMenu(b, a, redraw);
  } else if (b.dataset.tdrArmore) {
    ev.stopPropagation();
    const id = b.dataset.tdrArmore, who = b.dataset.label;
    popMenu(b, [
      ["Go to Artist Page", () => brGo({ view: "tdrArtist", key: id, label: who })],
      folItem({ name: who, tidal: id }),
      ["Open in Tidal ↗", () => window.open(`https://listen.tidal.com/artist/${encodeURIComponent(id)}`, "_blank", "noopener")],
    ]);
  } else if (b.dataset.tdrAlbumpl) {
    if (page) tdrAlbumAddToPlaylist(page);
  } else if (b.dataset.tdrAddpl) {
    const t = S.tdrSeen.tracks[b.dataset.tdrAddpl];
    if (t) t.lib ? addToPlaylist([t.lib]) : tdrAddToPlaylist(t);
  } else if (b.dataset.tdrDl) {
    const t = S.tdrSeen.tracks[b.dataset.tdrDl];
    if (t) tdrDownload([{ kind: "track", id: t.id }], `“${t.title}”`, redraw, S.tdr[t.id] === "error");
  } else if (b.dataset.tdrTrack) {
    tdrSongMenu(b, S.tdrSeen.tracks[b.dataset.tdrTrack], cur, redraw, playFrom);
  } else if (b.dataset.tdrGoartist) {
    // from an album, the artist link goes back to that artist's page rather than stacking up
    const prev = S.br.stack[S.br.stack.length - 2];
    if (cur.view === "tdrAlbum" && prev?.view === "tdrArtist" && prev.key === b.dataset.tdrGoartist) brBack(S.br.stack.length - 2);
    else brGo({ view: "tdrArtist", key: b.dataset.tdrGoartist, label: b.dataset.label });
  } else brGo({ view: "tdrAlbum", key: b.dataset.tdrGoalbum, label: b.dataset.label });
  return true;
}

// how the downloads on screen are getting on (the search's Tidal results, or a Tidal page):
// every 5 seconds while Tidarr is busy with them, then every 20 (for up to half an hour)
// until Plex has the downloaded ones and they show as in the library
let tdrLanding = { where: null, since: 0 };
const tdrShownIds = () => [...new Set(tdrShown.filter(Boolean))];
const tdrWhere = () => (tdrOnPage() ? S.br.stack[S.br.stack.length - 1] : S.tdrFind?.q);
const tdrDlBusy = (ids) => ids.some((id) => ["queued", "downloading", "processing"].includes(S.tdr[id]));
const tdrDlLanding = (ids) => ids.some((id) =>
  S.tdr[id] === "finished" && !S.tdrSeen.tracks[id]?.lib && !S.tdrSeen.albums[id]?.inLibrary);

function tdrWatchShown() {
  clearTimeout(tdrShownTimer);
  const ids = tdrShownIds();
  const busy = tdrDlBusy(ids);
  const was = tdrWhere();
  if (tdrLanding.where !== was || busy) tdrLanding = { where: was, since: Date.now() };
  if (!busy && !(tdrDlLanding(ids) && Date.now() - tdrLanding.since < 30 * 60000)) return;
  const loadedAt = S.status?.loadedAt;
  tdrShownTimer = setTimeout(() => tdrCheckShown(ids, busy, was, loadedAt), busy ? 5000 : 20000);
}

async function tdrCheckShown(ids, busy, was, loadedAt) {
  // (the library read again since the search's results: its own as well as Tidal's, so a song just
  // downloaded shows as yours at the top, the search still open, 2026-11-16. By when the results came,
  // not when this was set: the minute's status poll may have seen the re-read first)
  const still = () => tdrWhere() === was && !$("#tabBrowse").hidden;
  if (!still()) return;
  try {
    const st = await api("/api/tidarr/states", { ids });
    for (const [id, s] of Object.entries(st)) { if (s) S.tdr[id] = s; else delete S.tdr[id]; }
    if (!busy) await pollStatus();            // (has Plex scanned them in? pollStatus forgets the stale pages)
  } catch { return; }
  if (!still()) return;
  const reread = S.status?.loadedAt !== (tdrOnPage() ? loadedAt : S.tdrFind?.at ?? loadedAt);
  if (tdrOnPage()) renderBrowse($("#brBody").scrollTop);
  else if (reread) { S.tdrFind.d = null; renderBrowse($("#brBody").scrollTop); }
  else tdrFindRender();
}

// Back on screen (the phone app brought back, its screen on again, the tab shown again): a page
// away from the screen doesn't get its timers, and a download can finish while it's away, so the
// downloads on screen are caught up with at once and followed for another half hour (2026-11-17).
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !$("#tabBrowse") || $("#tabBrowse").hidden || !S.br?.stack?.length) return;
  if (!tdrOnPage() && !$("#brTidal")) return;        // (Tidal's results aren't on the page at all)
  const ids = tdrShownIds();
  const busy = tdrDlBusy(ids);
  if (!ids.length || (!busy && !tdrDlLanding(ids))) return;
  clearTimeout(tdrShownTimer);
  const was = tdrWhere();
  tdrLanding = { where: was, since: Date.now() };
  tdrCheckShown(ids, busy, was, S.status?.loadedAt);
});

// Tidal's own embeddable player, docked above StormAmp's, for a 30-second preview: Tidal lets
// other apps play only previews, and its embed signs in only through Nostr, not a Tidal
// account; whole songs are Open in Tidal. It's started by message (it takes {"commandName":
// "play"} from the page it's in, and reports {"paused", "currentTime", ...} back), so one
// click plays. One player at a time: opening it pauses StormAmp's, and StormAmp playing
// again closes it.
let tdrEmbedTimer = null;
function tdrEmbed(kind, id, title) {
  // (not in the Android app: Android gives its bridge, window.StormAmpApp, to every frame in the page, whatever
  // site it's from, so no other site's frame is ever put in it there - Tidal opens instead, audit 2026-11-17)
  if (window.StormAmpApp) return void window.open(`https://listen.tidal.com/${kind}/${encodeURIComponent(id)}`, "_blank", "noopener");
  let el = $("#tdrEmbed");
  if (!el) { el = document.createElement("div"); el.id = "tdrEmbed"; document.body.appendChild(el); }
  if (curTrack() && !audio.paused) togglePlay();
  el.className = "tdr-embed " + kind;
  el.style.bottom = ($("#player").hidden ? 0 : $("#player").offsetHeight) + 8 + "px";   // (just above StormAmp's player)
  el.innerHTML = `<div class="tdr-embed-bar"><span class="small">${esc(title)}</span>` +
    `<a class="find-link" href="https://listen.tidal.com/${kind}/${encodeURIComponent(id)}" target="_blank" rel="noopener">Open in Tidal ↗</a>` +
    `<button class="ghost" data-close title="Close Tidal's player" aria-label="Close Tidal's player">✕</button></div>` +
    `<iframe src="https://embed.tidal.com/${kind}s/${encodeURIComponent(id)}" allow="autoplay; encrypted-media" title="Tidal's player"></iframe>`;
  el.querySelector("[data-close]").onclick = () => el.remove();
  // ask it to play until it says it is (its player isn't listening as soon as the page loads)
  const frame = el.querySelector("iframe");
  let tries = 0;
  clearInterval(tdrEmbedTimer);
  tdrEmbedTimer = setInterval(() => {
    if (!frame.isConnected || frame.dataset.playing || ++tries > 20) return clearInterval(tdrEmbedTimer);
    frame.contentWindow?.postMessage(JSON.stringify({ commandName: "play" }), "https://embed.tidal.com");
  }, 500);
}
window.addEventListener("message", (ev) => {
  const frame = $("#tdrEmbed iframe");
  if (ev.origin !== "https://embed.tidal.com" || !frame || ev.source !== frame.contentWindow) return;
  let d = ev.data;
  try { if (typeof d === "string") d = JSON.parse(d); } catch { return; }
  if (d && d.paused === false) frame.dataset.playing = "1";
});
for (const dk of decks) dk.el.addEventListener("play", () => $("#tdrEmbed")?.remove());

// pull down to refresh (touch screens, as the library): each sync page read again now, from both sides - a
// playlist copied to the service with its copy there read too (as Check), one brought back to Plex from the
// service, one synced both ways (Refresh Songs), and the list of playlists from Plex and the service (2026-11-22)
function tdPullWhat() {
  if (!S.td || !S.td.st?.signedIn || $("#viewTidal").hidden) return null;
  return S.tdPid ? "the songs" : "the playlists";
}
function tdPullBusy() {
  const N = sv().name, pid = S.tdPid;
  return pid?.startsWith("both:") ? `Reading Plex and ${N}…` : S.td?.back ? `Reading ${N}…`
    : pid ? `Reading Plex and the ${N} copy…` : `Reading your playlists in Plex and on ${N}…`;
}
async function tdPull() {
  const N = sv().name, pid = S.tdPid, svc = S.td?.svc;
  try {
    if (pid?.startsWith("both:")) {
      const lid = pid.slice(5), st = await api(tdApi());
      if (S.tdPid !== pid || S.td?.svc !== svc) return;
      S.td.st = st;
      const L = st.both?.links[lid];
      if (L?.at) await bwSongsLoad(lid, L.at, true); else bwPage();
    } else if (S.td.back) {
      await bkAgain();
      toast(`Read from ${N} just now`);
    } else if (pid && S.td.songs) {
      const [st, d] = await Promise.all([api(tdApi()), api(tdApi(`/songs/${encodeURIComponent(pid)}?check=1`))]);
      if (S.tdPid !== pid || S.td?.svc !== svc) return;
      S.td.st = st; S.td.songs = d;
      tdSongsPage();
      tdWatch();
      toast(st.running ? `Read from Plex (the ${N} copy isn't read while it syncs)` : `Read from Plex and ${N} just now`);
    } else {
      // (the list: Plex's and the service's playlists read again, and each Both Ways one read now, its row saying
      // what's changed since its last sync - songs added on the service didn't show here till the next sync)
      // (every sync - copies, brought back, both ways - read now: Service.refresh_all; each row then says what
      // the next sync would change, till that playlist syncs again)
      // (started, then followed: each row filled in as its playlist is read - Both Ways first - the tip saying how far)
      S.playlists = await api("/api/playlists");
      if (S.tdPid || S.td?.svc !== svc) return;
      S.tdListsFresh = true;
      S.tdScroll = 0;
      await tidalRender();
      if (typeof bwExtAgain === "function") bwExtAgain();
      const tip = $("#viewTidal > .br-pull");
      let now = await api(tdApi("/refresh"), {});
      for (;;) {
        if (S.tdPid || S.td?.svc !== svc) return;          // (moved on: it carries on at the server, unwatched)
        tdNoteLive(svc, S.td.st, now);
        tdLiveRows();
        if (!now.running) break;
        if (tip && now.total) tip.textContent = `Reading ${Math.min(now.done + 1, now.total)} of ${now.total}${now.title ? `: ${now.title}` : ""}…`;
        await new Promise((r) => setTimeout(r, 1500));
        now = await api(tdApi("/refresh"));
      }
      if (now.error) throw new Error(now.error);
      const bad = [...Object.values(now.copies || {}), ...Object.values(now.back || {}), ...Object.values(now.both || {})].filter((x) => x.error).length;
      toast(bad ? `Read just now: ${plural(bad, "playlist")} couldn't be read (said on each)` : "Every synced playlist read just now", bad ? 8000 : 3000);
    }
  } catch (e) { toast(`Couldn't refresh: ${e.message}`, 8000); }
}
pullToRefresh($("#viewTidal"), (tip) => $("#viewTidal").prepend(tip), tdPullWhat, tdPullBusy, tdPull);
