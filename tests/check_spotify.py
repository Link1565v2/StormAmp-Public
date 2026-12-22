"""Offline: Spotify (2026-11-15). spotify.py's own HTTP calls against a stand-in Spotify - a little web
server on this PC that answers as Spotify's Web API is documented to (February 2026 rules: the
/items paths and "item" fields, no bulk track lookups, searches of 10 at most, a playlist "deleted"
only by unfollowing it) - then the copies of Plex playlists (tidal.Backup, the writer all three syncs
share) made and kept exact through it, and the routes: everyone's own Spotify, its sign-in and
whose it lands on.

No real Spotify (none of this has been tried against it: the owner hasn't Premium), no real
settings or people files. Run from the StormAmp folder:  python -I check_spotify.py C:\\path\\to\\StormAmp
"""
import json
import os
import re
import socket
import sys
import tempfile
import threading
import types
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
import musicservices  # noqa: E402
import spotify  # noqa: E402
import tidal  # noqa: E402
import ytmpeople  # noqa: E402
from auth import OWNER, Prefs  # noqa: E402

bad = []


def bind_for(state):
    """The bind cookie of the browser that started this sign-in (app.py sets it at /start)."""
    for cls in (musicservices.TidalService, musicservices.SpotifyService):
        if state in cls.PENDING:
            return cls.PENDING[state][4]
    return None


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


tmp = tempfile.mkdtemp(prefix="stormamp-spotify-")


# ---------------------------------------------------------------- the stand-in Spotify
def sid(n):
    return f"trk{n:019d}"                       # (22 letters and digits, as Spotify's ids)


ME, OTHER = "me-account", "someone-else"
CAT = {}                                         # track id -> Spotify track object
for n, (title, artist, album, secs) in enumerate([
        ("Morning Light", "The Harbour", "Tides", 201), ("Paper Boats", "The Harbour", "Tides", 187),
        ("Glasshouse", "Mira Vale", "Rooms", 245), ("Slow Rivers", "Mira Vale", "Rooms", 230),
        ("Neon Arcade", "Static Youth", "Night Shift", 199), ("Tin Roof", "Static Youth", "Night Shift", 212),
        ("Copper Sky", "June Ash", "Embers", 260), ("Lantern", "June Ash", "Embers", 175),
        ("Kite String", "Low Tide Club", "Shoreline", 222), ("Saltwater", "Low Tide Club", "Shoreline", 240)], 1):
    CAT[sid(n)] = {"id": sid(n), "type": "track", "uri": f"spotify:track:{sid(n)}", "name": title, "duration_ms": secs * 1000,
                   "explicit": False, "external_ids": {"isrc": f"AU00{n:08d}"},
                   "artists": [{"id": "art-" + artist[:4], "name": artist}],
                   "album": {"id": "alb-" + album[:4], "name": album, "album_type": "album", "artists": [{"name": artist}]}}
LOCAL = {"uri": "spotify:local:Me:Mix:Home+Recording:200", "name": "Home Recording", "type": "track", "id": None,
         "is_local": True, "duration_ms": 200000, "artists": [{"name": "Me"}], "album": {"name": "Mix"}}

S = {"tokens": {"A1": True}, "refresh": "R1", "seq": 1, "calls": [], "lists": {}, "next_id": 1, "deny_me": False,
     "expire": set(), "old_shape": False, "limit429": None, "lose": None, "refuse": None, "short": 0,
     "short_lists": 0, "no_total": False}


def new_list(name, owner=ME, collaborative=False, uris=()):
    pid = f"pl{S['next_id']:020d}"
    S["next_id"] += 1
    S["lists"][pid] = {"id": pid, "name": name, "description": "", "owner": owner, "collaborative": collaborative,
                       "uris": list(uris), "followed": True, "snap": 1}
    return pid


def entry(uri):
    if uri.startswith("spotify:local:"):
        t = LOCAL
    else:
        t = CAT.get(uri.rsplit(":", 1)[1])
    key = "track" if S["old_shape"] else "item"
    return {"added_at": "2026-11-15T00:00:00Z", "is_local": uri.startswith("spotify:local:"), key: t}


class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _out(self, code, body=None, headers=None):
        data = json.dumps(body).encode() if body is not None else b""
        self.send_response(code)
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _err(self, code, msg):
        self._out(code, {"error": {"status": code, "message": msg}})

    def _lost(self, what):
        """The answer to this call is lost (S["lose"] names it, once): done, and the line dropped with nothing said."""
        if S["lose"] != what:
            return False
        S["lose"] = None
        self.close_connection = True
        self.connection.shutdown(socket.SHUT_RDWR)
        return True

    def _go(self):
        u = urllib.parse.urlsplit(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        p = u.path
        S["calls"].append((self.command, p, q))
        if p == "/api/token":
            f = {k: v[0] for k, v in urllib.parse.parse_qs(raw.decode()).items()}
            if f.get("grant_type") == "authorization_code":
                if f.get("code") != "good-code" or not f.get("code_verifier") or not f.get("redirect_uri", "").endswith("/spotify/callback"):
                    return self._out(400, {"error": "invalid_grant", "error_description": "Invalid authorization code"})
            elif f.get("grant_type") == "refresh_token":
                if f.get("refresh_token") != S["refresh"]:
                    return self._out(400, {"error": "invalid_grant", "error_description": "Refresh token revoked"})
            else:
                return self._out(400, {"error": "unsupported_grant_type"})
            S["seq"] += 1
            a, r = f"A{S['seq']}", f"R{S['seq']}"
            S["tokens"][a], S["refresh"] = True, r          # (a new refresh token each time: Spotify rotates them)
            return self._out(200, {"access_token": a, "token_type": "Bearer", "expires_in": 3600, "refresh_token": r})
        tok = (self.headers.get("Authorization") or "")[7:]
        if tok in S["expire"]:
            S["expire"].discard(tok)
            S["tokens"].pop(tok, None)
        if not S["tokens"].get(tok):
            return self._err(401, "The access token expired")
        if S["limit429"] is not None:
            wait, S["limit429"] = S["limit429"], None
            return self._out(429, {"error": {"status": 429, "message": "API rate limit exceeded"}}, {"Retry-After": str(wait)})
        p = p[3:] if p.startswith("/v1") else p
        body = json.loads(raw) if raw else None
        if p == "/me":
            if S["deny_me"]:
                return self._err(403, "Check settings on developer.spotify.com/dashboard, the user may not be registered.")
            return self._out(200, {"id": ME, "display_name": "Owner O", "country": "AU"})
        if p == "/search":
            if int(q.get("limit", 20)) > 10:
                return self._err(400, "Invalid limit")
            words = q.get("q", "").lower()
            hits = [t for t in CAT.values() if t["name"].lower() in words]
            return self._out(200, {"tracks": {"items": hits[:int(q.get("limit", 5))], "next": None}})
        if p == "/tracks":
            return self._err(403, "Forbidden")               # (looking up many at once: not for this app)
        m = re.fullmatch(r"/tracks/(\w+)", p)
        if m:
            return self._out(200, CAT[m[1]]) if m[1] in CAT else self._err(404, "Not found")
        if p == "/me/playlists" and self.command == "GET":
            mine = [x for x in S["lists"].values() if x["followed"]]
            # ("short_lists": that many playlists left off the end of the list, with nothing said, while it's set -
            # the number Spotify says there are stays right, audit 4 Dec; "no_total": that number not given)
            total, mine = len(mine), mine[:len(mine) - S["short_lists"]]
            off, lim = int(q.get("offset", 0)), int(q.get("limit", 20))
            page = [{"id": x["id"], "name": x["name"], "description": x["description"], "collaborative": x["collaborative"],
                     "owner": {"id": x["owner"]}, "snapshot_id": f"snap{x['snap']}", "images": [],
                     ("tracks" if S["old_shape"] else "items"): {"total": len(x["uris"])}} for x in mine[off:off + lim]]
            nxt = f"http://127.0.0.1:{PORT}/v1/me/playlists?offset={off + lim}&limit={lim}" if off + lim < len(mine) else None
            return self._out(200, {"items": page, "next": nxt, **({} if S["no_total"] else {"total": total})})
        if p == "/me/playlists" and self.command == "POST":
            if S["refuse"] == "create":             # (Spotify's own error, nothing made)
                S["refuse"] = None
                return self._err(502, "Bad gateway")
            pid = new_list(body["name"])
            S["lists"][pid]["description"] = body.get("description") or ""
            if self._lost("create"):
                return
            return self._out(201, {"id": pid})
        if re.fullmatch(r"/users/[^/]+/playlists", p) or re.fullmatch(r"/playlists/\w+/tracks", p):
            return self._err(404, "Service not found")      # (the paths from before February 2026)
        m = re.fullmatch(r"/playlists/(\w+)(/items)?", p)
        if not m or m[1] not in S["lists"]:
            return self._err(404, "Not found")
        L = S["lists"][m[1]]
        if not m[2]:
            if self.command == "GET":
                return self._out(200, {"id": L["id"], "name": L["name"], "description": L["description"].replace("'", "&#x27;")})
            if self.command == "PUT":
                L["name"], L["description"] = body.get("name", L["name"]), body.get("description", L["description"])
                return self._out(200)
        if L["owner"] != ME and not L["collaborative"]:
            return self._err(403, "Forbidden")              # (someone else's: its songs aren't for this app)
        L["snap"] += self.command != "GET"
        if self.command == "GET":
            off, lim = int(q.get("offset", 0)), int(q.get("limit", 20))
            if lim > 50:
                return self._err(400, "Invalid limit")
            nxt = f"http://127.0.0.1:{PORT}/v1/playlists/{L['id']}/items?offset={off + lim}&limit={lim}" if off + lim < len(L["uris"]) else None
            # ("short": that many songs left off the end of the next read, with nothing said - 30 Nov 2026)
            cut, S["short"] = S["short"], 0
            return self._out(200, {"items": [entry(u) for u in L["uris"][off:off + lim][:-cut or None]],
                                   "next": nxt, "total": len(L["uris"])})
        if self.command == "POST":
            if len(body["uris"]) > 100:
                return self._err(400, "Too many")
            L["uris"] += body["uris"]
            if self._lost("add"):
                return
            return self._out(201, {"snapshot_id": f"snap{L['snap']}"})
        if self.command == "DELETE":
            if "items" not in body:
                return self._err(400, "Missing items")        # (was "tracks" before February 2026)
            gone = {x["uri"] for x in body["items"]}
            L["uris"] = [u for u in L["uris"] if u not in gone]
            return self._out(200, {"snapshot_id": f"snap{L['snap']}"})
        if self.command == "PUT":
            if "uris" in body:
                L["uris"] = list(body["uris"])
            else:
                i, j, n = body["range_start"], body["insert_before"], body.get("range_length", 1)
                run = L["uris"][i:i + n]
                rest = L["uris"][:i] + L["uris"][i + n:]
                at = j if j <= i else j - n
                L["uris"] = rest[:at] + run + rest[at:]
            return self._out(200, {"snapshot_id": f"snap{L['snap']}"})
        return self._err(405, "Method not allowed")

    do_GET = do_POST = do_PUT = do_DELETE = _go


srv = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
spotify.API = f"http://127.0.0.1:{PORT}/v1"
spotify.TOKEN_URL = f"http://127.0.0.1:{PORT}/api/token"
spotify.time = types.SimpleNamespace(time=__import__("time").time, sleep=lambda s: None)   # (no waiting on 429s here)

saved_tokens = []
sp = spotify.Spotify("abcdef0123456789abcdef0123456789", {"access": "A1", "refresh": "R1", "expires": 9e9}, saved_tokens.append)

# ---------------------------------------------------------------- the calls themselves
is_("who's signed in", sp.me(), {"id": ME, "name": "Owner O", "country": "AU"})
ids = sp.search("The Harbour Morning Light")
is_("a search: the song", ids, [sid(1)])
is_("...asked for 10 at most, playing where they are", {k: v for k, v in S["calls"][-1][2].items() if k != "q"}, {"type": "track", "limit": "10", "market": "from_token"})
n = len(S["calls"])
got = sp.tracks([sid(1)])
is_("a song the search found isn't asked for again", (len(S["calls"]) - n, got[0]["title"], got[0]["isrc"]), (0, "Morning Light", "AU0000000001"))
got = sp.tracks([sid(3), "not-an-id", sid(99)])
is_("songs looked up one at a time (no bulk lookups), a bad id and a missing one left out", [t["ratingKey"] for t in got], [sid(3)])
is_("...each by its own address", [c[1] for c in S["calls"][n:]], ["/v1/tracks/" + sid(3), "/v1/tracks/" + sid(99)])
is_("its shape, as the library's", {k: got[0][k] for k in ("title", "artist", "album", "albumArtist", "duration")},
    {"title": "Glasshouse", "artist": "Mira Vale", "album": "Rooms", "albumArtist": "Mira Vale", "duration": 245000})

own = new_list("Road Trip", uris=[f"spotify:track:{sid(5)}", f"spotify:track:{sid(6)}", LOCAL["uri"], f"spotify:track:{sid(5)}"])
collab = new_list("Shared With Me", owner=OTHER, collaborative=True, uris=[f"spotify:track:{sid(7)}"])
followed = new_list("Someone's Hits", owner=OTHER, uris=[f"spotify:track:{sid(8)}"])
for k in range(60):
    new_list(f"Filler {k}")
lists = sp.my_playlists()
names = [p["name"] for p in lists]
is_("their own playlists and ones they collaborate on (all pages of them)", ("Road Trip" in names, "Shared With Me" in names, len(lists)), (True, True, 62))
is_("...not someone else's they only follow (Spotify won't show its songs)", "Someone's Hits" in names, False)
is_("...with the count", next(p for p in lists if p["id"] == own)["count"], 4)
its = sp.items(own)
is_("a playlist's entries, each its own", [(x["type"], x["itemId"]) for x in its],
    [("tracks", sid(5) + "#0"), ("tracks", sid(6) + "#0"), ("local", LOCAL["uri"] + "#0"), ("tracks", sid(5) + "#1")])
tr = sp.playlist_tracks(own)
is_("its songs: a file of their own is kept, never matched", [(t["ratingKey"], bool(t.get("unavailable"))) for t in tr],
    [(sid(5), False), (sid(6), False), (LOCAL["uri"], True), (sid(5), False)])
S["old_shape"] = True
is_("the shape from before February 2026 is read too", ([t["ratingKey"] for t in sp.playlist_tracks(own)], sp.my_playlists()[0]["count"] >= 0),
    ([sid(5), sid(6), LOCAL["uri"], sid(5)], True))
S["old_shape"] = False
is_("a playlist", sp.playlist(own)["name"], "Road Trip")
S["lists"][own]["description"] = "Mum's favourites"
is_("...its description as written (Spotify escapes it)", sp.playlist(own)["description"], "Mum's favourites")
S["lists"][followed]["followed"] = False
S["lists"][own]["followed"] = False
sp._lists = None
is_("one deleted on Spotify (unfollowed: still readable) is gone", sp.playlist(own), None)
S["lists"][own]["followed"] = True
is_("...and back once followed again", sp.playlist(own)["id"], own)
is_("one that isn't there at all", sp.playlist("pl00000000000000099999"), None)

# removing one of a song that's in twice: Spotify removes it by its uri, every time - the other comes back
sp.remove(own, [its[3]])
is_("one of a song twice, removed: the other kept", S["lists"][own]["uris"].count(f"spotify:track:{sid(5)}"), 1)
# ...and putting it back is sent once: its answer lost, it may have gone in, so the playlist is read before any
# is sent again (review 2026-11-27: sent again as it was, the song was in twice)
tidal.CREATE_LOOKS = (0, 0)                     # (no waiting here)
sp.add(own, [sid(5)])
S["lose"] = "add"
n = len(S["calls"])
sp.remove(own, [x for x in sp.items(own) if x["id"] == sid(5)][1:])
is_("the other put back, its answer lost: read, and not put back twice",
    (S["lists"][own]["uris"].count(f"spotify:track:{sid(5)}"), [c[0] for c in S["calls"][n:]].count("POST"), S["lose"]), (1, 1, None))

# a playlist is made with a call sent once; its answer lost, the one that was made is found and used, not a second made
n = len(S["calls"])
S["lose"] = "create"
made = sp.create_playlist("Lost Answer", "d")
named = [k for k, v in S["lists"].items() if v["name"] == "Lost Answer"]
is_("a playlist made, its answer lost: made once, and that one used",
    (named, [c[:2] for c in S["calls"][n:]].count(("POST", "/v1/me/playlists")), S["lose"]), ([made], 1, None))
new_list("Same Name")                          # (one of theirs already, of the same name: never taken for the new one)
S["refuse"] = "create"
n = len(S["calls"])
try:
    sp.create_playlist("Same Name", "d")
    bad.append("a playlist Spotify failed to make: should have said so")
except tidal.TidalError as e:
    is_("Spotify's own error making one: not sent again, said, and one of the same name from before isn't taken for it",
        (e.status, [c[:2] for c in S["calls"][n:]].count(("POST", "/v1/me/playlists")),
         len([1 for v in S["lists"].values() if v["name"] == "Same Name"])), (502, 1, 1))
is_("...and made as ever when nothing's wrong", S["lists"][sp.create_playlist("Plain", "d")]["name"], "Plain")
sp.add(own, [sid(1), sid(2)])
cur = sp.items(own)
sp.move(own, [x for x in cur if x["id"] == sid(2)], cur[0]["itemId"])
is_("a song moved to the front", sp.items(own)[0]["id"], sid(2))
cur = sp.items(own)
sp.move(own, [cur[0], cur[1]], None)
is_("two moved to the end, in order", [x["id"] for x in sp.items(own)][-2:], [cur[0]["id"], cur[1]["id"]])

# ---------------------------------------------------------------- sign-in and its tokens
S["expire"].add("A1")
sp._me = None
is_("an expired token is renewed once, and the call made again", sp.me()["id"], ME)
is_("...the new tokens kept, Spotify's new refresh token among them", (saved_tokens[-1]["access"], saved_tokens[-1]["refresh"]), ("A2", "R2"))
S["refresh"] = "revoked-elsewhere"
S["expire"].add("A2")
sp._me = None
try:
    sp.me()
    bad.append("a revoked sign-in: should have said so")
except tidal.TidalError as e:
    is_("a sign-in Spotify ended: signed out, said plainly", (e.status, "sign in again" in str(e)), (401, True))
S["refresh"] = "R2"
sp = spotify.Spotify("abcdef0123456789abcdef0123456789", {"access": "A9", "refresh": "R2", "expires": 0}, saved_tokens.append)
S["deny_me"] = True
try:
    sp.me()
    bad.append("not one of the app's users: should have been refused")
except tidal.TidalError as e:
    is_("someone not added to the app's users: told what to do", (e.status, "User Management" in str(e), "Premium" in str(e)), (403, True, True))
S["deny_me"] = False
S["limit429"] = 2
is_("a short wait asked for (429): waited, and done", sp.me()["id"], ME)
S["limit429"] = 7200
sp._me = None
try:
    sp.me()
    bad.append("a long limit: should have said so")
except tidal.TidalError as e:
    is_("...a long one (the day's quota): said, not waited for", (e.status, "120 minutes" in str(e)), (429, True))
url = spotify.authorize_url("abcdef0123456789abcdef0123456789", "https://home.example/spotify/callback", "CH", "ST")
q = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
is_("the sign-in page: Spotify's, with PKCE and the playlist scopes", (url.startswith("https://accounts.spotify.com/authorize?"),
    q["code_challenge_method"], "playlist-modify-private" in q["scope"][0]), (True, ["S256"], True))
is_("song links", [spotify.song_id(x) for x in ("https://open.spotify.com/track/" + sid(4) + "?si=abc", "spotify:track:" + sid(4),
    sid(4), "https://open.spotify.com/intl-de/track/" + sid(4), "https://open.spotify.com/album/" + sid(4), "nonsense")],
    [sid(4)] * 4 + [None, None])

# ---------------------------------------------------------------- a Plex playlist copied, and kept exact
class Plex:
    def __init__(self):
        self.lists = {}

    def playlist(self, pid):
        return {"title": self.lists[pid]["title"], "summary": ""}

    def playlist_items(self, pid):
        return [dict(t) for t in self.lists[pid]["items"]]


def ptrack(n):
    t = CAT[sid(n)]
    return {"ratingKey": str(1000 + n), "title": t["name"], "artist": t["artists"][0]["name"], "album": t["album"]["name"],
            "duration": t["duration_ms"] + 400}


px = Plex()
px.lists["50"] = {"title": "Favourites", "items": [ptrack(n) for n in (1, 3, 5, 7, 9)]}
b = tidal.Backup(os.path.join(tmp, "spotify.json"), lambda: sp, lambda: px, "Spotify")
b.sync(["50"])
r = b.state["playlists"]["50"]
copy = r.get("tidalId")
is_("a Plex playlist copied to Spotify, no errors", (r.get("error"), r.get("onTidal"), r.get("matched")), (None, 5, 5))
is_("...holding exactly its songs, in Plex's order", S["lists"][copy]["uris"], [f"spotify:track:{sid(n)}" for n in (1, 3, 5, 7, 9)])
is_("...made private, with the copy's description", (S["lists"][copy]["name"], "StormAmp" in S["lists"][copy]["description"]), ("Favourites", True))
px.lists["50"]["items"] = [ptrack(n) for n in (9, 2, 1, 7, 5, 5)]
px.lists["50"]["title"] = "Favourites 2026"
b.sync(["50"])
r = b.state["playlists"]["50"]
is_("changed in Plex (one gone, one new, moved, one twice): Spotify follows", (r.get("error"), S["lists"][copy]["uris"]),
    (None, [f"spotify:track:{sid(n)}" for n in (9, 2, 1, 7, 5)]))
is_("...and renamed", S["lists"][copy]["name"], "Favourites 2026")
S["lists"][copy]["uris"] = [f"spotify:track:{sid(4)}"] + S["lists"][copy]["uris"][::-1] + [f"spotify:track:{sid(9)}"]
b.sync(["50"])
is_("edited on Spotify meanwhile: put back as Plex has it", S["lists"][copy]["uris"], [f"spotify:track:{sid(n)}" for n in (9, 2, 1, 7, 5)])
S["lists"][copy]["followed"] = False                  # (deleted on Spotify)
sp._lists = None
n = len(S["calls"])
b.sync(["50"])
r = b.state["playlists"]["50"]
# (2026-12-18, the owner's ask: deleted on one side only, it isn't synced any more. It was made again until then;
# musicservices.Service.sync stops syncing it when it sees svcGone)
is_("deleted on Spotify: not made again, marked gone, and said",
    (r["tidalId"], [c[:2] for c in S["calls"][n:]].count(("POST", "/v1/me/playlists")), bool(r.get("svcGone")),
     "isn't synced any more" in (r.get("error") or "")), (copy, 0, True, True))
S["lists"][copy]["followed"] = True                   # (followed again, for what follows)
sp._lists = None
again = copy
# (audit 4 Dec) the list of their playlists read short for a night, with no error: the copy isn't on it, though
# it's still there. That read as deleted, and a second playlist of the same name was made. Now it's only gone when
# the list was read whole (as many as Spotify says there are); short, that playlist's sync is left, and said
mine = [k for k, v in S["lists"].items() if v["followed"]]
named = lambda: [k for k, v in S["lists"].items() if v["name"] == "Favourites 2026" and v["followed"]]
posts = lambda n: [c[:2] for c in S["calls"][n:]].count(("POST", "/v1/me/playlists"))
S["short_lists"] = len(mine) - mine.index(again)
sp._lists = None
n = len(S["calls"])
try:
    got = sp.playlist(again)
except tidal.TidalError as e:
    got = (e.status, "wasn't read in full" in str(e))
is_("a playlist not on a list that was read short: not known, never gone", got, (503, True))
b.sync(["50"])
r = b.state["playlists"]["50"]
is_("...its sync that night: no second playlist made, the copy kept, and said",
    (r["tidalId"], named(), posts(n), "wasn't read in full" in (r.get("error") or "")), (again, [again], 0, True))
is_("...and never marked deleted (which would stop its sync)", r.get("svcGone"), None)
S["short_lists"], S["no_total"] = 0, True
sp._lists = None
S["lists"][again]["followed"] = False
b.sync(["50"])
r = b.state["playlists"]["50"]
is_("...nor when Spotify doesn't say how many there are: not taken as deleted", (r["tidalId"], named(), posts(n), bool(r.get("error"))),
    (again, [], 0, True))
is_("...and never marked deleted there either", r.get("svcGone"), None)
S["lists"][again]["followed"] = True
S["no_total"] = False
sp._lists = None
b.sync(["50"])
r = b.state["playlists"]["50"]
is_("...and the next night, the list whole: synced as ever, still the one copy", (r["tidalId"], named(), posts(n), r.get("error")),
    (again, [again], 0, None))
# Both Ways' writer: a file of their own on Spotify's side stays, never taken off
both = new_list("Both", uris=[LOCAL["uri"], f"spotify:track:{sid(1)}"])
got, added, dropped, refused = b.put(sp, both, [LOCAL["uri"], sid(2), sid(1)], keep={LOCAL["uri"]})
is_("Both Ways' write: their own file kept where it was, a song added, in order", S["lists"][both]["uris"],
    [LOCAL["uri"], f"spotify:track:{sid(2)}", f"spotify:track:{sid(1)}"])
is_("...nothing refused", refused, set())
# (30 Nov 2026) Both Ways' write takes off only what the sync read and decided against: a song added on Spotify
# between its read and its write (not in `seen`) is left where it is, for the next sync to bring to Plex
S["lists"][both]["uris"].append(f"spotify:track:{sid(7)}")
got, added, dropped, refused = b.put(sp, both, [sid(1), LOCAL["uri"]], keep={LOCAL["uri"]}, seen=[LOCAL["uri"], sid(2), sid(1)])
now = S["lists"][both]["uris"]
is_("a song added on Spotify since the sync read it: left alone, the one decided against taken off",
    (f"spotify:track:{sid(7)}" in now, f"spotify:track:{sid(2)}" in now), (True, False))
is_("...the sync's own songs in the order asked for, and only those said to be there",
    ([u for u in now if u != f"spotify:track:{sid(7)}"], got), ([f"spotify:track:{sid(1)}", LOCAL["uri"]], [sid(1), LOCAL["uri"]]))
# (30 Nov 2026) a read that comes back short of what Spotify says the playlist holds is an error, never the playlist
whole = sp.playlist_tracks(both)
S["short"] = 1
try:
    part = sp.playlist_tracks(both)
except spotify.SpotifyError as e:
    part = str(e)
is_("a short read of a playlist is an error", (len(whole), isinstance(part, str) and "2 of this playlist's 3" in part), (3, True))
is_("...and the next read is whole again", len(sp.playlist_tracks(both)), 3)
is_("no call went to an address from before February 2026", [c for c in S["calls"] if c[1].endswith("/tracks") and "/playlists/" in c[1]], [])

# ---------------------------------------------------------------- the routes: everyone's own Spotify
GUEST, NOBODY = "plex:2", "plex:9"
GRANTED = {GUEST: {"spotify"}, NOBODY: {"tidal.search"}}
app.may = lambda uid, what: uid == OWNER or what in GRANTED.get(uid, set())
app.grants_of = lambda uid: set(app.GRANTS) if uid == OWNER else GRANTED.get(uid, set())
app.DATA = tmp
app.spotify_people = ytmpeople.People(os.path.join(tmp, "spotify-people.json"))
app.auth.settings["spotify"] = {"clientId": "abcdef0123456789abcdef0123456789", "access": "dpapi:A2", "refresh": "dpapi:R2",
                                "expires": 9e9, "user": {"name": "Owner O", "country": "AU"}, "playlists": ["50"]}
app.auth.save_setting = lambda k, v: app.auth.settings.__setitem__(k, v)
musicservices.dpapi = types.SimpleNamespace(protect=lambda s: "dpapi:" + s, unprotect=lambda s: s[6:])
app.plex_for = lambda uid, force=False: px
musicservices.owner_plex = lambda: px
owner_svc = app.SERVICES["spotify"]
owner_svc.backup = tidal.Backup(os.path.join(tmp, "spotify-owner.json"), owner_svc.connect, owner_svc.plex, owner_svc.name)


class Call:
    def __init__(self, uid, command="GET", body=None, https=True):
        h = app.Handler.__new__(app.Handler)
        h.uid, h.command = uid, command
        h.headers = {"Host": "stormamp.example:8443"}
        h._https = lambda: https
        h._body = lambda: json.loads(json.dumps(body or {}))
        h.out = None
        h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
        self.h = h

    def run(self, p):
        try:
            self.h._service_routes(app.SERVICES["spotify"], p)
            return self.h.out
        except app.ApiError as e:
            return (e.status, str(e))


get = lambda uid, p="", **k: Call(uid, **k).run(p)
post = lambda uid, p, body=None: Call(uid, "POST", body).run(p)

is_("Spotify is one of the services", ("spotify" in app.SERVICES, app.SERVICES["spotify"].name), (True, "Spotify"))
is_("someone without the grant: refused", get(NOBODY)[0], 403)
st, d = get(GUEST)
is_("Guest, allowed: her own Spotify page", (st, d["signedIn"], d["playlists"], d["user"]), (200, False, [], None))
is_("...through the owner's Spotify app (its client ID not shown as hers)", (d["ownApp"], d["ownerApp"], d["clientId"]), (False, True, ""))
is_("...sent back to /spotify/callback", d["redirect"], "https://stormamp.example:8443/spotify/callback")
is_("on plain http, the address says so (the page warns Spotify won't take it)", get(OWNER, https=False)[1]["redirect"],
    "http://stormamp.example:8443/spotify/callback")
# her own Spotify app instead of the owner's (2026-11-15: the owner may not have Premium)
st, d = post(GUEST, "/client", {"clientId": "f" * 32})
is_("Guest sets up her own Spotify app: hers, the owner's untouched", (st, d["ownApp"], d["clientId"], d["ownerApp"], app.auth.settings["spotify"]["clientId"]),
    (200, True, "f" * 32, True, "abcdef0123456789abcdef0123456789"))
q = urllib.parse.parse_qs(urllib.parse.urlsplit(post(GUEST, "/start")[1]["url"]).query)
is_("...her sign-in goes through hers", q["client_id"][0], "f" * 32)
is_("...one that isn't a client ID: refused, hers kept", (post(GUEST, "/client", {"clientId": "nope"})[0], get(GUEST)[1]["clientId"]), (400, "f" * 32))
is_("...the sign-in she'd started through it is gone once she changes back", (post(GUEST, "/client", {"clientId": ""})[1]["ownApp"],
    q["state"][0] in musicservices.SpotifyService.PENDING), (False, False))
is_("...back on the owner's: Guest never sees or keeps its client ID as hers", (get(GUEST)[1]["clientId"], app.spotify_people.record(GUEST).get("clientId")), ("", None))
app.auth.settings["spotify"]["clientId"] = ""
d = get(GUEST)[1]
is_("the owner without a Spotify app: Guest is told, and can't start one through it", (d["ownerApp"], post(GUEST, "/start")[0]), (False, 400))
post(GUEST, "/client", {"clientId": "e" * 32})
is_("...but through her own, she can", post(GUEST, "/start")[0], 200)
post(GUEST, "/client", {"clientId": ""})
app.auth.settings["spotify"]["clientId"] = "abcdef0123456789abcdef0123456789"
is_("a client ID that isn't one: refused", post(OWNER, "/client", {"clientId": "not-a-spotify-client-id"})[0], 400)
# the phone or Windows app passing the page's requests to the home address (2026-11-15): sign-ins still come
# back to the web address the page is open at - but only this server's own public address is taken from it
app.auth.settings["public"] = {"host": "music.example.com", "proxy": "10.9.9.9"}
c = Call(GUEST, https=False); c.h.headers["X-StormAmp-Origin"] = "https://music.example.com"
is_("through the home address for the web one: sign-in comes back to the web one", c.run("")[1]["redirect"],
    "https://music.example.com/spotify/callback")
c = Call(GUEST, https=False); c.h.headers["X-StormAmp-Origin"] = "https://evil.example.com"
is_("...an address that isn't this server's: not taken", c.run("")[1]["redirect"], "http://stormamp.example:8443/spotify/callback")
del app.auth.settings["public"]
c = Call(GUEST, https=False); c.h.headers["X-StormAmp-Origin"] = "https://music.example.com"
is_("...nor with no public address set up", c.run("")[1]["redirect"], "http://stormamp.example:8443/spotify/callback")
st, d = post(GUEST, "/start")
q = urllib.parse.parse_qs(urllib.parse.urlsplit(d["url"]).query)
is_("Guest's sign-in: Spotify's page, the owner's app, back to /spotify/callback",
    (st, q["client_id"][0], q["redirect_uri"][0]), (200, "abcdef0123456789abcdef0123456789", "https://stormamp.example:8443/spotify/callback"))
b_state = q["state"][0]
is_("...known to be hers (and not mixed up with Tidal's)", (musicservices.SpotifyService.PENDING[b_state][3],
    b_state in musicservices.TidalService.PENDING), (GUEST, False))
is_("a code Spotify didn't give: refused", musicservices.SpotifyService.finish_any({"state": [post(GUEST, "/start")[1]["url"].split("state=")[1]], "code": ["bad"]})[:15],
    "Spotify sign-in")
is_("Guest's comes back", musicservices.SpotifyService.finish_any({"state": [b_state], "code": ["good-code"]}, bind_for(b_state)), None)
rec = app.spotify_people.record(GUEST)
is_("...and lands on hers, her own tokens", ((rec.get("user") or {}).get("id"), rec.get("refresh", "")[:7]), (ME, "dpapi:R"))
is_("...the owner's untouched", app.auth.settings["spotify"]["refresh"], "dpapi:R2")
is_("...her copies in a file of her own", os.path.basename(app.spotify_for(GUEST).backup.path), "spotify.plex_2.json")
is_("can't be used twice", musicservices.SpotifyService.finish_any({"state": [b_state], "code": ["good-code"]}, bind_for(b_state)),
    "That Spotify sign-in has expired: try again")
st, d = post(GUEST, "/start")
S["deny_me"] = True
err = musicservices.SpotifyService.finish_any({"state": [d["url"].split("state=")[1]], "code": ["good-code"]}, bind_for(d["url"].split("state=")[1]))
S["deny_me"] = False
is_("signed in, but not one of the app's users: said, and nothing kept", ("User Management" in (err or ""), app.spotify_for(GUEST).signed_in()), (True, False))
st, d = post(GUEST, "/start")
is_("cancelled on Spotify's page", musicservices.SpotifyService.finish_any({"state": [d["url"].split("state=")[1]], "error": ["access_denied"]}, bind_for(d["url"].split("state=")[1])),
    "Spotify: you didn't allow StormAmp in")
# ---------------------------------------------------------------- 2026-11-15 audit: renewing, and putting back
is_("ids that aren't a list of ids: refused (400), not a crash", [post(GUEST, x, {"ids": v})[0] for x, v in
    (("/both/sync", 5), ("/from/sync", "abc"), ("/playlists", [True]), ("/sync", {"a": 1}))], [400, 400, 400, 400])
renewed = []
c = spotify.Spotify("abcdef0123456789abcdef0123456789", {"access": "OLD", "refresh": "R-old", "expires": 0},
                    lambda t: renewed.append(t), reload=lambda: {"access": "NEWER", "refresh": "R-new", "expires": 9e12})
is_("renewed meanwhile by another sync: those used, not renewed again", (c._access(), renewed), ("NEWER", []))
c = spotify.Spotify("abcdef0123456789abcdef0123456789", {"access": "A", "refresh": "R", "expires": 0}, lambda t: None)
calls = []
c.items = lambda pid: [] if "DELETE" in calls else [{"type": "tracks", "id": "x", "itemId": "x#0", "uri": "spotify:track:x"},
                                                    {"type": "tracks", "id": "x", "itemId": "x#1", "uri": "spotify:track:x"}]


def req(method, path, params=None, body=None, once=False):
    calls.append(method)
    if method == "POST":
        raise spotify.SpotifyError("Spotify is limiting requests", 429)


c.req = req
real_sleep = spotify.time.sleep
spotify.time.sleep = lambda s: None
try:
    c.remove("P", [{"itemId": "x#1"}])
    bad.append("a repeat's other copy not put back: should have said so")
except spotify.SpotifyError as e:
    is_("a repeat's other copy not put back: tried twice, then said", (calls, "the next sync puts them back" in str(e)),
        (["DELETE", "POST", "POST"], True))
spotify.time.sleep = real_sleep

# ---------------------------------------------------------------- a sign-in back in a browser that didn't start it
# (2026-11-15 audit: anyone with the grant could start a sign-in and send its link to someone else,
# whose Spotify would then have been theirs)
class Web:
    """A browser at the server: its cookies, and each answer's status, body and headers."""
    def __init__(self):
        self.jar = {}

    def call(self, uid, path, command="GET", query=None):
        h = app.Handler.__new__(app.Handler)
        h.uid, h.command = uid, command
        h.headers = {"Host": "stormamp.example:8443", "Cookie": "; ".join(f"{k}={v}" for k, v in self.jar.items())}
        h._https = lambda: True
        h._body = lambda: {}
        h.out = None

        def send(status, data, ctype="application/json", headers=None):
            h.out = (status, data, headers or {})
            c = (headers or {}).get("Set-Cookie")
            if c:
                k, v = c.split(";")[0].split("=", 1)
                if "Max-Age=0" in c:
                    self.jar.pop(k, None)
                else:
                    self.jar[k] = v
        h._send = send
        try:
            if path.endswith("/callback"):
                h._signin_back(path.split("/")[1], query or {})
            else:
                h._service_routes(app.SERVICES["spotify"], path)
        except app.ApiError as e:
            return (e.status, str(e), {})
        return h.out


app.spotify_for(GUEST).save(access=None, refresh=None, user=None)
hers, other = Web(), Web()
st, d, hd = hers.call(GUEST, "/start", "POST")
is_("starting a sign-in sets a cookie in that browser, for 15 minutes, sent on Spotify's way back (Lax)",
    ("ppe_spotify_bind" in hers.jar, "SameSite=Lax" in hd["Set-Cookie"], "Max-Age=900" in hd["Set-Cookie"], "HttpOnly" in hd["Set-Cookie"]), (True, True, True, True))
st8 = d["url"].split("state=")[1]
st, body, hd = hers.call(None, "/spotify/callback", query={"state": [st8], "code": ["good-code"]})
is_("back in the browser that started it: finished at once, and the cookie cleared",
    (st, hd.get("Location"), app.spotify_for(GUEST).signed_in(), "ppe_spotify_bind" in hers.jar), (303, "/?spotify=ok", True, False))
app.spotify_for(GUEST).save(access=None, refresh=None, user=None)

# Guest starts one and sends its link to someone else: it comes back in their browser
st, d, hd = hers.call(GUEST, "/start", "POST")
st8 = d["url"].split("state=")[1]
st, page, hd = other.call(None, "/spotify/callback", query={"state": [st8], "code": ["good-code"]})
page = page.decode()
is_("back in another browser: nothing kept, a page that asks instead", (st, app.spotify_for(GUEST).signed_in(), "Finish Signing In" in page), (200, False, True))
is_("...saying whose StormAmp sign-in it is, and which Spotify account", ("started in StormAmp by <b>" in page, "as <b>" in page), (True, True))
tok = re.search(r"confirm=([\w-]+)", page).group(1)
st, body, hd = other.call(None, "/spotify/callback", query={"cancel": [tok]})
is_("Cancel: nothing kept", (st, hd.get("Location"), app.spotify_for(GUEST).signed_in()),
    (303, "/?spotify=" + urllib.parse.quote("Not signed in: nothing was kept"), False))
st, body, hd = other.call(None, "/spotify/callback", query={"confirm": [tok]})
is_("...and once cancelled, it can't be finished after", (hd.get("Location"), app.spotify_for(GUEST).signed_in()),
    ("/?spotify=" + urllib.parse.quote("That sign-in has expired: try again"), False))
is_("a made-up confirm: refused", musicservices.SpotifyService.confirm("made-up"), "That sign-in has expired: try again")
is_("...nor is Spotify's confirm Tidal's", musicservices.TidalService.PARKED, {})

# the phone or Windows app opened it in the phone's or PC's browser: Finish there keeps it
st, d, hd = hers.call(GUEST, "/start", "POST")
st8 = d["url"].split("state=")[1]
hers.jar.clear()                                   # (the phone's browser hasn't the app's cookie)
st, page, hd = hers.call(None, "/spotify/callback", query={"state": [st8], "code": ["good-code"]})
tok = re.search(r"confirm=([\w-]+)", page.decode()).group(1)
st, body, hd = hers.call(None, "/spotify/callback", query={"confirm": [tok]})
is_("Finish: kept, as hers", (hd.get("Location"), app.spotify_for(GUEST).signed_in(), (app.spotify_people.record(GUEST).get("user") or {}).get("id")),
    ("/?spotify=ok", True, ME))
is_("...once only", musicservices.SpotifyService.confirm(tok), "That sign-in has expired: try again")
is_("...the owner's untouched", app.auth.settings["spotify"]["refresh"], "dpapi:R2")

# another browser's cookie (someone else's sign-in started there) doesn't count either
st, d, hd = hers.call(GUEST, "/start", "POST")
st8 = d["url"].split("state=")[1]
other.jar["ppe_spotify_bind"] = "not-the-one"
r = musicservices.SpotifyService.finish_any({"state": [st8], "code": ["good-code"]}, "not-the-one")
is_("a cookie that isn't this sign-in's: asked, not kept", isinstance(r, dict), True)
musicservices.SpotifyService.confirm(r["confirm"], keep=False)

# Spotify's token answer not what it should be: said, not a crash
real_exchange = spotify.exchange
spotify.exchange = lambda *a, **k: {"refresh": "R"}
st, d = post(GUEST, "/start")
st8 = d["url"].split("state=")[1]
r = musicservices.SpotifyService.finish_any({"state": [st8], "code": ["good-code"]}, bind_for(st8))
spotify.exchange = real_exchange
is_("a token answer without its token: said, not a crash", (r or "")[:40], "Spotify sent back something unexpected (")

CAROL = "plex_3"
GRANTED[CAROL] = {"spotify"}
post(CAROL, "/client", {"clientId": "c" * 32})
app.spotify_people.save(CAROL, access="dpapi:CA", refresh="dpapi:CR", expires=9e9)
app.spotify_people.save(GUEST, access="dpapi:BA", refresh="dpapi:BR", expires=9e9)
st, d = post(OWNER, "/client", {"clientId": "0123456789ABCDEF0123456789abcdef"})
is_("the owner moves to another Spotify app: everyone through it signs in again", (st, app.SERVICES["spotify"].signed_in(), app.spotify_for(GUEST).signed_in()), (200, False, False))
is_("...but not someone with their own app", (app.spotify_for(CAROL).signed_in(), app.spotify_for(CAROL).connect().client_id), (True, "c" * 32))
post(CAROL, "/client", {"clientId": "d" * 32})
is_("changing her own app signs her out (her sign-in was through the old one)", (app.spotify_for(CAROL).signed_in(), get(CAROL)[1]["clientId"]), (False, "d" * 32))
is_("the grant is one there is, and the page is told", ("spotify" in app.GRANTS, app.can_info(GUEST)["spotify"], app.can_info(NOBODY)["spotify"]),
    (True, True, False))
is_("one Services tab for them all, and Spotify playlists can be pinned", ("svc" in Prefs.TABS, "spotify" in Prefs.TABS, bool(Prefs.PIN.fullmatch("spotify:" + own))),
    (True, False, True))
prefs = Prefs(os.path.join(tmp, "prefs.json"))
prefs.update("u1", {"tabs": ["ytm", "play", "tidal", "edit", "spotify"]})
# ("edit" was the Editor's own tab until 2026-11-18, now Edit Mode: dropped from a saved order)
is_("a tab order from before Services: Services where the first service was", prefs.get("u1")["tabs"], ["svc", "play", "lib", "books"])
prefs.update("u1", {"tabs": ["play", "lib", "books", "edit", "svc"]})
is_("...and the Editor's old tab is dropped, leaving the usual order", prefs.get("u1")["tabs"], None)
prefs.update("u1", {"tabsOff": ["svc", "lib", "lib"]})
is_("hidden tabs: kept in the usual order, once each", prefs.get("u1")["tabsOff"], ["lib", "svc"])
prefs.update("u1", {"tabsOff": ["tidal", "ytm"]})
is_("...an old service tab's name hides Services", prefs.get("u1")["tabsOff"], ["svc"])
for wrong in (["play", "lib", "books", "edit", "svc"], ["nope"], "lib", [3]):
    try:
        prefs.update("u1", {"tabsOff": wrong})
        bad.append(f"hidden tabs {wrong!r}: should have been refused")
    except ValueError:
        pass
is_("...all of them, or ones that aren't tabs: refused, nothing changed", prefs.get("u1")["tabsOff"], ["svc"])
prefs.update("u1", {"tabsOff": []})
is_("...none hidden is kept as none", prefs.get("u1")["tabsOff"], None)
is_("...and the usual order is kept as none", prefs.get("u1")["tabs"], None)

# a sign-in Spotify has ended: the playlist list is empty, not an error (the page says to sign in again)
app.SERVICES["spotify"].save(clientId="abcdef0123456789abcdef0123456789", access="dpapi:gone", refresh="dpapi:revoked", expires=0)
app.SERVICES["spotify"].cache["lists"] = None
is_("signed out on Spotify's side: no playlists, no error", get(OWNER, "/lists"), (200, []))

# ---------------------------------------------------------------- Find Missing Songs (findmissing.py, 2026-12-18)
# (only for those allowed to download: Guest has the Spotify grant alone, so nothing is offered or let through)
st, d = get(GUEST)
is_("the page is told: no Find Missing choices without a download grant", (st, (d.get("find") or {}).get("choices")), (200, []))
is_("...turning it on refused", post(GUEST, "/find", {"key": "from:pl1", "source": "ytm"})[0], 403)
is_("...and Find Now refused", post(GUEST, "/find/now", {"key": "from:pl1"})[0], 400)
is_("...and Download on a found song refused (nothing offered there)", post(GUEST, "/find/download", {"key": "from:pl1", "songs": ["x"]})[0], 400)
is_("someone without Spotify can't reach it", post(NOBODY, "/find", {"key": "from:pl1", "source": "ytm"})[0], 403)
GRANTED[GUEST] |= {"ytm.search", "ytm.download"}
_ytdlp = app._ytdl_tools.ytdlp
app._ytdl_tools.ytdlp = lambda: "yt-dlp.exe"          # (a stand-in: nothing is run)
try:
    st, d = get(GUEST, "/find")
    is_("given YouTube Music downloads: only that offered (no Tidal without tidal.download)", (st, d.get("choices")), (200, ["ytm"]))
    is_("...Tidal still refused", post(GUEST, "/find", {"key": "from:pl1", "source": "tidal"})[0], 403)
    is_("...a playlist not brought back to Plex: refused", post(GUEST, "/find", {"key": "from:pl1", "source": "ytm"})[0], 400)
    is_("...nothing kept", app.spotify_for(GUEST).find.settings(), {})
finally:
    app._ytdl_tools.ytdlp = _ytdlp
    GRANTED[GUEST] -= {"ytm.search", "ytm.download"}

srv.shutdown()
print("spotify ok" if not bad else "FAILED:\n" + "\n".join(bad))
sys.exit(1 if bad else 0)
