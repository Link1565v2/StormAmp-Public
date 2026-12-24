"""The owner's dashboard (static/dashboard.html, /api/dashboard): how the PC StormAmp runs on is
doing, the library in numbers, and who's been playing what (Plex's play history, everyone's:
only the owner's token sees it all). Everything here only reads.

- machine(): the PC's processor and memory in use, StormAmp's own memory, and the drives'
  space (Windows through its own calls, Linux from /proc: no extra packages); None for what can't be read.
- library_stats(tracks): counts, hours, what was added lately, the most played (the owner's
  plays, as the library index has them).
- plays(history, since, who): Plex's history from `since`, added up: plays per day, per
  person, the top artists, songs and albums, and the latest plays.
"""
import collections
import ctypes
import os
import shutil
import sys
import threading
import time
from datetime import datetime

_cpu = {"last": None}
_cpu_lock = threading.Lock()


class _FT(ctypes.Structure):
    _fields_ = [("lo", ctypes.c_uint32), ("hi", ctypes.c_uint32)]


class _MEM(ctypes.Structure):
    _fields_ = [("dwLength", ctypes.c_uint32), ("dwMemoryLoad", ctypes.c_uint32),
                ("ullTotalPhys", ctypes.c_uint64), ("ullAvailPhys", ctypes.c_uint64),
                ("ullTotalPageFile", ctypes.c_uint64), ("ullAvailPageFile", ctypes.c_uint64),
                ("ullTotalVirtual", ctypes.c_uint64), ("ullAvailVirtual", ctypes.c_uint64),
                ("ullAvailExtendedVirtual", ctypes.c_uint64)]


class _PMC(ctypes.Structure):
    _fields_ = [("cb", ctypes.c_uint32), ("PageFaultCount", ctypes.c_uint32),
                ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]


def _times():
    """(idle, busy) seconds of all the processors since Windows (or Linux) started."""
    if sys.platform.startswith("linux"):
        with open("/proc/stat", encoding="ascii") as f:
            v = [int(x) for x in f.readline().split()[1:9]]      # user nice system idle iowait irq softirq steal
        return v[3] + v[4], sum(v) - v[3] - v[4]                  # (ticks: only their shares are used)
    k32 = ctypes.windll.kernel32
    idle, kern, user = _FT(), _FT(), _FT()
    if not k32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kern), ctypes.byref(user)):
        raise OSError("GetSystemTimes")
    s = lambda f: ((f.hi << 32) | f.lo) / 1e7
    i = s(idle)
    return i, s(kern) + s(user) - i          # (kernel time includes the idle time)


def cpu_percent():
    """The processors' use since the last ask (the first time: over a fifth of a second)."""
    if sys.platform != "win32" and not sys.platform.startswith("linux"):
        return None
    try:
        with _cpu_lock:
            prev = _cpu["last"]
            if prev is None or time.time() - prev[0] > 60:
                a = _times()
                time.sleep(0.2)
                prev = (time.time(), *a)
            idle, busy = _times()
            _cpu["last"] = (time.time(), idle, busy)
            di, db = idle - prev[1], busy - prev[2]
            return round(100 * db / (di + db), 1) if di + db > 0 else None
    except (OSError, AttributeError, ValueError, IndexError):
        return None


def _read_int(path):
    try:
        with open(path, encoding="ascii") as f:
            return int(f.read().strip())
    except (OSError, ValueError):       # ("max": no limit)
        return None


def _linux_memory(proc="/proc", cgroup="/sys/fs/cgroup"):
    """memory() on Linux: the machine's, or the container's own limit when Docker gave it one (cgroup v2)."""
    try:
        with open(os.path.join(proc, "meminfo"), encoding="ascii") as f:
            m = {k: int(v.split()[0]) * 1024 for k, v in (ln.split(":", 1) for ln in f if ":" in ln)}
        out = {"total": m["MemTotal"], "used": m["MemTotal"] - m["MemAvailable"], "stormamp": None}
        with open(os.path.join(proc, "self", "status"), encoding="utf-8", errors="replace") as f:
            rss = next((ln.split()[1] for ln in f if ln.startswith("VmRSS:")), None)
        out["stormamp"] = int(rss) * 1024 if rss else None
        limit, used = _read_int(os.path.join(cgroup, "memory.max")), _read_int(os.path.join(cgroup, "memory.current"))
        if limit and used is not None and limit < out["total"]:
            try:                        # (files it could let go of any time aren't in use, as docker stats has it)
                with open(os.path.join(cgroup, "memory.stat"), encoding="ascii") as f:
                    used -= next((int(ln.split()[1]) for ln in f if ln.startswith("inactive_file ")), 0)
            except (OSError, ValueError):
                pass
            out["total"], out["used"] = limit, max(0, used)
        return out
    except (OSError, ValueError, KeyError, IndexError):
        return None


def memory():
    """{"total", "used"} bytes of the PC's memory, and "stormamp": this process's."""
    if sys.platform.startswith("linux"):
        return _linux_memory()
    if sys.platform != "win32":
        return None
    try:
        k32 = ctypes.windll.kernel32
        m = _MEM()
        m.dwLength = ctypes.sizeof(_MEM)
        if not k32.GlobalMemoryStatusEx(ctypes.byref(m)):
            return None
        out = {"total": m.ullTotalPhys, "used": m.ullTotalPhys - m.ullAvailPhys, "stormamp": None}
        pmc = _PMC()
        pmc.cb = ctypes.sizeof(_PMC)
        k32.GetCurrentProcess.restype = ctypes.c_void_p
        k32.K32GetProcessMemoryInfo.argtypes = [ctypes.c_void_p, ctypes.POINTER(_PMC), ctypes.c_uint32]
        if k32.K32GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(pmc), pmc.cb):
            out["stormamp"] = pmc.WorkingSetSize
        return out
    except (OSError, AttributeError):
        return None


def _mounts(paths):
    """drives() where there are no drive letters: each disk once, named by where it's mounted (in Docker: /data,
    /music...). A folder that isn't there is left out."""
    seen, out = {}, []
    for what, p in paths:
        try:
            if not p or not os.path.exists(p):
                continue
            d, u = os.path.realpath(p), shutil.disk_usage(p)
            dev = os.stat(d).st_dev
            while not os.path.ismount(d) and os.path.dirname(d) != d:
                d = os.path.dirname(d)
        except OSError:
            continue
        if dev in seen:
            if what not in seen[dev]["what"]:
                seen[dev]["what"].append(what)
            continue
        if len(out) < 12:
            seen[dev] = x = {"drive": d, "total": u.total, "free": u.free, "what": [what]}
            out.append(x)
    return out


def drives(paths):
    """The space on the drives these folders and files are on (each drive once, ones that
    can be reached): [{"drive", "total", "free", "what"}]."""
    if os.name != "nt":
        return _mounts(paths)
    seen, out = {}, []
    for what, p in paths:
        if not p:
            continue
        d = os.path.splitdrive(p)[0]
        if not d or d.upper() in seen:
            if d and what not in seen[d.upper()]["what"]:
                seen[d.upper()]["what"].append(what)
            continue
        try:
            u = shutil.disk_usage(d + os.sep)
        except OSError:
            continue
        seen[d.upper()] = x = {"drive": d.upper() if len(d) == 2 else d, "total": u.total, "free": u.free, "what": [what]}
        out.append(x)
        if len(out) >= 12:
            break
    return out


def machine(paths):
    return {"cpu": cpu_percent(), "memory": memory(), "drives": drives(paths)}


def library_stats(tracks, albums, now=None):
    now = now or time.time()
    day = 86400
    artists = {t.get("artistKey") for t in tracks if t.get("artistKey")}
    by_album = {}
    for t in tracks:
        k = t.get("albumKey")
        if not k:
            continue
        a = by_album.setdefault(k, {"key": k, "title": t.get("album") or "", "artist": t.get("albumArtist") or t.get("artist") or "",
                                    "added": 0, "tracks": 0, "year": t.get("year")})
        a["added"] = max(a["added"], t.get("addedAt") or 0)
        a["tracks"] += 1
    recent = sorted(by_album.values(), key=lambda a: -a["added"])[:16]
    top = sorted((t for t in tracks if t.get("plays")), key=lambda t: -(t.get("plays") or 0))[:10]
    return {
        "tracks": len(tracks), "albums": len(albums) or len(by_album), "artists": len(artists),
        "hours": round(sum(t.get("duration") or 0 for t in tracks) / 3600000),
        "added7": sum(1 for t in tracks if (t.get("addedAt") or 0) > now - 7 * day),
        "added30": sum(1 for t in tracks if (t.get("addedAt") or 0) > now - 30 * day),
        "neverPlayed": sum(1 for t in tracks if not t.get("plays")),
        "recentAlbums": recent,
        "mostPlayed": [{"ratingKey": t["ratingKey"], "title": t.get("title") or "", "artist": t.get("artist") or "",
                        "albumKey": t.get("albumKey") or "", "plays": t.get("plays")} for t in top],
    }


def plays(history, since, who, days):
    """history: Plex's plays, newest first ([{..., "accountId", "at"}]); who(accountId) ->
    (uid or None, name). Plays per day (each person's), per person, the top 10s, the latest."""
    hist = [h for h in history if h["at"] >= since]
    # (each day's middle: a daylight saving change can't skip or repeat one)
    day_keys = sorted({datetime.fromtimestamp(since + i * 86400 + 43200).strftime("%Y-%m-%d") for i in range(days)})
    per_day = collections.OrderedDict((d, collections.Counter()) for d in day_keys)
    people = {}
    artists, songs, albums = collections.Counter(), collections.Counter(), collections.Counter()
    song_info, album_info = {}, {}
    for h in hist:
        uid, name = who(h.get("accountId"))
        key = uid or "plex:" + str(h.get("accountId") or "?")
        p = people.setdefault(key, {"id": key, "name": name, "stormamp": bool(uid), "plays": 0, "last": 0,
                                    "minutes": 0, "artists": collections.Counter()})
        p["plays"] += 1
        p["last"] = max(p["last"], h["at"])
        p["minutes"] += (h.get("duration") or 0) / 60000
        if h.get("artist"):
            p["artists"][h["artist"]] += 1
            artists[h["artist"]] += 1
        d = datetime.fromtimestamp(h["at"]).strftime("%Y-%m-%d")
        if d in per_day:
            per_day[d][key] += 1
        sk = h.get("ratingKey") or (h.get("title"), h.get("artist"))
        songs[sk] += 1
        song_info.setdefault(sk, {"ratingKey": h.get("ratingKey") or "", "title": h.get("title") or "", "artist": h.get("artist") or "",
                                  "albumKey": h.get("albumKey") or ""})
        if h.get("albumKey"):
            albums[h["albumKey"]] += 1
            album_info.setdefault(h["albumKey"], {"key": h["albumKey"], "title": h.get("album") or "", "artist": h.get("albumArtist") or h.get("artist") or ""})
    names = {k: p["name"] for k, p in people.items()}
    latest = []
    for h in hist[:60]:
        uid, name = who(h.get("accountId"))
        latest.append({**{k: h.get(k) for k in ("ratingKey", "title", "artist", "album", "albumKey", "at", "device")}, "user": name})
    return {
        "days": days, "total": len(hist),
        "perDay": [{"day": d, "by": dict(c)} for d, c in per_day.items()],
        "names": names,
        "people": sorted(({**{k: v for k, v in p.items() if k != "artists"}, "minutes": round(p["minutes"]),
                           "top": [a for a, _ in p["artists"].most_common(3)]} for p in people.values()),
                         key=lambda p: -p["plays"]),
        "artists": [{"name": a, "plays": n} for a, n in artists.most_common(10)],
        "songs": [{**song_info[k], "plays": n} for k, n in songs.most_common(10)],
        "albums": [{**album_info[k], "plays": n} for k, n in albums.most_common(10)],
        "latest": latest,
    }
