"use strict";
// Now Playing's visualiser: the music playing on this device, over the album art (the bars
// button at the top turns it on and off; remembered). Tapping the art goes round the cover,
// the visualisers A to Z (Bars, Fire, Flow ... Waves) and back to the cover (VIZ_STYLES; the dropdown by the
// button, or Settings › Visualisers, picks one straight away): Bars and the other 2D ones (vizclassic.js) over the
// dimmed art (the scenes, Thunderstorm to Lava Lamp, vizscene.js); Star Gazer (vizgazer.js: WebGL), the night sky turning; Pipes (vizpipes.js: WebGL), pipes growing through a 3D grid; Flow
// (vizflow.js: WebGL; where there's none, Bars only), shapes from the music trailing through
// a moving, colour-changing picture; and Waves (vizmesh.js: WebGL), a glowing wireframe mesh
// of the music flowing back, morphing from shape to shape as the camera turns round it.
// - In the browser it listens to the player's audio elements through Web Audio, set up the
//   first time it's shown (from then on, for that page, the music goes through it).
//   Not like that in phones' browsers: there Web Audio can stop the music on the lock screen.
// - In a phone's browser, only with Settings › Visualiser on this phone (experimental), and only
//   for songs playing from a copy on the phone (downloaded, or kept ahead): that copy is decoded
//   (once a song, to 32 kHz mono, or 44.1 or 48 if not) and measured where the player has got to, as Web Audio's
//   analyser would. Online, a library song's levels come from the server instead (2026-11-11: about
//   3 kB a second, worked out there the same way: nothing fetched twice, nothing decoded on the phone),
//   only while it shows; the server not giving them, its sound in pieces, else a small MP3. Nothing
//   else plays; the music itself never goes through Web Audio. Tidal songs and books, and songs
//   not on the phone while offline, show the art.
// - In the Android app the app's player measures it (Spectrum.kt), only while it shows.
// Music on another player (controlling one) shows the art as usual.
// Full screen (the button by the visualiser's, at the top): the visualiser over everything, with
// the song small in the bottom corner (its cover, title, artist and album): Settings › Visualisers ›
// Song Info In Full Screen, Always Show, Show At Start Of New Song (for How Long It Shows) or Always
// Hide; a tap always shows it for that while; a swipe down leaves full screen; a swipe left or right goes to the next song or
// the one before, and ← → (or the arrows bottom right) to the next visualiser or the one before, round
// and round; a long press, its settings; Esc, the button in the corner or Android's back button leave it. Where the browser
// (or the app, from 1.261106.0317) can, the screen's own full screen; else over the whole window.
// ---- swipes in full screen
// What a finger (or a mouse) let go after moving dx, dy (px) was: "across" (more than 50 px, mostly sideways: the next
// song or the one before), "down" (more than 80 px down, mostly downward: full screen closes, back to the screen it
// was opened over), or "" (a tap, a small slip, up, or a slant: nothing). A long press calls off the swipe before this.
function vizSwipe(dx, dy) {
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) return "across";
  if (dy > 80 && dy > Math.abs(dx) * 1.5) return "down";
  return "";
}
// The swipe down follows the finger (2026-11-26, the owner's choice): once it's gone more than 10 px down, mostly downward,
// the picture slides with it (and only down; across is then off for that swipe). Let go: it closes if it's gone more than
// 80 px and isn't being flicked back up (v, px/ms, as Now Playing's own swipe down: under -0.3), or on a flick down
// (over 0.5) of more than 30 px; else it springs back.
function vizDragStarts(dx, dy) { return dy > 10 && dy > Math.abs(dx) * 1.5; }
function vizDragShuts(dy, v) { return (dy > 80 && v > -0.3) || (dy > 30 && v > 0.5); }
// ---- end swipes
// ---- long press
// A finger held still on a visualiser: its settings. Safari on the iPhone never sends "contextmenu" for a touch
// (Android does, and a mouse's right-click), so the touch is timed here as well, and whichever comes first opens
// them, once. No browser check: where contextmenu comes first, the timer just stops. The finger moving, a second
// finger or the browser taking the touch (a scroll) calls it off; once it's opened, the rest of that touch is
// spent: no tap (player.js's iPhone taps leave a touch already handled alone), no swipe, no text selected.
function vizLongPress(els, { open, can, began }) {
  const MS = 600, SLOP = 10;
  let p = null, fired = false, heldAt = 0;
  const stop = () => { if (p) clearTimeout(p.timer); p = null; };
  const fire = () => {
    const el = p && p.el; stop();
    if (!el || !el.isConnected || el.hidden || !can()) return;
    fired = true;
    began();
    try { getSelection().removeAllRanges(); } catch (e) {}
    open();
  };
  const done = (ev) => {
    if (fired) { if (ev.type === "touchend" && ev.cancelable) ev.preventDefault(); if (!ev.touches.length) { fired = false; heldAt = Date.now(); } }
    else stop();
  };
  for (const el of els) {
    el.addEventListener("touchstart", (ev) => {
      stop();
      if (ev.touches.length !== 1) return;
      fired = false;
      const t = ev.touches[0];
      p = { el, x: t.clientX, y: t.clientY, timer: setTimeout(fire, MS) };
    }, { passive: true });
    el.addEventListener("touchmove", (ev) => {
      if (fired) { if (ev.cancelable) ev.preventDefault(); ev.stopPropagation(); return; }   // (not Now Playing's swipe down)
      const t = ev.touches[0];
      if (p && t && Math.hypot(t.clientX - p.x, t.clientY - p.y) > SLOP) stop();
    }, { passive: false });
    el.addEventListener("touchend", done, { passive: false });
    el.addEventListener("touchcancel", done);
    el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      if (fired) return;             // (the timer got there first)
      if (p) fire(); else open();    // (a finger; else a mouse's right-click, as ever)
    });
  }
  document.addEventListener("selectstart", (ev) => { if (p || fired) ev.preventDefault(); });
  return { justHeld: () => fired || Date.now() - heldAt < 500 };
}
// ---- end long press
const Viz = (() => {
  const A = window.StormAmpApp;
  const app = !!A?.spectrum;
  const desk = app || (!A && !isTouch() && !!window.AudioContext);
  const phone = !A && !desk && !!window.OfflineAudioContext;
  const pcmMode = () => !desk;                        // (measuring the song's copy: a phone's browser)
  const canNow = () => desk || (phone && !!PS.vizPhone);
  // Flow, Waves, Pipes, Vaporwave and Psalms, and the shapes Flow and Waves share: about 1.3 MB of code, read only
  // once Now Playing opens where a visualiser can show, never at launch (audit 2026-11-27, M21). The visualiser waits
  // for them (a moment, from the copy the app keeps); one that didn't come is as on a device it can't work on.
  // (review 2026-11-27: a file that fails is told from one that's come: what it holds "doesn't work here" (Bars in its
  // place, not in the dropdown), the rest show; it's asked for again the next time Now Playing opens, once each time.
  // And the wait has an end, LATE_WAIT: a file still coming then is as one that failed, till it comes.)
  const VIZ_LATER = ["vizshapes.js", "vizflow.js", "vizmesh.js", "vizvapor.js", "vizpsalm.js", "vizpipes.js", "vizmaze.js", "vizaqua.js", "vizbounce.js", "vizslice.js", "vizgazer.js"];
  const lateVer = (/\?v=\d+$/.exec((document.currentScript && document.currentScript.src) || "") || [""])[0];
  let late = typeof VizShapes !== "undefined" ? 2 : 0;    // (0 not asked, 1 coming, 2 here; already here: a page that has them)
  const lateWait = [], lateSt = {};                    // (lateSt, each file: 1 coming, 2 here, 3 it failed)
  const LATE_WAIT = 4000;
  let lateTimer = 0, lateTried = false;
  const lateComing = () => VIZ_LATER.some((f) => lateSt[f] === 1);
  const lateBad = () => VIZ_LATER.filter((f) => lateSt[f] === 3);
  if (late) for (const f of VIZ_LATER) lateSt[f] = 2;
  // whether the code a visualiser needs is here: its files read (the visualisers in the page from the start: always)
  const LATE_FOR = { flow: ["vizshapes.js", "vizflow.js"], waves: ["vizshapes.js", "vizmesh.js"], pipes: ["vizpipes.js"], vapor: ["vizvapor.js"], psalm: ["vizpsalm.js"], maze: ["vizmaze.js"], aqua: ["vizaqua.js"], bounce: ["vizbounce.js"], slice: ["vizslice.js"], gazer: ["vizgazer.js"] };
  const lateHas = (s) => !LATE_FOR[s] || LATE_FOR[s].every((f) => lateSt[f] === 2);
  // a file's come or failed (waited: the wait's up): once none is still coming, or the wait's up, the visualiser
  // shows with what's here; one that comes after that, or on a second try, is taken up then
  function lateLanded(waited) {
    if (late < 2 && lateComing() && !waited) return;
    clearTimeout(lateTimer); lateTimer = 0;
    if (late < 2 && typeof dlog === "function") dlog(lateComing() ? "viz files: still coming, not waited for" : lateBad().length ? `viz files: ${lateBad().join(", ")} didn't come` : "viz files read");
    late = 2;
    pickFill();
    for (const f of lateWait.splice(0)) f();
    if (raf) startNow();                               // (Default Visualiser, if it was one still coming)
    sync();
  }
  function lateAsk(f) {
    lateSt[f] = 1;
    const s = document.createElement("script");
    s.src = f + lateVer; s.async = false;              // (in order: the shapes before Flow and Waves)
    s.onload = () => { lateSt[f] = 2; lateLanded(); };
    s.onerror = () => { lateSt[f] = 3; try { s.remove(); } catch (e) {} lateLanded(); };
    document.head.appendChild(s);
  }
  function later() {
    if (late) return;
    late = 1; lateTried = true;
    for (const f of VIZ_LATER) lateAsk(f);
    lateTimer = setTimeout(() => lateLanded(true), LATE_WAIT);
  }
  // the ones that failed asked for again: once each time Now Playing opens, not while it stays open
  function lateRetry() {
    if (np.hidden) { lateTried = false; return; }
    if (lateTried || !canNow()) return;
    lateTried = true;
    for (const f of lateBad()) lateAsk(f);
  }
  const whenLate = (f) => { if (late === 2) return f(); lateWait.push(f); later(); };
  const BANDS = 64;                                   // 40 Hz to 16 kHz, evenly in pitch (as Spectrum.kt)
  let on = false;
  let style = "bars";
  try { on = localStorage.getItem("ppe.viz") === "1"; style = VIZ_STYLES.some(([v]) => v === localStorage.getItem("ppe.vizStyle")) ? localStorage.getItem("ppe.vizStyle") : "bars"; } catch {}
  let startPending = true;                            // (Default Visualiser: not yet shown since the app started)
  const startChoice = () => { const d = VizCfg.c.startStyle; return VIZ_STYLES.some(([v]) => v === d) && works(d) ? d : null; };   // ("last": none)
  let pcmTold = false;
  let raf = 0, ctx = null, an = null, buf = null, tbuf = null, edges = null, appOn = false, color = null, lastT = 0;
  const lv = new Float32Array(BANDS), pk = new Float32Array(BANDS), hold = new Float32Array(BANDS), vGain = new Float32Array(BANDS);
  const np = $("#np"), art = $("#npArt"), btn = $("#npViz");
  const cv = document.createElement("canvas");
  cv.className = "np-viz"; cv.hidden = true; cv.title = "Tap for the next look";
  art.after(cv);
  const g = cv.getContext("2d");
  const cvFlow = document.createElement("canvas");           // (a canvas is 2D or WebGL, not both)
  cvFlow.className = "np-viz np-viz-flow"; cvFlow.hidden = true; cvFlow.title = "Tap for the next look";
  cv.after(cvFlow);
  const cvWaves = document.createElement("canvas");
  cvWaves.className = "np-viz np-viz-flow"; cvWaves.hidden = true; cvWaves.title = "Tap for the next look";
  cvFlow.after(cvWaves);
  const cvPipes = document.createElement("canvas");
  cvPipes.className = "np-viz np-viz-flow"; cvPipes.hidden = true; cvPipes.title = "Tap for the cover";
  cvWaves.after(cvPipes);
  const cvGazer = document.createElement("canvas");
  cvGazer.className = "np-viz np-viz-flow"; cvGazer.hidden = true; cvGazer.title = "Tap for the next look";
  cvPipes.after(cvGazer);
  // a theme's effects (viztheme.js: snow, bats, fireworks...), over whichever it is (taps go through)
  const cvFx = document.createElement("canvas");
  cvFx.className = "np-viz np-viz-fx"; cvFx.hidden = true;
  cvGazer.after(cvFx);
  const gFx = cvFx.getContext("2d");
  // the visualiser's name, top left, for a moment when it changes or comes on
  const label = document.createElement("div");
  label.className = "np-viz-name"; label.hidden = true; label.setAttribute("aria-live", "polite");
  cvFx.after(label);
  let labelTimer = 0;
  const btnFull = $("#npVizFull");
  const btnPrev = $("#npVizPrev");                    // (back to the shape before: screens wide enough, style.css)
  const btnFit = $("#npVizFit");                      // (Thunderstorm: Whole Scene or Fill Screen)
  const btnNext = $("#npVizNext");                    // (Flow and Waves: on to their next shape now)
  // the menu by the button (vizpick.js): the cover (off), straight to one (only those that work here), its scenes, a theme
  const pick = $("#npVizPick");
  const full = document.createElement("div");
  full.className = "viz-full"; full.hidden = true;
  full.innerHTML = `<div class="vf-in"><div class="vf-song"><img class="vf-art" alt=""><div class="vf-text"><b class="vf-title"></b><span class="vf-artist"></span><span class="vf-album"></span></div></div>
    <button type="button" class="ghost icon vf-exit" aria-label="Leave full screen" title="Leave full screen (Esc)"><svg viewBox="0 0 24 24"><path d="M9 4v5H4M15 4v5h5M20 15h-5v5M4 15h5v5"/></svg></button>
    <button type="button" class="ghost icon vf-prev" aria-label="Previous Shape" title="Previous Shape"><svg viewBox="0 0 24 24"><path d="M18 5l-9 7 9 7zM6 5v14"/></svg></button>
    <button type="button" class="ghost icon vf-fit" aria-label="Adjust Picture" title="Adjust Picture" aria-pressed="true" hidden><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15l3.5-4 2.5 3 2-2 2 3"/></svg></button>
    <button type="button" class="ghost icon vf-next" aria-label="Next Shape" title="Next Shape"><svg viewBox="0 0 24 24"><path d="M6 5l9 7-9 7zM18 5v14"/></svg></button>
    <div class="vf-styles"><button type="button" class="ghost icon vf-style-prev" aria-label="Previous Visualiser" title="Previous Visualiser"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
    <button type="button" class="ghost icon vf-style-next" aria-label="Next Visualiser" title="Next Visualiser"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></div></div>`;
  // (.vf-in holds it all and is what slides with a swipe down: the full-screen element itself can't be moved while
  // it's the screen's own full screen, the browser holds it with transform: none !important - the Android app, 2026-11-26)
  const vin = full.querySelector(".vf-in");
  // the song's seek bar and Previous, Play / Pause, Next (fullctl.js): showing with the buttons, as they do (awake)
  vin.append(fullControls(() => awake()));
  document.body.append(full);
  fullControlsAdded(full);
  let isFull = false, screenFull = false, songKey = "", idleTimer = 0, swiped = 0;
  // the song in the corner: Always Show, Show At Start Of New Song or Always Hide (Settings › Visualisers › Song Info
  // In Full Screen); a tap always shows it for a while (How Long It Shows). vizInfoUntil, vizset.js.
  // bare (2026-12-19): everything put away by a tap (toggleAll below), the song too, whatever the setting, till a tap
  // brings it back (or a new song, in Show At Start Of New Song)
  let songShown = true, songUntil = 0, songTimer = 0, bare = false;
  // (ev: "enter", "song" or "tap"; none: the time's up, or the setting's changed)
  function songTo(ev) {
    const m = VizCfg.c.fullInfo, now = Date.now();
    if (ev === "enter" || ev === "tap" || (ev === "song" && m === "start")) bare = false;
    if (ev) songUntil = vizInfoUntil(songUntil, ev, m, now, VizCfg.c.fullInfoFor);
    songShown = !bare && vizInfoShown(songUntil, m, now);
    full.classList.toggle("no-song", !songShown);
    clearTimeout(songTimer);
    if (songShown && songUntil > now) songTimer = setTimeout(() => songTo(), songUntil - now + 20);
  }
  const hint = document.createElement("small");
  hint.className = "np-viz-hint"; hint.textContent = "Tap: hide or show everything · swipe: change song · swipe down: close";
  let themeTold;                                       // (the theme's name last shown on it)
  function announce() {
    const shown = (VIZ_GL.indexOf(style) >= 0 && !glNow()) || !lateHas(style) ? "bars" : style;   // (no WebGL here, or its file didn't come: Bars instead)
    themeTold = VizTheme.label();
    label.textContent = (VIZ_STYLES.find(([v]) => v === shown)?.[1] || "") + (themeTold && vizThemed(shown) ? ` · ${themeTold}` : "");
    if (isFull && !full.dataset.hinted) { full.dataset.hinted = "1"; label.append(hint); }   // (how, the first time this visit)
    Object.assign(label.style, isFull ? { left: "calc(18px + env(safe-area-inset-left))", top: "calc(14px + var(--sa-t, env(safe-area-inset-top)))" } : { left: `${artBox().left + 10}px`, top: `${artBox().top + 8}px` });
    label.classList.remove("fading"); label.hidden = false;
    clearTimeout(labelTimer);
    labelTimer = setTimeout(() => { label.classList.add("fading"); labelTimer = setTimeout(() => { label.hidden = true; }, 600); }, label.contains(hint) ? 3500 : 1800);
  }
  let flow, waves, pipes, gazer, bassAvg = 0, lastBeat = 0, titled = null;   // (titled: the song whose title Flow showed)
  const timed = (name, f) => { const t0 = performance.now(), r = f(); if (typeof dlog === "function") dlog(`viz set up ${name}: ${(performance.now() - t0).toFixed(0)} ms`); return r; };
  // Flow's title and cover once each play of a song (vizPlayNext, vizset.js): not again when the app comes back from
  // the background, the page is reloaded (the iPhone's web app, often) or Flow's switched away and back. Kept on the
  // device (ppe.flowSeen); D.play numbers each play in player.js (the Android app's player has none: by where in the song).
  const flowPage = Math.random().toString(36).slice(2);
  let flowRec = null, flowSaved = 0;
  try { flowRec = JSON.parse(localStorage.getItem("ppe.flowSeen")); } catch {}
  const flowSave = () => { flowSaved = Date.now(); try { localStorage.setItem("ppe.flowSeen", JSON.stringify(flowRec)); } catch {} };
  // (each frame Flow draws: true, a new play)
  function flowPlay(key) {
    const was = flowRec;
    let pos = 0; try { pos = +position() || 0; } catch {}
    flowRec = vizPlayNext(flowRec, { key, play: D && D.play != null ? D.play : null, page: flowPage, pos, now: Date.now() });
    if (flowRec !== was || Date.now() - flowSaved > 2000) flowSave();
    return flowRec !== was;
  }
  // (Flow's about to bring them in: not if they've been seen this play; seen once they're on screen)
  const flowGate = (visible) => { if (!flowRec) return true; if (flowRec.shown) return false; if (visible) { flowRec.shown = true; flowSave(); } return true; };
  // Flow, Waves and Pipes: made (flowOk...) only for the one showing, and the others let go (glLetGo: their GPU things freed,
  // their canvases shrunk), made again fresh when they're wanted (audit 2026-11-27, L29: all three had been made when
  // the dropdown opened and kept for good). null: made once and it couldn't be (no WebGL here, its shaders not taken,
  // or making it failed: glMake). One whose file hasn't come isn't tried (lateHas): it can be once it has.
  const glMake = (name, C, c) => timed(name, () => { try { return C(c, { fine: VizQual.fine() }) || null; } catch (e) { console.warn(`${name} visualiser:`, e); if (typeof dlog === "function") dlog(`viz: ${name} couldn't be made (${(e && e.message) || e})`); return null; } });
  const flowOk = () => { if (flow === undefined) { if (late < 2) { later(); return false; } if (glLost.flow || !lateHas("flow")) return false; flow = glMake("flow", VizFlow, cvFlow); flow?.watchShape?.((k) => shapeSaid(VIZ_NAMES.shapes[k])); flow?.gate?.(flowGate); } return !!flow && !flow.lost(); };
  const wavesOk = () => { if (waves === undefined) { if (late < 2) { later(); return false; } if (glLost.waves || !lateHas("waves")) return false; waves = glMake("waves", VizMesh, cvWaves); waves?.watchShape?.((k) => shapeSaid(VIZ_NAMES.waveShapes[k])); waves?.gate?.(flowGate); } return !!waves && !waves.lost(); };
  // the WebGL one showing (where it works), else null (Bars)
  // where the art is, to the fraction of a pixel (a phone's layout isn't in whole pixels, and the
  // offset sizes are rounded: a sliver of the art showed past the visualiser), in its offsetParent's terms
  function artBox() {
    const p = art.offsetParent;
    if (!p) return { left: art.offsetLeft, top: art.offsetTop, width: art.offsetWidth, height: art.offsetHeight };
    const a = art.getBoundingClientRect(), r = p.getBoundingClientRect();
    return { left: a.left - r.left - p.clientLeft + p.scrollLeft, top: a.top - r.top - p.clientTop + p.scrollTop, width: a.width, height: a.height };
  }
  const pipesOk = () => { if (pipes === undefined) { if (late < 2) { later(); return false; } if (glLost.pipes || !lateHas("pipes")) return false; pipes = glMake("pipes", VizPipes, cvPipes); } return !!pipes && !pipes.lost(); };
  const gazerOk = () => { if (gazer === undefined) { if (late < 2) { later(); return false; } if (glLost.gazer || !lateHas("gazer")) return false; gazer = glMake("gazer", VizGazer, cvGazer); } return !!gazer && !gazer.lost(); };   // (Star Gazer, 2026-12-19)
  const glNow = () => (style === "flow" && flowOk() ? flow : style === "waves" && wavesOk() ? waves : style === "pipes" && pipesOk() ? pipes : style === "gazer" && gazerOk() ? gazer : null);
  // whether one of them can show here, without making it (the dropdown, the taps, the next one on): WebGL here at all
  // (asked once, on a canvas of its own, let go at once), and not one that couldn't be made, or whose WebGL is lost
  let glAny;
  function glWorks(s) {
    if (late < 2) return false;                        // (not asked for here: this runs at launch. sync() does, once Now Playing's open)
    const v = s === "flow" ? flow : s === "waves" ? waves : s === "gazer" ? gazer : pipes;
    if (v === null || glLost[s] || !lateHas(s)) return false;
    if (v) return !v.lost();
    if (glAny === undefined) {
      try { const x = document.createElement("canvas").getContext("webgl"); glAny = !!x; x?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { glAny = false; }
    }
    return glAny;
  }
  // the ones not showing (now: the one that is, or none) let go: made again, fresh, when they're wanted. Not the one
  // that showed last, though (review 2026-11-27: Waves takes a third of a second to make, more on a phone, and was
  // made again after every other visualiser, half a minute away, or the screen locked): it's kept till another of
  // the three shows, or its WebGL is lost. So never more than one kept besides the one showing.
  let glLast;
  function glLetGo(now) {
    if (now) glLast = now;
    const keep = now || glLast;
    if (flow && flow !== keep) { flow.free?.(); flow = undefined; titled = null; }   // (made again: its title and cover handed to it again)
    if (waves && waves !== keep) { waves.free?.(); waves = undefined; }
    if (pipes && pipes !== keep) { pipes.free?.(); pipes = undefined; }
    if (gazer && gazer !== keep) { gazer.free?.(); gazer = undefined; }
  }
  let glTimer = 0;
  // The GPU taking a canvas back (a driver reset, a phone short of memory, too many pages with WebGL): Bars shows in its
  // place meanwhile (preventDefault: so it's given back), and once it is, a fresh one's made (the old one's things went with it)
  const glLost = {};
  for (const [s, c] of [["flow", cvFlow], ["waves", cvWaves], ["pipes", cvPipes], ["gazer", cvGazer]]) {
    c.addEventListener("webglcontextlost", (ev) => { ev.preventDefault(); glLost[s] = true; if (typeof dlog === "function") dlog(`viz: ${s} lost its WebGL`); });
    c.addEventListener("webglcontextrestored", () => {
      glLost[s] = false;
      const old = s === "flow" ? flow : s === "waves" ? waves : s === "gazer" ? gazer : pipes;
      try { old?.free?.(); } catch (e) {}              // (its things went with the WebGL; what it kept track of, and its pictures still coming, let go)
      if (old && old === glLast) glLast = undefined;
      if (s === "flow") { flow = undefined; titled = null; } else if (s === "waves") waves = undefined; else if (s === "gazer") gazer = undefined; else pipes = undefined;
      if (typeof dlog === "function") dlog(`viz: ${s} has its WebGL back`);
      pickFill(); nextShown();
      if (raf) draw();
    });
  }

  function webAudio() {
    if (!ctx) {
      const g = AudioGraph.get();   // (the songs through Web Audio, the equaliser too: eq.js)
      ctx = g.ctx;
      an = ctx.createAnalyser();
      an.fftSize = 4096; an.smoothingTimeConstant = 0; an.minDecibels = -100; an.maxDecibels = 0;
      buf = new Float32Array(an.frequencyBinCount);
      tbuf = new Float32Array(an.fftSize);
      g.out.connect(an);
      edges = edgesFor(an.fftSize, ctx.sampleRate);
    }
    if (ctx.state !== "running") ctx.resume().catch(() => {});
  }
  const edgesFor = (fft, rate) => Array.from({ length: BANDS + 1 }, (_, b) =>
    Math.min(fft / 2, Math.max(1, Math.floor(40 * (16000 / 40) ** (b / BANDS) * fft / rate))));

  // ---- a phone's browser: the song's copy on the phone, measured where the player is
  const FFT = 4096;
  let pcm = null;                                     // {url, data (mono samples; null while decoding), rate, failed, step, type}
  let fWin, fRe, fIm, fRev, fCos, fSin, edgesRate = 0;
  const levNow = new Float32Array(BANDS);             // (levels from the server: the bands now)
  function pcmSetup() {
    if (fWin) return;
    buf = new Float32Array(FFT / 2); tbuf = new Float32Array(FFT);
    fWin = new Float32Array(FFT); fRe = new Float32Array(FFT); fIm = new Float32Array(FFT); fRev = new Uint32Array(FFT);
    fCos = new Float32Array(FFT / 2); fSin = new Float32Array(FFT / 2);
    for (let i = 0; i < FFT; i++) {
      fWin[i] = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / FFT) + 0.08 * Math.cos((4 * Math.PI * i) / FFT);   // (Blackman, as the analyser's)
      let r = 0; for (let b = 1, x = i; b < FFT; b <<= 1, x >>= 1) r = (r << 1) | (x & 1);
      fRev[i] = r;
    }
    for (let k = 0; k < FFT / 2; k++) { fCos[k] = Math.cos((2 * Math.PI * k) / FFT); fSin[k] = Math.sin((2 * Math.PI * k) / FFT); }
  }
  // decoded, at the first rate the browser will (Safari's offline contexts haven't always taken 32 kHz)
  async function decode(ab, mark = () => {}) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    playbackSession();                                // (else iOS can stop the music on the lock screen)
    let err = null;
    for (const rate of [32000, 44100, 48000]) {
      try {
        const copy = ab.slice(0);                    // (decoding uses up what it's given)
        mark(`copied, decoding at ${rate}`);
        return await new Promise((ok, no) => { const p = new OAC(1, 1, rate).decodeAudioData(copy, ok, no); if (p && p.catch) p.catch(no); });
      } catch (e) { err = e; }
    }
    throw err || new Error("couldn't decode");
  }
  // what the visualiser reads for the song playing: online, a library song as plain sound in pieces from
  // the server, where it's playing ("pcm:<rk>": nothing to decode on the phone. 2026-11-10: Safari decoding
  // a copy held up the picture); else its copy on the phone, or (streaming, the server not giving pieces)
  // a small MP3 of it, fetched for this alone; null: nothing (Tidal, a book, offline).
  // 2026-11-11: before the sound, the song's levels, worked out by the server ("lev:<rk>": about 3 kB a second,
  // not the sound's 64; app.py viz_levels, the same sums as pcmRead and read), so the phone doesn't fetch the song
  // a second time; the server not giving them (no NumPy there), the sound as before
  let noPieces = null, noLevels = null;               // (the song the server couldn't give pieces (levels) of: the next way)
  const libOnline = () => D.t && D.t.ratingKey && !S.offline && !isTidal(D.t) && !isBook(D.t) && D.t.duration;
  const vizSrc = () => libOnline() && noLevels !== D.t.ratingKey ? `lev:${D.t.ratingKey}`
    : libOnline() && noPieces !== D.t.ratingKey ? `pcm:${D.t.ratingKey}`
    : D.blob || (D.t && D.t.ratingKey && !S.offline && !isTidal(D.t) && !isBook(D.t)
      ? `/api/stream/${D.t.ratingKey}?${mp3Query("128")}&whole=1` : null);
  // ---- the pieces: 20 s each, 16-bit at 32 kHz, mono (64 kB a second), the one playing and the next,
  // fetched one at a time while the visualiser shows; the ones far from where it's playing let go
  // (levels: the same pieces, LEV_FPS moments a second, 64 bytes (the bands, 0-255) each)
  const PIECE_S = 20, PIECE_RATE = 32000, PIECE = PIECE_S * PIECE_RATE, LEV_FPS = 50;
  const playPos = () => (D.blob ? 0 : D.off || 0) + D.el.currentTime;
  function wantPieces(me, lev) {
    const rk = me.rk, dur = (D.t.duration || 0) / 1000, began = performance.now();
    me.rate = lev ? LEV_FPS : PIECE_RATE; me.step = "reading"; me.type = lev ? "levels" : "pieces"; me.lev = !!lev;
    const got = new Map(), tried = new Set();
    let busy = false, first = true, fails = 0;
    me.pump = () => {
      if (busy || pcm !== me) return;
      const k0 = Math.max(0, Math.floor(playPos() / PIECE_S));
      const k = [k0, k0 + 1].find((j) => j * PIECE_S < dur && !got.has(j) && !tried.has(j));
      if (k === undefined) return;
      busy = true; tried.add(k);
      const t0 = performance.now();
      fetch(lev ? `/api/vizlevels/${rk}?from=${k * PIECE_S}&len=${PIECE_S}` : `/api/vizpcm/${rk}?from=${k * PIECE_S}&len=${PIECE_S}&rate=${PIECE_RATE}`)
        .then((r) => { if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status }); return r.arrayBuffer(); })
        .then((ab) => {
          if (pcm !== me) return;
          if (lev) got.set(k, new Uint8Array(ab));
          else {
            const i16 = new Int16Array(ab, 0, ab.byteLength >> 1), f = new Float32Array(i16.length);
            for (let i = 0; i < i16.length; i++) f[i] = i16[i] / 32768;
            got.set(k, f);
          }
          for (const j of got.keys()) if (j < k0 - 1 || j > k0 + 2) { got.delete(j); tried.delete(j); }   // (let go: fetched again if wanted)
          if (first) {
            first = false; me.parts = got; me.step = "ready";
            if (typeof dlog === "function") dlog(`viz read a piece: ${(ab.byteLength / 1024).toFixed(0)} kB in ${(performance.now() - t0).toFixed(0)} ms (${((performance.now() - began) / 1000).toFixed(1)} s from asking)`);
            if (label.dataset.reading) { delete label.dataset.reading; label.hidden = true; }
          }
        })
        .catch((e) => {
          if (pcm !== me) return;
          // (the first one: tried twice more, 2 s apart, unless the server says no outright (4xx); then as before)
          if (first && ++fails < 3 && !(e && e.status >= 400 && e.status < 500)) { setTimeout(() => tried.delete(k), 2000); return; }
          if (first) {                                // (none at all: levels, the sound; the sound, as before, the copy or an MP3)
            if (typeof dlog === "function") dlog(`viz: no ${lev ? "levels" : "pieces"} (${(e && e.message) || e}): reads it ${lev ? "as sound" : "as before"}`);
            if (lev) noLevels = rk; else noPieces = rk;
            me.failed = true; pcm = null;
            if (label.dataset.reading) { delete label.dataset.reading; label.hidden = true; }
            return;
          }
          setTimeout(() => tried.delete(k), 5000);    // (asked for again in a moment)
        })
        .finally(() => { busy = false; });
    };
    if (typeof dlog === "function") dlog(`viz reads ${lev ? "levels" : "pieces"}`);
  }
  // the song at url (the current deck's copy), decoded (the last one's let go)
  function want(url) {
    if (pcm && pcm.url === url) return;
    const me = (pcm = { url, rk: D.t && D.t.ratingKey, kept: null, data: null, rate: 0, failed: false, step: "reading", type: "" });
    const began = performance.now();
    if (url && typeof dlog === "function" && !/^(pcm|lev):/.test(url)) dlog(`viz reads ${url.startsWith("blob:") ? "the copy" : "an mp3"}`);
    if (!url) return;
    const rk = me.rk;
    if (url.startsWith("pcm:") || url.startsWith("lev:")) return wantPieces(me, url.startsWith("lev:"));
    const steps = [], mark = (what) => steps.push(`${what} ${(performance.now() - began).toFixed(0)}`);   // (Playback Logging's readings)
    Promise.resolve(typeof Offline !== "undefined" && Offline.blob && rk ? Offline.blob(rk).catch(() => null) : null)
      .then((b) => { me.kept = !!b; mark(b ? "kept" : "none kept"); return b || fetch(url).then((r) => r.blob()).then((x) => (mark("fetched"), x)); })
      .then((b) => { me.type = b.type || "?"; me.step = "decoding"; me.mb = (b.size / 1048576).toFixed(1); return b.arrayBuffer ? b.arrayBuffer() : new Response(b).arrayBuffer(); })
      .then((ab) => { mark("bytes"); return decode(ab, mark); })
      .then((b) => {
        if (pcm !== me) return;
        mark("decoded");
        const n = b.length, d = new Float32Array(n), k = b.numberOfChannels;
        for (let c = 0; c < k; c++) { const ch = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] += ch[i] / k; }
        mark(`mixed ${k}ch`);
        me.rate = b.sampleRate; me.data = d; me.step = "ready"; if (typeof dlog === "function") dlog(`viz read it: ${me.type} ${me.mb} MB, ${((performance.now() - began) / 1000).toFixed(1)} s, ${me.rate} Hz; ms: ${steps.join(", ")}`);
        if (label.dataset.reading) { delete label.dataset.reading; label.hidden = true; }
      })
      .catch((e) => {
        if (pcm !== me) return;
        me.failed = true;
        if (label.dataset.reading) { delete label.dataset.reading; label.hidden = true; }
        toast(`The visualiser couldn't read this song (${me.type || "no copy"}, ${me.step}: ${(e && (e.name || e.message)) || e}).`, 8000);
      });
  }
  // the last FFT samples before where the player is into tbuf, and (spectrum) their levels in dB
  // into buf, as the analyser gives them; false: nothing to measure (not decoded yet, paused)
  function pcmRead(spectrum) {
    const src = vizSrc();
    // (the song's copy on the phone, already being read from where it's kept: the same file. A first
    // play reads it while the player's still on the streamed address, then the copy's: once, not twice)
    if (pcm && src && pcm.url !== src && pcm.kept && src.startsWith("blob:") && pcm.rk && pcm.rk === (D.t && D.t.ratingKey)) pcm.url = src;
    if (!pcm || pcm.url !== src) { want(src); if (!src) setTimeout(sync); }
    if (pcm && pcm.pump) pcm.pump();
    const d = pcm && (pcm.data || pcm.parts);
    if (!d && pcm && pcm.url && !pcm.failed && label.hidden) {     // (a big file can take a moment)
      label.textContent = "Reading the song…"; label.dataset.reading = "1"; label.classList.remove("fading");
      Object.assign(label.style, isFull ? { left: "calc(18px + env(safe-area-inset-left))", top: "calc(14px + var(--sa-t, env(safe-area-inset-top)))" } : { left: `${artBox().left + 10}px`, top: `${artBox().top + 8}px` });
      label.hidden = false;
    }
    if (!d || D.el.paused) { buf.fill(-Infinity); tbuf.fill(0); return false; }
    if (pcm.lev) {                                    // (levels: the moment nearest where it's playing, as they are; a piece not here yet, silence)
      const j = Math.round(playPos() * LEV_FPS), per = PIECE_S * LEV_FPS, k = Math.floor(j / per), arr = j >= 0 ? d.get(k) : null, at = (j - k * per) * BANDS;
      for (let b = 0; b < BANDS; b++) levNow[b] = arr && at + b < arr.length ? arr[at + b] / 255 : 0;
      return "lev";
    }
    if (edgesRate !== pcm.rate) { edges = edgesFor(FFT, pcm.rate); edgesRate = pcm.rate; }
    const s0 = Math.round(playPos() * pcm.rate) - FFT;
    if (pcm.parts) {                                  // (in pieces: a piece not here yet, silence)
      let lk = -1, arr = null;
      for (let i = 0; i < FFT; i++) {
        const j = s0 + i, k = Math.floor(j / PIECE);
        if (k !== lk) { lk = k; arr = j >= 0 ? d.get(k) : null; }
        const v = arr ? arr[j - k * PIECE] || 0 : 0;
        tbuf[i] = v; fRe[fRev[i]] = v * fWin[i]; fIm[fRev[i]] = 0;
      }
    } else for (let i = 0; i < FFT; i++) {
      const v = s0 + i >= 0 && s0 + i < d.length ? d[s0 + i] : 0;
      tbuf[i] = v; fRe[fRev[i]] = v * fWin[i]; fIm[fRev[i]] = 0;
    }
    if (!spectrum) return true;
    for (let size = 2; size <= FFT; size <<= 1) {
      const half = size >> 1, stp = FFT / size;
      for (let i = 0; i < FFT; i += size) for (let j = 0; j < half; j++) {
        const a = i + j, b = a + half, c = fCos[j * stp], sn = fSin[j * stp];
        const tr = fRe[b] * c + fIm[b] * sn, ti = fIm[b] * c - fRe[b] * sn;
        fRe[b] = fRe[a] - tr; fIm[b] = fIm[a] - ti; fRe[a] += tr; fIm[a] += ti;
      }
    }
    for (let k = 0; k < FFT / 2; k++) buf[k] = 20 * Math.log10(Math.max(1e-10, Math.hypot(fRe[k], fIm[k]) / FFT));
    return true;
  }

  // the bands now, each 0..1 (0 = -70 dB or less, 1 = full scale)
  function read() {
    const out = new Float32Array(BANDS);
    if (app) {
      const s = A.spectrum();
      if (s) s.split(",").forEach((v, i) => { if (i < BANDS) out[i] = v / 255; });
      return out;
    }
    // (the analyser hears the music after the volume slider and levelling: undone here, so
    // the bars are the music's own; the analyser's full-scale sine is about -13.5 dB; the
    // song's copy is the music's own already)
    let lift = 13.5;
    if (pcmMode()) { const r = pcmRead(true); if (!r) return out; if (r === "lev") { out.set(levNow); return out; } }
    else { an.getFloatFrequencyData(buf); lift -= 20 * Math.log10(Math.max(0.01, D.el.volume || 0)); }
    for (let b = 0; b < BANDS; b++) {
      let m = -Infinity;
      for (let i = edges[b]; i < Math.max(edges[b] + 1, edges[b + 1]); i++) m = Math.max(m, buf[i]);
      out[b] = Math.min(1, Math.max(0, (m + lift + 70) / 70));
    }
    return out;
  }

  function accent() {
    const c = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    const m = /^#?([0-9a-f]{6})$/i.exec(c);
    const n = m ? parseInt(m[1], 16) : 0xe5a00d;
    const rgb = [n >> 16, (n >> 8) & 255, n & 255];
    const light = rgb.map((x) => Math.round(x + (255 - x) * 0.55));
    return { base: `rgb(${rgb})`, light: `rgb(${light})`, rgb };
  }

  // (Playback Logging's readings, a phone's browser: how smoothly it draws, every 5 s while it shows,
  // into the player's diagnostics log; see player.js dlog)
  const fs = { n: 0, gap: 0, maxGap: 0, slow: 0, draw: 0, maxDraw: 0, same: 0, lastNow: 0, lastCt: -1, since: 0, first: true, long: [] };
  // (2026-11-11: a timer every 25 ms while it shows, to tell whether, in a long gap between frames, the page itself
  // was busy (its timers held up too: "busy") or only the picture was held back (they ran: "N timers"))
  // (audit 2026-11-27, M20: it ran from page load on every phone, shown or not, screen locked too. Now only while a
  // visualiser draws, Playback Logging is on and the page is in view; it stops itself once any of those ends)
  const hb = { last: 0, n: 0, late: 0, max: 0, timer: 0 };
  const hbWanted = () => !!raf && !document.hidden && typeof diagOn !== "undefined" && diagOn && diagWanted;
  function hbStart() {
    if (hb.timer || !hbWanted()) return;
    hb.last = 0;
    hb.timer = setInterval(() => {
      if (!hbWanted()) { clearInterval(hb.timer); hb.timer = 0; hb.last = 0; return; }
      const t = performance.now();
      if (hb.last) { const l = t - hb.last - 25; if (l > 100) hb.late++; hb.max = Math.max(hb.max, l); }
      hb.last = t; hb.n++;
    }, 25);
  }
  function frameStats(now, took) {
    if (typeof dlog !== "function" || !pcmMode() || !(typeof diagOn !== "undefined" && diagOn && diagWanted)) return;
    hbStart();
    if (fs.lastNow) { const gp = now - fs.lastNow, ran = hb.n - (fs.hbAt || 0); fs.gap += gp; fs.maxGap = Math.max(fs.maxGap, gp); if (gp > 40) fs.slow++; if (gp > 100 && fs.long.length < 8) fs.long.push(`${gp.toFixed(0)} at +${((now - (fs.since || now)) / 1000).toFixed(1)}s ${pcm ? pcm.step : "-"} ${ran >= gp / 50 ? ran + " timers" : "busy"}`); }
    fs.hbAt = hb.n;
    fs.lastNow = now; fs.n++; fs.draw += took; fs.maxDraw = Math.max(fs.maxDraw, took);
    const ct = D.el.currentTime;
    if (!D.el.paused && ct === fs.lastCt) fs.same++;
    fs.lastCt = ct;
    if (!fs.since) fs.since = now;
    if (now - fs.since < 5000) return;
    const k = Math.max(1, fs.n - 1);
    dlog(`viz${fs.first ? " (first since shown)" : ""}: ${style} ${fs.n} frames, gap avg ${(fs.gap / k).toFixed(1)} max ${fs.maxGap.toFixed(0)} ms, ${fs.slow} over 40 ms,` +
      ` draw avg ${(fs.draw / fs.n).toFixed(1)} max ${fs.maxDraw.toFixed(0)} ms, ${fs.same} with the same player time,` +
      ` pcm ${pcm ? `${pcm.step} ${pcm.rate} ${pcm.url && pcm.url.startsWith("blob:") ? "copy" : pcm.parts || pcm.pump ? pcm.type : "mp3"}` : "none"} theme=${!cvFx.hidden} t=${ct.toFixed(1)} timers late max ${hb.max.toFixed(0)} ms (${hb.late} over 100)${fs.long.length ? `; over 100 ms: ${fs.long.join(", ")}` : ""}`);
    Object.assign(fs, { n: 0, gap: 0, maxGap: 0, slow: 0, draw: 0, maxDraw: 0, same: 0, since: now, first: false, long: [] });
    hb.late = 0; hb.max = 0;
  }
  // how finely it's drawn and how often: measured here as it goes (vizqual.js, 2026-12-19; Picture Quality, Settings ›
  // Visualisers). dlog: a line in Playback Logging's readings at each change
  const qual = VizQual.make({ store: "ppe.vizRes", log: (o) => { if (typeof dlog === "function") dlog(`viz quality: ${style} ${o.dir}${o.why ? ` (${o.why})` : ""} to ${o.px} across, detail ${o.detail}, ${o.fps} a second; frames ${o.gapMs} ms apart, ${o.drawMs} ms to draw`); } });
  VizQual.onChange(() => { qual.again(); pickNow(); window.ppeRemote?.changed?.(); });   // (a controller's menu shows it)
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!qual.tick(now)) return;                       // (an even pace: this one of the screen's frames isn't drawn)
    const t0 = performance.now();
    draw();
    const took = performance.now() - t0;
    qual.drew(now, took);
    frameStats(now, took);
  }
  function draw() {
    const dpr = devicePixelRatio || 1;
    const ab = isFull ? null : artBox(), w = isFull ? full.clientWidth : ab.width, h = isFull ? full.clientHeight : ab.height;
    if (isFull) paintSong();
    if (!w || !h) return;
    let v = read();
    // (Sound Sensitivity, 2026-12-11, after G-Force's + and -: the music as loud as that to them all)
    const gn = +VizCfg.c.gain || 1;
    if (gn !== 1) { for (let i = 0; i < BANDS; i++) vGain[i] = Math.min(1, v[i] * gn); v = vGain; }
    // (as at 60 frames a second whatever the pace, 2026-12-19, as tvviz.js: it was so much a frame, twice as quick to rise
    // and fall on a 120 a second screen)
    const now = performance.now(), dt = Math.min(0.1, Math.max(0.001, (now - (lastT || now - 16)) / 1000));
    lastT = now;
    const up = 1 - Math.pow(0.3, dt * 60), fall = 1 - Math.pow(0.82, dt * 60);
    for (let i = 0; i < BANDS; i++) {
      lv[i] = v[i] > lv[i] ? lv[i] + (v[i] - lv[i]) * up : lv[i] + (v[i] - lv[i]) * fall;   // quick up, easing down
      if (lv[i] >= pk[i]) { pk[i] = lv[i]; hold[i] = 0.4; } else if (hold[i] > 0) hold[i] -= dt; else pk[i] = Math.max(0, pk[i] - 0.6 * dt);
    }
    const gv = glNow(), flowNow = !!gv;
    glLetGo(gv);
    // (audit 4 Dec: Thunderstorm's pictures let go when it's left for one vizscene.js doesn't draw (Bars, Flow, Waves,
    // Pipes); it only let them go for another of its own. The KISS stage alone is about 40 MB once opened up)
    if (typeof VizScene !== "undefined" && VizScene.away && VizScene.styles.indexOf(style) < 0) VizScene.away();
    const c = !gv ? cv : gv === flow ? cvFlow : gv === pipes ? cvPipes : gv === gazer ? cvGazer : cvWaves;
    cv.hidden = c !== cv; cvFlow.hidden = c !== cvFlow; cvWaves.hidden = c !== cvWaves; cvPipes.hidden = c !== cvPipes; cvGazer.hidden = c !== cvGazer;
    Object.assign(c.style, isFull ? { left: "0px", top: "0px", width: `${w}px`, height: `${h}px` }
      : { left: `${ab.left}px`, top: `${ab.top}px`, width: `${w}px`, height: `${h}px` });
    // (how finely: up to the screen's own pixels, as much as this device manages steadily (vizqual.js). Flow, Waves, Mist
    // and Fire were at most 720 px across, 1080 full screen, whatever the device, to 2026-12-19)
    const Q = qual.plan(style, flowNow ? "gl" : VizClassic.trails(style) ? "trails" : "d2", w, h, dpr, isFull, now), scale = Q.scale;
    if (gv && gv.quality) gv.quality(Q);
    if (!flowNow) VizQual.size2d(cv, g, Q.w, Q.h);
    else {
      if (gv.resize) gv.resize(Q.w, Q.h); else if (c.width !== Q.w || c.height !== Q.h) { c.width = Q.w; c.height = Q.h; }
      if (cv.width > 1) cv.width = cv.height = 1;       // (the 2D one's, not showing: its memory back)
    }
    // a beat: the bass well above its recent average
    let bass = 0, energy = 0;
    for (let i = 0; i < 6; i++) bass += v[i];
    bass /= 6;
    for (let i = 0; i < BANDS; i++) energy += lv[i];
    energy /= BANDS;
    const sens = VizCfg.c.beat;                      // (beat sensitivity: lower thresholds, a harder kick)
    const beat = bass > 0.3 / sens && bass > bassAvg * (1 + 0.25 / sens) && now - lastBeat > 350
      ? Math.min(1, (bass / Math.max(0.05, bassAvg) - 1) * 2 * sens) : 0;
    if (beat) lastBeat = now;
    bassAvg += (bass - bassAvg) * (1 - Math.pow(0.95, dt * 60));
    // a theme: its effects over it (at most 960 px across, 1440 or 1920 where it's drawn that finely). A band's
    // is on while a song of theirs plays: the theme needs to know whose
    const pt = curTrack();
    VizTheme.track(pt);                               // (a book's: its author, title and series, viztheme.js)
    const th = VizTheme.now();
    if (VizTheme.label() !== themeTold) { if (VizTheme.label() && vizThemed(style)) announce(); else themeTold = null; }   // (a new theme: its name, briefly)
    VizTheme.showing(style);                          // (C&C's Tiberium is left off Thunderstorm)
    VizTheme.scenery(style === "vapor" && typeof VizVapor !== "undefined" && VizVapor.scenery ? VizVapor.scenery()   // (Vaporwave: its skyline, for the sky things;
      : style === "storm" && typeof VizScene !== "undefined" && VizScene.stormScenery ? VizScene.stormScenery() : null);   // Thunderstorm: its picture's sky, for the flyers)
    if (th && VizTheme.uses("effects") && !(gv && gv === gazer) && (gv || vizThemed(style))) {   // (Star Gazer: nothing of a theme's over it, 2026-12-19, the user's)
      cvFx.hidden = false;
      Object.assign(cvFx.style, { left: c.style.left, top: c.style.top, width: c.style.width, height: c.style.height });
      const fs = Math.min(dpr, (Q.px >= 2560 ? 1920 : Q.px >= 1600 ? 1440 : Q.px < 960 ? 720 : 960) / Math.max(w, h)), fw = Math.round(w * fs), fh = Math.round(h * fs);
      if (cvFx.width !== fw || cvFx.height !== fh) { cvFx.width = fw; cvFx.height = fh; }
      VizTheme.fx(gFx, fw, fh, dt, beat, energy, qual.device.weak, !!gv && gv !== pipes && VizTheme.uses("shapes") && VizCfg.c.themeShapes !== "off");
    } else if (!cvFx.hidden) { cvFx.hidden = true; gFx.clearRect(0, 0, cvFx.width, cvFx.height); }
    if (flowNow) {
      const tk = curTrack(), key = tk ? `${tk.ratingKey}|${tk.title}` : "";
      gv.cornerInfo?.(isFull && (songShown || bare) && !!songKey && !document.body.classList.contains("pip"));   // (the corner's showing: Flow can leave its copy out; put away by a tap, it doesn't bring its own instead)
      if (gv === flow && tk && flowPlay(key)) titled = null;   // (a new play, even of the same song: its title again)
      if (gv.title && key !== titled) { titled = key; if (tk) { gv.title(tk.title || "", tk.artist || ""); gv.art?.(art); } }
      gv.draw(lv, beat);
      extras(c, w, h, ab, energy);
      return;
    }
    const n = w < 340 ? BANDS / 2 : BANDS;
    const st = VizClassic.styles.includes(style) && lateHas(style) ? style : "bars";   // (Vaporwave or Psalms, its file not here: Bars)
    VizClassic.draw(st, g, cv, { lite: Q.lite, cheap: Q.cheap, rich: Q.rich, W: cv.width, H: cv.height, dpr: scale, lv, pk, beat, energy, t: now / 1000, dt, n, step: BANDS / n });
    extras(c, w, h, ab, energy);
  }
  // ---- after G-Force and WhiteCap (2026-12-11, the user's list): words over it, names as they change, a picture of
  // it saved, and Saved Lists' looks in turn. extras: each frame, once it's drawn (c its canvas, ab where it is)
  const words = document.createElement("div");
  words.className = "np-viz-words"; words.hidden = true; words.setAttribute("aria-hidden", "true");
  const cap = document.createElement("div");
  cap.className = "np-viz-cap"; cap.hidden = true; cap.setAttribute("aria-live", "polite");
  label.after(words, cap);
  let capWas = null, capV = "", capAt = 0, capTimer = 0, shotWant = false;
  const turns = { flow: { at: 0, i: -1 }, waves: { at: 0, i: -1 } };
  // (each over the picture: in full screen, all of it; else the cover's place)
  const over = (el, ab, w, h) => Object.assign(el.style, isFull ? { left: "0px", top: "0px", width: `${w}px`, height: `${h}px` }
    : { left: `${ab.left}px`, top: `${ab.top}px`, width: `${w}px`, height: `${h}px` });
  function extras(c, w, h, ab, energy) {
    const C = VizCfg.c;
    // your own words, swelling a little with the music
    const say = C.wordsOn && String(C.words || "").trim();
    if (say) {
      if (words.textContent !== say) words.textContent = say;
      words.hidden = false; over(words, ab, w, h);
      words.style.setProperty("--wsz", `${Math.max(18, Math.min(w / Math.max(6, say.length * 0.62), h / 4)).toFixed(0)}px`);
      words.style.setProperty("--wpulse", (1 + 0.06 * Math.min(1, energy * 1.5)).toFixed(3));
    } else if (!words.hidden) words.hidden = true;
    // names as they change: what Flow's or Waves' Control Panel rows say, a part that's changed named for a moment
    const gv = glNow(), v = gv === flow ? "flow" : gv === waves ? "waves" : "";
    const t = performance.now();
    if (C.showNames && v && gv.now && typeof vizPanelRows === "function" && t - capAt > 400) {
      capAt = t;
      const n = gv.now(), rows = vizPanelRows(v);
      if (capV !== v || !capWas) { capWas = n; capV = v; }
      else {
        const said = [];
        for (const r of rows) {
          if (r.noHold || String(n[r.k]) === String(capWas[r.k])) continue;
          const o = n[r.k] === -1 || n[r.k] === undefined || n[r.k] === null ? null : r.opts().find((x) => String(x[0]) === String(n[r.k]));
          const nm = o ? o[1] : v === "flow" && (r.k === "shape" || r.k === "shape2") && VIZ_NAMES.shapes[n[r.k]] ? VIZ_NAMES.shapes[n[r.k]] : "";
          if (nm) said.push(`${r.label}: ${typeof vizPickCase === "function" ? vizPickCase(nm) : nm}`);
        }
        capWas = n;
        if (said.length) {
          cap.textContent = said.join(" · "); cap.hidden = false; cap.classList.remove("fading"); over(cap, ab, w, h);
          clearTimeout(capTimer);
          capTimer = setTimeout(() => { cap.classList.add("fading"); capTimer = setTimeout(() => { cap.hidden = true; }, 600); }, 2600);
        }
      }
    } else if (!C.showNames || !v) { capWas = null; if (!cap.hidden) cap.hidden = true; }
    // Saved Looks In Turn: each look kept in Saved Lists, in turn, this many minutes each (this device's own turns: not
    // saved, so other devices go on with their own)
    if (v && !remViz()) {
      const cv2 = C[v], mins = +cv2.lookTurns || 0, T = turns[v];
      const names = mins > 0 && cv2.looks && cv2.saved ? Object.keys(cv2.looks).filter((k) => Array.isArray(cv2.looks[k]) && k in cv2.saved).sort() : [];
      if (!names.length) T.at = 0;
      else if (!T.at) T.at = t + mins * 60000;
      else if (t >= T.at) {
        T.i = (T.i + 1) % names.length; T.at = t + mins * 60000;
        if (typeof vizPickApply === "function") { vizPickApply(C, { kind: "use", v, name: names[T.i] }, C); gv.next?.(); }
      }
    }
    if (shotWant) { shotWant = false; shotTake(c); }
  }
  // Save A Picture (G-Force's screenshot): the picture as it is, with a theme's snow and the like over it, as a PNG
  function shot() {
    if (!on || !raf) { if (typeof toast === "function") toast("Turn the visualiser on first"); return; }
    shotWant = true;
  }
  function shotTake(c) {
    let out;
    try {
      out = document.createElement("canvas"); out.width = c.width; out.height = c.height;
      const o = out.getContext("2d");
      o.fillStyle = "#000"; o.fillRect(0, 0, out.width, out.height);
      o.drawImage(c, 0, 0);                         // (straight after it's drawn: a WebGL one's picture is still there)
      if (!cvFx.hidden) o.drawImage(cvFx, 0, 0, out.width, out.height);
    } catch (e) { if (typeof toast === "function") toast("Couldn't save the picture"); return; }
    const d = new Date(), pad = (x) => String(x).padStart(2, "0");
    const file = `StormAmp ${(VIZ_STYLES.find(([k]) => k === style) || [0, "Visualiser"])[1]} ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`;
    const A = window.StormAmpApp;
    if (A && A.savePicture) {                       // (the phone app: into Pictures)
      const ok = A.savePicture(out.toDataURL("image/png").split(",")[1], file);
      if (typeof toast === "function") toast(ok ? "Saved to Pictures ✓" : "Couldn't save the picture");
      return;
    }
    out.toBlob((b) => {
      if (!b) { if (typeof toast === "function") toast("Couldn't save the picture"); return; }
      const url = URL.createObjectURL(b), a = document.createElement("a");
      a.href = url; a.download = file; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      if (typeof toast === "function") toast("Picture saved");
    }, "image/png");
  }

  // show it (or the art) as things are now
  function sync() {
    if (late < 2 && canNow() && !np.hidden) later();
    else if (late === 2) lateRetry();
    // (the browser's: Web Audio only starts after a tap on the page; begun before one, the music
    // through it would be silent)
    const ready = app || ctx || pcmMode() || navigator.userActivation?.hasBeenActive !== false;
    const can = canNow();
    // (a phone's browser: only a song playing from its copy on the phone)
    const copy = !pcmMode() || !!vizSrc();
    if (pcmMode() && !(can && on)) pcm = null;        // (off: let the decoded song go)
    if (pcmMode() && can && on && !copy && D.t && !np.hidden && !document.hidden && !remoteOn() && !pcmTold) {
      pcmTold = true; toast(S.offline ? "Offline, the visualiser on this phone only shows for downloaded songs (and the tracks kept ahead)."
        : "On this phone the visualiser doesn't show for Tidal songs or books.", 6000);
    }
    const show = late === 2 && can && on && ready && copy && !np.hidden && !document.hidden && !remoteOn() && !(typeof MV !== "undefined" && MV.covering());    // (a phone's browser: the song fetched and decoded only while it shows, never with Now Playing
    // closed or the phone locked, where the work could make the music stutter)
    if (pcmMode() && show) want(vizSrc());
    btn.hidden = !can; pick.hidden = !can && !remViz(); pickNow();
    // (audit 18 Dec: Flow's or Waves' Control Panel goes with Now Playing, and with the visualiser turned off: it stayed
    // over the library, its timer still filling its lists)
    if ((np.hidden || !on || !can) && typeof VizPanel !== "undefined" && VizPanel.isOpen()) VizPanel.close();
    btn.classList.toggle("on", on);
    btn.setAttribute("aria-pressed", String(on));
    if (!show) { leaveFull(); cv.hidden = true; cvFlow.hidden = true; cvWaves.hidden = true; cvPipes.hidden = true; cvGazer.hidden = true; cvFx.hidden = true; label.hidden = true; clearTimeout(labelTimer); }
    // (a music video in the square: the button stays, and makes the video full screen, mv.js fullScreen, 2026-12-05)
    const mvSq = typeof MV !== "undefined" && MV.square();
    btnFull.hidden = !show && !mvSq;
    btnFull.title = mvSq ? "Video full screen" : "Visualiser full screen";
    btnFull.setAttribute("aria-label", btnFull.title);
    nextShown();
    art.classList.toggle("viz-under", show);
    if (app && appOn !== show) { appOn = show; try { A.spectrumOn(show); } catch {} }
    // (not shown for half a minute: let go, but for the one that showed last; back sooner, as it was. Once, not again each time this runs while it's off)
    if (show) { clearTimeout(glTimer); glTimer = 0; } else if (!glTimer) glTimer = setTimeout(() => { glTimer = 0; if (!raf) { glLetGo(null); if (typeof VizScene !== "undefined" && VizScene.away) VizScene.away(); } }, 30000);   // (and Thunderstorm's pictures, audit 4 Dec: the cover, or Now Playing closed)
    if (show && !raf) {
      startNow();
      if (pcmMode()) pcmSetup(); else if (!app) webAudio();
      color = accent();
      VizPal.setAccent(color.rgb);
      qual.rest();
      raf = requestAnimationFrame(frame);
      announce();
    } else if (!show && raf) {
      flow?.songAway?.(); waves?.songAway?.();                             // (what had come in is done: not again when it's back, once each play)
      if (flowRec) flowSave();
      cancelAnimationFrame(raf); raf = 0; lastT = 0; lv.fill(0); pk.fill(0);
      words.hidden = cap.hidden = true; capWas = null;                     // (the words and names go with it)
      Object.assign(fs, { n: 0, gap: 0, maxGap: 0, slow: 0, draw: 0, maxDraw: 0, same: 0, lastNow: 0, since: 0, first: true });
    }
  }
  function toggle() {
    on = !on;
    try { localStorage.setItem("ppe.viz", on ? "1" : "0"); } catch {}
    sync();
    window.ppeRemote?.changed?.();                     // (a player: its controller's menu shows it)
  }
  // This browser as a player another app controls (remote.js "viz", the same as a TV's, tvviz.js apply): { set (the
  // settings), style, open (true: show it, false: the cover), theme: { toggle: id } or { pin: null } }; and what its
  // visualiser is now, for that app's menu
  window.VizRemote = {
    apply(a) {
      if (!a || typeof a !== "object") return;
      const s = a.set, c = VizCfg.c;
      if (s && typeof s === "object") {
        for (const k of Object.keys(c)) {
          if (!(k in s)) continue;
          if (typeof c[k] === "object") { if (s[k] && typeof s[k] === "object") for (const f of Object.keys(c[k])) if (typeof s[k][f] === typeof c[k][f]) c[k][f] = s[k][f]; }
          else if (typeof s[k] === typeof c[k]) c[k] = s[k];
        }
        VizCfg.save();
      }
      if (a.theme && typeof a.theme === "object") { if (typeof a.theme.toggle === "string") VizTheme.toggle(a.theme.toggle); else if (Array.isArray(a.theme.many) && VizTheme.toggleMany) VizTheme.toggleMany(a.theme.many, !!a.theme.on); else if ("pin" in a.theme) VizTheme.pin(null); }
      if (typeof a.quality === "string") VizQual.set(a.quality);           // (Picture Quality, this browser's own)
      if (a.visit && typeof a.visit === "object" && typeof a.visit.v === "string") VizVisit.ask(a.visit.v, a.visit.key);   // (one shown now, its name tapped there)
      if (typeof a.style === "string" && VIZ_STYLES.some(([v]) => v === a.style) && works(a.style)) setStyle(a.style);
      if (a.open === true && !on) toggle(); else if (a.open === false && on) toggle(); else if (raf) draw();
      pickNow();
      window.ppeRemote?.changed?.();
    },
    state: () => ({ open: on, style, quality: VizQual.mode(), works: VIZ_STYLES.map(([v]) => v).filter((s) => (VIZ_GL.includes(s) ? vizOn(s) : works(s))),
      pinned: VizTheme.pinned(), none: VizTheme.none ? VizTheme.none() : false, auto: VizTheme.onNow ? VizTheme.onNow() : [] }),
  };
  // Default Visualiser, the first time it shows (not while a file's still coming after the wait: it may be that one)
  function startNow() { if (lateComing()) return; if (startPending) { startPending = false; const d = startChoice(); if (d && d !== style) setStyle(d); } }
  const setStyle = (s) => { startPending = false; style = s; titled = null; try { localStorage.setItem("ppe.vizStyle", style); } catch {} if (raf) announce(); pickNow(); nextShown(); window.ppeRemote?.changed?.(); };   // (changed: told to a controller, its menu's tick)
  // the Next Shape buttons (by the dropdown, and in full screen): only for Flow, Waves and Pipes (a fresh start), and
  // Vaporwave and Psalms (their next scene) and Thunderstorm (its next picture), while they show
  const stepNow = () => { const v = glNow(); return v && v.next ? v : null; };   // (Star Gazer: nothing to step to)
  const stepper = () => stepNow() || (style === "storm" && typeof VizScene !== "undefined" && VizScene.storm ? VizScene.storm : style === "vapor" && typeof VizVapor !== "undefined" ? VizVapor : style === "psalm" && typeof VizPsalm !== "undefined" ? VizPsalm : style === "maze" && typeof VizMaze !== "undefined" ? VizMaze : style === "aqua" && typeof VizAqua !== "undefined" ? VizAqua : style === "bounce" && typeof VizBounce !== "undefined" ? VizBounce : style === "slice" && typeof VizSlice !== "undefined" ? VizSlice : null);   // (Maze: a new maze; Aquarium: a new tank; Neon Slice: the next stage)
  // (not showing: whether it would, without making a WebGL one just to ask)
  const canStep = () => (!raf && VIZ_GL.indexOf(style) >= 0 ? style !== "gazer" && works(style) : !!stepper());
  function nextShown() { const can = canStep(), no = btnFull.hidden || !can; btnNext.hidden = btnPrev.hidden = no; full.querySelector(".vf-next").hidden = full.querySelector(".vf-prev").hidden = !can; fitShown(); }
  // Thunderstorm's Picture Fit button (by the dropdown, and in full screen), while it shows: Whole Scene (pressed; the
  // picture shrunk where it has to so what it's of shows) or Fill Screen (cropped), the same as in its settings
  // (2026-12-01, the user's)
  const fitWhole = () => (VizCfg.c.storm && VizCfg.c.storm.fit) !== "fill";
  function fitShown() {
    const storm = style === "storm", says = "Adjust Picture (" + (fitWhole() ? "Whole Scene" : "Fill Screen") + "): fit, move and zoom";
    for (const b of [btnFit, full.querySelector(".vf-fit")]) { if (!b) continue; b.setAttribute("aria-pressed", String(fitWhole())); b.title = says; }
    btnFit.hidden = btnFull.hidden || !storm; full.querySelector(".vf-fit").hidden = !storm;
  }
  // the button opens Adjust Picture: Whole Scene or Fill Screen, then the picture showing moved and zoomed, kept for it
  // and this kind of screen (storm.frame, vizStormFrame), Reset putting it back as it fits
  const SVGP = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const adj = document.createElement("div");
  adj.className = "vz-adjust"; adj.hidden = true; adj.setAttribute("role", "dialog"); adj.setAttribute("aria-label", "Adjust Picture");
  adj.innerHTML = `<div class="va-head"><b>Adjust Picture</b><small class="va-what"></small></div>
    <div class="va-fit" role="group" aria-label="Picture Fit"><button type="button" data-fit="whole">Whole Scene</button><button type="button" data-fit="fill">Fill Screen</button></div>
    <div class="va-pad">
      <span></span><button type="button" class="ghost icon" data-mv="0,-1" aria-label="Move Up" title="Move Up">${SVGP("M6 15l6-6 6 6")}</button><span></span>
      <button type="button" class="ghost icon" data-mv="-1,0" aria-label="Move Left" title="Move Left">${SVGP("M15 6l-6 6 6 6")}</button><span class="va-pct" title="Zoom"></span><button type="button" class="ghost icon" data-mv="1,0" aria-label="Move Right" title="Move Right">${SVGP("M9 6l6 6-6 6")}</button>
      <button type="button" class="ghost icon" data-z="-1" aria-label="Zoom Out" title="Zoom Out">${SVGP("M5 12h14")}</button><button type="button" class="ghost icon" data-mv="0,1" aria-label="Move Down" title="Move Down">${SVGP("M6 9l6 6 6-6")}</button><button type="button" class="ghost icon" data-z="1" aria-label="Zoom In" title="Zoom In">${SVGP("M5 12h14M12 5v14")}</button>
    </div>
    <div class="va-end"><button type="button" data-do="reset">Reset</button><button type="button" data-do="done">Done</button></div>`;
  document.body.append(adj);
  const frameKey = () => (typeof VizScene !== "undefined" && VizScene.stormFrameKey ? VizScene.stormFrameKey() : "");
  const frameOf = (k) => { const f = VizCfg.c.storm.frame && VizCfg.c.storm.frame[k]; return Array.isArray(f) && f.length >= 3 ? f.slice(0, 3) : [0, 0, 1]; };
  function adjShow() {
    const k = frameKey(), [pk, shape] = k.split("|"), base = (pk || "").replace(/-xmas$/, "");
    const name = (typeof VIZ_STORM_PICS !== "undefined" && (VIZ_STORM_PICS.find(([v]) => v === base) || [])[1]) || "This picture";
    adj.querySelector(".va-what").textContent = k ? `${name}${/-xmas$/.test(pk) ? " (Christmas)" : ""} · ${({ tall: "upright", square: "square", wide: "wide" })[shape] || ""} screens` : "";
    for (const b of adj.querySelectorAll("[data-fit]")) b.setAttribute("aria-pressed", String((b.dataset.fit === "fill") !== fitWhole()));
    adj.querySelector(".va-pct").textContent = `${Math.round(frameOf(k)[2] * 100)}%`;
  }
  function adjMove(mv, z) {
    const k = frameKey();
    if (!k) return;
    const f = frameOf(k);
    if (mv) { f[0] = Math.max(-0.6, Math.min(0.6, f[0] + mv[0] * 0.02)); f[1] = Math.max(-0.6, Math.min(0.6, f[1] + mv[1] * 0.02)); }
    if (z) f[2] = Math.max(0.4, Math.min(3, f[2] * (z > 0 ? 1.05 : 1 / 1.05)));
    if (!VizCfg.c.storm.frame || typeof VizCfg.c.storm.frame !== "object") VizCfg.c.storm.frame = {};
    VizCfg.c.storm.frame[k] = f.map((n) => Math.round(n * 1000) / 1000);
    VizCfg.save(); adjShow();
  }
  function adjPlace() {
    if (isFull) { full.append(adj); Object.assign(adj.style, { position: "absolute", top: "calc(58px + var(--sa-t, env(safe-area-inset-top)))", right: "calc(12px + env(safe-area-inset-right))", left: "auto" }); return; }
    document.body.append(adj);
    const r = btnFit.getBoundingClientRect(), w = Math.min(280, innerWidth - 16);
    Object.assign(adj.style, { position: "fixed", top: `${Math.round(r.bottom + 8)}px`, left: `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.right - w)))}px`, right: "auto" });
  }
  let adjTick = 0;
  function adjOpen() { if (!adj.hidden) return adjClose(); adjPlace(); adj.hidden = false; adjShow(); clearInterval(adjTick); adjTick = setInterval(() => { if (style !== "storm" || (!isFull && btnFit.hidden)) adjClose(); else adjShow(); }, 1000); }
  function adjClose() { adj.hidden = true; clearInterval(adjTick); }
  // a press moves or zooms once; held, again and again
  let rep = 0;
  const repStop = () => { clearTimeout(rep); clearInterval(rep); rep = 0; };
  const repAct = (b) => (b.dataset.mv ? adjMove(b.dataset.mv.split(",").map(Number), 0) : adjMove(null, Number(b.dataset.z)));
  adj.addEventListener("pointerdown", (ev) => {
    ev.stopPropagation();
    const b = ev.target.closest("[data-mv],[data-z]");
    if (!b) return;
    ev.preventDefault(); repStop(); repAct(b);
    rep = setTimeout(() => { rep = setInterval(() => repAct(b), 70); }, 350);
  });
  for (const t of ["pointerup", "pointercancel", "pointerleave"]) adj.addEventListener(t, (ev) => { ev.stopPropagation(); repStop(); });
  adj.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const b = ev.target.closest("button");
    if (!b) return;
    if ((b.dataset.mv || b.dataset.z) && ev.detail === 0) repAct(b);   // (the keyboard's Enter: no pointer)
    else if (b.dataset.fit) { VizCfg.c.storm.fit = b.dataset.fit; VizCfg.save(); fitShown(); adjShow(); }
    else if (b.dataset.do === "reset") { const k = frameKey(); if (k && VizCfg.c.storm.frame) { delete VizCfg.c.storm.frame[k]; VizCfg.save(); } adjShow(); }
    else if (b.dataset.do === "done") adjClose();
  });
  // (menuShut: this press only shut a window that was open over full screen, so its tap does nothing else: toggleAll)
  let menuShut = false;
  document.addEventListener("pointerdown", (ev) => {
    const panel = isFull && typeof VizPanel !== "undefined" && VizPanel.isOpen() && full.contains(ev.target) && ev.target.tagName === "CANVAS";   // (Flow's or Waves' Control Panel: a press on the picture)
    menuShut = panel || (isFull && !adj.hidden && !adj.contains(ev.target));
    if (panel) VizPanel.close();
  }, true);
  document.addEventListener("pointerdown", (ev) => { if (!adj.hidden && !adj.contains(ev.target) && !ev.target.closest("#npVizFit,.vf-fit")) adjClose(); }, true);
  document.addEventListener("keydown", (ev) => { if (!adj.hidden && ev.key === "Escape") { ev.stopImmediatePropagation(); adjClose(); } }, true);
  btnFit.onclick = adjOpen;
  full.querySelector(".vf-fit").onclick = (ev) => { ev.stopPropagation(); adjOpen(); };
  VizCfg.onChange(() => { fitShown(); if (!adj.hidden) adjShow(); });
  // a press: on to the next shape (1) or back to the one before (-1); its name said when it comes (only then: 2026-11-11)
  let askedAt = 0;
  function shapeStep(by) {
    const g = stepper(); if (!g) return; askedAt = performance.now(); if (by > 0) g.next(true); else g.prev?.(); pickNow();   // (the menu's tick: the one stepped to)
    // (Thunderstorm's pictures, Vaporwave's and Psalms' scenes: their name said too, as Flow's and Waves' shapes are,
    // 2026-12-03, the user's; those two say theirs when the shape changes: watchShape)
    if (g !== flow && g !== waves) shapeSaid(stepName(g));
  }
  // the name of the picture or scene the arrows went on to ("Neon City: Clock Town (Zelda)" with a look of its own)
  function stepName(g) {
    try {
      const k = g.showing && g.showing();
      if (k == null) return "";
      const named = (list, key) => { const r = (list || []).find(([x]) => String(x) === String(key)); return r ? r[1] : ""; };
      if (style === "storm") return named(typeof VIZ_STORM_PICS !== "undefined" && VIZ_STORM_PICS, k);
      if (style === "psalm") return named(typeof VIZ_PSALM_SCENES !== "undefined" && VIZ_PSALM_SCENES, k);
      if (style === "vapor") {
        const [sc, lk] = vizVaporSplit(k), scene = named(typeof VIZ_VAPOR_SCENES !== "undefined" && VIZ_VAPOR_SCENES, sc);
        const look = lk ? named(typeof vizVaporLooks === "function" && vizVaporLooks(sc), lk) : "";
        return look ? `${scene}: ${look}` : scene;
      }
    } catch (e) {}
    return "";
  }
  function shapeSaid(name) {
    if (!askedAt || performance.now() - askedAt > 6000 || !name) return;
    askedAt = 0;
    label.textContent = name;
    Object.assign(label.style, isFull ? { left: "calc(18px + env(safe-area-inset-left))", top: "calc(14px + var(--sa-t, env(safe-area-inset-top)))" } : { left: `${artBox().left + 10}px`, top: `${artBox().top + 8}px` });
    label.classList.remove("fading"); label.hidden = false;
    clearTimeout(labelTimer);
    labelTimer = setTimeout(() => { label.classList.add("fading"); labelTimer = setTimeout(() => { label.hidden = true; }, 600); }, 2200);
  }
  btnNext.onclick = () => shapeStep(1);
  btnPrev.onclick = () => shapeStep(-1);
  full.querySelector(".vf-next").onclick = (ev) => { ev.stopPropagation(); shapeStep(1); };
  full.querySelector(".vf-prev").onclick = (ev) => { ev.stopPropagation(); shapeStep(-1); };
  // the visualiser menu (vizpick.js): the visualisers (the WebGL ones only where they work, asked the first time it's
  // opened, as that sets them up), their scenes and shapes, and the themes
  let picked = false;
  // Another of the person's players being controlled (remote.js), one that says what its visualiser is (a TV, tvviz.js;
  // a browser, below): the menu shows and drives that one (2026-12-01, the user's), "On <its name>" at the top. Its
  // scenes, shapes, colours and other settings are the person's (VizCfg, the same everywhere): changed here and sent.
  const remViz = () => {
    const R = window.ppeRemote;
    if (!R || !R.active || !R.there) return null;
    const st = R.there();
    return st && st.viz && typeof st.viz === "object" ? { v: st.viz, name: R.targetName ? R.targetName() : "" } : null;
  };
  const remTell = (arg) => {
    const R = window.ppeRemote;
    return Promise.resolve(R && R.tell ? R.tell("viz", arg) : false).then(() => { setTimeout(pickNow, 900); setTimeout(pickNow, 2500); });
  };
  function remChoose(p) {
    if (p.kind === "off") return remTell({ open: false });
    if (p.kind === "theme") return remTell({ theme: p.vals ? { many: p.vals, on: !!p.on } : p.val ? { toggle: p.val } : { pin: null } });
    // (quiet, audit 4 Dec: a change made in this menu isn't said on the TV as well - every tick put "Visualiser
    // settings updated" over it; the menu shows it here, and the TV shows the change itself. Settings' own still say)
    if (p.kind === "save" || p.kind === "unsave") return listAsk(p, VizCfg.c, () => remTell({ set: VizCfg.c, quiet: true }), true);
    if (p.kind === "resetall") return resetAsk(true);
    if (p.kind === "quality") return remTell({ quality: p.val, quiet: true });
    if (p.kind === "show") return remTell({ visit: { v: p.v, key: p.val }, style: p.v, open: true });
    const go = vizPickApply(VizCfg.c, p, VizCfg.c);
    remQuiet = true; VizCfg.save(); remQuiet = false;
    return remTell(go ? { set: VizCfg.c, style: p.v, open: true, quiet: true } : { set: VizCfg.c, quiet: true });
  }
  // Reset All, from the menu (2026-12-02, the user's): asked first, then only what the menu sets back to its first rows
  // (vizPickReset: shapes, scenes, pictures and ticks, Vaporwave's looks, colours, and since the audit of 11 Dec each one's
  // drop-downs the menu lists), the theme back to Auto, any picture or
  // scene the arrows went on to let go; Saved Lists and the rest of Settings › Visualisers left as they are. rem: the
  // menu's driving another device: done there too
  function resetAsk(rem) {
    if (typeof dialog !== "function") return;
    return dialog("Reset All", `<p>Put everything in this menu back to how it starts? The shapes, scenes and pictures picked or ticked go back
      to Any Shape, Take Turns or By The Theme, colours to By The Theme, each visualiser's choices listed in this menu
      (Mood, Background, Lines and the rest, the Control Panel page's too) to their defaults, Theme Shapes to its
      default, Picture Quality and the theme to Auto. Saved Lists, and the other switches and sliders in Settings › Visualisers, stay
      as they are.</p>`, { ok: "Reset All" }).then((b) => {
      if (!b) return;
      remQuiet = rem; vizPickReset(VizCfg.c); VizCfg.save(); remQuiet = false;
      for (const v of ["storm", "vapor", "psalm"]) unstep(v);
      if (rem) remTell({ set: VizCfg.c, theme: { pin: null }, quality: "auto", quiet: true });
      else { VizQual.set("auto"); VizTheme.pin(null); if (raf) draw(); pickNow(); }
      if (typeof toast === "function") toast("Visualiser menu reset");
    });
  }
  // Saved Lists' Save Ticked As (a name asked) and Delete (asked first) (2026-12-02, the user's); then done(), the
  // settings saved. quiet: not told to the other device as a change (remChoose tells it)
  function listAsk(p, shown, done, quiet) {
    const c = VizCfg.c, cv = c[p.v], esc = (s) => String(s).replace(/[&<>"]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[x]);
    const saveNow = () => { remQuiet = !!quiet; VizCfg.save(); remQuiet = false; if (done) done(); };
    if (typeof dialog !== "function" || !cv) return;
    if (p.kind === "unsave") {
      return dialog("Delete Saved List", `<p>Delete “${esc(p.name)}”? What's ticked now stays as it is.</p>`, { ok: "Delete" }).then((b) => {
        if (!b) return;
        vizPickApply(c, p, shown); saveNow();
        if (typeof toast === "function") toast(`Deleted “${p.name}”`);
      });
    }
    const sub = VIZ_PICK_SUBS[p.v], ticked = vizPickTicked(sub, (shown && shown[p.v]) || cv), names = Object.keys(cv.saved || {});
    // (Flow's keep its look too: the motion and colours showing now, when it's this device's own, and the Mood)
    let look = null;
    if (p.v === "flow") { try { look = flow && flow.look && !remViz() ? flow.look() : null; } catch (e) { look = null; } }
    // (Waves' too, later on 2026-12-10: its colours, scene, lines and style showing now)
    if (p.v === "waves") { try { look = waves && waves.look && !remViz() ? waves.look() : null; } catch (e) { look = null; } }
    const fl = p.v === "flow" || p.v === "waves", what = fl ? `${ticked.length ? ticked.length + " shape" + (ticked.length > 1 ? "s" : "") + " ticked" : "Its own changing shapes"}, with the ${p.v === "waves" ? "colours, scene, lines and style" : "motion, colours and mood"} ${look ? "showing now" : "set"}` : `${ticked.length} ticked`;
    return dialog(fl ? "Save This Look As" : "Save Ticked As", `<p>${what}, kept by this name to ${fl ? "show" : "tick"} again from Saved Lists.</p>
      <p><input type="text" id="vzpName" maxlength="40" placeholder="Name, like Chill" style="width:100%" autocomplete="off"></p>`, {
      ok: "Save",
      onOpen: (b) => { const el = b.querySelector("#vzpName"); setTimeout(() => el.focus(), 50); el.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); document.querySelector("#dlgOk").click(); } }; },
      // (said in the window, the name left as typed: 23 Dec 2026)
      check: (b) => {
        const n = b.querySelector("#vzpName").value.trim().slice(0, 40);
        if (!n) return "It needs a name.";
        if (!names.includes(n) && names.length >= VIZ_SAVED_MAX) return `${VIZ_SAVED_MAX} lists are kept: delete one first, or save over one by its name.`;
        return "";
      },
    }).then((b) => {
      if (!b) return;
      const name = b.querySelector("#vzpName").value.trim().slice(0, 40);
      if (!name) { if (typeof toast === "function") toast("Not saved: it needs a name"); return; }
      if (!names.includes(name) && names.length >= VIZ_SAVED_MAX) { if (typeof toast === "function") toast(`Not saved: ${VIZ_SAVED_MAX} lists are kept, delete one first`); return; }
      vizPickApply(c, { kind: "saveas", v: p.v, name, look: look || undefined }, shown); saveNow();
      if (typeof toast === "function") toast(names.includes(name) ? `“${name}” saved over` : `Saved “${name}”`);
    });
  }
  // (a setting changed while one's controlled, in Settings › Visualisers too: sent there, a moment after the last)
  let remQuiet = false, remSetT = 0;
  VizCfg.onChange(() => { if (remQuiet || !remViz()) return; clearTimeout(remSetT); remSetT = setTimeout(() => { if (remViz()) remTell({ set: VizCfg.c }); }, 700); });
  // (the menu's button shows while one's controlled, though this device's own visualiser doesn't)
  let remWas = false;
  // (and its ticks follow what it reports: its own arrows or remote stepping it on, as heard; refresh redraws only on a change)
  setInterval(() => { const r = !!remViz(); if (r !== remWas) { remWas = r; sync(); } if (r) pickNow(); }, 1500);
  const menu = VizPick(pick, {
    tree: () => {
      const r = remViz();
      if (r) { const v = r.v; return vizPickTree({ on: !!v.open, style: v.style, where: r.name || "Another Player", works: (s) => !Array.isArray(v.works) || v.works.indexOf(s) >= 0, cfg: VizCfg.c,
        pinned: Array.isArray(v.pinned) ? v.pinned : [], none: !!v.none, auto: Array.isArray(v.auto) ? v.auto : [], quality: typeof v.quality === "string" ? v.quality : "" }); }
      return vizPickTree({ on, style, works: (v) => !picked || works(v), cfg: shownCfg(), pinned: VizTheme.pinned(), none: VizTheme.none ? VizTheme.none() : false, auto: VizTheme.onNow ? VizTheme.onNow() : [],
        showing: showingNow(), quality: VizQual.mode(), panel: typeof VizPanel !== "undefined" });
    },
    opening: () => { picked = true; whenLate(() => {}); },
    // (audit 18 Dec: all the shut button's name and title come from, cheaply, so the menu (1,700 rows) isn't built every
    // 2 s with it shut: vizpick.js refresh. The one showing (here, or on the player controlled), whether it's listed, its
    // list read yet (Vaporwave's and Psalms' come later) and the settings as showing)
    sig: () => {
      const r = remViz(), s = r ? r.v.style : style, sub = VIZ_PICK_SUBS[s];
      let n = -1;
      try { const l = sub && sub.list(); n = l ? l.length : -1; } catch (e) { n = -2; }
      return JSON.stringify([r ? [1, !!r.v.open, s, !Array.isArray(r.v.works) || r.v.works.indexOf(s) >= 0, VizCfg.c] : [0, on, s, !picked || works(s), shownCfg()],
        vizOn(s), n, typeof VIZ_STORM_THEME, typeof VIZ_STORM_PICS, late]);
    },
    choose: (p) => {
      if (remViz()) return remChoose(p);
      if (p.kind === "off") { if (on) toggle(); return; }
      if (p.kind === "theme") { if (p.vals) VizTheme.toggleMany(p.vals, p.on); else if (p.val) VizTheme.toggle(p.val); else VizTheme.pin(null); if (raf) draw(); else if (!on && ((p.val && p.val !== "none") || (p.vals && p.on))) toggle(); return; }   // (vals: a group's box, 2026-12-04)   // (a tick box: one on or off; null: Reset To Auto)
      if (p.kind === "save" || p.kind === "unsave") return listAsk(p, shownCfg(), pickNow);
      if (p.kind === "viz") return show(p.v);
      if (p.kind === "panel") { const v = p.v || "flow"; if (!on || style !== v) show(v); if (typeof VizPanel !== "undefined") VizPanel.open(v); return; }   // (Flow's or Waves' Control Panel)
      if (p.kind === "shot") return shot();                       // (Save A Picture)
      if (p.kind === "quality") return VizQual.set(p.val);          // (Picture Quality: this device's, not in VizCfg)
      if (p.kind === "resetall") return resetAsk(false);            // (its name: that one up, as before the tick boxes; 2026-12-02 fix)
      // (a shape's, picture's or scene's name, 2026-12-03, the user's: it now, its visualiser up if it isn't, no ticks
      // changed: VizVisit, taken as it next draws; the menu's Showing once it's in)
      if (p.kind === "show") { VizVisit.ask(p.v, p.val); if (!on || style !== p.v) show(p.v); else if (raf) draw(); setTimeout(pickNow, 900); setTimeout(pickNow, 2000); return; }
      const go = vizPickApply(VizCfg.c, p, shownCfg());
      unstep(p.v); VizCfg.save();
      if (go && (!on || style !== p.v)) show(p.v);       // (ticking: that visualiser, if it isn't up; the menu stays open)
      else if (go && !p.stay) show(p.v);
    },
  });
  // the shape, picture or scene up now, as its setting's value, for the menu's "Showing" ({ [style]: value }, or {})
  // (audit 4 Dec: only while it's drawing (raf), as canStep. Left on, the menu's first fill at launch asked stepper(),
  // which fetched the large visualiser files and built the WebGL one with Now Playing closed, and built it again on
  // later refreshes after it was let go. The menu asks again each time it opens, so Showing is there when it's seen)
  function showingNow() {
    if (!on || !raf) return {};
    try { const g = stepper(); return g && g.showing ? { [style]: g.showing() } : {}; } catch (e) { return {}; }
  }
  // the settings as showing: a picture or scene the arrows went on to stands in for the one picked, so it's the one
  // ticked (2026-12-01, the user's; the setting itself unchanged, as the arrows leave it)
  function shownCfg() {
    const c = VizCfg.c, out = Object.assign({}, c);
    const g = { storm: typeof VizScene !== "undefined" && VizScene.storm, vapor: typeof VizVapor !== "undefined" && VizVapor, psalm: typeof VizPsalm !== "undefined" && VizPsalm };
    for (const v in g) {
      let k = null;
      try { k = g[v] && g[v].stepped ? g[v].stepped() : null; } catch (e) {}
      if (k != null && c[v]) out[v] = Object.assign({}, c[v], { [VIZ_PICK_SUBS[v].k]: k });
    }
    return out;
  }
  function unstep(v) {
    const g = v === "storm" ? typeof VizScene !== "undefined" && VizScene.storm : v === "vapor" ? typeof VizVapor !== "undefined" && VizVapor : v === "psalm" ? typeof VizPsalm !== "undefined" && VizPsalm : null;
    try { if (g && g.unstep) g.unstep(); } catch (e) {}
  }
  // (Flow's Control Panel, vizpanel.js: what's showing now while Flow's up here, drawing; how to put it up)
  // (Waves' too, later on 2026-12-11)
  if (typeof VizPanel !== "undefined") {
    VizPanel.attach("flow", () => (on && raf && style === "flow" && flow && flow.now && !remViz() ? flow.now() : null), () => show("flow"));
    VizPanel.attach("waves", () => (on && raf && style === "waves" && waves && waves.now && !remViz() ? waves.now() : null), () => show("waves"));
  }
  function pickFill() { menu.refresh(); }
  function pickNow() { menu.refresh(); }
  pickFill();
  // (and not turned off in Settings › Visualisers › Visualisers To Show)
  // (Vaporwave and Psalms: not once their file's failed to come, or wasn't waited for)
  const works = (s) => vizOn(s) && (VIZ_GL.includes(s) ? glWorks(s) : late < 2 || lateHas(s));
  // the one in use turned off (here, or on another device): on to the next one on (one that works here, else
  // any: Bars shows for a WebGL one that can't), and the dropdown filled again
  const offNow = () => vizNextOn(style, works) || vizNextOn(style);
  if (!vizOn(style)) style = vizNextOn(style);       // (not asking WebGL yet)
  VizCfg.onChange(() => {
    if (!vizOn(style)) { const p = startPending; setStyle(offNow()); startPending = p; if (raf) draw(); }   // (Default Visualiser still to come)
    pickFill();
  });
  // a tap on it: the next one that works here (VIZ_STYLES' order), after the last the cover; on its left half
  // (2026-12-01, the user's): the one before, before the first the cover
  function nextStyle(by = 1) {
    const order = VIZ_STYLES.map(([v]) => v), i = order.indexOf(style);
    const rest = by < 0 ? order.slice(0, Math.max(0, i)).reverse() : order.slice(i + 1);
    const after = rest.find(works) || (isFull ? (by < 0 ? order.slice().reverse() : order).find(works) : null);   // (full screen: round again)
    if (after) { setStyle(after); if (raf) draw(); }
    else toggle();
  }
  // full screen: the next one (by 1) or the one before (-1) that works here, round and round
  function stepStyle(by) {
    const order = VIZ_STYLES.map(([v]) => v), n = order.length, i = order.indexOf(style);
    for (let k = 1; k < n; k++) { const s = order[(i + by * k + n * k) % n]; if (works(s)) { setStyle(s); break; } }
    if (raf) draw();
  }
  // A tap on the full-screen picture (2026-12-19, the user's: a tap only ever showed things before, so there was no way
  // to have just the picture): everything over it - the buttons, the playback controls, the song, the names - goes at
  // once, and the next tap brings it all back. The buttons have gone by themselves (awake's timer): a tap brings them
  // back, as ever. A window open over the picture (Adjust Picture, the Control Panel) shuts first, and that's all.
  // x, y: where, so a mouse nudged by the click itself doesn't bring them straight back (stirred)
  function toggleAll(x, y) {
    if (menuShut) { menuShut = false; return; }
    const seen = !full.classList.contains("idle") || Date.now() - idleAt < 400;   // (still fading away: the tap was to hide them)
    if (bare || !seen) { songTo("tap"); awake(); return; }
    bare = true; bareAt = { x, y };
    songTo(); idle();
    clearTimeout(labelTimer); label.hidden = true;
    clearTimeout(capTimer); cap.hidden = true;
  }
  // straight to one (Settings › Visualisers), turned on if it's off
  function show(s) {
    if (!VIZ_STYLES.some(([v]) => v === s) || !works(s)) return;
    setStyle(s);
    if (!on) toggle(); else if (raf) draw();
  }
  btn.onclick = toggle;

  // ---- full screen
  function paintSong() {
    const t = curTrack(), key = t ? `${t.ratingKey}|${t.title}` : "";
    if (key === songKey) return;
    const was = songKey;
    songKey = key;
    if (was && key) songTo("song");                   // (a new song: Show At Start Of New Song shows it)
    full.querySelector(".vf-title").textContent = t?.title || "";
    full.querySelector(".vf-artist").textContent = t?.artist || "";
    full.querySelector(".vf-album").textContent = t?.album ? [t.album, t.year].filter(Boolean).join(" · ") : "";
    const img = full.querySelector(".vf-art");
    if (t) setArt(img, t, 240); else img.removeAttribute("src");
  }
  // the pointer's been still a while: the cursor and the button go
  function awake() {
    full.classList.remove("idle");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(idle, 2500);
  }
  let idleAt = 0, bareAt = null;
  function idle() { clearTimeout(idleTimer); idleAt = Date.now(); full.classList.add("idle"); }
  // the mouse moving (or a pen over the glass) shows the buttons; not a finger, whose press is a tap's or a swipe's, and
  // not the mouse barely moving where its click put everything away. The song stays away till a click (bare)
  function stirred(ev) {
    if (ev.pointerType === "touch") return;
    if (bare && bareAt && Math.hypot(ev.clientX - bareAt.x, ev.clientY - bareAt.y) <= 12) return;
    bareAt = null;
    awake();
  }
  // screen: the whole screen too, where it can (not in the Android app's picture-in-picture: mv.js pipFill)
  function enterFull(screen = true) {
    if (isFull || !raf) return;
    adjClose();
    isFull = true; songKey = ""; songTo("enter");
    vin.prepend(cv, cvFlow, cvWaves, cvPipes, cvGazer, cvFx, label, words, cap);
    full.hidden = false;
    awake();
    const can = screen !== false && document.fullscreenEnabled !== false && full.requestFullscreen && (!A || A.fullScreenVideo);
    if (can) full.requestFullscreen().then(() => { screenFull = true; }, () => {});
    draw(); announce();
  }
  function leaveFull() {
    if (!isFull) return;
    adjClose();
    isFull = false;
    if (document.fullscreenElement === full) document.exitFullscreen().catch(() => {});
    screenFull = false;
    art.after(cv); cv.after(cvFlow); cvFlow.after(cvWaves); cvWaves.after(cvPipes); cvPipes.after(cvGazer); cvGazer.after(cvFx); cvFx.after(label); label.after(words, cap);
    full.hidden = true;
    clearTimeout(idleTimer); clearTimeout(songTimer); clearTimeout(shutting); shutting = 0; slide(0);
    if (raf) { draw(); announce(); }
  }
  btnFull.onclick = () => (typeof MV !== "undefined" && MV.square() ? MV.fullScreen() : enterFull());
  full.querySelector(".vf-exit").onclick = leaveFull;
  // the visualiser before or after
  for (const [cls, d] of [[".vf-style-prev", -1], [".vf-style-next", 1]])
    full.querySelector(cls).onclick = (ev) => { ev.stopPropagation(); awake(); stepStyle(d); };
  full.addEventListener("pointermove", stirred);
  // the keyboard: hidden buttons can still be gone to with Tab (and by a screen reader): seen as they are
  full.addEventListener("focusin", (ev) => { if (ev.target.matches(":focus-visible")) awake(); });
  // a swipe across: the next song (to the left) or the one before, on the other player if it's on one; a tap: everything
  // over the picture away or back (toggleAll); a swipe down: the picture follows the finger, and closes or springs back (vizDragStarts, vizDragShuts)
  let down = null, shutting = 0;
  const slide = (y, anim) => {
    vin.style.transition = anim ? "transform .22s ease-out" : "none";
    vin.style.transform = y ? `translateY(${y}px)` : "";
  };
  function shut() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return leaveFull();
    slide(full.clientHeight || innerHeight, true);
    shutting = setTimeout(leaveFull, 220);        // (leaveFull puts it back in place)
  }
  const letGo = () => { if (down?.follow) slide(0, true); down = null; };
  const mine = (ev) => down && ev.pointerId === down.id;   // (another pointer - a mouse resting on it - isn't this swipe)
  full.addEventListener("pointerdown", (ev) => {
    if (!full.classList.contains("idle")) awake();   // (they stay while it's pressed; hidden, it's for the tap to show them: toggleAll)
    down = shutting ? null : { id: ev.pointerId, x: ev.clientX, y: ev.clientY, ly: ev.clientY, lt: ev.timeStamp, v: 0, follow: false };
  });
  full.addEventListener("pointermove", (ev) => {
    if (!mine(ev)) return;
    const dx = ev.clientX - down.x, dy = ev.clientY - down.y;
    if (!bare && Math.hypot(dx, dy) > 10) awake();   // (a swipe shows the buttons, unless a tap put them away)
    if (!down.follow) down.follow = vizDragStarts(dx, dy);
    if (!down.follow) return;
    const dt = ev.timeStamp - down.lt;
    if (dt > 0) { down.v = (ev.clientY - down.ly) / dt; down.ly = ev.clientY; down.lt = ev.timeStamp; }
    slide(Math.max(0, dy));
  });
  full.addEventListener("pointerup", (ev) => {
    if (!mine(ev)) return;
    const dx = ev.clientX - down.x, dy = ev.clientY - down.y, d = down;
    down = null;
    if (d.follow) {
      swiped = Date.now();
      if (vizDragShuts(dy, d.v)) shut(); else slide(0, true);
      return;
    }
    const how = vizSwipe(dx, dy);
    if (how || Math.hypot(dx, dy) > 10) swiped = Date.now();   // (moved: not a tap, swipe or not)
    if (how === "across") window.ppePcCmd?.(dx < 0 ? "next" : "prev");
    else if (how === "down") leaveFull();               // (back to the screen it was opened over)
  });
  full.addEventListener("pointercancel", (ev) => { if (mine(ev)) letGo(); });
  full.addEventListener("pointerleave", (ev) => { if (mine(ev) && ev.pointerType === "mouse") letGo(); });     // (a mouse let go outside the window: no pointerup comes)
  // (left the screen's full screen some other way: Esc, F11, the app's back button)
  document.addEventListener("fullscreenchange", () => { if (screenFull && document.fullscreenElement !== full) { screenFull = false; leaveFull(); } });
  document.addEventListener("keydown", (ev) => {
    if (!isFull) return;
    if (ev.key === "Tab" || full.contains(ev.target)) awake();
    if (ev.key === "Escape") { ev.stopImmediatePropagation(); ev.preventDefault(); leaveFull(); }
    else if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") { ev.stopImmediatePropagation(); ev.preventDefault(); stepStyle(ev.key === "ArrowRight" ? 1 : -1); }
  }, true);
  const back0 = window.ppeBack;
  if (back0) window.ppeBack = () => (isFull ? (leaveFull(), true) : back0());
  // right-click, or a long press: its settings
  const held = vizLongPress([cv, cvFlow, cvWaves, cvPipes, cvGazer], { open: vizSettings, can: () => !document.hidden && !$("#dlg").open, began: letGo });
  cv.onclick = cvFlow.onclick = cvWaves.onclick = cvPipes.onclick = cvGazer.onclick = (ev) => {
    if (held.justHeld() || Date.now() - swiped < 400) return;   // (not the click a mouse's swipe ends with, even once it's left full screen)
    if (!isFull) { const r = ev.currentTarget.getBoundingClientRect(); return nextStyle(ev.clientX < r.left + r.width / 2 ? -1 : 1); }   // (left half: back, right: on)
    toggleAll(ev.clientX, ev.clientY);
  };
  // a tap on the cover: Bars
  art.addEventListener("click", () => { if (canNow() && !on && !remoteOn() && (!pcmMode() || vizSrc())) whenLate(() => { if (on) return; setStyle((startPending && startChoice()) || (works("bars") ? "bars" : offNow())); toggle(); }); });
  new MutationObserver(sync).observe(np, { attributes: true, attributeFilter: ["hidden"] });
  document.addEventListener("visibilitychange", sync);
  setInterval(() => { if (!np.hidden) sync(); }, 2000);   // (started or stopped controlling another player)
  sync();
  return { sync, show, songInfo: () => { if (isFull) { bare = false; songTo(); } }, running: () => !!raf, full: () => isFull, enterFull, leaveFull, stepStyle, toggleAll, draw: () => raf && draw(), style: () => style, next: () => (raf ? stepNow()?.next() : undefined), state: () => ({ on, style, running: !!raf, audio: ctx?.state,
    quality: qual.now(), gl: { made: [flow && "flow", waves && "waves", pipes && "pipes", gazer && "gazer"].filter(Boolean), lost: Object.keys(glLost).filter((k) => glLost[k]) }, pcm: pcm && { copy: !!pcm.url, step: pcm.step, type: pcm.type, rate: pcm.rate, failed: pcm.failed, seconds: pcm.data ? Math.round(pcm.data.length / pcm.rate) : 0 }, levels: Array.from(lv, (x) => +x.toFixed(2)),
    now: raf ? Array.from(read(), (x) => +x.toFixed(2)) : null }) };
})();
