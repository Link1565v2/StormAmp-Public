"""Top Tracks on a library artist's page (2026-12-12, the owner's ask): their most popular songs.

The order, as the owner chose it: Tidal's popular list for the artist first (in Tidal's order; the
library's copy where it has the song, Tidal's own where not), then the artist's other songs in the
library by Plex's popularity (its "ratingCount", from Plex's music agent), then by this person's
own plays. Each song once: the same title (however it's written) only the first time, so a hit on
the album, a single and a compilation shows once. Songs nobody has played and Plex has no
popularity for are left out.

No I/O here: app.py hands over what it found (tests/check_toptracks.py gives fakes).

Which Tidal artist is the library's (2026-12-16, the user: Tidal's list was "showing unrelated artists"): before,
the first of Tidal's search results with the same name was taken, so of two bands called Ghost the wrong one could
come, and "The" was cut off as three letters ("Them" was "M"; a name with no Latin letters was "" and met any other).
Now only a name that is the same however it's written (artist_key) can be theirs, and only when the library agrees:
Tidal's albums or popular songs for them that the library has of that artist (pick_artist). None agree, or two
agree equally with nothing (an id someone follows) to choose between them: no Tidal list, the library's own instead.
And of Tidal's list, only the songs that credit that artist (own_tracks).
"""
import collections
import re
import unicodedata

import textsearch
from tidal import album_core

MOST = 25        # the longest the list gets (the page shows 10 until Show More)

# (a bracket or " - " part that makes it another recording: kept, so "Numb (Live)" isn't "Numb")
_OTHER = re.compile(r"(?<![a-z])(live|remix|mix|acoustic|demo|instrumental|unplugged|karaoke|a cappella|acapella"
                    r"|orchestral|piano|session)(?![a-z])")


def _title_key(title):
    """The song's title for "the same song": any bracketed or " - " part dropped ("(feat. Jay-Z)", "(Put a Ring
    on It)", "- 2011 Remaster") unless it says it's another recording (live, a remix, acoustic...)."""
    t = (title or "").casefold()
    t = re.sub(r"\s*[\(\[]([^\)\]]*)[\)\]]", lambda m: m.group(0) if _OTHER.search(m.group(1)) else "", t)
    t = re.sub(r"\s+-\s+(.*)$", lambda m: m.group(0) if _OTHER.search(m.group(1)) else "", t)
    return re.sub(r"[^\w]+", " ", t).strip()


def _lib_item(t, why):
    return {"id": None, "title": t.get("title", ""), "artist": t.get("artist", ""), "album": t.get("album", ""),
            "duration": t.get("duration") or 0, "lib": t, "why": why}


def rank(tidal_top, songs, plays, most=MOST):
    """The list: [{"id" (Tidal's, or None), "title", "artist", "album", "duration", "lib" (the
    library's track, or None), "why": "tidal" | "plex" | "plays"}, ...] best first, at most `most`.
    tidal_top: Tidal's popular songs as app.py marks them (each with "lib": the library's copy or
    None), most popular first. songs: the artist's library songs (with "popular": Plex's
    ratingCount, where it has one). plays: {ratingKey: this person's plays}."""
    out, seen_rk, seen_title = [], set(), set()

    def add(item):
        rk = str((item.get("lib") or {}).get("ratingKey") or "")
        k = _title_key(item["title"])
        if (rk and rk in seen_rk) or (k and k in seen_title):
            return
        if rk:
            seen_rk.add(rk)
        if k:
            seen_title.add(k)
        out.append(item)

    # (Tidal's song the matcher didn't find in the library, but the artist has a song of that title within 15 s of
    # its length: that one, so it plays from the library. The matcher is strict for playlists; this is a list to play)
    by_title = {}
    for t in songs:
        by_title.setdefault(_title_key(t.get("title")), []).append(t)
    for t in tidal_top or []:
        if not t.get("lib"):
            near = [x for x in by_title.get(_title_key(t.get("title")), [])
                    if abs((x.get("duration") or 0) - (t.get("duration") or 0)) <= 15000]
            if near:
                t = {**t, "lib": near[0]}
        add({**t, "why": "tidal"})
    by_plex = sorted((t for t in songs if (t.get("popular") or 0) > 0),
                     key=lambda t: (-(t.get("popular") or 0), -plays.get(str(t.get("ratingKey")), 0)))
    for t in by_plex:
        add(_lib_item(t, "plex"))
    by_plays = sorted((t for t in songs if plays.get(str(t.get("ratingKey")), 0) > 0),
                      key=lambda t: -plays.get(str(t.get("ratingKey")), 0))
    for t in by_plays:
        add(_lib_item(t, "plays"))
    return out[:most]


# ---- which Tidal artist is the library's (2026-12-16)
CANDIDATES = 4   # (the most same-named artists looked into: each is a page asked of Tidal)


def artist_key(name):
    """An artist's name as compared: letters folded (Beyoncé is Beyonce, LØLØ is LOLO), "&", "+" and "and" one, a
    leading "The" as a word dropped (The Beatles is Beatles; Them stays Them), spaces and marks gone (AC/DC is ACDC).
    A name with no Latin letters or digits keeps its own characters (きゃりー, !!!), so it never meets any other."""
    raw = unicodedata.normalize("NFKC", name or "").casefold()
    k = textsearch.key(raw.replace("&", " and ").replace("+", " and "))
    if k:
        words = [w for w in k.split() if w != "and"]
        if len(words) > 1 and words[0] == "the" and words[1:] != ["the"]:      # (The The is itself)
            words = words[1:]
        return "".join(words)
    return re.sub(r"\s+", "", raw)


def agreement(page, aid, lib_albums, lib_songs):
    """How far the library agrees that this Tidal artist page ({"albums", "top"}) is its artist's: 2 for each of their
    own albums on Tidal (by this id) the library has by name, 1 for each of their popular songs it has."""
    if not page:
        return 0
    alb = lambda t: album_core(textsearch.fold(t or ""))          # (Ágætis byrjun is Agaetis byrjun)
    have_al = {alb(t) for t in lib_albums if t} - {""}
    have_tr = {_title_key(textsearch.fold(t)) for t in lib_songs if t} - {""}
    al = {alb(a.get("title")) for a in page.get("albums") or [] if not aid or a.get("artistId") in (None, aid)}
    tr = {_title_key(textsearch.fold(t.get("title") or "")) for t in own_tracks(page.get("top") or [], aid)}
    return 2 * len((al - {""}) & have_al) + len((tr - {""}) & have_tr)


def pick_artist(name, found, page_of, lib_albums, lib_songs, stored=()):
    """The Tidal artist that is surely the library's `name`, and why: ({"id", "name"}, "only") / (…, "best") /
    (…, "followed"), or (None, "noName" | "unsure" | "tied"). found: Tidal's search results [{"id", "name"}].
    stored: Tidal artists someone already follows ([{"id", "name"}]): looked into even if the search missed them,
    and the one to take when two agree equally. page_of(id): that artist's page ({"albums", "top"}) or None.
    lib_albums, lib_songs: the titles of the library artist's albums and songs."""
    k = artist_key(name)
    cands, ids = [], set()
    for x in list(found or []) + list(stored or []):
        if x.get("id") and x["id"] not in ids and k and artist_key(x.get("name")) == k:
            ids.add(x["id"])
            cands.append(x)
    if not cands:
        return None, "noName"
    stored_ids = {x.get("id") for x in stored or []}
    # (the followed first, so a common name's many artists never crowd them out)
    cands = sorted(cands, key=lambda x: x["id"] not in stored_ids)[:CANDIDATES]
    scored = [(agreement(page_of(x["id"]), x["id"], lib_albums, lib_songs), x) for x in cands]
    best = max(s for s, _ in scored)
    if best <= 0:
        return None, "unsure"
    top = [x for s, x in scored if s == best]
    if len(top) == 1:
        return top[0], "only" if len(cands) == 1 else "best"
    mine = [x for x in top if x["id"] in stored_ids]
    if len(mine) == 1:
        return mine[0], "followed"
    return None, "tied"


def own_tracks(tracks, aid):
    """Of an artist's Tidal tracks, those crediting them (by id: as the main artist or among the others)."""
    def credits(t):
        ids = t.get("artistIds")
        return aid in ids if ids is not None else t.get("artistId") == aid
    return [t for t in tracks or [] if not aid or credits(t)]


def on_own_releases(marked, page, aid, lib_songs):
    """Of Tidal's list (_tidal_marked's, each with "lib" and "albumId"), the songs you have, and the others only when
    they're on one of the artist's own releases on their page (by their id). Tidal credits songs from someone else's
    release to an artist's id now and then: Meter's list had three songs off a Polish band's EP, credited to Meter's
    id but not among Meter's own releases (2026-12-16, the user: "still not right")."""
    own = {a.get("id") for a in (page or {}).get("albums") or [] if a.get("artistId") == aid} - {None}
    have = {_title_key(textsearch.fold(t or "")) for t in lib_songs or []} - {""}
    return [x for x in marked or [] if x.get("lib") or x.get("albumId") in own
            or _title_key(textsearch.fold(x.get("title") or "")) in have]


def played_first(keys, rows, artists_of):
    """Library artists' keys, the most played first (16 Dec, the user: "Prioritise actually played"): everyone's plays
    (foryou.py's rows [at, ratingKey, account, ms]), each counted for the artists artists_of(ratingKey) gives. The
    never-played keep their order, after."""
    n = collections.Counter()
    for r in rows or []:
        for a in artists_of(str(r[1])):
            n[str(a)] += 1
    keys = [str(k) for k in keys]
    at = {k: i for i, k in enumerate(keys)}
    return sorted(keys, key=lambda k: (-n[k], at[k]))
