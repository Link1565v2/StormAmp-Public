r"""Recently Downloaded, the owner's (recent.py, app.py recent_downloads and /api/recent,
2026-11-17), with stand-ins only: a made-up library, a stand-in Tidarr and Tidal, and nothing
written outside a temporary folder. (Importing app.py itself asks the real Plex who it is once,
as it does for every check that imports it; nothing here reads the library or goes near Tidal.) Run:  python -I check_recent.py C:\\path\\to\\StormAmp

What's checked: one download is one row (an album and its songs aren't three), the window and
"All", the name kept with a download, what the library made of each one, "Needs Info", how one
Plex hasn't got yet reads, and that the endpoint is the owner's only and open to a Read API key.
"""
import os
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else ".."]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app                      # noqa: E402
import recent                   # noqa: E402
from browse import Browser      # noqa: E402
from matcher import Library     # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


NOW = int(time.time())
DAY = 86400


def track(rk, title, artist, album, album_key, **kw):
    return {"ratingKey": rk, "title": title, "artist": artist, "albumArtist": kw.get("albumArtist", artist),
            "album": album, "albumKey": album_key, "artistKey": kw.get("artistKey", "9" + album_key),
            "year": kw.get("year"), "disc": 1, "track": kw.get("n", 1), "duration": 200000,
            "addedAt": kw.get("addedAt", NOW), "plays": 0, "lastPlayed": None, "rating": None,
            "file": kw.get("file", f"L:\\Music\\{artist}\\{album}\\{rk}.flac")}


TRACKS = [
    track("1", "Hey There Delilah", "Plain White T's", "Hey There Delilah", "10", year=2006),
    track("2", "Hate (I Really Don't Like You)", "Plain White T's", "Hey There Delilah", "10", year=2006, n=2),
    # everything missing: no year, no art on the album, no album artist
    track("3", "Odd Song", "Nobody", "Odd Release", "11", albumArtist=""),
    track("4", "Would You Come Home", "Guest", "Would You Come Home", "12", year=2025),
]
ALBUMS = [
    {"key": "10", "artistKey": "910", "artist": "Plain White T's", "title": "Hey There Delilah", "year": 2006,
     "date": "2006-05-01", "thumb": "/library/metadata/10/thumb"},
    {"key": "11", "artistKey": "911", "artist": "Nobody", "title": "Odd Release", "year": None, "date": "", "thumb": None},
    {"key": "12", "artistKey": "912", "artist": "Guest", "title": "Would You Come Home", "year": 2025,
     "date": "2025-01-01", "thumb": "/library/metadata/12/thumb"},
]
ARTISTS = [{"key": a["artistKey"], "title": a["artist"], "sort": a["artist"], "thumb": None} for a in ALBUMS]

app._lib.update(lib=Library([dict(t) for t in TRACKS]), browse=Browser(ARTISTS, ALBUMS, [dict(t) for t in TRACKS]),
                loadedAt=NOW, marks={}, loading=False, error=None)
app.users.name = lambda uid: "Guest" if uid == "plex:2" else None
app.auth.settings["ownerName"] = "Owner"


class FakeTidarr:
    """Tidarr's queue: only the one still downloading is still listed."""
    def queue(self, timeout=20):
        return {"800": {"state": "downloading", "type": "track", "title": "Not In Plex Yet", "artist": "Someone",
                        "error": False, "progress": [1, 10], "retryAt": None}}


app.tidarr_client = lambda: FakeTidarr()
app.tidarr_cfg = lambda: {"url": "http://nowhere", "key": "x" * 64}


class NoTidal:
    """The owner's Tidal, not signed in: nothing in these checks asks the real Tidal anything."""
    def signed_in(self):
        return False


app.SERVICES["tidal"] = NoTidal()

TMP = tempfile.mkdtemp(prefix="recent-test-")
GOT = {
    # an album download: its own entry and one per song, which is still the one row
    "album:500": {"from": "500", "kind": "album", "at": NOW - 3600, "by": "owner",
                  "title": "Hey There Delilah", "artist": "Plain White T's"},
    "501": {"from": "500", "kind": "album", "at": NOW - 3600, "by": "owner",
            "title": "Hey There Delilah", "artist": "Plain White T's"},
    "502": {"from": "500", "kind": "album", "at": NOW - 3600, "by": "owner",
            "title": "Hey There Delilah", "artist": "Plain White T's"},
    "album:600": {"from": "600", "kind": "album", "at": NOW - 2 * DAY, "by": "plex:2",
                  "title": "Odd Release", "artist": "Nobody"},
    "700": {"from": "700", "kind": "track", "at": NOW - 5 * DAY, "by": "plex:2",
            "title": "Would You Come Home", "artist": "Guest"},
    "800": {"from": "800", "kind": "track", "at": NOW - 1 * DAY, "by": "owner"},      # (no name kept: Tidarr's is used)
    "900": {"from": "900", "kind": "track", "at": NOW - 50 * DAY, "by": "owner",
            "title": "Long Ago", "artist": "Someone"},
}
app.tidarr_got = app.TidarrGot(os.path.join(TMP, "tidarr-got.json"))
app.tidarr_got._d = {k: dict(v) for k, v in GOT.items()}

# ---- recent.groups: one download, one row
rows = recent.groups(GOT, now=NOW, days=30)
check("an album and its songs are one row, nothing beyond the window",
      [(r["kind"], r["id"]) for r in rows] == [("album", "500"), ("track", "800"), ("album", "600"), ("track", "700")],
      [(r["kind"], r["id"]) for r in rows])
check("newest first", [r["at"] for r in rows] == sorted((r["at"] for r in rows), reverse=True))
check("All (the 60 days kept) reaches the old one",
      [r["id"] for r in recent.groups(GOT, now=NOW, days=60)][-1] == "900")
check("beyond what's kept isn't reached", recent.groups(GOT, now=NOW, days=90, keep_days=60) ==
      recent.groups(GOT, now=NOW, days=60, keep_days=60))
check("the name kept with a download is used", rows[0]["title"] == "Hey There Delilah" and rows[0]["artist"] == "Plain White T's")

# ---- the page's answer
d = app.recent_downloads(30)
by_id = {x["id"]: x for x in d["items"]}
check("four downloads in the last 30 days", len(d["items"]) == 4, [x["id"] for x in d["items"]])
a = by_id["500"]
check("the album download found its Plex album", a["key"] == "10" and a["editKind"] == "album" and a["tracks"] == 2,
      (a["key"], a["editKind"], a["tracks"]))
check("nothing missing on it", a["needs"] == [] and a["year"] == 2006 and a["thumb"], (a["needs"], a["year"]))
check("who asked is a name, not a uid", a["by"] == "Owner" and by_id["600"]["by"] == "Guest",
      (a["by"], by_id["600"]["by"]))
b = by_id["600"]
check("Needs Info says what the album is missing", b["needs"] == ["Year", "Art", "Album Artist"], b["needs"])
t = by_id["700"]
check("a song download found its Plex song", t["key"] == "4" and t["editKind"] == "track" and t["albumKey"] == "12",
      (t["key"], t["editKind"], t["albumKey"]))
check("a song download's own album opens it", t["needs"] == [] and t["artistKey"] == "912", t["artistKey"])
w = by_id["800"]
check("one Plex hasn't got yet: no key, Tidarr's name, how it's going",
      w["key"] is None and w["title"] == "Not In Plex Yet" and w["state"] == "downloading",
      (w["key"], w["title"], w["state"]))
check("the window is said back, with what's kept", d["days"] == 30 and d["keepDays"] == app.TidarrGot.DAYS, d["days"])
check("days is capped at what's kept", app.recent_downloads(9999)["days"] == app.TidarrGot.DAYS)
check("days defaults to 30", app.recent_downloads(None)["days"] == 30 and app.recent_downloads("")["days"] == 30)
try:
    app.recent_downloads("soon")
    check("days must be a number", False)
except app.ApiError as e:
    check("days must be a number", e.status == 400, str(e))

# ---- Tidarr off: the list still shows (no names from the queue, but nothing fails)
class Dead:
    def queue(self, timeout=20):
        raise app.tidarr.TidarrError("Couldn't reach Tidarr", 502)


app.tidarr_client = lambda: Dead()
d2 = app.recent_downloads(30)
check("Tidarr out of reach: the list still comes", len(d2["items"]) == 4 and
      {x["id"] for x in d2["items"]} == {"500", "600", "700", "800"}, [x["id"] for x in d2["items"]])
check("one with no name kept and no Tidarr reads as its Tidal id's row",
      next(x for x in d2["items"] if x["id"] == "800")["title"] == "")
check("a download with no name anywhere is matched to nothing",
      next(x for x in d2["items"] if x["id"] == "800")["key"] is None)
app.tidarr_cfg = lambda: {}
check("no Tidarr set up at all: still answers", app.recent_downloads(30)["tidarr"] is False)

# ---- a download with no name anywhere: what Tidal calls it (the ones from before names were
# kept with them, 17 Nov 2026 - they read as "Tidal album 65089317" and matched nothing)
class FakeTidal:
    """The owner's Tidal, asked only what a download is called."""
    asked = []

    def signed_in(self):
        return True

    def connect(self):
        return self

    def albums(self, ids):
        FakeTidal.asked.append(("albums", list(ids)))
        return []

    def tracks(self, ids):
        FakeTidal.asked.append(("tracks", list(ids)))
        return [{"ratingKey": "800", "title": "Odd Song", "artist": "Nobody"}] if "800" in ids else []


app._recent_noname.clear()
was, app.SERVICES["tidal"] = app.SERVICES["tidal"], FakeTidal()
d3 = app.recent_downloads(30)
n = next(x for x in d3["items"] if x["id"] == "800")
check("Tidal says what a nameless download is", n["title"] == "Odd Song", n["title"])
check("and it's matched to the library after all", n["key"] == "3" and n["editKind"] == "track", (n["key"], n["editKind"]))
check("only the nameless ones are asked about", FakeTidal.asked == [("tracks", ["800"])], FakeTidal.asked)
check("the name is kept with the download", app.tidarr_got.all()["800"]["title"] == "Odd Song")
FakeTidal.asked = []
app.recent_downloads(30)
check("so Tidal isn't asked again", FakeTidal.asked == [], FakeTidal.asked)
app.SERVICES["tidal"] = was        # (NoTidal: nothing asks the real Tidal)
app.tidarr_got._d = {k: dict(v) for k, v in GOT.items()}

# ---- the name kept as a download is queued (TidarrGot.name)
g = app.TidarrGot(os.path.join(TMP, "names.json"))
g.got("album", "500", ["501"], "owner")
g.name("album", "500", "Hey There Delilah", "Plain White T's")
g.name("album", "404", "Never Asked For", "Nobody")      # (not kept: nothing to add it to)
again = app.TidarrGot(os.path.join(TMP, "names.json")).all()
check("the name is kept with the download, and read back", again["album:500"]["title"] == "Hey There Delilah"
      and again["album:500"]["artist"] == "Plain White T's", again.get("album:500"))
check("a name for a download that isn't kept is ignored", "album:404" not in again)
check("all() is a copy", (lambda d: (d["album:500"].update(title="x"), g.all()["album:500"]["title"])[1])(g.all())
      == "Hey There Delilah")

# ---- the owner's only, and reachable by a Read API key (the owner's own: the gate still applies)
route = next((r for r in app.API_ROUTES if r[1] == "/api/recent"), None)
check("/api/recent is in the routes, owner-only", route is not None and route[0] == "GET" and len(route) == 4 and route[3] is True, route)
check("a Read API key may ask for it", ("GET", "/api/recent") in app.API_KEY_PATHS["read"])
check("it isn't open without a login", "/api/recent" not in app.OPEN_API)


class NotOwner:
    uid = "plex:2"
    owner = False
    _owner_only = app.Handler._owner_only


try:
    NotOwner()._owner_only()
    check("the owner gate turns anyone else away", False)
except app.ApiError as e:
    check("the owner gate turns anyone else away", e.status == 403, str(e))

print(f"\n{'FAILED' if fails else 'all passed'}")
sys.exit(1 if fails else 0)
