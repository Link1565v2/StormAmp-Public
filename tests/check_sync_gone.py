r"""Offline: how a copy sync (Plex -> the service) ends when one side is gone, run through the real
musicservices.Service.sync and tidal.Backup (audit 18 Dec 2026, L31: no check ran that ending; L4; L1).

Stand-ins only: no network, no real Plex or services, a temp state file. What it checks:
- the Plex playlist deleted (Plex's 404): Service.sync's own ending stops copying it, nothing deleted on the service;
- its copy deleted on the service: the same, the Plex playlist left;
- Plex answering without the playlist in its answer (plex.py's playlist() then raises IndexError/KeyError): NOT taken
  as deleted - an error for this time, still synced (L4);
- Plex not answering: an error, still synced;
- YouTube Music's greyed-out uploads (YTMusicService.after_put, through Backup.sync_one): a put-back whose add fails
  isn't kept as on the copy, the tries are in the saved state file (a restart doesn't try again), and it gives up
  after READD_TRIES until the song plays again (L1).
Run from the StormAmp folder:  python -I tests\check_sync_gone.py
"""
import json
import os
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402,F401
import musicservices  # noqa: E402
import tidal  # noqa: E402
from plex import PlexError  # noqa: E402

bad, passed = [], 0


def ok(cond, what):
    global passed
    if cond:
        passed += 1
        print("PASS ", what)
    else:
        bad.append(what)


def song(n):
    return {"ratingKey": str(n), "title": f"Song {n}", "artist": f"Band {n}", "album": "Album", "duration": 180000 + n}


class Plex:
    def __init__(self):
        self.lists, self.blank, self.down = {}, set(), False

    def playlist(self, pid):
        if self.down:
            raise PlexError(f"GET /playlists/{pid} -> timed out")
        if pid in self.blank:       # (a 200 answer with no playlist in it, read as plex.py's playlist() reads it)
            return {"MediaContainer": {"Metadata": []}}["MediaContainer"]["Metadata"][0]
        if pid not in self.lists:
            raise PlexError(f"GET /playlists/{pid} -> HTTP 404", 404)
        return {"id": pid, "title": self.lists[pid][0], "smart": False, "summary": ""}

    def playlist_items(self, pid):
        return [dict(t) for t in self.lists[pid][1]]


class Td:
    """The service: playlists of {"type", "id", "itemId"} entries; `grey`: ids it marks as won't play."""
    def __init__(self):
        self.lists, self.n, self.grey, self.add_fails, self.removes, self.deleted = {}, 0, set(), False, [], []

    def playlist(self, pid):
        return {"id": pid, "name": self.lists[pid]["name"], "description": self.lists[pid]["desc"]} if pid in self.lists else None

    def create_playlist(self, name, desc):
        self.n += 1
        self.lists[f"pl{self.n}"] = {"name": name, "desc": desc, "items": []}
        return f"pl{self.n}"

    def update_playlist(self, pid, name, desc):
        self.lists[pid]["name"], self.lists[pid]["desc"] = name, desc

    def delete_playlist(self, pid):
        self.deleted.append(pid)

    def items(self, pid):
        return [dict(x) for x in self.lists[pid]["items"]]

    def add(self, pid, ids):
        if self.add_fails:
            raise tidal.TidalError("YouTube Music didn't add the songs: STATUS_FAILED")
        for i in ids:
            self.n += 1
            self.lists[pid]["items"].append({"type": "tracks", "id": i, "itemId": f"e{self.n}"})
        return []

    def remove(self, pid, items):
        gone = {x["itemId"] for x in items}
        self.removes.append([x["id"] for x in items])
        self.lists[pid]["items"] = [x for x in self.lists[pid]["items"] if x["itemId"] not in gone]

    def move(self, pid, items, before=None):
        cur, sel = self.lists[pid]["items"], {x["itemId"] for x in items}
        run, rest = [x for x in cur if x["itemId"] in sel], [x for x in cur if x["itemId"] not in sel]
        at = next(i for i, x in enumerate(rest) if x["itemId"] == before) if before else len(rest)
        self.lists[pid]["items"] = rest[:at] + run + rest[at:]

    def greyed(self, pid):
        return {"privacy": "PRIVATE", "count": len(self.lists[pid]["items"]),
                "entries": [{**x, "name": x["id"]} for x in self.lists[pid]["items"] if x["id"] in self.grey]}


tmp = tempfile.mkdtemp(prefix="stormamp-syncgone-")


class Svc:
    """A stand-in service with the real sync, and the real ending for a side found deleted."""
    name, key, uid, all_running, down, both, name_limit = "Tidal", "tidal", None, False, None, None, None
    sync = musicservices.Service.sync
    before_sync = musicservices.Service.before_sync
    sync_of = musicservices.Service.sync_of
    _unsync = musicservices.Service._unsync
    one_side_gone = musicservices.Service.one_side_gone

    def __init__(self, file, playlists):
        self.px, self.td, self.syncing, self.preparing, self.last_sync = Plex(), Td(), False, None, None
        self._sync_lock, self.cache, self.config = threading.Lock(), {"at": 5}, {"playlists": list(playlists)}
        self.path = os.path.join(tmp, file)
        self.backup = tidal.Backup(self.path, self.connect, self.plex, self.name)

    def cfg(self):
        return dict(self.config)

    def save(self, **c):
        self.config.update(c)

    def connect(self):
        return self.td

    def plex(self):
        return self.px

    def run(self, *pids):
        over = threading.Event()
        self.sync(list(pids), after=lambda error: over.set())
        assert over.wait(30), "the sync never ended"
        return self.backup.state["playlists"]


def matched(svc, t, sid, uploaded=False):
    """A song's match kept already (no lookups in this check)."""
    svc.backup.state["matches"][t["ratingKey"]] = {
        "status": "manual" if uploaded else "auto", "id": sid, "fp": tidal.fingerprint(t), "at": time.time(), "cands": [],
        "plex": {k: t.get(k) for k in ("title", "artist", "album", "duration")},
        **({"pick": {"title": t["title"], "artist": t["artist"], "uploaded": True}} if uploaded else {})}


# ---------------------------------------------------------------- one side gone: the real Service.sync ending
s = Svc("tidal.json", ["5", "6", "7", "8"])
for pid in ("5", "6", "7", "8"):
    s.px.lists[pid] = (f"List {pid}", [song(int(pid) * 10 + n) for n in range(3)])
    for t in s.px.lists[pid][1]:
        matched(s, t, "T" + t["ratingKey"])
P = s.run("5", "6", "7", "8")
copies = {pid: P[pid].get("tidalId") for pid in ("5", "6", "7", "8")}
ok(all(copies.values()) and not any(P[pid].get("error") for pid in copies) and s.last_sync["failed"] == 0,
   "four Plex playlists copied, no errors")
ok([x["id"] for x in s.td.items(copies["5"])] == ["T50", "T51", "T52"], "...each holding its songs")
del s.px.lists["5"]                 # deleted in Plex (Plex's own 404)
del s.td.lists[copies["6"]]         # its copy deleted on the service
s.px.blank.add("7")                 # Plex answers, with no playlist in the answer
P = s.run("5", "6", "7", "8")
ok("5" not in s.config["playlists"] and "5" not in P, "deleted in Plex (404): not copied any more")
ok(copies["5"] in s.td.lists and s.td.deleted == [], "...and its copy on the service left as it is")
ok("6" not in s.config["playlists"] and "6" not in P, "its copy deleted on the service: not copied any more")
ok("6" in s.px.lists and len(s.td.lists) == 3, "...the Plex playlist left, and no copy made again")
ok("7" in s.config["playlists"] and "7" in P and not P["7"].get("plexGone") and bool(P["7"].get("error")),
   "Plex answering without the playlist in it: an error this time, NOT taken as deleted, still copied")
ok(P["7"].get("tidalId") == copies["7"] and copies["7"] in s.td.lists, "...its copy and its link kept")
ok("8" in s.config["playlists"] and not P["8"].get("error"), "the one in step: untouched")
ok(s.last_sync["failed"] == 1 and "without the playlist" in (s.last_sync["error"] or ""), "the sync's ending says the one that couldn't be read")
ok(not s.syncing, "the service let go")
s.px.blank.clear()
s.px.down = True
P = s.run("7", "8")
ok(s.config["playlists"] == ["7", "8"] and all(P[p].get("error") and not P[p].get("plexGone") for p in ("7", "8")),
   "Plex not answering: errors, both still copied")
s.px.down = False
P = s.run("7", "8")
ok(not P["7"].get("error") and not P["8"].get("error"), "Plex back: both sync again")


# ---------------------------------------------------------------- greyed uploads, through Backup.sync_one (L1)
class Ytm(Svc):
    name, key = "YouTube Music", "ytm"
    after_put = musicservices.YTMusicService.after_put
    READD_GAP, READD_TRIES = musicservices.YTMusicService.READD_GAP, musicservices.YTMusicService.READD_TRIES


def tries(svc):
    with open(svc.path, encoding="utf-8") as f:     # (what a restart would read)
        return json.load(f).get("readded") or {}


def older(svc, days=2):
    """As if the last try was days ago."""
    for per in (svc.backup.state.get("readded") or {}).values():
        for r in per.values():
            r["at"] -= days * 86400


y = Ytm("ytm.json", ["5"])
y.px.lists["5"] = ("Uploads", [song(1), song(2), song(3)])
matched(y, song(1), "A")
matched(y, song(2), "UP", uploaded=True)
matched(y, song(3), "B")
P = y.run("5")
tp = P["5"]["tidalId"]
ok(P["5"]["ids"] == ["A", "UP", "B"] and y.td.removes == [] and tries(y) == {}, "nothing greyed: nothing taken off, nothing kept")
y.td.grey, y.td.add_fails = {"UP"}, True
real_add = y.td.add
calls = []


def add_after_put(pid, ids):       # (only the put-back's add fails: the sync's own went through before it)
    calls.append(ids)
    return real_add(pid, ids)


y.td.add = add_after_put
P = y.run("5")
ok(y.td.removes == [["UP"]] and calls == [["UP"]], "a greyed upload: taken off, and the add to put it back fails")
ok(P["5"]["ids"] == ["A", "B"] and P["5"]["onTidal"] == 2 and not P["5"].get("error"),
   "...the sync's result doesn't count it as on the copy (it was kept as on it)")
ok(tries(y) == {tp: {"UP": {"at": tries(y)[tp]["UP"]["at"], "n": 1}}}, "...and the try is in the saved state file")
y.td.add_fails = False
P = y.run("5")
ok(P["5"]["ids"] == ["A", "UP", "B"] and [x["id"] for x in y.td.items(tp)] == ["A", "UP", "B"], "the next sync puts it in again, in its place")
ok(y.td.removes == [["UP"]], "...still greyed the same day: not taken off again")
# a restart: the state read from the file again
y.backup = tidal.Backup(y.path, y.connect, y.plex, y.name)
y.__dict__.pop("_readded", None)
P = y.run("5")
ok(y.td.removes == [["UP"]], "after a restart, the same day: not taken off again (it was: the times were only in memory)")
for day in range(2, 7):
    older(y)
    y.run("5")
    y.run("5")                      # (the next sync puts it in its place again)
ok(len(y.td.removes) == y.READD_TRIES == 3 and tries(y)[tp]["UP"]["n"] == 3,
   "greyed for days on end: taken off and put back three times in all, then left greyed (it went on for ever)")
ok([x["id"] for x in y.td.items(tp)] == ["A", "UP", "B"] and y.backup.state["playlists"]["5"]["unavailable"] == ["UP"],
   "...on the copy, in its place, and counted as won't play here")
y.td.grey = set()
y.run("5")
ok(tries(y) == {}, "plays again: its tries are forgotten")
y.td.grey = {"UP"}
older(y)
y.run("5")
ok(len(y.td.removes) == 4, "...so greyed again later, it's tried afresh")

print(f"{passed} passed, {len(bad)} failed")
for b in bad:
    print("FAIL ", b)
sys.exit(1 if bad else 0)
