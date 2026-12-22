"""Tidal's things marked with your own copy (app.py _tidal_marked, tidal_artist_mark): an album
or artist you have gives the Plex ratingKey the page's "Open In Library" button opens, and a song
you have brings its library track (its albumKey). A made-up library, and no Tidal. (Importing
app.py itself asks the real Plex who it is once, as it does for every check that imports it.)

    python -I tests\\check_tidalmark.py C:\\path\\to\\StormAmp
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
from matcher import core, primary_artist  # noqa: E402

fails = 0


def check(name, got, want):
    global fails
    ok = got == want
    fails += 0 if ok else 1
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + ("" if ok else f"  got {got!r}, want {want!r}"))


TRACKS = {
    "11": {"ratingKey": "11", "title": "Thinking", "artist": "Against the Current", "albumArtist": "Against the Current",
           "album": "Past Lives", "albumKey": "101", "artistKey": "50", "duration": 180000},
    "12": {"ratingKey": "12", "title": "Weapon", "artist": "Against the Current", "albumArtist": "Against the Current",
           "album": "Past Lives", "albumKey": "101", "artistKey": "50", "duration": 197000},
    # a collaboration, written as Plex writes one: the guest is in the name, not the artist
    "13": {"ratingKey": "13", "title": "Hey There Delilah feat. LØLØ", "artist": "Plain White T's",
           "albumArtist": "Plain White T's", "album": "Hey There Delilah feat. LØLØ", "albumKey": "102",
           "artistKey": "60", "duration": 232000},
    # a collaboration as Plex files one: only the lead is the album's artist, everyone is the song's
    "14": {"ratingKey": "14", "title": "I Don't Trust Tomorrow", "artist": "Bullet For My Valentine;Lorna Shore;Will Ramos",
           "albumArtist": "Bullet for My Valentine", "album": "I Don't Trust Tomorrow", "albumKey": "103",
           "artistKey": "70", "duration": 215000},
    # an edition as Plex's agent names one, after a colon (girli, 4 Dec 2026)
    "15": {"ratingKey": "15", "title": "Be With Me", "artist": "girli", "albumArtist": "girli",
           "album": "Matriarchy: Queen Edition", "albumKey": "104", "artistKey": "80", "duration": 170000},
    # ...and a title whose words after the colon aren't an edition: another album
    "16": {"ratingKey": "16", "title": "State Of Grace", "artist": "Taylor Swift", "albumArtist": "Taylor Swift",
           "album": "Red: Taylor's Version", "albumKey": "105", "artistKey": "90", "duration": 295000},
}


class Lib:
    tracks = list(TRACKS.values())

    def get(self, rk):
        return TRACKS.get(rk)

    def match(self, t):
        """As the matcher does: the library track of the same name by the same artist, looking
        past a featured artist in either (matcher.core drops "feat ...", as the real one does)."""
        for rk, x in TRACKS.items():
            if core(x["title"]) == core(t.get("title") or "") and primary_artist(x["artist"]) == primary_artist(t.get("artist") or ""):
                return {"ratingKey": rk, "status": "exact", "score": 1.0}
        return {"ratingKey": None, "status": "none", "score": 0.0}


class Browse:
    artist_by_key = {"50": {"key": "50", "title": "Against The Current"},   # (written differently from the tracks')
                     "51": {"key": "51", "title": "Nobody Known"}}
    albums = {"101": {"key": "101", "title": "Past Lives", "artist": "Against the Current"}}
    tracks_by_album = {"101": [TRACKS["11"], TRACKS["12"]]}
    albums_by_artist = {"50": [albums["101"]]}


app._lib.update(lib=Lib(), browse=Browse(), loadedAt=1)


def td_track(title, artist, album, tid="900"):
    return {"ratingKey": tid, "title": title, "artist": artist, "album": album, "albumId": "800",
            "artistId": "700", "duration": 180000, "explicit": False}


def td_album(title, artist):
    return {"id": "800", "title": title, "artist": artist, "type": "ALBUM", "year": 2018}


# ---- an album you have: inLibrary is the Plex album's ratingKey, with the library's own title
tracks, albums = app._tidal_marked([], [td_album("Past Lives", "Against the Current")])
check("album you have -> its Plex key", albums[0]["inLibrary"], "101")
check("album you have -> the library's title", albums[0]["libTitle"], "Past Lives")
# an edition in brackets is the same album (core() drops it)
albums = app._tidal_marked([], [td_album("Past Lives (Deluxe Edition)", "Against the Current")])[1]
check("deluxe edition -> the same Plex album", albums[0]["inLibrary"], "101")
# Plex's "Matriarchy: Queen Edition" is Tidal's "Matriarchy (Queen Edition)" (4 Dec 2026: it was said not to be yours)
albums = app._tidal_marked([], [td_album("Matriarchy (Queen Edition)", "girli")])[1]
check("an edition after a colon in Plex -> the same album", albums[0]["inLibrary"], "104")
albums = app._tidal_marked([], [td_album("Matriarchy", "girli")])[1]
check("...and the album without it", albums[0]["inLibrary"], "104")
albums = app._tidal_marked([], [td_album("Matriarchy - Queen Edition", "girli")])[1]
check("...and written with a dash", albums[0]["inLibrary"], "104")
albums = app._tidal_marked([], [td_album("Red", "Taylor Swift")])[1]
check("words after a colon that aren't an edition: another album", albums[0]["inLibrary"], None)
check("album_core keeps a title's own words", app.album_core("Twin Fantasy: Face to Face"), "twin fantasy face to face")
# (audit 4 Dec: with "Matriarchy: Queen Edition" and "Past Lives" in the library, another release that only starts
# with that name and has an edition in brackets further on was marked as yours)
for other, who in (("Matriarchy: Volume 2 (Deluxe Edition)", "girli"), ("Matriarchy - Live in Berlin (Remastered)", "girli"),
                   ("Past Lives - Disc 2 (Remastered)", "Against the Current"),
                   ("Past Lives: Face to Face (Remastered)", "Against the Current")):
    albums = app._tidal_marked([], [td_album(other, who)])[1]
    check(f"another release, not an edition of yours: {other}", albums[0]["inLibrary"], None)
# one you haven't: nothing to open
albums = app._tidal_marked([], [td_album("Something Else", "Against the Current")])[1]
check("album you haven't", (albums[0]["inLibrary"], "libTitle" in albums[0]), (None, False))
check("album you haven't is falsy", bool(albums[0]["inLibrary"]), False)

# ---- a song you have: its library track, so the row's tick can open its album
tracks = app._tidal_marked([td_track("Weapon", "Against the Current", "Past Lives")], [])[0]
check("song you have -> its Plex key", tracks[0]["inLibrary"], "12")
check("song you have -> its album to open", tracks[0]["lib"]["albumKey"], "101")
tracks = app._tidal_marked([td_track("Unknown B-Side", "Against the Current", "Rips")], [])[0]
check("song you haven't", (tracks[0]["inLibrary"], tracks[0]["lib"]), (None, None))

# ---- a collaboration is its own release, not the one without the guest (17 Nov 2026: Tidal's
# "Hey There Delilah" of 2006 showed as yours because you have the 2026 one with LØLØ).
# Tidal names the guest among the artists, Plex in the album's name: the same release either way.
albums = app._tidal_marked([], [td_album("Hey There Delilah", "Plain White T's, LØLØ")])[1]
check("the collaboration you have", albums[0]["inLibrary"], "102")
albums = app._tidal_marked([], [td_album("Hey There Delilah", "Plain White T's")])[1]
check("the one without the guest isn't it", albums[0]["inLibrary"], None)
albums = app._tidal_marked([], [td_album("Hey There Delilah (feat. LOLO)", "Plain White T's")])[1]
check("the guest in Tidal's name counts too", albums[0]["inLibrary"], "102")
# the same for the song's tick
tracks = app._tidal_marked([td_track("Hey There Delilah", "Plain White T's, LØLØ", "Hey There Delilah")], [])[0]
check("the collaboration's song is yours", tracks[0]["inLibrary"], "13")
tracks = app._tidal_marked([td_track("Hey There Delilah", "Plain White T's", "Hey There Delilah")], [])[0]
check("the 2006 song isn't yours", (tracks[0]["inLibrary"], tracks[0]["lib"]), (None, None))
# the other way round is the everyday case: Plex often drops a guest the service names
tracks = app._tidal_marked([td_track("Weapon feat. Someone", "Against the Current", "Past Lives")], [])[0]
check("a guest only the service names is still yours", tracks[0]["inLibrary"], "12")

# Plex names only the lead as the album's artist where Tidal names everyone (17 Nov 2026: a
# single you had downloaded still showed as a new release to get)
albums = app._tidal_marked([], [td_album("I Don't Trust Tomorrow", "Bullet For My Valentine, Will Ramos, Lorna Shore")])[1]
check("everyone Tidal names, only the lead in Plex", albums[0]["inLibrary"], "103")
albums = app._tidal_marked([], [td_album("I Don't Trust Tomorrow", "Bullet For My Valentine")])[1]
check("the lead on their own is still yours", albums[0]["inLibrary"], "103")
albums = app._tidal_marked([], [td_album("I Don't Trust Tomorrow", "Lorna Shore")])[1]
check("someone else's release of that name isn't", albums[0]["inLibrary"], None)

# ---- an artist you have: their Plex ratingKey, however the name is written
a = app.tidal_artist_mark({"id": "700", "name": "against the current"})
check("artist you have -> their Plex key", a["inLibrary"], "50")
check("artist you have -> the library's name", a["libTitle"], "Against The Current")
a = app.tidal_artist_mark({"id": "701", "name": "Someone Else"})
check("artist you haven't", (a["inLibrary"], "libTitle" in a), (None, False))
check("the artist's own keys are kept", (a["id"], a["name"]), ("701", "Someone Else"))

# ---- the lists are rebuilt when the library has been read again
app._lib.update(loadedAt=2, browse=Browse())
Browse.artist_by_key = {"52": {"key": "52", "title": "Against The Current"}}
check("artist list re-read", app.tidal_artist_mark({"id": "700", "name": "Against the Current"})["inLibrary"], "52")
TRACKS["11"]["albumKey"] = "202"
TRACKS["12"]["albumKey"] = "202"
app._lib.update(loadedAt=3)
check("album list re-read", app._tidal_marked([], [td_album("Past Lives", "Against the Current")])[1][0]["inLibrary"], "202")

print(f"\n{'all passed' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
