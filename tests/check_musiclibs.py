r"""Several Plex music libraries (24 Dec 2026): Settings > Plex > Music Libraries (which StormAmp uses), an artist in two of
them shown as one, and what unticking one must not do - take its songs out of synced playlists, sign people out unasked,
or show them to someone who hasn't got it. A made-up Plex: nothing real is reached.

    python tests/run_all.py musiclibs
"""
import copy
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
from browse import merge_artists  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


def T(rk, title, artist, album, ak, alk, ext="flac"):
    return {"ratingKey": rk, "title": title, "artist": artist, "albumArtist": artist, "album": album, "albumKey": alk,
            "artistKey": ak, "year": 2000, "disc": 1, "track": 1, "duration": 200000, "addedAt": 1, "plays": 0,
            "lastPlayed": None, "rating": None, "file": f"/m{rk[0]}/{artist}/{album}/{title}.{ext}"}


def A(k, title, **more):
    return {"key": k, "title": title, "sort": title, "thumb": None, **more}


def L(k, ak, artist, title):
    return {"key": k, "artistKey": ak, "artist": artist, "title": title, "year": 2000, "date": "", "thumb": None}


LIBS = {
    "1": ([T("101", "One", "Metallica", "Justice", "11", "111"), T("102", "Alone", "Solo", "Solo Album", "12", "112")],
          [A("11", "Metallica"), A("12", "Solo")], [L("111", "11", "Metallica", "Justice"), L("112", "12", "Solo", "Solo Album")]),
    "2": ([T("201", "Battery", "METALLICA", "Puppets", "21", "211"), T("202", "Hidden Gem", "Rare Band", "Rarities", "22", "212")],
          [A("21", "METALLICA", thumb="/library/metadata/21/thumb/5"), A("22", "Rare Band")],
          [L("211", "21", "METALLICA", "Puppets"), L("212", "22", "Rare Band", "Rarities")])}


class FakePlex:
    machine_id = "m1"
    shared = ("1", "2")
    reads, refreshed, edits, down = 0, [], [], False

    def as_user(self, token):
        o = copy.copy(self)
        o.shared = SHARED[token]
        return o

    def music_sections(self):
        if self.shared is None:
            raise app.PlexError("no", 401)
        return [{"key": k, "title": f"Music {k}", "scanning": False, "paths": [f"/m{k}"]} for k in self.shared]

    def library_marks(self, k):
        return {"10": [2, 1]}

    def all_tracks(self, k):
        FakePlex.reads += 1
        return copy.deepcopy(LIBS[k][0])

    def all_artists(self, k):
        return copy.deepcopy(LIBS[k][1])

    def all_albums(self, k):
        return copy.deepcopy(LIBS[k][2])

    def music_videos(self, rk):
        both = {"ratingKey": "9" + rk, "title": "One", "file": "/mv/One.mp4", "part": "/p"}
        own = {"ratingKey": "8" + rk, "title": "Video " + rk, "file": f"/mv/{rk}.mp4", "part": "/p"}
        return [both, own] if rk in ("11", "21") else []

    def refresh_item(self, rk):
        self.refreshed.append(rk)


SHARED = {"both": ("1", "2"), "first": ("1",), "gone": None}
P = FakePlex()
app.plex = P
app.auth.save_setting("serverId", "m1")


def settle():
    end = time.time() + 10
    while time.time() < end:
        time.sleep(0.05)
        if not app._lib["loading"] and app._lib["lib"] is not None and app._lib["off"] == frozenset(app.music_off(P)):
            return
    check("the library was put together again in time", False, app._lib["error"])


def person(uid, name, token):
    app.users.save(uid, name, None, token)


def get(fn, *a):
    try:
        return fn(*a)
    except app.ApiError as e:
        return e.status


# ---- an artist in two libraries: one
app._load_library()
br, lib = app.browser(), app.library()
check("read: no error", app._lib["error"] is None, app._lib["error"])
check("both libraries' songs", len(lib.tracks) == 4)
check("Metallica listed once, with both albums", [(a["key"], a["albums"]) for a in br.artist_list()] == [("11", 2), ("22", 1), ("12", 1)],
      br.artist_list())
check("...and found once in search", [a["key"] for a in br.search("metallica")["artists"]] == ["11"])
page = br.artist("11")
check("their page has the albums of both", sorted(a["key"] for s in page["sections"] for a in s["albums"]) == ["111", "211"], page)
check("...and opens by the other library's key too", br.artist("21") == page and "21" in br.artist_by_key and br.artist_by_key["21"]["key"] == "11")
check("...with the picture of the one that has one", page["artist"]["thumb"] == "/library/metadata/21/thumb/5")
check("a song is under the one artist", lib.get("201")["artistKey"] == "11")
check("an album remembers its own artist, for editing in Plex", br.albums["211"]["ownArtistKey"] == "21" and "ownArtistKey" not in br.albums["111"])
check("a list of artists has no doubles", list(br.artist_by_key) == ["11", "22", "12"], list(br.artist_by_key))
check("music videos of both, one file once", [v["ratingKey"] for v in app.artist_plex_videos(P, "21")] == ["911", "811", "821"],
      app.artist_plex_videos(P, "21"))
check("a playlist's artists: one", [(x["key"], x["songs"]) for x in app.playlist_artists(
    [{"artistKey": "11"}, {"artistKey": "21"}], br.artist_by_key)] == [("11", 2)])

saves = []
real_save, app.metaedit.save = app.metaedit.save, lambda px, rk, want=None, *a: saves.append((rk, want)) or {
    "kind": "artist", "ratingKey": rk, "changed": [{"key": k} for k in want], "values": {"title": "New", "summary": "x"}}
app.edit_save(P, "11", {"title": "New"})
check("renamed: in both libraries", saves == [("11", {"title": "New"}), ("21", {"title": "New"})], saves)
saves.clear()
app.edit_save(P, "11", {"summary": "x"})
check("another detail: only the one edited", [s[0] for s in saves] == ["11"], saves)
app.metaedit.save = real_save


def merged(one, two):
    return merge_artists([([], one, []), ([], two, [])])[3]


check("the same act by Plex's id", merged([A("1", "X", guid="plex://a")], [A("2", "X", guid="plex://a")]) == {"2": "1"})
check("two acts of one name (Plex's ids differ): apart", merged([A("1", "X", guid="plex://a")], [A("2", "X", guid="plex://b")]) == {})
check("one with no id joins the only one it can be", merged([A("1", "X", guid="plex://a")], [A("2", "x")]) == {"2": "1"})
check("two of the name in one library, no ids: left alone", merged([A("1", "X"), A("3", "X")], [A("2", "X")]) == {})
check("...with ids: the right one", merged([A("1", "X", guid="plex://a"), A("3", "X", guid="plex://b")], [A("2", "X", guid="plex://b")]) == {"2": "3"})
check("names in no Latin letters aren't all one", merged([A("1", "メギツネ")], [A("2", "東京事変")]) == {})
check("nor names of signs only", merged([A("1", "!!!")], [A("2", "+/-")]) == {})

# ---- the tick list
person("plex:1", "Has Both", "both")
person("plex:2", "Has First", "first")
person("plex:3", "Left", "gone")
check("all needed at first: someone with one library isn't let in", app.music_needed() == {"1", "2"})
check("the routes: the owner's only", all(r[3] is True for r in app.API_ROUTES if r[1] == "/api/musiclibraries"))
check("listed, all ticked, with their songs", [(x["key"], x["on"], x["songs"]) for x in app.music_libraries()["libraries"]] == [("1", True, 2), ("2", True, 2)])
check("none ticked: refused", get(app.save_music_libraries, {"on": []}) == 400)
check("one Plex hasn't got: refused", get(app.save_music_libraries, {"on": ["1", "7"]}) == 409)
check("nonsense: refused", get(app.save_music_libraries, {"on": "1"}) == 400 and get(app.save_music_libraries, {}) == 400)

reads = FakePlex.reads
real_again, app.library_again = app.library_again, lambda: None
app.save_music_libraries({"on": ["1"]})
check("just unticked, its songs still here: still needed", app.music_needed() == {"1", "2"})
app.library_again = real_again
app.library_again()
settle()
br, lib = app.browser(), app.library()
check("unticked: its songs, albums and artists are gone from the library", [t["ratingKey"] for t in lib.tracks] == ["101", "102"]
      and set(br.albums) == {"111", "112"} and [a["key"] for a in br.artist_list()] == ["11", "12"])
check("...without reading Plex again", FakePlex.reads == reads, FakePlex.reads)
check("...and its folder isn't offered", [f["key"] for f in app.music_folders()] == ["1"])
check("now only the ticked one is needed", app.music_needed() == {"1"} and app.plex_for("plex:2", force=True) is not None)

# ---- its songs in playlists and syncs
SONG = {"title": "Hidden Gem", "artist": "Rare Band", "album": "Rarities", "duration": 200000}
check("the library itself hasn't the song", app.in_library(lib, SONG) is None)
check("the owner's syncs still know it", app.in_library(app.sync_library(None), SONG) == "202" and app.sync_library(None).get("202")["title"] == "Hidden Gem")
check("...and someone's who has that library", app.in_library(app.sync_library("plex:1"), SONG) == "202")
check("...not someone's who hasn't", app.in_library(app.sync_library("plex:2"), SONG) is None and app.sync_library("plex:2") is lib)
check("a song in both: the ticked library's", app.in_library(app.sync_library(None), {"title": "One", "artist": "Metallica", "album": "Justice", "duration": 200000}) == "101")

h = app.Handler.__new__(app.Handler)


def reach(uid, key):
    h.uid = uid
    return get(h._music, key)


check("its song plays for the owner and for someone who has it in Plex", reach(app.OWNER, "202") is None and reach("plex:1", "202") is None)
check("...never for someone who hasn't", reach("plex:2", "202") == 404 and reach("plex:2", "212") == 404 and reach("plex:2", "22") == 404)
check("...nor anything that's in no music library", reach("plex:1", "999") == 404)

# ---- ticking one again that someone hasn't got
r = app.save_music_libraries({"on": ["1", "2"]})
check("asked first, by name, and nothing saved", r.get("ask") == ["Has First"] and app.music_off(P) == {"2"}, r)
r = app.save_music_libraries({"on": ["1", "2"], "sure": True})
settle()
check("sure: done", "ask" not in r and len(app.library().tracks) == 4 and app.auth.settings.get("musicOff") is None)
check("...and the syncs' library is the library", app.sync_library(None) is app.library())
check("...and they're signed out", get(app.plex_for, "plex:2") == 401 and get(app.plex_for, "plex:1") != 401)

# ---- a different server, the ticked one gone, and a copy kept from before
app.auth.save_setting("musicOff", {"server": "another", "keys": ["1"]})
check("another server's ticks don't count here", app.music_off(P) == set())
app.auth.save_setting("musicOff", {"server": "m1", "keys": ["1", "2"]})
app._lib["off"] = frozenset(("1", "2"))
try:
    app.music_needed()
    check("no ticked library left: nobody's let in by default", False)
except app.PlexError as e:
    check("no ticked library left: nobody's let in by default", "Music Libraries" in str(e))
before = app.library()
app._load_library()
check("...and the library there was stays, with the reason said", app.library() is before and "Music Libraries" in (app._lib["error"] or ""))
app.auth.save_setting("musicOff", None)

c = app.json.load(open(app.CACHE, encoding="utf-8"))
c.pop("sections")
app.json.dump(c, open(app.CACHE, "w", encoding="utf-8"))
reads = FakePlex.reads
app._load_library()
check("a copy of several libraries from before: read again", FakePlex.reads == reads + 2)
P.shared = ("1",)
app._load_library(force=True)
c = app.json.load(open(app.CACHE, encoding="utf-8"))
c.pop("sections")
app.json.dump(c, open(app.CACHE, "w", encoding="utf-8"))
reads = FakePlex.reads
app._load_library()
check("one of a single library: used as it is", FakePlex.reads == reads and len(app.library().tracks) == 2 and not app._lib["error"], app._lib["error"])

print(f"\n{'FAIL' if fails else 'PASS'}: {fails} failed")
sys.exit(1 if fails else 0)
