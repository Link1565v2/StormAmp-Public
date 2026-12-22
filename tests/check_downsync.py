"""Offline: playlists brought back from Tidal or YouTube Music to Plex (downsync.py), and the
routes for them. What goes in the Plex copy (only songs surely in the library), what's left out
and why, keeping the copy in step (adds, removes, moves, renames, songs put in by hand taken off
again), that Plex is read back to check, that the service's copies of Plex playlists aren't
brought back and these copies aren't sent the other way, and the waiting for downloads.

The real app.py's apply_changes and library matcher, against a stand-in Plex and a stand-in
service, in a temporary folder: no network, no real Plex, Tidal or YouTube Music. Run from the
StormAmp folder:  python -I check_downsync.py C:\\path\\to\\StormAmp
"""
import json
import os
import sys
import tempfile
import time
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
import downsync  # noqa: E402
import matcher  # noqa: E402
import tidal  # noqa: E402
from auth import OWNER  # noqa: E402
from plex import PlexError  # noqa: E402

bad = []


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


tmp = tempfile.mkdtemp(prefix="stormamp-downsync-")


# ---------------------------------------------------------------- the library
def T(rk, title, artist, album, secs):
    return {"ratingKey": rk, "title": title, "artist": artist, "albumArtist": artist, "album": album,
            "duration": secs * 1000, "file": f"L:\\Music\\{rk}.flac"}


TRACKS = [T("1", "Basura Basura", "Stephen Rippy", "Age of Empires II", 134), T("2", "Old Name In Plex", "Someone", "Album", 200),
          T("3", "Wandering Star", "Portishead", "Dummy", 293), T("4", "Wandering Star", "Portishead", "Roseland NYC Live", 300),
          T("5", "Glory Box", "Portishead", "Dummy", 306), T("6", "Roads", "Portishead", "Dummy", 305),
          T("7", "Downloaded Later", "New Band", "New Album", 180)]
app._lib.update(lib=matcher.Library([t for t in TRACKS if t["ratingKey"] != "7"]), loadedAt=1)
app.hidden_duplicates = lambda pid, items: []
app.snapshot_dir = lambda uid: os.path.join(tmp, "snapshots")


def S(sid, title, artist, album, secs, **k):        # a song on the service
    return {"ratingKey": sid, "title": title, "artist": artist, "album": album, "duration": secs * 1000, **k}


# ---------------------------------------------------------------- a stand-in Plex
class FakePlex:
    def __init__(self):
        self.lists, self.n, self.writes, self.down, self.mangle = {}, 0, [], False, False

    def _up(self):
        if self.down:
            raise PlexError("Plex isn't answering")

    def playlist(self, pid):
        self._up()
        if pid not in self.lists:
            raise PlexError("Not found", 404)
        p = self.lists[pid]
        return {"id": pid, "title": p["title"], "smart": False, "summary": p["summary"]}

    def playlist_items(self, pid):
        self._up()
        return [{"ratingKey": rk, "itemId": iid, "title": "", "artist": "", "album": "", "duration": 0, "file": ""}
                for iid, rk in self.lists[pid]["items"]]

    def _item(self, rk):
        self.n += 1
        return (f"i{self.n}", rk)

    def create_playlist(self, title, rks):
        self._up()
        self.writes.append("create")
        self.n += 1
        pid = f"p{self.n}"
        self.lists[pid] = {"title": title, "summary": "", "items": [self._item(rk) for rk in rks]}
        return pid

    def add_items(self, pid, rks):
        self.writes.append("add")
        self.lists[pid]["items"] += [self._item(rk) for rk in rks]
        if self.mangle:                     # (Plex taking it, and the read back not matching)
            self.lists[pid]["items"].append(self._item("6"))

    def remove_item(self, pid, iid):
        self.writes.append("remove")
        self.lists[pid]["items"] = [x for x in self.lists[pid]["items"] if x[0] != iid]

    def move_item(self, pid, iid, after=None):
        self.writes.append("move")
        items = self.lists[pid]["items"]
        x = next(i for i in items if i[0] == iid)
        items.remove(x)
        at = 0 if after is None else next(n for n, i in enumerate(items) if i[0] == after) + 1
        items.insert(at, x)

    def rename_playlist(self, pid, title):
        self.writes.append("rename")
        self.lists[pid]["title"] = title

    def set_summary(self, pid, summary):
        self.writes.append("summary")
        self.lists[pid]["summary"] = summary

    def rks(self, pid):
        return [rk for _, rk in self.lists[pid]["items"]]


# ---------------------------------------------------------------- a stand-in service
class FakeService:
    """As musicservices.Service is to DownSync: its playlists, their songs, its pairs the other way."""
    key, name, uid = "tidal", "Tidal", None

    def __init__(self):
        self.px, self.config = FakePlex(), {}
        self.playlists = {}         # id -> {"name", "description", "songs", "copyOf"}
        self.syncing, self.reads = False, 0
        self.gone, self.hidden = [], {}
        self.backup = tidal.Backup(os.path.join(tmp, "tidal.json"), self.connect, self.plex, self.name)
        # the copies the other way paired Tidal song S2 with library song 2 (whatever their names)
        self.backup.state["matches"]["2"] = {"status": "manual", "id": "S2", "at": 0, "fp": "x"}

    def cfg(self):
        return dict(self.config)

    def save(self, **c):
        self.config.update(c)

    def signed_in(self):
        return True

    def before_sync(self):
        pass

    def plex(self):
        return self.px

    def connect(self):
        return self

    def playlist_tracks(self, sid):
        self.reads += 1
        return [dict(t) for t in self.playlists[sid]["songs"]]

    def lists(self, force=False, strict=False):
        return [{"id": k, "name": v["name"], "description": v.get("description", ""), "count": len(v["songs"]),
                 "copyOf": v.get("copyOf")} for k, v in self.playlists.items()]

    def playlist(self, sid):
        """Asked for itself: None only when it's really gone ("hidden": a playlist the list left out, still there)."""
        p = self.playlists.get(sid) or self.hidden.get(sid)
        return {"id": sid, "name": p["name"], "description": p.get("description", "")} if p else None

    def one_side_gone(self, how, side, title=None):
        """(as musicservices.Service.one_side_gone, for "back": no longer brought back, nothing deleted)"""
        self.gone.append((how[1], side))
        self.save(fromService=[x for x in self.config.get("fromService") or [] if x != how[1]])
        d.state["playlists"].pop(how[1], None)

    def _mine(self, sid):
        p = next((x for x in self.lists() if x["id"] == sid), None)
        if not p:
            raise app.ApiError(404, "No such playlist of yours on Tidal")
        return p


svc = FakeService()
downsync.app = app
d = downsync.DownSync(os.path.join(tmp, "tidal-down.json"), svc)
px = svc.px
px.machine_id = "fixture-plex"
app.plex = px          # (downsync's tick waits for a Plex to be there: run_all.py starts app.py with none)
svc.playlists["T1"] = {"name": "Road Trip", "description": "For the drive", "songs": [
    S("S1", "Basura! Basura!", "Stephen Rippy", "Age of Empires II", 134),      # surely song 1
    S("S2", "Its Tidal Name", "Someone", "Album", 200),                         # paired the other way: song 2
    S("S3", "Wandering Star", "Portishead", "Some Compilation", 250),           # 3 or 4? not sure
    S("S7", "Downloaded Later", "New Band", "New Album", 180),                  # not in the library
    S("S9", "Gone From Tidal", "Whoever", "Whatever", 100, unavailable=True),   # Tidal won't play it
    S("S1b", "Basura! Basura!", "Stephen Rippy", "Age of Empires II", 134),     # song 1 again
]}
svc.playlists["T2"] = {"name": "Tidal's Copy of a Plex Playlist", "songs": [S("S1", "Basura! Basura!", "Stephen Rippy", "Age of Empires II", 134)],
                       "copyOf": "999"}
svc.playlists["T3"] = {"name": "Nothing Of Mine", "songs": [S("S7", "Downloaded Later", "New Band", "New Album", 180)]}

# ---------------------------------------------------------------- how each song stands
rows = {r["id"]: r for r in d.songs("T1")["songs"]}
is_("a song surely in the library goes in", (rows["S1"]["state"], rows["S1"]["lib"]["ratingKey"], rows["S1"]["how"]), ("in", "1", "auto"))
is_("one the copies the other way paired goes in as that song", (rows["S2"]["state"], rows["S2"]["lib"]["ratingKey"], rows["S2"]["how"]),
    ("in", "2", "paired"))
is_("an unsure one is to review, not in", rows["S3"]["state"], "review")
is_("...with the library songs it might be", sorted(c["ratingKey"] for c in rows["S3"]["cands"]), ["3", "4"])
is_("one not in the library: left out", rows["S7"]["state"], "none")
is_("one Tidal won't play: left out", rows["S9"]["state"], "unavailable")
is_("the same song twice: in once", rows["S1b"]["state"], "dupe")
try:
    d.songs("T2")
    bad.append("Tidal's copy of a Plex playlist: should have been refused")
except app.ApiError:
    pass


def sync(*sids):
    d._sync(list(sids))
    d.save()


# ---------------------------------------------------------------- the first sync
sync("T1")
r = d.state["playlists"]["T1"]
pid = r.get("plexId")
is_("a Plex copy is made", bool(pid and pid in px.lists), True)
is_("...with only the sure songs, in Tidal's order", px.rks(pid), ["1", "2"])
is_("...named as on Tidal", px.lists[pid]["title"], "Road Trip")
is_("...with Tidal's description, and what it is", px.lists[pid]["summary"], "For the drive\n\n" + downsync.NOTE.format(name="Tidal"))
is_("...read back and right", (r["verified"], r["error"]), (True, None))
is_("the counts", {k: r[k] for k in ("count", "in", "review", "none", "unavailable", "dupe")},
    {"count": 6, "in": 2, "review": 1, "none": 1, "unavailable": 1, "dupe": 1})
is_("what could be downloaded", r["missing"], ["S7"])
is_("the copies made here, never sent back", d.plex_copies(), {pid: "T1"})

# nothing changed: nothing written, and no snapshot
px.writes.clear()
snaps = len(os.listdir(os.path.join(tmp, "snapshots"))) if os.path.isdir(os.path.join(tmp, "snapshots")) else 0
sync("T1")
is_("nothing changed: nothing written", px.writes, [])
is_("...and no snapshot", len(os.listdir(os.path.join(tmp, "snapshots"))) if os.path.isdir(os.path.join(tmp, "snapshots")) else 0, snaps)

# ---------------------------------------------------------------- choosing
d.choose({"id": "S3", "ratingKey": "3"})
d.choose({"id": "S1", "ratingKey": None})
rows = {x["id"]: x for x in d.songs("T1")["songs"]}
is_("the chosen library song: in", (rows["S3"]["state"], rows["S3"]["lib"]["ratingKey"], rows["S3"]["how"]), ("in", "3", "manual"))
is_("one left off", rows["S1"]["state"], "skip")
is_("...and its twin is in now, being the first", rows["S1b"]["state"], "in")
try:
    d.choose({"id": "S3", "ratingKey": "424242"})
    bad.append("a song not in the library: should have been refused")
except app.ApiError:
    pass
d.choose({"id": "S1", "ratingKey": "auto"})
is_("looked up again: back as it was", {x["id"]: x for x in d.songs("T1")["songs"]}["S1"]["state"], "in")

# ---------------------------------------------------------------- Tidal changes; Plex follows
items_before = dict((rk, iid) for iid, rk in px.lists[pid]["items"])
svc.playlists["T1"]["name"] = "Road Trip 2"
svc.playlists["T1"]["songs"] = [svc.playlists["T1"]["songs"][i] for i in (2, 1, 0)] + [S("S5", "Glory Box", "Portishead", "Dummy", 306)]
sync("T1")
is_("added, moved and the choice made: in Plex", px.rks(pid), ["3", "2", "1", "5"])
is_("renamed with Tidal", px.lists[pid]["title"], "Road Trip 2")
is_("the same Plex copy", d.state["playlists"]["T1"]["plexId"], pid)
is_("songs that stayed kept their places in Plex (moved, not removed and added)",
    {rk: iid for iid, rk in px.lists[pid]["items"] if rk in ("1", "2")}, {k: items_before[k] for k in ("1", "2")})
is_("still right", d.state["playlists"]["T1"]["verified"], True)

# a song put in the Plex copy by hand: taken off again
px.lists[pid]["items"].append(("hand", "6"))
sync("T1")
is_("a song put in by hand: taken off", px.rks(pid), ["3", "2", "1", "5"])

# ---------------------------------------------------------------- Plex read back wrong
px.mangle = True
svc.playlists["T1"]["songs"].append(S("S6", "Roads", "Portishead", "Dummy", 305))
sync("T1")
r = d.state["playlists"]["T1"]
is_("a read back that doesn't match is an error", (r["verified"], bool(r["error"])), (False, True))
px.mangle = False
sync("T1")
is_("...and the next sync puts it right", (px.rks(pid), d.state["playlists"]["T1"]["verified"]), (["3", "2", "1", "5", "6"], True))

# ---------------------------------------------------------------- gone, and not answering
px.down = True
writes = len(px.writes)
sync("T1")
is_("Plex not answering: an error", bool(d.state["playlists"]["T1"]["error"]), True)
px.down = False
is_("...and the copy isn't made again", (len(px.writes), d.state["playlists"]["T1"]["plexId"]), (writes, pid))
# (audit 18 Dec) Plex answering with no playlist in its answer (plex.py's playlist() then raises IndexError or KeyError)
# isn't known to be a deleted one - that's Plex's 404: an error for this time, still brought back
px.playlist = lambda p: {"MediaContainer": {"Metadata": []}}["MediaContainer"]["Metadata"][0]
n_gone = len(svc.gone)
sync("T1")
is_("Plex answering without the playlist in it: an error, not taken as deleted",
    (bool(d.state["playlists"]["T1"]["error"]), d.state["playlists"]["T1"]["plexId"], len(svc.gone), len(px.writes)), (True, pid, n_gone, writes))
del px.playlist
# (audit 18 Dec) a sync that fails before it reads the songs leaves no rows of an EARLIER sync for Find Missing Songs
# (it looked for, and downloaded, a song taken off the playlist since), and isn't passed to it
sync("T1")
is_("a sync that read the songs keeps how they stood", "T1" in d.seen, True)


class Finder:
    asked = []

    def after_sync(self, where, ids, why="sync"):
        self.asked.append((where, list(ids)))


svc.find = Finder()
real_tracks = svc.playlist_tracks


def no_tracks(sid):
    raise tidal.TidalError("Tidal isn't answering", 503)


svc.playlist_tracks = no_tracks
sync("T1")
d._find_after(["T1"], "check")
is_("the read failing this time: an error, no earlier sync's rows left, and Find Missing Songs not run on it",
    (bool(d.state["playlists"]["T1"]["error"]), "T1" in d.seen, Finder.asked), (True, False, [("from", [])]))
svc.playlist_tracks = real_tracks
del svc.find
sync("T1")
is_("...read again at the next good sync", ("T1" in d.seen, d.state["playlists"]["T1"]["error"]), (True, None))
# (2026-12-18, the owner's ask: "If I delete on one side only - the sync should set itself to not synced")
lists_before = set(px.lists)
del px.lists[pid]
svc.save(fromService=["T1"])
sync("T1")
is_("the Plex copy deleted: not made again, and no longer brought back", (set(px.lists) == lists_before - {pid}, "T1" in d.state["playlists"],
    svc.config["fromService"], svc.gone[-1]), (True, False, [], ("T1", "plex")))
sync("T1")                       # (chosen again: a new copy)
pid2 = d.state["playlists"]["T1"]["plexId"]
is_("brought back again: a new Plex copy", (pid2 != pid, px.rks(pid2)), (True, ["3", "2", "1", "5", "6"]))
keep = dict(px.lists[pid2])
svc.save(fromService=["T1"])
svc.hidden["T1"] = svc.playlists.pop("T1")
sync("T1")
is_("left out of Tidal's list but still there: an error, still synced", (bool(d.state["playlists"]["T1"]["error"]), svc.config["fromService"]), (True, ["T1"]))
del svc.hidden["T1"]
sync("T1")
is_("deleted on Tidal: no longer brought back", ("T1" in d.state["playlists"], svc.config["fromService"], svc.gone[-1]), (False, [], ("T1", "service")))
is_("...and the Plex copy left as it is", px.lists[pid2], keep)

# ---------------------------------------------------------------- never round in a circle
sync("T2")
is_("Tidal's copy of a Plex playlist isn't brought back", ("copy" in (d.state["playlists"]["T2"]["error"] or ""), d.state["playlists"]["T2"].get("plexId")),
    (True, None))

# ---------------------------------------------------------------- nothing of it in the library yet
sync("T3")
r = d.state["playlists"]["T3"]
is_("none of it in the library: no Plex copy yet, and no error", (r.get("plexId"), r["error"], r["none"]), (None, None, 1))

# ---------------------------------------------------------------- waiting for downloads
svc.save(fromService=["T3"], fromNightly=True, fromLastRun=datetime.now().strftime("%Y-%m-%d %H:%M"))
d.wait_for_downloads("T3")
d.tick(datetime.now())
is_("waiting, but the library hasn't changed: nothing runs", d.running, False)
app._lib.update(lib=matcher.Library(TRACKS), loadedAt=2)          # (Tidarr's download arrived, and Plex has it)
d.tick(datetime.now())
for _ in range(100):
    if not d.running:
        break
    time.sleep(0.05)
r = d.state["playlists"]["T3"]
is_("the library read again: brought back by itself", (bool(r.get("plexId")), px.rks(r["plexId"]) if r.get("plexId") else None), (True, ["7"]))
is_("...and not waiting any more", r.get("waiting"), None)
is_("...said in Activity", (d.last or {}).get("count"), 1)

# the nightly one
svc.save(fromLastRun="2000-01-01 03:00")
d.tick(datetime(2030, 1, 2, 4, 0))
for _ in range(100):
    if not d.running:
        break
    time.sleep(0.05)
is_("the nightly one runs, once a day", svc.cfg()["fromLastRun"], "2030-01-02 04:00")
svc.syncing = True
svc.save(fromLastRun="2000-01-01 03:00")
d.tick(datetime(2030, 1, 3, 4, 0))
is_("...but not while the sync the other way runs", (d.running, svc.cfg()["fromLastRun"]), (False, "2000-01-01 03:00"))
svc.syncing = False

# ---------------------------------------------------------------- the routes: never sent the other way
owner_svc = app.SERVICES["tidal"]
owner_svc.backup = tidal.Backup(os.path.join(tmp, "owner-tidal.json"), owner_svc.connect, owner_svc.plex, owner_svc.name)
app.auth.save_setting = lambda k, v: app.auth.settings.__setitem__(k, v)
app.auth.settings["tidal"] = {"clientId": "APP", "refresh": "x"}
owner_svc.down.state["playlists"]["T9"] = {"plexId": "555"}
owner_svc.lists = lambda force=False: [{"id": "T9", "name": "Mine", "copyOf": None}, {"id": "T8", "name": "A copy", "copyOf": "100"}]


class Call:
    def __init__(self, body):
        h = app.Handler.__new__(app.Handler)
        h.uid, h.command, h.px = OWNER, "POST", px
        h.headers = {"Host": "x"}
        h._https = lambda: True
        h._body = lambda: json.loads(json.dumps(body))
        h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
        self.h = h

    def run(self, p):
        try:
            self.h._service_routes(owner_svc, p)
            return self.h.out
        except app.ApiError as e:
            return (e.status, str(e))


Call({"ids": ["100", "555"], "nightly": True, "machineId": px.machine_id}).run("/playlists")
is_("a Plex copy brought back can't be ticked to send to Tidal", app.auth.settings["tidal"]["playlists"], ["100"])
is_("Tidal's copy of a Plex playlist can't be ticked to bring back", Call({"ids": ["T8"]}).run("/from/playlists")[0], 400)
is_("nor something that isn't theirs", Call({"ids": ["NOPE"]}).run("/from/playlists")[0], 400)
st, out = Call({"ids": ["T9"], "nightly": False}).run("/from/playlists")
is_("their own: ticked", (st, out["playlists"], out["nightly"]), (200, ["T9"], False))

# ---------------------------------------------------------------- a YouTube song, found on Tidal to download
class FakeTidalApi:
    CAT = {"501": {"ratingKey": "501", "title": "Wandering Star", "artist": "Portishead", "album": "Dummy", "duration": 293000, "explicit": False, "albumArtist": "Portishead", "file": ""},
           "502": {"ratingKey": "502", "title": "Wandering Star", "artist": "Portishead", "album": "Roseland NYC Live", "duration": 300000, "explicit": False, "albumArtist": "Portishead", "file": ""}}

    def __init__(self):
        self.searches = 0

    def search(self, q):
        self.searches += 1
        words = set(q.lower().split())
        return [i for i, t in self.CAT.items() if words & set((t["title"] + " " + t["artist"]).lower().split())]

    def tracks(self, ids):
        return [dict(self.CAT[i]) for i in ids if i in self.CAT]


fake_td = FakeTidalApi()
signed = {"in": True}
owner_svc.signed_in = lambda: signed["in"]
owner_svc.connect = lambda: fake_td
app.may = lambda uid, what: uid == OWNER or (uid == "plex:2" and what == "tidal.download")


def tidarr(uid, body):
    h = app.Handler.__new__(app.Handler)
    h.uid, h.command = uid, "POST"
    h._body = lambda: json.loads(json.dumps(body))
    h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
    try:
        h._api_tidarr("/api/tidarr/match", {}, None)
        return h.out
    except app.ApiError as e:
        return (e.status, str(e))


st, out = tidarr("plex:2", {"title": "Wandering Star", "artist": "Portishead", "album": "Dummy", "duration": 293500})
is_("someone allowed to download: a YouTube song found surely on Tidal", (st, out["status"], out["id"]), (200, "auto", "501"))
n = fake_td.searches
tidarr("plex:2", {"title": "Wandering Star", "artist": "Portishead", "album": "Dummy", "duration": 293500})
is_("...looked up once (kept a day)", fake_td.searches, n)
st, out = tidarr("plex:2", {"title": "Wandering Star", "artist": "Portishead", "album": "Some Compilation", "duration": 250000})
is_("one only maybe on Tidal: not called sure", (st, out["status"] != "auto", len(out["cands"]) >= 1), (200, True, True))
st, out = tidarr("plex:2", {"title": "Nothing Like It", "artist": "Nobody", "album": "", "duration": 1000})
is_("one Tidal hasn't: none", (st, out["status"]), (200, "none"))
is_("someone not allowed to download: refused", tidarr("plex:3", {"title": "Wandering Star"})[0], 403)
is_("not a song: refused", tidarr("plex:2", {"title": ["x"]})[0], 400)
is_("...nor a silly length", tidarr("plex:2", {"title": "x", "duration": -5})[0], 400)
signed["in"] = False
is_("the owner not signed in to Tidal: said so", tidarr("plex:2", {"title": "Roads", "artist": "Portishead"})[0], 400)

# ---------------------------------------------------------------- held back (audit 2026-11-20)
# A sync that would take many songs out of the Plex copy at once waits for Sync Anyway (force); a service
# that lists songs but gives none changes nothing.
svc2 = FakeService()
d2 = downsync.DownSync(os.path.join(tmp, "held-down.json"), svc2)
px2 = svc2.px
FOUR = [S("S1", "Basura! Basura!", "Stephen Rippy", "Age of Empires II", 134), S("S2", "Its Tidal Name", "Someone", "Album", 200),
        S("S5", "Glory Box", "Portishead", "Dummy", 306), S("S6", "Roads", "Portishead", "Dummy", 305)]
svc2.playlists["H1"] = {"name": "Held", "songs": list(FOUR)}


def held_sync(force=False):
    d2._sync(["H1"], force)
    return d2.state["playlists"]["H1"]


hp = held_sync().get("plexId")
is_("held: the copy made with its four songs", px2.rks(hp) if hp else None, ["1", "2", "5", "6"])
svc2.playlists["H1"]["songs"] = FOUR[:3]
h = held_sync()
is_("one taken off on the service: done, not held", (px2.rks(hp), h.get("held"), h.get("error")), (["1", "2", "5"], None, None))
svc2.playlists["H1"]["songs"] = list(FOUR)
held_sync()
svc2.playlists["H1"]["songs"] = FOUR[:1]
h = held_sync()
is_("three of four taken off at once: held, nothing changed", (px2.rks(hp), (h.get("held") or {}).get("lose")), (["1", "2", "5", "6"], 3))
is_("...and it says so", str(h.get("error")).startswith("Held back"), True)
h = held_sync()
is_("...still held at the next sync", (px2.rks(hp), bool(h.get("held"))), (["1", "2", "5", "6"], True))
# (Sync Anyway is for what was shown: the service's list changed since, so more would go - held again, with the
# new count, follow-up audit 2026-11-20)
shown = dict(h["held"])            # (what the page was showing when Sync Anyway is pressed)
svc2.playlists["H1"]["songs"] = []
h = held_sync(force=shown)
is_("Sync Anyway for 3, when it would now take 4: held again", (px2.rks(hp), (h.get("held") or {}).get("lose")), (["1", "2", "5", "6"], 4))
svc2.playlists["H1"]["songs"] = FOUR[3:]
h = held_sync(force=shown)
is_("...or 3 again, but other songs than the ones shown: held again", (px2.rks(hp), (h.get("held") or {}).get("lose")), (["1", "2", "5", "6"], 3))
svc2.playlists["H1"]["songs"] = FOUR[:1]
held_sync()
h = held_sync(force=shown)
is_("Sync Anyway: done", (px2.rks(hp), h.get("held"), h.get("error")), (["1"], None, None))
real_tracks = svc2.playlist_tracks
svc2.playlist_tracks = lambda sid: []
h = held_sync()
is_("the service listing a song but giving none: nothing changed", (px2.rks(hp), "gave no songs" in str(h.get("error"))), (["1"], True))
svc2.playlist_tracks = real_tracks
svc2.playlists["H1"]["songs"] = []
h = held_sync()
is_("every song taken off: held, even one", (px2.rks(hp), bool(h.get("held"))), (["1"], True))
shown = dict(h["held"])
h = held_sync(force=True)
is_("Sync Anyway with no note of what was shown (an older page): held again", (px2.rks(hp), bool(h.get("held"))), (["1"], True))
h = held_sync(force=shown)
is_("...and with it, Sync Anyway does it", px2.rks(hp), [])

# ---------------------------------------------------------------- no sync is let in while the server's being changed
app._switching = True
try:
    d2.sync(["H1"])
    bad.append("a sync asked for while the Plex server is being changed: should have been turned away")
except app.ApiError as e:
    is_("a sync asked for while the Plex server is being changed: turned away", e.status, 409)
finally:
    app._switching = False

# ---------------------------------------------------------------- the Plex server changed mid-sync (follow-up audit)
svc3 = FakeService()
d3 = downsync.DownSync(os.path.join(tmp, "switch-down.json"), svc3)
svc3.playlists["W1"] = {"name": "Switched", "songs": list(FOUR)}
make3 = svc3.px.create_playlist


def create_then_switch(title, rks):
    pid3 = make3(title, rks)
    d3.forget_plex("server-test")        # (another server chosen while Plex was making the copy)
    d3.choose({"id": "new-machine-pick", "ratingKey": None})
    return pid3


svc3.px.create_playlist = create_then_switch
d3._sync(["W1"])
r3 = d3.state["playlists"]["W1"]
is_("the server changed while a copy was being made: the old server's copy isn't kept as this one's",
    (r3.get("plexId"), bool(r3.get("error"))), (None, True))
is_("...nor in the file, after a restart",
    downsync.DownSync(os.path.join(tmp, "switch-down.json"), svc3).state["playlists"]["W1"].get("plexId"), None)
is_("the new machine's choice survives completion and restart",
    downsync.DownSync(d3.path, svc3).state["picks"], {"new-machine-pick": None})
prev3 = downsync.jsonstore.load(os.path.join(tmp, "switch-down.json.prev"), {}) or {}
is_("...and the copy before hasn't got it either", [r.get("plexId") for r in (prev3.get("playlists") or {}).values() if r.get("plexId")], [])

# ---------------------------------------------------------------- Download Missing (app.sync_download, 2026-11-30)
# Stand-ins for Tidarr and yt-dlp: nothing is downloaded, only what would be asked for is kept.
import ytdl  # noqa: E402
svc4 = FakeService()
d4 = downsync.DownSync(os.path.join(tmp, "get-down.json"), svc4)
svc4.down = d4
LIB4 = TRACKS[:6]                                   # (songs 1-6, as at the top)
app._lib.update(lib=matcher.Library(LIB4), loadedAt=100)
grants, tidarr_key, asked_tidarr, asked_ytdl = {"tidal.download", "ytm.download"}, ["k"], [], []
_may, _cfg, _tdl, _job = app.may, app.tidarr_cfg, app.tidarr_download, app.ytdl_job
app.may = lambda uid, what: what in grants
app.tidarr_cfg = lambda: {"key": tidarr_key[0]}


tidarr_says = {}        # (what the stand-in answers besides: "states", "repeats")


def fake_tidarr(items, force=False, by=None):
    asked_tidarr.append([x["id"] for x in items])
    return {"queued": len(items), "already": 0, "states": {}, "repeats": [], **tidarr_says}


class FakeJob:
    fail = None

    def request(self, songs, again=False, look=False):
        if self.fail:
            raise ytdl.DownloadError(self.fail, 409)
        asked_ytdl.append(([dict(s) for s in songs], look))
        return {"queued": len(songs), "already": 0, "states": {}}


job = FakeJob()
app.tidarr_download, app.ytdl_job = fake_tidarr, lambda: job
try:
    svc4.playlists["T4"] = {"name": "To Get", "songs": [
        S("1001", "Basura! Basura!", "Stephen Rippy", "Age of Empires II", 134),   # in the library: never downloaded
        S("3003", "Wandering Star", "Portishead", "Some Compilation", 250),        # to review: not downloaded
        S("8008", "Fresh Download", "Newer Band", "Fresh Album", 190),             # not in the library: downloaded
        S("9009", "Gone", "Whoever", "Whatever", 100, unavailable=True)]}         # Tidal won't play it
    svc4.save(fromService=["T4"])
    d4._sync(["T4"]); d4.save()
    pid4 = d4.state["playlists"]["T4"]["plexId"]
    r = app.sync_download(OWNER, svc4, "from", "T4", ["1001", "3003", "8008", "9009", "4242"])
    is_("Download Missing (Tidal): only the song not in the library goes to Tidarr", asked_tidarr, [["8008"]])
    is_("...the rest skipped (in the library, to review, unplayable, not on the playlist)", (r["asked"], r["skipped"], r["waits"]), (1, 4, True))
    rec = d4.state["playlists"]["T4"]
    is_("...and the copy waits for it, counted", (bool(rec.get("waiting")), rec.get("getting")), (True, ["8008"]))
    is_("...shown on the page (status)", d4.status()["results"]["T4"].get("getting"), ["8008"])
    d4._sync(["T4"]); d4.save()
    is_("still not in the library: still on the way", d4.state["playlists"]["T4"].get("getting"), ["8008"])
    # it arrives: in its place, and no longer counted
    app._lib.update(lib=matcher.Library(LIB4 + [T("8", "Fresh Download", "Newer Band", "Fresh Album", 190)]), loadedAt=101)
    d4._sync(["T4"]); d4.save()
    is_("once in the library: in the Plex copy, where it is on Tidal", svc4.px.rks(pid4), ["1", "8"])
    is_("...and nothing on the way any more", (d4.state["playlists"]["T4"].get("getting"), d4.state["playlists"]["T4"].get("waiting")), (None, None))
    asked_tidarr.clear()
    r = app.sync_download(OWNER, svc4, "from", "T4", ["8008"])
    is_("a song in the library now is never downloaded again", (asked_tidarr, r["asked"]), ([], 0))

    # (review 5 Dec 2026) one Tidarr lists as finished and left out as a repeat: on its way only if it finished
    # lately (Plex may not have read it in). Finished days ago and still not in the library: it isn't coming
    svc4.playlists["T4"]["songs"] += [S("8101", "Just Done", "Newer Band", "Fresh Album", 200), S("8102", "Done Days Ago", "Newer Band", "Fresh Album", 201)]
    d4._sync(["T4"]); d4.save()
    tidarr_says.update(states={"8101": "finished", "8102": "finished"},
                       repeats=[{"id": "8101", "kind": "track", "at": time.time() - 60}, {"id": "8102", "kind": "track", "at": time.time() - 3 * 86400}])
    r = app.sync_download(OWNER, svc4, "from", "T4", ["8101", "8102"])
    is_("finished in Tidarr a minute ago: on its way; finished days ago: not counted as coming", d4.state["playlists"]["T4"].get("getting"), ["8101"])
    tidarr_says.clear()
    svc4.playlists["T4"]["songs"] = svc4.playlists["T4"]["songs"][:-2]
    d4.state["playlists"]["T4"].pop("getting", None); d4.state["playlists"]["T4"].pop("waiting", None)
    d4._sync(["T4"]); d4.save()

    # who may: as Settings › People says, nobody new
    for what, setup in (("no Tidal Download grant", lambda: grants.discard("tidal.download")),
                        ("Tidarr not set up", lambda: (grants.add("tidal.download"), tidarr_key.__setitem__(0, "")))):
        setup()
        try:
            app.sync_download(OWNER, svc4, "from", "T4", ["8008"])
            bad.append(f"{what}: should have been refused")
        except app.ApiError as e:
            is_(f"{what}: refused", e.status, 403)
    tidarr_key[0] = "k"
    for what, ids in (("too many at once", [str(i) for i in range(201)]), ("not a list", "8008"), ("none", [])):
        try:
            app.sync_download(OWNER, svc4, "from", "T4", ids)
            bad.append(f"{what}: should have been refused")
        except app.ApiError as e:
            is_(f"{what}: refused", e.status, 400)
    svc4.key = "spotify"
    try:
        app.sync_download(OWNER, svc4, "from", "T4", ["8008"])
        bad.append("Spotify: should have been refused (nothing to download it with)")
    except app.ApiError as e:
        is_("Spotify: refused", e.status, 400)

    # YouTube Music: its own version, with yt-dlp
    svc4.key, svc4.name = "ytm", "YouTube Music"
    svc4.playlists["Y1"] = {"name": "From YouTube", "songs": [
        S("GlryBoxVid1", "Glory Box", "Portishead", "Dummy", 306),                 # in the library
        S("LonelySing1", "Lonely Single", "Solo Act", "", 200),                     # not in it, and no album
        S("Wndrng-Str1", "Wandering Star", "Portishead", "Some Compilation", 250)]}  # to review
    svc4.save(fromService=["T4", "Y1"])
    d4._sync(["Y1"]); d4.save()
    r = app.sync_download(OWNER, svc4, "from", "Y1", ["GlryBoxVid1", "LonelySing1", "Wndrng-Str1"])
    is_("Download Missing (YouTube Music): only the missing one to yt-dlp, with its details",
        [[{k: s.get(k) for k in ("id", "title", "artist", "album", "duration")} for s in songs] for songs, _ in asked_ytdl],
        [[{"id": "LonelySing1", "title": "Lonely Single", "artist": "Solo Act", "album": "", "duration": 200000}]])
    is_("...Plex asked to look again if it's been downloaded before", asked_ytdl[0][1], True)
    is_("...the rest skipped", (r["asked"], r["skipped"]), (1, 2))
    is_("...the tags it's filed with kept (an album-less song under its own title)",
        {k: d4.state["fetched"]["LonelySing1"][k] for k in ("title", "album")}, {"title": "Lonely Single", "album": "Lonely Single"})
    is_("...and the copy waits for it", d4.state["playlists"]["Y1"].get("getting"), ["LonelySing1"])
    grants.discard("ytm.download")
    try:
        app.sync_download(OWNER, svc4, "from", "Y1", ["LonelySing1"])
        bad.append("no YouTube Music Download grant: should have been refused")
    except app.ApiError as e:
        is_("no YouTube Music Download grant: refused", e.status, 403)
    grants.add("ytm.download")
    job.fail = "yt-dlp isn't installed yet"
    try:
        app.sync_download(OWNER, svc4, "from", "Y1", ["LonelySing1"])
        bad.append("yt-dlp not there: should have been said")
    except app.ApiError as e:
        is_("yt-dlp not there: said", (e.status, "yt-dlp" in str(e)), (409, True))
    job.fail = None
    # the file as yt-dlp tagged it arrives: the playlist's entry picks it up
    app._lib.update(lib=matcher.Library(LIB4 + [T("9", "Lonely Single", "Solo Act", "Lonely Single", 200)]), loadedAt=102)
    d4._sync(["Y1"]); d4.save()
    rows4 = {x["id"]: x for x in d4.songs("Y1")["songs"]}
    is_("the downloaded file goes in the copy", (rows4["LonelySing1"]["state"], (rows4["LonelySing1"].get("lib") or {}).get("ratingKey")), ("in", "9"))
    is_("...and isn't on the way any more", d4.state["playlists"]["Y1"].get("getting"), None)
    # the kept tags are matched as strictly as the entry itself: only that file, never one merely like it
    d4.note_fetched({"TaggedOnly1": {"title": "Tagged Title", "artist": "Solo Act", "album": "Tagged Album", "duration": 210000}})
    app._lib.update(lib=matcher.Library(LIB4 + [T("10", "Tagged Title", "Solo Act", "Tagged Album", 210)]), loadedAt=103)
    m = d4.match(S("TaggedOnly1", "Its Playlist Name", "Solo Act", "", 210), app._lib["lib"], {})
    is_("a download filed under other tags: found by them", (m["state"], m.get("rk")), ("in", "10"))
    m = d4.match(S("NotFetched1", "Its Playlist Name", "Solo Act", "", 210), app._lib["lib"], {})
    is_("...and a song not downloaded from here isn't", m["state"], "none")
finally:
    app.may, app.tidarr_cfg, app.tidarr_download, app.ytdl_job = _may, _cfg, _tdl, _job

print("downsync ok" if not bad else "FAILED:\n" + "\n".join(bad))
sys.exit(1 if bad else 0)
