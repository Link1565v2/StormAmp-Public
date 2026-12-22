"""Offline: fixes from the full audit of 20 Nov 2026 that no other check covers. Through a throwaway copy of the app on
a free port, with a temp data folder (tests/_isolate.py) and a stand-in for Plex: nothing real is read or written.

  - Owner PIN: off until set; once set, switching to the owner from someone else's sign-in needs it, wrong ones and
    too many tries refused; only the owner can set it, and changing it needs the old one.
  - A page still showing someone else (X-PPE-Uid) can't change anything (409).
  - jsonstore: a damaged file is set aside and the last good copy (.prev) read.
  - Share link previews end after PREVIEW_DAYS.
  - converted.py / remuxed.py: a file's lock is let go once nobody's using it.
  - party.at: a party not open to guests looks like no party to someone not signed in.
  - paths.clean: "/" stays "/".

    python tests\\run_all.py auditfix
"""
import errno
import http.client
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
import json
import os
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import auth as auth_mod  # noqa: E402
import converted  # noqa: E402
import jsonstore  # noqa: E402
import party as partymod  # noqa: E402
import paths  # noqa: E402
import remuxed  # noqa: E402
from auth import OWNER  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


class FakePlex:
    _token = "x"
    machine_id = "fake-machine"
    url = "http://127.0.0.1:9"

    def as_user(self, token):
        return self

    def __getattr__(self, name):
        def no(*a, **k):
            raise app.PlexError(f"not in this stand-in: {name}")
        return no


app.LAN = True
app.plex = FakePlex()
real_load = app._load_library
app._load_library = lambda force=False: None
FRIEND = "plex:77"
app.users.save(FRIEND, "Test Friend", None, "friend-token")
app._checked[FRIEND] = time.time() + 10 ** 6
srv = _isolate.serve(app)         # (bound on a port the system picks: no other program can take it first)


def call(method, path, body=None, cookies=None, headers=None, ip=None):
    h = {"Content-Type": "application/json", "X-PPE": "1", **(headers or {})}
    if cookies:
        h["Cookie"] = "; ".join(f"{k}={v}" for k, v in cookies.items())
    if ip:
        h["X-Real-IP"] = ip
    c = http.client.HTTPConnection("127.0.0.1", app.PORT, timeout=30)
    try:
        c.request(method, path, body=json.dumps(body or {}).encode() if method == "POST" else None, headers=h)
        r = c.getresponse()
        raw = r.read()
    finally:
        c.close()
    try:
        data = json.loads(raw) if raw[:1] == b"{" else {}
    except ValueError:
        data = {}
    return r.status, data


owner = app.auth.new_session(OWNER)
friend = app.auth.new_session(FRIEND)
oslot = app.profile_slot(OWNER)
C = auth_mod.COOKIE


def switch(pin=None, ip="10.9.0.1", as_tok=None):
    """The friend's device, where the owner is signed in too, switching to the owner."""
    tok = as_tok or friend
    return call("POST", "/api/profiles/switch", {"slot": oslot, **({"pin": pin} if pin is not None else {})},
                cookies={C: tok, app.PROFILE + oslot: owner, app.PROFILE + app.profile_slot(FRIEND): friend}, ip=ip)


# ---------------------------------------------------------------- Owner PIN
st, d = call("GET", "/api/owner-pin", cookies={C: owner})
check("Owner PIN: off to start with", (st, d.get("set")) == (200, False), (st, d))
st, d = switch()
check("...so switching to the owner needs none", st == 200, (st, d))
st, d = call("POST", "/api/owner-pin", {"pin": "1234"}, cookies={C: friend})
check("only the owner can set it", st == 403, (st, d))
st, d = call("POST", "/api/owner-pin", {"pin": "12"}, cookies={C: owner})
check("a PIN is 4 to 12 digits", st == 400, (st, d))
st, d = call("POST", "/api/owner-pin", {"pin": "4321"}, cookies={C: owner})
check("the owner sets one", (st, d.get("set")) == (200, True), (st, d))
check("...kept as a salted hash, never the PIN", "4321" not in json.dumps(app.auth.settings.get("ownerPin")), app.auth.settings.get("ownerPin"))
st, d = switch()
check("switching to the owner now asks for it", (st, d.get("pin")) == (403, True), (st, d))
st, d = switch("0000")
check("...a wrong one is refused", (st, d.get("pin")) == (403, True), (st, d))
st, d = switch("4321")
check("...the right one switches", st == 200 and (d.get("user") or {}).get("id") == OWNER, (st, d))
st, d = switch(as_tok=owner)
check("the owner switching to themself needs none", st == 200, (st, d))
for _ in range(6):
    st, d = switch("9999", ip="10.9.0.2")
check("too many tries from one address: 429", st == 429, (st, d))
st, d = switch("4321", ip="10.9.0.2")
check("...even with the right one, for a while", st == 429, (st, d))
app._owner_pin_tries.clear()              # (15 minutes later)
st, d = switch("4321")
check("...till the wait is over", st == 200, (st, d))
app._owner_pin_tries.clear()
st, d = call("POST", "/api/owner-pin", {"pin": "5555", "current": "1111"}, cookies={C: owner}, ip="10.9.0.4")
check("changing it needs the current one", st == 403 and app.owner_pin_ok("4321"), (st, d))
st, d = call("POST", "/api/owner-pin", {"pin": "", "current": "4321"}, cookies={C: owner}, ip="10.9.0.4")
check("an empty new PIN with the current one turns it off", (st, d.get("set")) == (200, False) and not app.owner_pin_set(), (st, d))

# ---------------------------------------------------------------- a page showing someone else
st, d = call("POST", "/api/sessions/end", {}, cookies={C: friend}, headers={"X-PPE-Uid": OWNER})
check("a change from a page that started as someone else: 409", st == 409, (st, d))
st, d = call("POST", "/api/sessions/end", {}, cookies={C: friend}, headers={"X-PPE-Uid": FRIEND})
check("...the same person's goes through to the route", st != 409, (st, d))
st, d = call("GET", "/api/sessions", cookies={C: friend}, headers={"X-PPE-Uid": OWNER})
check("...and reading is never refused for it", st == 200, (st, d))

# ---------------------------------------------------------------- jsonstore
tmp = tempfile.mkdtemp(prefix="stormamp-auditfix-")
f = os.path.join(tmp, "x.json")
jsonstore.save(f, {"n": 1})
jsonstore.save(f, {"n": 2})
check("jsonstore: the copy before is kept", jsonstore.load(f + ".prev", None) == {"n": 1})
with open(f, "w", encoding="utf-8") as fh:
    fh.write('{"n": 2')                    # (half written)
got = jsonstore.load(f, {})
check("a damaged file: the last good copy is read", got == {"n": 1}, got)
check("...and the damaged one set aside", any(n.startswith("x.json.damaged-") for n in os.listdir(tmp)), os.listdir(tmp))
check("a missing file: the default", jsonstore.load(os.path.join(tmp, "none.json"), {"d": 1}) == {"d": 1})

# ---------------------------------------------------------------- share link previews
lp = app.LinkPreviews(os.path.join(tmp, "previews.json"))
lp.add("album", "1")
check("a shared album's preview shows", lp.has("album", "1"))
lp._d["album:1"] = time.time() - (app.LinkPreviews.PREVIEW_DAYS + 1) * 86400
check("...and stops after a year", not lp.has("album", "1"))
with open(os.path.join(tmp, "old.json"), "w", encoding="utf-8") as fh:
    json.dump(["song:5"], fh)
check("the old list form still reads", app.LinkPreviews(os.path.join(tmp, "old.json")).has("song", "5"))

# ---------------------------------------------------------------- per-file locks
for m in (converted, remuxed):
    with m._lock("a"):
        busy = "a" in m._locks
    check(f"{m.__name__}: a file's lock is there while it's used, and let go after", busy and "a" not in m._locks, m._locks)

# ---------------------------------------------------------------- parties
pp = partymod.Parties()
p = pp.start("u9", "Jo", "d9", "Kitchen", "Quiet One", "server")
for signed_in, want in ((False, 404), (True, 403)):
    try:
        pp.at(p["code"], signed_in)
        got = 200
    except partymod.PartyError as e:
        got = e.status
    check(f"a party not open to guests, asked about {'signed in' if signed_in else 'by someone not signed in'}: {want}", got == want, got)

# ---------------------------------------------------------------- paths
check('paths.clean("/") stays "/"', paths.clean("/") == "/", paths.clean("/"))

# ---------------------------------------------------------------- follow-up audit, 20 Nov 2026
import queues as queuesmod  # noqa: E402
import shares as sharesmod  # noqa: E402

# shares let go for another server don't come back from the copy before, or stay if no copy could be kept
sp = os.path.join(tmp, "shares.json")
with open(sp, "w", encoding="utf-8") as fh:
    json.dump({"5": {"owner": "owner", "with": {"plex:77": "read"}}}, fh)
sh = sharesmod.Shares(sp)
sh.bind("test", legacy_machine="test")
sh._save()
sh._save()
check("shares: there's a copy before to begin with", os.path.exists(sp + ".prev") and sh.owner("5") == "owner")
keep, jsonstore.keep_aside = jsonstore.keep_aside, lambda p, why: (_ for _ in ()).throw(OSError("disk full"))
try:
    sh.forget_plex("server-test")
finally:
    jsonstore.keep_aside = keep
check("another server: shares let go even when no copy could be kept", sh.owner("5") is None)
check("...and the copy before goes too", not os.path.exists(sp + ".prev"))
os.remove(sp)
check("...so a lost file later doesn't bring them back", sharesmod.Shares(sp).owner("5") is None)

# a kept queue: the page says how many of the device's own songs it left out
qs = queuesmod.Queues(os.path.join(tmp, "queues.json"))
h = qs.keep(OWNER, {"tracks": [{"ratingKey": "1", "title": "A"}, {"ratingKey": "2", "title": "B"}], "index": 0, "left": 1,
                    "from": "On This Phone", "why": "replaced"})
check("a queue's left-out count as the page says it", (h.get("left"), h.get("from"), h.get("title")) == (1, "On This Phone", "A"), h)


# a party saved as a playlist that Plex only half made is finished by the next Save, not made twice
class PartPlex:
    made, applied = 0, []

    def create_playlist(self, title, keys):
        PartPlex.made += 1
        e = app.PlexError("the last songs didn't go in")
        e.playlistId = "p1"
        raise e

    def playlist_items(self, pid):
        return [{"ratingKey": "1", "itemId": "i1"}]


def party_save(machine=None):
    hd = app.Handler.__new__(app.Handler)
    hd.uid, hd.px = OWNER, PartPlex()
    hd.px.machine_id = machine or getattr(app.plex, "machine_id", None)    # (the server the request is acting on)
    try:
        return 200, hd._party_save({"code": "ABCD", "title": "Friday"})
    except app.ApiError as e:
        return e.status, str(e)


kept = (app.parties.host_of, app.remote.device, app.library, app.parties.snapshot, app.apply_changes)
app.parties.host_of = lambda code: (OWNER, "d1")
app.remote.device = lambda uid, did: {"queue": {"tracks": [{"ratingKey": "1"}, {"ratingKey": "2"}]}}
app.library = lambda: {"1": 1, "2": 1}
app.parties.snapshot = lambda code, uid: {"title": "Friday"}
app.apply_changes = lambda body, px, folder=None: PartPlex.applied.append(body) or {"verified": True, "playlistId": body["playlistId"]}
try:
    st, d = party_save()
    check("party Save that Plex half made: said, to save again", st == 502 and "Save again" in str(d), (st, d))
    st, d = party_save()
    check("...the next Save finishes that playlist", st == 200 and d.get("id") == "p1" and PartPlex.made == 1, (st, d, PartPlex.made))
    b = PartPlex.applied[0] if PartPlex.applied else {}
    check("...keeping what's in it and adding the rest", (b.get("playlistId"), b.get("desired")) ==
          ("p1", [{"itemId": "i1", "ratingKey": "1"}, {"itemId": None, "ratingKey": "2"}]), b)
finally:
    app.parties.host_of, app.remote.device, app.library, app.parties.snapshot, app.apply_changes = kept


# the library of a Plex server that's been replaced never becomes the new one's, however its read ends
def T(rk):
    return {"ratingKey": rk, "title": "Song " + rk, "artist": "Band", "albumArtist": "Band", "album": "Album",
            "duration": 100000, "file": "L:\\Music\\" + rk + ".flac"}


class LibPlex:
    def __init__(self, mid, rk, wait=None, fail=False):
        self.machine_id, self.rk, self.wait, self.fail, self.reads = mid, rk, wait, fail, 0
        self._token, self.url = "x", "http://127.0.0.1:9"

    def as_user(self, token):
        return self

    def music_sections(self):
        return [{"key": "1", "title": "Music", "scanning": False}]

    def library_marks(self, key):
        return {}

    def all_tracks(self, key):
        self.reads += 1
        if self.wait:
            self.wait.wait(20)
        if self.fail:
            raise OSError("the connection dropped")
        return [T(self.rk)]

    def all_artists(self, key):
        return []

    def all_albums(self, key):
        return []


def switch_mid_read(fail):
    go = threading.Event()
    A, B = LibPlex("machine-a", "101", go, fail), LibPlex("machine-b", "202")
    app._load_library = real_load
    app.auth.save_setting("serverId", "machine-a")
    with app._lib_lock:
        app._lib.update(lib=None, browse=None, loadedAt=None, error=None, loading=False)
    app.plex = A
    t = threading.Thread(target=real_load, kwargs={"force": True}, daemon=True)
    t.start()
    end = time.time() + 10
    while not A.reads and time.time() < end:
        time.sleep(0.02)
    with app._plex_lock:
        app.adopt_plex(B)
    real_load()                 # (the new server's own read: turned away, the old one's still going)
    go.set()
    end = time.time() + 15
    while time.time() < end and not (app._lib["lib"] is not None and not app._lib["loading"]):
        time.sleep(0.05)
    lib = app._lib["lib"]
    return bool(lib and lib.get("202")), bool(lib and lib.get("101")), B.reads


new, old, reads = switch_mid_read(False)
check("the server changed while the library was read: the new one's is what's there", new and not old and reads >= 1, (new, old, reads))
new, old, reads = switch_mid_read(True)
check("...and when the old read fails instead, the new one's is still read", new and not old and reads >= 1, (new, old, reads))

# ---------------------------------------------------------------- second follow-up audit, 20 Nov 2026
# a read that begins and ends while the server is being changed: its library isn't left as the new one's
A, B = LibPlex("machine-c", "303"), LibPlex("machine-d", "404")
app.auth.save_setting("serverId", "machine-c")
with app._lib_lock:
    app._lib.update(lib=None, browse=None, loadedAt=None, error=None, loading=False)
app.plex = A
forget = app.forget_old_server
app.forget_old_server = lambda old: (forget(old), real_load(force=True))[0]     # (a whole read, inside the change)
try:
    with app._plex_lock:
        app.adopt_plex(B)
finally:
    app.forget_old_server = forget
check("a library read wholly inside a server change: not left as the new server's", A.reads == 1 and app._lib["lib"] is None,
      (A.reads, app._lib["lib"]))
real_load()
check("...and the new server's is read next", bool(app._lib["lib"] and app._lib["lib"].get("404") and not app._lib["lib"].get("303")))
app._load_library = lambda force=False: None

# the copies to a service: a save begun before the links were let go can't land after and bring them back
import tidal as tidalmod
import twoway  # noqa: E402


def quiet_sync(b, *a):
    """A sync that may be told the Plex server changed (it says so now, rather than ending as if all was well)."""
    try:
        b.sync(*a)
    except tidalmod.TidalError:
        pass


class Svc:
    made = 0

    def create_playlist(self, title, desc):
        Svc.made += 1
        return "T-new"


bp = os.path.join(tmp, "backup.json")
bk = tidalmod.Backup(bp, lambda: Svc(), lambda: None, "Tidal")
bk.state["playlists"]["5"] = {"tidalId": "T-old", "tracks": 3}
hold, entered, real_save = threading.Event(), threading.Event(), jsonstore.save


def slow_save(path, data, **k):
    if path == bp and not entered.is_set():
        entered.set()
        hold.wait(10)
    return real_save(path, data, **k)


jsonstore.save = slow_save
try:
    t1 = threading.Thread(target=bk.save, daemon=True)
    t1.start()
    entered.wait(10)
    t2 = threading.Thread(target=bk.forget_plex, args=("server-test",), daemon=True)
    t2.start()
    time.sleep(0.3)
    hold.set()
    t1.join(10)
    t2.join(10)
finally:
    jsonstore.save = real_save
check("a save paused across a server change: the old links aren't in the file after",
      tidalmod.Backup(bp, lambda: None, lambda: None).state["playlists"] == {}, open(bp, encoding="utf-8").read()[:200])
was = bk._epoch
bk.forget_plex("server-test2")
quiet_sync(bk, ["5"], was)
check("a sync asked for on the old server: nothing made, nothing kept", Svc.made == 0 and bk.state["playlists"] == {}, (Svc.made, bk.state))
bk.connect = lambda: (bk.forget_plex("server-test3"), Svc())[1]      # (the server changes while it signs in)
quiet_sync(bk, ["5"])
check("...nor when the server changes while it's signing in to the service", Svc.made == 0 and bk.state["playlists"] == {}, (Svc.made, bk.state))

# a half-made party playlist that Plex can't show just now is kept for the next Save, not made again
PartPlex.made, PartPlex.applied = 0, []
app._party_part.clear()
kept = (app.parties.host_of, app.remote.device, app.library, app.parties.snapshot, app.apply_changes, PartPlex.playlist_items)
app.parties.host_of = lambda code: (OWNER, "d1")
app.remote.device = lambda uid, did: {"queue": {"tracks": [{"ratingKey": "1"}, {"ratingKey": "2"}]}}
app.library = lambda: {"1": 1, "2": 1}
app.parties.snapshot = lambda code, uid: {"title": "Friday"}
app.apply_changes = lambda body, px, folder=None: PartPlex.applied.append(body) or {"verified": True, "playlistId": body["playlistId"]}
try:
    party_save()

    def away(self, pid):
        raise app.PlexError("Service Unavailable", 503)
    PartPlex.playlist_items = away
    st, d = party_save()
    check("party Save again while Plex isn't answering: no second playlist", st == 502 and PartPlex.made == 1, (st, d, PartPlex.made))
    PartPlex.playlist_items = kept[5]
    st, d = party_save()
    check("...and once it answers, the first one is finished", st == 200 and d.get("id") == "p1" and PartPlex.made == 1, (st, d, PartPlex.made))
finally:
    app.parties.host_of, app.remote.device, app.library, app.parties.snapshot, app.apply_changes, PartPlex.playlist_items = kept


# an offline play sent twice (its answer was lost) is counted once
class Counts:
    n = 0

    def scrobble(self, rk):
        Counts.n += 1


def play(eid):
    hd = app.Handler.__new__(app.Handler)
    hd.uid, hd.px = OWNER, Counts()
    hd._body = lambda: {"ratingKey": "1", **({"id": eid} if eid else {})}
    hd._music = lambda rk: None
    hd._send = lambda status, data, *a, **k: None
    hd._api_scrobble_rate("/api/scrobble", {}, None)


play("1-1700000000000-7")
play("1-1700000000000-7")
check("an offline play sent twice with its id: counted once", Counts.n == 1, Counts.n)
play("1-1700000000001-8")
play(None)
check("...another play, and one with no id, are counted", Counts.n == 3, Counts.n)

# ...and sent twice at the same moment (two tabs): one is counted, the other told to ask again
class Slow:
    n, go, inside = 0, threading.Event(), threading.Event()

    def scrobble(self, rk):
        Slow.inside.set()
        Slow.go.wait(10)
        Slow.n += 1


def slow_play(out):
    hd = app.Handler.__new__(app.Handler)
    hd.uid, hd.px = OWNER, Slow()
    hd._body = lambda: {"ratingKey": "1", "id": "1-1700000000002-9"}
    hd._music = lambda rk: None
    hd._send = lambda status, data, *a, **k: out.append((status, data))
    try:
        hd._api_scrobble_rate("/api/scrobble", {}, None)
    except app.ApiError as e:
        out.append((e.status, str(e)))


first, second = [], []
t1 = threading.Thread(target=slow_play, args=(first,), daemon=True)
t1.start()
Slow.inside.wait(10)
slow_play(second)
Slow.go.set()
t1.join(10)
check("the same offline play from two tabs at once: counted once, the other told to ask again",
      Slow.n == 1 and first[0][0] == 200 and second[0][0] == 409, (Slow.n, first, second))
slow_play(second)
check("...and when it asks again, it hears it's been counted", Slow.n == 1 and second[-1] == (200, {"ok": True, "again": True}), second)

# a half-made party playlist is the Plex server's it was made on: not used after a change of server
PartPlex.made, PartPlex.applied = 0, []
app._party_part.clear()
kept = (app.parties.host_of, app.remote.device, app.library, app.parties.snapshot, app.apply_changes, app.plex)
app.parties.host_of = lambda code: (OWNER, "d1")
app.remote.device = lambda uid, did: {"queue": {"tracks": [{"ratingKey": "1"}, {"ratingKey": "2"}]}}
app.library = lambda: {"1": 1, "2": 1}
app.parties.snapshot = lambda code, uid: {"title": "Friday"}
app.apply_changes = lambda body, px, folder=None: PartPlex.applied.append(body) or {"verified": True, "playlistId": body["playlistId"]}
try:
    app.plex = LibPlex("machine-e", "1")
    party_save()                                    # (half made on machine-e)
    app.plex = LibPlex("machine-f", "1")
    st, d = party_save()
    check("party Save after a change of server: the old server's half-made playlist isn't touched",
          PartPlex.applied == [] and PartPlex.made == 2, (st, d, PartPlex.made, PartPlex.applied))
finally:
    app.parties.host_of, app.remote.device, app.library, app.parties.snapshot, app.apply_changes, app.plex = kept

# ---------------------------------------------------------------- third follow-up audit, 21 Nov 2026
# a party Save that began on a server since replaced does nothing; one half made as the server changes isn't kept
PartPlex.made, PartPlex.applied = 0, []
app._party_part.clear()
kept = (app.parties.host_of, app.remote.device, app.library, app.parties.snapshot, app.apply_changes, app.plex, PartPlex.create_playlist)
app.parties.host_of = lambda code: (OWNER, "d1")
app.remote.device = lambda uid, did: {"queue": {"tracks": [{"ratingKey": "1"}, {"ratingKey": "2"}]}}
app.library = lambda: {"1": 1, "2": 1}
app.parties.snapshot = lambda code, uid: {"title": "Friday"}
app.apply_changes = lambda body, px, folder=None: PartPlex.applied.append(body) or {"verified": True, "playlistId": body["playlistId"]}
try:
    app.plex = LibPlex("machine-h", "1")
    st, d = party_save("machine-g")                 # (the request still holds the old server)
    check("party Save from a request begun on the old server: nothing done", st == 409 and PartPlex.made == 0, (st, d, PartPlex.made))
    app.plex = LibPlex("machine-g", "1")
    make_part = PartPlex.create_playlist

    def create_as_server_changes(self, title, keys):
        app.plex = LibPlex("machine-h", "1")
        return make_part(self, title, keys)
    PartPlex.create_playlist = create_as_server_changes
    st, d = party_save("machine-g")
    check("...and one half made as the server changes isn't remembered for the new server", st == 409 and not app._party_part, (st, d, app._party_part))
finally:
    app.parties.host_of, app.remote.device, app.library, app.parties.snapshot, app.apply_changes, app.plex, PartPlex.create_playlist = kept

# the copies to a service: a sync for a server that's gone leaves the new one's choices alone, and keeps nothing
bp2 = os.path.join(tmp, "backup2.json")
bk2 = tidalmod.Backup(bp2, lambda: Svc(), lambda: None, "Tidal")
was = bk2._epoch
bk2.forget_plex("server-test")
bk2.state["matches"]["9"] = {"status": "manual", "id": "T9", "fp": "x", "at": 0}       # (chosen on the new server)
bk2.save()
quiet_sync(bk2, ["5"], was)
check("a sync for the old server, let in late: the new server's choices are still there", "9" in bk2.state["matches"], bk2.state)
check("...in the file too", "9" in tidalmod.Backup(bp2, lambda: None, lambda: None).state["matches"])
found = tidalmod.find
tidalmod.find = lambda td, t: {"status": "auto", "id": "T-A", "cands": []}
bk2._tl.epoch = was                                 # (as inside that old sync's thread)
try:
    bk2.match_for(None, {"ratingKey": "77", "title": "Song", "artist": "Band", "album": "A", "duration": 1000})
    said = False
except tidalmod.TidalError:
    said = True
finally:
    bk2._tl.epoch = None
    tidalmod.find = found
bk2.save()
check("a song looked up for the old server, answered after the change: not kept", said and "77" not in bk2.state["matches"])
check("...nor in the file or its copy before", "77" not in open(bp2, encoding="utf-8").read()
      and (not os.path.exists(bp2 + ".prev") or "77" not in open(bp2 + ".prev", encoding="utf-8").read()))


class RenamePlex:
    def playlist(self, pid):
        return {"id": pid, "title": "New Name", "summary": ""}

    def playlist_items(self, pid):
        return []


class RenameSvc:
    renamed = 0

    def playlist(self, tp):
        bk3.forget_plex("server-test")              # (the server changes while the service is being read)
        return {"name": "Old Name", "description": ""}

    def update_playlist(self, tp, title, desc):
        RenameSvc.renamed += 1


bk3 = tidalmod.Backup(os.path.join(tmp, "backup3.json"), lambda: RenameSvc(), lambda: RenamePlex(), "Tidal")
bk3.state["playlists"]["5"] = {"tidalId": "T5"}
quiet_sync(bk3, ["5"])
check("the server changing while the service is read: its playlist isn't renamed after", RenameSvc.renamed == 0 and bk3.state["playlists"] == {},
      (RenameSvc.renamed, bk3.state["playlists"]))

# A remote read can return after the machine changes. No subsequent service write may start.
writes = []
def switch_on_items(tp):
    bk3.forget_plex("during-items")
    return [{"id": "obsolete", "type": "tracks", "itemId": "1"}]

remote = SimpleNamespace(items=switch_on_items, remove=lambda *args: writes.append(args))
try:
    with bk3.on_server(bk3._epoch):
        bk3.put(remote, "T5", [])
except tidalmod.TidalError:
    pass
check("a switch while reading remote items prevents the removal", not writes)

# Exercise the interactive entry point, including a switch inside the service lookup.
import musicservices
lookup_svc = SimpleNamespace(backup=bk3, plex=lambda: SimpleNamespace(playlist_items=lambda pid: [T("77")]),
                             connect=lambda: remote)
def lookup_then_switch(td, track):
    bk3.forget_plex("during-lookup")
    return {"status": "auto", "id": "stale", "cands": []}

with patch.object(tidalmod, "find", lookup_then_switch):
    try:
        musicservices.Service.lookup(lookup_svc, {"pid": "5", "ratingKey": "77"})
        stopped = False
    except tidalmod.TidalError:
        stopped = True
check("interactive lookup discards an answer for the previous server",
      stopped and "77" not in jsonstore.load(bk3.path)["matches"])

# the handover: no sync let in while it's going on, and the shares say whose server they are
seen = {}
forget = app.forget_old_server
app.forget_old_server = lambda old: (seen.update(mid=app.plex_switching(), gen=app.plex_generation()), forget(old))[1]
app.auth.save_setting("serverId", "machine-i")
app.plex = LibPlex("machine-i", "1")
app.shares.bind("machine-i")
g0 = app.plex_generation()
try:
    with app._plex_lock:
        app.adopt_plex(LibPlex("machine-j", "2"))
finally:
    app.forget_old_server = forget
check("while the Plex server is being changed, syncs are told so; not after", seen.get("mid") is True and app.plex_switching() is False, seen)
check("...and the generation has moved on, for what was read before", app.plex_generation() != g0)
check("the shares file says which server it's for", json.load(open(app.shares.path, encoding="utf-8")).get("_server") == "machine-j")
with open(sp, "w", encoding="utf-8") as fh:
    json.dump({"5": {"owner": "owner", "with": {}}, "_server": "machine-old"}, fh)
sh2 = sharesmod.Shares(sp)
check("shares stay inactive before binding", sh2.owner("5") is None)
sh2.bind("machine-old")
check("shares written for a server: read back", sh2.owner("5") == "owner")
sh2.bind("machine-new")
check("...but never used on another server", sh2.owner("5") is None and sharesmod.Shares(sp).owner("5") is None)
with open(sp, "w", encoding="utf-8") as fh:
    json.dump({"5": {"owner": "owner", "with": {}}}, fh)
sh2 = sharesmod.Shares(sp)
sh2.bind("machine-new", legacy_machine="machine-new")
check("shares from before the file said: taken as this server's, and it says so now",
      sh2.owner("5") == "owner" and json.load(open(sp, encoding="utf-8")).get("_server") == "machine-new")
os.replace(sp, sp + ".prev")
with open(sp + ".prev", "w", encoding="utf-8") as fh:
    json.dump({"5": {"owner": "owner", "with": {"guest": "edit"}}}, fh)
recovered = sharesmod.Shares(sp)
recovered.bind("machine-new", legacy_machine="machine-new")
check("untagged recovery grants require explicit recovery", recovered.mode("5", "guest") is None)
for leftover in (sp, sp + ".prev"):
    if os.path.exists(leftover):
        os.remove(leftover)


# a play whose answer from Plex was lost is taken as counted: asked again, it isn't counted twice
class Lost:
    n = 0

    def scrobble(self, rk):
        Lost.n += 1
        e = app.PlexError("GET /:/scrobble -> timed out")
        e.unsure = Lost.n == 1                      # (the first: sent, no answer. Refused outright would be False)
        raise e


def lost_play(eid, px):
    hd = app.Handler.__new__(app.Handler)
    hd.uid, hd.px = OWNER, px
    hd._body = lambda: {"ratingKey": "1", "id": eid}
    hd._music = lambda rk: None
    out = []
    hd._send = lambda status, data, *a, **k: out.append((status, data))
    try:
        hd._api_scrobble_rate("/api/scrobble", {}, None)
    except app.PlexError:
        out.append(("error", None))
    return out[-1]


r1 = lost_play("1-1700000000003-a", Lost())
r2 = lost_play("1-1700000000003-a", Lost())
check("a play Plex may have counted (no answer): asked again, it's taken as counted", r1[0] == "error" and r2 == (200, {"ok": True, "again": True}) and Lost.n == 1, (r1, r2, Lost.n))
Lost.n = 5                                          # (refused outright from here on: not counted, so it's tried again)
r1 = lost_play("1-1700000000004-b", Lost())
r2 = lost_play("1-1700000000004-b", Lost())
check("...one Plex certainly didn't get is tried again", r1[0] == "error" and r2[0] == "error" and Lost.n == 7, (r1, r2, Lost.n))
app._plays_later()          # (it's written within a few seconds, not for every play: now, for the check)
check("the plays counted are kept in a file, for after a restart", "1-1700000000003-a" in open(app.PLAYS_FILE, encoding="utf-8").read())

# Exercise the real transport classification and the handler's retry decision together.
px = app.Plex.__new__(app.Plex)
px.url, px._token = "http://unused.invalid", "fixture"
response = MagicMock()
response.__enter__.return_value.read.side_effect = http.client.IncompleteRead(b"partial", 20)
with patch("urllib.request.urlopen", return_value=response) as opened:
    first = lost_play("truncated-response", px)
    again = lost_play("truncated-response", px)
    check("an incomplete accepted response counts only once", first[0] == "error" and again[0] == 200 and opened.call_count == 1)
# (deep review 2026-11-21: anything that goes wrong reaching Plex - urllib says so with a URLError - is "Plex never
# had it", a connect that times out because the machine is off or asleep included: those plays were being dropped)
import urllib.error  # noqa: E402
for label, why in (("unreachable-network", OSError(errno.ENETUNREACH, "unreachable")), ("refused", ConnectionRefusedError(10061, "refused")),
                   ("machine-off", TimeoutError("timed out")), ("no-such-name", OSError(11001, "getaddrinfo failed"))):
    with patch("urllib.request.urlopen", side_effect=urllib.error.URLError(why)) as opened:
        first = lost_play(label, px)
        again = lost_play(label, px)
        check(f"Plex not reached ({label}): the play is kept and sent again", first[0] == again[0] == "error" and opened.call_count == 2,
              (first, again, opened.call_count))
with patch("urllib.request.urlopen", side_effect=TimeoutError("timed out")) as opened:      # (sent, then no answer)
    first = lost_play("no-answer", px)
    again = lost_play("no-answer", px)
    check("Plex reached but its answer never came: counted at most once", first[0] == "error" and again[0] == 200 and opened.call_count == 1,
          (first, again, opened.call_count))

# (review 2026-11-21) a change of server that fails part-way leaves the old one in use, with its library read again
A2, B2 = LibPlex("machine-k", "505"), LibPlex("machine-l", "606")
app.auth.save_setting("serverId", "machine-k")
app.plex = A2
app.shares.bind("machine-k", legacy_machine="machine-k")
app._load_library = real_load
real_load(force=True)
forget = app.forget_old_server


def cant_forget(old):
    raise OSError("disk full")


app.forget_old_server = cant_forget
try:
    with app._plex_lock:
        app.adopt_plex(B2)
    failed_ok = False
except OSError:
    failed_ok = True
finally:
    app.forget_old_server = forget
end = time.time() + 10
while time.time() < end and not (app._lib["lib"] is not None and not app._lib["loading"]):
    time.sleep(0.05)
check("a server change that fails: the old server stays, and no sync is left shut out",
      failed_ok and app.plex is A2 and app.plex_switching() is False)
check("...with its library read again", bool(app._lib["lib"] and app._lib["lib"].get("505")), app._lib["lib"])
app._load_library = lambda force=False: None

# shares that can't be written empty aren't left as they were
with open(sp, "w", encoding="utf-8") as fh:
    json.dump({"5": {"owner": "owner", "with": {}}}, fh)
sh = sharesmod.Shares(sp)
sh.bind("test", legacy_machine="test")
sh._save()


def no_save():
    raise OSError("disk full")


sh._save = no_save
try:
    sh.forget_plex("server-test")
    said = False
except OSError:
    said = True
check("shares that can't be written empty: said, and neither the file nor its copy before is left",
      said and not os.path.exists(sp) and not os.path.exists(sp + ".prev") and sh.owner("5") is None)

# ---------------------------------------------------------------- deep review, 21 Nov 2026
owner, friend = app.auth.new_session(OWNER), app.auth.new_session(FRIEND)       # (the server changes above signed everyone out)
app.users.save(FRIEND, "Test Friend", None, "friend-token")
app._checked[FRIEND] = time.time() + 10 ** 6
app._owner_pin_tries.clear()
ck = {C: friend, app.PROFILE + oslot: owner, app.PROFILE + app.profile_slot(FRIEND): friend}
st, d = call("POST", "/api/owner-pin", {"pin": "2468"}, cookies={C: owner})
check("(a PIN set again)", st == 200 and d.get("set") is True, (st, d))
st, d = call("GET", "/api/profiles", cookies=ck)
who = {p["id"]: p for p in d.get("profiles") or []}
check("the profiles say switching to the owner needs a PIN (so it's asked before anything is stopped)",
      who.get(OWNER, {}).get("pin") is True and "pin" not in who.get(FRIEND, {}), d)
st, d = call("GET", "/api/profiles", cookies={**ck, C: owner})
check("...not to the owner themself", "pin" not in {p["id"]: p for p in d.get("profiles") or []}.get(OWNER, {}), d)
st, d = call("POST", "/api/profiles/switch", {"slot": oslot, "check": True}, cookies=ck)
check("a switch can be checked first: the PIN is asked for", (st, d.get("pin")) == (403, True), (st, d))
st, d = call("POST", "/api/profiles/switch", {"slot": oslot, "check": True, "pin": "2468"}, cookies=ck)
check("...and with it, the answer is yes", (st, d) == (200, {"ok": True}), (st, d))
st, d = call("GET", "/api/status", cookies={C: friend})
check("...and nothing has changed: still the friend", st == 200 and (d.get("user") or {}).get("id") == FRIEND, (st, d.get("user")))
codes = [call("POST", "/api/profiles/switch", {"slot": oslot, "pin": "2468"}, cookies=ck)[0] for _ in range(12)]
check("the right PIN, however often, never locks anyone out", codes == [200] * 12, codes)
st, d = call("POST", "/api/owner-pin", {"pin": "2468", "current": "2468"}, cookies={C: owner})
check("...nor out of changing it", st == 200, (st, d))
for _ in range(5):
    call("POST", "/api/profiles/switch", {"slot": oslot, "pin": "0000"}, cookies=ck)
st, d = call("POST", "/api/profiles/switch", {"slot": oslot, "pin": "2468"}, cookies=ck)
check("five wrong ones do", st == 429, (st, d))
app._owner_pin_tries.clear()
for n in range(app.OWNER_PIN_ALL):
    app.owner_pin_wrong(f"10.8.{n}.1")
check("wrong PINs from many addresses stop everyone trying for a while", app.owner_pin_tries_left("10.7.0.1") is False)
app._owner_pin_tries.clear()

# ---------------------------------------------------------------- anyone's own PIN (audit 2026-11-27, M12)
fslot = app.profile_slot(FRIEND)
on_owners = {C: owner, app.PROFILE + oslot: owner, app.PROFILE + fslot: friend}     # (the owner's device, the friend added)
st, d = call("GET", "/api/my-pin", cookies={C: friend})
check("Profile PIN: a friend has none to start with", (st, d.get("set")) == (200, False), (st, d))
st, d = call("POST", "/api/profiles/switch", {"slot": fslot, "check": True}, cookies=on_owners)
check("...so switching to them needs none", (st, d) == (200, {"ok": True}), (st, d))
st, d = call("POST", "/api/my-pin", {"pin": "12"}, cookies={C: friend})
check("...theirs is 4 to 12 digits too", st == 400, (st, d))
owner_rec = dict(app.auth.settings.get("ownerPin") or {})
st, d = call("POST", "/api/my-pin", {"pin": "1357"}, cookies={C: friend})
check("a friend sets their own", (st, d.get("set")) == (200, True) and app.owner_pin_set(FRIEND), (st, d))
check("...kept as a salted hash under them, never the PIN",
      "1357" not in json.dumps(app.auth.settings.get("profilePins")) and (app.auth.settings.get("profilePins") or {}).get(FRIEND, {}).get("hash"))
check("...and the owner's is untouched", app.auth.settings.get("ownerPin") == owner_rec and app.owner_pin_ok("2468"))
check("...nor is the owner's PIN theirs (or theirs the owner's)", not app.owner_pin_ok("1357") and not app.owner_pin_ok("2468", FRIEND))
st, d = call("POST", "/api/owner-pin", {"pin": "1111"}, cookies={C: friend})
check("/api/owner-pin is still the owner's only", st == 403 and app.owner_pin_ok("2468"), (st, d))
st, d = call("GET", "/api/profiles", cookies=on_owners)
who = {p["id"]: p for p in d.get("profiles") or []}
check("on the owner's device, the friend's profile says it needs a PIN; the owner's own doesn't",
      who.get(FRIEND, {}).get("pin") is True and "pin" not in who.get(OWNER, {}), d)
st, d = call("POST", "/api/profiles/switch", {"slot": fslot}, cookies=on_owners)
check("the owner switching to the friend is asked for the friend's PIN, by name",
      (st, d.get("pin")) == (403, True) and "Test Friend" in (d.get("error") or ""), (st, d))
st, d = call("POST", "/api/profiles/switch", {"slot": fslot, "pin": "2468"}, cookies=on_owners)
check("...the owner's own PIN won't do", (st, d.get("pin")) == (403, True), (st, d))
st, d = call("POST", "/api/profiles/switch", {"slot": fslot, "check": True, "pin": "1357"}, cookies=on_owners)
check("...theirs does", (st, d) == (200, {"ok": True}), (st, d))
st, d = call("POST", "/api/profiles/switch", {"slot": fslot}, cookies={**on_owners, C: friend})
check("the friend switching to themself needs none", st == 200, (st, d))
app._owner_pin_tries.clear()
for _ in range(5):
    call("POST", "/api/profiles/switch", {"slot": fslot, "pin": "0000"}, cookies=on_owners)
st, d = call("POST", "/api/profiles/switch", {"slot": fslot, "pin": "1357"}, cookies=on_owners)
check("five wrong tries at the friend's PIN stop tries at theirs", st == 429, (st, d))
st, d = call("POST", "/api/profiles/switch", {"slot": oslot, "check": True, "pin": "2468"}, cookies=ck)
check("...but not at the owner's (each person's counted apart)", (st, d) == (200, {"ok": True}), (st, d))
app._owner_pin_tries.clear()
st, d = call("POST", "/api/my-pin", {"pin": "", "current": "0000"}, cookies={C: friend})
check("turning it off needs the current one", st == 403 and app.owner_pin_set(FRIEND), (st, d))
st, d = call("POST", "/api/my-pin", {"pin": "", "current": "1357"}, cookies={C: friend})
check("...and with it, it's off", (st, d.get("set")) == (200, False) and not app.owner_pin_set(FRIEND)
      and not app.auth.settings.get("profilePins"), (st, d))
check("...the owner's still set", app.owner_pin_ok("2468"))
app._owner_pin_tries.clear()

# party codes: a houseful of guests on one address opening the right link are never turned away; guessing is
app._party_asks.clear()
app.remote.state(OWNER, {"id": "tv-9", "name": "Lounge TV", "kind": "tv", "state": {"playing": True}})
pty = app.parties.start(OWNER, "Owner", "tv-9", "Lounge TV", "Friday", "link")
codes = [call("GET", "/api/party/at?code=" + pty["code"])[0] for _ in range(30)]
check("thirty guests from one address opening a real party link: all let in", codes == [200] * 30, codes)
codes = [call("GET", "/api/party/at?code=ZZZZ" + str(n))[0] for n in range(22)]
check("codes that lead nowhere: turned away after twenty", codes[:20] == [404] * 20 and codes[20:] == [429, 429], codes)
app._party_asks.clear()

# a saved file is never missing, even when the new one can't be put in place
jf = os.path.join(tmp, "never-missing.json")
jsonstore.save(jf, {"n": 1})
real_replace = os.replace


def stuck(src, dst):
    if dst == jf:
        raise PermissionError("held open")
    return real_replace(src, dst)


keep_tries, jsonstore.TRIES = jsonstore.TRIES, 2
os.replace = stuck
try:
    jsonstore.save(jf, {"n": 2})
    saved = True
except PermissionError:
    saved = False
finally:
    os.replace, jsonstore.TRIES = real_replace, keep_tries
check("a save that can't replace the file: said, and the file is still there as it was",
      saved is False and json.load(open(jf, encoding="utf-8")) == {"n": 1}
      and not [n for n in os.listdir(tmp) if n.startswith("never-missing") and n.endswith(".tmp")], os.listdir(tmp))

# the shares' file can't be written while a server is taken up: the server is still taken up, shares off, and
# they're taken up later
SA, SB = LibPlex("machine-m", "1"), LibPlex("machine-n", "2")
app.auth.save_setting("serverId", "machine-m")
app.plex = SA
app.shares.bind("machine-m", legacy_machine="machine-m")
real_reset = jsonstore.reset
jsonstore.reset = lambda path, save: (_ for _ in ()).throw(OSError("disk full")) if path == app.shares.path else real_reset(path, save)
try:
    with app._plex_lock:
        app.adopt_plex(SB)
    took = True
except Exception as e:
    took = repr(e)
finally:
    jsonstore.reset = real_reset
check("the shares can't be written during a server change: the new server is still taken up", took is True and app.plex is SB, took)
check("...with nothing shared until they can be", app.shares._server is None and app.shares.owner("5") is None)
check("...and they're taken up at the next try", app.bind_shares("machine-n") is True and app.shares._server == "machine-n")


# a copy that reads as empty on the service: left alone once, filled again if it's still empty at the next sync
class EmptyTd:
    def __init__(self):
        self.held, self.added = [], []

    def playlist(self, tp):
        return {"name": "Copy", "description": tidalmod.description("")}

    def items(self, tp):
        return [{"id": i, "type": "tracks", "itemId": i} for i in self.held]

    def add(self, tp, ids):
        self.added += ids
        self.held += ids
        return []


class OnePlex:
    def playlist(self, pid):
        return {"id": pid, "title": "Copy", "summary": ""}

    def playlist_items(self, pid):
        return [{"ratingKey": "9", "title": "Song", "artist": "Band", "album": "A", "duration": 1000}]


etd = EmptyTd()
bk4 = tidalmod.Backup(os.path.join(tmp, "backup4.json"), lambda: etd, lambda: OnePlex(), "Tidal")
bk4.state["playlists"]["5"] = {"tidalId": "T5", "ids": ["T1"], "tracks": 1}
found = tidalmod.find
tidalmod.find = lambda td, t: {"status": "auto", "id": "T1", "cands": []}
try:
    bk4.sync(["5"])
    one = dict(bk4.state["playlists"]["5"])
    check("a copy that reads as empty: nothing done the first time, and said",
          etd.added == [] and "gave no songs" in str(one.get("error")) and bool(one.get("emptySeen")), one)
    bk4.sync(["5"])
    two = dict(bk4.state["playlists"]["5"])
    check("...still empty at the next sync: filled again", etd.added == ["T1"] and two.get("error") is None and not two.get("emptySeen"), two)
finally:
    tidalmod.find = found

# ---------------------------------------------------------------- the copies held back too (2026-11-21, as the other two ways)
class ShrinkTd(EmptyTd):
    def remove(self, tp, items):
        gone = [x["id"] for x in items]
        self.held = [i for i in self.held if i not in gone]

    def move(self, tp, run, before=None):
        pass


class ShrinkPlex:
    rks = [str(n) for n in range(1, 11)]

    def playlist(self, pid):
        return {"id": pid, "title": "Copy", "summary": ""}

    def playlist_items(self, pid):
        return [{"ratingKey": rk, "title": "Song " + rk, "artist": "Band", "album": "A", "duration": 1000} for rk in self.rks]


std, spx = ShrinkTd(), ShrinkPlex()
std.held = ["T" + str(n) for n in range(1, 11)]
bk5 = tidalmod.Backup(os.path.join(tmp, "backup5.json"), lambda: std, lambda: spx, "Tidal")
bk5.state["playlists"]["6"] = {"tidalId": "T6", "ids": list(std.held), "tracks": 10}
bk5.hold_limit = lambda n: max(3, twoway.guard(n, 33, 10))
found = tidalmod.find
tidalmod.find = lambda td, t: {"status": "auto", "id": "T" + t["ratingKey"], "cands": []}
try:
    spx.rks = ["1", "2"]                                     # (Plex answering with 2 of its 10)
    bk5.sync(["6"])
    one = dict(bk5.state["playlists"]["6"])
    check("a copy about to lose 8 of its 10 songs: held back, nothing taken off, and said",
          len(std.held) == 10 and "Held back" in str(one.get("error")) and (one.get("held") or {}).get("lose") == 8, one)
    bk5.let_through = {"6": "not what was shown"}
    bk5.sync(["6"])
    check("...Sync Anyway with another hold than the one shown: held still", len(std.held) == 10)
    bk5.let_through = {"6": one["held"]["sig"]}
    bk5.sync(["6"])
    two = dict(bk5.state["playlists"]["6"])
    check("...Sync Anyway on the hold as shown: done, and no longer held",
          std.held == ["T1", "T2"] and two.get("error") is None and two.get("held") is None, (std.held, two))
    spx.rks = ["1", "2", "3"]
    std.held = ["T1", "T2", "T3", "T4"]
    bk5.sync(["6"])
    check("...one song going is just done", std.held == ["T1", "T2", "T3"] and bk5.state["playlists"]["6"].get("error") is None,
          bk5.state["playlists"]["6"])
finally:
    tidalmod.find = found

# ---------------------------------------------------------------- a song swapped for the owner's upload isn't one lost (18 Dec 2026)
# (Upload Missing pointed 21 of 51 greyed-out YouTube Music songs at the owner's own uploads; the hold stopped the sync as
# if 21 songs were being taken off. Now a swap for an upload of the same Plex song isn't counted; a real loss still is)
class SwapTd(ShrinkTd):
    def move(self, tp, run, before=None):
        ids = [x["id"] for x in run]
        rest = [i for i in self.held if i not in ids]
        at = rest.index(before) if before in rest else len(rest)
        self.held = rest[:at] + ids + rest[at:]


swtd, swpx = SwapTd(), ShrinkPlex()
swpx.rks = [str(n) for n in range(1, 11)]
swtd.held = ["T" + str(n) for n in range(1, 11)]
bk6 = tidalmod.Backup(os.path.join(tmp, "backup6.json"), lambda: swtd, lambda: swpx, "YouTube Music")
bk6.state["playlists"]["7"] = {"tidalId": "T7", "ids": list(swtd.held), "tracks": 10}
bk6.hold_limit = lambda n: max(3, twoway.guard(n, 33, 10))
found = tidalmod.find
tidalmod.find = lambda td, t: {"status": "auto", "id": "T" + t["ratingKey"],
                               "cands": [{"id": "T" + t["ratingKey"], "title": t["title"], "score": 1.0}]}
try:
    bk6.sync(["7"])
    check("swaps: set up (the copy as Plex has it)", swtd.held == ["T" + str(n) for n in range(1, 11)], swtd.held)
    # 5 songs chosen as the owner's uploads the way Upload Missing chose them before 18 Dec (nothing kept of what they
    # were: their first candidate says), and 1 the way it's chosen now (choose keeps "was")
    for n in range(1, 6):
        bk6.state["matches"][str(n)].update(status="manual", id="U" + str(n), pick={"title": "Song", "uploaded": True})
    bk6.choose("6", "U6", {"title": "Song", "artist": "Band", "uploaded": True})
    check("choose keeps what it was", bk6.state["matches"]["6"].get("was") == ["T6"], bk6.state["matches"]["6"])
    bk6.sync(["7"])
    r = bk6.state["playlists"]["7"]
    check("6 of 10 swapped for uploads: not held back, swapped in their places",
          r.get("error") is None and not r.get("held") and swtd.held == ["U1", "U2", "U3", "U4", "U5", "U6", "T7", "T8", "T9", "T10"],
          (swtd.held, r.get("error")))
    # a real loss alongside swaps is still held: Plex answering with 3 of its 10, one of them swapped
    bk6.state["matches"]["7"].update(status="manual", id="U7", pick={"title": "Song", "uploaded": True})
    swpx.rks = ["1", "2", "7"]
    bk6.sync(["7"])
    r = bk6.state["playlists"]["7"]
    check("...but songs really going are still held (the swap not counted among them)",
          "Held back" in str(r.get("error")) and (r.get("held") or {}).get("lose") == 7 and "T7" in swtd.held, (r, swtd.held))
    # an old id two songs could claim isn't let through as a swap
    swpx.rks = [str(n) for n in range(1, 11)]
    swtd.held = ["T" + str(n) for n in range(1, 11)]
    for n in range(1, 11):
        bk6.state["matches"][str(n)] = {"status": "auto", "id": "T" + str(n), "fp": tidalmod.fingerprint(
            {"title": "Song " + str(n), "artist": "Band", "album": "A", "duration": 1000}), "at": time.time(), "cands": []}
    for n in range(1, 5):
        bk6.state["matches"][str(n)].update(status="manual", id="U" + str(n), pick={"uploaded": True},
                                            cands=[{"id": "T1" if n % 2 else "T2"}, {"id": "T" + str(n)}])
    bk6.sync(["7"])
    r = bk6.state["playlists"]["7"]
    check("...an old song two Plex songs could each be swapped from isn't counted as a swap: held as before",
          "Held back" in str(r.get("error")) and (r.get("held") or {}).get("lose") == 4, r)
finally:
    tidalmod.find = found

# ---------------------------------------------------------------- sign-ins in progress are never pushed out (2026-11-21)
app.plexauth.new_pin = lambda cid, strong=True: {"id": 1, "code": "ABCD"}
app._pins.clear()
app._pin_starts.clear()


def start_from(ip):
    try:
        return app.start_plex_signin(ip, "http://example.invalid/")[0]
    except app.ApiError as e:
        return e.status


mine = start_from("11.0.0.1")                                   # (someone outside, part way through signing in)
flood = [start_from(f"11.1.{n // 200}.{n % 200 + 1}") for n in range(app.OUTSIDE_STARTS + 40)]      # (each from another address)
check("a flood of sign-ins from outside: the one in progress is still there", mine in app._pins, len(app._pins))
check("...the flood is slowed once it's a minute's worth", flood[app.OUTSIDE_STARTS - 2] != 429 and flood[-1] == 429
      and sum(1 for x in flood if x == 429) == 41, [x for x in flood if x == 429][:3])
check("...and nobody's sign-in was let go to make room", len(app._pins) == app.OUTSIDE_STARTS, len(app._pins))
check("...while someone at home signs in as usual", start_from("192.168.1.50") != 429 and start_from("::ffff:10.0.0.9") != 429)
app._pins.clear()
app._pin_starts.clear()
six = [start_from(f"2600:1:2:3:{n:x}::1") for n in range(app.PINS_STARTS + 2)]         # (one device, a new IPv6 address each time)
check("one IPv6 network is one for the limits, whatever address it uses", six[:app.PINS_STARTS].count(429) == 0 and six[app.PINS_STARTS:] == [429, 429], six)
check("...and has only so many in progress", len(app._pins) == app.PINS_PER_IP, len(app._pins))
check("...another network isn't held up by it", start_from("2600:1:2:4::1") != 429)
app._pins.clear()
app._pin_starts.clear()

srv.shutdown()
print("auditfix ok" if not fails else f"auditfix: {fails} failed")
sys.exit(1 if fails else 0)
