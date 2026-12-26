"use strict";
// The visualiser menu (2026-11-30): the button by the visualiser's, at the top of Now Playing, in place of the plain
// dropdown. The visualisers; under those with scenes or shapes, those (Vaporwave's and Psalms' scenes, Flow's and
// Waves' usual shapes, Oscilloscope's); and Theme, the themes by Bands, Games, Holidays, Movies and Religion.
// - With a mouse (computers, the Windows app): a menu that opens to the side, like Windows' Start menu (to the left, the
//   button being on the right of the screen, where there's more room; to the right where there isn't). Hover or the
//   arrow keys open the next level; Enter picks, Esc or ← goes back; a letter jumps to the next item starting with it.
//   Picking a visualiser alone is as the dropdown was.
// - A touch screen (phones, the Android and iPhone apps): a sheet from the bottom with big rows. A row with more in it
//   (›) slides in its page, with Back at the top; Back, Android's back button, Esc or a tap outside goes back or shuts.
// Everything comes from the lists the visualisers use, so a new one shows here by itself: VIZ_STYLES (the visualisers,
// those turned off in Visualisers To Show left out), VIZ_PICK_SUBS below (a visualiser's scenes or shapes: the same lists
// its Settings use), VIZ_THEMES (viztheme.js). A theme's Off (or Holiday Themes off, for a holiday) shows greyed, "Off".
// A scene or shape picked here is its Settings' Scene or Shape (as picking it there: held, and on every device of the
// person's); its first row, Take Turns or Any Shape, goes back to changing. Since 2026-12-02 (the user's) Flow's, Waves'
// and Thunderstorm's shapes and pictures and Vaporwave's and Psalms' scenes are tick boxes: one ticked is held as picking
// it was, two or more take turns (VizCfg.c[visualiser].pool, vizPool), none goes back to its first row. A theme's row
// ticks or unticks all its own (its arrow opens them); Saved Lists keeps a ticked list by name to tick again.
// Oscilloscope's shapes stay one picked (it doesn't change shape by itself). A theme picked here is held on this device
// only (VizTheme.pin) until Auto is picked. The TVs (tv.js, tvviz.js) have their own remote-driven way, unchanged.
// What each visualiser with scenes or shapes has: the setting (VizCfg.c[visualiser][k]), the row that goes back to
// changing (auto: [value, label], or none), and the list ([value, label] each; null: not read yet - Vaporwave and Psalms
// are read once Now Playing opens, viz.js VIZ_LATER).
const VIZ_PICK_SUBS = {
  // (Thunderstorm's: its own pictures; a theme's only in that theme's page, 2026-12-02, the user's: vizPickStormThemed)
  storm: { k: "pic", turns: "turns", auto: [["theme", "By The Theme"], ["turns", "Take Turns"]], list: () => (typeof VIZ_STORM_PICS !== "undefined" ? VIZ_STORM_PICS.filter(([v]) => !vizHolyHid("pic", v) && !vizPickStormThemed(v) && !vizPickStormGone(v)) : null), themes: true },
  vapor: { k: "scene", turns: "turns", auto: ["turns", "Take Turns"], list: () => (typeof VIZ_VAPOR_SCENES !== "undefined" ? VIZ_VAPOR_SCENES : null),
    // (each scene's looks, a level further: the theme's look held for that scene only, vizvapor.js)
    looks: (val) => (typeof vizVaporLooks !== "undefined" && ["grid", "drive", "city", "sea"].indexOf(val) >= 0 ? vizVaporLooks(val) : null),
    lookKey: (val) => "look" + val.charAt(0).toUpperCase() + val.slice(1) },
  psalm: { k: "scene", turns: "turns", auto: ["turns", "Take Turns"], list: () => (typeof VIZ_PSALM_SCENES !== "undefined" ? VIZ_PSALM_SCENES : null) },
  flow: { k: "shape", turns: -1, auto: [-1, "Any Shape"], list: () => VIZ_NAMES.flowUsual.map((i) => [i, VIZ_NAMES.shapes[i]]), themes: true },
  waves: { k: "shape", turns: -1, auto: [-1, "Any Shape"], list: () => VIZ_NAMES.meshes.map((n, i) => [i, n]), themes: true },
  scope: { k: "shape", auto: null, list: () => VIZ_SCOPE_SHAPES },
  aqua: { k: "scene", auto: ["turns", "Take Turns"], list: () => (typeof VIZ_AQUA_SCENES !== "undefined" ? VIZ_AQUA_SCENES : null) },
  bounce: { k: "logo", auto: ["turns", "Take Turns"], list: () => VIZ_BOUNCE_LOGOS.filter((l) => l[0] !== "turns") },   // (Bouncing Logo: which logo)
  maze: { k: "walls", auto: ["turns", "Take Turns"], list: () => VIZ_MAZE_WALLS },   // (a new look with each maze, or one held)
  slice: { k: "stage", auto: ["turns", "Take Turns"], list: () => (typeof VIZ_SLICE_STAGES !== "undefined" ? VIZ_SLICE_STAGES : null) },   // (Neon Slice: the stage)
};
// Whether Thunderstorm's picture key is in a theme's page of the menu (a theme there: in VIZ_THEMES, not hidden), so
// it's left out of the pictures above them.
function vizPickStormThemed(key) {
  if (typeof VIZ_STORM_THEME === "undefined" || typeof VIZ_THEMES === "undefined") return false;
  if (vizPickStormGroup(key)) return true;   // (in a group's page with no theme, VIZ_STORM_GROUP)
  return VIZ_THEMES.some((th) => (VIZ_STORM_THEME[th.id] || []).indexOf(key) >= 0 && !vizHolyHid("theme", th.id));
}
// The group a Thunderstorm picture with no theme sits in all the same (VIZ_STORM_GROUP, 2026-12-05, the user's: Akira
// under Anime), one of VIZ_PICK_GROUPS; or none
function vizPickStormGroup(key) {
  const g = typeof VIZ_STORM_GROUP !== "undefined" && VIZ_STORM_GROUP[key];
  return g && (g === "places" || VIZ_PICK_OWN_GROUPS.some(([x]) => x === g) || VIZ_PICK_GROUPS.some(([x]) => x === g)) ? g : null;   // (places: Real World Locations)
}
// The person's own Thunderstorm pictures (stormpics.js, 26 Dec 2026, the user's): the owner's Custom ones on the server,
// the ones added On This Device, and those synced From My PC (the Windows app's linked folder), each a group of its own
const VIZ_PICK_OWN_GROUPS = [["custom", "Custom"], ["device", "On This Device"], ["pc", "From My PC"]];
// (one deleted stays in VIZ_STORM_PICS, marked gone: left out of the menu)
function vizPickStormGone(key) { return typeof VIZ_STORM_PIC !== "undefined" && !!(VIZ_STORM_PIC[key] && VIZ_STORM_PIC[key].gone); }
// The themes' groups, A to Z (2026-12-02, the user's), in the Theme menu and Flow's, Waves' and Thunderstorm's pages
const VIZ_PICK_GROUPS = [["anime", "Anime"], ["bands", "Bands"], ["books", "Books"], ["fun", "Games"], ["days", "Holidays"], ["films", "Movies"], ["faith", "Religion"]];   // (Anime: Code Geass, Gundam, Dragon Ball Z, 2026-12-04, the user's)   // (Games and Movies apart, 2026-12-03; Books: Fourth Wing, 2026-12-03, the user's)   // (Religion: the Christian theme, 2026-12-02, the user's)
// Themes whose shapes and pictures go under Real World Locations, not their own group (2026-12-03, the user's:
// Australia Day's as "Australia", out of Holidays), by the name each goes by there. (Shapes and pictures only: the
// Theme menu keeps Australia Day under Holidays)
const VIZ_PICK_PLACES = { australia: "Australia" };
// A list in A to Z order (2026-12-02, the user's), by its name (abc: [value, name] each, or a row's label), numbers in
// number order ("Shape 2" before "Shape 10"); the rows that go back to changing stay first, where they are.
function vizPickAbc(list, name) {
  name = name || ((x) => (Array.isArray(x) ? String(x[1]) : String(x.label || x.name || "")));
  return list.slice().sort((a, b) => VIZ_PICK_ORDER.compare(name(a), name(b)));
}
// (audit 18 Dec: one comparer kept for every sort here, the same order as localeCompare with those options but several
// times quicker (5,800 compares a menu); and vizPickUniq: a list with its repeats left out, the first of each kept, by
// their text, in one pass (it was every value against every value: over a third of a menu's build))
const VIZ_PICK_ORDER = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
function vizPickUniq(vals) {
  const seen = new Set();
  return vals.filter((x) => { const s = String(x); if (seen.has(s)) return false; seen.add(s); return true; });
}
// Flow's and Waves' theme shapes (2026-12-01, the user's), after their usual ones: Bands, Games and Films and Holidays,
// each theme a page of its shapes (VIZ_THEME_SHAPES), one picked held as a usual one is (its Shape setting: Flow's its
// place in VIZ_NAMES.shapes; Waves' VIZ_MESH_HELD + its place, or a usual one's own number). The Christian theme's only
// with Christian Visualisers And Themes on.
// (and Thunderstorm's theme pictures, VIZ_STORM_THEME, 2026-12-02.) ticked: the values ticked (vizPickTicked); showing:
// the one up now, its value, or undefined. A theme's row ticks or unticks all of its own (checked all, some: some).
function vizPickThemeShapes(v, k, ticked, showing) {
  ticked = Array.isArray(ticked) ? ticked : [ticked];   // (one value: as before ticking, 2026-12-01)
  const storm = v === "storm";
  const T = storm ? typeof VIZ_STORM_THEME !== "undefined" && VIZ_STORM_THEME : typeof VIZ_THEME_SHAPES !== "undefined" && VIZ_THEME_SHAPES[v];
  if (!T || typeof VIZ_THEMES === "undefined") return [];
  const val = (i) => { if (v !== "waves") return i; const u = VIZ_MESH_USUAL.indexOf(i); return u >= 0 ? u : VIZ_MESH_HELD + i; };
  const stormName = (key) => { const p = typeof VIZ_STORM_PICS !== "undefined" && VIZ_STORM_PICS.find(([x]) => x === key); return p ? p[1] : key; };
  const name = (i) => (storm ? stormName(i) : v === "flow" ? VIZ_NAMES.shapes[i] : VIZ_MESH_USUAL.indexOf(i) >= 0 ? VIZ_NAMES.meshes[VIZ_MESH_USUAL.indexOf(i)] : VIZ_NAMES.waveShapes[i]) || `Shape ${i}`;
  const has = (x) => ticked.some((y) => String(y) === String(x));
  const group = (th) => (th.menu || (th.band ? "bands" : th.faith ? "faith" : th.on ? "days" : th.film ? "films" : "fun"));   // (faith: Religion, 2026-12-02; film: Movies, menu: a group said, 2026-12-03)
  const out = [], own = (th) => VIZ_PICK_PLACES[th.id];
  const mine = (th) => T[th.id] && T[th.id].length && !vizHolyHid("theme", th.id);
  // (a shape's or picture's tick box: in a theme's page, or a group's own with no theme, VIZ_STORM_GROUP, as "-")
  const one = (i, where, label) => ({ id: `s:${v}:${where}:${val(i)}`, label, checked: has(val(i)), box: true,
    note: showing !== undefined && String(showing) === String(val(i)) && (ticked.length !== 1 || !has(val(i))) ? "Showing" : "",
    pick: { kind: "tick", v, k, vals: [val(i)], on: !has(val(i)), stay: true }, show: { kind: "show", v, val: val(i), stay: true } });
  const page = (th) => {
      // (in the theme's own page, a name's "(KISS)" or "(Zelda)" left off: "Demon", not "Demon (KISS)")
      const bare = (n) => n.replace(/\s*\(([^)]*)\)$/, (m, x) => (th.name.toLowerCase().indexOf(x.toLowerCase()) >= 0 || x.toLowerCase().indexOf(th.name.toLowerCase()) >= 0 ? "" : m));
      const all = (th.keys || T[th.id]).filter((i) => !(storm && vizHolyHid("pic", i)));
      const rows = vizPickAbc(all.map((i) => one(i, th.id, vizPickCase(bare(name(i))))));
      const c = rows.filter((r) => r.checked);
      const vals = all.map(val), every = c.length === rows.length && rows.length > 0;
      return { id: `ts:${v}:${th.id}`, label: th.name, note: every && rows.length > 1 ? "All" : c.length > 1 ? `${c.length} Ticked` : c.length ? c[0].label : "",
        box: true, checked: every, some: !!c.length && !every, kids: rows, pick: { kind: "tick", v, k, vals, on: !every, stay: true } };
  };
  for (const [g, gname] of VIZ_PICK_GROUPS.concat([["places", "Real World Locations"]], storm ? VIZ_PICK_OWN_GROUPS : [])) {
    // (Thunderstorm's pictures with no theme that sit in this group all the same, among the themes A to Z: Akira, the cities)
    // (2026-12-05, the user's: one with a show, VIZ_STORM_SHOW, in a page of its own named for it, as a theme's are:
    // Death Note's three under Death Note, Akira under Akira; one without, a city, a row of its own)
    const free = storm ? VIZ_STORM_PICS.filter(([i]) => vizPickStormGroup(i) === g && !vizHolyHid("pic", i) && !vizPickStormGone(i)).map(([i]) => i) : [];
    const showOf = (i) => (typeof VIZ_STORM_SHOW !== "undefined" && VIZ_STORM_SHOW[i]) || "";
    const shows = [...new Set(free.map(showOf).filter(Boolean))].map((n) => page({ id: "-" + n.toLowerCase().replace(/[^a-z0-9]+/g, ""), name: n, keys: free.filter((i) => showOf(i) === n) }));
    const loose = free.filter((i) => !showOf(i)).map((i) => one(i, "-", vizPickCase(name(i)))).concat(shows);
    const kids = vizPickAbc((g === "places" ? VIZ_THEMES.filter((th) => own(th) && mine(th)).map((th) => Object.assign(page(th), { label: own(th) }))
      : VIZ_THEMES.filter((th) => group(th) === g && !own(th) && mine(th)).map(page)).filter((x) => x.kids.length).concat(loose));
    if (!kids.length) continue;
    const c = kids.filter((x) => x.checked || x.some);
    out.push(vizPickGroupBox({ id: `tg:${v}:${g}`, label: gname, note: c.length > 1 ? `${c.length} ${c.every((x) => x.kids) ? "Themes" : "Ticked"}` : c.length ? (c[0].kids ? `${c[0].label}: ${c[0].note}` : c[0].label) : "", kids }, kids, v, k));
  }
  return vizPickAbc(out);
}
// The values ticked in v's menu now: its ticked list (two or more), else the one its setting holds, else none (on a
// first row: Any Shape, Take Turns, By The Theme). cv: VizCfg.c[v]
function vizPickTicked(sub, cv) {
  if (!sub || !cv) return [];
  // (Vaporwave's: each a scene and its look, "city|zelda", or the scene alone on By The Theme: vizVaporEntry; one
  // ticked before 2026-12-02, a scene alone, with the look held for it)
  const ent = sub.lookKey ? (x) => { const [sc, lk] = vizVaporSplit(x); return vizVaporEntry(sc, lk != null ? lk : cv[sub.lookKey(sc)]); } : (x) => x;
  if (Array.isArray(cv.pool) && cv.pool.length) return cv.pool.map(ent).filter((x, i, a) => a.indexOf(x) === i);
  const cur = cv[sub.k], autos = !sub.auto ? [] : Array.isArray(sub.auto[0]) ? sub.auto : [sub.auto];
  return cur == null || autos.some(([a]) => String(a) === String(cur)) ? [] : [ent(cur)];
}
// A sub-category's own tick box (Anime, Bands, Standard...; 2026-12-04, the user's: tick Anime, not each theme in it):
// row given box, checked (all in it ticked), some (some) and a pick ticking all in it, or, all ticked, unticking them.
// rows: what's inside (each a tick box, or a theme's page with its own). Its name still opens it.
function vizPickGroupBox(row, rows, v, k) {
  const ins = (rows || []).filter((r) => r.box && r.pick && r.pick.kind === "tick");
  const vals = vizPickUniq([].concat(...ins.map((r) => r.pick.vals)));
  if (!vals.length) return row;
  const every = ins.every((r) => r.checked), any = ins.some((r) => r.checked || r.some);
  return Object.assign(row, { box: true, checked: every, some: any && !every, pick: { kind: "tick", v, k, vals, on: !every, stay: true } });
}
// A Select All row for a page of tick boxes (2026-12-03, the user's): ticks every one in it, in the pages inside it too
// (a theme's, a scene's own: the scene with the look held for it), or, all ticked, unticks them. null: none to tick.
// id: the row's; v, k: the visualiser's and its setting's
function vizPickSelAll(rows, id, v, k) {
  const vals = [];
  let every = true;
  const walk = (l) => {
    for (const r of l || []) {
      if (r.sep || !r.pick || /^(s[gaurd]|l):/.test(r.id || "")) continue;
      if (r.box && r.pick.kind === "tick" && (!r.kids || /^s:/.test(r.id))) { vals.push(...r.pick.vals); every = every && !!r.checked; }
      else if (r.kids) walk(r.kids);
    }
    for (const r of l || []) if ((!r.pick || /^sg:/.test(r.id || "")) && r.kids && /^(tg|sg):/.test(r.id || "")) walk(r.kids);   // (the groups and Standard: pages; Standard's own box skipped above)
  };
  walk(rows);
  const u = vizPickUniq(vals);
  if (u.length < 2) return null;
  return { id, label: "Select All", box: true, checked: every, note: every ? "All Ticked" : "", pick: { kind: "tick", v, k, vals: u, on: !every, stay: true } };
}
// Vaporwave's ticked ones (2026-12-02, the user's: two looks of one scene, Clock Town and the Power Rangers' Neon City,
// taking turns as two scenes do): a scene and one of its looks as one, "city|zelda"; By The Theme's (""): the scene alone
function vizVaporEntry(scene, look) { return look ? `${scene}|${look}` : String(scene); }
// [scene, look] from one (look null: none said, a scene alone)
function vizVaporSplit(e) { const s = String(e), j = s.indexOf("|"); return j < 0 ? [s, null] : [s.slice(0, j), s.slice(j + 1)]; }
// Ticking (on) or unticking vals in v's menu: { set (its setting's value), pool } after. None left: its first row's (Any
// Shape, By The Theme, Take Turns); one: held by its setting, as picking it was; two or more: taking turns with them
function vizPickTicks(sub, cv, vals, on) {
  const l = vizPickTicked(sub, cv), autos = Array.isArray(sub.auto[0]) ? sub.auto : [sub.auto];
  for (const x of vals) {
    const i = l.findIndex((y) => String(y) === String(x));
    if (on && i < 0) l.push(x);
    if (!on && i >= 0) l.splice(i, 1);
  }
  if (!sub.lookKey) {
    if (!l.length) return { set: autos[0][0], pool: [] };
    if (l.length === 1) return { set: l[0], pool: [] };
    return { set: sub.turns, pool: l.slice(0, 1000) };   // (1000: auth.py MAX_VIZ_LIST, 2026-12-22)
  }
  // (Vaporwave's: one held as its scene and that scene's look; two or more taking turns, each with its own look, the
  // looks held for the scenes back to By The Theme so a scene alone is just that)
  if (!l.length) return { set: autos[0][0], pool: [] };
  if (l.length === 1) { const [sc, lk] = vizVaporSplit(l[0]); return { set: sc, pool: [], looks: { [sub.lookKey(sc)]: lk || "" } }; }
  const looks = {};
  for (const [sc] of sub.list() || []) looks[sub.lookKey(sc)] = "";
  return { set: sub.turns, pool: l.slice(0, 1000), looks };
}
// A pick from the menu, made in the settings c (VizCfg.c; shown: those as showing, viz.js shownCfg, for what's ticked).
// Gives back whether the visualiser it's for should show. Saving a list is "saveas" with its name (asked by viz.js).
function vizPickApply(c, p, shown) {
  if (p.kind === "viz") return true;                     // (a visualiser's name: that one up, nothing changed)
  if (p.kind === "show") return false;                   // (a shape's or scene's name: shown now, no setting changed: viz.js)
  if (p.kind === "themeshapes") { if (VIZ_TSHAPES_USE.some((o) => o[0] === p.val)) c.themeShapes = p.val; return false; }   // (the Theme page's Theme Shapes)
  const sub = VIZ_PICK_SUBS[p.v], cv = c[p.v], pooled = !!(sub && sub.turns !== undefined);
  if (!cv) return false;
  const now = (shown && shown[p.v]) || cv;
  const put = (r) => { cv[sub.k] = r.set; cv.pool = r.pool; if (r.looks) Object.assign(cv, r.looks); };
  if (p.kind === "scene") {
    cv[p.k] = p.val;
    if (pooled && p.k === sub.k) cv.pool = [];          // (one picked, or a first row: the ticked list let go)
    if (p.also) cv[p.also[0]] = p.also[1];
    return true;
  }
  if (!pooled) return false;
  if (p.kind === "tick") { put(vizPickTicks(sub, now, p.vals, p.on)); return true; }
  if (p.kind === "look") {                               // (a Vaporwave scene's look: held, and the scene ticked)
    cv[p.k] = p.val;
    if (!vizPickTicked(sub, now).some((x) => String(x) === String(p.scene))) put(vizPickTicks(sub, now, [p.scene], true));
    return true;
  }
  const saved = cv.saved && typeof cv.saved === "object" ? cv.saved : (cv.saved = {});
  // (Flow's keep its look as well, by the same name (later on 2026-12-10, the user's: G-Force's saved looks, kept as
  // the Saved Lists are): cv.looks[name], vizFlowLook's list; its shapes may be one, or none (its own changing))
  // (Waves' too, later on 2026-12-10: vizWavesLook's list)
  const lookOf = VIZ_LOOKS[p.v], looks = lookOf ? (cv.looks && typeof cv.looks === "object" ? cv.looks : (cv.looks = {})) : null;
  if (p.kind === "use") {
    const l = saved[p.name];
    if (!Array.isArray(l)) return false;
    if (l.length) put(vizPickTicks(sub, { [sub.k]: undefined, pool: [] }, l, true));
    else { cv[sub.k] = VIZ_DEFAULTS[p.v][sub.k]; cv.pool = []; }
    if (looks && Array.isArray(looks[p.name])) lookOf[1](cv, looks[p.name]);
    return true;
  }
  if (p.kind === "saveas" || p.kind === "resave") {
    const l = vizPickTicked(sub, now), name = String(p.name || "").trim().slice(0, 40);
    if (!name || l.length < (looks ? 0 : 2) || (!(name in saved) && Object.keys(saved).length >= VIZ_SAVED_MAX)) return false;
    saved[name] = l;
    if (looks) looks[name] = Array.isArray(p.look) ? p.look : lookOf[0](cv);
    return false;
  }
  if (p.kind === "unsave") { delete saved[p.name]; if (looks) delete looks[p.name]; return false; }
  return false;
}
// Saved Lists, at the end of a visualiser's page (2026-12-02, the user's): Save Ticked As (two or more ticked), then each
// list kept, its name ticking just those (ticked, here, while they're what's ticked), its arrow a page to tick them, save
// what's ticked over it, or delete it
function vizPickSaved(v, sub, cv, ticked) {
  const saved = cv && cv.saved && typeof cv.saved === "object" ? cv.saved : {};
  const fl = !!VIZ_LOOKS[v], looks = fl && cv && cv.looks && typeof cv.looks === "object" ? cv.looks : {}, least = fl ? 0 : 2;
  const lookSame = (n) => !fl || !Array.isArray(looks[n]) || VIZ_LOOKS[v][0](cv).every((x, i) => String(x) === String(looks[n][i]));
  const same0 = (l) => Array.isArray(l) && l.length === ticked.length && l.every((x) => ticked.some((y) => String(y) === String(x)));
  const names = vizPickAbc(Object.keys(saved), String);
  const same = (l, n) => same0(l) && (n === undefined || lookSame(n));
  const full = names.length >= VIZ_SAVED_MAX;
  // (Flow's: Save This Look As…, its shapes ticked and the motion, colours and mood showing, any number ticked)
  const kids = [{ id: `sl:${v}:new`, label: fl ? "Save This Look As…" : "Save Ticked As…", off: ticked.length < least || full, auto: true,
    note: full ? `${VIZ_SAVED_MAX} Saved` : ticked.length < least ? "Tick Two Or More" : fl ? (v === "waves" ? "Shapes, Colours, Scene" : "Shapes, Motion, Colours") : `${ticked.length} Ticked`, pick: { kind: "save", v } }];
  if (names.length) kids.push({ sep: true });
  for (const n of names) {
    const on = same(saved[n], n), cnt = (saved[n] || []).length;
    kids.push({ id: `sv:${v}:${n}`, label: n, note: fl && Array.isArray(looks[n]) ? "Look" : `${cnt}`, checked: on, pick: { kind: "use", v, name: n }, kids: [
      { id: `su:${v}:${n}`, label: fl ? "Show This Look" : "Tick These", checked: on, pick: { kind: "use", v, name: n } },
      { id: `sr:${v}:${n}`, label: fl ? "Save This Look Over It" : "Save Ticked Over It", off: ticked.length < least || on, note: on ? "The Same" : ticked.length < least ? "Tick Two Or More" : fl ? "" : `${ticked.length} Ticked`, pick: { kind: "resave", v, name: n } },
      { id: `sd:${v}:${n}`, label: "Delete", pick: { kind: "unsave", v, name: n } }] });
  }
  const c = names.find((n) => same(saved[n], n));
  return { id: `sl:${v}`, label: "Saved Lists", note: c || (names.length ? `${names.length} Saved` : ""), kids };
}
// Flow's look, as Saved Lists keep it (later on 2026-12-10): [motion, palette, mood, colours]; vizFlowLookPut sets it
// back (only what's a known kind of each). A list of plain values, so the server's check on visualiser settings takes it
function vizFlowLook(cv) { return [+cv.motion, +cv.palette, String(cv.mood || "any"), String(cv.colours || "alternate")]; }
function vizFlowLookPut(cv, l) {
  const motions = VIZ_NAMES.motions.length, pals = VIZ_NAMES.palettes.length;
  if (+l[0] >= -1 && +l[0] < motions) cv.motion = +l[0];
  if (+l[1] >= -1 && +l[1] < pals) cv.palette = +l[1];
  if (typeof l[2] === "string" && /^(any|calm|intense|kaleido|fractal|space|infernal|voltage|club)$/.test(l[2])) cv.mood = l[2];
  if (typeof l[3] === "string" && l[3]) cv.colours = l[3];
}
// Waves' (later on 2026-12-10, after WhiteCap's saved looks): [colours, base colour, palette, scene, lines, style]
function vizWavesLook(cv) { return [+cv.mood, +cv.hue, String(cv.palette || "theme"), cv.scene === undefined ? -1 : +cv.scene, String(cv.lines || "auto"), String(cv.style || "any")]; }
function vizWavesLookPut(cv, l) {
  if (+l[0] >= -1 && +l[0] < VIZ_NAMES.moods.length) cv.mood = +l[0];
  if (+l[1] === -1 || (+l[1] >= 0 && +l[1] < 1)) cv.hue = +l[1];
  if (typeof l[2] === "string" && l[2]) cv.palette = l[2];
  if (+l[3] >= -2 && +l[3] < VIZ_NAMES.waveScenes.length) cv.scene = +l[3];
  if (typeof l[4] === "string" && /^(auto|grid|fewer|across|along|dots|both)$/.test(l[4])) cv.lines = l[4];
  if (typeof l[5] === "string" && /^(any|off|fire|club|lava|track|sea)$/.test(l[5])) cv.style = l[5];
}
// the visualisers whose Saved Lists keep a look too: [get, put]
const VIZ_LOOKS = { flow: [vizFlowLook, vizFlowLookPut], waves: [vizWavesLook, vizWavesLookPut] };
// Reset All (2026-12-02, the user's: only what this menu sets): every visualiser's shape, scene or picture back to its
// first row (VIZ_DEFAULTS), the ticked lists let go, Vaporwave's looks back to By The Theme, and each one's Colour (or
// Palette) back to By The Theme. Saved Lists and every other setting (Settings › Visualisers) left as they are; the
// theme back to Auto is viz.js's (VizTheme). c: VizCfg.c
// (audit 11 Dec, the owner's call: since 10 Dec the menu sets each visualiser's drop-downs too (Mood, Background, Flash,
// Lines, Style, Scene...: vizPickSettings), so Reset All puts those back to their defaults as well: everything the menu
// sets. Switches and sliders, only in Settings, still left)
// (audit 18 Dec: the Control Panel pages' None switches and Theme Shapes are the menu's too: see the end)
function vizPickReset(c) {
  const D = VIZ_DEFAULTS;
  for (const [v] of VIZ_STYLES) {
    if (!c[v] || !D[v]) continue;
    for (const s of vizPickSettings(v, [])) if (s.k in D[v]) c[v][s.k] = D[v][s.k];
  }
  for (const v of Object.keys(VIZ_PICK_SUBS)) {
    const sub = VIZ_PICK_SUBS[v], cv = c[v];
    if (!cv || !D[v]) continue;
    cv[sub.k] = D[v][sub.k];
    if (sub.turns !== undefined) cv.pool = [];
    if (sub.lookKey) for (const k of Object.keys(D[v])) if (/^look[A-Z]/.test(k)) cv[k] = D[v][k];
  }
  for (const [v] of VIZ_STYLES) {
    const col = vizPickColours(v);
    if (col && c[col.v] && D[col.v] && col.k in D[col.v]) c[col.v][col.k] = D[col.v][col.k];
  }
  // (audit 18 Dec: and what the menu's newer pages set. Flow's and Waves' Control Panel pages (11 Dec): each row's own
  // choice and, where None turns a switch off (Second Shape, Two Motions, Colour Bend, Particles, Light Layer), that
  // switch; and the Theme page's Theme Shapes. The other switches and the sliders, only in Settings, still left)
  for (const v of ["flow", "waves"]) {
    const rows = vizPanelRows(v);
    if (!rows || !c[v] || !D[v]) continue;
    for (const r of rows) {
      if (r.k !== "shape" && r.k in D[v]) c[v][r.k] = D[v][r.k];
      if (r.sw && r.sw in D[v]) c[v][r.sw] = D[v][r.sw];
    }
  }
  if ("themeShapes" in D) c.themeShapes = D.themeShapes;
}
// a visualiser's Colour, as in its settings (vizset.js), By The Theme first (2026-12-01, the user's): { v, k, rows, autos }
// (autos: how many of the first rows are the usual kind, not a palette); null: none (Vaporwave, Psalms: their scenes')
function vizPickColours(v) {
  const pals = () => VIZ_PALETTES.filter((p) => !vizHolyHid("palette", p[0])).map((p) => [p[0], p[1]]);
  if (typeof VIZ_COLOUR_USUAL !== "undefined" && VIZ_COLOUR_USUAL[v]) {
    const rows = [["theme:" + VIZ_COLOUR_USUAL[v], "By The Theme"]].concat(v === "pipes" ? [["any", "Any (Changing)"]] : v === "maze" ? [["own", "Own Colours"]] : [], pals());
    // (Maze: Both first, its usual: a theme's colours and the look's own, a maze each)
    return v === "maze" ? { v, k: "colour", rows: [["both", "Both (Take Turns)"]].concat(rows), autos: 3 } : { v, k: "colour", rows, autos: v === "pipes" ? 2 : 1 };
  }
  if (v === "flow") return { v, k: "palette", rows: [[-1, "By The Theme"]].concat(VIZ_NAMES.palettes.map((n, i) => [i, n]).filter((r) => r[1] != null)), autos: 1 };
  if (v === "waves") return { v, k: "palette", rows: [["theme", "By The Theme"], ["hues", "Hues"]].concat(pals().filter((p) => p[0] !== "rainbow")), autos: 2 };
  return null;
}
// The showing visualiser's drop-downs from Settings › Visualisers (2026-12-10, the user's: "the drop box options in the
// settings ... can be in the drop down menu too"), read off that page's own HTML (vizSettings("html")), so the two never
// differ: [{ k, label, rows: [[value, name]] }], values as the setting's own kind (a number, true/false or words). Its
// shape, picture or scene and its Colour left out (they're rows of their own above).
// (audit 11 Dec: the page was parsed again for every visualiser on every tree, 13 times every 2 s while Now Playing was
// open, menu shut or not. The page's drop-downs and their choices come from the code alone (vizset.js's lists, the themes'
// shapes): nothing in that HTML is a setting's value, a grant or a switch (Christian Visualisers And Themes is applied by
// the window after, holyShow, and its rows here are the Colour and shape ones left out). So it's built and parsed once,
// every visualiser's read off it then, and kept for the page's life. Not ready yet (vizSettings threw, or gave nothing):
// asked again at most every 3 s. vizPickSetParses: how many times it was parsed, for check_vizpick.js)
let vizPickSetMemo = null, vizPickSetTried = 0, vizPickSetParses = 0;
function vizPickSetAll() {
  if (vizPickSetMemo) return vizPickSetMemo;
  const now = Date.now();
  if (vizPickSetTried && now - vizPickSetTried < 3000) return null;
  vizPickSetTried = now;
  let h = "";
  try { h = vizSettings("html") || ""; } catch (e) { h = ""; }
  if (!h) return null;
  const box = document.createElement("template");
  box.innerHTML = h;
  vizPickSetParses++;
  const all = {};
  for (const el of box.content.querySelectorAll("select[data-k]")) {
    const full = el.dataset.k, dot = full.indexOf(".");
    if (dot < 0) continue;
    const v = full.slice(0, dot), k = full.slice(dot + 1), d = VIZ_DEFAULTS[v] && typeof VIZ_DEFAULTS[v] === "object" ? VIZ_DEFAULTS[v][k] : undefined;
    if (k.indexOf(".") >= 0 || d === undefined) continue;
    const typed = (x) => (typeof d === "number" ? Number(x) : typeof d === "boolean" ? x === "true" : x);
    const rowEl = el.closest(".set-row"), b = rowEl && rowEl.querySelector("b");
    const rows = [...el.options].map((o) => [typed(o.value), o.textContent]).filter(([x]) => !(typeof d === "number" && isNaN(x)));
    if (rows.length > 1) (all[v] = all[v] || []).push({ k, label: b ? b.textContent : k, rows });
  }
  vizPickSetMemo = all;
  return all;
}
function vizPickSettings(v, skip) {
  if (typeof document === "undefined" || typeof vizSettings !== "function" || typeof VIZ_DEFAULTS === "undefined" || !VIZ_DEFAULTS[v]) return [];
  const all = vizPickSetAll();
  // (copies: the kept lists never handed out to be changed)
  return all && all[v] ? all[v].filter((s) => skip.indexOf(s.k) < 0).map((s) => ({ k: s.k, label: s.label, rows: s.rows.map((r) => r.slice()) })) : [];
}
// Flow's Control Panel's rows (2026-12-11, the user's, after G-Force's): the window's (vizpanel.js) and the menu's Control
// Panel page (vizPickFlowPanel) both. Each: k (the Flow setting), label, sw (its switch: None turns it off), any (the Any
// row's name), str (the values are strings), noHold, opts () => [value, name, (a theme's name)]
function vizFlowPanelRows() {
  const named = (list) => list.map((n, i) => [i, n]).filter((r) => r[1] != null);
  const usual = () => VIZ_NAMES.flowUsual.filter((i) => !(typeof vizHolyHid === "function" && vizHolyHid("shape", i))).map((i) => [i, VIZ_NAMES.shapes[i]]);
  // (the shape's: the usual ones, then the theme's own while one's on)
  const themeShapes = () => {
    const th = typeof VizTheme !== "undefined" && VizTheme.now ? VizTheme.now() : null, T = typeof VIZ_THEME_SHAPES !== "undefined" ? VIZ_THEME_SHAPES.flow : null;
    if (!th || !T || !T[th.id]) return [];
    return T[th.id].filter((i) => VIZ_NAMES.flowUsual.indexOf(i) < 0).map((i) => [i, VIZ_NAMES.shapes[i], th.name]);
  };
  return [
    { k: "shape", label: "Shape", any: "Any", opts: () => abc(usual()).concat(themeShapes()) },
    { k: "shape2", label: "Second Shape", sw: "second", any: "Any", opts: () => abc(usual()) },
    { k: "motion", label: "Motion", any: "Any", opts: () => named(VIZ_NAMES.motions) },
    { k: "split", label: "Two Motions", sw: "mixes", any: "Any", opts: () => named(VIZ_NAMES.splits) },
    { k: "palette", label: "Colours", any: "By The Theme", opts: () => named(VIZ_NAMES.palettes) },
    { k: "bend", label: "Colour Bend", sw: "colourBends", any: "Any", opts: () => named(VIZ_NAMES.bends) },
    { k: "part", label: "Particles", sw: "particles", any: "Any", opts: () => abc(named(VIZ_NAMES.parts)) },
    { k: "light", label: "Light Layer", sw: "lights", any: "Any", opts: () => named(VIZ_NAMES.lights) },
    { k: "background", label: "Background", any: "Any", str: true, opts: () => [["black", "Black"], ["glow", "Glow"], ["deep", "Deep Colour"], ["sky", "Sky"]] },
    { k: "mood", label: "Mood", any: "Any", str: true, noHold: true,
      opts: () => [["calm", "Calm"], ["intense", "Intense"], ["kaleido", "Kaleidoscope"], ["fractal", "Fractal"], ["space", "Space"], ["infernal", "Infernal"], ["voltage", "Voltage"], ["club", "In The Club"]] },
  ];
  function abc(l) { return l.slice().sort((a, b) => VIZ_PICK_ORDER.compare(String(a[1]), String(b[1]))); }
}
// Waves' Control Panel's rows (later on 2026-12-11, the user's list, after WhiteCap's toolbar): as Flow's, and anyV (the
// Any row's value, where it isn't -1 or "any") and noneVal (None: that value, where there's no switch)
function vizWavesPanelRows() {
  const named = (list) => list.map((n, i) => [i, n]).filter((r) => r[1] != null);
  const abc = (l) => vizPickAbc(l, (o) => String(o[1]));
  // (the shape's: the usual ones, then the theme's own while one's on, as the Shape setting has them)
  const themed = () => {
    const th = typeof VizTheme !== "undefined" && VizTheme.now ? VizTheme.now() : null, T = typeof VIZ_THEME_SHAPES !== "undefined" ? VIZ_THEME_SHAPES.waves : null;
    if (!th || !T || !T[th.id] || typeof VIZ_MESH_HELD === "undefined") return [];
    return T[th.id].filter((i) => VIZ_MESH_USUAL.indexOf(i) < 0).map((i) => [VIZ_MESH_HELD + i, VIZ_NAMES.waveShapes[i] || "Shape " + i, th.name]);
  };
  return [
    { k: "shape", label: "Shape", any: "Any", opts: () => abc(named(VIZ_NAMES.meshes)).concat(themed()) },
    { k: "mood", label: "Colour Scheme", any: "Any", opts: () => abc(named(VIZ_NAMES.moods)) },
    { k: "palette", label: "Palette", any: "By The Theme", anyV: "theme", str: true,
      opts: () => [["hues", "Hues"]].concat(typeof VIZ_PALETTES === "undefined" ? [] : VIZ_PALETTES.filter((q) => q[0] !== "rainbow" && !vizHolyHid("palette", q[0])).map((q) => [q[0], q[1]])) },
    { k: "hue", label: "Base Colour", any: "Any", noHold: true, opts: () => VIZ_NAMES.hues.map((q) => [q[1], q[0]]) },
    { k: "style", label: "Style", any: "Any", str: true, noneVal: "off", opts: () => abc(VIZ_NAMES.waveStyles.map((q) => [q[0], q[1]])) },
    { k: "scene", label: "Scene Behind", any: "Any", noneVal: -2, opts: () => abc(named(VIZ_NAMES.waveScenes)) },
    { k: "lines", label: "Lines", any: "Any", anyV: "auto", str: true,
      opts: () => abc([["grid", "Grid"], ["fewer", "Fewer Lines"], ["across", "Across Only"], ["along", "Along Only"], ["dots", "Dots"], ["both", "Dots And Lines"]]) },
  ];
}
// a Control Panel row's Any value, and whether a value is its None
function vizPanelAny(r) { return r.anyV !== undefined ? r.anyV : r.str ? "any" : -1; }
// the rows of v's Control Panel ("flow" or "waves"), or null
function vizPanelRows(v) { return v === "flow" ? vizFlowPanelRows() : v === "waves" ? vizWavesPanelRows() : null; }
// Flow's page's Control Panel (2026-12-11, the user's: "put the control panel options in the drop down too, in addition
// to the control panel"): a page of the window's rows but the shape (the page's own list), each a page of Any, None (its
// switch off), and its choices, the one set ticked; picking one holds it. Open As Window first, on this device's own
// Flow (panel). cv: Flow's settings
function vizPickFlowPanel(cv, panel, v) {
  v = v || "flow";
  const rows = vizPickAbc(vizPanelRows(v).filter((r) => r.k !== "shape"), (r) => r.label);   // (A to Z, as every list in the menu)
  let held = 0;
  const kids = rows.map((r) => {
    // (a number the row doesn't list - a theme's own part saved as held before 18 Dec - reads as Any, as Flow takes it)
    const anyV = vizPanelAny(r), raw = cv[r.k], unlisted = typeof raw === "number" && r.k !== "shape2" && String(raw) !== String(anyV) && !(r.noneVal !== undefined && String(raw) === String(r.noneVal)) && !r.opts().some((o) => String(o[0]) === String(raw));
    const cur = raw === undefined || unlisted ? anyV : raw, off = (!!r.sw && cv[r.sw] === false) || (r.noneVal !== undefined && String(cur) === String(r.noneVal));
    const isAny = !off && String(cur) === String(anyV);
    if (!off && !isAny) held++;
    const sw = r.sw ? [r.sw, true] : undefined;
    const opts = [{ id: `fp:${r.k}:any`, label: r.any, auto: true, checked: isAny, pick: { kind: "scene", v, k: r.k, val: anyV, also: sw, stay: true } }]
      .concat(r.sw ? [{ id: `fp:${r.k}:none`, label: "None", auto: true, checked: off, pick: { kind: "scene", v, k: r.sw, val: false, stay: true } }]
        : r.noneVal !== undefined ? [{ id: `fp:${r.k}:none`, label: "None", auto: true, checked: off, pick: { kind: "scene", v, k: r.k, val: r.noneVal, stay: true } }] : [], [{ sep: true }],
        vizPickAbc(r.opts(), (o) => vizPickCase(o[1])).map(([val, n, grp]) => ({ id: `fp:${r.k}:${val}`, label: vizPickCase(n), note: grp || "", checked: !off && !isAny && String(cur) === String(val),
          pick: { kind: "scene", v, k: r.k, val, also: sw, stay: true } })));
    const c = opts.find((o) => o.checked);
    return { id: `fp:${r.k}`, label: r.label, note: c ? c.label : "", kids: opts };
  });
  return { id: "fp:", label: "Control Panel", note: held ? `${held} Held` : "All Changing",
    kids: (panel ? [{ id: "panel:" + v, label: "Open As Window", note: "Shows What's On", pick: { kind: "panel", v } }, { sep: true }] : []).concat(kids) };
}
// a visualiser's Settings row: its drop-downs (vizPickSettings), each a page of its choices, the one set ticked; null: none
function vizPickSetRow(v, cv, sub) {
  if (!cv) return null;
  // (Flow's: not those on its Control Panel page, vizPickFlowPanel)
  const col = vizPickColours(v), sets = vizPickSettings(v, [sub && sub.k, col && col.k].filter(Boolean).concat(vizPanelRows(v) ? vizPanelRows(v).map((r) => r.k) : []));
  if (!sets.length) return null;
  const kids = sets.map(({ k, label, rows }) => {
    const opts = rows.map(([val, n]) => ({ id: `o:${v}:${k}:${val}`, label: vizPickCase(n), checked: String(cv[k]) === String(val),
      pick: { kind: "scene", v, k, val, stay: true } }));
    const c = opts.find((o) => o.checked);
    return { id: `o:${v}:${k}`, label, note: c ? c.label : "", kids: opts };
  });
  return { id: `g:set:${v}`, label: "Settings", note: "", kids };
}
// names in Title Case (the lists' own are in sentence case: "Mirrored scope")
function vizPickCase(s) {
  return String(s).replace(/(^|[\s(\-–/])([a-zà-ÿ])([\w'’à-ÿ]*)/g, (m, a, b, c, at) =>
    (at > 0 && a !== "(" && /^(?:a|an|and|as|at|by|for|in|of|on|or|the|to)$/.test(b + c) ? a + b + c : a + b.toUpperCase() + c));
}
// The menu's items, now. st: { on (a visualiser showing, not the cover), style, works(v) (it can show here), cfg (VizCfg.c),
// pinned (the themes held here, in the order ticked: [] for Auto), auto (on Auto: the ids of the themes the songs and dates
// have on now, ticked and named as they are), none (No Theme held), where (another device's name, while the menu drives
// that one: a line saying so at the top) }.
// Each item: { id, label, note (beside it: what's picked inside), checked, off (greyed, can't be picked), kids, pick }
// (pick: { kind: "off" | "viz" | "scene" | "theme", v, val }; none: a heading that only opens). A separator: { sep: true }.
// A shape, picture or scene's tick box also has show: { kind: "show", v, val }, its name's (2026-12-03, the user's: the
// name tapped shows it now, ticked or not, and changes no ticks; the box ticks or unticks it).
function vizPickTree(st) {
  const items = (st.where ? [{ id: "h:where", label: `On ${st.where}`, off: true }, { sep: true }] : []).concat([{ id: "v:off", label: "Cover", checked: !st.on, pick: { kind: "off" } }]);
  for (const [v, name] of VIZ_STYLES) {
    if (!vizOn(v) || !st.works(v)) continue;
    const it = { id: "v:" + v, label: name, checked: st.on && st.style === v, pick: { kind: "viz", v } };
    const sub = VIZ_PICK_SUBS[v], list = sub && sub.list(), cur = sub && st.cfg[v] ? st.cfg[v][sub.k] : undefined;
    if (list && list.length) {
      const autos = !sub.auto ? [] : Array.isArray(sub.auto[0]) ? sub.auto : [sub.auto];   // (one, or several: [[value, label], ...])
      const rows = autos.concat(vizPickAbc(list, ([, n]) => vizPickCase(n)));
      // (tick boxes, where it takes turns with those ticked: vizPickTicked; the one up now said, unless one's held)
      const pooled = sub.turns !== undefined, ticked = pooled ? vizPickTicked(sub, st.cfg[v]) : [cur], has = (x) => ticked.some((y) => String(y) === String(x));
      const showing = st.showing && st.on && st.style === v ? st.showing[v] : undefined;
      it.kids = rows.map(([val, n], i) => {
        const auto = i < autos.length;
        const row = { id: `s:${v}:${val}`, label: vizPickCase(n), checked: pooled && !auto ? has(val) : String(cur) === String(val) && !(pooled && ticked.length), auto,
          pick: { kind: "scene", v, k: sub.k, val } };
        if (pooled && !auto && sub.lookKey) {
          // (Vaporwave's scene: ticked while any of its looks is; tapped, all of them off, or it on with the look held for it)
          const mine = ticked.filter((e) => vizVaporSplit(e)[0] === String(val));
          row.checked = mine.length > 0; row.box = true;
          row.pick = { kind: "tick", v, k: sub.k, vals: mine.length ? mine : [vizVaporEntry(val, st.cfg[v][sub.lookKey(val)])], on: !mine.length, stay: true };
          row.show = { kind: "show", v, val: mine.length ? mine[0] : String(val), stay: true };   // (its name: it now, with a look ticked for it, else the one held)
          if (showing !== undefined && vizVaporSplit(showing)[0] === String(val) && (ticked.length !== 1 || !mine.length)) row.note = "Showing";
        } else if (pooled && !auto) {
          row.box = true; row.pick = { kind: "tick", v, k: sub.k, vals: [val], on: !row.checked, stay: true };
          row.show = { kind: "show", v, val, stay: true };   // (its name: it now, ticked or not, 2026-12-03)
          if (showing !== undefined && String(showing) === String(val) && (ticked.length !== 1 || !row.checked)) row.note = "Showing";
        }
        // (Take Turns: Shuffle inside it, a tick box, 2026-12-03, the user's: taking turns in a random order, on unless
        // turned off; vizTurnNext. Its note says which)
        if (auto && val === sub.turns && typeof VIZ_SHUFFLED !== "undefined" && VIZ_SHUFFLED.indexOf(v) >= 0) {
          const on = vizShuffleOn(st.cfg[v]);
          row.note = on ? "Shuffled" : "In Order";
          row.kids = [{ id: `sh:${v}`, label: "Shuffle", box: true, checked: on, pick: { kind: "scene", v, k: "shuffle", val: !on, stay: true } }];
        }
        // (a scene with looks: them a level further, each picking the scene too; the scene's note the look held)
        const looks = sub.looks && !row.auto ? (sub.looks(val) || []).filter(([lv]) => !vizHolyHid("look", lv)) : null;
        if (looks && looks.length) {
          // (each look a tick box, 2026-12-02, the user's: two or more of one scene's take turns, as scenes do)
          row.kids = looks.slice(0, 1).concat(vizPickAbc(looks.slice(1))).map(([lv, ln], j) => {
            const e = vizVaporEntry(val, lv), on = has(e);
            return { id: `l:${v}:${val}:${lv}`, label: ln, checked: on, auto: j === 0, box: true,
              note: showing !== undefined && String(showing) === e && (ticked.length !== 1 || !on) ? "Showing" : "",
              pick: { kind: "tick", v, k: sub.k, vals: [e], on: !on, stay: true }, show: { kind: "show", v, val: e, stay: true } };
          });
          const h = row.kids.filter((x) => x.checked);
          const said = h.length > 1 ? `${h.length} Looks` : h.length && !h[0].auto ? h[0].label : "";
          row.note = said ? said + (row.note ? " · " + row.note : "") : row.note || "";
        }
        return row;
      });
      // (Flow's, Waves' and Thunderstorm's theme shapes and pictures after theirs, in pages of their own; their own, the
      // standard ones, in a page of theirs too, Standard (2026-12-03, the user's), the first rows (Any Shape) left out)
      const ts = sub.themes ? vizPickThemeShapes(v, sub.k, ticked, showing) : [];
      let std = null;
      if (ts.length) {
        const mineRows = it.kids.slice(autos.length), sc = mineRows.filter((x) => x.checked);
        std = { id: `sg:${v}`, label: "Standard", note: sc.length > 1 ? `${sc.length} Ticked` : sc.length ? sc[0].label : "", kids: mineRows };
        if (pooled) vizPickGroupBox(std, mineRows, v, sub.k);   // (its own tick box, as the groups', 2026-12-04)
        it.kids = it.kids.slice(0, autos.length).concat(std, { sep: true }, ...ts);   // (Standard with Any Shape, the themes A to Z after a line)
      }
      const c = it.kids.find((k) => k.checked) || (std && std.kids.find((k) => k.checked));
      const tc = !c && ts.map((g) => g.kids.find((x) => x.checked || x.some)).find(Boolean);
      it.note = pooled && ticked.length > 1 ? `${ticked.length} Ticked` : c ? c.label : tc ? (tc.kids ? `${tc.label}: ${tc.note}` : tc.label) : "";   // ("KISS: Demon")
      if (pooled) {
        // (Select All, 2026-12-03, the user's: the visualiser's whole list, after its first rows; and the top of Standard and
        // each group's page)
        for (const pg of it.kids.filter((x) => /^(sg|tg):/.test(x.id || ""))) { const a = vizPickSelAll(pg.kids, `sa:${pg.id}`, v, sub.k); if (a) pg.kids = [a, { sep: true }].concat(pg.kids); }
        const all = vizPickSelAll(it.kids, `sa:${v}`, v, sub.k);
        if (all) it.kids.splice(autos.length, 0, all);
        it.kids.push({ sep: true }, vizPickSaved(v, sub, st.cfg[v], ticked));
      }
    }
    // (its drop-downs from Settings › Visualisers, 2026-12-10, the user's: listed in its own page after a line, as its
    // scenes are, each opening its choices, not under a Settings row of their own; one with no page given one for them)
    const setRow = vizPickSetRow(v, st.cfg[v], sub);
    if (setRow) it.kids = (it.kids || []).concat(it.kids && it.kids.length ? [{ sep: true }] : [], setRow.kids);
    // (Flow's Control Panel, 2026-12-11, the user's, after G-Force's: a row for each part of its picture, vizpanel.js;
    // this device's own Flow only, st.panel)
    // (and its rows here as a page too, vizPickFlowPanel, 2026-12-11)
    if (vizPanelRows(v) && st.cfg[v]) it.kids = (it.kids || []).concat([{ sep: true }, vizPickFlowPanel(st.cfg[v], st.panel, v)]);   // (Waves' too, later on 2026-12-11)
    items.push(it);
  }
  items.push({ sep: true });
  // (the one showing: its Colour, By The Theme first, then its palettes)
  const col = st.on ? vizPickColours(st.style) : null;
  if (col && st.cfg[col.v]) {
    const cur = st.cfg[col.v][col.k];
    const kids = col.rows.slice(0, col.autos).concat(vizPickAbc(col.rows.slice(col.autos), ([, n]) => vizPickCase(n))).map(([val, n], i) => ({ id: `c:${col.v}:${val}`, label: vizPickCase(n), checked: String(cur) === String(val), auto: i < col.autos,
      pick: { kind: "scene", v: col.v, k: col.k, val } }));
    const c = kids.find((k) => k.checked);
    items.push({ id: "g:colour", label: "Colour", note: c ? c.label : "", kids });
  }
  const T = st.cfg.themes || {}, groups = VIZ_PICK_GROUPS;
  const group = (th) => (th.menu || (th.band ? "bands" : th.faith ? "faith" : th.on ? "days" : th.film ? "films" : "fun"));   // (faith: Religion, 2026-12-02; film: Movies, menu: a group said, 2026-12-03)
  // (themes ticked here, several mixed: tick boxes that keep the menu open; Reset To Auto unticks them all)
  const held = (st.pinned || []).map((id) => VIZ_THEMES.find((th) => th.id === id)).filter(Boolean), isHeld = (id) => held.some((th) => th.id === id);
  // (on Auto: the ones it has on now, ticked and named the same way, with Reset To Auto ticked too)
  const autoOn = held.length || st.none ? [] : (st.auto || []).map((id) => VIZ_THEMES.find((th) => th.id === id)).filter(Boolean);
  const named = (l) => (l.length > 2 ? `${l.length} Mixed` : l.map((th) => th.name).join(" + "));
  const isOn = (id) => isHeld(id) || autoOn.some((th) => th.id === id);
  // (No Theme: none at all, held on the device; also what unticking the last one gives, Auto's included)
  const theme = { id: "g:theme", label: "Theme", note: held.length ? named(held) : st.none ? "No Theme" : autoOn.length ? `Auto: ${named(autoOn)}` : "Auto: None", kids: [
    { id: "t:", label: "Reset To Auto", note: "By Song And Date", checked: !held.length && !st.none, auto: true, pick: { kind: "theme", val: null, stay: true } },
    { id: "t:none", label: "No Theme", note: "Turns Them Off", checked: !!st.none, auto: true, pick: { kind: "theme", val: "none", stay: true } }, { sep: true }] };
  for (const [g, gname] of groups) {
    const ths = vizPickAbc(VIZ_THEMES.filter((th) => group(th) === g && !vizHolyHid("theme", th.id)));   // (the Christian one: only with Christian Visualisers And Themes)
    if (!ths.length) continue;
    const kids = ths.map((th) => {
      const off = T[th.id] === "off" || (!!th.on && st.cfg.themeHolidays === false);
      return { id: "t:" + th.id, label: th.name, checked: isOn(th.id), box: true, off, note: off ? "Off" : "", pick: { kind: "theme", val: th.id, stay: true } };
    });
    const c = kids.filter((k) => k.checked);
    // (its own tick box, 2026-12-04, the user's: all its themes ticked or unticked at once, a dash while some are; the
    // ones turned Off left out; its name opens it)
    const can = kids.filter((k) => !k.off), every = can.length > 0 && can.every((k) => k.checked);
    theme.kids.push(Object.assign({ id: "g:" + g, label: gname, note: c.length > 1 ? `${c.length} Ticked` : c.length ? c[0].label : "", kids },
      can.length ? { box: true, checked: every, some: !every && can.some((k) => k.checked), pick: { kind: "theme", vals: can.map((k) => k.pick.val), on: !every, stay: true } } : {}));
  }
  // (Theme Shapes, 2026-12-11, the user's: the theme settings' one, here too, for Flow and Waves both)
  const ts = VIZ_TSHAPES_USE.find((o) => o[0] === st.cfg.themeShapes) || VIZ_TSHAPES_USE[0];
  // (above the themes' groups, after No Theme, later on 2026-12-11, the user's)
  theme.kids.splice(3, 0, { id: "ts:", label: "Theme Shapes", note: ts[1], kids: VIZ_TSHAPES_USE.map(([val, label]) =>
    ({ id: "ts:" + val, label, checked: val === ts[0], auto: true, pick: { kind: "themeshapes", val, stay: true } })) }, { sep: true });
  items.push(theme);
  // (Picture Quality, 2026-12-19, the user's: the visualisers' settings' one, here too: this device's, or the one the menu
  // drives, when it says what its is; vizqual.js)
  if (st.quality && typeof VizQual !== "undefined") {
    const about = { auto: "Sharp And Smooth", saver: "Simpler, 30 A Second", balanced: "Softer, Smooth", sharp: "May Be Less Smooth" };
    const kids = VizQual.MODES.map(([val, label]) => ({ id: "q:" + val, label, note: about[val], checked: val === st.quality, auto: val === "auto", pick: { kind: "quality", val, stay: true } }));
    const c = kids.find((k) => k.checked);
    items.push({ id: "g:quality", label: "Picture Quality", note: c ? c.label : "", kids });
  }
  // (Reset All, 2026-12-02, the user's: what this menu sets back to the first rows and the theme to Auto, asked first;
  // nothing else: vizPickReset, viz.js resetAsk)
  // (Save A Picture, 2026-12-11, after G-Force's screenshot: the one showing here, as a PNG; not while driving another)
  if (st.on && !st.where) items.push({ sep: true }, { id: "x:shot", label: "Save A Picture", note: "As It Is Now", pick: { kind: "shot" } });
  items.push({ sep: true }, { id: "r:all", label: "Reset All", note: "Back To The Defaults", pick: { kind: "resetall" } });
  return items;
}
// The menu on btn. o: { tree() (vizPickTree's items now), choose(pick), opening() (just before it opens) }.
// Gives back { refresh() (the button's name, and the menu if it's open, again), close(), open: () => whether it's open }.
function VizPick(btn, o) {
  const mouse = () => matchMedia("(hover: hover) and (pointer: fine)").matches;
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const TICK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
  const BOX = (on, some) => `<svg class="vzp-box${on || some ? " on" : ""}" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/>${on ? '<path d="M7.5 12.5l3 3 6-7"/>' : some ? '<path d="M8 12h8"/>' : ""}</svg>`;   // (some: a theme with some of its own ticked)
  const MORE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`;
  btn.setAttribute("aria-haspopup", "menu");
  btn.setAttribute("aria-expanded", "false");
  btn.innerHTML = `<span class="vzp-now"></span><svg class="vzp-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
  const nowEl = btn.querySelector(".vzp-now");
  let tree = [], open = null, drawnSig = "";        // open: { mode: "cascade" | "sheet" | "window", path: [ids of the rows opened, a level each] }
  // A big screen (a desktop most of all) can have it as a window instead, every level a column side by side, for easier
  // editing (2026-12-03, the user's): "Open As Window" at the foot of the first level, kept for next time on this device
  // (ppe.vizPickWin) until "Small Menu" in the window. An open Fold and a tablet too, either way up (2026-12-03, the
  // user's); a phone on its side not (too short)
  const WIDE = () => innerWidth >= 700 && innerHeight >= 480;
  const winPref = () => { try { return localStorage.getItem("ppe.vizPickWin") === "1"; } catch (e) { return false; } };
  const winSet = (y) => { try { localStorage.setItem("ppe.vizPickWin", y ? "1" : "0"); } catch (e) {} };
  const WIN_ROWS = [{ sep: true }, { id: "ui:win", label: "Open As Window", note: "Columns", ui: "win" }];
  const withWin = (items, n) => (n || !WIDE() ? items : items.concat(WIN_ROWS));
  const find = (items, id) => items.find((it) => it.id === id);
  // the items at each open level, by the path (a row gone since - a visualiser turned off - ends it there)
  function levels() {
    const out = [tree];
    for (const id of open.path) { const it = find(out[out.length - 1], id); if (!it || !it.kids) break; out.push(it.kids); }
    open.path.length = out.length - 1;
    return out;
  }
  // (audit 18 Dec: shut, the menu isn't built again unless what its button says could have changed. viz.js asks every
  // 2 s while Now Playing is open, and a build is a tenth of a second on a PC (1,700 rows), several times that on a
  // phone: a hitch every 2 s, menu shut or not. o.sig(): a cheap text of all the shut button's name and title come from
  // (which visualiser, its settings, whether its lists are read yet); the same as at the last build: nothing to do. Open,
  // or with no o.sig, as ever. It's built afresh on opening (show). VizPick.builds: how many builds, for check_vizpick.js)
  let shutSig = null;
  const build = () => { VizPick.builds = (VizPick.builds || 0) + 1; return o.tree(); };
  function refresh() {
    let s = null;
    if (o.sig) { try { s = o.sig(); } catch (e) { s = null; } }
    if (!open && s !== null && s === shutSig) return;
    shutSig = s;
    tree = build();
    const cur = tree.find((it) => it.checked);
    nowEl.textContent = cur ? cur.label : "Visualiser";
    btn.title = `Visualiser: ${cur ? cur.label : ""}${cur && cur.note ? ` (${cur.note})` : ""}`;
    // (the open menu drawn again only when something in it changed: viz.js asks every 2 s, and a page drawn afresh
    // under a finger loses the tap)
    const sig = JSON.stringify(tree, (k, v) => (k === "pick" ? undefined : v));
    if (open && sig !== drawnSig) redraw();
    drawnSig = sig;
  }
  // box: the tick box itself tapped (or Space), not the name: a shape's, picture's or scene's name shows it (it.show)
  function pick(it, box) {
    if (it && it.ui) { if (it.ui === "win") toWindow(); return true; }
    if (it && it.box && it.kids && !it.show && !box) return false;   // (a tick box with more inside: its name opens it, 2026-12-04)
    const p = it && !it.off && (it.show && !box ? it.show : it.pick);
    if (!p) return false;
    if (!p.stay && open.mode !== "window") close();   // (a tick box, or Reset: the menu stays open for more; the window always)
    o.choose(p);
    refresh();
    return true;
  }
  const rowHtml = (it, i, touch) => it.sep ? `<div class="vzp-sep" role="separator"></div>`
    : `<div class="vzp-item${it.off ? " off" : ""}${it.auto ? " auto" : ""}" role="${it.box ? "menuitemcheckbox" : it.pick ? "menuitemradio" : "menuitem"}" tabindex="-1" data-i="${i}"` +
      `${it.pick ? ` aria-checked="${it.some ? "mixed" : !!it.checked}"` : ""}${it.kids ? ` aria-haspopup="menu" aria-expanded="false"` : ""}${it.off ? ` aria-disabled="true"` : ""}>` +
      `<span class="vzp-tick">${it.box ? BOX(it.checked, it.some) : it.checked ? TICK : ""}</span><span class="vzp-text"><span class="vzp-label">${esc(it.label)}</span>` +
      `${it.note ? `<span class="vzp-note">${esc(it.note)}</span>` : ""}</span>${it.kids && touch && it.pick ? `<span class="vzp-more split" role="button" aria-label="${esc(it.label)}: More">${MORE}</span>`
      : it.kids ? `<span class="vzp-more">${MORE}</span>` : touch ? "" : `<span class="vzp-more"></span>`}</div>`;
  // (on a touch screen, a row that's picked and has more inside (a visualiser and its scenes, a Vaporwave scene and its
  // looks): its name picks it, its arrow, set apart, opens its page (2026-12-01, the user's); one that only opens: anywhere)

  // ---- with a mouse: the cascade
  let panels = [], hoverTimer = 0;
  const layer = document.createElement("div");
  layer.className = "vzp-layer"; layer.hidden = true;
  document.body.append(layer);
  layer.addEventListener("pointerdown", (ev) => { if (ev.target === layer) { ev.preventDefault(); close(); } });
  layer.addEventListener("contextmenu", (ev) => { if (ev.target === layer) ev.preventDefault(); });
  function cascadeDraw(focusAt) {
    const lv = levels(), had = panels.map((p) => p.el.scrollTop);
    const act = document.activeElement, actAt = panels.findIndex((p) => p.el.contains(act));
    const actI = actAt >= 0 ? +act.dataset.i : -1;
    layer.textContent = ""; panels = [];
    lv.forEach((items0, n) => {
      const items = withWin(items0, n), el = document.createElement("div");
      el.className = "vzp-menu"; el.setAttribute("role", "menu");
      el.setAttribute("aria-label", n ? find(lv[n - 1], open.path[n - 1]).label : "Visualiser");
      el.innerHTML = items.map((it, i) => rowHtml(it, i, false)).join("");
      layer.append(el);
      panels.push({ el, items });
      const opened = open.path[n];
      if (opened !== undefined) { const r = el.querySelector(`[data-i="${items.indexOf(find(items, opened))}"]`); if (r) { r.classList.add("opened"); r.setAttribute("aria-expanded", "true"); } }
    });
    place();
    panels.forEach((p, n) => { if (had[n]) p.el.scrollTop = had[n]; });   // (once placed and its height set: a tick lower down keeps its place, 2026-12-02)
    const f = focusAt || (actAt >= 0 && actAt < panels.length ? [actAt, actI] : null);
    if (f) rowAt(f[0], f[1])?.focus({ preventScroll: false });
  }
  const rowAt = (n, i) => panels[n] && panels[n].el.querySelector(`[data-i="${i}"]`);
  // each level beside the row that opened it (to the left where there's no room on the right), the first under the button
  function place() {
    const W = innerWidth, H = innerHeight, M = 8;
    const b0 = btn.getBoundingClientRect(), left = b0.left + b0.width / 2 > W / 2;   // (the button on the right: it opens leftwards, as there's more room)
    layer.classList.toggle("left", left);              // (its arrows point that way)
    panels.forEach((p, n) => {
      const el = p.el;
      el.style.maxHeight = `${H - 2 * M}px`; el.style.left = "0px"; el.style.top = "0px";
      const w = el.offsetWidth, h = el.offsetHeight;
      let x, y;
      if (!n) {
        const b = btn.getBoundingClientRect();
        x = Math.min(left ? b.right - w : b.left, W - M - w); y = b.bottom + 4;
        if (y + h > H - M) y = Math.max(M, H - M - h);
      } else {
        const prev = panels[n - 1].el, r = prev.querySelector(".opened").getBoundingClientRect(), pr = prev.getBoundingClientRect();
        const toR = pr.right - 4, toL = pr.left - w + 4, fitsR = toR + w <= W - M, fitsL = toL >= M;
        x = (left ? fitsL || !fitsR : !fitsR && fitsL) ? toL : toR;
        if (!fitsL && !fitsR) x = Math.max(M, W - M - w);
        y = r.top - 5;
        if (y + h > H - M) y = Math.max(M, H - M - h);
      }
      el.style.left = `${Math.max(M, x)}px`; el.style.top = `${y}px`;
    });
  }
  // open the row at level n, i (its next level), or with i -1 just close what's past level n
  function openAt(n, i, focusKid) {
    const it = i >= 0 ? panels[n].items[i] : null;
    open.path.length = n;
    if (it && it.kids) open.path.push(it.id);
    let f = null;
    if (focusKid && it && it.kids) { const k = it.kids.findIndex((x) => x.checked); f = [n + 1, k >= 0 ? k : it.kids.findIndex((x) => !x.sep)]; }
    else if (i >= 0) f = [n, i];
    redraw(f);
  }
  const redraw = (f) => (open.mode === "sheet" ? sheetDraw() : open.mode === "window" ? winDraw(f) : cascadeDraw(f));
  layer.addEventListener("pointerover", (ev) => {
    const row = ev.target.closest(".vzp-item"), el = ev.target.closest(".vzp-menu");
    if (!el || !row) return;
    const n = panels.findIndex((p) => p.el === el), i = +row.dataset.i;
    if (document.activeElement !== row) row.focus({ preventScroll: true });
    clearTimeout(hoverTimer);
    const it = panels[n].items[i];
    if (open.path[n] === it.id && panels.length === n + 2) return;    // (already open)
    if (!it.kids && panels.length === n + 1) return;
    hoverTimer = setTimeout(() => openAt(n, it.kids ? i : -1), 180);   // (a moment: the pointer crossing on its way to a level opened)
  });
  layer.addEventListener("click", (ev) => {
    const row = ev.target.closest(".vzp-item"), el = ev.target.closest(".vzp-menu");
    if (!el || !row) return;
    const n = panels.findIndex((p) => p.el === el), it = panels[n].items[+row.dataset.i];
    clearTimeout(hoverTimer);
    if (!pick(it, !!ev.target.closest(".vzp-tick")) && it.kids) openAt(n, +row.dataset.i, true);
  });

  // ---- a touch screen: the sheet
  const back = document.createElement("div");
  back.className = "vzp-back"; back.hidden = true;
  back.innerHTML = `<div class="vzp-sheet" role="dialog" aria-modal="true" aria-label="Visualiser"><div class="vzp-head">
    <button type="button" class="ghost vzp-up" aria-label="Back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>Back</span></button>
    <b class="vzp-title"></b><button type="button" class="ghost vzp-done">Done</button></div><div class="vzp-pages"></div></div>`;
  document.body.append(back);
  const sheet = back.querySelector(".vzp-sheet"), pages = back.querySelector(".vzp-pages"), up = back.querySelector(".vzp-up");
  back.addEventListener("click", (ev) => { if (ev.target === back) close(); });
  back.querySelector(".vzp-done").onclick = () => close();
  up.onclick = () => sheetBack();
  // A swipe down closes it (2026-12-01, the user's): from its top bar, or from the list once that's scrolled to its top.
  // The sheet follows the finger, then goes on down or springs back when let go, by the full-screen visualiser's own
  // rule (viz.js vizDragStarts, vizDragShuts: past 80 px, or a flick down past 30 px).
  const dragStarts = (dx, dy) => (typeof vizDragStarts === "function" ? vizDragStarts(dx, dy) : dy > 10 && dy > Math.abs(dx) * 1.5);
  const dragShuts = (dy, v) => (typeof vizDragShuts === "function" ? vizDragShuts(dy, v) : (dy > 80 && v > -0.3) || (dy > 30 && v > 0.5));
  let drag = null;
  sheet.addEventListener("touchstart", (ev) => {
    const pg = pages.querySelector(".vzp-page"), t = ev.touches[0];
    drag = ev.touches.length !== 1 ? null : { x: t.clientX, y: t.clientY, dy: 0, on: false, ok: !!ev.target.closest(".vzp-head") || !pg || pg.scrollTop <= 0,
      ly: t.clientY, lt: ev.timeStamp, v: 0 };
  }, { passive: true });
  sheet.addEventListener("touchmove", (ev) => {
    if (!drag || !drag.ok) return;
    const t = ev.touches[0], dx = t.clientX - drag.x, dy = t.clientY - drag.y;
    if (!drag.on) {
      if (dragStarts(dx, dy)) { drag.on = true; sheet.style.transition = "none"; }
      else if (dy < -10 || Math.abs(dx) > 20) { drag = null; return; }   // (scrolling the list, or across: not this)
      else return;
    }
    ev.preventDefault();                               // (the sheet moves, not the list)
    const dt = Math.max(1, ev.timeStamp - drag.lt);
    drag.v = (t.clientY - drag.ly) / dt; drag.ly = t.clientY; drag.lt = ev.timeStamp;
    drag.dy = Math.max(0, dy);
    sheet.style.transform = `translateY(${drag.dy}px)`;
  }, { passive: false });
  const dragEnd = () => {
    const d = drag; drag = null;
    if (!d || !d.on) return;
    sheet.style.transition = "";
    if (!dragShuts(d.dy, d.v)) { sheet.style.transform = ""; return; }   // (springs back)
    if (calm()) { close(); return; }
    sheet.style.transform = "translateY(100%)";
    setTimeout(() => { if (open && open.mode === "sheet") close(); }, 220);
  };
  sheet.addEventListener("touchend", dragEnd);
  sheet.addEventListener("touchcancel", () => { if (drag && drag.on) { sheet.style.transition = ""; sheet.style.transform = ""; } drag = null; });
  function sheetDraw(dir) {
    const lv = levels(), n = lv.length - 1, items = withWin(lv[n], n);
    back.querySelector(".vzp-title").textContent = n ? find(lv[n - 1], open.path[n - 1]).label : "Visualiser";
    up.style.visibility = n ? "visible" : "hidden";
    const was = pages.querySelector(".vzp-page"), keep = was && !dir ? was.scrollTop : 0;
    // (the same page drawn again, every 2 s while something in it changes: its rows put in the one already there, so a
    // finger scrolling it carries on, 2026-12-16 - a new page under the finger stopped the scroll on the Fold)
    const pg = was && !dir ? was : document.createElement("div");
    pg.className = "vzp-page"; pg.setAttribute("role", "menu");
    pg.innerHTML = items.map((it, i) => rowHtml(it, i, true)).join("");
    if (pg !== was) { pages.textContent = ""; pages.append(pg); }
    if (keep && pg.scrollTop !== keep) pg.scrollTop = keep;
    else { const c = pg.querySelector('[aria-checked="true"]'); if (c && n) c.scrollIntoView({ block: "nearest" }); }
    if (dir && !calm()) { pg.classList.add(dir > 0 ? "in-right" : "in-left"); requestAnimationFrame(() => requestAnimationFrame(() => pg.classList.remove("in-right", "in-left"))); }
    pg.onclick = (ev) => {
      const row = ev.target.closest(".vzp-item"); if (!row) return;
      const it = items[+row.dataset.i];
      const box = !!ev.target.closest(".vzp-tick");
      if (it.kids && (!it.pick || ev.target.closest(".vzp-more") || (it.box && !it.show && !box))) { open.path.length = n; open.path.push(it.id); sheetDraw(1); return; }   // (more inside: its page; a tick box's name too)
      pick(it, !!ev.target.closest(".vzp-tick"));
    };
  }
  // The sheet's height, held so its pages don't jump about, never past what's seen (visualViewport: the app's own area
  // above the taskbar and keyboard), and again whenever that changes (a Fold opened or shut, the taskbar shown, turned
  // round), 2026-12-16: on an open Fold it ran under the taskbar, its last rows out of reach
  function sheetFit() {
    if (!open || open.mode !== "sheet") return;
    const vv = window.visualViewport, seen = Math.round(vv ? vv.height : innerHeight);
    sheet.style.height = ""; sheet.style.maxHeight = "";
    const room = Math.max(200, seen - 24);
    if (sheet.offsetHeight > room) sheet.style.maxHeight = `${room}px`;
    sheet.style.height = `${sheet.offsetHeight}px`;
    back.style.height = vv ? `${seen}px` : "";            // (the backdrop, and the sheet on its foot, within what's seen)
  }
  if (window.visualViewport) visualViewport.addEventListener("resize", () => sheetFit());
  addEventListener("resize", () => sheetFit());
  function sheetBack() { if (!open.path.length) return close(); open.path.pop(); sheetDraw(-1); }

  // ---- a big screen, by choice: the window, every level opened a column side by side (panels, as the cascade's, so
  // the keys are the same). A row with more inside opens its column when its name's clicked (a visualiser or a scene shown
  // as well); a tick box only ticks, a theme's included, so opening one to change its own never turns it on or off.
  const wback = document.createElement("div");
  wback.className = "vzp-wback"; wback.hidden = true;
  wback.innerHTML = `<div class="vzp-win" role="dialog" aria-modal="true" aria-label="Visualiser"><div class="vzp-whead">
    <b class="vzp-wtitle">Visualiser</b><button type="button" class="vzp-wsmall">Small Menu</button><button type="button" class="vzp-wdone">Done</button></div>
    <div class="vzp-cols"></div></div>`;
  document.body.append(wback);
  const cols = wback.querySelector(".vzp-cols");
  wback.addEventListener("pointerdown", (ev) => { if (ev.target === wback) { ev.preventDefault(); close(); } });
  wback.querySelector(".vzp-wdone").onclick = () => close();
  wback.querySelector(".vzp-wsmall").onclick = () => { winSet(false); const path = open.path.slice(); close(); show(mouse() ? "cascade" : "sheet", path); };
  function winDraw(focusAt) {
    const lv = levels(), had = panels.map((p) => p.el.scrollTop), more = lv.length > panels.length, left = cols.scrollLeft;
    const act = document.activeElement, actAt = panels.findIndex((p) => p.el.contains(act));
    const actI = actAt >= 0 ? +act.dataset.i : -1;
    cols.textContent = ""; panels = [];
    lv.forEach((items, n) => {
      const col = document.createElement("section"), name = n ? find(lv[n - 1], open.path[n - 1]).label : "Visualiser";
      col.className = "vzp-col" + (n === lv.length - 1 ? " last" : "");
      col.innerHTML = `<div class="vzp-colhead">${esc(name)}</div><div class="vzp-collist" role="menu" aria-label="${esc(name)}">${items.map((it, i) => rowHtml(it, i, false)).join("")}</div>`;
      cols.append(col);
      const el = col.querySelector(".vzp-collist");
      panels.push({ el, items });
      const opened = open.path[n];
      if (opened !== undefined) { const r = el.querySelector(`[data-i="${items.indexOf(find(items, opened))}"]`); if (r) { r.classList.add("opened"); r.setAttribute("aria-expanded", "true"); } }
    });
    panels.forEach((p, n) => { if (had[n]) p.el.scrollTop = had[n]; });
    cols.scrollLeft = more ? cols.scrollWidth : left;   // (a column opened: the newest in view)
    const f = focusAt || (actAt >= 0 && actAt < panels.length ? [actAt, actI] : null);
    if (f) rowAt(f[0], f[1])?.focus({ preventScroll: false });
  }
  // a row clicked (or Enter, Space as its box): its column opened if it has more inside
  // (more: its arrow clicked, which only opens, as the sheet's: Take Turns opened for Shuffle isn't picked, its ticks kept)
  function winAct(n, i, box, keys, more) {
    const it = panels[n] && panels[n].items[i];
    if (!it || it.sep) return;
    if (more && it.kids) { openAt(n, i, keys); return; }
    if (box || !it.kids) { pick(it, box); return; }
    if (it.show || (it.pick && !it.box && !it.off)) pick(it, false);   // (a visualiser's or scene's name: up now, as well)
    if (open) openAt(n, i, keys);
  }
  cols.addEventListener("click", (ev) => {
    const row = ev.target.closest(".vzp-item"), el = ev.target.closest(".vzp-collist");
    if (!el || !row) return;
    winAct(panels.findIndex((p) => p.el === el), +row.dataset.i, !!ev.target.closest(".vzp-tick"), false, !!ev.target.closest(".vzp-more"));
  });
  function toWindow() {
    winSet(true);
    const path = open.path.slice();
    close(); show("window", path);
  }

  // ---- open and shut
  // (mode, path: as asked, a switch between the menu and the window keeping its place)
  function show(mode, path) {
    if (open) return;
    o.opening?.();
    tree = build();
    drawnSig = JSON.stringify(tree, (k, v) => (k === "pick" ? undefined : v));
    open = { mode: mode || (WIDE() && winPref() ? "window" : mouse() ? "cascade" : "sheet"), path: path || [] };
    btn.setAttribute("aria-expanded", "true");
    if (open.mode === "window") {
      wback.hidden = false;
      const cur = tree.find((it) => it.checked && it.kids);
      if (!open.path.length && cur) open.path = [cur.id];   // (the one showing's column open, ready to change)
      winDraw(null);
      const lv = levels(), last = lv.length - 1, k = lv[last].findIndex((x) => x.checked);
      rowAt(last, k >= 0 ? k : lv[last].findIndex((x) => !x.sep))?.focus({ preventScroll: false });
    } else if (open.mode === "cascade") {
      layer.hidden = false;
      const i = tree.findIndex((it) => it.checked);
      cascadeDraw([0, i >= 0 ? i : 0]);
    } else {
      back.hidden = false; sheet.style.height = ""; sheet.style.transform = ""; sheet.style.transition = "";
      sheetDraw(0);
      sheetFit();                                       // (the same height for every page: it doesn't jump about as they change)
      if (!calm()) { sheet.classList.add("in"); requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.remove("in"))); }
    }
  }
  function close() {
    if (!open) return;
    const m = open.mode;
    open = null; clearTimeout(hoverTimer);
    btn.setAttribute("aria-expanded", "false");
    layer.hidden = true; layer.textContent = ""; panels = [];
    back.hidden = true; pages.textContent = "";
    wback.hidden = true; cols.textContent = "";
    if (m !== "sheet") btn.focus({ preventScroll: true });   // (back on the button, for the keys)
  }
  btn.addEventListener("click", () => (open ? close() : show()));
  btn.addEventListener("keydown", (ev) => {
    if (open || !["ArrowDown", "ArrowUp"].includes(ev.key)) return;
    ev.preventDefault(); show();
  });
  // the keys while it's open (before Now Playing's own: Esc shuts this, not Now Playing)
  // (audit 4 Dec: not while a dialog's up over it (Save Ticked As, Delete, Reset All): its keys are its own. Esc shut
  // the menu behind it and left the dialog)
  const dlgUp = () => !!document.querySelector("dialog[open]");
  document.addEventListener("keydown", (ev) => {
    if (!open || dlgUp()) return;
    const k = ev.key, stop = () => { ev.preventDefault(); ev.stopImmediatePropagation(); };
    if (open.mode === "sheet") { if (k === "Escape") { stop(); sheetBack(); } return; }
    const win = open.mode === "window";
    if (win && (k === "Escape")) { stop(); return close(); }
    const act = document.activeElement, n = panels.findIndex((p) => p.el.contains(act)), lvl = n >= 0 ? n : panels.length - 1;
    if (win && n < 0) return;                          // (on the window's own buttons: theirs)
    const items = panels[lvl].items, i = n >= 0 ? +act.dataset.i : -1;
    const go = (from, by) => { for (let j = 1; j <= items.length; j++) { const x = (from + by * j + items.length * 2) % items.length; if (!items[x].sep) return x; } return from; };
    const to = (x) => { openAt(lvl, -1); rowAt(lvl, x)?.focus(); };   // (focus there, anything opened past this level shut)
    if (k === "Escape" && panels.length > lvl + 1) { stop(); openAt(lvl, -1); rowAt(lvl, i)?.focus(); }   // (a level the pointer opened: that goes first)
    else if (k === "Escape" || (k === "ArrowLeft" && lvl > 0)) {
      stop();
      if (!lvl) return close();
      const at = panels[lvl - 1].items.findIndex((x) => x.id === open.path[lvl - 1]);
      openAt(lvl - 1, -1); rowAt(lvl - 1, at)?.focus();
    }
    else if (k === "ArrowDown" || k === "ArrowUp") { stop(); clearTimeout(hoverTimer); to(go(i < 0 ? (k === "ArrowDown" ? -1 : 0) : i, k === "ArrowDown" ? 1 : -1)); }
    else if (k === "Home" || k === "End") { stop(); to(go(k === "Home" ? -1 : 0, k === "Home" ? 1 : -1)); }
    else if (k === "ArrowRight") { stop(); if (i >= 0 && items[i].kids) openAt(lvl, i, true); }
    else if (win && (k === "Enter" || k === " ")) { stop(); if (i >= 0) winAct(lvl, i, k === " ", true); }
    else if (k === "Enter" || k === " ") { stop(); if (i >= 0 && !pick(items[i], k === " ") && items[i].kids) openAt(lvl, i, true); }   // (Enter: as the name, Space: as the box)
    else if (k === "Tab") { if (win) return; stop(); close(); }
    else if (k.length === 1 && /\S/.test(k)) {   // (a letter: the next one starting with it)
      const want = k.toLowerCase();
      for (let j = 1; j <= items.length; j++) { const x = (Math.max(i, 0) + j) % items.length; if (!items[x].sep && items[x].label.toLowerCase().startsWith(want)) { stop(); to(x); break; } }
    }
  }, true);
  addEventListener("resize", () => { if (open && open.mode === "cascade") close(); });
  // Android's back button (and the app's): back a page, or shut it
  const back0 = window.ppeBack;
  if (back0) window.ppeBack = () => (open && !dlgUp() ? (open.mode === "sheet" ? sheetBack() : close(), true) : back0());   // (a dialog over it: that first)
  return { refresh, close: () => close(), open: () => !!open };
}
