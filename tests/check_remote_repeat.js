// Repeat sent with a queue to a controlled player (audit 18 Dec 2026, Medium 8): the ★ Favourite / a playlist's Shuffle
// while controlling a TV said "shuffled and repeating" but the TV never read `repeat` from the "load" command.
// The real code cut out of static/tv.js (remoteRun) and static/remote.js (shuffledThere, bookThere), run against
// stand-ins: no browser, no TV, no network. Run by tests/check_remote_repeat.py.
"use strict";
const fs = require("fs");
const path = require("path");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", "static", f), "utf8").replace(/\r\n/g, "\n");
const tv = read("tv.js"), remote = read("remote.js");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this check cuts");
  return s.slice(i, j);
};
// the cut code runs with every name it uses looked up in env first (then node's own), and set there
function run(code, env, ret) {
  const proxy = new Proxy(env, {
    has: () => true,
    get: (o, k) => (k === Symbol.unscopables ? undefined : k in o ? o[k] : globalThis[k]),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  return new Function("__env", "with (__env) {\n" + code + "\nreturn " + ret + ";\n}")(proxy);
}
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const flush = () => new Promise((r) => setTimeout(r, 0));

(async () => {
  console.log("the TV: a queue sent with Repeat sets Repeat");
  {
    const code = cut(tv, "function remoteRun(cmd, arg) {", "\n}\n", "tv.js remoteRun") + "\n}\n";
    const world = (repeat) => {
      const saved = [];
      const P = { queue: [{ ratingKey: "1" }], i: 0, repeat: repeat, shuffle: false, startGen: 0 };
      P.load = () => { P.repeatAtLoad = P.repeat; };       // (P.load fills the queue by Repeat: it must be set by then)
      const env = {
        P, S: { screen: "np" }, keepQueue() {}, toast() {}, openNp() {}, renderModes() {}, renderNext() {}, saveQueue() {},
        saveMode: () => saved.push({ shuffle: P.shuffle, repeat: P.repeat }), tvFill: () => false,
        plexOnly: (a) => (a || []).filter((t) => t && t.ratingKey && !t.tidal), cur: () => P.queue[P.i],
        window: {}, remoteVizAt: 0,
      };
      return { P, saved, remoteRun: run(code, env, "remoteRun") };
    };
    const q = { tracks: [{ ratingKey: "2" }, { ratingKey: "3" }], index: 0, shuffled: true, at: 0, play: true };
    let W = world("off");
    W.remoteRun("load", Object.assign({ repeat: "all" }, q));
    ok(W.P.repeat === "all" && W.P.shuffle === true, "Repeat off on the TV, the Favourite sent (shuffled, repeat all): Repeat all there now");
    ok(W.P.repeatAtLoad === "all", "...set before the queue is loaded (it fills round again by it)");
    ok(W.saved.length && W.saved[W.saved.length - 1].repeat === "all", "...and kept, as the TV's own Repeat button keeps it");
    W = world("one");
    W.remoteRun("load", Object.assign({ repeat: "off" }, q));
    ok(W.P.repeat === "off", "a book sent (repeat off) to a TV on Repeat one: off");
    W = world("all");
    W.remoteRun("load", q);
    ok(W.P.repeat === "all", "a queue sent with no Repeat (a playlist's Play): the TV's Repeat stays as it was");
    W = world("one");
    W.remoteRun("load", Object.assign({ repeat: "sometimes" }, q));
    ok(W.P.repeat === "one", "a Repeat that isn't off, all or one: left as it was");
    W = world("off");
    W.remoteRun("repeat", "all");
    ok(W.P.repeat === "all", "the separate Repeat command still sets it");
    W.remoteRun("repeat", "all");
    ok(W.P.repeat === "all", "...and sent twice it stays (set outright, never toggled)");
    // (the TV's old browser: none of the newer syntax in the handler)
    ok(!/\?\.|\?\?|=>|\blet\b|\bconst\b|`/.test(code.replace(/\/\/.*$/gm, "")), "remoteRun keeps to what the 2019 Samsung's browser knows");
  }

  console.log("the controller: the Repeat command follows the queue, so players that don't read it from the queue get it");
  {
    const code = cut(remote, "  function playThere(tracks, i, from) {", "  const pq0 = Player.playQueue", "remote.js playThere to bookThere");
    const world = (targetId, loadOk) => {
      const sent = [], toasts = [];
      const R = { target: targetId };
      const env = {
        R, S: { mode: { shuffle: false, repeat: "off" } }, Player: {},
        send: (cmd, arg, quiet) => { sent.push({ cmd, arg, quiet, toastsThen: toasts.length }); return Promise.resolve(cmd === "load" ? loadOk : true); },
        toast: (m) => toasts.push(m), where: () => "Lounge TV", target: () => ({ id: targetId, name: "Lounge TV" }),
        window_: (q, i) => ({ tracks: q, index: i }),
      };
      const f = run(code, env, "{ shuffledThere, bookThere, playThere }");
      return Object.assign({ sent, toasts, env }, f);
    };
    const tracks = [{ ratingKey: "a" }, { ratingKey: "b" }];
    let W = world("tv1", true);
    W.shuffledThere(tracks, [1, 0], "Fav", { repeat: "all" });
    await flush(); await flush();
    ok(W.sent.length === 2 && W.sent[0].cmd === "load" && W.sent[0].arg.repeat === "all", "the Favourite: the queue goes with repeat all in it (" + W.sent.map((s) => s.cmd).join(", ") + ")");
    ok(W.sent[1] && W.sent[1].cmd === "repeat" && W.sent[1].arg === "all", "...then the Repeat command, all: after the queue, not before");
    ok(W.toasts.length === 1 && /shuffled and repeating$/.test(W.toasts[0]), "...and one toast: " + W.toasts[0]);
    ok(W.env.S.mode.repeat === "off", "...this player's own Repeat isn't touched by it");
    W = world("tv1", true);
    W.shuffledThere(tracks, [1, 0], "A playlist", {});
    await flush(); await flush();
    ok(W.sent.length === 1 && !("repeat" in W.sent[0].arg), "a playlist's Shuffle (no Repeat asked): the queue only, the other player's Repeat left alone");
    ok(W.toasts.length === 1 && /shuffled$/.test(W.toasts[0]), "...toast: " + W.toasts[0]);
    W = world("tv1", false);
    W.shuffledThere(tracks, [1, 0], "Fav", { repeat: "all" });
    await flush(); await flush();
    ok(W.sent.length === 1 && W.toasts.length === 0, "the queue didn't get there: no Repeat sent after it, no toast");
    W = world("cast", true);
    W.shuffledThere(tracks, [1, 0], "Fav", { repeat: "all" });
    await flush(); await flush();
    ok(W.sent.length === 1 && W.sent[0].arg.repeat === "all" && W.toasts.length === 1, "a Chromecast (it reads Repeat from the queue itself, cast.js): the queue only");
    W = world("tv1", true);
    W.bookThere(tracks, 0, 12, "A book");
    await flush(); await flush();
    ok(W.sent.length === 2 && W.sent[0].arg.repeat === "off" && W.sent[1].cmd === "repeat" && W.sent[1].arg === "off", "a book: the queue with repeat off, then Repeat off");
    ok(W.toasts.length === 1, "...one toast");
  }

  console.log("this web player, controlled: Repeat with the queue and the command after it come to the same thing");
  {
    const code = cut(remote, "  function run(cmd, arg) {", "  // A queue from elsewhere", "remote.js run");
    const sets = [];
    const S = { mode: { repeat: "off" }, pl: { queue: [] } };
    // (as player.js setRepeat: outright, nothing done when it's already that)
    const Player = { curTrack: () => null, setRepeat: (v) => { if (S.mode.repeat === v) return; S.mode.repeat = v; sets.push(v); }, renderNav() {} };
    const runCmd = run(code, { S, Player, loadHere: (a) => { if (["off", "all", "one"].includes(a.repeat)) Player.setRepeat(a.repeat); } }, "run");
    runCmd("load", { repeat: "all" });
    runCmd("repeat", "all");
    ok(S.mode.repeat === "all" && sets.length === 1, "repeat all with the queue, then the command: Repeat all, changed once (not toggled on to Repeat one)");
    ok(/case "repeat": if \(\["off", "all", "one"\]\.includes\(arg\)\) \{ Player\.setRepeat\(arg\)/.test(code), "the Repeat command sets what it's told (Player.setRepeat), it doesn't step on");
  }

  if (fails) { console.log("\n" + fails + " failed"); process.exit(1); }
  console.log("\nall passed");
})().catch((e) => { console.log("  FAIL " + (e && e.stack || e)); process.exit(1); });
