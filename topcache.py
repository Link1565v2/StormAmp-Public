"""Top Tracks' Tidal part, ready before anyone asks (2026-12-16, the user: "Why do they take so long to load? Can
the server not cache results in the background for every artist?" - and "being up to date isn't exactly critical").

Finding an artist's Tidal list means a search and a page or more of theirs (toptracks.pick_artist), several seconds
each first time, and it was only kept in memory, so every restart lost it. Now each library artist's answer is kept
in top-tidal.json: which Tidal artist is theirs (or that none surely is), their popular songs crediting them and the
ids of their own releases. A background pass goes through every library artist, one at a time a while apart so Tidal
is never hammered, and asks again about one after a week (a failure after an hour). An artist opened that has no
answer yet goes first, and the page shows the library's list till it comes (toptracks.js asks again).

Later the same day, the user: "Make it a weekly job" and "Prioritise actually played". So the pass is a weekly run,
Monday 2 am (RUN_DAY, RUN_HOUR), that goes through every library artist once, most played first (app.py top_artists
gives them in that order); the first run starts straight away. Between runs only an opened artist with no answer
and a failed one (after RETRY) are asked. An artist new to the library waits for the next run unless it's opened.

The library's copy of each song is matched when the page is asked for (app.py artist_top), never kept here, so a
download shows without waiting for the next pass. No Tidal here: app.py hands over refresh(artist key).
"""
import datetime
import threading
import time
import traceback

import jsonstore

RUN_DAY, RUN_HOUR = 0, 2   # (the weekly run: Monday, 2 am, the server's time)
RETRY = 3600           # (a failed one, after an hour)
GAP = 20               # (seconds between artists in the pass)
PAUSE = 600            # (Tidal not ready, or it failed: the pass waits this long)
SAVE_EVERY = 60        # (seconds: the file written at most this often in the pass; at once for one someone opened)


def next_run(after):
    """When the weekly run after this one starts: the first RUN_DAY RUN_HOUR:00 later than `after` (seconds)."""
    d = datetime.datetime.fromtimestamp(after)
    t = d.replace(hour=RUN_HOUR, minute=0, second=0, microsecond=0) + datetime.timedelta(days=(RUN_DAY - d.weekday()) % 7)
    if t.timestamp() <= after:
        t += datetime.timedelta(days=7)
    return t.timestamp()


class TopCache:
    def __init__(self, path, refresh, artists, ready=lambda: True, gap=GAP):
        """refresh(key): {"aid": Tidal's id or None, "name", "why", "top": [tracks], "own": [release ids]} for a
        library artist (raises when Tidal can't be asked). artists(): every library artist's key, or None while the
        library isn't read, most played first (the run's order). ready(): may Tidal be asked now (signed in)."""
        self.path, self.refresh, self.artists, self.ready, self.gap = path, refresh, artists, ready, gap
        self._d = jsonstore.load(path, {}) or {}
        if not isinstance(self._d.get("artists"), dict):
            self._d = {"artists": {}}
        # ("run": when the weekly run going now started, or None; "ran": when the last one started, None = never)
        if "ran" not in self._d:    # (a file from before the weekly run: what it has counts as the first run's)
            ats = [e.get("at") for e in self._d["artists"].values() if isinstance(e, dict) and e.get("at")]
            self._d["run"] = self._d["ran"] = min(ats) if ats else None
        self._d.setdefault("run", None)
        self._lock = threading.Lock()
        self._wake = threading.Event()
        self._first = []            # (keys someone opened with no answer yet: before the pass's)
        self._dirty, self._saved = False, 0.0

    def get(self, key):
        """The kept answer for a library artist ({"at", "aid", ...} or {"at", "err"}), or None (none yet). A good
        answer whose last re-ask failed also has "failed" (why) and "tried" (when): still the answer to use."""
        with self._lock:
            e = self._d["artists"].get(str(key))
            return dict(e) if e else None

    def want(self, key):
        """Someone opened this artist and there's no answer: it goes next."""
        key = str(key)
        with self._lock:
            if key not in self._first:
                self._first.append(key)
        self._wake.set()

    def waiting(self, key):
        with self._lock:
            return str(key) in self._first

    def forget(self, key=None):
        """Drop one artist's answer (or all), so they're asked again."""
        with self._lock:
            if key is None:
                self._d["artists"] = {}
            else:
                self._d["artists"].pop(str(key), None)
            self._dirty = True
        self._save(force=True)

    def _save(self, force=False):
        with self._lock:
            if not self._dirty or (not force and time.time() - self._saved < SAVE_EVERY):
                return
            data = {"artists": dict(self._d["artists"]), "run": self._d["run"], "ran": self._d["ran"]}
            self._dirty, self._saved = False, time.time()
        jsonstore.save(self.path, data)

    def running(self):
        """When the weekly run going now started, or None."""
        with self._lock:
            return self._d["run"]

    def due(self, now=None):
        """The pass's next artists. In a weekly run: every library artist not asked since it started, in artists()'s
        order (most played first), then a failed one after RETRY; when there are none left the run ends. Between
        runs only a failed one, after RETRY. A run starts when it's time (the first one at once). Answers for
        artists no longer in the library are dropped."""
        now = now or time.time()
        keys = self.artists()
        if keys is None:
            return []
        keys = [str(k) for k in keys]
        with self._lock:
            kept, d = self._d["artists"], self._d
            gone = set(kept) - set(keys)
            for k in gone:
                kept.pop(k, None)
            self._dirty |= bool(gone)
            if d["run"] is None and (d["ran"] is None or now >= next_run(d["ran"])):
                d["run"] = d["ran"] = now
                self._dirty = True
            # (audit 18 Dec: "at" is when the answer kept was given; a re-ask that failed since leaves that answer
            # and notes itself beside it, "failed" and "tried", which is what the run and the retry go by)
            asked = lambda e: max(e.get("at") or 0, e.get("tried") or 0)   # noqa: E731
            failed = [k for k in keys if k in kept and (kept[k].get("err") or kept[k].get("failed"))
                      and now - asked(kept[k]) >= RETRY]
            if d["run"] is None:
                return failed
            run = d["run"]
            todo = [k for k in keys if k not in kept or asked(kept[k]) < run]
            if not todo and not failed:
                d["run"] = None     # (the run's done; the next one next week)
                self._dirty = True
                print(f"Top Tracks: weekly run done, {len(keys)} artists", flush=True)
            return todo + [k for k in failed if k not in todo]

    def one(self, key, now=None):
        """Ask about one artist now and keep the answer: True if Tidal answered."""
        key = str(key)
        try:
            got = self.refresh(key)
            ok = True
        except Exception as e:      # (Tidal out of reach, refusing...: kept as failed, asked again after RETRY)
            got, ok = {"err": str(e)[:200] or type(e).__name__}, False
            print(f"Top Tracks: couldn't ask Tidal about artist {key}: {got['err']}", flush=True)
        with self._lock:
            if got is None:         # (no longer in the library)
                self._d["artists"].pop(key, None)
            else:
                was = self._d["artists"].get(key)
                if not ok and isinstance(was, dict) and not was.get("err"):
                    # (audit 18 Dec: a re-ask that failed - Tidal out of reach during the weekly run - used to put the
                    # error in place of a good answer, so the artist showed the library's list only till the retry.
                    # The answer stays; the failure and when it was tried are noted beside it, for the retry)
                    self._d["artists"][key] = {**was, "failed": got["err"], "tried": now or time.time()}
                else:
                    self._d["artists"][key] = {**got, "at": now or time.time()}
            if key in self._first:
                self._first.remove(key)
            self._dirty = True
        return ok

    def step(self, now=None):
        """One go of the background pass: someone's opened artist if there is one, else the pass's next. Returns
        (key asked about, whether it was someone's, whether Tidal answered), or (None, False, True) when there's
        nothing to do."""
        with self._lock:
            first = self._first[0] if self._first else None
        if first:
            ok = self.one(first, now)
            self._save(force=True)
            return first, True, ok
        due = self.due(now)
        if not due:
            self._save()
            return None, False, True
        ok = self.one(due[0], now)
        self._save()
        return due[0], False, ok

    def watch(self):
        """The background pass: in the weekly run every library artist, GAP seconds apart; one someone opens, at
        once, run or not."""
        time.sleep(90)              # (the library read first)
        while True:
            try:
                if not self.ready():
                    self._wake.wait(PAUSE)
                    self._wake.clear()
                    continue
                key, first, ok = self.step()
                if key is None:
                    self._wake.wait(PAUSE)
                elif not ok:
                    self._wake.wait(PAUSE)      # (Tidal failing: not all of them in a row)
                elif not first:
                    self._wake.wait(self.gap)   # (an opened one cuts the wait short)
                self._wake.clear()
            except Exception:
                traceback.print_exc()
                time.sleep(PAUSE)
