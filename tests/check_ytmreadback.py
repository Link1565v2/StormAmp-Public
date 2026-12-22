r"""YouTube Music's copy of a playlist read back after a sync (tidal.Backup.put with ytmusic.YTMusic), over a
stand-in for ytmusicapi: no network, no sign-in.

On 21 Nov 2026 "Can't Stump The Trump" had failed every night since 17 Nov with "The YouTube Music copy didn't
come out right (2337 songs, expected 2336)": a song StormAmp took off the copy was still on it. YouTube Music
says whether it removed a song with a status, not an error, and that answer wasn't looked at, so a removal it
turned down was only found at the read-back - and the message didn't say which song.

What it checks: a removal YouTube Music turns down is an error naming the song; a copy that reads back wrong
names the songs still on it, or missing; a copy that reads as it was a moment ago, just after a change, is read
again before it's called wrong; a greyed-out entry with no ids is a plain message, not a crash; and an ordinary
sync (songs swapped, taken off, put in order) still comes out right. And (22 Nov 2026) a song YouTube Music
puts in as another video of it is taken as added, under that video, and kept as that from then on.
"""
import itertools
import os
import sys
import tempfile
import threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import tidal      # noqa: E402
import ytmusic    # noqa: E402

fails = []


def check(what, ok, got=""):
    print(("PASS  " if ok else "FAIL  ") + what + ("" if ok else f"\n      got: {got}"))
    if not ok:
        fails.append(what)


class FakeApi:
    """Just enough of ytmusicapi.YTMusic. refuse: setVideoIds whose removal is turned down (answered
    STATUS_FAILED, as ytmusicapi hands it back: no exception). stale: how many reads after a change still
    show the playlist as it was. twice: video ids that go in twice when added."""

    def __init__(self, entries, refuse=(), stale=0, twice=(), swap=None, results=True):
        self.entries = [dict(e) for e in entries]
        self.refuse, self.stale, self.twice = set(refuse), stale, set(twice)
        # (swap: {asked for: video id that goes in instead}, as YouTube Music did with "Smoko" on 22 Nov 2026;
        # results: whether the add answers with the entry it made for each song, as YouTube Music does)
        self.swap, self.results = dict(swap or {}), results
        self.n, self.before, self.lag = itertools.count(1000), None, 0
        self.removes, self.adds = [], []

    def _changed(self):
        if self.stale and self.before is None:
            self.before, self.lag = [dict(e) for e in self.entries], self.stale

    def get_playlist(self, pid, limit=None):
        if self.lag and self.before is not None:
            self.lag -= 1
            shown = self.before
            if not self.lag:
                self.before = None
            return {"title": "T", "tracks": [dict(e) for e in shown]}
        return {"title": "T", "tracks": [dict(e) for e in self.entries]}

    def add_playlist_items(self, pid, ids, duplicates=False):
        self._changed()
        self.adds.append(list(ids))
        made = []
        for i in ids:
            for _ in range(2 if i in self.twice else 1):
                e = song(self.swap.get(i, i), f"S{next(self.n)}")
                self.entries.append(e)
            made.append({"videoId": e["videoId"], "setVideoId": e["setVideoId"]})
        return {"status": "STATUS_SUCCEEDED", **({"playlistEditResults": made} if self.results else {})}

    def remove_playlist_items(self, pid, videos):
        self.removes.append([v["setVideoId"] for v in videos])
        if any(v["setVideoId"] in self.refuse or not v["setVideoId"] for v in videos):
            return "STATUS_FAILED"
        self._changed()
        gone = {v["setVideoId"] for v in videos}
        self.entries = [e for e in self.entries if e.get("setVideoId") not in gone]
        return "STATUS_SUCCEEDED"

    def edit_playlist(self, pid, **k):
        mv = k.get("moveItem")
        if mv:
            item, before = mv if isinstance(mv, tuple) else (mv, None)
            e = next(x for x in self.entries if x["setVideoId"] == item)
            self.entries.remove(e)
            at = next((n for n, x in enumerate(self.entries) if x["setVideoId"] == before), len(self.entries))
            self.entries.insert(at, e)
        return "STATUS_SUCCEEDED"


def song(v, s=None):
    return {"videoId": v, "setVideoId": s or f"s{v}", "title": f"Song {v}", "artists": [{"name": f"Band {v}"}],
            "isAvailable": True}


def client(api):
    c = object.__new__(ytmusic.YTMusic)
    c.session, c._seen, c._locks, c.renew, c.on_auth = api, {}, {id(api): threading.Lock()}, None, None
    return c


tidal.Backup.READBACK_PAUSE = ytmusic.YTMusic.READBACK_PAUSE = 0


def put(entries, desired, swapped=None, **fake):
    api = FakeApi(entries, **fake)
    bk = tidal.Backup(os.path.join(tempfile.mkdtemp(), "ytmusic.json"), lambda: None, lambda: None, "YouTube Music")
    bk.progress = {}
    # (what the backup matched each Plex song to: the names a message gives for a song missing from the copy)
    bk.state["matches"] = {str(n): {"status": "auto", "id": v, "plex": {"title": f"Plex {v}", "artist": f"Band {v}"}}
                           for n, v in enumerate(desired)}
    try:
        got = bk.put(client(api), "PL1", desired, had=len(entries), swapped=swapped)[0]
        return api, got, None
    except tidal.TidalError as e:
        return api, None, str(e)
    except Exception as e:      # (anything else is a crash: never what a sync should end with)
        return api, None, f"CRASH {type(e).__name__}: {e}"


base = [song(f"v{i}") for i in range(5)]
ids = [f"v{i}" for i in range(5)]

# 1. 21 Nov 2026: a song swapped in Plex, and YouTube Music turns down taking the old one off
api, got, err = put(base, ids[:4] + ["v9"], refuse={"sv4"})
check("a removal YouTube Music turns down is an error", err is not None and not err.startswith("CRASH"), err)
check("...that says it wouldn't take the song off", bool(err) and "wouldn't take" in err, err)
check("...and names it", bool(err) and "Song v4" in err and "Band v4" in err, err)

# 2. an ordinary swap still comes out right
api, got, err = put(base, ids[:4] + ["v9"])
check("a swap comes out right", got == ids[:4] + ["v9"] and err is None, err or got)

# 3. read back too soon: the first read after the change shows the copy as it was
api, got, err = put(base, ids[:4] + ["v9"], stale=1)
check("a copy that reads as it was just after a change is read again, and comes out right",
      got == ids[:4] + ["v9"] and err is None, err or got)

# 4. a song that goes in twice: the read-back is wrong, and the message says which song is on it once too often
api, got, err = put(base, ids + ["v7"], twice={"v7"})
check("a copy with a song too many is an error", bool(err) and "didn't come out right" in err, err)
check("...naming the song that's on it once too often", bool(err) and "Song v7" in err, err)

# 5. a song YouTube Music didn't keep after all: the message names it, from what it was matched to in Plex
class Drops(FakeApi):
    def get_playlist(self, pid, limit=None):
        r = super().get_playlist(pid, limit)
        if any(e["videoId"] == "v7" for e in self.entries) and self.removes == [] and getattr(self, "seen", 0) > 0:
            r["tracks"] = [e for e in r["tracks"] if e["videoId"] != "v3"]
        self.seen = getattr(self, "seen", 0) + 1
        return r


api = Drops(base)
bk = tidal.Backup(os.path.join(tempfile.mkdtemp(), "ytmusic.json"), lambda: None, lambda: None, "YouTube Music")
bk.progress = {}
bk.state["matches"] = {"3": {"status": "auto", "id": "v3", "plex": {"title": "Plex v3", "artist": "Band v3"}}}
try:
    bk.put(client(api), "PL1", ids + ["v7"], had=5)
    err = None
except tidal.TidalError as e:
    err = str(e)
except Exception as e:
    err = f"CRASH {type(e).__name__}: {e}"
check("a copy missing a song is an error naming it from Plex", bool(err) and "Plex v3" in err, err)

# 6. a greyed-out entry with no ids (a song taken down on YouTube): a plain message, never a crash
grey = base + [{"videoId": None, "setVideoId": None, "title": "Gone Song", "artists": [{"name": "Gone Band"}],
                "isAvailable": False}]
api, got, err = put(grey, ids)
check("a greyed-out entry with no ids is a plain message, not a crash", bool(err) and not err.startswith("CRASH"), err)
check("...naming it", bool(err) and "Gone Song" in err, err)
check("...with nothing sent to YouTube Music for it", api.removes == [], api.removes)

# 7. songs taken off and the rest put in order: still right
api, got, err = put(base, ["v3", "v1", "v0"])
check("songs taken off and put in order come out right", got == ["v3", "v1", "v0"] and err is None, err or got)

# 8. 22 Nov 2026, "Can't Stump The Trump": "Smoko" asked for as one video went in as another, at the end. It was
# taken as not added and the other video as a song too many: every night it was taken off, added again, and the
# copy called wrong. As it stood that night: the other video on the copy, the old one wanted.
on_copy = base[:3] + base[4:] + [song("w3", "Sw3")]
sw = {}
api, got, err = put(on_copy, ids, swapped=sw, swap={"v3": "w3"})
check("a song put in as another video comes out right", err is None and got == ["v0", "v1", "v2", "w3", "v4"], err or got)
check("...said as a swap", sw == {"v3": "w3"}, sw)

# 8b. the swap kept in the match (as sync_one does): the next sync leaves the copy alone, nothing off or added
bk = tidal.Backup(os.path.join(tempfile.mkdtemp(), "ytmusic.json"), lambda: None, lambda: None, "YouTube Music")
bk.state["matches"] = {"7": {"status": "auto", "id": "v3", "plex": {"title": "Smoko"}},
                       "8": {"status": "review", "id": "v3"}}
bk._swapped([{"ratingKey": "7"}, {"ratingKey": "8"}], {"v3": "w3"})
check("...its match goes to the video that went in", bk.state["matches"]["7"]["id"] == "w3"
      and bk.state["matches"]["7"].get("swappedFrom") == "v3", bk.state["matches"]["7"])
check("...and only a sure match is changed", bk.state["matches"]["8"]["id"] == "v3", bk.state["matches"]["8"])
api2 = FakeApi(api.entries)
bk2 = tidal.Backup(os.path.join(tempfile.mkdtemp(), "ytmusic.json"), lambda: None, lambda: None, "YouTube Music")
bk2.progress = {}
got2 = bk2.put(client(api2), "PL1", got or [], had=len(api.entries))[0]
check("...so the next sync takes nothing off and adds nothing", api2.removes == [] and api2.adds == [] and got2 == got,
      (api2.removes, api2.adds, got2))

# 8c. an add that doesn't say which entry it made for each song: nothing is guessed, and the copy is called wrong
api, got, err = put(base[:4], ids, swap={"v4": "w4"}, results=False)
check("with no word of the entries made, a song isn't taken for another", bool(err) and "didn't come out right" in err, err)

# 8d. Add to Playlist (add() on its own): a song put in as another video isn't one YouTube Music wouldn't add
c = client(FakeApi(base, swap={"v8": "w8"}))
sw = {}
check("add() doesn't call a swapped song not added", c.add("PL1", ["v8", "v9"], swapped=sw) == [] and sw == {"v8": "w8"}, sw)

if fails:
    print(f"\nFAIL  {len(fails)} of the YouTube Music read-back checks")
    sys.exit(1)
print("\nPASS  YouTube Music's read-back: refusals, lag and wrong copies are said plainly")
