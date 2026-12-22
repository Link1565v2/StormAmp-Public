"""A stand-in for Cloudflare in front of a StormAmp that's restarting: on 127.0.0.1:8769, it
answers 502 with its own HTML page for the first DOWN seconds after its first request, then
passes every request on to the test server on 8766 (Range and all)."""
import sys
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DOWN = float(sys.argv[1]) if len(sys.argv) > 1 else 15
first = None


class H(BaseHTTPRequestHandler):
    def log_message(self, fmt, *a):
        print(time.strftime("%H:%M:%S"), self.command, self.path[:60], fmt % a, flush=True)

    def do_GET(self):
        global first
        first = first or time.time()
        if time.time() - first < DOWN:
            body = b"<html><body>Bad gateway: the origin is unreachable</body></html>"
            self.send_response(502)
            self.send_header("Content-Type", "text/html")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        h = {k: v for k, v in self.headers.items() if k.lower() in ("range", "cookie", "accept")}
        try:
            r = urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8766" + self.path, headers=h), timeout=30)
        except urllib.error.HTTPError as e:
            r = e
        self.send_response(r.status if hasattr(r, "status") else r.code)
        for k, v in r.headers.items():
            if k.lower() not in ("transfer-encoding", "connection"):
                self.send_header(k, v)
        self.end_headers()
        try:
            while True:
                b = r.read(65536)
                if not b:
                    break
                self.wfile.write(b)
        except (ConnectionError, OSError):
            pass


ThreadingHTTPServer(("127.0.0.1", 8769), H).serve_forever()
