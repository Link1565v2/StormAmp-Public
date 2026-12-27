"""The Samsung TV app, signed and installed by the StormAmp app on someone's own computer.

A Samsung TV app has to be signed with its owner's own Samsung certificates, and installed over the TV's
Developer Mode from the one computer the TV is set to trust. Both belong to the person whose TVs they are, so
(27 Dec 2026, the owner's choice) that's done by the StormAmp Player app on their own computer (Windows or Linux,
tvsign/): their certificates and passwords stay there, and never come here.

This server only hands the app the TV app's files (GET /api/tvapp/launcher), and passes on an update asked for
with an API key ("tvapps") to that person's app while it's open: the app asks "anything for me?" (GET
/api/tvapp/relay/next, held open until there is something, which is how a PC behind a home router is reached at
all, as ytmrelay does for YouTube Music) and says how things stand there and how each job went (POST
/api/tvapp/relay/state). What it says carries no secrets: the TVs, the versions on them, how the last job went.
"""
import itertools
import threading
import time

ONLINE = 45             # seconds since it last asked: after that, the app is taken as closed
RELAY_WAIT = 25         # how long its "anything for me?" is held open
JOB_KEEP = 15 * 60      # a job not collected in this long is dropped (the app was closed)
JOBS_KEPT = 10          # how many finished jobs are remembered, for the key to read back
STATE_MOST = 256 * 1024  # the most of a state that's kept


class Offline(ConnectionError):
    """The app on their computer isn't open to do it."""
    status = 503


class _One:
    """One person's app: when it last asked, what it last said, the jobs for it."""

    def __init__(self):
        self.seen = 0.0
        self.state = None
        self.said = 0.0
        self.queue = []         # jobs not yet handed to the app
        self.jobs = []          # every job asked for (newest last), with how it went once the app says
        self.cond = threading.Condition()


class TvRelay:
    def __init__(self):
        self._people = {}
        self._lock = threading.Lock()
        self._ids = itertools.count(1)

    def _one(self, uid):
        with self._lock:
            return self._people.setdefault(uid, _One())

    def online(self, uid):
        with self._lock:
            one = self._people.get(uid)
        return bool(one) and time.time() - one.seen < ONLINE

    # ---- the app's side
    def next(self, uid, wait=RELAY_WAIT):
        """The next job for this person's app, or None after waiting up to `wait` seconds."""
        one = self._one(uid)
        end = time.time() + wait
        with one.cond:
            one.seen = time.time()
            while True:
                now = time.time()
                one.queue = [j for j in one.queue if now - j["asked"] < JOB_KEEP]
                if one.queue:
                    job = one.queue.pop(0)
                    job["taken"] = now
                    one.seen = now
                    return {k: job[k] for k in ("id", "action", "tvs", "tv")}
                if now >= end:
                    one.seen = now
                    return None
                one.cond.wait(min(end - now, 5))
                one.seen = time.time()

    def say(self, uid, body):
        """How things stand on the app ({"state": {...}}), and how a job went ({"done": {id, ok, error, results}})."""
        one = self._one(uid)
        body = body if isinstance(body, dict) else {}
        with one.cond:
            one.seen = time.time()
            st = body.get("state")
            if isinstance(st, dict) and len(repr(st)) < STATE_MOST:
                one.state, one.said = st, time.time()
            done = body.get("done")
            if isinstance(done, dict):
                for j in one.jobs:
                    if j["id"] == done.get("id") and j.get("ok") is None:
                        j["ok"] = bool(done.get("ok"))
                        j["error"] = str(done.get("error") or "")[:500]
                        res = done.get("results")
                        j["results"] = [r for r in res if isinstance(r, dict)][:20] if isinstance(res, list) else []
                        j["finished"] = time.time()
        return {}

    # ---- the key's side
    def ask(self, uid, action, tvs=None, tv=None):
        """A job for this person's app: its id. Offline when the app isn't open."""
        if not self.online(uid):
            raise Offline("Your StormAmp Player app isn't open on your computer, so it can't update your TVs now")
        one = self._one(uid)
        job = {"id": next(self._ids), "action": action, "asked": time.time(), "ok": None,
               "tvs": [str(t) for t in tvs][:20] if isinstance(tvs, list) else None,
               "tv": str(tv) if tv else None}
        with one.cond:
            one.queue.append(job)
            one.jobs = (one.jobs + [job])[-JOBS_KEPT:]
            one.cond.notify_all()
        return job["id"]

    def info(self, uid):
        """For the key: is the app open, what it last said, and the jobs asked for and how they went."""
        one = self._one(uid)
        with one.cond:
            jobs = [{k: j.get(k) for k in ("id", "action", "tvs", "tv", "ok", "error", "results")}
                    | {"state": "done" if j.get("ok") is not None else "working" if j.get("taken") else "waiting"}
                    for j in one.jobs]
            return {"online": self.online(uid), "where": "app", "state": one.state,
                    "said": int(one.said) or None, "jobs": jobs}
