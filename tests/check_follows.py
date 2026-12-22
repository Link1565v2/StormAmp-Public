"""Checks follows.py (following artists, their new releases on Tidal) against a fake Tidal.

  python tests/check_follows.py
"""
import os
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import follows  # noqa: E402

DAY = 86400
now = time.time()
day = lambda n: time.strftime("%Y-%m-%d", time.localtime(now + n * DAY))   # noqa: E731


def rel(id, title, date, type="ALBUM", artist="10", explicit=True, atmos=False):
    return {"id": id, "title": title, "artist": "The Band", "artistId": artist, "date": date, "type": type,
            "tracks": 10, "explicit": explicit, "atmos": atmos, "image": None}


TIDAL = {"10": [rel("1", "Old Album", day(-900)), rel("2", "Last Year", day(-300))], "20": None}
asked = []


def fetch(aid):
    asked.append(aid)
    if aid == "30":
        raise RuntimeError("Tidal's out of reach")
    return TIDAL.get(aid)


tmp = tempfile.mkdtemp(prefix="follows-check-")
path = os.path.join(tmp, "follows.json")
F = follows.Follows(path, fetch, can=lambda uid: uid != "gone")

# following: checked, and bad ones refused
d = F.follow("alice", "10", "The Band", True)
assert [a["id"] for a in d["artists"]] == ["10"] and d["unseen"] == 0, d
F.follow("bob", "10", "The Band", True)
for bad in [("x1", "N", True), ("10", "", True), ("10", "N", "yes")]:
    try:
        F.follow("alice", *bad)
        raise AssertionError(f"accepted {bad}")
    except ValueError:
        pass
assert F.following("alice", "10") and not F.following("alice", "11")

# the first check only notes what's out
assert F.due() == ["10"]
assert F.check_one("10", now) == 0 and F.get("alice")["news"] == []
assert F.due(now) == [] and F.due(now + follows.CHECK_SECS) == ["10"]
print("first check ok")

# new ones: a new album (both editions, clean and Atmos too: one release), a new deluxe edition of
# an old album (not news), an old one Tidal's only now added (not news), a guest spot (not theirs)
TIDAL["10"] += [rel("3", "Brand New", day(-2), explicit=False), rel("4", "Brand New", day(-2)),
                rel("5", "Brand New", day(-2), atmos=True), rel("6", "Old Album (Deluxe Edition)", day(-1)),
                rel("7", "Lost Tapes", day(-2000)), rel("8", "Someone Else's", day(-1), artist="99"),
                rel("9", "New Song", day(-5), type="SINGLE")]
assert F.check_one("10", now + 10) == 2
news = F.get("alice")["news"]
assert [(x["id"], x["title"], x["seen"]) for x in news] == [("4", "Brand New", False), ("9", "New Song", False)], news
assert F.get("alice")["unseen"] == 2 and F.get("bob")["unseen"] == 2
assert F.check_one("10", now + 20) == 0 and len(F.get("alice")["news"]) == 2      # (once)
print("new releases ok")

# seen (one, then all), forgotten, and kept in the file
d = F.seen("alice", "9")
assert d["unseen"] == 1 and [(x["id"], x["seen"]) for x in d["news"]] == [("4", False), ("9", True)], d
assert F.seen("alice")["unseen"] == 0 and F.get("bob")["unseen"] == 2
assert [x["id"] for x in F.forget("alice", "9")["news"]] == ["4"]
F2 = follows.Follows(path, fetch)
assert [x["id"] for x in F2.get("alice")["news"]] == ["4"] and F2.get("bob")["unseen"] == 2
print("seen ok")

# told (the page's toast dismissed, 2026-12-07): bob's two not toasted again on any device, still New;
# one found after is toasted; kept in the file; a bad list refused
assert F.get("bob")["untold"] == 2
d = F.told("bob", ["4"])
assert d["untold"] == 1 and d["unseen"] == 2 and [(x["id"], bool(x.get("told"))) for x in d["news"]] == [("4", True), ("9", False)], d
assert F.told("bob")["untold"] == 0 and F.get("bob")["unseen"] == 2
assert follows.Follows(path, fetch).get("bob")["untold"] == 0
TIDAL["10"].append(rel("11", "Even Newer", day(-1)))
assert F.check_one("10", now + 30) == 1
d = F.get("bob")
assert d["untold"] == 1 and [x["id"] for x in d["news"] if not x.get("told")] == ["11"], d
for bad in ("4", [4], [""], ["x"] * 1000):
    try:
        F.told("bob", bad)
        raise AssertionError(bad)
    except ValueError:
        pass
print("told ok")

# unfollowing takes their news too; someone who may no longer browse Tidal isn't checked for
F.follow("alice", "10", "The Band", False)
assert {k: v for k, v in F.get("alice").items() if k != "services"} == {"artists": [], "news": [], "unseen": 0, "untold": 0}
F.follow("gone", "40", "Nobody", True)
assert "40" not in F.due(now + 10 * follows.CHECK_SECS)
# Tidal hasn't got an artist: asked again later; can't be asked: stops, tries next time
F.follow("alice", "20", "Missing", True)
F.follow("alice", "30", "Unreachable", True)
asked.clear()
F.check_due(gap=0)
assert "20" in asked and "30" in asked and "30" in F.due(), asked
print("checking ok")

# YouTube Music too (2026-12-09: one Follow for both, Tidal's first)
YEAR = int(time.strftime("%Y", time.localtime(now)))


def yrow(id, title, year, type="Album", artist="The Band"):
    return {"id": id, "title": title, "artist": artist, "artists": [artist], "year": year, "type": type,
            "explicit": False, "image": None}


YTM = {"The Band": [yrow("MPREb_old", "Old Album", YEAR - 3)], "Indie Act": [yrow("MPREb_i1", "First EP", YEAR - 2, "EP", "Indie Act")],
       "Quiet": []}
yasked = []


def yfetch(name):
    yasked.append(name)
    if name == "Offline":
        raise RuntimeError("YouTube Music's out of reach")
    return YTM.get(name, [])


TIDAL["50"] = [rel("51", "Old Album", day(-900), artist="50")]
path2 = os.path.join(tmp, "follows2.json")
Y = follows.Follows(path2, fetch, can=lambda uid: uid in ("tom", "both"), ytm_fetch=yfetch,
                    can_ytm=lambda uid: uid in ("yan", "both"))
assert follows.ytm_id("Indie Act") == "y:indieact" and follows.ytm_id("  ") is None
d = Y.follow("yan", "y:indieact", "Indie Act", True)
assert d["id"] == "y:indieact" and [a["id"] for a in d["artists"]] == ["y:indieact"], d
for who in ("tom", "both"):
    TIDAL["50"][0]["artistId"] = "50"
    Y.follow(who, "50", "The Band", True)
Y.follow("yan", "50", "The Band", True)          # (followed by Tidal's id, but may only search YouTube Music)
assert Y.due() == ["50"] and sorted(Y.due(ytm=True)) == ["50", "y:indieact"], (Y.due(), Y.due(ytm=True))
assert Y.due(ytm=True) and follows.Follows(path2, fetch).due(ytm=True) == []      # (no YouTube Music: Tidal only)
# first checks only note
Y.check_due(gap=0)
assert Y.get("yan")["news"] == [] and Y.get("both")["news"] == [] and Y.due(ytm=True) == []
# new: one on both (Tidal's for those who may browse Tidal), one only on YouTube Music, an old one newly
# added (not news), a guest spot (not theirs)
TIDAL["50"].append(rel("52", "Both Places", day(-3), artist="50"))
YTM["The Band"] += [yrow("MPREb_both", "Both Places", YEAR), yrow("MPREb_yonly", "Only On YouTube", YEAR, "Single"),
                    yrow("MPREb_older", "Dug Up", YEAR - 5), yrow("MPREb_guest", "Guest Spot", YEAR, artist="Somebody")]
YTM["Indie Act"].append(yrow("MPREb_i2", "Second EP", YEAR, "EP", "Indie Act"))
Y.check_one("50", now + 10)
Y.check_ytm("50", now + 10)
Y.check_ytm("y:indieact", now + 10)
both = {x["title"]: x["src"] for x in Y.get("both")["news"]}
assert both == {"Both Places": "tidal", "Only On YouTube": "ytm"}, both
assert {x["title"]: x["src"] for x in Y.get("tom")["news"]} == {"Both Places": "tidal"}          # (Tidal only)
yan = {x["title"]: (x["src"], x["id"]) for x in Y.get("yan")["news"]}
assert yan == {"Both Places": ("ytm", "MPREb_both"), "Only On YouTube": ("ytm", "MPREb_yonly"),
               "Second EP": ("ytm", "MPREb_i2")}, yan
assert [x["type"] for x in Y.get("yan")["news"] if x["title"] == "Only On YouTube"] == ["SINGLE"]
Y.check_ytm("50", now + 20)
assert len(Y.get("both")["news"]) == 2 and len(Y.get("yan")["news"]) == 3       # (once)
print("YouTube Music news ok")

# nothing found the first time (or YouTube Music answered empty): not yet noted, so what's there
# when it's first found isn't news
Y.follow("yan", "y:quiet", "Quiet", True)
Y.check_ytm("y:quiet", now + 10)
YTM["Quiet"] = [yrow("MPREb_q1", "Quiet Album", YEAR, artist="Quiet")]
Y.check_ytm("y:quiet", now + 20)
assert not any(x["artistId"] == "y:quiet" for x in Y.get("yan")["news"])
print("empty first ok")

# YouTube Music first, then Tidal has it: Tidal's in its place, told again as "Now on Tidal" (2026-12-18, the user:
# "I want to know about tidal releases even if it already told me about yt"; Tidal first unless they change it -
# check_follow_services.py has the rest of the rule)
YTM["The Band"].append(yrow("MPREb_late", "Late To Tidal", YEAR))
Y.check_ytm("50", now + 30)
assert [x["src"] for x in Y.get("both")["news"] if x["title"] == "Late To Tidal"] == ["ytm"]
Y.seen("both", "MPREb_late")
Y.told("both", ["MPREb_late"])
TIDAL["50"].append(rel("53", "Late To Tidal", day(-1), artist="50"))
Y.check_one("50", now + 40)
late = [x for x in Y.get("both")["news"] if x["title"] == "Late To Tidal"]
assert len(late) == 1 and late[0]["src"] == "tidal" and late[0]["id"] == "53" and late[0].get("nowOn")     and not late[0]["seen"] and not late[0].get("told") and late[0].get("also") == [{"src": "ytm", "id": "MPREb_late"}], late
assert [x["src"] for x in Y.get("yan")["news"] if x["title"] == "Late To Tidal"] == ["ytm"]     # (can't browse Tidal)
print("Tidal first ok")

# unfollowing a YouTube Music one takes its news; out of reach: stops, tries next time; bad ids refused
Y.follow("yan", "y:indieact", "", False)
assert not any(x["artistId"] == "y:indieact" for x in Y.get("yan")["news"])
Y.follow("yan", "y:offline", "Offline", True)
yasked.clear()
Y.check_due(gap=0)
assert "Offline" in yasked and "y:offline" in Y.due(ytm=True)
for bad in ("y:", "y:a b", "z:abc", "ytm"):
    try:
        Y.follow("yan", bad, "N", True)
        raise AssertionError(bad)
    except ValueError:
        pass
print("YouTube Music checking ok")
print("all ok")
