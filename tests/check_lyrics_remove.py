r"""Remove Lyrics (the Lyrics tab; lyricsfind.py: shown, change), with LRCLIB replaced by a stand-in: nothing
goes to the internet (a call that would is a failure here). The words here are made up.

Why (2026-12-05): LRCLIB's own entry for a soundtrack song held another song's words (the right title, artist
and length, so no matching rule could tell), and there was no way to take them off the song. Checks: removed
lyrics aren't shown, found ones or Plex's; they stay removed whatever is asked for the page; a search afterwards
(Look For Lyrics Again, or an old page's Find Lyrics Online) never brings the same ones back, and says so when
there are no others; others found are shown, over Plex's too; Put Lyrics Back shows exactly what was there
(found ones, picked ones, or Plex's); the other buttons do nothing while they're removed; nothing is ever
asked of Plex but its lyrics (no write); and the server's handler and the page use the same names.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

import lyricsfind as L  # noqa: E402

fails = []


def check(what, ok, extra=None):
    print(("PASS  " if ok else "FAIL  ") + what + ("" if ok or extra is None else f"  ({extra})"))
    if not ok:
        fails.append(what)


def no_internet(*a, **k):
    raise AssertionError("lyricsfind went to the internet")


L.urllib.request.urlopen = no_internet

asked = []
ANSWERS = {}


def fake_get(path, **q):
    q = {k: v for k, v in q.items() if v not in (None, "")}
    asked.append((path, q))
    return ANSWERS.get((path, tuple(sorted(q.items()))))


L._get = fake_get


def rec(id, plain=None, synced=None, title="Paper Lantern Road", artist="Marrowfen", duration=231):
    return {"id": id, "trackName": title, "artistName": artist, "duration": duration,
            "syncedLyrics": synced, "plainLyrics": plain}


WRONG = "Stand-in line one\nStand-in line two"            # (another song's words, under this song's name)
RIGHT = "Lanterns down the paper road\nCounting every door"
SONG = ("Paper Lantern Road", "Marrowfen", "Saltmoth Hymns", 231.2)
GET = ("get", (("album_name", "Saltmoth Hymns"), ("artist_name", "Marrowfen"), ("duration", 231), ("track_name", "Paper Lantern Road")))
SEARCH = ("search", (("artist_name", "Marrowfen"), ("track_name", "Paper Lantern Road")))
no_plex = lambda: None
PLEX = {"timed": False, "text": "Plex's own stand-in words"}
plex = lambda: dict(PLEX)

# ---- the case itself: LRCLIB's only entry for the song is wrong
ANSWERS[GET] = rec(71, plain=WRONG)
ANSWERS[SEARCH] = [rec(71, plain=WRONG)]
kept = L.change(None, {}, no_plex, SONG)
check("Find Lyrics Online keeps what LRCLIB has for the song", kept and kept["id"] == 71 and kept["text"] == WRONG and kept["seen"] == [71], kept)
check("...and it's what the song shows", (L.shown(kept, no_plex) or {}).get("text") == WRONG)

try:
    L.change(kept, {"again": True}, no_plex, SONG)
    other = None
except L.NoneFound as e:
    other = e.other
check("Find New Lyrics with no others: says there are no other ones", other is True, other)

gone = L.change(kept, {"remove": True}, no_plex, SONG)
check("Remove Lyrics: the song shows none", gone and L.off(gone) and L.shown(gone, no_plex) is None, gone)
check("...what was there is kept aside, to put back", gone.get("text") == WRONG and gone.get("id") == 71)
check("...removing again changes nothing", L.change(gone, {"remove": True}, no_plex, SONG) is None)

for body, name in (({}, "an old page's Find Lyrics Online"), ({"again": True}, "Look For Lyrics Again")):
    asked.clear()
    try:
        got = L.change(gone, body, no_plex, SONG)
        other = None
    except L.NoneFound as e:
        got, other = None, e.other
    check(f"{name} never brings the removed ones back (none else: says so)", got is None and other is True and asked, (got, other))
check("...and they're still removed afterwards", L.shown(gone, no_plex) is None)
check("Use Plex's Lyrics does nothing while they're removed", L.change(gone, {"plex": True}, plex, SONG) is None)

back = L.change(gone, {"back": True}, no_plex, SONG)
check("Put Lyrics Back: exactly what was there", back and not L.off(back) and L.shown(back, no_plex) == L.shown(kept, no_plex), back)
check("...and nothing to put back when nothing was removed", L.change(kept, {"back": True}, no_plex, SONG) is None)

# ---- later, LRCLIB has the right words too
ANSWERS[SEARCH] = [rec(71, plain=WRONG), rec(72, plain=RIGHT)]
new = L.change(gone, {"again": True}, no_plex, SONG)
check("Look For Lyrics Again: other ones, when LRCLIB has them, are shown", new and new["id"] == 72 and not L.off(new)
      and L.shown(new, no_plex)["text"] == RIGHT, new)
check("...and both are remembered as given", new["seen"] == [71, 72], new.get("seen"))

# ---- Plex's own lyrics (from the file or a .lrc beside it) removed: hidden here, nothing asked of Plex but its lyrics
calls = []


def plex_counted():
    calls.append("lyrics")
    return dict(PLEX)


check("Plex's own show when nothing's kept", L.shown(None, plex) == PLEX)
gone = L.change(None, {"remove": True}, plex_counted, ())
check("Remove Lyrics on Plex's own: hidden, with nothing of Plex's copied or changed", gone == {"removed": True} and L.shown(gone, plex_counted) is None, gone)
check("...Plex is never asked for anything but its lyrics", set(calls) <= {"lyrics"}, calls)
back = L.change(gone, {"back": True}, plex, ())
check("Put Lyrics Back: Plex's own again", back == {} and L.shown(back, plex) == PLEX and not L.has(back), back)
check("...a record with no lyrics in it isn't taken for lyrics", L.shown({"seen": [5]}, no_plex) is None and L.shown({}, no_plex) is None)

ANSWERS[GET] = None
ANSWERS[SEARCH] = [rec(73, plain=RIGHT)]
new = L.change(gone, {"again": True}, plex, SONG)
shown = L.shown(new, plex)
check("Look For Lyrics Again after removing Plex's: the found ones show over Plex's", new and new.get("chosen") and shown["text"] == RIGHT and shown["plexToo"], new)
plexd = L.change(new, {"plex": True}, plex, SONG)
check("...and Use Plex's Lyrics still goes back", L.shown(plexd, plex) == PLEX, plexd)

# ---- ones picked over Plex's (Find New Lyrics), removed and put back
picked = {"timed": False, "text": RIGHT, "from": "LRCLIB", "id": 80, "chosen": True, "seen": [80]}
gone = L.change(picked, {"remove": True}, plex, SONG)
check("picked ones removed: nothing shows, not Plex's either", L.shown(gone, plex) is None)
check("...put back: the picked ones, still over Plex's", L.shown(L.change(gone, {"back": True}, plex, SONG), plex)["text"] == RIGHT)

# ---- unchanged ways
check("a song with lyrics showing: Find Lyrics Online changes nothing, asks nothing",
      (asked.clear() or L.change(kept, {}, no_plex, ()) is None) and not asked, asked)
check("Use Plex's Lyrics with nothing picked: nothing changes", L.change(kept, {"plex": True}, plex, SONG) is None)

# ---- the server and the page
app = open(os.path.join(ROOT, "app.py"), encoding="utf-8").read()
js = open(os.path.join(ROOT, "static", "player.js"), encoding="utf-8").read()
check("app.py: lyrics_for and the Lyrics tab's route go by these rules", "lyricsfind.shown(found_lyrics.get(rk)" in app
      and "lyricsfind.change(found, body" in app and '"lyricsOff"' in app and '{"removed": True}' in app)
check("the page has Remove Lyrics, Put Lyrics Back and Look For Lyrics Again, in Title Case, sending what the server reads",
      all(x in js for x in ('"Remove Lyrics"', '"Put Lyrics Back"', '"Look For Lyrics Again"', "{ remove: true }", "{ back: true }", "lyricsOff", "got?.removed")))

if fails:
    print(f"\nFAIL  {len(fails)} of the Remove Lyrics checks")
    sys.exit(1)
print("\nPASS  Remove Lyrics: gone for good, never fetched again, and a way back")
