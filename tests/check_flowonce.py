r"""Flow's title and cover, once each play of a song, and the effects they come in and go with.

Once: static/vizset.js vizPlayNext, with viz.js's and tvviz.js's own code round it (cut out of the files as they are),
run in node with a fake clock, a fake player and a fake localStorage. A song's title shows; the app goes to the
background and comes back, the page reloads (the iPhone's web app), the visualiser's switched away and back to Flow,
the TV's visualiser is closed and opened again: not again. The same song played again (a new play number, Repeat One,
or with no numbers, the Android app's player, back to its start), another song, or six hours on: again. Hidden before
it came in: it still comes in. And the Flow side: vizflow.js asks before bringing them in (gate), and songAway() ends
what had come in when it's hidden (checked in the source, and vizSongStep run as it is).

Effects: vizSongFx picks only from those switched on, never the one before when there's another, Melt with none on,
and a plain fade with Reduce Motion; the settings have a switch for each, all on by default.

No browser and no GPU: what the effects look like isn't checked here (see them in the app, Flow in full screen).

  python tests\check_flowonce.py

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
const [setSrc, vizSrc, tvSrc, flowSrc, meshSrc] = process.argv.slice(1).map((p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n"));
let fails = 0;
const ok = (c, what) => { if (!c) fails++; console.log(`  ${c ? "ok  " : "FAIL"} ${what}`); };
const cut = (src, re, what) => { const m = src.match(re); if (!m) { ok(false, what + " found"); process.exit(1); } return m[0]; };

const playNext = cut(setSrc, /function vizPlayNext\([\s\S]*?\n\}\n/, "vizPlayNext");
const fxSrc = cut(setSrc, /const VIZ_SONG_FX = [^\n]*\n[\s\S]*?function vizSongFx\([\s\S]*?\n\}\n/, "vizSongFx");
const stepSrc = cut(setSrc, /function vizSongStep\([\s\S]*?\n\}\n/, "vizSongStep");

// ---- the phone's (viz.js): its glue, with a fake player, clock and storage
const vizGlue = cut(vizSrc, /  const flowPage = [\s\S]*?\n  const flowGate = [^\n]*\n/, "viz.js flowPlay/flowGate");
function phone(store, opts) {
  const env = { now: 1e12, pos: 0, play: 1, store };
  const localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const f = new Function("localStorage", "Date", "position", "D", playNext + vizGlue + "\nreturn { flowPlay, flowGate, rec: () => flowRec };")(
    localStorage, { now: () => env.now }, () => env.pos, opts && opts.noPlay ? { get play() { return undefined; } } : { get play() { return env.play; } });
  return Object.assign(env, f);
}
// what viz.js's frame and Flow do with them: a frame for song key (the title again on a new play), then Flow's
// gate as they'd come in. Returns whether they came in.
function shows(p, key, visible = true) { p.flowPlay(key); return p.flowGate(visible); }

{
  const store = {};
  let p = phone(store);
  ok(shows(p, "11|Song A"), "a new song: its title and cover come in");
  p.pos = 40; p.now += 40e3;
  ok(!shows(p, "11|Song A"), "back from the background (or Flow switched away and back): not again");
  // a reload: a new page, its player numbering from 1 again, the song resumed where it was
  p = phone(store); p.now = 1e12 + 60e3; p.pos = 41; p.play = 1;
  ok(!shows(p, "11|Song A"), "the page reloaded (the iPhone's web app), the song carrying on: not again");
  p.play = 2; p.pos = 0; p.now += 1e3;
  ok(p.flowPlay("11|Song A") === true && p.flowGate(true), "the same song played again (a new play): again");
  p.pos = 10; p.now += 10e3;
  ok(!shows(p, "11|Song A"), "...and once only for that play");
  p.play = 3; p.pos = 0;
  ok(shows(p, "12|Song B"), "the next song: again");
  p.now += 7 * 3600e3; p.pos = 30;
  ok(shows(p, "12|Song B"), "the same song six hours on (not the same play): again");
  // hidden before it came in (still waiting): it comes in when back
  p.play = 4; p.pos = 0; p.now += 1e3;
  p.flowPlay("13|Song C"); p.pos = 2; p.now += 2e3;
  ok(shows(p, "13|Song C"), "away before it came in: it still comes in once back");
  // not on screen as it came in (Hide When Song Info Shows): not taken as seen
  p.play = 5; p.pos = 0; p.now += 1e3;
  p.flowPlay("14|Song D");
  ok(p.flowGate(false) === true && p.rec().shown === false, "not on screen as it came in: not taken as seen");
  ok(p.flowGate(true) === true && p.flowGate(true) === false, "...so it comes in next time, then not again");
  // the reload where the song was started again from the top
  const s2 = {};
  p = phone(s2); p.pos = 3; shows(p, "21|Song E"); p.pos = 120; p.now += 117e3; p.flowPlay("21|Song E");
  p = phone(s2); p.now = 1e12 + 200e3; p.pos = 0;
  ok(shows(p, "21|Song E"), "a reload, then the same song from its start: again");
}
// the Android app: its player has no play numbers, so by where in the song
{
  const store = {};
  const p = phone(store, { noPlay: true });
  ok(shows(p, "31|Song F"), "Android app: a new song comes in");
  p.pos = 95; p.now += 95e3; p.flowPlay("31|Song F");
  p.pos = 70; p.now += 1e3;
  ok(!shows(p, "31|Song F"), "Android app: a seek back in the song isn't a new play");
  p.pos = 180; p.now += 110e3; p.flowPlay("31|Song F");
  p.pos = 0.5; p.now += 1e3;
  ok(p.flowPlay("31|Song F") === true && p.flowGate(true), "Android app: Repeat One, back to its start: again");
  p.pos = 30; p.now += 30e3;
  ok(!shows(p, "31|Song F"), "Android app: back from the background: not again");
}
// ---- the TV's (tvviz.js)
{
  const tvGlue = cut(tvSrc, /  var flowPage = [\s\S]*?\n  var flowGate = [^\n]*\n/, "tvviz.js flowPlay/flowGate");
  const store = {};
  const env = { now: 5e11, pos: 0, src: "x", resumeAt: 0 };
  const mk = () => new Function("lsGet", "lsSet", "Date", "audio", "P", playNext + tvGlue + "\nreturn { flowPlay, flowGate };")(
    (k) => (k in store ? store[k] : null), (k, v) => { store[k] = v; }, { now: () => env.now },
    { getAttribute: () => env.src, get currentTime() { return env.pos; } }, { get playId() { return env.playId; }, get resumeAt() { return env.resumeAt; } });
  env.playId = 1;
  let tv = mk();
  ok(shows(tv, "41|Song G"), "TV: a new song comes in");
  env.pos = 50; env.now += 50e3;
  ok(!shows(tv, "41|Song G"), "TV: the visualiser closed and opened again: not again");
  tv = mk(); env.src = null; env.resumeAt = 50; env.playId = 1; env.now += 5e3;
  ok(!shows(tv, "41|Song G"), "TV: the TV's app reloaded, the song kept where it was: not again");
  env.src = "x"; env.playId = 2; env.pos = 0;
  ok(shows(tv, "41|Song G"), "TV: Repeat One (a new play number): again");
}
// ---- how they're wired
ok(!/titled = null;\s*\/\/ \(shown again: the title again\)/.test(vizSrc), "viz.js: hidden no longer starts the title again");
ok(/flow\?\.songAway\?\.\(\);/.test(vizSrc) && /flow\?\.gate\?\.\(flowGate\)/.test(vizSrc), "viz.js: Flow told when it's hidden, and asks before bringing them in");
ok(/if \(gv === flow && tk && flowPlay\(key\)\) titled = null;/.test(vizSrc), "viz.js: a new play titles it again");
ok(/flow\.songAway\(\)/.test(tvSrc) && /flow\.gate\(flowGate\)/.test(tvSrc) && /flowPlay\(songKey\)/.test(tvSrc), "tvviz.js: the same");
ok(tvSrc.indexOf("var lsGet") < tvSrc.indexOf("var flowPage"), "tvviz.js: lsGet defined before it's used (hoisting gotcha)");
ok(/if \(was === 1 && song\.stage !== 1\) \{[^\n]*\n\s*if \(gate && !gate\(showTitle \|\| showArt\)\) \{ song\.stage = 0; song\.melt = 1; \}/.test(flowSrc), "vizflow.js: asks the gate as they'd come in; no, they stay out");
{
  const away = cut(flowSrc, /songAway: \(\) => \{[^\n]*?\} \}/, "songAway");
  const vizSongStep = new Function(stepSrc + "\nreturn vizSongStep;")();
  const song = { stage: 1, waited: 0, held: 0, melt: 1 };
  const run = new Function("song", "return { " + away + " };")(song);
  vizSongStep(song, 3.5, 1.8, 2.7, 3);                 // (wait 3 s, then coming in)
  ok(song.stage === 2 && song.melt < 1, "vizSongStep: coming in after the wait");
  run.songAway();
  ok(song.stage === 0 && song.melt === 1, "songAway: what had come in is done, not carried on when back");
  const w = { stage: 1, waited: 1, held: 0, melt: 1 };
  new Function("song", "return { " + away + " };")(w).songAway();
  ok(w.stage === 1 && w.waited === 1, "songAway: still waiting to come in, it waits on");
}
// ---- the effects
{
  const [FX, pick] = new Function(fxSrc + "\nreturn [VIZ_SONG_FX, vizSongFx];")();
  ok(FX.map((f) => f[2]).join(",") === "Melt,Ash,Digital Glitch,Burn,TV Static,Shatter,Fold,Swell,Unfurl,Square Shatter,Beam,Flare", "twelve effects: Melt, Ash, Digital Glitch, Burn, TV Static, Shatter, Fold, Swell, Unfurl, Square Shatter, Beam, Flare");
  const all = { fxMelt: true, fxAsh: true, fxGlitch: true, fxBurn: true, fxStatic: true, fxShatter: true, fxFold: true, fxSwell: true, fxUnfurl: true, fxSquares: true, fxBeam: true, fxFlare: true };
  const none = {}; for (const k of Object.keys(all)) none[k] = false;
  const seen = new Set();
  let was = -1, again = 0;
  for (let i = 0; i < 400; i++) { const k = pick(all, was, Math.random(), false); seen.add(k); if (k === was) again++; was = k; }
  ok(seen.size === 12 && again === 0, "all twelve come up at random, never the same twice running");
  let off = 0;
  for (let i = 0; i < 200; i++) { const k = pick({ ...all, fxAsh: false, fxBurn: false }, -1, Math.random(), false); if (k === 1 || k === 3) off++; }
  ok(off === 0, "only those switched on are picked");
  ok(pick(none, -1, 0.5, false) === 0, "none on: Melt");
  ok(pick({ ...none, fxBurn: true }, 3, 0.9, false) === 3, "only one on: that one, every time");
  ok(pick({ ...none, fxFold: true }, 8, 0.2, false) === 8, "only Fold on: Fold");
  ok(pick(all, -1, 0.5, true) === 6, "Reduce Motion: a plain fade");
  ok(/fxMelt: true, fxAsh: true, fxGlitch: true, fxBurn: true, fxStatic: true, fxShatter: true, fxFold: true, fxSwell: true, fxUnfurl: true/.test(setSrc), "settings: all on by default");
  for (const [k, , name] of FX) ok(new RegExp(`row\\("${name}", "[^"]+", sw\\("flow\\.${k}"\\)`).test(setSrc), `settings: a switch for ${name}`);
  ok(/song\.fxIn = fxPick\(\)/.test(flowSrc) && /if \(song\.stage === 4 && was !== 4\) song\.fxOut = song\.fxIn;/.test(flowSrc), "vizflow.js: one picked as they come in, and they go the same way");
  ok(/prefers-reduced-motion: reduce/.test(flowSrc), "vizflow.js: asks for Reduce Motion");
  ok(/if \(m <= 0\.0\) \{\s*if \(outside\(q\)\) discard;\s*c = texture2D\(txt, q\);/.test(flowSrc), "vizflow.js: whole (between the fades), the picture as it is");
}
// ---- phones' shaders: mediump is 16-bit there; the old sin() hash overflowed to NaN, so no static (just a fade);
// Waves' too (audit 11 Dec)
{
  const f16 = (x) => { if (Number.isNaN(x)) return NaN; const a = Math.abs(x); if (a > 65504) return x > 0 ? Infinity : -Infinity;
    if (a < 6.1e-5) return 0; const st = Math.pow(2, Math.floor(Math.log2(a)) - 10); return Math.round(x / st) * st; };
  const fr = (x) => x - Math.floor(x);
  const oldHash = (x, y, R) => R(fr(R(R(Math.sin(R(R(x * 127.1) + R(y * 311.7)))) * 43758.5453)));
  const newHash = (x, y, R) => {
    const mx = R(x - 289 * Math.floor(x / 289)), my = R(y - 289 * Math.floor(y / 289));
    let r = [fr(R(mx * 0.1031)), fr(R(my * 0.1031)), fr(R(mx * 0.1031))];
    const d = R(R(r[0] * R(r[1] + 33.33)) + R(r[1] * R(r[2] + 33.33)) + R(r[2] * R(r[0] + 33.33)));
    r = r.map((v) => R(v + d));
    return fr(R(R(r[0] + r[1]) * r[2]));
  };
  const snowAt = (h, R, tick) => { const out = []; for (let y = 0; y < 360; y += 3) for (let x = 0; x < 640; x += 3) out.push(h(x + tick * 7, y + tick * 13, R)); return out; };
  const spread = (v) => { const b = new Array(10).fill(0); for (const k of v) if (k >= 0 && k < 1) b[Math.floor(k * 10)]++; return Math.min(...b) / v.length; };
  const oldPhone = snowAt((x, y, R) => oldHash(x, y, R), f16, 300);
  ok(oldPhone.filter((k) => !(k >= 0 && k < 1)).length > oldPhone.length * 0.5, "old hash in 16 bits: mostly NaN (why the static never showed on phones)");
  for (const tick of [0, 300, 17999]) {
    const hi = snowAt(newHash, Math.fround, tick), lo = snowAt(newHash, f16, tick);
    ok(spread(hi) > 0.07, `new hash, highp, tick ${tick}: snow spread evenly`);
    ok(lo.every((k) => k >= 0 && k < 1), `new hash, 16-bit, tick ${tick}: never NaN`);
  }
  const stampSrc = cut(flowSrc, /const STAMP = `[\s\S]*?`;/, "STAMP");
  ok(/#ifdef GL_FRAGMENT_PRECISION_HIGH\s+precision highp float;/.test(stampSrc), "STAMP: highp where the phone has it");
  ok(!/sin\(dot/.test(stampSrc), "STAMP: no sin() hash");
  ok(/uniform mediump float melt, fx;/.test(stampSrc) && /const STAMP_VS = `[^`]*uniform mediump float melt, fx;/.test(flowSrc), "STAMP: melt and fx mediump in both shaders (or it won't link)");
  ok(/stamp\.u\.tm, t % 600\)/.test(flowSrc) && /ash\.u\.tm, t % 600\)/.test(flowSrc), "tm kept small for the shaders");
  // (audit 11 Dec) Waves' scene and title shaders (vizmesh.js, 10 Dec) under the same rules
  const frag = (src) => src.slice(src.indexOf("`,") + 2);   // (prog(vertex, fragment): the second one)
  const sceneSrc = "`,\n    " + cut(meshSrc, /const SCENES_FS = (`[\s\S]*?`);\n/, "Waves' scene shader").replace("const SCENES_FS = ", ""), songSrc = cut(meshSrc, /const pSong = prog\([\s\S]*?`\);\n/, "Waves' title shader");
  for (const [n, s] of [["scenes", sceneSrc], ["title", songSrc]]) {
    ok(/^\s*`#ifdef GL_FRAGMENT_PRECISION_HIGH\s+precision highp float;\s+#else\s+precision mediump float;\s+#endif/.test(frag(s)), `Waves' ${n}: highp where the phone has it`);
    ok(!/sin\(dot/.test(s) && /float hsh\(vec2 p\) \{ vec3 r = fract\(vec3\(mod\(p, 289\.0\)\.xyx\) \* 0\.1031\);/.test(s), `Waves' ${n}: no sin() hash (Flow's, with no big numbers)`);
  }
  ok(/uniform mediump float melt, fx;/.test(frag(songSrc)) && /uniform mediump float melt, fx;/.test(songSrc.slice(0, songSrc.indexOf("`,"))), "Waves' title: melt and fx mediump in both shaders (or it won't link)");
  ok(/tp\.tm, t % 600\)/.test(meshSrc) && !/% 3600/.test(meshSrc) && /const sc = sceneClock\(t\)/.test(meshSrc),
    "Waves: the scenes' clock from sceneClock, the title's kept small (t % 600)");
  // (reviewer, audit 11 Dec: a plain t % 600 made every scene's motion jump in one frame each 10 minutes.) The wrap is
  // seamless: the shader shows scene(tu), faded over the wrap's last seconds (tw) into scene(tu - tp), which is what it
  // shows once tu is back at 0. Each scene's motion is sin/cos of t times a speed (some at random speeds), so sampled at
  // 60 frames a second through two wraps, at speeds from 0.05 to 1.6: no frame may change by more than the motion itself
  // and the fade allow; and the clock the shader gets stays small (mediump)
  // (19 Dec 2026: each scene its own small program, drawn once at each of the two times, weighed and added up)
  ok(/void main\(\) \{ t = tu; /.test(sceneSrc) && /of \[\[sc\[0\], 1 - sc\[1\]\], \[sc\[0\] - sc\[2\], sc\[1\]\]\]\)/.test(meshSrc) && /gl\.uniform1f\(U\.tu, tu\)/.test(meshSrc),
    "Waves' scenes: drawn at tu, faded into tu - tp by tw");
  {
    const clockSrc = cut(meshSrc, /  const SCENE_WRAP = [^\n]*\n  function sceneClock\([\s\S]*?\n  \}\n/, "Waves' sceneClock");
    const sceneClock = new Function(clockSrc + "\nreturn sceneClock;")();
    let worst = 0, big = 0, at = 0;
    for (const f of [0.05, 0.27, 0.5, 0.7, 0.93, 1.2, 1.6]) {
      let prev = null;
      for (let k = 0; k <= 60 * 40; k++) for (const base of [580, 1180]) {
        const T = base + k / 60, [u, w, p] = sceneClock(T), m = (1 - w) * Math.sin(f * u) + w * Math.sin(f * (u - p));
        big = Math.max(big, Math.abs(u), w > 0 ? Math.abs(u - p) : 0);
        if (base === 580) { if (prev !== null) { const d = Math.abs(m - prev) - f / 60; if (d > worst) { worst = d; at = T; } } prev = m; }
      }
    }
    ok(worst < 0.02, `Waves' scenes: no jump at the clock's wrap (the most a frame changes beyond the motion: ${worst.toFixed(4)}, at ${at.toFixed(2)} s)`);
    ok(big <= 600, `Waves' scenes: the clock the shader gets stays within 600 s (${big.toFixed(1)})`);
  }
  ok(!/sin\(dot\(p, vec2\(127\.1, 311\.7\)\)\)/.test(meshSrc), "Waves: no sin() hash left in any of its shaders");
}
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
"""


def main():
    node = shutil.which("node")
    if not node:
        if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
            print("check_flowonce: no node here - skipped (STORMAMP_ALLOW_NO_NODE=1)")
            return 0
        print("check_flowonce: needs node (or set STORMAMP_ALLOW_NO_NODE=1)")
        return 1
    files = [os.path.join(STATIC, f) for f in ("vizset.js", "viz.js", "tvviz.js", "vizflow.js", "vizmesh.js")]
    r = subprocess.run([node, "-e", JS, *files], capture_output=True, text=True, encoding="utf-8")
    sys.stdout.write(r.stdout)
    sys.stderr.write(r.stderr)
    return r.returncode


if __name__ == "__main__":
    sys.exit(main())
