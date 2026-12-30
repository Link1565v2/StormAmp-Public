r"""The visualiser by itself (static/viz.html, vizpage.js; 24 Dec 2026), for StormLight's own StormAmp screen: the real page
in Edge or Chrome with no window (WebGL worked out on the processor), against a stand-in server with made-up levels. No
Plex, no real accounts. Checks window.stormViz (set, next, prev, and the menu: menu, pick, show), the title being the visualiser's name, that the picture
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
PREFS = {"accent": "#3366ff", "viz": {"startStyle": "last", "shown": {"fire": False}, "colV": 2, "bars": {"colour": "ice"}, "flow": {"saved": {"Mine / 1": [1, 2]}}}}

DRIVER = """
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = { errors: [] };
  addEventListener("error", (e) => out.errors.push(String(e.message)));
  addEventListener("unhandledrejection", (e) => out.errors.push(String(e.reason)));
  try {
    for (let i = 0; i < 100 && !window.stormViz && document.title !== "Not Signed In"; i++) await wait(100);
    window.first = window.stormViz && VizCfg.c.bars.colour;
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
      out.next = []; for (let i = 0; i < 19; i++) { stormViz.next(); out.next.push(document.title); await wait(150); }
      out.kept = localStorage.getItem("ppe.vizStyle"); out.at = document.title;
      stormViz.prev(); out.prev = document.title;
      out.size = [...document.querySelectorAll("canvas")].filter((c) => !c.hidden).map((c) => [c.getBoundingClientRect().width === innerWidth, c.getBoundingClientRect().height === innerHeight]);
      // the menu: every page of it walked, then things picked
      const M = out.menu = { pages: 0, big: 0, bigAt: "", ms: 0, bad: [], labels: [] };
      const KINDS = ["pick", "check", "more", "heading", "line"];
      const walk = (id, n) => {
        const t0 = performance.now(), p = JSON.parse(JSON.stringify(stormViz.menu(id))), size = JSON.stringify(p).length;
        M.ms = Math.max(M.ms, performance.now() - t0); M.pages++;
        if (size > M.big) { M.big = size; M.bigAt = p.id; }
        if (p.id !== id || !p.title || !p.rows.length || n > 6) M.bad.push(["page", id, p.id]);
        const ids = p.rows.filter((r) => r.kind !== "line").map((r) => r.id);
        if (new Set(ids).size !== ids.length) M.bad.push(["twice", id]);
        for (const r of p.rows) {
          if (!KINDS.includes(r.kind) || (r.kind !== "line" && !r.label)) M.bad.push(["row", r]);
          M.labels.push(r.label);
          // (the pages of a theme's shapes: the first theme's of each group only)
        }
        return p;
      };
      const top = walk("", 0), opens = (r) => r.kind === "more" || r.more;
      M.top = top.rows.map((r) => r.label || "-"); M.on = top.rows.filter((r) => r.on).map((r) => r.label);
      for (const a of top.rows.filter(opens)) { const p = walk(a.id, 1), l = p.rows.filter(opens); if (p.parent !== "") M.bad.push(["parent", p.parent]);
        for (const b of l.slice(0, 4).concat(l.slice(-3))) { const q = walk(b.id, 2), c = q.rows.find(opens); if (c) walk(c.id, 3); } }
      const row = (p, label) => p.rows.find((r) => r.label === label) || {}, find = (...l) => { let p = stormViz.menu(); for (const x of l) p = stormViz.menu(row(p, x).id); return p; };
      let p = stormViz.pick(row(stormViz.menu(), "Waves").id);
      M.waves = [p.id, document.title, row(p, "Waves").on, row(p, "Bars").on];
      stormViz.pick(row(find("Flow"), "Any Shape").id);      // (opened again: what was ticked before let go)
      p = find("Flow", "Standard"); const two = p.rows.filter((r) => r.kind === "check" && r.show).slice(0, 2);
      p = stormViz.pick(two[0].id); const one = row(p, two[0].label).on; p = stormViz.pick(two[1].id);
      M.ticks = [one, row(p, two[0].label).on, row(p, two[1].label).on, document.title, VizCfg.c.flow.pool.length, p.title];
      p = stormViz.pick(two[1].id); M.untick = [!!row(p, two[1].label).on, VizCfg.c.flow.pool.length];
      p = stormViz.show(two[1].id); M.shown = !!row(p, two[1].label).on;
      await wait(4000); M.showing = row(stormViz.menu(p.id), two[1].label).note;
      p = find("Flow", "Saved Lists"); M.saved = p.rows.map((r) => r.label);
      p = stormViz.pick(row(p, "Mine / 1").id); M.used = [row(p, "Mine / 1").on, VizCfg.c.flow.pool];
      p = find("Theme"); p = stormViz.pick(row(p, "No Theme").id); M.none = [row(p, "No Theme").on, VizTheme.none()];
      p = stormViz.pick(row(p, "Reset To Auto").id); M.auto = [row(p, "Reset To Auto").on, VizTheme.none()];
      stormViz.pick(row(stormViz.menu(), "Bars").id); await wait(200);
      p = find("Colour"); M.colour = p.rows.filter((r) => r.on).map((r) => r.id); const other = p.rows.find((r) => r.kind === "pick" && !r.on && r.id !== p.rows[0].id);
      p = stormViz.pick(other.id); M.coloured = [p.rows.find((r) => r.id === other.id).on, VizCfg.c.bars.colour];
      M.picks = Object.keys(JSON.parse(localStorage.getItem("ppe.vizPicks"))).sort();
      VizCfg.take({ colV: 2, bars: { colour: "ice" } }); M.taken = VizCfg.c.bars.colour;     // (what the server's copy alone would do)
      M.lost = [stormViz.menu("nothing/here").id, stormViz.pick("nothing/here").id, stormViz.pick("").id];
      p = find("Reset All"); M.ask = p.rows.map((r) => r.kind);
      if (!location.search.includes("again")) {      // (the page opened again: the picks still there)
        stormViz.pick(other.id); sessionStorage.setItem("out", JSON.stringify(out)); sessionStorage.setItem("want", VizCfg.c.bars.colour); location.search = "?drive&again"; return;
      }
      M.again = [sessionStorage.getItem("want"), window.first];
      p = stormViz.pick(p.rows[1].id); M.reset = [p.id, VizCfg.c.bars.colour, VizCfg.c.flow.pool.length, Object.keys(VizCfg.c.flow.saved), localStorage.getItem("ppe.vizPicks")];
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
        check("window.stormViz: set, next, prev", o["hook"] == ["menu", "next", "pick", "prev", "set", "show"], o["hook"])
        check("Bars to begin with, and the title says so", o["first"] == "Bars", o["first"])
        check("the picture follows the levels", o["loud"] > o["silent"] + 5, o)
        check("paused: it dies down", o["paused"] < o["loud"] * 0.6, o)
        check("next goes round the ones turned on (no Fire, no Psalms), back to where it began",
              len(set(o["next"])) == 16 and not {"Fire", "Psalms"} & set(o["next"]) and o["next"][15] == "Bars" and {"Aquarium", "Bouncing Logo", "Neon Slice", "Flow", "Waves", "Pipes", "Star Gazer"} <= set(o["next"]), o["next"])
        check("prev goes back one", o["prev"] == o["next"][-2], (o["prev"], o["next"]))
        check("the one up is kept in this browser", o["kept"] == {"Bouncing Logo": "bounce", "Flow": "flow", "Bars": "bars", "Lava Lamp": "lava"}.get(o["at"]), (o["kept"], o["at"]))
        check("it fills the window", o["size"] and all(all(s) for s in o["size"]), o["size"])
        check("no player and no buttons", o["media"] == 0, o["media"])
        m = o["menu"]
        check("menu: the visualisers, Colour, Theme, Picture Quality and Reset All; no Cover, Save A Picture or Fire", {"Bars", "Flow", "Waves", "Theme", "Colour", "Picture Quality", "Reset All"} <= set(m["top"]) and not {"Cover", "Save A Picture", "Fire"} & set(m["top"]), m["top"])
        check("menu: every page asked for is right, the one up is on", not m["bad"] and m["pages"] > 60 and len(m["on"]) == 1, (m["bad"][:5], m["pages"], m["on"]))
        check("menu: nothing that would save to the server", not {"Save Ticked As\u2026", "Save This Look As\u2026", "Save Ticked Over It", "Save This Look Over It", "Delete", "Open As Window"} & set(m["labels"]))
        check("menu: pages small enough to pass over", m["big"] < 40000, (m["big"], m["bigAt"]))
        print(f"      (menu: {m['pages']} pages, the biggest {m['big']} characters ({m['bigAt']}), the slowest {m['ms']:.0f} ms)")
        check("pick a visualiser: it's up, the title too", m["waves"] == ["", "Waves", True, None] or m["waves"] == ["", "Waves", True], m["waves"])
        check("tick two shapes: both ticked, taking turns, Flow up", m["ticks"] == [True, True, True, "Flow", 2, "Standard"], m["ticks"])
        check("untick one: the other held", not m["untick"][0] and m["untick"][1] == 0, m["untick"])
        check("show: it now, not ticked", not m["shown"] and m["showing"] == "Showing", (m["shown"], m["showing"]))
        check("Saved Lists: the person's, to use only", m["saved"] == ["Mine / 1"] and m["used"] == [True, [1, 2]], (m["saved"], m["used"]))
        check("Theme: No Theme, and back to Auto", m["none"] == [True, True] and m["auto"] == [True, False], (m["none"], m["auto"]))
        check("Colour: the person's to begin with, then the one picked", len(m["colour"]) == 1 and m["coloured"][0] and m["coloured"][1] != "ice", (m["colour"], m["coloured"]))
        check("only what was picked is kept here", m["picks"] == ["bars", "flow"], m["picks"])
        check("a row that isn't there: the nearest page, nothing done", m["lost"] == ["", "", ""], m["lost"])
        check("opened again: what was picked is still there", m["again"][0] and m["again"][0] == m["again"][1], m["again"])
        check("Reset All asks, then the person's own settings are back", m["ask"] == ["heading", "pick"] and m["reset"] == ["", "ice", 0, ["Mine / 1"], "{}"], (m["ask"], m["reset"]))
        check("levels asked for the library song only", lev and all(a.startswith("/api/vizlevels/123?") for a in lev), lev)
        check("each piece of them once a play (the song's put on twice, in a page opened twice)", all(lev.count(a) <= 4 for a in lev), lev)
        check("nothing else asked for, nothing saved (Thunderstorm's own pictures and PCs offering some only read)",
              all(a.startswith(("/api/prefs", "/api/vizlevels/", "/api/thumb?a=9&")) or a in ("/api/stormpics", "/api/stormpics/rtc/hosts") for a in asked), asked)
    o, asked = run(exe, srv.server_port, False)
    check("signed out: says so, and no stormViz", o.get("first") == "Not Signed In" and o.get("hook") is None, o)
    check("signed out: asked once, then left alone", asked == ["/api/prefs"], asked)
    print("FAILED" if fails else "PASS  the visualiser page")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
