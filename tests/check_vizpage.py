r"""The visualiser by itself (static/viz.html, vizpage.js; 24 Dec 2026), for Marquee VR's own StormAmp screen: the real page
in Edge or Chrome with no window (WebGL worked out on the processor), against a stand-in server with made-up levels. No
Plex, no real accounts. Checks window.stormViz (set, next, prev), the title being the visualiser's name, that the picture
follows the levels and goes still when paused, that a Tidal song or a book asks for no levels, that nothing but the
settings, levels and covers is asked for and nothing is saved, and that signed out it says so and has no stormViz.

    python tests\run_all.py vizpage
"""
import json
import math
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = pathlib.Path(__file__).resolve().parent
STATIC = HERE.parent / "static"
TYPES = {".html": "text/html; charset=utf-8", ".js": "application/javascript", ".png": "image/png", ".webp": "image/webp"}
PREFS = {"accent": "#3366ff", "viz": {"startStyle": "last", "shown": {"fire": False}, "colV": 2}}

DRIVER = """
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = { errors: [] };
  addEventListener("error", (e) => out.errors.push(String(e.message)));
  addEventListener("unhandledrejection", (e) => out.errors.push(String(e.reason)));
  try {
    for (let i = 0; i < 100 && !window.stormViz && document.title !== "Not Signed In"; i++) await wait(100);
    out.hook = window.stormViz ? Object.keys(stormViz).sort() : null; out.first = document.title;
    if (window.stormViz) {
      const S = { rk: "123", title: "Made-Up Song", artist: "Nobody", album: "Test", albumKey: "9", positionMs: 5000, durationMs: 60000, playing: true };
      const lit = () => { const c = [...document.querySelectorAll("canvas")].find((x) => !x.hidden), t = document.createElement("canvas"); t.width = 64; t.height = 40;
        const g = t.getContext("2d"); g.drawImage(c, 0, 0, 64, 40); const d = g.getImageData(0, 0, 64, 40).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / 64 / 40; };
      await wait(1500); out.silent = lit();
      stormViz.set(S); await wait(2500); out.loud = lit();
      stormViz.set({ ...S, positionMs: 7500, playing: false }); await wait(4000); out.paused = lit();
      stormViz.set({ ...S, rk: "tidal:55", albumKey: "" }); await wait(500);
      stormViz.set({ ...S, rk: "abs-1-li_1", albumKey: "" }); await wait(500);
      stormViz.set(null); stormViz.set({}); await wait(300);
      stormViz.set(S);
      out.next = []; for (let i = 0; i < 15; i++) { stormViz.next(); out.next.push(document.title); await wait(150); }
      out.kept = localStorage.getItem("ppe.vizStyle"); out.at = document.title;
      stormViz.prev(); out.prev = document.title;
      out.size = [...document.querySelectorAll("canvas")].filter((c) => !c.hidden).map((c) => [c.getBoundingClientRect().width === innerWidth, c.getBoundingClientRect().height === innerHeight]);
      out.media = document.querySelectorAll("audio,video,button").length;
    }
  } catch (e) { out.errors.push("driver: " + e); }
  await fetch("/result", { method: "POST", body: JSON.stringify(out) });
})();
"""


class Stub(BaseHTTPRequestHandler):
    signed, asked, result, done = True, [], None, threading.Event()

    def log_message(self, *a):
        pass

    def send(self, code, data, ctype="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if self.path != "/result":
            Stub.asked.append("POST " + self.path)
            return self.send(200, b"{}")
        Stub.result = json.loads(body)
        self.send(200, b"{}")
        Stub.done.set()

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        if u.path.startswith("/api/"):
            Stub.asked.append(self.path)
            if not Stub.signed:
                return self.send(401, b'{"error": "Please log in"}')
            if u.path == "/api/prefs":
                return self.send(200, json.dumps(PREFS).encode())
            if u.path.startswith("/api/vizlevels/"):          # (50 moments a second, 64 bands: a beat twice a second)
                q = dict(urllib.parse.parse_qsl(u.query))
                t0, n = float(q["from"]), int(float(q["len"]) * 50)
                return self.send(200, bytes(int(200 * math.exp(-((t0 + i / 50) % 0.5) * 3) * (1 - b / 90)) for i in range(n) for b in range(64)), "application/octet-stream")
            return self.send(404, b"{}")
        if u.path == "/driver.js":
            return self.send(200, DRIVER.encode(), TYPES[".js"])
        f = (STATIC / u.path.lstrip("/")).resolve()
        if STATIC not in f.parents or not f.is_file():
            return self.send(404, b"")
        data = f.read_bytes()
        if f.name == "viz.html" and "drive" in u.query:
            data = data.replace(b"</body>", b'<script src="/driver.js"></script></body>')
        self.send(200, data, TYPES.get(f.suffix, "application/octet-stream"))


def browser():
    for p in (r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
              r"C:\Program Files\Google\Chrome\Application\chrome.exe"):
        if os.path.isfile(p):
            return p
    return next((p for p in map(shutil.which, ("msedge", "google-chrome", "chromium", "chrome")) if p), None)


def run(exe, port, signed):
    Stub.signed, Stub.asked, Stub.result = signed, [], None
    Stub.done.clear()
    tmp = tempfile.mkdtemp(prefix="vizpage-")
    p = subprocess.Popen([exe, "--headless=new", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-first-run", "--disable-extensions",
                          "--disable-background-networking", "--disable-sync", "--mute-audio", "--window-size=1280,800",
                          f"--user-data-dir={tmp}", f"http://127.0.0.1:{port}/viz.html?drive"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        Stub.done.wait(150)
    finally:
        if os.name == "nt":                                      # (it and the ones it started, only this one's)
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True)
        else:
            p.kill()
        p.wait(20)
        shutil.rmtree(tmp, ignore_errors=True)
    return Stub.result or {"errors": ["the browser gave no result"]}, list(Stub.asked)


def main():
    exe = browser()
    if not exe:
        skip = os.environ.get("STORMAMP_ALLOW_NO_BROWSER") == "1"
        print("SKIP  no Edge or Chrome on this machine (STORMAMP_ALLOW_NO_BROWSER=1)" if skip else "FAIL  no Edge or Chrome on this machine (or set STORMAMP_ALLOW_NO_BROWSER=1)")
        return 0 if skip else 1
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Stub)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    fails = 0

    def check(name, ok, extra=""):
        nonlocal fails
        fails += not ok
        print(f"{'PASS' if ok else 'FAIL'}  {name} {'' if ok else extra}")
    o, asked = run(exe, srv.server_port, True)
    check("no errors in the page", not o["errors"], o["errors"])
    if "next" in o:
        lev = [a for a in asked if a.startswith("/api/vizlevels/")]
        check("window.stormViz: set, next, prev", o["hook"] == ["next", "prev", "set"], o["hook"])
        check("Bars to begin with, and the title says so", o["first"] == "Bars", o["first"])
        check("the picture follows the levels", o["loud"] > o["silent"] + 5, o)
        check("paused: it dies down", o["paused"] < o["loud"] * 0.6, o)
        check("next goes round the ones turned on (no Fire, no Psalms), back to where it began",
              len(set(o["next"])) == 13 and not {"Fire", "Psalms"} & set(o["next"]) and o["next"][12] == "Bars" and {"Flow", "Waves", "Pipes", "Star Gazer"} <= set(o["next"]), o["next"])
        check("prev goes back one", o["prev"] == o["next"][-2], (o["prev"], o["next"]))
        check("the one up is kept in this browser", o["kept"] == {"Flow": "flow", "Bars": "bars", "Lava Lamp": "lava"}.get(o["at"]), (o["kept"], o["at"]))
        check("it fills the window", o["size"] and all(all(s) for s in o["size"]), o["size"])
        check("no player and no buttons", o["media"] == 0, o["media"])
        check("levels asked for the library song only", lev and all(a.startswith("/api/vizlevels/123?") for a in lev), lev)
        check("each piece of them once a play (the song's put on twice)", all(lev.count(a) <= 2 for a in lev), lev)
        check("nothing else asked for, nothing saved", all(a.startswith(("/api/prefs", "/api/vizlevels/", "/api/thumb?a=9&")) for a in asked), asked)
    o, asked = run(exe, srv.server_port, False)
    check("signed out: says so, and no stormViz", o.get("first") == "Not Signed In" and o.get("hook") is None, o)
    check("signed out: asked once, then left alone", asked == ["/api/prefs"], asked)
    print("FAILED" if fails else "PASS  the visualiser page")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
