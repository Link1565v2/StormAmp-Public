r"""Plex Home: Select User after signing in with Plex, a Home PIN, Always Use This Account, and Switch User (app.py
plex_home_pick and /api/plex/home*, plexauth.home_users / switch_home_user, 26 Dec 2026). With stand-ins for plex.tv
and Plex: nothing real is asked, a temp data folder (tests/_isolate.py).

    python tests\run_all.py plexhome
"""
import io
import json
import os
import sys
import threading
import time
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


# ---- plexauth reading plex.tv's own answers (urlopen stood in for)
class Resp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


real_urlopen = urllib.request.urlopen
seen_req = []


def fake_urlopen(req, timeout=None):
    seen_req.append(req)
    if req.full_url.endswith("/api/home/users"):
        return Resp(b'<MediaContainer size="2"><User id="11" uuid="u11" title="Admin" admin="1" protected="0" '
                    b'restricted="0" thumb="https://plex.tv/users/a/avatar"/><User id="12" uuid="u12" title="Kid" '
                    b'admin="0" protected="1" restricted="1" thumb=""/></MediaContainer>')
    if "/switch" in req.full_url:
        if "pin=1234" not in req.full_url:
            raise urllib.error.HTTPError(req.full_url, 401, "no", {}, None)
        return Resp(b'<user id="12" authenticationToken="kid-token"/>')
    raise AssertionError(req.full_url)


plexauth.urllib.request.urlopen = fake_urlopen
hu = plexauth.home_users("cid", "acct")
check("home_users reads plex.tv's list", [(u["id"], u["name"], u["admin"], u["protected"], u["restricted"]) for u in hu]
      == [("11", "Admin", True, False, False), ("12", "Kid", False, True, True)], hu)
check("switch with the right Home PIN gives their token", plexauth.switch_home_user("cid", "acct", 12, "1234") == "kid-token")
check("switch sends the account's token and POSTs", seen_req[-1].get_method() == "POST"
      and seen_req[-1].get_header("X-plex-token") == "acct")
try:
    plexauth.switch_home_user("cid", "acct", 12, "9999")
    check("a wrong Home PIN is an error", False)
except plexauth.HomeError as e:
    check("a wrong Home PIN is an error with plex.tv's status", e.status == 401, e.status)
plexauth.urllib.request.urlopen = real_urlopen

# ---- the server, with plex.tv and Plex stood in for
# Tokens: "acct" (the owner's Plex account, id 1, in a Home), "partner" (another full account in the Home, id 4),
# "solo" (an account in no Home, id 7), "sw-<id>" (a Home user's own, from switching)
HOME = [{"id": "1", "uuid": "a", "name": "Owner", "thumb": "https://plex.tv/users/x/avatar", "admin": True,
         "protected": False, "restricted": False, "guest": False},
        {"id": "2", "uuid": "b", "name": "Kid", "thumb": "", "admin": False, "protected": False,
         "restricted": True, "guest": False},
        {"id": "3", "uuid": "c", "name": "Music Only", "thumb": "", "admin": False, "protected": True,
         "restricted": True, "guest": False},
        {"id": "4", "uuid": "d", "name": "Partner", "thumb": "", "admin": False, "protected": False,
         "restricted": False, "guest": False},
        {"id": "5", "uuid": "e", "name": "No Music", "thumb": "", "admin": False, "protected": False,
         "restricted": True, "guest": False}]
state = {"token": "acct", "home_fail": False, "revoked": False}
switches = []


def tok_id(tok):
    return {"acct": "1", "partner": "4", "solo": "7"}.get(tok) or tok[3:]


def home_users(cid, tok):
    if state["revoked"]:
        raise plexauth.HomeError("plex.tv: HTTP 401", 401)
    if state["home_fail"]:
        raise plexauth.HomeError("plex.tv: HTTP 500", 500)
    return [] if tok == "solo" else [dict(u) for u in HOME]


def switch_home_user(cid, tok, uid, pin=None):
    switches.append((tok, str(uid), pin))
    if str(uid) == "3" and pin != "4321":
        raise plexauth.HomeError("plex.tv: HTTP 401", 401)
    return "sw-" + str(uid)


plexauth.home_users = home_users
plexauth.switch_home_user = switch_home_user
plexauth.pin_token = lambda cid, pid: state["token"]
plexauth.account = lambda cid, tok: {"id": tok_id(tok), "name": "Person " + tok_id(tok), "thumb": None}
plexauth.server_access = lambda cid, tok, mid: {"owned": tok_id(tok) == "1", "token": "srv-" + tok_id(tok)}


class Px:
    machine_id, url = "mid", "http://127.0.0.1:9"

    def __init__(self, tok="owner"):
        self.tok = tok

    def as_user(self, token):
        return Px(token)

    def music_sections(self):
        return [] if self.tok == "srv-5" else [{"key": "1"}]


app.plex = Px()
app.music_keys = lambda px: set() if getattr(px, "tok", "") == "srv-5" else {"1"}
app.plex_client_id = lambda: "cid"
app.LAN = True
app.auth.save_setting("ownerPlexId", "1")
srv = app.Server(("127.0.0.1", PORT), app.Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()


class Device:
    """One browser: its cookies, kept as the server sets them."""

    def __init__(self):
        self.jar = {}

    def cookie(self):
        return "; ".join(f"{k}={v}" for k, v in self.jar.items())

    def call(self, path, body=None):
        h = {"X-PPE": "1"}
        if self.jar:
            h["Cookie"] = self.cookie()
        data = None
        if body is not None:
            data, h["Content-Type"] = json.dumps(body).encode(), "application/json"
        req = urllib.request.Request(BASE + path, data=data, headers=h, method="POST" if body is not None else "GET")
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                st, raw, sets = r.status, r.read(), r.headers.get_all("Set-Cookie") or []
        except urllib.error.HTTPError as e:
            st, raw, sets = e.code, e.read(), e.headers.get_all("Set-Cookie") or []
        for c in sets:
            k, v = c.split(";")[0].split("=", 1)
            if "Max-Age=0" in c:
                self.jar.pop(k, None)
            else:
                self.jar[k] = v
        try:
            return st, json.loads(raw or b"null")
        except ValueError:
            return st, raw

    def signin(self, token, body):
        """Plex's sign-in, done: the PIN cookie, as /api/plex/start would leave it, then finish."""
        nonce = "n" + str(time.time())
        app._pins[nonce] = {"id": 1, "exp": time.time() + 600, "ip": "127.0.0.1"}
        self.jar["ppe_pin"] = nonce
        state["token"] = token
        return self.call("/api/plex/finish", body)


def who(dev):
    st, s = dev.call("/api/session")
    return s.get("user", {}) and s["user"].get("id") if s.get("loggedIn") else None, s


# ---- an old page (no "home"): signed in as the account, as always
d = Device()
st, r = d.signin("acct", {})
check("a page that doesn't ask: signed in as the account", st == 200 and r.get("loggedIn") and who(d)[0] == "owner", (st, r))
check("...and no Plex Home kept for it", "ppe_home" not in d.jar)

# ---- an account in no Plex Home: signed in as itself
d = Device()
st, r = d.signin("solo", {"home": True})
check("an account in no Home signs in as itself", st == 200 and r.get("loggedIn") and who(d)[0] == "plex:7", (st, r))
check("...no Plex Home kept", "ppe_home" not in d.jar)

# ---- plex.tv not listing the Home: signed in as the account, never stopped
state["home_fail"] = True
d = Device()
st, r = d.signin("acct", {"home": True})
check("Home list failing: signed in as the account anyway", st == 200 and r.get("loggedIn"), (st, r))
state["home_fail"] = False

# ---- Select User
d = Device()
st, r = d.signin("acct", {"home": True})
check("an account in a Home: Select User, nobody signed in yet", st == 200 and r.get("pick") and not r.get("loggedIn")
      and "ppe_home" in d.jar and "ppe_session" not in d.jar and who(d)[0] is None, (st, r, d.jar))
users = {u["id"]: u for u in r.get("users") or []}
check("its users, with who needs a PIN", users.get("3", {}).get("pin") == "plex" and not users.get("2", {}).get("pin")
      and users.get("2", {}).get("managed") and users.get("1", {}).get("admin"), users)
check("no plex.tv addresses or tokens handed out", "plex.tv" not in json.dumps(r) and "acct" not in json.dumps(r))
check("pictures say only whether there is one", users["1"]["face"] is True and users["2"]["face"] is False)

st, r2 = d.call("/api/plex/home")
check("the list again, just after signing in", st == 200 and len(r2.get("users") or []) == 5, (st, r2))

# a Home user without the server's music: turned away, still able to pick another
st, r = d.call("/api/plex/home/pick", {"id": "5"})
check("a Home user without the music is refused", st == 403 and "music" in (r.get("error") or ""), (st, r))

# a Home PIN
st, r = d.call("/api/plex/home/pick", {"id": "3"})
check("a Home user with a PIN: asked for it", st == 403 and r.get("pin") == "plex", (st, r))
st, r = d.call("/api/plex/home/pick", {"id": "3", "pin": "1111"})
check("a wrong Home PIN: said so", st == 403 and r.get("pin") == "plex" and "not" in r.get("error", ""), (st, r))
check("...nobody signed in", who(d)[0] is None)
n = len(switches)
st, r = d.call("/api/plex/home/pick", {"id": "3", "pin": "4321", "check": True})
check("check with the right PIN: ok, nobody signed in", st == 200 and r.get("ok") and who(d)[0] is None, (st, r))
check("...plex.tv asked with the PIN and the account's token", switches[n:] == [("acct", "3", "4321")], switches[n:])

st, r = d.call("/api/plex/home/pick", {"id": "2"})
check("picking a managed user signs them in", st == 200 and r.get("loggedIn") and r["user"]["id"] == "plex:2"
      and r.get("slot"), (st, r))
uid, s = who(d)
check("...as their own StormAmp person, with their own Plex access", uid == "plex:2"
      and app.users.token("plex:2") == "srv-2", (uid, app.users.token("plex:2")))
check("...and this device can Switch User", s.get("plexHome") is True, s)

# ---- Switch User
st, r = d.call("/api/plex/home")
check("Switch User's list, marking who's in", st == 200 and [u["id"] for u in r["users"] if u["current"]] == ["2"], (st, r))
check("...the owner (no Home PIN, a Profile PIN not set) needs no PIN", not {u["id"]: u for u in r["users"]}["1"]["pin"])
app._save_pin(app.OWNER, (lambda s: {"salt": s, "hash": app._pin_hash("2468", s)})("00" * 16))
st, r = d.call("/api/plex/home")
check("the owner's StormAmp PIN set: asked for, switching from someone else", {u["id"]: u for u in r["users"]}["1"]["pin"]
      == "stormamp", r)
st, r = d.call("/api/plex/home/pick", {"id": "1"})
check("...no PIN: asked", st == 403 and r.get("pin") == "stormamp", (st, r))
st, r = d.call("/api/plex/home/pick", {"id": "1", "pin": "0000"})
check("...a wrong one: said so", st == 403 and r.get("pin") == "stormamp", (st, r))
st, r = d.call("/api/plex/home/pick", {"id": "1", "pin": "2468"})
check("...the right one: the owner", st == 200 and r["user"]["id"] == "owner", (st, r))
check("...now signed in as the owner", who(d)[0] == "owner")
app._save_pin(app.OWNER, None)

# ---- the owner's own account picking themselves needs no StormAmp PIN (it's their account)
app._save_pin(app.OWNER, (lambda s: {"salt": s, "hash": app._pin_hash("2468", s)})("11" * 16))
d3 = Device()
st, r = d3.signin("acct", {"home": True})
check("signed in with the owner's own account: the owner needs no PIN", not {u["id"]: u for u in r["users"]}["1"]["pin"], r)
d4 = Device()
st, r = d4.signin("partner", {"home": True})
check("signed in with another Home account: the owner's PIN is asked", {u["id"]: u for u in r["users"]}["1"]["pin"]
      == "stormamp", r)
app._save_pin(app.OWNER, None)

# ---- too many wrong Home PINs
d5 = Device()
d5.signin("acct", {"home": True})
for _ in range(app.HOME_WRONG):
    d5.call("/api/plex/home/pick", {"id": "3", "pin": "0000"})
st, r = d5.call("/api/plex/home/pick", {"id": "3", "pin": "4321"})
check("too many wrong Home PINs: held", st == 429, (st, r))

# ---- Always Use This Account
d6 = Device()
st, r = d6.signin("acct", {"home": True, "always": "2"})
check("always: picked at once when no PIN's needed", st == 200 and r.get("loggedIn") and r["user"]["id"] == "plex:2", (st, r))
d7 = Device()
st, r = d7.signin("acct", {"home": True, "always": "3"})
check("always, with a Home PIN: Select User, asking for theirs", st == 200 and r.get("pick") and r.get("ask") == "3", (st, r))
d8 = Device()
st, r = d8.signin("acct", {"home": True, "always": "99"})
check("always, someone not in the Home now: Select User", r.get("pick") and r.get("ask") is None, r)

# ---- who may pick
other = Device()
other.signin("solo", {})
other.jar["ppe_home"] = d.jar["ppe_home"]           # (someone else's home key, with a sign-in of their own)
st, r = other.call("/api/plex/home")
check("a sign-in that didn't come in by this Home can't use it", st == 404, (st, r))
nobody = Device()
nobody.jar["ppe_home"] = d.jar["ppe_home"]
st, r = nobody.call("/api/plex/home/pick", {"id": "2"})
check("no sign-in at all, once the first pick's done: refused", st == 404, (st, r))
st, r = Device().call("/api/plex/home")
check("no home key: refused", st == 404, (st, r))

# signed out of every device (Signed-In Devices): no way back in through the Home
st, r = d6.call("/api/plex/home")
check("before: d6 can Switch User", st == 200)
app.auth.end_user("plex:2")
st, r = d6.call("/api/plex/home/pick", {"id": "2"})
check("signed out everywhere: no switching back in", st == 404, (st, r))

# plex.tv signing the account out: the device's Home is let go
d9 = Device()
d9.signin("acct", {"home": True})
d9.call("/api/plex/home/pick", {"id": "4"})
state["revoked"] = True
st, r = d9.call("/api/plex/home")
check("plex.tv refusing the account's token: sign in again", st == 401, (st, r))
state["revoked"] = False
st, r = d9.call("/api/plex/home")
check("...and that Home is gone from the device", st == 404, (st, r))

# Log Out with nobody else on the device: the Home goes too
d10 = Device()
d10.signin("acct", {"home": True})
d10.call("/api/plex/home/pick", {"id": "4"})
hk = d10.jar["ppe_home"]
d10.call("/api/logout", {})
check("Log Out, nobody left on the device: its Home sign-in goes", "ppe_home" not in d10.jar
      and app.homes.get(hk) == (None, None))

# the account token kept is protected, never plain, in homes.json
kept = json.load(open(os.path.join(app.DATA, "homes.json"), encoding="utf-8"))
check("homes.json never holds the account token plain", kept and all(h["token"] not in ("acct", "partner") for h in kept.values()), kept)

print("All passed" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
