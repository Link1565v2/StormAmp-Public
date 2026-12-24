"""Offline: /api/videos/all (app.all_videos, 24 Dec 2026), every music video at once for StormLight's own StormAmp
screen. Made-up artists and videos in a stand-in cache: Plex is never asked (a stand-in artist_videos that fails if
it is). Checks the fields each video has, the order, paging, "ready" and "missing", that someone other than the owner
sees only the music library's artists, and that the route comes before /api/videos/<artistKey>.

    python tests\\run_all.py videos_all
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import videos  # noqa: E402
from auth import OWNER  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


class Browser:
    artist_by_key = {"10": {"title": "Kiss"}, "20": {"title": "AC/DC"}, "30": {"title": "Abba"}, "40": {"title": "Muse"}}


def vid(rk, title, **kw):
    return {"ratingKey": rk, "title": title, "duration": 200000, "resolution": "1080", "width": 1920, "height": 1080,
            "container": "mp4", "videoCodec": "h264", "audioCodec": "aac", "variant": "", "live": False, "year": "1998",
            "song": title.lower(), "thumb": "/library/metadata/%s/thumb/1" % rk, "file": "C:/secret/path.mp4",
            "part": "/library/parts/1/file.mp4", **kw}


def plex_asked(*a, **k):
    raise AssertionError("all_videos asked Plex (artist_videos)")


asked_walk = []
app._lib["lib"] = {}                                   # (the library's read: not None)
app.browser = lambda: Browser
app.current_server_id = lambda: "S1"
app._mv_song_artists = lambda: {"10", "20", "30", "40", "99"}   # (99: gone from the library)
app.artist_videos = plex_asked
app.mv_songs_now = lambda: asked_walk.append(1)
app.in_music = lambda k: k in Browser.artist_by_key
app.video_cache = videos.Cache(ttl=1)
app.video_cache.data = {
    ("S1", "10"): (0, {"videos": [vid("102", "Psycho Circus"), vid("101", "Detroit Rock City", live=True)], "tracks": {}}),
    ("S1", "20"): (0, {"videos": [vid("201", "Thunderstruck")], "tracks": {}}),
    ("S1", "30"): (0, {"videos": [], "tracks": {}}),   # (looked at, none)
    ("S0", "40"): (0, {"videos": [vid("401", "Uprising")], "tracks": {}}),   # (another server's: not this one's)
}
app.mv_songs.at, app.mv_songs.server = 0.0, None

d = app.all_videos(OWNER)
check("asks the walk to start (mv_songs_now), never Plex itself", asked_walk == [1])
check("not ready before the walk's been done once", d["ready"] is False, d)
check("Muse not looked at on this server: missing", d["missing"] == 1, d)
check("every kept video, oldest cache entries too (peek ignores ttl)", d["total"] == 3, d)
check("by artist, then title", [v["ratingKey"] for v in d["videos"]] == ["201", "101", "102"], [v["ratingKey"] for v in d["videos"]])
want = {"artistKey", "artist", "ratingKey", "title", "song", "variant", "live", "year", "duration", "thumb", "container",
        "videoCodec", "audioCodec", "resolution", "width", "height"}
first = d["videos"][1]
check("each video's fields: /api/videos/<artistKey>'s plus artistKey and artist", set(first) == want, sorted(set(first) ^ want))
check("artist key and name", (first["artistKey"], first["artist"]) == ("10", "Kiss"), first)
check("thumb is only whether it has one (its Plex path isn't handed out)", first["thumb"] is True)
check("no file paths or Plex parts handed out", "file" not in first and "part" not in first)
check("live kept", first["live"] is True)
check("one page holds them all: next is null", d["next"] is None and d["offset"] == 0)

app.mv_songs.at, app.mv_songs.server = 1.0, "S1"
check("ready once walked on this server", app.all_videos(OWNER)["ready"] is True)
app.mv_songs.server = "S0"
check("not ready when the walk was another server's", app.all_videos(OWNER)["ready"] is False)
app.mv_songs.server = "S1"

p1 = app.all_videos(OWNER, 0, 2)
p2 = app.all_videos(OWNER, p1["next"], 2)
check("page 1 of 2", [v["ratingKey"] for v in p1["videos"]] == ["201", "101"] and p1["next"] == 2, p1)
check("page 2: the rest, next null", [v["ratingKey"] for v in p2["videos"]] == ["102"] and p2["next"] is None, p2)
check("a limit of 0 is taken as 1", len(app.all_videos(OWNER, 0, 0)["videos"]) == 1)
check("past the end: empty", app.all_videos(OWNER, 50)["videos"] == [])

app.in_music = lambda k: k != "20"                     # (someone else: only the music library's artists)
other = app.all_videos("someone-else")
check("someone else: only the music library's artists", {v["artistKey"] for v in other["videos"]} == {"10"}, other)
check("the owner still sees them all", app.all_videos(OWNER)["total"] == 3)

app._lib["lib"] = None
check("library not read yet: empty, not ready", app.all_videos(OWNER) == {"ready": False, "missing": 0, "total": 0,
                                                                          "offset": 0, "next": None, "videos": []})

paths = [r[1] for r in app.API_ROUTES]
i_all = paths.index("/api/videos/all")
i_one = next(i for i, r in enumerate(paths) if isinstance(r, re.Pattern) and r.pattern == r"/api/videos/(\d+)")
check("route listed before /api/videos/<artistKey>, GET, not owner-only",
      i_all < i_one and app.API_ROUTES[i_all][0] == "GET" and len(app.API_ROUTES[i_all]) == 3)

print(f"\n{'all passed' if not fails else f'{fails} failed'}")
sys.exit(1 if fails else 0)
