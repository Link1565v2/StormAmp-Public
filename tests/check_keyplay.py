"""Offline: picking music by name for a "play" API key (keyplay.py), as Home Assistant's voice assistant asks.

    python -I tests\\check_keyplay.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import keyplay  # noqa: E402
from textsearch import Index  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


def t(rk, title, artist, album=""):
    return {"ratingKey": rk, "title": title, "artist": artist, "album": album, "albumArtist": artist, "albumKey": "a" + rk}


PLAYLISTS = [{"id": "1", "title": "Favourites", "count": 3}, {"id": "2", "title": "Gym", "count": 2},
             {"id": "3", "title": "Road Trip 2024", "count": 1}, {"id": "4", "title": "Greetings", "count": 1},
             {"id": "5", "title": "Chill Mix", "count": 1}]
ITEMS = {"1": [t("11", "Numb", "Linkin Park"), t("12", "In the End", "Linkin Park", "Hybrid Theory"),
               t("13", "The End of Heartache", "Killswitch Engage")],
         "2": [t("21", "In the End", "Linkin Park"), t("22", "Stronger", "Kanye West")],
         "3": [t("31", "Life Is a Highway", "Rascal Flatts")], "4": [t("41", "Hello", "Adele")],
         "5": [t("51", "Holocene", "Bon Iver")]}
LIB = [t("12", "In the End", "Linkin Park"), t("90", "In the End (Live)", "Linkin Park"), t("11", "Numb", "Linkin Park"),
       t("91", "Greetings from Mars", "The Ting Tings"), t("92", "Gym Class Heroes Song", "Gym Class Heroes")]
asked = []


def items_of(pl):
    asked.append(pl["id"])
    return ITEMS[pl["id"]]


def library(q):
    idx = Index([[x["title"], x["artist"], x["album"]] for x in LIB], second=(1,))
    return [LIB[d] for _, d in sorted(idx.find(q))]


def find(q):
    return keyplay.find(q, PLAYLISTS, items_of, library)


def first(q):
    r = find(q)
    return (r[0]["kind"], r[0]["playlist"], r[0]["track"]) if r else None


check("tidy: play/please", keyplay.tidy("Play In The End please.") == "In The End")
check("tidy: could you play", keyplay.tidy("could you play numb") == "numb")
check("playlist part: my X playlist", keyplay.playlist_part("my favourite playlist") == ("favourite", True))
check("playlist part: the playlist X", keyplay.playlist_part("the playlist Gym") == ("Gym", True))
check("playlist part: playlist called X", keyplay.playlist_part("playlist called Road Trip") == ("Road Trip", True))
check("playlist part: my X", keyplay.playlist_part("my favourites") == ("favourites", False))

check("song from my favourite playlist", first("In The End from my favourite playlist") == ("song", "1", "12"), find("In The End from my favourite playlist"))
check("...American spelling", first("in the end from my favorite playlist") == ("song", "1", "12"))
check("...without 'playlist'", first("In The End from my favourites") == ("song", "1", "12"))
check("...from Gym: its own copy", first("in the end from gym") == ("song", "2", "21"))
check("...'off' too", first("Numb off my favourites playlist") == ("song", "1", "11"))
check("...'by' in it", first("In the End by Linkin Park from my favourites") == ("song", "1", "12"))
check("title with 'from' in it: the library song", first("Greetings from Mars") == ("song", None, "91"), find("Greetings from Mars"))
check("my gym playlist: the playlist", first("my gym playlist") == ("playlist", "2", None))
check("the playlist road trip", first("the playlist road trip") == ("playlist", "3", None))
check("a playlist named exactly: the playlist first", first("Favourites") == ("playlist", "1", None))
check("chill mix", first("my chill mix") == ("playlist", "5", None), find("my chill mix"))
check("a song: from the library", first("In The End") == ("song", None, "12"), find("In The End"))
check("...the exact title first", [r["track"] for r in find("in the end")][:2] == ["12", "90"])
check("song by artist", first("Numb by Linkin Park") == ("song", None, "11"))
check("partly a playlist's name: songs first", first("gym") in (("playlist", "2", None),) or find("gym")[0]["kind"] == "song")
check("nothing", find("zzzz qqqq") == [] and find("") == [] and find("play") == [])
check("song not in that playlist: not from it", all(r["playlist"] != "3" for r in find("numb from road trip")))
check("results name ids and names only", set(find("In The End")[0]) == {"kind", "playlist", "playlistTitle", "track", "title", "artist", "album", "albumKey"})
check("at most MAX", len(keyplay.find("a", [{"id": str(i), "title": f"a{i}"} for i in range(30)], lambda p: [], lambda q: [])) <= keyplay.MAX)
asked.clear()
find("numb")
check("a plain song search reads no playlists", asked == [], asked)

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
