"""Downloading YouTube Music's music videos with yt-dlp (16 Dec 2026), into Plex's music videos folder the way
mvmove.py files Tidal's: one folder per artist (the one there already, however it's written), "Artist - Title.mp4"
with a little .nfo beside it, then Plex asked to look at the artist again.

The queue is ytdl.Downloader's (one at a time, its states kept by videoId, cut short by a restart: waiting again),
in a file of its own (ytvideo.json) beside the songs' ytdl.json, so a song and its video never share a state. The same
yt-dlp and Deno (ytdl.Tools), the same "no sign-in ever" (no cookies: age-restricted videos fail, saying so), the
same who may (Settings › People: ytm.download).

What's saved, by the owner's setting (Settings › YouTube Music Downloads › Music Videos):
  h264      H.264 video and AAC sound in an .mp4, up to 1080p (the default): what every TV and phone plays as it
            is, the 2019 Samsung too, which can't play AV1 (most of the music videos folder already is AV1, which
            Plex has to convert for it: tvmv.js). YouTube has H.264 only up to 1080p.
  h264-720  The same, up to 720p (smaller files).
  best      The biggest picture YouTube has (4K where there is one), VP9 before AV1 when both are that size, in an
            .mkv. Older TVs have Plex convert it as they play it.

A video is skipped, not downloaded, when the artist's folder has a video of that song already (the same version:
a live one isn't the studio one) or one of that song is already waiting here. Titles are matched strictly, with what
describes the video ("(Official Video)", "[4K]", "HD", the artist's name before a dash) taken off first.

Where it goes follows Settings › Folders › Music Videos, as Tidal's do (mvmove.Mover.target, 27 Dec 2026): the music
videos folder, or alongside the music, beside the song's file as "<its file name> - Title-video.mp4" (or in the
artist's folder as "Title-video.mp4" when the library hasn't got the song). The .nfo goes beside it either way.

Downloading this way is against YouTube's terms of service: the owner was told, and chose to (ytdl.py).
"""
import os
import re
import shutil
import subprocess
import tempfile
import time

import mvmove
import videos
import ytdl

QUALITIES = ("h264", "h264-720", "best")
BUSY = ("queued", "downloading", "tagging")
VIDEO_EXT = (".mp4", ".m4v", ".mov", ".mkv", ".webm", ".avi", ".ts")

# a bracket that only describes the video: "(Official Music Video)", "[4K]", "(HD Remastered 2021)", "[M/V]"
_NOISE_IN = re.compile(rf"\W*(?:(?:{videos.NOISE}|m\s*/\s*v|mv|full|(?:19|20)\d\d)\W*)+", re.I)


def clean_title(raw, artist):
    """A video's title as a song's: "Bullet For My Valentine - Tears Don't Fall (Official Video) [4K]" by Bullet for
    My Valentine is "Tears Don't Fall". Brackets saying something else stay ("(Live at Brixton)", "(Acoustic)")."""
    raw = str(raw or "").strip()
    s = re.sub(r"\s*[\(\[\{]([^\)\]\}]*)[\)\]\}]", lambda m: "" if _NOISE_IN.fullmatch(m.group(1)) else m.group(0), raw)
    ak = videos.key(artist)
    ak2 = ak[3:] if ak.startswith("the") else ak
    parts = [p for p in re.split(videos.DASHES, s) if p.strip()]
    if ak and len(parts) >= 2:
        def is_artist(p):
            k = videos.key(re.sub(videos.FEAT, "", p, flags=re.I))
            return k.startswith(ak) or (ak2 and k.startswith(ak2))
        rest = [p for p in parts if not is_artist(p)]
        if rest and len(rest) < len(parts):
            s = " - ".join(rest)
    s = videos.strip_noise(re.sub(r"\s+", " ", s).strip(" -|~:"))
    return s.strip(" -|") or raw or "Untitled"


def is_live(title):
    return bool(videos.LIVE.search(str(title or "")))


def song_keys(title, artist):
    """What a title says the song is, most likely first (videos.video_keys); in any script when it has no a-z or 0-9
    ("Кино": mvmove.usong_key). [] for a title with no letters or digits at all: that never matches anything."""
    ks = [k for k in videos.video_keys(title, artist) if k]
    if not ks:
        k = mvmove.usong_key(clean_title(title, artist))
        ks = [k] if k else []
    return ks


def same_song(a, b, artist):
    """Two titles (a video's, a file's or a song's) of the same song, the same version: strict, extras aside."""
    ka, kb = song_keys(a, artist), song_keys(b, artist)
    return bool(ka and kb) and ka[0] in kb and is_live(a) == is_live(b)


def match_key(artist, title, also=""):
    """One song's videos alike, whichever service they're from (16 Dec 2026: Tidal's and YouTube Music's in one list,
    static/ytvideo.js): the artist, the song (extras off) and whether it's live ("also": more that may say so, a
    Tidal video's album "Live at ..."). "" when the title has no letters or digits: that matches nothing."""
    ks = song_keys(clean_title(title, artist), artist)
    if not ks:
        return ""
    return f"{videos.key(artist) or mvmove.ukey(artist)}|{ks[0]}|{int(is_live(f'{title} {also}'))}"


def have_video(folder, artist, title):
    """The artist's video of this song (this version) already in their folder: its file name, or None."""
    try:
        names = [e.name for e in os.scandir(folder) if e.is_file()]
    except OSError:
        return None
    for n in names:
        stem, ext = os.path.splitext(n)
        if ext.lower() in VIDEO_EXT and same_song(title, stem, artist):
            return n
    return None


def primary(v):
    """The artist a video is filed under: the first named."""
    a = v.get("artists")
    return (a[0] if isinstance(a, list) and a and isinstance(a[0], str) else None) or str(v.get("artist") or "").split(",")[0].strip() or "Unknown"


def formats(quality, ff):
    """yt-dlp's format arguments for a quality setting."""
    if quality == "best":
        return ["-f", "bv*+ba/b", "-S", "res,fps,vcodec:vp9,acodec:opus", "--merge-output-format", "mkv"]
    h = 720 if quality == "h264-720" else 1080
    avc = f"[vcodec^=avc1][height<={h}]"
    # (H.264 with AAC; failing H.264 at all, the best up to that size: still an .mp4)
    return ["-f", f"bv*{avc}+ba[acodec^=mp4a]/bv*{avc}+ba/b{avc}/bv*[height<={h}]+ba/b[height<={h}]/b",
            "--merge-output-format", "mp4"]


class VideoDownloader(ytdl.Downloader):
    """locate() -> (music folders, music videos folder) (app.mv_locate, raising mvmove.MoveError); mover: the
    mvmove.Mover (its artist folders, names and .nfo); refresh(artist): Plex, look at their videos again;
    song_title(artist, title) -> the library's title for the song, or None; song_titles() -> such a lookup for one
    list of videos, free to remember an artist's songs between its videos (audit 18 Dec: a list of 60 went over the
    whole library 60 times). Without one, song_title is asked each time."""

    def __init__(self, state_path, tools, settings, locate, mover, ffmpeg, refresh=lambda a: None,
                 probe=mvmove.probe, song_title=lambda a, t: None, work=None, log=print, run=ytdl.run_tree, now=time.time,
                 song_titles=None):
        self.locate, self.mover, self.probe, self.song_title = locate, mover, probe, song_title
        self.song_titles = song_titles
        super().__init__(state_path, tools, settings, self._vroot, lambda t: t, ffmpeg, lambda u: None, refresh,
                         work=work or os.path.join(os.path.dirname(state_path), "cache", "ytvideo"), log=log, run=run, now=now)

    def _vroot(self):
        """The music videos folder, or with videos kept alongside the music (no such folder needed), the first music
        folder: where there must be room (ytdl.Downloader.root)."""
        try:
            roots, vroot = self.locate()
        except mvmove.MoveError as e:
            raise ytdl.DownloadError(str(e), 409) from None
        return vroot or roots[0]

    def _where(self):
        try:
            return self.locate()
        except mvmove.MoveError as e:
            raise ytdl.DownloadError(str(e), 409) from None

    def _have(self, name, title, where, cache=None):
        """The artist's video of this song (this version) where the setting keeps them: its path, or None."""
        if cache is None:
            return self.mover.existing(name, title, same_song, self.mover.videos_of(name, where))
        if name not in cache:
            cache[name] = self.mover.videos_of(name, where)
        return self.mover.existing(name, title, same_song, cache[name])

    def _look(self):
        """The song-title lookup for one list of videos (mark, request): song_titles' when there is one."""
        return self.song_titles() if self.song_titles else self.song_title

    def name_of(self, v, look=None):
        """(the library's name for the artist, the song's title as it'll be filed). look: the list's own lookup
        (_look), so an artist's songs are gathered once for all of their videos in it."""
        artist = primary(v)
        name = self.mover.artist_name(artist) or artist
        title = clean_title(v.get("title"), name)
        if not is_live(title):                  # (the library's own spelling of the song, as Tidal's are)
            try:
                lib = (look or self.song_title)(name, title)
            except Exception:                   # noqa: BLE001
                lib = None
            if lib and same_song(lib, title, name):
                title = lib
        return name, title

    def mark(self, vids):
        """Each video marked for the page: "clean" (its song's title), "have" (the artist's folder has it), "coming"
        (waiting or downloading here), "dupe" (another video of the same song is earlier in the list: the
        official one first). Raises DownloadError when there's no music videos folder."""
        self.root()
        where = self._where()
        folders, keys = {}, []
        look = self._look()
        for v in vids:
            name, title = self.name_of(v, look)
            v["clean"], v["filedAs"] = title, name
            v["k"] = match_key(name, title)
            v["have"] = bool(self._have(name, title, where, folders))
            s = self.states.get(v.get("id")) or {}
            v["coming"] = s.get("state") in BUSY
            v["state"] = s.get("state")
        order = sorted(range(len(vids)), key=lambda i: not vids[i].get("official"))
        for i in order:
            v = vids[i]
            k = (videos.key(v["filedAs"]), (song_keys(v["clean"], v["filedAs"]) or [v["id"]])[0], is_live(v["clean"]))
            v["dupe"] = k in keys
            keys.append(k)
        return vids

    def _key(self, artist, title):
        return [videos.key(artist) or mvmove.ukey(artist), (song_keys(title, artist) or [""])[0], is_live(title)]

    def request(self, vids, by=None, batch=None, again=False):
        """Queue these videos ({id, title, artist, artists, duration, image, official}): {"queued", "already",
        "have", "states"}. One the artist's folder has (this song, this version) or one of the same song already
        waiting is skipped."""
        if not isinstance(vids, list) or not vids or len(vids) > 500:
            raise ytdl.DownloadError("Expected the videos to download (500 at most)")
        if not self.tools.ytdlp():
            raise ytdl.DownloadError("yt-dlp isn't installed yet: Settings › YouTube Music Downloads", 409)
        self.root()
        where = self._where()
        self._room(by, vids, "videos")          # (audit 18 Dec: ytdl.WAITING_MAX a person, refused past it)
        batch = str(batch)[:200] if isinstance(batch, str) and batch.strip() else None
        bid = int(self.now() * 1000) if batch else None
        with self.lock:
            waiting = [s.get("key") for s in self.states.values() if s.get("state") in BUSY and s.get("key")]
        queued = already = have = 0
        look, folders = self._look(), {}
        for v in vids:
            if not isinstance(v, dict) or not ytdl.VIDEO_ID.fullmatch(str(v.get("id") or "")):
                raise ytdl.DownloadError("Not a YouTube Music video")
            item = {"id": v["id"], "title": str(v.get("title") or "")[:300], "artist": str(v.get("artist") or "")[:300],
                    "artists": [str(x)[:300] for x in (v.get("artists") or [])[:20] if isinstance(x, str) and x]
                    if isinstance(v.get("artists"), list) else [],
                    "official": v.get("official") is True}
            if isinstance(v.get("duration"), int) and not isinstance(v["duration"], bool) and 0 <= v["duration"] < 10 ** 9:
                item["duration"] = v["duration"]
            if not item["title"]:
                raise ytdl.DownloadError("A video with no title")
            was = self.states.get(item["id"]) or {}
            if was.get("state") in BUSY:
                already += 1
                continue
            if was.get("state") == "finished" and was.get("file") and os.path.isfile(was["file"]) and not again:
                have += 1
                continue
            name, title = self.name_of(item, look)
            if self._have(name, title, where, folders):
                have += 1
                continue
            key = self._key(name, title)
            if key[1] and key in waiting:
                already += 1
                continue
            waiting.append(key)
            self._set(item["id"], "queued", song=item, title=title, artist=name, key=key, by=by, batch=batch,
                      batchId=bid, error=None, note=None, file=None)
            with self.lock:
                self.queue.append(item)
            queued += 1
        self.start()
        self.wake.set()
        return {"queued": queued, "already": already, "have": have,
                "states": self.states_for([v.get("id") for v in vids if isinstance(v, dict)])}

    def _fetch_video(self, v, quality, tmp):
        exe, deno, ff = self.tools.ytdlp(), self.tools.deno(), self.ffmpeg()
        if not exe:
            raise ytdl.DownloadError("yt-dlp isn't installed")
        if not ff:
            raise ytdl.DownloadError("ffmpeg isn't installed with this StormAmp")
        cmd = [exe, "--ignore-config", "--no-playlist", "--no-progress", "--no-mtime", "--no-cookies",
               "--no-cookies-from-browser", *formats(quality, ff), "--ffmpeg-location", ff,
               "-o", os.path.join(tmp, "video.%(ext)s")]
        if deno:
            cmd += ["--js-runtimes", "deno:" + deno]
        cmd += ["--", "https://www.youtube.com/watch?v=" + v["id"]]
        try:
            r = self.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=ytdl.RUN_LIMIT * 2,
                         creationflags=ytdl.NOWIN)
        except subprocess.TimeoutExpired:
            raise ytdl.DownloadError("yt-dlp took too long (30 minutes)", 504) from None
        got = [os.path.join(tmp, n) for n in os.listdir(tmp)
               if n.startswith("video.") and os.path.splitext(n)[1].lower() in VIDEO_EXT and not re.search(r"\.f\d+\.", n)]
        if r.returncode != 0 or not got:
            said = [ln for ln in (r.stderr or r.stdout or "").splitlines() if ln.strip()]
            why = said[-1].replace("ERROR: ", "") if said else "no reason given"
            if re.search(r"(?i)sign in to confirm your age|age.restricted|inappropriate for some users", why):
                why = "YouTube wants a sign-in for this one (age-restricted), and StormAmp never gives yt-dlp one"
            raise ytdl.DownloadError("yt-dlp: " + why[:300], 502)
        src = max(got, key=os.path.getsize)
        if os.path.splitext(src)[1].lower() == ".webm":       # (one file, no merge: made an .mkv, which Plex takes)
            out = os.path.join(tmp, "remux.mkv")
            r = self.run([ff, "-nostdin", "-v", "error", "-y", "-i", src, "-map", "0", "-c", "copy", out], capture_output=True,
                         text=True, encoding="utf-8", errors="replace", timeout=600, creationflags=ytdl.NOWIN)
            if r.returncode != 0 or not os.path.isfile(out):
                raise ytdl.DownloadError("ffmpeg couldn't make an .mkv of it", 500)
            src = out
        return src

    def one(self, v):
        vid = v["id"]
        cfg = self.settings()
        quality = cfg.get("video") if cfg.get("video") in QUALITIES else "h264"
        self._update_now()
        self._set(vid, "downloading", song=v)
        self.root()
        where = self._where()
        name, title = self.name_of(v)
        folder, base = self.mover.target({"artist": name, "title": title}, where=where)
        there = self._have(name, title, where)
        if there:
            self._set(vid, "finished", note="already in your music videos", file=there)
            return
        os.makedirs(self.work, exist_ok=True)
        tmp = tempfile.mkdtemp(prefix=vid + "-", dir=self.work)
        try:
            src = self._fetch_video(v, quality, tmp)
            self._set(vid, "tagging", song=v)
            p = self.probe(src)
            if not p.get("video") or (p.get("duration") or 0) < 5:
                raise ytdl.DownloadError("What yt-dlp saved doesn't look like a whole video", 502)
            ext = os.path.splitext(src)[1].lower()
            os.makedirs(folder, exist_ok=True)
            stem = mvmove.free_stem(folder, base, self.mover._taken)
            dest = os.path.join(folder, stem + ext)
            part = dest + ".part"               # (a name Plex doesn't take for a video, till it's whole)
            try:
                shutil.copyfile(src, part)
                if os.path.getsize(part) != os.path.getsize(src):
                    raise ytdl.DownloadError("The copy in the music videos folder came out a different size", 500)
                try:
                    ytdl._put(part, dest)
                except FileExistsError:
                    raise ytdl.DownloadError("A file of that name is already in the music videos folder, so it was left as it is", 409) from None
            finally:
                try:
                    os.remove(part)
                except OSError:
                    pass
            full = self.mover.write_nfo(dest, {"title": title, "artist": name})
            with self.mover.lock:               # (as Tidal's moves are noted: its .nfo is written again once the
                rec = {"from": "YouTube Music " + vid, "to": dest, "title": title, "artist": name, "at": self.now()}
                self.mover.state["moved"] = (self.mover.state["moved"] + [rec])[-300:]   # library has its album, mvmove.nfo_wanted)
                self.mover.save()
            self._set(vid, "finished", file=dest, note=None, error=None)
            self.log(f"YouTube Music video: saved {os.path.basename(dest)} ({p.get('video')}, {p.get('height') or '?'}p"
                     f"{', album ' + str(full.get('album')) if full.get('album') else ''})")
            try:
                self.refresh(name)
            except Exception as e:              # noqa: BLE001 (Plex finds it at its next look anyway)
                self.log(f"YouTube Music video: couldn't ask Plex to look: {e!r}")
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


def activity(downloaders, since, limit=40):
    """Activity's rows for the YouTube Music downloads (songs and videos): what's waiting or going, and what ended
    since `since`, newest first, each with who asked ("by") where it's known. A batch (an artist's videos, all at
    once) is one row: {"batch", "total", "done", "failed", "going", "state"}, its videos counted, so a long one's
    progress is right however many there are."""
    out, batches = [], {}
    for kind, d in downloaders:
        if d is None:
            continue
        with d.lock:
            items = list(d.states.items())
        cur = d.current["id"] if d.current else None
        for vid, s in items:
            st = s.get("state")
            if vid == cur and st == "queued":
                st = "downloading"
            if s.get("batchId"):
                b = batches.setdefault((kind, s["batchId"]), {"id": "b" + str(s["batchId"]), "kind": kind, "batch": s.get("batch") or "",
                                                              "by": s.get("by"), "total": 0, "done": 0, "failed": 0, "had": 0,
                                                              "going": None, "at": 0, "errors": []})
                b["total"] += 1
                b["at"] = max(b["at"], s.get("at") or 0)
                if st == "finished":
                    b["done"] += 1
                    b["had"] += bool(s.get("note"))
                elif st == "failed":
                    b["failed"] += 1
                    if len(b["errors"]) < 10:
                        b["errors"].append(f"{s.get('title') or vid}: {s.get('error') or 'failed'}")
                elif st in ("downloading", "tagging") or vid == cur:
                    b["going"] = s.get("title") or vid
                continue
            if st not in BUSY and (s.get("at") or 0) < since:
                continue
            out.append({"id": vid, "kind": kind, "state": st, "title": s.get("title") or "", "artist": s.get("artist") or "",
                        "error": s.get("error"), "note": s.get("note"), "at": s.get("at"), "by": s.get("by")})
    for b in batches.values():
        busy = b["done"] + b["failed"] < b["total"]
        if not busy and b["at"] < since:
            continue
        b["state"] = "downloading" if b["going"] else "queued" if busy else "failed" if b["failed"] and not b["done"] else "finished"
        out.append(b)
    out.sort(key=lambda x: (x["state"] not in BUSY, -(x["at"] or 0)))
    return out[:limit]
