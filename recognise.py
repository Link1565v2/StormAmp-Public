"""What's This Song? (9 Dec 2026, the owner's ask: "Shazam like feature?"): a few seconds heard through a
phone's or computer's microphone, named by Shazam, then played, added to a playlist or looked for on the
music services as StormAmp does anything else.

How it's named: shazamio (MIT, on PyPI since March 2021, kept up to date by its authors), in the server's
own Python. Its Rust part makes Shazam's fingerprint of the sound here, and only that fingerprint goes to
Shazam's servers, as the Shazam app itself sends; the recording doesn't leave the StormAmp PC. It's not an
official Shazam service (there isn't one to sign up for that isn't Apple's): if Shazam changes how it's
asked, naming stops working until shazamio catches up, and the page says it couldn't ask.

Privacy (the owner's rules): it's each person's own choice, asked the first time (the page's "Turn On",
kept with their list in recognised.json: History); the recording is sent only when they tap, at most CLIP_MAX seconds,
and is held in memory while it's named, never written to a file or the log. What was named (not the
sound) is kept in their own "Recognised" list, which they can clear.

Everything here works on plain bytes and dicts, with the naming handed in (`ask`), so it's all tested
with made-up answers and made-up sound: tests/check_recognise.py.
"""
import asyncio
import os
import re
import struct
import subprocess
import threading
import time
import uuid

import jsonstore
from matcher import artists_agree, core, norm

CLIP_MAX = 15               # seconds of sound used at most (the page sends about 12)
RATE = 16000                # what Shazam's fingerprint is made from: mono, 16 kHz, 16-bit
MAX_BYTES = 3 * 1024 * 1024  # a 10 s clip is 20-200 kB in any of the browsers' own formats
ASK_WAIT = 25               # seconds Shazam is waited for at most, all asks of one recording together (sure())
KEEP = 200                  # entries in each person's Recognised list, newest kept
# Shazam's answers come with how far the match is skewed in time and pitch. Wrong answers tend to be skewed
# more: shazamio's authors found 1e-3 turned away 23 of 28 wrong answers and 15 of 611 right ones. A wrong
# song named is worse than "try again", so an answer within that is taken as it is...
MAX_SKEW = 1e-3
# ...but turning the rest away lost right ones (10 Dec: "Couldn't name that one" while Shazam's own app
# named it; 4 Non Blondes' Superfly is 0.0017 skewed even from the CD). So an answer skewed up to
# CONFIRM_SKEW is asked about again with the clip's first and last HALF_S seconds, each on its own, and
# kept only when both name the same song: a wrong answer is a chance likeness, it doesn't come back twice.
# Over CONFIRM_SKEW is sound played faster or slower than the record, or wrong: turned away.
CONFIRM_SKEW = 0.02
HALF_S = 6


class RecogniseError(Exception):
    def __init__(self, status, msg, wait=0):
        """wait: seconds until Shazam can be asked again, when that's what's wrong."""
        super().__init__(msg)
        self.status, self.wait = status, wait


class Pace:
    """How often Shazam is asked, by everyone here together: it counts by address. Measured 29 Dec 2026, one song asked
    about over and over: every 12 s, the first 3 were answered, the next 2 refused, then one answered as the first was a
    minute old; every 21 s, all were. So MOST in SECS seconds, and the next is refused here, with how long to wait,
    rather than there (a refusal there may well make the wait longer)."""
    MOST, SECS, HELD = 3, 62, 30

    def __init__(self, clock=time.monotonic):
        self._clock, self._lock, self._asks, self._held = clock, threading.Lock(), [], 0.0

    def _left(self, now):
        self._asks = [t for t in self._asks if t > now - self.SECS]
        full = self._asks[-self.MOST] + self.SECS - now if len(self._asks) >= self.MOST else 0
        return max(0, full, self._held - now)

    def left(self):
        """Seconds until Shazam can be asked (0: now)."""
        with self._lock:
            return self._left(self._clock())

    def take(self):
        """An ask about to be made, counted; RecogniseError(429, wait) when it's too soon."""
        with self._lock:
            now = self._clock()
            left = self._left(now)
            if left <= 0:
                self._asks.append(now)
                return
        raise too_soon(left)

    def refused(self):
        """Shazam said "too many requests" all the same: left alone for a while."""
        with self._lock:
            self._held = self._clock() + self.HELD


def too_soon(left):
    n = int(left) + 1
    return RecogniseError(429, f"Shazam only names about {Pace.MOST} songs a minute for StormAmp. Try again in {n} second{'' if n == 1 else 's'}", n)


PACE = Pace()


def available():
    """(True, "") when shazamio can be used here, else (False, why) in words for the page."""
    try:
        import shazamio  # noqa: F401
        return True, ""
    except Exception:       # (not installed, or a part of it missing or broken)
        return False, "Song recognition isn't installed on the StormAmp server (it needs the shazamio package)"


def to_wav(data, ffmpeg, secs=CLIP_MAX):
    """The browser's recording (WebM/Opus, MP4/AAC, Ogg, WAV - whatever it made) as a WAV of `secs`
    seconds at most, mono, RATE a second, made by ffmpeg in memory: nothing written to disk."""
    if not data:
        raise RecogniseError(400, "Nothing was recorded")
    if len(data) > MAX_BYTES:
        raise RecogniseError(413, "That recording is too long")
    if not ffmpeg:
        raise RecogniseError(503, "ffmpeg isn't installed on the StormAmp PC (winget install Gyan.FFmpeg)")
    try:
        r = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-v", "error", "-i", "pipe:0", "-t", str(secs),
                            "-vn", "-ac", "1", "-ar", str(RATE), "-f", "s16le", "pipe:1"],
                           input=data, capture_output=True, timeout=30,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired:
        raise RecogniseError(500, "The recording took too long to read") from None
    pcm = r.stdout
    pcm = pcm[:len(pcm) - len(pcm) % 2]
    if r.returncode != 0 or len(pcm) < RATE * 2:     # (under a second of sound: nothing to go on)
        raise RecogniseError(400, "That recording couldn't be read" if r.returncode else "That recording was too short")
    # (ffmpeg writing a WAV to a pipe can't go back to fill in its length, and the fingerprint maker won't
    # read one without: so the plain samples, and the header written here)
    return (b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVE" +
            b"fmt " + struct.pack("<IHHIIHH", 16, 1, 1, RATE, RATE * 2, 2, 16) +
            b"data" + struct.pack("<I", len(pcm)) + pcm)


def quiet(wav):
    """Is the recording all but silent (the microphone off, or blocked)? Then there's nothing to send."""
    pcm = wav[44:]
    if len(pcm) < 2:
        return True
    n = len(pcm) // 2
    vals = struct.unpack(f"<{n}h", pcm[:n * 2])
    step = max(1, n // 20000)
    peak = max(abs(v) for v in vals[::step])
    return peak < 60            # (out of 32767: about -55 dB)


async def _shazam(wav, wait=ASK_WAIT):
    """Shazam's own answer for the sound (its JSON, as shazamio gives it), waited for `wait` seconds at most."""
    from aiohttp_retry import ExponentialRetry
    from shazamio import Shazam
    from shazamio.client import HTTPClient
    # (shazamio's own would try 20 times over a minute or more: someone's waiting with their phone held up)
    client = HTTPClient(retry_options=ExponentialRetry(attempts=3, max_timeout=4, statuses={500, 502, 503, 504}))
    # (not 429: asked again within seconds, "too many requests" was only said again, 29 Dec)
    try:
        async with Shazam(endpoint_country="AU", http_client=client) as sh:
            return await asyncio.wait_for(sh.recognize(wav), wait)     # (the skew is judged in sure())
    finally:
        await client.close()


def ask_shazam(wav, wait=ASK_WAIT):
    """Shazam's answer for the sound, or RecogniseError(502) when it couldn't be asked (504: not within `wait` s;
    429: too many asks, here or there, with how long to wait)."""
    PACE.take()
    try:
        return asyncio.run(_shazam(wav, wait))
    except (asyncio.TimeoutError, TimeoutError):
        raise RecogniseError(504, "Shazam didn't answer in time. Try again") from None
    except Exception as e:
        print(f"Song recognition: Shazam couldn't be asked: {type(e).__name__}: {str(e)[:200]}", flush=True)
        # (10 Dec: "Try again in a minute" didn't say Shazam was turning StormAmp away, so it wasn't noticed)
        if type(e).__name__ == "RateLimited" or getattr(e, "status", None) == 429:
            PACE.refused()
            raise RecogniseError(429, "Shazam is turning StormAmp away for a moment: too many tries in a short time. "
                                      f"Try again in {Pace.HELD} seconds", Pace.HELD) from None
        raise RecogniseError(502, "Shazam couldn't be asked just now. Try again in a minute") from None


ask_shazam.takes_wait = True        # (sure() hands it what's left of ASK_WAIT; a check's own ask takes the sound only)


def _ask(ask, wav, end):
    """One ask of Shazam within what's left of the recording's ASK_WAIT (audit 2026-12-11: each of the up to three asks
    had ASK_WAIT of its own, so naming could take over a minute while holding one of the two slots)."""
    left = end - time.monotonic()
    if left < 1:
        raise RecogniseError(504, "Shazam didn't answer in time. Try again")
    return ask(wav, left) if getattr(ask, "takes_wait", False) else ask(wav)


def _meta(track, name):
    for sec in track.get("sections") or []:
        for m in sec.get("metadata") or [] if isinstance(sec, dict) else []:
            if isinstance(m, dict) and str(m.get("title") or "").lower() == name.lower():
                return str(m.get("text") or "").strip()
    return ""


def parse(answer):
    """What Shazam named (its answer, as JSON) as the page shows it: {"title", "artist", "album", "year",
    "art", "isrc", "shazam"}, or None for no match. Anything missing or odd in the answer is left out."""
    if not isinstance(answer, dict):
        return None
    t = answer.get("track")
    if not isinstance(t, dict) or not t.get("title"):
        return None
    imgs = t.get("images") if isinstance(t.get("images"), dict) else {}
    art = str(imgs.get("coverarthq") or imgs.get("coverart") or "")
    year = _meta(t, "Released")
    url = str(t.get("url") or "")
    return {"title": str(t.get("title")).strip()[:300],
            "artist": str(t.get("subtitle") or "").strip()[:300],
            "album": _meta(t, "Album")[:300],
            "year": int(year) if re.fullmatch(r"\d{4}", year) else None,
            "art": art if art.startswith("https://") else "",
            "isrc": str(t.get("isrc") or "")[:20],
            "shazam": url if url.startswith("https://www.shazam.com/") else ""}


def name_it(data, ffmpeg, ask=None):
    """The browser's recording, named: (parse()'s dict or None when nothing matched, silent: True when
    the recording was all but silent and wasn't sent). Raises RecogniseError for what the person should
    be told. `ask` is Shazam (ask_shazam) unless a check hands in its own."""
    wav = to_wav(data, ffmpeg)
    if quiet(wav):
        return None, True
    return parse(sure(wav, ask or ask_shazam)), False


def name_cd(data, ffmpeg, ask=None):
    """A few seconds of a CD's track, named: (parse()'s dict or None, silent), the dict with "sure" and "speed" as well.
    Asked once. A mixtape's songs are often sped up or slowed down, which sure() turns away as too skewed (29 Dec: the
    owner's first two were, by 3.7%): here it's given as not sure, with how much faster (+) or slower (-) in percent it
    plays than the record, to be checked against another part of the track, or by the person."""
    wav = to_wav(data, ffmpeg)
    if quiet(wav):
        return None, True
    answer = _ask(ask or ask_shazam, wav, time.monotonic() + ASK_WAIT)
    found, skew = parse(answer), _skew(answer)
    if not found or skew is None:
        return None, False
    return {**found, "sure": skew <= MAX_SKEW, "speed": round(float(answer["matches"][0]["frequencyskew"]) * 100, 1)}, False


def _skew(answer):
    """How skewed Shazam's first match is (the larger of time and pitch), or None for no match."""
    m = ((answer or {}).get("matches") or [None])[0] if isinstance(answer, dict) else None
    try:
        return max(abs(float(m["timeskew"])), abs(float(m["frequencyskew"])))
    except (TypeError, KeyError, ValueError):
        return None


def _key(answer):
    t = answer.get("track") if isinstance(answer, dict) else None
    return str(t.get("key") or "") if isinstance(t, dict) else ""


def _level(wav):
    """How loud the recording was, for the log (10 Dec: was the phone too far away, or too close and clipped?):
    its peak and average in dB below full scale, and how much of it was at full scale."""
    import math
    pcm = wav[44:]
    n = len(pcm) // 2
    if not n:
        return "empty"
    vals = struct.unpack(f"<{n}h", pcm[:n * 2])
    peak = max(abs(v) for v in vals) or 1
    rms = math.sqrt(sum(v * v for v in vals) / n) or 1
    clipped = sum(1 for v in vals if abs(v) >= 32000) / n
    return f"peak {20 * math.log10(peak / 32768):.0f} dB, average {20 * math.log10(rms / 32768):.0f} dB, {clipped:.1%} clipped"


def _piece(wav, start, secs):
    pcm = wav[44:][start * RATE * 2:(start + secs) * RATE * 2]
    return (b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVE" + wav[12:36] +
            b"data" + struct.pack("<I", len(pcm)) + pcm)


def sure(wav, ask):
    """Shazam's answer when it can be trusted (see MAX_SKEW, CONFIRM_SKEW), else {"matches": []}. All the asks
    together within ASK_WAIT. Shazam turning StormAmp away (too many tries), not answering in time, or not
    reachable - for the whole clip or a half - is said as that (RecogniseError), never as "couldn't name it"."""
    end = time.monotonic() + ASK_WAIT
    answer = _ask(ask, wav, end)
    skew = _skew(answer)
    if skew is not None and skew <= MAX_SKEW:
        return answer
    # (the log says why nothing was named - never what the song was, nor any of the sound)
    secs = (len(wav) - 44) // (RATE * 2)
    if skew is None or not _key(answer):
        print(f"Song recognition: Shazam found no match ({secs} s heard, {_level(wav)})", flush=True)
        return {"matches": []}
    if skew > CONFIRM_SKEW or secs < HALF_S + 3:
        print(f"Song recognition: an answer skewed {skew:.4f} turned away ({secs} s heard)", flush=True)
        return {"matches": []}
    # (one after the other, not at once: Shazam turns away quick bursts of asks)
    for start in (0, secs - HALF_S):
        # (audit 2026-12-11: a half Shazam turned away - rate limited, as bursts are, or too slow - was taken as "a
        # part of it named nothing" and the person told to get closer, so they tried again at once. Said as itself)
        h = _ask(ask, _piece(wav, start, HALF_S), end)
        if not (_key(h) == _key(answer) and _skew(h) is not None and _skew(h) <= CONFIRM_SKEW):
            print(f"Song recognition: an answer skewed {skew:.4f} turned away (a part of it named "
                  f"{'nothing' if not _key(h) else 'another song'})", flush=True)
            return {"matches": []}
    print(f"Song recognition: an answer skewed {skew:.4f} kept (both parts agreed)", flush=True)
    return answer


# ---- the library's copy, if it has one

_LIVE = re.compile(r"\b(live|demo|remix|instrumental|acoustic|karaoke|cover)\b")


def in_library(lib, found):
    """The library song that's this one (a track dict from `lib`, matcher.Library), or None. Shazam's title
    and the library's must be the same once brackets, "feat." and spelling are put aside, and the artist
    mustn't be clearly someone else. Of several (an album and a best-of), the same album first, then one
    that isn't a live or other version when Shazam's isn't, then the search's own order."""
    title, artist = (found or {}).get("title") or "", (found or {}).get("artist") or ""
    want = core(title)
    if not want:
        return None
    seen, cands = set(), []
    for q in (f"{want} {artist}", want):
        for t in lib.search(q, limit=200):
            if t["ratingKey"] in seen:
                continue
            seen.add(t["ratingKey"])
            if core(t["title"]) == want and artists_agree(t, artist):
                cands.append(t)
        if cands:
            break
    if not cands:
        return None
    album, live = norm(found.get("album")), bool(_LIVE.search(norm(title)))

    def rank(n_t):
        n, t = n_t
        return (0 if album and norm(t.get("album")) == album else 1,
                0 if bool(_LIVE.search(norm(t["title"]) + " " + norm(t.get("album")))) == live else 1,
                0 if norm(t["title"]) == norm(title) else 1, n)
    return min(enumerate(cands), key=rank)[1]


# ---- each person's Recognised list

class History:
    """Each person's choice and their Recognised list, in one file: {"on": [uids who've turned it on],
    "people": {uid: [{"id", "at", "title", "artist", "album", "year", "art", "isrc", "shazam"}, ...]}}, each list
    newest first, KEEP at most. Only what was named: never any sound."""
    FIELDS = ("title", "artist", "album", "year", "art", "isrc", "shazam")

    def __init__(self, path):
        self.path, self._lock = path, threading.Lock()
        d = jsonstore.load(path, {}) or {}
        d = d if isinstance(d, dict) else {}
        people = d.get("people") if isinstance(d.get("people"), dict) else {}
        self._d = {str(k): [e for e in v if isinstance(e, dict) and e.get("id")]
                   for k, v in people.items() if isinstance(v, list)}
        self._on = {str(u) for u in d.get("on") or [] if isinstance(u, (str, int))}

    def is_on(self, uid):
        return str(uid) in self._on

    def set_on(self, uid, on):
        with self._lock:
            had = str(uid) in self._on
            (self._on.add if on else self._on.discard)(str(uid))
            if had != bool(on):
                self._save()

    def list(self, uid):
        with self._lock:
            return [dict(e) for e in self._d.get(str(uid), [])]

    def add(self, uid, found, now=None):
        e = {"id": uuid.uuid4().hex[:12], "at": int(now if now is not None else time.time()),
             **{k: found.get(k) for k in self.FIELDS}}
        with self._lock:
            mine = self._d.setdefault(str(uid), [])
            # (the same song named again within the hour - a second try at it - moves up rather than twice)
            mine[:] = [x for x in mine if not (x.get("title") == e["title"] and x.get("artist") == e["artist"]
                                               and e["at"] - (x.get("at") or 0) < 3600)]
            mine.insert(0, e)
            del mine[KEEP:]
            self._save()
        return dict(e)

    def forget(self, uid, ids=None):
        """Take out the entries with these ids, or (ids None) all of this person's. How many went."""
        with self._lock:
            mine = self._d.get(str(uid), [])
            keep = [] if ids is None else [x for x in mine if x["id"] not in set(ids)]
            gone = len(mine) - len(keep)
            if keep:
                self._d[str(uid)] = keep
            else:
                self._d.pop(str(uid), None)
            if gone:
                self._save()
            return gone

    def _save(self):
        os.makedirs(os.path.dirname(self.path) or ".", exist_ok=True)
        jsonstore.save(self.path, {"on": sorted(self._on), "people": self._d})
