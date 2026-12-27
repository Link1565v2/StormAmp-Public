"""The TV app's launch screen in the last listener's accent colour (tvlook.py, 27 Dec 2026), with no server or TV.

  - only a 32-hex id is taken; an id's person is whoever listened last;
  - it keeps the newest 500, and isn't written again for the same person within a day;
  - it's kept across a restart (tvlook.json);
  - app.py: GET /api/tvlook is open (OPEN_API) and gives the colour only, POST /api/tvlook/set is signed in;
  - the launcher makes and passes its id (#tvlid=), keeps the colour, and the TV page says who's listening;
  - and through a throwaway server (tests/_isolate.py, a stand-in Plex): signed in, set, then asked with no sign-in.
"""
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path[:0] = [HERE, ROOT]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: before app)
import tvlook  # noqa: E402

bad = []


def check(what, ok):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        bad.append(what)


d = tempfile.mkdtemp()
path = os.path.join(d, "tvlook.json")
t = tvlook.TvLooks(path)
a, b = "a" * 32, "0123456789abcdef" * 2
check("an unknown id has no one", t.owner(a) is None)
for wrong in ("", "abc", "A" * 32, "g" * 32, None, 5, a + "0"):
    try:
        t.set(wrong, "u1")
        check(f"{wrong!r} refused", False)
    except ValueError:
        pass
    check(f"{wrong!r} has no one", t.owner(wrong) is None)
t.set(a, "u1")
t.set(b, "u2")
check("each id has its own person", t.owner(a) == "u1" and t.owner(b) == "u2")
t.set(a, "u3")
check("the last to listen is the one", t.owner(a) == "u3")
check("kept across a restart", tvlook.TvLooks(path).owner(a) == "u3")
before = os.path.getmtime(path)
os.utime(path, (before - 100, before - 100))
t.set(a, "u3")
check("the same person again isn't written again", os.path.getmtime(path) == before - 100)
for i in range(tvlook.MAX + 20):
    t.d[f"{i:032x}"] = {"uid": "x", "at": i}
t.set("f" * 32, "u9")
check("only the newest MAX are kept", len(t.d) == tvlook.MAX and t.owner("f" * 32) == "u9" and "0" * 32 not in t.d)


def text(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


app = text("app.py")
check("app.py: /api/tvlook is open", '"/api/tvlook"}' in app)
check("app.py: it gives the colour only", '{"accent": accent}' in app)
check("app.py: saying who's listening needs a sign-in", '("POST", "/api/tvlook/set", "_api_tvlook_set"),' in app)
launcher = text("tizen/launcher.js")
check("launcher: makes its own id", "crypto.getRandomValues" in launcher and '"lid"' in launcher)
check("launcher: hands it to the TV page", "tvlid=" in launcher)
check("launcher: asks for the colour and keeps it", "/api/tvlook?id=" in launcher and 'setItem("accent"' in launcher)
tv = text("static/tv.js")
check("TV page: takes the id and says who's listening", "tvlid=" in tv and "/api/tvlook/set" in tv)
grad = text("android/app/build.gradle.kts")
check("the Android TV app copies the splash stencils too", "logo-ink.png" in grad and "logo-accent.png" in grad)

# ---------------------------------------------------------------- through a throwaway server
import http.client  # noqa: E402
import json  # noqa: E402
import time  # noqa: E402

os.environ["PPE_PORT"] = str(_isolate.free_port())
import app as server  # noqa: E402


class FakePlex:
    _token, machine_id, url = "x", "fake-machine", "http://127.0.0.1:9"

    def as_user(self, token):
        return self

    def __getattr__(self, name):
        def no(*a, **k):
            raise server.PlexError(f"not in this stand-in: {name}")
        return no


server.plexauth._call = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("no plex.tv here"))
server.LAN = True
server.plex = FakePlex()
server._load_library = lambda force=False: None
WHO = "plex:88"
server.users.save(WHO, "Test Listener", None, "listener-token")
server._checked[WHO] = time.time() + 10 ** 6
_isolate.serve(server)
sid = server.auth.new_session(WHO)


def call(method, path, body=None, signed=True):
    h = {"Content-Type": "application/json", "X-PPE": "1"}
    if signed:
        h["Cookie"] = f"{server.COOKIE}={sid}"
    c = http.client.HTTPConnection("127.0.0.1", server.PORT, timeout=10)
    c.request(method, path, body=json.dumps(body) if body is not None else None, headers=h)
    r = c.getresponse()
    data = r.read()
    try:
        data = json.loads(data)
    except ValueError:
        pass
    return r.status, data, r.getheader("Access-Control-Allow-Origin")


lid = "c" * 32
st, b, cors = call("GET", f"/api/tvlook?id={lid}", signed=False)
check("server: an id no one's listened on has no colour, with no sign-in", st == 200 and b == {"accent": None} and cors == "*")
st, b, _ = call("POST", "/api/tvlook/set", {"id": lid}, signed=False)
check("server: saying who's listening without a sign-in is refused", st == 401)
st, b, _ = call("POST", "/api/tvlook/set", {"id": "nope"})
check("server: an id that isn't one is refused", st == 400)
st, b, _ = call("POST", "/api/tvlook/set", {"id": lid})
check("server: signed in, the TV app's listener is kept", st == 200 and server.tvlooks.owner(lid) == WHO)
st, b, _ = call("GET", f"/api/tvlook?id={lid}", signed=False)
check("server: no colour chosen: none (the launcher stays orange)", st == 200 and b == {"accent": None})
server.prefs.update(WHO, {"accent": "#4c7dff"})
st, b, _ = call("GET", f"/api/tvlook?id={lid}", signed=False)
check("server: their colour, as it is now, and nothing else", st == 200 and b == {"accent": "#4c7dff"})
st, b, _ = call("POST", "/api/tvlook", {"id": lid}, signed=False)
check("server: /api/tvlook only answers GET", st == 405)

print("\n" + ("all ok" if not bad else f"{len(bad)} failed"))
sys.exit(1 if bad else 0)
