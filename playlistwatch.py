"""Songs Plex drops from playlists by itself (2026-12-04): when a song leaves the library (its file deleted, or
replaced by a new one, which Plex gives a new number), Plex takes it out of every playlist it was in and says
nothing. This keeps a copy of each person's playlists (what each song was, and where), and every CHECK_SECS
compares them with Plex's: a song gone from a playlist that is also gone from the library (Plex says it has no
such item) was dropped by Plex, and is listed for its person (Activity › Dropped by Plex). One taken out by hand
is still in the library, so it isn't listed. When a song in the library is surely the same one (a re-download,
the FLAC that replaced an M4A: found as Import finds songs), it's offered to be put back where it was; nothing is
put back without being asked.

State (playlist-watch.json):
  people: {uid: {"at", "lists": {pid: {"title", "items": [{"rk", "title", "artist", "album", "duration", "file"}]}}}}
  drops:  [{"id", "uid", "pid", "playlist", "pos", "after", "song": {...}, "at", "match", "state"}]
          state: "new" (not shown yet), "seen", "back" (put back, by StormAmp or by hand), "cleared"
"""
import jsonstore
import os
import threading
import time
import traceback
import uuid

CHECK_SECS = 2 * 3600       # how often each person's playlists are compared
FIRST_WAIT = 300            # the first check after a start
KEEP_DAYS = 60              # a put back or cleared one is forgotten after this
SONG_KEYS = ("title", "artist", "album", "duration", "file")


def _write(path, data):
    # (through jsonstore: fsync, the copy before kept as .prev, and asked again while Windows has the file open
    # elsewhere; the same JSON as before. Audit 2026-12-11, item 33)
    jsonstore.save(path, data, ensure_ascii=False)


def _song(t):
    return {"rk": str(t["ratingKey"]), **{k: t.get(k) or (0 if k == "duration" else "") for k in SONG_KEYS}}


class Watch:
    """people(): [(uid, name)] whose playlists are watched; plex_of(uid): Plex acting as them; ignore(title):
    Plex's own playlists, left out; find(song): the library's ratingKey that is surely this song, or None;
    server(): which Plex server is in use now (its machine id), if given: a check that began on another keeps nothing.
    mine(rk, uid): did this person delete that song from the library in StormAmp (deleted.py)? Then it isn't listed."""

    def __init__(self, path, people, plex_of, ignore, find, server=None, mine=None):
        self.path, self.people, self.plex_of, self.ignore, self.find = path, people, plex_of, ignore, find
        self.server, self.mine = server, mine
        self._lock = threading.Lock()
        self._gen = 0               # one more each Plex server change (forget_plex): a check begun before is let go
        self.state = jsonstore.load(path, {})
        self.state.setdefault("people", {})
        self.state.setdefault("drops", [])

    def _save(self):
        _write(self.path, self.state)

    # ------------------------------------------------------------ checking
    def check_person(self, uid):
        """Compare one person's playlists with the copy kept: -> how many songs were found dropped by Plex.
        Any Plex error leaves the copy as it was (nothing is taken as dropped on a guess). One still reading Plex
        when the Plex server changed (forget_plex) keeps nothing: it read the old server's playlists (5 Dec review
        L6, audit 2026-12-11 item 34)."""
        with self._lock:
            gen = self._gen
        # (and which server: app.py lets the old one go (forget_plex) a moment before the new one is in use, so a
        # check begun in between still reads the old one)
        server = self.server() if self.server else None
        px = self.plex_of(uid)
        now = {}
        for p in px.playlists():
            if p.get("smart") or self.ignore(p["title"]):
                continue
            now[str(p["id"])] = {"title": p["title"], "items": [_song(t) for t in px.playlist_items(p["id"])]}
        with self._lock:
            old = (self.state["people"].get(uid) or {}).get("lists")
        found = []
        gone_cache = {}
        if old is not None:
            for pid, cur in now.items():
                was = old.get(pid)
                if not was:
                    continue                                    # (a new playlist: nothing to compare)
                left, now_rks = {}, {x["rk"] for x in cur["items"]}
                for s in cur["items"]:
                    left[s["rk"]] = left.get(s["rk"], 0) + 1
                for i, s in enumerate(was["items"]):
                    if left.get(s["rk"]):
                        left[s["rk"]] -= 1
                        continue
                    if self.mine and self.mine(s["rk"], uid):
                        continue                                # (deleted by them, in StormAmp: they know)
                    if s["rk"] not in gone_cache:
                        gone_cache[s["rk"]] = not px.has_item(s["rk"])   # (raises if Plex doesn't answer)
                    if not gone_cache[s["rk"]]:
                        continue                                # (still in the library: taken out by hand)
                    after = next((x["rk"] for x in reversed(was["items"][:i]) if x["rk"] in now_rks), None)
                    found.append({"id": uuid.uuid4().hex[:12], "uid": uid, "pid": pid, "playlist": cur["title"], "pos": i,
                                  "after": after, "song": s, "at": time.time(), "match": None, "state": "new"})
        with self._lock:
            if gen != self._gen or (self.server and self.server() != server):
                print(f"Playlist watch: {uid}: the Plex server changed during the check, so it's let go", flush=True)
                return 0
            self.state["people"][uid] = {"at": time.time(), "lists": now}
            self.state["drops"].extend(found)
            self._save()
        for d in found:
            print(f"Playlist watch: Plex dropped {d['song']['title']!r} ({d['song']['artist']}) from {d['playlist']!r} "
                  f"for {uid}", flush=True)
        return len(found)

    def refresh_matches(self):
        """Each open drop: the song in the library now that is surely it (a re-download), if any; and one already
        back in its playlist (put there by hand) counts as put back."""
        with self._lock:
            open_ = [d for d in self.state["drops"] if d["state"] in ("new", "seen")]
            lists = {u: (p.get("lists") or {}) for u, p in self.state["people"].items()}
        changed = False
        for d in open_:
            try:
                rk = self.find(d["song"])
            except Exception:
                traceback.print_exc()
                continue
            rk = str(rk) if rk and str(rk) != d["song"]["rk"] else None
            there = {s["rk"] for s in (lists.get(d["uid"], {}).get(d["pid"]) or {}).get("items", [])}
            with self._lock:
                if rk and rk in there:
                    d.update(match=rk, state="back", backAt=time.time())
                    changed = True
                elif d.get("match") != rk:
                    d["match"] = rk
                    changed = True
        if changed:
            with self._lock:
                self._save()

    def check_all(self):
        if self.server and not self.server():
            return                                  # (no Plex server chosen, or it can't be reached: nothing to compare)
        for uid, name in self.people():
            try:
                self.check_person(uid)
            except Exception as e:  # (one person going wrong doesn't stop the others)
                print(f"Playlist watch: {name}: couldn't check ({e})", flush=True)
        self.refresh_matches()
        self._forget_old()

    def forget_plex(self, why):
        """Another Plex server from now on (app.forget_old_server): the copies and drops go by the old one's playlist
        numbers, which are other playlists there - old songs were listed as dropped from the new server's playlist,
        and Put Back would have put one in (audit 4 Dec). The file is kept as it was, as <file>.<why>."""
        with self._lock:
            self._gen += 1          # (a check reading the old server now keeps nothing)
            try:
                if os.path.exists(self.path):
                    os.replace(self.path, f"{self.path}.{why}")
            except OSError:
                pass
            self.state = {"people": {}, "drops": []}
            # (and the copy before goes too: a lost or damaged file would otherwise bring the old server's back)
            jsonstore.reset(self.path, self._save)

    def _forget_old(self):
        cut = time.time() - KEEP_DAYS * 86400
        with self._lock:
            keep = [d for d in self.state["drops"] if d["state"] in ("new", "seen") or (d.get("backAt") or d.get("clearedAt") or d["at"]) > cut]
            if len(keep) != len(self.state["drops"]):
                self.state["drops"] = keep
                self._save()

    def watch(self):
        time.sleep(FIRST_WAIT)
        while True:
            try:
                self.check_all()
            except Exception:
                traceback.print_exc()
            time.sleep(CHECK_SECS)

    # ------------------------------------------------------------ for the person
    def view(self, uid):
        """Their drops still to deal with, newest first: [{"id", "playlist", "pid", "song", "at", "match", "new"}]."""
        with self._lock:
            out = [{"id": d["id"], "pid": d["pid"], "playlist": d["playlist"], "at": d["at"], "match": d.get("match"),
                    "new": d["state"] == "new", "song": {k: d["song"].get(k) for k in ("title", "artist", "album", "duration")}}
                   for d in self.state["drops"] if d["uid"] == uid and d["state"] in ("new", "seen")]
        return sorted(out, key=lambda x: x["at"], reverse=True)

    def seen(self, uid):
        with self._lock:
            n = 0
            for d in self.state["drops"]:
                if d["uid"] == uid and d["state"] == "new":
                    d["state"] = "seen"
                    n += 1
            if n:
                self._save()

    def clear(self, uid, did=None):
        with self._lock:
            for d in self.state["drops"]:
                if d["uid"] == uid and d["state"] in ("new", "seen") and (did is None or d["id"] == did):
                    d.update(state="cleared", clearedAt=time.time())
            self._save()

    def get(self, uid, did):
        with self._lock:
            d = next((x for x in self.state["drops"] if x["id"] == did and x["uid"] == uid), None)
            return dict(d) if d else None

    def put_back_done(self, uid, did, rk):
        """Put back (app.py did the checked write): kept as such, and in the copy, so it isn't seen as new."""
        with self._lock:
            for d in self.state["drops"]:
                if d["id"] == did and d["uid"] == uid:
                    d.update(state="back", match=str(rk), backAt=time.time())
            self._save()
