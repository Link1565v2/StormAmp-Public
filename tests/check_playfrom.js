// Play From… (static/playfrom.js, 2026-11-20): which playlists a song's ⋮ › Play From… offers, and that
// picking one queues that playlist from the song with the songs after it in the playlist's order.
//
// playfrom.js runs here as it is, with the real pvPlayFrom and pvRows cut out of static/app.js and the real
// playQueue, shuffleAround and shuffled out of static/player.js, so "as a tap on the song's row" is what's
// tested, not a copy of it. The server and the page around them are stand-ins. Run by tests/check_playfrom.py.
"use strict";
const fs = require("fs");
const path = require("path");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", "static", f), "utf8").replace(/\r\n/g, "\n");
const appSrc = read("app.js"), playerSrc = read("player.js"), pfSrc = read("playfrom.js");
// a top-level function, as written in its file (it ends at the first "}" alone on a line after it)
function cut(src, name) {
  const at = src.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
  if (at < 0) throw new Error(`${name} isn't in its file any more`);
  return src.slice(at, src.indexOf("\n}\n", at) + 2);
}
const lineOf = (src, start) => {
  const at = src.search(new RegExp("^" + start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "m"));
  if (at < 0) throw new Error(`"${start}" isn't in its file any more`);
  return src.slice(at, src.indexOf("\n", at));
};
const real = [cut(appSrc, "pvRows"), cut(appSrc, "pvPlayFrom"), cut(playerSrc, "playQueue"), cut(playerSrc, "startQueue"),
  lineOf(playerSrc, "const fillsHere = "),
  lineOf(playerSrc, "const shuffled = "), lineOf(playerSrc, "function shuffleAround(")].join("\n");

let fails = 0;
const ok = (cond, what, extra = "") => { if (!cond) fails++; console.log(`  ${cond ? "ok  " : "FAIL"} ${what}${cond || !extra ? "" : "  " + extra}`); };

// ---- the world it runs in
const song = (rk, title, extra = {}) => ({ ratingKey: rk, title, artist: "Artist", ...extra });
const PL = {     // Plex playlists, as /api/playlists/<id> has them
  "10": { title: "Road Trip", tracks: [song("1", "One"), song("2", "Two"), song("5", "Five"), song("3", "Three"), song("4", "Four"), song("5", "Five"), song("6", "Six")] },
  "12": { title: "Gym", tracks: [song("5", "Five"), song("7", "Seven")] },
};
function world() {
  const log = [];
  const S = { offline: false, app: "play", mode: { shuffle: false }, pl: { queue: [], i: 0 }, pv: null,
    playlists: [{ id: "10", title: "Road Trip" }, { id: "12", title: "Gym" }, { id: "14", title: "Chill" }] };
  const env = {
    S, log,
    isTidal: (t) => !!t?.tidal, isBook: (t) => !!t?.book, toast: (m) => log.push(["toast", m]),
    esc: (s) => String(s), plural: (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`, lmWords: (s) => s,
    api: async () => { throw new Error("not in this test"); }, dialog: async () => null,
    $: () => ({ value: "", click() {}, close() {} }),
    confirmLeave: async () => true, closeNowPlaying: () => log.push(["closeNowPlaying"]),
    npPutAway: async () => log.push(["closeNowPlaying"]),
    setApp: async (m) => { S.app = m; },
    openView: async (pid) => {
      const p = PL[pid];
      S.pv = { pid: String(pid), kind: "playlist", title: p.title, tracks: p.tracks, sort: "", desc: false };
      S.pv.rows = p.tracks.map((t, i) => ({ t, n: i + 1 }));          // (as renderPv leaves them, nothing found)
    },
    pvPlayable: () => true, pvSong: (t) => t, SVC: {},
    setShuffle: (on) => { S.mode.shuffle = !!on; },
    keepQueue: () => {}, loadCurrent: () => log.push(["loadCurrent"]),
    playPlaylistShuffled: () => log.push(["playPlaylistShuffled"]), pvShufId: () => null,
    window: {}, mvOnly: () => false, mvHas: () => true, mvOnlyPlayed: () => {},          // (Only Songs With Videos, 30 Dec: off)
    // (the queue keeps itself filled, queuefill.js: the real rule; the refill after it isn't this test's)
    QueueFill: require("../static/queuefill.js"), TF: require("../static/textfold.js"), PS: { queueMax: 500, queuePrev: 50 }, refill: () => false,
    // (startQueue marks a queue started with the device's own songs: check_low_queue's)
    // (audit 18 Dec: and isMine, since lent songs (5 Dec): a file on this device and not one lent to it, as player.js has it)
    isLocal: (t) => !!t?.local, isMine: (t) => !!t?.local && !(t.lent && typeof t.lent.id === "string" && t.lent.id), markFrom: () => {},
  };
  const names = Object.keys(env);
  const made = new Function(...names, `${real}\nlet tidalFails = 0;\n${pfSrc}\nreturn PlayFrom;`)(...names.map((n) => env[n]));
  return { PF: made, S, log, env };
}

console.log("which playlists are offered");
{
  const { PF } = world();
  const t = song("5", "Five");
  const phone = [
    { id: "lpl_1", name: "Walk", items: [{ n: 0, why: "missing" }, { n: 1, kind: "phone", track: song("lcl_9", "Phone Song", { local: true }) }, { n: 2, kind: "plex", track: song("5", "Five") }] },
    { id: "lpl_2", name: "Bus", items: [{ n: 0, kind: "plex", track: song("1", "One") }] },
  ];
  const got = PF.offered(t, { "10": 2, "12": 1, "14": 0 }, { "10": "Road Trip", "12": "Gym", "14": "Chill" }, phone);
  ok(JSON.stringify(got.map((p) => [p.kind, p.id, p.name])) === JSON.stringify([["plex", "12", "Gym"], ["plex", "10", "Road Trip"], ["phone", "lpl_1", "Walk"]]),
    "a Plex song: the Plex playlists that have it (by name), then the phone's, none it isn't in", JSON.stringify(got));
  const walk = got.find((p) => p.id === "lpl_1");
  ok(walk.i === 1 && walk.list.length === 2, "in a mixed phone playlist it starts at its place among the songs that can play (an unplayable entry left out)", JSON.stringify(walk));
  const named = PF.offered(t, { "12": 1 }, undefined, []);
  ok(named[0]?.name === "Gym", "no names from the server: the playlist list's name");

  const mine = song("lcl_9", "Phone Song", { local: true });
  const got2 = PF.offered(mine, null, null, phone);
  ok(got2.length === 1 && got2[0].id === "lpl_1" && got2[0].i === 0, "a phone song: only the phone playlist it's in", JSON.stringify(got2));
  ok(PF.offered(song("8", "Nowhere"), { "10": 0, "12": 0 }, {}, phone).length === 0, "a song in no playlist: nothing offered");
}

console.log("which songs' menus have it");
{
  const { PF, S, env } = world();
  ok(!!PF.menuItem(song("5", "Five")) && PF.menuItem(song("5", "Five"))[0] === "Play From…", "a library song: “Play From…”");
  ok(!PF.menuItem(song("5", "Five", { tidal: true })), "a Tidal song: not offered");
  ok(!PF.menuItem(song("abs-1", "Chapter", { book: "b1" })), "an audiobook: not offered");
  ok(!PF.menuItem(song("lcl_9", "Phone Song", { local: true })), "a phone song where the device keeps no playlists: not offered");
  S.offline = true;
  ok(!PF.menuItem(song("5", "Five")), "offline, no phone playlists: not offered");
  env.window.lmMineAll = async () => [];
  ok(!!PF.menuItem(song("5", "Five")) && !!PF.menuItem(song("lcl_9", "Phone Song", { local: true })), "offline with phone playlists: offered (they're on the device)");
}

(async () => {
  console.log("picking a Plex playlist (In Order)");
  {
    const { PF, S } = world();
    S.mode.shuffle = true;                              // (on before: In Order turns it off)
    await PF.playPlex("10", song("5", "Five"), false);
    const keys = S.pl.queue.map((t) => t.ratingKey).join(",");
    ok(keys === "1,2,5,3,4,5,6" && S.pl.i === 2, "the whole playlist queued, starting at the song's first place, the rest in order", `${keys} i=${S.pl.i}`);
    ok(S.mode.shuffle === false && S.pl.from === "Road Trip", "shuffle off, and the queue says where it's from");
  }
  console.log("picking a Plex playlist (Shuffle the Rest)");
  {
    const { PF, S } = world();
    await PF.playPlex("10", song("5", "Five"), true);
    const q = S.pl.queue.map((t) => t.ratingKey);
    ok(S.mode.shuffle && S.pl.i === 0 && q[0] === "5", "the song first", q.join(","));
    ok(q.slice(1).sort().join(",") === "1,2,3,4,5,6", "then every other song of the playlist, once", q.join(","));
    ok(S.pl.orig.map((t) => t.ratingKey).join(",") === "1,2,5,3,4,5,6", "turning shuffle off goes back to the playlist's order");
  }
  console.log("a song taken out meanwhile");
  {
    const { PF, S, log } = world();
    await PF.playPlex("12", song("1", "One"), false);
    ok(!S.pl.queue.length && log.some((l) => l[0] === "toast" && /isn't in “Gym” any more/.test(l[1])), "nothing played; it says so");
  }
  console.log("picking a phone playlist");
  {
    const { PF, env } = world();
    const calls = [];
    env.window.lmPlayFrom = (...a) => calls.push(a);
    PF.playPhone({ id: "lpl_1", name: "Walk", list: [song("lcl_9", "x"), song("5", "Five")], i: 1 }, false);
    ok(calls.length === 1 && calls[0][0] === "lpl_1" && calls[0][3] === 1 && calls[0][4] === false, "handed to the phone's own player (local.js), from the song's place", JSON.stringify(calls));
  }
  console.log(fails ? `\n${fails} FAILED` : "\nall passed");
  process.exit(fails ? 1 : 0);
})();
