r"""Someone a playlist is shared with may only sync it Plex -> service (2026-12-20, the owner's rule): never Both Ways,
never the service to Plex. Its owner keeps every way, on playlists they share too. "Owner" is the playlist's: the
server's owner is a shared user too when it's someone else's.

The real services (Tidal, YouTube Music, Spotify: musicservices), twoway, downsync, direction, findmissing, shares.py
and app.py's own routes, with the stand-in Plex and service of check_direction.py: no network, no real accounts. The
stand-in Plex lets anyone read and write any playlist by its number, so what's refused here is StormAmp's own doing.
Run from the StormAmp folder:  python -I check_sharedsync.py C:\path\to\StormAmp
"""
import os
import sys
import time

sys.stdout.reconfigure(errors="replace")

HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, "check_direction.py"), encoding="utf-8").read()
exec(compile(src[:src.index("\nsvc = FakeService()")], "check_direction.py (its stand-ins)", "exec"))
import direction  # noqa: E402
import json  # noqa: E402
import musicservices  # noqa: E402
import shares as sharesmod  # noqa: E402

ALICE, BOB = "plex:1", "plex:2"
NAMES = {ALICE: "Alice", BOB: "Bob"}
app.users.people = lambda: [{"id": k, "name": v} for k, v in NAMES.items()]
app.users.name = lambda uid: NAMES.get(uid)
app.auth.settings["ownerName"] = "Sam"
app.may = lambda uid, what: True
PX = FakePlex()
PX.machine_id = "test"
app.plex = PX
app.plex_for = lambda uid, force=False: PX
CLS = {"tidal": musicservices.TidalService, "ytm": musicservices.YTMusicService, "spotify": musicservices.SpotifyService}
ALL = {}


class FakeSvc(FakeTidal):
    def my_playlists(self):
        return [{"id": k, "name": v["name"], "description": v["desc"], "count": len(v["items"]), "modified": None}
                for k, v in self.lists.items()]

    def alive_ids(self, pid):
        return []


def make(key, uid):
    s = CLS[key](None if uid == OWNER else uid)
    conf, td = {"nightly": True}, FakeSvc()
    s.cfg = lambda: dict(conf)
    s.save = lambda **c: conf.update(c)
    s.signed_in = lambda: True
    s.connect = lambda: td
    s.plex = lambda: PX
    s.before_sync = lambda: None
    s.after_put = None
    s.own_pc = lambda: False
    s.backup = tidal.Backup(os.path.join(tmp, f"{key}-{uid.replace(':', '_')}.json"), s.connect, s.plex, s.name)
    s.backup.READBACK_PAUSE = 0
    s.td = td
    ALL[key, uid] = s
    return s


def fresh():
    ALL.clear()
    PX.lists.clear()
    for f in os.listdir(tmp):
        if f.endswith((".json", ".prev")):
            os.remove(os.path.join(tmp, f))
    for k in CLS:
        for u in (OWNER, ALICE, BOB):
            make(k, u)
    musicservices.SERVICES.update({k: ALL[k, OWNER] for k in CLS})
    app.shares = sharesmod.Shares(os.path.join(tmp, "shares.json"))
    app.shares.bind("test")


app.tidal_for = lambda uid: ALL["tidal", uid]
app.ytm_for = lambda uid: ALL["ytm", uid]
app.spotify_for = lambda uid: ALL["spotify", uid]


def call(uid, key, path, body=None):
    """One of the server's own service routes, as a person: (status, answer)."""
    h = app.Handler.__new__(app.Handler)
    h.uid, h.px, h.command, h.path = uid, PX, "GET" if body is None else "POST", f"/api/{key}{path}"
    h._body = lambda: json.loads(json.dumps(body or {}))
    h._check_sync_machine = lambda *a: None
    h._page_base = lambda: "http://localhost"
    out = {}
    h._send = lambda status, data, *a, **k: out.update(r=(status, data))
    try:
        h._service_routes(ALL[key, OWNER], path)
        return out["r"]
    except app.ApiError as e:
        return e.status, str(e)


def quiet(s):
    end = time.time() + 20
    while time.time() < end:
        if not (s.syncing or s.backup.running or s.down.running or s.both.running or s.all_running or s.find.running
                or any(L.get("switching") for L in s.both.links.values())):
            return
        time.sleep(0.02)
    bad.append("a sync didn't finish")


def status(uid, key):
    return call(uid, key, "")[1] if key == "ytm" else ALL[key, uid].status()


def say(what, ok, extra=""):
    if not ok:
        bad.append(f"{what} {extra!r}")


def crashed(*e):                    # (what had failed before something stopped it altogether: said too)
    print("\n".join("FAIL  " + b for b in bad))
    sys.__excepthook__(*e)


sys.excepthook = crashed


def refused(what, fn, status):
    try:
        fn()
        bad.append(f"{what}: not refused")
    except app.ApiError as e:
        is_(what, e.status, status)


for key in CLS:
    # ---- someone it's shared with, each kind of sharing; the server's owner with a friend's playlist too
    for who, whose, mode in ((ALICE, OWNER, "read"), (ALICE, OWNER, "edit"), (ALICE, OWNER, "full"), (OWNER, ALICE, "full")):
        fresh()
        at = f"{key}, {NAMES.get(who, 'the server owner')} ({mode}):"
        s = ALL[key, who]
        pid = PX.make("Mix", [1, 2, 3])
        app.shares.set(pid, whose, {who: mode})
        # -- set up
        st, d = call(who, key, "/both/link", {"plexId": pid})
        say(f"{at} Both Ways refused, plainly", st == 403 and "only its owner" in str(d) and not s.both.links, (st, d))
        st, d = call(who, key, "/playlists", {"ids": [pid]})
        say(f"{at} Plex -> service may be chosen", st == 200 and s.cfg()["playlists"] == [pid], (st, d))
        st, d = call(who, key, "/sync", {"ids": [pid]})
        quiet(s)
        sid = (s.backup.state["playlists"].get(pid) or {}).get("tidalId")
        is_(f"{at} ...and is copied there", (st, sid and s.td.ns(sid)), (202, [1, 2, 3]))
        for path in ("/direction/preview", "/direction"):
            for merge in (True, False):
                st, d = call(who, key, path, {"mode": "copy", "id": pid, "merge": merge})
                say(f"{at} turned round to come into Plex refused ({path}, merge {merge})", st == 403, (st, d))
        is_(f"{at} ...nothing changed by asking", (s.both.links, s.down.chosen(), s.cfg()["playlists"]), ({}, [], [pid]))
        PX.writes.clear()

        # -- set up before the rule: Both Ways, with a song each side the other hasn't
        s.save(playlists=[])
        s.backup.state["playlists"].clear()
        s.both.links["L1"] = {"plexId": pid, "svcId": sid, "origin": "plex", "name": "Mix", "base": [["1", "1001"], ["2", "1002"], ["3", "1003"]]}
        own = s.td.make("Own", [4])
        s.both.links["L2"] = {"plexId": None, "svcId": own, "origin": "service", "name": "Own", "base": None}
        s.td.add(sid, ["1009"])
        s.save(findMissing={"both:L1": "ytm"})
        s.td.writes.clear()
        st, d = call(who, key, "/both/sync", {"ids": ["L1"]})
        quiet(s)
        say(f"{at} Sync Now on an old Both Ways refused", st == 403 and "Paused" in str(d), (st, d))
        call(who, key, "/syncall", {})
        quiet(s)
        s.both.tick(datetime(2027, 1, 1, 12, 0))
        quiet(s)
        is_(f"{at} ...nothing written to either side by Sync Now, Sync All or the night",
            (PX.rks(pid), s.td.ns(sid), "L1" in s.both.links), ([1, 2, 3], [1, 2, 3, 9], True))
        say(f"{at} ...while their own playlist still syncs", s.both.links["L2"].get("plexId"), s.both.links["L2"])
        p = s.both.status()["links"]["L1"].get("paused") or {}
        say(f"{at} ...and the page is told why", p.get("shared") is True and "only its owner" in p.get("why", ""), p)
        try:
            s.both._one(s.both.links["L1"], s.td, app.library(), PX, {x["id"]: x for x in s.lists()}, False)
            bad.append(f"{at} the sync itself let it through")
        except app.ApiError as e:
            is_(f"{at} the sync itself refuses it", e.status, 403)
        s.find.run_one("both:L1")
        say(f"{at} ...and no missing songs are looked for", "Paused" in (s.find.state["runs"]["both:L1"].get("error") or ""), s.find.state["runs"])
        st, d = call(who, key, "/both/unlink", {"id": "L1", "then": "back"})
        say(f"{at} changed to service -> Plex refused", st == 403 and "L1" in s.both.links, (st, d))
        st, d = call(who, key, "/both/unlink", {"id": "L1", "then": "copy", "syncFirst": True})
        say(f"{at} ...nor synced both ways once more first", st == 403 and not s.both.links["L1"].get("switching"), (st, d))
        st, d = call(who, key, "/direction/preview", {"mode": "both", "id": "L1"})
        is_(f"{at} the preview of switching: what comes off the service", (st, d["off"]["count"], d["on"]["count"]) if st == 200 else (st, d), (200, 1, 0))
        st, d = call(who, key, "/both/unlink", {"id": "L1", "then": "copy"})
        is_(f"{at} switched to Plex -> service", (st, "L1" in s.both.links, s.cfg()["playlists"]), (200, False, [pid]))
        call(who, key, "/sync", {"ids": [pid]})
        quiet(s)
        is_(f"{at} ...the same playlist there, matching Plex", (s.backup.state["playlists"][pid].get("tidalId"), s.td.ns(sid), PX.rks(pid)),
            (sid, [1, 2, 3], [1, 2, 3]))

        # -- and one brought back from the service
        s.save(playlists=[])
        s.backup.state["playlists"].clear()
        s.save(fromService=[sid])
        s.down.state["playlists"][sid] = {"plexId": pid}
        PX.lists[pid]["summary"] = downsync.NOTE.format(name=s.name)
        s.td.add(sid, ["1010"])
        st, d = call(who, key, "/from/sync", {"ids": [sid]})
        say(f"{at} Sync Now on an old service -> Plex refused", st == 403, (st, d))
        st, d = call(who, key, "/syncall", {})
        quiet(s)
        say(f"{at} ...Sync All with nothing else runs the rest only", st in (202, 403), (st, d))
        s.down.tick(datetime(2027, 1, 2, 12, 0))
        quiet(s)
        s.down._sync([sid])
        is_(f"{at} ...the sync itself refuses it too", PX.rks(pid), [1, 2, 3])
        say(f"{at} ...told to the page", (s.down.status()["results"][sid].get("paused") or {}).get("from") == ("Sam" if whose == OWNER else "Alice"))
        st, d = call(who, key, "/direction", {"mode": "back", "id": sid, "merge": True})
        say(f"{at} switched with a merge (it writes into Plex) refused", st == 403 and not s.both.links.get("L1"), (st, d))
        st, d = call(who, key, "/direction", {"mode": "back", "id": sid, "merge": False})
        is_(f"{at} switched without one", (st, s.down.chosen(), s.cfg()["playlists"]), (200, [], [pid]))
        is_(f"{at} ...nor is their playlist's description written", PX.lists[pid]["summary"], downsync.NOTE.format(name=s.name))
        # -- turned off, then chosen again: a Plex playlist of their own, not the owner's
        s.save(playlists=[])
        s.backup.state["playlists"].clear()
        s.save(fromService=[sid])
        s.down.state["playlists"][sid] = {"plexId": pid}
        st, d = call(who, key, "/from/playlists", {"ids": []})
        is_(f"{at} turned off", (st, s.down.chosen(), sid in s.td.lists), (200, [], True))
        call(who, key, "/from/playlists", {"ids": [sid]})
        call(who, key, "/from/sync", {"ids": [sid]})
        quiet(s)
        say(f"{at} ...chosen again it goes into one of their own", s.down.state["playlists"][sid].get("plexId") not in (None, pid)
            and PX.rks(pid) == [1, 2, 3], s.down.state["playlists"][sid])
        say(f"{at} their playlist was never written", PX.lists[pid]["title"] == "Mix", PX.lists[pid])

    # ---- its owner: every way, with it shared
    fresh()
    s, at = ALL[key, ALICE], f"{key}, its owner:"
    pid = PX.make("Mine", [1, 2])
    app.shares.set(pid, ALICE, {OWNER: "full", BOB: "edit"})
    st, d = call(ALICE, key, "/both/link", {"plexId": pid})
    quiet(s)
    lid = d.get("id") if st == 200 else None
    sid = (s.both.links.get(lid) or {}).get("svcId")
    s.td.add(sid, ["1005"])
    call(ALICE, key, "/both/sync", {"ids": [lid]})
    quiet(s)
    is_(f"{at} Both Ways as ever, though it's shared", (st, PX.rks(pid)), (200, [1, 2, 5]))
    st, d = call(ALICE, key, "/both/unlink", {"id": lid, "then": "back"})
    s.td.add(sid, ["1006"])
    st2, _ = call(ALICE, key, "/from/sync", {"ids": [sid]})
    quiet(s)
    is_(f"{at} service -> Plex as ever", (st, st2, PX.rks(pid)), (200, 202, [1, 2, 5, 6]))
    st, d = call(ALICE, key, "/direction", {"mode": "back", "id": sid, "merge": True})
    quiet(s)
    st2, _ = call(ALICE, key, "/direction", {"mode": "copy", "id": pid, "merge": True})
    quiet(s)
    is_(f"{at} turned round, both ways about, with the merge", (st, st2, s.down.chosen()), (200, 200, [sid]))

# ---- the edges (Tidal)
fresh()
s = ALL["tidal", ALICE]
pid = PX.make("Mix", [1, 2])
sid = s.td.make("Mix", [1, 2, 7])
s.both.links["L"] = {"plexId": pid, "svcId": sid, "name": "Mix", "base": [["1", "1001"], ["2", "1002"]]}


def runs():
    try:
        s.both.sync(["L"])
        quiet(s)
    except app.ApiError:
        pass
    return PX.rks(pid) != [1, 2]


for what, people in (("shared to edit", {ALICE: "edit"}), ("edit lowered to read", {ALICE: "read"}), ("no longer shared with her", {BOB: "read"}),
                     ("shared with nobody", {}), ("shared with her again", {ALICE: "edit"})):
    app.shares.set(pid, OWNER, people)
    say(f"{what}: still paused", not runs(), PX.rks(pid))
    is_(f"{what}: whether it can be switched", s.both.status()["links"]["L"]["paused"]["shared"], ALICE in people)
app.shares.set(pid, OWNER, {})
app.shares = sharesmod.Shares(os.path.join(tmp, "shares.json"))
app.shares.bind("test")
say("shared with nobody, after a restart: still known to be someone else's", not runs(), PX.rks(pid))
refused("...and it can't be switched to a copy, not being shared", lambda: s.both.unlink("L", "copy"), 403)
app.shares.bind("another server")
say("another Plex server: its playlists aren't taken for the old one's", app.shares.other_owner(pid, ALICE) is None)

# the share records unreadable: nothing into Plex, and a copy isn't taken for deleted
app.shares = sharesmod.Shares(os.path.join(tmp, "shares.json"))
app.shares.unread = True
say("share records unreadable: nothing is synced into Plex", not runs(), PX.rks(pid))
say("...and it says so", "couldn't read who shares" in (s.both.links["L"].get("error") or ""), s.both.links["L"])
s.save(playlists=["999"])
s.backup.state["playlists"]["999"] = {"tidalId": sid, "title": "x"}
s.sync(["999"])
quiet(s)
say("...and a playlist not found then isn't taken for deleted", s.cfg()["playlists"] == ["999"], s.cfg())

# made someone else's while it's being synced: not written
fresh()
s = ALL["tidal", ALICE]
pid = PX.make("Mix", [1, 2])
sid = s.td.make("Mix", [1, 2, 7])
for how in ("both", "back"):
    app.shares._d.clear()
    app.shares._was.clear()
    if how == "both":
        s.both.links["L"] = {"plexId": pid, "svcId": sid, "name": "Mix", "base": [["1", "1001"], ["2", "1002"]]}
    else:
        s.both.links.clear()
        s.save(fromService=[sid])
        s.down.state["playlists"][sid] = {"plexId": pid}
    real = s.td.playlist_tracks

    def reading(p):
        app.shares.set(pid, OWNER, {ALICE: "edit"})
        return real(p)
    s.td.playlist_tracks = reading
    (s.both.sync(["L"]) if how == "both" else s.down.sync([sid]))
    quiet(s)
    s.td.playlist_tracks = real
    is_(f"{how}: the rule applying mid-sync stops it before Plex is written", PX.rks(pid), [1, 2])

# a copy out of a shared playlist: withdrawn, given back, and its owner's name for it never cut
fresh()
s = ALL["spotify", ALICE]
long = "N" * 130
pid = PX.make(long, [1, 2])
app.shares.set(pid, OWNER, {ALICE: "read"})
call(ALICE, "spotify", "/playlists", {"ids": [pid]})
call(ALICE, "spotify", "/sync", {"ids": [pid]})
quiet(s)
sid = s.backup.state["playlists"][pid].get("tidalId")
is_("a long name: cut on the service only, the owner's left", (PX.lists[pid]["title"], len(s.td.lists[sid]["name"])), (long, 100))
app.shares.set(pid, OWNER, {})
PX.add_items(pid, ["3"])
call(ALICE, "spotify", "/sync", {"ids": [pid]})
quiet(s)
is_("withdrawn: its copy stops, left as it is, still hers to turn off", (s.td.ns(sid), s.cfg()["playlists"], s.status()["results"][pid].get("unshared")),
    ([1, 2], [pid], "Sam"))
call(ALICE, "spotify", "/playlists", {"ids": []})
st, d = call(ALICE, "spotify", "/playlists", {"ids": [pid]})
is_("...and can't be chosen afresh", (st, s.cfg()["playlists"]), (403, []))
app.shares.set(pid, OWNER, {ALICE: "read"})
call(ALICE, "spotify", "/playlists", {"ids": [pid]})
call(ALICE, "spotify", "/sync", {"ids": [pid]})
quiet(s)
is_("given back: it goes on in the same copy", (s.td.ns(sid), len(s.td.lists)), ([1, 2, 3], 1))

# by hand: someone who may edit it still does, through its owner
h = app.Handler.__new__(app.Handler)
h.uid, h.px = ALICE, PX
app.shares.set(pid, OWNER, {ALICE: "edit"})
say("edited by hand as before", h._pl(pid, write=True) is PX)

if bad:
    print("\n".join("FAIL  " + b for b in bad))
    sys.exit(1)
print("sharedsync ok")
