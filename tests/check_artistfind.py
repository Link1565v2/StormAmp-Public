"""An artist's page: only their music searched (library, Tidal, YouTube Music), and YouTube Music's own artist pages
(2026-12-27, the user: "youtube music results need an artist page like tidal ... a search on artist pages that searches
only their stuff"). Stand-ins only: python tests/check_artistfind.py"""
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402  (a temp data folder, no real Plex; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import follows  # noqa: E402
import textsearch  # noqa: E402
import ytmfind  # noqa: E402
from browse import Browser  # noqa: E402

fails = []


def check(what, ok, got=""):
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else f"  ({got})"))
    if not ok:
        fails.append(what)


titles = lambda rows: [x["title"] for x in rows]

# ---- textsearch.best
rows = [{"title": "Only One"}, {"title": "One"}, {"title": "Two"}, {"title": "東京の夜"}]
name = lambda r: [r["title"]]
check("best: every word of it, the exact title first", titles(textsearch.best(rows, "one", name)) == ["One", "Only One"])
check("best: a title in Japanese, looked for as written", titles(textsearch.best(rows, "東京", name)) == ["東京の夜"])
check("best: nothing typed, nothing found", textsearch.best(rows, " ", name) == [])

# ---- the library's
A = [{"key": "1", "title": "Rocket", "sort": "Rocket"}, {"key": "2", "title": "Pals", "sort": "Pals"}]
AL = [{"key": "11", "title": "R is for Rocket", "artist": "Rocket", "artistKey": "1", "year": 2025},
      {"key": "12", "title": "One Day", "artist": "Rocket", "artistKey": "1", "year": 2020},
      {"key": "21", "title": "Pals", "artist": "Pals", "artistKey": "2", "year": 2021}]


def tr(rk, title, al, artist=None):
    a = next(x for x in AL if x["key"] == al)
    return {"ratingKey": rk, "title": title, "artist": artist or a["artist"], "albumArtist": a["artist"], "artistKey": a["artistKey"],
            "album": a["title"], "albumKey": al, "duration": 1000, "track": 1}


T = [tr("101", "Crazy", "11"), tr("102", "One", "12"), tr("201", "Crazy Pals", "21", "Pals & Rocket"), tr("202", "Crazy Alone", "21")]
B = Browser(A, AL, T)
r = B.within("1", "crazy")
check("library: theirs, and a song on another's album that credits them; not the other's own", sorted(titles(r["tracks"])) == ["Crazy", "Crazy Pals"], r)
check("library: their albums by name", titles(B.within("1", "one")["albums"]) == ["One Day"], B.within("1", "one"))
check("library: a song by its album's name", "One" in titles(B.within("1", "day")["tracks"]))
check("library: their own name doesn't bring every song", titles(B.within("1", "rocket")["tracks"]) in (["Crazy"], ["Crazy", "Crazy Pals"], ["Crazy Pals", "Crazy"]), B.within("1", "rocket"))
check("library: a guest's name finds the song with them", titles(B.within("1", "pals")["tracks"]) == ["Crazy Pals"], B.within("1", "pals"))
check("library: no such artist", B.within("9", "x") is None)
check("library: the artist's page still has Appears On", [s["name"] for s in B.artist("1")["sections"]][-1] == "Appears On", B.artist("1"))

# ---- YouTube Music's
cid = lambda s: "UC" + s.ljust(22, "x")
al = lambda s: "MPREb_" + s.ljust(8, "0")
vid = lambda s: s.ljust(11, "0")
MINE, OTHER, NOPAGE = cid("mine"), cid("other"), cid("nopage")
who = lambda c, n="Rocket": [{"name": n, "id": c}]
s = lambda i, t, by, album="LP": {"videoId": vid(i), "title": t, "artists": by, "duration": "3:00", "album": {"name": album, "id": al("lp")}}


class Api:
    def __init__(self):
        self.calls, self.no_list, self.no_artists = [], False, False

    def search(self, q, filter, limit=20):
        self.calls.append((filter, q))
        if filter == "artists" and self.no_artists:
            raise RuntimeError("changed")
        return {"artists": [{"artist": "Rocket", "browseId": OTHER}, {"artist": "Rocket", "browseId": MINE}, {"artist": "Bad", "browseId": "x"}],
                "songs": [s("s1", "Crazy", who(OTHER)), s("s2", "Crazy Live", who(MINE), "Live"), s("s3", "Crazy Pals", [{"name": "Pals", "id": cid("pals")}, *who(MINE)])],
                "albums": [{"browseId": al("other"), "title": "Crazy Other", "artists": who(OTHER)}, {"browseId": al("ep"), "title": "Crazy EP", "artists": who(MINE), "type": "EP"}],
                "videos": [{"videoId": vid("v9"), "title": "Crazy (Video)", "artists": who(MINE), "duration": "3:00"}, {"videoId": vid("v8"), "title": "Crazy fan cut", "artists": who(OTHER), "duration": "3:00"}]}[filter]

    def get_artist(self, c):
        self.calls.append(("artist", c))
        if c == NOPAGE:
            raise KeyError("musicImmersiveHeaderRenderer")
        return {"name": "Rocket", "monthlyListeners": "88.8K", "albums": {"results": [{"browseId": al("lp"), "title": "LP", "year": "2025"}]},
                "singles": {"results": [{"browseId": al("one"), "title": "Crazy Single", "year": "2024"}]},
                "songs": {"browseId": "VLOLAK5uy_" + c, "results": [s("m1", "Crazy", None)]},
                "videos": {"results": [{"videoId": vid("v1"), "title": "Slow", "artists": who(c), "duration": "3:00"}]}}

    def get_playlist(self, p, limit):
        if self.no_list:
            raise RuntimeError("changed")
        return {"tracks": [s("m1", "Crazy", None), s("m2", "Slow", who(MINE))]}


api = Api()
F = ytmfind.Finder(api)
r = F.search("rocket")
check("search: artists, each its own, only real pages", [a["id"] for a in r["artists"]] == [OTHER, MINE], r["artists"])
api.no_artists = True
r = ytmfind.Finder(api).search("rocket")
check("search: artists that can't be read don't stop the rest", r["artists"] == [] and len(r["songs"]) == 3, r)
api.no_artists = False
p = F.profile(MINE)
check("page: name, listeners, songs, releases and videos", (p["id"], p["name"], p["fans"], titles(p["songs"]), titles(p["albums"]), titles(p["videos"]))
      == (MINE, "Rocket", "88.8K monthly listeners", ["Crazy", "Slow"], ["LP", "Crazy Single"], ["Slow"]), p)
check("page: each kind said", [a["type"] for a in p["albums"]] == ["Album", "Single"], p["albums"])
n = len([c for c in api.calls if c == ("artist", MINE)])
check("page: read once for all of it", n == 1, n)
api.no_list = True
check("page: their whole list can't be read: the page's own few", titles(ytmfind.Finder(api).profile(MINE)["songs"]) == ["Crazy"])
api.no_list = False
for bad, status in (("x", 400), (NOPAGE, 404)):
    try:
        F.profile(bad); check(f"page: {status}", False, "no error")
    except ytmfind.FindError as e:
        check(f"page: {status}, said plainly", e.status == status and "Header" not in str(e), e)
w = F.within(MINE, "crazy")
check("within: theirs and ones crediting them, none of the other Rocket's", sorted(titles(w["songs"])) == ["Crazy", "Crazy Live", "Crazy Pals"]
      and all(x["id"] != vid("s1") for x in w["songs"]), w["songs"])
check("within: albums and videos the same", (sorted(titles(w["albums"])), titles(w["videos"])) == (["Crazy EP", "Crazy Single"], ["Crazy (Video)"]), w)
n = len(api.calls)
check("within: one letter asks nothing", F.within(MINE, "c") == {"songs": [], "albums": [], "videos": []} and len(api.calls) == n)

# ---- which YouTube Music artist is the library's
app._lib_artist_keys = lambda: {app.videos.key("Rocket"): {"key": "1", "title": "Rocket"}}
app._lib_titles = lambda rk, nm: (["LP"], ["Crazy"])
app._ytm_find = ytmfind.Finder(api)
m = app.ytm_artists_marked([{"id": OTHER, "name": "Rocket"}, {"id": MINE, "name": "Rocket"}])
check("two of the name, not known which: neither marked yours", [a["inLibrary"] for a in m] == [None, None], m)
check("the only one of the name: yours", app.ytm_artists_marked([{"id": MINE, "name": "Rocket"}])[0]["inLibrary"] == "1")
check("their page has something you have: yours", app.ytm_artist_mark({"id": MINE, "name": "Rocket"}, ["Crazy"])["inLibrary"] == "1")
check("... has nothing you have: not", app.ytm_artist_mark({"id": OTHER, "name": "Rocket"}, ["Monday"])["inLibrary"] is None)
app._ytm_find._homes[ytmfind.artist_key("Rocket")] = (MINE, set())
m = app.ytm_artists_marked([{"id": OTHER, "name": "Rocket"}, {"id": MINE, "name": "Rocket"}])
check("known which: only that one", [a["inLibrary"] for a in m] == [None, "1"], m)

# ---- Tidal's
ta = lambda i, t, ids: {"id": i, "title": t, "artist": "x", "artistId": ids[0], "artistIds": ids}
tt = lambda i, t, ids, album="LP": {"ratingKey": i, "title": t, "artist": "x", "album": album, "artistId": ids[0], "artistIds": ids}
asked = []


def ask(what, fn, *a):
    asked.append((fn, *a))
    if fn == "artist":
        return {"name": "Rocket", "albums": [ta("a1", "Crazy LP", ["44"])], "top": [tt("t1", "Crazy", ["44"])]} if a[0] == "44" else None
    return {"tracks": [tt("t2", "Crazy", ["99"]), tt("t3", "Crazy Duet", ["99", "44"])], "albums": [ta("a2", "Crazy Other", ["99"]), ta("a3", "Crazy Pair", ["99", "44"])]}


app._tidal_ask, app._tidal_marked = ask, lambda t, a: (t, a)
r = app.tidal_find_in("44", "crazy")
check("Tidal: only theirs, by id", (sorted(titles(r["tracks"])), sorted(titles(r["albums"]))) == (["Crazy", "Crazy Duet"], ["Crazy LP", "Crazy Pair"]), r)
try:
    app.tidal_find_in("55", "crazy"); check("Tidal: no such artist", False)
except app.ApiError as e:
    check("Tidal: no such artist is a 404", e.status == 404, e)

# ---- following from a YouTube Music page: that one of the name
f = follows.Follows(os.path.join(tempfile.mkdtemp(), "f.json"), fetch=lambda a: [])
yid = follows.ytm_id("Rocket")
home = lambda uid: next((a.get("ytm") for a in f.get(uid)["artists"]), None)
f.follow("p1", yid, "Rocket", True)
check("followed by name only: no page known", home("p1") is None, f.get("p1"))
f.follow("p1", yid, "Rocket", True, OTHER)
check("followed from a page: that page", home("p1") == OTHER, home("p1"))
f.follow("p1", yid, "Rocket", True, MINE)
check("followed from the right one after: that one", home("p1") == MINE, home("p1"))
f.follow("p2", yid, "Rocket", True, OTHER)
check("another person's doesn't move yours", home("p1") == MINE, home("p1"))
f.follow("p1", yid, "Rocket", True, "nonsense")
check("not a page's id: ignored", home("p1") == MINE)

print("\n" + ("All good" if not fails else f"{len(fails)} failed: " + "; ".join(fails)))
sys.stdout.flush()
os._exit(1 if fails else 0)
