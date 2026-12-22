r"""/api/apply on an existing playlist needs "expected" (audit 2026-12-11, finding 34): without it the "changed in Plex
since you opened it" check was skipped, so a hand-made or old client's edit could undo someone else's. A stand-in Plex
and library: nothing sent to a real Plex, nothing written outside a temp folder.

    python -I tests\check_apply_expected.py
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
from matcher import Library  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


def track(rk):
    return {"ratingKey": rk, "title": f"Song {rk}", "artist": "Band", "albumArtist": "Band", "album": "Album", "duration": 200000, "file": f"{rk}.flac"}


app._lib.update(lib=Library([track("1"), track("2")]), loadedAt=1)


class FakePlex:
    def __init__(self):
        self.items, self.writes = [{"itemId": "i1", "ratingKey": "1", **track("1")}], []

    def playlist(self, pid):
        return {"id": pid, "title": "Mine", "smart": False, "summary": ""}

    def playlist_items(self, pid):
        return [dict(x) for x in self.items]

    def add_items(self, pid, rks):
        self.writes.append(("add", list(rks)))
        self.items += [{"itemId": f"i{len(self.items) + 1}", "ratingKey": rk, **track(rk)} for rk in rks]

    def remove_item(self, pid, iid):
        self.writes.append(("remove", iid))
        self.items = [x for x in self.items if x["itemId"] != iid]

    def move_item(self, pid, iid, after=None):
        self.writes.append(("move", iid))

    def rename_playlist(self, pid, title):
        self.writes.append(("rename", title))


class NoShares:
    def mode(self, pid, uid):
        return None


if not hasattr(app, "shares"):
    app.shares = NoShares()
app.snapshot_dir = lambda uid: os.path.join(app.DATA, "snapshots")
app.hidden_duplicates = lambda pid, items: []
P = FakePlex()


def apply(body):
    h = app.Handler.__new__(app.Handler)
    h.uid, h.command, h.px = app.OWNER, "POST", P
    h._body = lambda: json.loads(json.dumps(body))
    h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
    try:
        h._api_apply("/api/apply", {}, None)
        return h.out[0], h.out[1]
    except app.ApiError as e:
        return e.status, str(e)


want = [{"itemId": "i1", "ratingKey": "1"}, {"ratingKey": "2"}]
st, out = apply({"playlistId": "77", "title": "Mine", "desired": want, "removeHidden": []})
check("an existing playlist changed with no 'expected': refused, nothing written", st == 400 and not P.writes, (st, out, P.writes))
st, out = apply({"playlistId": "77", "title": "Mine", "desired": want, "expected": "i1", "removeHidden": []})
check("...nor with one that isn't a list", st == 400 and not P.writes, (st, out, P.writes))
st, out = apply({"playlistId": "77", "title": "Mine", "desired": want, "expected": ["i1", "i9"], "removeHidden": []})
check("with one that's out of date: 409, as before", st == 409 and not P.writes, (st, out, P.writes))
st, out = apply({"playlistId": "77", "title": "Mine", "desired": want, "expected": ["i1"], "removeHidden": []})
check("with the right one: written", st == 200 and ("add", ["2"]) in P.writes, (st, out, P.writes))

print(f"\n{'ALL PASSED' if not fails else f'{fails} FAILED'}")
sys.exit(1 if fails else 0)
