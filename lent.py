"""Lent songs (5 Dec 2026): a song that's only on someone's phone, played on another of their
players ("Play Phone Songs On Other Devices", the choice "Directly When Possible, Otherwise Through
The Server"). When the other player can't fetch it straight from the phone, the phone uploads it
here, the player streams it from here, and this copy is deleted.

What this is careful about:
- Only the person's own: everything is kept per signed-in person (uid). Anyone else asking for an
  id gets "not there", the same as for one that never was.
- Nothing about the song is known here: an id the phone made up, a size, the file's type. No
  title, artist, album or file name ever reaches this module, and its log lines say only
  "a lent song".
- Not free storage: a file is taken only for an id the phone has put on offer (offer), and held
  within the limits below (the oldest go first).
- Never kept: a file goes when the phone withdraws it (done), 6 hours after it came, when its
  person signs out (drop_person), and everything in the folder when the server starts
  (clean_start). What's on offer is in memory only, 12 hours.
- Nothing global is held while waiting or sending: one Condition (cv) guards the bookkeeping;
  waiting is cv.wait (which lets go of it), and writing, reading and deleting files happen
  outside it.

  POST   /api/lent/offer   {ids}            these may be asked for
  GET    /api/lent/wanted?wait=25           the phone's long poll: asked for, not here yet
  POST   /api/lent/<id>                     the phone uploads one (app.py streams it to Upload)
  GET    /api/lent/<id>                     the player's stream (waits a while for the upload)
  DELETE /api/lent/<id>, POST /api/lent/done {ids} | {all: true}     withdrawn
"""
import hashlib
import os
import re
import secrets
import shutil
import threading
import time

ID = re.compile(r"[A-Za-z0-9_-]{22,64}")
MAX_FILE = 600 * 1024 * 1024        # one song
MAX_TOTAL = 2 * 1024 ** 3           # a person's, at once (the oldest dropped first)
MAX_FILES = 40                      # a person's, at once (the oldest dropped first)
MAX_OFFER_CALL = 500                # ids in one offer
MAX_OFFERS = 2000                   # ids a person has on offer at once (a queue is 2000 at most: remote.py)
OFFER_SECS = 12 * 3600              # an offer lasts this long (offered again: from then)
FILE_SECS = 6 * 3600                # a file is deleted this long after it was uploaded
WAIT = 25                           # s a player's request waits for the upload (well under Cloudflare's 100)
WAIT_UPLOADING = 80                 # ...and if the upload has started by then, this long in all
WANT_SECS = 120                     # an id stays "wanted" this long after a player last asked for it
SPARE = 1024 ** 3                   # disk space left alone: no upload that would leave less
SWEEP = 60                          # s between clean-ups (watch)
TYPES = re.compile(r"audio/[A-Za-z0-9.+-]{1,40}|application/ogg")
# (some phones call an .m4a or a .webm a video: the same file, said as sound. Nothing else is ever
# served from here as anything but a download: a page mustn't be able to upload one.)
AS_AUDIO = {"video/mp4": "audio/mp4", "video/webm": "audio/webm", "video/3gpp": "audio/3gpp", "video/ogg": "audio/ogg"}


class LentError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def content_type(said):
    """The type a lent file is served as, from what the phone said it was."""
    base = str(said or "").split(";")[0].strip().lower()
    base = AS_AUDIO.get(base, base)
    return base if TYPES.fullmatch(base) else "application/octet-stream"


class Upload:
    """One upload under way (Lent.begin). write() each piece, then commit(); abort() if it stopped.
    The file is written outside Lent's lock; `dead` is set if the lend was withdrawn meanwhile."""

    def __init__(self, store, uid, lid, entry, size, ctype, tmp, path):
        self.store, self.uid, self.id, self.entry = store, uid, lid, entry
        self.size, self.ctype, self.tmp, self.path = size, ctype, tmp, path
        self.got = 0
        self.dead = False
        self.f = open(tmp, "wb")

    def write(self, chunk):
        if self.dead:
            raise LentError(404, "That song isn't on offer any more")
        if self.got + len(chunk) > self.size:       # (never more than it said: app.py reads only that much)
            raise LentError(400, "More was sent than Content-Length said")
        self.f.write(chunk)
        self.got += len(chunk)

    def commit(self):
        self.f.close()
        if self.got != self.size:
            self.abort()
            raise LentError(400, "The upload was cut short")
        self.store._finish(self)

    def abort(self):
        try:
            self.f.close()
        except OSError:
            pass
        self.store._gave_up(self)


class Lent:
    def __init__(self, root, log=None):
        self.root = root
        self.cv = threading.Condition()
        self.people = {}        # uid -> {id -> {"at", "wanted", "file": None | {...}, "up": None | Upload}}
        self._doomed = []       # files that couldn't be deleted yet (Windows: one being sent): tried again
        self.log = log or (lambda text: None)

    # ---------------------------------------------------------------- files (never under cv)
    def _folder(self, uid):
        # (a person's own folder: their uid's safe characters, and a hash so no two people share one)
        safe = re.sub(r"[^A-Za-z0-9_-]", "_", str(uid))[:40]
        return os.path.join(self.root, f"{safe}-{hashlib.sha256(str(uid).encode('utf-8')).hexdigest()[:12]}")

    @staticmethod
    def _name(lid):
        # (not the id itself: ids differ by upper and lower case, and file names on Windows don't;
        # and a new name each upload, so a copy still being sent is never in a new one's way)
        return f"{hashlib.sha256(lid.encode('ascii')).hexdigest()[:32]}.{secrets.token_hex(6)}"

    def _delete(self, paths):
        """Delete these files now; the ones that can't be (still being sent to a player, on
        Windows) are kept on a list and tried again by tidy()."""
        left = []
        for p in paths:
            try:
                os.remove(p)
            except FileNotFoundError:
                pass
            except OSError:
                left.append(p)
        if left:
            with self.cv:
                self._doomed += left

    def tidy(self):
        """Try again to delete what couldn't be deleted before."""
        with self.cv:
            if not self._doomed:
                return
            paths, self._doomed = self._doomed, []
        self._delete(paths)

    def clean_start(self):
        """The server is starting: everything in the folder goes (nothing in memory says whose
        it was any more). Only ever this module's own folder, which must be called "lent"."""
        if os.path.basename(os.path.normpath(self.root)).lower() != "lent":
            raise ValueError("Not the lent folder")
        with self.cv:
            self.people, self._doomed = {}, []
            self.cv.notify_all()
        n = 0
        if os.path.isdir(self.root):
            for d, dirs, files in os.walk(self.root):
                n += len(files)
            shutil.rmtree(self.root, ignore_errors=True)
        if os.path.isdir(self.root) and any(files for _, _, files in os.walk(self.root)):
            self.log("Lent songs: some of the files left from before couldn't be deleted (they're tried again as it runs)")
            with self.cv:
                self._doomed += [os.path.join(d, f) for d, _, files in os.walk(self.root) for f in files]
        elif n:
            self.log(f"Lent songs: {n} file{'s' if n != 1 else ''} left from before deleted")
        return n

    # ---------------------------------------------------------------- helpers (hold cv)
    def _take(self, uid, lid):
        """Take this lend off offer: what's to delete (a list of paths)."""
        e = self.people.get(uid, {}).pop(lid, None)
        if e is None:
            return []
        out = []
        if e["file"]:
            out.append(e["file"]["path"])
            e["file"] = None
        if e["up"]:
            e["up"].dead = True         # (its upload stops at the next piece, and deletes its own part)
        if not self.people.get(uid):
            self.people.pop(uid, None)
        return out

    def _used(self, uid):
        files = [e["file"] for e in self.people.get(uid, {}).values() if e["file"]]
        ups = [e["up"] for e in self.people.get(uid, {}).values() if e["up"]]
        return files, ups

    @staticmethod
    def check_id(lid):
        lid = str(lid or "")
        if not ID.fullmatch(lid):
            raise LentError(400, "Bad id")
        return lid

    # ---------------------------------------------------------------- the phone
    def offer(self, uid, ids):
        """These lends exist and may be asked for (again: for another 12 hours)."""
        if not isinstance(ids, list) or len(ids) > MAX_OFFER_CALL or not all(isinstance(i, str) and ID.fullmatch(i) for i in ids):
            raise LentError(400, f"ids: a list of at most {MAX_OFFER_CALL} ids")
        now = time.time()
        gone = []
        with self.cv:
            mine = self.people.setdefault(uid, {})
            for i in ids:
                e = mine.get(i)
                if e is None:
                    mine[i] = {"at": now, "wanted": 0.0, "file": None, "up": None}
                else:
                    e["at"] = now
            for i in sorted(mine, key=lambda k: mine[k]["at"])[:max(0, len(mine) - MAX_OFFERS)]:
                gone += self._take(uid, i)
            if not mine:
                self.people.pop(uid, None)
            self.cv.notify_all()
        self._delete(gone)
        return {"ok": True}

    def wanted(self, uid, wait=0):
        """The phone's long poll: the ids a player has asked for that aren't here (and aren't
        being uploaded), the longest-waiting first. At once if there are any, else after `wait` s."""
        end = time.time() + max(0.0, min(float(wait), WAIT))
        with self.cv:
            while True:
                now = time.time()
                mine = self.people.get(uid, {})
                ids = sorted((i for i, e in mine.items() if e["file"] is None and e["up"] is None
                              and now - e["wanted"] < WANT_SECS and now - e["at"] < OFFER_SECS),
                             key=lambda i: mine[i]["wanted"])
                if ids or now >= end:
                    return {"ids": ids}
                self.cv.wait(min(end - now, 10))

    def begin(self, uid, lid, size, ctype=None):
        """An upload of `size` bytes is about to come: an Upload to write it to, or None if this
        lend's file is here already (nothing to do). Refused (LentError) unless it's on offer and
        within the limits; the person's oldest files are dropped to make room."""
        lid = self.check_id(lid)
        if not isinstance(size, int) or size <= 0:
            raise LentError(400, "Nothing was sent")
        if size > MAX_FILE:
            raise LentError(413, "That song is too big to lend through the server")
        now = time.time()
        gone = []
        try:
            with self.cv:
                e = self.people.get(uid, {}).get(lid)
                if e is None or now - e["at"] >= OFFER_SECS:
                    raise LentError(404, "That song isn't on offer")
                if e["file"]:
                    return None
                if e["up"]:
                    raise LentError(409, "That song is being uploaded already")
                files, ups = self._used(uid)
                held = sum(u.size for u in ups)             # (uploads under way count in full, from their start)
                if len(ups) + 1 > MAX_FILES or held + size > MAX_TOTAL:
                    raise LentError(429, "Too many songs are being uploaded at once")
                mine = self.people[uid]
                oldest = sorted((i for i in mine if mine[i]["file"]), key=lambda i: mine[i]["file"]["at"])
                while oldest and (len(files) + len(ups) + 1 > MAX_FILES
                                  or sum(f["size"] for f in files) + held + size > MAX_TOTAL):
                    # (still on offer: a player that asks for it again has it uploaded again)
                    f = mine[oldest.pop(0)]
                    gone.append(f["file"]["path"])
                    f["file"] = None
                    files, ups = self._used(uid)
                folder = self._folder(uid)
                os.makedirs(folder, exist_ok=True)
                try:
                    if shutil.disk_usage(folder).free < size + SPARE:
                        raise LentError(507, "The server hasn't the disk space for that song")
                except OSError:
                    pass                                    # (can't be told: the write says if it's full)
                path = os.path.join(folder, self._name(lid))
                up = Upload(self, uid, lid, e, size, content_type(ctype), path + ".part", path)
                e["up"] = up
                return up
        finally:
            self._delete(gone)

    def _finish(self, up):
        """(Upload.commit) The whole file is written: it's the lend's file from now."""
        e = up.entry
        with self.cv:
            ok = not up.dead and self.people.get(up.uid, {}).get(up.id) is e
            if e["up"] is up:
                e["up"] = None
            if ok:
                try:
                    os.replace(up.tmp, up.path)
                except OSError:
                    ok = None
                else:
                    e["file"] = {"path": up.path, "size": up.size, "ctype": up.ctype, "at": time.time()}
                    e["wanted"] = 0.0
            self.cv.notify_all()
        if not ok:
            self._delete([up.tmp])
            if ok is None:
                raise LentError(503, "The song couldn't be kept just now")
            raise LentError(404, "That song isn't on offer any more")

    def _gave_up(self, up):
        with self.cv:
            if up.entry["up"] is up:
                up.entry["up"] = None
            self.cv.notify_all()
        self._delete([up.tmp])

    def done(self, uid, ids=None, everything=False):
        """The phone withdraws these lends (or all of its person's): off offer, files deleted."""
        if not everything and (not isinstance(ids, list) or len(ids) > MAX_OFFERS
                               or not all(isinstance(i, str) for i in ids)):
            raise LentError(400, "ids: a list of ids, or all: true")
        gone, n = [], 0
        with self.cv:
            mine = self.people.get(uid, {})
            for i in (list(mine) if everything else ids):
                if i in mine:
                    n += 1
                    gone += self._take(uid, i)
            self.cv.notify_all()
        self._delete(gone)
        return {"ok": True, "gone": n}

    # ---------------------------------------------------------------- the player
    def open(self, uid, lid, wait=None, long=None):
        """(path, type) of this lend's file, for the person it belongs to. Not here yet but on
        offer: it's marked wanted (the phone's long poll hears at once) and this waits up to
        `wait` s (WAIT) for the upload - `long` s (WAIT_UPLOADING) in all if the upload has started
        by then. None if it isn't theirs, isn't on offer, was withdrawn while waiting, or didn't
        come in time."""
        if not ID.fullmatch(str(lid or "")):
            return None
        wait = WAIT if wait is None else wait
        long = WAIT_UPLOADING if long is None else long
        start = time.time()
        with self.cv:
            e = self.people.get(uid, {}).get(lid)
            if e is None or start - e["at"] >= OFFER_SECS:
                return None
            told = False
            while e["file"] is None:
                now = time.time()
                if self.people.get(uid, {}).get(lid) is not e:
                    return None                         # (withdrawn, or its person signed out)
                if now >= start + (max(wait, long) if e["up"] is not None else wait):
                    return None
                e["wanted"] = now                       # (still being waited for)
                if not told:
                    told = True
                    self.cv.notify_all()                # (the phone's long poll: wanted)
                self.cv.wait(min(start + (max(wait, long) if e["up"] is not None else wait) - now, 5))
            return e["file"]["path"], e["file"]["ctype"]

    # ---------------------------------------------------------------- clean-up
    def drop_person(self, uid):
        """Their sign-in ended: nothing of theirs is on offer, and their files are deleted."""
        gone = []
        with self.cv:
            n = len(self.people.get(uid, {}))
            files = sum(1 for e in self.people.get(uid, {}).values() if e["file"])
            for i in list(self.people.get(uid, {})):
                gone += self._take(uid, i)
            self.cv.notify_all()
        self._delete(gone)
        try:
            os.rmdir(self._folder(uid))                 # (empty by now, unless one is still being sent)
        except OSError:
            pass
        return n, files

    def sweep(self, now=None):
        """Files past FILE_SECS are deleted (their lends stay on offer); offers past OFFER_SECS
        go, with any file; what couldn't be deleted before is tried again. -> files deleted."""
        now = now or time.time()
        gone = []
        with self.cv:
            for uid in list(self.people):
                for i, e in list(self.people[uid].items()):
                    if now - e["at"] >= OFFER_SECS:
                        gone += self._take(uid, i)
                    elif e["file"] and now - e["file"]["at"] >= FILE_SECS:
                        gone.append(e["file"]["path"])
                        e["file"] = None
            if gone:
                self.cv.notify_all()
        self._delete(gone)
        self.tidy()
        if gone:
            self.log(f"Lent songs: {len(gone)} lent song{'s' if len(gone) != 1 else ''} past {FILE_SECS // 3600} hours deleted")
        return len(gone)

    def watch(self):
        """(its own thread) The clean-up, every minute."""
        while True:
            time.sleep(SWEEP)
            try:
                self.sweep()
            except Exception as e:                      # (never stops looking)
                self.log(f"Lent songs: the clean-up failed ({type(e).__name__}: {e})")

    def held(self, uid=None):
        """How much is here: {"offers", "files", "bytes", "uploading"} for one person, or everyone."""
        with self.cv:
            es = [e for u, mine in self.people.items() if uid is None or u == uid for e in mine.values()]
            return {"offers": len(es), "files": sum(1 for e in es if e["file"]),
                    "bytes": sum(e["file"]["size"] for e in es if e["file"]),
                    "uploading": sum(1 for e in es if e["up"])}
