"""A song's file borrowed from Plex, for a StormAmp that can't see Plex's folders (24 Dec 2026).

In Docker, or with Plex on another machine, the music folder usually isn't there. Playing never needed it (app.py
_relay_part passes the file through), but the visualiser's sound, the Apple Lossless copy, a year video's songs and
matching a song to its video work on a file. Plex hands the original over to anyone allowed to play it, so those get
a copy from it, kept for a while. Nothing here changes a file of Plex's: what does (Atmos to stereo, downloads,
moving videos, deleting) still needs the folder itself (Settings > Folders).
"""
import hashlib
import os
import re
import threading
import time

LIMIT = 2 * 1024 ** 3           # what's kept altogether, the longest unused let go first
BIGGEST = 700 * 1024 ** 2       # one file: more than this (a long video) isn't fetched
IN_USE = 600                    # (s: one handed out this recently is never let go)
_locks, _guard = {}, threading.Lock()


def _lock(name):
    with _guard:
        return _locks.setdefault(name, threading.Lock())


def get(folder, part, opener):
    """The path of a copy of Plex's file `part` ("/library/parts/<id>/<when it changed>/file.flac"), fetched with
    `opener(part)` if it isn't kept; None if it's too big. Raises what `opener` does, or OSError if it was cut short."""
    m = re.fullmatch(r"/library/parts/\d+/(\d+)/file(\.\w{1,8})?", part or "")
    if not m:
        return None
    # (the part says when the file last changed, so a file replaced since is a new name: never the old copy)
    name = hashlib.sha1(part.encode("ascii")).hexdigest()[:24] + (m.group(2) or "")
    out = os.path.join(folder, name)
    stamp = int(m.group(1))
    with _lock(name):
        if not os.path.isfile(out):
            os.makedirs(folder, exist_ok=True)
            tmp = out + ".part"
            try:
                with opener(part) as r:
                    size = int(r.headers.get("Content-Length") or 0)
                    if size > BIGGEST:
                        return None
                    got = 0
                    with open(tmp, "wb") as f:
                        while chunk := r.read(1 << 20):
                            got += len(chunk)
                            if got > BIGGEST:
                                break
                            f.write(chunk)
                if got > BIGGEST:
                    os.remove(tmp)
                    return None
                if not got or (size and got != size):
                    raise OSError(f"Plex sent {got} of {size} bytes")
                os.replace(tmp, out)
            except BaseException:
                try:
                    os.remove(tmp)
                except OSError:
                    pass
                raise
        # (its own time stays the same, as copies made from it are named by it: remuxed.py. Last used: the access time)
        os.utime(out, (time.time(), stamp))
    _prune(folder)
    return out


def _prune(folder):
    now, files = time.time(), []
    try:
        for e in os.scandir(folder):
            if e.is_file():
                s = e.stat()
                if e.name.endswith(".part"):
                    if now - s.st_mtime > 3600:         # (left by a server stopped half way)
                        os.remove(e.path)
                    continue
                files.append((s.st_atime, s.st_size, e.path))
    except OSError:
        return
    total = sum(s for _, s, _ in files)
    for used, size, p in sorted(files):
        if total <= LIMIT:
            break
        with _lock(os.path.basename(p)):
            try:
                if now - os.stat(p).st_atime < IN_USE:
                    continue
                os.remove(p)
                total -= size
            except OSError:                             # (being read, on Windows: next time)
                pass
