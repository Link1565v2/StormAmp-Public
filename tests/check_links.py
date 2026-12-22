"""Share links (app.py link_place, tidal_link, /api/link-place, /api/tidal-link) against a fake library and a
fake Tidal: no network, no real Plex or Tidal.  python -I check_links.py C:\\path\\to\\StormAmp  (beside the patched app.py)
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1]]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
from auth import OWNER  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


TRACKS = {
    "11": {"ratingKey": "11", "title": "Thinking", "artist": "Against the Current", "album": "Thinking", "albumKey": "100", "duration": 180000},
    "12": {"ratingKey": "12", "title": "Weapon", "artist": "Against the Current", "album": "Past Lives", "albumKey": "101", "duration": 197000},
    "13": {"ratingKey": "13", "title": "Rare B-Side", "artist": "Nobody Known", "album": "Rips", "albumKey": "102", "duration": 100000},
    "14": {"ratingKey": "14", "title": "Orphan", "artist": "X", "album": "Gone", "albumKey": "999", "duration": 100000},
}


class Lib:
    tracks = list(TRACKS.values())

    def get(self, rk):
        return TRACKS.get(rk)


class Browse:
    artist_by_key = {"50": {"key": "50", "title": "Against the Current"}, "51": {"key": "51", "title": "Nobody Known"}}
    albums = {"100": {"key": "100", "title": "Thinking", "artist": "Against the Current", "year": 2018},
              "101": {"key": "101", "title": "Past Lives (Deluxe)", "artist": "Against the Current", "year": 2018},
              "102": {"key": "102", "title": "Rips", "artist": "Nobody Known", "year": 2001}}
    tracks_by_album = {"100": [TRACKS["11"]], "101": [TRACKS["12"]] * 13, "102": [TRACKS["13"]]}
    albums_by_artist = {"50": [albums["100"], albums["101"]]}   # (browse.py's, newer than this check)
    _track_list = [TRACKS["11"], TRACKS["12"], TRACKS["13"]]


app._lib.update(lib=Lib(), browse=Browse(), loadedAt=1)
asked = []


class FakeTd:
    def search(self, q):
        asked.append(("search", q))
        return ["900"] if "weapon" in q.lower() else []

    def tracks(self, ids):
        return [{"ratingKey": "900", "title": "Weapon", "artist": "Against the Current", "albumArtist": "Against the Current",
                 "album": "Past Lives", "duration": 197000, "explicit": False, "atmos": False, "file": ""}] if ids else []

    def search_all(self, q):
        asked.append(("search_all", q))
        return {"tracks": [], "artists": [], "albums": [
            {"id": "a1", "title": "Past Lives", "artist": "Against the Current", "tracks": 11, "year": "2018", "atmos": False},
            {"id": "a2", "title": "Past Lives (Deluxe Edition)", "artist": "Against the Current", "tracks": 13, "year": "2018", "atmos": False},
            {"id": "a3", "title": "Past Lives", "artist": "Someone Else", "tracks": 13, "year": "2018", "atmos": False}]}

    def search_artists(self, name):
        asked.append(("search_artists", name))
        return [{"id": "77", "name": "Against The Current"}] if "against" in name.lower() else []

    def artist(self, aid, most=200):   # (their page: the library has Thinking, so it's surely them, toptracks.pick_artist)
        asked.append(("artist", aid))
        return {"albums": [{"id": "a9", "title": "Thinking", "artistId": "77"}], "top": []} if aid == "77" else None


class Backup:
    state = {"matches": {"11": {"status": "manual", "id": "555"}}}


class Svc:
    backup = Backup()

    def signed_in(self):
        return True

    def connect(self):
        return FakeTd()


app.SERVICES["tidal"] = Svc()
app.may = lambda uid, what: uid == OWNER


class M:
    pass


def call(uid, method, q):
    h = app.Handler.__new__(app.Handler)
    h.uid, h.command, h.out = uid, "GET", None
    h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
    try:
        getattr(h, method)("", {k: [v] for k, v in q.items()}, None)
        return h.out
    except app.ApiError as e:
        return (e.status, str(e))


# where a link goes
check("song link: its album, the song picked out", call(OWNER, "_api_link_place", {"kind": "song", "key": "11"}) ==
      (200, {"view": "album", "key": "100", "label": "Thinking", "focus": "11"}))
check("album link", call(OWNER, "_api_link_place", {"kind": "album", "key": "101"}) == (200, {"view": "album", "key": "101", "label": "Past Lives (Deluxe)"}))
check("artist link", call(OWNER, "_api_link_place", {"kind": "artist", "key": "50"}) == (200, {"view": "artist", "key": "50", "label": "Against the Current"}))
check("a song whose album has gone: 404", call(OWNER, "_api_link_place", {"kind": "song", "key": "14"})[0] == 404)
check("not in the library: 404", call(OWNER, "_api_link_place", {"kind": "album", "key": "12345"})[0] == 404)
check("not a number: 400", call(OWNER, "_api_link_place", {"kind": "album", "key": "../x"})[0] == 400)
check("a kind it doesn't know: 400", call(OWNER, "_api_link_place", {"kind": "playlist", "key": "1"})[0] == 400)

# Tidal links
r = call(OWNER, "_api_tidal_link", {"kind": "song", "key": "11"})
check("song matched by the Tidal backup: that match, no search", r == (200, {"url": "https://tidal.com/browse/track/555"}) and not asked, (r, asked))
r = call(OWNER, "_api_tidal_link", {"kind": "song", "key": "12"})
check("song not matched yet: searched and matched", r == (200, {"url": "https://tidal.com/browse/track/900"}), r)
check("... not saved into the backup's matches", "12" not in Backup.state["matches"])
r = call(OWNER, "_api_tidal_link", {"kind": "song", "key": "13"})
check("a song Tidal hasn't got: 404", r[0] == 404, r)
r = call(OWNER, "_api_tidal_link", {"kind": "album", "key": "101"})
check("album: same title (edition aside), same artist, as many songs (13: the deluxe)", r == (200, {"url": "https://tidal.com/browse/album/a2"}), r)
r = call(OWNER, "_api_tidal_link", {"kind": "album", "key": "102"})
check("an album Tidal hasn't got: 404", r[0] == 404, r)
r = call(OWNER, "_api_tidal_link", {"kind": "artist", "key": "50"})
check("artist: by name, however capitalised, an album of theirs in the library", r == (200, {"url": "https://tidal.com/browse/artist/77"}), r)
n = len(asked)
r = call(OWNER, "_api_tidal_link", {"kind": "artist", "key": "50"})
check("asked again: kept, Tidal not asked", r[0] == 200 and len(asked) == n)
r = call("plex:friend", "_api_tidal_link", {"kind": "song", "key": "11"})
check("someone not let search Tidal: 403", r[0] == 403, r)
print(f"\n{fails} failed" if fails else "\nall passed")
sys.exit(1 if fails else 0)
