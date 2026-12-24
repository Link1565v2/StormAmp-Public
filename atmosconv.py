"""Dolby Atmos songs from Tidarr, made stereo.

With Tidarr's tiddl set to allow Dolby Atmos (its config.toml, [download] atmos_filter =
"allow"), a release Tidal has only in Atmos comes down as Dolby Digital Plus (E-AC-3, about
768 kbps, a 5.1 bed with the Atmos objects folded in) in an .m4a. Chrome, Brave and most
phones can't play that, and StormAmp sends files as they are. So each one found in the music
folder is made a stereo FLAC beside it: ffmpeg decodes it and folds it down with the stream's
own downmix levels (the decoder's Lo/Ro downmix), keeping the tags and the cover. The new file
is checked (two channels, FLAC, as long as the original, its title kept); only then does the
original go to the Recycle Bin, and Plex is asked to look at the album's folder again. A network
drive has no Recycle Bin (Windows would delete the file for good), so there the original is moved
into .atmos-originals in the music folder instead, and deleted from there after KEEP_DAYS days. So is
one on a drive whose Recycle Bin is turned off or too small for it, and the log says where each went
("in the Recycle Bin" only when it was seen to go there).

What it is: a stereo mix of a lossy surround mix, fine to listen to, not as good as a real
stereo master (StormAmp prefers the stereo edition where Tidal has one). AC-4 Atmos files
can't be decoded by ffmpeg: they're left as they are and listed.

Louder (2026-12-04, the owner's setting, LOUD_MODES): Atmos music is mixed to about -18 LUFS (Dolby's rule) and
folding it to stereo loses more, so the stereo copy comes out near -26 LUFS against -7 to -9 for a stereo master.
Each album folder is measured as a whole (ffmpeg's ebur128 on the folded-down sound of every song ready in it), and
every song in it gets the same gain, so the album keeps its own quiet and loud parts. "peak": raised only as far as
its loudest peak allows (-1 dBFS), nothing else changed. "match": raised to stereo masters' level (TARGET_LUFS),
with a limiter catching the peaks that would go over -1 dBFS. The gain is kept with the folder (state "gains"), so a
song arriving later gets the same.

Found by a quick look inside each .m4a/.mp4 (the codec's four letters, "ec-3" or "ac-4",
near the start or end), then ffprobe. The first look goes through the whole music folder;
after that only artist and album folders changed since the last look.
"""
import jsonstore
import ctypes
import errno
import json
import os
import subprocess
import threading
import time

import netfs as fs      # (os's own functions, that also work in a network folder)
from mvmove import tool, NO_WINDOW

EXT = {".m4a", ".mp4"}
STEADY = 120            # s a file is left alone after it last changed (Tidarr may still be writing it)
HOLD = ".atmos-originals"   # where originals wait, on a drive with no Recycle Bin (a dot folder: Plex
KEEP_DAYS = 30              # and the look for Atmos files pass over it), and for how long
PEEK = 262144           # bytes read from each end of a file to find its codec
LOUD_MODES = ("off", "peak", "match")
TARGET_LUFS = -9.0      # about where stereo rock and pop masters sit
PEAK_DB = -1.0          # the highest any sample may go after the gain
MAX_GAIN = 24.0
# a file like these changed in the last STEADY s holds its album folder (it may be a song still arriving, L15)
ARRIVING_EXT = EXT | {".flac", ".mp3", ".ogg", ".opus", ".wav", ".aac", ".alac", ".m4b", ".part", ".tmp", ".download"}
PARTIAL = (".part", ".tmp", ".download", ".partial")


class ConvError(Exception):
    pass


def peek(path):
    """"eac3", "ac4" or None: the codec named in the file's sample description (a quick look)."""
    try:
        head, tail = fs.ends(path, PEEK, lambda head: b"moov" not in head)    # (its header's at the end: look there too)
    except fs.NetError:                         # (the other computer's gone: not "it isn't Atmos")
        raise
    except OSError:
        return None
    # (only in the sample description, stsd: size, "stsd", version and flags, how many, then
    # the first entry's size and its four letters. Anywhere else, the letters can turn up by
    # chance in the audio itself.)
    for blob in (head, tail):
        i = blob.find(b"stsd")
        while i >= 0:
            kind = blob[i + 16:i + 20]
            if kind == b"ec-3":
                return "eac3"
            if kind == b"ac-4":
                return "ac4"
            i = blob.find(b"stsd", i + 4)
    return None


def probe(path):
    """{"codec", "channels", "duration", "title", "cover"} of a file's first audio stream."""
    ff = tool("ffprobe")
    if not ff:
        raise ConvError("ffprobe (part of ffmpeg) isn't installed on this PC")
    r = subprocess.run([ff, "-v", "error", "-show_entries",
                        "stream=codec_type,codec_name,channels,duration:stream_disposition=attached_pic:format=duration:format_tags=title",
                        "-of", "json", path], capture_output=True, timeout=120, creationflags=NO_WINDOW)
    if r.returncode:
        raise ConvError(f"ffprobe couldn't read {os.path.basename(path)}: {r.stderr.decode('utf-8', 'replace').strip()[:200]}")
    d = json.loads(r.stdout or b"{}")
    st = d.get("streams") or []
    a = next((s for s in st if s.get("codec_type") == "audio"), {})
    tags = {k.lower(): v for k, v in ((d.get("format") or {}).get("tags") or {}).items()}
    return {"codec": a.get("codec_name"), "channels": int(a.get("channels") or 0),
            # (the audio's own length: a cover picture can make the file's look like a frame's)
            "duration": float(a.get("duration") or (d.get("format") or {}).get("duration") or 0), "title": tags.get("title"),
            "cover": any(s.get("codec_type") == "video" for s in st)}


BIN, GONE, SENT = "bin", "gone", "sent"     # recycle(): in the Recycle Bin / deleted for good / sent, not known which


def bin_items(path):
    """(items, bytes) in the Recycle Bin of this file's drive, or None if Windows won't say."""
    class SHQUERYRBINFO(ctypes.Structure):
        _fields_ = [("cbSize", ctypes.c_uint32), ("i64Size", ctypes.c_int64), ("i64NumItems", ctypes.c_int64)]
    try:
        info = SHQUERYRBINFO(ctypes.sizeof(SHQUERYRBINFO), 0, 0)
        drive = os.path.splitdrive(os.path.abspath(path))[0] + "\\"
        if ctypes.windll.shell32.SHQueryRecycleBinW(drive, ctypes.byref(info)) != 0:
            return None
        return info.i64NumItems, info.i64Size
    except (OSError, AttributeError, ValueError):
        return None


def bin_takes(path):
    """False when this drive's Recycle Bin is known to be turned off ("Don't move files to the Recycle Bin") or too
    small for this file, so Windows would delete it for good; True otherwise (asked of the owner's Explorer
    settings, per drive). Audit 2026-12-11 L14."""
    try:
        import winreg
        size = os.path.getsize(path)
        drive = os.path.splitdrive(os.path.abspath(path))[0] + "\\"
        buf = ctypes.create_unicode_buffer(80)
        if not ctypes.windll.kernel32.GetVolumeNameForVolumeMountPointW(drive, buf, 80):
            return True
        v = buf.value
        guid = v[v.find("{"):v.find("}") + 1]
        if not guid:
            return True
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                            r"Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume" + "\\" + guid) as k:
            def val(name):
                try:
                    return winreg.QueryValueEx(k, name)[0]
                except OSError:
                    return None
            nuke, cap = val("NukeOnDelete"), val("MaxCapacity")
    except (OSError, AttributeError, ValueError, ImportError):
        return True                              # (not known: the Recycle Bin is tried, and what happened is said)
    if nuke:
        return False
    return not (isinstance(cap, int) and cap > 0 and size > cap * 1024 * 1024)


def recycle(path):
    """Send a file to the Recycle Bin (Windows); raises ConvError if it's still there after. -> BIN when it's
    seen to have gone into the Recycle Bin, GONE when the Recycle Bin didn't take it (Windows deleted it for good:
    it does that silently when the bin is off or too small), SENT when that can't be told."""
    class SHFILEOPSTRUCTW(ctypes.Structure):
        _fields_ = [("hwnd", ctypes.c_void_p), ("wFunc", ctypes.c_uint), ("pFrom", ctypes.c_wchar_p),
                    ("pTo", ctypes.c_wchar_p), ("fFlags", ctypes.c_ushort), ("fAnyOperationsAborted", ctypes.c_int),
                    ("hNameMappings", ctypes.c_void_p), ("lpszProgressTitle", ctypes.c_wchar_p)]
    FO_DELETE, FOF_SILENT, FOF_NOCONFIRMATION, FOF_ALLOWUNDO, FOF_NOERRORUI = 3, 0x4, 0x10, 0x40, 0x400
    before = bin_items(path)
    op = SHFILEOPSTRUCTW(None, FO_DELETE, os.path.abspath(path) + "\0", None,
                         FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI, 0, None, None)
    rc = ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))
    if rc or op.fAnyOperationsAborted or os.path.exists(path):
        raise ConvError(f"couldn't send {os.path.basename(path)} to the Recycle Bin (code {rc})")
    after = bin_items(path)
    if before is None or after is None:
        return SENT
    return BIN if after[0] > before[0] and after[1] > before[1] else GONE


def has_bin(path):
    """Whether Windows keeps what's deleted from this file's drive in the Recycle Bin: a local
    hard drive does; a network drive or \\\\server path doesn't (deleting there is for good)."""
    p = os.path.abspath(path)
    drive = os.path.splitdrive(p)[0]
    if p.startswith("\\\\") or len(drive) != 2:
        return False
    return ctypes.windll.kernel32.GetDriveTypeW(drive + "\\") == 3      # (DRIVE_FIXED)


def put_aside(path, root=None):
    """The original, once its stereo copy checks out: to the Recycle Bin where its drive has one,
    else moved into <music folder>\\.atmos-originals\\<its own folders> (a rename on the same drive,
    never a copy). -> the place it was moved to, or recycle()'s BIN / GONE / SENT. Raises ConvError if
    it's still where it was (audit 2026-11-17: on a network drive it was deleted for good). A local drive whose
    Recycle Bin is turned off or too small for it is treated as one with none (audit 2026-12-11 L14: Windows deleted
    it for good, and the log said it was in the Recycle Bin)."""
    if has_bin(path) and bin_takes(path):
        return recycle(path)
    base = root or os.path.dirname(path)
    rel = os.path.relpath(path, base) if root else os.path.basename(path)
    if rel.startswith(".."):
        base, rel = os.path.dirname(path), os.path.basename(path)
    dest = os.path.join(base, HOLD, rel)
    if fs.exists(dest):
        stem, ext = os.path.splitext(dest)
        dest = f"{stem} ({time.strftime('%Y-%m-%d %H%M%S')}){ext}"
    try:
        fs.makedirs(os.path.dirname(dest))
        fs.rename(path, dest)
    except OSError as e:
        raise ConvError(f"couldn't move {os.path.basename(path)} into {HOLD} ({e})") from None
    return dest


def measure(path):
    """The folded-down stereo sound of an Atmos file: {"lufs" (integrated), "peak" (dBFS, sample peak),
    "secs"}, by ffmpeg's ebur128."""
    ff = tool("ffmpeg")
    if not ff:
        raise ConvError("ffmpeg isn't installed on this PC")
    with fs.near(path) as here:
        r = subprocess.run([ff, "-nostdin", "-hide_banner", "-nostats", "-downmix", "stereo", "-i", here, "-map", "0:a:0",
                            "-ac", "2", "-af", "ebur128=peak=sample", "-f", "null", "-"],
                           capture_output=True, timeout=1800, creationflags=NO_WINDOW)
        secs = probe(here)["duration"]
    text = r.stderr.decode("utf-8", "replace")
    summary = text[text.rfind("Summary:"):] if "Summary:" in text else ""
    import re
    i = re.search(r"\bI:\s+(-?[\d.]+|-inf)\s+LUFS", summary)
    pk = re.search(r"Peak:\s+(-?[\d.]+|-inf)\s+dBFS", summary)
    if r.returncode or not i or not pk:
        raise ConvError(f"ffmpeg couldn't measure {os.path.basename(path)}")
    lufs, peak = float(i.group(1)), float(pk.group(1))
    return {"lufs": lufs, "peak": peak, "secs": secs}


def album_gain(levels, mode):
    """One gain (dB) for an album, from its songs' measure()s: {"gain", "lufs", "peak", "limited"}."""
    import math
    secs = sum(x["secs"] for x in levels) or 1
    lufs = 10 * math.log10(sum(x["secs"] * 10 ** (x["lufs"] / 10) for x in levels if x["lufs"] > -70) / secs or 1e-12)
    peak = max(x["peak"] for x in levels)
    want = max(0.0, min(MAX_GAIN, TARGET_LUFS - lufs))
    gain = min(want, max(0.0, PEAK_DB - peak)) if mode == "peak" else want
    return {"gain": round(gain, 2), "lufs": round(lufs, 1), "peak": round(peak, 1), "limited": mode == "match" and peak + gain > PEAK_DB}


def convert(path, log=print, root=None, aside=None, gain=0.0):
    """Make one Atmos file a stereo FLAC beside it, check it, put the original aside (put_aside;
    where it went is appended to `aside`: a path, or BIN / GONE / SENT): -> the new path. `gain` (dB, album_gain's):
    raised by that, a limiter holding the peaks to PEAK_DB. In a network folder ffmpeg works on a copy here, and what it
    made is put there once it's checked (netfs.store)."""
    fs.must_change(path)
    with fs.near(path) as here:
        return _convert(path, here, root, aside, gain)


def _convert(path, here, root, aside, gain):
    if peek(here) == "ac4":                     # (ffmpeg can't decode AC-4, nor always read such a file)
        raise ConvError(f"{os.path.basename(path)} is AC-4 Atmos, which ffmpeg can't decode: left as it is")
    src = probe(here)
    if src["codec"] == "ac4":
        raise ConvError(f"{os.path.basename(path)} is AC-4 Atmos, which ffmpeg can't decode: left as it is")
    if src["codec"] != "eac3":
        raise ConvError(f"{os.path.basename(path)} isn't Dolby Digital Plus ({src['codec']})")
    if src["duration"] < 5:
        raise ConvError(f"{os.path.basename(path)} doesn't look like a whole song ({src['duration']:.1f}s)")
    dst = os.path.splitext(path)[0] + ".flac"
    if fs.exists(dst):
        raise ConvError(f"{os.path.basename(dst)} is there already: left both as they are")
    ff = tool("ffmpeg")
    if not ff:
        raise ConvError("ffmpeg isn't installed on this PC")
    away = here != path
    tmp = (os.path.join(os.path.dirname(here), "out") if away else dst) + ".part.flac"
    try:
        # (-downmix: the E-AC-3 decoder folds it to stereo itself, with the mix levels in the stream)
        lim = 10 ** (PEAK_DB / 20)
        louder = ["-af", f"volume={gain:.2f}dB,alimiter=limit={lim:.4f}:level=disabled:attack=5:release=80:latency=1"] if gain > 0 else []
        r = subprocess.run([ff, "-nostdin", "-v", "error", "-y", "-downmix", "stereo", "-i", here,
                            "-map", "0:a:0", "-map", "0:v?", "-map_metadata", "0", "-ac", "2", *louder,
                            "-c:a", "flac", "-sample_fmt", "s32", "-bits_per_raw_sample", "24",
                            "-c:v", "copy", "-disposition:v", "attached_pic", "-f", "flac", tmp],
                           capture_output=True, timeout=1800, creationflags=NO_WINDOW)
        if r.returncode:
            raise ConvError(f"ffmpeg couldn't convert {os.path.basename(path)}: {r.stderr.decode('utf-8', 'replace').strip()[-300:]}")
        got = probe(tmp)
        bad = ("not FLAC" if got["codec"] != "flac" else f"{got['channels']} channels" if got["channels"] != 2
               else f"{got['duration']:.1f}s, was {src['duration']:.1f}s" if abs(got["duration"] - src["duration"]) > 1.0
               else "its title was lost" if src["title"] and got["title"] != src["title"]
               else "its cover was lost" if src["cover"] and not got["cover"] else None)
        if bad:
            raise ConvError(f"the stereo copy of {os.path.basename(path)} didn't check out ({bad})")
        if away:
            fs.store(tmp, dst)
        else:
            os.replace(tmp, dst)
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise
    try:
        held = put_aside(path, root)
        if aside is not None:
            aside.append(held)
    except ConvError:
        try:                    # (not both: Plex would list the song twice. Only once the original's seen to be there still)
            if fs.exists(path):
                fs.remove(dst, made=True)
        except OSError:
            pass
        raise
    return dst


class Converter:
    """`locate()` -> [(Plex section key, music folder)], raising if they can't be used from here;
    `rescan(section_key, folder)`: have Plex look at a folder again; `enabled()`: the setting."""

    def __init__(self, state_path, locate, rescan, enabled, log=print, loud=lambda: "off"):
        self.path, self.locate, self.rescan, self.enabled, self.log, self.loud = state_path, locate, rescan, enabled, log, loud
        self.lock, self.run_lock = threading.Lock(), threading.Lock()
        self.busy = None
        self.state = {"scanned": 0, "done": [], "failed": {}, "gains": {}}
        self.state.update(jsonstore.load(self.path, {}) or {})
        if not self.state.get("scanned"):
            # (the first time: Atmos songs already in the library wait for the owner, Settings ›
            # Tidarr › Convert Now, since Plex takes the stereo copy as a new song: its ratings and
            # playlist places don't carry over. From now on, what comes in is made stereo.)
            self.state["scanned"] = time.time()

    def save(self):
        jsonstore.save(self.path, self.state, indent=1)

    def _files(self, root, since):
        """.m4a/.mp4 files in the music folder (since: only in artist or album folders changed since)."""
        out = []
        try:
            tops = list(fs.scandir(root))
        except fs.NetError:                     # (the other computer's gone: not an empty folder)
            raise
        except OSError:
            return out
        for e in tops:
            try:
                if e.is_file():
                    if os.path.splitext(e.name)[1].lower() in EXT:
                        out.append(e.path)
                    continue
                if not e.is_dir() or e.name.startswith(("$", ".")) or e.name == "System Volume Information":
                    continue
                if since and e.stat().st_mtime < since and not any(
                        x.is_dir() and x.stat().st_mtime >= since for x in fs.scandir(e.path)):
                    continue
            except fs.NetError:
                raise
            except OSError:
                continue
            for d, dirs, files in fs.walk(e.path):
                dirs[:] = [x for x in dirs if not x.startswith(".")]
                out += [os.path.join(d, f) for f in files if os.path.splitext(f)[1].lower() in EXT]
        return out

    @staticmethod
    def _arriving(folder, mine=()):
        """Whether a song-like file in this folder (audio, or a part-written one) changed in the last STEADY seconds."""
        now = time.time()
        try:
            for e in fs.scandir(folder):
                n = e.name.lower()
                if not (os.path.splitext(n)[1] in ARRIVING_EXT or n.endswith(PARTIAL)):
                    continue
                try:
                    if e.is_file() and now - e.stat().st_mtime < STEADY and os.path.normcase(e.path) not in mine:
                        return True
                except OSError:
                    continue
        except OSError:
            return False
        return False

    def gain_for(self, folder, ready):
        """The album gain for this folder (dB): kept from before, or measured now from `ready` (its Atmos files
        ready to convert) and kept. 0 when Louder is off, or the album can't be measured (left as it was)."""
        mode = self.loud()
        if mode not in ("peak", "match"):
            return 0.0
        with self.lock:
            g = (self.state.get("gains") or {}).get(folder)
        if g and g.get("mode") == mode:
            return g["gain"]
        try:
            levels = [measure(p) for p in ready if peek(p) == "eac3"]
        except fs.NetError:
            raise
        except (ConvError, OSError, subprocess.SubprocessError) as e:
            self.log(f"Dolby Atmos: couldn't measure {folder} ({e}): made stereo as it is")
            return 0.0
        if not levels:
            return 0.0
        g = {**album_gain(levels, mode), "mode": mode, "songs": len(levels), "at": time.time()}
        self.log(f"Dolby Atmos: {folder} measures {g['lufs']} LUFS, peaks {g['peak']} dBFS: raised {g['gain']} dB"
                 + (" (a limiter holds the peaks)" if g["limited"] else ""))
        with self.lock:
            self.state.setdefault("gains", {})[folder] = g
            gs = self.state["gains"]
            while len(gs) > 500:
                gs.pop(next(iter(gs)))
            self.save()
        return g["gain"]

    def run(self, full=False):
        """Convert what's ready: in folders changed since the last look, or (full) the whole music
        folder, songs that failed before too. -> {"done": [...], "failed": [...], "waiting": n, "looked": n, "cut": why it stopped part way
        (a network folder's computer went away), or None}"""
        with self.run_lock:
            self.purge()
            places = self.locate()
            since = 0 if full else self.state.get("scanned") or 0
            started = time.time()
            done, failed, waiting, looked, folders = [], [], 0, 0, set()
            as_atmos = set(self.state.get("asAtmos") or [])     # (put back by the owner: put_back)
            cut = None
            for key, root in places:
                try:
                    waiting, looked = self._place(key, root, since, full, as_atmos, done, failed, folders, waiting, looked)
                except fs.NetError as e:        # (nothing's marked as failed for it: the same look again next time)
                    cut = str(e)
                    self.log(f"Dolby Atmos: stopped looking in {root} ({cut})")
            with self.lock:
                # (one still being written: the same look again next time, as its folder may not change again)
                if not waiting and not cut:
                    self.state["scanned"] = started
                self.save()
            for key, folder in sorted(folders):
                try:
                    self.rescan(key, folder)
                except Exception as e:      # (Plex finds it at its next scan anyway)
                    self.log(f"Dolby Atmos: couldn't ask Plex to look at {folder} again ({e})")
            return {"done": done, "failed": failed, "waiting": waiting, "looked": looked, "cut": cut}

    def _place(self, key, root, since, full, as_atmos, done, failed, folders, waiting, looked):
        """run()'s look through one music folder. -> (waiting, looked) so far."""
        ready, settling = [], set()
        for p in self._files(root, since - 300 if since else 0):
            looked += 1
            if not peek(p):
                continue
            try:
                if time.time() - fs.getmtime(p) < STEADY:
                    waiting += 1
                    settling.add(os.path.dirname(p))
                    continue
            except fs.NetError:
                raise
            except OSError:
                continue
            if (p in self.state["failed"] or p in as_atmos) and not full:
                continue
            ready.append(p)
        # (an album still arriving waits whole: its one gain was measured from whichever songs had landed and
        # kept for the rest, so a loud song after quiet ones was pushed into the limiter, and the originals
        # are gone by then: audit 4 Dec. A song still being written may not read as Atmos yet - its sample
        # description comes last - so any song-like file in the folder changed in the last STEADY seconds
        # holds it too, the stereo copies made here aside: audit 2026-12-11 L15)
        with self.lock:
            mine = {os.path.normcase(x) for x in self.state.get("made") or []}
        for d in {os.path.dirname(p) for p in ready} - settling:
            if self._arriving(d, mine):
                settling.add(d)
        waiting += sum(1 for p in ready if os.path.dirname(p) in settling)
        ready = [p for p in ready if os.path.dirname(p) not in settling]
        by_folder = {}
        for p in ready:
            by_folder.setdefault(os.path.dirname(p), []).append(p)
        for p in ready:
            self.busy = os.path.basename(p)
            gain = self.gain_for(os.path.dirname(p), by_folder[os.path.dirname(p)])
            aside = []
            try:
                dst = convert(p, self.log, root, aside, gain)
            except fs.NetError:
                self.busy = None
                raise
            except (ConvError, OSError, subprocess.SubprocessError) as e:
                msg = str(e)
                self.log(f"Dolby Atmos: {msg}")
                with self.lock:
                    self.state["failed"][p] = msg
                    self.save()
                failed.append({"path": p, "error": msg})
                continue
            finally:
                self.busy = None
            went = aside[0] if aside else SENT
            held = went if went not in (BIN, GONE, SENT) else None
            # (said as it is: "in the Recycle Bin" only when it was seen to go there, audit 2026-12-11 L14)
            self.log(f"Dolby Atmos: made {p} stereo -> {dst} " + (
                f"(the original is kept in {held} for {KEEP_DAYS} days: this drive has no Recycle Bin, or it's "
                "turned off or too small)" if held else
                "(the original is in the Recycle Bin)" if went == BIN else
                "(the Recycle Bin didn't take the original: Windows deleted it for good)" if went == GONE else
                "(the original was sent to the Recycle Bin)"))
            rec = {"from": p, "to": dst, "at": time.time(), **({"held": held} if held else {}), **({"gain": gain} if gain else {}),
                   **({"original": "deleted"} if went == GONE else {})}
            with self.lock:
                if held:
                    self.state.setdefault("held", []).append({"path": held, "at": rec["at"]})
                # (the last 300, and any whose original is still kept: Put Back needs to know where it came from)
                keep = {h["path"] for h in self.state.get("held") or []}
                done_ = self.state["done"] + [rec]
                self.state["done"] = [d for d in done_[:-300] if d.get("held") in keep] + done_[-300:]
                # (every stereo copy made, kept far longer than the list the page shows: the "made from Atmos"
                # tag went from a song once 300 more had been converted, audit 4 Dec)
                self.state["made"] = (list(self.state.get("made") or []) + [dst])[-20000:]
                self.state["failed"].pop(p, None)
                if p in as_atmos:
                    self.state["asAtmos"] = [x for x in self.state["asAtmos"] if x != p]
                self.save()
            done.append(rec)
            folders.add((key, os.path.dirname(p)))
        return waiting, looked

    def atmos_since(self, since):
        """How many Dolby Atmos songs came into the music folder since then: still Atmos (in folders changed since),
        or made stereo here since. For the "Tidal downloads finished" note (4 Dec 2026). A quick look: only changed
        folders are walked, and only each file's sample description is read."""
        n = 0
        for key, root in self.locate():
            for p in self._files(root, since - 60):
                try:
                    if fs.getmtime(p) >= since - 60 and peek(p):
                        n += 1
                except OSError:
                    continue
        with self.lock:
            n += sum(1 for d in self.state["done"] if (d.get("at") or 0) >= since)
        return n

    def kept(self):
        """(holding the lock) The Atmos originals that can be put back: [{"path", "to", "from", "at", "until"}], newest first."""
        when = {h["path"]: h.get("at") or 0 for h in self.state.get("held") or []}
        out = [{"path": d["held"], "to": d["to"], "from": d["from"], "at": when[d["held"]],
                "until": when[d["held"]] + KEEP_DAYS * 86400} for d in self.state["done"] if d.get("held") in when]
        return out[::-1]

    def put_back(self, held):
        """One original kept in .atmos-originals goes back where it was, and the stereo copy made from it takes its
        place there (deleted KEEP_DAYS days on, as the original would have been). It's then left as Atmos, until
        Convert Now. -> the original's path."""
        if not self.run_lock.acquire(blocking=False):
            raise ConvError("Atmos songs are being looked at just now: try again in a moment")
        try:
            with self.lock:
                rec = next((d for d in self.state["done"] if d.get("held") and d["held"] == held), None)
                known = any(h["path"] == held for h in self.state.get("held") or [])
            if not rec or not known:
                raise ConvError("That original isn't kept any more")
            src, stereo = rec["from"], rec["to"]
            if not fs.isfile(held):
                raise ConvError(f"{os.path.basename(held)} isn't in {HOLD} any more")
            if fs.exists(src):
                raise ConvError(f"There's a {os.path.basename(src)} in the album already: left both as they are")
            aside = None
            try:
                if fs.isfile(stereo):               # (first, so the album never has the song twice)
                    aside = os.path.splitext(held)[0] + f" (stereo {time.strftime('%Y-%m-%d %H%M%S')})" + os.path.splitext(stereo)[1]
                    fs.rename(stereo, aside)
                fs.makedirs(os.path.dirname(src))
                fs.rename(held, src)
            except OSError as e:
                try:
                    if aside and fs.exists(aside) and not fs.exists(stereo):
                        fs.rename(aside, stereo)
                except OSError:
                    pass
                raise ConvError(f"couldn't put {os.path.basename(src)} back ({e})") from None
            with self.lock:
                self.state["held"] = [h for h in self.state["held"] if h["path"] != held] + ([{"path": aside, "at": time.time()}] if aside else [])
                self.state["done"] = [d for d in self.state["done"] if d is not rec]
                self.state["made"] = [m for m in self.state.get("made") or [] if m != stereo]
                self.state["asAtmos"] = ([x for x in self.state.get("asAtmos") or [] if x != src] + [src])[-5000:]
                self.save()
            self.log(f"Dolby Atmos: put the original {src} back" + (f" (its stereo copy is kept in {aside} for {KEEP_DAYS} days)" if aside else ""))
            try:
                key = next((k for k, root in self.locate() if os.path.normcase(src).startswith(os.path.normcase(os.path.join(root, "")))), None)
                if key is not None:
                    self.rescan(key, os.path.dirname(src))
            except Exception as e:              # (Plex finds it at its next scan anyway)
                self.log(f"Dolby Atmos: couldn't ask Plex to look at {os.path.dirname(src)} again ({e})")
            return src
        finally:
            self.run_lock.release()

    def purge(self, now=None):
        """Originals kept aside (a drive with no Recycle Bin) for KEEP_DAYS days: deleted now."""
        now = now or time.time()
        with self.lock:
            held = self.state.get("held") or []
            keep = []
            for h in held:
                if now - h.get("at", now) < KEEP_DAYS * 86400:
                    keep.append(h)
                    continue
                try:
                    fs.remove(h["path"])
                    self.log(f"Dolby Atmos: deleted the original {h['path']} ({KEEP_DAYS} days after it was made stereo)")
                except fs.NetError:         # (its computer's away, or the folder's not used any more: another time)
                    keep.append(h)
                except OSError as e:
                    if e.errno == errno.ENOENT:
                        continue
                    keep.append(h)          # (tried again next time)
                    self.log(f"Dolby Atmos: couldn't delete the original {h['path']} yet ({e})")
            if len(keep) != len(held):
                self.state["held"] = keep
                self.save()

    def status(self):
        with self.lock:
            return {"done": self.state["done"][-20:][::-1], "failed": [{"path": k, "error": v} for k, v in self.state["failed"].items()],
                    "busy": self.busy, "scanned": self.state.get("scanned") or None, "loud": self.loud(),
                    "kept": self.kept()[:300], "keepDays": KEEP_DAYS}

    def watch(self, every=600, first=90):
        """In the background: look every 10 minutes at what's changed since the last look."""
        time.sleep(first)
        while True:
            try:
                if self.enabled():
                    self.run()
            except ConvError:
                pass
            except Exception as e:
                self.log(f"Dolby Atmos: {e}")
            time.sleep(every)
