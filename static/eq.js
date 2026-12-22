"use strict";
// The equaliser (2026-11-10, the user): Settings › Equaliser…. Six bands (60 Hz low shelf, 150 Hz,
// 400 Hz, 1 kHz, 2.4 kHz peaks, 15 kHz high shelf), ±12 dB, presets or their own; turned down by
// the biggest boost so a boost can't clip. PS.eq = {on, preset, gains: [6 dB]}, kept with the
// other player settings (this device's).
// - A computer's browser: Web Audio (AudioGraph, which the visualiser listens to as well, viz.js).
// - The Android app: its own player (Equaliser.kt), sent the settings.
// - An iPhone or iPad (2026-11-16, the user: the same as the Android app where it can be):
//   Web Audio used to stop the moment the screen locked, which is why this was a computer's
//   thing. Safari's Audio Session API lets the page say its sound is playback - music, not a
//   click - and WebKit fixed the background bug in iOS 17.5, so it can work here now. Asked
//   for by feature, not by the browser's name, so a phone browser without it stays out.
// - Not any other phone's browser: playing through Web Audio there stops it in the background.

const EQ_BANDS = [[60, "60 Hz", "lowshelf"], [150, "150 Hz", "peaking"], [400, "400 Hz", "peaking"],
  [1000, "1 kHz", "peaking"], [2400, "2.4 kHz", "peaking"], [15000, "15 kHz", "highshelf"]];
const EQ_PRESETS = [
  ["flat", "Flat", [0, 0, 0, 0, 0, 0]],
  ["bass", "Bass Boost", [6, 4, 1, 0, 0, 0]],
  ["lessbass", "Bass Reducer", [-6, -4, -1, 0, 0, 0]],
  ["treble", "Treble Boost", [0, 0, 0, 1, 4, 6]],
  ["lesstreble", "Treble Reducer", [0, 0, 0, -1, -4, -6]],
  ["vocal", "Vocal Boost", [-2, -1, 1, 4, 3, 0]],
  ["loud", "Loudness", [5, 3, 0, -1, 1, 4]],
  ["rock", "Rock", [4, 2, -1, -1, 2, 4]],
  ["pop", "Pop", [-1, 1, 3, 3, 1, -1]],
  ["electronic", "Electronic", [5, 3, 0, -1, 2, 4]],
  ["hiphop", "Hip-Hop", [5, 4, 0, 1, 0, 2]],
  ["acoustic", "Acoustic", [3, 2, 1, 1, 2, 2]],
  ["spoken", "Spoken Word", [-4, -2, 1, 4, 3, -2]],
];
const eqGains = () => (Array.isArray(PS.eq?.gains) ? EQ_BANDS.map((_, i) => Math.max(-12, Math.min(12, +PS.eq.gains[i] || 0))) : [0, 0, 0, 0, 0, 0]);
const eqActive = () => !!PS.eq?.on && eqGains().some((g) => Math.abs(g) > 0.05);
// Tell the platform this is music: on an iPhone that's what keeps Web Audio going with the
// screen locked (and puts it on the lock screen). It also means the silent switch no longer
// mutes it and other apps' music stops - said plainly in the dialog, and it's theirs to turn on.
function eqSession() {
  try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch { /* (an older Safari) */ }
}
// where it can work: the app (if this version has it), a computer's browser, or a phone whose
// browser can hold a playback audio session (Safari 16.4 and up)
const eqPhoneOk = () => !!navigator.audioSession;
const eqHere = () => (window.PlaylistsApp ? !!window.PlaylistsApp.equaliser
  : !!window.AudioContext && (!isTouch() || eqPhoneOk()));

// A computer's browser: the songs through Web Audio, made the first time it's needed (the
// equaliser on, or the visualiser): each deck -> pre (the turn-down) -> the six filters -> out ->
// the speakers (and the visualiser's analyser).
const AudioGraph = (() => {
  let ctx = null, pre = null, out = null, filters = [];
  const web = !window.PlaylistsApp && !!window.AudioContext && (!isTouch() || eqPhoneOk());
  // (each deck has its own gain first: the volume on an iPhone, which ignores an element's (player.js applyVol))
  function get() {
    if (!ctx) {
      eqSession();                                   // (music, so a locked phone keeps playing it)
      ctx = new AudioContext();
      pre = ctx.createGain(); out = ctx.createGain();
      filters = EQ_BANDS.map(([f, , type]) => {
        const b = ctx.createBiquadFilter();
        b.type = type; b.frequency.value = f;
        if (type === "peaking") b.Q.value = 1;
        return b;
      });
      let n = pre;
      for (const b of filters) { n.connect(b); n = b; }
      n.connect(out); out.connect(ctx.destination);
      for (const dk of decks) {
        const g = ctx.createGain();
        ctx.createMediaElementSource(dk.el).connect(g);
        g.connect(pre);
        if (volByGraph) dk.gain = g;
        dk.el.addEventListener("play", () => { if (ctx.state !== "running") ctx.resume().catch(() => {}); });
      }
      set(true);
      decks.forEach(applyVol);                        // (the volume as it is, now through the gains)
    }
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    return { ctx, out };
  }
  // the filters as the settings say (gently, so dragging a slider doesn't click)
  function set(now) {
    if (!ctx) { if (web && eqActive()) get(); return; }
    const g = eqActive() ? eqGains() : [0, 0, 0, 0, 0, 0], t = ctx.currentTime, k = now ? 0.001 : 0.03;
    filters.forEach((b, i) => b.gain.setTargetAtTime(g[i], t, k));
    pre.gain.setTargetAtTime(10 ** (-Math.max(0, ...g) / 20), t, k);
  }
  return { get, set, web, now: () => ctx && { state: ctx.state, pre: pre.gain.value, gains: filters.map((b) => +b.gain.value.toFixed(2)) } };   // (now: for checking)
})();
// (the app: just what it needs; the rest of its settings go with Settings' Save)
function eqApply() {
  AudioGraph.set();
  if (window.PlaylistsApp?.equaliser) window.PlaylistsApp.settings(JSON.stringify({ eq: { on: eqActive(), gains: eqGains() } }));
}
setTimeout(() => { if (eqActive()) eqApply(); }, 0);   // (the page opening with it on)

// Settings › Equaliser…
async function eqDialog() {
  const was = PS.eq ? JSON.parse(JSON.stringify(PS.eq)) : null;
  PS.eq = { on: !!was?.on, preset: was?.preset || "flat", gains: eqGains() };
  const presetOf = (g) => EQ_PRESETS.find(([, , p]) => p.every((x, i) => x === g[i]))?.[0] || "custom";
  const body = await dialog("Equaliser", `<div class="eq">
    <label class="set-row"><span class="set-text"><b id="eqState">${PS.eq.on ? "On" : "Off"}</b><small>Shapes the sound of everything this ${window.PlaylistsApp ? "app" : "browser"} plays.</small></span>
      <input type="checkbox" class="switch" id="eqOn" ${PS.eq.on ? "checked" : ""}></label>
    <div class="eq-pre"><select id="eqPreset">${EQ_PRESETS.map(([id, name]) => `<option value="${id}">${name}</option>`).join("")}<option value="custom">Your Own</option></select>
      <button type="button" class="ghost" id="eqFlat">Reset</button></div>
    <div class="eq-bands">${EQ_BANDS.map(([, label], i) => `<div class="eq-band"><span class="eq-db" id="eqDb${i}"></span>` +
      `<input type="range" class="eq-sl" min="-12" max="12" step="1" data-i="${i}" aria-label="${label}"><span class="eq-f">${label}</span></div>`).join("")}</div>
    <p class="muted small">Drag the bars, or pick a preset. You hear it as you go; Cancel puts it back.${window.PlaylistsApp ? "" : isTouch() ? " Only on this device: each one has its own." : " Only on this computer: each device has its own."}</p>
    ${!window.PlaylistsApp && isTouch() ? `<p class="muted small">On a phone the sound goes through the browser's own mixer to do this: the silent switch stops muting it, and other apps' music gives way to it. If anything ever goes quiet after you've been in another app, turn this off.</p>` : ""}
  </div>`, {
    ok: "Done",
    onOpen: (b) => {
      const sl = [...b.querySelectorAll(".eq-sl")], sel = b.querySelector("#eqPreset"), on = b.querySelector("#eqOn");
      let timer = 0;
      const soon = () => { clearTimeout(timer); timer = setTimeout(eqApply, 60); };
      const paint = () => {
        const g = PS.eq.gains;
        sl.forEach((s, i) => { s.value = g[i]; b.querySelector(`#eqDb${i}`).textContent = `${g[i] > 0 ? "+" : ""}${g[i]}`; });
        sel.value = presetOf(g);
        b.querySelector(".eq-bands").classList.toggle("off", !PS.eq.on);
        b.querySelector("#eqState").textContent = PS.eq.on ? "On" : "Off";
      };
      for (const s of sl) s.oninput = () => { PS.eq.gains[+s.dataset.i] = +s.value; if (!PS.eq.on) on.checked = PS.eq.on = true; paint(); soon(); };
      sel.onchange = () => {
        const p = EQ_PRESETS.find(([id]) => id === sel.value);
        if (!p) return;
        PS.eq.gains = p[2].slice(); PS.eq.on = on.checked = true; paint(); soon();
      };
      b.querySelector("#eqFlat").onclick = () => { PS.eq.gains = [0, 0, 0, 0, 0, 0]; paint(); soon(); };
      on.onchange = () => { PS.eq.on = on.checked; paint(); soon(); };
      paint();
    },
  });
  if (!body) { PS.eq = was; eqApply(); return; }      // Cancel: as it was
  PS.eq.preset = presetOf(PS.eq.gains);
  saveSettings();
  eqApply();
  toast(eqActive() ? `Equaliser on: ${EQ_PRESETS.find(([id]) => id === PS.eq.preset)?.[1] || "your own"}` : "Equaliser off");
}
