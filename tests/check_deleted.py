"""Offline: deleting songs from the library (deleted.py, 2026-12-19): the server owner's only, files moved to a trash
folder in the music folder and put back from it, out of the owner's playlists (and back in their places), and what
the syncs and the downloads do about it: Both Ways takes it off the service, Back to Plex takes it off the service's
playlist once, Find Missing Songs never downloads it again by itself.

The real app.py (its routes over HTTP, apply_changes, _load_library), deleted.py, twoway.py, downsync.py,
findmissing.py and tidal.Backup, against a stand-in Plex and Tidal and a made-up music folder, all in a temporary
folder: no network, no real Plex, service or music. Run from the StormAmp folder:  python -I tests/check_deleted.py
"""
import json
import os
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
import auth  # noqa: E402
import deleted  # noqa: E402
import downsync  # noqa: E402
import findmissing  # noqa: E402
import tidal  # noqa: E402
import twoway  # noqa: E402
from auth import OWNER  # noqa: E402
from plex import PlexError  # noqa: E402

bad = []
sys.stdout.reconfigure(errors="replace")


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


tmp = tempfile.mkdtemp(prefix="stormamp-deleted-")
MUSIC, PLEXROOT = os.path.join(tmp, "Music"), "/data/music"
NAMES = {1: ("Amber Road", "Kestrel Band"), 2: ("Basalt Sky", "Kestrel Band"), 3: ("Cobalt Dream", "Harbor Lights"),
         4: ("Dune Walker", "Harbor Lights"), 5: ("Ember Falls", "Juniper Quartet"), 6: ("Fjord Song", "Lagoon Club"),
         7: ("Garnet Heart", "Marble Arch"), 8: ("Indigo Night", "Nebula Nine"), 9: ("Onyx Mirror", "Prairie Sons"),
         10: ("Quartz Garden", "Raven Choir"), 11: ("Sierra Morning", "Tundra Folk"), 12: ("Umber Lane", "Velvet Hour")}


def here(p):
    return os.path.join(MUSIC, *p[len(PLEXROOT) + 1:].split("/"))


class FakePlex:
    """Plex: a library of the files that are there, playlists of its songs, and folder scans that (as Plex with "Empty
    trash automatically" on) drop a song whose file has gone, and add one that's come back under a new number."""
    machine_id, _token = "fixture-plex", "x"

    def __init__(self):
        self.lists, self.n, self.songs, self.scans, self.keeps, self.next, self.known = {}, 0, {}, [], False, 500, {}

    def add(self, rk, title, artist, album, secs, *names):
        folder = os.path.join(MUSIC, artist, album)
        os.makedirs(folder, exist_ok=True)
        files = []
        for n in names or (f"{title}.flac",):
            with open(os.path.join(folder, n), "wb") as f:
                f.write(f"{title} by {artist} ({n})".encode() * 20)
            files.append(f"{PLEXROOT}/{artist}/{album}/{n}")
        self.songs[rk] = {"ratingKey": rk, "title": title, "artist": artist, "albumArtist": artist, "album": album,
                          "duration": secs * 1000, "file": files[0], "files": files, "albumKey": "al-" + album, "artistKey": "ar-" + artist}

    def cache(self):
        """The library as StormAmp last read it, into its kept copy."""
        ts = [{k: v for k, v in t.items() if k != "files"} for t in self.songs.values()]
        al = {t["albumKey"]: {"key": t["albumKey"], "title": t["album"], "artist": t["artist"], "artistKey": t["artistKey"], "year": 2020} for t in ts}
        ar = {t["artistKey"]: {"key": t["artistKey"], "title": t["artist"], "sort": t["artist"]} for t in ts}
        os.makedirs(os.path.dirname(app.CACHE), exist_ok=True)
        with open(app.CACHE, "w", encoding="utf-8") as f:
            json.dump({"version": app.CACHE_VERSION, "machineId": self.machine_id, "tracks": ts, "artists": list(ar.values()),
                       "albums": list(al.values()), "marks": {}, "loadedAt": time.time()}, f)

    def as_user(self, token):
        return self

    def music_sections(self):
        return [{"key": "1", "title": "Music", "paths": [PLEXROOT]}]

    def files_of(self, rks):
        return {rk: list(self.songs[rk]["files"]) for rk in rks if rk in self.songs}

    def has_item(self, rk):
        return rk in self.songs

    def scan_folder(self, sec, path):
        self.scans.append((sec, path))

    def settle(self):
        """The scan done, and StormAmp's library read again."""
        for rk, t in list(self.songs.items()):
            if not self.keeps and not any(os.path.isfile(here(f)) for f in t["files"]):
                self.known[t["file"]] = t
                del self.songs[rk]
                for p in self.lists.values():
                    p["items"] = [x for x in p["items"] if x[1] != rk]
        for f, t in list(self.known.items()):
            if os.path.isfile(here(f)) and not any(f in s["files"] for s in self.songs.values()):
                self.next += 1
                self.songs[str(self.next)] = {**t, "ratingKey": str(self.next)}
        self.cache()
        app._load_library()

    def playlists(self):
        return [{"id": k, "title": v["title"], "smart": False} for k, v in self.lists.items()]

    def playlist(self, pid):
        if pid not in self.lists:
            raise PlexError("Not found", 404)
        return {"id": pid, "title": self.lists[pid]["title"], "smart": False, "summary": self.lists[pid]["summary"]}

    def playlist_items(self, pid):
        if pid not in self.lists:
            raise PlexError("Not found", 404)
        return [{**{"title": "", "artist": "", "album": "", "duration": 0, "file": ""},
                 **{k: v for k, v in self.songs.get(rk, {}).items() if k != "files"}, "ratingKey": rk, "itemId": iid}
                for iid, rk in self.lists[pid]["items"]]

    def _item(self, rk):
        self.n += 1
        return (f"i{self.n}", str(rk))

    def make(self, title, rks):
        self.n += 1
        pid = str(100 + self.n)
        self.lists[pid] = {"title": title, "summary": "", "items": [self._item(rk) for rk in rks]}
        return pid

    create_playlist = make

    def add_items(self, pid, rks):
        self.lists[pid]["items"] += [self._item(rk) for rk in rks]

    def remove_item(self, pid, iid):
        self.lists[pid]["items"] = [x for x in self.lists[pid]["items"] if x[0] != iid]

    def move_item(self, pid, iid, after=None):
        items = self.lists[pid]["items"]
        x = next(i for i in items if i[0] == iid)
        items.remove(x)
        items.insert(0 if after is None else next(n for n, i in enumerate(items) if i[0] == after) + 1, x)

    def rename_playlist(self, pid, title):
        self.lists[pid]["title"] = title

    def set_summary(self, pid, s):
        self.lists[pid]["summary"] = s

    def names(self, pid):
        return [NUM.get(self.songs.get(rk, {}).get("title"), rk) if rk != "21" else "copy" for _, rk in self.lists[pid]["items"]]


NUM = {t: n for n, (t, _) in NAMES.items()}
CAT = {str(1000 + n): {"ratingKey": str(1000 + n), "title": t, "artist": a, "albumArtist": a, "album": f"Album {n}",
                       "duration": (180 + n) * 1000, "explicit": False, "atmos": False, "file": ""} for n, (t, a) in NAMES.items()}


class FakeTidal:
    """Playlists in memory, as tidal.Tidal's calls answer (as check_twoway.py's)."""
    def __init__(self):
        self.lists, self.n, self.refuse = {}, 0, False

    def search(self, q):
        words = set(q.lower().split())
        return [i for i, t in CAT.items() if words & set((t["title"] + " " + t["artist"]).lower().split())]

    def tracks(self, ids):
        return [dict(CAT[i]) for i in ids if i in CAT]

    def create_playlist(self, name, desc):
        self.n += 1
        self.lists[f"T{self.n}"] = {"name": name, "desc": desc, "items": []}
        return f"T{self.n}"

    def update_playlist(self, pid, name, desc):
        self.lists[pid].update(name=name, desc=desc)

    def playlist(self, pid):
        p = self.lists.get(pid)
        return {"id": pid, "name": p["name"], "description": p["desc"]} if p else None

    def items(self, pid):
        return [dict(x) for x in self.lists[pid]["items"]]

    def playlist_tracks(self, pid):
        return [dict(CAT[x["id"]]) for x in self.lists[pid]["items"]]

    def _item(self, i):
        self.n += 1
        return {"type": "tracks", "id": i, "itemId": f"u{self.n}"}

    def add(self, pid, ids, swapped=None):
        self.lists[pid]["items"] += [self._item(i) for i in ids]
        return []

    def remove(self, pid, items):
        if self.refuse:
            raise tidal.TidalError("Tidal said no", 403)
        gone = {x["itemId"] for x in items}
        self.lists[pid]["items"] = [x for x in self.lists[pid]["items"] if x["itemId"] not in gone]

    def move(self, pid, items, before=None):
        cur, ids = self.lists[pid]["items"], [y["itemId"] for y in items]
        sel = sorted([x for x in cur if x["itemId"] in ids], key=lambda x: ids.index(x["itemId"]))
        rest = [x for x in cur if x not in sel]
        at = next(i for i, x in enumerate(rest) if x["itemId"] == before) if before else len(rest)
        self.lists[pid]["items"] = rest[:at] + sel + rest[at:]

    def make(self, name, ns):
        pid = self.create_playlist(name, "")
        self.lists[pid]["items"] = [self._item(str(1000 + n)) for n in ns]
        return pid

    def ns(self, pid):
        return [int(x["id"]) - 1000 for x in self.lists[pid]["items"]]


class FakeService:
    key, name = "tidal", "Tidal"

    def __init__(self, uid, tag, px):
        self.uid, self.px, self.td, self.config, self.syncing, self.all_running = uid, px, FakeTidal(), {}, False, False
        self.backup = tidal.Backup(os.path.join(tmp, f"{tag}.json"), self.connect, self.plex, self.name)
        self.backup.READBACK_PAUSE = 0.05
        downsync.app = twoway.app = findmissing.app = app
        self.down = downsync.DownSync(os.path.join(tmp, f"{tag}-down.json"), self)
        self.both = twoway.TwoWay(os.path.join(tmp, f"{tag}-both.json"), self)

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
        return self.td

    def one_side_gone(self, how, side, title=None):
        bad.append(f"a side was taken for deleted: {how} {side}")

    def lists(self, force=False, strict=False):
        return [{"id": k, "name": v["name"], "description": v["desc"], "count": len(v["items"]), "copyOf": None} for k, v in self.td.lists.items()]


px = FakePlex()
for n, (t, a) in NAMES.items():
    px.add(str(n), t, a, f"Album {n}", 180 + n)
px.add("21", "Cobalt Dream", "Harbor Lights", "Best Of", 183, "Cobalt Dream.m4a")       # another copy of song 3
px.add("22", "Two Files", "Velvet Hour", "Album 12", 200, "Two Files.flac", "Two Files.mp3")
with open(os.path.join(MUSIC, "Kestrel Band", "Album 1", "Amber Road.lrc"), "w") as f:
    f.write("[00:01.00] words")
with open(os.path.join(MUSIC, "Kestrel Band", "Album 1", "cover.jpg"), "w") as f:
    f.write("art")

app.plex = px
app.map_path = lambda p: MUSIC if p == PLEXROOT else here(p)
app.hidden_duplicates = lambda pid, items: []
app.snapshot_dir = lambda uid: os.path.join(tmp, "snapshots")
svc = FakeService(None, "tidal", px)
svc.save(bothGuard={"share": 100, "songs": 10000})
app.SERVICES = {"tidal": svc}
app.tidal_for = lambda uid: svc if uid in (None, OWNER) else None
app.ytm_for = app.spotify_for = lambda uid: None
STATE = os.path.join(tmp, "deleted-songs.json")
D = app.dsongs = deleted.Deleted(STATE)
px.cache()
app._load_library()
is_("the made-up library is read", len(app.library().tracks), 14)
app.library_again = lambda: app._load_library(touched=True)     # (the real one, without its thread)


def wait():
    for _ in range(400):
        if D.job and D.job["state"] != "running" and D._work.acquire(blocking=False):
            D._work.release()
            return D.job
        time.sleep(0.02)
    bad.append("a delete never finished")
    return D.job


def K(n):
    """Song n's number in Plex now."""
    return next((k for k, s in px.songs.items() if s["title"] == NAMES[n][0] and s["album"] != "Best Of"), None)


def rm(*rks, swap=False):
    rks = [str(r) for r in rks]
    D.start(rks, D.look(rks)["sig"], swap)
    j = wait()
    if j["state"] != "done" or j["failed"] or j["notes"]:
        bad.append(f"deleting {rks}: {j}")
    return [x["id"] for x in j["deleted"]]


def back(ids):
    r = D.put_back(ids)
    for x in D.state["items"]:
        x["returnAt"] = 0           # (SETTLE's wait, skipped)
    px.settle()
    D.tick()
    return r


def entry(i):
    return next(x for x in D.state["items"] if x["id"] == i)


def refused(what, status, fn):
    try:
        fn()
    except deleted.DeleteError as e:
        is_(what, e.status, status)
    else:
        bad.append(f"{what}: should have been refused")


def path_of(rk):
    return here(px.songs[str(rk)]["file"])


# ---------------------------------------------------------------- what would go, and only that
p1 = px.make("Road Trip", [1, 2, 3, 4, 5])
p2 = px.make("Just The One", [2])
d = D.look(["2", "4"])
is_("what would go", (d["count"], d["files"], d["keep"], [s["title"] for s in d["songs"]]), (2, 2, 30, ["Basalt Sky", "Dune Walker"]))
is_("...and the playlists they're in", {p["title"]: p["rks"] for p in d["playlists"]}, {"Road Trip": ["2", "4"], "Just The One": ["2"]})
is_("looking changes nothing", (os.path.isfile(path_of(2)), px.names(p1), D.state["items"]), (True, [1, 2, 3, 4, 5], []))
refused("no sig", 409, lambda: D.start(["2"], None, False))
refused("another song's sig", 409, lambda: D.start(["1"], d["sig"], False))
px.lists[p2]["items"].append(px._item("4"))
refused("a playlist changed since it was shown", 409, lambda: D.start(["2", "4"], d["sig"], False))
px.lists[p2]["items"].pop()
for junk in (None, [], "2", [None], ["../2"], [True], ["2"] * 3 + [{}], [str(x) for x in range(1, 600)]):
    refused(f"not songs: {str(junk)[:30]}", 400, lambda: D.look(junk))
is_("a song that isn't in the library is said", D.look(["999"])["songs"][0]["error"], "It isn't in the library any more")
refused("...and can't be deleted", 409, lambda: D.start(["999"], D.look(["999"])["sig"], False))
is_("nothing was moved by any of those", (D.state["items"], os.path.exists(os.path.join(MUSIC, deleted.HOLD))), ([], False))

# ---------------------------------------------------------------- deleting: moved, not destroyed
with open(path_of(1), "rb") as f:
    was = f.read()
at = [path_of(1), path_of(2), path_of(4)]
lrc = at[0][:-5] + ".lrc"
ids = rm(1, 2, 4)
is_("their files are gone from where they were", [os.path.exists(x) for x in at], [False] * 3)
with open(entry(ids[0])["files"][0]["now"], "rb") as f:
    is_("...and kept in the trash, unchanged", f.read(), was)
is_("the lyrics go with it", (len(entry(ids[0])["files"]), os.path.exists(lrc)), (2, False))
is_("the album's cover stays", os.path.exists(os.path.join(os.path.dirname(at[0]), "cover.jpg")), True)
with open(os.path.join(MUSIC, deleted.HOLD, ".plexignore")) as f:
    is_("the trash is hidden from Plex", f.read(), "*\n")
is_("out of every playlist of the owner's", (px.names(p1), px.names(p2)), ([3, 5], []))
is_("Plex was asked to look at their folders only", sorted(px.scans), sorted([("1", f"{PLEXROOT}/{NAMES[n][1]}/Album {n}") for n in (1, 2, 4)]))
is_("gone from StormAmp's library at once, before Plex notices", ("1" in px.songs, [bool(app.library().get(str(n))) for n in (1, 2, 3, 4)]),
    (True, [False, False, True, False]))
is_("...with the artist that has nothing else", [a["title"] for a in app.browser().artist_list() if a["title"] in ("Kestrel Band", "Harbor Lights")],
    ["Harbor Lights"])
is_("the playlist watch doesn't list them for the owner", (D.knows("1", OWNER), D.knows("1", "plex:7"), D.knows("5", OWNER)), (True, False, False))
px.settle()
is_("as after Plex has", [bool(app.library().get(str(n))) for n in (1, 2, 3, 4)], [False, False, True, False])
v = D.view()
is_("the Deleted Songs page", (sorted(x["title"] for x in v["items"]), {x["state"] for x in v["items"]}, v["keep"]),
    (["Amber Road", "Basalt Sky", "Dune Walker"], {"trash"}, 30))

is_("...known as deleted together (an album's songs are one row there)", (len({x["go"] for x in v["items"]}), bool(v["items"][0]["go"])), (1, True))

# ---------------------------------------------------------------- put back: the files, and their places
r = back(ids)
is_("put back", (r["back"], r["failed"], [os.path.exists(x) for x in at]), (3, [], [True] * 3))
with open(at[0], "rb") as f:
    is_("...unchanged, its lyrics too", (f.read() == was, os.path.exists(lrc)), (True, True))
is_("...in their playlists again, where they were, under Plex's new numbers", (px.names(p1), px.names(p2), K(1) != "1"), ([1, 2, 3, 4, 5], [2], True))
is_("...and off the page", D.view()["items"], [])
is_("their trash folders are gone", sorted(os.listdir(os.path.join(MUSIC, deleted.HOLD))), [".plexignore"])
is_("...and the playlist watch still knows their old numbers", D.knows("1", OWNER), True)
refused("put back twice", 404, lambda: D.put_back(ids))

# neighbours, put back one at a time, the later one first
a, b = rm(K(2), K(3))
px.settle()
back([b])
back([a])
is_("neighbours put back in the other order: right places all the same", px.names(p1), [1, 2, 3, 4, 5])

# something in its place
i, = rm(K(5))
px.settle()
five = entry(i)["files"][0]
with open(five["was"], "wb") as f:
    f.write(b"another file")
r = D.put_back([i])
with open(five["was"], "rb") as f:
    is_("a file with its name there now: never written over", (r["back"], len(r["failed"]), f.read(), os.path.isfile(five["now"])),
        (0, 1, b"another file", True))
os.remove(five["was"])
back([i])
is_("(and put back once it's clear)", (os.path.isfile(five["was"]), px.names(p1)), (True, [1, 2, 3, 4, 5]))

# ---------------------------------------------------------------- a song with two files; a file in use
i, = rm(22)
is_("a song with two files: both go", (len(entry(i)["files"]), all(os.path.isfile(f["now"]) for f in entry(i)["files"])), (2, True))
px.settle()
back([i])
two = next(k for k, s in px.songs.items() if s["title"] == "Two Files")
real = os.rename


def stuck(a, b):
    if a.endswith("Two Files.mp3"):
        raise PermissionError(13, "in use")
    return real(a, b)


os.rename = stuck
n = len(D.state["items"])
D.start([two, K(6)], D.look([two, K(6)])["sig"], False)
j = wait()
os.rename = real
is_("one that's in use stays whole, in its place; the others go", (len(j["failed"]), "may be playing" in j["failed"][0]["error"],
    [os.path.isfile(here(f)) for f in px.songs[two]["files"]], [x["title"] for x in j["deleted"]], len(D.state["items"]) - n), (1, True, [True, True], ["Fjord Song"], 1))
px.settle()
back([j["deleted"][0]["id"]])

# ---------------------------------------------------------------- slow playlists: gone from the library first, and the next delete waits
# (19 Dec 2026: the owner's first deletes. The file went in a second, but the song stayed on screen while its playlists
# were seen to, up to 40 s, and a second song deleted meanwhile was refused)
gate, slow = threading.Event(), D._from_playlists
D._from_playlists = lambda e, j: (gate.wait(20), slow(e, j))
a, b_ = K(4), K(6)
sa, sb = D.look([a])["sig"], D.look([b_])["sig"]
j1 = D.start([a], sa, False)
for _ in range(200):
    if D.view()["job"]["moved"] and not app._lib["loading"] and not app.library().get(a):
        break
    time.sleep(0.02)
is_("while its playlists are seen to, it's off the library already", (D.view()["job"]["state"], D.view()["job"]["moved"], app.library().get(a)), ("running", True, None))
j2, j3 = D.start([b_], sb, False), D.start([a], sa, False)
by = lambda j: next(x for x in D.view()["jobs"] if x["id"] == j["id"])
is_("another one deleted meanwhile waits its turn", (by(j2)["state"], by(j2)["step"], os.path.isfile(path_of(b_))), ("running", "Waiting for the delete before it", True))
gate.set()
for _ in range(600):
    if all(by(x)["state"] != "running" for x in (j1, j2, j3)):
        break
    time.sleep(0.02)
is_("...then goes", (by(j1)["state"], by(j2)["state"], [x["rk"] for x in by(j2)["deleted"]]), ("done", "done", [b_]))
is_("...and the same song asked for twice goes once, and says so", (by(j3)["state"], by(j3)["deleted"], bool(by(j3)["error"])), ("failed", [], True))
D._from_playlists = slow
px.settle()
back([x["id"] for j in (j1, j2) for x in by(j)["deleted"]])

# ---------------------------------------------------------------- another copy takes its place
k3 = K(3)
is_("the other copy is found", (D.look([k3])["songs"][0]["copy"] or {}).get("rk"), "21")
i, = rm(k3, swap=True)
is_("...and takes its place in the playlist", px.names(p1), [1, 2, "copy", 4, 5])
is_("...so nothing is taken off anywhere", D.taken_out(k3, None), False)
px.settle()
back([i])
is_("(put back: the playlist stays with the copy)", px.names(p1), [1, 2, "copy", 4, 5])

# ---------------------------------------------------------------- Both Ways: off the service too, and only the owner's
td, both = svc.td, svc.both


def sync_both(s, lid):
    s.both._sync([lid], False)
    s.both.save()
    L = s.both.links[lid]
    if L.get("error") or L.get("held"):
        bad.append(f"Both Ways didn't sync: {L.get('error')} {L.get('held')}")
    return L


q = px.make("Both", [7, 8, 9, 10, 11])
lid = both.link(plex_id=q)
s1 = sync_both(svc, lid)["svcId"]
is_("(both sides as one)", td.ns(s1), [7, 8, 9, 10, 11])
is_("said before deleting", [(x["service"], x["how"], x["name"]) for x in D.look(["8"])["synced"]], [("Tidal", "both", "Both")])
other = FakeService("plex:7", "friend", FakePlex())         # (a friend, with the same library and their own Both Ways)
other.px.songs = px.songs
other.save(bothGuard={"share": 100, "songs": 10000})
q7 = other.px.make("Theirs", [7, 8, 9, 10])
lid7 = other.both.link(plex_id=q7)
s7 = sync_both(other, lid7)["svcId"]
i, = rm(8)
px.settle()
other.px.lists[q7]["items"] = [x for x in other.px.lists[q7]["items"] if x[1] != "8"]     # (Plex drops it from theirs)
sync_both(svc, lid)
is_("deleted: off Tidal at the next sync", (px.names(q), td.ns(s1)), ([7, 9, 10, 11], [7, 9, 10, 11]))
sync_both(other, lid7)
is_("...never off anyone else's", other.td.ns(s7), [7, 8, 9, 10])
back([i])
is_("put back: in the playlist again", px.names(q), [7, 8, 9, 10, 11])
sync_both(svc, lid)
is_("...and on Tidal again at the next sync", td.ns(s1), [7, 8, 9, 10, 11])
i, = rm(9)
px.settle()
back([i])
sync_both(svc, lid)
is_("put back before a sync: still on Tidal, once", (td.ns(s1), px.names(q)), ([7, 8, 9, 10, 11], [7, 8, 9, 10, 11]))

# ---------------------------------------------------------------- Back to Plex: off the service's playlist, once
s2 = td.make("From Tidal", [10, 11, 12])
svc.save(fromService=[s2])


def sync_down():
    svc.down._sync([s2])
    svc.down.save()
    return svc.down.state["playlists"][s2]


def off():
    return [o["state"] for x in D.view()["items"] for o in x["off"]]


r2 = sync_down()
is_("(brought back)", px.names(r2["plexId"]), [10, 11, 12])
is_("said before deleting too", [(x["how"], x["name"]) for x in D.look(["12"])["synced"]], [("back", "From Tidal")])
i12, = rm(12)
px.settle()
is_("to come off", off(), ["due"])
sync_down()
is_("off Tidal's playlist at its next sync", (td.ns(s2), px.names(r2["plexId"]), off()), ([10, 11], [10, 11], ["off"]))
td.add(s2, ["1012"])
sync_down()
is_("...only the once: added there again by hand, it stays", td.ns(s2), [10, 11, 12])
is_("...and isn't downloaded again by itself", D.blocked("tidal", "1012", CAT["1012"]), True)
is_("(found by its name as well, on another service)", D.blocked("ytm", "zzz", {**CAT["1012"], "ratingKey": "zzz"}), True)
is_("(not some other song)", D.blocked("tidal", "1010", CAT["1010"]), False)
i11, = rm(11)
px.settle()
td.refuse = True
sync_down()
td.refuse = False
o11 = next(x for x in D.view()["items"] if x["id"] == i11)["off"][0]
is_("one that can't be taken off: said, the sync goes on", (o11["state"], "said no" in (o11["why"] or ""), svc.down.state["playlists"][s2].get("error")), ("failed", True, None))
sync_down()
is_("...and it isn't tried again", td.ns(s2), [10, 11, 12])

# Find Missing Songs, the real one: a deleted song isn't even looked for
CAT["1099"] = {**CAT["1012"], "ratingKey": "1099", "title": "Never Had It", "artist": "Someone New", "album": "New One", "duration": 300000}
td.add(s2, ["1099"])
sync_down()
is_("(what the sync found missing)", sorted(x["sid"] for x in svc.down.seen[s2]["rows"] if x["state"] == "none"), ["1011", "1012", "1099"])
is_("asked by Find Missing Songs", [app.deleted_blocks("tidal", i, CAT[i]) for i in ("1011", "1012", "1099")], [True, True, False])
sent = []
app.tidarr_download = lambda items, **k: sent.append([str(x["id"]) for x in items]) or {"queued": len(items), "already": 0, "states": {}, "repeats": []}
app.find_sources = lambda uid, s: {"tidal": True, "ytm": False}
find = svc.find = findmissing.FindMissing(os.path.join(tmp, "find.json"), svc)
find.set(f"from:{s2}", "tidal")
f = find.run_one(f"from:{s2}")
is_("Find Missing Songs: the deleted ones left alone, the other sent", (sent, f["deleted"], f["looked"], sorted(x["sid"] for x in f["songs"] if x["result"] == "deleted")),
    ([["1099"]], 2, 1, ["1011", "1012"]))
D.allow("tidal", [{**CAT["1012"], "sid": "1012"}])
is_("Download pressed by hand: allowed again, that one only", [D.blocked("tidal", i, CAT[i]) for i in ("1011", "1012")], [True, False])

# ---------------------------------------------------------------- Plex keeping it in its library all the same
px.keeps = True
i10, = rm(10)
px.settle()
is_("Plex still lists it (its trash not emptied): hidden here", ("10" in px.songs, bool(app.library().get("10"))), (True, False))
new = px.songs["10"]["file"].replace("Quartz Garden", "Quartz Garden (2)")
old10 = (px.songs["10"]["file"], px.songs["10"]["files"])
px.songs["10"].update(file=new, files=[new])
with open(here(new), "wb") as f:
    f.write(b"new")
px.settle()
is_("...until Plex has another file for it", bool(app.library().get("10")), True)
os.remove(here(new))
px.songs["10"].update(file=old10[0], files=old10[1])
px.keeps = False
px.settle()

# ---------------------------------------------------------------- for good, and only from the trash
now = entry(i11)["files"][0]["now"]
evil = entry(i10)["files"][0]
keep_now, evil["now"] = evil["now"], path_of(7)         # (a state file damaged: never a file outside the trash)
r = D.purge([i10])
is_("a file outside the trash is never removed", (r["gone"], len(r["failed"]), os.path.isfile(path_of(7))), (0, 1, True))
evil["now"] = keep_now
D.purge()
is_("not old enough: kept", os.path.isfile(now), True)
entry(i11)["at"] = time.time() - 31 * 86400
D.set_keep(0)
D.purge()
is_("kept until emptied: kept", os.path.isfile(now), True)
D.set_keep(30)
D.purge()
is_("over 30 days: removed for good, and only that one", (os.path.exists(now), os.path.exists(os.path.dirname(now)), os.path.isfile(keep_now)), (False, False, True))
is_("...and still not downloaded by itself", D.blocked("tidal", "1011", CAT["1011"]), True)
refused("...nor put back", 404, lambda: D.put_back([i11]))
is_("Allow Downloads", (D.allow_again([i11]), D.blocked("tidal", "1011", CAT["1011"])), (1, False))
refused("kept for 5 days: not a choice", 400, lambda: D.set_keep(5))
refused("kept for True days", 400, lambda: D.set_keep(True))

# ---------------------------------------------------------------- stopped part way
i7, = rm(7)
px.settle()
s = json.loads(json.dumps(D.state))
next(x for x in s["items"] if x["id"] == i7)["state"] = "moving"
with open(STATE, "w", encoding="utf-8") as f:
    json.dump(s, f)
D = app.dsongs = deleted.Deleted(STATE)
D.recover()
x = entry(i7)
is_("stopped after its file had moved: in the trash", x["state"], "trash")
x["state"] = "returning"
D.recover()
is_("stopped before it was put back: in the trash still", x["state"], "trash")
os.rename(x["files"][0]["now"], x["files"][0]["was"])
x["state"] = "moving"
D.recover()
is_("stopped before its file had moved: never deleted", (any(y["id"] == i7 for y in D.state["items"]), os.path.isfile(x["files"][0]["was"])), (False, True))
px.settle()

# ---------------------------------------------------------------- a drive that's away, and files elsewhere
reach = app.pathmap.reachable
app.pathmap.reachable = lambda *a, **k: False
d = D.look(["21"])
is_("its drive away: said, nothing to delete", (d["count"], "can't be reached" in (d["songs"][0]["error"] or "")), (0, True))
app.pathmap.reachable = reach
keep = px.songs["21"]["files"]
with open(os.path.join(tmp, "outside.flac"), "w") as f:
    f.write("not music of Plex's")
px.songs["21"]["files"] = [f"{PLEXROOT}/../outside.flac"]
is_("a file outside the music folder: never", D.look(["21"])["count"], 0)
px.songs["21"]["files"] = ["E:/Elsewhere/x.flac"]
is_("...nor one Plex has somewhere else", D.look(["21"])["count"], 0)
px.songs["21"]["files"] = keep

# ---------------------------------------------------------------- the server: the owner only
FRIEND = "plex:4242"
app.users.save(FRIEND, "Test Friend", None, "friend-token")
app._checked[FRIEND] = time.time() + 10 ** 6
app.LAN = True               # (signing in required, as when others can reach it)
srv = _isolate.serve(app)


def call(path, body=None, cookie=None, key=None):
    h = {"X-PPE": "1", "Content-Type": "application/json"}
    if cookie:
        h["Cookie"] = COOKIE + cookie
    if key:
        h["Authorization"] = "Bearer " + key
    req = urllib.request.Request(f"http://127.0.0.1:{app.PORT}{path}", data=None if body is None else json.dumps(body).encode(), headers=h)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(errors="replace")


COOKIE = auth.COOKIE + "="
me, fr = app.auth.new_session(OWNER), app.auth.new_session(FRIEND)
sig = D.look(["21"])["sig"]
CALLS = [("/api/library/delete/look", {"ids": ["21"]}), ("/api/library/delete", {"ids": ["21"], "sig": sig}), ("/api/library/deleted", None),
         ("/api/library/deleted", {"action": "keep", "days": 7}), ("/api/library/deleted", {"action": "purge", "ids": ["x"]})]
is_("(the friend is signed in)", call("/api/prefs", cookie=fr)[0], 200)
for p, b in CALLS:
    is_(f"someone else, signed in: {p} {b and b.get('action')}", call(p, b, cookie=fr)[0], 403)
    is_(f"nobody signed in: {p}", call(p, b)[0], 401)
for scope in ("read", "control", "play"):
    st, k = call("/api/apikeys", {"name": scope, "scope": scope}, cookie=me)
    is_(f"(a {scope} key is made)", st, 200)
    for p, b in CALLS:
        is_(f"the owner's own {scope} key: {p}", call(p, b, key=k["key"] if st == 200 else "x")[0] in (401, 403), True)
is_("none of that did anything", (os.path.isfile(here(keep[0])), D.keep_days()), (True, 30))
st, r = call("/api/library/delete/look", {"ids": ["21"]}, cookie=me)
is_("the owner is shown what would go", (st, isinstance(r, dict) and r.get("count")), (200, 1))
is_("the wrong signature: refused", call("/api/library/delete", {"ids": ["21"], "sig": "0" * 64}, cookie=me)[0], 409)
is_("the owner deletes", call("/api/library/delete", {"ids": ["21"], "sig": sig}, cookie=me)[0], 202)
wait()
st, r = call("/api/library/deleted", cookie=me)
is_("...and sees it", (st, r["job"]["state"], any(x["title"] == "Cobalt Dream" and x["state"] == "trash" for x in r["items"])), (200, "done", True))
iid = r["job"]["deleted"][0]["id"]
st, r = call("/api/library/deleted", {"action": "back", "ids": [iid]}, cookie=me)
is_("...and puts it back", (st, r.get("did", {}).get("back") if isinstance(r, dict) else r, os.path.isfile(here(keep[0]))), (200, 1, True))
is_("an action that isn't one", call("/api/library/deleted", {"action": "burn"}, cookie=me)[0], 400)
is_("Delete Now with no songs named: refused, never all", call("/api/library/deleted", {"action": "purge"}, cookie=me)[0], 400)

# ---------------------------------------------------------------- another Plex server
six = K(6)
i6, = rm(six)
px.settle()
D.forget_plex("another server")
x = entry(i6)
is_("another Plex server: its files are still kept, its numbers let go", (x["rk"], x["playlists"], os.path.isfile(x["files"][0]["now"])), ("", [], True))
is_("...and nothing of the new server's is hidden", len(D.hides([{"ratingKey": six, "file": "/new/a.flac"}])), 1)
r = D.put_back([i6])
is_("...and it can still be put back", (r["back"], os.path.isfile(x["files"][0]["was"])), (1, True))

srv.shutdown()
if bad:
    print("FAILED:\n  " + "\n  ".join(bad), flush=True)
    os._exit(1)
print("deleted songs: OK", flush=True)
os._exit(0)
