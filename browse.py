"""Artist > album > track browsing, grouped the way Plex shows an artist's page."""
import re

from matcher import norm
from textsearch import Index, allowed, best, key

# Plex's sections on an artist page, in display order. A release goes in the first
# section whose subformat it has; otherwise singles/EPs, otherwise Albums.
_BY_SUBFORMAT = [
    ("Live Albums", "Live"), ("Compilations", "Compilation"), ("Soundtracks", "Soundtrack"),
    ("Remixes", "Remix"), ("Demos", "Demo"), ("DJ Mixes", "DJ Mix"), ("Mixtapes", "Mixtape/Street"),
    ("Spoken Word", "Spoken Word"), ("Interviews", "Interview"),
]
SECTION_ORDER = ["Albums", "Singles & EPs"] + [s for s, _ in _BY_SUBFORMAT] + ["Broadcasts", "Appears On"]


def section_of(album):
    sub = album.get("subformat") or []
    for name, tag in _BY_SUBFORMAT:
        if tag in sub:
            return name
    fmt = album.get("format") or []
    if "Single" in fmt or "EP" in fmt:
        return "Singles & EPs"
    if "Broadcast" in fmt:
        return "Broadcasts"
    return "Albums"


class ByArtist(dict):
    """A dict by artist key that also answers for an artist's keys in the other music libraries (merge_artists): only
    the main ones are listed, but one Plex hands over itself (a playlist's songs carry their own library's) finds
    the same artist. same: {other key: main key}."""

    def __init__(self, items, same):
        super().__init__(items)
        self.same = same

    def main(self, key):
        return self.same.get(key, key)

    def __missing__(self, key):
        if key in self.same:
            return dict.__getitem__(self, self.same[key])
        raise KeyError(key)

    def __contains__(self, key):
        return dict.__contains__(self, self.main(key))

    def get(self, key, default=None):
        return dict.get(self, self.main(key), default)


def merge_artists(parts):
    """One artist for each act that's in several music libraries (24 Dec 2026): Plex gives an artist a key of its own in
    each. parts: each library's (tracks, artists, albums), in Plex's order. -> (tracks, artists, albums, same), the
    songs and albums under the first library's artist, and same: {other key: main key}. The albums stay as they are, two
    copies of one included; one moved keeps its own artist's key as "ownArtistKey" (editing in Plex needs it).

    The same act: the same name (matcher.norm), one of that name in each library, and never two that Plex's own agent
    gives different ids ("guid"): those are two acts who share a name. Two of a name inside one library: Plex keeps
    them apart, so which is the other library's isn't known, unless the ids say."""
    tracks, artists, albums, same = [], [], [], {}
    names = {}
    for n, (ts, ars, als) in enumerate(parts):
        tracks += ts
        artists += ars
        albums += als
        for a in ars:
            k = norm(a["title"]) or _sort_key(a["title"]).strip()
            if k:
                names.setdefault(k, []).append((n, a))
    for of in names.values():
        if len({n for n, _ in of}) < 2:
            continue
        ids = {a["guid"] for _, a in of if a.get("guid")}
        once = lambda those: len({n for n, _ in those}) == len(those)      # (one in each library)
        acts = [of] if len(ids) < 2 and once(of) else [[x for x in of if x[1].get("guid") == g] for g in sorted(ids)]
        for those in acts:
            if len(those) < 2 or not once(those):
                continue
            main = those[0][1]
            for _, a in those[1:]:
                same[a["key"]] = main["key"]
                if a.get("thumb") and not main.get("thumb"):
                    main["thumb"] = a["thumb"]
    if same:
        artists = [a for a in artists if a["key"] not in same]
        for x in albums:
            k = same.get(x.get("artistKey"))
            if k:
                x["ownArtistKey"], x["artistKey"] = x["artistKey"], k
        for t in tracks:
            t["artistKey"] = same.get(t.get("artistKey"), t.get("artistKey"))
    return tracks, artists, albums, same


def _sort_key(s):
    return (s or "").casefold()


def _as_typed(query, words):
    """`words` (searched words, textsearch.key) as the person typed them, to say which were
    left out of a search."""
    out = [w for w in query.split() if set(key(w).split()) & set(words)]
    return out or list(words)


class Browser:
    def __init__(self, artists, albums, tracks, same=None):
        self.tracks_by_album = {}
        for t in tracks:
            self.tracks_by_album.setdefault(t.get("albumKey"), []).append(t)
        for ts in self.tracks_by_album.values():
            ts.sort(key=lambda t: (t.get("disc") or 1, t.get("track") or 0, _sort_key(t.get("title"))))
        # albums with no tracks (e.g. everything deleted) aren't worth showing
        self.albums = {a["key"]: a for a in albums if a["key"] in self.tracks_by_album}
        same = same or {}               # (artists in several music libraries: merge_artists)
        self.albums_by_artist = ByArtist({}, same)
        for a in self.albums.values():
            self.albums_by_artist.setdefault(a["artistKey"], []).append(a)
        self.artists = sorted((a for a in artists if a["key"] in self.albums_by_artist),
                              key=lambda a: _sort_key(a["sort"]))
        self.artist_by_key = ByArtist({a["key"]: a for a in self.artists}, same)
        # for search(): an artist by its name; an album by its name and artist; a song by its
        # title, artist and album (textsearch.py)
        self._artist_ix = Index([[a["title"], a["sort"]] for a in self.artists], primary=2)
        self._album_list = list(self.albums.values())
        self._album_ix = Index([[a["title"], a["artist"]] for a in self._album_list], second=(1,))
        self._track_list = [t for t in tracks if t.get("albumKey") in self.albums]
        self._track_ix = Index([[t["title"], t.get("artist"), t.get("album"), t.get("albumArtist")]
                                for t in self._track_list], second=(1, 3))
        # track-level credits that differ from the album artist, for "Appears On"
        self.credits = [(t["albumKey"], t.get("artistKey"), norm(t["artist"])) for t in tracks
                        if t.get("artist") and t["artist"] != t.get("albumArtist")]

    def _album_card(self, a):
        ts = self.tracks_by_album[a["key"]]
        return {"key": a["key"], "title": a["title"], "artist": a["artist"], "year": a.get("year"),
                "thumb": a.get("thumb"), "tracks": len(ts), "duration": sum(t.get("duration") or 0 for t in ts)}

    def artist_list(self):
        return [{"key": a["key"], "title": a["title"], "sort": a["sort"], "thumb": a.get("thumb"),
                 "albums": len(self.albums_by_artist[a["key"]])} for a in self.artists]

    def artist(self, key):
        art = self.artist_by_key.get(key)
        if not art:
            return None
        key = art["key"]                # (asked for by its key in another library: merge_artists)
        sections = {}
        for a in self.albums_by_artist[key]:
            sections.setdefault(section_of(a), []).append(a)
        # Appears On: other artists' albums with a track credited to this artist
        guest = self._guest_albums(art)
        if guest:
            sections["Appears On"] = guest
        newest = lambda a: (a.get("date") or str(a.get("year") or ""), _sort_key(a["title"]))
        return {"artist": {"key": art["key"], "title": art["title"], "thumb": art.get("thumb")},
                "sections": [{"name": s, "albums": [self._album_card(a) for a in sorted(sections[s], key=newest, reverse=True)]}
                             for s in SECTION_ORDER if s in sections]}

    def _guest_albums(self, art):
        """Other artists' albums with a track credited to this artist."""
        pat = re.compile(r"(^|\W)" + re.escape(norm(art["title"])) + r"($|\W)")
        guest = {alb for alb, by, credit in self.credits if by != art["key"] and pat.search(credit)}
        return [self.albums[k] for k in guest if k in self.albums]

    def _with_songs(self, only):
        """(Only Songs With Videos, 30 Dec 2026.) Of the songs `only` (their ratingKeys): the albums they're on and those
        albums' artists, as (album keys, artist keys)."""
        albums = {t["albumKey"] for t in self._track_list if str(t.get("ratingKey")) in only}
        return albums, {self.albums[k]["artistKey"] for k in albums}

    def within(self, key, query, limits=(60, 200), only=None):
        """Only one artist's albums and songs with every word of the query (their page's search box, 2026-12-27): theirs,
        and the songs on others' albums that credit them. {"albums", "tracks", "totals"}, best first; None: no such artist."""
        art = self.artist_by_key.get(key)
        if not art:
            return None
        own = self.albums_by_artist[art["key"]]
        guest = self._guest_albums(art)
        pat = re.compile(r"(^|\W)" + re.escape(norm(art["title"])) + r"($|\W)")
        songs = [t for a in own for t in self.tracks_by_album[a["key"]]]
        songs += [t for a in guest for t in self.tracks_by_album[a["key"]] if pat.search(norm(t.get("artist") or ""))]
        # (a song's artist only when it says more than the page's own name: a guest's name finds it, theirs doesn't find all)
        albums = best(own + guest, query, lambda a: [a["title"]])
        guests = lambda t: (t.get("artist") or "").replace(art["title"], " ").strip()
        tracks = best(songs, query, lambda t: [t["title"], t.get("album"), *([guests(t)] if guests(t) else [])])
        if only is not None:            # (before the limits, so none is missed past them)
            keep = self._with_songs(only)[0]
            albums = [a for a in albums if a["key"] in keep]
            tracks = [t for t in tracks if str(t.get("ratingKey")) in only]
        return {"albums": [{**self._album_card(a), "artistKey": a["artistKey"]} for a in albums[:limits[0]]],
                "tracks": tracks[:limits[1]], "totals": [len(albums), len(tracks)]}

    def search(self, query, limits=(20, 40, 100), only=None):
        """Artists, albums and songs with every word of the query (textsearch.py): an album's
        words may be in its name or its artist's, a song's in its title, artist or album, in
        any order, with a small typo allowed ("linkim parl numb"). Exact names first, then
        names starting with it, then the most of it in the name itself.
        When nothing has every word, the ones with all but one are given instead and
        "ignored" says which word was left out: a song's featured artist is often in none of
        the names Plex holds ("hey there delilah lolo": Plex says only Plain White T's), and
        that shouldn't hide the song itself.
        only: a set of ratingKeys; just those songs, and the albums and artists that have any of them."""
        def find(ix, rows, tiebreak, k, drop):
            hits = sorted(ix.find(query, k, drop, with_missing=True), key=lambda h: (h[0], tiebreak(rows[h[1]])))
            return [rows[d] for _, d, _ in hits], (hits[0][2] if hits else ())

        toks = key(query).split()
        missed = ()
        # typos only when nothing (artist, album or song) is found without: one a word, then
        # two. Then the same again allowing one word of the query to be missing.
        for drop in (0, 1):
            for k in range(0, 1 + max((allowed(t) for t in toks), default=0)):
                artists, m_ar = find(self._artist_ix, self.artists, lambda a: _sort_key(a["sort"]), k, drop)
                albums, m_al = find(self._album_ix, self._album_list,
                                    lambda a: (_sort_key(a["artist"]), -(a.get("year") or 0)), k, drop)
                tracks, m_t = find(self._track_ix, self._track_list,
                                   lambda t: (_sort_key(t.get("artist")), _sort_key(t.get("album")), t.get("track") or 0), k, drop)
                if artists or albums or tracks:
                    break
            if artists or albums or tracks:
                missed = next((m for m in (m_t, m_al, m_ar) if m), ())
                break
        if only is not None:            # (before the limits, so none is missed past them)
            in_albums, in_artists = self._with_songs(only)
            artists = [a for a in artists if a["key"] in in_artists]
            albums = [a for a in albums if a["key"] in in_albums]
            tracks = [t for t in tracks if str(t.get("ratingKey")) in only]
        a_lim, al_lim, t_lim = limits
        return {
            "artists": [{"key": a["key"], "title": a["title"], "sort": a["sort"], "thumb": a.get("thumb"),
                         "albums": len(self.albums_by_artist[a["key"]])} for a in artists[:a_lim]],
            "albums": [{**self._album_card(a), "artistKey": a["artistKey"]} for a in albums[:al_lim]],
            "tracks": tracks[:t_lim],
            "totals": [len(artists), len(albums), len(tracks)],
            "ignored": _as_typed(query, missed),
        }

    def album(self, key):
        a = self.albums.get(key)
        if not a:
            return None
        return {"album": {**self._album_card(a), "artistKey": a["artistKey"], "section": section_of(a)},
                "tracks": self.tracks_by_album[key]}
