"""Offline: the Samsung TV app from the StormAmp app on someone's own computer (tvrelay.py, app.py /api/tvapp/*,
27 Dec 2026). Through a test copy of the app on a free port with temporary settings (your real settings, sessions
and keys are not touched; no TV, Tizen or Plex is asked anything).

Only people with the "tvapp" grant (the owner always) get the TV app's files and the relay; a "tvapps" API key reaches
only its own person's app, and only state, Check and Update; a job asked for with the key reaches that person's app
(and nobody else's), and how it went comes back to the key; the app closed is said plainly.

    python -I tests\\check_tvrelay.py
"""
import base64
import json
import os
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import auth as auth_mod  # noqa: E402
import tvrelay  # noqa: E402
from auth import OWNER, Auth, Users  # noqa: E402

fails = 0
BASE = ""


def check(what, ok, got=None):
    global fails
    print(("PASS  " if ok else "FAIL  ") + what + ("" if ok or got is None else f"   got: {got!r}"[:400]))
    if not ok:
        fails += 1


def call(path, body=None, cookie=None, key=None):
    h = {"X-PPE": "1"}
    if cookie:
        h["Cookie"] = f"{auth_mod.COOKIE}={cookie}"
    if key:
        h["Authorization"] = "Bearer " + key
    data = None
    if body is not None:
        data, h["Content-Type"] = json.dumps(body).encode(), "application/json"
    req = urllib.request.Request(BASE + path, data=data, headers=h, method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null")


class FakePlex:
    _token = "x"

    def as_user(self, token):
        return self


def main():
    global BASE
    # ---------------------------------------------------------------- the relay by itself
    r = tvrelay.TvRelay()
    try:
        r.ask("u1", "update")
        check("a job for an app that isn't open: refused, said plainly", False)
    except tvrelay.Offline as e:
        check("a job for an app that isn't open: refused, said plainly", "isn't open" in str(e))
    t0 = time.time()
    check("nothing to do: the app's ask is held, then answered with nothing", r.next("u1", wait=1) is None and time.time() - t0 >= 0.9)
    check("...and the app is open now", r.online("u1") and not r.online("u2"))
    got = []
    th = threading.Thread(target=lambda: got.append(r.next("u1", wait=10)))
    th.start()
    time.sleep(0.3)
    jid = r.ask("u1", "update", tvs=["a", "b"])
    th.join(5)
    check("a job asked for reaches the app waiting for it at once", got and got[0] and got[0]["id"] == jid and got[0]["tvs"] == ["a", "b"], got)
    check("...and it's working", r.info("u1")["jobs"][-1]["state"] == "working")
    r.say("u1", {"state": {"tvs": [{"id": "a"}], "busy": False}, "done": {"id": jid, "ok": True, "results": [{"name": "TV", "ok": True, "msg": "done"}]}})
    inf = r.info("u1")
    check("how it went comes back", inf["jobs"][-1]["state"] == "done" and inf["jobs"][-1]["ok"] and inf["jobs"][-1]["results"][0]["msg"] == "done", inf)
    check("what the app said is kept", inf["state"] == {"tvs": [{"id": "a"}], "busy": False})
    check("nobody else's app gets it", r.next("u2", wait=0) is None and r.info("u2")["jobs"] == [])
    r.say("u1", {"state": {"x": "y" * 300000}})
    check("a huge state isn't kept", r.info("u1")["state"] == {"tvs": [{"id": "a"}], "busy": False})

    # ---------------------------------------------------------------- through the app
    d = tempfile.mkdtemp()
    app.auth = Auth(os.path.join(d, "settings.json"))
    app.users = Users(os.path.join(d, "users.json"))
    app.LAN = True
    app.plex = FakePlex()
    app.remote = app.remote_mod.Remote()
    app.tvr = tvrelay.TvRelay()
    FRIEND, OTHER = "plex:77", "plex:78"
    for uid, name in ((FRIEND, "Test Friend"), (OTHER, "Other Person")):
        app.users.save(uid, name, None, "token-" + uid)
        app._checked[uid] = time.time() + 10 ** 6
    _isolate.serve(app)
    BASE = f"http://127.0.0.1:{app.PORT}"
    me, fr, ot = (app.auth.new_session(u) for u in (OWNER, FRIEND, OTHER))

    st, b = call("/api/tvapp/launcher", cookie=fr)
    check("without the grant: no TV app files", st == 403, (st, b))
    st, b = call("/api/tvapp/relay/next", cookie=fr)
    check("...and no relay", st == 403, (st, b))
    st, b = call("/api/apikeys", {"name": "TV", "scope": "tvapps"}, cookie=fr)
    check("...and no tvapps key", st == 403, (st, b))
    st, b = call("/api/samsungtv", cookie=fr)
    check("someone else can't see the owner's server page", st == 403, (st, b))
    st, b = call("/api/samsungtv/tizen", {}, cookie=fr)
    check("...nor fetch Tizen on the server", st == 403, (st, b))

    app.set_grants(FRIEND, ["tvapp", "apikeys"])
    check("the grant shows to the apps (can.tvApp)", app.can_info(FRIEND)["tvApp"] and not app.can_info(OTHER)["tvApp"])
    st, b = call("/api/tvapp/launcher", cookie=fr)
    files = (b or {}).get("files") or {}
    check("with the grant: the TV app's files, its version", st == 200 and b["version"] and set(files) >= {"config.xml", "launcher.js", "icon.png", "icon-ru7100.png"}
          and "README.md" not in files, (st, sorted(files)))
    real = open(os.path.join(app.stv.app, "launcher.js"), "rb").read()
    check("...as they are", base64.b64decode(files.get("launcher.js", "")) == real)
    check("...and whether a TV is playing", b.get("playing") is False)
    st, b = call("/api/tvapp/launcher", cookie=me)
    check("the owner gets them too", st == 200)

    st, b = call("/api/apikeys", {"name": "TV", "scope": "tvapps"}, cookie=fr)
    key = (b or {}).get("key")
    check("with the grant: a tvapps key", st == 200 and key, (st, b))
    st, b = call("/api/samsungtv/update", {}, key=key)
    check("the app not open: the key's update is refused, said plainly", st == 503 and "isn't open" in b["error"], (st, b))
    st, b = call("/api/samsungtv", key=key)
    check("the key sees the app's side, not the owner's server page", st == 200 and b["where"] == "app" and not b["online"] and "profiles" not in b, (st, b))
    st, b = call("/api/samsungtv/addtv", {"host": "10.1.2.3"}, key=key)
    check("the key can't reach anything else", st == 403, (st, b))
    st, b = call("/api/remote/devices", key=key)
    check("...nor the players", st == 403 and "Samsung TV" in b["error"], (st, b))

    # the app opens: asks, gets the job, says how it went
    got = []
    th = threading.Thread(target=lambda: got.append(call("/api/tvapp/relay/next", cookie=fr)))
    th.start()
    time.sleep(0.5)
    st, b = call("/api/samsungtv/update", {"tvs": ["t1"]}, key=key)
    check("the app open: the key's update is a job", st == 202 and b["job"], (st, b))
    th.join(10)
    check("...handed to that person's app", got and got[0][0] == 200 and got[0][1]["job"]["action"] == "update" and got[0][1]["job"]["tvs"] == ["t1"], got)
    jid = b["job"]
    st, b2 = call("/api/tvapp/relay/state", {"state": {"tvs": [{"id": "t1", "installed": "1.0.7"}], "busy": False},
                                              "done": {"id": jid, "ok": True, "results": [{"name": "Lounge", "ok": True, "msg": "installed"}]}}, cookie=fr)
    check("the app says how it went", st == 200, (st, b2))
    st, b = call("/api/samsungtv", key=key)
    check("...and the key reads it back", st == 200 and b["online"] and b["jobs"][-1]["ok"] and b["state"]["tvs"][0]["installed"] == "1.0.7", (st, b))
    st, b = call("/api/tvapp/relay/next", cookie=ot)
    check("another person (no grant) can't take it", st == 403, (st, b))
    app.set_grants(OTHER, ["tvapp"])
    th2 = threading.Thread(target=lambda: got.append(call("/api/tvapp/relay/next", cookie=ot)))
    th2.start()
    call("/api/samsungtv/check", {"tv": "t1"}, key=key)
    st, b = call("/api/tvapp/relay/next", cookie=fr)
    th2.join(40)
    check("a job goes only to its own person's app", st == 200 and b["job"]["action"] == "check" and got[-1][1]["job"] is None, (b, got[-1]))

    app.set_grants(FRIEND, ["apikeys"])
    st, b = call("/api/samsungtv", key=key)
    check("grant taken away: their key stops reaching it", st == 403, (st, b))
    st, b = call("/api/tvapp/relay/next", cookie=fr)
    check("...and their app's relay", st == 403, (st, b))

    print("\nALL PASS" if not fails else f"\n{fails} FAILED")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
