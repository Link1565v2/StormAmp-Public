"""Offline: staying signed in to YouTube Music without a browser (ytmusic.py). The cookies
Google hands back are merged into the session; a session nothing rotates for is treated as
lapsed. A stand-in web server plays YouTube Music: no Google, no real sign-in."""
import http.server
import json
import os
import sys
import threading

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
import ytmusic  # noqa: E402
from tidal import TidalError  # noqa: E402

bad = []


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


# ---------------------------------------------------------------- reading and merging
is_("a cookie header read", ytmusic.cookies_of("SID=a; HSID=b"), {"SID": "a", "HSID": "b"})
is_("spaces and empties are fine", ytmusic.cookies_of(" SID=a ;; HSID=b ; =x ;"), {"SID": "a", "HSID": "b"})
is_("a value with = in it", ytmusic.cookies_of("PREF=f6=40000000&tz=UTC")["PREF"], "f6=40000000&tz=UTC")
is_("nothing at all", ytmusic.cookies_of(""), {})

old = "SID=1; HSID=2; SIDCC=old; __Secure-1PSIDCC=old1; __Secure-3PSIDCC=old3"
new = ytmusic.merge_cookies(old, {"SIDCC": "new", "__Secure-1PSIDCC": "new1", "__Secure-3PSIDCC": "new3"})
is_("the rotated ones are replaced", ytmusic.cookies_of(new)["SIDCC"], "new")
is_("and the rest left alone", [ytmusic.cookies_of(new)[k] for k in ("SID", "HSID")], ["1", "2"])
is_("the order is kept", list(ytmusic.cookies_of(new))[:2], ["SID", "HSID"])
is_("a new name is added at the end", list(ytmusic.cookies_of(ytmusic.merge_cookies(old, {"NEW": "x"})))[-1], "NEW")
is_("empty values are ignored", ytmusic.cookies_of(ytmusic.merge_cookies(old, {"SID": ""}))["SID"], "1")
is_("nothing to merge", ytmusic.merge_cookies(old, {}), old)

# ---------------------------------------------------------------- only the sign-in is kept
whole = ("VISITOR_INFO1_LIVE=v; SID=1; HSID=2; SAPISID=3; __Secure-3PAPISID=4; __Secure-1PSIDTS=5; "
         "PREF=f6=40000000&tz=UTC; SIDCC=c; wide=1; ST-xuwub9=session_logininfo%3DAFm; __Secure-YNID=y")
kept = ytmusic.cookies_of(ytmusic.only_needed(whole))
is_("the sign-in itself is kept", [kept.get(k) for k in ("SID", "SAPISID", "__Secure-3PAPISID")], ["1", "3", "4"])
is_("what keeps it alive too", [kept.get(k) for k in ("SIDCC", "__Secure-1PSIDTS")], ["c", "5"])
is_("their settings are not", "PREF" in kept, False)
is_("nor whatever else the browser had", [k for k in ("wide", "ST-xuwub9", "__Secure-YNID") if k in kept], [])
is_("the order they came in", list(kept)[:3], ["VISITOR_INFO1_LIVE", "SID", "HSID"])
is_("a newer Google sign-in cookie is kept too", ytmusic.only_needed("SID=1; __Secure-3PSIDRTS=r; __Secure-3PX=x"),
    "SID=1; __Secure-3PSIDRTS=r")

# ---------------------------------------------------------------- which account it's for
is_("the first account: the string as it was", ytmusic.for_account("SID=1", "0"), "SID=1")
is_("another, and a channel", ytmusic.split_account(ytmusic.for_account("SID=1", "1", "12345678")),
    ("SID=1", {"x-goog-authuser": "1", "x-goog-pageid": "12345678"}))
is_("one kept from before: the first", ytmusic.split_account("SID=1; HSID=2"), ("SID=1; HSID=2", {"x-goog-authuser": "0"}))
is_("a pasted mark can't get in", ytmusic.only_needed("SID=1; @pageid=99999999"), "SID=1")

# ---------------------------------------------------------------- the fetch itself
class Fake(http.server.BaseHTTPRequestHandler):
    """Plays music.youtube.com: rotates the cookies for a signed-in session, and for a lapsed
    one serves the same page while rotating nothing (which is what Google does)."""
    mode = "signed in"

    def do_GET(self):
        if Fake.mode == "away":
            self.send_response(503)
            self.end_headers()
            return
        self.send_response(200)
        if Fake.mode == "signed in":
            for name, value in (("SIDCC", "fresh"), ("__Secure-1PSIDCC", "fresh1"), ("__Secure-3PSIDCC", "fresh3")):
                self.send_header("Set-Cookie", f"{name}={value}; Path=/; Secure")
        if Fake.mode == "lapsed":
            self.send_header("Set-Cookie", "VISITOR_INFO1_LIVE=anon; Path=/")   # (nothing of the sign-in)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(b"<html>YouTube Music</html>")

    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Fake)
threading.Thread(target=srv.serve_forever, daemon=True).start()
ytmusic.ORIGIN = f"http://127.0.0.1:{srv.server_address[1]}"

Fake.mode = "signed in"
got = ytmusic.renew_fetch(old, timeout=10)
is_("renewed from the page", ytmusic.cookies_of(got)["SIDCC"], "fresh")
is_("all three", [ytmusic.cookies_of(got)[k] for k in ytmusic.ROTATE], ["fresh", "fresh1", "fresh3"])
is_("the sign-in itself is untouched", ytmusic.cookies_of(got)["SID"], "1")

Fake.mode = "lapsed"
is_("nothing rotated: taken as lapsed", ytmusic.renew_fetch(old, timeout=10), None)

Fake.mode = "away"
try:
    ytmusic.renew_fetch(old, timeout=10)
    bad.append("YouTube Music answering 503: should have raised")
except TidalError as e:
    is_("YouTube Music being down says so", "503" in str(e), True)

srv.shutdown()
print("ytmrenew ok" if not bad else "FAILED:\n" + "\n".join(bad))
sys.exit(1 if bad else 0)
