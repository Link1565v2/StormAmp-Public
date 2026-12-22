"""A stand-in StormAmp for the Android app's download tests (DownloadQueueTest.kt): on
127.0.0.1:8770 it serves /api/stream/<rk> for a few made-up tracks, each misbehaving its own
way, and logs what it was asked for. No Plex, no real server.

    python tests\\dropper.py        (then: adb reverse tcp:8770 tcp:8770)

    5001  3 MB, Range: the first answer stops half way (the connection just closes)
    5002  3 MB, no Range: the first answer stops half way, so the next starts over
    5003  2 MB: "503" twice, then fine
    5004  404 (a track that isn't there): not tried again
    5005  20 MB, sent slowly (to be stopped part way)
    5006  1 MB, fine
    abs-7001-li_book01  2 MB, an audiobook's file: Range, the first answer stops half way
GET /_log: [{"rk", "range", "status", "sent"}]; GET /_sha/<rk>: the track's SHA-256;
GET /_reset: the log and the misbehaving afresh. GET /_away/<secs>: for that long it's out of
reach (a restart, the PC off): everything else has its connection closed with no answer (logged
as status "away"), /api/status too.
POST /api/timeline (a player's report): logged (GET /_posts), answered as GET /_timeline/<what>
last said: "ok" (the default), a status ("503", "400"), or "drop" (the connection just closes).
"""
import hashlib
import json
import random
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SIZES = {"5001": 3_000_000, "5002": 3_000_000, "5003": 2_000_000, "5005": 20_000_000, "5006": 1_000_000,
         "abs-7001-li_book01": 2_000_000}
DATA = {rk: random.Random(rk).randbytes(n) for rk, n in SIZES.items()}
lock = threading.Lock()
log, asked, posts, timeline = [], {}, [], "ok"
away_until = 0.0


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *a):
        print(time.strftime("%H:%M:%S"), self.command, self.path, fmt % a, flush=True)

    def _json(self, obj, status=200):
        b = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        global log, asked, posts, timeline, away_until
        if self.path == "/_posts":
            with lock:
                return self._json(posts)
        m = re.fullmatch(r"/_timeline/(\w+)", self.path)
        if m:
            timeline = m.group(1)
            return self._json({"ok": True})
        if self.path == "/_log":
            with lock:
                return self._json(log)
        if self.path == "/_reset":
            with lock:
                log, asked, posts, timeline = [], {}, [], "ok"
                away_until = 0.0
            return self._json({"ok": True})
        m = re.fullmatch(r"/_away/(\d+)", self.path)
        if m:
            away_until = time.time() + int(m.group(1))
            return self._json({"ok": True})
        if time.time() < away_until:
            m = re.fullmatch(r"/api/stream/([\w-]+)(\?.*)?", self.path)
            if m:
                with lock:
                    log.append({"rk": m.group(1), "range": self.headers.get("Range"), "status": "away", "sent": 0})
            self.close_connection = True
            self.connection.shutdown(2)                  # (no answer at all)
            return
        m = re.fullmatch(r"/_sha/([\w-]+)", self.path)
        if m:
            return self._json({"sha": hashlib.sha256(DATA[m.group(1)]).hexdigest(), "size": len(DATA[m.group(1)])})
        m = re.fullmatch(r"/api/stream/([\w-]+)(\?.*)?", self.path)
        if not m:
            return self._json({"error": "not here"}, 404)
        rk, rng = m.group(1), self.headers.get("Range")
        with lock:
            n = asked[rk] = asked.get(rk, 0) + 1
            rec = {"rk": rk, "range": rng, "status": None, "sent": 0}
            log.append(rec)
        if rk == "5004" or rk not in DATA:
            rec["status"] = 404
            return self._json({"error": "That track isn't in the library"}, 404)
        if rk == "5003" and n <= 2:
            rec["status"] = 503
            return self._json({"error": "reading the library"}, 503)
        data, start, status = DATA[rk], 0, 200
        if rng and rk != "5002":
            mm = re.fullmatch(r"bytes=(\d+)-", rng)
            if mm:
                start, status = int(mm.group(1)), 206
        body = data[start:]
        rec["status"] = status
        self.send_response(status)
        self.send_header("Content-Type", "audio/flac")
        self.send_header("Content-Length", str(len(body)))
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{len(data) - 1}/{len(data)}")
        if rk != "5002":
            self.send_header("Accept-Ranges", "bytes")
        self.end_headers()
        cut = len(body) // 2 if rk in ("5001", "5002", "abs-7001-li_book01") and n == 1 else None
        try:
            for i in range(0, len(body), 65536):
                if cut is not None and i >= cut:
                    self.close_connection = True
                    self.connection.shutdown(2)          # (dropped part way)
                    return
                self.wfile.write(body[i:i + 65536])
                rec["sent"] += min(65536, len(body) - i)
                if rk == "5005":
                    time.sleep(0.05)                     # (about 1.3 MB a second)
        except (ConnectionError, OSError):
            pass


    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if self.path != "/api/timeline":
            return self._json({"error": "not here"}, 404)
        with lock:
            what = timeline
            posts.append({"answer": what, **json.loads(body or b"{}")})
        if what == "drop":
            self.close_connection = True
            self.connection.shutdown(2)
            return
        if what != "ok":
            return self._json({"error": "no"}, int(what))
        return self._json({"ok": True})


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8770), H).serve_forever()
