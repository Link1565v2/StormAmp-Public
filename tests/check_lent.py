r"""Offline: lent songs (lent.py and its routes in app.py, 5 Dec 2026) - a song that's only on someone's phone,
uploaded to the server for another of their players and deleted afterwards. Through a throwaway copy of the app on
a free port, with a temp data folder (tests/_isolate.py) and a stand-in for Plex. The "songs" are made-up bytes with
made-up ids: no title, artist or album is ever sent, because none ever is.

Covers: an upload is taken only for an id on offer; another person gets "not there"; the limits (one file's size,
how many, how much in all: the oldest go first); Range; a player asking before the upload came (held, then served);
the phone's long poll for what's wanted; withdrawing deletes; the 6 and 12 hour clean-ups; everything deleted at
start; a stream key reaches the stream and nothing else, a wrong one nothing; an API key and a party guest reach
none of it; signing out deletes; and remote.py's `net` (the same for two private addresses in one /24, different
otherwise) and `caps` (passed on, bounded).

    python -I check_lent.py C:\StormAmp        (from tests\)
"""
import http.client
import json
import os
import re
import socket
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)]
import _isolate  # noqa: E402  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import auth as auth_mod  # noqa: E402
import lent as L  # noqa: E402
import remote as R  # noqa: E402
from auth import OWNER  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


class FakePlex:
    """Just enough of plex.py (as tests/check_routeaccess.py has it)."""
    _token = "x"
    machine_id = "fake-machine"
    url = "http://127.0.0.1:9"

    def as_user(self, token):
        return self

    def music_sections(self):
        return [{"key": "1", "title": "Music"}]

    def __getattr__(self, name):
        def no(*a, **k):
            raise app.PlexError(f"not in this stand-in: {name}")
        return no


def _no_network(*a, **k):
    raise RuntimeError("check_lent: plex.tv isn't asked anything here")


app.plexauth._call = _no_network
app.LAN = True
app.plex = FakePlex()
app._load_library = lambda force=False: None
ANN, BEN = "plex:77", "plex:78"
for uid, name in ((ANN, "Test Ann"), (BEN, "Test Ben")):
    app.users.save(uid, name, None, "token-" + uid)
    app._checked[uid] = time.time() + 10 ** 6
srv = _isolate.serve(app)
PORT = app.PORT
ROOT = os.path.join(app.DATA, "lent")
check("the lent folder is in the temp data folder, not the real one",
      os.path.normcase(os.path.abspath(ROOT)).startswith(os.path.normcase(os.path.abspath(os.environ["STORMAMP_DATA"]))), ROOT)
ann, ben = app.auth.new_session(ANN), app.auth.new_session(BEN)


def call(method, path, cookie=None, data=None, js=None, headers=None, key=None, party=None, ppe=True, ip=None, timeout=60):
    h = dict(headers or {})
    if ppe:
        h["X-PPE"] = "1"
    cookies = ([f"{auth_mod.COOKIE}={cookie}"] if cookie else []) + ([f"{app.PARTY_COOKIE}={party}"] if party else [])
    if cookies:
        h["Cookie"] = "; ".join(cookies)
    if key:
        h["Authorization"] = "Bearer " + key
    if ip:
        h["X-Real-IP"], h["Host"] = ip, "music.example.test"
    if js is not None:
        data = json.dumps(js).encode()
        h["Content-Type"] = "application/json"
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=timeout)
    try:
        c.request(method, path, body=data, headers=h)
        r = c.getresponse()
        body = r.read()
    finally:
        c.close()
    try:
        j = json.loads(body) if body[:1] == b"{" else None
    except ValueError:
        j = None
    return r.status, {k.lower(): v for k, v in r.getheaders()}, body, j


def raw(lines, body=b"", wait=10):
    """A request written by hand (a length that isn't there, or isn't true): the status, or None if it just closed."""
    s = socket.create_connection(("127.0.0.1", PORT), timeout=wait)
    try:
        s.sendall(("\r\n".join(lines) + "\r\n\r\n").encode() + body)
        try:
            s.shutdown(socket.SHUT_WR)
        except OSError:
            pass
        got = b""
        try:
            while chunk := s.recv(65536):
                got += chunk
        except OSError:
            pass
    finally:
        s.close()
    m = re.match(rb"HTTP/1\.[01] (\d{3})", got)
    return int(m[1]) if m else None


def files():
    return sorted(os.path.join(d, f) for d, _, fs in os.walk(ROOT) for f in fs)


def song(n, seed):
    return bytes((seed * 31 + i * 7) % 251 for i in range(n))


def lid(n):
    return f"lend-{n:04d}-ABCDEFGHIJKLMNOPQRSTUV"[:32]


def up(i, data, cookie=ann, ctype="audio/flac", **k):
    return call("POST", f"/api/lent/{i}", cookie=cookie, data=data, headers={"Content-Type": ctype}, **k)


def offer(ids, cookie=ann):
    return call("POST", "/api/lent/offer", cookie=cookie, js={"ids": ids})


# ---------------------------------------------------------------- only what's on offer, only the person's own
A, S1 = lid(1), song(5000, 1)
st, _, _, j = up(A, S1)
check("an upload for an id that isn't on offer: 404, nothing kept", st == 404 and not files(), (st, j, files()))
st, _, _, j = offer([A])
check("the phone puts it on offer", st == 200 and j == {"ok": True}, (st, j))
st, _, _, j = up(A, S1, cookie=ben)
check("...someone else can't upload to it (404)", st == 404 and not files(), (st, j))
st, _, _, j = up(A, S1)
fs = files()
check("...its own person can: kept, one file, the same bytes", st == 200 and j == {"ok": True} and len(fs) == 1
      and open(fs[0], "rb").read() == S1, (st, j, fs))
check("the file's name is neither the id nor anything of the person's name",
      fs and A not in fs[0] and "Ann" not in fs[0] and not fs[0].endswith(".part"), fs)
st, h, body, _ = call("GET", f"/api/lent/{A}", cookie=ann)
check("its person's player streams it", st == 200 and body == S1 and h.get("content-type") == "audio/flac"
      and h.get("cache-control") == "no-store" and h.get("accept-ranges") == "bytes", (st, h))
t0 = time.time()
st, _, body, _ = call("GET", f"/api/lent/{A}", cookie=ben)
check("another person gets a 404, at once, with none of it", st == 404 and S1[:50] not in body and time.time() - t0 < 3, (st, time.time() - t0))
st, _, _, j = call("DELETE", f"/api/lent/{A}", cookie=ben)
check("...and can't withdraw it", st == 200 and j.get("gone") == 0 and len(files()) == 1, (st, j))
st, _, _, j = call("POST", "/api/lent/done", cookie=ben, js={"all": True})
check("...not with 'all' either", st == 200 and j.get("gone") == 0 and len(files()) == 1, (st, j))
st, _, _, j = up(A, song(5000, 9))
check("uploaded again while it's here: fine, and the first copy is the one kept", st == 200
      and len(files()) == 1 and open(files()[0], "rb").read() == S1, (st, j))
st, _, _, j = call("GET", "/api/lent/short", cookie=ann)
check("an id that's too short isn't a route at all", st == 404, st)
st, _, _, j = offer(["bad id with spaces........"])
check("an offer with a bad id is refused", st == 400, (st, j))
st, _, _, j = offer([lid(i) for i in range(1000, 1000 + L.MAX_OFFER_CALL + 1)])
check("...and one with more than 500 ids", st == 400 and app.lent.held(ANN)["offers"] == 1, (st, app.lent.held(ANN)))

# ---------------------------------------------------------------- Range
st, h, body, _ = call("GET", f"/api/lent/{A}", cookie=ann, headers={"Range": "bytes=10-19"})
check("Range: a piece", st == 206 and body == S1[10:20] and h.get("content-range") == "bytes 10-19/5000", (st, h))
st, h, body, _ = call("GET", f"/api/lent/{A}", cookie=ann, headers={"Range": "bytes=4990-"})
check("Range: from a place to the end", st == 206 and body == S1[4990:] and h.get("content-range") == "bytes 4990-4999/5000", (st, h))
st, h, body, _ = call("GET", f"/api/lent/{A}", cookie=ann, headers={"Range": "bytes=-100"})
check("Range: the last part", st == 206 and body == S1[-100:], (st, h))
st, h, body, _ = call("GET", f"/api/lent/{A}", cookie=ann, headers={"Range": "bytes=6000-"})
check("Range: past the end is a 416", st == 416 and h.get("content-range") == "bytes */5000", (st, h))

# ---------------------------------------------------------------- what it's served as
B = lid(2)
offer([B])
st, _, _, _ = up(B, b"<script>alert(1)</script>", ctype="text/html")
st2, h, _, _ = call("GET", f"/api/lent/{B}", cookie=ann)
check("a file said to be a page is never served as one", st == 200 and st2 == 200
      and h.get("content-type") == "application/octet-stream" and h.get("x-content-type-options") == "nosniff", (st, st2, h))
check("types: sound as it is, a video's name for sound as sound, anything else a plain download",
      [L.content_type(x) for x in ("audio/mpeg", "Audio/MP4; codecs=alac", "video/mp4", "application/ogg", "image/svg+xml", None)]
      == ["audio/mpeg", "audio/mp4", "audio/mp4", "application/ogg", "application/octet-stream", "application/octet-stream"])

# ---------------------------------------------------------------- writes need the header; the length must be said and true
st, _, _, j = up(B, b"x" * 10, ppe=False)
check("an upload without the X-PPE header is a 403", st == 403, (st, j))
st, _, _, j = call("DELETE", f"/api/lent/{B}", cookie=ann, ppe=False)
check("...a DELETE too", st == 403 and len(files()) == 2, (st, j))
st, _, _, _ = call("DELETE", "/api/status", cookie=ann)
check("DELETE on anything else is as it always was (501)", st == 501, st)
C = lid(3)
offer([C])
base = [f"Host: 127.0.0.1:{PORT}", "X-PPE: 1", f"Cookie: {auth_mod.COOKIE}={ann}", "Content-Type: audio/flac"]
st = raw([f"POST /api/lent/{C} HTTP/1.1"] + base, b"x" * 300)
check("an upload with no Content-Length is refused (411), nothing kept", st == 411 and len(files()) == 2, (st, files()))
st = raw([f"POST /api/lent/{C} HTTP/1.1"] + base + ["Transfer-Encoding: chunked"], b"5\r\nhello\r\n0\r\n\r\n")
check("...one sent in chunks too", st == 411 and len(files()) == 2, st)
st = raw([f"POST /api/lent/{C} HTTP/1.1"] + base + ["Content-Length: 4000"], b"x" * 1500)
check("an upload cut short is refused (400), and its part is deleted", st == 400 and len(files()) == 2
      and app.lent.held(ANN)["uploading"] == 0, (st, files(), app.lent.held(ANN)))
st = raw([f"POST /api/lent/{C} HTTP/1.1"] + base + ["Content-Length: 1000"], b"y" * 1000 + b"z" * 5000)
got = [f for f in files() if os.path.getsize(f) == 1000]
check("one that sends more than it said: only what it said is kept", st == 200 and len(got) == 1
      and open(got[0], "rb").read() == b"y" * 1000, (st, [os.path.getsize(f) for f in files()]))
up1 = app.lent.begin(ANN, (offer([lid(4)]), lid(4))[1], 100, "audio/flac")
try:
    app.lent.begin(ANN, lid(4), 100, "audio/flac")
    check("a second upload of one that's being uploaded is refused", False)
except L.LentError as e:
    check("a second upload of one that's being uploaded is refused (409)", e.status == 409, e.status)
up1.abort()
check("...and giving up an upload leaves nothing behind", not [f for f in files() if f.endswith(".part")]
      and app.lent.held(ANN)["uploading"] == 0, files())
call("POST", "/api/lent/done", cookie=ann, js={"all": True})
check("withdrawing all: every file deleted, nothing on offer", not files() and app.lent.held(ANN) == {
    "offers": 0, "files": 0, "bytes": 0, "uploading": 0}, (files(), app.lent.held(ANN)))

# ---------------------------------------------------------------- the limits
check("the limits are the ones agreed", (L.MAX_FILE, L.MAX_TOTAL, L.MAX_FILES, L.MAX_OFFER_CALL, L.FILE_SECS, L.OFFER_SECS, L.WAIT)
      == (600 * 1024 ** 2, 2 * 1024 ** 3, 40, 500, 6 * 3600, 12 * 3600, 25))
keep = (L.MAX_FILE, L.MAX_TOTAL, L.MAX_FILES)
L.MAX_FILE = 3000
ids = [lid(i) for i in range(10, 20)]
offer(ids)
st, _, _, j = up(ids[0], song(3001, 2))
check("a file over the size limit is refused (413) before any of it is kept", st == 413 and not files(), (st, j, files()))
st = raw([f"POST /api/lent/{ids[0]} HTTP/1.1"] + base + ["Content-Length: 99999999999999"], b"x" * 100)
check("...and a length that's far too big", st in (411, 413) and not files(), st)
L.MAX_FILES = 3
for n, i in enumerate(ids[:3]):
    up(i, song(1000 + n, n))
    time.sleep(0.02)
check("three files, the most allowed", app.lent.held(ANN)["files"] == 3 and len(files()) == 3, app.lent.held(ANN))
st, _, _, _ = up(ids[3], song(1003, 3))
sizes = sorted(os.path.getsize(f) for f in files())
check("a fourth: the oldest is dropped, the newest three kept", st == 200 and sizes == [1001, 1002, 1003], sizes)
check("...and the dropped one is still on offer (asked for again, it's uploaded again)",
      app.lent.people[ANN][ids[0]]["file"] is None and app.lent.held(ANN)["offers"] == 10)
L.MAX_FILES, L.MAX_TOTAL = 40, 5000
st, _, _, _ = up(ids[4], song(2500, 4))
sizes = sorted(os.path.getsize(f) for f in files())
check("the total limit: the oldest goes so the new one fits", st == 200 and sizes == [1002, 1003, 2500]
      and app.lent.held(ANN)["bytes"] == 4505, sizes)
st, _, _, _ = up(ids[5], song(3000, 5))
sizes = sorted(os.path.getsize(f) for f in files())
check("...and as many as it takes", st == 200 and sizes == [3000] and app.lent.held(ANN)["bytes"] == 3000, sizes)
offer([lid(50)], cookie=ben)
st, _, _, _ = up(lid(50), song(3000, 6), cookie=ben)
check("the limits are each person's own", st == 200 and app.lent.held(BEN)["bytes"] == 3000 and app.lent.held(ANN)["bytes"] == 3000)
held_up = app.lent.begin(ANN, ids[6], 3000)
try:
    app.lent.begin(ANN, ids[7], 3000)
    check("uploads under way count in full towards the total", False)
except L.LentError as e:
    check("uploads under way count in full towards the total (429)", e.status == 429, e.status)
held_up.abort()
L.MAX_FILE, L.MAX_TOTAL, L.MAX_FILES = keep
call("POST", "/api/lent/done", cookie=ann, js={"all": True})
call("POST", "/api/lent/done", cookie=ben, js={"all": True})
check("all withdrawn again: no files", not files(), files())

# ---------------------------------------------------------------- asked for before it's uploaded; the phone's long poll
t0 = time.time()
st, _, _, j = call("GET", "/api/lent/wanted?wait=1", cookie=ann)
check("the long poll with nothing wanted: [] after its wait", st == 200 and j == {"ids": []} and 0.9 <= time.time() - t0 < 4, (st, j, time.time() - t0))
W, S2 = lid(60), song(40000, 7)
offer([W])
out = {}
poll = threading.Thread(target=lambda: out.__setitem__("poll", (call("GET", "/api/lent/wanted?wait=25", cookie=ann), time.time())))
poll.start()
time.sleep(0.5)
check("the long poll is held while nothing is wanted", "poll" not in out)
asked = time.time()
player = threading.Thread(target=lambda: out.__setitem__("play", (call("GET", f"/api/lent/{W}", cookie=ann), time.time())))
player.start()
poll.join(5)
check("a player asks for one not uploaded yet: the phone's long poll hears at once",
      "poll" in out and out["poll"][0][3] == {"ids": [W]} and out["poll"][1] - asked < 2, out.get("poll"))
time.sleep(0.3)
check("...and the player is held meanwhile", "play" not in out)
st, _, _, j = call("GET", "/api/lent/wanted?wait=0", cookie=ben)
check("...another person's long poll doesn't hear of it", j == {"ids": []}, j)
st, _, _, _ = up(W, S2)                         # (the upload, from another thread than the player's)
player.join(5)
check("the upload comes: the held player gets the song", st == 200 and "play" in out and out["play"][0][0] == 200
      and out["play"][0][2] == S2 and out["play"][1] - asked < 5, (st, out.get("play", [None])[0][:2] if "play" in out else None))
st, _, _, j = call("GET", "/api/lent/wanted?wait=0", cookie=ann)
check("...and it isn't wanted any more", j == {"ids": []}, j)

N = lid(61)
offer([N])
L.WAIT = 1
t0 = time.time()
st, _, _, _ = call("GET", f"/api/lent/{N}", cookie=ann)
check("on offer but never uploaded: a 404 once the wait is over", st == 404 and 0.9 <= time.time() - t0 < 4, (st, time.time() - t0))
st, _, _, j = call("GET", "/api/lent/wanted?wait=0", cookie=ann)
check("...and it stays wanted for a while (a phone that was asleep still uploads it)", j == {"ids": [N]}, j)
app.lent.people[ANN][N]["wanted"] -= L.WANT_SECS + 1
st, _, _, j = call("GET", "/api/lent/wanted?wait=0", cookie=ann)
check("...but not for ever", j == {"ids": []}, j)
L.WAIT = 25
player = threading.Thread(target=lambda: out.__setitem__("gone", (call("GET", f"/api/lent/{N}", cookie=ann), time.time())))
t0 = time.time()
player.start()
time.sleep(0.4)
st, _, _, j = call("DELETE", f"/api/lent/{N}", cookie=ann)
player.join(5)
check("withdrawn while a player waits for it: the player gets its 404 at once", st == 200 and j.get("gone") == 1
      and "gone" in out and out["gone"][0][0] == 404 and out["gone"][1] - t0 < 4, out.get("gone"))

# ---------------------------------------------------------------- withdrawing deletes
st, _, _, j = call("DELETE", f"/api/lent/{W}", cookie=ann)
check("DELETE withdraws one: its file is deleted", st == 200 and j.get("gone") == 1 and not files(), (st, j, files()))
t0 = time.time()
st, _, _, _ = call("GET", f"/api/lent/{W}", cookie=ann)
check("...it's a 404 at once (not on offer: no waiting)", st == 404 and time.time() - t0 < 3, (st, time.time() - t0))
st, _, _, _ = up(W, S2)
check("...and can't be uploaded again", st == 404 and not files(), st)
P, Q = lid(70), lid(71)
offer([P, Q])
up(P, song(700, 1)), up(Q, song(701, 2))
st, _, _, j = call("POST", "/api/lent/done", cookie=ann, js={"ids": [P]})
check("done {ids}: just those", st == 200 and j.get("gone") == 1 and [os.path.getsize(f) for f in files()] == [701], (st, j))
# (Windows: a file still being sent to a player can't be deleted yet. It's off offer at once, and deleted as soon as it can be)
busy = open(files()[0], "rb")
st, _, _, j = call("POST", "/api/lent/done", cookie=ann, js={"all": True})
st2, _, _, _ = call("GET", f"/api/lent/{Q}", cookie=ann)
check("withdrawn while it's being read: not served any more", st == 200 and st2 == 404, (st, st2))
busy.close()
app.lent.tidy()
check("...and deleted as soon as it can be", not files(), files())

# ---------------------------------------------------------------- the clean-ups
E, F = lid(80), lid(81)
offer([E, F])
up(E, song(800, 1))
now = time.time()
check("nothing is cleaned up early", app.lent.sweep(now + L.FILE_SECS - 60) == 0 and len(files()) == 1)
n = app.lent.sweep(now + L.FILE_SECS + 60)
check("six hours after it came, a file is deleted", n == 1 and not files() and app.lent.held(ANN)["offers"] == 2, (n, files()))
up(E, song(801, 1))
app.lent.sweep(now + L.OFFER_SECS + 60)
check("twelve hours on, an offer has run out, and any file with it", not files() and app.lent.held(ANN)["offers"] == 0,
      (files(), app.lent.held(ANN)))
st, _, _, _ = up(E, song(801, 1))
check("...so nothing can be uploaded to it", st == 404 and not files(), st)

offer([E, F])
offer([lid(82)], cookie=ben)
up(E, song(810, 1)), up(F, song(811, 2)), up(lid(82), song(812, 3), cookie=ben)
os.makedirs(os.path.join(ROOT, "left-over"), exist_ok=True)
with open(os.path.join(ROOT, "left-over", "stray.part"), "wb") as f:
    f.write(b"from a server that stopped mid-upload")
check("(three files and a stray part before the start-up clean)", len(files()) == 4, files())
n = app.lent.clean_start()
check("at start: everything in the lent folder is deleted, and nothing is on offer", n == 4 and not files()
      and app.lent.held() == {"offers": 0, "files": 0, "bytes": 0, "uploading": 0}, (n, files(), app.lent.held()))
check("...and only ever a folder called lent", os.path.basename(app.lent.root) == "lent")
try:
    L.Lent(app.DATA).clean_start()
    check("clean_start refuses any other folder", False)
except ValueError:
    check("clean_start refuses any other folder", True)

# ---------------------------------------------------------------- a stream key (TVs): the stream, and nothing else
K, S3 = lid(90), song(9000, 3)
offer([K])
up(K, S3)
key = app.auth.stream_key(ANN, ann)[0]
st, _, body, _ = call("GET", f"/api/lent/{K}?k={key}", ppe=False)
check("a stream key (no cookie) reaches its person's lent song", st == 200 and body == S3, st)
st, h, body, _ = call("GET", f"/api/lent/{K}?k={key}", ppe=False, headers={"Range": "bytes=0-9"})
check("...with Range", st == 206 and body == S3[:10], (st, h))
st, _, body, _ = call("GET", f"/api/lent/{K}?k={key[:-4]}0000", ppe=False)
check("a wrong key doesn't (401)", st == 401 and S3[:50] not in body, st)
st, _, body, _ = call("GET", f"/api/lent/{K}?k=nonsense", ppe=False)
check("...nor nonsense, nor none", st == 401 and call("GET", f"/api/lent/{K}", ppe=False)[0] == 401, st)
st, _, body, _ = call("GET", f"/api/lent/{K}?k={app.auth.stream_key(BEN, ben)[0]}", ppe=False)
check("another person's key gets a 404", st == 404 and S3[:50] not in body, st)
bad = [(m, p, st) for m, p, d in (("POST", f"/api/lent/{K}?k={key}", b"x" * 10), ("DELETE", f"/api/lent/{K}?k={key}", None),
                                  ("GET", f"/api/lent/wanted?wait=0&k={key}", None), ("POST", f"/api/lent/offer?k={key}", b"{}"),
                                  ("POST", f"/api/lent/done?k={key}", b'{"all": true}'))
       for st in [call(m, p, data=d)[0]] if st != 401]
check("a stream key can't upload, withdraw, offer or ask what's wanted (401)", not bad and len(files()) == 1, bad)

# ---------------------------------------------------------------- nobody signed in, an API key, a party guest
EVERY = [("POST", "/api/lent/offer", b'{"ids": []}'), ("POST", "/api/lent/done", b'{"all": true}'),
         ("GET", "/api/lent/wanted?wait=0", None), ("GET", f"/api/lent/{K}", None), ("POST", f"/api/lent/{K}", b"x" * 10),
         ("DELETE", f"/api/lent/{K}", None)]
bad = [(m, p, st) for m, p, d in EVERY for st in [call(m, p, data=d)[0]] if st != 401]
check("nobody signed in: a 401 from every lent route", not bad, bad)
for sc in sorted(auth_mod.API_SCOPES):
    k = app.auth.new_api_key(ANN, f"test {sc}", sc)
    app.auth.save_setting("grants", {ANN: list(app.GRANTS)})        # (API keys allowed for them: so it's the route that refuses)
    ok = call("GET", "/api/samsungtv" if sc == "tvapps" else "/api/remote/devices?v=-1", key=k, ppe=False)[0]   # (27 Dec: a tvapps key reaches only that)
    bad = [(m, p, st) for m, p, d in EVERY for st, _, _, j in [call(m, p, data=d, key=k, ppe=False)]
           if not (st == 403 and (j or {}).get("error") == ("This key can only update the Samsung TV app" if sc == "tvapps" else "An API key can't reach that"))]
    check(f"a {sc!r} API key (a working one) reaches none of it", ok == 200 and not bad, (ok, bad))
check("...and no lent path is in API_KEY_PATHS", not [x for s in app.API_KEY_PATHS.values() for x in s if "lent" in x[1]])
app.remote.state(OWNER, {"id": "tv-1", "name": "Lounge TV", "kind": "tv", "state": {"playing": True}})
party = app.parties.start(OWNER, "Owner", "tv-1", "Lounge TV", "Friday", "link")
_, _, guest = app.parties.join(party["code"], None, "Pat")
bad = [(m, p, st) for m, p, d in EVERY for st in [call(m, p, data=d, party=guest)[0]] if st != 401]
check("a party guest reaches none of it (401)", bool(guest and app.parties.guest(guest)) and not bad, bad)
check("...and no lent path is a party's or open", not [x for x in app.PARTY_GUEST if "lent" in x[1]]
      and not [x for x in app.OPEN_API if "lent" in x])
check("after all that, the song is still there and still only its person's", len(files()) == 1
      and call("GET", f"/api/lent/{K}", cookie=ann)[2] == S3 and call("GET", f"/api/lent/{K}", cookie=ben)[0] == 404)

# ---------------------------------------------------------------- signing out
offer([lid(95)], cookie=ben)
up(lid(95), song(950, 5), cookie=ben)
check("(two people's files before one signs out)", len(files()) == 2, files())
st, _, _, _ = call("POST", "/api/logout", cookie=ann, js={})
check("signing out deletes that person's lent songs, and takes them off offer", st == 200
      and [os.path.getsize(f) for f in files()] == [950] and app.lent.held(ANN)["offers"] == 0, (st, files()))
ann = app.auth.new_session(ANN)
check("...signed in again, the old one isn't back", call("GET", f"/api/lent/{K}", cookie=ann)[0] == 404)
ben2 = app.auth.new_session(BEN)
st, _, _, j = call("POST", "/api/sessions/end", cookie=ben, js={"others": True})
check("signing their other devices out does too (one may be the phone that lent)", st == 200 and not files(), (st, j, files()))

# ---------------------------------------------------------------- remote.py: net and caps
r = R.Remote()
n = r.net
check("net: 8 hex digits", bool(re.fullmatch(r"[0-9a-f]{8}", n("u", "192.168.1.23"))))
check("net: two private addresses in one /24 are the same", n("u", "192.168.1.23") == n("u", "192.168.1.200")
      and n("u", "10.1.2.6") == n("u", "10.1.2.222"))
check("net: another /24 is different", len({n("u", "192.168.1.23"), n("u", "192.168.2.23"), n("u", "10.1.2.23"), n("u", "172.16.5.1")}) == 4)
check("net: a public address only matches itself", n("u", "203.0.113.7") == n("u", "203.0.113.7")
      and n("u", "203.0.113.7") != n("u", "203.0.113.8"))
check("net: at home on the LAN address and through the public one don't match", n("u", "192.168.1.23") != n("u", "203.0.113.7"))
check("net: an IPv4 address written the IPv6 way is that IPv4 address", n("u", "::ffff:192.168.1.23") == n("u", "192.168.1.99"))
check("net: no address, or nonsense, matches nothing (not even itself)", n("u", "") != n("u", "") and n("u", None) != n("u", "what")
      and bool(re.fullmatch(r"[0-9a-f]{8}", n("u", ""))))
check("net: another person's is different, and so is another start's", n("u", "192.168.1.23") != n("v", "192.168.1.23")
      and n("u", "192.168.1.23") != R.Remote().net("u", "192.168.1.23"))
check("net: a /24 that isn't a home network's is not one network (172.32.x, 100.64.x, 169.254.x)",
      n("u", "172.32.0.1") != n("u", "172.32.0.2") and n("u", "100.64.0.1") != n("u", "100.64.0.2")
      and n("u", "169.254.1.1") != n("u", "169.254.1.2") and n("u", "172.31.9.1") == n("u", "172.31.9.2"))
check("net: IPv6 home addresses by their /64; the server's own PC only like itself",
      n("u", "fd12:3456:789a:1::5") == n("u", "fd12:3456:789a:1::99") != n("u", "fd12:3456:789a:2::5")
      and n("u", "2001:db8::1") != n("u", "2001:db8::2") and n("u", "127.0.0.1") == n("u", "::1") != n("u", "192.168.1.23"))
r.state("u", {"id": "phone", "name": "Phone", "kind": "phone", "state": {}}, "192.168.1.23")
r.state("u", {"id": "box", "name": "TV Box", "kind": "tv", "state": {}, "caps": ["lent-direct"]}, "192.168.1.222")
r.state("u", {"id": "away", "name": "Work PC", "kind": "web", "state": {}, "caps": []}, "203.0.113.7")
r.state("u", {"id": "old", "name": "Old Caller", "kind": "web", "state": {}})         # (no address given: as before this)
d = {x["id"]: x for x in r.devices("u", -1)["devices"]}
check("the device list has net and caps for each", all(re.fullmatch(r"[0-9a-f]{8}", x["net"]) and isinstance(x["caps"], list) for x in d.values()), d)
check("...the phone and the TV box at home match, the PC elsewhere and the one with no address don't",
      d["phone"]["net"] == d["box"]["net"] and len({d["phone"]["net"], d["away"]["net"], d["old"]["net"]}) == 3, d)
check("...caps are passed on", d["box"]["caps"] == ["lent-direct"] and d["phone"]["caps"] == [] and d["away"]["caps"] == [])
check("one device (device()) has them too", r.device("u", "box")["caps"] == ["lent-direct"] and r.device("u", "box")["net"] == d["box"]["net"])
p = r.poll("u", "phone", -1, -1)
check("...and the web app's poll", {x["id"]: x["caps"] for x in p["devices"]}["box"] == ["lent-direct"]
      and all("net" in x for x in p["devices"]))
r.state("u", {"id": "box", "name": "TV Box", "kind": "tv", "state": {"playing": True}}, "192.168.1.222")
check("caps not said in a report: as it last said", r.device("u", "box")["caps"] == ["lent-direct"])
r.state("u", {"id": "box", "name": "TV Box", "kind": "tv", "state": {}, "caps": []}, "192.168.1.222")
check("...said as none: none", r.device("u", "box")["caps"] == [])
r.state("u", {"id": "box", "state": {}, "caps": ["a%d" % i for i in range(12)] + ["lent-direct"]})
check("caps: eight at most", r.device("u", "box")["caps"] == ["a%d" % i for i in range(8)])
r.state("u", {"id": "box", "state": {}, "caps": ["x" * 21, "y" * 20, 7, None, {"a": 1}, "", "has space", "<b>", "lent-direct", "lent-direct"]})
check("caps: only short plain words, each once", r.device("u", "box")["caps"] == ["y" * 20, "lent-direct"], r.device("u", "box")["caps"])
r.state("u", {"id": "box", "state": {}, "caps": "lent-direct"})
check("caps: not a list is none", r.device("u", "box")["caps"] == [])
check("net stays as it was when a report gives no address", r.device("u", "box")["net"] == d["box"]["net"])
r.poll("u", "newpage", -1, -1)
check("a player that has only asked so far has a net that matches nothing, and no caps",
      r.device("u", "newpage")["caps"] == [] and r.device("u", "newpage")["net"] not in {x["net"] for x in d.values()})

# ...and through the server: the address is the one the rest of app.py uses (_ip(): the proxy's X-Real-IP)
app.auth.settings["public"] = {"host": "music.example.test", "proxy": "127.0.0.1"}
for did, ip, caps in (("ph", "192.168.1.23", None), ("tv", "192.168.1.77", ["lent-direct"]), ("pc", "198.51.100.9", ["lent-direct", 5])):
    body = {"id": did, "name": did, "kind": "web", "state": {}}
    if caps is not None:
        body["caps"] = caps
    st, _, _, _ = call("POST", "/api/remote/state", cookie=ann, js=body, ip=ip)
    check(f"(a player's report from {ip})", st == 200, st)
st, _, _, j = call("GET", "/api/remote/devices?v=-1", cookie=ann, ip="192.168.1.23")
d = {x["id"]: x for x in (j or {}).get("devices", [])}
check("through the server: the two at home match, the one elsewhere doesn't; caps as said", st == 200 and len(d) == 3
      and d["ph"]["net"] == d["tv"]["net"] != d["pc"]["net"] and d["tv"]["caps"] == ["lent-direct"]
      and d["pc"]["caps"] == ["lent-direct"] and d["ph"]["caps"] == [], d)
app.auth.settings.pop("public", None)

# ---- (review 5 Dec 2026) a lent song a player reports WITHOUT hiding it (a page open since before lent songs): the
# server hides it itself - not in what Activity or another device sees, not in the queues or last places on disk
import queues as queues_mod  # noqa: E402
import lastplace  # noqa: E402
import tempfile  # noqa: E402
NAMED = {"ratingKey": "lent:" + lid(1), "title": "Secret Song", "artist": "Secret Band", "album": "Secret Album", "duration": 200000}
r2 = __import__("remote").Remote()
r2.state("u", {"id": "oldtv", "name": "Old TV", "kind": "tv", "state": {"track": dict(NAMED), "playing": True},
               "queue": {"tracks": [{"ratingKey": "5", "title": "Song 5"}, dict(NAMED)], "index": 1}}, "192.168.1.9")
seen = json.dumps([r2.device("u", "oldtv"), r2.devices("u", -1), r2.playing()])
check("a lent song reported unhidden: the server keeps only its stand-in", "Secret" not in seen and "A song from your phone" in seen and "Song 5" in seen, seen[:300])
check("...in the queue it hands on too", "Secret" not in json.dumps(r2.queue("u", "oldtv")))
check("...never kept in a recent queue or a last place (queues.slim)", queues_mod.slim(dict(NAMED)) is None
      and queues_mod.slim({**NAMED, "ratingKey": "x", "lent": {"id": lid(1)}}) is None and queues_mod.is_local_key("lent:" + lid(1))
      and queues_mod.slim({"ratingKey": "5", "title": "Song 5"})["title"] == "Song 5")
pp = os.path.join(tempfile.mkdtemp(), "places.json")
pl = lastplace.Places(pp)
pl.heard("u", {"id": "oldtv", "kind": "tv", "state": {"track": dict(NAMED), "pos": 5}, "queue": {"tracks": [{"ratingKey": "5", "title": "Song 5"}, dict(NAMED)], "index": 1}})
pl.save()
check("...and the last place on disk has no name of it", "Secret" not in (open(pp, encoding="utf-8").read() if os.path.exists(pp) else ""))

srv.shutdown()
print(f"\n{'all good' if not fails else f'{fails} failed'}")
sys.exit(1 if fails else 0)
