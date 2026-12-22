r"""An artist's releases downloaded from their page (artistdl.py, app.tidal_artist_dl), with stand-ins only: a made-up
discography, a fake Tidarr, no Tidal, no Plex, nothing written outside a temporary folder.

The rules: All Releases, Studio Albums Only (no EPs, singles, live or compilations), Skip Acoustic with either;
editions of one release as one; what's in the library, in Tidarr or downloaded before left out. And the route:
only someone allowed Tidarr downloads (tidal.download) may use it, and only what they were shown is queued.

    python -I tests\check_artistdl.py
"""
import json
import os
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
import artistdl  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


from artistdl_data import ART, DISC, rel  # noqa: E402,F401  (the made-up discography)

STATES = {"20": "downloading"}
HAD = {"21"}


def ids(rows):
    return {r["id"] for r in rows}


def why(rows):
    return {r["id"]: r.get("why") for r in rows}


get, skip = artistdl.plan(DISC, ART, "all", False, STATES, lambda i: i in HAD, atmos_ok=False)
check("all: albums, EPs, singles, compilations, live and acoustic ones",
      ids(get) == {"2", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "23", "24", "25"}, sorted(ids(get)))
check("all: editions of one release counted once (the deluxe one: most tracks), its Atmos edition not again",
      "1" not in ids(get) | ids(skip) and "3" not in ids(get) | ids(skip) and "2" in ids(get))
check("all: one they're only a guest on isn't theirs", "18" not in ids(get) | ids(skip))
w = why(skip)
check("all: in the library, in Tidarr, downloaded before, Atmos-only left out, each said why",
      w == {"19": "In your library", "20": "Already in Tidarr", "21": "Downloaded before", "22": "Dolby Atmos only"}, w)
check("all: newest first", [r["date"] for r in get] == sorted((r["date"] for r in get), reverse=True))

get2, _ = artistdl.plan(DISC, ART, "all", False, STATES, lambda i: i in HAD, atmos_ok=True)
check("Atmos-only is kept for someone who may get Atmos", "22" in ids(get2))

get, skip = artistdl.plan(DISC, ART, "studio", False, STATES, lambda i: i in HAD, atmos_ok=False)
check("studio: only studio albums", ids(get) == {"2", "4", "9", "10", "11", "12"}, sorted(ids(get)))
w = why(skip)
check("studio: live ones left out as Live", all(w.get(i) == "Live" for i in ("5", "6", "7", "8", "23", "24", "25")), w)
check("studio: titles that only look live kept (Live Through This, Long Live, Alive)", {"9", "10", "11"} <= ids(get))
check("studio: compilations left out", w.get("14") == "Compilation" and w.get("15") == "Compilation", w)
check("studio: EPs and singles left out", w.get("16") == "Single" and w.get("17") == "EP" and w.get("13") == "EP", w)

# (7 Dec, the user: "Add option to include singles, eps, compilations")
get, skip = artistdl.plan(DISC, ART, "studio", False, STATES, lambda i: i in HAD, False, ("singles",))
check("studio + singles: the single too, nothing else new", ids(get) == {"2", "4", "9", "10", "11", "12", "16"}, sorted(ids(get)))
get, skip = artistdl.plan(DISC, ART, "studio", False, STATES, lambda i: i in HAD, False, ("eps",))
check("studio + EPs: the EPs too", ids(get) == {"2", "4", "9", "10", "11", "12", "13", "17"}, sorted(ids(get)))
get, skip = artistdl.plan(DISC, ART, "studio", True, STATES, lambda i: i in HAD, False, ("eps",))
check("studio + EPs + skip acoustic: the acoustic EP still left out", ids(get) == {"2", "4", "9", "10", "11", "17"}
      and why(skip).get("13") == "Acoustic", sorted(ids(get)))
get, skip = artistdl.plan(DISC, ART, "studio", False, STATES, lambda i: i in HAD, False, ("compilations",))
check("studio + compilations: both compilations too", ids(get) == {"2", "4", "9", "10", "11", "12", "14", "15"}, sorted(ids(get)))
get, skip = artistdl.plan(DISC + [rel(30, "Fourth Wall (Live EP)", typ="EP", date="2022-01-01"),
                                  rel(31, "Greatest Hits Live", date="2022-02-01")], ART, "studio", False, STATES,
                          lambda i: i in HAD, False, ("singles", "eps", "compilations"))
check("studio + all three: every kind, but a live EP still never", ids(get) ==
      {"2", "4", "9", "10", "11", "12", "13", "14", "15", "16", "17", "31"} and why(skip).get("30") == "Live",
      (sorted(ids(get)), why(skip)))

# a title that only starts or ends with "Live": decided by its songs (looks_live)
SONGS_LIVE = {"31", "32"}           # ("Greatest Hits Live", "Live After Death": their songs are "(Live)")
asked = []


def looks(i):
    asked.append(i)
    return i in SONGS_LIVE


MORE = DISC + [rel(31, "Greatest Hits Live", date="2022-02-01"), rel(32, "Live After Death", date="2022-03-01")]
get, skip = artistdl.plan(MORE, ART, "studio", False, STATES, lambda i: i in HAD, False, ("compilations",), looks)
check("maybe-live by its songs: Greatest Hits Live and Live After Death left out as Live",
      why(skip).get("31") == "Live" and why(skip).get("32") == "Live", why(skip))
check("...Live Through This and Long Live kept (their songs aren't live)", {"9", "10"} <= ids(get), sorted(ids(get)))
check("...only maybe-live titles were looked up", set(asked) == {"9", "10", "31", "32"}, sorted(asked))
asked.clear()
artistdl.plan(MORE, ART, "all", False, STATES, lambda i: i in HAD, False, (), looks)
check("...and nothing looked up for All Releases", not asked, asked)
check("maybe_live", [artistdl.maybe_live(t) for t in ("Live After Death", "Long Live", "Alive", "Live at Wembley", "Livewire")]
      == [True, True, False, False, False])
check("songs_live: half or more", artistdl.songs_live(["A (Live)", "B (Live at Wembley)", "C", "D"])
      and not artistdl.songs_live(["A (Live)", "B", "C"]) and not artistdl.songs_live([]))
get2, _ = artistdl.plan(DISC, ART, "all", False, STATES, lambda i: i in HAD, False, ("singles",))
get1, _ = artistdl.plan(DISC, ART, "all", False, STATES, lambda i: i in HAD, False)
check("all: the include ticks change nothing", ids(get1) == ids(get2))

get, skip = artistdl.plan(DISC, ART, "studio", True, STATES, lambda i: i in HAD, atmos_ok=False)
check("studio + skip acoustic", ids(get) == {"2", "4", "9", "10", "11"} and why(skip).get("12") == "Acoustic", sorted(ids(get)))
get, skip = artistdl.plan(DISC, ART, "all", True, STATES, lambda i: i in HAD, atmos_ok=False)
check("all + skip acoustic: acoustic album and EP left out", not ({"12", "13"} & ids(get))
      and why(skip).get("12") == "Acoustic" and why(skip).get("13") == "Acoustic")
check("all + skip acoustic: the rest still there", {"5", "16", "17", "14"} <= ids(get))
for t, live in (("Live in Tokyo", True), ("Live from the Basement", True), ("Hits [Live]", True), ("Livewire", False),
                ("Live and Learn", False), ("Deliver", False), ("Unplugged in New York", True), ("Olive Tree", False)):
    check(f"is_live({t!r}) is {live}", artistdl.is_live(t) is live)
try:
    artistdl.plan([], ART, "nope")
    refused = False
except ValueError:
    refused = True
check("an unknown choice is refused", refused)

# ---- the album over the single (2026-12-09): your single doesn't stop the album; a single on an album is left out
D2 = [rel(40, "Paranoid", date="2019-01-01", tracks=10, inLibrary="L1"),            # (yours: only the single, 1 song)
      rel(41, "Paranoid", typ="SINGLE", date="2018-11-01", tracks=1, inLibrary="L1"),
      rel(42, "Whole One", date="2017-01-01", tracks=10, inLibrary="L2"),            # (yours: 9 of 10: incomplete)
      rel(51, "All Here", date="2016-01-01", tracks=10, inLibrary="L3"),             # (yours: all 10)
      rel(52, "All Here (Deluxe)", date="2016-06-01", tracks=14),                     # (its deluxe: not counted)
      rel(43, "Iron Man - Single", typ="SINGLE", date="2018-10-01", tracks=1),       # (on Paranoid: left out)
      rel(44, "War Pigs (Radio Edit)", typ="SINGLE", date="2018-09-01", tracks=1),   # (an edit: still the album's song)
      rel(45, "Iron Man (Remix)", typ="SINGLE", date="2020-01-01", tracks=1),        # (a remix: kept)
      rel(46, "Fairies", typ="SINGLE", date="2018-08-01", tracks=1),                 # (on Whole One, which you have)
      rel(47, "Not On Any", typ="SINGLE", date="2018-07-01", tracks=1),
      rel(48, "Two Songs", typ="SINGLE", date="2018-06-01", tracks=2),               # (both on Paranoid)
      rel(49, "Half On", typ="EP", date="2018-05-01", tracks=3),                     # (one song isn't on an album)
      rel(50, "Silent", typ="SINGLE", date="2018-04-01", tracks=2)]                  # (Tidal doesn't answer: kept)
SONGS = {"40": ["Paranoid", "Iron Man", "War Pigs", "Planet Caravan", "B", "C", "D", "E", "F", "G"],
         "42": ["Fairies", "H", "I"], "48": ["Paranoid (Remastered)", "Iron Man"], "49": ["Iron Man", "War Pigs", "Elsewhere"]}
LIB = {"L1": 1, "L2": 9, "L3": 10}
asked2 = []


def songs_of(xs):
    asked2.append(list(xs))
    return {x: SONGS.get(x) for x in xs}


get, skipped = artistdl.plan(D2, ART, "all", lib_tracks=LIB.get, songs_of=songs_of)
w = why(skipped)
check("your single of the title track doesn't make the album 'in your library': the album is got",
      "40" in ids(get) and w.get("41") == "In your library", (sorted(ids(get)), w))
g = {r["id"]: r for r in get}
check("an album you have 9 of 10 of is got, saying so", "42" in g and (g["42"].get("libTracks"), g["42"].get("of")) == (9, 10), g.get("42"))
check("one you have all of (against its smallest edition, not the deluxe) is in your library", w.get("52") == "In your library", w)
check("Paranoid (1 of 10) says so too", (g["40"].get("libTracks"), g["40"].get("of")) == (1, 10), g["40"])
check("singles whose song is on an album got or had are left out, saying which album",
      w.get("43") == "On Paranoid" and w.get("44") == "On Paranoid" and w.get("46") == "On Whole One" and w.get("48") == "On Paranoid", w)
check("a remix, a song on no album, an EP with a song of its own, and one Tidal didn't answer for are kept",
      {"45", "47", "49", "50"} <= ids(get), (sorted(ids(get)), w))
check("Tidal asked once, for the albums and the bigger singles and EPs only", len(asked2) == 1
      and set(asked2[0]) == {"40", "42", "48", "49", "50", "52"}, asked2)
get, skipped = artistdl.plan(D2, ART, "studio", include=("singles",), lib_tracks=LIB.get, songs_of=songs_of)
check("studio + singles: the same", "40" in ids(get) and why(skipped).get("43") == "On Paranoid" and "47" in ids(get), why(skipped))
asked2.clear()
get, skipped = artistdl.plan(D2, ART, "studio", lib_tracks=LIB.get, songs_of=songs_of)
check("studio albums only: no singles to weigh, Tidal not asked", not asked2 and ids(get) == {"40", "42"}, (asked2, ids(get)))
get, skipped = artistdl.plan(D2, ART, "all", skip_acoustic=True, lib_tracks=None, songs_of=None)
check("without the library's counts or Tidal's songs: as before", why(skipped).get("40") == "In your library" and "43" in ids(get))


# ---------------------------------------------------------------- the route, with a fake Tidarr and a fake Tidal
class FakeTidarr:
    def __init__(self):
        self.q, self.asked = {"20": {"state": "downloading"}}, []

    def queue(self, timeout=None):
        return {k: dict(v) for k, v in self.q.items()}

    def download(self, kind, tid):
        self.asked.append((kind, tid))
        self.q[tid] = {"state": "queued"}

    def req(self, method, path, body=None):
        self.q.pop(body["id"], None)


T = FakeTidarr()
TMP = tempfile.mkdtemp(prefix="artistdl-test-")
app.tidarr_client = lambda: T
app.tidarr_cfg = lambda: {"url": "http://stand-in.invalid", "key": "stand-in"}
app.tidarr_got = app.TidarrGot(os.path.join(TMP, "tidarr-got.json"))
app._album_songs = lambda aid: None
app.tidarr_got.got("album", "21", None, "plex:2")      # ("Got Before": downloaded before)
app._atmos_refused = lambda want, uid: set()
app.tidarr_atmos = lambda fresh=False: "allow"
app.tidal_artist = lambda aid: {"id": aid, "name": "Stand-In Band", "albums": [dict(x) for x in DISC]} if aid == ART else (_ for _ in ()).throw(app.ApiError(404, "no"))
ALBUM_SONGS = {"9": ["Violet", "Miss World", "Plump"], "32": ["Aces High (Live)", "2 Minutes to Midnight (Live)"]}
tidal_asks = []


def fake_ask(what, fn, *args):
    tidal_asks.append((fn, args))
    if fn == "album" and args[0] in ALBUM_SONGS:
        return {"id": args[0], "items": [{"title": t} for t in ALBUM_SONGS[args[0]]]}
    raise app.ApiError(502, "Tidal album: stand-in hasn't got it")


app._tidal_ask = fake_ask
grants = {"plex:2": {"tidal.download"}, "plex:3": {"tidal.search", "tidal.play"}}
app.may = lambda uid, what: what in grants.get(uid, set())
app.user_info = lambda uid: {"name": uid}


def call(uid, body):
    h = app.Handler.__new__(app.Handler)
    h.uid, h.command = uid, "POST"
    h._body = lambda: json.loads(json.dumps(body))
    h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
    try:
        h._api_tidarr("/api/tidarr/artistdl", {}, None)
        return h.out
    except app.ApiError as e:
        return (e.status, str(e))


st, out = call("plex:3", {"id": ART, "choice": "all"})
check("someone without Tidarr downloads (tidal.download) is refused", st == 403 and not T.asked, (st, out))
st, out = call("plex:2", {"id": ART, "choice": "studio", "acoustic": True})
check("preview: studio + skip acoustic, nothing queued", st == 200 and ids(out["get"]) == {"2", "4", "9", "10", "11"} and not T.asked,
      (st, out if st != 200 else sorted(ids(out["get"]))))
check("preview: one in Tidarr's queue, and one downloaded before, said so",
      why(out["skipped"]).get("20") == "Already in Tidarr" and why(out["skipped"]).get("21") == "Downloaded before", why(out["skipped"]))
st, out = call("plex:2", {"id": ART, "choice": "studio", "acoustic": True, "go": True, "ids": ["2", "4", "5", "999"]})
check("go: only what was shown AND passes the rules is queued (5 is live, 999 unknown)",
      st == 200 and sorted(T.asked) == [("album", "2"), ("album", "4")] and out["download"]["queued"] == 2, (st, out, T.asked))
check("go: who asked is kept with each, so their phone is told (8 Dec: Download Releases went untold)",
      app._tidarr_by.get("2") == "plex:2" and app._tidarr_by.get("4") == "plex:2", {k: app._tidarr_by.get(k) for k in ("2", "4")})
T.asked.clear()
st, out = call("plex:2", {"id": ART, "choice": "studio", "acoustic": True})
check("asked again: those just queued are now left out as in Tidarr", {"2", "4"} <= ids(out["skipped"]) and not ({"2", "4"} & ids(out["get"])),
      why(out["skipped"]))
st, out = call("plex:2", {"id": ART, "choice": "studio", "go": True, "ids": []})
check("go with nothing shown: refused, nothing queued", st == 400 and not T.asked, (st, out))
st, out = call("plex:2", {"id": ART, "choice": "studio", "acoustic": True, "go": True, "ids": ["2", "4"]})
check("go again for ones a first Download queued meanwhile: told 'already in Tidarr', not an error",
      st == 200 and out["download"]["queued"] == 0 and out["download"]["already"] == 2 and not T.asked, (st, out))
app._adl_going.add(("plex:2", ART))
st, out = call("plex:2", {"id": ART, "choice": "studio", "acoustic": True, "go": True, "ids": ["11"]})
check("go while that person's Download for the artist is still queuing: refused (409), nothing queued",
      st == 409 and not T.asked, (st, out))
st, out = call("plex:2", {"id": ART, "choice": "studio", "acoustic": True})
check("previews still work meanwhile", st == 200 and out["get"], (st, out))
app._adl_going.clear()
st, out = call("plex:2", {"id": ART, "choice": "studio", "acoustic": True, "go": True, "ids": ["11"]})
check("after it ends, a new Download goes, and the guard is let go", st == 200 and out["download"]["queued"] == 1
      and not app._adl_going, (st, out, app._adl_going))
T.asked.clear()
DISC.append(rel(32, "Live After Death", date="2022-03-01"))
st, out = call("plex:2", {"id": ART, "choice": "studio"})
check("route: Live After Death left out by its songs, Live Through This kept", why(out["skipped"]).get("32") == "Live"
      and "9" in ids(out["get"]), (st, why(out.get("skipped", []))))
n = len(tidal_asks)
call("plex:2", {"id": ART, "choice": "studio"})
check("route: songs looked up once, then kept (one Tidal didn't answer for is asked again)",
      not [x for x in tidal_asks[n:] if x[1][0] in ("9", "32")], tidal_asks[n:])
DISC.pop()
st, out = call("plex:2", {"id": ART, "choice": "studio", "include": ["singles", "eps"]})
check("route: include passed through", st == 200 and {"16", "17"} <= ids(out["get"]), (st, out))
for bad in ({"id": "abc"}, {"id": ART, "choice": "everything"}, {"id": ART, "choice": "studio", "include": ["videos"]},
            {"id": ART, "choice": "studio", "include": "singles"}):
    st, out = call("plex:2", bad)
    check(f"bad request {bad} refused", st == 400, (st, out))

# ---- a library artist's page: incomplete releases (2026-12-09), On Tidal (tidal.releases_missing) and On YouTube Music
import tidal  # noqa: E402
rels = [rel(60, "KANDY", typ="EP", tracks=5), rel(61, "Full One", tracks=9), rel(62, "Full One (Deluxe)", tracks=12),
        rel(63, "Not Had", tracks=8), rel(64, "Unknown Count", tracks=7)]
miss, have, total = tidal.releases_missing(rels, ART, [("KANDY", "Stand-In Band"), ("Full One", "Stand-In Band"),
                                                       ("Unknown Count", "Stand-In Band")], [],
                                           today="2026-12-09", lib_counts=[(("KANDY", "Stand-In Band"), 4),
                                                                           (("Full One", "Stand-In Band"), 9)])
m = {a["id"]: a for a in miss}
check("On Tidal: an EP you have 4 of 5 of is listed as incomplete, to download", m.get("60", {}).get("incomplete")
      and (m["60"]["libTracks"], m["60"]["of"]) == (4, 5) and m["60"]["inLibrary"] is False, m.get("60"))
check("On Tidal: one you have all of (its deluxe has more) isn't, nor one with no count; still counted as had",
      not ({"61", "62", "64"} & set(m)) and have == 3 and total == 4 and "63" in m, (sorted(m), have, total))
miss2, *_ = tidal.releases_missing(rels, ART, [("KANDY", "Stand-In Band")], [], today="2026-12-09")
check("On Tidal: without counts, as before (nothing incomplete)", not any(a.get("incomplete") for a in miss2), miss2)


class FakeFind:
    def __init__(self):
        self.asked = []

    def album(self, aid):
        self.asked.append(aid)
        if aid == "MPREb_broken":
            raise RuntimeError("no answer")
        return {"tracks": [{}] * {"MPREb_kandy": 5, "MPREb_full": 9}.get(aid, 3)}


app._ytm_find = FakeFind()
app._lib_album_counts = lambda: {"L60": 4, "L61": 9, "L65": 2}
d = app.ytm_incomplete({"albums": [{"id": "MPREb_kandy", "inLibrary": "L60"}, {"id": "MPREb_full", "inLibrary": "L61"},
                                   {"id": "MPREb_broken", "inLibrary": "L65"}, {"id": "MPREb_notmine", "inLibrary": None}]})
a = {x["id"]: x for x in d["albums"]}
check("On YouTube Music: 4 of 5 marked incomplete, the whole one and one it didn't answer for not",
      (a["MPREb_kandy"].get("libTracks"), a["MPREb_kandy"].get("of")) == (4, 5) and a["MPREb_kandy"].get("incomplete")
      and not a["MPREb_full"].get("incomplete") and not a["MPREb_broken"].get("incomplete"), a)
check("On YouTube Music: only albums you have are looked up", "MPREb_notmine" not in app._ytm_find.asked, app._ytm_find.asked)

# ---- audit 2026-12-11, finding 12: the library has the album and its same-named single: the album's count, either order
def lib_row(rk, album_key, n):
    return {"ratingKey": str(rk), "title": f"Song {n}", "artist": "Black Sabbath", "albumArtist": "Black Sabbath",
            "album": "Paranoid", "albumKey": album_key, "duration": 200000 + n, "file": f"L:\\Music\\{rk}.flac"}


single = [lib_row(900, "S1", 0)]
album = [lib_row(901 + n, "A10", n) for n in range(10)]
for order, rows in (("the single met first", single + album), ("the album met first", album + single)):
    app._lib.update(lib=app.Library(rows), loadedAt=(app._lib.get("loadedAt") or 0) + 1)
    got = {v["key"] for k, v in app._lib_album_keys().items() if k[0] == app.album_core("Paranoid")}
    check(f"library album and its single, {order}: the album (10 songs) is the one counted", got == {"A10"}, got)

# ---- audit 2026-12-11, finding 32: Tidarr
# who asked stays the first asker's, for one already waiting in Tidarr (through the plain download route)
app._tidarr_by["20"] = "plex:9"         # ("20" is downloading: plex:9 asked for it)
h = app.Handler.__new__(app.Handler)
h.uid, h.command = "plex:2", "POST"
h._body = lambda: {"items": [{"kind": "album", "id": "20"}]}
h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
app._gone_from_library = lambda cands: (set(), set(), set())
h._api_tidarr("/api/tidarr/download", {}, None)
check("asking for one someone else is downloading: still theirs, they're the one told",
      h.out[1]["already"] == 1 and app._tidarr_by.get("20") == "plex:9", (h.out, app._tidarr_by.get("20")))
# albums past the songs looked up before sending: their songs kept, one by one, afterwards
import threading  # noqa: E402
for th in [x for x in threading.enumerate() if x.name == "tidarr-songs"]:
    th.join(60)         # (look-ups left from the sections above: paced now, so still going)
looked_up = []


def album_songs(aid):
    looked_up.append(aid)
    return [f"{aid}01", f"{aid}02"]


app._album_songs, lookups = album_songs, app.ALBUM_LOOKUPS
app.ALBUM_LOOKUPS = 1
T.asked.clear()
r = app.tidarr_download([{"kind": "album", "id": "701"}, {"kind": "album", "id": "702"}], by="plex:2")
import threading  # noqa: E402
for th in [x for x in threading.enumerate() if x.name == "tidarr-songs"]:
    th.join(10)
check("two albums sent, one looked up first (ALBUM_LOOKUPS), the other after", r["queued"] == 2 and looked_up == ["701", "702"],
      (r, looked_up))
check("...both kept song by song: a later Download of one of the second's songs is a repeat",
      app.tidarr_got.had("track", "70201", None, {}) is not None and app.tidarr_got.had("track", "70101", None, {}) is not None,
      app.tidarr_got.of("70201"))
# (review 2026-12-11) Tidarr's queue not read back after sending: those sent still have their songs looked up,
# and the look-ups are paced, not all at once
when = {}


def album_songs_timed(aid):
    when[aid] = time.monotonic()
    return [f"{aid}01"]


class QueueOnce:
    def __init__(self):
        self.n = 0

    def __call__(self, timeout=None):
        self.n += 1
        if self.n > 1:
            raise app.tidarr.TidarrError("Tidarr didn't answer")
        return {}


app._album_songs, pace = album_songs_timed, app.TIDARR_SONGS_PACE
app.TIDARR_SONGS_PACE = 0.3
T.queue = QueueOnce()
try:
    app.tidarr_download([{"kind": "album", "id": "711"}, {"kind": "album", "id": "712"}, {"kind": "album", "id": "713"}],
                        by="plex:2")
    check("Tidarr's queue not read back: an error", False)
except app.ApiError as e:
    check("Tidarr's queue not read back: an error", e.status == 502, str(e))
del T.queue
for th in [x for x in threading.enumerate() if x.name == "tidarr-songs"]:
    th.join(10)
check("...the albums it did send still looked up after, song by song",
      all(app.tidarr_got.had("track", f"{a}01", None, {}) is not None for a in ("712", "713")), sorted(when))
check("...paced: not all at once", "712" in when and "713" in when and when["713"] - when["712"] >= 0.25, when)
app.TIDARR_SONGS_PACE = pace
app.ALBUM_LOOKUPS, app._album_songs = lookups, (lambda aid: None)
# failed as often as it's tried: not "Downloaded before"
DISC.append(rel(33, "Never Came", date="2023-01-01"))
app.tidarr_got.got("album", "33", None, "plex:2")
app.tidarr_got._d["album:33"]["failed"] = True
app.tidarr_got._d["asks:album:33"] = {"n": app.TidarrGot.ASKS, "at": int(time.time())}
st, out = call("plex:2", {"id": ART, "choice": "all"})
check("Download Releases: one failed every try says so, not 'Downloaded before'", why(out["skipped"]).get("33") == "Failed in Tidarr"
      and why(out["skipped"]).get("21") == "Downloaded before", why(out["skipped"]))
app.tidarr_got._d["asks:album:33"]["n"] = 1
st, out = call("plex:2", {"id": ART, "choice": "all"})
check("...one failed fewer times is offered again", "33" in ids(out["get"]), why(out["skipped"]))
DISC.pop()

print("\n" + ("ALL PASS" if not fails else f"{fails} FAILED"))
sys.exit(1 if fails else 0)
