"""Checks textsearch.py through browse.py's search (the Library page's): words in any order
across a song's title, artist and album, with small typos. No Plex needed.

    python tests\\check_search.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from browse import Browser  # noqa: E402

ARTISTS = [{"key": "1", "title": "Linkin Park", "sort": "Linkin Park"}, {"key": "2", "title": "AC/DC", "sort": "AC/DC"},
           {"key": "3", "title": "Nirvana", "sort": "Nirvana"}, {"key": "4", "title": "Pearl Jam", "sort": "Pearl Jam"},
           # a song's featured artist is often in none of the names Plex holds, though the artist
           # is in the library from their own releases (17 Nov 2026: "Hey There Delilah" with LØLØ)
           {"key": "5", "title": "Plain White T's", "sort": "Plain White T's"},
           {"key": "6", "title": "LØLØ", "sort": "LØLØ"}]
ALBUMS = [{"key": "a1", "title": "Meteora", "artist": "Linkin Park", "artistKey": "1"},
          {"key": "a2", "title": "Back in Black", "artist": "AC/DC", "artistKey": "2"},
          {"key": "a3", "title": "Nevermind", "artist": "Nirvana", "artistKey": "3"},
          {"key": "a4", "title": "Ten", "artist": "Pearl Jam", "artistKey": "4"},
          {"key": "a5", "title": "Hey There Delilah", "artist": "Plain White T's", "artistKey": "5", "year": 2026},
          {"key": "a6", "title": "Falling for Robert Smith", "artist": "LØLØ", "artistKey": "6", "year": 2024}]


def song(k, title, artist, album, ak):
    return {"ratingKey": k, "title": title, "artist": artist, "albumArtist": artist, "album": album, "albumKey": ak, "track": 1}


TRACKS = [song("t1", "Numb", "Linkin Park", "Meteora", "a1"), song("t2", "Faint", "Linkin Park", "Meteora", "a1"),
          song("t3", "Back in Black", "AC/DC", "Back in Black", "a2"), song("t4", "Lithium", "Nirvana", "Nevermind", "a3"),
          song("t5", "Comfortably Numb", "Pink Floyd", "The Wall", "a3"), song("t6", "Alive", "Pearl Jam", "Ten", "a4"),
          song("t7", "Black", "Pearl Jam", "Ten", "a4"), song("t8", "Let It Be (Commentary)", "Kevin Howlett", "Ten", "a4"),
          song("t9", "Hey There Delilah", "Plain White T's", "Hey There Delilah", "a5"),
          song("t10", "Cry Baby", "LØLØ", "Falling for Robert Smith", "a6")]

WANT = {   # query -> the first song found ("" for none)
    "linkim parl numb": "Linkin Park - Numb", "linkin park numb": "Linkin Park - Numb",
    "park numb": "Linkin Park - Numb", "numb": "Linkin Park - Numb", "numv": "Linkin Park - Numb",
    "meteora faint": "Linkin Park - Faint", "acdc black": "AC/DC - Back in Black",
    "ac dc back": "AC/DC - Back in Black", "nirvan lithum": "Nirvana - Lithium",
    "perl jam blak": "Pearl Jam - Black", "black": "Pearl Jam - Black", "zzzz": "",
    "lolo": "LØLØ - Cry Baby",                   # Ø reads as o (textsearch.fold)
    # the word that isn't in any of the names Plex holds is left out rather than hiding the song
    "hey there delilah lolo": "Plain White T's - Hey There Delilah",
    "cry baby lolo": "LØLØ - Cry Baby", "numb zzzz": "Linkin Park - Numb",
    "zzzz qqqq": "",                                 # (nothing matches either word: still nothing)
}

b = Browser(ARTISTS, ALBUMS, TRACKS)
bad = 0
for q, want in WANT.items():
    r = b.search(q)
    got = r["tracks"][0]["artist"] + " - " + r["tracks"][0]["title"] if r["tracks"] else ""
    ok = got == want
    bad += not ok
    print(("ok  " if ok else "BAD ") + f"{q!r}: {got or '(nothing)'}" + ("" if ok else f" (wanted {want or 'nothing'})"))
r = b.search("lnkin")
if [a["title"] for a in r["artists"]] != ["Linkin Park"]:
    bad += 1
    print("BAD 'lnkin' artists:", r["artists"])
# which words were left out, for the page to say so ("Nothing matches every word, so ... was left out")
for q, want in {"Hey There Delilah LOLO": ["LOLO"], "hey there delilah": [], "lolo": [],
                "numb zzzz": ["zzzz"], "zzzz qqqq": []}.items():
    got = b.search(q)["ignored"]
    ok = got == want
    bad += not ok
    print(("ok  " if ok else "BAD ") + f"ignored {q!r}: {got}" + ("" if ok else f" (wanted {want})"))
# one word of the query is as far as it goes: two missing words don't open it up to anything
if b.search("delilah zzzz qqqq")["tracks"]:
    bad += 1
    print("BAD 'delilah zzzz qqqq' found songs:", [t["title"] for t in b.search("delilah zzzz qqqq")["tracks"]])
print("all ok" if not bad else f"{bad} wrong")
sys.exit(1 if bad else 0)
