r"""A Tidarr download that fails isn't counted as done (audit 2026-11-30, 7), with stand-ins only: no Tidarr, no
Tidal, no Plex, nothing written outside a temporary folder.

Before: a song was kept as downloaded (app.TidarrGot) the moment it was asked for. Tidarr's list is cleared now and
then, and after that one that had failed was left out as a repeat for 60 days; a song added to a playlist from
Tidal (tidalwait.py) then waited for good, with nothing said. And two requests at once could both queue a song.

Now: how Tidarr says each one went is kept whenever its queue is read (TidarrGot.saw); a failed one is asked for
again; a waiting song shows the failure, and is asked for again a few times at most (tidalwait.downloads); one
request to Tidarr at a time. What check_dlonce holds stays: one never seen to fail is still a repeat.

    python tests\run_all.py tidarrfail
"""
import os
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
import tidalwait  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


class FakeTidarr:
    slow = 0

    def __init__(self):
        self.q, self.asked, self.removed, self.reads = {}, [], [], 0

    def queue(self, timeout=None):
        self.reads += 1
        out = {k: dict(v) for k, v in self.q.items()}
        time.sleep(self.slow)       # (the answer on its way back: another request can come in meanwhile)
        return out

    def download(self, kind, tid):
        self.asked.append((kind, tid))
        self.q[tid] = {"state": "queued"}

    def req(self, method, path, body=None):
        self.removed.append(body["id"])
        self.q.pop(body["id"], None)


T = FakeTidarr()
TMP = tempfile.mkdtemp(prefix="tidarrfail-test-")
GOT = os.path.join(TMP, "tidarr-got.json")
app.tidarr_client = lambda: T
app.tidarr_cfg = lambda: {"url": "http://stand-in.invalid", "key": "stand-in"}
app._album_songs = lambda aid: None
app.tidarr_got = app.TidarrGot(GOT)
app._atmos_refused = lambda want, uid: set()     # (Dolby Atmos permission: check_dlonce.py)


def dl(tid, force=False):
    return app.tidarr_download([{"kind": "track", "id": tid}], force=force, by="plex:2")


# ---------------------------------------------------------------- what's kept of how a download went
dl("801")
T.q["801"]["state"] = "error"
app.tidarr_got.saw(T.queue())           # (the queue read while it's listed as failed: Activity does, every few seconds)
T.q.clear()                             # (Tidarr's list cleared: only StormAmp remembers)
check("a failed one is kept as failed", (app.tidarr_got.of("801") or {}).get("failed") is True, app.tidarr_got.of("801"))
check("...through a restart", app.TidarrGot(GOT).had("track", "801", None, {}) is None)
r = dl("801")
check("failed, then gone from Tidarr's list: downloaded again, not left out as a repeat",
      r["queued"] == 1 and not r["repeats"] and T.asked.count(("track", "801")) == 2, r)
check("...and asked afresh, it isn't kept as failed any more", not (app.tidarr_got.of("801") or {}).get("failed"))

dl("802")
T.q["802"]["state"] = "finished"
app.tidarr_got.saw(T.queue())
T.q.clear()
r = dl("802")
check("finished, then gone from the list: a repeat, as before", r["queued"] == 0 and [x["id"] for x in r["repeats"]] == ["802"], r)
check("...kept as done", (app.tidarr_got.of("802") or {}).get("done") is True)

dl("803")
T.q.clear()
r = dl("803")
check("never seen either way (the list cleared first): a repeat, as before", r["queued"] == 0 and len(r["repeats"]) == 1, r)

dl("804")
T.q["804"]["state"] = "error"
app.tidarr_got.saw(T.queue())
T.q["804"]["state"] = "downloading"     # (tried again in Tidarr itself)
app.tidarr_got.saw(T.queue())
check("failed, then going again in Tidarr: not kept as failed", not (app.tidarr_got.of("804") or {}).get("failed"))

# an album's songs: failed with their album
app._album_songs = lambda aid: ["811", "812"]
app.tidarr_download([{"kind": "album", "id": "810"}], by="plex:2")
T.q["810"]["state"] = "error"
app.tidarr_got.saw(T.queue())
T.q.clear()
r = dl("811")
check("a song of an album that failed: downloaded, not left out", r["queued"] == 1 and not r["repeats"], r)
app._album_songs = lambda aid: None

def asks_of(tid):
    return T.asked.count(("track", tid))


# ---------------------------------------------------------------- two requests at once
T.slow = 0.3
out = []
ts = [threading.Thread(target=lambda: out.append(dl("900"))) for _ in range(2)]
for t in ts:
    t.start()
for t in ts:
    t.join(20)
T.slow = 0
check("two requests at once for one song: queued once", T.asked.count(("track", "900")) == 1
      # (the other is told it's being asked for this moment, or, a moment later, that it was downloaded before)
      and sorted((r["queued"], r["already"] + len(r["repeats"])) for r in out) == [(0, 1), (1, 0)], (T.asked, out))

# The lock is only for deciding and putting down what's about to be asked for: Tidarr itself is asked outside it,
# so a slow Tidarr doesn't make every other request, and the minute check, wait for the one before (it was held across
# both queue reads and every download: the review of the first try, 30 Nov)
T.slow = 0.6
th = threading.Thread(target=lambda: dl("901"))
th.start()
time.sleep(0.2)                         # (it's waiting on Tidarr's queue now)
free = app._tidarr_asking.acquire(timeout=0.05)
if free:
    app._tidarr_asking.release()
th.join(20)
check("while one request waits on Tidarr, the lock is free", free and asks_of("901") == 1)
T.slow = 0.3
t0 = time.time()
ts = [threading.Thread(target=lambda i=i: dl(str(910 + i))) for i in range(5)]
for t in ts:
    t.start()
for t in ts:
    t.join(20)
took = time.time() - t0
T.slow = 0
check("five requests for five songs with a slow Tidarr: side by side, not one after another (3 s that way)",
      took < 1.8 and all(asks_of(str(910 + i)) == 1 for i in range(5)), round(took, 2))


def _boom(kind, tid):
    raise app.tidarr.TidarrError("Tidarr said no")


T.download = _boom
try:
    dl("920")
    check("a request Tidarr refuses is an error", False)
except app.ApiError as e:
    check("a request Tidarr refuses is an error", e.status == 502, e.status)
del T.download
check("...and its song isn't left put down as being asked for", not app._tidarr_asked, app._tidarr_asked)
r = dl("920")
check("...so the next request for it goes through", r["queued"] == 1 and asks_of("920") == 1, r)

# ---------------------------------------------------------------- a Tidal song waiting for a playlist
W = app.tidal_waiting = tidalwait.TidalWait(os.path.join(TMP, "tidal-waiting.json"))
have = set()                            # (the Tidal ids the "library" has)
app.library = lambda: None
app.tidal_in_library = lambda lib, t: ("7" + str(t.get("tid") or t.get("id"))) if str(t.get("tid") or t.get("id")) in have else None
app.may = lambda uid, what: True
app._wait_playlist = lambda uid, px, pid: ({"title": "Playlist", "smart": False}, uid)
app._tidal_ask = lambda what, fn, ids: [{"ratingKey": i, "title": "Song " + i, "artist": "Band", "album": "Album",
                                         "duration": 200000} for i in ids]


class NoPlex:
    def playlist_items(self, pid):
        return []


def add(tid):
    return app.tidal_wait_add("plex:2", NoPlex(), "55", {"id": tid})


def item(tid):
    return next(x for x in W.for_playlist("55") if x["tid"] == tid)


def shown(tid):
    return next(x for x in app.waiting_public(W.for_playlist("55")) if x["tid"] == tid)["error"]


def asks(tid):
    return T.asked.count(("track", tid))


NOW = time.time()
MOST = app.TidarrGot.ASKS
# "Downloaded" long ago by its record, nothing known of how it went, Tidarr's list cleared, and the library hasn't
# got it. It is NOT downloaded again by being added to a playlist: Tidarr may well have it, under a name the library's
# song isn't matched by, and a second copy is the owner's disk and a doubled song. (The first try forced it, each time
# it was added, and again every six hours while it waited: its review, 30 Nov.)
dl("2001")
app.tidarr_got._d["2001"]["at"] -= tidalwait.AGAIN + 60
T.q.clear()
r = add("2001")
check("added to a playlist, 'downloaded' long ago yet not in the library: waits, NOT downloaded again",
      asks("2001") == 1 and len(r["download"]["repeats"]) == 1 and bool(r.get("waiting")), (asks("2001"), r))
W.downloads(NOW + 60)
check("...it says plainly that the download hasn't arrived, and how to ask for it again",
      "hasn't arrived" in (shown("2001") or "") and "Download Again" in (shown("2001") or ""), shown("2001"))
for k in range(20):
    T.q.clear()
    W.downloads(NOW + (k + 1) * tidalwait.AGAIN)
check("...and however long it waits, it's never asked for again by itself", asks("2001") == 1, asks("2001"))
for k in range(3):
    W.remove(item("2001")["id"], "55")
    add("2001")
check("...nor by being removed and added again, any number of times", asks("2001") == 1, asks("2001"))
r = dl("2001", force=True)
check("...a person asking again on purpose (Download Again) does ask", asks("2001") == 2 and (app.tidarr_got.of("2001") or {}).get("asks") == 2,
      (asks("2001"), app.tidarr_got.of("2001")))
T.q["2001"]["state"] = "finished"
W.downloads(NOW + 30 * tidalwait.AGAIN)
T.q.clear()
W.downloads(NOW + 40 * tidalwait.AGAIN)
check("...and once Tidarr says it finished, nothing more is said or asked", asks("2001") == 2 and shown("2001") is None, shown("2001"))

# a song waiting since before any of this was kept (its record has no "done", no "asks"; older StormAmp never wrote
# them): the first look after the update forces nothing
W.state["items"].append({"id": "old1", "uid": "plex:2", "pid": "55", "tid": "4001", "title": "Old", "artist": "Band", "album": "Album",
                         "duration": 1, "after": None, "index": 0, "at": NOW - 2 * 86400, "error": None})
app.tidarr_got._d["4001"] = {"from": "4001", "kind": "track", "at": int(NOW - 2 * 86400), "by": "plex:2"}
W.downloads(NOW + 1)
W.downloads(NOW + tidalwait.AGAIN + 5)
check("one waiting since before the update, its download's outcome never kept: nothing forced, and it says so",
      asks("4001") == 0 and "hasn't arrived" in (shown("4001") or ""), (asks("4001"), shown("4001")))

# asked for a few minutes ago: not twice in a row, and nothing said yet
dl("2002")
T.q.clear()
n = len(T.asked)
r = add("2002")
check("one asked for minutes ago isn't asked for twice", T.asked[n:] == [] and len(r["download"]["repeats"]) == 1, (T.asked[n:], r))
W.downloads(NOW + 60)
check("...gone from Tidarr's list, a minute on: left be, nothing said yet", asks("2002") == 1 and shown("2002") is None, shown("2002"))

# Tidarr says it failed: shown on the waiting song, and asked for again after RETRY - the only thing ever asked for
# again by itself, MOST times in all
n = len(T.asked)
add("2003")
check("a new one: asked of Tidarr once", T.asked[n:] == [("track", "2003")])
T.q["2003"]["state"] = "error"
W.downloads(NOW + 30)
check("Tidarr's download failed: said on the waiting song", (shown("2003") or "").startswith("Couldn't download it: Tidarr"), shown("2003"))
check("...not asked for again at once", asks("2003") == 1)
W.downloads(NOW + tidalwait.RETRY + 60)
check("...asked for again after RETRY (the failed one cleared from Tidarr's list first)",
      asks("2003") == 2 and "2003" in T.removed, (T.asked[n:], T.removed))
W.downloads(NOW + tidalwait.RETRY + 120)
check("...going again: nothing said any more", shown("2003") is None, shown("2003"))
T.q["2003"]["state"] = "error"
W.downloads(NOW + tidalwait.RETRY + 180)
T.q.clear()                             # (failed again, and the list cleared: still known to have failed)
W.downloads(NOW + 2 * tidalwait.RETRY + 300)
check("failed again and gone from the list: still known as failed, asked for a third time", asks("2003") == 3, T.asked[n:])
for k in range(30):
    T.q["2003"] = {"state": "error"}
    W.downloads(NOW + (k + 3) * tidalwait.RETRY)
check(f"...{MOST} times at most, and then it says so", asks("2003") == MOST and f"failed {MOST} times" in (shown("2003") or ""),
      (asks("2003"), shown("2003")))
# that count is kept with the download, in its file: across a restart, and whichever way it's asked for
app.tidarr_got = app.TidarrGot(GOT)
check("the count is kept across a restart", (app.tidarr_got.of("2003") or {}).get("asks") == MOST, app.tidarr_got.of("2003"))
for k in range(5):
    W.downloads(NOW + (k + 40) * tidalwait.RETRY)
check("...so nothing more is asked by the minute check after one", asks("2003") == MOST, asks("2003"))
W.remove(item("2003")["id"], "55")
add("2003")
check("...nor by removing it and adding it to the playlist again", asks("2003") == MOST, asks("2003"))
r = dl("2003")
check("...nor by a plain download of it: left out, said as failed", asks("2003") == MOST and r["repeats"] and r["repeats"][0].get("failed") is True, r)
r = dl("2003", force=True)
check("...a person asking again on purpose still does", asks("2003") == MOST + 1 and r["queued"] == 1, r)
# the same song waiting for three playlists, failing every time: MOST asks in all, not MOST for each
for pid in ("56", "57", "58"):
    app.tidal_wait_add("plex:2", NoPlex(), pid, {"id": "3002"})
at = NOW
for k in range(60):
    T.q["3002"] = {"state": "error"}
    at += tidalwait.RETRY / 2 + 10
    W.downloads(at)
check(f"one song waiting for three playlists, failing each time: {MOST} asks in all", asks("3002") == MOST, asks("3002"))
T.q.clear()

# finished in Tidarr, Plex slow to read it in: never downloaded twice
n = len(T.asked)
add("2004")
T.q["2004"]["state"] = "finished"
W.downloads(NOW + 60)
T.q.clear()
W.downloads(NOW + 5 * tidalwait.AGAIN)
check("finished in Tidarr, not in the library yet: not downloaded again", asks("2004") == 1 and shown("2004") is None,
      (T.asked[n:], shown("2004")))

# in the library by now (waiting for another reason: a sync going, a share): nothing asked
n = len(T.asked)
add("2005")
T.q.clear()
have.add("2005")
W.downloads(NOW + 5 * tidalwait.AGAIN)
check("one the library has by now: nothing asked of Tidarr", asks("2005") == 1)

# An ask is counted BEFORE it's sent, so the three hold however Tidarr behaves (the second review, 30 Nov: counted
# only once Tidarr had answered, a download it took but whose answer timed out, failing each time, was started 35
# times and counted once; and one it refused outright was sent every half hour for good)
add("2006")
T.q["2006"]["state"] = "error"


def _refuses(kind, tid):
    T.asked.append((kind, tid))
    raise app.tidarr.TidarrError("Tidarr said no", 502)


def _takes_it_but_times_out(kind, tid):
    T.asked.append((kind, tid))
    T.q[tid] = {"state": "queued"}
    raise app.tidarr.TidarrError("timed out", 502)


T.download = _refuses
at = NOW
for k in range(200):
    at += tidalwait.LOOK
    W.downloads(at)
check(f"Tidarr refusing every ask for 16 hours: {MOST} sent in all, the first included, then no more",
      asks("2006") == MOST and app.tidarr_got.asks("2006") == MOST and f"failed {MOST} times" in (shown("2006") or ""),
      (asks("2006"), app.tidarr_got.asks("2006"), shown("2006")))
del T.download
add("2007")
T.download = _takes_it_but_times_out
for k in range(200):
    at += tidalwait.LOOK
    if "2007" in T.q:
        T.q["2007"]["state"] = "error"          # (Tidarr did start it, and it failed)
    W.downloads(at)
check(f"Tidarr taking it but never answering, the download failing each time: {MOST} started in all",
      asks("2007") == MOST and app.tidarr_got.asks("2007") == MOST, (asks("2007"), app.tidarr_got.asks("2007")))
del T.download
try:
    T.download = _refuses
    for k in range(6):
        try:
            dl("2008")                          # (a person's plain download, refused each time: never even kept as asked for)
        except app.ApiError:
            pass
finally:
    del T.download
check(f"...and a plain download Tidarr refuses every time is sent {MOST} times, then left out as failed",
      asks("2008") == MOST and dl("2008")["repeats"][0].get("failed") is True and asks("2008") == MOST, asks("2008"))
check("...the count is in the file", app.TidarrGot(GOT).asks("2007") == MOST and app.TidarrGot(GOT).asks("2008") == MOST)
T.q.clear()

# the minute check looks at Tidarr's queue every LOOK, not every minute
app.plex, app._lib["loadedAt"] = object(), 12345
W.seen, W.looked = 12345, 0
n = T.reads
W.tick()
W.tick()
check("the minute check reads Tidarr's queue once in LOOK", T.reads == n + 1, T.reads - n)

print("tidarrfail ok" if not fails else f"FAILED: {fails}")
sys.exit(1 if fails else 0)
