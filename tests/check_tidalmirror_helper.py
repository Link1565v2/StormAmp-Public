r"""Pay Back on Tidal's helper (windows\TidalMirror, StormAmpTidal.exe) end to end, with stand-ins only: never Tidal.

A stand-in server on 127.0.0.1 answers the helper with the real tidalmirror.Mirror (its /api/tidalmirror/next and
/said, with the key, as app.py does) and serves a stand-in for Tidal's web player: a page with Tidal's buttons as
its web player names them (data-test tracklist-row / play-button / play / pause, a login button when "signed out"),
a real <audio> playing a tone, and the song's title in navigator.mediaSession. The page tells the stand-in server
what was pressed. The real helper is started with --page at that page and a throwaway --profile, and the check
plays, pauses, skips and stops songs the way StormAmp's players report them, and watches what the page does.

Opt-in (run_all --tidal, or by name): it builds the helper if there's no build (needs the .NET 8 SDK) and opens a
hidden WebView2 window.
"""
import http.server
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import wave
import struct
import math
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
import tidalmirror  # noqa: E402

PROJ = os.path.join(ROOT, "windows", "TidalMirror")
fails = []


def check(name, got, want):
    ok = got == want
    print(f"{'ok  ' if ok else 'FAIL'}  {name}: {got!r}" + ("" if ok else f" (wanted {want!r})"), flush=True)
    if not ok:
        fails.append(name)


def helper_exe():
    # (STORMAMP_TIDAL_HELPER_EXE: another build of the helper, to show a check fails without a fix)
    if os.environ.get("STORMAMP_TIDAL_HELPER_EXE"):
        return os.environ["STORMAMP_TIDAL_HELPER_EXE"]
    out = os.path.join(PROJ, "bin", "Release", "net8.0-windows")
    exe = os.path.join(out, "StormAmpTidal.exe")
    src = max(os.path.getmtime(os.path.join(PROJ, f)) for f in ("Program.cs", "TidalMirror.csproj"))
    if not os.path.isfile(exe) or os.path.getmtime(exe) < src:
        r = subprocess.run(["dotnet", "build", PROJ, "-c", "Release", "-v", "q", "--nologo"], capture_output=True, text=True)
        if r.returncode:
            print(r.stdout[-2000:] + r.stderr[-2000:])
            sys.exit("FAIL  the helper didn't build")
    return exe


# ---- the stand-in Tidal page
SONGS = {"501": "Copper Lanterns", "502": "Umberlight", "503": "Brindlewick"}
PAGE = """<!doctype html><title>Stand-in Tidal</title>
<div id="main"></div>
<footer><button data-test="play" id="play" hidden>Play</button><button data-test="pause" id="pause" hidden>Pause</button></footer>
<audio id="video-one"></audio><audio id="video-two"></audio>
<script>
// (two players, as Tidal's page has: a song Tidal moves on to by itself can play on the second one, the song before
// left on the first, paused. Songs started by their play button are on the first)
const SONGS = %s, els = [document.getElementById("video-one"), document.getElementById("video-two")], main = document.getElementById("main");
let cur = null, el = els[0];
const tell = (what, extra) => fetch("/page/said", { method: "POST", body: JSON.stringify({ what, cur, ...extra }) });
const footer = () => { document.getElementById("play").hidden = !el.paused; document.getElementById("pause").hidden = el.paused; };
// (as Tidal's page: the song it's on has no play button in its row, and the page redraws as it plays and stops)
for (const x of els) {
  x.onplay = x.onpause = () => { footer(); render(); };
  x.onseeked = () => { if (x === el) tell("seeked", { t: x.currentTime }); };
  x.onended = () => { if (x !== el) return; tell("ended"); if (AUTOPLAY) next(); };
}
let AUTOPLAY = true;
function start(id, second) {
  const to = second ? els[1] : els[0];
  if (to !== el) { el.pause(); if (!second) { els[1].removeAttribute("src"); els[1].load(); } }
  el = to;
  cur = id; el.src = "/tone.wav?" + id; el.currentTime = 0;
  // (NAMING late: the page still showing the song before's name for 2 s; rename: its name made fuller 2 s in, as
  // Tidal's page can. 14 Dec 2026: songs paused a few seconds in and called finished)
  if (NAMING !== "late") navigator.mediaSession.metadata = new MediaMetadata({ title: SONGS[id] });
  if (NAMING) { const how = NAMING; setTimeout(() => { if (cur !== id) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: how === "late" ? SONGS[id] : SONGS[id] + " (Remastered)" });
    tell("named", { how }); }, 2000); }
  if (DEAD) { el.pause(); return tell("dead"); }              // (DEAD: a song Tidal never starts)
  el.play().then(() => { tell("playing");
    // (Tidal's page reports plays to Tidal: a stand-in of that, with a query that must never be kept)
    fetch("/api/event-batch?secret=" + "4242424242", { method: "POST", body: '{"private": "never-seen"}' }); },
    (e) => tell("blocked", { e: String(e) }));
}
function next(second) { const ids = Object.keys(SONGS); start(ids[(ids.indexOf(cur) + 1) %% ids.length], second); tell("autoplay"); }
// (hide: Tidal's page not drawing the song when moved to it within the page - a fresh load of it does)
function render(hide) {
  if (OUT) { main.innerHTML = '<button data-test="login-button">Log in</button>'; return; }
  const m = location.pathname.match(/\\/track\\/(\\d+)$/);
  main.innerHTML = m ? `<div data-test="tracklist-row" data-track-id="${m[1]}" ${cur === m[1] && !el.paused ? 'data-test-is-playing="true"' : ""}>
    ${cur === m[1] ? "" : '<button data-test="play-button">Play</button>'} ${SONGS[m[1]] || "?"}</div>` : "<p>Home</p>";
  const b = main.querySelector('[data-test="play-button"]');
  // (SLOW: as real Tidal can be - its pause button half a second late, and a new song seconds late to start)
  if (b && hide) b.remove();
  else if (b) b.onclick = () => { tell("pressed", { id: m[1] }); if (SLOW) setTimeout(() => start(m[1]), SLOW); else start(m[1]); };
}
let HIDE = false;
addEventListener("popstate", () => render(HIDE));
document.getElementById("play").onclick = () => { tell("resume"); el.play(); };
document.getElementById("pause").onclick = () => { tell("pause"); if (SLOW) setTimeout(() => el.pause(), 500); else el.pause(); };
// (the stand-in server says when to stop by itself, as Tidal does when the account starts playing elsewhere)
let OUT = false, SLOW = 0, movedOn = false, DEAD = false, NAMING = "";
setInterval(() => fetch("/page/kick").then((r) => r.json()).then((k) => {
  if (k.kick && !el.paused) { el.pause(); tell("kicked"); }
  SLOW = k.slow; AUTOPLAY = !k.slow; HIDE = k.hide; DEAD = k.dead; NAMING = k.naming;
  // (SIGNIN: the owner part way through Tidal's sign-in, in the shown window: Tidal's sign-in page)
  if (k.signin && !location.pathname.startsWith("/login")) location.href = "/login";
  // (MOVEON: Tidal going on to the album's next song by itself, on its second player, as it did on 8 Dec 2026)
  if (k.moveon && !movedOn) { movedOn = true; next(true); }
  if (!k.moveon) movedOn = false;
  if (k.out !== OUT) { OUT = k.out; render(); }
}), 700);
render();
</script>""" % json.dumps(SONGS)


# (the stand-in for Tidal's sign-in page: something half typed, and back to the player once signed in)
LOGIN = """<!doctype html><title>Stand-in Tidal sign-in</title>
<form><input name="email" value="half typed"><button type="button">Continue</button></form>
<script>
fetch("/page/said", { method: "POST", body: JSON.stringify({ what: "loginpage" }) });
setInterval(() => fetch("/page/kick").then((r) => r.json()).then((k) => { if (!k.signin) location.href = "/"; }), 700);
</script>"""


def tone(seconds):
    import io
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000)
        w.writeframes(b"".join(struct.pack("<h", int(3000 * math.sin(2 * math.pi * 440 * i / 8000))) for i in range(8000 * seconds)))
    return b.getvalue()


SONG_SECONDS = 12
TONE = tone(SONG_SECONDS)
TONE_LONG = tone(40)            # (Brindlewick, 503: long enough for Live Check's beats)
beats, sends = [], []
page_events = []
ev_lock = threading.Condition()
KICK, OUT, SLOW, HIDE, MOVEON, DEAD = (threading.Event() for _ in range(6))
NAMELATE, RENAME = threading.Event(), threading.Event()     # (Tidal's page naming a song late, or renaming it)
LATE = threading.Event()        # (Tidal starting a song 19 s after its button: later than the helper waits)
SIGNIN = threading.Event()      # (the window on Tidal's sign-in page)


DOWN = threading.Event()        # (the stand-in server "restarting": the helper's poll fails)


def helper_window(pid):
    """The helper's window (by its process), or None."""
    import ctypes
    from ctypes import wintypes
    u32 = ctypes.windll.user32
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(h, _):
        p = wintypes.DWORD()
        u32.GetWindowThreadProcessId(h, ctypes.byref(p))
        if p.value == pid and u32.IsWindowVisible(h):
            n = u32.GetWindowTextLengthW(h)
            b = ctypes.create_unicode_buffer(n + 1)
            u32.GetWindowTextW(h, b, n + 1)
            if b.value.startswith("StormAmp: Tidal Player"):
                found.append(h)
        return True
    u32.EnumWindows(each, 0)
    return found[0] if found else None


def on_screen(pid):
    """Whether the helper's window is showing (hidden, it sits far off the screen)."""
    import ctypes
    from ctypes import wintypes
    h = helper_window(pid)
    r = wintypes.RECT()
    return bool(h) and bool(ctypes.windll.user32.GetWindowRect(h, ctypes.byref(r))) and r.left > -30000


def wait_screen(pid, want, timeout=8):
    end = time.time() + timeout
    while time.time() < end:
        if on_screen(pid) == want:
            return want
        time.sleep(0.2)
    return on_screen(pid)


def close_window(pid):
    """The window's close button (which only hides it)."""
    import ctypes
    h = helper_window(pid)
    if h:
        ctypes.windll.user32.PostMessageW(h, 0x0112, 0xF060, 0)    # (WM_SYSCOMMAND SC_CLOSE: the close button)


def make_server(mirror):
    class H(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def send(self, code, body, ctype="application/json"):
            if not isinstance(body, bytes):
                body = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def body(self):
            n = int(self.headers.get("Content-Length") or 0)
            return json.loads(self.rfile.read(n) or b"{}")

        def do_GET(self):
            p, _, qs = self.path.partition("?")
            if p == "/api/tidalmirror/next":
                if DOWN.is_set():
                    return self.send(503, {"error": "Restarting"})
                if not mirror.key_ok(self.headers.get("X-StormAmp-Mirror")):
                    return self.send(403, {"error": "Not allowed"})
                v = qs[2:] if qs.startswith("v=") else ""
                return self.send(200, mirror.next(int(v) if v.isdigit() else None, wait=3))
            if p == "/page/kick":
                return self.send(200, {"kick": KICK.is_set(), "out": OUT.is_set(),
                                       "slow": 19000 if LATE.is_set() else 4000 if SLOW.is_set() else 0,
                                       "hide": HIDE.is_set(), "moveon": MOVEON.is_set(), "dead": DEAD.is_set(),
                                       "signin": SIGNIN.is_set(),
                                       "naming": "late" if NAMELATE.is_set() else "rename" if RENAME.is_set() else ""})
            if p == "/login":
                return self.send(200, LOGIN.encode(), "text/html")
            if p == "/tone.wav":
                body = TONE_LONG if qs == "503" else TONE
                # (byte ranges, as Tidal's streams have, so the page can be moved to a place in the song)
                rg = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range") or "")
                if not rg:
                    return self.send(200, body, "audio/wav")
                a, z = int(rg.group(1)), min(int(rg.group(2) or len(body) - 1), len(body) - 1)
                part = body[a:z + 1]
                self.send_response(206)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Range", f"bytes {a}-{z}/{len(body)}")
                self.send_header("Content-Length", str(len(part)))
                self.end_headers()
                self.wfile.write(part)
                return
            return self.send(200, PAGE.encode(), "text/html")

        def do_POST(self):
            if self.path == "/api/tidalmirror/said":
                if not mirror.key_ok(self.headers.get("X-StormAmp-Mirror")) or self.headers.get("X-PPE") != "1":
                    return self.send(403, {"error": "Not allowed"})
                mirror.helper_says(self.body())
                return self.send(200, {"ok": True})
            if self.path == "/api/tidalmirror/beat":
                if not mirror.key_ok(self.headers.get("X-StormAmp-Mirror")) or self.headers.get("X-PPE") != "1":
                    return self.send(403, {"error": "Not allowed"})
                b = self.body()
                beats.append(b)
                mirror.beat(b)
                return self.send(200, {"ok": True})
            if self.path.startswith("/api/event-batch"):
                sends.append(self.path)
                self.body()
                return self.send(200, {"ok": True})
            if self.path == "/page/said":
                with ev_lock:
                    page_events.append(self.body())
                    ev_lock.notify_all()
                return self.send(200, {"ok": True})
            self.send(404, {})

    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    s.handle_error = lambda *a: None        # (the helper killed at the end, mid-poll)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


def wait_event(what, after, timeout=25, **match):
    """The first page event `what` (with these fields) after index `after`: (index, event) or (None, None)."""
    end = time.time() + timeout
    with ev_lock:
        while True:
            for i in range(after, len(page_events)):
                e = page_events[i]
                if e.get("what") == what and all(e.get(k) == v for k, v in match.items()):
                    return i + 1, e
            left = end - time.time()
            if left <= 0:
                return None, None
            ev_lock.wait(left)


def wait_helper(mirror, state, timeout=25):
    end = time.time() + timeout
    while time.time() < end:
        if mirror.helper.get("state") == state:
            return True
        time.sleep(0.2)
    return False


def wait_said(mirror, state, timeout=25):
    """The helper's word on the song StormAmp is playing now (not one before it) is `state`."""
    end = time.time() + timeout
    while time.time() < end:
        o = mirror.order()
        if o and mirror.helper.get("seq") == o["seq"] and mirror.helper.get("state") == state:
            return True
        time.sleep(0.2)
    return False


def events_since(n):
    with ev_lock:
        return list(page_events[n:])


def mark():
    with ev_lock:
        return len(page_events)


# ---- audit 11 Dec 2026: cases that each failed before their fix
tids_of = {"10": "501", "11": "502", "12": "503"}

def case_late(mirror, proc, tracks):
    """5: Tidal starts the song 19 s after its button, after the helper gave up on it: paused as it starts, so it
    never plays on unwatched (nor Tidal's autoplay after it) while StormAmp is stopped."""
    # (a song the page isn't on already: one it's on is started again at once, with no button to be late)
    with ev_lock:
        on = next((e.get("cur") for e in reversed(page_events) if e.get("cur")), None)
    rk = "11" if on == tids_of["10"] else "10"
    n = mark()
    LATE.set()
    time.sleep(1.5)
    try:
        mirror.report(rk, "playing", 0, "devA", tracks[rk])
        check("late: a song Tidal starts 19 s late: the helper says it didn't start", wait_said(mirror, "error", 45), True)
        mirror.report(rk, "stopped", 16000, "devA", tracks[rk])     # (StormAmp stopped, as the owner did)
        _, e = wait_event("playing", n, timeout=25, cur=tids_of[rk])
        check("late: ...when Tidal starts it after all, it's paused at once: nothing plays", e, None)
        check("late: ...never played to its end", wait_event("ended", n, timeout=0.1)[1], None)
    finally:
        LATE.clear()
        time.sleep(1.5)


def case_naming(mirror, tracks):
    """4i-4j (14 Dec 2026): Tidal's page naming a song late (still the song before's name as it starts) or renaming it
    a moment in ('... (Remastered)'): not Tidal moving on, so it's never paused and called "Finished on Tidal"."""
    n0 = mark()
    mirror.report("12", "playing", 0, "devA", tracks["12"])
    wait_event("playing", n0, timeout=12, cur="503")
    wait_said(mirror, "playing", 20)
    time.sleep(5)                                       # (well into it: the next song's time starts again)
    for name, ev, rk, tid in (("4i: a song named late", NAMELATE, "10", "501"), ("4j: a song renamed", RENAME, "11", "502")):
        n = mark()
        ev.set()
        time.sleep(1.5)                                 # (the page hears of it)
        try:
            mirror.report(rk, "playing", 0, "devA", tracks[rk])
            n2, e = wait_event("playing", n, timeout=12, cur=tid)
            check(name + ": it plays", bool(e), True)
            n3, e = wait_event("named", n2 or n, timeout=8)
            check(name + ": ...(the page names it)", bool(e), True)
            _, e = wait_event("pause", n3 or n, timeout=4)
            check(name + ": ...not paused for it", e, None)
            check(name + ": ...the helper still says it's playing, not Finished",
                  (wait_said(mirror, "playing", 2), mirror.helper.get("msg") or ""), (True, ""))
        finally:
            ev.clear()
            time.sleep(1.5)
    mirror.report("11", "stopped", 3000, "devA", tracks["11"])
    time.sleep(1.5)


def case_gap(mirror, proc, tracks):
    """6: the player out of reach for longer than STALE, then back on the same song: Tidal paused, then resumed where it
    was (never started again from 0), twice in the same song, and no Not Playing on Tidal."""
    keep = tidalmirror.STALE, tidalmirror.START_GRACE, tidalmirror.LIVE_GRACE
    # (shortened to fit the stand-in's 40 s song; Live Check's graces still longer than the helper's 10 s beat)
    tidalmirror.STALE, tidalmirror.START_GRACE, tidalmirror.LIVE_GRACE = 5, 12, 15
    alert0 = mirror.alert()
    t0 = time.time()

    def reports(secs):
        end = time.time() + secs
        while time.time() < end:
            mirror.report("12", "playing", int((time.time() - t0) * 1000), "devA", tracks["12"])
            time.sleep(2)
    try:
        mirror.report("12", "playing", 0, "devA", tracks["12"])
        check("gap: a song plays", wait_said(mirror, "playing"), True)
        seq = mirror.order()["seq"]
        reports(4)
        for i in (1, 2):
            n = mark()
            time.sleep(10)                                  # (the player out of reach: no reports)
            check(f"gap {i}: the player out of reach: Tidal paused", bool(wait_event("pause", n, timeout=0.1)[1]), True)
            n = mark()
            reports(8)
            got = [(e.get("what"), round(e.get("t", -1), 1)) for e in events_since(n)]
            check(f"gap {i}: ...back on the same song: resumed where it was, not from the start",
                  (("resume", -1) in got, any(w == "seeked" and t < 1 for w, t in got)), (True, False))
            check(f"gap {i}: ...the same play, the helper playing it", (mirror.order()["seq"], mirror.helper.get("state")),
                  (seq, "playing"))
        check("gap: ...not asked for from the start again, and no Not Playing on Tidal",
              (mirror.order()["retry"], mirror.alert() == alert0), (0, True))
        n = mark()
        mirror.report("12", "stopped", 30000, "devA", tracks["12"])
        wait_event("pause", n, timeout=6)
    finally:
        tidalmirror.STALE, tidalmirror.START_GRACE, tidalmirror.LIVE_GRACE = keep
        time.sleep(1.5)


def case_signin(mirror, proc, tracks):
    """8: the owner part way through Tidal's sign-in in the window when a song starts: the window is never navigated
    away (the song waits, and the helper says so), and once signed in the song plays."""
    n = mark()
    SIGNIN.set()
    try:
        n, e = wait_event("loginpage", n, timeout=10)
        check("signin: (the window on Tidal's sign-in page, part way through)", bool(e), True)
        mirror.report("10", "playing", 0, "devA", tracks["10"])
        _, e = wait_event("pressed", n, timeout=25)
        check("signin: a song starting meanwhile: the sign-in page is left alone", e, None)
        check("signin: ...not loaded again either", wait_event("loginpage", n, timeout=0.1)[1], None)
        check("signin: ...the helper says the song waits for the sign-in",
              (mirror.helper.get("state"), "sign" in (mirror.helper.get("msg") or "").lower()), ("signin", True))
    finally:
        SIGNIN.clear()                                      # (signed in: Tidal goes back to its player)
    n, e = wait_event("pressed", n, timeout=25, id="501")
    check("signin: ...signed in: the song that waited plays", bool(e), True)
    n, e = wait_event("playing", n or mark(), cur="501")
    check("signin: ...(and it plays)", bool(e), True)
    mirror.report("10", "stopped", 3000, "devA", tracks["10"])
    wait_event("pause", n or mark(), timeout=6)
    time.sleep(1.5)


def webview_kids(pid):
    r = subprocess.run(["powershell", "-NoProfile", "-Command",
                        f"Get-CimInstance Win32_Process -Filter 'ParentProcessId={int(pid)}' | "
                        "Where-Object Name -eq 'msedgewebview2.exe' | ForEach-Object ProcessId"],
                       capture_output=True, text=True, timeout=60)
    return [int(x) for x in r.stdout.split() if x.strip().isdigit()]


def case_crash(mirror, proc, tracks):
    """37: the web view's browser process ends mid-song: the player is made afresh and the song taken up at StormAmp's
    place (not from 0); ended again within a minute, the next is made after a wait, the order kept meanwhile, and the
    song plays again. (StormAmp keeps reporting the song throughout, at the places given.)"""
    def keep(pos, secs, done):
        end = time.time() + secs
        while time.time() < end:
            mirror.report("12", "playing", pos, "devA", tracks["12"])
            if done():
                return True
            time.sleep(2)
        return done()

    def crash():
        kids = webview_kids(proc.pid)
        for k in kids:
            subprocess.run(["taskkill", "/PID", str(k), "/F"], capture_output=True)
        return bool(kids)

    def seeked_after(n, lo):
        return any(e.get("what") == "seeked" and e.get("t", 0) >= lo for e in events_since(n))

    mirror.show_window()        # (shown: WebView2 is slowest to say its browser has gone then)
    mirror.report("12", "playing", 0, "devA", tracks["12"])
    check("crash: a song plays", keep(0, 30, lambda: wait_said(mirror, "playing", 0.1)), True)
    keep(4000, 4, lambda: False)
    check("crash: (the helper's web view browser found and ended)", crash(), True)
    n = mark()
    check("crash: made afresh, and the song taken up at StormAmp's place (10 s), not from 0",
          keep(10000, 75, lambda: seeked_after(n, 8)), True)
    check("crash: ...the helper playing it", wait_said(mirror, "playing", 5), True)
    time.sleep(4)
    check("crash: ...and not started again from 0 after (a retry asked while it was down)",
          any(e.get("what") == "seeked" and e.get("t", 99) < 1 for e in events_since(n)), False)
    check("crash: ended again within a minute: (found and ended)", crash(), True)
    n = mark()
    check("crash: ...made again after a wait, the order kept meanwhile: at StormAmp's place (15 s)",
          keep(15000, 110, lambda: seeked_after(n, 13)), True)
    n = mark()
    mirror.report("12", "stopped", 16000, "devA", tracks["12"])
    wait_event("pause", n, timeout=6)
    time.sleep(1.5)


def case_page_down(exe):
    """7: Tidal's page can't be reached when the player is made (the PC not online yet at sign-in): the page is opened
    again for the next song, which plays once Tidal's page answers."""
    import socket
    sk = socket.socket()
    sk.bind(("127.0.0.1", 0))
    port = sk.getsockname()[1]
    sk.close()
    data, profile = tempfile.mkdtemp(prefix="tm-data-"), tempfile.mkdtemp(prefix="tm-profile-")
    tids = {"10": "501"}
    track = {"title": SONGS["501"], "artist": "Stand-in", "album": "A", "duration": SONG_SECONDS * 1000}
    mirror = tidalmirror.Mirror(data, lambda rk, t, slow: (tids.get(rk), None if rk in tids else "Not found on Tidal"))
    srv = make_server(mirror)
    base = f"http://127.0.0.1:{srv.server_port}"
    proc = subprocess.Popen([exe, "--data", data, "--url", base, "--profile", profile,
                             "--page", f"http://127.0.0.1:{port}/", "--parent", str(os.getpid())])
    ps = None
    try:
        mirror.set_on(True)
        end = time.time() + 60
        while time.time() < end and not mirror.helper.get("seen"):
            time.sleep(0.3)
        time.sleep(12)                                      # (the player made, its page not reached)
        ps = http.server.ThreadingHTTPServer(("127.0.0.1", port), srv.RequestHandlerClass)
        ps.handle_error = lambda *a: None
        threading.Thread(target=ps.serve_forever, daemon=True).start()
        n = mark()
        mirror.report("10", "playing", 0, "devA", track)
        n, e = wait_event("pressed", n, timeout=30, id="501")
        check("pagedown: Tidal's page down when the player was made, up now: the next song's button pressed", bool(e), True)
        n, e = wait_event("playing", n or mark(), cur="501")
        check("pagedown: ...and it plays", bool(e), True)
    finally:
        proc.kill()
        srv.shutdown()
        if ps:
            ps.shutdown()
        time.sleep(1)
        shutil.rmtree(data, ignore_errors=True)
        shutil.rmtree(profile, ignore_errors=True)


class OnlyDone(Exception):
    pass


CASES = {"late": case_late, "gap": case_gap, "signin": case_signin, "crash": case_crash}
ONLY = [a for a in sys.argv[1:] if a in CASES or a == "pagedown"]


def main():
    exe = helper_exe()
    data, profile = tempfile.mkdtemp(prefix="tm-data-"), tempfile.mkdtemp(prefix="tm-profile-")
    tids = {"10": "501", "11": "502", "12": "503"}           # library song -> its Tidal song
    tracks = {rk: {"title": SONGS[t], "artist": "Stand-in", "album": "A", "duration": SONG_SECONDS * 1000} for rk, t in tids.items()}
    mirror = tidalmirror.Mirror(data, lambda rk, t, slow: (tids.get(rk), None if rk in tids else "Not found on Tidal"))
    srv = make_server(mirror)
    base = f"http://127.0.0.1:{srv.server_port}"
    proc = subprocess.Popen([exe, "--data", data, "--url", base, "--profile", profile, "--page", base + "/",
                             "--parent", str(os.getpid())])
    try:
        mirror.set_on(True)
        check("the helper asks the server for orders", wait_helper(mirror, "idle", 60) or bool(mirror.helper.get("seen")), True)
        if ONLY:
            time.sleep(3)
            for name in ONLY:
                if name in CASES:
                    CASES[name](mirror, proc, tracks)
            raise OnlyDone
        # 0. Show Tidal Window shows it; a server restart never does (it did at every restart until 7 Dec 2026)
        check("the window starts hidden", on_screen(proc.pid), False)
        mirror.show_window()
        check("Show Tidal Window shows it", wait_screen(proc.pid, True), True)
        close_window(proc.pid)
        check("its close button hides it", wait_screen(proc.pid, False), False)
        with mirror._cv:                    # (a restart without the poll failing: the count back at 0)
            mirror.show = 0
            mirror._bump()
        check("a server back from a restart doesn't show it", wait_screen(proc.pid, True, 5), False)
        mirror.show_window()
        check("...and the next Show Tidal Window still does", wait_screen(proc.pid, True), True)
        close_window(proc.pid)
        wait_screen(proc.pid, False)
        DOWN.set()                          # (a restart the helper notices: its polls fail for a while)
        time.sleep(7)
        with mirror._cv:
            mirror.show = 0
        DOWN.clear()
        mirror.show_window()                # (the new server's first answer: an ask from before isn't one)
        check("the first answer after a restart doesn't show it", wait_screen(proc.pid, True, 6), False)
        mirror.show_window()
        check("...a new ask after it does", wait_screen(proc.pid, True), True)
        close_window(proc.pid)
        check("(hidden again)", wait_screen(proc.pid, False), False)
        check("(still running)", proc.poll() is None and helper_window(proc.pid) is not None, True)

        n = len(page_events)

        # 1. a song played in StormAmp: the same song plays on the page
        mirror.report("10", "playing", 0, "devA", tracks["10"])
        n, e = wait_event("pressed", n, id="501")
        check("its Tidal song's play button pressed", bool(e), True)
        n, e = wait_event("playing", n or 0, cur="501")
        check("and it plays", bool(e), True)
        check("the helper says it's playing", wait_helper(mirror, "playing"), True)
        check("Settings lists it", [r["title"] for r in mirror.status()["recent"]][:1], ["Copper Lanterns"])

        # 2. paused and played again in StormAmp
        mirror.report("10", "paused", 3000, "devA", tracks["10"])
        n, e = wait_event("pause", n)
        check("pausing in StormAmp pauses it", bool(e), True)
        mirror.report("10", "playing", 3000, "devA", tracks["10"])
        n, e = wait_event("resume", n)
        check("playing again plays it again", bool(e), True)

        # 3. the next song: replaces it
        mirror.report("11", "playing", 0, "devA", tracks["11"])
        n, e = wait_event("pressed", n, id="502")
        check("the next song in StormAmp plays the next on Tidal", bool(e), True)
        n, e = wait_event("playing", n, cur="502")
        check("...and it plays", bool(e), True)

        # 4. it runs to its end: paused there, so the page's autoplay never moves on to a song nobody heard
        n2, e = wait_event("autoplay", n, timeout=SONG_SECONDS + 6)
        check("never goes on to another song by itself", e, None)
        check("the helper says it finished", mirror.helper.get("msg"), "Finished on Tidal")

        # 4b. the next song, with Tidal slow to start it: the song before still playing for a moment isn't taken for
        # it, and the gap isn't "taken" (7 Dec 2026: read as the account playing elsewhere, held for 2 hours)
        SLOW.set()
        time.sleep(1.5)                                         # (the page hears of it)
        mirror.report("10", "playing", 0, "devA", tracks["10"])
        n, e = wait_event("playing", n, timeout=12, cur="501")
        check("4b: a song plays", bool(e), True)
        time.sleep(2)
        mirror.report("11", "playing", 0, "devA", tracks["11"])
        n, e = wait_event("playing", n, timeout=12, cur="502")
        check("...the next song, Tidal starting it late: it plays", bool(e), True)
        time.sleep(4)
        check("...the helper follows the new song", (mirror.helper.get("state"), mirror.helper.get("msg") or ""), ("playing", ""))
        check("...and Tidal isn't called taken", mirror.held, None)
        SLOW.clear()

        # 4c. Tidal's page not drawing the song (no play button): loaded afresh and tried once more (7 Dec 2026:
        # songs on Tidal failed with "no play button", and played when tried again)
        HIDE.set()
        time.sleep(1.5)
        mirror.report("10", "playing", 0, "devA", tracks["10"])
        time.sleep(2)
        mirror.show_window()                    # (while it's still looking for the button: shown at once)
        check("4c: Show Tidal Window while a song's starting shows it at once", wait_screen(proc.pid, True, 5), True)
        close_window(proc.pid)
        wait_screen(proc.pid, False)
        n, e = wait_event("pressed", n, timeout=45, id="501")
        check("4c: no play button: the song's page loaded afresh, and its button pressed", bool(e), True)
        n, e = wait_event("playing", n, cur="501")
        check("...and it plays", bool(e), True)
        check("...the helper says it's playing", wait_helper(mirror, "playing"), True)
        HIDE.clear()
        mirror.report("10", "stopped", 4000, "devA", tracks["10"])
        n, e = wait_event("pause", n)
        time.sleep(1.5)

        # 4d. the same song played again (Tidal's page on it already, no play button in its row): played from the
        # start (7 Dec 2026: every song played twice in a row failed "no play button")
        mirror.report("10", "playing", 0, "devA", tracks["10"])
        n, e = wait_event("resume", n, timeout=20)
        check("4d: the same song again: played from the start on Tidal", bool(e), True)
        check("...the helper says it's playing", wait_helper(mirror, "playing"), True)
        check("...no error", mirror.helper.get("state"), "playing")
        mirror.report("10", "stopped", 4000, "devA", tracks["10"])
        n, e = wait_event("pause", n)
        time.sleep(1.5)

        # 4e. Tidal going on to the album's next song by itself, on its second player (the song before left paused
        # on the first), and StormAmp playing that song next: started from the start on the player Tidal is using.
        # 8 Dec 2026: DIE 4 U, next on the album after the song before, failed "didn't start" twice
        mirror.report("12", "playing", 0, "devA", tracks["12"])
        n, e = wait_event("playing", n, cur="503")
        check("4e: a song plays", bool(e), True)
        wait_helper(mirror, "playing")
        time.sleep(2)
        MOVEON.set()
        n, e = wait_event("autoplay", n, timeout=6)
        check("...(the stand-in goes on to the next song by itself)", bool(e), True)
        time.sleep(2)                                       # (paused by the helper: not StormAmp's song yet)
        mirror.report("10", "playing", 0, "devA", tracks["10"])
        seq = mirror.order()["seq"]
        n2, e = wait_event("seeked", n, timeout=12)
        n = n2 or n
        check("4e: StormAmp plays that song next: played from the start on Tidal", bool(e) and e.get("t", 99) < 1, True)
        end = time.time() + 30                              # (its word on this song, not the one before)
        while time.time() < end and not (mirror.helper.get("seq") == seq and mirror.helper.get("state") in ("playing", "error")):
            time.sleep(0.2)
        check("...the helper says it's playing", (mirror.helper.get("state"), mirror.helper.get("msg") or ""), ("playing", ""))
        MOVEON.clear()
        mirror.report("10", "stopped", 4000, "devA", tracks["10"])
        n = wait_event("pause", n, timeout=6)[0] or n
        time.sleep(1.5)

        # 4f. a song that doesn't start: the helper says what Tidal's page was doing, for the server's log
        DEAD.set()
        time.sleep(1.5)
        mirror.report("11", "playing", 0, "devA", tracks["11"])
        check("4f: a song Tidal never starts: an error", wait_helper(mirror, "error", 35), True)
        msg = mirror.helper.get("msg") or ""
        check("...saying what Tidal's page was doing", (msg.startswith("The song didn't start on Tidal ("),
              "Umberlight" in msg, "stopped" in msg), (True, True, True))
        print("      (it said: " + msg + ")")
        DEAD.clear()
        mirror.report("11", "stopped", 0, "devA", tracks["11"])
        time.sleep(1.5)
        # 4g-4h (audit 11 Dec 2026)
        case_late(mirror, proc, tracks)
        case_naming(mirror, tracks)
        with ev_lock:
            n = len(page_events)                            # (4f's own presses behind it)

        # 5. a song with no Tidal match: nothing pressed
        mirror.report("99", "playing", 0, "devA", {"title": "Not There", "artist": "X", "album": "", "duration": 1000})
        n2, e = wait_event("pressed", n, timeout=5)
        check("a song not on Tidal plays nothing", e, None)

        # 6. stopped in StormAmp mid-song
        mirror.report("12", "playing", 0, "devA", tracks["12"])
        n, e = wait_event("playing", n, cur="503")
        check("another song plays", bool(e), True)
        mirror.report("12", "stopped", 2000, "devA", tracks["12"])
        n, e = wait_event("pause", n)
        check("stopping in StormAmp stops it", bool(e), True)
        case_gap(mirror, proc, tracks)                      # (audit 11 Dec 2026)
        n = mark()

        # 7. Tidal stopping it by itself (the account playing elsewhere): said, and left stopped
        mirror.show_window()                                    # (Show Tidal Window: breaks nothing)
        mirror.report("10", "playing", 0, "devA", tracks["10"])
        n, e = wait_event("pressed", n, id="501")
        n, e = wait_event("playing", n, cur="501")
        check("played again", bool(e), True)
        check("(the helper sees it playing)", wait_helper(mirror, "playing"), True)
        KICK.set()
        n, e = wait_event("kicked", n)
        check("(the stand-in stops it, as Tidal does)", bool(e), True)
        # (its "taken" is followed at once by "idle", as the hold leaves it nothing to play: the hold is the proof.
        # The helper waits about 8 s stopped before calling it taken)
        end = time.time() + 20
        while mirror.held is None and time.time() < end:
            time.sleep(0.2)
        check("the helper says Tidal was taken by another device, and the server holds off", mirror.held is not None, True)
        KICK.clear()
        mirror.report("10", "playing", 12000 // 2, "devA", tracks["10"])     # (StormAmp still playing it)
        n2, e = wait_event("resume", n, timeout=6)
        check("it doesn't take Tidal back", e, None)
        mirror.report("11", "playing", 0, "devA", tracks["11"])
        n2, e = wait_event("playing", n, timeout=6, cur="502")
        check("...nor play the next song there while held", e, None)
        mirror.resume()
        n, e = wait_event("playing", n, cur="502")
        check("Resume: it plays along again, from the song playing now", bool(e), True)

        # 7b. Live Check: beats every 10 s with Tidal's own clock, the page's sends (where only), and a retry
        mirror.report("12", "playing", 0, "devA", tracks["12"])
        n, e = wait_event("playing", n, cur="503")
        check("Live Check: a longer song plays", bool(e), True)
        seq = mirror.order()["seq"]
        end, got = time.time() + 25, None
        while time.time() < end and not got:
            got = next((b for b in beats if b.get("seq") == seq and (b.get("page") or {}).get("playing")
                        and (b["page"].get("t") or 0) > 0.5), None)
            time.sleep(0.3)
        check("...the helper beats with Tidal's page: playing, its clock, the song in its address",
              got and (got["page"]["playing"], got["page"]["track"]), (True, "503"))
        check("...time on Tidal counted", (mirror.plays[0].get("tidal") or 0) > 0, True)
        end = time.time() + 15
        while time.time() < end and not mirror.status()["reports"]["addrs"]:
            time.sleep(0.3)
        st = mirror.status()
        check("...the page's play report seen: where and status only",
              [(a["addr"], a["status"], a["report"]) for a in st["reports"]["addrs"] if "event-batch" in a["addr"]][:1],
              [("POST 127.0.0.1/api/event-batch", 200, True)])
        check("...never its query or what was in it", any(x in json.dumps(st) for x in ("4242424242", "never-seen", "secret")), False)
        check("...the play marked Reported to Tidal", bool(mirror.plays[0].get("reported")), True)
        check("(the stand-in really got it)", bool(sends), True)
        with mirror._cv:                    # (as Live Check does when Tidal isn't playing along)
            mirror.target["retry"] = mirror.target.get("retry", 0) + 1
            mirror._bump()
        n, e = wait_event("seeked", n)
        check("...a retry from the server: the helper plays the song again from the start",
              bool(e) and e.get("t", 99) < 1, True)
        mirror.report("12", "stopped", 5000, "devA", tracks["12"])
        n, e = wait_event("pause", n)

        # 7c-7d (audit 11 Dec 2026): signing in in the window; the web view's browser ending
        case_signin(mirror, proc, tracks)
        case_crash(mirror, proc, tracks)
        n = mark()

        # 8. signed out of Tidal: said, so the owner knows to sign in again
        OUT.set()
        time.sleep(1.5)
        mirror.report("12", "playing", 0, "devA", tracks["12"])
        check("signed out, it asks for a sign-in", wait_helper(mirror, "signin"), True)
        OUT.clear()

        # 9. turned off: the player closes
        mirror.set_on(False)
        check("turned off, it says idle", wait_helper(mirror, "idle"), True)

        # 10. the server restarted (a new start id): it quits, with the code that has the tray app start a fresh one
        check("still running with the same server", proc.poll(), None)
        with mirror._cv:
            mirror.boot = "a-new-server-start"
            mirror._bump()
        try:
            code = proc.wait(timeout=20)
        except subprocess.TimeoutExpired:
            code = None
        check("a restarted server: it quits for a fresh one (exit code 3)", code, 3)
    except OnlyDone:
        pass
    finally:
        proc.kill()
        srv.shutdown()
        time.sleep(1)
        shutil.rmtree(data, ignore_errors=True)
        shutil.rmtree(profile, ignore_errors=True)
    if not ONLY or "pagedown" in ONLY:
        case_page_down(exe)
    if fails:
        print(f"\nFAIL  {len(fails)}: {', '.join(fails)}")
        sys.exit(1)
    print("\nPASS  the helper follows StormAmp's plays on the stand-in Tidal page")


if __name__ == "__main__":
    main()
