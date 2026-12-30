// Library › Recently Downloaded (static/recent.js), with the real code cut out of the file and run against a fake page
// and a fake server: no browser, no network. Run by tests/check_pages.py.
//
// What's checked: who sees the row, how far back it asks for (and remembering it), an answer that comes too late, how
// each download reads (when, what it's waiting for, which buttons), the page's summary, and what its buttons do.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "recent.js"), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = b === null ? s.length : s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

const body = '"use strict";\n' + cut(src, "const RD = {", null, "recent.js") +
  "\nreturn { RD, rdRow, rdRender, rdWhen, rdItem, rdPage, rdEditFn };";

function storage(init = {}, broken = false) {
  const m = new Map(Object.entries(init));
  const no = () => { throw new Error("SecurityError"); };
  return { m, getItem: broken ? no : (k) => (m.has(k) ? m.get(k) : null), setItem: broken ? no : (k, v) => { m.set(k, String(v)); } };
}
// a clock fixed at `now` (local time), for "Today" and "Yesterday"
const clock = (now) => class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now.getTime(); } };

function recent({ ls = storage(), S = {}, now = new Date(2026, 10, 27, 9, 0), EditInfo, showInfo } = {}) {
  const env = { calls: [], went: [], rendered: 0, toasts: [], info: [], listener: null, answer: { items: [] } };
  env.S = { server: true, pickFor: null, offline: false, br: { seq: 1 }, ...S };
  const glob = {
    localStorage: ls, S: env.S, playerBrowse: () => env.browse !== false,
    api: async (p) => { env.calls.push(p); if (env.slow) await env.slow; return env.answer; },
    esc: (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
    art: (th) => `<img data-art="${th || ""}">`, window: { EditInfo },
    brGo: (x) => env.went.push(x), renderBrowse: () => { env.rendered++; },
    showInfo: showInfo === null ? undefined : showInfo || ((k) => env.info.push(k)), mvTag: () => "",
    mvBr: () => !!env.only, mvHas: (t) => env.only.includes(t.ratingKey), MVS: { albums: new Set(["al1"]) },   // (Only Songs With Videos, app.js)
    toast: (m) => env.toasts.push(m),
    arHead: (pic, name, sub, acts) => `<h1>${name}</h1>${sub}${acts}`,     // (pagehead.js)
    $: (s) => ({ addEventListener: (n, f) => { if (s === "#brBody" && n === "click") env.listener = f; } }),
    Date: clock(now),
  };
  const names = Object.keys(glob);
  env.X = new Function(...names, body)(...names.map((n) => glob[n]));
  // a tap on something carrying these data- attributes
  env.tap = (data) => {
    const el = { dataset: data };
    const attr = (sel) => sel.slice(6, -1).replace(/-(\w)/g, (_, c) => c.toUpperCase());   // [data-rd-days] -> rdDays
    const ev = { stopped: false, target: { closest: (sel) => (attr(sel) in data ? el : null) }, preventDefault() {}, stopPropagation() { ev.stopped = true; } };
    env.listener(ev);
    return ev;
  };
  return env;
}
const at = (d) => Math.floor(d.getTime() / 1000);

(async () => {
  console.log("Who sees it, and how far back");
  {
    ok(recent().X.rdRow().includes("Recently Downloaded"), "the owner, in the player's library: the row shows");
    ok(["server", "pickFor", "offline"].every((k) => recent({ S: { [k]: k === "server" ? false : k === "pickFor" ? { id: 1 } : true } }).X.rdRow() === ""),
      "not for anyone but the owner, nor while picking songs for something, nor offline");
    const E = recent(); E.browse = false;
    ok(E.X.rdRow() === "", "not outside the player's library");
    ok(recent().X.RD.days === 30, "it looks back 30 days to begin with");
    ok(recent({ ls: storage({ "ppe.rd.days": "90" }) }).X.RD.days === 90, "...or as far as was last chosen");
    ok(recent({ ls: storage({ "ppe.rd.days": "rubbish" }) }).X.RD.days === 30 && recent({ ls: storage({ "ppe.rd.days": "0" }) }).X.RD.days === 30,
      "a saved choice that isn't a number of days: 30");
    ok(recent({ ls: storage({}, true) }).X.RD.days === 30, "no storage at all (a private window): still 30, no error");
  }

  console.log("Asking the server");
  {
    const E = recent();
    E.X.RD.days = 7;
    E.answer = { days: 7, tidarr: true, keepDays: 60, items: [] };
    await E.X.rdRender();
    ok(E.calls[0] === "/api/recent?days=7" && E.X.RD.d === E.answer, "it asks for the days chosen, and keeps the answer");
    let go; E.slow = new Promise((r) => { go = r; });
    E.answer = { days: 7, tidarr: true, items: [{ id: "late" }] };
    const p = E.X.rdRender();
    E.S.br.seq = 2;                                   // (moved on to another page meanwhile)
    go(); await p;
    ok(E.X.RD.d.items.length === 0, "an answer for a page already left isn't kept");
  }

  console.log("How each download reads");
  {
    const now = new Date(2026, 10, 27, 21, 0);
    const E = recent({ now });
    ok(/^Today, /.test(E.X.rdWhen(at(new Date(2026, 10, 27, 8, 5)))), "earlier today: Today, and the time");
    ok(/^Yesterday, /.test(E.X.rdWhen(at(new Date(2026, 10, 26, 8, 0)))), "yesterday morning: Yesterday, and the time");
    ok(/2026/.test(E.X.rdWhen(at(new Date(2026, 10, 10, 8, 0)))) && !/Today|Yesterday/.test(E.X.rdWhen(at(new Date(2026, 10, 10, 8, 0)))), "longer ago: the date");
    const M = recent({ now: new Date(2026, 10, 27, 9, 0) });
    ok(/^Yesterday, /.test(M.X.rdWhen(at(new Date(2026, 10, 26, 22, 0)))), "at 9 in the morning, something from 10 last night says Yesterday (not Today)");
    ok(!/^Yesterday, /.test(M.X.rdWhen(at(new Date(2026, 10, 25, 22, 0)))), "...and something from the night before that doesn't say Yesterday");

    const it = (o) => E.X.rdItem({ id: "123", kind: "album", at: at(now), ...o });
    ok(/Downloading…/.test(it({ state: "downloading" })) && /Waiting in Tidarr/.test(it({ state: "queued" })) && /Tidarr is finishing it/.test(it({ state: "processing" }))
      && /Not in Plex yet/.test(it({})) && /Tidarr couldn&#39;t get it/.test(it({ error: "x", state: "downloading" })), "not in Plex yet: says what it's waiting for (a failure first)");
    const pend = it({ state: "queued" });
    ok(/rd-pending/.test(pend) && !/data-rd-edit/.test(pend) && !/data-rd-open-lib/.test(pend), "...and offers no Edit Info or Open In Library");
    ok(/Tidal album 123/.test(pend), "no title yet: \"Tidal album\" and its number");
    const done = E.X.rdItem({ id: "9", kind: "song", title: "A <b>", key: "555", editKind: "track", albumKey: "77", at: at(now), tracks: 1, by: "Guest", year: 2001, needs: ["Year", "Art"] });
    ok(/data-rd-edit="555"/.test(done) && /data-rd-open-lib="77"/.test(done) && /data-rd-focus="555"/.test(done), "in Plex: Edit Info, and Open In Library with the song picked out");
    ok(/Song · 1 song · Today/.test(done) && /asked for by Guest/.test(done) && /2001/.test(done) && (done.match(/rd-need/g) || []).length === 2,
      "one song, when, who asked for it, the year, and what it's missing");
    ok(/A &lt;b&gt;/.test(done) && !/A <b>/.test(done), "names are shown as text, never as page code");
    const alb = E.X.rdItem({ id: "9", kind: "album", key: "600", editKind: "album", albumKey: "600", at: at(now), tracks: 12 });
    ok(/12 songs/.test(alb) && /data-rd-focus=""/.test(alb), "an album: 12 songs, and it opens with nothing picked out");
  }

  console.log("The page");
  {
    const E = recent();
    let h = E.X.rdPage({ days: 30, tidarr: true, keepDays: 60, choices: [7, 30, 90],
      items: [{ id: "1", kind: "song", at: 0, needs: ["Year"] }, { id: "2", kind: "song", at: 0, needs: [] }, { id: "3", kind: "song", at: 0 }] });
    const btns = [...h.matchAll(/data-rd-days="(\d+)">([^<]+)</g)].map((m) => m[1] + "=" + m[2]).join();
    ok(btns === "7=7 Days,30=30 Days,90=90 Days,60=All", "the choices: 7, 30, 90 Days, and All (as long as it keeps them)");
    ok(/class="ghost small on" data-rd-days="30"/.test(h) && (h.match(/ on"/g) || []).length === 1, "the one showing is lit, only it");
    ok(/3 downloads, 1 missing something\. What StormAmp downloaded with Tidarr is kept 60 days\./.test(h), "the summary: 3 downloads, 1 missing something, kept 60 days");
    h = E.X.rdPage({ days: 30, tidarr: false, items: [] });
    ok(/Tidarr isn't set up/.test(h) && /Nothing downloaded/.test(h) && /data-rd-days="60">All/.test(h), "no Tidarr: says so; default choices still there");
    h = E.X.rdPage({ days: 7, tidarr: true, keepDays: 60, items: [{ id: "1", kind: "song", at: 0 }] });
    ok(/1 download\. /.test(h) && !/missing/.test(h), "one download, nothing missing: \"1 download.\"");
  }

  console.log("Its buttons");
  {
    const ls = storage();
    const E = recent({ ls });
    E.tap({ rdOpen: "" });
    ok(E.went[0]?.view === "rdList", "the row opens the page");
    const ev = E.tap({ rdDays: "90" });
    ok(E.X.RD.days === 90 && ls.getItem("ppe.rd.days") === "90" && E.rendered === 1 && ev.stopped, "a choice of days: kept, remembered, and the page drawn again");
    const B = recent({ ls: storage({}, true) });
    B.tap({ rdDays: "7" });
    ok(B.X.RD.days === 7 && B.rendered === 1, "...even where nothing can be remembered");
    E.tap({ rdOpenLib: "77", rdFocus: "", label: "" });
    ok(E.went[1].view === "album" && E.went[1].key === "77" && E.went[1].focus === undefined && E.went[1].label === "Album", "Open In Library with no song or name: the album, labelled Album");
    const opened = [];
    const W = recent({ EditInfo: { open: (k) => opened.push(k), can: () => true } });
    W.tap({ rdEdit: "555" });
    ok(opened[0] === "555" && !W.info.length, "Edit Info: straight into the editor");
    const N = recent({ EditInfo: { open: (k) => opened.push(k), can: () => false } });
    N.tap({ rdEdit: "556" });
    ok(N.info[0] === "556" && !opened.includes("556"), "the editor saying no: the song's Get Info instead");
    const Z = recent({ showInfo: null });
    Z.tap({ rdEdit: "557" });
    ok(/Couldn't open/.test(Z.toasts[0] || ""), "neither there: it says it couldn't");
    const O = recent();
    const ev2 = O.tap({});
    ok(!ev2.stopped && !O.went.length, "a tap on anything else is left for the library");
  }

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
