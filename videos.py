"""Music videos: Plex's, which it keeps as extras on an artist (video files Plex found for
them, e.g. in a "Music Videos" folder), but doesn't tie to songs. Here each video is matched
to the artist's songs by title: "Artist - Song (Official Video) [4K]", "Song - Artist",
"Artist Song [OFFICIAL VIDEO]", "Artist ft. Other - Song" and so on, all come down to the
song's title, compared with the songs' titles brought down the same way.
"""
import html
import os
import re
import threading
import time
import unicodedata

# words that describe the video, not the song (only taken off the end: "Video Killed the
# Radio Star" keeps its "video")
NOISE = (r"official|officiel|music|video|videos|clip|lyrics?|hd|hq|uhd|[48]k|1080p|720p|remaster(?:ed)?|restored"
         r"|upgrade|version|explicit|uncensored|audio|visuali[sz]er")
DASHES = r"\s+[-‐–—|~:]\s+|\s+[–—]|[–—]\s+"
FEAT = r"\s+(?:ft\.?|feat\.?|featuring)\s+.*$"
BRACKETS = r"[\(\[\{][^\)\]\}]*[\)\]\}]"


def key(s):
    """A title brought down to letters and digits."""
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    s = s.replace("&", " and ")
    return re.sub(r"[^a-z0-9]+", "", s)


def strip_noise(s):
    """Without the words describing the video at its end ("Official Video HQ", "video in HQ"),
    a year after the title ("Gravity Hurts 2008"; "1985" alone is a song) and a copy's "_002"."""
    s = re.sub(r"_\d+\s*$", "", s or "")
    s = re.sub(rf"\b((?:{NOISE}))\s+in\s+((?:{NOISE}))\s*$", r"\1 \2", s, flags=re.I)
    words = s.split()
    while len(words) > 1 and re.fullmatch(rf"\W*(?:(?:{NOISE})|(?:19|20)\d\d)?\W*", words[-1], re.I):
        words.pop()
    return " ".join(words)


def song_key(title):
    """A song's title without its bracketed parts and featured artists."""
    t = re.sub(BRACKETS, " ", title or "")
    t = re.sub(FEAT, "", t, flags=re.I)
    return key(t)


def video_keys(title, artist):
    """What a video's title may say the song is, most likely first."""
    t = re.sub(BRACKETS, " ", title or "")                    # (Official Video), [4K]
    a = key(artist)
    a2 = a[3:] if a.startswith("the") else a                  # ("The All-American Rejects")
    out = []

    def add(k):
        if k and k not in (a, a2) and k not in out:
            out.append(k)

    def clean(s):
        return key(strip_noise(re.sub(FEAT, "", s, flags=re.I)))

    def is_artist(p):
        k = key(re.sub(FEAT, "", p, flags=re.I))
        return bool(a) and (k.startswith(a) or k.startswith(a2) or a.startswith(k) and len(k) > 3)

    parts = [p for p in re.split(DASHES, t) if p.strip()]
    if len(parts) >= 2:
        # the sides that aren't the artist (either order; "Artist ft. X - Song" too)
        rest = [p for p in parts if not is_artist(p)]
        if len(rest) < len(parts):
            add(clean(" ".join(rest)))
            for p in rest:
                add(clean(p))
        else:
            add(clean(parts[-1])); add(clean(parts[0]))
    # no dash: the artist's name at the start or the end ("Artist Song [OFFICIAL VIDEO]")
    k = clean(t)
    for n in (a, a2):
        if n and k.startswith(n):
            add(k[len(n):])
        if n and k.endswith(n):
            add(k[:-len(n)])
    add(k)
    return out


# ---- versions of a song's video (the original, a live one, an unplugged one...)
LIVE = re.compile(r"\b(live|alive|unplugged|in concert|concert|on tour|tour|festival|sessions?|midnight special|"
                  r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+(?:19|20)\d\d)\b", re.I)


def nfo(path):
    """The .nfo beside a video file ({"title", "artist", "album", "year"}: what's in it), or {}."""
    try:
        with open(os.path.splitext(path)[0] + ".nfo", encoding="utf-8-sig", errors="replace") as f:
            x = f.read(20000)
    except (OSError, ValueError):
        return {}
    out = {}
    for k in ("title", "artist", "album", "year"):
        m = re.search(rf"<{k}>([^<]*)</{k}>", x)
        if m and m.group(1).strip():
            out[k] = html.unescape(m.group(1).strip())
    return out


def extras(title, artist):
    """What a video's title says beyond the song and the artist: its bracketed parts and dash
    parts that aren't noise ("Kiss Alive IV", "MTV Unplugged", "1975"), as words."""
    a = key(artist)
    a2 = a[3:] if a.startswith("the") else a
    bits = re.findall(r"[\(\[\{]([^\)\]\}]*)[\)\]\}]", title or "")
    parts = [p for p in re.split(DASHES, re.sub(BRACKETS, " ", title or "")) if p.strip()]
    if len(parts) >= 3:
        bits += parts[2:]
    out = []
    for b in bits:
        words = b.split()                       # (the noise words off its end; a year stays: "Aug 9, 1995")
        while words and re.fullmatch(rf"\W*(?:{NOISE})\W*", words[-1], re.I):
            words.pop()
        b = " ".join(words)
        k = key(b)
        if not k or re.fullmatch(rf"(?:{NOISE})+", k) or k in (a, a2):
            continue
        out.append(b)
    return out


def describe(v, artist):
    """A video's version: {"variant": a short name for it ("KISS Symphony: Alive IV · 2003",
    "MTV Unplugged", ""), "live": a live one?}, from its .nfo's album and year, else its title."""
    info = v.get("nfo") or {}
    ex = extras(v.get("title"), artist)
    album = info.get("album") or ""
    year = str(info.get("year") or "") if re.fullmatch(r"(?:19|20)\d\d", str(info.get("year") or "")) else ""
    variant = " · ".join(x for x in (album, year) if x) or ", ".join(ex)
    live = bool(LIVE.search(" ".join([album, *ex, info.get("title") or ""])))
    return {"variant": variant, "live": live, "album": album, "year": year}


def track_live(t):
    return bool(LIVE.search(f"{t.get('album') or ''} {' '.join(re.findall(BRACKETS, t.get('title') or ''))}"))


def _albums_agree(a, b, artist):
    """A video's album and a song's are the same one ("KISS Symphony: Alive IV" = "Alive IV")."""
    a, b, n = key(a), key(b), key(artist)
    if not a or not b:
        return False
    if a == b:
        return True
    short, long_ = sorted((a, b), key=len)
    if short.startswith(n) and len(short) > len(n):
        short = short[len(n):]
    return len(short) >= 6 and short in long_


def rank(t, vs, artist):
    """A song's videos, the best for it first: the one from its album, then one as live as it
    is (a live album's song: a live video; a studio song: the original), then the closest in
    length."""
    live = track_live(t)

    def score(v):
        d = v.get("_d") or describe(v, artist)
        return (-(4 if _albums_agree(d["album"], t.get("album"), artist) else 0) - (2 if d["live"] == live else 0),
                abs((v.get("duration") or 0) - (t.get("duration") or 0)))
    return sorted(vs, key=score)


def match(videos, tracks, artist):
    """{track ratingKey: [video, ...]} for an artist's videos and songs: a video goes to
    every song of the artist with its title (the album version, the single, ...); each
    song's best first (rank)."""
    by = {}
    for t in tracks:
        by.setdefault(song_key(t.get("title")), []).append(t)
    out = {}
    for v in videos:
        v["_d"] = describe(v, artist)
        for k in video_keys(v.get("title"), artist):
            if k in by:
                for t in by[k]:
                    out.setdefault(str(t["ratingKey"]), []).append(v)
                break
    ts = {str(t["ratingKey"]): t for t in tracks}
    out = {rk: rank(ts[rk], vs, artist) if len(vs) > 1 else vs for rk, vs in out.items()}
    for v in videos:
        v.pop("_d", None)
    return out


VIDEO_EXT = (".mp4", ".m4v", ".mov", ".webm", ".mkv", ".ts", ".avi")


def folder_artists(entries):
    """The artists a music videos folder's entries name (4 Dec 2026, the lists' TV icon), each as key(): a folder
    each ("AC DC", as mvmove.py makes them), and a video file left loose in it, "Artist - Song.mp4". `entries`:
    (name, is a folder) pairs."""
    out = set()
    for name, is_dir in entries:
        if is_dir:
            k = key(name)
        elif name.lower().endswith(VIDEO_EXT):
            parts = re.split(DASHES, os.path.splitext(name)[0], maxsplit=1)
            k = key(re.sub(FEAT, "", parts[0], flags=re.I)) if len(parts) == 2 else ""
        else:
            k = ""
        if k:
            out.add(k)
    return out


class SongSet:
    """Which of the library's songs have a music video (the lists' TV icon, 4 Dec 2026): each artist's songs that
    match() gave a video, so the whole set is the same matching as Now Playing's. Kept per artist, so one artist's
    change (a video downloaded, Plex looking again) replaces just theirs."""

    def __init__(self):
        self.lock, self.by, self.at, self.server = threading.Lock(), {}, 0.0, None

    def put(self, artist, tracks):
        """An artist's {song ratingKey: [video, ...]} (artist_videos' "tracks"): theirs now."""
        with self.lock:
            if tracks:
                self.by[str(artist)] = frozenset(str(k) for k in tracks)
            else:
                self.by.pop(str(artist), None)

    def songs(self):
        with self.lock:
            return sorted({k for s in self.by.values() for k in s}, key=lambda k: (len(k), k))

    def artists(self):
        with self.lock:
            return set(self.by)

    def for_server(self, sid):
        """Another Plex server than the one these came from: what was kept is dropped."""
        with self.lock:
            if self.server != sid:
                self.by, self.at, self.server = {}, 0.0, sid


class Cache:
    """An artist's videos (Plex asked at most every `ttl` seconds per artist)."""

    def __init__(self, ttl=600):
        self.ttl, self.lock, self.data = ttl, threading.Lock(), {}

    def get(self, k, fetch):
        with self.lock:
            hit = self.data.get(k)
            if hit and time.time() - hit[0] < self.ttl:
                return hit[1]
        val = fetch()
        with self.lock:
            self.data[k] = (time.time(), val)
            if len(self.data) > 2000:
                for old in sorted(self.data, key=lambda x: self.data[x][0])[:500]:
                    del self.data[old]
        return val

    def peek(self, k):
        """What's kept for `k`, however old (None if nothing): for a list of everything, which mustn't ask Plex."""
        with self.lock:
            hit = self.data.get(k)
        return hit[1] if hit else None
