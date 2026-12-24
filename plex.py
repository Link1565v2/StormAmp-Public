"""Minimal Plex Media Server client for music playlists.

For a Plex server on this PC, the owner's token is read from the Windows registry and only
sent to it. A server elsewhere is chosen in the app's setup (app.py), with the access
plex.tv gives its owner. as_user() gives a copy that acts as someone else signed in with
Plex (their playlists, plays, ratings).
"""
import copy
import json
import os
import re
import errno
import http.client
import socket
import urllib.error
import urllib.parse
import urllib.request
try:
    import winreg
except ImportError:     # (not Windows: Linux, the Docker image - no Plex in this PC's registry)
    winreg = None

PLEX_URL = "http://127.0.0.1:32400"
if winreg is None and os.environ.get("STORMAMP_PLEX_URL"):
    PLEX_URL = os.environ["STORMAMP_PLEX_URL"].rstrip("/")     # (Docker: 127.0.0.1 is the container itself)
LINUX_PLEX = "/var/lib/plexmediaserver/Library/Application Support"   # (where Plex's own Linux package keeps its data)
ADD_CHUNK = 150  # ratingKeys per add request, keeps URLs well under length limits


class PlexError(Exception):
    def __init__(self, msg, status=None):
        super().__init__(msg)
        self.status = status  # HTTP status from Plex, if it answered


def _why(e):
    """What went wrong, for a PlexError: a URLError's reason, or the error itself (a timeout
    while Plex is answering isn't a URLError: it comes through as TimeoutError)."""
    return getattr(e, "reason", None) or e


def _linux_token():
    """The token in Plex's own settings file (Preferences.xml), when Plex is on this machine and StormAmp may read
    it: from STORMAMP_PLEX_DATA (the folder holding "Plex Media Server"), else its Linux package's folder. In the
    Docker image only with STORMAMP_PLEX_URL as well: without it the server would be looked for inside the
    container, and setup, which finds it properly, would never be offered. OSError when there's none."""
    if os.environ.get("STORMAMP_DOCKER") == "1" and not os.environ.get("STORMAMP_PLEX_URL"):
        raise FileNotFoundError("STORMAMP_PLEX_URL isn't set")
    path = os.path.join(os.environ.get("STORMAMP_PLEX_DATA") or LINUX_PLEX, "Plex Media Server", "Preferences.xml")
    with open(path, encoding="utf-8") as f:
        text = f.read(1 << 20)
    m = re.search(r'\bPlexOnlineToken="([^"]+)"', text)
    if not m:
        raise FileNotFoundError("Plex isn't signed in on this machine")
    return m.group(1)


def read_token():
    if winreg is None:
        return _linux_token()
    key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Plex, Inc.\Plex Media Server")
    try:
        return winreg.QueryValueEx(key, "PlexOnlineToken")[0]
    finally:
        winreg.CloseKey(key)


def identity(url, timeout=5):
    """The machine id of the Plex server at this URL (no token needed), or PlexError."""
    req = urllib.request.Request(url.rstrip("/") + "/identity", headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read())["MediaContainer"]["machineIdentifier"]
    except urllib.error.HTTPError as e:
        raise PlexError(f"HTTP {e.code}", e.code) from None
    except (urllib.error.URLError, OSError) as e:
        raise PlexError(str(getattr(e, "reason", e))) from None
    except (ValueError, KeyError, TypeError):
        raise PlexError("not a Plex server") from None


def database_path():
    """Plex's library database on this PC: in Plex's own data folder (moved, if that was
    set in Plex's settings), else under %LOCALAPPDATA%."""
    if winreg is None:
        # (not Windows: Plex's data folder if it's mounted where STORMAMP_PLEX_DATA says - the folder holding
        # "Plex Media Server" - else where Plex's own Linux package keeps it)
        base = os.environ.get("STORMAMP_PLEX_DATA") or LINUX_PLEX
        return os.path.join(base, "Plex Media Server", "Plug-in Support", "Databases", "com.plexapp.plugins.library.db")
    base = None
    try:
        key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Plex, Inc.\Plex Media Server")
        try:
            base = winreg.QueryValueEx(key, "LocalAppDataPath")[0] or None
        finally:
            winreg.CloseKey(key)
    except OSError:
        pass
    base = base or os.path.expandvars("%LOCALAPPDATA%")
    return os.path.join(base, "Plex Media Server", "Plug-in Support", "Databases", "com.plexapp.plugins.library.db")


def _poster(m):
    """A playlist's poster (the one set in Plex, else Plex's collage of its covers) and its
    description, as Plex has them."""
    return {"thumb": m.get("thumb") or m.get("composite"), "summary": m.get("summary") or ""}


def _stream_of(m):
    """How a playing session gets its music (the dashboard's Now playing): "decision"
    ("direct play", "direct stream", "transcode"), the file's "codec" and "kbps", the bitrate
    going out ("bandwidth", kbps), and whether the player's at home ("local")."""
    md = (m.get("Media") or [{}])[0]
    ts = m.get("TranscodeSession") or {}
    se = m.get("Session") or {}
    dec = ("transcode" if ts.get("audioDecision") == "transcode" else "direct stream") if ts else "direct play"
    return {"decision": dec, "codec": md.get("audioCodec") or "", "kbps": int(md.get("bitrate") or 0),
            "toCodec": ts.get("audioCodec") or "" if ts else "", "bandwidth": int(se.get("bandwidth") or 0),
            "local": se.get("location") == "lan" if se.get("location") else None}


class Plex:
    def __init__(self, url=PLEX_URL, token=None):
        self.url = url.rstrip("/")
        self._token = token or read_token()
        self.machine_id = self._req("GET", "/identity")["MediaContainer"]["machineIdentifier"]

    def owner_token(self):
        """The token this server is reached with - the owner's. (plex.tv's own calls want it
        too: who the server is shared with, plexauth.shared_people.)"""
        return self._token

    def _req(self, method, path, params=None, timeout=120):
        q = ("?" + urllib.parse.urlencode(params)) if params else ""
        req = urllib.request.Request(
            self.url + path + q, method=method,
            headers={"X-Plex-Token": self._token, "Accept": "application/json"})
        answered = False
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                answered = True
                body = r.read()
                return json.loads(body) if body else {}
        except urllib.error.HTTPError as e:
            raise PlexError(f"{method} {path} -> HTTP {e.code}", e.code) from None
        except (OSError, http.client.HTTPException, ValueError) as e:
            why = _why(e)
            err = PlexError(f"{method} {path} -> {why}")
            # (did Plex get it? urllib raises a URLError for anything that goes wrong reaching Plex and sending the
            # request - refused, unreachable, no such name, a connect that times out because the machine is off
            # or asleep, a TLS failure: Plex never had it. Whatever goes wrong after that - a timeout waiting for
            # the answer, the connection dropped, the answer cut short - comes as the error itself: Plex may have
            # acted on it. Deep review 2026-11-21: a connect that timed out was taken as "may have", so every play
            # made while the Plex machine was off was marked counted and never sent again.)
            err.unsure = answered or not isinstance(e, urllib.error.URLError)
            raise err from None

    def as_user(self, token):
        """The same server, acting as the person this access token belongs to."""
        other = copy.copy(self)
        other._token = token
        return other

    def _raw(self, path):
        req = urllib.request.Request(self.url + path, headers={"X-Plex-Token": self._token})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read()
        except (urllib.error.URLError, OSError) as e:   # (OSError: a timeout or reset too)
            raise PlexError(f"GET {path} -> {getattr(e, 'code', None) or _why(e)}", getattr(e, "code", None)) from None

    def _paged(self, path, params=None, size=5000):
        """Every page of a list. One that stops a few short of Plex's own count is read a second time, and has to
        come out the same: a steady shortfall is Plex counting things it doesn't list, one that differs is a
        list that wasn't read in full, and that's an error (30 Nov 2026: a few short was taken as the end
        unchecked, and Both Ways took the songs not read as taken out of the playlist - off the service too)."""
        out, short = self._paged_once(path, params, size)
        if short:
            again, _ = self._paged_once(path, params, size)
            ident = lambda m: (m.get("playlistItemID"), m.get("ratingKey"), m.get("key"))
            if [ident(m) for m in again] != [ident(m) for m in out]:
                raise PlexError(f"GET {path}: Plex gave {len(out)} and then {len(again)} of the {short} it counts")
        return out

    def _paged_once(self, path, params=None, size=5000):
        """(the items, and Plex's own count if the list stopped short of it - else None)."""
        params = dict(params or {})
        start, out, again = 0, [], False
        while True:
            params.update({"X-Plex-Container-Start": start, "X-Plex-Container-Size": size})
            mc = self._req("GET", path, params)["MediaContainer"]
            items = mc.get("Metadata", [])
            out.extend(items)
            total = int(mc.get("totalSize", len(out)))
            start += len(items)
            if not items and "totalSize" in mc and start < total:
                # (a page with nothing on it before the end Plex gave. Asked once more; then, if Plex still stops
                # short: a few short of its own count is Plex counting things it doesn't list - taken as the end,
                # or that list could never be read at all (deep review 2026-11-21); a lot short would read as
                # songs taken off, so it's an error, and the next try reads it again (audit 2026-11-20))
                if not again:
                    again = True
                    continue
                if total - start <= max(5, total // 100):
                    return out, total
                raise PlexError(f"GET {path}: Plex stopped at {start} of {total}")
            again = False
            if not items or start >= total:
                return out, None

    # ---- library -------------------------------------------------------
    def music_sections(self):
        dirs = self._req("GET", "/library/sections")["MediaContainer"].get("Directory", [])
        return [{"key": d["key"], "title": d["title"], "scanning": bool(d.get("refreshing")),
                 "paths": [x["path"] for x in d.get("Location") or [] if x.get("path")]}
                for d in dirs if d["type"] == "artist"]

    def pref(self, name):
        """One of the server's settings (None if it hasn't got it)."""
        for s in self._req("GET", "/:/prefs")["MediaContainer"].get("Setting", []):
            if s.get("id") == name:
                return s.get("value")
        return None

    def scan_folder(self, section_key, path):
        """Have Plex scan one folder of a library (a partial scan: new, changed and gone files there)."""
        self._req("GET", f"/library/sections/{section_key}/refresh", {"path": path})

    def refresh_item(self, rating_key):
        """Have Plex look at an item again (an artist: their music videos too)."""
        self._req("PUT", f"/library/metadata/{rating_key}/refresh")

    # ---- editing metadata (Edit Info, the owner only: metaedit.py) -----
    # Plex's own Edit, as its web app does it: PUT the library section's "all" with the item's
    # id and type, each plain field as "<field>.value" and its lock as "<field>.locked" (1 or
    # 0). Tag fields (genre and the like) take an indexed "<field>[0].tag.tag" for each value
    # to add - adds are appended, they don't replace - and "<field>[].tag.tag-" with the values
    # to remove, comma-joined; their lock is "<field>.locked", with no index.
    TYPES = {"artist": 8, "album": 9, "track": 10}

    def edit_item(self, section_key, kind, rating_key, fields=None, tags=None):
        """Change one item's metadata, all of it in the one request Plex expects.

        `kind` is "artist", "album" or "track". `fields`: {"title": {"value": "X", "locked":
        True}} - leave "value" out to only lock or unlock, and None clears the field. `tags`:
        {"genre": {"add": [...], "remove": [...], "locked": True}}.
        """
        params = {"type": self.TYPES[kind], "id": str(rating_key), "includeExternalMedia": 1}
        for name, f in (fields or {}).items():
            if "value" in f:
                params[f"{name}.value"] = "" if f["value"] is None else str(f["value"])
            if "locked" in f:
                params[f"{name}.locked"] = 1 if f["locked"] else 0
        for name, t in (tags or {}).items():
            for i, v in enumerate(t.get("add") or []):
                params[f"{name}[{i}].tag.tag"] = v
            if t.get("remove"):
                # (Plex splits this list at commas: each tag quoted first, so "Folk, World, & Country" is one
                # tag to take off - as python-plexapi does it)
                params[f"{name}[].tag.tag-"] = ",".join(urllib.parse.quote(str(v)) for v in t["remove"])
            if "locked" in t:
                params[f"{name}.locked"] = 1 if t["locked"] else 0
        self._req("PUT", f"/library/sections/{section_key}/all", params)

    def poster_from_url(self, rating_key, url, which="posters"):
        """A new cover or picture for an item from a web address: Plex fetches the picture
        itself and makes it the chosen one. `which` is "posters" (the cover) or "arts" (the
        background picture behind an album's or artist's page)."""
        if which not in ("posters", "arts"):
            raise ValueError(which)
        q = urllib.parse.urlencode({"url": url})
        req = urllib.request.Request(f"{self.url}/library/metadata/{rating_key}/{which}?{q}",
                                     data=b"", method="POST", headers={"X-Plex-Token": self._token})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                r.read()
        except urllib.error.HTTPError as e:
            raise PlexError(f"poster from a web address -> HTTP {e.code}", e.code) from None
        except (urllib.error.URLError, OSError) as e:   # (OSError: a timeout or reset too)
            raise PlexError(f"poster from a web address -> {_why(e)}") from None

    def library_marks(self, section_key):
        """What changes when tracks, albums or artists are added, removed or edited: how many
        of each there are and the latest updatedAt. Plays and ratings don't change updatedAt."""
        out = {}
        for kind in (10, 9, 8):  # tracks, albums, artists
            mc = self._req("GET", f"/library/sections/{section_key}/all", {
                "type": kind, "sort": "updatedAt:desc", "X-Plex-Container-Start": 0, "X-Plex-Container-Size": 1})["MediaContainer"]
            newest = (mc.get("Metadata") or [{}])[0]
            out[str(kind)] = [int(mc.get("totalSize", 0)), newest.get("updatedAt", 0)]
        return out

    def notifications(self, timeout):
        """Plex's live feed of library scans (activity) and changes (timeline): an open
        text/event-stream response. Plex sends a ping every 10 s, so `timeout` (seconds with
        nothing read) means the connection is gone."""
        req = urllib.request.Request(self.url + "/:/eventsource/notifications?filters=activity,timeline",
                                     headers={"X-Plex-Token": self._token, "Accept": "text/event-stream"})
        try:
            return urllib.request.urlopen(req, timeout=timeout)
        except (urllib.error.URLError, OSError) as e:   # (OSError: a timeout or reset too)
            raise PlexError(f"notifications -> {getattr(e, 'code', None) or _why(e)}") from None

    def all_tracks(self, section_key):
        return [track_from_meta(m) for m in self._paged(f"/library/sections/{section_key}/all", {"type": 10})]

    def all_artists(self, section_key):
        # (guid: Plex's own id for the act, the same in every library; only its agent's are, "local://" ones aren't)
        return [{"key": str(m["ratingKey"]), "title": m.get("title", ""),
                 "sort": m.get("titleSort") or m.get("title", ""), "thumb": m.get("thumb"),
                 **({"guid": m["guid"]} if str(m.get("guid") or "").startswith("plex://") else {})}
                for m in self._paged(f"/library/sections/{section_key}/all", {"type": 8})]

    def all_albums(self, section_key):
        """Albums plus the release-type tags Plex groups an artist's page by.

        Album lists don't include Format/Subformat, so each tag value is fetched
        as a filter instead ("Album", the default format, is left implied).
        """
        path = f"/library/sections/{section_key}/all"
        tags = {}
        for field in ("format", "subformat"):
            dirs = self._req("GET", f"/library/sections/{section_key}/{field}", {"type": 9})["MediaContainer"]
            for d in dirs.get("Directory", []):
                if field == "format" and d["title"] == "Album":
                    continue
                for m in self._paged(path, {"type": 9, field: d["key"]}):
                    tags.setdefault(str(m["ratingKey"]), {}).setdefault(field, []).append(d["title"])
        return [{"key": str(m["ratingKey"]), "artistKey": str(m.get("parentRatingKey", "")),
                 "artist": m.get("parentTitle", ""), "title": m.get("title", ""), "year": m.get("year"),
                 "date": m.get("originallyAvailableAt") or "", "thumb": m.get("thumb"),
                 **tags.get(str(m["ratingKey"]), {})}
                for m in self._paged(path, {"type": 9})]

    def album_genres(self, section_key):
        """{album key: [its genres]} for a music library, read a genre at a time (album lists don't carry their
        genres in full, the same as Format: all_albums). For Settings › Genres (app.py genres_read)."""
        path, out = f"/library/sections/{section_key}/all", {}
        dirs = self._req("GET", f"/library/sections/{section_key}/genre", {"type": 9})["MediaContainer"]
        for d in dirs.get("Directory", []):
            for m in self._paged(path, {"type": 9, "genre": d["key"]}):
                out.setdefault(str(m["ratingKey"]), []).append(d["title"])
        return out

    def media(self, rating_key):
        """(container, audio codec, file path, part key) of a track's first file. The path is
        where the Plex server has it; the part key fetches it from Plex (see open_part)."""
        m = self._req("GET", f"/library/metadata/{rating_key}")["MediaContainer"]["Metadata"][0]
        md = (m.get("Media") or [{}])[0]
        part = (md.get("Part") or [{}])[0]
        return md.get("container"), md.get("audioCodec"), part.get("file"), part.get("key")

    def files_of(self, rating_keys):
        """{ratingKey: [every file it has, as Plex has their paths]} (a song can have more than one copy under one
        number). One Plex hasn't got isn't in it. For deleting songs (deleted.py)."""
        out = {}
        for i in range(0, len(rating_keys), 50):
            try:
                mc = self._req("GET", "/library/metadata/" + ",".join(rating_keys[i:i + 50])).get("MediaContainer") or {}
            except PlexError as e:
                if e.status == 404:
                    continue
                raise
            for m in mc.get("Metadata") or []:
                if m.get("type") in (None, "track"):
                    out[str(m["ratingKey"])] = [p["file"] for md in m.get("Media") or [] for p in md.get("Part") or [] if p.get("file")]
        return out

    def open_part(self, key, range_header=None):
        """The original file from Plex (for a server on another machine), passing on a Range
        request. Returns the open response; HTTP errors (416 too) come back as responses."""
        if not re.fullmatch(r"/library/parts/\d+/\d+/file(\.\w+)?", key or ""):
            raise PlexError(f"unexpected part key {key!r}")
        headers = {"X-Plex-Token": self._token}
        if range_header:
            headers["Range"] = range_header
        try:
            return urllib.request.urlopen(urllib.request.Request(self.url + key, headers=headers), timeout=60)
        except urllib.error.HTTPError as e:
            if e.code == 416:
                return e
            raise PlexError(f"GET part -> HTTP {e.code}", e.code) from None
        except (urllib.error.URLError, OSError) as e:   # (OSError: a timeout or reset too)
            raise PlexError(f"GET part -> {_why(e)}") from None

    def music_videos(self, artist_rk):
        """An artist's music videos (Plex keeps them as the artist's extras): ratingKey,
        title, duration, thumb, and the first file's container, codecs, size, path, part key."""
        found = (self._req("GET", f"/library/metadata/{artist_rk}/extras").get("MediaContainer") or {}).get("Metadata") or []
        out = []
        for m in found:
            if m.get("subtype") != "musicVideo":
                continue
            md = (m.get("Media") or [{}])[0]
            part = (md.get("Part") or [{}])[0]
            if not part.get("key"):
                continue
            out.append({"ratingKey": str(m["ratingKey"]), "title": m.get("title") or "", "duration": int(m.get("duration") or 0),
                        "thumb": m.get("thumb"), "container": md.get("container") or part.get("container"),
                        "videoCodec": md.get("videoCodec"), "audioCodec": md.get("audioCodec"),
                        "resolution": md.get("videoResolution"), "width": md.get("width"), "height": md.get("height"),
                        "bitrate": md.get("bitrate"), "file": part.get("file"), "part": part.get("key")})
        return out

    def _streams(self, rating_key):
        m = self._req("GET", f"/library/metadata/{rating_key}")["MediaContainer"]["Metadata"][0]
        part = ((m.get("Media") or [{}])[0].get("Part") or [{}])[0]
        return m, part.get("Stream", [])

    def track_info(self, rating_key):
        """What the player needs beyond the library cache: rating and play count (live),
        Plex's loudness analysis, and whether there are lyrics."""
        m, streams = self._streams(rating_key)
        audio = next((s for s in streams if s.get("streamType") == 2), {})
        num = lambda k: float(audio[k]) if audio.get(k) not in (None, "") else None
        lyr = [s for s in streams if s.get("streamType") == 4]
        return {"ratingKey": str(rating_key), "rating": m.get("userRating"), "plays": int(m.get("viewCount") or 0),
                "lastPlayed": m.get("lastViewedAt"), "gain": num("gain"), "albumGain": num("albumGain"),
                "peak": num("peak"), "albumPeak": num("albumPeak"),
                "codec": audio.get("codec"), "bitrate": audio.get("bitrate"), "bitDepth": audio.get("bitDepth"),
                "samplingRate": audio.get("samplingRate"),
                "lyrics": "timed" if any(s.get("timed") for s in lyr) else "plain" if lyr else None}

    def details(self, rating_key):
        """Everything Plex has on a track or an album (Get Info): its metadata, and for an
        album its tracks (each with its file)."""
        found = (self._req("GET", f"/library/metadata/{rating_key}").get("MediaContainer") or {}).get("Metadata") or []
        if not found:
            raise PlexError("Plex has nothing with that id", 404)
        m = found[0]
        kids = self._paged(f"/library/metadata/{rating_key}/children") if m.get("type") == "album" else None
        return m, kids

    def lyrics(self, rating_key):
        """{"timed": True, "lines": [{"t": seconds, "text": ...}]} from LRC lyrics, else
        {"timed": False, "text": ...}, or None when Plex has none."""
        _, streams = self._streams(rating_key)
        lyr = sorted((s for s in streams if s.get("streamType") == 4), key=lambda s: not s.get("timed"))
        # A lyrics file Plex still lists but can't hand over (12 Dec 2026: 404, e.g. a sidecar .lrc
        # moved or deleted since Plex last scanned) is skipped for the next one; none left is no lyrics.
        for s in lyr:
            try:
                raw = self._raw(f"/library/streams/{int(s['id'])}")
            except PlexError as e:
                if e.status in (404, 410):
                    continue
                raise
            try:
                text = raw.decode("utf-8")
            except UnicodeDecodeError:
                text = raw.decode("cp1252", "replace")
            if not s.get("timed"):
                return {"timed": False, "text": text.strip()}
            return {"timed": True, "lines": parse_lrc(text)}
        return None

    def scrobble(self, rating_key):
        """Count one play: Plex's play count and "last played" (Recently Played) go up."""
        self._req("GET", "/:/scrobble", {"key": rating_key, "identifier": "com.plexapp.plugins.library"})

    def sessions(self):
        """The music playing on this server now, by anyone, on anything (Plex's own Now
        Playing): [{"ratingKey", "title", "artist", "album", "albumKey", "user", "userId" (their Plex account), "player",
        "product", "state", "offset", "duration"}]. Only the owner's token sees them all."""
        out = []
        for m in self._req("GET", "/status/sessions", timeout=6).get("MediaContainer", {}).get("Metadata", []) or []:
            if m.get("type") != "track":
                continue
            pl = m.get("Player") or {}
            out.append({"ratingKey": str(m.get("ratingKey", "")), "title": m.get("title") or "",
                        "artist": m.get("originalTitle") or m.get("grandparentTitle") or "", "album": m.get("parentTitle") or "",
                        "albumKey": str(m.get("parentRatingKey", "")), "user": (m.get("User") or {}).get("title") or "",
                        "userId": str((m.get("User") or {}).get("id") or ""),
                        "player": pl.get("title") or "", "product": pl.get("product") or "",
                        "client": pl.get("machineIdentifier") or "",
                        "state": pl.get("state") or "", "offset": int(m.get("viewOffset") or 0),
                        "duration": int(m.get("duration") or 0), **_stream_of(m)})
        return out

    def history(self, since, limit=100000, after=None):
        """Everyone's plays of music on this server since `since` (unix seconds), newest first
        (only the owner's token sees them all): [{"ratingKey", "title", "artist", "album",
        "albumKey", "accountId", "deviceId", "at"}]; with `after`, only those after then.
        Only reads."""
        out, start, size = [], 0, 200 if after else 2000
        while len(out) < limit:
            mc = self._req("GET", "/status/sessions/history/all", {"sort": "viewedAt:desc", "X-Plex-Container-Start": start,
                                                                     "X-Plex-Container-Size": size}, timeout=60).get("MediaContainer", {})
            items = mc.get("Metadata", []) or []
            for m in items:
                at = int(m.get("viewedAt") or 0)
                if at < since or (after is not None and at <= after):
                    return out
                if m.get("type") != "track":
                    continue
                out.append({"ratingKey": str(m.get("ratingKey") or ""), "title": m.get("title") or "",
                            "artist": m.get("originalTitle") or m.get("grandparentTitle") or "",
                            "albumArtist": m.get("grandparentTitle") or "", "album": m.get("parentTitle") or "",
                            "albumKey": str(m.get("parentRatingKey") or ""), "accountId": str(m.get("accountID") or ""),
                            "deviceId": str(m.get("deviceID") or ""), "at": at, "duration": int(m.get("duration") or 0)})
            start += len(items)
            if not items or start >= int(mc.get("totalSize", start)):
                return out
        return out

    def accounts(self):
        """The server's accounts (the owner's is 1, and everyone it's shared with): {id: name}."""
        mc = self._req("GET", "/accounts", timeout=15).get("MediaContainer", {})
        return {str(a.get("id")): a.get("name") or "" for a in mc.get("Account", []) or []}

    def devices(self):
        """The devices that have played from this server: {id: name}."""
        mc = self._req("GET", "/devices", timeout=15).get("MediaContainer", {})
        return {str(d.get("id")): d.get("name") or d.get("platform") or "" for d in mc.get("Device", []) or []}

    def timeline(self, rating_key, state, time_ms, duration_ms, device_id, device_name, platform):
        """Tell Plex what a device is playing, so it's listed under Now Playing on the Plex
        dashboard (and in Tautulli). One session per device_id; "stopped" ends it.
        Plex counts the play itself (play count, last played) once a report is past 50%
        of the track, once per session, as it does for Plexamp."""
        q = urllib.parse.urlencode({
            "ratingKey": rating_key, "key": f"/library/metadata/{rating_key}", "state": state,
            "time": min(time_ms, duration_ms), "duration": duration_ms,
            "identifier": "com.plexapp.plugins.library"})
        req = urllib.request.Request(f"{self.url}/:/timeline?{q}", headers={
            "X-Plex-Token": self._token, "X-Plex-Client-Identifier": device_id,
            "X-Plex-Product": "StormAmp", "X-Plex-Version": "1.0", "X-Plex-Platform": platform,
            "X-Plex-Device": platform, "X-Plex-Device-Name": device_name})
        try:
            with urllib.request.urlopen(req, timeout=10):
                pass
        except urllib.error.HTTPError as e:
            raise PlexError(f"timeline -> HTTP {e.code}", e.code) from None
        except (urllib.error.URLError, OSError) as e:
            raise PlexError(f"timeline -> {e}") from None

    def rate(self, rating_key, rating):
        """Star rating, 0–10 (Plex's half stars); -1 clears it."""
        self._req("PUT", "/:/rate", {"key": rating_key, "identifier": "com.plexapp.plugins.library", "rating": rating})

    def transcode_mp3(self, rating_key, session, offset=0, kbps=320):
        """Open a streaming MP3 conversion of a track (for formats browsers can't play, or
        to use less data), starting `offset` seconds in, at about `kbps`. Plex only takes the
        bitrate (musicBitrate) when it's first asked for its decision on the same session, as
        Plexamp does; asked straight to start it makes its best MP3 whatever it's told. Its
        MP3s are variable bitrate, so what comes varies with the music (a loud FLAC: about
        275, 250, 165, 135 and 115 kbps for 320, 256, 192, 128 and 96)."""
        q = urllib.parse.urlencode({
            "path": f"/library/metadata/{rating_key}", "mediaIndex": 0, "partIndex": 0, "protocol": "http",
            "offset": offset,
            "directPlay": 0, "directStream": 0, "musicBitrate": kbps, "session": session,
            "X-Plex-Session-Identifier": session,
            "X-Plex-Client-Identifier": "plex-playlist-editor", "X-Plex-Product": "Plex Web",
            "X-Plex-Platform": "Chrome", "X-Plex-Device": "Windows"})
        try:
            dec = urllib.request.Request(f"{self.url}/music/:/transcode/universal/decision?{q}",
                                         headers={"X-Plex-Token": self._token, "Accept": "application/json"})
            with urllib.request.urlopen(dec, timeout=30) as r:
                r.read()
        except (urllib.error.URLError, OSError):
            pass  # (then it converts at its best: still plays)
        req = urllib.request.Request(f"{self.url}/music/:/transcode/universal/start.mp3?{q}",
                                     headers={"X-Plex-Token": self._token})
        try:
            return urllib.request.urlopen(req, timeout=60)
        except (urllib.error.URLError, OSError) as e:   # (OSError: a timeout or reset too)
            raise PlexError(f"transcode -> {getattr(e, 'code', None) or _why(e)}") from None

    # what of the video transcoder's a player may ask for (HLS: the first playlist, then the session's
    # own playlists and segments); never anything else of Plex's
    HLS_PATH = re.compile(r"start\.m3u8|session/[0-9a-f]{16,32}/[\w/-]{1,80}\.(?:m3u8|ts|m4s|mp4|aac|vtt)")

    def video_hls(self, rel, session, rating_key=None, offset=0):
        """A music video converted by Plex as it goes, as HLS (H.264 and AAC, which every phone and
        browser that plays HLS can play): `rel` is the transcoder's own path, "start.m3u8" (with
        `rating_key`) or one of the session's playlists or segments. Returns the open response.
        For videos a device can't play as they are (AV1 or Opus on an iPhone, say: 2026-11-16)."""
        if ".." in rel or not self.HLS_PATH.fullmatch(rel or ""):
            raise PlexError(f"unexpected transcoder path {rel!r}")
        q = {"X-Plex-Session-Identifier": session, "X-Plex-Client-Identifier": f"stormamp-mv-{session}",
             "X-Plex-Product": "Plex Web", "X-Plex-Platform": "Safari", "X-Plex-Device": "iOS"}
        if rel == "start.m3u8":
            q = {"path": f"/library/metadata/{rating_key}", "mediaIndex": 0, "partIndex": 0, "protocol": "hls",
                 "offset": int(offset), "fastSeek": 1, "directPlay": 0, "directStream": 0, "directStreamAudio": 0,
                 "videoQuality": 100, "videoResolution": "1920x1080", "maxVideoBitrate": 8000, "subtitles": "none",
                 "audioBoost": 100, "location": "lan", "copyts": 1, "session": session, **q}
        url = f"{self.url}/video/:/transcode/universal/{rel}?{urllib.parse.urlencode(q)}"
        req = urllib.request.Request(url, headers={"X-Plex-Token": self._token})
        try:
            return urllib.request.urlopen(req, timeout=60)
        except urllib.error.HTTPError as e:
            raise PlexError(f"video transcode -> HTTP {e.code}", e.code) from None
        except (urllib.error.URLError, OSError) as e:   # (OSError: a timeout or reset too)
            raise PlexError(f"video transcode -> {_why(e)}") from None

    def video_hls_stop(self, session):
        """Plex stops converting it (it would stop by itself a little later, unasked for)."""
        q = urllib.parse.urlencode({"session": session, "X-Plex-Client-Identifier": f"stormamp-mv-{session}"})
        try:
            with urllib.request.urlopen(urllib.request.Request(
                    f"{self.url}/video/:/transcode/universal/stop?{q}", headers={"X-Plex-Token": self._token}), timeout=10) as r:
                r.read()
        except (urllib.error.URLError, OSError):
            pass

    def thumb(self, path, size, whole=False):
        """Resized artwork as (bytes, content type). whole: the whole picture inside size x size (for Poster & Blurb's
        crop, which zooms out to all of it), not filling the square as minSize asks for (2026-12-18)."""
        q = urllib.parse.urlencode({"width": size, "height": size, **({} if whole else {"minSize": 1}), "upscale": 1, "url": path})
        req = urllib.request.Request(f"{self.url}/photo/:/transcode?{q}", headers={"X-Plex-Token": self._token})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read(), r.headers.get("Content-Type", "image/jpeg")
        except (urllib.error.URLError, OSError) as e:   # (OSError: a timeout or reset too)
            raise PlexError(f"thumb -> {getattr(e, 'code', None) or _why(e)}") from None

    # ---- playlists -----------------------------------------------------
    def playlists(self):
        mc = self._req("GET", "/playlists", {"playlistType": "audio"})["MediaContainer"]
        return [{"id": m["ratingKey"], "title": m["title"], "smart": bool(m.get("smart")),
                 "count": int(m.get("leafCount", 0)), "duration": int(m.get("duration", 0) or 0),
                 "updatedAt": m.get("updatedAt"), **_poster(m)}
                for m in mc.get("Metadata", [])]

    def playlist(self, pid):
        m = self._req("GET", f"/playlists/{pid}")["MediaContainer"]["Metadata"][0]
        return {"id": m["ratingKey"], "title": m["title"], "smart": bool(m.get("smart")), **_poster(m)}

    def has_item(self, rating_key):
        """Is this song (or album, artist) still in Plex's library? False only when Plex itself says there's no
        such item; Plex not answering is an error, never "gone". (Both Ways asks before taking a song missing
        from a playlist as taken out by hand: a file replaced gets a new number, and Plex drops the old one
        from every playlist by itself - 30 Nov 2026.)"""
        try:
            mc = self._req("GET", f"/library/metadata/{rating_key}").get("MediaContainer") or {}
        except PlexError as e:
            if e.status == 404:
                return False
            raise
        return bool(mc.get("Metadata"))

    def playlist_items(self, pid):
        """Items in playlist order; each has itemId (playlistItemID) and ratingKey.

        Smart playlists have no item ids (their contents come from rules), so those
        get a placeholder: they're read-only and the id is never sent back to Plex."""
        out = []
        for m in self._paged(f"/playlists/{pid}/items"):
            t = track_from_meta(m)
            t["itemId"] = str(m.get("playlistItemID") or f"smart-{len(out)}")
            out.append(t)
        return out

    def _uri(self, rating_keys):
        return (f"server://{self.machine_id}/com.plexapp.plugins.library/library/metadata/"
                + ",".join(rating_keys))

    def create_playlist(self, title, rating_keys):
        if not rating_keys:
            raise PlexError("Plex can't create an empty playlist")
        first, rest = rating_keys[:ADD_CHUNK], rating_keys[ADD_CHUNK:]
        mc = self._req("POST", "/playlists",
                       {"type": "audio", "title": title, "smart": 0, "uri": self._uri(first)})
        pid = mc["MediaContainer"]["Metadata"][0]["ratingKey"]
        try:
            self.add_items(pid, rest)
        except PlexError as e:
            # (made, but not all its songs in: the caller is told which playlist it is, so it's finished there
            # rather than made a second time, audit 2026-11-20)
            e.playlistId = pid
            raise
        return pid

    def add_items(self, pid, rating_keys):
        for i in range(0, len(rating_keys), ADD_CHUNK):
            self._req("PUT", f"/playlists/{pid}/items", {"uri": self._uri(rating_keys[i:i + ADD_CHUNK])})

    def remove_item(self, pid, item_id):
        self._req("DELETE", f"/playlists/{pid}/items/{item_id}")

    def move_item(self, pid, item_id, after_item_id=None):
        params = {"after": after_item_id} if after_item_id else None
        self._req("PUT", f"/playlists/{pid}/items/{item_id}/move", params)

    def rename_playlist(self, pid, title):
        self._req("PUT", f"/playlists/{pid}", {"title": title})

    def delete_playlist(self, pid):
        self._req("DELETE", f"/playlists/{pid}")

    def set_summary(self, pid, summary):
        """The playlist's description ("" clears it)."""
        self._req("PUT", f"/playlists/{pid}", {"summary": summary})

    def upload_poster(self, pid, data, ctype, which="posters"):
        """A new poster from image bytes (JPEG or PNG); Plex makes it the chosen one. `which`:
        "posters", or "arts" for the background picture (as poster_from_url)."""
        if which not in ("posters", "arts"):
            raise ValueError(which)
        req = urllib.request.Request(
            f"{self.url}/library/metadata/{pid}/{which}", data=data, method="POST",
            headers={"X-Plex-Token": self._token, "Content-Type": ctype, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                r.read()
        except urllib.error.HTTPError as e:
            raise PlexError(f"poster upload -> HTTP {e.code}", e.code) from None
        except (urllib.error.URLError, OSError) as e:   # (OSError: a timeout or reset too)
            raise PlexError(f"poster upload -> {_why(e)}") from None

    def chosen_poster(self, pid):
        """Which poster is chosen: "upload://posters/<sha1 of the file>" for an uploaded
        one, "default://" for Plex's collage of the playlist's covers."""
        for m in self._req("GET", f"/library/metadata/{pid}/posters")["MediaContainer"].get("Metadata", []):
            if m.get("selected"):
                return m.get("ratingKey")
        return None

    def use_collage(self, pid):
        """Back to Plex's own collage of the playlist's covers."""
        q = urllib.parse.urlencode({"url": "default://"})
        req = urllib.request.Request(f"{self.url}/library/metadata/{pid}/poster?{q}", method="PUT",
                                     headers={"X-Plex-Token": self._token})
        try:   # (Plex answers this one with something that isn't JSON)
            with urllib.request.urlopen(req, timeout=60) as r:
                r.read()
        except urllib.error.HTTPError as e:
            raise PlexError(f"choose poster -> HTTP {e.code}", e.code) from None
        except (urllib.error.URLError, OSError) as e:   # (OSError: a timeout or reset too)
            raise PlexError(f"choose poster -> {_why(e)}") from None

    # ---- players -------------------------------------------------------
    def clients(self):
        """Players Plex has seen on the local network (Plexamp, Plex apps)."""
        return self._req("GET", "/clients")["MediaContainer"].get("Server", [])


def play_on(player, server_id, rating_key, command_id):
    """Tell a Plex player (e.g. Plexamp) to play one library track.

    Uses the player's own remote-control port; no token is sent, because the
    player streams from the server with its own sign-in.
    """
    key = f"/library/metadata/{rating_key}"
    params = {"uri": f"server://{server_id}/com.plexapp.plugins.library{key}", "key": key,
              "machineIdentifier": server_id, "type": "audio", "commandID": command_id}
    req = urllib.request.Request(
        f"http://{player['address']}:{player['port']}/player/playback/createPlayQueue?"
        + urllib.parse.urlencode(params),
        headers={"X-Plex-Client-Identifier": "plex-playlist-editor",
                 "X-Plex-Target-Client-Identifier": player["machineIdentifier"]})
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            r.read()
    except (urllib.error.URLError, OSError) as e:
        raise PlexError(f"{player.get('product', 'player')} on {player.get('name')} didn't respond ({e})") from None


# Dolby Atmos as Tidal sends it (E-AC-3 or AC-4 in an .m4a), or from a Blu-ray rip (TrueHD): flagged on the song
ATMOS_CODECS = {"eac3", "ac4", "truehd"}


def track_from_meta(m):
    media = (m.get("Media") or [{}])[0]
    part = media.get("Part") or [{}]
    return {
        "ratingKey": str(m["ratingKey"]),
        "title": m.get("title", ""),
        "artist": m.get("originalTitle") or m.get("grandparentTitle", ""),
        "albumArtist": m.get("grandparentTitle", ""),
        "album": m.get("parentTitle", ""),
        "albumKey": str(m.get("parentRatingKey", "")),
        "artistKey": str(m.get("grandparentRatingKey", "")),
        "year": m.get("parentYear"),
        "disc": m.get("parentIndex"),
        "track": m.get("index"),
        "duration": int(m.get("duration") or 0),
        "addedAt": m.get("addedAt"),
        "plays": int(m.get("viewCount") or 0),
        "lastPlayed": m.get("lastViewedAt"),
        "rating": m.get("userRating"),
        # (Plex's popularity for the song, from its music agent: Top Tracks on an artist's page, toptracks.py)
        **({"popular": int(m["ratingCount"])} if str(m.get("ratingCount") or "").isdigit() and int(m["ratingCount"]) > 0 else {}),
        "file": part[0].get("file", ""),
        **({"atmos": True} if str(media.get("audioCodec") or "").lower() in ATMOS_CODECS else {}),
        # (not analysed by Plex yet, as for a few minutes after a download: StormAmp looks at the file itself. "_": never sent)
        **({"_noCodec": True} if not media.get("audioCodec") and str(part[0].get("file", "")).lower().endswith((".m4a", ".mp4")) else {}),
    }


def parse_lrc(text):
    """LRC lines ("[01:07.02]words", several stamps allowed) as [{"t", "text"}] in time
    order. Tags like [au:...] and [by:...] are dropped."""
    out = []
    for line in text.splitlines():
        stamps = re.findall(r"\[(\d+):(\d+(?:\.\d+)?)\]", line)
        if not stamps:
            continue
        words = re.sub(r"\[[^\]]*\]", "", line).strip()
        out.extend({"t": round(int(mm) * 60 + float(ss), 2), "text": words} for mm, ss in stamps)
    return sorted(out, key=lambda x: x["t"])
