r"""Music videos converted by Plex as they go (HLS), for a device that can't play the file as it is
(app.py _api_video_hls, hls_rewrite; plex.py video_hls). A stand-in Plex answers as its video
transcoder does; no real Plex, no token of anyone's. Run from the folder holding the patched app.py:
    python -I check_mvhls.py C:\\path\\to\\StormAmp

What it checks: the playlists come back with this server's addresses and never Plex's token;
segments come through; Plex is asked to convert that video only; whoever started a session is
the only one who reaches its parts, and only for that video; a made-up session or a path outside
the transcoder is refused; stop ends it at Plex.
"""
import http.server
import io
import os
import sys
import threading
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else ".."]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app      # noqa: E402
import plex     # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


TOKEN = "SECRET-PLEX-TOKEN"
SID = "0123456789abcdef01234567"
TR = "/video/:/transcode/universal/"
seen = []


class FakePlex(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        seen.append((u.path, q, self.headers.get("X-Plex-Token")))
        if u.path == "/identity":
            return self._out(200, b'{"MediaContainer": {"machineIdentifier": "M1"}}', "application/json")
        if u.path == TR + "start.m3u8":
            s = q["session"][0]
            return self._out(200, ("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=8000000,RESOLUTION=1920x1080\n"
                                   f"session/{s}/base/index.m3u8\n").encode(), "application/vnd.apple.mpegurl")
        if u.path.endswith("/base/index.m3u8"):
            s = u.path.split("/")[6]
            # (as Plex might: one relative, absolute ones with its token, and one not of the transcoder's)
            text = ("#EXTM3U\n#EXT-X-TARGETDURATION:2\n"
                    f'#EXT-X-MAP:URI="http://127.0.0.1:32400{TR}session/{s}/base/header?X-Plex-Token={TOKEN}"\n'
                    "#EXTINF:2.0,\n00000.ts\n"
                    f"#EXTINF:2.0,\n{TR}session/{s}/base/00001.ts?X-Plex-Token={TOKEN}&x=1\n"
                    f"#EXTINF:2.0,\n/library/metadata/5/file?X-Plex-Token={TOKEN}\n#EXT-X-ENDLIST\n")
            return self._out(200, text.encode(), "application/vnd.apple.mpegurl")
        if u.path.endswith(".ts"):
            return self._out(200, b"TS-DATA" * 10, "video/mp2t")
        if u.path == TR + "stop":
            return self._out(200, b"", "text/plain")
        return self._out(404, b"", "text/plain")

    def _out(self, code, body, ctype):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), FakePlex)
threading.Thread(target=srv.serve_forever, daemon=True).start()
PX = plex.Plex(f"http://127.0.0.1:{srv.server_address[1]}", TOKEN)

VIDEOS = {"50": {"videos": [{"ratingKey": "700", "title": "Unholy"}, {"ratingKey": "701", "title": "Other"}], "tracks": {}}}
app.artist_videos = lambda px, a: VIDEOS.get(str(a), {"videos": [], "tracks": {}})
app.in_music = lambda k: True


class Call:
    def __init__(self, uid, path):
        u = urllib.parse.urlparse(path)
        h = app.Handler.__new__(app.Handler)
        h.uid, h.px, h.command = uid, PX, "GET"
        h.out, h.status, h.hdrs, h.wfile = None, None, {}, io.BytesIO()
        h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data, a[0] if a else None))
        h.send_response = lambda code, *a: setattr(h, "status", code)
        h.send_header = lambda k, v: h.hdrs.__setitem__(k, v)
        h.end_headers = lambda: None
        self.h, self.p, self.q = h, u.path, urllib.parse.parse_qs(u.query)

    def run(self):
        for method, test, name, *_ in app.API_ROUTES:
            if hasattr(test, "fullmatch") and (mt := test.fullmatch(self.p)):
                try:
                    getattr(self.h, name)(self.p, self.q, mt)
                except app.ApiError as e:
                    return (e.status, str(e), None)
                if self.h.out:
                    st, data, ctype = self.h.out
                    return (st, data.decode() if isinstance(data, bytes) else data, ctype)
                return (self.h.status, self.h.wfile.getvalue(), self.h.hdrs.get("Content-Type"))
        return (404, "no route", None)


A, B = "plex:1", "plex:2"
base = "/api/video/50/700/hls/"

# ---------------------------------------------------------------- starting one
st, body, ctype = Call(A, base + f"start.m3u8?s={SID}").run()
check("the first playlist comes", st == 200 and ctype == "application/vnd.apple.mpegurl", (st, ctype))
check("its next address is under this video's folder here", f"session/{SID}/base/index.m3u8" in body, body)
start = next(q for p, q, t in seen if p.endswith("start.m3u8"))
check("Plex is asked for that video", start["path"] == ["/library/metadata/700"], start.get("path"))
check("converted, not passed on as it is", start["directStream"] == ["0"] and start["protocol"] == ["hls"], start)
check("with the page's session", start["session"] == [SID] and start["X-Plex-Session-Identifier"] == [SID])

# ---------------------------------------------------------------- its playlist and segments
st, body, ctype = Call(A, base + f"session/{SID}/base/index.m3u8").run()
check("the session's playlist comes", st == 200, st)
check("Plex's token is in none of it", TOKEN not in body, body)
check("a relative segment stays as it is", "\n00000.ts\n" in body, body)
check("an absolute one of the transcoder's is put under this video's folder",
      f"{base}session/{SID}/base/00001.ts?x=1" in body, body)
check("the map's address too", f'URI="{base}session/{SID}/base/header"' in body, body)
check("anything else of Plex's is left out", "/library/metadata/5/file" not in body, body)
st, data, ctype = Call(A, base + f"session/{SID}/base/00000.ts").run()
check("a segment comes through", st == 200 and data == b"TS-DATA" * 10 and ctype == "video/mp2t", (st, ctype))
check("Plex got its token from the server, every time", all(t == TOKEN for p, q, t in seen if p != "/identity"))

# ---------------------------------------------------------------- only theirs
check("someone else can't reach their session", Call(B, base + f"session/{SID}/base/00000.ts").run()[0] == 404)
check("nor take it over by starting it again", Call(B, base + f"start.m3u8?s={SID}").run()[0] == 404)
check("nor reach it through another video", Call(A, f"/api/video/50/701/hls/session/{SID}/base/00000.ts").run()[0] == 404)
check("a made-up session is refused", Call(A, base + "session/ffffffffffffffffffffffff/base/00000.ts").run()[0] == 404)
check("a session id that isn't one is refused", Call(A, base + "start.m3u8?s=nope").run()[0] == 400)
check("no way out of the transcoder's folder", Call(A, base + f"session/{SID}/../../library/x.ts").run()[0] in (404, 502))
check("a video the artist hasn't got is refused", Call(A, f"/api/video/50/999/hls/start.m3u8?s={SID}").run()[0] == 404)
n = len(seen)
try:
    PX.video_hls("../library/metadata/1", SID)
    check("plex.py takes only the transcoder's paths", False)
except plex.PlexError:
    check("plex.py takes only the transcoder's paths", len(seen) == n)

# ---------------------------------------------------------------- stopping
st, d, _ = Call(A, base + f"stop?s={SID}").run()
check("stop answers", st == 200, st)
check("and Plex is told", any(p.endswith("/stop") and q.get("session") == [SID] for p, q, t in seen))
check("and the session is gone", Call(A, base + f"session/{SID}/base/00000.ts").run()[0] == 404)

# ---------------------------------------------------------------- the rewrite on its own
out = app.hls_rewrite("#EXTM3U\nhttps://plex.example.com:32400/video/:/transcode/universal/session/a/b.ts?X-Plex-Token=t\n", "/x/")
check("a full Plex address becomes this server's", out == "#EXTM3U\n/x/session/a/b.ts\n", out)

# ---------------------------------------------------------------- a TV's media player (2026-11-25): no sign-in, the stream key
KEY = "a.b+c/d=.e"
out = app.hls_rewrite("#EXTM3U\n#EXT-X-MAP:URI=\"session/a/header\"\n#EXTINF:2,\n00000.ts\n"
                      f"#EXTINF:2,\n{TR}session/a/00001.ts?X-Plex-Token={TOKEN}&x=1&k=old\n", "/x/", KEY)
q = "k=" + urllib.parse.quote(KEY, safe="")
check("with the key: on a relative address", f"\n00000.ts?{q}\n" in out, out)
check("...on an absolute one, after its own query (and never one Plex or anyone put there)", f"/x/session/a/00001.ts?x=1&{q}\n" in out and "k=old" not in out, out)
check("...on the map's address", f'URI="session/a/header?{q}"' in out, out)
check("...and Plex's token still in none of it", TOKEN not in out, out)
check("without the key, no k= anywhere", "k=" not in app.hls_rewrite("#EXTM3U\n00000.ts\n", "/x/"))

SID2 = "fedcba9876543210fedcba98"
c = Call(A, base + f"start.m3u8?s={SID2}&k=" + urllib.parse.quote(KEY, safe=""))
c.h._by_key = KEY
st, body, ctype = c.run()
check("a playlist fetched by the stream key hands the key on", st == 200 and f"session/{SID2}/base/index.m3u8?{q}" in body, body)
c = Call(A, base + f"session/{SID2}/base/index.m3u8")
c.h._by_key = KEY
st, body, ctype = c.run()
check("...in the session's playlist too", st == 200 and f"\n00000.ts?{q}\n" in body and TOKEN not in body, body)
st, body, ctype = Call(A, base + f"session/{SID2}/base/index.m3u8").run()
check("one fetched signed in (a browser) has no key put in it", st == 200 and "k=" not in body, body)
Call(A, base + f"stop?s={SID2}").run()

srv.shutdown()
print("mvhls ok" if not fails else f"FAILED: {fails}")
sys.exit(1 if fails else 0)
