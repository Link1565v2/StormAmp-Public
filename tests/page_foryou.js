// Library › Made for You (static/foryou.js; audit 2026-11-27, M24), with the real code cut out of the file and run
// against stand-ins (a fake library page, a fake server, a fake localStorage): what's asked for, the first-time wait,
// the pages' rules (this year "So Far", months still to come, artists that can't be opened), what Play and Shuffle
// play, and December's "Your Year Is Ready" (when the server says). Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "foryou.js"), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

const pages = cut(src, "const FY = {", "// clicks on these pages", "foryou.js's pages");
// (the top of a mix's and the year's page: app.js arHead)
const head = cut(fs.readFileSync(path.join(ROOT, "static", "app.js"), "utf8").replace(/\r\n/g, "\n"), "const arHead = ", "</div></div>`;\n", "app.js's arHead") + "</div></div>`;\n";
const clicks = cut(src, '$("#brBody").addEventListener("click"', "// December: once", "foryou.js's clicks");
const december = src.slice(src.indexOf("setTimeout(async () => {"));
if (!december.includes("Your Year Is Ready")) throw new Error("foryou.js's December note isn't in the shape this harness cuts");

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plural = (n, w) => `${n} ${n === 1 ? w : w + "s"}`;
function storage(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
const err = (status, message = "nope") => Object.assign(new Error(message), { status });

function fy({ ls = storage(), date = null, S = {} } = {}) {
  const RealDate = Date;
  const FakeDate = date ? class extends RealDate { constructor(...a) { super(...(a.length ? a : [date])); } } : RealDate;
  const env = {
    S: { pickFor: null, offline: false, app: "play", br: { seq: 1, stack: [{ view: "foryou" }] }, ...S },
    localStorage: ls, Date: FakeDate,
    asked: [], bodies: [], answers: {}, fail: null, timers: [], played: [], went: [], rendered: 0, shuffle: null, dialogs: [], dialogAnswer: true, shown: [],
    playerBrowse: () => true, thumbUrl: (t, s) => `/thumb?${t}&${s}`, esc, plural, fmtLong: (s) => `${s}s`, fmtDur: (s) => `${s}s`,
    addPlLabel: () => "Add to Playlist", playBtn: (rk) => `<button class="play" data-play="${rk}"></button>`, moreBtn: (rk) => `<button class="more" data-more="${rk}"></button>`,
    art: () => "<img>", isTouch: () => false, mvTag: () => "",
    // (Only Songs With Videos, app.js: env.only, the songs with one while it's ticked)
    only: null, mvBr: () => !!env.only, mvHas: (t) => env.only.includes(t.ratingKey), mvCut: (l) => (env.only ? l.filter((t) => env.only.includes(t.ratingKey)) : l),
    mvNone: "<p>None</p>", mvOnlyPlayed() { env.video = true; }, toast(m) { env.toasted = m; },
    async api(p, body) { env.asked.push(p); env.bodies.push(body); if (env.fail) throw env.fail; return env.answers[p.split("?")[0]] || {}; },
    setTimeout(f, ms) { env.timers.push([f, ms]); return 1; },
    renderBrowse(x) { env.rendered++; }, brGo(l) { env.went.push(l); },
    setShuffle(x) { env.shuffle = x; }, playQueue(list, i, name, o) { env.played.push({ list, i, name, o }); },
    queueMenu() {}, addToPlaylist(l) { env.added = l; }, trackMenu(b, t) { env.menu = t; },
    async dialog(t, h, o) { env.dialogs.push([t, h, o]); return env.dialogAnswer; }, showInLibrary(x) { env.shown.push(x); },
    $: () => ({ addEventListener: (n, f) => { env.click = f; } }),
    ICON: new Proxy({}, { get: () => "<svg></svg>" }),   // (player.js's icons)
  };
  const names = ["S", "localStorage", "Date", "playerBrowse", "thumbUrl", "esc", "plural", "fmtLong", "fmtDur", "addPlLabel", "playBtn", "moreBtn", "art", "isTouch", "mvTag",
    "api", "setTimeout", "renderBrowse", "brGo", "setShuffle", "playQueue", "queueMenu", "addToPlaylist", "trackMenu", "dialog", "showInLibrary", "$", "ICON",
    "mvBr", "mvHas", "mvCut", "mvNone", "mvOnlyPlayed", "toast"];
  Object.assign(env, new Function(...names, head + pages + clicks + december + "\nreturn { FY, fyRow, fyRender, fyPage, fyMixPage, fyYearPage, fyList, fyName };")(...names.map((n) => env[n])));
  env.december = env.timers.find((t) => t[1] === 8000)[0];
  env.timers.length = 0;
  return env;
}
// a click on something on the page: what it's inside, by the selectors the handler asks about
function clickOn(F, inside) {
  let stopped = false;
  const target = { closest: (sel) => sel.split(",").map((s) => s.trim()).reduce((a, s) => a || inside[s] || null, null) };
  F.click({ target, preventDefault() {}, stopPropagation() { stopped = true; } });
  return stopped;
}
const song = (k, o = {}) => ({ ratingKey: String(k), title: "Song " + k, artist: "A", duration: 200, ...o });
const yearData = (o = {}) => ({ year: 2026, soFar: true, years: [2026, 2025], plays: 120, minutes: 3000, songs: 40, artists: 9, newArtists: 2,
  topArtists: [{ key: "5", title: "Band", thumb: "t", plays: 50, minutes: 600 }, { key: "~Various", title: "Various", plays: 3, minutes: 9 }],
  topSongs: [song(1), song(2), song(3)], topAlbum: null, months: [5, 9, 30, 0, 0, 0, 0, 0, 0, 0, 0, 0], busiest: { date: "2026-03-04", plays: 12 },
  first: song(9, { at: 1767225600 }), ...o });

(async () => {
  console.log("The front page's row");
  {
    ok(fy().fyRow().includes("Made for You"), "shown in the library");
    ok(fy({ S: { offline: true } }).fyRow() === "" && fy({ S: { pickFor: {} } }).fyRow() === "", "not offline, nor while picking songs for something");
  }

  console.log("What's asked for");
  {
    const F = fy();
    F.answers = { "/api/foryou": { basis: "you", mixes: [], years: [] }, "/api/foryou/mix": { mix: { title: "M" }, tracks: [] }, "/api/foryou/year": yearData({ plays: 0 }) };
    await F.fyRender({ view: "foryou" });
    await F.fyRender({ view: "fymix", key: "daily 1&x" });
    await F.fyRender({ view: "fyyear", key: 2025 });
    ok(F.asked.join(" ") === "/api/foryou /api/foryou/mix?id=daily%201%26x /api/foryou/year?y=2025", "the front page, a mix (its id made safe), a year");
    const W = fy();
    const cur = { view: "foryou" };
    W.S.br.stack = [cur];
    W.fail = err(503, "Reading");
    const h = await W.fyRender(cur);
    ok(/Reading your plays from Plex/.test(h) && W.timers[0][1] === 4000, "the first time (the server still reading the plays): says so, and looks again in 4 s");
    W.timers[0][0]();
    ok(W.rendered === 1, "...and looks again if it's still on that page");
    W.S.br.seq = 2;
    W.timers[0][0]();
    ok(W.rendered === 1, "...but not once another page has been opened");
    const E = fy(); E.fail = err(500, "boom");
    let threw = null;
    try { await E.fyRender({ view: "foryou" }); } catch (e) { threw = e; }
    ok(threw && threw.message === "boom", "any other error: handed on (the library says it)");
    const L = fy();
    L.answers["/api/foryou"] = { basis: "you", mixes: [], years: [] };
    const p = L.fyRender({ view: "foryou" });
    L.S.br.seq = 5;                                       // (another page asked for meanwhile)
    await p;
    ok(L.FY.d === undefined, "a page that came after another was asked for: its answer isn't kept as the page's");
  }

  console.log("The front page");
  {
    const F = fy({ date: "2026-06-01T12:00:00" });
    const h = F.fyPage({ basis: "everyone", mixes: [{ id: "d1", title: "<Daily>", subtitle: "s", thumb: null }], years: [2026, 2024] });
    ok(/From what everyone here plays/.test(h) && h.includes("&lt;Daily&gt;") && !h.includes("<Daily>"), "too few plays of their own: says it's from everyone's; a mix's title as text");
    ok(h.includes("Your 2026 So Far") && h.includes(">Your 2024<"), "this year: So Far; another: just the year");
    const e = F.fyPage({ basis: "you", mixes: [], years: [] });
    ok(/No mixes yet/.test(e) && !/Year in Music/.test(e), "no mixes and no years: said so, and no year section");
  }

  console.log("A year");
  {
    const F = fy({ date: "2026-03-15T12:00:00" });
    ok(/No plays of yours that year/.test(F.fyYearPage(yearData({ plays: 0 }))), "a year with no plays: said so");
    const h = F.fyYearPage(yearData());
    ok(h.includes("about 2 days") && F.fyYearPage(yearData({ minutes: 600 })).includes("about 10 hours"), "time listened: 50 hours is about 2 days; 10 hours as hours");
    const bars = [...h.matchAll(/class="fy-mo( later)?" title="[^"]+">.*?height:([\d.]+)%/g)];
    ok(bars.length === 12 && bars.slice(3).every((b) => b[1] && b[2] === "0") && !bars[2][1] && bars[2][2] === "100", "this year: the months still to come are empty; the busiest month is the full bar");
    ok((h.match(/class="fy-val">([^<]+)</g) || []).length === 1 && h.includes('class="fy-val">30<'), "only the busiest month has its number on it");
    ok(h.includes('data-artist="5"') && !h.includes('data-artist="~Various"'), "a top artist that's only a name (no artist page) isn't a link");
    ok(h.includes('data-fy-year="2025"') && !fy().fyYearPage(yearData({ years: [2026] })).includes("fy-years"), "a picker for the other years, only when there's more than one");
    ok(!fy().fyYearPage(yearData({ busiest: null, first: null })).includes("busiest day"), "no busiest day known: not shown");
    const past = F.fyYearPage(yearData({ soFar: false, year: 2025, months: Array(12).fill(1) }));
    ok(!past.includes(" later") && past.includes("Your 2025<"), "a past year: every month shown, no So Far");
  }

  console.log("Play, Shuffle and the rows");
  {
    const F = fy();
    F.FY.d = yearData();
    F.S.br.stack = [{ view: "fyyear", key: 2026 }];
    ok(F.fyList().map((t) => t.ratingKey).join(",") === "1,2,3,9" && F.fyName() === "Your 2026 Top Songs", "a year's songs: its top songs and its first; named as its top songs");
    clickOn(F, { "[data-fy-playtop]": {} });
    ok(F.played[0].list.length === 3 && F.played[0].i === 0 && F.shuffle === false && F.played[0].name === "Your 2026 Top Songs", "Play Top Songs: the top songs, from the first, shuffle off");
    const rnd = Math.random; Math.random = () => 0.99;
    clickOn(F, { "[data-fy-shuffle]": {} });
    Math.random = rnd;
    ok(F.shuffle === true && F.played[1].i === 2, "Shuffle: shuffle on, starting anywhere in the list");
    clickOn(F, { ".play": { dataset: { play: "2" }, closest: () => null } });
    ok(F.played[2].i === 1 && F.played[2].o.song, "a song's play button: the list, from that song");
    clickOn(F, { ".play": { dataset: { play: "9" }, closest: (s) => (s === "[data-fy-first]" ? {} : null) } });
    ok(F.played[3].list.length === 1 && F.played[3].list[0].ratingKey === "9", "the first song of the year: just that song");
    clickOn(F, { "[data-fy-addtop]": {} });
    ok(F.added.length === 3, "Add to Playlist: the top songs");
    clickOn(F, { "[data-fy-year]": { dataset: { fyYear: "2025" } } });
    ok(F.S.br.stack.length === 1 && F.S.br.stack[0].key === 2025 && F.rendered === 1, "another year, from a year: in its place (not one more page to go back through)");
    F.S.br.stack = [{ view: "foryou" }];
    clickOn(F, { "[data-fy-year]": { dataset: { fyYear: "2025" } } });
    ok(F.went[0].view === "fyyear" && F.went[0].key === 2025, "a year from the front page: opened as a page of its own");
    const M = fy();
    M.FY.d = { mix: { title: "Daily Mix 1" }, tracks: [song(4), song(5)] };
    M.S.br.stack = [{ view: "fymix", key: "d1" }];
    ok(M.fyList().length === 2 && M.fyName() === "Daily Mix 1", "a mix's songs, named as the mix");
    M.S.br.stack = [{ view: "artists" }];
    ok(M.fyList().length === 0 && !clickOn(M, { "[data-fy-play]": {} }) && M.played.length === 0, "on another page: these buttons are left to the library");
    const N = fy();
    const V = fy();
    V.FY.d = { mix: { title: "Daily Mix 1" }, tracks: ["1", "2", "3"].map((k) => ({ ...song(1), ratingKey: k })) };
    V.S.br.stack = [{ view: "fymix", key: "d1" }];
    V.only = ["2", "3"];
    ok(!/data-play-row="1"/.test(V.fyMixPage(V.FY.d)) && /data-play-row="3"/.test(V.fyMixPage(V.FY.d)), "Only Songs With Videos: only those drawn");
    clickOn(V, { "[data-fy-play]": {} });
    ok(V.played[0]?.list.map((t) => t.ratingKey).join() === "2,3" && V.video, "...and played, with their videos");
    clickOn(V, { "[data-fy-addpl]": {} });
    ok(V.added?.map((t) => t.ratingKey).join() === "2,3", "...and added to a playlist");
    V.only = ["9"]; V.played.length = 0;
    clickOn(V, { "[data-fy-play]": {} });
    ok(!V.played.length && /music video/.test(V.toasted || ""), "...none with one: said, nothing played");
    N.S.br.stack = [{ view: "fymix" }];
    ok(N.fyList().length === 0 && N.fyName() === "Made for You", "nothing loaded yet: no songs, no error");
  }

  console.log("December: Your Year Is Ready");
  {
    // (whether to say it is the server's to decide since 29 Dec 2026, December and once a person: app.py fy_year_notice,
    // tests/check_year_notice.py. Here: the page asks once, by a POST, and does as it's told, whatever this device's
    // clock or its own memory says)
    const TOLD = "/api/foryou/yeartold";
    const yes = (o = {}) => ({ show: true, year: 2026, plays: 120, minutes: 3000, topArtist: "<AC/DC>", ...o });
    const F = fy({ date: "2026-12-03T10:00:00", ls: storage({ "ppe.fyYearTold": "2026" }) });
    F.answers[TOLD] = yes();
    await F.december();
    ok(F.asked.join(" ") === TOLD && F.bodies[0] !== undefined, "the server's asked, once, by a POST (it counts as told)");
    ok(F.dialogs.length === 1 && F.dialogs[0][1].includes("Your 2026 in music: 120 plays") && F.dialogs[0][1].includes("&lt;AC/DC&gt; most of all"), "told to: their year, and its top artist (as text)");
    ok(F.shown.length === 1 && F.shown[0].view === "fyyear" && F.shown[0].key === 2026, "Take a Look opens it");
    ok(F.localStorage.getItem("ppe.fyYearTold") === null, "what this device kept before the server did is cleared, and didn't stop it");
    const no = fy({ date: "2026-12-20T10:00:00" });
    no.answers[TOLD] = { show: false };
    await no.december();
    ok(no.asked.length === 1 && no.dialogs.length === 0 && no.shown.length === 0, "told not to (said already, not December, or no plays): nothing said, even in December by this device");
    const clock = fy({ date: "2027-02-10T10:00:00" });
    clock.answers[TOLD] = yes();
    await clock.december();
    ok(clock.dialogs.length === 1 && clock.shown[0].key === 2026, "this device's clock wrong: the server's year, not the device's");
    const bare = fy();
    bare.answers[TOLD] = yes({ topArtist: null });
    await bare.december();
    ok(bare.dialogs.length === 1 && !/most of all|null|undefined/.test(bare.dialogs[0][1]), "no top artist: left out");
    const broke = fy();
    broke.fail = err(500);
    await broke.december();
    ok(broke.dialogs.length === 0, "the server not answering: nothing said, no error");
    const off = fy({ S: { offline: true } }), edit = fy({ S: { app: "edit" } });
    await off.december();
    await edit.december();
    ok(off.asked.length === 0 && edit.asked.length === 0, "offline, or not in the player: not asked, so not counted as told");
    const later = fy();
    later.answers[TOLD] = yes();
    later.dialogAnswer = false;
    await later.december();
    ok(later.dialogs.length === 1 && later.shown.length === 0, "Later: not opened");
  }

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
