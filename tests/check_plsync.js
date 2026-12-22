// Sync on a playlist's edit page (static/plsync.js, 2026-12-18): run by check_plsync.py.
//
// plsync.js is loaded whole with stand-ins: no browser, no network, no server. What it checks:
//  - how a Plex playlist syncs with a service is read from its status: Both Ways, To Plex (brought back), To the
//    service (copied), or not at all;
//  - the directions offered follow the service page's rules: To Plex only for one synced already, never for a smart
//    playlist or one shared with them; To Plex and Both Ways greyed while another service writes into it (including a
//    change held but not yet saved);
//  - changes are only held: nothing is sent until Save (plsApply), and Save sends the same calls the service page does,
//    with fresh lists, the new playlist's id, the merge and origin chosen;
//  - what has to be asked is asked when it's chosen; No leaves it as it was;
//  - Sync Now and Open aren't offered for a link not saved yet.
// Since the 18 Dec 2026 audit:
//  - the stand-in server keeps what's saved and refuses as the real one does (twoway.py _not_written_elsewhere,
//    direction.py: one service writes into a Plex playlist; a Both Ways link stopped with a sync first is still there
//    when its call answers), so two services' changes in one Apply are judged as they would be;
//  - a pair the server would refuse is never offered or held (and a held change is looked at again when another
//    service's changes), the stops are sent before the starts, and the playlist never ends synced with neither unsaid;
//  - app.js's own Apply to Plex and Cancel handlers (and isDirty) are cut out of app.js and run: Apply's question,
//    the playlist written before its syncs and no sync change when that write fails, Cancel writing nothing.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const src = fs.readFileSync(path.join(__dirname, "..", "static", "plsync.js"), "utf8");
let fails = 0, passes = 0;
const ok = (cond, what) => { if (cond) passes++; else { fails++; console.log("FAIL  " + what); } };

// ---- stand-ins
const calls = [], asked = [];
let answer = null;                                   // the dialog's answer: null (No) or { "#id": {checked|value} }
let status = {};
const el = () => ({ hidden: true, innerHTML: "", querySelector: () => null, addEventListener: () => {} });
const box = el();
const toasts = [];
// (the page's own pieces app.js's Apply and Cancel touch: kept, so what they're left showing can be read)
const PAGE = { "#edSync": box, "#btnApply": el(), "#btnRevert": el(), "#toast": el(), "#edNotice": el() };

// ---- the stand-in server (audit 18 Dec): it keeps what's saved (`status`, as GET /api/<service> gives it) and
// refuses as the real one does. Who writes into a Plex playlist: a service it's brought back from (ticked), or one
// it's Both Ways with - a link marked "switching" (one more sync first) included, until that sync is done
// (direction.plex_written). Starting to write where another service does: 409 (twoway._not_written_elsewhere,
// direction._check / _turn).
const writes = (st, pid) => (st?.down?.playlists || []).some((sid) => String(st.down.results?.[sid]?.plexId || "") === pid)
  || Object.values(st?.both?.links || {}).some((L) => String(L.plexId || "") === pid);
const refuseIfWritten = (k, pid) => {
  const by = Object.keys(status).filter((j) => j !== k && writes(status[j], pid)).map((j) => ctx.SVC[j].name);
  if (by.length) throw Object.assign(new Error(`“Small” is already kept in step from ${by.join(" and ")}: two services writing one Plex playlist would undo each other. Change it there first`), { status: 409 });
};
let seq = 0;
function serverPost(k, what, b) {
  const st = status[k] ||= {};
  st.playlists ||= []; st.down ||= { playlists: [], results: {} }; st.down.results ||= {}; st.both ||= { links: {} };
  const unlink = (lid, then) => {
    const L = st.both.links[lid];
    delete st.both.links[lid];
    if (then === "copy") st.playlists.push(L.plexId);
    if (then === "back") { st.down.playlists.push(L.svcId || "S" + L.plexId); st.down.results[L.svcId || "S" + L.plexId] = { plexId: L.plexId }; }
  };
  if (what === "both/link") {
    const pid = String(b.plexId || st.down.results[b.svcId]?.plexId || "");
    refuseIfWritten(k, pid);
    st.playlists = st.playlists.filter((x) => String(x) !== pid);
    st.down.playlists = st.down.playlists.filter((x) => x !== b.svcId);
    st.both.links["N" + ++seq] = { plexId: pid, svcId: b.svcId || "S" + pid };
  } else if (what === "both/unlink") {
    if (!st.both.links[b.id]) throw Object.assign(new Error("That isn't synced both ways"), { status: 404 });
    if (b.syncFirst) st.both.links[b.id].switching = b.then || "off";      // (still linked: the sync runs after the answer)
    else unlink(b.id, b.then);
  } else if (what === "direction") {
    const pid = b.mode === "copy" ? String(b.id) : String(st.down.results[b.id]?.plexId || "");
    const sid = b.mode === "copy" ? "S" + pid : b.id;
    if (b.mode === "copy") refuseIfWritten(k, pid);
    st.playlists = st.playlists.filter((x) => String(x) !== pid);
    st.down.playlists = st.down.playlists.filter((x) => x !== sid);
    const to = b.mode === "copy" ? "back" : "copy";
    if (b.merge) st.both.links["N" + ++seq] = { plexId: pid, svcId: sid, switching: to };   // (Both Ways for one sync, then round)
    else if (to === "back") { st.down.playlists.push(sid); st.down.results[sid] = { plexId: pid }; }
    else st.playlists.push(pid);
  } else if (what === "from/playlists") st.down.playlists = b.ids.slice();
  else if (what === "playlists") st.playlists = b.ids.slice();
  return { ok: true };
}
// the sync a "switching" link waits for, done: the link goes, and it's one way (or not synced) from then on
function switchDone(k) {
  for (const [lid, L] of Object.entries(status[k].both.links)) {
    if (!L.switching) continue;
    delete status[k].both.links[lid];
    if (L.switching === "copy") status[k].playlists.push(L.plexId);
    if (L.switching === "back") { status[k].down.playlists.push(L.svcId); status[k].down.results[L.svcId] = { plexId: L.plexId }; }
  }
}
let applyFails = null;                               // (set: /api/apply fails with this)
const ctx = {
  console, setTimeout: () => 0, clearTimeout: () => {}, localStorage: { getItem: () => null, setItem: () => {} },
  SVC: { tidal: { name: "Tidal" }, ytm: { name: "YouTube Music" }, spotify: { name: "Spotify" } },
  S: { ed: null, offline: false, playlists: [{ id: "12", machineId: "M1" }] },
  svcKeys: () => ["tidal", "ytm"], lastSvc: () => "tidal",
  esc: (s) => String(s), plural: (n, w) => `${n} ${n === 1 ? w : w + "s"}`, tidalWhen: () => "today",
  toast: (m) => { toasts.push(String(m)); }, renderEditor: () => {}, isDirty: () => false, confirmLeave: async () => true,
  $: (q) => PAGE[q] || { hidden: true },
  dialog: async (title, html, o) => { asked.push({ title, html, ok: o?.ok }); return answer && { querySelector: (q) => answer[q] || null }; },
  api: async (url, body) => {
    const k = url.split("/")[2];
    if (body === undefined) return JSON.parse(JSON.stringify(status[k] || {}));
    calls.push({ url, body });
    if (url.endsWith("/direction/preview")) return { merge: { toSource: { count: 2 }, off: { count: 1 } }, off: { count: 4 }, limit: 3, origin: "plex" };
    if (url === "/api/apply") {
      if (applyFails) throw Object.assign(new Error(applyFails), { status: 409 });
      return { playlistId: body.playlistId || "900", verified: true, liveCount: body.desired.length, log: ["written"] };
    }
    return serverPost(k, url.split("/").slice(3).join("/"), body);
  },
};
const paused = [];                                   // (tidalback.js tdPausedAsk: asked what, and yes)
ctx.tdPausedAsk = async (...a) => { paused.push(a); return { merge: false, syncFirst: false }; };
vm.createContext(ctx);
vm.runInContext(src + "\n;globalThis.T = { plsMode, plsWays, plsPending, plsDirty, plsApply, plsAsk, plsChoose, plsRender, plsSummaryHtml, plsLoad };", ctx, { filename: "plsync.js" });
const T = ctx.T;

const ed = (o = {}) => ({ pid: "12", title: "Small", isSmart: false, shared: null, ...o });
const svc = (st, pid = "12") => { const o = T.plsMode(st, pid); return { st, err: null, orig: o, want: null, dir: o.mode === "off" ? "copy" : o.mode, plan: null, added: false }; };
// (each use a fresh copy: the stand-in server changes what's saved)
const ST = new Proxy({}, { get: (_, k) => JSON.parse(JSON.stringify(ST0[k])) });
const ST0 = {
  copy: { signedIn: true, machineId: "M1", playlists: ["12", "40"], nightly: true, results: { 12: { at: 1, tracks: 4, onTidal: 3 } }, down: { playlists: ["S9"], results: {} }, both: { links: {} } },
  back: { signedIn: true, playlists: [], down: { playlists: ["Y1", "Y2"], results: { Y1: { plexId: "12", at: 1, in: 3, count: 4 } }, nightly: false }, both: { links: {} } },
  both: { signedIn: true, playlists: [], down: { playlists: [], results: {} }, both: { links: { L7: { plexId: "12", at: 1, counts: { total: 5, both: 5, svcOnly: 2 } } } } },
  off: { signedIn: true, machineId: "M1", playlists: ["40"], nightly: true, results: {}, down: { playlists: [], results: {} }, both: { links: {} } },
};

(async () => {
  {
    let err = null;
    try { new vm.Script(src, { filename: "plsync.js" }); } catch (e) { err = e; }
    ok(!err, "plsync.js loads");
  }
  // ---- reading how it syncs
  ok(T.plsMode(ST.copy, "12").mode === "copy", "copied to the service: To it");
  ok(T.plsMode(ST.back, "12").mode === "back" && T.plsMode(ST.back, "12").sid === "Y1", "brought back from the service: To Plex, with its service playlist");
  ok(T.plsMode(ST.both, "12").mode === "both" && T.plsMode(ST.both, "12").lid === "L7", "Both Ways: its link");
  ok(T.plsMode(ST.off, "12").mode === "off", "not synced");
  ok(T.plsMode(ST.copy, null).mode === "off", "a new playlist (no id yet): not synced");

  // ---- directions offered
  const ways = (e, x, k = "tidal") => Object.fromEntries(T.plsWays(k, x, e).map(([v, , no]) => [v, no]));
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["tidal"], svcs: { tidal: svc(ST.off) } };
  let w = ways(ctx.S.ed, ctx.S.ed.sync.svcs.tidal);
  ok(w.copy === "" && w.both === "" && !("back" in w), "not synced: To the service or Both Ways, no To Plex (it's a Plex playlist)");
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["tidal"], svcs: { tidal: svc(ST.copy) } };
  w = ways(ctx.S.ed, ctx.S.ed.sync.svcs.tidal);
  ok(w.back === "" && w.both === "", "copied: can be turned round To Plex, or Both Ways");
  ctx.S.ed = ed({ isSmart: true }); ctx.S.ed.sync = { keys: ["tidal"], svcs: { tidal: svc(ST.copy) } };
  w = ways(ctx.S.ed, ctx.S.ed.sync.svcs.tidal);
  ok(/smart/.test(w.back) && /smart/.test(w.both) && w.copy === "", "a smart playlist: copied out only, To Plex and Both Ways greyed with why");
  ctx.S.ed = ed({ shared: { from: "Guest", mode: "read" } }); ctx.S.ed.sync = { keys: ["tidal"], svcs: { tidal: svc(ST.off) } };
  w = ways(ctx.S.ed, ctx.S.ed.sync.svcs.tidal);
  ok(w.copy === "" && !("both" in w) && !("back" in w), "one shared with them: only To the service, no Both Ways or To Plex");
  // (2026-12-20, the owner's rule) a sync into one shared with them, from before: paused, and only To the service besides
  const PAUSE = { from: "Guest", shared: true, why: "Paused: this is Guest's playlist" };
  for (const [mode, st] of [["both", ST.both], ["back", ST.back]]) {
    if (mode === "both") st.both.links.L7.paused = PAUSE; else st.down.results.Y1.paused = PAUSE;
    ctx.S.ed = ed({ shared: { from: "Guest", mode: "full" } });
    const x = svc(st); ctx.S.ed.sync = { keys: ["tidal"], svcs: { tidal: x } };
    w = ways(ctx.S.ed, x);
    ok(Object.keys(w).sort().join() === [mode, "copy"].sort().join() && w.copy === "" && w[mode] === "paused", `shared, ${mode} from before: shown paused, only To the service offered`);
    T.plsRender();
    ok(/Paused: this is Guest's playlist/.test(box.innerHTML) && /Only its owner can sync a service into it/.test(box.innerHTML), `...${mode}: says why, and why the other ways aren't there`);
    ok(/data-ps-now disabled/.test(box.innerHTML), `...${mode}: no Sync Now`);
    paused.length = 0;
    await T.plsChoose("tidal", "copy");
    ok(paused[0]?.[1] === mode && paused[0]?.[2] === (mode === "both" ? "L7" : "Y1") && x.want === "copy", `...${mode}: switching asks with the paused preview, then holds it`);
    status = { tidal: st }; calls.length = 0;
    await T.plsApply(T.plsPending(), "12");
    const c = calls.at(-1);
    ok(mode === "both" ? c.url === "/api/tidal/both/unlink" && c.body.then === "copy" && c.body.syncFirst === false
      : c.url === "/api/tidal/direction" && c.body.merge === false, `...${mode}: Apply switches it with no sync into Plex first ${JSON.stringify(c)}`);
  }
  status = {}; calls.length = 0; asked.length = 0;
  // another service writes into it: To Plex and Both Ways greyed here
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["tidal", "ytm"], svcs: { tidal: svc(ST.copy), ytm: svc(ST.back) } };
  w = ways(ctx.S.ed, ctx.S.ed.sync.svcs.tidal);
  ok(/YouTube Music writes/.test(w.back) && /YouTube Music writes/.test(w.both) && w.copy === "", "another service brings it in: only To this service here");
  // ...also when that's a change held, not saved yet
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["tidal", "ytm"], svcs: { tidal: svc(ST.off), ytm: svc(ST.off) } };
  ctx.S.ed.sync.svcs.ytm.want = "both";
  w = ways(ctx.S.ed, ctx.S.ed.sync.svcs.tidal);
  ok(/YouTube Music writes/.test(w.both), "a held Both Ways with another service greys Both Ways here too");

  // ---- held, not sent
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["tidal"], svcs: { tidal: svc(ST.off) } };
  answer = {};
  await T.plsChoose("tidal", "copy");
  ok(calls.length === 0, "turning a link on sends nothing (held until Save)");
  ok(T.plsDirty(ctx.S.ed) && T.plsPending(ctx.S.ed).length === 1, "and it counts as an unsaved change");
  await T.plsChoose("tidal", "off");
  ok(!T.plsDirty(ctx.S.ed), "turned off again before Save: no change left");

  // ---- asked when chosen; No leaves it
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["tidal"], svcs: { tidal: svc(ST.both) } };
  asked.length = 0; answer = null;
  await T.plsChoose("tidal", "off");
  ok(asked.length === 1 && /stops syncing/.test(asked[0].html) && asked[0].ok === "Stop at Apply" && !/\bSave\b|\bsave\b/.test(asked[0].html) && /Apply to Plex/.test(asked[0].html),
    "stopping Both Ways asks first, in the button's own words (Apply to Plex, not Save)");
  ok(!T.plsDirty(ctx.S.ed) && calls.length === 0, "No: nothing held, nothing sent");
  answer = { "#psFirst": { checked: true } };
  await T.plsChoose("tidal", "off");
  ok(T.plsDirty(ctx.S.ed) && ctx.S.ed.sync.svcs.tidal.plan.syncFirst === true && calls.length === 0, "Yes: held with Sync Both Ways Once First, still nothing sent");
  // turning round reads the preview (only reads), then asks
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["tidal"], svcs: { tidal: svc(ST.copy) } };
  asked.length = 0; answer = { "#psMerge": { checked: false }, "#psOrigin": { value: "service" } };
  await T.plsChoose("tidal", "back");
  ok(calls.length === 1 && calls[0].url === "/api/tidal/direction/preview" && calls[0].body.id === "12", "turning round reads the preview first (and only that)");
  ok(asked[0]?.title === "Turn It Round?" && /hold-back/.test(asked[0].html), "and shows what it would do, the hold-back too");
  const plan = ctx.S.ed.sync.svcs.tidal.plan;
  ok(plan.merge === false && plan.origin === "service", "the choices made are held");
  calls.length = 0;

  // ---- Save: the same calls as the service page, lists read fresh
  status = { tidal: ST.copy, ytm: ST.off };
  let said = await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ok(calls.length === 1 && calls[0].url === "/api/tidal/direction" && calls[0].body.mode === "copy" && calls[0].body.id === "12" && calls[0].body.merge === false
    && calls[0].body.origin === "service" && calls[0].body.machineId === "M1", "Save turns it round with the choices made");
  ok(said[0][0] === true, "and says so");
  calls.length = 0;
  // a new one copied to the service: its new id, added to the list as it is now
  ctx.S.ed = ed({ pid: null }); ctx.S.ed.sync = { keys: ["tidal"], svcs: { tidal: svc(ST.off, null) } };
  answer = {};
  await T.plsChoose("tidal", "copy");
  ok(calls.length === 0, "a new playlist's link: nothing sent before it's made");
  status = { tidal: { ...ST.off, playlists: ["40", "41"] } };
  await T.plsApply(T.plsPending(ctx.S.ed), "777");
  ok(calls.length === 1 && calls[0].url === "/api/tidal/playlists" && JSON.stringify(calls[0].body.ids) === JSON.stringify(["40", "41", "777"]),
    "Save adds the new playlist's id to the list as the server has it now (nothing lost)");
  calls.length = 0;
  // stopping a copy: dropped from the fresh list, the rest kept
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["tidal"], svcs: { tidal: svc(ST.copy) } };
  await T.plsChoose("tidal", "off");
  status = { tidal: ST.copy };
  await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ok(calls.length === 1 && calls[0].url === "/api/tidal/playlists" && JSON.stringify(calls[0].body.ids) === JSON.stringify(["40"]), "stopping a copy: only it comes off the list");
  calls.length = 0;
  // stopping one brought back: its service playlist off the list, the rest kept, nightly as it was
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["ytm"], svcs: { ytm: svc(ST.back) } };
  await T.plsChoose("ytm", "off");
  status = { ytm: ST.back };
  await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ok(calls[0]?.url === "/api/ytm/from/playlists" && JSON.stringify(calls[0].body.ids) === JSON.stringify(["Y2"]) && calls[0].body.nightly === false, "stopping To Plex: only its playlist off, nightly kept");
  calls.length = 0;
  // Both Ways from a copy: linked by its Plex id; from one brought back, by the service's
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["tidal"], svcs: { tidal: svc(ST.copy) } };
  answer = {};
  await T.plsChoose("tidal", "both");
  status = { tidal: ST.copy };
  await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ok(calls[0]?.url === "/api/tidal/both/link" && calls[0].body.plexId === "12", "copy to Both Ways: linked by its Plex id");
  calls.length = 0;
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["ytm"], svcs: { ytm: svc(ST.back) } };
  await T.plsChoose("ytm", "both");
  status = { ytm: ST.back };
  await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ok(calls[0]?.url === "/api/ytm/both/link" && calls[0].body.svcId === "Y1", "To Plex to Both Ways: linked by the service's playlist");
  calls.length = 0;
  // Both Ways stopped with one sync first
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["tidal"], svcs: { tidal: svc(ST.both) } };
  answer = { "#psFirst": { checked: true }, "#psOrigin": { value: "plex" } };
  await T.plsChoose("tidal", "copy");
  status = { tidal: ST.both };
  await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ok(calls[0]?.url === "/api/tidal/both/unlink" && calls[0].body.id === "L7" && calls[0].body.then === "copy" && calls[0].body.syncFirst === true && calls[0].body.origin === "plex",
    "Both Ways to To the service: unlinked with the sync first and origin chosen");
  calls.length = 0;
  // a failure is said, the others still go
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["tidal", "ytm"], svcs: { tidal: svc(ST.off), ytm: svc(ST.off) } };
  answer = {};
  await T.plsChoose("tidal", "copy"); await T.plsChoose("ytm", "copy");
  status = { tidal: ST.off, ytm: ST.off };
  const real = ctx.api;
  ctx.api = async (url, body) => { if (body !== undefined && url.startsWith("/api/tidal/")) throw new Error("Sign in to Tidal first"); return real(url, body); };
  said = await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ctx.api = real;
  ok(said.length === 2 && said[0][0] === false && /Sign in/.test(said[0][1]) && said[1][0] === true, "one service failing is said; the other still changes");
  ok(/Tidal: start, To Tidal/.test(T.plsSummaryHtml(ctx.S.ed)), "Apply's question lists the sync changes");
  calls.length = 0;

  // ---- the section: Sync Now and Open only for a saved link
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["tidal", "ytm"], svcs: { tidal: svc(ST.copy), ytm: svc(ST.off) }, loading: false };
  T.plsRender();
  ok(!box.hidden && /data-ps-now/.test(box.innerHTML) && /Add Link To…/.test(box.innerHTML) && /Open Full Sync Settings/.test(box.innerHTML), "the section: Sync Now on a saved link, Add Link To…, Open Full Sync Settings");
  ok(/3 of 4 songs on Tidal/.test(box.innerHTML) && /synced today/.test(box.innerHTML), "its status: songs on the service and when it last synced");
  ctx.S.ed.sync.svcs.ytm.added = true; ctx.S.ed.sync.svcs.ytm.want = "copy";
  T.plsRender();
  const ytmRow = box.innerHTML.split('data-k="ytm"')[1] || "";
  ok(!/data-ps-now/.test(ytmRow) && /Starts at Apply/.test(ytmRow), "a link added but not saved: no Sync Now, says it starts at Apply");
  ok(!/\bat Save\b|until you save|Save or Cancel/.test(box.innerHTML) && /press Apply to Plex/.test(box.innerHTML), "the section's own words name the button there is: Apply to Plex");
  ctx.svcKeys = () => [];
  ctx.S.ed = ed(); ctx.S.ed.sync = { keys: [], svcs: {}, loading: false };
  T.plsRender();
  ok(box.hidden, "no services this person may use: no section at all");
  ctx.svcKeys = () => ["tidal", "ytm"];

  // ---- audit 18 Dec: two services' changes in one Apply, against a server that refuses as the real one does
  const two = (tidal, ytm) => {
    status = { tidal, ytm }; calls.length = 0; toasts.length = 0; asked.length = 0;
    ctx.S.ed = ed(); ctx.S.ed.sync = { keys: ["tidal", "ytm"], svcs: { tidal: svc(status.tidal), ytm: svc(status.ytm) }, loading: false };
    return ctx.S.ed;
  };
  const sv = (k) => ctx.S.ed.sync.svcs[k];
  const sent = () => calls.map((c) => c.url.replace("/api/", "")).join(" | ");
  const syncedWith = () => Object.keys(status).filter((k) => writes(status[k], "12") || (status[k].playlists || []).includes("12"));
  // A: Tidal's Both Ways stopped with Sync Both Ways Once First (the box's default), and YouTube Music to start Both
  // Ways: the server would refuse the second (Tidal is still linked when its call answers). Never offered or held.
  two(ST.both, ST.off);
  answer = { "#psFirst": { checked: true } };
  await T.plsChoose("tidal", "off");
  w = ways(ctx.S.ed, sv("ytm"), "ytm");
  ok(/Tidal syncs once more first/.test(w.both) && w.copy === "", `Tidal stopping after one more sync: YouTube Music's Both Ways is greyed, with why (${w.both || "offered"})`);
  await T.plsChoose("ytm", "both");
  ok(sv("ytm").want == null && toasts.some((m) => /YouTube Music/.test(m) && /Tidal syncs once more first/.test(m)), "...and asked for all the same, it's refused and said, not held");
  said = await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ok(sent() === "tidal/both/unlink" && said.length === 1 && said[0][0] === true, `Apply sends Tidal's change alone (${sent()})`);
  ok(/syncing both ways once more, then not synced/.test(said[0][1]) && !/not synced now/.test(said[0][1]), `...and doesn't say "not synced now" while that sync is still to run (${said[0][1]})`);
  ok(syncedWith().join() === "tidal", "the playlist is still synced with Tidal until that sync is done");
  switchDone("tidal");
  // (after it: YouTube Music can start, as the greyed line said)
  two(status.tidal, status.ytm);
  w = ways(ctx.S.ed, sv("ytm"), "ytm");
  ok(w.both === "", "once Tidal's last sync is done, YouTube Music's Both Ways is offered");
  answer = {};
  await T.plsChoose("ytm", "both");
  said = await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ok(said.every(([good]) => good) && syncedWith().join() === "ytm", "...and Apply makes it");

  // A, without the sync first: both changes go in one Apply, the stop before the start
  two(ST.both, ST.off);
  answer = { "#psFirst": { checked: false } };
  await T.plsChoose("tidal", "off");
  ok(ways(ctx.S.ed, sv("ytm"), "ytm").both === "", "Tidal stopping at once: YouTube Music's Both Ways is offered");
  await T.plsChoose("ytm", "both");
  said = await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ok(sent() === "tidal/both/unlink | ytm/both/link" && said.every(([good]) => good), `one Apply: Tidal unlinked, then YouTube Music linked, nothing refused (${sent()}; ${said.map((s) => s[1]).join("; ")})`);
  ok(syncedWith().join() === "ytm", "the playlist ends synced with YouTube Music");

  // B: Tidal off and YouTube Music Both Ways held, then Tidal ticked on again: YouTube Music's held change can't be
  // any more, and is taken back there and then (it was sent at Apply and refused)
  two(ST.both, ST.off);
  answer = { "#psFirst": { checked: false } };
  await T.plsChoose("tidal", "off"); await T.plsChoose("ytm", "both");
  ok(sv("ytm").want === "both", "(held: YouTube Music Both Ways, while Tidal is held off)");
  toasts.length = 0;
  await T.plsChoose("tidal", sv("tidal").dir);        // (the tick box back on: the direction it had)
  ok(sv("ytm").want == null && !T.plsDirty(ctx.S.ed), "Tidal ticked on again: YouTube Music's held Both Ways is taken back");
  ok(toasts.some((m) => /YouTube Music is left as it was/.test(m) && /Tidal writes into it/.test(m)), `...and that's said, with why (${toasts.join(" / ") || "nothing said"})`);
  said = await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ok(!said.length && !calls.length && syncedWith().join() === "tidal", "nothing is sent, and it syncs with Tidal as before");
  // ...and the same when Tidal's stop is changed to one with the sync first
  two(ST.both, ST.off);
  answer = { "#psFirst": { checked: false } };
  await T.plsChoose("tidal", "off"); await T.plsChoose("ytm", "both");
  answer = { "#psFirst": { checked: true } };
  await T.plsChoose("tidal", "copy");                 // (Tidal: To Tidal now, after one more sync both ways)
  ok(sv("ytm").want == null && sv("tidal").want === "copy", "Tidal's stop changed to one after a sync: YouTube Music's held Both Ways is taken back");
  // the tick box turns a link on with the direction it last had: refused if that can't be now
  two(ST.back, ST.off);
  sv("ytm").dir = "both";
  await T.plsChoose("ytm", "both");
  ok(sv("ytm").want == null && toasts.some((m) => /Tidal writes into it/.test(m)), "ticking a link on with a direction another service rules out: refused and said");
  await T.plsChoose("ytm", "back");
  ok(sv("ytm").want == null, "...and To Plex for one never synced isn't held either");

  // C: the other order. YouTube Music's Both Ways stopped and Tidal's started: Tidal comes first in the list, but its
  // call must come second (it was refused while YouTube Music was still linked, which was then stopped: neither)
  two(ST.off, ST.both);
  answer = { "#psFirst": { checked: false } };
  await T.plsChoose("ytm", "off"); await T.plsChoose("tidal", "both");
  said = await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ok(sent() === "ytm/both/unlink | tidal/both/link", `the stop is sent before the start, whatever the services' order (${sent()})`);
  ok(said.every(([good]) => good) && syncedWith().join() === "tidal", `nothing refused, and it ends synced with Tidal (${said.map((s) => s[1]).join("; ")}; synced with: ${syncedWith().join() || "neither"})`);
  // a turn round with Merge First is a stop after a sync too (direction.py links it Both Ways for that one sync)
  two(ST.back, ST.off);
  answer = { "#psMerge": { checked: true } };
  await T.plsChoose("tidal", "copy");
  ok(/Tidal syncs once more first/.test(ways(ctx.S.ed, sv("ytm"), "ytm").both), "Tidal turned round with Merge First: YouTube Music's Both Ways waits for that");
  two(ST.back, ST.off);
  answer = { "#psMerge": { checked: false } };
  await T.plsChoose("tidal", "copy");
  answer = {};
  await T.plsChoose("ytm", "both");
  said = await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ok(sent() === "tidal/direction/preview | tidal/direction | ytm/both/link" && said.every(([good]) => good) && writes(status.ytm, "12") && !writes(status.tidal, "12"),
    `turned round without the merge: both changes go in one Apply (${sent()})`);

  // the same rule kept at the last step: a pair that got past the editor isn't sent half
  two(ST.both, ST.off);
  Object.assign(sv("tidal"), { want: "off", plan: { syncFirst: true } });
  Object.assign(sv("ytm"), { want: "both", plan: {} });
  said = await T.plsApply(T.plsPending(ctx.S.ed), "12");
  const y = said.find((s) => /^YouTube Music/.test(s[1]));
  ok(sent() === "tidal/both/unlink" && y && y[0] === false && /Tidal syncs once more first/.test(y[1]), `a start beside a stop that waits for a sync isn't sent, and it's said (${y ? y[1] : "nothing said"})`);
  ok(syncedWith().join() === "tidal", "...the playlist isn't left synced with neither");
  // the stop itself failing: the start is refused by the server, and the line says the old one still syncs
  two(ST.off, ST.both);
  answer = { "#psFirst": { checked: false } };
  await T.plsChoose("ytm", "off"); await T.plsChoose("tidal", "both");
  const api0 = ctx.api;
  ctx.api = async (url, body) => { if (url === "/api/ytm/both/unlink") { calls.push({ url, body }); throw new Error("YouTube Music didn't answer"); } return api0(url, body); };
  said = await T.plsApply(T.plsPending(ctx.S.ed), "12");
  ctx.api = api0;
  ok(said.length === 2 && said.every(([good]) => !good) && /YouTube Music still syncs as before/.test(said[1][1]) && syncedWith().join() === "ytm",
    `the stop failed: the start is refused (the server's rule), both said, and it still syncs as before (${said.map((s) => s[1]).join("; ")})`);

  // ---- app.js's own Apply to Plex and Cancel (and isDirty), cut out of app.js and run here
  const appSrc = fs.readFileSync(path.join(__dirname, "..", "static", "app.js"), "utf8");
  const cut = (re, what) => { const m = re.exec(appSrc); ok(!!m, `app.js: ${what} found, to run as it is`); return m ? m[0] : ""; };
  const opened = [];
  let songsDirty = false;
  Object.assign(ctx, {
    edDirty: () => songsDirty, diffSummary: () => ({ added: [], removed: [], renamed: false, hidden: 0, reordered: songsDirty }),
    loadPlaylists: async () => {}, setView: () => {}, renderPlaylists: () => {},
    // (as app.js openPlaylist: the playlist read again from Plex - a new editor, its syncs read fresh)
    openPlaylist: async (pid) => { opened.push(String(pid)); ctx.S.ed = { ...ed({ pid: String(pid) }), origTitle: "Small", rows: [], removeHidden: new Set() }; T.plsLoad(); await tickOver(); },
  });
  const tickOver = () => new Promise((r) => setImmediate(r));
  vm.runInContext(cut(/\nfunction isDirty\(\) \{[^\n]*\}\n/, "isDirty") + cut(/\n\$\("#btnRevert"\)\.onclick = async \(\) => \{[\s\S]*?\n\};\n/, "Cancel's handler")
    + cut(/\n\$\("#btnApply"\)\.onclick = async \(\) => \{[\s\S]*?\n\};\n/, "Apply to Plex's handler"), ctx, { filename: "app.js (parts)" });
  const editor = async (tidal, ytm) => {
    status = { tidal, ytm }; calls.length = 0; toasts.length = 0; asked.length = 0; opened.length = 0; songsDirty = false; applyFails = null;
    ctx.S.ed = { ...ed(), origTitle: "Small", expected: "v1", rows: [{ itemId: "i1", t: { ratingKey: "5", artist: "A", title: "T" } }], removeHidden: new Set() };
    T.plsLoad(); await tickOver();
    return ctx.S.ed;
  };
  const notice = () => PAGE["#edNotice"].innerHTML;
  // only its syncs changed: Apply asks in the button's words, writes nothing to the playlist, and says how each went
  let e1 = await editor(ST.off, ST.both);
  ok(sv("ytm").orig.mode === "both" && sv("tidal").orig.mode === "off", "(the editor's Sync section read from the server: YouTube Music Both Ways)");
  answer = { "#psFirst": { checked: false } };
  await T.plsChoose("ytm", "off"); await T.plsChoose("tidal", "both");
  ok(vm.runInContext("isDirty()", ctx) === true, "held sync changes alone make the editor unsaved (isDirty)");
  T.plsRender();
  ok(/Apply or Cancel your changes first/.test(box.innerHTML), "Sync Now waits, and says Apply or Cancel first");
  asked.length = 0; answer = {};
  await PAGE["#btnApply"].onclick();
  ok(asked.length === 1 && asked[0].title === "Apply Sync Changes?" && asked[0].ok === "Apply" && /YouTube Music: stop syncing/.test(asked[0].html) && /Tidal: start, Both Ways/.test(asked[0].html),
    `Apply to Plex with only sync changes asks "Apply Sync Changes?" and lists them (${asked[0]?.title}, ${asked[0]?.ok})`);
  ok(!calls.some((c) => c.url === "/api/apply") && sent() === "ytm/both/unlink | tidal/both/link", `the playlist itself isn't written; the stop goes before the start (${sent()})`);
  ok(/✓ YouTube Music: not synced now/.test(notice()) && /✓ Tidal: Both Ways/.test(notice()) && !/✗/.test(notice()) && /good/.test(PAGE["#edNotice"].className), "the notice says each went through");
  ok(opened.join() === "12" && ctx.S.ed !== e1 && sv("tidal").orig.mode === "both" && sv("ytm").orig.mode === "off" && !T.plsDirty(ctx.S.ed), "the playlist is read again: Tidal Both Ways now, nothing held");
  // songs and syncs together: the playlist is written first; if that fails, no sync change is sent
  e1 = await editor(ST.off, ST.off);
  songsDirty = true; answer = {};
  await T.plsChoose("tidal", "copy");
  await PAGE["#btnApply"].onclick();
  ok(sent() === "apply | tidal/playlists" && asked.some((a) => a.title === "Apply to Plex?"), `songs and a sync changed: the playlist is written, then the sync (${sent()})`);
  e1 = await editor(ST.off, ST.off);
  songsDirty = true; answer = {}; applyFails = "The playlist changed in Plex meanwhile";
  await T.plsChoose("tidal", "copy");
  const dialog0 = ctx.dialog;
  ctx.dialog = async (title, html, o) => (title === "Couldn't Apply" ? (asked.push({ title, html, ok: o?.ok }), null) : dialog0(title, html, o));   // (Close, not Reload)
  await PAGE["#btnApply"].onclick();
  await tickOver();
  ctx.dialog = dialog0;
  ok(sent() === "apply" && asked.some((a) => a.title === "Couldn't Apply") && ctx.S.ed === e1 && T.plsDirty(e1), `the playlist's write refused: no sync change is sent, and the held changes are still there (${sent()})`);
  applyFails = null;
  // Cancel: asks, writes nothing anywhere, and the held sync changes are gone with the rest
  e1 = await editor(ST.both, ST.off);
  answer = { "#psFirst": { checked: true } };
  await T.plsChoose("tidal", "off");
  asked.length = 0; answer = null;                    // (Keep Editing)
  await PAGE["#btnRevert"].onclick();
  ok(asked.length === 1 && asked[0].title === "Discard Changes?" && ctx.S.ed === e1 && T.plsDirty(e1) && !opened.length, "Cancel asks first; Keep Editing keeps the held change");
  answer = {};
  await PAGE["#btnRevert"].onclick();
  ok(!calls.length && opened.join() === "12" && ctx.S.ed !== e1 && !T.plsDirty(ctx.S.ed) && sv("tidal").orig.mode === "both" && syncedWith().join() === "tidal",
    `Cancel: nothing is sent, the playlist is read again, and it syncs as it did (sent: ${sent() || "nothing"})`);

  console.log(`${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL  " + (e.stack || e)); process.exit(1); });
