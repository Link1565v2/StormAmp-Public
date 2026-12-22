// The app's own kept copy (static/sw.js): a new version carries over the files that haven't changed instead of
// downloading all of them again (audit 2026-11-29: about 10 MB on every device for every small edit). The real
// code, cut from the file, against a stand-in server and stand-in caches.
"use strict";
const fs = require("fs"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "static", "sw.js"), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const code = cut(src, "async function fillShell()", 'self.addEventListener("install"', "sw.js's fillShell");

function world(server, kept, SHELL, CACHE) {
  // server: {url: {etag, body} | status}; kept: {cacheName: {url: {etag, body}}}
  const asked = [];
  const res = (status, etag, body) => ({ status, ok: status >= 200 && status < 300, body, headers: { get: (h) => (h === "ETag" ? etag || null : null) } });
  const stores = {};
  for (const k of Object.keys(kept)) { stores[k] = new Map(); for (const u of Object.keys(kept[k])) stores[k].set(u, res(200, kept[k][u].etag, kept[k][u].body)); }
  const caches = {
    keys: async () => Object.keys(stores),
    open: async (k) => { stores[k] = stores[k] || new Map(); const m = stores[k]; return { match: async (u) => m.get(u), put: async (u, r) => { m.set(u, r); } }; },
  };
  const fetch = async (u, o) => {
    const f = server[u], inm = (o.headers || {})["If-None-Match"];
    asked.push({ u, inm: inm || null, cache: o.cache, got: typeof f === "number" ? 0 : f && inm === f.etag ? 0 : f ? f.body.length : 0 });
    if (typeof f === "number") return res(f);
    if (!f) return res(404);
    return inm && inm === f.etag ? res(304, f.etag) : res(200, f.etag, f.body);
  };
  const run = new Function("caches", "fetch", "SHELL", "CACHE", code + "\nreturn fillShell();");
  return { asked, stores, go: () => run(caches, fetch, SHELL, CACHE) };
}

(async () => {
  const SHELL = ["/", "/app.js", "/zelda.png", "/new.png"];
  const server = { "/": { etag: "i2", body: "page v2" }, "/app.js": { etag: "a2", body: "app v2" },
                   "/zelda.png": { etag: "z1", body: "x".repeat(1000) }, "/new.png": { etag: "n1", body: "y".repeat(500) } };
  const old = { "/": { etag: "i1", body: "page v1" }, "/app.js": { etag: "a1", body: "app v1" }, "/zelda.png": { etag: "z1", body: "x".repeat(1000) } };
  let w = world(server, { "ppe-shell-1": old, "other-cache": { "/zelda.png": { etag: "zz", body: "not ours" } } }, SHELL, "ppe-shell-2");
  await w.go();
  const now = w.stores["ppe-shell-2"];
  ok(SHELL.every((u) => now.get(u) && now.get(u).body === server[u].body), "a new version: every file is in the new cache, each as the server has it");
  ok(w.asked.length === 4 && w.asked.every((a) => a.cache === "no-store"), "each asked for once, past the browser's own copies");
  ok(w.asked.find((a) => a.u === "/zelda.png").inm === "z1" && w.asked.find((a) => a.u === "/zelda.png").got === 0, "a picture that hasn't changed: asked with its ETag, nothing downloaded");
  ok(w.asked.filter((a) => a.got > 0).map((a) => a.u).sort().join() === "/,/app.js,/new.png", "only what changed, and what's new, is downloaded");
  ok(w.asked.find((a) => a.u === "/new.png").inm === null, "a file the last version didn't have: asked for plainly");

  w = world(server, {}, SHELL, "ppe-shell-2");
  await w.go();
  ok(SHELL.every((u) => w.stores["ppe-shell-2"].get(u).body === server[u].body) && w.asked.every((a) => !a.inm), "first install: all of it fetched");

  w = world({ ...server, "/app.js": 503 }, { "ppe-shell-1": old }, SHELL, "ppe-shell-2");
  let threw = false;
  try { await w.go(); } catch (e) { threw = true; }
  ok(threw, "one file failing: the install fails (the last version stays), as addAll did");

  w = world({ ...server, "/zelda.png": undefined }, { "ppe-shell-1": old }, SHELL, "ppe-shell-2");
  threw = false;
  try { await w.go(); } catch (e) { threw = true; }
  ok(threw, "a file gone from the server: not carried over from the old copy");

  // a kept copy with no ETag is never trusted to be current
  w = world(server, { "ppe-shell-1": { "/zelda.png": { etag: null, body: "stale" } } }, SHELL, "ppe-shell-2");
  await w.go();
  ok(w.stores["ppe-shell-2"].get("/zelda.png").body === server["/zelda.png"].body, "a kept copy with no ETag: fetched again");

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})();
