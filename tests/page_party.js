// Parties (static/party.js), with the real code cut out of the file and run against a fake page and a fake server:
// no browser, no network. Run by tests/check_pages.py.
//
// What's checked: how it talks to the server (and what an error from it says), what a party can start on, what Start
// Party sends, phone songs left out of another player's queue, who sees which buttons (a guest, a member, the host),
// adds from the library going to the party, a song already in the host's queue not queued twice, a tapped song's
// choices, the party ending or the person being taken out, and a guest's own link page.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "party.js"), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0, bugs = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const known = (cond, what) => { if (!cond) { bugs++; console.log("  BUG  " + what); } else console.log("  ok   " + what); };
const flush = async (n = 6) => { for (let k = 0; k < n; k++) await new Promise((r) => setImmediate(r)); };

const body = '"use strict";\n' + cut(src, "  const inApp = typeof Player", "  return { open: openPanel", "party.js's Party") +
  "\nreturn { P, ask, loadOn, playOpts, playNow, suggestName, start, saveSettings, join, add, take, kick, leave, end, find," +
  " took, stop, toPlaylist, fmt, face, click, render, partyBar, openPanel, followed, standalone, nowTrack, away, onThisPlayer, cover };";

function storage() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
const classes = () => { const s = new Set(); return { s, add: (c) => s.add(c), remove: (c) => s.delete(c), toggle: (c, on) => (on ? s.add(c) : s.delete(c)), contains: (c) => s.has(c) }; };

// A fake page: elements by selector, made only as the code asks for them.
function page() {
  const els = {};
  const keep = (e) => { if (e && e.id) els["#" + e.id] = e; };
  const mk = (tag = "div") => {
    const kids = {};
    const e = { tagName: tag.toUpperCase(), id: "", hidden: false, innerHTML: "", textContent: "", style: {}, dataset: {}, value: "",
      classList: classes(), attrs: {}, on: {},
      setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      removeAttribute(k) { delete this.attrs[k]; }, addEventListener(n, f) { this.on[n] = f; },
      querySelector(s) { return kids[s] || (kids[s] = mk()); }, querySelectorAll() { return []; },
      contains() { return false; }, after: keep, appendChild: keep, focus() {}, remove() {}, close() {} };
    return e;
  };
  const body = mk("body");
  const doc = { els, body, activeElement: null, listeners: {}, createElement: mk, documentElement: mk("html"),
    querySelector: (s) => els[s] || null, querySelectorAll: () => [],
    addEventListener(n, f) { (this.listeners[n] = this.listeners[n] || []).push(f); } };
  return { doc, mk, field: (id, value, extra = {}) => { els["#" + id] = Object.assign(mk("input"), { id, value }, extra); } };
}

// One copy of party.js: in the app (Player there) or party.html (a guest's page, no Player).
function party({ app = true, mine = "devA", S = null } = {}) {
  const pg = page();
  const env = { calls: [], toasts: [], polls: [], timers: [], dialogs: [], answer: true, pick: null, server: {}, pg, doc: pg.doc,
    ls: storage(), played: [] };
  env.S = S || { pl: { queue: [], i: 0, from: "" }, mode: { shuffle: false }, playlists: [], can: {}, app: "play" };
  env.Player = app ? {
    addToQueue: (t) => env.played.push(["queue", t]), playNext: (t) => env.played.push(["next", t]),
    playQueue: (t, i, from, how) => env.played.push(["play", t, i, from]),
    removeKey: (k) => env.played.push(["removeKey", k]), step: (n) => env.played.push(["step", n]),
  } : undefined;
  const fetch = async (p, opt = {}) => {
    const sent = opt.body ? JSON.parse(opt.body) : undefined;
    env.calls.push({ path: p, body: sent, opt });
    const name = p.split("?")[0];
    if (name === "/api/party/poll") {
      const r = env.polls.shift();
      if (!r) return new Promise(() => {});            // (still waiting: nothing changed)
      return r;
    }
    const h = env.server[name];
    const r = typeof h === "function" ? h(sent, p) : h;
    return r || { ok: true, status: 200, json: async () => ({}) };
  };
  const dialog = async (title, html, opts = {}) => {
    env.dialogs.push({ title, html });
    if (opts.onOpen) {
      const btns = [...html.matchAll(/data-choice="([^"]+)"/g)].map((m) => ({ dataset: { choice: m[1] }, onclick: null }));
      opts.onOpen({ querySelectorAll: () => btns });
      const b = btns.find((x) => x.dataset.choice === env.pick);
      if (b) b.onclick();
      return null;
    }
    return env.answer;
  };
  pg.doc.els["#dlg"] = pg.mk(); pg.doc.els["#dlg"].open = false;
  const glob = {
    Player: env.Player, S: app ? env.S : undefined, toast: app ? (m, ms) => env.toasts.push(m) : undefined, dialog: app ? dialog : undefined,
    confirm: () => env.answer, document: pg.doc, window: { ppeRemote: { mine: () => mine } }, fetch, localStorage: env.ls,
    location: { origin: "https://music.example.com", pathname: "/party/abc123", href: "https://music.example.com/party/abc123" },
    navigator: { userAgent: "Mozilla/5.0 (Windows NT 10.0)", clipboard: { writeText: async () => {} } },
    setTimeout: (f, ms) => { env.timers.push(ms); return 1; }, clearTimeout: () => {},
    MutationObserver: class { observe() {} }, matchMedia: () => ({ matches: true }),
    addToPlaylist: async (songs) => { env.toPl = songs; }, loadPlaylists: async () => {},
  };
  const names = Object.keys(glob);
  env.X = new Function(...names, body)(...names.map((n) => glob[n]));
  env.toastsAll = () => env.toasts.concat(pg.doc.els["#pyToast"] ? [pg.doc.els["#pyToast"].textContent] : []);
  return env;
}
const reply = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
const notJson = (status) => ({ ok: false, status, json: async () => { throw new SyntaxError("Unexpected token <"); } });
const song = (k, extra = {}) => ({ ratingKey: String(k), title: "Song " + k, artist: "Artist", ...extra });
// A party as the server shows it to someone (`me`: who's looking)
function view(me, extra = {}) {
  return { code: "ABC123", title: "Friday", ver: 3, remoteVer: 7, who: "link", host: "Owner", deviceId: "devA", mayAdd: true, mayNext: false,
    me, player: { name: "Fold", live: true, state: { playing: true, track: song(1) } },
    queue: { tracks: [song(1), song(2, { by: "Owner", mine: me.host }), song(3, { by: "Guest", mine: !me.host })], index: 0 },
    people: [{ name: "Owner", host: true, here: true, mid: "m0" }, { name: "Guest", guest: true, here: true, mid: "m1" }],
    waiting: [], ...extra };
}

(async () => {
  console.log("Talking to the server");
  {
    const E = party();
    E.server["/api/x"] = reply({ fine: 1 });
    const r = await E.X.ask("/api/x");
    ok(r.fine === 1 && E.calls[0].opt.method === undefined && E.calls[0].opt.cache === "no-store", "a plain ask is a fresh read, with nothing sent");
    await E.X.ask("/api/x", { a: 1 });
    const o = E.calls[1].opt;
    ok(o.method === "POST" && o.headers["X-PPE"] === "1" && o.headers["Content-Type"] === "application/json" && E.calls[1].body.a === 1,
      "sending something: a POST, as JSON, with StormAmp's own header");
    E.server["/api/x"] = reply({ error: "That party has ended" }, 404);
    let e = await E.X.ask("/api/x").catch((x) => x);
    ok(e.message === "That party has ended" && e.status === 404, "an error says what the server said, and its number");
    E.server["/api/x"] = notJson(502);
    e = await E.X.ask("/api/x").catch((x) => x);
    ok(e.message === "HTTP 502" && e.status === 502, "an error page that isn't StormAmp's: just its number");
    ok(E.X.fmt(61000) === "1:01" && E.X.fmt(undefined) === "0:00" && E.X.fmt(59600) === "1:00", "song lengths read as minutes:seconds (none: 0:00)");
    const a = E.X.face("Alice"), b = E.X.face("Alice"), c = E.X.face(null);
    ok(a === b && /background:#/.test(a) && />A</.test(a) && />\?</.test(c), "someone's circle: always the same colour for one name, their first letter (no name: ?)");
  }

  console.log("What a party can start on");
  {
    const E = party();
    E.S.pl = { queue: [song(1), song(2)], i: 0, from: "Playlist: Road Trip" };
    E.S.playlists = [{ id: 11, title: "Gym" }];
    E.X.P.want = { kind: "song", track: song(5) };
    let o = E.X.playOpts();
    ok(o[0][0] === "song" && E.X.playNow() === "song" && o.some((x) => x[0] === "queue" && /2 songs/.test(x[1])) && o.some((x) => x[0] === "pl:11"),
      "from a song's menu: that song first and chosen; this queue (2 songs) and the playlists offered too");
    E.X.P.want = { kind: "playlist", id: 99, title: "Not Loaded" };
    o = E.X.playOpts();
    ok(o.some((x) => x[0] === "pl:99" && x[1] === "Not Loaded") && E.X.playNow() === "pl:99" && E.X.suggestName() === "Not Loaded",
      "a playlist not loaded yet: still offered and chosen, and its name suggested");
    E.X.P.want = { kind: "queue" };
    ok(E.X.suggestName() === "Road Trip", "from the play queue: the name suggested is its playlist's, without \"Playlist: \"");
    E.X.P.want = null;
    E.S.pl.queue = [];
    o = E.X.playOpts();
    ok(E.X.playNow() === "now" && !o.some((x) => x[0] === "queue"), "nothing asked for and nothing queued: whatever's playing, no queue choice");
  }

  console.log("Another player's queue");
  {
    const E = party();
    const all = [song(1), song(2, { local: true }), song(3), { title: "no key" }, song(5)];
    await E.X.loadOn("devB", all, 2, "Mix", true);
    const sent = E.calls[0].body;
    ok(sent.to === "devB" && sent.cmd === "load" && sent.arg.tracks.map((t) => t.ratingKey).join() === "1,3,5" && sent.arg.index === 1 && sent.arg.shuffled === true,
      "phone songs (and songs with no key) left out; it starts on the same song");
    E.calls.length = 0;
    await E.X.loadOn("devB", all, 1, "Mix", false);
    ok(E.calls[0].body.arg.tracks[E.calls[0].body.arg.index].ratingKey === "3", "starting on a phone song: the next one that can play there instead");
    E.calls.length = 0;
    const long = Array.from({ length: 3000 }, (_, k) => song(k));
    await E.X.loadOn("devB", long, 1500, "Big", false);
    const g = E.calls[0].body.arg;
    ok(g.tracks.length === 1050 && g.tracks[0].ratingKey === "1450" && g.tracks[g.index].ratingKey === "1500", "a long queue: 50 before the song and up to 1000 from it");
    const e = await E.X.loadOn("devB", [song(1, { local: true })], 0, "x", false).catch((x) => x);
    ok(e instanceof Error && /can play on another player/.test(e.message) && E.calls.length === 1, "only phone songs: nothing sent, and it says why");
  }

  console.log("Start Party");
  {
    const E = party();
    E.server["/api/party/start"] = (b) => reply(view({ host: true, name: "Owner" }));
    let e = await E.X.start().catch((x) => x);
    ok(/Which player/.test(e.message) && !E.calls.length, "no player chosen: nothing sent, and it asks which");
    E.pg.field("pyDev", "devB"); E.pg.field("pyPlay", "pl:11"); E.pg.field("pyTitle", "Friday");
    await E.X.start();
    const b = E.calls.find((c) => c.path === "/api/party/start").body;
    ok(b.device === "devB" && b.playlist === "11" && b.who === "server" && b.next === "host" && b.adders === "all" && b.guestTidal === false,
      "a playlist: the server's told which; unset choices are the careful ones (this server only, host plays next)");
    ok(!E.calls.some((c) => c.path === "/api/remote/command") && E.X.P.code === "ABC123" && E.toasts.includes("Party started"), "...nothing loaded first, and it's on");
  }
  {
    const E = party();
    E.server["/api/party/start"] = reply(view({ host: true, name: "Owner" }));
    E.S.pl = { queue: [song(1), song(2, { local: true })], i: 0, from: "Gym" };
    E.pg.field("pyDev", "devB"); E.pg.field("pyPlay", "queue");
    await E.X.start();
    const i = E.calls.findIndex((c) => c.path === "/api/remote/command"), j = E.calls.findIndex((c) => c.path === "/api/party/start");
    ok(i >= 0 && i < j && E.toasts.some((t) => /1 song on this phone left out/.test(t)), "this queue on another player: sent there before the party starts, and the phone song left out said");
    const F = party();
    F.server["/api/party/start"] = reply(view({ host: true, name: "Owner" }));
    F.S.pl = { queue: [song(1)], i: 0, from: "Gym" };
    F.pg.field("pyDev", "devA"); F.pg.field("pyPlay", "queue");
    await F.X.start();
    ok(!F.calls.some((c) => c.path === "/api/remote/command"), "this queue on this very player: nothing to send");
  }

  console.log("Who sees what");
  {
    const E = party();
    E.X.P.open = true;
    E.X.took(view({ host: true, name: "Owner" }));
    let h = E.doc.els["#partySheet"].innerHTML;
    ok(/data-py="end"/.test(h) && /data-py="kick" data-mid="m1"/.test(h) && !/data-mid="m0"/.test(h), "the host: End Party, and a way to take others out (not themself)");
    ok((h.match(/data-py="take"/g) || []).length === 2, "the host can take out any song still to come");
    E.X.stop();
    const G = party({ app: false });
    G.X.P.open = true;
    G.X.took(view({ guest: true, name: "Guest" }));
    h = G.doc.els["#partySheet"].innerHTML;
    ok(!/data-py="(end|kick|save|edit|copy)"/.test(h) && /data-py="leave"/.test(h), "a guest: no End, Take Out, Save or Settings; only Leave");
    ok((h.match(/data-py="take"/g) || []).length === 1 && /data-key="3"/.test(h.split('data-py="take"')[1]), "...and can take back only the song they added");
    ok(!/data-py="topl"/.test(h) && /id="pyQ"/.test(h), "...can't put songs in a playlist (no account), and the search box is always there");
    G.X.stop();
    const M = party();
    M.X.P.open = true;
    M.X.took(view({ name: "Member" }, { mayAdd: false }));
    h = M.doc.els["#partySheet"].innerHTML;
    ok(!/id="pyQ"/.test(h) && !/data-py="find"/.test(h) && /Owner is the only one adding songs/.test(h), "the host is the only one adding: no search, and it says so");
    M.X.stop();
  }

  console.log("Adding, from the party screen and the library");
  {
    const E = party();
    E.X.took(view({ name: "Member" }));
    E.X.P.results = { tracks: [song(7)], tidal: [] };
    E.server["/api/party/add"] = (b) => reply(view({ name: "Member" }));
    const e = await E.X.add("8").catch((x) => x);
    ok(/Search again/.test(e.message), "adding a song no longer in the results: it says search again");
    await E.X.add("7", true);
    const b = E.calls.find((c) => c.path === "/api/party/add").body;
    ok(b.code === "ABC123" && b.next === true && b.tracks[0].ratingKey === "7", "adding from the results: that song, to this party, next if asked");
    E.calls.length = 0;
    E.Player.addToQueue([song(20), song(21, { local: true }), { ratingKey: "tidal-9", title: "T", artist: "A", album: "B", duration: 1, tidal: "9", extra: "x" }]);
    await flush();
    const s = E.calls.find((c) => c.path === "/api/party/add").body;
    ok(s.tracks.length === 2 && JSON.stringify(s.tracks[0]) === '{"ratingKey":"20"}' && s.tracks[1].id === "9" && !("extra" in s.tracks[1]) && s.next === false,
      "in someone else's party, Add to Queue goes to the party: a library song by its key, a Tidal one with its details, phone songs left out");
    ok(!E.played.length && E.toasts.some((t) => /1 song\(s\) on this phone left out/.test(t)), "...nothing queued on this device, and the phone song said");
    E.calls.length = 0; E.toasts.length = 0;
    E.Player.playNext([song(22)]);
    await flush();
    ok(E.calls[0].body.next === false && E.toasts.some((t) => /only the host can play a song next/.test(t)), "Play Next when only the host may: added at the end, and said so");
    E.calls.length = 0; E.toasts.length = 0;
    E.Player.addToQueue([song(23, { local: true })]);
    await flush();
    ok(!E.calls.length && E.toasts.some((t) => /can't go to the party/.test(t)), "only phone songs: nothing sent to the party");
    E.X.stop();
  }
  {
    const E = party();
    E.S.pl = { queue: [song(1), song(2), song(3)], i: 1, from: "Mix" };
    E.X.took(view({ host: true, name: "Owner" }));
    ok(E.X.onThisPlayer() && !E.X.away(), "the host on the very player the party's on isn't \"away\"");
    E.Player.addToQueue([song(1), song(3), song(4), song(4)]);
    const q = E.played.find((p) => p[0] === "queue");
    ok(q && q[1].map((t) => t.ratingKey).join() === "1,4", "the host adds: songs still to come aren't queued twice (one already played can be)");
    E.played.length = 0; E.toasts.length = 0;
    E.Player.addToQueue([song(2)]);
    ok(!E.played.length && E.toasts.some((t) => /already in the party's queue/.test(t)), "...only one already to come: nothing queued, and said so");
    E.X.stop();
  }

  console.log("A song tapped in a party");
  {
    const E = party();
    E.X.took(view({ name: "Member" }, { mayNext: true }));
    E.pick = "next";
    E.Player.playQueue([song(30), song(31)], 1, "Album", { song: true });
    await flush();
    const offered = [...E.dialogs[0].html.matchAll(/data-choice="([^"]+)"/g)].map((m) => m[1]).join();
    ok(offered === "here,add,next" && E.calls.find((c) => c.path === "/api/party/add")?.body.tracks[0].ratingKey === "31" && E.calls.find((c) => c.path === "/api/party/add").body.next === true,
      "a member: Play Here, Add, Play Next (allowed here); Play Next sends that song next");
    E.dialogs.length = 0; E.played.length = 0;
    E.Player.playQueue([song(30)], 0, "Album");
    ok(!E.dialogs.length && E.played[0][0] === "play", "Play All (not one song tapped): just plays, no question");
    E.X.stop();
  }
  {
    const E = party();
    E.S.pl = { queue: [song(1)], i: 0, from: "Mix" };
    E.X.took(view({ host: true, name: "Owner" }, { deviceId: "devB" }));
    E.pick = "now";
    E.Player.playQueue([song(40)], 0, "Album", { song: true });
    await flush();
    const cmds = E.calls.filter((c) => c.path === "/api/remote/command").map((c) => c.body.to + ":" + c.body.cmd).join();
    ok(cmds === "devB:remove,devB:add,devB:next", "the host's Play Now on their other player: take it out, put it next, skip to it, in that order");
    E.X.stop();
  }

  console.log("Asking first, and the host's player moving");
  {
    const E = party();
    E.X.took(view({ host: true, name: "Owner" }));
    E.answer = false;
    await E.X.kick("m1");
    ok(!E.calls.some((c) => c.path === "/api/party/kick") && /come back with the link/.test(E.dialogs[0].html), "taking a guest out: it warns they could come back with the link; No sends nothing");
    E.pg.field("pyWho", "server");
    await E.X.saveSettings();
    ok(/Close the Party to Guests/.test(E.dialogs[1].title) && !E.calls.some((c) => c.path === "/api/party/settings"), "closing it to guests while one's in it asks first; No saves nothing");
    await E.X.end();
    ok(!E.calls.some((c) => c.path === "/api/party/end") && E.X.P.code === "ABC123", "End Party, then No: it carries on");
    E.calls.length = 0;
    await E.X.followed("devZ", "devB");
    await E.X.followed("devA", "cast");
    ok(!E.calls.length, "the music moving from another player, or to a cast: the party stays put");
    E.server["/api/party/device"] = reply(view({ host: true, name: "Owner" }, { deviceId: "devB" }));
    await E.X.followed("devA", "devB");
    ok(E.calls[0]?.path === "/api/party/device" && E.calls[0].body.device === "devB", "the host moving the music from the party's player: the party goes too");
    E.X.stop();
  }
  {
    const E = party();
    E.X.took(view({ host: true, name: "Owner" }));
    E.X.P.busy = true;
    const btn = { dataset: { py: "end" }, disabled: false, closest: () => btn };
    await E.X.click({ target: btn, stopPropagation() {} });
    ok(!E.dialogs.length && btn.disabled === false, "a second tap while one's still going does nothing");
    E.X.P.busy = false;
    E.server["/api/party/save"] = reply({ error: "Plex isn't answering" }, 502);
    const sv = { dataset: { py: "save" }, disabled: false, closest: () => sv };
    await E.X.click({ target: sv, stopPropagation() {} });
    ok(E.toasts.includes("Plex isn't answering") && E.X.P.busy === false && sv.disabled === false, "a failed Save As Playlist: the server's words shown, and the buttons work again");
    E.X.stop();
    const t = { ...song(1), by: "Guest", mine: true, byPic: "p" };
    E.X.P.view = view({ host: true }, { queue: { tracks: [t], index: 0 } });
    await E.X.toPlaylist("0");
    ok(E.toPl && E.toPl[0].ratingKey === "1" && !("by" in E.toPl[0]) && !("mine" in E.toPl[0]), "into a playlist: the song, without the party's notes on who added it");
  }

  console.log("Following the party");
  {
    const E = party();
    E.server["/api/party/list"] = reply({ parties: [], players: [] });
    E.polls.push(reply({ ended: true }));
    E.X.took(view({ name: "Member" }));
    await flush(12);
    ok(E.X.P.code === null && E.toasts.includes("The party is over"), "the host ends it: this page leaves it and says so");
    const F = party();
    F.polls.push(notJson(0));
    F.X.took(view({ name: "Member" }));
    await flush(12);
    ok(F.X.P.code === "ABC123" && F.timers.includes(5000), "no answer for a moment: still in it, tried again in 5 seconds");
    F.X.stop();
    const G = party({ app: false });
    G.doc.els["#pyPage"] = G.pg.mk();
    G.polls.push(reply({ error: "The host took you out" }, 403));
    G.X.took(view({ guest: true, name: "Guest" }));
    await flush(12);
    ok(G.X.P.code === null && G.ls.getItem("pyOut:ABC123") === "1" && /took you out/.test(G.doc.els["#pyPage"].innerHTML),
      "a guest taken out: told so, and the page remembers it");
    const H = party({ app: false });
    H.polls.push(reply({ ver: 4, otherVer: 9, view: view({ guest: true, name: "Guest" }, { title: "Renamed" }) }));
    H.X.took(view({ guest: true, name: "Guest" }));
    await flush(12);
    ok(H.X.P.v === 4 && H.X.P.rv === 9 && H.X.P.view.title === "Renamed" && H.calls.filter((c) => /poll/.test(c.path))[0].path.includes("v=3&rv=7"),
      "a change: asked for from the version it had, and the new one shown");
    H.X.stop();
  }

  console.log("A guest's link page");
  {
    const G = party({ app: false });
    G.doc.els["#pyPage"] = G.pg.mk();
    G.server["/api/party/view"] = reply({ error: "Not in it" }, 403);
    G.ls.setItem("pyOut:ABC123", "1");
    await G.X.standalone();
    ok(/took you out/.test(G.doc.els["#pyPage"].innerHTML) && !G.calls.some((c) => /party\/at/.test(c.path)), "taken out before: not offered the way back in");
    const H = party({ app: false });
    H.doc.els["#pyPage"] = H.pg.mk();
    H.server["/api/party/view"] = reply({ error: "Not in it" }, 403);
    H.server["/api/party/at"] = reply({ error: "This party is for people on this StormAmp" }, 403);
    await H.X.standalone();
    ok(/Sign In with Plex/.test(H.doc.els["#pyPage"].innerHTML) && !/Join as Guest/.test(H.doc.els["#pyPage"].innerHTML), "a party for this server's people only: signing in offered, not joining as a guest");
    const J = party({ app: false });
    J.doc.els["#pyPage"] = J.pg.mk();
    J.server["/api/party/view"] = reply({}, 403);
    J.server["/api/party/at"] = reply({ title: "Friday", host: "Owner", full: true });
    J.doc.els["#pyJoin"] = J.pg.mk();
    await J.X.standalone();
    ok(/id="pyJoin" disabled/.test(J.doc.els["#pyPage"].innerHTML) && /This party is full/.test(J.doc.els["#pyPage"].innerHTML), "a full party: Join as Guest can't be pressed, and it says why");
    const K = party({ app: false });
    K.doc.els["#pyPage"] = K.pg.mk();
    K.server["/api/party/view"] = reply({}, 403);
    K.server["/api/party/at"] = reply({ title: "Friday", host: "Owner" });
    K.pg.field("pyName", "   "); K.pg.field("pyNote", "");   // (what the page it draws holds)
    K.doc.els["#pyJoin"] = K.pg.mk();
    await K.X.standalone();
    await K.doc.els["#pyJoin"].onclick();
    ok(!K.calls.some((c) => c.path === "/api/party/join") && /Type a name/.test(K.doc.els["#pyNote"].textContent), "joining with no name: nothing sent, it asks for one");
  }

  console.log(fails ? `\n${fails} failed` : bugs ? `\nall good (${bugs} known bug${bugs === 1 ? "" : "s"} noted)` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
