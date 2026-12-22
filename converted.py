"""Tracks converted to MP3 by Plex, kept whole on this PC so they can be sent like any file:
with a length and Range requests, so players can seek in them.

Plex's conversion streams with no length and no seek table (its MP3s are variable bitrate,
about 150 kbps; it takes no bitrate setting), so a player can't seek in it as it comes. Here
the whole conversion is read (a few seconds a track), given a Xing header (frame count, size
and a table of contents, which browsers and Android's player use to seek in variable-bitrate
MP3s) and kept in cache/converted. The oldest go once there's more than LIMIT bytes.
"""
import http.client
import os
import re
import struct
import contextlib
import threading
import time

LIMIT = 2_000_000_000
IN_USE = 600                   # s since it was last handed out before a conversion may go to make room (_prune)
# Layer III by MPEG version (the header's version bits: 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5;
# Plex makes MPEG-2 for low sample rate sources): bitrates (kbps), sample rates, samples a frame
BITRATES = {3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0],
            2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]}
BITRATES[0] = BITRATES[2]
RATES = {3: [44100, 48000, 32000, 0], 2: [22050, 24000, 16000, 0], 0: [11025, 12000, 8000, 0]}
SAMPLES = {3: 1152, 2: 576, 0: 576}

# a lock for each file name while anyone is making or waiting for it, let go after (one per name, kept for good,
# only grew: audit 2026-11-20)
_locks = {}                    # name -> [lock, how many are using it]
_locks_lock = threading.Lock()


@contextlib.contextmanager
def _lock(name):
    with _locks_lock:
        e = _locks.setdefault(name, [threading.Lock(), 0])
        e[1] += 1
    try:
        with e[0]:
            yield
    finally:
        with _locks_lock:
            e[1] -= 1
            if not e[1]:
                _locks.pop(name, None)


def _frame(d, i):
    """(size, sample rate, header bytes, MPEG version) of a Layer III frame at d[i], or None."""
    if i + 4 > len(d) or d[i] != 0xFF or (d[i + 1] & 0xE6) != 0xE2:  # sync, Layer III
        return None
    v = (d[i + 1] >> 3) & 3
    if v not in BITRATES:
        return None
    br, sr = BITRATES[v][d[i + 2] >> 4], RATES[v][(d[i + 2] >> 2) & 3]
    if not br or not sr:
        return None
    return SAMPLES[v] * 125 * br // sr + ((d[i + 2] >> 1) & 1), sr, d[i:i + 4], v


def add_seek_table(d):
    """(bytes, seconds): the MP3 bytes d with a Xing frame (frames, bytes, table of contents)
    in front of its audio, in place of any tag frame the encoder put there, and how long the
    audio is. Unchanged (and 0 s) if it isn't MPEG Layer III."""
    start = 10 + ((d[6] << 21) | (d[7] << 14) | (d[8] << 7) | d[9]) if d[:3] == b"ID3" else 0
    first = _frame(d, start)
    if not first:
        return d, 0
    mono, v = (first[2][3] >> 6) == 3, first[3]
    side = (17 if mono else 32) if v == 3 else (9 if mono else 17)
    # the encoder's own tag frame (no audio; it can't know the length while streaming)
    if d[start + 4 + side:start + 8 + side] in (b"Xing", b"Info", b"LAME"):
        start_audio = start + first[0]
    else:
        start_audio = start
    positions, i, rate = [], start_audio, first[1]
    while (f := _frame(d, i)):
        positions.append(i)
        i += f[0]
    if len(positions) < 10:
        return d, 0
    # the Xing frame: the first frame's header at 128 kbps (MPEG-1; 80 for the others), no CRC, no padding
    h = bytearray(first[2])
    h[1] |= 0x01
    h[2] = (9 << 4) | (h[2] & 0x0C)
    size = SAMPLES[v] * 125 * BITRATES[v][9] // rate
    total = size + len(d) - start_audio
    toc = bytes(min(255, (size + positions[len(positions) * k // 100] - start_audio) * 256 // total) for k in range(100))
    tag = bytes(h) + b"\0" * side + b"Xing" + struct.pack(">III", 7, len(positions), total) + toc
    return d[:start] + tag + b"\0" * (size - len(tag)) + d[start_audio:], len(positions) * SAMPLES[v] / rate


def path_for(folder, rk, part, kbps=320):
    """Where a track's conversion is kept: by its Plex file (part id and timestamp), so a
    replaced file is converted afresh, and its bitrate (320, the best, has none: as before
    there were others)."""
    m = re.fullmatch(r"/library/parts/(\d+)/(\d+)/file(\.\w+)?", part or "")
    name = f"{rk}-{m.group(1)}-{m.group(2)}" if m else str(rk)
    return os.path.join(folder, name + ("" if kbps == 320 else f"-{kbps}k") + ".mp3")


def kept(folder, rk, part, kbps=320):
    """The path of the track's conversion if it's kept already, else None."""
    path = path_for(folder, rk, part, kbps)
    return path if os.path.isfile(path) else None


def get(folder, rk, part, convert, seconds, kbps=320):
    """The path of the track's whole conversion, made with convert() (an open stream from
    Plex) if it isn't kept yet. Several asking for the same track wait for one conversion.
    `seconds` is how long the track is (0 if unknown): a conversion much shorter was cut off.
    `kbps` is the bitrate convert() asks for (it's in the name it's kept by)."""
    path = path_for(folder, rk, part, kbps)
    with _lock(path):
        if os.path.isfile(path):
            os.utime(path)  # recently used
            return path
        os.makedirs(folder, exist_ok=True)
        for attempt in (1, 2):  # now and then Plex stops a conversion early: once more
            with convert() as r:
                try:
                    d = r.read()
                except http.client.IncompleteRead as e:  # Plex often ends without the last chunk marker
                    d = e.partial
            d, got = add_seek_table(d)
            if got >= 1 and not (seconds and got < seconds - 3):
                break
            if attempt == 2:
                raise IOError(f"the conversion stopped short ({got:.0f} of {seconds:.0f} s)")
        tmp = f"{path}.{threading.get_ident()}.part"
        with open(tmp, "wb") as f:
            f.write(d)
        os.replace(tmp, path)
    _prune(folder)
    return path


def _prune(folder):
    try:
        files = [(e.stat().st_mtime, e.stat().st_size, e.path) for e in os.scandir(folder) if e.name.endswith(".mp3")]
    except OSError:
        return
    total = sum(s for _, s, _ in files)
    for _, s, p in sorted(files):
        if total <= LIMIT:
            break
        # (looked at again under its own lock: one get() has just handed out - its time is set as it's returned - is
        # never taken away before it's opened, audit 2026-12-11 L17. The list above can be older than that.)
        with _lock(p):
            try:
                if time.time() - os.stat(p).st_mtime < IN_USE:
                    continue
                os.remove(p)
                total -= s
            except OSError:
                pass
    # leftovers of conversions that never finished
    for e in os.scandir(folder):
        if e.name.endswith(".part") and time.time() - e.stat().st_mtime > 600:
            try:
                os.remove(e.path)
            except OSError:
                pass
