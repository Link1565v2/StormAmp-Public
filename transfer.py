r"""Settings › Move StormAmp: everything to another computer, in one file (30 Dec 2026).

The file. A short plain header (what it is, the salt), then the rest in pieces of PIECE bytes, each sealed with AES-GCM
under a key made from the owner's passphrase (scrypt). The pieces are numbered and the last is marked, so one that's
been changed, moved, cut short or added is found. Inside is a tar: about.json, the data folder's files, end.json.

Sign-ins. StormAmp keeps each one locked to this computer (dpapi.py: the Windows account, or secret.key on Linux), so a
copied data folder can't read them. Every locked one in a .json file is found by how it starts, unlocked as it goes into
the sealed file, and locked again by the computer it arrives at. Nothing unlocked is ever written to a disk.

One server at a time. The file is made with StormAmp asleep: asked for, the server restarts, and before it starts any of
its work it makes the file and stays asleep (Sleeper), answering only to say so. So nothing changes after it's in the
file, and the two never keep the same accounts and playlists in step at once. The owner can wake it again.

Arriving. A StormAmp nobody has set up yet opens the file into restore\, checks it to the end, and restarts; at_start
then puts the files in place before anything is opened, the few that were there kept in before-restore\. Until then
nothing has changed; stopped part way, the next start carries on.
"""
import base64
import hashlib
import io
import json
import os
import re
import shutil
import socket
import struct
import tarfile
import threading
import time
import unicodedata

import jsonstore
import moving
from moving import MoveError

MAGIC = b"StormAmp transfer 1\n"
PIECE = 1 << 20
SCRYPT = {"n": 1 << 17, "r": 8, "p": 1}         # (about 128 MB of memory and a third of a second, for each guess)
EXT = ".stormamp"
MIN_PASS = 12
ASLEEP, RESTORE, STAGED = "asleep.json", "restore.json", "restore"
BEFORE, ARRIVED, FAILED = "before-restore", "arrived.json", "transfer-failed.json"
# Left behind: made again by themselves, about this computer, or locked to it (the sign-in windows' browser profiles).
# Everything not named here comes, so something StormAmp starts keeping later isn't forgotten.
LEAVE_TOP = {"logs", "tools", "updates", "rip-work", "adb-home", "tizen-studio", "samsungtv-builds", "transfer", STAGED, BEFORE}
LEAVE_FILES = {"secret.key", "tidalmirror.key", ASLEEP, RESTORE, ARRIVED, FAILED, moving.MARK}
LEAVE_PATHS = {"backups/state", "private/firebase-service-account.json"}    # (state: zips of files locked to this computer)
CACHE_KEEP = {"lyrics", "mvalign", "foryou-plays.json", "foryou-similar.json"}
CACHE_COPIES = {"remuxed", "converted", "yearvideo"}                        # (Playback Copies: if they're ticked)
LEAVE_ENDS = re.compile(r"(\.prev|\.tmp|\.moving|\.damaged-[\d-]+)$")
DPAPI_START = "AQAAANCMnd8BFdERjHoAwE/Cl+s"       # how every DPAPI blob begins, in base64
KEYFILE_START = "U0FLM"                           # ...and keyfile.py's ("SAK1")


# ---------------------------------------------------------------- the sealed file
def _key(passphrase, salt, n, r, p):
    text = unicodedata.normalize("NFC", passphrase).encode("utf-8")
    return hashlib.scrypt(text, salt=salt, n=n, r=r, p=p, maxmem=256 * n * r, dklen=32)


def _nonce(i, last):
    return struct.pack(">QxxxB", i, 1 if last else 0)


class Sealer(io.RawIOBase):
    """Write to it; each PIECE goes to f, sealed. finish() seals the last."""

    def __init__(self, f, passphrase):
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
        salt = os.urandom(16)
        head = json.dumps({"salt": base64.b64encode(salt).decode(), **SCRYPT}).encode()
        self.head = MAGIC + struct.pack(">I", len(head)) + head
        self.f, self.aes, self.i, self.buf = f, AESGCM(_key(passphrase, salt, **SCRYPT)), 0, bytearray()
        f.write(self.head)

    def writable(self):
        return True

    def write(self, b):
        self.buf += b
        while len(self.buf) > PIECE:                # (one piece is always held back: it may be the last)
            self._put(bytes(self.buf[:PIECE]), False)
            del self.buf[:PIECE]
        return len(b)

    def _put(self, piece, last):
        sealed = self.aes.encrypt(_nonce(self.i, last), piece, self.head)
        self.f.write(struct.pack(">I", len(sealed)) + sealed)
        self.i += 1

    def finish(self):
        self._put(bytes(self.buf), True)
        self.buf.clear()


class Opener(io.RawIOBase):
    """Read from it: the contents, each piece checked before any of it is given out."""

    def __init__(self, f, passphrase):
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
        bad = MoveError("That isn't a StormAmp transfer file")
        if f.read(len(MAGIC)) != MAGIC:
            raise bad
        raw = f.read(4)
        n = struct.unpack(">I", raw)[0] if len(raw) == 4 else 0
        if not 0 < n < 4096:
            raise bad
        head = f.read(n)
        try:
            h = json.loads(head)
            salt, work = base64.b64decode(h["salt"]), {k: int(h[k]) for k in SCRYPT}
        except (ValueError, KeyError, TypeError):
            raise bad from None
        if work != SCRYPT:                          # (a made-up header can't ask for all this computer's memory)
            raise MoveError("That transfer file is from a different version of StormAmp: update StormAmp here first")
        self.head = MAGIC + raw + head
        self.f, self.aes, self.i, self.buf, self.ended = f, AESGCM(_key(passphrase, salt, **work)), 0, b"", False
        self._next()

    def _next(self):
        from cryptography.exceptions import InvalidTag
        raw = self.f.read(4)
        n = struct.unpack(">I", raw)[0] if len(raw) == 4 else 0
        sealed = self.f.read(n) if 16 <= n <= PIECE + 16 else b""
        if not sealed or len(sealed) < n:
            raise MoveError("The transfer file is cut short: copy it here again")
        for last in (False, True):
            try:
                self.buf = self.aes.decrypt(_nonce(self.i, last), sealed, self.head)
                break
            except InvalidTag:
                pass
        else:
            raise MoveError("That passphrase doesn't open this file" if self.i == 0 else "The transfer file is damaged: copy it here again")
        self.i += 1
        self.ended = last
        if last and self.f.read(1):
            raise MoveError("The transfer file has something added at the end: copy it here again")

    def readable(self):
        return True

    def readinto(self, b):
        while not self.buf and not self.ended:
            self._next()
        n = min(len(b), len(self.buf))
        b[:n], self.buf = self.buf[:n], self.buf[n:]
        return n


# ---------------------------------------------------------------- the sign-ins in a .json file
def is_locked(s):
    if not isinstance(s, str) or len(s) < 40:
        return False
    if s.startswith(DPAPI_START):
        return True
    if not s.startswith(KEYFILE_START):
        return False
    try:
        return base64.b64decode(s, validate=True).startswith(b"SAK1")
    except ValueError:
        return False


def each_string(value, f, where=""):
    """The same JSON with f(string, where) for every string in it."""
    if isinstance(value, str):
        return f(value, where)
    if isinstance(value, list):
        return [each_string(v, f, where) for v in value]
    if isinstance(value, dict):
        return {k: each_string(v, f, f"{where}.{k}" if where else str(k)) for k, v in value.items()}
    return value


# ---------------------------------------------------------------- what goes
def goes(rel, copies):
    """Does this file (its path from the data folder, with /) go in?"""
    parts = rel.split("/")
    top, name = parts[0].lower(), parts[-1]
    if LEAVE_ENDS.search(name) or name in LEAVE_FILES or top in LEAVE_TOP:
        return rel == "updates/prefs.json"
    if any(rel.lower() == x or rel.lower().startswith(x + "/") for x in LEAVE_PATHS):
        return False
    if top == "cache":
        return len(parts) > 1 and (parts[1] in CACHE_KEEP or copies and parts[1] in CACHE_COPIES)
    return True


def what_goes(data, copies):
    return {r.replace(os.sep, "/"): v for r, v in moving.walk(data).items() if goes(r.replace(os.sep, "/"), copies)}


def sizes(data):
    """What the page says: bytes that always go, the Playback Copies, and what's left behind."""
    a, b, c = 0, 0, 0
    for rel, (n, _) in moving.walk(data).items():
        r = rel.replace(os.sep, "/")
        if goes(r, False):
            a += n
        elif goes(r, True):
            b += n
        else:
            c += n
    return {"always": a, "copies": b, "left": c}


def check_pass(p):
    if not isinstance(p, str) or len(p.strip()) < MIN_PASS:
        raise MoveError(f"Use a longer passphrase: at least {MIN_PASS} characters. A few words are easy to type and hard to guess.")
    if len(p) > 500:
        raise MoveError("That passphrase is too long")
    return p


def _plexed(settings, plex_here, protect):
    """The Plex on this computer is used without a setting (its token is Plex's own, on this computer). From another one
    it's a Plex server like any other, at this computer's address: said so in the copy that goes."""
    if plex_here and not settings.get("plexServer"):
        return {**settings, "plexServer": {**plex_here, "token": protect(plex_here["token"])}}
    return settings


def make(data, path, passphrase, version, copies=False, plex_here=None, tick=None):
    """The transfer file at `path`. {"files", "bytes", "locked"}: locked, the sign-ins that couldn't be read even here."""
    import dpapi
    files = what_goes(data, copies)
    token, locked = "unlocked-" + os.urandom(16).hex() + ":", []
    tmp = path + ".part"
    done = 0

    def member(tar, name, body, mtime=None):
        i = tarfile.TarInfo(name)
        i.size, i.mtime = len(body), int(mtime or time.time())
        tar.addfile(i, io.BytesIO(body))
    try:
        with open(tmp, "xb") as f:
            seal = Sealer(f, passphrase)
            with tarfile.open(fileobj=seal, mode="w|" if copies else "w|gz", format=tarfile.PAX_FORMAT) as tar:
                member(tar, "about.json", json.dumps({
                    "version": version, "made": time.time(), "name": socket.gethostname(), "windows": os.name == "nt",
                    "data": data, "token": token, "files": len(files), "bytes": sum(s for s, _ in files.values()),
                    "copies": bool(copies), "plexHere": bool(plex_here)}).encode())
                for rel, (_, mtime) in files.items():
                    src = os.path.join(data, *rel.split("/"))
                    if rel.endswith(".json"):
                        with open(src, "rb") as g:
                            body = g.read()
                        try:
                            was = json.loads(body.decode("utf-8-sig"))
                        except ValueError:
                            was = None              # (damaged: as it is)
                        if was is not None:
                            def out(s, where, rel=rel):
                                if not is_locked(s):
                                    return s
                                try:
                                    return token + dpapi.unprotect(s)
                                except Exception:   # noqa: BLE001 (another computer's, or damaged)
                                    locked.append(f"{rel}: {where}")
                                    return s
                            if rel == "settings.json" and isinstance(was, dict):
                                was = _plexed(was, plex_here, dpapi.protect)
                            if rel == "updates/prefs.json" and isinstance(was, dict):
                                was.pop("developer", None)      # (about this computer's own copy of the code)
                            now = each_string(was, out)
                            if now != was or rel == "updates/prefs.json":
                                body = json.dumps(now).encode()
                        member(tar, "data/" + rel, body, mtime / 1e9)
                    else:
                        i = tarfile.TarInfo("data/" + rel)
                        with open(src, "rb") as g:
                            i.size, i.mtime = os.fstat(g.fileno()).st_size, int(mtime / 1e9)
                            tar.addfile(i, g)
                    done += files[rel][0]
                    if tick:
                        tick(done)
                member(tar, "end.json", json.dumps({"files": len(files), "locked": locked}).encode())
            seal.finish()
            f.flush()
            os.fsync(f.fileno())
        # (read back, to the end, before it's called done)
        with open(tmp, "rb") as f:
            o = Opener(f, passphrase)
            while o.read(PIECE):
                pass
        os.replace(tmp, path)
    finally:
        try:
            os.remove(tmp)
        except OSError:
            pass
    return {"files": len(files), "bytes": os.path.getsize(path), "locked": locked}


def new_name(folder):
    base = "StormAmp-" + time.strftime("%Y-%m-%d")
    for n in range(1, 1000):
        p = os.path.join(folder, base + (f"-{n}" if n > 1 else "") + EXT)
        if not os.path.exists(p) and not os.path.exists(p + ".part"):
            return p
    raise MoveError("There are too many transfer files in that folder")


def ready_to_make(data, here, folder, copies):
    """The folder the file goes in, made and tried. MoveError if it won't do."""
    folder = str(folder or "").strip().strip('"').strip() or os.path.join(data, "transfer")
    if not os.path.isabs(folder):
        raise MoveError("Give the folder in full, like " + (r"E:\Move" if os.name == "nt" else "/mnt/usb"))
    folder = os.path.abspath(folder)
    if moving.within(folder, here):
        raise MoveError("Not in StormAmp's program folder: updates replace what's in there")
    if moving.within(folder, data) and not moving.same(folder, os.path.join(data, "transfer")):
        raise MoveError("Not inside the data folder: choose another, or leave it empty")
    if not moving._parent(folder):
        raise MoveError("That drive isn't there")
    need = sum(s for s, _ in what_goes(data, copies).values()) + 50_000_000
    try:
        os.makedirs(folder, exist_ok=True)
        probe = os.path.join(folder, f".stormamp-{os.getpid()}.tmp")
        with open(probe, "wb") as f:
            f.write(b"x")
        os.remove(probe)
    except OSError as e:
        raise MoveError(f"StormAmp can't write in that folder: {e.strerror or e}") from None
    free = shutil.disk_usage(folder).free
    if free < need:
        raise MoveError(f"There isn't enough room there: it may need {moving._gb(need)}, and {moving._gb(free)} is free")
    return folder


# ---------------------------------------------------------------- asleep: the old computer
def ask_to_sleep(data, folder, passphrase, copies, who):
    """Leave word for the next start: make the file, then stay asleep. (The passphrase is locked to this computer for
    the moment between, and taken off the disk as soon as it's read.)"""
    import dpapi
    jsonstore.save(os.path.join(data, ASLEEP), {"stage": "making", "folder": folder, "copies": bool(copies), "who": who,
                                                "pass": dpapi.protect(check_pass(passphrase)), "at": time.time()})
    jsonstore.forget_prev(os.path.join(data, ASLEEP))


def asleep(data):
    return moving._read(os.path.join(data, ASLEEP))


def wake(data):
    p = os.path.join(data, ASLEEP)
    for x in (p, p + ".prev"):
        try:
            os.remove(x)
        except FileNotFoundError:
            pass


class Sleeper:
    """The old computer's part: makes the file, then only says it's asleep. status() is what its page shows."""

    def __init__(self, data, version, plex_here=lambda: None, woken=lambda: None, say=print):
        self.data, self.version, self.plex_here, self.woken, self.say = data, version, plex_here, woken, say
        self.path = os.path.join(data, ASLEEP)
        self.s = asleep(data)
        self.done = self.total = 0

    def begin(self):
        """Make the file if that's still to do. If it can't be made, StormAmp wakes and says why."""
        if self.s.get("stage") != "making":
            return
        import dpapi
        locked = self.s.pop("pass", None)
        jsonstore.save(self.path, self.s)           # (off the disk before anything else)
        jsonstore.forget_prev(self.path)
        try:
            if not locked:
                raise MoveError("StormAmp was stopped while it was making the file")
            passphrase = dpapi.unprotect(locked)
            folder = self.s["folder"]
            self.total = sum(s for s, _ in what_goes(self.data, self.s.get("copies")).values())
            out = new_name(folder)
            got = make(self.data, out, passphrase, self.version, self.s.get("copies"), self.plex_here(),
                       lambda n: setattr(self, "done", n))
        except Exception as e:                      # noqa: BLE001
            self.say(f"Move StormAmp: the transfer file couldn't be made: {e}")
            jsonstore.save(os.path.join(self.data, FAILED), {"message": moving._why(e), "at": time.time()})
            self.wake()
            return
        self.s = {"stage": "asleep", "file": out, "bytes": got["bytes"], "files": got["files"], "locked": got["locked"],
                  "at": time.time(), "who": self.s.get("who")}
        jsonstore.save(self.path, self.s)
        self.say(f"Move StormAmp: the transfer file is {out}. StormAmp is asleep on this computer now")

    def wake(self):
        wake(self.data)
        self.woken()

    def status(self, owner):
        out = {"stage": self.s.get("stage"), "at": self.s.get("at"), "done": self.done, "total": self.total, "owner": owner}
        if owner:
            out.update({k: self.s.get(k) for k in ("file", "bytes", "locked")})
            out["there"] = bool(self.s.get("file")) and os.path.isfile(self.s["file"])
        return out


# ---------------------------------------------------------------- arriving: the new computer
_BAD = re.compile(r'[<>:"|?*\\\x00-\x1f]')
_DEVICE = re.compile(r"^(con|prn|aux|nul|com\d|lpt\d)(\.|$)", re.I)


def safe_rel(name):
    """A file's path here, from its name in the tar: never out of the folder, whatever system it was made on."""
    parts = name.split("/")
    if not parts or any(p in ("", ".", "..") or "\0" in p for p in parts):
        raise MoveError("The transfer file has a file with an odd name in it")
    if os.name == "nt":
        parts = [("_" + p if _DEVICE.match(p) else p).rstrip(". ") or "_" for p in (_BAD.sub("_", p) for p in parts)]
    return os.path.join(*parts)


def _newer(a, b):
    def nums(v):
        return [int(x) for x in re.findall(r"\d+", str(v))[:4]]
    return nums(a) > nums(b)


def open_file(data, path, passphrase, version, tick=None):
    """Open the file into restore\\, checked to its end and its sign-ins locked to this computer. at_start does the rest."""
    import dpapi
    stage = os.path.join(data, STAGED)
    shutil.rmtree(stage, ignore_errors=True)
    if os.path.exists(stage):
        raise MoveError("What's left of an earlier try is in the way: restart StormAmp, then try again")
    try:
        f = open(path, "rb")
    except OSError as e:
        raise MoveError(f"Couldn't open the transfer file: {e.strerror or e}") from None
    n = size = 0
    ended, about = None, None
    try:
        with f, tarfile.open(fileobj=io.BufferedReader(Opener(f, passphrase), PIECE), mode="r|*") as tar:
            for m in tar:
                g = tar.extractfile(m) if m.isfile() else None
                if g is None:
                    raise MoveError("The transfer file has something in it that isn't a file")
                if about is None:
                    if m.name != "about.json" or m.size > 100_000:
                        raise MoveError("That isn't a StormAmp transfer file")
                    about = json.loads(g.read())
                    if _newer(about["version"], version):
                        raise MoveError(f"The file is from StormAmp {about['version']}, and this is {version}: update StormAmp here first")
                    if shutil.disk_usage(data).free < about["bytes"] * 1.05 + 100_000_000:
                        raise MoveError(f"There isn't enough room in this computer's data folder: it needs {moving._gb(about['bytes'] * 1.05 + 1e8)}")
                    os.makedirs(stage)
                    continue
                if m.name == "end.json":
                    ended = json.loads(g.read())
                    continue
                if ended is not None or not m.name.startswith("data/"):
                    raise MoveError("The transfer file isn't laid out as it should be")
                rel = m.name[5:]
                if not goes(rel, True):
                    raise MoveError("The transfer file has a file in it that doesn't belong: " + rel)
                size += m.size
                if size > about["bytes"] * 1.2 + 50_000_000:
                    raise MoveError("The transfer file holds more than it says")
                dst = os.path.join(stage, safe_rel(rel))
                if os.path.exists(dst):             # (two names that are one here: Linux tells big letters from small)
                    stem, ext = os.path.splitext(dst)
                    dst = f"{stem} ({n}){ext}"
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                if rel.endswith(".json"):
                    body = g.read()
                    try:
                        was = json.loads(body.decode("utf-8-sig"))
                    except ValueError:
                        was = None
                    if was is not None:
                        t = about["token"]
                        now = each_string(was, lambda s, _w: dpapi.protect(s[len(t):]) if s.startswith(t) else s)
                        if "/" not in rel:
                            now = moving.repoint(now, about["data"], data)
                        if now != was:
                            body = json.dumps(now).encode()
                    with open(dst, "wb") as out:
                        out.write(body)
                else:
                    with open(dst, "wb") as out:
                        shutil.copyfileobj(g, out, PIECE)
                os.utime(dst, (m.mtime, m.mtime))
                n += 1
                if tick:
                    tick(size, about["bytes"])
        if not ended or ended.get("files") != n or about.get("files") != n:
            raise MoveError("The transfer file isn't whole: copy it here again")
    except (tarfile.TarError, EOFError, ValueError, KeyError, TypeError) as e:
        shutil.rmtree(stage, ignore_errors=True)
        raise MoveError(f"The transfer file couldn't be read ({type(e).__name__})") from None
    except BaseException:
        shutil.rmtree(stage, ignore_errors=True)
        raise
    jsonstore.save(os.path.join(stage, ARRIVED), {
        "at": time.time(), "from": about.get("name"), "made": about["made"], "version": about["version"],
        "crossed": bool(about.get("windows")) != (os.name == "nt"), "plexHere": bool(about.get("plexHere")),
        "locked": ended.get("locked") or []})
    jsonstore.save(os.path.join(data, RESTORE), {"stage": "ready", "at": time.time()})
    return {"files": n, "from": about.get("name"), "made": about["made"]}


def _files(top):
    return [os.path.relpath(os.path.join(d, f), top) for d, _x, fs in os.walk(top) for f in fs]


def _shift(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    for n in range(jsonstore.TRIES):
        try:
            return os.replace(src, dst)
        except PermissionError:
            if n == jsonstore.TRIES - 1:
                raise
            time.sleep(jsonstore.WAIT)


def at_start(data, say=print):
    """Put what arrived in place, before anything is opened. Stopped anywhere in it, the next start carries on; if it
    can't be done (after 5 starts), what was here before is put back. True if something arrived just now."""
    path, stage, before = (os.path.join(data, x) for x in (RESTORE, STAGED, BEFORE))
    s = moving._read(path)
    if s.get("stage") not in ("ready", "placing", "undo"):
        return False
    if s["stage"] != "undo" and s.get("tries", 0) >= 5:
        s["stage"] = "undo"
    s["tries"] = s.get("tries", 0) + 1
    jsonstore.save(path, s)
    if s["stage"] == "undo":
        for rel in _files(before):
            _shift(os.path.join(before, rel), os.path.join(data, rel))
        shutil.rmtree(stage, ignore_errors=True)
        jsonstore.save(os.path.join(data, FAILED), {"message": "What came from the other computer couldn't be put in place, so this StormAmp is as it was", "at": time.time()})
        _forget(path)
        return False
    if s["stage"] == "ready":
        # (all of this StormAmp's own state first, so none of it is left among the other's)
        for name in os.listdir(data):
            if re.search(r"\.json(\.prev)?$", name) and not name.startswith(RESTORE) and os.path.isfile(os.path.join(data, name)):
                _shift(os.path.join(data, name), os.path.join(before, name))
        s["stage"] = "placing"
        jsonstore.save(path, s)
    for rel in _files(stage):
        dst = os.path.join(data, rel)
        if os.path.exists(dst) and not os.path.exists(os.path.join(before, rel)):
            _shift(dst, os.path.join(before, rel))
        _shift(os.path.join(stage, rel), dst)
    shutil.rmtree(stage, ignore_errors=True)
    _forget(path)
    say("Move StormAmp: everything from the other computer is in place")
    return True


def _forget(path):
    for x in (path, path + ".prev"):
        try:
            os.remove(x)
        except FileNotFoundError:
            pass


class Arriving:
    """A new StormAmp opening a transfer file, in the background. fresh(): nobody has set this one up."""

    def __init__(self, data, version, fresh, restart):
        self.data, self.version, self.fresh, self.restart = data, version, fresh, restart
        self.lock, self.job, self.error = threading.Lock(), None, None

    def found(self):
        """Transfer files put in the data folder (or its transfer\\): for a server with no screen, or a big file."""
        out = []
        for d in (self.data, os.path.join(self.data, "transfer")):
            try:
                out += [os.path.join(d, x) for x in os.listdir(d) if x.lower().endswith(EXT) and os.path.isfile(os.path.join(d, x))]
            except OSError:
                pass
        return sorted(out)

    def status(self):
        return {"files": [os.path.relpath(p, self.data) for p in self.found()], "job": dict(self.job) if self.job else None,
                "error": self.error, "folder": self.data}

    def start(self, name, passphrase):
        with self.lock:
            if self.job:
                raise MoveError("It's being opened already")
            if not self.fresh():
                raise MoveError("This StormAmp has been set up already, so another's data can't be put over it")
            path = next((p for p in self.found() if os.path.relpath(p, self.data) == name), None)
            if not path:
                raise MoveError("That transfer file isn't there any more")
            if not isinstance(passphrase, str) or not passphrase:
                raise MoveError("Type the passphrase the file was made with")
            with open(path, "rb") as f:             # (a wrong passphrase is said at once)
                Opener(f, passphrase)
            self.job, self.error = {"done": 0, "total": os.path.getsize(path)}, None
        threading.Thread(target=self._run, args=(path, passphrase), daemon=True, name="arriving").start()

    def _run(self, path, passphrase):
        try:
            open_file(self.data, path, passphrase, self.version, lambda a, b: self.job.update(done=a, total=b))
            if not self.fresh():
                _forget(os.path.join(self.data, RESTORE))
                shutil.rmtree(os.path.join(self.data, STAGED), ignore_errors=True)
                raise MoveError("This StormAmp was set up while the file was being opened")
        except Exception as e:                      # noqa: BLE001
            self.error, self.job = moving._why(e), None
            return
        self.job["restarting"] = True
        self.restart()
