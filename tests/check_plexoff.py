"""Offline: StormAmp with the Plex server off (2026-11-23). A throwaway copy of the app on a free port, a temp data
folder (tests/_isolate.py) and stand-ins for Plex: nothing real is read or written.

  - Plex never came up (a reboot before anyone signs in), and Plex stopping while StormAmp runs (a sign-out).
  - What doesn't need Plex carries on for people already signed in; sign-in, grants and owner-only rules still apply.
  - What needs Plex says so, and no sync can start. Plex being off signs nobody out; Plex saying "no access" still does.
  - The list of what works without Plex is written out here, so widening it fails until this file is changed too.

    python tests\\run_all.py plexoff
"""
import http.client
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402  (a temp data folder, no real Plex; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import auth as auth_mod  # noqa: E402
from auth import OWNER  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}", flush=True)


FREE = {"_api_status", "_api_services", "_api_server_restart", "_api_server_update", "_api_prefs", "_api_push_config",
        "_api_push_register", "_api_push_forget", "_api_notify", "_api_sessions", "_api_sessions_end",
        "_api_queues_forget", "_api_queues_keep", "_api_queues_list", "_api_queues_one", "_api_streamkey",
        "_api_home_secret", "_api_book_stream", "_api_book_track", "_api_thumb_book", "_api_books", "_api_diag",
        "_api_activity", "_api_dashboard", "_api_dashboard_services", "_api_guide", "_api_follow",
        # (Thunderstorm's own pictures and the AI helper, 26 Dec 2026; Move StormAmp, 30 Dec: none of them asks Plex)
        "_api_stormpics", "_api_stormpics_upload", "_api_stormpics_edit", "_api_stormpics_ai", "_api_stormpics_rtc",
        "_api_aihelper", "_api_move"}
check("what works without Plex is exactly the list here", app.PLEX_FREE == FREE, sorted(app.PLEX_FREE ^ FREE))

# (what must wait for Plex: reads of the library, every change to it, and every sync)
NEEDS_PLEX = [("GET", "/api/playlists"), ("GET", "/api/playlists/123"), ("POST", "/api/apply"), ("GET", "/api/stream/123"),
              ("POST", "/api/playlists/delete"), ("POST", "/api/scrobble"), ("GET", "/api/thumb?a=123"),
              ("GET", "/api/browse/artists"), ("POST", "/api/import"), ("GET", "/api/foryou"),
              ("POST", "/api/tidal/sync"), ("POST", "/api/tidal/syncall"), ("POST", "/api/tidal/both/sync"),
              ("POST", "/api/tidal/from/sync"), ("POST", "/api/tidal/playlists"), ("POST", "/api/tidal/both/link"),
              ("POST", "/api/ytm/sync"), ("POST", "/api/spotify/sync"), ("POST", "/api/ytm/upload"),
              ("GET", "/api/tidarr/videos/artist/1"), ("POST", "/api/tidarr/videos/move")]
for m, path in NEEDS_PLEX:
    p, _, q = path.partition("?")
    check(f"{m} {path} waits for Plex", not app.plex_free(m, p, q))
for m, path in [("GET", "/api/books"), ("GET", "/api/stream/abs-1-li_1"), ("GET", "/api/tidal"), ("GET", "/api/tidal/lists"),
                ("GET", "/api/tidarr"), ("GET", "/api/tidarr/search"), ("POST", "/api/tidarr/download"), ("GET", "/api/prefs")]:
    check(f"{m} {path} doesn't need Plex", app.plex_free(m, path, ""))


class StandIn:
    """plex.py's Plex, for a person or the owner. `state` is shared: "up", "off" (not answering) or "refuses" (a person's
    access has gone)."""
    machine_id = "fake-machine"
    _token = "x"
    state = "up"
    url = None

    def __init__(self, person=False):
        self.person = person

    def as_user(self, token):
        return StandIn(person=True)

    def music_sections(self):
        if StandIn.state == "off":
            raise app.PlexError("GET /library/sections -> refused")
        if StandIn.state == "refuses" and self.person:
            raise app.PlexError("HTTP 401", 401)
        return [{"key": "1", "title": "Music"}]

    def sessions(self):         # (what's playing: Activity asks, once the owner's Plex has been found)
        if StandIn.state == "off":
            raise app.PlexError("GET /status/sessions -> refused")
        return []

    def playlists(self):
        if StandIn.state == "off":
            raise app.PlexError("GET /playlists -> refused")
        return []


class Identity(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        b = json.dumps({"MediaContainer": {"machineIdentifier": "fake-machine"}}).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)


app.LAN = True
app.plex = None
app._load_library = lambda force=False: None
app.plexauth._call = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("plex.tv isn't asked anything here"))
app.books = app.audiobooks.Books(os.path.join(app.DATA, "books.json"), app.books_url); app.reading = None   # (as main() does)
for _s in app.SERVICES.values():
    _s.backup = app.tidal.Backup(os.path.join(app.DATA, _s.state_file), _s.connect, _s.plex, _s.name)
FRIEND = "plex:77"
app.users.save(FRIEND, "Test Friend", None, "friend-token")
app.auth.save_setting("serverId", "fake-machine")
app.auth.save_setting("plexServer", {"name": "Test Plex", "url": "http://127.0.0.1:9", "machineId": "fake-machine"})
OWNER_S = app.auth.new_session(OWNER, "test")
FRIEND_S = app.auth.new_session(FRIEND, "test")
srv = _isolate.serve(app)         # (bound on a port the system picks: no other program can take it first)


def call(method, path, who=None):
    h = {"Content-Type": "application/json", "X-PPE": "1"}
    if who:
        h["Cookie"] = f"{auth_mod.COOKIE}={who}"
    c = http.client.HTTPConnection("127.0.0.1", app.PORT, timeout=30)
    try:
        c.request(method, path, body=b"{}" if method == "POST" else None, headers=h)
        r = c.getresponse()
        body = r.read()
    finally:
        c.close()
    try:
        d = json.loads(body) if body[:1] == b"{" else {}
    except ValueError:
        d = {}
    return r.status, d


READS = ["/api/status", "/api/prefs", "/api/sessions", "/api/queues", "/api/guide", "/api/activity", "/api/notify", "/api/streamkey"]


def everyday(label):
    for path in READS:
        for who, s in (("owner", OWNER_S), ("friend", FRIEND_S)):
            st, d = call("GET", path, s)
            check(f"{label}: {who} {path} works", st == 200, (st, d.get("error")))
    st, d = call("GET", "/api/books", OWNER_S)
    check(f"{label}: Books isn't stopped by Plex", st != 500 and "Plex" not in str(d.get("error")), (st, d.get("error")))
    st, d = call("GET", "/api/tidal", OWNER_S)
    check(f"{label}: Tidal's page isn't stopped by Plex", st == 200, (st, d.get("error")))
    st, d = call("GET", "/api/tidarr", OWNER_S)
    check(f"{label}: Tidarr's page isn't stopped by Plex", st == 200, (st, d.get("error")))
    st, _ = call("GET", "/api/prefs")
    check(f"{label}: nobody signed in is still turned away", st == 401, st)
    st, _ = call("GET", "/api/dashboard", FRIEND_S)
    check(f"{label}: owner-only is still owner-only", st == 403, st)
    st, _ = call("GET", "/api/tidarr", FRIEND_S)
    check(f"{label}: grants still apply", st == 403, st)
    check(f"{label}: nobody was signed out", app.users.name(FRIEND) == "Test Friend" and app.auth.user(FRIEND_S) == FRIEND)


# ---------------------------------------------------------------- Plex never came up
st, d = call("GET", "/api/session", OWNER_S)
check("never up: the app is told Plex is off", st == 200 and d["loggedIn"] and d["plex"]["off"] is True and not d["plex"]["setup"], d.get("plex"))
everyday("never up")
for m, path in NEEDS_PLEX:
    st, d = call(m, path, OWNER_S)
    check(f"never up: {m} {path} says Plex is off", st == 503 and "Plex" in str(d.get("error")), (st, d.get("error")))
st, _ = call("GET", "/api/playlists")
check("never up: a request with no sign-in learns nothing but that Plex is off", st == 503, st)

# ---------------------------------------------------------------- Plex running
ident = ThreadingHTTPServer(("127.0.0.1", 0), Identity)
threading.Thread(target=ident.serve_forever, daemon=True).start()
StandIn.url = f"http://127.0.0.1:{ident.server_address[1]}"
app.plex = StandIn()
app._plex_off.update(at=0, off=False)
st, d = call("GET", "/api/session", OWNER_S)
check("Plex up: the app is told so", d["plex"]["off"] is False, d.get("plex"))
st, d = call("GET", "/api/playlists", FRIEND_S)
check("Plex up: playlists work", st == 200 or isinstance(d, dict) and st != 503, st)

# ---------------------------------------------------------------- Plex stops while StormAmp is running
ident.shutdown()
ident.server_close()
StandIn.state = "off"
app._plex_off.update(at=0, off=False)
app._checked[FRIEND] = 0                # (their ten-minute access check is due)
st, d = call("GET", "/api/session", OWNER_S)
check("stopped: the app is told Plex is off", d["plex"]["off"] is True, d.get("plex"))
st, d = call("GET", "/api/status", OWNER_S)
check("stopped: the status says so too", st == 200 and d["plexOff"] is True, (st, d))
everyday("stopped")
st, _ = call("GET", "/api/playlists", FRIEND_S)
check("stopped: what needs Plex fails, without signing them out", st in (502, 503) and app.users.name(FRIEND) == "Test Friend", st)

# ---------------------------------------------------------------- Plex answers and says their access has gone
StandIn.state = "refuses"
app._checked[FRIEND] = 0
st, _ = call("GET", "/api/prefs", FRIEND_S)
check("access ended: signed out as usual, even on what doesn't need Plex", st == 401 and not app.users.name(FRIEND), st)

srv.shutdown()
print("ALL OK" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
