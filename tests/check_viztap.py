r"""A tap on the full-screen visualiser hides everything over it, and a tap brings it back (static/viz.js toggleAll,
2026-12-19: before, a tap only ever showed things and nothing could put them away).

Runs viz.js's own code (the song info's songTo, awake / idle / stirred, the pointer handlers, toggleAll and the canvases'
onclick, cut out of the file as they are) in node with fake elements and a fake clock, and sends it what a finger, a
mouse and a keyboard send. Then a full-screen music video's (static/mv.js enlarge): a finger's tap hides or shows its
controls, a mouse click pauses. No browser and no real phone: where a real press lands is the browser's.

  python tests\check_viztap.py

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
const read = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const src = read(process.argv[1]), set = read(process.argv[2]), css = read(process.argv[3]), mv = read(process.argv[4]);
let fails = 0;
const ok = (c, what) => { if (!c) fails++; console.log(`  ${c ? "ok  " : "FAIL"} ${what}`); };
const cut = (re, what, s = src) => { const m = s.match(re); if (!m) { ok(false, what + " found"); process.exit(1); } return m[0]; };
const parts = [
  cut(/  let songShown = true[^\n]*\n[\s\S]*?\n  function songTo\([\s\S]*?\n  \}\n/, "songTo"),
  cut(/  function toggleAll\([\s\S]*?\n  \}\n/, "toggleAll (the tap that hides everything)"),
  cut(/  function awake\(\) \{[\s\S]*?\n  \}\n/, "awake"),
  cut(/  let idleAt = 0[\s\S]*?\n  function stirred\([\s\S]*?\n  \}\n/, "idle and stirred"),
  cut(/  let menuShut = false;\n[\s\S]*?\n  \}, true\);\n/, "a press shutting an open window"),
  cut(/  full\.addEventListener\("pointermove", stirred\);\n[\s\S]*?full\.addEventListener\("pointerleave"[^\n]*\n/, "pointer handlers"),
  cut(/  cv\.onclick = [^\n]*\{[\s\S]*?\n  \};/, "canvas tap"),
  cut(/  document\.addEventListener\("keydown", \(ev\) => \{\n    if \(!isFull\) return;[\s\S]*?\n  \}, true\);/, "full screen's keys"),
].join("\n");
const fns = ["vizSwipe", "vizDragStarts", "vizDragShuts"].map((n) => cut(new RegExp(`function ${n}\\([\\s\\S]*?\\}\\n`), n)).join("\n")
  + cut(/function vizInfoUntil\([\s\S]*?\n\}\n/, "vizInfoUntil", set) + cut(/function vizInfoShown\([^\n]*\n/, "vizInfoShown", set);

function world(mode = "always") {
  const K = { now: 1e6, timers: [], id: 0 }, on = { full: {}, document: {} }, cls = new Set(), W = { log: [], cfg: { fullInfo: mode, fullInfoFor: 5 }, panel: false, held: false };
  const listen = (o) => (t, fn) => { (o[t] = o[t] || []).push(fn); };
  const cv = { tagName: "CANVAS" }, btn = { tagName: "BUTTON", matches: () => W.focusSeen };
  const full = { clientHeight: 800, contains: (x) => x === cv || x === btn || x === "adj", addEventListener: listen(on.full),
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), toggle: (c, v) => (v ? cls.add(c) : cls.delete(c)) } };
  const adj = { hidden: true, contains: (x) => x === "adj" };
  const label = { hidden: false }, cap = { hidden: false };
  const setT = (fn, ms) => { K.timers.push({ fn, at: K.now + ms, id: ++K.id }); return K.id; };
  const clearT = (id) => { K.timers = K.timers.filter((t) => t.id !== id); };
  W.run = (ms) => { const end = K.now + ms; for (;;) { const t = K.timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0]; if (!t) break; K.now = t.at; clearT(t.id); t.fn(); } K.now = end; };
  const none = () => {};
  W.api = new Function("full", "vin", "cv", "adj", "label", "cap", "VizCfg", "VizPanel", "held", "document", "window", "Date", "setTimeout", "clearTimeout", "matchMedia", "innerHeight", "leaveFull", "nextStyle", "stepStyle",
    `let isFull = true, swiped = 0, idleTimer = 0, labelTimer = 0, capTimer = 0; let cvFlow = cv, cvWaves = cv, cvPipes = cv, cvGazer = cv;\n${fns}\n${parts}\nreturn { songTo, awake, bare: () => bare };`)(
    full, { style: {} }, cv, adj, label, cap, { c: W.cfg }, { isOpen: () => W.panel, close: () => { W.panel = false; } }, { justHeld: () => W.held },
    { addEventListener: listen(on.document) }, { ppePcCmd: (c) => W.log.push(c) }, { now: () => K.now }, setT, clearT, () => ({ matches: true }), 800, () => W.log.push("leave"), none, none);
  const fire = (t, ev) => { for (const o of [on.document, on.full]) (o[t] || []).forEach((fn) => fn(ev)); };
  W.adj = adj; W.label = label; W.cap = cap;
  W.press = (pts, type = "touch", hold = 60, target = cv) => {
    const pe = ([x, y]) => ({ clientX: x, clientY: y, timeStamp: K.now, pointerId: 1, pointerType: type, target });
    if (type === "mouse") fire("pointermove", pe(pts[0]));
    fire("pointerdown", pe(pts[0])); W.run(hold);
    if (!adj.hidden) adj.hidden = true;                       // (Adjust Picture's own listener: a press outside it shuts it)
    for (const p of pts.slice(1)) { fire("pointermove", pe(p)); W.run(16); }
    const z = pts[pts.length - 1];
    fire("pointerup", pe(z)); W.run(5);
    if (target === cv && (type === "mouse" || pts.length === 1)) cv.onclick({ currentTarget: cv, clientX: z[0], clientY: z[1] });
  };
  W.tap = () => W.press([[200, 300]]);
  W.click = (x = 200) => W.press([[x, 300]], "mouse");
  W.move = (x, y, type = "mouse") => fire("pointermove", { clientX: x, clientY: y, timeStamp: K.now, pointerId: 1, pointerType: type, target: cv });
  W.key = (key, target = null) => fire("keydown", { key, target, stopImmediatePropagation: none, preventDefault: none });
  W.focus = (seen) => { W.focusSeen = seen; fire("focusin", { target: btn }); };
  W.btns = () => !cls.has("idle"); W.song = () => !cls.has("no-song");
  W.all = () => W.btns() && W.song(); W.clear = () => !W.btns() && !W.song() && label.hidden && cap.hidden;
  W.api.songTo("enter"); W.api.awake();
  return W;
}
let W = world();
ok(W.all(), "just opened: the buttons and the song show");
W.tap(); ok(W.clear(), "a tap hides everything at once: the buttons, the playback controls, the song, the names (Always Show too)");
W.run(600000); ok(W.clear(), "...and it stays hidden");
W.api.songTo("song"); ok(W.clear(), "...a new song too (Always Show)");
W.tap(); ok(W.all(), "the next tap brings it all back");
W.tap(); ok(W.clear(), "and the next hides it again");
W.tap(); W.run(4000); ok(!W.btns() && W.song(), "left alone: the buttons still go by themselves after 2.5 s, the song stays");
W.tap(); ok(W.all(), "a tap then brings the buttons back");
W.run(2510); W.tap(); ok(W.clear(), "a tap just as the buttons are fading: hidden, not brought back");
W = world(); W.run(2400); W.press([[200, 300]], "touch", 500); ok(W.clear(), "the buttons don't time out under a slow tap");

for (const m of ["start", "hide"]) {
  W = world(m); W.run(60000); W.tap(); ok(W.all(), `${m}: a tap shows the song with the buttons`);
  W.tap(); ok(W.clear(), `${m}: the next tap hides both at once`);
  W.api.songTo("song"); ok(W.song() === (m === "start"), m === "start" ? "Show At Start Of New Song: a new song shows it, as it's set to" : "Always Hide: a new song doesn't");
}
// other presses aren't taps
W = world(); W.tap();
W.press([[300, 300], [200, 300], [100, 300]]); ok(W.clear() && W.log.join() === "next", "a swipe changes the song and leaves everything hidden");
W.run(1000); W.held = true; W.tap(); ok(W.clear(), "a long press isn't a tap"); W.held = false;
W = world(); W.press([[200, 300]], "touch", 60, { tagName: "BUTTON" }); ok(W.all(), "a press on a button hides nothing");
// open windows first
W = world(); W.adj.hidden = false; W.tap(); ok(W.adj.hidden && W.all(), "Adjust Picture open: a tap shuts it, and only that");
W.tap(); ok(W.clear(), "...the next hides everything");
W = world(); W.panel = true; W.tap(); ok(!W.panel && W.all(), "the Control Panel open: a tap on the picture shuts it, and only that");
W.tap(); ok(W.clear(), "...the next hides everything");
// a mouse
W = world(); W.click(); ok(W.clear(), "a mouse click hides everything");
W.move(204, 303); ok(W.clear(), "...the mouse nudged by the click doesn't bring it back");
W.move(260, 300); ok(W.btns() && !W.song(), "...really moved, the buttons show; the song stays away");
W.run(2600); ok(W.clear(), "...and they go again");
W.click(500); ok(W.all(), "...a click brings it all back");
W.click(500); ok(W.clear(), "...and a click hides it again");
// the keyboard
W.key("Tab"); ok(W.btns(), "Tab shows the buttons, so what it goes to is seen");
W = world(); W.run(3000); W.focus(true); ok(W.btns(), "a hidden button gone to with the keyboard shows"); W.run(3000);
W.focus(false); ok(!W.btns(), "...not one only focused by a press");
// hidden is out of the way, but still there for a screen reader
for (const c of ["vf-exit", "vf-next", "vf-prev", "vf-fit", "vf-styles", "full-ctl"]) {
  const r = css.split("\n").find((l) => l.startsWith(`.viz-full.idle .${c} `)) || "";
  ok(/opacity: 0/.test(r) && /pointer-events: none/.test(r) && !/display|visibility/.test(r), `.${c} hidden: can't be pressed, still reachable`);
}
ok(/\.vf-song \{[^}]*pointer-events: none/.test(css), ".vf-song never takes a press");
ok(/bare = false; songTo\(\);/.test(src), "Song Info In Full Screen changed in Settings: seen straight away");

// ---- a music video in full screen (mv.js)
const mvCode = cut(/    let idleT = 0;\n[\s\S]*?    sq\.el\.onclick = [\s\S]*?\n    (?=\/\/ \(made full screen)/, "mv.js's big video", mv);
function video(full = true) {
  const K = { now: 1e6, t: null }, cls = new Set(), on = {}, V = { paused: 0 };
  const box = { classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) }, querySelector: (s) => (s === ".mv-stage" ? { after() {} } : null),
    addEventListener: (t, fn) => { (on[t] = on[t] || []).push(fn); } };
  const sq = { el: {} };
  new Function("box", "sq", "document", "fullControls", "togglePlay", "Date", "setTimeout", "clearTimeout", mvCode)(
    box, sq, { fullscreenElement: full ? box : null }, () => ({}), () => V.paused++, { now: () => K.now }, (fn, ms) => { K.t = { fn, at: K.now + ms }; }, () => { K.t = null; });
  const fire = (t, ev) => (on[t] || []).forEach((fn) => fn(ev));
  V.run = (ms) => { const end = K.now + ms; if (K.t && K.t.at <= end) { const t = K.t; K.t = null; K.now = t.at; t.fn(); } K.now = end; };
  V.press = (type) => { fire("pointerdown", { pointerType: type }); V.run(60); fire("pointermove", { pointerType: type }); sq.el.onclick(); };
  V.move = () => fire("pointermove", { pointerType: "mouse" });
  V.shown = () => !cls.has("idle");
  fire("fullscreenchange", {});
  return V;
}
let V = video();
V.press("touch"); ok(!V.shown() && !V.paused, "video: a finger's tap hides its controls, and doesn't pause it");
V.run(60000); V.press("touch"); ok(V.shown() && !V.paused, "video: the next brings them back");
V.run(2600); ok(!V.shown(), "video: left alone they still go by themselves");
V.run(1000); V.press("touch"); ok(V.shown(), "video: ...and a tap brings them back");
V.run(2460); V.press("touch"); ok(!V.shown() && !V.paused, "video: a tap just as they're going: hidden");
V = video(); V.press("pen"); ok(!V.shown() && !V.paused, "video: a pen's tap too"); V.run(1000); V.press("pen"); ok(V.shown(), "video: ...and back");
V = video(); V.press("mouse"); ok(V.shown() && V.paused === 1, "video: a mouse click still pauses or plays");
V.run(3000); V.move(); ok(V.shown(), "video: the mouse moving shows them");
V = video(false); V.press("touch"); ok(V.paused === 1, "video: not full screen (an iPhone's bigger view): a tap pauses, as before");
process.exit(fails ? 1 : 0);
"""

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIPPED (STORMAMP_ALLOW_NO_NODE=1): node isn't installed, so the full-screen taps aren't checked")
        sys.exit(0)
    print("FAIL: node isn't installed, so the full-screen taps aren't checked. Install Node.js (nodejs.org), "
          "or set STORMAMP_ALLOW_NO_NODE=1 to leave this check out")
    sys.exit(1)
r = subprocess.run([node, "-e", JS, *(os.path.abspath(os.path.join(STATIC, f)) for f in ("viz.js", "vizset.js", "style.css", "mv.js"))],
                   capture_output=True, timeout=60)
print((r.stdout + r.stderr).decode("utf-8", "replace"))
sys.exit(r.returncode)
