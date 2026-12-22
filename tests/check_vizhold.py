r"""A long press on a visualiser opens its settings (static/viz.js, vizLongPress), on the iPhone too.

Safari on the iPhone sends no "contextmenu" for a touch, so the touch is timed as well. This runs the real
function from viz.js in node with fake elements and a fake clock: iPhone-style touches (no contextmenu),
Android-style ones (contextmenu first, or late), a mouse, taps, moves, scrolls and second fingers.
No browser, no network. It can't show what real Safari does.

  python tests\check_vizhold.py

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
const src = fs.readFileSync(process.argv[1], "utf8");
const m = src.match(/\/\/ ---- long press[\s\S]*?\/\/ ---- end long press/);
if (!m) { console.log("  FAIL vizLongPress not found in viz.js"); process.exit(1); }
let fails = 0;
const ok = (c, what) => { if (!c) fails++; console.log(`  ${c ? "ok  " : "FAIL"} ${what}`); };

function world() {
  const W = { now: 1000, timers: [], id: 0, opened: 0, blocked: false, began: 0, cleared: 0, doc: {} };
  W.setTimeout = (fn, ms) => { const t = { fn, at: W.now + ms, id: ++W.id }; W.timers.push(t); return t.id; };
  W.clearTimeout = (id) => { W.timers = W.timers.filter((t) => t.id !== id); };
  W.run = (ms) => { const end = W.now + ms; for (;;) { const t = W.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!t) break; W.timers = W.timers.filter((x) => x !== t); W.now = t.at; t.fn(); } W.now = end; };
  W.document = { addEventListener: (k, f) => { W.doc[k] = f; } };
  const FakeDate = { now: () => W.now };
  const make = () => { const h = {}, el = { isConnected: true, hidden: false, h, addEventListener: (k, f) => { h[k] = f; } }; return el; };
  W.el = make();
  const fn = new Function("setTimeout", "clearTimeout", "document", "Date", "getSelection", m[0] + "\nreturn vizLongPress;")(
    W.setTimeout, W.clearTimeout, W.document, FakeDate, () => ({ removeAllRanges: () => { W.cleared++; } }));
  W.held = fn([W.el], { open: () => { W.opened++; }, can: () => !W.blocked, began: () => { W.began++; } });
  W.send = (type, x = 100, y = 100, fingers = 1) => {
    const ev = { type, cancelable: true, prevented: false, stopped: false, touches: type === "touchend" || type === "touchcancel" ? [] : Array.from({ length: fingers }, () => ({ clientX: x, clientY: y })),
      preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
    W.el.h[type](ev);
    return ev;
  };
  return W;
}

let W = world();
W.send("touchstart"); W.run(599);
ok(W.opened === 0, "not open before the hold's time");
W.run(1);
ok(W.opened === 1, "iPhone: held still, no contextmenu: opens");
ok(W.began === 1 && W.cleared === 1, "the swipe's start forgotten, any selection cleared");
let e = W.send("touchmove", 200, 300);
ok(e.prevented && e.stopped, "the finger moving afterwards isn't Now Playing's swipe");
e = W.send("touchend");
ok(e.prevented, "letting go: no tap sent");
ok(W.held.justHeld(), "a late click just after is ignored");
W.run(501);
ok(!W.held.justHeld(), "the next tap works");

W = world(); W.send("touchstart"); W.run(200); e = W.send("touchend"); W.run(1000);
ok(W.opened === 0 && !e.prevented && !W.held.justHeld(), "a tap: stays a tap");

W = world(); W.send("touchstart"); W.send("touchmove", 106, 106); W.run(600);
ok(W.opened === 1, "a small wobble doesn't call it off");

W = world(); W.send("touchstart"); W.run(300); e = W.send("touchmove", 100, 130); W.run(1000);
ok(W.opened === 0 && !e.prevented && !e.stopped, "a scroll or swipe: called off and left alone");

W = world(); W.send("touchstart"); W.run(300); W.send("touchcancel"); W.run(1000);
ok(W.opened === 0, "the browser taking the touch: called off");

W = world(); W.send("touchstart"); W.run(100); W.send("touchstart", 100, 100, 2); W.run(1000);
ok(W.opened === 0, "a second finger: called off");

W = world(); W.blocked = true; W.send("touchstart"); W.run(700); e = W.send("touchend");
ok(W.opened === 0 && !e.prevented, "a dialog already up: nothing");

W = world(); W.send("touchstart"); W.run(500); e = W.send("contextmenu"); W.run(1000);
ok(e.prevented && W.opened === 1, "Android: contextmenu first: opens once, timer stopped");
W.send("touchend");

W = world(); W.send("touchstart"); W.run(600); e = W.send("contextmenu"); W.run(1000);
ok(e.prevented && W.opened === 1, "a slow Android contextmenu after the timer: still once");
W.send("touchend");

W = world(); e = W.send("contextmenu");
ok(e.prevented && W.opened === 1, "a mouse's right-click: opens");
ok(!W.held.justHeld(), "a right-click doesn't swallow the next click");
W.send("contextmenu");
ok(W.opened === 2, "and again");

W = world(); W.send("touchstart"); let sel = { prevented: false, preventDefault() { this.prevented = true; } }; W.doc.selectstart(sel);
ok(sel.prevented, "no text selected while held");
W.send("touchend"); sel = { prevented: false, preventDefault() { this.prevented = true; } }; W.doc.selectstart(sel);
ok(!sel.prevented, "text selects as usual otherwise");

process.exit(fails ? 1 : 0);
"""

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

viz = open(os.path.join(STATIC, "viz.js"), encoding="utf-8").read()
css = open(os.path.join(STATIC, "style.css"), encoding="utf-8").read()
bad = []
if "vizLongPress([cv, cvFlow, cvWaves, cvPipes, cvGazer]" not in viz:
    bad.append("the five visualiser canvases aren't all wired to the long press")
if "held.justHeld()" not in viz:
    bad.append("a tap after a long press isn't ignored")
rule = next((ln for ln in css.splitlines() if ln.startswith(".np-viz {")), "")
if "-webkit-touch-callout: none" not in rule or "-webkit-user-select: none" not in rule:
    bad.append(".np-viz lost its iPhone callout / selection rules")
for b in bad:
    print("FAIL  " + b)

r = subprocess.run([node, "-e", JS, os.path.join(STATIC, "viz.js")], capture_output=True, text=True,
                   encoding="utf-8", errors="replace", timeout=60)
print(r.stdout, end="")
if r.stderr:
    print(r.stderr, end="")
if bad or r.returncode:
    sys.exit(1)
print("OK  long press on a visualiser")
