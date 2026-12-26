r"""StormLight signing in with its own Plex token (app.stormlight_signin, 2026-12-22), and the owner's list of them
(Services › StormLight: /api/stormlight). With stand-ins for plex.tv and Plex: nothing real is asked, a temp data folder
(tests/_isolate.py).

    python tests\run_all.py stormlight
"""
import json
import os
import sys
import threading
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
PORT = _isolate.free_port()
os.environ["PPE_PORT"] = str(PORT)
import app  # noqa: E402
import plexauth  # noqa: E402

fails = 0
BASE = f"http://127.0.0.1:{PORT}"


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


def call(path, body=None, cookie=None, headers=None):
    h = {"X-PPE": "1", **(headers or {})}
    if cookie:
        h["Cookie"] = cookie
    data = None
    if body is not None:
        data, h["Content-Type"] = json.dumps(body).encode(), "application/json"
    req = urllib.request.Request(BASE + path, data=data, headers=h, method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"null"), r.headers.get_all("Set-Cookie") or []
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null"), e.headers.get_all("Set-Cookie") or []


# plex.tv and the Plex server, stood in for: who the token is, and whether the server (and its music) is theirs
state = {"owned": False, "shared": True, "music": True, "account": "999"}
asked = []


def account(cid, tok):
    asked.append(tok)
    return {"id": state["account"], "name": "Test Friend" if state["account"] == "999" else "Owner Person", "thumb": None}


plexauth.account = account
plexauth.server_access = lambda cid, tok, mid: (
    {"owned": state["owned"], "token": "their-server-token"} if state["shared"] else None)


class Px:
    machine_id, url = "mid", "http://127.0.0.1:9"

    def as_user(self, token):
        return Px()

    def music_sections(self):
        return [{"key": "1"}] if state["music"] else []


app.plex = Px()
app.music_keys = lambda px: {"1"} if (px is app.plex or state["music"]) else set()
app.plex_client_id = lambda: "cid"
app.LAN = True
srv = app.Server(("127.0.0.1", PORT), app.Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

# ---- off until the owner turns it on
st, body, _ = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "StormLight on Quest"})
check("off to begin with: refused, saying where to turn it on", st == 403 and "Services › StormLight" in body["error"]
      and not asked, body)
app.auth.save_setting("marqueeOn", True)

# ---- signing in
st, body, sc = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "StormLight on Quest",
                                            "deviceId": "quest-one-1234"})
cookie = body.get("cookie") if isinstance(body, dict) else None
check("a friend's Plex token signs StormLight in", st == 200 and body["user"]["id"] == "plex:999"
      and cookie and cookie.startswith(f"{app.COOKIE}="), body)
check("...the session's cookie handed back for its browser, not set on the call itself", not sc, sc)
session = cookie.split(";")[0] if cookie else ""
st, body, _ = call("/api/session", cookie=session)
check("that cookie is a working sign-in", st == 200 and body["loggedIn"] and body["user"]["name"] == "Test Friend", body)


def kept_anywhere(text):
    """Is `text` in any file of the data folder (its logs and subfolders too)?"""
    for root, _, files in os.walk(os.environ["STORMAMP_DATA"]):
        for f in files:
            try:
                with open(os.path.join(root, f), "rb") as fh:
                    if text.encode() in fh.read():
                        return True
            except OSError:
                pass
    return False


check("the Plex token isn't kept anywhere", not kept_anywhere("plex-account-token"))
st, body, _ = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "StormLight on Quest",
                                           "deviceId": "quest-one-1234"})
devs = [s for s in app.auth.sessions_of("plex:999") if s["device"] == "StormLight on Quest"]
check("signing in again from the same headset (its own id) replaces its last sign-in", st == 200 and len(devs) == 1, devs)
check("...and the old cookie no longer works", not call("/api/session", cookie=session)[1]["loggedIn"])
session = body["cookie"].split(";")[0]
st, body, _ = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "StormLight on Quest",
                                           "deviceId": "quest-two-5678"})
devs = [s for s in app.auth.sessions_of("plex:999") if s["device"] == "StormLight on Quest"]
check("a second Quest of the same person doesn't sign the first out", st == 200 and len(devs) == 2
      and call("/api/session", cookie=session)[1]["loggedIn"], devs)
second = body["cookie"].split(";")[0]
st, body, _ = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "StormLight on Quest", "deviceId": "x y"})
check("a device id that isn't one: refused", st == 400, body)
st, body, _ = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "My Browser"})
check("a device name it doesn't know is just StormLight", st == 200
      and any(s["device"] == "StormLight" for s in app.auth.sessions_of("plex:999")), body)
app._stormlight_asks.clear()   # (the calls above all came from 127.0.0.1: ten in 15 minutes)

state["shared"] = False
st, body, _ = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "StormLight on PC"})
check("an account the server isn't shared with: refused", st == 403 and "doesn't have access" in body["error"], body)
state["shared"], state["music"] = True, False
st, body, _ = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "StormLight on PC"})
check("shared without the music: refused", st == 403, body)
state["music"] = True
st, body, _ = call("/api/stormlight/signin", {"token": "not a token!", "device": "StormLight on PC"})
check("something that isn't a token: refused before plex.tv is asked", st == 400 and "not a token!" not in asked, body)


def refused(name, status, *a):
    try:
        app.stormlight_signin(*a)
        check(name, False)
    except app.ApiError as e:
        check(name, e.status == status, e)


refused("plain http from outside the home network: refused", 403, "plex-account-token", "StormLight on PC", "8.8.8.8", False, False)
for _ in range(30):
    try:
        app.stormlight_signin("bad token!", "", "10.9.9.9", False, True)
    except app.ApiError:
        pass
refused("30 tries in 15 minutes from one home network, then 429", 429, "plex-account-token", "", "10.9.9.9", False, True)
for _ in range(10):
    try:
        app.stormlight_signin("bad token!", "", "8.9.9.9", True, False)
    except app.ApiError:
        pass
refused("ten from one network outside, then 429", 429, "plex-account-token", "", "8.9.9.9", True, False)
for i in range(60):
    try:
        app.stormlight_signin("bad token!", "", f"8.8.{i}.1", True, False)
    except app.ApiError:
        pass
refused("60 a minute from outside in all, then 429", 429, "plex-account-token", "", "8.8.200.1", True, False)
app._stormlight_asks.clear()
app._stormlight_outside.clear()

# behind the proxy: plain http, and the proxy passing on no real address, isn't taken as from home
real_public = app.public
app.public = lambda: {"host": "music.example.com", "proxy": "127.0.0.1"}
st, body, _ = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "StormLight on PC"},
                   headers={"Host": "music.example.com"})
check("through the proxy over http with no real address: refused", st == 403 and "https" in body["error"], body)
st, body, _ = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "StormLight on PC"},
                   headers={"Host": "music.example.com", "X-Real-IP": "10.0.0.5"})
check("...with a home address passed on: let in", st == 200, body)
app.public = real_public
app._stormlight_asks.clear()

# turned off while plex.tv was being asked: no sign-in made
before = len(app.auth.sessions_of("plex:999"))


def account_then_off(cid, tok):
    app.auth.save_setting("marqueeOn", None)
    return account(cid, tok)


plexauth.account = account_then_off
st, body, _ = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "StormLight on PC"})
check("turned off while plex.tv was asked: refused, no sign-in made", st == 403
      and len(app.auth.sessions_of("plex:999")) == before, body)
plexauth.account = account
app.auth.save_setting("marqueeOn", True)

# ---- a copy of the app from before its new name (it was Marquee VR until 24 Dec 2026)
before = {c["id"] for c in app.stormlight_connections()}
app._stormlight_asks.clear()
st, body, _ = call("/api/marquee/signin", {"token": "plex-account-token", "device": "Marquee VR on PC", "deviceId": "old-copy-1"})
check("its old address and device name still sign in, and show as StormLight's", st == 200
      and all("Marquee" not in s["device"] for s in app.auth.sessions_of("plex:999")), body)
old = app.auth.new_session("plex:999", "Marquee VR on Quest")     # (one kept from before)
kept = app.auth.sessions_of("plex:999", old)[0]
check("a sign-in from before is StormLight's in the lists", kept["device"] == "StormLight on Quest"
      and any(c["id"] == kept["id"] for c in app.stormlight_connections()), kept)
app.auth.end_session("plex:999", kept["id"])
for c in app.stormlight_connections():                            # (and that copy's own: the list below is as it was)
    if c["id"] not in before:
        app.auth.end_session(c["uid"], c["id"])
app._stormlight_asks.clear()

# ---- the owner's list: Services › StormLight
owner = f"{app.COOKIE}={app.auth.new_session(app.OWNER, 'Chrome on Windows')}"
st, body, _ = call("/api/stormlight", cookie=session)
check("someone else can't see the list", st in (401, 403), body)
st, body, _ = call("/api/stormlight", cookie=owner)
names = sorted(c["device"] for c in body.get("connections", []))
check("the owner sees each StormLight signed in", st == 200 and body["allowed"] is True
      and names == ["StormLight", "StormLight on PC", "StormLight on Quest", "StormLight on Quest"], body)
quest = next(c for c in body["connections"] if c["device"] == "StormLight on Quest")
check("...whose it is, by name", quest["name"] == "Test Friend" and quest["uid"] == "plex:999", quest)
check("...and not the owner's own browser", all(c["device"] != "Chrome on Windows" for c in body["connections"]))
st, body, _ = call("/api/stormlight", {"disconnect": quest["id"], "uid": "plex:999"}, cookie=owner)
check("Disconnect signs out that person's StormLights", st == 200 and body["connections"] == []
      and [b["uid"] for b in body["blocked"]] == ["plex:999"], body)
check("...their cookies no longer work", not call("/api/session", cookie=session)[1]["loggedIn"]
      and not call("/api/session", cookie=second)[1]["loggedIn"])
st, body, _ = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "StormLight on Quest"})
check("...and they can't sign straight back in", st == 403 and "disconnected" in body["error"], body)
st, body, _ = call("/api/stormlight", {"disconnect": quest["id"], "uid": "plex:999"}, cookie=owner)
check("disconnecting one that's gone: 404", st == 404, body)
st, body, _ = call("/api/stormlight", {"unblock": "plex:999"}, cookie=owner)
check("Allow Again", st == 200 and body["blocked"] == [], body)
st, body, _ = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "StormLight on Quest"})
check("...and they can sign in again", st == 200, body)
st, body, _ = call("/api/stormlight", {"unblock": "plex:999"}, cookie=owner)
check("Allow Again for someone not disconnected: 404", st == 404, body)
st, body, _ = call("/api/stormlight", {"disconnect": "0123456789abcdef", "uid": app.OWNER}, cookie=owner)
check("only StormLight sign-ins can be ended here", st == 404 and call("/api/session", cookie=owner)[1]["loggedIn"], body)

st, body, _ = call("/api/stormlight", {"allow": False}, cookie=owner)
check("turning it off signs every StormLight out", st == 200 and body["allowed"] is False and body["connections"] == [], body)
st, body, _ = call("/api/stormlight/signin", {"token": "plex-account-token", "device": "StormLight on Quest"})
check("...and refuses new ones, saying where to turn it on", st == 403 and "Services › StormLight" in body["error"], body)
call("/api/stormlight", {"allow": True}, cookie=owner)
state["owned"], state["account"] = True, "1"
st, body, _ = call("/api/stormlight/signin", {"token": "owner-account-token", "device": "StormLight on PC"})
check("on again: the server's owner signs in as the owner", st == 200 and body["user"]["owner"] is True, body)

srv.shutdown()
print("all passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
