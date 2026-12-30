// The TV page's fixes from the 11 Dec 2026 audit (static/tv.js, static/tvviz.js), each with the real code cut out of the
// file and run here against stand-ins: no browser, no TV, no network. Run by tests/check_tv_fixes.py.
//   L25 a failed song's delayed skip skips only that song; L27 the visualiser opened over a music video puts the video
//   away first; L28 Stop closes the visualiser; L29 Back to a list screen shows the list that was there; L30 the stream
//   key is tried again soon after a failed fetch, on coming back to the app, and once for a song that won't load;
//   L31 a queue sent from the phone keeps a Recent Queues copy only when it will replace this one.
"use strict";
const fs = require("fs");
const path = require("path");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", "static", f), "utf8").replace(/\r\n/g, "\n");
const tv = read("tv.js"), tvviz = read("tvviz.js");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this check cuts");
  return s.slice(i, j + b.length);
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
  console.log("a song that won't play: its skip, 1.2 s later, is for it only (L25)");
  {
    const failed = cut(tv, "function tvFailed(t) {", "\n}\n", "tvFailed");
    const world = () => {
      const timers = [], nexts = [], toasts = [];
      const a = { title: "A" }, b = { title: "B" };
      const P = { queue: [a, b], i: 0, triedMp3: true, fails: 0, playId: 7 };
      P.next = () => { nexts.push(P.i); P.i = (P.i + 1) % P.queue.length; P.playId++; };
      const env = { P, cur: () => P.queue[P.i], isLent: () => false, toast: (m) => toasts.push(m), setTimeout: (f) => timers.push(f), audio: {} };
      const tvFailed = run(failed, env, "tvFailed");
      return { P, a, b, timers, nexts, tvFailed };
    };
    const W = world();
    W.tvFailed(W.a);
    W.timers.forEach((f) => f());
    ok(W.nexts.length === 1 && W.P.i === 1, "nothing else happening: on to the next song");
    const X = world();
    X.tvFailed(X.a);
    X.P.next();                                           // (Next pressed, within the 1.2 s)
    X.timers.forEach((f) => f());
    ok(X.nexts.length === 1 && X.P.i === 1, "Next pressed in the meantime: the song it went to isn't skipped as well");
    const Y = world();
    Y.tvFailed(Y.a);
    Y.P.playId++;                                         // (the same song loaded again: a queue sent from the phone)
    Y.timers.forEach((f) => f());
    ok(Y.nexts.length === 0, "the same song loaded again in the meantime: not skipped");
  }

  console.log("Stop from the phone closes the visualiser (L28)");
  {
    const stop = cut(tv, "P.stop = function () {", "\n};\n", "P.stop");
    let closed = 0, open = true;
    const P = { queue: [{}], i: 0 };
    const env = {
      P, S: { screen: "np", stack: [], me: null }, window: { TvViz: { isOpen: () => open, close: () => { closed++; open = false; } } },
      keepQueue() {}, reportStopped() {}, audio: { pause() {}, removeAttribute() {}, load() {} }, back() {}, goTop() {},
      renderMini() {}, renderPlaying() {}, renderNext() {}, markPlaying() {}, remoteChanged() {}, queueKey() {}, posKey() {},
    };
    env.TvViz = env.window.TvViz;
    run(stop, env, "0");
    P.stop();
    ok(closed === 1 && !open, "the visualiser is put away");
    ok(P.queue.length === 0, "and playback stops, as before");
    P.queue = [{}]; P.stop();
    ok(closed === 1, "with no visualiser up: nothing more");
  }

  console.log("Back to a list screen shows the list that was there (L29)");
  {
    const screens = cut(tv, "function show(id, keepStack) {", "\n// Back from Home", "show, goTop and back");
    const lists = cut(tv, "function openList(l) {", '$("#listTracks").addEventListener', "openList and moreTracks")
      .replace(/\$\("#listTracks"\)\.addEventListener$/, "");
    const els = {};
    const el = (id) => els[id] = els[id] || {
      id, hidden: false, textContent: "", innerHTML: "", src: "", style: {}, scrollTop: 0,
      classList: { contains: (c) => c === "scroll" && id === "list", toggle() {}, add() {}, remove() {} },
      insertAdjacentHTML(_, h) { this.innerHTML += h; }, getAttribute: () => null,
    };
    const focused = [];
    const doc = {
      activeElement: null, body: { contains: () => true },
      querySelectorAll: (q) => (q === ".screen" ? ["home", "list", "np"].map(el) : []),
      getElementById: (id) => el(id),
      querySelector: (q) => {
        const m = /data-i="(\d+)"/.exec(q);
        return m && el("listTracks").innerHTML.indexOf('data-i="' + m[1] + '"') >= 0 ? { row: +m[1], getAttribute: (k) => (k === "data-i" ? m[1] : null) } : null;
      },
    };
    const S = { screen: null, stack: [], list: null, me: 1 };
    const env = {
      S, document: doc, $: (q) => (q === "#listTracks .more" ? null : el(q.replace(/^#/, ""))),
      renderMini() {}, loadArtists() {}, leave() {}, focusFirst() { focused.push("first"); }, focusEl: (e) => focused.push(e), visible: () => true,
      W: {}, signinTimer: 0, renderFavBtn() {}, lazy() {}, markPlaying() {}, trkArt: () => "", esc: (s) => String(s), fmt: () => "0:00",
      plural: (n, w) => n + " " + w, PAGE: 200,
    };
    Object.assign(env, run(screens + "\n" + lists, env, "{ show: show, goTop: goTop, back: back, openList: openList, moreTracks: moreTracks }"));
    const songs = (n, w) => Array.from({ length: n }, (_, i) => ({ ratingKey: w + i, title: w + " " + i, artist: "", album: "", duration: 1000 }));
    const Y = { kind: "playlist", id: "1", title: "Y", tracks: songs(450, "y") }, X = { kind: "playlist", id: "2", title: "X", tracks: songs(3, "x") };
    env.goTop("home");
    env.openList(Y);
    env.moreTracks();                                     // (Show More: 400 of Y's 450 shown)
    doc.activeElement = { getAttribute: (k) => (k === "data-i" ? "321" : null) };   // (on its 322nd song)
    env.show("np");                                       // (Now Playing)
    env.openList(X);                                      // ("Playing from X")
    ok(S.list === X && el("listTitle").textContent === "X", "\"Playing from X\": X's list");
    env.back();
    ok(S.screen === "np", "Back: Now Playing");
    focused.length = 0;
    env.back();
    ok(S.screen === "list" && S.list === Y, "Back again: the list screen, with Y (what it plays: S.list)");
    ok(el("listTitle").textContent === "Y" && el("listTracks").innerHTML.indexOf('data-rk="y0"') >= 0 && el("listTracks").innerHTML.indexOf('data-rk="x0"') < 0,
      "and Y's title and songs shown, not X's");
    ok(Y.shown === 400 && el("listTracks").innerHTML.indexOf('data-i="399"') >= 0, "as far down as it was shown (400 songs)");
    ok(focused.length === 1 && focused[0] && focused[0].row === 321, "on the song it was on");
    env.back();
    ok(S.screen === "home", "and Back once more: Home");
  }

  console.log("the stream key (L30)");
  {
    const key = cut(tv, "var SK = ", "\nfunction streamUrl(", "streamKey").replace(/\nfunction streamUrl\($/, "");
    const errs = cut(tv, 'audio.addEventListener("error", function () {', "\nfunction tvFailed(t) {", "the song error handler").replace(/\nfunction tvFailed\(t\) \{$/, "");
    const vis = cut(tv, 'document.addEventListener("visibilitychange", function () {\n  if (document.hidden) { if (!audio.paused) audio.pause(); remoteBye(); }', "\n});\n", "the visibility handler");
    let now = 1e12, answer = null, asks = 0;
    const timers = [], listeners = {}, docLs = [];
    const t = { ratingKey: "5", title: "Song" };
    const P = { queue: [t], i: 0, loads: [], failed: 0 };
    P.load = (play, at) => { P.loads.push(at); };
    const audio = {
      paused: false, currentTime: 61, src: "/api/stream/5?k=OLD",
      getAttribute: (k) => (k === "src" ? audio.src : null), pause() {},
      addEventListener: (ev, f) => { (listeners[ev] = listeners[ev] || []).push(f); },
    };
    const env = {
      W: { auth: true }, S: { me: 1 }, P, audio, cur: () => P.queue[P.i], isLent: () => false, Date: { now: () => now },
      api: (u) => { asks++; return answer ? Promise.resolve(answer()) : Promise.reject(new Error("no network")); },
      setInterval() {}, setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout() {},
      tvServerWait: (done) => done(null), tvHoldSong() {}, tvFailed: () => { P.failed++; }, lentTimer: 0, lentNext: () => false,
      document: { hidden: false, addEventListener: (ev, f) => docLs.push(f) }, remoteBye() {}, remoteStart() {}, freshPrefs() {},
    };
    env.streamKey = run(key + "\n" + errs + "\n" + vis, env, "streamKey");
    await env.streamKey();
    await flush();
    ok(asks === 1 && timers.length === 1 && timers[0].ms <= 60000, "a fetch that fails is tried again within a minute, not an hour (" + (timers[0] && timers[0].ms) + " ms)");
    answer = () => ({ key: "NEW1", exp: now / 1000 + 12 * 3600 });
    if (timers[0]) timers[0].f(); else await env.streamKey();   // (no retry: the next try as before, here at once)
    await flush(); await flush();
    ok(env.SK.key === "NEW1", "and then it has a key");
    now += 11 * 3600e3;                                   // (asleep 11 hours: an hour left on it)
    answer = () => ({ key: "NEW2", exp: now / 1000 + 12 * 3600 });
    docLs.forEach((f) => f()); await flush(); await flush();
    ok(asks === 3 && env.SK.key === "NEW2", "back in the app with under two hours left on it: a new one is asked for, and taken");
    const before = asks;
    docLs.forEach((f) => f()); await flush();
    ok(asks === before, "one with hours left: not asked for again");
    // a song that won't load: (the server's up) a new key, the same song from where it was, once
    answer = () => ({ key: "NEW3", exp: now / 1000 + 12 * 3600 });
    listeners.error.forEach((f) => f()); await flush(); await flush();
    ok(P.loads.length === 1 && P.loads[0] === 61 && P.failed === 0, "a song that won't load: a new key, and the song again from where it was (1:01)");
    // (review 11 Dec: a file broken at 2:10 played again from there, failed again, and so on for ever, each key being new)
    let n = 0;
    answer = () => ({ key: "FRESH" + ++n, exp: now / 1000 + 12 * 3600 });
    (listeners.playing || []).forEach((f) => f());        // (it played again from 1:01 before failing again)
    listeners.error.forEach((f) => f()); await flush(); await flush();
    ok(P.loads.length === 1 && P.failed === 1, "failing again after it played on: on as before (MP3, then the next song), not round and round");
    (listeners.playing || []).forEach((f) => f());
    listeners.error.forEach((f) => f()); await flush(); await flush();
    ok(P.loads.length === 1 && P.failed === 2, "and again: still only the once for this song");
    // another song (P.load's own line, from tv.js, clears it): its own one try
    const resetLine = /^ *if \(P\.keyTried && P\.keyTried !== t\) P\.keyTried = null;.*$/m.exec(tv);
    ok(!!resetLine, "P.load lets go of the try when another song loads");
    const reset = new Function("P", "t", resetLine ? resetLine[0] : "");
    const t2 = { ratingKey: "6", title: "Next" }, t3 = { ratingKey: "7", title: "After" };
    P.queue = [t2]; reset(P, t2); audio.src = "/api/stream/6?k=x";
    listeners.error.forEach((f) => f()); await flush(); await flush();
    ok(P.loads.length === 2 && P.failed === 2, "another song that won't load: a new key and once more, its own try");
    P.queue = [t3]; reset(P, t3); audio.src = "/api/stream/7?k=x";
    answer = () => ({ key: env.SK.key, exp: now / 1000 + 12 * 3600 });
    listeners.error.forEach((f) => f()); await flush(); await flush();
    ok(P.loads.length === 2 && P.failed === 3, "a key that didn't change: no point loading it again");
  }

  console.log("a queue sent from the phone keeps a Recent Queues copy only when it replaces this one (L31)");
  {
    const remote = cut(tv, "function remoteRun(cmd, arg) {", "\n}\n", "remoteRun");
    const kept = [], toasts = [];
    const P = { queue: [{ ratingKey: "1" }], i: 0, load() {} };
    const env = {
      P, keepQueue: (why) => kept.push(why), toast: (m) => toasts.push(m), saveMode() {}, openNp() {},
      plexOnly: (a) => (a || []).filter((t) => t && t.ratingKey && !t.tidal), cur: () => P.queue[P.i],
    };
    const remoteRun = run(remote, env, "remoteRun");
    remoteRun("load", { tracks: [{ ratingKey: "t1", tidal: true }], index: 0 });
    ok(kept.length === 0 && toasts.length === 1 && P.queue.length === 1 && P.queue[0].ratingKey === "1", "only Tidal songs: nothing replaced, so no copy kept");
    remoteRun("load", { tracks: [{ ratingKey: "2" }], index: 0 });
    ok(kept.length === 1 && kept[0] === "loaded" && P.queue[0].ratingKey === "2", "songs it can play: the old queue kept, then replaced");
  }

  console.log("the visualiser from the phone while a music video is up (L27)");
  {
    const openFn = cut(tvviz, "  function open() {", "\n  }\n", "tvviz.js open()");
    const order = [];
    let mvOpen = true;
    const TvMv = { isOpen: () => mvOpen, close: (resume) => { order.push("video closed" + (resume ? ", the song on" : "")); mvOpen = false; } };
    const env = {
      isOpen: false, window: { AudioContext: function () {}, TvMv }, TvMv, toast: (m) => order.push("toast " + m),
      hook: () => { order.push(mvOpen ? "hooked under the video" : "hooked"); return true; },
      startPending: false, probe: null, el: { hidden: true }, document: { body: { classList: { add() {} } } },
      performance: { now: () => 0 }, requestAnimationFrame: () => 1, clearTimeout() {}, infoTo() {}, announce() {}, told() {}, frame() {}, qual: { rest() {} },
    };
    const open = run(openFn, env, "open");
    open();
    ok(env.isOpen && order[0] === "video closed, the song on" && order[1] === "hooked", "the video is put away first (the song on from it), then the visualiser opens: " + order.join("; "));
    const env2 = Object.assign({}, env, { isOpen: false });
    mvOpen = false; order.length = 0;
    run(openFn, env2, "open")();
    ok(env2.isOpen && order.join() === "hooked", "with no video up: as before");
  }

  console.log("Shuffle Settings changed on another device count on the TV's next shuffle (17 Dec 2026)");
  {
    const fresh = cut(tv, "var prefsAt = 0, prefsGo = null, tvAccWas;", "\nsetInterval(function () { if (!document.hidden) freshPrefs(); }", "freshPrefs")
      .replace(/\nsetInterval\(function \(\) \{ if \(!document\.hidden\) freshPrefs\(\); \}$/, "");
    const shuf = cut(tv, "P.startGen = 0;", "\n// ---- the queue keeps itself filled", "startShuffled")
      .replace(/\n\/\/ ---- the queue keeps itself filled$/, "");
    const world = (answer) => {
      const used = [], toasts = [], timers = [];
      const P = { queue: [], load() {} };
      const S = { me: 1, fav: "9", shuf: { 9: { song: "fav" } } };       // (as read when the TV started)
      const env = {
        P, S, toast: (m) => toasts.push(m), keepQueue() {}, saveMode() {}, openNp() {}, renderQuick() {}, tvAccent() {}, window: {},
        tvStartQueue: (tracks, order) => used.push(order), Date,
        setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout() {},
        ShuffleRule: { order: (tracks, s) => { used.push(s ? JSON.stringify(s) : "none"); return tracks.map((_, i) => i); } },
        api: (p) => (p === "/api/prefs" ? answer() : Promise.reject(new Error("unexpected " + p))),
      };
      run(fresh + "\n" + shuf, env, "0");
      return { P, S, env, used, toasts, timers };
    };
    const tracks = [{ ratingKey: "fav" }, { ratingKey: "b" }];
    const A = world(() => Promise.resolve({ favourite: "9", shuffle: {} }));   // (the Favourite Song taken off on the phone)
    A.P.startShuffled("9", tracks, "Fav", {});
    await flush(); await flush(); await flush();
    ok(A.used[0] === "none", "the Favourite Song taken off elsewhere: not first on the TV (" + A.used[0] + ")");
    ok(A.S.shuf && !A.S.shuf[9], "and the settings kept for each time round a Repeat queue goes are the new ones");
    const B = world(() => Promise.reject(new Error("offline")));
    B.P.startShuffled("9", tracks, "Fav", {});
    await flush(); await flush(); await flush();
    ok(B.used[0] === '{"song":"fav"}', "StormAmp not answering: as last read, and it still plays");
    const C = world(() => new Promise(() => {}));                             // (no answer at all)
    C.P.startShuffled("9", tracks, "Fav", {});
    await flush();
    ok(C.used.length === 0 && C.timers.length === 1, "waits for the answer a moment");
    C.timers[0](); await flush(); await flush();
    ok(C.used[0] === '{"song":"fav"}', "no answer in time: plays as last read");
    const D = world(() => Promise.resolve({ favourite: "9", shuffle: {} }));
    D.P.startShuffled("9", tracks, "Fav", {});
    D.P.startGen++;                                                           // (something else started meanwhile: P.start, or a queue from the phone)
    await flush(); await flush(); await flush();
    ok(D.used.length === 0, "something else started while it read them: the shuffled start isn't made");
  }

  if (fails) { console.log("\n" + fails + " failed"); process.exit(1); }
  console.log("\nall passed");
})().catch((e) => { console.log("  FAIL " + (e && e.stack || e)); process.exit(1); });
