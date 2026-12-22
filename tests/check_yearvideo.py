"""yearvideo.py (the year as a video, made on the server with ffmpeg) from a made-up play history: no Plex.
Made small (270x480) so it's quick; the real one is 1080x1920.
    python -I check_yearvideo.py C:\\path\\to\\StormAmp
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime

sys.path.insert(0, sys.argv[1])
import foryou  # noqa: E402
import mvmove  # noqa: E402
import yearvideo as Y  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


FF, PROBE = mvmove.tool("ffmpeg"), mvmove.tool("ffprobe")
if not FF or not PROBE:
    print("SKIP  ffmpeg isn't here")
    sys.exit(0)

# ---- fitting text
lines, s = Y._fit("Short", 900, 100, 50)
check("short text: one line, full size", lines == ["Short"] and s == 100)
lines, s = Y._fit("A Very Long Artist Name That Goes On And On Forever And Ever", 900, 120, 64)
check("long text: two lines at most, smaller", len(lines) == 2 and s < 120, f"{lines} {s}")
lines, s = Y._fit("A Very Long Artist Name That Goes On And On Forever And Ever", 900, 66, 44, most=1)
check("a list row: one line, cut short", len(lines) == 1 and lines[0].endswith("…"), f"{lines}")
check("empty text: a ?", Y._fit("", 900, 100, 50)[0] == ["?"])

# ---- a library and plays (through foryou.py, as the server gives them)
NAMES = ["Bring Me The Horizon", "ベビーメタル", "Song %{eif:1+1:d} 'quoted': \\ back", "Sleep Token", "Ghost", "Spiritbox"]
ARTISTS = {str(i): {"key": str(i), "title": n, "thumb": f"/library/metadata/{i}/thumb/1"} for i, n in enumerate(NAMES)}
ALBUMS = {f"al{i}": {"key": f"al{i}", "title": f"Album of {n}", "artist": n, "thumb": f"/library/metadata/al{i}/thumb/1"}
          for i, n in enumerate(NAMES)}
TRACKS = {}
for i, n in enumerate(NAMES):
    for j in range(5):
        rk = f"{i}{j}"
        TRACKS[rk] = {"ratingKey": rk, "title": f"{n} song {j}" if j else n, "artist": n, "artistKey": str(i),
                      "albumKey": f"al{i}", "duration": 180000}
plays = []
for d in range(200):
    at = datetime(2026, 1, 1, 9).timestamp() + d * 86400
    for k in range(1 + (d % 4)):
        i = (d + k) % len(NAMES) if k else 0
        plays.append({"ratingKey": f"{i}{(d + k) % 5}", "accountId": "5", "at": at + k * 200, "duration": 180000})
plays.append({"ratingKey": "30", "accountId": "9", "at": datetime(2026, 2, 1).timestamp(), "duration": 1})   # someone else's
plays.sort(key=lambda p: -p["at"])
tmp = tempfile.mkdtemp(prefix="yearvideo-")
P = foryou.Plays(os.path.join(tmp, "plays.json"), lambda since, after: [p for p in plays if after is None or p["at"] > after])
P.refresh()
fy = foryou.ForYou(lambda: {"tracks": TRACKS, "artists": ARTISTS, "albums": ALBUMS}, P, lambda k: [],
                   now=lambda: datetime(2026, 12, 7).timestamp())
d = fy.year({"5"}, 2026)
# (as /api/foryou/year gives it: the top songs and first song as tracks; app.py adds their albums' covers)
d["topSongs"] = [{**TRACKS[k], "yearPlays": d["songPlays"][k], "thumb": ALBUMS[TRACKS[k]["albumKey"]]["thumb"]} for k in d["topSongs"]]
del d["songPlays"]
d["first"] = {**TRACKS[d["first"]["ratingKey"]], "at": d["first"]["at"]}
check("fake year has plays", d["plays"] > 300 and d["topArtists"], f"{d['plays']} plays")
d["topGenres"] = [{"title": "Metalcore", "plays": 300}]     # (left over from an older server: never drawn)

# pictures and a song, made by ffmpeg
work0 = os.path.join(tmp, "fixtures")
os.makedirs(work0)
art, song = os.path.join(work0, "art.jpg"), os.path.join(work0, "song.flac")
subprocess.run([FF, "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=300x300", "-frames:v", "1", art], check=True)
subprocess.run([FF, "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=330:d=20", "-ac", "2", song], check=True)
pic = open(art, "rb").read()
asked = []


def image(thumb):
    asked.append(thumb)
    if "/2/" in thumb:
        raise OSError("Plex away")          # (one picture that can't be had: that slide goes without)
    return pic


def probe(path):
    r = subprocess.run([PROBE, "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height:format=duration",
                        "-of", "json", path], capture_output=True, check=True)
    return json.loads(r.stdout)


steps = []
out = os.path.join(tmp, "v", "year.mp4")
n = Y.make(d, out, FF, image, lambda t: (song, 20.0) if t["ratingKey"] == d["topSongs"][0]["ratingKey"] else None,
           os.path.join(tmp, "work"), size=(270, 480), progress=steps.append,
           logo=os.path.join(sys.argv[1], "static", "icons", "splash-logo.png"))
info = probe(out)
kinds = {s["codec_type"]: s for s in info["streams"]}
check("an MP4 with H.264 video", kinds.get("video", {}).get("codec_name") == "h264")
check("story-shaped, at the size asked", (kinds["video"]["width"], kinds["video"]["height"]) == (270, 480))
check("with the song as AAC (looped: shorter than the video)", kinds.get("audio", {}).get("codec_name") == "aac")
dur = float(info["format"]["duration"])
slides_n = 9    # (opening, minutes, top artist, artists, songs, album, month/day, first song, summary: no Top Genres, 7 Dec)
check("as long as its slides: a 7 s opening, then 10 s each", abs(dur - n) < 0.3
      and abs(n - (Y.OPENING + (slides_n - 1) * Y.SLIDE - (slides_n - 1) * Y.FADE)) < 0.01, f"{dur:.1f}s / {n:.1f}s")
check("said how it was going", steps[0].startswith("Drawing slide 1 of") and steps[-1] == "Adding the music", f"{steps[-1]}")
check("pictures asked for (artist, album, songs)", any("/0/" in a for a in asked) and any("/al" in a for a in asked))
check("work folder kept apart from the video", os.path.isdir(os.path.join(tmp, "work")) and os.listdir(os.path.dirname(out)) == ["year.mp4"])
size1 = os.path.getsize(out)

# no song on this PC: a silent video, still made
out2 = os.path.join(tmp, "v", "quiet.mp4")
Y.make(d, out2, FF, lambda t: None, lambda t: None, os.path.join(tmp, "work2"), size=(270, 480))
check("no song, no pictures: made without them", {s["codec_type"] for s in probe(out2)["streams"]} == {"video"})

# a year with just a few plays (no album, one artist): fewer slides, still made
few = {"year": 2025, "soFar": False, "plays": 3, "minutes": 9, "songs": 1, "artists": 1, "newArtists": 0,
       "topArtists": [{"title": "Lone Band", "thumb": None, "plays": 3, "minutes": 9}], "topSongs": [],
       "topAlbum": None, "months": [3] + [0] * 11, "busiest": None, "first": None}
out3 = os.path.join(tmp, "v", "few.mp4")
n3 = Y.make(few, out3, FF, image, lambda t: None, os.path.join(tmp, "work3"), size=(270, 480))
check("a small year: fewer slides", n3 < n and os.path.getsize(out3) > 1000, f"{n3:.1f}s")

# nothing to show
try:
    Y.make({**few, "plays": 0}, os.path.join(tmp, "v", "none.mp4"), FF, image, lambda t: None, os.path.join(tmp, "w4"))
    check("no plays: refused", False)
except Y.VideoError:
    check("no plays: refused", not os.path.exists(os.path.join(tmp, "v", "none.mp4")))
try:
    Y.make(d, os.path.join(tmp, "v", "x.mp4"), None, image, lambda t: None, os.path.join(tmp, "w5"))
    check("no ffmpeg: says so", False)
except Y.VideoError as e:
    check("no ffmpeg: says so", "ffmpeg" in str(e))

# the text went in as written: no %{...} worked out, nothing cut by quotes or colons
texts = "".join(open(os.path.join(tmp, "work", f), encoding="utf-8").read()
                for f in os.listdir(os.path.join(tmp, "work")) if f.endswith(".txt"))
check("text with %{ } : ' \\ kept as written", "Song %{eif:1+1:d} 'quoted': \\ back" in texts)
graphs = "".join(open(os.path.join(tmp, "work", f), encoding="utf-8").read()
                 for f in os.listdir(os.path.join(tmp, "work")) if f.endswith(".fg"))
check("no Top Genres slide (taken out, the user's choice)", "Top Genres" not in texts and "Metalcore" not in texts)
check("names never in the filter graphs themselves", "quoted" not in graphs and "Horizon" not in graphs)
check("StormAmp's logo on the first and last slides, not the word", "STORMAMP" not in texts
      and os.path.isfile(os.path.join(tmp, "work", "logo.png")) and "format=rgba" in graphs)
check("named text never expanded", graphs.count("expansion=none") >= 20)

shutil.rmtree(tmp, ignore_errors=True)
print(f"\n{'ALL PASSED' if not fails else f'{fails} FAILED'} ({size1 // 1024} KB at 270x480)")
sys.exit(1 if fails else 0)
