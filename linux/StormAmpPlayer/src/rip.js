"use strict";
// Rip CD: the Windows app's own ripper (CdRip, CdRom, AccurateRip, Flac: careful reading, AccurateRip, FLAC made here,
// tags), in the helper's "rip" job (helper.js; linux/helper/Rip.cs) with a Linux CD reader of its own. Started the
// first time the page asks (Rip CD is rare). The page sees the Windows calls (bridge.js rip*); the folder and each
// drive's read offset are kept in this app's settings, as on Windows.
const fs = require("fs");
const path = require("path");
const { HelperJob } = require("./helper");

const FORMATS = ["flac", "alac", "mp3-320", "mp3-v0", "aac-256", "opus-192", "wav"];
const MAX_OFFSET = 3000;
const IDLE = JSON.stringify({ state: "idle" });
const REPORT = /^rip-(\d{8}-\d{6})\.json$/, MAX_REPORTS = 30;

/** The page's request checked as CdRip.Parse checks it, so ripStart can say why not at once (the helper checks again):
 *  "" or why not. */
function why(job, folder) {
  if (!job || typeof job !== "object" || Array.isArray(job)) return "Expected what to rip";
  const S = (v, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const I = (v, d) => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : d);
  const dest = S(job.dest);
  if (dest !== "library" && dest !== "folder") return "Rip to the library or to a folder";
  if (!FORMATS.includes(S(job.format))) return "That isn't a format StormAmp rips to";
  if (dest === "folder") {
    // (exactly CdRip.Parse's rule, which on Linux trims nothing: the page names no folder anyway, only the app's own is used)
    const named = S(job.folder, 400), f = String(folder || "");
    if (!f.startsWith("/") || (named && named !== f)) return "Choose the folder to rip into";
  }
  const seen = new Set();
  const tracks = Array.isArray(job.tracks) ? job.tracks : [];
  for (const t of tracks) {
    const n = I(t && t.n, 0);
    if (n < 1 || n > 99 || !S(t && t.title)) return "Each track needs its number and title";
    if (seen.has(n)) return "A track is there twice";
    seen.add(n);
  }
  if (!tracks.length) return "Choose at least one track";
  const a = job.album && typeof job.album === "object" ? job.album : {};
  if (!S(a.artist) || !S(a.album)) return "The album needs its artist and name";
  if (Math.abs(I(job.offset, 0)) > MAX_OFFSET) return `A drive's read offset is between -${MAX_OFFSET} and +${MAX_OFFSET}`;
  if (!/^sr\d{1,2}$/.test(S(job.drive, 3)) || S(job.drive).length > 3) return "That isn't one of this computer's CD drives";
  return "";
}

class Rip extends HelperJob {
  /** As HelperJob's (started at the first call), and o.set: this app's settings (RipFolder, RipOffsets, rips). */
  constructor(o) {
    super("rip", { ...o, lazy: true });
    this.said = ["Rip CD", "is"];
    this.json = IDLE;
    this.scans = new Map();
    this.scanId = 0;
  }

  get running() { try { return JSON.parse(this.json).state === "reading"; } catch { return false; } }

  line(m) {
    if (m.status && typeof m.status === "object") this._status(JSON.stringify(m.status));
    const asked = Number.isInteger(m.scan) ? m.scan : m.clip;
    if (Number.isInteger(asked)) {
      const w = this.scans.get(asked);
      if (w) { this.scans.delete(asked); w(m.json); }
    }
    if (typeof m.again === "string" && m.again) this.emit("refused", m.again);
    if (typeof m.started === "string") {
      if (m.started === "") this.setOffset(String(m.model || ""), Number(m.offset) || 0);   // (kept for this drive)
      else { this._status(IDLE); this.emit("refused", m.started); }
    }
  }

  /** The track being read left out, by its number (a late press never skips the next one). */
  skip(track) { if (this.child && Number.isInteger(track) && track > 0) this.send({ op: "skip", track }); }

  /** The rip just done, its doubtful tracks read again thoroughly: "" or why not (the helper's own no comes as "refused"). */
  again() {
    if (this.running) return "A CD is being ripped already";
    if (!this.child) return "There's no rip to read again: rip the CD first";
    this.send({ op: "again" });
    return "";
  }

  // ---- how the last rips went: files the helper keeps (CdRip.KeepReport), read here as the page asks at once
  get reportsDir() { return path.join(this.o.dataDir, "rip-reports"); }
  /** [{id, when, album, artist, state, done, failed, skipped, doubtful}], newest first (CdRip.Reports). */
  reports() {
    let names = [];
    try { names = fs.readdirSync(this.reportsDir).filter((n) => REPORT.test(n)).sort().reverse().slice(0, MAX_REPORTS); } catch { }
    const all = [];
    for (const n of names) {
      try {
        const s = JSON.parse(fs.readFileSync(path.join(this.reportsDir, n), "utf8"));
        const o = { id: REPORT.exec(n)[1] };
        for (const k of ["when", "album", "artist", "state", "done", "failed", "skipped", "doubtful"]) o[k] = s[k] ?? null;
        all.push(o);
      } catch { /* (one that can't be read is left out) */ }
    }
    return JSON.stringify(all);
  }
  /** One of them, whole ("" when there isn't one of that id). */
  report(id) {
    if (!REPORT.test(`rip-${id}.json`)) return "";
    try { return fs.readFileSync(path.join(this.reportsDir, `rip-${id}.json`), "utf8"); } catch { return ""; }
  }

  stopped() {
    for (const [, w] of this.scans) w({ error: "Rip CD stopped unexpectedly; look again in a moment" });
    this.scans.clear();
    if (this.running) {
      const st = JSON.parse(this.json);
      this._status(JSON.stringify({ ...st, state: "done", failed: (st.tracks || []).filter((t) => t.state !== "done").length,
        error: "Rip CD stopped unexpectedly. The tracks already done stay." }));
    }
  }

  _status(json) {
    this.json = json;
    this.emit("changed", json);
  }

  // ---- what the page asks for (bridge.js; Bridge.cs's rip* on Windows)
  /** The drives and the disc in each, with each drive's kept offset: a promise (reading a disc takes a moment). */
  scan() {
    this.op("scan", { id: ++this.scanId });
    const id = this.scanId;
    return new Promise((ok) => {
      const t = setTimeout(() => { if (this.scans.delete(id)) ok({ error: "The CD drive didn't answer" }); }, 60e3);
      this.scans.set(id, (json) => {
        clearTimeout(t);
        if (Array.isArray(json)) {
          const offs = this.o.set.RipOffsets || {};
          for (const d of json) if (d && d.model && Number.isInteger(offs[d.model])) d.offset = offs[d.model];
        }
        ok(json);
      });
    });
  }

  /** A few seconds of a track, to be named by its sound (CdRip.Clip): a promise of {audio: base64 WAV} or {error}. */
  clip(drive, track, percent, disc) {
    const id = ++this.scanId;
    try { this.op("clip", { id, drive: String(drive || ""), track: track | 0, percent: percent | 0, disc: String(disc || "") }); }
    catch (e) { return Promise.resolve({ error: e.message }); }
    return new Promise((ok) => {
      const t = setTimeout(() => { if (this.scans.delete(id)) ok({ error: "The CD drive didn't answer" }); }, 60e3);
      this.scans.set(id, (json) => { clearTimeout(t); ok(json || { error: "The CD drive didn't answer" }); });
    });
  }

  /** A rip begun: "" or why not. How it goes: status(), and ppeRip as it changes. */
  start(text) {
    let job;
    try { job = JSON.parse(String(text)); } catch { return "Expected what to rip"; }
    const folder = this.o.set.rips;
    const no = why(job, folder);
    if (no) return no;
    if (this.running) return "A CD is being ripped already";
    try { this.op("start", { job, folder }); } catch (e) { return e.message; }
    // (until the helper's first word: what CdRip.Start shows)
    this._status(JSON.stringify({
      state: "reading", drive: job.drive, dest: job.dest, format: job.format, album: job.album.album, artist: job.album.artist,
      folder: null, pct: 0, at: 0, offset: job.offset | 0, model: String(job.model || ""), ar: { state: job.accuraterip === false ? "off" : "asking" },
      tracks: job.tracks.map((t) => ({ n: t.n, title: t.title, state: "waiting", pct: 0 })).sort((x, y) => x.n - y.n),
    }));
    return "";
  }

  status() { return this.json; }
  cancel() { if (this.child) this.send({ op: "cancel" }); }
  /** The disc out (not while it's being ripped). */
  eject(drive) {
    if (this.running || !/^sr\d{1,2}$/.test(String(drive))) return;
    this.op("eject", { drive: String(drive) });
  }

  /** The drive's read offset kept by its model (as last ripped with, or set from AccurateRip). */
  setOffset(model, offset) {
    if (!model || model.length > 80 || !Number.isInteger(offset) || Math.abs(offset) > MAX_OFFSET) return;
    const s = this.o.set;
    s.RipOffsets = s.RipOffsets && typeof s.RipOffsets === "object" ? s.RipOffsets : {};
    if (s.RipOffsets[model] === offset) return;
    s.RipOffsets[model] = offset;
    try { s.save(); } catch { }
  }
}

module.exports = { Rip, why, FORMATS, IDLE };
