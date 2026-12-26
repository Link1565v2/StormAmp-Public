// Visualisers To Show (2026-11-26): each visualiser can be turned off in Settings › Visualisers.
// One turned off isn't in the dropdown, a tap (or OK on a TV) passes it over, the one in use moves on
// to the next one on, and never are they all off.
//
// This runs the real static/vizset.js (the switches' defaults, vizOn, vizNextOn, VizCfg) in a bare
// context, and cuts the real dropdown and tap code out of static/viz.js and the TV's step code out
// of static/tvviz.js, run against stand-ins. No browser, no network.
//
// Run by tests/run_all.py (check_viz_shown.py).
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", "static", f), "utf8");
let bad = 0;
const ok = (cond, what) => { console.log((cond ? "ok    " : "FAIL  ") + what); if (!cond) bad++; };
const cut = (src, a, b, what) => {
  const i = src.indexOf(a), j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return src.slice(i, j);
};

// a fresh vizset.js: saved is what this device kept (ppe.vizSet), extra a visualiser added to VIZ_STYLES
function load(saved, extra) {
  let src = read("vizset.js");
  // (Christian Visualisers And Themes on here, so Psalms counts as the others do; off: its own part below)
  if (src.indexOf("  christian: false,") < 0) throw new Error("vizset.js's christian default isn't where this harness turns it on");
  src = src.replace("  christian: false,", "  christian: true,");
  if (extra) {
    const a = '["waves", "Waves"]];';
    const at = src.indexOf(a, src.indexOf("const VIZ_STYLES = "));
    if (src.indexOf("const VIZ_STYLES = ") < 0 || at < 0) throw new Error("VIZ_STYLES doesn't end the way this harness adds to it");
    src = src.slice(0, at) + '["waves", "Waves"], ' + JSON.stringify(extra) + "];" + src.slice(at + a.length);
  }
  const store = { "ppe.vizSet": saved ? JSON.stringify(saved) : null };
  const ctx = { console, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } }, setTimeout: () => 0, clearTimeout: () => {} };
  vm.createContext(ctx);
  vm.runInContext(src + "\n;this.VIZ_STYLES = VIZ_STYLES; this.VIZ_GL = VIZ_GL; this.VizCfg = VizCfg; this.vizOn = vizOn; this.vizNextOn = vizNextOn;", ctx);
  vm.runInContext(read("vizqual.js"), ctx);
  vm.runInContext("var VIZ_THEMES = [];\n" + read("vizpick.js"), ctx);   // (the visualiser menu's items: vizPickTree)
  return ctx;
}

// ---- the switches themselves (vizset.js)
{
  const z = load();
  const ids = z.VIZ_STYLES.map((s) => s[0]);
  ok(JSON.stringify(Object.keys(z.VizCfg.c.shown)) === JSON.stringify(ids), "a switch for every visualiser in VIZ_STYLES, in its order (" + ids.length + ")");
  for (const want of ["flow", "waves", "storm", "stars", "scope", "lava", "pipes", "vapor", "psalm", "bars", "spikes", "mist", "fire", "gazer"])
    ok(z.VizCfg.c.shown[want] === true && z.vizOn(want), want + " has a switch, on to start with");
  const y = load(null, ["newviz", "New Viz"]);
  ok(y.VizCfg.c.shown.newviz === true && y.vizOn("newviz"), "a visualiser added to VIZ_STYLES gets its switch, on");
  const old = load({ every: 20, bars: { colour: "fire" } }, ["newviz", "New Viz"]);
  ok(old.VizCfg.c.every === 20 && ids.concat("newviz").every((s) => old.vizOn(s)), "settings saved before the switches: every one on, the rest kept");
  const kept = load({ shown: { storm: false } }, ["newviz", "New Viz"]);
  ok(!kept.vizOn("storm") && kept.vizOn("newviz") && kept.vizOn("bars"), "one turned off and saved stays off; one added later is on");
}
{
  ok(load().vizNextOn("waves") === "aqua", "after Waves, round to the start: Aquarium, first A to Z (2026-12-26)");
  const z = load();
  let told = 0;
  z.VizCfg.onChange(() => { told++; });
  z.VizCfg.take({ shown: { aqua: false, slice: false, bounce: false, spikes: false, psalm: false, nonsense: false } });   // (and Bouncing Logo, 2026-12-26: after Bars)   // (Aquarium off, 2026-12-26: it comes before Bars A to Z, and these go round to Bars)
  ok(told === 1, "the person's settings from the server tell viz.js and tvviz.js");
  ok(!z.vizOn("spikes") && !z.vizOn("psalm") && z.vizOn("bars"), "the server's switches taken: Spikes and Psalms off, Bars on");
  ok(!("nonsense" in z.VizCfg.c.shown), "a switch for no visualiser isn't taken");
  z.VizCfg.take({ shown: { bars: "no" } });
  ok(z.vizOn("bars"), "a switch of the wrong kind isn't taken");
  z.VizCfg.c.shown.bars = false; z.VizCfg.save();
  ok(told === 3, "a change saved here tells them too");
  ok(z.vizNextOn("bars") === "fire", "after Bars (off): Fire");
  ok(z.vizNextOn("pipes") === "gazer" && z.vizNextOn("gazer") === "stars", "after Pipes, with Psalms and Spikes off: Star Gazer, then Starfield");
  ok(z.vizNextOn("waves") === "fire", "after Waves, round to the start, Aquarium and Bars off: Fire");
  ok(z.vizNextOn(null) === "fire", "no one yet: the first one on");
  ok(z.vizNextOn("fire", (s) => s !== "flow" && s !== "waves" && s !== "pipes") === "lava", "no WebGL here: past Flow to Lava Lamp");
  ok(z.vizNextOn("scope", (s) => z.VIZ_GL.indexOf(s) < 0) === "stars", "...and past Pipes, Psalms, Spikes (off) and Star Gazer to Starfield");
  for (const s of z.VIZ_STYLES) z.VizCfg.c.shown[s[0]] = false;
  ok(z.VIZ_STYLES.every((s) => z.vizOn(s[0])), "every one off (another device, a hand-edited setting): all count as on, never none");
  ok(z.vizNextOn("bars") === "bounce", "and the tap goes on as usual (Bouncing Logo after Bars, 2026-12-26)");
  z.VizCfg.c.shown.waves = true;
  ok(z.vizNextOn("bars") === "waves" && z.vizNextOn("waves") === "waves", "only Waves on: every step lands on Waves");
}

// ---- viz.js: the dropdown, the taps, the one in use turned off
const VIZ = cut(read("viz.js"), "  let picked = false;", "  // A tap on the full-screen picture", "viz.js's dropdown and taps");
ok(/const works = \(s\) => vizOn\(s\) &&/.test(VIZ), "viz.js: works() asks vizOn first");
// (missing: visualisers whose file, read after launch, didn't come: viz.js's lateHas)
function web(z, init, gl, full, missing) {
  const f = vm.runInContext(`(function (INIT, GL, FULL, MISSING) {
    let on = true, style = INIT, startPending = false, raf = 0, isFull = FULL, toggled = 0, drawn = 0;
    const late = 2, lateHas = (s) => MISSING.indexOf(s) < 0;
    const pick = {}; let menuO = null;
    const VizPick = (b, o) => { menuO = o; return { refresh() {} }; }, VizTheme = { pinned: () => null, pin() {} }, whenLate = () => {};
    const setStyle = (s) => { startPending = false; style = s; };
    const toggle = () => { toggled++; }, draw = () => { drawn++; }, show = () => {};
    const setInterval = () => 0, sync = () => {}, window = {};   // (the menu's check for a controlled player, 9607011: not run here)
    const flowOk = () => GL, wavesOk = () => GL, pipesOk = () => GL, glWorks = () => GL;
    ${VIZ}
    return { get style() { return style; }, nextStyle, stepStyle, pickFill, tree: () => menuO.tree(), toggled: () => toggled, pickNow, setPicked: () => { picked = true; } };
  })`, z);
  return f(init, gl, full, missing || []);
}
// (the visualiser menu's top level, vizpick.js: the cover and the visualisers by their ids; Theme, a heading, left out)
// (audit 18 Dec: and Save A Picture, the menu's since 11 Dec (b60aec9), which this took for a visualiser, "shot")
const listed = (p) => p.tree().filter((it) => it.pick && it.pick.kind !== "resetall" && it.pick.kind !== "shot").map((it) => it.id.slice(2));   // (and Reset All, 2026-12-02, left out)
{
  const z = load({ shown: { aqua: false, slice: false, bounce: false, fire: false, psalm: false, waves: false } });
  // (A to Z since 2026-12-02, the user's: Aquarium (2026-12-26; off here), Bars, Fire, Flow, Lava Lamp, Maze (2026-12-05), Mist, Oscilloscope, Pipes, Psalms, Spikes,
  // Star Gazer (2026-12-19), Starfield, Thunderstorm, Vaporwave, Waves)
  const names = z.VIZ_STYLES.map((x) => x[1]);
  ok(names.join() === names.slice().sort((a, b) => a.localeCompare(b)).join(), "the visualisers A to Z (" + names.join(", ") + ")");
  const v = web(z, "bars", true, true);
  const l = listed(v);
  ok(l[0] === "off" && !l.includes("fire") && !l.includes("psalm") && !l.includes("waves") && l.includes("flow") && l.includes("storm"),
    "dropdown: the cover and the ones on, not Fire, Psalms or Waves (" + l.join(", ") + ")");
  ok(l.slice(1).join() === z.VIZ_STYLES.map((x) => x[0]).filter((x) => l.includes(x)).join(), "...in the order the taps and arrows go");
  v.nextStyle(); ok(v.style === "flow", "tap from Bars: Fire (off) passed over, Flow");
  for (let i = 0; i < 6; i++) v.nextStyle();
  ok(v.style === "spikes", "tapping on from Flow: past Psalms (off) to Spikes");
  for (let i = 0; i < 4; i++) v.nextStyle();
  ok(v.style === "vapor", "...on to Vaporwave");
  v.nextStyle(); ok(v.style === "bars", "full screen, tap from Vaporwave: Waves (off) passed over, round to Bars");
  v.stepStyle(1); ok(v.style === "flow", "Next Visualiser from Bars: Flow");
  v.stepStyle(-1); v.stepStyle(-1); ok(v.style === "vapor", "Previous Visualiser twice from Flow: Bars, then Vaporwave (Waves off)");
  v.stepStyle(-1); ok(v.style === "storm", "Previous Visualiser from Vaporwave: Thunderstorm");
}
{
  const z = load({ shown: { waves: false } });
  const v = web(z, "vapor", true, false);
  v.nextStyle(); ok(v.style === "vapor" && v.toggled() === 1, "not full screen, tap on Vaporwave with Waves off: to the cover, not to Waves");
}
{
  const z = load({ shown: { aqua: false, slice: false, bounce: false, fire: false } });
  const v = web(z, "flow", true, false);
  v.nextStyle(-1); ok(v.style === "bars" && v.toggled() === 0, "not full screen, a tap on the left of Flow: Fire (off) passed over, back to Bars");
  v.nextStyle(-1); ok(v.style === "bars" && v.toggled() === 1, "...and on the left of Bars, the first: to the cover");
}
{
  const z = load();
  const v = web(z, "storm", true, true);
  z.VizCfg.c.shown.storm = false; z.VizCfg.save();
  ok(v.style === "vapor", "the one in use turned off: on to the next one on (Vaporwave)");
  ok(!listed(v).includes("storm"), "and the dropdown filled again without it");
  z.VizCfg.c.shown.storm = true; z.VizCfg.save();
  ok(v.style === "vapor" && listed(v).includes("storm"), "turned on again: back in the dropdown, the one showing left as it is");
  z.VizCfg.take({ shown: { aqua: false, slice: false, vapor: false, waves: false } });
  ok(v.style === "bars", "turned off on another device (the server's settings): on past Waves (off), round to Bars");
}
{
  const z = load({ shown: { aqua: false, slice: false, bars: false, bounce: false, spikes: false, mist: false, fire: false, storm: false, stars: false, scope: false, lava: false, maze: false, vapor: false, psalm: false, pipes: false, gazer: false } });
  const v = web(z, "waves", false, true);
  v.setPicked(); v.pickFill();
  ok(listed(v).join() === "off", "only Flow and Waves on, no WebGL here: the dropdown has only the cover");
  z.VizCfg.c.shown.waves = false; z.VizCfg.save();
  ok(v.style === "flow", "Waves turned off, nothing on works here: Flow anyway (Bars shows in its place)");
}

{
  const z = load();
  const v = web(z, "storm", true, true, ["vapor"]);
  v.setPicked(); v.pickFill();
  ok(!listed(v).includes("vapor") && listed(v).includes("psalm") && listed(v).includes("storm"), "Vaporwave's file didn't come: not in the dropdown, the rest are");
  v.nextStyle(); ok(v.style === "waves", "...and a tap from Thunderstorm passes it over, to Waves");
  v.stepStyle(-1); ok(v.style === "storm", "...Previous Visualiser too");
}

// ---- tvviz.js: OK steps, and the one in use turned off
const TVW = cut(read("tvviz.js"), "  var works = function (s)", "  var glNow = ", "tvviz.js's works()");
const TVSTEP = cut(read("tvviz.js"), "  function step(by) {", "\n  // from the app:", "tvviz.js's step()");
ok(/vizOn\(s\) &&/.test(TVW), "tvviz.js: works() asks vizOn first");
{
  const z = load({ shown: { aqua: false, slice: false, scope: false, spikes: false } });
  const t = vm.runInContext(`(function () {
    var style = "mist", titled = null, isOpen = true, said = 0;
    var styles = VIZ_STYLES.map(function (s) { return s[0]; });
    var lsSet = function () {}, announce = function () { said++; }, told = function () {};   // (told: the app controlling the TV, 9607011)
    var flowOk = function () { return false; }, wavesOk = flowOk, pipesOk = flowOk, gazerOk = flowOk;
    ${TVW}
    ${TVSTEP}
    return { get style() { return style; }, step: step, said: function () { return said; } };
  })()`, z);
  t.step(1); ok(t.style === "psalm", "TV, OK on from Mist: Oscilloscope (off) and Pipes (no WebGL) passed over, Psalms");
  t.step(1); ok(t.style === "stars", "TV, on from Psalms: Spikes (off) and Star Gazer (no WebGL) passed over, Starfield");
  t.step(1); t.step(1); t.step(1); ok(t.style === "bars", "TV, on from Starfield: Thunderstorm, Vaporwave, past Waves (no WebGL), round to Bars");
  t.step(-1); ok(t.style === "vapor", "TV, back from Bars: Vaporwave");
  const n = t.said();
  z.VizCfg.take({ shown: { vapor: false } });
  ok(t.style === "bars" && t.said() === n + 1, "TV, the one showing turned off: on to the next one on that works here (Bars), its name shown");
}

// ---- Christian Visualisers And Themes off (the usual, 2026-12-01, the user's): Psalms nowhere, even switched on
{
  const z = load({ christian: false });
  ok(!z.vizOn("psalm") && z.vizOn("vapor") && z.vizOn("flow"), "Christian Visualisers And Themes off: Psalms isn't on, the rest are");
  ok(z.vizNextOn("pipes") === "spikes", "...on from Pipes: Psalms passed over, Spikes");
  for (const s of z.VIZ_STYLES) z.VizCfg.c.shown[s[0]] = s[0] === "psalm";
  ok(z.VIZ_STYLES.every(([s]) => (s === "psalm" ? !z.vizOn(s) : z.vizOn(s))), "...Psalms the only one switched on: the others count as on, never Psalms");
  const tree = z.vizPickTree({ on: true, style: "bars", works: () => true, cfg: z.VizCfg.c, pinned: [], auto: [] });
  ok(!tree.some((i) => i.id === "v:psalm"), "...and not in the visualiser menu");
}

console.log(bad ? `\n${bad} failed` : "\nall passed");
process.exit(bad ? 1 : 0);
