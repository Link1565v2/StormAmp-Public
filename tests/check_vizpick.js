"use strict";
// check_vizpick.py's node half (2026-11-30). The visualiser menu (static/vizpick.js) is built from the lists the
// visualisers use, so a new scene, shape or theme shows in it by itself. With the real vizset.js, viztheme.js and
// vizpick.js (and Vaporwave's and Psalms' scene lists, from their files), in a bare context:
//  - every visualiser's scenes or shapes are under it, Take Turns or Any Shape first, the rest A to Z (2026-12-02), the
//    one set ticked;
//  - Flow's usual shapes (vizset.js VIZ_NAMES.flowUsual) are exactly Flow's own (vizflow.js, its pool's usual ones:
//    the real file, with a stand-in WebGL), so a usual shape added there and not here fails;
//  - every theme is under Theme, once, in its group; one set Off (or a holiday, Holiday Themes off) is greyed;
//  - a theme picked (VizTheme.pin) is the one on, over a song's and a holiday's; Off, or Auto: as before.
// Prints "ok ..." / "FAIL ..." lines, then "all passed" or "N failed".
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const STATIC = path.join(__dirname, "..", "static");
const read = (f) => fs.readFileSync(path.join(STATIC, f), "utf8");
let bad = 0;
const ok = (cond, what) => { console.log((cond ? "ok    " : "FAIL  ") + what); if (!cond) bad++; };
const store = {};
// (audit 11 Dec: the sandbox's clock pinned, to the middle of this minute (today's date kept, for the holidays' seasons),
// moved only where a part says. On the real clock a minute's end mid-run, in a holiday's season, changed the theme's
// palette and sent the colour part below down the 4 s blend into a canvas the sandbox hasn't got: a failure now and then)
const clock = { ms: Math.floor(Date.now() / 60000) * 60000 + 30000 };
class PinnedDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(clock.ms); }
  static now() { return clock.ms; }
}
const z = {
  console, Math, JSON, Date: PinnedDate, Array, Object, Map, Set, Promise, Number, String, Boolean, Error, RegExp, Proxy, Float32Array, Uint8Array,
  setTimeout: () => 0, clearTimeout() {}, performance: { now: () => 0 },
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
};
z.window = z; z.globalThis = z;
vm.createContext(z);
const scenes = (file, name) => {
  const m = new RegExp(`const ${name} = (\\[[^\\n]*\\]);`).exec(read(file));
  if (!m) throw new Error(`${file}: ${name} isn't a one-line list this check reads`);
  return m[1];
};
vm.runInContext(read("vizqual.js") + "\n;" + read("vizset.js") + "\n;" + read("viztheme.js") + "\n;" + read("vizpick.js") +
  `\n;var VIZ_VAPOR_SCENES = ${scenes("vizvapor.js", "VIZ_VAPOR_SCENES")}; var VIZ_PSALM_SCENES = ${scenes("vizpsalm.js", "VIZ_PSALM_SCENES")};
${/function vizVaporLooks\(scene\) \{[\s\S]*?\r?\n\}/.exec(read("vizvapor.js"))[0]}
${/const VIZ_STORM_PICS = \[[\s\S]*?\]\];/.exec(read("vizscene.js"))[0]}
${/const VIZ_STORM_THEME = \{[\s\S]*?\};/.exec(read("vizscene.js"))[0]}
${/const VIZ_STORM_GROUP = \{[^}]*\};/.exec(read("vizscene.js"))[0]}\n${/const VIZ_STORM_SHOW = \{[^}]*\};/.exec(read("vizscene.js"))[0]}` +   // (Thunderstorm's pictures, and its themes' ones: 2026-12-02)
  "\n;Object.assign(globalThis, { VIZ_PALETTES, VIZ_STYLES, VIZ_NAMES, VIZ_THEMES, VIZ_SCOPE_SHAPES, VizCfg, VizTheme, vizPickTree, vizPickCase, vizPickAbc, vizVaporSplit, vizVaporEntry, vizPickReset, VIZ_DEFAULTS, vizHolyHid, VIZ_STORM_PICS, VIZ_PICK_SUBS, VIZ_THEME_SHAPES, VIZ_MESH_USUAL, VIZ_MESH_HELD, vizPickApply, vizPickTicked, VIZ_SAVED_MAX, vizPool, vizPoolNew });", z, { filename: "viz" });
const C = z.VizCfg.c;
C.christian = true;   // (Christian Visualisers And Themes on: Psalms and the rest in the menu; off: its own part at the end)
const tree = (o) => z.vizPickTree(Object.assign({ on: true, style: "vapor", works: () => true, cfg: C, pinned: z.VizTheme.pinned() }, o || {}));
const at = (t, id) => t.find((x) => x.id === id);
const pv = (k) => (k.pick.val !== undefined ? k.pick.val : k.pick.vals[0]);   // (a row's value: one picked, or a tick box's)
// (a visualiser's rows with its Standard page's in its place: Flow's, Waves' and Thunderstorm's own, 2026-12-03)
// (Select All rows, 2026-12-03, and the line under Standard's, left out)
const noSa = (l) => (l || []).filter((k, i, a) => !/^sa:/.test(k.id || "") && !(k.sep && i > 0 && /^sa:/.test(a[i - 1].id || "")));
const flat = (kids) => [].concat(...noSa(kids).map((k) => (/^sg:/.test(k.id || "") ? noSa(k.kids) : [k])));

// ---- the visualisers and their scenes
{
  const t = tree();
  const vizIds = t.filter((x) => x.pick && x.pick.kind === "viz").map((x) => x.pick.v);
  ok(t[0].id === "v:off" && JSON.stringify(vizIds) === JSON.stringify(z.VIZ_STYLES.map((s) => s[0])), "the cover, then every visualiser in VIZ_STYLES' order (" + vizIds.length + ")");
  ok(at(t, "v:vapor").checked && !at(t, "v:off").checked && t.filter((x) => x.checked).length === 1, "the one showing ticked, only it");
  const subs = { vapor: z.VIZ_VAPOR_SCENES, psalm: z.VIZ_PSALM_SCENES, waves: z.VIZ_NAMES.meshes.map((n, i) => [i, n]), scope: z.VIZ_SCOPE_SHAPES,
    flow: z.VIZ_NAMES.flowUsual.map((i) => [i, z.VIZ_NAMES.shapes[i]]) };
  for (const v of Object.keys(subs)) {
    const it = at(t, "v:" + v), sub = z.VIZ_PICK_SUBS[v], want = (sub.auto ? [sub.auto] : []).concat(z.vizPickAbc(subs[v], ([, n]) => z.vizPickCase(n)));
    const fk = flat(it && it.kids), kids = fk.slice(0, fk.findIndex((k) => k.sep) >= 0 ? fk.findIndex((k) => k.sep) : fk.length);   // (Flow's and Waves' theme shapes after a line)
    const got = kids.map(pv);
    ok(JSON.stringify(got) === JSON.stringify(want.map((w) => w[0])), `${v}: ${sub.auto ? sub.auto[1] + " first, then " : ""}every one of its ${subs[v].length} scenes or shapes, A to Z`);
    ok(kids.filter((k) => k.checked).length === 1 && String(pv(kids.find((k) => k.checked))) === String(C[v][sub.k]) && it.note === kids.find((k) => k.checked).label,
      `${v}: the one set (${C[v][sub.k]}) ticked, and named beside it`);
  }
  ok(!at(t, "v:bars").kids && !at(t, "v:pipes").kids, "ones with no scenes (Bars, Pipes): no level under them");
  C.vapor.scene = "city"; C.flow.shape = 5;
  const t2 = tree();
  ok(at(t2, "v:vapor").kids.find((k) => k.checked).label === "Neon City" && at(t2, "v:vapor").note === "Neon City", "Vaporwave set to Neon City: ticked, said beside Vaporwave");
  ok(pv(flat(at(t2, "v:flow").kids).find((k) => k.checked)) === 5 && at(t2, "v:flow").note === "Spiral", "Flow held to a shape (5): ticked, named Spiral");
  C.vapor.scene = "turns"; C.flow.shape = -1;
  C.shown.psalm = false;
  ok(!at(tree(), "v:psalm"), "a visualiser turned off in Visualisers To Show: not in it");
  C.shown.psalm = true;
  ok(!at(tree({ works: (v) => v !== "waves" }), "v:waves"), "one that can't show here: not in it");
  ok(at(tree({ on: false }), "v:off").checked, "the visualiser off: the cover ticked");
}
// Vaporwave's scenes' looks (2026-12-01, the user's): a level under each scene, every theme's look and its random picks,
// the one held for that scene ticked and named beside the scene, picking one sets the scene and the look
{
  const lookOf = (k) => z.vizVaporSplit(k.pick.vals[0])[1] || "";   // (tick boxes since 2026-12-02: "city|zelda")
  const city = at(at(tree(), "v:vapor").kids, "s:vapor:city"), ids = city && city.kids ? city.kids.map(lookOf) : [];
  ok(ids[0] === "" && ids.indexOf("plain") > 0 && ["zelda", "cnc:soviet", "cnc:allied", "cnc:yuri", "doom", "mario", "rangers", "dbz", "christian", "halo"].every((x) => ids.indexOf(x) >= 0),
    `Neon City: By The Theme, Plain, Clock Town and the three C&C sides among its looks (${ids.join(", ")})`);
  const sea = at(at(tree(), "v:vapor").kids, "s:vapor:sea").kids.map(lookOf), drive = at(at(tree(), "v:vapor").kids, "s:vapor:drive").kids.map(lookOf);
  ok(sea.indexOf("cnc:carrier") >= 0 && sea.indexOf("cnc:dread") >= 0 && drive.indexOf("dbz:green") >= 0 && drive.indexOf("dbz:red") >= 0, "Pastel Sea's two ships, Sunset Drive's two Shenrons");
  { const k = at(at(tree(), "v:vapor").kids, "s:vapor:turns").kids; ok(k && k.length === 1 && k[0].id === "sh:vapor", "Take Turns: no looks under it, only Shuffle"); }
  ok(!city.kids.some((k) => k.checked) && !city.note && city.kids.every((k) => k.box && k.pick.kind === "tick"), "nothing ticked: no look ticked, no name beside Neon City; every look a tick box");
  C.vapor.scene = "city"; C.vapor.lookCity = "cnc:yuri";
  const c2 = at(at(tree(), "v:vapor").kids, "s:vapor:city"), y = c2.kids.find((k) => k.checked);
  ok(y && y.label === "C&C Yuri" && c2.checked && c2.note === "C&C Yuri" && c2.kids.filter((k) => k.checked).length === 1, "Neon City held with C&C Yuri: that look ticked, named beside Neon City");
  C.vapor.scene = "turns"; C.vapor.lookCity = ""; C.vapor.pool = [];
  // two looks of one scene taking turns (2026-12-02, the user's: Clock Town and the Power Rangers' Neon City)
  const cityRow = () => at(at(tree(), "v:vapor").kids, "s:vapor:city"), lookRow = (lv) => cityRow().kids.find((k) => k.id === "l:vapor:city:" + lv);
  z.vizPickApply(C, lookRow("zelda").pick, C);
  ok(C.vapor.scene === "city" && C.vapor.lookCity === "zelda" && !C.vapor.pool.length && cityRow().note === "Clock Town (Zelda)", "Clock Town ticked alone: Neon City held, its look Clock Town");
  z.vizPickApply(C, lookRow("rangers").pick, C);
  ok(C.vapor.scene === "turns" && C.vapor.pool.join() === "city|zelda,city|rangers" && C.vapor.lookCity === "" && lookRow("zelda").checked && lookRow("rangers").checked && cityRow().note === "2 Looks" && at(tree(), "v:vapor").note === "2 Ticked",
    `...and Power Rangers too: both taking turns (${C.vapor.pool.join(", ")}), "2 Looks" beside Neon City`);
  z.vizPickApply(C, at(at(tree(), "v:vapor").kids, "s:vapor:sea").pick, C);
  ok(C.vapor.pool.join() === "city|zelda,city|rangers,sea", "...and Pastel Sea (its own look, By The Theme): three taking turns");
  z.vizPickApply(C, cityRow().pick, C);
  ok(C.vapor.scene === "sea" && !C.vapor.pool.length && !cityRow().checked, "Neon City tapped: both its looks unticked, Pastel Sea left, held");
  C.vapor.scene = "turns"; C.vapor.pool = []; C.vapor.lookCity = ""; C.vapor.lookSea = "";
}
// Vaporwave's scenes read later (viz.js VIZ_LATER): none yet, the visualiser still there with no level under it
{
  const keep = z.VIZ_VAPOR_SCENES;
  vm.runInContext("VIZ_VAPOR_SCENES = undefined;", z);
  const it = at(tree(), "v:vapor");
  ok(it && !it.kids, "Vaporwave's file not read yet: Vaporwave there, its scenes not (yet)");
  z.VIZ_VAPOR_SCENES = keep; vm.runInContext(`VIZ_VAPOR_SCENES = ${scenes("vizvapor.js", "VIZ_VAPOR_SCENES")};`, z);
}

// ---- the themes
{
  const th = at(tree(), "g:theme");
  const all = [].concat(...th.kids.filter((g) => g.kids && /^g:/.test(g.id)).map((g) => g.kids.map((k) => k.pick.val)));
  // (Theme Shapes at its end, 2026-12-11: one for Flow and Waves, the three choices, the one set ticked, and picking one sets it)
  const ts = th.kids[3], C0 = z.VizCfg.c.themeShapes;   // (after Reset To Auto, No Theme and a line; above the groups)
  ok(ts.id === "ts:" && th.kids[4].sep && /^g:/.test(th.kids[5].id) && ts.kids.map((k) => k.pick.val).join() === "only,mixed,off" && ts.kids.filter((k) => k.checked).map((k) => k.pick.val).join() === C0,
    `Theme: Theme Shapes above the themes, its three choices, ${C0} ticked`);
  z.vizPickApply(z.VizCfg.c, ts.kids[2].pick, z.VizCfg.c); const C1 = z.VizCfg.c.themeShapes; z.vizPickApply(z.VizCfg.c, { kind: "themeshapes", val: "zzz" }, z.VizCfg.c);
  ok(C1 === "off" && z.VizCfg.c.themeShapes === "off", `Theme: picking The Usual Shapes sets it, a made-up one doesn't (${C1}, ${z.VizCfg.c.themeShapes})`);
  z.VizCfg.c.themeShapes = C0;
  // (Flow's Control Panel page, 2026-12-11, the user's: the window's rows but the shape, each Any / None / its choices;
  // Open As Window only on this device's own Flow (panel); those settings not again in the page's own rows)
  const fl = (panel) => at(tree({ style: "flow", panel }), "v:flow").kids, cp = at(fl(true), "fp:"), cpRemote = at(fl(false), "fp:");
  const want = "background,bend,palette,light,mood,motion,part,shape2,split";
  ok(cp && cp.kids[0].pick.kind === "panel" && cp.kids.filter((k) => /^fp:/.test(k.id || "")).map((k) => k.id.slice(3)).join() === want && cpRemote && cpRemote.kids[0].id === "fp:background",
    `Flow: a Control Panel page with the window's rows (${cp ? cp.kids.map((k) => k.label).join(", ") : "none"})`);
  const pr = at(cp.kids, "fp:part"), F0 = JSON.stringify(C.flow);
  z.vizPickApply(C, at(pr.kids, "fp:part:none").pick, C); const off = C.flow.particles;
  z.vizPickApply(C, pr.kids.filter((k) => k.pick && typeof k.pick.val === "number" && k.pick.val >= 0)[0].pick, C); const held = [C.flow.particles, C.flow.part];
  ok(off === false && held[0] === true && held[1] >= 0 && at(at(at(tree({ style: "flow" }), "v:flow").kids, "fp:").kids, "fp:part").note !== "Any",
    `Flow: Control Panel's Particles: None turns them off, one picked turns them on and holds it (${off}, ${held})`);
  Object.assign(C.flow, JSON.parse(F0));
  ok(th.kids[0].id === "t:" && th.kids[0].checked, "Theme: Auto first, ticked with none picked");
  ok(all.length === z.VIZ_THEMES.length && z.VIZ_THEMES.every((x) => all.indexOf(x.id) >= 0), `every theme under Theme, once (${all.length})`);
  const grp = (g) => th.kids.find((x) => x.id === "g:" + g).kids.map((k) => k.pick.val);
  ok(grp("days").indexOf("christmas") >= 0 && grp("bands").indexOf("kiss") >= 0 && grp("fun").indexOf("zelda") >= 0, "in their groups: Christmas a holiday, KISS a band, Zelda a game");
  // (Games and Movies apart, 2026-12-03, the user's; Shooting Stars, a song, under Bands)
  ok(["starwars", "marvel", "hp", "fvj", "topgun", "rangers"].every((x) => grp("films").indexOf(x) >= 0) && ["zelda", "mario", "halo", "gta", "cnc", "doom", "sims", "sonic", "pokemon"].every((x) => grp("fun").indexOf(x) >= 0) && grp("bands").indexOf("shootingstars") >= 0 && !grp("fun").some((x) => grp("films").indexOf(x) >= 0),
    `Games (${grp("fun").join(", ")}) and Movies (${grp("films").join(", ")}) apart`);
  ok(grp("anime").slice().sort().join() === "codegeass,dbz,gundam,yugioh" && grp("films").indexOf("dbz") < 0, `Anime: Code Geass, Dragon Ball Z, Gundam, Yu-Gi-Oh! (${grp("anime").join(", ")})`);   // (2026-12-04, the user's)
  ok(grp("books").join() === "fourthwing", `Books: Fourth Wing alone (${grp("books").join(", ")})`);   // (2026-12-03, the user's)
  C.themes.kiss = "off";
  const k = at(at(tree(), "g:theme").kids, "g:bands").kids.find((x) => x.pick.val === "kiss");
  ok(k.off && k.note === "Off", "KISS set Off: greyed, Off");
  C.themes.kiss = "band";
  C.themeHolidays = false;
  ok(at(at(tree(), "g:theme").kids, "g:days").kids.every((x) => x.off), "Holiday Themes off: every holiday greyed");
  C.themeHolidays = true;
}
// ---- a theme picked, then several ticked and mixed (2026-12-01, the user's: tick boxes, a Reset)
{
  const was = { halo: C.themes.halo, doom: C.themes.doom };
  const name = (id) => z.VIZ_THEMES.find((x) => x.id === id).name;
  z.VizTheme.song("Some Band", "", "Some Song", "Some Album");
  z.VizTheme.pin("zelda");
  ok(z.VizTheme.id() === "zelda" && JSON.stringify(z.VizTheme.pinned()) === '["zelda"]' && store["ppe.vizThemePin"] === "zelda", "Zelda ticked: it's on, kept on the device");
  ok(/in the visualiser menu/.test(z.VizTheme.status().lines[0]), "Showing Now says it was picked in the menu");
  let t = tree({ pinned: ["zelda"] }), th = at(t, "g:theme");
  ok(th.note === name("zelda"), "Theme names it beside it");
  const zr = at(th.kids, "g:fun").kids.find((x) => x.pick.val === "zelda");
  ok(!th.kids[0].checked && zr.checked && zr.box && zr.pick.stay, "...its box ticked (a tick box that keeps the menu open), Reset To Auto not");
  ok(th.kids[0].label === "Reset To Auto" && th.kids[0].pick.val === null && th.kids[0].pick.stay, "Reset To Auto first");
  z.VizTheme.song("KISS", "", "Detroit Rock City", "Destroyer");
  z.VizTheme.refresh();
  ok(z.VizTheme.id() === "zelda", "a KISS song playing: Zelda still, as it was ticked");
  // a second and a third ticked: mixed, the first ticked leading, the rest on top
  z.VizTheme.toggle("halo"); z.VizTheme.toggle("doom"); z.VizTheme.refresh();
  ok(JSON.stringify(z.VizTheme.pinned()) === '["zelda","halo","doom"]' && store["ppe.vizThemePin"] === "zelda,halo,doom", "Halo and Doom ticked too: all three held, in the order ticked");
  ok(z.VizTheme.id() === "zelda" && ["halo", "doom"].indexOf((z.VizTheme.also() || {}).id) >= 0, `Zelda leads, the others mixed in (${(z.VizTheme.also() || {}).id})`);
  ok(z.VizTheme.name() === `${name("zelda")} + ${name("halo")} + ${name("doom")}` && /^Mixed: /.test(z.VizTheme.status().lines[1]), `named all three (${z.VizTheme.name()}), Showing Now says they're mixed`);
  t = tree({ pinned: z.VizTheme.pinned() }); th = at(t, "g:theme");
  ok(th.note === "3 Mixed" && at(th.kids, "g:fun").note === "3 Ticked", `three ticked: "3 Mixed" beside Theme (${th.note}), "3 Ticked" beside the group (${at(th.kids, "g:fun").note})`);
  ok(at(th.kids, "g:fun").kids.filter((x) => x.checked).length === 3, "...each one's box ticked");
  z.VizTheme.toggle("zelda"); z.VizTheme.refresh();
  ok(JSON.stringify(z.VizTheme.pinned()) === '["halo","doom"]' && z.VizTheme.id() === "halo" && z.VizTheme.also().id === "doom", "Zelda unticked: Halo leads, Doom mixed in");
  ok(at(at(tree({ pinned: z.VizTheme.pinned() }), "g:theme").kids, "g:fun").note === "2 Ticked" && at(tree({ pinned: z.VizTheme.pinned() }), "g:theme").note === `${name("halo")} + ${name("doom")}`, "two: both named beside Theme");
  C.themes.halo = "off"; z.VizTheme.refresh();
  ok(JSON.stringify(z.VizTheme.pinned()) === '["doom"]' && z.VizTheme.id() === "doom", "Halo then set Off: Doom alone");
  C.themes.doom = "off"; z.VizTheme.refresh();
  ok(JSON.stringify(z.VizTheme.pinned()) === "[]" && z.VizTheme.id() === "kiss", "both set Off: none held, KISS's song has KISS again");
  C.themes.halo = was.halo; C.themes.doom = was.doom;
  z.VizTheme.pin(null); z.VizTheme.refresh();
  ok(JSON.stringify(z.VizTheme.pinned()) === "[]" && !("ppe.vizThemePin" in store) && z.VizTheme.id() === "kiss", "Reset To Auto: by the song again, nothing kept");
  ok(at(tree({ pinned: [] }), "g:theme").kids[0].checked, "...Reset To Auto ticked");
  // on Auto: the ones it has on now ticked and named (the user's, 2026-12-01); ticking another holds them with it
  const kn = name("kiss"), ta = at(tree({ pinned: [], auto: z.VizTheme.onNow() }), "g:theme"), kissRow = at(ta.kids, "g:bands").kids.find((x) => x.pick.val === "kiss");
  const was0 = z.VizTheme.onNow();
  ok(was0[0] === "kiss" && kissRow.checked && ta.note.indexOf(`Auto: ${kn}`) === 0 && at(ta.kids, "g:bands").note === kn && ta.kids[0].checked,
    `Auto with a KISS song: KISS ticked (and any holiday in season with it), "Auto: ${kn}" beside Theme (${ta.note}), Reset To Auto ticked too`);
  ok(at(tree({ pinned: [], auto: [] }), "g:theme").note === "Auto: None", "Auto with nothing on: \"Auto: None\"");
  z.VizTheme.toggle("halo"); z.VizTheme.refresh();
  ok(JSON.stringify(z.VizTheme.pinned()) === JSON.stringify(was0.concat(["halo"])) && JSON.stringify(z.VizTheme.onNow()) === "[]", `Halo ticked on Auto: what Auto had on (${was0}) and Halo held, mixed`);
  z.VizTheme.pin(null); z.VizTheme.refresh();
  // Auto's turned off from the menu (the user's, 2026-12-01): unticking the last one, Auto's too, holds No Theme
  const tr = () => at(tree({ pinned: z.VizTheme.pinned(), none: z.VizTheme.none(), auto: z.VizTheme.onNow() }), "g:theme");
  const offOne = () => { const l = z.VizTheme.onNow().slice(); l.forEach((id) => z.VizTheme.toggle(id)); return l; };
  const gone = offOne(); z.VizTheme.refresh();
  ok(z.VizTheme.none() && z.VizTheme.id() === null && JSON.stringify(z.VizTheme.onNow()) === "[]" && store["ppe.vizThemePin"] === "none",
    `Auto's ones (${gone}) unticked: no theme at all, kept on the device, though a KISS song is playing`);
  let tn = tr();
  ok(tn.note === "No Theme" && tn.kids[1].label === "No Theme" && tn.kids[1].checked && !tn.kids[0].checked && !at(tn.kids, "g:bands").kids.some((x) => x.checked),
    `"No Theme" beside Theme (${tn.note}) and ticked, Reset To Auto and every theme not`);
  ok(/^No Theme: turned off in the visualiser menu/.test(z.VizTheme.status().lines[0]) && z.VizTheme.name() === null, "Showing Now says it was turned off in the menu");
  z.VizTheme.toggle("halo"); z.VizTheme.refresh();
  ok(JSON.stringify(z.VizTheme.pinned()) === '["halo"]' && !z.VizTheme.none() && z.VizTheme.id() === "halo", "Halo ticked from No Theme: Halo alone (not Auto's with it)");
  z.VizTheme.toggle("halo"); z.VizTheme.refresh();
  ok(z.VizTheme.none() && z.VizTheme.id() === null, "Halo unticked again: No Theme, not back to Auto");
  z.VizTheme.pin(null); z.VizTheme.refresh();
  tn = tr();
  ok(tn.kids[1].pick.val === "none" && tn.kids[1].pick.stay && !tn.kids[1].checked, "No Theme second, a pick that keeps the menu open");
  z.VizTheme.toggle("none"); z.VizTheme.refresh();
  ok(z.VizTheme.none() && z.VizTheme.id() === null, "No Theme picked on Auto: none straight away");
  z.VizTheme.pin(null); z.VizTheme.refresh();
  ok(!z.VizTheme.none() && !("ppe.vizThemePin" in store) && z.VizTheme.id() === "kiss", "Reset To Auto: KISS again");
}
ok(z.vizPickCase("Mirrored scope") === "Mirrored Scope" && z.vizPickCase("Lissajous (X–Y)") === "Lissajous (X–Y)" && z.vizPickCase("Star eye (KISS)") === "Star Eye (KISS)" &&
  z.vizPickCase("Peach's castle of the sun") === "Peach's Castle of the Sun", "names in Title Case");

// ---- Flow's usual shapes: the list in vizset.js, against Flow's own
{
  const gl = new Proxy({ getShaderParameter: () => true, getProgramParameter: () => true, isContextLost: () => false, getExtension: () => null },
    { get: (o, k) => (k in o ? o[k] : typeof k === "string" && /^[A-Z_0-9]+$/.test(k) ? k : () => ({})) });
  const c2d = () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === "measureText" ? () => ({ width: 10 }) : k === "getImageData" || k === "createImageData" ? () => ({ data: new Uint8ClampedArray(4) })
    : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const f = { console, Math, JSON, Date, Array, Object, Map, Set, WeakMap, Promise, Symbol, Number, String, Boolean, Error, RegExp, Proxy, Infinity, NaN, isFinite, parseFloat, parseInt,
    Float32Array, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Uint8ClampedArray,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, performance: { now: () => 0 }, navigator: { userAgent: "node" },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {}, devicePixelRatio: 1, innerWidth: 800, innerHeight: 600,
    document: { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => c2d() }), getElementById: () => null, querySelector: () => null, body: { appendChild() {} }, addEventListener() {} },
    VizTheme: { now: () => null, also: () => null, uses: () => true, palNow: null, gun() {} } };
  f.window = f; f.globalThis = f;
  vm.createContext(f);
  const hook = "  return { draw, title, art,";
  let src = read("vizflow.js");
  if (src.split(hook).length !== 2) throw new Error("vizflow.js: its closing return isn't the shape this check hooks");
  src = src.replace(hook, "  globalThis.__usual = SHAPES.map((_, i) => i).filter((i) => !solo(i)); globalThis.__themes = THEME_SHAPES;\n" + hook);
  vm.runInContext(read("vizset.js") + "\n;" + read("vizshapes.js") + "\n;" + src + "\n;globalThis.__names = VIZ_NAMES;", f, { filename: "flow" });
  vm.runInContext("VizFlow", f)({ width: 800, height: 600, style: {}, getContext: (k) => (k === "2d" ? c2d() : gl), addEventListener() {}, removeEventListener() {}, getBoundingClientRect: () => ({ width: 800, height: 600, left: 0, top: 0 }) });
  const own = Array.from(f.__usual), list = f.__names.flowUsual;
  ok(JSON.stringify(own) === JSON.stringify(list), `Flow's usual shapes in vizset.js (${list.length}) are Flow's own (${own.length}: ${own.join(", ")})`);
  ok(list.every((i) => typeof f.__names.shapes[i] === "string"), "...and each has its name");
  // the theme shapes the menu lists (vizset.js VIZ_THEME_SHAPES, 2026-12-01): Flow's own, theme by theme
  const T = vm.runInContext("VIZ_THEME_SHAPES", f);
  ok(JSON.stringify(f.__themes) === JSON.stringify(T.flow), "the menu's theme shapes for Flow are Flow's own (THEME_SHAPES)");
  ok(Object.keys(T.flow).every((id) => T.flow[id].every((i) => typeof f.__names.shapes[i] === "string")), "...and each has its name");
  // and Waves': its own THEME_MESH, its usual ones (VIZ_MESH_USUAL), and every theme one named
  const w = Object.assign({}, f);
  w.window = w; w.globalThis = w; vm.createContext(w);
  const wh = "  const rnd = (a, b) => a + Math.random() * (b - a);\n  let shapeA";
  let ws = read("vizmesh.js");
  if (ws.split(wh).length !== 2) throw new Error("vizmesh.js: the line after THEME_MESH isn't the shape this check hooks");
  ws = ws.replace(wh, "  globalThis.__themes = THEME_MESH; globalThis.__usual = USUAL; globalThis.__n = SHAPES.length;\n" + wh);
  vm.runInContext(read("vizset.js") + "\n;" + read("vizshapes.js") + "\n;" + ws, w, { filename: "waves" });
  vm.runInContext("VizMesh", w)({ width: 800, height: 600, style: {}, getContext: (k) => (k === "2d" ? c2d() : gl), addEventListener() {}, removeEventListener() {}, getBoundingClientRect: () => ({ width: 800, height: 600, left: 0, top: 0 }) });
  const WT = vm.runInContext("VIZ_THEME_SHAPES.waves", w), WU = vm.runInContext("VIZ_MESH_USUAL", w), WN = vm.runInContext("VIZ_NAMES.waveShapes", w), H = vm.runInContext("VIZ_MESH_HELD", w);
  ok(JSON.stringify(w.__themes) === JSON.stringify(WT), "the menu's theme shapes for Waves are Waves' own (THEME_MESH)");
  ok(JSON.stringify(Array.from(w.__usual)) === JSON.stringify(WU), "...its usual ones where vizset.js says (VIZ_MESH_USUAL)");
  const unnamed = [].concat(...Object.values(WT)).filter((i) => WU.indexOf(i) < 0 && !(typeof WN[i] === "string" && WN[i]));
  ok(!unnamed.length, `...every theme one named (VIZ_NAMES.waveShapes)${unnamed.length ? ": not " + unnamed.join(", ") : ""}`);
  ok(WN.length === w.__n, `...a name for each of its ${w.__n} shapes, in order (${WN.length})`);
  ok(w.__n < H, `...all ${w.__n} of them under VIZ_MESH_HELD (${H}), so a held one's number can't be a usual one's`);
}

// ---- Flow's and Waves' theme shapes in the menu (2026-12-01, the user's): after a line, Holidays, Games and Films, Bands,
// each theme its own page; one picked ticked there and named beside the visualiser
{
  const groups = (v) => at(tree({ style: v, on: true }), "v:" + v).kids.filter((k) => /^tg:/.test(k.id || ""));
  for (const v of ["flow", "waves"]) {
    const g = groups(v);
    ok(JSON.stringify(g.map((x) => x.label).filter((l) => l !== "Real World Locations")) === JSON.stringify(["Anime", "Bands", "Games", "Holidays", "Movies"].concat(g.some((x) => x.label === "Religion") ? ["Religion"] : [])), `${v}: its theme shapes under Anime (Dragon Ball Z's, 2026-12-04), Bands, Games, Holidays, Movies (and Religion), A to Z (${g.map((x) => x.label).join(", ")})`);
    const kiss = g.find((x) => x.label === "Bands").kids.find((x) => x.id === `ts:${v}:kiss`);
    ok(kiss && kiss.kids.length === z.VIZ_THEME_SHAPES[v].kiss.length && kiss.kids.every((r) => r.box && r.pick && r.pick.kind === "tick" && r.pick.k === "shape"), `${v}: KISS's page, every one of its shapes a tick box`);
    ok(kiss.kids.every((r) => !/\(KISS\)/.test(r.label)), `${v}: ...named without "(KISS)" (${kiss.kids.map((r) => r.label).join(", ")})`);
    const one = kiss.kids[1];
    C[v].shape = pv(one);
    const it = at(tree({ style: v, on: true }), "v:" + v), k2 = groups(v).find((x) => x.label === "Bands").kids.find((x) => x.id === `ts:${v}:kiss`);
    ok(k2.kids[1].checked && k2.some && !k2.checked && k2.note === one.label && it.note === `KISS: ${one.label}`, `${v}: one held (${pv(one)}): ticked, KISS part-ticked and naming it (${k2.note}), and beside ${v} (${it.note})`);
    C[v].shape = -1;
  }
  ok(z.VIZ_THEME_SHAPES.waves.kiss.every((i) => z.VIZ_MESH_USUAL.indexOf(i) >= 0 || groups("waves").find((x) => x.label === "Bands").kids.find((x) => x.id === "ts:waves:kiss").kids.some((r) => pv(r) === z.VIZ_MESH_HELD + i)),
    "waves: a theme one held as VIZ_MESH_HELD + its place");
  C.christian = false;
  ok(!groups("flow").flatMap((x) => x.kids).some((x) => /christian/.test(x.id)), "Christian Visualisers And Themes off: no Christian page");
  ok(!groups("flow").some((x) => x.label === "Religion"), "...and no Religion group");
  // (2026-12-03, the user's: the standard ones in a Standard page; Australia Day's as "Australia", out of Holidays)
  for (const v of ["flow", "waves", "storm"]) {
    const kids = at(tree({ style: v, on: true }), "v:" + v).kids, std = kids.find((k) => k.id === "sg:" + v), si = kids.indexOf(std);
    const places = kids.find((k) => k.id === `tg:${v}:places`), aus = places && places.kids.find((k) => k.id === `ts:${v}:australia`), days = kids.find((k) => k.id === `tg:${v}:days`);
    ok(std && std.label === "Standard" && kids.slice(0, si).every((k) => k.auto || /^sa:/.test(k.id)) && kids[si + 1].sep && noSa(std.kids).length === z.VIZ_PICK_SUBS[v].list().length && !kids.some((k) => /^s:/.test(k.id || "") && !k.auto),
      `${v}: its standard ones in Standard (${std && std.kids.length}), after its first row, none left out in the list`);
    ok((v === "waves" ? !places : places.label === "Real World Locations" && aus && aus.label === "Australia") && !days.kids.some((k) => /australia/.test(k.id)) && kids.filter((k) => /^t[sg]:/.test(k.id || "")).map((k) => k.label).join() === z.vizPickAbc(kids.filter((k) => /^t[sg]:/.test(k.id || "")).map((k) => k.label), String).join(),
      `${v}: Australia under Real World Locations, not in Holidays, the groups A to Z (${kids.filter((k) => /^t[sg]:/.test(k.id || "")).map((k) => k.label).join(", ")})`);
  }
  {
    // (Religion, 2026-12-02, the user's: the Christian theme there, not under Games and Films; none with it off)
    const th = (on) => { C.christian = on; const t = at(tree(), "g:theme"); C.christian = true; return t.kids.filter((k) => /^g:/.test(k.id || "")); };
    const g = th(true), rel = g.find((x) => x.label === "Religion"), fun = g.find((x) => x.label === "Games");
    ok(g.map((x) => x.label).join() === "Anime,Bands,Books,Games,Holidays,Movies,Religion" && rel && rel.kids.map((k) => k.id).join() === "t:christian" && !fun.kids.some((k) => k.id === "t:christian"),
      `Theme: the Christian theme under Religion, not Games (${g.map((x) => x.label).join(", ")})`);
    ok(!th(false).some((x) => x.label === "Religion"), "Theme: no Religion group with Christian Visualisers And Themes off");
  }
  C.christian = true;
}

// ---- each visualiser's drop-downs from Settings › Visualisers (2026-12-10), read off the Settings page's HTML. The
// sandbox has no DOM, so a stand-in <template> that reads the selects out of the HTML with regular expressions and counts
// each time it's handed a page (audit 11 Dec: it was 13 times a tree, every 2 s while Now Playing was open)
let parses = 0;
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const fakeDoc = { createElement: (tag) => {
  if (tag !== "template") throw new Error("the menu asked for a " + tag);
  let sels = [];
  const t = { content: { querySelectorAll: (q) => {
    const pre = /^select\[data-k(?:\^="([^"]*)")?\]$/.exec(q);
    if (!pre) throw new Error("not asked this way: " + q);
    return sels.filter((s) => !pre[1] || s.dataset.k.indexOf(pre[1]) === 0);
  } } };
  Object.defineProperty(t, "innerHTML", { set(h) {
    parses++;
    sels = [];
    for (const m of h.matchAll(/<select data-k="([^"]+)">([\s\S]*?)<\/select>/g)) {
      const row = h.lastIndexOf('class="set-row"', m.index), b = row < 0 ? null : /<b>([\s\S]*?)<\/b>/.exec(h.slice(row, m.index));
      const options = [...m[2].matchAll(/<option value="([^"]*)">([\s\S]*?)<\/option>/g)].map((o) => ({ value: unesc(o[1]), textContent: unesc(o[2]) }));
      sels.push({ dataset: { k: m[1] }, options, closest: () => (b ? { querySelector: () => ({ textContent: unesc(b[1]) }) } : null) });
    }
  } });
  return t;
} };
if (typeof z.esc !== "function") z.esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
{
  z.document = fakeDoc;
  const T = (v) => at(tree({ style: v, on: true }), "v:" + v);
  const setRows = (v) => (T(v).kids || []).filter((k) => /^o:/.test(k.id || ""));
  const fl = setRows("flow"), mood = fl.find((k) => k.id === "o:flow:mood"), flash = fl.find((k) => k.id === "o:flow:flash"), mix = fl.find((k) => k.id === "o:flow:mixEvery");
  // (Mood's on Flow's Control Panel page since 2026-12-11, not in its own rows again: none of that page's are)
  const fmood = at(at(T("flow").kids, "fp:").kids, "fp:mood"), twice = fl.filter((k) => /^o:flow:(shape2|motion|split|palette|bend|part|light|background|mood)$/.test(k.id));
  ok(!mood && !twice.length && fmood && fmood.kids.filter((k) => k.pick).map((k) => k.pick.val).join() === "any,calm,fractal,club,infernal,intense,kaleido,space,voltage" && fmood.note === "Any",
    `flow: Mood's choices on the Control Panel page, the one set ticked, not in the page's own rows (${fmood && fmood.kids.map((k) => k.label).join(", ")}; twice: ${twice.map((k) => k.label).join(", ")})`);
  ok(flash && flash.label === "Flash On The Beat" && mix && mix.kids.every((k) => typeof k.pick.val === "number") && mix.kids.map((k) => k.pick.val).join() === "2,1,0.5",
    "flow: Flash On The Beat there; How Often Two Motions' values numbers, as the setting's");
  ok(!fl.some((k) => /^o:flow:(shape|palette)$/.test(k.id)), "flow: its Shape and Palette not again among them (rows of their own)");
  // (Waves' Colour Scheme and Lines on its Control Panel page since 2026-12-11, not among its own rows again)
  const wv = setRows("waves"), wp = at(T("waves").kids, "fp:"), cs = wp && at(wp.kids, "fp:mood");
  ok(cs && cs.kids[0].pick.val === -1 && cs.kids.filter((k) => k.pick).length === 1 + z.VIZ_NAMES.moods.filter((n) => n != null).length && at(wp.kids, "fp:lines")
    && !wv.some((k) => /^o:waves:(mood|lines|scene|style|palette|hue)$/.test(k.id)) && !wv.some((k) => k.id === "o:waves:lightBg"),
    "waves: Colour Scheme (Any, then every one) and Lines on its Control Panel page, not twice; a switch (Light Backgrounds) not");
  z.vizPickApply(C, fmood.kids.find((k) => k.pick && k.pick.val === "calm").pick, C);
  ok(C.flow.mood === "calm" && at(at(T("flow").kids, "fp:").kids, "fp:mood").note === "Calm", "flow: Calm picked from the menu: set, and said beside Mood");
  C.flow.mood = "any";
  // a minute with Now Playing open: the tree built again every 2 s (viz.js sync), each visualiser in turn showing
  parses = 0;
  const before = z.vizPickTree({ on: true, style: "waves", works: () => true, cfg: C, pinned: [] });
  for (let i = 0; i < 30; i++) {
    clock.ms += 2000;
    z.vizPickTree({ on: true, style: z.VIZ_STYLES[i % z.VIZ_STYLES.length][0], works: () => true, cfg: C, pinned: [] });
  }
  const after = z.vizPickTree({ on: true, style: "waves", works: () => true, cfg: C, pinned: [] });
  ok(parses === 0, `a minute with Now Playing open (31 trees): the Settings page parsed ${parses} times more (was about 13 a tree, 390 a minute)`);
  ok(JSON.stringify(before, (k, v) => (k === "pick" ? undefined : v)) === JSON.stringify(after, (k, v) => (k === "pick" ? undefined : v)) && at(after, "v:waves").kids.some((k) => k.id === "o:waves:speed" || k.id === "o:waves:thick"),
    "...and the menu the same for it");
  ok(vm.runInContext("vizPickSetParses", z) === 1, `the page parsed once since it opened (${vm.runInContext("vizPickSetParses", z)})`);
  delete z.document;
}

// ---- ticking (2026-12-02, the user's): shapes, pictures and scenes are tick boxes; one ticked is held, two or more take
// turns (pool), none goes back to the first row; a theme's row ticks all its own; Saved Lists keeps a ticked list by name
{
  const T = (v, o) => at(tree(Object.assign({ style: v, on: true }, o || {})), "v:" + v);
  const row = (v, id) => { const f = (l) => { for (const x of l || []) { if (x.id === id) return x; const y = f(x.kids); if (y) return y; } return null; }; return f(T(v).kids); };
  const pick = (v, id) => { const r = row(v, id); if (!r) throw new Error("no row " + id); z.vizPickApply(C, r.pick, C); return r; };
  const reset = () => { for (const v of ["flow", "waves", "storm", "vapor", "psalm"]) { C[v].pool = []; C[v].saved = {}; } C.flow.shape = -1; C.waves.shape = -1; C.storm.pic = "theme"; C.vapor.scene = "turns"; C.psalm.scene = "turns"; };
  reset();
  for (const v of ["flow", "waves", "storm", "vapor", "psalm"]) {
    const sub = z.VIZ_PICK_SUBS[v], kids = flat(T(v).kids), autos = kids.filter((k) => k.auto), boxes = kids.filter((k) => k.box && k.pick && k.pick.kind === "tick" && !/^t[sg]:/.test(k.id));
    ok(autos.length && autos.every((k) => !k.box && k.pick.kind === "scene") && boxes.length === sub.list().length, `${v}: its first row${autos.length > 1 ? "s" : ""} picked, then ${boxes.length} tick boxes`);
    const a = boxes[0], b = boxes[1], first = String(sub.auto[0][0] !== undefined && Array.isArray(sub.auto[0]) ? sub.auto[0][0] : sub.auto[0]);
    pick(v, a.id);
    ok(String(C[v][sub.k]) === String(pv(a)) && !C[v].pool.length && row(v, a.id).checked && !row(v, b.id).checked, `${v}: one ticked (${pv(a)}): held, as picking it was`);
    pick(v, b.id);
    ok(String(C[v][sub.k]) === String(sub.turns) && C[v].pool.length === 2 && row(v, a.id).checked && row(v, b.id).checked && T(v).note === "2 Ticked",
      `${v}: a second ticked: taking turns with the two (${JSON.stringify(C[v].pool)}), "2 Ticked" beside it`);
    pick(v, a.id);
    ok(String(C[v][sub.k]) === String(pv(b)) && !C[v].pool.length, `${v}: one unticked again: the other held`);
    pick(v, b.id);
    ok(String(C[v][sub.k]) === first && !C[v].pool.length && kids.find((k) => k.auto).id === T(v).kids.find((k) => k.checked).id, `${v}: the last unticked: back to its first row (${first})`);
    reset();
  }
  // a visualiser's name tapped (2026-12-02: the tick boxes' change had it do nothing): it's a pick, nothing changed, and
  // viz.js puts that one up (here, and on another device the menu drives)
  for (const v of ["flow", "storm", "vapor", "bars"]) {
    const it = at(tree(), "v:" + v), before = JSON.stringify(C);
    ok(it && it.pick && it.pick.kind === "viz" && z.vizPickApply(C, it.pick, C) === true && JSON.stringify(C) === before, `${v}: its name tapped puts it up, its settings as they were`);
  }
  {
    const src = read("viz.js"), ch = /choose: \(p\) => \{([\s\S]*?)\n    \},/.exec(src);
    ok(ch && /p\.kind === "viz"\) return show\(p\.v\)/.test(ch[1]), "viz.js: a visualiser's name picked shows it");
  }
  {
    // Picture Quality (2026-12-19, the user's): this device's, or the driven one's when it says; not in older ones
    const src = read("viz.js"), q = (o) => tree(o).find((i) => i.id === "g:quality");
    ok(!q() && !q({ where: "TV", quality: "" }), "Picture Quality: not listed for a player that doesn't say what its is");
    const r = q({ quality: "saver" });
    ok(r && r.label === "Picture Quality" && r.note === "Battery Saver" && r.kids.map((k) => k.label).join() === "Auto,Battery Saver,Balanced,Sharpest" &&
      r.kids.filter((k) => k.checked).map((k) => k.pick.val).join() === "saver" && r.kids.every((k) => k.pick.kind === "quality" && k.pick.stay), "Picture Quality: its four choices, the one set ticked and named");
    ok(/p\.kind === "quality"\) return VizQual\.set\(p\.val\)/.test(src) && /p\.kind === "quality"\) return remTell\(\{ quality: p\.val/.test(src) && /typeof a\.quality === "string"\) VizQual\.set\(a\.quality\)/.test(src) &&
      /typeof arg\.quality === "string"\) \{ VizQual\.set\(arg\.quality\)/.test(read("tvviz.js")), "Picture Quality: set here, or sent to the TV or browser the menu drives");
    ok(/else \{ VizQual\.set\("auto"\); VizTheme\.pin\(null\);/.test(src), "Picture Quality: Reset All puts it back to Auto");
  }
  {
    // Reset All (2026-12-02, the user's): the last row of the menu's top level, asked first in viz.js, here and on another device
    const t = tree(), last = t[t.length - 1], src = read("viz.js");
    ok(last.id === "r:all" && last.label === "Reset All" && last.pick.kind === "resetall" && !last.pick.stay && t[t.length - 2].sep, "Reset All: the menu's last row, after a line");
    ok(/p\.kind === "resetall"\) return resetAsk\(false\)/.test(src) && /p\.kind === "resetall"\) return resetAsk\(true\)/.test(src) && /function resetAsk\(rem\) \{[\s\S]*?dialog\("Reset All"[\s\S]*?vizPickReset\(VizCfg\.c\)/.test(src),
      "viz.js: Reset All asks, then vizPickReset (here, and on a device the menu drives)");
    // only what the menu sets (the user's, 2026-12-02): picks, ticks, looks and colours back; the rest kept
    // (audit 11 Dec, the owner's call: the menu sets each one's drop-downs too since 10 Dec, so they go back as well;
    // the switches and sliders, only in Settings, stay)
    const D = z.VIZ_DEFAULTS, keep = JSON.stringify;
    z.document = fakeDoc;
    C.flow.shape = 5; C.flow.pool = [1, 2]; C.waves.shape = 3; C.storm.pic = "night"; C.storm.pool = ["night", "bliss"]; C.vapor.scene = "city"; C.vapor.lookCity = "zelda";
    C.psalm.scene = "rose"; C.scope.shape = "circle"; C.bars.colour = "red"; C.flow.palette = 3; C.waves.palette = "ice"; C.pipes.colour = "any";
    C.flow.saved = { Mine: [1, 2] };
    const was = { every: C.every, shown: keep(C.shown), frame: keep(C.storm.frame), speed: C.vapor.speed };
    C.bars.effect = "wave"; C.storm.fit = "fill"; C.vapor.windows = "bars"; C.flow.motion = 4; C.flow.mood = "calm"; C.flow.flash = "strong"; C.flow.mixEvery = 0.5;
    C.waves.mood = 3; C.waves.lines = "dots"; C.waves.scene = 7; C.waves.style = "fire"; C.maze.size = 16; C.storm.turnFor = 60;
    C.flow.particles = false; C.storm.lightning = false; C.waves.lightBg = true; C.flow.speed = 2; C.vapor.speed = 2.5; was.speed = 2.5;
    // (audit 18 Dec: what the menu's Control Panel pages and Theme Shapes set, by the menu's own picks)
    const pickOf = (t, ids) => ids.reduce((l, id) => { const it = (l.kids || l).find((x) => x.id === id); if (!it) throw new Error("no menu row " + id); return it; }, t).pick;
    {
      const t = tree({ style: "flow" });
      z.vizPickApply(C, pickOf(t, ["v:flow", "fp:", "fp:shape2", "fp:shape2:none"]), C);
      z.vizPickApply(C, pickOf(t, ["v:flow", "fp:", "fp:split", "fp:split:none"]), C);
      z.vizPickApply(C, pickOf(t, ["v:flow", "fp:", "fp:bend", "fp:bend:none"]), C);
      z.vizPickApply(C, pickOf(t, ["v:flow", "fp:", "fp:light", "fp:light:1"]), C);
      z.vizPickApply(C, pickOf(t, ["v:waves", "fp:", "fp:style", "fp:style:none"]), C);
      z.vizPickApply(C, pickOf(t, ["g:theme", "ts:", "ts:off"]), C);
    }
    ok(C.flow.second === false && C.flow.mixes === false && C.flow.colourBends === false && C.flow.light === 1 && C.waves.style === "off" && C.themeShapes === "off",
      "the menu's Control Panel pages turn switches off (None) and hold a part, and its Theme page sets Theme Shapes");
    z.vizPickReset(C);
    delete z.document;
    ok(C.bars.effect === D.bars.effect && C.storm.fit === D.storm.fit && C.vapor.windows === D.vapor.windows && C.flow.motion === D.flow.motion && C.flow.mood === D.flow.mood &&
      C.flow.flash === D.flow.flash && C.flow.mixEvery === D.flow.mixEvery && C.waves.mood === D.waves.mood && C.waves.lines === D.waves.lines && C.waves.scene === D.waves.scene &&
      C.waves.style === D.waves.style && C.maze.size === D.maze.size && C.storm.turnFor === D.storm.turnFor,
      "Reset All: every drop-down the menu lists back to its default too (Effect, Picture Fit, Windows, Motion, Mood, Flash, Colour Scheme, Lines, Scene, Style, Maze Size...)");
    ok(C.storm.lightning === false && C.waves.lightBg === true && C.flow.speed === 2,
      "Reset All: the switches and sliders that are only in Settings left as they were");
    // (audit 18 Dec: it left the Control Panel pages' None switches and Theme Shapes as set, and this check said it should)
    ok(C.flow.particles === D.flow.particles && C.flow.second === D.flow.second && C.flow.mixes === D.flow.mixes && C.flow.colourBends === D.flow.colourBends &&
      C.flow.lights === D.flow.lights && C.flow.light === D.flow.light && C.flow.shape2 === D.flow.shape2 && C.waves.style === D.waves.style && C.themeShapes === D.themeShapes,
      `Reset All: the Control Panel pages' switches (None) and held parts and Theme Shapes back to their defaults (particles ${C.flow.particles}, second ${C.flow.second}, Theme Shapes ${C.themeShapes})`);
    C.flow.particles = true; C.storm.lightning = true; C.waves.lightBg = false; C.flow.speed = 1;
    ok(C.flow.shape === D.flow.shape && !C.flow.pool.length && C.waves.shape === D.waves.shape && C.storm.pic === D.storm.pic && !C.storm.pool.length &&
      C.vapor.scene === D.vapor.scene && C.vapor.lookCity === D.vapor.lookCity && C.psalm.scene === D.psalm.scene && C.scope.shape === D.scope.shape,
      "Reset All: every shape, scene and picture back to its first row, the ticks and Vaporwave's looks let go");
    ok(C.bars.colour === D.bars.colour && C.flow.palette === D.flow.palette && C.waves.palette === D.waves.palette && C.pipes.colour === D.pipes.colour,
      `Reset All: the colours back to By The Theme (${C.bars.colour}, ${C.flow.palette}, ${C.waves.palette}, ${C.pipes.colour})`);
    ok(keep(C.flow.saved) === keep({ Mine: [1, 2] }) && C.every === was.every && keep(C.shown) === was.shown && keep(C.storm.frame) === was.frame && C.vapor.speed === was.speed,
      "Reset All: Saved Lists, the framings and the general settings (Change Every, Visualisers To Show) left as they were");
    C.vapor.speed = D.vapor.speed;
    ok(/vizPickReset\(VizCfg\.c\)/.test(src) && !/VizCfg\.reset\(/.test(src.slice(src.indexOf("function resetAsk"), src.indexOf("function listAsk"))),
      "viz.js: Reset All uses vizPickReset, not VizCfg.reset");
    reset();
  }
  // Select All (2026-12-03, the user's): the whole list ticked, taking turns with all; tapped again, none (the first row);
  // Standard's own just its own
  for (const v of ["flow", "waves", "storm", "vapor", "psalm"]) {
    const sa = row(v, "sa:" + v), sub = z.VIZ_PICK_SUBS[v];
    ok(sa && sa.label === "Select All" && sa.box && !sa.checked && T(v).kids.findIndex((k) => k.id === "sa:" + v) === T(v).kids.filter((k) => k.auto).length, `${v}: Select All after its first row${sub.auto.length > 1 && Array.isArray(sub.auto[0]) ? "s" : ""} (${sa && sa.pick.vals.length})`);
    pick(v, "sa:" + v);
    // (the cap a ticked list keeps: 500 since 2026-12-12, when Flow went to 386 shapes; 1000 since 2026-12-22, past 500)
    ok(C[v].pool.length === sa.pick.vals.length && C[v].pool.length <= 1000 && row(v, "sa:" + v).checked && row(v, "sa:" + v).note === "All Ticked", `${v}: Select All tapped: all ${C[v].pool.length} ticked, taking turns`);
    pick(v, "sa:" + v);
    ok(!C[v].pool.length && !row(v, "sa:" + v).checked, `${v}: tapped again: none, back to its first row`);
    reset();
  }
  for (const v of ["flow", "storm"]) {
    const sa = row(v, `sa:sg:${v}`), std = row(v, "sg:" + v);
    ok(sa && sa.pick.vals.length === std.kids.filter((k) => /^s:/.test(k.id)).length, `${v}: Standard's Select All: its ${sa && sa.pick.vals.length} own`);
    pick(v, `sa:sg:${v}`);
    ok(C[v].pool.length === sa.pick.vals.length && row(v, `sa:sg:${v}`).checked && !row(v, "sa:" + v).checked, `${v}: ...ticked: just them, the whole list's Select All not`);
    reset();
  }
  // a theme's row: all its own ticked or unticked, with its arrow's page; part-ticked when some are
  for (const v of ["flow", "waves", "storm"]) {
    const id = v === "storm" ? "ts:storm:zelda" : `ts:${v}:kiss`, th = row(v, id);
    ok(th && th.box && th.kids && th.pick.kind === "tick" && th.pick.vals.length === th.kids.length && th.pick.on, `${v}: ${th && th.label}'s row ticks all ${th && th.kids.length} of its own, its page has each`);
    pick(v, id);
    const t2 = row(v, id);
    ok(t2.checked && !t2.some && t2.kids.every((k) => k.checked) && C[v].pool.length === t2.kids.length && T(v).note === `${t2.kids.length} Ticked` && t2.note === "All",
      `${v}: ${t2.label} ticked: all ${t2.kids.length} taking turns, "All" beside it`);
    pick(v, t2.kids[0].id);
    const t3 = row(v, id);
    ok(t3.some && !t3.checked && C[v].pool.length === t2.kids.length - 1, `${v}: one of them unticked: ${t3.label} part-ticked (${t3.note})`);
    pick(v, id);
    ok(row(v, id).checked && C[v].pool.length === t2.kids.length, `${v}: ${t3.label} tapped again: all of them again`);
    pick(v, id);
    ok(!row(v, id).checked && !row(v, id).some && !C[v].pool.length, `${v}: and again: none, back to its first row`);
    reset();
  }
  {
    // (2026-12-05, the user's: Akira, no theme, in Anime all the same, among its themes, not in Standard; each such
    // picture in a page named for its show: Death Note's three under Death Note, Akira under Akira, Blade Runner's)
    const an = row("storm", "tg:storm:anime"), std = flat(T("storm").kids).map((x) => x.id);
    const pg = (gr, id) => { const r = row("storm", gr); return r && r.kids.find((x) => x.id === id); };
    const ids = (p) => (p ? noSa(p.kids).map((x) => x.id).sort().join() : "");
    const dn = pg("tg:storm:anime", "ts:storm:-deathnote"), ak = pg("tg:storm:anime", "ts:storm:-akira"), br = pg("tg:storm:films", "ts:storm:-bladerunner");
    ok(dn && dn.label === "Death Note" && ids(dn) === "s:storm:-deathnote:lawliet,s:storm:-deathnote:ryukpixel,s:storm:-deathnote:ryukroof", `storm: Death Note's three in a Death Note page under Anime (${ids(dn)})`);
    ok(ak && ak.label === "Akira" && ids(ak) === "s:storm:-akira:akira" && noSa(ak.kids)[0].label === "Akira Bike Slide", `storm: Akira in an Akira page under Anime (${ids(ak)})`);
    ok(br && br.label === "Blade Runner" && noSa(br.kids).map((x) => x.label).join() === "Blade Runner 1,Blade Runner 2,Blade Runner 3", `storm: Blade Runner 1-3 in a Blade Runner page under Movies (${ids(br)})`);
    ok(!an.kids.some((x) => /^s:storm:-:/.test(x.id)) && !std.some((x) => /:(akira|lawliet|ryukroof|ryukpixel|br[123])$/.test(x)) &&
      noSa(an.kids).map((x) => x.label).join() === z.vizPickAbc(noSa(an.kids)).map((x) => x.label).join(), `storm: no loose pictures among Anime's shows, A to Z (${an.kids.map((x) => x.label).join(", ")})`);
    const pl = row("storm", "tg:storm:places"), cities = pl ? pl.kids.filter((x) => /^s:storm:-:/.test(x.id)).map((x) => x.label) : [];
    ok(cities.join() === "Eiffel Tower,Kowloon Walled City,New York City,Singapore" && !!row("storm", "ts:storm:australia") && !std.some((x) => /:(singapore|kowloon|nyc|paris)$/.test(x)),
      `storm: the real cities in Real World Locations with Australia, no theme (${cities.join(", ")})`);
    pick("storm", "s:storm:-akira:akira");
    ok(C.storm.pool.indexOf("akira") >= 0 || C.storm.pic === "akira", "storm: Akira ticks from its page");
    ok(/Akira/.test(row("storm", "tg:storm:anime").note || ""), `storm: Anime says Akira's ticked (${row("storm", "tg:storm:anime").note})`);
    reset();
  }
  ok(row("storm", "tg:storm:days") && row("storm", "ts:storm:australia").kids.map(pv).sort().join() === "adelaide,brisbane,goldcoast,melbourne,perth,sydney,uluru,ute", "storm: the theme pictures by theme too (Australia's eight)");
  {
    // (2026-12-02, the user's: a theme's pictures only in its page, not in the list above as well; every picture somewhere)
    const top = flat(T("storm").kids).filter((k) => k.box && !/^t[sg]:/.test(k.id)).map(pv), inThemes = [];
    const walk = (l) => { for (const x of l || []) { if (/^s:storm:/.test(x.id)) inThemes.push(pv(x)); walk(x.kids); } };
    walk(T("storm").kids.filter((k) => /^t[sg]:/.test(k.id)));
    const all = z.VIZ_STORM_PICS.map(([k]) => k).filter((k) => !z.vizHolyHid("pic", k));
    ok(top.length && !top.some((k) => inThemes.indexOf(k) >= 0) && all.every((k) => top.indexOf(k) >= 0 || inThemes.indexOf(k) >= 0) && top.indexOf("hyrule") < 0 && top.indexOf("night") >= 0,
      `storm: a theme's pictures only in its page (${top.length} in the list: ${top.join(", ")})`);
  }
  // A to Z (2026-12-02, the user's): every list in the menu past its first rows (Any Shape, By The Theme...), a theme's
  // shapes, the themes in each group, Saved Lists
  {
    const bad = [];
    const walk = (rows, where) => {
      const runs = [[]];
      for (const r of rows || []) { if (r.sep) runs.push([]); else runs[runs.length - 1].push(r); }
      for (const run of runs) {
        const names = run.filter((r) => !r.auto && !/^(su:|sr:|sd:|h:|sa:)/.test(r.id)).map((r) => r.label);
        const abc = z.vizPickAbc(names, String);
        if (where !== "top" && JSON.stringify(names) !== JSON.stringify(abc)) bad.push(`${where}: ${names.join(", ")}`);
      }
      for (const r of rows || []) if (r.kids) walk(r.kids, r.label);
    };
    reset(); C.flow.saved = { Zed: [1, 2], alpha: [2, 3], Mid: [3, 4] };
    walk(tree(), "top");
    ok(!bad.length, `every list in the menu A to Z ${bad.length ? "(not: " + bad.slice(0, 3).join(" | ") + ")" : ""}`);
    reset();
  }
  // a ticked usual one and a theme one together; the one up said
  pick("flow", "s:flow:" + z.VIZ_NAMES.flowUsual[0]); pick("flow", row("flow", "ts:flow:kiss").kids[0].id);
  ok(C.flow.pool.length === 2 && C.flow.shape === -1, "flow: a usual shape and a KISS one ticked together");
  const sh = C.flow.pool[1], up = row("flow", "ts:flow:kiss").kids[0];
  ok(at(tree({ style: "flow", on: true, showing: { flow: sh } }), "v:flow") && (function () { const t = tree({ style: "flow", on: true, showing: { flow: sh } }); const f = (l) => { for (const x of l || []) { if (x.id === up.id) return x; const y = f(x.kids); if (y) return y; } }; return f(at(t, "v:flow").kids).note === "Showing"; })(),
    "flow: the one up now says Showing");
  // a Vaporwave look ticked: that scene with that look ticked with the others (2026-12-02: "sea|cnc:carrier")
  reset();
  pick("vapor", "s:vapor:grid"); pick("vapor", "s:vapor:city");
  pick("vapor", "l:vapor:sea:cnc:carrier");
  ok(C.vapor.pool.join() === "grid,city,sea|cnc:carrier" && row("vapor", "s:vapor:sea").checked, "vapor: a look ticked under Pastel Sea: Pastel Sea with it ticked with the others");
  // Saved Lists: save what's ticked, tick a list again, save over, delete
  const sl = () => row("vapor", "sl:vapor");
  ok(sl() && sl().kids[0].pick.kind === "save" && !sl().kids[0].off, "vapor: Saved Lists, Save Ticked As… first (three ticked)");
  z.vizPickApply(C, { kind: "saveas", v: "vapor", name: "  Night Drive  " }, C);
  ok(JSON.stringify(C.vapor.saved) === JSON.stringify({ "Night Drive": ["grid", "city", "sea|cnc:carrier"] }) && sl().note === "Night Drive" && row("vapor", "sv:vapor:Night Drive").checked, "vapor: saved as Night Drive (trimmed), ticked while it's what's ticked");
  reset(); C.vapor.saved = { "Night Drive": ["grid", "city", "sea"] };
  ok(sl().kids[0].off && sl().kids[0].note === "Tick Two Or More" && !row("vapor", "sv:vapor:Night Drive").checked, "vapor: nothing ticked: Save Ticked As… greyed, the list not ticked");
  pick("vapor", "sv:vapor:Night Drive");
  ok(C.vapor.pool.join() === "grid,city,sea" && C.vapor.scene === "turns", "vapor: Night Drive picked: its three ticked, taking turns");
  pick("vapor", "s:vapor:sea");
  z.vizPickApply(C, row("vapor", "sr:vapor:Night Drive").pick, C);
  ok(C.vapor.saved["Night Drive"].join() === "grid,city", "vapor: Save Ticked Over It: the list now what's ticked");
  z.vizPickApply(C, row("vapor", "sd:vapor:Night Drive").pick, C);
  ok(!Object.keys(C.vapor.saved).length, "vapor: Delete: gone");
  for (let i = 0; i < z.VIZ_SAVED_MAX; i++) C.vapor.saved["L" + i] = ["grid", "sea"];
  z.vizPickApply(C, { kind: "saveas", v: "vapor", name: "One More" }, C);
  ok(!("One More" in C.vapor.saved) && sl().kids[0].off, `vapor: ${z.VIZ_SAVED_MAX} saved: no more (Save Ticked As… greyed)`);
  reset();
  // Flow's Saved Lists keep the look too (later on 2026-12-10, the user's: G-Force's saved looks, kept as Saved Lists are)
  {
    const fsl = () => row("flow", "sl:flow");
    ok(fsl() && fsl().kids[0].label === "Save This Look As…" && !fsl().kids[0].off, "flow: Save This Look As…, even with nothing ticked");
    z.vizPickApply(C, { kind: "saveas", v: "flow", name: "Fire Night", look: [20, 14, "infernal", "alternate"] }, C);
    ok(JSON.stringify(C.flow.saved["Fire Night"]) === "[]" && JSON.stringify(C.flow.looks["Fire Night"]) === JSON.stringify([20, 14, "infernal", "alternate"]), "flow: the look kept by name (a list of plain values)");
    ok(!row("flow", "sv:flow:Fire Night").checked && row("flow", "sv:flow:Fire Night").note === "Look", "flow: not ticked till it's shown");
    pick("flow", "s:flow:" + z.VIZ_NAMES.flowUsual[1]);
    pick("flow", "sv:flow:Fire Night");
    ok(C.flow.motion === 20 && C.flow.palette === 14 && C.flow.mood === "infernal" && C.flow.shape === -1 && !(C.flow.pool || []).length, "flow: shown again: its motion, colours and mood held, its own changing shapes");
    ok(row("flow", "sv:flow:Fire Night").checked, "flow: ticked while it's what's showing");
    z.vizPickApply(C, { kind: "use", v: "flow", name: "Fire Night" }, C);
    C.flow.looks.Bad = [999, -7, "nope", ""]; C.flow.saved.Bad = [];
    z.vizPickApply(C, { kind: "use", v: "flow", name: "Bad" }, C);
    ok(C.flow.motion === 20 && C.flow.palette === 14 && C.flow.mood === "infernal", "flow: a look it doesn't know left as it was");
    z.vizPickApply(C, row("flow", "sd:flow:Fire Night").pick, C);
    ok(!("Fire Night" in C.flow.saved) && !("Fire Night" in C.flow.looks), "flow: Delete: the look gone with it");
    reset();
  }
  // Waves' too (later on 2026-12-10, after WhiteCap): colours, base colour, palette, scene, lines, style
  {
    const wsl = () => row("waves", "sl:waves");
    ok(wsl() && wsl().kids[0].label === "Save This Look As…" && !wsl().kids[0].off, "waves: Save This Look As…, even with nothing ticked");
    const L = [7, 0.07, "theme", 13, "dots", "fire"];
    z.vizPickApply(C, { kind: "saveas", v: "waves", name: "Embers", look: L }, C);
    ok(JSON.stringify(C.waves.looks.Embers) === JSON.stringify(L), "waves: the look kept by name");
    z.vizPickApply(C, { kind: "use", v: "waves", name: "Embers" }, C);
    ok(C.waves.mood === 7 && C.waves.hue === 0.07 && C.waves.scene === 13 && C.waves.lines === "dots" && C.waves.style === "fire", "waves: shown again: its colours, scene, lines and style held");
    ok(row("waves", "sv:waves:Embers").checked, "waves: ticked while it's what's showing");
    C.waves.looks.Bad = [99, 5, "", 99, "zigzag", "disco"]; C.waves.saved.Bad = [];
    z.vizPickApply(C, { kind: "use", v: "waves", name: "Bad" }, C);
    ok(C.waves.mood === 7 && C.waves.hue === 0.07 && C.waves.scene === 13 && C.waves.lines === "dots" && C.waves.style === "fire", "waves: a look it doesn't know left as it was");
    z.vizPickApply(C, row("waves", "sd:waves:Embers").pick, C);
    ok(!("Embers" in C.waves.looks), "waves: Delete: the look gone with it");
    reset();
  }
  // Oscilloscope: one picked, as ever (no tick boxes)
  ok(T("scope").kids.every((k) => !k.box && k.pick.kind === "scene") && !T("scope").kids.some((k) => /^sl:/.test(k.id || "")), "scope: its shapes still one picked, no Saved Lists");
  // a shape picked in a way that's one (Settings, a first row): the ticked list let go
  pick("flow", "s:flow:" + z.VIZ_NAMES.flowUsual[0]); pick("flow", "s:flow:" + z.VIZ_NAMES.flowUsual[1]);
  pick("flow", "s:flow:-1");
  ok(C.flow.shape === -1 && !C.flow.pool.length, "flow: Any Shape picked: the ticked ones let go");
  reset();
  // vizPool / vizPoolNew (vizset.js), what the visualisers take turns with
  ok(z.vizPool({ pool: [3] }) === null && z.vizPool({ pool: [3, 3] }) === null && JSON.stringify(z.vizPool({ pool: [3, 4, 3] })) === "[3,4]" && JSON.stringify(z.vizPool({ pool: [3, 4] }, (x) => x !== 4)) === "[3]",   // (one of two can show: just that one, audit 4 Dec)
   
    "vizPool: two or more different ones that can show, else none");
  const st = {};
  ok(z.vizPoolNew(st, [1, 2]) === null && z.vizPoolNew(st, [1, 2]) === null && z.vizPoolNew(st, [1, 2, 7]) === 7 && z.vizPoolNew(st, [1, 7]) === null && z.vizPoolNew(st, null) === null,
    "vizPoolNew: the one just ticked, once; nothing the first time or for one unticked");
}

// ---- a sub-category's own tick box (2026-12-04, the user's: tick Anime, not each in it): Anime, Standard...
{
  const T = (v) => at(tree({ style: v, on: true }), "v:" + v);
  const find = (v, id) => { const f = (l) => { for (const x of l || []) { if (x.id === id) return x; const y = f(x.kids); if (y) return y; } return null; }; return f(T(v).kids); };
  const all = (r, out = []) => { for (const x of r.kids || []) { if (x.box && x.pick && x.pick.kind === "tick" && !x.kids) out.push(String(x.pick.vals[0])); all(x, out); } return out; };
  for (const v of ["flow", "waves", "storm"]) {
    for (const w of ["flow", "waves", "storm"]) C[w].pool = [];
    C.flow.shape = -1; C.waves.shape = -1; C.storm.pic = "theme";
    const groups = T(v).kids.filter((k) => /^(tg|sg):/.test(k.id || ""));
    ok(groups.length > 2 && groups.every((g) => g.box && g.pick && g.pick.kind === "tick" && g.pick.on && !g.checked && !g.some), `${v}: every sub-category has a tick box (${groups.map((g) => g.label).join(", ")})`);
    const g = groups.find((x) => /^tg:/.test(x.id) && all(x).length > 1) || groups[0], want = [...new Set(all(g))].sort().join();   // (one in two of its themes: once)
    z.vizPickApply(C, g.pick, C);
    const g2 = find(v, g.id), pool = C[v].pool.map(String).sort().join();
    ok(g2.checked && !g2.some && pool === want && all(g2).length > 1, `${v}: ${g.label}'s box: all in it ticked (${C[v].pool.length}), it ticked`);
    const one = (g2.kids.find((x) => x.kids) || g2).kids.find((x) => x.checked);
    z.vizPickApply(C, one.pick, C);
    const g3 = find(v, g.id);
    ok(!g3.checked && g3.some, `${v}: one in it unticked: ${g.label} part ticked`);
    z.vizPickApply(C, g3.pick, C); z.vizPickApply(C, find(v, g.id).pick, C);
    ok(!find(v, g.id).checked && !find(v, g.id).some, `${v}: ${g.label}'s box again, all in it: unticked`);
  }
  for (const w of ["flow", "waves", "storm"]) C[w].pool = [];
  C.flow.shape = -1; C.waves.shape = -1; C.storm.pic = "theme";
  const src = read("vizpick.js");
  ok(/it\.box && it\.kids && !it\.show && !box\) return false/.test(src) && /\(it\.box && !it\.show && !box\)\)\) \{ open\.path/.test(src), "a tick box with more inside: its name opens it, its box ticks (menu and sheet)");
}

// ---- the Theme menu's groups' own tick boxes (2026-12-04, the user's): all its themes ticked or unticked at once
{
  z.VizTheme.pin(null);
  const th = () => at(tree(), "g:theme"), grp = (id) => at(th().kids, id);
  const groups = th().kids.filter((k) => /^g:/.test(k.id || ""));
  ok(groups.length > 3 && groups.every((g) => g.box && g.pick && g.pick.kind === "theme" && Array.isArray(g.pick.vals) && g.pick.on), `Theme: every group has a tick box (${groups.map((g) => g.label).join(", ")})`);
  const a = groups.find((g) => g.id === "g:anime") || groups.find((g) => g.pick.vals.length > 1);
  z.VizTheme.toggleMany(a.pick.vals, true);
  ok(grp(a.id).checked && !grp(a.id).some && a.pick.vals.every((id) => z.VizTheme.pinned().indexOf(id) >= 0), `Theme: ${a.label}'s box: all its themes ticked (${z.VizTheme.pinned().join(", ")})`);
  z.VizTheme.toggle(a.pick.vals[0]);
  ok(!grp(a.id).checked && grp(a.id).some && grp(a.id).pick.on, `Theme: one of ${a.label}'s unticked: a dash, its box ticks them all again`);
  const b = groups.find((g) => g !== a);
  z.VizTheme.toggleMany(b.pick.vals, true); z.VizTheme.toggleMany(grp(a.id).pick.vals, true); z.VizTheme.toggleMany(grp(a.id).pick.vals, false);
  ok(!grp(a.id).checked && !grp(a.id).some && grp(b.id).checked, `Theme: ${a.label} unticked, ${b.label} still ticked`);
  z.VizTheme.toggleMany(b.pick.vals, false);
  { const p = z.VizTheme.pinned(), gone = a.pick.vals.concat(b.pick.vals).every((id) => p.indexOf(id) < 0);
    ok(gone && (p.length || (z.VizTheme.none && z.VizTheme.none())), `Theme: ${b.label} unticked too: none of either left, the rest as they were or No Theme (${p.join(", ") || "none"})`); }
  z.VizTheme.pin(["zelda"]); z.VizTheme.toggleMany(["zelda"], false);
  ok(z.VizTheme.none && z.VizTheme.none(), "Theme: the last ones unticked by a group's box: No Theme, as the last theme unticked is");
  z.VizTheme.pin(null);
  ok(/toggleMany\(p\.vals, p\.on\)/.test(fs.readFileSync(path.join(STATIC, "viz.js"), "utf8")) && /many: p\.vals/.test(fs.readFileSync(path.join(STATIC, "viz.js"), "utf8"))
    && /arg\.theme\.many/.test(fs.readFileSync(path.join(STATIC, "tvviz.js"), "utf8")), "Theme: a group's box here, and on a TV or player the menu drives");
}

// ---- Shuffle, inside Take Turns (2026-12-03, the user's): a tick box, on to start, its note Shuffled or In Order
{
  for (const v of ["storm", "vapor", "psalm"]) {
    delete C[v].shuffle;
    const tt = () => at(at(tree(), "v:" + v).kids, `s:${v}:turns`), sh = () => tt().kids[0];
    ok(sh().id === `sh:${v}` && sh().box && sh().checked && tt().note === "Shuffled", `${v}: Take Turns has Shuffle inside, ticked to start (${tt().note})`);
    z.vizPickApply(C, sh().pick, C);
    ok(C[v].shuffle === false && !sh().checked && tt().note === "In Order" && sh().pick.stay, `${v}: Shuffle's box: off, In Order, the menu staying open`);
    z.vizPickApply(C, sh().pick, C);
    ok(C[v].shuffle === true && sh().checked, `${v}: ...and on again`);
  }
  ok(!at(at(tree(), "v:flow").kids, "s:flow:-1") || !(at(at(tree(), "v:flow").kids, "s:flow:-1").kids), "Flow: no Shuffle (its shapes change their own way)");
}

// ---- a shape's, picture's or scene's name (2026-12-03, the user's): shows it now and changes no ticks (show); its box
// ticks or unticks it (pick); the one shown, not ticked, said "Showing" though one's held
{
  const T = (v, o) => at(tree(Object.assign({ style: v, on: true }, o || {})), "v:" + v);
  const all = (l, out = []) => { for (const x of l || []) { out.push(x); all(x.kids, out); } return out; };
  for (const v of ["flow", "waves", "storm", "vapor", "psalm"]) {
    for (const w of ["flow", "waves", "storm", "vapor", "psalm"]) C[w].pool = [];
    C.flow.shape = -1; C.waves.shape = -1; C.storm.pic = "theme"; C.vapor.scene = "turns"; C.psalm.scene = "turns";
    const rows = all(T(v).kids), boxes = rows.filter((k) => k.box && k.pick && k.pick.kind === "tick" && /^[sl]:/.test(k.id));
    const heads = rows.filter((k) => /^(ts|tg|sg|sa|sl|sv):/.test(k.id || ""));
    ok(boxes.length > 1 && boxes.every((k) => k.show && k.show.kind === "show" && k.show.v === v && k.show.stay) && heads.every((k) => !k.show),
      `${v}: every shape, picture or scene (${boxes.length}) has its name's show; Select All, the themes and groups none`);
    const a = boxes.find((k) => !/^l:/.test(k.id)), b = boxes.find((k) => k !== a && !/^l:/.test(k.id) && String(pv(k)) !== String(pv(a)));
    z.vizPickApply(C, a.pick, C);                          // (a ticked: held)
    const was = JSON.stringify(C[v]), r = z.vizPickApply(C, b.show, C);
    ok(r === false && JSON.stringify(C[v]) === was, `${v}: ${b.label}'s name tapped: nothing ticked or changed (${a.label} still held)`);
    const sv = String(b.show.val), shown = all(T(v, { showing: { [v]: sv } }).kids).find((k) => k.id === b.id);
    ok(shown && shown.note.indexOf("Showing") >= 0 && !shown.checked, `${v}: ...said Showing beside ${b.label}, not ticked (${shown && shown.note})`);
    z.vizPickApply(C, b.pick, C);                          // (its box: ticked, with the other)
    ok(C[v].pool.length === 2, `${v}: ${b.label}'s box tapped: ticked, the two taking turns`);
  }
  for (const w of ["flow", "waves", "storm", "vapor", "psalm"]) C[w].pool = [];
  C.flow.shape = -1; C.waves.shape = -1; C.storm.pic = "theme"; C.vapor.scene = "turns"; C.psalm.scene = "turns";
}

// ---- the menu's Colour, for the one showing: By The Theme first (the user's, 2026-12-01); and "On <device>" while it drives another
{
  const col = (style) => at(tree({ style, on: true }), "g:colour");
  const bars = col("bars");
  ok(bars && bars.kids[0].label === "By The Theme" && bars.kids[0].auto && bars.kids[0].pick.val === "theme:accent" && bars.kids[0].checked && bars.note === "By The Theme",
    `Bars showing: Colour with By The Theme first, ticked as the usual (${bars && bars.note})`);
  ok(bars.kids.length === 1 + z.VIZ_PALETTES.length && bars.kids.every((k) => k.pick.kind === "scene" && k.pick.v === "bars" && k.pick.k === "colour"), "...then every palette, each setting Bars' Colour");
  C.bars.colour = "red"; ok(col("bars").note === "Red" && col("bars").kids.find((k) => k.checked).pick.val === "red", "a colour picked: it's ticked and named"); C.bars.colour = "theme:accent";
  const fl = col("flow"), wv = col("waves"), pp = col("pipes");
  ok(fl.kids[0].pick.val === -1 && fl.kids[0].label === "By The Theme" && fl.kids[0].pick.k === "palette" && wv.kids[0].pick.val === "theme" && wv.kids[1].label === "Hues" && pp.kids[1].label === "Any (Changing)",
    "Flow's and Waves' Palette and Pipes' Colours: By The Theme first, as in their settings");
  ok(!col("vapor") && !col("psalm") && !at(tree({ style: "bars", on: false }), "g:colour"), "none for Vaporwave or Psalms (their scenes'), nor the cover");
  const w = tree({ style: "storm", on: true, where: "Lounge TV" });
  ok(w[0].label === "On Lounge TV" && w[0].off && !w[0].pick && w[1].sep && w[2].id === "v:off", "driving another: \"On Lounge TV\" at the top, not a pick");
}

// ---- colours: By The Theme the usual, a colour picked always shows whatever theme is on (the user's, 2026-12-01)
{
  const P = vm.runInContext("VizPal", z), D = vm.runInContext("VIZ_DEFAULTS", z), U = vm.runInContext("VIZ_COLOUR_USUAL", z);
  // (Maze's usual is Both, 2026-12-05, the user's: the theme's colours and the look's own, a maze each)
  ok(Object.keys(U).every((v) => D[v].colour === (v === "maze" ? "both" : "theme:" + U[v])) && D.waves.palette === "theme" && D.flow.palette === -1, "every visualiser's usual Colour is By The Theme (Maze's: Both)");
  // (audit 11 Dec: the theme's last palette and when it changed set here too, not left as the run before had them)
  const was = [z.VizTheme.palNow, z.VizTheme.palPrev, z.VizTheme.palAt];
  z.VizTheme.palNow = "rainbow"; z.VizTheme.palPrev = null; z.VizTheme.palAt = clock.ms;
  const th = P.at("theme:accent", 0.3, false), mine = P.at("accent", 0.3, false), rb = P.at("rainbow", 0.3, false);
  ok(th.join() === rb.join() && mine.join() !== rb.join(), `a theme on: By The Theme takes its colours (${th}), a colour picked keeps its own (${mine})`);
  // (a theme's colours changed 2 s ago: half way from the last ones (Rainbow) to the new (the accent's), over 4 s)
  z.VizTheme.palNow = "accent"; z.VizTheme.palPrev = "rainbow"; z.VizTheme.palAt = clock.ms - 2000;
  const half = P.at("theme:bars", 0.3, false), mid = [0, 1, 2].map((c) => Math.round(rb[c] + (mine[c] - rb[c]) * 0.5));
  z.VizTheme.palAt = clock.ms - 4000;
  const done = P.at("theme:bars", 0.3, false);
  ok(half.join() === mid.join() && done.join() === mine.join(), `a theme's colours changing: half way after 2 s (${half}), the new ones after 4 s (${done})`);
  z.VizTheme.palNow = null; z.VizTheme.palPrev = null;
  ok(P.at("theme:accent", 0.3, false).join() === mine.join(), "no theme: By The Theme is the usual colour");
  [z.VizTheme.palNow, z.VizTheme.palPrev, z.VizTheme.palAt] = was;
  // an old device's settings: the old usual colours move to By The Theme, a colour picked stays; once only (colV)
  const old = { bars: { colour: "accent" }, spikes: { colour: "red" }, waves: { palette: "hues" } }, st2 = { "ppe.vizSet": JSON.stringify(old) };
  const z2 = Object.assign({}, z, { localStorage: { getItem: (k) => (k in st2 ? st2[k] : null), setItem: (k, v) => { st2[k] = String(v); }, removeItem: (k) => { delete st2[k]; } } });
  z2.window = z2; z2.globalThis = z2; vm.createContext(z2);
  vm.runInContext(read("vizset.js") + ";globalThis.C2 = VizCfg.c;", z2);
  ok(z2.C2.bars.colour === "theme:accent" && z2.C2.spikes.colour === "red" && z2.C2.waves.palette === "theme" && z2.C2.colV === 2,
    `old settings: the usual Bars colour and Waves' Hues now By The Theme, Spikes' red kept (${z2.C2.bars.colour}, ${z2.C2.spikes.colour}, ${z2.C2.waves.palette})`);
  const z3 = Object.assign({}, z2); st2["ppe.vizSet"] = JSON.stringify({ colV: 2, bars: { colour: "accent" } }); z3.window = z3; z3.globalThis = z3; vm.createContext(z3);
  vm.runInContext(read("vizset.js") + ";globalThis.C3 = VizCfg.c;", z3);
  ok(z3.C3.bars.colour === "accent", `the usual colour picked since: kept (${z3.C3.bars.colour})`);
}

// ---- Christian Visualisers And Themes off (the usual, 2026-12-01, the user's): nothing Christian in the menu, and the
// Christian theme never on, ticked or by song
{
  const ids = (st) => { const out = []; const walk = (l) => l.forEach((i) => { if (i.id) out.push(i.id); if (i.kids) walk(i.kids); }); walk(z.vizPickTree(st)); return out; };
  C.christian = false;
  const holy = ids({ on: true, style: "bars", works: () => true, cfg: C, pinned: ["christian"], auto: ["christian"] }).filter((id) => /psalm|christian/.test(id));
  ok(!holy.length, `off: no Psalms, Christian theme or Holy Light colours in the menu (${holy.join(", ") || "none"})`);
  z.VizTheme.pin("christian");
  ok(!z.VizTheme.pinned().length, "off: the Christian theme ticked on this device isn't held");
  C.christian = true;
  ok(z.VizTheme.pinned().length === 1, "on: it is");
  z.VizTheme.pin(null);
  const on = ids({ on: true, style: "bars", works: () => true, cfg: C, pinned: [], auto: [] });
  ok(["v:psalm", "t:christian", "c:bars:christian"].every((id) => on.indexOf(id) >= 0), "on: Psalms, the Christian theme and Holy Light in the menu");
}

// ---- the menu isn't built while it's shut (audit 18 Dec). viz.js asks the menu to refresh every 2 s while Now Playing
// is open (every 1.5 s while another player's controlled); each refresh built the whole tree (1,700 rows, a tenth of a
// second on a PC) for the button's one name, menu shut or not. The real VizPick here, on a stand-in page (elements that
// take anything and draw nothing), with the real vizPickTree: builds counted over 2 s ticks.
{
  const el = () => {
    const kept = {}, e = { hidden: false, style: {}, dataset: {}, on: {}, textContent: "", innerHTML: "", title: "", scrollTop: 0, scrollLeft: 0, scrollWidth: 0, offsetWidth: 100, offsetHeight: 100,
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute(k, v) { e["@" + k] = String(v); }, getAttribute: (k) => e["@" + k],
      addEventListener(t, f) { (e.on[t] = e.on[t] || []).push(f); }, append() {}, prepend() {}, remove() {}, focus() {}, scrollIntoView() {}, contains: () => false, closest: () => null,
      querySelector: (q) => (kept[q] = kept[q] || el()), querySelectorAll: () => [], getBoundingClientRect: () => ({ left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 }) };
    return e;
  };
  z.document = Object.assign({}, fakeDoc, { createElement: (tag) => (tag === "template" ? fakeDoc.createElement(tag) : el()), body: el(), addEventListener() {}, querySelector: () => null, activeElement: null });
  let fine = false;   // (a mouse: the cascade; not: a phone's sheet)
  Object.assign(z, { matchMedia: (q) => ({ matches: /hover/.test(q) ? fine : false }), innerWidth: 400, innerHeight: 800, addEventListener() {}, requestAnimationFrame() {} });
  const VizPick = vm.runInContext("VizPick", z);
  const st = { on: true, style: "flow" };
  let asked = 0;
  // (the tree as viz.js asks it; sig: as viz.js's, all the shut button's name and title come from)
  const o = { tree: () => { asked++; return tree(st); }, sig: () => JSON.stringify([st.on, st.style, C]), choose() {}, opening() {} };
  const btn = el(), menu = VizPick(btn, o), now = btn.querySelector(".vzp-now");
  const builds = () => VizPick.builds || 0;
  menu.refresh();                                       // (viz.js's first fill)
  const b0 = builds();
  ok(b0 === 1 && asked === 1 && now.textContent === "Flow", `the first fill builds it once, for the button's name (${b0}, "${now.textContent}")`);
  for (let i = 0; i < 30; i++) menu.refresh();          // (a minute of Now Playing open, the menu shut)
  ok(builds() === b0 && asked === 1, `30 ticks (a minute) with the menu shut and nothing changed: not built again (${builds() - b0} builds; it was 30)`);
  C.flow.shape = 5; C.flow.pool = [];
  menu.refresh();
  const held = btn.title;
  for (let i = 0; i < 5; i++) menu.refresh();
  ok(builds() === b0 + 1 && /Flow \(.+\)/.test(held), `a setting changed (a shape held): built once more, the button's title with it ("${held}")`);
  st.style = "bars";
  menu.refresh(); menu.refresh();
  ok(builds() === b0 + 2 && now.textContent === "Bars", `another visualiser showing: once more, the button's name with it ("${now.textContent}")`);
  st.style = "flow";
  menu.refresh();
  // open: built afresh, and timed (the real cost someone waits for, once, when they open it)
  const b1 = builds(), t0 = process.hrtime.bigint();
  btn.on.click[0]();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  ok(menu.open() && builds() === b1 + 1, `opening it builds it afresh (${builds() - b1} build)`);
  ok(ms < 1500, `...in ${ms.toFixed(0)} ms here, drawing left out (a stand-in page; it was 108 ms a build on this PC before the audit)`);
  const b2 = builds();
  for (let i = 0; i < 5; i++) menu.refresh();
  ok(builds() === b2 + 5, `open, every tick builds it, as ever (what's showing, another player's steps: ${builds() - b2} in 5)`);
  menu.close();
  const b3 = builds();
  for (let i = 0; i < 30; i++) menu.refresh();
  ok(!menu.open() && builds() === b3, `shut again: 30 ticks, ${builds() - b3} builds`);
  // (the cascade, with a mouse: the same)
  fine = true;
  btn.on.click[0]();
  ok(menu.open() && builds() === b3 + 1, "with a mouse (the cascade) too: built on opening");
  menu.close();
  // (no sig given: as before, built every time - the old way still there for a caller without one)
  const VP2 = VizPick(el(), { tree: () => tree(st), choose() {} });
  const b4 = builds();
  VP2.refresh(); VP2.refresh(); VP2.refresh();
  ok(builds() === b4 + 3, "a menu given no sig() is built every refresh, as before");
  // one build's time, and the bare tree's (to compare with the audit's 108 ms)
  const t1 = process.hrtime.bigint();
  for (let i = 0; i < 5; i++) tree(st);
  const one = Number(process.hrtime.bigint() - t1) / 5e6;
  ok(one < 1000, `one build of the tree: ${one.toFixed(1)} ms here (${(function count(l) { return l.reduce((n, x) => n + 1 + (x.kids ? count(x.kids) : 0), 0); })(tree(st))} rows)`);
  // viz.js gives the menu its sig, from the visualiser showing, the player controlled and the settings as showing
  const vsrc = read("viz.js"), sg = /\n    sig: \(\) => \{[\s\S]*?\n    \},/.exec(vsrc);
  ok(!!sg && /remViz\(\)/.test(sg[0]) && /shownCfg\(\)/.test(sg[0]) && /VizCfg\.c/.test(sg[0]) && /sub\.list\(\)/.test(sg[0]) && /vizOn\(s\)/.test(sg[0]),
    "viz.js gives the menu a sig(): the one showing (or the controlled player's), its list read yet, the settings as showing");
  C.flow.shape = -1;
  delete z.document;
}

console.log(bad ? `${bad} failed` : "all passed");
process.exitCode = bad ? 1 : 0;
