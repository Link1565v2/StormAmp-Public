"""Checks for choosing the Plex server (setup), through a test copy of the app on port 8767
with temporary settings and a copy of the library cache (your real settings, sessions,
users and cache are not touched; nothing is written to Plex).

plex.tv is replaced with stand-ins. The "other machine" is this PC's own Plex server
reached by its network address, as the app would reach a server elsewhere, with this
server's own token standing in for the access plex.tv would give.

    python tests\\check_setup.py
"""
import copy
import http.cookies
import json
import os
import shutil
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


def call(path, body=None, cookie=None):
    h = {"X-PPE": "1"}
    if cookie:
        h["Cookie"] = cookie
    data = None
    if body is not None:
        data, h["Content-Type"] = json.dumps(body).encode(), "application/json"
    req = urllib.request.Request(BASE + path, data=data, headers=h, method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, json.loads(r.read() or b"null"), r.headers.get_all("Set-Cookie") or []
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null"), e.headers.get_all("Set-Cookie") or []


def cookie_from(set_cookies, name):
    for sc in set_cookies:
        c = http.cookies.SimpleCookie(sc)
        if name in c:
            return f"{name}={c[name].value}"
    return None


real = app.plex
real_id, real_token = real.machine_id, real._token
lan_ip = next(ip for ip in app.lan_addresses() if not ip.startswith("127."))
real_server = {"id": real_id, "name": "Real server", "token": real_token, "connections": [
    {"uri": f"https://{lan_ip.replace('.', '-')}.0123456789abcdef.plex.direct:32400", "protocol": "https",
     "address": lan_ip, "port": 32400, "local": True, "relay": False},  # made up: doesn't resolve
    {"uri": "https://relay.example.invalid:8443", "protocol": "https", "address": "203.0.113.9",
     "port": 8443, "local": False, "relay": True}]}
far_server = {"id": "f" * 40, "name": "Far server", "token": "x", "connections": [
    {"uri": "http://127.0.0.1:1", "protocol": "http", "address": "127.0.0.1", "port": 1, "local": True, "relay": False}]}

with tempfile.TemporaryDirectory() as d:
    if os.path.exists(app.CACHE):
        shutil.copy(app.CACHE, os.path.join(d, "library.json"))
    app.CACHE = os.path.join(d, "library.json")
    app.auth = Auth(os.path.join(d, "settings.json"))
    app.users = Users(os.path.join(d, "users.json"))
    app.LAN = True
    # as if this PC had no Plex server of its own and nothing was set up yet
    app.plex = None
    app.read_token = lambda: (_ for _ in ()).throw(FileNotFoundError("no Plex on this PC"))
    app.local_server_id = lambda: None
    srv = app.Server(("127.0.0.1", 8767), app.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    state = {"servers": [far_server]}
    plexauth.new_pin = lambda cid, **kw: {"id": 4242, "code": "abcd"}
    plexauth.pin_token = lambda cid, pin: "account-token"
    plexauth.account = lambda cid, tok: {"id": "1", "name": "Server Owner", "thumb": None}
    plexauth.owned_servers = lambda cid, tok: state["servers"]

    st, body, _ = call("/api/session")
    check("first run asks to be set up", body["plex"]["setup"] and not body["plex"]["ok"], body["plex"])
    st, body, _ = call("/api/playlists")
    check("nothing else works until then", st == 503, body)
    st, body, _ = call("/api/plex/start", {})
    st, body, _ = call("/api/plex/finish", {}, cookie=cookie_from(_, "ppe_pin"))
    check("signing in without a server: says why", st == 503 and "set up" in body["error"], body)

    # the first setup has to come from the home network
    st, body, sc = call("/api/setup/start", {})
    pin = cookie_from(sc, "ppe_pin")
    check("setup sends you to Plex's sign-in", st == 200 and body["url"].startswith("https://app.plex.tv/auth#?")
          and "plexsetup%3D1" in body["url"] and pin)
    try:
        app.setup_servers(pin.split("=", 1)[1], via_proxy=True)
        check("first setup from outside refused", False)
    except app.ApiError as e:
        check("first setup from outside refused", e.status == 403, str(e))

    st, body, _ = call("/api/setup/servers", {}, cookie=pin)
    check("lists the account's servers", st == 200 and body["account"] == "Server Owner"
          and [s["name"] for s in body["servers"]] == ["Far server"], body)
    stored = json.dumps(app._pins, default=str)
    check("account token not kept", "account-token" not in stored)
    st, body, _ = call("/api/setup/connect", {"id": far_server["id"]}, cookie=pin)
    check("unreachable server: says what was tried", st == 502 and "127.0.0.1:1" in body["error"], body)
    st, body, _ = call("/api/setup/connect", {"address": lan_ip}, cookie=pin)
    check("a server the account doesn't own: refused", st == 403 and "isn't one" in body["error"], body)
    st, body, _ = call("/api/setup/connect", {"address": "ftp://nope"}, cookie=pin)
    check("nonsense address refused", st == 400, body)
    check("still nothing set up", app.plex is None and not app.plex_config())

    # the account owns the real server: connect by typing its address
    for p in app._pins.values():
        p.get("setup", {})["servers"] = [far_server, real_server]
    st, body, sc = call("/api/setup/connect", {"address": lan_ip}, cookie=pin)
    owner = cookie_from(sc, "ppe_session")
    check("connects by address", st == 200 and body["name"] == "Real server"
          and body["url"] == f"http://{lan_ip}:32400" and owner, body)
    check("whoever set it up is the owner", body.get("user", {}).get("owner") is True)
    raw = open(os.path.join(d, "settings.json"), encoding="utf-8").read()
    cfg = app.plex_config()
    check("server saved, its token encrypted", cfg and cfg["machineId"] == real_id and real_token not in raw
          and app.dpapi.unprotect(cfg["token"]) == real_token)
    check("pin cookie cleared, sign-in used up", any(x.startswith("ppe_pin=;") for x in sc)
          and call("/api/setup/connect", {"address": lan_ip}, cookie=pin)[0] == 400)
    st, body, _ = call("/api/session", cookie=owner)
    check("now running on it", body["plex"]["ok"] and body["plex"]["id"] == real_id
          and body["server"]["url"] == f"http://{lan_ip}:32400", body)
    st, body, _ = call("/api/playlists", cookie=owner)
    check("playlists come from it", st == 200 and isinstance(body, list) and body, st)
    check("the Plex database on this PC isn't used for another server", app.db_playlist_rows(body[0]["id"]) is None)
    check("restarting reconnects from the setting", app.connect_plex().machine_id == real_id)

    # a server elsewhere: the track's file isn't on this PC, so it comes through Plex
    for _ in range(300):  # the library loads in the background after setup
        if app._lib["lib"] or app._lib["error"]:
            break
        time.sleep(1)
    rk = next(t["ratingKey"] for t in app.library().tracks
              if (t.get("file") or "").lower().endswith((".flac", ".mp3")))
    container, codec, path, part = app.plex.media(rk)
    size = os.path.getsize(path)
    media = app.plex.media
    app.plex.media = lambda k: (*media(k)[:2], None, media(k)[3])  # as if the file were elsewhere
    req = urllib.request.Request(f"{BASE}/api/stream/{rk}", headers={"Cookie": owner, "Range": "bytes=100-199"})
    with urllib.request.urlopen(req, timeout=60) as r:
        got, status, crange = r.read(), r.status, r.headers.get("Content-Range")
    with open(path, "rb") as f:
        f.seek(100)
        want = f.read(100)
    check("a file elsewhere streams through Plex, seeking included", status == 206 and got == want
          and crange == f"bytes 100-199/{size}", (status, crange))
    req = urllib.request.Request(f"{BASE}/api/stream/{rk}", headers={"Cookie": owner})
    with urllib.request.urlopen(req, timeout=120) as r:
        n = len(r.read())
    check("...and whole", n == size, (n, size))
    del app.plex.media

    # changing it later: only the owner of the server in use
    st, body, sc = call("/api/setup/start", {})
    pin = cookie_from(sc, "ppe_pin")
    state["servers"] = [far_server]
    st, body, _ = call("/api/setup/servers", {}, cookie=pin)
    check("someone else can't change the server", st == 403 and "Only the owner" in body["error"], body)
    state["servers"] = [far_server, real_server]
    pin = cookie_from(call("/api/setup/start", {})[2], "ppe_pin")
    st, body, _ = call("/api/setup/servers", {}, cookie=pin)
    check("the owner can, and sees which is in use", st == 200 and [s["current"] for s in body["servers"]] == [False, True], body)
    friend = app.auth.new_session("plex:999")
    app.users.save("plex:999", "Friend", None, "t")
    st, body, sc = call("/api/setup/connect", {"id": real_id}, cookie=pin)
    check("picking it from the list works (plex.direct unreachable here, so plain http)",
          st == 200 and body["url"] == f"http://{lan_ip}:32400", body)
    check("...the same server, so nobody is signed out", app.auth.valid(friend) and app.plex.machine_id == real_id)

    # a different server: everyone signs in again
    other = copy.copy(app.plex)
    other.machine_id = "e" * 40
    with app._plex_lock:
        app.adopt_plex(other)
    check("another server signs everyone out", not app.auth.valid(friend) and not app.auth.valid(owner.split("=", 1)[1])
          and app.users.name("plex:999") is None and not os.path.exists(app.CACHE)
          and app.auth.settings["serverId"] == "e" * 40)
    with app._plex_lock:
        app.adopt_plex(real)

    srv.shutdown()
    srv.server_close()

print(f"\n{fails} failures")
sys.exit(1 if fails else 0)
