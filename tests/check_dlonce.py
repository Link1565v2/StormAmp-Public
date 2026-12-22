r"""A song downloaded once with Tidarr isn't downloaded again by another way to it (app.py
tidarr_download and TidarrGot, 2026-11-16), with stand-ins only: no Tidarr, no Tidal, nothing
written outside a temporary folder. Run:  python -I check_dlonce.py C:\\path\\to\\StormAmp

Guest's case: "Would You Come Home" as the single (an album to Tidal, id 500), then the song
(id 501) a minute later: two ids, one song, downloaded twice.
"""
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else ".."]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app                      # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


class FakeTidarr:
    def __init__(self):
        self.q, self.asked, self.removed = {}, [], []

    def queue(self):
        return {k: dict(v) for k, v in self.q.items()}

    def download(self, kind, tid):
        self.asked.append((kind, tid))
        self.q[tid] = {"state": "queued"}

    def req(self, method, path, body=None):
        self.removed.append(body["id"])
        self.q.pop(body["id"], None)


ALBUMS = {"500": ["501"], "600": ["601", "602", "603"], "700": ["701", "702"]}
T = FakeTidarr()
app.tidarr_client = lambda: T
app._album_songs = lambda aid: ALBUMS.get(aid)
TMP = tempfile.mkdtemp(prefix="dlonce-test-")
# Dolby Atmos (4 Dec 2026): who may get it (tidal.atmos), what Tidal says each one is, and what Tidarr gets
ATMOS = {"1201": {"atmos": True}, "1202": {"hasAtmos": True}, "1300": {"hasAtmos": True}}
GRANT, GETS, TIDAL_DOWN, ASKED = {"plex:2": set()}, ["allow"], [False], []
app.tidarr_atmos = lambda fresh=False: GETS[0]
_may = app.may
app.may = lambda uid, what: (what in GRANT[uid]) if uid in GRANT and what == "tidal.atmos" else _may(uid, what)


def fake_ask(what, fn, ids):
    ASKED.append((fn, list(ids)))
    if TIDAL_DOWN[0]:
        raise app.ApiError(502, "Tidal isn't answering")
    key = "ratingKey" if fn == "tracks" else "id"
    return [{key: i, **ATMOS.get(i, {})} for i in ids]


app._tidal_ask = fake_ask
app.tidarr_got = app.TidarrGot(os.path.join(TMP, "tidarr-got.json"))


def dl(*items, force=False):
    return app.tidarr_download([{"kind": k, "id": i} for k, i in items], force=force, by="plex:2")


r = dl(("album", "500"))
check("the single (an album) is downloaded", r["queued"] == 1 and not r["repeats"], r)
T.q["500"]["state"] = "finished"
T.q.clear()                                         # (Tidarr's list cleared: only StormAmp remembers)
r = dl(("track", "501"))
check("then the song from it: left out, said as from its album", r["queued"] == 0 and r["repeats"] == [
    {"id": "501", "kind": "track", "at": r["repeats"][0]["at"], "as": "album"}] and ("track", "501") not in T.asked, r)
r = dl(("track", "501"), force=True)
check("...unless asked again", r["queued"] == 1 and ("track", "501") in T.asked, r)

r = dl(("track", "601"))
T.q.clear()
r = dl(("album", "600"))
check("an album with songs not had yet: downloaded", r["queued"] == 1 and not r["repeats"], r)
T.q.clear()
r = dl(("album", "600"))
check("the same album again: left out", r["queued"] == 0 and r["repeats"][0]["id"] == "600", r)

r = dl(("track", "701"), ("track", "702"))
T.q.clear()
r = dl(("album", "700"))
check("an album whose songs were all had one by one: left out", r["queued"] == 0 and r["repeats"][0]["as"] == "track", r)

r = dl(("track", "801"))
T.q["801"]["state"] = "error"
r = dl(("track", "801"))
check("one that failed in Tidarr is tried again", r["queued"] == 1 and "801" in T.removed and not r["repeats"], r)

T.q["900"] = {"state": "downloading"}
r = dl(("track", "900"))
check("one still in Tidarr's queue: 'already', as before", r["already"] == 1 and r["queued"] == 0, r)

r = dl(("track", "1001"), ("track", "501"))
check("a mix: the new one queued, the repeat left out", r["queued"] == 1 and [x["id"] for x in r["repeats"]] == ["501"], r)

# Tidarr still lists it as finished (its list not cleared), the files since deleted from the library (4 Dec: the
# Atmos albums, to be fetched again in stereo): a download from before, offered again, never "already in the queue"
T.q["1050"] = {"state": "finished"}
r = dl(("album", "1050"))
check("finished in Tidarr's list: said as downloaded before, not 'already'", r["queued"] == 0 and r["already"] == 0
      and [x["id"] for x in r["repeats"]] == ["1050"] and ("album", "1050") not in T.asked, r)
r = dl(("album", "1050"), force=True)
check("...and Download Again: its finished entry cleared, asked for again", r["queued"] == 1 and "1050" in T.removed
      and ("album", "1050") in T.asked, r)

# A person pressing Download (relook): one downloaded before that the library hasn't got now is fetched again (4 Dec)
HAVE, MARK_FAILS = set(), [False]
_marked = app._tidal_marked


def fake_marked(tracks, albums):
    if MARK_FAILS[0]:
        raise app.ApiError(502, "Tidal isn't answering")
    return ([{"id": str(t["ratingKey"]), "title": "Song " + str(t["ratingKey"]), "artist": "Band",
              "inLibrary": "1" if str(t["ratingKey"]) in HAVE else None} for t in tracks],
            [{"id": str(a.get("id") or a["ratingKey"]), "title": "Album " + str(a.get("id") or a["ratingKey"]), "artist": "Band",
              "inLibrary": "1" if str(a.get("id") or a["ratingKey"]) in HAVE else None} for a in albums])


class FakeLib:
    tracks = []


app._tidal_marked = fake_marked
_library = app.library
app.library = lambda: FakeLib
press = lambda *items: app.tidarr_download([{"kind": k, "id": i} for k, i in items], by="plex:2", relook=True)
T.q["1060"] = {"state": "finished"}
r = press(("album", "1060"))
check("pressed: finished in Tidarr, not in the library: downloaded again, no asking", r["queued"] == 1 and r["again"] == ["1060"]
      and not r["repeats"] and "1060" in T.removed and ("album", "1060") in T.asked, r)
T.q["1061"] = {"state": "finished"}
HAVE.add("1061")
r = press(("album", "1061"))
check("pressed: finished, in the library: asked, said as in the library", r["queued"] == 0 and r["repeats"][0].get("inLibrary")
      and not r["again"], r)
T.q.clear()
r = press(("track", "1062"))                         # (downloaded now: Plex hasn't read it in yet)
T.q["1062"]["state"] = "finished"
r = press(("track", "1062"))
check("pressed again within the hour, not in the library yet: asked, never a second copy", r["queued"] == 0 and r["repeats"]
      and not r["again"], r)
real_time = app.time.time
app.time.time = lambda: real_time() + app.RELOOK_AFTER + 60
r = press(("track", "1062"))
app.time.time = real_time
check("...an hour on, still not in the library: downloaded again", r["queued"] == 1 and r["again"] == ["1062"], r)
# (audit 4 Dec: "not matched" isn't "not there". The library has a song of that name by that artist the matcher
# doesn't take as this one - other credits, say: asked about, never fetched again unasked at every press)
T.q["1063"] = {"state": "finished"}
FakeLib.tracks = [{"title": "Song 1063 (feat. Someone)", "artist": "Band", "album": "Elsewhere"},
                  {"title": "Intro", "artist": "Band", "album": "Album 1064: Deluxe Edition"}]
r = press(("track", "1063"))
check("pressed: not matched, but the library has that name by that artist: asked (maybe), not fetched",
      r["queued"] == 0 and not r["again"] and r["repeats"] and r["repeats"][0].get("maybe") and not r["repeats"][0].get("inLibrary"), r)
T.q["1064"] = {"state": "finished"}
r = press(("album", "1064"))
check("...the same for an album Plex names another way", r["queued"] == 0 and not r["again"] and r["repeats"][0].get("maybe"), r)
r = app.tidarr_download([{"kind": "track", "id": "1063"}], by="plex:2", force=True)
check("...Download Again still gets it", r["queued"] == 1, r)
FakeLib.tracks = []
T.q.clear()
app.time.time = lambda: real_time() + 2 * app.RELOOK_AFTER
r = dl(("track", "1062"))
check("not pressed (a playlist's waiting song): left out, as before", r["queued"] == 0 and r["repeats"] and not r["again"], r)
MARK_FAILS[0] = True
r = press(("track", "1062"))
MARK_FAILS[0] = False
app.time.time = real_time
check("Tidal not answering: asked, as before", r["queued"] == 0 and r["repeats"] and not r["again"], r)
app._tidal_marked = _marked
app.library = _library
T.q.clear()

# Download pressed on a song (it comes as its single, an album to Tidal), then Add to Playlist on the same song
# while Tidarr still has the single (4 Dec): that download is joined, never a second one
ALBUMS["1100"] = ["1101"]
r = dl(("album", "1100"))
n = len(T.asked)
r = dl(("track", "1101"))
check("Download, then Add to Playlist while it downloads: joined, not asked again",
      r["queued"] == 0 and r["already"] == 1 and not r["repeats"] and r["states"]["1101"] == "queued" and len(T.asked) == n, r)
T.q["1100"]["state"] = "finished"
r = dl(("track", "1101"))
check("...and once Tidarr has it: still joined, said as finished", r["already"] == 1 and r["states"]["1101"] == "finished"
      and len(T.asked) == n, r)
T.q.clear()
r = dl(("track", "1101"))
check("...and after Tidarr's list is cleared: left out as before", r["queued"] == 0 and r["repeats"] and len(T.asked) == n, r)

# ---- a fresh Atmos download Plex hasn't analysed yet (no codec): labelled from the file itself (4 Dec)
fake = os.path.join(TMP, "01. Fresh.m4a")
with open(fake, "wb") as f:               # (an E-AC-3 sample description: what atmosconv.peek reads)
    f.write(b"\0\0\0\x20ftypM4A " + b"\0" * 64 + b"\0\0\0\x60stsd" + b"\0\0\0\0" + b"\0\0\0\x01" + b"\0\0\0\x50ec-3" + b"\0" * 2000)
plain = os.path.join(TMP, "02. Plain.m4a")
with open(plain, "wb") as f:
    f.write(b"\0" * 3000)
ts = [{"file": fake, "_noCodec": True}, {"file": plain, "_noCodec": True}, {"file": fake}]
app._mark_atmos(ts)
check("not analysed by Plex, Atmos in the file: labelled", ts[0].get("atmos") is True, ts[0])
check("...not Atmos: not labelled", "atmos" not in ts[1], ts[1])
check("...analysed by Plex (codec known, not Atmos): the file isn't looked at", "atmos" not in ts[2], ts[2])
check("the private mark never goes to the page", "_noCodec" not in app.public_track(ts[0]))

# the "Tidal downloads finished" note says Atmos or stereo (4 Dec)
class FakeConv:
    n = 0
    def atmos_since(self, since):
        return self.n
_conv, _loc, _on = app._atmos, app.atmos_locate, app.atmos_on
app._atmos, app.atmos_locate, app.atmos_on = FakeConv(), (lambda: [("3", TMP)]), (lambda: True)
check("no Atmos came: said as stereo", app._atmos_said(0) == " · stereo", app._atmos_said(0))
app._atmos.n = 12
check("12 Atmos songs: said, and that they're being made stereo", app._atmos_said(0) == " · Dolby Atmos (12 songs, being made stereo)", app._atmos_said(0))
app.atmos_on = lambda: False
check("...converting off: left as Atmos", app._atmos_said(0).endswith("left as Atmos)"), app._atmos_said(0))
app._atmos = None
check("converter not running: nothing said", app._atmos_said(0) == "")
app._atmos, app.atmos_locate, app.atmos_on = _conv, _loc, _on

# ---- Dolby Atmos-only editions are a permission of its own (tidal.atmos)
n = len(T.asked)
r = dl(("track", "1201"), ("track", "1203"))
check("Atmos only, not allowed: left out, the other queued", r["queued"] == 1 and r["atmos"] == ["1201"]
      and ("track", "1201") not in T.asked[n:], r)
try:
    dl(("track", "1201"))
    check("Atmos only alone: refused", False)
except app.ApiError as e:
    check("Atmos only alone: refused", e.status == 403 and "Dolby Atmos" in str(e), e)
r = dl(("track", "1202"), ("album", "1300"))
check("stereo and Atmos both: downloaded (tiddl gets Tidal's usual stream, stereo)", r["queued"] == 2 and r["atmos"] == [], r)
GETS[0] = "none"
k = len(ASKED)
r = dl(("track", "1207"))
check("Tidarr getting stereo only: Tidal not asked", r["queued"] == 1 and len(ASKED) == k, r)
GETS[0] = "allow"
TIDAL_DOWN[0] = True
try:
    dl(("track", "1205"))
    check("Tidal not answering: refused, not guessed", False)
except app.ApiError as e:
    # (502 and said as it is since the audit of 4 Dec: it was "That's a Dolby Atmos edition", of a plain song)
    check("Tidal not answering: refused, not guessed", e.status == 502 and "Atmos edition. Try" in str(e) and ("track", "1205") not in T.asked, e)
TIDAL_DOWN[0] = False
GRANT["plex:2"].add("tidal.atmos")
k = len(ASKED)
T.q.clear()
r = dl(("track", "1201"))
check("allowed: Atmos queued, Tidal not even asked", r["queued"] == 1 and r["atmos"] == [] and len(ASKED) == k, r)
r = app.tidarr_download([{"kind": "track", "id": "1206"}], by=None)
check("the server's own (no person): not checked", r["queued"] == 1)
app.users.name = lambda uid: "Guest"
app.auth.settings["grants"] = {"plex:3": ["tidal.atmos"]}
check("ticked without Download: means nothing", "tidal.atmos" not in app.grants_of("plex:3"))
app.auth.settings["grants"] = {"plex:3": ["tidal.atmos", "tidal.download"]}
check("...with Download: may", "tidal.atmos" in app.grants_of("plex:3"))
check("the owner: always", "tidal.atmos" in app.grants_of(app.OWNER))

again = app.TidarrGot(os.path.join(TMP, "tidarr-got.json"))
check("kept through a restart", again.had("track", "501", None, {}) is not None)
app._album_songs = lambda aid: None
T.q.clear()
r = dl(("album", "999"))
check("an album Tidal can't list: downloaded (never stopped for want of knowing)", r["queued"] == 1, r)
again.DAYS = 0
check("forgotten after its days", again.had("track", "501", None, {}) is None)

print("dlonce ok" if not fails else f"FAILED: {fails}")
sys.exit(1 if fails else 0)
