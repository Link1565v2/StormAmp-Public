"""Copies of Plex playlists on Tidal, as a backup: Plex is the master, Tidal follows.

Sign-in is Tidal's OAuth 2.1 with PKCE (no client secret): the owner registers an app at
developer.tidal.com, pastes its client ID into Settings, and signs in with Tidal; the
tokens are kept DPAPI-encrypted in settings.json (app.py stores them).

Each Plex track is looked up on Tidal once (search, then matcher.Library scores the
candidates on title, artist, album and length, as for imports) and the answer is kept in
tidal.json beside settings.json. Only confident matches and ones the owner chose go to
Tidal; the rest wait in Settings for review. A sync makes each chosen playlist's Tidal copy
hold exactly those tracks in Plex's order (removing, adding, then moving), then reads it
back to check.
"""
from contextlib import contextmanager

import jsonstore
import base64
import collections
import hashlib
import json
import socket
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from matcher import Library, _ARTIST_SPLIT, core, norm, qualifiers
from textsearch import key as skey

AUTH_URL = "https://login.tidal.com/authorize"
TOKEN_URL = "https://auth.tidal.com/v1/oauth2/token"
API = "https://openapi.tidal.com/v2"
SCOPES = "playlists.read playlists.write search.read user.read"
JSONAPI = "application/vnd.api+json"
RETRY_NONE = 30 * 86400   # look again for songs Tidal didn't have after a month
DESCRIPTION = "Copy of my Plex playlist, kept in step by StormAmp"  # when Plex's has no description


def description(summary):
    """Tidal's description for a Plex playlist's: its own (Tidal takes 500 characters), else a note."""
    s = re.sub(r"\s+", " ", summary or "").strip()
    return (s[:499] + "…" if len(s) > 500 else s) or DESCRIPTION


class TidalError(Exception):
    def __init__(self, msg, status=None):
        super().__init__(msg)
        self.status = status


def fit_name(title, most):
    """A playlist's name cut to `most` characters (no space left at the end)."""
    return title if len(title) <= most else title[:most].rstrip()


def names(items, most=3):
    """“Title – Artist”, “…” and 2 more: playlist entries ({"name"} or just {"id"}) for a message."""
    out = [f"“{x.get('name') or x.get('id') or 'a song with no name'}”" for x in items]
    if len(out) > most:
        return ", ".join(out[:most]) + f" and {len(out) - most} more"
    return out[0] if len(out) == 1 else ", ".join(out[:-1]) + " and " + out[-1]


# ---------------------------------------------------------------- sign-in
def pkce():
    """(verifier, challenge) for one sign-in."""
    verifier = secrets.token_urlsafe(64)[:96]
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


def authorize_url(client_id, redirect, challenge, state):
    return AUTH_URL + "?" + urllib.parse.urlencode({
        "response_type": "code", "client_id": client_id, "redirect_uri": redirect, "scope": SCOPES,
        "code_challenge_method": "S256", "code_challenge": challenge, "state": state})


def _token_request(fields):
    req = urllib.request.Request(TOKEN_URL, data=urllib.parse.urlencode(fields).encode(), method="POST",
                                 headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            t = json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise TidalError(f"Tidal sign-in: {_error_text(e)}", e.code) from None
    except (urllib.error.URLError, OSError) as e:
        raise TidalError(f"Tidal sign-in: {getattr(e, 'reason', e)}") from None
    return {"access": t["access_token"], "refresh": t.get("refresh_token"),
            "expires": time.time() + int(t.get("expires_in") or 3600) - 120}


def exchange(client_id, code, redirect, verifier):
    """Tokens for the code Tidal sent back after sign-in."""
    return _token_request({"grant_type": "authorization_code", "client_id": client_id, "code": code,
                           "redirect_uri": redirect, "code_verifier": verifier})


def _error_text(e):
    try:
        body = json.loads(e.read() or b"{}")
    except ValueError:
        return f"HTTP {e.code}"
    errs = body.get("errors") if isinstance(body, dict) else None
    if errs:
        x = errs[0]
        return f"HTTP {e.code}: {x.get('detail') or x.get('title') or x.get('code')}"
    return f"HTTP {e.code}: {body.get('error_description') or body.get('error') or body.get('userMessage') or ''}".rstrip(": ")


def _seconds(iso):
    """ISO 8601 duration (PT3M5S) -> seconds."""
    m = re.fullmatch(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?)?", iso or "")
    if not m:
        return 0
    d, h, mi, s = m.groups()
    return int(d or 0) * 86400 + int(h or 0) * 3600 + int(mi or 0) * 60 + float(s or 0)


def _sent(e):
    """Could the request have reached the service before it failed? (No: its name didn't resolve, or nothing was
    listening.) Anything else - a timeout, a dropped connection - may have been carried out all the same."""
    r = getattr(e, "reason", e)
    return not isinstance(r, (ConnectionRefusedError, socket.gaierror))


CREATE_LOOKS = (2, 5)       # (seconds waited before each look for a playlist whose making went unanswered)
# (one still not listed after those looks is noted, where the service's settings are kept - api.unanswered, a
# (read, write) pair musicservices gives each connection: the next making of that name looks for it first, for
# three days; none listed 2 minutes on, it wasn't made. Without the note the next sync made a second one. 2026-11-27)
CREATE_NOTED, CREATE_SLOW = 3 * 86400, 120    # (three days: the next nightly sync is a day on, give or take)


def _noted(api):
    got = getattr(api, "unanswered", None)
    return got if got else (lambda: {}, lambda d: None)


def create_once(api, name, send):
    """Make a playlist with a call that's sent once (`send`: returns its id). Its answer lost, the playlist may
    have been made all the same, and making it again would leave that one behind, an empty playlist nothing
    looks after (review 2026-11-27). So the person's playlists are listed first, and after a failure that may
    have been carried out, again: a playlist of this name that wasn't there before is the one just made, and
    its id is the answer. None found (or two, or the list can't be read), the failure is said as it was."""
    read, write = _noted(api)
    name = name.strip()
    # (no list, no making: sent blind, an answer lost left nothing to tell the one made by - not even for a note,
    # since a note with no "before" could only go by the name, and take a playlist of the person's own for it. So
    # it waits for the next sync; a service that can't list isn't syncing just now anyway. 27 Nov, the owner's call)
    try:
        lists = list(api.my_playlists())
    except TidalError as e:
        if e.status in (401, 403):
            raise                   # (signed out: said as that, so the sign-in is asked for)
        raise TidalError(f"'{name}' wasn't made: the playlists there can't be listed just now ({e}), and it's only "
                         "made once they can be, so it's never made twice. Tried again at the next sync", 503) from None
    before = {p["id"] for p in lists}
    note = (read() or {}).get(name)
    if note:
        # (its making went unanswered before, and it wasn't listed yet then: the one made then, if it's here now)
        left = {k: v for k, v in (read() or {}).items() if k != name}
        age = time.time() - (note.get("at") or 0)
        late = [p["id"] for p in lists if (p.get("name") or "").strip() == name and p["id"] not in (note.get("had") or [])]
        if age < CREATE_NOTED and len(late) == 1:
            write(left)
            print(f"'{name}' was made after all (its making went unanswered earlier): used, not made twice", flush=True)
            return late[0]
        if age < CREATE_SLOW and not late:
            raise TidalError(f"Making '{name}' went unanswered a moment ago, and it isn't listed yet: "
                             "it's looked for again at the next sync, not made twice", 503)
        write(left)                 # (never made, or too long ago to say, or two of them: made as new)
    try:
        return send()
    except TidalError as e:
        if e.status and e.status < 500:                         # (refused outright: nothing was made)
            raise
        for pause in CREATE_LOOKS:
            time.sleep(pause)
            try:
                new = [p["id"] for p in api.my_playlists()
                       if p["id"] not in before and (p.get("name") or "").strip() == name]
            except TidalError:
                continue            # (the list can't be read: not known, so it's noted below)
            if len(new) == 1:
                print(f"A playlist's making went unanswered ({e}), but it was made: '{name}' is used, not made twice", flush=True)
                return new[0]
            if new:
                break
        else:
            # (not listed yet: noted, so the next making of this name looks for it before making another)
            write({**(read() or {}), name: {"at": time.time(),
                                            "had": [p["id"] for p in lists if (p.get("name") or "").strip() == name]}})
        raise


# ---------------------------------------------------------------- API
class Tidal:
    """The signed-in owner's Tidal. `tokens` is {"access", "refresh", "expires"};
    `on_tokens(tokens)` is called whenever they're renewed, to save them."""

    def __init__(self, client_id, tokens, on_tokens, country="US"):
        self.client_id, self.tokens, self.on_tokens, self.country = client_id, dict(tokens), on_tokens, country
        self._lock = threading.Lock()

    def _access(self, force=False):
        with self._lock:
            if force or time.time() >= self.tokens.get("expires", 0):
                if not self.tokens.get("refresh"):
                    raise TidalError("Signed out of Tidal: sign in again in Settings", 401)
                try:
                    t = _token_request({"grant_type": "refresh_token", "refresh_token": self.tokens["refresh"],
                                        "client_id": self.client_id})
                except TidalError as e:
                    if e.status in (400, 401):
                        raise TidalError("Tidal ended the sign-in: sign in again in Settings", 401) from None
                    raise
                t["refresh"] = t["refresh"] or self.tokens["refresh"]  # Tidal may keep the same one
                self.tokens = t
                self.on_tokens(t)
            return self.tokens["access"]

    def req(self, method, path, params=None, body=None, once=False):
        """once: a call that mustn't be made twice (adding songs: made again after an answer that was only
        lost, the songs went in twice - audit 2026-11-27). Asked again only when it can't have been carried out
        (told to wait, signed out, never connected); anything else is an error, and the next sync reads what's
        there and adds only what's missing."""
        url = path if path.startswith("http") else API + path
        if params:
            url += ("&" if "?" in url else "?") + urllib.parse.urlencode(params, doseq=True)
        data = json.dumps(body).encode() if body is not None else None
        renewed = False
        for attempt in range(6):
            req = urllib.request.Request(url, data=data, method=method, headers={
                "Authorization": "Bearer " + self._access(), "Accept": JSONAPI,
                **({"Content-Type": JSONAPI} if data is not None else {})})
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    raw = r.read()
                return json.loads(raw) if raw else {}
            except urllib.error.HTTPError as e:
                if e.code == 401 and not renewed:
                    renewed = True
                    self._access(force=True)
                    continue
                if e.code == 429 or (e.code >= 500 and attempt < 2 and not once):
                    wait = e.headers.get("Retry-After")
                    time.sleep(min(int(wait) if (wait or "").isdigit() else 2 ** attempt, 60))
                    continue
                raise TidalError(f"{method} {path.split('?')[0]}: {_error_text(e)}", e.code) from None
            except (urllib.error.URLError, OSError) as e:
                if attempt < 2 and not (once and _sent(e)):
                    time.sleep(2)
                    continue
                raise TidalError(f"Tidal: {getattr(e, 'reason', e)}") from None
        raise TidalError("Tidal is limiting requests: try again later", 429)

    def paged(self, path, params=None):
        """Every page of a list: (data, included) per page."""
        doc = self.req("GET", path, params)
        while True:
            yield doc.get("data") or [], doc.get("included") or []
            nxt = (doc.get("links") or {}).get("next")
            if not nxt:
                return
            doc = self.req("GET", nxt)

    # ---- account
    def me(self):
        d = self.req("GET", "/users/me")["data"]
        a = d.get("attributes") or {}
        return {"id": d["id"], "name": a.get("username") or a.get("firstName") or "", "country": a.get("country") or "US"}

    # ---- catalogue
    def search(self, query, limit=10):
        """Tidal track ids for a search, best first. (The {id} in /searchResults/{id}/... is
        an id Tidal makes up, not the query: the query goes in filter[query].)"""
        doc = self.req("GET", "/searchResults", {"filter[query]": query[:256], "include": "tracks",
                                                 "countryCode": self.country})
        ids = []
        for r in doc.get("data") or []:
            ids += [x["id"] for x in ((r.get("relationships") or {}).get("tracks") or {}).get("data") or []
                    if x.get("type") == "tracks"]
        return list(dict.fromkeys(ids))[:limit]

    def search_all(self, query, limit=20):
        """A search for the owner to pick from (to download): {"tracks": tracks(),
        "albums": albums()}, best first."""
        doc = self.req("GET", "/searchResults", {"filter[query]": query[:256], "include": "tracks,albums,artists",
                                                 "countryCode": self.country})
        found = {"tracks": [], "albums": [], "artists": []}
        for r in doc.get("data") or []:
            rel = r.get("relationships") or {}
            for kind in found:
                found[kind] += [x["id"] for x in (rel.get(kind) or {}).get("data") or [] if x.get("type") == kind]
        return {"tracks": self.tracks(list(dict.fromkeys(found["tracks"]))[:limit]),
                "albums": self.albums(list(dict.fromkeys(found["albums"]))[:limit]),
                "artists": self.artists(list(dict.fromkeys(found["artists"]))[:8])}

    def artists(self, ids):
        """Tidal artists by id: [{"id", "name", "image"}]."""
        out = []
        for i in range(0, len(ids), 20):
            doc = self.req("GET", "/artists", {"filter[id]": ids[i:i + 20], "include": "profileArt",
                                                "countryCode": self.country})
            inc = _included(doc)
            out += [_artist(x, inc) for x in doc.get("data") or []]
        order = {x: n for n, x in enumerate(ids)}
        return sorted(out, key=lambda a: order.get(a["id"], len(order)))

    def artist(self, aid, most=200):
        """An artist's page: {"id", "name", "image", "albums": albums() newest first (up to
        `most`), "top": their most popular tracks()}, or None if Tidal hasn't got them. (The
        albums come a page of ids at a time: each page's details are asked for while the next
        page is, and the artist and their top songs alongside, or a big artist takes a while.)"""
        with ThreadPoolExecutor(4) as pool:
            head = pool.submit(self.req, "GET", f"/artists/{aid}", {"include": "profileArt", "countryCode": self.country})
            tops, pages, seen = pool.submit(self.top_tracks, aid), [], set()
            try:
                for data, _ in self.paged(f"/artists/{aid}/relationships/albums", {"countryCode": self.country}):
                    ids = [x["id"] for x in data if x.get("type") == "albums" and x["id"] not in seen][:most - len(seen)]
                    seen.update(ids)
                    if ids:
                        pages.append(pool.submit(self.albums, ids))
                    if len(seen) >= most:
                        break
                doc = head.result()
            except TidalError as e:
                if e.status == 404:
                    return None
                raise
            albums = [x for f in pages for x in f.result()]
            albums.sort(key=lambda x: x["date"], reverse=True)
            return {**_artist(doc["data"], _included(doc)), "albums": albums, "top": tops.result()}

    def top_tracks(self, aid, most=10):
        """An artist's most popular tracks(), most popular first (one of each recording)."""
        doc = self.req("GET", f"/artists/{aid}/relationships/tracks", {"collapseBy": "FINGERPRINT",
                                                                         "countryCode": self.country})
        return self.tracks([x["id"] for x in doc.get("data") or [] if x.get("type") == "tracks"][:most])

    # ---- music videos (to download with Tidarr)
    def videos(self, ids):
        """Tidal videos by id: [video()], in that order."""
        out = []
        for i in range(0, len(ids), 20):
            doc = self.req("GET", "/videos", {"filter[id]": ids[i:i + 20], "include": "artists,albums,thumbnailArt",
                                               "countryCode": self.country})
            inc = _included(doc)
            out += [_video(x, inc) for x in doc.get("data") or [] if x.get("type") == "videos"]
        order = {x: n for n, x in enumerate(ids)}
        return sorted(out, key=lambda v: order.get(v["id"], len(order)))

    def artist_videos(self, aid, most=300):
        """An artist's videos on Tidal: [video()], or None if Tidal hasn't got the artist."""
        ids = []
        try:
            for data, _ in self.paged(f"/artists/{aid}/relationships/videos", {"countryCode": self.country}):
                ids += [x["id"] for x in data if x.get("type") == "videos"]
                if len(ids) >= most:
                    break
        except TidalError as e:
            if e.status == 404:
                return None
            raise
        return self.videos(list(dict.fromkeys(ids))[:most])

    def search_videos(self, query, limit=12):
        """Videos for a search, best first: [video()]."""
        doc = self.req("GET", "/searchResults", {"filter[query]": query[:256], "include": "videos",
                                                 "countryCode": self.country})
        ids = []
        for r in doc.get("data") or []:
            ids += [x["id"] for x in ((r.get("relationships") or {}).get("videos") or {}).get("data") or []
                    if x.get("type") == "videos"]
        return self.videos(list(dict.fromkeys(ids))[:limit])

    def search_artists(self, query):
        """Artists for a search, best first: artists()."""
        doc = self.req("GET", "/searchResults", {"filter[query]": query[:256], "include": "artists",
                                                 "countryCode": self.country})
        ids = []
        for r in doc.get("data") or []:
            ids += [x["id"] for x in ((r.get("relationships") or {}).get("artists") or {}).get("data") or []
                    if x.get("type") == "artists"]
        return self.artists(list(dict.fromkeys(ids))[:8])

    def album(self, aid):
        """An album's page: albums()'s details plus "items": its tracks() in order (each with
        "disc" and "number"), or None if Tidal hasn't got it."""
        found = self.albums([aid])
        if not found:
            return None
        items, rows = [], []
        for data, included in self.paged(f"/albums/{aid}/relationships/items",
                                         {"include": "items,items.artists", "countryCode": self.country}):
            inc = _included({"included": included})
            got = {x["id"]: x for x in included if x["type"] == "tracks"}
            for x in data:
                meta = x.get("meta") or {}
                if x["type"] != "tracks" or x["id"] not in got:
                    continue                          # (a video, or one Tidal won't play here)
                t = _track(got[x["id"]], inc)
                rows.append({**t, "album": found[0]["title"], "albumId": aid,
                             "disc": meta.get("volumeNumber") or 1, "number": meta.get("trackNumber") or 0})
        return {**found[0], "items": rows}

    def albums(self, ids):
        """Tidal albums by id: [{"id", "title", "artist", "year", "tracks", "type", "explicit", "image"}]."""
        out = []
        for i in range(0, len(ids), 20):
            doc = self.req("GET", "/albums", {"filter[id]": ids[i:i + 20], "include": "artists,coverArt",
                                               "countryCode": self.country})
            inc = _included(doc)
            for x in doc.get("data") or []:
                a, rel = x.get("attributes") or {}, x.get("relationships") or {}
                names = [inc.get(("artists", r["id"]), {}).get("name", "") for r in (rel.get("artists") or {}).get("data") or []]
                art = [inc.get(("artworks", r["id"]), {}) for r in (rel.get("coverArt") or {}).get("data") or []]
                out.append({"id": x["id"], "title": a.get("title") or "", "artist": ", ".join(n for n in names if n),
                            "artistId": ((rel.get("artists") or {}).get("data") or [{}])[0].get("id"),
                            # (every artist the release credits, not only the first: releases_missing, 2026-12-18)
                            "artistIds": [r.get("id") for r in (rel.get("artists") or {}).get("data") or [] if r.get("id")],
                            "year": (a.get("releaseDate") or "")[:4], "date": a.get("releaseDate") or "", "tracks": a.get("numberOfItems") or 0,
                            "type": a.get("albumType") or "", "explicit": bool(a.get("explicit")),
                            "atmos": atmos_only(a), "hasAtmos": has_atmos(a), "image": _image(art[0], 320) if art else None})
        order = {x: n for n, x in enumerate(ids)}
        return sorted(out, key=lambda a: order.get(a["id"], len(order)))

    def tracks(self, ids):
        """Tidal tracks by id, shaped like the library's tracks (for matcher.Library)."""
        out = []
        for i in range(0, len(ids), 20):
            doc = self.req("GET", "/tracks", {"filter[id]": ids[i:i + 20], "include": "artists,albums",
                                               "countryCode": self.country})
            inc = _included(doc)
            out += [_track(t, inc) for t in doc.get("data") or []]
        order = {x: n for n, x in enumerate(ids)}
        return sorted(out, key=lambda t: order.get(t["ratingKey"], len(order)))

    # ---- playlists
    def playlist(self, pid):
        """{"id", "name", "description"}, or None if it's gone."""
        try:
            d = self.req("GET", f"/playlists/{pid}", {"countryCode": self.country})["data"]
        except TidalError as e:
            if e.status == 404:
                return None
            raise
        a = d.get("attributes") or {}
        return {"id": d["id"], "name": a.get("name", ""), "description": a.get("description") or ""}

    def create_playlist(self, name, desc):
        # (sent once, and looked for after an answer that never came: create_once)
        return create_once(self, name[:250], lambda: self.req("POST", "/playlists", body={"data": {
            "type": "playlists", "attributes": {"name": name[:250], "description": desc, "accessType": "UNLISTED"}}},
            once=True)["data"]["id"])

    def delete_playlist(self, pid):
        """(2026-12-18) One of their playlists deleted on Tidal: a Plex playlist deleted on both sides
        (musicservices.Service.delete_synced). Sent once."""
        self.req("DELETE", f"/playlists/{pid}", once=True)

    def update_playlist(self, pid, name, desc):
        self.req("PATCH", f"/playlists/{pid}", body={"data": {"type": "playlists", "id": pid,
                                                              "attributes": {"name": name[:250], "description": desc}}})

    def my_playlists(self):
        """The owner's own Tidal playlists: [{"id", "name", "description", "count", "modified", "image"}]."""
        out = []
        for data, included in self.paged("/playlists", {"filter[owners.id]": "me", "include": "coverArt",
                                                         "countryCode": self.country}):
            inc = {(x["type"], x["id"]): x.get("attributes") or {} for x in included}
            for p in data:
                a = p.get("attributes") or {}
                art = [inc.get(("artworks", r["id"]), {}) for r in ((p.get("relationships") or {}).get("coverArt") or {}).get("data") or []]
                out.append({"id": p["id"], "name": a.get("name") or "", "description": a.get("description") or "",
                            "count": a.get("numberOfItems") or 0, "modified": a.get("lastModifiedAt"),
                            "image": _image(art[0], 320) if art else None})
        return out

    def playlist_tracks(self, pid):
        """A playlist's songs in order, shaped like tracks(); ones Tidal no longer has come
        back as {"ratingKey", "unavailable": True}."""
        out = []
        for data, included in self.paged(f"/playlists/{pid}/relationships/items",
                                         {"include": "items.artists,items.albums", "countryCode": self.country}):
            inc = _included({"included": included})
            tracks = {x["id"]: x for x in included if x["type"] == "tracks"}
            for x in data:
                if x["type"] == "tracks" and x["id"] in tracks:
                    out.append(_track(tracks[x["id"]], inc))
                else:
                    out.append({"ratingKey": x["id"], "title": "", "artist": "", "album": "", "duration": 0, "unavailable": True})
        return out

    def items(self, pid):
        """[{"type", "id", "itemId"}] in playlist order."""
        out = []
        for data, _ in self.paged(f"/playlists/{pid}/relationships/items", {"countryCode": self.country}):
            out += [{"type": x["type"], "id": x["id"], "itemId": (x.get("meta") or {}).get("itemId")} for x in data]
        return out

    def add(self, pid, ids):
        """Add tracks at the end, in order. Returns the ids Tidal skipped (not available)."""
        skipped = []
        for i in range(0, len(ids), 50):
            doc = self.req("POST", f"/playlists/{pid}/relationships/items", body={
                "data": [{"type": "tracks", "id": x} for x in ids[i:i + 50]], "meta": {"onDuplicates": "ADD"}}, once=True)
            skipped += [s["id"] for s in ((doc or {}).get("meta") or {}).get("skipped") or []]
        return skipped

    def remove(self, pid, items):
        for i in range(0, len(items), 50):
            self.req("DELETE", f"/playlists/{pid}/relationships/items", body={
                "data": [{"type": x["type"], "id": x["id"], "meta": {"itemId": x["itemId"]}} for x in items[i:i + 50]]})

    def move(self, pid, items, before=None):
        """Move items (in this order) to just before the item `before`, or to the end."""
        for i in range(0, len(items), 20):
            body = {"data": [{"type": x["type"], "id": x["id"], "meta": {"itemId": x["itemId"]}} for x in items[i:i + 20]]}
            if before:
                body["meta"] = {"positionBefore": before}
            self.req("PATCH", f"/playlists/{pid}/relationships/items", body=body)


# ---- an artist's releases on Tidal against the library's (their page in the library)
# ("feat." needs its dot or a bracket - "A Feat of Clay" names nobody - and the names stop at " - " or a
# bracket: "Song feat. Bob - Remastered 2011" names Bob)
_FEATURED = re.compile(r"(?:[\(\[]\s*(?:feat|ft|featuring)\b\.?|\b(?:feat|ft)\.|\bft\b|\bfeaturing\b)\s*"
                       r"(?P<who>.*?)\s*(?=\s-\s|[\(\)\[\]]|$)", re.I)


def credited(title, artist=""):
    """Everyone a release names: the artists credited for it, and any its own name says it
    features. Plex puts a featured artist in the name ("Hey There Delilah feat. L\u00d8L\u00d8") where
    Tidal puts them among the artists ("Plain White T's, L\u00d8L\u00d8"), so both are read the same way
    here. A collaboration is a release of its own, not the original: "Hey There Delilah"
    (2006) and "Hey There Delilah feat. L\u00d8L\u00d8" (2026) are different records, whichever of them
    you have. ("with" is left out on purpose: "Dancing With Myself" names nobody.)
    Names are read as the search reads them (textsearch.key), so LØLØ and LOLO are one name."""
    names = {skey(n) for n in _ARTIST_SPLIT.split(artist or "")}
    m = _FEATURED.search(title or "")
    if m:
        names |= {skey(n) for n in _ARTIST_SPLIT.split(m.group("who"))}
    return frozenset(n for n in names if n)


# An album's name for "you have it": core() drops an edition in brackets, and this one after a colon or dash too.
# Plex's agent calls girli's "Matriarchy (Queen Edition)" "Matriarchy: Queen Edition", which Tidal's "Matriarchy
# (Queen Edition)" then never met (4 Dec). Only words that say it's an edition, never "Version" ("Taylor's Version"
# is another recording) nor a title's own words after a colon ("Twin Fantasy: Face to Face").
# (audit 4 Dec: it was "everything from the first colon or dash, if an edition word comes anywhere after it", brackets
# and all, so "Greatest Hits: Volume 2 (Deluxe Edition)" was "Greatest Hits", "The Wall - Live in Berlin (Remastered)"
# was "The Wall", and "Twin Fantasy: Face to Face (Remastered)" was "Twin Fantasy": different albums read as owned.
# Now only what follows the LAST colon or dash is looked at, and it goes only when it has no bracket in it and is
# itself an edition and nothing else - _edition_phrase. An edition in brackets is still core()'s to drop.)
_EDITION_TAIL = re.compile(r"\s*:\s*|\s+[-\u2013\u2014]\s+")      # (the colon or dash an edition may follow)
_EDITION_SAYS = {"edition", "deluxe", "remaster", "remastered", "expanded", "anniversary"}     # (and "bonus track(s)")
_EDITION_WITH = _EDITION_SAYS | {"super", "special", "limited", "collector", "collectors", "digital", "digitally",
                                 "bonus", "track", "tracks", "version", "the"}
_EDITION_NUMBER = re.compile(r"\d{4}|\d+(?:st|nd|rd|th)")              # (2011 Remaster, 10th Anniversary Edition)
# (never part of an edition's name: what numbers another release - "Volume 2 Deluxe Edition" is volume 2)
_EDITION_NEVER = {"volume", "vol", "disc", "disk", "cd", "part", "pt", "side", "book", "chapter", "act", "episode"}
# (words that say another recording - live, remix, acoustic...: matcher.qualifiers reads them, so a tail with one
# is never cut. "version" is left to the rule below: "Bonus Track Version" is an edition, "Taylor's Version" has
# no edition word and stays)
_EDITION_OTHER = {"live", "remix", "mix", "demo", "acoustic", "instrumental", "edit", "radio", "extended", "cover",
                  "unplugged", "karaoke", "sped", "slowed", "reprise", "recorded", "orchestral", "piano", "alt",
                  "alternative", "stripped", "mono", "session", "rehearsal"}


def _edition_phrase(tail):
    """Is this - what follows a title's last colon or dash - an edition and nothing else? "Deluxe Edition",
    "Remastered", "2011 Remaster", "10th Anniversary Edition", "Bonus Track Version"; and a name of at most two
    words before "... Edition" ("Queen Edition", "Tour Edition"). Not "Face to Face", "Taylor's Version",
    "Volume 2 Deluxe Edition", "Live in Berlin Remastered"."""
    words = norm(tail).split()
    if not words or set(words) & (_EDITION_OTHER | _EDITION_NEVER):
        return False
    own = lambda w: w in _EDITION_WITH or bool(_EDITION_NUMBER.fullmatch(w))
    n = next((i for i, w in enumerate(words) if own(w)), len(words))
    name, rest = words[:n], words[n:]
    if not rest or not all(own(w) for w in rest):
        return False
    says = bool(set(rest) & _EDITION_SAYS) or any(a == "bonus" and b in ("track", "tracks") for a, b in zip(rest, rest[1:]))
    if not says:
        return False
    if name:        # (its own name: a word or two, letters only, and then it has to end "... Edition")
        return len(name) <= 2 and all(w.isalpha() for w in name) and rest[-1] == "edition"
    return True


def drop_edition(title):
    """The title without an edition after a colon or dash ("Matriarchy: Queen Edition" -> "Matriarchy")."""
    title = title or ""
    m = None
    for m in _EDITION_TAIL.finditer(title):
        pass                                    # (the last one)
    if m is None:
        return title
    tail = title[m.end():]
    if re.search(r"[()\[\]{}]", tail) or not _edition_phrase(tail):
        return title
    return title[:m.start()] or title


def album_core(title):
    return core(drop_edition(title)) or core(title)


def _release_key(title, artist=""):
    """A release as compared: its title's core, what kind of recording it is (live, remix,
    acoustic...: another release) and everyone it names (credited: a collaboration is its
    own release), not its edition (deluxe, remaster, clean; after a colon or dash too, as
    album_core). "X - Single" is X."""
    whole = re.sub(r"\s+-\s+(?:single|ep)\s*$", "", title or "", flags=re.I)
    # (what kind of recording it is, read before any edition is cut off its end: audit 4 Dec)
    return core(drop_edition(whole)), qualifiers(whole) - {"version", "edit", "radio"}, credited(title, artist)


def edition_tracks(eds):
    """How many songs a release has: its smallest stereo edition's (a deluxe's extras don't make the standard one you
    have incomplete); 0 if not known."""
    ns = [a.get("tracks") or 0 for a in eds if not a.get("atmos") and a.get("tracks")] or          [a.get("tracks") or 0 for a in eds if a.get("tracks")]
    return min(ns) if ns else 0


def releases_missing(albums, artist_id, lib_albums, lib_songs, new_days=365, today=None, lib_counts=None):
    """Tidal's releases by an artist (artist()'s "albums") that the library hasn't:
    (missing, how many it has, how many there are). Ones crediting them as one of the release's
    artists, first or not (since 2026-12-18; before, only ones naming them first). A release's editions (deluxe, clean, Dolby Atmos) count as one, shown as the
    one to get (stereo, explicit, the most tracks) with its first edition's date, and its Atmos
    edition as well if it has one (its own row, "atmos", for the page's Atmos section); the library
    has it if it has an album of that name by them (lib_albums: (title, artist) pairs), or for
    a single, that song (lib_songs: (title, artist) pairs). A release naming someone else as
    well (credited) is its own release, not an edition of the one without them. Missing ones
    newest first, each with "new": out in the last new_days (today: "YYYY-MM-DD", for checks).
    lib_counts: ((title, artist), how many songs the library's album has) pairs: a release the library has fewer
    songs of than it has (edition_tracks) is listed too, still counted as had, marked "incomplete" with "libTracks"
    and "of" (2026-12-09, the user: the artist page "should show incomplete albums, eps, etc as well")."""
    today = today or time.strftime("%Y-%m-%d")
    cut = time.strftime("%Y-%m-%d", time.gmtime(time.mktime(time.strptime(today, "%Y-%m-%d")) - new_days * 86400))
    have_albums = {_release_key(*x) for x in lib_albums}
    have_songs = {_release_key(*x) for x in lib_songs}
    counts = {}
    for x, n in lib_counts or []:
        k = _release_key(*x)
        counts[k] = max(counts.get(k, 0), n)
    groups = {}
    for a in albums:
        # (one crediting them anywhere, not only first: 2026-12-18, the user's "Tidal not showing the Dogfight single",
        # "Carrie Okay, salem ilese, Alna, LØLØ" on LØLØ's page, which YouTube Music's section showed. A release kept
        # from before artistIds were read: its first artist, as before)
        if artist_id and artist_id not in (a.get("artistIds") or [a.get("artistId")]):
            continue
        kind = a.get("type") if a.get("type") in ("SINGLE", "EP") else "ALBUM"
        k = _release_key(a.get("title"), a.get("artist"))
        groups.setdefault((k[0], tuple(sorted(k[1])), k[2], kind), []).append(a)
    missing, have = [], 0
    for (title, quals, who, kind), eds in groups.items():
        k = (title, frozenset(quals), who)
        pick = lambda xs: min(xs, key=lambda a: (bool(a.get("atmos")), not a.get("explicit"), -(a.get("tracks") or 0)))
        if k in have_albums or (kind == "SINGLE" and k in have_songs):
            have += 1
            of, got = edition_tracks(eds), counts.get(k)
            if k in have_albums and got and of and got < of:
                stereo = [a for a in eds if not a.get("atmos")] or eds
                e = pick([a for a in stereo if (a.get("tracks") or 0) == of] or stereo)
                first = min((a.get("date") or "" for a in eds if a.get("date")), default="")
                missing.append({**e, "inLibrary": False, "incomplete": True, "libTracks": got, "of": of, "date": first,
                                "year": first[:4] or e.get("year") or "", "new": False})
            continue
        best = pick(eds)
        first = min((a.get("date") or "" for a in eds if a.get("date")), default="")
        # (and its Dolby Atmos edition beside it, for the page's Atmos section: 4 Dec 2026, not counted again)
        for e in [best] + ([pick([a for a in eds if a.get("atmos")])] if not best.get("atmos") and any(a.get("atmos") for a in eds) else []):
            missing.append({**e, "inLibrary": False, "date": first, "year": first[:4] or e.get("year") or "",
                            "new": bool(first) and first >= cut})
    missing.sort(key=lambda a: a["date"], reverse=True)
    return missing, have, len(groups)


def _included(doc):
    return {(x["type"], x["id"]): x.get("attributes") or {} for x in doc.get("included") or []}


def _track(t, inc):
    """A Tidal track resource (with its artists and albums in `inc`) shaped like the library's tracks."""
    a, rel = t.get("attributes") or {}, t.get("relationships") or {}
    names = [inc.get(("artists", r["id"]), {}).get("name", "") for r in (rel.get("artists") or {}).get("data") or []]
    albums = [inc.get(("albums", r["id"]), {}) for r in (rel.get("albums") or {}).get("data") or []]
    title, version = a.get("title") or "", (a.get("version") or "").strip()
    if version and version.lower() not in title.lower():
        title = f"{title} ({version})"
    return {"ratingKey": t["id"], "title": title, "artist": ", ".join(n for n in names if n),
            "albumArtist": names[0] if names else "", "album": albums[0].get("title", "") if albums else "",
            "albumType": albums[0].get("albumType") if albums else None,
            "albumId": ((rel.get("albums") or {}).get("data") or [{}])[0].get("id"),
            "artistId": ((rel.get("artists") or {}).get("data") or [{}])[0].get("id"),
            "artistIds": [r.get("id") for r in (rel.get("artists") or {}).get("data") or [] if r.get("id")],   # (all it credits: toptracks.own_tracks)
            "duration": int(_seconds(a.get("duration")) * 1000), "explicit": bool(a.get("explicit")),
            "atmos": atmos_only(a), "hasAtmos": has_atmos(a), "file": ""}


def _video(v, inc):
    """A Tidal video resource: {"id", "title", "artist", "artistId", "album", "duration" (ms),
    "explicit", "year", "image"}."""
    a, rel = v.get("attributes") or {}, v.get("relationships") or {}
    arts = (rel.get("artists") or {}).get("data") or []
    names = [inc.get(("artists", r["id"]), {}).get("name", "") for r in arts]
    albums = [inc.get(("albums", r["id"]), {}) for r in (rel.get("albums") or {}).get("data") or []]
    art = [inc.get(("artworks", r["id"]), {}) for r in (rel.get("thumbnailArt") or {}).get("data") or []]
    title, version = a.get("title") or "", (a.get("version") or "").strip()
    if version and version.lower() not in title.lower():
        title = f"{title} ({version})"
    return {"id": v["id"], "title": title, "artist": ", ".join(n for n in names if n),
            "artistId": arts[0]["id"] if arts else None, "album": albums[0].get("title", "") if albums else "",
            "duration": int(_seconds(a.get("duration")) * 1000), "explicit": bool(a.get("explicit")),
            "year": (a.get("releaseDate") or "")[:4] or None, "image": _image(art[0], 320) if art else None}


# what Tidal's media tags call the surround mixes: Tidarr's downloader (tiddl) skips a song
# when Tidal gives it one of these, and Tidarr's player can't play them
IMMERSIVE = {"DOLBY_ATMOS", "SONY_360RA"}


def has_atmos(attrs):
    """A Tidal track's or album's attributes: is it in Dolby Atmos (only, or as well as stereo)?"""
    return bool(set(attrs.get("mediaTags") or []) & IMMERSIVE)


def atmos_only(attrs):
    """A Tidal track's or album's attributes: is it only in Dolby Atmos (a separate "Atmos
    edition", with no stereo version under this id)?"""
    tags = set(attrs.get("mediaTags") or [])
    return bool(tags) and tags <= IMMERSIVE


def _artist(x, inc):
    rel = x.get("relationships") or {}
    art = [inc.get(("artworks", r["id"]), {}) for r in (rel.get("profileArt") or {}).get("data") or []]
    return {"id": x["id"], "name": (x.get("attributes") or {}).get("name") or "",
            "image": _image(art[0], 320) if art else None}


def _image(artwork, size):
    """The artwork's file nearest `size` pixels wide (at least that, if there is one)."""
    files = sorted(artwork.get("files") or [], key=lambda f: (f.get("meta") or {}).get("width") or 0)
    big = [f for f in files if ((f.get("meta") or {}).get("width") or 0) >= size]
    f = big[0] if big else files[-1] if files else None
    return f["href"] if f else None


# ---------------------------------------------------------------- matching
def query_for(t):
    """Search words for a Plex track: main artist and title, without (feat. ...) and tags."""
    artist = re.split(r"\s*(?:,|;|&|\bfeat\.?|\bft\.?|\bfeaturing\b)\s*", t.get("artist") or t.get("albumArtist") or "",
                      maxsplit=1, flags=re.I)[0]
    title = re.sub(r"\s*[\(\[][^\)\]]*\b(feat|ft|featuring|explicit|clean)\b[^\)\]]*[\)\]]", "", t.get("title") or "", flags=re.I)
    title = re.sub(r"\s+(feat|ft)\.?\s.*$", "", title, flags=re.I)
    return f"{artist} {title}".strip()


def _same_song(a, b):
    """Two Tidal candidates that are the same recording, e.g. on the single and the album."""
    return (a["_title"] == b["_title"] and a["_partist"] == b["_partist"] and a["_qual"] == b["_qual"]
            and abs(a["duration"] - b["duration"]) <= 2000)


def choose(t, cands):
    """Pick the Tidal track for Plex track `t` among `cands` (from Tidal.tracks):
    {"status": "auto"|"review"|"none", "id", "cands": [...]}."""
    if not cands:
        return {"status": "none", "id": None, "cands": []}
    # an Atmos-only edition only when Tidal has nothing else like it: Tidarr can't play or
    # download those (they stay in the list to pick by hand)
    stereo = [c for c in cands if not c.get("atmos")]
    lib = Library([dict(c) for c in (stereo or cands)])
    r = lib.match({"title": t.get("title"), "artist": t.get("artist"), "album": t.get("album"),
                   "duration": t.get("duration")})
    scores = {c["ratingKey"]: c["score"] for c in r["candidates"]}
    best = lib.get(r["ratingKey"]) if r["ratingKey"] else None
    status = {"exact": "auto", "high": "auto"}.get(r["status"], r["status"])
    if status == "review" and best and r["score"] >= 0.9:
        # close scores only because the song is on several releases (single, album, deluxe):
        # not a real doubt
        close = [lib.get(c["ratingKey"]) for c in r["candidates"] if c["score"] >= r["score"] - 0.03]
        if (len(close) > 1 and all(_same_song(best, c) for c in close)
                and abs(best["duration"] - (t.get("duration") or 0)) <= 5000):
            status = "auto"
    if best and not best["explicit"] and "clean" not in (t.get("title") or "").lower():
        # the same recording also comes explicit: Plex's copy is usually the original
        twin = next((c for c in lib.tracks if c["explicit"] and _same_song(best, c) and c["_album"] == best["_album"]), None)
        best = twin or best
    shown = lib.tracks + [c for c in cands if c.get("atmos") and stereo]
    out = [{k: c[k] for k in ("ratingKey", "title", "artist", "album", "duration", "explicit")} | {"score": scores.get(c["ratingKey"])}
           | ({"uploaded": True} if c.get("uploaded") else {})          # (the owner's own upload: YouTube Music)
           | ({"atmos": True} if c.get("atmos") else {})
           for c in sorted(shown, key=lambda c: -(scores.get(c["ratingKey"]) or 0))[:6]]
    for c in out:
        c["id"] = c.pop("ratingKey")
    return {"status": status, "id": best["ratingKey"] if best and status != "none" else None, "cands": out}


def find(td, t):
    """Look a Plex track up on Tidal: artist and title, then the title alone."""
    seen, res = set(), None
    for q in dict.fromkeys([query_for(t), core(t.get("title") or "")]):
        if not q:
            continue
        ids = [x for x in td.search(q) if x not in seen]
        seen.update(ids)
        cands = td.tracks(ids) if ids else []
        r = choose(t, cands)
        if res is None or r["status"] == "auto" or (r["status"] == "review" and res["status"] == "none"):
            if res and res["cands"]:
                known = {c["id"] for c in r["cands"]}
                r["cands"] += [c for c in res["cands"] if c["id"] not in known]
            res = r
        if res["status"] == "auto":
            break
    return res


def fingerprint(t):
    """What a match was made from: a changed title, artist or length means looking again."""
    return [norm(t.get("title")), norm(t.get("artist")), norm(t.get("album")), round((t.get("duration") or 0) / 1000)]


# ---------------------------------------------------------------- order
def _lis(seq):
    import bisect
    tails, idx, prev = [], [], [-1] * len(seq)
    for i, v in enumerate(seq):
        j = bisect.bisect_left(tails, v)
        if j == len(tails):
            tails.append(v)
            idx.append(i)
        else:
            tails[j], idx[j] = v, i
        prev[i] = idx[j - 1] if j else -1
    keep, k = set(), idx[-1] if idx else -1
    while k != -1:
        keep.add(k)
        k = prev[k]
    return keep


def moves(current, desired):
    """Moves that put `current` (items, each track once) into the order of `desired`
    (track ids): [(items, before_itemId or None)], to be done in this order. Items in a
    longest run already in order stay put; the rest go before the next item that has its
    place, working back from the end."""
    pos = {d: n for n, d in enumerate(desired)}
    by_id = {x["id"]: x for x in current}
    keep = {current[i]["id"] for i in _lis([pos[x["id"]] for x in current])}
    out, n = [], len(desired) - 1
    while n >= 0:
        if desired[n] in keep:
            n -= 1
            continue
        end = n
        while n >= 0 and desired[n] not in keep:
            n -= 1
        run = [by_id[d] for d in desired[n + 1:end + 1]]
        before = by_id[desired[end + 1]]["itemId"] if end + 1 < len(desired) else None
        out.append((run, before))
    return out


# ---------------------------------------------------------------- sync
class Backup:
    """Keeps the chosen Plex playlists copied to Tidal (or YouTube Music: `name`, and
    `connect()` gives an object with the same calls, see ytmusic.py). `state_path` is
    tidal.json: the match for each Plex track and each playlist's Tidal copy and last
    result. `connect()` gives a signed-in Tidal (or raises TidalError); `plex()` the
    owner's Plex."""

    def __init__(self, state_path, connect, plex, name="Tidal"):
        self.path, self.connect, self.plex, self.name = state_path, connect, plex, name
        self._lock = threading.Lock()      # the state
        self._run = threading.Lock()       # one sync at a time
        self._wlock = threading.Lock()     # one write of the file at a time, in the order they were made
        self._tl = threading.local()       # .epoch: the Plex server (self._epoch) the sync in this thread is for
        self.progress = None               # {"playlist", "done", "total", "step"} while syncing
        # pid -> (characters, service's name) or None: the shortest name any service keeping that Plex playlist in
        # step takes (musicservices.name_limit, set by Service.sync; None here: only this service's own cut)
        self.name_limit = None
        # (set by musicservices: the Plex to read a playlist as - its owner's, for one shared with them - and whose it is
        # if it's someone else's: direction.plex_of and others, 2026-12-20)
        self.plex_of = self.others = None
        # (2026-11-21: the same hold-back as the other two ways) songs a copy had -> how many it may lose in one sync
        # before it's held back (musicservices, from the person's own Settings; None here: never held), and the
        # copies let through once anyway: pid -> the held note's "sig" as the page showed it (Sync Anyway)
        self.hold_limit, self.let_through = None, {}
        self.state = jsonstore.load(state_path, {})   # (damaged: kept aside, the copy before used, audit 2026-11-20)
        self.state.setdefault("matches", {})
        self.state.setdefault("playlists", {})

    def save(self):
        # (made and written under one lock: a save begun before the state was let go - another Plex server - can't
        # land after the emptied one and put the old links back in the file, second follow-up audit 2026-11-20)
        with self._wlock:
            with self._lock:
                text = jsonstore.dumps(self.state)
            jsonstore.save(self.path, None, text=text)

    def forget_plex(self, why):
        """The copies' links to Plex playlists and songs let go (another Plex server: its playlist numbers are other playlists there, audit 2026-11-20; the old file is kept as <file>.<why>). The copies on the service stay."""
        jsonstore.set_aside(self.path, why)
        with self._lock:
            self._epoch += 1        # (a sync running now is for the old server: it stops, and keeps nothing)
            self.state["matches"], self.state["playlists"] = {}, {}
        jsonstore.reset(self.path, self.save)

    def _stale(self):
        """Whether this thread's lookup or sync belongs to a previous Plex server."""
        e = getattr(self._tl, "epoch", None)
        return e is not None and e != self._epoch

    def _fresh(self):
        """Still the Plex server this sync was asked for? (Before anything is made or changed on the service,
        or kept here.)"""
        if self._stale():
            raise TidalError("The Plex server changed during this sync: sync again")

    @contextmanager
    def on_server(self, epoch):
        previous = getattr(self._tl, "epoch", None)
        self._tl.epoch = epoch
        try:
            self._fresh()
            yield
        finally:
            self._tl.epoch = previous

    _epoch = _run_epoch = 0

    @property
    def running(self):
        return self._run.locked()

    # ---- matches
    def match_for(self, td, t, force=False):
        """The cached match for a Plex track, looked up on Tidal if new or changed."""
        epoch = self._epoch
        self._fresh()
        m = self.state["matches"].get(t["ratingKey"])
        fp = fingerprint(t)
        if m and not force and m.get("fp") == fp and (
                m["status"] != "none" or time.time() - m.get("at", 0) < RETRY_NONE):
            return m
        if m and m["status"] in ("manual", "skip") and m.get("fp") == fp and not force:
            return m
        r = find(td, t) or {"status": "none", "cands": []}   # (a song with no title or artist: nothing to look for)
        m = {**r, "fp": fp, "at": time.time(),
             "plex": {k: t.get(k) for k in ("title", "artist", "album", "duration")}}
        with self._lock:
            # (looked up for a server that's gone since: not kept under that song number, which is another song's
            # on the new one, third follow-up audit 2026-11-21)
            if self._stale() or epoch != self._epoch:
                raise TidalError("The Plex server changed during this sync: sync again")
            self.state["matches"][t["ratingKey"]] = m
        return m

    def choose(self, rating_key, tidal_id, track=None):
        """The owner's own choice for a track: a Tidal id (and that track, to show), or None
        to leave it off Tidal."""
        with self._lock:
            m = self.state["matches"].get(rating_key)
            if not m:
                raise TidalError(f"That track hasn't been looked up on {self.name} yet", 404)
            if m.get("id") and m["id"] != tidal_id:
                # (what it was before, for the hold: a song swapped for another of the same Plex song - one greyed out
                # for the owner's own upload - isn't a song taken off the copy, 18 Dec 2026)
                m["was"] = [x for x in m.get("was") or [] if x != m["id"]][-4:] + [m["id"]]
            m.update(status="manual" if tidal_id else "skip", id=tidal_id, at=time.time())
            if track and not any(c["id"] == tidal_id for c in m.get("cands") or []):
                m["pick"] = {k: track.get(k) for k in ("title", "artist", "album", "duration", "explicit")}
                if track.get("uploaded"):
                    m["pick"]["uploaded"] = True
        self.save()

    def its_swaps(self, items, desired):
        """Ids a playlist's copy may hold that are only being swapped for the owner's own upload of the same Plex song
        (18 Dec 2026: Upload Missing pointed 21 greyed-out songs at the owner's uploads, and the hold stopped the sync
        as if 21 songs were being taken off). For each Plex song now chosen as an upload that's going in: what it was
        before (`was`, kept by choose), or for a choice made before that was kept, the first candidate that isn't an
        upload (what it was matched to). An id two songs could claim isn't counted: the hold looks at it as before."""
        want, claims = set(desired), {}
        for t in items:
            m = self.state["matches"].get(t["ratingKey"]) or {}
            if m.get("status") != "manual" or not (m.get("pick") or {}).get("uploaded") or m.get("id") not in want:
                continue
            old = list(m.get("was") or []) or [next((c["id"] for c in m.get("cands") or [] if not c.get("uploaded")), None)]
            for x in dict.fromkeys(old):
                if x and x not in want:
                    claims[x] = claims.get(x, 0) + 1
        return {x for x, n in claims.items() if n == 1}

    def accept_all(self, rating_keys):
        n = 0
        with self._lock:
            for rk in rating_keys:
                m = self.state["matches"].get(rk)
                if m and m["status"] == "review" and m.get("id"):
                    m["status"], n = "manual", n + 1
        self.save()
        return n

    # ---- sync
    def sync(self, pids, epoch=None):
        """Sync these Plex playlists (ids), one after another. Errors are kept per playlist. `epoch`: the Plex
        server they were chosen on (self._epoch then): another since, and nothing is done."""
        if not self._run.acquire(blocking=False):
            raise TidalError(f"A {self.name} sync is already running", 409)
        try:
            # (taken before signing in to the service, which can take a while: the ids are the old server's if it
            # changes meanwhile)
            epoch = self._run_epoch = self._tl.epoch = self._epoch if epoch is None else epoch
            td = self.connect()
            for n, pid in enumerate(pids):
                if self._stale():           # (another Plex server now, follow-up audit 2026-11-20: said, not passed off as done)
                    raise TidalError("The Plex server changed: nothing more was synced. Choose the playlists again")
                self.progress = {"index": n, "count": len(pids), "playlist": pid, "done": 0, "total": 0, "step": "Reading"}
                try:
                    res = self.sync_one(td, pid)
                    res["error"], res["held"], res["plexGone"], res["svcGone"] = None, None, None, None
                except Exception as e:  # kept for Settings; the next playlist still goes
                    res = {"error": str(e), "held": getattr(e, "held", None), "plexGone": getattr(e, "plex_gone", None),
                           "svcGone": getattr(e, "svc_gone", None)}
                    if isinstance(e, TidalError) and e.status == 401:
                        self._keep(pid, res)
                        raise
                self._keep(pid, res)
        finally:
            self.progress = None
            try:
                # (a sync for a server that's gone keeps nothing itself - _keep, match_for - so there's nothing of
                # its to clear here: clearing took the new server's own choices with it, third follow-up audit)
                self.save()
            finally:                         # (2026-11-20: even if that couldn't be written, or no sync ran again until a restart)
                self._tl.epoch = None
                self._run.release()

    def _keep(self, pid, res):
        with self._lock:
            if self._stale():
                return      # (the old server's playlist: its link isn't kept under that number)
            p = self.state["playlists"].setdefault(pid, {})
            p.update({k: v for k, v in res.items() if k != "tidalId" or v})
            p["at"] = time.time()

    def checked(self, pid, ids, error=None):
        """What the Tidal copy held when read just now (not a sync: its time stays)."""
        with self._lock:
            self._fresh()
            p = self.state["playlists"].setdefault(pid, {})
            p.update(ids=ids, checked=time.time())
            if error:
                p["error"] = error
        self.save()

    def put(self, td, tp, desired, made=False, keep=(), had=0, hold=None, swapped=None, seen=None, swaps=()):
        """Make the service playlist `tp` hold `desired` (song ids) exactly, in that order: the
        fewest removes, adds and moves, then read back - a TidalError if it didn't come out right.
        `swaps`: ids on the copy that are only being swapped for another of the same Plex song (its_swaps): taken off
        as any other, but not counted by the hold - nothing is lost.
        `keep`: ids kept even though the service won't play them (Both Ways: a song on the
        service's side only is never taken off it). Returns (ids it holds, ids added, entries
        removed, ids the service wouldn't add). `swapped` (a dict, if given) is filled with {id asked for: id
        that went in instead}, from a service that puts a song in as another of its ids (YouTube Music).
        `seen` (Both Ways, 30 Nov 2026): the ids the sync read on the playlist when it worked out `desired`, each
        as often as it was there. Only those can be taken off: an entry that wasn't there then - a song added on
        the service since, or one a short read missed - is nobody's decision to remove, so it's left where it is
        (not counted in the read-back, nor in what's returned) and the next sync takes it as added there. It was
        "everything not in `desired` goes": a song added in the seconds between the read and this was deleted
        for good, having never reached Plex."""
        # (one just made is empty, so it isn't read: YouTube Music answers a read of a brand-new
        # empty playlist with an empty page, which reads as being signed out - 15 November 2026)
        have = [] if made else td.items(tp)
        if not made and not have and had:
            # (it held `had` songs at the last sync, and reads as none now: a fault on the service, never
            # "all gone" - adding every song again made a second copy of each, audit 2026-11-20)
            e = TidalError(f"{self.name} gave no songs for its copy, which held {had} at the last sync: it's left "
                           "as it is. If it's still empty at the next sync, it's filled again")
            e.empty = True
            raise e
        want, kept, drop, keep = set(desired), set(), [], set(keep)
        left = None if seen is None else collections.Counter(seen)      # (what the sync saw, not yet met here)
        spare = collections.Counter()                                   # (ids of the entries left alone)
        for x in have:
            if (x["type"] == "tracks" or x["id"] in keep) and x["id"] in want and x["id"] not in kept:
                kept.add(x["id"])
            elif left is not None and left[x["id"]] <= 0:
                spare[x["id"]] += 1
                continue
            else:
                drop.append(x)
            if left is not None:
                left[x["id"]] -= 1

        def mine(have):
            """The playlist without the entries left alone: what's checked and put in order."""
            if not spare:
                return have
            over, met, out = collections.Counter(spare), set(), []
            for x in have:
                if x["id"] in wanted and x["id"] not in met:
                    met.add(x["id"])
                elif over[x["id"]] > 0:
                    over[x["id"]] -= 1
                    continue
                out.append(x)
            return out
        wanted = want
        if hold and have:
            # (2026-11-21: a copy about to lose that many songs at once - not a second copy of one it keeps - is held
            # back until Sync Anyway, as the other two ways are: Plex answering with too few songs would empty it)
            limit, forced = hold
            gone = sorted({x["id"] for x in drop if x["id"] not in want and x["id"] not in swaps})
            sig = hashlib.sha256(json.dumps([[x["id"] for x in have], gone]).encode()).hexdigest()[:32]
            if gone and (len(gone) >= limit(len(have)) or not desired) and forced != sig:
                e = TidalError(f"Held back: this sync would take {len(gone)} of the {len(have)} songs off the {self.name} "
                               f"copy. Check the playlist in Plex, then press Sync Anyway if that's right")
                e.held = {"lose": len(gone), "of": len(have), "limit": limit(len(have)), "sig": sig}
                raise e
        if drop:
            self._fresh()
            td.remove(tp, drop)
        missing = [d for d in desired if d not in kept]
        self._fresh()
        subs = {}
        # (YouTube Music can put a song in as another video of it: that song went in, under that id - taken as
        # not added, and the other video as one too many, every night, 22 Nov 2026)
        unavailable = (set(td.add(tp, missing, swapped=subs) if getattr(td, "SWAPS", False) else td.add(tp, missing))
                       if missing else set())
        want_order = [subs.get(d, d) for d in desired if d not in unavailable]
        wanted = set(want_order)
        if swapped is not None:
            swapped.update(subs)
        have = mine(td.items(tp) if drop or missing else have)
        if [x["id"] for x in have] != want_order and set(x["id"] for x in have) == set(want_order):
            if self.progress is not None:
                self.progress["step"] = f"Putting the {self.name} playlist in order"
            for run, before in moves(have, want_order):
                self._fresh()
                td.move(tp, run, before)
            have = mine(td.items(tp))
            if [x["id"] for x in have] != want_order:
                # Tidal placed a group of moved songs differently: move them one at a time
                for run, before in moves(have, want_order):
                    for x in run:
                        self._fresh()
                        td.move(tp, [x], before)
                have = mine(td.items(tp))
        got = [x["id"] for x in have]
        if got != want_order and (drop or missing):
            # (YouTube Music can answer with the playlist as it was a moment ago, right after a change: read once
            # more after a pause before calling it wrong, 21 Nov 2026)
            time.sleep(self.READBACK_PAUSE)
            have = mine(td.items(tp))
            got = [x["id"] for x in have]
        if got != want_order:
            raise TidalError(self._wrong(have, want_order))
        return got, missing, drop, unavailable

    READBACK_PAUSE = 5      # (seconds: see put)

    def _wrong(self, have, want_order):
        """What's wrong with a copy that didn't read back as `want_order`: which songs are on it too often, or
        missing (only the count was said before, so nobody could tell which song to look at - 21 Nov 2026)."""
        left, extra = collections.Counter(want_order), []
        for x in have:
            if left[x["id"]] > 0:
                left[x["id"]] -= 1
            else:
                extra.append(x)
        short = list(left.elements())
        msg = f"The {self.name} copy didn't come out right ({len(have)} songs, expected {len(want_order)}"
        if not extra and not short:
            return msg + ", in a different order)"
        plex = {m.get("id"): m.get("plex") or {} for m in self.state["matches"].values() if m.get("id")}
        named = [{"id": i, "name": " – ".join(x for x in (plex.get(i, {}).get("title"), plex.get(i, {}).get("artist")) if x)}
                 for i in short]
        return (msg + ")" + (f". On it but not wanted there: {names(extra)}" if extra else "")
                + (f". Wanted but not on it: {names(named)}" if short else ""))

    def _swapped(self, items, swapped):
        """Songs the service put in as another of its ids ({asked: went in}): their matches go to the id that went
        in, so the next sync keeps it rather than taking it off and asking for the old one again (22 Nov 2026)."""
        if not swapped:
            return
        rks = {t["ratingKey"] for t in items}
        with self._lock:
            if self._stale():
                return
            for rk, m in self.state["matches"].items():
                if rk in rks and m.get("id") in swapped and m["status"] in ("auto", "manual"):
                    print(f"{self.name}: “{(m.get('plex') or {}).get('title') or rk}” went in as {swapped[m['id']]} "
                          f"instead of {m['id']}: kept as that", flush=True)
                    m["swappedFrom"], m["id"] = m["id"], swapped[m["id"]]
        self.save()

    def sync_one(self, td, pid):
        self._fresh()
        px = self.plex_of(pid) if self.plex_of else self.plex()
        try:
            pl = px.playlist(pid)
        except (KeyError, IndexError):
            # (audit 18 Dec: Plex answered, with no playlist in the answer. A deleted one is a 404 (plex.py _req);
            # this isn't known to be that, so it's "couldn't read" this time, and the sync is left as it is)
            raise TidalError("Plex answered without the playlist in its answer: left as it is till the next sync") from None
        except Exception as e:
            if getattr(e, "status", None) != 404:
                raise                   # (Plex not answering isn't the playlist deleted)
            # (deleted in Plex: said plainly, and the copy left as it is. It was "GET /playlists/... -> HTTP 404" every
            # night, and the playlist was off the list, so it couldn't be switched off - 2026-11-22. Its row comes
            # back on the list, deleted in Plex, to stop or to bring back into Plex: Service.plex_gone.)
            was = (self.state["playlists"].get(pid) or {}).get("title")
            err = TidalError(f"The Plex playlist{f' “{was}”' if was else ''} has been deleted: its {self.name} copy is left as "
                             f"it is, and it isn't synced any more")
            err.plex_gone = time.time()
            raise err from None
        items = px.playlist_items(pid)
        cap = self.name_limit(pid) if self.name_limit else None
        if cap and len(pl["title"]) > cap[0]:
            # (longer than a service keeping it in step takes: cut in Plex as well, so the name is the same
            # everywhere and isn't sent again at every sync - the lowest limit wins, 2026-11-21)
            short = fit_name(pl["title"], cap[0])
            self._fresh()
            if self.others and self.others(pid):
                pass                    # (someone else's: only the copy's name is cut, theirs is never touched)
            else:
                px.rename_playlist(pid, short)
                print(f"{self.name}: shortened the Plex playlist “{short}…” to {cap[0]} characters, the most "
                      f"{cap[1]} takes", flush=True)
            pl = {**pl, "title": short}
        prev = self.state["playlists"].get(pid) or {}
        if not items and prev.get("tidalId") and (prev.get("tracks") or 0) > 0:
            # (a Plex playlist that had songs at the last sync and reads as empty: not mirrored as an empty copy,
            # the only copy off Plex, audit 2026-11-20. Emptied on purpose? Stop copying it, or add a song.)
            raise TidalError(f"Plex gave no songs for “{pl['title']}”, which had {prev['tracks']} at the last sync: "
                             f"its {self.name} copy is left as it is")
        self.progress.update(title=pl["title"], total=len(items), step=f"Finding songs on {self.name}")
        desired, seen, counts = [], set(), {"matched": 0, "review": 0, "none": 0, "skip": 0}
        for n, t in enumerate(items):
            m = self.match_for(td, t)
            if n % 25 == 24:
                self.save()                     # a long first run keeps what it found
            self.progress["done"] = n + 1
            ok = m["status"] in ("auto", "manual") and m.get("id")
            counts["matched" if ok else m["status"]] += 1
            if ok and m["id"] not in seen:      # Tidal gets each song once
                seen.add(m["id"])
                desired.append(m["id"])
        self.save()

        self.progress["step"] = f"Updating the {self.name} playlist"
        self._fresh()
        tp = (self.state["playlists"].get(pid) or {}).get("tidalId")
        cur = td.playlist(tp) if tp else None
        desc = description(pl.get("summary"))
        made = cur is None
        if made and tp:
            # (2026-12-18, the owner's ask: deleted on one side only, it isn't synced any more. Its copy here was made
            # again until then)
            err = TidalError(f"The {self.name} copy of “{pl['title']}” has been deleted: the Plex playlist is left as it is, "
                             f"and it isn't synced any more")
            err.svc_gone = time.time()
            raise err
        if made:
            self._fresh()
            tp = td.create_playlist(pl["title"], desc)
            self._keep(pid, {"tidalId": tp, "title": pl["title"]})
            self.save()                         # never lose track of a playlist made on Tidal
        elif cur["name"] != pl["title"][:cap[0] if cap else 250] or cur["description"] != desc:
            self._fresh()                       # (the server may have changed while the service was being read)
            td.update_playlist(tp, pl["title"], desc)  # renamed, or a new description, in Plex

        self._fresh()
        # (a copy that reads as empty when it held songs: once, it's a fault on the service and nothing is done.
        # Still empty at the next sync, it's taken as emptied there, and filled again - it was refused for good,
        # so a copy really emptied on the service could never be put right by syncing, deep review 2026-11-21)
        swapped = {}
        try:
            got, missing, drop, unavailable = self.put(td, tp, desired, made,
                                                       had=0 if prev.get("emptySeen") else len(prev.get("ids") or []),
                                                       hold=(self.hold_limit, self.let_through.pop(pid, None)) if self.hold_limit else None,
                                                       swaps=self.its_swaps(items, desired),
                                                       swapped=swapped)
        except TidalError as e:
            if getattr(e, "empty", False):
                self._keep(pid, {"emptySeen": time.time()})
            raise
        finally:
            self._swapped(items, swapped)
        after, greyed, off = getattr(self, "after_put", None), set(), []
        if after:                               # (YouTube Music: its greyed-out entries looked at - musicservices)
            try:
                greyed = set(after(td, tp, pl["title"], off) or [])
            except Exception as e:  # noqa: BLE001 (said; the sync itself went through)
                print(f"{self.name}: couldn't check “{pl['title']}” for songs it won't play: {type(e).__name__}: {e}", flush=True)
            if off:
                # (audit 18 Dec: taken off to be put back, and they didn't go back in: not kept as on the copy. The
                # next sync puts them in again)
                got = [i for i in got if i not in off]
        return {"tidalId": tp, "title": pl["title"], "tracks": len(items), "onTidal": len(got), "emptySeen": None,
                "rks": [t["ratingKey"] for t in items],        # (its songs: the counts are kept live from them)
                "added": len(missing) - len(unavailable), "removed": len(drop),
                # (and the ones in it that it greys out: won't play here, so Upload Missing offers them - 18 Dec 2026)
                "unavailable": sorted(set(unavailable) | greyed), "ids": got, "checked": time.time(), **counts}
