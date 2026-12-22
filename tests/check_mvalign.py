r"""Where a song is in its music video (mvalign.py), from made-up sound only: no files, no ffmpeg, no Plex.

A made-up song (notes and drum hits at random times) and made-up videos of it: one with an intro, a
scene in the middle with no song and an outro, quieter and with hiss; one with a part of the song cut
out (a radio edit); and one that's another song altogether. Checks the map says where each part of the
song is in the video, to a tenth of a second, and finds nothing in the other song.

    python tests\check_mvalign.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
try:
    import numpy as np
except ImportError:
    print("SKIP  NumPy isn't installed (pip install numpy): mvalign can't run without it")
    sys.exit(0)
import mvalign  # noqa: E402

R = mvalign.RATE
fails = 0


def check(what, cond, more=None):
    global fails
    if not cond:
        fails += 1
    print(f"  {'ok  ' if cond else 'FAIL'} {what}" + ("" if cond or more is None else f"  ({more})"))


def music(secs, seed):
    """Notes and drum hits at random times, as 16-bit bytes."""
    rng = np.random.default_rng(seed)
    n = int(secs * R)
    x = np.zeros(n, np.float32)
    t = 0.0
    while t < secs - 1:
        t += rng.uniform(0.12, 0.6)
        a = int(t * R); ln = int(rng.uniform(0.1, 0.5) * R)
        k = np.arange(min(ln, n - a))
        env = np.exp(-k / (0.08 * R)).astype(np.float32)
        if rng.random() < 0.3:
            x[a:a + len(k)] += 0.5 * env * rng.standard_normal(len(k)).astype(np.float32)   # a drum hit
        else:
            f = rng.choice([110, 147, 196, 220, 262, 330, 392, 440, 523, 659, 784, 988, 1175])
            x[a:a + len(k)] += 0.3 * env * np.sin(2 * np.pi * f * k / R).astype(np.float32)   # a note
    return (np.clip(x, -1, 1) * 30000).astype("<i2").tobytes()


def secs_of(pcm, a, b):
    return pcm[int(a * R) * 2:int(b * R) * 2]


def hiss(pcm, gain=0.8, level=600, seed=9):
    x = np.frombuffer(pcm, "<i2").astype(np.float32) * gain
    x += np.random.default_rng(seed).standard_normal(len(x)).astype(np.float32) * level
    return np.clip(x, -32000, 32000).astype("<i2").tobytes()


song = music(120, 1)
es = mvalign.onsets(song)

# 1. intro 7 s, the song to 60 s, a scene of 8 s, the rest, an outro of 5 s; quieter, with hiss
video = hiss(music(7, 2) + secs_of(song, 0, 60) + music(8, 3) + secs_of(song, 60, 120) + music(5, 4))
m = mvalign.align_curves(es, mvalign.onsets(video))
segs = m["segments"]
print(f"intro, scene, outro: {segs} score {m['score']} covered {m['covered']}")
check("two runs: before the scene and after", len(segs) == 2, segs)
if len(segs) == 2:
    check("the song's start is 7 s into the video", abs(segs[0][2] - 7) < 0.1, segs[0])
    check("after the scene, 15 s ahead (7 + 8)", abs(segs[1][2] - 15) < 0.1, segs[1])
    check("the change is where the scene is (60 s, within half a second)", abs(segs[1][0] - 60) < 0.5 and segs[0][1] == segs[1][0], segs)
    check("they cover the whole song", segs[0][0] == 0 and abs(segs[1][1] - 120) < 0.5, segs)
check("most of the song is found", m["covered"] > 0.8, m["covered"])

# 2. a radio edit: 30-50 s cut out
edit = hiss(secs_of(song, 0, 30) + secs_of(song, 50, 120), 1.0, 300, 5)
m = mvalign.align_curves(es, mvalign.onsets(edit))
segs = m["segments"]
print(f"radio edit: {segs}")
check("the start as it is, then 20 s behind", len(segs) == 2 and abs(segs[0][2]) < 0.1 and abs(segs[1][2] + 20) < 0.1, segs)
if len(segs) == 2:
    check("the part cut out (30-50 s) is a gap, to within 2 s", abs(segs[0][1] - 30) < 2 and abs(segs[1][0] - 50) < 2, segs)

# 3. the song exactly
m = mvalign.align_curves(es, mvalign.onsets(song))
check("the song itself: one run, no offset", len(m["segments"]) == 1 and abs(m["segments"][0][2]) < 0.05, m["segments"])

# 4. another song: nothing found, so nothing is timed by it
m = mvalign.align_curves(es, mvalign.onsets(music(130, 7)))
check("another song: nothing found", m["segments"] == [], m)

# 5. silence
m = mvalign.align_curves(es, mvalign.onsets(b"\0\0" * (R * 60)))
check("a silent video: nothing found", m["segments"] == [], m)

print("mvalign ok" if not fails else f"FAILED: {fails}")
sys.exit(1 if fails else 0)
