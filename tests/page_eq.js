// The equaliser's page logic (static/eq.js), with the real code cut out of the file and run against stand-ins:
// a fake Web Audio graph, a fake dialog and the player settings (PS). Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "eq.js"), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const close = (a, b) => Math.abs(a - b) < 1e-6;

const code = cut(src, "const EQ_BANDS", "\n})();\n// (the app: just what it needs", "eq.js's bands to AudioGraph") + "\n})();\n" +
  cut(src, "// (the app: just what it needs", "setTimeout(() => { if (eqActive())", "eq.js's eqApply") +
  cut(src + "\n//END", "// Settings › Equaliser…", "\n//END", "eq.js's dialog");

// a fake Web Audio graph: just what AudioGraph touches
function fakeAudio(env) {
  const param = (v) => ({ value: v, setTargetAtTime(x) { this.value = x; } });
  const node = (kind) => ({ kind, to: [], connect(n) { this.to.push(n); return n; } });
  return class AudioContext {
    constructor() { env.contexts.push(this); this.state = "running"; this.currentTime = 0; this.destination = node("speakers"); }
    createGain() { const n = node("gain"); n.gain = param(1); env.gainNodes.push(n); return n; }
    createBiquadFilter() { const n = node("filter"); env.filters.push(n); n.type = ""; n.frequency = param(350); n.Q = param(0.7); n.gain = param(0); return n; }
    createMediaElementSource(el) { return node("source:" + el.name); }
    resume() { return Promise.resolve(); }
  };
}

function load({ eq, app, touch = false, audioSession = false, web = true } = {}) {
  const env = { contexts: [], filters: [], gainNodes: [], sent: [], toasts: [], saved: 0, timers: [], PS: { eq } };
  env.window = {};
  if (app) env.window.PlaylistsApp = { equaliser: app === "eq", settings: (j) => env.sent.push(JSON.parse(j)) };
  if (web) env.window.AudioContext = fakeAudio(env);
  env.navigator = audioSession ? { audioSession: { type: "auto" } } : {};
  env.isTouch = () => touch;
  env.decks = [{ el: { name: "a", addEventListener() {} } }, { el: { name: "b", addEventListener() {} } }];
  env.volByGraph = false;
  env.applyVol = () => {};
  env.AudioContext = env.window.AudioContext;
  env.setTimeout = (f, ms) => { env.timers.push(f); return env.timers.length; };
  env.clearTimeout = () => {};
  env.toast = (m) => env.toasts.push(m);
  env.saveSettings = () => { env.saved++; };
  env.dialog = async (title, html, opt) => {
    const b = fakeDialogBody();
    opt.onOpen(b);
    env.act?.(b);
    return env.cancel ? null : b;
  };
  const names = Object.keys(env).filter((n) => !["contexts", "filters", "gainNodes", "sent", "toasts", "saved", "timers", "act", "cancel"].includes(n));
  const got = new Function(...names, code + "\nreturn { EQ_BANDS, EQ_PRESETS, eqGains, eqActive, eqHere, AudioGraph, eqApply, eqDialog };")(
    ...names.map((n) => env[n]));
  return Object.assign(env, got);
}

function fakeDialogBody() {
  const el = (x = {}) => Object.assign({ value: "", checked: false, textContent: "", classList: { off: false, toggle(c, v) { this[c] = v; } } }, x);
  const sl = Array.from({ length: 6 }, (_, i) => el({ dataset: { i: String(i) } }));
  const parts = { "#eqPreset": el(), "#eqOn": el(), "#eqState": el(), "#eqFlat": el(), ".eq-bands": el() };
  for (let i = 0; i < 6; i++) parts["#eqDb" + i] = el();
  return { sl, parts, querySelectorAll: (q) => (q === ".eq-sl" ? sl : []), querySelector: (q) => parts[q] };
}

(async () => {
  console.log("Bands and presets");
  {
    const E = load();
    ok(E.EQ_BANDS.map((b) => b[0]).join() === "60,150,400,1000,2400,15000", "six bands: 60, 150, 400 Hz, 1 kHz, 2.4 kHz, 15 kHz");
    ok(E.EQ_BANDS[0][2] === "lowshelf" && E.EQ_BANDS[5][2] === "highshelf" && E.EQ_BANDS.slice(1, 5).every((b) => b[2] === "peaking"),
      "the lowest is a low shelf, the highest a high shelf, the four between are peaks");
    ok(E.EQ_PRESETS.every(([, , g]) => g.length === 6 && g.every((x) => Number.isInteger(x) && x >= -12 && x <= 12)),
      "every preset has six whole-number settings within plus or minus 12 dB");
    const ids = E.EQ_PRESETS.map((p) => p[0]), shapes = E.EQ_PRESETS.map((p) => p[2].join());
    ok(new Set(ids).size === ids.length && !ids.includes("custom"), "preset names are all different (and none is called custom)");
    ok(new Set(shapes).size === shapes.length, "no two presets have the same settings (so a setting names one preset)");
    ok(E.EQ_PRESETS[0][0] === "flat" && E.EQ_PRESETS[0][2].every((x) => x === 0), "the first preset is Flat: all at 0");
  }

  console.log("Settings read safely");
  {
    ok(load({ eq: undefined }).eqGains().join() === "0,0,0,0,0,0", "no equaliser setting at all: all six at 0");
    ok(load({ eq: { on: true, gains: "loud" } }).eqGains().join() === "0,0,0,0,0,0", "a setting that isn't a list: all at 0");
    ok(load({ eq: { on: true, gains: [40, -40, "x", null, 3.5] } }).eqGains().join() === "12,-12,0,0,3.5,0",
      "too big or small is held to plus or minus 12; nonsense or missing is 0");
    ok(!load({ eq: { on: false, gains: [6, 0, 0, 0, 0, 0] } }).eqActive(), "switched off: not in use, whatever the bars say");
    ok(!load({ eq: { on: true, gains: [0, 0.04, 0, -0.04, 0, 0] } }).eqActive(), "switched on but all (near enough) flat: not in use");
    ok(load({ eq: { on: true, gains: [0, 0, -3, 0, 0, 0] } }).eqActive(), "switched on with a cut: in use");
  }

  console.log("Where it can work");
  {
    ok(load({ app: "eq" }).eqHere() && !load({ app: "old" }).eqHere(), "the Android app: only if this app version has an equaliser");
    ok(load({}).eqHere(), "a computer's browser with Web Audio: yes");
    ok(!load({ web: false }).eqHere(), "a browser without Web Audio: no");
    ok(!load({ touch: true }).eqHere() && load({ touch: true, audioSession: true }).eqHere(),
      "a phone's browser: only one that can hold a playback audio session");
    ok(!load({ app: "eq" }).AudioGraph.web, "the app never sends its sound through the page's Web Audio");
  }

  console.log("The sound itself");
  {
    const E = load({ eq: { on: true, gains: [6, 4, 1, 0, -2, 3] } });
    E.AudioGraph.set();
    ok(E.contexts.length === 1, "turned on in a browser: the sound graph is made");
    const now = E.AudioGraph.now();
    ok(now.gains.join() === "6,4,1,0,-2,3", "each band set to its own setting");
    ok(close(now.pre, 10 ** (-6 / 20)), "turned down by the biggest boost (6 dB), so a boost can't clip");
  }
  {
    const E = load({ eq: { on: true, gains: [3, 0, 0, 0, 0, 0] } });
    const { ctx, out } = E.AudioGraph.get();
    // follow the chain from the speakers' feed backwards: out -> speakers, and filters in band order
    ok(out.to.includes(ctx.destination), "the end of the chain goes to the speakers");
    E.AudioGraph.set(true);
    const now = E.AudioGraph.now();
    ok(now.gains.length === 6 && now.state === "running", "six filters in the chain");
    E.PS.eq.on = false; E.AudioGraph.set();
    const off = E.AudioGraph.now();
    ok(off.gains.every((g) => g === 0) && close(off.pre, 1), "switched off: every band at 0 and nothing turned down");
    E.PS.eq = { on: true, gains: [-6, -4, -1, 0, 0, 0] }; E.AudioGraph.set();
    ok(close(E.AudioGraph.now().pre, 1), "only cuts: nothing turned down (there's no boost to clip)");
  }
  {
    // the chain itself: each deck -> its own gain -> the turn-down -> the six filters in order -> out -> speakers
    const E = load({ eq: { on: true, gains: [1, 1, 1, 1, 1, 1] } });
    const { ctx, out } = E.AudioGraph.get();
    const [pre] = E.gainNodes, f = E.filters;
    ok(f.length === 6 && f.every((b, i) => b.type === E.EQ_BANDS[i][2] && b.frequency.value === E.EQ_BANDS[i][0]),
      "each filter is its band's kind, at its band's frequency");
    ok(f.every((b) => (b.type === "peaking" ? b.Q.value === 1 : b.Q.value === 0.7)), "the peaks are given a width (Q) of 1; the shelves left as they are");
    ok(pre.to[0] === f[0] && f.every((b, i) => b.to[0] === (f[i + 1] || out)) && out.to[0] === ctx.destination,
      "the sound goes through the turn-down, then the six bands in order, then out to the speakers");
    const deckGains = E.gainNodes.filter((g) => g !== pre && g !== out);
    ok(deckGains.length === 2 && deckGains.every((g) => g.to[0] === pre), "both decks (the song and the next) go through it");
    E.AudioGraph.get();
    ok(E.contexts.length === 1, "asked again: the same graph, not a second one");
  }
  {
    const E = load({ eq: { on: false, gains: [0, 0, 0, 0, 0, 0] } });
    E.AudioGraph.set();
    ok(E.contexts.length === 0, "off and flat: no sound graph made (the browser plays as it always has)");
  }

  console.log("The Android app is told");
  {
    const E = load({ app: "eq", eq: { on: true, gains: [20, 0, 0, 0, 0, -1] } });
    E.eqApply();
    ok(E.sent.length === 1 && E.sent[0].eq.on === true && E.sent[0].eq.gains.join() === "12,0,0,0,0,-1",
      "it gets switched-on and the six settings, held within plus or minus 12");
    ok(E.contexts.length === 0, "...and no Web Audio is made in the app");
    E.PS.eq = { on: true, gains: [0, 0, 0, 0, 0, 0] };
    E.eqApply();
    ok(E.sent[1].eq.on === false, "on but flat: the app is told it's off");
  }

  console.log("Settings › Equaliser…");
  {
    const E = load({ eq: { on: false, gains: [0, 0, 0, 0, 0, 0] } });
    E.act = (b) => { b.parts["#eqPreset"].value = "rock"; b.parts["#eqPreset"].onchange(); };
    await E.eqDialog();
    ok(E.PS.eq.on && E.PS.eq.preset === "rock" && E.PS.eq.gains.join() === "4,2,-1,-1,2,4", "picking a preset: its settings, switched on, saved as that preset");
    ok(E.saved === 1 && E.toasts.at(-1) === "Equaliser on: Rock", "...saved once, and said so by name");
    const presetGains = E.EQ_PRESETS.find((p) => p[0] === "rock")[2];
    E.PS.eq.gains[0] = 9;
    ok(presetGains[0] === 4, "changing the bars afterwards doesn't change the preset itself");
  }
  {
    const E = load({ eq: { on: false, gains: [0, 0, 0, 0, 0, 0] } });
    E.act = (b) => { b.sl[3].value = "5"; b.sl[3].oninput(); };
    await E.eqDialog();
    ok(E.PS.eq.on && E.PS.eq.preset === "custom" && E.PS.eq.gains[3] === 5, "dragging a bar while off: switched on, kept as their own");
    ok(E.toasts.at(-1) === "Equaliser on: your own", "...and said so");
  }
  {
    const E = load({ eq: { on: true, preset: "bass", gains: [6, 4, 1, 0, 0, 0] } });
    E.act = (b) => { b.sl[0].value = "-3"; b.sl[0].oninput(); b.parts["#eqPreset"].value = "pop"; b.parts["#eqPreset"].onchange(); };
    E.cancel = true;
    await E.eqDialog();
    ok(E.PS.eq.preset === "bass" && E.PS.eq.gains.join() === "6,4,1,0,0,0" && E.saved === 0, "Cancel: put back as it was, nothing saved");
  }
  {
    const E = load({ eq: { on: true, preset: "bass", gains: [6, 4, 1, 0, 0, 0] } });
    E.act = (b) => { b.parts["#eqFlat"].onclick(); };
    await E.eqDialog();
    ok(E.PS.eq.preset === "flat" && !E.eqActive() && E.toasts.at(-1) === "Equaliser off", "Reset: all at 0, and that counts as off");
  }
  {
    const E = load({ eq: { on: true, gains: [2, 2, 2, 2, 2, 2] } });
    E.act = (b) => { b.parts["#eqOn"].checked = false; b.parts["#eqOn"].onchange(); };
    await E.eqDialog();
    ok(E.PS.eq.on === false && E.PS.eq.gains.join() === "2,2,2,2,2,2" && E.toasts.at(-1) === "Equaliser off",
      "switched off: the bars are kept for next time, and it says off");
  }
  {
    const E = load({ eq: { on: true, gains: [99, 0, 0, 0, 0, 0] } });
    E.act = () => {};
    await E.eqDialog();
    ok(E.PS.eq.gains[0] === 12, "a saved setting out of range is held to 12 when the dialog opens");
  }

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
