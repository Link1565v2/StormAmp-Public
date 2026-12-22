r"""Offline: a Plex playlist copied to a service (To Tidal / YouTube Music / Spotify), then deleted in Plex (22 Nov 2026).

It used to fail every sync with "GET /playlists/... -> HTTP 404", and as the list on the service's page is made from
the Plex playlists, it was off the list, so it couldn't be switched off: it failed every night for good.

  - tidal.Backup.sync: the playlist says plainly that it was deleted in Plex (plexGone), and its copy on the service
    is left as it is; Plex not answering isn't taken for deleted; a later sync that finds it again clears it.
  - musicservices.Service.plex_gone: "off" stops copying it, its copy a playlist of theirs like any other (no longer
    a copy); "back" does that and brings the copy back into Plex (To Plex). Refused for one still in Plex, one no
    sync found deleted, or while Plex isn't answering.
Stand-ins for Plex and the service, a temp data folder: nothing real.

    python tests\\run_all.py plexgone
"""
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import musicservices  # noqa: E402
import tidal  # noqa: E402
from plex import PlexError  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name}" + (f"\n      got: {extra}" if not cond else ""))


tmp = tempfile.mkdtemp()


class FakePlex:
    """One playlist, "5", until it's deleted (gone) or Plex stops answering (down)."""
    def __init__(self):
        self.gone = self.down = False

    def playlist(self, pid):
        if self.down:
            raise PlexError("GET /playlists/5 -> timed out")
        if self.gone or pid != "5":
            raise PlexError(f"GET /playlists/{pid} -> HTTP 404", 404)
        return {"id": "5", "title": "Road Trip", "smart": False}

    def playlist_items(self, pid):
        return [{"ratingKey": "1", "itemId": "i1", "title": "A", "artist": "B", "album": "C", "duration": 1000}]


class FakeService:
    """The service's side: one copy, T1, holding V1."""
    def __init__(self):
        self.lists, self.writes = {}, []

    def playlist(self, tp):
        p = self.lists.get(tp)
        return {"id": tp, "name": p["name"], "description": ""} if p else None

    def create_playlist(self, name, desc):
        self.writes.append("create")
        self.lists["T1"] = {"name": name, "items": []}
        return "T1"

    def update_playlist(self, tp, name, desc):
        self.writes.append("update")

    def items(self, tp):
        return [{"type": "tracks", "id": i, "itemId": i, "name": i} for i in self.lists[tp]["items"]]

    def add(self, tp, ids):
        self.writes.append("add")
        self.lists[tp]["items"] += ids
        return []

    def remove(self, tp, items):
        self.writes.append("remove")


tidal.find = lambda td, t: {"status": "auto", "id": "V1", "cands": []}
px, td = FakePlex(), FakeService()
bk = tidal.Backup(os.path.join(tmp, "ytmusic.json"), lambda: td, lambda: px, "YouTube Music")

# ---------------------------------------------------------------- the sync
bk.sync(["5"])
res = bk.state["playlists"]["5"]
check("copied as usual", res.get("error") is None and td.lists["T1"]["items"] == ["V1"], res.get("error"))

px.down = True
td.writes.clear()
bk.sync(["5"])
res = bk.state["playlists"]["5"]
check("Plex not answering isn't taken for the playlist deleted", res.get("error") and not res.get("plexGone"), res)

px.down, px.gone = False, True
bk.sync(["5"])
res = bk.state["playlists"]["5"]
check("deleted in Plex: said plainly", bool(res.get("error")) and "has been deleted" in res["error"] and "Road Trip" in res["error"]
      and "HTTP 404" not in res["error"], res.get("error"))
check("...marked as deleted in Plex", bool(res.get("plexGone")), res)
check("...and its copy on the service is left as it is", td.writes == [] and td.lists["T1"]["items"] == ["V1"], td.writes)
check("...still known as the copy it is", res.get("tidalId") == "T1", res)

px.gone = False
bk.sync(["5"])
check("found again (put back in Plex): no longer marked", not bk.state["playlists"]["5"].get("plexGone"), bk.state["playlists"]["5"])

# ---------------------------------------------------------------- stopping it, or bringing it back
svc = musicservices.SERVICES["ytm"]
cfg = {}
svc.cfg = lambda: dict(cfg)
svc.save = lambda **c: cfg.update(c)
svc.plex = lambda: px
svc.backup = bk
svc.syncing = False


def gone_call(pid, then):
    try:
        return svc.plex_gone(pid, then), None
    except app.ApiError as e:
        return None, e.status


cfg.update(playlists=["5", "6"], fromService=["S9"])
r, err = gone_call("5", "off")
check("one no sync found deleted: refused", err == 400 and cfg["playlists"] == ["5", "6"], (r, err))
px.gone = True
bk.sync(["5"])
px.gone, px.down = False, False
r, err = gone_call("5", "off")
check("one in Plex after all: refused, nothing changed", err == 409 and cfg["playlists"] == ["5", "6"], (r, err))
px.down = True
r, err = gone_call("5", "off")
check("Plex not answering: refused, nothing changed", err == 503 and cfg["playlists"] == ["5", "6"], (r, err))
px.down, px.gone = False, True
r, err = gone_call("5", "maybe")
check("neither stop nor bring back: refused", err == 400, (r, err))
r, err = gone_call("5", "off")
check("Not Synced: no longer copied", err is None and cfg["playlists"] == ["6"], (r, err, cfg))
check("...its copy no longer a copy (a playlist of theirs, listed as such)", "5" not in bk.state["playlists"], bk.state["playlists"])
check("...and not brought back", cfg["fromService"] == ["S9"], cfg)

# brought back
bk.state["playlists"]["5"] = {"tidalId": "T1", "title": "Road Trip", "plexGone": 1}
cfg.update(playlists=["5", "6"])
r, err = gone_call("5", "back")
check("To Plex: no longer copied, and its copy brought back into Plex", err is None and cfg["playlists"] == ["6"]
      and cfg["fromService"] == ["S9", "T1"] and "5" not in bk.state["playlists"], (r, err, cfg))

print("\nPASS  a copied playlist deleted in Plex" if not fails else f"\nFAIL  {fails} of the deleted-in-Plex checks")
sys.exit(1 if fails else 0)
