r"""Offline: a synced playlist's name is no longer than the services keeping it in step take - the lowest limit wins
(Tidal 250, YouTube Music 150, Spotify 100), so the name is the same in Plex and everywhere it's kept (21 Nov 2026).

  - musicservices.name_limit: the lowest of the services that keep a Plex playlist in step, any way (copied there,
    brought back from there while ticked, both ways); each person's own; none for a playlist nothing keeps.
  - The editor (app.apply_changes, through _name_cap as /api/apply calls it): a new name over the limit is refused
    with nothing changed; one already longer (from Plex itself) doesn't stop other edits; a short rename goes in.
  - The copies to a service (tidal.Backup.sync_one): a Plex name over the limit is cut in Plex and sent cut, and the
    next sync leaves it be (YouTube Music cutting a long name itself made it "renamed" at every sync).
Both Ways' half is in check_twoway. Stand-ins for Plex and the services, a temp data folder: nothing real.

    python tests\\run_all.py namelimit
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
from auth import OWNER  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name}" + (f"\n      got: {extra}" if not cond else ""))


tmp = tempfile.mkdtemp()
S = musicservices.SERVICES
nl = getattr(musicservices, "name_limit", None)
if nl is None:
    print("FAIL  there's no musicservices.name_limit")
    sys.exit(1)

# ---------------------------------------------------------------- which limit (the owner's)
cfgs = {"tidal": {"playlists": ["7", "8"]}, "spotify": {"playlists": ["7"]}, "ytm": {"playlists": ["8"], "fromService": ["S1"]}}
for k, svc in S.items():
    svc.cfg = (lambda k: lambda: cfgs.get(k, {}))(k)
    svc.backup = tidal.Backup(os.path.join(tmp, f"{k}.json"), lambda: None, lambda: None, svc.name)
check("copied to Tidal and Spotify: Spotify's 100", nl("7") == (100, "Spotify"), nl("7"))
check("copied to Tidal and YouTube Music: YouTube Music's 150", nl("8", OWNER) == (150, "YouTube Music"), nl("8"))
check("a playlist nothing keeps in step: no limit", nl("9") is None, nl("9"))
S["ytm"].down.state["playlists"].update({"S1": {"plexId": "20"}, "S2": {"plexId": "21"}})
check("brought back from YouTube Music (ticked): 150", nl("20") == (150, "YouTube Music"), nl("20"))
check("...one no longer ticked: no limit", nl("21") is None, nl("21"))
S["tidal"].both.links["L1"] = {"plexId": "22", "svcId": "T22"}
check("both ways with Tidal: 250", nl("22") == (250, "Tidal"), nl("22"))

# someone else's: their own services only
FRIEND = "plex:77"
for f, c in ((app.tidal_for, {"playlists": ["7"]}), (app.ytm_for, {}), (app.spotify_for, {})):
    f(FRIEND).cfg = (lambda c: lambda: c)(c)
check("someone else's: their own Tidal's 250, not the owner's Spotify", nl("7", FRIEND) == (250, "Tidal"), nl("7", FRIEND))

# ---------------------------------------------------------------- the editor
app._lib["lib"] = {}            # (the songs below are all in the playlist already: kept by their itemId)


class EdPlex:
    def __init__(self, title):
        self.title, self.renamed = title, []

    def playlist(self, pid):
        return {"id": pid, "title": self.title, "smart": False, "summary": ""}

    def playlist_items(self, pid):
        return [{"itemId": "i1", "ratingKey": "r1", "title": "Song", "artist": "Band", "album": "A", "duration": 1000, "file": ""}]

    def rename_playlist(self, pid, title):
        self.renamed.append(title)
        self.title = title

    def __getattr__(self, name):
        def nothing(*a, **k):
            return None
        return nothing


def apply(px, title):
    body = {"playlistId": "7", "title": title, "expected": ["i1"], "desired": [{"itemId": "i1", "ratingKey": "r1"}]}
    try:
        return app.apply_changes(body, px, os.path.join(tmp, "snaps"), name_cap=app._name_cap("7", OWNER)), None
    except app.ApiError as e:
        return None, e


check("the editor's limit for a playlist copied to Spotify is Spotify's", app._name_cap("7", OWNER) == (100, "Spotify"),
      app._name_cap("7", OWNER))
check("...none for a new playlist", app._name_cap(None, OWNER) is None)
px = EdPlex("Short")
r, e = apply(px, "x" * 101)
check("a new name over the limit is refused", e is not None and e.status == 400, e)
check("...saying which service and its limit", e is not None and "Spotify" in str(e) and "100" in str(e), e)
check("...and nothing is renamed", px.renamed == [], px.renamed)
r, e = apply(px, "y" * 100)
check("a name right at the limit goes in", e is None and px.renamed == ["y" * 100], (e, px.renamed))
px = EdPlex("z" * 130)
r, e = apply(px, "z" * 130)
check("a name already longer (from Plex itself) doesn't stop other edits", e is None and px.renamed == [], (e, px.renamed))

# ---------------------------------------------------------------- the copies to a service


class SyncPlex(EdPlex):
    pass


class FakeYTM:
    """A service that cuts a name at 150 itself, as YouTube Music's client does."""
    def __init__(self):
        self.lists, self.updates, self.made = {}, [], []

    def playlist(self, tp):
        p = self.lists.get(tp)
        return {"id": tp, "name": p["name"], "description": p["desc"]} if p else None

    def create_playlist(self, name, desc):
        self.made.append(name)
        self.lists["T1"] = {"name": name[:150], "desc": desc, "items": []}
        return "T1"

    def update_playlist(self, tp, name, desc):
        self.updates.append(name)
        self.lists[tp].update(name=name[:150], desc=desc)

    def items(self, tp):
        return [{"type": "tracks", "id": i, "itemId": i, "name": i} for i in self.lists[tp]["items"]]

    def add(self, tp, ids):
        self.lists[tp]["items"] += ids
        return []


tidal.find = lambda td, t: {"status": "auto", "id": "V1", "cands": []}
for title, cap, want in (("w" * 130, (100, "Spotify"), "w" * 100), ("v" * 160, (150, "YouTube Music"), "v" * 150)):
    sp, td = SyncPlex(title), FakeYTM()
    bk = tidal.Backup(os.path.join(tmp, f"sync{cap[0]}.json"), lambda: td, lambda: sp, "YouTube Music")
    bk.name_limit = lambda pid, cap=cap: cap
    bk.sync(["5"])
    res = bk.state["playlists"]["5"]
    check(f"a Plex name over {cap[1]}'s {cap[0]}: cut in Plex", sp.title == want and res.get("error") is None, (sp.title[:20], res.get("error")))
    check("...and made on the service with the cut name", td.made == [want], td.made)
    bk.sync(["5"])
    check("...the next sync doesn't rename it again", td.updates == [] and sp.renamed == [want], (td.updates, sp.renamed))

print("\nPASS  names kept to the lowest limit" if not fails else f"\nFAIL  {fails} of the name-limit checks")
sys.exit(1 if fails else 0)
