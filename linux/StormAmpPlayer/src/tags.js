"use strict";
// A song file's tags, length and picture, read here with nothing added (the Windows app uses TagLib): FLAC (Vorbis
// comments, PICTURE), MP3 (ID3v2.2/2.3/2.4, else ID3v1; length from a Xing/Info/VBRI header, else the bit rate),
// MP4/M4A (ilst, mvhd, covr), Ogg Vorbis and Opus (comments, length from the last page), WAV (LIST INFO). Anything it
// can't read is left empty: the song is then named by its file, as the Windows app does.
const fs = require("fs");

const HEAD = 512 * 1024;      // what's read from the start (tags; a picture past this is read when it's asked for)

function readAt(fd, pos, len) {
  const b = Buffer.alloc(len);
  const n = fs.readSync(fd, b, 0, len, pos);
  return n === len ? b : b.subarray(0, n);
}

/** {title, artist, albumArtist, album, track, disc, year, durationMs, pic} (pic: there's a picture), never throws. */
function readTags(file, { wantPicture = false } = {}) {
  const t = { title: "", artist: "", albumArtist: "", album: "", track: 0, disc: 0, year: 0, durationMs: 0, pic: false, picture: null };
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const h = readAt(fd, 0, Math.min(size, HEAD));
    const ctx = { fd, size, h, t, wantPicture };
    if (h.toString("latin1", 0, 4) === "fLaC") flac(ctx);
    else if (h.toString("latin1", 0, 3) === "ID3" || (h[0] === 0xff && (h[1] & 0xe0) === 0xe0)) mp3(ctx);
    else if (h.toString("latin1", 4, 8) === "ftyp") mp4(ctx);
    else if (h.toString("latin1", 0, 4) === "OggS") ogg(ctx);
    else if (h.toString("latin1", 0, 4) === "RIFF" && h.toString("latin1", 8, 12) === "WAVE") wav(ctx);
  } catch { /* (what was read so far stays) */ }
  finally { if (fd != null) try { fs.closeSync(fd); } catch { } }
  for (const k of ["title", "artist", "albumArtist", "album"]) t[k] = String(t[k] || "").replace(/\0+$/g, "").trim();
  return t;
}

// ------------------------------------------------------------------ shared
function num(s) { const m = /^\s*(\d+)/.exec(String(s || "")); return m ? Number(m[1]) : 0; }
function year(s) { const m = /(\d{4})/.exec(String(s || "")); return m ? Number(m[1]) : 0; }
function join(a, v) { return a ? (a.includes(v) ? a : a + "; " + v) : v; }

/** A Vorbis comment block (FLAC, Ogg): NAME=value pairs. */
function vorbis(b, off, t, ctx) {
  let p = off;
  const vlen = b.readUInt32LE(p); p += 4 + vlen;
  const n = b.readUInt32LE(p); p += 4;
  for (let i = 0; i < n && p + 4 <= b.length; i++) {
    const len = b.readUInt32LE(p); p += 4;
    if (p + len > b.length) break;
    const s = b.toString("utf8", p, p + len); p += len;
    const eq = s.indexOf("=");
    if (eq <= 0) continue;
    const k = s.slice(0, eq).toUpperCase(), v = s.slice(eq + 1);
    if (k === "TITLE") t.title = t.title || v;
    else if (k === "ARTIST") t.artist = join(t.artist, v);
    else if (k === "ALBUMARTIST" || k === "ALBUM ARTIST") t.albumArtist = t.albumArtist || v;
    else if (k === "ALBUM") t.album = t.album || v;
    else if (k === "TRACKNUMBER") t.track = t.track || num(v);
    else if (k === "DISCNUMBER") t.disc = t.disc || num(v);
    else if (k === "DATE" || k === "YEAR" || k === "ORIGINALDATE") t.year = t.year || year(v);
    else if (k === "METADATA_BLOCK_PICTURE") {
      t.pic = true;
      if (ctx.wantPicture && !t.picture) { try { const pb = Buffer.from(v, "base64"); t.picture = flacPicture(pb, 0); } catch { } }
    }
  }
}

/** A FLAC PICTURE block's image bytes. */
function flacPicture(b, p) {
  p += 4;                                            // picture type
  const ml = b.readUInt32BE(p); p += 4 + ml;          // mime
  const dl = b.readUInt32BE(p); p += 4 + dl;          // description
  p += 16;                                           // width, height, depth, colours
  const len = b.readUInt32BE(p); p += 4;
  return b.subarray(p, p + len);
}

// ------------------------------------------------------------------ FLAC
function flac({ fd, size, h, t, wantPicture }) {
  let p = 4;
  for (;;) {
    let b = h;
    if (p + 4 > b.length) { b = readAt(fd, p, 4); if (b.length < 4) return; }
    const hd = b === h ? h.subarray(p, p + 4) : b;
    const last = hd[0] & 0x80, type = hd[0] & 0x7f, len = hd.readUIntBE(1, 3);
    const start = p + 4;
    if (type === 0 || type === 4 || (type === 6 && wantPicture)) {
      const body = start + len <= h.length ? h.subarray(start, start + len) : readAt(fd, start, Math.min(len, 64 * 1024 * 1024));
      if (type === 0 && body.length >= 18) {
        const rate = (body[10] << 12) | (body[11] << 4) | (body[12] >> 4);
        const total = (body[13] & 0x0f) * 2 ** 32 + body.readUInt32BE(14);
        if (rate) t.durationMs = Math.round(total / rate * 1000);
      } else if (type === 4) vorbis(body, 0, t, { wantPicture });
      else if (type === 6 && !t.picture) { t.pic = true; t.picture = flacPicture(body, 0); }
    }
    if (type === 6) t.pic = true;
    p = start + len;
    if (last || p >= size) return;
  }
}

// ------------------------------------------------------------------ MP3
const BITRATES = [
  [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]];
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

function synchsafe(b, p) { return (b[p] << 21) | (b[p + 1] << 14) | (b[p + 2] << 7) | b[p + 3]; }
function id3text(b, enc) {
  if (enc === 1 || enc === 2) {
    let le = enc === 1, s = b;
    if (enc === 1 && s.length >= 2) { if (s[0] === 0xff && s[1] === 0xfe) { le = true; s = s.subarray(2); } else if (s[0] === 0xfe && s[1] === 0xff) { le = false; s = s.subarray(2); } }
    s = Buffer.from(s.subarray(0, s.length & ~1));
    if (!le) s.swap16();
    return s.toString("utf16le");
  }
  return b.toString(enc === 3 ? "utf8" : "latin1");
}

function mp3({ fd, size, h, t, wantPicture }) {
  let audio = 0;
  if (h.toString("latin1", 0, 3) === "ID3") {
    const ver = h[3], flags = h[5], tagSize = synchsafe(h, 6);
    audio = 10 + tagSize + (flags & 0x10 ? 10 : 0);
    let b = 10 + tagSize <= h.length ? h : readAt(fd, 0, Math.min(10 + tagSize, 64 * 1024 * 1024));
    if (flags & 0x80 && ver < 4) b = Buffer.concat([b.subarray(0, 10), unsync(b.subarray(10, 10 + tagSize))]);
    let p = 10;
    if (flags & 0x40) p += ver === 4 ? synchsafe(b, p) : b.readUInt32BE(p) + 4;
    const end = Math.min(b.length, 10 + tagSize);
    const v2 = ver === 2;
    while (p + (v2 ? 6 : 10) <= end) {
      const id = b.toString("latin1", p, p + (v2 ? 3 : 4));
      if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
      const len = v2 ? b.readUIntBE(p + 3, 3) : ver === 4 ? synchsafe(b, p + 4) : b.readUInt32BE(p + 4);
      const fflags = v2 ? 0 : b.readUInt16BE(p + 8);
      p += v2 ? 6 : 10;
      if (len <= 0 || p + len > end) break;
      let body = b.subarray(p, p + len);
      p += len;
      if (ver === 4 && (fflags & 0x0002)) body = unsync(body);
      if (ver === 4 && (fflags & 0x0001)) body = body.subarray(4);
      const raw = () => id3text(body.subarray(1), body[0]);
      const text = () => raw().split("\0")[0];
      switch (id) {
        case "TIT2": case "TT2": t.title = text(); break;
        case "TPE1": case "TP1": t.artist = raw().replace(/\0+$/, "").replace(/\0/g, "; "); break;   // (2.4's several artists, as TagLib joins them)
        case "TPE2": case "TP2": t.albumArtist = text(); break;
        case "TALB": case "TAL": t.album = text(); break;
        case "TRCK": case "TRK": t.track = num(text()); break;
        case "TPOS": case "TPA": t.disc = num(text()); break;
        case "TDRC": case "TYER": case "TYE": case "TDOR": t.year = t.year || year(text()); break;
        case "TLEN": if (!t.durationMs) t.durationMs = num(text()); break;
        case "APIC": case "PIC":
          t.pic = true;
          if (wantPicture && !t.picture) {
            const enc = body[0]; let q = 1;
            if (id === "PIC") q += 3; else { while (q < body.length && body[q]) q++; q++; }
            q++;   // picture type
            if (enc === 1 || enc === 2) { while (q + 1 < body.length && (body[q] || body[q + 1])) q += 2; q += 2; }
            else { while (q < body.length && body[q]) q++; q++; }
            t.picture = body.subarray(q);
          }
          break;
      }
    }
  } else if (size > 128) {
    const v1 = readAt(fd, size - 128, 128);
    if (v1.toString("latin1", 0, 3) === "TAG") {
      const s = (a, b2) => v1.toString("latin1", a, b2).replace(/\0.*$/, "").trim();
      t.title = s(3, 33); t.artist = s(33, 63); t.album = s(63, 93); t.year = year(s(93, 97));
      if (v1[125] === 0 && v1[126]) t.track = v1[126];
    }
  }
  if (t.durationMs) return;
  // the length: the first frame's Xing/Info/VBRI header, else its bit rate over the file's size
  const f = readAt(fd, audio, 4096);
  let i = 0;
  while (i + 4 < f.length && !(f[i] === 0xff && (f[i + 1] & 0xe0) === 0xe0)) i++;
  if (i + 4 >= f.length) return;
  const verBits = (f[i + 1] >> 3) & 3, layer = (f[i + 1] >> 1) & 3, brI = f[i + 2] >> 4, srI = (f[i + 2] >> 2) & 3, mono = (f[i + 3] >> 6) === 3;
  const rate = (RATES[verBits] || [])[srI];
  if (!rate || layer === 0 || brI === 0 || brI === 15) return;
  const v1x = verBits === 3;
  const spf = layer === 3 ? 384 : layer === 2 ? 1152 : v1x ? 1152 : 576;
  const xing = i + 4 + (v1x ? (mono ? 17 : 32) : (mono ? 9 : 17));
  const tag = f.toString("latin1", xing, xing + 4);
  if ((tag === "Xing" || tag === "Info") && f[xing + 7] & 1) { t.durationMs = Math.round(f.readUInt32BE(xing + 8) * spf / rate * 1000); return; }
  if (f.toString("latin1", i + 36, i + 40) === "VBRI") { t.durationMs = Math.round(f.readUInt32BE(i + 50) * spf / rate * 1000); return; }
  const table = v1x ? (layer === 3 ? 0 : layer === 2 ? 1 : 2) : (layer === 3 ? 3 : 4);
  const kbps = BITRATES[table][brI];
  if (kbps) t.durationMs = Math.round((size - audio - i) * 8 / kbps);
}
function unsync(b) {
  const out = Buffer.alloc(b.length); let n = 0;
  for (let i = 0; i < b.length; i++) { out[n++] = b[i]; if (b[i] === 0xff && b[i + 1] === 0) i++; }
  return out.subarray(0, n);
}

// ------------------------------------------------------------------ MP4 / M4A
function mp4({ fd, size, t, wantPicture }) {
  // (top-level boxes walked from the file; moov read whole, up to 64 MB)
  let p = 0;
  while (p + 8 <= size) {
    const hd = readAt(fd, p, 16);
    let len = hd.readUInt32BE(0); const type = hd.toString("latin1", 4, 8); let hl = 8;
    if (len === 1) { len = Number(hd.readBigUInt64BE(8)); hl = 16; } else if (len === 0) len = size - p;
    if (len < hl) return;
    if (type === "moov") { moov(readAt(fd, p + hl, Math.min(len - hl, 64 * 1024 * 1024)), t, wantPicture); return; }
    p += len;
  }
}
function boxes(b, from, to, fn) {
  let p = from;
  while (p + 8 <= to) {
    let len = b.readUInt32BE(p); const type = b.toString("latin1", p + 4, p + 8); let hl = 8;
    if (len === 1) { len = Number(b.readBigUInt64BE(p + 8)); hl = 16; } else if (len === 0) len = to - p;
    if (len < hl || p + len > to) return;
    fn(type, p + hl, p + len);
    p += len;
  }
}
function moov(b, t, wantPicture) {
  boxes(b, 0, b.length, (type, s, e) => {
    if (type === "mvhd") {
      const v = b[s];
      const scale = v === 1 ? b.readUInt32BE(s + 20) : b.readUInt32BE(s + 12);
      const dur = v === 1 ? Number(b.readBigUInt64BE(s + 24)) : b.readUInt32BE(s + 16);
      if (scale) t.durationMs = Math.round(dur / scale * 1000);
    } else if (type === "udta") boxes(b, s, e, (t2, s2, e2) => {
      if (t2 !== "meta") return;
      boxes(b, s2 + 4, e2, (t3, s3, e3) => { if (t3 === "ilst") ilst(b, s3, e3, t, wantPicture); });
    });
  });
}
function ilst(b, s, e, t, wantPicture) {
  boxes(b, s, e, (name, s1, e1) => {
    boxes(b, s1, e1, (d, s2, e2) => {
      if (d !== "data") return;
      const val = b.subarray(s2 + 8, e2);
      const str = () => val.toString("utf8");
      switch (name) {
        case "\u00a9nam": t.title = str(); break;
        case "\u00a9ART": t.artist = str(); break;
        case "aART": t.albumArtist = str(); break;
        case "\u00a9alb": t.album = str(); break;
        case "\u00a9day": t.year = year(str()); break;
        case "trkn": if (val.length >= 4) t.track = val.readUInt16BE(2); break;
        case "disk": if (val.length >= 4) t.disc = val.readUInt16BE(2); break;
        case "covr": t.pic = true; if (wantPicture && !t.picture) t.picture = Buffer.from(val); break;
      }
    });
  });
}

// ------------------------------------------------------------------ Ogg Vorbis / Opus
function ogg({ fd, size, h, t }) {
  // the first packets joined from the pages at the start (identification, then comments)
  const packets = []; let cur = []; let p = 0;
  while (p + 27 <= h.length && packets.length < 2) {
    if (h.toString("latin1", p, p + 4) !== "OggS") break;
    const segs = h[p + 26]; let q = p + 27 + segs;
    for (let i = 0; i < segs; i++) {
      const l = h[p + 27 + i];
      cur.push(h.subarray(q, q + l)); q += l;
      if (l < 255) { packets.push(Buffer.concat(cur)); cur = []; if (packets.length >= 2) break; }
    }
    p = q;
  }
  if (!packets.length) return;
  const id = packets[0];
  let rate = 0, opus = false, skip = 0;
  if (id.toString("latin1", 1, 7) === "vorbis") rate = id.readUInt32LE(12);
  else if (id.toString("latin1", 0, 8) === "OpusHead") { opus = true; rate = 48000; skip = id.readUInt16LE(10); }
  const c = packets[1];
  if (c) {
    if (!opus && c.toString("latin1", 1, 7) === "vorbis") vorbis(c, 7, t, {});
    else if (opus && c.toString("latin1", 0, 8) === "OpusTags") vorbis(c, 8, t, {});
  }
  // the length: the last page's granule position
  const tail = readAt(fd, Math.max(0, size - 65536), Math.min(size, 65536));
  const at = tail.lastIndexOf("OggS");
  if (at >= 0 && at + 14 <= tail.length && rate) {
    const g = Number(tail.readBigInt64LE(at + 6));
    if (g > 0) t.durationMs = Math.round((g - skip) / rate * 1000);
  }
}

// ------------------------------------------------------------------ WAV
function wav({ fd, size, t }) {
  let p = 12, byteRate = 0;
  while (p + 8 <= size) {
    const hd = readAt(fd, p, 8);
    const id = hd.toString("latin1", 0, 4), len = hd.readUInt32LE(4);
    if (id === "fmt ") byteRate = readAt(fd, p + 8, 16).readUInt32LE(8);
    else if (id === "data" && byteRate) t.durationMs = Math.round(Math.min(len, size - p - 8) / byteRate * 1000);
    else if (id === "LIST") {
      const b = readAt(fd, p + 8, Math.min(len, 65536));
      if (b.toString("latin1", 0, 4) === "INFO") {
        let q = 4;
        while (q + 8 <= b.length) {
          const k = b.toString("latin1", q, q + 4), l = b.readUInt32LE(q + 4);
          const v = b.toString("utf8", q + 8, q + 8 + l).replace(/\0.*$/, "");
          if (k === "INAM") t.title = v; else if (k === "IART") t.artist = v; else if (k === "IPRD") t.album = v;
          else if (k === "ICRD") t.year = year(v); else if (k === "ITRK") t.track = num(v);
          q += 8 + l + (l & 1);
        }
      }
    }
    p += 8 + len + (len & 1);
  }
}

module.exports = { readTags };
