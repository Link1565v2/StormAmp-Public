r"""Offline: turning a synced playlist round (direction.py, 2026-11-25) - a Plex playlist copied to Tidal made one
brought back from Tidal, and the other way round, the same two playlists: the preview (what comes off and goes on,
nothing written), with and without the merge first, a merge that doesn't go through (put back as it was), the
hold-back still holding, their choice of origin, the copy's notes, and what's refused - a circle through another
service, a smart playlist, one not their own, a sync running.

The real tidal.Backup, downsync, twoway and app.apply_changes against the stand-in Plex and Tidal of check_twoway.py,
in a temporary folder: no network, no real Plex or Tidal. Run from the StormAmp folder:
python -I check_direction.py C:\path\to\StormAmp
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
import twoway  # noqa: E402
from auth import OWNER  # noqa: E402
from plex import PlexError  # noqa: E402

bad = []


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


tmp = tempfile.mkdtemp(prefix="stormamp-twoway-")
WORDS = ["Amber", "Basalt", "Cobalt", "Dune", "Ember", "Fjord", "Garnet", "Harbor", "Indigo", "Juniper", "Kestrel",
         "Lagoon", "Marble", "Nebula", "Onyx", "Prairie", "Quartz", "Raven", "Sierra", "Tundra", "Umber", "Velvet",
         "Willow", "Xenon", "Yarrow", "Zephyr"]


def song(n):                        # library song n, and the same song on Tidal (id 1000+n)
    w = WORDS[n % 26] + " " + WORDS[(n * 7 + 3) % 26] + f" {n}"
    return {"title": f"{w} Song", "artist": f"Band {WORDS[(n * 3) % 26]}", "album": f"Album {WORDS[(n * 5 + 1) % 26]}",
            "duration": (150 + n) * 1000}


def lib_track(n):
    return {"ratingKey": str(n), **song(n), "albumArtist": song(n)["artist"], "file": f"L:\\Music\\{n}.flac"}


def td_track(n):
    return {"ratingKey": str(1000 + n), **song(n), "albumArtist": song(n)["artist"], "explicit": False,
            "atmos": False, "file": ""}


LIB = {n: lib_track(n) for n in range(1, 61)}
del LIB[50]                         # (song 50: on Tidal, not in the library - yet)
CAT = {str(1000 + n): td_track(n) for n in range(1, 61) if n != 51}      # (song 51: in the library, not on Tidal)


def relib():
    app._lib.update(lib=matcher.Library(list(LIB.values())), loadedAt=(app._lib.get("loadedAt") or 0) + 1)


relib()
app.hidden_duplicates = lambda pid, items: []
app.snapshot_dir = lambda uid: os.path.join(tmp, "snapshots")


class FakePlex:
    def __init__(self):
        self.lists, self.n, self.writes, self.down = {}, 0, [], False

    def _up(self):
        if self.down:
            raise PlexError("Plex isn't answering")

    def playlist(self, pid):
        self._up()
        if pid not in self.lists:
            raise PlexError("Not found", 404)
        p = self.lists[pid]
        return {"id": pid, "title": p["title"], "smart": p.get("smart", False), "summary": p.get("summary", "")}

    def playlist_items(self, pid):
        self._up()
        return [{**LIB.get(int(rk), {"title": "", "artist": "", "album": "", "duration": 0, "file": ""}), "ratingKey": rk, "itemId": iid}
                for iid, rk in self.lists[pid]["items"]]

    def _item(self, rk):
        self.n += 1
        return (f"i{self.n}", rk)

    def make(self, title, rks):
        self.n += 1
        pid = f"{self.n}"
        self.lists[pid] = {"title": title, "items": [self._item(str(rk)) for rk in rks]}
        return pid

    def create_playlist(self, title, rks):
        self._up()
        self.writes.append("create")
        return self.make(title, rks)

    def add_items(self, pid, rks):
        self.writes.append("add")
        self.lists[pid]["items"] += [self._item(rk) for rk in rks]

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

    def delete_playlist(self, pid):
        self.writes.append("delete")
        self.lists.pop(pid, None)

    def set_summary(self, pid, summary):
        self.lists[pid]["summary"] = summary

    def rks(self, pid):
        return [int(rk) for _, rk in self.lists[pid]["items"]]


class FakeTidal:
    """Playlists in memory, as tidal.Tidal's calls answer (see check_tidal.py)."""
    def __init__(self):
        self.lists, self.n, self.writes, self.refuse = {}, 0, [], set()

    def search(self, q):
        words = set(q.lower().split())
        return [i for i, t in CAT.items() if words & set((t["title"] + " " + t["artist"]).lower().split())]

    def tracks(self, ids):
        return [dict(CAT[i]) for i in ids if i in CAT]

    def create_playlist(self, name, desc):
        self.writes.append("create")
        self.n += 1
        pid = f"T{self.n}"
        self.lists[pid] = {"name": name, "desc": desc, "items": []}
        return pid

    def update_playlist(self, pid, name, desc):
        self.writes.append("update")
        self.lists[pid].update(name=name, desc=desc)

    def playlist(self, pid):
        p = self.lists.get(pid)
        return {"id": pid, "name": p["name"], "description": p["desc"]} if p else None

    def items(self, pid):
        return [dict(x) for x in self.lists[pid]["items"]]

    def playlist_tracks(self, pid):
        return [dict(CAT[x["id"]]) if x["type"] == "tracks" and x["id"] in CAT else
                {"ratingKey": x["id"], "title": "", "artist": "", "album": "", "duration": 0, "unavailable": True}
                for x in self.lists[pid]["items"]]

    def _item(self, i, kind="tracks"):
        self.n += 1
        return {"type": kind, "id": i, "itemId": f"u{self.n}"}

    swap = {}       # (asked for: the id it goes in as, as YouTube Music did with "Smoko", 22 Nov 2026 - with SWAPS set)

    def add(self, pid, ids, swapped=None):
        self.writes.append("add")
        for i in ids:
            if i not in self.refuse:
                self.lists[pid]["items"].append(self._item(self.swap.get(i, i)))
                if i in self.swap and swapped is not None:
                    swapped[i] = self.swap[i]
        return [i for i in ids if i in self.refuse]

    def remove(self, pid, items):
        self.writes.append("remove")
        gone = {x["itemId"] for x in items}
        self.lists[pid]["items"] = [x for x in self.lists[pid]["items"] if x["itemId"] not in gone]

    def move(self, pid, items, before=None):
        self.writes.append("move")
        cur = self.lists[pid]["items"]
        ids = [y["itemId"] for y in items]
        sel = sorted([x for x in cur if x["itemId"] in ids], key=lambda x: ids.index(x["itemId"]))
        rest = [x for x in cur if x not in sel]
        at = next(i for i, x in enumerate(rest) if x["itemId"] == before) if before else len(rest)
        self.lists[pid]["items"] = rest[:at] + sel + rest[at:]

    def make(self, name, ns):
        pid = self.create_playlist(name, "")
        self.lists[pid]["items"] = [self._item(str(1000 + n)) for n in ns]
        return pid

    def ns(self, pid):
        return [int(x["id"]) - 1000 for x in self.lists[pid]["items"] if x["type"] == "tracks"]


class FakeService:
    key, name, uid = "tidal", "Tidal", None

    def __init__(self):
        self.px, self.td, self.config, self.syncing = FakePlex(), FakeTidal(), {}, False
        self.backup = tidal.Backup(os.path.join(tmp, "tidal.json"), self.connect, self.plex, self.name)
        downsync.app = twoway.app = app
        self.down = downsync.DownSync(os.path.join(tmp, "tidal-down.json"), self)
        self.both = twoway.TwoWay(os.path.join(tmp, "tidal-both.json"), self)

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

    signed_out = False

    def lists(self, force=False, strict=False):
        if self.signed_out:              # (as musicservices.Service.lists: none for a page, an error for a sync)
            if strict:
                raise tidal.TidalError("Not signed in to Tidal: sign in again on its page", 401)
            return []
        copies = {p.get("tidalId"): pid for pid, p in self.backup.state["playlists"].items() if p.get("tidalId")}
        return [{"id": k, "name": v["name"], "description": v["desc"], "count": len(v["items"]), "copyOf": copies.get(k),
                 "modified": v.get("mod")}
                for k, v in self.td.lists.items()]


svc = FakeService()
px, td, both = svc.px, svc.td, svc.both
import time  # noqa: E402
import direction  # noqa: E402
direction.app = app
OTHERS = []
# (the person's other services: stand-ins below. Never the asking one itself, as the real _others: downsync's own
# syncs ask too since audit 2026-12-11, and a service is no other writer to itself)
direction._others = lambda s: [o for o in OTHERS if o is not s]


def copy_up(pid):                   # a Plex playlist copied to Tidal, as To Tidal does
    svc.save(playlists=list(dict.fromkeys([*svc.cfg().get("playlists", []), pid])))
    svc.backup.sync([pid])
    return svc.backup.state["playlists"][pid]["tidalId"]


def bring_back(sid, force=False):
    svc.save(fromService=list(dict.fromkeys([*svc.down.chosen(), sid])))
    svc.down._sync([sid], force)
    svc.down.save()
    return svc.down.state["playlists"][sid]


def settle(lid):
    """Till the merge is done and the link let go (turned round, or put back as it was)."""
    both.switcher.join(20)
    if both.switcher.is_alive() or lid in both.links:
        bad.append("a merge didn't finish")


def one_way(pid, sid):
    """Copied one way and only one: never both ways round at once (a circle)."""
    up = pid in svc.cfg().get("playlists", []) and (svc.backup.state["playlists"].get(pid) or {}).get("tidalId") == sid
    down = sid in svc.down.chosen() and (svc.down.state["playlists"].get(sid) or {}).get("plexId") == pid
    linked = any(L.get("plexId") == pid or L.get("svcId") == sid for L in both.links.values())
    return "copy" if up and not down and not linked else "back" if down and not up and not linked else ("tangled", up, down, linked)


def refused(what, fn, status):
    try:
        fn()
        bad.append(f"{what}: not refused")
    except app.ApiError as e:
        is_(what, e.status, status)


# ---------------------------------------------------------------- Plex to Tidal, turned round with no merge
p1 = px.make("Road Trip", [1, 2, 3])
s1 = copy_up(p1)
is_("copied up first", td.ns(s1), [1, 2, 3])
td.lists[s1]["items"] += [td._item("1005"), td._item("1050")]     # (added on Tidal: 5, and 50 - not in the library)
px.lists[p1]["items"].append(px._item("4"))                        # (added in Plex since: never looked up on Tidal)
pv = direction.preview(svc, "copy", p1)
names = lambda lst: sorted(x["title"].split()[-2] for x in lst["songs"])
is_("preview: what goes into Plex, what comes off it, what stays on Tidal only",
    (pv["to"], pv["on"]["count"], pv["off"]["count"], pv["stuck"]["count"], pv["unknown"], pv["merge"]["off"]["count"]),
    ("back", 1, 1, 1, 1, 0))
is_("...named", (names(pv["on"]), names(pv["off"]), names(pv["stuck"])), (["5"], ["4"], ["50"]))
is_("...the hold-back (at least 3 for a one-way copy)", pv["limit"], 3)
is_("...the new master is the origin by default", pv["origin"], "service")
is_("preview wrote nothing", (px.rks(p1), td.ns(s1), one_way(p1, s1)), ([1, 2, 3, 4], [1, 2, 3, 5, 50], "copy"))
r = direction.turn(svc, "copy", p1, merge=False)
is_("turned round, no merge: brought back from Tidal now, the same two playlists", (r["to"], one_way(p1, s1)), ("back", "back"))
is_("...nothing written yet", (px.rks(p1), td.ns(s1)), ([1, 2, 3, 4], [1, 2, 3, 5, 50]))
is_("...its origin kept: Tidal", svc.down.state["playlists"][s1].get("origin"), "service")
rec = bring_back(s1)
is_("the next sync: Plex made to match Tidal (4 off, 5 in; 50 listed, not in the library)",
    (px.rks(p1), td.ns(s1), rec.get("error"), rec.get("in")), ([1, 2, 3, 5], [1, 2, 3, 5, 50], None, 4))
is_("...no new Plex playlist made, and Tidal's 'copy of Plex' note isn't put in Plex",
    (len([k for k, v in px.lists.items() if v["title"] == "Road Trip"]), px.lists[p1].get("summary")),
    (1, downsync.NOTE.format(name="Tidal")))
is_("...and it's not sent back up: not a copy of a Plex playlist any more",
    [p.get("copyOf") for p in svc.lists() if p["id"] == s1], [None])

# ---------------------------------------------------------------- Tidal to Plex, turned round with the merge first
s2 = td.make("Gym", [6, 7, 8, 50])
rec = bring_back(s2)
p2 = rec["plexId"]
is_("brought back first", (px.rks(p2), "Kept in step" in px.lists[p2].get("summary", "")), ([6, 7, 8], True))
px.lists[p2]["items"].append(px._item("9"))         # (added in Plex by hand: a plain copy into Plex would take it out)
pv = direction.preview(svc, "back", s2)
is_("preview the other way: 50 comes off Tidal (not in the library), 9 isn't looked up yet",
    (pv["to"], pv["off"]["count"], names(pv["off"]), pv["on"]["count"], pv["unknown"], pv["origin"]),
    ("copy", 1, ["50"], 0, 1, "plex"))
r = direction.turn(svc, "back", s2, merge=True, origin="service")
is_("merge first: syncing both ways once", (r["merge"], r["id"] in both.links), (True, True))
settle(r["id"])
is_("...then copied from Plex to Tidal, the same two", one_way(p2, s2), "copy")
is_("...the merge put Plex's own song on Tidal; 50 still there till the copy's first sync", sorted(td.ns(s2)), [6, 7, 8, 9, 50])
is_("...their choice of origin kept (Tidal), and the copy's note gone from Plex",
    (svc.backup.state["playlists"][p2].get("origin"), "Kept in step" in px.lists[p2].get("summary", "")), ("service", False))
is_("...the songs it was brought back from are the copies' matches now (the same songs stay)",
    [(svc.backup.state["matches"].get(str(n)) or {}).get("id") for n in (6, 7, 8)], ["1006", "1007", "1008"])
td.writes.clear()
svc.backup.sync([p2])
is_("the copy's first sync: Tidal made to match Plex, 50 (unmatched) off as any copy, nothing else touched",
    (td.ns(s2), svc.backup.state["playlists"][p2].get("error"), td.writes.count("add")), ([6, 7, 8, 9], None, 0))
is_("...Plex untouched", px.rks(p2), [6, 7, 8, 9])
lid = both.link(plex_id=p2)
is_("synced both ways later: the origin they chose is the tie-breaker", both.links[lid]["origin"], "service")
both.unlink(lid, then="back", origin="plex")
is_("Both Ways to one way with their choice of origin", (one_way(p2, s2), svc.down.state["playlists"][s2].get("origin")), ("back", "plex"))
both.unlink(both.link(svc_id=s2), then="copy")
is_("...and back again: the origin as it was kept", (one_way(p2, s2), svc.backup.state["playlists"][p2].get("origin")), ("copy", "plex"))

# ---------------------------------------------------------------- the hold-back still holds
p3 = px.make("Big One", list(range(11, 31)))
s3 = copy_up(p3)
for n in range(11, 26):
    td.lists[s3]["items"] = [x for x in td.lists[s3]["items"] if x["id"] != str(1000 + n)]
pv = direction.preview(svc, "copy", p3)
is_("preview: 15 would come out of Plex, past the hold-back of 7", (pv["off"]["count"], pv["limit"], pv["merge"]["toSource"]["count"]), (15, 7, 15))
direction.turn(svc, "copy", p3, merge=False)
rec = bring_back(s3)
is_("no merge: the sync is held, nothing taken out", (len(px.rks(p3)), bool(rec.get("held")), rec["held"].get("lose")), (20, True, 15))
rec = bring_back(s3, force=dict(rec["held"]))
is_("...Sync Anyway takes them out", px.rks(p3), list(range(26, 31)))

p4 = px.make("Merge Saves", list(range(31, 41)))
s4 = copy_up(p4)
td.lists[s4]["items"] = td.lists[s4]["items"][:2]     # (most taken off Tidal)
settle(direction.turn(svc, "copy", p4, merge=True)["id"])
is_("with the merge, the songs only in Plex go back onto Tidal first: nothing lost", (one_way(p4, s4), px.rks(p4), td.ns(s4)),
    ("back", list(range(31, 41)), list(range(31, 41))))

# ---------------------------------------------------------------- a merge that doesn't go through: put back as it was
p5 = px.make("Fails", [41, 42])
s5 = copy_up(p5)
real_one = twoway.TwoWay._one


def _boom(self, *a, **k):
    raise tidal.TidalError("Tidal isn't answering")


twoway.TwoWay._one = _boom
settle(direction.turn(svc, "copy", p5, merge=True)["id"])
twoway.TwoWay._one = real_one
is_("merge failed: still copied to Tidal as before, said there",
    (one_way(p5, s5), (svc.backup.state["playlists"][p5].get("error") or "")[:21]), ("copy", "Direction not changed"))
is_("...nothing written", (px.rks(p5), td.ns(s5)), ([41, 42], [41, 42]))

# ---------------------------------------------------------------- refused
p6 = px.make("Elsewhere", [43])
s6 = copy_up(p6)


class _Other:
    key, name = "ytm", "YouTube Music"

    class down:
        state = {"playlists": {"Y1": {"plexId": p6}}}
        chosen = staticmethod(lambda: ["Y1"])

    class both:
        plex_ids = staticmethod(lambda: set())


OTHERS[:] = [_Other]
refused("a Plex playlist YouTube Music brings back into already: not a copy from Tidal too (a circle)",
        lambda: direction.turn(svc, "copy", p6, merge=False), 409)
refused("...nor previewed", lambda: direction.preview(svc, "copy", p6), 409)
is_("...nothing changed", one_way(p6, s6), "copy")
OTHERS[:] = []
_Other.down.state = {"playlists": {}}
_Other.both.plex_ids = staticmethod(lambda: {p6})
OTHERS[:] = [_Other]
refused("...nor one synced both ways with it", lambda: direction.turn(svc, "copy", p6, merge=True), 409)
is_("...nothing changed, no link made", (one_way(p6, s6), len(both.links)), ("copy", 0))
OTHERS[:] = []
# brought back from Tidal, and written into by another service too (from before that was refused): the merge would
# be refused as it links - so it's refused before the matches are set and the note taken off (review 2026-11-27)
s8 = td.make("Two Writers", [45, 46])
p8 = bring_back(s8)["plexId"]
_Other.both.plex_ids = staticmethod(lambda: {p8})
OTHERS[:] = [_Other]
for n in (45, 46):
    svc.backup.state["matches"].pop(str(n), None)
refused("brought back, and another service writes it too: the merge refused", lambda: direction.turn(svc, "back", s8, merge=True), 409)
is_("...before anything's changed: no matches set, the note still there, still brought back, no link",
    ([svc.backup.state["matches"].get(str(n)) for n in (45, 46)], "Kept in step" in px.lists[p8].get("summary", ""),
     one_way(p8, s8), len(both.links)), ([None, None], True, "back", 0))
OTHERS[:] = []
_Other.both.plex_ids = staticmethod(lambda: set())
px.lists[p6]["smart"] = True
refused("a smart playlist can't take songs from Tidal", lambda: direction.turn(svc, "copy", p6, merge=False), 400)
px.lists[p6]["smart"] = False
refused("one not copied at all", lambda: direction.turn(svc, "copy", "999", merge=False), 400)
del px.lists[p6]
refused("a Plex playlist not among their own (deleted, or shared with them)", lambda: direction.turn(svc, "copy", p6, merge=False), 409)
p7 = px.make("Busy", [44])
s7 = copy_up(p7)
svc.syncing = True
refused("a sync running", lambda: direction.turn(svc, "copy", p7, merge=False), 409)
svc.syncing = False
refused("an origin that's neither side", lambda: direction.turn(svc, "copy", p7, origin="sideways"), 400)
is_("...nothing changed", one_way(p7, s7), "copy")
del td.lists[s7]
refused("the Tidal playlist deleted", lambda: direction.turn(svc, "copy", p7, merge=False), 409)

# ---------------------------------------------------------------- the 4 Dec 2026 audit's findings
import threading  # noqa: E402
# ---- 41. the check that no sync is running and the change itself are one hold on the service: a sync that tries to
# start partway through the change is refused (it could catch the playlist let go one way and not yet kept the other)
is_("(a change that was refused left nothing held)", svc.syncing, False)
p11 = px.make("In The Gap", [52, 53])
s11 = copy_up(p11)
p12 = px.make("In The Gap, Merged", [54, 55])
s12 = copy_up(p12)
real_connect, tried = svc.connect, {}


def connect_and_try():
    """As the change reads the service (after its check, before its move): each kind of sync tries to start."""
    if not tried:
        tried["held"] = svc.syncing
        for what, start in (("both", lambda: both.sync([])), ("down", lambda: svc.down.sync([s1])),
                            ("turn", lambda: direction.turn(svc, "copy", p12, merge=False))):
            try:
                start()
                tried[what] = "started"
            except app.ApiError as e:
                tried[what] = e.status
    return real_connect()


svc.connect = connect_and_try
r = direction.turn(svc, "copy", p11, merge=False)
is_("a sync (or another change) asked for while a direction is being changed: refused, each kind",
    tried, {"held": True, "both": 409, "down": 409, "turn": 409})
is_("...the change made, and the service let go after", (r["to"], one_way(p11, s11), svc.syncing, one_way(p12, s12)),
    ("back", "back", False, "copy"))
tried.clear()
r = direction.turn(svc, "copy", p12, merge=True)
svc.connect = real_connect
is_("...the same with a merge first: refused until the merge's own sync has the service", tried,
    {"held": True, "both": 409, "down": 409, "turn": 409})
is_("...which it has as the change returns, with no moment in between", (svc.syncing, both.running or r["id"] not in both.links), (False, True))
settle(r["id"])
is_("...and the merge goes through: turned round, nothing left held", (one_way(p12, s12), svc.syncing, direction._busy(svc)), ("back", False, False))
px.lists[p11]["smart"] = True
refused("(a change refused partway)", lambda: direction.turn(svc, "back", s11, merge=False), 400)
px.lists[p11]["smart"] = False
is_("a change refused after its check: the service let go", (svc.syncing, direction._busy(svc)), (False, False))

# ---- 5. the server restarted during a direction change's merge: the link was left marked "switching" for good -
# syncing Both Ways every night, every later direction change refused as "a sync is running". What to go back to is
# kept with the mark now, and a link still marked when the file is read goes back to the one-way sync it was.


class Restarted(FakeService):
    """The same files read afresh, as after a restart: the same Plex and Tidal, the settings as they were."""

    def __init__(self, was):
        self.px, self.td, self.config, self.syncing = was.px, was.td, dict(was.config), False
        self.backup = tidal.Backup(os.path.join(tmp, "tidal.json"), self.connect, self.plex, self.name)
        self.down = downsync.DownSync(os.path.join(tmp, "tidal-down.json"), self)
        self.both = twoway.TwoWay(os.path.join(tmp, "tidal-both.json"), self)


def stopped_mid_merge(mode, ident):
    """A direction change whose merge never ends (the server stops during it): the link's id."""
    inside, never, real = threading.Event(), threading.Event(), twoway.TwoWay._one

    def _hangs(self, *a, **k):
        inside.set()
        never.wait()                    # (this thread goes with the old server: a daemon, never let go)

    twoway.TwoWay._one = _hangs
    try:
        lid = direction.turn(svc, mode, ident, merge=True)["id"]
        if not inside.wait(20):
            bad.append("the merge never started")
    finally:
        twoway.TwoWay._one = real
    return lid


p9 = px.make("Restart", [56, 57])
s9 = copy_up(p9)
td.lists[s9]["items"].append(td._item("1058"))
lid9 = stopped_mid_merge("copy", p9)
on_disk = json.load(open(both.path, encoding="utf-8"))["links"][lid9]
is_("mid-merge: the mark is in the file, with what to go back to",
    (on_disk.get("switching"), (on_disk.get("switchBack") or {}).get("otherwise"), direction._busy(svc)), ("back", "copy", True))
svc = Restarted(svc)
both = svc.both
rec = svc.backup.state["playlists"].get(p9) or {}
is_("restarted mid-merge: back to a copy from Plex as it was, not left syncing both ways",
    (lid9 in both.links, one_way(p9, s9), rec.get("tidalId"), (rec.get("error") or "")[:21], "restarted" in (rec.get("error") or "")),
    (False, "copy", s9, "Direction not changed", True))
is_("...nothing stuck: no sync 'running', nothing marked", (direction._busy(svc), both.running, [L for L in both.links.values() if "switching" in L]),
    (False, False, []))
is_("...and it's so in the file too", lid9 in json.load(open(both.path, encoding="utf-8"))["links"], False)
is_("...neither playlist touched", (px.rks(p9), td.ns(s9)), ([56, 57], [56, 57, 58]))
settle(direction.turn(svc, "copy", p9, merge=True)["id"])
is_("...and the direction can be changed after all", (one_way(p9, s9), px.rks(p9), td.ns(s9)), ("back", [56, 57, 58], [56, 57, 58]))
# the other way round: one brought back from Tidal, its merge cut off by a restart
lid9 = stopped_mid_merge("back", s9)
svc = Restarted(svc)
both = svc.both
rec = svc.down.state["playlists"].get(s9) or {}
is_("restarted mid-merge, the other way: brought back from Tidal as it was, and it says why",
    (lid9 in both.links, one_way(p9, s9), rec.get("plexId"), (rec.get("error") or "")[:21], direction._busy(svc)),
    (False, "back", p9, "Direction not changed", False))
# a Both Ways link that was to become one way after a sync (no one-way sync to go back to), and a mark from before
# what to go back to was kept: it stays Both Ways, says so, and the mark goes
p10 = px.make("Stays Both", [59, 60])
lid10 = both.link(plex_id=p10)
both._sync([lid10])
both.links[lid10]["switching"] = "copy"
both.save()
is_("(a mark left in the file holds the service busy)", direction._busy(svc), True)
svc = Restarted(svc)
both = svc.both
L = both.links.get(lid10) or {}
is_("restarted with a mark and nothing to go back to: still both ways, said, and the mark gone",
    ("switching" in L, (L.get("switchError") or "")[:11], direction._busy(svc), "switching" in json.load(open(both.path, encoding="utf-8"))["links"][lid10]),
    (False, "Not changed", False, False))
both.unlink(lid10)

# ---------------------------------------------------------------- one Plex playlist copied out to two services
# (2026-12-08, the user's rule: copies out of Plex may go to several services at once, each its own, whatever else the
# playlist does; only one service may write into it - To Plex from it, or Both Ways with it)
class FakeYTM(FakeService):
    key, name = "ytm", "YouTube Music"

    def __init__(self, plex):
        self.px, self.td, self.config, self.syncing = plex, FakeTidal(), {}, False
        self.backup = tidal.Backup(os.path.join(tmp, "ytm.json"), self.connect, self.plex, self.name)
        self.down = downsync.DownSync(os.path.join(tmp, "ytm-down.json"), self)
        self.both = twoway.TwoWay(os.path.join(tmp, "ytm-both.json"), self)


ytm = FakeYTM(px)
p20 = px.make("Out To Two", [2, 3, 4])
s20 = copy_up(p20)
OTHERS[:] = [svc]
ytm.save(playlists=[p20])
ytm.backup.sync([p20])
y20 = ytm.backup.state["playlists"][p20]["tidalId"]
is_("a Plex playlist copied to Tidal and YouTube Music: each has it", (td.ns(s20), ytm.td.ns(y20)), ([2, 3, 4], [2, 3, 4]))
is_("...each service's own record of it, in its own file", (svc.backup.path != ytm.backup.path,
    p20 in svc.backup.state["playlists"], p20 in ytm.backup.state["playlists"]), (True, True, True))
px.remove_item(p20, px.lists[p20]["items"][1][0])       # (3 taken out in Plex)
svc.backup.sync([p20])
is_("a song taken out in Plex: off Tidal at its sync, YouTube Music's copy untouched till its own",
    (td.ns(s20), ytm.td.ns(y20)), ([2, 4], [2, 3, 4]))
ytm.backup.sync([p20])
is_("...and off YouTube Music at its own sync", ytm.td.ns(y20), [2, 4])
ytm.td.lists[y20]["items"].append(ytm.td._item("1005"))     # (added on YouTube Music's copy: Plex the master)
svc.backup.sync([p20])
is_("a change on one service's copy never reaches the other's", td.ns(s20), [2, 4])
ytm.save(playlists=[])          # (the copy to YouTube Music stopped: Tidal's goes on)
svc.backup.sync([p20])
is_("one service's copy stopped: the other's still synced", (svc.cfg()["playlists"].count(p20), td.ns(s20)), (1, [2, 4]))
ytm.save(playlists=[p20])
# (2026-12-08, the user's rule, second word: copies out can go anywhere - Both Ways and brought-in ones included;
# only two services writing one Plex playlist is refused)
OTHERS[:] = [ytm]
is_("copied to YouTube Music too: can still be turned round to come in from Tidal", direction.preview(svc, "copy", p20)["to"], "back")
lid20 = both.link(plex_id=p20)
is_("...or be Both Ways with Tidal while YouTube Music keeps its copy", (lid20 in both.links, p20 in ytm.cfg()["playlists"]), (True, True))
both._sync([lid20])
ytm.backup.sync([p20])
is_("...YouTube Music's copy follows Plex, which Tidal now writes", ytm.td.ns(y20), px.rks(p20))
OTHERS[:] = [svc]
refused("Both Ways with Tidal: not Both Ways with YouTube Music too (two writers)", lambda: ytm.both.link(plex_id=p20), 409)
both.unlink(lid20)
# brought in from Tidal (Tidal writes the Plex playlist): copied out to YouTube Music as well
s21 = td.make("In From Tidal", [6, 7])
p21 = bring_back(s21)["plexId"]
ytm.save(playlists=[p20, p21])
ytm.backup.sync([p21])
y21 = ytm.backup.state["playlists"][p21]["tidalId"]
is_("brought in from Tidal, and copied out to YouTube Music too", ytm.td.ns(y21), [6, 7])
td.lists[s21]["items"].append(td._item("1008"))     # (added on Tidal: into Plex, then out to YouTube Music)
svc.down._sync([s21], False)
ytm.backup.sync([p21])
is_("...a song added on Tidal reaches Plex, then YouTube Music's copy", (px.rks(p21), ytm.td.ns(y21)), ([6, 7, 8], [6, 7, 8]))
is_("...and Tidal's playlist never gets YouTube Music's changes", td.ns(s21), [6, 7, 8])
refused("brought in from Tidal: not brought in from, or Both Ways with, YouTube Music too", lambda: ytm.both.link(plex_id=p21), 409)
OTHERS[:] = []
ytm.save(playlists=[])

# ---------------------------------------------------------------- audit 2026-12-11, finding 1: no writer through a re-tick
# Tidal playlist brought into Plex, set to Not Synced (its record keeps the Plex id), the Plex playlist made Both Ways
# with YouTube Music (allowed: Tidal doesn't write it now), then To Plex ticked again on Tidal's page. Before the fix
# the route took it, Tidal wrote the same Plex playlist again, and a song added on YouTube Music was taken out of Plex
# by Tidal's sync and then off YouTube Music by the next Both Ways sync (circle_proof.py).
class Route:
    """The real /api/tidal/from/... route (app.Handler._service_routes) on the stand-in service, as the owner."""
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
            self.h._service_routes(svc, p)
            return self.h.out[0], ""
        except app.ApiError as e:
            return e.status, str(e)


sC = td.make("Circle", [2, 3, 4])
pC = bring_back(sC)["plexId"]
st, _ = Route({"ids": [x for x in svc.down.chosen() if x != sC]}).run("/from/playlists")
is_("brought in from Tidal, then Not Synced on Tidal's page: its record keeps the Plex id",
    (st, sC in svc.down.chosen(), svc.down.state["playlists"][sC].get("plexId")), (200, False, pC))
OTHERS[:] = [svc]
lidC = ytm.both.link(plex_id=pC)
ytm.both._sync([lidC])
yC = ytm.both.links[lidC]["svcId"]
is_("...so the Plex playlist may be Both Ways with YouTube Music", (px.rks(pC), ytm.td.ns(yC)), ([2, 3, 4], [2, 3, 4]))
OTHERS[:] = [ytm]
st, msg = Route({"ids": [*svc.down.chosen(), sC]}).run("/from/playlists")
is_("To Plex ticked again on Tidal: refused, YouTube Music writes that Plex playlist now",
    (st, "YouTube Music" in msg, sC in svc.down.chosen(), pC in direction.plex_written(svc)), (409, True, False, False))
st, _ = Route({"ids": [x for x in svc.down.chosen()]}).run("/from/playlists")
is_("...a save without it still goes through", st, 200)
ytm.td.lists[yC]["items"].append(ytm.td._item("1005"))          # (a song added on YouTube Music)
ytm.both._sync([lidC])
svc.down._sync(svc.down.chosen(), False)                       # (Tidal's own sync of what it brings in, as nightly)
ytm.both._sync([lidC])
is_("...and a song added on YouTube Music stays, in Plex and on YouTube Music", (px.rks(pC), ytm.td.ns(yC)),
    ([2, 3, 4, 5], [2, 3, 4, 5]))
svc.save(fromService=[*svc.down.chosen(), sC])                  # (a circle left from before the fix, in the settings)
st, msg = Route({"ids": [sC]}).run("/from/sync")
is_("a circle left from before: Sync Now on it refused, nothing written", (st, px.rks(pC)), (409, [2, 3, 4, 5]))
st, msg = Route({}).run("/from/sync")                           # (Sync All: the page sends no ids)
for _ in range(200):
    if not svc.down.running:
        break
    time.sleep(0.05)
is_("...Sync All: goes ahead, that one skipped and said on it, nothing written there, the rest synced",
    (st, px.rks(pC), "YouTube Music" in (svc.down.state["playlists"][sC].get("error") or ""),
     [x for x in svc.down.chosen() if x != sC and svc.down.state["playlists"][x].get("error")]),
    (202, [2, 3, 4, 5], True, []))
svc.down.state["playlists"][sC].pop("error", None)
svc.down._sync(svc.down.chosen(), False)                       # (its nightly sync, or any other way in)
is_("...and its nightly sync: that one skipped, said on it, nothing written",
    (px.rks(pC), "YouTube Music" in (svc.down.state["playlists"][sC].get("error") or "")), ([2, 3, 4, 5], True))
is_("...the others it brings in still sync, no error",
    [x for x in svc.down.chosen() if x != sC and svc.down.state["playlists"][x].get("error")], [])
svc.save(fromService=[x for x in svc.down.chosen() if x != sC])
OTHERS[:] = [svc]
ytm.both.unlink(lidC)
OTHERS[:] = []
st, _ = Route({"ids": [*svc.down.chosen(), sC]}).run("/from/playlists")
is_("once YouTube Music lets it go: To Plex on Tidal again is allowed", (st, sC in svc.down.chosen()), (200, True))
OTHERS[:] = [ytm, svc]
td.lists[sC]["items"].append(td._item("1006"))
svc.down._sync([sC], False)
is_("...and syncs again: one writer (YouTube Music no longer writes it)",
    (svc.down.state["playlists"][sC].get("error"), 6 in px.rks(pC)), (None, True))
OTHERS[:] = []

print("direction ok" if not bad else "FAILED:\n" + "\n".join(bad))
sys.exit(1 if bad else 0)
