r"""What's This Song? (recognise.py and app.py's /api/recognise, 9 Dec 2026), with stand-ins only: made-up
recordings (tones and silence made by ffmpeg here, in memory), made-up Shazam answers, a made-up library, and
nothing written outside a temporary folder. Shazam itself is never asked. Run:
    python -I check_recognise.py C:\path\to\StormAmp

What's checked: every format a browser records in is read (WebM/Opus, MP4/AAC, Ogg, WAV) and made into the
WAV the fingerprint needs, with its length filled in; too long, too short, empty or not sound at all is said
plainly; a silent recording isn't sent; Shazam's answer read (and odd ones not trusted); the library's own
copy found, not someone else's song with the same name; each person's choice and list kept apart and
cleared; the endpoints refuse anyone who hasn't turned it on, and API keys altogether.
"""
import base64
import os
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else ".."]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app                      # noqa: E402
import mvmove                   # noqa: E402
import recognise as recog       # noqa: E402
from matcher import Library     # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


FF = mvmove.tool("ffmpeg")
if not FF:
    print("SKIP  ffmpeg isn't installed here: the recordings can't be made")
    sys.exit(0)


def clip(src, fmt, codec, secs=10, extra=()):
    """A made-up recording, as a browser would send it: ffmpeg's own test sound, in memory."""
    r = subprocess.run([FF, "-v", "error", "-f", "lavfi", "-i", f"{src}:d={secs}" if "=" in src else f"{src}=d={secs}",
                        "-c:a", codec, *extra, "-f", fmt, "-"], capture_output=True)
    return r.stdout


TONE = "sine=f=440"
SILENT = "anullsrc=r=48000:cl=mono"

# ---- reading what browsers record
for label, fmt, codec, extra in (("WebM/Opus (Chrome, Android, Windows app)", "webm", "libopus", ()),
                                 ("MP4/AAC (Safari on iPhone)", "mp4", "aac", ("-movflags", "frag_keyframe+empty_moov")),
                                 ("Ogg/Opus (Firefox)", "ogg", "libopus", ()),
                                 ("WAV", "wav", "pcm_s16le", ())):
    data = clip(TONE, fmt, codec, extra=extra)
    wav = recog.to_wav(data, FF)
    n = int.from_bytes(wav[40:44], "little")
    check(f"{label}: read, 16 kHz mono with its length filled in",
          wav[:4] == b"RIFF" and wav[8:16] == b"WAVEfmt " and int.from_bytes(wav[24:28], "little") == 16000
          and int.from_bytes(wav[22:24], "little") == 1 and n == len(wav) - 44 and abs(n - 320000) <= 3200,
          (len(data), n))

long = recog.to_wav(clip(TONE, "webm", "libopus", secs=40), FF)
check("a long recording is cut to CLIP_MAX seconds", abs((len(long) - 44) - recog.CLIP_MAX * 32000) <= 3200, len(long))


def refused(name, f, status):
    try:
        f()
        check(name, False, "not refused")
    except recog.RecogniseError as e:
        check(name, e.status == status, (e.status, str(e)))


refused("nothing recorded", lambda: recog.to_wav(b"", FF), 400)
refused("not sound at all", lambda: recog.to_wav(b"<html>hello</html>" * 50, FF), 400)
refused("under a second", lambda: recog.to_wav(clip(TONE, "webm", "libopus", secs=0.4), FF), 400)
refused("too big to be a short recording", lambda: recog.to_wav(b"\0" * (recog.MAX_BYTES + 1), FF), 413)
refused("no ffmpeg on the PC", lambda: recog.to_wav(b"x" * 100, None), 503)

check("a silent recording is silent", recog.quiet(recog.to_wav(clip(SILENT, "webm", "libopus"), FF)))
check("a tone isn't", not recog.quiet(recog.to_wav(clip(TONE, "webm", "libopus"), FF)))

# ---- Shazam's answers (made up, in the shape it answers in)
ANSWER = {"matches": [{"id": "1", "offset": 31.2, "frequencyskew": 0.0001, "timeskew": 0.0002}],
          "track": {"key": "123", "title": "Kickstart My Heart", "subtitle": "Mötley Crüe", "isrc": "USEE10001992",
                    "url": "https://www.shazam.com/track/123/kickstart-my-heart",
                    "images": {"coverart": "https://is1-ssl.mzstatic.com/a/400x400.jpg",
                               "coverarthq": "https://is1-ssl.mzstatic.com/a/800x800.jpg"},
                    "sections": [{"type": "SONG", "metadata": [{"title": "Album", "text": "Dr. Feelgood"},
                                                                {"title": "Label", "text": "Elektra"},
                                                                {"title": "Released", "text": "1989"}]},
                                 {"type": "LYRICS", "text": ["..."]}]}}
f = recog.parse(ANSWER)
check("Shazam's answer read", f == {"title": "Kickstart My Heart", "artist": "Mötley Crüe", "album": "Dr. Feelgood",
                                    "year": 1989, "art": "https://is1-ssl.mzstatic.com/a/800x800.jpg",
                                    "isrc": "USEE10001992", "shazam": "https://www.shazam.com/track/123/kickstart-my-heart"}, f)
check("no match: None", recog.parse({"matches": [], "tagid": "x", "retryms": 5000}) is None)
check("not an answer at all: None", recog.parse(None) is None and recog.parse("oops") is None and recog.parse({"track": "x"}) is None)
odd = recog.parse({"track": {"title": "Song", "images": {"coverart": "javascript:alert(1)"}, "url": "https://evil.example/x",
                             "sections": [{"metadata": [{"title": "Released", "text": "soon"}]}, "junk"]}})
check("an odd answer: only what's safe kept (no non-https art, no other site's link, no made-up year)",
      odd["art"] == "" and odd["shazam"] == "" and odd["year"] is None and odd["artist"] == "", odd)

asked = []
tone = clip(TONE, "webm", "libopus")
got = recog.name_it(tone, FF, ask=lambda wav: (asked.append(len(wav)), ANSWER)[1])
check("name_it: the WAV is what's asked about, the answer read", got == (f, False) and asked and asked[0] > 300000, (got, asked))
asked.clear()
got = recog.name_it(clip(SILENT, "webm", "libopus"), FF, ask=lambda wav: (asked.append(1), ANSWER)[1])
check("name_it: a silent recording isn't sent to Shazam", got == (None, True) and not asked, (got, asked))


def boom(wav):
    raise recog.RecogniseError(502, "Shazam couldn't be asked just now. Try again in a minute")


refused("Shazam out of reach is said plainly", lambda: recog.name_it(tone, FF, ask=boom), 502)


class RateLimited(Exception):       # (shazamio's own name for Shazam's "too many requests")
    pass


async def _limited(wav, wait=None):
    raise RateLimited("429")
_real_shazam, recog._shazam = recog._shazam, _limited
try:
    recog.ask_shazam(b"x")
    check("too many tries: said as that", False)
except recog.RecogniseError as e:
    check("too many tries: said as that, not just 'try again'", e.status == 429 and e.wait == 30 and "too many tries" in str(e), str(e))
    check("...and Shazam left alone for that long", 28 < recog.PACE.left() <= 30, recog.PACE.left())
recog._shazam = _real_shazam
recog.PACE = recog.Pace()

# ---- (29 Dec 2026) no more than 3 asks a minute, everyone's together: Shazam answers no more
now = [1000.0]
pace = recog.Pace(clock=lambda: now[0])
for _ in range(3):
    pace.take()
    now[0] += 5
refused("the fourth ask in a minute isn't made", pace.take, 429)
check("...with how long to wait", 46 < pace.left() <= 47, pace.left())
now[0] += 47.1
pace.take()
check("a minute after the first: asked again, and then only as the next grows old", 0 < pace.left() <= 5, pace.left())
pace.refused()
check("Shazam refusing all the same: a longer wait", 29 < pace.left() <= 30)


# ---- a CD's track: a song sped up is named, as not sure
def cd(answer):
    n = []
    r = recog.name_cd(clip(TONE, "webm", "libopus", secs=12), FF, ask=lambda wav: (n.append(1), answer)[1])
    return r, len(n)
def match(t, fr):
    return {**ANSWER, "matches": [{**ANSWER["matches"][0], "timeskew": t, "frequencyskew": fr}]}
(r, silent), n = cd(match(0.0001, 0.0))
check("name_cd: a sure answer", r["sure"] is True and r["title"] == f["title"] and not silent and n == 1, r)
(r, silent), n = cd(match(0.0368, 0.037))
check("name_cd: 3.7% faster: named, not sure, asked once", r["sure"] is False and r["speed"] == 3.7 and n == 1, r)
check("name_cd: no match, and silence", cd({"matches": []})[0] == (None, False) and recog.name_cd(clip(SILENT, "webm", "libopus"), FF, ask=boom) == (None, True))


# ---- a doubtful answer is asked about again (10 Dec: right answers a little skewed were turned away)
def skewed(skew, key="123"):
    return {**ANSWER, "matches": [{**ANSWER["matches"][0], "timeskew": skew}], "track": {**ANSWER["track"], "key": key}}


def asker(first, halves):
    """Shazam made up: `first` for the whole clip, then `halves` in turn for the pieces."""
    seen, left = [], list(halves)

    def ask(wav):
        seen.append((len(wav) - 44) // (recog.RATE * 2))
        return first if len(seen) == 1 else left.pop(0)
    return ask, seen


tone12 = clip(TONE, "webm", "libopus", secs=12)
ask, seen = asker(skewed(0.0001), [])
check("a sure answer: kept, asked once", recog.name_it(tone12, FF, ask=ask)[0] == f and seen == [12], seen)
ask, seen = asker(skewed(0.0017), [skewed(0.0018), skewed(0.0025)])
check("a doubtful answer both halves agree on: kept (Superfly's case)",
      recog.name_it(tone12, FF, ask=ask)[0] == f and sorted(seen) == [6, 6, 12], seen)
ask, seen = asker(skewed(0.005), [skewed(0.004), skewed(0.002, key="999")])
check("a doubtful answer a half names differently: turned away", recog.name_it(tone12, FF, ask=ask) == (None, False))
ask, seen = asker(skewed(0.005), [skewed(0.004), {"matches": []}])
check("a doubtful answer a half can't name: turned away", recog.name_it(tone12, FF, ask=ask) == (None, False))
ask, seen = asker(skewed(0.005), [skewed(0.0), skewed(0.0)])
check("halves exactly on (no skew at all): kept", recog.name_it(tone12, FF, ask=ask)[0] == f)
ask, seen = asker(skewed(0.05), [skewed(0.0001), skewed(0.0001)])
check("far too skewed: turned away without asking again", recog.name_it(tone12, FF, ask=ask) == (None, False) and seen == [12])
ask, seen = asker(skewed(0.005), [skewed(0.0001), skewed(0.0001)])
check("a doubtful answer from too short a clip: turned away (halves would be the same sound)",
      recog.name_it(clip(TONE, "webm", "libopus", secs=8), FF, ask=ask) == (None, False) and seen == [8], seen)
ask, seen = asker(skewed(0.005), [skewed(0.0001)])
_b = ask
def half_boom(wav, n=[0]):
    n[0] += 1
    return _b(wav) if n[0] < 3 else boom(wav)
refused("a half Shazam couldn't answer: said as that (audit 2026-12-11), not 'couldn't name it'",
        lambda: recog.name_it(tone12, FF, ask=half_boom), 502)
ask, seen = asker(skewed(0.005), [skewed(0.0001)])
_b2 = ask
def half_limited(wav, n=[0]):
    n[0] += 1
    if n[0] < 3:
        return _b2(wav)
    raise recog.RecogniseError(502, "Shazam is turning StormAmp away for a moment: too many tries in a short time. "
                                    "Wait a minute or two, then try again")
try:
    recog.name_it(tone12, FF, ask=half_limited)
    check("Shazam turning StormAmp away during a half's check: said as that", False)
except recog.RecogniseError as e:
    check("Shazam turning StormAmp away during a half's check: said as that", "too many tries" in str(e), str(e))
# one time limit for all the asks together (ASK_WAIT), handed to Shazam's own ask as what's left
waits = []
def slow(wav, wait, n=[0]):
    waits.append(wait)
    n[0] += 1
    time.sleep(0.4)
    return skewed(0.005) if n[0] == 1 else skewed(0.0001)
slow.takes_wait = True
_wait, recog.ASK_WAIT = recog.ASK_WAIT, 1.5
try:
    recog.name_it(tone12, FF, ask=slow)
    check("ASK_WAIT is for all the asks together: the third isn't asked once it's used up", False, waits)
except recog.RecogniseError as e:
    check("ASK_WAIT is for all the asks together: the third isn't asked once it's used up",
          e.status == 504 and len(waits) == 2 and waits[0] <= 1.5 and waits[1] < waits[0] - 0.3, (e.status, waits))
recog.ASK_WAIT = _wait
ask, seen = asker(skewed(0.005), [skewed(0.0001), skewed(0.0001)])
_halves = []
recog.name_it(tone12, FF, ask=lambda wav: (_halves.append(wav), ask(wav))[1])
check("the halves are proper WAVs of 6 s, the first and last of the clip",
      all(h[:4] == b"RIFF" and h[8:16] == b"WAVEfmt " and len(h) == 44 + 6 * recog.RATE * 2 for h in _halves[1:])
      and sorted([_halves[0][44:44 + 1000] == h[44:1044] for h in _halves[1:]]) == [False, True]
      and any(_halves[0].endswith(h[44:]) for h in _halves[1:]), [len(h) for h in _halves])

# ---- the library's own copy


def track(rk, title, artist, album, **kw):
    return {"ratingKey": rk, "title": title, "artist": artist, "albumArtist": kw.get("albumArtist", artist),
            "album": album, "albumKey": "a" + album, "artistKey": "r" + artist, "year": kw.get("year"),
            "disc": 1, "track": 1, "duration": 200000, "file": rf"M:\Music\{artist}\{album}\{title}.flac",
            "plays": 5, "rating": 8}


TRACKS = [track("1", "Kickstart My Heart", "Mötley Crüe", "Decade of Decadence"),
          track("2", "Kickstart My Heart", "Mötley Crüe", "Dr. Feelgood"),
          track("3", "Kickstart My Heart (Live)", "Mötley Crüe", "Live: Entertainment or Death"),
          track("4", "Hold On", "Wilson Phillips", "Greatest Hits"),
          track("5", "Creep", "Radiohead", "Pablo Honey"),
          track("6", "Creep", "Stone Temple Pilots", "Core"),
          track("7", "The Kids Aren't Alright", "The Offspring", "Americana")]
lib = Library([dict(t) for t in TRACKS])
check("the same album first", recog.in_library(lib, f)["ratingKey"] == "2")
check("no album named: the studio one, not the live one",
      recog.in_library(lib, {**f, "album": ""})["ratingKey"] in ("1", "2"))
check("Shazam heard the live one: the live one",
      recog.in_library(lib, {"title": "Kickstart My Heart (Live)", "artist": "Mötley Crüe", "album": ""})["ratingKey"] == "3")
check("someone else's song of the same name isn't taken",
      recog.in_library(lib, {"title": "Hold On", "artist": "Santana", "album": "Shangó"}) is None)
check("the right artist's of two",
      recog.in_library(lib, {"title": "Creep", "artist": "Stone Temple Pilots", "album": ""})["ratingKey"] == "6")
check("written another way (\"Offspring\", a curly apostrophe, feat.)",
      recog.in_library(lib, {"title": "The Kids Aren\u2019t Alright (feat. Nobody)", "artist": "Offspring", "album": ""})["ratingKey"] == "7")
check("not in the library: None", recog.in_library(lib, {"title": "Dr. Feelgood", "artist": "Mötley Crüe"}) is None)
check("no title: None", recog.in_library(lib, {"title": "", "artist": "x"}) is None)

# ---- each person's list
TMP = tempfile.mkdtemp()
h = recog.History(os.path.join(TMP, "recognised.json"))
check("off until turned on", not h.is_on("plex:1"))
h.set_on("plex:1", True)
check("turned on: for that person only", h.is_on("plex:1") and not h.is_on("plex:2"))
a = h.add("plex:1", f, now=1000)
b = h.add("plex:1", {**f, "title": "Dr. Feelgood"}, now=2000)
h.add("plex:2", f, now=1500)
again = recog.History(os.path.join(TMP, "recognised.json"))
mine = again.list("plex:1")
check("kept, newest first, read back", [e["title"] for e in mine] == ["Dr. Feelgood", "Kickstart My Heart"]
      and again.is_on("plex:1"), [e["title"] for e in mine])
check("only what was named is kept (no sound)", set(mine[0]) == {"id", "at", *recog.History.FIELDS}, sorted(mine[0]))
check("each person's own", [e["title"] for e in again.list("plex:2")] == ["Kickstart My Heart"])
h.add("plex:1", f, now=2500)
check("the same song again within the hour moves up, not twice",
      [e["title"] for e in h.list("plex:1")] == ["Kickstart My Heart", "Dr. Feelgood"])
h.add("plex:1", f, now=9000)
check("again hours later: a second entry", [e["title"] for e in h.list("plex:1")].count("Kickstart My Heart") == 2)
for i in range(recog.KEEP + 5):
    h.add("plex:3", {**f, "title": f"Song {i}"}, now=10 * i)
check("KEEP at most", len(h.list("plex:3")) == recog.KEEP and h.list("plex:3")[0]["title"] == f"Song {recog.KEEP + 4}")
gone = h.forget("plex:1", [b["id"], "nope"])
check("one taken out", gone == 1 and b["id"] not in {e["id"] for e in h.list("plex:1")})
check("all taken out, nobody else's", h.forget("plex:1") == 2 and h.list("plex:1") == [] and len(h.list("plex:2")) == 1)
h.set_on("plex:1", False)
check("turned off", not recog.History(os.path.join(TMP, "recognised.json")).is_on("plex:1"))

# ---- the endpoints (a stand-in request: no server, no Shazam)
app._lib.update(lib=lib)
app.recog_history = recog.History(os.path.join(TMP, "server.json"))


class Req:
    for _n in ("_recog_mine", "_recog_entry", "_api_recognise_get", "_api_recognise_on", "_api_recognise_forget",
               "_api_recognise", "_recog_name"):
        locals()[_n] = getattr(app.Handler, _n)

    def __init__(self, uid="plex:9", owner=False, scope=None, body=None):
        self.uid, self.owner, self.api_scope, self.body = uid, owner, scope, body or {}

    def _send(self, status, body, *a, **k):
        return status, body

    def _body(self):
        return self.body


def status_of(f):
    try:
        f()
        return 200
    except app.ApiError as e:
        return e.status


SENT = {"audio": base64.b64encode(tone).decode()}
check("an API key can't reach any of it", all(status_of(lambda g=g: g(Req(scope="read", body=SENT), None, {}, None)) == 403 for g in
      (app.Handler._api_recognise_get, app.Handler._api_recognise, app.Handler._api_recognise_on, app.Handler._api_recognise_forget)))
check("nor is any of it open to API keys or without a login",
      not any("/api/recognise" in p for s in app.API_KEY_PATHS.values() for _, p in s)
      and not any("recognise" in p for p in app.OPEN_API))
recog.available = lambda: (True, "")
app.mvmove.tool = lambda name: FF if name == "ffmpeg" else None
check("not turned on: refused, nothing sent", status_of(lambda: Req(body=SENT)._api_recognise(None, {}, None)) == 403)
try:
    Req(body=SENT)._api_recognise(None, {}, None)
except app.ApiError as e:
    check("...said with the feature's name now", str(e) == "Turn on Identify Song first", str(e))
st, d = Req(body={"on": True})._api_recognise_on(None, {}, None)
check("turned on", st == 200 and d == {"on": True})
calls = []
recog.ask_shazam = lambda wav: (calls.append(len(wav)), ANSWER)[1]
st, d = Req(body=SENT)._api_recognise(None, {}, None)
m = d["match"]
check("named, and the library's copy with it", st == 200 and m["title"] == "Kickstart My Heart" and m["track"]["ratingKey"] == "2"
      and calls, (st, m and m.get("track", {}).get("ratingKey")))
check("someone else sees no file path, plays or rating", m["track"]["file"] == "Kickstart My Heart.flac"
      and m["track"]["plays"] is None and m["track"]["rating"] is None, m["track"]["file"])
st, d = Req()._api_recognise_get(None, {}, None)
check("in their Recognised list, with the library's copy", d["on"] and d["ready"] and len(d["history"]) == 1
      and d["history"][0]["track"]["ratingKey"] == "2")
check("nobody else's list", Req(uid="plex:8")._api_recognise_get(None, {}, None)[1]["history"] == [])
# (audit 2026-12-11: the library's answer kept with each song until the library is read again, not searched each time)
searched = []
_search = lib.search
lib.search = lambda *a, **k: (searched.append(a[0]), _search(*a, **k))[1]
app.recog_history.add("plex:9", {"title": "Not In The Library", "artist": "Nobody"})
Req()._api_recognise_get(None, {}, None)
n_first = len(searched)
d2 = Req()._api_recognise_get(None, {}, None)[1]
check("Identify Song opened again: no library search, the same answers", n_first >= 1 and len(searched) == n_first
      and d2["history"][1]["track"]["ratingKey"] == "2" and d2["history"][0]["track"] is None, (n_first, searched))
_was = app._lib.get("loadedAt")
app._lib["loadedAt"] = "read again"
_br = app.link_info
app.link_info = lambda kind, key: None
Req()._api_recognise_get(None, {}, None)
app._lib["loadedAt"], app.link_info = _was, _br
check("...looked up again once the library is read again", len(searched) > n_first, searched)
lib.search = _search
app.recog_history.forget("plex:9", [app.recog_history.list("plex:9")[0]["id"]])
recog.ask_shazam = lambda wav: {"matches": []}
st, d = Req(body=SENT)._api_recognise(None, {}, None)
check("no match: said, nothing added", d == {"match": None, "silent": False} and len(app.recog_history.list("plex:9")) == 1, d)
st, d = Req(body={"audio": base64.b64encode(clip(SILENT, "webm", "libopus")).decode()})._api_recognise(None, {}, None)
check("silence: said as silence", d == {"match": None, "silent": True}, d)
check("not base64: 400", status_of(lambda: Req(body={"audio": "%%%"})._api_recognise(None, {}, None)) == 400)
recog.ask_shazam = boom
check("Shazam out of reach: 502", status_of(lambda: Req(body=SENT)._api_recognise(None, {}, None)) == 502)
recog.available = lambda: (False, "Song recognition isn't installed")
check("not installed: 503 with why", status_of(lambda: Req(body=SENT)._api_recognise(None, {}, None)) == 503
      and Req()._api_recognise_get(None, {}, None)[1]["ready"] is False)
check("forget needs ids or all", status_of(lambda: Req(body={})._api_recognise_forget(None, {}, None)) == 400)
check("forget all", Req(body={"all": True})._api_recognise_forget(None, {}, None)[1] == {"gone": 1}
      and app.recog_history.list("plex:9") == [])
Req(uid="plex:7", body={"on": True})._api_recognise_on(None, {}, None)
recog.available = lambda: (True, "")
st7 = [status_of(lambda: Req(uid="plex:7", body={"audio": "%%%"})._api_recognise(None, {}, None)) for _ in range(7)]
check("a person's limit: RECOG_MOST a minute, then a plain 429", st7 == [400] * 6 + [429], st7)
try:
    Req(uid="plex:7", body={"audio": "%%%"})._api_recognise(None, {}, None)
except app.ApiError as e:
    check("...said plainly", "Wait a minute" in str(e), str(e))
check("...someone else isn't held back by it", status_of(lambda: Req(uid="plex:6", body={"audio": "%%%"})._api_recognise(None, {}, None)) != 429)
check("no recording is kept anywhere in the data folder",
      not any(fn.endswith((".webm", ".wav", ".mp4", ".ogg")) for _, _, fs in os.walk(app.DATA) for fn in fs))

# ---- the page asks for covers in a size the server makes (10 Dec: it asked for 160, was refused, pictures broken)
import re  # noqa: E402
_js = open(os.path.join(os.path.dirname(app.__file__), "static", "recognise.js"), encoding="utf-8").read()
_sizes = re.findall(r"thumbUrl\([^,)]*,\s*(\d+)\)", _js)
_allowed = re.search(r"size not in \(([^)]*)\)", open(app.__file__, encoding="utf-8").read()).group(1)
check("recognise.js's cover sizes are ones /api/thumb makes", bool(_sizes) and all(f'"{x}"' in _allowed for x in _sizes),
      (_sizes, _allowed))

print(f"\n{'FAILED' if fails else 'all passed'}")
sys.exit(1 if fails else 0)
