"""YouTube Music's songs and albums for the library's search (2026-11-28): "On YouTube Music",
beside "On Tidal", to preview in YouTube's own player and download with yt-dlp (ytdl.py).

It searches as nobody: a ytmusicapi with no sign-in, so the owner's YouTube Music session (and
whoever else's) is never used or put at risk for it. YouTube Music answers a search the same
way signed out, bar the owner's uploads, which aren't wanted here anyway.

`api` is anything with ytmusicapi's search() and get_album() (tests hand in a stand-in).
"""
import re
import threading
import time

import textsearch

THUMB_SIZE = re.compile(r"=w\d+-h\d+[^/?#]*$")
VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
ALBUM_ID = re.compile(r"MPREb_[A-Za-z0-9_-]{6,40}")
CHANNEL_ID = re.compile(r"UC[A-Za-z0-9_-]{22}")
CACHE_S = 600            # (a search asked again within 10 minutes: the same answer)


class FindError(Exception):
    def __init__(self, msg, status=502):
        super().__init__(msg)
        self.status = status


def image(thumbs, size=544):
    """The biggest of a result's covers, asked for at `size` (YouTube Music's own covers resize by
    their address: "=w60-h60-l90-rj"); a video's own picture as it is."""
    thumbs = [t for t in thumbs or [] if isinstance(t, dict) and t.get("url")]
    if not thumbs:
        return None
    u = max(thumbs, key=lambda t: (t.get("width") or 0))["url"]
    return THUMB_SIZE.sub(f"=w{size}-h{size}-l90-rj", u) if "googleusercontent.com" in u else u


def _secs(r):
    s = r.get("duration_seconds")
    if s is None and r.get("duration"):
        parts = [int(x) for x in str(r["duration"]).split(":") if x.isdigit()]
        s = sum(p * 60 ** i for i, p in enumerate(reversed(parts)))
    return int(s or 0)


def _names(r):
    return [a.get("name") for a in r.get("artists") or [] if isinstance(a, dict) and a.get("name")]


def song(r, album=None):
    """A song as the page shows it: id (its videoId), title, artist, album, albumId, duration (ms), image."""
    al = r.get("album") if isinstance(r.get("album"), dict) else {}
    names = _names(r) or (album or {}).get("artists") or []
    return {"id": r.get("videoId") or "", "title": r.get("title") or "", "artist": ", ".join(names),
            "artists": names, "artistIds": [c["id"] for c in _credits(r) if c["id"]], "credits": _credits(r), "album": al.get("name") or (album or {}).get("title") or "",
            "albumId": al.get("id") or (album or {}).get("id") or None,
            "duration": _secs(r) * 1000, "explicit": bool(r.get("isExplicit")),
            "image": image(r.get("thumbnails")) or (album or {}).get("image"),
            **({"number": r["trackNumber"]} if isinstance(r.get("trackNumber"), int) else {}),
            **({"year": (album or {}).get("year")} if (album or {}).get("year") else {})}


OFFICIAL = "MUSIC_VIDEO_TYPE_OMV"       # (YouTube Music's own word for an artist's official music video)
PLAYLIST_ID = re.compile(r"(?:VL)?((?:PL|OLAK5uy_|RD|UU|VL)[A-Za-z0-9_-]{8,60})")
CHANNEL_ID = re.compile(r"UC[A-Za-z0-9_-]{20,30}")


def video(r):
    """A music video as the page shows it (16 Dec 2026, yt-dlp video downloads: ytvideo.py): id, title (as YouTube has
    it, "Artist - Song (Official Video)"), artist, artists, duration (ms), image, official (YouTube Music calls it the
    artist's official music video)."""
    names = [n for n in _names(r) if not re.fullmatch(r"[\d.,]+[KMB]?\s+views?", n, re.I)]   # (a search row's "1.2M views")
    return {"id": r.get("videoId") or "", "title": r.get("title") or "", "artist": ", ".join(names), "artists": names,
            "credits": [c for c in _credits(r) if c["name"] in names],
            "duration": _secs(r) * 1000, "image": image(r.get("thumbnails")),
            "official": r.get("videoType") == OFFICIAL}


def song_key(title):
    """A song's title compared: brackets and featured artists off, letters and digits only (videos.song_key, in any
    script)."""
    t = re.sub(r"[\(\[\{][^\)\]\}]*[\)\]\}]", " ", str(title or ""))
    t = re.sub(r"\s+(?:ft\.?|feat\.?|featuring)\s+.*$", "", t, flags=re.I)
    return re.sub(r"[\W_]+", "", t.casefold())


def _title_keys(title, artist):
    """What a video's title may say its song is: the whole of it, and each side of a dash that isn't the artist."""
    ak = artist_key(artist)
    parts = [p for p in re.split(r"\s+[-‐–—|~:]\s+", re.sub(r"[\(\[\{][^\)\]\}]*[\)\]\}]", " ", str(title or ""))) if p.strip()]
    out = {song_key(title)}
    out |= {song_key(p) for p in parts if artist_key(p) != ak}
    return out - {""}


def artist_key(name):
    """An artist's name as compared ("The Warning" and "the warning", "AC/DC" and "ACDC" alike)."""
    return re.sub(r"[^\w]+", "", str(name or "").casefold())


def _year(v):
    m = re.search(r"\b(19|20)\d{2}\b", str(v or ""))
    return int(m.group(0)) if m else None


def _credits(r):
    """Its artists with their YouTube Music channel ids: [{"name", "id"}] ("id" "" when it has none). Two artists of one
    name are two channels: follows.py tells the followed one from others called the same (2026-12-23)."""
    return [{"name": a["name"], "id": str(a.get("id") or "")} for a in r.get("artists") or []
            if isinstance(a, dict) and a.get("name")]


def album_row(r):
    return {"id": r.get("browseId") or "", "title": r.get("title") or "", "artist": ", ".join(_names(r)),
            "artists": _names(r), "credits": _credits(r), "year": _year(r.get("year")), "type": r.get("type") or "Album",
            "explicit": bool(r.get("isExplicit")), "image": image(r.get("thumbnails"))}


def artist_row(r):
    """An artist in a search, as the page shows it: id (their page's), name, image."""
    return {"id": str(r.get("browseId") or ""), "name": r.get("artist") or r.get("title") or "", "image": image(r.get("thumbnails"), 240)}


def _once(songs):
    """The same song from two albums: once."""
    seen, uniq = set(), []
    for s in songs:
        k = (s["title"].casefold(), s["duration"] // 5000)
        if k not in seen:
            seen.add(k)
            uniq.append(s)
    return uniq


class Finder:
    def __init__(self, api=None):
        self._api = api
        self._lock = threading.Lock()          # (ytmusicapi isn't thread-safe)
        self._cache = {}                       # (what, key) -> (at, answer)
        self._homes = {}                       # artist_key -> (their own page's id, the library's titles it was told by)

    def api(self):
        if self._api is None:
            try:
                from ytmusicapi import YTMusic
            except ImportError:
                raise FindError("ytmusicapi isn't installed with this StormAmp", 503) from None
            self._api = YTMusic()               # (no sign-in: see the top)
        return self._api

    def _ask(self, what, key, fn):
        hit = self._cache.get((what, key))
        if hit and time.time() - hit[0] < CACHE_S:
            return hit[1]
        try:
            with self._lock:
                out = fn(self.api())
        except FindError:
            raise
        except Exception as e:
            print(f"YouTube Music search: {what} failed ({type(e).__name__})", flush=True)
            raise FindError(f"YouTube Music didn't answer ({type(e).__name__}): try again in a minute") from None
        if len(self._cache) > 200:
            self._cache.clear()
        self._cache[(what, key)] = (time.time(), out)
        return out

    def search(self, q):
        """{"songs": [...], "albums": [...]} for a search (songs first: what's mostly wanted)."""
        q = str(q or "").strip()[:200]
        if len(q) < 2:
            return {"songs": [], "albums": []}

        def go(api):
            songs = [song(r) for r in api.search(q, filter="songs", limit=12) or [] if VIDEO_ID.fullmatch(str(r.get("videoId") or ""))]
            albums = [album_row(r) for r in api.search(q, filter="albums", limit=6) or []
                      if ALBUM_ID.fullmatch(str(r.get("browseId") or ""))]
            # (music videos too, 16 Dec 2026: to download as videos. A search that can't get them still has its songs)
            try:
                vids = [video(r) for r in api.search(q, filter="videos", limit=8) or [] if VIDEO_ID.fullmatch(str(r.get("videoId") or ""))]
            except Exception as e:      # noqa: BLE001
                print(f"YouTube Music search: videos failed ({type(e).__name__})", flush=True)
                vids = []
            # (and artists, for their own pages: 2026-12-27)
            try:
                arts = [artist_row(r) for r in api.search(q, filter="artists", limit=8) or [] if CHANNEL_ID.fullmatch(str(r.get("browseId") or ""))]
            except Exception as e:      # noqa: BLE001
                print(f"YouTube Music search: artists failed ({type(e).__name__})", flush=True)
                arts = []
            return {"songs": songs[:12], "albums": albums[:6], "videos": vids[:8], "artists": arts[:6]}
        return self._ask("search", q.lower(), go)

    def artist_videos(self, name, known=(), channel=None):
        """Every music video YouTube Music lists for an artist (their channel's Videos, all of it): {"name", "videos",
        "note"}. 16 Dec 2026 (Download All Videos: ytvideo.py); made strict the same day, after "Rocket" brought 50
        videos that weren't theirs:
        - Which artist: of YouTube Music's artists with exactly that name, the one whose own songs, albums and videos
          share the most titles with `known` (the library's songs and albums of theirs). Several of that name and
          none sharing any: none is guessed at ("note" says so).
        - Which videos: ones naming the artist among their artists (exactly), and also either YouTube Music's own
          official music video, or naming the artist in the title, or of one of their songs (theirs on YouTube
          Music or in the library). One in their channel's list naming no artist counts as naming them.
        Failing a channel of theirs, a search for their videos, kept the same way.
        channel: their page's id, when it's known which artist (their YouTube Music page, 30 Dec 2026): that one's,
        with no search for the name."""
        name = str(name or "").strip()[:200]
        channel = channel if CHANNEL_ID.fullmatch(str(channel or "")) else None
        want = artist_key(name)
        if not want:
            return {"name": name, "videos": [], "note": None}
        knownk = {k for k in (song_key(t) for t in known or ()) if k}

        def go(api):
            cands = [{"browseId": channel, "artist": name}] if channel else [
                r for r in api.search(name, filter="artists", limit=10) or []
                if artist_key(r.get("artist") or r.get("title")) == want and CHANNEL_ID.fullmatch(str(r.get("browseId") or ""))][:4]
            picked, own, note = None, set(), None
            scored = []
            for c in cands:
                a = api.get_artist(c["browseId"]) or {}
                titles = [x.get("title") for sec in ("songs", "albums", "singles", "videos")
                          for x in ((a.get(sec) or {}).get("results") or []) if isinstance(a.get(sec), dict) and isinstance(x, dict)]
                keys = {k for k in (song_key(t) for t in titles) if k}
                scored.append((len(keys & knownk), c, a, keys))
                if len(cands) == 1:
                    break
            if scored:
                best = max(scored, key=lambda x: x[0])           # (max keeps the first of equals: the search's best)
                if best[0] or len(scored) == 1 or not knownk:
                    _, picked, a, own = best
                else:
                    note = (f"YouTube Music has {len(scored)} artists called {name}, and none of them has a song or album "
                            "you have, so none was guessed at")
            rows, found = [], name
            if picked:
                found = picked.get("artist") or picked.get("title") or name
                vs = a.get("videos") if isinstance(a.get("videos"), dict) else {}
                m = PLAYLIST_ID.fullmatch(str(vs.get("browseId") or ""))
                rows = ((api.get_playlist(m.group(1), limit=500) or {}).get("tracks") or []) if m else (vs.get("results") or [])
                # (a channel's own list leaves its artist off now and then: theirs, if the title says so too)
                rows = [r if _names(r) else {**r, "artists": [{"name": found}]} for r in rows]
            elif not note:
                rows = api.search(name, filter="videos", limit=50) or []
            songs = own | knownk
            named = re.compile(r"(?<![^\W_])" + re.escape(re.sub(r"\s+", " ", name.casefold())) + r"(?![^\W_])")

            def theirs(r):
                if not any(artist_key(n) == want for n in _names(r)):
                    return False
                t = str(r.get("title") or "")
                return (r.get("videoType") == OFFICIAL or bool(named.search(re.sub(r"\s+", " ", t.casefold())))
                        or bool(songs and _title_keys(t, name) & songs))
            seen, out = set(), []
            for r in rows:
                vid = str(r.get("videoId") or "")
                if not VIDEO_ID.fullmatch(vid) or vid in seen or r.get("isAvailable") is False or not theirs(r):
                    continue
                seen.add(vid)
                out.append(video(r))
            return {"name": found, "videos": out, "note": note}
        return self._ask("artistvideos", (want, tuple(sorted(knownk))[:400]) + ((channel,) if channel else ()), go)

    def song_videos(self, artist, title):
        """YouTube Music's videos of one song by an artist (a search for both, kept to that artist's): the caller
        keeps the ones of that very song (ytvideo.same_song)."""
        artist, title = str(artist or "").strip()[:200], str(title or "").strip()[:300]
        want = artist_key(artist)
        if not want or not title:
            return []

        def go(api):
            return [video(r) for r in api.search(f"{artist} {title}", filter="videos", limit=15) or []
                    if VIDEO_ID.fullmatch(str(r.get("videoId") or "")) and any(artist_key(n) == want for n in _names(r))]
        return self._ask("songvideos", (want, title.casefold()), go)

    def artist(self, name):
        """{"songs", "albums"} of one artist's: YouTube Music searched for their name (more results than the
        search box asks for), keeping only what names them among its artists (4 Dec 2026: a library artist's
        page, "On YouTube Music" under "On Tidal")."""
        name = str(name or "").strip()[:200]
        want = artist_key(name)
        if not want:
            return {"songs": [], "albums": []}

        def go(api):
            mine = lambda r: any(artist_key(n) == want for n in _names(r))
            songs = [song(r) for r in api.search(name, filter="songs", limit=40) or []
                     if VIDEO_ID.fullmatch(str(r.get("videoId") or "")) and mine(r)]
            albums = [album_row(r) for r in api.search(name, filter="albums", limit=40) or []
                      if ALBUM_ID.fullmatch(str(r.get("browseId") or "")) and mine(r)]
            return {"songs": _once(songs), "albums": albums}
        return self._ask("artist", want, go)

    def channels(self, name):
        """The artists on YouTube Music called exactly this: [channel id], as its search ranks them. Several can share
        a name: follows.py tells which is the one followed (2026-12-24)."""
        name = str(name or "").strip()[:200]
        want = artist_key(name)
        if not want:
            return []

        def go(api):
            return list(dict.fromkeys(str(r["browseId"]) for r in api.search(name, filter="artists", limit=20) or []
                                      if artist_key(r.get("artist")) == want and CHANNEL_ID.fullmatch(str(r.get("browseId") or ""))))
        return self._ask("channels", want, go)

    def _raw(self, api, cid):
        """An artist's page as ytmusicapi reads it, kept as the answers are (call it inside _ask: it needs its lock)."""
        hit = self._cache.get(("page", cid))
        if hit and time.time() - hit[0] < CACHE_S:
            return hit[1]
        try:
            d = api.get_artist(cid) or {}
        except KeyError as e:           # (someone's channel with no artist page: an uploader's, or its shape has changed)
            print(f"YouTube Music: no artist page read for {cid} ({e})", flush=True)
            raise FindError("YouTube Music has no artist page for them", 404) from None
        self._cache[("page", cid)] = (time.time(), d)
        return d

    def channel(self, cid, full=False):
        """An artist's own releases, from their page: [{"id", "title", "year", "type", "explicit", "image"}] (type None when it isn't said).
        Their page shows ten albums and ten singles: full asks for the rest too."""
        if not CHANNEL_ID.fullmatch(str(cid or "")):
            raise FindError("That isn't a YouTube Music artist", 400)

        def go(api):
            d = self._raw(api, cid)
            out = {}
            for part, kind in (("albums", None), ("singles", "Single")):
                sec = d.get(part) or {}
                rows = sec.get("results") or []
                if full and sec.get("params") and sec.get("browseId"):
                    rows = [*rows, *(api.get_artist_albums(sec["browseId"], sec["params"], limit=None) or [])]
                for r in rows:
                    if ALBUM_ID.fullmatch(str(r.get("browseId") or "")):
                        out.setdefault(r["browseId"], {"id": r["browseId"], "title": r.get("title") or "",
                                                       "year": _year(r.get("year")), "type": r.get("type") or kind,
                                                       "explicit": bool(r.get("isExplicit")), "image": image(r.get("thumbnails"))})
            return list(out.values())
        return self._ask("channel", (cid, bool(full)), go)

    def _own_page(self, name, known, albums):
        """The one of YouTube Music's artists of exactly this name that's the library's: (its id or None, how many share
        the name). It's the one sharing the most titles with `known` (song_keys of the library's songs and albums of
        theirs), two or more, or all when they have fewer; a tie is nobody. albums: a few to search for, when the name
        alone doesn't show theirs (a common name)."""
        def by_album(api):
            return [c["id"] for t in albums[:2] for r in api.search(f"{name} {t}", filter="albums", limit=10) or []
                    for c in _credits(r) if artist_key(c["name"]) == artist_key(name) and CHANNEL_ID.fullmatch(c["id"])]
        # (their albums and singles first; then their songs too - an artist known from compilations, or one album - then
        # whoever a search for the library's albums shows)
        heads = lambda c: {song_key(r["title"]) for r in self.channel(c)}
        full = lambda c: heads(c) | {song_key(s["title"]) for s in self._page_songs(c, name)}
        ids = []
        for look, titles in ((lambda: self.channels(name), heads), (lambda: self.channels(name), full),
                             (lambda: self._ask("byalbum", (artist_key(name), tuple(albums[:2])), by_album), full)):
            scored = []
            for c in list(dict.fromkeys(look()))[:8]:
                ids += [c] if c not in ids else []
                try:
                    n = len(titles(c) & known)
                except FindError:                       # (a page YouTube Music won't give: another's, or nobody's)
                    continue
                scored.append((n, c))
                if n >= 3:                              # (no other artist of the name has three of theirs)
                    return c, len(ids)
            top = sorted(scored, reverse=True)
            if top and top[0][0] >= min(2, len(known) or 2) and (len(top) == 1 or top[0][0] > top[1][0]):
                return top[0][1], len(ids)
        return None, len(ids)

    def _releases(self, cid):
        """channel()'s, all of them; just what their page shows when the whole list can't be read."""
        try:
            return self.channel(cid, True)
        except FindError:
            return self.channel(cid)

    def _page_songs(self, cid, name):
        """An artist's songs, from their page's own list of them (YouTube Music's order: most played first)."""
        def go(api):
            sec = self._raw(api, cid).get("songs") or {}
            m = PLAYLIST_ID.fullmatch(str(sec.get("browseId") or ""))
            rows = ((api.get_playlist(m.group(1), limit=200) or {}).get("tracks") or []) if m else sec.get("results") or []
            return [song({**r, "artists": r.get("artists") or [{"name": name, "id": cid}]}) for r in rows
                    if VIDEO_ID.fullmatch(str(r.get("videoId") or "")) and r.get("isAvailable") is not False]
        return self._ask("artistsongs", cid, go)

    def artist_page(self, name, known=(), albums=()):
        """A library artist's {"songs", "albums", "note"}: their own page's, not whatever a search for their name brings
        (2026-12-24, the user: another Rocket's music on Rocket's page). known: the library's song and album titles of
        theirs, albums: its albums', to tell which of the name they are. Songs of others' naming them (by their id) are
        theirs too. None clearly theirs: the search for the name, as before, with a "note" when several share it."""
        name = str(name or "").strip()[:200]
        want = artist_key(name)
        if not want:
            return {"songs": [], "albums": [], "note": None, "id": None}
        known = {k for k in (song_key(t) for t in known) if k}
        kept = self._homes.get(want)                    # (found once; again if the library's of that name changed)
        if kept and kept[1] & known:
            home, n = kept[0], 0
        else:
            home, n = self._own_page(name, known, [t for t in albums if t])
        found = self.artist(name)
        if not home:
            return {**found, "id": None, "note": f"YouTube Music has {n} artists called {name} and none clearly matches yours, so some of "
                                     "this may be someone else's" if n > 1 else None}
        self._homes[want] = (home, known)

        songs = list(self._page_songs(home, name))
        songs += [s for s in found["songs"] if home in s.get("artistIds", ())]
        als = {r["id"]: {"id": r["id"], "title": r["title"], "artist": name, "artists": [name], "credits": [{"name": name, "id": home}],
                         "year": r["year"], "type": r["type"] or "Album", "explicit": r["explicit"], "image": r["image"]}
               for r in self._releases(home)}
        for a in found["albums"]:                       # (the search's row says who else is on it)
            if a["id"] in als or home in {c["id"] for c in a.get("credits") or []}:
                als[a["id"]] = a
        return {"songs": _once(songs), "albums": list(als.values()), "note": None, "id": home}

    def home_of(self, name):
        """The page known to be the library's artist of this name (artist_page found it), or None."""
        kept = self._homes.get(artist_key(name))
        return kept[0] if kept else None

    def profile(self, cid):
        """An artist's page (2026-12-27, the user: "youtube music results need an artist page like tidal"), by their own id,
        so never another's of the same name: {"id", "name", "image", "songs" (most played first), "albums" (all of
        their albums, singles and EPs), "videos" (the ones their page shows)}."""
        if not CHANNEL_ID.fullmatch(str(cid or "")):
            raise FindError("That isn't a YouTube Music artist", 400)
        d = self._ask("profile", cid, lambda api: self._raw(api, cid))
        name = d.get("name") or ""
        own = [{"name": name, "id": cid}]
        try:
            songs = self._page_songs(cid, name)
        except FindError:                               # (their whole list can't be read: the few the page shows)
            songs = [song({**r, "artists": r.get("artists") or own}) for r in (d.get("songs") or {}).get("results") or []
                     if VIDEO_ID.fullmatch(str(r.get("videoId") or ""))]
        albums = [{**a, "artist": name, "artists": [name], "credits": own, "type": a["type"] or "Album"} for a in self._releases(cid)]
        vids = [video({**r, "artists": r.get("artists") or own}) for r in (d.get("videos") or {}).get("results") or []
                if VIDEO_ID.fullmatch(str(r.get("videoId") or ""))]
        return {"id": cid, "name": name, "image": image(d.get("thumbnails")), "songs": _once(songs), "albums": albums, "videos": vids,
                # (which of the name they are, for the eye: "1.2M monthly listeners")
                "fans": f"{d['monthlyListeners']} monthly listeners" if d.get("monthlyListeners") else
                        f"{d['subscribers']} subscribers" if d.get("subscribers") else None}

    def within(self, cid, q):
        """Only this artist's songs, albums and videos with every word of q: what their page has, and what a search for
        them and it brings that credits them by id. {"songs", "albums", "videos"}, best first."""
        q = str(q or "").strip()[:200]
        me = self.profile(cid)
        if len(q) < 2:
            return {"songs": [], "albums": [], "videos": []}

        def go(api):
            mine = lambda r: any(c["id"] == cid for c in _credits(r))
            ask = f"{me['name']} {q}"
            return {"songs": [song(r) for r in api.search(ask, filter="songs", limit=40) or []
                              if VIDEO_ID.fullmatch(str(r.get("videoId") or "")) and mine(r)],
                    "albums": [album_row(r) for r in api.search(ask, filter="albums", limit=20) or []
                               if ALBUM_ID.fullmatch(str(r.get("browseId") or "")) and mine(r)],
                    "videos": [video(r) for r in api.search(ask, filter="videos", limit=20) or []
                               if VIDEO_ID.fullmatch(str(r.get("videoId") or "")) and mine(r)]}
        more = self._ask("within", (cid, q.casefold()), go)
        by_id = lambda part: list({x["id"]: x for x in [*me[part], *more[part]]}.values())
        return {"songs": textsearch.best(_once(by_id("songs")), q, lambda t: [t["title"], t["album"]])[:60],
                "albums": textsearch.best(by_id("albums"), q, lambda a: [a["title"]])[:40],
                "videos": textsearch.best(by_id("videos"), q, lambda v: [v["title"]])[:20]}

    def album(self, aid):
        """An album and its songs (each with its number), as get_album says."""
        if not ALBUM_ID.fullmatch(str(aid or "")):
            raise FindError("That isn't a YouTube Music album", 400)

        def go(api):
            a = api.get_album(aid) or {}
            head = {"id": aid, "title": a.get("title") or "", "artists": _names(a), "credits": _credits(a),
                    "artist": ", ".join(_names(a)), "year": _year(a.get("year")), "type": a.get("type") or "Album",
                    "explicit": bool(a.get("isExplicit")), "image": image(a.get("thumbnails"))}
            tracks = []
            for i, r in enumerate(a.get("tracks") or []):
                if not VIDEO_ID.fullmatch(str(r.get("videoId") or "")) or r.get("isAvailable") is False:
                    continue
                t = song({**r, "trackNumber": r.get("trackNumber") if isinstance(r.get("trackNumber"), int) else i + 1}, head)
                t["albumArtist"] = head["artists"][0] if head["artists"] else (t["artists"][0] if t["artists"] else "")
                tracks.append(t)
            return {**head, "tracks": tracks}
        return self._ask("album", aid, go)

    def details(self, t):
        """A song made ready to tag: its album's year, the song's number on it and the album's artist,
        from the album (when it has one YouTube Music knows). Whatever can't be found stays as given."""
        out = dict(t)
        if t.get("albumId") and ALBUM_ID.fullmatch(str(t["albumId"])):
            try:
                a = self.album(t["albumId"])
            except FindError:
                a = None
            if a:
                # (an album lists its own video of each song, often not the one a search gives - Sleep Token's
                # "Caramel", 2026-11-28 - so failing the id, the same title and length within 3 s)
                fold = lambda s: re.sub(r"[^\w]+", " ", str(s or "").casefold()).strip()
                # (no length given: only a title the album has once, audit 2026-11-29)
                same = [x for x in a["tracks"] if fold(x["title"]) == fold(t.get("title"))]
                if not t.get("duration") and len(same) > 1:
                    same = []
                mine = next((x for x in a["tracks"] if x["id"] == t["id"]), None) or next(
                    (x for x in same if not t.get("duration") or abs(x["duration"] - t["duration"]) <= 3000), None)
                out["albumTracks"] = len(a["tracks"])
                out.update(year=a.get("year") or out.get("year"), album=out.get("album") or a["title"],
                           albumArtist=(a["artists"] or [None])[0] or out.get("albumArtist"),
                           image=a.get("image") or out.get("image"))
                if mine:
                    out["number"] = mine.get("number")
        return out
