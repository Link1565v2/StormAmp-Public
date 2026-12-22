r"""Top Tracks' Tidal step in app.py (artist_top, _tidal_lib_artist): the strict artist and only their songs, with
stand-in Tidal answers (never real Tidal, no keys). Run:  python -I check_toptracks_app.py C:\path\to\StormAmp
(2026-12-16, the user: Top Tracks' Tidal list showed unrelated artists.)"""
import os
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else ".."]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app                      # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


def tt(tid, title, *aids, album="own"):
    return {"ratingKey": tid, "title": title, "artist": "x", "album": "LP", "duration": 200000, "explicit": False,
            "artistId": aids[0], "artistIds": list(aids), "albumId": album}


TIDAL = {   # stand-in answers: two Ghosts, and the library's is "2"
    ("search_artists", "Ghost"): [{"id": "1", "name": "Ghost"}, {"id": "2", "name": "Ghost"}],
    ("artist", "1"): {"id": "1", "name": "Ghost", "albums": [{"title": "Ghost Stories", "artistId": "1"}],
                      "top": [tt("a1", "Haunted", "1")]},
    ("artist", "2"): {"id": "2", "name": "Ghost", "albums": [{"id": "own", "title": "Opus Eponymous", "artistId": "2"}],
                      "top": [tt("b1", "Square Hammer", "2"), tt("b2", "Guest Spot", "50", "2"), tt("b3", "Not Theirs", "50"),
                              tt("b4", "PUZZEL", "2", album="polish-ep")]},     # (credited to their id, off another's EP)
    ("search_artists", "Lonely"): [{"id": "30", "name": "Lonely"}],
    ("artist", "30"): {"id": "30", "name": "Lonely", "albums": [{"title": "Other", "artistId": "30"}], "top": [tt("z", "Z", "30")]},
}
asked = []


def fake_ask(what, fn, *args):
    asked.append((fn, *args))
    return TIDAL.get((fn, *args))


ARTISTS = {"k1": {"key": "k1", "title": "Ghost"}, "k2": {"key": "k2", "title": "Lonely"}}
ALBUMS = {"k1": [{"title": "Opus Eponymous", "artist": "Ghost"}], "k2": [{"title": "Mine", "artist": "Lonely"}]}
SONGS = {"k1": [{"ratingKey": "9", "title": "Square Hammer", "artist": "Ghost", "album": "Opus Eponymous", "duration": 200000}],
         "k2": [{"ratingKey": "8", "title": "Mine", "artist": "Lonely", "album": "Mine", "duration": 1000, "popular": 5}]}
app.browser = lambda: types.SimpleNamespace(artist_by_key=ARTISTS, albums_by_artist=ALBUMS)
app.artist_songs = lambda rk, name: SONGS[rk]
app._tidal_ask = fake_ask
app._tidal_marked = lambda tracks, albums: ([{"id": t["ratingKey"], "title": t["title"], "artist": t["artist"], "album": t["album"],
                                              "duration": t["duration"], "albumId": t.get("albumId"), "lib": None} for t in tracks], [])
app.may = lambda uid, what: True
app.SERVICES["tidal"] = types.SimpleNamespace(signed_in=lambda: True)
app.fy_touch = lambda: None
app.fy_accounts = lambda uid: set()
app.public_track = lambda t, owner: t
app.fol = None
app._td_kept.clear()

d = app.artist_top("k1", "u", True)
tids = [x["id"] for x in d["items"] if x.get("why") == "tidal"]
check("Ghost: the Tidal Ghost the library agrees with, only songs crediting them", tids == ["b1", "b2"], tids)
check("Tidal's other Ghost never used", "a1" not in tids)
check("a song credited to them off someone else's release left out (Meter's Polish EP)", "b4" not in tids)
d = app.artist_top("k2", "u", True)
check("one of that name, nothing in common: no Tidal list, the library's instead",
      [x["why"] for x in d["items"]] == ["plex"] and d["tidal"] == "notFound", d)
n = len(asked)
app.artist_top("k1", "u", True)
check("the artist kept, not asked again", len(asked) == n)
check("the artist page and link use the same artist", app._tidal_link("artist", "k1") == "https://tidal.com/browse/artist/2")

# ---- from the background pass's answers (topcache, 16 Dec): the page never waits on Tidal
import tempfile  # noqa: E402
import topcache  # noqa: E402

app._td_kept.clear()
app.top_kept = topcache.TopCache(os.path.join(tempfile.mkdtemp(), "top-tidal.json"), app.top_refresh,
                                 app.top_artists, gap=0)
asked.clear()
d = app.artist_top("k1", "u", True)
check("none kept yet: the library's list at once, 'pending', no Tidal asked",
      d["tidal"] == "pending" and asked == [] and all(x["why"] != "tidal" for x in d["items"]), d["tidal"])
check("and that artist goes next", app.top_kept.waiting("k1"))
app.top_kept.step()
d = app.artist_top("k1", "u", True)
tids = [x["id"] for x in d["items"] if x.get("why") == "tidal"]
check("once found: Tidal's, the right Ghost, only theirs, not off another's EP", tids == ["b1", "b2"] and d["tidal"] is None, tids)
n = len(asked)
app.artist_top("k1", "u", True)
check("opened again: Tidal not asked", len(asked) == n)
app.top_kept.want("k2")
app.top_kept.step()
d = app.artist_top("k2", "u", True)
check("none sure: kept as none, the library's list", d["tidal"] == "notFound" and [x["why"] for x in d["items"]] == ["plex"])
app._td_kept.clear()
asked.clear()
check("the link uses the kept artist, no search", app._tidal_link("artist", "k1") == "https://tidal.com/browse/artist/2"
      and not any(a[0] == "search_artists" for a in asked), asked)
check("library not read: no pass yet", app.top_artists() is None)
# (the weekly run's order: the most played first, 16 Dec "Prioritise actually played")
app._lib["lib"] = {"t1": {"albumKey": "al1"}, "t2": {"albumKey": "al2"}, "t3": {"albumKey": "gone"}}
app.browser = lambda: types.SimpleNamespace(artist_by_key=ARTISTS, albums_by_artist=ALBUMS,
                                            albums={"al1": {"artistKey": "k1"}, "al2": {"artistKey": "k2"}})
app.fy_plays.rows = None
check("the pass's list: every library artist", sorted(app.top_artists()) == ["k1", "k2"])
app.fy_plays.rows = [(1, "t2", "a", 0), (2, "t2", "b", 0), (3, "t1", "a", 0), (4, "t3", "a", 0), (5, "nope", "a", 0)]
check("the most played artist first (anyone's plays)", app.top_artists() == ["k2", "k1"], app.top_artists())

print(f"\n{'ALL PASS' if not fails else f'{fails} FAILED'}")
sys.exit(1 if fails else 0)
