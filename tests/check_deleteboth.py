r"""Offline: deleting a playlist on both sides (2026-12-18, the owner's ask): musicservices.Service.delete_synced and
app.py's /api/playlists/delete with "services".

Stand-ins only: no network, no real Plex or services. The real Service.sync_of and delete_synced run on a stand-in
service (its playlists, its one-way and Both Ways records), and the real route on a stand-in request.

What it checks: how a Plex playlist syncs is found each way (copy, To Plex, Both Ways); the service's playlist is
deleted and the sync stopped, the rest of its records kept; one already gone on the service counts as deleted; a sync
running refuses, nothing changed; a service that can't delete leaves the sync as it was; YouTube Music through the app
on their own computer is refused (that app never deletes); the route deletes on the services before Plex, refuses
services not theirs, and leaves the Plex playlist when a service fails, saying which were done.
"""
import os
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
import musicservices  # noqa: E402
import tidal  # noqa: E402
from plex import PlexError  # noqa: E402

bad, passed = [], 0


def ok(cond, what):
    global passed
    if cond:
        passed += 1
    else:
        bad.append(what)


class FakeClient:
    def __init__(self):
        self.lists, self.deleted, self.fail = {"T1", "T2", "T9", "Y1", "S5"}, [], None

    def delete_playlist(self, sid):
        if self.fail:
            raise tidal.TidalError(self.fail[0], self.fail[1])
        if sid not in self.lists:
            raise tidal.TidalError("Not found", 404)
        self.lists.discard(sid)
        self.deleted.append(sid)


class FakeBoth:
    def __init__(self, svc):
        self.svc, self._run_lock, self.running = svc, threading.Lock(), False
        self.links = {"L1": {"plexId": "30", "svcId": "T9", "name": "Both"}, "L2": {"plexId": "31", "svcId": "T2"}}
        self.unlinked = []

    def unlink(self, lid, then=None, origin=None, claimed=False):
        assert claimed and self.svc.syncing, "unlinked while held"
        self.links.pop(lid)
        self.unlinked.append(lid)


class FakeBackup:
    def __init__(self):
        self._lock, self.running, self.saved = threading.Lock(), False, 0
        self.state = {"playlists": {"10": {"tidalId": "T1"}, "11": {"tidalId": "T7"}, "12": {}}}

    def save(self):
        self.saved += 1


class FakeDown:
    running = False

    def __init__(self):
        self.state = {"playlists": {"Y1": {"plexId": "20"}, "Y2": {"plexId": "21"}, "Y3": {"plexId": "22"}}}
        self._lock, self.saved = threading.RLock(), 0

    def save(self):
        self.saved += 1


class FakeSvc:
    name, key, all_running = "Tidal", "tidal", False
    sync_of = musicservices.Service.sync_of
    delete_synced = musicservices.Service.delete_synced
    _unsync = musicservices.Service._unsync
    one_side_gone = musicservices.Service.one_side_gone
    stop_synced = musicservices.Service.stop_synced
    uid = None

    def __init__(self):
        self.td, self.syncing, self._sync_lock, self.cache = FakeClient(), False, threading.Lock(), {"at": 5}
        self.config = {"playlists": ["10", "11", "12"], "fromService": ["Y1", "Y2"]}
        self.backup, self.down = FakeBackup(), FakeDown()
        self.both = FakeBoth(self)

    def cfg(self):
        return dict(self.config)

    def save(self, **c):
        self.config.update(c)

    def connect(self):
        return self.td


s = FakeSvc()
# ---- how it syncs
ok(s.sync_of("10") == ("copy", "10", "T1"), "a copy: its Tidal playlist")
ok(s.sync_of("12") == ("copy", "12", None), "a copy not made yet: no Tidal playlist")
ok(s.sync_of("20") == ("back", "Y1", "Y1"), "brought back: the service's playlist")
ok(s.sync_of("22") is None, "brought back once, no longer chosen: not synced")
ok(s.sync_of("30") == ("both", "L1", "T9"), "Both Ways: its link")
ok(s.sync_of("99") is None, "not synced")

# ---- deleting each way
s.delete_synced("10")
ok(s.td.deleted == ["T1"] and s.config["playlists"] == ["11", "12"] and "10" not in s.backup.state["playlists"]
   and "11" in s.backup.state["playlists"] and s.cache["at"] == 0, "a copy: deleted on Tidal, no longer copied, the others kept")
ok(not s.syncing, "the service let go afterwards")
s.delete_synced("20")
ok(s.td.deleted[-1] == "Y1" and s.config["fromService"] == ["Y2"], "To Plex: its playlist deleted, no longer brought back, the other kept")
s.delete_synced("30")
ok(s.td.deleted[-1] == "T9" and s.both.unlinked == ["L1"] and "L2" in s.both.links, "Both Ways: deleted on Tidal and unlinked, held meanwhile")
s.delete_synced("12")
ok(s.td.deleted[-1] == "T9" and s.config["playlists"] == ["11"], "a copy not made yet: nothing to delete, no longer copied")
s.delete_synced("11")
ok("11" not in s.config["playlists"], "already gone from Tidal (404): taken as deleted, no longer copied")
try:
    s.delete_synced("99")
    ok(False, "not synced: refused")
except app.ApiError as e:
    ok(e.status == 400, "not synced: refused")

# ---- refused, nothing changed
s.syncing = True
try:
    s.delete_synced("31")
    ok(False, "a sync running: refused")
except app.ApiError as e:
    ok(e.status == 409 and "L2" in s.both.links and "T2" in s.td.lists, "a sync running: refused, nothing changed")
s.syncing = False
s.td.fail = ("Forbidden", 403)
try:
    s.delete_synced("31")
    ok(False, "the service refusing: said")
except app.ApiError as e:
    ok(e.status == 502 and "Forbidden" in str(e) and "L2" in s.both.links and not s.syncing, "the service refusing: said, still synced, let go")
s.td.fail = None

# ---- deleted on one side only: no longer synced, nothing deleted (2026-12-18, the owner's ask: "If I delete on one
# side only - the sync should set itself to not synced")
s = FakeSvc()
ok(s.stop_synced("10") and "10" not in s.config["playlists"] and "10" not in s.backup.state["playlists"] and s.td.deleted == [],
   "unticked, a copy: no longer copied, nothing deleted on Tidal")
ok(s.stop_synced("21") and s.config["fromService"] == ["Y1"] and "Y2" not in s.down.state["playlists"] and s.td.deleted == [],
   "unticked, brought back: no longer brought back, nothing deleted")
ok(s.stop_synced("99") is False, "not synced: nothing to do")
s.syncing = True
ok(s.stop_synced("30") is False and "L1" in s.both.links, "a sync running: left for it (it finds the Plex playlist gone itself)")
s.syncing = False
ok(s.stop_synced("30") and "L1" not in s.both.links and s.td.deleted == [], "unticked, Both Ways: unlinked, nothing deleted")
s = FakeSvc()
s.syncing = True                    # (as a sync calls it: holding the service)
s.one_side_gone(("copy", "11", "T7"), "service", "Copied")
s.one_side_gone(("back", "Y1", "Y1"), "plex", "Brought")
s.one_side_gone(("both", "L2", "T2"), "service", "Both 2")
ok(("11" not in s.config["playlists"], s.config["fromService"], "L2" in s.both.links, s.td.deleted) == (True, ["Y2"], False, []),
   "a sync finding one side deleted: each way no longer synced, nothing deleted")
s.syncing = False

# ---- YouTube Music through their own computer: never
y = musicservices.YTMusicService.__new__(musicservices.YTMusicService)
y.upload_way = lambda: "pc"
try:
    y.delete_synced("10")
    ok(False, "YouTube Music on their own computer: refused")
except app.ApiError as e:
    ok(e.status == 409 and "yourself" in str(e), "YouTube Music on their own computer: refused, told to delete it there")


# ---- the route
class FakePlex:
    def __init__(self):
        self.lists, self.deleted = {"31": "Both 2", "40": "Plain"}, []

    def playlist(self, pid):
        if pid not in self.lists:
            raise PlexError("Not found", 404)
        return {"id": pid, "title": self.lists[pid], "smart": False}

    def playlist_items(self, pid):
        return []

    def delete_playlist(self, pid):
        self.deleted.append(pid)
        self.lists.pop(pid)


order = []


class OrderSvc:
    # (what app.delete_both_check reads before anything's deleted: audit 18 Dec)
    syncing = all_running = False
    backup, down, both = FakeBackup(), None, None

    def __init__(self, name, fail=None, synced=True, signed=True, copied=True):
        self.name, self.fail, self.key, self.synced = name, fail, {"YouTube Music": "ytm"}.get(name, name.lower()), synced
        self.signed, self.copied = signed, copied

    def signed_in(self):
        return self.signed

    def sync_of(self, pid):
        return ("copy", pid, "X" if self.copied else None) if self.synced else None

    def stop_synced(self, pid):
        order.append(self.name + " stopped")
        return True

    def delete_synced(self, pid):
        if self.fail:
            raise app.ApiError(502, self.fail)
        order.append(self.name)


px = FakePlex()
app.snapshot = lambda title, items, reason, folder=None: "snap.csv"
app.snapshot_dir = lambda uid: "x"
app.shown_path = lambda p, uid: p
real_dp = app.delete_playlist
app.delete_playlist = lambda plex, pid, folder=None: (order.append("plex"), real_dp(plex, pid, folder))[1]


class Req:
    owner, uid = True, app.OWNER

    def __init__(self, body, svcs):
        self.body, self.svcs, self.sent = body, svcs, None

    def _body(self):
        return self.body

    def _pl(self, pid, write=False):
        return px

    _synced_services = app.Handler._synced_services

    def _own_service(self, k):
        if k not in self.svcs:
            raise app.ApiError(403, f"The owner hasn't let you sync with {k}")
        return self.svcs[k]

    def _send(self, code, data):
        self.sent = (code, data)


def route(body, svcs):
    r = Req(body, svcs)
    app.Handler._api_playlist_delete(r, "/api/playlists/delete", {}, None)
    return r.sent


def finished(sent, most=10, uid=None):
    """A job's answer (202): followed till it's over, as the page does; the job as GET /api/playlists/delete/<id> gives it."""
    ok(sent[0] == 202 and sent[1].get("job"), "with services: a job, answered at once (202)")
    r = Req({}, {})
    r.uid = uid or r.uid
    m = app.re.fullmatch(r"/api/playlists/delete/([0-9a-f]{12})", f"/api/playlists/delete/{sent[1]['job']}")
    until = time.time() + most
    while time.time() < until:
        app.Handler._api_playlist_delete_job(r, "", {}, m)
        if r.sent[1]["state"] != "running":
            return r.sent[1]
        time.sleep(0.05)
    return r.sent[1]


order.clear()
j = finished(route({"playlistId": "31", "services": ["tidal", "ytm"]}, {"tidal": OrderSvc("Tidal"), "ytm": OrderSvc("YouTube Music")}))
ok(order == ["Tidal", "YouTube Music", "plex"] and j["state"] == "done" and px.deleted == ["31"] and j["snapshot"] == "snap.csv",
   "the services first, then Plex; done, with its snapshot")
ok("uid" not in j, "the job's answer doesn't carry whose it is")
order.clear()
j = finished(route({"playlistId": "40", "services": ["tidal", "ytm"]}, {"tidal": OrderSvc("Tidal"), "ytm": OrderSvc("YouTube Music", "Couldn't delete it on YouTube Music (403 Forbidden)")}))
ok(j["state"] == "failed" and j["error"].startswith("Deleted on Tidal, but couldn't delete it on YouTube Music (403 Forbidden)")
   and j["error"].endswith("The Plex playlist wasn't deleted") and "40" in px.lists, "a service failing: Plex kept, the reason and the ones done said")


class Boom(OrderSvc):
    def delete_synced(self, pid):
        raise ConnectionResetError("the connection was reset")   # (what the server's handler used to swallow unsaid)


order.clear()
j = finished(route({"playlistId": "40", "services": ["spotify"]}, {"spotify": Boom("Spotify")}))
ok(j["state"] == "failed" and "Couldn't delete it on Spotify (ConnectionResetError: the connection was reset)" in j["error"] and "40" in px.lists,
   "an unexpected error (a connection reset): said with its reason, Plex kept")


class Slow(OrderSvc):
    def delete_synced(self, pid):
        time.sleep(1.5)
        order.append(self.name)


app.SERVICE_DELETE_WAIT = 0.3
order.clear()
j = finished(route({"playlistId": "40", "services": ["spotify"]}, {"spotify": Slow("Spotify")}))
ok(j["state"] == "failed" and "didn't answer within" in j["error"] and "40" in px.lists, "a service too slow: said, Plex kept")
time.sleep(1.5)
app.SERVICE_DELETE_WAIT = 60
# (another person: not theirs to follow)
r = Req({}, {})
r.uid = "plex:1"
jid = next(iter(app.DELETE_JOBS))
try:
    app.Handler._api_playlist_delete_job(r, "", {}, app.re.fullmatch(r"/api/playlists/delete/([0-9a-f]{12})", f"/api/playlists/delete/{jid}"))
    ok(False, "someone else's delete: not shown")
except app.ApiError as e:
    ok(e.status == 404, "someone else's delete: not shown")
order.clear()
try:
    route({"playlistId": "40", "services": ["spotify"]}, {"tidal": OrderSvc("Tidal")})
    ok(False, "a service not theirs: refused")
except app.ApiError as e:
    ok(e.status == 403 and order == [] and "40" in px.lists, "a service not theirs: refused, nothing deleted")
try:
    route({"playlistId": "40", "services": ["myspace"]}, {})
    ok(False, "an unknown service: refused")
except app.ApiError as e:
    ok(e.status == 400 and "40" in px.lists, "an unknown service: refused")
try:
    route({"playlistId": "41", "services": ["tidal"]}, {"tidal": OrderSvc("Tidal")})
    ok(False, "a playlist not in Plex: refused first")
except (app.ApiError, PlexError):
    ok(order == [], "a playlist not in Plex: nothing deleted on the service")
order.clear()
got = route({"playlistId": "40"}, {})
ok(order == ["plex"] and got[0] == 200, "no services: deleted in Plex only, at once, as before")
px.lists.update({"50": "Two", "51": "Unticked"})
order.clear()
j = finished(route({"playlistId": "50", "services": ["tidal"]}, {"tidal": OrderSvc("Tidal"), "spotify": OrderSvc("Spotify"),
                                                                  "ytm": OrderSvc("YouTube Music", synced=False)}))
ok(j["state"] == "done" and order == ["Tidal", "plex", "Spotify stopped"], "one ticked, one not: deleted there, the other stops syncing after Plex")
order.clear()
got = route({"playlistId": "51", "services": []}, {"spotify": OrderSvc("Spotify")})
ok(got[0] == 200 and order == ["plex", "Spotify stopped"], "none ticked: deleted in Plex, and it stops syncing")

# ---- (audit 18 Dec, L2) what can be known beforehand is asked of EVERY ticked service before the first is deleted:
# Tidal's copy used to be deleted (no backup of it) and then YouTube Music refused what could never have worked
class OwnPc(OrderSvc):
    def own_pc(self):
        return True


def refused(what, second, status=409, word=""):
    px.lists["60"] = "Two services"
    order.clear()
    before = len(app.DELETE_JOBS)
    try:
        route({"playlistId": "60", "services": ["tidal", "ytm"]}, {"tidal": OrderSvc("Tidal"), "ytm": second})
        ok(False, what + ": refused before anything is deleted")
    except app.ApiError as e:
        ok(e.status == status and word in str(e) and str(e).endswith("Nothing was deleted") and order == []
           and "60" in px.lists and len(app.DELETE_JOBS) == before,
           f"{what}: refused before anything is deleted, Tidal's copy kept ({e.status} {e}; order {order})")


refused("YouTube Music through their own computer, ticked with Tidal", OwnPc("YouTube Music"), 409, "app on your computer")
busy = OrderSvc("YouTube Music")
busy.syncing = True
refused("a sync running on the second service", busy, 409, "sync is running")
refused("not signed in to the second service", OrderSvc("YouTube Music", signed=False), 409, "aren't signed in")
refused("not synced with the second service", OrderSvc("YouTube Music", synced=False), 400, "isn't synced")
order.clear()
j = finished(route({"playlistId": "60", "services": ["tidal", "ytm"]},
                   {"tidal": OrderSvc("Tidal"), "ytm": OrderSvc("YouTube Music", signed=False, copied=False)}))
ok(j["state"] == "done" and order == ["Tidal", "YouTube Music", "plex"],
   "signed out of a service it was never copied to: nothing to delete there, so it goes ahead (as delete_synced does)")

# ---- (audit 18 Dec, L14) services that aren't a list of names: a 400, not a 500
px.lists["61"] = "Odd"
for odd in ([["tidal"]], [{"tidal": 1}], "tidal", [5]):
    try:
        route({"playlistId": "61", "services": odd}, {"tidal": OrderSvc("Tidal")})
        ok(False, f"services {odd!r}: refused")
    except app.ApiError as e:
        ok(e.status == 400 and "61" in px.lists, f"services {odd!r}: a 400")
    except Exception as e:  # noqa: BLE001
        ok(False, f"services {odd!r}: a 400, not {type(e).__name__}")


# ---- (audit 18 Dec, L13) a job's error for someone who isn't the owner: Plex's and an exception's own words stay in
# the log, as _route has it; the owner still sees them
class Friend(Req):
    owner, uid = False, "plex:7"


def job_error(req_class, svcs, plex_fails=False):
    px.lists["62"] = "Friend's"
    was = px.delete_playlist
    if plex_fails:
        def no(pid):
            raise PlexError("DELETE /playlists/62 -> timed out")
        px.delete_playlist = no
    try:
        r = req_class({"playlistId": "62", "services": list(svcs)}, svcs)
        app.Handler._api_playlist_delete(r, "/api/playlists/delete", {}, None)
        return finished(r.sent, uid=r.uid)
    finally:
        time.sleep(0.1)
        px.delete_playlist = was


j = job_error(Friend, {"tidal": OrderSvc("Tidal")}, plex_fails=True)
ok(j["state"] == "failed" and "PlexError" not in j["error"] and "/playlists/" not in j["error"]
   and j["error"].startswith("Deleted on Tidal, but couldn't delete it in Plex just now (the owner can see why"),
   f"someone else's delete failing in Plex: told plainly, no request path ({j.get('error')})")
j = job_error(Req, {"tidal": OrderSvc("Tidal")}, plex_fails=True)
ok(j["state"] == "failed" and "PlexError: DELETE /playlists/62 -> timed out" in j["error"], "the owner's: Plex's own words, as before")
j = job_error(Friend, {"spotify": Boom("Spotify")})
ok(j["state"] == "failed" and "ConnectionResetError" not in j["error"] and "reset" not in j["error"]
   and "Couldn't delete it on Spotify (the owner can see why in the server's log)" in j["error"],
   f"someone else's delete, an unexpected error on a service: told plainly ({j.get('error')})")
j = job_error(Friend, {"tidal": OrderSvc("Tidal", "Couldn't delete it on Tidal (403 Forbidden)")})
ok(j["state"] == "failed" and "403 Forbidden" in j["error"], "...but the service's own refusal (an ApiError) is still theirs to read")

# ---- a playlist shared with them (even with full rights): only its owner deletes it. The real shares record, and the
# real _own_service for "a service not theirs" (the cases above use this check's stand-in for it)
app.shares._d["63"] = {"owner": app.OWNER, "with": {"plex:7": "full"}}
px.lists["63"] = "Shared"
order.clear()
try:
    route_as = Friend({"playlistId": "63", "services": ["tidal"]}, {"tidal": OrderSvc("Tidal")})
    app.Handler._api_playlist_delete(route_as, "/api/playlists/delete", {}, None)
    ok(False, "a playlist shared with them: refused")
except app.ApiError as e:
    ok(e.status == 403 and "only they can delete it" in str(e) and order == [] and "63" in px.lists,
       "a playlist shared with them (full rights): refused, nothing deleted anywhere")
app.shares._d.pop("63")


class RealOwn(Friend):
    _own_service = app.Handler._own_service


order.clear()
try:
    r = RealOwn({"playlistId": "63", "services": ["tidal"]}, {})
    app.Handler._api_playlist_delete(r, "/api/playlists/delete", {}, None)
    ok(False, "a service the owner hasn't allowed them (the real _own_service): refused")
except app.ApiError as e:
    ok(e.status == 403 and "hasn't let you sync with Tidal" in str(e) and "63" in px.lists and px.deleted.count("63") == 0,
       "a service the owner hasn't allowed them (the real _own_service): refused, nothing deleted")

# Spotify's own delete (18 Dec 2026): its February 2026 API took away the old unfollow (the first real try: 403), so
# DELETE /me/library?uris=spotify:playlist:<id> first, the old route only when the new one isn't there (404/405)
import io as _io
import urllib.error
import urllib.request
import spotify


def sp_calls(answers):
    sent = []

    def fake(req, timeout=None):
        sent.append((req.get_method(), req.full_url.replace(spotify.API, "")))
        code = answers.pop(0)
        if code != 200:
            raise urllib.error.HTTPError(req.full_url, code, "no", {}, _io.BytesIO(b"{}"))
        return _io.BytesIO(b"")
    was = urllib.request.urlopen
    urllib.request.urlopen = fake
    try:
        api = spotify.Spotify("cid", {"access": "a", "refresh": "r", "expires": time.time() + 3600}, lambda t: None)
        try:
            api.delete_playlist("2VOyAVEuwfejHGn1GbWef1")
            return sent, None
        except Exception as e:  # noqa: BLE001
            return sent, e
    finally:
        urllib.request.urlopen = was


sent, err = sp_calls([200])
ok(err is None and sent == [("DELETE", "/me/library?uris=spotify%3Aplaylist%3A2VOyAVEuwfejHGn1GbWef1")], "Spotify: deleted through /me/library, once")
sent, err = sp_calls([404, 200])
ok(err is None and [m for m, _ in sent] == ["DELETE", "DELETE"] and sent[1][1] == "/playlists/2VOyAVEuwfejHGn1GbWef1/followers",
   "Spotify: the old unfollow only when /me/library isn't there")
sent, err = sp_calls([403])
ok(err is not None and getattr(err, "status", None) == 403 and len(sent) == 1, "Spotify: a refusal said, nothing sent again")

for b in bad:
    print("FAIL ", b)
print(f"{passed} passed, {len(bad)} failed")
print("PASS  deleting a playlist on both sides" if not bad else "FAIL  deleting a playlist on both sides")
sys.exit(1 if bad else 0)
