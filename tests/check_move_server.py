"""Offline: Settings › Move StormAmp with real server processes, in temp folders with made-up data: the data folder moved,
moved back and the old one removed; the transfer file made and the old server asleep; a new one, not set up, opening it;
the old one woken. Each server is a copy of this checkout's files on a port of its own, told there's no Plex here.

    python -I tests\\check_move_server.py [--keep]      (--keep: leaves both servers running, to look at in a browser)
"""
import hashlib
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import dpapi  # noqa: E402

fails = 0
top = os.path.realpath(tempfile.mkdtemp(prefix="stormamp-moveserver-"))
TOKEN, SECRET, PASS = "made-up-owner-token", "made-up-refresh-0123456789", "correct horse battery"
# (runs app.py as itself, but with no Plex on this PC and only on 127.0.0.1; its own restart runs this again)
BOOT = """import os, runpy, sys, socketserver
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import plex
def none(*a, **k): raise OSError("no Plex here (a check)")
plex.read_token = none
plex.PLEX_URL = "http://127.0.0.1:9"
real = socketserver.TCPServer.__init__
def local(self, at, *a, **k): real(self, ("127.0.0.1", at[1]), *a, **k)
socketserver.TCPServer.__init__ = local
import subprocess
ME = os.path.abspath(__file__)
class Popen(subprocess.Popen):      # (its own restart: this file again, or it would come back as an ordinary server)
    def __init__(self, cmd, *a, **k):
        super().__init__([ME if str(x).endswith("app.py") else x for x in cmd] if isinstance(cmd, list) else cmd, *a, **k)
subprocess.Popen = Popen
runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "app.py"), run_name="__main__")
"""


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}", flush=True)


def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Srv:
    def __init__(self, name):
        self.here, self.data, self.port = os.path.join(top, name, "Server"), os.path.join(top, name, "Data"), port()
        os.makedirs(self.here)
        os.makedirs(self.data)
        for f in os.listdir(ROOT):
            if f.endswith(".py") or f in ("VERSION", "README.md", "CHANGELOG.md"):
                shutil.copy2(os.path.join(ROOT, f), self.here)
        for d in ("static", "tizen"):
            shutil.copytree(os.path.join(ROOT, d), os.path.join(self.here, d))
        with open(os.path.join(self.here, "boot.py"), "w") as f:
            f.write(BOOT)
        with open(os.path.join(self.here, "data-folder.txt"), "w", encoding="utf-8") as f:
            f.write(self.data)

    def start(self):
        env = {k: v for k, v in os.environ.items() if not k.startswith("STORMAMP_") and k != "PPE_BACKUP_ROOT"}
        env.update(PPE_PORT=str(self.port), STORMAMP_UPDATE_FIRST_WAIT="100000", PYTHONUNBUFFERED="1")
        with open(os.path.join(top, f"{self.port}.log"), "ab") as log:
            subprocess.Popen([sys.executable, os.path.join(self.here, "boot.py")], cwd=self.here, env=env, stdout=log, stderr=log,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))

    def ask(self, path, body=None, raw=None, owner=True):
        h = {"X-PPE": "1", **({"Cookie": f"{COOKIE}={TOKEN}"} if owner else {})}
        data = raw if raw is not None else json.dumps(body).encode() if body is not None else None
        rq = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, headers=h)
        try:
            with urllib.request.urlopen(rq, timeout=20) as r:
                b = r.read()
                return r.status, json.loads(b) if "json" in r.headers["Content-Type"] else b
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")
        except OSError:
            return 0, {}

    def until(self, path, ok, secs=60, **k):
        t, got = time.time(), None
        while time.time() - t < secs:
            got = self.ask(path, **k)
            if got[0] and ok(got):
                return got
            time.sleep(0.3)
        print("   last answer:", got)
        return got

    def log(self):
        with open(os.path.join(top, f"{self.port}.log"), encoding="utf-8", errors="replace") as f:
            return f.read()

    def stop(self):
        out = subprocess.run(["netstat", "-ano"] if os.name == "nt" else ["ss", "-ltnp"], capture_output=True, text=True).stdout
        check("it only ever listened on this computer", not re.search(rf"(0\.0\.0\.0|\*):{self.port}\s", out))
        for m in re.finditer(rf"(?:127\.0\.0\.1|0\.0\.0\.0):{self.port}\s.*?(?:LISTENING\s+|pid=)(\d+)", out):
            os.kill(int(m[1]), 9)


def put(folder, rel, body):
    p = os.path.join(folder, *rel.split("/"))
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "wb") as f:
        f.write(body if isinstance(body, bytes) else json.dumps(body).encode())


from auth import COOKIE  # noqa: E402
a, b = Srv("old"), Srv("new")
try:
    dpapi.use_folder(a.data)
    put(a.data, "settings.json", {"ownerName": "Test Owner", "serverId": "plexid1",
                                  "plexServer": {"url": "http://127.0.0.1:9", "token": dpapi.protect("made-up-plex"), "machineId": "plexid1", "name": "Test Plex"},
                                  "ytdl": {"folder": os.path.join(top, "Not Here")}, "tidal": {"clientId": "x", "refresh": dpapi.protect(SECRET), "access": dpapi.protect("x"), "expires": 0}})
    put(a.data, "sessions.json", {hashlib.sha256(TOKEN.encode()).hexdigest(): {"exp": time.time() + 86400 * 30, "uid": "owner"}})
    put(a.data, "users.json", {"plex:5": {"name": "Sam", "token": dpapi.protect(SECRET + "-sam"), "since": 1}})
    put(a.data, "cache/remuxed/a.m4a", os.urandom(30_000_000))
    a.start()
    up = a.until("/api/move", lambda g: g[0] == 200)
    check("the server starts and the owner can open Move StormAmp", up[0] == 200 and up[1]["folder"] == a.data, up)
    check("nobody else can", a.ask("/api/move", owner=False)[0] == 401)

    # ---- the data folder
    new = os.path.join(top, "Elsewhere", "StormAmp Data")
    check("a folder in the program folder is refused, saying why", a.ask("/api/move", {"action": "look", "to": os.path.join(a.here, "d")})[0] == 409)
    check("a good one is looked at", a.ask("/api/move", {"action": "look", "to": new})[1].get("bytes", 0) > 30_000_000)
    was = up[1]["started"]
    check("the move starts", a.ask("/api/move", {"action": "start", "to": new})[0] == 200)
    got = a.until("/api/move", lambda g: g[0] == 200 and g[1].get("stage") == "done")
    check("it restarts by itself, on the new folder", got[1].get("folder") == new and got[1]["started"] != was and got[1]["old"] == a.data, a.log()[-1500:])
    check("...still signed in, with everything", a.ask("/api/session")[1]["user"]["name"] == "Test Owner")
    check("...writing its log's notes", "the data is in" in a.log())
    check("Move Back", a.ask("/api/move", {"action": "start", "to": a.data})[0] == 200)
    got = a.until("/api/move", lambda g: g[0] == 200 and g[1].get("stage") == "done" and g[1]["folder"] == a.data)
    check("...works too", got[1].get("old") == new, got)
    got = a.ask("/api/move", {"action": "removeOld"})
    check("the old folder goes when asked", got[0] == 200 and not os.path.exists(new), got)

    # ---- the transfer file, and asleep
    check("a short passphrase is refused", a.ask("/api/move", {"action": "transfer", "passphrase": "short"})[0] == 409)
    usb = os.path.join(top, "usb")
    check("the file is asked for", a.ask("/api/move", {"action": "transfer", "folder": usb, "passphrase": PASS})[0] == 202)
    got = a.until("/api/asleep", lambda g: g[0] == 200 and g[1].get("stage") == "asleep")
    check("the old one is asleep, with the file made", got[1].get("there") and os.path.dirname(got[1]["file"]) == usb, (got, a.log()[-1500:]))
    f = got[1]["file"]
    check("asleep: everything else says it has moved", a.ask("/api/move") == (503, {"error": "This StormAmp has moved to another computer. Open StormAmp at its new address.", "asleep": True}))
    check("asleep: no app finds it", a.ask("/api/find")[0] == 503)
    check("asleep: its page is there", b"StormAmp has moved" in a.ask("/")[1])
    with open(f, "rb") as g:
        body = g.read()
    check("asleep: the owner can download the file", a.ask("/api/asleep/file")[1] == body)
    check("nothing in the file can be read", SECRET.encode() not in body and b"Test Owner" not in body)

    # ---- the new one
    b.start()
    got = b.until("/api/session", lambda g: g[0] == 200, owner=False)
    check("a StormAmp nobody has set up offers to bring another's", got[1].get("restore") is True, got)
    got = b.ask("/api/setup/restore/upload", raw=body, owner=False)
    check("the file can be sent from this computer", got[0] == 200, got)
    name = got[1]["file"]
    got = b.ask("/api/setup/restore", {"file": name, "passphrase": "wrong horse battery"}, owner=False)
    check("a wrong passphrase is said", got[0] == 409 and "doesn't open" in got[1]["error"], got)
    check("the right one is taken", b.ask("/api/setup/restore", {"file": name, "passphrase": PASS}, owner=False)[0] == 200)
    got = b.until("/api/move", lambda g: g[0] == 200)
    check("the owner is still signed in, on the new one", got[0] == 200 and got[1]["arrived"], (got, b.log()[-1500:]))
    s = b.ask("/api/session")[1]
    check("...as themself", s["user"]["name"] == "Test Owner" and s["arrived"] is True and s["restore"] is False, s)
    with open(os.path.join(b.data, "settings.json"), encoding="utf-8") as g:
        cfg = json.load(g)
    dpapi.use_folder(b.data)
    if os.name != "nt":
        import keyfile
        keyfile._key.clear()
    check("its sign-ins open there", dpapi.unprotect(cfg["tidal"]["refresh"]) == SECRET)
    check("it can't be done again over it", b.ask("/api/setup/restore", owner=False)[0] == 409)
    if "--keep" in sys.argv:
        print(f"\nasleep http://127.0.0.1:{a.port}  new http://127.0.0.1:{b.port}  cookie {COOKIE}={TOKEN}  {top}")
        sys.exit(0)
    got = b.ask("/api/move/check")
    check("folders that aren't there are named", any(x["name"] == "YouTube Music downloads" and not x["ok"] for x in got[1]["folders"]), got)
    check("each sign-in is tried", any(x["name"] == "Tidal" for x in got[1]["signins"]), got)
    b.ask("/api/move", {"action": "seen"})
    check("Done puts that away", not b.ask("/api/session")[1]["arrived"])

    # ---- the old one woken
    b.stop()
    check("Use This One Again", a.ask("/api/asleep", {"action": "wake"})[0] == 200)
    got = a.until("/api/move", lambda g: g[0] == 200)
    check("...is an ordinary StormAmp again", got[0] == 200 and got[1]["folder"] == a.data and not got[1]["failed"], got)
finally:
    if "--keep" not in sys.argv:
        a.stop()
        b.stop()
        time.sleep(1)
        shutil.rmtree(top, ignore_errors=True)
print("ALL PASSED" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
