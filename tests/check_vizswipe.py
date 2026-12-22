r"""Full screen's swipes (static/viz.js, the web player: the iPhone web app, the Android app's WebView and the
Windows app): a swipe down leaves full screen, back to the screen it was opened over (usually Now Playing); a swipe
left or right still changes the song; a tap still puts everything over the picture away or back (check_viztap.py); a long press still opens the
visualiser's settings and nothing else.

What counts: once a finger has gone more than 10 px down, mostly downward, the picture follows it down (vizDragStarts);
let go, it closes if it's gone more than 80 px and isn't being flicked back up, or on a quick flick down of more than
30 px, else it springs back (vizDragShuts). Across (vizSwipe): more than 50 px and at least 1.5 times as far across as
up or down. Anything else (a tap, a small slip, up, a slant) is nothing.

Runs viz.js's own vizSwipe, full-screen pointer handlers and canvas tap (cut out of the file as it is) in node, with
fake elements and a fake clock, feeding them the events a finger or a mouse sends. Also checks the full-screen layer
isn't inside Now Playing (so its swipe-down-to-minimise can't see the same touch) and stays touch-action: none.
No browser: it can't show what a real phone's touch does.

  python tests\check_vizswipe.py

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
const src = fs.readFileSync(process.argv[1], "utf8").replace(/\r\n/g, "\n");
let fails = 0;
const ok = (c, what) => { if (!c) fails++; console.log(`  ${c ? "ok  " : "FAIL"} ${what}`); };
const cut = (re, what) => { const m = src.match(re); if (!m) { ok(false, what + " found"); process.exit(1); } return m[0]; };

const vizSwipe = new Function(cut(/function vizSwipe\([\s\S]*?\n\}\n/, "vizSwipe") + "\nreturn vizSwipe;")();
const cases = [
  [0, 0, "", "a tap"], [6, 8, "", "a small slip"], [0, 81, "down", "81 px straight down"], [0, 80, "", "80 px down: not quite"],
  [40, 120, "down", "down with a little sideways"], [90, 120, "", "a slant (down 120, across 90)"], [0, -200, "", "up"],
  [-120, 10, "across", "left"], [120, -10, "across", "right"], [60, 85, "", "slanted both ways"],
];
for (const [dx, dy, want, what] of cases) ok(vizSwipe(dx, dy) === want, `${what}: ${want || "nothing"}`);

const vizDragStarts = new Function(cut(/function vizDragStarts\([^\n]*\n/, "vizDragStarts") + "\nreturn vizDragStarts;")();
const vizDragShuts = new Function(cut(/function vizDragShuts\([^\n]*\n/, "vizDragShuts") + "\nreturn vizDragShuts;")();
ok(!vizDragStarts(0, 10) && vizDragStarts(0, 11) && vizDragStarts(5, 20) && !vizDragStarts(20, 20) && !vizDragStarts(0, -30), "the picture follows only once it's gone over 10 px, mostly down");
ok(vizDragShuts(81, 0) && !vizDragShuts(80, 0) && !vizDragShuts(200, -0.4) && vizDragShuts(31, 0.6) && !vizDragShuts(30, 0.6) && !vizDragShuts(60, 0.2),
   "let go: closes past 80 px (not while flicked back up) or on a flick down past 30 px, else springs back");

const pointers = cut(/  let down = null, shutting = 0;\n[\s\S]*?full\.addEventListener\("pointerleave"[^\n]*\n/, "viz.js full-screen pointer handlers");
const tap = cut(/  cv\.onclick = cvFlow\.onclick = cvWaves\.onclick = cvPipes\.onclick = cvGazer\.onclick = \((?:ev)?\) => \{[\s\S]*?\n  \};/, "viz.js canvas tap");
// (audit 18 Dec: it wanted the call to end at label; since 11 Dec (b60aec9) the words and names layers go in too. What
// matters: every canvas (Pipes' among them) and the label are among what goes into the inner layer)
const inFull = (/\n    vin\.prepend\(([^)\n]*)\);/.exec(src) || ["", ""])[1].split(",").map((x) => x.trim());
ok(/const vin = full\.querySelector\("\.vf-in"\);/.test(src) && ["cv", "cvFlow", "cvWaves", "cvPipes", "cvGazer", "cvFx", "label"].every((x) => inFull.indexOf(x) >= 0),
   `the visualiser goes into the inner layer in full screen: every canvas and the label (${inFull.join(", ") || "not found"})`);
ok(/began: letGo \}\);/.test(src), "a long press calls off the swipe and puts the picture back (vizLongPress began)");
ok(/clearTimeout\(shutting\); shutting = 0; slide\(0\);/.test(cut(/  function leaveFull\(\) \{[\s\S]*?\n  \}/, "leaveFull")), "leaving full screen any way puts the picture back in place");

// ---- the handlers, run as they are, with fakes
function world(reduced = false) {
  const K = { now: 1e6, timers: [], id: 0 }, log = [], on = {}, cv = { getBoundingClientRect: () => ({ left: 0, width: 400 }) };   // (a tap: its left half back, its right on)
  const W = { K, log, isFull: true, held: false, ys: [] };
  const style = {};
  Object.defineProperty(style, "transform", { get: () => W.tf || "", set: (v) => { W.tf = v; const m = /translateY\((-?[\d.]+)px\)/.exec(v); W.ys.push(m ? +m[1] : 0); } });
  // the layer that slides (.vf-in); the full-screen element itself is never moved (the browser holds it in place
  // in the screen's own full screen: transform none !important)
  const vin = { style };
  const fullStyle = {};
  Object.defineProperty(fullStyle, "transform", { get: () => "", set: () => { W.fullMoved = true; } });
  const full = { classList: { contains: () => false }, style: fullStyle, clientHeight: 800, addEventListener: (t, fn) => { (on[t] = on[t] || []).push(fn); } };
  const fire = (t, ev) => (on[t] || []).forEach((fn) => fn(ev));
  const setT = (fn, ms) => { const t = { fn, at: K.now + ms, id: ++K.id }; K.timers.push(t); return t.id; };
  const clearT = (id) => { K.timers = K.timers.filter((t) => t.id !== id); };
  W.run = (ms) => { K.now += ms; for (const t of K.timers.filter((t) => t.at <= K.now)) { clearT(t.id); t.fn(); } };
  W.api = new Function("full", "vin", "cv", "cvFlow", "cvWaves", "cvPipes", "cvGazer", "vizSwipe", "vizDragStarts", "vizDragShuts", "awake", "leaveFull", "toggleAll", "nextStyle",
    "held", "Date", "window", "W", "setTimeout", "clearTimeout", "matchMedia", "innerHeight",
    `let swiped = 0, bare = false;\n${pointers}\n${tap.replace("if (!isFull)", "if (!W.isFull)")}\n` +
    `return { letGo, reset: () => { clearTimeout(shutting); shutting = 0; slide(0); } };`)(
    full, vin, cv, cv, cv, cv, cv, vizSwipe, vizDragStarts, vizDragShuts, () => {}, () => { if (!W.isFull) return; log.push("leave"); W.isFull = false; W.api.reset(); },
    () => log.push("song"), (by) => log.push(by < 0 ? "prevStyle" : "nextStyle"),
    { justHeld: () => W.held }, { now: () => K.now }, { ppePcCmd: (c) => log.push(c) }, W, setT, clearT, () => ({ matches: reduced }), 800);
  W.y = () => { const m = /translateY\((-?[\d.]+)px\)/.exec(W.tf || ""); return m ? +m[1] : 0; };
  // a finger or mouse: down at the first point, moved through the rest (one every 16 ms), up at the last; mid() runs
  // before letting go (a long press firing); click: whether the browser adds a click (a mouse does)
  W.drag = (pts, { hold = 0, mid = null, click = true, up = true, id = 1, type = "touch" } = {}) => {
    const pe = (x, y) => ({ clientX: x, clientY: y, timeStamp: K.now, pointerId: id, pointerType: type });
    fire("pointerdown", pe(...pts[0])); K.now += hold;
    for (const [x, y] of pts.slice(1)) { K.now += 16; fire("pointermove", pe(x, y)); }
    if (mid) mid();
    if (!up) return;
    const [x, y] = pts[pts.length - 1];
    fire("pointerup", pe(x, y)); K.now += 5;
    if (click) cv.onclick({ currentTarget: cv, clientX: x, clientY: y });
  };
  W.fire = fire;
  W.done = () => W.run(1000);
  return W;
}
const line = (x0, y0, x1, y1, n) => Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]);
let W = world();
W.drag([[200, 300]]); W.done();
ok(W.log.join() === "song" && W.isFull && W.y() === 0, "a tap: everything over it away or back, full screen stays, nothing moves");
W.drag([[200, 300], [203, 304]]); W.done();
ok(W.log.join() === "song,song", "a second tap (with a slip): again");

// a slow drag down past 80 px: it follows, then closes
W = world();
W.drag(line(200, 200, 205, 420, 20), { up: false });
ok(Math.abs(W.y() - 220) < 0.01, "dragging down, the picture follows the finger (220 px down: 220 px)");
W.fire("pointerup", { clientX: 205, clientY: 420, timeStamp: W.K.now, pointerId: 1, pointerType: "touch" });
ok(W.y() === 800 && W.isFull, "let go past 80 px: it slides the rest of the way down");
W.run(219); ok(W.isFull, "...over 0.22 s");
W.run(2); ok(W.log.join() === "leave" && !W.isFull, "...then full screen closes, back to the screen before");
ok(W.y() === 0, "...and the picture's back in place for next time");

// with the click a mouse adds: it doesn't change the visualiser or the song info, then or once it's closed
W = world();
W.drag(line(200, 200, 210, 420, 10)); W.done();
ok(W.log.join() === "leave", "a mouse drag down: closes, its click does nothing else");
W.drag([[200, 200]]); W.done();
ok(W.log.join() === "leave,nextStyle", "a tap after (on its right half), back on Now Playing: the next visualiser");
W.drag([[120, 200]]); W.done();
ok(W.log.join() === "leave,nextStyle,prevStyle", "a tap on its left half: the one before (2026-12-01)");

// not far enough: springs back
W = world();
W.drag(line(200, 200, 200, 260, 20)); W.done();
ok(W.isFull && W.y() === 0 && W.log.join() === "", "a slow drag down of 60 px: springs back, no tap, still full screen");
// far, then flicked back up
W = world();
W.drag([...line(200, 200, 200, 500, 10), [200, 470], [200, 430]]); W.done();
ok(W.isFull && W.y() === 0, "dragged 230 px down but flicked back up: springs back");
// a short quick flick down
W = world();
W.drag(line(200, 200, 200, 260, 3)); W.done();
ok(!W.isFull, "a quick flick down of 60 px: closes");
// reduced motion: no slide away, straight out
W = world(true);
W.drag(line(200, 200, 200, 420, 10), { click: false });
ok(!W.isFull && W.y() === 0, "with Reduce Motion: closes at once, no slide");

// once it's following, across is off for that swipe; and up never moves it
W = world();
W.drag([...line(200, 200, 200, 260, 4), [80, 260]]); W.done();
ok(W.log.join() === "" && W.isFull && W.y() === 0, "a drag that starts down then goes sideways: not the next song, springs back");
W = world();
W.drag(line(200, 400, 200, 100, 10)); W.done();
ok(W.log.join() === "" && W.ys.every((y) => y === 0), "a swipe up: nothing moves, nothing happens");
W.drag(line(100, 100, 190, 220, 10)); W.done();
ok(W.log.join() === "" && W.isFull && W.ys.every((y) => y === 0), "a slanted swipe: nothing");

// across, as before
W = world();
W.drag(line(300, 300, 100, 320, 10)); W.done();
ok(W.log.join() === "next" && W.isFull && W.ys.every((y) => y === 0), "a swipe left: the next song, nothing moves, no song-info toggle");
W.drag(line(100, 300, 300, 280, 10)); W.done();
ok(W.log.join() === "next,prev", "a swipe right: the song before");

// a mouse let go outside the window (no pointerup), or the browser took the touch: springs back
W = world();
W.drag(line(200, 200, 200, 400, 10), { up: false, type: "mouse" });
W.fire("pointerleave", { pointerId: 1, pointerType: "mouse" });
ok(W.y() === 0 && W.isFull, "a mouse leaving the window mid-drag: springs back");
W = world();
W.drag(line(200, 200, 200, 400, 10), { up: false });
W.fire("pointercancel", { pointerId: 1, pointerType: "touch" });
ok(W.y() === 0 && W.isFull, "the touch taken away (pointercancel): springs back");
// another pointer (a mouse resting over it, 2026-11-26: it sprang the drag back) isn't this swipe
W = world();
W.drag(line(200, 200, 200, 400, 10), { up: false });
W.fire("pointerleave", { pointerId: 9, pointerType: "mouse" });
W.fire("pointermove", { pointerId: 9, pointerType: "mouse", clientX: 700, clientY: 50, timeStamp: W.K.now + 1 });
W.fire("pointercancel", { pointerId: 9, pointerType: "mouse" });
ok(W.y() === 200, "another pointer moving, leaving or cancelling: the finger's drag carries on");
W.fire("pointerup", { pointerId: 9, pointerType: "mouse", clientX: 700, clientY: 50, timeStamp: W.K.now + 2 });
ok(W.y() === 200 && W.isFull, "...nor does its letting go end it");
W.fire("pointerleave", { pointerId: 1, pointerType: "touch" });
ok(W.y() === 200, "a finger's own pointerleave isn't a cancel");
W.fire("pointerup", { pointerId: 1, pointerType: "touch", clientX: 200, clientY: 400, timeStamp: W.K.now + 20 }); W.done();
ok(!W.isFull, "...and letting go closes it as usual");
ok(!W.fullMoved, "the full-screen element itself is never moved, only the layer inside it");

// a long press (still finger), then dragged down: no swipe
W = world();
W.drag([[100, 100], [100, 400]], { hold: 700, mid: () => { W.api.letGo(); W.held = true; } });
W.done();
ok(W.log.join() === "" && W.isFull, "a long press then a drag down: full screen stays (its settings opened instead)");
// a touch while it's sliding away: ignored
W = world();
W.drag(line(200, 200, 200, 420, 10), { click: false });
W.drag([[200, 300]], { click: false }); W.run(300);
ok(W.log.join() === "leave", "a tap while it slides away: nothing more");

// the layer's not in Now Playing, so its swipe down to minimise never gets these touches
ok(/document\.body\.append\(full\);/.test(src), "the full-screen layer is the page's own, not inside Now Playing");
ok(/swipe down: close/.test(src), "the first-time hint says a swipe down closes it");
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
bad = []
import re
if not re.search(r"^\.vf-in \{ position: absolute; inset: 0; background: #000;", css, re.M):
    bad.append("style.css: .vf-in isn't the black layer that fills it")
m = re.search(r"^\.viz-full \{ position: fixed;[^\n]*", css, re.M)
if not m or "background" in m.group(0):
    bad.append("style.css: .viz-full has a background again (what a swipe down uncovers should be what's behind)")
if ".viz-full { touch-action: none; }" not in css:
    bad.append("style.css: .viz-full no longer touch-action: none (a swipe would be the browser's)")
for b in bad:
    print("FAIL  " + b)
r = subprocess.run([node, "-e", JS, os.path.join(STATIC, "viz.js")],
                   capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)
print(r.stdout, end="")
if r.stderr:
    print(r.stderr, end="")
if bad or r.returncode:
    sys.exit(1)
print("OK  full screen's swipes: down closes it, across changes the song, a tap hides or shows what's over it")
