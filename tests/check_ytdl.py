"""YouTube Music search and yt-dlp downloads (ytmfind.py, ytdl.py, app.py's grants), all offline: a stand-in
for ytmusicapi, a stand-in yt-dlp (it makes its "download" with ffmpeg), stand-in GitHub releases, and the real
ffmpeg for the tagging. Nothing here reaches YouTube or GitHub. Run: python tests\\check_ytdl.py"""
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import zipfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # (_isolate: the bundled Python leaves this folder off)
import _isolate  # noqa: E402,F401  (before app: a temp data folder, no Plex)
import ytdl  # noqa: E402
import ytmfind  # noqa: E402
from mvmove import tool  # noqa: E402

FF, FP = tool("ffmpeg"), tool("ffprobe")
fails = 0


def check(ok, what):
    global fails
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails += 1


TMP = tempfile.mkdtemp(prefix="check-ytdl-")
VID, VID2, VID3 = "abcDEF12345", "zyx_9876-QW", "agegate0001"
ALB = "MPREb_TestAlbum01"


# ---------------------------------------------------------------- ytmfind
class FakeApi:
    def __init__(self):
        self.calls = []

    def search(self, q, filter=None, limit=None):
        self.calls.append(("search", q, filter))
        if filter == "songs":
            return [{"videoId": VID, "title": "Song One", "artists": [{"name": "Band"}, {"name": "Guest"}],
                     "album": {"name": "First Album", "id": ALB}, "duration": "3:25", "isExplicit": True,
                     "thumbnails": [{"url": "https://lh3.googleusercontent.com/abc=w60-h60-l90-rj", "width": 60},
                                    {"url": "https://lh3.googleusercontent.com/abc=w120-h120-l90-rj", "width": 120}]},
                    {"videoId": "bad id!", "title": "Not one"},
                    {"videoId": VID2, "title": "Single", "artists": [{"name": "Solo"}], "duration_seconds": 61}]
        return [{"browseId": ALB, "title": "First Album", "artists": [{"name": "Band"}], "year": "2019", "type": "Album",
                 "thumbnails": [{"url": "https://lh3.googleusercontent.com/alb=w226-h226-l90-rj", "width": 226}]},
                {"browseId": "UCnotAnAlbum", "title": "An artist"}]

    def get_album(self, aid):
        self.calls.append(("album", aid))
        return {"title": "First Album", "artists": [{"name": "Band"}], "year": "2019", "type": "Album",
                "thumbnails": [{"url": "https://lh3.googleusercontent.com/alb=w544-h544-l90-rj", "width": 544}],
                "tracks": [{"videoId": "intro000001", "title": "Intro", "artists": [{"name": "Band"}], "duration": "0:40", "trackNumber": 1},
                           {"videoId": VID, "title": "Song One", "artists": [{"name": "Band"}, {"name": "Guest"}], "duration": "3:25",
                            "trackNumber": 2},
                           {"videoId": "gone0000001", "title": "Gone", "isAvailable": False, "trackNumber": 3}]}


api = FakeApi()
F = ytmfind.Finder(api)
r = F.search("band song")
check([s["id"] for s in r["songs"]] == [VID, VID2], "search: songs with a proper videoId only")
s1 = r["songs"][0]
check(s1["artist"] == "Band, Guest" and s1["album"] == "First Album" and s1["albumId"] == ALB and s1["duration"] == 205000,
      "search: a song's artist, album and length")
check(s1["image"] == "https://lh3.googleusercontent.com/abc=w544-h544-l90-rj", "search: the biggest cover, asked for at 544")
check([a["id"] for a in r["albums"]] == [ALB] and r["albums"][0]["year"] == 2019, "search: albums by browseId only, with year")
n = len(api.calls)
F.search("Band Song")
check(len(api.calls) == n, "search: asked again soon, the same answer without asking YouTube Music")
check(F.search("a") == {"songs": [], "albums": []}, "search: one letter isn't searched")
a = F.album(ALB)
check([t["number"] for t in a["tracks"]] == [1, 2] and all(t["year"] == 2019 for t in a["tracks"]),
      "album: its songs numbered, the unavailable one left out")
try:
    F.album("../etc")
    check(False, "album: a made-up id refused")
except ytmfind.FindError as e:
    check(e.status == 400, "album: a made-up id refused")
d = F.details(s1)
check(d["number"] == 2 and d["year"] == 2019 and d["albumArtist"] == "Band" and d["albumTracks"] == 2,
      "details: number, year, album artist and count from the album")
d2 = F.details(r["songs"][1])
check("number" not in d2 and d2["title"] == "Single", "details: a song with no album stays as it was")


d3 = F.details({**s1, "id": "otherVideo1", "title": "Song one!"})
check(d3.get("number") == 2, "details: the album's own video of the song (another id) found by title and length")
d4 = F.details({**s1, "id": "otherVideo1", "duration": 100000})
check("number" not in d4, "details: same title but another length isn't taken for it")

# an artist's own (their page in the library, 4 Dec 2026): only what names them, asked for more
ar = F.artist("band")
check([x["id"] for x in ar["songs"]] == [VID] and [x["id"] for x in ar["albums"]] == [ALB],
      "artist: only the songs and albums naming them (any case), Solo's single left out")
check(api.calls[-1][1] == "band" and api.calls[-2][2] == "songs", "artist: searched by their name")
check(F.artist("  ") == {"songs": [], "albums": []}, "artist: no name, nothing asked")


class Broken:
    def search(self, *a, **k):
        raise ConnectionError("cookie=SECRETVALUE")


try:
    ytmfind.Finder(Broken()).search("anything")
    check(False, "search: YouTube Music failing is said plainly")
except ytmfind.FindError as e:
    check("SECRETVALUE" not in str(e) and e.status == 502, "search: YouTube Music failing is said plainly (its error text isn't passed on)")

# ---------------------------------------------------------------- names and places
root = os.path.join(TMP, "Music")
check(ytdl.safe('AC/DC: "Live" <1991>?. ') == "AC_DC_ _Live_ _1991__", "safe: no characters Windows refuses, no dot at the end")
p = ytdl.place(root, {**d, "id": VID}, "opus")
check(p == os.path.join(root, "Band", "[2019] First Album", "02. Song One.opus"), "place: Artist\\[Year] Album\\NN. Title (Tidarr's way)")
p2 = ytdl.place(root, {"id": VID2, "title": "Single", "artist": "Solo"}, "m4a")
check(p2 == os.path.join(root, "Solo", "Single", "Single.m4a"), "place: a song with no album is its own single")
tags = ytdl.tags_of({**d, "id": VID})
check(tags["track"] == "2/2" and tags["album_artist"] == "Band" and tags["date"] == "2019" and VID in tags["comment"],
      "tags: track n/total, album artist, year, and where it came from")

# ---------------------------------------------------------------- tools: fetched and checked
EXE = b"MZ fake yt-dlp"
DENO_ZIP = io.BytesIO()
with zipfile.ZipFile(DENO_ZIP, "w") as z:
    z.writestr(ytdl.DENO_EXE, b"MZ fake deno")
DENO_ZIP = DENO_ZIP.getvalue()
REL = {ytdl.YTDLP_REL + ytdl.YTDLP_ASSET: EXE,
       ytdl.YTDLP_REL + "SHA2-256SUMS": (f"{hashlib.sha256(b'other').hexdigest()}  yt-dlp.tar.gz\n"
                                         f"{hashlib.sha256(EXE).hexdigest()}  {ytdl.YTDLP_ASSET}\n").encode(),
       ytdl.DENO_REL + ytdl.DENO_ASSET: DENO_ZIP,
       # (Deno's are PowerShell's Get-FileHash tables)
       ytdl.DENO_REL + ytdl.DENO_ASSET + ".sha256sum": (f"\r\nAlgorithm       Hash      Path\r\n---------       ----      ----\r\n"
                                                        f"SHA256          {hashlib.sha256(DENO_ZIP).hexdigest().upper()}   D:\\a\\{ytdl.DENO_ASSET}\r\n").encode()}
asked = []


def fetch(u):
    asked.append(u)
    return REL[u]


tools_dir = os.path.join(TMP, "tools")
T = ytdl.Tools(tools_dir, fetch=fetch)
check(T.ytdlp() is None and T.deno() is None, "tools: none to begin with")
T.install("ytdlp")
T.install("deno")
check(open(T.ytdlp(), "rb").read() == EXE and open(T.deno(), "rb").read() == b"MZ fake deno",
      "tools: yt-dlp and Deno (from its zip) kept once their SHA-256 matched")
check(all(u.startswith("https://github.com/yt-dlp/yt-dlp/releases/") or u.startswith("https://github.com/denoland/deno/releases/") for u in asked),
      "tools: fetched only from their own GitHub releases")
REL[ytdl.YTDLP_REL + ytdl.YTDLP_ASSET] = b"MZ tampered"
try:
    T.install("ytdlp")
    check(False, "tools: one that doesn't match its SHA-256 is refused")
except ytdl.DownloadError:
    check(open(T.ytdlp(), "rb").read() == EXE, "tools: one that doesn't match its SHA-256 is refused, the one there kept")
REL[ytdl.YTDLP_REL + ytdl.YTDLP_ASSET] = EXE

# ---------------------------------------------------------------- downloading, with a stand-in yt-dlp
SRC = {}
for ext, codec in (("opus", "libopus"), ("m4a", "aac")):
    SRC[ext] = os.path.join(TMP, "src." + ext)
    subprocess.run([FF, "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
                    "-c:a", codec, "-metadata", "title=YouTube's own title", SRC[ext]], check=True)
COVER = os.path.join(TMP, "cover.jpg")
subprocess.run([FF, "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=64x64:d=0.04", "-frames:v", "1", COVER], check=True)
seen_cmds, mode = [], {"ext": "opus", "fail": None}


def run(cmd, **k):
    if cmd and cmd[0] == T.ytdlp():
        seen_cmds.append(cmd)
        if "--update-to" in cmd:
            return subprocess.CompletedProcess(cmd, 0, "yt-dlp is up to date (nightly@2026.11.27)\n", "")
        if mode["fail"]:
            return subprocess.CompletedProcess(cmd, 1, "", "WARNING: x\nERROR: [youtube] agegate0001: " + mode["fail"] + "\n")
        out = cmd[cmd.index("-o") + 1]
        ext = "flac" if cmd[cmd.index("--audio-format") + 1] == "flac" else mode["ext"]
        if ext == "flac":
            subprocess.run([FF, "-nostdin", "-v", "error", "-y", "-i", SRC["opus"], out.replace("%(ext)s", "flac")], check=True)
        else:
            shutil.copy(SRC[ext], out.replace("%(ext)s", ext))
        return subprocess.CompletedProcess(cmd, 0, "", "")
    return subprocess.run(cmd, **k)


def probe(path):
    r = subprocess.run([FP, "-v", "error", "-show_entries", "format_tags:stream_tags:stream=codec_type,codec_name:stream_disposition=attached_pic",
                        "-of", "json", path], capture_output=True, text=True, encoding="utf-8", check=True)
    j = json.loads(r.stdout)
    tags = {k.lower(): v for k, v in (j.get("format", {}).get("tags") or {}).items()}
    for s in j.get("streams", []):
        tags.update({k.lower(): v for k, v in (s.get("tags") or {}).items()})
    return tags, j.get("streams", [])


T.run = run              # (its update goes to the stand-in too)


cfg = {"format": "original", "channel": "nightly"}
refreshed = []
D = ytdl.Downloader(os.path.join(TMP, "ytdl.json"), T, lambda: cfg, lambda: root, F.details, lambda: FF,
                    lambda u: open(COVER, "rb").read(), refreshed.append, work=os.path.join(TMP, "work"),
                    log=lambda m: None, run=run)
song = dict(s1)
D.one(song)
want = os.path.join(root, "Band", "[2019] First Album", "02. Song One.opus")
check(os.path.isfile(want) and D.state_of(VID)["state"] == "finished", "download: an Opus song saved where Tidarr would put it")
cmd = next(c for c in seen_cmds if "-o" in c)
check("--no-cookies" in cmd and "--no-cookies-from-browser" in cmd and not any(c in ("--cookies", "--username", "--password") for c in cmd),
      "download: yt-dlp is never given a sign-in or cookies")
check(cmd[-1] == f"https://music.youtube.com/watch?v={VID}" and cmd[-2] == "--" and "bestaudio" in cmd[cmd.index("-f") + 1]
      and cmd[cmd.index("--audio-format") + 1] == "best" and cmd[cmd.index("--js-runtimes") + 1] == "deno:" + T.deno(),
      "download: best audio, kept as it is, with Deno, the song's address last")
check(any("--update-to" in c and "nightly" in c for c in seen_cmds), "download: yt-dlp updated (nightly) before the batch")
tg, streams = probe(want)
check(tg.get("title") == "Song One" and tg.get("artist") == "Band, Guest" and tg.get("album") == "First Album"
      and tg.get("album_artist", tg.get("albumartist")) == "Band" and tg.get("date") == "2019" and tg.get("track", tg.get("tracknumber")) == "2/2",
      "download: Opus tagged from YouTube Music (title, artists, album, album artist, year, number)")
check(any(s.get("codec_type") == "video" and s.get("disposition", {}).get("attached_pic") for s in streams),
      "download: Opus has its cover (METADATA_BLOCK_PICTURE, which ffprobe reads as the cover)")
check(os.path.isfile(os.path.join(os.path.dirname(want), "cover.jpg")), "download: cover.jpg in the album folder")
check(refreshed == [want], "download: Plex asked to look at it")
check(not os.listdir(os.path.join(TMP, "work")), "download: nothing left in the work folder")

# the same song again: left alone
seen_cmds.clear()
D.request([song], again=True)
D.one(D.queue.popleft())
check(not any("-o" in c for c in seen_cmds) and D.state_of(VID)["note"] == "already in the music folder",
      "download: one already in the music folder is left alone")

# m4a, and FLAC
mode["ext"] = "m4a"
D.one({**r["songs"][1], "image": "https://lh3.googleusercontent.com/s=w1-h1"})
m4a = os.path.join(root, "Solo", "Single", "Single.m4a")
tg, streams = probe(m4a)
check(os.path.isfile(m4a) and tg.get("title") == "Single" and any(s.get("codec_type") == "video" and s.get("disposition", {}).get("attached_pic") for s in streams),
      "download: an .m4a tagged, with its cover attached")
cfg["format"] = "flac"
D.one({"id": "flac0000001", "title": "Lossless", "artist": "Solo", "image": "https://lh3.googleusercontent.com/x=w1-h1"})
fl = os.path.join(root, "Solo", "Lossless", "Lossless.flac")
check(os.path.isfile(fl) and probe(fl)[0].get("title") == "Lossless", "download: FLAC when the owner chose it")
cfg["format"] = "original"

# age-restricted: said plainly, never "sign in"
mode["fail"] = "Sign in to confirm your age. This video may be inappropriate for some users."
try:
    D.one({"id": VID3, "title": "Age Gated", "artist": "Band"})
    check(False, "download: an age-restricted song fails, saying why")
except ytdl.DownloadError as e:
    check("age-restricted" in str(e) and "no spare account" in str(e), "download: an age-restricted song fails, saying why")
# every other refusal it knows: said plainly, with none of yt-dlp's own advice (30 Dec 2026)
for told, want in (("Sign in to confirm you\ufffdre not a bot. This helps protect our community. Use --cookies-from-browser or --cookies", "refusing downloads"),
                   ("Unable to download API page: HTTP Error 429: Too Many Requests", "asked for too much"),
                   ("Join this channel to get access to members-only content like this video", "paying members"),
                   ("Private video. Sign in if you've been granted access to this video", "is private"),
                   ("The uploader has not made this video available in your country", "in your country")):
    mode["fail"] = told
    try:
        D.one({"id": VID3, "title": "Refused", "artist": "Band"})
        check(False, "download: refused, said plainly: " + want)
    except ytdl.DownloadError as e:
        check(want in str(e) and "cookies" not in str(e) and "yt-dlp:" not in str(e), "download: refused, said plainly: " + want)
mode["fail"] = "Something nobody has seen before"
try:
    D.one({"id": VID3, "title": "Refused", "artist": "Band"})
    check(False, "download: an unknown failure keeps yt-dlp's own words")
except ytdl.DownloadError as e:
    check(str(e).startswith("yt-dlp: ") and "nobody has seen" in str(e), "download: an unknown failure keeps yt-dlp's own words")
mode["fail"] = None

# requests: checked, queued once, kept over a restart
try:
    D.request([{"id": "../../etc"}])
    check(False, "request: not a videoId, refused")
except ytdl.DownloadError:
    check(True, "request: not a videoId, refused")
D2 = ytdl.Downloader(os.path.join(TMP, "ytdl2.json"), T, lambda: cfg, lambda: root, F.details, lambda: FF,
                     lambda u: None, log=lambda m: None, run=run, work=os.path.join(TMP, "work2"))
D2.thread = "not started"            # (no worker: the queue is looked at as it is)
r1 = D2.request([{"id": "queued00001", "title": "Later"}, {"id": "queued00001", "title": "Later"}])
check(r1["queued"] == 1 and r1["already"] == 1 and len(D2.queue) == 1, "request: the same song twice is queued once")
D3 = ytdl.Downloader(os.path.join(TMP, "ytdl2.json"), T, lambda: cfg, lambda: root, F.details, lambda: FF,
                     lambda u: None, log=lambda m: None, run=run)
check([s["id"] for s in D3.queue] == ["queued00001"], "request: one waiting when StormAmp restarts waits again")
gone = ytdl.Tools(os.path.join(TMP, "none"))
D4 = ytdl.Downloader(os.path.join(TMP, "ytdl4.json"), gone, lambda: cfg, lambda: root, F.details, lambda: FF, lambda u: None, log=lambda m: None)
try:
    D4.request([{"id": VID}])
    check(False, "request: with no yt-dlp, said so")
except ytdl.DownloadError as e:
    check(e.status == 409 and "yt-dlp" in str(e), "request: with no yt-dlp, said so")

# audit 2026-11-29: what the page sends never moves a file out of the music folder, a song whose file has gone is
# downloaded again, nothing half-made is left in the album, and a failure is said without the server's folders
check(ytdl.year_of("2019") == 2019 and ytdl.year_of(2019) == 2019 and ytdl.year_of("20190") is None
      and ytdl.year_of(True) is None and ytdl.year_of("x/../../y") is None and ytdl.year_of(999) is None,
      "year: a whole number from 1000 to 2999, or nothing")
for bad in ("x/../../../../out", "1]\\..\\..\\..\\out", "2019/../..", ["2019"], 2019.5):
    got = ytdl.place(root, {**d, "id": VID, "year": bad}, "opus")
    check(got == os.path.join(root, "Band", "First Album", "02. Song One.opus"), f"place: a year of {bad!r} names no folder")
check("date" not in ytdl.tags_of({**d, "id": VID, "year": "x/../y"}), "tags: no year that isn't one")
D6 = ytdl.Downloader(os.path.join(TMP, "ytdl6.json"), T, lambda: cfg, lambda: root, F.details, lambda: FF,
                     lambda u: None, log=lambda m: None, run=run, work=os.path.join(TMP, "work6"))
D6.thread = "not started"
D6.request([{"id": "yeartest001", "title": "Y", "year": "1]\\..\\..\\x", "albumArtist": ["..\\a"], "artists": "abc", "number": "3",
             "albumTracks": True}, {"id": "yeartest002", "title": "Z", "year": "2001", "artists": ["A", 5, "B"], "number": 4}])
q1, q2 = D6.queue
check(not any(k in q1 for k in ("year", "artists", "number", "albumTracks", "albumArtist")), "request: details of the wrong kind are dropped")
check(q2["year"] == 2001 and q2["artists"] == ["A", "B"] and q2["number"] == 4, "request: good details are kept")
kept = os.path.join(TMP, "kept.opus")
shutil.copy(SRC["opus"], kept)
with open(os.path.join(TMP, "ytdl7.json"), "w", encoding="utf-8") as f:
    json.dump({"finishd0001": {"state": "finished", "file": kept, "at": 1}}, f)
looked = []
D7 = ytdl.Downloader(os.path.join(TMP, "ytdl7.json"), T, lambda: cfg, lambda: root, F.details, lambda: FF,
                     lambda u: None, looked.append, log=lambda m: None, run=run, work=os.path.join(TMP, "work7"))
D7.thread = "not started"
r7 = D7.request([{"id": "finishd0001", "title": "Kept"}])
check(r7["already"] == 1 and not D7.queue and not looked, "request: one downloaded before, its file still there, is left")
D7.request([{"id": "finishd0001", "title": "Kept"}], look=True)
check(looked == [kept] and not D7.queue, "request: asked to look, Plex is shown that file again")
os.remove(kept)
r7 = D7.request([{"id": "finishd0001", "title": "Kept"}])
check(r7["queued"] == 1 and len(D7.queue) == 1, "request: one downloaded before whose file has gone is downloaded again")
os.makedirs(os.path.join(TMP, "work8", "abcdefghijk-left"))
os.makedirs(os.path.join(TMP, "work8", "not-a-download"))
ytdl.Downloader(os.path.join(TMP, "ytdl8.json"), T, lambda: cfg, lambda: root, F.details, lambda: FF, lambda u: None,
                log=lambda m: None, run=run, work=os.path.join(TMP, "work8"))
check(os.listdir(os.path.join(TMP, "work8")) == ["not-a-download"], "start: work folders a stopped download left are cleared")


def slow(cmd, **k):
    open(cmd[-1], "wb").write(b"half")
    raise subprocess.TimeoutExpired(cmd, 300)


album8 = os.path.join(TMP, "Music8", "Band", "Album")
os.makedirs(album8)
try:
    ytdl.tag(FF, SRC["opus"], os.path.join(album8, "01. Slow.opus"), {"id": VID, "title": "Slow"}, run=slow)
    check(False, "tag: ffmpeg out of time is a failure")
except ytdl.DownloadError as e:
    check(e.status == 504 and not os.listdir(album8), "tag: ffmpeg out of time leaves nothing in the album")
ytdl.tag(FF, SRC["opus"], os.path.join(album8, "01. Fine.opus"), {"id": VID, "title": "Fine"})
check(os.listdir(album8) == ["01. Fine.opus"], "tag: only the finished song is in the album")
said = ytdl.plain_error(ytdl.DownloadError("ffmpeg couldn't tag it: M:\\Music\\Band\\Album\\01. X.opus.part: Invalid data"), "M:\\Music", TMP)
check("M:\\" not in said and "Invalid data" in said, "failure: said without the music folder")
said = ytdl.plain_error(OSError(28, "No space left on device", "M:\\Music\\Band\\x.opus"), "M:\\Music")
check(said == "Couldn't save it: No space left on device", "failure: a disk error without its path")
check("B:\\" not in ytdl.plain_error(KeyError("B:\\secret")), "failure: anything else is only said to be in the log")
said = ytdl.plain_error(ytdl.DownloadError("yt-dlp: unable to open M:/Music/Band/x.opus and D:\\\\Other Folder\\\\y.part or \\\\nas\\share\\z.tmp: denied"), "M:\\Music")
check(not any(x in said for x in ("M:", "D:", "nas", "Other Folder")) and "denied" in said and "z.tmp" in said,
      "failure: a folder spelt another way, or another one altogether, isn't said either")
said = ytdl.plain_error(ytdl.DownloadError("yt-dlp: Stream: album: see https://github.com/yt-dlp/yt-dlp/wiki/FAQ and docs/foo"), "M:\\", "M:\\Music")
check(said == "yt-dlp: Stream: album: see https://github.com/yt-dlp/yt-dlp/wiki/FAQ and docs/foo",
      "failure: web addresses and ordinary words are left as they are (a music folder that's a whole drive too)")
said = ytdl.plain_error(ytdl.DownloadError("unable to open M:/Music/Band/x.opus or D:/Other/y.part or //nas/music/z.tmp at 16:9"), "M:\\")
check(said == "unable to open x.opus or y.part or z.tmp at 16:9", "failure: a folder spelt with forward slashes isn't said (a whole-drive music folder too)")
# (audit 2026-11-30, 17: folders with spaces in their names were left, and ordinary text with slashes was eaten)
for was_, now_ in (("open M:/My Music/Some Band/x.opus: denied", "open x.opus: denied"),
                   ("open //nas/my share/Band/x.opus failed", "open x.opus failed"),
                   ("denied: 'M:/My Music/Guns N' Roses/01. My Song.opus.part'", "denied: '01. My Song.opus.part'"),
                   ("M:/Music/R.E.M. Live/Vol.2 Stuff/x.opus", "x.opus"),
                   ('can\'t write to "M:/My Music/Some Band/" now', 'can\'t write to "" now'),
                   ("can't write to M:/Music/Band/ now", "can't write to  now"),
                   # (the review of that, 30 Nov: a folder with no file's name after it and no quotes round it kept
                   # its folders, and a share after "(" or "=" kept its server's name, which it hadn't before)
                   ("unable to create directory M:/My Music/Some Band/New Album", "unable to create directory New Album"),
                   ("open M:/My Music/Dr. Dre/2001/track: denied", "open track: denied"),
                   ("denied: 'M:/My Music/Some Band/Some Album/01 Song' (no extension)", "denied: '01 Song' (no extension)"),
                   ("at //nas/my share/Band/Album (2001)/x", "at x"),
                   ("(//nas/my share/Band/x.opus)", "(x.opus)"), ("path=//nas/my share/Band/x.opus", "path=x.opus"),
                   ("moved to m:/music/Some Band Name/Album.Name.2001/", "moved to "),
                   # (the second review, 30 Nov: a share with no file's name, straight after a bracket, "=", a comma,
                   # a backtick or a colon, was shown whole)
                   ("(//nas/my share/Some Band/New Album)", "(New Album)"),
                   ("path=//nas/my share/Some Band/New Album", "path=New Album"),
                   ("[//nas/my share/Some Band/New Album]", "[New Album]"), ("<//nas/my share/Band/New Album>", "<New Album>"),
                   ("in `//nas/my share/Band/New Album`", "in `New Album`"), ("a,//nas/my share/Band/New Album", "a,New Album"),
                   ("]://nas/my share/Band/New Album", "]:New Album"), ("[//nas/my share/Band/x.opus]", "[x.opus]")):
    check(ytdl.plain_error(ytdl.DownloadError(was_)) == now_, f"failure: no folder is said in {was_!r}")
for same_ in ("see (//comments/here/now) ok", "<a href=//cdn.site/a/b.js>", "format 1080p:/best", "<img SRC=//cdn.site/a/b.png>",
              "x=//a/b/c", "<a href=//cdn.site/a b/c>", "https://example.com/a b/c d", "file://nas/my share/Band/New Album",
              "bv*+ba/b at https://example.com/a b/c.html", "ratio 16:9, 3/4 done"):
    check(ytdl.plain_error(ytdl.DownloadError(same_)) == same_, f"failure: ordinary text is left as it is: {same_!r}")
for r_, ok_ in (("\\\\nas\\share", True), ("\\\\nas\\share\\", True), ("M:\\", True), ("M:\\Music", True)):
    try:
        got_ = ytdl.place(r_, {**d, "id": VID}, "opus").startswith(r_.rstrip("\\") + "\\Band\\")
    except ytdl.DownloadError:
        got_ = False
    check(got_ == ok_, f"place: a music folder of {r_!r} is one to save in")
_safe = ytdl.safe
ytdl.safe = lambda name, limit=120, reserved=True: str(name)
try:
    ytdl.place(root, {**d, "id": VID, "year": None, "album": "..\\..\\..\\..\\out"}, "opus")
    check(False, "place: a path that would leave the music folder is refused")
except ytdl.DownloadError:
    check(True, "place: a path that would leave the music folder is refused")
ytdl.safe = _safe

# audit 2026-12-11 M1: a file whose name differs only in letter case is "already there", and tag() never replaces one
rootc = os.path.join(TMP, "MusicCase")
albumc = os.path.join(rootc, "Band", "[2019] First Album")
os.makedirs(albumc)
with open(os.path.join(albumc, "02. SONG ONE.flac"), "wb") as f:
    f.write(b"the owner's own file")
Dc = ytdl.Downloader(os.path.join(TMP, "ytdlc.json"), T, lambda: cfg, lambda: rootc, F.details, lambda: FF,
                     lambda u: None, log=lambda m: None, run=run, work=os.path.join(TMP, "workc"))
cfg["format"] = "flac"
Dc.one(dict(s1))
cfg["format"] = "original"
check(os.listdir(albumc) == ["02. SONG ONE.flac"] and open(os.path.join(albumc, "02. SONG ONE.flac"), "rb").read() == b"the owner's own file"
      and Dc.state_of(VID)["note"] == "already in the music folder",
      "already there: a file whose name differs only in letter case is left as it is")
with open(os.path.join(album8, "01. Keep.opus"), "wb") as f:
    f.write(b"keep me")
try:
    ytdl.tag(FF, SRC["opus"], os.path.join(album8, "01. Keep.opus"), {"id": VID, "title": "Keep"})
    check(False, "tag: a file already at the destination is never replaced")
except ytdl.DownloadError as e:
    check(e.status == 409 and open(os.path.join(album8, "01. Keep.opus"), "rb").read() == b"keep me"
          and not any(n.endswith(".part") for n in os.listdir(album8)), "tag: a file already at the destination is never replaced")
tagged = []
ytdl._put_was = ytdl._put


def _late(part, dest):              # (one that lands while ffmpeg runs: still never replaced)
    with open(dest, "wb") as f:
        f.write(b"landed meanwhile")
    tagged.append(dest)
    return ytdl._put_was(part, dest)


ytdl._put = _late
try:
    ytdl.tag(FF, SRC["opus"], os.path.join(album8, "01. Late.opus"), {"id": VID, "title": "Late"})
    check(False, "tag: one that lands while it's tagged is never replaced")
except ytdl.DownloadError as e:
    check(e.status == 409 and open(os.path.join(album8, "01. Late.opus"), "rb").read() == b"landed meanwhile"
          and not any(n.endswith(".part") for n in os.listdir(album8)), "tag: one that lands while it's tagged is never replaced")
ytdl._put = ytdl._put_was

# audit 2026-12-11 M2: a state file that can't be written never ends the download thread
with open(os.path.join(TMP, "notafolder"), "w") as f:
    f.write("x")
said_m2 = []
Dm = ytdl.Downloader(os.path.join(TMP, "notafolder", "ytdl.json"), T, lambda: cfg, lambda: os.path.join(TMP, "MusicM2"), F.details,
                     lambda: FF, lambda u: None, log=said_m2.append, run=run, work=os.path.join(TMP, "workm2"))
for sid, title in (("savefail001", "First"), ("savefail002", "Second")):
    Dm.request([{"id": sid, "title": title, "artist": "Solo"}])
    for _ in range(100):
        if (Dm.state_of(sid) or {}).get("state") in ("finished", "failed"):
            break
        time.sleep(0.1)
    check((Dm.state_of(sid) or {}).get("state") == "finished" and Dm.thread.is_alive(),
          f"state file can't be written: {title.lower()} song still downloaded, the thread still going")
check(any("couldn't save" in m for m in said_m2), "state file can't be written: said in the log")
Dd = ytdl.Downloader(os.path.join(TMP, "ytdld.json"), T, lambda: cfg, lambda: root, F.details, lambda: FF,
                     lambda u: None, log=lambda m: None, run=run, work=os.path.join(TMP, "workd"))
Dd.thread = threading.Thread(target=lambda: None)
Dd.thread.start()
Dd.thread.join()
Dd.start()
check(Dd.thread.is_alive(), "start: a download thread that has stopped is replaced")

# audit 2026-12-11 L3: running out of time stops the whole process tree, not just the program started
flag = os.path.join(TMP, "grandchild-ran")
kid = ("import subprocess, sys, time; subprocess.Popen([sys.executable, '-c', "
       "'import sys, time; time.sleep(6); open(sys.argv[1], \"w\").write(\"x\")', sys.argv[1]]); time.sleep(30)")
t0 = time.time()
try:
    ytdl.run_tree([sys.executable, "-c", kid, flag], capture_output=True, text=True, timeout=2)
    check(False, "time limit: a stuck download is stopped")
except subprocess.TimeoutExpired:
    took = time.time() - t0
    time.sleep(max(0, 7.5 - took))
    check(took < 5 and not os.path.exists(flag), f"time limit: the program and what it started are stopped ({took:.1f} s)")
r_ok = ytdl.run_tree([sys.executable, "-c", "print('hi')"], capture_output=True, text=True, timeout=30)
check(r_ok.returncode == 0 and r_ok.stdout.strip() == "hi", "time limit: one in time runs as subprocess.run would")

# the worker thread, end to end
mode["ext"] = "opus"
D5 = ytdl.Downloader(os.path.join(TMP, "ytdl5.json"), T, lambda: cfg, lambda: os.path.join(TMP, "Music5"), F.details, lambda: FF,
                     lambda u: None, log=lambda m: None, run=run, work=os.path.join(TMP, "work5"))
D5.request([dict(s1)])
for _ in range(100):
    if (D5.state_of(VID) or {}).get("state") in ("finished", "failed"):
        break
    time.sleep(0.1)
check((D5.state_of(VID) or {}).get("state") == "finished", "worker: a requested song is downloaded in the background")

# ---------------------------------------------------------------- app.py: grants and headers
import app  # noqa: E402

check("ytm.search" in app.GRANTS and "ytm.download" in app.GRANTS, "app: Search and Download grants for YouTube Music")
check("https://www.youtube-nocookie.com" in app.SECURITY_HEADERS["Content-Security-Policy"].split("frame-src", 1)[1].split(";")[0],
      "app: YouTube's player may be framed (its no-cookie address only)")
names = {r[2] for r in app.API_ROUTES}
check({"_api_ytmfind", "_api_ytdl"} <= names, "app: the routes are there")
orig = (app.ticked, app.users.name)
app.ticked = lambda uid: {"ytm.download"}
app.users.name = lambda uid: "Someone"
check("ytm.download" not in app.grants_of("someone"), "app: Download without Search does nothing")
app.ticked = lambda uid: {"ytm.search", "ytm.download"}
check({"ytm.search", "ytm.download"} <= app.grants_of("someone"), "app: Download with Search")
app.ticked, app.users.name = orig
check(app.ytdl_settings() == {"format": "original", "channel": "nightly", "folder": None, "video": "h264"},
      "app: downloads keep the original format by default, yt-dlp on its nightly channel")

# (audit 18 Dec) Windows' device names as an artist's, album's or song's name: made names it takes
for raw, want in (("CON", "CON_"), ("nul", "nul_"), ("Aux", "Aux_"), ("PRN", "PRN_"), ("COM1", "COM1_"), ("lpt9", "lpt9_"),
                  ("NUL.flac", "NUL_.flac"), ("con.tar.gz", "con_.tar.gz"), ("CON .txt", "CON_.txt"), ("CON.", "CON_"),
                  ("CONIN$", "CONIN$_"), ("COM0", "COM0"), ("COM10", "COM10"), ("CONCERT", "CONCERT"), ("Nulls", "Nulls"),
                  ("01. CON", "01. CON"), ("LPT", "LPT"), ("The CON", "The CON")):
    check(ytdl.safe(raw) == want, f"safe: {raw!r} is {want!r} (got {ytdl.safe(raw)!r})")
RES = os.path.join(TMP, "MusicReserved")
dest = ytdl.place(RES, {"id": "x", "albumArtist": "AUX", "album": "NUL", "title": "CON", "year": 2001}, "m4a")
check(os.path.relpath(dest, RES).replace("\\", "/") == "AUX_/[2001] NUL/CON_.m4a", f"place: an artist AUX, album NUL, song CON (got {os.path.relpath(dest, RES)})")
if ytdl.WINDOWS:
    os.makedirs(os.path.dirname(dest))
    with open(dest, "wb") as f:
        f.write(b"x")
    check(os.path.isfile(dest) and os.listdir(os.path.dirname(dest)) == ["CON_.m4a"], "place: ...and Windows makes a real file of it")

# (audit 18 Dec) a cap on what one person has waiting, and nothing waiting ever dropped from the saved states
DC = ytdl.Downloader(os.path.join(TMP, "ytdlcap.json"), T, lambda: cfg, lambda: root, F.details, lambda: FF,
                     lambda u: None, log=lambda m: None, run=run)
DC.start = lambda: None
was_max, was_keep = ytdl.WAITING_MAX, ytdl.KEEP_STATES
ytdl.WAITING_MAX, ytdl.KEEP_STATES = 5, 6
song = lambda i, p="cap": {"id": f"{p}{i:08d}"[:11], "title": f"Song {i}", "artist": "Band"}
r = DC.request([song(i) for i in range(4)], by="plex:1")
check(r["queued"] == 4, "cap: four of five waiting")
try:
    DC.request([song(i) for i in range(4, 6)], by="plex:1")
    check(False, "cap: a request past it is refused")
except ytdl.DownloadError as e:
    check(e.status == 409 and "4 songs waiting" in str(e) and "5 is the most" in str(e)
          and DC.state_of(song(4)["id"]) is None and len(DC.queue) == 4, f"cap: a request past it is refused whole, saying why ({e})")
r = DC.request([song(i) for i in range(0, 5)], by="plex:1")
check(r["queued"] == 1 and r["already"] == 4, "cap: ones waiting already aren't counted twice (up to the cap is fine)")
r = DC.request([song(i, "oth") for i in range(5)], by="plex:2")
check(r["queued"] == 5, "cap: each person's own")
r = DC.request([song(i, "syn") for i in range(8)])
check(r["queued"] == 8, "cap: a sync's own downloads (nobody's request) aren't capped")
DC._set("finished001", "finished", file="x")
check(len(DC.states) == 19 and sum(s["state"] == "queued" for s in DC.states.values()) == 18,
      f"states: past KEEP_STATES, every one still waiting is kept ({len(DC.states)} states)")
DC2 = ytdl.Downloader(os.path.join(TMP, "ytdlcap.json"), T, lambda: cfg, lambda: root, F.details, lambda: FF,
                      lambda u: None, log=lambda m: None, run=run)
check(len(DC2.queue) == 18 and DC2.states[song(0)["id"]].get("by") == "plex:1", f"states: ...so a restart queues them all again, with who asked ({len(DC2.queue)})")
for k in list(DC.states):
    DC._set(k, "finished", file="x")
check(len(DC.states) == 6, f"states: finished ones are still trimmed to the newest KEEP_STATES ({len(DC.states)})")
ytdl.WAITING_MAX, ytdl.KEEP_STATES = was_max, was_keep
check(ytdl.WAITING_MAX >= 500, "cap: room for a whole Download All Videos (500)")

shutil.rmtree(TMP, ignore_errors=True)
print("FAILED" if fails else "all good", f"({fails} failed)" if fails else "")
sys.exit(1 if fails else 0)
