r"""Recent queues (queues.py, and app.py's /api/queues routes), with stand-ins only: no Plex, no
network, nothing written outside a temporary folder. Run from the folder holding the patched
app.py and queues.py:  python -I check_queues.py C:\\path\\to\\StormAmp

What it checks: a queue is kept just before it's lost and can be got back; only the last ten per
person; each person sees only their own; songs on a phone are left out of the server's copy and
the song that was playing still comes back; nothing private is kept; a long queue is cut down
around the song that was playing; the same queue kept twice in a row counts once; forgetting one
or all; and a party's queue kept when the party ends. Last, that a touch in the play queue
panel isn't taken for a swipe on the player bar (what stopped Recent Queues opening on a phone).
"""
import json
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else ".."]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app                      # noqa: E402
import queues as queuesmod      # noqa: E402
import party as partymod        # noqa: E402
import remote as remotemod      # noqa: E402
from auth import OWNER          # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


def song(rk, title="Song", artist="A", **extra):
    return {"ratingKey": rk, "title": title, "artist": artist, "album": "Album", "albumKey": "900",
            "duration": 200000, "file": r"L:\Music\secret\path.flac", "plays": 42, "rating": 10,
            "lastPlayed": 1, **extra}


TMP = tempfile.mkdtemp(prefix="queues-test-")
PATH = os.path.join(TMP, "queues.json")
Q = queuesmod.Queues(PATH)
ALICE, BOB = "plex:1", "plex:2"

# ---------------------------------------------------------------- queues.py on its own
head = Q.keep(ALICE, {"tracks": [song("1", "One"), song("2", "Two"), song("3", "Three")], "index": 1,
                      "from": "Playlist: Friday", "why": "cleared", "device": "Chrome on Windows"})
check("a queue is kept, and says what it was", head["count"] == 3 and head["from"] == "Playlist: Friday"
      and head["title"] == "Two" and head["why"] == "cleared", head)
check("the list shows why in words", head["whyText"] == "Cleared up next", head["whyText"])
got = Q.get(ALICE, head["id"])
check("it comes back whole, from the same song", [t["ratingKey"] for t in got["tracks"]] == ["1", "2", "3"]
      and got["index"] == 1, got["index"])
check("nothing private is kept with it",
      not any(k in got["tracks"][0] for k in ("file", "plays", "rating", "lastPlayed")), got["tracks"][0])
check("what's needed to play it is", set(got["tracks"][0]) >= {"ratingKey", "title", "artist", "album", "albumKey", "duration"},
      got["tracks"][0])
check("it's written to disk", json.load(open(PATH))[ALICE][0]["id"] == head["id"])

# each person's own
Q.keep(BOB, {"tracks": [song("9", "Bob's")], "index": 0})
check("each person sees only their own", [h["title"] for h in Q.listing(ALICE)] == ["Two"]
      and [h["title"] for h in Q.listing(BOB)] == ["Bob's"], Q.listing(ALICE))
try:
    Q.get(BOB, head["id"])
    check("and can't reach another's by its id", False)
except LookupError:
    check("and can't reach another's by its id", True)

# the last ten
for n in range(12):
    Q.keep(ALICE, {"tracks": [song(str(100 + n), f"Queue {n}")], "index": 0})
mine = Q.listing(ALICE)
check("only the last ten are kept, newest first", len(mine) == queuesmod.MAX_KEPT
      and [h["title"] for h in mine[:2]] == ["Queue 11", "Queue 10"], [h["title"] for h in mine])
check("the oldest is gone", "Two" not in [h["title"] for h in mine])

# songs on the phone
Q2 = queuesmod.Queues(os.path.join(TMP, "q2.json"))
h = Q2.keep(ALICE, {"tracks": [song("1", "Library"), song("p1", "On the Phone", local=True),
                               song("2", "Playing Now"), song("p2", "Also the Phone", local=True),
                               song("3", "After")], "index": 2})
got = Q2.get(ALICE, h["id"])
check("songs on the phone are left out of the server's copy",
      [t["title"] for t in got["tracks"]] == ["Library", "Playing Now", "After"], [t["title"] for t in got["tracks"]])
check("and the song that was playing is still the one it comes back to",
      got["tracks"][got["index"]]["title"] == "Playing Now", got["index"])
check("how many were left out is kept", h["left"] == 2, h)
try:
    Q2.keep(ALICE, {"tracks": [song("p1", "Phone", local=True)], "index": 0})
    check("a queue of only phone songs isn't kept here", False)
except ValueError:
    check("a queue of only phone songs isn't kept here", True)
try:
    Q2.keep(ALICE, {"tracks": "not a list"})
    check("something that isn't a queue is refused", False)
except ValueError:
    check("something that isn't a queue is refused", True)

# a long queue
Q3 = queuesmod.Queues(os.path.join(TMP, "q3.json"))
long_q = [song(str(n), f"Song {n}") for n in range(2000)]
h = Q3.keep(ALICE, {"tracks": long_q, "index": 900})
got = Q3.get(ALICE, h["id"])
check("a long queue is cut down to the part around the song that was playing",
      len(got["tracks"]) == queuesmod.MAX_TRACKS and got["tracks"][got["index"]]["title"] == "Song 900",
      (len(got["tracks"]), got["index"]))
check("with some of what came before it", got["index"] == 50, got["index"])
h = Q3.keep(ALICE, {"tracks": long_q, "index": 5})
got = Q3.get(ALICE, h["id"])
check("near the start, it keeps what there is", got["index"] == 5 and got["tracks"][5]["title"] == "Song 5", got["index"])
h = Q3.keep(ALICE, {"tracks": [song("1")], "index": 99})
check("an index past the end is brought back inside", Q3.get(ALICE, h["id"])["index"] == 0)

# kept twice in a row (the page and the phone's player both telling us)
Q4 = queuesmod.Queues(os.path.join(TMP, "q4.json"))
same = [song("1", "One"), song("2", "Two")]
Q4.keep(ALICE, {"tracks": same, "index": 0, "device": "Chrome"})
Q4.keep(ALICE, {"tracks": same, "index": 0, "device": "Pixel"})
check("the same queue kept twice in a row counts once", len(Q4.listing(ALICE)) == 1, Q4.listing(ALICE))
check("... and the later one is the one kept", Q4.listing(ALICE)[0]["device"] == "Pixel")
Q4.keep(ALICE, {"tracks": same, "index": 1})
check("but a different spot in it is its own", len(Q4.listing(ALICE)) == 2)

# forgetting
one = Q4.listing(ALICE)[0]["id"]
Q4.forget(ALICE, one)
check("one can be forgotten", all(h["id"] != one for h in Q4.listing(ALICE)))
try:
    Q4.forget(ALICE, "qnope")
    check("forgetting one that isn't there says so", False)
except LookupError:
    check("forgetting one that isn't there says so", True)
Q4.forget(ALICE)
check("or all of them", Q4.listing(ALICE) == [])
Q4.keep(BOB, {"tracks": [song("1")], "index": 0})
Q4.drop_person(BOB)
check("a person who loses access loses theirs", Q4.listing(BOB) == [])

# it survives a restart
again = queuesmod.Queues(PATH)
check("they're there again after a restart", len(again.listing(ALICE)) == queuesmod.MAX_KEPT)

# ---------------------------------------------------------------- the server's routes
app.queues = queuesmod.Queues(os.path.join(TMP, "routes.json"))
app.parties = partymod.Parties()
app.remote = remotemod.Remote()
app.plex_for = lambda uid, force=False: None
app.user_info = lambda uid: {"id": uid, "name": {OWNER: "Sam", ALICE: "Alice"}.get(uid, "?"), "owner": uid == OWNER}


class Call:
    def __init__(self, uid, command="GET", body=None):
        h = app.Handler.__new__(app.Handler)
        h.uid, h.guest, h.command, h.px, h.api_scope = uid, None, command, None, None
        h._body = lambda: json.loads(json.dumps(body if body is not None else {}))
        h.out = None
        h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
        self.h = h

    def run(self, method, *args):
        try:
            getattr(self.h, method)(*args)
            return self.h.out
        except app.ApiError as e:
            return (e.status, str(e))


class M:
    def __init__(self, *g):
        self.g = g

    def group(self, i):
        return self.g[i - 1]


st, d = Call(ALICE, "POST", {"tracks": [song("1", "One"), song("2", "Two")], "index": 0,
                             "why": "stopped", "device": "Pixel"}).run("_api_queues_keep", "", {}, None)
check("a player keeps its queue through the API", st == 200 and d["count"] == 2 and d["why"] == "stopped", d)
QID = d["id"]
st, d = Call(ALICE).run("_api_queues_list", "", {}, None)
check("and sees it in their list", st == 200 and [x["id"] for x in d["queues"]] == [QID], d)
st, d = Call(OWNER).run("_api_queues_list", "", {}, None)
check("someone else's list is their own", st == 200 and d["queues"] == [], d)
st, d = Call(ALICE).run("_api_queues_one", "", {}, M(QID))
check("and gets it back whole", st == 200 and [t["title"] for t in d["tracks"]] == ["One", "Two"], d)
st, d = Call(OWNER).run("_api_queues_one", "", {}, M(QID))
check("but not someone else's", st == 404, d)
st, d = Call(ALICE, "POST", {"tracks": []}).run("_api_queues_keep", "", {}, None)
check("an empty queue is refused", st == 400, d)
st, d = Call(ALICE, "POST", {"id": "qnope"}).run("_api_queues_forget", "", {}, None)
check("forgetting one that isn't there: 404", st == 404, d)
st, d = Call(ALICE, "POST", {"id": QID}).run("_api_queues_forget", "", {}, None)
check("forgetting one through the API", st == 200 and Call(ALICE).run("_api_queues_list", "", {}, None)[1]["queues"] == [], d)

# ---------------------------------------------------------------- a party's queue, when it ends
app.remote.state(OWNER, {"id": "web1", "name": "Living Room", "kind": "web",
                         "queue": {"tracks": [song("1", "One"), song("2", "Two")], "index": 0, "from": "Party"},
                         "state": {"track": {"ratingKey": "1"}, "playing": True}})
party = app.parties.start(OWNER, "Sam", "web1", "Living Room", "Friday", "server")
h = Call(OWNER, "POST", {"code": party["code"]})
h.h._party_kept(party["code"])
st, d = Call(OWNER).run("_api_queues_list", "", {}, None)
check("a party ending keeps its queue for the host", st == 200 and len(d["queues"]) == 1
      and d["queues"][0]["why"] == "party" and d["queues"][0]["from"] == "Friday", d)
check("and the list says what it was", d["queues"][0]["whyText"] == "A party ended", d["queues"][0])
st, d2 = Call(ALICE).run("_api_queues_list", "", {}, None)
check("nobody else gets it", st == 200 and d2["queues"] == [], d2)
app.parties.end(party["code"], OWNER)
h2 = Call(ALICE, "POST", {"code": "NOPE12"})
h2.h._party_kept("NOPE12")
check("a party that's gone doesn't stop anything", True)

# ---------------------------------------------------------------- the panel's own taps (front end)
# The play queue panel sits inside the player bar in the page, and the bar listens for a swipe up
# (it opens Now Playing). Unless the panel is left out of that, a tap in it that moves a little is
# taken for a swipe, and the panel's own buttons — Recent Queues, Clear Up Next — do nothing on a
# phone. Checked here so it can't come back (2026-11-17).
js = open(os.path.join(sys.argv[1] if len(sys.argv) > 1 else "..", "static", "player.js"), encoding="utf-8").read()
swipe = [ln for ln in js.splitlines() if "ev.touches.length !== 1" in ln and "closest(" in ln]
check("a touch in the play queue panel isn't a swipe on the player bar",
      len(swipe) == 1 and "#queue" in swipe[0], swipe)

print(f"\n{'all queue checks passed' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
