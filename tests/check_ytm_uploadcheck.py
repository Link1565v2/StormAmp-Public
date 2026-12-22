r"""Offline: YouTube Music songs set to uploads are checked against the uploads list as it is now
(musicservices.YTMusicService.check_uploads, 18 Dec 2026): an upload made again (a new id) is swapped in, one that's gone
is left and said, and a list that won't read or reads empty changes nothing. Stand-ins only. Run from the StormAmp
folder: python -I tests\check_ytm_uploadcheck.py"""
import os
import sys
import threading

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import app  # noqa: E402,F401
import musicservices  # noqa: E402
import tidal  # noqa: E402

bad, passed = [], 0


def ok(cond, what):
    global passed
    if cond:
        passed += 1
        print("PASS ", what)
    else:
        bad.append(what)


def up(vid, title, artist, ms):
    return {"ratingKey": vid, "title": title, "artist": artist, "albumArtist": artist, "album": "The Sims, but it's Lofi",
            "albumType": None, "duration": ms, "explicit": False, "file": "", "uploaded": True}   # (as ytmusic._song)


def pick(vid, title, artist, ms, status="manual", uploaded=True):
    return {"status": status, "id": vid, "plex": {"title": title, "artist": artist, "album": "The Sims, but it's Lofi", "duration": ms},
            "pick": {"title": title, "artist": artist, "duration": 0, "uploaded": uploaded}}


class Backup:
    def __init__(self):
        self._lock, self.saves = threading.Lock(), 0
        self.state = {"matches": {
            "1": pick("OLD1", "Main Theme (Sims Lofi)", "Loot Goblin", 156000),        # uploaded again: NEW1
            "2": pick("SAME2", "Building Mode 4 (Sims Lofi)", "Loot Goblin", 172000),  # still there
            "3": pick("OLD3", "Building Mode 9 (Sims Lofi)", "Loot Goblin", 100000),   # gone from the uploads
            "4": pick("CAT4", "Neighborhood 1 (Sims Lofi)", "Loot Goblin", 150000, status="auto", uploaded=False),
        }}

    def save(self):
        self.saves += 1


class Api:
    def __init__(self, songs=None, fail=None):
        self.songs, self.fail = songs, fail

    def uploaded_songs(self):
        if self.fail:
            raise tidal.TidalError(self.fail, 400)
        return self.songs


def svc(api):
    s = musicservices.YTMusicService.__new__(musicservices.YTMusicService)
    s.backup, s.uid, s._uploads_checked = Backup(), None, 0
    s.connect = lambda: api
    return s


mine = [up("NEW1", "Main Theme (Sims Lofi)", "Loot Goblin", 156400), up("SAME2", "Building Mode 4 (Sims Lofi)", "Loot Goblin", 172000),
        up("X", "Something Else", "Someone", 99000)]
s = svc(Api(mine))
n, swapped, lost = s.check_uploads()
M = s.backup.state["matches"]
ok(n == 3, "only songs set to uploads are checked")
ok(M["1"]["id"] == "NEW1" and M["1"]["pick"]["uploaded"] and swapped == ["Main Theme (Sims Lofi)"], "made again: set to the upload as it is now")
ok(M["2"]["id"] == "SAME2", "still there: left")
ok(M["3"]["id"] == "OLD3" and lost == ["Building Mode 9 (Sims Lofi)"], "gone from the uploads: left as it is, said")
ok(M["4"]["id"] == "CAT4", "YouTube Music's own song: not touched")
ok(s.backup.saves == 1, "saved once")
ok(s.check_uploads() is None, "not checked again within ten minutes")
for what, api in (("won't read", Api(fail="nope")), ("reads empty", Api([]))):
    s = svc(api)
    ok(s.check_uploads() is None and s.backup.state["matches"]["1"]["id"] == "OLD1" and s.backup.saves == 0, f"an uploads list that {what}: nothing changed")
s = svc(Api([up("A", "Main Theme (Sims Lofi)", "Loot Goblin", 156000), up("B", "Main Theme (Sims Lofi)", "Loot Goblin", 156000)]))
s.check_uploads()
# (audit 18 Dec: this passed for any outcome, OLD1 included. What happens: the same song uploaded twice - title, artist
# and length all agree - is the usual sure match, so one of the two is taken; either is that song)
ok(s.backup.state["matches"]["1"]["id"] in ("A", "B") and s.backup.state["matches"]["1"].get("was") == ["OLD1"],
   "the same song uploaded twice: one of the two taken (either is it)")

# ---- (audit 18 Dec) never another artist's upload of the same title and length
s = svc(Api([up("OTHER", "Main Theme (Sims Lofi)", "Completely Different Artist", 157500), up("X", "Something Else", "Someone", 99000)]))
n, swapped, lost = s.check_uploads()
M = s.backup.state["matches"]
ok(M["1"]["id"] == "OLD1" and M["1"]["pick"]["artist"] == "Loot Goblin" and "Main Theme (Sims Lofi)" in lost and not swapped,
   "another artist's upload with that title and length: not taken, left and said")
ok(s.backup.saves == 0, "...nothing saved")
# ...but the song's own upload shown by its file's tags (another artist than Plex's, as the old upload was) still is
s = svc(Api([up("NEWT", "Main Theme (Sims Lofi)", "Ensemble Studios", 156000)]))
s.backup.state["matches"]["1"]["pick"]["artist"] = "Ensemble Studios"       # (how YouTube Music showed the old upload)
s.check_uploads()
ok(s.backup.state["matches"]["1"]["id"] == "NEWT", "uploaded again under its file's own artist, as the old upload was: taken")


# ---- (audit 18 Dec) a list that may be only the newest uploads (ytmusic's `limit` ways) changes nothing
class ShortApi(Api):
    uploads_short = True


s = svc(ShortApi(mine))
ok(s.check_uploads() is None and s.backup.state["matches"]["1"]["id"] == "OLD1" and s.backup.saves == 0,
   "an uploads list read short (only the newest): nothing changed")
import ytmusic  # noqa: E402


def lister(rows, full_fails):
    y = ytmusic.YTMusic.__new__(ytmusic.YTMusic)
    y._keep = lambda song: song

    def call(name, uploads=False, limit=None, order=None):
        if limit is None and full_fails:
            raise tidal.TidalError("an empty page", 400)
        return rows[:limit] if limit else rows
    y._call = call
    return y


rows = [{"videoId": f"v{i}", "title": f"T{i}", "artists": [{"name": "A"}], "duration_seconds": 100} for i in range(140)]
y = lister(rows, False)
ok(len(y.uploaded_songs()) == 140 and y.uploads_short is False, "ytmusic: the whole list read: not short")
y = lister(rows, True)
ok(len(y.uploaded_songs()) == 100 and y.uploads_short is True, "ytmusic: read by the limit-100 way and 100 came back: said to be short")
y = lister(rows[:40], True)
ok(len(y.uploaded_songs()) == 40 and y.uploads_short is False, "ytmusic: the limit-100 way giving fewer than 100: that's all of them")

# ---- (audit 18 Dec) the swap keeps what it pointed at before, so the hold sees a swap and not a song taken off
s = svc(Api(mine))
s.check_uploads()
M = s.backup.state["matches"]
ok(M["1"].get("was") == ["OLD1"], "made again: the old upload's id is kept (was), as Backup.choose keeps it")
b = tidal.Backup.__new__(tidal.Backup)
b.state = {"matches": M}
ok(b.its_swaps([{"ratingKey": "1"}, {"ratingKey": "2"}], ["NEW1", "SAME2"]) == {"OLD1"}, "...so the hold doesn't count the old one as a song taken off")

# ---- greyed-out entries (after_put): logged, own uploads taken off and put back once a day
class PlApi:
    def __init__(self, fixed_by_readd=True):
        self.entries = [{"id": "SAME2", "itemId": "e1", "ok": False}, {"id": "CAT9", "itemId": "e2", "ok": False}, {"id": "OK", "itemId": "e3", "ok": True}]
        self.removed, self.added, self.fixed, self.n = [], [], fixed_by_readd, 3

    def greyed(self, pid):
        return {"privacy": "PRIVATE", "count": len(self.entries),
                "entries": [{"type": "tracks", "id": e["id"], "itemId": e["itemId"], "name": e["id"]} for e in self.entries if not e["ok"]]}

    def remove(self, pid, items):
        self.removed += [x["id"] for x in items]
        gone = {x["itemId"] for x in items}
        self.entries = [e for e in self.entries if e["itemId"] not in gone]

    def add(self, pid, ids):
        self.added += ids
        for i in ids:
            self.n += 1
            self.entries.append({"id": i, "itemId": f"e{self.n}", "ok": self.fixed})
        return []


api = PlApi()
s = svc(api)
grey = s.after_put(api, "PL1", "Lo-Fi - Retro")
ok(api.removed == ["SAME2"] and api.added == ["SAME2"], "a greyed upload: taken off and put back; YouTube Music's own greyed song left")
ok(grey == ["CAT9"], "...the one still greyed is returned, for the sync to count as won't play here")
ok([e["id"] for e in api.entries if not e["ok"]] == ["CAT9"], "...and plays now")
api.entries[-1]["ok"] = False
api.removed.clear()
s.after_put(api, "PL1", "Lo-Fi - Retro")
ok(api.removed == [], "greyed again the same day: left, said")
api = PlApi(fixed_by_readd=False)
s = svc(api)
s.after_put(api, "PL1", "Lo-Fi - Retro")
ok(api.added == ["SAME2"], "still greyed after: put back once, said")
# (audit 18 Dec) the tries are kept in the service's saved state, not in memory: a restart doesn't try again that day;
# after READD_TRIES it's left greyed; a failed add is told to the sync (`off`)
kept = s.backup.state.get("readded")
ok(kept == {"PL1": {"SAME2": {"at": kept["PL1"]["SAME2"]["at"], "n": 1}}} and s.backup.saves >= 1, "the try is kept in the saved state")
s2 = svc(api)
s2.backup.state["readded"] = kept                      # (as read from the file after a restart)
s2.after_put(api, "PL1", "Lo-Fi - Retro")
ok(api.added == ["SAME2"], "after a restart, the same day: not put back again")
for _ in range(5):
    kept["PL1"]["SAME2"]["at"] -= 2 * 86400            # (two days on)
    s2.after_put(api, "PL1", "Lo-Fi - Retro")
    kept = s2.backup.state["readded"]
ok(len(api.added) == s2.READD_TRIES == 3, "greyed day after day: put back three times in all, then left")
for e in api.entries:
    e["ok"] = True
ok(s2.after_put(api, "PL1", "Lo-Fi - Retro") == [] and not s2.backup.state.get("readded"), "plays again: the tries are forgotten")


class FailAdd(PlApi):
    def add(self, pid, ids):
        raise tidal.TidalError("YouTube Music didn't add the songs: STATUS_FAILED")


api = FailAdd()
s = svc(api)
off = []
grey = s.after_put(api, "PL1", "Lo-Fi - Retro", off)
ok(off == ["SAME2"] and api.removed == ["SAME2"] and grey == ["CAT9"], "the add failing after the take-off: said to the sync as not on the copy, no crash")
ok(s.after_put(object(), "PL1", "x") == [], "a service with no greyed() (not YouTube Music): nothing")

print(f"{passed} passed, {len(bad)} failed")
for b in bad:
    print("FAIL ", b)
sys.exit(1 if bad else 0)
