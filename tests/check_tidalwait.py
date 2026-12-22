"""Offline: Tidal songs added to a Plex playlist (tidalwait.py, app.tidal_wait_add). A Tidal song not in the
library is downloaded with Tidarr and waits beside the playlist; once Plex has it, it goes in at the place it
was put. Proved here against each sync, so none of them loses or repeats a song because of it:
- Both Ways: a waiting song is never taken for an addition or a removal, nothing is written, the guard isn't
  tripped; once in, it goes to Tidal at the same place, and the base pairs it.
- a copy to Tidal (Plex the master): untouched while it waits, then gets it at the same place.
- one brought back from Tidal (Tidal the master): refused, with the way to do it.
- no repeats (it arrives as a song the playlist already has; asked twice), the place kept (its song gone, two
  waiting one after the other arriving the other way round), shared playlists, a sync going, late ones kept.

The stand-in Plex, Tidal and service of check_twoway.py (its set-up part, read from that file), with the real
app.apply_changes, matcher, tidal.Backup, downsync and twoway: no network, no real Plex, Tidal or Tidarr.
    python -I tests\\check_tidalwait.py C:\\path\\to\\StormAmp
"""
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(HERE, "check_twoway.py"), encoding="utf-8").read()
_cut = _src.index("\nsvc = FakeService()\n")
exec(compile(_src[:_cut], os.path.join(HERE, "check_twoway.py"), "exec"))    # noqa: S102  (its stand-ins)

import tidalwait  # noqa: E402

for n in (52, 53, 54, 55):         # (Tidal songs not in the library yet: 50 too)
    LIB.pop(n, None)
relib()

svc = FakeService()
svc.save(bothGuard={"share": 33, "songs": 10})       # (the guard as it is by default)
px, td, both = svc.px, svc.td, svc.both


app.tidal_for = lambda uid: svc
app.ytm_for = app.spotify_for = lambda uid: None      # (no other services)
app.plex = type("CurrentPlex", (), {"machine_id": "test"})()
app.plex_for = lambda uid: px
app._tidal_ask = lambda what, fn, *a: getattr(td, fn)(*a)
asked = []
app.tidarr_download = lambda items, force=False, by=None: (asked.append([x["id"] for x in items]) or
                                                           {"queued": len(items), "already": 0, "repeats": [], "states": {}})
app.tidarr_cfg = lambda: {"key": "stand-in"}
allowed = {"tidal.search", "tidal.download"}
app.may = lambda uid, what: what in allowed
W = app.tidal_waiting
ME = "owner"


def add(pid, n, **where):
    return app.tidal_wait_add(ME, px, pid, {"id": str(1000 + n), **where})


def arrive(*ns):
    for n in ns:
        LIB[n] = lib_track(n)
    relib()
    W.tick()


def waiting(pid):
    return [int(x["tid"]) - 1000 for x in W.for_playlist(pid)]


def sync(lid, force=False):
    both._sync([lid], dict(both.links[lid].get("held") or {}) if force is True else force)
    both.save()
    return both.links[lid]


# ---------------------------------------------------------------- Both Ways with Tidal
p1 = px.make("Both", [1, 2, 3, 4, 5, 6])
lid = both.link(plex_id=p1)
L = sync(lid)
s1 = L["svcId"]
is_("linked: both sides the same", (px.rks(p1), td.ns(s1)), ([1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 6]))
base0 = [list(x) for x in L["base"]]

r = add(p1, 50, after="3", index=3)
is_("a Tidal song not in the library: waits, Tidarr asked for it", (bool(r.get("waiting")), asked[-1], waiting(p1)), (True, ["1050"], [50]))
is_("...Plex not touched", px.rks(p1), [1, 2, 3, 4, 5, 6])
try:
    add(p1, 50, after="3", index=3)
    is_("asked for twice: refused", "no error", "409")
except app.ApiError as e:
    is_("asked for twice: refused", (e.status, waiting(p1)), (409, [50]))

px.writes.clear(); td.writes.clear()
L = sync(lid)
is_("Both Ways while it waits: nothing written either side", (px.writes, td.writes), ([], []))
is_("...no hold, no error, the base as it was", (L["held"], L["error"], L["base"]), (None, None, base0))

arrive(50)
is_("downloaded: in the Plex playlist after the song it was put after", px.rks(p1), [1, 2, 3, 50, 4, 5, 6])
is_("...no longer waiting", waiting(p1), [])
L = sync(lid)
is_("Both Ways then: on Tidal at the same place", td.ns(s1), [1, 2, 3, 50, 4, 5, 6])
is_("...the base pairs it, nothing held", (["50", "1050"] in L["base"], L["held"], L["counts"]["removedPlex"],
                                           L["counts"]["removedService"]), (True, None, 0, 0))

# ---------------------------------------------------------------- arriving as a song the playlist has already
r = add(p1, 52, after=None, index=0)
is_("waiting for the start of the playlist", waiting(p1), [52])
px.lists[p1]["items"].append(px._item("52"))                # (it went in another way meanwhile)
arrive(52)
is_("already in it when it arrives: not put in twice", px.rks(p1).count(52), 1)
is_("...and let go", waiting(p1), [])
r = add(p1, 52)
is_("one the library has, already in the playlist: nothing added", (r.get("already"), px.rks(p1).count(52)), (True, 1))
sync(lid)

# ---------------------------------------------------------------- the place kept
p2 = px.make("Places", [1, 2, 3, 4])
add(p2, 53)                                                  # (to the end)
add(p2, 54)                                                  # (to the end, after 53 which is still waiting)
is_("two to the end, one after the other: the second after the first", [x["after"] for x in W.for_playlist(p2)], ["4", "t:1053"])
arrive(54)
is_("the second arrives first: after the last song", px.rks(p2), [1, 2, 3, 4, 54])
arrive(53)
is_("...then the first: before it, as they were put", px.rks(p2), [1, 2, 3, 4, 53, 54])
add(p2, 55, after="2", index=2)
px.lists[p2]["items"] = [x for x in px.lists[p2]["items"] if x[1] != "2"]   # (its song taken out meanwhile)
arrive(55)
is_("its song gone: at the place it was put", px.rks(p2), [1, 3, 55, 4, 53, 54])

# one the library has already: straight in, at the place asked
p3 = px.make("Straight", [1, 2, 3])
r = add(p3, 7, after="1", index=1)
is_("in the library already: put in at once, at its place", (r.get("added"), px.rks(p3), waiting(p3)), (True, [1, 7, 2, 3], []))

# ---------------------------------------------------------------- a copy to Tidal (Plex the master)
LIB.pop(56, None); LIB.pop(57, None); relib()
p4 = px.make("Copy Up", [1, 2, 3, 4])
svc.save(playlists=[p4])
svc.backup.sync([p4])
t4 = svc.backup.state["playlists"][p4]["tidalId"]
add(p4, 56, after="2", index=2)
td.writes.clear()
svc.backup.sync([p4])
is_("a copy to Tidal while it waits: untouched", (td.ns(t4), td.writes), ([1, 2, 3, 4], []))
arrive(56)
svc.backup.sync([p4])
is_("...then it gets it, at the same place", (px.rks(p4), td.ns(t4)), ([1, 2, 56, 3, 4], [1, 2, 56, 3, 4]))

# ---------------------------------------------------------------- brought back from Tidal (Tidal the master)
b1 = td.make("From Tidal", [8, 9])
svc.save(fromService=[b1])
svc.down._sync([b1])
svc.down.save()
pb = svc.down.state["playlists"][b1]["plexId"]
try:
    add(pb, 57)
    is_("one brought back from Tidal: refused", "no error", "400")
except app.ApiError as e:
    is_("one brought back from Tidal: refused, saying to add it on Tidal", (e.status, "add the song to it on Tidal" in str(e), waiting(pb)),
        (400, True, []))
is_("...and nothing downloaded for it", asked[-1] != ["1057"], True)

# ---------------------------------------------------------------- who may
allowed.discard("tidal.download")
p5 = px.make("No Downloads", [1])
try:
    add(p5, 57)
    is_("without the download grant: refused", "no error", "403")
except app.ApiError as e:
    is_("without the download grant: refused, nothing waiting", (e.status, waiting(p5)), (403, []))
allowed.add("tidal.download")

# a sync going: it waits for the next minute
add(p5, 57)
svc.syncing = True
arrive(57)
is_("a sync going when it arrives: not put in yet", (px.rks(p5), waiting(p5)), ([1], [57]))
svc.syncing = False
W.tick()
is_("...the next minute, it is", (px.rks(p5), waiting(p5)), ([1, 57], []))

# shared with them to listen to only, by the time it arrives: kept waiting with why, not written
LIB.pop(58, None); relib()
p6 = px.make("Shared", [1, 2])
add(p6, 58)
_real_shares = app.shares
app.shares = type("S", (), {"mode": staticmethod(lambda pid, uid: "read"), "owner": staticmethod(lambda pid: "someone")})()
arrive(58)
is_("shared to listen to only now: not written, kept with why", (px.rks(p6), waiting(p6), "listen" in (W.for_playlist(p6)[0]["error"] or "")),
    ([1, 2], [58], True))
app.shares = type("S", (), {"mode": staticmethod(lambda pid, uid: "edit"), "owner": staticmethod(lambda pid: "someone")})()
who = []
app.plex_for = lambda uid: (who.append(uid), px)[1]
W.tick(force=True)
is_("shared to change: written as its owner", (px.rks(p6), waiting(p6), who[-1]), ([1, 2, 58], [], "someone"))
# added while it was shared with them, and not shared any more when it arrives: kept waiting with why (audit 2026-11-29)
LIB.pop(54, None); relib()
p6b = px.make("Was Shared", [1, 2])
add(p6b, 54)
app.shares = type("S", (), {"mode": staticmethod(lambda pid, uid: None), "owner": staticmethod(lambda pid: None)})()
arrive(54)
is_("not shared with them any more: not written, kept with why",
    (px.rks(p6b), waiting(p6b), "any more" in (W.for_playlist(p6b)[0]["error"] or "")), ([1, 2], [54], True))
asked = []
app.plex_for = lambda uid: (asked.append(uid), px)[1]
W.tick()
is_("...not asked about again the next minute", asked, [])
W.items[-1]["at"] = time.time() - tidalwait.WAIT - 10
W.tick(force=True)
is_("...kept however long it has waited (its owner can see it and remove it)", (waiting(p6b), W.for_playlist(p6b)[0].get("late")), ([54], True))
# shared with them again: in, without waiting for the library to be read again
app.shares = type("S", (), {"mode": staticmethod(lambda pid, uid: "edit"), "owner": staticmethod(lambda pid: "someone")})()
W.tick()
is_("shared again, a minute later: still held (asked every ten minutes, not every one)", waiting(p6b), [54])
W.held = {k: v - tidalwait.HOLD - 1 for k, v in W.held.items()}
W.tick()
is_("...and once that's up it goes in, the library not read again", (px.rks(p6b), waiting(p6b)), ([1, 2, 54], []))
# the share ended and the playlist deleted: its owner's Plex says it's gone, so it's let go; Plex not answering keeps it
LIB.pop(53, None); relib()
p6c = px.make("Was Shared Then Deleted", [1])
add(p6c, 53)
is_("one added through a share remembers whose playlist it is", W.items[-1].get("shared"), "someone")
app.shares = type("S", (), {"mode": staticmethod(lambda pid, uid: None), "owner": staticmethod(lambda pid: None)})()


def _plex_down(uid):
    raise app.PlexError("Plex isn't answering", 503)


app.plex_for = _plex_down
arrive(53)
is_("share ended, its owner's Plex not answering: kept", waiting(p6c), [53])
px.delete_playlist(p6c)
app.plex_for = lambda uid: px
W.tick(force=True)
is_("share ended and the playlist deleted: let go", waiting(p6c), [])
# one that isn't theirs to change any more doesn't keep the minute check going over the library (audit 2026-11-30,
# 16: every minute, for as long as it waited), and is still looked at again each HOLD
_none = app.shares
LIB.pop(53, None); relib()
app.shares = type("S", (), {"mode": staticmethod(lambda pid, uid: "edit"), "owner": staticmethod(lambda pid: "someone")})()
p6d = px.make("Was Shared, Then Its Owner Left", [1])
add(p6d, 53)
app.shares = _none
arrive(53)
is_("share ended, the song arrived: kept, and held", (waiting(p6d), list(W.held)), ([53], [W.for_playlist(p6d)[0]["id"]]))
looks = []
_real_in = app.tidal_in_library
app.tidal_in_library = lambda lib, t: (looks.append(t.get("tid")), _real_in(lib, t))[1]
W.tick()
is_("...the next minute the library isn't gone over for it again", (looks, W.seen == app._lib["loadedAt"]), ([], True))
W.held = {k: v - tidalwait.HOLD - 1 for k, v in W.held.items()}
W.tick()
is_("...once HOLD is up it's looked at again, once, and still kept", (len(looks), waiting(p6d)), (1, [53]))
W.tick()
is_("...and not the minute after that", len(looks), 1)


# Its owner's sign-in here has ended (app.plex_for's 401: it says that for a sign-in it couldn't read just now, and
# for a music library added that isn't shared with them yet, as well as for someone the server is no longer shared
# with): kept, and looked at again each HOLD. Let go only once plex.tv's own list says the server isn't shared with
# them at all (app.person_gone): then nobody is left who could see it or remove it. The first try let go on any 401.
def _owner_left(uid):
    app.users.remove(uid)       # (as the real plex_for does before it says so)
    raise app.ApiError(401, "Your access to this Plex server has ended. Sign in again.")


def _later():
    W.held = {k: v - tidalwait.HOLD - 1 for k, v in W.held.items()}
    W.tick()


unshared, asked_gone = [], []
app.person_gone = lambda uid, names: (asked_gone.append((uid, list(names or []))), uid in unshared and bool(names))[1]
app.users.save("someone", "Some One", None, "stand-in", username="someone1")
app.plex_for = _owner_left
_later()
is_("share ended and its owner's sign-in here has ended: kept", waiting(p6d), [53])
is_("...who they are is kept from before they were signed out, to know them by", (W.state["names"].get("someone"), asked_gone[-1]),
    (["some one", "someone1"], ("someone", ["some one", "someone1"])))
_later()
is_("...still kept at the next look, and the one after", waiting(p6d), [53])
app.users.save("someone", "Some One", None, "stand-in", username="someone1")
app.plex_for, app.shares = (lambda uid: px), type("S", (), {"mode": staticmethod(lambda pid, uid: "edit"), "owner": staticmethod(lambda pid: "someone")})()
_later()
is_("...and it goes in once they're signed in again and it's shared again", (px.rks(p6d), waiting(p6d)), ([1, 53], []))
# the server no longer shared with them at all
LIB.pop(53, None); relib()
p6f = px.make("Was Shared, Then Unshared", [1])
add(p6f, 53)
app.shares = _none
arrive(53)
app.plex_for = _owner_left
unshared.append("someone")
_later()
is_("share ended and the server no longer shared with its owner at all: let go", waiting(p6f), [])
W.tick()
is_("...and nothing is kept of ones that have left", W.held, {})
app.tidal_in_library = _real_in
# (the same for their own playlist, when they are the one: kept while only signed out, let go once unshared)
LIB.pop(53, None); relib()
app.shares, app.plex_for = _real_shares, lambda uid: px
app.users.save("plex:9", "Nine", None, "stand-in")
p6e = px.make("Their Own", [1])
app.tidal_wait_add("plex:9", px, p6e, {"id": "1053"})
app.plex_for = _owner_left
arrive(53)
is_("their own playlist, their sign-in here ended: kept, saying so",
    (waiting(p6e), "signed in" in (W.for_playlist(p6e)[0]["error"] or "")), ([53], True))
unshared.append("plex:9")
_later()
is_("...the server no longer shared with them at all: let go", waiting(p6e), [])
# a playlist deleted while its song never arrives: its waiting songs are dropped when its owner's Plex says it's gone
# (they waited for good, where nobody could open the playlist to remove them)
LIB.pop(53, None); relib()
app.plex_for = lambda uid: px
p6g, p6h = px.make("Deleted, Never Arrives", [1]), px.make("Still There", [1])
add(p6g, 53)
add(p6h, 53)
px.delete_playlist(p6g)
is_("a song added to their own playlist says so outright", W.for_playlist(p6g)[0].get("shared"), False)


def _look(later=False):
    if later:
        W.gone = {k: v - tidalwait.HOLD - 1 for k, v in W.gone.items()}
    W.looked = 0
    W.tick()


_look()
is_("its playlist deleted, the song not arrived: not dropped on one 'not there' alone", (waiting(p6g), waiting(p6h)), ([53], [53]))
_look()
is_("...nor on a second straight after", waiting(p6g), [53])
app.plex_for = _plex_down
_look(True)
is_("...Plex not answering between the two: nothing dropped, and the count starts again", (waiting(p6g), waiting(p6h), W.gone), ([53], [53], {}))
app.plex_for = lambda uid: px
_look()
_look(True)
is_("...said twice, HOLD apart: dropped; one whose playlist is there stays", (waiting(p6g), waiting(p6h)), ([], [53]))
W.remove(W.for_playlist(p6h)[0]["id"], p6h)
# The second review's case (30 Nov): a song from before whose playlist it was got kept (no "shared" at all), added
# through a share that has since ended. The adder's own Plex has no such playlist - and that was read as "gone", and
# every song waiting for the playlist was dropped, its owner's included, though the playlist is there. Whose it is
# isn't known from such a song, so nothing is dropped on its account, however often the adder's Plex says "not there".
LIB.pop(53, None); LIB.pop(54, None); relib()
p6i = px.make("Somebody's, Once Shared With An Adder", [1])


class _AddersPlex:
    def playlist(self, pid):
        raise app.PlexError("Not found", 404)


app.plex_for = lambda uid: _AddersPlex() if uid == "adder" else px
app.shares = _none                      # (the share has ended)
old_one = {"id": "old-adders", "uid": "adder", "pid": p6i, "tid": "1053", "title": "t", "artist": "a", "album": "b", "duration": 1,
           "after": None, "index": 0, "at": time.time(), "error": None}
W.state["items"].append(dict(old_one))
for _ in range(3):
    _look(True)
is_("an old song with no word of whose playlist it is, its adder's Plex saying 'not there': kept", waiting(p6i), [53])
W.state["items"].append({**old_one, "id": "owners-own", "uid": ME, "tid": "1054", "shared": False})
for _ in range(3):
    _look(True)
is_("...and so is the owner's own song waiting for it (the playlist is there)", sorted(waiting(p6i)), [53, 54])
px.delete_playlist(p6i)
_look()
_look(True)
is_("...the playlist really deleted: dropped on its OWNER's Plex saying so, twice", waiting(p6i), [])
app.plex_for, app.shares = (lambda uid: px), _real_shares
W.held.clear()
app.shares, app.plex_for = _real_shares, lambda uid: px

# ---------------------------------------------------------------- late, and taken away
LIB.pop(59, None); relib()
add(p5, 59)
x = W.items[-1]
x["at"] = time.time() - tidalwait.WAIT - 10
W.tick()
is_("not in after two days: marked late, kept", (waiting(p5), W.for_playlist(p5)[0].get("late")), ([59], True))
W.remove(x["id"], p5)
is_("Remove lets it go", waiting(p5), [])
arrive(59)
is_("...and it isn't put in when it does arrive", px.rks(p5), [1, 57])

# the playlist deleted meanwhile: let go, nothing made
LIB.pop(60, None); relib()
p7 = px.make("Gone", [1])
add(p7, 60)
px.delete_playlist(p7)
arrive(60)
is_("its playlist deleted: let go, nothing made", (waiting(p7), p7 in px.lists), ([], False))

# kept across a restart
LIB.pop(55, None); relib()
p8 = px.make("Restart", [1])
add(p8, 55)
again = tidalwait.TidalWait(W.path)
is_("kept in its file across a restart", [x["tid"] for x in again.for_playlist(p8)], ["1055"])

# ---------------------------------------------------------------- YouTube Music songs (app.ytm_wait_add, 2026-11-28)
# (downloaded with yt-dlp instead of Tidarr: a stand-in downloader; matched as the Tidal ones are)
ytq = []


class FakeYtdl:
    fail = None

    def request(self, songs, again=False, look=False):
        if self.fail:
            raise app.ytdl.DownloadError(self.fail, 409)
        ytq.append([t["id"] for t in songs])
        return {"queued": len(songs), "already": 0, "states": {}}

    def state_of(self, vid):
        return {"state": "failed", "error": "Video unavailable"} if vid == "ytBroken001" else None


app._ytdl = FakeYtdl()
app.ytdl_job = lambda: app._ytdl
app._ytm_find = type("F", (), {"details": staticmethod(lambda t: {**t, "year": 2025, "number": 3})})()


def yt(n, vid=None):
    return {"id": vid or f"ytSong{n:05d}", "image": "https://example.invalid/x.jpg", **{k: song(n)[k] for k in ("title", "artist", "album")},
            "duration": song(n)["duration"]}


def yadd(pid, n, vid=None, **where):
    return app.ytm_wait_add(ME, px, pid, {"song": yt(n, vid), **where})


try:
    yadd(p8, 61)
    is_("YouTube Music: not allowed to download, refused", "no error", "403")
except app.ApiError as e:
    is_("YouTube Music: not allowed to download, refused", (e.status, ytq), (403, []))
allowed |= {"ytm.search", "ytm.download"}
for n in (61, 62, 63):
    LIB.pop(n, None)
relib()
p9 = px.make("From YouTube Music", [1, 2, 3])
r = yadd(p9, 61, after="1", index=1)
is_("a YouTube Music song not in the library: waits, yt-dlp asked for it", (bool(r.get("waiting")), ytq[-1], [x["tid"] for x in W.for_playlist(p9)]),
    (True, ["ytSong00061"], ["y:ytSong00061"]))
is_("...Plex not touched", px.rks(p9), [1, 2, 3])
yadd(p9, 62)                                                  # (to the end)
is_("...the next to the end goes after any Tidal or YouTube Music one waiting", [x["after"] for x in W.for_playlist(p9)], ["1", "t:y:ytSong00061"])
try:
    yadd(p9, 61)
    is_("asked for twice: refused", "no error", "409")
except app.ApiError as e:
    is_("asked for twice: refused", e.status, 409)
arrive(62)
is_("the second arrives first: where the first was put (it goes after that one)", px.rks(p9), [1, 62, 2, 3])
arrive(61)
is_("...then the first: after the song it was put after, before the second", px.rks(p9), [1, 61, 62, 2, 3])
is_("...none waiting", W.for_playlist(p9), [])
r = yadd(p9, 2)
is_("one the library has, already in the playlist: nothing added, nothing downloaded", (r.get("already"), len(ytq)), (True, 2))
r = yadd(p9, 4, after="t:y:ytSong00061", index=2)
is_("one the library has: in now, after the one that came in", (r.get("added"), px.rks(p9), len(ytq)), (True, [1, 61, 4, 62, 2, 3], 2))
app._ytdl.fail = "yt-dlp isn't installed yet"
try:
    yadd(p9, 63)
    is_("yt-dlp can't take it: refused, not left waiting", "no error", "409")
except app.ApiError as e:
    is_("yt-dlp can't take it: refused, not left waiting", (e.status, W.for_playlist(p9)), (409, []))
app._ytdl.fail = None
yadd(p9, 63, vid="ytBroken001")
is_("its download failed: the playlist's page says why", app.waiting_public(W.for_playlist(p9))[0]["error"], "Couldn't download it: Video unavailable")
for bad_song in ({"id": "nope"}, {"id": "ytSong00064", "title": ""}, "x"):
    try:
        app.ytm_wait_add(ME, px, p9, {"song": bad_song})
        is_(f"not a song ({bad_song!r}): refused", "no error", "400")
    except app.ApiError as e:
        is_(f"not a song ({bad_song!r}): refused", e.status, 400)
try:
    yadd(p9, 63, after="t:y:<script>")
    is_("a made-up place: refused", "no error", "400")
except app.ApiError as e:
    is_("a made-up place: refused", e.status, 400)
W.remove(W.for_playlist(p9)[0]["id"], p9)

# Both Ways once more over everything: still nothing held, nothing lost
L = sync(lid)
is_("Both Ways at the end: no hold, both sides the same", (L["held"], px.rks(p1), td.ns(s1)),
    (None, [1, 2, 3, 50, 4, 5, 6, 52], [1, 2, 3, 50, 4, 5, 6, 52]))

for b in bad:
    print("FAIL", b)
print("tidal waiting:", "all passed" if not bad else f"{len(bad)} failed")
sys.exit(1 if bad else 0)
