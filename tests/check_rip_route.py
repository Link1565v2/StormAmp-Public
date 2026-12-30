r"""Rip CD's upload routes through the real request handler (audit 18 Dec, L31: check_ripcd runs the module only, so
nothing ran app.py's _api_rip and _rip_body). A throwaway server on this PC (tests/_isolate.py: a temp data folder, no
Plex), a temp folder standing in for Plex's music folder, made-up tracks. No CD, no Plex, no MusicBrainz, nothing
outside this PC.

What it checks: POSTs need X-PPE (the app's PostFile sends it); who may - nobody without "rip", /track needs
rip.library and /convert rip.folder; a track refused before it was read still gets its answer to the sender, the
reason in it, however big the track (L11); the size limit, said before anything is read; an upload cut short; one that
isn't a FLAC; a track filed where its details say; the same track twice (the second told it's there, never replaced);
the same track twice AT ONCE (L8); the temp folder (rip-work) empty after every one of those, and swept of old files
at start-up (L9); /convert's answer when ffmpeg is here; a cover that couldn't be fetched isn't kept as "no cover",
and a PNG one isn't saved as cover.jpg (L10).

    python -I tests/check_rip_route.py B:/Projects/StormAmp
"""
import http.client
import json
import os
import socket
import sys
import tempfile
import threading
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402  (a temp data folder, no real Plex: before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import auth as auth_mod  # noqa: E402
import mvmove  # noqa: E402
import ripcd  # noqa: E402
from auth import OWNER  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


class FakePlex:
    _token = "x"
    machine_id = "fake-machine"
    url = "http://127.0.0.1:9"

    def as_user(self, token):
        return self

    def __getattr__(self, name):
        def no(*a, **k):
            raise app.PlexError(f"not in this stand-in: {name}")
        return no


MUSIC = tempfile.mkdtemp(prefix="check-rip-music-")
check("the stand-in music folder and rip-work are temp folders, not the real ones",
      not any(os.path.normcase(p).startswith(d) for p in (MUSIC, app.RIP_WORK) for d in _isolate.REAL)
      and os.path.normcase(app.RIP_WORK).startswith(os.path.normcase(os.environ["STORMAMP_DATA"])))
app.LAN = True
app.plex = FakePlex()
app._load_library = lambda force=False: None
app.music_folders = lambda: [{"key": "1", "name": "Music", "plex": MUSIC, "path": MUSIC, "ok": True}]
app.ytdl_refresh = lambda path: None
covers = {"calls": 0, "answer": None, "problem": "timed out"}


def fake_cover(release, group=None, fetch=None, problems=None):
    covers["calls"] += 1
    if covers["answer"] is None and covers["problem"] and problems is not None:
        problems.append(covers["problem"])
    return covers["answer"]


real_cover, ripcd.cover = ripcd.cover, fake_cover
PEOPLE = {"plex:71": [], "plex:72": ["rip", "rip.folder"], "plex:73": ["rip", "rip.library"], "plex:74": ["rip.library", "rip.folder"]}
for uid in PEOPLE:
    app.users.save(uid, "Test " + uid[-2:], None, "tok-" + uid[-2:])
    app._checked[uid] = time.time() + 10 ** 6
app.auth.settings["grants"] = {u: g for u, g in PEOPLE.items()}
srv = _isolate.serve(app)
C = auth_mod.COOKIE
tok = {u: app.auth.new_session(u) for u in [OWNER, *PEOPLE]}
NONE, FOLDER, LIBRARY, HALF = PEOPLE


def meta(n=1, title="Hit the Lights", fmt="flac", album="Kill 'Em All", **more):
    return json.dumps({"albumArtist": "Metallica", "album": album, "year": 1983, "number": n, "title": title, "format": fmt, **more})


def post(path, who, body=b"", q=None, headers=None, length=None, stop_after=None, timeout=60):
    """A POST as the Windows app sends a track (ServerApi.PostFile): the bytes as the body, the rest in the address.
    Over a plain socket, so a cut-short send and a made-up length can be tried. (status, JSON or bytes)."""
    url = path + ("?" + urllib.parse.urlencode(q) if q else "")
    h = {"Host": f"127.0.0.1:{app.PORT}", "Content-Type": "audio/flac", "X-PPE": "1", "Cookie": f"{C}={tok[who]}",
         "Content-Length": str(len(body) if length is None else length), "Connection": "close", **(headers or {})}
    h = {k: v for k, v in h.items() if v is not None}
    s = socket.create_connection(("127.0.0.1", app.PORT), timeout=timeout)
    try:
        s.sendall((f"POST {url} HTTP/1.1\r\n" + "".join(f"{k}: {v}\r\n" for k, v in h.items()) + "\r\n").encode())
        send = body if stop_after is None else body[:stop_after]
        try:
            for i in range(0, len(send), 65536):
                s.sendall(send[i:i + 65536])
        except OSError:
            pass                        # (the server stopped reading: its answer may still be there to read)
        if stop_after is not None:
            s.shutdown(socket.SHUT_WR)
        try:
            r = http.client.HTTPResponse(s, method="POST")
            r.begin()
            raw = r.read()
        except OSError as e:            # (the connection dropped with no answer: what L11 is about)
            return None, f"no answer: {type(e).__name__}"
        try:
            return r.status, json.loads(raw) if raw[:1] == b"{" else raw
        except ValueError:
            return r.status, raw
    finally:
        s.close()


def work():
    try:
        return sorted(os.listdir(app.RIP_WORK))
    except OSError:
        return []


def music():
    return sorted(os.path.relpath(os.path.join(d, f), MUSIC).replace("\\", "/") for d, _, fs in os.walk(MUSIC) for f in fs)


FLAC = b"fLaC" + os.urandom(300_000)                # (kept as FLAC it's only copied: its first four bytes are all that's read)
BIG = b"fLaC" + os.urandom(24 * 1024 * 1024)        # (far more than a connection holds unread)
Q = {"meta": meta(), "folder": "0"}

# ---- who may
SMALL = FLAC[:2000]                                 # (a refusal that isn't the rip routes' own reads no more than 64 KB first)
st, d = post("/api/rip/track", LIBRARY, SMALL, Q, headers={"X-PPE": None})
check("a POST without X-PPE is refused (the app must send it)", st == 403 and "X-PPE" in str(d), f"{st} {d}")
for who, why in ((NONE, "nothing ticked"), (HALF, "rip.library and rip.folder ticked but not rip")):
    st, d = post("/api/rip/track", who, SMALL, Q)
    check(f"/track, {why}: 403", st == 403 and "rip CDs" in str(d), f"{st} {d}")
st, d = post("/api/rip/track", FOLDER, FLAC, Q)
check("/track with rip + rip.folder only: 403, saying it's the library they can't rip into",
      st == 403 and isinstance(d, dict) and "into the library" in d.get("error", ""), f"{st} {d}")
st, d = post("/api/rip/convert", LIBRARY, FLAC, {"format": "mp3-320"})
check("/convert with rip + rip.library only: 403, saying it's a folder they can't rip into",
      st == 403 and isinstance(d, dict) and "into a folder" in d.get("error", ""), f"{st} {d}")
check("nothing filed, nothing left in rip-work by the refusals", music() == [] and work() == [], f"{music()} {work()}")

# ---- (L11) refused before the track was read: the answer still arrives, with its reason, for a big track too
t0 = time.time()
st, d = post("/api/rip/track", FOLDER, BIG, Q)
check("a 24 MB track refused for its grant: the sender gets the 403 and its words, not a dropped connection",
      st == 403 and isinstance(d, dict) and "into the library" in d.get("error", ""), f"{st} {str(d)[:200]}")
st, d = post("/api/rip/track", LIBRARY, BIG, {"meta": "{not json", "folder": "0"})
check("... refused for its details: 400 and why", st == 400 and isinstance(d, dict) and "JSON" in d.get("error", ""), f"{st} {str(d)[:200]}")
st, d = post("/api/rip/track", LIBRARY, BIG, {"meta": meta(), "folder": "7"})
check("... refused for a music folder that isn't there: 409 and why",
      st == 409 and isinstance(d, dict) and "music folder" in d.get("error", ""), f"{st} {str(d)[:200]}")
st, d = post("/api/rip/convert", FOLDER, BIG, {"format": "flac"})
check("... /convert refused for its format: 400 and why", st == 400 and isinstance(d, dict) and "format" in d.get("error", ""), f"{st} {str(d)[:200]}")
check("... each within seconds, nothing filed, rip-work empty", time.time() - t0 < 60 and music() == [] and work() == [], f"{work()}")

# ---- the size limit, a cut-short upload, not a FLAC
real_limit = ripcd.TRACK_LIMIT
ripcd.TRACK_LIMIT = 1_000_000
st, d = post("/api/rip/track", LIBRARY, b"", Q, length=1_000_001, stop_after=0)
check("a track over the limit: 413 from its stated length, before anything is read",
      st == 413 and isinstance(d, dict) and "too big" in d.get("error", "") and work() == [], f"{st} {d} {work()}")
ripcd.TRACK_LIMIT = real_limit
st, d = post("/api/rip/track", LIBRARY, b"", Q, length=0)
check("no track at all: 413/411, not a crash", st in (411, 413) and work() == [], f"{st} {d}")
st, d = post("/api/rip/track", LIBRARY, FLAC[:2000], Q, headers={"Transfer-Encoding": "chunked"})
check("a chunked upload (no stated length): 411", st == 411 and work() == [], f"{st} {d}")
st, d = post("/api/rip/track", LIBRARY, FLAC, Q, length=len(FLAC) + 5000, stop_after=len(FLAC))
check("an upload cut short: 400 saying so, nothing filed, its temp file removed",
      st == 400 and isinstance(d, dict) and "cut short" in d.get("error", "") and music() == [] and work() == [], f"{st} {d} {work()}")
st, d = post("/api/rip/track", LIBRARY, b"RIFF" + FLAC[4:], Q)
check("not a FLAC: 400, nothing filed, its temp file removed",
      st == 400 and isinstance(d, dict) and "FLAC" in d.get("error", "") and music() == [] and work() == [], f"{st} {d} {work()}")

# ---- a track filed; again: there already, never replaced
st, d = post("/api/rip/track", LIBRARY, FLAC, Q)
WHERE = "Metallica/[1983] Kill 'Em All/01. Hit the Lights.flac"
check("a track from someone with rip + rip.library: filed as Artist/[Year] Album/NN. Title.flac",
      st == 200 and isinstance(d, dict) and d.get("ok") and d.get("name", "").replace("\\", "/") == WHERE and music() == [WHERE], f"{st} {d} {music()}")
check("... byte for byte, and rip-work is empty again", open(os.path.join(MUSIC, WHERE), "rb").read() == FLAC and work() == [], f"{work()}")
other = b"fLaC" + os.urandom(1000)
st, d = post("/api/rip/track", LIBRARY, other, Q)
check("the same track sent again: 409 'there already', the first one left as it is",
      st == 409 and isinstance(d, dict) and "there already" in d.get("error", "")
      and open(os.path.join(MUSIC, WHERE), "rb").read() == FLAC and music() == [WHERE] and work() == [], f"{st} {d} {music()} {work()}")
st, d = post("/api/rip/track", OWNER, FLAC, {"meta": meta(2, "CON", album="NUL"), "folder": "0"})
check("a song called CON on an album called NUL (Windows' device names): filed under names Windows takes",
      st == 200 and isinstance(d, dict) and d.get("name", "").replace("\\", "/") == "Metallica/[1983] NUL/02. CON.flac", f"{st} {d}")

# ---- (L8) the same track twice at once: one is the file, whole; the other is told it's there
answers = []
A, B = b"fLaC" + b"A" * 6_000_000, b"fLaC" + b"B" * 6_000_000
Q3 = {"meta": meta(3, "Motorbreath"), "folder": "0"}
for round_ in range(4):
    Q3 = {"meta": meta(3 + round_, f"Twice {round_}"), "folder": "0"}
    got = []
    ts = [threading.Thread(target=lambda b=b: got.append(post("/api/rip/track", LIBRARY, b, Q3))) for b in (A, B)]
    for t in ts:
        t.start()
    for t in ts:
        t.join(120)
    p = os.path.join(MUSIC, f"Metallica/[1983] Kill 'Em All/{3 + round_:02d}. Twice {round_}.flac")
    kept = open(p, "rb").read() if os.path.isfile(p) else b""
    answers.append((sorted(s for s, _ in got), kept in (A, B), [str(x)[:120] for s, x in got if s not in (200, 409)]))
check("two sends of one track at once, four times over: one 200 and one 409 each time, the file one of the two, whole",
      all(a == ([200, 409], True, []) for a in answers), str(answers))
check("... no .part left beside them, rip-work empty", not [f for f in music() if ".part" in f] and work() == [], f"{music()} {work()}")

# ---- (L10) the cover: one that couldn't be fetched isn't "no cover" for good; a PNG isn't saved as cover.jpg
REL = "11111111-2222-3333-4444-555555555555"
app.RIP_COVER_RETRY = 0.5
st, d = post("/api/rip/track", LIBRARY, FLAC, {"meta": meta(1, "One", album="Covers"), "folder": "0", "release": REL})
folder = os.path.join(MUSIC, "Metallica", "[1983] Covers")
check("the Cover Art Archive out of reach: the track is filed all the same, with no cover yet",
      st == 200 and covers["calls"] == 1 and sorted(os.listdir(folder)) == ["01. One.flac"], f"{st} {d} {covers}")
st, d = post("/api/rip/track", LIBRARY, FLAC, {"meta": meta(2, "Two", album="Covers"), "folder": "0", "release": REL})
check("... and not asked again for the very next track (a short while kept)", st == 200 and covers["calls"] == 1, str(covers))
time.sleep(0.6)
PNG = b"\x89PNG\r\n\x1a\n" + os.urandom(500)
covers["answer"] = (PNG, "image/png")
st, d = post("/api/rip/track", LIBRARY, FLAC, {"meta": meta(3, "Three", album="Covers"), "folder": "0", "release": REL})
check("... asked again a little later, and the cover that comes is kept: a PNG as cover.png, not cover.jpg",
      st == 200 and covers["calls"] == 2 and "cover.png" in os.listdir(folder) and "cover.jpg" not in os.listdir(folder)
      and open(os.path.join(folder, "cover.png"), "rb").read() == PNG, f"{st} {covers['calls']} {os.listdir(folder)}")
covers["answer"] = None
st, d = post("/api/rip/track", LIBRARY, FLAC, {"meta": meta(4, "Four", album="Covers"), "folder": "0", "release": REL})
check("a cover that came is kept: not asked for again", st == 200 and covers["calls"] == 2, str(covers))
covers["problem"] = None                            # (its 404: there is no cover)
REL2 = REL.replace("1", "9")
for n in (1, 2):
    time.sleep(0.6)
    post("/api/rip/track", LIBRARY, FLAC, {"meta": meta(n, f"N{n}", album="None"), "folder": "0", "release": REL2})
check("a release with no cover at all (the archive's own 404): asked once, kept as none", covers["calls"] == 3, str(covers))
JPG = b"\xff\xd8\xff\xe0" + os.urandom(300)
ripcd.keep_cover(folder, JPG)
check("a folder with a cover.png isn't given a cover.jpg as well", "cover.jpg" not in os.listdir(folder))
alone = tempfile.mkdtemp(dir=MUSIC)
ripcd.keep_cover(alone, JPG)
check("a JPEG cover is cover.jpg, as before", os.listdir(alone) == ["cover.jpg"], str(os.listdir(alone)))


def urlopen_says(code):
    import urllib.error
    import urllib.request

    def fake(req, timeout=None):
        if code is None:
            raise urllib.error.URLError("timed out")
        raise urllib.error.HTTPError(req.full_url, code, "no", {}, None)
    was, urllib.request.urlopen = urllib.request.urlopen, fake
    try:
        probs = []
        return real_cover(REL, None, problems=probs), probs
    finally:
        urllib.request.urlopen = was


class NoWait:
    def wait(self):
        pass


import infoproviders  # noqa: E402
infoproviders.PACE["coverart"] = NoWait()
got, probs = urlopen_says(404)
check("ripcd.cover: the archive's 404 is 'no cover', nothing wrong", got is None and probs == [], str(probs))
got, probs = urlopen_says(None)
check("ripcd.cover: a timeout is a problem, said", got is None and len(probs) == 1, str(probs))
got, probs = urlopen_says(503)
check("ripcd.cover: the archive's own error is a problem, said", got is None and len(probs) == 1 and "503" in probs[0], str(probs))

# ---- /convert, when ffmpeg is on this PC
FF = mvmove.tool("ffmpeg")
if FF:
    import subprocess
    src = os.path.join(tempfile.mkdtemp(prefix="check-rip-src-"), "t.flac")
    subprocess.run([FF, "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-c:a", "flac", src], check=True)
    real = open(src, "rb").read()
    st, d = post("/api/rip/convert", FOLDER, real, {"format": "mp3-320"})
    check("/convert from someone with rip + rip.folder: the MP3 comes back",
          st == 200 and isinstance(d, bytes) and len(d) > 2000 and (d[:3] == b"ID3" or d[:1] == b"\xff"), f"{st} {str(d)[:100]}")
    until = time.time() + 5                         # (removed once the answer has gone out: a moment later)
    while work() and time.time() < until:
        time.sleep(0.05)
    check("... and both its temp files are gone", work() == [], str(work()))
    st, d = post("/api/rip/convert", FOLDER, FLAC, {"format": "mp3-320"})
    check("/convert of something ffmpeg can't read: an error, no folder of the server's in it, temp files gone",
          st in (400, 500) and isinstance(d, dict) and "rip-work" not in d.get("error", "") and os.environ["STORMAMP_DATA"] not in d.get("error", "")
          and work() == [], f"{st} {d} {work()}")
else:
    print("      (no ffmpeg on this PC: /convert's own run left out)")

# ---- (L9) start-up sweep: only rip-work, only its own names, only old ones
os.makedirs(app.RIP_WORK, exist_ok=True)
now = time.time()
made = {}
for name, age in (("rip-old1.flac", 2 * 3600), ("rip-old2.mp3", 30 * 3600), ("rip-new.flac", 60), ("other.txt", 30 * 3600)):
    p = made[name] = os.path.join(app.RIP_WORK, name)
    open(p, "wb").close()
    os.utime(p, (now - age, now - age))
os.makedirs(os.path.join(app.RIP_WORK, "rip-folder"))
os.utime(os.path.join(app.RIP_WORK, "rip-folder"), (now - 99999, now - 99999))
beside = os.path.join(os.path.dirname(app.RIP_WORK), "rip-beside.flac")
open(beside, "wb").close()
os.utime(beside, (now - 99999, now - 99999))
n = app.rip_sweep()
check("start-up sweep: the two old uploads go; a new one, another file, a folder and a file outside rip-work stay",
      n == 2 and work() == ["other.txt", "rip-folder", "rip-new.flac"] and os.path.isfile(beside), f"{n} {work()}")
os.remove(beside)

# ---- a cover of the person's own (28 Dec 2026): kept for the one who sent it, filed beside their album
import base64  # noqa: E402
import urllib.request  # noqa: E402
PIC = b"\xff\xd8\xff\xe0" + b"own cover" * 9
J = {"Content-Type": "application/json"}


def cover_of(who, q):
    r = urllib.request.Request(f"http://127.0.0.1:{app.PORT}/api/rip/cover?" + urllib.parse.urlencode(q), headers={"Cookie": f"{C}={tok[who]}"})
    try:
        with urllib.request.urlopen(r, timeout=20) as a:
            return a.status, a.read()
    except urllib.error.HTTPError as e:
        return e.code, b""


send = json.dumps({"data": base64.b64encode(PIC).decode()}).encode()
st, d = post("/api/rip/cover", NONE, send, headers=J)
check("own cover, not allowed to rip: 403", st == 403, f"{st} {d}")
st, d = post("/api/rip/cover", LIBRARY, json.dumps({"data": "bm9wZQ=="}).encode(), headers=J)
check("own cover, not a picture: 400", st == 400, f"{st} {d}")
st, d = post("/api/rip/cover", LIBRARY, send, headers=J)
own = d.get("own", "") if isinstance(d, dict) else ""
check("own cover sent: given back to its sender", st == 200 and len(own) == 32 and cover_of(LIBRARY, {"own": own}) == (200, PIC), f"{st} {d}")
check("...and to nobody else, the owner too; a made-up one is a 404", [cover_of(w, {"own": o})[0] for w, o in ((FOLDER, own), (OWNER, own), (LIBRARY, "0" * 32), (LIBRARY, "../x"))] == [404] * 4)
# (28 Dec) Rip Bad Tracks Again: a track filed gives a token, which lets that person replace that file and no other
QA = {"meta": meta(1, "Scratched", album="Again"), "folder": "0"}
st, d = post("/api/rip/track", LIBRARY, FLAC, QA)
put_tok, there = d.get("put", ""), os.path.join(MUSIC, d.get("name", ""))
BETTER = FLAC + b"better"
check("a filed track's answer has the token to replace it by", st == 200 and len(put_tok) == 32, f"{st} {d}")
st, d = post("/api/rip/track", LIBRARY, BETTER, QA)
check("without it, the file there is left", st == 409 and open(there, "rb").read() == FLAC, f"{st} {d}")
st, d = post("/api/rip/track", OWNER, BETTER, {**QA, "replace": put_tok})
check("someone else's token is refused, the owner's request too", st == 409 and open(there, "rb").read() == FLAC, f"{st} {d}")
st, d = post("/api/rip/track", LIBRARY, BETTER, {"meta": meta(2, "Other", album="Again"), "folder": "0", "replace": put_tok})
check("the token is for that place only", st == 409, f"{st} {d}")
st, d = post("/api/rip/track", LIBRARY, BETTER, {**QA, "replace": put_tok})
check("with it, the better read takes its place, and a new token comes back", st == 200 and open(there, "rb").read() == BETTER and d.get("put") not in ("", put_tok), f"{st} {d}")
st, d2 = post("/api/rip/track", LIBRARY, FLAC, {**QA, "replace": put_tok})
check("the old token is no use once the file's changed", st == 409 and open(there, "rb").read() == BETTER, f"{st} {d2}")
# (28 Dec) ripped already: asked about, then replaced (the owner only) or saved in another folder
def ask(who, tracks, folder=0, **album):
    return post("/api/rip/there", who, json.dumps({"folder": folder, "album": {**json.loads(meta(1, "x", album="Twice")), **album}, "tracks": tracks}).encode())
T2 = [{"number": 1, "title": "One"}, {"number": 2, "title": "Two"}]
st, d = ask(LIBRARY, T2)
check("ripped already? not yet", st == 200 and d["there"] == 0 and d["of"] == 2, f"{st} {d}")
st, d = post("/api/rip/track", LIBRARY, FLAC, {"meta": meta(1, "One", album="Twice"), "folder": "0"})
one = os.path.join(MUSIC, d["name"])
st, d = ask(LIBRARY, T2)
check("one of two, where, and the next folder's name; not theirs to replace", st == 200 and (d["there"], d["copy"], d["replace"]) == (1, 1, False) and d["as"].endswith("Twice-1") and os.path.join(MUSIC, d["where"]) == os.path.dirname(one), f"{st} {d}")
st, d = ask(OWNER, T2, format="mp3-320")
check("in another format it's there all the same, and the owner may replace it", st == 200 and d["there"] == 1 and d["replace"] is True, f"{st} {d}")
check("ripped already? someone who can't rip into the library isn't told", ask(FOLDER, T2)[0] == 403)
check("ripped already? nonsense refused", ask(OWNER, [])[0] == 400 and ask(OWNER, [{"number": 1}])[0] == 400 and ask(OWNER, T2, folder=9)[0] == 409)
# (28 Dec) ...and the disc itself known again, by the ID the app tags its FLAC with, whatever it's called
def tagged(**tags):
    vc = lambda s: len(s).to_bytes(4, "little") + s
    body = vc(b"test") + len(tags).to_bytes(4, "little") + b"".join(vc(f"{k.upper()}={v}".encode()) for k, v in tags.items())
    return b"fLaC" + b"\x00\x00\x00\x22" + b"\0" * 34 + b"\x84" + len(body).to_bytes(3, "big") + body + FLAC[4:]
def places(who, disc="Disc.One-"):
    r = urllib.request.Request(f"http://127.0.0.1:{app.PORT}/api/rip/ripped?" + urllib.parse.urlencode({"discid": disc}), headers={"Cookie": f"{C}={tok[who]}"})
    try:
        with urllib.request.urlopen(r, timeout=20) as a:
            return a.status, json.loads(a.read())
    except urllib.error.HTTPError as e:
        return e.code, {}
check("a disc not ripped before: nowhere", places(LIBRARY) == (200, {"places": []}), places(LIBRARY))
KN = tagged(musicbrainz_discid="Disc.One-", artist="A Guest", genre="Techno", musicbrainz_trackid="rec")
st, d = post("/api/rip/track", LIBRARY, KN, {"meta": meta(1, "Song \u00e9", album="Known"), "folder": "0"})
known1 = os.path.join(MUSIC, d.get("name", ""))
st, d = places(LIBRARY)
pl = d["places"][0] if st == 200 and d["places"] else {}
check("ripped: known by its disc, with where, its names and tracks", pl.get("dest") == "library" and os.path.join(MUSIC, pl["folder"]) == os.path.dirname(known1) and pl["album"]["album"] == "Known" and pl["album"]["genre"] == "Techno"
      and pl["tracks"] == [{"n": 1, "title": "Song \u00e9", "artist": "A Guest", "recording": "rec", "there": True}], f"{st} {d}")
check("...where the folder is, as Rip To's list says it (only the owner sees its whole path)", pl.get("name") != MUSIC and MUSIC not in pl.get("folder", MUSIC) and places(OWNER)[1]["places"][0]["name"] == MUSIC, pl)
check("...to anyone who may rip into the library, and nobody else", places(FOLDER)[0] == 403 and places(NONE)[0] == 403)
post("/api/rip/track", LIBRARY, KN, {"meta": meta(2, "Two", album="Known"), "folder": "0"})
os.remove(known1)
check("a file gone: that track isn't there, the other is", [t["there"] for t in places(LIBRARY)[1]["places"][0]["tracks"]] == [False, True])
check("another disc isn't taken for it", places(LIBRARY, "Disc.Two-")[1] == {"places": []} and places(LIBRARY, "")[1] == {"places": []})
os.remove(os.path.join(os.path.dirname(known1), next(n for n in os.listdir(os.path.dirname(known1)) if n.endswith(".flac"))))
check("all of it gone: not ripped any more", places(LIBRARY)[1] == {"places": []})
QR = {"meta": meta(1, "One", album="Twice"), "folder": "0", "clash": "replace"}
st, d = post("/api/rip/track", LIBRARY, BETTER, QR)
check("replacing in the library: only the owner", st == 403 and open(one, "rb").read() == FLAC, f"{st} {d}")
mp3 = one[:-5] + ".mp3"
with open(mp3, "wb") as f:
    f.write(b"old")
st, d = post("/api/rip/track", OWNER, BETTER, QR)
check("the owner's replaces the file, and the same track's MP3 goes", st == 200 and open(one, "rb").read() == BETTER and not os.path.exists(mp3) and d["note"] == "", f"{st} {d}")
st, d = post("/api/rip/track", LIBRARY, FLAC, {"meta": json.dumps({**json.loads(meta(1, "One", album="Twice")), "copy": 1}), "folder": "0"})
check("another folder: beside it, the first left", st == 200 and os.path.dirname(os.path.join(MUSIC, d["name"])) == os.path.dirname(one) + "-1" and open(one, "rb").read() == BETTER, f"{st} {d}")
check("and the next is -2", ask(LIBRARY, T2)[1]["copy"] == 2)
st, d = post("/api/rip/track", LIBRARY, FLAC, {"meta": meta(1, "Mine", album="Own Cover"), "folder": "0", "own": own, "release": "11111111-2222-3333-4444-555555555555"})
f = next((x for x in music() if "Own Cover" in x and x.endswith("cover.jpg")), None)
check("a track ripped with it: it's the album folder's cover.jpg, not the release's", st == 200 and f and open(os.path.join(MUSIC, f), "rb").read() == PIC, f"{st} {d} {music()}")
for _ in range(6):
    post("/api/rip/cover", LIBRARY, send, headers=J)
check("only each person's last few are kept", sum(v[0] == LIBRARY for v in app._rip_own.values()) == app.RIP_OWN_EACH and cover_of(LIBRARY, {"own": own})[0] == 404)
app._rip_covers.clear()
covers.update(answer=None, problem="timed out")
st1 = cover_of(LIBRARY, {"release": "a"})[0]
app._rip_covers.clear()
covers.update(answer=None, problem=None)
check("a release's cover: 503 when it couldn't be asked for, 404 when there's none", (st1, cover_of(LIBRARY, {"release": "a"})[0]) == (503, 404), st1)

# ---- close matches, and the one picked (28 Dec 2026)
import ripcd  # noqa: E402
said = []
ripcd.close_matches = lambda a, b, n=None: said.append((a, b, n)) or [{"id": "x", "match": 90}]
ripcd.release = lambda i, toc: said.append((i, toc)) or {"id": i}
ask = lambda path, who, body: post(path, who, json.dumps(body).encode(), headers=J)
check("close matches, not allowed to rip: 403, nobody asked", ask("/api/rip/search", NONE, {"album": "A"})[0] == 403 and ask("/api/rip/release", NONE, {"id": "x"})[0] == 403 and not said)
st, d = ask("/api/rip/search", FOLDER, {"artist": "A" * 999, "album": None, "tracks": "9"})
check("close matches: words cut short, a number of tracks that isn't one left out", st == 200 and d["matches"][0]["match"] == 90 and said == [("A" * 200, "", None)], f"{st} {d} {said}")
st, d = ask("/api/rip/release", FOLDER, {"id": "abc", "toc": {"first": 1}})
check("the one picked is given back", st == 200 and d == {"release": {"id": "abc"}} and said[-1] == ("abc", {"first": 1}), f"{st} {d}")
ripcd.track_matches = lambda t, a, n=None: said.append((t, a, n)) or [{"id": "r", "match": 80}]
n0 = len(said)
check("one track, not allowed to rip: 403, nobody asked", ask("/api/rip/tracks", NONE, {"title": "A"})[0] == 403 and len(said) == n0)
st, d = ask("/api/rip/tracks", FOLDER, {"title": "T" * 999, "artist": None, "secs": 226.4})
check("one track: words cut short, its length passed on", st == 200 and d == {"matches": [{"id": "r", "match": 80}]} and said[-1] == ("T" * 200, "", 226.4), f"{st} {d}")
check("...a length that isn't one left out", ask("/api/rip/tracks", FOLDER, {"title": "A", "secs": True})[0] == 200 and said[-1][2] is None and ask("/api/rip/tracks", FOLDER, {"title": "A", "secs": -4})[0] == 200 and said[-1][2] is None)
# ---- (28 Dec 2026) Listen: a track named by its sound, as Identify Song's
heard = []
app.recog.available = lambda: (True, "")
app.recog.name_cd = lambda data, ffmpeg, ask=None: heard.append(data) or ({"title": "Insomnia", "artist": "Faithless", "album": "Reverence", "year": 1996, "art": "https://x", "isrc": "I", "shazam": "s", "sure": False, "speed": 3.7} if data == b"tune" else None, data == b"hush")
clip = lambda b: {"audio": base64.b64encode(b).decode()}
check("Listen, not allowed to rip: 403, nothing heard", ask("/api/rip/name", NONE, clip(b"tune"))[0] == 403 and not heard)
st, d = ask("/api/rip/name", FOLDER, clip(b"tune"))
check("Listen: named, without turning Identify Song on", st == 200 and d == {"match": {"title": "Insomnia", "artist": "Faithless", "album": "Reverence", "year": 1996, "sure": False, "speed": 3.7}, "silent": False}, f"{st} {d}")
check("...and not put in their Identify Song list", app.recog_history.list(FOLDER) == [])
check("Listen: silence said", ask("/api/rip/name", FOLDER, clip(b"hush"))[1] == {"match": None, "silent": True})
check("Listen: something that isn't a recording refused", ask("/api/rip/name", FOLDER, {"audio": "!!"})[0] == 400)
for _ in range(3):
    app.recog.PACE.take()
n = len(heard)
st, d = ask("/api/rip/name", FOLDER, clip(b"tune"))
check("Listen: Shazam asked enough this minute: 429, with how long to wait, nothing heard", st == 429 and 55 < d["wait"] <= 63 and len(heard) == n, f"{st} {d}")
app.recog.PACE = app.recog.Pace()
check("Identify Song itself still wants turning on first", ask("/api/recognise", LIBRARY, clip(b"tune"))[0] == 403)

srv.shutdown()
print(f"\n{'ALL PASS' if not fails else f'{fails} FAILED'}")
sys.exit(1 if fails else 0)
