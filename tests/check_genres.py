r"""Settings › Genres (the owner's): Plex's genres on the albums, and Remove taking one off them (app.genres_read,
genre_remove, /api/genres*), with a stand-in Plex: nothing sent to a real one, nothing written outside a temp folder.

    python -I tests\check_genres.py
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


class FakePlex:
    def __init__(self):
        self.reads, self.edits = 0, []
        self.genres = {"5": {"a1": ["Religious", "Rock"], "a2": ["Religious"], "a3": ["Metal"]}, "6": {"b1": ["Religious", "Pop"]}}
        self.artist_genres = {"r1": ["Religious", "Rock"], "r2": ["Rock"]}
        self.fail = set()

    def music_sections(self):
        return [{"key": "5"}, {"key": 6}]

    def album_genres(self, sec):
        self.reads += 1
        return {k: list(v) for k, v in self.genres[str(sec)].items()}

    def edit_item(self, sec, kind, key, fields=None, tags=None):
        if key in self.fail:
            raise app.PlexError("HTTP 500")
        self.edits.append((sec, kind, key, json.dumps(tags, sort_keys=True)))

    def details(self, key):
        return {"Genre": [{"tag": g} for g in self.artist_genres.get(key, [])]}, None


class FakeBrowser:
    albums = {"a1": {"title": "Comatose", "artist": "Skillet", "artistKey": "r1", "year": 2006, "thumb": "/t/a1"},
              "a2": {"title": "Awake", "artist": "Skillet", "artistKey": "r1", "year": 2009},
              "a3": {"title": "Other", "artist": "Metal Band", "artistKey": "r3"},
              "b1": {"title": "Hello", "artist": "Band Two", "artistKey": "r2"}}


P = FakePlex()
app.owner_plex = lambda: P
app.browser = lambda: FakeBrowser()
LOCKED = json.dumps({"genre": {"remove": ["Religious"], "locked": True}}, sort_keys=True)


def call(method, path, q=None, body=None, uid=None):
    h = app.Handler.__new__(app.Handler)
    h.uid, h.command = uid or app.OWNER, method
    h._body = lambda: body or {}
    h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
    route = next(r for r in app.API_ROUTES if r[0] == method and r[1] == path)
    try:
        getattr(h, route[2])(path, q or {}, True)
    except app.ApiError as e:
        return e.status, str(e)
    return h.out


# the routes: the owner's only
for path in ("/api/genres", "/api/genres/albums", "/api/genres/remove"):
    r = [x for x in app.API_ROUTES if x[1] == path]
    check(f"{path}: the owner's only", len(r) == 1 and len(r[0]) > 3 and r[0][3] is True, f"{r}")

st, out = call("GET", "/api/genres")
check("genres listed, most albums first, from every music library",
      out["genres"] == [{"title": "Religious", "albums": 3}, {"title": "Metal", "albums": 1}, {"title": "Pop", "albums": 1},
                        {"title": "Rock", "albums": 1}] and P.reads == 2, f"{out}")
call("GET", "/api/genres")
check("kept: not read from Plex again", P.reads == 2)
call("GET", "/api/genres", {"fresh": ["1"]})
check("Read Again From Plex: read again", P.reads == 4)
st, out = call("GET", "/api/genres/albums", {"g": ["Religious"]})
check("a genre's albums, with artist, cover and genres", [a["key"] for a in out["albums"]] == ["b1", "a1", "a2"]
      and out["albums"][1] == {"key": "a1", "title": "Comatose", "artist": "Skillet", "artistKey": "r1", "thumb": "/t/a1",
                                "year": 2006, "genres": ["Religious", "Rock"]}, f"{out}")

st, out = call("POST", "/api/genres/remove", body={"genre": "Religious", "albums": []})
check("nothing asked: refused", st == 400 and not P.edits, f"{st} {out}")
st, out = call("POST", "/api/genres/remove", body={"genre": "Religious", "albums": ["x"] * 2001})
check("too many: refused", st == 400 and not P.edits)

st, out = call("POST", "/api/genres/remove", body={"genre": "Religious", "albums": ["a1", "a1", "a3", "zz", "b1"], "artists": False})
check("only albums with it touched (a3 hasn't it, zz unknown), each once, in its own library, locked",
      P.edits == [("5", "album", "a1", LOCKED), ("6", "album", "b1", LOCKED)], f"{P.edits}")
check("said how many", out == {"albums": 2, "artists": 0, "artistsKept": 0, "failed": []}, f"{out}")
taken = json.load(open(app.GENRES_TAKEN, encoding="utf-8"))
check("what was taken off is kept, each album's genres before (audit 2026-12-11)", taken[0]["genre"] == "Religious"
      and taken[0]["albums"]["a1"]["before"] == ["Religious", "Rock"] and taken[0]["albums"]["b1"]["before"] == ["Religious", "Pop"]
      and taken[0]["albums"]["a1"]["sec"] == "5", f"{taken}")
st, out = call("GET", "/api/genres/albums", {"g": ["Religious"]})
check("the kept genres updated: those albums no longer listed, other genres kept",
      [a["key"] for a in out["albums"]] == ["a2"] and app.genres_read()["albums"]["a1"] == ["Rock"] and P.reads == 4, f"{out}")

P.edits.clear()
P.fail.add("r1")
st, out = call("POST", "/api/genres/remove", body={"genre": "Religious", "albums": ["a2"], "artists": True})
check("artists too: tried for the artist that has it, a failure told by name",
      P.edits == [("5", "album", "a2", LOCKED)] and out["albums"] == 1 and out["artists"] == 0
      and out["failed"] == [{"title": "Skillet", "error": "HTTP 500"}], f"{P.edits} {out}")
P.fail.clear()
P.edits.clear()
P.genres["5"]["a1"] = ["Religious"]
P.genres["5"]["a2"] = []                # (taken off above, as a real Plex would have it now)
call("GET", "/api/genres", {"fresh": ["1"]})
st, out = call("POST", "/api/genres/remove", body={"genre": "Religious", "albums": ["a1", "b1"], "artists": True})
check("artists too: the artist with it changed; one without it (r2) left alone",
      ("5", "artist", "r1", LOCKED) in P.edits and not any(e[2] == "r2" for e in P.edits)
      and out["artists"] == 1 and out["albums"] == 2, f"{P.edits} {out}")

P.edits.clear()
P.fail.add("a1")
P.genres["5"]["a2"] = ["Religious"]
call("GET", "/api/genres", {"fresh": ["1"]})
st, out = call("POST", "/api/genres/remove", body={"genre": "Religious", "albums": ["a1", "a2"]})
check("an album Plex refuses: the rest still done, that one told, and still has it",
      out["albums"] == 1 and out["failed"] == [{"title": "Skillet - Comatose", "error": "HTTP 500"}]
      and "Religious" in app.genres_read()["albums"]["a1"], f"{out}")


# ---- audit 2026-12-11, finding 31: Their Artists Too only when all of the artist's albums with it lose it; Put Back
P.fail.clear()
P.edits.clear()
P.genres["5"].update(a1=["Religious", "Rock"], a2=["Religious"])
P.artist_genres["r1"] = ["Religious", "Rock"]
call("GET", "/api/genres", {"fresh": ["1"]})
st, out = call("POST", "/api/genres/remove", body={"genre": "Religious", "albums": ["a1"], "artists": True})
check("one of Skillet's two albums with it ticked: the album loses it, Skillet keeps it",
      P.edits == [("5", "album", "a1", LOCKED)] and out["artists"] == 0 and out["artistsKept"] == 1, f"{P.edits} {out}")
P.edits.clear()
st, out = call("POST", "/api/genres/remove", body={"genre": "Religious", "albums": ["a2"], "artists": True})
check("...the other one ticked later: now none of theirs has it, so Skillet loses it too",
      ("5", "artist", "r1", LOCKED) in P.edits and out["artists"] == 1, f"{P.edits} {out}")
st, out = call("GET", "/api/genres")
check("the last removal said, for Put Back", out["lastRemoval"]["genre"] == "Religious" and out["lastRemoval"]["albums"] == 1
      and out["lastRemoval"]["artists"] == 1, f"{out.get('lastRemoval')}")
r = [x for x in app.API_ROUTES if x[1] == "/api/genres/putback"]
check("/api/genres/putback: the owner's only", len(r) == 1 and r[0][3] is True, f"{r}")
LR = out["lastRemoval"]
P.edits.clear()
st, out = call("POST", "/api/genres/putback")
check("Put Back without saying which removal: refused, nothing sent", st == 400 and not P.edits, f"{st} {out} {P.edits}")
st, out = call("POST", "/api/genres/putback", body={"id": LR["id"], "at": LR["at"] - 1, "genre": "Religious"})
check("Put Back of a removal that isn't the last one now (a stale page): 409, nothing sent",
      st == 409 and "changed since" in out and not P.edits, f"{st} {out} {P.edits}")
st, out = call("POST", "/api/genres/putback", body={"id": LR["id"], "at": LR["at"], "genre": "Rock"})
check("...nor another genre's", st == 409 and not P.edits, f"{st} {out}")
st, out = call("POST", "/api/genres/putback", body={"id": "000000000000", "at": LR["at"], "genre": LR["genre"]})
check("...nor another removal made in the same second (told apart by its id)", st == 409 and not P.edits, f"{st} {out}")
ADD = lambda gs: json.dumps({"genre": {"add": gs, "locked": True}}, sort_keys=True)
# (review 2026-12-11: one that fails stays to put back, the removal isn't marked done, and the next Put Back is for it)
P.fail.add("r1")
st, out = call("POST", "/api/genres/putback", body={"id": LR["id"], "at": LR["at"], "genre": LR["genre"]})
check("Put Back with the artist's edit failing: the album goes back, the failure said, 1 left",
      P.edits == [("5", "album", "a2", ADD(["Religious"]))] and out["albums"] == 1 and out["artists"] == 0
      and len(out["failed"]) == 1 and out["left"] == 1, f"{P.edits} {out}")
P.fail.clear()
st, out = call("GET", "/api/genres")
check("...that removal is still the last one, with only the artist left to put back",
      out["lastRemoval"]["id"] == LR["id"] and out["lastRemoval"]["albums"] == 0 and out["lastRemoval"]["artists"] == 1, f"{out['lastRemoval']}")
P.edits.clear()
st, out = call("POST", "/api/genres/putback", body={"id": LR["id"], "at": LR["at"], "genre": LR["genre"]})
check("Put Back again: just the artist given its genres as before, and now it's done",
      P.edits == [("5", "artist", "r1", ADD(["Religious", "Rock"]))]
      and out == {"genre": "Religious", "albums": 0, "artists": 1, "failed": [], "left": 0}, f"{P.edits} {out}")
check("...the kept genres show it again", "Religious" in app.genres_read()["albums"]["a2"])
P.edits.clear()
st, out = call("POST", "/api/genres/putback", body={"id": LR["id"], "at": LR["at"], "genre": LR["genre"]})
check("...the same Put Back again (already done): 409, not the one before it", st == 409 and not P.edits, f"{st} {out} {P.edits}")
st, out = call("GET", "/api/genres")
LR2 = out["lastRemoval"]
st, out = call("POST", "/api/genres/putback", body={"id": LR2["id"], "at": LR2["at"], "genre": LR2["genre"]})
check("...the one before it is next (Skillet's first album)", P.edits == [("5", "album", "a1", ADD(["Religious", "Rock"]))], f"{P.edits}")

print(f"\n{'ALL PASSED' if not fails else f'{fails} FAILED'}")
sys.exit(1 if fails else 0)
