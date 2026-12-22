"use strict";
// Settings › Genres' page (static/genres.js), the real code run against stand-ins (plain node, no browser, no server):
// Put Back for the last Remove (audit 2026-12-11, 31) - shown only when there is one, asked first, one POST to
// /api/genres/putback (api() sends it with X-PPE, as every POST), a toast of what went back, and gone once it has -
// and after a Remove, how many artists kept the genre.
// node tests/check_genres_ui.js --before: runs the copy from before (rollback\), to see the checks fail.
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const file = process.argv.includes("--before") ? path.join(ROOT, "rollback", "genres.js.before-audit-2026-12-11") : path.join(ROOT, "static", "genres.js");
const src = fs.readFileSync(file, "utf8");
let bad = 0;
const ok = (cond, what) => { console.log(`${cond ? "ok  " : "BAD "} ${what}`); if (!cond) bad++; };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tick = () => new Promise((r) => setTimeout(r, 0));

// the page: its HTML, and the boxes in it by id (each holds what's drawn in it)
function mkPage() {
  const ids = new Map();
  const box = (id) => { if (!ids.has(id)) ids.set(id, { id, innerHTML: "", textContent: "", hidden: false }); return ids.get(id); };
  const page = {
    _html: "", listeners: {},
    set innerHTML(h) { this._html = h; ids.clear(); },
    get innerHTML() { return this._html; },
    querySelector(sel) { const id = sel.replace(/^#/, ""); return new RegExp(`id="${id}"`).test(this._html) ? box(id) : null; },
    addEventListener(t, f) { this.listeners[t] = f; },
    text() { return [this._html, ...[...ids.values()].map((b) => b.innerHTML + " " + b.textContent)].join(" "); },
  };
  return page;
}
// a click on a button with this data- attribute
const btn = (attr) => ({ closest: (sel) => (sel === `[${attr}]` ? { dataset: {} } : null), dataset: {} });

(async () => {
  const calls = [], toasts = [];
  let last = { id: "abc123", genre: "Religious", albums: 2, artists: 1, at: 1765400000 };
  let stale = false, partial = false;
  const server = {
    "/api/genres": () => ({ at: 1765400000, genres: [{ title: "Religious", albums: 3 }], lastRemoval: last }),
    "/api/genres/putback": () => {
      if (stale) { stale = false; last = { id: "def456", genre: "Rock", albums: 1, artists: 0, at: 1765400100 }; throw Object.assign(new Error("That was changed since: reload"), { status: 409 }); }
      if (partial) { partial = false; last = { id: "abc123", genre: "Religious", albums: 0, artists: 1, at: 1765400000 };
        return { genre: "Religious", albums: 2, artists: 0, failed: [{ title: "Skillet", error: "HTTP 500" }], left: 1 }; }
      last = null; return { genre: "Religious", albums: 2, artists: 1, failed: [] }; },
    "/api/genres/remove": () => ({ albums: 1, artists: 0, artistsKept: 1, failed: [] }),
  };
  const api = async (p, body) => { calls.push([p, body]); const f = server[p.split("?")[0]]; if (p.startsWith("/api/genres/albums")) return { genre: "Religious", albums: [{ key: "a1", title: "T", artist: "Skillet", genres: ["Religious", "Rock"] }] }; return f(); };
  const page = mkPage();
  const dialog = async (t, h, o) => { o.onOpen({ querySelector: () => page }); };
  const env = new Function("api", "dialog", "toast", "esc", "art", "TF", src + "\nreturn { genresDialog, genClick, GEN };")(
    api, dialog, (m) => toasts.push(m), esc, () => "<img>", require("../static/textfold.js"));
  await env.genresDialog();
  ok(/Put Back/.test(page.text()) && /Religious/.test(page.text()), "Settings › Genres shows the last removal with a Put Back button");
  calls.length = 0;
  await env.genClick({ target: btn("data-gen-putback") }, page);
  ok(!calls.length && /Put Religious on 2 albums and 1 artist back/.test(page.text()) && /Yes, Put It Back/.test(page.text()), "Put Back asks first (nothing sent yet)");
  await env.genClick({ target: btn("data-gen-back-no") }, page);
  ok(!calls.length && !/Yes, Put It Back/.test(page.text()), "Cancel: nothing put back");
  await env.genClick({ target: btn("data-gen-putback") }, page);
  await env.genClick({ target: btn("data-gen-back-yes") }, page);
  const post = calls.find(([p]) => p === "/api/genres/putback");
  ok(!!post && post[1] && post[1].id === "abc123" && post[1].at === 1765400000 && post[1].genre === "Religious",
    `Yes: one POST to /api/genres/putback naming the removal shown (id, at, genre; api() sends POSTs with X-PPE) (${JSON.stringify(post && post[1])})`);
  ok(toasts.some((m) => /^Put Religious back on 2 albums and 1 artist\./.test(m)), `a toast says what was put back (${toasts.join(" | ")})`);
  ok(!/Put Back/.test(page.text()), "once put back, there's nothing left to put back");

  // another window removed something meanwhile: the server refuses (409), the page shows the removal there is now
  last = { id: "abc123", genre: "Religious", albums: 2, artists: 1, at: 1765400000 }; stale = true;
  calls.length = 0; toasts.length = 0;
  await env.genClick({ target: btn("data-gen-back") }, page);
  await env.genClick({ target: btn("data-gen-fresh") }, page);
  await env.genClick({ target: btn("data-gen-putback") }, page);
  await env.genClick({ target: btn("data-gen-back-yes") }, page);
  ok(toasts.some((m) => /changed since/.test(m)) && /Last removed: Rock/.test(page.text()), "a stale page: refused, said, and the page shows the removal there is now");

  // some couldn't be put back: said, and Put Back stays for those (review 2026-12-11)
  last = { id: "abc123", genre: "Religious", albums: 2, artists: 1, at: 1765400000 }; partial = true;
  toasts.length = 0;
  await env.genClick({ target: btn("data-gen-fresh") }, page);
  await env.genClick({ target: btn("data-gen-putback") }, page);
  await env.genClick({ target: btn("data-gen-back-yes") }, page);
  ok(toasts.some((m) => /Put Religious back on 2 albums\./.test(m) && /Skillet \(HTTP 500\)/.test(m) && /Press Put Back again/.test(m)),
    `some failed: the toast says what went back, what didn't, and to press again (${toasts.join(" | ")})`);
  ok(/Put Back/.test(page.text()) && /from 1 artist[,.]/.test(page.text()), "...and Put Back stays, for the 1 artist left");

  // a Remove: says how many artists kept it
  await env.genClick({ target: { closest: (s) => (s === "[data-genre]" ? { dataset: { genre: "Religious" } } : null) } }, page);
  await env.genClick({ target: btn("data-gen-yes") }, page);
  ok(/1 artist kept it/.test(page.text()), "after a Remove: how many artists kept the genre");

  console.log(bad ? `\n${bad} BAD` : "\nall ok");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("BAD  stopped: " + (e && e.stack || e)); process.exit(1); });
