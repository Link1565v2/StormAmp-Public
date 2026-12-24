r"""Songs Plex drops from playlists by itself (playlistwatch.py, 4 Dec 2026), with a made-up Plex only: nothing
real is read or written. Run:  python -I check_playlistwatch.py C:\path\to\StormAmp
"""
import os
import sys
import tempfile

sys.path.insert(0, sys.argv[1] if len(sys.argv) > 1 else "..")
import playlistwatch  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


def song(rk, title):
    return {"ratingKey": rk, "title": title, "artist": "The Warning", "album": "Keep Me Fed", "duration": 200000,
            "file": f"L:\\Music\\The Warning\\{title}.m4a"}


class FakePlex:
    def __init__(self):
        self.lib = {str(i): song(str(i), f"Song {i}") for i in range(1, 7)}
        self.lists = {"10": ["1", "2", "3", "4"], "11": ["4", "5"], "12": ["6"]}
        self.titles = {"10": "Road Trip", "11": "Gym", "12": "All Music"}
        self.down = self.item_down = False
        self.asked = []

    def playlists(self):
        if self.down:
            raise OSError("Plex isn't answering")
        return [{"id": k, "title": self.titles[k], "smart": False} for k in self.lists] + [{"id": "13", "title": "Smart", "smart": True}]

    def playlist_items(self, pid):
        return [dict(self.lib[rk], itemId=f"i{rk}") for rk in self.lists[pid] if rk in self.lib]

    def has_item(self, rk):
        self.asked.append(rk)
        if self.down or self.item_down:
            raise OSError("Plex isn't answering")
        return rk in self.lib


P = FakePlex()
FIND = {}
TMP = tempfile.mkdtemp(prefix="pwatch-test-")
path = os.path.join(TMP, "playlist-watch.json")
mk = lambda: playlistwatch.Watch(path, lambda: [("owner", "Owner")], lambda uid: P,
                                 lambda t: t.lower() == "all music", lambda s: FIND.get(s["title"]))
W = mk()

W.check_all()
check("first look: nothing to compare, nothing listed", W.view("owner") == [])
check("Plex's own and smart playlists left out", set(W.state["people"]["owner"]["lists"]) == {"10", "11"})

P.lists["10"].remove("2")                       # taken out by hand: still in the library
W.check_all()
check("a song taken out by hand isn't listed", W.view("owner") == [])

del P.lib["3"]                                   # its file deleted: Plex drops it from Road Trip
W.check_all()
v = W.view("owner")
check("a song Plex dropped is listed", len(v) == 1 and v[0]["song"]["title"] == "Song 3" and v[0]["playlist"] == "Road Trip", v)
check("...as new", v and v[0]["new"])
d = W.get("owner", v[0]["id"])
check("...with the song before it, to go back after", d["after"] == "1" and d["pos"] == 1, d)
check("...and nothing to put back yet", v[0]["match"] is None)

del P.lib["4"]                                   # in two playlists: dropped from both
W.check_all()
v = W.view("owner")
check("one song in two playlists: listed for each", sorted(x["playlist"] for x in v if x["song"]["title"] == "Song 4") == ["Gym", "Road Trip"], v)

n = len(P.asked)
P.down = True
W.check_all()
P.down = False
check("Plex not answering: nothing listed, the copy kept", len(W.view("owner")) == 3 and W.state["people"]["owner"]["lists"]["11"]["items"])

del P.lib["5"]                                   # dropped, but Plex fails when asked about it mid-check
P.item_down = True
W.check_all()
check("Plex failing mid-check: nothing taken as dropped, the copy kept", len(W.view("owner")) == 3
      and "5" in [x["rk"] for x in W.state["people"]["owner"]["lists"]["11"]["items"]])
P.item_down = False
W.check_all()
check("...and found once it answers", any(x["song"]["title"] == "Song 5" for x in W.view("owner")))

P.lib["7"] = song("7", "Song 3")                 # the stereo FLAC comes in, a new number
FIND["Song 3"] = "7"
W.check_all()
v = {x["song"]["title"] + x["playlist"]: x for x in W.view("owner")}
check("the same song back in the library: offered to put back", v["Song 3Road Trip"]["match"] == "7", v)
check("...never put back by itself", "7" not in P.lists["10"])

W.seen("owner")
check("seen: no longer new", not any(x["new"] for x in W.view("owner")))

P.lists["10"].insert(1, "7")                     # put back by hand in Plex
W.check_all()
check("put back by hand: no longer listed", all(x["song"]["title"] != "Song 3" for x in W.view("owner")), W.view("owner"))

gym = next(x for x in W.view("owner") if x["playlist"] == "Gym")
W.clear("owner", gym["id"])
check("cleared: gone from the list", all(x["id"] != gym["id"] for x in W.view("owner")))
check("only their own", W.view("plex:2") == [])

W2 = mk()
check("kept through a restart", [x["id"] for x in W2.view("owner")] == [x["id"] for x in W.view("owner")])
rt = W2.view("owner")[0]
W2.put_back_done("owner", rt["id"], "9")
check("put back by StormAmp: no longer listed", all(x["id"] != rt["id"] for x in W2.view("owner")) and len(W2.view("owner")) == 1)

# (audit 4 Dec: another Plex server's playlists have the same numbers: nothing of the old one's is kept to compare)
W2.forget_plex("server-test")
check("another Plex server: drops and copies let go", W2.view("owner") == [] and W2.state["people"] == {})
check("...the old file kept beside it", os.path.exists(path + ".server-test"))
check("...and still gone after a restart", mk().view("owner") == [])

check("...and no copy before (.prev) left to bring the old server's back", not os.path.exists(path + ".prev"))

# (audit 11 Dec, item 33: saved through jsonstore - the copy before kept, the same JSON as before)
W3 = mk()
W3.check_all()
W3.check_all()
check("saved with the copy before kept as .prev", os.path.exists(path + ".prev"))
with open(path, encoding="utf-8") as f:
    raw = f.read()
import json  # noqa: E402
check("...in the same form as before (no indent, letters as they are)", raw == json.dumps(W3.state, ensure_ascii=False), raw[:80])

# (5 Dec review L6 / audit 11 Dec item 34: a check still reading Plex when the Plex server changes keeps nothing of it)
class Midway(FakePlex):
    def playlist_items(self, pid):
        if pid == "11" and not getattr(self, "switched", False):
            self.switched = True
            W4.forget_plex("server-test2")      # (the owner picks another Plex server while the check reads this one)
        return super().playlist_items(pid)


P = Midway()
W4 = mk()
W4.forget_plex("server-test3")
W4.check_person("owner")
check("a check in flight during a Plex server change stores nothing of the old server",
      W4.state["people"] == {} and W4.state["drops"] == [], list(W4.state["people"]))
check("...and nothing of it after a restart either", mk().state["people"] == {})
W4.check_person("owner")
check("...the next check (on the new server) is kept as usual", set(W4.state["people"].get("owner", {}).get("lists", {})) == {"10", "11"})

# (app.py lets the old server's copies go a moment before the new server is in use: a check begun in between read
# the old one. With server() given, that one keeps nothing either)
SERVER = ["old"]


class Late(FakePlex):
    def playlist_items(self, pid):
        SERVER[0] = "new"                       # (the new server takes over while this one is read)
        return super().playlist_items(pid)


P = Late()
W5 = playlistwatch.Watch(os.path.join(TMP, "pw5.json"), lambda: [("owner", "Owner")], lambda uid: P,
                         lambda t: t.lower() == "all music", lambda s: None, server=lambda: SERVER[0])
W5.check_person("owner")
check("a check begun just before the new server took over keeps nothing", W5.state["people"] == {})
P = FakePlex()
W5.check_person("owner")
check("...the next one is kept", "owner" in W5.state["people"])
# (19 Dec 2026: from the second check on, the server's name was lost among the playlists read, so every check since
# 11 Dec was taken for one the server had changed under, and let go)
del P.lib["3"]
n = W5.check_person("owner")
check("...and so is every one after it, with what Plex dropped", n == 1 and [d["song"]["title"] for d in W5.state["drops"]] == ["Song 3"], (n, W5.state["drops"]))
check("...its copy is the playlists as they are now", [s["rk"] for s in W5.state["people"]["owner"]["lists"]["10"]["items"]] == ["1", "2", "4"])

# (23 Dec 2026: before a Plex server is chosen there's none to ask, and it logged an error each time)
asked = []
W6 = playlistwatch.Watch(os.path.join(TMP, "pw6.json"), lambda: [("owner", "Owner")], lambda uid: asked.append(uid),
                         lambda t: False, lambda s: None, server=lambda: None)
W6.check_all()
check("no Plex server yet: nobody's playlists are asked for", asked == [], asked)

print("playlistwatch ok" if not fails else f"FAILED: {fails}")
sys.exit(1 if fails else 0)
