"use strict";
// Books: audiobooks from Audiobookshelf (audiobooks.py). The owner gives StormAmp the
// Audiobookshelf server's address; then everyone signs in with their own Audiobookshelf
// account, so their books and where they're up to are their own. A book plays as queue
// tracks (one per audio file: ratingKey "abs-…", `book` its id, `start` where the file
// starts in the book), on any player, and where it's up to goes back to Audiobookshelf from
// the players' Now Playing reports.
//
// Read-along text (readalong.py): a book's words with their times, made on request by the
// owner (the book's page) on the transcriber (transcriber/), shown as it's read in Now
// Playing's Lyrics tab (player.js renderLyrics).
//
// Pages (S.bk.page): "home" (part way through, then the library: its books or its series,
// S.bk.view; or what a search found, S.bk.q), "series" (S.bk.id), "book" (S.bk.id).
//
// Downloads (offline.js): a book's page downloads it (its audio files, and its EPUB or PDF) to
// this device, to listen to or read with no connection. With none, Books shows the downloaded
// books, and where they're up to is kept here and sent to Audiobookshelf once there's one.

// A few little easter eggs: for anyone with one of these first names (the Plex user signed in,
// or the Audiobookshelf one), Books is called a book pun on it (BrookeTok, as in BookTok).
const BK_PUNS = {
  Audrey: "Audreybooks",   // audiobooks
  Shelby: "Bookshelby",    // bookshelf (and Audiobookshelf)
  Brooke: "BrookeTok",     // BookTok
  Paige: "Paigeturner",    // page-turner
  Ella: "NovElla",         // novella
  Rory: "Rory Time",       // story time
  Reid: "Reid-Along",      // read-along
  Reed: "Reed-Along",
  Libby: "Libby-rary",     // library
  Tom: "Tomes",            // tomes
};
const bkPun = () => {
  for (const n of [S.user?.name, S.bk?.st?.on && S.bk.st.user, S.bk?.user]) {
    const k = Object.keys(BK_PUNS).find((x) => new RegExp(`^${x}\\b`, "i").test(String(n || "").trim()));
    if (k) return BK_PUNS[k];
  }
  return "";
};
const bkName = () => bkPun() || "Books";
function bkNameShow() {
  const b = document.querySelector('button[data-app="books"]'); if (!b) return;
  const n = bkName(), l = b.querySelector(".ms-l");
  if (l && l.textContent !== n) l.textContent = n;
  b.setAttribute("aria-label", n);
}
S.bk = { page: "home", id: null, lib: null, view: "books", q: "", sort: { books: "title", series: "name", mine: "picked" }, mine: new Set(), mineSer: "", more: 0, st: null, note: "", seq: 0 };
bkNameShow();
try { const v = localStorage.getItem("ppe.bkView"); if (v === "series" || v === "mine") S.bk.view = v; } catch {}
try { S.bk.lib = localStorage.getItem("ppe.bkLib") || S.bk.lib; } catch {}   // (the library chosen last; checked once the list's known)

const BK_PLAY = `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z"/></svg>`;
const bkArt = (id, s, cls = "") => id ? `<img class="art ${cls}" loading="lazy" decoding="async" alt="" src="/api/thumb?a=abs-${encodeURIComponent(id)}&s=${s}">` : `<span class="art ${cls}"></span>`;
const bkAudio = (b) => b.audio ?? !!b.tracks?.length;
const bkFmt = (f) => (f || "").toUpperCase();
const fmtSize = (n) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
// (an ebook only: how far they've read)
const bkPct = (b) => bkAudio(b) ? b.progress || 0 : b.ebookProgress || 0;
const bkGoing = (b) => !b.finished && (bkAudio(b) ? b.at > 0 : (b.ebookProgress || 0) > 0);
const bkLeft = (b) => {
  if (!bkAudio(b)) return b.finished ? "Finished" : b.ebookProgress > 0 ? `${Math.floor(b.ebookProgress * 100)}% read` : `Ebook${b.ebook ? ` (${bkFmt(b.ebook)})` : ""}`;
  const left = Math.max(0, (b.duration || 0) - (b.at || 0));
  return b.finished ? "Finished" : b.at > 0 ? `${fmtLong(left * 1000)} left` : fmtLong((b.duration || 0) * 1000);
};
const bkBar = (b) => bkGoing(b)
  ? `<span class="bk-bar" title="${Math.round(bkPct(b) * 100)}%"><i style="width:${Math.min(100, bkPct(b) * 100).toFixed(1)}%"></i></span>` : "";
const BK_READ = `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5.5c3-1.3 6-1.3 9 .5 3-1.8 6-1.8 9-.5v13c-3-1.3-6-1.3-9 .5-3-1.8-6-1.8-9-.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 6v13" stroke="currentColor" stroke-width="2"/></svg>`;
// My Books' stars: a book's (on every list), and a whole series' (on when all its books are in)
const bkStar = (id) => { const on = S.bk.mine.has(id);
  return `<button type="button" class="bk-star${on ? " on" : ""}" data-bkstar="${esc(id)}" aria-pressed="${on}" aria-label="${on ? "In My Books" : "Add to My Books"}" title="${on ? "In My Books: tap to take it off" : "Add to My Books"}">${on ? "★" : "☆"}</button>`; };
const bkSerOn = (ids) => ids.length > 0 && ids.every((i) => S.bk.mine.has(i));
const bkSerSome = (ids) => ids.some((i) => S.bk.mine.has(i));
const bkStarSeries = (sid, ids, label = false) => { const on = bkSerOn(ids), some = !on && bkSerSome(ids);
  const t = on ? "The whole series is in My Books: tap to take it off" : "Add the whole series to My Books";
  return `<button type="button" class="bk-star bk-star-ser${on ? " on" : some ? " some" : ""}" data-bkstarser="${esc(sid)}" data-ids="${esc(ids.join(" "))}" aria-pressed="${on}" aria-label="${on ? "Series in My Books" : "Add Series to My Books"}" title="${t}">${on ? "★" : "☆"}${label ? `<span class="bk-mine-l">${on ? "Series in My Books" : "Add Series to My Books"}</span>` : ""}</button>`; };
// a book in a list; `inSeries`: on its series' page (its place in it, not the series again)
const bkRow = (b, inSeries = false) => `<div class="br-row bk-row" data-book="${esc(b.id)}">${bkArt(b.id, 120)}` +
  `<div class="meta"><div>${inSeries && b.seq ? `<span class="bk-seq">${esc(b.seq)}</span>` : ""}${esc(b.title)}</div>` +
  `<div class="muted small">${esc([b.author, !inSeries && b.series].filter(Boolean).join(" · "))}${b.ebook && bkAudio(b) ? ` <span class="bk-tag" title="It has an ebook too">${esc(bkFmt(b.ebook))}</span>` : ""}</div>` +
  `<div class="muted small bk-sub">${bkBar(b)}${esc(bkLeft(b))}</div></div>` +
  (bkAudio(b) ? `<button class="play" data-bkplay="${esc(b.id)}" title="${bkGoing(b) ? "Resume" : "Play"}" aria-label="${bkGoing(b) ? "Resume" : "Play"}">${BK_PLAY}</button>`
    : `<button class="play" data-bkplay="${esc(b.id)}" title="${bkGoing(b) ? "Carry on reading" : "Read"}" aria-label="${bkGoing(b) ? "Carry on reading" : "Read"}">${BK_READ}</button>`) +
  bkStar(b.id) + `<span class="chev">›</span></div>`;
const bkSeriesSub = (s) => [plural(s.count, "book"), s.done ? (s.done === s.count ? "all finished" : `${s.done} finished`) : s.going ? "started" : ""].filter(Boolean).join(" · ");
const bkSeriesRow = (s) => `<div class="br-row bk-row" data-bkseries="${esc(s.id)}">${bkArt(s.cover, 120)}` +
  `<div class="meta"><div>${esc(s.name)}</div><div class="muted small">${esc(bkSeriesSub(s))}</div>` +
  `<div class="muted small">${esc(s.duration ? fmtLong(s.duration * 1000) : "")}</div></div>${s.books?.length ? bkStarSeries(s.id, s.books) : ""}<span class="chev">›</span></div>`;

// to the Books pages (from the mode buttons, or back/forward: `place`)
async function goBooks(place) {
  if (!(await confirmLeave())) return false;
  if (S.app !== "play") await setApp("play", true);
  if (S.app !== "play") return false;              // (the editor's changes were kept)
  S.ed = null; S.imp = null; S.pv = null; S.pickFor = null;
  $("#drawer").hidden = true;
  if (place) Object.assign(S.bk, { page: place.page || "home", id: place.id || null, q: place.q || "", lib: place.lib || S.bk.lib,
    view: place.view || S.bk.view });
  else Object.assign(S.bk, { page: "home", id: null, q: "" });
  renderPlaylists();
  setView("viewBooks");
  return true;
}
const bkGo = (page, id) => { S.bk.page = page; S.bk.id = id; setView("viewBooks"); };

async function booksRender() {
  const page = $("#bkPage"), want = `${S.bk.page}:${S.bk.id}`;
  if (!page.firstChild || page.dataset.shown !== want) page.innerHTML = `<p class="muted">Loading…</p>`;
  page.dataset.shown = want;
  if (noServer()) return bkOfflineRender(page, want);
  try {
    S.bk.st = await api("/api/books");
    if (!S.bk.st.on) S.bk.user = "";
    bkNameShow();
    if (S.bk.st.allowed === false) return void (page.innerHTML = `<div class="bk-page-in"><h2>${bkName()}</h2><p>Books isn't turned on for you. Ask whoever runs this StormAmp.</p></div>`);
    if (!S.bk.st.url) return void (page.innerHTML = bkSetupPage());
    if (!S.bk.st.on) return void (page.innerHTML = bkSigninPage());
    if (S.bk.page !== "audible") {
      try { S.bk.mine = new Set((await api("/api/books/shelf?ids=1")).ids); } catch {}
    }
    if (S.bk.page === "book") await bkFlush();
    const html = S.bk.page === "audible" ? await bkAudiblePage()
      : S.bk.page === "book" ? bkBookPage(await bkFresh(S.bk.id))
      : S.bk.page === "series" ? bkSeriesPage(await api(`/api/books/series/${encodeURIComponent(S.bk.lib)}/${encodeURIComponent(S.bk.id)}`))
      : await bkHomePage();
    if (page.dataset.shown !== want) return;
    page.innerHTML = html;
    if (S.bk.page === "home") await bkFill(true);
    if (S.bk.page === "book") { bkReadFill(S.bk.id); bkDlPaint(); bkTocFill(S.bk.book); }
  } catch (e) {
    // (the server out of reach, and books downloaded here: those)
    if (!e.status && Offline.books().length) return bkOfflineRender(page, want);
    bkFailed(page, want, e);
  }
}

// ---- downloads (offline.js): a book's audio files and its EPUB or PDF, on this device
const bkDlId = (id) => "bk-" + id;
// a fresh copy of a book from Audiobookshelf; a downloaded one's stored copy follows it
async function bkFresh(id) {
  const b = await api(`/api/books/item/${encodeURIComponent(id)}`);
  if (Offline.book(id)) Offline.refreshBook(b);
  return b;
}
// places kept here with no connection: to Audiobookshelf first (so what's fetched next has them)
async function bkFlush() { if (await Offline.flushPlaces().catch(() => 0)) await new Promise((r) => setTimeout(r, 1500)); }
const bkDlEntry = (b) => ({ id: bkDlId(b.id), kind: "book", ref: b.id, title: b.title, tracks: b.tracks, book: b });
function bkDlBtn(b) {
  if (!b.tracks.length && !["epub", "pdf"].includes(b.ebookFile?.format)) return "";
  if (!Offline.can && !Offline.book(b.id)) return "";   // (a web browser can't download; one it already has: shown, to remove)
  return `<button type="button" id="bkDl" class="ghost dl-btn" data-bkdl title="Keep it on this device, to listen to or read with no connection">↓ Download</button>`;
}
function bkDlPaint() {
  const b = S.bk.book, btn = $("#bkDl"); if (!b || !btn || S.bk.page !== "book") return;
  const st = dlState(bkDlId(b.id), b.tracks);
  dlPaint(btn, bkDlId(b.id), st);
  btn.title = st.stored && !st.stale ? "On this device: click to remove it" : "Keep it on this device, to listen to or read with no connection";
  btn.disabled = noServer() && !st.stored;
}
Offline.onChange(() => {
  document.body.classList.toggle("offline-books", Offline.books().length > 0);
  if (booksShown()) bkDlPaint();
});
// pictures of downloaded books, from the device (with no connection, the server's aren't there)
async function bkLocalArt(root) {
  for (const img of root.querySelectorAll("img.art")) {
    const m = /[?&]a=abs-([^&]+)/.exec(img.getAttribute("src") || ""); if (!m) continue;
    const u = await Offline.artUrl("abs-" + decodeURIComponent(m[1]));
    if (u) img.src = u;
  }
}
// with no connection: the downloaded books, or one of them
async function bkOfflineRender(page, want) {
  const kept = Offline.books();
  let html;
  if (S.bk.page === "book" && Offline.book(S.bk.id)) {
    html = bkBookPage(Offline.book(S.bk.id).book);
  } else {
    S.bk.page = "home"; S.bk.id = null;
    html = `<div class="bk-head"><h2>${bkName()}</h2><span class="muted small">No connection: the books downloaded here</span></div>` +
      (kept.length ? `<div class="bk-list">${kept.map((l) => bkRow(l.book)).join("")}</div>` : `<p class="muted">No books are downloaded on this device.</p>`);
  }
  if (page.dataset.shown !== want && page.dataset.shown !== `${S.bk.page}:${S.bk.id}`) return;
  page.dataset.shown = `${S.bk.page}:${S.bk.id}`;
  page.innerHTML = html;
  for (const x of page.querySelectorAll("[data-bkstar], [data-bkstarser]")) x.remove();   // (My Books needs a connection)
  bkDlPaint();
  if (S.bk.page === "book") bkTocFill(S.bk.book);   // (from the EPUB downloaded here)
  bkLocalArt(page);
}
function bkFailed(page, want, e) {
  if (page.dataset.shown !== want) return;
  if (e.data?.books === "signin") { S.bk.st = { ...(S.bk.st || {}), on: false }; S.bk.note = "!" + e.message; return void (page.innerHTML = bkSigninPage()); }
  page.innerHTML = `<p class="notice bad">${esc(e.message)}</p><p><button type="button" data-bkretry>Try Again</button></p>`;
}
function bkNote() {
  const n = S.bk.note; S.bk.note = "";
  return n ? `<p class="notice ${n.startsWith("!") ? "bad" : "good"}">${esc(n.replace(/^!/, ""))}</p>` : "";
}

// ---- set up (the owner: where Audiobookshelf is) and signing in (each person, their own)
function bkSetupPage() {
  if (!S.bk.st.owner) return `<div class="bk-page-in"><h2>${bkName()}</h2><p>Audiobooks from Audiobookshelf aren't set up on this StormAmp yet: ask whoever runs it.</p></div>`;
  return `<div class="bk-page-in"><h2>${bkName()}</h2>${bkNote()}
    <p>Play your audiobooks from <a href="https://www.audiobookshelf.org" target="_blank" rel="noopener">Audiobookshelf</a> here, on any of your players, and carry on where you left off in its own apps. Give StormAmp your Audiobookshelf server's address (its usual port is 13378; leave the port empty for an address that has none, like https://books.example.com); then everyone signs in with their own Audiobookshelf account.</p>
    <form class="bk-form" data-bkform="setup">
      <div class="td-row"><label for="bkUrl">Address</label>${urlBox("bkUrl", "", { placeholder: "192.168.1.20", label: "Audiobookshelf's address", cls: "td-grow", port: "13378" })}</div>
      <p><button class="primary" type="submit">Connect</button></p></form></div>`;
}
function bkSigninPage() {
  const st = S.bk.st;
  return `<div class="bk-page-in"><h2>${bkName()}</h2>${bkNote()}
    <p>Sign in with your own Audiobookshelf account: your books, and where you're up to in them, are yours. StormAmp doesn't keep your password, only Audiobookshelf's sign-in.</p>
    <form class="bk-form" data-bkform="signin" autocomplete="on">
      <p class="muted small">Audiobookshelf at ${esc(st.url)}</p>
      <div class="td-row"><label for="bkUser">User name</label><input id="bkUser" name="username" class="td-grow" autocomplete="username" spellcheck="false" value="${esc(st.user || "")}" required></div>
      <div class="td-row"><label for="bkPass">Password</label><input id="bkPass" name="password" type="password" class="td-grow" autocomplete="current-password" required></div>
      <p><button class="primary" type="submit">Sign In</button></p></form>
    ${st.owner ? `<p class="muted small">Another Audiobookshelf server? <button type="button" class="link-btn" data-bkforget>Disconnect This One</button> (everyone signs in again).</p>` : ""}</div>`;
}
$("#bkPage").addEventListener("submit", async (ev) => {
  const f = ev.target.closest("form[data-bkform]"); if (!f) return;
  ev.preventDefault();
  const btn = f.querySelector("button[type=submit]"); btn.disabled = true;
  try {
    if (f.dataset.bkform === "setup") {
      const url = urlBoxValue(f.querySelector("#bkUrl"));
      if (!url) throw new Error("Type Audiobookshelf's address");
      await api("/api/books/setup", { url });
      S.bk.note = "Connected to Audiobookshelf ✓ Now sign in with your Audiobookshelf account.";
    } else {
      const pass = f.querySelector("#bkPass");
      await api("/api/books/signin", { username: f.querySelector("#bkUser").value, password: pass.value });
      pass.value = "";
    }
  } catch (e) {
    // (said in the form, which stays as it was typed: drawing the page again emptied it. The user's rule, 23 Dec 2026)
    btn.disabled = false;
    if (!f.isConnected) return;
    let p = f.querySelector(".bk-err");
    if (!p) { p = document.createElement("p"); p.className = "notice bad bk-err"; f.prepend(p); }
    p.textContent = e.message;
    return;
  }
  btn.disabled = false;
  booksRender();
});

// ---- home: what they're part way through, then their library (books or series) or a search.
// The list below the tools is filled on its own (bkFill), so searching, sorting and
// switching books / series leave the rest of the page as it is.
async function bkHomePage() {
  const h = await api("/api/books/home");
  S.bk.user = h.user || ""; bkNameShow();
  // (more than one: All Libraries, every one of them as one list, first; and theirs till they choose)
  const many = h.libraries.length > 1;
  if (!(many && S.bk.lib === "all") && !h.libraries.some((l) => l.id === S.bk.lib)) S.bk.lib = many ? "all" : h.libraries[0]?.id || null;
  S.bk.libs = h.libraries;
  const libs = many ? `<select id="bkLib" aria-label="Library">${[{ id: "all", name: "All Libraries" }, ...h.libraries].map((l) => `<option value="${esc(l.id)}" ${l.id === S.bk.lib ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select>` : "";
  return `<div class="bk-head"><h2>${bkName()}</h2><span class="muted small">Signed in to Audiobookshelf as ${esc(h.user)} · <button type="button" class="link-btn" data-bksignout>Sign Out</button>${S.bk.st.audible || S.bk.st.owner ? ` · <button type="button" class="link-btn" data-bkgo="audible" title="Link your Audible account: its books download into the library">Audible</button>` : ""}</span></div>${bkNote()}` +
    (h.going.length ? `<h4 class="br-sec">Continue listening</h4><div class="bk-list">${h.going.map((b) => bkRow(b)).join("")}</div>` : "") +
    (Offline.books().length ? `<h4 class="br-sec">On This Device</h4><div class="bk-list">${Offline.books().map((l) => bkRow(l.book)).join("")}</div>` : "") +
    (S.bk.lib ? `<div class="bk-tools"><h4 class="br-sec" id="bkCount"></h4>${libs}` +
      `<div class="seg bk-view" role="group" aria-label="Show"><button type="button" data-bkview="books">Books</button><button type="button" data-bkview="series">Series</button><button type="button" data-bkview="mine">My Books</button></div>` + (typeof vmBtn === "function" ? vmBtn("books") : "") +
      `<select id="bkSort" aria-label="Sort"></select><select id="bkMineSer" aria-label="Series" hidden></select>` +
      `<input id="bkFind" type="search" placeholder="Title, author, narrator or series" value="${esc(S.bk.q)}">` +
      (h.admin ? bkScanBtn() : "") + `</div>` +
      `<div id="bkResults" class="bk-results"></div>`
      : `<p class="muted">Your Audiobookshelf account has no book libraries.</p>`);
}
const BK_SORTS = { books: [["title", "Title"], ["author", "Author"], ["added", "Recently added"]],
  series: [["name", "Name"], ["recent", "Newest book"], ["added", "Recently added"]],
  mine: [["picked", "Recently picked"], ["title", "Title"], ["author", "Author"]] };
// a book's series, from its list entry ("Road Saga #1, Other #2.5"): [{name, seq}]
const bkSeriesOf = (b) => String(b.series || "").split(/,\s+/).filter(Boolean).map((x) => {
  const m = x.match(/^(.*?)(?:\s+#([\d.]+))?$/); return { name: m[1].trim(), seq: m[2] || "" }; });
const bkCmp = (a, b) => String(a || "").localeCompare(String(b || ""), undefined, { numeric: true, sensitivity: "base" });
// the list: the library's books or series, or what the search found. `first`: as the page
// opens (no "updating" dim). Answers that come back out of order are dropped.
async function bkFill(first = false) {
  const box = $("#bkResults"); if (!box || !S.bk.lib) return;
  const seq = ++S.bk.seq, q = S.bk.q, view = S.bk.view, lib = encodeURIComponent(S.bk.lib);
  const mine = view === "mine", searching = !mine && q.length >= 2;     // (My Books: its search only looks in it)
  for (const b of document.querySelectorAll("#bkPage [data-bkview]")) b.classList.toggle("on", !searching && b.dataset.bkview === view);
  const sort = $("#bkSort"), find = $("#bkFind");
  sort.hidden = searching || (mine && !!S.bk.mineSer);
  const serSel = $("#bkMineSer"); if (serSel) serSel.hidden = !mine;
  if (find) find.placeholder = mine ? "Search My Books" : "Title, author, narrator or series";
  sort.innerHTML = BK_SORTS[view].map(([v, l]) => `<option value="${v}" ${S.bk.sort[view] === v ? "selected" : ""}>${l}</option>`).join("");
  if (!first) box.classList.add("bk-dim");
  try {
    if (mine) {
      const r = await api("/api/books/shelf");
      if (seq !== S.bk.seq || !document.body.contains(box)) return;
      const qm = TF.matcher(q), by = S.bk.sort.mine;   // (qm: the Library search's spelling rules, textfold.js)
      S.bk.mine = new Set(r.books.map((b) => b.id).concat(r.gone || []));
      // the series in it, for the filter (a series chosen: its books in order)
      const names = [...new Set(r.books.flatMap((b) => bkSeriesOf(b).map((x) => x.name)))].sort(bkCmp);
      if (S.bk.mineSer && S.bk.mineSer !== "-" && !names.includes(S.bk.mineSer)) S.bk.mineSer = "";
      if (serSel) {
        serSel.innerHTML = `<option value="">All series</option>` + names.map((n) => `<option value="${esc(n)}"${n === S.bk.mineSer ? " selected" : ""}>${esc(n)}</option>`).join("")
          + `<option value="-"${S.bk.mineSer === "-" ? " selected" : ""}>Not in a series</option>`;
        serSel.hidden = !names.length;
        sort.hidden = !!S.bk.mineSer;
      }
      const ser = S.bk.mineSer, seqIn = (b) => parseFloat((bkSeriesOf(b).find((x) => x.name === ser) || {}).seq) || 0;
      let list = r.books.filter((b) => (!qm || qm(b.title, b.author, b.narrator, b.series))
        && (!ser || (ser === "-" ? !bkSeriesOf(b).length : bkSeriesOf(b).some((x) => x.name === ser))));
      if (ser && ser !== "-") list = [...list].sort((a, b) => seqIn(a) - seqIn(b) || bkCmp(a.title, b.title));
      else if (by === "title") list = [...list].sort((a, b) => bkCmp(a.title, b.title));
      else if (by === "author") list = [...list].sort((a, b) => bkCmp(a.author, b.author) || bkCmp(a.series, b.series) || bkCmp(a.title, b.title));
      box.innerHTML = list.length ? `<div class="bk-list">${list.map((b) => bkRow(b)).join("")}</div>`
        : `<p class="muted">${r.books.length ? (qq ? `Nothing in My Books matches “${esc(q.trim())}”.` : "Nothing in My Books in that series.") : "Nothing in My Books yet: tap ☆ beside a book or a series to add it."}</p>`;
      $("#bkCount").innerHTML = `My Books <span class="muted small">${qq || ser ? `${list.length} of ${r.books.length}` : r.books.length}</span>`;
      box.classList.remove("bk-dim");
      return;
    }
    const r = searching ? await api(`/api/books/search/${lib}?q=${encodeURIComponent(q)}`)
      : await api(`/api/books/library/${lib}?view=${view}&sort=${S.bk.sort[view]}`);
    if (seq !== S.bk.seq || !document.body.contains(box)) return;
    box.innerHTML = searching ? bkFound(r) : bkLibList(r, view);
    $("#bkCount").innerHTML = searching ? "Found" : `${view === "series" ? "Series" : S.bk.lib === "all" ? "All Books" : esc(S.bk.libs?.find((l) => l.id === S.bk.lib)?.name || "Books")} <span class="muted small">${r.total}</span>`;
  } catch (e) {
    if (seq !== S.bk.seq) return;
    if (e.data?.books === "signin") return booksRender();
    box.innerHTML = `<p class="notice bad">${esc(e.message)}</p>`;
  }
  box.classList.remove("bk-dim");
}
function bkLibList(r, view) {
  const list = view === "series" ? r.series : r.books;
  S.bk.more = r.total > list.length ? 1 : 0;
  return `<div class="bk-list" id="bkLibList">${list.map((x) => (view === "series" ? bkSeriesRow(x) : bkRow(x))).join("")
    || `<p class="muted">${view === "series" ? "No series in this library." : "No books in this library yet."}</p>`}</div>` +
    (S.bk.more ? `<p><button type="button" data-bkmore>More</button></p>` : "");
}
function bkFound(r) {
  const sec = (title, n, rows) => `<h4 class="br-sec">${title} <span class="muted small">${n}</span></h4><div class="bk-list">${rows}</div>`;
  const h = (r.books.length ? sec("Books", r.books.length, r.books.map((b) => bkRow(b)).join("")) : "") +
    (r.series.length ? sec("Series", r.series.length, r.series.map(bkSeriesRow).join("")) : "") +
    r.authors.map((a) => sec(`By ${esc(a.name)}`, a.books.length, a.books.map((b) => bkRow(b)).join(""))).join("") +
    r.narrators.map((a) => sec(`Read by ${esc(a.name)}`, a.books.length, a.books.map((b) => bkRow(b)).join(""))).join("");
  return h || `<p class="muted">Nothing matches “${esc(r.q)}”: no book title, author, narrator or series.</p>`;
}

// ---- a series: its books in order
function bkSeriesPage(s) {
  S.bk.series = s;
  // what to play: the one they're part way through, else the first they haven't finished
  const next = s.books.find(bkGoing) || s.books.find((b) => !b.finished);
  const done = s.books.filter((b) => b.finished).length;
  return `<div class="br-head al-head bk-book">${bkArt(s.books[0]?.id, 480, "big")}<div class="meta"><div class="title-row"><strong>${esc(s.name || "Series")}</strong></div>` +
    `<div>${esc([...new Set(s.books.map((b) => b.author).filter(Boolean))].join(", "))}</div>` +
    `<div class="muted small">${esc([plural(s.books.length, "book"), s.duration ? fmtLong(s.duration * 1000) : "", done ? `${done} finished` : ""].filter(Boolean).join(" · "))}</div></div>` +
    `<div class="row pv-actions">${next ? `<button class="primary" data-bkplay="${esc(next.id)}" title="${esc(next.title)}">▶ ${bkGoing(next) ? "Resume" : done ? "Next Book" : "Play"}</button>` : ""}` +
    `${s.books.length ? bkStarSeries(s.id || S.bk.id, s.books.map((b) => b.id), true) : ""}</div></div>` +
    `<div class="bk-list bk-one">${s.books.map((b) => bkRow(b, true)).join("")}</div>`;
}

// ---- a book
function bkBookPage(b) {
  S.bk.book = b;
  const going = bkGoing(b), audio = b.tracks.length > 0, eb = b.ebookFile;
  const read = !eb ? "" : eb.format === "epub" ? `<button ${audio ? "" : `class="primary" `}data-bkebook="read">${audio ? "" : `${BK_READ} `}${b.ebookAt ? "Carry On Reading" : "Read"}</button>`
    : eb.format === "pdf" ? `<button ${audio ? "" : `class="primary" `}data-bkebook="read" title="In the browser's PDF viewer">Open the PDF</button>`
    : `<button ${audio ? "" : `class="primary" `}data-bkebook="dl" title="${esc(eb.name || "")}">Download the ${esc(bkFmt(eb.format))}</button>`;
  const dl = eb && ["epub", "pdf"].includes(eb.format) ? `<button class="ghost" data-bkebook="dl" title="${esc(eb.name || "")}">Download ${esc(bkFmt(eb.format))}${eb.size ? ` <span class="muted small">${fmtSize(eb.size)}</span>` : ""}</button>` : "";
  const chap = (c, i) => `<li data-bkat="${c.start}"><span class="br-n">${i + 1}</span><div class="meta"><div>${esc(c.title || `Chapter ${i + 1}`)}</div></div>` +
    `<span class="muted small">${fmtDur(c.start * 1000) || "0:00"}</span>${b.at >= c.start && (i + 1 >= b.chapters.length || b.at < b.chapters[i + 1].start) && going ? `<span class="bk-here" title="You're here">●</span>` : ""}` +
    `<button class="play" data-bkat="${c.start}" title="Play from here" aria-label="Play from here">${BK_PLAY}</button></li>`;
  return `<div class="br-head al-head bk-book">${bkArt(b.id, 480, "big")}<div class="meta"><div class="title-row"><strong>${esc(b.title)}</strong></div>` +
    `<div>${esc(b.author)}</div>` +
    `<div class="muted small">${esc([b.narrator && "Read by " + b.narrator, b.series, b.year].filter(Boolean).join(" · "))}</div>` +
    `<div class="muted small bk-sub">${bkBar(b)}${audio ? esc(fmtLong(b.duration * 1000)) : `Ebook (${esc(bkFmt(eb?.format))})`}${going ? " · " + esc(bkLeft(b)) : b.finished ? " · finished" : ""}` +
    `${audio && eb ? ` · ebook too (${esc(bkFmt(eb.format))})` : ""}</div></div>` +
    `<div class="row pv-actions">${audio ? `<button class="primary" data-bkplay="${esc(b.id)}">▶ ${going ? "Resume" : b.finished ? "Play Again" : "Play"}</button>` : ""}` +
    (going && audio ? `<button data-bkat="0">From the Start</button>` : "") + read +
    (noServer() ? "" : bkMineBtn(!!b.mine) +
    `<button data-bkfin="${b.finished ? 0 : 1}" title="${b.finished ? "Finished. Click to mark it not finished (where you're up to stays)" : "Mark it finished in Audiobookshelf (it's done by itself when you listen to the end)"}">${b.finished ? "Finished ✓" : "Mark Finished"}</button>` + dl) +
    bkDlBtn(b) + `</div><div id="bkRead" class="bk-read" hidden></div></div>` +
    (b.description ? `<p class="pv-blurb muted bk-blurb">${esc(b.description)}</p>` : "") +
    (b.chapters.length ? `<h4 class="br-sec">Chapters <span class="muted small">${b.chapters.length}</span></h4><ul class="results bk-chapters">${b.chapters.map(chap).join("")}</ul>` : "") +
    (!audio && eb?.format === "epub" ? `<div id="bkToc"></div>` : "");
}
// an ebook's contents, from the EPUB itself (reader.js rdContents): each opens the reader there
async function bkTocFill(b) {
  const box = $("#bkToc"); if (!box) return;
  let rows;
  try { rows = await rdContents(b); } catch { rows = null; }
  if (!rows?.length || $("#bkToc") !== box || S.bk.book !== b) return;
  // (where they're up to: the last one at or before that part of the book)
  const at = b.finished ? -1 : rdSpineOf(b.ebookAt);
  let here = -1;
  if (at >= 0) rows.forEach((r, i) => { if (r.spine >= 0 && r.spine <= at) here = i; });
  let n = 0;
  box.innerHTML = `<h4 class="br-sec">Contents <span class="muted small">${rows.length}</span></h4><ul class="results bk-chapters bk-toc">` +
    rows.map((r, i) => `<li data-bktoc="${esc(r.href)}" class="${r.depth ? `bk-toc-sub bk-toc-d${Math.min(r.depth, 2)}` : ""}">` +
      `<span class="br-n">${r.depth ? "" : ++n}</span><div class="meta"><div>${esc(r.label)}</div></div>` +
      (i === here ? `<span class="bk-here" title="You're here">●</span>` : "") +
      `<button class="play" data-bktoc="${esc(r.href)}" title="Read from here" aria-label="Read from here">${BK_READ}</button></li>`).join("") + `</ul>`;
}

// ---- My Books: the person's own picks from the shared library (prefs.json, StormAmp's: their
// Audiobookshelf sign-in can come and go), a view of the home page beside Books and Series
// (bkFill). A book's page puts it on or takes it off (the star).
// a star tapped: that book, or a whole series, on or off My Books; every star on the page follows
async function bkStarTap(ids, on, btn, series = false) {
  if (btn) btn.disabled = true;
  try {
    const r = await api("/api/books/shelf", series ? { ids, on } : { id: ids[0], on });
    S.bk.mine = new Set(r.ids);
    for (const x of document.querySelectorAll("#bkPage [data-bkstar]")) x.outerHTML = bkStar(x.dataset.bkstar);
    for (const x of document.querySelectorAll("#bkPage [data-bkstarser]")) {
      const xi = x.dataset.ids.split(" ").filter(Boolean);
      x.outerHTML = bkStarSeries(x.dataset.bkstarser, xi, !!x.querySelector(".bk-mine-l"));
    }
    const mb = document.querySelector("#bkPage [data-bkmine]");
    if (mb && S.bk.book) { S.bk.book.mine = S.bk.mine.has(S.bk.book.id); mb.outerHTML = bkMineBtn(S.bk.book.mine); }
    toast(series ? (on ? `Series added to My Books (${plural(ids.length, "book")})` : "Series taken off My Books") : on ? "Added to My Books" : "Taken off My Books");
  } catch (e) { toast(e.message, 8000); if (btn && document.body.contains(btn)) btn.disabled = false; }
}
async function bkMine(id, on, btn) {
  if (btn) btn.disabled = true;
  try {
    await api("/api/books/shelf", { id, on });
    if (S.bk.book && S.bk.book.id === id) S.bk.book.mine = on;
    if (on) S.bk.mine.add(id); else S.bk.mine.delete(id);
    if (btn) { btn.outerHTML = bkMineBtn(on); }
    toast(on ? "Added to My Books" : "Taken off My Books");
  } catch (e) { toast(e.message, 8000); if (btn) btn.disabled = false; }
}
const bkMineBtn = (on) => `<button type="button" class="bk-mine${on ? " on" : ""}" data-bkmine="${on ? 0 : 1}" aria-pressed="${on}" aria-label="${on ? "In My Books" : "Add to My Books"}" title="${on ? "In My Books: tap to take it off" : "Add to My Books"}">` +
  `<span class="bk-mine-i" aria-hidden="true">${on ? "★" : "☆"}</span><span class="bk-mine-l">${on ? "In My Books" : "My Books"}</span></button>`;

// ---- a book's read-along text: how it stands (and, for the owner, making it)
let bkReadTimer = 0;
// (how the book being made stands, before its text starts coming: readalong.py status's stage)
const RA_STAGE = { sending: "sending the audio to the transcriber", queued: "waiting at the transcriber", starting: "starting" };
async function bkReadFill(id) {
  clearTimeout(bkReadTimer);
  if (S.bk.book?.id === id && !S.bk.book.tracks?.length) return;   // (an ebook only: no audio to make it from)
  const box = $("#bkRead"); if (!box) return;
  if (noServer()) return void (box.innerHTML = "");   // (making it, and how it stands: StormAmp's, so not offline)
  let r;
  try { r = await api(`/api/books/readalong/${encodeURIComponent(id)}`); } catch { return; }
  if (!document.body.contains(box) || S.bk.page !== "book" || S.bk.id !== id) return;
  const pct = `${Math.floor(r.progress * 100)}%`, own = r.owner;
  // (making it: the owner and whoever they've let; stopping: the owner or whoever asked; removing: the owner)
  const may = { start: r.can && r.setUp, stop: own || r.mine, remove: own, setup: own };
  const btn = (d, l, cls = "") => may[d] ? `<button type="button" class="${cls}" data-bkread="${d}">${l}</button>` : "";
  const bar = `<span class="bk-bar bk-read-bar"><i style="width:${(r.progress * 100).toFixed(1)}%"></i></span>`;
  let h = "";
  // (in the ebook's words: how that stands, and this device's choice)
  const e = r.ebook, ePct = e?.matched != null ? `${Math.floor(e.matched * 100)}%` : "";
  const eNote = !e || !["done", "partial", "making"].includes(r.state) || e.state === "none" ? ""
    : e.state === "making" ? "Lining it up with the ebook…"
    : e.state === "ok" ? (raWords() === "whisper"
      ? `Shown in Whisper's words. <button type="button" class="link-btn" data-rawords="ebook">Use the Ebook's Words</button> (${ePct} matched)`
      : `In the ebook's words (${ePct} of the narration matched). <button type="button" class="link-btn" data-rawords="whisper">Use Whisper's Words</button>`)
    : e.state === "poor" ? `The ebook didn't match the narration well enough (${ePct}: another edition?), so Whisper's words are used.`
    : `Couldn't read the ebook's words: ${esc(e.error || "")}`;
  // (checked against the book's files as Audiobookshelf has them now; "checked" false: it didn't answer)
  const unchecked = r.checked === false ? ` <span class="muted small">(couldn't check it with Audiobookshelf just now)</span>` : "";
  if (r.state === "done") h = `<span class="bk-read-t">Read-along text ✓ <span class="muted small">in Now Playing's Read Along tab</span>${unchecked}</span>${btn("remove", "Remove", "ghost")}`;
  else if (r.state === "making") h = `<span class="bk-read-t">Making read-along text… ${pct}${RA_STAGE[r.stage] ? ` <span class="muted small">(${RA_STAGE[r.stage]})</span>` : ""}</span>${bar}${btn("stop", "Stop", "ghost")}`;
  else if (r.state === "queued") h = `<span class="bk-read-t">Read-along text: waiting its turn <span class="muted small">(${plural(r.place, "book")} first)</span></span>${btn("stop", "Cancel", "ghost")}`;
  else if (r.state === "failed") h = `<span class="bk-read-t">Read-along text stopped: <span class="muted small">${esc(r.error)}</span></span>${btn("start", "Try Again")}`;
  else if (r.state === "partial") h = `<span class="bk-read-t">Read-along text: ${pct} made <span class="muted small">(the parts made show already)</span></span>${btn("start", "Carry On")}${btn("remove", "Remove", "ghost")}`;
  else if (r.can && r.setUp) h = btn("start", "Make Read-Along Text", "ghost");
  else if (own) h = btn("setup", "Set Up Read-Along Text…", "ghost");
  // (under it: what it is, before it's made; the owner's settings)
  const note = [r.stale && r.state === "none" ? "The read-along text made before was for other files: the book's files have changed since" : "",
    !["done", "making", "queued", "failed", "partial"].includes(r.state) && r.can && r.setUp ? "The book's words, shown as they're read" : "",
    own && r.setUp ? `<button type="button" class="link-btn" data-bkread="setup">Transcriber…</button>` : ""].filter(Boolean).join(" · ");
  if (note) h += `<div class="bk-read-note muted small">${note}</div>`;
  if (eNote) h += `<div class="bk-read-eb muted small">${eNote}</div>`;
  box.innerHTML = h; box.hidden = !h;
  if (r.state === "making" || r.state === "queued" || e?.state === "making") bkReadTimer = setTimeout(() => bkReadFill(id), 3000);
}
// the owner: where the transcriber is (transcriber/server.py), and its key
async function bkTranscriber(again) {
  let st;
  try { st = await api("/api/books/transcriber"); } catch (e) { return toast(e.message, 7000); }
  const saved = st.url;
  if (again) st = { ...st, url: again.url, ok: false, error: again.error, allowed: again.allow };    // (refused: asked again, with why, as typed)
  const people = st.people || [], allowed = new Set(st.allowed || []);
  const who = people.length
    ? people.map((u) => `<label class="tr-who"><input type="checkbox" value="${esc(u.id)}"${allowed.has(u.id) ? " checked" : ""}> ${esc(u.name)}</label>`).join("")
    : `<span class="muted small">No one else has signed in to StormAmp yet.</span>`;
  const body = await dialog("Read-along text", `<p>Read-along text is made by StormAmp's transcriber (the <code>transcriber</code> folder, with how to set it up), on a computer with an NVIDIA graphics card. Give its address (its usual port is 9300) and its key.</p>
    <div class="td-row"><label for="trUrl">Address</label>${urlBox("trUrl", st.url, { placeholder: "192.168.1.20", label: "The transcriber's address", cls: "td-grow", port: "9300" })}</div>
    <div class="td-row"><label for="trKey">Key</label><input id="trKey" class="td-grow" type="password" autocomplete="off" spellcheck="false" value="${esc(again?.key || "")}" placeholder="${st.hasKey ? "Kept (paste a new one to change it)" : "The file “key” in its folder"}"></div>
    <p class="small ${st.error ? "bad" : "muted"}">${st.ok ? `Connected ✓${st.model ? ` (${esc(st.model)})` : ""}` : esc(st.error || "")}</p>
    <h4 class="tr-h">Who else can make it</h4>
    <p class="muted small">For books in their own Audiobookshelf. They can stop what they started; only you can remove text.</p>
    <div class="tr-people">${who}</div>`, { ok: "Save" });
  if (!body) return;
  const url = urlBoxValue(body.querySelector("#trUrl")), key = body.querySelector("#trKey").value;
  const allow = [...body.querySelectorAll(".tr-people input:checked")].map((c) => c.value);
  try {
    if (people.length) await api("/api/books/transcriber", { allow });
    if (key || url.replace(/\/+$/, "") !== saved) {       // (the transcriber itself: only when it's changed)
      await api("/api/books/transcriber", { url, key });
      toast("Transcriber connected ✓");
    } else toast("Saved ✓");
  } catch (e) { return bkTranscriber({ url, key, error: e.message, allow }); }
  if (S.bk.page === "book") bkReadFill(S.bk.id);
}

// Play a book: where they're up to (at null), or `at` seconds in
async function bkPlay(id, at = null, player = false) {
  let b = S.bk.book?.id === id ? S.bk.book : null;
  const kept = Offline.book(id);
  let fresh = false;
  if (!noServer()) {
    await bkFlush();
    try { b = await bkFresh(id); fresh = true; }   // (fresh: where they're up to may have moved on elsewhere)
    catch (e) { b = kept?.book || b; if (!b) return toast(e.message, 7000); }
  } else b = kept?.book || b;
  if (!b) return toast("That book isn't downloaded on this device", 6000);
  if (!b.tracks?.length) return player ? toast(`${b.title} is an ebook only: open it in Books to read it`, 7000) : openReader(b);
  if (!fresh) {
    // (no connection: from where it was last heard of here, if that's later than the stored copy)
    if (b.tracks.some((t) => !Offline.has(t.ratingKey)))
      return toast(`Not all of “${b.title}” is downloaded: it needs a connection`, 7000);
    const p = kept ? await Offline.bookPlace(b) : null;
    if (p && p.when > (kept.bookAt || kept.savedAt || 0)) b = { ...b, at: p.pos, finished: false };
  }
  bookChaps.set(b.id, b.chapters || []);
  // ("last": its last chapter, stepping back into it from the next book)
  if (at === "last") at = b.chapters?.length ? b.chapters[b.chapters.length - 1].start : b.tracks[b.tracks.length - 1].start;
  const t = at ?? (b.finished ? 0 : b.at || 0);
  let k = 0;
  b.tracks.forEach((x, i) => { if (x.start <= t + 0.01) k = i; });
  playBook(b.tracks, k, Math.max(0, t - b.tracks[k].start), b.title);
}

// Mark a book finished, or not, in Audiobookshelf (where they're up to stays)
// refreshing the library (Audiobookshelf admins): it looks in its folders for new books now,
// rather than on its own schedule; the list fills again when it's done
const bkScanBtn = () => S.bk.scanning === S.bk.lib
  ? `<button type="button" data-bkscan disabled>Scanning…</button>`
  : `<button type="button" data-bkscan title="Have Audiobookshelf look in this library's folders for new books now">↻ Refresh Library</button>`;
async function bkScan() {
  const lib = S.bk.lib; if (!lib || S.bk.scanning) return;
  const name = lib === "all" ? "Every library" : S.bk.libs?.find((l) => l.id === lib)?.name || "the library";
  const btn = () => document.querySelector("#bkPage [data-bkscan]");
  const show = () => { const b = btn(); if (b) b.outerHTML = bkScanBtn(); };
  S.bk.scanning = lib; show();
  try {
    await api(`/api/books/scan/${encodeURIComponent(lib)}`, {});
    const until = Date.now() + 15 * 60e3;
    let fails = 0;
    for (;;) {
      await new Promise((r) => setTimeout(r, 2000));
      try { if (!(await api(`/api/books/scan/${encodeURIComponent(lib)}`)).scanning) break; fails = 0; }
      catch (e) { if (++fails >= 3) throw e; }
      if (Date.now() > until) throw new Error(`${name} is still being scanned: it'll show the new books when it's done`);
    }
    toast(`${name} refreshed ✓`);
    if (booksShown() && S.bk.page === "home" && S.bk.lib === lib) bkFill();
  } catch (e) { toast(e.message, 8000); }
  S.bk.scanning = null; show();
}
async function bkFinish(id, done) {
  try { await api(`/api/books/finished/${encodeURIComponent(id)}`, { finished: done }); }
  catch (e) { return toast(e.message, 7000); }
  toast(done ? "Marked finished ✓" : "Marked not finished");
  if (booksShown()) booksRender();                 // (the page showing it: as it is now)
}

$("#bkPage").addEventListener("click", async (ev) => {
  const el = (s) => ev.target.closest(s);
  let b;
  if ((b = el("[data-bkretry]"))) return booksRender();
  if ((b = el(".bk-blurb"))) return b.classList.add("open");
  if ((b = el("[data-bkstar]"))) { ev.stopPropagation(); return bkStarTap([b.dataset.bkstar], !S.bk.mine.has(b.dataset.bkstar), b); }
  if ((b = el("[data-bkstarser]"))) {
    ev.stopPropagation();
    const ids = b.dataset.ids.split(" ").filter(Boolean);
    return bkStarTap(ids, !bkSerOn(ids), b, true);
  }
  if ((b = el("[data-bkread]"))) {
    const d = b.dataset.bkread, id = S.bk.id;
    if (d === "setup") return bkTranscriber();
    if (d === "remove" && !(await dialog("Remove the read-along text", "<p>This book's read-along text is deleted (for everyone). It can be made again.</p>", { ok: "Remove" }))) return;
    b.disabled = true;
    try { await api(`/api/books/readalong/${encodeURIComponent(id)}`, { do: d }); }
    catch (e) { toast(e.message, 9000); }
    return bkReadFill(id);
  }
  if ((b = el("[data-bkscan]"))) return bkScan();
  if ((b = el("[data-bkmine]"))) return bkMine(S.bk.id, b.dataset.bkmine === "1", b);
  if ((b = el("[data-bkdl]"))) return toggleDownload(bkDlEntry(S.bk.book));
  if ((b = el("[data-bktoc]"))) { ev.stopPropagation(); return openReader(S.bk.book, b.dataset.bktoc); }
  if ((b = el("[data-bkebook]"))) return b.dataset.bkebook === "dl" ? rdDownload(S.bk.book) : openReader(S.bk.book);
  if ((b = el("[data-bkfin]"))) { b.disabled = true; return bkFinish(S.bk.id, b.dataset.bkfin === "1"); }
  if ((b = el("[data-bkplay]"))) { ev.stopPropagation(); return bkPlay(b.dataset.bkplay); }
  if ((b = el("[data-bkat]")) && S.bk.page === "book") return bkPlay(S.bk.id, +b.dataset.bkat);
  if ((b = el("[data-book]"))) return bkGo("book", b.dataset.book);
  if ((b = el("[data-bkseries]"))) return bkGo("series", b.dataset.bkseries);
  if ((b = el("[data-bkview]"))) {
    S.bk.view = b.dataset.bkview; S.bk.q = "";
    try { localStorage.setItem("ppe.bkView", S.bk.view); } catch {}
    const f = $("#bkFind"); if (f) f.value = "";
    await bkFill(); navRecord();
    return;
  }
  if ((b = el("[data-bksignout]"))) { await api("/api/books/signout", {}).catch((e) => toast(e.message)); return booksRender(); }
  if ((b = el("[data-bkforget]"))) {
    if (!(await dialog("Disconnect Audiobookshelf", "<p>Everyone using Books here is signed out, and the address is forgotten.</p>", { ok: "Disconnect" }))) return;
    await api("/api/books/forget", {}).catch((e) => toast(e.message));
    return booksRender();
  }
  if ((b = el("[data-bkmore]"))) {
    b.disabled = true;
    const view = S.bk.view;
    try {
      const n = S.bk.more;
      const r = await api(`/api/books/library/${encodeURIComponent(S.bk.lib)}?view=${view}&sort=${S.bk.sort[view]}&page=${n}`);
      $("#bkLibList").insertAdjacentHTML("beforeend", (view === "series" ? r.series.map(bkSeriesRow) : r.books.map((x) => bkRow(x))).join(""));
      S.bk.more = (n + 1) * r.per < r.total ? n + 1 : 0;
      if (!S.bk.more) b.remove(); else b.disabled = false;
    } catch (e) { toast(e.message); b.disabled = false; }
  }
});
$("#bkPage").addEventListener("change", (ev) => {
  // (a place in back/forward, as Books/Series/My Books are, so back from a book comes to it;
  // and kept for next time)
  if (ev.target.id === "bkLib") {
    S.bk.lib = ev.target.value;
    try { localStorage.setItem("ppe.bkLib", S.bk.lib); } catch {}
    booksRender(); navRecord();
  }
  if (ev.target.id === "bkSort") { S.bk.sort[S.bk.view] = ev.target.value; bkFill(); }
  if (ev.target.id === "bkMineSer") { S.bk.mineSer = ev.target.value; bkFill(); }
});
let bkFindTimer;
$("#bkPage").addEventListener("input", (ev) => {
  if (ev.target.id !== "bkFind") return;
  clearTimeout(bkFindTimer);
  bkFindTimer = setTimeout(async () => {
    const q = ev.target.value.trim();
    // (one letter: the library as it was; the search starts from two)
    if (S.bk.view !== "mine" && (q.length >= 2 ? q : "") === (S.bk.q.length >= 2 ? S.bk.q : "")) { S.bk.q = q; return; }
    S.bk.q = q;
    await bkFill();
    navRecord();
  }, 350);
});

// ---- Audible (through Libation: audible.py): each person links their own Audible account, and
// its books download into the shared library. Signing in is on Amazon's own page; what that
// page ends up on is pasted back here, and goes to Libation (StormAmp keeps no password).
const AU_STATE = { downloaded: "Downloaded", waiting: "Waiting to download", downloading: "Downloading now",
  failed: "Couldn't download", gone: "Not in your Audible library now" };
let auTimer = null;
async function bkAudiblePage() {
  const a = S.bk.au = await api("/api/books/audible");
  const back = `<button type="button" class="link-btn" data-bkgo="home">‹ ${bkName()}</button>`;
  const head = `<div class="bk-head"><h2>Audible</h2><span class="muted small">${back}</span></div>${bkNote()}`;
  if (!a.setUp) return head + (a.owner
    ? `<div class="bk-page-in"><p>Let people link their own Audible account: their Audible books then download into your audiobooks folder, for Audiobookshelf. It needs StormAmp's Libation helper beside Libation (the <code>libation-helper</code> folder, with how to set it up).</p><p><button class="primary" type="button" data-bkau="setup">Set Up…</button></p></div>`
    : `<p>Audible downloads aren't set up on this StormAmp: ask whoever runs it.</p>`);
  let h = head;
  if (a.error) h += `<p class="notice bad">${esc(a.error)}</p>`;
  if (!a.link) h += auLinkPart(a);
  else {
    const l = a.link, books = a.books || [];
    const n = (s) => books.filter((b) => b.state === s).length;
    h += `<p>Linked to Audible as <b>${esc(l.account)}</b> (${esc(a.locales[l.locale] || l.locale)}) · <button type="button" class="link-btn" data-bkau="unlink">Unlink</button></p>`;
    if (a.signedIn === false) h += `<p class="notice bad">Libation isn't signed in to this Audible account any more. Unlink, then link it again.</p>`;
    const j = a.job;
    const status = j ? (j.phase === "downloading" ? `Downloading “${esc(j.title || "")}”${j.of > 1 ? ` (${j.n} of ${j.of})` : ""}, since ${actAgo(j.bookStarted)}`
        : j.phase === "scanning" ? "Looking in Audible for new books…" : j.phase === "others" ? "Downloading other people's books first…" : "Reading Libation's list…")
      : a.queued ? "Checking soon…" : [a.last ? (a.last.error ? `<span class="bad">Last check failed: ${esc(a.last.error)}</span>` : `Last checked ${actAgo(a.last.at)}`) : "",
         a.next ? `next in ${Math.max(1, Math.round((a.next - Date.now() / 1000) / 60))} min` : ""].filter(Boolean).join(" · ");
    h += `<p class="muted small" id="auStatus">${status}</p><p><button type="button" data-bkau="check"${j || a.queued ? " disabled" : ""}>Check Now</button></p>`;
    const togo = n("waiting") + n("downloading");
    h += `<h4 class="br-sec">Your Audible books <span class="muted small">${books.length}${books.length ? ` · ${n("downloaded")} downloaded${togo ? ` · ${togo} to go` : ""}${n("failed") ? ` · ${n("failed")} couldn't` : ""}` : ""}</span></h4>`;
    h += books.length ? `<div class="bk-list au-list">${books.map((b) => `<div class="br-row au-row${b.state === "downloaded" ? " au-go" : ""}"${b.state === "downloaded" ? ` data-aufind="${esc(b.title)}" title="Find it in ${esc(bkName())}"` : ""}><div class="meta">
        <div>${esc(b.title)}</div><div class="muted small">${esc([b.author, b.series].filter(Boolean).join(" · "))}</div>
        ${b.error && b.state !== "downloaded" ? `<div class="small bad">${esc(b.error)}</div>` : ""}</div>
        <span class="au-st au-${esc(b.state)}">${esc(AU_STATE[b.state] || b.state)}</span></div>`).join("")}</div>
        <p class="muted small">A book someone else here owns too is downloaded once, and listed under whoever's account Libation found it in first.</p>`
      : `<p class="muted">${a.last || a.job ? "No books found in your Audible library yet." : "Your library is being read from Audible: it shows here soon."}</p>`;
  }
  if (a.owner) {
    h += `<h4 class="br-sec">Everyone's links</h4>` + ((a.links || []).length
      ? `<div class="au-links">${a.links.map((x) => `<div>${esc(x.name)} <span class="muted small">· ${esc(x.account)}</span> <button type="button" class="link-btn" data-bkau="unlink" data-uid="${esc(x.uid)}">Unlink</button></div>`).join("")}</div>`
      : `<p class="muted small">No one's linked an Audible account yet.</p>`)
      + ((a.unclaimed || []).length ? `<h4 class="br-sec">Signed in at Libation, not linked here</h4><div class="au-links">${a.unclaimed.map((x) =>
          `<div>${esc(x.account)} <span class="muted small">· ${esc(a.locales[x.locale] || x.locale)}${x.signedIn ? "" : " · signed out"}</span> <button type="button" class="link-btn" data-bkau="assign" data-account="${esc(x.account)}">Link To…</button></div>`).join("")}</div>`
        + `<p class="muted small">Accounts signed in at Libation by hand. Link one to whoever's it is: their books then show as theirs here.</p>` : "")
      + ((a.links || []).length ? `<p><button type="button" data-bkau="checkall"${a.job || a.queued ? " disabled" : ""} title="Look for new books in every linked Audible account now (and try failed ones again)">Check Everyone</button></p>` : "")
      + `<p class="muted small">People need Books (Settings › People) to see this. <button type="button" class="link-btn" data-bkau="setup">Libation Helper…</button></p>`;
  }
  clearTimeout(auTimer);
  if (a.job || a.queued) auTimer = setTimeout(() => { if (S.bk.page === "audible" && !S.bk.auLogin && booksShown()) booksRender(); }, 10000);
  return h;
}
function auLinkPart(a) {
  const lg = S.bk.auLogin;
  if (lg?.url) return `<div class="bk-page-in au-steps">
    <p><b>1.</b> <a href="${esc(lg.url)}" target="_blank" rel="noopener noreferrer" class="au-open">Open Amazon's sign-in page ↗</a></p>
    <p><b>2.</b> Sign in to Audible there (as ${esc(lg.account)}).</p>
    <p><b>3.</b> It ends on a page that may say it doesn't exist: that's right. Copy the whole address from the address bar, and paste it here.</p>
    <form class="bk-form" data-bkform="au-finish"><div class="td-row"><input id="auUrl" class="td-grow" placeholder="https://www.amazon…/ap/maplanding?…" autocomplete="off" spellcheck="false" required value="${esc(S.bk.auTyped?.url || "")}"></div>
    <p><button class="primary" type="submit">Finish Linking</button> <button type="button" data-bkau="cancel">Cancel</button></p></form>
    <p class="muted small">The address goes to Libation, which keeps Audible's sign-in. StormAmp never sees your password.</p></div>`;
  if (lg?.waiting) return `<p class="muted">${esc(lg.waiting)}</p><p><button type="button" data-bkau="cancel">Cancel</button></p>`;
  // (what was typed, back as it was after an error: S.bk.auTyped, 23 Dec 2026)
  const typed = S.bk.auTyped || {}, loc = typed.loc && a.locales[typed.loc] ? typed.loc : "au";
  const locs = Object.entries(a.locales).map(([k, v]) => `<option value="${esc(k)}"${k === loc ? " selected" : ""}>${esc(v)}</option>`).join("");
  return `<div class="bk-page-in"><p>Link your own Audible account: your Audible books then download into the library here (into ${esc(bkName())}, for everyone), and new ones as you buy them. You sign in on Amazon's own page.</p>
    <form class="bk-form" data-bkform="au-start">
      <div class="td-row"><label for="auAcct">Audible email</label><input id="auAcct" class="td-grow" type="email" autocomplete="email" spellcheck="false" required value="${esc(typed.acct || "")}"></div>
      <div class="td-row"><label for="auLoc">Store</label><select id="auLoc">${locs}</select></div>
      <p><button class="primary" type="submit">Link</button></p></form></div>`;
}
async function auStart(account, locale, tries = 0) {
  try {
    const r = await api("/api/books/audible/link", { do: "start", account, locale });
    if (r.done) { S.bk.auLogin = null; S.bk.auTyped = null; S.bk.note = "Linked ✓ Your Audible books will start downloading."; }
    else S.bk.auLogin = { ...r, account };
  } catch (e) {
    if (e.status === 409 && e.data?.busy && tries < 40 && S.bk.page === "audible" && S.bk.auLogin) {
      S.bk.auLogin = { waiting: `${e.message}. Waiting for it; then the sign-in page shows here…`, account };
      booksRender();
      await new Promise((r) => setTimeout(r, 15000));
      if (S.bk.auLogin?.waiting) return auStart(account, locale, tries + 1);
      return;
    }
    S.bk.auLogin = null; S.bk.note = "!" + e.message;
  }
  booksRender();
}
async function auSetup(again) {
  let a;
  try { a = await api("/api/books/audible?helper=1"); } catch (e) { return toast(e.message, 7000); }
  const st = again ? { ...(a.helper || {}), url: again.url, ok: false, error: again.error } : (a.helper || {});
  const body = await dialog("Libation helper", `<p>Audible books are downloaded by StormAmp's Libation helper, running in Libation's Docker image (the <code>libation-helper</code> folder, with how to set it up). Give its address (its usual port is 9310) and its key.</p>
    <div class="td-row"><label for="auHUrl">Address</label>${urlBox("auHUrl", st.url || "", { placeholder: "192.168.1.30", label: "The Libation helper's address", cls: "td-grow", port: "9310" })}</div>
    <div class="td-row"><label for="auHKey">Key</label><input id="auHKey" class="td-grow" type="password" autocomplete="off" spellcheck="false" value="${esc(again?.key || "")}" placeholder="${st.hasKey ? "Kept (paste a new one to change it)" : "The file helper-key/key"}"></div>
    <p class="small ${st.error ? "bad" : "muted"}">${st.ok ? `Connected ✓${st.version ? ` (${esc(st.version)})` : ""}` : esc(st.error || "")}</p>
    ${st.hasKey ? `<p class="small"><label><input type="checkbox" id="auHForget"> Disconnect (links are kept; downloads stop)</label></p>` : ""}`, { ok: "Save" });
  if (!body) return;
  const url = urlBoxValue(body.querySelector("#auHUrl")), key = body.querySelector("#auHKey").value;
  try {
    if (body.querySelector("#auHForget")?.checked) { await api("/api/books/audible", { forget: true }); toast("Disconnected"); }
    else { await api("/api/books/audible", { url, key }); toast("Libation helper connected ✓"); }
  } catch (e) { return auSetup({ url, key, error: e.message }); }   // (asked again as typed, key too)
  booksRender();
}
$("#bkPage").addEventListener("click", async (ev) => {
  const el = (s) => ev.target.closest(s);
  let b;
  if ((b = el("[data-bkgo]"))) return b.dataset.bkgo === "home" ? goBooks() : bkGo(b.dataset.bkgo, null);
  if ((b = el("[data-aufind]"))) return goBooks({ page: "home", q: b.dataset.aufind });
  if (!(b = el("[data-bkau]"))) return;
  const d = b.dataset.bkau;
  if (d === "setup") return auSetup();
  if (d === "cancel") {
    const lg = S.bk.auLogin; S.bk.auLogin = null;
    if (lg?.id) await api("/api/books/audible/link", { do: "cancel", id: lg.id }).catch(() => {});
    return booksRender();
  }
  if (d === "assign") {
    const account = b.dataset.account, ppl = S.bk.au?.people || [];
    if (!ppl.length) return toast("No one without an Audible link has Books: allow it in Settings › People first", 8000);
    const body = await dialog("Link Audible Account", `<p>Link <b>${esc(account)}</b> to:</p>
      <div class="td-row"><label for="auWho">Person</label><select id="auWho" class="td-grow">${ppl.map((p) => `<option value="${esc(p.uid)}">${esc(p.name)}</option>`).join("")}</select></div>
      <p class="muted small">Its books then show under their name, and they can Check Now. Libation keeps its sign-in; no one signs in again.</p>`, { ok: "Link" });
    if (!body) return;
    const uid = body.querySelector("#auWho").value, name = (ppl.find((p) => p.uid === uid) || {}).name || "them";
    try { await api("/api/books/audible/link", { do: "assign", account, uid }); toast(`Linked to ${name}`); } catch (e) { toast(e.message, 8000); }
    return booksRender();
  }
  if (d === "check" || d === "checkall") {
    b.disabled = true;
    try {
      await api("/api/books/audible/check", d === "checkall" ? { all: true } : {});
      toast(d === "checkall" ? "Checking everyone's Audible libraries…" : "Checking your Audible library…");
    } catch (e) { toast(e.message, 7000); }
    setTimeout(booksRender, 1500);
    return;
  }
  if (d === "unlink") {
    const uid = b.dataset.uid, whose = uid ? (S.bk.au?.links || []).find((x) => x.uid === uid) : null;
    if (!(await dialog("Unlink Audible", `<p>${whose ? `${esc(whose.name)}'s Audible account (${esc(whose.account)})` : "Your Audible account"} is unlinked, and Libation forgets its sign-in. Books already downloaded stay in the library; new ones aren't downloaded.</p>`, { ok: "Unlink" }))) return;
    try { await api("/api/books/audible/unlink", uid ? { uid } : {}); toast("Unlinked"); } catch (e) { toast(e.message, 7000); }
    return booksRender();
  }
});
$("#bkPage").addEventListener("submit", async (ev) => {
  const f = ev.target.closest("form[data-bkform^='au-']"); if (!f) return;
  ev.preventDefault(); ev.stopImmediatePropagation();
  const btn = f.querySelector("button[type=submit]"); btn.disabled = true;
  if (f.dataset.bkform === "au-start") {
    S.bk.auTyped = { acct: f.querySelector("#auAcct").value.trim(), loc: f.querySelector("#auLoc").value };
    S.bk.auLogin = { waiting: "Asking Libation for Amazon's sign-in page…" };
    booksRender();
    return auStart(S.bk.auTyped.acct, S.bk.auTyped.loc);
  }
  try {
    S.bk.auTyped = { ...(S.bk.auTyped || {}), url: f.querySelector("#auUrl").value.trim() };
    await api("/api/books/audible/link", { do: "finish", id: S.bk.auLogin?.id, url: S.bk.auTyped.url });
    S.bk.auLogin = null; S.bk.auTyped = null; S.bk.note = "Linked ✓ Your Audible books will start downloading.";
  } catch (e) {
    S.bk.note = "!" + e.message;
    if (e.status === 404 || /didn't take/.test(e.message)) S.bk.auLogin = null;     // (that sign-in's over: start again)
  }
  booksRender();
}, true);

// ---- in the library's search (app.js brSearch): books too, from each of their book
// libraries. Asked separately, so the music never waits for Audiobookshelf; left out when
// Books isn't theirs, they're not signed in to Audiobookshelf, or nothing matches.
const BK_FIND_SHOW = 12;
const bkFindOn = () => playerBrowse() && !noServer() && !document.body.classList.contains("no-books");
const bkFindSlot = (q) => bkFindOn() && q.length >= 2 ? `<div id="brBooks"></div>` : "";
let bkFindSeq = 0;
const bkFindRow = (b, lib) => `<div class="br-row bk-row" data-libbook="${esc(b.id)}" data-lib="${esc(lib)}">${bkArt(b.id, 120)}` +
  `<div class="meta"><div>${esc(b.title)}</div>` +
  `<div class="muted small">${esc([b.author, b.series].filter(Boolean).join(" · "))}${b.ebook ? ` <span class="bk-tag" title="${bkAudio(b) ? "It has an ebook too" : "An ebook"}">${esc(bkFmt(b.ebook))}</span>` : ""}</div>` +
  `<div class="muted small bk-sub">${bkBar(b)}${esc(bkLeft(b))}</div></div>` +
  `<button class="play" data-libbkplay="${esc(b.id)}" data-lib="${esc(lib)}" title="${bkAudio(b) ? (bkGoing(b) ? "Resume" : "Play") : (bkGoing(b) ? "Carry on reading" : "Read")}" ` +
  `aria-label="${bkAudio(b) ? "Play" : "Read"}">${bkAudio(b) ? BK_PLAY : BK_READ}</button><span class="chev">›</span></div>`;
const bkFindSeriesRow = (s, lib) => `<div class="br-row bk-row" data-libbkser="${esc(s.id)}" data-lib="${esc(lib)}">${bkArt(s.cover, 120)}` +
  `<div class="meta"><div>${esc(s.name)} <span class="muted small">series</span></div><div class="muted small">${esc(bkSeriesSub(s))}</div></div><span class="chev">›</span></div>`;
async function bkFind(q) {
  const el = $("#brBooks"); if (!el) return;
  const my = ++bkFindSeq;
  const gone = () => my !== bkFindSeq || !document.body.contains(el);
  try {
    if (!S.bk.st) S.bk.st = await api("/api/books");
    if (gone() || !S.bk.st.on) return;
    if (!S.bk.libs) S.bk.libs = (await api("/api/books/home")).libraries || [];
    if (gone()) return;
    el.innerHTML = `<h4 class="br-sec">${esc(bkName())}</h4><p class="muted small">Searching ${esc(bkName())}…</p>`;
    const found = await Promise.all(S.bk.libs.map((l) => api(`/api/books/search/${encodeURIComponent(l.id)}?q=${encodeURIComponent(q)}`)
      .then((r) => ({ lib: l.id, r }), () => null)));
    if (gone()) return;
    // the books it found by title first, then those by a matching author, narrator or series
    const books = [], series = [], seen = new Set();
    for (const x of found.filter(Boolean)) {
      for (const b of [...x.r.books, ...x.r.authors.flatMap((a) => a.books), ...x.r.narrators.flatMap((a) => a.books)])
        if (!seen.has(b.id)) { seen.add(b.id); books.push([b, x.lib]); }
      for (const s of x.r.series) series.push([s, x.lib]);
    }
    if (!books.length && !series.length) { el.innerHTML = ""; return; }
    const shown = books.slice(0, BK_FIND_SHOW);
    const lib = found.find(Boolean)?.lib || S.bk.libs[0]?.id;
    el.innerHTML = `<h4 class="br-sec">${esc(bkName())} <span class="muted small">${books.length > shown.length ? `first ${shown.length} of ${books.length}` : books.length}</span></h4>` +
      series.slice(0, 3).map(([s, l]) => bkFindSeriesRow(s, l)).join("") + shown.map(([b, l]) => bkFindRow(b, l)).join("") +
      (books.length > shown.length || S.bk.libs.length ? `<div class="br-row bk-more" data-libbkall="${esc(q)}" data-lib="${esc(lib || "")}"><div class="meta"><div>Search ${esc(bkName())} for “${esc(q)}”</div></div><span class="chev">›</span></div>` : "");
  } catch (e) {
    if (gone()) return;
    el.innerHTML = e.data?.books === "signin" ? "" : `<h4 class="br-sec">${esc(bkName())}</h4><p class="muted small">Couldn't search ${esc(bkName())}: ${esc(e.message)}</p>`;
  }
}
// a click on one of them (from app.js's #brBody handler): true if it was
function bkFindClick(ev) {
  const el = (s) => ev.target.closest(s);
  let b;
  if ((b = el("[data-libbkplay]"))) { ev.stopPropagation(); S.bk.lib = b.dataset.lib || S.bk.lib; bkPlay(b.dataset.libbkplay); return true; }
  if ((b = el("[data-libbook]"))) { goBooks({ page: "book", id: b.dataset.libbook, lib: b.dataset.lib }); return true; }
  if ((b = el("[data-libbkser]"))) { goBooks({ page: "series", id: b.dataset.libbkser, lib: b.dataset.lib }); return true; }
  if ((b = el("[data-libbkall]"))) { goBooks({ page: "home", q: b.dataset.libbkall, lib: b.dataset.lib || undefined }); return true; }
  return false;
}
