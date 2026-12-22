r"""Full screen's song info (the corner: cover, title, artist, album): Settings › Visualisers › Song Info In Full
Screen, Always Show / Show At Start Of New Song / Always Hide, and a tap always shows it for a while (How Long It
Shows). static/vizset.js vizInfoUntil + vizInfoShown; viz.js on the web, iPhone, Android and Windows apps;
tvviz.js on the TV, where OK is the tap.

Runs those, and viz.js's and tvviz.js's own song-info code (cut out of the files as they are), in node with fake
elements and a fake clock. Also checks the TV's OK no longer changes the visualiser (its arrows still do), a swipe
or long press isn't taken as a tap, an earlier build's setting falls back to Always Show, and the idle timer that
hides the buttons doesn't touch the song info. No browser, no network: it can't show what a real phone's touch does.

  python tests\check_vizinfo.py

With no node on the machine it fails, unless STORMAMP_ALLOW_NO_NODE=1 is set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(HERE, "..", "static")

JS = r"""
const fs = require("fs");
const [setSrc, vizSrc, tvSrc] = process.argv.slice(1).map((p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n"));
let fails = 0;
const ok = (c, what) => { if (!c) fails++; console.log(`  ${c ? "ok  " : "FAIL"} ${what}`); };
const cut = (src, re, what) => { const m = src.match(re); if (!m) { ok(false, what + " found"); process.exit(1); } return m[0]; };

const [until, shown] = new Function(cut(setSrc, /function vizInfoUntil\([\s\S]*?\n\}\nfunction vizInfoShown[^\n]*\n/, "vizInfoUntil") + "\nreturn [vizInfoUntil, vizInfoShown];")();
ok(/fullInfo: "always"/.test(setSrc) && /fullInfoFor: 5,/.test(setSrc), "defaults: Always Show, 5 s");
ok(/\["always", "Always Show"\], \["start", "Show At Start Of New Song"\], \["hide", "Always Hide"\]/.test(setSrc), "the three choices, by those names");
// an earlier build's "song"/"kept", or anything else: merge() falls back (it's run as it is)
{
  const merge = cut(setSrc, /if \(\["always", "start", "hide"\]\.indexOf\(c\.fullInfo\) < 0\)[\s\S]*?c\.fullInfoFor = 5;\n/, "fullInfo fallback");
  const c = { fullInfo: "kept", fullInfoFor: 99, words: "", gain: 1 };
  new Function("c", "s", merge)(c, {});
  ok(c.fullInfo === "always" && c.fullInfoFor === 5, "an unknown mode or time falls back to Always Show, 5 s");
  const d = { fullInfo: "song", fullInfoFor: 5 };   // (ada94ac saved its default "song", on screen till tapped, on every device)
  new Function("c", merge)(d);
  ok(d.fullInfo === "always", "ada94ac's saved \"song\" is Always Show, not Show At Start Of New Song");
}
const S = 5;
// Always Show: always, whatever happens
for (const ev of ["enter", "song", "tap"]) ok(shown(until(0, ev, "always", 1000, S), "always", 1e9), `always: shown after ${ev}, and ever after`);
// Show At Start Of New Song
let u = until(0, "enter", "start", 0, S);
ok(shown(u, "start", 4900) && !shown(u, "start", 5000), "song: shown for 5 s on going full screen, then not");
u = until(u, "song", "start", 60000, S);
ok(shown(u, "start", 60001) && !shown(u, "start", 65001), "song: a new song shows it for 5 s");
u = until(u, "tap", "start", 90000, S);
ok(shown(u, "start", 94000) && !shown(u, "start", 95001), "song: a tap shows it for 5 s");
ok(until(until(0, "song", "start", 0, 12), "tap", "start", 1000, 12) === 13000, "song: a tap while shown starts the while again");
// Always Hide
u = until(0, "enter", "hide", 0, S);
ok(!shown(u, "hide", 0), "hide: not shown on going full screen");
u = until(u, "song", "hide", 1000, S);
ok(!shown(u, "hide", 1000), "hide: not shown for a new song");
u = until(u, "tap", "hide", 2000, S);
ok(shown(u, "hide", 6900) && !shown(u, "hide", 7001), "hide: a tap shows it for 5 s");
ok(until(9e9, "enter", "hide", 0, S) === 0, "hide: going full screen again ends an old while");
ok(until(0, "tap", "hide", 0, 0.1) === 1000 && until(0, "tap", "hide", 0, 99) === 30000, "the while is 1 to 30 s");

// ---- a fake clock
function clock() {
  const K = { now: 0, timers: [], id: 0 };
  K.setTimeout = (fn, ms) => { const t = { fn, at: K.now + ms, id: ++K.id }; K.timers.push(t); return t.id; };
  K.clearTimeout = (id) => { K.timers = K.timers.filter((t) => t.id !== id); };
  K.run = (ms) => { const end = K.now + ms; for (;;) { const t = K.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!t) break; K.timers = K.timers.filter((x) => x !== t); K.now = t.at; t.fn(); } K.now = end; };
  K.Date = { now: () => K.now };
  return K;
}

// ---- viz.js: its own code, with fakes
function webWorld(mode) {
  const K = clock(), W = { K, cfg: { fullInfo: mode, fullInfoFor: 5 }, track: { ratingKey: "1", title: "One", artist: "A", album: "B" } };
  const cls = new Set();
  const q = () => ({ textContent: "", removeAttribute() {} });
  const parts = { ".vf-title": q(), ".vf-artist": q(), ".vf-album": q(), ".vf-art": q() };
  const full = { classList: { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); } }, querySelector: (s) => parts[s] };
  const decl = cut(vizSrc, /  let songShown = true, songUntil = 0, songTimer = 0, bare = false;[\s\S]*?\n  \}\n/, "viz.js song state");
  const toggle = 'const toggleSong = () => songTo("tap");';   // (a tap bringing it back: toggleAll, whose putting away is check_viztap.py's)
  ok(/if \(bare \|\| !seen\) \{ songTo\("tap"\); awake\(\); return; \}/.test(vizSrc), "viz.js toggleAll: the tap that brings things back is the song's tap too");
  const paint = cut(vizSrc, /  function paintSong\(\) \{[\s\S]*?\n  \}/, "viz.js paintSong");
  const enter = cut(vizSrc, /isFull = true; songKey = ""; songTo\("enter"\);/, "viz.js enterFull");
  W.api = new Function("full", "VizCfg", "vizInfoUntil", "vizInfoShown", "curTrack", "setArt", "setTimeout", "clearTimeout", "Date",
    `let songKey = "";\n${decl}\n${toggle}\n${paint}\nconst enterFull = () => { let isFull; ${enter} paintSong(); };\nreturn { toggleSong, paintSong, enterFull, songTo };`)(
    full, { c: W.cfg }, until, shown, () => W.track, () => {}, K.setTimeout, K.clearTimeout, K.Date);
  W.shown = () => !cls.has("no-song");
  W.next = (rk) => { W.track = { ratingKey: rk, title: "Song " + rk }; W.api.paintSong(); };
  return W;
}
let W = webWorld("always");
W.api.enterFull(); W.K.run(600000);
ok(W.shown(), "web always: still on screen after 10 minutes");
W.api.toggleSong(); W.K.run(60000); W.next("2");
ok(W.shown(), "web always: a tap or a new song doesn't hide it");

W = webWorld("start");
W.api.enterFull();
ok(W.shown(), "web song: shown on going full screen");
W.K.run(4900); ok(W.shown(), "web song: still shown at 4.9 s");
W.K.run(200); ok(!W.shown(), "web song: gone by 5.1 s");
W.K.run(30000); W.api.paintSong(); ok(!W.shown(), "web song: the same song doesn't bring it back");
W.next("2"); ok(W.shown(), "web song: the next song brings it back");
W.K.run(5100); ok(!W.shown(), "web song: ...for 5 s");
W.api.toggleSong(); ok(W.shown(), "web song: a tap shows it");
W.K.run(5100); ok(!W.shown(), "web song: ...for 5 s");
W.cfg.fullInfoFor = 12; W.api.toggleSong(); W.K.run(11000); ok(W.shown(), "web song: How Long It Shows is used (12 s)");
W.K.run(1100); ok(!W.shown(), "web song: ...and then it goes");
W.cfg.fullInfo = "always"; W.api.songTo(); ok(W.shown(), "web: changing to Always Show shows it straight away");
W.cfg.fullInfo = "hide"; W.api.songTo(); ok(!W.shown(), "web: changing to Always Hide hides it straight away");

W = webWorld("hide");
W.api.enterFull(); ok(!W.shown(), "web hide: not shown on going full screen");
W.next("2"); ok(!W.shown(), "web hide: not shown for a new song");
W.api.toggleSong(); ok(W.shown(), "web hide: a tap shows it");
W.K.run(2000); W.next("3"); ok(W.shown(), "web hide: a new song mid-while leaves it showing");
W.K.run(3100); ok(!W.shown(), "web hide: gone 5 s after the tap");

// what decides a tap in full screen: not after a long press, nor the click a swipe ends with
const tap = cut(vizSrc, /cv\.onclick = cvFlow\.onclick = cvWaves\.onclick = cvPipes\.onclick = cvGazer\.onclick = \(ev\) => \{[\s\S]*?\n  \};/, "viz.js canvas tap");
ok(/held\.justHeld\(\) \|\| Date\.now\(\) - swiped < 400\) return/.test(tap) && /toggleAll\(ev/.test(tap), "web: a long press or a swipe isn't a tap (check_vizswipe.py runs it)");
ok(!/idle[^\n]*no-song|no-song[^\n]*idle/.test(vizSrc), "web: the idle timer doesn't touch the song info");
ok(/clearTimeout\(idleTimer\); clearTimeout\(songTimer\);/.test(vizSrc), "web: leaving full screen stops its timer");

// ---- tvviz.js
function tvWorld(mode) {
  const K = clock(), T = { K, cfg: { fullInfo: mode, fullInfoFor: 5 }, track: { ratingKey: "1", title: "One", artist: "A", album: "B", albumKey: "9" } };
  const cls = new Set(), q = () => ({ textContent: "" });
  const song = { classList: { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); } }, hidden: false };
  const parts = { ".tvz-title": q(), ".tvz-artist": q(), ".tvz-album": q(), ".tvz-song": song };
  const el = { querySelector: (s) => parts[s] };
  const decl = cut(tvSrc, /  var infoShown = true, infoUntil = 0, infoTimer = 0;[\s\S]*?\n  \}\n/, "tvviz.js info state");
  const paint = cut(tvSrc, /  function paintSong\(\) \{[\s\S]*?\n  \}/, "tvviz.js paintSong");
  T.api = new Function("el", "songEl", "VizCfg", "vizInfoUntil", "vizInfoShown", "cur", "albumArt", "artImg", "setTimeout", "clearTimeout", "Date",
    `var songKey = null;\n${decl}\n${paint}\nreturn { infoTo, paintSong, open: () => { songKey = null; infoTo("enter"); paintSong(); } };`)(
    el, song, { c: T.cfg }, until, shown, () => T.track, () => "", { removeAttribute() {}, style: {} }, K.setTimeout, K.clearTimeout, K.Date);
  T.shown = () => !cls.has("off");
  T.next = (rk) => { T.track = { ratingKey: rk, title: "Song " + rk }; T.api.paintSong(); };
  return T;
}
let T = tvWorld("always");
T.api.open(); T.K.run(600000); T.api.infoTo("tap");
ok(T.shown(), "TV always: on screen, OK or not");
T = tvWorld("start"); T.api.open();
ok(T.shown(), "TV song: shown when it opens");
T.K.run(5100); ok(!T.shown(), "TV song: gone after 5 s");
T.next("2"); ok(T.shown(), "TV song: the next song shows it");
T = tvWorld("hide"); T.api.open();
ok(!T.shown(), "TV hide: not shown when it opens");
T.api.infoTo("tap"); ok(T.shown(), "TV hide: OK shows it");
T.K.run(5100); ok(!T.shown(), "TV hide: ...for 5 s");
const keys = cut(tvSrc, /var k = ev\.keyCode, by = [^\n]*\n[^\n]*\n/, "tvviz.js keys");
ok(!/k === 13 \|\|/.test(keys.split("\n")[0]) && /k === 39 \|\| k === 40 \? 1 : k === 37 \|\| k === 38 \? -1/.test(keys), "TV: arrows still change the visualiser, OK doesn't");
ok(/if \(k === 13\) \{[^\n]*infoTo\("tap"\)/.test(keys), "TV: OK shows the song");
ok(/cornerInfo\(!!songKey && infoShown\)/.test(tvSrc), "TV: Flow's Hide When Song Info Shows follows the corner");
ok(/clearTimeout\(infoTimer\);\n    if \(S\.screen/.test(tvSrc), "TV: closing it stops its timer");
// (2026-11-24: a top-level line using tvviz.js's own lsGet before it was set stopped the whole TV visualiser loading)
ok(tvSrc.indexOf("var infoShown") > tvSrc.indexOf("var lsGet = function") && tvSrc.indexOf("var lsGet = function") > 0, "TV: the song info's set up after tvviz.js's helpers");
process.exit(fails ? 1 : 0);
"""

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

css = open(os.path.join(STATIC, "style.css"), encoding="utf-8").read()
tvcss = open(os.path.join(STATIC, "tv.css"), encoding="utf-8").read()
bad = []
if ".viz-full.no-song .vf-song { opacity: 0; }" not in css:
    bad.append("style.css: .no-song no longer hides the corner")
if any(".idle" in ln and ".vf-song" in ln for ln in css.splitlines()):
    bad.append("style.css: the idle rule hides the song info")
if ".tvz-song.off { opacity: 0; }" not in tvcss:
    bad.append("tv.css: .off doesn't hide the corner")
for b in bad:
    print("FAIL  " + b)

r = subprocess.run([node, "-e", JS] + [os.path.join(STATIC, f) for f in ("vizset.js", "viz.js", "tvviz.js")],
                   capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)
print(r.stdout, end="")
if r.stderr:
    print(r.stderr, end="")
if bad or r.returncode:
    sys.exit(1)
print("OK  full screen's song info: Always Show, Show At Start Of New Song, Always Hide")
