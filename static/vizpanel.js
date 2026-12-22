"use strict";
// Flow's Control Panel (2026-12-11, the user's: "select the sub shapes etc in flow, like the G-Force control panel"):
// a small window over the visualiser with a row for each part of Flow's picture: its shape, its second shape, the
// motion, Two Motions At Once's part of the screen, the colours, the colour bend, particles, the light layer, the
// background and the Mood. Each row: the setting (Any: changing, as ever; None, where there's a switch: that switch off;
// or one held), ‹ and › to step through them (holding the one stepped to), Hold (holding the one showing now; held, it
// reads Let Change) and, under it, what's showing now. They're the person's Flow settings (VizCfg.c.flow, as in
// Settings › Flow and the menu's), saved as each is changed. Opened from the visualiser menu's Flow page (viz.js), on
// this device's own Flow only (not while the menu's driving another player). Not on the TVs (tv.html has no menu).
// Kept TV-safe all the same (no ?. or ??).
const VizPanel = (() => {
  // (Waves' too, later on 2026-12-11: V the one it's for now; hooks, viz.js's attach, by visualiser)
  let box = null, timer = 0, V = "flow", built = "";
  const hooks = {};
  const esc = (s) => String(s).replace(/[&<>"]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[x]);
  const cap = (s) => (typeof vizPickCase === "function" ? vizPickCase(s) : String(s));
  // (the rows: vizpick.js vizFlowPanelRows, the same as the visualiser menu's Control Panel page)
  let ROWS = vizPanelRows(V);
  const anyVal = (r) => vizPanelAny(r);
  const NAME = { flow: "Flow", waves: "Waves" };
  const F = () => VizCfg.c[V];
  // the row's setting now: "none" (its switch off), "any", or the value held
  function setNow(r) {
    const f = F();
    if (r.sw && f[r.sw] === false) return "none";
    const v = f[r.k];
    if (r.noneVal !== undefined && String(v) === String(r.noneVal)) return "none";
    if (cantHold(r, v)) return "any";   // (one saved before 18 Dec that the row can't hold: Flow lets it change, so it reads so)
    return v === undefined || String(v) === String(anyVal(r)) ? "any" : String(v);
  }
  function put(r, val) {
    const f = F();
    if (val === "none") { if (r.sw) f[r.sw] = false; else f[r.k] = r.noneVal; }
    else {
      if (r.sw) f[r.sw] = true;
      const v = val === "any" ? anyVal(r) : r.str ? String(val) : Number(val);
      // (the shape: as the menu picks it, the ticked list let go)
      if (r.k === "shape" && typeof vizPickApply === "function") vizPickApply(VizCfg.c, { kind: "scene", v: V, k: "shape", val: v }, VizCfg.c);
      else f[r.k] = v;
    }
    VizCfg.save();
    fill();
  }
  const nameOf = (r, v) => {
    if (V === "flow" && (r.k === "shape" || r.k === "shape2")) return VIZ_NAMES.shapes[v] ? cap(VIZ_NAMES.shapes[v]) : "";
    if (V === "waves" && r.k === "shape" && typeof VIZ_MESH_HELD !== "undefined" && +v >= VIZ_MESH_HELD) return cap(VIZ_NAMES.waveShapes[v - VIZ_MESH_HELD] || "");
    const o = optsOf(r).find((x) => String(x[0]) === String(v)); return o ? cap(o[1]) : "";
  };
  // (audit 18 Dec: a row's list, kept until what it's made from changes. Every row's was made and sorted again each
  // 600 ms while the window was open (Flow's 200 usual shapes twice). They come from the code's own lists, the theme on
  // now (its shapes after the usual ones) and Christian Visualisers And Themes: kept by those. optsMade: how many times
  // a list was made, for check_flow_panel.js)
  let optsKey = "", optsKept = {}, optsMade = 0;
  function optsOf(r) {
    let th = null;
    try { th = typeof VizTheme !== "undefined" && VizTheme.now ? VizTheme.now() : null; } catch (e) { th = null; }
    const key = V + "|" + (th ? th.id : "") + "|" + (VizCfg.c.christian === true ? 1 : 0);
    if (key !== optsKey) { optsKey = key; optsKept = {}; }
    if (!optsKept[r.k]) { optsKept[r.k] = r.opts(); optsMade++; }
    return optsKept[r.k];
  }
  // (audit 18 Dec: one a row can't hold. A part of the picture that's a theme's own and not in the row's list (Command &
  // Conquer's crosshairs among the particles: no name, on purpose) was held by Hold and Hold All like any other, and
  // then swept every song after, theme or none. Not the shapes (a theme's shape held is the Shape setting's own way),
  // nor a row's None)
  const cantHold = (r, v) => typeof v === "number" && r.k !== "shape" && r.k !== "shape2" && !(r.noneVal !== undefined && String(v) === String(r.noneVal))
    && !optsOf(r).some((x) => String(x[0]) === String(v));
  function build() {
    box = document.createElement("div");
    box.className = "fcp";
    box.setAttribute("role", "dialog");
    built = V; ROWS = vizPanelRows(V);
    const nm = NAME[V];
    box.setAttribute("aria-label", nm + " Control Panel");
    box.innerHTML = `<div class="fcp-head"><b>${nm} Control Panel</b><button type="button" class="fcp-x">Close</button></div>
      <div class="fcp-off" hidden>${nm} isn't showing. <button type="button" class="fcp-show">Show ${nm}</button></div>
      <div class="fcp-rows">${ROWS.map((r) => `<div class="fcp-row" data-k="${r.k}">
        <span class="fcp-name">${esc(r.label)}</span>
        <button type="button" class="fcp-step" data-by="-1" aria-label="Previous ${esc(r.label)}">‹</button>
        <select aria-label="${esc(r.label)}"></select>
        <button type="button" class="fcp-step" data-by="1" aria-label="Next ${esc(r.label)}">›</button>
        ${r.noHold ? "<span></span>" : `<button type="button" class="fcp-hold">Hold</button>`}
        <span class="fcp-now"></span></div>`).join("")}</div>
      <div class="fcp-foot"><button type="button" class="fcp-copy">Copy What's Showing</button><button type="button" class="fcp-all">Hold All</button><button type="button" class="fcp-free">Let All Change</button></div>`;
    // (taps here stay here: full screen's own taps show its controls or go on to the next visualiser)
    for (const ev of ["click", "pointerdown", "pointerup", "touchstart", "touchend", "dblclick", "wheel"]) box.addEventListener(ev, (e) => e.stopPropagation());
    box.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") close(); });
    box.querySelector(".fcp-x").onclick = close;
    box.querySelector(".fcp-show").onclick = () => { const h = hooks[V]; if (h && h.show) h.show(); };
    for (const row of box.querySelectorAll(".fcp-row")) {
      const r = ROWS.find((x) => x.k === row.dataset.k), sel = row.querySelector("select");
      sel.onchange = () => put(r, sel.value);
      for (const b of row.querySelectorAll(".fcp-step")) b.onclick = () => step(r, +b.dataset.by);
      const h = row.querySelector(".fcp-hold");
      if (h) h.onclick = () => hold(r);
    }
    box.querySelector(".fcp-copy").onclick = copy;
    box.querySelector(".fcp-all").onclick = () => { for (const r of ROWS) if (!r.noHold && setNow(r) === "any") hold(r, true); VizCfg.save(); fill(); };
    box.querySelector(".fcp-free").onclick = () => {
      for (const r of ROWS) { if (r.sw) F()[r.sw] = true; if (r.k === "shape") { F().shape = -1; F().pool = []; } else F()[r.k] = anyVal(r); }
      VizCfg.save(); fill();
    };
  }
  // what's showing now (VizFlow.now(), through viz.js), or null: Flow isn't up here
  const nowOf = () => { try { const h = hooks[V]; return h && h.now ? h.now() : null; } catch (e) { return null; } };
  // Copy What's Showing (2026-12-20): every part up now, the theme and the moment, as text, to say exactly which ones
  // looked wrong (a red, pulsing Flow took a screenshot and a search through every motion to find)
  function report() {
    const n = nowOf();
    if (!n) return "";
    let th = "", col = "";
    try { if (typeof VizTheme !== "undefined" && VizTheme.now()) { th = VizTheme.label() || VizTheme.now().name; col = VizTheme.palNow || ""; } } catch (e) { /* (none) */ }
    const out = [`${NAME[V]} visualiser, ${new Date().toLocaleString()}`, `Theme: ${th || "None"}${col ? ` (colours: ${col})` : ""}`];
    for (const r of ROWS) {
      const v = r.noHold ? setNow(r) : n[r.k], none = v === -1 || v === undefined || v === "";
      out.push(`${r.label}: ${none ? (r.k === "palette" ? "The Theme's" : "None") : nameOf(r, v) || v}${r.noHold || setNow(r) !== "any" ? "" : " (changing)"}`);
    }
    const c = VizCfg.c[V];
    if (V === "flow") out.push(`Speed ${c.speed}, Trails ${c.trails}, Flash On The Beat ${c.flash}`);
    return out.join("\n");
  }
  async function copy() {
    const btn = box.querySelector(".fcp-copy"), text = report(), say = (s) => { btn.textContent = s; setTimeout(() => { btn.textContent = "Copy What's Showing"; }, 2000); };
    if (!text) return say("Nothing Showing");
    try { await navigator.clipboard.writeText(text); say("Copied"); }
    catch (e) {                                          // (no clipboard here: over plain http, or refused)
      const t = document.createElement("textarea");
      t.value = text; t.style.cssText = "position:fixed;opacity:0"; box.appendChild(t); t.select();
      let ok = false; try { ok = document.execCommand("copy"); } catch (x) { /* */ }
      t.remove(); say(ok ? "Copied" : "Couldn't Copy");
    }
  }
  // Hold: the one showing now held; held already, let go (Any). quiet: not saved yet (Hold All saves once)
  function hold(r, quiet) {
    const cur = setNow(r);
    if (cur !== "any" && cur !== "none" && !quiet) { put(r, "any"); return; }
    const n = nowOf(), v = n ? n[r.k] : undefined;
    if (v === undefined || v === null || v === -1 || v === "") { if (!quiet && typeof toast === "function") toast(`No ${r.label.toLowerCase()} showing to hold`); return; }
    if (cantHold(r, v)) { if (!quiet && typeof toast === "function") toast(`The ${r.label.toLowerCase()} showing now can't be held`); return; }
    if (quiet) { if (r.sw) F()[r.sw] = true; if (r.k === "shape") { F().shape = v; F().pool = []; } else F()[r.k] = v; return; }
    put(r, v);
  }
  // ‹ ›: the one before or after the one held (or showing), held
  function step(r, by) {
    const l = optsOf(r), cur = setNow(r), n = nowOf();
    let at = l.findIndex((x) => String(x[0]) === cur);
    if (at < 0 && n && n[r.k] !== undefined) at = l.findIndex((x) => String(x[0]) === String(n[r.k]));
    const next = at < 0 ? (by > 0 ? 0 : l.length - 1) : (at + by + l.length) % l.length;
    if (l.length) put(r, l[next][0]);
  }
  // the rows as they are now: each list (filled again when it changes: a theme's shapes), the one set, what's showing
  function fill() {
    if (!box || box.hidden) return;                    // (audit 18 Dec: only while it's showing)
    const n = nowOf();
    box.querySelector(".fcp-off").hidden = !!n;
    for (const row of box.querySelectorAll(".fcp-row")) {
      const r = ROWS.find((x) => x.k === row.dataset.k), sel = row.querySelector("select"), cur = setNow(r);
      const opts = [["any", r.any]].concat(r.sw || r.noneVal !== undefined ? [["none", "None"]] : [], optsOf(r).map(([v, nm, grp]) => [String(v), cap(nm) + (grp ? ` (${grp})` : "")]));
      if (!opts.some((o) => o[0] === cur)) opts.push([cur, nameOf(r, cur) || cur]);   // (one held that isn't listed now: another theme's shape)
      const sig = opts.map((o) => o[0]).join(",");
      if (sel.dataset.sig !== sig) { sel.innerHTML = opts.map(([v, nm]) => `<option value="${esc(v)}">${esc(nm)}</option>`).join(""); sel.dataset.sig = sig; }
      if (sel.value !== cur) sel.value = cur;                    // (only when it's changed: an open list isn't disturbed)
      const h = row.querySelector(".fcp-hold"), held = cur !== "any" && cur !== "none";
      if (h) { h.textContent = held ? "Let Change" : "Hold"; h.classList.toggle("on", held); h.disabled = cur === "none"; }
      const v = n ? n[r.k] : undefined;
      row.querySelector(".fcp-now").textContent = !n ? "" : r.noHold ? "" : cur === "none" ? "Off"
        : v === -1 || v === undefined ? (r.k === "palette" ? "Showing: The Theme's" : "Showing: None Right Now") : `Showing: ${nameOf(r, v) || v}`;
    }
  }
  // (in the browser's own full screen only what's inside the full-screen element shows: it goes in there, and back out)
  function place() {
    if (!box) return;
    const host = document.fullscreenElement || document.body;
    if (box.parentNode !== host) host.appendChild(box);
  }
  function open(v) {
    if (v && v !== V) V = v;
    if (box && built !== V) { box.remove(); box = null; }   // (the other one's: made again for this one)
    if (!box) build();
    place();
    box.hidden = false;
    fill();
    clearInterval(timer);
    timer = setInterval(fill, 600);
    const s = box.querySelector("select");
    if (s && !(window.matchMedia && matchMedia("(pointer: coarse)").matches)) s.focus();
  }
  function close() {
    if (!box) return;
    box.hidden = true;
    clearInterval(timer); timer = 0;
  }
  document.addEventListener("fullscreenchange", place);
  // viz.js hands over: what's showing (null while Flow isn't up on this device) and how to put Flow up
  // (v: "flow" or "waves"; now: what's showing, null while it isn't up here; show: put it up)
  function attach(v, now, show) { hooks[v] = { now, show }; }
  return { open, close, attach, isOpen: () => !!box && !box.hidden, rows: () => ROWS, which: () => V, report, optsMade: () => optsMade };
})();
