r"""A converted song's stream can be asked for "whole", so a download can tell all of it from a cut-short one
(audit 2026-11-30, 8: app.py _send_unsized). Through a throwaway copy of the app on a free port, with a temp data
folder (tests/_isolate.py) and a stand-in Plex whose "conversion" is a list of pieces: nothing real is read.

A song Plex converts as it goes has no length, so the answer used to end when the connection did, whether Plex had
finished or its stream had broken: the apps kept a cut-short file as the song. Now a request with the header
X-StormAmp-Whole: 1 gets the answer in chunks, and the last, empty chunk only when reading Plex's stream ended
without an error. Here the raw bytes of the answers are read off the socket:
  with the header,    read to the end, no error  -> HTTP/1.1, chunked, the header echoed, every piece, the last chunk
  with the header,    an error part way          -> the same start, and NO last chunk (a client reads it as incomplete)
  with the header,    a stated length cut short  -> NO last chunk either (reading it gives no error: what's left is looked at)
  without the header, read to the end            -> as it always was: HTTP/1.0, no chunks, just the bytes
  without the header, Plex's stream drops        -> as it always was: the bytes so far, then the connection closes
and Python's own HTTP client is given the first two, to see it takes one and refuses the other.

WHAT THIS DOES NOT SHOW, because it isn't so: that every cut-short conversion is caught. If Plex's answer has neither
chunks nor a length and it simply closes the connection early, reading it ends with no error and nothing left over,
exactly as a finished one does, and the last chunk IS sent ("the known limit" below holds that as it is, so nobody
reads these checks as saying more). Which way a real Plex sends it hasn't been looked at.

    python tests\run_all.py wholestream
"""
import http.client
import os
import socket
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


PIECES = [b"A" * 70000, b"B" * 1000, b"C" * 5]       # (more than one read's worth, then two small ones)


class FakeStream:
    """Plex converting a song: its pieces, then the end - or, broken, an error part way (as http.client gives
    when Plex's own chunked answer is cut short, or the connection drops)."""

    def __init__(self, breaks=None):
        self.left, self.breaks, self.reads = b"".join(PIECES), breaks, 0
        if breaks == "short":                           # (as http.client has it: what's still to come of a stated length)
            self.length = len(self.left)

    def read(self, n):
        self.reads += 1
        if self.breaks in ("short", "silent") and self.reads > 1:
            return b""                                  # (the connection closed early: no error, just nothing more)
        if self.breaks and self.reads > 1:              # (the first read's worth sent, the rest not)
            raise self.breaks
        if self.breaks == "short":
            self.length -= min(n, len(self.left))
        out, self.left = self.left[:n], self.left[n:]
        return out

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class FakePlex:
    machine_id = "fake-machine"
    breaks = None

    def media(self, rk):
        return "ape", "ape", None, "/library/parts/1/file.ape"      # (not a format browsers play: converted)

    def transcode_mp3(self, rk, session, offset=0, kbps=320):
        return FakeStream(self.breaks)


app.plex = FakePlex()
app._lib["lib"] = type("Lib", (), {"get": staticmethod(lambda rk: {"duration": 20 * 60000})})()
srv = _isolate.serve(app)


def raw(whole, version="1.1"):
    """The answer to GET /api/stream/123, every byte of it until the server closes the connection."""
    s = socket.create_connection(("127.0.0.1", app.PORT), timeout=20)
    try:
        s.sendall((f"GET /api/stream/123 HTTP/{version}\r\nHost: 127.0.0.1:{app.PORT}\r\n"
                   + ("X-StormAmp-Whole: 1\r\n" if whole else "") + "\r\n").encode())
        got = b""
        while True:
            piece = s.recv(65536)
            if not piece:
                return got
            got += piece
    finally:
        s.close()


def parts(answer):
    head, _, body = answer.partition(b"\r\n\r\n")
    lines = head.decode("latin-1").split("\r\n")
    return lines[0], {k.lower(): v for k, _, v in (x.partition(": ") for x in lines[1:])}, body


def chunked(body):
    """The body Plex's pieces make when sent in 64 KiB reads, each as a chunk; with the last, empty one or not."""
    data, out = b"".join(PIECES), b""
    for i in range(0, len(data), 64 * 1024):
        c = data[i:i + 64 * 1024]
        out += b"%x\r\n%s\r\n" % (len(c), c)
    return out


ALL = b"".join(PIECES)

# ---- asked for whole, and Plex's stream is read to its end with no error
status, h, body = parts(raw(True))
check("whole, read to the end with no error: HTTP/1.1 200, chunked, the header echoed, the connection closed after it",
      status.startswith("HTTP/1.1 200") and h.get("transfer-encoding") == "chunked" and h.get("x-stormamp-whole") == "1"
      and h.get("connection") == "close" and "content-length" not in h and h.get("content-type") == "audio/mpeg", (status, h))
check("...every piece, each a proper chunk, then the last empty chunk", body == chunked(ALL) + b"0\r\n\r\n", body[-40:])

# ---- asked for whole, and Plex's stream breaks part way: no last chunk, whatever the error is
for err in (http.client.IncompleteRead(b"", 5), ConnectionResetError("Plex hung up"), OSError("timed out"), ValueError("anything else")):
    FakePlex.breaks = err
    status, h, body = parts(raw(True))
    name = type(err).__name__
    check(f"whole, Plex breaks part way ({name}): the same start, the first piece's chunks",
          status.startswith("HTTP/1.1 200") and h.get("transfer-encoding") == "chunked" and h.get("x-stormamp-whole") == "1"
          and body.startswith(b"10000\r\n" + b"A" * 65536 + b"\r\n"), (status, h, body[:20]))
    check(f"...and NO last chunk ({name}): the answer just stops", body == b"10000\r\n" + b"A" * 65536 + b"\r\n", body[-40:])
# a stated length, and the connection closed before all of it came: reading gives no error, but there's some left
FakePlex.breaks = "short"
status, h, body = parts(raw(True))
check("whole, Plex stated a length and stopped short of it: NO last chunk", body == b"10000\r\n" + b"A" * 65536 + b"\r\n", body[-40:])
# THE KNOWN LIMIT (not a wanted behaviour, held here as it is): no chunks and no length from Plex, and it closes early.
# Nothing tells that from the end, so it is sent as whole. If this ever changes, the comment in app.py changes with it.
FakePlex.breaks = "silent"
status, h, body = parts(raw(True))
check("the known limit: a cut that Plex's answer gives no sign of IS sent as whole",
      body == b"10000\r\n" + b"A" * 65536 + b"\r\n0\r\n\r\n", body[-40:])
FakePlex.breaks = None


# ...as a real HTTP client reads them
def read_whole():
    c = http.client.HTTPConnection("127.0.0.1", app.PORT, timeout=20)
    try:
        c.request("GET", "/api/stream/123", headers={"X-StormAmp-Whole": "1"})
        return c.getresponse().read()
    finally:
        c.close()


check("a client reading the whole one gets every byte", read_whole() == ALL)
FakePlex.breaks = http.client.IncompleteRead(b"", 5)
try:
    got = read_whole()
    check("a client reading the broken one is told it's incomplete", False, f"read {len(got)} bytes with no error")
except (http.client.IncompleteRead, http.client.HTTPException, ConnectionError) as e:
    check("a client reading the broken one is told it's incomplete", True, type(e).__name__)
FakePlex.breaks = None

# ---- not asked for: exactly as it always was
status, h, body = parts(raw(False))
check("not asked, read to the end: HTTP/1.0 200, no chunks, no echo, just the bytes",
      status.startswith("HTTP/1.0 200") and "transfer-encoding" not in h and "x-stormamp-whole" not in h
      and "content-length" not in h and body == ALL, (status, h, len(body)))
FakePlex.breaks = ConnectionResetError("Plex hung up")
status, h, body = parts(raw(False))
check("not asked, Plex's stream drops: the bytes so far, then the connection closes (as before)",
      status.startswith("HTTP/1.0 200") and "transfer-encoding" not in h and body == b"A" * 65536, (status, len(body)))
FakePlex.breaks = None
# (an HTTP/1.0 client can't read chunks: asked or not, it gets the plain stream)
status, h, body = parts(raw(True, "1.0"))
check("asked for by an HTTP/1.0 client: the plain stream, no chunks, no echo",
      status.startswith("HTTP/1.0 200") and "transfer-encoding" not in h and "x-stormamp-whole" not in h and body == ALL, (status, h))

srv.shutdown()
print("wholestream ok" if not fails else f"FAILED: {fails}")
sys.exit(1 if fails else 0)
