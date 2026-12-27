"""Which person last listened on each installed TV app, for its own splash screen (27 Dec 2026).

The Samsung TV app's launch screen (tizen/launcher.js, also in the Android TV app) shows before StormAmp's
TV page, and it's another site's page, so it can't read who's listening or their accent colour. Each copy
of it makes a random id of its own and hands it to the TV page (#tvlid=...). The TV page, signed in, says
who's listening under that id (POST /api/tvlook/set); the launcher asks for that person's accent colour
by its id (GET /api/tvlook?id=..., no sign-in: it can't send one) and keeps it for its next start.
Only the colour goes out, and only to whoever has the id; who it belongs to stays here.

Kept in tvlook.json: {id: {"uid": ..., "at": seconds}}, the newest MAX of them.
"""
import re
import threading
import time

import jsonstore

MAX = 500
ID = re.compile(r"[0-9a-f]{32}")


class TvLooks:
    def __init__(self, path):
        self.path = path
        self.lock = threading.Lock()
        d = jsonstore.load(path, {})
        self.d = d if isinstance(d, dict) else {}

    def owner(self, tid):
        """The person who last listened on the TV app with this id, or None."""
        if not isinstance(tid, str) or not ID.fullmatch(tid):
            return None
        with self.lock:
            e = self.d.get(tid)
            return e.get("uid") if isinstance(e, dict) else None

    def set(self, tid, uid):
        """The TV app with this id is now listened on by uid. ValueError for an id that isn't one."""
        if not isinstance(tid, str) or not ID.fullmatch(tid):
            raise ValueError("That isn't a TV app's id")
        with self.lock:
            e = self.d.get(tid)
            if isinstance(e, dict) and e.get("uid") == uid and time.time() - e.get("at", 0) < 86400:
                return                                   # (as it was: not written again more than daily)
            self.d[tid] = {"uid": uid, "at": int(time.time())}
            if len(self.d) > MAX:
                for k in sorted(self.d, key=lambda k: self.d[k].get("at", 0))[:len(self.d) - MAX]:
                    del self.d[k]
            jsonstore.save(self.path, self.d)
