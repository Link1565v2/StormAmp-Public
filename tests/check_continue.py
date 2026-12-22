r"""Continue where you left off (lastplace.py, and app.py's /api/remote/continue), with stand-ins
only: no Plex, no network, nothing written outside a temporary folder. Run from the folder
holding the patched app.py:  python -I check_continue.py C:\\path\\to\\StormAmp

The owner's case: the iPhone plays at work and is put away; later the Fold, with nothing playing,
is offered the iPhone's place and carries on from that song at that spot. Also: a player's queue
is kept after it's gone and after a restart; the phone's own songs and private details aren't
kept; each person sees only their own; a device isn't offered its own place; a device still
playing is paused when another carries on; an API key can't reach any of it.
"""
import json
import os
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else ".."]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app                      # noqa: E402
import lastplace                # noqa: E402
import remote as remotemod      # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


def song(rk, title="Song", **extra):
    return {"ratingKey": rk, "title": title, "artist": "KISS", "album": "Revenge", "albumKey": "900",
            "duration": 200000, "file": r"L:\Music\secret\path.flac", "plays": 42, "rating": 10, **extra}


TMP = tempfile.mkdtemp(prefix="continue-test-")
PATH = os.path.join(TMP, "lastplace.json")
ME, OTHER = "plex:1", "plex:2"
IPHONE, FOLD = "web-iphone.ab12", "fold-1234"
QUEUE = [song("1", "One"), song("p1", "On the Phone", local=True), song("2", "Unholy"), song("3", "Three")]

# ---------------------------------------------------------------- lastplace.py on its own
P = lastplace.Places(PATH)
t0 = 1_000_000.0
P.heard(ME, {"id": IPHONE, "name": "iPhone", "kind": "web", "queue": {"tracks": QUEUE, "index": 2, "from": "Playlist: Work"},
             "state": {"track": song("2", "Unholy"), "pos": 10, "playing": True}}, now=t0)
P.heard(ME, {"id": IPHONE, "name": "iPhone", "kind": "web",
             "state": {"track": song("2", "Unholy"), "pos": 131.5, "playing": False}}, now=t0 + 120)
got = P.get(ME, IPHONE)
check("the queue is kept, without the phone's own song", [t["title"] for t in got["tracks"]] == ["One", "Unholy", "Three"],
      [t["title"] for t in got["tracks"]])
check("from the song it was on", got["tracks"][got["index"]]["title"] == "Unholy", got["index"])
check("at the spot it was at (a later report than the queue's)", got["at"] == 131.5, got["at"])
check("with where it came from", got["from"] == "Playlist: Work")
check("nothing private is kept", not any(k in got["tracks"][0] for k in ("file", "plays", "rating")), got["tracks"][0])
L = P.listing(ME, but=FOLD, now=t0 + 200)
check("the Fold is offered the iPhone's place", [x["id"] for x in L] == [IPHONE] and L[0]["track"]["title"] == "Unholy", L)
check("a device isn't offered its own", P.listing(ME, but=IPHONE, now=t0 + 200) == [])
check("someone else sees none of it", P.listing(OTHER, now=t0 + 200) == [])
try:
    P.get(OTHER, IPHONE)
    check("nor can take it by its id", False)
except LookupError:
    check("nor can take it by its id", True)
check("a place weeks old isn't offered", P.listing(ME, now=t0 + 30 * 86400) == [])

# a song on the phone playing: not the server's to keep (and the last place stays)
P.heard(ME, {"id": IPHONE, "state": {"track": song("p1", "On the Phone", local=True), "pos": 5, "playing": True}}, now=t0 + 130)
check("a song on the phone playing changes nothing kept", P.get(ME, IPHONE)["track"]["title"] == "Unholy")
# a Chromecast's report: the app that plays it is the place
P.heard(ME, {"id": "cast", "kind": "cast", "state": {"track": song("9", "Cast"), "pos": 1, "playing": True}}, now=t0 + 140)
check("a Chromecast's report isn't a place", "cast" not in [x["id"] for x in P.listing(ME, now=t0 + 150)])

# the Fold, opened later, with its own old queue back paused where it was: still offered the iPhone's
P.heard(ME, {"id": FOLD, "name": "Fold", "kind": "phone", "queue": {"tracks": QUEUE[:1], "index": 0},
             "state": {"track": song("1", "One"), "pos": 40, "playing": True}}, now=t0 - 5000)
P.heard(ME, {"id": FOLD, "state": {"track": song("1", "One"), "pos": 40, "playing": False}}, now=t0 + 300)
check("opening with its own queue paused isn't listening", P.at(ME, FOLD) == t0 - 5000, P.at(ME, FOLD))
P.heard(ME, {"id": "new-1", "state": {"track": song("1", "One"), "pos": 70, "playing": False}}, now=t0 + 300)
check("nor is a first report, paused", P.at(ME, "new-1") == 0 and "new-1" not in [x["id"] for x in P.listing(ME, now=t0 + 310)])
P.heard(ME, {"id": FOLD, "state": {"track": song("1", "One"), "pos": 95, "playing": False}}, now=t0 + 320)
check("but a jump while paused is", P.at(ME, FOLD) == t0 + 320)
P.forget(ME, FOLD); P.forget(ME, "new-1")

# kept on disk, through a restart
P.save()
again = lastplace.Places(PATH)
check("it's there again after a restart", again.get(ME, IPHONE)["at"] == 131.5)
check("its own time is known", again.at(ME, IPHONE) == t0 + 120 and again.at(ME, FOLD) == 0, again.at(ME, FOLD))

# ---------------------------------------------------------------- the server's routes
app.places = lastplace.Places(os.path.join(TMP, "routes.json"))
app.remote = remotemod.Remote()


class Call:
    def __init__(self, uid, command="GET", body=None, scope=None):
        h = app.Handler.__new__(app.Handler)
        h.uid, h.guest, h.command, h.px, h.api_scope = uid, None, command, None, scope
        h._body = lambda: json.loads(json.dumps(body if body is not None else {}))
        h.out = None
        h.client_address = ("192.168.1.50", 0)       # (where a report came from: remote.state's `net`, since 5 Dec)
        h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
        self.h = h

    def run(self, path, q=None):
        try:
            self.h._remote_routes(path, q or {})
            return self.h.out
        except app.ApiError as e:
            return (e.status, str(e))


# (audit 2026-11-27, M23: "newest" and "about where it is now" were 1 s and 10 s of real time, which a busy PC can
# take between two lines: the clock is held still for these checks, and let go after)
_real_time = time.time
_still = _real_time()
time.time = lambda: _still

# the iPhone plays at work (its reports come through remote/state as ever)
Call(ME, "POST", {"id": IPHONE, "name": "iPhone", "kind": "web", "queue": {"tracks": QUEUE, "index": 2},
                  "state": {"track": song("2", "Unholy"), "pos": 60, "playing": True}}).run("/api/remote/state")
st, d = Call(ME).run("/api/remote/continue", {"id": [FOLD]})
check("the Fold asks and is offered the iPhone", st == 200 and [x["id"] for x in d["places"]] == [IPHONE], d)
check("it says the iPhone's still playing", d["places"][0]["playing"] is True and d["places"][0]["live"] is True)
check("and, playing now, it's the newest", d["places"][0]["at"] >= d["now"] - 1, d["places"][0]["at"])
check("and that the Fold has no place of its own yet", d["mine"] == 0, d.get("mine"))

st, place = Call(ME, "POST", {"from": IPHONE, "id": FOLD}).run("/api/remote/continue")
check("carrying on gives the queue, from Unholy", st == 200 and place["tracks"][place["index"]]["title"] == "Unholy", place)
check("from about where it is now", 60 <= place["at"] < 70, place["at"])
time.time = _real_time
cmds = list(app.remote.people[ME][IPHONE]["cmds"])
check("and the iPhone is told to pause", [c["cmd"] for c in cmds] == ["pause"], cmds)

# put away: gone from the players, still a place
Call(ME, "POST", {"id": IPHONE}).run("/api/remote/bye")
st, d = Call(ME).run("/api/remote/continue", {"id": [FOLD]})
check("put away, it's still offered", [x["id"] for x in d["places"]] == [IPHONE] and d["places"][0]["live"] is False, d)
st, place = Call(ME, "POST", {"from": IPHONE, "id": FOLD}).run("/api/remote/continue")
check("and can still be carried on from (nothing to pause)", st == 200 and place["track"]["title"] == "Unholy", st)

# the Fold plays now: the iPhone's isn't newer than the Fold's own any more
Call(ME, "POST", {"id": FOLD, "name": "Fold", "kind": "phone", "queue": {"tracks": QUEUE, "index": 3},
                  "state": {"track": song("3", "Three"), "pos": 5, "playing": True}}).run("/api/remote/state")
Call(ME, "POST", {"id": FOLD, "state": {"track": song("3", "Three"), "pos": 9, "playing": False}}).run("/api/remote/state")
st, d = Call(ME).run("/api/remote/continue", {"id": [FOLD]})
check("the Fold's own time is said, newer than the iPhone's", d["mine"] >= d["places"][0]["at"], d)

check("someone else gets nothing", Call(OTHER).run("/api/remote/continue", {"id": [FOLD]})[1]["places"] == [])
check("and can't take it", Call(OTHER, "POST", {"from": IPHONE, "id": "x"}).run("/api/remote/continue")[0] in (404, 400))
check("an API key can't list them", Call(ME, scope="control").run("/api/remote/continue", {"id": [FOLD]})[0] == 403)
check("nor carry one on", Call(ME, "POST", {"from": IPHONE}, scope="play").run("/api/remote/continue")[0] == 403)
n = len(app.places.listing(ME, now=time.time()))
Call(ME, "POST", {"id": "ha-key", "name": "Home Assistant", "kind": "web",
                  "state": {"track": song("5"), "pos": 3, "playing": True}}, scope="control").run("/api/remote/state")
check("an API key's report isn't kept as a place", len(app.places.listing(ME, now=time.time())) == n)

st, _ = Call(ME, "POST", {"from": IPHONE}).run("/api/remote/continue/forget")
check("forgetting one", st == 200 and IPHONE not in [x["id"] for x in app.places.listing(ME, now=time.time())])

app.places.drop_person(ME)
check("losing access drops them all", app.places.listing(ME, now=time.time()) == [])

print("continue ok" if not fails else f"FAILED: {fails}")
sys.exit(1 if fails else 0)
