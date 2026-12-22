"""converted.py / remuxed.py caches: a file get() has just handed out is never removed to make room before it's
opened, even by a prune that listed the folder before it was handed out (audit 2026-12-11 L17). Offline, in a temp
folder. Run: python tests\\check_cache_evict.py"""
import hashlib
import os
import shutil
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import converted  # noqa: E402
import remuxed  # noqa: E402

fails = 0


def check(ok, what):
    global fails
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails += 1


def make(path, age):
    with open(path, "wb") as f:
        f.write(b"x" * 60)
    t = time.time() - age
    os.utime(path, (t, t))


def racing(mod, hand_out):
    """mod's os.scandir, listing the folder first and only then letting get() hand the oldest file out: the prune
    works from stats taken before it was handed out."""
    real = os.scandir
    done = []

    def scandir(folder):
        entries = list(real(folder))
        for e in entries:
            e.stat()                       # (the stats as they are now)
        if not done:
            done.append(hand_out())
        return iter(entries)
    mod.os.scandir = scandir
    return lambda: setattr(mod.os, "scandir", real)


tmp = tempfile.mkdtemp(prefix="check-cache-evict-")
try:
    # ---- converted.py
    cf = os.path.join(tmp, "converted")
    os.makedirs(cf)
    part = "/library/parts/{}/1700000000/file.flac"
    paths = {rk: converted.path_for(cf, rk, part.format(rk)) for rk in (1, 2, 3)}
    make(paths[1], 3000)                   # (the oldest: the first to go)
    make(paths[2], 2000)
    make(paths[3], 1000)
    keep_limit = converted.LIMIT
    converted.LIMIT = 100
    got = []
    undo = racing(converted, lambda: got.append(converted.get(cf, 1, part.format(1), None, 0)))
    try:
        converted._prune(cf)
    finally:
        undo()
        converted.LIMIT = keep_limit
    check(got == [paths[1]] and os.path.isfile(paths[1]), "converted: the one just handed out is still there to open")
    check(not os.path.exists(paths[2]) or not os.path.exists(paths[3]), "converted: room is still made from the others")

    # ---- remuxed.py
    rf = os.path.join(tmp, "remuxed")
    os.makedirs(rf)
    srcs = []
    for n in (1, 2, 3):
        s = os.path.join(tmp, f"song{n}.m4a")
        with open(s, "wb") as f:
            f.write(b"song" * n)
        k = remuxed._key(s)
        name = hashlib.sha1(f"{k[0]}|{k[1]}|{k[2]}".encode("utf-8")).hexdigest()[:24] + ".m4a"
        make(os.path.join(rf, name), 3000 - 1000 * (n - 1))
        srcs.append((s, os.path.join(rf, name)))
    keep_limit = remuxed.LIMIT
    remuxed.LIMIT = 100
    got = []
    undo = racing(remuxed, lambda: got.append(remuxed.get(rf, srcs[0][0], "no-ffmpeg-needed")))
    try:
        remuxed._prune(rf)
    finally:
        undo()
        remuxed.LIMIT = keep_limit
    check(got == [srcs[0][1]] and os.path.isfile(srcs[0][1]), "remuxed: the one just handed out is still there to open")
    check(not os.path.exists(srcs[1][1]) or not os.path.exists(srcs[2][1]), "remuxed: room is still made from the others")
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print("FAILED" if fails else "all good", f"({fails} failed)" if fails else "")
sys.exit(1 if fails else 0)
