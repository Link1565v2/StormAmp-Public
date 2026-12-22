// The ebook reader (static/reader.js; audit 2026-11-27, M24), with the real code cut out of the file and run against
// stand-ins (a fake epub.js, a fake page, a fake server, a fake localStorage): where you're up to sent to
// Audiobookshelf (or kept on the device), the text size, a book's contents kept on the device, which formats open
// how, and the page keys. Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "reader.js"), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

const main = cut(src, "const Rd = {", 'document.addEventListener("keydown"', "reader.js's reader");
const tail = src.slice(src.indexOf("async function rdClick(ev)"));
if (!tail.includes("async function rdClose(")) throw new Error("reader.js's rdClick/rdClose aren't in the shape this harness cuts");

function storage(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
function el(id) {
  const cls = new Set();
  return { id, hidden: false, innerHTML: "", textContent: "", value: "", options: [], disabled: false, dataset: {},
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) },
    setAttribute() {}, addEventListener() {}, append() {}, focus() {}, querySelector: () => el(), closest() { return this; } };
}
const err = (status, message = "nope") => Object.assign(new Error(message), { status });

function reader({ ls = storage(), offline = false, local = null, epub = {} } = {}) {
  const els = {};
  const env = {
    localStorage: ls, toasts: [], calls: [], queued: [], opened: [], fetched: [], clicks: [],
    timers: [], fail: null, fetchStatus: 200, refreshed: 0,
    $: (s) => els[s] || null, els,
    esc: (s) => String(s == null ? "" : s),
    noServer: () => env.offline, offline,
    toast(m) { env.toasts.push(m); },
    async api(p, b) { env.calls.push([p, b]); if (env.fail) throw env.fail; return {}; },
    Offline: {
      ebook: async () => local, ebookPlace: async () => null,
      async queueEbookPlace(id, at, progress) { env.queued.push([id, at, progress]); },
    },
    async fetch(u) { env.fetched.push(u); return { ok: env.fetchStatus === 200, status: env.fetchStatus, arrayBuffer: async () => new ArrayBuffer(4) }; },
    ePub() {
      return { destroy() {}, spine: { get: (h) => (epub.spine || {})[h] }, loaded: { navigation: Promise.resolve({ toc: epub.toc || [] }), spine: Promise.resolve() } };
    },
    document: {
      createElement: (t) => { const e = el(); e.tag = t; e.click = () => env.clicks.push(e); e.remove = () => {}; return e; },
      head: { append: (s) => setImmediate(() => s.onload && s.onload()) },
      body: { append() {}, classList: { add() {}, remove() {} } },
    },
    window: { open: (u) => env.opened.push(u) },
    URL: { createObjectURL: () => "blob:x", revokeObjectURL() {} },
    setTimeout(f, ms) { env.timers.push(ms); return env.timers.length; }, clearTimeout() {},
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    booksShown: () => true, booksRender() { env.refreshed++; },
  };
  const names = ["localStorage", "$", "esc", "noServer", "toast", "api", "Offline", "fetch", "ePub", "document", "window", "URL",
    "setTimeout", "clearTimeout", "getComputedStyle", "booksShown", "booksRender"];
  const live = names.map((n) => (n === "noServer" ? () => env.offline : env[n]));
  Object.assign(env, new Function(...names, main + tail +
    "\nreturn { Rd, RD_SIZES, rdContents, rdSpineOf, rdSize, rdMoved, rdSave, rdKey, rdClick, rdClose, openReader };")(...live));
  return env;
}
const book = (o = {}) => ({ id: "li 1/2", title: "Dune", ebookFile: { format: "epub", size: 1000, name: "Dune.epub" }, ...o });

(async () => {
  console.log("Where you're up to, to Audiobookshelf");
  {
    const R = reader();
    R.Rd.b = book(); R.Rd.at = "epubcfi(/6/14!/4/2)"; R.Rd.pct = 0.123456; R.Rd.saved = "";
    await R.rdSave();
    ok(R.calls.length === 1 && R.calls[0][0] === "/api/books/ebookplace/li%201%2F2", "sent for the book (its id made safe for the address)");
    ok(R.calls[0][1].at === "epubcfi(/6/14!/4/2)" && R.calls[0][1].progress === 0.1235, "...with the place and how far through (to 4 places)");
    await R.rdSave();
    ok(R.calls.length === 1, "the same place again: not sent again");
    R.Rd.at = "";
    await R.rdSave();
    R.Rd.b = null; R.Rd.at = "epubcfi(/6/2)";
    await R.rdSave();
    ok(R.calls.length === 1, "no place yet, or no book open: nothing sent");
  }
  {
    const R = reader({ offline: true });
    R.Rd.b = book(); R.Rd.at = "epubcfi(/6/4)"; R.Rd.pct = 0.5;
    await R.rdSave();
    ok(R.calls.length === 0 && R.queued.length === 1 && R.queued[0][2] === 0.5, "no connection: kept on the device to send later");
  }
  for (const [what, e] of [["no answer at all", err(0, "Failed to fetch")], ["Audiobookshelf away (502)", err(502)]]) {
    const R = reader();
    R.Rd.b = book(); R.Rd.at = "epubcfi(/6/4)"; R.fail = e;
    await R.rdSave();
    R.Rd.at = "epubcfi(/6/6)";
    await R.rdSave();
    ok(R.queued.length === 2 && R.toasts.length === 1 && /kept here/.test(R.toasts[0]), `${what}: kept on the device, and said so once`);
  }
  {
    const R = reader();
    R.Rd.b = book(); R.Rd.at = "epubcfi(/6/4)"; R.fail = err(403, "Not yours");
    await R.rdSave();
    ok(R.queued.length === 0 && R.Rd.saved === "" && /Couldn't save where you're up to: Not yours/.test(R.toasts[0]), "a final no (403): said why, not kept, and tried again next page");
  }

  console.log("Turning pages");
  {
    const R = reader();
    R.els["#rdFin"] = el(); R.els["#rdPct"] = el(); R.els["#rdWhere"] = el();
    const L = { n: 0, length: () => L.n, percentageFromCfi: () => 0.42 };
    R.Rd.book = { locations: L, navigation: { get: (h) => (h === "c2.xhtml" ? { label: " Chapter 2 ", href: "c2.xhtml" } : null) } };
    R.Rd.b = book();
    R.rdMoved({ start: { cfi: "epubcfi(/6/4)", href: "c2.xhtml", percentage: 0.3 }, atEnd: false });
    ok(R.Rd.at === "epubcfi(/6/4)" && R.Rd.pct === 0.3 && R.els["#rdPct"].textContent === "", "before the book's measured: epub.js's own guess, and no % shown");
    ok(R.els["#rdWhere"].textContent === "Chapter 2" && R.els["#rdFin"].hidden && R.timers.pop() === 1500, "the chapter shown; saved once the page has settled (1.5 s)");
    L.n = 100;
    R.rdMoved({ start: { cfi: "epubcfi(/6/40)", href: "x" }, atEnd: true });
    ok(R.Rd.pct === 0.42 && R.els["#rdPct"].textContent === "42%" && !R.els["#rdFin"].hidden, "measured: the %; at the end, Mark Finished shows");
    R.Rd.b.finished = true;
    R.rdMoved({ start: { cfi: "epubcfi(/6/40)", href: "x" }, atEnd: true });
    ok(R.els["#rdFin"].hidden, "...but not for a book already finished");
    const n = R.timers.length;
    R.rdMoved(null); R.rdMoved({});
    ok(R.timers.length === n, "a move with no place in it: ignored");
  }
  {
    const R = reader();
    const turned = [];
    R.Rd.rend = { next: () => turned.push(1), prev: () => turned.push(-1) };
    for (const k of [["ArrowRight"], ["PageDown"], [" "], ["ArrowLeft"], ["PageUp"], [" ", true], ["a"]]) R.rdKey({ key: k[0], shiftKey: !!k[1] });
    ok(turned.join(",") === "1,1,1,-1,-1,-1", "→, Page Down and Space turn on; ←, Page Up and Shift+Space back; other keys nothing");
    ok(R.rdSpineOf("epubcfi(/6/14!/4/2)") === 6 && R.rdSpineOf("") === -1 && R.rdSpineOf(null) === -1 && R.rdSpineOf("epubcfi(/4/2)") === -1,
      "which part of the book a place is in (/6/14: the 7th, counted from 0 as 6); not a place: none");
  }

  console.log("Text size (kept on this device)");
  {
    const ls = storage();
    const R = reader({ ls });
    ok(R.rdSize() === 100, "to start with: 100%");
    R.rdSize(1); R.rdSize(1);
    ok(ls.getItem("ppe.rdSize") === "120", "two steps bigger: 120%, kept");
    for (let i = 0; i < 20; i++) R.rdSize(1);
    ok(R.rdSize() === 200, "no bigger than 200%");
    for (let i = 0; i < 20; i++) R.rdSize(-1);
    ok(R.rdSize() === 80, "no smaller than 80%");
    ls.setItem("ppe.rdSize", "123");
    ok(R.rdSize(1) === 135, "a size kept that isn't one of the steps: the step after the nearest one");
    ls.setItem("ppe.rdSize", "junk");
    ok(R.rdSize() === 100, "a size kept that isn't a number: 100%");
    const broken = reader({ ls: { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } } });
    ok(broken.rdSize() === 100 && broken.rdSize(1) === 110, "storage blocked (a private window): still works, at 100%");
  }

  console.log("A book's contents, kept on this device");
  {
    const ls = storage();
    const epub = {
      toc: [{ label: "  Part\n One ", href: "p1.xhtml", subitems: [{ label: "Ch 1", href: "c1.xhtml", subitems: [{ label: "Sec", href: "s.xhtml", subitems: [{ label: "Too deep", href: "d.xhtml" }] }] }] },
        { label: "", href: "blank.xhtml" }, { label: "No link" }],
      spine: { "p1.xhtml": { index: 0 }, "c1.xhtml": { index: 1 } },
    };
    const R = reader({ ls, epub });
    const b = book();
    const [a, a2] = [R.rdContents(b), R.rdContents(b)];
    ok(a === a2, "asked twice at once: the book is read once");
    const rows = await a;
    ok(rows.map((r) => `${r.depth}:${r.label}:${r.spine}`).join("|") === "0:Part One:0|1:Ch 1:1|2:Sec:-1", "its contents three levels deep, untitled or unlinked ones left out, each with its part of the book");
    ok(R.fetched[0] === "/api/books/ebook/li%201%2F2", "from Audiobookshelf (through StormAmp) when it isn't downloaded here");
    const R2 = reader({ ls, epub });
    ok((await R2.rdContents(b)).length === 3 && R2.fetched.length === 0, "the next time: from the device, the book not fetched again");
    const R3 = reader({ ls, epub });
    await R3.rdContents(book({ ebookFile: { format: "epub", size: 2000 } }));
    ok(R3.fetched.length === 1, "a new file for the book (another size): read again");
    const many = {};
    for (let i = 0; i < 40; i++) many[`old${i}:1`] = [];
    const ls2 = storage({ "ppe.bkTocs": JSON.stringify(many) });
    await reader({ ls: ls2, epub }).rdContents(b);
    const kept = Object.keys(JSON.parse(ls2.getItem("ppe.bkTocs")));
    ok(kept.length === 40 && !kept.includes("old0:1") && kept.includes("li 1/2:1000"), "only the last 40 books' are kept (the oldest goes)");
    const ls3 = storage({ "ppe.bkTocs": "{not json" });
    ok((await reader({ ls: ls3, epub }).rdContents(b)).length === 3, "a spoilt copy on the device: read again, no error");
    ok((await reader({ offline: true, epub }).rdContents(b)) === null, "no connection and not downloaded: none (nothing to read)");
    const R4 = reader({ epub }); R4.fetchStatus = 404;
    let threw = "";
    try { await R4.rdContents(b); } catch (e) { threw = e.message; }
    ok(threw === "Couldn't get the ebook (404)", "the server can't give it: an error that says so");
  }

  console.log("Opening a book");
  {
    const R = reader();
    await R.openReader(book({ ebookFile: null }));
    ok(R.toasts[0] === "That book has no ebook", "a book with no ebook: said so");
    const O = reader({ offline: true });
    await O.openReader(book());
    ok(/isn't downloaded on this device/.test(O.toasts[0]) && O.fetched.length === 0, "no connection and not downloaded: said so");
    const P = reader();
    await P.openReader(book({ ebookFile: { format: "pdf" } }));
    ok(P.opened[0] === "/api/books/ebook/li%201%2F2", "a PDF: opens in the browser's own viewer");
    const M = reader();
    await M.openReader(book({ ebookFile: { format: "mobi", name: "Dune.mobi" } }));
    ok(M.clicks.length === 1 && M.clicks[0].href === "/api/books/ebook/li%201%2F2?dl=1" && M.clicks[0].download === "Dune.mobi", "another format (MOBI...): downloaded, under its own name");
  }

  console.log("Mark Finished, and closing");
  {
    const R = reader();
    R.Rd.b = book(); R.Rd.at = "epubcfi(/6/8)"; R.Rd.pct = 1;
    const btn = Object.assign(el(), { dataset: { rd: "finish" } });
    await R.rdClick({ target: { closest: () => btn } });
    ok(R.calls.map((c) => c[0]).join(" ") === "/api/books/ebookplace/li%201%2F2 /api/books/finished/li%201%2F2" && R.calls[1][1].finished === true,
      "Mark Finished: the place sent first, then finished");
    ok(R.Rd.b.finished && btn.hidden, "...and the button goes");
    const F = reader();
    F.Rd.b = book(); F.fail = err(500, "ABS down");
    const b2 = Object.assign(el(), { dataset: { rd: "finish" } });
    await F.rdClick({ target: { closest: () => b2 } });
    ok(!F.Rd.b.finished && !b2.disabled && F.toasts.includes("ABS down"), "it can't be marked: said why, and the button can be pressed again");
    const N = reader({ offline: true });
    N.Rd.b = book();
    await N.rdClick({ target: { closest: () => Object.assign(el(), { dataset: { rd: "finish" } }) } });
    ok(/needs a connection/.test(N.toasts[0]) && N.calls.length === 0, "no connection: says it needs one");
    const C = reader();
    C.els["#reader"] = el();
    C.Rd.b = book(); C.Rd.at = "epubcfi(/6/10)";
    await C.rdClose();
    ok(C.calls.length === 1 && C.Rd.b === null && C.els["#reader"].hidden && C.refreshed === 1, "closing: the place sent at once, the reader gone, and the book's page brought up to date");
    const C2 = reader();
    C2.Rd.b = book();
    await C2.rdClose(false);
    ok(C2.refreshed === 0, "closed to open another: the book's page left alone");
  }

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
