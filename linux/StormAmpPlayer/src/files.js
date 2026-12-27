"use strict";
// /__pc/ answers: a file of this PC's (a download, a song in the music folders, a Thunderstorm picture) given to the
// page as the Windows app's MainForm.FileResponse does: by range, at most 8 MB a time (the player asks on for the rest).
const fs = require("fs");
const path = require("path");
const { Readable } = require("stream");

const CHUNK = 8 * 1024 * 1024;

const BY_EXT = {
  ".mp3": "audio/mpeg", ".flac": "audio/flac", ".m4a": "audio/mp4", ".aac": "audio/mp4", ".m4b": "audio/mp4",
  ".ogg": "audio/ogg", ".oga": "audio/ogg", ".opus": "audio/ogg", ".wav": "audio/wav", ".webm": "audio/webm",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif",
};

/** The file's type: by its name, else (a download, named by its ratingKey) by its first bytes. */
function typeOf(file, fd) {
  const t = BY_EXT[path.extname(file).toLowerCase()];
  if (t) return t;
  const b = Buffer.alloc(12);
  const n = fs.readSync(fd, b, 0, 12, 0);
  const at = (i, s) => n >= i + s.length && b.toString("latin1", i, i + s.length) === s;
  if (at(0, "fLaC")) return "audio/flac";
  if (at(0, "OggS")) return "audio/ogg";
  if (at(0, "RIFF")) return "audio/wav";
  if (at(4, "ftyp")) return "audio/mp4";
  if (n >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "audio/webm";
  if (at(0, "ID3") || (n >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  return "application/octet-stream";
}

function plain(status, headers = {}) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** A Response for `file`, honouring a "bytes=" range. */
function fileResponse(file, range) {
  let fd;
  try { fd = fs.openSync(file, "r"); } catch { return plain(404); }
  let len, type;
  try { len = fs.fstatSync(fd).size; type = typeOf(file, fd); }
  finally { fs.closeSync(fd); }
  const head = { "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "no-store" };
  if (range && range.startsWith("bytes=")) {
    const r = range.slice(6).split(",")[0].split("-");
    let a, b;
    if (r[0] === "") { a = Math.max(0, len - Number(r[1])); b = len - 1; }
    else { a = Number(r[0]); b = r.length > 1 && r[1] !== "" ? Math.min(Number(r[1]), len - 1) : len - 1; }
    if (!Number.isFinite(a) || !Number.isFinite(b) || a >= len || a > b) return plain(416, { "Content-Range": `bytes */${len}` });
    b = Math.min(b, a + CHUNK - 1);
    const body = Readable.toWeb(fs.createReadStream(file, { start: a, end: b }));
    return new Response(body, { status: 206, headers: { ...head, "Content-Range": `bytes ${a}-${b}/${len}`, "Content-Length": String(b - a + 1) } });
  }
  const body = len ? Readable.toWeb(fs.createReadStream(file)) : null;
  return new Response(body, { status: 200, headers: { ...head, "Content-Length": String(len) } });
}

module.exports = { fileResponse, plain, typeOf };
