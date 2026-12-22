"""Checks for other people signing in with Plex, against the real Plex server, through a
test copy of the app on port 8767 with temporary settings (your real settings, sessions
and users files are not touched; nothing is written to Plex).

No real second account is used. plex.tv is replaced with stand-ins, and the "friend" is
given this server's own access token, so the Plex calls work while the app treats them as
someone who isn't the owner. That tests the app's rules; Plex's own per-person data (their
playlists, plays) needs a real friend to sign in.

    python tests\\check_users.py
"""
import http.cookies
import json
import os
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

os.environ["PPE_PORT"] = "8767"
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import plexauth  # noqa: E402
from auth import OWNER, Auth, Users  # noqa: E402

fails = 0
BASE = "http://127.0.0.1:8767"


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


def call(path, body=None, cookie=None, raw=False, headers=None):
    h = {"X-PPE": "1", **(headers or {})}
    if cookie:
        h["Cookie"] = cookie
    data = None
    if body is not None:
        data, h["Content-Type"] = json.dumps(body).encode(), "application/json"
    req = urllib.request.Request(BASE + path, data=data, headers=h, method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            out = r.read() if raw else json.loads(r.read() or b"null")
            return r.status, out, r.headers.get_all("Set-Cookie") or []
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null"), e.headers.get_all("Set-Cookie") or []


def cookie_from(set_cookies, name):
    for sc in set_cookies:
        c = http.cookies.SimpleCookie(sc)
        if name in c:
            return f"{name}={c[name].value}"
    return None


owner_token = app.plex._token
other = next(m["ratingKey"] for m in app.plex._req("GET", "/library/sections/2/all",
             {"X-Plex-Container-Start": 0, "X-Plex-Container-Size": 1})["MediaContainer"]["Metadata"])

with tempfile.TemporaryDirectory() as d:
    app.auth = Auth(os.path.join(d, "settings.json"))
    app.LAN = True  # sign-in required, as when the app listens on the network
    app.users = Users(os.path.join(d, "users.json"))
    app._load_library()
    music_rk = app.library().tracks[0]["ratingKey"]
    srv = app.Server(("127.0.0.1", 8767), app.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    # ---- Sign in with Plex, with plex.tv replaced by stand-ins
    state = {"token": None, "owned": False, "shared": True, "music": True}
    plexauth.new_pin = lambda cid, strong=True: {"id": 4242, "code": "abcd"}
    plexauth.pin_token = lambda cid, pin: state["token"]
    plexauth.account = lambda cid, tok: {"id": "999", "name": "Test Friend", "thumb": None}
    plexauth.server_access = lambda cid, tok, mid: (
        {"owned": state["owned"], "token": owner_token if state["music"] else "not-a-real-token"} if state["shared"] else None)

    st, body, _ = call("/api/session")
    check("sign-in required", st == 200 and body["authRequired"] and not body["loggedIn"], body)
    st, body, _ = call("/api/playlists")
    check("nothing without signing in", st == 401, body)
    st, body, _ = call("/api/login", {"password": "anything"})
    check("no password login any more", st in (401, 404), body)
    st, body, sc = call("/api/plex/start", {})
    pin = cookie_from(sc, "ppe_pin")
    check("start gives Plex's sign-in page", st == 200 and body["url"].startswith("https://app.plex.tv/auth#?")
          and "forwardUrl=http%3A%2F%2F127.0.0.1%3A8767%2F%3Fplexlogin%3D1" in body["url"] and pin)
    st, body, _ = call("/api/plex/finish", {})
    check("finish without the sign-in cookie refused", st == 400, body)
    st, body, _ = call("/api/plex/finish", {}, cookie=pin)
    check("finish before signing in on Plex: not yet", st == 401, body)
    state["token"] = "account-token"
    state["shared"] = False
    st, body, _ = call("/api/plex/finish", {}, cookie=pin)
    check("account the server isn't shared with: refused", st == 403 and "doesn't have access" in body["error"], body)
    state["shared"], state["music"] = True, False
    pin = cookie_from(call("/api/plex/start", {})[2], "ppe_pin")
    st, body, _ = call("/api/plex/finish", {}, cookie=pin)
    check("shared but without the music library: refused", st in (403, 502), body)
    state["music"] = True
    pin = cookie_from(call("/api/plex/start", {})[2], "ppe_pin")
    st, body, sc = call("/api/plex/finish", {}, cookie=pin)
    friend = cookie_from(sc, "ppe_session")
    check("friend signs in", st == 200 and body["user"] == {"id": "plex:999", "name": "Test Friend", "owner": False}
          and friend, body)
    check("pin cookie cleared after sign-in", any(x.startswith("ppe_pin=;") for x in sc))
    st, body, _ = call("/api/plex/finish", {}, cookie=pin)
    check("a used sign-in can't be used again", st == 400, body)
    stored = open(os.path.join(d, "users.json"), encoding="utf-8").read()
    check("friend's Plex access stored encrypted", owner_token not in stored and "plex:999" in stored)
    check("account token not stored anywhere", "account-token" not in stored
          and "account-token" not in open(os.path.join(d, "sessions.json"), encoding="utf-8").read())

    state["owned"] = True
    pin = cookie_from(call("/api/plex/start", {})[2], "ppe_pin")
    st, body, sc = call("/api/plex/finish", {}, cookie=pin)
    owner = cookie_from(sc, "ppe_session")
    check("server owner signing in with Plex is the owner", st == 200 and body["user"]["owner"] and body["user"]["id"] == OWNER, body)

    # ---- what the friend can and can't do
    st, body, _ = call("/api/session", cookie=friend)
    check("session says who", body["user"]["name"] == "Test Friend" and not body["user"]["owner"])
    st, body, _ = call("/api/status", cookie=friend)
    check("status hides the owner's folders", st == 200 and body["backupRoot"] is None and body["snapshotDir"] is None)
    st, body, _ = call("/api/library/refresh", {}, cookie=friend)
    check("friend may refresh the library (re-read from Plex: anyone signed in may)", st == 202 and body.get("started") is True, body)
    st, body, _ = call("/api/play", {"ratingKey": music_rk}, cookie=friend)
    check("friend can't hand tracks to the owner's Plexamp", st == 403, body)
    st, body, _ = call("/api/player", cookie=friend)
    check("no Plexamp offered to the friend", st == 200 and body["plexamp"] is None)
    st, body, _ = call("/api/browse/search?q=the", cookie=friend)
    tr = body["tracks"]
    check("owner's plays and ratings hidden in the library", tr and all(t["plays"] is None and t["rating"] is None
                                                                        and t["lastPlayed"] is None for t in tr))
    st, body, _ = call("/api/browse/search?q=the", cookie=owner)
    check("...but shown to the owner", any(t["plays"] is not None for t in body["tracks"]))
    st, data, _ = call(f"/api/stream/{music_rk}", cookie=friend, raw=True, headers={"Range": "bytes=0-99"})
    check("friend can stream music", st == 206 and len(data) == 100)
    st, body, _ = call(f"/api/stream/{other}", cookie=friend)
    check("friend can't stream from Movies", st == 404, body)
    st, body, _ = call(f"/api/track/{other}", cookie=friend)
    check("friend can't read Movies metadata", st == 404, body)
    st, body, _ = call(f"/api/thumb?u=/library/metadata/{other}/thumb/1&s=120", cookie=friend)
    check("friend can't get Movies artwork", st == 404, body)
    st, body, _ = call(f"/api/track/{other}", cookie=owner)
    check("owner isn't limited to music", st == 200, st)
    st, body, _ = call("/api/scrobble", {"ratingKey": other}, cookie=friend)
    check("friend can't count plays outside music", st == 404, body)
    st, body, _ = call("/api/backups", cookie=friend)
    check("friend sees only their own snapshots", st == 200 and all(g["label"] == "Editor snapshots" for g in body))
    st, body, _ = call("/api/import", {"path": os.path.join((app.backup_folders() or [app.HERE])[0], "x.csv")}, cookie=friend)
    check("friend can't open the owner's backup files", st == 403, body)
    st, body, _ = call("/api/playlists", cookie=friend)
    check("friend's playlists come from Plex", st == 200 and isinstance(body, list))
    check("friend's snapshots go in their own folder", app.snapshot_dir("plex:999").endswith(os.path.join("backups", "users", "plex-999")))

    # ---- access removed in Plex: signed out within USER_RECHECK
    app.users._plain["plex:999"] = "revoked-token"
    app._checked["plex:999"] = time.time() - app.USER_RECHECK - 1
    st, body, _ = call("/api/playlists", cookie=friend)
    check("removed access signs the friend out", st == 401 and "ended" in body["error"], body)
    st, body, _ = call("/api/session", cookie=friend)
    check("...everywhere, and their stored access is deleted", not body["loggedIn"] and "plex:999" not in
          open(os.path.join(d, "users.json"), encoding="utf-8").read())
    st, body, _ = call("/api/playlists", cookie=owner)
    check("owner unaffected", st == 200)

    srv.shutdown()
    srv.server_close()

print(f"\n{fails} failures")
sys.exit(1 if fails else 0)
