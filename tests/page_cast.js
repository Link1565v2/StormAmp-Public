// Chromecast (static/cast.js), with the real code cut out of the file and run against stand-ins: a pretend
// Chromecast (the file's own useForTests hook), a fake server for the stream key, a fake clock and sessionStorage.
// Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "cast.js"), "utf8").replace(/\r\n/g, "\n");   // (whichever line endings it has)
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

const code = cut(src, "const Cast = (() => {", "\n})();\nwindow.Cast", "cast.js's Cast") + "\n})();";

function storage(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

function load({ ss = storage(), keyAnswer = () => ({ key: "K1", exp: 1e6 }) } = {}) {
  const env = { toasts: [], sent: [], keyAsks: 0, now: 1000e3, ss, news: [] };
  env.api = async (p) => { if (p !== "/api/streamkey") throw new Error("unexpected " + p); env.keyAsks++; return keyAnswer(); };
  const globals = {
    window: {}, sessionStorage: ss, api: env.api, toast: (m) => env.toasts.push(m), plural: (n, w) => `${n} ${n === 1 ? w : w + "s"}`,
    location: { origin: "https://music.example" }, Date: { now: () => env.now }, navigator: { userAgent: "node" },
    document: { hidden: false, head: { append() {} }, createElement: () => ({}) }, addEventListener() {}, setTimeout: () => 0,
    console: { warn() {} },
  };
  const names = Object.keys(globals);
  env.Cast = new Function(...names, code + "\nreturn Cast;")(...names.map((n) => globals[n]));
  // the pretend Chromecast
  env.B = {
    fail: null,
    async load(a) { env.sent.push(["load", a]); if (env.B.fail) throw env.B.fail; },
    async insert(items, before) { env.sent.push(["insert", items, before]); },
    async op(name, arg) { env.sent.push(["op", name, arg]); if (env.B.fail) throw env.B.fail; },
    refresh() { env.sent.push(["refresh"]); }, end() { env.sent.push(["end"]); }, available: () => true, routes: () => [],
  };
  env.Cast.useForTests((status) => { env.status = status; return env.B; });
  env.Cast.start(() => {}, (already) => env.news.push(already === true ? "already" : "fresh"));
  return env;
}
const tracks = (n, x = () => ({})) => Array.from({ length: n }, (_, i) => ({ ratingKey: String(1000 + i), title: "Song " + i, file: "/m/" + i + ".flac",
  duration: 200000, albumKey: "a" + i, ...x(i) }));
const lastLoad = (E) => E.sent.filter((s) => s[0] === "load").at(-1)?.[1];
// say what the Chromecast is playing: the queue entry (by its place in what this page holds) and more
const playing = (E, idx, x = {}) => {
  const ids = lastLoad(E).items.map((it) => it.id);
  E.status({ name: "Lounge", playing: true, idle: false, pos: 10, dur: 200, currentId: x.id ?? ids[idx], ...x });
};

(async () => {
  console.log("A queue sent to the Chromecast");
  {
    const E = load();
    const t = tracks(5, (i) => (i === 1 || i === 3 ? { tidal: true } : i === 4 ? { local: true } : {}));
    ok(await E.Cast.cmd("load", { tracks: t, index: 2 }), "a queue with some Tidal songs in it is taken");
    const a = lastLoad(E);
    ok(a.items.map((x) => x.rk).join() === "1000,1002", "the Tidal songs and the phone's own songs are left out");
    ok(a.start === 1 && E.toasts.includes("2 Tidal songs left out: a Chromecast can't play them"), "...it starts on the song asked for, and says how many Tidal ones were left out");
  }
  {
    const E = load();
    ok(!(await E.Cast.cmd("load", { tracks: tracks(2, () => ({ tidal: true })) })) && E.toasts.includes("Tidal songs can't play on a Chromecast"),
      "only Tidal songs: nothing sent, and it says why");
    ok(E.sent.length === 0, "...and the Chromecast isn't touched");
  }
  {
    const E = load();
    await E.Cast.cmd("load", { tracks: tracks(4, (i) => (i === 1 ? { tidal: true } : {})), index: 1, at: 50 });
    const a = lastLoad(E);
    ok(a.items[a.start].rk === "1002" && a.at === 0, "starting on a Tidal song: it starts on the next song instead, from the beginning");
  }
  {
    const E = load();
    await E.Cast.cmd("load", { tracks: tracks(60), index: 59, repeat: "all", at: 33 });
    const a = lastLoad(E);
    ok(a.items.length === 60 && a.start === 59 && a.at === 33, "60 songs or fewer: the whole queue goes in at once, at the place asked");
    ok(a.repeat === "all", "...so Repeat All is the Chromecast's own");
  }
  {
    const E = load();
    await E.Cast.cmd("load", { tracks: tracks(100), index: 50, repeat: "all" });
    const a = lastLoad(E);
    ok(a.items.length === 30 && a.items[0].rk === "1045" && a.start === 5, "a long queue: just the 5 before and 25 from the one playing");
    ok(a.repeat === "off", "...and Repeat All is left to this page (the Chromecast hasn't the whole queue to go round)");
    await E.Cast.cmd("load", { tracks: tracks(100), index: 2, repeat: "one" });
    const b = lastLoad(E);
    ok(b.items[0].rk === "1000" && b.start === 2 && b.repeat === "one", "near the start: from the first song; Repeat One is passed on as it is");
  }

  console.log("What each song is given as");
  {
    const E = load();
    await E.Cast.cmd("load", { tracks: [{ ratingKey: "5/6", title: "T", file: "x.M4A", duration: 61500, albumKey: "a&b" }, { ratingKey: "7", file: "y.alac" }, { ratingKey: "8", file: "" }] });
    const [x, y, z] = lastLoad(E).items;
    ok(x.url === "https://music.example/api/stream/5%2F6?whole=1&k=K1", "its address: StormAmp's own, with the stream key (a Chromecast has no sign-in)");
    ok(x.image === "https://music.example/api/thumb?a=a%26b&s=480&k=K1", "its cover too, with the key");
    ok(x.type === "audio/mp4" && y.type === "audio/mpeg" && z.type === "audio/mpeg", "the kind of file from its ending (any case); one it can't play is sent as MP3 (the server converts it)");
    ok(x.duration === 61.5 && y.title === "" && y.image === "", "its length in seconds; a song with no title or cover gets empty ones, not undefined");
  }

  console.log("The stream key");
  {
    let n = 0;
    const E = load({ keyAnswer: () => ({ key: "K" + ++n, exp: E.now / 1000 + 3 * 3600 }) });
    await E.Cast.cmd("load", { tracks: tracks(3) });
    E.now += 30 * 60e3;
    await E.Cast.cmd("load", { tracks: tracks(3) });
    ok(E.keyAsks === 1, "a key with hours left is used again, not asked for each time");
    E.now += 40 * 60e3;                                         // (under 2 hours left now)
    await E.Cast.cmd("load", { tracks: tracks(3) });
    ok(E.keyAsks === 2 && lastLoad(E).items[0].url.endsWith("&k=K2"), "under two hours left: a new key is asked for");
  }
  {
    const E = load({ keyAnswer: () => { throw new Error("signed out"); } });
    await E.Cast.cmd("load", { tracks: tracks(2) });
    ok(lastLoad(E).items[0].url.endsWith("?whole=1"), "no key to be had: the songs still go, with no empty key on the end");
  }

  console.log("Giving it the next songs as it goes");
  {
    const E = load();
    await E.Cast.cmd("load", { tracks: tracks(100), index: 0 });
    playing(E, 10);                                            // (it has songs 0-24; 14 more to go)
    ok(!E.sent.some((s) => s[0] === "insert"), "plenty left of what it has: nothing more sent yet");
    playing(E, 20);                                            // (4 left)
    await new Promise((r) => setImmediate(r));
    const ins = E.sent.find((s) => s[0] === "insert");
    ok(ins && ins[1].length === 25 && ins[1][0].rk === "1025" && ins[2] === null, "near the end of what it has: the next 25 go on the end");
    playing(E, 21);
    await new Promise((r) => setImmediate(r));
    ok(E.sent.filter((s) => s[0] === "insert").length === 1, "...once, not again for the next song");
  }
  {
    const E = load();
    await E.Cast.cmd("load", { tracks: tracks(100), index: 99, repeat: "all" });
    playing(E, 5);                                              // (the last song)
    await new Promise((r) => setImmediate(r));
    const ins = E.sent.find((s) => s[0] === "insert");
    ok(ins && ins[1][0].rk === "1000", "Repeat All on a long queue: at the end, it goes round again from the first song");
    const F = load();
    await F.Cast.cmd("load", { tracks: tracks(100), index: 99 });
    playing(F, 5);
    await new Promise((r) => setImmediate(r));
    ok(!F.sent.some((s) => s[0] === "insert"), "no repeat: nothing after the last song");
    const G = load();
    await G.Cast.cmd("load", { tracks: tracks(100), index: 0 });
    playing(G, 22, { idle: true, playing: false });
    await new Promise((r) => setImmediate(r));
    ok(!G.sent.some((s) => s[0] === "insert"), "stopped (idle) there: nothing more sent");
  }

  console.log("Where it's up to");
  {
    const E = load();
    await E.Cast.cmd("load", { tracks: tracks(3) });
    playing(E, 1, { pos: 20, dur: 200 });
    E.now += 4000;
    let i = E.Cast.info();
    ok(i.track.title === "Song 1" && i.pos === 24 && !i.stale && i.index === 1 && i.count === 3, "playing: the position runs on between its reports");
    E.now += 60000;
    i = E.Cast.info();
    ok(i.pos === 35 && i.stale, "nothing heard for a while: the position stops 15 s on, and it's marked out of touch");
    playing(E, 1, { pos: 195, dur: 200 });
    E.now += 10000;
    ok(E.Cast.info().pos === 200, "never past the end of the song");
    playing(E, 1, { pos: 50, playing: false });
    E.now += 10000;
    ok(E.Cast.info().pos === 50 && E.Cast.info().playing === false, "paused: the position stays put");
  }

  console.log("The buttons");
  {
    const E = load();
    await E.Cast.cmd("load", { tracks: tracks(100), index: 0 });
    playing(E, 0, { pos: 10 });
    await E.Cast.cmd("prev");
    playing(E, 0, { pos: 2 });
    await E.Cast.cmd("prev");
    const ops = E.sent.filter((s) => s[0] === "op").map((s) => s.slice(1).filter((x) => x !== undefined).join(":"));
    ok(ops[0] === "seek:0" && ops[1] === "prev", "Previous: back to the start of the song if it's over 3 s in, otherwise the song before");
    E.sent.length = 0;
    await E.Cast.cmd("volume", 3); await E.Cast.cmd("volume", -1); await E.Cast.cmd("volume", "loud");
    await E.Cast.cmd("seek", "x"); await E.Cast.cmd("repeat", "sometimes");
    ok(E.sent.map((s) => s.slice(1).join(":")).join() === "volume:1,volume:0", "volume held between 0 and 1; nonsense volume, seek or repeat sent nowhere");
    E.sent.length = 0;
    await E.Cast.cmd("repeat", "all");
    ok(E.sent[0].join(":") === "op:repeat:off", "Repeat All on a long queue: the Chromecast is told off (the page goes round itself)");
    E.B.fail = Object.assign(new Error("x"), { description: "session gone" });
    E.sent.length = 0;
    ok((await E.Cast.cmd("pause")) === false && E.toasts.at(-1) === "The Chromecast didn't take that: session gone" && E.sent.some((s) => s[0] === "refresh"),
      "the Chromecast refuses: it says so, and asks it what it's doing");
  }
  {
    const E = load();
    ok((await E.Cast.cmd("play")) === false, "not casting: the buttons do nothing (and say they didn't)");
  }

  console.log("Adding songs while it plays");
  {
    const E = load();
    await E.Cast.cmd("load", { tracks: tracks(3) });
    const ids = lastLoad(E).items.map((x) => x.id);
    E.status({ name: "L", playing: true, idle: false, pos: 1, dur: 200, currentId: ids[0], items: ids.map((id, n) => ({ id, itemId: 500 + n, title: "Song " + n })) });
    await E.Cast.cmd("add", { tracks: [{ ratingKey: "9", title: "Next" }, { ratingKey: "10", tidal: true }], next: true });
    const ins = E.sent.find((s) => s[0] === "insert");
    ok(ins && ins[1].length === 1 && ins[1][0].rk === "9" && ins[2] === 501, "Play Next: put in straight after the one playing (before the next), Tidal left out");
    ok(E.Cast.take().tracks.map((t) => t.ratingKey).join() === "1000,9,1001,1002", "...and the page's own queue has it there too");
    E.sent.length = 0;
    await E.Cast.cmd("add", { tracks: [{ ratingKey: "11", title: "Last" }] });
    ok(E.sent[0]?.[0] === "insert" && E.sent[0][2] === null && E.Cast.take().tracks.at(-1).ratingKey === "11", "Add to the end: on the end of the queue there and here");
  }
  {
    const E = load();
    await E.Cast.cmd("load", { tracks: tracks(100) });
    playing(E, 0);
    E.sent.length = 0;
    await E.Cast.cmd("add", { tracks: [{ ratingKey: "12", title: "End" }] });
    ok(!E.sent.length && E.Cast.take().tracks.length === 101, "Add to the end of a long queue: kept here, given to it when it gets there");
  }

  console.log("Shuffle");
  {
    const E = load();
    await E.Cast.cmd("load", { tracks: tracks(20), index: 7 });
    playing(E, 7);
    await E.Cast.cmd("shuffle", true);
    const sh = E.Cast.take();
    ok(sh.tracks[0].ratingKey === "1007" && sh.index === 0 && sh.shuffled, "shuffled: the song playing stays playing, first in the new order");
    ok(sh.tracks.map((t) => t.ratingKey).sort().join() === tracks(20).map((t) => t.ratingKey).sort().join(), "...with every other song still there, once");
    playing(E, 0, { id: lastLoad(E).items[0].id });
    await E.Cast.cmd("shuffle", false);
    const un = E.Cast.take();
    ok(un.tracks.map((t) => t.ratingKey).join() === tracks(20).map((t) => t.ratingKey).join() && un.index === 7, "shuffle off: the order as it was, still on the same song");
  }

  console.log("Starting, stopping and coming back");
  {
    const ss = storage();
    const E = load({ ss });
    await E.Cast.cmd("load", { tracks: tracks(3), from: "Road Trip" });
    playing(E, 1);
    const kept = JSON.parse(ss.getItem("ppe.cast"));
    ok(kept.full.length === 3 && kept.from === "Road Trip", "the queue is kept for this tab (so a reload still knows it)");
    const R = load({ ss });
    R.status({ name: "L", playing: true, idle: false, pos: 5, dur: 200, currentId: kept.full[1].id });
    ok(R.Cast.take()?.index === 1 && R.Cast.take().from === "Road Trip", "reloaded while it plays: picks up the same queue, on the same song");
    ok(R.news.join() === "already", "...and takes it up as the player being controlled (nothing moved)");
    E.status(null, false);
    ok(JSON.parse(ss.getItem("ppe.cast")).full.length === 3, "out of touch for a moment: the queue is kept");
    E.status(null);
    ok(JSON.parse(ss.getItem("ppe.cast")).full.length === 0 && !E.Cast.connected(), "casting really stopped: the queue goes");
  }
  {
    const E = load();
    E.status({ name: "L", playing: true, idle: false, pos: 5, dur: 200, currentId: 3,
      items: [{ id: 2, itemId: 1, rk: "50", title: "Before", secs: 100 }, { id: 3, itemId: 2, rk: "51", title: "Now", secs: 120 }, { id: 4, itemId: 3, title: "" }] });
    const t = E.Cast.take();
    ok(t && t.tracks.map((x) => x.title).join() === "Before,Now" && t.index === 1 && t.tracks[1].duration === 120000,
      "a page with no queue, the Chromecast playing: the queue taken from what it holds (empty ones skipped)");
  }
  {
    const E = load();
    E.status(null);
    E.status({ name: "L", playing: false, idle: true });
    ok(E.news.join() === "fresh", "casting started from elsewhere (the phone's panel, Chrome's menu): the page is told, to send what's playing");
  }

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
