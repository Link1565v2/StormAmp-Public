"use strict";
// Downloaded songs, kept as files in the folder chosen in Settings › This App › Download Folder: the Windows app's
// Downloads.cs (itself a port of the Android app's Downloads.kt), with the same index (downloads.json beside
// settings.json) and the same rules. The page (offline.js) keeps the playlists, artwork, lyrics and records and hands
// the songs' audio to fetch here; each is named by its ratingKey. Fetched one at a time to an unfinished file, carried
// on from where it stopped (Range), up to TRIES times; tries while the server can't be reached don't count, for up to
// 30 minutes.
//
// The rules (Downloads.cs says them at length):
//  - Only a file in the index is ever listed, moved or deleted. Anything else in the folder is left alone.
//  - A file in the index that's gone from the folder (deleted by hand) is taken out of the index. Not while the whole
//    folder is away (a drive unplugged): then the index stays.
//  - With no index for the folder now chosen, every file in it named as StormAmp names its downloads is taken up.
//  - Unfinished downloads ("*.stormamp-part") in the folder are deleted as the app starts.
//  - A download replaces a file of its name only when that file is in the index; any other is someone else's, and
//    that download fails, saying so. A folder change never puts a file over one already there.
//  - A folder change writes down what it's about to do (Moving) before it moves anything, so one cut short is put
//    back, or finished, the next time the app starts.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { EventEmitter } = require("events");
const { dataDir } = require("./settings");
const { UA } = require("./serverapi");

const KEEP_FREE = 500e6;       // below this much free space, a download stops as "storage full"
const TRIES = 6;
const SERVER_WAIT = 30 * 60e3;
const MANIFEST_V = 6;
const PART = ".stormamp-part";

/** A song's ratingKey, or an audiobook file's: "abs-<file>-<book>". */
const safe = (rk) => typeof rk === "string" && rk.length > 0 && rk.length <= 100 && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(rk);
/** A name StormAmp gives a download: a song's number in Plex (digits), or an audiobook file's ("abs-..."). */
const mine = (name) => safe(name) && (/^\d+$/.test(name) || name.startsWith("abs-"));
const partName = (name) => typeof name === "string" && name.endsWith(PART) && name === path.basename(name);
const norm = (p) => { try { return path.resolve(p).replace(/\/+$/, "") || "/"; } catch { return p; } };
const sameFolder = (a, b) => norm(a) === norm(b);
const exists = (p) => { try { fs.statSync(p); return true; } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const tryDelete = (f) => { try { fs.rmSync(f, { force: true }); } catch { } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Full extends Error { constructor() { super("storage full"); } }
class Cancelled extends Error { constructor() { super("stopped"); } }
class Held extends Error { constructor() { super("held"); } }
class Status extends Error {
  constructor(code) { super(`HTTP ${code}`); this.code = code; }
  get passing() { return this.code >= 500 || this.code === 408 || this.code === 429; }
}

/** May this folder be chosen for downloads? Only one that's empty, or holds nothing but StormAmp's own downloads. */
function fitFor(folder) {
  try {
    if (!exists(folder)) return true;
    for (const name of fs.readdirSync(folder)) {
      if (isDir(path.join(folder, name))) return false;
      if (mine(name) || partName(name) || name === ".directory") continue;   // (.directory: KDE's folder settings)
      return false;
    }
    return true;
  } catch { return false; }
}

function mp3Query(q) { return "fmt=mp3&kbps=" + (["320", "256", "192", "128", "96"].includes(q) ? q : "320"); }

class Downloads extends EventEmitter {
  /** baseUrl(): the server's address now; cookie(fresh): Promise of the page's cookie; dir(): the folder chosen. */
  constructor(baseUrl, cookie, dir, { manifestPath, quietMs = 120e3 } = {}) {
    super();
    this.base = baseUrl; this.cookie = cookie; this.dirOf = dir;
    this.manifestPath = manifestPath || path.join(dataDir(), "downloads.json");
    this.quietMs = quietMs;
    this.states = new Map();       // rk -> "queued" | "running" | "done:<size>" | "error:<name>:<message>"
    this.cancelled = new Set();
    this.stopping = new Set();     // cancelled, and the downloader is stopping it now
    this.again = new Map();        // ...and asked for again meanwhile: rk -> quality
    this.queue = [];
    this.pending = 0;
    this.waitingForServer = false;
    this.m = null; this.swept = false;
    this.hold = false; this.busy = false; this._idle = null;
    this.running = false;
  }

  // ------------------------------------------------------------------ the folder
  /** The download folder, made if it isn't there; never when it's away (throws then). */
  get dir() {
    const d = this.dirOf();
    if (isDir(d)) return d;
    if (this._away(d)) throw Object.assign(new Error(`The download folder isn't there just now (${d}): is its drive plugged in?`), { code: "AWAY" });
    fs.mkdirSync(d, { recursive: true });
    return d;
  }
  /** The download folder, to show or open: never throws. */
  get where() { try { return this.dir; } catch { return this.dirOf(); } }
  _away(d) {
    const m = this.m || this._load();
    if (!m || !sameFolder(m.Folder, d) || !m.Names.length) return false;
    const parent = path.dirname(norm(d));
    return !parent || parent === norm(d) || !isDir(parent);
  }

  // ------------------------------------------------------------------ the index
  _load() {
    try {
      const t = fs.readFileSync(this.manifestPath, "utf8");
      if (!t.trim()) return null;
      const m = JSON.parse(t);
      return { Folder: String(m.Folder || ""), Names: Array.isArray(m.Names) ? m.Names.map(String) : [],
        Parts: Array.isArray(m.Parts) ? m.Parts.map(String) : [], Moving: m.Moving || null, V: m.V | 0 };
    } catch { return null; }
  }
  /** Written whole beside it and onto the disk, then put in place in one step. */
  _write() {
    try {
      const tmp = this.manifestPath + ".tmp";
      const fd = fs.openSync(tmp, "w");
      try { fs.writeSync(fd, JSON.stringify(this.m)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      fs.renameSync(tmp, this.manifestPath);
    } catch (e) { this.m = null; throw e; }   // (read again from the last one written, before anything else)
  }
  static _found(dir) {
    try { return fs.readdirSync(dir).filter((n) => mine(n) && isFile(path.join(dir, n))); } catch { return []; }
  }
  /** Unfinished downloads a crash left in a folder deleted; never a file of a folder change still to be put right. */
  static _sweep(dir, m) {
    const moving = new Set(m && m.Moving && m.Moving.Files ? Object.values(m.Moving.Files).map((st) => st && st.Part) : []);
    try { for (const n of fs.readdirSync(dir)) if (n.endsWith(PART) && !moving.has(n)) tryDelete(path.join(dir, n)); } catch { }
  }
  /** The index for the folder now chosen. */
  _current() {
    const dir = this.dir;
    if (!this.m) {
      this.m = this._load();
      if (!this.swept) {
        this.swept = true;
        Downloads._sweep(dir, this.m);
        if (this.m && this.m.Parts.length) {
          for (const n of this.m.Parts) if (partName(n) && this.m.Folder) tryDelete(path.join(this.m.Folder, n));
          this.m.Parts = [];
          this._write();
        }
      }
      if (this.m && this.m.Moving) this._recover(sameFolder(dir, this.m.Moving.To));   // (a folder change cut short)
    }
    if (this.m && sameFolder(this.m.Folder, dir)) {
      if (this.m.V >= MANIFEST_V) return this.m;
      this.m.Names = [...new Set([...this.m.Names.filter(mine), ...Downloads._found(dir)])];
      this.m.V = MANIFEST_V;
      this._write();
      return this.m;
    }
    this.m = { Folder: norm(dir), Names: Downloads._found(dir), Parts: [], Moving: null, V: MANIFEST_V };
    this._write();
    return this.m;
  }
  _owns(rk) { return this._current().Names.includes(rk); }
  _own(rk, yes) {
    const m = this._current();
    if (yes === m.Names.includes(rk)) return;
    if (yes) m.Names.push(rk); else m.Names = m.Names.filter((n) => n !== rk);
    this._write();
  }

  /** The file of a download (in the index), or null. */
  file(rk) {
    if (!safe(rk)) return null;
    try {
      if (!this._owns(rk)) return null;
      const f = path.join(this.dir, rk);
      return isFile(f) ? f : null;
    } catch { return null; }
  }

  // ------------------------------------------------------------------ asked for
  save(rk, quality) {
    if (!safe(rk)) { this.states.set(String(rk), "error:Error:bad track"); return; }
    const now = this.states.get(rk);
    if (now === "queued" || now === "running") {
      if (this.stopping.has(rk)) this.again.set(rk, quality); else this.cancelled.delete(rk);
      return;
    }
    const have = this.file(rk);
    if (have) { this.states.set(rk, "done:" + fs.statSync(have).size); return; }
    this.cancelled.delete(rk); this.again.delete(rk); this.states.set(rk, "queued");
    this.pending++;
    this.emit("changed");
    this.queue.push({ rk, quality });
    this._run();
  }
  saveAll(json, quality) {
    let a; try { a = JSON.parse(json); } catch { return; }
    if (Array.isArray(a)) for (const rk of a) this.save(String(rk), quality);
  }
  /** "running" (or waiting its turn), "done:<size>", "error:<name>:<message>", or "" if never asked for. Once
   *  finished, the answer is given once. */
  status(rk) {
    const s = this.states.get(rk);
    if (s == null) return "";
    if (s === "queued") return "running";
    if (s !== "running") this.states.delete(rk);
    return s;
  }
  statuses(json) {
    let rks; try { rks = JSON.parse(json); } catch { return "{}"; }
    const o = {};
    for (const rk of Array.isArray(rks) ? rks : []) { const s = this.status(String(rk)); if (s !== "running") o[rk] = s; }
    return JSON.stringify(o);
  }
  cancel(rk) { const s = this.states.get(rk); if (s === "running" || s === "queued") { this.cancelled.add(rk); this._kick(); } }
  cancelMany(json) { let a; try { a = JSON.parse(json); } catch { return; } if (Array.isArray(a)) for (const rk of a) this.cancel(String(rk)); }
  cancelAll() { for (const [rk, s] of this.states) if (s === "running" || s === "queued") this.cancelled.add(rk); this._kick(); }
  /** A download deleted: only one StormAmp made (in the index); any other name is refused. */
  delete(rk) {
    if (!safe(rk)) return false;
    try {
      if (!this._owns(rk)) return false;
      const f = path.join(this.dir, rk);
      if (exists(f)) fs.rmSync(f);
    } catch { return false; }
    this._own(rk, false);
    return true;
  }

  /** The downloads there now; one whose file has gone (deleted by hand) leaves the index, unless the folder is away. */
  files() {
    try {
      const dir = this.dirOf();
      if (!isDir(dir)) return [];
      const m = this._current();
      const all = m.Names.filter(safe).map((rk) => {
        let size = -1; try { const st = fs.statSync(path.join(dir, rk)); if (st.isFile()) size = st.size; } catch { }
        return { rk, size };
      });
      const gone = new Set(all.filter((x) => x.size < 0).map((x) => x.rk));
      if (gone.size && isDir(dir)) { m.Names = m.Names.filter((n) => !gone.has(n)); this._write(); }
      return all.filter((x) => x.size >= 0);
    } catch { return []; }
  }
  saved() { return JSON.stringify(this.files().map((x) => x.rk)); }
  savedSizes() { const o = {}; for (const x of this.files()) o[x.rk] = x.size; return JSON.stringify(o); }
  free() { return Math.max(0, freeSpace(this.dirOf()) - KEEP_FREE); }

  // ------------------------------------------------------------------ the downloader
  _taken(rk) {
    if (!this.cancelled.delete(rk)) return false;
    this.stopping.add(rk);
    return true;
  }
  _kick() { if (this._wake) this._wake(); }
  async _run() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        const { rk, quality } = this.queue.shift();
        try {
          for (;;) {
            while (this.hold) await new Promise((r) => (this._released = r));   // (waits out a folder change)
            this.busy = true;
            try {
              if (this._taken(rk)) throw new Cancelled();
              this.states.set(rk, "running");
              this.states.set(rk, "done:" + await this._fetchWithRetries(rk, quality));
              break;
            } catch (e) { if (!(e instanceof Held)) throw e; }    // (stopped for a folder change: again, after it)
            finally { this.busy = false; if (this._idle) { this._idle(); this._idle = null; } }
          }
        } catch (e) {
          if (e instanceof Cancelled) {
            this.stopping.delete(rk);
            if (this.again.has(rk)) {   // (asked for again while it was stopping: back in the queue)
              const q = this.again.get(rk); this.again.delete(rk);
              this.states.set(rk, "queued"); this.pending++; this.queue.push({ rk, quality: q });
            } else this.states.set(rk, "error:AbortError:stopped");
          } else if (e instanceof Full) this.states.set(rk, "error:QuotaExceededError:storage full");
          else this.states.set(rk, "error:Error:" + String(e && e.message || e).replace(/\n/g, " "));
        } finally { this.pending--; this.emit("changed"); }
      }
    } finally { this.running = false; }
  }

  async _fetchWithRetries(rk, quality) {
    // (fetched under a made-up name, noted in the index, and given its own once it's whole)
    const pn = crypto.randomBytes(16).toString("hex") + PART;
    const part = path.join(this.dir, pn);
    this._current().Parts.push(pn); this._write();   // (noted first: cleared up if the app dies)
    try {
      fs.closeSync(fs.openSync(part, "wx"));
      let tries = 0, awaySince = 0, signedAgain = false;
      for (;;) {
        try { return await this._fetch(rk, quality, part); }
        catch (e) {
          if (e instanceof Status && e.code === 401 && !signedAgain) { signedAgain = true; await this.cookie(true); continue; }
          if (e instanceof Cancelled || e instanceof Held || e instanceof Full || e instanceof Clash) throw e;
          if (e instanceof Status && !e.passing) throw e;
          if (!(await this._serverUp())) {
            if (!awaySince) awaySince = Date.now();
            this.waitingForServer = true;
            try { while (Date.now() < awaySince + SERVER_WAIT && !(await this._serverUp())) await this._pause(rk, 5000); }
            finally { this.waitingForServer = false; }
            if (await this._serverUp()) continue;
            throw e;
          }
          awaySince = 0;
          if (++tries >= TRIES) throw e;
          await this._pause(rk, Math.min(30000, 2000 << (tries - 1)));
        }
      }
    } finally {
      tryDelete(part);
      try { const m = this._current(); const i = m.Parts.indexOf(pn); if (i >= 0) { m.Parts.splice(i, 1); this._write(); } } catch { }
    }
  }

  async _pause(rk, ms) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (this._taken(rk)) throw new Cancelled();
      if (this.hold) throw new Held();
      await new Promise((r) => { this._wake = r; setTimeout(r, 250); });
    }
  }

  async _serverUp() {
    try {
      const headers = { "User-Agent": UA }; const c = await this.cookie(false); if (c) headers.Cookie = c;
      const r = await fetch(this.base() + "/api/status", { headers, signal: AbortSignal.timeout(8000), redirect: "manual" });
      try { await r.body?.cancel(); } catch { }
      return r.status < 500;
    } catch { return false; }
  }

  /** One step of a download (the answer starting, or the next piece of the song), looking every quarter second at
   *  whether it's been cancelled, whether the folder is being changed, and whether the server has sent nothing for too
   *  long. Any of those lets the connection go (stop) and throws at once. */
  async _await(step, rk, stop) {
    const until = Date.now() + this.quietMs;
    let done = false, val, err;
    step.then((v) => { done = true; val = v; }, (e) => { done = true; err = e; });
    while (!done) {
      await new Promise((r) => { this._wake = r; setTimeout(r, 250); });
      if (done) break;
      const cancelled = this._taken(rk), held = !cancelled && this.hold;
      if (!cancelled && !held && Date.now() < until) continue;
      stop.abort();
      if (cancelled) throw new Cancelled();
      if (held) throw new Held();
      throw new Error("the server stopped sending");
    }
    if (err) throw err;
    return val;
  }

  async _fetch(rk, quality, part) {
    const dir = this.dir;
    if (freeSpace(dir) < KEEP_FREE) throw new Full();
    const had = exists(part) ? fs.statSync(part).size : 0;
    const url = `${this.base()}/api/stream/${rk}` + (quality !== "original" ? `?${mp3Query(quality)}&whole=1` : "");
    const headers = { "User-Agent": UA, "X-StormAmp-Whole": "1", "Accept-Encoding": "identity" };
    const c = await this.cookie(false); if (c) headers.Cookie = c;
    if (had > 0) headers.Range = `bytes=${had}-`;
    const stop = new AbortController();
    const r = await this._await(fetch(url, { headers, signal: stop.signal, redirect: "follow" }), rk, stop);
    const code = r.status;
    if (code === 416) { fs.truncateSync(part, 0); try { await r.body?.cancel(); } catch { } throw new Error("couldn't carry on: starting again"); }
    if (code < 200 || code > 299) { try { await r.body?.cancel(); } catch { } throw new Status(code); }
    const resumed = had > 0 && code === 206;
    const from = /^bytes (\d+)-/.exec(r.headers.get("content-range") || "");
    if (resumed && (!from || Number(from[1]) !== had)) { fs.truncateSync(part, 0); stop.abort(); throw new Error("carried on from the wrong place: starting again"); }
    let n = resumed ? had : 0;
    const len = Number(r.headers.get("content-length") || 0);
    const expect = len > 0 ? len + (resumed ? had : 0) : -1;
    const fd = fs.openSync(part, resumed ? "a" : "w");
    try {
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await this._await(reader.read(), rk, stop);
        if (done) break;
        fs.writeSync(fd, value);
        n += value.length;
        if (this._taken(rk)) { stop.abort(); throw new Cancelled(); }
        if (this.hold) { stop.abort(); throw new Held(); }
        if (n % (16 * 1024 * 1024) < value.length && freeSpace(dir) < KEEP_FREE) { stop.abort(); throw new Full(); }
      }
    } catch (e) {
      // (no length stated: it's being converted as it's sent, and can't be carried on from part way: the next try
      // asks for it from the start)
      if (expect < 0 && !(e instanceof Cancelled) && !(e instanceof Held)) { try { fs.ftruncateSync(fd, 0); } catch { } }
      throw e;
    } finally { fs.closeSync(fd); }
    if (n === 0) throw new Error("empty file");
    if (expect > 0 && n !== expect) throw new Error(`cut short (${n} of ${expect} bytes)`);
    // (under its own name; in the index before the file is given it)
    const dst = path.join(dir, rk);
    const there = exists(dst), owned = this._owns(rk);
    if (isDir(dst) || (there && !owned)) throw new Clash(rk);
    this._own(rk, true);
    try { fs.renameSync(part, dst); }
    catch (e) { if (!owned) try { this._own(rk, false); } catch { } throw e; }
    return n;
  }

  // ------------------------------------------------------------------ a folder change
  /** The downloads moved to another folder (only the files in the index). The downloader is held first: it stops what
   *  it's fetching, the queue is kept, and it carries on in the new folder after. chosen() puts the new folder in the
   *  settings once every file is there. Resolves how many moved, or throws with everything put back. */
  async moveTo(to, chosen) {
    if (this.hold) throw new Error("The download folder is being changed already");
    this.hold = true;
    this._kick();
    try {
      if (this.busy) {
        const ok = await Promise.race([new Promise((r) => (this._idle = () => r(true))), sleep(30000).then(() => false)]);
        if (!ok) throw new Error("The downloads couldn't be paused just now: try again in a moment, or cancel them first");
      }
      return this._moveHeld(to, chosen);
    } finally {
      this.hold = false;
      if (this._released) { this._released(); this._released = null; }
    }
  }
  _moveHeld(to, chosen) {
    const from = this.dirOf();
    if (!isDir(from) && this._away(from) && !sameFolder(from, to)) {
      fs.mkdirSync(to, { recursive: true });
      if (chosen) chosen();
      return 0;
    }
    const m = this._current();
    fs.mkdirSync(to, { recursive: true });
    if (sameFolder(this.dir, to)) return 0;
    const files = this.files();
    const clash = files.filter((x) => exists(path.join(to, x.rk))).map((x) => x.rk);
    if (clash.length)
      throw new Error(`That folder already has files named as downloads here (${clash.slice(0, 5).join(", ")}${clash.length > 5 ? ", …" : ""}), `
        + "so nothing was moved: choose an empty folder, or move those files out of it first");
    const mv = { To: norm(to), Files: {} };
    for (const x of files) mv.Files[x.rk] = { Part: crypto.randomBytes(16).toString("hex") + PART, Size: x.size };
    m.Moving = mv;
    this._write();
    try {
      for (const x of files) {
        const p = path.join(to, mv.Files[x.rk].Part);
        moveFile(path.join(m.Folder, x.rk), p);
        if (exists(path.join(to, x.rk))) throw new Error(`${x.rk} appeared in that folder meanwhile`);
        fs.renameSync(p, path.join(to, x.rk));
      }
      if (chosen) chosen();
    } catch (e) {
      try { if (!this.m) this.m = this._load(); if (this.m && this.m.Moving) this._recover(false); } catch { }
      throw e;
    }
    this._recover(true);
    return Object.keys(mv.Files).length;
  }
  /** A folder change finished (forward) or undone, from what the index says of it. */
  _recover(forward) {
    const m = this.m, mv = m.Moving;
    const next = { Folder: norm(mv.To), Names: [], Parts: [], Moving: null, V: MANIFEST_V };
    for (const [rk, st] of Object.entries(mv.Files || {})) {
      try {
        if (!safe(rk)) continue;
        const src = path.join(m.Folder, rk), dst = path.join(mv.To, rk);
        const part = partName(st.Part) ? path.join(mv.To, st.Part) : null;
        if (exists(src)) { if (part) tryDelete(part); continue; }   // not moved
        if (part && exists(part)) {
          if (!forward || exists(dst)) { moveFile(part, src); continue; }
          fs.renameSync(part, dst);
        } else if (!isFile(dst) || fs.statSync(dst).size !== st.Size) continue;   // (gone, or not it)
        else if (!forward) { moveFile(dst, src); continue; }
        next.Names.push(rk);
      } catch { /* (left where it is) */ }
    }
    if (forward) this.m = next; else m.Moving = null;
    this._write();
  }
}

class Clash extends Error {
  constructor(rk) { super(`There's a file called ${rk} in the download folder that isn't one of StormAmp's downloads: it's been left as it is. Move it out of that folder, then download again.`); }
}

/** A file moved, across drives too (rename, else copy then delete), never over one that's there. */
function moveFile(from, to) {
  if (exists(to)) throw new Error(`${path.basename(to)} is there already`);
  try { fs.renameSync(from, to); }
  catch (e) {
    if (e.code !== "EXDEV") throw e;
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    fs.rmSync(from);
  }
}

function freeSpace(dir) {
  try { const s = fs.statfsSync(dir); return s.bavail * s.bsize; }
  catch { try { const s = fs.statfsSync(path.dirname(dir)); return s.bavail * s.bsize; } catch { return Number.MAX_SAFE_INTEGER; } }
}

module.exports = { Downloads, fitFor, safe, mine, mp3Query, KEEP_FREE };
