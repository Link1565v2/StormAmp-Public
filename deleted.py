"""Deleting songs from the library (2026-12-19, the owner's ask; the owner only, checked by the server).

The files aren't destroyed. Each song's files are moved (a rename, on the same drive) into a hidden folder in the
music folder they're in, <music folder>/.stormamp-deleted/<id>/, and Plex is asked to look at the song's folder
again, so it takes the song out of the library by itself. Plex's own delete isn't used: that's for good, and needs
"Allow media deletion" on the server. The owner's choices, 19 Dec 2026:
- kept KEEP_DAYS days (Settings > Deleted Songs changes it), then the files are removed for good; Put Back before
  then moves them back and puts the song back in the owner's playlists, where it was;
- the song also comes off the owner's synced playlists on Tidal, YouTube Music and Spotify: see below;
- nothing downloads it again by itself (Find Missing Songs). Download pressed by hand does, and lifts that.

Two steps, so only what was shown goes: look() says what would go (files, playlists, synced playlists, other copies)
with a signature of it, and start() does it only if it's all still the same.

The syncs (the owner's services only; nobody else's account is touched by this):
- copies of Plex playlists (tidal.Backup): the song is taken out of the Plex playlist, and the copy follows;
- Both Ways (twoway.py): a song whose file left the library is normally kept on the service and waited for, as a file
  replaced looks the same. taken_out() says this one was deleted on purpose, so it's taken off there too;
- Back to Plex (downsync.py): the service is the master, so the song is taken off the service's own playlist, once, at
  that playlist's next sync (due(), done()). Once only: added there again later, it stays.
Put back before a sync has run, nothing was ever taken off. Put back later, the first two put it on again by
themselves; the last can't, and the list says which playlists it came off.

With another copy of the song in the library, the owner can have that one take its place in the playlists ("swap"):
then nothing comes off anywhere.

Plex may keep a song whose file has gone in its library (its own "Empty trash automatically" off), so hides() leaves
deleted ones out of StormAmp's library whatever Plex does. Plex's trash is never emptied from here: that takes
everything missing just then, a drive that's unplugged included.

State (deleted-songs.json), newest last:
  {"items": [{"id", "at", "rk", "song": {title, artist, album, duration}, "albumKey", "size",
              "files": [{"plex", "was", "now", "side"}], "section", "swap": ratingKey | None,
              "state": "moving" | "trash" | "returning" | "back" | "gone",
              "playlists": [{"pid", "title", "pos", "before": [ratingKeys before it, nearest first]}],
              "sids": {service: [its song ids there]}, "off": {"tidal:<playlist>": {"name", "state", "why"}},
              "block": bool, "go": the delete it went in, "now": its new ratingKey once back, "error", "note"}]}
"""
import concurrent.futures
import hashlib
import json
import os
import shutil
import threading
import time
import traceback
import uuid

import dupes
import jsonstore
from matcher import Library, artists_agree
from plex import PlexError

app = None                      # app.py (set by it)
HOLD = ".stormamp-deleted"      # (a dot folder: Plex doesn't look in it. It's given a .plexignore as well)
KEEP_DAYS = 30
KEEP_CHOICES = (7, 30, 90, 180, 365, 0)     # (0: until the owner empties it)
MOST = 500                      # songs one go may delete
BEFORE = 40                     # how many songs before it are kept, to find its place again
BACK_FOR = 30 * 86400           # s one put back is still known (its old number -> its new one)
SETTLE = 20                     # s after a put back before the library is gone by
MOST_GONE = 5000                # songs gone for good still remembered, so they aren't downloaded again
SIDE = (".lrc",)                # files that go with a song: same folder, same name
IN_BIN = ("moving", "trash", "gone")


class DeleteError(Exception):
    def __init__(self, status, msg):
        super().__init__(msg)
        self.status = status


def _norm(p):
    return os.path.normcase(os.path.normpath(p or ""))


def _inside(path, folder):
    """Is this path really in that folder (links followed)?"""
    try:
        a, b = os.path.realpath(path), os.path.realpath(folder)
        return os.path.normcase(os.path.commonpath([a, b])) == os.path.normcase(b) and _norm(a) != _norm(b)
    except (ValueError, OSError):
        return False


def _plural(n, one, many=None):
    return f"{n} {one if n == 1 else many or one + 's'}"


class Deleted:
    def __init__(self, path):
        self.path = path
        self._lock = threading.RLock()      # the state
        self._work = threading.Lock()       # one delete, put back or clear-out at a time
        self.job = None                     # the delete running, or the last one (for the page)
        self.jobs = []                      # that, the ones waiting their turn after it, and the last few done
        self._lib = (None, None)            # (the blocked songs' version, a matcher Library of them)
        self._ver = 0
        self._copies = (None, None)         # (library, {song: its copies})
        self._looked_at = None              # the library read `block` was last gone through for
        s = jsonstore.load(path, {})
        self.state = s if isinstance(s, dict) and isinstance(s.get("items"), list) else {"items": []}

    def save(self):
        with self._lock:
            self._ver += 1
            jsonstore.save(self.path, None, text=jsonstore.dumps(self.state))

    def _items(self, *states):
        with self._lock:
            return [x for x in self.state["items"] if x["state"] in states]

    def keep_days(self):
        v = app.auth.settings.get("deletedKeep")
        return v if v in KEEP_CHOICES and not isinstance(v, bool) else KEEP_DAYS

    def set_keep(self, days):
        if isinstance(days, bool) or days not in KEEP_CHOICES:
            raise DeleteError(400, "Keep them for how long?")
        app.auth.save_setting("deletedKeep", days)

    # ------------------------------------------------------------ what the rest of StormAmp asks
    def hides(self, tracks):
        """The library's tracks without the ones deleted here: Plex may still list them for a while, or for good. One
        whose file is back where it was isn't hidden, nor one Plex has given another file since (downloaded again)."""
        with self._lock:
            bin_ = {x["rk"]: x for x in self.state["items"] if x["state"] in IN_BIN and x["rk"]}
        if not bin_:
            return tracks

        def hidden(t):
            x = bin_.get(t["ratingKey"])
            if not x or (t.get("file") and _norm(t["file"]) not in {_norm(f["plex"]) for f in x["files"] if f["plex"]}):
                return False
            return not any(not f.get("side") and os.path.isfile(f["was"]) for f in x["files"])
        return [t for t in tracks if not hidden(t)]

    def hides_from(self, c):
        """(tracks, artists, albums) of a library as read, without those: nor an album or artist with nothing else."""
        tracks = self.hides(c["tracks"])
        if len(tracks) == len(c["tracks"]):
            return c["tracks"], c["artists"], c["albums"]
        had, has = {t.get("albumKey") for t in c["tracks"]}, {t.get("albumKey") for t in tracks}
        empty = had - has - {None, ""}
        albums = [a for a in c["albums"] if a["key"] not in empty]
        by = {a.get("artistKey") for a in c["albums"] if a["key"] in empty}
        left = {a.get("artistKey") for a in albums} | {t.get("artistKey") for t in tracks}
        return tracks, [a for a in c["artists"] if a["key"] not in by or a["key"] in left], albums

    def taken_out(self, rk, uid):
        """Did the owner delete this song (and not have another copy take its place)? Both Ways asks, for the owner's
        own playlists: it's then taken off the other side, as one taken out by hand."""
        if uid not in (None, app.OWNER):
            return False
        with self._lock:
            return any(x["rk"] == str(rk) and not x.get("swap") for x in self.state["items"] if x["state"] in IN_BIN)

    def knows(self, rk, uid):
        """Was this song deleted here by this person (the owner)? The playlist watch doesn't list it as dropped (nor one
        put back since: it's in its playlists again, under its new number)."""
        if uid != app.OWNER:
            return False
        with self._lock:
            return any(x["rk"] == str(rk) for x in self.state["items"])

    def _mini(self):
        """A matcher's Library of just the songs not to download again (made again when they change)."""
        with self._lock:
            if self._lib[0] != self._ver:
                self._lib = (self._ver, Library([self._as_track(x) for x in self.state["items"]
                                                 if x["state"] in IN_BIN and x.get("block")]))
            return self._lib[1]

    @staticmethod
    def _as_track(x):
        s = x["song"]
        return {"ratingKey": x["id"], "title": s.get("title") or "", "artist": s.get("artist") or "",
                "albumArtist": s.get("albumArtist") or s.get("artist") or "", "album": s.get("album") or "",
                "duration": s.get("duration") or 0, "file": ""}

    @staticmethod
    def _same(lib, t):
        """The deleted song (its id here) this service song surely is, or None: as strict as the syncs, and the
        artist has to agree as well."""
        if not lib.tracks or not t.get("title"):
            return None
        got = app.in_library(lib, {"title": t.get("title") or "", "artist": t.get("artist") or "",
                                   "album": t.get("album") or "", "duration": t.get("duration") or 0})
        return got if got and artists_agree(lib.get(got), t.get("artist") or "") else None

    def blocked(self, svc_key, sid, t):
        """Is this service song one that was deleted, so it isn't downloaded again by itself?"""
        with self._lock:
            if any(sid and str(sid) in (x["sids"].get(svc_key) or []) for x in self.state["items"]
                   if x["state"] in IN_BIN and x.get("block")):
                return True
        return bool(self._same(self._mini(), t))

    def allow(self, svc_key, songs):
        """Asked for by hand ({"sid", title, artist, album, duration}): it may come back, and nothing more is taken
        off a service for it."""
        ids = set()
        lib = self._mini()
        for s in songs:
            with self._lock:
                ids |= {x["id"] for x in self.state["items"] if x["state"] in IN_BIN
                        and str(s.get("sid") or "") in (x["sids"].get(svc_key) or [])}
            got = self._same(lib, s)
            if got:
                ids.add(got)
        self._unblock(ids)

    def _unblock(self, ids):
        with self._lock:
            hit = [x for x in self.state["items"] if x["id"] in ids and x["state"] in IN_BIN
                   and (x.get("block") or any(o["state"] == "due" for o in x["off"].values()))]
            for x in hit:
                x["block"] = False
                for o in x["off"].values():
                    if o["state"] == "due":
                        o.update(state="left")
            if hit:
                self.save()
        return len(hit)

    def due(self, svc, sid, rows):
        """Back to Plex, before it writes: the service songs to take off this playlist of the owner's, for songs
        deleted from the library since its last sync. [(item id, service song id)]. rows: [(service song, how it
        stands)], as downsync reads them."""
        if svc.uid is not None:
            return []
        key = f"{svc.key}:{sid}"
        with self._lock:
            items = [x for x in self.state["items"] if x["state"] in ("trash", "gone")
                     and (x["off"].get(key) or {}).get("state") == "due"]
        out = []
        for x in items:
            here = [t for t, m in rows if m["state"] in ("none", "review") and t.get("ratingKey")]
            own = set(x["sids"].get(svc.key) or [])
            hit = [t["ratingKey"] for t in here if t["ratingKey"] in own]
            if not hit:
                one = Library([self._as_track(x)])
                hit = [t["ratingKey"] for t in here if self._same(one, t)]
            out += [(x["id"], s) for s in dict.fromkeys(hit)] or [(x["id"], None)]
        return out

    def done(self, svc, sid, due, error=None):
        """How taking those off went: done for good either way (a playlist that can't be changed isn't tried every
        night), and said on the Deleted Songs page."""
        key = f"{svc.key}:{sid}"
        by = {}
        for i, s in due:
            by.setdefault(i, []).append(s)
        with self._lock:
            for x in self.state["items"]:
                if x["id"] in by and key in x["off"]:
                    x["off"][key].update(state="failed" if error else "off" if any(by[x["id"]]) else "absent",
                                         at=time.time(), why=str(error)[:200] if error else None)
            self.save()

    # ------------------------------------------------------------ what would go
    def _place(self, plex_path, folders):
        """(the file here, the music folder it's in here, its Plex section), or raises: only ever a file in one of
        Plex's music folders, as Settings > Folders says where they are."""
        want = (plex_path or "").replace("\\", "/")
        for f in sorted(folders, key=lambda f: -len(f["plex"])):
            root = f["plex"].replace("\\", "/").rstrip("/")
            if want.lower().startswith(root.lower() + "/"):
                if not f["ok"]:
                    raise DeleteError(409, app.folder_trouble(f"Its music folder ({f['path']}) can't be reached from here just now", [{"seen": False, **f}]))
                here = os.path.join(f["path"], *want[len(root) + 1:].split("/"))
                if not os.path.isfile(here):
                    raise DeleteError(409, "Its file isn't where Plex says it is")
                if not _inside(here, f["path"]) or HOLD in os.path.normpath(here).split(os.sep):
                    raise DeleteError(409, "Its file isn't in the music folder")
                return here, os.path.normpath(f["path"]), f["key"]
        raise DeleteError(409, "Its file isn't in one of Plex's music folders that StormAmp can see (Settings › Folders)")

    @staticmethod
    def _sides(here):
        """The files beside it that go with it: its .lrc, unless another song file has the same name."""
        stem, ext = os.path.splitext(here)
        base, folder = os.path.basename(stem).lower(), os.path.dirname(here)
        try:
            names = os.listdir(folder)
        except OSError:
            return []
        same = [n for n in names if os.path.splitext(n)[0].lower() == base]
        audio = [n for n in same if os.path.splitext(n)[1].lower() in (".flac", ".m4a", ".mp3", ".opus", ".ogg", ".wav", ".wma",
                                                                       ".aac", ".alac", ".aiff", ".aif", ".ape", ".wv")]
        if len(audio) != 1:
            return []
        return [os.path.join(folder, n) for n in same if os.path.splitext(n)[1].lower() in SIDE]

    def _other_copies(self, lib, t, picked):
        """The library's other copies of this song (the same artist, title and version, lengths within 3 s), not
        themselves being deleted: as Duplicate Songs finds them."""
        if self._copies[0] is not lib:
            by = {}
            for x in lib.tracks:
                a, ti, q = dupes._song(x)
                if a and ti:
                    by.setdefault((a, ti, q), []).append(x)
            self._copies = (lib, by)
        near = [x for x in self._copies[1].get(dupes._song(t), []) if str(x["ratingKey"]) not in picked
                and t.get("duration") and abs((x.get("duration") or 0) - t["duration"]) <= 3000]
        return sorted(near, key=lambda x: (x.get("album") != t.get("album"), abs((x.get("duration") or 0) - t["duration"])))

    def _playlists(self, px, picked):
        """The owner's playlists with any of these songs: [{"pid", "title", "items", "rks"}]."""
        mine = [p for p in px.playlists() if not p.get("smart")]

        def read(p):
            items = px.playlist_items(p["id"])
            rks = [t["ratingKey"] for t in items if t["ratingKey"] in picked]
            return {"pid": str(p["id"]), "title": p["title"], "items": items, "rks": rks} if rks else None
        with concurrent.futures.ThreadPoolExecutor(6) as ex:
            return [p for p in ex.map(read, mine) if p]

    def _synced(self, pids):
        """The owner's services' playlists kept in step with these Plex ones: [{"svc", "service", "pid", "how", "sid",
        "name"}]. how: "copy" (Plex's copy there), "both", or "back" (brought back from there)."""
        out = []
        for svc in app.SERVICES.values():
            try:
                for pid in [str(x) for x in svc.cfg().get("playlists") or []]:
                    if pid in pids:
                        out.append({"svc": svc.key, "service": svc.name, "pid": pid, "how": "copy", "sid": None, "name": pids[pid]})
                for L in (svc.both.links.values() if svc.both is not None else []):
                    if str(L.get("plexId")) in pids:
                        out.append({"svc": svc.key, "service": svc.name, "pid": str(L["plexId"]), "how": "both",
                                    "sid": L.get("svcId"), "name": L.get("name") or pids[str(L["plexId"])]})
                on = set(svc.down.chosen()) if svc.down is not None else set()
                for sid, r in (svc.down.state["playlists"].items() if svc.down is not None else []):
                    if sid in on and str(r.get("plexId")) in pids:
                        out.append({"svc": svc.key, "service": svc.name, "pid": str(r["plexId"]), "how": "back", "sid": sid,
                                    "name": r.get("name") or pids[str(r["plexId"])]})
            except Exception as e:          # (one service's files unreadable: not a reason to guess, so nothing goes)
                raise DeleteError(503, f"Couldn't tell which playlists {svc.name} keeps in step ({e})") from None
        return out

    def _others(self, picked):
        """How many playlists of other people's have any of them, as last read (the playlist watch's copy)."""
        pw, n, people = app.pw, 0, set()
        if not pw:
            return {"playlists": 0, "people": 0}
        with pw._lock:
            for uid, p in pw.state["people"].items():
                if uid == app.OWNER:
                    continue
                k = sum(1 for L in (p.get("lists") or {}).values() if any(s.get("rk") in picked for s in L.get("items") or []))
                n += k
                people |= {uid} if k else set()
        return {"playlists": n, "people": len(people)}

    def _plan(self, rks):
        if not isinstance(rks, list) or not rks or not all(isinstance(x, (str, int)) and not isinstance(x, bool)
                                                           and str(x).isascii() and str(x).isdigit() and len(str(x)) < 16 for x in rks):
            raise DeleteError(400, "Which songs?")
        rks = list(dict.fromkeys(str(x) for x in rks))
        if len(rks) > MOST:
            raise DeleteError(400, f"{MOST} songs at most at once")
        lib, px = app.library(), app.owner_plex()
        picked, songs = set(rks), []
        folders = app.music_folders()
        if not folders:
            raise DeleteError(503, "Plex isn't answering, so nothing can be deleted just now")
        files = px.files_of([rk for rk in rks if lib.get(rk)])
        claimed = {}
        for rk in rks:
            t = lib.get(rk)
            s = {"rk": rk, "title": (t or {}).get("title") or "", "artist": (t or {}).get("artist") or "",
                 "album": (t or {}).get("album") or "", "duration": (t or {}).get("duration") or 0, "t": t,
                 "files": [], "sides": [], "size": 0, "root": None, "section": None, "error": None, "copy": None}
            songs.append(s)
            try:
                if not t:
                    raise DeleteError(404, "It isn't in the library any more")
                if not files.get(rk):
                    raise DeleteError(409, "Plex gave no file for it")
                for p in files[rk]:
                    here, root, sec = self._place(p, folders)
                    if claimed.setdefault(_norm(here), rk) != rk:
                        raise DeleteError(409, "Its file is another of these songs' as well")
                    if s["root"] not in (None, root):
                        raise DeleteError(409, "Its files are in two different music folders: delete it in Plex")
                    s.update(root=root, section=sec)
                    s["files"].append({"plex": p, "was": here})
                    s["size"] += os.path.getsize(here)
                    s["sides"] += self._sides(here)
                # (one file that's two songs in Plex: deleting one would take the other)
                twin = next((x for x in lib.tracks if str(x["ratingKey"]) not in picked
                             and any(_norm(x.get("file")) == _norm(f["plex"]) for f in s["files"])), None)
                if twin:
                    raise DeleteError(409, f"Plex has its file down as another song as well (“{twin['title']}”)")
                copies = self._other_copies(lib, t, picked)
                if copies:
                    c = copies[0]
                    s["copy"] = {"rk": str(c["ratingKey"]), "album": c.get("album") or "",
                                 "format": os.path.splitext(c.get("file") or "")[1].lstrip(".").upper(), "more": len(copies) - 1}
            except (DeleteError, OSError) as e:
                s.update(error=str(e), files=[], sides=[], size=0, copy=None)
        going = {s["rk"] for s in songs if not s["error"]}
        pls = self._playlists(px, going) if going else []
        synced = self._synced({p["pid"]: p["title"] for p in pls}) if pls else []
        sig = hashlib.sha256(json.dumps([[s["rk"], [f["was"] for f in s["files"]], s["sides"], s["size"], (s["copy"] or {}).get("rk"), s["error"]]
                                         for s in songs] + [[p["pid"], p["title"], sorted(p["rks"])] for p in pls]
                                        + [[x["svc"], x["pid"], x["how"], x["sid"]] for x in synced]).encode()).hexdigest()
        return {"songs": songs, "playlists": pls, "synced": synced, "sig": sig, "others": self._others(going)}

    def look(self, rks):
        """What deleting these would do, for the confirmation."""
        p = self._plan(rks)
        ok = [s for s in p["songs"] if not s["error"]]
        return {"sig": p["sig"], "keep": self.keep_days(), "count": len(ok), "files": sum(len(s["files"]) for s in ok),
                "size": sum(s["size"] for s in ok), "others": p["others"],
                "songs": [{k: s[k] for k in ("rk", "title", "artist", "album", "duration", "error", "copy")}
                          | {"files": [f["was"] for f in s["files"]], "sides": len(s["sides"])} for s in p["songs"]],
                "playlists": [{"pid": x["pid"], "title": x["title"], "rks": x["rks"]} for x in p["playlists"]],
                "synced": [{k: x[k] for k in ("svc", "service", "pid", "how", "name")} for x in p["synced"]]}

    # ------------------------------------------------------------ deleting
    def start(self, rks, sig, swap):
        """Delete them, as look() showed (its sig), in a thread: the page follows `job`. swap: where another copy is in
        the library, it takes the song's place in the playlists. One asked for while another is going waits its turn."""
        if not self._work.acquire(blocking=False):
            return self._wait_turn(rks, sig, swap is True)
        try:
            p = self._plan(rks)
            if not isinstance(sig, str) or p["sig"] != sig:
                raise DeleteError(409, "Something changed since that was shown (a file, or a playlist). Nothing was deleted: look again")
            if all(s["error"] for s in p["songs"]):
                raise DeleteError(409, p["songs"][0]["error"])
            self.job = self._new_job(p)
            threading.Thread(target=self._run, args=(p, swap is True, self.job), daemon=True).start()
            return dict(self.job)
        except BaseException:
            self._work.release()
            raise

    def _new_job(self, p=None, n=0):
        job = {"id": uuid.uuid4().hex[:12], "state": "running", "step": "Moving the files" if p else "Waiting for the delete before it",
               "at": time.time(), "done": 0, "total": sum(1 for s in p["songs"] if not s["error"]) if p else n,
               "moved": False, "deleted": [], "failed": [], "notes": []}      # (moved: the files have gone; what's left is tidying up)
        with self._lock:
            self.jobs = [j for j in self.jobs if j["state"] == "running"] + [j for j in self.jobs if j["state"] != "running"][-10:] + [job]
        return job

    def _wait_turn(self, rks, sig, swap):
        """Deleted once the one before is through (its playlists can take a while), if it's still as was shown."""
        if not isinstance(rks, list) or not rks or len(rks) > MOST or not isinstance(sig, str):
            raise DeleteError(400, "Which songs?")
        with self._lock:
            if sum(j["state"] == "running" for j in self.jobs) >= 30:
                raise DeleteError(409, "Plenty of deletes are waiting already: try again in a moment")
            job = self._new_job(n=len(rks))

        def go():
            with self._work:
                try:
                    p = self._plan(rks)
                    if p["sig"] != sig:
                        raise DeleteError(409, "Something changed since that was shown (a file, or a playlist). Nothing was deleted: look again")
                    if all(s["error"] for s in p["songs"]):
                        raise DeleteError(409, p["songs"][0]["error"])
                    job.update(step="Moving the files", total=sum(1 for s in p["songs"] if not s["error"]))
                    self.job = job
                    self._delete(p, swap, job)
                    job["state"] = "done"
                except Exception as e:
                    if not isinstance(e, DeleteError):
                        traceback.print_exc()
                    job.update(state="failed", error=str(e) or type(e).__name__)
        threading.Thread(target=go, daemon=True).start()
        return dict(job)

    def _run(self, p, swap, job):
        try:
            self._delete(p, swap, job)
            job["state"] = "done"
        except Exception as e:
            traceback.print_exc()
            job.update(state="failed", error=str(e) or type(e).__name__)
        finally:
            self._work.release()

    def _entry(self, s, p, swap):
        rk, t = s["rk"], s["t"]
        use = s["copy"]["rk"] if swap and s["copy"] else None
        lists = []
        for pl in p["playlists"]:
            keys = [x["ratingKey"] for x in pl["items"]]
            if rk in keys:
                at = keys.index(rk)
                lists.append({"pid": pl["pid"], "title": pl["title"], "pos": at, "before": keys[max(0, at - BEFORE):at][::-1]})
        sids, off = {}, {}
        for svc in app.SERVICES.values():
            m = ((svc.backup.state["matches"] if svc.backup else {}) or {}).get(rk) or {}
            ids = [str(m["id"])] if m.get("id") and m.get("status") in ("auto", "manual") else []
            if svc.down is not None:
                ids += [str(k) for k, v in svc.down.state["picks"].items() if v is not None and str(v) == rk]
            if svc.both is not None:
                ids += [str(b[1]) for L in svc.both.links.values() for b in L.get("base") or [] if b[0] == rk and b[1]]
            if ids:
                sids[svc.key] = list(dict.fromkeys(ids))
        if not use:
            for x in p["synced"]:
                if x["how"] == "back" and any(l["pid"] == x["pid"] for l in lists):
                    off[f"{x['svc']}:{x['sid']}"] = {"pid": x["pid"], "name": x["name"], "service": x["service"], "state": "due"}
        iid = uuid.uuid4().hex[:12]
        hold = os.path.join(s["root"], HOLD, iid)
        names, files = set(), []
        for f in s["files"] + [{"plex": None, "was": x, "side": True} for x in s["sides"]]:
            name = os.path.basename(f["was"])
            if name.lower() in names:
                name = f"{len(files)}-{name}"
            names.add(name.lower())
            files.append({**f, "now": os.path.join(hold, name)})
        return {"id": iid, "at": time.time(), "rk": rk, "albumKey": t.get("albumKey") or "", "section": s["section"],
                "song": {"title": s["title"], "artist": s["artist"], "albumArtist": t.get("albumArtist") or "", "album": s["album"],
                         "duration": s["duration"]},
                "size": s["size"], "files": files, "swap": use, "state": "moving", "playlists": lists, "sids": sids, "off": off,
                "block": True, "error": None}

    @staticmethod
    def _move(pairs):
        """Rename each (from, to); one that can't be puts the ones before back, and raises."""
        did = []
        try:
            for a, b in pairs:
                if os.path.exists(b):
                    raise FileExistsError(f"there's a file there already ({b})")
                os.makedirs(os.path.dirname(b), exist_ok=True)
                os.rename(a, b)
                did.append((a, b))
        except OSError:
            for a, b in reversed(did):
                try:
                    os.rename(b, a)
                except OSError as e:
                    print(f"Deleted songs: couldn't put {b} back at {a}: {e}", flush=True)
            raise

    @staticmethod
    def _why(e):
        if isinstance(e, PermissionError):
            return "Windows won't let its file be moved: it may be playing, or open in another program"
        return str(getattr(e, "strerror", None) or e)

    def _make_hold(self, x):
        """The folder it goes in, with a note of where each file was (were deleted-songs.json ever lost)."""
        hold = os.path.dirname(x["files"][0]["now"])
        top = os.path.dirname(hold)
        os.makedirs(hold, exist_ok=True)
        ign = os.path.join(top, ".plexignore")
        if not os.path.exists(ign):
            with open(ign, "w", encoding="utf-8") as f:
                f.write("*\n")
        with open(os.path.join(hold, "where.txt"), "w", encoding="utf-8") as f:
            f.write("Deleted in StormAmp, and kept here for now. Where each file was:\n" + "".join(v["was"] + "\n" for v in x["files"]))
        return hold

    def _delete(self, p, swap, job):
        entries = []
        for s in p["songs"]:
            brief = {k: s[k] for k in ("rk", "title", "artist")}
            if s["error"]:
                job["failed"].append({**brief, "error": s["error"]})
                continue
            x = {**self._entry(s, p, swap), "go": job["id"]}
            with self._lock:
                self.state["items"].append(x)
                self.save()                     # (said before it's done: a stop in between is put right at the next start)
            try:
                self._make_hold(x)
                self._move([(f["was"], f["now"]) for f in x["files"]])
            except OSError as e:
                with self._lock:
                    self.state["items"].remove(x)
                    self.save()
                self._tidy(x)
                job["failed"].append({**brief, "error": self._why(e)})
                print(f"Deleted songs: couldn't move {s['title']!r} ({s['artist']}): {e}", flush=True)
                continue
            with self._lock:
                x["state"] = "trash"
                self.save()
            entries.append(x)
            job["deleted"].append({**brief, "id": x["id"]})
            job["done"] += 1
            print(f"Deleted songs: {s['title']!r} ({s['artist']}) deleted by the owner: {_plural(len(s['files']), 'file')} "
                  f"moved to {os.path.dirname(x['files'][0]['now'])}", flush=True)
        if not entries:
            return
        job["moved"] = True
        app.library_again()                     # (off the pages now: the playlists and Plex can take most of a minute)
        job["step"] = f"Taking {'it' if len(entries) == 1 else 'them'} out of your playlists"
        self._from_playlists(entries, job)
        job["step"] = "Telling Plex"
        self._scan(entries, job)

    def _from_playlists(self, entries, job):
        """Out of the owner's playlists (or the other copy in its place), each a checked write with a snapshot. Plex
        drops them by itself too once it's looked; one that can't be changed here is said."""
        by = {x["rk"]: x for x in entries}
        pids = {l["pid"]: l["title"] for x in entries for l in x["playlists"]}
        px = app.owner_plex()
        for pid, title in pids.items():
            try:
                for go in range(2):             # (changed by something else between the read and the write: once more)
                    live = px.playlist_items(pid)
                    have = {t["ratingKey"] for t in live}
                    desired = []
                    for t in live:
                        x = by.get(t["ratingKey"])
                        if not x:
                            desired.append({"itemId": t["itemId"], "ratingKey": t["ratingKey"]})
                        elif x.get("swap") and x["swap"] not in have:
                            have.add(x["swap"])
                            desired.append({"ratingKey": x["swap"]})
                    if len(desired) == len(live) and all(d.get("itemId") for d in desired):
                        break
                    try:
                        r = app.apply_changes({"playlistId": pid, "title": None, "desired": desired,
                                               "expected": [t["itemId"] for t in live]}, px, app.snapshot_dir(app.OWNER))
                    except app.ApiError as e:
                        if e.status == 409 and not go:
                            continue
                        raise
                    app.PL_SONGS.pop(pid, None)
                    if not r["verified"]:
                        job["notes"].append(f"“{title}” didn't read back as it should: check it")
                    break
            except (app.ApiError, PlexError) as e:
                job["notes"].append(f"Couldn't change “{title}” ({e}): Plex takes them out itself once it's looked at the folder")
                print(f"Deleted songs: couldn't change playlist {title!r}: {e}", flush=True)

    def _scan(self, entries, job=None):
        """Have Plex look at each song's folder now (its own path for it)."""
        px, seen = app.owner_plex(), set()
        for x in entries:
            for f in x["files"]:
                if not f["plex"]:
                    continue
                folder = f["plex"][:max(f["plex"].rfind("/"), f["plex"].rfind("\\"))]
                if (x["section"], folder) in seen:
                    continue
                seen.add((x["section"], folder))
                try:
                    px.scan_folder(x["section"], folder)
                except PlexError as e:
                    print(f"Deleted songs: couldn't have Plex look at {folder}: {e}", flush=True)
                    if job is not None and not any(n.startswith("Plex couldn't") for n in job["notes"]):
                        job["notes"].append("Plex couldn't be told to look at the folder: it notices at its next scan")

    def _tidy(self, x):
        """Its own folder in the trash removed, if there's nothing of it left there."""
        hold = os.path.dirname(x["files"][0]["now"])
        if os.path.basename(os.path.dirname(hold)) != HOLD or os.path.basename(hold) != x["id"]:
            return
        try:
            if os.path.isdir(hold) and set(os.listdir(hold)) <= {"where.txt"}:
                shutil.rmtree(hold)
        except OSError as e:
            print(f"Deleted songs: couldn't tidy {hold}: {e}", flush=True)

    # ------------------------------------------------------------ putting back
    def put_back(self, ids):
        """The files back where they were, and Plex told; the playlists follow once the library has the song (tick)."""
        want = self._pick(ids, "trash")
        if not self._work.acquire(timeout=45):
            raise DeleteError(409, "StormAmp is still deleting or clearing other songs: try again in a moment")
        back, failed = [], []
        try:
            for x in want:
                name = x["song"]["title"]
                if x["state"] != "trash":
                    continue
                gone = [f for f in x["files"] if not os.path.isfile(f["now"])]
                if any(not f.get("side") for f in gone):
                    failed.append({"title": name, "error": "Its file isn't in the trash folder any more, or that drive isn't connected"})
                    continue
                here = [f for f in x["files"] if f not in gone and not (f.get("side") and os.path.exists(f["was"]))]
                if any(os.path.exists(f["was"]) for f in here):
                    failed.append({"title": name, "error": "There's a file with its name where it was (downloaded again?), so it's left in the trash"})
                    continue
                with self._lock:
                    x["state"] = "returning"
                    x["returnAt"] = time.time()
                    self.save()
                try:
                    self._move([(f["now"], f["was"]) for f in here])
                except OSError as e:
                    with self._lock:
                        x["state"] = "trash"
                        self.save()
                    failed.append({"title": name, "error": self._why(e)})
                    continue
                with self._lock:
                    x["block"] = False
                    for o in x["off"].values():
                        if o["state"] == "due":     # (not taken off yet: now it never is)
                            o["state"] = "left"
                    self.save()
                self._tidy(x)
                back.append(x)
                print(f"Deleted songs: {name!r} ({x['song']['artist']}) put back by the owner", flush=True)
            if back:
                try:
                    self._scan(back)
                finally:
                    app.library_again()
        finally:
            self._work.release()
        return {"back": len(back), "failed": failed}

    def _pick(self, ids, *states):
        if not isinstance(ids, list) or not ids or len(ids) > 5000 or not all(isinstance(i, str) for i in ids):
            raise DeleteError(400, "Which songs?")
        ids = set(ids)
        out = [x for x in self._items(*states) if x["id"] in ids]
        if not out:
            raise DeleteError(404, "Those aren't in Deleted Songs any more")
        return out

    def _finish(self, x, px, lib):
        """One whose files are back: in the library yet? Then into its playlists, at its place, and done."""
        paths = {_norm(f["plex"]) for f in x["files"] if f["plex"]}
        t = next((t for t in lib.tracks if t.get("file") and _norm(t["file"]) in paths), None)
        if not t or not px.has_item(t["ratingKey"]):
            return False
        rk = str(t["ratingKey"])
        moved = {y["rk"]: y["now"] for y in self._items("back") if y.get("now")}
        notes = []
        for l in (x["playlists"] if not x.get("swap") else []):
            svc = app.brought_back(l["pid"], app.OWNER)
            if svc:
                if any(o["pid"] == l["pid"] and o["state"] == "off" for o in x["off"].values()):
                    notes.append(f"“{l['title']}” comes from {svc}: add the song to it there")
                continue
            try:
                live = px.playlist_items(l["pid"])
            except PlexError as e:
                if e.status == 404:
                    notes.append(f"“{l['title']}” has been deleted since")
                    continue
                raise
            keys = [i["ratingKey"] for i in live]
            if rk in keys:
                continue
            at = next((keys.index(k) + 1 for b in l["before"] for k in (b, moved.get(b)) if k in keys), None)
            if at is None:
                at = min(l["pos"], len(keys)) if not l["before"] else 0
            desired = [{"itemId": i["itemId"], "ratingKey": i["ratingKey"]} for i in live]
            desired.insert(at, {"ratingKey": rk})
            r = app.apply_changes({"playlistId": l["pid"], "title": None, "desired": desired, "expected": [i["itemId"] for i in live]},
                                  px, app.snapshot_dir(app.OWNER))
            app.PL_SONGS.pop(l["pid"], None)
            if not r["verified"]:
                notes.append(f"“{l['title']}” didn't read back as it should: check it")
        with self._lock:
            x.update(state="back", now=rk, backAt=time.time(), error=None, note="; ".join(notes) or None)
            self.save()
        print(f"Deleted songs: {x['song']['title']!r} is in the library again" + (f" ({x['note']})" if notes else ""), flush=True)
        return True

    # ------------------------------------------------------------ for good
    def purge(self, ids=None):
        """The files removed for good: these, or the ones kept long enough. Only ever files in the trash folder."""
        if not self._work.acquire(timeout=20 if ids is not None else 0):
            if ids is None:
                return {"gone": 0, "failed": []}
            raise DeleteError(409, "StormAmp is still deleting or putting back other songs: try again in a moment")
        try:
            if ids is not None:
                want = self._pick(ids, "trash")
            else:
                days = self.keep_days()
                want = [x for x in self._items("trash") if x["at"] < time.time() - days * 86400] if days else []
            n, failed = 0, []
            for x in want:
                try:
                    for f in x["files"]:
                        hold = os.path.dirname(f["now"])
                        if os.path.basename(hold) != x["id"] or os.path.basename(os.path.dirname(hold)) != HOLD:
                            raise OSError("not in the trash folder")
                        if os.path.isfile(f["now"]):
                            os.remove(f["now"])
                        elif not os.path.isdir(os.path.dirname(os.path.dirname(hold))):
                            raise OSError("its drive isn't connected")
                except OSError as e:
                    failed.append({"title": x["song"]["title"], "error": self._why(e)})
                    continue
                self._tidy(x)
                with self._lock:
                    x.update(state="gone", goneAt=time.time())
                    self.save()
                n += 1
            if n:
                print(f"Deleted songs: {_plural(n, 'song')} removed for good " + ("by the owner" if ids is not None else f"(deleted over {days} days ago)"),
                      flush=True)
            return {"gone": n, "failed": failed}
        finally:
            self._work.release()

    def allow_again(self, ids):
        """The page's Allow Downloads."""
        return self._unblock({x["id"] for x in self._pick(ids, "trash", "gone")})

    # ------------------------------------------------------------ for the page
    def view(self):
        with self._lock:
            items = [x for x in self.state["items"] if x["state"] in ("trash", "returning") or (x["state"] == "gone" and x.get("block"))
                     or (x["state"] == "back" and x.get("note"))]
            days = self.keep_days()
            out = [{"id": x["id"], "go": x.get("go"), "at": x["at"], "state": x["state"], **{k: x["song"].get(k) for k in ("title", "artist", "album", "duration")},
                    "size": x["size"], "files": [f["was"] for f in x["files"] if not f.get("side")],
                    "playlists": [l["title"] for l in x["playlists"]] if not x.get("swap") else [], "block": bool(x.get("block")),
                    "until": x["at"] + days * 86400 if days and x["state"] == "trash" else None, "error": x.get("error"), "note": x.get("note"),
                    "off": [{k: o.get(k) for k in ("service", "name", "state", "why")} for o in x["off"].values()]} for x in items]
            job = json.loads(json.dumps(self.job)) if self.job else None
            jobs = json.loads(json.dumps(self.jobs))
        return {"items": out[::-1], "keep": days, "choices": list(KEEP_CHOICES), "size": sum(x["size"] for x in out if x["state"] == "trash"), "job": job, "jobs": jobs}

    # ------------------------------------------------------------ by itself
    def recover(self):
        """At start: one stopped part way. Its files are put where the stop left most sense: all moved, it's in the
        trash; else they go back, and it was never deleted."""
        with self._work:            # (not while a delete of now is going: its song is "moving" too)
            self._recover()

    def _recover(self):
        changed = False
        for x in self._items("moving", "returning"):
            away = [f for f in x["files"] if os.path.isfile(f["now"]) and not os.path.exists(f["was"])]
            main = [f for f in x["files"] if not f.get("side")]
            if x["state"] == "moving":
                if all(f in away for f in main):
                    x["state"] = "trash"
                else:
                    try:
                        self._move([(f["now"], f["was"]) for f in away])
                    except OSError:
                        x["state"] = "trash"            # (kept, so Put Back can be tried)
                        x["error"] = "StormAmp stopped while deleting this one, and some of its files are still where they were"
                        changed = True
                        continue
                    self._tidy(x)
                    with self._lock:
                        self.state["items"].remove(x)
                changed = True
            elif away and any(f in away for f in main):     # (returning, and stopped before its files went)
                x["state"] = "trash"
                changed = True
        if changed:
            self.save()

    def tick(self):
        """Put back ones once the library has them; ones kept long enough cleared; the download block lifted from a
        song that's in the library again some other way."""
        if app._lib["lib"] is None or app.plex is None:
            return
        lib = app.library()
        for x in self._items("returning"):
            if time.time() - (x.get("returnAt") or 0) < SETTLE:
                continue                        # (Plex may still be taking it out of the library)
            try:
                self._finish(x, app.owner_plex(), lib)
            except Exception as e:
                with self._lock:
                    x["error"] = f"Its files are back, but not its playlists yet ({e})"
                print(f"Deleted songs: {x['song']['title']!r}: {x['error']}", flush=True)
            if x["state"] == "returning" and not x.get("error") and time.time() - (x.get("returnAt") or 0) > 1800:
                with self._lock:
                    x["error"] = "Its files are back, but Plex hasn't added it yet: scan the library in Plex"
        if self._looked_at is not lib:
            mine = {x["rk"] for x in self._items(*IN_BIN)}
            if not any(lib.get(rk) for rk in mine if rk):   # (a library read from before they went says nothing)
                back = set()
                for x in self._items(*IN_BIN):
                    if x.get("block") and not x.get("swap") and self._same(lib, x["song"]):
                        back.add(x["id"])
                self._unblock(back)
                self._looked_at = lib
        self.purge()
        with self._lock:
            now, n = time.time(), len(self.state["items"])
            gone = [x["id"] for x in self.state["items"] if x["state"] == "gone"]
            old = set(gone[:-MOST_GONE]) if len(gone) > MOST_GONE else set()
            self.state["items"] = [x for x in self.state["items"] if x["id"] not in old
                                   and not (x["state"] == "back" and now - (x.get("backAt") or 0) > BACK_FOR)]
            if len(self.state["items"]) != n:
                self.save()

    def watch(self):
        try:
            self.recover()
        except Exception:
            traceback.print_exc()
        while True:
            time.sleep(20)
            try:
                self.tick()
            except Exception:
                traceback.print_exc()

    def forget_plex(self, why):
        """Another Plex server from now on: its song and playlist numbers are others. The files in the trash are still
        the owner's, so they stay, and can still be put back where they were."""
        jsonstore.set_aside(self.path, why)
        with self._lock:
            for x in self.state["items"]:
                x.update(rk="", playlists=[], swap=None, now=None)
                for o in x["off"].values():
                    if o["state"] == "due":
                        o["state"] = "left"
            self.save()
