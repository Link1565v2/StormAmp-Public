"use strict";
// A public address for an album's cover, for Discord (discord.js): the Windows app's AlbumArt.cs. Discord fetches the
// picture itself, so it has to be one anybody can reach; your own library's covers are on your private StormAmp
// server, so the cover is looked up by name in Apple's public music search (no account, no key). What leaves this PC
// is the artist, album and title of what's playing, and only while Show On Discord is on. Answers are kept in
// discord-art.json; misses are kept too (tried again in a week).
const fs = require("fs");
const path = require("path");
const { dataDir } = require("./settings");

const SEARCH = "https://itunes.apple.com/search";
const RETRY_MISSES = 7 * 86400;
const MAX_KEPT = 2000;

/** A name boiled down for comparing: no case, accents or punctuation, "and" for & and +. */
function plain(s) {
  let o = "";
  for (const c of String(s || "").normalize("NFD")) {
    if (/\p{Mn}/u.test(c)) continue;
    if (/[\p{L}\p{N}]/u.test(c)) o += c.toLowerCase();
    else if (c === "&" || c === "+") o += " and ";
    else o += " ";
  }
  return o.split(" ").filter(Boolean).join(" ");
}
function withoutGuests(s) {
  let p = plain(s);
  for (const g of [" feat ", " featuring ", " ft "]) { const at = p.indexOf(g); if (at > 0) p = p.slice(0, at); }
  return p.trim();
}
const alongside = (one, both) => both.startsWith(one + " and ");
function sameArtist(asked, got) {
  const a = withoutGuests(asked), b = withoutGuests(got);
  if (!a || !b) return false;
  return a === b || alongside(a, b) || alongside(b, a);
}
/** The same name, give or take a tail Apple adds: "(Deluxe Version)", "- Single". */
function close(asked, got) {
  const a = plain(asked), b = plain(got);
  if (!a || !b) return false;
  if (a === b) return true;
  return a.length >= 3 && (b.startsWith(a + " ") || a.startsWith(b + " "));
}
function fits(got, artist, album, title, sameAlbum) {
  const t = (f) => (got && typeof got[f] === "string" ? got[f] : "");
  if (artist && !sameArtist(artist, t("artistName"))) return false;
  if (title == null) return close(album, t("collectionName"));
  if (!close(title, t("trackName"))) return false;
  return !sameAlbum || !album || close(album, t("collectionName"));
}
const keyOf = (artist, album, title) => (album ? `a2\0${artist}\0${album}` : `s2\0${artist}\0${title}`).toLowerCase();

class AlbumArt {
  constructor(file, fetcher = fetch) {
    this.file = file || path.join(dataDir(), "discord-art.json");
    this.fetch = fetcher;
    this.going = new Map();
    this.kept = {};
    try {
      const d = JSON.parse(fs.readFileSync(this.file, "utf8"));
      for (const [k, v] of Object.entries(d || {})) if (k.startsWith("a2\0") || k.startsWith("s2\0")) this.kept[k] = v;
    } catch { }
  }
  /** A cover for this song, or null. Never throws. */
  async find(artist, album, title) {
    artist = String(artist || "").trim(); album = String(album || "").trim(); title = String(title || "").trim();
    if (!artist && !album && !title) return null;
    const key = keyOf(artist, album, title), now = Math.floor(Date.now() / 1000);
    const had = this.kept[key];
    if (had && (had.Url != null || now - had.At < RETRY_MISSES)) { had.Used = now; return had.Url; }
    if (!this.going.has(key)) this.going.set(key, this._look(artist, album, title, key));
    try { return await this.going.get(key); } catch { return null; }
  }
  async _look(artist, album, title, key) {
    let url = null;
    try {
      if (title) {
        const term = `${artist} ${title}`.trim();
        if (album) url = await this._one("song", term, artist, album, title, true);
        if (!url) url = await this._one("song", term, artist, album, title, false);
      }
      if (!url && album) url = await this._one("album", `${artist} ${album}`.trim(), artist, album, null, true);
    } catch { this.going.delete(key); return null; }   // (offline, a refusal: nothing kept)
    const now = Math.floor(Date.now() / 1000);
    this.kept[key] = { Url: url, At: now, Used: now };
    this.going.delete(key);
    this._trim(); this._save();
    return url;
  }
  async _one(entity, term, artist, album, title, sameAlbum) {
    if (!term) return null;
    const q = `${SEARCH}?media=music&entity=${entity}&limit=10&term=${encodeURIComponent(term)}`;
    const r = await this.fetch(q, { headers: { "User-Agent": "StormAmp" }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`Apple answered ${r.status}`);
    const body = await r.json();
    for (const got of (body && Array.isArray(body.results) ? body.results : [])) {
      if (!fits(got, artist, album, title, sameAlbum)) continue;
      let art = typeof got.artworkUrl100 === "string" ? got.artworkUrl100 : "";
      if (!art) continue;
      art = art.replace("/100x100bb", "/600x600bb");
      if (/^https:\/\//i.test(art)) return art;
    }
    return null;
  }
  _trim() {
    const keys = Object.keys(this.kept);
    if (keys.length <= MAX_KEPT) return;
    keys.sort((a, b) => (this.kept[a].Used || 0) - (this.kept[b].Used || 0));
    for (const k of keys.slice(0, keys.length - Math.floor(MAX_KEPT * 3 / 4))) delete this.kept[k];
  }
  _save() { try { fs.writeFileSync(this.file + ".tmp", JSON.stringify(this.kept)); fs.renameSync(this.file + ".tmp", this.file); } catch { } }
}

module.exports = { AlbumArt, fits, sameArtist, close };
