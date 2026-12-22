// Sync on a playlist's edit page (2026-12-18, the owner's ask: "add a small section to manage syncing on the page").
// A folded section under the playlist's name in Edit Mode, with this playlist's links to the services this person
// has (svcKeys: the owner all of them, anyone else only those Settings › People lets them use - nothing wider): each
// one's direction, when it last synced and how that went, a switch to turn it on or off, the direction to change,
// Sync Now, Add Link To…, and Open Full Sync Settings (the service's own page).
// Changes here are held, as the editor holds its song changes: nothing is changed until Apply to Plex (Save), and
// Cancel throws them away with the rest. Whatever has to be asked first (stopping Both Ways, turning one round) is
// asked when it's chosen, and what was chosen is what Save does. It all goes through the same calls the service's
// own page makes (tidalback.js tdModeChange and tdTurn), with the same rules: To Plex and Both Ways only where no
// other service writes into this playlist, and never for a smart playlist. One shared with them only goes To the
// service (2026-12-20, the owner's rule; the server's: direction.py refuse_into): nothing else is listed, and a sync
// into it from before that is paused, to be switched to that or turned off. Sync Now only
// syncs what's saved, so it waits while there are unsaved changes.

const PLS_WAY = { copy: (N) => `To ${N}`, back: () => "To Plex", both: () => "Both Ways" };
const plsName = (k) => SVC[k]?.name || k;
const plsWant = (x) => x.want ?? x.orig.mode;
const plsPid = () => S.ed?.pid || null;

// how this Plex playlist syncs with one service, from its status: off, copy (to it), back (from it), both
function plsMode(st, pid) {
  if (!st || !pid) return { mode: "off" };
  pid = String(pid);
  for (const [lid, L] of Object.entries(st.both?.links || {})) if (String(L.plexId || "") === pid) return { mode: "both", lid, L };
  for (const sid of st.down?.playlists || []) if (String(st.down.results?.[sid]?.plexId || "") === pid) return { mode: "back", sid: String(sid) };
  if ((st.playlists || []).map(String).includes(pid)) return { mode: "copy" };
  return { mode: "off" };
}

function plsLoad() {
  const e = S.ed;
  if (!e) return;
  const keys = svcKeys();
  e.sync = { keys, svcs: {}, loading: keys.length > 0, open: plsOpenPref() };
  plsRender();
  if (!keys.length || S.offline) { e.sync.loading = false; return plsRender(); }
  Promise.all(keys.map((k) => api(`/api/${k}`).then((st) => [k, st, null]).catch((err) => [k, null, err.message]))).then((got) => {
    if (S.ed !== e) return;                         // (moved on meanwhile)
    for (const [k, st, err] of got) {
      const o = plsMode(st, e.pid);
      e.sync.svcs[k] = { st, err, orig: o, want: null, dir: o.mode === "off" ? "copy" : o.mode, plan: null, added: false };
    }
    e.sync.loading = false;
    plsRender();                                    // (not renderEditor: that would hide Apply's ✓ notice, and nothing's held yet)
    if (got.some(([, st]) => plsBusy(st))) plsWatch(e);
  });
}
// (again after Sync Now: only the statuses, the held changes kept - there are none then, Sync Now waits for Save)
async function plsReread(e = S.ed) {
  if (!e?.sync) return;
  const got = await Promise.all(Object.keys(e.sync.svcs).map((k) => api(`/api/${k}`).then((st) => [k, st]).catch(() => [k, null])));
  if (S.ed !== e) return;
  for (const [k, st] of got) {
    const x = e.sync.svcs[k];
    if (!st || !x) continue;
    x.st = st;
    if (x.want == null) { x.orig = plsMode(st, e.pid); x.dir = x.orig.mode === "off" ? x.dir : x.orig.mode; }
  }
  plsRender();
}
let plsTimer = null;
function plsWatch(e, n = 0) {
  clearTimeout(plsTimer);
  if (n > 45) return;                               // (three minutes: then it's left to the service's page)
  plsTimer = setTimeout(async () => {
    if (S.ed !== e || $("#viewEditor").hidden) return;
    await plsReread(e);
    if (S.ed === e && Object.values(e.sync.svcs).some((x) => plsBusy(x.st))) plsWatch(e, n + 1);
  }, 4000);
}
const plsBusy = (st) => !!st && !!(st.running || st.allRunning || st.down?.running || st.both?.running);

function plsOpenPref() { try { return localStorage.getItem("ppe.edSync") === "1"; } catch { return false; } }

// the held changes, one per service: [k, from, to, x]
function plsPending(e = S.ed) {
  if (!e?.sync) return [];
  return Object.entries(e.sync.svcs).filter(([, x]) => x.want != null && x.want !== x.orig.mode).map(([k, x]) => [k, x.orig.mode, x.want, x]);
}
const plsDirty = (e = S.ed) => plsPending(e).length > 0;

// the other services that write into this playlist (To Plex from them, or Both Ways with them), as things stand once saved
const plsWrittenBy = (k, e = S.ed) => Object.entries(e?.sync?.svcs || {}).filter(([j, x]) => j !== k && ["back", "both"].includes(plsWant(x))).map(([j]) => plsName(j));
// (audit 18 Dec: the server's one-writer rule - twoway.py _not_written_elsewhere, direction.py - is judged by what is
// saved at each call, and two held changes aren't done at one moment. So a service that writes into the playlist now
// and is held to stop only after one more sync both ways (Sync Both Ways Once First, or a turn round with Merge
// First) still writes when its call answers: until that sync is done no other service can start writing, and the
// server would refuse it (409). It counts as a writer here, so the pair is never offered, held or sent.)
const PLS_WRITES = ["back", "both"];
const plsSlowStop = (x) => !!x && x.want != null && x.want !== x.orig.mode && !PLS_WRITES.includes(x.want)
  && ((x.orig.mode === "both" && !!x.plan?.syncFirst) || (x.orig.mode === "back" && x.want === "copy" && x.plan?.merge !== false));
const plsStillWrites = (k, e = S.ed) => Object.entries(e?.sync?.svcs || {}).filter(([j, x]) => j !== k && plsSlowStop(x)).map(([j]) => plsName(j));
// a held change that makes this service a writer where it isn't one now
const plsStarts = (x) => !!x && x.want != null && x.want !== x.orig.mode && PLS_WRITES.includes(x.want) && !PLS_WRITES.includes(x.orig.mode);
// a held change that stops this service writing: these are sent first at Apply (plsApply)
const plsStops = (from, to) => PLS_WRITES.includes(from) && !PLS_WRITES.includes(to);

// the directions offered for one service: [value, label, why it can't be]
function plsWays(k, x, e = S.ed) {
  const N = plsName(k), from = x.orig.mode, st = x.st || {};
  const lock = e.isSmart ? "not for a smart playlist" : "";
  const now = plsWrittenBy(k, e).join(" and "), still = plsStillWrites(k, e).join(" and ");
  const by = now ? `${now} writes into it` : still ? `${still} syncs once more first: change this after that` : "";
  const way = (v, no) => [v, PLS_WAY[v](N), no || ""];
  const out = [way("copy")];
  if (e.shared) {                                   // (someone else's: only out of Plex; what it did before, paused)
    if (from === "back" || from === "both") out.push(way(from, "paused"));
    return out;
  }
  // To Plex: turning round one copied there (or as it is); never into a new or a Plex-side one not synced yet
  if (from === "copy" || from === "back" || from === "both")
    out.push(way("back", from === "back" ? "" : by && from !== "both" ? by : from === "copy" && lock ? lock : !st.down ? "not on this server" : ""));
  out.push(way("both", from === "both" ? "" : by ? by : lock || (!st.both ? "not on this server" : "")));
  return out;
}
// why a held (or asked-for) direction can't be, as the list would say it: "" when it can
const plsWhyNot = (k, x, to, e = S.ed) => (to === "off" || to === x.orig.mode) ? "" : (plsWays(k, x, e).find(([v]) => v === to) || [0, 0, "not offered for this playlist"])[2];

// why a sync into someone else's playlist doesn't run (from the server: direction.paused), or null
const plsPaused = (x) => (x?.orig.mode === "both" ? x.orig.L?.paused : x?.orig.mode === "back" ? x.st?.down?.results?.[x.orig.sid]?.paused : null) || null;

const plsShown = (x) => x.orig.mode !== "off" || x.want != null && x.want !== "off" || x.added;

function plsStatus(k, x, pid) {
  const st = x.st, N = plsName(k);
  if (x.err) return `<span class="bad">${esc(x.err)}</span>`;
  if (!st) return "";
  if (!st.signedIn) return `<span class="warn">Not signed in to ${esc(N)}: sign in on its page</span>`;
  const want = plsWant(x);
  if (want !== x.orig.mode) return want === "off" ? `<span class="warn">Stops at Apply: both sides stay as they are</span>`
    : x.orig.mode === "off" ? `<span class="warn">Starts at Apply${pid ? "" : ", once the playlist is made in Plex"}</span>`
    : `<span class="warn">Changes at Apply, from ${esc(PLS_WAY[x.orig.mode](N))}</span>`;   // (audit 18 Dec: said "at Save"; the button is Apply to Plex)
  if (plsPaused(x)) return `<span class="warn">${esc(plsPaused(x).why)}</span>`;
  const when = (at) => at ? ` · synced ${esc(tidalWhen(at))}` : "";
  const err = (r) => r?.error ? `<span class="${r.held ? "warn" : "bad"}">${esc(r.error)}</span> · ` : "";
  const run = plsBusy(st) ? `<span>Syncing…</span> · ` : "";
  if (x.orig.mode === "copy") {
    const r = st.results?.[pid];
    if (!r?.at) return run + `<span class="muted">Not synced yet</span>`;
    return run + err(r) + (r.tracks != null ? `${r.onTidal} of ${plural(r.tracks, "song")} on ${esc(N)}` : "tried") + when(r.at);
  }
  if (x.orig.mode === "back") {
    const r = st.down?.results?.[x.orig.sid];
    if (!r?.at) return run + `<span class="muted">Not synced yet</span>`;
    return run + err(r) + (r.count != null ? `${r.in} of ${plural(r.count, "song")} in Plex` : "tried") + when(r.at);
  }
  if (x.orig.mode === "both") {
    const L = x.orig.L || {}, c = L.counts || {};
    if (L.switching) return `<span class="muted">Syncing both ways once, then changing…</span>`;
    if (!L.at) return run + `<span class="muted">Not synced yet</span>`;
    return run + err(L) + (c.total != null ? `⇄ ${c.both} on both${c.plexOnly ? `, ${c.plexOnly} only in Plex` : ""}${c.svcOnly ? `, ${c.svcOnly} only on ${esc(N)}` : ""}` : "⇄") + when(L.at);
  }
  return "";
}

function plsRender() {
  const box = $("#edSync"), e = S.ed;
  if (!box) return;
  const s = e?.sync;
  if (!s || !s.keys.length) { box.hidden = true; box.innerHTML = ""; return; }
  box.hidden = false;
  const pid = e.pid, dirty = plsDirty(e), anyDirty = isDirty();
  const rows = s.keys.filter((k) => s.svcs[k] && plsShown(s.svcs[k]));
  const arrow = { copy: "→", back: "←", both: "⇄" };
  const brief = s.loading ? "Loading…" : S.offline ? "Needs a connection"
    : rows.length ? rows.map((k) => { const w = plsWant(s.svcs[k]); return w === "off" ? `${plsName(k)} off` : `${plsName(k)} ${arrow[w]}`; }).join(" · ") : "Not synced";
  let body;
  if (S.offline) body = `<p class="muted small">Sync settings need a connection to StormAmp.</p>`;
  else if (s.loading) body = `<p class="muted small">Loading…</p>`;
  else {
    const row = (k) => {
      const x = s.svcs[k], N = plsName(k), want = plsWant(x), on = want !== "off", out = !x.st?.signedIn;
      const ways = plsWays(k, x, e), dir = on ? want : x.dir;
      const nowOk = pid && x.orig.mode !== "off" && !anyDirty && !out && !plsBusy(x.st) && !plsPaused(x);
      const nowWhy = !pid ? "" : plsPaused(x) ? "Paused: only the playlist's owner can sync a service into it" : anyDirty ? "Apply or Cancel your changes first" : plsBusy(x.st) ? "Syncing already" : out ? `Sign in to ${N} first` : `Sync it with ${N} now`;
      return `<li class="ps-row${want !== x.orig.mode ? " ps-changed" : ""}" data-k="${esc(k)}">
        <label class="ps-on" title="${on ? "On: turn it off to stop syncing (both sides stay as they are)" : "Off: turn it on to sync"}"><input type="checkbox" data-ps-on ${on ? "checked" : ""} ${out ? "disabled" : ""}>
          <span class="ps-name">${esc(N)}</span></label>
        <select data-ps-dir aria-label="How it syncs with ${esc(N)}" ${out ? "disabled" : ""}>
          ${ways.map(([v, t, no]) => `<option value="${v}" ${v === dir ? "selected" : ""} ${no ? "disabled" : ""}>${esc(no ? `${t} (${no})` : t)}</option>`).join("")}</select>
        ${x.orig.mode !== "off" ? `<button type="button" class="ghost small" data-ps-now ${nowOk ? "" : "disabled"} title="${esc(nowWhy)}">Sync Now</button>` : ""}
        <button type="button" class="link-btn small" data-ps-page title="Open ${esc(N)}'s page for this playlist">Open</button>
        <div class="ps-st small">${plsStatus(k, x, pid)}</div>
      </li>`;
    };
    const spare = s.keys.filter((k) => s.svcs[k] && !plsShown(s.svcs[k]));
    body = (rows.length ? `<ul class="ps-list">${rows.map(row).join("")}</ul>` : `<p class="muted small">Not synced with ${esc(s.keys.map(plsName).join(" or "))}.</p>`) +
      `<div class="ps-foot">${spare.length ? `<select data-ps-add aria-label="Add Link To"><option value="">Add Link To…</option>${spare.map((k) => {
        const out = !s.svcs[k].st?.signedIn;
        return `<option value="${esc(k)}" ${out ? "disabled" : ""}>${esc(plsName(k))}${out ? " (Sign In on Its Page First)" : ""}</option>`; }).join("")}</select>` : ""}
        <button type="button" class="ghost small" data-ps-full>Open Full Sync Settings</button></div>` +
      (e.shared ? `<p class="muted small ps-note">This is ${esc(e.shared.from)}'s playlist, so it only syncs from Plex to your own services. Only its owner can sync a service into it (To Plex or Both Ways).</p>` : "") +
      (dirty ? `<p class="muted small ps-note">Sync changes are made when you press Apply to Plex; Cancel throws them away.</p>` : "");
  }
  const was = box.querySelector("details");
  const open = was ? was.open : s.open;
  box.innerHTML = `<details ${open ? "open" : ""}><summary><span class="ps-h">Sync</span> <span class="muted small">${esc(brief)}</span>${dirty ? ` <span class="dirty small">unsaved</span>` : ""}</summary>
    <div class="ps-body">${body}</div></details>`;
}

$("#edSync")?.addEventListener("toggle", (ev) => {
  const d = ev.target.closest?.("details");
  if (!d || !S.ed?.sync) return;
  S.ed.sync.open = d.open;
  try { localStorage.setItem("ppe.edSync", d.open ? "1" : "0"); } catch {}
}, true);

// what has to be asked before a change: as the service's own page asks (tdModeChange, tdTurn). Returns the plan, or
// null when they said no.
async function plsAsk(k, x, to) {
  const N = plsName(k), from = x.orig.mode, name = S.ed.title.trim() || "It", st = x.st || {};
  if (plsPaused(x)) return tdPausedAsk(k, from, from === "both" ? x.orig.lid : x.orig.sid, name, to, "Change at Apply");
  if (from === to || from === "off" || (to === "off" && from !== "both")) return {};
  if ((from === "copy" && to === "back") || (from === "back" && to === "copy")) {
    // turned round: what it would do, read first (direction.py preview - only reads)
    let pv;
    try { toast(`Reading “${name}” in Plex and on ${N}…`); pv = await api(`/api/${k}/direction/preview`, { mode: from, id: from === "copy" ? S.ed.pid : x.orig.sid }); $("#toast").hidden = true; }
    catch (err) { toast(err.message, 8000); return null; }
    const src = to === "back" ? N : "Plex", dst = to === "back" ? "Plex" : N;
    const n = (l) => l?.count || 0;
    const ans = await dialog("Turn It Round?", `<p>“${esc(name)}” is copied from ${esc(src)} to ${esc(dst)} once you press Apply to Plex: ${esc(src)} is the master. The same two playlists: nothing is made again.</p>
      <label class="td-check" style="margin:10px 0 6px"><input type="checkbox" id="psMerge" checked> Merge first: sync both ways once, so each side gets the other's songs, then one way</label>
      <p class="small">With the merge: ${plural(n(pv.merge?.toSource), "song")} onto ${esc(src)} first, ${plural(n(pv.merge?.off), "song")} off ${esc(dst)}. Without it: ${plural(n(pv.off), "song")} off ${esc(dst)}.</p>
      ${n(pv.off) >= pv.limit ? `<p class="warn small">That's at least your hold-back (${plural(pv.limit, "song")}), so that sync holds back until you press Sync Anyway on its page.</p>` : ""}
      ${tdPlsOrigin(N, pv.origin)}
      <p class="muted small">Nothing changes until you press Apply to Plex. The service's page shows each song.</p>`, { ok: "Change at Apply" });
    return ans ? { merge: !!ans.querySelector("#psMerge")?.checked, origin: ans.querySelector("#psOrigin")?.value || undefined } : null;
  }
  const c = x.orig.L?.counts || {};
  const first = (what) => `<label class="td-check" style="margin:10px 0 6px"><input type="checkbox" id="psFirst" checked> Sync both ways once first, so both sides match</label><p class="muted small">${what}</p>`;
  const html = from === "both" && to === "off" ? `<p>“${esc(name)}” stops syncing when you press Apply to Plex: it stays in Plex and on ${esc(N)}, but neither is kept in step with the other any more.</p>` +
      first("Without that, each stays as it is now, with any differences.")
    : from === "both" && to === "copy" ? `<p>“${esc(name)}” is copied from Plex to ${esc(N)} once you press Apply to Plex: Plex is the master.</p>` +
      first(`Without that, the ${esc(N)} playlist is made to match Plex at its next sync${c.svcOnly ? `, so the ${plural(c.svcOnly, "song")} only on ${esc(N)} at the last sync come off it` : ""}.`)
    : from === "both" && to === "back" ? `<p>“${esc(name)}” is copied from ${esc(N)} to Plex once you press Apply to Plex: ${esc(N)} is the master.</p>` +
      first(`Without that, the Plex playlist is made to match ${esc(N)} at its next sync${c.plexOnly ? `, so the ${plural(c.plexOnly, "song")} only in Plex at the last sync come out of it` : ""}.`)
    : to === "both" ? `<p>“${esc(name)}” syncs both ways once you press Apply to Plex, in place of ${from === "copy" ? `being copied to ${esc(N)}` : "being copied to Plex"}: a change on either side goes to the other. The first sync puts the two together and takes nothing out.</p>`
    : "";
  if (!html) return {};
  const originAsk = from === "both" && to !== "off" ? tdPlsOrigin(N, to === "copy" ? "plex" : "service", x.orig.L?.origin) : "";
  const ans = await dialog("Change How It Syncs?", html + originAsk + `<p class="muted small">Nothing changes until you press Apply to Plex.</p>`, { ok: to === "off" ? "Stop at Apply" : "Change at Apply" });
  if (!ans) return null;
  return { syncFirst: from === "both" && !!ans.querySelector("#psFirst")?.checked, origin: ans.querySelector("#psOrigin")?.value || undefined };
}
// (tidalback.js tdOriginPick, for a named service rather than the one whose page is open)
function tdPlsOrigin(N, master, now) {
  const pick = now === "plex" || now === "service" ? now : master;
  const opt = (v) => `<option value="${v}" ${v === pick ? "selected" : ""}>${v === "plex" ? "Plex" : esc(N)}${v === master ? " (the master from then on)" : ""}</option>`;
  return `<p class="small" style="margin:10px 0 0"><label for="psOrigin">It came from</label> <select id="psOrigin">${opt(master)}${opt(master === "plex" ? "service" : "plex")}</select></p>
    <p class="muted small">If it ever syncs both ways, the side it came from wins when both sides change its order or name.</p>`;
}

async function plsChoose(k, to, undoEl) {
  const e = S.ed, x = e?.sync?.svcs[k];
  if (!x) return;
  // (audit 18 Dec: a direction the list greys can still be asked for - the tick box turns a link on with the direction
  // it last had, which another service's change since may have ruled out: refused here with the list's own reason)
  const no = plsWhyNot(k, x, to, e);
  if (no) { toast(`${plsName(k)}: ${PLS_WAY[to](plsName(k))} can't be chosen now (${no})`, 8000); plsRender(); return; }
  if (to !== "off") x.dir = to;
  if (to === x.orig.mode) { x.want = null; x.plan = null; }
  else {
    const plan = await plsAsk(k, x, to);
    if (S.ed !== e) return;
    if (!plan) { plsRender(); return; }             // (no: as it was)
    x.want = to; x.plan = plan;
  }
  // (audit 18 Dec: this change may rule out one held on another service - this one ticked on again while that one is
  // held to start Both Ways or To Plex, or this one now stopping only after one more sync. The server would refuse
  // that one at Apply (one writer a playlist), so it's taken back here, and said.)
  const undone = [];
  for (const [j, y] of Object.entries(e.sync.svcs)) {
    if (j === k || !plsStarts(y)) continue;
    const why = plsWhyNot(j, y, y.want, e);
    if (!why) continue;
    undone.push(`${plsName(j)} is left as it was (${why})`);
    y.want = null; y.plan = null; y.dir = y.orig.mode === "off" ? "copy" : y.orig.mode;
  }
  if (undone.length) toast(undone.join("; "), 10000);
  if (undoEl) undoEl.blur?.();
  plsRender();
  renderEditor(false);
}

$("#edSync")?.addEventListener("change", (ev) => {
  const t = ev.target, e = S.ed;
  if (!e?.sync) return;
  if (t.matches("[data-ps-add]")) {
    const k = t.value, x = e.sync.svcs[k];
    if (!x) return;
    x.added = true;
    return plsChoose(k, "copy");
  }
  const k = t.closest(".ps-row")?.dataset.k, x = k && e.sync.svcs[k];
  if (!x) return;
  if (t.matches("[data-ps-on]")) return plsChoose(k, t.checked ? x.dir : "off");
  if (t.matches("[data-ps-dir]")) {
    if (plsWant(x) === "off") { x.dir = t.value; return plsRender(); }   // (off: the direction it would have when turned on)
    return plsChoose(k, t.value, t);
  }
});

$("#edSync")?.addEventListener("click", async (ev) => {
  const b = ev.target.closest("button");
  const e = S.ed;
  if (!b || !e?.sync) return;
  if (b.matches("[data-ps-full]")) {
    const k = Object.keys(e.sync.svcs).find((j) => plsShown(e.sync.svcs[j])) || lastSvc();
    return plsOpenPage(k, null);
  }
  const k = b.closest(".ps-row")?.dataset.k, x = k && e.sync.svcs[k];
  if (!x) return;
  if (b.matches("[data-ps-page]")) {
    const o = x.orig;
    return plsOpenPage(k, !e.pid ? null : o.mode === "both" ? `both:${o.lid}` : o.mode === "back" ? `from:${o.sid}` : String(e.pid));
  }
  if (b.matches("[data-ps-now]")) {
    if (isDirty()) return toast("Apply or Cancel your changes first: Sync Now syncs what's saved");
    b.disabled = true;
    const o = x.orig, mid = S.playlists.find((p) => String(p.id) === String(e.pid))?.machineId || x.st?.machineId;
    try {
      if (o.mode === "copy") await api(`/api/${k}/sync`, { ids: [String(e.pid)], machineId: mid });
      else if (o.mode === "back") await api(`/api/${k}/from/sync`, { ids: [o.sid] });
      else if (o.mode === "both") await api(`/api/${k}/both/sync`, { ids: [o.lid] });
      toast(`Syncing “${e.title.trim()}” with ${plsName(k)}…`);
      await plsReread(e);
      plsWatch(e);
    } catch (err) { b.disabled = false; toast(err.message, 8000); }
  }
});

// the service's own page: this playlist's, or its overview. Unsaved changes asked about first, as any page change does.
async function plsOpenPage(k, id) {
  if (!(await confirmLeave())) return;
  S.ed = null;                                      // (already asked: setApp doesn't ask again, nor reopen it here)
  await setApp(k, true);
  if (S.app !== k) return;
  if (id) openTidalSongs(id);
  else { S.tdPid = null; setView("viewTidal"); renderPlaylists(); }
}

// Save: the held changes made, one service after another, by the calls the service's own page makes. pid is the Plex
// playlist's (a new one's once Plex has made it). Returns what happened, in words: [ok, line]
async function plsApply(pending, pid) {
  const out = [];
  pid = String(pid);
  const ids = (list, add, drop) => [...new Set([...(list || []).map(String).filter((x) => x !== drop), ...(add ? [add] : [])])];
  // (audit 18 Dec: the server lets one service write into a Plex playlist and judges each call by what's saved at
  // that moment. So the changes that stop a writer go first - in the services' own order the new writer's call was
  // refused while the old one was still linked, and the old one was then stopped: synced with neither. And a start
  // isn't sent at all while another service's stop in this same Apply only happens after one more sync (the link is
  // still there when its call answers): the editor doesn't offer that pair, this is the same rule kept at the last step.)
  const order = [...pending.filter(([, from, to]) => plsStops(from, to)), ...pending.filter(([, from, to]) => !plsStops(from, to))];
  const failed = [];                                  // (the services whose stop didn't go through)
  for (const [k, from, to, x] of order) {
    const N = plsName(k), p = x.plan || {};
    const wait = plsStarts(x) ? order.filter(([j, , , y]) => j !== k && plsSlowStop(y)).map(([j]) => plsName(j)) : [];
    if (wait.length) { out.push([false, `${N}: not changed (${wait.join(" and ")} syncs once more first: change ${N} here after that)`]); continue; }
    try {
      const st = await api(`/api/${k}`);         // (read fresh: the lists are sent whole)
      const mid = S.playlists.find((q) => String(q.id) === pid)?.machineId || st.machineId;
      if (from === "both") await api(`/api/${k}/both/unlink`, { id: x.orig.lid, then: to === "off" ? null : to, syncFirst: !!p.syncFirst, origin: p.origin });
      else if ((from === "copy" && to === "back") || (from === "back" && to === "copy"))
        await api(`/api/${k}/direction`, { mode: from, id: from === "copy" ? pid : x.orig.sid, merge: p.merge !== false, origin: p.origin, machineId: mid });
      else if (to === "both") await api(`/api/${k}/both/link`, from === "back" ? { svcId: x.orig.sid } : { plexId: pid });
      else if (from === "back") await api(`/api/${k}/from/playlists`, { ids: ids(st.down?.playlists, null, x.orig.sid), nightly: st.down?.nightly ?? true });
      else await api(`/api/${k}/playlists`, { ids: ids(st.playlists, to === "copy" ? pid : null, pid), machineId: mid, nightly: st.nightly });
      // (audit 18 Dec: with the sync first it isn't stopped yet when the call answers, and that sync may still fail)
      out.push([true, to === "off" ? (from === "both" && p.syncFirst ? `${N}: syncing both ways once more, then not synced (its row says how that goes)` : `${N}: not synced now (both sides stay as they are)`)
        : `${N}: ${PLS_WAY[to](N)}${p.syncFirst || p.merge ? ", after one sync both ways" : ""}`]);
    } catch (err) {
      if (plsStops(from, to)) failed.push(N);
      // (a start refused because the stop before it failed: said plainly that it syncs as it did)
      out.push([false, `${N}: not changed (${err.message})${plsStarts(x) && failed.length && err.status === 409 ? `. ${failed.join(" and ")} still syncs as before` : ""}`]);
    }
  }
  return out;
}

// for Apply to Plex's question: what Save does to the syncs
function plsSummaryHtml(e = S.ed) {
  const p = plsPending(e);
  if (!p.length) return "";
  return `<p>Sync changes:</p><ul>${p.map(([k, from, to]) => `<li>${esc(plsName(k))}: ${to === "off" ? "stop syncing" : from === "off" ? `start, ${esc(PLS_WAY[to](plsName(k)))}` : `${esc(PLS_WAY[from](plsName(k)))} → ${esc(PLS_WAY[to](plsName(k)))}`}</li>`).join("")}</ul>`;
}
