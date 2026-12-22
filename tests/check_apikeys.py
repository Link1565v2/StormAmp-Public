"""Offline: API keys (auth.py, app.py API_KEY_PATHS), for Home Assistant and the like. Through a test copy of the
app on a free port with temporary settings and a stand-in for Plex (your real settings, sessions, users and keys files
are not touched; Plex isn't asked anything).

A key is shown once and only its hash kept; it reaches only that person's players (read: what's on them, and album
covers; control: also play, pause, skip...; play: also their playlists, a library search, and playing a playlist or a
song by id), never anything else; a bad, revoked or orphaned key is refused.

    python -I tests\\check_apikeys.py
"""
import json
import os
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import auth as auth_mod  # noqa: E402
from auth import OWNER, Auth, Users  # noqa: E402

fails = 0
BASE = f"http://127.0.0.1:{os.environ['PPE_PORT']}"


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


def call(path, body=None, cookie=None, key=None, ppe=True, raw=False):
    h = {"X-PPE": "1"} if ppe else {}
    if cookie:
        h["Cookie"] = f"{auth_mod.COOKIE}={cookie}"
    if key:
        h["Authorization"] = "Bearer " + key
    data = None
    if body is not None:
        data, h["Content-Type"] = json.dumps(body).encode(), "application/json"
    req = urllib.request.Request(BASE + path, data=data, headers=h, method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, (r.read() if raw else json.loads(r.read() or b"null"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null")


class FakePlex:
    """Just enough of plex.py for these routes: the person's own server, and a cover."""
    _token = "x"

    def as_user(self, token):
        return self

    def thumb(self, path, size, whole=False):
        return b"\x89PNG fake " + path.encode(), "image/png"

    def playlists(self):
        return [{"id": "9001", "title": "Favourites", "smart": False, "count": 3, "updatedAt": 1},
                {"id": "9002", "title": "Gym", "smart": False, "count": 1, "updatedAt": 1}]

    def playlist_items(self, pid):
        song = lambda rk, title: {"ratingKey": rk, "title": title, "artist": "Linkin Park", "album": "Hybrid Theory",  # noqa: E731
                                  "albumArtist": "Linkin Park", "albumKey": "500", "duration": 200000, "plays": 9,
                                  "file": "D:\\Music\\Linkin Park\\" + title + ".flac", "itemId": "i" + rk}
        return {"9001": [song("11", "Numb"), song("12", "In the End"), song("13", "Crawling")],
                "9002": [song("21", "Papercut")]}[pid]


class FakeLib:
    tracks = [{"ratingKey": "12", "title": "In the End", "artist": "Linkin Park", "album": "Hybrid Theory",
               "albumArtist": "Linkin Park", "albumKey": "500", "duration": 200000, "plays": 9, "file": "D:\\x.flac", "_t": 1}]

    def get(self, rk):
        return next((t for t in self.tracks if t["ratingKey"] == str(rk)), None)

    def search(self, q, limit=50):
        return [t for t in self.tracks if "end" in q.lower()][:limit]


class FakeBrowser:
    albums = {"123": {"thumb": "/library/metadata/123/thumb/1"}}


with tempfile.TemporaryDirectory() as d:
    # ---------------------------------------------------------------- the store (auth.py)
    a = Auth(os.path.join(d, "settings.json"))
    k = a.new_api_key(OWNER, "  Home   Assistant ", "control")
    check("key made, looks like one", k.startswith("sak_") and len(k) > 40)
    check("key gives its person and scope", a.api_key(k) == (OWNER, "control"))
    check("key itself not stored", k not in open(os.path.join(d, "apikeys.json"), encoding="utf-8").read())
    check("key survives restart", Auth(os.path.join(d, "settings.json")).api_key(k) == (OWNER, "control"))
    check("made-up / session-shaped / empty keys refused",
          a.api_key("sak_" + "A" * 43) is None and a.api_key(a.new_session(OWNER)) is None and a.api_key("") is None)
    lst = a.api_keys_of(OWNER)
    check("listed by name, without the key", len(lst) == 1 and lst[0]["name"] == "Home Assistant" and k not in json.dumps(lst), lst)
    for bad in [("x", "admin"), ("", "read"), ("   ", "read")]:
        try:
            a.new_api_key(OWNER, *bad)
            check(f"refused {bad}", False)
        except ValueError:
            check(f"refused {bad}", True)
    for i in range(auth_mod.MAX_API_KEYS - 1):
        a.new_api_key(OWNER, f"k{i}", "read")
    try:
        a.new_api_key(OWNER, "one too many", "read")
        check("at most MAX_API_KEYS each", False)
    except ValueError:
        check("at most MAX_API_KEYS each", True)
    check("someone else's id can't revoke it", not a.revoke_api_key("plex:1", lst[0]["id"]) and a.api_key(k))
    check("revoked by its id", a.revoke_api_key(OWNER, lst[0]["id"]) and a.api_key(k) is None)
    k2 = a.new_api_key("plex:5", "HA", "read")
    a.end_user("plex:5")
    check("signed out everywhere (lost access): their keys go", a.api_key(k2) is None)
    a.clear_sessions()
    check("a different Plex server chosen: every key goes", a.api_keys_of(OWNER) == [])

    # ---------------------------------------------------------------- through the app
    os.makedirs(os.path.join(d, "s2"))
    app.auth = Auth(os.path.join(d, "s2", "settings.json"))
    app.users = Users(os.path.join(d, "s2", "users.json"))
    app.LAN = True
    app.plex = FakePlex()
    app.browser = lambda: FakeBrowser()
    app.remote = app.remote_mod.Remote()
    app._lib["lib"] = FakeLib()
    app.shared_playlists = lambda uid: []                # (shares.json isn't read here)
    app.share_fields = lambda pid, uid: {}
    FRIEND = "plex:77"
    app.users.save(FRIEND, "Test Friend", None, "friend-token")
    app._checked[FRIEND] = time.time() + 10 ** 6       # (their access to the server: not rechecked here)
    app.remote.state(OWNER, {"id": "tv-1", "name": "Lounge TV", "kind": "tv", "state": {"playing": True, "track": {"title": "Song"}}})
    app.remote.state(FRIEND, {"id": "ph-9", "name": "Friend's phone", "kind": "phone", "state": {}})
    srv = _isolate.serve(app)     # (bound on a port the system picks: no other program can take it first)
    globals()["BASE"] = f"http://127.0.0.1:{app.PORT}"   # (that port, not the one chosen at the top)

    me = app.auth.new_session(OWNER)
    st, r = call("/api/apikeys", {"name": "Home Assistant", "scope": "control"}, cookie=me)
    ctl = r.get("key") if st == 200 else None
    check("signed in: makes a key, shown once", st == 200 and ctl and ctl.startswith("sak_"), (st, r))
    st, r = call("/api/apikeys", {"name": "Dashboard", "scope": "read"}, cookie=me)
    rd = r.get("key")
    st, r = call("/api/apikeys", cookie=me)
    check("listed without the keys", st == 200 and len(r["keys"]) == 2 and ctl not in json.dumps(r) and rd not in json.dumps(r), r)
    check("not signed in: can't make one", call("/api/apikeys", {"name": "x", "scope": "read"})[0] == 401)
    check("bad scope refused", call("/api/apikeys", {"name": "x", "scope": "owner"}, cookie=me)[0] == 400)

    st, r = call("/api/remote/devices?v=-1", key=rd, ppe=False)
    check("read key: sees its person's players (no X-PPE needed)", st == 200 and [x["id"] for x in r["devices"]] == ["tv-1"], (st, r))
    check("...and says what the key may do", r.get("scope") == "read" and call("/api/remote/devices?v=-1", key=ctl, ppe=False)[1].get("scope") == "control")
    check("the web app's own sign-in isn't told a scope", "scope" not in call("/api/remote/devices?v=-1", cookie=me)[1])
    check("read key: a player's queue", call("/api/remote/queue?id=tv-1", key=rd, ppe=False)[0] == 200)
    st, r = call("/api/remote/command", {"to": "tv-1", "cmd": "pause"}, key=rd, ppe=False)
    check("read key: can't control", st == 403, (st, r))
    st, r = call("/api/remote/command", {"to": "tv-1", "cmd": "pause"}, key=ctl, ppe=False)
    cmds = [c["cmd"] for c in app.remote.people[OWNER]["tv-1"]["cmds"]]
    check("control key: pause reaches the player", st == 200 and cmds == ["pause"], (st, r, cmds))
    for c, arg in [("load", {"tracks": [{"ratingKey": "1"}]}), ("add", {"tracks": [{"ratingKey": "1"}]}), ("name", "Hacked"),
                   ("viz", {"open": True}), ("rm", None)]:
        st, r = call("/api/remote/command", {"to": "tv-1", "cmd": c, "arg": arg}, key=ctl, ppe=False)
        check(f"control key: no '{c}'", st == 403, (st, r))
    check("...and none of those reached it", len(app.remote.people[OWNER]["tv-1"]["cmds"]) == 1)
    st, r = call("/api/remote/command", {"to": "ph-9", "cmd": "pause"}, key=ctl, ppe=False)
    check("control key: not someone else's player", st == 404, (st, r))

    st, r = call("/api/thumb?a=123&s=240", key=rd, ppe=False, raw=True)
    check("read key: an album's cover", st == 200 and r.startswith(b"\x89PNG"), (st, r[:30] if isinstance(r, bytes) else r))
    for q in ["u=/library/metadata/5/thumb/1&s=120", "p=55", "a=abs-li_1", "a=123&p=5"]:
        check(f"key: no /api/thumb?{q}", call("/api/thumb?" + q, key=rd, ppe=False)[0] == 403)
    for path, body in [("/api/playlists", None), ("/api/prefs", None), ("/api/sessions", None), ("/api/apikeys", None),
                       ("/api/apikeys", {"name": "more", "scope": "control"}), ("/api/apikeys/revoke", {"id": "x"}),
                       ("/api/remote/state", {"id": "fake", "name": "x", "kind": "web", "state": {}}),
                       ("/api/session", None), ("/api/logout", {}), ("/api/library/refresh", {})]:
        st, r = call(path, body, key=ctl, ppe=False)
        check(f"control key: nothing else ({'POST' if body is not None else 'GET'} {path})", st == 403, (st, r))
    check("...and its key list is unchanged", len(app.auth.api_keys_of(OWNER)) == 2)

    # ---------------------------------------------------------------- choosing what plays: a "play" key
    st, r = call("/api/apikeys", {"name": "Voice", "scope": "play"}, cookie=me)
    pk = r.get("key")
    check("play key made", st == 200 and pk, (st, r))
    check("...says it's a play key", call("/api/remote/devices?v=-1", key=pk, ppe=False)[1].get("scope") == "play")
    for path in ["/api/remote/playlists", "/api/remote/playlist?id=9001", "/api/remote/find?q=numb"]:
        st, r = call(path, key=ctl, ppe=False)
        check(f"control key: no {path}", st == 403 and "Choose Music" in r.get("error", ""), (st, r))
    st, r = call("/api/remote/play", {"to": "tv-1", "playlist": "9001"}, key=ctl, ppe=False)
    check("control key: can't play a playlist", st == 403, (st, r))
    st, r = call("/api/remote/playlists", key=pk, ppe=False)
    check("play key: the person's playlists, names only", st == 200 and [x["title"] for x in r["playlists"]] == ["Favourites", "Gym"]
          and set(r["playlists"][0]) == {"id", "title", "count", "smart"}, (st, r))
    st, r = call("/api/remote/playlist?id=9001", key=pk, ppe=False)
    check("play key: a playlist's songs, without files or plays", st == 200 and [x["title"] for x in r["items"]] == ["Numb", "In the End", "Crawling"]
          and "file" not in json.dumps(r) and "plays" not in r["items"][0], (st, r))
    check("play key: not a playlist that isn't theirs", call("/api/remote/playlist?id=5555", key=pk, ppe=False)[0] == 404)
    st, r = call("/api/remote/find?q=" + urllib.parse.quote("In The End from my favourite playlist"), key=pk, ppe=False)
    top = r["results"][0] if st == 200 and r.get("results") else {}
    check("play key: finds 'In The End from my favourite playlist'", (top.get("kind"), top.get("playlist"), top.get("track")) == ("song", "9001", "12"), (st, r))
    n0 = len(app.remote.people[OWNER]["tv-1"]["cmds"])
    st, r = call("/api/remote/play", {"to": "tv-1", "playlist": "9001", "track": "12"}, key=pk, ppe=False)
    c = app.remote.people[OWNER]["tv-1"]["cmds"][-1]
    a_ = c["arg"]
    check("play key: plays it there, from that song", st == 200 and r.get("title") == "In the End" and r.get("playlist") == "Favourites"
          and c["cmd"] == "load" and [x["ratingKey"] for x in a_["tracks"]] == ["11", "12", "13"] and a_["index"] == 1
          and a_["from"] == "Playlist: Favourites" and a_["play"] and not a_["shuffled"], (st, r, c))
    st, r = call("/api/remote/play", {"to": "tv-1", "playlist": "9001", "track": "11", "shuffle": True}, key=pk, ppe=False)
    a_ = app.remote.people[OWNER]["tv-1"]["cmds"][-1]["arg"]
    check("...shuffled: that song first, then the rest", st == 200 and a_["index"] == 0 and a_["tracks"][0]["ratingKey"] == "11"
          and sorted(x["ratingKey"] for x in a_["tracks"]) == ["11", "12", "13"] and a_["shuffled"], a_)
    st, r = call("/api/remote/play", {"to": "tv-1", "track": "12"}, key=pk, ppe=False)
    a_ = app.remote.people[OWNER]["tv-1"]["cmds"][-1]["arg"]
    check("...a library song by id", st == 200 and [x["ratingKey"] for x in a_["tracks"]] == ["12"] and "_t" not in a_["tracks"][0], (st, r, a_))
    n1 = len(app.remote.people[OWNER]["tv-1"]["cmds"])
    for body, want in [({"to": "tv-1", "playlist": "9001", "track": "21"}, 404), ({"to": "tv-1", "playlist": "5555"}, 404),
                       ({"to": "tv-1", "track": "777"}, 404), ({"to": "tv-1"}, 400), ({"to": "ph-9", "playlist": "9001"}, 404),
                       ({"to": "tv-1", "tracks": [{"ratingKey": "1"}]}, 400)]:
        st, r = call("/api/remote/play", body, key=pk, ppe=False)
        check(f"play key: refused {body}", st == want, (st, r))
    check("...and none of those reached the player", len(app.remote.people[OWNER]["tv-1"]["cmds"]) == n1 and n1 == n0 + 3)
    st, r = call("/api/remote/command", {"to": "tv-1", "cmd": "load", "arg": {"tracks": [{"ratingKey": "1"}]}}, key=pk, ppe=False)
    check("play key: still no raw 'load' (only by id, through /play)", st == 403, (st, r))
    for path, body in [("/api/playlists", None), ("/api/playlists/9001", None), ("/api/search?q=end", None),
                       ("/api/playlists/delete", {"playlistId": "9001"}), ("/api/apikeys", None), ("/api/prefs", None)]:
        st, r = call(path, body, key=pk, ppe=False)
        check(f"play key: nothing else ({'POST' if body is not None else 'GET'} {path})", st == 403, (st, r))

    check("made-up key refused", call("/api/remote/devices?v=-1", key="sak_" + "B" * 43, ppe=False)[0] == 401)
    check("a session token as a key refused", call("/api/remote/devices?v=-1", key=me, ppe=False)[0] == 401)
    # ---------------------------------------------------------------- allowed or not (Settings > People, 2026-11-13)
    fme = app.auth.new_session(FRIEND)
    st, r = call("/api/apikeys", {"name": "Friend HA", "scope": "control"}, cookie=fme)
    check("not allowed: a friend can't make a key", st == 403, (st, r))
    check("...or download the Home Assistant integration", call("/api/apikeys/homeassistant.zip", cookie=fme, raw=True)[0] == 403)
    check("...and the app isn't offered it", app.can_info(FRIEND)["apikeys"] is False and app.can_info(OWNER)["apikeys"] is True)
    app.set_grants(FRIEND, ["apikeys"])
    st, r = call("/api/apikeys", {"name": "Friend HA", "scope": "control"}, cookie=fme)
    fk = r.get("key")
    check("allowed: the friend makes a key", st == 200 and fk, (st, r))
    st, r = call("/api/remote/devices?v=-1", key=fk, ppe=False)
    check("a friend's key: their own players only", st == 200 and [x["id"] for x in r["devices"]] == ["ph-9"], (st, r))
    app.set_grants(FRIEND, [])
    st, r = call("/api/remote/devices?v=-1", key=fk, ppe=False)
    check("not allowed any more: the key is locked (refused, saying so)", st == 401 and "locked" in r.get("error", ""), (st, r))
    pg = next(x for x in app.people_grants()["people"] if x["id"] == FRIEND)
    check("...People shows it locked, with when it's deleted", pg["keys"]["count"] == 1 and pg["keys"]["locked"] == 1
          and abs(pg["keys"]["deleteAt"] - time.time() - 30 * 86400) < 60, pg)
    check("...still listed for them, locked", app.auth.api_keys_of(FRIEND)[0].get("locked"))
    app.set_grants(FRIEND, ["apikeys", "books"])
    check("allowed again in time: it works again", call("/api/remote/devices?v=-1", key=fk, ppe=False)[0] == 200
          and not app.auth.api_keys_of(FRIEND)[0].get("locked"))
    app.set_grants(FRIEND, ["books"])
    for v in app.auth._keys.values():                   # (as if locked 31 days ago)
        if v["uid"] == FRIEND:
            v["locked"] -= 31 * 86400
    check("locked 30 days: deleted", call("/api/remote/devices?v=-1", key=fk, ppe=False)[0] == 401
          and app.auth.api_keys_of(FRIEND) == [] and app.auth.api_key_locked(fk) is None)
    check("...for good: allowed again, nothing comes back", (app.set_grants(FRIEND, ["apikeys"]) or True)
          and app.auth.api_keys_of(FRIEND) == [])
    fk2 = call("/api/apikeys", {"name": "Friend HA 2", "scope": "read"}, cookie=fme)[1]["key"]
    app.set_grants(FRIEND, [])
    st, r = call("/api/people/apikeys/wipe", {"id": FRIEND}, cookie=fme)
    check("Delete Keys: not by the friend", st == 403, (st, r))
    st, r = call("/api/people/apikeys/wipe", {"id": FRIEND}, cookie=me)
    pg = next(x for x in r["people"] if x["id"] == FRIEND) if st == 200 else {}
    check("Delete Keys: the owner deletes them at once", st == 200 and pg["keys"]["count"] == 0 and app.auth.api_keys_of(FRIEND) == [], (st, r))
    check("...and the key is plainly invalid", "locked" not in call("/api/remote/devices?v=-1", key=fk2, ppe=False)[1]["error"])
    check("Delete Keys: someone unknown", call("/api/people/apikeys/wipe", {"id": "plex:4040"}, cookie=me)[0] == 404)
    app.set_grants(FRIEND, ["apikeys"])
    fk = app.auth.new_api_key(FRIEND, "Friend HA 3", "control")
    # the first start with this: those who already had keys keep being allowed
    app.set_grants(FRIEND, [])
    app.auth.unlock_api_keys(FRIEND)                   # (as before there was anything to lock)
    app.auth.save_setting("apikeysGranted", None)
    app.grant_apikeys_once()
    check("first start: a friend with keys stays allowed", app.may(FRIEND, "apikeys")
          and call("/api/remote/devices?v=-1", key=fk, ppe=False)[0] == 200)
    app.grant_apikeys_once()
    check("...only once", app.auth.settings.get("apikeysGranted") is True)
    app.users.remove(FRIEND)
    check("person removed: their key refused", call("/api/remote/devices?v=-1", key=fk, ppe=False)[0] == 401)

    kid = next(x["id"] for x in app.auth.api_keys_of(OWNER) if x["name"] == "Dashboard")
    st, r = call("/api/apikeys/revoke", {"id": kid}, cookie=me)
    check("revoked in Settings", st == 200 and len(r["keys"]) == 2, (st, r))
    check("revoked key refused at once", call("/api/remote/devices?v=-1", key=rd, ppe=False)[0] == 401)
    check("revoking again: already gone", call("/api/apikeys/revoke", {"id": kid}, cookie=me)[0] == 404)
    check("the web app's own sign-in still works", call("/api/remote/devices?v=-1", cookie=me)[0] == 200)
    # the Home Assistant integration, to download: signed in only, never with a key
    import io, zipfile
    st, z = call("/api/apikeys/homeassistant.zip", cookie=me, raw=True)
    names = zipfile.ZipFile(io.BytesIO(z)).namelist() if st == 200 else []
    check("signed in: downloads the Home Assistant integration", st == 200 and "custom_components/stormamp/manifest.json" in names
          and "custom_components/stormamp/media_player.py" in names and "custom_components/stormamp/translations/en.json" in names
          and "README.md" in names, (st, names))
    check("...without tests, caches or anything else", all(n.startswith("custom_components/stormamp/") or n == "README.md" for n in names)
          and not any("__pycache__" in n or n.endswith(".pyc") or "test" in n for n in names), names)
    check("...not with a key", call("/api/apikeys/homeassistant.zip", key=ctl, ppe=False)[0] == 403)
    check("...not signed out", call("/api/apikeys/homeassistant.zip")[0] == 401)
    seen = app.auth.api_keys_of(OWNER)[0]["seen"]
    check("last use noted", seen and abs(seen - time.time()) < 60, seen)

    # ---------------------------------------------------------------- a stream key ends with its sign-in (2026-11-20)
    tv = app.auth.new_session(OWNER)
    st, r = call("/api/streamkey", cookie=tv)
    sk = urllib.parse.quote(r["key"])
    check("stream key: names its sign-in", st == 200 and len(r["key"].split(".")) == 4, r)
    check("stream key: opens a cover with no sign-in", call("/api/thumb?a=123&s=240&k=" + sk, ppe=False, raw=True)[0] == 200)
    old = app.auth.stream_key(OWNER)[0]
    check("stream key: one from before (no sign-in named) still works",
          call("/api/thumb?a=123&s=240&k=" + urllib.parse.quote(old), ppe=False, raw=True)[0] == 200)
    check("stream key: can't be cut down to one from before",
          call("/api/thumb?a=123&s=240&k=" + urllib.parse.quote(".".join(r["key"].split(".")[:2] + r["key"].split(".")[3:])), ppe=False)[0] == 401)
    # (2026-11-25: a music video Plex converts for the TV, its playlists and pieces, open with it too; nothing else of videos)
    hls = "/api/video/50/700/hls/"
    was_videos = app.artist_videos
    app.artist_videos = lambda px, a: {"videos": [], "tracks": {}}   # (no Plex here: past the gate, "No such music video")
    try:
        for p in (hls + "start.m3u8?s=0123456789abcdef01234567", hls + "session/0123456789abcdef01234567/base/index.m3u8",
                  hls + "session/0123456789abcdef01234567/base/00001.ts", hls + "stop?s=0123456789abcdef01234567"):
            st, r = call(p + ("&" if "?" in p else "?") + "k=" + sk, ppe=False)
            check(f"stream key: lets the TV's player through to {p.split('/hls/')[1].split('?')[0]}", st == 404 and "music video" in str(r), (st, r))
            check("...not with no key", call(p, ppe=False)[0] == 401)
        check("stream key: doesn't open an artist's video list", call("/api/videos/50?k=" + sk, ppe=False)[0] == 401)
        st = call(hls + "session/a/..%2F..%2F..%2Fx?k=" + sk, ppe=False)[0]
        check("stream key: nor a path out of the hls folder", st in (401, 404), st)
    finally:
        app.artist_videos = was_videos
    app.auth.logout(tv)
    check("stream key: gone once that device is signed out", call("/api/thumb?a=123&s=240&k=" + sk, ppe=False)[0] == 401)
    check("stream key: ...for a converted video too", call(hls + "start.m3u8?s=0123456789abcdef01234567&k=" + sk, ppe=False)[0] == 401)

    # ---------------------------------------------------------------- a kept answer is its sign-in's (2026-11-20)
    rq = urllib.request.Request(BASE + "/api/thumb?a=123&s=240", headers={"Cookie": f"{auth_mod.COOKIE}={me}"})
    with urllib.request.urlopen(rq, timeout=30) as resp:
        check("a cover the browser may keep is kept as that sign-in's (Vary: Cookie)",
              "private" in (resp.headers.get("Cache-Control") or "") and "cookie" in (resp.headers.get("Vary") or "").lower(), dict(resp.headers))
    rq = urllib.request.Request(BASE + "/api/apikeys", headers={"Cookie": f"{auth_mod.COOKIE}={me}"})
    with urllib.request.urlopen(rq, timeout=30) as resp:
        check("...an answer that's never kept needs none", "cookie" not in (resp.headers.get("Vary") or "").lower())

    # ---------------------------------------------------------------- the home address proves itself (2026-11-20)
    import hashlib
    import hmac

    def ask(path, cookie=None, host=None, https=False):
        h = {}
        if cookie:
            h["Cookie"] = f"{auth_mod.COOKIE}={cookie}"
        if host:
            h["Host"] = host
        if https:
            h["X-Forwarded-Proto"] = "https"
        try:
            with urllib.request.urlopen(urllib.request.Request(BASE + path, headers=h), timeout=30) as resp:
                return resp.status, json.loads(resp.read() or b"null")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"null")

    check("home secret: not at the home address (it would go in the clear)", ask("/api/home/secret", cookie=me)[0] == 403)
    kept = app.auth.settings.get("public")
    app.auth.settings["public"] = {"host": "music.example.com", "proxy": "127.0.0.1"}   # (as if through the proxy)
    try:
        st, r = ask("/api/home/secret", cookie=me, host="music.example.com", https=True)
        check("home secret: given over the web address, signed in", st == 200 and len(r["sid"]) == 16 and len(r["secret"]) == 64, (st, r))
        check("home secret: not signed out", ask("/api/home/secret", host="music.example.com", https=True)[0] == 401)
        n = "0123456789abcdef" * 2
        check("home proof: never through the proxy (nothing elsewhere can pass the question on)",
              ask(f"/api/home/proof?sid={r['sid']}&n={n}", host="music.example.com", https=True)[0] == 404)
    finally:
        if kept is None:
            app.auth.settings.pop("public", None)
        else:
            app.auth.settings["public"] = kept
    st, p = ask(f"/api/home/proof?sid={r['sid']}&n={n}")
    want = hmac.new(r["secret"].encode("ascii"), n.encode("ascii"), hashlib.sha256).hexdigest()
    check("home proof: the app's number signed with the secret, with no sign-in sent", st == 200 and p["proof"] == want, (st, p))
    st, p2 = ask(f"/api/home/proof?sid={'0' * 16}&n={n}")
    check("home proof: none for a sign-in that doesn't exist (audit 2026-11-20)", st == 404, (st, p2))
    check("home proof: a made-up number has to look like one", ask(f"/api/home/proof?sid={r['sid']}&n=abc")[0] == 404
          and ask(f"/api/home/proof?sid=xyz&n={n}")[0] == 404)

    # (audit 2026-11-27, M14) a plain http web address over Tailscale gets the secret too; plain http any other way
    # doesn't, so the apps never fall back on a bare answer from the home address
    for a, want in [("100.64.0.1", True), ("100.101.102.103", True), ("100.127.255.255", True), ("100.63.255.255", False),
                    ("100.128.0.1", False), ("10.1.2.6", False), ("192.168.1.2", False), ("8.8.8.8", False),
                    ("fd7a:115c:a1e0::1", True), ("fd7a:115c:a1e1::1", False), ("::ffff:100.70.0.1", True),
                    ("fe80::1%3", False), ("nonsense", False)]:
        check(f"Tailscale address? {a}: {want}", app._tailnet(a) is want)
    real = app._tailnet
    try:
        app._tailnet = lambda a: True                  # (as if this request came from a Tailscale address)
        st, r2 = ask("/api/home/secret", cookie=me)
        check("home secret: given over plain http straight from a Tailscale address", st == 200 and r2.get("sid") == r["sid"], st)
        check("...still not signed out", ask("/api/home/secret")[0] == 401)
        app.auth.settings["public"] = {"host": "music.example.com", "proxy": "127.0.0.1"}
        check("...but not plain http through the proxy (the address there isn't the link it came over)",
              ask("/api/home/secret", cookie=me, host="music.example.com")[0] == 403)
    finally:
        app._tailnet = real
        if kept is None:
            app.auth.settings.pop("public", None)
        else:
            app.auth.settings["public"] = kept
    check("home secret: not over plain http from an address on the home network", ask("/api/home/secret", cookie=me)[0] == 403)
    for f, src in [("Home.cs", "windows/StormAmpPlayer/Home.cs"), ("Server.kt", "android/app/src/main/java/io/github/stormamp/Server.kt"),
                   ("Account.kt", "android/wear/src/main/java/io/github/stormamp/wear/Account.kt")]:
        code = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), *src.split("/")), encoding="utf-8").read()
        check(f"{f}: the home address is never taken on a bare answer (no manifest-only check)",
              "manifest.webmanifest" not in code and "/api/home/proof" in code)
    srv.shutdown()

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
