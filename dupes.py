"""Duplicate songs in the Plex library (Settings › StormAmp › Duplicate songs): the same song
there more than once. Read-only: it finds them, and you decide what to do in Plex.

The same song: the same main artist, the same title (ignoring "feat. …", bracketed extras and
punctuation), the same kind of version (a Live, Remix, Acoustic, Demo… one isn't the plain
song's duplicate) and lengths within LENGTH_SLACK seconds of each other.

Each group says what its copies have in common ("kinds": all that are true of it, so one can
be under more than one; "kind": the first of them, in this order):
  same-file    the same file in Plex twice (Plex's own mix-up: a rescan usually sorts it)
  same-folder  two files in one folder (a copy: "Song (1).flac", or a FLAC and its MP3)
  formats      in different formats (FLAC and M4A, MP3...), wherever they are
  same-album   on one album more than once: almost always a real duplicate
  albums       on different albums or singles: often a single and its album, or a
               compilation (some will be meant; the list is for looking at)
"""
import os
import re

from matcher import clean, norm, primary_artist, qualifiers, path_key, song_core

# version words beyond matcher's (in brackets or after " - " only: "Take Me Out" is a title)
MORE_VERSIONS = {"alternate", "take", "outtake", "rough", "early", "unreleased", "bootleg", "dub", "vip", "rework",
                 "rerecorded", "re-recorded", "redux", "reimagined", "clean", "explicit"}
LENGTH_SLACK = 3.0          # seconds: lengths further apart than this are different recordings
KINDS = ("same-file", "same-folder", "formats", "same-album", "albums")


def _song(t):
    """What a track's song is, for grouping: (artist, title, version words)."""
    f = t.get("file") or ""
    stem = os.path.splitext(os.path.basename(f.replace("\\", "/")))[0] if f else ""
    more = set()
    for s, dash in ((t.get("title") or "", True), (stem, False)):     # (a file's "01 - Title": not a version)
        for inner in re.findall(r"[\(\[]([^\)\]]*)[\)\]]", s) + (re.findall(r"\s-\s(.*)$", s) if dash else []):
            more |= MORE_VERSIONS & set(norm(inner).replace("-", " ").split() + norm(inner).split())
    # (song_core: core(), but "Alone With You" isn't "Alone", and a Japanese or Cyrillic title isn't "": audit
    # 2026-12-11, 3)
    return (primary_artist(t.get("artist") or t.get("albumArtist") or ""),
            song_core(clean(t.get("title") or ""), t.get("artist") or t.get("albumArtist") or ""),
            qualifiers(t.get("title") or "", stem) | frozenset(more))


def _by_length(tracks):
    """Tracks split where the lengths jump by more than LENGTH_SLACK (sorted by length; a track
    with no length goes with the others)."""
    known = sorted((t for t in tracks if t.get("duration")), key=lambda t: t["duration"])
    unknown = [t for t in tracks if not t.get("duration")]
    runs, run = [], []
    for t in known:
        if run and t["duration"] - run[-1]["duration"] > LENGTH_SLACK * 1000:
            runs.append(run); run = []
        run.append(t)
    if run:
        runs.append(run)
    if unknown:
        if runs:
            runs[0] += unknown
        else:
            runs.append(unknown)
    return runs


def _ext(t):
    return os.path.splitext(t.get("file") or "")[1].lstrip(".").lower()


def _folder(t):
    return path_key(t["file"]).rsplit("\\", 1)[0] if t.get("file") else None


def kinds(run):
    """What a group's copies have in common (KINDS, in order)."""
    paths = [path_key(t["file"]) for t in run if t.get("file")]
    distinct = {p: t for t, p in ((t, path_key(t["file"])) for t in run if t.get("file"))}
    folders = [_folder(t) for t in distinct.values()]
    # (by file: one file Plex has twice isn't the album having it twice)
    albums = [t.get("albumKey") for t in list(distinct.values()) + [t for t in run if not t.get("file")] if t.get("albumKey")]
    exts = {_ext(t) for t in distinct.values() if _ext(t)}
    out = []
    if len(set(paths)) < len(paths):
        out.append("same-file")
    if len(set(folders)) < len(folders):
        out.append("same-folder")
    if len(exts) > 1:
        out.append("formats")
    if len(set(albums)) < len(albums):
        out.append("same-album")
    if len(set(albums)) > 1:
        out.append("albums")
    return out


def _row(t):
    f = t.get("file") or ""
    ext = os.path.splitext(f)[1].lstrip(".").upper() if f else ""
    return {k: t.get(k) for k in ("ratingKey", "title", "artist", "albumArtist", "album", "albumKey", "artistKey",
                                  "year", "disc", "track", "duration", "plays", "rating", "addedAt", "file")} | {"format": ext}


def find(tracks):
    """The library's duplicate songs: {"groups": [{"kind", "kinds", "artist", "title", "tracks": [...]}],
    "counts": {kind: groups with it}, "extra": how many tracks beyond one of each}. In KINDS
    order of their first kind, then by artist and title."""
    by = {}
    for t in tracks:
        a, ti, q = _song(t)
        if not ti or not a:
            continue
        by.setdefault((a, ti, q), []).append(t)
    groups = []
    for (a, ti, q), ts in by.items():
        if len(ts) < 2:
            continue
        for run in _by_length(ts):
            if len(run) < 2:
                continue
            ks = kinds(run) or ["albums"]
            run = sorted(run, key=lambda t: (norm(t.get("album") or ""), t.get("disc") or 0, t.get("track") or 0))
            groups.append({"kind": ks[0], "kinds": ks, "artist": run[0].get("artist") or "", "title": run[0].get("title") or "",
                           "tracks": [_row(t) for t in run]})
    groups.sort(key=lambda g: (KINDS.index(g["kind"]), norm(g["artist"]), norm(g["title"])))
    counts = {k: sum(1 for g in groups if k in g["kinds"]) for k in KINDS}
    return {"groups": groups, "counts": counts, "extra": sum(len(g["tracks"]) - 1 for g in groups)}
