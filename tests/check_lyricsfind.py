r"""Lyrics found online (lyricsfind.py: the Lyrics tab's Find Lyrics Online and Find New Lyrics), with LRCLIB
replaced by a stand-in: nothing goes to the internet (a call that would is a failure here).

From the 2026-11-27 audit (M24: it had no check at all). Checks: the exact lookup's timed lyrics are used; plain
ones there send it on to the search, where timed ones win; another artist, another recording (over 3 s longer or
shorter) and an instrumental aren't taken; "(Remastered 2011)" is left out of the search; Find New Lyrics skips the
ones showing and any given before, but takes timed ones over the same words untimed; LRCLIB's "not found" is
nothing, its other errors are said; and the kept copies go only where a rating key says (a name can't climb out
of the folder).
"""
import io
import os
import shutil
import sys
import tempfile
import urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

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
    key = (path, tuple(sorted(q.items())))
    return ANSWERS.get(key)


def rec(id, title="Hello", artist="Adele", duration=295, synced=None, plain=None):
    return {"id": id, "trackName": title, "artistName": artist, "duration": duration,
            "syncedLyrics": synced, "plainLyrics": plain}


TIMED = "[00:01.00]Hello, it's me\n[00:05.00]I was wondering"
PLAIN = "Hello, it's me\nI was wondering"

real_get = L._get
L._get = fake_get

# ---- find
ANSWERS[("get", (("album_name", "25"), ("artist_name", "Adele"), ("duration", 295), ("track_name", "Hello")))] = rec(1, synced=TIMED)
got = L.find("Hello", "Adele", "25", 295.4)
check("the exact lookup's timed lyrics are used, as is", bool(got) and got["timed"] and got["id"] == 1 and got["from"] == "LRCLIB"
      and [x for x in got["lines"]][0].get("text") == "Hello, it's me", got)
check("...and nothing more is asked", [a[0] for a in asked] == ["get"], asked)

ANSWERS.clear(); asked.clear()
ANSWERS[("get", (("album_name", "25"), ("artist_name", "Adele"), ("duration", 295), ("track_name", "Hello")))] = rec(2, plain=PLAIN)
ANSWERS[("search", (("artist_name", "Adele"), ("track_name", "Hello")))] = [rec(3, plain=PLAIN), rec(4, synced=TIMED, duration=297)]
got = L.find("Hello", "Adele", "25", 295)
check("plain ones from the exact lookup: on to the search, where timed ones win", got and got["timed"] and got["id"] == 4, got)

ANSWERS.clear(); asked.clear()
ANSWERS[("search", (("artist_name", "Adele"), ("track_name", "Hello")))] = [
    rec(5, artist="Lionel Richie", synced=TIMED),            # (another artist's Hello)
    rec(6, synced=TIMED, duration=240),                      # (another recording: 55 s shorter)
    rec(7),                                                  # (an instrumental: no words)
    rec(8, plain=PLAIN, duration=294)]
got = L.find("Hello", "Adele", "", 295)
check("another artist, another recording and an instrumental aren't taken; the right one, plain, is", got and got["id"] == 8 and not got["timed"], got)

ANSWERS.clear(); asked.clear()
ANSWERS[("search", (("q", "Queen Bohemian Rhapsody"),))] = [rec(9, title="Bohemian Rhapsody (Remastered 2011)", artist="Queen", synced=TIMED, duration=0)]
got = L.find("Bohemian Rhapsody (Remastered 2011)", "Queen")
check('"(Remastered 2011)" is left out of the search, and the song still matched', got and got["id"] == 9
      and ("search", {"track_name": "Bohemian Rhapsody", "artist_name": "Queen"}) in asked, (got, asked))
check("no title or no artist: nothing asked, nothing found", L.find("", "Queen") is None and L.find("Song", "") is None)

ANSWERS.clear(); asked.clear()
check("nothing anywhere: None", L.find("Nowhere Song", "Nobody", "", 200) is None and len(asked) == 3, asked)

# ---- find_other (Find New Lyrics)
ANSWERS.clear(); asked.clear()
ANSWERS[("search", (("artist_name", "Adele"), ("track_name", "Hello")))] = [
    rec(10, synced=TIMED), rec(11, synced="[00:01.00]Hello from the other side"), rec(12, plain=PLAIN)]
showing = L.lyrics_of(rec(10, synced=TIMED))
got = L.find_other("Hello", "Adele", "", 0, showing)
check("Find New Lyrics: not the ones showing", got and got["id"] == 11, got)
got = L.find_other("Hello", "Adele", "", 0, showing, seen={11})
check("...nor any given before; none left: None", got is None, got)
got = L.find_other("Hello", "Adele", "", 0, L.lyrics_of(rec(12, plain=PLAIN)))
check("...but the same words timed are taken over them untimed", got and got["timed"] and got["id"] == 10, got)

# ---- LRCLIB's answers
L._get = real_get


def answer(code=None, body=b"[]"):
    def f(req, timeout=None):
        check("asks LRCLIB itself, saying who's asking", req.full_url.startswith(L.API + "/") and "User-agent" in req.headers, req.headers)
        if code:
            raise urllib.error.HTTPError(req.full_url, code, "x", {}, io.BytesIO(b""))
        return io.BytesIO(body)
    return f


L.urllib.request.urlopen = answer(404)
check("LRCLIB's \"not found\" (404) is nothing", L._get("get", track_name="x", artist_name="y") is None)
L.urllib.request.urlopen = answer(500)
try:
    L._get("search", q="x")
    said = False
except urllib.error.HTTPError:
    said = True
check("...its other errors are said (the Lyrics tab shows them), not taken as \"none\"", said)
L.urllib.request.urlopen = answer(body=b'[{"id": 1}]')
check("...and an answer is read as it comes", L._get("search", q="x", album_name="") == [{"id": 1}])
L.urllib.request.urlopen = no_internet

# ---- kept copies
d = tempfile.mkdtemp(prefix="stormamp-lyrics-")
try:
    s = L.Store(os.path.join(d, "lyrics"))
    check("none kept: None, stamp 0", s.get(123) is None and s.stamp(123) == 0)
    s.put("123", {"timed": False, "text": "la la"})
    check("kept, and read back, by its rating key", s.get(123) == {"timed": False, "text": "la la"} and s.stamp("123") > 0)
    try:
        s.put("../../escape", {"x": 1})
        bad = True
    except ValueError:
        bad = False
    check("a name that isn't a rating key is refused (nothing written outside the folder)", not bad
          and not os.path.exists(os.path.join(d, "escape.json")))
    check("no half-written file left behind", sorted(os.listdir(os.path.join(d, "lyrics"))) == ["123.json"])
finally:
    shutil.rmtree(d, ignore_errors=True)

if fails:
    print(f"\nFAIL  {len(fails)} of the lyrics checks")
    sys.exit(1)
print("\nPASS  lyrics found online: the right song's, timed first, kept by rating key")
