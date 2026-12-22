// The TV's visualisers (static/tvviz.js): one that can't be made here counts as not working and is passed over,
// tried once; before 2026-11-27 it threw out of every frame. The real code, cut from the file, against stand-ins.
"use strict";
const fs = require("fs"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "static", "tvviz.js"), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

const code = cut(src, "var glMake = ", "// (and not turned off in Settings", "tvviz.js's makers");
const make = (window) => new Function("window", "cvFlow", "cvWaves", "cvPipes", "flowGate", "cvStars",
  "var flow, waves, pipes, stars;\n" + code + "\nreturn { flowOk: flowOk, wavesOk: wavesOk, pipesOk: pipesOk, starsOk: starsOk, got: function () { return [flow, waves, pipes]; } };")(
  window, {}, {}, {}, () => true, {});

let made = 0;
const good = () => { made++; return { lost: () => false, gate() {} }; };
const throws = () => { made++; throw new ReferenceError("VizShapes is not defined"); };

// Starfield's own way for a TV (vizstars.js, 2026-12-19): used where it can be made; where it can't, vizscene.js's is drawn,
// so Starfield itself always works
ok(make({ VizStars: () => null }).starsOk() === false && make({ VizStars: good }).starsOk() === true && made === 1, "Starfield: the TV's own where WebGL's there, else the other");
made = 0;
ok(/style === "stars" && starsOk\(\) \? stars : null/.test(src) && !/s === "stars" \?/.test(cut(src, "var works = ", "// the one in use", "tvviz.js's works")), "...and never passed over for want of WebGL");
{
  const st = fs.readFileSync(path.join(__dirname, "..", "static", "vizstars.js"), "utf8").replace(/\/\/.*$/gm, "");
  ok(!/\?\.[a-z(\[]|\?\?|catch\s*\{|\.\.\./i.test(st), "vizstars.js: nothing Chrome 63 (the 2019 Samsung) can't read");
  ok(/vizstars\.js"><\/script>[\s\S]*tvviz\.js"/.test(fs.readFileSync(path.join(__dirname, "..", "static", "tv.html"), "utf8")), "tv.html loads it before tvviz.js");
  // run on stand-in WebGL: one draw a frame, however many stars, and no bad numbers
  let draws = 0, bad = 0, n = 0, clock = 0;
  const gl = new Proxy({ getProgramParameter: () => true, isContextLost: () => false, drawElements: (a, c) => { draws++; n = c / 6; }, bufferData: (t, d) => { if (d && d.length && d.some && d.some((x) => !isFinite(x))) bad++; } },
    { get: (o, k) => (k in o ? o[k] : /^[A-Z_]+$/.test(String(k)) ? 1 : () => ({})) });
  const VS = new Function("window", "performance", "VizCfg", "VizPal", fs.readFileSync(path.join(__dirname, "..", "static", "vizstars.js"), "utf8") + "\nreturn VizStars;")(
    { innerWidth: 1920 }, { now: () => clock }, { c: { stars: { colour: "theme:x", speed: 1 } } }, { at: () => [10, 200, 255] });
  const V = VS({ width: 1920, height: 1080, getContext: () => gl }), lv = new Float32Array(64).fill(0.5);
  for (let i = 0; i < 900; i++) { clock += i % 7 ? 33 : 120; V.draw(lv); }   // (late frames too)
  ok(draws === 900 && !bad && n > 200 && n <= 520, `vizstars.js: 900 frames, one draw each (${draws}), ${n} stars in the last, no bad numbers (${bad})`);
}

let v = make({ VizFlow: throws, VizMesh: good });
let r;
try { r = [v.flowOk(), v.flowOk(), v.flowOk()]; } catch (e) { r = "threw: " + e.message; }
ok(Array.isArray(r) && r.every((x) => x === false), "Flow that throws as it's made: not working, no error (" + r + ")");
ok(made === 1, "...and tried once, not every frame (" + made + ")");
ok(v.wavesOk() === true && v.wavesOk() === true && made === 2, "Waves beside it still works, made once");
ok(v.pipesOk() === false, "Pipes with no file here: not working");
v = make({ VizFlow: () => null, VizMesh: () => ({ lost: () => true }), VizPipes: good });
ok(v.flowOk() === false, "one that says it can't (null): not working");
ok(v.wavesOk() === false, "one whose WebGL is lost: not working");
ok(v.pipesOk() === true, "one that's made: working");

console.log(fails ? `\n${fails} failed` : "\nall good");
process.exit(fails ? 1 : 0);
