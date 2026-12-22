"use strict";
// check_flow_abstract.py's node half (2026-12-20):
//  Lists:    each abstract shape and each thing is one of Flow's usual shapes, none in both lists, and the new lines keep to
//            the screen, finite, few and long enough to melt into one another, wide screen or upright.
//  By itself: no theme, What It Draws on Both on Never: only abstract shapes and particles. On
//            Objects only: no things. As Flow comes (Everything): nothing's gone, all three kinds still come up.
//  Picked:   an object held, or ticked, still shows with Real-World Objects and Patterns And Solids on Never.
//  A theme:  Theme Shapes In Flow: as Theme Shapes says (its own all the time), now and then (some, mostly not), colours only
//            (none), and one held shows all the same.
//  Melting:  one line turns into the next with no jump: no point of it moves far from one frame to the next.
// Prints JSON: {"ok": bool, "problems": [...], ...}. The stand-in page is check_flow_panel.js's.
const fs = require("fs");
const path = require("path");
const whole = fs.readFileSync(path.join(__dirname, "check_flow_panel.js"), "utf8");
const end = whole.indexOf("\nconst quiet = "), HOOK = "globalThis.__fp = { SHAPES, PARTS, LIGHTS, MIXES, goesWith, parts, lights };";
if (end < 0 || whole.split(HOOK).length !== 2) throw new Error("check_flow_panel.js has changed: its page() wasn't found");
const { page, problems, bad, notes } = new Function("require", "__dirname", "process", whole.slice(0, end)
  .replace(HOOK, "globalThis.__fp = { SHAPES, PARTS, solo, parts, lights, kind: vizFlowKind, partKind: vizFlowPartKind, things: VIZ_FLOW_THINGS, abstract: VIZ_FLOW_ABSTRACT, st: () => ({ a: shapeA, b: shapeB, c: shapeC, m: shapeMix, drift: driftOn }), lines: () => lastLines, aspect: (x) => { aspectNow = x; } };")
  .replace('/uniform float bright/', '/uniform float bright; varying float va/')
  + "\nreturn { page, problems, bad, notes };")(require, __dirname, process);

// ---------------------------------------------------------------- the lists, and the new lines
{
  const pg = page(1280, 720, 3, null), { SHAPES, abstract, things } = pg.fp, usual = pg.names.flowUsual;
  bad(abstract.every((i) => usual.includes(i)) && things.every((i) => usual.includes(i)), "lists: each abstract shape and thing is one of the usual ones");
  bad(!abstract.some((i) => things.includes(i)), "lists: none in both");
  bad(abstract.length >= 40 && usual.length >= 222, `lists: plenty of abstract ones, and none of the old ones gone (${abstract.length} of ${usual.length})`);
  bad(pg.names.shapes.length === SHAPES.length, `lists: as many names as shapes (${pg.names.shapes.length}, ${SHAPES.length})`);
  const lv = Float32Array.from({ length: 64 }, (_, i) => 0.9 - i / 130);
  let most = 0;
  for (const asp of [16 / 9, 1, 9 / 19]) {
    pg.fp.aspect(asp);
    for (let k = 386; k < SHAPES.length; k++) for (let j = 0; j < 60; j++) {
      const P = SHAPES[k](lv, j * 0.7 + (j % 3) * 40, 0.8, 0.9);
      const flat = [].concat(...P);
      bad(flat.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])), `${pg.names.shapes[k]}: a point that's no number`);
      bad(P.length >= 1 && P.length <= 8 && P.every((L) => L.length >= 24), `${pg.names.shapes[k]}: ${P.length} lines, too many or too short to melt`);
      const on = flat.filter((p) => Math.abs(p[0]) <= asp * 1.05 && Math.abs(p[1]) <= 1.05).length / flat.length;
      bad(on > 0.3, `${pg.names.shapes[k]}: mostly off the screen at ${asp.toFixed(2)} (${on.toFixed(2)} on it)`);
      most = Math.max(most, ...flat.map((p) => Math.abs(p[1])));
    }
  }
  notes.lists = { abstract: abstract.length, things: things.length, furthest: +most.toFixed(2) };
}

// ---------------------------------------------------------------- what comes up by itself, and with a theme
// (ten frames a second: it's what's up that's looked at, over many minutes)
function run10(pg, secs, each) {
  const lv = new Float32Array(64);
  for (let f = 0; f < secs * 10; f++) {
    for (let i = 0; i < 64; i++) lv[i] = pg.rnd() ** 0.7;
    pg.rec.bufs.length = 0; pg.tick(0.1); pg.viz.draw(lv, f % 5 === 0 ? 0.7 : 0);
    if (f % 10 === 9) each();
  }
}
function watch(theme, set, secs, seed) {
  const pg = page(960, 540, seed || 9, theme), F = pg.F, seen = { kinds: new Set(), parts: new Set(), shapes: new Set(), solo: 0, n: 0, drift: 0 };
  Object.assign(F, { title: false }, set);
  run10(pg, secs, () => {
    const s = pg.fp.st(); seen.n++; seen.shapes.add(s.b);
    for (const k of [s.b, s.c]) if (k >= 0) { if (pg.fp.solo(k)) seen.solo++; else seen.kinds.add(pg.fp.kind(k)); }
    pg.fp.parts.forEach((q) => seen.parts.add(pg.fp.partKind(q.k)));
    if (s.drift) seen.drift++;
  });
  return seen;
}
{
  const a = watch(null, { things: "none", figures: "none" }, 700);
  bad([...a.kinds].join() === "0", `Both on Never: only abstract shapes (kinds seen: ${[...a.kinds]})`);
  bad([...a.parts].every((k) => k === 0), `Both on Never: only abstract particles (${[...a.parts]})`);
  bad(a.shapes.size >= 20, `Both on Never: plenty of different ones in 12 minutes (${a.shapes.size})`);
  const f = watch(null, { things: "none" }, 400), o = watch(null, { things: "even" }, 600);   // (600 s since 2026-12-22: with 158 abstract shapes a thing comes up less often)
  bad(!f.kinds.has(2) && f.kinds.has(1) && f.kinds.has(0), `Objects on Never: abstract ones and patterns, no things (${[...f.kinds]})`);
  bad(o.kinds.has(2) && o.kinds.has(1) && o.kinds.has(0), `As Often As The Rest: everything still comes up (${[...o.kinds]})`);
  const count = (w) => { const pg = page(960, 540, 5, w.theme || null), F = pg.F; Object.assign(F, { title: false, shapeEvery: 5, second: false }, w.set); if (w.top) Object.assign(pg.sb.__cfg.c, w.top);
    let n = 0, hit = 0, was = -1; run10(pg, 1500, () => { const b = pg.fp.st().b; if (b !== was) { n++; if (w.is(pg, b)) hit++; was = b; } }); return hit / n; };
  bad(page(960, 540, 5, null).F.things === "rare", "as it comes: objects on Rarely");
  const thing = (pg, k) => !pg.fp.solo(k) && pg.fp.kind(k) === 2, lots = count({ set: { things: "even" }, is: thing }), less = count({ set: { things: "less" }, is: thing }), rare = count({ set: { things: "rare" }, is: thing });
  bad(lots > 0.2 &&   /* (0.28 until 2026-12-22, when 36 more abstract shapes made things about 27% of them) */ less < lots * 0.65 && less > 0.05 && rare < less * 0.6 && rare > 0, `Real-World Objects: as often, less often, rarely: ${[lots, less, rare].map((x) => (100 * x).toFixed(0) + "%").join(", ")} of the shapes`);
  const tm = (set) => count({ theme: "christmas", top: { themeShapes: "mixed" }, set, is: (pg, k) => pg.fp.solo(k) }), t1 = tm({ things: "even" }), t2 = tm({ things: "none" });
  bad(t2 >= t1 * 0.9, `a theme's own shapes not made rarer by it (${t1.toFixed(2)}, then ${t2.toFixed(2)})`);
  notes.often = [lots, less, rare, t1, t2].map((x) => +x.toFixed(2));
  const held = watch(null, { things: "none", figures: "none", shape: 304 }, 20);
  bad([...held.shapes].slice(-1)[0] === 304, "an object held shows, whatever's on Never");
  const usual = watch("christmas", {}, 200), some = watch("christmas", { things: "none", figures: "none", themeObjects: "some" }, 700), cols = watch("christmas", { things: "none", figures: "none", themeObjects: "colours" }, 300);
  bad(usual.solo > usual.n * 0.9, `a theme, as Theme Shapes says: its own shapes (${usual.solo} of ${usual.n})`);
  bad(some.solo > 0 && some.solo < some.n * 0.35, `Now And Then: some of the theme's, mostly not (${some.solo} of ${some.n})`);
  bad(cols.solo === 0 && [...cols.kinds].join() === "0", `Colours Only: none of the theme's, abstract ones (${cols.solo}, ${[...cols.kinds]})`);
  const own = [...usual.shapes].filter((k) => k > 50)[0], one = watch("christmas", { themeObjects: "colours", shape: own }, 20);
  bad([...one.shapes].slice(-1)[0] === own, "Colours Only: a theme's shape picked by hand shows all the same");
  notes.seen = { abstract: a.shapes.size, christmas: [usual.solo, some.solo, cols.solo].map((x, i) => +(x / [usual, some, cols][i].n).toFixed(2)) };
}

// ---------------------------------------------------------------- one line melting into the next
{
  const pg = page(1280, 720, 21, null), lv = new Float32Array(64).fill(0.45);
  Object.assign(pg.F, { title: false, art: false, second: false, offCentre: "middle", things: "none", figures: "none" });   // (abstract to abstract only: what melts)
  let was = null, most = 0, melts = 0;
  for (let f = 0; f < 60 * 240; f++) {
    pg.tick(1 / 60); pg.rec.bufs.length = 0; pg.viz.draw(lv, 0);
    const L = pg.fp.lines(), s = pg.fp.st();
    if (s.m > 0 && s.m < 1) melts++;
    const own = [73, 74].some((k) => k === s.a || k === s.b);   // (Rose and Lissajous change their petals or loops in one step, now and then: always have)
    if (was && L && !own && L.length <= 12 && was.length === L.length &&   // (a few long lines; the attractor's 250 specks hop by design and cross-fade)
      s.m > 0 && s.m < 1) for (let i = 0; i < L.length; i++) { const p = was[i][0], q = L[i][0]; if (p.length === q.length) for (let k = 0; k < p.length; k += 20) most = Math.max(most, Math.hypot(p[k][0] - q[k][0], p[k][1] - q[k][1])); }
    was = s.m > 0 ? L : null;
  }
  bad(melts > 60 * 10, `melting: seen at it (${melts} frames)`);
  bad(most < 0.12, `melting: no jump from one frame to the next (the most a point moved: ${most.toFixed(3)} of half the screen)`);
  notes.melt = +most.toFixed(3);
}
console.log(JSON.stringify({ ok: problems.length === 0, problems, notes }));
