r"""Checks for the fixes from the second audit (18 Nov 2026), offline: no Plex, Tidal or network.

    python tests\check_fixes1118.py
"""
import json
import os
import sys
import tempfile
import urllib.parse

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import follows  # noqa: E402
import infoproviders  # noqa: E402
import metaedit  # noqa: E402
import tidal  # noqa: E402
from browse import Browser  # noqa: E402
from plex import Plex  # noqa: E402

bad = 0


def check(what, ok, got=""):
    global bad
    print(("PASS  " if ok else "FAIL  ") + what + (f"  {got!r}" if not ok and got != "" else ""))
    bad += not ok


# ---- search: a dropped word doesn't let a one-letter word bring in the whole library
A = [{"key": "1", "title": "Linkin Park", "sort": "Linkin Park"}, {"key": "5", "title": "Plain White T's", "sort": "Plain White T's"}]
AL = [{"key": "a1", "title": "Meteora", "artist": "Linkin Park", "artistKey": "1"},
      {"key": "a5", "title": "Hey There Delilah", "artist": "Plain White T's", "artistKey": "5"}]
T = [{"ratingKey": k, "title": t, "artist": ar, "albumArtist": ar, "album": al, "albumKey": ak, "track": 1}
     for k, t, ar, al, ak in [("t1", "Numb", "Linkin Park", "Meteora", "a1"), ("t2", "Faint", "Linkin Park", "Meteora", "a1"),
                               ("t9", "Hey There Delilah", "Plain White T's", "Hey There Delilah", "a5")]]
b = Browser(A, AL, T)
r = b.search("e qqqqqqq")
check("'e qqqqqqq' finds nothing (not every name with an e in it)", r["totals"] == [0, 0, 0], r["totals"])
r = b.search("hey there delilah lolo")
check("a featured artist Plex doesn't name still leaves the song found", [t["title"] for t in r["tracks"]] == ["Hey There Delilah"], r["tracks"])
check("and says which word was left out", r["ignored"] == ["lolo"], r["ignored"])
r = b.search("numb zzzzzz")
check("one real word and one that's nowhere: the real one's results", [t["title"] for t in r["tracks"]] == ["Numb"], r["tracks"])

# ---- featured credits
for title, want in [("Song feat. Bob - Remastered 2011", {"bob"}), ("A Feat of Clay", set()), ("X (feat. A & B) [Live]", {"a", "b"}),
                    ("Hey There Delilah feat. LØLØ", {"lolo"}), ("Q ft Bob", {"bob"}), ("Left Feet", set())]:
    got = set(tidal.credited(title, ""))
    check(f"credited({title!r}) = {sorted(want)}", got == want, sorted(got))

# ---- followed artists: the first check after the keys changed doesn't announce what was seen
d = tempfile.mkdtemp()
p = os.path.join(d, "follows.json")
rel = {"id": "r1", "title": "Bookends", "artist": "Simon & Garfunkel", "artistId": "9", "type": "ALBUM", "date": "2099-01-01"}
old_key = "|".join(follows.release_key(rel).split("|")[:3])
check("'Simon & Garfunkel' does get a new-style key (the reason for the change-over)", follows.release_key(rel) != old_key)
json.dump({"people": {"u": {"artists": {"9": {"name": "Simon & Garfunkel"}}, "news": []}},
           "known": {"9": {"keys": [old_key], "checked": 1}}}, open(p, "w", encoding="utf-8"))
f = follows.Follows(p, lambda aid: [rel])
n = f.check_one("9")
check("kept under the old key: not announced again", n == 0, n)
check("and the new key is kept from then on", follows.release_key(rel) in json.load(open(p, encoding="utf-8"))["known"]["9"]["keys"])
rel2 = dict(rel, id="r2", title="Brand New One")
f.fetch = lambda aid: [rel, rel2]
n = f.check_one("9")
check("a release really new is still announced", n == 1, n)

# ---- track lists: vinyl sides run straight through, MusicBrainz by position
infoproviders._get = lambda pid, url, params=None, headers=None, name=None: {"tracklist": [
    {"position": p, "title": t, "type_": "track"} for p, t in [("A1", "One"), ("A2", "Two"), ("B1", "Three"), ("B2", "Four")]]}
tl = infoproviders.tracklist("discogs", "123", key="k")
check("Discogs vinyl: A1 A2 B1 B2 are tracks 1-4", [(x["disc"], x["track"], x["title"]) for x in tl] ==
      [(1, 1, "One"), (1, 2, "Two"), (1, 3, "Three"), (1, 4, "Four")], tl)
infoproviders._get = lambda pid, url, params=None, headers=None, name=None: {"tracklist": [
    {"position": p, "title": t, "type_": "track"} for p, t in [("1-1", "One"), ("1-2", "Two"), ("2-1", "Three")]]}
tl = infoproviders.tracklist("discogs", "123", key="k")
check("Discogs CDs: 1-1 1-2 2-1 keep their discs", [(x["disc"], x["track"]) for x in tl] == [(1, 1), (1, 2), (2, 1)], tl)
infoproviders._get = lambda pid, url, params=None, headers=None, name=None: {"releases": [{"date": "1980", "media": [
    {"position": 1, "tracks": [{"position": 1, "number": "A1", "title": "One"}, {"position": 2, "number": "B1", "title": "Two"}]}]}]}
tl = infoproviders.tracklist("musicbrainz", "rg", expect=2)
check("MusicBrainz vinyl: by position, not the printed A1/B1", [(x["disc"], x["track"]) for x in tl] == [(1, 1), (1, 2)], tl)

# ---- a tag with a comma in it is taken off Plex as one tag
sent = []
px = Plex.__new__(Plex)
px._req = lambda method, path, params=None, timeout=120: sent.append(params)
px.edit_item("3", "album", "10", tags={"genre": {"remove": ["Folk, World, & Country", "Pop/Rock"]}})
raw = sent[0]["genre[].tag.tag-"]
check("the remove list is two tags, the comma inside one of them quoted",
      [urllib.parse.unquote(x) for x in raw.split(",")] == ["Folk, World, & Country", "Pop/Rock"], raw)

# ---- pictures Plex is told to fetch: the providers' own image hosts only
check("a provider's picture address is allowed", metaedit.image_ok("https://coverartarchive.org/release/x/front-500.jpg"))
check("Tidal's is allowed", metaedit.image_ok("https://resources.tidal.com/images/ab/cd/ef/640x640.jpg"))
for u in ["http://10.0.0.1/admin", "https://evil.test/x.jpg", "file:///c:/windows/win.ini", "https://coverartarchive.org.evil.test/x.jpg"]:
    check(f"refused: {u}", not metaedit.image_ok(u))
try:
    metaedit.save(px, "10", {}, "https://evil.test/x.jpg")
    check("a picture that isn't {url}/{data} is refused", False)
except metaedit.EditError:
    check("a picture that isn't {url}/{data} is refused", True)
except Exception as e:   # (the fake Plex can't be read: the art check has to come first)
    check("a picture that isn't {url}/{data} is refused", False, f"{type(e).__name__}: {e}")

print("\nall good" if not bad else f"\n{bad} failed")
sys.exit(1 if bad else 0)
