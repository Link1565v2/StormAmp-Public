"use strict";
// The visualisers on the TV (tv.html): the same ones as the web app's and the phone app's
// (vizclassic.js, vizscene.js, vizflow.js, vizmesh.js, vizpipes.js, vizgazer.js, with vizset.js's settings), always full screen, the
// song small in the bottom corner (its cover, title, artist and album), as Song Info In Full Screen
// says (Always Show, Show At Start Of New Song, Always Hide); OK shows it for a while, as a tap does
// on the phone (vizInfoUntil, vizset.js).
// - The bars button on Now Playing opens it; ▶ or ▼ the next one, ◀ or ▲ the one before
//   (round and round); Back leaves it. Play/pause, next and the other media keys work as usual.
// - It hears the music through Web Audio. Samsung's TVs play <audio> in their own media player,
//   where Web Audio hears nothing, so there ("shadow" mode) it fetches the song from the server
//   as plain sound, 20 s at a time (app.py /api/vizpcm, made by ffmpeg), and plays that
//   silently in step with the song, listening to that. Elsewhere it listens to the <audio>
//   itself (set up the first time it opens); if that hears nothing at all for 10 s of music,
//   the TV is marked as one where it can't (for 30 days) and the page starts again (the music
//   going on where it was), in shadow mode.
// - Each TV reports how it went (heard or not, frames a second for each one) as lines in the
//   server's log, logs/server.log (tvDiag, tv.js: once it's signed in).
// - Its settings can be sent from the web or phone app (Settings › Visualisers › On a TV: the
//   remote control's "viz" command): that app's settings and visualiser, and showing or
//   closing it here.
// Written for the TVs' older browsers (Samsung 2019 = Chrome 63), as tv.js.
var TvViz = (function () {
  var BANDS = 64;
  // (how finely it draws and how often: vizqual.js, the app's and the website's too since 2026-12-19. It was a ladder of
  // sizes here from 13 Dec; before that fixed sizes, Flow and Waves stretched three times over on a 1080p TV)
  var el = document.createElement("div");
  el.className = "tvviz"; el.hidden = true;
  el.innerHTML = '<canvas></canvas><canvas></canvas><canvas></canvas><canvas hidden></canvas><canvas hidden></canvas><canvas hidden></canvas><canvas hidden></canvas>' +
    '<div class="tvz-name"><span class="tvz-n"></span><small>◀ ▶ change · OK song info · Back to leave</small></div>' +
    '<div class="tvz-words" hidden></div>' +   // (your own words over it, Settings: 2026-12-11)
    '<div class="tvz-song"><img class="tvz-art" alt=""><div class="tvz-text"><b class="tvz-title"></b><span class="tvz-artist"></span><span class="tvz-album"></span></div></div>';
  document.body.appendChild(el);
  var cs = el.querySelectorAll("canvas"), cv = cs[0], cvFlow = cs[1], cvWaves = cs[2], cvPipes = cs[3], cvStars = cs[4], cvGazer = cs[5], cvFx = cs[6];   // (cvFx: a theme's effects, over it)
  var g = cv.getContext("2d"), gFx = cvFx.getContext("2d");
  var label = el.querySelector(".tvz-name"), artImg = el.querySelector(".tvz-art"), songEl = el.querySelector(".tvz-song");
  var btn = $("#npViz");
  btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 14h3v6H3zM8 8h3v12H8zM13 11h3v9h-3zM18 4h3v16h-3z"/></svg>';

  var isOpen = false, raf = 0, ctx = null, an = null, buf = null, tbuf = null, edges = null;
  var lv = new Float32Array(BANDS), pk = new Float32Array(BANDS), hold = new Float32Array(BANDS), vGain = new Float32Array(BANDS);
  var wordsEl = el.querySelector(".tvz-words");
  var flow, waves, pipes, stars, gazer, bassAvg = 0, lastBeat = 0, lastT = 0, titled = null, songKey = null, labelTimer = 0;
  var probe = null, fps = null, timed = {}, shown = null;
  // shadow mode: the song's sound in pieces (CHUNK s), the one playing silently, and from when
  var mode = null, CHUNK = 10, gain0 = null;   // (shadow mode: seconds of sound a piece, about 860 KB at 22 kHz)
  var sh = { rk: null, bufs: {}, loading: {}, bad: false, src: null, k: -1, at: 0, from: 0 };
  var SH_RATE = 22050, RATES = [22050, 32000, 44100, 48000];   // (app.py VIZ_RATES)
  var TIZEN = /Tizen/.test(navigator.userAgent);
  var shadowWanted = function () { return /Tizen/.test(navigator.userAgent) || deaf() || lsGet("tv.vizShadow") === "1"; };
  var style = "bars";
  var startPending = true;   // (Default Visualiser: not yet opened since the app started)
  var styles = VIZ_STYLES.map(function (s) { return s[0]; });
  try { var s0 = localStorage.getItem("ppe.vizStyle"); if (styles.indexOf(s0) >= 0) style = s0; } catch (e) { /* */ }
  VizPal.setAccent([229, 160, 13]);                    // (the TV's accent, tv.css)

  var lsGet = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
  var lsSet = function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* */ } };
  var deaf = function () { var t = +lsGet("tv.vizDeaf") || 0; return Date.now() - t < 30 * 86400000; };
  // the song in the corner: Song Info In Full Screen (vizInfoUntil, vizset.js); OK, the phone's tap, shows it for a
  // while (ev: "enter", "song", "tap"; none: the time's up)
  var infoShown = true, infoUntil = 0, infoTimer = 0;
  function infoTo(ev) {
    var m = VizCfg.c.fullInfo, now = Date.now();
    if (ev) infoUntil = vizInfoUntil(infoUntil, ev, m, now, VizCfg.c.fullInfoFor);
    infoShown = vizInfoShown(infoUntil, m, now);
    songEl.classList.toggle("off", !infoShown);
    clearTimeout(infoTimer);
    if (infoShown && infoUntil > now) infoTimer = setTimeout(function () { infoTo(); }, infoUntil - now + 20);
  }

  // a line in the server's log (tv.js)
  function diag(o) {
    if (typeof tvDiag === "function") tvDiag(o);
  }
  var browser = function () {
    var ua = navigator.userAgent, m = /Chrome\/(\d+)/.exec(ua), t = /Tizen ?([\d.]+)/.exec(ua);
    return (t ? "tizen" + t[1] : "notizen") + "-chrome" + (m ? m[1] : "?");
  };

  // Flow's title and cover once each play of a song, as on the phone (vizPlayNext, vizset.js; P.playId numbers each
  // play in tv.js): not again when the visualiser's opened again, or the TV's app comes back or reloads
  var flowPage = Math.random().toString(36).slice(2), flowRec = null, flowSaved = 0;
  try { flowRec = JSON.parse(lsGet("ppe.flowSeen")); } catch (e) { flowRec = null; }
  var flowSave = function () { flowSaved = Date.now(); lsSet("ppe.flowSeen", JSON.stringify(flowRec)); };
  var flowPlay = function (key) {                    // (each frame Flow draws: true, a new play)
    var was = flowRec, pos = audio.getAttribute("src") ? audio.currentTime : P.resumeAt || 0;
    flowRec = vizPlayNext(flowRec, { key: key, play: P.playId != null ? P.playId : null, page: flowPage, pos: +pos || 0, now: Date.now() });
    if (flowRec !== was || Date.now() - flowSaved > 2000) flowSave();
    return flowRec !== was;
  };
  var flowGate = function (visible) { if (!flowRec) return true; if (flowRec.shown) return false; if (visible) { flowRec.shown = true; flowSave(); } return true; };
  // (one that can't be made here - WebGL refused, or a file of its that didn't come - counts as not working, tried
  // once: OK passes it over to the next, as viz.js does on the phone and PC. Thrown, it stopped every frame. 2026-11-27)
  var glMake = function (make, cv) { try { return make ? make(cv) || null : null; } catch (e) { return null; } };
  var flowOk = function () { if (flow === undefined) { flow = glMake(window.VizFlow, cvFlow); if (flow && flow.gate) flow.gate(flowGate); } return !!flow && !flow.lost(); };
  var wavesOk = function () { if (waves === undefined) { waves = glMake(window.VizMesh, cvWaves); if (waves && waves.gate) waves.gate(flowGate); } return !!waves && !waves.lost(); };
  var pipesOk = function () { if (pipes === undefined) pipes = glMake(window.VizPipes, cvPipes); return !!pipes && !pipes.lost(); };
  var gazerOk = function () { if (gazer === undefined) gazer = glMake(window.VizGazer, cvGazer); return !!gazer && !gazer.lost(); };   // (Star Gazer, vizgazer.js, 2026-12-19)
  // (Starfield's own way for a TV, vizstars.js, 2026-12-19; without WebGL, vizscene.js's, so it always works)
  var starsOk = function () { if (stars === undefined) stars = glMake(window.VizStars, cvStars); return !!stars && !stars.lost(); };
  // (and not turned off in Settings › Visualisers › Visualisers To Show: OK passes it over)
  var works = function (s) { return vizOn(s) && (s === "flow" ? flowOk() : s === "waves" ? wavesOk() : s === "pipes" ? pipesOk() : s === "gazer" ? gazerOk() : true); };
  // the one in use turned off (the phone, or another device): on to the next one on
  var offMove = function () {
    if (vizOn(style)) return;
    style = vizNextOn(style, works) || vizNextOn(style); titled = null;
    lsSet("ppe.vizStyle", style);
    if (isOpen) announce(false);
  };
  if (!vizOn(style)) style = vizNextOn(style);        // (not asking WebGL yet)
  VizCfg.onChange(offMove);
  var glNow = function () { return style === "flow" && flowOk() ? flow : style === "waves" && wavesOk() ? waves : style === "pipes" && pipesOk() ? pipes : style === "gazer" && gazerOk() ? gazer : style === "stars" && starsOk() ? stars : null; };

  // Web Audio on the player's <audio> (once: from then on the music goes through it)
  function hook() {
    if (an) { if (ctx.state !== "running") ctx.resume(); return true; }
    try {
      var AC = window.AudioContext || window.webkitAudioContext, shadow = shadowWanted();
      // (shadow mode hears nothing but what it's sent, so it can listen at 22 kHz: half the
      // sound to fetch and half the analysing, for the same detail in the bands)
      ctx = null;
      if (shadow) { try { ctx = new AC({ sampleRate: SH_RATE }); } catch (e) { ctx = null; } }
      if (!ctx) ctx = new AC();
      an = ctx.createAnalyser();
      an.fftSize = ctx.sampleRate <= 24000 ? 2048 : 4096; an.smoothingTimeConstant = 0; an.minDecibels = -100; an.maxDecibels = 0;
      buf = new Float32Array(an.frequencyBinCount);
      tbuf = new Float32Array(an.fftSize);
      if (shadow) {
        mode = "shadow";                             // (heard, not played: turned right down after the analyser)
        gain0 = ctx.createGain(); gain0.gain.value = 0;
        an.connect(gain0); gain0.connect(ctx.destination);
        ["pause", "seeking", "emptied"].forEach(function (e) { audio.addEventListener(e, shStop); });
      } else {
        mode = "direct";
        var src = ctx.createMediaElementSource(audio);
        src.connect(ctx.destination); src.connect(an);
      }
      audio.addEventListener("play", function () { if (ctx.state !== "running") ctx.resume(); });
      if (ctx.state !== "running") ctx.resume();
      edges = [];
      var topHz = Math.min(16000, ctx.sampleRate * 0.47);   // (40 Hz to 16 kHz, or as high as it hears)
      for (var b = 0; b <= BANDS; b++)
        edges.push(Math.min(an.frequencyBinCount, Math.max(1, Math.floor(40 * Math.pow(topHz / 40, b / BANDS) * an.fftSize / ctx.sampleRate))));
      diag({ event: "hooked", browser: browser(), rate: ctx.sampleRate, state: ctx.state, mode: mode });
      return true;
    } catch (e) {
      diag({ event: "hook-failed", browser: browser(), err: String(e).slice(0, 200) });
      an = null;
      return false;
    }
  }

  // how loud what it hears is: the <audio>'s volume, or (shadow mode) the song as it is
  var vol = function () { return mode === "shadow" ? 1 : audio.volume || 0; };

  // shadow mode: keep the piece of the song that's playing going, silently, in step with it
  function feed() {
    if (mode !== "shadow") return;
    var t = cur(), rk = t && /^\d+$/.test(String(t.ratingKey)) ? String(t.ratingKey) : null;
    if (rk !== sh.rk) { shStop(); sh = { rk: rk, bufs: {}, loading: {}, bad: false, src: null, k: -1, at: 0, from: 0, dur: t && t.duration ? t.duration / 1000 : 0 }; }
    if (!rk || sh.bad) return;
    var now = audio.currentTime || 0, k = Math.floor(now / CHUNK);
    shLoad(k);
    if (now - k * CHUNK > CHUNK - 6) shLoad(k + 1);
    if (audio.paused || audio.seeking || audio.readyState < 2) return shStop();
    if (ctx.state !== "running") ctx.resume();
    var b = sh.bufs[k];
    if (!b) return shStop();
    if (sh.src && sh.k === k && Math.abs(sh.from + (ctx.currentTime - sh.at) - now) < 0.35) return;   // (in step: the TV's clock and the song's differ a little)
    if (sh.src && sh.k === k) resyncs++;
    shStop();
    var off = now - k * CHUNK;
    if (off < 0 || off >= b.duration) return;
    var s = ctx.createBufferSource();
    s.buffer = b; s.connect(an); s.start(0, off);
    sh.src = s; sh.k = k; sh.at = ctx.currentTime; sh.from = now;
  }
  function shStop() {
    if (!sh.src) return;
    try { sh.src.stop(); } catch (e) { /* */ }
    try { sh.src.disconnect(); } catch (e) { /* */ }
    sh.src = null;
  }
  // a piece of the song from the server (once; the ones far from where it's playing let go)
  function shLoad(k) {
    var mine = sh, rk = sh.rk;
    if (mine.bufs[k] || mine.loading[k] || (mine.dur && k * CHUNK >= mine.dur)) return;
    mine.loading[k] = true;
    var x = new XMLHttpRequest(), t0 = Date.now();
    var want = RATES.indexOf(ctx.sampleRate) >= 0 ? ctx.sampleRate : 44100;
    x.open("GET", "/api/vizpcm/" + rk + "?from=" + k * CHUNK + "&len=" + CHUNK + "&rate=" + want + "&fmt=f32" +
      (window.SK && SK.key ? "&k=" + encodeURIComponent(SK.key) : ""));
    x.responseType = "arraybuffer";
    x.onload = function () {
      if (sh !== mine) return;
      if (x.status !== 200) {
        if (x.status === 404) { mine.bad = true; diag({ event: "shadow-none", browser: browser(), status: x.status }); }
        else setTimeout(function () { delete mine.loading[k]; }, 5000);   // (tried again in a moment)
        return;
      }
      var pcm = new Float32Array(x.response), rate = +x.getResponseHeader("X-Viz-Rate") || want;
      if (!pcm.length) return;
      var b = ctx.createBuffer(1, pcm.length, rate);
      b.getChannelData(0).set(pcm);                   // (a copy, not a loop: quick on the TV too)
      mine.bufs[k] = b;
      loadedAt = performance.now(); loadMs = Date.now() - t0;
      for (var j in mine.bufs) if (+j < k - 1 || +j > k + 2) delete mine.bufs[j];
      if (!timed.shadow) { timed.shadow = true; diag({ event: "shadow", browser: browser(), ms: Date.now() - t0, kb: Math.round(x.response.byteLength / 1024) }); }
    };
    x.onerror = function () { if (sh === mine) setTimeout(function () { delete mine.loading[k]; }, 5000); };
    x.send();
  }

  // the bands now, 0..1 (as viz.js); top: the loudest bin's dB (for hearing anything at all)
  var top = -Infinity;
  var out = new Float32Array(BANDS);
  function read() {
    an.getFloatFrequencyData(buf);
    top = -Infinity;
    var lift = 13.5 - 20 * Math.log10(Math.max(0.01, vol()));
    for (var b = 0; b < BANDS; b++) {
      var m = -Infinity, end = Math.max(edges[b] + 1, edges[b + 1]);
      for (var i = edges[b]; i < end; i++) if (buf[i] > m) m = buf[i];
      if (m > top) top = m;
      out[b] = Math.min(1, Math.max(0, (m + lift + 70) / 70));
    }
    return out;
  }

  // the song in the corner
  function paintSong() {
    var t = cur(), key = t ? t.ratingKey + "|" + t.title : "";
    if (key === songKey) return;
    var was = songKey;
    songKey = key;
    if (was && key) infoTo("song");                   // (a new song: Show At Start Of New Song shows it)
    el.querySelector(".tvz-title").textContent = t ? t.title || "" : "";
    el.querySelector(".tvz-artist").textContent = t ? t.artist || "" : "";
    el.querySelector(".tvz-album").textContent = t && t.album ? t.album + (t.year ? " · " + t.year : "") : "";
    var art = t ? albumArt(t.albumKey, 240) : "";
    if (art) { artImg.src = art; artImg.style.visibility = ""; } else { artImg.removeAttribute("src"); artImg.style.visibility = "hidden"; }
    el.querySelector(".tvz-song").hidden = !t;
  }

  // its name top left for a moment (with how to change it, the first time)
  var themeTold;                                       // (the theme's name last shown on it)
  function announce(help) {
    var shown = VIZ_GL.indexOf(style) >= 0 && !glNow() ? "bars" : style;
    var n = VIZ_STYLES.filter(function (s) { return s[0] === shown; })[0];
    themeTold = VizTheme.label();
    label.querySelector(".tvz-n").textContent = (n ? n[1] : "") + (themeTold && vizThemed(shown) ? " · " + themeTold : "");
    label.querySelector("small").hidden = !help;
    label.classList.remove("fading"); label.hidden = false;
    clearTimeout(labelTimer);
    labelTimer = setTimeout(function () {
      label.classList.add("fading");
      labelTimer = setTimeout(function () { label.hidden = true; }, 600);
    }, help ? 4000 : 1800);
  }

  // how finely it's drawn and how often (vizqual.js): where each visualiser settles is kept for this TV (tv.vizRes), and
  // each change is a line in the server's log. An even 30 a second on Samsung's (smoother than as fast as they can,
  // unevenly); elsewhere every frame while it keeps up, else an even 30 too, sooner than a coarser picture
  var loadedAt = 0, loadMs = 0, openedAt = 0, lastRaw = 0;
  var qual = VizQual.make({ tv: true, store: "tv.vizRes", log: function (o) {
    diag({ event: "res", browser: browser(), style: style, px: o.px, detail: o.detail, dir: o.dir, why: o.why, gapMs: o.gapMs, drawMs: o.drawMs, pace: o.fps, vs: o.vs });
  } });
  VizQual.onChange(function () { qual.again(); });
  function frame(now) {
    raf = requestAnimationFrame(frame);
    now = now || performance.now();
    if (lastRaw) {
      var g = now - lastRaw;
      if (fps) {
        fps.raw++;
        if (g > 100) fps.stalls++;
        if (g > fps.worst) { fps.worst = g; fps.worstAt = now - openedAt; fps.worstLoad = loadedAt ? now - loadedAt : -1; }
      }
    }
    lastRaw = now;
    if (!qual.tick(now)) return;
    var t0 = performance.now();
    draw(now);
    var took = performance.now() - t0;
    if (fps) fps.draw += took;
    qual.drew(now, took);
  }
  var resyncs = 0, boxW = 0, boxH = 0;
  // (the overlay's size, read when it opens or the window changes, not every frame)
  var measure = function () { boxW = el.clientWidth; boxH = el.clientHeight; };
  window.addEventListener("resize", function () { if (isOpen) measure(); });
  function draw(now) {
    if (!boxW) measure();
    var w = boxW, h = boxH;
    paintSong();
    if (!w || !h) return;
    feed();
    var dt = Math.min(0.1, Math.max(0.001, (now - (lastT || now - 16)) / 1000));
    lastT = now;
    var r0 = performance.now();
    var v = read(), i;
    if (fps) fps.read += performance.now() - r0;
    // (Sound Sensitivity, and your own words over it, as on the phones and PCs: 2026-12-11)
    var gn = +VizCfg.c.gain || 1;
    if (gn !== 1) { for (i = 0; i < BANDS; i++) vGain[i] = Math.min(1, v[i] * gn); v = vGain; }
    var say = VizCfg.c.wordsOn ? String(VizCfg.c.words || "").replace(/^\s+|\s+$/g, "") : "";
    if (say) { if (wordsEl.textContent !== say) { wordsEl.textContent = say; wordsEl.style.fontSize = Math.max(28, Math.min(w / Math.max(6, say.length * 0.62), h / 4)) + "px"; } wordsEl.hidden = false; }
    else if (!wordsEl.hidden) wordsEl.hidden = true;
    // (as at 60 frames a second, whatever the pace: rise 70% of the way a frame, fall 18%;
    // peaks held 0.4 s, then falling 0.6 a second)
    var up = 1 - Math.pow(0.3, dt * 60), down = 1 - Math.pow(0.82, dt * 60);
    for (i = 0; i < BANDS; i++) {
      lv[i] = v[i] > lv[i] ? lv[i] + (v[i] - lv[i]) * up : lv[i] + (v[i] - lv[i]) * down;
      if (lv[i] >= pk[i]) { pk[i] = lv[i]; hold[i] = 0.4; } else if (hold[i] > 0) hold[i] -= dt; else pk[i] = Math.max(0, pk[i] - 0.6 * dt);
    }
    listen();
    var gv = glNow();
    // (audit 4 Dec: Thunderstorm's pictures let go when it's left for one vizscene.js doesn't draw, as viz.js)
    if (typeof VizScene !== "undefined" && VizScene.away && VizScene.styles.indexOf(style) < 0) VizScene.away();
    var c = !gv ? cv : gv === flow ? cvFlow : gv === pipes ? cvPipes : gv === stars ? cvStars : gv === gazer ? cvGazer : cvWaves;
    if (c !== shown) { cv.hidden = c !== cv; cvFlow.hidden = c !== cvFlow; cvWaves.hidden = c !== cvWaves; cvPipes.hidden = c !== cvPipes; cvStars.hidden = c !== cvStars; cvGazer.hidden = c !== cvGazer; shown = c; }
    // (each style its own level: one slow one doesn't lower the rest. In the screen's own pixels, so a TV whose page is
    // 960 wide at 2 pixels to each can still be drawn sharp)
    var Q = qual.plan(gv === stars && gv ? "stars+" : style, gv && gv === stars ? "points" : gv ? "gl" : VizClassic.trails(style) ? "trails" : "d2", w, h, window.devicePixelRatio || 1, true, now), scale = Q.scale, cw = Q.w, ch = Q.h;
    if (gv && gv.quality) gv.quality(Q);
    if (!gv) VizQual.size2d(cv, g, cw, ch);
    else if (gv.resize) gv.resize(cw, ch);
    else if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    var bass = 0, energy = 0;
    for (i = 0; i < 6; i++) bass += v[i];
    bass /= 6;
    for (i = 0; i < BANDS; i++) energy += lv[i];
    energy /= BANDS;
    var sens = VizCfg.c.beat;
    var beat = bass > 0.3 / sens && bass > bassAvg * (1 + 0.25 / sens) && now - lastBeat > 350
      ? Math.min(1, (bass / Math.max(0.05, bassAvg) - 1) * 2 * sens) : 0;
    if (beat) lastBeat = now;
    bassAvg += (bass - bassAvg) * (1 - Math.pow(0.95, dt * 60));
    timing(now, cw, ch, !!gv);
    // a theme (viztheme.js): its effects over it; on the TVs fewer of them, and fewer pixels.
    // (a band's: on while a song of theirs plays)
    var pt = cur();
    VizTheme.track(pt);                               // (a book's too)
    var th = VizTheme.now(), tl = VizTheme.label();
    if (tl !== themeTold) { if (tl && vizThemed(style)) announce(false); else themeTold = null; }   // (a new theme: its name, briefly)
    VizTheme.showing(style);                          // (C&C's Tiberium is left off Thunderstorm)
    VizTheme.scenery(style === "vapor" && typeof VizVapor !== "undefined" && VizVapor.scenery ? VizVapor.scenery()   // (Vaporwave: its skyline, for the sky things;
      : style === "storm" && typeof VizScene !== "undefined" && VizScene.stormScenery ? VizScene.stormScenery() : null);   // Thunderstorm: its picture's sky, for the flyers)
    if (th && VizTheme.uses("effects") && !(gv && gv === gazer) && (gv || vizThemed(style))) {   // (Star Gazer: nothing of a theme's over it)
      if (cvFx.hidden) cvFx.hidden = false;
      var fs = Math.min(1, (TIZEN ? 640 : 960) * Math.min(1, Q.px / 800) / Math.max(w, h)), fw = Math.round(w * fs), fh = Math.round(h * fs);
      if (cvFx.width !== fw || cvFx.height !== fh) { cvFx.width = fw; cvFx.height = fh; }
      VizTheme.fx(gFx, fw, fh, dt, beat, energy, TIZEN, !!gv && gv !== pipes && gv !== stars && VizTheme.uses("shapes") && VizCfg.c.themeShapes !== "off");
    } else if (!cvFx.hidden) { cvFx.hidden = true; gFx.clearRect(0, 0, cvFx.width, cvFx.height); }
    if (gv) {
      if (gv.cornerInfo) gv.cornerInfo(!!songKey && infoShown);   // (the song in the corner: Flow can leave its copy out)
      if (gv === flow && songKey && flowPlay(songKey)) titled = null;   // (a new play, even of the same song: its title again)
      if (gv.title && songKey !== titled) {
        titled = songKey;
        var tk = cur();
        if (tk) { gv.title(tk.title || "", tk.artist || ""); if (gv.art) gv.art(artImg); }
      }
      gv.draw(lv, beat);
      return;
    }
    var st = VizClassic.styles.indexOf(style) >= 0 ? style : "bars";
    VizClassic.draw(st, g, cv, { lite: Q.lite, cheap: Q.cheap, rich: Q.rich, W: cw, H: ch, dpr: scale, lv: lv, pk: pk, beat: beat, energy: energy, t: now / 1000, dt: dt,
      n: BANDS, step: 1 });
  }

  // does it hear anything? Only while the music's playing (and moving on): 10 s of it with
  // nothing at all (not even a quiet intro's hiss) and this TV can't
  function listen() {
    if (!probe || probe.done) return;
    if (top > -140) {
      probe.done = true;
      diag({ event: "heard", browser: browser(), mode: mode, db: Math.round(top), after: (audio.currentTime - (probe.at0 || 0)).toFixed(1) });
      return;
    }
    if (mode === "shadow") return;                    // (what it hears there is the server's: nothing to learn)
    if (audio.paused || audio.readyState < 3 || audio.muted || !audio.volume || ctx.state !== "running") {   // (turned right down, or Web Audio not going yet: nothing to hear)
      if (ctx.state === "suspended") ctx.resume();
      probe.at0 = null; return;
    }   // (turned right down: nothing to hear)
    if (probe.at0 == null) { probe.at0 = audio.currentTime; return; }
    if (audio.currentTime - probe.at0 < 10) return;
    probe.done = true;
    diag({ event: "deaf", browser: browser(), state: ctx.state, db: String(top) });
    lsSet("tv.vizDeaf", String(Date.now())); lsSet("tv.vizResume", "1");
    close();
    try { saveQueue(); } catch (e) { /* */ }
    toast("This TV doesn't let the visualiser hear the music directly. Starting again another way…", 4000);
    setTimeout(function () { location.reload(); }, 1800);
  }

  // frames a second, for each one, once it's been on 8 s (into the server's log, once a visit)
  function timing(now, cw, ch, gl) {
    if (!fps || fps.style !== style || now < fps.t0) {
      fps = { style: style, t0: fps && fps.style === style ? fps.t0 : now + 2000, n: 0, raw: 0, draw: 0, read: 0, worst: 0, worstAt: 0, worstLoad: -1, stalls: 0, resync0: resyncs };
      return;
    }
    fps.n++;
    if (timed[style] || now - fps.t0 < 20000) return;
    timed[style] = true;
    // (how long a frame took to draw, and the analysing part of it, on average; the longest
    // gap between two frames; how often the shadow sound had to be put back in step)
    diag({ event: "fps", browser: browser(), style: style, gl: gl ? 1 : 0, size: cw + "x" + ch, fps: (fps.n / ((now - fps.t0) / 1000)).toFixed(1),
      pace: Math.round(1000 / qual.pace()), drawMs: (fps.draw / fps.n).toFixed(1), readMs: (fps.read / fps.n).toFixed(1),
      worstMs: Math.round(fps.worst), resyncs: resyncs - fps.resync0, mode: mode, rate: ctx.sampleRate,
      // (the browser's own frames a second; gaps over 0.1 s; when the longest was, s after
      // opening, and ms after a piece of sound arrived; the share of pixels; a piece's fetch)
      rawFps: (fps.raw / ((now - fps.t0) / 1000)).toFixed(1), stalls: fps.stalls, worstAt: (fps.worstAt / 1000).toFixed(1),
      worstAfterLoad: Math.round(fps.worstLoad), res: qual.now().px, detail: qual.now().detail,
      screen: w + "x" + h + "@" + (window.devicePixelRatio || 1), pieceMs: loadMs, piece: CHUNK });
  }

  function open() {
    if (isOpen) return;
    if (!window.AudioContext && !window.webkitAudioContext) return toast("This TV can't show the visualiser", 4000);
    // (audit 11 Dec, L27: opened from the phone while a music video was up, it went underneath and took the remote's
    // keys. The video is put away first - the song on from where it got to, playing if it was - as tvmv.js does this)
    if (window.TvMv && TvMv.isOpen()) TvMv.close(true);
    if (!hook()) return toast("The visualiser couldn't start on this TV", 4000);
    isOpen = true;
    clearTimeout(awayTimer);
    if (startPending) {
      startPending = false;
      var d = VizCfg.c.startStyle;
      if (d !== style && styles.indexOf(d) >= 0 && works(d)) { style = d; titled = null; lsSet("ppe.vizStyle", style); }
    }
    if (!probe) probe = { at0: null, done: false };
    el.hidden = false; songKey = null; titled = null; fps = null;
    infoTo("enter");
    document.body.classList.add("tvz-on");
    openedAt = performance.now(); boxW = 0; qual.rest(); lastRaw = 0; shown = null;
    raf = requestAnimationFrame(frame);
    announce(true);
    told();
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    el.hidden = true;
    cancelAnimationFrame(raf); raf = 0; lastT = 0; lastRaw = 0;
    document.body.classList.remove("tvz-on");
    shStop();
    for (var i = 0; i < BANDS; i++) { lv[i] = 0; pk[i] = 0; }
    clearTimeout(labelTimer); label.hidden = true; clearTimeout(infoTimer);
    if (S.screen === "np") focusEl(btn);
    // (audit 4 Dec: closed for half a minute: Thunderstorm's pictures let go, as viz.js; back sooner, as it was)
    clearTimeout(awayTimer);
    awayTimer = setTimeout(function () { if (!isOpen && typeof VizScene !== "undefined" && VizScene.away) VizScene.away(); }, 30000);
    told();
  }
  var awayTimer = 0;
  // the next one that works here, or the one before (round and round)
  function step(by) {
    var i = styles.indexOf(style);
    for (var k = 1; k <= styles.length; k++) {
      var s = styles[(i + by * k + styles.length * k) % styles.length];
      if (works(s)) { style = s; break; }
    }
    titled = null;
    lsSet("ppe.vizStyle", style);
    announce(false);
    told();
  }

  // from the app: {set: its settings (VizCfg.c), style, open: true (show it) / false (close it)}
  function apply(arg) {
    if (!arg || typeof arg !== "object") return;
    var s = arg.set, c = VizCfg.c, k, f;
    // (audit 4 Dec: Flow and Waves start afresh only when one of their own settings changed. Every set did it, so each
    // tick in the app's menu - any visualiser's - restarted them. Not for their ticked or saved lists either: a tick is
    // taken up as it is (vizPoolNew), as in the app)
    var own = function (o) { var out = {}, n; for (n in o) if (n !== "pool" && n !== "saved") out[n] = o[n]; return JSON.stringify(out); };
    var flowWas = own(c.flow), wavesWas = own(c.waves);
    if (s && typeof s === "object") {
      for (k in c) {
        if (!(k in s)) continue;
        if (typeof c[k] === "object") { if (s[k] && typeof s[k] === "object") for (f in c[k]) if (typeof s[k][f] === typeof c[k][f]) c[k][f] = s[k][f]; }
        else if (typeof s[k] === typeof c[k]) c[k] = s[k];
      }
      VizCfg.save();
      if (flow && own(c.flow) !== flowWas) flow.next();
      if (waves && own(c.waves) !== wavesWas) waves.next();
    }
    // (Picture Quality for this TV, from Settings › Visualisers › On a TV, 2026-12-19: kept on the TV, its own)
    if (typeof arg.quality === "string") { VizQual.set(arg.quality); told(); }
    // (one shown now, its name tapped in the app's menu, no ticks changed: VizVisit, 2026-12-03)
    if (arg.visit && typeof arg.visit === "object" && typeof arg.visit.v === "string" && typeof VizVisit !== "undefined") VizVisit.ask(arg.visit.v, arg.visit.key);
    if (styles.indexOf(arg.style) >= 0 && works(arg.style)) { startPending = false; style = arg.style; titled = null; lsSet("ppe.vizStyle", style); if (isOpen) announce(false); }
    // (a theme ticked or Reset To Auto in the app's menu, while it controls this TV: viz.js)
    if (arg.theme && typeof arg.theme === "object" && typeof VizTheme !== "undefined") {
      if (typeof arg.theme.toggle === "string") VizTheme.toggle(arg.theme.toggle); else if (Array.isArray(arg.theme.many) && VizTheme.toggleMany) VizTheme.toggleMany(arg.theme.many, !!arg.theme.on); else if ("pin" in arg.theme) VizTheme.pin(null);
      if (VizTheme.refresh) VizTheme.refresh();
    }
    if (arg.open === true) {
      if (!cur()) return toast("Play something first, then the visualiser", 4000);
      if (S.screen !== "np") openNp();
      if (!isOpen) open();
    } else if (arg.open === false) close();
    else if (s && !arg.quiet) toast("Visualiser settings updated");
  }
  // what's showing, for the app controlling this TV (tv.js remoteState: its visualiser menu shows and drives it)
  function remote() {
    var T = typeof VizTheme !== "undefined" ? VizTheme : null;
    return { open: isOpen, style: style, quality: VizQual.mode(), works: styles.filter(function (s) { return VIZ_GL.indexOf(s) >= 0 ? vizOn(s) : works(s); }),
      pinned: T && T.pinned ? T.pinned() : [], none: T && T.none ? T.none() : false, auto: T && T.onNow ? T.onNow() : [] };
  }
  var told = function () { if (typeof remoteChanged === "function") remoteChanged(); };

  btn.onclick = open;
  // what the remote's up/down steps through in the visualiser showing (null: it has no scenes or shapes)
  function shapeStepper() {
    if (style === "storm" && typeof VizScene !== "undefined" && VizScene.storm) return VizScene.storm;
    if (style === "vapor" && typeof VizVapor !== "undefined") return VizVapor;
    if (style === "psalm" && typeof VizPsalm !== "undefined") return VizPsalm;
    if (style === "maze" && typeof VizMaze !== "undefined") return VizMaze;   // (a new maze)
    if (style === "aqua" && typeof VizAqua !== "undefined") return VizAqua;   // (a new tank)
    if (style === "bounce" && typeof VizBounce !== "undefined") return VizBounce;   // (the other logo)
    if (style === "slice" && typeof VizSlice !== "undefined") return VizSlice;   // (the next stage)
    var gv = glNow();
    return gv && gv.next ? gv : null;                 // (Star Gazer, and the TVs' own Starfield: none)
  }
  // the remote, while it's open (before tv.js's keys)
  document.addEventListener("keydown", function (ev) {
    if (!isOpen) return;
    var k = ev.keyCode, by = k === 39 || k === 40 ? 1 : k === 37 || k === 38 ? -1 : 0;
    if (k === 13) { ev.preventDefault(); ev.stopImmediatePropagation(); return infoTo("tap"); }   // OK: the song, for a while
    // up/down: the visualiser's own next scene or shape (Vaporwave's scenes, Psalms', Flow's and Waves' shapes, Pipes' next screen), as the
    // app's next-shape button; left/right: the next visualiser (the user's, 2026-11-30). One with none: the visualiser
    var g = (k === 38 || k === 40) ? shapeStepper() : null;
    if (g) { ev.preventDefault(); ev.stopImmediatePropagation(); if (by > 0) g.next(true); else if (g.prev) g.prev(); return; }
    if (by) { ev.preventDefault(); ev.stopImmediatePropagation(); return step(by); }
    if (k === 10009 || k === 27 || k === 8) { ev.preventDefault(); ev.stopImmediatePropagation(); return close(); }
  }, true);
  // (audit 4 Dec: StormAmp's Android app on a TV box hands Back to window.ppeBack (MainActivity), not as a key, and
  // tv.js's went back a screen underneath and left this up. Back puts this away first, as the key above; as viz.js)
  var back0 = window.ppeBack;
  if (back0) window.ppeBack = function () { if (isOpen) { close(); return true; } return back0(); };
  document.addEventListener("visibilitychange", function () {
    if (!isOpen) return;
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; if (flow && flow.songAway) flow.songAway(); if (waves && waves.songAway) waves.songAway(); } else if (!raf) { lastT = 0; lastRaw = 0; qual.rest(); fps = null; raf = requestAnimationFrame(frame); }
  });

  // started again after it couldn't hear: the music on from where it was, on Now Playing
  if (lsGet("tv.vizResume") === "1") {
    lsSet("tv.vizResume", null);
    var restore0 = restoreQueue;
    restoreQueue = function () {
      restore0();
      if (cur()) setTimeout(function () { P.play(); openNp(); }, 300);
    };
  }

  // the person's accent colour (#rrggbb, or none: StormAmp's own), for the visualisers' "Accent colour"
  function accent(hex) {
    var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || "");
    VizPal.setAccent(m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [229, 160, 13]);
  }
  return { open: open, close: close, step: step, apply: apply, accent: accent, remote: remote, isOpen: function () { return isOpen; },
    state: function () { return { open: isOpen, style: style, deaf: deaf(), mode: mode, shadow: { rk: sh.rk, k: sh.k, playing: !!sh.src, have: Object.keys(sh.bufs), bad: sh.bad, lag: sh.src ? +(sh.from + (ctx.currentTime - sh.at) - audio.currentTime).toFixed(3) : null }, audio: ctx && ctx.state, clock: ctx && ctx.currentTime, top: top, levels: Array.prototype.map.call(lv, function (x) { return +x.toFixed(2); }) }; } };
})();
