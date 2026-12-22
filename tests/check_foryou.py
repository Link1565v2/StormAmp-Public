"""foryou.py (radio, mixes, year in review) against a made-up library and play history: no Plex.
    python -I check_foryou.py C:\\path\\to\\StormAmp
"""
import os
import sys
import tempfile
import time
from datetime import date, datetime

sys.path.insert(0, sys.argv[1])
import foryou  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


# a library: 12 artists, 10 songs each. Rock: A B C D (alike), Pop: P Q R (alike), Jazz: J K (alike), X Y Z on their own
ARTISTS = {a: {"key": a, "title": f"Artist {a}", "thumb": f"/t/{a}"} for a in "ABCDPQRJKXYZ"}
TRACKS, ALBUMS = {}, {}
for a in ARTISTS:
    ALBUMS["al" + a] = {"key": "al" + a, "title": f"Album {a}", "artist": f"Artist {a}", "thumb": f"/al/{a}"}
    for i in range(10):
        rk = f"{a}{i}"
        TRACKS[rk] = {"ratingKey": rk, "title": f"Song {a}{i}", "artist": f"Artist {a}", "artistKey": a,
                      "albumKey": "al" + a, "duration": 200000}
# a compilation: its songs are by Artist A, and by a band not in the library otherwise
ARTISTS["VA"] = {"key": "VA", "title": "Various Artists", "thumb": None}
ALBUMS["alVA"] = {"key": "alVA", "title": "Hits", "artist": "Various Artists", "thumb": None}
for i, who in enumerate(["Artist A", "Artist A", "Lone Band", "Lone Band", "Lone Band"]):
    TRACKS[f"VA{i}"] = {"ratingKey": f"VA{i}", "title": f"Hit {i}", "artist": who, "artistKey": "VA", "albumKey": "alVA", "duration": 200000}
SIMILAR = {"A": ["B", "C", "D"], "B": ["A", "C"], "C": ["A", "D"], "D": ["C"], "P": ["Q", "R"], "Q": ["P"], "R": ["P"],
           "J": ["K"], "K": ["J"]}
NOW = datetime(2026, 11, 10, 20, 0).timestamp()
DAY = 86400

# plays: me ("5") listens to rock a lot and pop some, recently; jazz two years ago a lot; a friend ("9") plays rock then Z
plays = []
t0 = NOW - 300 * DAY
for d in range(300):
    base = t0 + d * DAY
    for k in range(6):                                   # rock, in sittings
        plays.append({"ratingKey": f"{'ABC'[k % 3]}{(d + k) % 6}", "accountId": "5", "at": base + k * 240, "duration": 200000})
    if d % 3 == 0:
        for k in range(3):
            plays.append({"ratingKey": f"P{(d + k) % 5}", "accountId": "5", "at": base + 5 * 3600 + k * 240, "duration": 200000})
for d in range(60):                                      # jazz (J and K), 2 years ago (into early 2025): 3 plays a song
    plays.append({"ratingKey": f"{'JK'[d % 2]}{d % 10}", "accountId": "5", "at": NOW - 700 * DAY + d * DAY, "duration": 200000})
for d in range(30):                                      # the friend: A then Z in the same sittings
    plays.append({"ratingKey": f"A{d % 3}", "accountId": "9", "at": NOW - 50 * DAY + d * DAY, "duration": 200000})
    plays.append({"ratingKey": f"Z{d % 3}", "accountId": "9", "at": NOW - 50 * DAY + d * DAY + 200, "duration": 200000})
for d in range(3):                                       # on repeat this month: B9 lots
    for k in range(4):
        plays.append({"ratingKey": "B9", "accountId": "5", "at": NOW - (d + 1) * DAY + 7 * 3600 + k * 300, "duration": 200000})
plays.append({"ratingKey": "GONE", "accountId": "5", "at": NOW - 10 * DAY, "duration": 100000})   # a song since deleted
plays.sort(key=lambda p: -p["at"])
asked = []


def history(since, after):
    asked.append(after)
    return [p for p in plays if p["at"] >= since and (after is None or p["at"] > after)]


tmp = tempfile.mkdtemp(prefix="foryou-")
P = foryou.Plays(os.path.join(tmp, "plays.json"), history)
check("no plays file yet: not ready", not P.ready())
P.refresh()
check("first time: all of them read", len(P.rows) == len(plays) and asked == [None])
check("kept oldest first", P.rows[0][0] <= P.rows[-1][0])
P.refresh()
check("asked again soon: Plex not asked", len(asked) == 1)
plays.insert(0, {"ratingKey": "C1", "accountId": "5", "at": NOW - 60, "duration": 200000})
P.at = 0
P.refresh()
check("later: only what's newer asked for, and added", asked[-1] == P.rows[-2][0] and P.rows[-1][1] == "C1" and len(P.rows) == len(plays))
P2 = foryou.Plays(os.path.join(tmp, "plays.json"), history)
check("kept in its file", P2.ready() and len(P2.rows) == len(plays))

sim_asked = []


def similar(a):
    sim_asked.append(a)
    if a == "BOOM":
        raise OSError("Plex away")
    return SIMILAR.get(a, [])


S = foryou.Similar(os.path.join(tmp, "similar.json"), similar)
check("similar artists", S.get("A") == ["B", "C", "D"])
S.get("A")
check("...kept (Plex asked once)", sim_asked.count("A") == 1)
check("Plex away: none, no error", S.get("BOOM") == [])

F = foryou.ForYou(lambda: {"tracks": TRACKS, "artists": ARTISTS, "albums": ALBUMS}, P, S, now=lambda: NOW)
ME = {"5"}
art = lambda rk: F._artist_of(F._index(), rk)  # noqa: E731  (a compilation's songs: their own artist)

# radio
r = F.radio(seeds=["A1"], accounts=ME, n=20, seed=1)
arts = [art(rk) for rk in r]
check("radio: 20 songs", len(r) == 20, len(r))
check("radio from a rock song: rock (A and the ones like it, or played with it)", set(arts) <= set("ABCDZ"), set(arts))
check("...not the seed song", "A1" not in r)
check("...no artist twice in a row", all(a != b for a, b in zip(arts, arts[1:])), arts)
check("...some of the seed artist, not too many", 1 <= arts.count("A") <= 5, arts.count("A"))
r2 = F.radio(seeds=["A1"], exclude=r, accounts=ME, n=20, seed=2)
check("radio again with the first lot left out: none of them again", not set(r) & set(r2), set(r) & set(r2))
recent = {p["ratingKey"] for p in plays if p["accountId"] == "5" and p["at"] >= NOW - 4 * 3600}
check("radio leaves out what I played in the last hours", not (set(F.radio(seeds=["C3"], accounts=ME, n=30, seed=3)) & recent), recent)
check("radio from an artist", {art(rk) for rk in F.radio(artists=["J"], accounts=ME, n=10, seed=4)} <= {"J", "K"})
check("radio from a song not in the library: nothing", F.radio(seeds=["nope"], accounts=ME) == [])
check("a compilation's song counts as its own artist's", F._artist_of(F._index(), "VA0") == "A" and F._artist_of(F._index(), "VA2") == "~lone band")
rv = F.radio(seeds=["VA2"], accounts=ME, n=10, seed=6)
check("radio from a compilation song: its own band's and its compilation's (rock), not every compilation's", rv and "~lone band" in {art(rk) for rk in rv} and {art(rk) for rk in rv} <= {"~lone band", "A", "B", "C", "D"}, rv)
rv2 = F.radio(seeds=["VA2"], accounts=ME, n=20, seed=8)
check("...asked for more than the band has: the others on its compilation (A) and theirs", {art(rk) for rk in rv2} >= {"~lone band", "A"}, {art(rk) for rk in rv2})
check("Various Artists isn't an artist to play from", F.radio(artists=["VA"], accounts=ME) == [])
r30 = F.radio(seeds=["A1"], accounts=ME, n=12, seed=7)
a30 = [F._artist_of(F._index(), rk) for rk in r30]
check("radio: the seed artist a few of them, never within two songs of itself", a30.count("A") <= 3 and
      all(a30[k] != a30[k + 1] and (a30[k] != "A" or "A" not in a30[k + 1:k + 3]) for k in range(len(a30) - 1)), a30)
check("radio from an artist with no likes: still songs (their own)", len(F.radio(artists=["Y"], accounts=ME, n=5, seed=5)) >= 2)

# mixes
m = F.mixes("plex:5", ME, today=date(2026, 11, 10))
ids = [x["id"] for x in m["mixes"]]
check("mixes from my own plays", m["basis"] == "you")
check("a Daily Mix, On Repeat, Discover, Rediscover", "daily1" in ids and "repeat" in ids and "discover" in ids and "rediscover" in ids, ids)
d1 = next(x for x in m["mixes"] if x["id"] == "daily1")
check("Daily Mix 1: my top artist's group (rock)", {art(rk) for rk in d1["tracks"]} <= set("ABCD"), d1["subtitle"])
check("...named after its artists", d1["subtitle"].startswith("Artist "), d1["subtitle"])
check("...no song twice", len(d1["tracks"]) == len(set(d1["tracks"])))
d2 = [x for x in m["mixes"] if x["id"].startswith("daily") and x is not d1]
check("another Daily Mix: pop (not rock again)", d2 and {art(rk) for rk in d2[0]["tracks"]} <= set("PQR"), [x["subtitle"] for x in d2])
rep = next(x for x in m["mixes"] if x["id"] == "repeat")
check("On Repeat: B9 first", rep["tracks"][0] == "B9", rep["tracks"][:3])
disc = next(x for x in m["mixes"] if x["id"] == "discover")
check("Discover: only artists I've never played", {art(rk) for rk in disc["tracks"]} <= {"D", "Q", "R", "Z"},
      {art(rk) for rk in disc["tracks"]})
red = next(x for x in m["mixes"] if x["id"] == "rediscover")
check("Rediscover: the jazz from long ago", {art(rk) for rk in red["tracks"]} == {"J", "K"})
check("the same all day", F.mixes("plex:5", ME, today=date(2026, 11, 10)) is m)
m2 = F.mixes("plex:5", ME, today=date(2026, 11, 11))
check("a new day: made again (Daily Mixes shuffled differently)", m2 is not m and next(x for x in m2["mixes"] if x["id"] == "daily1")["tracks"] != d1["tracks"])
new = F.mixes("plex:77", {"77"}, today=date(2026, 11, 10))
check("someone with no plays: mixes from everyone's", new["basis"] == "everyone" and new["mixes"], [x["id"] for x in new["mixes"]])
check("...but no Rediscover or On Repeat of their own", not {"rediscover", "repeat"} & {x["id"] for x in new["mixes"]})

# year in review
check("years I have plays in", F.years(ME) == [2026, 2025, 2024], F.years(ME))
y = F.year(ME, 2026)
mine26 = [p for p in plays if p["accountId"] == "5" and datetime.fromtimestamp(p["at"]).year == 2026]
check("this year: so far", y["soFar"] and y["plays"] == len(mine26), (y["plays"], len(mine26)))
check("minutes (deleted song counted by Plex's length)", y["minutes"] == round((sum(200000 for p in mine26 if p["ratingKey"] != "GONE") + 100000) / 60000), y["minutes"])
check("top artist: rock", y["topArtists"][0]["key"] in "ABC" and y["topArtists"][0]["title"].startswith("Artist"))
check("top songs: the everyday rock first, B9 in there, with play counts", y["topSongs"][0][0] in "ABC" and "B9" in y["topSongs"]
      and y["songPlays"]["B9"] == 12, (y["topSongs"][:5], y["songPlays"].get("B9")))
check("by month: 12, adding up", len(y["months"]) == 12 and sum(y["months"]) == len(mine26))
check("busiest day", y["busiest"] and y["busiest"]["plays"] >= 6)
check("first song of the year", y["first"] and datetime.fromtimestamp(y["first"]["at"]).year == 2026)
check("top album", y["topAlbum"] and y["topAlbum"]["title"].startswith("Album"))
y24 = F.year(ME, 2024)
check("2024: not so far; jazz new to me then", not y24["soFar"] and y24["newArtists"] >= 1, y24["newArtists"])
check("a year with nothing: zeros, no error", F.year(ME, 2019)["plays"] == 0)
check("the friend's year is theirs", F.year({"9"}, 2026)["plays"] == 60)
print(f"\n{fails} failed" if fails else "\nall passed")
sys.exit(1 if fails else 0)
