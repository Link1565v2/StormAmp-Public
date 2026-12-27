"""Music videos from Tidarr, moved to where Plex looks for them.

Tidarr can only save into the music folder (Plex's music library), so the videos it gets,
the ones asked for here and the ones that come with albums, land among the songs (as
MPEG-TS, .ts, which browsers and phones can't play). Plex finds music videos in its "Global
music videos path" instead (here M:\\Music Videos), one folder per artist, so each is moved
there: made an .mp4 on the way (ffmpeg, the same streams, nothing re-encoded), named
"Artist - Title.mp4" with a little .nfo beside it like the others there, checked (it plays
as long as the original), and only then is the original deleted. Plex is then asked to look
at the artist again.

A video asked for here is expected (its title and artist kept in mvdl.json, beside the
settings) and moved as soon as it turns up. One that came with an album is moved too unless
the artist has that song's video already: those wait in Settings › Tidarr for the owner.

Where they go is the owner's choice (Settings › Folders › Music Videos, 27 Dec 2026; place()):
  folder     Separate Folder: Plex's music videos folder, as above (the default, as it always was).
  alongside  Alongside The Music: in the music library itself, the way Plex takes a music video kept with the songs:
             beside the song's own file, named after it, "07 Thunderstruck - Thunderstruck-video.mp4" (Plex links a
             video to a song when its name starts with the song file's name, in the same folder, and ends "-video"),
             or, with no such song in the library, in the artist's folder as "Thunderstruck-video.mp4" (on the
             artist's page). No music videos folder is needed then. The .nfo goes beside it either way.
"""
import jsonstore
import glob
import json
import os
import re
import shutil
import subprocess
import threading
import time
import unicodedata
from xml.sax.saxutils import escape

import videos

VIDEO_EXT = {".ts", ".mp4", ".m4v", ".mkv", ".mov"}
VIDEO_DIRS = {"video", "videos", "musicvideos"}     # a folder of videos (by its key)
STEADY = 90             # s a file is left alone after it last changed (Tidarr may still be writing it)
EXPECT_DAYS = 7         # a video asked for that hasn't turned up by then is given up on
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
PLACES = ("folder", "alongside")
AUDIO_EXT = {".flac", ".mp3", ".m4a", ".alac", ".aac", ".ogg", ".opus", ".wav", ".wma", ".aiff", ".aif", ".dsf", ".ape", ".wv"}
# what ends the name of a music video kept with the songs, by Plex's naming (its kinds of music video)
INLINE = re.compile(r"-(video|live|lyrics|behindthescenes|interview|concert)$", re.I)


class MoveError(Exception):
    pass


def tool(name):
    """ffmpeg's or ffprobe's path: the one the installer brought (the ffmpeg folder beside app.py), else on the PATH,
    or where winget puts it."""
    own = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ffmpeg", name + (".exe" if os.name == "nt" else ""))
    if os.path.isfile(own):
        return own
    found = shutil.which(name)
    if found:
        return found
    for pat in (r"%LOCALAPPDATA%\Microsoft\WinGet\Packages\*FFmpeg*\**\bin\{}.exe",
                r"%ProgramFiles%\ffmpeg\**\bin\{}.exe", r"C:\ffmpeg\**\bin\{}.exe"):
        hits = sorted(glob.glob(os.path.expandvars(pat.format(name)), recursive=True))
        if hits:
            return hits[-1]
    return None


def probe(path):
    """{"duration" (s), "video" (codec or None), "audio", "width", "height"} of a file."""
    ff = tool("ffprobe")
    if not ff:
        raise MoveError("ffprobe (part of ffmpeg) isn't installed on this PC")
    r = subprocess.run([ff, "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height:format=duration",
                        "-of", "json", path], capture_output=True, timeout=120, creationflags=NO_WINDOW)
    if r.returncode:
        raise MoveError(f"ffprobe couldn't read {os.path.basename(path)}: {r.stderr.decode('utf-8', 'replace').strip()[:200]}")
    d = json.loads(r.stdout or b"{}")
    vs = [s for s in d.get("streams") or [] if s.get("codec_type") == "video"]
    au = [s for s in d.get("streams") or [] if s.get("codec_type") == "audio"]
    return {"duration": float((d.get("format") or {}).get("duration") or 0),
            "video": vs[0].get("codec_name") if vs else None, "audio": au[0].get("codec_name") if au else None,
            "width": vs[0].get("width") if vs else None, "height": vs[0].get("height") if vs else None}


def safe(name):
    """A name Windows takes as a file or folder name."""
    s = re.sub(r'[<>:"/\\|?*\x00-\x1f]', " ", name or "")
    s = re.sub(r"\s+", " ", s).strip()[:150].rstrip(". ")
    # (audit 18 Dec: CON, NUL, AUX, PRN, COM1-9, LPT1-9 name Windows' devices, not folders - as ytdl.safe)
    base, dot, rest = s.partition(".")
    if re.fullmatch(r"(?i)CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9]|CONIN\$|CONOUT\$", base.rstrip(" ")):
        s = base.rstrip(" ") + "_" + dot + rest
    return s or "Unknown"


def clean_title(stem):
    """A title from Tidarr's file name: "18 Welcome to the Black Parade (Explicit)"."""
    s = re.sub(r"^\d{1,3}(?:[\s.\-]+)", "", stem)
    s = re.sub(r"\s*\((?:explicit|clean)\)\s*", " ", s, flags=re.I)
    return re.sub(r"\s+", " ", s).strip() or stem


def from_path(path, root):
    """What a video's place in the music folder says it is: {"artist", "album", "year",
    "title"} (Tidarr saves "Artist/[Year] Album/NN Title.ts")."""
    rel = os.path.relpath(path, root).split(os.sep)
    if len(rel) > 2 and videos.key(rel[0]) in VIDEO_DIRS:     # ("Videos/Artist/Title.ts")
        rel = rel[1:]
    meta = {"artist": rel[0] if len(rel) > 1 else "", "album": "", "year": None,
            "title": clean_title(os.path.splitext(rel[-1])[0])}
    if len(rel) > 2:
        m = re.fullmatch(r"\[(\d{4})\]\s*(.*)", rel[1])
        if m:                                                  # (not "Artist/Videos/Title.ts")
            meta["album"], meta["year"] = re.sub(r"\s*\((?:explicit|clean)\)\s*$", "", m.group(2), flags=re.I).strip(), m.group(1)
    return meta


def ukey(s):
    """A name brought down to its letters and digits in any script: videos.key keeps only a-z and 0-9, so "Кино",
    "東京事変" and "!!!" all came out "" and matched each other (audit 2026-12-11 M4). Accents still go ("Mötley
    Crüe" is "motleycrue", as videos.key has it); letters no accent can be taken off are kept. "" for a name with no
    letters or digits at all: that never matches anything."""
    s = unicodedata.normalize("NFKD", s or "").casefold().replace("&", " and ")
    return "".join(c for c in s if c.isalnum() and not unicodedata.combining(c))


def usong_key(title):
    """videos.song_key, in any script (ukey)."""
    t = re.sub(videos.BRACKETS, " ", title or "")
    return ukey(re.sub(videos.FEAT, "", t, flags=re.I))


def display_title(stem, artist):
    """A song's title from a video's file name: "AC⧸DC - Thunderstruck (Official Video)" ->
    "Thunderstruck" (the artist's name, bracketed parts and words describing the video off)."""
    s = re.sub(r"_\d+\s*$", "", stem)
    ak = videos.key(artist)
    parts = [p for p in re.split(videos.DASHES, s) if p.strip()]
    if ak and len(parts) >= 2:
        rest = [p for p in parts if not videos.key(re.sub(videos.FEAT, "", p, flags=re.I)).startswith(ak)]
        if rest and len(rest) < len(parts):
            s = " - ".join(rest)
    s = re.sub(videos.BRACKETS, " ", s)
    s = videos.strip_noise(re.sub(r"\s+", " ", s).strip(" -"))
    return s.strip(" -") or stem


def inline_titles(stem):
    """What a music video kept with the songs is called, from its file name: "07 Thunderstruck - Thunderstruck-video"
    -> ["07 Thunderstruck - Thunderstruck", "Thunderstruck"] (whole, then after the song file's name). [] for a name
    that isn't one (no "-video" or the like at its end)."""
    m = INLINE.search(stem or "")
    if not m:
        return []
    s = stem[:m.start()].strip()
    out = [s] if s else []
    if " - " in s:
        out.append(s.split(" - ", 1)[1].strip())
    return [x for x in out if x]


def free_stem(folder, stem, taken):
    """A name not taken in the folder: "Name", "Name (2)", ...; a "-video" ending stays at the end, as Plex needs it:
    "Name (2)-video"."""
    m = INLINE.search(stem)
    base, end = (stem[:m.start()], stem[m.start():]) if m else (stem, "")
    out, n = stem, 2
    while taken(folder, out):
        out, n = f"{base} ({n}){end}", n + 1
    return out


def nfo(meta):
    """The .nfo beside each video (as the others in the music videos folder have)."""
    rows = [f"    <{k}>{escape(str(meta[k]))}</{k}>" for k in ("title", "artist", "album", "year") if meta.get(k)]
    return '\ufeff<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n<musicvideo>\n' + "\n".join(rows) + "\n</musicvideo>"


class Mover:
    """`locate()` -> (music folders, the music videos folder), raising MoveError if they
    can't be used from here; `artist_name(name)` -> the library's name for an artist (or
    the name); `refresh(artist)`: have Plex look at the artist's videos again."""

    def __init__(self, state_path, locate, artist_name, refresh, log=print, song_info=None, place=None, also_look=None):
        self.path, self.locate, self.artist_name, self.refresh, self.log = state_path, locate, artist_name, refresh, log
        # song_info(artist, title) -> the library's song a video is of: {"title", "album", "year", "file" (its path
        # from here, for Alongside The Music)} or None
        self.song_info = song_info or (lambda artist, title: None)
        # place() -> "folder" (Plex's music videos folder) or "alongside" (with the songs); locate() then gives None
        # for the music videos folder when there's none and it isn't needed
        self.place = place or (lambda: "folder")
        # also_look() -> more folders Tidarr's videos may land in (Docker: Setup's Tidarr Saves Videos In), looked
        # through as the music folders are
        self.also_look = also_look or (lambda: [])
        self.lock, self.run_lock = threading.Lock(), threading.Lock()
        self.seen = {}                  # path -> (size, mtime) at the last look
        self.busy = None                # what's being moved now
        # moving: original's path -> where its checked copy was put, until the move's last steps are done (L2)
        self.state = {"expected": {}, "moved": [], "failed": {}, "scanned": 0, "moving": {}}
        self.state.update(jsonstore.load(self.path, {}) or {})
        if not self.state.get("scanned"):
            # (the first time: what's in the music folder already waits for the owner, in
            # Settings › Tidarr; from now on, what comes in is moved)
            self.state["scanned"] = time.time()

    def save(self):
        jsonstore.save(self.path, self.state, indent=1)

    # ---- asked for here
    def expect(self, tid, meta):
        """A Tidal video queued in Tidarr: {"title", "artist", "album", "year"}."""
        with self.lock:
            self.state["expected"][str(tid)] = {**{k: meta.get(k) for k in ("title", "artist", "album", "year")},
                                                "at": time.time()}
            self.save()
        self.log(f"Music videos: expecting {meta.get('artist')} - {meta.get('title')} (Tidal video {tid}) from Tidarr")

    def expected(self):
        with self.lock:
            return dict(self.state["expected"])

    # ---- finding them
    def alongside(self):
        return self.place() == "alongside"

    def _placed(self):
        """The videos this app has put in place (normcase'd paths)."""
        with self.lock:
            return {os.path.normcase(m.get("to") or "") for m in self.state["moved"]} - {""}

    def _incoming(self, path, placed, inline):
        """A video file in the music folders that's still to be moved: not one this app put there (Alongside The
        Music), nor one being written by it (".part"), nor, with the setting on, one already named as Plex takes a
        video kept with the songs ("-video")."""
        name = os.path.basename(path)
        if os.path.normcase(path) in placed:
            return False
        return not (inline and (re.search(r"(?i)\.part(\.|$)", name) or INLINE.search(os.path.splitext(name)[0])))

    def artist_dirs(self, roots, artist):
        """The artist's folders in the music folders (however each is written)."""
        name = self.artist_name(artist) or artist
        want = {ukey(name), ukey(artist)} - {""}
        out = []
        for root in roots:
            try:
                out += [e.path for e in os.scandir(root) if want and e.is_dir() and ukey(e.name) in want]
            except OSError:
                pass
        return out

    def target(self, meta, src=None, where=None):
        """Where a video of meta's song goes, by the setting: (folder, file name without its extension, still to be
        made free: free_stem). src: the file it's from (Tidarr's, in the album's folder beside its song). where: the
        locate() already done."""
        roots, vroot = where or self.locate()
        name = self.artist_name(meta["artist"]) or meta["artist"] or "Unknown"
        if not self.alongside():
            return self.dest_dir(vroot, name), safe(f"{name} - {meta['title']}")
        title = safe(meta["title"])
        if src:                         # (Tidarr's "NN Title.ts" beside its "NN Title.flac": that's the song)
            d, stem = os.path.dirname(src), os.path.splitext(os.path.basename(src))[0]
            if any(os.path.isfile(os.path.join(d, stem + x)) for x in AUDIO_EXT) and self._in(d, roots):
                return d, f"{stem} - {title}-video"
        info = {}
        try:
            info = self.song_info(name, meta["title"]) or {}
        except Exception:               # noqa: BLE001 (no song known: the artist's folder)
            pass
        f = info.get("file")
        if f and os.path.isfile(f) and self._in(os.path.dirname(f), roots):
            return os.path.dirname(f), f"{os.path.splitext(os.path.basename(f))[0]} - {title}-video"
        dirs = self.artist_dirs(roots, name)
        return (dirs[0] if dirs else os.path.join(roots[0], safe(name))), f"{title}-video"

    @staticmethod
    def _in(d, roots):
        d = os.path.normcase(os.path.abspath(d))
        return any(d == r or d.startswith(r.rstrip(os.sep) + os.sep) for r in (os.path.normcase(os.path.abspath(x)) for x in roots))

    def videos_of(self, artist, where=None):
        """The artist's music videos where the setting keeps them: [(path, [what its name may say the song is])]."""
        roots, vroot = where or self.locate()
        out = []
        if not self.alongside():
            folder = self.dest_dir(vroot, self.artist_name(artist) or artist)
            try:
                for e in os.scandir(folder):
                    stem, ext = os.path.splitext(e.name)
                    if ext.lower() in VIDEO_EXT | {".webm", ".avi"} and e.is_file():
                        out.append((e.path, [stem]))
            except OSError:
                pass
            return out
        for top in self.artist_dirs(roots, artist):
            for d, dirs, files in os.walk(top):
                dirs[:] = [x for x in dirs if not x.startswith(".")]
                for f in files:
                    stem, ext = os.path.splitext(f)
                    if ext.lower() in VIDEO_EXT | {".webm", ".avi"}:
                        names = inline_titles(stem)
                        if names:
                            out.append((os.path.join(d, f), names))
        return out

    def existing(self, artist, title, same=None, have=None):
        """The artist's video of this song where the setting keeps them: its path, or None. same(name, title,
        artist): whether a file's name is of the song (by default, as has_song matches). have: videos_of already
        gathered."""
        k = videos.song_key(title)
        same = same or (lambda n, t, a: k in videos.video_keys(n, a))
        for path, names in (self.videos_of(artist) if have is None else have):
            if any(same(n, title, artist) for n in names):
                return path
        return None

    def _files(self, roots, since=None):
        """Video files in the music folders still to be moved (only in artist folders changed since `since`)."""
        out = []
        placed, inline = self._placed(), self.alongside()
        out_ok = lambda p: self._incoming(p, placed, inline)     # noqa: E731
        for root in roots:
            try:
                tops = list(os.scandir(root))
            except OSError:
                continue
            for e in tops:
                try:
                    if e.is_file():
                        if os.path.splitext(e.name)[1].lower() in VIDEO_EXT and out_ok(e.path):
                            out.append((root, e.path))
                        continue
                    if not e.is_dir() or e.name.startswith(("$", ".")) or e.name == "System Volume Information":
                        continue
                    if since and e.stat().st_mtime < since and not self._changed_inside(e.path, since):
                        continue
                except OSError:
                    continue
                for d, dirs, files in os.walk(e.path):
                    dirs[:] = [x for x in dirs if not x.startswith(".")]
                    out += [(root, os.path.join(d, f)) for f in files
                            if os.path.splitext(f)[1].lower() in VIDEO_EXT and out_ok(os.path.join(d, f))]
        return out

    @staticmethod
    def _changed_inside(path, since):
        """An album folder in the artist's folder changed (a new song in an album already there
        doesn't change the artist's folder)."""
        try:
            return any(x.is_dir() and x.stat().st_mtime >= since for x in os.scandir(path))
        except OSError:
            return False

    def _meta(self, path, root, expected):
        """What a found video is: an expected one (by its title and artist), else what its place says."""
        meta = from_path(path, root)
        k = usong_key(meta["title"])
        if not k:                       # (a title with no letters or digits is never taken for an expected one, M4)
            return meta
        # the folders it's in: one of them should be the artist's (or it's loose in the music folder)
        where = [ukey(x) for x in os.path.relpath(path, root).split(os.sep)[:-1]]
        for tid, e in expected.items():
            ak = ukey(e.get("artist"))
            if usong_key(e.get("title")) == k and (
                    not ak or not where or any(w.startswith(ak) or (len(w) > 3 and ak.startswith(w)) for w in where if w)):
                return {**meta, **{k2: v for k2, v in e.items() if v and k2 != "at"}, "tidal": tid}
        return meta

    def dest_dir(self, vroot, artist):
        """The artist's folder in the music videos folder: the one there already (however it's
        written), else a new one with the library's name for them."""
        name = self.artist_name(artist) or artist
        # (in any script, and never by an empty key: "Кино" was filed in "東京事変", audit 2026-12-11 M4)
        want = {ukey(name), ukey(artist)} - {""}
        try:
            for e in os.scandir(vroot):
                if want and e.is_dir() and ukey(e.name) in want:
                    return e.path
        except OSError:
            pass
        return os.path.join(vroot, safe(name))

    @staticmethod
    def has_song(folder, artist, title):
        """The artist's video of this song already there (a file name), or None."""
        k = videos.song_key(title)
        try:
            for e in os.scandir(folder):
                stem, ext = os.path.splitext(e.name)
                if ext.lower() in VIDEO_EXT and k in videos.video_keys(stem, artist):
                    return e.name
        except OSError:
            pass
        return None

    def found(self, full=False):
        """Videos in the music folders now: [{"path", "size", "meta", "folder", "stem", "have", "steady"}]."""
        roots, vroot = self.locate()
        where = (roots, vroot)
        expected = self.expected()
        since = None if full else min([self.state.get("scanned") or time.time()] + [e.get("at", 0) for e in expected.values()]) - 600
        now, out = time.time(), []
        have = {}                       # artist -> videos_of (once each, not once a video)
        for root, path in self._files(self._look_in(roots), since):
            try:
                st = os.stat(path)
            except OSError:
                continue
            prev = self.seen.get(path)
            self.seen[path] = (st.st_size, st.st_mtime)
            meta = self._meta(path, root, expected)
            artist = meta["artist"] or "Unknown"
            folder, stem = self.target({**meta, "artist": artist}, path, where)
            if artist not in have:
                have[artist] = self.videos_of(artist, where)
            there = self.existing(artist, meta["title"], have=have[artist])
            out.append({"path": path, "size": st.st_size, "meta": meta, "folder": folder, "stem": stem,
                        "have": os.path.basename(there) if there else None,
                        "steady": now - st.st_mtime >= STEADY and (prev == (st.st_size, st.st_mtime) or now - st.st_mtime > 600),
                        # (not written to for STEADY: what a hand-picked move needs, audit 2026-12-11 L1)
                        "settled": now - st.st_mtime >= STEADY,
                        "failed": self.state["failed"].get(path)})
        return out

    def _look_in(self, roots):
        """The music folders, and any more Tidarr's videos may land in (also_look), each once."""
        out, seen = [], set()
        try:
            more = list(self.also_look() or [])
        except Exception:               # noqa: BLE001
            more = []
        for r in list(roots) + more:
            k = os.path.normcase(os.path.abspath(r))
            if r and k not in seen and os.path.isdir(r):
                seen.add(k)
                out.append(r)
        return out

    # ---- moving them
    def move_one(self, path, meta, folder, stem=None):
        """Move one video into `folder` as "Artist - Title.mp4" (or `stem`: target's name for it) (+ .nfo): -> the
        new file."""
        ext = os.path.splitext(path)[1].lower()
        st0 = os.stat(path)
        src = probe(path)
        if not src["video"] or src["duration"] < 5:
            raise MoveError(f"{os.path.basename(path)} doesn't look like a whole video")
        # Moved before, and stopped before its last steps (the .nfo, the original deleted)? Those are done now, not a
        # second copy made as "(2)" (audit 2026-12-11 L2). Known by the note kept just before the copy was put in place.
        with self.lock:
            was = (self.state.get("moving") or {}).get(path)
        # (the note says too how big the original was and when it was written, so a different video saved later at
        # the same path is never taken for it: review 2026-12-11. An older note, the copy's path alone, still counts)
        if isinstance(was, list):
            was, size0, mt0 = (was + [None, None, None])[:3]
            try:
                o = os.stat(path)
                if (size0, mt0) != (o.st_size, int(o.st_mtime)):
                    was = None
            except OSError:
                was = None
        if was and os.path.isfile(was) and self._same(was, path, src, ext):
            self.log(f"Music videos: {os.path.basename(path)} was moved before its last steps were done: finishing them")
            return self._finish(path, was, meta, st0)
        out_ext = ".mp4" if ext in (".ts", ".mp4", ".m4v") else ext
        name = stem or safe(f"{self.artist_name(meta['artist']) or meta['artist']} - {meta['title']}")
        os.makedirs(folder, exist_ok=True)
        # (a name taken by another video of the same name in any format, or by its .nfo, is taken: the .nfo of an .mkv
        # there was written over by a forced move to .mp4, L2. "Name (2)-video" with the setting on: free_stem)
        dst = os.path.join(folder, free_stem(folder, name, self._taken) + out_ext)
        tmp = dst + ".part" + out_ext
        try:
            if ext == ".ts":
                ff = tool("ffmpeg")
                if not ff:
                    raise MoveError("ffmpeg isn't installed on this PC (it makes Tidal's .ts videos .mp4)")
                r = subprocess.run([ff, "-nostdin", "-v", "error", "-y", "-i", path, "-map", "0:v:0", "-map", "0:a?",
                                    "-dn", "-sn", "-c", "copy", "-movflags", "+faststart", "-f", "mp4", tmp],
                                   capture_output=True, timeout=1800, creationflags=NO_WINDOW)
                if r.returncode:
                    raise MoveError(f"ffmpeg couldn't make an .mp4 of {os.path.basename(path)}: "
                                    f"{r.stderr.decode('utf-8', 'replace').strip()[-300:]}")
            else:
                shutil.copyfile(path, tmp)
                if os.path.getsize(tmp) != os.path.getsize(path):
                    raise MoveError(f"The copy of {os.path.basename(path)} came out a different size")
            got = probe(tmp)
            if not got["video"] or abs(got["duration"] - src["duration"]) > 1.5 or (src["audio"] and not got["audio"]):
                raise MoveError(f"The new copy of {os.path.basename(path)} didn't check out "
                                f"({got['duration']:.1f}s, was {src['duration']:.1f}s)")
            with self.lock:                 # (noted first: a stop after this finishes the move, not repeats it)
                o = os.stat(path)
                self.state.setdefault("moving", {})[path] = [dst, o.st_size, int(o.st_mtime)]
                self.save()
            os.replace(tmp, dst)
        except BaseException:
            try:
                os.remove(tmp)
            except OSError:
                pass
            if not os.path.exists(tmp) and not os.path.exists(dst):
                try:
                    self._let_go(path)
                except Exception:       # noqa: BLE001 (the first failure is the one said)
                    pass
            raise
        return self._finish(path, dst, meta, st0)

    def _finish(self, path, dst, meta, st0):
        """The last steps of a move, each one safe to do again: the original checked unchanged since the copy began
        (still being written: the copy goes, the original stays), the .nfo, the original deleted, the note let go."""
        try:
            st1 = os.stat(path)
        except FileNotFoundError:
            st1 = None
        if st1 is not None and (st1.st_size, st1.st_mtime) != (st0.st_size, st0.st_mtime):
            try:
                os.remove(dst)
            except OSError:
                pass
            self._let_go(path)
            raise MoveError(f"{os.path.basename(path)} changed while it was being moved (still being written?): "
                            "it was left where it is")
        self.write_nfo(dst, meta)
        try:
            os.remove(path)
        except FileNotFoundError:
            pass
        self._let_go(path)
        return dst

    def _let_go(self, path):
        with self.lock:
            if (self.state.get("moving") or {}).pop(path, None) is not None:
                self.save()

    @staticmethod
    def _taken(folder, stem):
        try:
            names = {e.name.casefold() for e in os.scandir(folder)}
        except OSError:
            return False
        return any((stem + x).casefold() in names for x in VIDEO_EXT | {".webm", ".avi", ".nfo"})

    @staticmethod
    def _same(dst, path, src, ext):
        """dst is the finished copy of path (its note said so): plays as long, and the same size when it was copied
        as it is."""
        try:
            if ext != ".ts" and os.path.getsize(dst) != os.path.getsize(path):
                return False
            got = probe(dst)
        except (OSError, MoveError, subprocess.SubprocessError, ValueError):
            return False
        return bool(got["video"]) and abs(got["duration"] - src["duration"]) <= 1.5

    def write_nfo(self, video, meta):
        """The .nfo beside a video: its title and artist, and the album and year of the
        library's song it's of (the first release of it), as the others there have."""
        artist = self.artist_name(meta["artist"]) or meta["artist"]
        info = self.song_info(artist, meta["title"]) or {}
        full = {"title": meta["title"], "artist": artist, "album": meta.get("album") or info.get("album"),
                "year": meta.get("year") or info.get("year")}
        with open(os.path.splitext(video)[0] + ".nfo", "w", encoding="utf-8") as f:
            f.write(nfo(full))
        return full

    def nfo_wanted(self):
        """Videos in the music videos folder with no .nfo (and ones this app wrote without an
        album): [{"path", "artist", "title", "redo"}]."""
        _, vroot = self.locate()
        with self.lock:
            mine = {os.path.normcase(m["to"]) for m in self.state["moved"]}
            placed = [(m["to"], m.get("artist") or "") for m in self.state["moved"] if m.get("to")]
        out = []
        if self.alongside() or not vroot:
            # (kept with the songs: only the ones this app put there, not a walk through the whole library)
            seen = set()
            for path, artist in placed:
                k = os.path.normcase(path)
                if k in seen or not os.path.isfile(path):
                    continue
                seen.add(k)
                stem = os.path.splitext(path)[0]
                redo = False
                if os.path.isfile(stem + ".nfo"):
                    try:
                        with open(stem + ".nfo", encoding="utf-8-sig") as x:
                            if "<album>" in x.read():
                                continue
                    except OSError:
                        continue
                    redo = True
                names = inline_titles(os.path.basename(stem))
                title = names[-1] if names else display_title(os.path.basename(stem), artist)
                out.append({"path": path, "artist": artist, "title": title, "redo": redo})
            return out
        for d, dirs, files in os.walk(vroot):
            if os.path.normcase(d) == os.path.normcase(vroot):
                continue                            # (an artist's folder each)
            artist = os.path.relpath(d, vroot).split(os.sep)[0]
            names = set(files)
            for f in files:
                stem, ext = os.path.splitext(f)
                if ext.lower() not in VIDEO_EXT | {".webm", ".avi"}:
                    continue
                path = os.path.join(d, f)
                redo = False
                if stem + ".nfo" in names:
                    if os.path.normcase(path) not in mine:
                        continue
                    try:
                        with open(os.path.join(d, stem + ".nfo"), encoding="utf-8-sig") as x:
                            if "<album>" in x.read():
                                continue
                    except OSError:
                        continue
                    redo = True
                out.append({"path": path, "artist": artist, "title": display_title(stem, artist), "redo": redo})
        return out

    def write_nfos(self, paths=None):
        """Write the wanted .nfo files (or just these): -> {"written": [...], "failed": [...]}"""
        want = self.nfo_wanted()
        if paths is not None:
            keep = {os.path.normcase(p) for p in paths}
            want = [x for x in want if os.path.normcase(x["path"]) in keep]
        written, failed = [], []
        for x in want:
            try:
                info = self.song_info(self.artist_name(x["artist"]) or x["artist"], x["title"]) or {}
                full = self.write_nfo(x["path"], {"title": info.get("title") or x["title"], "artist": x["artist"]})
                written.append({"path": x["path"], **full})
            except OSError as e:
                failed.append({"path": x["path"], "error": str(e)})
        if written:
            self.log(f"Music videos: wrote {len(written)} .nfo file(s)")
        return {"written": written, "failed": failed}

    def _tidy_dirs(self, path, roots):
        """Folders the video leaves empty go too (not the music folder itself)."""
        d = os.path.dirname(path)
        stop = {os.path.normcase(os.path.abspath(r)) for r in roots}
        while os.path.normcase(os.path.abspath(d)) not in stop:
            try:
                os.rmdir(d)                     # (only if it's empty)
            except OSError:
                return
            d = os.path.dirname(d)

    def run(self, full=False, paths=None):
        """Move what's ready: every expected video, and album ones the artist hasn't got (or,
        given `paths`, just those, whether or not). -> {"moved": [...], "failed": [...], "left": n}"""
        with self.run_lock:
            roots = self._look_in(self.locate()[0])
            items = self.found(full or bool(paths))
            if paths is not None:
                want = set(paths)
                items = [x for x in items if x["path"] in want]
            moved, failed, left, artists = [], [], 0, set()
            for x in items:
                auto = x["meta"].get("tidal") or not x["have"]
                if paths is None and (not auto or not x["steady"] or x["failed"]):
                    left += 1
                    continue
                if paths is not None and not x.get("settled", x["steady"]):
                    # (hand-picked: still never one being written, audit 2026-12-11 L1. Said, not kept as failed)
                    failed.append({"path": x["path"], "error": f"It's still being written (it changed in the last "
                                   f"{STEADY} seconds): try again in a little while"})
                    continue
                self.busy = os.path.basename(x["path"])
                try:
                    dst = self.move_one(x["path"], x["meta"], x["folder"], x.get("stem"))
                except (MoveError, OSError, subprocess.SubprocessError) as e:
                    msg = str(e)
                    self.log(f"Music videos: {msg}")
                    with self.lock:
                        self.state["failed"][x["path"]] = msg
                        self.save()
                    failed.append({"path": x["path"], "error": msg})
                    continue
                finally:
                    self.busy = None
                self._tidy_dirs(x["path"], roots)
                artists.add(x["meta"]["artist"])
                rec = {"from": x["path"], "to": dst, "title": x["meta"]["title"], "artist": x["meta"]["artist"], "at": time.time()}
                self.log(f"Music videos: moved {x['path']} -> {dst}")
                with self.lock:
                    self.state["moved"] = (self.state["moved"] + [rec])[-300:]
                    self.state["failed"].pop(x["path"], None)
                    if x["meta"].get("tidal"):
                        self.state["expected"].pop(x["meta"]["tidal"], None)
                    self.save()
                moved.append(rec)
            with self.lock:
                cutoff = time.time() - EXPECT_DAYS * 86400
                self.state["expected"] = {k: v for k, v in self.state["expected"].items() if v.get("at", 0) > cutoff}
                self.state["scanned"] = time.time()
                self.save()
            for a in artists:
                try:
                    self.refresh(a)
                except Exception as e:      # (Plex will find them at its next scan anyway)
                    self.log(f"Music videos: couldn't ask Plex to look at {a} again ({e})")
            return {"moved": moved, "failed": failed, "left": left}

    # ---- videos Plex hasn't taken in
    def catch_up(self, plex_files):
        """Videos in the music videos folder that Plex hasn't taken in (or still lists, gone): put there some other way
        than by this app (by hand, say), so nothing asked Plex to look. Plex only looks at an
        artist's videos when it refreshes the artist, so it's asked to, for each artist with
        one it hasn't got: once for each new state of their folder (a file Plex won't take
        isn't asked about over and over). `plex_files(folder name)` -> the files Plex has for
        that artist, or None (no such artist in the library: looked at again next time, in
        case they're added). -> [the artists' folders Plex was asked about]"""
        _, vroot = self.locate()
        if self.alongside() or not vroot:
            return []                   # (kept with the songs: Plex is asked to look at the artist as each is put in place)
        with self.lock:
            done = dict(self.state.get("plexSeen") or {})
        seen, asked = {}, []
        try:
            tops = sorted((e for e in os.scandir(vroot) if e.is_dir() and not e.name.startswith((".", "$"))), key=lambda e: e.name)
        except OSError:
            return asked
        for e in tops:
            try:
                vids = sorted((f.name, int(f.stat().st_mtime)) for f in os.scandir(e.path)
                              if f.is_file() and os.path.splitext(f.name)[1].lower() in VIDEO_EXT | {".webm", ".avi"})
            except OSError:
                continue
            if not vids:
                continue
            sig = "|".join(f"{n}:{t}" for n, t in vids)
            if done.get(e.name) == sig:
                seen[e.name] = sig
                continue
            have = plex_files(e.name)
            if have is None:
                continue
            listed = [p for p in have if p]
            have = {os.path.normcase(p) for p in listed}
            missing = [n for n, _ in vids if os.path.normcase(os.path.join(e.path, n)) not in have]
            # and ones Plex still lists from this folder that are gone (deleted, renamed)
            here = os.path.normcase(e.path)
            gone = [os.path.basename(p) for p in listed if os.path.dirname(os.path.normcase(p)) == here and not os.path.exists(p)]
            seen[e.name] = sig
            if not missing and not gone:
                continue
            try:
                self.refresh(e.name)
            except Exception as x:          # (asked again next time)
                seen.pop(e.name)
                self.log(f"Music videos: couldn't ask Plex to look at {e.name} again ({x})")
                continue
            asked.append(e.name)
            what = ([f"hadn't taken in {', '.join(missing)}"] if missing else []) + ([f"still listed {', '.join(gone)} (gone)"] if gone else [])
            self.log(f"Music videos: Plex {' and '.join(what)} ({e.name}): asked it to look again")
        with self.lock:
            self.state["plexSeen"] = seen
            self.save()
        return asked

    def status(self):
        with self.lock:
            return {"expected": len(self.state["expected"]), "moved": self.state["moved"][-20:][::-1],
                    "failed": len(self.state["failed"]), "busy": self.busy}

    def watch(self, enabled, every=60):
        """In the background: look now and then (each minute while videos are expected,
        else each 10 minutes) and move what's ready."""
        last = 0
        while True:
            time.sleep(every)
            try:
                if not enabled():
                    continue
                if self.expected() or time.time() - last >= 600:
                    last = time.time()
                    self.run()
            except MoveError:
                pass                            # (said in Settings › Tidarr when asked)
            except Exception as e:
                self.log(f"Music videos: {e}")
