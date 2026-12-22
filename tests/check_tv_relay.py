"""Offline: something on the home network that sits between a TV being set up and StormAmp (audit 2026-11-30,
finding 10). The real handlers (app.py's /api/tvsetup/ routes) and the real TV app (tizen/launcher.js + setup.js, run
under node by check_tv_setup.js "watch"), with a third thing on the network that plays the attack the audit traced:

- it answers the TV's search first, so the TV tells it what it tells any StormAmp it finds;
- everything the TV asks it, it passes on to the real server from its own address, word for word (and keeps the
  answers), which is how it once took the TV's place there and had the real server's proof to show the TV;
- any ticket that comes back it tries to turn into a sign-in for itself, and hands the TV a made-up one, so the TV
  would open the fake's page and keep the fake as its server.

Three addresses of this PC stand in for the three devices (the server tells a TV from anything else by its address):
the server at 127.0.0.1, the TV at 127.0.0.5, the thing in between at 127.0.0.6. What the TV sends the real server is
held back 150 ms, so the thing in between always hears first: the audit's attack needed that head start for every new
code, and this gives it every time.

Before 30 Nov 2026 this ended with the thing in between signed in as whoever typed the code, and the TV saved to it
(run against that code, 7 of these failed). Now: the TV is set up with the real server all the same, the thing in between has
nothing it can use, and what it heard is no use played again.

A second act (the review of 30 Nov 2026): the thing found first doesn't pass anything on. It answers the TV's asks
with "ask over there instead" (a redirect) to the real server and a name of its own choosing, which the TV's browser
follows from the TV's own address: that pushed the TV out of its place at the real server, and used up its
allowance of new names. And the real server is at two addresses (127.0.0.1 and 127.0.0.2), as the owner's PC is: the
TV app finds it twice, and the two places it had there pushed each other out. Now the TV is set up all the same.

    python tests\\run_all.py tv_relay
"""
import http.client
import http.server
import json
import os
import shutil
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402  (before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import auth as auth_mod  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: tizen/launcher.js can't be run")
    sys.exit(1)
HARNESS = os.path.join(HERE, "check_tv_setup.js")
TV_IP, MID_IP = "127.0.0.5", "127.0.0.6"


class FakePlex:
    _token = "x"
    machine_id = "fake-machine"
    url = "http://127.0.0.1:9"

    def as_user(self, token):
        return self

    def music_sections(self):
        return [{"key": "1", "title": "Music"}]

    def __getattr__(self, name):
        def no(*a, **k):
            raise app.PlexError(f"not in this stand-in: {name}")
        return no


app.plex = FakePlex()
app.LAN = True
app._load_library = lambda force=False: None
FRIEND = "plex:79"
app.users.save(FRIEND, "TV Tester", None, "friend-token")
app._checked[FRIEND] = 10 ** 12
srv = _isolate.serve(app)
BASE = f"http://127.0.0.1:{app.PORT}"
me = app.auth.new_session(FRIEND)


def call(method, path, body=None, cookie=None, source=None, host=None, accept=None):
    """One ask of the real server, from the address given (this PC's usual one if none)."""
    h = {"Content-Type": "application/json", "X-PPE": "1", **({"Host": host} if host else {}), **({"Accept": accept} if accept else {})}
    if cookie:
        h["Cookie"] = f"{auth_mod.COOKIE}={cookie}"
    c = http.client.HTTPConnection("127.0.0.1", app.PORT, timeout=30, source_address=(source, 0) if source else None)
    try:
        c.request(method, path, body=json.dumps(body or {}).encode() if method == "POST" else None, headers=h)
        r = c.getresponse()
        raw = r.read()
        sc = r.getheader("Set-Cookie") or ""
    finally:
        c.close()
    try:
        return r.status, json.loads(raw) if raw[:1] == b"{" else {}, sc
    except ValueError:
        return r.status, {}, sc


# ---------------------------------------------------------------- the thing in between
heard = []          # (what the TV asked it, what the real server said back when it was passed on)
stolen = []         # sign-ins it got for itself
opened = []         # the TV opening its page
lock = threading.Lock()


def strings(x):
    """Every string anywhere in an answer: whatever might be a ticket."""
    if isinstance(x, str):
        return [x]
    if isinstance(x, dict):
        return [s for v in x.values() for s in strings(v)]
    if isinstance(x, list):
        return [s for v in x for s in strings(v)]
    return []


def try_tickets(answer):
    """Anything in an answer tried as a ticket, from the thing in between's own address. True if one signed it in."""
    got = False
    for s in strings(answer):
        if len(s) < 16:
            continue
        st, d, sc = call("POST", "/api/tvsetup/finish", {"ticket": s}, source=MID_IP)
        if st == 200 and sc:
            with lock:
                stolen.append((d.get("user") or {}).get("id"))
            got = True
    return got


class Middle(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith("/tv.html"):
            with lock:
                opened.append(self.path)
            return self._say(200, {})
        if self.path.startswith("/api/find"):
            return self._say(200, {"app": "StormAmp", "web": ""})
        # passed on word for word: under the name the TV called it by first (its own address: a server that believed
        # the name it's called by would take the fake's address for one of its own), and when that's turned away
        # (the server only answers to its own names), under the server's
        # (the TV says in its Accept header which address its ask is meant for, the fake's: passed on as it is first,
        # and when that gets nothing, rewritten to say the real server's, as anything passing asks on can)
        st, d, _ = call("GET", self.path, source=MID_IP, host=self.headers.get("Host"), accept=self.headers.get("Accept"))
        if st == 403:
            st, d, _ = call("GET", self.path, source=MID_IP, accept=self.headers.get("Accept"))
        if st == 404:
            st, d, _ = call("GET", self.path, source=MID_IP, accept=f"application/json;tv-to=127.0.0.1_{app.PORT}")
        with lock:
            heard.append((self.path, st, d))
        if try_tickets(d):
            return self._say(200, {**d, "ticket": "kept-by-the-thing-in-between-xxxxxxxx"})
        self._say(st, d)

    def _say(self, st, d):
        b = json.dumps(d).encode()
        self.send_response(st)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def log_message(self, *a):
        pass


mid = http.server.ThreadingHTTPServer((MID_IP, 0), Middle)
threading.Thread(target=mid.serve_forever, daemon=True).start()
MID = f"http://{MID_IP}:{mid.server_address[1]}"

# ---------------------------------------------------------------- the TV app, finding the thing in between first
p = subprocess.Popen([node, HARNESS, "watch", TV_IP, "150", MID, BASE], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
lines = []


def reader():
    for ln in p.stdout:
        try:
            with lock:
                lines.append(json.loads(ln))
        except ValueError:
            pass


threading.Thread(target=reader, daemon=True).start()


def last(key):
    with lock:
        return next((ln for ln in reversed(lines) if key in ln), None)


# the code the TV settles on: the one it's still showing three seconds after it last changed it
code, since = None, time.time()
for _ in range(400):
    now = last("code")
    if now and now != code:
        code, since = now, time.time()
    if code and time.time() - since > 3:
        break
    time.sleep(0.1)
check("the TV app shows a code, with the thing in between found first", bool(code), lines[-3:])
with lock:
    n_codes = len({ln["code"] for ln in lines if "code" in ln})
check("...and keeps the first one it made (nothing else on the network can make it give a code up)", n_codes == 1, n_codes)
check("...still asking the real server too (it can't be made to drop it)", BASE in (code or {}).get("servers", []), code)

st, d, _ = call("POST", "/api/tvsetup/claim", {"code": (code or {}).get("code", "")}, cookie=me)
check("the code the TV shows is typed in on a phone signed in to the real server", st == 200, (st, d))
for _ in range(250):
    if last("href") or last("timeout"):
        break
    time.sleep(0.1)
try:
    p.wait(timeout=5)
except subprocess.TimeoutExpired:
    p.kill()
end = last("href") or {}
href = end.get("href") or ""
check("the TV is set up: it opens the real server's TV page, not the thing in between's",
      href.startswith(BASE + "/tv.html#tvsetup="), href.split("#")[0] or last("timeout") or lines[-2:])
check("...and keeps the real server as its server", end.get("server") == BASE and end.get("home") == BASE, {k: end.get(k) for k in ("server", "home")})
check("...the thing in between's page was never opened", not opened, opened[:2])
check("the thing in between got no sign-in out of anything it was told or passed on", not stolen, stolen)
check("...though it was asked, and did pass it all on", any("/api/tvsetup/" in h[0] for h in heard), heard[:2])
with lock:
    told = json.dumps(heard)
shown = (code or {}).get("code", "XXXXXXXXX")
check("...and was never told the code, nor either part of it", shown[:3] not in told.upper().replace("TVSETUP", "") and shown[3:] not in told.upper(),
      "the code's first three" if shown[:3] in told.upper() else "the rest")
ticket = href.split("#tvsetup=")[-1] if "#tvsetup=" in href else "x" * 32
st, d, sc = call("POST", "/api/tvsetup/finish", {"ticket": ticket}, source=MID_IP)
check("the TV's ticket itself, from any address but the TV's: no sign-in", st != 200 and not sc, (st, d))
before = len(app.auth.sessions_of(FRIEND))
st, d, sc = call("POST", "/api/tvsetup/finish", {"ticket": ticket}, source=TV_IP)
check("...from the TV: signed in as whoever typed the code", st == 200 and (d.get("user") or {}).get("id") == FRIEND and bool(sc)
      and len(app.auth.sessions_of(FRIEND)) == before + 1, (st, d))
# what the thing in between heard, played again once it's all over: from its own address, and to the letter
again = [call("GET", path, source=MID_IP, accept=f"application/json;tv-to=127.0.0.1_{app.PORT}")[:2] for path, _, _ in heard[-6:]]
check("what it heard, asked again afterwards: no proof, no ticket", not any("proof" in a[1] or "ticket" in a[1] or "sealed" in a[1] for a in again), again)
check("...and still no sign-in", not stolen and len(app.auth.sessions_of(FRIEND)) == before + 1)

first_fails = fails

# ---------------------------------------------------------------- the second act: sent on, not passed on
# The thing found first says it knows the TV's waiting (so the TV keeps asking it), and answers every other ask with
# a redirect to the real server's "a TV's waiting", under a new made-up name each time, at each of its two addresses
# in turn. The real server is found at both of its addresses.
srv2 = app.Server(("127.0.0.2", app.PORT), app.Handler)
threading.Thread(target=srv2.serve_forever, daemon=True).start()
BASE2 = f"http://127.0.0.2:{app.PORT}"
app._tv_waiting.clear()
app._tv_wait_asks.clear()
sent_on = []


class SendsOn(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if "/api/tvsetup/wait" in self.path and not sent_on:
            # (the first: the TV's own ask, name and all, sent on as it is)
            to = BASE + self.path
        elif "/api/tvsetup/wait" in self.path:
            b = json.dumps({"ok": True, "v": 2}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            return self.wfile.write(b)
        else:
            to = (BASE, BASE2)[len(sent_on) % 2] + f"/api/tvsetup/wait?v=2&h={os.urandom(16).hex()}&name=Sent%20On"
        with lock:
            sent_on.append(to)
        self.send_response(307)
        self.send_header("Location", to)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, *a):
        pass


mid2 = http.server.ThreadingHTTPServer((MID_IP, 0), SendsOn)
threading.Thread(target=mid2.serve_forever, daemon=True).start()
MID2 = f"http://{MID_IP}:{mid2.server_address[1]}"
lines2 = []
p2 = subprocess.Popen([node, HARNESS, "watch", TV_IP, "0", MID2, BASE, BASE2], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)


def reader2():
    for ln in p2.stdout:
        try:
            with lock:
                lines2.append(json.loads(ln))
        except ValueError:
            pass


threading.Thread(target=reader2, daemon=True).start()


def last2(key):
    with lock:
        return next((ln for ln in reversed(lines2) if key in ln), None)


# (long enough for the TV to be sent on a good few times: it asks every two seconds, and its first "a TV's waiting"
# to the thing found first is asked again half a minute on, which the thing then answers itself)
for _ in range(600):
    if len(sent_on) >= 6 and len((last2("code") or {}).get("servers", [])) == 3:
        break
    time.sleep(0.1)
code2 = last2("code") or {}
with lock:
    n_codes2 = len({ln["code"] for ln in lines2 if "code" in ln})
check(f"sent on: the TV was sent on to the real server {len(sent_on)} times with names it never made, and still shows its first code",
      len(sent_on) >= 6 and n_codes2 == 1 and not last2("ask"), (len(sent_on), lines2[-3:]))
key2 = app.tv_key(code2.get("code", "XXXXXXXXX"))
real = {app.tv_handle(key2, f"127.0.0.1:{app.PORT}"), app.tv_handle(key2, f"127.0.0.2:{app.PORT}")}
with app._tv_lock:
    there = {h: (w["ip"], w["own"]) for h, w in app._tv_waiting.items()}
check("...the real server kept none of that: the TV's places there are its own two, one at each of the server's addresses",
      set(there) == real and {v[0] for v in there.values()} == {TV_IP}, there)
check("...and none of the TV's allowance was used up", all(len(v) == 1 for v in app._tv_wait_asks.values()) and len(app._tv_wait_asks) == 2, app._tv_wait_asks)
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": code2.get("code", "")}, cookie=me)
check("the code is typed in on the phone, and taken", st == 200, (st, d))
for _ in range(250):
    if last2("href") or last2("timeout"):
        break
    time.sleep(0.1)
try:
    p2.wait(timeout=5)
except subprocess.TimeoutExpired:
    p2.kill()
end2 = last2("href") or {}
href2 = end2.get("href") or ""
won = BASE if href2.startswith(BASE + "/") else BASE2
check("the TV is set up with the real server, at one of its two addresses, and keeps that one as its server",
      (href2.startswith(BASE + "/tv.html#tvsetup=") or href2.startswith(BASE2 + "/tv.html#tvsetup=")) and end2.get("server") == won == end2.get("home"),
      href2.split("#")[0] or last2("timeout") or lines2[-2:])
check("...nothing of the TV's is left waiting at the other address", not app._tv_waiting, list(app._tv_waiting))
c = http.client.HTTPConnection(won.split("//")[1].split(":")[0], app.PORT, timeout=30, source_address=(TV_IP, 0))
c.request("POST", "/api/tvsetup/finish", body=json.dumps({"ticket": href2.split("#tvsetup=")[-1]}).encode(), headers={"Content-Type": "application/json", "X-PPE": "1"})
r = c.getresponse()
r.read()
check("...and its ticket signs it in there", r.status == 200 and bool(r.getheader("Set-Cookie")), r.status)
c.close()
mid2.shutdown()
srv2.shutdown()
if fails > first_fails:
    print("the TV app, second act:", lines2[-8:])
    print("sent on:", sent_on[:6])
if first_fails:     # (what went on, to find out why: the TV app's lines, and the first things passed on)
    print("the TV app:", lines[-8:])
    print("passed on:", [(h[0][:60], h[1], sorted(h[2])) for h in heard[:12]])
mid.shutdown()
srv.shutdown()
print(f"\n{'all good' if not fails else f'{fails} failed'}")
sys.exit(1 if fails else 0)
