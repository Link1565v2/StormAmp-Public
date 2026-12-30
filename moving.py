r"""Settings › Move StormAmp: the data folder to another folder on this computer (30 Dec 2026).

A running server can't move the folder it's writing in, so it's done in two passes. The first copies everything while
StormAmp carries on. Then the server restarts, and before it opens anything (app.py calls at_start) it copies again
what has changed since, checks it, writes the new folder in data-folder.txt and carries on there. The tray app and the
Windows service read data-folder.txt afresh each time, so neither has to know.

data-move.json, beside app.py (the program folder: it's there whichever data folder is in use), says how far it got:
  copying  the first pass. A start that finds this was interrupted: nothing had changed, and nothing has.
  switch   the first pass is done: the next start does the second and switches.
  trying   switched, and the server hasn't answered from there yet. After TRIES starts that never did: back to the old.
  done     it answered from the new folder (settled()). The old folder is left as it was, until the owner removes it.
  failed   it's on the folder it was on before; `message` says why.
Setup can ask for it too (installer/server.iss): data-move-asked.json, which the server does as soon as it's up.
data-move-files.json lists what was copied, so Remove Old Folder deletes that and nothing else.

Every file is hashed as it's read and the copy read back. Files under cache\ are left out if they can't be read (they
can be made again); anything else that can't stops the move."""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time

import jsonstore

STATE, FILES = "data-move.json", "data-move-files.json"
ASKED = "data-move-asked.json"      # Setup's: {"to"}, checked (setup_asks) and left for the server it has just installed
MARK = ".stormamp-moving.json"      # in the new folder while it's being filled: a half-made copy is known as ours
TRIES = 3                           # starts from the new folder that never answered, before it goes back
SPARE = 300_000_000                 # bytes left free on the new drive, over what's copied
SKIP = {MARK, os.path.join("updates", "updating.flag")}
NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)


class MoveError(Exception):
    pass


def same(a, b):
    return _norm(a) == _norm(b)


def _norm(p):
    return os.path.normcase(os.path.realpath(p)).rstrip("\\/")


def within(a, b):
    """Is a in b, or b itself? (links and short names followed, so a folder can't pass for another)"""
    a, b = _norm(a), _norm(b)
    return a == b or a.startswith(b + os.sep)


def _is_link(p):
    return os.path.islink(p) or os.path.isjunction(p)


def _cache(rel):
    return rel.split(os.sep, 1)[0].lower() == "cache"


def walk(top):
    """{path from top: (size, mtime_ns)} of every file. A link in it (but in cache) is refused: what it leads to isn't
    in this folder, so a copy would be a different thing."""
    out = {}

    def bad(e):
        rel = os.path.relpath(e.filename, top) if e.filename else ""
        if not _cache(rel):
            raise MoveError(f"Couldn't look in {e.filename}: {e.strerror}")
    for d, dirs, files in os.walk(top, onerror=bad):
        for x in list(dirs) + files:
            p = os.path.join(d, x)
            if _is_link(p):
                rel = os.path.relpath(p, top)
                if not _cache(rel):
                    raise MoveError(f"{p} is a link to somewhere else, so StormAmp can't move it. Take the link out, then try again.")
                (dirs if x in dirs else files).remove(x)
        for x in files:
            p = os.path.join(d, x)
            rel = os.path.relpath(p, top)
            if rel in SKIP:
                continue
            try:
                st = os.stat(p)
            except FileNotFoundError:
                continue                            # (a temporary file, gone again)
            out[rel] = (st.st_size, st.st_mtime_ns)
    return out


def _hash(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        while b := f.read(1 << 20):
            h.update(b)
    return h.hexdigest()


def copy_file(src, dst):
    """Copy one file, whole or not at all, and read the copy back."""
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    tmp = dst + ".moving"
    h = hashlib.sha256()
    try:
        with open(src, "rb") as a, open(tmp, "wb") as b:
            while c := a.read(1 << 20):
                h.update(c)
                b.write(c)
            b.flush()
            os.fsync(b.fileno())
        shutil.copystat(src, tmp)
        if _hash(tmp) != h.hexdigest():
            raise MoveError(f"The copy of {src} didn't match it: the new drive may have a fault")
        os.replace(tmp, dst)
    finally:
        try:
            os.remove(tmp)
        except OSError:
            pass


def _copied(src, dst, rel, want):
    """Is it there already, the same? (cache files by size and time; everything else by its contents)"""
    try:
        st = os.stat(dst)
    except OSError:
        return False
    if st.st_size != want[0] or abs(st.st_mtime_ns - want[1]) > 2_000_000_000:
        return False
    return _cache(rel) or _hash(src) == _hash(dst)


def mirror(src, dst, tick=None, stop=lambda: False):
    """Make dst the same as src. {path: [size, mtime_ns]} of what's there after."""
    want, kept, did = walk(src), {}, 0
    for rel, w in want.items():
        if stop():
            raise MoveError("Stopped")
        a, b = os.path.join(src, rel), os.path.join(dst, rel)
        try:
            if not _copied(a, b, rel, w):
                copy_file(a, b)
            kept[rel] = list(w)
        except FileNotFoundError:
            if os.path.exists(a):
                raise
        except OSError as e:
            if not _cache(rel):
                raise MoveError(f"Couldn't copy {a}: {e.strerror or e}") from None
        did += w[0]
        if tick:
            tick(did, rel)
    for rel in walk(dst):                           # (what's gone from src since the first pass)
        if rel not in want:
            _rm(os.path.join(dst, rel))
    for d, _dirs, _files in os.walk(src):           # (empty folders too)
        rel = os.path.relpath(d, src)
        if not _cache(rel):
            os.makedirs(os.path.join(dst, rel), exist_ok=True)
    return kept


# ---------------------------------------------------------------- paths kept in the data that are in the data folder
def repoint(value, old, new):
    """The same JSON with each path in the old data folder now in the new one (keys too)."""
    windows = bool(re.match(r"^([A-Za-z]:|\\\\)", old))        # (the old folder's kind of path: a transfer may cross systems)
    here = os.name == "nt"
    fold = str.lower if windows else str

    def path(s):
        for o in {old, old.replace("\\", "/")} if windows else {old}:
            if fold(s[:len(o)]) == fold(o) and (len(s) == len(o) or s[len(o)] in ("\\/" if windows else "/")):
                rest = s[len(o):]
                if windows and not here:
                    return new + rest.replace("\\", "/")
                if here and not windows:
                    return new + rest.replace("/", "\\")
                return (new.replace("\\", "/") if here and "/" in o else new) + rest
        return s
    if isinstance(value, str):
        return path(value)
    if isinstance(value, list):
        return [repoint(v, old, new) for v in value]
    if isinstance(value, dict):
        return {path(k): repoint(v, old, new) for k, v in value.items()}
    return value


def _repoint_files(folder, old, new):
    changed = []
    for name in os.listdir(folder):
        if not name.endswith((".json", ".json.prev")):
            continue
        p = os.path.join(folder, name)
        try:
            with open(p, encoding="utf-8-sig") as f:
                was = json.load(f)
        except (OSError, ValueError):
            continue                                # (a damaged one is jsonstore's to deal with)
        now = repoint(was, old, new)
        if now != was:
            tmp = p + ".moving"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(now, f)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, p)
            changed.append(name)
    return changed


def _write_line(path, line):
    tmp = path + ".moving"
    # (Windows: marked as UTF-8, as Setup writes it. Setup reads an unmarked one in the PC's old code page)
    with open(tmp, "w", encoding="utf-8-sig" if os.name == "nt" else "utf-8", newline="") as f:
        f.write(line + ("\r\n" if os.name == "nt" else "\n"))
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def point_at(here, data):
    _write_line(os.path.join(here, "data-folder.txt"), data)


def _unpoint_kept(here):
    """The switch didn't stand: Roll Back's list as it was (the kept copy in the old folder was never changed)."""
    listed = os.path.join(here, "previous-files.sha256")
    if os.path.isfile(listed + ".before-move"):
        os.replace(listed + ".before-move", listed)


def _rm(p):
    try:
        os.remove(p)
    except PermissionError:                         # (marked read-only)
        os.chmod(p, 0o600)
        os.remove(p)


def point_kept(here, data, folder):
    """Roll Back puts the kept program folder back, its data-folder.txt too: that has to name the folder now in use. The
    list Roll Back checks the copy against (previous-files.sha256, beside app.py) is changed with it, and only if the
    file was still as it was kept: one that wasn't is left for Roll Back to refuse."""
    kept = os.path.join(data, "updates", "previous", "data-folder.txt")
    listed = os.path.join(here, "previous-files.sha256")
    if not os.path.isfile(kept):
        return
    was = _hash(kept)
    try:
        with open(listed, encoding="utf-8-sig") as f:
            lines = f.read().splitlines()
    except OSError:
        lines = []
    at = [i for i, x in enumerate(lines) if x[65:].lower() == "data-folder.txt"]
    if lines and (not at or lines[at[0]][:64] != was):
        return
    _write_line(kept, folder)
    if at:
        shutil.copy2(listed, listed + ".before-move")
        lines[at[0]] = _hash(kept) + " " + lines[at[0]][65:]
        tmp = listed + ".moving"
        with open(tmp, "w", encoding="utf-8", newline="") as f:
            f.write("".join(x + "\r\n" for x in lines))
        os.replace(tmp, listed)


# ---------------------------------------------------------------- the server's side: choosing and copying
def _parent(p):
    while not os.path.isdir(p):
        up = os.path.dirname(p)
        if up == p:
            return None
        p = up
    return p


def _locked_to(folder):
    """Windows: has the folder been locked to one account (Service Mode's Lock: nothing inherited)?"""
    if os.name != "nt":
        return False
    r = subprocess.run(["icacls", folder], capture_output=True, text=True, creationflags=NOWIN, timeout=30)
    first = r.stdout.splitlines()[:-1]
    return r.returncode == 0 and bool(first) and not any("(I)" in x for x in first)


def _lock_like(old, new):
    """The new folder only for whoever the old one was for, before anything goes in it."""
    if os.name != "nt":
        shutil.copystat(old, new)
        return
    if not _locked_to(old):
        return
    who = subprocess.run(["whoami", "/user", "/fo", "csv", "/nh"], capture_output=True, text=True, creationflags=NOWIN, timeout=30)
    sid = re.search(r"S-1-[\d-]+", who.stdout or "")
    if not sid:
        raise MoveError("Couldn't tell which Windows account this is, to lock the new folder to it")
    r = subprocess.run(["icacls", new, "/grant:r", "*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F", f"*{sid[0]}:(OI)(CI)F",
                        "/inheritance:r", "/Q"], capture_output=True, text=True, creationflags=NOWIN, timeout=30)
    if r.returncode:
        raise MoveError(f"The data folder is locked to your account, and the new one couldn't be: {(r.stdout + r.stderr).strip()[:200]}")


class Mover:
    """The first pass, and what the page shows. fixed: why the folder can't be changed here (Docker, --data), or None."""

    def __init__(self, here, data, fixed=None, updating=lambda: False):
        self.here, self.data, self.fixed, self.updating = here, data, fixed, updating
        self.path = os.path.join(here, STATE)
        self.lock = threading.Lock()
        self.job = None                             # {to, done, total, file, stop} while copying

    def state(self):
        return _read(self.path)

    def _refused(self, to):
        if self.fixed:
            raise MoveError(self.fixed)
        if not os.path.isfile(os.path.join(self.here, "app.py")):
            raise MoveError("StormAmp's program folder can't be found")
        if within(self.data, self.here):
            raise MoveError("The data is kept in the program folder itself, as in old versions of StormAmp. Stop StormAmp and move its data out by hand first: the guide says how.")
        if self.updating():
            raise MoveError("StormAmp is being updated: try again when that's done")
        to = str(to or "").strip().strip('"').strip()
        if not to:
            raise MoveError("Say which folder to move the data to")
        if "\0" in to or not os.path.isabs(to) or (os.name == "nt" and not re.match(r"^([A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)", to)):
            raise MoveError("Give the folder in full, like " + (r"D:\StormAmp Data" if os.name == "nt" else "/srv/stormamp"))
        to = os.path.abspath(to)
        if os.path.dirname(to) == to:
            raise MoveError("Choose a folder, not a whole drive: " + os.path.join(to, "StormAmp Data"))
        if same(to, self.data):
            raise MoveError("StormAmp's data is in that folder already")
        if within(to, self.here) or within(self.here, to):
            raise MoveError("The data folder can't be in the program folder, or hold it: updates replace what's in there")
        if within(to, self.data) or within(self.data, to):
            raise MoveError("The new folder can't be inside the one the data is in now, or hold it")
        if not _parent(to):
            raise MoveError("That drive isn't there" + (" (a drive letter for a network folder can't be seen by a Windows service)" if os.name == "nt" else ""))
        if os.path.exists(to) and not os.path.isdir(to):
            raise MoveError("That's a file, not a folder")
        if os.path.isdir(to) and os.listdir(to) and not self._ours(to):
            raise MoveError("That folder has other things in it. Choose an empty one, or type a new name and StormAmp makes it.")
        return to

    def _ours(self, to):
        """A half-made copy of this data folder, or the folder it was moved from (Move Back)."""
        m = _read(os.path.join(to, MARK))
        if m.get("from") and same(m["from"], self.data):
            return True
        s = self.state()
        return bool(s.get("stage") == "done" and same(s.get("from", ""), to) and same(s.get("to", ""), self.data))

    def look(self, to):
        """What moving there would take, or MoveError. Nothing is left made or changed."""
        to = self._refused(to)
        if os.name == "nt" and within(to, os.environ.get("SystemRoot") or r"C:\Windows"):
            raise MoveError("Not in Windows' own folder: choose another")
        probe = os.path.join(_parent(to), f".stormamp-{os.getpid()}.tmp")
        try:                                        # (where it would be made, tried now rather than when the move starts)
            with open(probe, "xb"):
                pass
            os.remove(probe)
        except OSError as e:
            raise MoveError(f"StormAmp can't write in {_parent(to)}: {e.strerror or e}") from None
        files = walk(self.data)
        need = sum(s for s, _ in files.values())
        there = sum(s for s, _ in walk(to).values()) if os.path.isdir(to) else 0
        free = shutil.disk_usage(_parent(to)).free
        if free + there < need + SPARE:
            raise MoveError(f"There isn't enough room there: it needs {_gb(need + SPARE)}, and {_gb(free + there)} is free")
        return {"to": to, "bytes": need, "files": len(files), "free": free,
                "cache": sum(s for r, (s, _) in files.items() if _cache(r))}

    def start(self, to, restart):
        """Copy, in the background, then restart() for the second pass."""
        with self.lock:
            if self.job:
                raise MoveError("The data is being copied already")
            got = self.look(to)
            to, made = got["to"], not os.path.isdir(got["to"])
            try:
                os.makedirs(to, exist_ok=True)
                _lock_like(self.data, to)
                jsonstore.save(os.path.join(to, MARK), {"from": self.data})
            except OSError as e:
                if made:
                    try:
                        os.rmdir(to)
                    except OSError:
                        pass
                raise MoveError(f"StormAmp can't write in that folder: {e.strerror or e}") from None
            jsonstore.save(self.path, {"stage": "copying", "from": self.data, "to": to, "at": time.time()})
            self.job = {"to": to, "done": 0, "total": got["bytes"], "file": "", "stop": False}
        threading.Thread(target=self._copy, args=(restart,), daemon=True, name="move-data").start()

    def _copy(self, restart):
        j = self.job
        s = {"from": self.data, "to": j["to"], "at": time.time()}
        try:
            mirror(self.data, j["to"], lambda n, f: j.update(done=n, file=f), lambda: j["stop"])
            if self.updating():
                raise MoveError("StormAmp started updating: try again when that's done")
            jsonstore.save(self.path, {**s, "stage": "switch", "tries": 0})
        except Exception as e:                      # noqa: BLE001 (whatever it is: said, and nothing has changed)
            jsonstore.save(self.path, {**s, "stage": "failed", "message": f"{_why(e)}. Nothing was changed."})
            self.job = None
            return
        restart()

    def asked(self, restart, say):
        """What Setup was told to move, begun: once, whatever comes of it."""
        p = os.path.join(self.here, ASKED)
        to = _read(p).get("to")
        for x in (p, p + ".prev"):
            if os.path.exists(x):
                _rm(x)
        if not to:
            return
        try:
            self.start(to, restart)
            say(f"Move StormAmp: moving the data folder to {to}, as Setup was asked to")
        except MoveError as e:
            jsonstore.save(self.path, {"stage": "failed", "from": self.data, "to": to, "at": time.time(), "message": f"{e}. Nothing was changed."})
            say(f"Move StormAmp: the data wasn't moved to {to}, as Setup was asked to: {e}")

    def stop(self):
        if self.job:
            self.job["stop"] = True

    def status(self):
        s, j = self.state(), self.job
        out = {"folder": self.data, "program": self.here, "fixed": self.fixed, "stage": s.get("stage"),
               "message": s.get("message"), "at": s.get("at"), "from": s.get("from"), "to": s.get("to")}
        if j:
            out["copying"] = {k: j[k] for k in ("to", "done", "total", "file")}
        old = s.get("from")
        out["old"] = old if s.get("stage") == "done" and old and same(s["to"], self.data) and os.path.isdir(old) else None
        return out

    def remove_old(self):
        """Delete what was copied from the old folder. Anything else in it is left, and named."""
        s = self.state()
        old = s.get("from")
        if self.job or s.get("stage") != "done" or not old or not same(s["to"], self.data) or not os.path.isdir(old):
            raise MoveError("There's no old data folder to remove")
        if within(self.data, old) or within(old, self.data) or within(self.here, old) or within(old, self.here):
            raise MoveError("That folder is in use")
        listed, failed = _read(os.path.join(self.here, FILES)), []
        if not listed.get("files") or not same(listed.get("folder", ""), old):
            raise MoveError("StormAmp's list of what was in the old folder is missing, so it won't delete anything. Delete the folder yourself: " + old)
        for rel in listed["files"]:
            p = os.path.join(old, rel)
            if not within(os.path.dirname(p), old):
                continue
            try:
                _rm(p)
            except FileNotFoundError:
                pass
            except OSError as e:
                failed.append(f"{rel} ({e.strerror or e})")
        for d, _dirs, _files in os.walk(old, topdown=False):
            try:
                os.rmdir(d)                         # (only if it's empty)
            except OSError:
                pass
        left = [os.path.relpath(os.path.join(d, f), old) for d, _x, fs in os.walk(old) for f in fs] if os.path.isdir(old) else []
        if not left:
            jsonstore.save(self.path, {**s, "stage": "done", "removed": time.time()})
        return {"folder": old, "left": left[:20], "leftCount": len(left), "failed": failed[:5]}


# ---------------------------------------------------------------- the program folder (Setup moves it: installer/server.iss)
MOVED = "moved-from.txt"            # Setup leaves it beside app.py: the program folder this install was in before


def old_program(here, data):
    """The program folder StormAmp was in before Setup put it here, while it's still there and safe to delete."""
    try:
        with open(os.path.join(here, MOVED), encoding="utf-8-sig") as f:
            old = f.readline().strip()
    except OSError:
        return None
    if not old or not os.path.isabs(old) or not all(os.path.isfile(os.path.join(old, x)) for x in ("app.py", "VERSION", "StormAmp.exe")):
        return None
    if within(old, here) or within(here, old) or within(old, data) or within(data, old):
        return None
    if os.path.exists(os.path.join(old, "settings.json")) or os.path.exists(os.path.join(old, ".git")):
        return None                                 # (someone's data, or their code: never)
    return old


def _service_folder():
    """The folder the StormAmp service runs from, or None."""
    if os.name != "nt":
        return None
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Services\StormAmp") as k:
            return os.path.dirname(winreg.QueryValueEx(k, "ImagePath")[0].strip().strip('"'))
    except OSError:
        return None


def remove_old_program(here, data):
    old = old_program(here, data)
    if not old:
        raise MoveError("There's no old program folder to remove")
    svc = _service_folder()
    if svc and same(svc, old):
        raise MoveError("The StormAmp service still runs from the old folder. Open StormAmp Server Service Mode in the Start menu first: it offers to bring the service here.")
    failed = []

    def again(f, p, e):
        try:
            os.chmod(p, 0o600)
            f(p)
        except OSError as x:
            failed.append(f"{os.path.relpath(p, old)} ({x.strerror or x})")
    shutil.rmtree(old, onexc=again)
    if not os.path.exists(old):
        os.remove(os.path.join(here, MOVED))
    return {"folder": old, "left": [], "leftCount": len(failed), "failed": failed[:5]}


def _gb(n):
    return f"{n / 1e9:.1f} GB" if n >= 1e9 else f"{max(1, round(n / 1e6))} MB"


def _why(e):
    return str(e).rstrip(".") if isinstance(e, MoveError) else f"{type(e).__name__}: {e}"


def _read(path):
    try:
        with open(path, encoding="utf-8-sig") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


# ---------------------------------------------------------------- as the server starts, before it opens anything
def at_start(here, data, say=print):
    """The data folder to use. Only for the server itself, run from its own data-folder.txt."""
    path = os.path.join(here, STATE)
    s = _read(path)
    stage, old, new = s.get("stage"), s.get("from"), s.get("to")
    if stage not in ("copying", "switch", "trying") or not old or not new:
        return data

    def failed(why):
        say(f"Move StormAmp: {why}")
        jsonstore.save(path, {**s, "stage": "failed", "message": why, "at": time.time()})
        return old
    if stage == "copying":
        failed("StormAmp stopped while the data was being copied. Nothing was changed; start the move again and it carries on from there.")
        return data
    if stage == "trying" and same(data, old):       # (cut off just before the switch itself: the last part, again)
        stage, s = "switch", {**s, "stage": "switch", "tries": 0}
    if stage == "trying":
        if not same(data, new):
            failed("The data folder was changed by something else")
            return data
        if s.get("tries", 0) < TRIES:
            jsonstore.save(path, {**s, "tries": s.get("tries", 0) + 1})
            return data
        point_at(here, old)
        _unpoint_kept(here)
        return failed(f"StormAmp didn't start from {new}, so it's back in {old}. The log in the new folder may say why.")
    # stage "switch": what changed since the first pass, then the switch itself. Stopped anywhere in here, it's done again
    if not same(data, old):
        failed("The data folder was changed by something else")
        return data
    if s.get("tries", 0) >= TRIES:
        return failed("The last part of the move kept being interrupted. Nothing was changed.")
    jsonstore.save(path, {**s, "tries": s.get("tries", 0) + 1})
    try:
        say(f"Move StormAmp: copying what changed since, to {new}")
        _unpoint_kept(here)                         # (a switch that was cut off part way: begin again)
        files = mirror(old, new)
        fixed = _repoint_files(new, old, new)
        point_kept(here, new, new)
        jsonstore.save(os.path.join(here, FILES), {"folder": old, "files": sorted(files)})
        try:
            os.remove(os.path.join(new, MARK))
        except FileNotFoundError:
            pass
        jsonstore.save(path, {**s, "stage": "trying", "tries": 1, "at": time.time()})
        point_at(here, new)
    except Exception as e:                          # noqa: BLE001
        try:
            point_at(here, old)
            _unpoint_kept(here)
            jsonstore.save(os.path.join(new, MARK), {"from": old})
        except OSError:
            pass
        return failed(f"{_why(e)}. StormAmp is still using {old}.")
    say(f"Move StormAmp: the data is in {new} now" + (f" (paths changed in {', '.join(fixed)})" if fixed else ""))
    return new


def settled(here, data, say=print):
    """The server has answered from this data folder: the move is done."""
    path = os.path.join(here, STATE)
    s = _read(path)
    if s.get("stage") == "trying" and same(s.get("to", ""), data):
        jsonstore.save(path, {**s, "stage": "done", "at": time.time()})
        try:
            os.remove(os.path.join(here, "previous-files.sha256.before-move"))
        except OSError:
            pass
        say(f"Move StormAmp: done, running from {data}. The old folder is still in {s['from']}")
        return True
    return False


# ---------------------------------------------------------------- Setup's side
def setup_asks(here, to):
    """Setup has put this program folder in place and nothing runs yet: check the move, and leave it for the server."""
    with open(os.path.join(here, "data-folder.txt"), encoding="utf-8-sig") as f:
        data = f.readline().strip().strip('"')
    if os.path.isfile(os.path.join(data, "asleep.json")):
        raise MoveError("This StormAmp is asleep: it was moved to another computer")
    got = Mover(here, data).look(to)
    jsonstore.save(os.path.join(here, ASKED), {"to": got["to"]})


if __name__ == "__main__":          # python moving.py --setup-move <new folder> <file for what's wrong>
    if len(sys.argv) != 4 or sys.argv[1] != "--setup-move":
        sys.exit("This is part of StormAmp's server: Settings › Move StormAmp")
    try:
        setup_asks(os.path.dirname(os.path.abspath(__file__)), sys.argv[2])
    except Exception as e:          # noqa: BLE001 (Setup shows it)
        with open(sys.argv[3], "w", encoding="utf-8-sig") as f:
            f.write(str(e) if isinstance(e, MoveError) else f"{type(e).__name__}: {e}")
        sys.exit(1)
