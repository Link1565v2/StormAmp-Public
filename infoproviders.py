r"""Where Edit Info's “Look Up” gets song, album and artist details, besides Plex's own agents.

Each provider answers a search with a few matches, each carrying the fields it knows in Edit
Info's own names (title, artist, albumArtist, year, genres, summary, track, disc) and a
picture address if it has one. The owner then takes what they want, field by field; nothing
here writes to Plex (metaedit.py does that).

    MusicBrainz     no key. Names, years, track and disc numbers, genres (its tags), and
                    album covers from the Cover Art Archive.
    Wikipedia       no key. Artist biographies, and the picture from the article.
    Tidal           the owner's own Tidal sign-in (no new key): album covers, artist
                    pictures, titles and years. Tidal's API gives this client no credits.
    TheAudioDB      a key, free for personal use: artist biographies and pictures, album
                    covers, genres.
    Last.fm         an API key: genres (its tags), biographies, album covers.
    Discogs         a personal access token: years, genres and styles, labels, covers,
                    artist profiles.

Every request says who it is (User-Agent "StormAmp") and waits its turn: MusicBrainz asks
for no more than one request a second and the rest are kept to a polite pace too, so a
look-up takes a moment rather than hammering a free service. Keys are the owner's, typed
into Settings by them, and are never sent anywhere but to the provider they belong to.

Pictures are fetched by the server, never by the page (the app's Content-Security-Policy
allows images from StormAmp only), and only from the addresses in IMAGE_URL.
"""
import html
import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

AGENT = "StormAmp"
TIMEOUT = 20
LIMIT = 5                      # matches shown per provider

# (id, name, the key it needs, kinds it can look up)
PROVIDERS = [
    {"id": "musicbrainz", "name": "MusicBrainz", "kinds": ("song", "album", "artist"), "key": None,
     "desc": "Names, years, track numbers and genres, with album covers from the Cover Art Archive. No key needed.",
     "home": "https://musicbrainz.org"},
    {"id": "wikipedia", "name": "Wikipedia", "kinds": ("artist",), "key": None,
     "desc": "Artist biographies, in the article's own opening words. No key needed.",
     "home": "https://en.wikipedia.org"},
    {"id": "tidal", "name": "Tidal", "kinds": ("song", "album", "artist"), "key": "owner",
     "desc": "Album covers and artist pictures, and titles and years, through your own Tidal sign-in.",
     "home": "https://tidal.com"},
    {"id": "theaudiodb", "name": "TheAudioDB", "kinds": ("song", "album", "artist"), "key": "API key",
     "desc": "Artist biographies and pictures, album covers and genres.",
     "keyHint": "Your TheAudioDB API key", "keyUrl": "https://www.theaudiodb.com/api_guide.php",
     "home": "https://www.theaudiodb.com"},
    {"id": "lastfm", "name": "Last.fm", "kinds": ("song", "album", "artist"), "key": "API key",
     "desc": "Genres from what listeners tag things with, short biographies and album covers.",
     "keyHint": "Your Last.fm API key", "keyUrl": "https://www.last.fm/api/account/create",
     "home": "https://www.last.fm"},
    {"id": "discogs", "name": "Discogs", "kinds": ("song", "album", "artist"), "key": "Personal access token",
     "desc": "Release years, genres and styles, labels, covers, and artist profiles.",
     "keyHint": "A personal access token", "keyUrl": "https://www.discogs.com/settings/developers",
     "home": "https://www.discogs.com"},
]
BY_ID = {p["id"]: p for p in PROVIDERS}
NO_KEY = [p["id"] for p in PROVIDERS if p["key"] is None]

# The only picture addresses the server will fetch for the editor (and the only ones a
# redirect may lead to): the providers' own image hosts.
IMAGE_URL = re.compile(
    r"https://(?:"
    r"coverartarchive\.org"
    r"|[a-z0-9][a-z0-9-]*\.us\.archive\.org|archive\.org"
    r"|(?:www|r2)\.theaudiodb\.com"
    r"|lastfm\.freetls\.fastly\.net"
    r"|(?:i|img|st)\.discogs\.com"
    r"|upload\.wikimedia\.org"
    r")/[^\s\"'<>]{1,400}")


class LookupError_(Exception):
    """A provider couldn't be asked, or said no. again: it was out of reach or busy, so asking again may work."""

    def __init__(self, msg, status=502, again=False):
        super().__init__(msg)
        self.status, self.again = status, again


# ---------------------------------------------------------------- asking politely
class _Pace:
    """One provider's turn-taking: no two requests to it closer together than `gap` seconds,
    however many look-ups are going at once."""

    def __init__(self, gap):
        self.gap, self.lock, self.last = gap, threading.Lock(), 0.0

    def wait(self):
        with self.lock:
            now = time.monotonic()
            sleep = self.last + self.gap - now
            if sleep > 0:
                time.sleep(sleep)
            self.last = max(now, self.last + self.gap)


# MusicBrainz asks for one request a second, and so does the Cover Art Archive; the rest get
# a polite pace of their own rather than as fast as the network allows.
PACE = {"musicbrainz": _Pace(1.05), "coverart": _Pace(1.05), "discogs": _Pace(1.05),
        "lastfm": _Pace(0.35), "theaudiodb": _Pace(0.35), "wikipedia": _Pace(0.35)}


def why_not(e):
    """Why a site couldn't be reached, in words: a timeout's own words are Python's ("_ssl.c:1015: The handshake
    operation timed out")."""
    r = getattr(e, "reason", e)
    return "it took too long to answer" if isinstance(r, TimeoutError) or "timed out" in str(r) else r


def _get(pid, url, params=None, headers=None, name=None, timeout=None):
    """A provider's JSON, one request at a time, named as StormAmp."""
    if params:
        url += ("&" if "?" in url else "?") + urllib.parse.urlencode(params)
    pace = PACE.get(pid)
    if pace:
        pace.wait()
    req = urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": "application/json", **(headers or {})})
    who = name or (BY_ID.get(pid) or {}).get("name") or pid
    try:
        with urllib.request.urlopen(req, timeout=timeout or TIMEOUT) as r:
            body = r.read(4_000_000)
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise LookupError_(f"{who} refused the key (check it in Settings › Information Providers)", 400) from None
        if e.code == 429:
            raise LookupError_(f"{who} is asking us to slow down; try again in a moment", again=True) from None
        if e.code in (502, 503, 504):
            raise LookupError_(f"{who} is too busy to answer just now (HTTP {e.code})", again=True) from None
        raise LookupError_(f"{who}: HTTP {e.code}") from None
    except (urllib.error.URLError, OSError) as e:
        raise LookupError_(f"Couldn't reach {who} ({why_not(e)})", again=True) from None
    try:
        return json.loads(body)
    except ValueError:
        raise LookupError_(f"{who} sent something that isn't JSON") from None


def _plain(text):
    """A provider's biography as plain words: no HTML, no “Read more on Last.fm” tail."""
    s = re.sub(r"<[^>]+>", "", str(text or ""))
    s = html.unescape(s)
    s = re.sub(r"\s*Read more (?:about|on)[^\n]*$", "", s, flags=re.I)
    s = re.sub(r"\[\s*(?:url|a)=[^\]]*\]|\[/?(?:url|a|i|b)\]", "", s)   # (Discogs profiles)
    return re.sub(r"[ \t]+\n", "\n", s).strip()


def _year(s):
    m = re.match(r"\s*(\d{4})", str(s or ""))
    return int(m.group(1)) if m else None


def _full_date(s):
    """A whole yyyy-mm-dd, or None: a provider that knows only the year has nothing to put in
    an album's Release Date, and a year is never padded out to the 1st of January here."""
    s = str(s or "").strip()
    return s if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s) else None


def _match(pid, mid, title, artist="", year=None, fields=None, image=None, url=None, note=""):
    return {"provider": pid, "providerName": BY_ID[pid]["name"], "id": str(mid or ""), "title": title or "",
            "artist": artist or "", "year": year, "note": note, "image": image, "url": url,
            "fields": {k: v for k, v in (fields or {}).items() if v not in (None, "", [])}}


# ---------------------------------------------------------------- MusicBrainz
MB = "https://musicbrainz.org/ws/2"


def _mb_tags(x):
    return [t["name"] for t in sorted(x.get("tags") or [], key=lambda t: -(t.get("count") or 0)) if t.get("name")][:6]


def _mb_credit(x):
    return ", ".join((c.get("name") or (c.get("artist") or {}).get("name") or "") for c in x.get("artist-credit") or []).strip(", ")


def _quote(s):
    return '"' + str(s or "").replace("\\", " ").replace('"', " ").strip() + '"'


def _musicbrainz(kind, q):
    if kind == "artist":
        name = q.get("artist") or q.get("title") or q.get("text") or ""
        doc = _get("musicbrainz", f"{MB}/artist", {"query": f"artist:{_quote(name)}", "fmt": "json", "limit": LIMIT})
        out = []
        for a in (doc.get("artists") or [])[:LIMIT]:
            note = " · ".join(x for x in (a.get("disambiguation"), a.get("type"), (a.get("area") or {}).get("name")) if x)
            out.append(_match("musicbrainz", a.get("id"), a.get("name") or "", note=note,
                              fields={"title": a.get("name") or "", "genres": _mb_tags(a)},
                              url=f"https://musicbrainz.org/artist/{a.get('id')}" if a.get("id") else None))
        return out
    if kind == "album":
        bits = [f"releasegroup:{_quote(q.get('album') or q.get('title') or '')}"]
        if q.get("artist"):
            bits.append(f"artist:{_quote(q['artist'])}")
        doc = _get("musicbrainz", f"{MB}/release-group", {"query": " AND ".join(bits), "fmt": "json", "limit": LIMIT})
        out = []
        for g in (doc.get("release-groups") or [])[:LIMIT]:
            gid, year = g.get("id"), _year(g.get("first-release-date"))
            out.append(_match("musicbrainz", gid, g.get("title") or "", _mb_credit(g), year,
                              note=g.get("primary-type") or "",
                              fields={"title": g.get("title") or "", "albumArtist": _mb_credit(g), "year": year,
                                      "released": _full_date(g.get("first-release-date")), "genres": _mb_tags(g)},
                              image=f"https://coverartarchive.org/release-group/{gid}/front-500" if gid else None,
                              url=f"https://musicbrainz.org/release-group/{gid}" if gid else None))
        return out
    bits = [f"recording:{_quote(q.get('title') or '')}"]
    if q.get("artist"):
        bits.append(f"artist:{_quote(q['artist'])}")
    if q.get("album"):
        bits.append(f"release:{_quote(q['album'])}")
    doc = _get("musicbrainz", f"{MB}/recording", {"query": " AND ".join(bits), "fmt": "json", "limit": LIMIT})
    out = []
    for r in (doc.get("recordings") or [])[:LIMIT]:
        rel = (r.get("releases") or [{}])[0]
        media = (rel.get("media") or [{}])[0]
        trk = (media.get("track") or [{}])[0]
        year = _year(rel.get("date") or (rel.get("release-group") or {}).get("first-release-date"))
        num = re.match(r"\s*(\d{1,4})", str(trk.get("number") or ""))
        out.append(_match("musicbrainz", r.get("id"), r.get("title") or "", _mb_credit(r), year,
                          note=rel.get("title") or "",
                          fields={"title": r.get("title") or "", "artist": _mb_credit(r), "year": year,
                                  "album": rel.get("title") or "", "genres": _mb_tags(r),
                                  "track": int(num.group(1)) if num else None,
                                  "disc": media.get("position")},
                          url=f"https://musicbrainz.org/recording/{r.get('id')}" if r.get("id") else None))
    return out


# ---------------------------------------------------------------- Wikipedia
WIKI = "https://en.wikipedia.org/w/api.php"


def _wikipedia(kind, q):
    name = q.get("artist") or q.get("title") or q.get("text") or ""
    if not name.strip():
        return []
    found = _get("wikipedia", WIKI, {"action": "query", "format": "json", "list": "search",
                                     "srsearch": f"{name} musician OR band OR singer", "srlimit": LIMIT})
    titles = [h["title"] for h in ((found.get("query") or {}).get("search") or []) if h.get("title")][:LIMIT]
    if not titles:
        return []
    doc = _get("wikipedia", WIKI, {"action": "query", "format": "json", "prop": "extracts|pageimages",
                                   "exintro": 1, "explaintext": 1, "redirects": 1, "piprop": "original",
                                   "titles": "|".join(titles)})
    pages = ((doc.get("query") or {}).get("pages") or {}).values()
    order = {t: i for i, t in enumerate(titles)}
    out = []
    for pg in sorted(pages, key=lambda p: order.get(p.get("title"), 99)):
        extract = _plain(pg.get("extract"))
        img = (pg.get("original") or {}).get("source")
        if not extract:
            continue
        out.append(_match("wikipedia", pg.get("pageid"), pg.get("title") or "",
                          note=extract.split(". ")[0][:120],
                          fields={"summary": extract},
                          image=img if img and IMAGE_URL.fullmatch(img) else None,
                          url="https://en.wikipedia.org/wiki/" + urllib.parse.quote((pg.get("title") or "").replace(" ", "_"))))
    return out[:LIMIT]


# ---------------------------------------------------------------- TheAudioDB
ADB = "https://www.theaudiodb.com/api/v1/json"


def _adb_img(u):
    return u if u and IMAGE_URL.fullmatch(u) else None


def _theaudiodb(kind, q, key):
    base = f"{ADB}/{urllib.parse.quote(key, safe='')}"
    if kind == "artist":
        name = q.get("artist") or q.get("title") or q.get("text") or ""
        doc = _get("theaudiodb", f"{base}/search.php", {"s": name})
        out = []
        for a in (doc.get("artists") or [])[:LIMIT]:
            genres = [g for g in (a.get("strGenre"), a.get("strStyle")) if g]
            out.append(_match("theaudiodb", a.get("idArtist"), a.get("strArtist") or "",
                              year=_year(a.get("intFormedYear")), note=a.get("strCountry") or "",
                              fields={"title": a.get("strArtist") or "", "summary": _plain(a.get("strBiographyEN")),
                                      "genres": genres},
                              image=_adb_img(a.get("strArtistThumb") or a.get("strArtistFanart")),
                              url=f"https://www.theaudiodb.com/artist/{a.get('idArtist')}" if a.get("idArtist") else None))
        return out
    if kind == "album":
        doc = _get("theaudiodb", f"{base}/searchalbum.php",
                   {"s": q.get("artist") or "", "a": q.get("album") or q.get("title") or ""})
        out = []
        for a in (doc.get("album") or [])[:LIMIT]:
            genres = [g for g in (a.get("strGenre"), a.get("strStyle")) if g]
            out.append(_match("theaudiodb", a.get("idAlbum"), a.get("strAlbum") or "", a.get("strArtist") or "",
                              _year(a.get("intYearReleased")), note=a.get("strLabel") or "",
                              fields={"title": a.get("strAlbum") or "", "albumArtist": a.get("strArtist") or "",
                                      "year": _year(a.get("intYearReleased")), "genres": genres},
                              image=_adb_img(a.get("strAlbumThumb")),
                              url=f"https://www.theaudiodb.com/album/{a.get('idAlbum')}" if a.get("idAlbum") else None))
        return out
    doc = _get("theaudiodb", f"{base}/searchtrack.php",
               {"s": q.get("artist") or "", "t": q.get("title") or ""})
    out = []
    for t in (doc.get("track") or [])[:LIMIT]:
        num = re.match(r"\s*(\d{1,4})", str(t.get("intTrackNumber") or ""))
        out.append(_match("theaudiodb", t.get("idTrack"), t.get("strTrack") or "", q.get("artist") or "",
                          note=t.get("strAlbum") or "",
                          fields={"title": t.get("strTrack") or "", "album": t.get("strAlbum") or "",
                                  "genres": [g for g in (t.get("strGenre"),) if g],
                                  "track": int(num.group(1)) if num else None},
                          url=f"https://www.theaudiodb.com/track/{t.get('idTrack')}" if t.get("idTrack") else None))
    return out


# ---------------------------------------------------------------- Last.fm
LFM = "https://ws.audioscrobbler.com/2.0/"


def _lfm_tags(x):
    tags = ((x.get("tags") or x.get("toptags") or {}).get("tag")) or []
    if isinstance(tags, dict):
        tags = [tags]
    return [t.get("name") for t in tags if isinstance(t, dict) and t.get("name")][:6]


def _lfm_img(x):
    best = None
    for i in x.get("image") or []:
        if isinstance(i, dict) and i.get("#text"):
            best = i["#text"]
    return best if best and IMAGE_URL.fullmatch(best) else None


def _lastfm(kind, q, key):
    common = {"api_key": key, "format": "json", "autocorrect": 1}
    if kind == "artist":
        name = q.get("artist") or q.get("title") or q.get("text") or ""
        doc = _get("lastfm", LFM, {**common, "method": "artist.search", "artist": name, "limit": LIMIT})
        hits = ((doc.get("results") or {}).get("artistmatches") or {}).get("artist") or []
        out = []
        for a in hits[:LIMIT]:
            info = _get("lastfm", LFM, {**common, "method": "artist.getinfo", "artist": a.get("name") or ""})
            d = info.get("artist") or {}
            out.append(_match("lastfm", a.get("mbid") or a.get("name"), d.get("name") or a.get("name") or "",
                              note=f"{a.get('listeners')} listeners" if a.get("listeners") else "",
                              fields={"title": d.get("name") or a.get("name") or "",
                                      "summary": _plain(((d.get("bio") or {}).get("content")) or ((d.get("bio") or {}).get("summary"))),
                                      "genres": _lfm_tags(d)},
                              image=_lfm_img(d) or _lfm_img(a), url=d.get("url") or a.get("url")))
        return out
    if kind == "album":
        doc = _get("lastfm", LFM, {**common, "method": "album.search",
                                   "album": f"{q.get('album') or q.get('title') or ''}", "limit": LIMIT})
        hits = ((doc.get("results") or {}).get("albummatches") or {}).get("album") or []
        want = (q.get("artist") or "").lower()
        hits = sorted(hits[:LIMIT * 2], key=lambda a: (a.get("artist") or "").lower() != want)[:LIMIT]
        out = []
        for a in hits:
            info = _get("lastfm", LFM, {**common, "method": "album.getinfo", "album": a.get("name") or "",
                                        "artist": a.get("artist") or ""})
            d = info.get("album") or {}
            out.append(_match("lastfm", d.get("mbid") or a.get("name"), d.get("name") or a.get("name") or "",
                              d.get("artist") or a.get("artist") or "",
                              fields={"title": d.get("name") or a.get("name") or "",
                                      "albumArtist": d.get("artist") or a.get("artist") or "",
                                      "genres": _lfm_tags(d)},
                              image=_lfm_img(d) or _lfm_img(a), url=d.get("url") or a.get("url")))
        return out
    doc = _get("lastfm", LFM, {**common, "method": "track.search", "track": q.get("title") or "",
                               **({"artist": q["artist"]} if q.get("artist") else {}), "limit": LIMIT})
    hits = ((doc.get("results") or {}).get("trackmatches") or {}).get("track") or []
    out = []
    for t in hits[:LIMIT]:
        info = _get("lastfm", LFM, {**common, "method": "track.getinfo", "track": t.get("name") or "",
                                    "artist": t.get("artist") or ""})
        d = info.get("track") or {}
        alb = (d.get("album") or {})
        out.append(_match("lastfm", d.get("mbid") or t.get("name"), d.get("name") or t.get("name") or "",
                          d.get("artist", {}).get("name") if isinstance(d.get("artist"), dict) else t.get("artist") or "",
                          note=alb.get("title") or "",
                          fields={"title": d.get("name") or t.get("name") or "",
                                  "artist": (d.get("artist", {}) or {}).get("name") if isinstance(d.get("artist"), dict) else t.get("artist") or "",
                                  "album": alb.get("title") or "", "genres": _lfm_tags(d),
                                  "track": int(alb["@attr"]["position"]) if str((alb.get("@attr") or {}).get("position") or "").isdigit() else None},
                          image=_lfm_img(alb), url=d.get("url") or t.get("url")))
    return out


# ---------------------------------------------------------------- Discogs
DC = "https://api.discogs.com"


def _dc_img(u):
    return u if u and IMAGE_URL.fullmatch(u) else None


def _discogs(kind, q, token):
    head = {"Authorization": f"Discogs token={token}"}
    if kind == "artist":
        name = q.get("artist") or q.get("title") or q.get("text") or ""
        doc = _get("discogs", f"{DC}/database/search", {"q": name, "type": "artist", "per_page": LIMIT}, head)
        out = []
        for a in (doc.get("results") or [])[:3]:            # (a profile is a request each: the top few)
            prof = ""
            if a.get("id"):
                try:
                    prof = _plain((_get("discogs", f"{DC}/artists/{a['id']}", None, head) or {}).get("profile"))
                except LookupError_:
                    prof = ""
            out.append(_match("discogs", a.get("id"), a.get("title") or "",
                              fields={"title": a.get("title") or "", "summary": prof},
                              image=_dc_img(a.get("cover_image") or a.get("thumb")),
                              url=f"https://www.discogs.com/artist/{a.get('id')}" if a.get("id") else None))
        return out
    params = {"type": "release", "per_page": LIMIT}
    if q.get("artist"):
        params["artist"] = q["artist"]
    if kind == "album":
        params["release_title"] = q.get("album") or q.get("title") or ""
    else:
        params["track"] = q.get("title") or ""
        if q.get("album"):
            params["release_title"] = q["album"]
    doc = _get("discogs", f"{DC}/database/search", params, head)
    out = []
    for r in (doc.get("results") or [])[:LIMIT]:
        genres = list(dict.fromkeys((r.get("genre") or []) + (r.get("style") or [])))[:6]
        title = r.get("title") or ""
        artist, _, name = title.partition(" - ")
        fields = {"year": _year(r.get("year")), "genres": genres}
        if kind == "album":
            fields.update(title=name or title, albumArtist=artist if name else (q.get("artist") or ""))
        out.append(_match("discogs", r.get("id"), name or title, artist if name else "", _year(r.get("year")),
                          note=", ".join(r.get("label") or [])[:80], fields=fields,
                          image=_dc_img(r.get("cover_image") or r.get("thumb")),
                          url="https://www.discogs.com" + str(r.get("uri") or "") if str(r.get("uri") or "").startswith("/") else None))
    return out


# ---------------------------------------------------------------- Tidal (the owner's own)
def _tidal(kind, q, client):
    """Tidal through the owner's sign-in: covers, pictures, titles and years. `client` is a
    tidal.Tidal (app.py hands it over); its images go through the app's own /img, so they're
    passed on as they are."""
    if client is None:
        raise LookupError_("Sign in with Tidal first (Settings › Tidal Integration)", 400)
    words = " ".join(x for x in (q.get("artist"), q.get("album") if kind == "album" else q.get("title")) if x).strip()
    if kind == "artist":
        words = (q.get("artist") or q.get("title") or q.get("text") or "").strip()
        found = client.search_artists(words)[:LIMIT]
        return [_match("tidal", a["id"], a.get("name") or "", fields={"title": a.get("name") or ""},
                       image=a.get("image"), url=f"https://tidal.com/artist/{a['id']}") for a in found]
    res = client.search_all(words)
    if kind == "album":
        return [_match("tidal", a["id"], a.get("title") or "", a.get("artist") or "", _year(a.get("year")),
                       note=a.get("type") or "",
                       fields={"title": a.get("title") or "", "albumArtist": a.get("artist") or "",
                               "year": _year(a.get("year")), "released": _full_date(a.get("date"))},
                       image=a.get("image"), url=f"https://tidal.com/album/{a['id']}")
                for a in (res.get("albums") or [])[:LIMIT]]
    return [_match("tidal", t["ratingKey"], t.get("title") or "", t.get("artist") or "", note=t.get("album") or "",
                   fields={"title": t.get("title") or "", "artist": t.get("artist") or "",
                           "album": t.get("album") or ""},
                   url=f"https://tidal.com/track/{t['ratingKey']}")
            for t in (res.get("tracks") or [])[:LIMIT]]


# ---------------------------------------------------------------- an album's track list
# For “Fix the Whole Album”: the provider's own running order, to line up with the album's
# tracks by disc and number. Only the providers that have one; the rest return None, and the
# bulk editor then offers the album's own fields alone.
def tracklist(pid, mid, key=None, tidal_client=None, expect=0):
    """[{"disc", "track", "title", "artist"}] in the provider's order, or None if it hasn't
    got one. `expect` is how many tracks the album has here, which helps pick between a
    release's many editions."""
    if not mid:
        return None
    if pid == "musicbrainz":
        doc = _get("musicbrainz", f"{MB}/release", {"release-group": mid, "inc": "recordings+media+artist-credits",
                                                    "fmt": "json", "limit": 10})
        rels = doc.get("releases") or []
        if not rels:
            return None
        count = lambda r: sum(len(md.get("tracks") or []) for md in r.get("media") or [])
        rel = min(rels, key=lambda r: (abs(count(r) - expect) if expect else 0, _year(r.get("date")) or 9999))
        out = []
        for md in rel.get("media") or []:
            for t in md.get("tracks") or []:
                # ("position" is the track's place on its disc; "number" is what's printed, "A1" on vinyl)
                pos = t.get("position")
                num = pos if isinstance(pos, int) and pos > 0 else None
                if num is None:
                    m3 = re.fullmatch(r"\s*(\d{1,4})\s*", str(t.get("number") or ""))
                    num = int(m3.group(1)) if m3 else None
                out.append({"disc": md.get("position") or 1, "track": num,
                            "title": t.get("title") or (t.get("recording") or {}).get("title") or "",
                            "artist": _mb_credit(t) or _mb_credit(t.get("recording") or {})})
        return out or None
    if pid == "discogs":
        if not key:
            return None
        doc = _get("discogs", f"{DC}/releases/{urllib.parse.quote(str(mid), safe='')}", None,
                   {"Authorization": f"Discogs token={key}"})
        out, disc, sides = [], 1, 0
        for t in doc.get("tracklist") or []:
            if (t.get("type_") or "track") != "track":
                continue
            pos = str(t.get("position") or "").strip()
            m2 = re.fullmatch(r"(?:(\d+)[-.])?(\d{1,4})", pos)
            if m2:
                if m2.group(1):
                    disc = int(m2.group(1))
                num = int(m2.group(2))
            elif re.fullmatch(r"[A-Z]{1,2}\d{0,2}[a-z]?", pos):
                # vinyl/cassette sides (A1, A2, B1...): one running order straight through, as a rip of it
                # is numbered - A1 and B1 aren't both track 1
                sides += 1
                num = sides
            else:
                num = None
            out.append({"disc": disc, "track": num, "title": t.get("title") or "",
                        "artist": ", ".join(a.get("name") or "" for a in t.get("artists") or []).strip(", ")})
        return out or None
    if pid == "tidal":
        if tidal_client is None:
            return None
        alb = tidal_client.album(str(mid))
        if not alb:
            return None
        return [{"disc": t.get("disc") or 1, "track": t.get("number"), "title": t.get("title") or "",
                 "artist": t.get("artist") or ""} for t in alb.get("items") or []] or None
    return None


# ---------------------------------------------------------------- the one way in
def look_up(pid, kind, q, key=None, tidal_client=None):
    """A provider's matches for this song, album or artist. `q` is {"title", "artist",
    "album"} as Plex has them now; `key` the owner's key for providers that need one."""
    p = BY_ID.get(pid)
    if not p:
        raise LookupError_(f"There's no provider called “{pid}”", 404)
    if kind not in p["kinds"]:
        raise LookupError_(f"{p['name']} has nothing to say about {'a song' if kind == 'song' else 'an ' + kind if kind[0] in 'aeiou' else 'a ' + kind}s", 400)
    if p["key"] and p["key"] != "owner" and not key:
        raise LookupError_(f"Add your {p['name']} {p['key'].lower()} in Settings › Information Providers first", 400)
    if not any((q or {}).get(k) for k in ("title", "artist", "album", "text")):
        raise LookupError_("There's nothing to look up", 400)
    if pid == "musicbrainz":
        return _musicbrainz(kind, q)
    if pid == "wikipedia":
        return _wikipedia(kind, q)
    if pid == "theaudiodb":
        return _theaudiodb(kind, q, key)
    if pid == "lastfm":
        return _lastfm(kind, q, key)
    if pid == "discogs":
        return _discogs(kind, q, key)
    return _tidal(kind, q, tidal_client)
