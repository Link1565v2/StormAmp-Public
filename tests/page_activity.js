// The header's Activity (static/activity.js; audit 2026-11-27, M24), with the real code cut out of the file and run
// against stand-ins (a fake page, a fake server): what the badge counts, what the panel shows and to whom, how often
// it asks, and what it does with a missing or partial answer. Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "activity.js"), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const tries = (f) => { try { return [true, f()]; } catch (e) { return [false, e]; } };

const code = cut(src, "const Act = {", '$("#btnActivity").onclick', "activity.js's Activity");
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plural = (n, w) => `${n} ${n === 1 ? w : w + "s"}`;
const fmtDur = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "");

function el() {
  const cls = new Set();
  return { hidden: false, innerHTML: "", textContent: "", title: "", attrs: {}, style: {},
    classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) },
    setAttribute(k, v) { this.attrs[k] = String(v); }, querySelector() { return this.badge; } };
}
function activity({ user = { id: "plex:2" }, local = [], news = null, offline = false } = {}) {
  const btn = el(); btn.badge = el();
  const panel = el();
  const env = {
    S: { server: null, user }, Offline: { jobs: () => local }, Fol: news ? { d: { news } } : undefined,
    MV: { seen: [], changed(x) { env.MV.seen.push(x); } },
    $: (s) => (s === "#btnActivity" ? btn : s === "#actPanel" ? panel : null),
    esc, plural, fmtDur, tdrType: (t) => t, noServer: () => offline,
    document: { hidden: false }, window: {},
    answer: {}, fail: null, asked: 0, timers: [],
    async api(p) { env.asked++; if (env.fail) throw env.fail; return env.answer; },
    setTimeout(f, ms) { env.timers.push(ms); return env.timers.length; }, clearTimeout() {},
    isPhone: () => false,   // (app.js: a wide window here)
  };
  const names = ["S", "Offline", "Fol", "MV", "$", "esc", "plural", "fmtDur", "tdrType", "noServer", "document", "window", "api", "setTimeout", "clearTimeout", "isPhone"];
  Object.assign(env, new Function(...names, code + "\nreturn { Act, actCount, actRender, actPanel, actPoll, dlProg, actAgo };")(...names.map((n) => env[n])));
  env.btn = btn; env.panel = panel;
  return env;
}
const now = () => Date.now() / 1000;
// an answer as the server makes it for someone (app.py activity_for)
const full = (o = {}) => ({ at: now(), library: false, playing: [], playingError: null, uploads: null, downloadsError: null, syncs: [], ytmUploads: [],
  downloads: [], readalong: { going: [], ended: [] }, scans: [], audible: null, everyone: false, ...o });

(async () => {
  console.log("The badge: what's going on now");
  {
    const A = activity({ local: [{ id: "j1", title: "Album", done: 1, failed: 0, total: 5 }] });
    const d = full({
      playing: [{ title: "a" }, { title: "b" }],
      syncs: [{ running: true }, { running: false }],
      ytmUploads: [{ running: true }, { running: false }],
      downloads: [{ state: "queued" }, { state: "downloading" }, { state: "processing" }, { state: "completed" }, { state: "error" }],
      library: true, readalong: { going: [{}, {}], ended: [{}] }, scans: [{ going: true }, { going: false }], audible: { job: { phase: "scanning" }, recent: [] },
    });
    ok(A.actCount(d) === 2 + 1 + 1 + 3 + 1 + 1 + 2 + 1 + 1, "counts what's playing, running syncs and uploads, unfinished downloads, the library, this device's downloads, read-along, scans and Audible");
    ok(A.actCount(full()) === 1, "nothing on the server: only this device's own download");
    ok(A.actCount(null) === 1, "no answer yet: this device's downloads still count");
    ok(A.actCount(full({ ytmUploads: undefined, uploads: { running: true } })) === 2, "an older server (one upload, not a list): it still counts");
    ok(A.actCount(full({ readalong: null, scans: undefined, audible: undefined })) === 1, "a server without read-along, scans or Audible: no error");
  }
  {
    const A = activity({ news: [{ id: "r1", seen: false }, { id: "r2", seen: true }] });
    A.Act.data = full({ playing: [{ title: "x" }] });
    A.actRender();
    ok(A.btn.badge.textContent === 2 && !A.btn.badge.hidden && A.btn.classList.contains("busy"), "the badge: what's going on, and new releases not seen yet");
    ok(A.btn.title === "Activity: 1 thing going on, 1 new release", "...and its tip says both");
    A.Act.data = full({ playing: Array.from({ length: 120 }, () => ({})) });
    A.actRender();
    ok(A.btn.badge.textContent === "99+", "over 99: shown as 99+");
    const B = activity();
    B.Act.data = full();
    B.actRender();
    ok(B.btn.badge.hidden && !B.btn.classList.contains("busy") && B.btn.title === "Activity: nothing going on", "nothing going on: no badge");
  }

  console.log("The panel");
  {
    const A = activity();
    ok(A.actPanel(null).includes("Asking…"), "before the first answer: Asking…");
    ok(A.actPanel(full()).includes("Nothing going on for you."), "nothing going on (someone else's view): said so");
    ok(A.actPanel(full({ everyone: true })).includes("Nothing going on.") && /data-actmine="0" class="on"/.test(A.actPanel(full({ everyone: true }))), "the owner's: everyone's (Mine / Everyone, Everyone on), and nothing going on");
    const p = { title: "<b>Song</b>", artist: "A & B", album: "X", user: "Guest", uid: "plex:3", state: "playing", offset: 30, duration: 200, ratingKey: "12", albumKey: "11", player: "Phone" };
    const mine = A.actPanel(full({ playing: [p] }));
    ok(mine.includes("&lt;b&gt;Song&lt;/b&gt;") && !mine.includes("<b>Song") && mine.includes("A &amp; B"), "a song's title and artist are shown as text, not HTML");
    ok(!mine.includes("Guest"), "someone else's view: no names of who's playing");
    const own = { ...p, title: "Mine", user: "Owner", uid: "owner" };
    const all = A.actPanel(full({ everyone: true, playing: [p, own] }));
    ok(all.includes("Guest") && all.indexOf("Mine") < all.indexOf("&lt;b&gt;Song"), "the owner's view: whose each is, the owner's own first");
    const s = A.actPanel(full({ syncs: [{ running: false, svc: "tidal", name: "Tidal", count: 3, failed: 1, error: "Tidal said no", at: now() - 120 }] }));
    ok(s.includes("⚠ Tidal sync finished") && s.includes("3 playlists, 1 failed: Tidal said no") && s.includes("2 min ago"), "a finished sync with an error: its warning, what failed, and when");
    const e = A.actPanel(full({ playingError: "<timeout>", downloadsError: "down" }));
    ok(e.includes("Couldn't ask Plex: &lt;timeout&gt;") && e.includes("Couldn't ask Tidarr: down"), "Plex or Tidarr not answering: said so");
  }
  {
    const A = activity({ local: [{ id: "j", title: "Album", waiting: true, done: 0, failed: 0, total: 3 }] });
    const h = A.actPanel(full());
    ok(h.includes("Waiting to download") && h.includes('data-dlstop="j"') && h.includes("Don't download it"), "a download to this device waiting its turn: shown, with a Stop that says what it does");
  }
  {
    const A = activity();
    ok(A.dlProg({ state: "queued", retryAt: Date.now() + 90000 }).includes("Tidal asked it to wait"), "a Tidarr download held up by Tidal: says when it tries again");
    ok(A.dlProg({ state: "downloading", progress: [3, 8] }).includes("37%"), "a download's percentage (3 of 8: 37%)");
    ok(A.dlProg({ state: "queued" }) === "" && A.dlProg({ state: "processing", progress: [1, 2] }) === "<progress></progress>", "queued: no bar; processing: just busy");
    ok(A.actAgo(now() - 5) === "just now" && A.actAgo(now() - 7200) === "2 h ago" && A.actAgo(now() + 100) === "just now", "how long ago (and a time a little ahead: just now)");
  }

  console.log("How often it asks");
  {
    const A = activity({ user: null });
    await A.actPoll();
    ok(A.asked === 0 && A.Act.data === null, "nobody signed in: the server isn't asked");
    const B = activity({ offline: true });
    B.Act.data = full();
    await B.actPoll();
    ok(B.asked === 0 && B.Act.data === null, "no connection: not asked, and the old answer's dropped");
    const C = activity();
    C.document.hidden = true;
    await C.actPoll();
    ok(C.asked === 0 && C.timers.pop() === 15000, "the page hidden: not asked now, looked at again in 15 s");
    const D = activity();
    D.answer = full({ videosChanged: 7 });
    await D.actPoll();
    ok(D.asked === 1 && D.timers.pop() === 15000 && D.MV.seen[0] === 7, "nothing going on: asked again in 15 s (and the music videos told what changed)");
    D.answer = full({ playing: [{}] });
    await D.actPoll();
    ok(D.timers.pop() === 3000, "something going on: asked again in 3 s");
    D.answer = full(); D.Act.open = true;
    await D.actPoll();
    ok(D.timers.pop() === 3000, "the panel open: every 3 s");
    D.Act.open = false;
    const before = D.Act.data;
    D.fail = Object.assign(new Error("HTTP 500"), { status: 500 });
    await D.actPoll();
    ok(D.Act.data === before && D.timers.pop() === 15000, "the server erroring: the last answer's kept, and it tries again");
  }

  console.log("A missing or partial answer");
  {
    // (api() answers {} for a 200 whose body isn't JSON: a proxy's page, an empty answer)
    const A = activity();
    const [counted] = tries(() => A.actCount({}));
    ok(counted, "an answer with no lists ({}): the badge counts it as nothing, with no error");
    const [shown] = tries(() => A.actPanel({}));
    ok(shown, "...and the panel shows it, with no error");
    A.answer = {};
    let polled = true;
    try { await A.actPoll(); } catch { polled = false; }
    ok(polled && A.timers.length === 1, "...and Activity goes on asking after it");
    const [part] = tries(() => A.actCount({ playing: [], syncs: [] }));
    ok(part, "a partial answer (no downloads list): no error");
  }

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
