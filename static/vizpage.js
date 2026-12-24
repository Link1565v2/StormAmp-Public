"use strict";
// The visualiser by itself (viz.html), for Marquee VR's own StormAmp screen (24 Dec 2026): the same visualisers as the
// web app's and the TVs' (viz.js, tvviz.js), filling the window, drawn for a song another player is playing. That player
// says what's on (window.stormViz.set, at each change and about once a second); between times this page's own clock goes on.
// - No sound is played or fetched: a library song's levels come from the server (/api/vizlevels, as a phone browser's).
//   A Tidal song or a book has none, so the picture moves as in silence.
// - The settings, themes and accent colour are the person's (/api/prefs), read when it opens and again at a new song if
//   that's a minute ago or more. Nothing is ever saved to the server from here. Which visualiser is up is this browser's own
//   (ppe.vizStyle, as everywhere), or Default Visualiser when it opens.
// - document.title is the visualiser's name. Signed out, it's "Not Signed In", and there's no window.stormViz.
(() => {
  const BANDS = 64, FPS = 50, PIECE_S = 20, PER = PIECE_S * FPS;      // (levels: app.py viz_levels, as viz.js)
  const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const put = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const canvas = () => { const c = document.createElement("canvas"); c.hidden = true; document.body.append(c); return c; };
  const cv = canvas(), g = cv.getContext("2d");
  const GL = { flow: "VizFlow", waves: "VizMesh", pipes: "VizPipes", gazer: "VizGazer" }, gl = {};
  for (const s of Object.keys(GL)) gl[s] = { cv: canvas(), v: undefined, lost: false };   // (v: undefined not made, null can't be)
  const cvFx = canvas(), gFx = cvFx.getContext("2d");

  // ---- what's playing: song (as set() was given it), and where it is by this page's clock
  let song = null, base = 0, at = 0, playing = false;
  const pos = () => (base + (playing ? performance.now() - at : 0)) / 1000;
  const art = new Image();
  function set(o) {
    if (!o || typeof o !== "object") return;
    const was = song ? song.ratingKey : null, rk = o.rk == null ? "" : String(o.rk), now = performance.now();
    const p = Math.max(0, +o.positionMs || 0), here = pos() * 1000, on = !!o.playing;
    const text = (x) => (x == null ? "" : String(x));
    song = rk || o.title ? { ratingKey: rk, title: text(o.title), artist: text(o.artist), album: text(o.album), albumKey: text(o.albumKey), duration: +o.durationMs || 0 } : null;
    // (a little out, as word of it always is: eased over, not jumped to, so the picture doesn't stutter once a second)
    base = rk === was && on && playing && Math.abs(p - here) < 400 ? here + (p - here) * 0.2 : p;
    at = now; playing = on;
    const pic = song && song.albumKey ? "/api/thumb?a=" + encodeURIComponent(song.albumKey) + "&s=480" : "";
    if (pic !== (art.getAttribute("src") || "")) { if (pic) art.src = pic; else art.removeAttribute("src"); }
    if (rk !== was && Date.now() - prefsAt > 60000) prefs().catch(() => {});
  }

  // ---- its levels, 20 s at a time: the piece playing and the next
  let lev = { rk: "", got: new Map(), asked: new Set(), none: false };
  const levels = new Float32Array(BANDS);
  function pump(rk, t) {
    if (lev.rk !== rk) lev = { rk, got: new Map(), asked: new Set(), none: !/^\d+$/.test(rk) };
    if (lev.none) return;
    const me = lev, k0 = Math.max(0, Math.floor(t / PIECE_S)), dur = song.duration / 1000;
    for (const k of [k0, k0 + 1]) {
      if (me.asked.has(k) || (dur && k * PIECE_S >= dur)) continue;
      me.asked.add(k);
      fetch(`/api/vizlevels/${rk}?from=${k * PIECE_S}&len=${PIECE_S}`).then((r) => {
        if (r.status >= 400 && r.status < 500 && r.status !== 429) { me.none = true; return null; }   // (no such song for them: not asked again)
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.arrayBuffer();
      }).then((ab) => {
        if (!ab) return;
        me.got.set(k, new Uint8Array(ab));
        for (const j of me.got.keys()) if (j < k0 - 1 || j > k0 + 2) { me.got.delete(j); me.asked.delete(j); }
      }).catch(() => { setTimeout(() => me.asked.delete(k), 5000); });
    }
  }
  function read() {
    levels.fill(0);
    if (!song) return levels;
    const t = pos();
    pump(song.ratingKey, t);
    if (!playing) return levels;
    const j = Math.round(t * FPS), k = Math.floor(j / PER), arr = lev.got.get(k), i = (j - k * PER) * BANDS;
    if (arr && i + BANDS <= arr.length) for (let b = 0; b < BANDS; b++) levels[b] = arr[i + b] / 255;
    return levels;
  }

  // ---- which visualiser. The WebGL ones are made when they're wanted, and only the one showing is kept
  let style = "bars", titled = null;
  const names = VIZ_STYLES.map(([v]) => v);
  // Flow's and Waves' title and cover once each play of a song (vizPlayNext, vizset.js), as viz.js
  const page = Math.random().toString(36).slice(2);
  let rec = null, recSaved = 0;
  try { rec = JSON.parse(get("ppe.flowSeen")); } catch (e) {}
  const recSave = () => { recSaved = Date.now(); put("ppe.flowSeen", JSON.stringify(rec)); };
  function newPlay(key) {
    const was = rec;
    rec = vizPlayNext(rec, { key, play: null, page, pos: pos(), now: Date.now() });
    if (rec !== was || Date.now() - recSaved > 2000) recSave();
    return rec !== was;
  }
  const gate = (visible) => { if (!rec) return true; if (rec.shown) return false; if (visible) { rec.shown = true; recSave(); } return true; };
  function glOf(s) {
    const x = gl[s];
    if (!x || x.lost) return null;
    if (x.v === undefined) {
      try { x.v = window[GL[s]](x.cv, { fine: VizQual.fine() }) || null; } catch (e) { console.warn(s + " visualiser:", e); x.v = null; }
      if (x.v && x.v.gate) x.v.gate(gate);
      titled = null;
    }
    return x.v && !x.v.lost() ? x.v : null;
  }
  function letGo(but) {
    for (const s of Object.keys(gl)) if (s !== but && gl[s].v) { try { gl[s].v.free && gl[s].v.free(); } catch (e) {} gl[s].v = undefined; }
  }
  for (const s of Object.keys(gl)) {
    gl[s].cv.addEventListener("webglcontextlost", (ev) => { ev.preventDefault(); gl[s].lost = true; });
    gl[s].cv.addEventListener("webglcontextrestored", () => { try { gl[s].v && gl[s].v.free && gl[s].v.free(); } catch (e) {} gl[s].v = undefined; gl[s].lost = false; });
  }
  const works = (s) => vizOn(s) && (!gl[s] || !!glOf(s));
  function show(s) {
    if (s !== style) { style = s; titled = null; }
    put("ppe.vizStyle", s);
  }
  function step(by) {
    const n = names.length, i = names.indexOf(style);
    for (let k = 1; k < n; k++) { const s = names[(i + by * k + n * k) % n]; if (works(s)) { show(s); break; } }
    name();
  }
  // (Bars in the place of one that can't be drawn here)
  function name() {
    const s = gl[style] && !glOf(style) ? "bars" : style, t = VIZ_STYLES.find(([v]) => v === s)[1];
    if (document.title !== t) document.title = t;
  }
  VizCfg.onChange(() => { if (!vizOn(style)) show(vizNextOn(style, works) || vizNextOn(style)); });

  // ---- drawing: a frame, as viz.js's full screen and tvviz.js
  const lv = new Float32Array(BANDS), pk = new Float32Array(BANDS), hold = new Float32Array(BANDS), v = new Float32Array(BANDS);
  const qual = VizQual.make({ store: "ppe.vizRes" });
  let raf = 0, lastT = 0, bassAvg = 0, lastBeat = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!qual.tick(now)) return;
    const t0 = performance.now();
    draw(t0);
    qual.drew(now, performance.now() - t0);
  }
  function draw(now) {
    const w = innerWidth, h = innerHeight, C = VizCfg.c;
    if (!w || !h) return;
    const gain = +C.gain || 1, now0 = read();
    for (let i = 0; i < BANDS; i++) v[i] = Math.min(1, now0[i] * gain);
    const dt = Math.min(0.1, Math.max(0.001, (now - (lastT || now - 16)) / 1000));
    lastT = now;
    const up = 1 - Math.pow(0.3, dt * 60), fall = 1 - Math.pow(0.82, dt * 60);
    let bass = 0, energy = 0;
    for (let i = 0; i < BANDS; i++) {
      lv[i] += (v[i] - lv[i]) * (v[i] > lv[i] ? up : fall);
      if (lv[i] >= pk[i]) { pk[i] = lv[i]; hold[i] = 0.4; } else if (hold[i] > 0) hold[i] -= dt; else pk[i] = Math.max(0, pk[i] - 0.6 * dt);
      energy += lv[i] / BANDS;
      if (i < 6) bass += v[i] / 6;
    }
    const beat = bass > 0.3 / C.beat && bass > bassAvg * (1 + 0.25 / C.beat) && now - lastBeat > 350
      ? Math.min(1, (bass / Math.max(0.05, bassAvg) - 1) * 2 * C.beat) : 0;
    if (beat) lastBeat = now;
    bassAvg += (bass - bassAvg) * (1 - Math.pow(0.95, dt * 60));

    const gv = glOf(style), c = gv ? gl[style].cv : cv;
    name(); letGo(gv ? style : "");
    if (VizScene.away && !VizScene.styles.includes(style)) VizScene.away();
    for (const x of [cv, ...Object.values(gl).map((q) => q.cv)]) if (x.hidden !== (x !== c)) x.hidden = x !== c;
    const dpr = devicePixelRatio || 1, Q = qual.plan(style, gv ? "gl" : VizClassic.trails(style) ? "trails" : "d2", w, h, dpr, true, now);
    if (!gv) VizQual.size2d(cv, g, Q.w, Q.h);
    else {
      if (gv.quality) gv.quality(Q);
      if (gv.resize) gv.resize(Q.w, Q.h); else if (c.width !== Q.w || c.height !== Q.h) { c.width = Q.w; c.height = Q.h; }
    }
    // a theme's effects, over it (not over Star Gazer)
    VizTheme.track(song);
    const th = VizTheme.now();
    VizTheme.showing(style);
    VizTheme.scenery(style === "vapor" && VizVapor.scenery ? VizVapor.scenery() : style === "storm" && VizScene.stormScenery ? VizScene.stormScenery() : null);
    if (th && VizTheme.uses("effects") && style !== "gazer") {
      const fs = Math.min(dpr, (Q.px >= 2560 ? 1920 : Q.px >= 1600 ? 1440 : Q.px < 960 ? 720 : 960) / Math.max(w, h)), fw = Math.round(w * fs), fh = Math.round(h * fs);
      cvFx.hidden = false;
      if (cvFx.width !== fw || cvFx.height !== fh) { cvFx.width = fw; cvFx.height = fh; }
      VizTheme.fx(gFx, fw, fh, dt, beat, energy, qual.device.weak, !!gv && style !== "pipes" && VizTheme.uses("shapes") && C.themeShapes !== "off");
    } else if (!cvFx.hidden) { cvFx.hidden = true; gFx.clearRect(0, 0, cvFx.width, cvFx.height); }
    if (gv) {
      const key = song ? `${song.ratingKey}|${song.title}` : "";
      if (gv.cornerInfo) gv.cornerInfo(false);
      if (style === "flow" && song && newPlay(key)) titled = null;
      if (gv.title && key !== titled) { titled = key; if (song) { gv.title(song.title, song.artist); if (gv.art) gv.art(art); } }
      gv.draw(lv, beat);
      return;
    }
    const n = w < 340 ? BANDS / 2 : BANDS;
    VizClassic.draw(VizClassic.styles.includes(style) ? style : "bars", g, cv, { lite: Q.lite, cheap: Q.cheap, rich: Q.rich, W: cv.width, H: cv.height, dpr: Q.scale, lv, pk, beat, energy, t: now / 1000, dt, n, step: BANDS / n });
  }

  // ---- the person's settings, then on
  let prefsAt = 0, prefsWas = "";
  async function prefs() {
    prefsAt = Date.now();
    const r = await fetch("/api/prefs");
    if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status });
    const p = await r.json(), m = /^#?([0-9a-f]{6})$/i.exec(p.accent || ""), n = m ? parseInt(m[1], 16) : 0xe5a00d;
    VizPal.setAccent([n >> 16, (n >> 8) & 255, n & 255]);
    const s = JSON.stringify(p.viz || null);
    if (s !== prefsWas) { prefsWas = s; if (p.viz) VizCfg.take(p.viz); }
  }
  async function start() {
    try { await prefs(); } catch (e) {
      if (e.status === 401 || e.status === 403) { document.title = "Not Signed In"; return; }
      return setTimeout(start, 5000);                  // (StormAmp starting again, or out of reach a moment)
    }
    const kept = get("ppe.vizStyle"), d = VizCfg.c.startStyle;
    style = names.includes(kept) ? kept : "bars";
    if (names.includes(d) && works(d)) style = d;
    if (!vizOn(style)) style = vizNextOn(style, works) || vizNextOn(style);
    name();
    raf = requestAnimationFrame(frame);
    document.addEventListener("visibilitychange", () => {
      cancelAnimationFrame(raf); raf = 0;
      if (document.hidden) { for (const s of ["flow", "waves"]) { const x = gl[s].v; if (x && x.songAway) x.songAway(); } return; }
      lastT = 0; qual.rest(); raf = requestAnimationFrame(frame);
    });
    window.stormViz = { set, next: () => step(1), prev: () => step(-1) };
  }
  start();
})();
