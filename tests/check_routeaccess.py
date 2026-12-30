"""Offline: who can reach which of the server's routes (audit 2026-11-20). Through a throwaway copy of the app on a
free port, with a temp data folder (tests/_isolate.py) and a stand-in for Plex: nothing real is read or written.

Every route in app.py's API_ROUTES has a sample request below, and says whether it's the owner's only. A route added
to app.py without one here fails this check, so each new route is looked at once. Then each sample is sent as:
  (a) nobody signed in                     -> 401, except OPEN_API and PARTY_OPEN
  (b) someone signed in who isn't the owner -> 403 for every owner-only route, and for the owner-only parts
      inside the big handlers (INNER: Tidarr's, Books' and the services' set-up), allowed everything or nothing
  (c) a party guest (the party cookie)     -> 401 outside the party; inside it, only PARTY_GUEST
  (d) an API key of each scope             -> refused everywhere but that scope's API_KEY_PATHS
The tables themselves (OPEN_API, PARTY_OPEN, PARTY_GUEST, API_KEY_PATHS) are written out here too, so widening one
fails until this file is changed to match. Also: the app's own files can't be left by ../ (404, never 500); a write
without the X-PPE header is a 403; starting a Plex sign-in is limited per address (one address limited, another not).

    python tests\\run_all.py routeaccess
"""
import http.client
import json
import os
import re
import sys
import threading
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import auth as auth_mod  # noqa: E402
from auth import OWNER  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


# ---------------------------------------------------------------- what's expected (written out, on purpose)
O = True    # the owner's only
SAMPLES = [  # (method, path with its query, owner only?): one or more for every API_ROUTES entry
    ("GET", "/api/services", O), ("GET", "/api/status", False), ("GET", "/api/server/restart", O),
    ("GET", "/api/stormlight", O), ("POST", "/api/stormlight", O), ("GET", "/api/marquee", O), ("POST", "/api/marquee", O),   # (Services › StormLight, 22 Dec 2026)
    ("POST", "/api/server/restart", O), ("GET", "/api/server/update", O), ("POST", "/api/server/update", O),
    ("GET", "/api/library/duplicates", O), ("POST", "/api/library/reveal", O), ("POST", "/api/library/refresh", False),
    # (songs deleted from the library, 19 Dec 2026: deleted.py; tests/check_deleted.py has what each does)
    ("POST", "/api/library/delete/look", O), ("POST", "/api/library/delete", O),
    ("GET", "/api/library/deleted", O), ("POST", "/api/library/deleted", O),
    ("GET", "/api/playlists", False), ("GET", "/api/prefs", False), ("GET", "/api/push/config", False),
    ("POST", "/api/push/register", False), ("POST", "/api/push/forget", False), ("GET", "/api/notify", False),
    ("GET", "/api/push/setup", O), ("POST", "/api/push/setup", O),   # (Settings › Services › Push Notifications)
    ("GET", "/api/nowart/123", False), ("GET", "/api/sessions", False), ("GET", "/api/owner-pin", True), ("POST", "/api/owner-pin", True), ("GET", "/api/my-pin", False), ("POST", "/api/my-pin", False), ("GET", "/api/tvsetup/waiting", False), ("POST", "/api/tvsetup/claim", False), ("GET", "/api/tvsetup/status", False), ("POST", "/api/tvlook/set", False), ("GET", "/api/apikeys", False),
    ("POST", "/api/apikeys", False), ("POST", "/api/apikeys/revoke", False),
    ("GET", "/api/apikeys/homeassistant.zip", False), ("POST", "/api/sessions/end", False),
    ("POST", "/api/watch/session", False), ("GET", "/api/playlists/123", False),
    ("POST", "/api/playlists/123/tidal", False), ("POST", "/api/playlists/123/tidal/remove", False), ("POST", "/api/playlists/123/ytm", False),
    ("POST", "/api/playlists/details", False), ("POST", "/api/playlists/delete", False),
    ("POST", "/api/playlists/having", False), ("POST", "/api/queues/forget", False), ("POST", "/api/queues", False),
    ("GET", "/api/queues", False), ("GET", "/api/queues/q1a", False), ("GET", "/api/shares", False),
    ("GET", "/api/link-place", False), ("POST", "/api/link-preview", False), ("POST", "/api/radio", False),
    ("GET", "/api/recent", O), ("GET", "/api/foryou", False), ("GET", "/api/foryou/mix", False),
    ("GET", "/api/foryou/year", False), ("GET", "/api/tidal-link", False), ("POST", "/api/shares", False),
    ("POST", "/api/foryou/yeartold", False),   # (December's "Your Year Is Ready", once a person: 29 Dec 2026)
    ("POST", "/api/shares/leave", False), ("GET", "/api/search", False), ("POST", "/api/duplicates", False),
    ("GET", "/api/folders", O), ("POST", "/api/folders", O), ("GET", "/api/musiclibraries", O), ("POST", "/api/musiclibraries", O), ("GET", "/api/netfolder", O), ("POST", "/api/netfolder", O), ("GET", "/api/playlist-backups", O),
    ("POST", "/api/playlist-backups", O), ("POST", "/api/playlist-backups/run", O), ("GET", "/api/backups", False),
    ("POST", "/api/import", False), ("GET", "/api/app/android", False), ("GET", "/api/app/android.apk", False),
    ("GET", "/api/app/watch", False), ("GET", "/api/app/watch.apk", False), ("GET", "/api/app/windows", False),
    ("GET", "/api/app/windows.exe", False), ("GET", "/api/app/windows-setup.exe", False),
    ("GET", "/api/app/linux", False), ("GET", "/api/app/linux/appimage-x64", False),   # (the Linux app, 27 Dec 2026)
    ("GET", "/api/browse/artists", False), ("GET", "/api/browse/search", False),
    ("GET", "/api/browse/album/123", False), ("GET", "/api/edit/image", O), ("GET", "/api/edit/providers", O),
    ("POST", "/api/edit/providers", O), ("POST", "/api/edit/lookup/123", O), ("POST", "/api/edit/bulk/123", O),
    ("GET", "/api/edit/item/123", O), ("POST", "/api/edit/item/123", O), ("GET", "/api/streamkey", False),
    # (lent songs, 5 Dec 2026: lent.py; tests/check_lent.py has what each does)
    ("POST", "/api/lent/offer", False), ("POST", "/api/lent/done", False), ("GET", "/api/lent/wanted?wait=0", False),
    ("GET", "/api/lent/abcdefghijklmnopqrstuv", False), ("POST", "/api/lent/abcdefghijklmnopqrstuv", False),
    ("DELETE", "/api/lent/abcdefghijklmnopqrstuv", False),
    ("GET", "/api/home/secret", False), ("GET", "/api/stream/abs-1-li_1", False),
    ("GET", "/api/track/abs-1-li_1", False), ("GET", "/api/vizpcm/123", False), ("GET", "/api/vizlevels/123", False),
    ("GET", "/api/stream/123", False), ("GET", "/api/videos/songs", False), ("GET", "/api/videos/all", False), ("GET", "/api/videos/123", False),
    ("GET", "/api/video/1/2/hls/start.m3u8", False), ("GET", "/api/video/1/2/align/3", False), ("GET", "/api/video/1/2", False),
    ("GET", "/api/info/123", False), ("POST", "/api/lyrics/123/find", False), ("GET", "/api/track/123", False),
    ("POST", "/api/scrobble", False), ("POST", "/api/diag", False), ("POST", "/api/timeline", False),
    ("GET", "/api/thumb?p=123", False), ("GET", "/api/thumb?a=abs-li_1", False), ("GET", "/api/thumb?a=123", False),
    ("GET", "/api/player", False), ("POST", "/api/play", O), ("GET", "/api/activity", False),
    ("GET", "/api/dashboard", O), ("POST", "/api/dashboard", O), ("GET", "/api/guide", False),
    ("GET", "/api/dashboard/services", O), ("GET", "/api/books", False),
    ("POST", "/api/people/refresh", O), ("POST", "/api/people/apikeys/wipe", O), ("GET", "/api/people", O),
    ("POST", "/api/people", O), ("GET", "/api/follow", False), ("GET", "/api/tidarr", False),
    ("GET", "/api/tidal/lists", False), ("POST", "/api/apply", False),
    ("GET", "/api/ytmfind?q=ab", False), ("GET", "/api/ytdl", False), ("POST", "/api/drops/seen", False),
    # (music videos from YouTube Music, 16 Dec 2026: ytvideo.py)
    ("POST", "/api/ytdl/videos", False), ("GET", "/api/ytmfind/videos/name?n=ab", False), ("GET", "/api/ytmfind/videos/artist/1", False),
    # (Download All Videos on an artist's own YouTube Music page, 30 Dec 2026)
    ("GET", "/api/ytmfind/videos/channel/UC" + "a" * 22 + "?n=ab", False),
    # (Pay Back on Tidal, 5 Dec 2026: tidalmirror.py; the helper's and the tray's own are MIRROR_API, below)
    ("GET", "/api/tidalmirror", O), ("POST", "/api/tidalmirror", O),
    # (added 7-11 Dec without samples; audit 2026-12-11: poster artists, Identify Song, the year video, Settings › Genres)
    ("GET", "/api/playlists/123/artists", False), ("GET", "/api/recognise", False), ("POST", "/api/recognise", False),
    ("POST", "/api/recognise/on", False), ("POST", "/api/recognise/forget", False), ("GET", "/api/foryou/video", False),
    ("POST", "/api/foryou/video", False), ("GET", "/api/foryou/video/file?y=2026", False), ("GET", "/api/genres", O),
    ("GET", "/api/foryou/auto", O), ("POST", "/api/foryou/auto", O), ("GET", "/api/genres/albums", O),
    ("POST", "/api/genres/remove", O), ("POST", "/api/genres/putback", O),
    # (Rip CD in the Windows app, 18 Dec 2026: ripcd.py; the rip grants are checked inside _api_rip)
    ("GET", "/api/rip", False), ("POST", "/api/rip/owned", False), ("GET", "/api/rip/accuraterip?tracks=x", False), ("GET", "/api/rip/offset", False),
    # (added 12-18 Dec without samples; audit 2026-12-18: Top Tracks, and the delete-on-both-sides job the page follows)
    ("GET", "/api/browse/artist/123/top", False), ("GET", "/api/playlists/delete/0123456789ab", False),
    # (an artist's page: only their music searched, and YouTube Music's own artist pages, 27 Dec 2026)
    ("GET", "/api/browse/artist/123/find?q=ab", False), ("GET", "/api/tidarr/artistfind?id=1&q=ab", False),
    ("GET", "/api/ytmfind/channel/UC0123456789012345678901", False), ("GET", "/api/ytmfind/channel/UC0123456789012345678901/find?q=ab", False),
    # (Thunderstorm's own pictures, 26 Dec 2026: stormpics.py. The Custom ones are the owner's to change and anyone's to
    # see; rtc is each person's own devices finding their linked folder. And the AI helper, the owner's: aihelp.py)
    ("GET", "/api/stormpics", False), ("POST", "/api/stormpics/upload", O), ("POST", "/api/stormpics/replace", O),
    ("POST", "/api/stormpics/edit", O), ("POST", "/api/stormpics/order", O), ("POST", "/api/stormpics/delete", O),
    ("POST", "/api/stormpics/ai", O), ("GET", "/api/stormpics/rtc/hosts", False), ("GET", "/api/stormpics/rtc/inbox?wait=0", False),
    ("POST", "/api/stormpics/rtc/host", False), ("POST", "/api/stormpics/rtc/bye", False), ("POST", "/api/stormpics/rtc/send", False),
    ("GET", "/api/aihelper", O), ("POST", "/api/aihelper", O), ("POST", "/api/aihelper/test", O), ("POST", "/api/aihelper/forget", O),
    ("POST", "/api/aihelper/models", O), ("POST", "/api/aihelper/check", O), ("POST", "/api/aihelper/switch", O), ("POST", "/api/aihelper/seen", O),
    # (Install on Android TV, 27 Dec 2026: tvinstall.py; tests/check_tvinstall.py has what each does)
    ("GET", "/api/tvinstall", O),
    *[("POST", "/api/tvinstall/" + a, O) for a in ("find", "pair", "install", "adb", "adbpath", "adbremove")],
    # (the Samsung TV app, 27 Dec 2026: samsungtv.py, tvrelay.py. The state, Update and Check aren't flagged because a
    # "tvapps" key's person needn't be the owner, but signed in they're the owner's only: INNER, below. tvapp/ is for
    # people with the "tvapp" grant, checked inside: (b2), below)
    ("GET", "/api/samsungtv", False), ("POST", "/api/samsungtv/update", False), ("POST", "/api/samsungtv/check", False),
    *[("POST", "/api/samsungtv/" + a, O) for a in ("find", "findstop", "tizen", "tizenremove", "tizenpath", "certs", "profile",
                                                   "forgetprofile", "addtv", "edittv", "removetv", "auto")],
    ("GET", "/api/tvapp/launcher", False), ("GET", "/api/tvapp/relay/next", False), ("POST", "/api/tvapp/relay/state", False),
    # (Move StormAmp, 30 Dec 2026: moving.py, transfer.py)
    ("GET", "/api/move", O), ("POST", "/api/move", O), ("GET", "/api/move/sizes", O), ("GET", "/api/move/check", O),
]
REMOTE = [("POST", "/api/remote/state"), ("GET", "/api/remote/continue"), ("POST", "/api/remote/continue"),
          ("POST", "/api/remote/continue/forget"), ("POST", "/api/remote/bye"), ("GET", "/api/remote/wait"),
          ("GET", "/api/remote/poll"), ("GET", "/api/remote/devices"), ("GET", "/api/remote/queue?id=tv-1"),
          ("POST", "/api/remote/command"), ("GET", "/api/remote/playlists"), ("GET", "/api/remote/playlist"),
          ("GET", "/api/remote/find"), ("POST", "/api/remote/play")]
OPEN_API = {"/api/session", "/api/find", "/api/home/proof", "/api/logout", "/api/plex/start", "/api/plex/tvstart",
            "/api/plex/finish", "/api/plex/home", "/api/plex/home/face", "/api/plex/home/pick", "/api/stormlight/signin", "/api/marquee/signin", "/api/profiles", "/api/profiles/switch", "/api/profiles/forget",
            "/api/setup/start", "/api/setup/servers", "/api/setup/connect",
            "/api/setup/restore", "/api/setup/restore/upload",     # (only on a StormAmp nobody has set up: (a), below)
            "/api/tvsetup/wait", "/api/tvsetup/done", "/api/tvsetup/ticket", "/api/tvsetup/wrong", "/api/tvsetup/finish",
            "/api/tvlook"}
PARTY_OPEN = {("POST", "/api/party/join"), ("GET", "/api/party/at")}
PARTY_GUEST = PARTY_OPEN | {("GET", "/api/party/view"), ("GET", "/api/party/poll"), ("GET", "/api/party/search"),
                            ("GET", "/api/party/cover"), ("GET", "/api/party/face"), ("POST", "/api/party/add"),
                            ("POST", "/api/party/remove"), ("POST", "/api/party/leave")}
PARTY_HOST = {("POST", "/api/party/start"), ("POST", "/api/party/end"), ("POST", "/api/party/device"),
              ("POST", "/api/party/save"), ("POST", "/api/party/settings"), ("POST", "/api/party/kick"),
              ("GET", "/api/party/list")}
_read = {("GET", "/api/remote/devices"), ("GET", "/api/remote/queue"), ("GET", "/api/thumb"), ("GET", "/api/recent")}
_control = _read | {("POST", "/api/remote/command")}
KEY_PATHS = {"read": _read, "control": _control,
             "play": _control | {("GET", "/api/remote/playlists"), ("GET", "/api/remote/playlist"),
                                 ("GET", "/api/remote/find"), ("POST", "/api/remote/play")},
             # (27 Dec 2026: the Samsung TV app's state, Update and Check, and none of the players' routes)
             "tvapps": {("GET", "/api/samsungtv"), ("POST", "/api/samsungtv/update"), ("POST", "/api/samsungtv/check")}}

# ---------------------------------------------------------------- the tables are as written here
check("OPEN_API is exactly the list here", app.OPEN_API == OPEN_API, sorted(app.OPEN_API ^ OPEN_API))
check("PARTY_OPEN is exactly the list here", app.PARTY_OPEN == PARTY_OPEN, sorted(app.PARTY_OPEN ^ PARTY_OPEN))
check("PARTY_GUEST is exactly the list here", app.PARTY_GUEST == PARTY_GUEST, sorted(app.PARTY_GUEST ^ PARTY_GUEST))
check("API_KEY_PATHS has the scopes here, and no others", set(app.API_KEY_PATHS) == set(KEY_PATHS) == set(auth_mod.API_SCOPES))
for sc in KEY_PATHS:
    check(f"API_KEY_PATHS[{sc!r}] is exactly the list here", app.API_KEY_PATHS.get(sc) == KEY_PATHS[sc],
          sorted((app.API_KEY_PATHS.get(sc) or set()) ^ KEY_PATHS[sc]))


def route_of(method, path):
    """The index in API_ROUTES that _route would use (the first that fits), or None."""
    u = urllib.parse.urlparse(path)
    p, q = u.path, urllib.parse.parse_qs(u.query)
    for i, (m, test, name, *owner) in enumerate(app.API_ROUTES):
        if m and m != method:
            continue
        hit = (p == test) if isinstance(test, str) else test.fullmatch(p) if isinstance(test, re.Pattern) else test(p, q)
        if hit:
            return i
    return None


hits = {}
for m, path, own in SAMPLES:
    i = route_of(m, path)
    hits.setdefault(i, []).append((m, path))
    if i is None:
        check(f"{m} {path} reaches a route", False)
        continue
    flagged = len(app.API_ROUTES[i]) > 3 and app.API_ROUTES[i][3] is True
    if flagged != own:
        check(f"{m} {path} ({app.API_ROUTES[i][2]}) is {'owner-only' if own else 'for everyone signed in'}, as here",
              False, f"API_ROUTES says {'owner-only' if flagged else 'everyone'}")
missing = [r[:3] for i, r in enumerate(app.API_ROUTES) if i not in hits]
check("every API_ROUTES entry has a sample here (a new route: add it, saying who may reach it)", not missing,
      [(m, t.pattern if isinstance(t, re.Pattern) else t if isinstance(t, str) else "f(p, q)", n) for m, t, n in missing])
check("every sample's owner-only flag agrees with API_ROUTES",
      all((len(app.API_ROUTES[route_of(m, p)]) > 3) == own for m, p, own in SAMPLES if route_of(m, p) is not None))


# ---------------------------------------------------------------- a throwaway server
class FakePlex:
    """Just enough of plex.py: the owner's server, and a person's view of it."""
    _token = "x"
    machine_id = "fake-machine"
    url = "http://127.0.0.1:9"

    def as_user(self, token):
        return self

    def music_sections(self):
        return [{"key": "1", "title": "Music"}]

    def thumb(self, path, size):
        return b"\x89PNG fake", "image/png"

    def playlists(self):
        return []

    def playlist_items(self, pid):
        return []

    def __getattr__(self, name):    # (anything else: a Plex that isn't answering, never a real one)
        def no(*a, **k):
            raise app.PlexError(f"not in this stand-in: {name}")
        return no


def _no_network(*a, **k):
    raise RuntimeError("check_routeaccess: plex.tv isn't asked anything here")


app.plexauth._call = _no_network
app.plexauth.new_pin = lambda cid, strong=True: {"id": 1, "code": "ABCD"}
app.LAN = True                          # (sign-in needed, as on the owner's server; --local would let anyone in)
app.plex = FakePlex()
app._load_library = lambda force=False: None
FRIEND = "plex:77"
app.users.save(FRIEND, "Test Friend", None, "friend-token")
app._checked[FRIEND] = time.time() + 10 ** 6       # (their access to the server: not rechecked here)
# (Books' sign-ins are made in main(), as the server starts: without this, /api/books was a NameError here - a 500 the
# check passed over, audit 2026-12-11. Test-only: the real server always runs main() before it answers anything)
app.books = app.audiobooks.Books(os.path.join(app.DATA, "books.json"), app.books_url)
srv = _isolate.serve(app)         # (bound on a port the system picks: no other program can take it first)
PORT = app.PORT


def call(method, path, cookie=None, key=None, ppe=True, host=None, ip=None, party=None, body=None):
    h = {"Content-Type": "application/json"}
    if ppe:
        h["X-PPE"] = "1"
    cookies = []
    if cookie:
        cookies.append(f"{auth_mod.COOKIE}={cookie}")
    if party:
        cookies.append(f"{app.PARTY_COOKIE}={party}")
    if cookies:
        h["Cookie"] = "; ".join(cookies)
    if key:
        h["Authorization"] = "Bearer " + key
    if host:
        h["Host"] = host
    if ip:
        h["X-Real-IP"] = ip
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=30)
    try:
        c.request(method, path, body=(json.dumps(body).encode() if body is not None else b"{}") if method == "POST" else None,
                  headers=h)
        r = c.getresponse()
        body = r.read()
    finally:
        c.close()
    try:
        err = (json.loads(body) or {}).get("error") if body[:1] == b"{" else None
    except ValueError:
        err = None
    return r.status, err, body


def key_refused(st, err):
    """Turned away by _guard for being an API key (its three answers), not by the route itself."""
    return st == 401 or (st == 403 and err is not None and (err == "An API key can't reach that"
                                                            or err.startswith("This key can")))


PARTY_ALL = sorted(PARTY_GUEST | PARTY_HOST)
EVERY = [(m, p) for m, p, _ in SAMPLES] + REMOTE

# (a) nobody signed in
bad = [(m, p, st, e) for m, p in EVERY for st, e, _ in [call(m, p)] if st != 401]
check("(a) nobody signed in: every route and every remote one is a 401", not bad, bad)
bad = [(m, p, st, e) for m, p in PARTY_ALL if (m, p) not in PARTY_OPEN for st, e, _ in [call(m, p)] if st != 401]
check("(a) ...and every party route but the open ones", not bad, bad)
bad = [(m, p, st, e) for m, p in sorted(PARTY_OPEN) for st, e, _ in [call(m, p)] if st in (401, 403)]
check("(a) the open party routes are open (joining by link)", not bad, bad)
bad = [(p, st) for p in ("/api/session", "/api/find") for st, _, _ in [call("GET", p)] if st != 200]
check("(a) OPEN_API answers without a sign-in (/api/session, /api/find)", not bad, bad)
bad = [(m, p, st, e) for m, p in (("GET", "/api/setup/restore"), ("POST", "/api/setup/restore"), ("POST", "/api/setup/restore/upload"))
       for st, e, _ in [call(m, p)] if st != 409 or "set up already" not in str(e)]
check("(a) bringing another computer's StormAmp here: refused once this one is set up", not bad, bad)

# Pay Back on Tidal's helper (tidalmirror.py): no sign-in, but only from this PC itself and only with the key that's
# in the data folder. Never with no key or a wrong one, never through the proxy, never with an API key.
MIRROR_API = {"/api/tidalmirror/next", "/api/tidalmirror/said", "/api/tidalmirror/show", "/api/tidalmirror/resume",
              "/api/tidalmirror/beat"}
check("MIRROR_API is exactly the list here", app.MIRROR_API == MIRROR_API, sorted(app.MIRROR_API ^ MIRROR_API))


def mirror_call(method, path, key, ip=None, ppe=True, bearer=None, host=None):
    h = {"Content-Type": "application/json"}
    if host:
        h["Host"] = host
    if ppe:
        h["X-PPE"] = "1"
    if key is not None:
        h["X-StormAmp-Mirror"] = key
    if ip:
        h["X-Real-IP"] = ip
    if bearer:
        h["Authorization"] = "Bearer " + bearer
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=30)
    try:
        c.request(method, path, body=b'{"state": "idle"}' if method == "POST" else None, headers=h)
        r = c.getresponse()
        return r.status, r.read()
    finally:
        c.close()


mk = app.mirror.key()
MIRROR_CALLS = (("GET", "/api/tidalmirror/next"), ("POST", "/api/tidalmirror/said"), ("POST", "/api/tidalmirror/show"),
                ("POST", "/api/tidalmirror/resume"), ("POST", "/api/tidalmirror/beat"))
bad = [(m, p, k, st) for m, p in MIRROR_CALLS
       for k in (None, "", "wrong", mk[:-1]) for st, _ in [mirror_call(m, p, k)] if st != 403]
check("the Tidal helper's routes: no key or a wrong one is a 403", not bad, bad)
st, b = mirror_call("GET", "/api/tidalmirror/next", mk)
check("...with the key, from this PC: the order", st == 200 and b"\"order\"" in b, (st, b[:200]))
st, _ = mirror_call("POST", "/api/tidalmirror/said", mk)
check("...and it can say how it's going", st == 200, st)
st, _ = mirror_call("POST", "/api/tidalmirror/said", mk, ppe=False)
check("...a write still needs X-PPE", st == 403, st)
st, _ = mirror_call("POST", "/api/tidalmirror/beat", mk)
check("...and beat (Live Check)", st == 200, st)
st, _ = mirror_call("GET", "/api/tidalmirror/beat", mk)
check("...beat only by POST", st == 405, st)
# (the tray icon's Show Tidal Window)
_was_on = app.mirror.on
app.mirror.on = False
st, b = mirror_call("POST", "/api/tidalmirror/show", mk)
check("...the tray's Show Tidal Window, turned off: says to turn it on", st == 409 and b"Turn it on" in b, (st, b[:200]))
app.mirror.on = True
shown = app.mirror.show
st, _ = mirror_call("POST", "/api/tidalmirror/show", mk)
check("...turned on: the window's asked for", (st, app.mirror.show) == (200, shown + 1), (st, app.mirror.show))
st, _ = mirror_call("GET", "/api/tidalmirror/show", mk)
check("...only by POST", st == 405, st)
app.mirror.hold()
st, b = mirror_call("POST", "/api/tidalmirror/resume", mk)
got = (st, json.loads(b).get("resumed"), app.mirror.held)
check("the tray's Resume: held, then not", got == (200, True, None), got)
st, b = mirror_call("POST", "/api/tidalmirror/resume", mk)
got = (st, json.loads(b).get("resumed"))
check("...not held: says so", got == (200, False), got)
app.mirror.on = _was_on
_was_public = app.public
app.public = lambda: {"host": "music.example.com", "proxy": "127.0.0.1"}     # (as if the proxy were what's asking)
try:
    bad = [(m, p, st) for m, p in MIRROR_CALLS
           for st, _ in [mirror_call(m, p, mk, ip="203.0.113.5", host="music.example.com")] if st != 403]
finally:
    app.public = _was_public
check("...never through the proxy, even with the key", not bad, bad)
st, _ = mirror_call("GET", "/api/tidalmirror/next", mk, bearer="not-a-key")
check("...an API key never reaches them", st in (401, 403), st)

# (b) someone who isn't the owner
friend = app.auth.new_session(FRIEND)
st, err, _ = call("GET", "/api/status", cookie=friend)
check("(b) the friend's session works (a route for everyone)", st == 200, (st, err))
# (the guides' pictures, 26 Dec 2026: anyone signed in, and only what's in docs/screenshots)
st, err, b = call("GET", "/api/guide", cookie=friend)
pics = json.loads(b).get("pictures") or {}
check("the guide says which pictures this server has, with their sizes",
      "setup-server.png" in pics and all(len(s) == 2 and min(s) > 0 for s in pics.values()), pics)
st, err, b = call("GET", "/api/guide?picture=setup-server.png", cookie=friend)
check("...and gives them to someone signed in", st == 200 and b.startswith(b"\x89PNG"), (st, err))
st, err, _ = call("GET", "/api/guide?picture=setup-server.png")
check("...not to anyone else", st == 401, (st, err))
bad = [(n, st) for n in ("../../settings.json", "..%2F..%2FREADME.md", "how-it-fits.svg", "gone.png", "C:/x.png", "")
       for st, _, _ in [call("GET", "/api/guide?picture=" + n + "&doc=README.md", cookie=friend)] if n and st != 404]
check("...and nothing but those", not bad, bad)
# (a Thunderstorm Custom picture's own file, outside /api/: signed in only. There's none here, so 404 is past the door)
pic = "/stormpics/0123456789-0123456789.webp"
st, _, _ = call("GET", pic)
check("a Custom picture's file: not to anyone who isn't signed in", st == 401, st)
st, _, _ = call("GET", pic, cookie=friend)
check("...someone signed in is let past", st == 404, st)
bad = [(m, p, st, e) for m, p, own in SAMPLES if own for st, e, _ in [call(m, p, cookie=friend)] if st != 403]
check("(b) a non-owner gets a 403 from every owner-only route", not bad, bad)

# (b2) the owner-only parts inside the big handlers, which API_ROUTES can't flag (audit 2026-11-27 L9): Tidarr's
# set-up and upkeep (_api_tidarr), Audiobookshelf's, the transcriber's and the Libation helper's set-up
# (_books_routes), the services' own app/client set-up (_service_routes). Refused to someone with nothing allowed,
# and still refused once they're allowed everything Settings › People can give.
INNER = [  # (method, path, body)
    ("GET", "/api/tidarr", None), ("POST", "/api/tidarr/setup", {"url": "http://127.0.0.1:9", "key": "0" * 64}),
    ("POST", "/api/tidarr/forget", None), ("GET", "/api/tidarr/videos/status", None),
    ("POST", "/api/tidarr/videos/scan", None), ("GET", "/api/tidarr/videos/nfo", None),
    ("POST", "/api/tidarr/videos/nfo", None), ("GET", "/api/tidarr/atmos", None), ("POST", "/api/tidarr/atmos", None),
    ("POST", "/api/tidarr/atmos/run", None), ("POST", "/api/tidarr/videos/move", {"paths": []}),
    ("POST", "/api/books/setup", {"url": "http://127.0.0.1:9"}), ("POST", "/api/books/forget", None),
    ("GET", "/api/books/transcriber", None), ("POST", "/api/books/transcriber", {"forget": True}),
    ("POST", "/api/books/audible", {"forget": True}), ("POST", "/api/books/audible/check", {"all": True}),
    ("POST", "/api/books/audible/link", {"do": "assign", "uid": FRIEND, "account": "x@example.test"}),
    ("POST", "/api/books/readalong/li_1", {"do": "remove"}),
    ("POST", "/api/tidal/client", {"clientId": "abcdefgh12345678"}), ("GET", "/api/tidal/client", None),
    ("POST", "/api/ytm/client", None), ("POST", "/api/ytm/window/start", None), ("POST", "/api/ytm/window/signout", None),
    # (YouTube Music downloads' set-up: never /install here, which would reach GitHub if it weren't refused)
    ("GET", "/api/ytdl", None), ("POST", "/api/ytdl/settings", {"format": "flac"}), ("POST", "/api/ytdl/update", None),
    ("POST", "/api/ytdl/login", {"forget": True}),
    # (the Samsung TV app's page on this server: not theirs even with the "tvapp" grant, which is for their own computer's)
    ("GET", "/api/samsungtv", None), ("POST", "/api/samsungtv/update", None), ("POST", "/api/samsungtv/check", None),
]


def inner_refused(label):
    bad = [(m, p, st, e) for m, p, b in INNER for st, e, _ in [call(m, p, cookie=friend, body=b)] if st != 403]
    check(f"(b2) {label}: a 403 from every owner-only part inside a handler", not bad, bad)


inner_refused("nothing allowed")
# (the TV app's files and the relay to someone's own computer: only with the "tvapp" grant; and a "tvapps" key is no way
# round it, for someone allowed API keys but not that)
TVAPP = [("GET", "/api/tvapp/launcher"), ("GET", "/api/tvapp/relay/next"), ("POST", "/api/tvapp/relay/state")]
bad = [(m, p, st, e) for m, p in TVAPP for st, e, _ in [call(m, p, cookie=friend)] if st != 403]
check("(b2) without the tvapp grant: a 403 from the TV app's files and its relay", not bad, bad)
app.auth.save_setting("grants", {FRIEND: ["apikeys"]})
k = app.auth.new_api_key(FRIEND, "test friend tvapps", "tvapps")
bad = [(m, p, st, e) for m, p in sorted(KEY_PATHS["tvapps"]) for st, e, _ in [call(m, p, key=k, ppe=False)] if st != 403]
check("(b2) ...and from everything a tvapps key of theirs asks", not bad, bad)
app.auth.save_setting("grants", {FRIEND: list(app.GRANTS)})
inner_refused("everything allowed")
# (and those grants do let them past the same handlers' doors, so the 403s above are the owner checks, not the grants)
let = [("GET", "/api/tidarr/search?q=ab"), ("GET", "/api/books"), ("POST", "/api/ytdl/states"), ("GET", "/api/rip"),
       ("GET", "/api/tvapp/launcher"), ("POST", "/api/tvapp/relay/state")]   # (not /api/ytmfind: that would ask YouTube Music)
bad = [(m, p, st, e) for m, p in let for st, e, _ in [call(m, p, cookie=friend)] if st == 403 or st >= 500]
check("(b2) ...while the parts those grants are for aren't refused (nor fall over)", not bad, bad)
app.auth.save_setting("grants", None)

# (b3) a song waiting to go in a playlist (tidalwait.py) is let go only by someone who could change that playlist
# (audit 2026-11-30, 15: anyone signed in who knew its waiting id could remove it from another person's playlist)
OWN = "4321"                            # (a playlist of the owner's, not shared: the friend's Plex has never heard of it)


class FriendsPlex(FakePlex):
    def playlist(self, pid):
        raise app.PlexError("Not found", 404)


FakePlex.playlist = lambda self, pid: {"id": pid, "title": "The Owner's", "smart": False}
FakePlex.as_user = lambda self, token: FriendsPlex()
item = app.tidal_waiting.add(OWNER, OWN, {"id": "42", "title": "Song", "artist": "X", "album": "Y", "duration": 1}, None, 0)
st, err, _ = call("POST", f"/api/playlists/{OWN}/tidal/remove", cookie=friend, body={"id": item["id"]})
check("(b3) someone else's waiting song can't be removed by its id alone", st == 404 and
      [x["id"] for x in app.tidal_waiting.for_playlist(OWN)] == [item["id"]], (st, err, app.tidal_waiting.for_playlist(OWN)))
st, err, _ = call("POST", f"/api/playlists/{OWN}/tidal/remove", cookie=app.auth.new_session(OWNER), body={"id": item["id"]})
check("(b3) ...the playlist's own person can", st == 200 and app.tidal_waiting.for_playlist(OWN) == [], (st, err))
# ...someone it's shared with to change can too (as its owner's Plex), one it's shared with to listen to can't; and
# whoever added a waiting song can always take it back, though the playlist can't be reached by them any more -
# deleted, no longer shared, Plex not answering (the review of that fix, 30 Nov: nobody could remove such a one)
_mode, _owner, shared_as = app.shares.mode, app.shares.owner, {}
app.shares.mode = lambda pid, uid: shared_as.get((str(pid), uid)) or _mode(pid, uid)
app.shares.owner = lambda pid: OWNER if str(pid) == OWN else _owner(pid)
item = app.tidal_waiting.add(OWNER, OWN, {"id": "43", "title": "Song", "artist": "X", "album": "Y", "duration": 1}, None, 0)
shared_as[(OWN, FRIEND)] = "read"
st, err, _ = call("POST", f"/api/playlists/{OWN}/tidal/remove", cookie=friend, body={"id": item["id"]})
check("(b3) shared with them to listen to only: can't remove its waiting song", st == 403 and
      len(app.tidal_waiting.for_playlist(OWN)) == 1, (st, err))
shared_as[(OWN, FRIEND)] = "full"
st, err, _ = call("POST", f"/api/playlists/{OWN}/tidal/remove", cookie=friend, body={"id": item["id"]})
check("(b3) shared with them with full rights: can", st == 200 and app.tidal_waiting.for_playlist(OWN) == [], (st, err))
mine = app.tidal_waiting.add(FRIEND, OWN, {"id": "44", "title": "Song", "artist": "X", "album": "Y", "duration": 1}, None, 0)
theirs = app.tidal_waiting.add(OWNER, OWN, {"id": "45", "title": "Song", "artist": "X", "album": "Y", "duration": 1}, None, 0)
shared_as.clear()                       # (no longer shared with the friend at all: their Plex says "not found")
st, err, _ = call("POST", f"/api/playlists/{OWN}/tidal/remove", cookie=friend, body={"id": theirs["id"]})
check("(b3) no longer shared: the owner's waiting song still can't be removed by them", st == 404 and
      len(app.tidal_waiting.for_playlist(OWN)) == 2, (st, err))
st, err, _ = call("POST", f"/api/playlists/{OWN}/tidal/remove", cookie=friend, body={"id": mine["id"]})
check("(b3) ...but the one they added themselves can", st == 200 and
      [x["id"] for x in app.tidal_waiting.for_playlist(OWN)] == [theirs["id"]], (st, err))
app.tidal_waiting.drop_playlist(OWN)
app.shares.mode, app.shares.owner = _mode, _owner
del FakePlex.playlist
FakePlex.as_user = lambda self, token: self

# (c) a party guest
app.remote.state(OWNER, {"id": "tv-1", "name": "Lounge TV", "kind": "tv", "state": {"playing": True}})
party = app.parties.start(OWNER, "Owner", "tv-1", "Lounge TV", "Friday", "link")
_, _, guest = app.parties.join(party["code"], None, "Pat")
check("(c) a guest has a party sign-in", bool(guest and app.parties.guest(guest)))
bad = [(m, p, st) for m, p in EVERY for st, _, _ in [call(m, p, party=guest)] if st != 401]
check("(c) a guest gets a 401 from every route outside the party", not bad, bad)
bad = [(m, p, st, e) for m, p in sorted(PARTY_HOST) for st, e, _ in [call(m, p, party=guest)] if st != 403]
check("(c) ...and a 403 from the host's party routes", not bad, bad)
bad = [(m, p, st, e) for m, p in sorted(PARTY_GUEST - {("POST", "/api/party/leave")})
       for st, e, _ in [call(m, p, party=guest)] if st == 401 or (st == 403 and e == "A party guest can't do that")]
check("(c) ...but reaches its own (PARTY_GUEST)", not bad, bad)
st, e, _ = call("POST", "/api/party/leave", party=guest)
check("(c) ...leaving too", st not in (401, 403), (st, e))

# (d) API keys, of each scope (the owner's: their own key reaches even the owner-only /api/recent)
KEYS = {sc: app.auth.new_api_key(OWNER, f"test {sc}", sc) for sc in KEY_PATHS}
OTHERS = sorted(PARTY_ALL) + [("GET", p) for p in sorted(OPEN_API)] + [("POST", p) for p in sorted(OPEN_API)]
for sc, k in KEYS.items():
    let = {(m, urllib.parse.urlparse(p).path) for m, p in EVERY + OTHERS} & KEY_PATHS[sc]
    wrong_in, wrong_out = [], []
    for m, p in EVERY + OTHERS:
        st, e, _ = call(m, p, key=k, ppe=False)
        allowed = (m, urllib.parse.urlparse(p).path) in KEY_PATHS[sc]
        if allowed and p.startswith("/api/thumb"):
            allowed = bool(re.fullmatch(r"/api/thumb\?a=\d+", p))     # (an album's cover only: app.py _guard)
        if allowed and key_refused(st, e):
            wrong_out.append((m, p, st, e))
        if not allowed and not key_refused(st, e):
            wrong_in.append((m, p, st, e))
    check(f"(d) a {sc!r} key reaches nothing else", not wrong_in, wrong_in)
    check(f"(d) a {sc!r} key does reach its {len(let)} routes", not wrong_out, wrong_out)

# ---------------------------------------------------------------- the app's own files, and writes
for p in ("/../app.py", "/%2e%2e/app.py", "/..%2fapp.py", "/.../x", "/static/../app.py", "/../../StormAmp/app.py"):
    st, _, body = call("GET", p)
    check(f"{p}: 404 (not the app's code, not a 500)", st == 404 and b"import " not in body, st)
st, err, _ = call("POST", "/api/status", cookie=friend, ppe=False)
check("a POST without the X-PPE header is a 403", st == 403 and "X-PPE" in (err or ""), (st, err))
st, err, _ = call("POST", "/api/plex/start", ppe=False)
check("...a sign-in's start too", st == 403, (st, err))

# ---------------------------------------------------------------- starting a sign-in: limited per address
app.auth.settings["public"] = {"host": "music.example.test", "proxy": "127.0.0.1"}   # (so X-Real-IP is believed)
app._pin_starts.clear()
app._pins.clear()
A, B = "198.51.100.10", "198.51.100.20"
got = [call("POST", "/api/plex/start", host="music.example.test", ip=A)[0] for _ in range(10)]
check("ten sign-ins started from one address", got == [200] * 10, got)
st, err, _ = call("POST", "/api/plex/start", host="music.example.test", ip=A)
check("the eleventh from it is a 429", st == 429, (st, err))
st, err, _ = call("POST", "/api/plex/start", host="music.example.test", ip=B)
check("...while another address still can", st == 200, (st, err))
app.auth.settings.pop("public", None)

srv.shutdown()
print(f"\n{'all good' if not fails else f'{fails} failed'}")
sys.exit(1 if fails else 0)
