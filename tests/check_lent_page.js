// Play Phone Songs On Other Devices (5 Dec 2026), the web page's part: static/remote.js (the phone lends, a player
// hides and says what it can do), player.js (a lent song's addresses, the setting), tv.js (the TV page's).
// Run: node tests/check_lent_page.js
//
// The real code runs with stand-ins (no browser, no network, no phone): remote.js whole, with a made-up app bridge
// and made-up players; the lent parts of player.js and tv.js cut out. The most important case first: with the
// setting Off, or in an app without it, what's sent to another player is exactly what the code before sent
// (rollback/remote.js.before-lent-2026-12-05, when it's there: the same things asked of both, compared).
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (p) => { try { return fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n"); } catch { return null; } };
const cut = (src, a, b, what) => {
  const i = src.indexOf(a), j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this check cuts");
  return src.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const REMOTE = read("static/remote.js"), PLAYER = read("static/player.js"), TV = read("static/tv.js");
const REMOTE_OLD = read("rollback/remote.js.before-lent-2026-12-05");

// ---------------------------------------------------------------- stand-ins
// anything at all: called, read, written, looped over (nothing in it)
function thing() {
  const f = function () { return p; };
  const kept = {};
  const p = new Proxy(f, {
    get: (o, k) => (k === "then" ? undefined : k === Symbol.iterator ? function* () {} : k === Symbol.toPrimitive ? () => "" : k in kept ? kept[k] : p),
    set: (o, k, v) => { kept[k] = v; return true; },
  });
  return p;
}
function storage(init) {
  const m = new Map(Object.entries(init || {}));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
const song = (k, extra) => ({ ratingKey: String(k), title: "Song " + k, artist: "Band", album: "Album", albumKey: "900", duration: 200000, ...extra });
// a song on the phone: everything about it that must never leave
const phone = (k) => ({ ratingKey: "lcl_" + k, local: true, uri: "content://media/external/audio/media/" + k, lart: "art" + k,
  lalbum: "al" + k, lartist: "ar" + k, title: "Secret Song " + k, artist: "Secret Band", album: "Secret Album", duration: 180000 + k, year: 2004 });
const LID = (n) => ("L" + n + "abcdefghijklmnopqrstuvwxyz").slice(0, 24);

// remote.js, whole, in a made-up page. o: { app (the bridge, or null), target, devices, cast, lentDirect (what
// player.js's lentDirectOk says, or undefined: no such function), src }
function page(o) {
  const posts = [], toasts = [], els = new Map(), timers = [];
  const $ = (sel) => { if (!els.has(sel)) els.set(sel, thing()); return els.get(sel); };
  const S = { pl: { queue: [], i: -1, from: "" }, mode: { shuffle: false, repeat: "off" }, offline: false };
  const loaded = [];
  const base = {
    curTrack: () => S.pl.queue[S.pl.i], audio: { paused: true }, deviceId: "web1", deviceName: () => "Chrome on Windows",
    fromLocal: () => false, position: () => 12.34, length: () => 200, volume: 1, decks: [], isTidal: () => false,
    playQueue: () => loaded.push("here"), playNext: () => loaded.push("next here"), addToQueue: () => loaded.push("end here"), playBook: () => {},
    shuffleAround: (t, i) => [t[i], ...t.filter((_, k) => k !== i)], keepQueue: () => {}, setShuffle: () => {}, setRepeat: () => {},
    loadCurrent: () => loaded.push(S.pl.queue.map((t) => t.ratingKey).join()), stopPlayer: () => { S.pl = { queue: [], i: -1, from: "" }; },
    togglePlay: () => {}, remoteOn: () => false, resume: null,
  };
  const any = thing();
  const Player = new Proxy(base, { get: (b, k) => (k in b ? b[k] : any), set: (b, k, v) => { b[k] = v; return true; } });
  // the long poll: answered when the check says (devices), one at a time
  let waiting = null, queued = [];
  const answer = () => { if (waiting && queued.length) { const w = waiting; waiting = null; w(queued.shift()); } };
  const fetch = (url) => {
    if (/\/api\/remote\/poll/.test(url)) return new Promise((res) => {
      waiting = (devices) => res({ ok: true, json: async () => ({ now: Date.now() / 1000, after: 0, v: 1, cmds: [], devices }) });
      answer();
    });
    if (url.indexOf("/api/remote/queue") === 0 && o.queue) return Promise.resolve({ ok: true, json: async () => ({ now: Date.now() / 1000, at: Date.now() / 1000, ...o.queue() }) });
    return new Promise(() => {});
  };
  const window = { PlaylistsApp: o.app || undefined, Cast: o.cast || undefined };
  const doc = thing(); doc.hidden = false;      // (on screen: the app's page only asks for the players while it is)
  const env = {
    window, document: doc, sessionStorage: storage(o.target ? { "ppe.remote": o.target } : {}), localStorage: storage(), navigator: { onLine: true },
    $, S, Player, fetch, toast: (m) => toasts.push(m), plural: (n, w) => `${n} ${n === 1 ? w : w + "s"}`, esc: (s) => String(s), fmtDur: () => "0:00",
    api: (p, b) => { posts.push({ p, b: b === undefined ? undefined : JSON.parse(JSON.stringify(b)) }); return o.fail ? Promise.reject(Object.assign(new Error("gone"), { status: 404 })) : Promise.resolve({}); },
    dialog: async () => null, listArt: () => "", songLinks: () => "", postHeaders: () => ({}), lostServer: () => {}, playingMenu: () => {},
    addEventListener: () => {}, setInterval: (f) => { timers.push(f); return 0; }, Cast: o.cast || undefined, innerWidth: 800, innerHeight: 600,
    console: { warn: () => {}, log: () => {} },
  };
  if (o.lentDirect !== undefined) { env.lentDirectOk = () => o.lentDirect; env.isLent = (t) => !!(t && t.lent); }
  const names = Object.keys(env);
  const Remote = new Function(...names, '"use strict";' + (o.src || REMOTE).replace('"use strict";', "") + "\nreturn Remote;")(...names.map((n) => env[n]));
  const devices = async (list) => { queued.push(list); answer(); await sleep(5); };
  return { Remote, S, Player, posts, toasts, loaded, $, devices, tick: () => timers.forEach((f) => f()), env,
    cmds: () => posts.filter((x) => x.p === "/api/remote/command").map((x) => x.b), states: () => posts.filter((x) => x.p === "/api/remote/state").map((x) => x.b) };
}
// the app's bridge: lends as told (plan: per song, "direct" | "via" | "both" | null), with things in its answer that
// must not be passed on
function bridge(mode, plan) {
  // (cut: the real app takes everything back when it hears nothing is controlled - unless told that player is left)
  const b = { calls: [], ended: 0, n: 0, mode, left: null, cut: 0,
    deviceId: () => "phone1", controlling: () => b.target || "", control: (id) => { if (!id && !b.left) b.cut++; },
    lendLeave: (id) => { b.left = id; },
    lendMode: () => b.mode, setLendMode: (v) => { b.mode = v; },
    lend: (targetJson, tracksJson) => {
      const target = JSON.parse(targetJson), tracks = JSON.parse(tracksJson);
      b.calls.push({ target, tracks });
      return JSON.stringify(tracks.map((t, k) => {
        const how = typeof plan === "function" ? plan(t, k) : plan;
        if (!how) return null;
        const id = LID(++b.n);
        return { ratingKey: "lent:" + id, local: true, uri: t.uri, lart: t.lart, was: t.ratingKey, title: t.title, artist: t.artist, album: t.album, duration: t.duration,
          lent: { id, ...(how !== "via" ? { direct: "http://192.168.1.23:41873/tok/" + id } : {}), ...(how !== "direct" ? { via: true } : {}), secret: t.uri } };
      }));
    },
    lendEnd: () => { b.ended++; } };
  return b;
}
const TVDEV = (extra) => ({ id: "tv1", kind: "tv", name: "Lounge TV", at: Date.now() / 1000, live: true, net: "aabbccdd", caps: ["lent", "lent-direct"], state: { track: null }, ...extra });
const PHONEDEV = { id: "phone1", kind: "phone", name: "Fold", at: Date.now() / 1000, live: true, net: "aabbccdd", state: { track: null } };
const SECRETS = /content:\/\/|lcl_|"uri"|"lart"|"lalbum"|"lartist"|"secret"|"was"|art\d/;

(async () => {
  // ---------------------------------------------------------------- 1. Off: exactly as before
  console.log("Off, or an app without it: what goes to another player is what went before:");
  const asks = [
    ["a queue with phone songs in it, from a library song", (R) => R.tell("load", { tracks: [song(1), phone(2), song(3)], index: 0, from: "Friday", at: 30, play: true })],
    ["...from a phone song (the next library song, from its start)", (R) => R.tell("load", { tracks: [song(1), phone(2), song(3)], index: 1, from: "Friday", at: 30, play: true })],
    ["...from the last, a phone song", (R) => R.tell("load", { tracks: [song(1), phone(2)], index: 1, from: "Friday", at: 30, play: true })],
    ["only phone songs: nothing sent", (R) => R.tell("load", { tracks: [phone(1), phone(2)], index: 0, from: "On This Phone", at: 0, play: true })],
    ["Play Next with a phone song", (R) => R.tell("add", { tracks: [phone(1), song(2)], next: true })],
    ["Add to End of a phone song alone", (R) => R.tell("add", { tracks: [phone(1)], next: false })],
    ["a library queue (nothing left out)", (R) => R.tell("load", { tracks: [song(1), song(2)], index: 1, from: "Friday", at: 5, play: true })],
    ["a command with no songs", (R) => R.tell("seek", 42)],
    ["an archived queue put back there", (R) => { R.backThere([song(1), phone(2), song(3)], 1, "Queue", false); return sleep(5); }],
    ["Player.playQueue while controlling", (R, pg) => { pg.Player.playQueue([song(1), phone(2), song(3)], 2, "Friday"); return sleep(5); }],
    ["Player.playNext while controlling", (R, pg) => pg.Player.playNext([phone(7), song(8)])],
    ["Player.addToQueue while controlling", (R, pg) => pg.Player.addToQueue([phone(7)])],
  ];
  const run = async (src, app) => {
    if (app) app.target = "tv1";
    const pg = page({ src, app, target: "tv1" });
    pg.Remote.start(); await pg.devices([TVDEV(), PHONEDEV]);
    const out = [];
    for (const [what, ask] of asks) {
      const p0 = pg.posts.length, t0 = pg.toasts.length;
      let ret; try { ret = await ask(pg.Remote, pg); } catch (e) { ret = "threw " + e.message; }
      out.push({ what, ret: ret === undefined ? null : ret, posts: pg.posts.slice(p0).filter((x) => x.p === "/api/remote/command"), toasts: pg.toasts.slice(t0) });
    }
    return { out, pg };
  };
  const offApp = bridge("off", "both");
  const now0 = await run(REMOTE, null), nowOff = await run(REMOTE, offApp);
  const noLend = { deviceId: () => "phone1", controlling: () => "tv1", control: () => {} };     // (an app from before lending)
  const nowOld = await run(REMOTE, noLend);
  for (let k = 0; k < asks.length; k++) if (!same(now0.out[k], nowOff.out[k]) || !same(now0.out[k], nowOld.out[k])) console.log("  (differs: " + asks[k][0] + ") " + JSON.stringify([now0.out[k], nowOff.out[k], nowOld.out[k]]));
  ok(same(now0.out, nowOff.out) && same(now0.out, nowOld.out), "the setting Off, an app without the setting and a web browser all send the same");
  ok(offApp.calls.length === 0, "Off: the app is never asked to lend anything");
  ok(now0.out[0].posts.length === 1 && same(now0.out[0].posts[0].b.arg.tracks.map((t) => t.ratingKey), ["1", "3"]) && now0.out[0].posts[0].b.arg.from === "Queue"
    && now0.out[0].toasts[0] === "1 song on this phone left out: they only play here", "phone songs are left out, and it says so in the words it always has");
  ok(now0.out[3].posts.length === 0 && now0.out[3].ret === false, "a queue of only phone songs: nothing is sent");
  ok(!SECRETS.test(JSON.stringify(now0.out.map((x) => x.posts))), "nothing of a phone song is in anything sent");
  if (REMOTE_OLD) {
    const was0 = await run(REMOTE_OLD, null), wasApp = await run(REMOTE_OLD, bridge("off", "both"));
    for (let k = 0; k < asks.length; k++) ok(same(now0.out[k], was0.out[k]) && same(nowOff.out[k], wasApp.out[k]), `the same as the code before: ${asks[k][0]}`);
  } else console.log("  (no rollback/remote.js.before-lent-2026-12-05 here: not compared with the code before)");

  // ---------------------------------------------------------------- 2. lending
  console.log("Lending (Directly When Possible, Otherwise Through The Server):");
  {
    const app = bridge("both", "both"); app.target = "tv1";
    const pg = page({ app, target: "tv1" });
    pg.Remote.start(); await pg.devices([TVDEV(), PHONEDEV]);
    const q = [song(1), phone(2), song(3), phone(4)];
    const ret = await pg.Remote.tell("load", { tracks: q, index: 1, from: "My Folder", at: 30, play: true });
    const c = pg.cmds()[0];
    ok(ret === true && c && c.to === "tv1" && c.cmd === "load" && c.arg.tracks.length === 4 && c.arg.index === 1 && c.arg.at === 30, "every song is sent, the place and the spot kept");
    ok(pg.toasts.length === 0, "nothing is said to be left out");
    const l = c.arg.tracks[1];
    ok(l.ratingKey === "lent:" + LID(1) && l.local === true && l.lent.id === LID(1) && l.lent.direct === "http://192.168.1.23:41873/tok/" + LID(1) && l.lent.via === true
      && l.title === "Secret Song 2" && l.artist === "Secret Band" && l.album === "Secret Album" && l.duration === 180002 && l.year === 2004,
      "a phone song goes as its lent stand-in: lent:<id>, still local, where to fetch it, title, artist, album, length, year");
    ok(same(Object.keys(l).sort(), ["album", "artist", "duration", "lent", "local", "ratingKey", "title", "year"]) && same(Object.keys(l.lent).sort(), ["direct", "id", "via"]),
      "...and nothing else, whatever the app's answer had in it");
    ok(!SECRETS.test(JSON.stringify(pg.cmds())), "no content:// address, cover id or phone song id is in what goes to /api/remote/command");
    ok(c.arg.from === "Queue", "the queue's name (a folder on the phone, say) doesn't go: \"Queue\"");
    const t = app.calls[0].target;
    ok(app.calls.length === 1 && t.id === "tv1" && t.kind === "tv" && same(t.caps, ["lent", "lent-direct"]) && t.net === "aabbccdd" && t.myNet === "aabbccdd" && t.cmd === "load"
      && same(app.calls[0].tracks.map((x) => x.ratingKey), ["lcl_2", "lcl_4"]), "the app is told the player (id, kind, caps, net), this phone's own net, and its songs to lend");
    // the controller's screens: the other player says only lent:<id>
    await pg.devices([TVDEV({ state: { track: { ratingKey: "lent:" + LID(1), local: true, lent: { id: LID(1) }, title: "A song from your phone", artist: "", album: "" }, playing: true } }), PHONEDEV]);
    ok(pg.Remote.track().title === "Secret Song 2" && pg.Remote.track().ratingKey === "lcl_2" && pg.Remote.from()[1].title === "Secret Song 2", "this phone's screens show the song by its own name");
    ok(pg.$("#rTitle").textContent === "Secret Song 2", "...on the bar too");
    // Play Next / Add to End
    await pg.Player.playNext([phone(5)]);
    const a = pg.cmds()[1];
    ok(a.cmd === "add" && a.arg.next === true && a.arg.tracks.length === 1 && a.arg.tracks[0].lent.id === LID(3) && app.calls[1].target.cmd === "add", "Play Next lends too");
    ok(!SECRETS.test(JSON.stringify(pg.cmds())), "...with nothing of the phone's in it either");
    ok(app.ended === 0, "nothing is taken back while it plays there");
    // Stop there: over
    await pg.$("#rStop").onclick();
    ok(app.ended === 1 && pg.Remote.target === null, "Stop there: the app is told playing elsewhere ended");
  }
  {
    const app = bridge("both", "via"); app.target = "tv1";
    const far = { ratingKey: "lent:" + LID(1), local: true, lent: { id: LID(1) }, title: "A song from your phone", artist: "", album: "", duration: 180002 };
    const pg = page({ app, target: "tv1", queue: () => ({ state: { track: far, playing: false, pos: 9 }, queue: { tracks: [song(1), far, song(3)], index: 1, from: "Queue", shuffled: false } }) });
    pg.Remote.start(); await pg.devices([TVDEV({ caps: undefined, state: { track: null, caps: ["lent", "lent-direct"] } }), PHONEDEV]);
    await pg.Remote.tell("load", { tracks: [song(1), phone(2), song(3)], index: 1, from: "x", at: 0, play: true });
    ok(same(app.calls[0].target.caps, ["lent", "lent-direct"]), "a player's caps are found in its state too, if that's where the server passes them");
    const l = pg.cmds()[0].arg.tracks[1];
    ok(l.lent.via === true && !("direct" in l.lent), "through the server only: no direct address is made up");
    // Bring Here: the queue comes back as the phone's own songs, and it's over
    await pg.devices([TVDEV({ state: { track: far, playing: false, pos: 9 } }), PHONEDEV]);
    await pg.Remote.bring("tv1");
    ok(pg.loaded[0] === "1,lcl_2,3" && pg.S.pl.i === 1 && pg.S.pl.queue[1].uri === phone(2).uri && pg.Player.resume.at === 9, "Bring Here: the queue comes back with the phone's own song in it, at the same spot");
    ok(pg.Remote.target === null && app.ended === 1, "...and the app is told playing elsewhere ended");
  }
  console.log("Only Directly:");
  {
    const app = bridge("direct", (t) => (t.ratingKey === "lcl_2" ? "direct" : null)); app.target = "tv1";
    const pg = page({ app, target: "tv1" });
    pg.Remote.start(); await pg.devices([TVDEV(), PHONEDEV]);
    const ret = await pg.Remote.tell("load", { tracks: [phone(4), phone(2), song(3)], index: 0, from: "x", at: 30, play: true });
    const c = pg.cmds()[0];
    ok(ret === true && same(c.arg.tracks.map((t) => t.ratingKey), ["lent:" + LID(1), "3"]) && c.arg.index === 0 && c.arg.at === 0, "one the app gives nothing back for is left out; the place moves to the next that goes");
    ok(/^1 song on this phone left out: they only play here \(.+ can't reach the phone directly\)$/.test(pg.toasts[0]), "...and it says so, with why");
    ok(!("via" in c.arg.tracks[0].lent) && c.arg.tracks[0].lent.direct, "the one sent has only its direct address");
    const none = bridge("direct", null); none.target = "tv1";
    const pg2 = page({ app: none, target: "tv1" });
    pg2.Remote.start(); await pg2.devices([TVDEV({ caps: ["lent"] }), PHONEDEV]);
    const r2 = await pg2.Remote.tell("load", { tracks: [phone(1), phone(2)], index: 0, from: "x", at: 0, play: true });
    ok(r2 === false && pg2.cmds().length === 0 && /^2 songs on this phone left out: .*can't reach the phone directly/.test(pg2.toasts[0]), "none can go: nothing is sent, and it says so");
    // (review 5 Dec) a player that doesn't say it knows lent songs: that is the reason given, in either choice
    const old = bridge("both", null); old.target = "tv1";
    const pg3 = page({ app: old, target: "tv1" });
    pg3.Remote.start(); await pg3.devices([TVDEV({ caps: [] }), PHONEDEV]);
    await pg3.Remote.tell("load", { tracks: [phone(1)], index: 0, from: "x", at: 0, play: true });
    ok(/^1 song on this phone left out: .*Lounge TV needs updating or reloading first\)$/.test(pg3.toasts[0]), "a player open since before lent songs: left out, and it says the player needs updating or reloading");
  }
  console.log("What's never lent, and when it ends:");
  {
    const app = bridge("both", "both"); app.target = "cast";
    const castCmds = [];
    const cast = { info: () => ({ name: "Kitchen" }), cmd: (c, a) => { castCmds.push({ c, a }); return true; }, start: () => {}, end: () => {} };
    const pg = page({ app, target: "cast", cast });
    pg.Remote.start(); await pg.devices([TVDEV(), PHONEDEV]);
    await pg.Remote.tell("load", { tracks: [song(1), phone(2)], index: 0, from: "x", at: 0, play: true });
    ok(app.calls.length === 0 && castCmds.length === 1 && same(castCmds[0].a.tracks.map((t) => t.ratingKey), ["1"]) && pg.toasts[0] === "1 song on this phone left out: they only play here",
      "a Chromecast: phone songs are left out as before, and the app isn't asked");
  }
  {
    // a bad answer from the app (not the songs asked for): left out, never sent as they are
    for (const [what, lend] of [["throws", () => { throw new Error("no"); }], ["answers nonsense", () => "{"], ["answers too few", () => "[]"],
      ["answers a song with no lend id", (a, b) => JSON.stringify(JSON.parse(b).map((t) => t))], ["answers a bad id", (a, b) => JSON.stringify(JSON.parse(b).map(() => ({ lent: { id: "../../x", via: true } })))],
      ["answers a lend with no way to it", (a, b) => JSON.stringify(JSON.parse(b).map((t, k) => ({ lent: { id: LID(k) } })))],
      ["answers a direct address that isn't one", (a, b) => JSON.stringify(JSON.parse(b).map((t, k) => ({ lent: { id: LID(k), direct: "javascript:alert(1)" } })))]]) {
      const app = bridge("both", "both"); app.lend = lend; app.target = "tv1";
      const pg = page({ app, target: "tv1" });
      pg.Remote.start(); await pg.devices([TVDEV(), PHONEDEV]);
      await pg.Remote.tell("load", { tracks: [song(1), phone(2)], index: 0, from: "x", at: 0, play: true });
      ok(pg.cmds().length === 1 && same(pg.cmds()[0].arg.tracks.map((t) => t.ratingKey), ["1"]) && !SECRETS.test(JSON.stringify(pg.cmds())) && pg.toasts.length === 1, `the app ${what}: the phone song is left out`);
    }
  }
  {
    // Leave It on the TV: what's lent stays until that player stops; then it's taken back
    const app = bridge("both", "both"); app.target = "tv1";
    const pg = page({ app, target: "tv1" });
    pg.Remote.start(); await pg.devices([TVDEV(), PHONEDEV]);
    await pg.Remote.tell("load", { tracks: [phone(2)], index: 0, from: "x", at: 0, play: true });
    const playing = TVDEV({ state: { track: { ratingKey: "lent:" + LID(1), local: true, lent: { id: LID(1) }, title: "A song from your phone" }, playing: true } });
    await pg.devices([playing, PHONEDEV]);
    pg.$("#devPanel").hidden = true; pg.Remote.open(null);     // (Play On…'s list, where the choice is)
    pg.$("#devPanel").onclick({ stopPropagation() {}, target: { closest: (s) => (s === "[data-go]" ? { dataset: { to: "", go: "leave" } } : null) } });
    await sleep(5);
    ok(pg.Remote.target === null && app.ended === 0, "Leave It on the TV: it carries on with what's lent to it");
    ok(app.left === "tv1" && app.cut === 0, "...the app told it's left BEFORE it hears nothing is controlled (it took everything back at once: review 5 Dec)");
    pg.tick();
    ok(app.ended === 0, "...while it still has a song on");
    await pg.devices([TVDEV({ state: { track: null } }), PHONEDEV]);
    pg.tick();
    ok(app.ended === 1, "...and once it has nothing on, the app is told it's over");
  }
  {
    // (review 5 Dec) an app that can't be told a player is left: it takes everything back as it always did, and so does the page
    const app = bridge("both", "both"); app.target = "tv1"; delete app.lendLeave;
    const pg = page({ app, target: "tv1" });
    pg.Remote.start(); await pg.devices([TVDEV(), PHONEDEV]);
    await pg.Remote.tell("load", { tracks: [phone(2)], index: 0, from: "x", at: 0, play: true });
    pg.$("#devPanel").hidden = true; pg.Remote.open(null);
    pg.$("#devPanel").onclick({ stopPropagation() {}, target: { closest: (s) => (s === "[data-go]" ? { dataset: { to: "", go: "leave" } } : null) } });
    await sleep(5);
    ok(pg.Remote.target === null && app.ended === 1, "Leave It with an app that can't keep lending: everything lent is taken back");
  }
  {
    // (review 5 Dec) a left player not heard from for a moment isn't the end: only after 30 s
    const app = bridge("both", "both"); app.target = "tv1";
    const pg = page({ app, target: "tv1" });
    pg.Remote.start(); await pg.devices([TVDEV(), PHONEDEV]);
    await pg.Remote.tell("load", { tracks: [phone(2)], index: 0, from: "x", at: 0, play: true });
    const playing = TVDEV({ state: { track: { ratingKey: "lent:" + LID(1), local: true, lent: { id: LID(1) }, title: "A song from your phone" }, playing: true } });
    await pg.devices([playing, PHONEDEV]);
    pg.$("#devPanel").hidden = true; pg.Remote.open(null);
    pg.$("#devPanel").onclick({ stopPropagation() {}, target: { closest: (s) => (s === "[data-go]" ? { dataset: { to: "", go: "leave" } } : null) } });
    await sleep(5);
    await pg.devices([PHONEDEV]); pg.tick();
    ok(app.ended === 0, "a left player missing from one look: what's lent stays");
    await pg.devices([playing, PHONEDEV]); pg.tick();
    ok(app.ended === 0, "...and it's back: still lent");
  }
  {
    // the player gone: over. (And a send that finds it gone.)
    const app = bridge("both", "both"); app.target = "tv1";
    const pg = page({ app, target: "tv1", fail: true });
    pg.Remote.start(); await pg.devices([TVDEV(), PHONEDEV]);
    const r = await pg.Remote.tell("load", { tracks: [phone(2)], index: 0, from: "x", at: 0, play: true });
    ok(r === false && pg.Remote.target === null && app.ended === 1, "the player has gone when it's sent: what was lent for it is taken back");
  }
  {
    // songs this player was lent, sent on by it (a browser moving its queue to another): as they are; the stand-ins another player reports: not
    const pg = page({ target: "tv1" });
    pg.Remote.start(); await pg.devices([TVDEV()]);
    const full = { ratingKey: "lent:" + LID(1), local: true, lent: { id: LID(1), via: true }, title: "T", artist: "", album: "", duration: 1 };
    const bareOne = { ratingKey: "lent:" + LID(2), local: true, lent: { id: LID(2) }, title: "A song from your phone", artist: "", album: "", duration: 1 };
    await pg.Remote.tell("load", { tracks: [song(1), full, bareOne], index: 0, from: "Queue", at: 0, play: true });
    ok(same(pg.cmds()[0].arg.tracks.map((t) => t.ratingKey), ["1", "lent:" + LID(1)]), "a song lent to this player goes on to another as it is; a stand-in with no way to it doesn't");
  }

  // ---------------------------------------------------------------- 3. a player that was lent a song: what it reports
  console.log("A player with a lent song: what it tells the server:");
  for (const direct of [true, false, undefined]) {
    const pg = page({ lentDirect: direct });
    const lent = { ratingKey: "lent:" + LID(1), local: true, lent: { id: LID(1), direct: "http://192.168.1.23:41873/tok/" + LID(1), via: true },
      title: "Secret Song 2", artist: "Secret Band", album: "Secret Album", duration: 180002, year: 2004 };
    pg.S.pl = { queue: [song(1), lent, song(3)], i: 1, from: "Queue" };
    pg.Remote.start(); await sleep(5);
    const st = pg.states()[0];
    if (direct === true) {
      ok(!!st && same(st.state.track, { ratingKey: "lent:" + LID(1), title: "A song from your phone", artist: "", album: "", duration: 180002, local: true, lent: { id: LID(1) } }),
        "the song playing goes as \"A song from your phone\", lent:<id>, local, its length");
      ok(same(st.queue.tracks[1], { ratingKey: "lent:" + LID(1), local: true, lent: { id: LID(1) }, title: "A song from your phone", artist: "", album: "", duration: 180002 }) && st.queue.tracks[0].title === "Song 1",
        "...and so in its queue; the library's songs as they are");
      ok(!/Secret|192\.168|tok\//.test(JSON.stringify(pg.posts)), "no name of it, and no address on the phone, in anything it posts");
      ok(st.queue.from === "Queue" && st.state.from === "Queue", "its queue isn't called \"This PC\"");
      ok(same(st.caps, ["lent", "lent-direct"]) && same(st.state.caps, ["lent", "lent-direct"]), "a page that may fetch from the phone says caps: [\"lent\", \"lent-direct\"]");
    } else if (direct === false) ok(!!st && same(st.caps, ["lent"]) && same(st.state.caps, ["lent"]), "a page that may not says only that it knows lent songs: caps [\"lent\"] (review 5 Dec)");
    else ok(!!st && !("caps" in st) && !("caps" in st.state), "one with no player.js to know them says no caps: nothing is lent to it");
  }
  {
    const pg = page({});
    pg.S.pl = { queue: [{ ratingKey: "lcl_5", local: true, title: "My own", artist: "x", album: "y", duration: 5 }], i: 0, from: "My Folder" };
    pg.Remote.start(); await sleep(5);
    const st = pg.states()[0];
    ok(st.state.track.ratingKey === "pc" && st.state.track.title === "A song on this PC" && st.state.from === "This PC" && !("lent" in st.state.track), "a song on this PC is still \"A song on this PC\", from \"This PC\"");
  }
  {
    // a queue sent here with stand-ins that can't be fetched: they're left out, the place kept
    const bareOne = (n) => ({ ratingKey: "lent:" + LID(n), local: true, lent: { id: LID(n) }, title: "A song from your phone", duration: 1 });
    // (loadHere: what a "load" command and Bring Here both come to)
    const src = REMOTE.replace("const R = {", "window.__loadHere = (a) => loadHere(a); const R = {");
    const pg2 = page({ src });
    pg2.env.window.__loadHere({ tracks: [bareOne(1), song(2), bareOne(3), song(4)], index: 2, from: "Queue", at: 50 });
    ok(pg2.loaded[0] === "2,4" && pg2.S.pl.i === 1 && pg2.Player.resume === null && /2 songs from your phone left out/.test(pg2.toasts[0]), "stand-ins with no way to them are left out of a queue brought here; the next song that stays plays, from its start");
    const pg3 = page({ src });
    const full = { ratingKey: "lent:" + LID(1), local: true, lent: { id: LID(1), via: true }, title: "T", duration: 1 };
    pg3.env.window.__loadHere({ tracks: [song(1), full, song(3)], index: 1, from: "Queue", at: 50 });
    ok(pg3.loaded[0] === "1,lent:" + LID(1) + ",3" && pg3.S.pl.i === 1 && pg3.Player.resume.at === 50 && pg3.toasts.length === 0, "a lent song sent here with a way to it stays in the queue, at its spot");
  }

  // ---------------------------------------------------------------- 4. player.js: where a lent song plays from
  console.log("The web player: where a lent song plays from:");
  const lentCode = cut(PLAYER, "const isLent = ", "// The queue's `from` names", "player.js's lent helpers");
  const helpers = (protocol, win) => new Function("location", "window", "isLocal", lentCode + "\nreturn { isLent, isMine, lentDirectOk, lentSrcs, lentHide };")({ protocol }, win || {}, (t) => !!(t && t.local));
  const L = (how) => ({ ratingKey: "lent:" + LID(1), local: true, lent: { id: LID(1), ...(how !== "via" ? { direct: "http://192.168.1.23:41873/tok/" + LID(1) } : {}), ...(how !== "direct" ? { via: true } : {}) }, title: "T", duration: 200000 });
  const D1 = "http://192.168.1.23:41873/tok/" + LID(1), V1 = "/api/lent/" + LID(1);
  {
    // (review 5 Dec: `http` here is a page whose app says it may fetch from the phone. A page that's merely http may
    // not: the page's own security rules, media-src 'self', refuse it)
    const http = helpers("https:", { PlaylistsApp: { lentDirect: () => true } }), https = helpers("https:");
    ok(helpers("http:").lentDirectOk() === false && https.lentDirectOk() === false, "a page by itself may not fetch from the phone, http or https");
    ok(/media-src 'self' blob:/.test(fs.readFileSync(path.join(ROOT, "app.py"), "utf8")), "(the page's security rules still allow sound only from the server itself: if that changes, look at this again)");
    ok(helpers("https:", { PlaylistsApp: { lentDirect: () => true } }).lentDirectOk() === true && helpers("https:", { PlaylistsApp: { lentDirect: () => false } }).lentDirectOk() === false
      && helpers("https:", { StormAmpPC: {} }).lentDirectOk() === false, "...unless its app says it may (lentDirect)");
    ok(same(http.lentSrcs(L("both")), [D1, V1]) && same(http.lentSrcs(L("direct")), [D1]) && same(http.lentSrcs(L("via")), [V1]), "http: the phone first, then the server's copy if allowed");
    ok(same(https.lentSrcs(L("both")), [V1]) && same(https.lentSrcs(L("via")), [V1]) && same(https.lentSrcs(L("direct")), []), "https: the server's copy only; a direct-only song has no way to it");
    ok(same(http.lentSrcs({ lent: { id: LID(1), direct: "javascript:alert(1)", via: "yes" } }), []) && same(https.lentSrcs({ lent: { id: "../../etc", via: true } }), []), "an address that isn't one, or an id that isn't one, is no way to it");
    ok(http.isLent(L("via")) && !http.isLent({ local: true }) && !http.isLent({ lent: {} }) && http.isMine({ local: true }) && !http.isMine(L("via")), "a lent song is told from a file on this device");
    ok(same(http.lentHide(L("both")), { ratingKey: "lent:" + LID(1), local: true, lent: { id: LID(1) }, title: "A song from your phone", artist: "", album: "", duration: 200000 }), "its stand-in for the server has only the id and the length");
  }
  // prepare, the error handler and the 8 s: the real code, with a made-up deck
  const deckCode = (protocol) => {
    const body = [lentCode,
      cut(PLAYER, "async function prepare(", "// The screen kept on while", "prepare"),
      "const onError = (dk, el) => " + cut(PLAYER, 'el.addEventListener("error", () => {', "\n}\n\n// Is StormAmp unable", "the decks' error handler").replace('el.addEventListener("error", ', "(") + ";",
      "return { prepare, lentNext, onError, setD: (d) => { D = d; } };"].join("\n");
    const log = { failed: [], started: [], seeks: [], timers: [], offline: 0, stream: 0, waited: 0 };
    const mk = () => {
      const dk = { t: null, i: -1, token: null, blob: null, held: null, wantAt: 0, wantFor: null, lentK: 0 };
      dk.el = { attrs: {}, readyState: 0, currentTime: 0, pause() {}, load() {}, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, removeAttribute(k) { delete this.attrs[k]; },
        set src(v) { this.attrs.src = v; }, get src() { return this.attrs.src; } };
      return dk;
    };
    const d1 = mk(), d2 = mk();
    const env = { location: { protocol }, window: protocol === "http:" ? { PlaylistsApp: { lentDirect: () => true } } : {}, isLocal: (t) => !!(t && t.local), APPLE: false, document: { hidden: false }, D0: d1,
      infoFor: async () => null, Offline: { url: async () => { log.offline++; return null; } }, URL: { revokeObjectURL() {} }, levelFor: () => 1, applyVol: () => {},
      streamSrc: (rk) => { log.stream++; return "/api/stream/" + rk; }, dlog: () => {}, diagDeck: () => "", clockPos: (dk) => dk.el.currentTime,
      seekWhenReady: (dk, at) => log.seeks.push(at), startDeck: (dk) => log.started.push(dk.el.getAttribute("src")), curTrack: () => env.cur, songFailed: (t) => log.failed.push(t),
      setTimeout: (f, ms) => { log.timers.push({ f, ms }); return 0; }, S: { offline: false }, REREADS: 3, rereadCopy: () => {}, position: () => 0,
      serverWait: async () => { log.waited++; return null; }, holdSong: () => {} };
    const names = Object.keys(env);
    const api = new Function(...names, "let D = D0;\n" + body)(...names.map((n) => env[n]));
    return Object.assign(api, { log, d1, d2, env });
  };
  {
    const c = deckCode("http:"), t = L("both"); c.env.cur = t;
    await c.prepare(c.d1, t, 0);
    ok(c.d1.el.getAttribute("src") === D1 && c.log.offline === 0 && c.log.stream === 0, "http, direct and via: it plays from the phone; no copy on this device is looked for, and /api/stream is never asked");
    ok(c.log.timers.length === 1 && c.log.timers[0].ms === 8000, "...with 8 s to answer");
    c.onError(c.d1, c.d1.el)();
    ok(c.d1.el.getAttribute("src") === V1 && c.log.started[0] === V1 && c.log.failed.length === 0, "an error from the phone: the server's copy plays instead");
    c.onError(c.d1, c.d1.el)(); await sleep(2);
    ok(c.log.waited === 1 && c.log.failed.length === 1, "an error from the server's copy too: the usual way of a song that couldn't play");
  }
  {
    const c = deckCode("http:"), t = L("both"); c.env.cur = t;
    await c.prepare(c.d1, t, 0);
    c.d1.wantAt = 42; c.d1.wantFor = t;
    c.log.timers[0].f();
    ok(c.d1.el.getAttribute("src") === V1 && c.log.seeks[0] === 42, "8 s and nothing from the phone: the server's copy, from where it was to start");
    const c2 = deckCode("http:"); c2.env.cur = t;
    await c2.prepare(c2.d1, t, 0);
    c2.d1.el.readyState = 1;
    c2.log.timers[0].f();
    ok(c2.d1.el.getAttribute("src") === D1 && c2.log.failed.length === 0, "8 s and the phone has answered: it stays on the phone");
  }
  {
    const c = deckCode("http:"), t = L("direct"); c.env.cur = t;
    await c.prepare(c.d1, t, 0);
    c.onError(c.d1, c.d1.el)();
    ok(c.log.failed.length === 1 && c.log.waited === 0 && c.d1.el.getAttribute("src") === D1, "Only Directly, and the phone doesn't answer: it couldn't play (the server is never asked for it)");
    const c2 = deckCode("http:"); c2.env.cur = t;
    await c2.prepare(c2.d1, t, 0);
    c2.log.timers[0].f();
    ok(c2.log.failed.length === 1, "...nor after 8 s of nothing");
    // on the deck that's readying the next song: marked failed, dealt with when it's reached
    const c3 = deckCode("http:"); c3.env.cur = song(1);
    await c3.prepare(c3.d2, t, 1);
    c3.onError(c3.d2, c3.d2.el)();
    ok(c3.d2.failed === true && c3.log.failed.length === 0, "the next song, readied early and failing: nothing skipped until it's reached");
  }
  {
    const c = deckCode("https:"), t = L("both"); c.env.cur = t;
    await c.prepare(c.d1, t, 0);
    ok(c.d1.el.getAttribute("src") === V1 && c.log.timers.length === 0, "https, direct and via: straight to the server's copy");
    const c2 = deckCode("https:"), t2 = L("direct"); c2.env.cur = t2;
    c2.d1.el.src = "/api/stream/99";
    await c2.prepare(c2.d1, t2, 0);
    ok(c2.d1.failed === true && c2.d1.el.getAttribute("src") === null && c2.log.stream === 0, "https, direct only: no address at all (the song before's is gone too), marked as one that couldn't play");
    ok(/if \(D\.failed && isLent\(t\)\) return void songFailed\(t\);/.test(PLAYER), "...which loadCurrent hands to the usual couldn't-play path");
    const c3 = deckCode("https:"); c3.env.cur = song(7);
    await c3.prepare(c3.d1, song(7), 0);
    ok(c3.d1.el.getAttribute("src") === "/api/stream/7" && c3.log.offline === 1, "a library song is prepared as it always was");
  }
  // the guards that keep a lent song from being taken for a file on this device
  ok(/const srcTag = [\s\S]{0,200}isLent\(t\) \? `<span class="src-tag local"[^`]*>From Your Phone<\/span>`/.test(PLAYER), "its tag says From Your Phone, not Phone or PC");
  ok(/if \(!id \|\| !A\?\.localArt \|\| isLent\(t\)\) return "";/.test(PLAYER), "no cover of this device's is shown for it");
  ok(/const kept = lentN \? queue\.filter\(\(t\) => !isLent\(t\)\) : queue;/.test(PLAYER), "it's in no archived queue");
  ok(/function localItems\(t, playing\) \{\s*(\/\/[^\n]*\n\s*)*if \(isLent\(t\)\) return/.test(PLAYER), "its ⋮ has no Add to Playlist, album or artist");
  ok(/if \(tracks\.some\(\(t\) => t\?\.lent\)\) \{/.test(read("static/app.js")) && /if \(tracks\.some\(\(t\) => t\?\.lent\)\) \{/.test(read("static/local.js")), "Add to Playlist refuses it (app.js, and local.js for a phone playlist)");

  // ---------------------------------------------------------------- 5. the setting
  console.log("The setting:");
  {
    const code = cut(PLAYER, "const LEND_MODES = [", "window.ppeCarHelp", "the setting's code");
    const mkS = (win) => new Function("window", code + "\nreturn { LEND_MODES, lendModeNow, lendSettings };")(win);
    const row = (title, desc, control, tag, keys) => `<${tag} data-k="${keys}"><b>${title}</b><small>${desc}</small>${control}</${tag}>`;
    ok(mkS({}).lendSettings(row) === "" && mkS({ PlaylistsApp: {} }).lendSettings(row) === "" && mkS({ StormAmpPC: { lendMode: () => "both" } }).lendSettings(row) === "",
      "not shown without the app's lendMode (browsers, an older app, the Windows app)");
    const s = mkS({ PlaylistsApp: { lendMode: () => "direct" } }), html = s.lendSettings(row);
    ok(html.includes("<b>Play Phone Songs On Other Devices</b>"), "the row: Play Phone Songs On Other Devices");
    ok(same(s.LEND_MODES.map((m) => m[0]), ["off", "direct", "both"]) && same(s.LEND_MODES.map((m) => m[1]), ["Off", "Only Directly", "Directly When Possible, Otherwise Through The Server"]), "three choices, labelled as agreed");
    ok((html.match(/type="radio" name="dLend"/g) || []).length === 3 && /value="direct" checked/.test(html) && (html.match(/ checked/g) || []).length === 1, "three radio buttons, the app's own choice ticked");
    ok(html.includes("Songs on this phone only ever play on this phone. Nothing about them leaves it.")
      && html.includes("For: the song's sound goes straight from this phone to the other device; the server never holds it. Against: only works at home, with both on the same Wi-Fi, and only to the StormAmp app on another Android phone or tablet (not browsers, iPhones, TVs or the Windows app). The song's title, artist and album still pass through the server so the other device can show them.")
      && html.includes("For: works on every device, anywhere. Against: when it can't go directly, the song is uploaded to the StormAmp server (a short wait before it starts, and mobile data when you're out); the server deletes its copy afterwards, within 6 hours at most. Title, artist and album pass through the server."),
      "each with its for and against, in the agreed words");
    ok(/title, artist, album and length pass through the StormAmp server/.test(html), "the row says plainly what passes through the server");
    ok(mkS({ PlaylistsApp: { lendMode: () => "nonsense" } }).lendModeNow() === "off" && mkS({ PlaylistsApp: { lendMode: () => { throw new Error("x"); } } }).lendModeNow() === "off", "an answer that isn't a choice counts as Off");
    ok(/\$\{lendSettings\(row\)\}/.test(PLAYER) && /window\.PlaylistsApp\.setLendMode\(lend\.value\);/.test(PLAYER), "it's in Settings, and saving a change calls setLendMode");
  }

  // ---------------------------------------------------------------- 6. tv.js
  console.log("The TV page:");
  const tvCode = (protocol, app, key) => {
    const body = [
      cut(TV, "var QF = [", "function shuffled(a) {", "tv.js keepQueue and its lent helpers"),
      cut(TV, "P.load = function (play, at) {", "P.toggle = ", "tv.js P.load"),
      "function streamUrl" + cut(TV, "function streamUrl", "// a track the TV can't play", "tv.js streamUrl").slice("function streamUrl".length),
      "var onError = " + cut(TV, 'audio.addEventListener("error", function () {', "function tvFailed(t) {", "tv.js's error handler").replace('audio.addEventListener("error", ', "(").replace(/\);\s*$/, ");"),
      cut(TV, "function tvFailed(t) {", '["play", "pause", "playing"]', "tv.js tvFailed"),
      cut(TV, "function remoteState() {", "function remoteWait(", "tv.js remoteState and remoteSend"),
      "var post = " + cut(TV, "function post(t, state, ms) {", "function reportNow()", "tv.js post").replace("function post", "function"),
      "return { keepQueue: keepQueue, isLent: isLent, lentSrcs: lentSrcs, lentDirectOk: lentDirectOk, onError: onError, remoteSend: remoteSend, post: post };",
    ].join("\n");
    const log = { posts: [], toasts: [], timers: [], waits: 0, fetched: [], nexts: 0 };
    // (addEventListener: the cut of the error handler also takes in the "playing" listener after it, audit 11 Dec L30)
    const audio = { attrs: {}, readyState: 0, currentTime: 0, paused: true, duration: NaN, volume: 1, pause() {}, load() {}, play() { return Promise.resolve(); },
      addEventListener() {},
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, removeAttribute(k) { delete this.attrs[k]; }, set src(v) { this.attrs.src = v; }, get src() { return this.attrs.src; } };
    const P = { queue: [], i: -1, from: "", shuffle: false, repeat: "off", fails: 0, triedMp3: false, next: () => { log.nexts++; } };
    if (protocol === "http:" && !app) app = { tvLeave() {}, lentDirect: () => true };   // ("http:" here: an app that says it may, review 5 Dec)
    const env = { P, audio, S: { me: "u1" }, SK: { key: key || "" }, W: { auth: true }, location: { protocol }, window: { PlaylistsApp: app }, APP: app || null,
      cur: () => P.queue[P.i], tvFill: () => false, renderNext: () => {}, renderTrack: () => {}, saveQueue: () => {}, reportStopped: () => {},
      toast: (m) => log.toasts.push(m), lsGet: () => null, deviceId: "tv-1", tvName: () => "Lounge TV", RC: { sentQ: null },
      api: (p, b) => { log.posts.push({ p, b: JSON.parse(JSON.stringify(b)) }); return Promise.resolve({}); },
      fetch: (u, o) => { log.fetched.push({ u, o }); return Promise.resolve({ ok: true }); },
      tvServerWait: (done) => { log.waits++; done(null); }, tvHoldSong: () => {},
      QueueFill: require(path.join(ROOT, "static", "queuefill.js")),   // (Up Next numbers in what's sent: tv.js remoteSend)
      setTimeout: (f, ms) => { log.timers.push({ f, ms }); return log.timers.length; }, clearTimeout: (n) => { if (log.timers[n - 1]) log.timers[n - 1].off = true; } };
    const names = Object.keys(env);
    return Object.assign(new Function(...names, body)(...names.map((n) => env[n])), { log, P, audio, env });
  };
  const live = (c) => c.log.timers.filter((x) => !x.off && x.ms === 8000);
  {
    const c = tvCode("https:", undefined, "KEY");
    const V = "/api/lent/" + LID(1) + "?k=KEY";
    ok(c.lentDirectOk() === false && tvCode("http:", {}).lentDirectOk() === false && tvCode("https:", { lentDirect: () => true }).lentDirectOk() === true
      && tvCode("https:", { tvLeave() {}, lentDirect: () => false }).lentDirectOk() === false, "an https TV page may not fetch from the phone; an http one may, and the Android TV app's when it says so");
    c.P.queue = [L("both")]; c.P.i = 0; c.P.load(true, 12);
    ok(c.audio.getAttribute("src") === V && c.audio.currentTime === 12 && live(c).length === 0, "a Samsung TV (https): the server's copy, with the stream key, from where it was");
    c.P.queue = [L("direct")]; c.P.i = 0; c.P.load(true);
    ok(c.audio.getAttribute("src") === null && c.P.fails === 1 && /Couldn't play/.test(c.log.toasts[0]) && c.P.triedMp3 === false, "direct only, on a TV that can't: it couldn't play, and Plex's MP3 isn't asked for");
    ok(!c.log.fetched.length, "(nothing fetched for it)");
  }
  {
    const c = tvCode("https:", { tvLeave() {}, lentDirect: () => true }, "KEY");
    c.P.queue = [L("both")]; c.P.i = 0; c.P.load(true, 0);
    ok(c.audio.getAttribute("src") === D1 && live(c).length === 1, "the Android TV app, allowed: from the phone, with 8 s to answer");
    c.audio.currentTime = 33;
    c.onError();
    ok(c.audio.getAttribute("src") === "/api/lent/" + LID(1) + "?k=KEY" && c.audio.currentTime === 33 && c.P.fails === 0 && live(c).length === 0, "an error from the phone: the server's copy, from where it had got to");
    c.onError();
    ok(c.log.waits === 1 && c.P.fails === 1, "...and an error from that: the TV's usual couldn't-play path (StormAmp asked after first)");
    const c2 = tvCode("http:"); c2.P.queue = [L("both")]; c2.P.i = 0; c2.P.load(true, 0);
    live(c2)[0].f();
    ok(c2.audio.getAttribute("src") === "/api/lent/" + LID(1), "8 s and nothing from the phone: the server's copy (no key where there's none)");
    const c3 = tvCode("http:"); c3.P.queue = [L("direct")]; c3.P.i = 0; c3.P.load(true, 0);
    c3.audio.readyState = 1; live(c3)[0].f();
    ok(c3.audio.getAttribute("src") === D1 && c3.P.fails === 0, "8 s and the phone has answered: it stays");
    const c4 = tvCode("http:"); c4.P.queue = [L("direct")]; c4.P.i = 0; c4.P.load(true, 0);
    c4.onError();
    ok(c4.P.fails === 1 && c4.log.waits === 0, "Only Directly, the phone not answering: it couldn't play");
    const c5 = tvCode("http:", undefined, "KEY"); c5.P.queue = [song(5)]; c5.P.i = 0; c5.P.load(true, 0);
    ok(c5.audio.getAttribute("src") === "/api/stream/5?k=KEY", "a library song loads as it always did");
  }
  {
    const c = tvCode("http:");
    const lent = { ...L("both"), title: "Secret Song 2", artist: "Secret Band", album: "Secret Album" };
    c.P.queue = [song(1), lent, song(3)]; c.P.i = 1; c.P.from = "Queue";
    await c.remoteSend();
    const b = c.log.posts[0].b;
    ok(same(b.state.track, { ratingKey: "lent:" + LID(1), title: "A song from your phone", artist: "", album: "", duration: 200000, local: true, lent: { id: LID(1) } })
      && same(b.queue.tracks[1], { ratingKey: "lent:" + LID(1), local: true, lent: { id: LID(1) }, title: "A song from your phone", artist: "", album: "", duration: 200000 })
      && !/Secret|192\.168/.test(JSON.stringify(c.log.posts)), "what the TV tells the server names no lent song, and has no address on the phone");
    ok(same(b.caps, ["lent", "lent-direct"]) && same(b.state.caps, ["lent", "lent-direct"]), "a TV whose app may fetch from the phone says caps: [\"lent\", \"lent-direct\"]");
    const s = tvCode("https:"); s.P.queue = [song(1)]; s.P.i = 0;
    await s.remoteSend();
    ok(same(s.log.posts[0].b.caps, ["lent"]) && same(s.log.posts[0].b.state.caps, ["lent"]) && same(s.log.posts[0].b.state.track, { ratingKey: "1", title: "Song 1", artist: "Band", album: "Album", albumKey: "900", duration: 200000 }),
      "a Samsung TV says none, and a library song's state is as it always was");
    c.keepQueue("replaced");
    const k = c.log.posts.find((x) => x.p === "/api/queues").b;
    ok(same(k.tracks.map((t) => t.ratingKey), ["1", "3"]) && k.index === 1 && k.left === 1 && k.from === "Queue" && !/Secret/.test(JSON.stringify(k)), "the TV's archived queue leaves lent songs out");
    const only = tvCode("http:"); only.P.queue = [lent]; only.P.i = 0; only.keepQueue("stopped");
    ok(!only.log.posts.length, "...and one of only lent songs isn't archived at all");
    const lib = tvCode("http:"); lib.P.queue = [song(1), song(2)]; lib.P.i = 1; lib.P.from = "Friday"; lib.keepQueue("replaced");
    ok(same(lib.log.posts[0].b, { tracks: [song(1), song(2)], index: 1, from: "Friday", why: "replaced", shuffled: false, device: "The TV" }), "a library queue is archived as it always was");
    await c.post(lent, "playing", 1000);
    ok(!c.log.fetched.length, "a lent song is never reported to Plex by the TV");
  }
  // Chrome 63 (the 2019 Samsung TVs): tests/check_vizscene.js's own scanner, on tv.js alone
  {
    const vz = read("tests/check_vizscene.js");
    const scan = new Function(cut(vz, "function bare(src) {", "// ---- a stand-in 2D canvas", "check_vizscene.js's Chrome 63 scanner") + "\nreturn { bare, chrome63 };")();
    const b = scan.bare(TV), found = scan.chrome63(b);
    let parses = true; try { new (require("vm").Script)(b.code); } catch { parses = false; }
    ok(parses && !found.length, "tv.js has nothing the 2019 TVs' Chrome 63 can't run" + (found.length ? " (" + found.join("; ") + ")" : ""));
    ok(!b.regs.some((r) => /\(\?<[=!]/.test(r)), "...and no lookbehind in a regular expression");
    ok(scan.chrome63(scan.bare("var a = b?.c;")).length === 1, "(the scanner finds ?. when it's there)");
  }

  console.log(fails ? `\n${fails} FAILED` : "\nall as they should be");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL the check itself broke: " + (e && e.stack || e)); process.exit(1); });
