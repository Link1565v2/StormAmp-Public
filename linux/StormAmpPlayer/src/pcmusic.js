"use strict";
// Music on this PC, the Windows app's PcMusic.cs (itself a port of the Android app's LocalMusic.kt): the songs in the
// folders the person has chosen (never the whole PC), and the .m3u/.m3u8 playlists in them. Kept on the PC, always:
// nothing here (names, paths, tags, what's played) goes to the StormAmp server. The page asks through the bridge
// (localCall, answered by ppeLocalDone), plays a song from /__pc/l/<id> (main.js serves it from the file), and
// local.js's guard stops any request that carries one.
//
// A song is a queue track like the library's, with ratingKey "lcl_<id>" (its path's hash), "local": true and "uri"
// (its /__pc/l/ link). Tags are read once (tags.js) and kept (pc-music.json), read again only for a file that's changed.
// The folders are walked a little at a time, so the window never waits on a big one.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { dataDir } = require("./settings");
const { readTags } = require("./tags");
const TF = require("./textfold");
const { PcPlaylists } = require("./pcplaylists");

const PREFIX = "lcl_";
const EXTS = new Set([".mp3", ".flac", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".wav", ".webm"]);
const FOLDER_ART = ["cover.jpg", "folder.jpg", "front.jpg", "cover.png", "folder.png", "albumart.jpg", "Cover.jpg", "Folder.jpg", "Front.jpg"];
const DISC_DIR = /^(cd|dis[ck])\s*\d+$/i;

/** A path's id: its hash, below 2^53 (a number the page keeps exactly). (Not lower-cased, as Windows does: Linux
 *  names are case-sensitive, so two files can differ only by case.) */
function idOf(s) {
  const h = crypto.createHash("sha1").update(String(s), "utf8").digest();
  return Number(h.readBigUInt64LE(0) & ((1n << 53n) - 1n));
}

const key = (name) => (name ? name.toLowerCase() : "~");
const sortName = (s) => (/^the /i.test(s) ? s.slice(4) : s);
const ci = (a, b) => a.localeCompare(b, undefined, { sensitivity: "accent" });
const who = (s) => s.albumArtist || s.artist;
const inAlbum = (a, b) => (a.disc - b.disc) || (a.track - b.track) || ci(a.title, b.title);
const url = (id) => "/__pc/l/" + id;

function songJson(s) {
  return { ratingKey: PREFIX + s.id, local: true, uri: url(s.id), title: s.title, artist: s.artist || "Unknown Artist", album: s.album,
    lalbum: String(s.albumId), lartist: key(who(s)), lart: String(s.id), duration: s.durationMs, track: s.track, disc: s.disc, year: s.year };
}
function albumJson(id, list) {
  const first = [...list].sort(inAlbum)[0];
  const artists = new Set(list.map(who)).size;
  return { key: String(id), title: first.album || "Unknown Album", artist: artists > 1 ? "Various Artists" : who(first) || "Unknown Artist",
    lartist: key(who(first)), year: Math.max(...list.map((x) => x.year)), tracks: list.length,
    duration: list.reduce((a, x) => a + x.durationMs, 0), lart: String(first.id) };
}
function artistJson(l) {
  return { key: key(who(l[0])), name: who(l[0]) || "Unknown Artist", albums: new Set(l.map((x) => x.albumId)).size, tracks: l.length, lart: String(l[0].id) };
}
function groupBy(list, f) { const m = new Map(); for (const x of list) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; }
const albumsJson = (list) => [...groupBy(list, (s) => s.albumId)].map(([id, l]) => albumJson(id, l)).sort((a, b) => ci(sortName(a.title), sortName(b.title)));

/** "a/./b/../c" → "a/c" (a ".." past the start is dropped), with "/" between. */
function tidy(p) {
  const parts = [];
  for (const s of String(p).replace(/\\/g, "/").split("/")) { if (s === "" || s === ".") continue; if (s === "..") parts.pop(); else parts.push(s); }
  return parts.join("/");
}
const normP = (p) => tidy(p).toLowerCase();

/** Text from a playlist's bytes: UTF-8, else UTF-16 by its mark, else Latin-1. */
function decode(b) {
  if (b.length >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff))) {
    const c = Buffer.from(b.subarray(2, 2 + ((b.length - 2) & ~1)));
    if (b[0] === 0xfe) c.swap16();
    return c.toString("utf16le");
  }
  const off = b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b.subarray(off)); }
  catch { return b.subarray(off).toString("latin1"); }
}

class Index {
  static tags(artist, title) { return String(artist).trim().toLowerCase() + "\0" + String(title).trim().toLowerCase(); }
  constructor(all) {
    this.byPath = new Map(); this.byName = new Map(); this.byTags = new Map();
    const add = (m, k, s) => { if (!m.has(k)) m.set(k, []); m.get(k).push(s); };
    for (const s of all) {
      const p = normP(s.path);
      this.byPath.set(p, s);
      add(this.byName, p.slice(p.lastIndexOf("/") + 1), s);
      add(this.byTags, Index.tags(s.artist, s.title), s);
      if (s.albumArtist) add(this.byTags, Index.tags(s.albumArtist, s.title), s);
    }
  }
  one(k) { const l = this.byTags.get(k); if (!l) return null; const u = [...new Map(l.map((x) => [x.id, x])).values()]; return u.length === 1 ? u[0] : null; }
}

/** A kept song found again (pcplaylists.js): by its id if it's still the same file, else its path, else its artist and
 *  title if just one song has them. */
class Finder {
  constructor(byId, all) { this.byId = byId; this.idx = new Index(all); }
  find(id, p, artist, albumArtist, title) {
    const s = this.byId.get(Number(id));
    if (s && (!p || s.path === p)) return s;
    if (p) { const x = this.idx.byPath.get(normP(p)); if (x) return x; }
    for (const w of [...new Set([artist, albumArtist].filter(Boolean))]) { const x = this.idx.one(Index.tags(w, title)); if (x) return x; }
    return null;
  }
}

class PcMusic {
  /** set: Settings; shrink(buffer, size): a JPEG Buffer of a picture, at most size across, or null. */
  constructor(set, shrink) {
    this.set = set; this.shrink = shrink;
    this.songs_ = null; this.byId = new Map(); this.scannedAt = 0; this.stale = false;
    this.plFiles = []; this.known = new Map(); this.noArt = new Set();
    this.scanning = null;
    this.cachePath = path.join(dataDir(), "pc-music.json");
    this.playlists = new PcPlaylists(this);
    this.work = Promise.resolve();
  }

  get granted() { return (this.set.MusicFolders || []).some((f) => { try { return fs.statSync(f).isDirectory(); } catch { return false; } }); }

  /** The songs in the chosen folders: looked at again after 5 minutes (in the background, the list before used
   *  meanwhile), or now if fresh. */
  async songs(fresh = false) {
    if (!this.granted) return [];
    let have = this.songs_;
    if (!have) { have = this._loadCache(); if (have) { this._keep(have, false); this.scannedAt = 0; } }
    if (this.stale) { fresh = true; this.stale = false; }
    if (have && !fresh) {
      if (Date.now() - this.scannedAt > 5 * 60e3 && !this.scanning) {
        this.scannedAt = Date.now();
        this.scanning = this._scan(this.songs_).then((got) => this._keep(got)).catch(() => {}).finally(() => { this.scanning = null; });
      }
      return have;
    }
    if (this.scanning) await this.scanning.catch(() => {});
    const got = await this._scan(this.songs_);
    this._keep(got);
    return got;
  }
  _keep(got, save = true) {
    const by = new Map(); for (const s of got) by.set(s.id, s);
    this.byId = by; this.songs_ = got; this.scannedAt = Date.now();
    if (save) { try { fs.writeFileSync(this.cachePath + ".tmp", JSON.stringify({ songs: got, playlists: this.plFiles })); fs.renameSync(this.cachePath + ".tmp", this.cachePath); } catch { } }
  }
  _loadCache() {
    try {
      const d = JSON.parse(fs.readFileSync(this.cachePath, "utf8"));
      if (!Array.isArray(d.songs)) return null;
      this.plFiles = Array.isArray(d.playlists) ? d.playlists : [];
      return d.songs;
    } catch { return null; }
  }
  /** A song by its id, from what's known now (never waits for a scan). */
  songById(id) { return this.byId.get(Number(id)) || null; }
  /** The file for /__pc/l/<id>: only a song found in a chosen folder. */
  fileFor(id) {
    if (!this.songs_) { const c = this._loadCache(); if (c) this._keep(c, false); }
    const s = this.songById(id);
    try { return s && fs.statSync(s.path).isFile() ? s.path : null; } catch { return null; }
  }

  async _scan(before) {
    const old = new Map((before || []).map((s) => [s.path, s]));
    const out = [], seen = new Set(), pls = [];
    let n = 0;
    for (const root of [...(this.set.MusicFolders || [])]) {
      for await (const f of walk(root)) {
        if (++n % 25 === 0) await new Promise((r) => setImmediate(r));   // (the window's turn)
        const ext = path.extname(f).toLowerCase();
        if (ext === ".m3u" || ext === ".m3u8") { pls.push(f); continue; }
        if (!EXTS.has(ext) || seen.has(f)) continue;
        seen.add(f);
        let st; try { st = await fs.promises.stat(f); } catch { continue; }
        const mt = Math.floor(st.mtimeMs);
        const was = old.get(f);
        if (was && was.size === st.size && was.mtime === mt) { out.push(was); continue; }
        out.push(read(f, st.size, mt));
      }
    }
    this.plFiles = pls;
    return out;
  }

  // ------------------------------------------------------------------ as the page asks
  async artistsJson() {
    return [...groupBy(await this.songs(), (s) => key(who(s))).values()].sort((a, b) => ci(sortName(who(a[0])), sortName(who(b[0])))).map(artistJson);
  }
  async artistPage(k) {
    const all = await this.songs();
    const own = all.filter((s) => key(who(s)) === k), also = all.filter((s) => key(who(s)) !== k && key(s.artist) === k);
    const name = (own[0] && who(own[0])) || (also[0] && also[0].artist) || "";
    return { key: k, name: name || "Unknown Artist", albums: albumsJson(own), tracks: [...own, ...also].sort((a, b) => ci(a.title, b.title)).map(songJson) };
  }
  async albumPage(k) {
    const id = Number(k);
    const list = (await this.songs()).filter((s) => s.albumId === id).sort(inAlbum);
    if (!list.length) return { error: "That album isn't on this PC any more" };
    return { album: albumJson(id, list), tracks: list.map(songJson) };
  }
  /** Library search's PC part: artists, albums and songs whose names have every word. */
  async search(q, n) {
    const words = TF.words(q || "");
    if (!words.length || !this.granted) return { artists: [], albums: [], tracks: [], totals: [0, 0, 0] };
    const all = await this.songs();
    const has = (...t) => { const h = TF.hay(...t); return words.every((w) => TF.wordIn(h, w)); };
    const starts = (s) => (TF.fold(s).startsWith(words[0]) ? 0 : 1);
    const artists = [...groupBy(all, (s) => key(who(s))).values()].filter((l) => has(who(l[0])))
      .sort((a, b) => (starts(who(a[0])) - starts(who(b[0]))) || ci(who(a[0]), who(b[0])));
    const albums = [...groupBy(all, (s) => s.albumId).values()].filter((l) => has(l[0].album, who(l[0]))).map((l) => albumJson(l[0].albumId, l))
      .sort((a, b) => (starts(a.title) - starts(b.title)) || ci(a.title, b.title));
    const tracks = all.filter((s) => has(s.title, s.artist, s.album, s.albumArtist)).sort((a, b) => (starts(a.title) - starts(b.title)) || ci(a.title, b.title));
    return { artists: artists.slice(0, 10).map(artistJson), albums: albums.slice(0, 20), tracks: tracks.slice(0, n).map(songJson),
      totals: [artists.length, albums.length, tracks.length] };
  }

  // ------------------------------------------------------------------ playlists (.m3u, .m3u8) in the chosen folders
  async playlistFiles() {
    await this.songs();
    const list = this.plFiles.map((f) => ({ id: "f" + idOf(f).toString(16), title: path.basename(f, path.extname(f)), where: this._shortWhere(path.dirname(f)), path: f }))
      .sort((a, b) => ci(a.title, b.title));
    for (const p of list) this.known.set(p.id, p);
    return list;
  }
  _shortWhere(dir) {
    for (const r of this.set.MusicFolders || []) {
      const root = r.replace(/\/+$/, "");
      if (dir === root || dir.startsWith(root + "/")) {
        const rest = dir.slice(root.length).replace(/^\/+/, "");
        const name = path.basename(root) || root;
        return rest ? name + "/" + rest : name;
      }
    }
    return dir;
  }
  async playlistJson(id) {
    const pl = this.known.get(id) || (await this.playlistFiles()).find((p) => p.id === id);
    if (!pl) return { error: "That playlist isn't on this PC any more" };
    let bytes;
    try {
      const fd = fs.openSync(pl.path, "r");
      try { const len = Math.min(fs.fstatSync(fd).size, 8e6); bytes = Buffer.alloc(len); fs.readSync(fd, bytes, 0, len, 0); } finally { fs.closeSync(fd); }
    } catch (e) { return { error: `Couldn't read “${pl.title}”: ${e.message}` }; }
    const idx = new Index(await this.songs());
    const baseDir = path.dirname(pl.path);
    const items = []; let hint = null, found = 0, missing = 0, n = 0;
    for (const raw of decode(bytes).split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("#")) {
        if (/^#EXTINF:/i.test(line)) {
          const rest = line.slice(8), comma = rest.indexOf(",");
          const head = (comma >= 0 ? rest.slice(0, comma) : rest).trim().split(" ")[0];
          hint = { secs: Number.isFinite(parseFloat(head)) ? Math.floor(parseFloat(head)) : -1, text: comma >= 0 ? rest.slice(comma + 1).trim() : "" };
        }
        continue;
      }
      const [how, t] = resolve(line, baseDir, idx, hint);
      const o = { n: ++n, entry: line };
      if (hint && hint.text) o.label = hint.text;
      if (t) { o.track = t; o.how = how; found++; } else missing++;
      items.push(o);
      hint = null;
    }
    return { id: pl.id, title: pl.title, where: pl.where, items, found, missing };
  }

  // ------------------------------------------------------------------ covers
  /** A song's cover as a JPEG kept in the app's own folder (the picture in the file, else the album folder's
   *  cover.jpg/folder.jpg), or null. */
  art(id, size) {
    const dir = path.join(dataDir(), "art"); fs.mkdirSync(dir, { recursive: true });
    const s = this.songById(id); if (!s) return null;
    const name = `lm_${s.id}_${size}_${s.mtime % 1000000}.jpg`;
    const f = path.join(dir, name);
    try { return fs.readFileSync(f); } catch { }
    if (this.noArt.has(name)) return null;
    let pic = null;
    if (s.pic) { try { pic = readTags(s.path, { wantPicture: true }).picture; } catch { } }
    if (!pic) {
      for (const n of FOLDER_ART) { try { pic = fs.readFileSync(path.join(path.dirname(s.path), n)); break; } catch { } }
    }
    const jpg = pic ? this.shrink(pic, size) : null;
    if (!jpg) { this.noArt.add(name); return null; }
    try { fs.writeFileSync(f + ".tmp", jpg); fs.renameSync(f + ".tmp", f); } catch { }
    return jpg;
  }
  /** A song's cover for the player bar (bridge localArt): a data: address, or "". */
  artUrl(id, size) {
    const b = /^\d+$/.test(String(id)) ? this.art(Number(id), Math.min(480, Math.max(48, size | 0))) : null;
    return b ? "data:image/jpeg;base64," + b.toString("base64") : "";
  }

  // ------------------------------------------------------------------ the page's questions
  foldersJson() { return (this.set.MusicFolders || []).map((f) => ({ uri: f, name: f })); }
  addFolder(p) {
    p = path.resolve(p);
    if (!(this.set.MusicFolders || []).includes(p)) { this.set.MusicFolders = [...(this.set.MusicFolders || []), p]; this.set.save(); }
  }
  removeFolder(p) { this.set.MusicFolders = (this.set.MusicFolders || []).filter((f) => f !== p); this.set.save(); }
  forget() { this.stale = true; }

  /** What the page asked (bridge localCall): one at a time, so a playlist isn't read while it's changed. Resolves JSON. */
  call(fn, arg) {
    const run = this.work.then(() => this._answer(fn, arg));
    this.work = run.catch(() => {});
    return run;
  }
  /** Run in turn with the page's questions. */
  onTurn(f) { const run = this.work.then(f); this.work = run.catch(() => {}); return run; }

  async _answer(fn, arg) {
    try {
      let a; try { a = JSON.parse(arg || "{}") || {}; } catch { a = {}; }
      let r;
      if (fn.startsWith("pl.")) r = await this.playlists.call(fn, a);
      else if (fn !== "status" && !this.granted) r = { error: "denied" };
      else switch (fn) {
        case "status": r = { granted: this.granted, asked: this.granted, search: !!this.set.LocalSearch, folders: this.foldersJson(),
          count: this.granted ? (await this.songs()).length : 0, pc: true }; break;
        case "rescan": r = { count: (await this.songs(true)).length }; break;
        case "artists": r = await this.artistsJson(); break;
        case "artist": r = await this.artistPage(String(a.key || "")); break;
        case "albums": r = albumsJson(await this.songs()); break;
        case "album": r = await this.albumPage(String(a.key || "")); break;
        case "tracks": r = (await this.songs()).slice().sort((x, y) => ci(x.title, y.title)).map(songJson); break;
        case "search": r = await this.search(String(a.q || ""), Number(a.n) || 50); break;
        case "playlists": r = (await this.playlistFiles()).map((p) => ({ id: p.id, title: p.title, where: p.where })); break;
        case "playlist": r = await this.playlistJson(String(a.id || "")); break;
        case "art": {
          const size = Math.min(480, Math.max(48, Number(a.size) || 120)); r = {};
          for (const x of (Array.isArray(a.ids) ? a.ids : []).slice(0, 200)) {
            const id = String(x);
            const b = /^\d+$/.test(id) ? this.art(Number(id), size) : null;
            r[id] = b ? "data:image/jpeg;base64," + b.toString("base64") : "";
          }
          break;
        }
        case "removeFolder": this.removeFolder(String(a.uri || "")); this.stale = true; r = { ok: true }; break;
        default: r = { error: "unknown: " + fn };
      }
      return JSON.stringify(r);
    } catch (e) { return JSON.stringify({ error: e.message }); }
  }

  makeFinder() { return new Finder(this.byId, this.songs_ || []); }
}

function read(f, size, mtime) {
  const t = readTags(f);
  const s = { id: idOf(f), path: f, size, mtime, title: t.title, artist: t.artist, albumArtist: t.albumArtist, album: t.album,
    albumId: 0, durationMs: t.durationMs, track: t.track, disc: t.disc, year: t.year, pic: t.pic };
  if (!s.title) s.title = path.basename(f, path.extname(f));
  // an album: its name and the folder it's in (a "CD 2" folder counted as its parent)
  let dir = path.dirname(f);
  if (DISC_DIR.test(path.basename(dir))) dir = path.dirname(dir);
  s.albumId = idOf((s.album || "~") + "\n" + dir);
  return s;
}

/** Every file under a folder (hidden ones left out), quietly past the ones that can't be read; a folder linked twice
 *  is walked once. */
async function* walk(root) {
  const seen = new Set();
  const stack = [root];
  while (stack.length) {
    const d = stack.pop();
    let real; try { real = await fs.promises.realpath(d); } catch { continue; }
    if (seen.has(real)) continue;
    seen.add(real);
    let ents; try { ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (e.name.startsWith(".")) continue;
      const p = path.join(d, e.name);
      let dirLike = e.isDirectory(), fileLike = e.isFile();
      if (e.isSymbolicLink()) { try { const st = await fs.promises.stat(p); dirLike = st.isDirectory(); fileLike = st.isFile(); } catch { continue; } }
      if (dirLike) stack.push(p); else if (fileLike) yield p;
    }
  }
}

function resolve(entry, baseDir, idx, hint) {
  let e = entry;
  if (/^https?:\/\//i.test(e)) return [null, null];
  if (/^file:/i.test(e)) { try { e = decodeURIComponent(new URL(e).pathname); } catch { e = decodeURIComponent(e.slice(5).replace(/^\/+/, "/")); } }
  // 1. the path itself: absolute, or from the playlist's folder (a Windows playlist's "\" read as "/")
  const ue = e.replace(/\\/g, "/");
  const full = ue.startsWith("/") ? ue : path.join(baseDir, ue);
  let s = idx.byPath.get(normP(full));
  if (s) return ["path", songJson(s)];
  // 2. by its last folders and file name, the closest one (a playlist made on another PC)
  const parts = normP(e).split("/").filter((x) => x && !/^[a-z]:$/.test(x));
  if (!parts.length) return [null, null];
  const cands = idx.byName.get(parts[parts.length - 1]);
  if (cands && cands.length) {
    const same = (c) => { const sp = normP(c.path).split("/"); let k = 0; while (k < parts.length && k < sp.length && parts[parts.length - 1 - k] === sp[sp.length - 1 - k]) k++; return k; };
    const scored = cands.map((c) => [c, same(c)]).sort((a, b) => b[1] - a[1]);
    if (scored.length === 1 || scored[0][1] > scored[1][1]) return ["near", songJson(scored[0][0])];
  }
  // 3. by the #EXTINF's "Artist - Title", if just one song has those
  if (hint && hint.text.includes(" - ")) {
    const i = hint.text.indexOf(" - ");
    s = idx.one(Index.tags(hint.text.slice(0, i), hint.text.slice(i + 3)));
    if (s) return ["tags", songJson(s)];
  }
  return [null, null];
}

module.exports = { PcMusic, PREFIX, idOf, songJson, decode, tidy, resolve, Index };
