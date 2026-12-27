"use strict";
// Playlists kept on this PC, the Windows app's PcPlaylists.cs (itself a port of the Android app's PhonePlaylists.kt):
// made in the app, holding songs on the PC and songs from the library (Plex) side by side, in the person's order.
// Kept only here (pc-playlists.json beside settings.json): never sent to the StormAmp server, not copied into Plex.
// A PC song is kept by its id, path and tags (kind "phone", as the page and the Android app call it), a library song as
// the track the page had ("plex"), with the Plex server's id. Ids are "lpl_<n>". Everything runs in PcMusic's turn
// (call), so changes never cross.
const fs = require("fs");
const path = require("path");
const { dataDir } = require("./settings");

const PREFIX = "lpl_";
const MAX_ITEMS = 10000;
const KEEP_OUT = new Set(["local", "uri", "itemId", "playlistItemID", "viewOffset", "uid", "lart", "lalbum", "lartist"]);
const S = (v) => (v == null ? "" : typeof v === "string" ? v : String(v));
const cleanName = (s) => { s = S(s).trim().replace(/\s+/g, " "); return s.length > 120 ? s.slice(0, 120) : s; };
const ci = (a, b) => a.localeCompare(b, undefined, { sensitivity: "accent" });

/** What makes two entries the same song (a playlist doesn't hold one twice). */
function same(e) {
  if (S(e.k) === "phone") return "p:" + (S(e.path) || S(e.id));
  return "x:" + S(e.srv) + ":" + S(e.t && e.t.ratingKey);
}
function label(e) {
  const t = S(e.k) === "plex" ? e.t || {} : e;
  return [S(t.artist), S(t.title)].filter(Boolean).join(" - ") || "A song";
}

class PcPlaylists {
  constructor(music, file) {
    this.music = music;
    this.file = file || path.join(dataDir(), "pc-playlists.json");
    this.data = null;
  }
  get bak() { return this.file + ".bak"; }

  /** The playlists: the file, else (damaged) its .bak, else none yet. One that's there but can't be read just now is
   *  refused, rather than taken for "none": a save after that would put an empty set over both. */
  _load() {
    if (this.data) return this.data;
    const [main, mainBusy] = read(this.file);
    if (main) return (this.data = main);
    if (mainBusy) throw new Error("The playlists on this PC couldn't be read just now: try again in a moment");
    const [bak, bakBusy] = read(this.bak);
    if (bak) return (this.data = bak);
    if (bakBusy) throw new Error("The playlists on this PC couldn't be read just now: try again in a moment");
    return (this.data = { v: 1, next: 1, lists: [] });
  }
  /** Written whole to a new file, then put in place; the one before kept as .bak. */
  _save(d) {
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(d));
    if (!read(tmp)[0]) throw new Error("the playlists couldn't be saved");
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.bak);
    fs.renameSync(tmp, this.file);
    this.data = d;
  }
  _lists() { return this._load().lists; }
  _find(id) { return this._lists().find((p) => S(p.id) === id) || null; }
  _need(id) { const p = this._find(id); if (!p) throw new Error("That playlist isn't on this PC any more"); return p; }

  /** The page's track as an entry to keep, or null if it isn't one that can be (a Tidal song, an audiobook). */
  _entry(t, srv) {
    const rk = S(t.ratingKey);
    if (rk.startsWith("lcl_")) {
      const s = /^\d+$/.test(rk.slice(4)) ? this.music.songById(Number(rk.slice(4))) : null;
      if (!s) return null;
      return { k: "phone", id: s.id, path: s.path, title: s.title, artist: s.artist, albumArtist: s.albumArtist, album: s.album, duration: s.durationMs };
    }
    if (!/^\d{1,12}$/.test(rk) || S(t.tidal) || "book" in t) return null;
    const keep = {}; let n = 0;
    for (const [k, v] of Object.entries(t)) {
      if (KEEP_OUT.has(k) || n >= 40 || v == null || typeof v === "object") continue;
      if (typeof v === "string") { if (v.length <= 500) { keep[k] = v; n++; } }
      else if (typeof v === "number" || typeof v === "boolean") { keep[k] = v; n++; }
    }
    return { k: "plex", srv, t: keep };
  }

  /** An entry as a track to play now, or why it can't be: "gone", "noperm" (no music folder chosen), "server". */
  _track(e, srv, finder) {
    if (S(e.k) === "phone") {
      if (!finder) return [null, "noperm"];
      const s = finder.find(Number(S(e.id)) || 0, S(e.path), S(e.artist), S(e.albumArtist), S(e.title));
      return s ? [require("./pcmusic").songJson(s), ""] : [null, "gone"];
    }
    if (!e.t || typeof e.t !== "object") return [null, "gone"];
    const es = S(e.srv);
    if (srv && es && es !== srv) return [null, "server"];
    return [JSON.parse(JSON.stringify(e.t)), ""];
  }

  _addTo(p, tracks, srv) {
    if (!Array.isArray(p.items)) p.items = [];
    const have = new Set(p.items.map(same));
    let added = 0, dup = 0, cant = 0;
    for (const t of Array.isArray(tracks) ? tracks : []) {
      const e = t && typeof t === "object" ? this._entry(t, srv) : null;
      if (!e) { cant++; continue; }
      const k = same(e);
      if (have.has(k)) { dup++; continue; }
      if (p.items.length >= MAX_ITEMS) { cant++; continue; }
      have.add(k); p.items.push(e); added++;
    }
    return { added, already: dup, cant };
  }

  async _get(id, srv) {
    const p = this._need(id);
    const items = Array.isArray(p.items) ? p.items : [];
    let finder = null;
    if (this.music.granted) { await this.music.songs(); finder = this.music.makeFinder(); }
    const out = []; let found = 0, missing = 0, i = 0;
    for (const e of items) {
      const [t, why] = this._track(e, srv, finder);
      const o = { n: i++, was: same(e), label: label(e), kind: S(e.k) };
      if (t) { o.track = t; found++; } else { o.why = why; missing++; }
      out.push(o);
    }
    return { id, name: S(p.name), items: out, found, missing, updated: p.updated || 0 };
  }

  async call(fn, a) {
    const srv = S(a.srv);
    switch (fn) {
      case "pl.list":
        return this._lists().slice().sort((x, y) => ci(S(x.name), S(y.name))).map((p) => {
          const items = Array.isArray(p.items) ? p.items : [];
          return { id: S(p.id), name: S(p.name), count: items.length, phone: items.filter((x) => S(x.k) !== "plex").length, updated: p.updated || 0 };
        });
      case "pl.get": return this._get(S(a.id), srv);
      case "pl.create": {
        const name = cleanName(a.name); if (!name) throw new Error("The playlist needs a name");
        if (this.music.granted) await this.music.songs();
        const d = this._load(); const next = d.next || 1;
        const id = PREFIX + next;
        const p = { id, name, created: Date.now(), updated: Date.now(), items: [] };
        const r = this._addTo(p, a.tracks, srv);
        d.next = next + 1; d.lists.push(p);
        this._save(d);
        return { ...r, id, name };
      }
      case "pl.add": {
        const p = this._need(S(a.id));
        if (this.music.granted) await this.music.songs();
        const r = this._addTo(p, a.tracks, srv);
        if (r.added > 0) { p.updated = Date.now(); this._save(this._load()); }
        return { ...r, id: S(p.id), name: S(p.name) };
      }
      case "pl.rename": {
        const p = this._need(S(a.id));
        const name = cleanName(a.name); if (!name) throw new Error("The playlist needs a name");
        p.name = name; p.updated = Date.now(); this._save(this._load());
        return { ok: true, name };
      }
      case "pl.delete": {
        const d = this._load(); const p = this._need(S(a.id));
        d.lists = d.lists.filter((x) => x !== p); this._save(d);
        return { ok: true };
      }
      // (by position, and the entry there checked against what the page saw, so a stale page can't take out the wrong one)
      case "pl.remove": case "pl.move": {
        const p = this._need(S(a.id));
        const items = Array.isArray(p.items) ? p.items : [];
        const from = Number.isInteger(a.n) ? a.n : -1;
        if (from < 0 || from >= items.length || same(items[from]) !== S(a.was)) throw new Error("The playlist changed: look again");
        const l = items.slice(); const [e] = l.splice(from, 1);
        if (fn === "pl.move") l.splice(Math.min(l.length, Math.max(0, Number.isInteger(a.to) ? a.to : from)), 0, e);
        p.items = l; p.updated = Date.now(); this._save(this._load());
        return { ok: true };
      }
      default: return { error: "unknown: " + fn };
    }
  }
}

/** [the playlists, or null if there's no file or it isn't one; busy: there, but couldn't be read] */
function read(f) {
  try {
    const o = JSON.parse(fs.readFileSync(f, "utf8"));
    return [o && Array.isArray(o.lists) ? o : null, false];
  } catch (e) {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return [null, false];
    if (e.code === "EACCES" || e.code === "EBUSY" || e.code === "EIO" || e.code === "EPERM") return [null, true];
    return [null, false];   // (not JSON: damaged)
  }
}

module.exports = { PcPlaylists, same };
