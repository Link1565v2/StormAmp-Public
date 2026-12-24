"""A library artist's On YouTube Music: from their own page there, not a search for their name (2026-12-24, the user:
another Rocket's music). Stand-ins only: python tests/check_ytm_artistpage.py"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import ytmfind  # noqa: E402

fails = []


def check(what, ok, got=""):
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else f"  ({got})"))
    if not ok:
        fails.append(what)


cid = lambda s: "UC" + s.ljust(22, "x")
MINE, OTHER, HID = cid("mine"), cid("other"), cid("hidden")
al = lambda s: "MPREb_" + s.ljust(8, "0")
vid = lambda s: s.ljust(11, "0")
who = lambda c, n="Rocket": [{"name": n, "id": c}]


def s(i, title, artists, album="x"):
    return {"videoId": vid(i), "title": title, "artists": artists, "duration": "3:00", "album": {"name": album, "id": al("x")}}


class Api:
    def __init__(self, artists, pages, songs, found_songs=(), found_albums=()):
        self.artists, self.pages, self.songs, self.fs, self.fa, self.calls = artists, pages, songs, found_songs, found_albums, []

    def search(self, q, filter, limit=20):
        self.calls.append((filter, q))
        return {"artists": [{"artist": "Rocket", "browseId": c} for c in self.artists], "songs": list(self.fs),
                "albums": list(self.fa)}.get(filter, [])

    def get_artist(self, c):
        self.calls.append(("artist", c))
        if c not in self.pages:
            raise KeyError("musicImmersiveHeaderRenderer")
        return {"albums": {"results": [{"browseId": al(t[:4].replace(" ", "_")), "title": t, "year": "2025"} for t in self.pages[c]]},
                "songs": {"browseId": "VLOLAK5uy_" + c, "results": []}}

    def get_playlist(self, p, limit):
        return {"tracks": self.songs[p.split("OLAK5uy_")[1]]}


pages = {OTHER: ["Tsukuyomi", "Swag Season", "Bomb"], MINE: ["R is for Rocket", "Versions of You"], HID: ["Dust", "Rust"]}
songs = {OTHER: [s("o1", "Monday", who(OTHER))], MINE: [s("m1", "On Your Heels", who(MINE)), s("m2", "Pretending", None),
                                                       s("m3", "Pretending", who(MINE), "Live")],
         HID: [s("h1", "Dust", who(HID))]}
feat = s("f1", "Together", [{"name": "Pals", "id": cid("pals")}, *who(MINE)])
fa = [{"browseId": al("Tsuk"), "title": "Tsukuyomi", "artists": who(OTHER), "year": "2026"},
      {"browseId": al("Vers"), "title": "Versions of You", "artists": who(MINE), "year": "2023", "type": "EP"},
      {"browseId": al("with"), "title": "With Pals", "artists": [{"name": "Pals", "id": cid("pals")}, *who(MINE)], "year": "2024"}]
api = Api([OTHER, MINE], pages, songs, [s("o1", "Monday", who(OTHER)), feat], fa)
F = ytmfind.Finder(api)
known = ["R Is for Rocket", "Versions of You", "Pretending"]
r = F.artist_page("Rocket", known, ["R Is for Rocket"])
t = [x["title"] for x in r["songs"]]
check("their own songs, not the other Rocket's", t == ["On Your Heels", "Pretending", "Together"], t)
check("a song with no artist on their own list is theirs", r["songs"][1]["artist"] == "Rocket", r["songs"][1])
check("a song of someone else's with them on it", "Together" in t, t)
check("their albums, and one with someone else", sorted(a["title"] for a in r["albums"]) ==
      ["R is for Rocket", "Versions of You", "With Pals"], r["albums"])
check("an album's type and names from the search when it has them",
      [a["type"] for a in r["albums"] if a["title"] == "Versions of You"] == ["EP"], r["albums"])
check("no note when it's sure", not r["note"], r["note"])
n = len(api.calls)
F.artist_page("Rocket", known, ["R Is for Rocket"])
check("opened again: not asked again", len(api.calls) == n, api.calls[n:])
r = F.artist_page("Rocket", ["Monday", "Bomb", "Swag Season"], [])
check("a library whose Rocket is the other one gets that one", [x["title"] for x in r["songs"]] == ["Monday"], r)

r = ytmfind.Finder(Api([OTHER, MINE], pages, songs)).artist_page("Rocket", ["On Your Heels", "Pretending"], ["Best Of"])
check("known only by songs (a compilation): told by its songs", [x["title"] for x in r["songs"]][:1] == ["On Your Heels"], r)
fh = [{"browseId": al("Dust"), "title": "Dust", "artists": who(HID), "year": "2020"}]
r = ytmfind.Finder(Api([OTHER], pages, songs, (), fh)).artist_page("Rocket", ["Dust", "Rust"], ["Dust"])
check("not among the name's results: found by an album of theirs", [x["title"] for x in r["songs"]] == ["Dust"], r)
api = Api([OTHER, MINE], pages, songs, [s("o1", "Monday", who(OTHER)), feat], fa)
r = ytmfind.Finder(api).artist_page("Rocket", ["Nothing", "Alike"], ["Alike"])
check("none clearly theirs: the search as before, and it says so",
      [x["title"] for x in r["songs"]] == ["Monday", "Together"] and "2 artists called Rocket" in (r["note"] or ""), r)
r = ytmfind.Finder(Api([MINE], pages, songs)).artist_page("Rocket", ["Nothing", "Alike"], [])
check("... only one of the name: no note", r["note"] is None, r["note"])
r = ytmfind.Finder(api).artist_page("Rocket", ["R is for Rocket", "Other One"], [])
check("one title alike isn't enough", r["note"] is not None, r)
r = ytmfind.Finder(Api([cid("broken"), MINE], pages, songs)).artist_page("Rocket", known, [])
check("another's page that can't be read doesn't stop theirs being found", [x["title"] for x in r["songs"]][:1] == ["On Your Heels"], r)
check("no name: nothing", ytmfind.Finder(api).artist_page(" ")["songs"] == [])

print("\n" + ("All good" if not fails else f"{len(fails)} failed: " + "; ".join(fails)))
sys.exit(1 if fails else 0)
