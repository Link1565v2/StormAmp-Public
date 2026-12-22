"""Lyrics for songs Plex has none for, from LRCLIB (https://lrclib.net: free, no account,
often timed). The player's Lyrics tab offers "Find lyrics online" when Plex has none; what's
found is kept here (cache/lyrics/<ratingKey>.json), so it's there next time, for everyone
and on every device, and downloads take it too.

A song is matched by its title and artist (spelling, punctuation and "(Remastered)"-style
extras aside) and, when both know it, its length (within a few seconds: another
recording's timed lyrics would be out of step). Timed lyrics are preferred.
"""
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request

from matcher import core, primary_artist
from plex import parse_lrc
from textsearch import key

API = "https://lrclib.net/api"
UA = "StormAmp (a Plex music player)"
SOURCE = "LRCLIB"


def _get(path, **q):
    """LRCLIB's answer (JSON), or None for "not found"."""
    url = f"{API}/{path}?" + urllib.parse.urlencode({k: v for k, v in q.items() if v not in (None, "")})
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def lyrics_of(rec):
    """An LRCLIB record as the player's lyrics ({"timed", "lines"} or {"timed", "text"}),
    or None when it has none (an instrumental)."""
    synced = (rec or {}).get("syncedLyrics") or ""
    if synced.strip():
        lines = parse_lrc(synced)
        if lines:
            return {"timed": True, "lines": lines, "from": SOURCE, "id": rec.get("id")}
    plain = ((rec or {}).get("plainLyrics") or "").strip()
    return {"timed": False, "text": plain, "from": SOURCE, "id": (rec or {}).get("id")} if plain else None


def _same(a, b):
    a, b = key(core(a)), key(core(b))
    return bool(a) and (a == b or a.replace(" ", "") == b.replace(" ", ""))


def _artist_ok(want, got):
    w, g = key(primary_artist(want)), key(got)
    return bool(w) and (w in g or key(primary_artist(got)) == w)


def ranked(recs, title, artist, duration):
    """LRCLIB's records that are the song, best first: the same title and artist, the same
    length (within 3 s, when both know it), timed lyrics first, then the closest length."""
    out = []
    for r in recs or []:
        if not (r.get("syncedLyrics") or r.get("plainLyrics")):
            continue
        if not _same(r.get("trackName", ""), title) or not _artist_ok(artist, r.get("artistName", "")):
            continue
        off = abs((r.get("duration") or 0) - duration) if duration and r.get("duration") else None
        if off is not None and off > 3:
            continue
        out.append(((0 if (r.get("syncedLyrics") or "").strip() else 1, off if off is not None else 2), r))
    out.sort(key=lambda x: x[0])
    return [r for _, r in out]


def pick(recs, title, artist, duration):
    """The best of LRCLIB's records for the song (see ranked), or None."""
    r = ranked(recs, title, artist, duration)
    return r[0] if r else None


def find(title, artist, album="", duration=0):
    """Lyrics for a song (duration in seconds, 0 if not known), or None."""
    if not title or not artist:
        return None
    duration = round(duration or 0)
    if duration:                                        # LRCLIB's exact lookup first
        rec = _get("get", track_name=title, artist_name=artist, album_name=album, duration=duration)
        if rec and pick([rec], title, artist, duration):
            got = lyrics_of(rec)
            if got and got["timed"]:
                return got
    t = re.sub(r"\s*[\(\[][^\)\]]*[\)\]]", "", title).strip() or title   # "(Remastered 2011)" and the like
    rec = pick(_get("search", track_name=t, artist_name=artist), title, artist, duration)
    if rec is None:
        rec = pick(_get("search", q=f"{artist} {t}"), title, artist, duration)
    return lyrics_of(rec)


def words(lyr):
    """Lyrics' words alone (no times, case, spacing or punctuation): to tell different ones apart."""
    if not lyr:
        return ""
    text = "\n".join(l.get("text") or "" for l in lyr.get("lines") or []) if lyr.get("timed") else lyr.get("text") or ""
    return re.sub(r"[^\w]+", " ", text.lower()).strip()


def find_other(title, artist, album, duration, current, seen=()):
    """The player's "Find New Lyrics": the next best lyrics for the song that aren't the ones
    shown (current: not the same words, unless those weren't timed and these are) or any LRCLIB
    has given before (seen: its record ids), or None."""
    if not title or not artist:
        return None
    duration = round(duration or 0)
    t = re.sub(r"\s*[\(\[][^\)\]]*[\)\]]", "", title).strip() or title
    answers = [_get("get", track_name=title, artist_name=artist, album_name=album, duration=duration)] if duration else []
    answers += [_get("search", track_name=t, artist_name=artist), _get("search", q=f"{artist} {t}")]
    recs, ids = [], set()
    for got in answers:
        for r in got if isinstance(got, list) else [got] if got else []:
            if r.get("id") not in ids:
                ids.add(r.get("id"))
                recs.append(r)
    now, now_timed = words(current), bool((current or {}).get("timed"))
    for r in ranked(recs, title, artist, duration):
        if r.get("id") in seen:
            continue
        got = lyrics_of(r)
        if got and (words(got) != now or (got["timed"] and not now_timed)):
            return got
    return None


# ---- what a track shows, and the Lyrics tab's buttons (app.py: lyrics_for, /api/lyrics/<rk>/find)
#
# A track's kept record (Store) is the lyrics found for it ("timed" and "lines" or "text", "from", "id"), with
# "chosen" (shown over Plex's own), "seen" (LRCLIB's record ids given before: never given again) and "removed"
# (Remove Lyrics: the track shows none, Plex's neither, till they're put back or others are found). A record may
# hold no lyrics at all: only "removed" (Plex's own were removed) or "seen".

def has(f):
    """Whether a kept record holds lyrics."""
    return bool(f) and "timed" in f


def off(f):
    """Whether a track's lyrics were removed (Remove Lyrics)."""
    return bool(f and f.get("removed"))


def shown(found, plex):
    """A track's lyrics: none when they were removed; ones found online and picked over Plex's
    ("Find New Lyrics"), else Plex's (plex(): its lyrics or None), else ones found online; with
    "plexToo" when Plex has its own besides. None: none."""
    if off(found):
        return None
    if has(found) and found.get("chosen"):
        return {**found, "plexToo": bool(plex())}
    return plex() or (found if has(found) else None)


def seen_of(found):
    """LRCLIB's record ids a track has been given (the one kept now among them)."""
    f = found or {}
    return list(dict.fromkeys(list(f.get("seen") or []) + ([f["id"]] if f.get("id") is not None else [])))


class NoneFound(Exception):
    """LRCLIB has no (other: .other) lyrics for the song."""

    def __init__(self, other):
        super().__init__("none found")
        self.other = other


def change(found, body, plex, song):
    """The Lyrics tab's buttons: a track's new record to keep, or None when nothing changes.
    body: {"remove": true} Remove Lyrics (what was found stays in the record, hidden, so it can be put
    back; its id stays in "seen", so a later search never brings the same ones back); {"back": true}
    Put Lyrics Back; {"plex": true} Use Plex's Lyrics; {"again": true} Find New Lyrics / Look For
    Lyrics Again (others than those shown, and than any given before); {} Find Lyrics Online.
    song: (title, artist, album, seconds). NoneFound when a search finds nothing."""
    if body.get("remove"):
        return None if off(found) else {**(found or {}), "removed": True}
    if body.get("back"):
        return {k: v for k, v in found.items() if k != "removed"} if off(found) else None
    if off(found) and body.get("plex"):
        return None
    if body.get("plex"):
        return {**found, "chosen": False} if has(found) and found.get("chosen") else None
    have = shown(found, plex)
    if have and not body.get("again"):
        return None
    seen = seen_of(found)
    other = bool(have or seen or off(found))        # (not the ones shown, removed or given before)
    res = find_other(*song, have, seen) if other else find(*song)
    if not res:
        raise NoneFound(other)
    if have or off(found):
        res["chosen"] = True                        # (picked over what was shown or removed: Plex's too)
    res["seen"] = list(dict.fromkeys(seen + ([res["id"]] if res.get("id") is not None else [])))[-50:]
    return res


class Store:
    """Lyrics found for tracks, by Plex rating key: one file each."""

    def __init__(self, folder):
        self.dir = folder

    def _path(self, rk):
        return os.path.join(self.dir, f"{int(rk)}.json")

    def get(self, rk):
        try:
            with open(self._path(rk), encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return None

    def stamp(self, rk):
        """When the track's were last changed (whole seconds), or 0 when there are none."""
        try:
            return int(os.path.getmtime(self._path(rk)))
        except OSError:
            return 0

    def put(self, rk, data):
        os.makedirs(self.dir, exist_ok=True)
        p = self._path(rk)
        with open(p + ".tmp", "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
        os.replace(p + ".tmp", p)
