"""The now-playing cover's public address (Show On Discord): auth.cover_key / cover_thumb, app.py
_api_nowart and _now_cover. No network, no real Plex; your real settings.json is not touched.

    python tests\\check_nowart.py
"""
import os
import re
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
import app  # noqa: E402
import auth as auth_mod  # noqa: E402
from auth import OWNER, Auth  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


THUMB = "/library/metadata/4321/thumb/1699999999"

with tempfile.TemporaryDirectory() as d:
    a = Auth(os.path.join(d, "settings.json"))

    # ---- the key itself
    key = a.cover_key(THUMB)
    check("a cover key names its own cover back", a.cover_thumb(key) == THUMB, a.cover_thumb(key))
    check("the key is the shape the public address allows",
          re.fullmatch(r"[A-Za-z0-9_-]{4,400}\.\d{10,12}\.[0-9a-f]{32}", key) is not None, key)
    body, exp, sig = key.split(".")
    check("a changed cover is refused", a.cover_thumb(a.cover_key("/library/metadata/1/thumb/2").split(".")[0]
                                                      + "." + exp + "." + sig) is None)
    check("a changed signature is refused", a.cover_thumb(f"{body}.{exp}.{'0' * 32}") is None)
    check("a longer life is refused", a.cover_thumb(f"{body}.{int(exp) + 86400}.{sig}") is None)
    check("nonsense is refused", a.cover_thumb("rubbish") is None and a.cover_thumb("") is None
          and a.cover_thumb(None) is None)

    old = f"{body}.{int(time.time()) - 10}"
    check("an expired key is refused", a.cover_thumb(old + "." + a._cover_sig(old)) is None)

    # a stream key and a cover key are signed with the same secret, under different names: neither
    # can be used as the other (so a cover address can never be a way in)
    sk, _ = a.stream_key(OWNER)
    check("a stream key is not a cover key", a.cover_thumb(sk) is None)
    check("a cover key is not a stream key", a.stream_user(key) is None)

    check("it survives a restart", Auth(os.path.join(d, "settings.json")).cover_thumb(key) == THUMB)

# ---- what the page asks for, and what the public address serves
TRACKS = {"11": {"ratingKey": "11", "title": "Thinking", "artist": "Against the Current", "album": "Thinking",
                 "albumKey": "100", "duration": 180000},
          "12": {"ratingKey": "12", "title": "Coverless", "artist": "Nobody", "album": "Nothing",
                 "albumKey": "101", "duration": 100000}}


class Lib:
    def get(self, rk):
        return TRACKS.get(rk)


class Browse:
    artist_by_key = {}
    albums = {"100": {"key": "100", "title": "Thinking", "artist": "Against the Current", "year": 2018, "thumb": THUMB},
              "101": {"key": "101", "title": "Nothing", "artist": "Nobody", "year": 2001, "thumb": None}}


app._lib.update(lib=Lib(), browse=Browse(), loadedAt=1)
with tempfile.TemporaryDirectory() as d:
    app.auth = Auth(os.path.join(d, "settings.json"))
    asked = []

    class FakePlex:
        def thumb(self, path, size):
            asked.append((path, size))
            return b"\x89PNG-ish", "image/png"

    app.plex = FakePlex()

    def call(method, m):
        h = app.Handler.__new__(app.Handler)
        h.uid, h.command, h.out = OWNER, "GET", None
        h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data, k.get("headers") or {}))
        try:
            getattr(h, method)("", {}, m)
            return h.out
        except app.ApiError as e:
            return (e.status, str(e), {})

    r = call("_api_nowart", {1: "11"})
    path = r[1].get("path") if isinstance(r[1], dict) else None
    check("a song with a cover gets a path", r[0] == 200 and (path or "").startswith("/nowart/"), r)
    check("the path's key names that song's album cover", app.auth.cover_thumb((path or "").split("/nowart/")[-1]) == THUMB)

    r = call("_api_nowart", {1: "12"})
    check("a song with no cover gets no path", r[0] == 200 and r[1] == {"path": None}, r)
    r = call("_api_nowart", {1: "999"})
    check("a song that isn't there gets no path", r[0] == 200 and r[1] == {"path": None}, r)

    was = app._lib["loadedAt"]
    app._lib["loadedAt"] = None
    r = call("_api_nowart", {1: "11"})
    check("while the library is still being read: no path, not an error", r[0] == 200 and r[1] == {"path": None}, r)
    app._lib["loadedAt"] = was

    h = app.Handler.__new__(app.Handler)
    h.uid, h.command, h.out = None, "GET", None
    h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data, k.get("headers") or {}))

    def cover(key):
        h.out = None
        try:
            h._now_cover(key)
            return h.out
        except app.ApiError as e:
            return (e.status, str(e), {})

    got = cover((path or "").split("/nowart/")[-1])
    check("the public address serves the picture, without signing in", got[0] == 200 and got[1] == b"\x89PNG-ish", got[:2])
    check("...from Plex, at a sensible size", asked == [(THUMB, 480)], asked)
    check("...and may be kept by anyone", "public" in (got[2].get("Cache-Control") or ""), got[2])
    check("a made-up key gets nothing", cover("rubbish.1799999999." + "0" * 32)[0] == 404)

    # the key says what to fetch, so it must only ever be able to say "a cover"
    bad = app.auth.cover_key("/library/sections/1/all")
    check("a key naming anything but a cover is refused", cover(bad)[0] == 404, cover(bad))

print(f"\n{'all passed' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
