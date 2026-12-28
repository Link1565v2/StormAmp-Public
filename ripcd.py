"""Ripping audio CDs (18 Dec 2026): the server's half. The Windows app reads the disc and makes a FLAC of each
track (windows/StormAmpPlayer/CdRip.cs); this module finds the disc's details, gets its cover, and puts a ripped
track where it was asked to go: into one of Plex's music folders (Rip To Library) or, made into another format,
back to the app for a folder on that PC (Rip To Folder).

Looking a disc up, best first:
  1. MusicBrainz by its disc ID (worked out from the table of contents, as MusicBrainz does).
  2. MusicBrainz by the table of contents itself ("fuzzy": releases whose tracks are the same lengths, for a
     pressing nobody has attached the disc ID to yet).
  3. gnudb (what was freedb), by the freedb disc ID. Never asked with anyone's email: it may refuse, and says so.
Each answer is a list of releases, each with its tracks, for the person to pick from and edit before ripping.
A search by words (artist and album, as typed) is asked for apart: close_matches lists what's like them, closest
first, and release gets the one picked.

Covers come from the Cover Art Archive (a release's front cover, else its release group's).

AccurateRip (accuraterip, drive_offset): the disc's entry fetched by the IDs the app works out, and a drive's read
offset from AccurateRip's list of drives. The checksums themselves are the app's (AccurateRip.cs).

Formats (FORMATS): FLAC (as the app made it), ALAC, MP3 320k or V0, AAC 256k, Opus 192k, WAV. Made by ffmpeg
from the tagged FLAC, the tags and cover carried across (Opus: the tags only - the album's cover.jpg is beside it in the
library, and the app puts the cover in itself for a folder of its own; WAV keeps only what its INFO list can).

Where in the library: Album Artist\\[Year] Album\\NN. Title.ext, the way Tidarr's and yt-dlp's downloads land
(ytdl.place), with "D-NN. Title" for a set of more than one disc. A file already there is never replaced.
"""
import base64
import difflib
import hashlib
import html
import json
import os
import re
import secrets
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import infoproviders as ip
import ytdl

# key: (label, extension, ffmpeg's arguments for the audio)
FORMATS = {
    "flac": ("FLAC", "flac", None),
    "alac": ("ALAC (Apple Lossless)", "m4a", ["-c:a", "alac"]),
    "mp3-320": ("MP3 320 kbps", "mp3", ["-c:a", "libmp3lame", "-b:a", "320k"]),
    "mp3-v0": ("MP3 V0 (about 245 kbps)", "mp3", ["-c:a", "libmp3lame", "-q:a", "0"]),
    "aac-256": ("AAC 256 kbps", "m4a", ["-c:a", "aac", "-b:a", "256k"]),
    "opus-192": ("Opus 192 kbps", "opus", ["-c:a", "libopus", "-b:a", "192k"]),
    "wav": ("WAV (no tags but the basics)", "wav", ["-c:a", "pcm_s16le"]),
}
TRACK_LIMIT = 1024 * 1024 * 1024        # a FLAC of one track: an 80-minute track is about 500 MB
MBID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
FREEDB = re.compile(r"[0-9a-f]{8}")
GNUDB = "https://gnudb.gnudb.org/~cddb/cddb.cgi"


class RipError(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


# ------------------------------------------------------------------ the table of contents
def check_toc(toc):
    """The app's table of contents, checked: {"first", "last", "offsets": [the audio tracks' first sectors, +150 as
    MusicBrainz counts], "leadout": (the audio's end, +150)}. Raises RipError for anything else."""
    if not isinstance(toc, dict):
        raise RipError("Expected the disc's table of contents")
    first, last, offs, lead = toc.get("first"), toc.get("last"), toc.get("offsets"), toc.get("leadout")
    ints = lambda *v: all(isinstance(x, int) and not isinstance(x, bool) for x in v)
    if not (ints(first, last, lead) and isinstance(offs, list) and ints(*offs)):
        raise RipError("The table of contents isn't whole numbers")
    if not (1 <= first <= last <= 99 and len(offs) == last - first + 1 and 150 <= lead <= 450_000):
        raise RipError("That table of contents can't be a CD's")
    if any(b <= a for a, b in zip(offs, offs[1:] + [lead])) or offs[0] < 150:
        raise RipError("That table of contents can't be a CD's")
    return {"first": first, "last": last, "offsets": offs, "leadout": lead}


def disc_id(toc):
    """MusicBrainz's disc ID for a table of contents (check_toc's): SHA-1 of the numbers in hex, in its base64."""
    s = "%02X%02X%08X" % (toc["first"], toc["last"], toc["leadout"])
    offs = {toc["first"] + i: o for i, o in enumerate(toc["offsets"])}
    s += "".join("%08X" % offs.get(n, 0) for n in range(1, 100))
    return base64.b64encode(hashlib.sha1(s.encode("ascii")).digest()).decode().replace("+", ".").replace("/", "_").replace("=", "-")


def toc_param(toc):
    return " ".join(str(x) for x in [toc["first"], toc["last"], toc["leadout"]] + toc["offsets"])


def _secs(ms):
    return round(ms / 1000) if isinstance(ms, (int, float)) and ms > 0 else None


# ------------------------------------------------------------------ MusicBrainz
def _mb_release(r, toc_tracks=None, discid=None):
    """A MusicBrainz release as the page shows it, the medium that's this disc chosen (by disc ID, else by number
    of tracks)."""
    media = r.get("media") or []
    pick = None
    if discid:
        pick = next((m for m in media if any(d.get("id") == discid for d in m.get("discs") or [])), None)
    if pick is None and toc_tracks:
        pick = next((m for m in media if (m.get("track-count") or len(m.get("tracks") or [])) == toc_tracks), None)
    pick = pick or (media[0] if media else {})
    tracks = []
    for t in pick.get("tracks") or []:
        rec = t.get("recording") or {}
        tracks.append({"n": int(t.get("position") or t.get("number") or len(tracks) + 1) if str(t.get("position") or "").isdigit() else len(tracks) + 1,
                       "title": t.get("title") or rec.get("title") or "",
                       "artist": ip._mb_credit(t) or ip._mb_credit(rec) or ip._mb_credit(r),
                       "secs": _secs(t.get("length") or rec.get("length")),
                       "recording": rec.get("id") or ""})
    rg = r.get("release-group") or {}
    label = ((r.get("label-info") or [{}])[0].get("label") or {}).get("name") if r.get("label-info") else None
    return {"source": "musicbrainz", "id": r.get("id") or "", "group": rg.get("id") or "",
            "title": r.get("title") or "", "artist": ip._mb_credit(r), "artistId": ((r.get("artist-credit") or [{}])[0].get("artist") or {}).get("id") or "",
            "year": ip._year(r.get("date") or rg.get("first-release-date")), "date": r.get("date") or "",
            "firstYear": ip._year(rg.get("first-release-date")),
            "country": r.get("country") or "", "label": label or "", "barcode": r.get("barcode") or "",
            "disc": pick.get("position") or 1, "discs": len(media) or 1, "format": pick.get("format") or "",
            "discTitle": pick.get("title") or "", "tracks": tracks,
            "url": f"https://musicbrainz.org/release/{r.get('id')}" if r.get("id") else None,
            "cover": bool((r.get("cover-art-archive") or {}).get("front"))}


# (28 Dec 2026) MusicBrainz has spells of taking 10-20 s to connect, or answering 503 to most of what it's asked, while
# everything else is quick: one 20 s try gave up on a disc it had. So a disc is asked for again until PATIENCE is up.
PATIENCE = 75               # (s: for a disc, a search, or a release picked from it)
COVER_PATIENCE = 50         # (s: the app waits 60 for a cover)


def patient(get, until, now=time.monotonic, sleep=time.sleep):
    """get (as ip._get), asked again while the provider's out of reach or busy (LookupError_.again), till until."""
    def ask(pid, url, params=None, **k):
        wait = 2
        while True:
            try:
                return get(pid, url, params, timeout=max(5, min(25, until - now())), **k)
            except ip.LookupError_ as e:
                if not e.again or now() + wait + 5 > until:
                    raise
            sleep(wait)
            wait = min(wait + 2, 8)
    return ask


INC = "recordings+artist-credits+release-groups+labels+media+discids"
# (28 Dec 2026: /discid refuses "media" and "discids" - HTTP 400, "not a valid option for the inc parameter" - and gives
# both without being asked; with them in, no disc was ever found by its ID)
INC_DISC = "recordings+artist-credits+release-groups+labels"


def mb_by_disc(discid, toc, get=ip._get):
    """Releases with this disc ID, else (MusicBrainz's fuzzy lookup) with a table of contents like it."""
    n = len(toc["offsets"])
    try:
        doc = get("musicbrainz", f"{ip.MB}/discid/{discid}", {"toc": toc_param(toc), "inc": INC_DISC, "fmt": "json"})
    except ip.LookupError_ as e:
        if "HTTP 404" in str(e):
            return [], None
        raise
    exact = bool(doc.get("id"))                    # (a disc: the releases it's on; a fuzzy match: releases alone)
    rels = doc.get("releases") or []
    return [_mb_release(r, n, discid if exact else None) for r in rels], ("disc" if exact else "toc")


CLOSE = 25                  # (how many a search for close matches lists)


def _words(s):
    """A name as its words, for comparing and searching: small letters, no marks."""
    return re.findall(r"\w+", str(s or "").casefold().replace("'", "").replace("\u2019", ""))


def _alike(a, b):
    """How alike two names are, 0 to 1. One that has all the other's words ("Album (Deluxe Edition)") is close."""
    x, y = _words(a), _words(b)
    if not x or not y:
        return 0.0
    r = difflib.SequenceMatcher(None, " ".join(x), " ".join(y)).ratio()
    return max(r, 0.85) if set(x) <= set(y) else r


def _any_of(field, text):
    """field:(any of these words, spelt about like that), for MusicBrainz's search."""
    ws = _words(text)[:12]
    return f"{field}:({' OR '.join(w if len(w) < 4 else f'({w} OR {w}~)' for w in ws)})" if ws else ""


def close_matches(artist, album, tracks=None, get=ip._get):
    """Releases like these words, closest first, as MusicBrainz Picard's search lists them (28 Dec 2026): one question,
    so quick, and their tracks only asked for once one is picked (release). Each has "match" (0-100: the album's name,
    the artist's and the number of tracks, of what was given) and "counts" (each disc's tracks)."""
    q = " AND ".join(x for x in (_any_of("release", album), _any_of("artist", artist)) if x)
    if not q:
        raise RipError("Type an artist or an album to search for")
    if tracks:
        q = f"({q}) AND (tracksmedium:{int(tracks)}^2 OR tracksmedium:[1 TO 99])"      # (that many tracks: first, not only)
    doc = patient(get, time.monotonic() + PATIENCE)("musicbrainz", f"{ip.MB}/release", {"query": q, "fmt": "json", "limit": 50})
    out = []
    for r in doc.get("releases") or []:
        if not MBID.fullmatch(r.get("id") or ""):
            continue
        counts = [m.get("track-count") or 0 for m in r.get("media") or []]
        who = ip._mb_credit(r)
        bits = ([(0.5, _alike(album, r.get("title")))] if _words(album) else []) + ([(0.3, _alike(artist, who))] if _words(artist) else [])
        if tracks:
            near = min((abs(c - tracks) for c in counts if c), default=99)
            bits.append((0.2, 1.0 if near == 0 else 0.5 if near <= 2 else 0.0))
        label = ((r.get("label-info") or [{}])[0].get("label") or {}).get("name") or ""
        fmts = list(dict.fromkeys(m.get("format") for m in r.get("media") or [] if m.get("format")))
        out.append({"id": r["id"], "title": r.get("title") or "", "artist": who, "year": ip._year(r.get("date")),
                    "country": r.get("country") or "", "label": label, "format": " + ".join(fmts), "note": r.get("disambiguation") or "",
                    "counts": counts, "match": round(100 * sum(w * v for w, v in bits) / sum(w for w, _ in bits))})
    # (as close as each other: CDs before vinyl and downloads, then MusicBrainz's own order)
    out.sort(key=lambda x: (-x["match"], "CD" not in x["format"]))
    return out[:CLOSE]


def release(mbid, toc, get=ip._get):
    """One release, picked from close_matches: with its tracks, as lookup gives them, its disc like this one chosen."""
    toc = check_toc(toc)
    if not MBID.fullmatch(str(mbid or "")):
        raise RipError("That isn't a MusicBrainz release")
    full = patient(get, time.monotonic() + PATIENCE)("musicbrainz", f"{ip.MB}/release/{mbid}", {"inc": INC, "fmt": "json"})
    return _mb_release(full, len(toc["offsets"]), disc_id(toc))


TRACKS_CLOSE = 15           # (how many a search for one track lists)


def track_matches(title, artist, secs=None, get=ip._get):
    """Recordings like these words, closest first: one track looked for by itself, for a mixtape or compilation nobody
    has listed (28 Dec 2026). By title, artist or both; how long the disc's track is helps put them in order, and never
    leaves one out (mixtapes fade and cut). Each has "match" (0-100), "secs" (None when MusicBrainz doesn't say) and
    "album", one it's on."""
    ws = _words(title)[:12]
    name = f'(recording:"{" ".join(ws)}"^3 OR {_any_of("recording", title)})' if ws else ""
    q = " AND ".join(x for x in (name, _any_of("artist", artist)) if x)
    if not q:
        raise RipError("Type a title or an artist to search for")
    if secs:
        ms = int(secs * 1000)
        q = f"+({q}) dur:[{max(0, ms - 4000)} TO {ms + 4000}]^2"
    doc = patient(get, time.monotonic() + PATIENCE)("musicbrainz", f"{ip.MB}/recording", {"query": q, "fmt": "json", "limit": 100})
    out, seen = [], {}
    for r in doc.get("recordings") or []:
        if not MBID.fullmatch(r.get("id") or "") or r.get("video"):
            continue
        who, long = ip._mb_credit(r), round(r["length"] / 1000) if isinstance(r.get("length"), (int, float)) and r["length"] > 0 else None
        bits = ([(0.5, _alike(title, r.get("title")))] if ws else []) + ([(0.35, _alike(artist, who))] if _words(artist) else [])
        if secs and long:
            off = abs(long - secs)
            bits.append((0.15, 1.0 if off <= 4 else 0.6 if off <= 15 else 0.2 if off <= 45 else 0.0))
        elif secs:
            bits.append((0.15, 0.3))
        # (one it's on: an album before a single, before somebody's compilation)
        rels = sorted(r.get("releases") or [], key=lambda x: (x.get("status") != "Official", bool((x.get("release-group") or {}).get("secondary-types")), (x.get("release-group") or {}).get("primary-type") != "Album"))
        m = {"id": r["id"], "title": r.get("title") or "", "artist": who, "secs": long, "note": r.get("disambiguation") or "",
             "year": ip._year(r.get("first-release-date")), "album": rels[0].get("title") or "" if rels else "",
             "match": round(100 * sum(w * v for w, v in bits) / sum(w for w, _ in bits))}
        # (MusicBrainz has the same recording many times over: one of each name, artist and length)
        key = (" ".join(_words(m["title"])), " ".join(_words(who)), " ".join(_words(m["note"])), long and long // 10)
        if key in seen:
            continue
        seen[key] = m
        out.append(m)
    out.sort(key=lambda x: (-x["match"], bool(x["note"]), not x["album"]))
    return out[:TRACKS_CLOSE]


# ------------------------------------------------------------------ gnudb (freedb)
def freedb_id(toc):
    """freedb's disc ID: the tracks' start seconds' digit sums, the disc's length, the number of tracks."""
    def digits(n):
        return sum(int(c) for c in str(n))
    secs = [o // 75 for o in toc["offsets"]]
    n = sum(digits(s) for s in secs)
    t = toc["leadout"] // 75 - secs[0]
    return "%08x" % (((n % 255) << 24) | (t << 8) | len(secs))


def _cddb(cmd, fetch=None):
    q = urllib.parse.urlencode({"cmd": cmd, "hello": "stormamp localhost StormAmp 1.0", "proto": "6"}).replace("%2B", "+")
    url = f"{GNUDB}?{q}"
    if fetch:
        return fetch(url)
    req = urllib.request.Request(url, headers={"User-Agent": ip.AGENT})
    try:
        with urllib.request.urlopen(req, timeout=ip.TIMEOUT) as r:
            return r.read(400_000).decode("utf-8", "replace")
    except (urllib.error.URLError, OSError) as e:
        raise ip.LookupError_(f"Couldn't reach gnudb ({getattr(e, 'reason', e)})") from None


def gnudb(toc, fetch=None):
    """gnudb's answers for this disc, as releases (their tracks' names; no years it doesn't have)."""
    fid = freedb_id(toc)
    q = f"cddb query {fid} {len(toc['offsets'])} {' '.join(str(o) for o in toc['offsets'])} {toc['leadout'] // 75}"
    said = _cddb(q, fetch).strip().splitlines()
    if not said:
        return []
    code = said[0][:3]
    if code == "200":
        hits = [said[0][4:]]
    elif code in ("210", "211"):
        hits = [x for x in said[1:] if x.strip() and x.strip() != "."]
    elif code == "202":
        return []
    else:
        raise ip.LookupError_("gnudb said no: " + said[0][:120])
    out = []
    for h in hits[:4]:
        parts = h.split(" ", 2)
        if len(parts) < 3 or not FREEDB.fullmatch(parts[1]) or not re.fullmatch(r"[a-z]+", parts[0]):
            continue
        body = _cddb(f"cddb read {parts[0]} {parts[1]}", fetch)
        out.append(parse_xmcd(body, parts[0], parts[1]))
    return [r for r in out if r and r["tracks"]]


def parse_xmcd(body, cat, did):
    kv = {}
    for line in body.splitlines():
        # (a long one goes on over several lines of the same name, joined as they are: spaces at the ends count)
        m = re.match(r"(DTITLE|DYEAR|DGENRE|TTITLE\d+)=(.*)$", line.lstrip())
        if m:
            kv[m.group(1)] = kv.get(m.group(1), "") + m.group(2)
    artist, _, album = kv.get("DTITLE", "").partition(" / ")
    if not album:
        artist, album = "", artist
    tracks = []
    for i in range(99):
        t = kv.get(f"TTITLE{i}")
        if t is None:
            break
        a, sep, title = t.partition(" / ")
        tracks.append({"n": i + 1, "title": (title if sep else t).strip(), "artist": (a if sep else artist).strip(),
                       "secs": None, "recording": ""})
    return {"source": "gnudb", "id": f"{cat}/{did}", "group": "", "title": album.strip(), "artist": artist.strip(),
            "artistId": "", "year": ip._year(kv.get("DYEAR")), "date": "", "firstYear": None, "country": "", "label": "",
            "barcode": "", "disc": 1, "discs": 1, "format": "CD", "discTitle": "", "tracks": tracks, "url": None,
            "cover": False, "genre": kv.get("DGENRE", "").strip()}


def lookup(toc, get=ip._get, fetch=None):
    """The disc's releases, best way first (see the top). Returns {"discid", "freedb", "releases", "how", "problems"}."""
    toc = check_toc(toc)
    did, fid = disc_id(toc), freedb_id(toc)
    get = patient(get, time.monotonic() + PATIENCE)
    problems, rel, how = [], [], None
    try:
        rel, how = mb_by_disc(did, toc, get)
    except ip.LookupError_ as e:
        problems.append(str(e))
    if not rel:
        try:
            rel, how = gnudb(toc, fetch), "gnudb"
        except ip.LookupError_ as e:
            problems.append(str(e))
    return {"discid": did, "freedb": fid, "releases": rel, "how": how if rel else None, "problems": problems}


def cover(release, group=None, fetch=None, problems=None):
    """A release's front cover (500 px), else its release group's: (bytes, mime) or None. problems: a list that's
    given why, when the Cover Art Archive couldn't be asked (out of reach, an error of its own) - so None with
    nothing in it means there is no cover (its 404), and None with something means not known yet (audit 18 Dec:
    app.rip_cover kept a timeout as "no cover"). Out of reach or busy: asked again till COVER_PATIENCE is up."""
    until = time.monotonic() + COVER_PATIENCE
    for kind, mid in (("release", release), ("release-group", group)):
        if not mid or not MBID.fullmatch(mid):
            continue
        url = f"https://coverartarchive.org/{kind}/{mid}/front-500"
        if fetch:
            got = fetch(url)
        else:
            while True:
                ip.PACE["coverart"].wait()
                try:
                    req = urllib.request.Request(url, headers={"User-Agent": ip.AGENT})
                    with urllib.request.urlopen(req, timeout=max(5, min(25, until - time.monotonic()))) as r:
                        got = (r.read(12_000_000), r.headers.get_content_type())
                except (urllib.error.URLError, OSError) as e:
                    got, code = None, getattr(e, "code", None)
                    if code != 404:
                        if (code is None or code in (429, 502, 503, 504)) and time.monotonic() + 7 < until:
                            time.sleep(2)
                            continue
                        if problems is not None:
                            problems.append(f"{kind}: {code or getattr(e, 'reason', None) or type(e).__name__}")
                break
        if got and got[0] and got[1] in ("image/jpeg", "image/png"):
            return got
    return None


# ------------------------------------------------------------------ AccurateRip
# (18 Dec 2026) AccurateRip: what other people's rips of the same pressing came out as, track by track. The app works
# out the disc's three IDs (CdToc.AccurateRipIds: from the whole table of contents, data track and all, which the
# server isn't sent) and each track's checksums; the server only fetches the disc's entry and reads it. A disc
# nobody has sent in has no entry (404): that's "not in AccurateRip", not a fault.
AR_URL = "http://www.accuraterip.com/accuraterip/"      # (plain HTTP: AccurateRip has no HTTPS)
AR_DRIVES = "http://www.accuraterip.com/driveoffsets.htm"
HEX8 = re.compile(r"[0-9a-f]{8}")


def ar_path(tracks, id1, id2, cddb):
    """The entry's path, from its IDs (8 hex digits each) and its number of audio tracks: as whipper and EAC ask."""
    if not isinstance(tracks, int) or isinstance(tracks, bool) or not 1 <= tracks <= 99:
        raise RipError("The disc's AccurateRip IDs aren't right")
    ids = [str(x or "").lower() for x in (id1, id2, cddb)]
    if not all(HEX8.fullmatch(x) for x in ids):
        raise RipError("The disc's AccurateRip IDs aren't right")
    a = ids[0]
    return f"{a[7]}/{a[6]}/{a[5]}/dBAR-{tracks:03d}-{ids[0]}-{ids[1]}-{ids[2]}.bin"


def parse_dbar(data, tracks=None):
    """An AccurateRip entry: one or more answers, each for the disc's tracks: [{"id1", "id2", "cddb", "conf": [n...],
    "crc": ["8 hex"...]}]. (Each track's entry is 9 bytes: how many agree, the checksum, and a checksum of one frame
    that AccurateRip uses to find a drive's offset, not read here.) An answer for another number of tracks is left out."""
    out, p = [], 0
    while p < len(data):
        n = data[p]
        size = 13 + 9 * n
        if n == 0 or p + size > len(data):
            break
        ids = ["%08x" % int.from_bytes(data[p + 1 + 4 * k:p + 5 + 4 * k], "little") for k in range(3)]
        conf, crc = [], []
        for t in range(n):
            q = p + 13 + 9 * t
            conf.append(data[q])
            crc.append("%08x" % int.from_bytes(data[q + 1:q + 5], "little"))
        if tracks is None or n == tracks:
            out.append({"id1": ids[0], "id2": ids[1], "cddb": ids[2], "conf": conf, "crc": crc})
        p += size
    return out


def _ar_fetch(url, limit):
    req = urllib.request.Request(url, headers={"User-Agent": ip.AGENT})
    try:
        with urllib.request.urlopen(req, timeout=ip.TIMEOUT) as r:
            return r.read(limit)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise ip.LookupError_(f"AccurateRip said no ({e.code})") from None
    except (urllib.error.URLError, OSError) as e:
        raise ip.LookupError_(f"Couldn't reach AccurateRip ({getattr(e, 'reason', e)})") from None


def accuraterip(tracks, id1, id2, cddb, fetch=None):
    """The disc's AccurateRip entry: {"found", "responses", "path"}. fetch(url) -> bytes, or None for none there."""
    path = ar_path(tracks, id1, id2, cddb)
    got = (fetch or (lambda u: _ar_fetch(u, 1_000_000)))(AR_URL + path)
    responses = parse_dbar(got, tracks) if got else []
    return {"found": bool(responses), "responses": responses, "path": path}


def _drive_key(s):
    return re.sub(r"\s+", "", str(s or "")).upper()


def parse_drive_offsets(page):
    """AccurateRip's list of drives' read offsets: {key: (offset, people who agree, name as written)}, the key the
    maker and model run together without spaces, as Windows gives them ("ASUS" + "DRW-24F1MT"). [Purged] ones left out;
    a model there twice keeps the one more people sent in."""
    out = {}
    row = re.compile(r"<tr>\s*<td[^>]*>\s*<font[^>]*>(.*?)</font>\s*</td>\s*<td[^>]*>\s*<font[^>]*>\s*([+-]?\d+)\s*</font>\s*</td>"
                     r"\s*<td[^>]*>\s*<font[^>]*>\s*(\d+)\s*</font>", re.S | re.I)
    for m in row.finditer(page):
        name = html.unescape(re.sub(r"<[^>]+>", "", m.group(1))).strip()
        vendor, sep, model = name.partition(" - ")
        if not sep:
            mm = re.match(r"^(\S+)\s+-\s+(.*)$", name)
            if not mm:
                continue
            vendor, model = mm.group(1), mm.group(2)
        if not vendor.strip() or not model.strip():
            continue
        key = _drive_key(vendor + model)
        off, count = int(m.group(2)), int(m.group(3))
        if key not in out or count > out[key][1]:
            out[key] = (off, count, re.sub(r"\s+", " ", f"{vendor.strip()} {model.strip()}"))
    return out


def drive_offset(model, cache, fetch=None, now=None):
    """This drive's read offset from AccurateRip's list: {"found", "offset", "count", "name"}. model: the maker and
    model as Windows gives them. The list (1.7 MB) is kept for a month in cache (a JSON file)."""
    key = _drive_key(model)
    if len(key) < 3 or len(key) > 80:
        return {"found": False}
    now = now or time.time()
    table = None
    try:
        with open(cache, encoding="utf-8") as f:
            c = json.load(f)
        if now - c.get("at", 0) < 30 * 86400 and isinstance(c.get("drives"), dict):
            table = c["drives"]
    except (OSError, ValueError):
        pass
    if table is None:
        raw = (fetch or (lambda u: _ar_fetch(u, 8_000_000)))(AR_DRIVES)
        if not raw:
            raise ip.LookupError_("AccurateRip's drive list isn't there")
        table = {k: list(v) for k, v in parse_drive_offsets(raw.decode("cp1252", "replace")).items()}
        if len(table) < 50:
            raise ip.LookupError_("AccurateRip's drive list didn't read right")
        try:
            tmp = cache + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump({"at": now, "drives": table}, f)
            os.replace(tmp, cache)
        except OSError:
            pass
    hit = table.get(key)
    if not hit:
        return {"found": False}
    return {"found": True, "offset": int(hit[0]), "count": int(hit[1]), "name": str(hit[2])}


# ------------------------------------------------------------------ a ripped track
def meta_of(raw):
    """What a ripped track is (the app's "meta" parameter), checked: {"albumArtist", "album", "year", "number",
    "title", "disc", "discs", "format"}. Only text and whole numbers name a folder or file."""
    try:
        m = json.loads(raw or "")
    except ValueError:
        raise RipError("The track's details aren't JSON") from None
    if not isinstance(m, dict):
        raise RipError("Expected the track's details")
    txt = lambda k, lim=300: str(m.get(k) or "").strip()[:lim] if isinstance(m.get(k), (str, type(None))) else ""
    num = lambda k: m.get(k) if isinstance(m.get(k), int) and not isinstance(m.get(k), bool) and 0 < m.get(k) < 1000 else None
    fmt = m.get("format") if m.get("format") in FORMATS else None
    if not fmt:
        raise RipError("That isn't a format StormAmp rips to")
    out = {"albumArtist": txt("albumArtist"), "album": txt("album"), "year": ytdl.year_of(m.get("year")),
           "number": num("number"), "title": txt("title"), "disc": num("disc") or 1, "discs": num("discs") or 1, "format": fmt,
           "copy": (num("copy") or 0) if (num("copy") or 0) < 100 else 0}      # (saved again beside an earlier rip: "Album-1")
    if not out["title"] or not out["number"]:
        raise RipError("A track needs its number and title")
    return out


def place(root, m):
    """Where it goes in a music folder (ytdl.place's way), and with the disc in front for a set of discs."""
    t = {"albumArtist": m["albumArtist"] or "Unknown Artist", "album": m["album"] or "Unknown Album", "year": m["year"],
         "number": None, "title": m["title"], "id": "track", "prefixed": True}   # (the number goes in front, below)
    num = (f"{m['disc']}-" if m["discs"] > 1 else "") + f"{m['number']:02d}. "
    dest = ytdl.place(root, t, FORMATS[m["format"]][1])
    folder, name = os.path.split(dest)
    if m.get("copy"):
        folder += f"-{m['copy']}"
    dest = os.path.join(folder, ytdl.safe(num + name, 160))
    base = os.path.normcase(os.path.normpath(root)).rstrip("\\/")
    if not os.path.normcase(os.path.normpath(dest)).startswith(base + os.sep):
        raise RipError("That track's details don't make a place in the music folder")
    return dest


EXTS = sorted({v[1] for v in FORMATS.values()})


def same_name(dest):
    """The files there already of this track's name, in any format StormAmp rips to."""
    stem = os.path.splitext(dest)[0]
    return [p for p in (f"{stem}.{x}" for x in EXTS) if os.path.isfile(p)]


def there(root, metas):
    """A rip about to be made (each track's meta_of): is it there already? {"there": how many of the tracks are, "of",
    "where": the album's folder (from the music folder), "copy": the first free number for another folder beside it
    ("Album-1"), 0 when there's none, "as": that folder's name}. (28 Dec 2026)"""
    n = sum(1 for m in metas if same_name(place(root, {**m, "copy": 0})))
    first = os.path.dirname(place(root, {**metas[0], "copy": 0}))
    copy = next((k for k in range(1, 100) if not os.path.exists(f"{first}-{k}")), 0)
    return {"there": n, "of": len(metas), "where": os.path.relpath(first, root), "copy": copy, "as": f"{os.path.basename(first)}-{copy}" if copy else ""}


# ---- the discs ripped into the library before (28 Dec 2026): by each one's own ID, whatever it was called, for as long
# as the files are there. The ID is in the FLAC the app sends (MUSICBRAINZ_DISCID), so an older app's rips count too
_discs_lock = threading.Lock()
DISC_PLACES = 10            # (the most places kept for one disc, newest first)


def flac_tags(path):
    """A FLAC's tags, {name in small letters: its first value}; {} when it has none or they can't be read."""
    try:
        with open(path, "rb") as f:
            if f.read(4) != b"fLaC":
                return {}
            while True:
                h = f.read(4)
                if len(h) < 4:
                    return {}
                n = int.from_bytes(h[1:], "big")
                if h[0] & 127 == 4:
                    b = f.read(n)
                    break
                if h[0] & 128:
                    return {}
                f.seek(n, 1)
    except OSError:
        return {}
    num = lambda i: int.from_bytes(b[i:i + 4], "little")
    out, i = {}, 4 + num(0)
    count, i = num(i), i + 4
    for _ in range(count):
        if i + 4 > len(b):
            break
        k, eq, v = b[i + 4:i + 4 + num(i)].decode("utf-8", "replace").partition("=")
        i += 4 + num(i)
        if eq:
            out.setdefault(k.lower(), v)
    return out


def _discs(path):
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def remember(path, tags, meta, root, dest, own=False):
    """A track put at dest (in the music folder root), kept with the disc it came from. tags: the FLAC's as the app
    sent it; meta: meta_of. A disc with no ID isn't kept. own: its cover was the person's own picture."""
    disc = (tags.get("musicbrainz_discid") or "").strip()[:40]
    if not disc:
        return False
    folder = os.path.relpath(os.path.dirname(dest), root)
    artist = tags.get("artist") or ""
    now = {"root": root, "folder": folder, "when": time.strftime("%Y-%m-%d %H:%M"), "format": meta["format"], "ownCover": bool(own),
           "album": {"artist": meta["albumArtist"], "album": meta["album"], "year": meta["year"], "genre": tags.get("genre") or "", "disc": meta["disc"], "discs": meta["discs"],
                     "release": tags.get("musicbrainz_albumid") or "", "group": tags.get("musicbrainz_releasegroupid") or ""}}
    with _discs_lock:
        all_ = _discs(path)
        places = [p for p in all_.get(disc) or [] if isinstance(p, dict)]
        same = next((p for p in places if (p.get("root"), p.get("folder")) == (root, folder)), None)
        tracks = {**((same or {}).get("tracks") or {}),
                  str(meta["number"]): {"title": meta["title"], "artist": "" if artist == meta["albumArtist"] else artist, "recording": tags.get("musicbrainz_trackid") or "", "file": os.path.basename(dest)}}
        all_[disc] = [{**now, "tracks": tracks}, *(p for p in places if p is not same)][:DISC_PLACES]
        with open(path + ".tmp", "w", encoding="utf-8") as f:
            json.dump(all_, f, ensure_ascii=False)
        os.replace(path + ".tmp", path)
    return True


def ripped(path, disc, folders):
    """Where a disc's been ripped to in the library, newest first: only the places with a track of it still there.
    folders: rip_folders' [{"id", "name"}] each with its "path". [{"dest": "library", "name", "folder", "when", "format",
    "ownCover", "album", "tracks": [{"n", "title", "artist", "recording", "there"}]}]"""
    with _discs_lock:
        places = _discs(path).get(disc) or []
    out = []
    for p in places:
        f = next((f for f in folders if f["path"] == p.get("root")), None)
        if not f:
            continue
        tracks = [{"n": int(n), "title": t["title"], "artist": t["artist"], "recording": t["recording"], "there": os.path.isfile(os.path.join(p["root"], p["folder"], t["file"]))}
                  for n, t in p["tracks"].items()]
        if any(t["there"] for t in tracks):
            out.append({"dest": "library", "name": f["name"], **{k: p[k] for k in ("folder", "when", "format", "ownCover", "album")}, "tracks": sorted(tracks, key=lambda t: t["n"])})
    return out


def stamp(path):
    """A file as it is now, to tell later whether it's been changed: (size, when written), or None when it isn't there."""
    try:
        s = os.stat(path)
        return s.st_size, s.st_mtime_ns
    except OSError:
        return None


CHANGED = "The file has been changed since it was ripped, so it was left as it is"


def convert(ffmpeg, src, dest, fmt, run=ytdl.run_tree, over=None):
    """The tagged FLAC src made into fmt at dest (a ".part" first, never over a file there), its tags and cover
    carried. FLAC is put there as it is. over: the file there is this rip's own, a better read of the track taking its
    place - its stamp() as the rip left it; changed since, it's left (28 Dec 2026)."""
    if over and os.path.exists(dest):
        if stamp(dest) != over:
            raise RipError(CHANGED, 409)
    elif os.path.exists(dest):
        raise RipError("A file of that name is there already, so it was left as it is", 409)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    # (audit 18 Dec: a ".part" of this upload's own. Two sends of one track at once - two people ripping the same CD,
    # or the app sending again - shared "<dest>.part": one file made of both, or a raw PermissionError. Now each
    # writes its own, the first to finish is the file, and the other is told it's there already, as if it came later)
    part = f"{dest}.{secrets.token_hex(4)}.part"
    # (...and one left by a server stopped part way - it has a name of its own now, so nothing would write over it -
    # is cleared once it's an hour old: no upload takes that long)
    try:
        head = os.path.basename(dest) + "."
        for n in os.listdir(os.path.dirname(dest)):
            old = os.path.join(os.path.dirname(dest), n)
            if n.startswith(head) and n.endswith(".part") and time.time() - os.path.getmtime(old) > 3600:
                os.remove(old)
    except OSError:
        pass
    done = False
    try:
        if fmt == "flac":
            import shutil
            shutil.copyfile(src, part)
        else:
            if not ffmpeg:
                raise RipError("ffmpeg isn't on the server, so it can only keep FLAC", 409)
            ext = FORMATS[fmt][1]
            kind = {"m4a": "ipod", "mp3": "mp3", "opus": "opus", "wav": "wav"}[ext]
            cmd = [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", src, "-map", "0:a:0", "-map_metadata", "0"]
            if ext in ("m4a", "mp3"):
                cmd += ["-map", "0:v?", "-c:v", "copy", "-disposition:v", "attached_pic"]
            if ext == "mp3":
                cmd += ["-id3v2_version", "3"]
            if ext == "opus":
                cmd += ["-map_metadata:s:a:0", "0:g"]
            cmd += FORMATS[fmt][2]
            if ext == "m4a":
                cmd += ["-movflags", "+faststart"]
            cmd += ["-f", kind, part]
            try:
                r = run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=900, creationflags=ytdl.NOWIN)
            except subprocess.TimeoutExpired:
                raise RipError("ffmpeg took too long to make it (15 minutes)", 504) from None
            if r.returncode != 0 or not os.path.isfile(part):
                raise RipError("ffmpeg couldn't make it: " + ((r.stderr or "").strip().splitlines() or ["no reason given"])[-1][:300], 500)
        try:
            if over and os.path.exists(dest):
                if stamp(dest) != over:         # (looked at again: making it took a while)
                    raise RipError(CHANGED, 409)
                os.replace(part, dest)
            else:
                ytdl._put(part, dest)
        except FileExistsError:
            raise RipError("A file of that name is there already, so it was left as it is", 409) from None
        except PermissionError:
            if over:
                raise RipError("The file is in use just now, so it was left as it is: try again in a moment", 409) from None
            if os.path.exists(dest):        # (Windows, the other send's rename going on in the same moment)
                raise RipError("A file of that name is there already, so it was left as it is", 409) from None
            raise
        done = True
    finally:
        if not done:
            try:
                os.remove(part)
            except OSError:
                pass
    return dest


OWN_COVER = re.compile(r"[0-9a-f]{32}")
OWN_LIMIT = 6 * 1024 * 1024


def own_cover(b64):
    """A cover picture of the person's own (28 Dec 2026), as the panel sends it: (bytes, mime). A JPEG or PNG only."""
    try:
        data = base64.b64decode(str(b64 or ""), validate=True)
    except ValueError:
        raise RipError("That picture didn't arrive whole: choose it again") from None
    if len(data) > OWN_LIMIT:
        raise RipError("That picture is too big", 413)
    if data[:3] == b"\xff\xd8\xff":
        return data, "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return data, "image/png"
    raise RipError("The cover has to be a JPEG or PNG picture")


def keep_cover(folder, data):
    """cover.jpg in the album's folder (cover.png for a PNG: audit 18 Dec, one was saved as cover.jpg), if it hasn't a
    cover already (cover.jpg, folder.jpg or cover.png: the names ytdl.py looks for too)."""
    if not data:
        return
    p = os.path.join(folder, "cover.png" if data[:8] == b"\x89PNG\r\n\x1a\n" else "cover.jpg")
    if not any(os.path.exists(os.path.join(folder, n)) for n in ("cover.jpg", "folder.jpg", "cover.png")):
        try:
            with open(p + ".part", "wb") as f:
                f.write(data)
            ytdl._put(p + ".part", p)
        except OSError:
            try:
                os.remove(p + ".part")
            except OSError:
                pass
