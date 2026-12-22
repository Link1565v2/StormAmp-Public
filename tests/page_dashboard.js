// The owner's dashboard (static/dashboard.js; audit 2026-11-27, M24), with the real code cut out of the file and run
// against stand-ins (a fake page, a fake server, a fake localStorage): the numbers as shown, who may see it, what's
// drawn from a part-missing answer, the period picked (and kept), and the plays chart's days and weeks.
// Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "dashboard.js"), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

// everything but the start (the first fetches and the listeners for the page as a whole)
// (since the app's panel, 22 Dec: the helpers sit before mount(root, opts), the dashboard inside it)
const code = cut(src, "const esc = (s)", "function mount(root, opts)", "dashboard.js's helpers")
  + cut(src, "const $ = (s)", 'document.addEventListener("visibilitychange"', "dashboard.js's dashboard");

function storage(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } };
}
function el() {
  return { innerHTML: "", textContent: "", dataset: {}, hidden: false, clientWidth: 800, handlers: {},
    addEventListener(n, f) { this.handlers[n] = f; }, querySelector: () => el(), querySelectorAll: () => [] };
}
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => { if (body === undefined) throw new SyntaxError("not JSON"); return body; } });

function dash({ ls = storage(), server = {} } = {}) {
  const main = el(), els = { "#dMain": main, "#dSub": el(), "#dAt": el() };
  const env = {
    localStorage: ls, main, els, asked: [], timers: [], server, pending: null,
    document: { hidden: false, querySelector: (s) => els[s] || null },
    window: { scrollY: 0, scrollTo() {} },
    async fetch(u) {
      env.asked.push(u);
      if (env.pending) { const p = env.pending; env.pending = null; return p; }
      const r = env.server[u.split("?")[0]] || env.server[u];
      return typeof r === "function" ? r(u) : r || res(404, { error: "not here" });
    },
    setTimeout(f, ms) { env.timers.push(ms); return 1; }, clearTimeout() {},
  };
  env.root = env.document; env.inApp = false;   // (mount(root, opts): the dashboard page itself, not the app's panel)
  const names = ["localStorage", "document", "window", "fetch", "setTimeout", "clearTimeout", "root", "inApp"];
  const body = code + "\nreturn { num, bytes, clock, ago, span, art, get, gate, nowPlaying, meter, server, library, plays, people, chart, render, loadDash, loadAct," +
    " get days() { return days; }, set D(v) { D = v; }, get D() { return D; }, set A(v) { A = v; }, set S(v) { S = v; } };";
  Object.assign(env, { X: new Function(...names, body)(...names.map((n) => env[n])) });
  return env;
}
const now = () => Math.floor(Date.now() / 1000);
const dashData = (o = {}) => ({
  at: now(), server: { started: now() - 90061, machine: { cpu: 12.4, memory: { used: 8, total: 10, stormamp: 300 * 1024 * 1024 }, drives: [] }, plex: { name: "Home", version: "1.2" } },
  library: { tracks: 0, albums: 0, artists: 0, hours: 0, added7: 0, added30: 0, neverPlayed: 0, recentAlbums: [] },
  plays: { total: 0, artists: [], songs: [], albums: [], latest: [], people: [], perDay: [], names: {} },
  people: [], ...o });

(async () => {
  console.log("Numbers as shown");
  {
    const { X } = dash();
    ok(X.num(null) === "–" && X.num(undefined) === "–" && X.num(1234567) === (1234567).toLocaleString(), "a number not known: –; else with its thousands");
    ok(X.bytes(null) === "–" && X.bytes(0) === "0 B" && X.bytes(1536) === "1.5 KB" && X.bytes(5 * 1024 ** 4 * 1024) === "5120 TB", "sizes: 1536 bytes is 1.5 KB; nothing bigger than TB");
    ok(X.clock(65400) === "1:05" && X.clock(-5) === "0:00", "a song's time (65 s: 1:05; never below 0:00)");
    ok(X.span(90061) === "1 d 1 h" && X.span(3660) === "1 h 1 min" && X.span(59) === "0 min", "how long it's been up (days and hours; hours and minutes)");
    ok(X.ago(0) === "never" && X.ago(now() - 10) === "just now" && X.ago(now() - 3 * 86400) === "3 d ago", "how long ago (never, just now, days)");
    ok(X.art("a/b", 100).includes("/api/thumb?a=a%2Fb&s=120") && X.art("k", 9999).includes("&s=480") && X.art("", 60).includes("noart"),
      "a cover at the size made nearest above (100 → 120, the most 480); no cover, a plain tile");
  }

  console.log("Who may see it, and the server's errors");
  {
    const E = dash({ server: { "/x": res(500, { error: "Plex is away" }), "/y": res(502), "/z": res(200, { a: 1 }) } });
    let e1, e2;
    try { await E.X.get("/x"); } catch (e) { e1 = e; }
    try { await E.X.get("/y"); } catch (e) { e2 = e; }
    ok(e1.message === "Plex is away" && e1.status === 500, "an error from the server: its own words, and its status");
    ok(e2.message === "HTTP 502", "an error that isn't the server's (a proxy's page): HTTP and the number");
    ok((await E.X.get("/z")).a === 1, "an answer: as sent");
    E.X.gate({ status: 401 });
    ok(/Sign in to StormAmp first/.test(E.main.innerHTML) && E.main.dataset.state === "gate", "signed out: asked to sign in");
    E.X.gate({ status: 403 });
    ok(/Only the owner of the Plex server/.test(E.main.innerHTML), "not the owner: told only the owner can see it");
    E.X.gate({ status: 0, message: "<b>boom</b>" });
    ok(E.main.innerHTML.includes("Couldn't load it: &lt;b&gt;boom&lt;/b&gt;"), "anything else: said, as text");
  }

  console.log("What's drawn");
  {
    const { X } = dash();
    ok(/Loading…/.test(X.nowPlaying()), "Now playing, before Activity has answered: Loading…");
    X.A = {};
    ok(/Nothing's playing\./.test(X.nowPlaying()), "an answer with no list: nothing's playing (no error)");
    X.A = { playingError: "<timeout>", playing: [{ title: "<i>T</i>", artist: "A", offset: 500000, duration: 200000, decision: "transcode", toCodec: "mp3", local: false, user: "" }] };
    const h = X.nowPlaying();
    ok(h.includes("Plex isn't answering: &lt;timeout&gt;") && h.includes("&lt;i&gt;T&lt;/i&gt;") && !h.includes("<i>T"), "Plex's error and the song's title shown as text");
    ok(h.includes("width:100.0%") && h.includes("Converting to MP3") && h.includes("Away") && h.includes("Someone"), "the bar never past the end; converting, away from home, and someone not named");
    ok(X.meter("Memory", 5, 0) === "" && X.meter("Memory", null, 10) === "", "a meter with nothing to measure: not drawn");
    ok(X.meter("Disk", 96, 100).includes('class="full"') && X.meter("Disk", 90, 100).includes('class="hi"'), "a meter over 95%: full; over 85%: high");
    X.D = dashData();
    ok(X.library().includes(">0%</div>") && !X.library().includes("NaN"), "an empty library: 0% never played, no NaN");
    X.D = dashData({ library: null });
    ok(/Not read yet/.test(X.library()), "the library not read yet: said so");
    X.D = dashData({ plays: null, playsError: "<no>" });
    ok(X.plays().includes("Couldn't read Plex's history: &lt;no&gt;"), "Plex's history not read: its error");
    X.D = dashData({ plays: null });
    ok(/Loading…/.test(X.plays()), "...or Loading… while it's read");
    X.D = dashData();
    const p = X.plays();
    ok((p.match(/None\./g) || []).length === 4 && p.includes("No one."), "no plays in the period: None. and No one., no error");
    X.D = dashData({ plays: { ...dashData().plays, people: [{ name: "Guest", stormamp: false, top: ["A"], plays: 3, minutes: 125 }] } });
    ok(X.plays().includes("2 h 5 min") && X.plays().includes("(Plex only)"), "time listened: 125 minutes is 2 h 5 min; someone on Plex only says so");
    X.D = dashData({ people: [{ name: "Owner", owner: true, grants: [], devices: [], plays: 4 }, { name: "<G>", grants: ["play"], devices: [{ name: "Phone", live: true }], since: 0 }] });
    const pe = X.people();
    ok(pe.includes("(owner)") && pe.includes("&lt;G&gt;") && pe.includes("None open") && pe.includes("May: play") && pe.includes("(30 days)"), "people: the owner marked, names as text, players open, what each may do, the period");
  }

  console.log("The period picked");
  {
    const ls = storage({ "ppe.dashDays": "7" });
    const P = dash({ ls, server: { "/api/dashboard": (u) => res(200, dashData({ asked: u })) } });
    ok(P.X.days === 7, "the period picked last time on this device is the one shown");
    ok(dash({ ls: storage({ "ppe.dashDays": "junk" }) }).X.days === 30, "nothing (or nonsense) kept: 30 days");
    await P.X.loadDash();
    ok(P.asked.pop() === "/api/dashboard?days=7" && P.X.D && P.timers.pop() === 60000, "asked for that period, drawn, and asked again in a minute");
    const btn = { dataset: { days: "90" }, parentElement: { querySelectorAll: () => [] }, closest: () => ({ insertAdjacentHTML() {} }) };
    P.main.handlers.click({ target: { closest: (s) => (s === "button[data-days]" ? btn : null) } });
    await new Promise((r) => setImmediate(r));
    ok(P.X.days === 90 && ls.getItem("ppe.dashDays") === "90" && P.asked.pop() === "/api/dashboard?days=90", "another period picked: kept on the device, and asked for");
  }
  {
    // (7 days asked for, then 90 picked before it came: the 7 days' answer isn't drawn)
    const P = dash({ server: { "/api/dashboard": (u) => res(200, dashData({ asked: u })) } });
    let answer;
    P.pending = new Promise((r) => { answer = r; });
    const first = P.X.loadDash();
    P.main.handlers.click({ target: { closest: (s) => (s === "button[data-days]" ? { dataset: { days: "90" }, parentElement: { querySelectorAll: () => [] }, closest: () => ({ insertAdjacentHTML() {} }) } : null) } });
    await new Promise((r) => setImmediate(r));
    answer(res(200, dashData({ asked: "old" })));
    await first;
    ok(P.X.D && P.X.D.asked === "/api/dashboard?days=90", "a period picked while another was being read: only the new one's drawn");
  }
  {
    const P = dash({ server: { "/api/dashboard": res(500, { error: "x" }) } });
    await P.X.loadDash();
    ok(P.main.dataset.state === "gate", "the first answer an error: said so");
    P.server["/api/dashboard"] = res(200, dashData());
    await P.X.loadDash();
    P.main.dataset.state = "";
    P.server["/api/dashboard"] = res(500, { error: "x" });
    await P.X.loadDash();
    ok(P.main.dataset.state !== "gate" && P.timers.pop() === 60000, "an error once it's showing: the page stays, and it tries again");
    P.server["/api/dashboard"] = res(403, { error: "no" });
    await P.X.loadDash();
    ok(P.main.dataset.state === "gate", "...unless it's signed out or not the owner any more");
  }
  {
    const P = dash({ server: { "/api/activity": res(500, {}) } });
    await P.X.loadAct();
    ok(P.timers.pop() === 5000, "Activity erroring: asked again in 5 s");
    P.document.hidden = true;
    await P.X.loadAct();
    ok(P.timers.pop() === 30000, "the page hidden: every 30 s");
  }

  console.log("Plays per day");
  {
    const day = (i) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10);
    const P = dash();
    const box = el(); P.els["#chart"] = box;
    P.X.D = dashData({ plays: { ...dashData().plays, perDay: Array.from({ length: 30 }, (_, i) => ({ day: day(i), by: i === 3 ? { a: 2, b: 3 } : {} })), names: { a: "A" } } });
    P.X.chart();
    ok((box.innerHTML.match(/<tr>/g) || []).length === 30 && box.innerHTML.includes(`<th>${day(3)}</th><td>5</td>`) && box.innerHTML.includes("Plays per day"),
      "30 days: a bar a day, each person's plays added up");
    const pd = Array.from({ length: 365 }, (_, i) => ({ day: day(i), by: { a: 1 } }));
    P.X.D = dashData({ plays: { ...dashData().plays, perDay: pd, names: {} } });
    P.X.chart();
    const rows = [...box.innerHTML.matchAll(/<tr><th>([^<]+)<\/th><td>(\d+)<\/td><\/tr>/g)];
    ok(rows.length === 53 && rows[0][2] === "1" && rows.slice(1).every((r) => r[2] === "7") && box.innerHTML.includes("Plays per week"),
      "a year: a bar a week, ending today, the odd days in a short first week");
    ok(rows.reduce((a, r) => a + +r[2], 0) === 365, "...with no plays lost or counted twice");
    P.X.D = dashData({ plays: { ...dashData().plays, perDay: [{ day: day(0), by: {} }] } });
    P.X.chart();
    ok(!box.innerHTML.includes("NaN") && !box.innerHTML.includes("Infinity"), "no plays at all: drawn, with no broken numbers");
  }

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
