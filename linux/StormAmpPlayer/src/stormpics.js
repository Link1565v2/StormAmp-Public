"use strict";
// Thunderstorm's From My PC pictures, the Windows app's StormPics.cs: a folder of pictures on this PC, linked in Your
// Pictures. The page (stormpics.js) reads the list from here and each picture at /__pc/storm/<name>, makes them ready
// itself and offers them to the person's other devices over WebRTC on the home network: nothing here talks to anything
// but the page. Each picture's strike points are kept beside it as "<picture>.storm.json". Only the folder's own top
// level, and only JPEG, PNG, WebP and GIF files under MAX_BYTES.
const fs = require("fs");
const path = require("path");

const KINDS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
const MAX_BYTES = 40 * 1024 * 1024;
const MAX_FILES = 60;
const TAIL = ".storm.json";

function ok(name, st) {
  return KINDS.has(path.extname(name).toLowerCase()) && st.isFile() && st.size > 0 && st.size <= MAX_BYTES && !name.startsWith(".");
}

class StormPics {
  constructor(set) { this.set = set; }
  get folder() { return String(this.set.StormFolder || ""); }

  /** {folder, files: [{name, size, mtime, points?}], error?} */
  list() {
    const o = { folder: this.folder, files: [] };
    if (!this.folder) return JSON.stringify(o);
    let names;
    try {
      if (!fs.statSync(this.folder).isDirectory()) throw Object.assign(new Error(), { code: "ENOENT" });
      names = fs.readdirSync(this.folder);
    } catch (e) {
      o.error = e.code === "ENOENT" || e.code === "ENOTDIR" ? `The linked folder isn't there: ${this.folder}` : `The linked folder couldn't be read: ${e.message}`;
      return JSON.stringify(o);
    }
    const files = [];
    for (const n of names) {
      let st; try { st = fs.statSync(path.join(this.folder, n)); } catch { continue; }
      if (ok(n, st)) files.push({ n, st });
    }
    files.sort((a, b) => a.n.localeCompare(b.n, undefined, { sensitivity: "accent" }));
    for (const { n, st } of files.slice(0, MAX_FILES)) {
      const one = { name: n, size: st.size, mtime: Math.floor(st.mtimeMs / 1000) };
      try { one.points = JSON.parse(fs.readFileSync(path.join(this.folder, n) + TAIL, "utf8")); } catch { /* (none, or damaged: as if none) */ }
      o.files.push(one);
    }
    return JSON.stringify(o);
  }

  /** A picture's file, if it's one in the linked folder now (a bare name: never a path elsewhere). */
  fileFor(name) {
    if (!this.folder || !name || name.includes("/") || name.includes("\0") || name.includes("..")) return null;
    const full = path.resolve(this.folder, name);
    if (path.dirname(full) !== path.resolve(this.folder)) return null;
    try { const st = fs.statSync(full); return ok(name, st) ? full : null; } catch { return null; }
  }

  /** Strike points saved beside the picture: {name?, sites: [[x0,y0,x1,y1]...], plain}. */
  savePoints(name, json) {
    const file = this.fileFor(String(name || ""));
    if (!file) return false;
    try {
      const d = JSON.parse(json);
      if (!d || typeof d !== "object") return false;
      const sites = [];
      for (const s of (Array.isArray(d.sites) ? d.sites : []).slice(0, 24))
        if (Array.isArray(s) && s.length === 4) sites.push(s.map((v) => Math.round(Math.min(100, Math.max(0, Number(v) || 0)) * 10) / 10));
      const o = { sites, plain: typeof d.plain === "boolean" ? d.plain : sites.length === 0 };
      const nm = typeof d.name === "string" ? d.name.trim() : "";
      if (nm) o.name = nm.length > 60 ? nm.slice(0, 60) : nm;
      fs.writeFileSync(file + TAIL + ".tmp", JSON.stringify(o, null, 2));
      fs.renameSync(file + TAIL + ".tmp", file + TAIL);
      return true;
    } catch { return false; }
  }

  link(folder) { this.set.StormFolder = folder; this.set.save(); }
  unlink() { this.set.StormFolder = ""; this.set.save(); }
}

module.exports = { StormPics };
