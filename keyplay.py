"""Picking music by name, for an API key that may choose what plays ("play" keys, auth.py; 2026-11-13).

Home Assistant's voice assistant passes on what it heard, minus the player's name: "In The End from my
favourite playlist", "my Gym playlist", "the playlist Road Trip", "Numb by Linkin Park". find() says what that
could be, best first: a song in one of the person's playlists, a playlist, or songs in the library. Each result
names what to play by ids only (a playlist's id, a song's ratingKey); app.py builds the queue itself, so a key
never hands a player tracks of its own.

Pure: the caller gives the person's playlists, a way to read one's songs, and a library search.
"""
import re

from textsearch import Index, key

PLAYLIST_WORDS = r"(?:play\s*list|list|mix)"
_LEAD = re.compile(r"^\s*(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:play|put\s+on|start|shuffle)\s+", re.I)
_TAIL = re.compile(r"\s+(?:please|now|for\s+me)\s*$", re.I)
_FROM = re.compile(r"\s+(?:from|off|out\s+of)\s+", re.I)
_OWNER = re.compile(r"^(?:my|our|the|a)\s+", re.I)
_PL_END = re.compile(rf"\s+{PLAYLIST_WORDS}$", re.I)
_PL_START = re.compile(rf"^(?:(?:my|our|the|a)\s+)?{PLAYLIST_WORDS}\s+(?:called\s+|named\s+)?", re.I)
MAX = 10


def tidy(q):
    """What was asked, without "play" and "please" around it."""
    q = (q or "").strip().strip(".!?\"'“”").strip()
    q = _LEAD.sub("", q)
    return _TAIL.sub("", q).strip()


def playlist_part(s):
    """(the name, True) when s says it's a playlist ("my Gym playlist", "the playlist Gym"),
    else (s without "my"/"the", False)."""
    s = s.strip()
    m = _PL_START.match(s)
    if m:
        return s[m.end():].strip(), True
    if _PL_END.search(s):
        return _OWNER.sub("", _PL_END.sub("", s)).strip(), True
    return _OWNER.sub("", s).strip(), False


def best_playlists(name, playlists):
    """The playlists whose title has every word of name (a small typo allowed), best first; one
    named exactly that first of all."""
    if not key(name) or not playlists:
        return []
    idx = Index([[p.get("title") or ""] for p in playlists])
    k = key(name)
    hits = sorted(idx.find(name), key=lambda h: (key(playlists[h[1]].get("title")) != k, h[0]))
    return [playlists[d] for _, d in hits]


def _songs_in(query, items):
    """The songs among items matching query (title first, then artist), best first."""
    q = re.sub(r"\s+by\s+", " ", query, flags=re.I)
    if not key(q) or not items:
        return []
    idx = Index([[t.get("title") or "", t.get("artist") or "", t.get("album") or "", t.get("albumArtist") or ""]
                 for t in items], second=(1, 3))
    k = key(q)
    hits = sorted(idx.find(q), key=lambda h: (key(items[h[1]].get("title")) != k, h[0]))
    seen, out = set(), []
    for _, d in hits:
        rk = str(items[d].get("ratingKey"))
        if rk not in seen:
            seen.add(rk)
            out.append(items[d])
    return out


def _song(t, pl=None):
    return {"kind": "song", "playlist": pl["id"] if pl else None, "playlistTitle": pl.get("title") if pl else None,
            "track": str(t["ratingKey"]), "title": t.get("title") or "", "artist": t.get("artist") or "",
            "album": t.get("album") or "", "albumKey": str(t.get("albumKey") or "")}


def _playlist(pl):
    return {"kind": "playlist", "playlist": pl["id"], "playlistTitle": pl.get("title") or "", "track": None,
            "title": pl.get("title") or "", "count": pl.get("count")}


def find(query, playlists, items_of, search_library):
    """What query could mean, best first (at most MAX). items_of(playlist) -> its songs;
    search_library(text) -> library songs, best first."""
    q = tidy(query)
    if not q:
        return []
    out, seen = [], set()

    def add(r):
        k = (r["kind"], r["playlist"], r["track"])
        if k not in seen:
            seen.add(k)
            out.append(r)

    # "<song> from <playlist>": each "from" tried (a song's own title may have one: "Greetings from Mars")
    for m in _FROM.finditer(q):
        song, (name, _) = q[:m.start()].strip(), playlist_part(q[m.end():])
        if not song or not name:
            continue
        for pl in best_playlists(name, playlists)[:2]:
            hits = _songs_in(song, items_of(pl))
            for t in hits[:3]:
                add(_song(t, pl))
            if hits:
                break
    # a playlist by name
    name, said = playlist_part(q)
    pls = best_playlists(name, playlists)
    exact = [p for p in pls if key(p.get("title")) == key(name)]
    if said or exact:
        for p in pls[:3]:
            add(_playlist(p))
    # songs in the library
    if not said:
        for t in search_library(re.sub(r"\s+by\s+", " ", q, flags=re.I))[:5]:
            add(_song(t))
        for p in pls[:2]:                              # (a playlist named partly so: after the songs)
            add(_playlist(p))
    return out[:MAX]
