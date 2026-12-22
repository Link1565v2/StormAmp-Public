"""Offline: Find Missing Songs (findmissing.py, 2026-12-18) - a sync into Plex's songs the library hasn't got, looked
for on Tidal or YouTube Music after the sync, per playlist, for those allowed to download. Only the playlist's own
songs from its own service download by themselves (a Tidal playlist's with Tidarr); everything found elsewhere (every
Spotify song) is offered and only sent when Download is pressed (download_found), checked again first.

A Spotify playlist brought back to Plex (the real downsync.DownSync) and one synced both ways (the real
twoway.TwoWay's record), against a stand-in Plex, stand-in Tidal lookups (app.tidal_match), a stand-in YouTube Music
search (app._ytm_find), and stand-ins for Tidarr and yt-dlp: nothing is looked up or downloaded for real, and no
real Spotify, Tidal or YouTube sign-in is used. The strict matching is the real one (app.find_missing_on ->
tidal.choose). Run from the StormAmp folder:  python -I tests/check_findmissing.py
"""
import os
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
import downsync  # noqa: E402
import findmissing  # noqa: E402
import matcher  # noqa: E402
import tidal  # noqa: E402
import twoway  # noqa: E402
from auth import OWNER  # noqa: E402
from plex import PlexError  # noqa: E402

bad = []
sys.stdout.reconfigure(errors="replace")


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


tmp = tempfile.mkdtemp(prefix="stormamp-findmissing-")


def T(rk, title, artist, album, secs):
    return {"ratingKey": rk, "title": title, "artist": artist, "albumArtist": artist, "album": album,
            "duration": secs * 1000, "file": f"L:\\Music\\{rk}.flac"}


LIB = [T("1", "Basura Basura", "Stephen Rippy", "Age of Empires II", 134), T("3", "Wandering Star", "Portishead", "Dummy", 293),
       T("4", "Wandering Star", "Portishead", "Roseland NYC Live", 300), T("5", "Glory Box", "Portishead", "Dummy", 306),
       T("6", "Already Here", "Known Band", "Their Album", 222)]
app._lib.update(lib=matcher.Library(LIB), loadedAt=1)
app.hidden_duplicates = lambda pid, items: []
app.snapshot_dir = lambda uid: os.path.join(tmp, "snapshots")


def S(sid, title, artist, album, secs, **k):
    return {"ratingKey": sid, "title": title, "artist": artist, "album": album, "duration": secs * 1000, **k}


class FakePlex:
    def __init__(self):
        self.lists, self.n = {}, 0

    def playlist(self, pid):
        if pid not in self.lists:
            raise PlexError("Not found", 404)
        p = self.lists[pid]
        return {"id": pid, "title": p["title"], "smart": False, "summary": p["summary"]}

    def playlist_items(self, pid):
        return [{"ratingKey": rk, "itemId": iid, "title": "", "artist": "", "album": "", "duration": 0, "file": ""}
                for iid, rk in self.lists[pid]["items"]]

    def _item(self, rk):
        self.n += 1
        return (f"i{self.n}", rk)

    def create_playlist(self, title, rks):
        self.n += 1
        pid = f"p{self.n}"
        self.lists[pid] = {"title": title, "summary": "", "items": [self._item(rk) for rk in rks]}
        return pid

    def add_items(self, pid, rks):
        self.lists[pid]["items"] += [self._item(rk) for rk in rks]

    def remove_item(self, pid, iid):
        self.lists[pid]["items"] = [x for x in self.lists[pid]["items"] if x[0] != iid]

    def move_item(self, pid, iid, after=None):
        items = self.lists[pid]["items"]
        x = next(i for i in items if i[0] == iid)
        items.remove(x)
        at = 0 if after is None else next(n for n, i in enumerate(items) if i[0] == after) + 1
        items.insert(at, x)

    def rename_playlist(self, pid, title):
        self.lists[pid]["title"] = title

    def set_summary(self, pid, summary):
        self.lists[pid]["summary"] = summary

    def rks(self, pid):
        return [rk for _, rk in self.lists[pid]["items"]]


class FakeSpotify:
    """As musicservices.SpotifyService is to DownSync and FindMissing: a Spotify stand-in (no real Spotify)."""
    key, name, uid = "spotify", "Spotify", None

    def __init__(self, tag):
        self.px, self.config, self.playlists = FakePlex(), {}, {}
        self.syncing = self.all_running = False
        self.backup = tidal.Backup(os.path.join(tmp, f"spotify-{tag}.json"), self.connect, self.plex, self.name)
        downsync.app = findmissing.app = twoway.app = app
        self.down = downsync.DownSync(os.path.join(tmp, f"spotify-{tag}-down.json"), self)
        self.both = None
        self.find = findmissing.FindMissing(os.path.join(tmp, f"spotify-{tag}-find.json"), self)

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
        return self

    def playlist_tracks(self, sid):
        return [dict(t) for t in self.playlists[sid]["songs"]]

    def lists(self, force=False, strict=False):
        return [{"id": k, "name": v["name"], "description": "", "count": len(v["songs"]), "copyOf": None}
                for k, v in self.playlists.items()]

    def _mine(self, sid):
        p = next((x for x in self.lists() if x["id"] == sid), None)
        if not p:
            raise app.ApiError(404, "No such playlist of yours on Spotify")
        return p


# ---------------------------------------------------------------- stand-in lookups and downloads
def C(cid, title, artist, album, secs, **k):
    return {"id": cid, "title": title, "artist": artist, "album": album, "duration": secs * 1000, "explicit": False, **k}


# Tidal: what tidal.find would say for each title (the real tidal.find isn't run: no Tidal here)
TIDAL = {
    "Fresh Download": {"status": "auto", "id": "7001", "cands": [C("7001", "Fresh Download", "Newer Band", "Fresh Album", 191)]},
    "Almost Song": {"status": "auto", "id": "7011", "cands": [C("7011", "Almost Song", "Near Band", "Near Album (Deluxe)", 200)]},
    "Remaster Song": {"status": "auto", "id": "7012", "cands": [C("7012", "Remaster Song (Remastered)", "Old Band", "Old Album", 180)]},
    "Longer Song": {"status": "auto", "id": "7013", "cands": [C("7013", "Longer Song", "Long Band", "Long Album", 204)]},
    "Only On YouTube": {"status": "none", "id": None, "cands": []},
    "Vague Song": {"status": "review", "id": "7004", "cands": [C("7004", "Vague Song (Live)", "Vague", "Live", 260)]},
    "Nowhere Song": {"status": "none", "id": None, "cands": []},
    "Atmos Only": {"status": "auto", "id": "7007", "cands": [C("7007", "Atmos Only", "Dolby Band", "Spatial", 200, atmos=True)]},
    "Here Already": {"status": "auto", "id": "7008", "cands": [C("7008", "Already Here", "Known Band", "Their Album", 222)]},
}
tidal_asks = []


def fake_tidal_match(t):
    tidal_asks.append(t["title"])
    return TIDAL.get(t["title"], {"status": "none", "id": None, "cands": []})


def Y(vid, title, artist, album, secs):
    return {"id": vid, "title": title, "artist": artist, "album": album, "duration": secs * 1000, "explicit": False}


YTM = {     # query (lower case) -> songs
    "only on youtube": [Y("OnlyOnYT001", "Only On YouTube", "Tube Band", "Some Single", 211),
                        Y("OnlyOnYT002", "Only On YouTube", "Tube Band", "Some Single", 245)],   # (another take, 34 s longer)
    "other album": [Y("OtherAlb001", "Other Album Song", "Tube Band", "Greatest Hits", 200)],
    "vague song": [Y("VagueSng001", "Vague Song", "Someone Else", "", 400)],             # (another artist and length)
    "nowhere song": [],
}
ytm_asks = []


class FakeFinder:
    def search(self, q):
        ytm_asks.append(q)
        key = next((k for k in YTM if k in q.lower()), None)
        return {"songs": [dict(x) for x in YTM.get(key, [])], "albums": []}


asked_tidarr, asked_ytdl = [], []


def fake_tidarr(items, force=False, by=None, relook=False):
    asked_tidarr.append(([x["id"] for x in items], by))
    return {"queued": len(items), "already": 0, "states": {}, "repeats": []}


class FakeJob:
    def request(self, songs, again=False, look=False, by=None):
        asked_ytdl.append(([dict(s) for s in songs], look, by))
        return {"queued": len(songs), "already": 0, "states": {}}


allowed = {"tidal": True, "ytm": True}
saved = {k: getattr(app, k) for k in ("tidal_match", "_ytm_find", "tidarr_download", "ytdl_job", "find_sources")}
app.tidal_match, app._ytm_find, app.tidarr_download = fake_tidal_match, FakeFinder(), fake_tidarr
job = FakeJob()
app.ytdl_job = lambda: job
app.find_sources = lambda uid, svc: dict(allowed)
try:
    # ------------------------------------------------------------ the strict lookups themselves
    r = app.find_missing_on("ytm", S("x", "Only On YouTube", "Tube Band", "Some Single", 211))
    is_("YouTube Music: the take with the same artist, title and length is sure", (r["status"], r.get("id")), ("auto", "OnlyOnYT001"))
    r = app.find_missing_on("ytm", S("x", "Only On YouTube", "Tube Band", "Some Single", 300))
    is_("...but not one whose length is far off (no 'close enough')", r["status"] != "auto", True)
    r = app.find_missing_on("ytm", S("x", "Other Album Song", "Tube Band", "The Single", 200))
    is_("...nor, as everywhere else in StormAmp, one on another album (left for the person: unsure)", r["status"], "review")
    r = app.find_missing_on("ytm", S("x", "Vague Song", "Vague", "Live", 260))
    is_("...nor another artist's song of that name", r["status"] != "auto", True)
    r = app.find_missing_on("tidal", S("x", "Vague Song", "Vague", "Live", 260))
    is_("Tidal: only maybe found is 'review', never downloaded", r["status"], "review")
    r = app.find_missing_on("tidal", S("x", "Atmos Only", "Dolby Band", "Spatial", 200))
    is_("Tidal: a Dolby Atmos-only edition isn't taken (Tidarr can't get it)", r["status"], "review")
    r = app.find_missing_on("tidal", S("x", "Fresh Download", "Newer Band", "Fresh Album", 190))
    is_("Tidal: a sure one, with Tidal's own tags", (r["status"], r["id"], r["tags"]["duration"]), ("auto", "7001", 191000))

    # ------------------------------------------------------------ a Spotify playlist brought back to Plex
    # (the user's rule, 18 Dec 2026: only a service's own song from that service downloads by itself. Spotify has no
    # downloads, so nothing of a Spotify playlist ever downloads by itself: what's found is offered, with Download)
    tidal_asks.clear()
    svc = FakeSpotify("a")
    d, f = svc.down, svc.find
    app.plex = svc.px
    svc.playlists["SP1"] = {"name": "Spotify Mix", "songs": [
        S("sp1", "Basura! Basura!", "Stephen Rippy", "Age of Empires II", 134),      # in the library: never looked for
        S("sp2", "Fresh Download", "Newer Band", "Fresh Album", 190),               # Tidal has it, surely
        S("sp3", "Only On YouTube", "Tube Band", "Some Single", 211),               # Tidal hasn't, YouTube Music has
        S("sp4", "Vague Song", "Vague", "Live", 260),                               # only maybe, anywhere
        S("sp5", "Wandering Star", "Portishead", "Some Compilation", 250),          # to review in the library: left
        S("sp6", "Nowhere Song", "Nobody", "Nothing", 100),                          # nowhere
        S("sp7", "Glory Box", "Portishead", "Dummy", 306)]}                          # in the library
    svc.save(fromService=["SP1"])
    d._sync(["SP1"]); d.save()
    pid = d.state["playlists"]["SP1"]["plexId"]
    is_("the Plex copy has only what the library surely has", svc.px.rks(pid), ["1", "5"])
    is_("the sync kept how each song stood, for the finder", {r["sid"]: r["state"] for r in d.seen["SP1"]["rows"]},
        {"sp1": "in", "sp2": "none", "sp3": "none", "sp4": "none", "sp5": "review", "sp6": "none", "sp7": "in"})

    # off unless turned on: nothing looked for
    f.after_sync("from", ["SP1"])
    is_("Off: a sync looks for nothing", (f.pending, f.running, tidal_asks), ([], False, []))

    # only for those allowed to download, and only what they may use
    allowed.update(tidal=False, ytm=False)
    is_("nobody allowed: no choices offered", f.choices(), [])
    try:
        f.set("from:SP1", "tidal-ytm")
        bad.append("turned on with no download grant")
    except app.ApiError as e:
        is_("...and turning it on is refused (403)", e.status, 403)
    allowed.update(tidal=False, ytm=True)
    is_("only YouTube Music allowed: only that offered", f.choices(), ["ytm"])
    try:
        f.set("from:SP1", "tidal")
        bad.append("Tidal chosen without tidal.download")
    except app.ApiError as e:
        is_("...Tidal refused", e.status, 403)
    allowed.update(tidal=True, ytm=True)
    is_("both allowed: Tidal then YouTube Music first", f.choices(), ["tidal-ytm", "tidal", "ytm"])
    for k, s, want in (("from:NOPE", "tidal", 400), ("from:SP1", "napster", 400), ("bad key", "tidal", 400)):
        try:
            f.set(k, s)
            bad.append(f"set({k!r}, {s!r}) let through")
        except app.ApiError as e:
            is_(f"set({k!r}, {s!r}) refused", e.status, want)
    f.set("from:SP1", "tidal-ytm")
    is_("turned on for that playlist", f.settings(), {"from:SP1": "tidal-ytm"})

    s1 = f.run_one("from:SP1")
    is_("Spotify: NOTHING downloads by itself", (asked_tidarr, asked_ytdl), ([], []))
    is_("songs to review and songs in the library aren't looked for", sorted(set(tidal_asks)), ["Fresh Download", "Nowhere Song", "Only On YouTube", "Vague Song"])
    is_("the counts", {k: s1[k] for k in ("looked", "found", "queued", "notFound", "unsure", "inLibrary", "own")},
        {"looked": 4, "found": 2, "queued": 0, "notFound": 1, "unsure": 1, "inLibrary": 0, "own": 0})
    is_("...found where", s1["found_on"], {"tidal": 1, "ytm": 1})
    is_("each song listed with what happened", {x["sid"]: x["result"] for x in s1["songs"]},
        {"sp2": "found", "sp3": "found", "sp4": "unsure", "sp6": "notfound"})
    is_("...the found ones with the version found, to check", {x["sid"]: (x["src"], x["as"]["album"]) for x in s1["songs"] if x["result"] == "found"},
        {"sp2": ("tidal", "Fresh Album"), "sp3": ("ytm", "Some Single")})
    rec = d.state["playlists"]["SP1"]
    is_("...and the copy isn't waiting for anything", rec.get("getting"), None)

    # a later run doesn't look them up again, and still doesn't download them
    n_ask = len(tidal_asks)
    d._sync(["SP1"]); d.save()
    s2 = f.run_one("from:SP1")
    is_("a second run: still nothing downloaded", (asked_tidarr, asked_ytdl), ([], []))
    is_("...nothing looked up again (a week)", len(tidal_asks), n_ask)
    is_("...the found ones still offered", (s2["found"], s2["notFound"], s2["unsure"], s2["looked"]), (2, 1, 1, 0))

    # ------------------------------------------------------------ Download, pressed: checked again, then sent
    for bad_ask in (("from:SP1", []), ("from:SP1", "sp2"), ("from:NOPE", ["sp2"])):
        try:
            f.download_found(*bad_ask)
            bad.append(f"download_found{bad_ask!r} let through")
        except app.ApiError as e:
            is_(f"download_found{bad_ask!r} refused", e.status, 400)
    r = f.download_found("from:SP1", ["sp4", "sp6", "sp1", "nope"])
    is_("Download on songs not offered (maybe, not found, in the library, unknown): nothing sent", (r["queued"], r["skipped"], asked_tidarr, asked_ytdl), (0, 4, [], []))
    allowed.update(tidal=False)
    r = f.download_found("from:SP1", ["sp2"])
    is_("Tidal's grant taken away since: its found song isn't sent", (r["skipped"], asked_tidarr), (1, []))
    allowed.update(tidal=True)
    svc.syncing = True
    try:
        f.download_found("from:SP1", ["sp2"])
        bad.append("sent while a sync ran")
    except app.ApiError as e:
        is_("...not while a sync runs (409)", e.status, 409)
    svc.syncing = False
    r = f.download_found("from:SP1", ["sp2", "sp3"])
    is_("pressed: Tidal's found song to Tidarr, for this person", asked_tidarr, [(["7001"], OWNER)])
    is_("...YouTube Music's to yt-dlp, as found", [(x["id"], x["title"], x["album"]) for x in asked_ytdl[0][0]], [("OnlyOnYT001", "Only On YouTube", "Some Single")])
    is_("...by this person, asked to look first", (asked_ytdl[0][1], asked_ytdl[0][2]), (True, OWNER))
    is_("...said", (r["queued"], r["skipped"]), (2, 0))
    is_("the copy waits for the two downloads", (bool(rec.get("waiting")), rec.get("getting")), (True, ["sp2", "sp3"]))
    is_("the tags each file is filed with are kept for the matcher", {k: v.get("album") for k, v in d.state["fetched"].items()},
        {"sp2": "Fresh Album", "sp3": "Some Single"})
    is_("the page's list says they're on their way", {x["sid"]: x["result"] for x in f.status()["runs"]["from:SP1"]["songs"]},
        {"sp2": "queued", "sp3": "queued", "sp4": "unsure", "sp6": "notfound"})
    n_t, n_y = len(asked_tidarr), len(asked_ytdl)
    r = f.download_found("from:SP1", ["sp2", "sp3"])
    is_("pressed again: nothing sent twice", (r["queued"], len(asked_tidarr), len(asked_ytdl)), (0, n_t, n_y))
    d._sync(["SP1"]); d.save()
    s3 = f.run_one("from:SP1")
    is_("...and a run after says on the way, sends nothing", (s3["onTheWay"], len(asked_tidarr), len(asked_ytdl)), (2, n_t, n_y))
    # a week on, the ones not found are looked for again (a service may have added them); the ones on the way aren't
    for sid in ("sp4", "sp6"):
        f.state["songs"][sid]["at"] -= findmissing.AGAIN_AFTER + 60
    s3b = f.run_one("from:SP1")
    is_("a week on: looked for again", (s3b["looked"], len(asked_tidarr), len(asked_ytdl)), (2, n_t, n_y))

    # ------------------------------------------------------------ they arrive: in the playlist, in their places
    app._lib.update(lib=matcher.Library(LIB + [T("20", "Fresh Download", "Newer Band", "Fresh Album", 191),
                                                T("30", "Only On YouTube", "Tube Band", "Some Single", 211)]), loadedAt=2)
    d._sync(["SP1"]); d.save()
    is_("downloaded: in the Plex copy where Spotify has them", svc.px.rks(pid), ["1", "20", "30", "5"])
    is_("...nothing on the way any more (it still waits on the others, as Download Missing does)", rec.get("getting"), None)
    s4 = f.run_one("from:SP1")
    is_("the next run says they were downloaded and added", (s4["added"], s4["addedAll"]), (2, 2))
    is_("...remembered as arrived", (f.state["songs"]["sp2"]["result"], f.state["songs"]["sp3"]["result"]), ("arrived", "arrived"))

    # ------------------------------------------------------------ the found version is in the library already
    svc.playlists["SP1"]["songs"].append(S("sp8", "Here Already", "Known Band", "Their Album", 222))
    d._sync(["SP1"]); d.save()
    s5 = f.run_one("from:SP1")
    is_("found, but its version is in the library (other tags): not offered", (s5["inLibrary"], f.state["songs"]["sp8"]["result"]), (1, "inlibrary"))

    # ------------------------------------------------------------ one source only, and a grant taken away
    f.set("from:SP1", "tidal")
    svc.playlists["SP1"]["songs"].append(S("sp9", "Only On YouTube", "Tube Band", "Some Single", 211))
    d._sync(["SP1"]); d.save()
    n_q = len(ytm_asks)
    s6 = f.run_one("from:SP1")
    is_("Tidal only: YouTube Music never searched", len(ytm_asks), n_q)
    allowed.update(tidal=False, ytm=False)
    s7 = f.run_one("from:SP1")
    is_("grant taken away: nothing looked for, and said", (s7["looked"], bool(s7["error"])), (0, True))
    allowed.update(tidal=True, ytm=True)

    # ------------------------------------------------------------ after a real sync, in its thread, and Activity
    f.set("from:SP1", "tidal-ytm")
    svc.playlists["SP1"]["songs"].append(S("sp10", "Nowhere Song", "Nobody", "Nothing", 100))
    app._switching = False
    d.sync(["SP1"], why="asked")
    for _ in range(100):
        if not d.running and not f.running and f.last:
            break
        time.sleep(0.05)
    is_("a sync with it on looks afterwards, by itself", bool(f.last) and f.last["count"], 1)
    act = app._down_activity(type("S", (), {"key": "spotify", "name": "Spotify", "down": d, "both": None, "_find": f})(), time.time())
    is_("Activity has a row for it", [x.get("find") for x in act if x.get("find")], [True])

    # ------------------------------------------------------------ a Tidal playlist: its own songs download by themselves
    class FakeTidal(FakeSpotify):
        key, name = "tidal", "Tidal"
    app._lib.update(lib=matcher.Library(LIB), loadedAt=4)
    tv = FakeTidal("t")
    app.plex = tv.px
    tv.playlists["TP1"] = {"name": "Tidal Mix", "songs": [
        S("1001", "Basura! Basura!", "Stephen Rippy", "Age of Empires II", 134),     # in the library
        S("8008", "Fresh Download", "Newer Band", "Fresh Album", 190),              # Tidal's own song: the exact one
        S("ytonly", "Only On YouTube", "Tube Band", "Some Single", 211)]}           # (not a Tidal id: can't be had from Tidal)
    tv.save(fromService=["TP1"])
    tv.down._sync(["TP1"]); tv.down.save()
    tv.find.set("from:TP1", "tidal-ytm")
    n_t, n_y = len(asked_tidarr), len(asked_ytdl)
    st = tv.find.run_one("from:TP1")
    is_("Tidal playlist: its own Tidal song goes to Tidarr by itself, as it is (no lookup)", asked_tidarr[n_t:], [(["8008"], OWNER)])
    is_("...one found on YouTube Music is only offered", (len(asked_ytdl), st["found"], st["own"]), (n_y, 1, 1))
    is_("...the copy waits for the Tidal one", tv.down.state["playlists"]["TP1"].get("getting"), ["8008"])
    is_("...and its tags aren't noted (Tidarr files it as Tidal has it)", "8008" in (tv.down.state.get("fetched") or {}), False)

    # ------------------------------------------------------------ Both Ways (Spotify): offered, then pressed
    svc2 = FakeSpotify("b")
    svc2.both = twoway.TwoWay(os.path.join(tmp, "spotify-b-both.json"), svc2)
    svc2.both.links["L1"] = {"plexId": "p9", "svcId": "SPB", "name": "Both Mix", "origin": "service", "at": time.time(),
                             "base": [["1", "b1"], [None, "b2"], [None, "b3"]],
                             "svcOnly": [{"sid": "b2", "title": "Fresh Download", "artist": "Newer Band", "album": "Fresh Album", "duration": 190000, "why": "none", "cands": []},
                                         {"sid": "b3", "title": "Wandering Star", "artist": "Portishead", "album": "Some Compilation", "duration": 250000, "why": "review", "cands": []}]}
    svc2.find.set("both:L1", "tidal")
    n_t = len(asked_tidarr)
    sb = svc2.find.run_one("both:L1")
    is_("Both Ways: the ✗ song only on Spotify is found on Tidal, not downloaded; the one to review isn't looked for",
        (asked_tidarr[n_t:], sb["found"], [x["sid"] for x in sb["songs"]]), ([], 1, ["b2"]))
    svc2.find.download_found("both:L1", ["b2"])
    is_("...pressed: to Tidarr", asked_tidarr[n_t:], [(["7001"], OWNER)])
    is_("...and the link waits for it", svc2.both.links["L1"].get("getting"), ["b2"])
    svc2.both.links["L1"]["base"] = [["1", "b1"], ["20", "b2"], [None, "b3"]]
    sb2 = svc2.find.run_one("both:L1")
    is_("...once in both: said as downloaded and added", sb2["added"], 1)

    # ------------------------------------------------------------ one song missing from two playlists (audit 18 Dec)
    # (the record is per song, and held the last playlist that looked: Download did nothing on the other one, and
    # each looked the song up again at every sync)
    sv3 = FakeSpotify("two")
    app.plex = sv3.px
    same = S("sp2", "Fresh Download", "Newer Band", "Fresh Album", 190)
    sv3.playlists["A"] = {"name": "List A", "songs": [S("sp1", "Basura! Basura!", "Stephen Rippy", "Age of Empires II", 134), dict(same)]}
    sv3.playlists["B"] = {"name": "List B", "songs": [S("sp7", "Glory Box", "Portishead", "Dummy", 306), dict(same)]}
    sv3.save(fromService=["A", "B"])
    sv3.down._sync(["A", "B"]); sv3.down.save()
    f3 = sv3.find
    f3.set("from:A", "tidal"); f3.set("from:B", "tidal")
    n_ask = len(tidal_asks)
    a1, b1 = f3.run_one("from:A"), f3.run_one("from:B")
    is_("missing from two playlists: offered on both", ([(x["sid"], x["result"]) for x in a1["songs"]], [(x["sid"], x["result"]) for x in b1["songs"]]),
        ([("sp2", "found")], [("sp2", "found")]))
    is_("...looked up once, not once for each", len(tidal_asks) - n_ask, 1)
    for _ in range(2):              # (two more nights)
        a1, b1 = f3.run_one("from:A"), f3.run_one("from:B")
    is_("...and not again at later syncs, still offered on both", (len(tidal_asks) - n_ask, a1["found"], b1["found"]), (1, 1, 1))
    n_td = len(asked_tidarr)
    r = f3.download_found("from:A", ["sp2"])       # (the one that didn't look last)
    is_("Download on the playlist that didn't look last: sent (it was skipped, with nothing said)",
        ({k: r[k] for k in ("queued", "skipped")}, asked_tidarr[n_td:]), ({"queued": 1, "skipped": 0}, [(["7001"], OWNER)]))
    r = f3.download_found("from:B", ["sp2"])
    is_("...then on the other: on its way already, not sent twice", ({k: r[k] for k in ("queued", "skipped")}, len(asked_tidarr) - n_td),
        ({"queued": 0, "skipped": 1}, 1))
    b2 = f3.run_one("from:B")
    is_("...which shows it as on its way", [(x["sid"], x["result"]) for x in b2["songs"]], [("sp2", "queued")])
    # a record kept before this (its "key" another playlist's, even one that's gone) still reads
    f3.state["songs"]["sp2"] = {"result": "found", "src": "tidal", "id": "7001", "at": time.time(), "key": "from:GONE",
                                "tags": {"title": "Fresh Download", "artist": "Newer Band", "album": "Fresh Album", "duration": 191000}}
    sv3.down.state["playlists"]["A"].pop("getting", None)      # (and not on its way)
    n_td = len(asked_tidarr)
    is_("an older record, found for another playlist: offered, and Download works",
        (f3.run_one("from:A")["found"], f3.download_found("from:A", ["sp2"])["queued"], len(asked_tidarr) - n_td), (1, 1, 1))
    f3.state["songs"]["sp2"] = {"result": "found", "src": "tidal", "at": time.time(), "key": "from:A"}    # (damaged: no id or tags)
    is_("a found record with no id or tags: skipped, no crash", f3.download_found("from:A", ["sp2"])["skipped"], 1)
finally:
    for k, v in saved.items():
        setattr(app, k, v)

if bad:
    print("FAILED:\n  " + "\n  ".join(bad))
    sys.exit(1)
print("check_findmissing: all OK")
