"""Following: whose a YouTube Music release is, by the artist's own page there (2026-12-24, the user: "yt music matched
the wrong rocket to the rocket I have in the new releases"). Stand-ins only: python tests/check_follow_home.py"""
import os
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import follows  # noqa: E402
import ytmfind  # noqa: E402

fails = []


def check(what, ok, got=""):
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else f"  ({got})"))
    if not ok:
        fails.append(what)


YEAR = time.localtime().tm_year
cid = lambda s: "UC" + s.ljust(22, "x")
MINE, OTHER, SECOND, STRANGER = cid("mine"), cid("other"), cid("second"), cid("stranger")
rid = lambda s: "MPREb_" + s.ljust(8, "0")


class Api:
    """ytmusicapi's search, get_artist and get_album over made-up artists."""
    def __init__(self):
        self.artists = [(OTHER, "Rocket"), (MINE, "Rocket"), (STRANGER, "Rocket")]
        self.pages = {MINE: [], OTHER: [], SECOND: [], STRANGER: []}
        self.albums, self.found, self.calls, self.down = {}, [], [], False

    def add(self, page, i, title, kind="Album", year=YEAR, credits=None, songs=()):
        credits = credits or [{"name": "Rocket", "id": page}]
        self.albums[rid(i)] = {"title": title, "type": kind, "year": str(year), "artists": credits,
                               "tracks": [{"videoId": f"{n:011d}", "title": s, "artists": credits} for n, s in enumerate(songs)]}
        if page:
            self.pages[page].insert(0, {"browseId": rid(i), "title": title, "year": str(year)})
        return {"browseId": rid(i), "title": title, "type": kind, "year": str(year), "artists": credits}

    def search(self, q, filter, limit=20):
        self.calls.append((filter, q))
        if filter == "artists":
            return [{"artist": n, "browseId": c} for c, n in self.artists]
        return list(self.found) if filter == "albums" else []

    def get_artist(self, c):
        self.calls.append(("artist", c))
        if self.down:
            raise RuntimeError("down")
        return {"albums": {"results": self.pages[c]}}

    def get_album(self, i):
        self.calls.append(("album", i))
        return self.albums[i]


tmp = tempfile.mkdtemp()
songs = {"Leach", "Downswing", "Poor Aileen"}
state = {"tidal": [], "on_tidal": {}, "tidal_down": False}


def tidal_find(q):
    if state["tidal_down"]:
        raise RuntimeError("signed out")
    return next((v for k, v in state["on_tidal"].items() if q.endswith(" " + k)), [])


def make(name, api):
    F = ytmfind.Finder(api)
    F._ask = lambda what, key, fn: fn(api)          # (no 10 minute cache here)
    f = follows.Follows(os.path.join(tmp, name + ".json"), fetch=lambda aid: list(state["tidal"]),
                        ytm_fetch=lambda n: F.artist(n)["albums"], can_ytm=lambda uid: True, tidal_find=tidal_find,
                        ytm_find=lambda q: F.search(q)["albums"], ytm=F,
                        ytm_credits=lambda r: F.album(r)["credits"],
                        ytm_owned=lambda r: r["type"] == "SINGLE" and r["title"] in songs)
    return f


def td(i, title, who="555", kind="ALBUM", date="2025-01-01"):
    return {"id": f"T{i}", "title": title, "artist": "Rocket", "artistId": who, "artistIds": [who], "date": date,
            "type": kind, "tracks": 8}


api = Api()
f = make("a", api)
state["tidal"] = [td(1, "R Is for Rocket"), td(2, "Versions of You", kind="EP"), td(3, "Wide Awake", kind="SINGLE")]
api.add(MINE, "m1", "R is for Rocket", year=YEAR - 1)
api.add(MINE, "m2", "Versions of You", year=YEAR - 2)
api.add(MINE, "m3", "Early One", year=YEAR)                 # (there already when their page is first read)
for i, t in enumerate(("Ghana Boy", "4motion", "Loeil")):
    api.add(OTHER, f"o{i}", t, year=YEAR - 1)
for i, t in enumerate(("Ayy", "Bee", "Cee")):
    api.add(STRANGER, f"s{i}", t, year=YEAR - 1)
api.found = [api.add(OTHER, "o9", "Old Thing", year=YEAR - 1)]      # (a search for the name never shows theirs)
f.follow("me", "555", "Rocket", True)
titles = lambda: sorted(x["title"] for x in f.get("me")["news"])
K = lambda: f._d["known"]["ytm|555"]
f.check_one("555")
f.check_ytm("555")
check("their own page found among others of the name", K().get("home") == MINE and MINE in K()["channels"], K())
check("what's on it already is noted, not news", titles() == [], titles())

# (the one told of before: the user's, as it was in follows.json)
SHAM = [{"name": "Rocket", "id": None}, {"name": "Shamroc-MAR", "id": cid("sham")}]
sham = api.add(None, "sham", "Say SHAM!!!", "Single", credits=SHAM, songs=["Say SHAM!!!"])
f._d["people"]["me"]["news"].append({"id": rid("sham"), "title": "Say SHAM!!!", "artist": "Rocket, Shamroc-MAR", "artistId": "555",
                                     "artistName": "Rocket", "type": "SINGLE", "year": str(YEAR), "src": "ytm", "ych": [],
                                     "key": "say sham||SINGLE|rocket,shamroc mar", "found": 1, "seen": False})
NOID = [{"name": "Rocket", "id": None}]
api.found += [sham, api.add(None, "live", "Live In Austin", "Single", credits=NOID, songs=["Leach (Live)", "Downswing (Live)", "New (Live)"]),
              api.add(None, "wrong", "Nobody's", "Single", credits=NOID, songs=["Nobody's"]),
              api.add(None, "td", "On Tidal Too", "Single", credits=NOID, songs=["On Tidal Too"]),
              api.add(SECOND, "sec", "Second Page", "Single"),
              api.add(STRANGER, "s8", "Dee", "Single")]
state["on_tidal"] = {"On Tidal Too": [td(8, "On Tidal Too", kind="SINGLE")]}
api.add(MINE, "m4", "Brand New", "EP")
api.add(MINE, "m5", "With Friends", "Single", credits=[{"name": "Pals", "id": cid("pals")}])
f.check_ytm("555")
got = titles()
check("a new release on their own page: told, though the search never shows it", "Brand New" in got, got)
check("... with its real type, which the page doesn't give",
      [x["type"] for x in f.get("me")["news"] if x["title"] == "Brand New"] == ["EP"])
check("... one credited to someone else there is theirs too", "With Friends" in got, got)
check("no id, several of the name, Tidal hasn't it: not told", "Nobody's" not in got, got)
check("... one told of before is taken off", "Say SHAM!!!" not in got, got)
check("no id, but its songs are theirs: told", "Live In Austin" in got, got)
check("no id, but Tidal has it as theirs: told", "On Tidal Too" in got, got)
check("a second page of theirs (one release, Tidal can't say): told, as before", "Second Page" in got, got)
check("another artist's page of the name (three or more, none theirs): not told", "Dee" not in got, got)
check("what was on their page at first still isn't news", "Early One" not in got, got)
api.calls.clear()
f.check_ytm("555")
check("asked again: the same, nothing hidden looked up again", titles() == got and
      not any(c == ("album", rid("wrong")) for c in api.calls), (titles(), api.calls))
api.pages[MINE][:0] = []
for i in range(7):
    api.add(MINE, f"x{i}", f"Extra {'abcdefg'[i]}", "Single")
f.check_ytm("555")
n1 = sum(t.startswith("Extra") for t in titles())
f.check_ytm("555")
check("many new at once: looked up over the next checks, none lost", (n1, sum(t.startswith("Extra") for t in titles())) == (5, 7), n1)

# (Tidal's Glare, 2026-12-26: one Tidal id with another artist's singles in it too - a Korean GLaRe's 쫄지말go! was
# news for the band. Their page has those singles, so by Tidal's titles it looked theirs; by their own page, it isn't.)
GLARE = cid("glare")
api.pages[GLARE] = []
GL = [{"name": "ROCKET", "id": GLARE}]
for i, t in enumerate(("Flowstate", "Figured Out", "Nauseous")):
    api.add(GLARE, f"g{i}", t, "Single", year=YEAR - 1, credits=GL)
state["tidal"] += [td(20 + i, t, kind="SINGLE") for i, t in enumerate(("Flowstate", "Figured Out", "Nauseous"))]
f.check_one("555")
api.found += [api.add(GLARE, "gk", "쫄지말go!", "Single", credits=GL), api.add(GLARE, "gt", "Tidal Says Mine", "Single", credits=GL)]
state["on_tidal"]["Tidal Says Mine"] = [td(24, "Tidal Says Mine", kind="SINGLE")]
f.check_ytm("555")
check("another's page Tidal mixes in with theirs: its new one not told", "쫄지말go!" not in titles(), titles())
check("... nor when Tidal credits it to them", "Tidal Says Mine" not in titles(), titles())
check("... and that page is known as another's", GLARE in K().get("others", []), K())
check("... their own still told", "Brand New" in titles() and "Second Page" in titles(), titles())
state["tidal_down"] = True
api.found += [api.add(None, "wait", "Waits", "Single", credits=NOID, songs=["Waits"]), api.add(SECOND, "sec2", "Second Again", "Single")]
f.check_ytm("555")
check("Tidal signed out: one that looks like another's waits, unhidden", "Waits" not in titles() and rid("wait") not in K()["hidden"], K())
check("... one that doesn't is told", "Second Again" in titles(), titles())
state["tidal_down"] = False
state["on_tidal"]["Waits"] = [td(9, "Waits", kind="SINGLE")]
f.check_ytm("555")
check("... told once Tidal says it's theirs", "Waits" in titles(), titles())
f4 = make("d", api)
api.artists.insert(0, (cid("broken"), "Rocket"))            # (a page that can't be read, before theirs)
f4.follow("me", "555", "Rocket", True)
f4.check_one("555"), f4.check_ytm("555")
check("another's page that can't be read doesn't stop theirs being found", f4._d["known"]["ytm|555"].get("home") == MINE,
      f4._d["known"]["ytm|555"])
api.down = True
api.found.append(api.add(MINE, "pd", "Page Down", "Single"))
f.check_ytm("555")
check("their page out of reach: the search's answer still counts", "Page Down" in titles(), titles())

# ---- the only one of the name: an id missing hides nothing; none clearly theirs: as before
api2 = Api()
api2.artists = [(MINE, "Rocket")]
f = make("b", api2)
f.follow("me", "555", "Rocket", True)
api2.add(MINE, "m1", "R is for Rocket", year=YEAR - 1)
api2.add(MINE, "m2", "Versions of You", year=YEAR - 1)
api2.found = [api2.add(MINE, "m0", "Older", year=YEAR - 1)]
f.check_one("555"), f.check_ytm("555")
api2.found.append(api2.add(None, "nn", "Nameless", "Single", credits=NOID, songs=["Nameless"]))
f.check_ytm("555")
check("nobody else of the name: one with no id is told", titles() == ["Nameless"], titles())
api3 = Api()
f = make("c", api3)
f.follow("me", "555", "Rocket", True)
api3.add(OTHER, "o1", "Wide Awake", year=YEAR - 1)          # (one title alike proves nothing)
api3.found = [api3.add(STRANGER, "s1", "Something", year=YEAR - 1)]
f.check_one("555"), f.check_ytm("555")
api3.found.append(api3.add(None, "nn", "Nameless", "Single", credits=NOID, songs=["Nameless"]))
f.check_ytm("555")
check("none clearly theirs: not guessed, told as before", not K().get("home") and titles() == ["Nameless"], (K(), titles()))
api3.calls.clear()
f.check_ytm("555")
check("... and not looked for again the same day", not any(c[0] == "artists" for c in api3.calls), api3.calls)

print("\n" + ("All good" if not fails else f"{len(fails)} failed: " + "; ".join(fails)))
sys.exit(1 if fails else 0)
