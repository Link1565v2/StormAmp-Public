// Performance fixes from the 2026-11-27 audit (M18, M20, M21), with the real code cut out of static/sw.js,
// static/app.js and static/viz.js and run against stand-ins. Run by tests/run_all.py (check_perf_batch.py).
//
// M21: the service worker asked the server again for each of the app's ~35 files on every launch (each able to wait
//      5 s on a poor connection). Now a file asked for with its version (?v=NNN) comes from the copy kept for that
//      version, with no ask; anything else is asked for as before.
// M18: the playlist view's and the editor's filter boxes rebuilt every row on each key, and typing the playlist's
//      name did too. Now a long list waits for a pause in the typing, and the name leaves the rows alone.
// M20: a 25 ms diagnostics timer ran from page load on every phone, forever. Now only while a visualiser draws with
//      Playback Logging on and the page in view.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, "static", f), "utf8");
const cut = (src, a, b, what) => {
  const i = src.indexOf(a), j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return src.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

// ---------------------------------------------------------------- M21: the service worker
function worker(src) {
  const store = new Map();
  const res = (status, body, etag) => ({ status, ok: status >= 200 && status < 300, body,
    headers: { get: (h) => (h === "ETag" ? etag || null : null) }, clone() { return res(status, body, etag); } });
  const env = { asked: [], server: { "/app.js": ["app v2", '"e2"'] }, down: false, handlers: {} };
  const cache = { match: async (k) => store.get(k) || undefined, put: async (k, r) => { store.set(k, r); }, addAll: async () => {} };
  const self = { addEventListener: (n, f) => { env.handlers[n] = f; }, skipWaiting() {}, clients: { claim() {} } };
  const caches = { open: async () => cache, keys: async () => [], delete: async () => true };
  const fetch = async (u, opt = {}) => {
    const p = new URL(typeof u === "string" ? u : u.url).pathname;
    env.asked.push(p);
    if (env.down) throw new TypeError("Failed to fetch");
    const [body, etag] = env.server[p] || [null, null];
    if (!body) return res(404, "");
    if ((opt.headers || {})["If-None-Match"] === etag) return res(304, "", etag);
    return res(200, body, etag);
  };
  new Function("self", "caches", "fetch", "location", "Request", "Response", src)(self, caches, fetch, { origin: "https://music.example.com" },
    function Request(u) { this.url = u; }, { error: () => res(0, "error") });
  env.store = store;
  env.get = async (p, mode = "no-cors") => {
    let out;
    env.handlers.fetch({ request: { url: "https://music.example.com" + p, method: "GET", mode }, respondWith: (pr) => { out = pr; } });
    return out ? await out : "not handled";
  };
  return env;
}

(async () => {
  console.log("M21: the app's own files at launch");
  {
    const W = worker(read("sw.js"));
    let r = await W.get("/app.js?v=680");
    ok(r.body === "app v2" && W.asked.length === 1, "first time: asked for, and kept");
    W.asked.length = 0;
    r = await W.get("/app.js?v=680");
    ok(r.body === "app v2" && W.asked.length === 0, "the next launch, the same version: the kept copy, with no ask at all");
    W.server["/app.js"] = ["app v3", '"e3"'];
    r = await W.get("/app.js?v=681");
    ok(r.body === "app v3" && W.asked.length === 1, "a new version named by the page: asked for, and the new one used");
    W.asked.length = 0;
    r = await W.get("/app.js");
    ok(r.body === "app v3" && W.asked.length === 1, "asked for with no version (tv.html, guide.html): asked every time, as before");
    W.asked.length = 0;
    r = await W.get("/app.js?v=681&x=1");
    ok(W.asked.length === 1, "...and so is anything with more than the version in it");
    W.down = true;
    r = await W.get("/app.js?v=999");
    ok(r.body === "app v3", "offline, a version it hasn't kept: the latest copy, as before");
    W.down = false; W.asked.length = 0;
    r = await W.get("/api/session?v=1");
    ok(r === "not handled", "API calls are still never touched");
  }
  {
    const W = worker(read("sw.js"));                // (a copy kept without its version, the server says unchanged)
    await W.get("/app.js");
    W.asked.length = 0;
    let r = await W.get("/app.js?v=680");
    ok(r.body === "app v2" && W.asked.length === 1, "a copy kept from before: asked once (unchanged, 304)...");
    W.asked.length = 0;
    r = await W.get("/app.js?v=680");
    ok(r.body === "app v2" && W.asked.length === 0, "...then kept for that version, no more asks");
  }
  const before = path.join(ROOT, "rollback", "sw.js.before-perf-2026-11-27");
  if (fs.existsSync(before)) {
    const W = worker(fs.readFileSync(before, "utf8"));
    await W.get("/app.js?v=680"); W.asked.length = 0;
    await W.get("/app.js?v=680");
    ok(W.asked.length === 1, "(the code before: asked again every launch)");
  }

  // ---------------------------------------------------------------- M18: filter boxes
  console.log("M18: typing in the filter boxes");
  const app = read("app.js");
  const typedSrc = cut(app, "function typed(rows, f) {", "$(\"#pvFilter\")", "app.js's typed");
  const timers = [];
  const env = { clearTimeout: (t) => { if (timers[t - 1]) timers[t - 1].gone = true; },
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; } };
  const typed = new Function("clearTimeout", "setTimeout", typedSrc + "\nreturn typed;")(env.clearTimeout, env.setTimeout);
  let runs = 0;
  typed(120, () => runs++);
  ok(runs === 1 && !timers.length, "a short list: each key answered at once, as before");
  for (let k = 0; k < 6; k++) typed(5000, () => runs++);
  ok(runs === 1, "a 5,000-song list: nothing rebuilt while the keys come");
  timers.filter((t) => !t.gone).forEach((t) => t.f());
  ok(runs === 2 && timers.filter((t) => !t.gone).length === 1, "...and rebuilt once, when the typing pauses");
  ok(/\$\("#pvFilter"\)\.oninput = \(\) => typed\(/.test(app) && /\$\("#rowFilter"\)\.oninput = \(\) => typed\(/.test(app),
    "both the playlist view's and the editor's filter boxes go through it");
  const ed = cut(app, "function renderEditor(rowsToo = true) {", "function renderSelBar()", "app.js's renderEditor");
  ok(ed.indexOf("if (!rowsToo) return;") > 0 && ed.indexOf("if (!rowsToo) return;") < ed.indexOf('$("#tbody")')
    && /\$\("#edTitle"\)\.oninput = \(\) => \{[^}]*renderEditor\(false\)/.test(app),
    "typing the playlist's name updates Unsaved and the buttons, not the rows");

  // the wide screen's rows: grids with the table's columns (one per header cell, or every cell after shifts)
  const css = read("style.css");
  const wide = cut(css, "@media (min-width: 821px) {\r\n  #pvTbl, #pvTbl thead", "\r\n}\r\n", "style.css's wide-screen rows");
  for (const id of ["pvTbl", "tbl"]) {
    const cols = (new RegExp(`#${id} tr \\{ display: grid; grid-template-columns: ([^;]+);`).exec(wide) || [, ""])[1]
      .replace(/minmax\([^)]*\)/g, "x").trim().split(/\s+/).filter(Boolean).length;
    const ths = (cut(read("index.html"), `id="${id}"`, "</tr>", `index.html's #${id}`).match(/<th\b/g) || []).length;
    ok(cols === ths && cols > 0, `#${id} on a wide screen: one grid column per header cell (${cols} of ${ths})`);
  }
  ok(/#pvTbl tbody > tr, #tbl tbody > tr \{ content-visibility: auto;/.test(wide) && /#pvTbl thead, #tbl thead \{ position: sticky;/.test(wide),
    "...rows off screen skipped until near, and the header still stays at the top");

  // ---------------------------------------------------------------- M20: the diagnostics timer
  console.log("M20: the phone's diagnostics timer");
  const viz = read("viz.js");
  const hbSrc = cut(viz, "const hb = {", "  function frameStats", "viz.js's timer");
  const ivs = [];
  const V = { raf: 0, diagOn: true, diagWanted: false, document: { hidden: false } };
  const mk = new Function("V", "setInterval", "clearInterval", "performance", "document",
    `let raf;
     ${hbSrc.replace(/\bdiagOn\b/g, "V.diagOn").replace(/\bdiagWanted\b/g, "V.diagWanted").replace(/!!raf/g, "!!V.raf")}
     return { hb, hbStart };`);
  const H = mk(V, (f, ms) => { ivs.push({ f, ms, on: true }); return ivs.length; }, (t) => { if (ivs[t - 1]) ivs[t - 1].on = false; },
    { now: () => Date.now() }, V.document);
  ok(!ivs.length, "page load: no timer");
  V.raf = 1; H.hbStart();
  ok(!ivs.length, "a visualiser drawing, Playback Logging off: no timer");
  V.diagWanted = true; H.hbStart(); H.hbStart();
  ok(ivs.length === 1 && ivs[0].ms === 25, "Playback Logging on and drawing: the one timer (not one per frame)");
  ivs[0].f();
  ok(ivs[0].on, "...which keeps going while it draws");
  V.document.hidden = true; ivs[0].f();
  ok(!ivs[0].on, "screen locked or page hidden: it stops itself");
  V.document.hidden = false; H.hbStart(); V.raf = 0; ivs[1].f();
  ok(ivs.length === 2 && !ivs[1].on, "the visualiser closed: it stops itself");
  ok(/hbStart\(\);/.test(cut(viz, "function frameStats(now, took) {", "fs.hbAt = hb.n;", "viz.js's frameStats"))
    && !/if \(pcmMode\(\)\) setInterval/.test(viz), "it's started only from the visualiser's own frames, never at load");

  // ---------------------------------------------------------------- M21: the visualiser files, read when wanted
  console.log("M21: the big visualiser files");
  const LATE = ["vizshapes.js", "vizflow.js", "vizmesh.js", "vizvapor.js", "vizpsalm.js", "vizpipes.js", "vizmaze.js", "vizaqua.js", "vizbounce.js", "vizslice.js", "vizgazer.js"];   // (Maze's too, 2026-12-05, and Star Gazer's, 2026-12-19)
  const page = read("index.html"), sw = read("sw.js");
  ok(LATE.every((f) => !page.includes(`<script src="${f}`)), "index.html doesn't read Flow, Waves, Pipes, Vaporwave, Psalms or their shapes at launch");
  ok(["vizset.js", "viztheme.js", "vizscene.js", "vizclassic.js", "viz.js"].every((f) => page.includes(`<script src="${f}?v=`)), "...the rest of the visualiser still is");
  const list = (/const VIZ_LATER = \[([^\]]*)\]/.exec(viz) || [, ""])[1];
  ok(JSON.stringify(JSON.parse("[" + list + "]")) === JSON.stringify(LATE), "viz.js reads those eight, the shapes first (Flow and Waves need them)");
  ok(LATE.every((f) => sw.includes(`"/${f}"`)), "the app still keeps all eight for offline");
  ok(/s\.src = f \+ lateVer; s\.async = false;/.test(viz) && /s\.onload = \(\) => \{ lateSt\[f\] = 2; lateLanded\(\); \};/.test(viz) && /s\.onerror = \(\) => \{ lateSt\[f\] = 3; [^\n]*lateLanded\(\); \};/.test(viz),
    "...in order, with the page's version (so the kept copy's used), and one that fails doesn't hold the rest up (check_viz_perf: what shows then)");
  ok(/if \(late < 2 && canNow\(\) && !np\.hidden\) later\(\);/.test(viz) && /const show = late === 2 && /.test(viz),
    "asked for once Now Playing opens where a visualiser can show; the visualiser waits for them");
  ok(["flowOk", "wavesOk", "pipesOk"].every((n) => new RegExp(`const ${n} = \\(\\) => \\{ if \\(\\w+ === undefined\\) \\{ if \\(late < 2\\) \\{ later\\(\\); return false; \\}`).test(viz)),
    "Flow, Waves and Pipes aren't counted as \"can't work here\" while their files are still coming");
  ok(/function glWorks\(s\) \{\n    if \(late < 2\) return false;/.test(viz), "asking whether one of them works here (it's asked at launch) doesn't read the files (check_viz_perf runs it)");

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
