r"""Continue where you left off (2026-11-16): each of a person's players' last place - its queue,
the song it was on and how far in - kept after the player has gone, so another of their devices
can carry on from it. (The owner's case: the iPhone at work, then the Fold in the car.)

remote.py already hears every player's queue and position (/api/remote/state), but only while
the player is there: it's forgotten about 40 s after it stops asking, and on a restart. This
keeps the last of each, per person and per device, in lastplace.json beside users.json, written
at most every SAVE_EVERY seconds (a position changes often).

What's kept of a song is what queues.py keeps (enough to play it and list it; never where its
file is, nothing about the person); songs on a phone itself are never kept here (they aren't
the server's to know). A Chromecast's reports (kind "cast") are left out: it's played from one
of the person's apps, which is the place kept.
"""
import jsonstore
import json
import os
import threading
import time

import queues as queues_mod

MAX_DEVICES = 8           # per person: the oldest place goes
MAX_AGE = 14 * 86400      # a place older than this isn't offered
SAVE_EVERY = 15           # seconds



def _num(v, kind):
    """A number from a player's report, or 0 if it isn't one ("abc", a list…)."""
    try:
        return kind(v or 0)
    except (TypeError, ValueError, OverflowError):
        return kind(0)

class Places:
    def __init__(self, path):
        self.path = path
        self._lock = threading.Lock()
        d = jsonstore.load(path, {})
        self._d = {str(u): {str(k): p for k, p in v.items() if isinstance(p, dict)}
                   for u, v in (d.items() if isinstance(d, dict) else []) if isinstance(v, dict)}
        self._dirty = False
        self._timer = None

    # ---------------------------------------------------------------- keeping
    def _save_soon(self):
        self._dirty = True
        if self._timer is None:
            self._timer = threading.Timer(SAVE_EVERY, self.save)
            self._timer.daemon = True
            self._timer.start()

    def save(self):
        with self._lock:
            self._timer = None
            if not self._dirty:
                return
            self._dirty = False
            data = json.dumps(self._d)
        tmp = self.path + ".tmp"
        try:
            with open(tmp, "w", encoding="utf-8") as f:
                f.write(data)
            os.replace(tmp, self.path)
        except OSError as e:
            print(f"Couldn't keep the players' last places: {e}")

    def heard(self, uid, body, now=None):
        """A player's report (remote.py state's body): its place, kept. The queue only comes
        when it changed, so the last one heard stays with the newer position."""
        if not isinstance(body, dict) or body.get("kind") == "cast":
            return
        did = str(body.get("id") or "")[:80]
        st = body.get("state") if isinstance(body.get("state"), dict) else None
        q = body.get("queue") if isinstance(body.get("queue"), dict) else None
        if not did or (st is None and q is None):
            return
        now = now or time.time()
        with self._lock:
            mine = self._d.setdefault(str(uid), {})
            p = mine.get(did) or {"tracks": [], "index": 0}
            p["name"] = str(body.get("name") or p.get("name") or "StormAmp")[:60]
            p["kind"] = str(body.get("kind") or p.get("kind") or "web")[:10]
            if q is not None and isinstance(q.get("tracks"), list):
                # (around the song playing, the phone's own songs left out: the index follows)
                raw, i = q["tracks"], _num(q.get("index"), int)
                kept = [(n, s) for n, t in enumerate(raw) if (s := queues_mod.slim(t))]
                p["tracks"] = [s for _, s in kept]
                p["index"] = next((k for k, (n, _) in enumerate(kept) if n >= i), max(0, len(kept) - 1))
                p["tracks"], p["index"] = queues_mod.around(p["tracks"], p["index"])
                p["from"] = str(q.get("from") or "")[:200]
                p["shuffled"] = bool(q.get("shuffled"))
            if st is not None:
                t = st.get("track") if isinstance(st.get("track"), dict) else None
                t = queues_mod.slim(t) if t else None
                if not t:
                    return                          # (nothing loaded, or a song on the phone: not the
                                                    #  server's to keep; the last place stays as it was)
                was = (p.get("track") or {}).get("ratingKey"), p.get("pos")
                p["track"] = t
                p["pos"] = max(0.0, _num(st.get("pos"), float))
                p["playing"] = bool(st.get("playing"))
                if st.get("repeat") in ("off", "all", "one"):
                    p["repeat"] = st["repeat"]
                # the song playing is where the queue's place is, if it's in it
                rk = p["track"]["ratingKey"]
                if p["tracks"] and (p["index"] >= len(p["tracks"]) or p["tracks"][p["index"]]["ratingKey"] != rk):
                    p["index"] = next((n for n, x in enumerate(p["tracks"]) if x["ratingKey"] == rk), p["index"])
            if not p.get("track"):
                return
            # when it was last listened to: playing, or moved on while paused (a seek, another song).
            # Opening with its own queue back, paused where it was, isn't listening: a device opened
            # after another played on must still be offered that one's place.
            if st is not None and (p["playing"] or was[0] is not None and
                                   (was[0] != t["ratingKey"] or abs(p["pos"] - (was[1] or 0)) > 3)):
                p["at"] = now
            p.setdefault("at", 0)                    # (never heard playing: kept, not offered)
            mine[did] = p
            while len(mine) > MAX_DEVICES:
                del mine[min(mine, key=lambda k: mine[k].get("at", 0))]
            self._save_soon()

    # ---------------------------------------------------------------- offering
    def listing(self, uid, but=None, now=None):
        """The person's devices' last places, newest first (not the asking device's own)."""
        now = now or time.time()
        with self._lock:
            mine = self._d.get(str(uid), {})
            out = [{"id": k, "name": p.get("name"), "kind": p.get("kind"), "at": p.get("at"),
                    "track": p.get("track"), "pos": p.get("pos", 0), "count": len(p.get("tracks") or []),
                    "from": p.get("from", "")}
                   for k, p in mine.items() if k != but and p.get("track") and p.get("at") and now - p["at"] < MAX_AGE]
        return sorted(out, key=lambda x: -(x["at"] or 0))

    def at(self, uid, did):
        """When this device itself was last listened to (0: never kept)."""
        with self._lock:
            return (self._d.get(str(uid), {}).get(str(did)) or {}).get("at", 0)

    def get(self, uid, did):
        """One device's place, to carry on from: {tracks, index, at, from, shuffled, repeat}."""
        with self._lock:
            p = self._d.get(str(uid), {}).get(str(did))
            if not p or not p.get("track"):
                raise LookupError("Nothing to carry on from there")
            tracks = list(p.get("tracks") or []) or [p["track"]]
            i = p.get("index", 0) if p.get("tracks") else 0
            return {"tracks": tracks, "index": max(0, min(len(tracks) - 1, i)), "at": p.get("pos", 0),
                    "from": p.get("from", ""), "shuffled": bool(p.get("shuffled")), "repeat": p.get("repeat"),
                    "name": p.get("name"), "track": p["track"]}

    def drop_person(self, uid):
        """They signed out everywhere, or lost access to the server."""
        with self._lock:
            if self._d.pop(str(uid), None) is not None:
                self._save_soon()

    def forget(self, uid, did):
        with self._lock:
            if self._d.get(str(uid), {}).pop(str(did), None) is not None:
                self._save_soon()
