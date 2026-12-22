"""Spotify: the third service playlists are copied to, brought back from and synced both ways with
(2026-11-15), alongside Tidal and YouTube Music. Everything above the calls themselves is shared:
tidal.Backup (copies of Plex playlists), downsync.py (back to Plex), twoway.py (Both Ways), with
the same strict matching (tidal.find: search, then matcher.Library scores the candidates).

Sign-in is Spotify's authorization code flow with PKCE (no client secret): the owner registers an
app at developer.spotify.com, pastes its client ID into StormAmp, and signs in with Spotify; the
tokens are kept DPAPI-encrypted, as Tidal's are (musicservices.SpotifyService).

Spotify's rules for an app like this one (Development Mode, from February 2026; read 15 November
2026, and NOT tried against the real Spotify - the owner hasn't Premium):
  - the app's owner must have Spotify Premium, and the app stops working while they haven't;
  - at most 5 people may use it, each added by email in the app's dashboard (User Management);
  - a playlist's songs can only be read if the person owns it or collaborates on it, so only
    those are offered (my_playlists);
  - the playlist calls are /playlists/{id}/items (no longer /tracks), and a playlist's songs come
    as "items" with each one's "item" (no longer "tracks"/"track"): both spellings are read here;
  - looking up many songs at once (GET /tracks?ids=) isn't allowed: one at a time, and the songs
    a search found are kept so they needn't be asked for again;
  - a search gives at most 10 songs;
  - the redirect URI must be https, or http://127.0.0.1 (never "localhost") on the machine itself.
"""
import html
import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import tidal
from tidal import TidalError as SpotifyError     # (one kind of error for every service: the syncs catch it)

AUTH_URL = "https://accounts.spotify.com/authorize"
TOKEN_URL = "https://accounts.spotify.com/api/token"
API = "https://api.spotify.com/v1"
SCOPES = "playlist-read-private playlist-read-collaborative playlist-modify-private playlist-modify-public user-read-private"
ID = re.compile(r"[0-9A-Za-z]{22}")             # a Spotify track (or playlist) id
LISTS_FOR = 60                                  # s my_playlists() is reused within one client (playlist() checks it)


def authorize_url(client_id, redirect, challenge, state):
    return AUTH_URL + "?" + urllib.parse.urlencode({
        "response_type": "code", "client_id": client_id, "redirect_uri": redirect, "scope": SCOPES,
        "code_challenge_method": "S256", "code_challenge": challenge, "state": state})


def _error_text(e):
    try:
        body = json.loads(e.read() or b"{}")
    except ValueError:
        return f"HTTP {e.code}"
    if not isinstance(body, dict):
        return f"HTTP {e.code}"
    err = body.get("error")
    if isinstance(err, dict):                   # the Web API's: {"error": {"status", "message"}}
        return f"HTTP {e.code}: {err.get('message') or ''}".rstrip(": ")
    return f"HTTP {e.code}: {body.get('error_description') or err or ''}".rstrip(": ")   # (the sign-in's)


def _token_request(fields):
    req = urllib.request.Request(TOKEN_URL, data=urllib.parse.urlencode(fields).encode(), method="POST",
                                 headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            t = json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise SpotifyError(f"Spotify sign-in: {_error_text(e)}", e.code) from None
    except (urllib.error.URLError, OSError) as e:
        raise SpotifyError(f"Spotify sign-in: {getattr(e, 'reason', e)}") from None
    return {"access": t["access_token"], "refresh": t.get("refresh_token"),
            "expires": time.time() + int(t.get("expires_in") or 3600) - 120}


def exchange(client_id, code, redirect, verifier):
    """Tokens for the code Spotify sent back after sign-in."""
    return _token_request({"grant_type": "authorization_code", "client_id": client_id, "code": code,
                           "redirect_uri": redirect, "code_verifier": verifier})


def _track(t):
    """A Spotify track object shaped like the library's tracks (for matcher.Library)."""
    artists = [a.get("name") or "" for a in t.get("artists") or []]
    album = t.get("album") or {}
    album_artists = [a.get("name") or "" for a in album.get("artists") or []]
    return {"ratingKey": t["id"], "title": t.get("name") or "", "artist": ", ".join(a for a in artists if a),
            "albumArtist": (album_artists or artists or [""])[0], "album": album.get("name") or "",
            "albumType": album.get("album_type"), "albumId": album.get("id"),
            "artistId": ((t.get("artists") or [{}])[0]).get("id"),
            "duration": int(t.get("duration_ms") or 0), "explicit": bool(t.get("explicit")),
            "isrc": ((t.get("external_ids") or {}).get("isrc")), "atmos": False, "hasAtmos": False, "file": ""}


def _entry(x):
    """A playlist entry's song: (kind, id, uri, track object or None). Kind "tracks" is a song
    StormAmp can match; "episodes" (podcasts) and "local" (the person's own files, which have no
    Spotify id: their uri stands in) are kept where they are and never matched."""
    t = x.get("item") if "item" in x else x.get("track")       # (February 2026: "track" became "item")
    if not t:
        return None                             # (gone from Spotify altogether: nothing to point at)
    uri = t.get("uri") or ""
    if x.get("is_local") or t.get("is_local") or uri.startswith("spotify:local:"):
        return "local", uri, uri, t
    if t.get("type") == "episode" or uri.startswith("spotify:episode:"):
        return "episodes", t.get("id") or uri, uri, t
    if not t.get("id"):
        return None
    return "tracks", t["id"], uri or f"spotify:track:{t['id']}", t


# (renewing a sign-in, one at a time across every client: two syncs renewing with the same refresh
# token could leave one with a token Spotify has replaced - 2026-11-15 audit)
_RENEWING = threading.Lock()


class Spotify:
    """Someone's signed-in Spotify, with the calls tidal.Backup, downsync and twoway make (the same
    as tidal.Tidal's). `tokens` is {"access", "refresh", "expires"}; `on_tokens(tokens)` is called
    whenever they're renewed, to save them; `reload()`, if given, reads them as saved now (another
    client may have renewed them since)."""

    def __init__(self, client_id, tokens, on_tokens, country="US", reload=None):
        self.client_id, self.tokens, self.on_tokens, self.country = client_id, dict(tokens), on_tokens, country
        self.reload = reload
        self._lock = threading.Lock()
        self._seen = {}                         # track id -> track (from searches and reads: not asked for twice)
        self._withdrawn = {}                    # playlist id -> its entries Spotify withdrew, when last read
        self._me = None
        self._lists = None                      # (at, [playlists]) for playlist()

    def _access(self, force=False):
        with self._lock, _RENEWING:
            if force or time.time() >= self.tokens.get("expires", 0):
                saved = None
                if self.reload:
                    try:
                        saved = self.reload()
                    except Exception:  # noqa: BLE001 (not read: renewed as before)
                        saved = None
                if saved and saved.get("refresh") and saved.get("access") != self.tokens.get("access"):
                    self.tokens = dict(saved)   # (renewed by another client meanwhile: those)
                    if time.time() < self.tokens.get("expires", 0):
                        return self.tokens["access"]
                if not self.tokens.get("refresh"):
                    raise SpotifyError("Signed out of Spotify: sign in again", 401)
                try:
                    t = _token_request({"grant_type": "refresh_token", "refresh_token": self.tokens["refresh"],
                                        "client_id": self.client_id})
                except SpotifyError as e:
                    if e.status in (400, 401):
                        raise SpotifyError("Spotify ended the sign-in: sign in again", 401) from None
                    raise
                t["refresh"] = t["refresh"] or self.tokens["refresh"]  # (Spotify usually hands out a new one: kept)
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
                "Authorization": "Bearer " + self._access(), "Accept": "application/json",
                **({"Content-Type": "application/json"} if data is not None else {})})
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
                    if e.code == 429 and wait and wait.isdigit() and int(wait) > 120:
                        # (the day's quota used up: Spotify says when to come back, often hours away)
                        raise SpotifyError(f"Spotify is limiting requests: try again in about {round(int(wait) / 60)} minutes", 429) from None
                    time.sleep(min(int(wait) if (wait or "").isdigit() else 2 ** attempt, 60))
                    continue
                text = _error_text(e)
                if e.code == 403 and method == "GET" and path in ("/me", "/me/playlists"):
                    # (Development Mode: anyone not added to the app's users, or the app's owner without Premium)
                    text += (" - Spotify only lets people added to the StormAmp app's users in (its owner's Spotify "
                             "developer dashboard, User Management), and only while its owner has Premium")
                raise SpotifyError(f"{method} {path.split('?')[0]}: {text}", e.code) from None
            except (urllib.error.URLError, OSError) as e:
                if attempt < 2 and not (once and tidal._sent(e)):
                    time.sleep(2)
                    continue
                raise SpotifyError(f"Spotify: {getattr(e, 'reason', e)}") from None
        raise SpotifyError("Spotify is limiting requests: try again later", 429)

    def paged(self, path, params=None):
        """Every page of a list: each page's "items"."""
        doc = self.req("GET", path, params)
        while True:
            yield doc.get("items") or []
            nxt = doc.get("next")
            if not nxt:
                return
            if not nxt.startswith(API + "/"):
                raise SpotifyError(f"Spotify gave an unexpected next page: {nxt[:80]}")
            doc = self.req("GET", nxt)

    # ---- account
    def me(self):
        if self._me is None:
            d = self.req("GET", "/me")
            self._me = {"id": d["id"], "name": d.get("display_name") or d["id"], "country": d.get("country") or "US"}
        return self._me

    # ---- catalogue
    def search(self, query, limit=10):
        """Spotify track ids for a search, best first (Spotify gives at most 10). Only songs that
        play in the person's country (market=from_token)."""
        doc = self.req("GET", "/search", {"q": query[:250], "type": "track", "limit": min(limit, 10), "market": "from_token"})
        ids = []
        for t in ((doc.get("tracks") or {}).get("items")) or []:
            if t and t.get("id") and t.get("is_playable", True) is not False:
                self._seen[t["id"]] = _track(t)
                ids.append(t["id"])
        return list(dict.fromkeys(ids))[:limit]

    def tracks(self, ids):
        """Spotify tracks by id, shaped like the library's tracks; ones Spotify hasn't (or a
        malformed id) are left out. One at a time (Spotify doesn't let this app ask for many
        at once), so the ones already seen aren't asked for again."""
        out = []
        for i in ids:
            if i not in self._seen:
                if not ID.fullmatch(str(i)):
                    continue
                try:
                    self._seen[i] = _track(self.req("GET", f"/tracks/{i}"))
                except SpotifyError as e:
                    if e.status in (400, 404):
                        continue
                    raise
            out.append(self._seen[i])
        return out

    # ---- playlists
    def my_playlists(self):
        """The person's own Spotify playlists, and ones they collaborate on (the only ones whose
        songs Spotify lets this app read): [{"id", "name", "description", "count", "modified",
        "image"}]. "modified" is Spotify's snapshot id, which changes with every change."""
        me, out = self.me()["id"], []
        # (audit 4 Dec: was the whole list read? Each page says how many playlists there are, and every entry got is
        # counted, theirs or not: playlist() only takes "not among them" as deleted when the two agree)
        got, total = 0, None
        doc = self.req("GET", "/me/playlists", {"limit": 50})
        pages = []
        while True:
            items = doc.get("items") or []
            got += len(items)
            pages.append(items)
            if isinstance(doc.get("total"), int) and not isinstance(doc.get("total"), bool):
                total = doc["total"]
            nxt = doc.get("next")
            if not nxt:
                break
            if not nxt.startswith(API + "/"):
                raise SpotifyError(f"Spotify gave an unexpected next page: {nxt[:80]}")
            doc = self.req("GET", nxt)
        for items in pages:
            for p in items:
                if not p or not p.get("id"):
                    continue
                if (p.get("owner") or {}).get("id") != me and not p.get("collaborative"):
                    continue                    # (someone else's, followed: Spotify won't show its songs)
                n = (p.get("items") or p.get("tracks") or {}).get("total") or 0
                imgs = p.get("images") or []
                out.append({"id": p["id"], "name": p.get("name") or "", "description": html.unescape(p.get("description") or ""),
                            "count": n, "modified": p.get("snapshot_id"), "image": imgs[0].get("url") if imgs else None})
        self._lists = (time.time(), out, total is not None and got == total, got, total)
        return out

    def _mine(self):
        if self._lists is None or time.time() - self._lists[0] > LISTS_FOR:
            self.my_playlists()
        return {p["id"] for p in self._lists[1]}

    def playlist(self, pid):
        """{"id", "name", "description"}, or None if it's gone. Deleting a playlist on Spotify only
        unfollows it (it can still be read), so one that isn't among theirs any more is gone.
        (audit 4 Dec: but only when the list of theirs was read whole - as many entries as Spotify says there are.
        A list that came back short, with no error, made a copy that was still there read as deleted, and the
        sync made a second playlist of the same name. Short, or with no number to go by, it isn't known: an
        error, so that playlist's sync is left for this time and nothing is made.)"""
        try:
            d = self.req("GET", f"/playlists/{pid}", {"fields": "id,name,description"})
        except SpotifyError as e:
            if e.status == 404:
                return None
            raise
        if pid not in self._mine():
            self._lists = None                  # (looked at again, fresh: it may be new since)
            if pid not in self._mine():
                _, _, whole, got, total = self._lists
                if not whole:
                    said = f"{got} of the {total} it says you have" if total is not None else f"{got}, without saying how many there are"
                    print(f"Spotify: a playlist ({pid}) wasn't among those listed, but the list wasn't read whole "
                          f"({said}): not taken as deleted, left as it is until the next sync", flush=True)
                    raise SpotifyError(f"Spotify's list of your playlists wasn't read in full ({said}), so it can't "
                                       "be told whether this one is still there: it's left as it is, and looked at "
                                       "again at the next sync", 503)
                return None
        return {"id": d["id"], "name": d.get("name") or "", "description": html.unescape(d.get("description") or "")}

    def create_playlist(self, name, desc):
        # (sent once, and looked for after an answer that never came: tidal.create_once)
        try:
            return tidal.create_once(self, name[:100], lambda: self.req("POST", "/me/playlists", body={
                "name": name[:100], "description": desc[:300], "public": False}, once=True)["id"])
        finally:
            self._lists = None

    def delete_playlist(self, pid):
        """(2026-12-18) One of their playlists deleted on Spotify: Spotify has no delete, its owner unfollowing
        it is how it's deleted (it goes from their library; anyone with its link can still read it). Sent once."""
        # (18 Dec 2026, the first real try: the old unfollow, DELETE /playlists/{id}/followers, answered 403 - Spotify's
        # February 2026 Web API changes removed it for "DELETE /me/library" with the playlist's URI, needing the
        # playlist-modify-public scope StormAmp already asks for. That first; the old one only if this app isn't
        # given the new one yet - 404/405, never sent twice otherwise.)
        try:
            try:
                self.req("DELETE", "/me/library", params={"uris": f"spotify:playlist:{pid}"}, once=True)
            except SpotifyError as e:
                if e.status not in (404, 405):
                    raise
                self.req("DELETE", f"/playlists/{pid}/followers", once=True)
        finally:
            self._lists = None

    def update_playlist(self, pid, name, desc):
        self.req("PUT", f"/playlists/{pid}", body={"name": name[:100], "description": desc[:300]})

    def _entries(self, pid):
        """Every entry of a playlist, or an error (30 Nov 2026): each page says how many the playlist holds, and
        a read that ends with another number than that wasn't read in full (or the playlist changed while it was
        being read). Both Ways took the songs a short read missed as taken out there, and took them out of Plex."""
        out, n, total = [], 0, None
        doc = self.req("GET", f"/playlists/{pid}/items", {"limit": 50})
        while True:
            items = doc.get("items") or []
            n += len(items)
            out += [_entry(x) for x in items if x]
            if isinstance(doc.get("total"), int):
                total = doc["total"]
            nxt = doc.get("next")
            if not nxt:
                break
            if not nxt.startswith(API + "/"):
                raise SpotifyError(f"Spotify gave an unexpected next page: {nxt[:80]}")
            doc = self.req("GET", nxt)
        if total is not None and n != total:
            raise SpotifyError(f"Spotify gave {n} of this playlist's {total} songs: it's left as it is, and read "
                               "again at the next sync")
        return out

    def playlist_tracks(self, pid):
        """A playlist's songs in order, shaped like tracks(); ones that aren't Spotify songs it
        can match (gone, podcasts, the person's own files) come back as {"ratingKey",
        "unavailable": True}."""
        out, gone = [], 0
        for e in self._entries(pid):
            if e is None:
                gone += 1
                continue                        # (gone from Spotify: items() leaves it out too)
            kind, i, uri, t = e
            if kind == "tracks":
                self._seen[i] = _track(t)
                out.append(self._seen[i])
            else:
                out.append({"ratingKey": i, "title": t.get("name") or "", "artist": ", ".join(
                    a.get("name") or "" for a in t.get("artists") or []), "album": (t.get("album") or {}).get("name") or "",
                    "duration": int(t.get("duration_ms") or 0), "unavailable": True})
        self._withdrawn[pid] = gone
        return out

    def withdrawn(self, pid):
        """How many of a playlist's entries, when playlist_tracks last read it, were songs Spotify
        has withdrawn: listed with no song, so not which ones. Both Ways uses it so a song Spotify
        took away isn't read as one the person removed (audit 2026-11-17)."""
        return self._withdrawn.get(pid, 0)

    def items(self, pid):
        """[{"type", "id", "itemId", "uri"}] in playlist order. Spotify's entries have no ids of
        their own, so itemId is the song's id and which time it's in the playlist ("<id>#0")."""
        out, n = [], {}
        for e in self._entries(pid):
            if e is None:
                continue
            kind, i, uri, _ = e
            k = n[i] = n.get(i, -1) + 1
            out.append({"type": kind, "id": i, "itemId": f"{i}#{k}", "uri": uri})
        return out

    def add(self, pid, ids):
        """Add tracks at the end, in order. Returns the ids Spotify skipped (none: it takes any
        song; one it won't play is still added, and stays in the playlist greyed out)."""
        for i in range(0, len(ids), 100):
            self.req("POST", f"/playlists/{pid}/items", body={"uris": [f"spotify:track:{x}" for x in ids[i:i + 100]]}, once=True)
        return []

    def remove(self, pid, items):
        """Remove these entries. Spotify removes a song by its uri, every time it's in the playlist,
        so when one of its other entries is staying, it's added back (at the end: the sync puts the
        order right afterwards)."""
        if not items:
            return
        have = self.items(pid)
        going = {x["itemId"] for x in items}
        uris = list(dict.fromkeys(x["uri"] for x in have if x["itemId"] in going))
        back = [x for x in have if x["uri"] in set(uris) and x["itemId"] not in going]
        for i in range(0, len(uris), 100):
            self.req("DELETE", f"/playlists/{pid}/items", body={"items": [{"uri": u} for u in uris[i:i + 100]]})
        if back:
            # (taken out with the others: put back, with one more try after a pause - and if even that
            # fails, said, so the sync knows songs may be missing: twoway.TwoWay puts them back next time)
            # (each call sent once, as add()'s are: one whose answer was only lost may have gone in, and sent
            # again the songs would be in twice. So before the second try the playlist is read, and only the
            # ones that aren't back yet are sent - review 2026-11-27)
            def put(uris):
                for i in range(0, len(uris), 100):
                    self.req("POST", f"/playlists/{pid}/items", body={"uris": uris[i:i + 100]}, once=True)
            want = [x["uri"] for x in back]
            try:
                put(want)
            except SpotifyError:
                time.sleep(5)
                try:
                    there = {}
                    for x in self.items(pid):
                        there[x["uri"]] = there.get(x["uri"], 0) + 1
                    left = []
                    for u in want:              # (all of these were taken out, so any there now were put back)
                        if there.get(u):
                            there[u] -= 1
                        else:
                            left.append(u)
                    put(left)
                except SpotifyError as e:
                    raise SpotifyError(f"Spotify took out {len(back)} song(s) to remove a repeat and wouldn't "
                                       f"put them back ({e}): the next sync puts them back", e.status) from None

    def move(self, pid, items, before=None):
        """Move items (in this order) to just before the item `before`, or to the end: one at a
        time (Spotify moves a range of neighbours, and these needn't be neighbours)."""
        order = [x["itemId"] for x in self.items(pid)]
        for x in items:
            if x["itemId"] not in order or (before and before not in order):
                raise SpotifyError("The Spotify playlist changed while it was being put in order: sync again")
            i = order.index(x["itemId"])
            j = order.index(before) if before else len(order)
            if j in (i, i + 1):
                continue                        # (already there)
            self.req("PUT", f"/playlists/{pid}/items", body={"range_start": i, "insert_before": j, "range_length": 1})
            order.pop(i)
            order.insert(j - 1 if j > i else j, x["itemId"])


def song_id(raw):
    """A Spotify track's id from a link (open.spotify.com/track/..., spotify:track:...) or the id itself."""
    raw = (raw or "").strip().split("?")[0]
    m = (ID.fullmatch(raw) or re.search(r"open\.spotify\.com/(?:intl-[a-z-]+/)?track/([0-9A-Za-z]{22})", raw)
         or re.fullmatch(r"spotify:track:([0-9A-Za-z]{22})", raw))
    return (m.group(1) if m.groups() else m.group(0)) if m else None


find = tidal.find           # (the same strict lookup as Tidal's: search, then the matcher)
