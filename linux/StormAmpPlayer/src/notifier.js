"use strict";
// Notifications on the PC, as the Windows app's Notifier.cs: the person's jobs on the server (/api/notify) every 20 s
// (4 s while one's going), each ended one told once; new releases from followed artists (/api/follow) every 3 hours,
// the first time only noting what's there. Each kind has its own switch (the page's notifyPrefs / setNotify).
const fs = require("fs");
const path = require("path");
const { EventEmitter } = require("events");
const { dataDir } = require("./settings");

const KINDS = [
  ["tidarr", "Tidal downloads"], ["upload", "YouTube Music uploads"], ["sync", "Playlist syncs"],
  ["backup", "Playlist backups"], ["audible", "Audible downloads"], ["readalong", "Read-along text"],
  ["tidalpay", "Pay Back on Tidal"], ["yearvideo", "Year videos"], ["aihelper", "AI Helper"],
];
const OWN = [["releases", "New releases"], ["update", "App updates"]];

const str = (o, k) => (o && typeof o[k] === "string" ? o[k] : "");
const num = (o, k) => (o && typeof o[k] === "number" ? o[k] : 0);

class Notifier extends EventEmitter {
  /** toast(title, text, warn, action): shows one; api: ServerApi. */
  constructor(api, toast) {
    super();
    this.api = api; this.toast = toast;
    this.file = path.join(dataDir(), "notify.json");
    try { this.s = JSON.parse(fs.readFileSync(this.file, "utf8")); } catch { this.s = {}; }
    this.s = { Off: [], Told: [], Last: null, Allowed: [], ...this.s };
    this.nextFollow = 0;
    this.going = "";
    this._timer = null;
  }

  _save() {
    try { fs.writeFileSync(this.file + ".tmp", JSON.stringify(this.s)); fs.renameSync(this.file + ".tmp", this.file); } catch { }
  }

  on_(kind) { return !this.s.Off.includes(kind); }

  /** For the page: {kinds: [{id, name, on}], push: true, pc: true}. */
  prefsJson() {
    const kinds = [];
    for (const [id, name] of KINDS) if (this.s.Allowed.includes(id)) kinds.push({ id, name, on: this.on_(id) });
    for (const [id, name] of OWN) kinds.push({ id, name, on: this.on_(id) });
    return JSON.stringify({ kinds, push: true, pc: true });
  }

  set(kind, on) {
    if (!KINDS.some((k) => k[0] === kind) && !OWN.some((k) => k[0] === kind)) return;
    this.s.Off = this.s.Off.filter((k) => k !== kind);
    if (!on) this.s.Off.push(kind);
    this._save();
    this.poke();
  }

  start() {
    if (this._started) return;
    this._started = true;
    this._schedule(5000);   // (the page signs in first)
  }
  poke() { if (this._started) this._schedule(0); }
  _schedule(ms) { clearTimeout(this._timer); this._timer = setTimeout(() => this._tick(), ms); }

  async _tick() {
    let going = false;
    if (this.api.base) {
      try { going = await this._jobs(); }
      catch { this._setGoing(""); }
      if (Date.now() >= this.nextFollow) {
        try { await this._follow(); this.nextFollow = Date.now() + 3 * 3600e3; }
        catch (e) { this.nextFollow = Date.now() + (e.status === 401 || e.status === 403 ? 3 * 3600e3 : 10 * 60e3); }
      }
    }
    this._schedule(going ? 4000 : 20000);
  }

  async _jobs() {
    const r = await this.api.get("/api/notify");
    const kinds = Array.isArray(r?.kinds) ? r.kinds.map(String) : [];
    if (JSON.stringify(kinds) !== JSON.stringify(this.s.Allowed)) { this.s.Allowed = kinds; this._save(); }
    const going = [];
    let changed = false;
    for (const j of Array.isArray(r?.jobs) ? r.jobs : []) {
      const kind = str(j, "kind"), id = str(j, "id"), state = str(j, "state");
      if (!KINDS.some((k) => k[0] === kind) || !id || !this.on_(kind)) continue;
      if (state === "running") {
        const done = num(j, "done"), total = num(j, "total");
        going.push(str(j, "title") + (total > 0 ? ` (${Math.min(done, total)} of ${total})` : ""));
        continue;
      }
      if (this.s.Told.includes(id)) continue;
      this.s.Told.push(id);
      if (this.s.Told.length > 200) this.s.Told.splice(0, this.s.Told.length - 200);
      changed = true;
      // (one that ended long ago, from before this PC was asking: not news)
      if (num(j, "at") > 0 && Date.now() / 1000 - num(j, "at") > 20 * 60) continue;
      this.toast(str(j, "title"), str(j, "text"), state === "failed", null);
    }
    if (changed) this._save();
    this._setGoing(going.join(" · "));
    return going.length > 0;
  }

  _setGoing(g) {
    if (g === this.going) return;
    this.going = g;
    this.emit("going");
  }

  async _follow() {
    const r = await this.api.get("/api/follow");
    const all = (Array.isArray(r?.news) ? r.news : []).filter((o) => o && typeof o === "object");
    const found = (o) => (typeof o.found === "number" ? Math.floor(o.found * 1000) : 0);
    const newest = all.length ? Math.max(...all.map(found)) : 0;
    if (this.s.Last == null) { this.s.Last = newest; this._save(); return; }   // (the first time: only what's there now)
    const last = this.s.Last;
    if (newest > last) { this.s.Last = newest; this._save(); }
    const fresh = all.filter((o) => o.seen !== true && found(o) > last);
    if (!fresh.length || !this.on_("releases")) return;
    const kind = (o) => ({ SINGLE: "single", EP: "EP" }[str(o, "type")] || "album");
    const svc = (o) => (str(o, "src") === "ytm" ? "YouTube Music" : "Tidal");
    const f = fresh[0];
    if (fresh.length === 1 && f.nowOn === true)
      this.toast(`Now on ${svc(f)}: ${str(f, "artistName")}`, `“${str(f, "title")}”, the ${kind(f)} you heard about, is on ${svc(f)} now`, false, "releases");
    else if (fresh.length === 1)
      this.toast(`New from ${str(f, "artistName")}`, `“${str(f, "title")}”, a new ${kind(f)} on ${svc(f)}`, false, "releases");
    else
      this.toast(`${fresh.length} new releases from artists you follow`,
        fresh.slice(0, 3).map((o) => `${str(o, "artistName")}: ${str(o, "title")}`).join(", ") + (fresh.length > 3 ? "…" : ""), false, "releases");
  }
}

module.exports = { Notifier, KINDS, OWN };
