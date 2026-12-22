"use strict";
// The ebook reader (Books): an EPUB from Audiobookshelf (or downloaded on this device:
// offline.js), read here with epub.js (static/vendor,
// loaded the first time a book is opened). It's the library Audiobookshelf's own reader uses,
// so where you're up to (an EPUB CFI, and how far through) goes back to Audiobookshelf as you
// turn pages, and its apps open at the same place. A PDF opens in the browser's own viewer;
// other formats (MOBI, AZW3, CBZ...) download.
// Turning pages: the ‹ › at the sides, the arrow keys, or a swipe. The book's own styles are
// kept, in the app's colours; Aa changes the text size (kept on this device).
const Rd = { book: null, rend: null, b: null, at: "", pct: 0, saved: "", timer: 0, libs: null, end: false };
const RD_SIZES = [80, 90, 100, 110, 120, 135, 150, 175, 200];

function rdLibs() {
  const load = (src) => new Promise((ok, bad) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => bad(new Error("Couldn't load the reader"));
    document.head.append(s);
  });
  Rd.libs ||= load("vendor/jszip.min.js").then(() => load("vendor/epub.min.js"));
  Rd.libs.catch(() => { Rd.libs = null; });
  return Rd.libs;
}

// an EPUB's own contents, for a book's page (an ebook only: books.js bkTocFill), read with the
// reader's epub.js: [{href, label, depth, spine}] (spine: which of the book's parts it opens, to
// say where they're up to). From the file downloaded here, else Audiobookshelf's (the browser
// keeps that an hour, for Read). Kept on this device by the book and its file's size (a new
// file, read again); null when there's no file to read (no connection, not downloaded).
const RD_TOCS = "ppe.bkTocs", rdTocWait = new Map();
function rdContents(b) {
  const key = `${b.id}:${b.ebookFile?.size || 0}`;
  let kept = {};
  try { kept = JSON.parse(localStorage.getItem(RD_TOCS) || "{}") || {}; } catch {}
  if (kept[key]) return Promise.resolve(kept[key]);
  if (!rdTocWait.has(key)) {
    const p = (async () => {
      const local = await Offline.ebook(b.id);
      if (!local && noServer()) return null;
      const [, buf] = await Promise.all([rdLibs(), local ? local.blob.arrayBuffer()
        : fetch(`/api/books/ebook/${encodeURIComponent(b.id)}`, { credentials: "same-origin" }).then((r) => {
          if (!r.ok) throw new Error(`Couldn't get the ebook (${r.status})`);
          return r.arrayBuffer();
        })]);
      const book = ePub(buf);
      try {
        const [nav] = await Promise.all([book.loaded.navigation, book.loaded.spine]);
        const rows = [];
        const walk = (items, depth) => items.forEach((x) => {
          const label = (x.label || "").replace(/\s+/g, " ").trim();
          if (label && x.href) rows.push({ href: x.href, label, depth, spine: book.spine.get(x.href)?.index ?? -1 });
          if (x.subitems?.length && depth < 2) walk(x.subitems, depth + 1);
        });
        walk(nav.toc || [], 0);
        try {   // (the last 40 books' kept)
          let all = {};
          try { all = JSON.parse(localStorage.getItem(RD_TOCS) || "{}") || {}; } catch {}
          delete all[key]; all[key] = rows;
          const ks = Object.keys(all); ks.slice(0, Math.max(0, ks.length - 40)).forEach((k) => delete all[k]);
          localStorage.setItem(RD_TOCS, JSON.stringify(all));
        } catch {}
        return rows;
      } finally { try { book.destroy(); } catch {} }
    })();
    rdTocWait.set(key, p);
    p.finally(() => rdTocWait.delete(key)).catch(() => {});
  }
  return rdTocWait.get(key);
}
// which of an EPUB's parts a place in it (a CFI) is in: "epubcfi(/6/14!..." is the 7th (-1: not one)
function rdSpineOf(cfi) {
  const m = /^epubcfi\(\/6\/(\d+)/.exec(cfi || "");
  return m ? +m[1] / 2 - 1 : -1;
}

// open a book's ebook: `b` as /api/books/item has it; `at`, a place in it to open at (one of
// its contents) instead of where they're up to
async function openReader(b, at = "") {
  const f = b.ebookFile; if (!f) return toast("That book has no ebook");
  const url = `/api/books/ebook/${encodeURIComponent(b.id)}`;
  const local = await Offline.ebook(b.id);          // (downloaded here: from the device)
  if (!local && noServer()) return toast(`“${b.title}”'s ebook isn't downloaded on this device`, 6000);
  if (f.format === "pdf") {
    const u = local ? URL.createObjectURL(local.blob) : url;
    window.open(u, "_blank", "noopener");
    if (local) setTimeout(() => URL.revokeObjectURL(u), 60000);   // (the new tab has it by then)
    return;
  }
  if (f.format !== "epub") return rdDownload(b);
  // (where they got to here with no connection, not sent yet: from there)
  const kp = await Offline.ebookPlace(b.id);
  if (kp?.at) b = { ...b, ebookAt: kp.at };
  rdClose(false);
  const el = rdShell(b);
  try {
    const [, buf] = await Promise.all([rdLibs(), local ? local.blob.arrayBuffer() : fetch(url, { credentials: "same-origin" }).then((r) => {
      if (!r.ok) throw new Error(r.status === 404 ? "Audiobookshelf has no ebook file for it" : `Couldn't get the ebook (${r.status})`);
      return r.arrayBuffer();
    })]);
    if (Rd.b !== b) return;
    Rd.book = ePub(buf);
    $("#rdPage").innerHTML = "";                   // ("Opening…": the pages go here)
    Rd.rend = Rd.book.renderTo($("#rdPage"), { width: "100%", height: "100%", flow: "paginated", spread: "none", allowScriptedContent: false });
    rdTheme();
    Rd.rend.on("relocated", rdMoved);
    Rd.rend.on("keyup", rdKey);
    let tx = null;
    Rd.rend.on("touchstart", (e) => { const t = e.changedTouches?.[0]; tx = t ? [t.screenX, t.screenY] : null; });
    Rd.rend.on("touchend", (e) => {
      const t = e.changedTouches?.[0]; if (!t || !tx) return;
      const dx = t.screenX - tx[0], dy = t.screenY - tx[1];
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) rdTurn(dx < 0 ? 1 : -1);
    });
    await Rd.rend.display(at || b.ebookAt || undefined).catch(() => Rd.rend.display());
    el.classList.remove("rd-loading");
    Rd.book.loaded.navigation.then((nav) => rdToc(nav.toc)).catch(() => {});
    // (how far through, as a percentage: worked out once it's open)
    Rd.book.ready.then(() => Rd.book.locations.generate(1200)).then(() => { if (Rd.at) rdMoved(Rd.rend.currentLocation()); }).catch(() => {});
  } catch (e) {
    toast(e.message || "Couldn't open the ebook", 8000);
    rdClose(false);
  }
}
function rdDownload(b) {
  const a = document.createElement("a");
  a.href = `/api/books/ebook/${encodeURIComponent(b.id)}?dl=1`;
  a.download = b.ebookFile?.name || "";
  document.body.append(a); a.click(); a.remove();
}

function rdShell(b) {
  Rd.b = b; Rd.at = ""; Rd.pct = 0; Rd.saved = b.ebookAt || ""; Rd.end = false;
  let el = $("#reader");
  if (!el) {
    el = document.createElement("div");
    el.id = "reader"; el.className = "reader";
    el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true");
    document.body.append(el);
    el.addEventListener("click", rdClick);
    el.addEventListener("change", (ev) => { if (ev.target.id === "rdToc" && ev.target.value) Rd.rend?.display(ev.target.value); });
  }
  el.setAttribute("aria-label", b.title);
  el.className = "reader rd-loading";
  el.innerHTML = `<div class="rd-bar"><button type="button" class="rd-x" data-rd="close" title="Close (Esc)" aria-label="Close">✕</button>` +
    `<div class="rd-title"><div>${esc(b.title)}</div><div class="muted small">${esc(b.author || "")}</div></div>` +
    `<select id="rdToc" aria-label="Contents" hidden></select>` +
    `<button type="button" data-rd="smaller" title="Smaller text" aria-label="Smaller text">A−</button><button type="button" data-rd="bigger" title="Bigger text" aria-label="Bigger text">A+</button></div>` +
    `<div class="rd-body"><button type="button" class="rd-turn" data-rd="prev" title="Previous page" aria-label="Previous page">‹</button>` +
    `<div id="rdPage" class="rd-page"><p class="muted rd-wait">Opening…</p></div>` +
    `<button type="button" class="rd-turn" data-rd="next" title="Next page" aria-label="Next page">›</button></div>` +
    `<div class="rd-foot"><span id="rdWhere" class="muted small"></span><button type="button" id="rdFin" data-rd="finish" hidden>Mark Finished</button><span id="rdPct" class="muted small"></span></div>`;
  el.hidden = false;
  document.body.classList.add("rd-open");
  el.querySelector(".rd-x").focus();
  return el;
}

function rdToc(toc) {
  const sel = $("#rdToc"); if (!sel || !toc?.length) return;
  const rows = [];
  const walk = (items, depth) => items.forEach((x) => { rows.push([x.href, `${"  ".repeat(depth)}${(x.label || "").trim()}`]); if (x.subitems?.length) walk(x.subitems, depth + 1); });
  walk(toc, 0);
  sel.innerHTML = `<option value="">Contents</option>` + rows.map(([h, l]) => `<option value="${esc(h)}">${esc(l)}</option>`).join("");
  sel.hidden = false;
}

// the app's colours (and the reader's text size) on the book's pages
function rdTheme() {
  if (!Rd.rend) return;
  const cs = getComputedStyle(document.documentElement), v = (n) => cs.getPropertyValue(n).trim();
  Rd.rend.themes.default({ body: { color: `${v("--text")} !important`, background: `${v("--panel")} !important` },
    "a, a:link, a:visited": { color: `${v("--accent")} !important` }, "img, svg": { "max-width": "100%" } });
  Rd.rend.themes.fontSize(`${rdSize()}%`);
}
function rdSize(d = 0) {
  let n = 100;
  try { n = +localStorage.getItem("ppe.rdSize") || 100; } catch {}
  if (d) {
    const k = Math.max(0, Math.min(RD_SIZES.length - 1, RD_SIZES.indexOf(RD_SIZES.reduce((a, x) => Math.abs(x - n) < Math.abs(a - n) ? x : a)) + d));
    n = RD_SIZES[k];
    try { localStorage.setItem("ppe.rdSize", n); } catch {}
  }
  return n;
}

function rdMoved(loc) {
  if (!loc?.start || !Rd.book) return;
  Rd.at = loc.start.cfi;
  const L = Rd.book.locations;
  Rd.pct = L && L.length() ? L.percentageFromCfi(Rd.at) : (loc.start.percentage || 0);
  Rd.end = !!loc.atEnd;
  const item = Rd.book.navigation?.get(loc.start.href);
  $("#rdWhere") && ($("#rdWhere").textContent = item?.label?.trim() || "");
  $("#rdPct") && ($("#rdPct").textContent = L && L.length() ? `${Math.floor(Rd.pct * 100)}%` : "");
  const fin = $("#rdFin"); if (fin) fin.hidden = !(Rd.end && !Rd.b?.finished);
  const toc = $("#rdToc"); if (toc && item) toc.value = [...toc.options].some((o) => o.value === item.href) ? item.href : "";
  clearTimeout(Rd.timer);
  Rd.timer = setTimeout(rdSave, 1500);
}
// where they're up to, to Audiobookshelf (once it's settled; at once on closing)
async function rdSave() {
  clearTimeout(Rd.timer);
  const b = Rd.b, at = Rd.at;
  if (!b || !at || at === Rd.saved) return;
  Rd.saved = at;
  const progress = Math.round(Rd.pct * 10000) / 10000;
  // (no connection: kept on the device, and sent once there is one: Offline.flushPlaces)
  if (noServer()) return Offline.queueEbookPlace(b.id, at, progress);
  try { await api(`/api/books/ebookplace/${encodeURIComponent(b.id)}`, { at, progress }); }
  catch (e) {
    if (!e.status || e.status >= 500) {             // (no connection, or the server or Audiobookshelf away)
      await Offline.queueEbookPlace(b.id, at, progress);
      if (!Rd.keptSaid) { Rd.keptSaid = true; toast(`${e.status ? "Couldn't reach Audiobookshelf" : "No connection"}: where you're up to is kept here, and sent once it can be`, 6000); }
      return;
    }
    if (Rd.saved === at) Rd.saved = ""; toast(`Couldn't save where you're up to: ${e.message}`, 6000);
  }
}

function rdTurn(d) { if (Rd.rend) (d > 0 ? Rd.rend.next() : Rd.rend.prev()); }
function rdKey(ev) {
  if (ev.key === "ArrowRight" || ev.key === "PageDown" || (ev.key === " " && !ev.shiftKey)) { ev.preventDefault?.(); rdTurn(1); }
  else if (ev.key === "ArrowLeft" || ev.key === "PageUp" || (ev.key === " " && ev.shiftKey)) { ev.preventDefault?.(); rdTurn(-1); }
  else if (ev.key === "Escape") rdClose();
}
document.addEventListener("keydown", (ev) => {
  if (!Rd.b || $("#reader")?.hidden || ev.target.closest?.("select, input, textarea")) return;
  rdKey(ev);
});
document.addEventListener("visibilitychange", () => { if (document.hidden && Rd.b) rdSave(); });
addEventListener("resize", () => { if (Rd.rend) rdTheme(); });

async function rdClick(ev) {
  const b = ev.target.closest("[data-rd]"); if (!b) return;
  const d = b.dataset.rd;
  if (d === "close") return rdClose();
  if (d === "prev" || d === "next") return rdTurn(d === "next" ? 1 : -1);
  if (d === "smaller" || d === "bigger") { rdSize(d === "bigger" ? 1 : -1); return rdTheme(); }
  if (d === "finish") {
    if (noServer()) return toast("Marking it finished needs a connection", 5000);
    b.disabled = true;
    await rdSave();
    try { await api(`/api/books/finished/${encodeURIComponent(Rd.b.id)}`, { finished: true }); Rd.b.finished = true; b.hidden = true; toast("Marked finished ✓"); }
    catch (e) { toast(e.message, 7000); b.disabled = false; }
  }
}

async function rdClose(refresh = true) {
  const el = $("#reader");
  if (Rd.b) await rdSave();
  try { Rd.book?.destroy(); } catch {}
  const was = Rd.b;
  Object.assign(Rd, { book: null, rend: null, b: null, at: "", pct: 0, end: false });
  if (el) { el.hidden = true; el.innerHTML = ""; }
  document.body.classList.remove("rd-open");
  // (its page, if it's showing: how far through, as it is now)
  if (refresh && was && typeof booksShown === "function" && booksShown()) booksRender();
}
