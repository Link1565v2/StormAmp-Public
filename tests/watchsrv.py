r"""Stand-in StormAmp for the Android app's WatchPlayIdleTest.kt (port 8772, no Plex):

    python tests\watchsrv.py        (then: adb reverse tcp:8772 tcp:8772)

It has: a favourite playlist 301, two For You mixes.
GET /_fav/<id|none> sets the favourite; GET /_log lists the paths asked for."""
import json, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

def tr(rk, title, artist):
    return {"ratingKey": rk, "title": title, "artist": artist, "album": "A", "duration": 180000}

PL = {"301": {"playlist": {"title": "Fave List"}, "items": [tr(str(9000 + i), f"Song {i}", f"Artist {i % 3}") for i in range(6)]}}
MIXES = [{"id": "mixA", "title": "Mix Alpha"}, {"id": "mixB", "title": "Mix Beta"}]
MIX = {"mixA": [tr("8101", "Alpha 1", "X"), tr("8102", "Alpha 2", "Y")],
       "mixB": [tr("8201", "Beta 1", "X"), tr("8202", "Beta 2", "Y")]}
state = {"fav": ""}
log = []
lock = threading.Lock()

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def out(self, o, code=200):
        b = json.dumps(o).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        p = self.path
        with lock: log.append(p)
        if p.startswith("/_fav/"):
            v = p[6:]; state["fav"] = "" if v == "none" else v; return self.out({"ok": True})
        if p == "/_log": return self.out(log)
        if p.startswith("/api/prefs"): return self.out({"favourite": state["fav"] or None})
        if p.startswith("/api/playlists/"):
            pid = p.split("/")[3].split("?")[0]
            return self.out(PL[pid]) if pid in PL else self.out({"error": "no"}, 404)
        if p == "/api/foryou": return self.out({"mixes": MIXES})
        if p.startswith("/api/foryou/mix?id="):
            m = p.split("=", 1)[1]
            return self.out({"mix": next(x for x in MIXES if x["id"] == m), "tracks": MIX[m]})
        if p.startswith("/api/status"): return self.out({"ok": True})
        self.out({"error": "not here"}, 404)

ThreadingHTTPServer(("127.0.0.1", 8772), H).serve_forever()
