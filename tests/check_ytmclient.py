"""Offline: the server's side of YouTube Music uploads done on the person's own computer
(musicservices: uploadWay, client_pending, client_done, client_failed). What it hands the app,
what it takes back, and - the point of the whole thing - that a person who uploads from their own
computer has no sign-in kept here and nothing uploaded on their behalf.

A stand-in for app and a temporary folder: no Plex, no Google, no YouTube Music, no real data
folder, and nothing that needs ytmusicapi.
"""
import json
import os
import sys
import tempfile
import types

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
import tidal  # noqa: E402
import ytmpeople  # noqa: E402

bad = []


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


def raises(what, fn, status=None, says=None):
    try:
        fn()
    except Exception as e:                      # noqa: BLE001 (any complaint is the point)
        if status is not None and getattr(e, "status", None) != status:
            bad.append(f"{what}: answered {getattr(e, 'status', None)} - wanted {status}")
        if says and says.lower() not in str(e).lower():
            bad.append(f"{what}: said {str(e)!r} - wanted something about {says!r}")
        return
    bad.append(f"{what}: should have refused")


d = tempfile.mkdtemp(prefix="stormamp-ytmclient-")

# ---------------------------------------------------------------- a stand-in for app
LIB = {
    "101": {"ratingKey": "101", "title": "Basura! Basura!", "artist": "Stephen Rippy",
            "album": "Age of Empires II", "duration": 134000, "file": "x.flac"},
    "102": {"ratingKey": "102", "title": "Lost Song", "artist": "Nobody",
            "album": "Nowhere", "duration": 200000, "file": "y.flac"},
    "103": {"ratingKey": "103", "title": "On There Already", "artist": "Someone",
            "album": "Somewhere", "duration": 100000, "file": "z.flac"},
    "104": {"ratingKey": "104", "title": "Found But Unplayable", "artist": "Another",
            "album": "Elsewhere", "duration": 150000, "file": "w.flac"},
}


class FakeAuth:
    def __init__(self):
        self.settings = {"ytmusic": {"clientId": "CLIENT", "secret": "dpapi:SECRET", "playlists": ["1"],
                                     "nightly": True}}

    def save_setting(self, key, value):
        self.settings[key] = value


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


app = types.ModuleType("app")
app.OWNER = "owner"
app.DATA = d
app.auth = FakeAuth()
app.ytm_people = ytmpeople.People(os.path.join(d, "ytm-people.json"))
app.plex = object()
app.library = lambda: LIB
app.ytm_plain_http = lambda: None
app.ApiError = ApiError
app.plex_for = lambda uid, force=False: object()
GRANTS = {"plex:2": {"ytm", "ytm.upload"}}          # what the owner lets each person do
app.may = lambda uid, what: what in GRANTS.get(uid, set())
sys.modules["app"] = app
import musicservices  # noqa: E402
musicservices.app = app
musicservices.owner_plex = lambda: object()
musicservices.dpapi = types.SimpleNamespace(protect=lambda s: "dpapi:" + s, unprotect=lambda s: s[6:])


def service(uid=None):
    svc = musicservices.YTMusicService(uid)
    if uid is not None:
        svc.save(playlists=["1"], nightly=True)     # (the owner's are in the stand-in settings above)
    safe = (uid or "owner").replace(":", "-")       # (app.py does the same: a uid isn't a file name)
    svc.backup = tidal.Backup(os.path.join(d, f"ytmusic.{safe}.json"), svc.connect, svc.plex, svc.name)
    svc.backup.state["playlists"]["1"] = {"rks": ["101", "102", "103", "104"], "ids": ["VID-ON"],
                                          "unavailable": ["VID-UNPLAYABLE"]}
    svc.backup.state["matches"] = {
        # not on YouTube Music at all: these are the ones to upload
        "101": {"status": "none", "id": None, "at": 0, "fp": "a",
                "plex": {k: LIB["101"][k] for k in ("title", "artist", "album", "duration")}},
        "102": {"status": "none", "id": None, "at": 0, "fp": "b",
                "plex": {k: LIB["102"][k] for k in ("title", "artist", "album", "duration")}},
        # found and in the copy: nothing to do
        "103": {"status": "auto", "id": "VID-ON", "at": 0, "fp": "c",
                "plex": {k: LIB["103"][k] for k in ("title", "artist", "album", "duration")}},
        # found, but YouTube Music won't play it here: uploading your own file is the way round it
        "104": {"status": "auto", "id": "VID-UNPLAYABLE", "at": 0, "fp": "d",
                "plex": {k: LIB["104"][k] for k in ("title", "artist", "album", "duration")}},
    }
    return svc


# ---------------------------------------------------------------- which way uploads work
owner = service()
is_("nothing chosen yet", owner.upload_way(), "")
is_("so nothing is uploaded from their own computer", owner.own_pc(), False)

# a record from before the choice existed: a session kept means they chose the server's way
was = service("plex:old")
was.save(session="dpapi:COOKIES", sessionUser={"name": "Them"})
is_("a sign-in kept from before reads as the server's way", was.upload_way(), "server")

raises("a way that isn't one of them", lambda: owner.set_way("somehow"), 400)
owner.set_way("pc")
is_("the choice is kept", owner.upload_way(), "pc")
is_("and it is their own computer", owner.own_pc(), True)

# ---------------------------------------------------------------- choosing their own computer
# the point of the whole thing: nothing of their sign-in is here, and nothing runs for them
hers = service("plex:2")
hers.save(session="dpapi:HER-COOKIES", sessionUser={"name": "Guest"}, sessionAt=1, sessionBrowser="edge")
is_("she handed a sign-in over", hers.upload_way(), "server")
hers.set_way("pc")
is_("choosing her own computer forgets the sign-in here", hers.cfg().get("session"), None)
is_("and who it was", hers.cfg().get("sessionUser"), None)
is_("and which browser it came from", hers.cfg().get("sessionBrowser"), None)
is_("nothing of it is left in the file",
    "HER-COOKIES" in json.dumps(json.load(open(os.path.join(d, "ytm-people.json"), encoding="utf-8"))), False)
raises("the server won't take a sign-in for her now", lambda: hers.take_session("SAPISID=1; __Secure-3PAPISID=2; SID=3"),
       409, "your own computer")
raises("nor upload on her behalf", lambda: hers.upload(["101"]), 409, "your own computer")

hers.set_way("none")
is_("off is off", hers.upload_way(), "none")
raises("and still nothing is uploaded for her", lambda: hers.upload(["101"]), 409, "turned off")
hers.set_way("pc")

# ---------------------------------------------------------------- what the app is asked to upload
pending = hers.client_pending()
is_("the way comes with it", pending["way"], "pc")
is_("the songs YouTube Music hasn't, and the one it won't play",
    [s["ratingKey"] for s in pending["songs"]], ["101", "102", "104"])
is_("with what they are", pending["songs"][0]["title"], "Basura! Basura!")
is_("and the artist", pending["songs"][0]["artist"], "Stephen Rippy")
is_("and how long, so the app can tell two takes apart", pending["songs"][0]["duration"], 134000)
is_("a song already in the copy isn't offered", [s for s in pending["songs"] if s["ratingKey"] == "103"], [])

hers.save(playlists=[])
is_("no playlists chosen: nothing to upload", hers.client_pending()["songs"], [])
hers.save(playlists=["1"])

# ---------------------------------------------------------------- handing the file over
raises("a song that isn't in the library", lambda: hers.client_file("999"), 404)
raises("one that wasn't asked for isn't handed over", lambda: hers.client_file("103"), 403, "waiting to be uploaded")

# ---------------------------------------------------------------- taking the result back
raises("a song that was never looked up", lambda: hers.client_done({"ratingKey": "999"}), 404)

# uploads asked for from a phone: the app on their computer has to be open, and new enough
r = hers.relay()
r.seen, r.takes_uploads = 0, False
raises("the app closed: said so", lambda: hers.client_ask(["101"]), 409, "isn't open")
r.seen = __import__("time").time()
raises("an app too old to take them: said so", lambda: hers.client_ask(["101"]), 409, "too old")
r.takes_uploads = True
raises("nothing to upload", lambda: hers.client_ask(["<x>"]), 400)
is_("asked for", hers.client_ask(["101"]), {"ok": True})
is_("and waiting for the app to collect", r.take_upload()["rks"], ["101"])
is_("every song waiting", (hers.client_ask(None), r.take_upload()["rks"]), ({"ok": True}, None))
hers.save(uploadWanted=None)
r.seen, r.takes_uploads = 0, False

# Upload My Version: a song YouTube Music has, asked for on its own, is waiting too - until
# it's paired up
raises("one never looked up can't be asked for", lambda: hers.client_want({"ratingKey": "999"}), 404)
hers.client_want({"ratingKey": "103"})
is_("asked for, a song YouTube Music has is waiting too",
    [s["ratingKey"] for s in hers.client_pending()["songs"]], ["101", "102", "104", "103"])
hers.client_want({"ratingKey": "103"})
is_("asking twice asks once", hers.cfg().get("uploadWanted"), ["103"])
was103 = json.loads(json.dumps(hers.backup.state["matches"]["103"]))
is_("paired up", hers.client_done({"ratingKey": "103", "sent": {"title": "On There Already", "artist": "Someone"},
                                   "uploads": [{"id": "VID-MINE3", "title": "On There Already", "artist": "Someone",
                                                "duration": 100000}]}).get("paired"), True)
is_("the upload is used", hers.backup.state["matches"]["103"]["id"], "VID-MINE3")
is_("and it isn't waiting any more",
    (hers.cfg().get("uploadWanted"), "103" in [s["ratingKey"] for s in hers.client_pending()["songs"]]), ([], False))
hers.backup.state["matches"]["103"] = was103            # (as it was, for what follows)

# nothing that could be it yet (YouTube Music is still processing): the song is left alone
is_("nothing to pair up yet", hers.client_done({"ratingKey": "101", "sent": {"title": "Basura! Basura!"},
                                                "uploads": []}), {"paired": False})
is_("so the song is still waiting", hers.backup.state["matches"]["101"]["status"], "none")

# the upload turns up, under the file's own tags rather than Plex's
said = hers.client_done({
    "ratingKey": "101",
    "sent": {"title": "Roi-r! / Basura! Basura!", "artist": "Ensemble Studios"},
    "uploads": [
        {"id": "VID-WRONG", "title": "Something Else", "artist": "Someone", "album": "", "duration": 200000},
        {"id": "VID-RIGHT", "title": "Roi-r! / Basura! Basura!", "artist": "Ensemble Studios",
         "album": "Age of Empires II", "duration": 134000},
    ],
})
is_("it was paired up", said["paired"], True)
is_("with the right one", said["upload"]["id"], "VID-RIGHT")
m = hers.backup.state["matches"]["101"]
is_("and the playlist copy will use it", (m["status"], m["id"]), ("manual", "VID-RIGHT"))
is_("marked as her own upload", (m.get("pick") or {}).get("uploaded"), True)
is_("it is no longer waiting to be uploaded", [s["ratingKey"] for s in hers.client_pending()["songs"]], ["102", "104"])

# whatever the app sends, only a YouTube id is used
is_("an id that isn't one is ignored",
    hers.client_done({"ratingKey": "102", "sent": {"title": "Lost Song"},
                      "uploads": [{"id": "<script>", "title": "Lost Song", "duration": 200000}]}), {"paired": False})
is_("and the song is untouched", hers.backup.state["matches"]["102"]["status"], "none")

# ---------------------------------------------------------------- an upload that failed
raises("a failure for a song never looked up", lambda: hers.client_failed({"ratingKey": "999"}), 404)
hers.client_failed({"ratingKey": "102", "error": "YouTube Music doesn't take .wav files"})
is_("the reason is kept to show", hers.client_errors["102"]["error"], "YouTube Music doesn't take .wav files")
is_("and the song is left as it was, to try again", hers.backup.state["matches"]["102"]["status"], "none")
hers.client_errors["102"]["at"] = 0                     # (as though it were old)
hers.client_failed({"ratingKey": "101", "error": "later"})
is_("week-old reasons are dropped", sorted(hers.client_errors), ["101"])

# ---------------------------------------------------------------- how a run on their computer goes
# the app reports it as it goes (client_progress), for Activity; nothing in it is acted on
is_("nothing reported yet", hers.client_job_now(), None)
hers.client_progress({"running": True, "total": 3, "done": 1, "found": 0, "step": "Uploading",
                      "title": "Basura! Basura! / Stephen Rippy", "errors": []})
j = hers.client_job_now()
is_("a run going is kept", (j["running"], j["total"], j["done"], j["title"]), (True, 3, 1, "Basura! Basura! / Stephen Rippy"))
started = j["startedAt"]
hers.client_progress({"running": True, "total": 3, "done": 2, "errors": ["x"]})
is_("the same run, further on", (hers.client_job_now()["done"], hers.client_job_now()["startedAt"]), (2, started))
hers.client_progress({"running": False, "total": 3, "done": 3, "found": 2, "errors": ["a", "b"], "step": "Done"})
j = hers.client_job_now()
is_("and ended", (j["running"], j["found"], len(j["errors"]), bool(j.get("endedAt"))), (False, 2, 2, True))
hers.client_progress({"running": True, "total": "lots", "done": -5, "errors": ["e" * 1000] * 500})
j = hers.client_job_now()
is_("whatever it sends is kept within bounds", (j["total"], j["done"], len(j["errors"]), len(j["errors"][0])), (0, 0, 100, 300))
hers.client_job["reportedAt"] -= hers.CLIENT_QUIET + 1     # (the app closed mid-run)
j = hers.client_job_now()
is_("a run the app went quiet on is shown as ended", (j["running"], "stopped reporting" in j["step"]), (False, True))
hers.client_job = None

# ---------------------------------------------------------------- headers that carry a title
# the file's own title travels in a header, and headers are ASCII while titles are not
is_("a plain title goes as it is", musicservices.header_text("Basura! Basura!"), "Basura! Basura!")
is_("nothing is nothing", musicservices.header_text(""), "")
is_("one with an accent is wrapped", musicservices.header_text("Café del Mar"),
    "=?utf-8?B?Q2Fmw6kgZGVsIE1hcg==?=")
is_("and comes back out again",
    __import__("base64").b64decode(musicservices.header_text("東京").split("?")[3]).decode(), "東京")
is_("a title with a newline in it can't break the headers",
    musicservices.header_text("Title\r\nX-Sneaky: 1"), "Title X-Sneaky: 1")

# ---------------------------------------------------------------- a sync that failed on a sign-in
# The service's own words sit in the playlist's row until the next sync: they're put into plain
# words on the way to the page, old rows included. Being signed out and YouTube Music's 400 are
# two different things, and the 400 must never be called "not signed in": it's what YouTube
# Music has answered every Google sign-in from an app like this with since August 2025, and
# someone who has just signed in, told they're signed out, goes round in circles.
said = musicservices.said_error
plain = "Not signed in to YouTube Music when this ran - sign in again, then sync."
four_hundred = "Server returned HTTP 400: Bad Request.\nRequest contains an invalid argument."
is_("a 401 reads as signed out", said("YouTube Music: Server returned HTTP 401: Unauthorized.", "YouTube Music"), plain)
is_("so does a dead token", said("invalid_grant: Token has been expired or revoked.", "YouTube Music"), plain)
is_("and a lapsed session", said("YouTube Music sent back an empty page: its sign-in has lapsed", "YouTube Music"), plain)
is_("the service is named", said("HTTP 403", "Tidal"), "Not signed in to Tidal when this ran - sign in again, then sync.")
refused = said(four_hundred, "YouTube Music")
is_("YouTube Music's 400 is NOT called signed out", "Not signed in" in refused, False)
is_("it says YouTube Music refused it", "refuses" in refused and "HTTP 400" in refused, True)
is_("one from before says it was the Google sign-in, and to sync again", "Google sign-in" in refused and "sync again" in refused, True)
after = said(four_hundred, "YouTube Music", musicservices.GOOGLE_DROPPED + 60)
is_("one since Google sign-ins were dropped doesn't blame one", "Google" in after, False)
is_("but still says what YouTube Music answered", after, "YouTube Music refused the request (HTTP 400).")
is_("with the library's prefix on it too", said("YouTube Music: " + four_hundred, "YouTube Music"), refused)
is_("a 400 from somewhere else is left alone", said("HTTP 400 from Tidal", "Tidal"), "HTTP 400 from Tidal")
is_("anything else is left alone", said("Plex is out of reach", "YouTube Music"), "Plex is out of reach")
is_("YouTube's own trouble is left alone",
    said("Server returned HTTP 500: Internal Error", "YouTube Music"), "Server returned HTTP 500: Internal Error")
is_("no error stays no error", said(None, "YouTube Music"), None)
# and a kept result is mended on its way out
hers.backup.state["playlists"]["1"] = {"at": 1, "tracks": 1, "onTidal": 1, "rks": None,
                                       "error": "YouTube Music: " + four_hundred}
is_("a row kept from before reads properly now",
    hers.live_result(hers.backup.state["playlists"]["1"])["error"], refused)

# ---------------------------------------------------------------- the owner takes it away again
# the page's upload buttons hang off "uploads", so it goes false the moment the permission
# does - a button that can only answer 403 is worse than no button
hers.save(session="dpapi:COOKIE=1", uploadWay="server")
is_("with the permission, the buttons are there", hers.status_for()["uploads"], True)
GRANTS["plex:2"] = {"ytm"}
is_("without it, they're gone", hers.status_for()["uploads"], False)
is_("and the owner's own are never gone for this", service().may_upload(), True)
GRANTS["plex:2"] = {"ytm", "ytm.upload"}

# ---------------------------------------------------------------- no Google client (2026-11-17)
# the old Google Cloud client and Google sign-ins are gone: the page is sent nothing of them
GONE = ("clientId", "hasSecret", "clientReady", "google", "user", "googleLapsed", "googleCode")
mine, theirs = service().status_for(), hers.status_for()
is_("the owner's page is sent nothing of a Google client", [k for k in GONE if k in mine], [])
is_("nor anyone else's", [k for k in GONE if k in theirs], [])

# ---------------------------------------------------------------- syncing through the app on their computer
# their session is there, so every YouTube Music call goes through that app (ytmrelay): they're
# signed in, for this server, while it's open - and not otherwise, whatever else is kept
import ytmrelay  # noqa: E402
import ytmusic  # noqa: E402
pc_hers = service("plex:5")
pc_hers.save(oauth="dpapi:{}", uploadWay="pc")
relay = pc_hers.relay()
is_("the app closed: not signed in, a Google sign-in or not", pc_hers.signed_in(), False)
raises("a sync with the app closed says so", pc_hers.connect, 503, "isn't open")
is_("and the page is told", pc_hers.status_for()["relay"]["online"], False)
relay.seen = __import__("time").time()             # (as though it had just asked for work)
if ytmusic.available() is None:
    is_("the app open: signed in", pc_hers.signed_in(), True)
is_("and the page is told that too", pc_hers.status_for()["relay"]["online"], True)
is_("theirs, and nobody else's", relay is service("plex:2").relay(), False)
is_("the server's way has no relay to show", service("plex:2").status_for()["relay"], None)
relay.seen = 0

# ---------------------------------------------------------------- two flows, kept apart
# Everyone allowed to upload chooses what happens with their YouTube session: hand it to this
# server (which then syncs and uploads with it), or keep it on their own computer (which syncs
# through the app there, and the server never has it). Neither may leak into the other.
import time  # noqa: E402
made = []                                           # every YouTube Music client the server makes


class Client:
    def __init__(self, session=None, renew=None, on_auth=None, relay=None):
        made.append({"session": session, "relay": relay})

    def session_me(self):
        return {"name": "Them", "handle": "@them"}

    def check(self):
        return {}


real_client = ytmusic.YTMusic
ytmusic.YTMusic = Client
real_headers = ytmusic.session_headers
ytmusic.session_headers = lambda cookie: {"cookie": cookie}
try:
    for uid, who in ((None, "the owner"), ("plex:2", "someone allowed to upload")):
        GRANTS["plex:2"] = {"ytm", "ytm.upload"}
        svc = service(uid)
        # -- handing it to the server
        svc.set_way("server")
        made.clear()
        svc.take_session("SAPISID=s; __Secure-3PAPISID=s; SID=1; SIDCC=c")
        is_(f"{who}: the server's way takes a session", bool(svc.cfg().get("session")), True)
        if ytmusic.available() is None:
            is_(f"{who}: and is signed in with it, the app on their computer or not", svc.signed_in(), True)
        made.clear()
        if ytmusic.available() is None:
            svc._api_key = None             # (a client made by the page's own check isn't the point)
            svc.connect()
            is_(f"{who}: syncing uses the session kept here", [bool(m["session"]) for m in made], [True])
            is_(f"{who}: and nothing goes through an app", [m["relay"] for m in made], [None])
        is_(f"{who}: the page shows no relay for it", svc.status_for()["relay"], None)
        is_(f"{who}: and offers the upload buttons", svc.status_for()["uploads"], True)
        is_(f"{who}: nothing is waiting for an app", svc.status_for()["pendingHere"], None)

        # -- keeping it on their own computer: the server's copy is gone, and stays gone
        svc.set_way("pc")
        is_(f"{who}: choosing their own computer forgets the server's copy", svc.cfg().get("session"), None)
        raises(f"{who}: and the server won't take another", lambda: svc.take_session("SAPISID=s; __Secure-3PAPISID=s; SID=1"), 409)
        svc.relay().seen = time.time()          # (the app on their computer asking for work)
        made.clear()
        if ytmusic.available() is None:
            svc._api_key = None             # (a client made by the page's own check isn't the point)
            svc.connect()
            is_(f"{who}: syncing goes through the app", [m["relay"] is svc.relay() for m in made], [True])
            is_(f"{who}: with no session of theirs here", [m["session"] for m in made], [None])
        svc.relay().seen = 0
        is_(f"{who}: and the app closed means not signed in", svc.signed_in(), False)

        # -- and back again: the server's way works as it did
        svc.set_way("server")
        is_(f"{who}: back to the server's way, nothing is relayed", svc.status_for()["relay"], None)
        svc.take_session("SAPISID=t; __Secure-3PAPISID=t; SID=2; SIDCC=d")
        is_(f"{who}: and a session is taken again", bool(svc.cfg().get("session")), True)
        made.clear()
        svc.relay().seen = time.time()          # (an app still asking makes no difference now)
        if ytmusic.available() is None:
            svc._api_key = None             # (a client made by the page's own check isn't the point)
            svc.connect()
            is_(f"{who}: and used, not the app", [(bool(m["session"]), m["relay"]) for m in made], [(True, None)])
        svc.relay().seen = 0
finally:
    ytmusic.YTMusic = real_client
    ytmusic.session_headers = real_headers

# ---------------------------------------------------------------- which of the browser's accounts (2026-12-23)
# A pasted request says which account YouTube Music was showing; asked for the first one instead, it answers
# as signed out. The client here is signed in only for the account named in `signed`.
asked, signed = [], {}


class Accounts:
    def __init__(self, session=None, **k):
        self.h = session

    def check(self):
        return {}

    def session_me(self):
        asked.append((self.h["x-goog-authuser"], self.h.get("x-goog-pageid")))
        if "@" in self.h["cookie"]:
            raise AssertionError("the account's mark went out in the cookie")
        if asked[-1] != signed.get("as"):
            raise tidal.TidalError(*signed.get("error", ("YouTube Music sent back an empty page: its sign-in has lapsed", 401)))
        return {"name": "Them", "handle": "@them"}


if ytmusic.available() is None:
    COOKIE = "SAPISID=fake; __Secure-3PAPISID=fake; SID=fake; __Secure-3PSIDRTS=fake"
    ytmusic.YTMusic = Accounts
    try:
        svc = service("plex:2")
        svc.set_way("server")

        def take(want, *a):
            asked.clear()
            signed["as"] = want
            svc.save(session=None)
            try:
                svc.take_session(COOKIE, *a)
                return "taken"
            except app.ApiError as e:
                return str(e)
        is_("the account the request was for is the one asked", (take(("1", None), "1", None), asked), ("taken", [("1", None)]))
        kept = musicservices.dpapi.unprotect(svc.cfg()["session"])
        is_("and it stays so for every later call", ytmusic.session_headers(kept)["x-goog-authuser"], "1")
        is_("after a renewal too", ytmusic.session_headers(ytmusic.merge_cookies(kept, {"SID": "new"}))["x-goog-authuser"], "1")
        is_("a channel of its own", (take(("0", "123456789"), "0", "123456789"), asked), ("taken", [("0", "123456789")]))
        is_("a cookie line alone: the first that's signed in", (take(("2", None)), [a for a, _ in asked]), ("taken", ["0", "1", "2"]))
        no = take(None, "1", None)
        is_("the request's own account only, never another's", asked, [("1", None)])
        is_("a refusal says what to do, and what wasn't copied", ("signed out" in no, "LOGIN_INFO" in no, "fake" in no), (True, True, False))
        is_("and nothing is kept", svc.cfg().get("session"), None)
        take(None)
        is_("no account signed in: four are asked, then it stops", len(asked), 4)
        signed["error"] = ("YouTube Music: HTTP 503", 503)
        is_("YouTube Music in trouble isn't called signed out", ("503" in take(None), len(asked)), (True, 1))
        signed.pop("error")
        is_("nonsense for an account is left out", (take(("0", None), "x; SID=evil", "1\r\nX: y"), asked[0]), ("taken", ("0", None)))
    finally:
        ytmusic.YTMusic = real_client

# ---------------------------------------------------------------- a Google sign-in is never used
# YouTube Music refuses one from StormAmp (HTTP 400, since August 2025): one kept from before
# counts for nothing, and a new one can't be started
only_google = service("plex:7")
only_google.save(oauth="dpapi:{}", uploadWay="server", session=None)
is_("a Google sign-in alone isn't signed in", only_google.signed_in(), False)
raises("nor syncs", only_google.connect, 401)
is_("and none can be started", hasattr(only_google, "google_start"), False)
is_("the page isn't told of it", "google" in only_google.status_for(), False)

print("ytmclient-server ok" if not bad else "FAILED:\n" + "\n".join(bad))
sys.exit(1 if bad else 0)
