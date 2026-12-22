"""Songs in fragmented MP4, copied once into a plain MP4 that players can seek in.

Tidal's downloads come like this: FLAC or AAC in dozens of small moof/mdat pieces after an
empty moov, with no index (sidx/mfra) of where each second is. Browsers and Android's player
can't seek in a file like that: asked to, they start the song again. ffmpeg copies the audio as
it is (no re-encoding: the same samples, checked by their MD5) into one mdat, with the whole
sample table at the front (faststart). That takes a fraction of a second, and the copy is kept
in cache/remuxed under the file's path, size and time. The oldest copies go once there's more
than LIMIT bytes. The library's own file is never changed.

Apple's players (an iPhone's or iPad's browser) can't seek in FLAC at all, plain or not: asked
to, they say they're there but carry on playing from wherever they were. For them a FLAC is
copied as Apple Lossless (ALAC) instead, get(..., alac=True): lossless both ways, so the same
samples, in a plain MP4 they seek in. That's an encode, but a quick one (a second or two a song).
"""
import hashlib
import os
import struct
import subprocess
import contextlib
import threading
import time

LIMIT = 6_000_000_000
IN_USE = 600                   # s since it was last handed out before a copy may go to make room (_prune)
_seen = {}                     # (path, size, mtime) -> whether it's fragmented
# a lock for each file name while anyone is making or waiting for it, let go after (one per name, kept for good,
# only grew: audit 2026-11-20)
_locks = {}                    # name -> [lock, how many are using it]
_locks_lock = threading.Lock()


@contextlib.contextmanager
def _lock(name):
    with _locks_lock:
        e = _locks.setdefault(name, [threading.Lock(), 0])
        e[1] += 1
    try:
        with e[0]:
            yield
    finally:
        with _locks_lock:
            e[1] -= 1
            if not e[1]:
                _locks.pop(name, None)


def _key(path):
    try:
        st = os.stat(path)
    except OSError:
        return None
    return (path, st.st_size, st.st_mtime_ns)


def fragmented(path):
    """Whether an MP4's audio is in moof pieces (looked at once a file, by its top-level boxes:
    a moof before any mdat). A plain one, whatever order its boxes are in, isn't."""
    key = _key(path)
    if key is None:
        return False
    if key in _seen:
        return _seen[key]
    frag = False
    try:
        with open(path, "rb") as f:
            pos = 0
            for _ in range(64):
                h = f.read(8)
                if len(h) < 8:
                    break
                size, typ = struct.unpack(">I4s", h)
                if size == 1:
                    size = struct.unpack(">Q", f.read(8))[0]
                if typ == b"moof":
                    frag = True
                    break
                if typ == b"mdat" or size < 8:      # (the audio in one piece; or the box runs to the end)
                    break
                pos += size
                f.seek(pos)
    except (OSError, struct.error):
        pass
    _seen[key] = frag
    return frag


def get(folder, path, ffmpeg, alac=False):
    """The plain copy of `path` (made now if it isn't kept), or None if ffmpeg couldn't: then
    the file is sent as it is. `alac`: the audio as Apple Lossless (for a FLAC, for Apple's players)."""
    key = _key(path)
    if key is None:
        return None
    name = hashlib.sha1(f"{key[0]}|{key[1]}|{key[2]}".encode("utf-8")).hexdigest()[:24] + ("-alac" if alac else "") + ".m4a"
    out = os.path.join(folder, name)
    with _lock(name):
        if os.path.isfile(out):
            try:
                os.utime(out)                      # (recently used: kept longest)
            except OSError:
                pass
            return out
        os.makedirs(folder, exist_ok=True)
        part = out + ".part"
        try:
            r = subprocess.run([ffmpeg, "-v", "error", "-y", "-i", path, "-map", "0:a"]
                               + (["-c:a", "alac"] if alac else ["-c", "copy"])
                               + ["-movflags", "+faststart", "-f", "mp4", part],
                               capture_output=True, timeout=180,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            if r.returncode != 0 or not os.path.isfile(part) or os.path.getsize(part) < 1024:
                raise OSError(r.stderr.decode("utf-8", "replace").strip()[-200:] or "no output")
            os.replace(part, out)
        except (OSError, subprocess.SubprocessError) as e:
            print(f"remuxed: couldn't copy {os.path.basename(path)}{' as ALAC' if alac else ''}: {e}", flush=True)
            try:
                os.remove(part)
            except OSError:
                pass
            return None
    _prune(folder)
    return out


def _prune(folder):
    try:
        files = [(e.stat().st_mtime, e.stat().st_size, e.path) for e in os.scandir(folder)
                 if e.is_file() and e.name.endswith(".m4a")]
    except OSError:
        return
    total = sum(s for _, s, _ in files)
    for _, size, p in sorted(files):
        if total <= LIMIT:
            break
        # (looked at again under its own lock: one get() has just handed out - its time is set as it's returned - is
        # never taken away before it's opened, audit 2026-12-11 L17. The list above can be older than that.)
        with _lock(os.path.basename(p)):
            try:
                if time.time() - os.stat(p).st_mtime < IN_USE:
                    continue
                os.remove(p)
                total -= size
            except OSError:
                pass
