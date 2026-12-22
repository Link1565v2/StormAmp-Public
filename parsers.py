"""Parse playlist files into a common entry format.

Supported:
  * the backup CSV  (playlist_order,metadata_id,title,metadata_type,duration_ms,file_path)
  * Soundiiz CSV    (title,artist,album,isrc,platform,trackId,duration,...)
  * any other CSV with recognisable column names
  * M3U / M3U8 (#EXTINF optional)

Every parser returns a list of entries:
  {pos, title, artist, album, duration (ms or None), file, idHint, display}
"""
import csv
import io
import os
import re
import urllib.parse
from datetime import datetime

BACKUP_NAME = re.compile(r"^(\d{2}|\d{4})-(\d{2})-(\d{2})_(\d{6})_(.+)$")


def decode(data: bytes) -> str:
    # (UTF-16 or UTF-32, as Windows' "Unicode" saves and some players' exports: told by the byte order mark first.
    # They were read as Windows-1252 - an M3U gave garbage "not found" lines, a CSV failed. Audit 2026-12-11, item 34)
    for bom, enc in ((b"\xff\xfe\x00\x00", "utf-32"), (b"\x00\x00\xfe\xff", "utf-32"),
                     (b"\xff\xfe", "utf-16"), (b"\xfe\xff", "utf-16")):
        if data.startswith(bom):
            return data.decode(enc, errors="replace")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        # The backup script writes Windows-1252 (e.g. 0x92 for ’)
        return data.decode("cp1252", errors="replace")


def _lines(text):
    """text's lines, split at \\r\\n, \\r and \\n only: str.splitlines also splits at form feed, U+0085, U+2028 and
    others, which can be in a title - one song became two junk lines (review 2026-12-11, item 4). A last empty one
    (after the last line break) is left out, as splitlines does."""
    out = re.split(r"\r\n|\r|\n", text)
    if out and out[-1] == "":
        out.pop()
    return out


def parse_backup_filename(filename):
    """'26-11-02_040018_Wage War.csv' -> (datetime, 'Wage War'); (None, stem) if no stamp."""
    stem, _ = os.path.splitext(os.path.basename(filename))
    m = BACKUP_NAME.match(stem)
    if not m:
        return None, stem
    y, mo, d, hms, name = m.groups()
    year = int(y) + 2000 if len(y) == 2 else int(y)
    try:
        ts = datetime(year, int(mo), int(d), int(hms[:2]), int(hms[2:4]), int(hms[4:]))
    except ValueError:
        return None, stem
    return ts, name


def parse_file(filename, data: bytes):
    text = decode(data)
    ext = os.path.splitext(filename)[1].lower()
    if ext in (".m3u", ".m3u8") or text.lstrip().startswith("#EXTM3U"):
        return "m3u", parse_m3u(text)
    return parse_csv(text)


def _entry(pos, title="", artist="", album="", duration=None, file="", id_hint=None):
    title, artist, album, file = (s.strip() if s else "" for s in (title, artist, album, file))
    display = " - ".join(x for x in (artist, title) if x) or os.path.basename(file)
    return {"pos": pos, "title": title, "artist": artist, "album": album,
            "duration": duration, "file": file, "idHint": id_hint, "display": display}


def _int(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def m3u_path(line):
    """A path as some players write it, as a plain one: file:///M:/Music/A%20B.flac (or
    file://server/share/...) -> M:/Music/A B.flac (//server/share/...)."""
    if line.lower().startswith("file:"):
        rest = urllib.parse.unquote(line[5:])
        if rest.startswith("///"):
            rest = rest[3:]                 # (file:///M:/...: a local path)
        return rest
    return line


def parse_m3u(text):
    out, pending = [], None
    for line in _lines(text):
        line = line.strip()
        if not line:
            continue
        if line.startswith("#EXTINF:"):
            dur, _, disp = line[8:].partition(",")
            pending = (_int(dur), disp.strip())
            continue
        if line.startswith("#"):
            continue
        dur, disp = pending or (None, "")
        pending = None
        line = m3u_path(line)
        title, artist = disp, ""
        # Backup M3Us write "Title - Artist"; titles can contain " - " too, so the
        # matcher also tries the other split. Path-based matching normally wins anyway.
        if " - " in disp:
            title, artist = disp.rsplit(" - ", 1)
        e = _entry(len(out), title=title, artist=artist,
                   duration=dur * 1000 if dur and dur > 0 else None, file=line)
        e["extinf"] = disp
        out.append(e)
    return out


COLS = {
    "title": ("title", "track name", "track", "name", "song", "track title"),
    "artist": ("artist", "artist name", "artist name(s)", "artists", "track artist"),
    "album": ("album", "album name", "album title"),
    "file": ("file_path", "file", "path", "location", "filename"),
}


BACKUP_COLS = ["playlist_order", "metadata_id", "title", "metadata_type", "duration_ms", "file_path"]


def _backup_rows(text):
    """A backup CSV's rows, each line on its own: the nightly backup (and the macro before it) writes its fields as
    they are, commas taken out and quotes left in, so a title starting with " opened a quoted field that took in
    the rows after it (4 rows in, 2 songs out). A line that reads as 6 fields as CSV is taken so (one quoted
    properly); else it's split at its commas (audit 2026-12-11, item 34)."""
    out = []
    for line in _lines(text):
        r = next(csv.reader([line]), [])
        if len(r) != len(BACKUP_COLS):
            r = line.split(",")
            if len(r) > len(BACKUP_COLS):       # (a path with a comma: the rest is the path)
                r = r[:5] + [",".join(r[5:])]
        out.append(r)
    return out


def parse_csv(text):
    first = next(iter(_lines(text)), "")
    if [h.strip().lower() for h in next(csv.reader([first]), [])] == BACKUP_COLS:
        rows = _backup_rows(text)
    else:
        rows = list(csv.reader(io.StringIO(text)))
    if not rows:
        return "csv", []
    header = [h.strip().lower() for h in rows[0]]
    body = [r for r in rows[1:] if any(c.strip() for c in r)]
    idx = {h: i for i, h in enumerate(header)}

    def col(r, name):
        i = idx.get(name)
        return r[i] if i is not None and i < len(r) else ""

    out = []
    if "metadata_id" in idx and "file_path" in idx:
        kind = "backup-csv"
        for r in body:
            out.append(_entry(len(out), title=col(r, "title"), duration=_int(col(r, "duration_ms")),
                              file=col(r, "file_path"), id_hint=col(r, "metadata_id").strip() or None))
        return kind, out

    if "platform" in idx and "trackid" in idx:
        kind = "soundiiz-csv"
        for r in body:
            secs = _int(col(r, "duration"))
            id_hint = col(r, "trackid").strip() if col(r, "platform").strip().lower() == "plex" else None
            out.append(_entry(len(out), title=col(r, "title"), artist=col(r, "artist"),
                              album=col(r, "album"), duration=secs * 1000 if secs else None,
                              id_hint=id_hint or None))
        return kind, out

    def pick(field):
        for name in COLS[field]:
            if name in idx:
                return name
        return None

    names = {f: pick(f) for f in COLS}
    if not names["title"] and not names["file"]:
        raise ValueError("CSV has no title or file path column; header was: " + ", ".join(rows[0]))
    dur_col = next((h for h in header if "duration" in h or h in ("length", "time")), None)
    for r in body:
        d = _int(col(r, dur_col)) if dur_col else None
        if d and ("ms" not in (dur_col or "")) and d < 10000:
            d *= 1000  # looks like seconds
        out.append(_entry(len(out), **{f: col(r, n) for f, n in names.items() if n}, duration=d))
    return "csv", out
