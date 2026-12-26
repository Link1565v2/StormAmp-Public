"use strict";
// The visualiser by itself (viz.html), for StormLight's own StormAmp screen (24 Dec 2026): the same visualisers as the
// web app's and the TVs' (viz.js, tvviz.js), filling the window, drawn for a song another player is playing. That player
// says what's on (window.stormViz.set, at each change and about once a second); between times this page's own clock goes on.
// - No sound is played or fetched: a library song's levels come from the server (/api/vizlevels, as a phone browser's).
//   A Tidal song or a book has none, so the picture moves as in silence.
// - The settings, themes and accent colour are the person's (/api/prefs), read when it opens and again at a new song if
//   that's a minute ago or more. Nothing is ever saved to the server from here. Which visualiser is up is this browser's own
//   (ppe.vizStyle, as everywhere), or Default Visualiser when it opens.
// - The web app's visualiser menu (vizpick.js) is handed over a page at a time for that player to draw (stormViz.menu, pick,
//   show); nothing of it is drawn here. What's picked in it is kept in this browser only (ppe.vizPicks), over the settings
//   from the server, until its Reset All.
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
  // (for the menu, which asks of them all: whether there's WebGL, not each one made to see; one that failed is left out)
  let webgl;
  const able = (s) => {
    if (!gl[s]) return true;
    if (gl[s].v !== undefined) return !!gl[s].v;
    if (webgl === undefined) {
      const x = document.createElement("canvas").getContext("webgl"), e = x && x.getExtension("WEBGL_lose_context");
      webgl = !!x;
      if (e) e.loseContext();
    }
    return webgl;
  };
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

  // ---- the menu, for the player to draw: the web app's own (vizPickTree), a page at a time. A row's id is the way to it from
  // the top. Left out: Cover, Save A Picture and Open As Window (that player's own business, or no use there), and saving,
  // saving over and deleting a Saved List (they're the person's, on the server)
  let tree = null;
  if (typeof window.esc !== "function") window.esc = (s) => String(s).replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";");   // (app.js's, which vizSettings' lists use)
  const LEFT_OUT = ["off", "shot", "panel", "save", "resave", "unsave"];
  const RESET = { id: "r:all", label: "Reset All", note: "Asks First", kids: [
    { id: "say", label: "Put everything picked here back to your own StormAmp settings, and the theme and Picture Quality to Auto?", say: true },
    { id: "yes", label: "Reset All", pick: { kind: "resetall" } }] };
  function trim(items) {
    const out = [];
    for (const it of items) {
      if (it.sep) { if (out.length && !out[out.length - 1].sep) out.push(it); continue; }
      if (it.pick && LEFT_OUT.includes(it.pick.kind)) continue;
      if (it.id === "r:all") { out.push(RESET); continue; }
      const kids = it.kids && trim(it.kids);
      if (kids && !kids.length && !it.pick) continue;      // (Saved Lists, with none saved)
      out.push(kids ? Object.assign({}, it, { kids: kids.length ? kids : undefined }) : it);
    }
    while (out.length && out[out.length - 1].sep) out.pop();
    return out;
  }
  function showingNow() {
    const g = { storm: VizScene.storm, vapor: VizVapor, psalm: VizPsalm, maze: VizMaze }[style] || (gl[style] && gl[style].v);
    try { return g && g.showing ? { [style]: g.showing() } : {}; } catch (e) { return {}; }
  }
  const build = () => (tree = trim(vizPickTree({ on: true, style, works: able, cfg: VizCfg.c, pinned: VizTheme.pinned(), none: VizTheme.none(), auto: VizTheme.onNow(),
    showing: showingNow(), quality: VizQual.mode() })));
  const way = (id) => (id == null || id === "" ? [] : String(id).split("/"));
  const seg = (it) => String(it.id).replace(/[%/]/g, encodeURIComponent);   // (a list's name can have a "/" in it)
  // the page at a way (or the nearest above it still there), as plain data
  function menu(id) {
    let items = build(), title = "Visualiser", at = [];
    for (const s of way(id)) {
      const it = items.find((x) => !x.sep && seg(x) === s);
      if (!it || !it.kids) break;
      items = it.kids; title = it.label; at.push(s);
    }
    const out = { id: at.join("/"), title, rows: items.map((it) => {
      if (it.sep) return { kind: "line" };
      const r = { id: at.concat(seg(it)).join("/"), label: String(it.label), kind: it.say ? "heading" : it.box ? "check" : it.pick ? "pick" : "more" };
      if (it.checked) r.on = true;
      if (it.some) r.some = true;
      if (it.off) r.off = true;
      if (it.note) r.note = String(it.note);
      if (it.kids && it.pick) r.more = true;
      if (it.show) r.show = true;
      return r;
    }) };
    if (at.length) out.parent = at.slice(0, -1).join("/");
    return out;
  }
  // a row picked, or its box ticked (name: its name instead, for one that has "show"); its page after. From the tree last
  // handed over, so a tick does what the row said
  function choose(id, byName) {
    const w = way(id);
    let items = tree || build(), it = null;
    for (const s of w) { it = (items || []).find((x) => !x.sep && seg(x) === s); if (!it) break; items = it.kids; }
    const p = it && !it.off && (byName ? it.show : it.pick);
    if (p) { act(p); name(); }
    return menu(it && !it.pick && it.kids ? id : p && p.kind === "resetall" ? "" : w.slice(0, -1).join("/"));
  }
  // (as viz.js's choose)
  function act(p) {
    const C = VizCfg.c;
    if (p.kind === "viz") return show(p.v);
    if (p.kind === "theme") return p.vals ? VizTheme.toggleMany(p.vals, p.on) : p.val ? VizTheme.toggle(p.val) : VizTheme.pin(null);
    if (p.kind === "quality") return VizQual.set(p.val);
    if (p.kind === "show") { VizVisit.ask(p.v, p.val); return show(p.v); }
    if (p.kind === "resetall") {
      picks = {}; put("ppe.vizPicks", "{}");
      VizCfg.reset(); if (mine) VizCfg.take(mine);         // (the defaults first, for any the server's copy doesn't have)
      VizTheme.pin(null); VizQual.set("auto");
      return;
    }
    const was = JSON.parse(JSON.stringify(C)), go = vizPickApply(C, p, C), differs = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
    for (const k of Object.keys(C)) {
      if (!C[k] || typeof C[k] !== "object") { if (differs(C[k], was[k])) picks[k] = C[k]; continue; }
      for (const f of Object.keys(C[k])) if (differs(C[k][f], (was[k] || {})[f])) (picks[k] = picks[k] || {})[f] = C[k][f];
    }
    put("ppe.vizPicks", JSON.stringify(picks));
    VizCfg.save();                                         // (kept in this browser: with no app.js here there's nothing to send it with)
    if (go) show(p.v);
  }

  // ---- the person's settings, then on
  // picks: what was picked in the menu here, by setting; mine: the settings as the server last gave them, without those
  let prefsAt = 0, prefsWas = "", mine = null, picks = {};
  try { const x = JSON.parse(get("ppe.vizPicks")); if (x && typeof x === "object" && !Array.isArray(x)) picks = x; } catch (e) {}
  function withPicks(s) {
    const out = Object.assign({}, s);
    for (const k of Object.keys(picks)) {
      const x = picks[k];
      out[k] = x && typeof x === "object" ? Object.assign({}, s[k], x) : x;
    }
    return out;
  }
  async function prefs() {
    prefsAt = Date.now();
    const r = await fetch("/api/prefs");
    if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status });
    const p = await r.json(), m = /^#?([0-9a-f]{6})$/i.exec(p.accent || ""), n = m ? parseInt(m[1], 16) : 0xe5a00d;
    VizPal.setAccent([n >> 16, (n >> 8) & 255, n & 255]);
    const s = JSON.stringify(p.viz || null);
    if (s !== prefsWas) { prefsWas = s; if (p.viz) { mine = p.viz; VizCfg.take(withPicks(mine)); } }
  }
  async function start() {
    try { await prefs(); } catch (e) {
      if (e.status === 401 || e.status === 403) { document.title = "Not Signed In"; return; }
      return setTimeout(start, 5000);                  // (StormAmp starting again, or out of reach a moment)
    }
    if (window.StormPics) StormPics.start();           // (Thunderstorm's own pictures: asked for only once signed in)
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
    window.stormViz = { set, next: () => step(1), prev: () => step(-1), menu, pick: (id) => choose(id, false), show: (id) => choose(id, true) };
  }
  start();
})();
