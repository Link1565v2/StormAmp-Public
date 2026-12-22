"""Offline: everyone's own Tidal (2026-11-15). Someone the owner allows ("tidal.sync") signs in to
their own Tidal account through the owner's Tidal app, and gets their own playlists copied to it:
whose sign-in a sign-in lands on, that nobody else's touches the owner's, that only the owner sets
up the Tidal app, and that nobody without the grant gets in.

The real app.py's routes (no HTTP), stand-ins for Tidal's sign-in and API, and a temporary
folder: no network, no real Tidal, no real settings or people files. Run from the StormAmp
folder:  python -I check_tidalpeople.py C:\\path\\to\\StormAmp
"""
import json
import os
import sys
import tempfile
import types
from urllib.parse import parse_qs, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
import musicservices  # noqa: E402
import tidal  # noqa: E402
import ytmpeople  # noqa: E402
from auth import OWNER  # noqa: E402

bad = []


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


tmp = tempfile.mkdtemp(prefix="stormamp-tidalpeople-")
GUEST, SAM, NOBODY = "plex:2", "plex:3", "plex:9"

# ---------------------------------------------------------------- stand-ins
GRANTED = {GUEST: {"tidal.sync"}, SAM: {"tidal.sync"}, NOBODY: {"tidal.search"}}
app.may = lambda uid, what: uid == OWNER or what in GRANTED.get(uid, set())
app.DATA = tmp
app.tidal_people = ytmpeople.People(os.path.join(tmp, "tidal-people.json"))
saved = {}
app.auth.settings["tidal"] = {"clientId": "OWNER-APP", "access": "dpapi:OWNER-A", "refresh": "dpapi:OWNER-R",
                              "expires": 9e9, "user": {"name": "Owner", "country": "AU"}, "playlists": ["1"]}
app.auth.save_setting = lambda k, v: app.auth.settings.__setitem__(k, v)
musicservices.dpapi = types.SimpleNamespace(protect=lambda s: "dpapi:" + s, unprotect=lambda s: s[6:])
PLEX = {OWNER: "the owner's Plex", GUEST: "Guest's Plex", SAM: "Sam's Plex"}
app.plex_for = lambda uid, force=False: PLEX[uid]
musicservices.owner_plex = lambda: PLEX[OWNER]
owner_svc = app.SERVICES["tidal"]
owner_svc.backup = tidal.Backup(os.path.join(tmp, "tidal.json"), owner_svc.connect, owner_svc.plex, owner_svc.name)

# Tidal's token exchange, and who the account is: by the code Tidal hands back
ACCOUNTS = {"code-guest": "Guest T", "code-sam": "Sam S", "code-owner": "Owner"}
exchanged = []


def exchange(client_id, code, redirect, verifier):
    exchanged.append((client_id, code))
    if code not in ACCOUNTS:
        raise tidal.TidalError("That code isn't one Tidal gave out", 400)
    return {"access": "A-" + code, "refresh": "R-" + code, "expires": 9e9}


tidal.exchange = exchange
made = []                                   # (client ID, access token) of each Tidal client made


class FakeTidalClient:
    def __init__(self, client_id, tokens, keep, country):
        made.append((client_id, tokens["access"]))
        self.access = tokens["access"]

    def me(self):
        return {"name": ACCOUNTS[self.access[2:]], "country": "AU"}


tidal.Tidal = FakeTidalClient


def bind_for(state):
    """The bind cookie of the browser that started this sign-in (app.py sets it at /start)."""
    for cls in (musicservices.TidalService, musicservices.SpotifyService):
        if state in cls.PENDING:
            return cls.PENDING[state][4]
    return None


class Call:
    """A request to /api/tidal..., as a person (no HTTP)."""
    def __init__(self, uid, command="GET", body=None):
        h = app.Handler.__new__(app.Handler)
        h.uid, h.command = uid, command
        h.headers = {"Host": "stormamp.example:8443"}
        h._https = lambda: True
        h._body = lambda: json.loads(json.dumps(body or {}))
        h.out = None
        h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
        self.h = h

    def run(self, p):
        try:
            self.h._service_routes(app.SERVICES["tidal"], p)
            return self.h.out
        except app.ApiError as e:
            return (e.status, str(e))


def get(uid, p=""):
    return Call(uid).run(p)


def post(uid, p, body=None):
    return Call(uid, "POST", body).run(p)


def state_of(url):
    q = parse_qs(urlparse(url).query)
    return q["state"][0], q["client_id"][0]


# ---------------------------------------------------------------- who gets in
is_("someone without the grant: refused", get(NOBODY)[0], 403)
st, d = get(GUEST)
is_("Guest, allowed: her own Tidal page", st, 200)
is_("...not signed in to begin with", d["signedIn"], False)
is_("...with the owner's Tidal app to sign in through", d["clientId"], "OWNER-APP")
is_("...and none of the owner's playlists", d["playlists"], [])
is_("...and not the owner's account", d["user"], None)
is_("the owner's page is still the owner's", (get(OWNER)[1]["user"]["name"], get(OWNER)[1]["playlists"]), ("Owner", ["1"]))

# ---------------------------------------------------------------- setting up the Tidal app is the owner's
st, d = post(GUEST, "/client", {"clientId": "GUESTS-OWN-APP"})
is_("Guest can't change the Tidal app everyone signs in through", st, 403)
is_("...and it's unchanged", app.auth.settings["tidal"]["clientId"], "OWNER-APP")
hers = app.tidal_for(GUEST)
hers.save(clientId="SNEAKY")
is_("nor can her own record hold one", "clientId" in app.tidal_people.record(GUEST), False)

# ---------------------------------------------------------------- signing in
st, d = post(GUEST, "/start")
is_("Guest starts a sign-in", st, 200)
b_state, cid = state_of(d["url"])
is_("...through the owner's Tidal app", cid, "OWNER-APP")
is_("...to Tidal's own sign-in page", d["url"].startswith(tidal.AUTH_URL), True)
is_("the sign-in is known to be hers", musicservices.TidalService.PENDING[b_state][3], GUEST)
st, d = post(SAM, "/start")
s_state, _ = state_of(d["url"])
st, d = post(OWNER, "/start")
o_state, _ = state_of(d["url"])
is_("everyone's sign-ins are told apart", len({b_state, s_state, o_state}), 3)

# Tidal sends each back to /tidal/callback with only the state and a code
is_("Guest's comes back", musicservices.TidalService.finish_any({"state": [b_state], "code": ["code-guest"]}, bind_for(b_state)), None)
is_("...and lands on hers", (app.tidal_people.record(GUEST).get("user") or {}).get("name"), "Guest T")
is_("...with her own tokens", app.tidal_people.record(GUEST).get("refresh"), "dpapi:R-code-guest")
is_("...exchanged through the owner's app", exchanged[-1], ("OWNER-APP", "code-guest"))
is_("the owner's sign-in is untouched", (app.auth.settings["tidal"]["refresh"], app.auth.settings["tidal"]["user"]["name"]),
    ("dpapi:OWNER-R", "Owner"))
is_("Sam isn't signed in by hers", app.tidal_for(SAM).signed_in(), False)
is_("her sign-in can't be used twice", musicservices.TidalService.finish_any({"state": [b_state], "code": ["code-guest"]}, bind_for(b_state)),
    "That Tidal sign-in has expired: try again")
# one person's sign-in can't be finished as someone else's
is_("Sam's state, finished as Guest's: refused", app.tidal_for(GUEST).finish({"state": [s_state], "code": ["code-sam"]}),
    "That Tidal sign-in has expired: try again")
is_("...and Guest's sign-in is still hers", (app.tidal_people.record(GUEST).get("user") or {}).get("name"), "Guest T")
st, d = post(SAM, "/start")
s_state, _ = state_of(d["url"])
is_("Sam, again", musicservices.TidalService.finish_any({"state": [s_state], "code": ["code-sam"]}, bind_for(s_state)), None)
is_("...on his own", (app.tidal_people.record(SAM).get("user") or {}).get("name"), "Sam S")
is_("the owner's own still finishes as the owner's", musicservices.TidalService.finish_any({"state": [o_state], "code": ["code-owner"]}, bind_for(o_state)), None)
is_("...into settings.json", app.auth.settings["tidal"]["refresh"], "dpapi:R-code-owner")
# ---------------------------------------------------------------- back in a browser that didn't start it (2026-11-15 audit)
st, d = post(GUEST, "/start")
x_state, _ = state_of(d["url"])
before = app.tidal_people.record(GUEST).get("refresh")
r = musicservices.TidalService.finish_any({"state": [x_state], "code": ["code-sam"]})   # (no bind cookie: Sam's browser)
is_("Guest's sign-in link, finished in Sam's browser as Sam: nothing kept, a page asks", (isinstance(r, dict), app.tidal_people.record(GUEST).get("refresh")),
    (True, before))
is_("...saying it's Sam's Tidal account and Guest's sign-in", (r["user"], r["starter"]), ("Sam S", app.user_info(GUEST)["name"]))
is_("...Sam cancels: nothing kept", (musicservices.TidalService.confirm(r["confirm"], keep=False), app.tidal_people.record(GUEST).get("refresh")),
    ("Not signed in: nothing was kept", before))

is_("a made-up state: refused", musicservices.TidalService.finish_any({"state": ["nope"], "code": ["code-sam"]}, bind_for("nope")),
    "That Tidal sign-in has expired: try again")
is_("Tidal saying no", musicservices.TidalService.finish_any(
    {"state": [state_of(post(GUEST, "/start")[1]["url"])[0]], "error": ["access_denied"], "error_description": ["Cancelled"]}),
    "Tidal: Cancelled")

# ---------------------------------------------------------------- her own copies, from her own Plex
st, d = get(GUEST)
is_("signed in, her page says so", (d["signedIn"], d["user"]["name"]), (True, "Guest T"))
is_("her playlists are copied from her own Plex", hers.plex(), "Guest's Plex")
hers.connect()
is_("...to her own Tidal account (her token, the owner's app)", made[-1], ("OWNER-APP", "A-code-guest"))
is_("one service for her, kept", app.tidal_for(GUEST) is hers, True)
is_("...and her copies kept in a file of her own", os.path.basename(hers.backup.path), "tidal.plex_2.json")
is_("the owner's is still SERVICES's", app.tidal_for(OWNER) is owner_svc, True)
hers.save(playlists=["77"])
is_("her choices are hers", (app.tidal_people.record(GUEST)["playlists"], app.auth.settings["tidal"]["playlists"]), (["77"], ["1"]))

# ---------------------------------------------------------------- signing out, and a new Tidal app
st, d = post(SAM, "/signout")
is_("Sam signs out", (st, d["signedIn"]), (200, False))
is_("...and Guest's still signed in", app.tidal_for(GUEST).signed_in(), True)
st, d = post(OWNER, "/client", {"clientId": "OWNER-NEW-APP"})
is_("the owner moves to another Tidal app", (st, app.auth.settings["tidal"]["clientId"]), (200, "OWNER-NEW-APP"))
is_("...which signs everyone out (their sign-ins went through the old one)", app.tidal_for(GUEST).signed_in(), False)
is_("...keeping what they chose", app.tidal_people.record(GUEST)["playlists"], ["77"])
is_("...and they sign in through the new one", state_of(post(GUEST, "/start")[1]["url"])[1], "OWNER-NEW-APP")

# ---------------------------------------------------------------- Add to Playlist (2026-11-17): their own lists
mine = app.tidal_for(GUEST)
mine.lists = lambda: [{"id": "b1", "name": "Guest's Road Trip", "count": 3}]
mine.add = lambda lid, body: {"to": "guest", "list": lid, "keys": body.get("ratingKeys")}
owner_svc.lists = lambda: [{"id": "o1", "name": "Owner's", "count": 9}]
owner_svc.add = lambda lid, body: {"to": "owner", "list": lid}
is_("Guest lists her own Tidal playlists, not the owner's", get(GUEST, "/lists"), (200, [{"id": "b1", "name": "Guest's Road Trip", "count": 3}]))
is_("...and adds to her own", post(GUEST, "/lists/b1/add", {"ratingKeys": ["5"]}), (200, {"to": "guest", "list": "b1", "keys": ["5"]}))
is_("the owner's are still the owner's", get(OWNER, "/lists")[1][0]["id"], "o1")
is_("someone without Tidal sync can't list any", get(NOBODY, "/lists")[0], 403)
is_("...nor add to the owner's", post(NOBODY, "/lists/o1/add", {"ratingKeys": ["5"]})[0], 403)

# ---------------------------------------------------------------- what the page is told
is_("the grant is one there is", "tidal.sync" in app.GRANTS, True)

print("tidalpeople ok" if not bad else "FAILED:\n" + "\n".join(bad))
sys.exit(1 if bad else 0)
