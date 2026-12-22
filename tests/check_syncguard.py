"""Offline: a service's three sync ways - its copies to the service (musicservices.Service.sync), the ones
brought back to Plex (downsync) and Both Ways (twoway) - let only one of them start at a time, however many
are asked for in the same instant (one lock for all three, audit 2026-11-27 L4); and a nightly sync of each
that's taken and then fails is tried again later that day, a few times, not every minute (L3).

Threads against a stand-in service, its stand-in backup and a stand-in app: no Plex, no service, no network.
    python tests\\check_syncguard.py
"""
import os
import sys
import tempfile
import threading
import time
import types
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder: tests/_isolate.py)
import downsync  # noqa: E402
import musicservices as ms  # noqa: E402
import tidal  # noqa: E402
import twoway  # noqa: E402

bad = []


def is_(what, got, want):
    print(("  ok  " if got == want else "  BAD ") + f"{what}: {got!r}" + ("" if got == want else f" - wanted {want!r}"))
    if got != want:
        bad.append(what)


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


ms.app = downsync.app = twoway.app = types.SimpleNamespace(
    ApiError=ApiError, plex_switching=lambda: False, plex_generation=lambda: None, plex=object(), _lib={})
tmp = tempfile.mkdtemp(prefix="stormamp-syncguard-")


class FakeBackup:
    """tidal.Backup as the three ways see it. Reading `running` takes a moment, as a busy PC can: that's
    the gap between one way's look at the others and its own start that two could both get through."""

    def __init__(self):
        self.path = os.path.join(tmp, "fake.json")
        self.state = {"playlists": {}}
        self._running = False

    @property
    def running(self):
        time.sleep(0.003)
        return self._running

    def sync(self, pids, *a):
        pass


class FakeService(ms.Service):
    key = setting = "fake"
    name = "Fake"

    def __init__(self):
        super().__init__()
        self.config = {}
        self.backup = FakeBackup()
        self.mode = "wait"             # what a sync that's started does: wait (for `gate`) then fail, fail, or ok
        self.gate = threading.Event()

    def cfg(self):
        return dict(self.config)

    def save(self, **changes):
        with ms._svc_lock:
            self.config.update(changes)

    def signed_in(self):
        return True

    def before_sync(self):
        if self.mode == "wait":
            self.gate.wait(10)
        if self.mode != "ok":
            raise tidal.TidalError("stopped by the check")


svc = FakeService()
d, b = svc.down, svc.both
b.state["links"]["L1"] = {"name": "Linked"}
d._sync = lambda sids, force=False, epoch=None: 0        # (a sync that goes through: only the "ok" mode gets here)
b._sync = lambda lids, force=False, epoch=None: 0


def busy():
    return svc.syncing or svc.backup._running or d.running or b.running


BASE = threading.active_count()


def settle():
    """Until the sync started is over, its after() too (that runs once its flag is down)."""
    t0 = time.time()
    while (busy() or threading.active_count() > BASE) and time.time() - t0 < 10:
        time.sleep(0.01)
    return not busy()


OWN = {"A Fake sync is already running", "Another Fake sync is running: try again once it's done",
       "Playlists are already being brought back from Fake", "A Fake sync is running: try again once it's done"}

# ---------------------------------------------------------------- L4: one start, however many at once
ways = [("copies", lambda: svc.sync(["P1"])), ("back", lambda: d.sync(["S1"], "asked")),
        ("both", lambda: b.sync(["L1"], why="asked")),
        ("back, nightly", lambda: d.sync(["S1"], "nightly")), ("both, nightly", lambda: b.sync(["L1"], why="nightly")),
        ("copies again", lambda: svc.sync(["P1"]))]
rounds, most, said = 25, 0, set()
for _ in range(rounds):
    svc.mode = "wait"
    svc.gate.clear()
    started, go = [], threading.Barrier(len(ways))

    def ask(name, start):
        go.wait()
        try:
            start()
            started.append(name)
        except ApiError as e:
            said.add((e.status, str(e)))
    ts = [threading.Thread(target=ask, args=w) for w in ways]
    for t in ts:
        t.start()
    for t in ts:
        t.join(10)
    most = max(most, len(started))
    if len(started) != 1:
        print(f"  (a round started {started})")
    svc.gate.set()
    if not settle():
        bad.append("a sync never ended")
        break
is_(f"six asked at once, {rounds} times: never more than one started", most, 1)
is_("the others refused with their own words (409)", {s for s, _ in said} == {409} and {m for _, m in said} <= OWN, True)

# ---------------------------------------------------------------- L3: a nightly that fails is tried again
noon = datetime.now().replace(hour=12, minute=0, second=0, microsecond=0)
today = noon.strftime("%Y-%m-%d")


class Clock:
    """time as musicservices sees it, starting at `noon` and running at the usual rate. The retries are written
    with time.time() and compared with the tick's `now`: with the real clock against a made-up noon, a run before
    11:30 had its new retry (half an hour from the real time, so before noon) taken for the old one that was due,
    and cleared, whenever the stand-in sync failed before the tick marked it taken (2026-11-28). The server's
    tick passes the real now, so it never did that there."""
    def __init__(self):
        self.t0 = time.monotonic()

    def time(self):
        return noon.timestamp() + (time.monotonic() - self.t0)

    def __getattr__(self, name):
        return getattr(time, name)


clock = Clock()
ms.time = clock
svc.config.update(playlists=["P1"], nightly=True, fromService=["S1"], fromNightly=True, bothNightly=True)


def night(what, tick, last_key, retry_key):
    svc.mode = "fail"
    svc.config.pop(retry_key, None)
    svc.config[last_key] = "2000-01-01 03:00"
    tick(noon)
    settle()
    r = svc.config.get(retry_key) or {}
    is_(f"{what}: taken, the day kept", (svc.config[last_key] or "")[:10], today)
    is_(f"{what}: failed, so tried again in half an hour", (r.get("day"), r.get("tries"), 1700 < (r.get("at") or 0) - clock.time() <= 1800),
        (today, 1, True))
    r["at"] = noon.timestamp() + 60
    tick(noon)
    is_(f"{what}: not before then", (busy(), svc.config[retry_key]["tries"]), (False, 1))
    r["at"] = noon.timestamp() - 1
    tick(noon)
    settle()
    r = svc.config.get(retry_key) or {}
    is_(f"{what}: due, tried, failed again: in an hour", (r.get("tries"), 3500 < (r.get("at") or 0) - clock.time() <= 3600), (2, True))
    r.update(tries=len(ms.NIGHTLY_RETRY), at=noon.timestamp() - 1)
    tick(noon)
    settle()
    r = svc.config.get(retry_key) or {}
    is_(f"{what}: the last try failed: not again today", (r.get("tries"), r.get("at")), (len(ms.NIGHTLY_RETRY) + 1, None))
    tick(noon)
    is_(f"{what}: ...and none started", busy(), False)
    svc.mode = "ok"
    svc.config[retry_key] = {"day": today, "tries": 1, "at": noon.timestamp() - 1}
    tick(noon)
    settle()
    is_(f"{what}: one that goes through: no retry left", svc.config.get(retry_key), None)
    svc.config[retry_key] = {"day": "2000-01-01", "tries": 9, "at": None}
    svc.config[last_key] = today + " 03:00"
    tick(noon)
    is_(f"{what}: yesterday's retry: nothing more today", busy(), False)


night("copies", svc.nightly, "lastRun", "nightlyRetry")
night("back", d.tick, "fromLastRun", "fromRetry")
night("both", b.tick, "bothLastRun", "bothRetry")

# while Sync Now goes through its steps (all_running), no nightly one starts in between them: the next step would
# find the service busy and be left out (2026-11-27). It's due again the next minute, the day not used up.
svc.mode = "ok"
for what, tick, last_key in (("copies", svc.nightly, "lastRun"), ("back", d.tick, "fromLastRun"), ("both", b.tick, "bothLastRun")):
    svc.config[last_key] = "2000-01-01 03:00"
    svc.all_running = True
    tick(noon)
    is_(f"{what}: Sync Now going: the nightly one waits, its day not used", (busy(), svc.config[last_key][:10]), (False, "2000-01-01"))
    svc.all_running = False
    tick(noon)
    settle()
    is_(f"{what}: ...and runs once Sync Now's done", svc.config[last_key][:10], today)

# a sync asked for by hand that fails: no retry (only the nightly one's)
svc.config.pop("nightlyRetry", None)
svc.mode = "fail"
svc.sync(["P1"])
settle()
is_("one asked for by hand that fails: no retry", svc.config.get("nightlyRetry"), None)

# a sync whose closing log line can't be written (a name the console hasn't the letters for, a closed log) still
# tells whoever waits on it that it's over: a change of direction waits on that, and held the service busy
# until a restart (review 2026-11-27)
def _no_log(*a, **k):
    raise OSError("the log can't be written")


svc.mode = "ok"
quiet, threading.excepthook = threading.excepthook, lambda args: None     # (the thread's own traceback: not wanted here)
for what, mod, start in (("both", twoway, lambda after: b.sync(["L1"], why="asked", after=after)),
                         ("back", downsync, lambda after: d.sync(["S1"], "asked", after=after))):
    told = threading.Event()
    mod.print = _no_log
    try:
        start(lambda error: told.set())
        is_(f"{what}: its log line can't be written: whoever waits is still told it's over", told.wait(5), True)
        settle()
    finally:
        del mod.print
threading.excepthook = quiet

print("all ok" if not bad else f"{len(bad)} FAILED")
sys.exit(1 if bad else 0)
