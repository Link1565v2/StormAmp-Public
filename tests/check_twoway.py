"""Offline: Both Ways (twoway.py) - a Plex playlist and a Tidal (or YouTube Music) playlist kept as
one, edited on either side. Edits on both sides at once, the order and the name (the side that
changed them; when both did, the one it came from), songs only one side can have (kept, never
taken for a removal, and sent across once they can be), the deletion guard (a third of the
playlist or 10 songs, whichever is fewer, or their own), a side deleted, Plex not answering, the service
refusing a song, and the linking (a one-way copy becoming Both Ways).

The real app.py's apply_changes and library matcher, tidal.Backup's matching and writer, and
downsync's matching, against a stand-in Plex and a stand-in Tidal, in a temporary folder: no
network, no real Plex or Tidal. Run from the StormAmp folder:
python -I check_twoway.py C:\\path\\to\\StormAmp
"""
import json
import os
import sys
import tempfile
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
        self.forgot = set()             # (songs Plex no longer has, though the library here still lists them)

    def _up(self):
        if self.down:
            raise PlexError("Plex isn't answering")

    def has_item(self, rk):
        self._up()
        return str(rk) not in self.forgot and int(rk) in LIB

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

    def one_side_gone(self, how, side, title=None):
        """(as musicservices.Service.one_side_gone, for "both": no longer synced, nothing deleted)"""
        self.gone = getattr(self, "gone", []) + [(how[1], side)]
        self.both.unlink(how[1], claimed=True)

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
svc.save(bothGuard={"share": 100, "songs": 10000})      # (the guard tested on its own, below)
px, td, both = svc.px, svc.td, svc.both


def sync(lid, force=False):
    # (Sync Anyway is pressed on the hold as the page shows it: that note goes with it, 2026-11-21)
    both._sync([lid], dict(both.links[lid].get("held") or {}) if force is True else force)
    both.save()
    return both.links[lid]


# ---------------------------------------------------------------- linking a Plex playlist (no copy yet)
p1 = px.make("Road Trip", [1, 2, 3])
lid = both.link(plex_id=p1)
L = sync(lid)
s1 = L["svcId"]
is_("the first sync makes the Tidal playlist", (bool(s1), td.ns(s1)), (True, [1, 2, 3]))
is_("...named as in Plex", td.lists[s1]["name"], "Road Trip")
is_("...and the base is both sides", (L["base"], L["error"]), ([["1", "1001"], ["2", "1002"], ["3", "1003"]], None))
is_("it came from Plex", L["origin"], "plex")

# ---------------------------------------------------------------- edits on both sides at once
px.lists[p1]["items"].append(px._item("4"))                                  # added in Plex
td.lists[s1]["items"].append(td._item("1005"))                               # added on Tidal
td.lists[s1]["items"] = [x for x in td.lists[s1]["items"] if x["id"] != "1002"]   # removed on Tidal
L = sync(lid)
is_("Plex's add went to Tidal, Tidal's add and removal to Plex", (px.rks(p1), td.ns(s1)), ([1, 3, 5, 4], [1, 3, 5, 4]))
is_("the counts", {k: L["counts"][k] for k in ("both", "plexOnly", "svcOnly")}, {"both": 4, "plexOnly": 0, "svcOnly": 0})

# nothing changed: nothing written
px.writes.clear(); td.writes.clear()
sync(lid)
is_("nothing changed: nothing written either side", (px.writes, td.writes), ([], []))

# ---------------------------------------------------------------- the order
td.lists[s1]["items"].reverse()
sync(lid)
is_("reordered on Tidal only: Plex follows", (px.rks(p1), td.ns(s1)), ([4, 5, 3, 1], [4, 5, 3, 1]))
items = px.lists[p1]["items"]
px.lists[p1]["items"] = [items[1], items[0], items[2], items[3]]              # Plex: 5 4 3 1
t = td.lists[s1]["items"]
td.lists[s1]["items"] = [t[0], t[1], t[3], t[2]]                              # Tidal: 4 5 1 3
sync(lid)
is_("both reordered: the side it came from (Plex) wins", (px.rks(p1), td.ns(s1)), ([5, 4, 3, 1], [5, 4, 3, 1]))

# deleted on one side and moved on the other: deleted
px.lists[p1]["items"] = [x for x in px.lists[p1]["items"] if x[1] != "3"]
t = td.lists[s1]["items"]
td.lists[s1]["items"] = [x for x in t if x["id"] == "1003"] + [x for x in t if x["id"] != "1003"]
sync(lid)
is_("removed in Plex, moved on Tidal: removed from both", (3 in px.rks(p1), 3 in td.ns(s1)), (False, False))
px.lists[p1]["items"].append(px._item("3"))
sync(lid)
is_("(and put back)", (3 in px.rks(p1), 3 in td.ns(s1)), (True, True))

# ---------------------------------------------------------------- the name
td.lists[s1]["name"] = "Road Trip (Summer)"
L = sync(lid)
is_("renamed on Tidal: renamed in Plex", (px.lists[p1]["title"], L["name"]), ("Road Trip (Summer)", "Road Trip (Summer)"))
px.lists[p1]["title"] = "Plex Name"
td.lists[s1]["name"] = "Tidal Name"
sync(lid)
is_("renamed on both: the side it came from (Plex) wins", (px.lists[p1]["title"], td.lists[s1]["name"]), ("Plex Name", "Plex Name"))
# their own choice of which side wins
both.set_wins(lid, "service")
is_("their choice: Tidal wins this one", both.status()["links"][lid]["wins"], "service")
px.lists[p1]["title"] = "Plex Again"
td.lists[s1]["name"] = "Tidal Wins"
sync(lid)
is_("renamed on both: Tidal wins, as chosen", (px.lists[p1]["title"], td.lists[s1]["name"]), ("Tidal Wins", "Tidal Wins"))
items = px.lists[p1]["items"]
px.lists[p1]["items"] = [items[1], items[0]] + items[2:]
t = td.lists[s1]["items"]
td.lists[s1]["items"] = t[:-2] + [t[-1], t[-2]]
want = [int(x["id"]) - 1000 for x in td.lists[s1]["items"]]
sync(lid)
is_("reordered on both: Tidal's order, as chosen", (px.rks(p1), td.ns(s1)), (want, want))
both.set_wins(lid, None)
px.lists[p1]["title"] = "Plex Name"
td.lists[s1]["name"] = "Tidal Name"
sync(lid)
is_("back to where it came from: Plex wins again", (px.lists[p1]["title"], td.lists[s1]["name"]), ("Plex Name", "Plex Name"))
for w in ("tidal", "both", 1):
    try:
        both.set_wins(lid, w)
        bad.append(f"wins {w!r}: should have been refused")
    except app.ApiError:
        pass
try:
    both.set_wins("nope", "plex")
    bad.append("wins for a playlist that doesn't sync both ways: should have been refused")
except app.ApiError:
    pass

# ---------------------------------------------------------------- songs only one side can have
td.lists[s1]["items"].append(td._item("1050"))       # on Tidal, not in the library
px.lists[p1]["items"].append(px._item("51"))         # in the library, not on Tidal
td.lists[s1]["items"].append(td._item("V9", "videos"))   # a video: Tidal's side only, never taken off
L = sync(lid)
is_("a Tidal song not in the library: stays on Tidal, not added to Plex", (50 in px.rks(p1), 50 in td.ns(s1)), (False, True))
is_("a library song Tidal hasn't: stays in Plex, not added to Tidal", (51 in px.rks(p1), 51 in td.ns(s1)), (True, False))
is_("a video stays on Tidal", any(x["id"] == "V9" for x in td.lists[s1]["items"]), True)
is_("each listed, with why", (sorted(x["rk"] for x in L["plexOnly"]), sorted(x["sid"] for x in L["svcOnly"])), (["51"], ["1050", "V9"]))
why = {x["sid"]: x["why"] for x in L["svcOnly"]}
is_("...and why (not in the library, or only maybe: either way not sure)", (why["1050"] in ("none", "review"), why["V9"]), (True, "unavailable"))
sync(lid)
is_("next time too: neither taken for a removal", (50 in td.ns(s1), 51 in px.rks(p1), any(x["id"] == "V9" for x in td.lists[s1]["items"])),
    (True, True, True))
# downloaded: in the library now, so it goes across
LIB[50] = lib_track(50)
relib()
L = sync(lid)
is_("once it's in the library, it goes in Plex", (50 in px.rks(p1), L["counts"]["svcOnly"]), (True, 1))
is_("...where it is on Tidal", px.rks(p1).index(50) == td.ns(s1).index(50), True)
# a one-sided song removed on its own side: gone, nothing else touched
px.lists[p1]["items"] = [x for x in px.lists[p1]["items"] if x[1] != "51"]
L = sync(lid)
is_("a Plex-only song removed in Plex: just gone", (51 in px.rks(p1), L["counts"]["plexOnly"]), (False, 0))

# ---------------------------------------------------------------- the service refusing a song
td.refuse.add("1006")
px.lists[p1]["items"].append(px._item("6"))
L = sync(lid)
is_("Tidal won't take it: kept in Plex, Plex's side only", (6 in px.rks(p1), 6 in td.ns(s1)), (True, False))
is_("...said why", {x["rk"]: x["why"] for x in L["plexOnly"]}.get("6"), "refused")
td.refuse.clear()

# ---------------------------------------------------------------- a new playlist, made on both sides
n_before = len(px.lists)
nlid = both.new("  Fresh   Mix ")
L = both.links[nlid]
is_("a new one: made in Plex and on Tidal, empty, named", (px.lists[L["plexId"]]["title"], px.rks(L["plexId"]), td.lists[L["svcId"]]["name"], td.ns(L["svcId"])),
    ("Fresh Mix", [], "Fresh Mix", []))
is_("...from Plex (it wins ties)", (L["origin"], len(px.lists)), ("plex", n_before + 1))
px.lists[L["plexId"]]["items"].append(px._item("7"))
td.lists[L["svcId"]]["items"].append(td._item("1008"))
L = sync(nlid)
is_("...then songs added on either side go to both, the same on each", (sorted(px.rks(L["plexId"])), px.rks(L["plexId"]) == td.ns(L["svcId"]), L["error"]), ([7, 8], True, None))
for name in ("", "   ", "x" * 201):
    try:
        both.new(name)
        bad.append(f"a new one named {name[:10]!r}: should have been refused")
    except app.ApiError:
        pass
real_remove = px.remove_item
px.remove_item = lambda pid, iid: None                  # (Plex keeps the song it was made with)
n_lists, n_td = len(px.lists), len(td.lists)
try:
    both.new("Stuck")
    bad.append("Plex wouldn't empty it: should have said so")
except app.ApiError as e:
    is_("Plex wouldn't empty it: said, and the Plex one deleted, nothing on Tidal", ("nothing was made" in str(e), len(px.lists), len(td.lists)),
        (True, n_lists, n_td))
px.remove_item = real_remove
real_create = td.create_playlist
td.create_playlist = lambda name, desc: (_ for _ in ()).throw(tidal.TidalError("Tidal said no", 500))
try:
    both.new("No Tidal")
    bad.append("Tidal wouldn't make it: should have said so")
except app.ApiError as e:
    is_("Tidal wouldn't make it: said, and the Plex one deleted", ("nothing was made" in str(e), len(px.lists)), (True, n_lists))
td.create_playlist = real_create
both.unlink(nlid)

# ---------------------------------------------------------------- the deletion guard
svc.save(bothGuard=None)                                                     # (the defaults: 33% or 10, whichever is fewer)
is_("the guard for 45 songs: 10, being fewer than a third", twoway.guard(45), 10)
is_("...for 12: a third (4)", twoway.guard(12), 4)
is_("...for 3: one song", twoway.guard(3), 1)
is_("...for 30: 10 (a third)", twoway.guard(30), 10)
big = px.make("Big One", range(1, 46))
blid = both.link(plex_id=big)
sb = sync(blid)["svcId"]
is_("a big one, linked", len(td.ns(sb)), 45)
px.lists[big]["items"] = px.lists[big]["items"][9:]                           # 9 gone in Plex: under 10
L = sync(blid)
is_("9 of 45 gone: synced (Tidal follows)", (L["held"], len(td.ns(sb))), (None, 36))
px.lists[big]["items"] = px.lists[big]["items"][10:]                          # 10 of 36 gone: the guard is 10
td.writes.clear()
L = sync(blid)
is_("10 of 36 gone in Plex: held back", (bool(L["held"]), "Held back" in (L["error"] or "")), (True, True))
is_("...and nothing was written", (td.writes, len(td.ns(sb))), ([], 36))
# (2026-11-21) Sync Anyway is for the songs that were shown: more gone since, and it's held again
shown, kept_items = dict(L["held"]), list(px.lists[big]["items"])
px.lists[big]["items"] = kept_items[5:]                                       # 5 more gone before it's pressed
both._sync([blid], shown)
L = both.links[blid]
is_("Sync Anyway for 10, when 15 would now go: held again, nothing written", (bool(L["held"]), (L["held"] or {}).get("plex"), td.writes, len(td.ns(sb))),
    (True, 15, [], 36))
both._sync([blid], True)
is_("...nor on a plain yes with no note of what was shown (an older page)", (bool(both.links[blid]["held"]), len(td.ns(sb))), (True, 36))
px.lists[big]["items"] = kept_items
L = sync(blid)
L = sync(blid, force=True)
is_("Sync Anyway: done", (L["held"], len(td.ns(sb)), L["error"]), (None, 26, None))
td.lists[sb]["items"] = td.lists[sb]["items"][:17]                            # 9 gone on Tidal (of 26: a third is 9)
px.writes.clear()
L = sync(blid)
is_("9 of 26 gone on Tidal: held back (a third, being fewer than 10)", (bool(L["held"]), px.writes, len(px.rks(big))), (True, [], 26))
# their own guard
both.set_guard(50, 100)
is_("their own guard: kept", (svc.cfg()["bothGuard"], both.status()["guard"]), ({"share": 50, "songs": 100}, [50, 100]))
L = sync(blid)
is_("...9 of 26 is under half: synced", (L["held"], len(px.rks(big))), (None, 17))
for share, songs in ((0, 10), (101, 10), (33, 0), (33, "10"), (True, 10)):
    try:
        both.set_guard(share, songs)
        bad.append(f"a guard of {share!r}% or {songs!r}: should have been refused")
    except app.ApiError:
        pass
svc.save(bothGuard={"share": "lots", "songs": -1})
is_("a guard that isn't one: the defaults", twoway.guard_setting(svc.cfg()), (33, 10))
svc.save(bothGuard=None)
small = px.make("Three", [21, 22, 23])
slid = both.link(plex_id=small)
sync(slid)
px.lists[small]["items"] = px.lists[small]["items"][1:]
is_("with the defaults, one gone from three: asked about", bool(sync(slid)["held"]), True)
svc.save(bothGuard={"share": 100, "songs": 10000})                          # (the rest: only all of one side gone holds)

# ---------------------------------------------------------------- a side deleted
# (2026-12-18, the owner's ask: "If I delete on one side only - the sync should set itself to not synced". It was held,
# asking, with Sync Anyway to make it again)
del px.lists[p1]
td.writes.clear()
both._sync([lid])
both.save()
is_("the Plex playlist deleted: no longer synced, nothing written", (lid in both.links, td.writes, svc.gone[-1]), (False, [], (lid, "plex")))
is_("...and Tidal's left as it was", 50 in td.ns(s1), True)
lid = both.link(svc_id=s1)      # (synced both ways again, from Tidal's: a new Plex copy)
L = sync(lid)
p1b = L["plexId"]
is_("linked again: made again from Tidal", (bool(p1b), px.rks(p1b) == [n for n in td.ns(s1) if n in LIB]), (True, True))

# ---------------------------------------------------------------- Plex not answering
px.down = True
td.writes.clear()
L = sync(lid)
is_("Plex not answering: an error, and nothing written", (bool(L["error"]), td.writes, L["plexId"]), (True, [], p1b))
px.down = False
# (audit 18 Dec) Plex answering with no playlist in its answer (plex.py's playlist() then raises IndexError or KeyError)
# isn't known to be a deleted one - that's Plex's 404: an error for this time, still synced, nothing written
px.playlist = lambda p: {"MediaContainer": {"Metadata": []}}["MediaContainer"]["Metadata"][0]
L = sync(lid)
is_("Plex answering without the playlist in it: an error, not taken as deleted",
    (bool(L["error"]), td.writes, L["plexId"], lid in both.links), (True, [], p1b, True))
del px.playlist
L = sync(lid)
is_("...and it syncs again once Plex answers properly", (L["error"], L["plexId"]), (None, p1b))

# ---------------------------------------------------------------- linking a one-way copy
up = px.make("Copied Up", [7, 8])
upsid = td.make("Copied Up", [7, 8])
svc.save(playlists=[up])
svc.backup.state["playlists"][up] = {"tidalId": upsid, "title": "Copied Up"}
ulid = both.link(svc_id=upsid)                       # (picked from Tidal's side: it's the copy of a Plex one)
is_("a copy of a Plex playlist: linked as the Plex one, came from Plex", (both.links[ulid]["plexId"], both.links[ulid]["svcId"], both.links[ulid]["origin"]),
    (up, upsid, "plex"))
is_("...no longer copied one way", (svc.cfg()["playlists"], up in svc.backup.state["playlists"]), ([], False))
L = sync(ulid)
is_("...and the first sync puts the two together, removing nothing", (px.rks(up), td.ns(upsid), L["error"]), ([7, 8], [7, 8], None))
dn = td.make("Brought Back", [9, 10])
dnp = px.make("Brought Back", [9])
svc.save(fromService=[dn])
svc.down.state["playlists"][dn] = {"plexId": dnp}
dlid = both.link(plex_id=dnp)
is_("a Plex copy of a Tidal one: linked, came from Tidal", (both.links[dlid]["svcId"], both.links[dlid]["origin"], svc.cfg()["fromService"]), (dn, "service", []))
L = sync(dlid)
is_("...put together", (px.rks(dnp), td.ns(dn)), ([9, 10], [9, 10]))
try:
    both.link(plex_id=dnp)
    bad.append("linked twice: should have been refused")
except app.ApiError:
    pass
smart = px.make("Smart", [1])
px.lists[smart]["smart"] = True
try:
    both.link(plex_id=smart)
    bad.append("a smart playlist: should have been refused")
except app.ApiError:
    pass

# ---------------------------------------------------------------- a new one from Tidal's side
fresh = td.make("Made on Tidal", [11, 50, 12])
flid = both.link(svc_id=fresh)
L = sync(flid)
is_("from Tidal: a Plex playlist made", (px.rks(L["plexId"]), L["origin"]), ([11, 50, 12], "service"))
t = td.lists[fresh]["items"]
td.lists[fresh]["items"] = [t[2], t[0], t[1]]
items = px.lists[L["plexId"]]["items"]
px.lists[L["plexId"]]["items"] = [items[1], items[0], items[2]]
L = sync(flid)
is_("both reordered: the side it came from (Tidal) wins", (px.rks(L["plexId"]), td.ns(fresh)), ([12, 11, 50], [12, 11, 50]))

# ---------------------------------------------------------------- the 2026-11-15 audit's findings
# the guard counts what a side loses once both sides' changes are put together
svc.save(bothGuard=None)                                                     # (33% or 10)
cb = px.make("Combined", range(1, 46))
cblid = both.link(plex_id=cb)
cbs = sync(cblid)["svcId"]
px.lists[cb]["items"] = px.lists[cb]["items"][9:]                            # 9 gone in Plex (songs 1-9)
td.lists[cbs]["items"] = td.lists[cbs]["items"][:-9]                         # 9 others gone on Tidal (37-45)
px.writes.clear(); td.writes.clear()
L = sync(cblid)
is_("9 gone in Plex and 9 others on Tidal: each would lose 18, so held", (bool(L["held"]), L["held"].get("plex"), L["held"].get("service")),
    (True, 18, 18))
is_("...and nothing written either side", (px.writes, td.writes), ([], []))
L = sync(cblid, force=True)
is_("Sync Anyway: both at 27", (L["held"], len(px.rks(cb)), len(td.ns(cbs))), (None, 27, 27))

# the Tidal playlist deleted (and 12 gone in Plex): no longer synced, the Plex one left as it is
del td.lists[cbs]
px.lists[cb]["items"] = px.lists[cb]["items"][12:]
px.writes.clear()
both._sync([cblid])
both.save()
is_("the Tidal playlist deleted: no longer synced, Plex's left as it is", (cblid in both.links, svc.gone[-1], len(px.rks(cb)), px.writes),
    (False, (cblid, "service"), 15, []))
svc.save(bothGuard={"share": 100, "songs": 10000})

# signed out of the service: an error, never "deleted"; the link and its playlist kept
so = px.make("Signed Out", [31, 32, 33])
solid = both.link(plex_id=so)
sos = sync(solid)["svcId"]
before = (json.dumps(both.links[solid]["base"]), td.n)
svc.signed_out = True
try:
    both._sync([solid])
    bad.append("signed out: the sync should have said so")
except tidal.TidalError as e:
    is_("signed out: said so", "Not signed in" in str(e), True)
L = both.links[solid]
is_("...nothing held as deleted, the link and its base as they were", (L["held"], L["svcId"], json.dumps(L["base"])), (None, sos, before[0]))
svc.signed_out = False
L = sync(solid)
is_("signed in again: the same Tidal playlist, none made", (L["svcId"], L["error"], td.n == before[1] or "create" not in td.writes[-3:]), (sos, None, True))
both.unlink(solid)

# a playlist the service's list hasn't caught up with (a new one): asked about itself, not made twice
real_lists = svc.lists
nlid = both.new("Lagging Behind")
ns_id = both.links[nlid]["svcId"]
svc.lists = lambda force=False, strict=False: [x for x in real_lists(force, strict) if x["id"] != ns_id]
n_lists = len(td.lists)
L = sync(nlid)
is_("not in the list yet: the same one, not another made", (L["svcId"], len(td.lists), L["error"]), (ns_id, n_lists, None))
svc.lists = real_lists
both.unlink(nlid)

# Plex not taking a song: the next sync puts it in, rather than taking it off the service
ft = td.make("Plex Drops One", [41, 42, 43])
ftlid = both.link(svc_id=ft)
real_create = px.create_playlist
px.create_playlist = lambda title, rks: real_create(title, rks[:-1])          # (Plex leaves the last one out)
L = sync(ftlid)
px.create_playlist = real_create
is_("Plex left one out when making it: said", ("reading it back didn't match" in (L["error"] or ""), px.rks(L["plexId"])), (True, [41, 42]))
L = sync(ftlid)
is_("...the next sync puts it in Plex, and Tidal keeps it", (px.rks(L["plexId"]), td.ns(ft), L["error"]), ([41, 42, 43], [41, 42, 43], None))
both.unlink(ftlid)

# a song twice on the service: asked about, not quietly taken out
tw = td.make("Twice", [44, 45, 44])
twlid = both.link(svc_id=tw)
td.writes.clear()
L = sync(twlid)
is_("a song twice on Tidal: held, said, nothing written", (L["held"]["repeats"], "more than once" in (L["error"] or ""), td.writes, L["plexId"]),
    (1, True, [], None))
shown = dict(L["held"])
td.lists[tw]["items"].append(td._item("1045"))
L = sync(twlid, force=shown)
is_("more repeats require a new confirmation", (L["held"]["repeats"], td.writes), (2, []))
td.lists[tw]["items"].pop(2)
L = sync(twlid, force=shown)
is_("a different repeated song requires confirmation even at the same count", (L["held"] != shown, td.writes), (True, []))
L = sync(twlid, force=True)
is_("...Sync Anyway: once each, both sides", (L["held"], td.ns(tw), px.rks(L["plexId"])), (None, [44, 45], [44, 45]))
both.unlink(twlid)

# two holds on one playlist (a repeat, and a lot gone): each is asked about in turn, and then it goes through.
# (deep review 2026-11-21: each stopped the sync when the other was let through, for ever)
svc.save(bothGuard=None)                                                     # (the defaults, for the guard to be one of them)
th = td.make("Two Holds", list(range(1, 13)))
thlid = both.link(svc_id=th)
L = sync(thlid)
is_("two holds: linked, twelve songs each side", (L["held"], len(px.rks(L["plexId"]))), (None, 12))
kept12 = td.lists[th]["items"]
td.lists[th]["items"] = kept12[5:] + [td._item(kept12[6]["id"])]              # 5 gone on Tidal, and one of the rest twice
td.writes.clear()
L = sync(thlid)
is_("first the repeat is asked about", ("repeats" in (L["held"] or {}), td.writes), (True, []))
L = sync(thlid, force=True)
is_("...then, that said yes to, the songs gone", ("limit" in (L["held"] or {}), len(px.rks(L["plexId"]))), (True, 12))
L = sync(thlid, force=True)
is_("...and with both said yes to, it goes through", (L["held"], len(px.rks(L["plexId"])), len(td.ns(th)), L.get("okd")), (None, 7, 7, None))
both.unlink(thlid)
svc.save(bothGuard={"share": 100, "songs": 10000})

# a song in the Plex playlist the library doesn't know (added in Plex since it was read): kept, not a stuck sync
od = px.make("Odd One", [46, 999])
odlid = both.link(plex_id=od)
ods = sync(odlid)["svcId"]
td.lists[ods]["items"].append(td._item("1047"))
L = sync(odlid)
is_("a Plex song the library doesn't know: kept, and Tidal's addition still reaches Plex", (L["error"], px.rks(od)), (None, [46, 47, 999]))
both.unlink(odlid)

# a service write that fails partway (Spotify takes out every copy of a song to remove a repeat, then
# won't put the staying one back): the next sync puts back what's missing there, not removing it from Plex
wf = px.make("Write Fails", [61, 62, 63, 64])
wf_lib = {n: lib_track(n) for n in (61, 62, 63, 64)}
LIB.update(wf_lib); CAT.update({str(1000 + n): td_track(n) for n in wf_lib}); relib()
wflid = both.link(plex_id=wf)
wfs = sync(wflid)["svcId"]
px.lists[wf]["items"] = [x for x in px.lists[wf]["items"] if x[1] != "62"]       # 62 taken out in Plex
real_remove = td.remove


def remove_too_much(pid, items):                    # (takes out 64 as well, then fails)
    real_remove(pid, items + [x for x in td.lists[pid]["items"] if x["id"] == "1064"])
    raise tidal.TidalError("Spotify wouldn't put them back", 429)


td.remove = remove_too_much
L = sync(wflid)
td.remove = real_remove
is_("the service write failed partway: said, and its side marked", (bool(L["error"]), "service" in (L.get("dirty") or [])), (True, True))
L = sync(wflid)
is_("...the next sync puts 64 back on Tidal, and Plex keeps it", (td.ns(wfs), px.rks(wf), L["error"], L.get("dirty")),
    ([61, 63, 64], [61, 63, 64], None, None))
both.unlink(wflid)

# linking while a one-way sync is running: refused (it would make a second Plex copy)
svc.syncing = True
try:
    both.link(plex_id=px.make("While Busy", [48]))
    bad.append("linking during a sync: should have been refused")
except app.ApiError as e:
    is_("linking while a sync runs: refused", e.status, 409)
svc.syncing = False
already = next(iter(both.links.values()))
try:
    both.link(plex_id=int(already["plexId"]))
    bad.append("an id as a number: should still be found linked")
except app.ApiError as e:
    is_("an id sent as a number is still one already linked", e.status, 409)

# ---------------------------------------------------------------- unlinking
both.unlink(flid)
is_("unlinked: both playlists stay", (flid in both.links, fresh in td.lists), (False, True))

# (2026-11-21, the user's rule) one way to both ways, both playlists already there: the first sync takes the order
# and the name from the one with more songs, and takes nothing out (the other's own kept by their neighbours)
gp = px.make("Plex Name", [1, 2, 3])
gs = td.make("Tidal Name", [4, 3, 2, 1, 5])
with svc.backup._lock:
    svc.backup.state["playlists"][gp] = {"tidalId": gs, "title": "Plex Name"}     # (Plex's, copied to Tidal)
glid = both.link(plex_id=gp)
L = sync(glid)
is_("Tidal's has more: its order and name on both sides, nothing taken out",
    (px.rks(gp), td.ns(gs), px.lists[gp]["title"], td.lists[gs]["name"], L["error"]),
    ([4, 3, 2, 1, 5], [4, 3, 2, 1, 5], "Tidal Name", "Tidal Name", None))
both.unlink(glid)
hp = px.make("Bigger In Plex", [6, 7, 8, 9])
hs = td.make("Smaller On Tidal", [10, 9])
svc.down.state["playlists"][hs] = {"plexId": hp}                                      # (Tidal's, brought back)
hlid = both.link(svc_id=hs)
L = sync(hlid)
is_("Plex's has more (though it came from Tidal): Plex's order and name, Tidal's own song kept by its neighbour",
    (px.rks(hp), td.ns(hs), px.lists[hp]["title"], td.lists[hs]["name"]),
    ([10, 6, 7, 8, 9], [10, 6, 7, 8, 9], "Bigger In Plex", "Bigger In Plex"))
both.unlink(hlid)

# (2026-11-21) a playlist's sync changed on the service's page, from both ways to one way: the same pair
# kept, the one the other's copy, so neither side is made again
cp = px.make("Switch To Copy", [1, 2])
clid = both.link(plex_id=cp)
csid = sync(clid)["svcId"]
nt = len(td.lists)
both.unlink(clid, then="copy")
is_("both ways -> copied to Tidal: kept to copy, with its Tidal playlist as the copy",
    (cp in svc.cfg().get("playlists", []), (svc.backup.state["playlists"].get(cp) or {}).get("tidalId"), clid in both.links),
    (True, csid, False))
is_("...the service's list says it's the copy", next(x for x in svc.lists() if x["id"] == csid)["copyOf"], cp)
is_("...and nothing was made", len(td.lists), nt)
bp = td.make("Switch Back", [5, 6])
blid = both.link(svc_id=bp)
bpid = sync(blid)["plexId"]
both.unlink(blid, then="back")
is_("both ways -> brought back to Plex: chosen, with its Plex playlist as the copy",
    (bp in svc.down.chosen(), svc.down.plex_copies().get(bpid), blid in both.links), (True, bp, False))
td.lists[bp]["items"].append(td._item("1007"))
npl = len(px.lists)
svc.down._sync([bp])
svc.down.save()
is_("...its next sync goes into that same Plex playlist: nothing made", (len(px.lists), px.rks(bpid)), (npl, [5, 6, 7]))
nlid2 = both.link(plex_id=px.make("Never Synced", [1]))
try:
    both.unlink(nlid2, then="copy")
    got = None
except app.ApiError as e:
    got = e.status
is_("one not on both sides yet can't be switched (and stays linked)", (got, nlid2 in both.links), (409, True))
try:
    both.unlink(nlid2, then="sideways")
    got = None
except app.ApiError as e:
    got = e.status
is_("...nor to a way there isn't", got, 400)
both.unlink(nlid2)

# (2026-11-21) asked to sync both ways once more before the change: the two put together first, then the change
import time  # noqa: E402
import threading  # noqa: E402
sp = px.make("Sync First", [11, 12])
slid = both.link(plex_id=sp)
ssid = sync(slid)["svcId"]
td.lists[ssid]["items"].append(td._item("1013"))           # (added on Tidal since: would come off a plain copy)
# (audit 2026-11-27, M23: the sync can finish before the next line looks, so it's held at its end until it has)
gate, real_sync = threading.Event(), both.sync


def _held(ids, **k):
    a = k.get("after")
    if a:
        k["after"] = lambda e: (gate.wait(60), a(e))
    return real_sync(ids, **k)


both.sync = _held
both.switch_after_sync(slid, "copy")
both.sync = real_sync
is_("sync first: said while it goes", (both.links.get(slid) or {}).get("switching"), "copy")
gate.set()
want = ([11, 12, 13], [11, 12, 13], False, True, ssid)
got = lambda: (px.rks(sp), td.ns(ssid), slid in both.links, sp in svc.cfg().get("playlists", []),  # noqa: E731
               (svc.backup.state["playlists"].get(sp) or {}).get("tidalId"))
for _ in range(1200):                                      # (until it's all done: not between two of its steps)
    if got() == want or (both.links.get(slid) or {}).get("switchError"):
        break
    time.sleep(0.05)
is_("...then the change: the song added on Tidal is in Plex too, and it's copied from Plex now", got(), want)
fp = px.make("Sync First Fails", [14])
flid2 = both.link(plex_id=fp)
sync(flid2)
px.down = True
both.switch_after_sync(flid2, "copy")
for _ in range(1200):                                      # (the error written, not just "switching" gone: the step before it)
    if not both.running and "switching" not in both.links[flid2] and both.links[flid2].get("switchError"):
        break
    time.sleep(0.05)
px.down = False
is_("...a sync first that didn't go through: nothing changed, and it says so",
    (flid2 in both.links, fp in svc.cfg().get("playlists", []), (both.links[flid2].get("switchError") or "")[:11]),
    (True, False, "Not changed"))
both.unlink(flid2)

# (2026-11-21) Sync Now for all three ways: each that has playlists, one after the other, never alongside
import threading  # noqa: E402
import time as _t  # noqa: E402
import musicservices as _ms  # noqa: E402
order, real_down, real_both = [], svc.down.sync, svc.both.sync
overlap = []


def _rec(name, real):
    def f(*a, **k):
        if svc.syncing or svc.down.running or svc.both.running:
            overlap.append(name)
        order.append(name)
        return real(*a, **k)
    return f


svc.sync = lambda ids, gen=None: order.append("copy")
svc.down.sync, svc.both.sync = _rec("back", real_down), _rec("both", real_both)
svc.all_running, svc._sync_lock = False, threading.Lock()
_ms.Service.sync_all(svc)
is_("Sync Now for all: running at once", svc.all_running, True)
try:
    _ms.Service.sync_all(svc)
    got = None
except app.ApiError as e:
    got = e.status
is_("...asked again meanwhile: refused", got, 409)
for _ in range(1200):                                      # (up to a minute on a busy PC; it stops once it's over)
    if not svc.all_running:
        break
    _t.sleep(0.05)
is_("...the three ways in turn, none alongside another, and it's over", (order, overlap, svc.all_running),
    (["copy", "back", "both"], [], False))
# a step that never ends isn't waited for for good: the nightly syncs skip while Sync Now is going (audit 2026-11-29)
_long, _ms.SYNC_ALL_LONGEST = _ms.SYNC_ALL_LONGEST, 0.3
order.clear()
svc.sync = lambda ids, gen=None: setattr(svc, "syncing", True)
_ms.Service.sync_all(svc)
for _ in range(200):
    if not svc.all_running:
        break
    _t.sleep(0.05)
is_("Sync Now: a step that never ends is let go, and nothing is started alongside it", (svc.all_running, order), (False, []))
svc.syncing, _ms.SYNC_ALL_LONGEST = False, _long
svc.down.sync, svc.both.sync = real_down, real_both
del svc.sync

# ---------------------------------------------------------------- the 2026-11-17 audit's findings
svc.save(bothGuard={"share": 100, "songs": 10000})
# a count the service left out (YouTube Music, at times) isn't taken as an empty playlist on the first sync
miss = td.make("Count Missing", [21, 22, 23])
real_lists = svc.lists
svc.lists = lambda force=False, strict=False: [{**p, "count": 0, "countKnown": False} if p["id"] == miss else p
                                               for p in real_lists(force, strict)]
mlid = both.link(svc_id=miss)
L = sync(mlid)
svc.lists = real_lists
is_("a count left out: the playlist is read, not emptied", (td.ns(miss), px.rks(L["plexId"])), ([21, 22, 23], [21, 22, 23]))

# a song the service withdrew (Spotify: an entry with no song) stays in Plex, and isn't sent back
W = {}
td.withdrawn = lambda pid: W.get(pid, 0)
wp = px.make("Withdrawn", [31, 32, 33])
wlid = both.link(plex_id=wp)
L = sync(wlid)
wsid = L["svcId"]
is_("withdrawn: both sides start the same", td.ns(wsid), [31, 32, 33])
td.lists[wsid]["items"] = [x for x in td.lists[wsid]["items"] if x["id"] != "1032"]
W[wsid] = 1
L = sync(wlid)
is_("a withdrawn song stays in Plex, and isn't sent back", (px.rks(wp), td.ns(wsid), L["error"]), ([31, 32, 33], [31, 33], None))
is_("...it's said as withdrawn", [x["why"] for x in L.get("plexOnly") or []] if L.get("plexOnly") is not None else L["counts"]["plexOnly"],
    ["withdrawn"] if L.get("plexOnly") is not None else 1)
L = sync(wlid)
is_("...and the next sync leaves it be", (px.rks(wp), td.ns(wsid), L["error"]), ([31, 32, 33], [31, 33], None))
# more gone than Spotify shows newly empty: asked about, nothing changed; Sync Anyway takes them out
# (one more empty entry than at the last sync, and two songs gone - 30 Nov 2026: it was every empty entry there)
td.lists[wsid]["items"] = []
W[wsid] = 2
L = sync(wlid)
is_("more gone than withdrawn: held, nothing changed", (px.rks(wp), bool(L["held"]), "withdrawn" in (L["error"] or "")), ([31, 32, 33], True, True))
L = sync(wlid, force=True)
is_("...Sync Anyway takes the removed ones out of Plex", (px.rks(wp), L["held"]), ([32], None))
del td.withdrawn

# a name longer than a service keeping the playlist in step takes: cut on both sides, and it stays put (2026-11-21:
# the service cutting it itself read as a rename there, so the name went back and forth)
LONG = "Long Name " * 5                                   # (50 characters)
svc.name_limit = lambda pid: (20, "Spotify")
lnp = px.make(LONG, [41, 42])
lnlid = both.link(plex_id=lnp)
L = sync(lnlid)
cut = LONG[:20].rstrip()
is_("a name too long for a service: cut in Plex and on the service, to the lowest limit",
    (px.lists[lnp]["title"], td.lists[L["svcId"]]["name"], L["error"]), (cut, cut, None))
writes = len(px.writes)
L = sync(lnlid)
is_("...and the next sync leaves the name be", (px.lists[lnp]["title"], td.lists[L["svcId"]]["name"], len(px.writes)),
    (cut, cut, writes))
px.lists[lnp]["title"] = LONG                            # (renamed long again in Plex itself)
L = sync(lnlid)
is_("...renamed long in Plex itself: cut again at the next sync", (px.lists[lnp]["title"], td.lists[L["svcId"]]["name"]), (cut, cut))
both.unlink(lnlid)
del svc.name_limit

# ---------------------------------------------------------------- never also one way (the routes)
owner_svc = app.SERVICES["tidal"]
owner_svc.backup = tidal.Backup(os.path.join(tmp, "owner-tidal.json"), owner_svc.connect, owner_svc.plex, owner_svc.name)
app.auth.save_setting = lambda k, v: app.auth.settings.__setitem__(k, v)
app.auth.settings["tidal"] = {"clientId": "APP", "refresh": "x"}
owner_svc.both.links["x"] = {"plexId": "700", "svcId": "T700", "origin": "plex", "base": None}
owner_svc.lists = lambda force=False, strict=False: [{"id": "T700", "name": "Both", "copyOf": None}]


def call(p, body, request_machine="test"):
    h = app.Handler.__new__(app.Handler)
    from types import SimpleNamespace
    h.px = SimpleNamespace(machine_id=request_machine)
    h.uid, h.command = OWNER, "POST"
    h.headers = {"Host": "x"}
    h._https = lambda: True
    h._body = lambda: json.loads(json.dumps(body))
    h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
    try:
        h._service_routes(owner_svc, p)
        return h.out
    except app.ApiError as e:
        return (e.status, str(e))


app.plex = type("CurrentPlex", (), {"machine_id": "test"})()
is_("a request admitted on another server cannot start a backup", call("/sync", {}, request_machine="old")[0], 409)
is_("a selection shown on another server cannot start a backup", call("/sync", {"ids": ["701"], "machineId": "old"})[0], 409)
is_("a selection shown on another server cannot change the nightly backup", call("/playlists", {"ids": ["701"], "machineId": "old"})[0], 409)
call("/playlists", {"ids": ["700", "701"], "machineId": "test"})
is_("a Both Ways playlist can't be ticked to copy one way", app.auth.settings["tidal"]["playlists"], ["701"])
is_("...nor to bring back", call("/from/playlists", {"ids": ["T700"]})[0], 400)
# (2026-11-21) Sync Anyway on a held copy: the hold as the page showed it goes to the sync, for that one only
got = {}
_real_sync, _real_connect = owner_svc.sync, owner_svc.connect
owner_svc.sync = lambda ids, gen=None, let_through=None: got.update(ids=ids, lt=let_through)
owner_svc.connect = lambda: None
call("/sync", {"ids": ["701"], "machineId": "test", "force": True, "held": {"sig": "abc", "lose": 8}})
is_("Sync Anyway on a held copy: that hold, for that playlist", got, {"ids": ["701"], "lt": {"701": "abc"}})
call("/sync", {"ids": ["701"], "machineId": "test"})
is_("...a plain Sync Now lets nothing through", got.get("lt"), None)
owner_svc.sync, owner_svc.connect = _real_sync, _real_connect

# ---------------------------------------------------------------- a song put in as another of the service's ids
# (22 Nov 2026: YouTube Music put "Smoko" in as another video of it. Both Ways' base kept the one asked for, so the
# next sync took that one as taken off the service, and took the song out of Plex.) Song 57 goes in as id 2057,
# the same song on the service.
CAT["2057"] = td_track(57) | {"ratingKey": "2057"}
td.SWAPS, td.swap = True, {"1057": "2057"}
_search = td.search
td.search = lambda q: [i for i in _search(q) if i != "2057"]      # (found as 1057; it goes in as 2057)
sp57 = px.make("Swapped", [55, 56])
l57 = both.link(plex_id=sp57)
L = sync(l57)
s57 = L["svcId"]
px.lists[sp57]["items"].append(px._item("57"))                               # added in Plex
L = sync(l57)
is_("a song put in as another id: the sync comes out right", (L["error"], [x["id"] for x in td.lists[s57]["items"]]),
    (None, ["1055", "1056", "2057"]))
is_("...the base has the id that went in", L["base"], [["55", "1055"], ["56", "1056"], ["57", "2057"]])
is_("...and the song's match goes to it", svc.backup.state["matches"]["57"].get("id"), "2057")
px.writes.clear(); td.writes.clear()
L = sync(l57)
is_("...so the next sync keeps it in Plex and writes nothing", (px.rks(sp57), px.writes, td.writes, L["error"]),
    ([55, 56, 57], [], [], None))

# ---------------------------------------------------------------- the page's song list (2026-11-22)
px.lists[sp57]["items"].append(px._item("51"))                               # (song 51: not on Tidal - only a maybe there)
L = sync(l57)
sg = both.songs(l57)
is_("the songs: every one in order, which side it's on, and why a one-sided one is",
    [(s["side"], s["rk"], s["sid"], s.get("why")) for s in sg["songs"]],
    [("both", "55", "1055", None), ("both", "56", "1056", None), ("both", "57", "2057", None), ("plex", "51", None, "review")])
is_("...named from the library", sg["songs"][0]["title"], LIB[55]["title"])
is_("...and only what a list shows (no file, plays...)", sorted(sg["songs"][3]), ["album", "artist", "duration", "rk", "sid", "side", "title", "why"])
# (Refresh Songs, 2026-11-22) songs added on the service after a sync weren't on the list until the next one: read
# now, they are - as is one added in Plex, and one taken off a side - with nothing written, and the base unchanged
td.lists[s57]["items"] += [td._item("1058"), td._item("u-gone")]                 # added on the service (one it withdrew)
px.lists[sp57]["items"].append(px._item("59"))                                    # added in Plex
px.lists[sp57]["items"] = [x for x in px.lists[sp57]["items"] if x[1] != "56"]    # taken off Plex
was = [list(x) for x in both.links[l57]["base"]]
px.writes.clear(); td.writes.clear()
is_("as at the last sync, the new ones aren't on the list", [s.get("since") for s in both.songs(l57)["songs"]], [None] * 4)
sg = both.songs(l57, live=True)
is_("Refresh: what's changed on either side since the last sync, after the rest",
    [(s["side"], s["rk"], s["sid"], s.get("since"), s.get("from")) for s in sg["songs"]],
    [("both", "55", "1055", None, None), ("both", "56", "1056", "gone", "plex"), ("both", "57", "2057", None, None),
     ("plex", "51", None, None, None), ("plex", "59", None, "added", None), ("service", None, "1058", "added", None),
     ("service", None, "u-gone", "added", None)])
is_("...named (from the library, and the service's own)", (sg["songs"][4]["title"], sg["songs"][5]["title"]),
    (LIB[59]["title"], CAT["1058"]["title"]))
is_("...one the service won't play said so", sg["songs"][6].get("unavailable"), True)
is_("...both read", (sg["read"], bool(sg.get("readAt"))), ({"plex": True, "service": True}, True))
is_("...and nothing written, nothing remembered", (px.writes, td.writes, both.links[l57]["base"]), ([], [], was))
px.down = True
try:
    both.songs(l57, live=True)
    is_("Refresh with Plex not answering: said, not taken as deleted", True, False)
except app.ApiError as e:
    is_("Refresh with Plex not answering: said, not taken as deleted", e.status, 503)
px.down = False
L = sync(l57)
is_("...and the next sync carries it all across", (sorted(px.rks(sp57)), L["error"]), ([51, 55, 57, 58, 59], None))
try:
    both.songs("nope")
    is_("an unknown link's songs: refused", True, False)
except app.ApiError as e:
    is_("an unknown link's songs: refused", e.status, 404)
del td.SWAPS, td.search
td.swap = {}

# (2026-11-21) the service's list marks the ones synced both ways with their Plex half, for Add to
# Playlist to offer only that (static/app.js addTargets): the real Service.lists, with a fake self
import time  # noqa: E402
import musicservices  # noqa: E402


class _FakeBoth:
    links = {"L1": {"plexId": "P1", "svcId": "S1"}, "L2": {"plexId": None, "svcId": "S2"}, "L3": {"plexId": "P3"}}


class _FakeSvc:
    both = _FakeBoth()
    cache = {"lists": [{"id": "S1", "name": "Linked"}, {"id": "S2", "name": "Linked, Plex half unknown"},
                       {"id": "S3", "name": "Copy"}, {"id": "S4", "name": "Plain"}], "at": time.time()}
    backup = type("B", (), {"state": {"playlists": {"P9": {"tidalId": "S3"}}}})()

    def signed_in(self):
        return True


got = {p["id"]: (p.get("copyOf"), p.get("bothWith")) for p in musicservices.Service.lists(_FakeSvc())}
is_("lists: the ones synced both ways say their Plex half; a copy says what it's a copy of; others neither",
    got, {"S1": (None, "P1"), "S2": (None, True), "S3": ("P9", None), "S4": (None, None)})
_FakeSvc.both = None
is_("...and with no Both Ways at all, none is marked",
    [p.get("bothWith") for p in musicservices.Service.lists(_FakeSvc())], [None] * 4)

# ---------------------------------------------------------------- a pull on the list: every sync read now (2026-11-22)
# (it re-read only the names: a song added on either side since a sync didn't show till the next one.) The real
# Service.refresh_all and its readers, on the stand-ins: a copy to Tidal, one brought back to Plex, and Both Ways,
# each changed on a side after its sync - said, and nothing written.
for f in ("refresh_all", "_copy_now", "_back_now", "_both_now", "songs", "_songs", "live_result", "uploading", "_mine"):
    setattr(FakeService, f, getattr(musicservices.Service, f))
svc.signed_out = False
svc.cache = {"lists": None, "at": 0, "tracks": {}}       # (as a real Service has)
cp = px.make("Refresh Copy", [1, 2, 3])
svc.save(playlists=[cp])
svc.backup.sync([cp])
tcp = svc.backup.state["playlists"][cp]["tidalId"]
bs = td.make("Refresh Back", [4, 5])
svc.save(fromService=[bs])
svc.down._sync([bs])
rl = both.link(plex_id=px.make("Refresh Both", [7, 8]))
sync(rl)
rs = both.links[rl]["svcId"]
px.lists[cp]["items"].append(px._item("6"))                      # copy: a song added in Plex...
td.lists[tcp]["items"].append(td._item("1009"))                  # ...and one put on the copy by hand
td.lists[bs]["items"].append(td._item("1010"))                   # brought back: a song added on Tidal
td.lists[rs]["items"].append(td._item("1011"))                   # both ways: a song added on Tidal...
px.lists[both.links[rl]["plexId"]]["items"].append(px._item("12"))   # ...and one in Plex
px.writes.clear(); td.writes.clear()
now = svc.refresh_all()
c, b_, w = now["copies"].get(cp, {}), now["back"].get(bs, {}), now["both"].get(rl, {})
is_("pull: a copy - Plex's new song to go on (matched before), the one put on the copy to come off",
    (c.get("plex"), c.get("svc"), c.get("toGo"), c.get("toFind"), c.get("toCome"), c.get("error")), (4, 4, 1, 0, 1, None))
is_("pull: brought back - the song added on Tidal to go into Plex",
    (b_.get("svc"), b_.get("plex"), b_.get("toGo"), b_.get("toCome"), b_.get("error")), (3, 2, 1, 0, None))
is_("pull: both ways - a song added on each side",
    (w.get("svcAdded"), w.get("plexAdded"), w.get("svcGone"), w.get("plexGone"), w.get("error")), (1, 1, 0, 0, None))
is_("pull: nothing written to Plex or Tidal", (px.writes, td.writes), ([], []))
is_("pull: nothing synced (the copy's last sync and Both Ways' base as they were)",
    (svc.backup.state["playlists"][cp].get("tracks"), [r for r, _ in both.links[rl]["base"]]), (3, ["7", "8"]))
# (in the background, as the page asks for it: followed as it goes, each playlist there once it's read)
for f in ("refresh_start", "refresh_state"):
    setattr(FakeService, f, getattr(musicservices.Service, f))
is_("pull in the background: nothing yet", svc.refresh_state(), {"running": False})
first = svc.refresh_start()
is_("...started", (first["running"], {"back", "both", "copies", "done", "total"} <= set(first)), (True, True))
svc._rthread.join(60)
last = svc.refresh_state()
is_("...done: every one read, Both Ways first and a copy last", (last["running"], last["done"] == last["total"] > 0,
    last["copies"].get(cp, {}).get("toCome"), last["back"].get(bs, {}).get("toGo"), last["both"].get(rl, {}).get("svcAdded")),
    (False, True, 1, 1, 1))
is_("...nothing written", (px.writes, td.writes), ([], []))
# (one the service says hasn't changed since it was last read isn't read again: the Tidal copy of a 2000-song
# playlist took most of two minutes; one it says has changed is, and one it doesn't say about always is)
reads = []
_items, _ptracks = FakeTidal.items, FakeTidal.playlist_tracks
FakeTidal.items = lambda self, pid: reads.append(pid) or _items(self, pid)
FakeTidal.playlist_tracks = lambda self, pid: reads.append(pid) or _ptracks(self, pid)
td.lists[tcp]["mod"] = td.lists[bs]["mod"] = "t1"
svc.refresh_all()
reads.clear()
now = svc.refresh_all()
is_("pull again, nothing changed on Tidal: the copy and the brought-back one not read again", (tcp in reads, bs in reads), (False, False))
is_("...still said as read before", (now["copies"][cp].get("toCome"), now["copies"][cp].get("unchanged"), now["back"][bs].get("toGo")), (1, True, 1))
px.lists[cp]["items"].append(px._item("13"))
is_("...Plex always read: a song added there since shows", svc.refresh_all()["copies"][cp].get("plex"), 5)
td.lists[tcp]["items"].append(td._item("1014")); td.lists[tcp]["mod"] = "t2"
td.lists[bs]["items"].append(td._item("1015")); td.lists[bs]["mod"] = "t2"
reads.clear()
now = svc.refresh_all()
is_("changed on Tidal since: read again", (tcp in reads, bs in reads, now["copies"][cp].get("toCome"), now["back"][bs].get("svc")), (True, True, 2, 4))
td.lists[tcp].pop("mod"); reads.clear()
svc.refresh_all()
is_("a service that doesn't say when it changed: read every time", tcp in reads, True)
FakeTidal.items, FakeTidal.playlist_tracks = _items, _ptracks
_si = FakeService.signed_in
FakeService.signed_in = lambda self: False
try:
    svc.refresh_all()
    is_("pull signed out: said", True, False)
except app.ApiError as e:
    is_("pull signed out: said", e.status, 401)
FakeService.signed_in = _si

# ---------------------------------------------------------------- the 2026-11-27 audit's findings
svc.save(bothGuard={"share": 100, "songs": 10000})
# a change of how it syncs, with its sync first: one that failed before it got to the playlist changes nothing
# (the service not answering as the sync began left the link looking clean, and the change went ahead unmerged)
ap = px.make("Merge Missed", [31, 32])
alid = both.link(plex_id=ap)
asid = sync(alid)["svcId"]
px.lists[ap]["items"].append(px._item("33"))        # (added in Plex since: all it has to lose as the copy)
svc.signed_out = True
both.switch_after_sync(alid, "back")
both.switcher.join(20)
svc.signed_out = False
is_("a sync first that never reached the playlist: not changed, said, the Plex song still there",
    (both.switcher.is_alive(), alid in both.links, asid in svc.down.chosen(), (both.links[alid].get("switchError") or "")[:11],
     px.rks(ap)), (False, True, False, "Not changed", [31, 32, 33]))
# ...and with the way to go back to (a one-way sync's direction changed, direction.py): back as it was, with why
both.switch_after_sync(alid, "copy")
both.switcher.join(20)
is_("(now it goes through: copied from Plex)", (alid in both.links, ap in svc.cfg().get("playlists", [])), (False, True))
alid = both.link(plex_id=ap)
td.lists[asid]["items"].append(td._item("1034"))    # (added on Tidal since)
svc.signed_out = True
both.switch_after_sync(alid, "back", otherwise="copy", origin="service", origin_before="plex")
both.switcher.join(20)
svc.signed_out = False
rec = svc.backup.state["playlists"].get(ap) or {}
is_("a merge that never reached the playlist: back to a copy from Plex, not turned round, and it says why",
    (alid in both.links, ap in svc.cfg().get("playlists", []), asid in svc.down.chosen(), "Not signed in" in (rec.get("error") or ""),
     td.ns(asid)), (False, True, False, True, [31, 32, 33, 34]))
svc.save(playlists=[x for x in svc.cfg()["playlists"] if x != ap])
svc.backup.state["playlists"].pop(ap, None)

# a sync tried again after it had written Plex but not finished: the song it put in Plex goes with the service's
# own version of it, not with another version found by looking it up (which then went on the service as well)
CAT["2040"] = {**td_track(40), "ratingKey": "2040", "explicit": True}
svc.backup.state["matches"].pop("40", None)     # (looked up afresh: the explicit one is what a lookup picks)
is_("(looked up, Plex's song 40 is the other version)", svc.backup.match_for(td, LIB[40]).get("id"), "2040")
vp = px.make("Two Versions", [38, 39])
vlid = both.link(plex_id=vp)
vsid = sync(vlid)["svcId"]
td.lists[vsid]["items"].append(td._item("1040"))    # (added on Tidal...
px.lists[vp]["items"].append(px._item("40"))        # ...and in Plex by the sync that didn't finish: the base without it)
L = sync(vlid)
is_("new on both sides at once: one song, the service's own version kept, no second one added",
    ([x["id"] for x in td.lists[vsid]["items"]], px.rks(vp), L["base"][-1], L["error"]),
    (["1038", "1039", "1040"], [38, 39, 40], ["40", "1040"], None))
del CAT["2040"]

# the service's copy reading as empty a moment after it read as full: its trouble, nothing added again
ep = px.make("Reads Empty", [41, 42, 43])
elid = both.link(plex_id=ep)
esid = sync(elid)["svcId"]
px.lists[ep]["items"].append(px._item("44"))
_items0 = FakeTidal.items
FakeTidal.items = lambda self, pid: [] if pid == esid else _items0(self, pid)
td.writes.clear()
L = sync(elid)
FakeTidal.items = _items0
is_("the service read as empty just before writing: left as it is, and said", (td.writes, td.ns(esid), "gave no songs" in (L["error"] or "")),
    ([], [41, 42, 43], True))
L = sync(elid)
is_("...the next sync, read properly: only the new song goes on", (td.ns(esid), px.rks(ep), L["error"]), ([41, 42, 43, 44], [41, 42, 43, 44], None))

# a Plex playlist another of their services already writes into can't sync both ways with this one too
op = px.make("Kept By Another", [45, 46])


class _OtherBoth:
    @staticmethod
    def plex_ids():
        return {op}


class _Other:
    key, name, down, both = "ytm", "YouTube Music", None, _OtherBoth


_real_ytm = getattr(app, "ytm_for", None)
app.ytm_for = lambda uid: _Other
try:
    both.link(plex_id=op)
    got = None
except app.ApiError as e:
    got = (e.status, "YouTube Music" in str(e))
is_("a playlist another service writes into: not linked both ways here", (got, op in both.plex_ids()), ((409, True), False))
if _real_ytm is None:
    del app.ytm_for
else:
    app.ytm_for = _real_ytm
is_("...one nobody else writes: linked as ever", bool(both.link(plex_id=op)), True)

# adding songs is never sent twice: an answer that was only lost isn't a reason to add them again
import urllib.error  # noqa: E402


def _tidal_add(fail):
    t = object.__new__(tidal.Tidal)
    t._access = lambda force=False: "x"
    calls = []

    def urlopen(req, timeout=0):
        calls.append(req.get_method())
        raise fail
    real, real_sleep = tidal.urllib.request.urlopen, tidal.time.sleep
    tidal.urllib.request.urlopen, tidal.time.sleep = urlopen, lambda s: None
    try:
        t.add("p", ["1"])
        said = None
    except tidal.TidalError as e:
        said = str(e)
    finally:
        tidal.urllib.request.urlopen, tidal.time.sleep = real, real_sleep
    return len(calls), bool(said)


is_("an add that timed out (it may have gone in): not sent again, an error", _tidal_add(TimeoutError("timed out")), (1, True))
is_("...nor after the service's own error", _tidal_add(urllib.error.HTTPError("u", 502, "Bad Gateway", {}, None)), (1, True))
is_("...one that never connected is tried again", _tidal_add(urllib.error.URLError(ConnectionRefusedError()))[0], 3)

# ...nor is making a playlist (review 2026-11-27): its answer lost, the playlist may be there, and made again
# that one's left behind. The person's playlists are looked at: one of that name that's new is the one made.
import io  # noqa: E402
import ytmusic  # noqa: E402


def _tidal_create(fail, makes=True, old=()):
    """Tidal's create_playlist against a stand-in for its HTTP: the making `fail`s (after it's made, if `makes`).
    Returns (times the making was sent, playlists of that name after, the id given back or None for an error)."""
    t = object.__new__(tidal.Tidal)
    t._access, t.country = (lambda force=False: "x"), "AU"
    lists, posts = [{"id": f"old{n}", "name": name} for n, name in enumerate(old)], []

    def urlopen(req, timeout=0):
        if req.get_method() == "GET":
            return io.BytesIO(json.dumps({"data": [{"id": p["id"], "type": "playlists", "attributes": {"name": p["name"]}}
                                                   for p in lists], "included": [], "links": {}}).encode())
        posts.append(json.loads(req.data)["data"]["attributes"]["name"])
        if makes:
            lists.append({"id": f"new{len(posts)}", "name": posts[-1]})
        if fail:
            raise fail
        return io.BytesIO(json.dumps({"data": {"id": lists[-1]["id"]}}).encode())
    real, real_sleep, real_looks = tidal.urllib.request.urlopen, tidal.time.sleep, tidal.CREATE_LOOKS
    tidal.urllib.request.urlopen, tidal.time.sleep, tidal.CREATE_LOOKS = urlopen, (lambda s: None), (0, 0)
    try:
        got = t.create_playlist("Lost Answer", "d")
    except tidal.TidalError:
        got = None
    finally:
        tidal.urllib.request.urlopen, tidal.time.sleep, tidal.CREATE_LOOKS = real, real_sleep, real_looks
    return len(posts), [p["id"] for p in lists if p["name"] == "Lost Answer"], got


is_("a playlist made as ever", _tidal_create(None), (1, ["new1"], "new1"))
is_("a playlist made, its answer lost: sent once, and the one made is found and used",
    _tidal_create(TimeoutError("timed out")), (1, ["new1"], "new1"))
is_("...the service's own error after making it: the same", _tidal_create(urllib.error.HTTPError("u", 502, "Bad Gateway", {}, None)),
    (1, ["new1"], "new1"))
is_("...not made at all: an error, not sent again, and one of that name from before never taken for it",
    _tidal_create(TimeoutError("timed out"), makes=False, old=["Lost Answer"]), (1, ["old0"], None))
is_("...refused outright: an error, as ever", _tidal_create(urllib.error.HTTPError("u", 400, "Bad Request", {}, None), makes=False),
    (1, [], None))


class _YtmApi:
    """ytmusicapi as create_playlist uses it; the making fails after it's made."""

    def __init__(self, fail, makes=True):
        self.fail, self.makes, self.sent = fail, makes, 0
        self.lists = [{"playlistId": "PLold", "title": "Lost Answer", "count": "3"}]

    def get_library_playlists(self, limit=None):
        return list(self.lists)

    def create_playlist(self, title, description, privacy_status="PRIVATE"):
        self.sent += 1
        if self.makes:
            self.lists.append({"playlistId": f"PLnew{self.sent}", "title": title, "count": "0"})
        if self.fail:
            raise self.fail
        return self.lists[-1]["playlistId"]


def _ytm_create(fail, makes=True):
    y = object.__new__(ytmusic.YTMusic)
    api = _YtmApi(fail, makes)
    y.session, y._locks, y.renew, y.on_auth = api, {id(api): threading.Lock()}, None, None
    real_sleep, real_looks, real_print = tidal.time.sleep, tidal.CREATE_LOOKS, getattr(ytmusic, "print", None)
    tidal.time.sleep, tidal.CREATE_LOOKS, ytmusic.print = (lambda s: None), (0, 0), (lambda *a, **k: None)
    try:
        got = y.create_playlist("Lost Answer", "d")
    except tidal.TidalError:
        got = None
    finally:
        tidal.time.sleep, tidal.CREATE_LOOKS = real_sleep, real_looks
        del ytmusic.print
    return api.sent, [p["playlistId"] for p in api.lists], got


is_("YouTube Music: a playlist made as ever", _ytm_create(None), (1, ["PLold", "PLnew1"], "PLnew1"))
is_("...its answer lost (or garbled): sent once, the one made found and used, not the one of that name from before",
    (_ytm_create(TimeoutError("timed out")), _ytm_create(ValueError("Expecting value"))),
    ((1, ["PLold", "PLnew1"], "PLnew1"), (1, ["PLold", "PLnew1"], "PLnew1")))
is_("...not made at all: an error, not sent again", _ytm_create(TimeoutError("timed out"), makes=False), (1, ["PLold"], None))

# ---------------------------------------------------------------- the 2026-11-30 audit's findings
# Four ways Both Ways lost songs for good: a library file replaced read as the song taken out; a short read of a
# playlist read as songs taken out; the service's write taking off a song added there since the read; and a song
# YouTube Music had withdrawn read as taken out.
import plex as plexmod  # noqa: E402
svc.save(bothGuard={"share": 100, "songs": 10000})
_pause, tidal.Backup.READBACK_PAUSE = tidal.Backup.READBACK_PAUSE, 0

# ---- 1. a file replaced in the library (ripped again, a better copy): Plex gives it a new number and drops the
# old one from the playlist by itself. Not a removal: the song stays on the service, and the new file goes in.
ra = px.make("Replaced", range(1, 21))
ralid = both.link(plex_id=ra)
L = sync(ralid)
rs = L["svcId"]
is_("replaced: both sides start the same", (px.rks(ra), td.ns(rs)), (list(range(1, 21)), list(range(1, 21))))


def replace_file(pid, n, new=None):
    """Song n's file leaves the library (as `new`, if given: the same song under a new number), and Plex takes
    the old one out of the playlist itself."""
    old = LIB.pop(n)
    px.lists[pid]["items"] = [x for x in px.lists[pid]["items"] if x[1] != str(n)]
    if new:
        LIB[new] = {**{k: v for k, v in old.items() if not k.startswith("_")}, "ratingKey": str(new), "file": f"L:\\Music\\{new}.flac"}
    relib()
    return old


replace_file(ra, 7, 107)
td.writes.clear()
L = sync(ralid)
is_("a file replaced in the library: its song stays on Tidal, nothing taken off there",
    (7 in td.ns(rs), td.writes, L["error"], L["held"]), (True, [], None, None))
is_("...and the new file goes into the Plex playlist, at the song's place",
    px.rks(ra), list(range(1, 7)) + [107] + list(range(8, 21)))
is_("...the pair has the new file", (["107", "1007"] in L["base"], [b for b in L["base"] if b[0] == "7"]), (True, []))
px.writes.clear()
L = sync(ralid)
is_("...and the next sync has nothing to do", (px.writes, td.writes, L["error"]), ([], [], None))

# a file gone with no new copy in the library: the service keeps its song, looked for again at each sync
old8 = replace_file(ra, 8)
L = sync(ralid)
is_("a file gone from the library with no new copy: the song stays on Tidal",
    (8 in td.ns(rs), td.writes, L["error"], L["held"]), (True, [], None, None))
is_("...as Tidal's only, to be looked for again", ([None, "1008"] in L["base"], [x["sid"] for x in L["svcOnly"]]), (True, ["1008"]))
LIB[108] = {**{k: v for k, v in old8.items() if not k.startswith("_")}, "ratingKey": "108", "file": "L:\\Music\\108.flac"}
relib()
L = sync(ralid)
is_("...its new copy turns up later: into the Plex playlist, at its place",
    (px.rks(ra), td.ns(rs) == list(range(1, 21)), L["error"]), (list(range(1, 7)) + [107, 108] + list(range(9, 21)), True, None))

# a song really taken out by hand, on either side, still goes from the other
px.lists[ra]["items"] = [x for x in px.lists[ra]["items"] if x[1] != "9"]
L = sync(ralid)
is_("taken out of the Plex playlist by hand (its file still in the library): taken off Tidal, as ever",
    (9 in px.rks(ra), 9 in td.ns(rs), L["error"]), (False, False, None))
td.lists[rs]["items"] = [x for x in td.lists[rs]["items"] if x["id"] != "1010"]
L = sync(ralid)
is_("taken off Tidal by hand: taken out of Plex, as ever", (10 in px.rks(ra), 10 in td.ns(rs), L["error"]), (False, False, None))

# Plex has forgotten a song that StormAmp's copy of the library still lists (not read again yet): nothing guessed
px.forgot.add("11")
px.lists[ra]["items"] = [x for x in px.lists[ra]["items"] if x[1] != "11"]
px.writes.clear(); td.writes.clear()
L = sync(ralid)
is_("gone from Plex's library, still in StormAmp's copy of it: nothing done, and said",
    (11 in td.ns(rs), px.writes, td.writes, "hasn't caught up" in (L["error"] or "")), (True, [], [], True))
_real_lib = app._lib["lib"]
app._lib["lib"] = matcher.Library([])
for rk in list(px.forgot):
    LIB.pop(int(rk))
L = sync(ralid)
is_("...and with an empty library: nothing done, and said",
    (11 in td.ns(rs), px.writes, td.writes, "library is empty" in (L["error"] or "")), (True, [], [], True))
app._lib["lib"] = _real_lib
relib()
app._lib["loading"] = True
L = sync(ralid)
app._lib["loading"] = False
is_("...and while the library is being read: nothing done, and said",
    (11 in td.ns(rs), px.writes, td.writes, "being read again" in (L["error"] or "")), (True, [], [], True))
L = sync(ralid)
is_("...the library read again: the song stays on Tidal (no new copy), nothing taken off",
    (11 in td.ns(rs), td.writes, L["error"], [None, "1011"] in L["base"]), (True, [], None, True))
px.forgot.clear()

# a song the service never had (51), its file replaced: found again by what it was called, kept where it was
ro = px.make("Replaced, Plex Only", [52, 51, 53])
rolid = both.link(plex_id=ro)
L = sync(rolid)
is_("replaced, Plex's only: before", (px.rks(ro), td.ns(L["svcId"]), [x["rk"] for x in L["plexOnly"]]), ([52, 51, 53], [52, 53], ["51"]))
replace_file(ro, 51, 151)
L = sync(rolid)
is_("a file replaced that only Plex had: the new one goes back in, at its place",
    (px.rks(ro), td.ns(L["svcId"]), L["error"]), ([52, 151, 53], [52, 53], None))

# with the deletion guard as it comes (one song of three would hold): a file replaced isn't a song lost
svc.save(bothGuard=None)
rg = px.make("Replaced, Guarded", [13, 14, 15])
rglid = both.link(plex_id=rg)
L = sync(rglid)
replace_file(rg, 13, 113)
L = sync(rglid)
is_("a file replaced doesn't count as a song lost: not held",
    (L["held"], px.rks(rg), td.ns(L["svcId"]), L["error"]), (None, [113, 14, 15], [13, 14, 15], None))
px.lists[rg]["items"] = [x for x in px.lists[rg]["items"] if x[1] != "14"]
td.writes.clear()
L = sync(rglid)
is_("...and one really taken out is still held by the guard", (bool(L["held"]), td.writes, td.ns(L["svcId"])), (True, [], [13, 14, 15]))

# ---- 2. a playlist read short, with no error, isn't songs taken out
sr = px.make("Short Read", range(15, 40))
srlid = both.link(plex_id=sr)
L = sync(srlid)
ss = L["svcId"]
real_tracks, n = td.playlist_tracks, {"n": 0}


def short_once(pid):
    out = real_tracks(pid)
    n["n"] += pid == ss
    return out[:-5] if pid == ss and n["n"] == 1 else out


td.playlist_tracks = short_once
px.lists[sr]["items"].append(px._item("41"))                    # (a change in Plex as well: the service gets written)
px.writes.clear(); td.writes.clear()
L = sync(srlid)
td.playlist_tracks = real_tracks
is_("the service's playlist read 5 short (under the guard), Plex changed too: nothing written, and said",
    (px.writes, td.writes, len(px.rks(sr)), len(td.ns(ss)), "read differently twice" in (L["error"] or "")), ([], [], 26, 25, True))
L = sync(srlid)
is_("...read in full at the next sync: nothing lost", (px.rks(sr), td.ns(ss), L["error"]), (list(range(15, 40)) + [41], list(range(15, 40)) + [41], None))
real_items, n = px.playlist_items, {"n": 0}


def plex_short_once(pid):
    out = real_items(pid)
    n["n"] += pid == sr
    return out[:-5] if pid == sr and n["n"] == 1 else out


px.playlist_items = plex_short_once
td.lists[ss]["items"].append(td._item("1042"))
px.writes.clear(); td.writes.clear()
L = sync(srlid)
px.playlist_items = real_items
is_("the Plex playlist read 5 short: nothing written, and said",
    (px.writes, td.writes, len(px.rks(sr)), len(td.ns(ss)), "Plex playlist read differently twice" in (L["error"] or "")),
    ([], [], 26, 27, True))
L = sync(srlid)
is_("...read in full at the next sync: nothing lost", (px.rks(sr), td.ns(ss), L["error"]), (list(range(15, 40)) + [41, 42], list(range(15, 40)) + [41, 42], None))
# short the same way twice running (no telling): what wasn't read is never taken off the service, and comes back
td.playlist_tracks = lambda pid: real_tracks(pid)[:-5] if pid == ss else real_tracks(pid)
px.lists[sr]["items"].append(px._item("43"))
L = sync(srlid)
td.playlist_tracks = real_tracks
is_("a read short the same way twice: the songs not read stay on the service", (sorted(td.ns(ss)), L["error"]), (list(range(15, 40)) + [41, 42, 43], None))
L = sync(srlid)
is_("...and are back in Plex at the next sync", (sorted(px.rks(sr)), px.rks(sr) == td.ns(ss), L["error"]), (list(range(15, 40)) + [41, 42, 43], True, None))
svc.save(bothGuard={"share": 100, "songs": 10000})

# Plex's own list reading (plex.Plex._paged): a list that stops a few short of Plex's count is read again, and has
# to come out the same


def paged(*reads, total=25):
    """What _paged makes of a list of `total` that Plex hands out as `reads` (how many each whole read gives)."""
    pp, left, calls = object.__new__(plexmod.Plex), list(reads), []

    def req(method, path, params=None, timeout=120):
        start = params["X-Plex-Container-Start"]
        if start == 0:
            calls.append(left.pop(0))
        rows = [{"ratingKey": str(i), "playlistItemID": i} for i in range(calls[-1])]
        return {"MediaContainer": {"totalSize": total, "Metadata": rows[start:start + params["X-Plex-Container-Size"]]}}
    pp._req = req
    try:
        return len(pp._paged("/playlists/1/items")), len(calls)
    except PlexError as e:
        return str(e), len(calls)


is_("Plex's list, all there: read once", paged(25), (25, 1))
is_("...a few short, then all there: an error, not a short list", (isinstance(paged(22, 25)[0], str), paged(22, 25)[1]), (True, 2))
is_("...a few short both times, the same: Plex counting what it doesn't list, taken as it is", paged(22, 22), (22, 2))
is_("...a lot short: an error, as ever", isinstance(paged(10)[0], str), True)

# ---- 3. the service's write takes off only what the sync decided to: a song added there between its read and
# its write stays, and reaches Plex at the next sync
md = px.make("Mid Sync", range(21, 40))
mdlid = both.link(plex_id=md)
L = sync(mdlid)
ms = L["svcId"]
items = [x for x in reversed(px.lists[md]["items"]) if x[1] != "22"]
px.lists[md]["items"] = items + [px._item("41")]                # (Plex: turned round, one out, one in)
want = [n for n in range(39, 20, -1) if n != 22] + [41]
real_svc_items, done = td.items, []


def items_with_add(pid):
    if pid == ms and not done:
        done.append(1)
        td.lists[ms]["items"].append(td._item("1045"))          # (added on Tidal just now, mid-sync)
    return real_svc_items(pid)


td.items = items_with_add
L = sync(mdlid)
td.items = real_svc_items
is_("a song added on the service between the sync's read and its write is left there", (45 in td.ns(ms), L["error"]), (True, None))
is_("...with the sync's own changes all made around it (order, one off, one on)",
    ([n for n in td.ns(ms) if n != 45], px.rks(md)), (want, want))
L = sync(mdlid)
is_("...and the next sync brings it to Plex", (45 in px.rks(md), 45 in td.ns(ms), px.rks(md) == td.ns(ms), L["error"]), (True, True, True, None))
# the same song added on both sides at once, the service's during the sync: once on the service, not twice
px.lists[md]["items"].append(px._item("46"))
done.clear()


def items_with_same(pid):
    if pid == ms and not done:
        done.append(1)
        td.lists[ms]["items"].append(td._item("1046"))
    return real_svc_items(pid)


td.items = items_with_same
L = sync(mdlid)
td.items = real_svc_items
is_("the song Plex added, added on the service too mid-sync: there once", (td.ns(ms).count(46), px.rks(md).count(46), L["error"]), (1, 1, None))

# ---- the guard still holds a big removal
svc.save(bothGuard=None)
gp = px.make("Guarded", range(15, 40))
glid = both.link(plex_id=gp)
gs = sync(glid)["svcId"]
px.lists[gp]["items"] = px.lists[gp]["items"][9:]               # (9 of 25 gone: a third is 9)
td.writes.clear()
L = sync(glid)
is_("9 of 25 taken out in Plex: held back, nothing written", (bool(L["held"]), "Held back" in (L["error"] or ""), td.writes, len(td.ns(gs))),
    (True, True, [], 25))
L = sync(glid, force=True)
is_("...Sync Anyway: taken off the service", (L["held"], len(td.ns(gs)), L["error"]), (None, 16, None))
svc.save(bothGuard={"share": 100, "songs": 10000})

# ---- 4. YouTube Music: the real ytmusic.YTMusic over a stand-in for ytmusicapi. A song it has withdrawn (listed
# with no video) isn't a song taken out; a playlist is read whole or not at all; its write leaves a song added since
import threading as _th  # noqa: E402
import ytmusic as _ytm  # noqa: E402


class YtApi:
    """Just enough of ytmusicapi.YTMusic for a sync: video v<n> is library song n. short: how many entries each
    coming whole read leaves off its end, saying nothing; over: how many more its count says than it lists."""

    def __init__(self):
        self.lists, self.n, self.removes, self.adds, self.short, self.over = {}, 0, [], [], [], 0
        # (audit 4 Dec) list_only: how many playlists the list of them gives, the rest left off with nothing said (as
        # ytmusicapi does when a page comes back empty); fail_get: {playlist: what asking for it raises instead}
        self.list_only, self.fail_get = None, {}

    def row(self, n):
        s = song(n)
        return {"videoId": f"v{n}", "title": s["title"], "artists": [{"name": s["artist"]}], "album": {"name": s["album"]},
                "duration_seconds": s["duration"] // 1000, "isAvailable": True, "isExplicit": False}

    def entry(self, n):
        self.n += 1
        return {**self.row(n), "setVideoId": f"S{self.n}"}

    def get_account_info(self):
        return {"accountName": "Owner", "channelHandle": "@owner"}

    def search(self, q, filter=None, scope=None, limit=10):
        if scope:
            return []
        words = set(q.lower().split())
        hits = sorted(range(1, 61), key=lambda n: -len(words & set((song(n)["title"] + " " + song(n)["artist"]).lower().split())))
        return [self.row(n) for n in hits[:limit]]

    def get_library_playlists(self, limit=None):
        return [{"playlistId": k, "title": v["title"], "description": v["desc"], "count": str(len(v["entries"]))}
                for k, v in self.lists.items()][:self.list_only]

    def get_playlist(self, pid, limit=None):
        if pid in self.fail_get:
            raise self.fail_get[pid]
        if pid not in self.lists:       # (as ytmusicapi says YouTube Music's own "no such playlist")
            raise Exception("Server returned HTTP 404: Not Found.\nRequested entity was not found.")
        p = self.lists[pid]
        cut = self.short.pop(0) if self.short and limit is None else 0
        return {"title": p["title"], "description": p["desc"], "trackCount": len(p["entries"]) + self.over,
                "tracks": [dict(e) for e in p["entries"]][:len(p["entries"]) - cut]}

    def create_playlist(self, name, desc, privacy_status=None):
        self.n += 1
        self.lists[f"PL{self.n}"] = {"title": name, "desc": desc, "entries": []}
        return f"PL{self.n}"

    def edit_playlist(self, pid, title=None, description=None, moveItem=None):
        p = self.lists[pid]
        if title is not None:
            p.update(title=title, desc=description or "")
        if moveItem:
            item, before = moveItem if isinstance(moveItem, tuple) else (moveItem, None)
            e = next(x for x in p["entries"] if x["setVideoId"] == item)
            p["entries"].remove(e)
            p["entries"].insert(next((i for i, x in enumerate(p["entries"]) if x["setVideoId"] == before), len(p["entries"])), e)
        return "STATUS_SUCCEEDED"

    def add_playlist_items(self, pid, ids, duplicates=False):
        self.adds.append(list(ids))
        made = [self.entry(int(i[1:])) for i in ids]
        self.lists[pid]["entries"] += made
        return {"status": "STATUS_SUCCEEDED", "playlistEditResults": [{"videoId": e["videoId"], "setVideoId": e["setVideoId"]} for e in made]}

    def remove_playlist_items(self, pid, videos):
        self.removes.append([v["videoId"] for v in videos])
        gone = {v["setVideoId"] for v in videos}
        self.lists[pid]["entries"] = [e for e in self.lists[pid]["entries"] if e["setVideoId"] not in gone]
        return "STATUS_SUCCEEDED"

    def vs(self, pid):
        return [int(e["videoId"][1:]) if e.get("videoId") else None for e in self.lists[pid]["entries"]]


class YtService(FakeService):
    key, name = "ytmusic", "YouTube Music"

    def __init__(self, client):
        self.px, self.td, self.config, self.syncing = px, client, {"bothGuard": {"share": 100, "songs": 10000}}, False
        self.backup = tidal.Backup(os.path.join(tmp, "ytm.json"), self.connect, self.plex, self.name)
        self.down = downsync.DownSync(os.path.join(tmp, "ytm-down.json"), self)
        self.both = twoway.TwoWay(os.path.join(tmp, "ytm-both.json"), self)

    def lists(self, force=False, strict=False):
        return [{**p, "copyOf": None} for p in self.td.my_playlists()]


yapi = YtApi()
ytd = object.__new__(_ytm.YTMusic)
ytd.session, ytd._seen, ytd._locks, ytd.renew, ytd.on_auth = yapi, {}, {id(yapi): _th.Lock()}, None, None
_ypause, _ytm.YTMusic.READBACK_PAUSE = _ytm.YTMusic.READBACK_PAUSE, 0
ysvc = YtService(ytd)


def ysync(lid, force=False):
    ysvc.both._sync([lid], dict(ysvc.both.links[lid].get("held") or {}) if force is True else force)
    return ysvc.both.links[lid]


yp = px.make("On YouTube Music", range(31, 37))
ylid = ysvc.both.link(plex_id=yp)
L = ysync(ylid)
ys = L["svcId"]
is_("YouTube Music: a Plex playlist synced both ways", (yapi.vs(ys), px.rks(yp), L["error"]), (list(range(31, 37)), list(range(31, 37)), None))
# a song YouTube Music has withdrawn: its entry stays, with no video (it was then given its entry's id for a
# song id, which made it another song: the old one read as taken out, and went from Plex)
e34 = next(e for e in yapi.lists[ys]["entries"] if e["videoId"] == "v34")
e34.update(videoId=None, isAvailable=False, title="Song unavailable", artists=None, album=None)
is_("...a withdrawn entry read: no song id made up for it, and counted",
    ([t["ratingKey"] for t in ytd.playlist_tracks(ys)], ytd.withdrawn(ys)), (["v31", "v32", "v33", "", "v35", "v36"], 1))
px.writes.clear()
L = ysync(ylid)
is_("a song YouTube Music has withdrawn stays in Plex, and nothing is taken off either side",
    (px.rks(yp), px.writes, yapi.removes, L["error"], L["held"]), (list(range(31, 37)), [], [], None, None))
is_("...said as withdrawn", [(x["rk"], x["why"]) for x in L["plexOnly"]], [("34", "withdrawn")])
adds = len(yapi.adds)
L = ysync(ylid)
is_("...and the next sync leaves it be (not sent again)", (px.rks(yp), px.writes, yapi.removes, len(yapi.adds), L["error"]),
    (list(range(31, 37)), [], [], adds, None))
# a song really taken off on YouTube Music still goes from Plex (with a withdrawn entry in the playlist as well:
# "Dead Row", below)
yp2 = px.make("On YouTube Music 2", range(31, 37))
ylid2 = ysvc.both.link(plex_id=yp2)
L = ysync(ylid2)
ys2 = L["svcId"]
yapi.lists[ys2]["entries"] = [e for e in yapi.lists[ys2]["entries"] if e["videoId"] != "v35"]
L = ysync(ylid2)
is_("a song taken off on YouTube Music by hand: taken out of Plex, as ever", (px.rks(yp2), yapi.vs(ys2), L["error"]),
    ([31, 32, 33, 34, 36], [31, 32, 33, 34, 36], None))

# a playlist read whole, or not at all
yapi.short = [2]
is_("YouTube Music: a read that stops short of the playlist's own count is read again", len(ytd.playlist_tracks(ys2)), 5)
yapi.short = [2, 1, 3]
try:
    got = len(ytd.playlist_tracks(ys2))
except tidal.TidalError as e:
    got = str(e)
is_("...short a different way each time: an error, never a part of the playlist", "differently each time" in str(got), True)
yapi.short, yapi.over = [], 1
is_("...its count one more than it lists, every time (an entry it doesn't list): read as it is", len(ytd.playlist_tracks(ys2)), 5)
yapi.over = 0
yapi.short = [2, 1, 3]
px.lists[yp2]["items"].append(px._item("37"))
px.writes.clear()
adds = len(yapi.adds)
L = ysync(ylid2)
is_("a sync whose read of YouTube Music can't be trusted: nothing written, and said",
    (px.writes, yapi.removes, len(yapi.adds), "differently each time" in (L["error"] or "")), ([], [], adds, True))
yapi.short = []
# its write leaves a song added on YouTube Music since the read
real_yitems, done = ytd.items, []


def yitems_with_add(pid):
    if pid == ys2 and not done:
        done.append(1)
        yapi.lists[ys2]["entries"].append(yapi.entry(38))
    return real_yitems(pid)


ytd.items = yitems_with_add
L = ysync(ylid2)
del ytd.items
is_("YouTube Music: a song added there mid-sync is left, Plex's own addition made", (yapi.vs(ys2), yapi.removes, L["error"]),
    ([31, 32, 33, 34, 36, 38, 37], [], None))
L = ysync(ylid2)
is_("...and it's in Plex after the next sync", (sorted(px.rks(yp2)), L["error"]), ([31, 32, 33, 34, 36, 37, 38], None))
_ytm.YTMusic.READBACK_PAUSE, tidal.Backup.READBACK_PAUSE = _ypause, _pause

# ---------------------------------------------------------------- the review of those fixes (30 Nov 2026)
tidal.Backup.READBACK_PAUSE = _ytm.YTMusic.READBACK_PAUSE = 0
# ---- a withdrawn entry stays in the service's playlist for good: it accounts for the one song that went with it,
# not for every song taken out by hand afterwards (those were kept in Plex for ever, with nothing said)
yp3 = px.make("Dead Row", range(31, 37))
ylid3 = ysvc.both.link(plex_id=yp3)
L = ysync(ylid3)
ys3 = L["svcId"]
dead = next(e for e in yapi.lists[ys3]["entries"] if e["videoId"] == "v34")
dead.update(videoId=None, isAvailable=False, title="Song unavailable", artists=None, album=None)
L = ysync(ylid3)
is_("dead row: the withdrawn song stays in Plex", (px.rks(yp3), L["withdrawn"], L["error"]), (list(range(31, 37)), ["v34"], None))
for v in (35, 36, 31):
    yapi.lists[ys3]["entries"] = [e for e in yapi.lists[ys3]["entries"] if e["videoId"] != f"v{v}"]
    L = ysync(ylid3)
    is_(f"...song {v} taken off YouTube Music by hand afterwards, the dead row still there: out of Plex",
        (v in px.rks(yp3), L["error"], L["held"], L["withdrawn"]), (False, None, None, ["v34"]))
is_("...and what's left is the same both sides, the withdrawn one in Plex only", (px.rks(yp3), yapi.vs(ys3)), ([32, 33, 34], [32, 33, None]))
# the same on a service that only counts its empty entries (Spotify)
td.withdrawn = lambda pid: W.get(pid, 0)
dp = px.make("Dead Row, Counted", [31, 32, 33, 34])
dlid = both.link(plex_id=dp)
L = sync(dlid)
ds = L["svcId"]
td.lists[ds]["items"] = [x for x in td.lists[ds]["items"] if x["id"] != "1032"]
W[ds] = 1
L = sync(dlid)
is_("counted empties: the withdrawn song stays in Plex", (px.rks(dp), td.ns(ds), L["empties"]), ([31, 32, 33, 34], [31, 33, 34], 1))
td.lists[ds]["items"] = [x for x in td.lists[ds]["items"] if x["id"] != "1033"]
L = sync(dlid)
is_("...a song taken off by hand afterwards: out of Plex",
    (px.rks(dp), td.ns(ds), L["error"], L["held"]), ([31, 32, 34], [31, 34], None, None))
td.lists[ds]["items"] = [x for x in td.lists[ds]["items"] if x["id"] != "1034"]
W[ds] = 2
L = sync(dlid)
is_("...and a second song withdrawn later (one more empty entry): that one stays in Plex", (px.rks(dp), td.ns(ds), L["withdrawn"]),
    ([31, 32, 34], [31], ["1032", "1034"]))
del td.withdrawn

# ---- a "Song deleted" entry never reaches StormAmp (ytmusicapi leaves it out of the list). A KNOWN LIMIT, decided
# at the second review (30 Nov 2026): such a song reads as taken off by hand, and goes from Plex, as it always has.
# The playlist's own count being one more than its list was taken as the sign of one for a few hours, and isn't any
# more: the count comes and goes (left out of a read, or a moment behind a removal), which swallowed removals made
# by hand and, the other way, took a truly withdrawn song out of Plex unasked.
yp5 = px.make("Song Deleted", range(31, 37))
ylid5 = ysvc.both.link(plex_id=yp5)
L = ysync(ylid5)
ys5 = L["svcId"]
yapi.lists[ys5]["entries"] = [e for e in yapi.lists[ys5]["entries"] if e["videoId"] != "v33"]
yapi.over = 1                                                   # (YouTube Music still counts it)
px.writes.clear()
L = ysync(ylid5)
is_("a song YouTube Music deleted (counted, not listed) reads as taken off by hand: out of Plex (the known limit)",
    (px.rks(yp5), L["error"], L["held"], L["withdrawn"], L["empties"]), ([31, 32, 34, 35, 36], None, None, None, 0))
yapi.lists[ys5]["entries"] = [e for e in yapi.lists[ys5]["entries"] if e["videoId"] != "v32"]
L = ysync(ylid5)
is_("...and so does one taken off by hand after that, the count still one over", (px.rks(yp5), L["error"], L["held"]), ([31, 34, 35, 36], None, None))
yapi.over = 0

# ---- a song only Plex had, its file replaced, the new copy not in the library yet: set aside and looked for
# again at each sync (it was dropped for good, nothing said), without the page's list of Plex-only songs
svc.save(bothGuard=None)
ro2 = px.make("Set Aside", [52, 151, 53, 54])                   # (151: the library's song 51, which Tidal hasn't got)
ro2lid = both.link(plex_id=ro2)
L = sync(ro2lid)
L["plexOnly"] = []                                              # (as past its 300: not what it goes by)
# (its length left out as well, here, until the third review: with no length a song now only comes back as the
# matcher's own pick - "No Length", below - and the matcher takes another song of nearly this name for it)
old151, old52 = replace_file(ro2, 151), replace_file(ro2, 52)
L = sync(ro2lid)
is_("files gone, no new copies yet: the Plex-only song is set aside, nothing held, nothing off the service",
    (px.rks(ro2), td.ns(L["svcId"]), L["error"], L["held"], [(a["title"], a["was"], a["after"]) for a in L.get("aside") or []]),
    ([53, 54], [52, 53, 54], None, None, [(song(51)["title"], "151", [None, "1052"])]))
L = sync(ro2lid)
is_("...still set aside at the next sync", [a["was"] for a in L.get("aside") or []], ["151"])
for o, n in ((old151, 251), (old52, 152)):
    LIB[n] = {**{k: v for k, v in o.items() if not k.startswith("_")}, "ratingKey": str(n), "file": f"L:\\Music\\{n}.flac"}
relib()
L = sync(ro2lid)
is_("...the new copies scanned a sync later: both back in the Plex playlist, where they were",
    (px.rks(ro2), td.ns(L["svcId"]), L["error"], L.get("aside")), ([152, 251, 53, 54], [52, 53, 54], None, None))
# never found: given up on after a year, not kept for ever
ga = px.make("Given Up", [54, 251])
galid = both.link(plex_id=ga)
L = sync(galid)
replace_file(ga, 251)
L = sync(galid)
is_("set aside (again)", [a["was"] for a in L.get("aside") or []], ["251"])
L["aside"][0]["at"] -= twoway.ASIDE_FOR + 60
L = sync(galid)
is_("...no new copy in a year: no longer looked for", (L.get("aside"), px.rks(ga), L["error"]), (None, [54], None))
svc.save(bothGuard={"share": 100, "songs": 10000})

# ---- "is the file still on the server" is asked as the owner (whose library it is), not as the person syncing: a
# file in a part of the library not shared with them reads as "no such item" to them
class OwnerPlex:
    machine_id = "SERVER"

    def has_item(self, rk):
        return int(rk) in LIB


op = px.make("Shared Person", [53, 54, 55])
oplid = both.link(plex_id=op)
L = sync(oplid)
_app_plex, app.plex, px.machine_id = app.plex, OwnerPlex(), "SERVER"
px.has_item = lambda rk: False                                  # (what Plex tells this person about anything)
px.lists[op]["items"] = [x for x in px.lists[op]["items"] if x[1] != "54"]
L = sync(oplid)
app.plex = _app_plex
del px.has_item, px.machine_id
is_("a song taken out by hand by someone Plex won't show the file to: off the service, no hold",
    (px.rks(op), td.ns(L["svcId"]), L["error"], L["held"]), ([53, 55], [53, 55], None, None))

# ---- the real plex.Plex.has_item, over a stand-in for the network: only Plex's own "no such item" is "gone"
import urllib.error as _ue  # noqa: E402


class _Answer:
    def __init__(self, body):
        self.body = body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def read(self):
        return json.dumps(self.body).encode()


def has_item(answer):
    pp = object.__new__(plexmod.Plex)
    pp.url, pp._token = "http://plex.invalid:32400", "token"
    asked = []

    def urlopen(req, timeout=None):
        asked.append(req.full_url)
        if isinstance(answer, Exception):
            raise answer
        return _Answer(answer)
    real, plexmod.urllib.request.urlopen = plexmod.urllib.request.urlopen, urlopen
    try:
        return pp.has_item("77"), asked
    except PlexError as e:
        return f"error {e.status}", asked
    finally:
        plexmod.urllib.request.urlopen = real


is_("has_item: Plex has it", has_item({"MediaContainer": {"Metadata": [{"ratingKey": "77"}]}}),
    (True, ["http://plex.invalid:32400/library/metadata/77"]))
is_("...Plex says there's no such item: gone", has_item(_ue.HTTPError("u", 404, "Not Found", {}, None))[0], False)
is_("...Plex in trouble: an error, never gone", has_item(_ue.HTTPError("u", 500, "Server Error", {}, None))[0], "error 500")
is_("...Plex not reached: an error, never gone", has_item(_ue.URLError("refused"))[0], "error None")
is_("...the answer cut short: an error, never gone", has_item(TimeoutError("timed out"))[0], "error None")
_ytm.YTMusic.READBACK_PAUSE, tidal.Backup.READBACK_PAUSE = _ypause, _pause

# ---------------------------------------------------------------- the second review of those fixes (30 Nov 2026)
import contextlib  # noqa: E402
tidal.Backup.READBACK_PAUSE = _ytm.YTMusic.READBACK_PAUSE = 0
svc.save(bothGuard={"share": 100, "songs": 10000})
for n in (70, 77):
    LIB[n] = lib_track(n)                                       # (two more library songs Tidal hasn't got)


def new_copy(old, new):
    """The song `old` (a library track) in the library again, as the file numbered `new`."""
    LIB[new] = {**{k: v for k, v in old.items() if not k.startswith("_")}, "ratingKey": str(new), "file": f"L:\\Music\\{new}.flac"}
    relib()


def waiting(L):
    return [a["was"] for a in L.get("aside") or []]


# ---- a song set aside never comes back as a file the playlist already had: a second copy of it that the person
# has since taken out by hand was put back for it, and stayed on the service
new_copy(LIB[5], 305)
tw = px.make("Twins", [4, 5, 305, 6])
twlid = both.link(plex_id=tw)
L = sync(twlid)
tws = L["svcId"]
replace_file(tw, 305)
L = sync(twlid)
is_("twins: one copy's file deleted, set aside", (waiting(L), px.rks(tw), td.ns(tws)), (["305"], [4, 5, 6], [4, 5, 6]))
px.lists[tw]["items"] = [x for x in px.lists[tw]["items"] if x[1] != "5"]
L = sync(twlid)
is_("...then the other copy taken out by hand: gone from both sides, not put back for the one set aside",
    (px.rks(tw), td.ns(tws), L["error"], L["held"]), ([4, 6], [4, 6], None, None))
L = sync(twlid)
is_("...nor at the sync after that (it's a file the playlist had when the other was set aside)",
    (px.rks(tw), td.ns(tws), waiting(L)), ([4, 6], [4, 6], ["305"]))
# the same in one go: one copy's file deleted and the other copy taken out by hand between two syncs
new_copy(LIB[70], 351)
t2 = px.make("Twins At Once", [53, 70, 351, 54])
t2lid = both.link(plex_id=t2)
L = sync(t2lid)
replace_file(t2, 70)
px.lists[t2]["items"] = [x for x in px.lists[t2]["items"] if x[1] != "351"]
L = sync(t2lid)
is_("one copy's file deleted and the other taken out by hand at once: the one taken out stays out",
    (px.rks(t2), waiting(L), L["error"]), ([53, 54], ["70"], None))
L = sync(t2lid)
is_("...at the sync after, too", (px.rks(t2), waiting(L)), ([53, 54], ["70"]))
# stopped syncing both ways with a song still set aside: said, as nothing looks for it from then on
said = io.StringIO()
with contextlib.redirect_stdout(said):
    both.unlink(t2lid, "copy")
is_("a link let go with a song set aside: the song is named in the log", song(70)["title"] in said.getvalue(), True)
# two copies of a song both set aside: each waits for a new file of its own
new_copy(LIB[77], 377)
t3 = px.make("Two Set Aside", [53, 77, 54, 377, 55])
t3lid = both.link(plex_id=t3)
L = sync(t3lid)
o77, o377 = replace_file(t3, 77), replace_file(t3, 377)
L = sync(t3lid)
is_("two copies of a song, both files gone: both set aside", (waiting(L), px.rks(t3)), (["77", "377"], [53, 54, 55]))
new_copy(o77, 477)
L = sync(t3lid)
is_("...one new file: one is back, the other still waits", (px.rks(t3), waiting(L)), ([53, 477, 54, 55], ["377"]))
new_copy(o377, 577)
L = sync(t3lid)
is_("...the second new file: that one back too, each where it was", (px.rks(t3), waiting(L), L["error"]), ([53, 477, 54, 577, 55], [], None))

# ---- a service that only counts its empty entries (Spotify): new ones are however many more there are than at the
# last sync. A count that rises as a song goes is a withdrawal, whatever it was before (third review, 30 Nov 2026:
# it was asked about whenever the count had been that high before, which held every later real withdrawal)
td.withdrawn = lambda pid: W.get(pid, 0)
du = px.make("Down Up", [31, 32, 33, 34])
dulid = both.link(plex_id=du)
L = sync(dulid)
dus = L["svcId"]
td.lists[dus]["items"] = [x for x in td.lists[dus]["items"] if x["id"] != "1032"]
W[dus] = 1
L = sync(dulid)
W[dus] = 0
L = sync(dulid)
is_("count 1, then 0: noted", (px.rks(du), L["empties"], "emptiesTop" in L, L["error"]), ([31, 32, 33, 34], 0, False, None))
W[dus] = 1
td.lists[dus]["items"] = [x for x in td.lists[dus]["items"] if x["id"] != "1033"]
L = sync(dulid)
is_("...back to 1 with a song gone: taken as withdrawn, stays in Plex, nothing asked",
    (px.rks(du), td.ns(dus), L["held"], L["error"], L["withdrawn"]), ([31, 32, 33, 34], [31, 34], None, None, ["1032", "1033"]))
# a link from before any of this was kept: nothing decided silently at its first sync
for k in ("empties", "emptiesTop"):
    L.pop(k, None)
L = sync(dulid)
is_("a link with nothing kept yet, nothing gone: what's there is noted, nothing changed",
    (px.rks(du), td.ns(dus), L["empties"], L["error"], L["held"]), ([31, 32, 33, 34], [31, 34], 1, None, None))
for k in ("empties", "emptiesTop"):
    L.pop(k, None)
td.lists[dus]["items"] = [x for x in td.lists[dus]["items"] if x["id"] != "1034"]
L = sync(dulid)
is_("...with a song gone and an empty entry there: asked about, nothing changed",
    (px.rks(du), bool(L["held"]), "before StormAmp kept track" in (L["error"] or "")), ([31, 32, 33, 34], True, True))
L = sync(dulid, force=True)
is_("...Sync Anyway: taken out of Plex", (px.rks(du), L["held"], L["error"]), ([31, 32, 33], None, None))
del td.withdrawn

# ---- YouTube Music says which entries are the withdrawn ones, so it goes by those, not by how many
yd = px.make("Dip", range(31, 37))
ydlid = ysvc.both.link(plex_id=yd)
L = ysync(ydlid)
yds = L["svcId"]
row = next(e for e in yapi.lists[yds]["entries"] if e["videoId"] == "v34")
row.update(videoId=None, isAvailable=False, title="Song unavailable", artists=None, album=None)
L = ysync(ydlid)
is_("dip: the withdrawn song stays in Plex, its entry noted", (px.rks(yd), L["dead"], L["error"]), (list(range(31, 37)), [row["setVideoId"]], None))
at = yapi.lists[yds]["entries"].index(row)
yapi.lists[yds]["entries"].remove(row)                          # (left out of one read)
L = ysync(ydlid)
yapi.lists[yds]["entries"].insert(at, row)                      # (...and back, as a song is taken off by hand)
yapi.lists[yds]["entries"] = [e for e in yapi.lists[yds]["entries"] if e["videoId"] != "v35"]
L = ysync(ydlid)
is_("a withdrawn entry left out of one read, then back as a song is taken off by hand: that song goes from Plex",
    (px.rks(yd), L["error"], L["held"], L["withdrawn"]), ([31, 32, 33, 34, 36], None, None, ["v34"]))
yapi.lists[yds]["entries"].remove(row)                          # (the old entry cleared out by hand...)
row2 = next(e for e in yapi.lists[yds]["entries"] if e["videoId"] == "v36")
row2.update(videoId=None, isAvailable=False, title="Song unavailable", artists=None, album=None)   # (...as another song is withdrawn)
L = ysync(ydlid)
is_("an old withdrawn entry cleared out as another song is withdrawn: that song stays in Plex",
    (px.rks(yd), L["error"], L["held"], L["withdrawn"]), ([31, 32, 33, 34, 36], None, None, ["v34", "v36"]))
# its count one over for a while (nothing to do with any song), then a song really withdrawn: stays in Plex
yh = px.make("Phantom", range(31, 37))
yhlid = ysvc.both.link(plex_id=yh)
L = ysync(yhlid)
yhs = L["svcId"]
yapi.over = 1
L = ysync(yhlid)
yapi.over = 0
row = next(e for e in yapi.lists[yhs]["entries"] if e["videoId"] == "v34")
row.update(videoId=None, isAvailable=False, title="Song unavailable", artists=None, album=None)
L = ysync(yhlid)
is_("a count that was one over, then a song withdrawn: it stays in Plex", (px.rks(yh), L["error"], L["held"], L["withdrawn"]),
    (list(range(31, 37)), None, None, ["v34"]))


def old_link(name):
    """A link as the code before 30 Nov 2026 left one whose song 34 YouTube Music withdrew: taken out of Plex, and
    the empty entry kept as a song of the service's under the entry's own id. Nothing kept of withdrawn entries."""
    p = px.make(name, range(31, 37))
    lid = ysvc.both.link(plex_id=p)
    L = ysync(lid)
    row = next(e for e in yapi.lists[L["svcId"]]["entries"] if e["videoId"] == "v34")
    row.update(videoId=None, isAvailable=False, title="Song unavailable", artists=None, album=None)
    px.lists[p]["items"] = [x for x in px.lists[p]["items"] if x[1] != "34"]
    L["base"] = [[rk, sid] for rk, sid in L["base"] if rk != "34"] + [[None, row["setVideoId"]]]
    for k in ("empties", "dead"):
        L.pop(k, None)
    return p, lid, L["svcId"], row["setVideoId"]


yo, yolid, yos, sv = old_link("Old State")
px.writes.clear(); yapi.removes.clear()
adds = len(yapi.adds)
L = ysync(yolid)
is_("an old link's first sync, nothing gone: nothing written, nothing asked, the empty entry noted (and no longer a song)",
    (px.writes, yapi.removes, len(yapi.adds), L["error"], L["held"], L["dead"], [b for b in L["base"] if b[1] == sv]),
    ([], [], adds, None, None, [sv], []))
yo2, yo2lid, yo2s, sv2 = old_link("Old State 2")
yapi.lists[yo2s]["entries"] = [e for e in yapi.lists[yo2s]["entries"] if e["videoId"] != "v35"]
L = ysync(yo2lid)
is_("an old link's first sync, a song gone and an empty entry there: asked about, truly said, nothing changed",
    (px.rks(yo2), bool(L["held"]), (L["error"] or "").startswith("A song went from the YouTube Music playlist, and it has an entry")),
    ([31, 32, 33, 35, 36], True, True))
L = ysync(yo2lid, force=True)
is_("...Sync Anyway: taken out of Plex, and kept track of from here", (px.rks(yo2), L["held"], L["error"], L["dead"]), ([31, 32, 33, 36], None, None, [sv2]))
_ytm.YTMusic.READBACK_PAUSE, tidal.Backup.READBACK_PAUSE = _ypause, _pause

# ---------------------------------------------------------------- the third review of those fixes (30 Nov 2026)
import re as _re  # noqa: E402
import spotify as _spotify  # noqa: E402
tidal.Backup.READBACK_PAUSE = _ytm.YTMusic.READBACK_PAUSE = 0
svc.save(bothGuard={"share": 100, "songs": 10000})
for n in (80, 81, 82, 83):
    LIB[n] = lib_track(n)                                       # (more library songs Tidal hasn't got)
relib()

# ---- YouTube Music: a song withdrawn, back again on the same entry, then withdrawn again: the second going is as
# new as the first (the entry was still down as dead, so the song read as taken out by hand, and went from Plex)
ya = px.make("Withdrawn Again", range(31, 37))
yalid = ysvc.both.link(plex_id=ya)
L = ysync(yalid)
yas = L["svcId"]
row = next(e for e in yapi.lists[yas]["entries"] if e["videoId"] == "v34")
row.update(videoId=None, isAvailable=False, title="Song unavailable", artists=None, album=None)
L = ysync(yalid)
is_("withdrawn: stays in Plex, the entry noted", (px.rks(ya), L["dead"], L["withdrawn"]), (list(range(31, 37)), [row["setVideoId"]], ["v34"]))
row.update(yapi.row(34))                                        # (its video back, on the same entry)
L = ysync(yalid)
is_("...its video back: a song of both sides again, the entry no longer down as dead",
    (px.rks(ya), ["34", "v34"] in L["base"], L["dead"], L["withdrawn"], L["error"]), (list(range(31, 37)), True, [], None, None))
row.update(videoId=None, isAvailable=False, title="Song unavailable", artists=None, album=None)
L = ysync(yalid)
is_("...withdrawn a second time: stays in Plex again, nothing asked",
    (px.rks(ya), L["withdrawn"], L["error"], L["held"]), (list(range(31, 37)), ["v34"], None, None))

# ---- a song set aside whose new file is in the playlist already is home: no second file of the same name goes in
r1 = px.make("Two New Files", [53, 80, 54])
r1lid = both.link(plex_id=r1)
L = sync(r1lid)
o80 = replace_file(r1, 80)
L = sync(r1lid)
new_copy(o80, 481)
new_copy(o80, 482)                                              # (the same song twice over: a FLAC and an MP3, say)
px.lists[r1]["items"].append(px._item("481"))                   # (one of them put in by hand)
L = sync(r1lid)
is_("set aside, two new files of it, one put in by hand: that one only", (px.rks(r1), waiting(L), L["error"]), ([53, 54, 481], [], None))
L = sync(r1lid)
is_("...and at the sync after", px.rks(r1), [53, 54, 481])
# ...nor after a sync that put the new file into Plex and then failed before it could keep that
r2 = px.make("Two New Files, Failed Sync", [53, 81, 54])
r2lid = both.link(plex_id=r2)
L = sync(r2lid)
o81 = replace_file(r2, 81)
L = sync(r2lid)
new_copy(o81, 483)
px.lists[r2]["items"].append(px._item("55"))                    # (something for the service's write to do)


def _boom(*a, **k):
    raise tidal.TidalError("the service fell over")


td.add = _boom
L = sync(r2lid)
del td.add
is_("the new file put into Plex, then the service's write fails: nothing kept", (483 in px.rks(r2), waiting(L), bool(L["error"])), (True, ["81"], True))
new_copy(o81, 484)
L = sync(r2lid)
is_("...a second new file by the next sync: the one already in is the song, the other isn't added",
    (sorted(px.rks(r2)), waiting(L), L["error"]), ([53, 54, 55, 483], [], None))

# ---- a set-aside song with nothing kept of what the playlist held then: it's given what the playlist holds now,
# so the song's other copy, taken out by hand, can't come back for it
new_copy(LIB[82], 382)
r3 = px.make("Nothing Kept", [53, 82, 382, 54])
r3lid = both.link(plex_id=r3)
L = sync(r3lid)
replace_file(r3, 82)
L = sync(r3lid)
L["aside"][0].pop("had")
px.lists[r3]["items"] = [x for x in px.lists[r3]["items"] if x[1] != "382"]
L = sync(r3lid)
is_("set aside with no 'had': given one, the other copy taken out by hand stays out",
    (px.rks(r3), waiting(L), "382" in L["aside"][0].get("had", [])), ([53, 54], ["82"], True))
L = sync(r3lid)
is_("...at the sync after, too", px.rks(r3), [53, 54])

# ---- a set-aside song whose length isn't known: no other file of the same name is taken for it when the
# matcher's own pick won't do (a take four minutes longer was)
new_copy(LIB[83], 383)
r4 = px.make("No Length", [53, 83, 383, 54])
r4lid = both.link(plex_id=r4)
L = sync(r4lid)
L["plexOnly"] = []
svc.backup.state["matches"]["83"]["plex"]["duration"] = None
o83 = replace_file(r4, 83)
L = sync(r4lid)
is_("set aside, its length not known", [(a["was"], a["duration"]) for a in L.get("aside") or []], [("83", 0)])
LIB[485] = {**{k: v for k, v in o83.items() if not k.startswith("_")}, "ratingKey": "485", "file": "L:\\Music\\485.flac",
            "duration": o83["duration"] + 240000}
relib()
_pick = app.in_library
app.in_library = lambda lib, t: "383" if t["title"] == o83["title"] else _pick(lib, t)   # (the matcher: its other copy)
L = sync(r4lid)
app.in_library = _pick
is_("...the matcher's pick won't do (the copy the playlist has): no other file of that name taken, it waits",
    (px.rks(r4), waiting(L), L["error"]), ([53, 383, 54], ["83"], None))


# ---- a service that only counts its empty entries: the real spotify.Spotify, over a stand-in for Spotify's web API
class SpotifyApi:
    """What spotify.Spotify.req is answered: playlists in memory. A row is a song's number, or None for an entry
    whose song Spotify has withdrawn (listed with no song)."""

    def __init__(self):
        self.lists, self.n = {}, 0

    @staticmethod
    def tid(n):
        return f"trk{n:019d}"

    def track(self, n):
        s = song(n)
        return {"id": self.tid(n), "type": "track", "uri": f"spotify:track:{self.tid(n)}", "name": s["title"],
                "duration_ms": s["duration"], "explicit": False, "artists": [{"name": s["artist"]}],
                "album": {"name": s["album"], "album_type": "album", "artists": [{"name": s["artist"]}]}}

    def req(self, method, path, params=None, body=None, once=False):
        if path == "/me":
            return {"id": "me", "display_name": "Me", "country": "AU"}
        if path == "/search":
            q = params["q"].lower()
            return {"tracks": {"items": [self.track(n) for n in range(1, 61) if song(n)["title"].lower() in q][:10]}}
        m = _re.fullmatch(r"/tracks/trk(\d+)", path)
        if m:
            return self.track(int(m[1]))
        if path == "/me/playlists" and method == "GET":
            return {"items": [{"id": k, "name": v["name"], "description": v["desc"], "owner": {"id": "me"},
                               "snapshot_id": str(v["snap"]), "items": {"total": len(v["rows"])}}
                              for k, v in self.lists.items()], "next": None, "total": len(self.lists)}
        if path == "/me/playlists":
            self.n += 1
            self.lists[f"sp{self.n}"] = {"name": body["name"], "desc": body.get("description") or "", "rows": [], "snap": 1}
            return {"id": f"sp{self.n}"}
        m = _re.fullmatch(r"/playlists/(\w+)(/items)?", path)
        p = self.lists[m[1]]
        if not m[2]:
            if method == "PUT":
                p.update(name=body["name"], desc=body.get("description") or "")
            return {"id": m[1], "name": p["name"], "description": p["desc"]}
        if method == "GET":
            return {"items": [{"item": None if n is None else self.track(n)} for n in p["rows"]], "total": len(p["rows"]), "next": None}
        p["snap"] += 1
        num = lambda uri: int(uri.rsplit("trk", 1)[1])
        if method == "POST":
            p["rows"] += [num(u) for u in body["uris"]]
        elif method == "DELETE":
            gone = {num(x["uri"]) for x in body["items"]}
            p["rows"] = [n for n in p["rows"] if n not in gone]
        elif method == "PUT":
            i, j = body["range_start"], body["insert_before"]
            row = p["rows"].pop(i)
            p["rows"].insert(j - 1 if j > i else j, row)
        return {"snapshot_id": str(p["snap"])}


class SpService(FakeService):
    key, name = "spotify", "Spotify"

    def __init__(self, client):
        self.px, self.td, self.config, self.syncing = px, client, {"bothGuard": {"share": 100, "songs": 10000}}, False
        self.backup = tidal.Backup(os.path.join(tmp, "spotify.json"), self.connect, self.plex, self.name)
        self.down = downsync.DownSync(os.path.join(tmp, "spotify-down.json"), self)
        self.both = twoway.TwoWay(os.path.join(tmp, "spotify-both.json"), self)

    def lists(self, force=False, strict=False):
        return [{**p, "copyOf": None} for p in self.td.my_playlists()]


spapi = SpotifyApi()
spc = _spotify.Spotify("abcdef0123456789abcdef0123456789", {"access": "A", "refresh": "R", "expires": 9e9}, lambda t: None)
spc.req = spapi.req
ssvc = SpService(spc)


def ssync(lid, force=False):
    ssvc.both._sync([lid], dict(ssvc.both.links[lid].get("held") or {}) if force is True else force)
    return ssvc.both.links[lid]


def rows(pid):
    return spapi.lists[pid]["rows"]


sq = px.make("On Spotify", range(31, 37))
sqlid = ssvc.both.link(plex_id=sq)
L = ssync(sqlid)
sqs = L["svcId"]
is_("Spotify: a Plex playlist synced both ways", (rows(sqs), px.rks(sq), L["error"], L["empties"]), (list(range(31, 37)), list(range(31, 37)), None, 0))
rows(sqs)[rows(sqs).index(32)] = None                           # (Spotify withdraws song 32: its entry stays, empty)
L = ssync(sqlid)
is_("Spotify: a song withdrawn stays in Plex", (px.rks(sq), L["empties"], L["withdrawn"], L["error"], L["held"]),
    (list(range(31, 37)), 1, [spapi.tid(32)], None, None))
rows(sqs).remove(33)                                            # (taken off by hand, the empty entry still there)
L = ssync(sqlid)
is_("Spotify: a song taken off by hand afterwards goes from Plex", (px.rks(sq), L["error"], L["held"]), ([31, 32, 34, 35, 36], None, None))
rows(sqs).remove(None)                                          # (the empty entry cleared out)
L = ssync(sqlid)
is_("Spotify: the empty entry cleared: noted, nothing changed", (px.rks(sq), L["empties"], "emptiesTop" in L, L["error"]), ([31, 32, 34, 35, 36], 0, False, None))
rows(sqs)[rows(sqs).index(34)] = None                           # (later, another song really withdrawn)
L = ssync(sqlid)
is_("Spotify: a real withdrawal after an entry was cleared: stays in Plex, not asked about",
    (px.rks(sq), L["held"], L["error"], L["withdrawn"]), ([31, 32, 34, 35, 36], None, None, [spapi.tid(32), spapi.tid(34)]))
rows(sqs)[rows(sqs).index(35)] = None                           # (one more withdrawn, and one taken off by hand at once)
rows(sqs).remove(36)
L = ssync(sqlid)
is_("Spotify: one withdrawn and one taken off at once: can't be told apart, asked about, nothing changed",
    (px.rks(sq), bool(L["held"]), "withdrawn" in (L["error"] or "")), ([31, 32, 34, 35, 36], True, True))
L["emptiesTop"] = 7                                             # (left by an earlier version: not gone by)
L = ssync(sqlid, force=True)
is_("...Sync Anyway: both out of Plex", (px.rks(sq), L["held"], L["error"], "emptiesTop" in L), ([31, 32, 34], None, None, False))
px.lists[sq]["items"].append(px._item("37"))
L = ssync(sqlid)
is_("Spotify: a song added in Plex, with empty entries in the playlist: added there, the rest left",
    (rows(sqs), px.rks(sq), L["error"]), ([31, None, None, 37], [31, 32, 34, 37], None))
_ytm.YTMusic.READBACK_PAUSE, tidal.Backup.READBACK_PAUSE = _ypause, _pause

# ---------------------------------------------------------------- the fourth review of those fixes (30 Nov 2026)
tidal.Backup.READBACK_PAUSE = 0
# ---- a counted service: a withdrawn song restored as another is withdrawn, between two syncs. The count is the same
# as before, but the restored song has given its empty entry back, so the one there now is new
sr2 = px.make("Restored And Withdrawn", range(31, 37))
sr2lid = ssvc.both.link(plex_id=sr2)
L = ssync(sr2lid)
sr2s = L["svcId"]
rows(sr2s)[rows(sr2s).index(32)] = None                         # (32 withdrawn)
L = ssync(sr2lid)
is_("32 withdrawn: stays in Plex", (px.rks(sr2), L["empties"], L["withdrawn"]), (list(range(31, 37)), 1, [spapi.tid(32)]))
rows(sr2s)[rows(sr2s).index(None)] = 32                         # (32 restored...)
rows(sr2s)[rows(sr2s).index(34)] = None                         # (...and 34 withdrawn, before the next sync)
L = ssync(sr2lid)
is_("32 restored and 34 withdrawn at once (the count unchanged): 34 stays in Plex, nothing asked",
    (px.rks(sr2), L["held"], L["error"], L["withdrawn"], L["empties"]), (list(range(31, 37)), None, None, [spapi.tid(34)], 1))
is_("...and 32 is a song of both sides again, once", ([b for b in L["base"] if b[0] == "32"], rows(sr2s).count(32)), ([["32", spapi.tid(32)]], 1))
rows(sr2s).remove(35)                                           # (and a hand removal after that still goes through)
L = ssync(sr2lid)
is_("...a song taken off by hand after that: out of Plex", (px.rks(sr2), L["held"], L["error"]), ([31, 32, 33, 34, 36], None, None))

# ---- a set-aside song with no known length comes back as the matcher's own pick, when that's a new file named
# just the same (the path the "Set Aside" test covered until the third review)
# (a song named like no other here: the stand-in library's songs are named alike in threes, and with no length
# the matcher won't choose between those)
LIB[84] = {**lib_track(84), "title": "Quiet Harbour Lights", "artist": "Band Solo", "albumArtist": "Band Solo", "album": "Album Solo"}
relib()
nl = px.make("No Length, Found", [53, 84, 54])
nllid = both.link(plex_id=nl)
L = sync(nllid)
L["plexOnly"] = []
svc.backup.state["matches"]["84"]["plex"]["duration"] = None
o84 = replace_file(nl, 84)
L = sync(nllid)
is_("set aside, its length not known", [(a["was"], a["duration"]) for a in L.get("aside") or []], [("84", 0)])
new_copy(o84, 584)
is_("(the matcher's own pick for it is the new file)", app.in_library(app.library(), {**{k: o84[k] for k in ("title", "artist", "album")}, "duration": 0}), "584")
L = sync(nllid)
is_("...a new file of just that name, the matcher's own pick: back in the playlist, where it was",
    (px.rks(nl), waiting(L), L["error"]), ([53, 584, 54], [], None))
tidal.Backup.READBACK_PAUSE = _pause

# ---------------------------------------------------------------- Download Missing (app.sync_download, 2026-11-30)
# A Both Ways playlist's song only on Tidal, nowhere in the library: sent to a stand-in Tidarr (nothing downloaded),
# waited for and counted, then put in Plex in its place once the library has it - and never sent back as new.
CAT["1099"] = {"ratingKey": "1099", "title": "Nowhere Near Anything", "artist": "Unheard Band", "album": "Unknown Record",
               "duration": 199000, "albumArtist": "Unheard Band", "explicit": False, "atmos": False, "file": ""}
gp = px.make("Download Here", [21, 22])
glid = both.link(plex_id=gp)
gs = sync(glid)["svcId"]
td.lists[gs]["items"].insert(1, td._item("1099"))
L = sync(glid)
is_("a Tidal song nowhere in the library: only on Tidal, not in the library", [(x["sid"], x["why"]) for x in L["svcOnly"]], [("1099", "none")])
_may, _cfg, _tdl, got = app.may, app.tidarr_cfg, app.tidarr_download, []
grant = {"tidal.download"}
app.may, app.tidarr_cfg = (lambda uid, what: what in grant), (lambda: {"key": "k"})
app.tidarr_download = lambda items, force=False, by=None: (got.append([x["id"] for x in items]),
                                                           {"queued": len(items), "already": 0, "states": {}, "repeats": []})[1]
try:
    r = app.sync_download(OWNER, svc, "both", glid, ["1099", "1021", "4242"])
    is_("Download Missing (Both Ways): only the song not in the library goes to Tidarr", (got, r["asked"], r["skipped"], r["waits"]),
        ([["1099"]], 1, 2, True))
    is_("...the link waits for it, counted", (bool(both.links[glid].get("waiting")), both.links[glid].get("getting")), (True, ["1099"]))
    is_("...shown on the page (status)", both.status()["links"][glid].get("getting"), ["1099"])
    L = sync(glid)
    is_("not in the library yet: still on the way, nothing else changed", (L.get("getting"), px.rks(gp), td.ns(gs)), (["1099"], [21, 22], [21, 99, 22]))
    try:
        app.sync_download(OWNER, svc, "both", "no-such-link", ["1099"])
        bad.append("Download Missing for a link that isn't there: should have been refused")
    except app.ApiError as e:
        is_("Download Missing for a link that isn't there: refused", e.status, 404)
    grant.clear()
    try:
        app.sync_download(OWNER, svc, "both", glid, ["1099"])
        bad.append("Download Missing (Both Ways) without the grant: should have been refused")
    except app.ApiError as e:
        is_("Download Missing (Both Ways) without the grant: refused", e.status, 403)
    grant.add("tidal.download")
    # it arrives
    LIB[99] = {"ratingKey": "99", "title": "Nowhere Near Anything", "artist": "Unheard Band", "albumArtist": "Unheard Band",
               "album": "Unknown Record", "duration": 199000, "file": "L:\\Music\\99.flac"}
    relib()
    L = sync(glid)
    is_("once in the library: in Plex where it is on Tidal", px.rks(gp), [21, 99, 22])
    is_("...on Tidal once, not sent back as new", td.ns(gs), [21, 99, 22])
    is_("...and not on the way any more", (L.get("getting"), L["counts"]["svcOnly"]), (None, 0))
    got.clear()
    r = app.sync_download(OWNER, svc, "both", glid, ["1099"])
    is_("a song in the library now is never downloaded again (Both Ways)", (got, r["asked"]), ([], 0))
finally:
    app.may, app.tidarr_cfg, app.tidarr_download = _may, _cfg, _tdl
both.unlink(glid)

# ---------------------------------------------------------------- the 4 Dec 2026 audit's findings
# ---- 4. YouTube Music: the list of their playlists can come back short with no error (more playlists than one page,
# and a later page empty one night). A copy that wasn't on it read as deleted, so the nightly sync made a second
# playlist of the same name and pointed Plex at it. Now one that isn't listed is asked for itself: there, it's there;
# only YouTube Music's own "no such playlist" is gone; anything else isn't known, and that playlist is left alone.
tidal.Backup.READBACK_PAUSE = _ytm.YTMusic.READBACK_PAUSE = 0
while len(yapi.lists) < 30:
    yapi.create_playlist(f"Filler {len(yapi.lists)}", "")
rp = px.make("Road Trip YT", range(41, 46))
ysvc.backup.sync([rp])
r = ysvc.backup.state["playlists"][rp]
rcopy = r.get("tidalId")
named = lambda title: [k for k, v in yapi.lists.items() if v["title"] == title]
is_("YouTube Music: a Plex playlist copied there", (r.get("error"), yapi.vs(rcopy), named("Road Trip YT")), (None, list(range(41, 46)), [rcopy]))
yapi.list_only = 24                                         # (that night: the list stops after 24, saying nothing)
is_("(the copy isn't on the short list)", rcopy in [p["id"] for p in ytd.my_playlists()], False)
px.lists[rp]["items"].append(px._item("46"))
ysvc.backup.sync([rp])
r = ysvc.backup.state["playlists"][rp]
is_("a list of playlists read short: no second playlist made, the one copy kept in step",
    (r.get("tidalId"), named("Road Trip YT"), yapi.vs(rcopy), r.get("error")), (rcopy, [rcopy], list(range(41, 47)), None))
for what, err in (("an error", RuntimeError("nothing useful")),
                  ("a bare page", KeyError("Unable to find 'contents' using path ['x']"))):
    yapi.fail_get = {rcopy: err}
    try:
        ysvc.backup.sync([rp])
        whole = None
    except tidal.TidalError as e:
        whole = str(e)
    r = ysvc.backup.state["playlists"][rp]
    is_(f"...and asked for itself, {what} for an answer: not known, so nothing made, and said on that playlist only",
        (r.get("tidalId"), named("Road Trip YT"), "left as it is" in (r.get("error") or ""), whole), (rcopy, [rcopy], True, None))
yapi.fail_get = {}
# the same copy turned Both Ways: its first sync on a night the list is short doesn't make another either
yblid = ysvc.both.link(plex_id=rp)
L = ysync(yblid)
is_("Both Ways' first sync with the list short: the same playlist, none made, none 'deleted'",
    (L["svcId"], named("Road Trip YT"), L["error"], L["held"], yapi.vs(rcopy)), (rcopy, [rcopy], None, None, list(range(41, 47))))
yapi.fail_get = {rcopy: RuntimeError("nothing useful")}
px.lists[rp]["items"].append(px._item("47"))
L = ysync(yblid)
is_("...not known whether it's there: that link's sync is left, nothing written, nothing asked",
    (L["svcId"], named("Road Trip YT"), "left as it is" in (L["error"] or ""), L["held"], yapi.vs(rcopy)),
    (rcopy, [rcopy], True, None, list(range(41, 47))))
yapi.fail_get = {}
del yapi.lists[rcopy]                                       # (really deleted there: YouTube Music says no such playlist)
ysvc.both._sync([yblid])
is_("...really deleted on YouTube Music: no longer synced (2026-12-18), none made", (yblid in ysvc.both.links, named("Road Trip YT")), (False, []))
# a copy really deleted isn't made again, the list short or whole: marked for the service to stop syncing it
for only in (24, None):
    yapi.list_only = None
    rp2 = px.make(f"Gone YT {only}", range(41, 44))
    ysvc.backup.sync([rp2])
    first = ysvc.backup.state["playlists"][rp2].get("tidalId")
    del yapi.lists[first]
    yapi.list_only = only
    ysvc.backup.sync([rp2])
    r = ysvc.backup.state["playlists"][rp2]
    is_(f"a copy really deleted on YouTube Music (list {'short' if only else 'whole'}): not made again, marked gone",
        (named(f"Gone YT {only}"), bool(r.get("svcGone"))), ([], True))
yapi.list_only = None
tidal.Backup.READBACK_PAUSE = _pause

print("twoway ok" if not bad else "FAILED:\n" + "\n".join(bad))
sys.exit(1 if bad else 0)
