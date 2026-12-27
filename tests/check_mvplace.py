"""Where music videos go (27 Dec 2026): Separate Folder (Plex's music videos folder, as always) or Alongside The Music
(mvmove.Mover.target): offline, stand-in music and music videos folders in a temp folder, small real videos made by
ffmpeg, the downloads' yt-dlp stood in for. Nothing here reaches Plex, Tidarr or YouTube.
Run: python tests\\check_mvplace.py"""
import os
import shutil
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import mvmove  # noqa: E402
import ytdl  # noqa: E402
import ytvideo  # noqa: E402

fails = 0


def check(ok, what):
    global fails
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails += 1


FF = mvmove.tool("ffmpeg")
if not FF or not mvmove.tool("ffprobe"):
    print("FAIL ffmpeg/ffprobe aren't installed here")
    sys.exit(1)
TMP = tempfile.mkdtemp(prefix="check-mvplace-")
M, V, T2 = os.path.join(TMP, "Music"), os.path.join(TMP, "Music Videos"), os.path.join(TMP, "Tidarr Videos")
for d in (M, V, T2):
    os.makedirs(d)
SAMPLE = os.path.join(TMP, "sample.mp4")
subprocess.run([FF, "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=6:size=64x48:rate=10",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
                "-shortest", SAMPLE], check=True)
OLD = time.time() - 600


def put(path, video=True):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if video:
        if path.endswith(".ts"):
            subprocess.run([FF, "-nostdin", "-v", "error", "-y", "-i", SAMPLE, "-c", "copy", "-f", "mpegts", path], check=True)
        else:
            shutil.copyfile(SAMPLE, path)
    else:
        open(path, "wb").close()
    os.utime(path, (OLD, OLD))
    return path


# ---- names
check(mvmove.inline_titles("07 Thunderstruck - Thunderstruck-video") == ["07 Thunderstruck - Thunderstruck", "Thunderstruck"],
      "name: a video kept with the songs says its song after the song file's name")
check(mvmove.inline_titles("Thunderstruck-live") == ["Thunderstruck"] and mvmove.inline_titles("AC DC - Thunderstruck") == [],
      "name: -live is one too; a plain name isn't")
check(mvmove.free_stem(M, "x-video", lambda f, s: s in ("x-video", "x (2)-video")) == "x (3)-video",
      "name: a taken one gets (n) before -video, which stays at the end")

place = {"v": "folder"}
SONG = os.path.join(M, "Band", "[2020] Second Album", "04 Song Two.flac")
put(SONG, video=False)
info = lambda a, t: {"title": "Song Two", "album": "Second Album", "year": 2020, "file": SONG} \
    if a == "Band" and ytvideo.same_song(t, "Song Two", a) else None     # noqa: E731
refreshed = []
mv = mvmove.Mover(os.path.join(TMP, "mvdl.json"), lambda: ([M], None if place["v"] == "alongside" else V),
                  lambda n: "Band" if n.lower() == "band" else n, refreshed.append, log=lambda m: None, song_info=info,
                  place=lambda: place["v"], also_look=lambda: [T2])

# ---- Separate Folder: as it always was
mv.state["scanned"] = 1
ts1 = put(os.path.join(M, "Band", "[2020] Second Album", "05 Song Three.ts"))
put(os.path.join(M, "Band", "[2020] Second Album", "05 Song Three.flac"), video=False)
r = mv.run(paths=[ts1])
check(len(r["moved"]) == 1 and os.path.isfile(os.path.join(V, "Band", "Band - Song Three.mp4"))
      and os.path.isfile(os.path.join(V, "Band", "Band - Song Three.nfo")) and not os.path.exists(ts1),
      "separate: Tidarr's video moved to the music videos folder as 'Artist - Title.mp4' with its .nfo")

# ---- Alongside The Music
place["v"] = "alongside"
ts2 = put(os.path.join(M, "Band", "[2020] Second Album", "06 Song Four.ts"))
put(os.path.join(M, "Band", "[2020] Second Album", "06 Song Four.flac"), video=False)
found = {x["path"]: x for x in mv.found(full=True)}
check(ts2 in found and found[ts2]["folder"] == os.path.dirname(ts2) and found[ts2]["stem"] == "06 Song Four - Song Four-video",
      "alongside: Tidarr's video is to go beside its song, named after the song's file")
r = mv.run(paths=[ts2])
want = os.path.join(M, "Band", "[2020] Second Album", "06 Song Four - Song Four-video.mp4")
check(len(r["moved"]) == 1 and os.path.isfile(want) and not os.path.exists(ts2) and mvmove.probe(want)["video"],
      "alongside: made an .mp4 beside its song, the .ts gone")
nfo = os.path.splitext(want)[0] + ".nfo"
check(os.path.isfile(nfo) and "<title>Song Four</title>" in open(nfo, encoding="utf-8-sig").read(),
      "alongside: its .nfo beside it")
check(not os.path.exists(os.path.join(V, "Band", "Band - Song Four.mp4")), "alongside: nothing put in the music videos folder")
check(want not in {x["path"] for x in mv.found(full=True)}, "alongside: the placed video isn't found again as one to move")
check(mv.existing("Band", "Song Four"), "alongside: the artist has Song Four's video now (where the setting keeps them)")
check(not mv.existing("Band", "Song Three"), "alongside: the separate folder's isn't counted (the setting's place only)")
check(mv.catch_up(lambda n: []) == [], "alongside: the music videos folder's catch-up does nothing")
mv.state["moved"][-1]["artist"] = "Band"
os.remove(nfo)
w = mv.nfo_wanted()
check([x["path"] for x in w] == [want] and w[0]["title"] == "Song Four", "alongside: a missing .nfo of one it placed is wanted")

# a video in Tidarr's own folder (Setup's Tidarr Saves Videos In) whose song the library has: beside the song
loose = put(os.path.join(T2, "Band", "Videos", "Song Two.mp4"))
found = {x["path"]: x for x in mv.found(full=True)}
check(loose in found and found[loose]["folder"] == os.path.dirname(SONG) and found[loose]["stem"] == "04 Song Two - Song Two-video",
      "alongside: one in Tidarr's own folder goes beside the library's song")
r = mv.run(paths=[loose])
check(os.path.isfile(os.path.join(os.path.dirname(SONG), "04 Song Two - Song Two-video.mp4")) and not os.path.exists(loose),
      "alongside: moved there, the original gone")

# no such song: the artist's folder
lone = put(os.path.join(M, "Band", "Videos", "Rare One.mp4"))
r = mv.run(paths=[lone])
check(os.path.isfile(os.path.join(M, "Band", "Rare One-video.mp4")), "alongside: no song of it: 'Title-video.mp4' in the artist's folder")
check(not os.path.exists(os.path.join(M, "Band", "Videos")), "alongside: the empty folder it came from tidied away")

# a video already named as Plex takes one with the songs is left alone
hand = put(os.path.join(M, "Band", "[2020] Second Album", "04 Song Two - Song Two (Live)-live.mp4"))
check(hand not in {x["path"] for x in mv.found(full=True)}, "alongside: one already named '-live' isn't moved")

# ---- YouTube Music downloads follow the setting
SRC = SAMPLE
TOOLS = os.path.join(TMP, "tools")
os.makedirs(TOOLS)
for n in (ytdl.YTDLP_ASSET, ytdl.DENO_EXE):
    open(os.path.join(TOOLS, n), "wb").close()


def run(cmd, **k):
    if cmd and os.path.basename(cmd[0]) == ytdl.YTDLP_ASSET:
        if "--update-to" in cmd:
            return subprocess.CompletedProcess(cmd, 0, "", "")
        shutil.copy(SRC, cmd[cmd.index("-o") + 1].replace("%(ext)s", "mp4"))
        return subprocess.CompletedProcess(cmd, 0, "", "")
    return subprocess.run(cmd, **k)


D = ytvideo.VideoDownloader(os.path.join(TMP, "ytvideo.json"), ytdl.Tools(TOOLS, run=run), lambda: {"video": "h264"},
                            mv.locate, mv, lambda: FF, refreshed.append,
                            song_title=lambda a, t: "Song Two" if ytvideo.same_song(t, "Song Two", a) else None,
                            work=os.path.join(TMP, "work"), log=lambda m: None, run=run)
D.start = lambda: None
vids = [{"id": "vidSong0002", "title": "Band - Song Two (Official Video)", "artists": ["Band"]},
        {"id": "vidSong0009", "title": "Band - Song Nine (Official Video)", "artists": ["Band"]}]
m = {v["id"]: v for v in D.mark([dict(v) for v in vids])}
check(m["vidSong0002"]["have"] and not m["vidSong0009"]["have"], "download: Song Two's (moved beside it) is had, Song Nine's isn't")
r = D.request([dict(v) for v in vids], by="owner")
check(r["queued"] == 1 and r["have"] == 1, f"download: only Song Nine queued: {r}")
D.wake.set()
D._drain()
nine = os.path.join(M, "Band", "Song Nine-video.mp4")
check(os.path.isfile(nine) and os.path.isfile(os.path.splitext(nine)[0] + ".nfo"),
      "download: no such song in the library: 'Song Nine-video.mp4' and its .nfo in the artist's folder")
check(not os.path.exists(os.path.join(V, "Band", "Band - Song Nine.mp4")), "download: nothing in the music videos folder")
check(nine not in {x["path"] for x in mv.found(full=True)}, "download: not found again as one for the mover to move")

place["v"] = "folder"
D2 = {v["id"]: v for v in D.mark([dict(v) for v in vids])}
check(not D2["vidSong0009"]["have"], "separate again: what's kept with the songs isn't counted in the music videos folder")

shutil.rmtree(TMP, ignore_errors=True)
print("\nall ok" if not fails else f"\n{fails} failed")
sys.exit(1 if fails else 0)
