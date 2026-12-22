r"""A Tidal album page ticks a song only for a library copy on that same album (app.py _same_album,
2026-12-04), with stand-ins only: no Plex, no Tidal. Run:  python -I check_samealbum.py C:\\path\\to\\StormAmp

The owner's case: Western Space Grunge's "Sad In Carolina" was ticked because the library had it
only on the single "Sad In Carolina", so the album's own copy couldn't be downloaded.
"""
import os
import sys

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


def track(rk, title, album, dur, artist="Band A"):
    return {"ratingKey": rk, "title": title, "artist": artist, "albumArtist": artist, "album": album,
            "albumKey": "a" + rk, "duration": dur}


class FakeLib:
    tracks = [track("1", "Song One", "Song One", 200000),                    # the single only
              track("2", "Song Two", "Song Two", 180000),                    # the single...
              track("3", "Song Two", "The Album (Deluxe Edition)", 181000),  # ...and on the album (its deluxe)
              track("4", "Song Three", "The Album", 150000),                 # on the album itself
              track("5", "Song Four", "Song Four", 210000),                  # the single, and on the album...
              track("6", "Song Four", "The Album", 260000)]                  # ...but a different length there


LIB = FakeLib()
app.library = lambda: LIB


def tidal(tid, title, dur, rk):
    lib = next(t for t in FakeLib.tracks if t["ratingKey"] == rk) if rk else None
    return {"id": tid, "title": title, "artist": "Band A", "album": "The Album", "duration": dur,
            "inLibrary": rk, "lib": app.public_track(lib, True) if lib else None}


items = [tidal("11", "Song One", 200500, "1"), tidal("12", "Song Two", 180500, "2"),
         tidal("13", "Song Three", 150000, "4"), tidal("14", "Song Four", 210000, "5"),
         tidal("15", "Song Five", 100000, None)]
out = {t["id"]: t for t in app._same_album(items, "The Album")}

check("only on the single: not ticked", out["11"]["inLibrary"] is None and out["11"]["lib"] is None)
check("only on the single: says where yours is", out["11"].get("elsewhere") == "Song One", out["11"].get("elsewhere"))
check("on the single and the album (deluxe): the album's copy", out["12"]["inLibrary"] == "3"
      and out["12"]["lib"]["album"].startswith("The Album"), out["12"]["inLibrary"])
check("matched on the album already: kept", out["13"]["inLibrary"] == "4" and "elsewhere" not in out["13"])
check("the album's copy a different length: not taken for it", out["14"]["inLibrary"] is None
      and out["14"].get("elsewhere") == "Song Four", out["14"]["inLibrary"])
check("not in the library: left alone", out["15"]["inLibrary"] is None and "elsewhere" not in out["15"])

check("single version noted: only on the single", out["11"].get("single") is True)
check("single version noted: ticked album copy, single as well", out["12"].get("single") is True)
check("no single: nothing noted", "single" not in out["13"] and "single" not in out["15"])

# a single the matcher didn't take (an edit, 40 s shorter): still noted
LIB.tracks.append(track("7", "Song Six", "Song Six", 160000))
app._by_album["at"] = None
six = app._same_album([tidal("16", "Song Six", 200000, None)], "The Album")[0]
check("a single's edit: noted, not ticked", six.get("single") is True and six["inLibrary"] is None)
# someone else's single of the same name: not this one
LIB.tracks.append(track("8", "Song Seven", "Song Seven", 160000, artist="Band B"))
app._by_album["at"] = None
seven = app._same_album([tidal("17", "Song Seven", 160000, None)], "The Album")[0]
check("another band's single: not noted", "single" not in seven)

# a single's page: the album's copy alone isn't the single's
one = app._same_album([{**tidal("21", "Song Three", 150000, "4"), "album": "Song Three"}], "Song Three")[0]
check("single page, yours only on the album: not ticked", one["inLibrary"] is None and one.get("elsewhere") == "The Album"
      and "single" not in one)

print("samealbum ok" if not fails else f"FAILED: {fails}")
sys.exit(1 if fails else 0)
