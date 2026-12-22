"""A stand-in for transcriber/server.py (the GPU transcriber), for testing readalong.py: the
same API and key check, but its "transcription" is made up: one line every 5 s of a pretend
60 s file, saying which file it came from (by its size). Each job takes about `secs`.

start(port, key, secs=1.0) -> the server; .state: .fail (how many jobs to fail next),
.jobs (what it was sent: id -> {"name", "bytes"}), .deleted (ids stopped), .say (if set:
job -> [(start, end, text)], what it "heard" instead).
"""
import json
import re
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class State:
    def __init__(self, key, secs):
        self.key, self.secs = key, secs
        self.fail = 0
        self.jobs, self.deleted = {}, []
        self.say = None
        self.lock = threading.Lock()


def start(port, key, secs=1.0):
    st = State(key, secs)

    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def send(self, code, obj):
            data = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def any(self):
            path = self.path.split("?", 1)[0]
            if self.headers.get("Authorization") != "Bearer " + st.key:
                self.close_connection = True
                return self.send(401, {"error": "Wrong key"})
            if path == "/health":
                return self.send(200, {"ok": True, "model": "fake", "loaded": False, "queue": 0})
            if path == "/jobs" and self.command == "POST":
                n = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(n)
                jid = uuid.uuid4().hex
                with st.lock:
                    failing = st.fail > 0
                    st.fail -= failing
                    st.jobs[jid] = {"name": self.path.split("name=", 1)[-1], "bytes": len(body), "t0": time.time(), "fail": failing}
                return self.send(200, {"id": jid})
            m = re.fullmatch(r"/jobs/([0-9a-f]{32})(/result)?", path)
            if m and m.group(1) in st.jobs:
                j = st.jobs[m.group(1)]
                if self.command == "DELETE":
                    st.deleted.append(m.group(1))
                    return self.send(200, {"ok": True})
                frac = min(1.0, (time.time() - j["t0"]) / st.secs)
                state = "failed" if j["fail"] and frac >= 0.5 else "done" if frac >= 1 else "running"
                if m.group(2):
                    if state != "done":
                        return self.send(409, {"error": "Not done yet"})
                    heard = st.say(j) if st.say else [(k * 5.0, k * 5.0 + 4.5, f"Line {k + 1} of a file of {j['bytes']} bytes.") for k in range(12)]
                    return self.send(200, {"language": "en", "duration": 60.0,
                                           "segments": [{"start": a, "end": b, "text": t} for a, b, t in heard]})
                return self.send(200, {"state": state, "done": round(frac * 60, 1), "duration": 60.0,
                                       "error": "Pretend failure" if state == "failed" else None})
            return self.send(404, {"error": "No such job"})

        do_GET = do_POST = do_DELETE = any

    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    srv.state = st
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv
