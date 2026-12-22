// Swipe left on a playlist's song to remove it (2026-11-22): run by check_swipe.py.
//
// The real code is cut out of static/app.js (swipeAxis, swipeAt, swipeToRemove, its three uses' rules, pvRemove,
// pvPutBack) and static/local.js (Phone Playlists' swipe), and driven with fake touches on fake rows: no browser,
// no network, no Plex. What it checks:
//  - a scroll never removes anything: straight down, down and a little sideways, a scroll that turns sideways
//    later, a swipe right, a short swipe left, two fingers, a touch at either edge of the screen (the phone's own
//    back gesture), one on a drag handle, and rows that can't be changed (canSwipe false);
//  - a swipe left past the threshold asks first: Cancel removes nothing and the song slides back; Remove takes it
//    out once; the page doesn't scroll while it's a swipe, and the tap after it isn't a tap on the song;
//  - Undo puts the song back where it was: a Plex playlist online (pvPutBack at its old place) and offline (the
//    Later queue's op dropped, the song spliced back), Edit Mode (an unsaved change), and a Phone Playlist
//    (added again, then moved back to its place).
"use strict";
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "static");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
const local = fs.readFileSync(path.join(root, "local.js"), "utf8").replace(/\r\n/g, "\n");
const cut = (src, a, b, what) => {
  const i = src.indexOf(a), j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return src.slice(i, j);
};
const swipeSrc = cut(app, "const SWIPE_SLOP", "// \"Remove Song?\" before a swipe", "swipeToRemove (app.js)");
const usesSrc = cut(app, "// the playlist page: a Plex playlist that can be changed", "// pull down to refresh", "the swipe's uses (app.js)");
const removeSrc = cut(app, "async function pvRemove(k)", "// + Add songs", "pvRemove/pvPutBack (app.js)");
const mineSrc = cut(local, "  const swipeMine = (li) =>", "  $(\"#brBody\").addEventListener(\"click\"", "Phone Playlists' swipe (local.js)");

let fails = 0, passes = 0;
const ok = (cond, what) => { if (cond) { passes++; } else { fails++; console.log("FAIL  " + what); } };
// the whole files still load (a name declared twice stops all of local.js, as one did on 22 Nov 2026)
for (const [name, src] of [["app.js", app], ["local.js", local]]) {
  let err = null;
  try { new (require("vm").Script)(src, { filename: name }); } catch (e) { err = e; }
  ok(!err, `${name} loads${err ? ": " + err.message : ""}`);
}
const tick = () => new Promise((r) => setTimeout(r, 0));

// ---- a fake page
const W = 360;
class El {
  constructor(tag) { this.tag = tag; this.children = []; this.style = { cssText: "", transform: "" }; this.cls = new Set(); this.on = {}; this.isConnected = true; this.parent = null; }
  get classList() { const c = this.cls; return { add: (...a) => a.forEach((x) => c.add(x)), remove: (...a) => a.forEach((x) => c.delete(x)), toggle: (x, f) => (f ?? !c.has(x)) ? c.add(x) : c.delete(x), contains: (x) => c.has(x) }; }
  addEventListener(t, fn, o) { (this.on[t] = this.on[t] || []).push({ fn, capture: o === true || !!o?.capture }); }
  contains(x) { for (let e = x; e; e = e.parent) if (e === this) return true; return false; }
  append(x) { x.parent = this; this.children.push(x); }
  remove() { this.isConnected = false; }
  getBoundingClientRect() { return { left: 0, right: W, top: 100, bottom: 156, width: W, height: 56 }; }
  querySelector() { return this.more || null; }
}
const bg = [];
global.document = { createElement: (t) => { const e = new El(t); bg.push(e); return e; }, body: new El("body") };
global.innerWidth = W;
let toasts = [];
global.toast = (msg, ms, act) => toasts.push({ msg, act });
let asked = [], answer = true;
global.dialog = async (title, html, o) => { asked.push({ title, html, ok: o?.ok }); return answer; };
global.esc = (s) => String(s);
global.setTimeout = setTimeout;

// a list of rows in a body, each a row with cells, matching `sel`
function page(sel, n, attr) {
  const body = new El("tbody");
  const rows = [];
  for (let i = 0; i < n; i++) {
    const row = new El("tr"); row.dataset = attr(i); body.append(row);
    for (let c = 0; c < 3; c++) { const td = new El("td"); row.append(td); }
    const h = new El("span"); h.handle = true; row.append(h);
    rows.push(row);
  }
  const target = (row, handle) => {
    const at = handle ? row.children[3] : row.children[1];
    return { closest: (s) => s === sel ? row : /\.handle/.test(s) ? (handle ? at : null) : null };
  };
  return { body, rows, target };
}
// one finger's touch: `moves` is [[dx, dy], ...] from (x0, y0); returns what happened
async function swipe(pg, row, moves, { x0 = 200, y0 = 130, handle = false, second = false } = {}) {
  const fire = (type, ev) => { for (const h of pg.body.on[type] || []) h.fn(ev); };
  const t = (x, y, id = 1) => ({ identifier: id, clientX: x, clientY: y });
  const tgt = pg.target(row, handle);
  fire("touchstart", { touches: [t(x0, y0)], changedTouches: [t(x0, y0)], target: tgt });
  let prevented = 0, last = [x0, y0];
  for (const [dx, dy] of moves) {
    last = [x0 + dx, y0 + dy];
    const ev = { touches: [t(...last)], changedTouches: [t(...last)], target: tgt, cancelable: true, preventDefault() { prevented++; } };
    fire("touchmove", ev);
  }
  if (second) fire("touchstart", { touches: [t(...last), t(10, 10, 2)], changedTouches: [t(10, 10, 2)], target: tgt });
  const shown = row.children[0].style.transform;
  const end = (pg.body.on.touchend || []).map((h) => h.fn({ touches: [], changedTouches: [t(...last)], target: tgt }));
  await Promise.all(end); await tick();
  let clickEaten = false;
  const click = { preventDefault() {}, stopPropagation() { clickEaten = true; } };
  for (const h of pg.body.on.click || []) if (h.capture) h.fn(click);
  return { prevented, shown, clickEaten };
}

(async () => {
  // ---- the swipe itself, through the real swipeToRemove
  const made = new Function("toast", swipeSrc + "\nreturn { swipeAxis, swipeAt, swipeToRemove, SWIPE_SLOP, SWIPE_EDGE };")(global.toast);
  ok(made.swipeAxis(-5, 3) === null && made.swipeAxis(0, 11) === null, "nothing decided inside the slop");
  ok(made.swipeAxis(0, 40) === "y" && made.swipeAxis(-30, 20) === "y" && made.swipeAxis(40, 2) === "y", "down, mostly down, or right isn't a swipe left");
  ok(made.swipeAxis(-30, 10) === "x" && made.swipeAxis(-24, 12) === "x", "left at least twice as far as up/down is a swipe");
  ok(made.swipeAt(360) === 144 && made.swipeAt(200) === 96 && made.swipeAt(1200) === 160, "the threshold: 40% of the row, 96 to 160 px");

  let removed = [], can = true;
  const pg = page("tr[data-k]", 5, (i) => ({ k: String(i) }));
  made.swipeToRemove(pg.body, "tr[data-k]", () => can, async (row) => { const yes = await global.dialog("Remove Song?", row.dataset.k, { ok: "Remove" }); if (yes) removed.push(+row.dataset.k); return yes; });
  const steps = (to, by = 8) => { const out = []; const n = Math.ceil(Math.max(Math.abs(to[0]), Math.abs(to[1])) / by); for (let i = 1; i <= n; i++) out.push([Math.round(to[0] * i / n), Math.round(to[1] * i / n)]); return out; };

  const scrolls = [
    ["a scroll straight down", steps([0, 300])], ["a scroll straight up", steps([0, -300])],
    ["a scroll down drifting left", steps([-150, 300])], ["a diagonal flick (left as far as down)", steps([-200, 200])],
    ["a scroll that turns sideways later", steps([0, 40]).concat(steps([-300, 40]).map(([x]) => [x, 40]))],
    ["a swipe right", steps([250, 5])], ["a short swipe left", steps([-80, 4])],
  ];
  for (const [what, m] of scrolls) {
    asked = []; removed = [];
    const r = await swipe(pg, pg.rows[1], m);
    ok(!removed.length && !asked.length, `${what}: nothing asked or removed`);
    if (what.startsWith("a scroll")) ok(r.prevented === 0, `${what}: the page scrolls (nothing stopped)`);
  }
  asked = []; removed = [];
  await swipe(pg, pg.rows[1], steps([-250, 5]), { x0: 350 });
  ok(!asked.length, "a touch at the right edge (the phone's back gesture) isn't a swipe");
  await swipe(pg, pg.rows[1], steps([-250, 5]), { x0: 10 });
  ok(!asked.length, "a touch at the left edge isn't a swipe");
  await swipe(pg, pg.rows[1], steps([-250, 5]), { handle: true });
  ok(!asked.length, "a touch on a drag handle isn't a swipe");
  await swipe(pg, pg.rows[1], steps([-250, 5]), { second: true });
  ok(!asked.length, "two fingers aren't a swipe");
  can = false;
  await swipe(pg, pg.rows[1], steps([-250, 5]));
  ok(!asked.length, "a row that can't be changed isn't swiped");
  can = true;

  answer = false; asked = []; removed = [];
  let r = await swipe(pg, pg.rows[2], steps([-250, 6]));
  ok(asked.length === 1 && asked[0].ok === "Remove" && !removed.length, "past the threshold it asks first; Cancel removes nothing");
  ok(r.prevented > 0 && /translateX\(-250px\)/.test(r.shown), "while it's a swipe the page stays still and the song follows the finger");
  ok(r.clickEaten, "the tap after a swipe isn't a tap on the song");
  await new Promise((res) => setTimeout(res, 260));
  ok(pg.rows[2].children.every((c) => !c.style.transform) && !pg.rows[2].cls.has("swiping") && bg.every((b) => !b.isConnected),
    "Cancel: the song slides back and the red goes");
  answer = true; asked = [];
  r = await swipe(pg, pg.rows[3], steps([-200, 10]));
  ok(asked.length === 1 && removed.length === 1 && removed[0] === 3, "Remove takes that one song out, once");
  r = await swipe(pg, pg.rows[3], steps([-100, 3]));
  ok(removed.length === 1, "a swipe short of the threshold after it removes nothing more");

  // ---- the rules for which rows can be swiped, and what each does (app.js's three uses)
  const regs = [];
  const S = { app: "play" };
  const env = {
    S, editMode: () => S.app === "edit", pvRemovable: () => S.removable, swipeAsk: async () => answer,
    swipeToRemove: (body, sel, can, run) => regs.push({ sel, can, run }), $: (s) => s,
    pvRemove: async (k) => env.pvRemoved.push(k), pvRemoved: [], toast: global.toast,
    edit: (fn) => fn(S.ed),
  };
  new Function(...Object.keys(env), usesSrc)(...Object.values(env));
  const [pv, ed] = regs;
  ok(regs.length === 2 && pv.sel === "tr[data-k]" && ed.sel === "tr[data-uid]", "the playlist page and Edit Mode both have the swipe");
  const tr = (k) => ({ dataset: { k: String(k), uid: String(k) } });
  S.pv = { kind: "playlist", title: "Mix", rows: [{ t: { title: "A" } }, { t: { title: "B", extOnly: true } }] };
  S.removable = true;
  ok(pv.can(tr(0)) && !pv.can(tr(1)), "a song of a playlist that can be changed can be swiped; a service-only one can't");
  S.removable = false;
  ok(!pv.can(tr(0)), "not in a smart playlist, a read-only share, or anything else pvRemovable refuses");
  S.removable = true; S.pv.kind = "ext";
  ok(!pv.can(tr(0)), "not in a service's playlist");
  S.pv.kind = "playlist";
  answer = false; ok(!(await pv.run(tr(0))) && !env.pvRemoved.length, "the playlist page: Cancel doesn't remove");
  answer = true; ok((await pv.run(tr(0))) && env.pvRemoved[0] === 0, "the playlist page: Remove goes through pvRemove (the ⋮ menu's own remove)");

  S.app = "edit";
  const rowsEd = ["A", "B", "C", "D"].map((x, i) => ({ uid: i + 10, t: { title: x } }));
  S.ed = { title: "Mix", smart: false, rows: rowsEd.slice(), sel: new Set([12]) };
  ok(ed.can(tr(12)), "Edit Mode: a song can be swiped");
  S.ed.smart = true; ok(!ed.can(tr(12)), "Edit Mode: not in a smart playlist (or a read-only share)"); S.ed.smart = false;
  S.app = "play"; ok(!ed.can(tr(12)), "Edit Mode's swipe only in Edit Mode"); S.app = "edit";
  toasts = [];
  ok(await ed.run(tr(12)), "Edit Mode: swiped and confirmed");
  ok(S.ed.rows.map((x) => x.t.title).join("") === "ABD" && !S.ed.sel.has(12), "Edit Mode: taken out (unsaved) and unselected");
  const undoEd = toasts.at(-1).act;
  ok(undoEd && undoEd[0] === "Undo" && /Apply/.test(toasts.at(-1).msg), "Edit Mode: an Undo, and it says to Apply");
  undoEd[1]();
  ok(S.ed.rows.map((x) => x.t.title).join("") === "ABCD", "Edit Mode: Undo puts it back where it was");
  undoEd[1]();
  ok(S.ed.rows.length === 4, "Edit Mode: a second Undo doesn't add it twice");

  // ---- Plex playlist: pvRemove's Undo, online and offline
  {
    const plex = ["a", "b", "c", "d", "c2"].map((rk, i) => ({ itemId: i + 1, ratingKey: rk }));
    const tracks = plex.map((x) => ({ ratingKey: x.ratingKey, title: x.ratingKey.toUpperCase() }));
    const S2 = { offline: false, pv: { pid: "7", title: "Mix", tracks: tracks.slice() } };
    S2.pv.rows = S2.pv.tracks.map((t, i) => ({ t, n: i + 1 }));
    let items = plex.map((x) => ({ itemId: x.itemId, ratingKey: x.ratingKey }));
    const pvChange = async (pid, change) => { const d = change(items.map((x) => ({ ...x }))); if (!d) return null; items = d.map((x, i) => ({ itemId: x.itemId || 100 + i, ratingKey: x.ratingKey })); return { r: { verified: true }, name: "Mix" }; };
    const ops = [];
    const Later = { op: (o) => (ops.push(o), ops.length), drop: (id) => (ops[id - 1] ? (ops[id - 1] = null, true) : false) };
    toasts = [];
    const fns = new Function("S", "pvChange", "Later", "toast", "pvKeepScroll", "LATER", removeSrc + "\nreturn { pvRemove, pvPutBack };")(S2, pvChange, Later, global.toast, () => {}, "it's made once you're online");
    await fns.pvRemove(2);
    ok(items.map((x) => x.ratingKey).join() === "a,b,d,c2", "Plex, online: the song is taken out of the playlist");
    await toasts.at(-1).act[1](); await tick();
    ok(items.map((x) => x.ratingKey).join() === "a,b,c,d,c2", "Plex, online: Undo puts it back where it was");
    S2.offline = true; toasts = [];
    S2.pv.rows = S2.pv.tracks.map((t, i) => ({ t, n: i + 1 }));
    await fns.pvRemove(1);
    ok(ops.filter(Boolean).length === 1 && ops[0].kind === "remove" && ops[0].pos === 1 && S2.pv.tracks.map((t) => t.ratingKey).join() === "a,c,d,c2",
      "Plex, offline: kept in the Later queue, gone from the page");
    toasts.at(-1).act[1]();
    ok(!ops.filter(Boolean).length && S2.pv.tracks.map((t) => t.ratingKey).join() === "a,b,c,d,c2", "Plex, offline: Undo drops it from the queue and puts it back where it was");
  }

  // ---- Phone Playlists (local.js), with a fake phone playlist store that works as PhonePlaylists.kt does
  {
    let items = ["p1", "p2", "p3", "p4"].map((k) => ({ k: "plex", rk: k, title: k.toUpperCase() }));
    const same = (e) => e.rk;
    const call = async (fn, a) => {
      if (fn === "pl.get") return { name: "Car", items: items.map((e, n) => ({ n, was: same(e), track: { ratingKey: e.rk, title: e.title } })) };
      if (fn === "pl.remove" || fn === "pl.move") {
        if (!(a.n >= 0 && a.n < items.length) || same(items[a.n]) !== a.was) throw new Error("The playlist changed: look again");
        const [e] = items.splice(a.n, 1);
        if (fn === "pl.move") items.splice(Math.max(0, Math.min(a.to, items.length)), 0, e);
        return { ok: true };
      }
      if (fn === "pl.add") {
        let added = 0, already = 0;
        for (const t of a.tracks) { if (items.some((e) => e.rk === t.ratingKey)) already++; else { items.push({ k: "plex", rk: t.ratingKey, title: t.title }); added++; } }
        return { added, already, id: a.id, name: "Car" };
      }
      throw new Error("unknown " + fn);
    };
    const L = {};
    const loadMine = async () => { const d = await call("pl.get"); L.mineD = d; L.mineAt = d.items; L.list = d.items.map((x) => x.track); };
    await loadMine();
    const cur = { view: "lmMine", key: "ph1", label: "Car" };
    const S3 = { br: { stack: [{ view: "lm" }, cur] } };
    let reg = null;
    toasts = [];
    new Function("S", "L", "call", "loadMine", "renderBrowse", "swipeToRemove", "swipeAsk", "toast", "srv", "$", mineSrc)(
      S3, L, call, loadMine, async () => {}, (body, sel, can, run) => { reg = { sel, can, run }; }, async () => answer, global.toast, () => "", (s) => s);
    const li = (i, inFind) => ({ querySelector: () => ({ dataset: { lmMore: String(i) } }), closest: () => (inFind ? {} : null) });
    ok(reg && reg.sel === "li.al-trk" && reg.can(li(2)) && !reg.can(li(2, true)) && !reg.can(li(9)), "Phone Playlists: a playlist's song can be swiped (not a search result's)");
    S3.br.stack = [{ view: "lmAlbum" }]; ok(!reg.can(li(2)), "Phone Playlists: not on other phone pages"); S3.br.stack = [{ view: "lm" }, cur];
    answer = false; ok(!(await reg.run(li(2))) && items.length === 4, "Phone Playlists: Cancel removes nothing");
    answer = true; ok((await reg.run(li(2))) && items.map(same).join() === "p1,p2,p4", "Phone Playlists: Remove takes it out");
    await toasts.at(-1).act[1](); await tick();
    ok(items.map(same).join() === "p1,p2,p3,p4", "Phone Playlists: Undo adds it again where it was");
    await reg.run(li(0)); await toasts.at(-1).act[1](); await tick();
    ok(items.map(same).join() === "p1,p2,p3,p4", "Phone Playlists: the first song, too");
    await reg.run(li(3)); await toasts.at(-1).act[1](); await tick();
    ok(items.map(same).join() === "p1,p2,p3,p4", "Phone Playlists: the last song, too");
  }

  console.log(`${fails ? "FAIL" : "OK  "}  swipe to remove: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL  " + (e.stack || e)); process.exit(1); });
