r"""The year video made in the background and told of when it's ready (app.yv_start, notify_jobs' "yearvideo" jobs),
with a stand-in for the video maker: no ffmpeg run, no Plex, nothing written outside a temporary folder.

    python -I tests\check_yearvideo_notify.py
"""
import os
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
import push  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


class FakeBrowser:
    albums = {"al1": {"thumb": "/library/metadata/al1/thumb/1"}}


app.browser = lambda: FakeBrowser()
go, made = threading.Event(), []


def fake_make(d, out, ff, image, song, work, progress=None, **k):
    progress("Drawing slide 1 of 9")
    go.wait(10)
    if d.get("fail"):
        raise RuntimeError("ffmpeg fell over")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "wb") as f:
        f.write(b"fake mp4")
    made.append((d["year"], d["topSongs"][0].get("thumb")))
    return 33.0


app.yearvideo.make = fake_make
S = {"at": 0, "syncs": [], "uploads": None, "downloads": [], "readalong": None, "audible": None, "backup": None, "tidalpay": None}


def jobs(uid):
    return [j for j in app.notify_jobs(uid, {**S, "at": time.time()}) if j["kind"] == "yearvideo"]


def wait_for(cond, secs=10):
    end = time.time() + secs
    while time.time() < end and not cond():
        time.sleep(0.05)
    return cond()


check("a kind phones and the Windows app can switch", "yearvideo" in push.KINDS)
check("everyone can be told of their own (not only the owner)", "yearvideo" in app.notify_kinds("plex:9")
      and "yearvideo" in app.notify_kinds(app.OWNER))

YEAR = {"year": 2026, "soFar": True, "plays": 10, "minutes": 30, "topSongs": [{"ratingKey": "1", "albumKey": "al1"}]}
job = app.yv_start("plex:9", dict(YEAR))
check("started in the background", job["state"] in ("waiting", "making"))
wait_for(lambda: job["step"] == "Drawing slide 1 of 9")
j = jobs("plex:9")
check("while it's made: one job going, with its step", len(j) == 1 and j[0]["state"] == "running" and j[0]["id"] == "yv:2026"
      and j[0]["text"] == "Drawing slide 1 of 9" and "2026" in j[0]["title"], f"{j}")
check("nobody else is told of it", jobs("plex:7") == [] and jobs(app.OWNER) == [])
again = app.yv_start("plex:9", dict(YEAR))
check("asking again while it's made: the same one, not a second", again is job)
go.set()
check("made", wait_for(lambda: job["state"] == "ready"), f"{job}")
j = jobs("plex:9")
check("then: told it's ready, once (its time in its id)", len(j) == 1 and j[0]["state"] == "done"
      and j[0]["id"].startswith("yv:2026:") and j[0]["title"] == "Your 2026 video is ready"
      and "Share as a Video" in j[0]["text"], f"{j}")
check("its top song's cover found from the album", made == [(2026, "/library/metadata/al1/thumb/1")], f"{made}")

# asked again (a new look, after a restart): nothing new made by yv_start's caller unless asked: see the route below
app._yv["jobs"].clear()
check("...and once its job is forgotten, not told of again", jobs("plex:9") == [], f"{jobs('plex:9')}")

# one that fails: told it failed
go.clear()
j3 = app.yv_start("plex:5", {**YEAR, "year": 2025, "fail": True})
go.set()
wait_for(lambda: j3["state"] == "failed")
j = jobs("plex:5")
check("a failed one: told it couldn't be made", len(j) == 1 and j[0]["state"] == "failed"
      and j[0]["title"] == "Couldn't make your 2025 video", f"{j}")

# long after: no longer listed
for x in app._yv["jobs"].values():
    if x.get("endedAt"):
        x["endedAt"] -= app.RECENT + 1
check("over RECENT ago: gone from the list", jobs("plex:9") == [] and jobs("plex:5") == [])

# the route, called as the router calls it: m is whether the path matched (True), not the method (7 Dec: taking it
# for the method answered every POST "none", and the page asked again hundreds of times)
import json  # noqa: E402


def call(method, uid, y, again=None, plays=10):
    h = app.Handler.__new__(app.Handler)
    h.uid, h.command = uid, method
    h._body = lambda: {"y": y, **({"again": again} if again is not None else {})}
    h._fy_year = lambda yy: json.loads(json.dumps({**YEAR, "year": int(yy), "plays": plays}))
    h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
    h._api_foryou_video("/api/foryou/video", {"y": [str(y)]}, True)
    return h.out


go.clear()
st, out = call("GET", "plex:4", 2024)
check("route GET before asking: nothing made", st == 200 and out["state"] == "none", f"{out}")
st, out = call("POST", "plex:4", 2024)
check("route POST: starts it (not 'none')", st == 200 and out["state"] in ("waiting", "making"), f"{out}")
st, out = call("GET", "plex:4", 2024)
check("route GET: the one going", out["state"] in ("waiting", "making"), f"{out}")
go.set()
wait_for(lambda: call("GET", "plex:4", 2024)[1]["state"] == "ready")
st, out = call("GET", "plex:4", 2024)
check("route GET once made: ready, with where to fetch it, when, and up to date",
      out["state"] == "ready" and out["url"].startswith("/api/foryou/video/file?y=2024") and out["madeAt"] > 0
      and out["stale"] is False, f"{out}")
n = len(made)
st, out = call("POST", "plex:4", 2024)
check("asked again (the box opened again): the one kept, not made again", out["state"] == "ready" and len(made) == n, f"{out}")
st, out = call("POST", "plex:4", 2024, plays=11)
check("numbers changed since: still the one kept, said to be out of date", out["state"] == "ready" and out["stale"] is True
      and len(made) == n, f"{out}")
url1 = out["url"]
go.clear()
st, out = call("POST", "plex:4", 2024, again=True, plays=11)
check("Make a New One: a new one is made", out["state"] in ("waiting", "making"), f"{out}")
st, out2 = call("POST", "plex:4", 2024, again=True, plays=11)
check("...asked twice: still the one being made, not a second", out2["state"] in ("waiting", "making")
      and sum(1 for k in app._yv["jobs"] if k == ("plex:4", 2024)) == 1)
go.set()
wait_for(lambda: call("GET", "plex:4", 2024, plays=11)[1]["state"] == "ready")
st, out = call("GET", "plex:4", 2024, plays=11)
check("...then up to date, at a new address (no old copy from a cache)", out["stale"] is False and out["url"] != url1
      and len(made) == n + 1, f"{out}")
go.clear()
call("POST", "plex:4", 2024, again=True, plays=12)
go.set()


def failed_one():
    j = app._yv["jobs"][("plex:4", 2024)]
    return j["state"] in ("ready", "failed")


wait_for(failed_one)
st, out = call("GET", "plex:4", 2024, plays=12)
check("a new one made fine replaces it", out["state"] == "ready" and out["stale"] is False, f"{out}")
go.clear()
orig = app.yearvideo.make
app.yearvideo.make = lambda d, *a, **k: (_ for _ in ()).throw(RuntimeError("ffmpeg fell over"))
call("POST", "plex:4", 2024, again=True, plays=13)
wait_for(lambda: app._yv["jobs"][("plex:4", 2024)]["state"] == "failed")
st, out = call("GET", "plex:4", 2024, plays=13)
check("a new one that fails: the kept one still there, with why", out["state"] == "ready" and out["stale"] is True
      and out["error"].startswith("Couldn't make the video"), f"{out}")
app.yearvideo.make = orig

# ---- the albums' genres, read from Plex a genre at a time (plex.album_genres: Settings › Genres)
import plex as plexmod  # noqa: E402
px = plexmod.Plex.__new__(plexmod.Plex)
asked_p = []
px._req = lambda method, path, params=None, **k: (asked_p.append(path), {"MediaContainer": {"Directory": [
    {"key": "11", "title": "Metalcore"}, {"key": "12", "title": "Pop"}]}})[1]
px._paged = lambda path, params=None, **k: {"11": [{"ratingKey": 1}, {"ratingKey": 2}], "12": [{"ratingKey": 2}, {"ratingKey": 3}]}[params["genre"]]
check("plex.album_genres: each album's genres, from a list per genre",
      px.album_genres("5") == {"1": ["Metalcore"], "2": ["Metalcore", "Pop"], "3": ["Pop"]} and asked_p == ["/library/sections/5/genre"])

print(f"\n{'ALL PASSED' if not fails else f'{fails} FAILED'}")
sys.exit(1 if fails else 0)
