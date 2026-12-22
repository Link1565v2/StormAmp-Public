"""Offline: a watch sign-in (POST /api/watch/session) is handed only to the phone app's own code, never to a script in a
page (audit 2026-11-27, M13). Through a throwaway copy of the app with a temp data folder (tests/_isolate.py), as
check_routeaccess does: nothing real is read or written, and no sign-in is printed.

A browser or WebView always adds Origin or Sec-Fetch-* to a script's request and won't let the script leave them out;
the phone's Server.postObject (HttpURLConnection) sends none of them.

    python tests\\run_all.py watch_session
"""
import http.client
import json
import os
import sys
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402  (before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import auth as auth_mod  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


class FakePlex:
    """A Plex that's there but never asked anything real (as check_routeaccess's)."""
    _token = "x"
    machine_id = "fake-machine"
    url = "http://127.0.0.1:9"

    def as_user(self, token):
        return self

    def music_sections(self):
        return [{"key": "1", "title": "Music"}]

    def __getattr__(self, name):
        def no(*a, **k):
            raise app.PlexError(f"not in this stand-in: {name}")
        return no


app.plex = FakePlex()
app.LAN = True
app._load_library = lambda force=False: None
FRIEND = "plex:78"
app.users.save(FRIEND, "Watch Tester", None, "friend-token")
app._checked[FRIEND] = 10 ** 12
srv = _isolate.serve(app)         # (bound on a port the system picks: no other program can take it first)
me = app.auth.new_session(FRIEND)


def ask(extra=None, model="Galaxy Watch8"):
    h = {"Content-Type": "application/json", "Accept": "application/json", "X-PPE": "1",
         "Cookie": f"{auth_mod.COOKIE}={me}"}            # (what Server.call sends, and nothing else)
    h.update(extra or {})
    c = http.client.HTTPConnection("127.0.0.1", app.PORT, timeout=30)
    try:
        c.request("POST", "/api/watch/session", body=json.dumps({"model": model}).encode(), headers=h)
        r = c.getresponse()
        b = r.read()
    finally:
        c.close()
    try:
        return r.status, json.loads(b)
    except ValueError:
        return r.status, {}


st, b = ask()
check("the phone app's request (no Origin, no Sec-Fetch-*) gets a watch sign-in",
      st == 200 and bool(b.get("token")) and b.get("cookie") == auth_mod.COOKIE, st)
check("...which is a sign-in of theirs, shown as the watch",
      any(x["device"] == "StormAmp watch app on Galaxy Watch8" for x in app.auth.sessions_of(FRIEND)))
PAGE = [("a page's fetch, same site", {"Origin": f"http://127.0.0.1:{app.PORT}", "Sec-Fetch-Mode": "cors",
                                       "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Dest": "empty"}),
        ("the app's WebView (Origin only, an older WebView)", {"Origin": "https://appassets.androidplatform.net"}),
        ("Sec-Fetch-Mode only", {"Sec-Fetch-Mode": "cors"}),
        ("Sec-Fetch-Site only", {"Sec-Fetch-Site": "same-origin"}),
        ("Sec-Fetch-Dest only", {"Sec-Fetch-Dest": "empty"})]
before = len(app.auth.sessions_of(FRIEND))
for name, h in PAGE:
    st, b = ask(h)
    check(f"refused: {name}", st == 403 and "token" not in b and "phone" in (b.get("error") or ""), (st, b.get("error")))
check("...and none of those made a sign-in", len(app.auth.sessions_of(FRIEND)) == before)
st, b = ask()
check("the phone app still gets one after those (refusals don't use up the hourly few)", st == 200 and bool(b.get("token")), st)

# The phone then asks for that watch sign-in's own home secret, with the watch's cookie, and hands it to the watch
# (2026-11-27, Server.homeSecretOf: with a plain http web address only a Tailscale link is given it, which the phone
# has and the watch on its own Wi-Fi hasn't). The watch checks the home address with it.
import hashlib  # noqa: E402
import hmac  # noqa: E402


def get(path, token=None):
    c = http.client.HTTPConnection("127.0.0.1", app.PORT, timeout=30)
    try:
        c.request("GET", path, headers={"Cookie": f"{auth_mod.COOKIE}={token}"} if token else {})
        r = c.getresponse()
        b = r.read()
    finally:
        c.close()
    try:
        return r.status, json.loads(b)
    except ValueError:
        return r.status, {}


watch = b["token"]
st, s = get("/api/home/secret", watch)
check("plain http, not over Tailscale: the secret isn't given (so the watch can't ask for itself)", st == 403, st)
real_tailnet = app._tailnet
app._tailnet = lambda a: True                 # (as the phone's request comes: straight over its Tailscale link)
try:
    st, s = get("/api/home/secret", watch)
    st2, mine = get("/api/home/secret", me)
finally:
    app._tailnet = real_tailnet
check("the phone, asking with the watch's sign-in over Tailscale, is given the watch's own secret",
      st == 200 and len(s.get("sid") or "") == 16 and bool(s.get("secret")), (st, list(s)))
check("...its own, not the phone's", st2 == 200 and s.get("sid") != mine.get("sid") and s.get("secret") != mine.get("secret"))
n = "0123456789abcdef0123456789abcdef"
st, p = get(f"/api/home/proof?sid={s.get('sid')}&n={n}")           # (the watch, at the home address: no sign-in sent)
want = hmac.new((s.get("secret") or "").encode("ascii"), n.encode("ascii"), hashlib.sha256).hexdigest()
check("the home address proves itself to the watch with it", st == 200 and p.get("proof") == want, (st, p))
app.auth.end_session(FRIEND, s.get("sid")) if hasattr(app.auth, "end_session") else None
st, p = get(f"/api/home/proof?sid={s.get('sid')}&n={n}")
check("...and no longer once the watch's sign-in is ended", p.get("proof") != want, (st, p))

srv.shutdown()
print(f"\n{'all good' if not fails else f'{fails} failed'}")
sys.exit(1 if fails else 0)
