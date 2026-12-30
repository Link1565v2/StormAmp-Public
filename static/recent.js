"use strict";
// Library › Recently Downloaded (the owner's only; app.py /api/recent, recent.py).
// What StormAmp has had Tidarr download lately, newest first, each row with a way straight into
// its info so its song, album and artist details can be fixed while it's fresh.
//
// The row sits at the top of the Library page beside Following and Made for You; the page itself
// is a level in the same browse trail (renderBrowse in app.js hands the "rd..." views here), so
// Back works as it does everywhere else.
//
// Nothing here shows for anyone but the owner: the row isn't drawn (S.server), and the server
// answers 403 regardless.
const RD = { d: null, days: 30 };
const RD_DAYS_KEY = "ppe.rd.days";

try { const n = +localStorage.getItem(RD_DAYS_KEY); if (n > 0) RD.days = n; } catch { /* private window */ }

function rdRow() {
  if (!S.server || S.pickFor || S.offline || !playerBrowse()) return "";
  return `<div class="br-row rd-row" data-rd-open><span class="art round rd-ico">↓</span><div class="meta"><div>Recently Downloaded</div>` +
    `<div class="muted small">What Tidarr has brought in lately, ready to have its details fixed</div></div><span class="chev">›</span></div>`;
}

// the page (renderBrowse in app.js hands this view here)
async function rdRender(cur) {
  const want = S.br.seq;
  const d = await api(`/api/recent?days=${encodeURIComponent(RD.days)}`);
  if (S.br.seq === want) RD.d = d;
  return rdPage(d);
}

const rdWhen = (at) => {
  // (calendar days on this device, not 24-hour spans: 10 last night is Yesterday at 9 this morning)
  const d = new Date(at * 1000), now = new Date();
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return days <= 0 ? `Today, ${time}` : days === 1 ? `Yesterday, ${time}`
    : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

// Edit Info: straight into the owner's editor (editinfo.js EditInfo.open, which takes the Plex
// ratingKey of a song, album or artist). Without it, the item's Get Info dialog instead.
function rdEditFn() {
  const E = window.EditInfo;
  return E && typeof E.open === "function" && (typeof E.can !== "function" || E.can()) ? E.open : null;
}

function rdItem(it) {
  const needs = (it.needs || []).map((n) => `<span class="rd-need">${esc(n)}</span>`).join("");
  const kind = it.kind === "album" ? "Album" : "Song";
  const bits = [kind + (it.tracks ? ` · ${it.tracks} song${it.tracks === 1 ? "" : "s"}` : ""), rdWhen(it.at)];
  if (it.by) bits.push(`asked for by ${esc(it.by)}`);
  if (it.year) bits.push(String(it.year));
  const waiting = !it.key
    ? `<span class="rd-wait">${esc(it.error ? "Tidarr couldn't get it"
      : it.state === "downloading" ? "Downloading…" : it.state === "queued" ? "Waiting in Tidarr"
        : it.state === "processing" ? "Tidarr is finishing it" : "Not in Plex yet")}</span>`
    : "";
  return `<li class="rd-item${it.key ? "" : " rd-pending"}" data-rd-id="${esc(it.id)}">
    ${art(it.thumb)}
    <div class="rd-meta">
      <div class="rd-title">${it.kind === "album" ? "" : mvTag({ ratingKey: it.key })}${esc(it.title || `Tidal ${it.kind} ${it.id}`)}${needs}</div>
      <div class="muted small">${bits.filter(Boolean).join(" · ")}</div>
    </div>
    <div class="rd-btns">${waiting}
      ${it.key ? `<button type="button" class="ghost small" data-rd-edit="${esc(it.key)}" data-rd-kind="${esc(it.editKind || "")}">Edit Info</button>` : ""}
      ${it.albumKey ? `<button type="button" class="ghost small" data-rd-open-lib="${esc(it.albumKey)}" data-rd-focus="${esc(it.editKind === "track" ? it.key : "")}" data-label="${esc(it.title || "")}">Open In Library</button>` : ""}
    </div></li>`;
}

function rdPage(d) {
  const choices = [...(d.choices || [7, 30, 90]), d.keepDays || 60];
  const btns = choices.map((n, i) => `<button type="button" class="ghost small${n === d.days ? " on" : ""}" data-rd-days="${n}">` +
    `${i === choices.length - 1 ? "All" : n + " Days"}</button>`).join("");
  const needs = (d.items || []).filter((x) => (x.needs || []).length).length;
  const head = arHead(`<span class="art round big rd-ico">↓</span>`, "Recently Downloaded", `<div class="muted small">${!d.tidarr ? "Tidarr isn't set up on this server (Settings › Self-Hosted Services), so there's nothing to list yet."
      : d.items.length ? `${d.items.length} download${d.items.length === 1 ? "" : "s"}${needs ? `, ${needs} missing something` : ""}. ` +
        `What StormAmp downloaded with Tidarr is kept ${d.keepDays} days.` : ""}</div>`, btns, "", (d.items || []).length ? {} : { find: false });
  if (!(d.items || []).length) {
    return head + `<p class="muted">Nothing downloaded with StormAmp in that time. Music copied into the library by hand, or ` +
      `downloaded in Tidarr itself, isn't listed here.</p>`;
  }
  // (Only Songs With Videos, app.js: the songs, and the albums with one on them)
  const items = !mvBr() ? d.items : d.items.filter((it) => it.kind === "album" ? it.albumKey && MVS.albums?.has(String(it.albumKey)) : mvHas({ ratingKey: it.key }));
  return head + (items.length ? `<ul class="rd-list">${items.map(rdItem).join("")}</ul>` : `<p class="muted">Nothing downloaded in that time has a music video.</p>`);
}

// clicks on these pages (before app.js's own for the library, which knows nothing of them)
$("#brBody").addEventListener("click", (ev) => {
  const t = ev.target;
  const stop = () => { ev.preventDefault(); ev.stopPropagation(); };
  if (t.closest("[data-rd-open]")) { stop(); return brGo({ view: "rdList", label: "Recently Downloaded" }); }
  const day = t.closest("[data-rd-days]");
  if (day) {
    stop();
    RD.days = +day.dataset.rdDays;
    try { localStorage.setItem(RD_DAYS_KEY, String(RD.days)); } catch { /* private window */ }
    return renderBrowse(0);
  }
  const ed = t.closest("[data-rd-edit]");
  if (ed) {
    stop();
    const fn = rdEditFn();
    if (fn) return fn(ed.dataset.rdEdit);
    if (typeof showInfo === "function") return showInfo(ed.dataset.rdEdit);
    return toast("Couldn't open that one's info", 4000);
  }
  const lib = t.closest("[data-rd-open-lib]");
  if (lib) {
    stop();
    const focus = lib.dataset.rdFocus || undefined;
    return brGo({ view: "album", key: lib.dataset.rdOpenLib, label: lib.dataset.label || "Album", focus });
  }
});
