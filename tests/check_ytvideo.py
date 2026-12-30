"""YouTube Music music videos downloaded with yt-dlp (ytvideo.py, ytmfind's video lists), all offline: a stand-in for
ytmusicapi, a stand-in yt-dlp (its "download" is a small video made with the real ffmpeg), and temp folders standing
in for the music folder and Plex's music videos folder (never L:\\ or M:\\). Nothing here reaches YouTube.
Run: python tests\\check_ytvideo.py"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import mvmove  # noqa: E402
import ytdl  # noqa: E402
import ytmfind  # noqa: E402
import ytvideo  # noqa: E402

FF = mvmove.tool("ffmpeg")
fails = 0


def check(ok, what):
    global fails
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails += 1


TMP = tempfile.mkdtemp(prefix="check-ytvideo-")
MUSIC, VROOT = os.path.join(TMP, "music"), os.path.join(TMP, "Music Videos")
for d in (MUSIC, VROOT):
    os.makedirs(d)
for real in ("L:\\", "M:\\"):
    check(not os.path.normcase(TMP).startswith(os.path.normcase(real)), f"stand-in folders aren't on {real}")

# ---------------------------------------------------------------- titles, strictly
ct = ytvideo.clean_title
check(ct("Bullet For My Valentine - Tears Don't Fall (Official Video) [4K]", "Bullet for My Valentine") == "Tears Don't Fall",
      "title: the artist before the dash, (Official Video) and [4K] taken off")
check(ct("Tears Don't Fall (Live at Brixton)", "Bullet for My Valentine") == "Tears Don't Fall (Live at Brixton)",
      "title: a bracket that says something else (Live at Brixton) stays")
check(ct("The Warning - MORE (Official Music Video) HD", "The Warning") == "MORE", "title: 'The' artist, trailing HD")
check(ct("Knives [Remastered 2021] (M/V)", "Bullet for My Valentine") == "Knives", "title: [Remastered 2021] and (M/V) off")
check(ct("Video Killed the Radio Star", "The Buggles") == "Video Killed the Radio Star", "title: 'Video' in a song's own name stays")
ss = ytvideo.same_song
check(ss("Band - Song One (Official Video)", "Band - Song One", "Band"), "same: extras aside, the same song")
check(not ss("Band - Song One (Live in Tokyo)", "Band - Song One", "Band"), "same: a live video isn't the studio one")
check(not ss("Band - Song Two", "Band - Song One", "Band"), "same: another song isn't")
check(not ss("Band - Song One Two", "Band - Song One", "Band"), "same: a longer title isn't (strict)")
check(ss("Кино - Группа крови (Official Video)", "Кино - Группа крови", "Кино"), "same: titles in another script match")
check(not ss("Кино - Звезда", "Кино - Группа крови", "Кино"), "same: ...and different ones in it don't")
check(not ss("!!!", "???", "Band"), "same: titles with no letters never match")

mk = ytvideo.match_key
check(mk("Band", "Song Two") == mk("Band", "Band - Song Two (Official Music Video) [4K]") != "",
      "match key: Tidal's 'Song Two' and YouTube Music's 'Band - Song Two (Official Music Video) [4K]' are one song")
check(mk("Band", "Song Two", "Live at Wembley") != mk("Band", "Song Two"), "match key: a Tidal video off a live album isn't the studio one")
check(mk("Band", "Song Two (Live)") == mk("Band", "Song Two", "Live at Wembley"), "match key: ...but is the same as a live one")
check(mk("Band", "Song Two") != mk("Other", "Song Two") and mk("Band", "!!!") == "", "match key: another artist's isn't; no letters is nothing")

# ---------------------------------------------------------------- ytmfind: an artist's videos
CH = "UC" + "a" * 22
OMV = "MUSIC_VIDEO_TYPE_OMV"


class FakeApi:
    def __init__(self, channel=True):
        self.calls, self.channel = [], channel

    def search(self, q, filter=None, limit=None):
        self.calls.append(("search", q, filter))
        if filter == "artists":
            return [{"artist": "Bandz", "browseId": "UC" + "b" * 22}] + ([{"artist": "Band", "browseId": CH}] if self.channel else [])
        if filter == "videos":
            return [{"videoId": "srchVID0001", "title": "Band - Song One (Official Video)", "videoType": OMV,
                     "artists": [{"name": "Band"}, {"name": "1.2M views"}], "duration": "3:30"},
                    {"videoId": "otherBand01", "title": "Song One cover", "artists": [{"name": "Someone Else"}]}]
        return []

    def get_artist(self, cid):
        self.calls.append(("artist", cid))
        return {"videos": {"browseId": "VLPL" + "x" * 30, "results": []}, "songs": {"results": [{"title": "Song Two"}]}}

    def get_playlist(self, pid, limit=None):
        self.calls.append(("playlist", pid, limit))
        return {"tracks": [
            {"videoId": "vidSong0001", "title": "Band - Song One (Official Video) [4K]", "videoType": OMV,
             "artists": [{"name": "Band"}], "duration_seconds": 210, "thumbnails": [{"url": "https://i.ytimg.com/a.jpg", "width": 400}]},
            {"videoId": "vidSong0002", "title": "Band - Song Two (Official Music Video)", "videoType": OMV,
             "artists": [{"name": "Band"}], "duration_seconds": 200},
            {"videoId": "vidSong0003", "title": "Song Two (Lyric Video)", "videoType": "MUSIC_VIDEO_TYPE_UGC",
             "artists": [], "duration_seconds": 200},                             # (no artist named: the channel's)
            {"videoId": "vidSong0004", "title": "Band - Song Three (Live in Tokyo)", "videoType": OMV,
             "artists": [{"name": "Band"}], "duration_seconds": 260},
            {"videoId": "vidSong0001", "title": "twice", "artists": [{"name": "Band"}]},
            {"videoId": "vidGone0005", "title": "Gone", "artists": [{"name": "Band"}], "isAvailable": False},
            {"videoId": "vidOther006", "title": "Other - Song", "artists": [{"name": "Other Band"}]},
            {"videoId": "vidJunk0007", "title": "Funny cats compilation", "videoType": "MUSIC_VIDEO_TYPE_UGC",
             "artists": [{"name": "Band"}]},                                      # (credited to them, but not theirs)
        ]}


api = FakeApi()
F = ytmfind.Finder(api)
d = F.artist_videos("band")
ids = [v["id"] for v in d["videos"]]
check(d["name"] == "Band" and ids == ["vidSong0001", "vidSong0002", "vidSong0003", "vidSong0004"],
      "artist videos: the channel's whole Videos list, once each, available, theirs only")
check(("playlist", "PL" + "x" * 30, 500) in api.calls and ("artist", CH) in api.calls,
      "artist videos: the right channel (not 'Bandz') and its list asked for in full")
check(d["videos"][0]["official"] and not d["videos"][2]["official"] and d["videos"][0]["duration"] == 210000,
      "artist videos: official ones marked, lengths in ms")
check("vidJunk0007" not in ids, "artist videos: one credited to them that isn't official, names them nowhere and isn't a song of theirs is left out")


class RocketApi:
    """Two artists called Rocket on YouTube Music: only the second has the library's songs."""
    def __init__(self, songs2=True):
        self.calls, self.songs2 = [], songs2

    def search(self, q, filter=None, limit=None):
        self.calls.append(("search", q, filter))
        if filter == "artists":
            return [{"artist": "Rocket", "browseId": "UC" + "1" * 22}, {"artist": "Rocket", "browseId": "UC" + "2" * 22}]
        return [{"videoId": "searchRkt01", "title": "Rocket - Anything", "artists": [{"name": "Rocket"}], "videoType": OMV}]

    def get_artist(self, cid):
        self.calls.append(("artist", cid))
        mine = cid.endswith("2")
        return {"videos": {"browseId": "VLPL" + ("2" if mine else "1") * 30},
                "songs": {"results": [{"title": "Wild Heart" if mine and self.songs2 else "Space Trip"}]},
                "albums": {"results": [{"title": "Frontier" if mine and self.songs2 else "Kids Pop Hits"}]}}

    def get_playlist(self, pid, limit=None):
        self.calls.append(("playlist", pid))
        if pid.endswith("2" * 30):
            return {"tracks": [{"videoId": "rocketRight", "title": "Wild Heart", "artists": [{"name": "Rocket"}], "videoType": OMV}]}
        return {"tracks": [{"videoId": f"wrongRkt{i:03d}", "title": f"Nursery Song {i}", "artists": [{"name": "Rocket"}], "videoType": OMV}
                           for i in range(50)]}


ra = RocketApi()
dr = ytmfind.Finder(ra).artist_videos("Rocket", ["Frontier", "Wild Heart (Remastered)"])
check([v["id"] for v in dr["videos"]] == ["rocketRight"] and ("playlist", "PL" + "2" * 30) in ra.calls and not dr["note"],
      "artist videos: of two called Rocket, the one sharing the library's songs and albums, not the first one's 50 videos")
dn = ytmfind.Finder(RocketApi(songs2=False)).artist_videos("Rocket", ["Frontier"])
check(dn["videos"] == [] and "2 artists called Rocket" in (dn["note"] or ""),
      "artist videos: two called Rocket and neither shares anything: none guessed at, and it says why (no search instead)")
d1 = ytmfind.Finder(FakeApi()).artist_videos("band", ["Nothing Shared"])
check([v["id"] for v in d1["videos"]] == ids, "artist videos: only one called that: theirs, even with nothing shared")
check(ytmfind._title_keys("Rocket - Wild Heart (Official Video)", "Rocket") >= {"wildheart"} and
      ytmfind.song_key("Wild Heart (Live) feat. X") == "wildheart", "title keys: the song side of 'Artist - Song', brackets and featured artists off")

# (their YouTube Music page, 30 Dec 2026: the artist is known by their page's id, so no search for the name, and a
# channel that isn't the first one of that name is the one asked)
api3 = RocketApi()
d3 = ytmfind.Finder(api3).artist_videos("Rocket", [], channel="UC" + "2" * 22)
check([v["id"] for v in d3["videos"]] == ["rocketRight"] and not any(c[0] == "search" for c in api3.calls)
      and ("artist", "UC" + "1" * 22) not in api3.calls and not d3["note"],
      "artist videos by their page's id: that very channel's, with no search for the name")
d4 = ytmfind.Finder(RocketApi()).artist_videos("Rocket", [], channel="not a channel")
check("2 artists called Rocket" not in (d4["note"] or "") and [v["id"] for v in d4["videos"]][:1] == ["wrongRkt000"],
      "artist videos: a bad page id is ignored (the name's search, as before)")

api2 = FakeApi(channel=False)
d2 = ytmfind.Finder(api2).artist_videos("Band")
check([v["id"] for v in d2["videos"]] == ["srchVID0001"] and d2["videos"][0]["artists"] == ["Band"],
      "artist videos: no channel of theirs, a search kept to theirs ('1.2M views' isn't an artist)")
s = ytmfind.Finder(FakeApi()).search("band song")
check([v["id"] for v in s.get("videos", [])] == ["srchVID0001", "otherBand01"], "search: has a Videos list")

# ---------------------------------------------------------------- the download queue
SRC = os.path.join(TMP, "src.mp4")
subprocess.run([FF, "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=160x90:rate=10:duration=6",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-shortest", SRC], check=True)
TOOLS = os.path.join(TMP, "tools")
os.makedirs(TOOLS)
for n in (ytdl.YTDLP_ASSET, ytdl.DENO_EXE):
    open(os.path.join(TOOLS, n), "wb").close()
seen_cmds, mode = [], {"fail": None, "webm": False}


def run(cmd, **k):
    if cmd and os.path.basename(cmd[0]) == ytdl.YTDLP_ASSET:
        seen_cmds.append(cmd)
        if "--update-to" in cmd:
            return subprocess.CompletedProcess(cmd, 0, "yt-dlp is up to date\n", "")
        if mode["fail"]:
            return subprocess.CompletedProcess(cmd, 1, "", "ERROR: [youtube] x: " + mode["fail"] + "\n")
        out = cmd[cmd.index("-o") + 1]
        ext = "webm" if mode["webm"] else cmd[cmd.index("--merge-output-format") + 1]
        if ext == "mp4":
            shutil.copy(SRC, out.replace("%(ext)s", "mp4"))
        else:
            subprocess.run([FF, "-nostdin", "-v", "error", "-y", "-i", SRC, "-c", "copy", out.replace("%(ext)s", "mkv")], check=True)
            if ext == "webm":
                os.replace(out.replace("%(ext)s", "mkv"), out.replace("%(ext)s", "webm"))
        open(out.replace("%(ext)s", "f137.mp4"), "wb").close()       # (a leftover part yt-dlp would have merged)
        return subprocess.CompletedProcess(cmd, 0, "", "")
    return subprocess.run(cmd, **k)


T = ytdl.Tools(TOOLS, run=run)
refreshed = []
mover = mvmove.Mover(os.path.join(TMP, "mvdl.json"), lambda: ([MUSIC], VROOT), lambda n: "Band" if n.lower() == "band" else n,
                     refreshed.append, log=lambda m: None,
                     song_info=lambda a, t: {"title": "Song Two", "album": "Second Album", "year": 2020} if a == "Band" and ytvideo.same_song(t, "Song Two", a) else None)
os.makedirs(os.path.join(VROOT, "Band"))
open(os.path.join(VROOT, "Band", "Band - Song One.mp4"), "wb").close()     # (they have Song One's video)
cfg = {"video": "h264", "channel": "nightly"}
STATE = os.path.join(TMP, "ytvideo.json")


def make():
    D = ytvideo.VideoDownloader(STATE, T, lambda: cfg, lambda: ([MUSIC], VROOT), mover, lambda: FF, refreshed.append,
                                song_title=lambda a, t: "Song Two" if ytvideo.same_song(t, "Song Two", a) else None,
                                work=os.path.join(TMP, "work"), log=lambda m: None, run=run)
    D.start = lambda: None              # (drained here, not by the thread)
    return D


D = make()
vids = D.mark([dict(v) for v in d["videos"]])
m = {v["id"]: v for v in vids}
check(m["vidSong0001"]["have"] and not m["vidSong0002"]["have"] and not m["vidSong0004"]["have"],
      "mark: Song One's video is had; Song Two's and the live Song Three's aren't")
check(m["vidSong0003"]["dupe"] and not m["vidSong0002"]["dupe"], "mark: the lyric video of Song Two is a second copy, after the official one")
check(m["vidSong0002"]["k"] == mk("Band", "Song Two") and m["vidSong0004"]["k"] == mk("Band", "Song Three", "Live in Tokyo"), "mark: each has its match key")
check(m["vidSong0002"]["clean"] == "Song Two" and m["vidSong0004"]["clean"] == "Song Three (Live in Tokyo)", "mark: clean titles")

r = D.request([dict(v) for v in d["videos"]], by="owner", batch="All videos · Band")
check(r["queued"] == 2 and r["have"] == 1 and r["already"] == 1, f"request: 2 queued, Song One skipped (had), the lyric copy skipped (same song waiting): {r}")
r2 = D.request([dict(m["vidSong0002"])], by="owner")
check(r2["queued"] == 0 and r2["already"] == 1, "request: one already waiting isn't queued twice")
rows = ytvideo.activity([("video", D)], since=0)
b = next((x for x in rows if x.get("batch")), None)
check(b and b["total"] == 2 and b["done"] == 0 and b["state"] == "queued" and b["by"] == "owner", "activity: the batch is one row, 0 of 2")

D.wake.set()
D._drain()
song2 = os.path.join(VROOT, "Band", "Band - Song Two.mp4")
live3 = os.path.join(VROOT, "Band", "Band - Song Three (Live in Tokyo).mp4")
check(os.path.isfile(song2) and os.path.isfile(live3), "download: both filed as 'Artist - Title.mp4' in the artist's folder")
check(not [n for n in os.listdir(os.path.join(VROOT, "Band")) if ".part" in n or ".f137" in n], "download: no part files left beside them")
nfo = open(os.path.splitext(song2)[0] + ".nfo", encoding="utf-8-sig").read()
check("<title>Song Two</title>" in nfo and "<artist>Band</artist>" in nfo and "<album>Second Album</album>" in nfo,
      "download: .nfo with title, artist and the library song's album, as Tidal's moves have")
check(D.state_of("vidSong0002")["state"] == "finished" and refreshed.count("Band") >= 2, "download: finished, and Plex asked to look at Band")
check(any(x["to"] == song2 for x in mover.state["moved"]), "download: noted with the moves (its .nfo redone once the library has its album)")
cmd = next(c for c in seen_cmds if "-o" in c)
fmt = cmd[cmd.index("-f") + 1]
check("[vcodec^=avc1][height<=1080]" in fmt and "+ba[acodec^=mp4a]" in fmt and cmd[cmd.index("--merge-output-format") + 1] == "mp4",
      "format: H.264 + AAC up to 1080p in an .mp4 by default (the 2019 Samsung can't play AV1)")
check("--no-cookies" in cmd and "--no-cookies-from-browser" in cmd and not any(c in ("--cookies", "--username", "--password") for c in cmd)
      and cmd[-1] == "https://www.youtube.com/watch?v=vidSong0002" and cmd[-2] == "--" and "--no-playlist" in cmd,
      "download: never a sign-in or cookies; just that one video")
rows = ytvideo.activity([("video", D)], since=0)
b = next((x for x in rows if x.get("batch")), None)
check(b and b["done"] == 2 and b["state"] == "finished", "activity: the batch row says 2 of 2 done")
r3 = D.request([dict(m["vidSong0002"])])
check(r3["have"] == 1 and r3["queued"] == 0, "request: one downloaded since is had now")

# quality settings
cfg["video"] = "best"
check(ytvideo.formats("best", FF)[ytvideo.formats("best", FF).index("--merge-output-format") + 1] == "mkv"
      and "vcodec:vp9" in ytvideo.formats("best", FF)[3], "format: Best is the biggest picture, VP9 before AV1, in an .mkv")
check("[height<=720]" in ytvideo.formats("h264-720", FF)[1], "format: 720p H.264")
D.request([{"id": "newVideo007", "title": "Band - Song Four (Official Video)", "artists": ["Band"]}])
D.wake.set(); D._drain()
check(os.path.isfile(os.path.join(VROOT, "Band", "Band - Song Four.mkv")), "download: Best is filed as an .mkv")
cfg["video"] = "h264"
mode["webm"] = True
D.request([{"id": "webmVideo08", "title": "Song Five", "artists": ["Band"]}])
D.wake.set(); D._drain()
check(os.path.isfile(os.path.join(VROOT, "Band", "Band - Song Five.mkv")), "download: a lone .webm is made an .mkv, which Plex takes")
mode["webm"] = False

# a new artist: a folder of their own, named as the library has them
D.request([{"id": "newArtist09", "title": "New Act - First (Official Video)", "artists": ["New Act"]}])
D.wake.set(); D._drain()
check(os.path.isfile(os.path.join(VROOT, "New Act", "New Act - First.mp4")), "download: a new artist gets their own folder")
# the same name already there in another letter case: "(2)", never replaced
os.makedirs(os.path.join(VROOT, "Solo"))
open(os.path.join(VROOT, "Solo", "Solo - Tune (Live).mkv"), "wb").close()
D.request([{"id": "soloTune010", "title": "Solo - Tune (Live)", "artists": ["Solo"]}])
check(D.state_of("soloTune010") is None, "request: a live one had already (another container) is skipped")

# failures
mode["fail"] = "Sign in to confirm your age. This video may be inappropriate for some users."
D.request([{"id": "ageGate0011", "title": "Band - Song Six", "artists": ["Band"]}])
D.wake.set(); D._drain()
s6 = D.state_of("ageGate0011")
check(s6["state"] == "failed" and "never gives yt-dlp one" in s6["error"], "failure: age-restricted, said plainly")
check(not os.path.isfile(os.path.join(VROOT, "Band", "Band - Song Six.mp4")), "failure: nothing filed")
mode["fail"] = "Sign in to confirm you\ufffdre not a bot. This helps protect our community. Use --cookies-from-browser or --cookies"
D.request([{"id": "botCheck013", "title": "Band - Song Nine", "artists": ["Band"]}])
D.wake.set(); D._drain()
s9 = D.state_of("botCheck013")
check(s9["state"] == "failed" and "refusing downloads" in s9["error"] and "cookies" not in s9["error"],
      "failure: YouTube's bot check, said plainly")
mode["fail"] = None

# a restart: one cut short waits again
D.request([{"id": "restart0012", "title": "Band - Song Seven", "artists": ["Band"]}])
D2 = make()
check(D2.state_of("restart0012")["state"] == "queued" and any(x["id"] == "restart0012" for x in D2.queue), "restart: a waiting video waits again")
with open(STATE, encoding="utf-8") as f:
    check(json.load(f)["restart0012"]["by"] is None, "state: kept in ytvideo.json")

# no music videos folder: said, nothing queued
D3 = ytvideo.VideoDownloader(os.path.join(TMP, "v3.json"), T, lambda: cfg,
                             lambda: (_ for _ in ()).throw(mvmove.MoveError("Plex has no music videos folder")), mover, lambda: FF,
                             work=os.path.join(TMP, "work3"), log=lambda m: None, run=run)
try:
    D3.request([{"id": "noFolder013", "title": "x", "artists": ["Band"]}])
    check(False, "no folder: refused")
except ytdl.DownloadError as e:
    check(e.status == 409 and "music videos folder" in str(e), "no folder: refused, saying why")
try:
    D.request([{"id": "bad id", "title": "x"}])
    check(False, "a bad id: refused")
except ytdl.DownloadError:
    check(True, "a bad id: refused")

# (audit 18 Dec) one song-title lookup for a whole list, not one a video: an artist's songs are gathered once for
# the list (app.ytv_song_titles; before, each video went over every track in the library), and the marks are the same
made, asked = [], []


def titles():
    made.append(1)
    return lambda a, t: (asked.append((a, t)), "Song Two" if ytvideo.same_song(t, "Song Two", a) else None)[1]


D5 = ytvideo.VideoDownloader(os.path.join(TMP, "v5.json"), T, lambda: cfg, lambda: ([MUSIC], VROOT), mover, lambda: FF,
                             song_title=lambda a, t: check(False, "a list asks its own lookup, not song_title, video by video"),
                             song_titles=titles, work=os.path.join(TMP, "work5"), log=lambda m: None, run=run)
D5.start = lambda: None
many = [{"id": "manyVid%04d" % i, "title": f"Band - Tune {i} (Official Video)", "artists": ["Band"]} for i in range(60)]
many[7]["title"] = "Band - song two (Official Video)"
plain = ytvideo.VideoDownloader(os.path.join(TMP, "v6.json"), T, lambda: cfg, lambda: ([MUSIC], VROOT), mover, lambda: FF,
                                song_title=lambda a, t: "Song Two" if ytvideo.same_song(t, "Song Two", a) else None,
                                work=os.path.join(TMP, "work6"), log=lambda m: None, run=run)
m5 = D5.mark([dict(v) for v in many])
check(len(made) == 1 and len(asked) == 60, f"one lookup for a list of 60 videos being marked (made {len(made)}, asked {len(asked)})")
check(m5 == plain.mark([dict(v) for v in many]) and m5[7]["clean"] == "Song Two", "...and every mark is as it was, the library's spelling included")
del made[:]
r5 = D5.request([dict(v) for v in many], by="owner", batch="All videos · Band")
check(len(made) == 1 and r5["queued"] == 59 and r5["have"] == 1, f"one lookup for the 60 when Download All is pressed (made {len(made)}, queued {r5['queued']}, had {r5['have']})")

shutil.rmtree(TMP, ignore_errors=True)
print("\n" + ("all ok" if not fails else f"{fails} FAILED"))
sys.exit(1 if fails else 0)
