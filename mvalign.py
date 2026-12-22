"""Where a song is in its music video (2026-11-23): the video's sound matched against the song's, so the
seek bar can go by the video and the lyrics stay timed to it.

A video is seldom the song exactly: an intro before the music, a scene in the middle where the music
stops, an outro, a radio edit with a part cut out. Both are read as sound (ffmpeg, mono, 8 kHz) and
turned into an onset curve (how much the sound gets louder, band by band, a hundred times a second),
which is the same for the same recording however it was mixed or encoded. Each 10 s of the song is
looked for in the whole video (normalised cross-correlation); where it's found clearly, that's an
anchor (song time, video time). Anchors agreeing on how far the video is ahead make a run, and the
runs are the map: song time + that run's offset = video time.

    align(song_path, video_path, ff)  -> {"segments": [[from, to, offset], ...], "score": 0.82, "covered": 0.97}

segments: song seconds [from, to), covering the whole song, in order; empty when no part of the song
was found clearly (a live video of a studio song, a different recording): then nothing is timed by it.
Needs NumPy (ImportError without it).
"""
import json
import os
import subprocess
import threading

RATE = 8000             # samples a second read
HOP = 80                # 10 ms: FPS onset values a second
FPS = RATE // HOP
NFFT = 512
WIN = 10 * FPS          # each piece of the song looked for: 10 s
STEP = 5 * FPS          # a piece every 5 s
MIN_SCORE = 0.45        # how alike a piece and its place must be (normalised cross-correlation)
MIN_LEAD = 0.08         # ...and how much more than anywhere else (half a second or more away)
SAME = 0.15             # anchors this close (s) in offset are the same run
MIN_RUN = 3             # pieces a run needs
MIN_COVER = 0.3         # how much of the song (its pieces) has to be found, else it isn't taken as the same recording
LIMIT = 1200            # at most this much of either is read (s)
VERSION = 1             # (kept answers from an older way of working it out are worked out again)

_one = threading.Lock()     # one at a time: it's a few seconds of CPU and memory each


def sound(path, ff, limit=LIMIT):
    """A file's sound, mono at RATE, as 16-bit numbers (bytes), by ffmpeg."""
    r = subprocess.run([ff, "-nostdin", "-v", "error", "-t", str(limit), "-i", path, "-vn", "-ac", "1", "-ar", str(RATE),
                        "-f", "s16le", "-"], capture_output=True, timeout=180,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if r.returncode:
        raise RuntimeError("ffmpeg couldn't read it: " + r.stderr.decode("utf-8", "replace").strip()[-200:])
    return r.stdout


def onsets(pcm):
    """The onset curve of 16-bit mono sound at RATE: FPS values a second, each how much the sound got louder
    since the moment before (summed over the bands, log scale), with the slow changes taken out."""
    import numpy as np
    x = np.frombuffer(pcm[: len(pcm) // 2 * 2], "<i2").astype(np.float32) / 32768
    if len(x) < NFFT * 2:
        return np.zeros(0, np.float32)
    n = 1 + (len(x) - NFFT) // HOP
    win = np.hanning(NFFT).astype(np.float32)
    out = np.empty(n, np.float32)
    prev = None
    for a in range(0, n, 4096):                     # (in blocks: a 20-minute video at once would be a lot)
        b = min(n, a + 4096)
        idx = (np.arange(a, b) * HOP)[:, None] + np.arange(NFFT)[None, :]
        mag = np.log1p(100 * np.abs(np.fft.rfft(x[idx] * win, axis=1)))
        first = mag[:1] if prev is None else prev
        d = np.diff(np.vstack([first, mag]), axis=0)
        out[a:b] = np.maximum(d, 0).sum(axis=1)
        prev = mag[-1:]
    k = FPS                                          # (minus its one-second average: a curve of changes)
    c = np.cumsum(np.concatenate([[0], out]))
    lo = np.clip(np.arange(n) - k // 2, 0, n); hi = np.clip(np.arange(n) + k // 2, 0, n)
    return (out - (c[hi] - c[lo]) / np.maximum(1, hi - lo)).astype(np.float32)


def anchors(es, ev):
    """[(song s, video s, score)]: each WIN-long piece of the song's curve found clearly in the video's."""
    import numpy as np
    out = []
    if len(es) < WIN or len(ev) < WIN:
        return out
    size = 1 << int(np.ceil(np.log2(len(ev) + WIN)))
    EV = np.fft.rfft(ev.astype(np.float64), size)
    c1 = np.concatenate([[0], np.cumsum(ev.astype(np.float64))])
    c2 = np.concatenate([[0], np.cumsum(ev.astype(np.float64) ** 2)])
    m = len(ev) - WIN + 1
    s1 = c1[WIN:WIN + m] - c1[:m]
    s2 = c2[WIN:WIN + m] - c2[:m]
    vnorm = np.sqrt(np.maximum(s2 - s1 * s1 / WIN, 1e-12))
    away = FPS // 2
    for start in range(0, len(es) - WIN + 1, STEP):
        p = es[start:start + WIN].astype(np.float64)
        p = p - p.mean()
        pn = np.sqrt((p * p).sum())
        if pn < 1e-6:
            continue                                 # (silence: nothing to find)
        corr = np.fft.irfft(EV * np.conj(np.fft.rfft(p, size)), size)[:m]
        ncc = corr / (vnorm * pn)
        k = int(np.argmax(ncc))
        best = float(ncc[k])
        rest = ncc.copy(); rest[max(0, k - away):k + away + 1] = -1
        second = float(rest.max()) if len(rest) else -1
        if best >= MIN_SCORE and best - second >= MIN_LEAD:
            out.append((start / FPS, k / FPS, best))
    return out


def edges(es, ev, o1, o2, lo, hi):
    """Between two runs (offsets o1 then o2, in frames), over the song's frames lo..hi: where the first stops
    matching and the second starts (2 s pieces, a tenth of a second apart). A scene put in the video: they
    meet. A part of the song cut out of it: there's a gap between them, the part that isn't in the video."""
    import numpy as np
    w, th = 2 * FPS, 0.4

    def good(f, o):
        if f < 0 or f + w > len(es) or f + o < 0 or f + o + w > len(ev):
            return False
        a = es[f:f + w].astype(np.float64); b = ev[f + o:f + o + w].astype(np.float64)
        a -= a.mean(); b -= b.mean()
        d = np.sqrt((a * a).sum() * (b * b).sum())
        return d > 1e-9 and (a * b).sum() / d >= th
    starts = range(max(0, lo), max(lo, hi - w) + 1, FPS // 10)
    ok1 = [f for f in starts if good(f, o1)]
    ok2 = [f for f in starts if good(f, o2)]
    end1 = (ok1[-1] + w) if ok1 else lo
    start2 = ok2[0] if ok2 else hi
    if end1 >= start2:                               # (they overlap: they meet halfway through it)
        end1 = start2 = (end1 + start2) // 2
    return end1, start2


def runs(found, song_len, es=None, ev=None):
    """The map from the anchors: [[from, to, offset]] over the song, in order (see the top). A part of the
    song that isn't in the video is a gap between one run's end and the next one's start."""
    groups = []
    for s, v, sc in found:
        off = v - s
        if groups and abs(off - groups[-1]["off"]) <= SAME:
            g = groups[-1]; g["a"].append((s, off, sc)); g["off"] = sorted(o for _, o, _ in g["a"])[len(g["a"]) // 2]
        else:
            groups.append({"a": [(s, off, sc)], "off": off})
    # a run has to be three pieces or more (a song repeats itself: one or two can be a chorus found
    # in the wrong place; tried on the library, 2026-11-23)
    groups = [g for g in groups if len(g["a"]) >= MIN_RUN]
    # the video goes forward with the song: a run that would make it go back is dropped
    kept = []
    for g in groups:
        s0 = g["a"][0][0]
        if kept:
            last = kept[-1]
            if s0 + g["off"] < last["a"][-1][0] + last["off"] - 1:
                continue
        kept.append(g)
    # merge neighbours that ended up the same, then make them cover the song: each change halfway between
    merged = []
    for g in kept:
        if merged and abs(g["off"] - merged[-1]["off"]) <= SAME:
            merged[-1]["a"] += g["a"]
        else:
            merged.append(g)
    segs = []
    for i, g in enumerate(merged):
        if i == 0:
            segs.append([0.0, None, round(g["off"], 2)])
            continue
        prev = merged[i - 1]
        lo, hi = int(prev["a"][-1][0] * FPS), int(g["a"][0][0] * FPS) + WIN
        if es is not None and ev is not None:
            e1, s2 = edges(es, ev, round(prev["off"] * FPS), round(g["off"] * FPS), lo, hi)
        else:
            e1 = s2 = (lo + WIN + g["a"][0][0] * FPS) // 2
        segs[-1][1] = round(e1 / FPS, 2)
        segs.append([round(s2 / FPS, 2), None, round(g["off"], 2)])
    if segs:
        segs[-1][1] = round(max(song_len, segs[-1][0]), 2)
    return segs


def align_curves(es, ev):
    found = anchors(es, ev)
    song_len = len(es) / FPS
    pieces = max(1, (len(es) - WIN) // STEP + 1)
    segs = runs(found, song_len, es, ev) if len(found) / pieces >= MIN_COVER else []
    return {"segments": segs, "score": round(sum(a[2] for a in found) / len(found), 3) if found else 0,
            "covered": round(len(found) / pieces, 3), "v": VERSION}


def align(song_path, video_path, ff):
    with _one:
        return align_curves(onsets(sound(song_path, ff)), onsets(sound(video_path, ff)))


class Store:
    """Answers kept (folder/<song>-<video>.json), each with the two files' sizes and times: either changed, worked out again."""
    def __init__(self, folder):
        self.folder = folder

    def get(self, song_rk, video_rk, song_path, video_path, ff):
        key = [os.path.getsize(song_path), int(os.path.getmtime(song_path)), os.path.getsize(video_path),
               int(os.path.getmtime(video_path)), VERSION]
        f = os.path.join(self.folder, f"{song_rk}-{video_rk}.json")
        try:
            with open(f, encoding="utf-8") as fh:
                d = json.load(fh)
            if d.get("key") == key:
                return d["map"]
        except (OSError, ValueError, KeyError):
            pass
        m = align(song_path, video_path, ff)
        os.makedirs(self.folder, exist_ok=True)
        tmp = f + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump({"key": key, "map": m}, fh)
        os.replace(tmp, f)
        return m
