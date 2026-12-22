"""Shared playlists (shares.py, app.py's /api/shares and the share checks), against fake Plex
servers: no network, no real Plex, no real users or shares files. Run from the folder holding the
patched app.py and shares.py:  python -I check_shares.py C:\\path\\to\\StormAmp
"""
import json
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1]]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402  (the patched copy here)
import shares as sharesmod  # noqa: E402
from auth import OWNER  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


class FakePlex:
    def __init__(self, who, pls):
        self.who, self.pls = who, pls        # {pid: {"title", "smart", "items": [rk...]}}

    def playlists(self):
        return [{"id": k, "title": v["title"], "smart": v.get("smart", False), "count": len(v["items"]), "duration": 0,
                 "updatedAt": 1, "thumb": f"/playlists/{k}/composite/1", "summary": ""} for k, v in self.pls.items()]

    def playlist(self, pid):
        if pid not in self.pls:
            raise app.PlexError(404, "Not found")
        v = self.pls[pid]
        return {"id": pid, "title": v["title"], "smart": v.get("smart", False), "thumb": f"/playlists/{pid}/composite/1", "summary": ""}

    def playlist_items(self, pid):
        if pid not in self.pls:
            raise app.PlexError(404, "Not found")
        return [{"ratingKey": rk, "itemId": str(i), "file": "L:\\Music\\x.flac"} for i, rk in enumerate(self.pls[pid]["items"])]

    def thumb(self, path, size, whole=False):
        return (self.who + path).encode(), "image/jpeg"


ALICE, BOB, CAROL = "plex:1", "plex:2", "plex:3"
PX = {
    OWNER: FakePlex("owner", {"100": {"title": "Owner Mix", "items": ["1", "2"]}, "101": {"title": "Owner Smart", "smart": True, "items": ["3"]}}),
    ALICE: FakePlex("alice", {"200": {"title": "Alice Road Trip", "items": ["4", "5", "6"]}}),
    BOB: FakePlex("bob", {"300": {"title": "Bob Gym", "items": ["7"]}}),
    CAROL: FakePlex("carol", {}),
}
gone = set()


def seen(uid, pid):
    """What the page sends as "expected" (static/app.js: d.items.map((t) => t.itemId)): the playlist's item ids as
    read from the Plex it's opened on ([] where that Plex hasn't it). /api/apply refuses a change to an existing
    playlist without it (audit 2026-12-11, item 34)."""
    pls = PX[uid].pls
    return [t["itemId"] for t in PX[uid].playlist_items(pid)] if pid in pls else []


def plex_for(uid, force=False):
    if uid in gone:
        raise app.ApiError(401, "Your access to this Plex server has ended. Sign in again.")
    return PX[uid]


tmp = tempfile.mkdtemp(prefix="shares-test-")
app.plex_for = plex_for
app.shares = sharesmod.Shares(os.path.join(tmp, "shares.json"))
app.shares.bind("test")
names = {ALICE: "Alice", BOB: "Bob", CAROL: "Carol"}
app.users.people = lambda: [{"id": k, "name": v} for k, v in names.items()]
app.users.name = lambda uid: names.get(uid)
app.auth.settings["ownerName"] = "Sam"
applied, deleted = [], []
app.apply_changes = lambda body, px, folder, name_cap=None: applied.append((dict(body), px.who, folder)) or {"verified": True}
app.delete_playlist = lambda px, pid, folder=None: deleted.append((px.who, pid)) or {"snapshot": "x"}
app.hidden_duplicates = lambda pid, items: []
app.snapshot_dir = lambda uid: "snap-" + uid


class Call:
    """A request to one of Handler's routes, as a person (no HTTP)."""
    def __init__(self, uid, command="GET", body=None):
        h = app.Handler.__new__(app.Handler)
        h.uid, h.px, h.command = uid, PX[uid], command
        h._body = lambda: json.loads(json.dumps(body or {}))
        h.out = None
        h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
        self.h = h

    def run(self, method, *args):
        try:
            getattr(self.h, method)(*args)
            return self.h.out
        except app.ApiError as e:
            return (e.status, str(e))
        except app.PlexError as e:             # (the server answers these as errors too)
            return ("plex " + str(e.status), str(e))


def get(uid, method, *args):
    return Call(uid).run(method, *args)


def post(uid, method, body, *args):
    return Call(uid, "POST", body).run(method, "", {}, *(args or (None,)))


class M:
    def __init__(self, *g): self.g = g
    def group(self, i): return self.g[i - 1]


# --- sharing
st, d = get(OWNER, "_api_shares_get", "", {"playlistId": ["100"]}, None)
check("owner sees who they can share with (not themself)", st == 200 and [p["id"] for p in d["people"]] == [ALICE, BOB, CAROL], d)
st, d = get(ALICE, "_api_shares_get", "", {"playlistId": ["100"]}, None)
check("someone else's playlist can't be shared by them", st == 404, d)
st, d = post(OWNER, "_api_shares_set", {"playlistId": "100", "with": {ALICE: "edit", BOB: "read"}})
check("owner shares Owner Mix: Alice edit, Bob read", st == 200 and d["with"] == {ALICE: "edit", BOB: "read"}, d)
st, d = post(OWNER, "_api_shares_set", {"playlistId": "101", "with": {ALICE: "edit"}})
check("a smart playlist is shared to listen to only", st == 200 and d["with"] == {ALICE: "read"}, d)
st, d = post(OWNER, "_api_shares_set", {"playlistId": "100", "with": {"plex:999": "read"}})
check("not someone who uses StormAmp: refused", st == 400, d)
st, d = post(OWNER, "_api_shares_set", {"playlistId": "100", "with": {ALICE: "admin"}})
check("a mode that isn't read/edit: refused", st == 400, d)
st, d = post(ALICE, "_api_shares_set", {"playlistId": "200", "with": {OWNER: "read", BOB: "edit"}})
check("a friend shares theirs with the owner and Bob", st == 200 and d["with"] == {OWNER: "read", BOB: "edit"}, d)
check("shares.json written", json.load(open(os.path.join(tmp, "shares.json")))["100"]["with"] == {ALICE: "edit", BOB: "read"})

# --- the lists
st, d = get(ALICE, "_api_playlists", "", {}, None)
ids = {p["id"]: p for p in d}
check("Alice's list: hers, plus Owner Mix and Owner Smart", st == 200 and set(ids) == {"200", "100", "101"}, list(ids))
check("Owner Mix for Alice: shared by Sam, can edit", ids["100"].get("shared") == {"from": "Sam", "mode": "edit"} and not ids["100"]["readOnly"], ids["100"])
check("Owner Smart for Alice: read-only", ids["101"]["readOnly"] is True, ids["101"])
check("Alice's own is marked shared with 2", ids["200"].get("sharedWith") == 2, ids["200"])
st, d = get(CAROL, "_api_playlists", "", {}, None)
check("Carol (shared nothing) sees only her own (none)", st == 200 and d == [], d)
st, d = get(OWNER, "_api_playlists", "", {}, None)
ids = {p["id"]: p for p in d}
check("owner's list: theirs (marked shared) and Alice's (read)", set(ids) == {"100", "101", "200"} and ids["100"]["sharedWith"] == 2 and ids["200"]["readOnly"], {k: (v.get("shared"), v.get("sharedWith")) for k, v in ids.items()})

# --- Add to Playlist's ticks (/api/playlists/having)
app.PL_SONGS.clear()
st, d = post(ALICE, "_api_playlists_having", {"ratingKeys": ["1", "4", "9"]})
check("Alice: her own and Owner Mix (edit) say how many they have", st == 200 and d["having"] == {"200": 1, "100": 1} and d["of"] == 3, d)
check("...not Owner Smart (smart, read), nor anyone else's", "101" not in d["having"] and "300" not in d["having"], d)
st, d = post(BOB, "_api_playlists_having", {"ratingKeys": ["7", "1"]})
check("Bob: his own, and Alice's (edit) but not Owner Mix (read)", st == 200 and d["having"] == {"300": 1, "200": 0}, d)
PX[ALICE].pls["200"]["items"].append("9")
st, d = post(ALICE, "_api_playlists_having", {"ratingKeys": ["9"]})
check("a playlist changed in Plex (its count) is read again", d["having"]["200"] == 1, d)
app.PL_SONGS["100"] = ((1, 2), frozenset({"9"}))
post(ALICE, "_api_apply", {"playlistId": "100", "title": "x", "desired": [], "expected": seen(OWNER, "100")})
check("a change made here forgets what was kept of it", "100" not in app.PL_SONGS)
applied.clear()
PX[ALICE].pls["200"]["items"].pop()
st, d = post(ALICE, "_api_playlists_having", {"ratingKeys": []})
check("no songs: refused", st == 400, d)

# --- Play From...'s list (the same, with listen: those shared only to listen to as well, and their names)
st, d = post(BOB, "_api_playlists_having", {"ratingKeys": ["1"], "listen": True})
check("Play From, Bob: Owner Mix (read) counted too, with every one's name", st == 200 and d["having"] == {"300": 0, "200": 0, "100": 1}
      and d["titles"] == {"300": "Bob Gym", "200": "Alice Road Trip", "100": "Owner Mix"}, d)
st, d = post(ALICE, "_api_playlists_having", {"ratingKeys": ["3"], "listen": True})
check("Play From, Alice: still not Owner Smart (smart)", st == 200 and "101" not in d["having"] and "101" not in d["titles"], d)
st, d = post(BOB, "_api_playlists_having", {"ratingKeys": ["1"]})
check("without listen: as before (no read-only ones, no names)", st == 200 and "100" not in d["having"] and "titles" not in d, d)
st, d = post(BOB, "_api_playlists_having", {"ratingKeys": ["1"], "listen": "yes"})
check("listen must be true itself", st == 200 and "100" not in d["having"], d)

# --- opening, posters
st, d = get(BOB, "_api_playlist", "", {}, M("100"))
check("Bob opens Owner Mix (read) as the owner's Plex", st == 200 and [t["ratingKey"] for t in d["items"]] == ["1", "2"] and d["playlist"]["readOnly"], d)
check("Bob sees file names, not the owner's paths", d["items"][0]["file"] == "x.flac", d["items"][0])
st, d = get(CAROL, "_api_playlist", "", {}, M("100"))
check("Carol (not shared) opening Owner Mix: her own Plex, which hasn't it", st != 200, d)
st, d = Call(BOB).run("_api_thumb_playlist", "", {"p": ["100"], "s": ["120"]}, None)
check("Bob gets Owner Mix's poster from the owner's Plex", st == 200 and d.startswith(b"owner"), d)

# --- changing
st, d = post(BOB, "_api_apply", {"playlistId": "100", "title": "Hacked", "desired": [], "expected": seen(OWNER, "100")})
check("Bob (read) can't change it", st == 403 and not applied, d)
st, d = post(ALICE, "_api_apply", {"playlistId": "100", "title": "Renamed By Alice", "desired": [{"ratingKey": "9"}],
                                    "expected": seen(OWNER, "100")})
check("Alice (edit) changes its songs as the owner, backup in the owner's folder", st == 200 and applied[-1][1:] == ("owner", "snap-" + OWNER), applied[-1:])
check("... and its name stays the owner's", applied[-1][0]["title"] == "Owner Mix", applied[-1][0]["title"])
st, d = post(ALICE, "_api_apply", {"playlistId": "300", "title": "x", "desired": [], "expected": seen(ALICE, "300")})
check("Alice applying to Bob's (not shared): goes to her own Plex, as before", st == 200 and applied[-1][1] == "alice", applied[-1:])
st, d = post(ALICE, "_api_apply", {"playlistId": None, "title": "New", "desired": [{"ratingKey": "1"}]})
check("a new playlist: their own, as before", st == 200 and applied[-1][1] == "alice")
st, d = post(ALICE, "_api_playlist_details", {"playlistId": "100", "title": "x"})
check("Alice (edit) can't rename it or change its poster", st == 403, d)
st, d = post(ALICE, "_api_playlist_delete", {"playlistId": "100"})
check("Alice (edit) can't delete it", st == 403 and not deleted, d)

# --- leaving, owner gone, deleting
st, d = post(BOB, "_api_shares_leave", {"playlistId": "100"})
st2, d2 = get(BOB, "_api_playlists", "", {}, None)
check("Bob takes Owner Mix off his list", st == 200 and "100" not in {p["id"] for p in d2}, d2)
st, d = post(CAROL, "_api_shares_leave", {"playlistId": "100"})
check("Carol can't 'leave' one not shared with her", st == 404, d)
gone.add(ALICE)
st, d = get(OWNER, "_api_playlists", "", {}, None)
check("Alice's access ended: her shared one leaves the owner's list, no error", st == 200 and {p["id"] for p in d} == {"100", "101"}, [p["id"] for p in d])
st, d = get(OWNER, "_api_playlist", "", {}, M("200"))
check("... and opening it says so (404, not a sign-out 401)", st == 404 and "Alice" in d, d)
gone.discard(ALICE)
st, d = post(OWNER, "_api_playlist_delete", {"playlistId": "100"})
check("owner deletes Owner Mix: its shares go too", st == 200 and deleted[-1] == ("owner", "100") and app.shares.owner("100") is None)
st, d = post(OWNER, "_api_shares_set", {"playlistId": "101", "with": {}})
check("unsharing with everyone removes the entry", st == 200 and app.shares.owner("101") is None, d)
s2 = sharesmod.Shares(os.path.join(tmp, "shares.json"))
s2.bind("test")
check("shares.json read back as saved", s2.for_person(BOB) == [("200", ALICE, "edit")] and s2.owner("100") is None, s2._d)

# --- full rights (round 2): its name, details and deleting too, as its owner; still not who it's shared with
PX[OWNER].pls["102"] = {"title": "Owner Full", "items": ["1"]}
st, d = post(OWNER, "_api_shares_set", {"playlistId": "102", "with": {CAROL: "full", BOB: "edit"}})
check("owner shares Owner Full: Carol full rights", st == 200 and d["with"] == {CAROL: "full", BOB: "edit"}, d)
st, d = post(OWNER, "_api_shares_set", {"playlistId": "101", "with": {CAROL: "full", BOB: "edit"}})
check("a smart one: full stays full, edit becomes read", st == 200 and d["with"] == {CAROL: "full", BOB: "read"}, d)
st, d = get(CAROL, "_api_playlists", "", {}, None)
ids = {p["id"]: p for p in d}
check("Carol's list: Owner Full, mode full, not read-only", ids["102"]["shared"]["mode"] == "full" and not ids["102"]["readOnly"], ids.get("102"))
details = []
app.playlist_details = lambda px, pid, body: details.append((px.who, pid)) or {"verified": True}
st, d = post(CAROL, "_api_playlist_details", {"playlistId": "102", "summary": "x"})
check("Carol (full) changes its description, as the owner", st == 200 and details[-1] == ("owner", "102"), details)
st, d = post(BOB, "_api_playlist_details", {"playlistId": "102", "summary": "x"})
check("Bob (edit) still can't", st == 403 and len(details) == 1, d)
st, d = post(CAROL, "_api_apply", {"playlistId": "102", "title": "Carol's Name", "desired": [], "expected": seen(OWNER, "102")})
check("Carol (full) renames it through Apply", st == 200 and applied[-1][0]["title"] == "Carol's Name" and applied[-1][1] == "owner", applied[-1])
st, d = post(BOB, "_api_apply", {"playlistId": "102", "title": "Bob's Name", "desired": [], "expected": seen(OWNER, "102")})
check("Bob (edit) changing songs: its name stays", st == 200 and applied[-1][0]["title"] == "Owner Full", applied[-1])
st, d = post(CAROL, "_api_shares_set", {"playlistId": "102", "with": {BOB: "full"}})
check("Carol (full) still can't choose who it's shared with", st == 404, d)
st, d = post(BOB, "_api_playlist_delete", {"playlistId": "102"})
check("Bob (edit) can't delete it", st == 403, d)
n_del = len(deleted)
st, d = post(CAROL, "_api_playlist_delete", {"playlistId": "102"})
check("Carol (full) can't delete it either: only its owner", st == 403 and len(deleted) == n_del and app.shares.mode("102", CAROL) == "full", d)
st, d = post(CAROL, "_api_shares_leave", {"playlistId": "102"})
check("...but she takes it off her own list: still the owner's, still Bob's", st == 200 and app.shares.mode("102", CAROL) is None
      and app.shares.owner("102") == OWNER and app.shares.mode("102", BOB) == "edit" and len(deleted) == n_del, d)
st, d = post(CAROL, "_api_playlist_delete", {"playlistId": "102"})
check("...and once off it, a delete is only ever her own Plex's, never the owner's", all(w != "owner" for w, _ in deleted[n_del:]) and app.shares.owner("102") == OWNER, deleted[n_del:])
st, d = post(OWNER, "_api_playlist_delete", {"playlistId": "102"})
check("its owner deletes it: shares gone", st == 200 and deleted[-1] == ("owner", "102") and app.shares.owner("102") is None, deleted[-1])

# --- (audit 2026-12-11, item 34) a share lowered (edit to read) or left can't come back from shares.json.prev
lp = os.path.join(tmp, "lowered.json")
s3 = sharesmod.Shares(lp)
s3.bind("test")
s3.set("300", OWNER, {BOB: "edit", CAROL: "full"})
s3.set("300", OWNER, {BOB: "read", CAROL: "full"})          # (Bob lowered to read)
with open(lp, "w", encoding="utf-8") as f:
    f.write("{damaged")                                     # (shares.json lost or damaged before the next change)
s4 = sharesmod.Shares(lp)
s4.bind("test")
check("a share lowered to read doesn't come back as edit from the copy before", s4.mode("300", BOB) in ("read", None), s4._d)
s3 = sharesmod.Shares(lp)
s3.bind("test")
s3.set("302", OWNER, {BOB: "edit"})
s3.leave("302", BOB)                                        # (Bob takes it off his list)
prev = {}
if os.path.exists(lp + ".prev") and os.path.getsize(lp + ".prev"):
    with open(lp + ".prev", encoding="utf-8") as f:
        prev = json.load(f)
check("one left isn't in the copy before either", BOB not in (prev.get("302") or {}).get("with", {}), prev.get("302"))

print(f"\n{fails} failed" if fails else "\nall passed")
sys.exit(1 if fails else 0)
