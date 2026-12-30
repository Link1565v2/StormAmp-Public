"""Downloading YouTube Music songs with yt-dlp, audio only (2026-11-28), into the music folder the
way Tidarr's downloads land (Artist\\[Year] Album\\01. Title.ext), for Plex to add.

It runs on the StormAmp PC. yt-dlp and Deno (the JavaScript runtime yt-dlp now needs to get past
YouTube's checks) are kept in the data folder's tools\\ - fetched from their own GitHub releases,
each checked against the SHA-256 the release lists - not installed into Windows or StormAmp's
Python, so a StormAmp update never loses them and nothing else on the PC changes. yt-dlp breaks
whenever YouTube changes, so it's updated (yt-dlp -U, on the owner's channel) before a batch when
it hasn't been for UPDATE_EVERY.

No sign-in of the owner's own is ever given to yt-dlp, so that Google account isn't put at risk (yt-dlp's own
warning: an account used with it can be banned). The owner can add a spare account just for downloads (Login,
30 Dec 2026): it's used only when YouTube refuses to answer without one. With none, age-restricted songs fail,
saying so.

What's saved: the best audio YouTube has, as it is (Opus, or AAC in .m4a: "original", the default)
or made into FLAC ("flac": no better, just the library's format); tagged from YouTube Music's
details (ytmfind.Finder.details: title, artists, album, album artist, year, number) with its square
album cover, which also goes in the folder as cover.jpg if there's none. A song whose file is there
already is left alone.

Downloading this way is against YouTube's terms of service: the owner was told, and chose to.
"""
import base64
import collections
import contextlib
import hashlib
import os
import platform
import signal
import re
import shutil
import struct
import subprocess
import tempfile
import threading
import time
import urllib.request
import zipfile

import jsonstore

WINDOWS = os.name == "nt"
NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)
VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
FORMATS = ("original", "flac")
CHANNELS = ("nightly", "stable")
UPDATE_EVERY = 6 * 3600           # s between yt-dlp's own update checks (before a batch)
RUN_LIMIT = 15 * 60               # s one download may take
KEEP_STATES = 2000
# (audit 18 Dec) The most downloads one person may have waiting at once, songs and videos each (a request past it is
# refused, saying so): nothing stopped someone queueing artist after artist. Generous: Download All Videos takes 500.
WAITING_MAX = 1000
BUSY = ("queued", "downloading", "tagging")
STATES = ("queued", "downloading", "tagging", "finished", "failed")

YTDLP_REL = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/"
YTDLP_ASSET = "yt-dlp.exe" if WINDOWS else "yt-dlp_linux"
DENO_REL = "https://github.com/denoland/deno/releases/latest/download/"
DENO_ASSET = "deno-x86_64-pc-windows-msvc.zip" if WINDOWS else "deno-x86_64-unknown-linux-gnu.zip"
DENO_EXE = "deno.exe" if WINDOWS else "deno"
if not WINDOWS and platform.machine().lower() in ("aarch64", "arm64"):     # (a Raspberry Pi, many a NAS)
    YTDLP_ASSET, DENO_ASSET = "yt-dlp_linux_aarch64", "deno-aarch64-unknown-linux-gnu.zip"


class DownloadError(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def _winkey(s):
    """A name as Windows compares names: each letter in capitals, one for one (so ß stays ß)."""
    return "".join(c.upper() if len(c.upper()) == 1 else c for c in s)


_RESERVED = re.compile(r"(?i)CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9\u00b9\u00b2\u00b3]")


def safe(name, limit=120, reserved=True):
    """A name as a Windows file or folder name: no \\ / : * ? " < > |, no dots or spaces at the end.
    `reserved` False: the name goes after a "[year] " or "NN. " in front, so it can't be a device's name by itself."""
    s = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", str(name or "")).strip()
    s = re.sub(r"\s+", " ", s)[:limit].rstrip(" .")
    # (audit 18 Dec: an artist, album or song called CON, NUL, AUX, PRN, COM1-9 or LPT1-9 - with or without an
    # extension, in any letter case - names one of Windows' devices, not a file: the save just failed. "_" after it)
    base, dot, rest = s.partition(".")
    if reserved and _RESERVED.fullmatch(base.rstrip(" ")):
        s = base.rstrip(" ") + "_" + dot + rest
    return s or "_"


def place(root, t, ext):
    """Where a song goes: root\\Album Artist\\[Year] Album\\NN. Title.ext (Tidarr's way). A song with no
    album is its own single, as Tidarr has them."""
    who = t.get("albumArtist") or (t.get("artists") or [None])[0] or t.get("artist") or "Unknown Artist"
    album = t.get("album") or t.get("title") or "Unknown Album"
    year = year_of(t.get("year"))
    folder = (f"[{year}] " if year else "") + safe(album, reserved=not year)
    num = t.get("number")
    numbered = isinstance(num, int) and num > 0
    # (reserved: only a name with nothing in front of it - "05. PRN" is an ordinary name, and "05. PRN_" would miss
    # the file that's there already and make a second one)
    stem = (f"{int(num):02d}. " if numbered else "") + safe(t.get("title") or t["id"], reserved=not numbered and not t.get("prefixed"))
    dest = os.path.join(root, safe(who), folder, stem + "." + ext)
    # (never outside the music folder, whatever the details say: audit 2026-11-29, a "year" with ..\ in it. By the
    # names alone: a music folder that's a bare share, or an artist's folder that's a link to another drive, is
    # still the music folder)
    base = os.path.normcase(os.path.normpath(root)).rstrip("\\/")
    if not os.path.normcase(os.path.normpath(dest)).startswith(base + os.sep):
        raise DownloadError("That song's details don't make a place in the music folder")
    return dest


def year_of(v):
    """A year as a whole number (1000 to 2999), or None. It names a folder, and comes from the page, so nothing
    else is ever taken for one."""
    if isinstance(v, bool):
        return None
    if isinstance(v, str) and re.fullmatch(r"[12]\d{3}", v.strip()):
        v = int(v)
    return v if isinstance(v, int) and 1000 <= v <= 2999 else None


# What yt-dlp says when YouTube refuses, and what's shown instead (30 Dec 2026: "Sign in to confirm you're not a bot...
# Use --cookies" was shown as it was, telling people to do what StormAmp never does). First match wins.
# (the apostrophe can arrive as any character: yt-dlp.exe writes in Windows' own encoding)
REFUSED = (
    (r"confirm you.{0,3}re not a bot",
     "YouTube is refusing downloads from this server's internet connection for now (it's asking for proof it isn't a "
     "bot). It isn't about this song or video. Leave it a few hours, then try again. The owner can also add a spare "
     "Google account for downloads: Settings › YouTube Music Downloads"),
    (r"sign in to confirm your age|age.restricted|inappropriate for some users",
     "YouTube wants a sign-in for this one (age-restricted), and there's no spare account for downloads here"),
    (r"HTTP Error 429|too many requests|rate.limited by youtube",
     "YouTube says this server has asked for too much lately. Leave it an hour or more, then try again"),
    (r"members.only|join this channel", "This one is only for the channel's paying members, so it can't be downloaded"),
    (r"private video", "This video is private, so it can't be downloaded"),
    (r"(?:not|n.{0,3}t) (?:made this video )?available in your country|blocked it in your country",
     "YouTube doesn't offer this one in your country"),
)


BOT, AGE = REFUSED[0][0], REFUSED[1][0]
# (the same two when the spare account had been given, and it was refused all the same)
REFUSED_LOGIN = (
    (BOT, "YouTube is refusing this even with the spare account's sign-in. Leave it a few hours, then try again. If it "
          "keeps on, the owner can copy that sign-in again: Settings › YouTube Music Downloads"),
    (AGE, "YouTube wants an account that's old enough for this one (age-restricted), and the spare account isn't"),
)
LAPSED = r"cookies are no longer valid"         # (yt-dlp's warning: the sign-in it was given has ended)


def last_line(r):
    said = [ln for ln in (r.stderr or r.stdout or "").splitlines() if ln.strip()]
    return said[-1].replace("ERROR: ", "") if said else "no reason given"


def why_failed(r, login=False):
    """Why yt-dlp's run r failed: (what to show, yt-dlp's own last line for the log). login: it had the spare
    account's sign-in."""
    raw = last_line(r)
    for pat, plain in (REFUSED_LOGIN if login else ()) + REFUSED:
        if re.search(pat, raw, re.I):
            return plain, raw
    return "yt-dlp: " + raw[:300], raw


def plain_error(e, *folders):
    """Why a download failed, for anyone to read: no folder of the server's in it (the log has the whole of it)."""
    if isinstance(e, OSError) and not isinstance(e, DownloadError):
        return "Couldn't save it: " + (e.strerror or type(e).__name__)
    if not isinstance(e, DownloadError):
        return "Something went wrong saving it (the server's log says what)"
    s = str(e)
    for f in sorted({x.rstrip("\\/") for x in folders if x}, key=len, reverse=True):
        if len(f) < 4:              # (a drive on its own, "M:": the line below takes its folders out)
            continue
        for spelt in (f, f.replace("\\", "/"), f.replace("\\", "\\\\")):
            s = re.sub(re.escape(spelt) + r"[\\/]*", "", s, flags=re.I)
    # (and any other Windows folder spelt in full, on a drive or a share: only the file's own name is left. Not a
    # web address: "https://..." has no backslash)
    s = re.sub(r'(?:(?<![A-Za-z])[A-Za-z]:|\\\\[^\\/\s]+)(?:\\+[^\\/\n:*?"<>|]+)*\\+', "", s)
    # The same spelt with forward slashes ("M:/Music/Band/", "//nas/music/"). Ordinary text has slashes too, so a
    # folder is only taken out where it clearly is one (audit 2026-11-30, 17: "see (//comments/here/now)",
    # "href=//cdn.site/a/b.js" and "format 1080p:/best" were eaten, and "M:/My Music/Some Band/x.opus" kept its
    # folders). It starts with a drive (one letter, no letter or digit before it) or with "//" at the start, after
    # a space or after a quote: never "https://". After "(" or "=" a "//" is a share only when a file's name ends
    # it (1 below: "(//nas/my share/Band/x.opus)", "path=//nas/..."), and never after href= or src=.
    s = s[:2000]                # (300 are shown: no need to go over more of a long one than this)
    drive = r"(?<![A-Za-z0-9])[A-Za-z]:/(?!/)"
    share = r'''//[^/\s'"]+/'''
    start = "(?:" + drive + r'''|(?<![^\s'"])''' + share + ")"
    name = r'[^/\n:*?"<>|]'
    # 1. One that ends in a file's name ("x.opus", "01. My Song.opus.part"): its folders go, spaces in their names
    #    and all, up to the first name with an extension that no further folder follows.
    opens = r"(=\[<`“”‘’,"         # (what a share can come straight after, besides a space or a quote)
    s = re.sub("(?:" + drive + r'''|(?<![^\s'"''' + opens + r"])(?<!href=)(?<!src=)" + share + ")(?:" + name + "+/)*?(?=" + name
               + r'*?\.[A-Za-z0-9]{1,5}(?![\w./])(?!' + name + r'*[^/\s:*?"<>|]/))', "", s, flags=re.I)
    # 2. One in quotes with no file's name at its end: everything up to its last slash, inside the quotes.
    s = re.sub(r'''(?<=['"])''' + start + r'''[^'"\n]*/''', "", s)
    # 2b. A share straight after a bracket, "=", a comma, a curly quote, a backtick or a colon (not a web address's
    #     colon: no letter before it), with no file's name at its end: "(//nas/my share/Some Band/New Album)",
    #     "path=//nas/my share/Some Band/New Album". Ordinary text looks just like that ("see (//comments/here/now)"),
    #     so only one with a space in a folder's name, which such text hasn't: up to its last slash before the
    #     bracket closes. One with no space anywhere in its folders is left, and so still shown (second review, 30 Nov).
    s = re.sub("(?:(?<=[" + opens + r"])|(?<=[^A-Za-z0-9]:))(?<!href=)(?<!src=)" + share + r'(?:[^/\n:*?"<>|)\]]+/)+',
               lambda m: "" if " " in m.group(0) else m.group(0), s, flags=re.I)
    # 3. Any other ("unable to create directory M:/My Music/Some Band/New Album"): everything up to its last slash,
    #    spaces in the folders' names and all, so only the last name is left. This can take ordinary words that
    #    follow a path on the same line, if they have a slash of their own ("M:/Music/x and a/b" leaves "b"): the
    #    folders not being shown comes first. (It was folders without spaces only, which left "My Music/Some
    #    Band/New Album" in sight: the review of the first try, 30 Nov.)
    s = re.sub(start + "(?:" + name + "+/)*", "", s)
    return s[:300]


def _kill_tree(p):
    """The process and everything it started stopped (yt-dlp hands its work to ffmpeg and others)."""
    if WINDOWS:
        try:
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(p.pid)], capture_output=True, timeout=30, creationflags=NOWIN)
        except (OSError, subprocess.SubprocessError):
            pass
    else:
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass
    try:
        p.kill()
    except OSError:
        pass


def run_tree(cmd, capture_output=False, timeout=None, creationflags=0, **k):
    """subprocess.run, except that running out of time stops the whole process tree, not just the program started.
    subprocess.run kills only that one, then waits for its output to close: a child it started still holding that
    output kept the download thread waiting past the 15-minute limit for as long as the child ran (audit 2026-12-11
    L3). After the tree is stopped, the output is waited for 10 s at most, then given up on."""
    if capture_output:
        k["stdout"] = k["stderr"] = subprocess.PIPE
    if WINDOWS:
        creationflags |= getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    else:
        k["start_new_session"] = True
    p = subprocess.Popen(cmd, creationflags=creationflags, **k)
    try:
        out, err = p.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        _kill_tree(p)
        try:
            p.communicate(timeout=10)
        except subprocess.TimeoutExpired:
            pass                                    # (something still holds the output: left, not waited for)
        raise subprocess.TimeoutExpired(cmd, timeout) from None
    except BaseException:
        _kill_tree(p)
        raise
    return subprocess.CompletedProcess(cmd, p.returncode, out, err)


def _put(part, dest):
    """part renamed as dest, never over a file already there (Windows names ignore letter case: "01. enter
    sandman.flac" would have replaced "01. Enter Sandman.flac", audit 2026-12-11 M1)."""
    if WINDOWS:
        os.rename(part, dest)                       # (Windows' rename never replaces: FileExistsError)
        return
    try:
        os.link(part, dest)                         # (fails if dest is there, in one step)
    except FileExistsError:
        raise
    except OSError:                                 # (a drive with no hard links)
        if os.path.exists(dest):
            raise FileExistsError(dest) from None
        os.replace(part, dest)
        return
    os.remove(part)


def _ffmeta_escape(v):
    return re.sub(r"([=;#\\\n])", r"\\\1", str(v))


def picture_block(data, mime="image/jpeg"):
    """A FLAC picture block (front cover), base64: how Ogg Opus carries its cover (METADATA_BLOCK_PICTURE)."""
    m, d = mime.encode(), b""
    raw = (struct.pack(">II", 3, len(m)) + m + struct.pack(">I", len(d)) + d +
           struct.pack(">IIIII", 0, 0, 0, 0, len(data)) + data)
    return base64.b64encode(raw).decode()


def tags_of(t):
    """The tags written, by ffmpeg's names."""
    num = t.get("number")
    out = {"title": t.get("title") or "", "artist": t.get("artist") or "",
           "album_artist": t.get("albumArtist") or (t.get("artists") or [""])[0] or t.get("artist") or "",
           "album": t.get("album") or t.get("title") or "",
           "date": str(year_of(t.get("year")) or ""),
           "track": (f"{num}/{t['albumTracks']}" if t.get("albumTracks") else str(num)) if isinstance(num, int) and num > 0 else "",
           "comment": f"https://music.youtube.com/watch?v={t['id']}"}
    return {k: v for k, v in out.items() if v}


def tag(ffmpeg, src, dest, t, cover=None, run=run_tree):
    """src tagged (and with its cover) as dest, by ffmpeg, the audio copied as it is. A file already at dest (in
    any letter case) is never replaced: DownloadError 409."""
    ext = os.path.splitext(dest)[1].lower()
    if os.path.exists(dest):
        raise DownloadError("A file of that name is already in the music folder, so it was left as it is", 409)
    tags = tags_of(t)
    with tempfile.TemporaryDirectory(prefix="stormamp-tag-") as tmp:
        meta = os.path.join(tmp, "meta.txt")
        lines = [";FFMETADATA1"] + [f"{k}={_ffmeta_escape(v)}" for k, v in tags.items()]
        ogg = ext in (".opus", ".ogg")
        if cover and ogg:
            lines.append("METADATA_BLOCK_PICTURE=" + _ffmeta_escape(picture_block(cover)))
        with open(meta, "w", encoding="utf-8", newline="\n") as f:
            f.write("\n".join(lines) + "\n")
        cmd = [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", src, "-f", "ffmetadata", "-i", meta]
        maps = ["-map", "0:a:0", "-map_metadata", "1"]
        if ogg:
            maps += ["-map_metadata:s:a:0", "1:g"]          # (Ogg keeps its tags on the stream)
        if cover and not ogg:
            pic = os.path.join(tmp, "cover.jpg")
            with open(pic, "wb") as f:
                f.write(cover)
            cmd += ["-i", pic]
            maps += ["-map", "2:v:0", "-disposition:v:0", "attached_pic"]
        cmd += maps + ["-c", "copy"]
        if ext == ".m4a":
            cmd += ["-movflags", "+faststart"]
        # (written beside it as ".part", a name Plex doesn't take for a song, and never left behind: ffmpeg running
        # out of time used to leave "NN. Title.opus.part.opus" in the album for Plex to add, audit 2026-11-29)
        kind = {".opus": "opus", ".ogg": "ogg", ".m4a": "ipod", ".flac": "flac", ".mp3": "mp3"}.get(ext)
        part = dest + ".part" if kind else dest + ".part" + ext
        cmd += (["-f", kind] if kind else []) + [part]
        done = False
        try:
            try:
                r = run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300, creationflags=NOWIN)
            except subprocess.TimeoutExpired:
                raise DownloadError("ffmpeg took too long to tag it (5 minutes)", 504) from None
            if r.returncode != 0 or not os.path.isfile(part):
                raise DownloadError("ffmpeg couldn't tag it: " + ((r.stderr or "").strip().splitlines() or ["no reason given"])[-1][:300], 500)
            try:
                _put(part, dest)
            except FileExistsError:
                raise DownloadError("A file of that name is already in the music folder, so it was left as it is", 409) from None
            done = True
        finally:
            if not done:
                try:
                    os.remove(part)
                except OSError:
                    pass


class Tools:
    """yt-dlp and Deno, in the data folder's tools\\."""

    def __init__(self, folder, fetch=None, run=run_tree):
        self.folder = folder
        self.fetch = fetch or self._fetch
        self.run = run
        self.lock = threading.Lock()
        self.busy = None              # what's being installed now, for the page

    @staticmethod
    def _fetch(url, limit=300_000_000):
        req = urllib.request.Request(url, headers={"User-Agent": "StormAmp"})
        with urllib.request.urlopen(req, timeout=120) as r:
            data = r.read(limit + 1)
        if len(data) > limit:
            raise DownloadError("That download was bigger than it should be", 502)
        return data

    def ytdlp(self):
        p = os.path.join(self.folder, YTDLP_ASSET)
        return p if os.path.isfile(p) else None

    def deno(self):
        p = os.path.join(self.folder, DENO_EXE)
        return p if os.path.isfile(p) else None

    def version(self, exe, arg="--version"):
        if not exe:
            return None
        try:
            r = self.run([exe, arg], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60, creationflags=NOWIN)
        except (OSError, subprocess.SubprocessError):
            return None
        line = (r.stdout or "").strip().splitlines()
        return line[0].strip()[:80] if r.returncode == 0 and line else None

    @staticmethod
    def _sum(sums, name):
        """The SHA-256 a release lists for `name` (a sums file of "hash  name" lines, or one with just the hash)."""
        hashes = []
        for line in sums.splitlines():
            m = re.search(r"\b([0-9a-fA-F]{64})\b", line)
            if not m:
                continue
            hashes.append(m.group(1).lower())
            last = re.split(r"[\s*]+", line.strip())[-1]
            if re.split(r"[\\/]", last)[-1] == name:       # (the file named exactly: not yt-dlp_linux_aarch64 for yt-dlp_linux)
                return m.group(1).lower()
        return hashes[0] if len(hashes) == 1 else None      # (a sums file for that one file alone)

    def _checked(self, url, sums_url, name):
        data = self.fetch(url)
        want = self._sum(self.fetch(sums_url).decode("utf-8", "replace"), name)
        if not want:
            raise DownloadError(f"The release doesn't list a SHA-256 for {name}, so it wasn't kept", 502)
        got = hashlib.sha256(data).hexdigest()
        if got != want:
            raise DownloadError(f"{name} didn't match the SHA-256 its release lists, so it wasn't kept", 502)
        return data

    def _keep(self, name, data):
        os.makedirs(self.folder, exist_ok=True)
        dest = os.path.join(self.folder, name)
        with open(dest + ".new", "wb") as f:
            f.write(data)
        if not WINDOWS:
            os.chmod(dest + ".new", 0o755)
        os.replace(dest + ".new", dest)
        return dest

    def install(self, which):
        """Fetch yt-dlp ("ytdlp") or Deno ("deno") afresh from its latest release."""
        if which not in ("ytdlp", "deno"):
            raise DownloadError("Not one of the tools")
        if not self.lock.acquire(blocking=False):
            raise DownloadError("Already installing: wait for it to finish", 409)
        try:
            self.busy = which
            if which == "ytdlp":
                return self._keep(YTDLP_ASSET, self._checked(YTDLP_REL + YTDLP_ASSET, YTDLP_REL + "SHA2-256SUMS", YTDLP_ASSET))
            data = self._checked(DENO_REL + DENO_ASSET, DENO_REL + DENO_ASSET + ".sha256sum", DENO_ASSET)
            import io
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                inner = next((n for n in z.namelist() if os.path.basename(n) == DENO_EXE), None)
                if not inner:
                    raise DownloadError("Deno's release didn't have deno in it", 502)
                return self._keep(DENO_EXE, z.read(inner))
        finally:
            self.busy = None
            self.lock.release()

    def update(self, channel):
        """yt-dlp -U onto the channel: its last line (what it did), or raises."""
        exe = self.ytdlp()
        if not exe:
            raise DownloadError("yt-dlp isn't installed")
        try:
            with self.lock:
                r = self.run([exe, "--update-to", channel if channel in CHANNELS else "nightly"], capture_output=True,
                             text=True, encoding="utf-8", errors="replace", timeout=300, creationflags=NOWIN)
        except (OSError, subprocess.SubprocessError) as e:
            raise DownloadError(f"yt-dlp couldn't be run to update it ({type(e).__name__})", 502) from None
        said = ((r.stdout or "") + (r.stderr or "")).strip().splitlines()
        if r.returncode not in (0, 100):          # (100: updated, and it wants running again)
            raise DownloadError("yt-dlp couldn't update: " + (said[-1] if said else "no reason given")[:300], 502)
        return said[-1][:200] if said else "Up to date"


class Login:
    """The spare Google account's sign-in, for downloads YouTube refuses without one (30 Dec 2026). Never the
    account the playlists sync with: app.ytdl_login_save refuses that one.

    load() -> {"cookie": "a=b; c=d", "at": when it was signed in} or None; save(cookie, at): the same sign-in, its
    cookies as Google has since renewed them; trouble(text or None, at): what's wrong with it, for the owner's page;
    clean(header): only the sign-in cookies of a header. yt-dlp takes it as a file, which is there only while yt-dlp
    runs, in `folder` (emptied at start: one a stopped server left). It's never logged."""

    AGAIN = 6 * 3600        # s YouTube's "not a bot" refusal is taken to last: till then the account is given at once,
    #                         rather than asking without it first each time

    def __init__(self, folder, load, save, trouble, clean, now=time.time):
        self.folder, self.load, self.save, self.trouble, self.clean, self.now = folder, load, save, trouble, clean, now
        self.refused_until = 0
        shutil.rmtree(folder, ignore_errors=True)

    @contextlib.contextmanager
    def file(self, got):
        """The sign-in as the cookies file yt-dlp reads (and writes back, renewed): its path."""
        os.makedirs(self.folder, exist_ok=True)
        tmp = tempfile.mkdtemp(dir=self.folder)
        path = os.path.join(tmp, "cookies.txt")
        try:
            until = int(self.now()) + 365 * 86400
            lines = ["# Netscape HTTP Cookie File"]
            for kv in got["cookie"].split(";"):
                k, eq, v = kv.strip().partition("=")
                if k and eq and not re.search(r"[\x00-\x20\x7f]", k + v):       # (a tab or line end would be another field)
                    lines.append("\t".join((".youtube.com", "TRUE", "/", "TRUE", str(until), k, v)))
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
                f.write("\n".join(lines) + "\n")
            yield path
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def keep(self, path, got):
        """What yt-dlp wrote back, kept in place of what it was given, if it's still a whole sign-in."""
        fresh = {}
        try:
            with open(path, encoding="utf-8", errors="replace") as f:
                for ln in f:
                    p = ln.rstrip("\r\n").replace("#HttpOnly_", "", 1).split("\t")
                    if len(p) == 7 and p[0].lstrip(".") == "youtube.com" and p[6]:
                        fresh[p[5]] = p[6]
        except OSError:
            return
        cookie = self.clean("; ".join(f"{k}={v}" for k, v in fresh.items()))
        if all(re.search(rf"(?:^|; ){n}=", cookie) for n in ("SAPISID", "__Secure-3PAPISID")) and cookie != got["cookie"]:
            self.save(cookie, got["at"])


class Downloader:
    """The queue: one song at a time, its state by videoId (kept in `state_path`).

    settings(): {"format", "channel", "folder"}; root(): the music folder to save in (raises
    DownloadError if there's none); details(t): t with what tagging needs (ytmfind); ffmpeg(): its path;
    image(url): a cover's bytes or None; refresh(path): have Plex look at a new file's folder."""

    def __init__(self, state_path, tools, settings, root, details, ffmpeg, image, refresh=lambda p: None,
                 work=None, log=print, run=run_tree, now=time.time, login=None):
        self.login = login                        # (Login, or None: never a sign-in)
        self.path, self.tools, self.settings, self.root = state_path, tools, settings, root
        self.details, self.ffmpeg, self.image, self.refresh = details, ffmpeg, image, refresh
        self.work = work or os.path.join(os.path.dirname(state_path), "cache", "ytdl")
        self.log, self.run, self.now = log, run, now
        self.lock = threading.Lock()
        self.queue = collections.deque()
        self.wake = threading.Event()
        self.current = None
        self.updated_at = 0
        self.update_said = None
        self.states = self._read()
        self.thread = None
        try:                                      # (work folders a stopped download left: nothing is going yet)
            for n in os.listdir(self.work):
                if VIDEO_ID.fullmatch(n[:11]) and n[11:12] == "-" and os.path.isdir(os.path.join(self.work, n)):
                    shutil.rmtree(os.path.join(self.work, n), ignore_errors=True)
        except OSError:
            pass
        for k, s in self.states.items():          # (cut short by a restart: waiting again)
            if s.get("state") in ("queued", "downloading", "tagging") and s.get("song"):
                s["state"] = "queued"
                self.queue.append(s["song"])

    def _read(self):
        # (through jsonstore: a damaged file is kept aside and the copy before used, audit 2026-12-11 L38)
        try:
            d = jsonstore.load(self.path, {})
        except OSError:
            d = {}
        return d if isinstance(d, dict) else {}

    def _save(self):
        """Saved through jsonstore (fsync, .prev, asked again while the file is busy elsewhere). A save that still
        fails is said in the log and the state kept in memory for the next one: it never stops a download or the
        download thread (audit 2026-12-11 M2: one PermissionError ended the thread and the queue stalled)."""
        # (the newest KEEP_STATES, and every one still waiting or going whatever its age - audit 18 Dec: past 2000 the
        # oldest waiting ones fell out, so who asked was lost and a restart didn't queue them again)
        keep = dict(sorted(self.states.items(), key=lambda kv: kv[1].get("at") or 0)[-KEEP_STATES:])
        if len(keep) < len(self.states):
            keep = {k: s for k, s in self.states.items() if k in keep or s.get("state") in BUSY}
        self.states = keep
        try:
            jsonstore.save(self.path, keep, ensure_ascii=False)
            return True
        except Exception as e:      # noqa: BLE001
            self.log(f"YouTube Music downloads: couldn't save {os.path.basename(self.path)} ({e!r}); kept in memory")
            return False

    def _set(self, vid, state, **k):
        with self.lock:
            s = self.states.setdefault(vid, {})
            s.update(state=state, at=self.now(), **k)
            if state in ("finished", "failed"):
                s.pop("song", None)
            self._save()

    def start(self):
        t = self.thread
        # (one that has stopped, for whatever reason, is replaced: a dead thread left the queue stalled, M2)
        if t is None or (isinstance(t, threading.Thread) and not t.is_alive()):
            self.thread = threading.Thread(target=self._loop, name="ytdl", daemon=True)
            self.thread.start()
        if self.queue:
            self.wake.set()

    def state_of(self, vid):
        s = self.states.get(vid) or {}
        return {k: s[k] for k in ("state", "error", "note", "at") if k in s} or None

    def states_for(self, ids):
        return {i: self.state_of(i) for i in ids if isinstance(i, str) and VIDEO_ID.fullmatch(i)}

    def _room(self, by, items, what):
        """(audit 18 Dec) Refuses a person's request that would leave them more than WAITING_MAX waiting: the ones
        they have waiting or going now, and these (those waiting already not counted twice). Nothing is queued then.
        by None - a sync's own downloads, nobody's request - isn't counted or capped."""
        if by is None:
            return
        with self.lock:
            mine = {k for k, s in self.states.items() if s.get("state") in BUSY and s.get("by") == by}
            # (...nor the ones downloaded already: most of those are left out, not queued again)
            busy = {k for k, s in self.states.items() if s.get("state") in BUSY or s.get("state") == "finished"}
        new = {t.get("id") for t in items if isinstance(t, dict) and isinstance(t.get("id"), str)} - busy
        if len(mine) + len(new) > WAITING_MAX:
            raise DownloadError(f"You have {len(mine)} {what} waiting to download already, and {WAITING_MAX} is the most "
                                f"at once: ask again when some have finished", 409)

    def request(self, songs, again=False, look=False, by=None):
        """Queue these songs ({id, title, artist, album, albumId, image, ...}): {"queued", "already", "states"}.
        One downloaded before whose file has gone is downloaded again; look: one whose file is still there has
        Plex asked to look at it again (a song waiting for it in a playlist, app.ytm_wait_add)."""
        if not isinstance(songs, list) or not songs or len(songs) > 200:
            raise DownloadError("Expected the songs to download (200 at most)")
        if not self.tools.ytdlp():
            raise DownloadError("yt-dlp isn't installed yet: Settings › YouTube Music Downloads", 409)
        self.root()                                # (no music folder: said now, not later)
        self._room(by, songs, "songs")
        queued = already = 0
        for t in songs:
            if not isinstance(t, dict) or not VIDEO_ID.fullmatch(str(t.get("id") or "")):
                raise DownloadError("Not a YouTube Music song")
            song = {k: t[k] for k in ("id", "title", "artist", "artists", "album", "albumId", "image", "duration",
                                      "number", "year", "albumArtist", "albumTracks") if k in t}
            for k in ("title", "artist", "album"):
                song[k] = str(song.get(k) or "")[:300]
            # (what names its folders and file is only ever text, a list of text, or whole numbers)
            song["year"] = year_of(song.get("year"))
            song["albumArtist"] = song["albumArtist"][:300] if isinstance(song.get("albumArtist"), str) else ""
            song["artists"] = [str(x)[:300] for x in song["artists"][:20] if isinstance(x, str) and x] \
                if isinstance(song.get("artists"), list) else []
            for k in ("number", "albumTracks", "duration"):
                if not (isinstance(song.get(k), int) and not isinstance(song[k], bool) and 0 <= song[k] < 10 ** 9):
                    song.pop(k, None)
            song = {k: v for k, v in song.items() if v not in (None, "", [])}
            for k in ("title", "artist", "album"):
                song.setdefault(k, "")
            was = self.states.get(song["id"]) or {}
            st = was.get("state")
            there = st == "finished" and bool(was.get("file")) and os.path.isfile(was["file"])
            if st in ("queued", "downloading", "tagging") or (there and not again):
                already += 1
                if there and look:
                    try:
                        self.refresh(was["file"])
                    except Exception as e:
                        self.log(f"YouTube Music download: couldn't ask Plex to look: {e!r}")
                continue
            self._set(song["id"], "queued", song=song, title=song["title"], artist=song["artist"], error=None, note=None, by=by)
            with self.lock:
                self.queue.append(song)
            queued += 1
        self.start()
        self.wake.set()
        return {"queued": queued, "already": already, "states": self.states_for([t.get("id") for t in songs])}

    def status(self):
        return {"queue": len(self.queue), "current": self.current and {"id": self.current["id"], "title": self.current["title"]},
                "updatedAt": self.updated_at or None, "updateSaid": self.update_said,
                "recent": [{"id": k, **{x: v.get(x) for x in ("state", "title", "artist", "error", "note", "at")}}
                           for k, v in sorted(self.states.items(), key=lambda kv: -(kv[1].get("at") or 0))[:20]]}

    def _loop(self):
        while True:
            try:
                self._drain()
            except Exception as e:              # noqa: BLE001 (the thread itself never ends, audit 2026-12-11 M2)
                self.log(f"YouTube Music downloads: the download thread carried on after: {e!r}")
                time.sleep(5)

    def _drain(self):
        self.wake.wait(60)
        self.wake.clear()
        while True:
            with self.lock:
                song = self.queue.popleft() if self.queue else None
            if not song:
                break
            self.current = song
            try:
                self.one(song)
            except Exception as e:          # (never the end of the queue)
                self.log(f"YouTube Music download: {song.get('id')} failed: {e!r}")
                try:                        # (said without the server's folders: others can read it)
                    folders = (self.root(), self.work, tempfile.gettempdir())
                except Exception:
                    folders = (self.work, tempfile.gettempdir())
                try:
                    self._set(song["id"], "failed", error=plain_error(e, *folders) or type(e).__name__)
                except Exception as e2:     # noqa: BLE001
                    self.log(f"YouTube Music download: {song.get('id')}: couldn't note it failed: {e2!r}")
            finally:
                self.current = None

    def _update_now(self):
        if self.now() - self.updated_at < UPDATE_EVERY:
            return
        self.updated_at = self.now()
        try:
            self.update_said = self.tools.update(self.settings().get("channel"))
        except DownloadError as e:
            self.update_said = str(e)          # (carried on with the copy there is)
        self.log(f"YouTube Music downloads: yt-dlp update: {self.update_said}")

    def _ytdlp(self, cmd, limit):
        """yt-dlp run: (its result, had it the spare account's sign-in?). Without one first; with it only when
        YouTube refuses for want of one, and there is one (Login)."""
        def go(c):
            return self.run(c, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=limit,
                            creationflags=NOWIN)
        lg = self.login
        got = lg.load() if lg else None
        if not got or self.now() >= lg.refused_until:
            r = go(cmd)
            said = "" if r.returncode == 0 else last_line(r)
            bot = bool(re.search(BOT, said, re.I))
            if not got or not (bot or re.search(AGE, said, re.I)):
                return r, False
            if bot:
                lg.refused_until = self.now() + lg.AGAIN
            self.log("YouTube Music downloads: YouTube wants a sign-in: asking again with the spare account's")
        with lg.file(got) as path:
            i = cmd.index("--no-cookies")
            # (and slower, as yt-dlp advises for an account)
            r = go(cmd[:i] + ["--cookies", path, "--sleep-requests", "1", "--sleep-interval", "5", "--max-sleep-interval", "10"]
                   + cmd[i + 1:])
            if re.search(LAPSED, r.stderr or "", re.I):
                lg.trouble("That sign-in has ended, so it isn't being used. Copy it again below", got["at"])
            else:
                lg.keep(path, got)
                bad = r.returncode != 0 and re.search(BOT, last_line(r), re.I)
                lg.trouble("YouTube refused the last download even with this sign-in" if bad else None, got["at"])
        return r, True

    def _fetch_audio(self, song, fmt, tmp):
        exe, deno, ff = self.tools.ytdlp(), self.tools.deno(), self.ffmpeg()
        if not exe:
            raise DownloadError("yt-dlp isn't installed")
        if not ff:
            raise DownloadError("ffmpeg isn't installed with this StormAmp")
        cmd = [exe, "--ignore-config", "--no-playlist", "--no-progress", "--no-mtime", "--no-cookies", "--no-cookies-from-browser",
               "-f", "bestaudio[acodec=opus]/bestaudio[ext=m4a]/bestaudio", "-x",
               "--audio-format", "flac" if fmt == "flac" else "best",
               "--ffmpeg-location", ff, "-o", os.path.join(tmp, "audio.%(ext)s")]
        if deno:
            cmd += ["--js-runtimes", "deno:" + deno]
        cmd += ["--", "https://music.youtube.com/watch?v=" + song["id"]]
        try:
            r, login = self._ytdlp(cmd, RUN_LIMIT)
        except subprocess.TimeoutExpired:
            raise DownloadError("yt-dlp took too long (15 minutes)", 504) from None
        got = [os.path.join(tmp, n) for n in os.listdir(tmp) if n.startswith("audio.") and not n.endswith((".part", ".ytdl"))]
        if r.returncode != 0 or not got:
            why, raw = why_failed(r, login)
            self.log(f"YouTube Music download: {song['id']}: yt-dlp said: {raw[:500]}")
            raise DownloadError(why, 502)
        return max(got, key=os.path.getsize)

    def one(self, song):
        vid = song["id"]
        cfg = self.settings()
        fmt = cfg.get("format") if cfg.get("format") in FORMATS else "original"
        self._update_now()
        self._set(vid, "downloading", song=song)
        try:
            t = self.details(song)
        except Exception as e:                   # (tagged with what the search said, then)
            self.log(f"YouTube Music download: no album details for {vid}: {e!r}")
            t = dict(song)
        root = self.root()
        os.makedirs(self.work, exist_ok=True)
        tmp = tempfile.mkdtemp(prefix=vid + "-", dir=self.work)
        try:
            # already there (in any format, in any letter case: Windows names ignore it, so "01. enter sandman" is
            # "01. Enter Sandman", audit 2026-12-11 M1)? left alone
            stem = os.path.splitext(place(root, t, "x"))[0]
            folder = os.path.dirname(stem)
            if os.path.isdir(folder):
                # (Windows' own rule, one letter for one letter: casefold() would also take "Strasse" for
                # "Straße", a different song, review 2026-12-11)
                want = _winkey(os.path.basename(stem))
                for n in os.listdir(folder):
                    if _winkey(os.path.splitext(n)[0]) == want and not n.lower().endswith(".part"):
                        self._set(vid, "finished", note="already in the music folder", file=os.path.join(folder, n))
                        return
            src = self._fetch_audio(song, fmt, tmp)
            self._set(vid, "tagging", song=song)
            ext = os.path.splitext(src)[1].lstrip(".").lower() or "opus"
            if ext == "webm":
                ext = "opus"                      # (yt-dlp's -x makes it .opus; just in case)
            dest = place(root, t, ext)
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            cover = None
            if t.get("image"):
                try:
                    cover = self.image(t["image"])
                except Exception as e:
                    self.log(f"YouTube Music download: no cover for {vid}: {e!r}")
            tag(self.ffmpeg(), src, dest, t, cover, run=self.run)
            if cover and not any(os.path.isfile(os.path.join(os.path.dirname(dest), n)) for n in ("cover.jpg", "folder.jpg", "cover.png")):
                with open(os.path.join(os.path.dirname(dest), "cover.jpg"), "wb") as f:
                    f.write(cover)
            self._set(vid, "finished", file=dest, note=None, error=None)
            self.log(f"YouTube Music download: saved {os.path.basename(dest)}")
            try:
                self.refresh(dest)
            except Exception as e:
                self.log(f"YouTube Music download: couldn't ask Plex to look: {e!r}")
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
