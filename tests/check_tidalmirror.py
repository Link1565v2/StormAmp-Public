"""Pay Back on Tidal (tidalmirror.py, and its part of app.py), offline with stand-ins: never Tidal, never Plex.

  1. The order the helper gets follows the owner's player: a play, a pause, playing again, the next song, a stop; a
     player gone quiet is a stop; another player starting takes over; a pause from a player that isn't the one being
     followed changes nothing; turned off, there's no order at all.
  2. A song not matched to Tidal yet is looked up once, in the background, and played if it's still the one.
  3. Settings' list shows each song once, when the helper says it's playing on Tidal.
  4. The key: made at once, kept, and only the right one passes.
  5. app.py: only the owner's plays, only plays happening now (not ones a device kept offline and sends later),
     nothing when it's off; the Tidal song is only a sure match (auto, or the owner's own), and a lookup is kept.
  6. Stand-ins: a song from the same album if Tidal has it, else the artist's popular songs in turn; only that
     artist's, only in stereo; never when Tidal has two artists by that name, or none; "A feat. B" is A, but
     "A & B" is never cut to A; Various Artists is never an artist; lookups kept. In app.py: only with the switch
     on, for songs not found or waiting in Review (never one skipped), looked up in the background.
  7. The Play On status: only keeps a play going while that player's play reports come; once they've gone quiet,
     it follows the player on its own (next song, pause, stop); never takes over from another player that's
     playing; the play reports lead again when they come back. In app.py: the owner's own players only, not a
     Chromecast, only library songs, and a fault never gets in the way of the status.
  8. Two players playing at once: the one that started last keeps Tidal; the other's ongoing song never takes it
     back (no swapping at every report); its next song, or the followed one stopping, does.
  9. Tidal taken by another device: held, nothing played (not even the next songs) until Resume After (the
     owner's minutes, 120 unless changed, 0 = never) has passed since it was taken, or Resume is pressed; kept
     over a restart.
 10. Check on Last.fm, against a stand-in Last.fm.
 11. Live Check: the helper's beats. Tidal's clock moving on the right song is "ok"; stopped, stuck, the wrong song,
     no beats, the helper gone: "Not Playing on Tidal", tried once more, then logged, marked on the play and told
     to the phone (once, not more than every 10 minutes, only with the switch on). Time on Tidal is counted from
     Tidal's own clock; the week's tally; a play report that went through marks the plays, and the page's sends
     are kept as where and status only, numbers blanked.

    python tests\\run_all.py tidalmirror
"""
import os
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402  (a temp data folder, no real Plex: before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import tidalmirror  # noqa: E402

fails = 0


def check(name, got, want):
    global fails
    ok = got == want
    fails += 0 if ok else 1
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + ("" if ok else f": {got!r} (wanted {want!r})"))


class Clock:
    t = 1000.0

    def __call__(self):
        return self.t


SONG = {"title": "Copper Lanterns", "artist": "Quillon Vey", "album": "Glasshouse Tides", "duration": 200000}
SONG2 = {"title": "Brindlewick", "artist": "Quillon Vey", "album": "Glasshouse Tides", "duration": 180000}
data = _isolate.DATA if hasattr(_isolate, "DATA") else os.environ["STORMAMP_DATA"]

# ---- 1. following the player
clock = Clock()
known = {"10": "501", "11": "502"}
m = tidalmirror.Mirror(data, lambda rk, t, slow: (known.get(rk), None), log=lambda s: None, clock=clock)
m.set_on(False)
m.report("10", "playing", 0, "phone", SONG)
check("off: no order", m.order(), None)
m.set_on(True)
check("on: still none until something plays", m.order(), None)
m.report("10", "playing", 0, "phone", SONG)
o = m.order()
check("a play: that song's Tidal song, playing", (o["tid"], o["state"], o["title"]), ("501", "playing", "Copper Lanterns"))
first = o["seq"]
v = m.version
m.report("10", "playing", 10000, "phone", SONG)
check("the same play's heartbeat changes nothing", (m.order()["seq"], m.version), (first, v))
m.report("10", "paused", 12000, "phone", SONG)
check("a pause: paused", m.order()["state"], "paused")
m.report("10", "playing", 12000, "phone", SONG)
check("playing again: the same play, playing", (m.order()["seq"], m.order()["state"]), (first, "playing"))
m.report("10", "paused", 15000, "laptop", SONG)
check("a pause from another player changes nothing", m.order()["state"], "playing")
clock.t += tidalmirror.STALE + 1
check("a player gone quiet: stopped", m.order()["state"], "stopped")
clock.t += 1
m.report("10", "playing", 30000, "phone", SONG)
check("...and it reporting again: playing", m.order()["state"], "playing")
m.report("11", "playing", 0, "phone", SONG2)
check("the next song: a new play of its Tidal song", (m.order()["tid"], m.order()["seq"] > first), ("502", True))
m.report("10", "playing", 0, "laptop", SONG)
check("another player starting: followed instead", (m.order()["tid"], m.target["dev"]), ("501", "laptop"))
m.report("10", "stopped", 5000, "laptop", SONG)
check("a stop: stopped", m.order()["state"], "stopped")
m.report("10", "paused", 5000, "laptop", SONG)
check("...and stays stopped", m.order()["state"], "stopped")
m.report("12", "playing", 0, "phone", None)
check("a song the library doesn't have: ignored", m.order()["state"], "stopped")
m.set_on(False)
check("turned off: the order goes", m.order(), None)
check("...and it's remembered", tidalmirror.Mirror(data, lambda *a: (None, None), clock=clock).on, False)

# ---- the helper's long poll wakes for a change
m.set_on(True)
ans = m.next(None)
got = {}
th = threading.Thread(target=lambda: got.update(m.next(ans["version"], wait=5)))
th.start()
time.sleep(0.3)
m.report("11", "playing", 0, "phone", SONG2)
th.join(6)
check("a waiting poll answers as soon as there's a new order", (got.get("order") or {}).get("tid"), "502")
t0 = time.time()
m.next(m.version, wait=0.5)
check("...and waits when there's nothing new", time.time() - t0 >= 0.45, True)

# ---- 2. a song looked up the first time it's played
asked = []
done = threading.Event()


def resolve(rk, t, slow):
    asked.append((rk, slow))
    if not slow:
        return None, None
    time.sleep(0.2)
    done.set()
    return "777", None


m2 = tidalmirror.Mirror(data, resolve, log=lambda s: None, clock=clock)
m2.set_on(True)
m2.report("20", "playing", 0, "phone", SONG)
check("not matched yet: no Tidal song at first", m2.order()["tid"], None)
done.wait(5)
time.sleep(0.2)
check("looked up in the background, then played", m2.order()["tid"], "777")
check("...known first, looked up once", asked, [("20", False), ("20", True)])
m3 = tidalmirror.Mirror(data, lambda rk, t, slow: (None, "Not found on Tidal"), log=lambda s: None, clock=clock)
m3.set_on(True)
m3.report("21", "playing", 0, "phone", SONG)
check("not on Tidal: no song, and why", (m3.order()["tid"], m3.status()["now"]["why"]), (None, "Not found on Tidal"))

# ---- 3. Settings' list
m.set_on(True)
m.report("10", "playing", 0, "phone", SONG)
s = m.order()["seq"]
m.helper_says({"state": "loading", "seq": s})
check("listed when it starts in StormAmp, not started on Tidal yet",
      (m.status()["recent"][0]["title"], m.plays[0]["started"]), ("Copper Lanterns", False))
before = len(m.status()["recent"])
m.helper_says({"state": "playing", "seq": s})
m.helper_says({"state": "paused", "seq": s})
m.helper_says({"state": "playing", "seq": s})
check("...marked started once Tidal plays it, still once (a pause and play again isn't another)",
      (len(m.status()["recent"]) - before, m.plays[0]["started"]), (0, True))
m.helper_says({"state": "playing", "seq": s - 1})
check("an old play's word adds nothing", len(m.status()["recent"]) - before, 0)
check("the helper's running while it asks", m.status()["helper"]["running"], True)
clock.t += tidalmirror.HELPER_GONE + 1
check("...and not after it stops asking", m.status()["helper"]["running"], False)

# ---- 4. the key
k = m.key()
check("a key is made at once, long", len(k) >= 32, True)
check("...and kept", tidalmirror.Mirror(data, lambda *a: (None, None)).key(), k)
check("the right key passes", m.key_ok(k), True)
check("a wrong one doesn't", [m.key_ok(x) for x in (None, "", k[:-1], k + "x", "x" * len(k))], [False] * 5)

# ---- 5. app.py
import app  # noqa: E402

fake_matches = {}


class FakeBackup:
    _lock = threading.Lock()
    state = {"matches": fake_matches}
    saved = 0
    looked = []

    def match_for(self, td, t, force=False):
        self.looked.append(t["ratingKey"])
        r = {"status": "auto", "id": "9001", "fp": app.tidal.fingerprint(t)}
        fake_matches[t["ratingKey"]] = r
        return r

    def save(self):
        FakeBackup.saved += 1


class FakeTidal:
    backup = FakeBackup()
    signed = True

    def signed_in(self):
        return self.signed

    def connect(self):
        return object()


was_tidal = app.SERVICES["tidal"]
app.SERVICES["tidal"] = FakeTidal()
try:
    fp = app.tidal.fingerprint(SONG)
    fake_matches.update({"1": {"status": "auto", "id": 111, "fp": fp}, "2": {"status": "manual", "id": "222", "fp": fp},
                         "3": {"status": "review", "id": "333", "fp": fp}, "4": {"status": "skip", "id": None, "fp": fp},
                         "5": {"status": "none", "id": None, "fp": fp}, "6": {"status": "auto", "id": "666", "fp": ["old"]}})
    r = {rk: app._mirror_tidal_id(rk, SONG, False) for rk in "123456"}
    check("a sure match plays (auto, the owner's own)", (r["1"][0], r["2"][0]), ("111", "222"))
    check("an unsure one, one left off Tidal, one not found: nothing", [r[k][0] for k in "345"], [None] * 3)
    check("...each saying why", all(r[k][1] for k in "345"), True)
    check("a song changed in Plex since: looked up again (not now: in the background)", r["6"], (None, None))
    got = app._mirror_tidal_id("6", SONG, True)
    check("...the lookup finds it, and it's kept", (got, FakeBackup.looked, FakeBackup.saved > 0), (("9001", None), ["6"], True))
    check("never matched before: looked up", app._mirror_tidal_id("7", SONG, False), (None, None))
    FakeTidal.signed = False
    check("Tidal not signed in: says so", "isn't signed in" in (app._mirror_tidal_id("8", SONG, False)[1] or ""), True)
    FakeTidal.signed = True

    # the timeline report: only the owner's, only now, only when on
    seen = []
    real = app.mirror
    app.mirror = type("M", (), {"on": True, "report": lambda self, *a: seen.append(a)})()

    class Lib:
        def get(self, rk):
            return SONG

    app._lib["lib"] = Lib()

    class Fake:
        def __init__(self, uid, body):
            self.uid, self._b = uid, body
            self.px = type("P", (), {"timeline": lambda *a: None})()

        owner = property(lambda self: self.uid == app.OWNER)

        def _body(self):
            return self._b

        def _music(self, rk):
            pass

        def _send(self, code, body):
            return code

    body = {"ratingKey": "1", "state": "playing", "time": 0, "duration": 200000, "device": "device-1234"}
    app.Handler._api_timeline(Fake(app.OWNER, body), "/api/timeline", {}, None)
    check("the owner's play is followed", [a[:3] for a in seen], [("1", "playing", 0)])
    seen.clear()
    app.Handler._api_timeline(Fake("plex:77", body), "/api/timeline", {}, None)
    check("someone else's isn't (it's the owner's Tidal)", seen, [])
    app.Handler._api_timeline(Fake(app.OWNER, {**body, "when": 1700000000}), "/api/timeline", {}, None)
    check("a play kept offline and sent later isn't", seen, [])
    app.mirror.on = False
    app.Handler._api_timeline(Fake(app.OWNER, body), "/api/timeline", {}, None)
    check("turned off: nothing", seen, [])
    app.mirror.on = True
    app.mirror.report = lambda *a: 1 / 0
    check("a fault in it never stops the report reaching Plex",
          app.Handler._api_timeline(Fake(app.OWNER, body), "/api/timeline", {}, None), 200)
    app.mirror = real
finally:
    app.SERVICES["tidal"] = was_tidal


# ---- 6. stand-ins
def tr(tid, title, album, aid="A1", artist="Quillon Vey", atmos=False):
    return {"ratingKey": tid, "title": title, "artist": artist, "album": album, "artistId": aid, "atmos": atmos}


class FakeTD:
    """Tidal's answers, made up: two artists called "Marrow Bell", one "Quillon Vey", one "Ostra Kell"."""
    ARTISTS = [{"id": "A1", "name": "Quillon Vey"}, {"id": "A2", "name": "Quillon Vey Tribute"},
               {"id": "M1", "name": "Marrow Bell"}, {"id": "M2", "name": "Marrow Bell"}, {"id": "O1", "name": "Ostra Kell"},
               {"id": "F1", "name": "Fenwick"}, {"id": "V1", "name": "Various Artists"}]
    SONGS = [tr("t1", "Tin Harbour", "Glasshouse Tides"), tr("t2", "Low Signal", "Glasshouse Tides (Deluxe Edition)"),
             tr("t3", "Tin Harbour (Atmos)", "Glasshouse Tides", atmos=True),
             tr("t4", "Glasshouse Tides Cover", "Glasshouse Tides", aid="A2", artist="Quillon Vey Tribute"),
             tr("t5", "Paper Weather", "Other Record")]
    TOP = {"A1": [tr("p1", "First", "X"), tr("p2", "Second", "X"), tr("p3", "Third", "X"), tr("p4", "Dolby", "X", atmos=True)],
           "O1": [tr("o1", "Kell One", "Y", aid="O1", artist="Ostra Kell")]}

    def __init__(self):
        self.calls = []

    def search_artists(self, q):
        self.calls.append(("artists", q))
        return [a for a in self.ARTISTS if q.lower() in a["name"].lower()]

    def search(self, q, limit=10):
        self.calls.append(("search", q))
        return [s["ratingKey"] for s in self.SONGS if s["album"].split(" (")[0].lower() in q.lower()][:limit]

    def tracks(self, ids):
        return [s for s in self.SONGS if s["ratingKey"] in ids]

    def top_tracks(self, aid, most=10):
        self.calls.append(("top", aid))
        return self.TOP.get(aid, [])


import random  # noqa: E402

td = FakeTD()
si = tidalmirror.StandIns(clock=clock, rng=random.Random(4))
picks = {si.pick(td, SONG)[0]["ratingKey"] for _ in range(20)}
check("the same album on Tidal: one of its songs (any edition), the artist's own, in stereo", picks, {"t1", "t2"})
check("...the artist looked up once, kept", sum(1 for c in td.calls if c[0] == "artists"), 1)
gone = {**SONG, "album": "Never On Tidal"}
turns = [si.pick(td, gone)[0]["ratingKey"] for _ in range(6)]
check("no such album: the artist's popular songs, a different one each time (never the Atmos-only one)",
      (sorted(set(turns)), all(a != b for a, b in zip(turns, turns[1:]))), (["p1", "p2", "p3"], True))
check("...the top songs asked for once", sum(1 for c in td.calls if c[0] == "top"), 1)
c, why = si.pick(td, {**SONG, "artist": "Marrow Bell"})
check("two artists of that name on Tidal: none (never the wrong one paid)", (c, "more than one" in why), (None, True))
c, why = si.pick(td, {**SONG, "artist": "Nobody Atall"})
check("an artist Tidal hasn't got: none, and why", (c, "hasn't got" in why), (None, True))
c, _ = si.pick(td, {**SONG, "artist": "Ostra Kell feat. Quillon Vey", "album": ""})
check("\"A feat. B\": A's song", c and c["ratingKey"], "o1")
c, _ = si.pick(td, {**SONG, "artist": "Fenwick & the Lamps", "album": ""})
check("\"A & B\" isn't cut to an artist called A", c, None)
c, _ = si.pick(td, {**SONG, "artist": "Nobody Atall", "albumArtist": "Various Artists", "album": ""})
check("Various Artists is never taken for an artist", c, None)
clock.t += tidalmirror.KEEP + 1
si.pick(td, gone)
check("lookups are asked for again after a while", td.calls.count(("top", "A1")), 2)

# the Mirror shows the stand-in
m4 = tidalmirror.Mirror(data, lambda rk, t, slow: ("p1", "Not found on Tidal", "First · Quillon Vey"),
                        log=lambda s: None, clock=clock)
m4.set_on(True)
m4.report("30", "playing", 0, "phone", SONG)
check("a stand-in plays, and Settings says which", (m4.order()["tid"], m4.status()["now"]["standin"]), ("p1", "First · Quillon Vey"))
m4.helper_says({"state": "playing", "seq": m4.order()["seq"]})
check("...in the list too", m4.status()["recent"][0]["standin"], "First · Quillon Vey")
m4.set_standin(True)
check("the switch is remembered", tidalmirror.Mirror(data, lambda *a: (None, None), clock=clock).standin, True)
m4.set_standin(False)

# app.py: only with the switch on, only for none/review
FakeTidal.connect = lambda self: td
app.SERVICES["tidal"] = FakeTidal()
try:
    check("switch off: no stand-in for a song not found", app._mirror_tidal_id("5", SONG, True), (None, "Not found on Tidal"))
    app.mirror.set_standin(True)
    check("switch on: looked for in the background", [app._mirror_tidal_id(k, SONG, False) for k in "35"], [(None, None)] * 2)
    got = {k: app._mirror_tidal_id(k, SONG, True) for k in "35"}
    check("...a stand-in for one not found, and one waiting in Review",
          [(g[0] in ("t1", "t2"), len(g)) for g in got.values()], [(True, 3), (True, 3)])
    check("...saying why the song itself isn't played", got["3"][1].startswith("Its Tidal match isn't sure"), True)
    check("one the owner skipped: still none", app._mirror_tidal_id("4", SONG, True)[0], None)
    check("a sure match: itself, not a stand-in", app._mirror_tidal_id("1", SONG, True), ("111", None))
    marrow = {**SONG, "artist": "Marrow Bell"}
    fake_matches["9"] = {"status": "none", "id": None, "fp": app.tidal.fingerprint(marrow)}
    got = app._mirror_tidal_id("9", marrow, True)
    check("no stand-in to be had: none, saying both whys", (got[0], "Not found" in got[1] and "more than one" in got[1]),
          (None, True))
    FakeTidal.signed = False
    check("Tidal signed out: says so", "isn't signed in" in (app._mirror_tidal_id("5", SONG, False)[1] or ""), True)
    FakeTidal.signed = True
    app.mirror.set_standin(False)
finally:
    app.SERVICES["tidal"] = was_tidal

# ---- 7. the Play On status
m5 = tidalmirror.Mirror(data, lambda rk, t, slow: ("t" + rk, None), log=lambda s: None, clock=clock)
m5.set_on(True)
m5.report("40", "playing", 0, "pcapp1234", SONG)
first = m5.order()["seq"]
clock.t += 5
m5.report("40", "playing", 5000, "pcapp1234.2", SONG, soft=True)
check("the status (device.tab) of the song being reported: the same play", (m5.order()["seq"], m5.target["seen"]), (first, clock.t))
m5.report("41", "playing", 0, "pcapp1234.2", SONG2, soft=True)
check("...another song in it while the play reports come: they lead, it's ignored", m5.order()["tid"], "t40")
m5.report("40", "paused", 6000, "pcapp1234.2", SONG, soft=True)
check("...nor a pause in it", m5.order()["state"], "playing")
for _ in range(4):                                  # (the play reports stop; the status goes on every 15 s)
    clock.t += 15
    m5.report("40", "playing", 0, "pcapp1234.2", SONG, soft=True)
check("play reports gone quiet: the status alone keeps it playing, past the 40 s", (m5.order()["seq"], m5.order()["state"]), (first, "playing"))
m5.report("41", "playing", 0, "pcapp1234.2", SONG2, soft=True)
check("...and the next song is followed", (m5.order()["tid"], m5.order()["seq"] > first), ("t41", True))
second = m5.order()["seq"]
m5.report("41", "paused", 3000, "pcapp1234.2", SONG2, soft=True)
check("...a pause", m5.order()["state"], "paused")
m5.report("41", "playing", 3000, "pcapp1234.2", SONG2, soft=True)
check("...playing again: the same play", (m5.order()["seq"], m5.order()["state"]), (second, "playing"))
m5.report("41", "playing", 4000, "phone5678", SONG2, soft=True)
check("another player's status never takes over one that's playing", m5.target["dev"], "pcapp1234.2")
m5.report("41", "playing", 9000, "pcapp1234", SONG2)
check("the play reports back: the same play (no restart on Tidal)", (m5.order()["seq"], m5.order()["state"]), (second, "playing"))
m5.report(None, "stopped", 0, "phone5678", None, soft=True)
check("another player's 'nothing playing' changes nothing", m5.order()["state"], "playing")
clock.t += tidalmirror.QUIET + 1
m5.report(None, "stopped", 0, "pcapp1234.2", None, soft=True)
check("its own, once its play reports are quiet: stopped", m5.order()["state"], "stopped")
clock.t += 1
m5.report("42", "playing", 0, "phone5678", SONG, soft=True)
check("nothing playing: a player's status starts it", (m5.order()["tid"], m5.target["dev"]), ("t42", "phone5678"))
check("a play report from a player of the same name is that player", tidalmirror._same_device("abc12345", "abc12345.7"), True)
check("...but not another", tidalmirror._same_device("abc12345", "abc123456.7"), False)

# app.py: the owner's statuses only, their own songs only
said = []
real = app.mirror
app.mirror = type("M", (), {"on": True, "report": lambda self, *a, **k: said.append((a[:4], k))})()
app._lib["lib"] = Lib()


class Status:
    def __init__(self, uid, body, scope=None):
        self.uid, self._b, self.api_scope = uid, body, scope

    owner = property(lambda self: self.uid == app.OWNER)


def status(body, uid=None, scope=None):
    said.clear()
    h = Status(uid or app.OWNER, body, scope)
    if h.owner and app.mirror.on and not h.api_scope:
        app.Handler._mirror_status(h, body)
    return list(said)


st = {"id": "pcapp1234.2", "kind": "web", "state": {"track": {"ratingKey": "1"}, "playing": True, "pos": 12.5}}
check("the owner's player: followed (soft), pos in ms", status(st), [(("1", "playing", 12500, "pcapp1234.2"), {"soft": True})])
check("paused", status({**st, "state": {**st["state"], "playing": False}})[0][0][1], "paused")
check("nothing playing: a stop for that player", status({**st, "state": {"track": None}}),
      [((None, "stopped", 0, "pcapp1234.2"), {"soft": True})])
check("a Chromecast it drives: not followed", status({**st, "kind": "cast"}), [])
check("a Tidal or phone song: not followed", [status({**st, "state": {**st["state"], "track": {"ratingKey": k}}}) for k in ("tidal-9", "local:3")], [[], []])
check("an API key's: not followed", status(st, scope="read"), [])
app.mirror.report = lambda *a, **k: 1 / 0
try:
    app.Handler._mirror_status(Status(app.OWNER, st), st)
    check("a fault in it never gets in the way", True, True)
except Exception as e:
    check("a fault in it never gets in the way", repr(e), None)
app.mirror = real

# ---- 8. two players at once
m6 = tidalmirror.Mirror(data, lambda rk, t, slow: ("t" + rk, None), log=lambda s: None, clock=clock)
m6.set_on(True)
m6.report("1", "playing", 0, "phoneAAAA", SONG)
clock.t += 3
m6.report("2", "playing", 0, "pcBBBBBBB", SONG2)
started = m6.order()["seq"]
check("the one that started last is followed", m6.order()["tid"], "t2")
for _ in range(3):
    clock.t += 5
    m6.report("1", "playing", 0, "phoneAAAA", SONG)
    clock.t += 5
    m6.report("2", "playing", 0, "pcBBBBBBB", SONG2)
check("...the other's ongoing song never takes it back (no restart on Tidal)", (m6.order()["tid"], m6.order()["seq"]), ("t2", started))
clock.t += 5
m6.report("3", "playing", 0, "phoneAAAA", SONG)
check("...its next song does (it started last)", m6.order()["tid"], "t3")
clock.t += 5
m6.report("2", "playing", 0, "pcBBBBBBB", SONG2)
check("...and then the first's ongoing one doesn't", m6.order()["tid"], "t3")
m6.report("3", "stopped", 0, "phoneAAAA", SONG)
clock.t += 5
m6.report("2", "playing", 0, "pcBBBBBBB", SONG2)
check("the followed one stopping: the one still playing is followed", m6.order()["tid"], "t2")
m6.report("2", "paused", 0, "pcBBBBBBB", SONG2)
clock.t += 5
m6.report("3", "playing", 0, "phoneAAAA", SONG)
check("...or pausing", m6.order()["tid"], "t3")

# ---- 9. Tidal taken by another device
logs = []
m7 = tidalmirror.Mirror(data, lambda rk, t, slow: ("t" + rk, None), log=logs.append, clock=clock)
m7.set_on(True)
m7.report("1", "playing", 0, "phoneAAAA", SONG)
m7.helper_says({"state": "taken", "seq": m7.order()["seq"], "msg": "Tidal is playing on another device"})
check("taken: held, no order for the helper", (m7.held is not None, m7.order()), (True, None))
check("...said in the log", any("another device" in x for x in logs), True)
for rk in ("2", "3", "4"):
    clock.t += 200
    m7.report(rk, "playing", 0, "phoneAAAA", SONG)
check("...nothing played, not even the next songs, while you keep listening", (m7.held is not None, m7.order()), (True, None))
check("...Settings says so (Resume After 120 minutes unless changed)",
      (m7.status()["held"] is not None, m7.status()["resumeAfter"]), (True, 120))
check("...still listed as what's playing", m7.status()["now"]["title"], "Copper Lanterns")
check("held over a restart", tidalmirror.Mirror(data, lambda *a: (None, None), clock=clock).held is not None, True)
taken = m7.held
m7.report("4", "stopped", 0, "phoneAAAA", SONG)
clock.t = taken + 120 * 60 - 10                      # (a long break doesn't end it: only the time since it was taken)
m7.report("6", "playing", 0, "phoneAAAA", SONG)
check("not yet Resume After: still held", (m7.held is not None, m7.order()), (True, None))
clock.t = taken + 120 * 60 + 1
m7.report("7", "playing", 0, "phoneAAAA", SONG)
check("Resume After passed: takes Tidal back with that song", (m7.held, m7.order()["tid"]), (None, "t7"))
check("...said in the log", any("playing along on Tidal again" in x for x in logs), True)
m7.set_resume_after(30)
check("Resume After changed: kept", (tidalmirror.Mirror(data, lambda *a: (None, None), clock=clock).resume_after,
                                     m7.status()["resumeAfter"]), (30, 30))
m7.hold()
taken = m7.held
m8 = tidalmirror.Mirror(data, lambda rk, t, slow: ("t" + rk, None), log=lambda s: None, clock=clock)
clock.t = taken + 30 * 60 + 1
m8.report("8", "playing", 0, "phoneAAAA", SONG)
check("...and counted from when it was taken, over a restart", (m8.held, m8.order()["tid"]), (None, "t8"))
m7.set_resume_after(0)
m7.hold()
clock.t += 3 * 86400
m7.report("9", "playing", 0, "phoneAAAA", SONG)
check("Resume After 0: only Resume Now", (m7.held is not None, m7.order()), (True, None))
for bad, want in ((-5, 0), (99999, 1440), ("45", 45), (12.7, 12)):
    m7.set_resume_after(bad)
    check(f"Resume After {bad!r} -> {want}", m7.resume_after, want)
for bad in ("soon", None, True, [5], float("inf"), float("nan")):
    try:
        m7.set_resume_after(bad)
        check(f"Resume After {bad!r} refused", "taken", "refused")
    except (TypeError, ValueError):
        pass
m7.set_resume_after(0)
m7.report("9", "playing", 0, "phoneAAAA", SONG)
m7.hold()
check("Resume: it was held", m7.resume(), True)
check("...plays along again with the song playing now", m7.order()["tid"], "t9")
check("...and isn't held now", m7.resume(), False)
m7.hold()
m7.set_on(False)
m7.set_on(True)
check("turning it off and on again: not held", m7.held, None)

# ---- 10. Check on Last.fm (lastfmcheck.py), against a stand-in Last.fm: nothing real is asked
import json  # noqa: E402
import urllib.parse  # noqa: E402
import lastfmcheck  # noqa: E402

d10 = os.path.join(data, "lfm")
os.makedirs(d10, exist_ok=True)
KEY = {"k": "fake-lastfm-key-0123456789"}
LFM = {"plays": [], "error": None, "asked": []}


def fake_lastfm(url):
    q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(url).query))
    LFM["asked"].append(q)
    if LFM["error"]:
        return {"error": LFM["error"], "message": "no"}
    got = [p for p in LFM["plays"] if int(q["from"]) <= p[0] <= int(q["to"])]
    got.sort(key=lambda p: -p[0])
    n, size = int(q["page"]), int(q["limit"])
    pages = max(1, -(-len(got) // size))
    tracks = [{"artist": {"#text": a}, "name": t, "date": {"uts": str(w)}} for w, a, t in got[(n - 1) * size:n * size]]
    if n == 1:
        tracks.insert(0, {"artist": {"#text": "Quillon Vey"}, "name": "Copper Lanterns", "@attr": {"nowplaying": "true"}})
    return {"recenttracks": {"track": tracks, "@attr": {"totalPages": str(pages), "page": str(n)}}}


def settle(m):
    for _ in range(200):
        if not m._lf["busy"]:
            return
        time.sleep(0.02)


stand = {"4": ("t4", "Not found on Tidal", "Umberlight · Marrowfen")}
c10 = Clock()
c10.t = 2_000_000.0
m10 = tidalmirror.Mirror(d10, lambda rk, t, slow: stand.get(rk, ("t" + rk, None)), log=lambda s: None, clock=c10,
                         lastfm_key=lambda: KEY["k"], lastfm_get=fake_lastfm)
m10.set_on(True)
SONG3 = {"title": "Saltmarsh Choir", "artist": "Quillon Vey", "album": "Glasshouse Tides", "duration": 210000}
SONG4 = {"title": "Ninefold Harbour", "artist": "Marrowfen", "album": "Umberlight Live", "duration": 240000}


def listen(rk, song, secs):
    m10.report(rk, "playing", 0, "phoneAAAA", song)
    m10.helper_says({"state": "playing", "seq": m10.order()["seq"]})
    at = c10.t
    for s in range(10, secs + 1, 10):
        c10.t = at + s
        m10.report(rk, "playing", s * 1000, "phoneAAAA", song)
    c10.t = at + secs + 1
    return at


t1 = listen("1", SONG, 150)          # heard 150 of 200 s: counts
t2 = listen("2", SONG2, 10)          # 10 of 180 s: too short for Last.fm
t3 = listen("3", SONG3, 210)         # all of it, but Tidal didn't send it
t4 = listen("4", SONG4, 240)         # a stand-in: Tidal played Umberlight
t5 = listen("1", SONG, 200)          # the same song again
m10.report("1", "stopped", 200000, "phoneAAAA", SONG)
check("heard: kept for each play", [p["heard"] for p in m10.plays], [200, 240, 210, 10, 150])
check("lengths kept", [p["dur"] for p in m10.plays], [200, 240, 210, 180, 200])
LFM["plays"] = [(int(t1) + 3, "Quillon Vey", "Copper Lanterns (2019 Remaster)"),
                (int(t1) + 4, "Somebody Else", "Copper Lanterns"),
                (int(t4) + 2, "Marrowfen", "Umberlight"),
                (int(t1) - 4000, "Quillon Vey", "Saltmarsh Choir")]           # (long before: not this play)
check("off until a username is given", (m10.check_lastfm(force=True), m10.status()["lastfm"]["user"]), (False, None))
for bad in ("no spaces", "x", "a" * 16, "9lives", "<b>"):
    try:
        m10.set_lastfm_user(bad)
        check(f"username {bad!r} refused", "taken", "refused")
    except ValueError:
        pass
m10.set_lastfm_user("quillonfan")
check("a check starts", m10.check_lastfm(force=True), True)
settle(m10)
seen = [p.get("seen") for p in reversed(m10.plays)]
check("before the wait: Seen, or Waiting", seen, [int(t1) + 3, None, None, int(t4) + 2, None])
c10.t += lastfmcheck.WAIT
check("checked again once due", m10.check_lastfm(), True)    # (WAIT is longer than CHECK_EVERY)
settle(m10)
seen = [p.get("seen") for p in reversed(m10.plays)]
check("after the wait: Seen / Too Short / Not Seen / Seen (its stand-in) / the second play Not Seen",
      seen, [int(t1) + 3, "short", False, int(t4) + 2, False])
check("...a Last.fm play counts for one play only, the nearest", seen.count(int(t1) + 3), 1)
check("not due again straight away", m10.check_lastfm(), False)
LFM["plays"].append((int(t5) + 1, "Quillon Vey", "Copper Lanterns"))          # (Tidal sent it late)
c10.t += tidalmirror.CHECK_EVERY + 1
check("due again later (some aren't seen yet)", m10.check_lastfm(), True)
settle(m10)
check("...a late one turns up: Seen", m10.plays[0]["seen"], int(t5) + 1)
st = m10.status()
check("Settings' count for the last 7 days", st["lastfm"]["week"], {"seen": 3, "notSeen": 1, "short": 1, "waiting": 0})
check("...and each play's mark", [r["seen"] for r in st["recent"]], [int(t5) + 1, int(t4) + 2, False, "short", int(t1) + 3])
check("...whether there's a key, never the key", (st["lastfm"]["hasKey"], KEY["k"] in json.dumps(st)), (True, False))
check("only ever read (user.getRecentTracks), as that user, with the key",
      {(q["method"], q["user"], q["api_key"]) for q in LFM["asked"]}, {("user.getrecenttracks", "quillonfan", KEY["k"])})
check("kept over a restart", [p.get("seen") for p in tidalmirror.Mirror(d10, lambda *a: (None, None), clock=c10).plays],
      [int(t5) + 1, int(t4) + 2, False, "short", int(t1) + 3])
KEY["k"] = None
c10.t += 1
m10.check_lastfm(force=True)
settle(m10)
check("no key: says where to add one", "Information Providers" in (m10.status()["lastfm"]["error"] or ""), True)
KEY["k"] = "fake-lastfm-key-0123456789"
LFM["error"] = 17
c10.t += 1
m10.check_lastfm(force=True)
settle(m10)
check("hidden listening: says how to fix it", "Hide Recent Listening" in (m10.status()["lastfm"]["error"] or ""), True)
LFM["error"] = None
c10.t += 1
m10.check_lastfm(force=True)
settle(m10)
check("...and clears once it works", m10.status()["lastfm"]["error"], None)
LFM["plays"] = [(int(t1) + 5 + i % 600, "Filler", f"Song {i}") for i in range(1, 450)] + LFM["plays"]
for p in m10.plays:
    p.pop("seen", None)
c10.t += 1
m10.check_lastfm(force=True)
settle(m10)
check("many pages read", (m10.plays[-1]["seen"], max(int(q["page"]) for q in LFM["asked"])), (int(t1) + 3, 3))
m10.set_lastfm_user("")
check("username cleared: off, marks gone", (m10.status()["lastfm"]["user"], [r.get("seen") for r in m10.status()["recent"]]),
      (None, [None] * 5))
check("same song: remaster and featured artists", (
    lastfmcheck.same_song("Copper Lanterns", "Quillon Vey", "Copper Lanterns - 2019 Remaster", "Quillon Vey"),
    lastfmcheck.same_song("Copper Lanterns", "Quillon Vey feat. Marrowfen", "Copper Lanterns (feat. Marrowfen)", "Quillon Vey"),
    lastfmcheck.same_song("Copper Lanterns", "Quillon Vey", "Brindlewick", "Quillon Vey"),
    lastfmcheck.same_song("Copper Lanterns", "Quillon Vey", "Copper Lanterns", "Marrowfen")), (True, True, False, False))

# ---- 11. Live Check
d11 = os.path.join(data, "live")
os.makedirs(d11, exist_ok=True)
c11 = Clock()
c11.t = 3_000_000.0
logs11 = []
m11 = tidalmirror.Mirror(d11, lambda rk, t, slow: ("t" + rk, None), log=logs11.append, clock=c11)
m11.set_on(True)
check("Tell Me When It Stops: on unless turned off", m11.status()["notify"], True)


def play11(rk, song):
    m11.report(rk, "playing", 0, "phoneAAAA", song)
    q = m11.order()["seq"]
    m11.helper_says({"state": "playing", "seq": q})
    return q


def run11(rk, song, secs, tidal_moves=True, track=None, start=0.0, step=10):
    """StormAmp playing for secs, with a beat every step s: Tidal's clock moving with it, or not."""
    q = m11.order()["seq"]
    t = start
    for _ in range(0, secs, step):
        c11.t += step
        t = t + step if tidal_moves else t
        m11.report(rk, "playing", int((c11.t - c11.t0) * 1000), "phoneAAAA", song)
        m11.beat({"seq": q, "page": {"t": t, "playing": tidal_moves, "track": track or "t" + rk, "title": song["title"]},
                  "posts": []})
    return t


def pass11(rk, song, secs, beat=None, poll=True):
    """Time passing with the player reporting every 10 s (as players do: a gap of more than STALE s with no reports
    is a player out of reach, see 12), the helper polling, and its beat (if given) the same each time."""
    for _ in range(0, secs, 10):
        c11.t += 10
        if poll:
            m11.next(None)
        m11.report(rk, "playing", 1000, "phoneAAAA", song)
        if beat:
            m11.beat(beat)


c11.t0 = c11.t
s1 = play11("1", SONG)
check("a song just started: waiting for Tidal", m11.status()["live"]["state"], "waiting")
run11("1", SONG, 60)
st11 = m11.status()
check("Tidal's clock moving on the right song: ok, at its place", (st11["live"]["state"], st11["live"]["pos"]), ("ok", 60.0))
check("...time on Tidal counted from Tidal's own clock", m11.plays[0]["tidal"], 60.0)
check("...no notification", m11.alert(), None)

# stuck: Tidal stops moving
c11.t0 = c11.t
v0 = m11.version
run11("1", SONG, 40, tidal_moves=False, start=60.0)
o = m11.order()
check("Tidal not moving: tried once more (the order asks again)", (o["retry"], m11.version > v0), (1, True))
check("...logged", any("not playing on Tidal" in x for x in logs11) and any("trying the song again" in x for x in logs11), True)
check("...not told yet (given its moment)", m11.alert(), None)
pass11("1", SONG, tidalmirror.START_GRACE + 1,
       beat={"seq": s1, "page": {"t": 60.0, "playing": False, "track": "t1", "title": SONG["title"]}, "posts": []})
run11("1", SONG, tidalmirror.LIVE_GRACE + 10, tidal_moves=False, start=60.0)
st11 = m11.status()
check("still not: Not Playing on Tidal, and why", (st11["live"]["state"], "isn't playing" in (st11["live"]["why"] or "")),
      ("trouble", True))
check("...not tried a third time", m11.order()["retry"], 1)
a = m11.alert()
check("...told to the phone once, with the song", (a and a["song"], a and a["id"].startswith("tidalpay:")),
      ("Copper Lanterns · Quillon Vey", True))
check("...marked on the play", bool(m11.plays[0].get("trouble")), True)
first_alert = a["id"]
run11("1", SONG, 30, tidal_moves=False, start=60.0)
check("...and not told again for the same song", m11.alert()["id"], first_alert)
# it recovers
run11("1", SONG, 20, start=60.0)
check("moving again: ok, and logged", (m11.status()["live"]["state"], logs11[-1].endswith("playing along on Tidal again")),
      ("ok", True))

# the wrong song on Tidal's page
s2 = play11("2", SONG2)
c11.t0 = c11.t
run11("2", SONG2, tidalmirror.START_GRACE + 20, track="t999")
check("Tidal's page on another song: not ok", any("on a different song" in x for x in logs11), True)
check("...and that time isn't counted as on Tidal", m11.plays[0]["tidal"], 0)
check("...a new song gets its own try", m11.order()["retry"], 1)
pass11("2", SONG2, tidalmirror.START_GRACE + 1,
       beat={"seq": s2, "page": {"t": 5.0, "playing": True, "track": "t999", "title": SONG2["title"]}, "posts": []})
run11("2", SONG2, tidalmirror.LIVE_GRACE + 10, track="t999")
check("...another song's trouble within 10 minutes isn't told again", m11.alert()["id"], first_alert)
c11.t += tidalmirror.NOTIFY_GAP
s3 = play11("3", SONG)
pass11("3", SONG, tidalmirror.START_GRACE + 1)
m11.beat({"seq": s2, "page": {"t": 5, "playing": True, "track": "t2", "title": "x"}, "posts": []})
pass11("3", SONG, tidalmirror.LIVE_GRACE + 1)   # (the helper polling, but no beat for this song)
m11.status()
pass11("3", SONG, tidalmirror.START_GRACE + 1)
pass11("3", SONG, tidalmirror.LIVE_GRACE + 1)
check("no beat for this song: Tidal's page hasn't started it", m11.status()["live"]["why"], "Tidal's page hasn't started this song")
check("...told again after 10 minutes", m11.alert()["id"] != first_alert, True)

# the helper gone: not retried (nothing to retry with), and told
s4 = play11("4", SONG)
for step in (35, tidalmirror.HELPER_GONE + 1 - 35):     # (the player reporting, within STALE; the helper silent)
    c11.t += step
    m11.report("4", "playing", 1000, "phoneAAAA", SONG)
st11 = m11.status()
check("the helper gone: says so, not retried", (st11["live"]["why"], m11.order()["retry"]),
      ("The Tidal player on the StormAmp PC isn't running", 0))

# signed out of Tidal: not retried, told once a day (the owner's choice), over restarts too
def signed_out(rk):
    q = play11(rk, SONG)
    m11.helper_says({"state": "signin", "seq": q, "msg": "Sign in to Tidal"})
    pass11(rk, SONG, tidalmirror.START_GRACE + 1)
    return m11.status()


c11.t += tidalmirror.NOTIFY_GAP + 1
st11 = signed_out("7")
a = m11.alert()
check("signed out: says so, not retried, told", ("Signed out" in st11["live"]["why"], m11.order()["retry"],
                                                 "Signed out" in a["why"] and a["at"] == c11.t), (True, 0, True))
out_alert = a["id"]
for rk in ("8", "9"):
    c11.t += tidalmirror.NOTIFY_GAP + 60
    signed_out(rk)
check("...still signed out an hour on: not told again", m11.alert()["id"], out_alert)
check("...remembered over a restart", tidalmirror.Mirror(d11, lambda *a: (None, None), clock=c11).signout_told,
      m11.signout_told)
c11.t += tidalmirror.SIGNOUT_GAP
signed_out("7")
check("...told again a day later", m11.alert()["id"] != out_alert, True)
m11.helper_says({"state": "playing", "seq": m11.order()["seq"]})

# Tell Me When It Stops off
m11.set_notify(False)
check("the switch off: kept", tidalmirror.Mirror(d11, lambda *a: (None, None), clock=c11).notify, False)
c11.t += tidalmirror.NOTIFY_GAP + 1
was = m11.alert()["id"]
s5 = play11("5", SONG2)
pass11("5", SONG2, tidalmirror.START_GRACE + tidalmirror.LIVE_GRACE + 5)
m11.status()
pass11("5", SONG2, tidalmirror.START_GRACE + tidalmirror.LIVE_GRACE + 5)
m11.status()
check("...trouble isn't told to the phone", m11.alert()["id"], was)
m11.set_notify(True)

# held: never trouble
m11.helper_says({"state": "taken", "seq": m11.order()["seq"], "msg": "Tidal is playing on another device"})
check("Tidal taken by another device: held, not trouble", m11.status()["live"]["state"], "held")
m11.resume()

# the page's sends: where and status only, numbers blanked; a report marks the plays
s6 = play11("6", SONG)
c11.t0 = c11.t
run11("6", SONG, 40)
m11.beat({"seq": s6, "page": {"t": 41, "playing": True, "track": "t6", "title": "x"},
          "posts": ["POST tidal.com/api/event-batch 200", "PUT api.tidal.com/v1/users/123456789/playqueue 204",
                    "POST tidal.com/api/event-batch 200", "nonsense", "POST tidal.com/x 2oo"]})
st11 = m11.status()
addrs = {a["addr"]: a for a in st11["reports"]["addrs"]}
check("sends kept by where, counted, numbers blanked", sorted((k, v["n"], v["status"], v["report"]) for k, v in addrs.items()),
      sorted([("PUT api.tidal.com/v1/users/:id/playqueue", 1, 204, False), ("POST tidal.com/api/event-batch", 2, 200, True)]))
check("...no account number kept", "123456789" in json.dumps(st11), False)
check("a play report that went through: the play's Reported to Tidal", (bool(st11["reports"]["at"]), bool(m11.plays[0].get("reported"))),
      (True, True))
m11.beat({"seq": s6, "page": None, "posts": ["POST tidal.com/api/event-batch 500"]})
check("...one that failed doesn't count", addrs["POST tidal.com/api/event-batch"]["n"] + 1,
      {a["addr"]: a for a in m11.status()["reports"]["addrs"]}["POST tidal.com/api/event-batch"]["n"])
for i in range(tidalmirror.ADDRS_MOST + 10):
    m11.beat({"seq": s6, "page": None, "posts": [f"POST tidal.com/p{i}x 200"]})
check("at most ADDRS_MOST addresses kept", len(m11.status()["reports"]["addrs"]), tidalmirror.ADDRS_MOST)

# the tally
m11.report("6", "stopped", 0, "phoneAAAA", SONG)
tally = m11.status()["tally"]
check("the week's tally: songs, listening, on Tidal, counted, not counted, reported",
      (tally["songs"] >= 4, tally["onTidal"] <= tally["heard"], tally["counted"] >= 2, tally["missed"] >= 1, tally["reported"] >= 1),
      (True, True, True, True, True))
check("...and in Settings' list: each play's time on Tidal", all("tidal" in r for r in m11.status()["recent"][:3]), True)
bad = [{"seq": "x", "page": "y", "posts": "z"}, {"seq": True, "page": {"t": "soon", "playing": "yes"}, "posts": [5, None]},
       {"seq": s6, "page": {"t": -5, "playing": True, "track": 9}, "posts": ["GET a b c d 200" * 50]}, {}]
try:
    for b in bad:
        m11.beat(b)
    check("odd beats never break it", m11.status()["on"], True)
except Exception as e:
    check("odd beats never break it", repr(e), None)

# "Finished on Tidal" is only so near the song's end (14 Dec 2026: songs paused a few seconds in and called finished,
# with Live Check none the wiser): early, it's trouble, logged and tried again; at the end, all's well
c11.t += tidalmirror.NOTIFY_GAP + 1
s13 = play11("13", SONG)
m11.beat({"seq": s13, "page": {"t": 3.0, "d": 240.0, "playing": True, "track": "t13", "title": SONG["title"]}, "posts": []})
c11.t += 3
early = {"seq": s13, "page": {"t": 6.0, "d": 240.0, "playing": False, "track": "t13", "title": SONG["title"]}, "posts": []}
m11.beat(early)
m11.helper_says({"state": "idle", "seq": s13, "msg": "Finished on Tidal"})
pass11("13", SONG, tidalmirror.START_GRACE + 1, beat=early)
check("Finished on Tidal 6 s into a 4-minute song: trouble, tried again",
      (m11.order()["retry"], any("stopped the song early, at 0:06" in x for x in logs11)), (1, True))
s14 = play11("14", SONG2)
m11.beat({"seq": s14, "page": {"t": 232.0, "d": 240.0, "playing": True, "track": "t14", "title": SONG2["title"]}, "posts": []})
c11.t += 8
end14 = {"seq": s14, "page": {"t": 239.4, "d": 240.0, "playing": False, "track": "t14", "title": SONG2["title"]}, "posts": []}
m11.beat(end14)
m11.helper_says({"state": "idle", "seq": s14, "msg": "Finished on Tidal"})
pass11("14", SONG2, tidalmirror.START_GRACE + tidalmirror.LIVE_GRACE + 5, beat=end14)
check("...at the song's end: ok, not tried again", (m11.status()["live"]["state"], m11.order()["retry"]), ("ok", 0))
m11.report("14", "stopped", 0, "phoneAAAA", SONG2)

# ---- 12. A player out of reach for longer than STALE, then back on the same song (audit 11 Dec 2026, 6): the helper
# is told at once and given its moment (it resumes where Tidal paused), never a retry from 0, never an alert, and a
# second gap in the same song the same
d12 = os.path.join(data, "gap")
os.makedirs(d12, exist_ok=True)
c12 = Clock()
c12.t = 5_000_000.0
m12 = tidalmirror.Mirror(d12, lambda rk, t, slow: ("t" + rk, None), log=lambda s: None, clock=c12)
m12.set_on(True)
m12.report("1", "playing", 0, "phoneAAAA", SONG)
q12 = m12.order()["seq"]
m12.helper_says({"state": "playing", "seq": q12})
pos12 = {"t": 0.0, "at": 0}


def run12(secs, moving=True):
    for _ in range(0, secs, 10):
        c12.t += 10
        pos12["at"] += 10000
        pos12["t"] += 10 if moving else 0
        m12.report("1", "playing", pos12["at"], "phoneAAAA", SONG)
        m12.beat({"seq": q12, "page": {"t": pos12["t"], "playing": moving, "track": "t1", "title": SONG["title"]}, "posts": []})


def gap12():
    """No reports for STALE + 20 s: Tidal plays on until the order says stopped, then the helper pauses it."""
    for i in range(10, tidalmirror.STALE + 21, 10):
        c12.t += 10
        moving = i <= tidalmirror.STALE
        pos12["t"] += 10 if moving else 0
        m12.beat({"seq": q12, "page": {"t": pos12["t"], "playing": moving, "track": "t1", "title": SONG["title"]}, "posts": []})
    pos12["at"] += (tidalmirror.STALE + 20) * 1000
    o = m12.order()
    m12.helper_says({"state": "idle", "seq": q12})
    return o["state"], m12.status()["live"]["state"]


run12(60)
check("12: a song playing along", m12.status()["live"]["state"], "ok")
check("...the player out of reach: stopped, not trouble", gap12(), ("stopped", "idle"))
v12 = m12.version
c12.t += 2
m12.report("1", "playing", pos12["at"], "phoneAAAA", SONG)
o12 = m12.order()
check("...back on the same song: the same play, playing, and the helper told at once",
      (o12["seq"], o12["state"], m12.version > v12), (q12, "playing", True))
check("...given its moment to resume", m12.status()["live"]["state"], "waiting")
m12.helper_says({"state": "playing", "seq": q12})
run12(60)
check("...resumed: ok, not asked again from the start, no alert",
      (m12.status()["live"]["state"], m12.order()["retry"], m12.alert()), ("ok", 0, None))
check("a second gap in the same song: stopped again", gap12(), ("stopped", "idle"))
v12 = m12.version
c12.t += 2
m12.report("1", "playing", pos12["at"], "phoneAAAA", SONG)
check("...back again: told at once, given its moment", (m12.version > v12, m12.status()["live"]["state"]), (True, "waiting"))
m12.helper_says({"state": "playing", "seq": q12})
run12(60)
check("...resumed again: ok, no retry, no Not Playing on Tidal",
      (m12.status()["live"]["state"], m12.order()["retry"], m12.alert()), ("ok", 0, None))

# ---- 13. Saves at once (audit 11 Dec 2026, 37): none fails, none loses the hold, no temp left behind
d13 = os.path.join(data, "saves")
os.makedirs(d13, exist_ok=True)
m13 = tidalmirror.Mirror(d13, lambda rk, t, slow: (None, None), log=lambda s: None)
m13.set_on(True)
errs13 = []


def saver13(n):
    for i in range(150):
        try:
            m13.set_resume_after(60 + (i + n) % 5)
        except Exception as e:
            errs13.append(repr(e))


th13 = [threading.Thread(target=saver13, args=(n,)) for n in range(4)]
for t in th13:
    t.start()
time.sleep(0.05)
try:
    m13.hold()                          # (the helper's "taken", while Settings saves)
except Exception as e:
    errs13.append(repr(e))
for t in th13:
    t.join()
check("13: four saves at once and a hold: none fails", errs13[:2], [])
check("...the hold kept over a restart", tidalmirror.Mirror(d13, lambda *a: (None, None)).held is not None, True)
check("...no temp files left", [f for f in os.listdir(d13) if f.endswith(".tmp")], [])

print(f"\n{'FAIL' if fails else 'PASS'}  Pay Back on Tidal" + (f": {fails} failed" if fails else ""))
sys.exit(1 if fails else 0)
