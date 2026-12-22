"""Recently Downloaded (the owner's, 2026-11-17): what StormAmp has had Tidarr download lately,
newest first, so the owner can go straight in and fix each one's song, album and artist details.

Only StormAmp's own Tidarr downloads are listed (the owner's choice): what StormAmp asked Tidarr
for is what StormAmp knows it brought in. Music copied into the library by hand, or downloaded in
Tidarr itself, isn't here.

Where it comes from: app.py's TidarrGot (tidarr-got.json) already keeps every download for
KEEP_DAYS days - the Tidal id, whether it came as a song or an album, when, and who asked. Since
this (2026-11-17) it keeps the name too, taken from Tidarr's queue as it's queued, so a download
still reads properly long after Tidarr's own list is cleared. Older entries have no name: their
name comes from Tidarr's queue while it's still listed there, else the row says the Tidal id.

This module only sorts out *what* was downloaded. app.py hands in the two things that need the
library and Tidarr (`find`, to match a download to the Plex album or song it became, and the
queue), so everything here can be tested with plain dicts: tests/check_recent.py.
"""
import time

DAY_CHOICES = [7, 30, 90]       # the page's buttons, plus "All" (which means KEEP_DAYS)
DEFAULT_DAYS = 30

# What "Needs Info" looks for. Genre isn't in the library index (it would be a Plex call per
# album), so it isn't checked here: the editor shows it when a row is opened.
NEEDS_LABELS = {"year": "Year", "art": "Art", "albumArtist": "Album Artist", "album": "Album"}


def groups(got, now=None, days=DEFAULT_DAYS, keep_days=None):
    """The downloads in `got` (TidarrGot's {key: {"from", "kind", "at", "by", "title", "artist"}}),
    newest first, within the last `days`: [{"id", "kind", "at", "by", "title", "artist"}].

    One download, one row: an album's own entry and the entries for each of its songs are all the
    one album download (they share "from"), and a song asked for on its own is its own row.
    """
    now = time.time() if now is None else now
    since = now - max(days, 0) * 86400
    if keep_days:
        since = max(since, now - keep_days * 86400)
    out = {}
    for rec in (got or {}).values():
        if not isinstance(rec, dict):
            continue
        tid, kind, at = str(rec.get("from") or ""), rec.get("kind"), rec.get("at") or 0
        if not tid or kind not in ("track", "album") or at < since:
            continue
        was = out.get((kind, tid))
        if was and was["at"] >= at and (was["title"] or not rec.get("title")):
            continue        # (the same download seen again: keep the earliest, and any name)
        out[(kind, tid)] = {"id": tid, "kind": kind, "at": int(at), "by": rec.get("by"),
                            "title": str(rec.get("title") or "") or (was or {}).get("title", ""),
                            "artist": str(rec.get("artist") or "") or (was or {}).get("artist", "")}
    return sorted(out.values(), key=lambda r: (-r["at"], r["kind"], r["id"]))


def needs(found):
    """What a library album or song is missing, as words for the row ("Year", "Art", ...), from
    what the library index holds. `found` is `find`'s answer (None for one Plex hasn't got yet)."""
    if not found:
        return []
    want = ["year", "art", "albumArtist"] + (["album"] if found.get("editKind") == "track" else [])
    return [NEEDS_LABELS[k] for k in want if not found.get(k)]


def build(rows, find, queue=None, names=None, now=None, days=DEFAULT_DAYS, keep_days=None):
    """The page's answer. `rows`: groups() above. `find(row)` -> what the library has of that
    download ({"key", "editKind", "title", "artist", "thumb", "year", "tracks", "album",
    "albumArtist"}) or None; it's handed the row with its name filled in, and isn't called at
    all for one with no name (there'd be nothing to search by). `queue`: Tidarr's queue
    ({tidal id: {"state", "title", "artist", ...}}), for a name a download hasn't got and to say
    how one not in Plex yet is going.

    Each item: the download, the library item to edit ("key"/"editKind", None until Plex has it),
    what it's missing ("needs"), where it is if not in the library yet ("state"), and the name
    (the library's own spelling when it has it, else what was kept, else Tidarr's).
    """
    q, nm, out = queue or {}, names or {}, []
    for r in rows:
        # the name first (what was kept with it, else Tidarr's), because that's what the library
        # is searched by; a download with no name at all is never matched to anything
        qr, tr = q.get(r["id"]) or {}, nm.get((r["kind"], r["id"])) or {}
        named = {**r, "title": r["title"] or qr.get("title") or tr.get("title") or "",
                 "artist": r["artist"] or qr.get("artist") or tr.get("artist") or ""}
        found = (find(named) or None) if named["title"] else None
        title = (found or {}).get("title") or named["title"]
        artist = (found or {}).get("artist") or named["artist"]
        out.append({
            "id": r["id"], "kind": r["kind"], "at": r["at"], "by": r["by"],
            "title": title, "artist": artist,
            "key": (found or {}).get("key"), "editKind": (found or {}).get("editKind"),
            # the album page to open: an album download's own, a song download's album
            "albumKey": (found or {}).get("albumKey"), "artistKey": (found or {}).get("artistKey"),
            "thumb": (found or {}).get("thumb"), "year": (found or {}).get("year"),
            "tracks": (found or {}).get("tracks"),
            "needs": needs(found),
            # not in the library yet: how Tidarr's going with it, as far as it still says
            "state": None if found else (qr.get("state") or None),
            "error": bool(qr.get("error")) if not found else False,
        })
    return {"days": days, "keepDays": keep_days, "choices": list(DAY_CHOICES), "items": out}
