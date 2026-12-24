"""Songs' files borrowed from Plex when StormAmp can't see its folder (plexfile.py, app.py file_here; 24 Dec 2026).
A stand-in Plex on this computer; no real Plex.  Run:  python tests/check_plexfile.py"""
import http.server
import os
import sys
import tempfile
import threading
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401
import app  # noqa: E402
import plexfile  # noqa: E402
from plex import PlexError  # noqa: E402

fails = 0


def check(what, ok, got=""):
    global fails
    fails += not ok
    print(("PASS  " if ok else "FAIL  ") + what + ("" if ok else f"  {got}"))


SONG = os.urandom(3_000_000)
asked = []


class Plex(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        asked.append(self.path)
        short = "/parts/9/" in self.path
        self.send_response(200)
        self.send_header("Content-Length", str(len(SONG)))
        self.end_headers()
        self.wfile.write(SONG[:1000] if short else SONG)
        self.close_connection = True


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Plex)
threading.Thread(target=srv.serve_forever, daemon=True).start()
opener = lambda part: urllib.request.urlopen(f"http://127.0.0.1:{srv.server_port}{part}", timeout=10)  # noqa: E731
tmp = tempfile.mkdtemp()
app.PLEXFILES = os.path.join(tmp, "plexfiles")
P = "/library/parts/7/1700000000/file.flac"

got = [None] * 6
ts = [threading.Thread(target=lambda i=i: got.__setitem__(i, app.file_here(r"L:\Nowhere\song.flac", P, opener))) for i in range(6)]
[t.start() for t in ts]; [t.join() for t in ts]
check("a song whose folder isn't here: a whole copy from Plex", got[0] and open(got[0], "rb").read() == SONG, got[0])
check("...asked for once, however many want it together", len(set(got)) == 1 and len(asked) == 1, asked)
check("...with its own kind of file (ffmpeg, players)", got[0].endswith(".flac"))
check("...dated as Plex's file is, so copies made from it are kept", int(os.stat(got[0]).st_mtime) == 1700000000)
app.file_here(None, P, opener)
check("asked again: the kept copy", len(asked) == 1)
new = app.file_here(None, "/library/parts/7/1800000000/file.flac", opener)
check("the file changed in Plex: fetched afresh, never the old copy", new != got[0] and len(asked) == 2)

own = os.path.join(tmp, "own.flac")
open(own, "wb").write(b"mine")
check("a file that's here is used as it is, Plex not asked", app.file_here(own, P, opener) == own and len(asked) == 2)

check("cut short: no copy, and nothing half done is kept", app.file_here(None, "/library/parts/9/1700000000/file.flac", opener) is None
      and len(os.listdir(app.PLEXFILES)) == 2, os.listdir(app.PLEXFILES))


def down(part):
    raise PlexError("Plex isn't answering")


check("Plex down: none, and no crash", app.file_here(None, "/library/parts/8/1700000000/file.flac", down) is None)
for bad in ("/library/parts/7/../../etc/passwd", "http://elsewhere/file.flac", "", None, "/library/parts/7/1/file.flac/../x"):
    check(f"not a file of Plex's: {bad!r} isn't asked for", app.file_here(None, bad, opener) is None)
n = len(asked)
plexfile.BIGGEST = 1000
check("too big: not fetched", app.file_here(None, "/library/parts/10/1700000000/file.mkv", opener) is None and len(asked) == n + 1)
plexfile.BIGGEST = 700 * 1024 ** 2

plexfile.LIMIT = 4_000_000
app.file_here(None, "/library/parts/11/1700000000/file.flac", opener)
check("over the limit, but all just used: none taken away", len(os.listdir(app.PLEXFILES)) == 3)
os.utime(got[0], (time.time() - 5000, 1700000000)); os.utime(new, (time.time() - 4000, 1800000000))
app.file_here(None, "/library/parts/11/1700000000/file.flac", opener)
check("...later: the longest unused go", not os.path.exists(got[0]) and not os.path.exists(new) and len(os.listdir(app.PLEXFILES)) == 1)

app.music_folders = lambda: [{"key": "1", "name": "Music", "plex": r"L:\Music", "path": r"L:\Music", "ok": False, "seen": False, "write": True, "net": False}]
try:
    app.atmos_locate()
    said = ""
except Exception as e:  # noqa: BLE001
    said = str(e)
check("making songs stereo still needs the folder itself, and says why", "changes the files" in said and "Settings › Folders" in said, said)
print(f"\n{fails} failed" if fails else "\nall passed")
sys.exit(bool(fails))
