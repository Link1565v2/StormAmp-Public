"""Offline: setting a TV up from a phone (audit 2026-11-27, M15; tizen/launcher.js + setup.js, app.py's tvsetup
routes, app.js tvSetupDialog). Through a throwaway copy of the app with a temp data folder (tests/_isolate.py) and
a stand-in for Plex, as check_routeaccess does; nothing real is read or written, and no sign-in is printed.

- tizen/setup.js (through node, check_tv_setup.js): its SHA-256 and HMAC against Python's hashlib and hmac, RFC 4231
  test case 2, codes and numbers that look right, the QR code's format bits against the standard's table, its
  Reed-Solomon against the standard's HELLO WORLD example, and the QR code itself read back by a reader written here
  (not the same code: its own tables, its own masks, syndromes instead of division);
- the server's routes: a TV waiting, the phone's list, a code claimed, the proof, the ticket, the sign-in, and what's
  refused (another address, through the proxy, a wrong code, too many, a ticket used twice);
- tizen/launcher.js itself, run in a stand-in TV page against this server and a stand-in for something else on the
  network that answers as StormAmp: a mistyped code is said to be wrong, the right one sets it up, the TV goes to
  this server's tv.html with a ticket that becomes a sign-in, and the other thing never sees the code.

Since 30 Nov 2026 (audit 2026-11-30, finding 10; app.py's TV_CODE_CHARS says how it goes now): the code is made into
a key at both ends (setup.js's PBKDF2 against Python's and Node's), a TV's name here is made from the key and this
server's own address, what's signed names that address, the ticket comes sealed, and a finished set-up played again
gets nothing. A TV app from before, and a server from before, are each turned away in words, never served the old
way. The TV here is at 127.0.0.5 and other things at other 127.0.0.x addresses (the server tells them apart by
address). tests/check_tv_relay.py plays the whole attack.

    python tests\\run_all.py tv_setup
"""
import hashlib
import hmac as hmac_mod
import http.client
import http.server
import json
import os
import shutil
import subprocess
import sys
import tempfile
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
    print("FAIL  no node on this machine: tizen/setup.js and launcher.js can't be checked")
    sys.exit(1)
HARNESS = os.path.join(HERE, "check_tv_setup.js")

# ---------------------------------------------------------------- tizen/setup.js
rnd = os.urandom
sha_in = [b"", b"abc", b"a" * 55, b"a" * 56, b"a" * 63, b"a" * 64, b"a" * 65, b"a" * 119, b"a" * 200] + [rnd(n) for n in range(0, 300, 7)]
hm_in = [("Jefe", "what do ya want for nothing?"), ("k" * 64, "m"), ("k" * 65, "m" * 100), ("ABCDEF", "server|XYZ|" + "0" * 32)]
hm_in += [(os.urandom(6).hex()[:6].upper(), "tv|ABC|" + os.urandom(16).hex()) for _ in range(20)]
hm_in += [(os.urandom(32).hex(), "server|192.168.1.10:8765|" + os.urandom(16).hex() + "|" + os.urandom(16).hex()) for _ in range(5)]
pb_in = [("password", "salt", 1), ("password", "salt", 2), ("password", "salt", 4096), ("k" * 70, "s" * 80, 300), ("ABCDEFGHJ", "", 7)]
PAD = os.urandom(32).hex()
seal = lambda t, pad=PAD: bytes(a ^ b for a, b in zip(t.encode(), bytes.fromhex(pad))).hex()
open_in = [(seal("abc_-Z09abc_-Z09abcdABCD01234567"), PAD), (seal("short-ticket-20-char"), PAD), (seal("not a ticket: spaces"), PAD),
           ("zz" * 32, PAD), (seal("abc_-Z09abc_-Z09abcdABCD01234567"), PAD[:60]), ("", PAD)]
HELLO = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17]   # (ISO 18004's 1-M "HELLO WORLD")
QR_TEXT = ["stormamp://link/tvsetup/ABCDEFGHJ", "stormamp://link/tvsetup/Z9Z9Z9Z9Z", "hi", "x" * 26, "y" * 42, "z" * 43]
with tempfile.TemporaryDirectory() as d:
    cf = os.path.join(d, "cases.json")
    json.dump({"sha256": [b.hex() for b in sha_in], "hmac": hm_in, "rsData": HELLO, "rsEc": 10, "qr": QR_TEXT,
               "pbkdf2": pb_in, "keyOf": "ABCDEFGHJ", "open": open_in}, open(cf, "w"))
    r = subprocess.run([node, HARNESS, "units", cf], capture_output=True, text=True, timeout=120)
check("setup.js runs under node", r.returncode == 0, r.stderr[-500:])
U = json.loads(r.stdout or "{}")
check("SHA-256: as Python's, every length round the block edges and more",
      U.get("sha256") == [hashlib.sha256(b).hexdigest() for b in sha_in])
check("HMAC-SHA256: as Python's (a key past a block too)",
      U.get("hmac") == [hmac_mod.new(k.encode(), m.encode(), hashlib.sha256).hexdigest() for k, m in hm_in])
check("HMAC: RFC 4231 test case 2", (U.get("hmac") or [""])[0] == "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843")
check("same(): as compare_digest", U.get("same") == [True, False, False, False], U.get("same"))
check("PBKDF2: as Python's (RFC 6070's password/salt at 1, 2 and 4096 rounds, a key past a block, no salt)",
      U.get("pbkdf2") == [hashlib.pbkdf2_hmac("sha256", k.encode(), sa.encode(), n).hex() for k, sa, n in pb_in], U.get("pbkdf2"))
check("PBKDF2: RFC 7914's test for HMAC-SHA256 is not what's being matched by accident (1 round, known answer)",
      (U.get("pbkdf2") or [""])[0] == "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b", (U.get("pbkdf2") or [""])[0])
check("the code's key: the same at both ends (setup.js's rounds and salt are app.py's)",
      U.get("keyOf") == app.tv_key("ABCDEFGHJ") and U.get("rounds") == app.TV_KEY_ROUNDS and (U.get("salt") or "").encode() == app.TV_KEY_SALT,
      (U.get("rounds"), U.get("salt")))
check("...and slow enough to matter: thousands of rounds", app.TV_KEY_ROUNDS >= 5000, app.TV_KEY_ROUNDS)
check("a sealed ticket opened; what isn't a ticket, isn't hex, or has a short pad: nothing",
      U.get("open") == ["abc_-Z09abc_-Z09abcdABCD01234567", "short-ticket-20-char", None, None, None, None], U.get("open"))
codes = U.get("codes") or []
check("codes: nine of the code's own characters, shown ABC-DEF-GHJ",
      len(codes) == 200 and all(len(c["id"]) == 3 and len(c["secret"]) == 6 and all(ch in app.TV_CODE_CHARS for ch in c["id"] + c["secret"])
                                and c["shown"] == f"{c['id']}-{c['secret'][:3]}-{c['secret'][3:]}" for c in codes))
check("...and not the same twice in 200", len({c["id"] + c["secret"] for c in codes}) == 200)
check("...every character turns up (made from the TV's safe random numbers)", set("".join(c["id"] + c["secret"] for c in codes)) == set(app.TV_CODE_CHARS))
check("numbers: 32 hex, all different", all(len(n) == 32 and all(ch in "0123456789abcdef" for ch in n) for n in U.get("nonces") or [""])
      and len(set(U.get("nonces"))) == 50)
FORMAT_M = ["101010000010010", "101000100100101", "101111001111100", "101101101001011",
            "100010111111001", "100000011001110", "100111110010111", "100101010100000"]
check("QR format bits: the standard's table for error correction M", U.get("format") == FORMAT_M, U.get("format"))
check("Reed-Solomon: the standard's HELLO WORLD example", U.get("rs") == [196, 35, 39, 119, 235, 215, 231, 226, 93, 23], U.get("rs"))

# A QR reader of its own (ISO/IEC 18004 as written, not setup.js's code): versions 1-3, byte mode
EXP, LOG = [0] * 512, [0] * 256
x = 1
for i in range(255):
    EXP[i] = x
    LOG[x] = i
    x <<= 1
    if x & 0x100:
        x ^= 0x11D
for i in range(255, 512):
    EXP[i] = EXP[i - 255]
EC = {1: (16, 10), 2: (28, 16), 3: (44, 26)}
ALIGN = {1: None, 2: 18, 3: 22}
MASKS = [lambda i, j: (i + j) % 2 == 0, lambda i, j: i % 2 == 0, lambda i, j: j % 3 == 0, lambda i, j: (i + j) % 3 == 0,
         lambda i, j: (i // 2 + j // 3) % 2 == 0, lambda i, j: (i * j) % 2 + (i * j) % 3 == 0,
         lambda i, j: ((i * j) % 2 + (i * j) % 3) % 2 == 0, lambda i, j: ((i + j) % 2 + (i * j) % 3) % 2 == 0]


def read_qr(rows):
    n = len(rows)
    v = (n - 17) // 4
    g = [[c == "1" for c in r] for r in rows]
    if v not in EC or any(len(r) != n for r in rows):
        return None, "size"
    # finders, as drawn: 7x7 rings at three corners
    for (r0, c0) in [(0, 0), (0, n - 7), (n - 7, 0)]:
        for i in range(7):
            for j in range(7):
                want = i in (0, 6) or j in (0, 6) or (2 <= i <= 4 and 2 <= j <= 4)
                if g[r0 + i][c0 + j] != want:
                    return None, "finder"
    if any(g[6][j] != (j % 2 == 0) for j in range(8, n - 8)) or any(g[i][6] != (i % 2 == 0) for i in range(8, n - 8)):
        return None, "timing"
    if not g[n - 8][8]:
        return None, "dark module"
    fn = [[False] * n for _ in range(n)]
    for i in range(n):
        for j in range(n):
            if (i < 9 and j < 9) or (i < 9 and j >= n - 8) or (i >= n - 8 and j < 9) or i == 6 or j == 6:
                fn[i][j] = True
    if ALIGN[v]:
        a = ALIGN[v]
        for i in range(a - 2, a + 3):
            for j in range(a - 2, a + 3):
                fn[i][j] = True
    # format: row 8 cols 0-5, 7, 8, then col 8 rows 7, 5-0 (bit 14 first); the second copy along the other edges
    f1 = [g[8][j] for j in (0, 1, 2, 3, 4, 5, 7, 8)] + [g[i][8] for i in (7, 5, 4, 3, 2, 1, 0)]
    f2 = [g[i][8] for i in range(n - 1, n - 8, -1)] + [g[8][j] for j in range(n - 8, n)]
    s1, s2 = "".join("1" if b else "0" for b in f1), "".join("1" if b else "0" for b in f2)
    if s1 != s2 or s1 not in FORMAT_M:
        return None, f"format {s1} {s2}"
    mask = MASKS[FORMAT_M.index(s1)]
    bits = []
    col, up = n - 1, True
    while col > 0:
        if col == 6:
            col -= 1
        for k in range(n):
            i = n - 1 - k if up else k
            for j in (col, col - 1):
                if not fn[i][j]:
                    bits.append(g[i][j] ^ mask(i, j))
        col -= 2
        up = not up
    total = sum(EC[v])
    cw = [int("".join("1" if b else "0" for b in bits[k * 8:k * 8 + 8]), 2) for k in range(total)]
    # every syndrome zero: the whole codeword is a multiple of the generator (its roots a^0..a^(ec-1))
    for e in range(EC[v][1]):
        s = 0
        for c in cw:
            s = (EXP[(LOG[s] + e) % 255] if s else 0) ^ c
        if s:
            return None, "error correction"
    data = cw[:EC[v][0]]
    stream = "".join(f"{c:08b}" for c in data)
    if stream[:4] != "0100":
        return None, "mode"
    count = int(stream[4:12], 2)
    return bytes(int(stream[12 + 8 * k:20 + 8 * k], 2) for k in range(count)).decode("latin-1"), FORMAT_M.index(s1)


for t, q in zip(QR_TEXT, U.get("qr") or [None] * len(QR_TEXT)):
    if len(t) > 42:
        check(f"QR: {len(t)} bytes is past version 3: none (not a broken one)", q is None, q and q.get("version"))
        continue
    text, how = read_qr(q["rows"]) if q else (None, "none")
    check(f"QR of {t[:30]!r}: read back as written (version {q and q['version']}, mask {q and q['mask']})", text == t, how)
masks = {q["mask"] for q in U.get("qr") or [] if q}
check("QR: masks chosen by the penalty rules (more than one used across these)", len(masks) > 1, masks)

# ---------------------------------------------------------------- the server's routes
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
srv = _isolate.serve(app)         # (bound on a port the system picks: no other program can take it first)
BASE = f"http://127.0.0.1:{app.PORT}"
me = app.auth.new_session(FRIEND)


def call(method, path, body=None, signed=True, cookie=None, host=None, source=None, meant=None, at="127.0.0.1"):
    h = {"Content-Type": "application/json", "X-PPE": "1", **({"Host": host} if host else {})}
    if signed:
        h["Cookie"] = f"{auth_mod.COOKIE}={cookie or me}"
    if meant:       # (the address the TV app says its ask is meant for: launcher.js getJson, app.py _tv_meant)
        h["Accept"] = "application/json;tv-to=" + meant.replace(":", "_")
    # (source: the address of this PC it's asked from. The server tells a TV from anything else by its address.
    # at: the address of this server that's asked)
    c = http.client.HTTPConnection(at, app.PORT, timeout=30, source_address=(source, 0) if source else None)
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


TV_IP, ELSE_IP = "127.0.0.5", "127.0.0.6"
mac = lambda k, m: hmac_mod.new(k.encode(), m.encode(), hashlib.sha256).hexdigest()
OWN = f"127.0.0.1:{app.PORT}"                 # (this server's own address, as the TV reaches it)
# (the TV's asks say they're meant for the address they're sent to, as the TV app's do; meant="" leaves that out)
tv = lambda p, host=None, source=TV_IP, meant=None, at="127.0.0.1": call(
    "GET", p, signed=False, host=host, source=source, at=at, meant=f"{at}:{app.PORT}" if meant is None else meant)
CODE = "AB2345678"
KEY = hashlib.pbkdf2_hmac("sha256", CODE.encode(), b"StormAmp TV set-up 2", 10000).hex()   # (worked out here, not by app.py)
H = mac(KEY, f"wait|{OWN}")[:32]              # the TV's name at this server
n1 = os.urandom(16).hex()
said = []                                     # (everything the TV asks, to play again afterwards)


def tvsay(path):
    said.append(path)
    return tv(path)


st, d, _ = tvsay(f"/api/tvsetup/wait?v=2&h={H}&name=Samsung%20TV%20<b>QN65</b>")
check("a TV says it's waiting (nobody signed in: it's the TV), and is told this server knows the new way", st == 200 and d == {"ok": True, "v": 2}, (st, d))
st, d, _ = call("GET", "/api/tvsetup/waiting")
w = (d.get("tvs") or [{}])[0]
PID = w.get("id") or ""
check("a phone signed in sees it waiting, by the name it gave (no markup)", len(d.get("tvs") or []) == 1 and w.get("name") == "Samsung TV bQN65b", d)
check("...and nothing of the code, nor of the TV's name made from it", set(w) == {"id", "name", "since"} and PID and PID != H and PID not in H and PID.upper() not in CODE, w)
check("nobody signed in can't see what's waiting", call("GET", "/api/tvsetup/waiting", signed=False)[0] == 401)
st, d, _ = tvsay(f"/api/tvsetup/done?v=2&h={H}&n={n1}")
check("before a code's typed in: still waiting, no proof", (st, d) == (200, {"waiting": True}), (st, d))
check("a bad name or number: nothing", tv(f"/api/tvsetup/done?v=2&h={H[:-1]}0&n={n1}")[0] == 404 and tv(f"/api/tvsetup/done?v=2&h={H}&n=zz")[0] == 404
      and tv(f"/api/tvsetup/done?v=2&h=AB2&n={n1}")[0] == 404)
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": "AB2-345"})
check("a code that's too short: said so", st == 400, (st, d))
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": "XY2-345-678"})
check("a code no TV is showing: said so", st == 404 and "No TV" in (d.get("error") or ""), (st, d))
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": "AB2-345-679"})
check("the TV's code with one character wrong: no TV is showing that, said at once", st == 404 and "No TV" in (d.get("error") or ""), (st, d))
check("...and the TV's still offered, nothing claimed", app._tv_waiting[H]["claim"] is None and tv(f"/api/tvsetup/done?v=2&h={H}&n={n1}")[1] == {"waiting": True})
check("...and it's counted as a wrong code", len(app._tv_wrong.get(FRIEND, [])) == 2, app._tv_wrong.get(FRIEND))
# a name made for another address (what the TV told something else it took for a StormAmp), passed on to here by
# that something from its own address: it's kept, but the code typed here never fits it
OTHER_OWN = f"127.0.0.6:{app.PORT}"
H_OTHER = mac(KEY, f"wait|{OTHER_OWN}")[:32]
st, d, _ = tv(f"/api/tvsetup/wait?v=2&h={H_OTHER}&name=Passed%20On", host=OTHER_OWN, source=ELSE_IP)
check("a name the TV made for another address, passed on to here under that address's name: taken in like any other", st == 200 and H_OTHER in app._tv_waiting, (st, d))
check("...but the Host it's asked by isn't believed: this server knows its own address", app._tv_waiting[H_OTHER]["own"] == OWN, app._tv_waiting.get(H_OTHER))
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": "ab2 345 678"})
check("the TV's code typed in (case and spaces don't matter)", st == 200 and d.get("id") == PID and d.get("name") == "Samsung TV bQN65b", (st, d))
check("...claims the TV itself, not the name passed on", app._tv_waiting[H]["claim"] and app._tv_waiting[H_OTHER]["claim"] is None)
check("...and whatever passed that name on is told nothing: still waiting", tv(f"/api/tvsetup/done?v=2&h={H_OTHER}&n={n1}", host=OTHER_OWN, source=ELSE_IP)[1] == {"waiting": True})
del app._tv_waiting[H]
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": CODE})
check("...with only the passed-on name here (the TV never reached this server itself): the code fits nothing", st == 404, (st, d))
del app._tv_waiting[H_OTHER]
app._tv_wrong.clear()
tv(f"/api/tvsetup/wait?v=2&h={H}&name=Samsung%20TV%20<b>QN65</b>")
PID = app._tv_waiting[H]["pid"]
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": CODE})
said.append(("claim", CODE))
check("typed in again, the TV waiting", st == 200 and d.get("id") == PID, (st, d))
st, d, _ = call("GET", "/api/tvsetup/waiting")
check("...and it's not offered to anyone else now", PID not in {t["id"] for t in d.get("tvs") or []}, d)
check("...status: waiting for the TV", call("GET", f"/api/tvsetup/status?id={PID}")[1].get("state") == "waiting")
st, d, _ = tvsay(f"/api/tvsetup/done?v=2&h={H}&n={n1}")
proof1, SN = d.get("proof"), d.get("sn") or ""
check("the server proves it has the code: the TV's number and one of its own, signed with the code's key, for this server's own address and the TV's name here",
      st == 200 and len(SN) == 32 and proof1 == mac(KEY, f"server|{OWN}|{H}|{n1}|{SN}"), (st, d))
check("...not the old proof (which said nothing of which server), and not one for any other address",
      proof1 != mac("345678", f"server|AB2|{n1}") and proof1 != mac(KEY, f"server|{OTHER_OWN}|{H_OTHER}|{n1}|{SN}"))
check("...but only to the TV's own address (something else can't pass the question on)",
      tv(f"/api/tvsetup/done?v=2&h={H}&n={n1}", source=ELSE_IP)[0] == 404 and tv(f"/api/tvsetup/wait?v=2&h={H}", source=ELSE_IP)[0] == 409
      and tv(f"/api/tvsetup/ticket?v=2&h={H}&n={n1}&auth={mac(KEY, f'tv|{OWN}|{H}|{n1}|{SN}')}", source=ELSE_IP)[0] == 404)
check("...and asking from elsewhere changed nothing for the TV", app._tv_waiting[H]["ip"] == TV_IP and bool(app._tv_waiting[H]["claim"]))
kept = app.auth.settings.get("public")
app.auth.settings["public"] = {"host": "music.example.com", "proxy": TV_IP}
via = [tv(f"/api/tvsetup/done?v=2&h={H}&n={n1}", "music.example.com")[:2], tv(f"/api/tvsetup/wait?v=2&h={'c' * 32}", "music.example.com")[:2]]
check("...and never through the proxy (from outside)", [v[0] for v in via] == [404, 404], via)
if kept is None:
    app.auth.settings.pop("public", None)
else:
    app.auth.settings["public"] = kept
n2 = os.urandom(16).hex()
sn = lambda: app._tv_waiting[H]["claim"]["sn"]      # (the server's number for this typing-in: the TV has it from "done")
bad = [lambda: mac(app.tv_key("AB2345679"), f"tv|{OWN}|{H}|{n2}|{sn()}"), lambda: mac("345678", f"tv|AB2|{n2}"),
       lambda: mac(KEY, f"tv|{OTHER_OWN}|{H_OTHER}|{n2}|{sn()}"), lambda: mac(KEY, f"tv|{OWN}|{H}|{n2}|{SN}")]
st, d, _ = tv(f"/api/tvsetup/ticket?v=2&h={H}&n={n2}&auth={bad[0]()}")
check("a ticket asked for without the code: none, and the phone's told it was wrong",
      "ticket" not in d and "sealed" not in d and call("GET", f"/api/tvsetup/status?id={PID}")[1].get("state") == "wrong", (st, d))
for k, what in ((1, "signed the old way"), (2, "signed for another address (what the TV would show something in between)"),
                (3, "signed for an earlier typing-in of the same code (an answer overheard then)")):
    call("POST", "/api/tvsetup/claim", {"code": CODE})
    st, d, _ = tv(f"/api/tvsetup/ticket?v=2&h={H}&n={n2}&auth={bad[k]()}")
    check(f"...nor {what}", "ticket" not in d and "sealed" not in d and not app._tv_tickets, (st, d))
app._tv_wrong.clear()
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": "AB2-345-678"})
check("typed in again", st == 200, (st, d))
SN = sn()
st, d, _ = tvsay(f"/api/tvsetup/ticket?v=2&h={H}&n={n2}&auth={mac(KEY, f'tv|{OWN}|{H}|{n2}|{SN}')}")
sealed = d.get("sealed") or ""
check("the TV shows it has the code: a ticket, sealed and signed (never as it is)",
      st == 200 and set(d) == {"sealed", "tag"} and len(sealed) == 64 and d.get("tag") == mac(KEY, f"sealed|{OWN}|{H}|{n2}|{SN}|{sealed}"), (st, sorted(d)))
ticket = bytes(a ^ b for a, b in zip(bytes.fromhex(sealed), bytes.fromhex(mac(KEY, f"seal|{OWN}|{H}|{n2}|{SN}")))).decode("latin-1") if len(sealed) == 64 else ""
check("...opened with the code's key: the one-time ticket the server kept", ticket in app._tv_tickets and len(ticket) >= 20, len(ticket))
check("...the phone's told it's done", call("GET", f"/api/tvsetup/status?id={PID}")[1].get("state") == "done")
check("...and it's no longer waiting", H not in app._tv_waiting)
check("someone else asking how it went: nothing of theirs", call("GET", f"/api/tvsetup/status?id={PID}", cookie=app.auth.new_session(auth_mod.OWNER))[1].get("state") == "gone")
before = len(app.auth.sessions_of(FRIEND))
got = [call("POST", "/api/tvsetup/finish", {"ticket": sealed}, signed=False, source=TV_IP)[0],
       call("POST", "/api/tvsetup/finish", {"ticket": d.get("tag") or "x" * 32}, signed=False, source=TV_IP)[0]]
check("the sealed ticket as it went over the network, or its signature, handed in as a ticket: nothing", got == [404, 404], got)
st, d, sc = call("POST", "/api/tvsetup/finish", {"ticket": ticket}, signed=False, source=ELSE_IP)
check("the opened ticket from any address but the TV's: no sign-in", st == 404 and not sc and len(app.auth.sessions_of(FRIEND)) == before, (st, d))
st, d, sc = call("POST", "/api/tvsetup/finish", {"ticket": ticket}, signed=False, source=TV_IP)
check("...and that didn't use it up. The TV's page swaps it for a sign-in, as whoever typed the code", st == 200 and (d.get("user") or {}).get("id") == FRIEND
      and f"{auth_mod.COOKIE}=" in sc and len(app.auth.sessions_of(FRIEND)) == before + 1, (st, d))
check("...shown in their Signed-In Devices as the TV", any("set up from a phone" in s["device"] for s in app.auth.sessions_of(FRIEND)))
st, d, _ = call("POST", "/api/tvsetup/finish", {"ticket": ticket}, signed=False, source=TV_IP)
check("...once only", st == 404, (st, d))
check("a made-up ticket: nothing", call("POST", "/api/tvsetup/finish", {"ticket": "x" * 32}, signed=False, source=TV_IP)[0] == 404)
# the whole finished set-up played again, word for word: from somewhere else, then from the TV's own address
for src, where in ((ELSE_IP, "from another address"), (TV_IP, "even from the TV's own address")):
    app._tv_waiting.clear()
    back = [tv(x, source=src)[1] for x in said if isinstance(x, str)]
    check(f"a finished set-up played again {where}: no proof, no ticket (the code hasn't been typed in for it)",
          not any("proof" in b or "sealed" in b or "ticket" in b for b in back), back)
check("...and no new sign-in", len(app.auth.sessions_of(FRIEND)) == before + 1 and not app._tv_tickets)
call("POST", "/api/tvsetup/claim", {"code": CODE})          # (and were the person to type the same code in again)
back = tv(said[-1])
check("...the TV's old ask for a ticket, to the letter: none (it signed the server's number for that set-up, not this one)",
      "sealed" not in back[1] and "ticket" not in back[1] and not app._tv_tickets, back)
app._tv_waiting.clear()
app._tv_tickets.clear()
app._tv_wrong.clear()
app._tv_wait_asks.clear()

# a TV app from before 30 Nov 2026: it asks the old way (the code's first three as its name). Never served that way
st, d, _ = tv("/api/tvsetup/wait?id=AB2&name=Samsung%20TV")
check("an older TV app saying it's waiting: turned away as \"taken\" (all it understands: it then has the address typed), and told why",
      st == 409 and d.get("taken") is True and d.get("old") is True and "too old" in (d.get("error") or ""), (st, d))
check("...nothing's kept waiting for it, so no phone is offered a TV that can't be set up", not app._tv_waiting and not call("GET", "/api/tvsetup/waiting")[1].get("tvs"))
old = [tv(f"/api/tvsetup/done?id=AB2&n={n1}"), tv(f"/api/tvsetup/ticket?id=AB2&n={n1}&auth={mac('345678', f'tv|AB2|{n1}')}"), tv("/api/tvsetup/wrong?id=AB2"),
       tv(f"/api/tvsetup/done?v=1&id=AB2&n={n1}"), tv(f"/api/tvsetup/wrong?v=2&h={H}")]
check("...its other asks: nothing (no proof or ticket the old way, ever)", [o[0] for o in old] == [404] * 5 and not any("proof" in o[1] or "ticket" in o[1] for o in old), old)
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": CODE})
check("...and its code typed in on a phone: no TV is showing that", st == 404, (st, d))
app._tv_wrong.clear()
for k in range(app.TV_WRONG_MOST):
    call("POST", "/api/tvsetup/claim", {"code": f"Z{k % 8 + 2}2-345-678"})
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": "ZZ2-345-678"})
check(f"{app.TV_WRONG_MOST} wrong codes in 15 minutes: no more for a while", st == 429, (st, d))
app._tv_wrong.clear()
for k in range(6):
    tv(f"/api/tvsetup/wait?v=2&h={k:032x}", source=ELSE_IP)
check("one address asking under many names: one place, its latest (it can't fill them all and keep a TV out)",
      list(app._tv_waiting) == [f"{5:032x}"], list(app._tv_waiting))
app._tv_waiting.clear()
app._tv_wait_asks.clear()

# ---------------------------------------------------------------- the review of 30 Nov 2026
# 1. A server with two addresses on the TV's network (the owner's PC has): the TV app finds it twice and asks at
# both, under a different name at each, every 30 seconds. Here at 127.0.0.1 and 127.0.0.2, the clock moved by hand.
srv2 = app.Server(("127.0.0.2", app.PORT), app.Handler)
threading.Thread(target=srv2.serve_forever, daemon=True).start()


class Clock:
    """app.py's `time`, with time() moved on by `ahead` seconds."""
    ahead = 0

    def __getattr__(self, name):
        return getattr(time, name)

    def time(self):
        return time.time() + self.ahead


clock = app.time = Clock()
A, B = "127.0.0.1", "127.0.0.2"
OWN_A, OWN_B = f"{A}:{app.PORT}", f"{B}:{app.PORT}"
names = lambda code: (mac(app.tv_key(code), f"wait|{OWN_A}")[:32], mac(app.tv_key(code), f"wait|{OWN_B}")[:32])
seen = []                                     # (every answer to the TV saying it's waiting)


def announce(code):
    hA, hB = names(code)
    seen.append(tv(f"/api/tvsetup/wait?v=2&h={hA}&name=Two%20Homes", at=A)[0])
    seen.append(tv(f"/api/tvsetup/wait?v=2&h={hB}&name=Two%20Homes", at=B)[0])


C1, C2 = "QRS234567", "TUV345678"
for _ in range(4):                            # (two minutes of the first code, nobody typing it)
    announce(C1)
    clock.ahead += 30
check("a TV that found this server at two addresses: a place at each, neither pushing the other out",
      sorted(w["own"] for w in app._tv_waiting.values()) == [OWN_A, OWN_B] and set(app._tv_waiting) == set(names(C1)), app._tv_waiting)
tvs = call("GET", "/api/tvsetup/waiting")[1].get("tvs") or []
check("...the phone is offered one TV, not two", len(tvs) == 1 and tvs[0].get("name") == "Two Homes", tvs)
for _ in range(9):                            # (the TV shows a new code: new names at both, in place of the old)
    announce(C2)
    clock.ahead += 30
check("...a new code: its two names take the old two's places", set(app._tv_waiting) == set(names(C2)), list(app._tv_waiting))
hA, hB = names(C2)
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": C2})
PID2 = d.get("id")
check("the code typed in: taken, at both addresses", st == 200 and all(w["claim"] for w in app._tv_waiting.values()), (st, d))
check("...and the TV's no longer offered to anyone", not call("GET", "/api/tvsetup/waiting")[1].get("tvs"))
for _ in range(3):                            # (the TV goes on saying it's waiting, at both, as it does)
    clock.ahead += 30
    announce(C2)
check("...the TV saying it's still waiting, at either address, doesn't undo that (it did, the first day of this)",
      set(app._tv_waiting) == {hA, hB} and all(w["claim"] for w in app._tv_waiting.values()), app._tv_waiting)
check(f"...{len(seen)} times it said so in all, never once turned away as too many", len(seen) > 21 and set(seen) == {200}, seen)
nB = os.urandom(16).hex()
st, d, _ = tv(f"/api/tvsetup/done?v=2&h={hB}&n={nB}", at=B)
snB = d.get("sn") or ""
check("the proof, asked at the second address: signed for that address and the TV's name there",
      st == 200 and d.get("proof") == mac(app.tv_key(C2), f"server|{OWN_B}|{hB}|{nB}|{snB}"), (st, d))
check("...and not what the first address signs (each speaks for itself)", tv(f"/api/tvsetup/done?v=2&h={hA}&n={nB}", at=A)[1].get("proof") != d.get("proof")
      and tv(f"/api/tvsetup/done?v=2&h={hA}&n={nB}", at=B)[0] == 404 and tv(f"/api/tvsetup/done?v=2&h={hB}&n={nB}", at=A)[0] == 404)
nB2 = os.urandom(16).hex()
st, d, _ = tv(f"/api/tvsetup/ticket?v=2&h={hB}&n={nB2}&auth={mac(app.tv_key(C2), f'tv|{OWN_B}|{hB}|{nB2}|{snB}')}", at=B)
tB = bytes(a ^ b for a, b in zip(bytes.fromhex(d.get("sealed") or ""), bytes.fromhex(mac(app.tv_key(C2), f"seal|{OWN_B}|{hB}|{nB2}|{snB}")))).decode("latin-1")
check("the ticket, from the address the TV asked first: sealed, and the other address's place goes with it",
      st == 200 and tB in app._tv_tickets and not app._tv_waiting, (st, sorted(d), list(app._tv_waiting)))
check("...the phone's told it's done", call("GET", f"/api/tvsetup/status?id={PID2}")[1].get("state") == "done")
st, d, sc = call("POST", "/api/tvsetup/finish", {"ticket": tB}, signed=False, source=TV_IP, at=B)
check("...and the TV is signed in there", st == 200 and (d.get("user") or {}).get("id") == FRIEND and bool(sc), (st, d))
clock.ahead = 0
app._tv_waiting.clear()
app._tv_wait_asks.clear()

# 2. Something the TV took for a StormAmp answers "ask over there instead" (a redirect) with this server's address and
# a name of its choosing: the TV's browser goes, from the TV's own address. Such an ask still says, in its Accept
# header, the address the TV first meant it for
FAKE = "127.0.0.6:8765"
hA, hB = names(C1)
tv(f"/api/tvsetup/wait?v=2&h={hA}&name=Samsung%20TV", at=A)
sent_on = [tv(f"/api/tvsetup/wait?v=2&h={os.urandom(16).hex()}&name=Sent%20On", meant=FAKE)[0] for _ in range(30)]
sent_on += [tv(f"/api/tvsetup/wait?v=2&h={os.urandom(16).hex()}&name=Sent%20On", meant="")[0], tv(f"/api/tvsetup/wait?v=2&h={hA}", meant=FAKE)[0],
            tv(f"/api/tvsetup/done?v=2&h={hA}&n={nB}", meant=FAKE)[0], tv(f"/api/tvsetup/wait?v=2&h={os.urandom(16).hex()}", meant=OWN_B)[0]]
check("asks the TV was sent on to here with (meant for another address, or not saying): every one left alone", set(sent_on) == {404}, sent_on)
check("...the TV's own place is still there, the only one", list(app._tv_waiting) == [hA], list(app._tv_waiting))
check("...and none of the TV's allowance of new names was used up", len(app._tv_wait_asks.get(f"{TV_IP}|{OWN_A}", [])) == 1, app._tv_wait_asks)
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": C1})
check("...the code typed in is taken", st == 200, (st, d))
# (and were such an ask to get past that: a name nobody typed a code for never pushes out one somebody has)
junk = [tv(f"/api/tvsetup/wait?v=2&h={os.urandom(16).hex()}&name=Junk", at=A)[0] for _ in range(25)]
check("a TV whose code has been typed in keeps its place whatever else its address says afterwards",
      hA in app._tv_waiting and bool(app._tv_waiting[hA]["claim"]) and len(app._tv_waiting) == 2, list(app._tv_waiting))
check("...new names past the allowance (20 in 15 minutes for one TV address at one of this server's) are turned away, and change nothing",
      junk[:19] == [200] * 19 and set(junk[19:]) == {429} and tv(f"/api/tvsetup/wait?v=2&h={hA}", at=A)[0] == 200, junk)
n9 = os.urandom(16).hex()
st, d, _ = tv(f"/api/tvsetup/done?v=2&h={hA}&n={n9}", at=A)
check("...and the TV still gets its proof", st == 200 and d.get("proof") == mac(app.tv_key(C1), f"server|{OWN_A}|{hA}|{n9}|{d.get('sn')}"), (st, d))
# 3. (second review) one TV address has four places at most: on the server's own PC every 127.x.x.x address is the
# server's, and one program there could otherwise hold all twenty from one address
app._tv_waiting.clear()
app._tv_wait_asks.clear()
more = [app.Server((f"127.0.0.{k}", app.PORT), app.Handler) for k in (3, 4, 5)]
for m in more:
    threading.Thread(target=m.serve_forever, daemon=True).start()
got = [tv(f"/api/tvsetup/wait?v=2&h={k:032x}", source=ELSE_IP, at=f"127.0.0.{k}")[0] for k in (1, 2, 3, 4, 5)]
check(f"one address waiting at {app.TV_PLACES} of this server's addresses, and no more: the fifth is turned away, nothing changed",
      got == [200] * 4 + [429] and app.TV_PLACES == 4 and len(app._tv_waiting) == 4 and f"{ELSE_IP}|127.0.0.5:{app.PORT}" not in app._tv_wait_asks, (got, list(app._tv_waiting)))
check("...a TV at another address still gets its place, and the first address can still change the names it has",
      tv(f"/api/tvsetup/wait?v=2&h={'ab' * 16}", at=B)[0] == 200 and tv(f"/api/tvsetup/wait?v=2&h={'cd' * 16}", source=ELSE_IP, at=A)[0] == 200 and len(app._tv_waiting) == 5)
for m in more:
    m.shutdown()
# 4. the address an ask says it's meant for is read whole
bad = [tv(f"/api/tvsetup/wait?v=2&h={'ab' * 16}", at=B, meant=x)[0] for x in (OWN_B + "x", OWN_B + "0", "x" + OWN_B, OWN_B[1:])]
check("an ask meant for an address that only starts or ends like this server's: left alone", bad == [404] * 4, bad)


# 5. what the TV is refused it can still read: the TV app's page isn't this server's, so its browser wants every
# answer to say any page may read it
def allowed(path, **k):
    c = http.client.HTTPConnection(k.get("at", A), app.PORT, timeout=30, source_address=(k.get("source", TV_IP), 0))
    c.request("GET", path, headers={"Accept": "application/json;tv-to=" + k.get("meant", f"{k.get('at', A)}:{app.PORT}").replace(":", "_"), "Origin": "file://"})
    r = c.getresponse()
    body = r.read()
    c.close()
    return r.status, r.getheader("Access-Control-Allow-Origin"), b"error" in body


app._tv_wait_asks[f"{TV_IP}|{OWN_A}"] = [time.time()] * 20
said = {"not found (the new ask's name unknown)": allowed(f"/api/tvsetup/done?v=2&h={'ef' * 16}&n={'0' * 32}"),
        "not found (meant for elsewhere)": allowed(f"/api/tvsetup/wait?v=2&h={'ef' * 16}", meant=FAKE),
        "not found (an old app's other asks)": allowed("/api/tvsetup/done?id=AB2&n=" + "0" * 32),
        "too many": allowed(f"/api/tvsetup/wait?v=2&h={'ef' * 16}"),
        "taken (an old app)": allowed("/api/tvsetup/wait?id=AB2"), "ok": allowed(f"/api/tvsetup/wait?v=2&h={'ab' * 16}", at=B)}
check("the TV's asks turned away (not found, too many, taken) say any page may read them, as the ones answered do",
      [v[0] for v in said.values()] == [404, 404, 404, 429, 409, 200] and all(v[1] == "*" for v in said.values()) and all(v[2] for v in list(said.values())[:5]), said)
app._tv_waiting.clear()
app._tv_wait_asks.clear()
srv2.shutdown()
app.time = time
for k in range(app.TV_WAITING_MAX + 3):
    tv(f"/api/tvsetup/wait?v=2&h={k + 100:032x}", source=f"127.0.9.{k + 1}")
check(f"no more than {app.TV_WAITING_MAX} TVs waiting at once", len(app._tv_waiting) == app.TV_WAITING_MAX, len(app._tv_waiting))
app._tv_waiting.clear()
app._tv_wait_asks.clear()

# ---------------------------------------------------------------- the TV app itself (tizen/launcher.js)
heard = []


class Other(http.server.BaseHTTPRequestHandler):
    """Something else on the network that answers as StormAmp, and claims the TV's code is set up."""
    def do_GET(self):
        heard.append(self.path)
        body = {"ok": True, "v": 2}
        if self.path.startswith("/api/tvsetup/done"):
            body = {"proof": os.urandom(32).hex()}
        elif self.path.startswith("/api/tvsetup/ticket"):
            body = {"ticket": "from-something-else-" + "x" * 20, "sealed": os.urandom(32).hex(), "tag": os.urandom(32).hex()}
        b = json.dumps(body).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def log_message(self, *a):
        pass


other = http.server.ThreadingHTTPServer(("127.0.0.1", _isolate.free_port()), Other)
threading.Thread(target=other.serve_forever, daemon=True).start()
OTHER = f"http://127.0.0.1:{other.server_address[1]}"
p = subprocess.Popen([node, HARNESS, "launcher", OTHER, BASE], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
first = json.loads(p.stdout.readline() or "{}")
code = first.get("code") or {}
check("the TV app shows a code and a QR code to set up from a phone",
      first.get("panel") and first.get("qr") and first.get("shown") == code.get("shown") and len(code.get("secret", "")) == 6, first)
HERE_H = mac(app.tv_key(code["id"] + code["secret"]), f"wait|{OWN}")[:32]
for _ in range(50):
    if HERE_H in app._tv_waiting:
        break
    time.sleep(0.1)
check("...and says it's waiting to the StormAmp it found, by the name the code makes at that server's address", HERE_H in app._tv_waiting, list(app._tv_waiting))
wrong = code["id"] + ("2" if code["secret"][0] != "2" else "3") + code["secret"][1:]
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": wrong})
check("a mistyped code typed in on the phone: no TV is showing that, said at once", st == 404 and "No TV" in (d.get("error") or ""), (st, d))
st, d, _ = call("POST", "/api/tvsetup/claim", {"code": code["id"] + code["secret"]})
check("the right code typed in", st == 200, (st, d))
PID = d.get("id")
line = p.stdout.readline()
try:
    p.wait(timeout=10)
except subprocess.TimeoutExpired:
    p.kill()
end = json.loads(line or "{}")
href = end.get("href") or ""
check("the TV goes to this server's TV page with a ticket (not the other thing's, which also said it was set up)",
      href.startswith(BASE + "/tv.html#tvsetup=") and "from-something-else" not in href, end if not href else href.split("#")[0])
check("...the phone's told it's done", call("GET", f"/api/tvsetup/status?id={PID}")[1].get("state") == "done")
st, d, sc = call("POST", "/api/tvsetup/finish", {"ticket": href.split("#tvsetup=")[-1]}, signed=False)
check("...and the ticket's a sign-in as whoever typed the code", st == 200 and (d.get("user") or {}).get("id") == FRIEND and sc, (st, d))
check("the other thing on the network was asked (it answered as StormAmp)", any(h.startswith("/api/tvsetup/done") for h in heard), heard[:3])
check("...but never given the code, nor the answer that shows the TV has it (a ticket is never asked of it)",
      not any(code["secret"] in h.upper() or "id=" in h or "auth=" in h or "/ticket" in h for h in heard),
      [h for h in heard if code["secret"] in h.upper() or "id=" in h or "auth=" in h or "/ticket" in h][:3])
check("...and the name it was given isn't the TV's name at this server", not any(HERE_H in h for h in heard))

# ---------------------------------------------------------------- a look's late answers, and "taken" every time
# (review 2026-11-27. No network at all: the harness answers the TV app's requests itself, when the case says)
r = subprocess.run([node, HARNESS, "late"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
check("launcher.js runs with the stand-in network", r.returncode == 0, r.stderr[-800:])
try:
    L = json.loads(r.stdout or "{}")
except ValueError:
    L = {}
t = L.get("typed") or {}
check("looking: a StormAmp that answers gets a code to set up with", "Looking for StormAmp" in (L.get("looking") or "") and L.get("panel"), L)
check("Type the Address Instead, then the look ends: its message stays, and what was typed",
      t.get("msg") == t.get("msgBefore") == "Type StormAmp's address." and t.get("addr") == "http://10.9.8.50:8765" and t.get("form"), t)
check("...a StormAmp that answers after it doesn't bring the code back, and the remote isn't moved",
      t.get("panel") is False and t.get("setup") is False and t.get("moved") == 0, t)
t = L.get("typedNone") or {}
check("...the same when the look found nothing", t.get("msg") == "Type StormAmp's address." and t.get("addr") == "http://10.9.8.50:8765", t)
t = L.get("connecting") or {}
check("connecting when a look ends: no \"wasn't found\" over it", t.get("form") is False and "found" not in t.get("msg", "not found") and t.get("err") == "msg", t)
t = L.get("none") or {}
check("a look nothing newer followed still asks for the address when it finds nothing", t.get("form") and "wasn't found" in (t.get("msg") or ""), t)
t = L.get("again") or {}
check("Look Again during a look: only the newer look's answers count", t.get("setup") is False and t.get("newer") == ["http://10.9.8.9:8765"], t)
t = L.get("taken") or {}
check("something that says a code's taken whatever the code: three new codes, then no more asked of it", t.get("waits") == 4, t)
check("...and with nothing else to set up with, the address is asked for (once the look has ended, not before: the real StormAmp may be the next found)",
      t.get("form") and t.get("early") is False and t.get("setup") is False and "address" in (t.get("msg") or ""), t)
t = L.get("takenBeside") or {}
check("...beside a real StormAmp: that one's still being set up with, code showing",
      t.get("servers") == ["http://10.9.8.4:8765"] and t.get("panel") and 5 <= (t.get("waits") or 0) <= 8, t)
t = L.get("takenOnce") or {}
check("a StormAmp where another TV has the code: a new code, once, and it's still there", t.get("newCode") and t.get("servers") == 1 and t.get("waits") == 2, t)
t = L.get("oldServer") or {}
check("a StormAmp from before 30 Nov 2026 (\"Not found\" to the new ask): said to be an older version, to update it or type its address",
      t.get("form") and t.get("setup") is False and "older version" in (t.get("msg") or "") and "address" in (t.get("msg") or ""), t)
check("...asked once, and never the old way instead", t.get("waits") == 1 and t.get("oldWay") == 0, t)
t = L.get("fakeFirst") or {}
check("something that answers the search first and turns the TV away: the look goes on, and the StormAmp found after it is set up with, same code",
      t.get("early") is False and t.get("panel") and t.get("servers") == ["http://10.9.8.20:8765"] and t.get("form") is False and t.get("sameCode"), t)
t = L.get("names") or {}
check("each StormAmp found is told a different name for the TV, and no part of the code", t.get("urls") == 2 and t.get("differ") == 2 and t.get("code") is False, t)
t = L.get("moved") or {}
check("the TV app: an answer that came from another address than the one asked (it was sent on by a redirect) is no answer",
      t.get("findCounted") is False and (t.get("ok") or [[0, 1]])[0] == ["http://10.9.8.4:8765", False], t)
check("...one straight from the address asked counts, however what follows the \"?\" is written back",
      (t.get("ok") or [])[1:] == [["http://10.9.8.5:8765", True], ["http://10.9.8.6:8765", True]], t.get("ok"))
check("...and every ask says which address it's meant for, in a header that goes with it wherever it's sent on",
      t.get("accept") and all(a[1] == "application/json;tv-to=" + a[0][7:].replace(":", "_") for a in t["accept"]), t.get("accept"))
t = L.get("hint") or {}
NEW = "Typed the code"
check("the TV's small print: the usual words for a code's first two minutes, then what to do if the phone won't take it",
      t.get("first") == t.get("before") == "No box?" and NEW in (t.get("after") or ""), t)
check("...and a new code has the usual words back, for two minutes of its own",
      t.get("newCode") == t.get("newCodeSoon") == "No box?" and NEW in (t.get("newCodeLater") or ""), t)

other.shutdown()
srv.shutdown()
print(f"\n{'all good' if not fails else f'{fails} failed'}")
sys.exit(1 if fails else 0)
