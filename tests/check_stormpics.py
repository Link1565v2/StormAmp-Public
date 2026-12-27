"""Offline: Thunderstorm's own pictures (stormpics.py, aihelp.py and their routes in app.py), with made-up pictures
made by ffmpeg here, a stand-in for the AI services and a throwaway data folder. No real AI keys, no Plex.

- uploads: only real JPEG/PNG/WebP/GIF, converted to two WebP sizes with no EXIF/GPS, turned upright, size limits
- the list: rename, reorder, strike points cleaned, replace keeps points only for the same shape, delete
- the files: served only to someone signed in, only current ones
- owner only: uploading, editing, the AI helper; a friend sees the list but changes nothing
- the AI helper: key kept protected and never sent back, each provider's request shape, answers made safe
- the WebRTC go-between: per person, sizes capped, waits wake on a message, API keys refused

    python -I tests\\check_stormpics.py
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import aihelp  # noqa: E402
import auth as auth_mod  # noqa: E402
import stormpics  # noqa: E402
from auth import OWNER, Auth, Users  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


def raises(fn, status=None):
    try:
        fn()
    except (stormpics.PicError, aihelp.AiError) as e:
        return status is None or e.status == status
    return False


FF = stormpics._ff("ffmpeg")


def make(fmt, w, h, extra=()):
    """A made-up picture: a dark sky over hills, in fmt (mjpeg/png/gif/webp)."""
    ext = {"mjpeg": "jpg", "png": "png", "gif": "gif", "libwebp": "webp"}[fmt]
    with tempfile.TemporaryDirectory() as d:
        out = os.path.join(d, "p." + ext)
        subprocess.run([FF, "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c=0x203050:size={w}x{h}",
                        "-vf", "geq=lum='if(lt(Y\\,H*0.45+H*0.12*sin(X/W*12.566))\\,90\\,25)':cb=140:cr=120",
                        "-frames:v", "1", *extra, "-c:v", fmt, out], check=True, capture_output=True)
        return open(out, "rb").read()


def with_exif_orientation(jpeg, o):
    """The JPEG with an EXIF block saying orientation o (and a made-up GPS tag the output must not keep)."""
    ifd = (b"MM\x00\x2a\x00\x00\x00\x08" + (2).to_bytes(2, "big") +
           b"\x01\x12\x00\x03\x00\x00\x00\x01" + o.to_bytes(2, "big") + b"\x00\x00" +
           b"\x88\x25\x00\x04\x00\x00\x00\x01\x00\x00\x00\x00" + b"\x00\x00\x00\x00")
    body = b"Exif\x00\x00" + ifd
    app1 = b"\xff\xe1" + (len(body) + 2).to_bytes(2, "big") + body
    return jpeg[:2] + app1 + jpeg[2:]


def webp_size(b):
    """Width, height of a WebP (VP8 / VP8L / VP8X)."""
    c = b[12:16]
    if c == b"VP8X":
        return 1 + int.from_bytes(b[24:27], "little"), 1 + int.from_bytes(b[27:30], "little")
    if c == b"VP8L":
        v = int.from_bytes(b[21:25], "little")
        return (v & 0x3FFF) + 1, ((v >> 14) & 0x3FFF) + 1
    return int.from_bytes(b[26:28], "little") & 0x3FFF, int.from_bytes(b[28:30], "little") & 0x3FFF


def jpeg_width(b):
    i = 2
    while i + 9 < len(b) and b[i] == 0xFF:
        m, n = b[i + 1], int.from_bytes(b[i + 2:i + 4], "big")
        if 0xC0 <= m <= 0xCF and m not in (0xC4, 0xC8, 0xCC):
            return int.from_bytes(b[i + 7:i + 9], "big")
        i += 2 + n
    return 0


# ---------------------------------------------------------------- converting
jpg = make("mjpeg", 3000, 2000)
big, small, w, h = stormpics.convert(jpg)
check("JPEG: converted to WebP in two sizes", big[:4] == b"RIFF" and big[8:12] == b"WEBP" and small[8:12] == b"WEBP")
check("...big fits 1920x1440, small fits 960x720, shape kept", webp_size(big) == (1920, 1280) and webp_size(small) == (960, 640), (webp_size(big), webp_size(small)))
check("...and the size it says is the picture's", (w, h) == (1920, 1280), (w, h))
check("PNG, GIF and WebP taken too",
      all(stormpics.convert(make(f, 800, 600))[2:] == (800, 600) for f in ("png", "gif", "libwebp")))
tall = with_exif_orientation(make("mjpeg", 1200, 800), 6)
check("EXIF orientation read", stormpics.jpeg_orientation(tall) == 6)
b2, _, w2, h2 = stormpics.convert(tall)
check("...and the picture turned upright, once", (w2, h2) == (800, 1200) and webp_size(b2) == (800, 1200), (w2, h2))
check("...with no EXIF, XMP or GPS left in it", b"EXIF" not in b2 and b"Exif" not in b2 and b"XMP " not in b2)
check("SVG refused", raises(lambda: stormpics.convert(b'<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 400))
check("a script dressed as a GIF refused", raises(lambda: stormpics.convert(b"GIF89a<script>alert(1)</script>" + b" " * 300)))
check("a JPEG start with junk after refused", raises(lambda: stormpics.convert(b"\xff\xd8\xff\xe0" + os.urandom(4000))))
check("too small refused", raises(lambda: stormpics.convert(make("png", 120, 90)), 400))
check("nothing refused", raises(lambda: stormpics.convert(b""), 400))

# ---------------------------------------------------------------- cleaning what's sent
check("names: trimmed, control characters out; too long refused (the box keeps it)", stormpics.clean_name("  My\x00 Hills\n ") == "My Hills" and raises(lambda: stormpics.clean_name("x" * 200), 400))
s = stormpics.clean_sites([[10, 5, 12, 40], [-5, 200, 3.14159, 4]])
check("strike points: kept to 0-100, one decimal", s == [[10, 5, 12, 40], [0, 100, 3.1, 4]], s)
check("...not four numbers, or over 24: refused", raises(lambda: stormpics.clean_sites([[1, 2, 3]]), 400) and
      raises(lambda: stormpics.clean_sites([[1, 2, "x", 4]]), 400) and raises(lambda: stormpics.clean_sites([[1, 1, 2, 2]] * 25), 400))

# ---------------------------------------------------------------- the list (Pics)
with tempfile.TemporaryDirectory() as d:
    P = stormpics.Pics(d)
    check("nothing kept until there's a picture (no folder made)", not os.path.exists(os.path.join(d, "storm-custom")) and P.listing()["pics"] == [])
    a = P.add(jpg, "  Hills ")
    b = P.add(make("png", 1000, 1000), "Square")
    check("added, with names; one with no name refused", a["name"] == "Hills" and b["name"] == "Square" and raises(lambda: P.add(jpg, " "), 400))
    check("its URLs carry its version", a["file"] == f"/stormpics/{a['id']}-{a['v']}.webp" and a["small"].endswith("-s.webp"))
    check("the files are there", P.file(a["file"].split("/")[-1]) and P.file(a["small"].split("/")[-1]))
    check("a made-up or old name isn't served", P.file("0123456789-0123456789.webp") is None and P.file("../custom.json") is None and P.file(a["id"] + ".webp") is None)
    e = P.edit(a["id"], {"name": "Big Hills", "sites": [[20, 5, 22, 40]], "plain": False, "keep": [10, 90]})
    check("edited: name, points, framing", e["name"] == "Big Hills" and e["sites"] == [[20, 5, 22, 40]] and not e["plain"] and e["keep"] == [10, 90], e)
    P.order([b["id"], a["id"]])
    check("reordered", [x["id"] for x in P.listing()["pics"]] == [b["id"], a["id"]])
    old = a["file"].split("/")[-1]
    r = P.replace(a["id"], make("mjpeg", 1500, 1000))
    check("replaced with the same shape: points kept, new version, old files gone",
          r["kept"] and r["sites"] == [[20, 5, 22, 40]] and r["v"] != a["v"] and P.file(old) is None, r)
    r = P.replace(a["id"], make("mjpeg", 800, 1200))
    check("replaced with another shape: points dropped", not r["kept"] and r["sites"] == [] and r["plain"], r)
    check("kept after a restart", [x["name"] for x in stormpics.Pics(d).listing()["pics"]] == [b["name"], "Big Hills"])
    P.delete(b["id"])
    check("deleted, files and all", len(P.listing()["pics"]) == 1 and not any(f.startswith(b["id"]) for f in os.listdir(os.path.join(d, "storm-custom"))))
    check("unknown picture: 404", raises(lambda: P.edit("0000000000", {"name": "x"}), 404) and raises(lambda: P.delete("nope"), 404))
    keep, stormpics.MAX_PICS = stormpics.MAX_PICS, 1
    check("no more than MAX_PICS", raises(lambda: P.add(jpg, "one too many"), 400))
    stormpics.MAX_PICS = keep

# ---------------------------------------------------------------- AI answers made safe
ok = stormpics.ai_sites('Sure! ```json\n{"strikes":[{"cloud":[30,5],"ground":[31,40]},{"cloud":[-10,500],"ground":["x",2]},{"cloud":[70,5],"ground":[69,45]}]}\n```')
check("AI answer: JSON found inside chatter, bad points left out, kept to 0-100", ok == [[30, 5, 31, 40], [70, 5, 69, 45]], ok)
check("AI answer that isn't JSON: an error, not a crash", raises(lambda: stormpics.ai_sites("I can't see any lightning here")))

# ---------------------------------------------------------------- the go-between (Rtc)
R = stormpics.Rtc()
R.host("u1", {"id": "pcpcpc1", "name": "Office PC", "count": 3, "ver": "v1"})
check("a host is listed for its own person only", [h["name"] for h in R.listing("u1")["hosts"]] == ["Office PC"] and R.listing("u2")["hosts"] == [])
check("bad device ids refused", raises(lambda: R.host("u1", {"id": "../x"}), 400) and raises(lambda: R.inbox("u1", "a b", 0, 0), 400))
check("a message too big refused", raises(lambda: R.send("u1", {"from": "phone01", "to": "pcpcpc1", "msg": "x" * 70000}), 413))
got = {}
t = threading.Thread(target=lambda: got.update(R.inbox("u1", "pcpcpc1", 0, 5)))
t0 = time.time()
t.start()
time.sleep(0.3)
R.send("u1", {"from": "phone01", "to": "pcpcpc1", "msg": {"t": "offer", "sdp": "v=0"}})
t.join(6)
check("a wait wakes as soon as a message comes", got.get("msgs") and got["msgs"][0]["msg"]["t"] == "offer" and time.time() - t0 < 2, got)
check("another person never sees it", R.inbox("u2", "pcpcpc1", 0, 0)["msgs"] == [])
R.hosts["u1"]["pcpcpc1"]["at"] -= 200
check("a host not heard from goes", R.listing("u1")["hosts"] == [])


# ---------------------------------------------------------------- the AI helper, against stand-ins
SEEN = []


class FakeAI(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):                       # (the services' lists of models)
        SEEN.append((self.path, dict(self.headers), None))
        out = LISTED.get(self.path.strip("/").split("/")[0].split("?")[0])
        b = json.dumps(out or {"error": {"message": "List is down"}}).encode()
        self.send_response(200 if out else 503)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(n) or b"{}")
        SEEN.append((self.path, dict(self.headers), body))
        said = json.dumps({"strikes": [{"cloud": [40, 5], "ground": [41, 30]}]})
        if "What colour" in json.dumps(body):
            said = '{"colour": "%s"}' % ("blue" if "blind" in json.dumps(body) + self.path else "red")
        if self.headers.get("Authorization") == "Bearer bad-key":
            out, code = {"error": {"message": "Incorrect API key"}}, 401
        elif "/openai" in self.path:
            out, code = {"choices": [{"message": {"content": said}}]}, 200
        elif "/anthropic" in self.path:
            out, code = {"content": [{"type": "text", "text": said}]}, 200
        elif "/gemini" in self.path:
            out, code = {"candidates": [{"content": {"parts": [{"text": said}]}}]}, 200
        else:
            out, code = {"message": {"content": said}}, 200
        b = json.dumps(out).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)


LISTED = {}
fake = ThreadingHTTPServer(("127.0.0.1", 0), FakeAI)
threading.Thread(target=fake.serve_forever, daemon=True).start()
FB = f"http://127.0.0.1:{fake.server_address[1]}"
was_urls = dict(aihelp.URLS)
aihelp.URLS.update({"openai": FB + "/openai", "anthropic": FB + "/anthropic", "gemini": FB + "/gemini/{model}"})
aihelp.LISTS.update({"openai": FB + "/lopenai", "anthropic": FB + "/lanthropic", "gemini": FB + "/lgemini"})

with tempfile.TemporaryDirectory() as d:
    A = aihelp.AiHelper(d)
    check("not set up: not ready", not A.status()["ready"])
    A.save({"provider": "openai", "key": "sk-test-not-real-123", "model": "", "strikes": True})
    st = A.status()
    raw = open(os.path.join(d, "aihelper.json"), encoding="utf-8").read()
    check("set up: ready, and the key never in what's sent back", st["ready"] and "sk-test-not-real-123" not in json.dumps(st), st)
    check("...nor kept as plain text", "sk-test-not-real-123" not in raw)
    A.save({"provider": "openai", "key": "", "strikes": True})
    A.save({"provider": "gemini", "key": "", "model": ""})
    check("another service picked with no key: the first one's key is dropped, never sent to it", not A.status()["hasKey"] and not A.ready())
    A.save({"provider": "gemini", "key": "test-key-gemini", "model": aihelp.PROVIDERS["gemini"]["model"], "strikes": True})
    was = A.cfg["model"]
    A.save({"provider": "gemini", "key": "", "model": "gemini-3.8-flash", "strikes": True})
    check("the usual model isn't kept by name (an update can move it on); another one is", was == "" and A.cfg["model"] == "gemini-3.8-flash", (was, A.cfg["model"]))
    A.save({"provider": "openai", "key": "test-key-openai", "strikes": True})
    A.save({"provider": "openai", "key": "", "strikes": True})
    check("saving with an empty key keeps the one saved", aihelp.AiHelper(d).status()["ready"])
    for prov in ("openai", "anthropic", "gemini"):
        A.save({"provider": prov, "key": "test-key-" + prov, "strikes": True})
        SEEN.clear()
        text = A.ask("prompt", b"\xff\xd8fakejpeg", True)
        path, hd, body = SEEN[-1]
        hd = {k.lower(): v for k, v in hd.items()}
        shape = {"openai": hd.get("authorization") == "Bearer test-key-openai" and body["messages"][0]["content"][1]["image_url"]["url"].startswith("data:image/jpeg;base64,"),
                 "anthropic": hd.get("x-api-key") == "test-key-anthropic" and hd.get("anthropic-version") and body["messages"][0]["content"][0]["type"] == "image",
                 "gemini": hd.get("x-goog-api-key") == "test-key-gemini" and "key=" not in path and body["contents"][0]["parts"][0]["inline_data"]["mime_type"] == "image/jpeg"}[prov]
        check(f"{prov}: asked in its own shape, the key in a header (never the address)", shape and json.loads(text)["strikes"], (path, body if not shape else ""))
    port = fake.server_address[1]
    A.save({"provider": "ollama", "scheme": "http", "host": "127.0.0.1", "port": str(port), "model": "qwen2.5vl", "strikes": True})
    SEEN.clear()
    A.ask("prompt", b"\xff\xd8fakejpeg", True)
    check("ollama: on the address given, no key, picture as images[]", SEEN and SEEN[-1][0] == "/api/chat" and SEEN[-1][2]["messages"][0]["images"] and SEEN[-1][2]["stream"] is False, SEEN[-1:])
    check("ollama: an address with a path or odd characters refused", raises(lambda: A.save({"provider": "ollama", "host": "x/../etc"}), 400) and
      raises(lambda: A.save({"provider": "ollama", "host": "pc", "port": "99999"}), 400))
    check("an unknown provider refused", raises(lambda: A.save({"provider": "skynet", "key": "x"}), 400))
    A.save({"provider": "openai", "key": "bad-key", "strikes": True})
    try:
        A.test()
        said = ""
    except aihelp.AiError as e:
        said = str(e)
    check("a refused key: the service's own words passed on", "Incorrect API key" in said, said)
    A.forget()
    check("forget: the key is gone", not A.status()["ready"] and "bad-key" not in open(os.path.join(d, "aihelper.json"), encoding="utf-8").read() if os.path.exists(os.path.join(d, "aihelper.json")) else True)

# ---- the services' models, and the daily look for the one in use (27 Dec 2026)
def day(n):
    return time.strftime("%Y-%m-%d", time.localtime(time.time() + n * 86400))


def oai(*ids):
    return {"object": "list", "data": [{"id": i, "object": "model", "created": 1, "owned_by": "openai", "shutdown_date": d} for i, d in ids]}


def gem(*ids):
    return {"models": [{"name": "models/" + i, "displayName": i.title(), "supportedGenerationMethods": [m]} for i, m in ids]}


GC = "generateContent"
with tempfile.TemporaryDirectory() as d:
    A = aihelp.AiHelper(d)
    LISTED["lopenai"] = oai(("gpt-6-luna", None), ("gpt-6-luna-2026-08-01", None), ("gpt-5-mini", day(-3)), ("gpt-6.1-terra", None), ("gpt-image-2", None),
                            ("text-embedding-3", None), ("gpt-6-realtime", None), ("whisper-1", None))
    check("no key: the list says to enter one", raises(lambda: A.models({"provider": "openai"}), 400))
    SEEN.clear()
    got = [m["id"] for m in A.models({"provider": "openai", "key": "typed-not-saved"})]
    check("OpenAI's list: newest first, only what may read a picture, dated copies left out", got == ["gpt-6.1-terra", "gpt-6-luna", "gpt-5-mini"], got)
    check("...asked with the typed key in a header, and nothing saved", SEEN[-1][1].get("Authorization") == "Bearer typed-not-saved" and "typed" not in SEEN[-1][0] and not A.status()["hasKey"])
    A.save({"provider": "openai", "key": "test-key-openai", "model": ""})
    SEEN.clear()
    check("the saved key isn't sent to another service", raises(lambda: A.models({"provider": "gemini"}), 400) and not SEEN)
    LISTED["lgemini"] = gem(("gemini-3.5-flash-lite", GC), ("gemini-3.8-flash", GC), ("gemini-embedding-2", "embedContent"), ("gemini-3.8-flash-tts", GC), ("gemini-flash-latest", GC))
    got = [m["id"] for m in A.models({"provider": "gemini", "key": "k"})]
    check("Google's list", got == ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-flash-latest"], got)
    LISTED["lanthropic"] = {"data": [
        {"id": "claude-sonnet-5-6", "display_name": "Claude Sonnet 5.6", "lifecycle": "active", "retires_at": "2027-12-21T00:00:00Z", "capabilities": {"image_input": {"supported": True}}},
        {"id": "claude-sonnet-5", "display_name": "Claude Sonnet 5", "lifecycle": "deprecated", "retires_at": day(30) + "T00:00:00Z", "capabilities": {"image_input": {"supported": True}}},
        {"id": "claude-blind-1", "display_name": "No Eyes", "lifecycle": "active", "capabilities": {"image_input": {"supported": False}}}]}
    got = [(m["id"], m["retires"]) for m in A.models({"provider": "anthropic", "key": "k"})]
    check("Anthropic's list: no eyes left out, a date only for one being retired", got == [("claude-sonnet-5-6", ""), ("claude-sonnet-5", day(30))], got)

    check("a look is due once it's set up", A.due())
    w = A.check()["watch"]
    check("still offered: nothing to tell", w["state"] == "ok" and not w["to"] and A.note() is None and not A.due(), w)
    A.save({"provider": "anthropic", "key": "k", "model": "claude-sonnet-5"})
    w = A.check()["watch"]
    n = A.note()
    check("retiring: told ahead, with the newest of its kind", w["state"] == "soon" and w["to"] == "claude-sonnet-5-6" and "retires claude-sonnet-5 on" in n["text"], (w, n))
    at = n["at"]
    A.cfg["watch"]["since"] = at - 5000
    A.check()
    check("...once: the next day's look isn't a new message", A.note()["id"] == n["id"] and A.note()["at"] == at - 5000)
    A.seen()
    A.check()
    check("...and cleared stays cleared", A.note() is None and A.status()["watch"]["state"] == "soon")
    LISTED["lanthropic"]["data"] = LISTED["lanthropic"]["data"][:1]
    A.check()
    check("gone after all: told again", "claude-sonnet-5 isn't on the list" in (A.note() or {}).get("text", ""), A.note())

    keep = LISTED.pop("lanthropic")
    was = A.cfg["watch"]["state"]
    w = A.check()["watch"]
    check("the list not answering: never taken as gone, tried again sooner", w["error"] and w["state"] == was and aihelp.RETRY < aihelp.CHECK_EVERY, w)
    LISTED["lanthropic"] = {"data": []}
    A.save({"provider": "anthropic", "key": "", "model": "claude-sonnet-5-6"})
    check("...nor an empty list", A.check()["watch"]["state"] == "" and A.note() is None, A.status()["watch"])

    LISTED["lgemini"] = gem(("gemini-4-flash-lite", GC), ("gemini-3.8-flash", GC))
    A.save({"provider": "gemini", "key": "k", "model": "gemini-3.5-flash-lite", "auto": False})
    w = A.check()["watch"]
    check("Tell Me: said, not switched", w["state"] == "gone" and w["to"] == "gemini-4-flash-lite" and A.cfg["model"] == "", w)
    A.save({"provider": "gemini", "key": "", "model": "", "auto": True})
    SEEN.clear()
    w = A.check()["watch"]
    check("Switch For Me: to the newest of the same kind, after a test picture", A.cfg["model"] == "gemini-4-flash-lite" and w["moved"]
          and any(x[2] and "inline_data" in json.dumps(x[2]) and "gemini-4-flash-lite" in x[0] for x in SEEN), (A.cfg["model"], w))
    n = A.note()
    check("...and told", n and n["moved"] and "switched from gemini-3.5-flash-lite to gemini-4-flash-lite" in n["text"], n)
    A.seen()
    A.check()
    check("...once", A.note() is None and A.status()["watch"]["state"] == "ok", A.note())
    LISTED["lgemini"] = gem(("gemini-blind-2", GC),)
    A.save({"provider": "gemini", "key": "", "model": "gemini-blind-1", "auto": True})
    w = A.check()["watch"]
    check("one that doesn't see the test picture isn't switched to", A.cfg["model"] == "gemini-blind-1" and "didn't see the test picture" in w["error"], w)

    LISTED["lopenai"] = oai(("gpt-5-luna", day(20)), ("gpt-6-luna", None))
    A.save({"provider": "openai", "key": "k", "model": "gpt-5-luna", "auto": True})
    A.check()
    early = A.cfg["model"]
    LISTED["lopenai"]["data"][0]["shutdown_date"] = day(4)
    A.check()
    check("Switch For Me waits until a week before the date", early == "gpt-5-luna" and A.cfg["model"] == "" and A.note()["moved"], (early, A.cfg["model"]))
    LISTED["api"] = {"models": [{"name": "qwen2.5vl:latest"}, {"name": "nomic-embed-text"}]}
    A.save({"provider": "ollama", "host": "127.0.0.1", "port": str(fake.server_address[1]), "model": "qwen2.5vl"})
    w = A.check()["watch"]
    check("Ollama: the name without :latest is the same one; embedders left out", w["state"] == "ok" and [m["id"] for m in A.models()] == ["qwen2.5vl:latest"], w)
    check("kept after a restart", aihelp.AiHelper(d).status()["watch"]["state"] == "ok")
check("newest: a version above a date in a name", aihelp.version("gpt-6.1-x") > aihelp.version("gpt-6-x-2026-08-01") and aihelp.family("claude-sonnet-5-6") == ("claude", "sonnet"))

# ---------------------------------------------------------------- the routes (app.py)
BASE = ""


def call(path, body=None, cookie=None, key=None, raw=None, ctype="application/json"):
    h = {"X-PPE": "1"}
    if cookie:
        h["Cookie"] = f"{auth_mod.COOKIE}={cookie}"
    if key:
        h["Authorization"] = "Bearer " + key
    data = None
    if raw is not None:
        data, h["Content-Type"] = raw, "image/jpeg"
    elif body is not None:
        data, h["Content-Type"] = json.dumps(body).encode(), ctype
    req = urllib.request.Request(BASE + path, data=data, headers=h, method="POST" if data is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            b = r.read()
            return r.status, (json.loads(b) if r.headers.get("Content-Type", "").startswith("application/json") else (b, dict(r.headers)))
    except urllib.error.HTTPError as e:
        b = e.read()
        try:
            return e.code, json.loads(b or b"null")
        except ValueError:
            return e.code, b


with tempfile.TemporaryDirectory() as d:
    app.auth = Auth(os.path.join(d, "settings.json"))
    app.users = Users(os.path.join(d, "users.json"))
    app.LAN = True
    app.storm_pics = stormpics.Pics(d)
    app.ai_helper = aihelp.AiHelper(d)
    app.storm_rtc = stormpics.Rtc()
    app.plex = type("FakePlex", (), {"_token": "x", "as_user": lambda self, t: self})()   # (never asked anything here)
    FRIEND = "plex:77"
    app.users.save(FRIEND, "Test Friend", None, "friend-token")
    app._checked[FRIEND] = time.time() + 10 ** 6
    srv = _isolate.serve(app)
    BASE = f"http://127.0.0.1:{app.PORT}"
    me, fr = app.auth.new_session(OWNER), app.auth.new_session(FRIEND)

    st, r = call("/api/stormpics/upload?name=Hills", raw=jpg, cookie=me)
    check("owner uploads", st == 200 and r.get("name") == "Hills", (st, r))
    pid, f = r.get("id"), (r.get("file") or "")
    check("a friend can't upload", call("/api/stormpics/upload?name=X", raw=jpg, cookie=fr)[0] == 403)
    check("signed out can't either", call("/api/stormpics/upload?name=X", raw=jpg)[0] == 401)
    check("an SVG upload refused with a reason", call("/api/stormpics/upload?name=X", raw=b"<svg></svg>" + b" " * 100, cookie=me)[0] == 400)
    st, r = call("/api/stormpics", cookie=fr)
    check("a friend sees the list", st == 200 and [p["name"] for p in r["pics"]] == ["Hills"], (st, r))
    st, r = call(f, cookie=fr)
    check("the picture served to someone signed in, kept for good", st == 200 and r[0][8:12] == b"WEBP" and "immutable" in r[1].get("Cache-Control", ""), st)
    check("...never to someone signed out", call(f)[0] == 401)
    check("...and an unknown one is 404", call("/stormpics/0123456789-0123456789.webp", cookie=me)[0] == 404)
    check("a friend can't edit, reorder or delete", all(call(p, b, cookie=fr)[0] == 403 for p, b in
          [("/api/stormpics/edit", {"id": pid, "name": "x"}), ("/api/stormpics/order", {"ids": [pid]}), ("/api/stormpics/delete", {"id": pid})]))
    st, r = call("/api/stormpics/edit", {"id": pid, "sites": [[30, 5, 31, 40]], "plain": False}, cookie=me)
    check("owner edits the points", st == 200 and r["sites"] == [[30, 5, 31, 40]], (st, r))

    check("AI helper settings: owner only", call("/api/aihelper", cookie=fr)[0] == 403 and call("/api/aihelper", {"provider": "openai"}, cookie=fr)[0] == 403)
    st, r = call("/api/aihelper", {"provider": "openai", "key": "sk-route-test-key", "strikes": False}, cookie=me)
    check("owner saves it; the key isn't sent back", st == 200 and "sk-route-test-key" not in json.dumps(r), (st, r))
    st, r = call("/api/stormpics/ai", {"id": pid}, cookie=me)
    check("Ask AI while its switch is off: refused, saying where to switch it on", st == 400 and "AI Helper" in r.get("error", ""), (st, r))
    app.activity_for = lambda uid: {}          # (what's playing asks Plex: not here)
    app.reading = None
    LISTED["lopenai"] = oai(("gpt-6-luna", day(20)),)
    check("AI models: owner only", all(call("/api/aihelper/" + x, {}, cookie=fr)[0] == 403 for x in ("models", "check", "switch", "seen")))
    st, r = call("/api/aihelper/models", {"provider": "openai"}, cookie=me)
    check("owner gets the list", st == 200 and [m["id"] for m in r["models"]] == ["gpt-6-luna"], (st, r))
    st, r = call("/api/aihelper/check", {}, cookie=me)
    check("owner's Activity has the message, a friend's doesn't", r["watch"]["state"] == "soon" and call("/api/activity", cookie=me)[1].get("aiNote")
          and "aiNote" not in call("/api/activity", cookie=fr)[1], r)
    mineN = [j for j in app.notify_jobs(app.OWNER, app.jobs_snapshot()) if j["kind"] == "aihelper"]
    check("...and the owner's phone's list", len(mineN) == 1 and "aihelper" not in app.notify_kinds("plex:9"), mineN)
    st, r = call("/api/aihelper/seen", {}, cookie=me)
    check("cleared", st == 200 and "aiNote" in call("/api/activity", cookie=me)[1] and not call("/api/activity", cookie=me)[1]["aiNote"])
    call("/api/aihelper", {"provider": "openai", "key": "", "strikes": True}, cookie=me)
    SEEN.clear()
    st, r = call("/api/stormpics/ai", {"id": pid}, cookie=me)
    sent = SEEN[-1][2]["messages"][0]["content"][1]["image_url"]["url"] if SEEN else ""
    import base64
    jp = base64.b64decode(sent.split(",", 1)[1]) if sent else b""
    check("Ask AI: points back from the stand-in", st == 200 and r.get("sites") == [[40, 5, 41, 30]], (st, r))
    check("...having sent a JPEG copy no wider than 1024", jp[:2] == b"\xff\xd8" and 0 < jpeg_width(jp) <= 1024, jpeg_width(jp))
    check("a friend can't Ask AI", call("/api/stormpics/ai", {"id": pid}, cookie=fr)[0] == 403)

    st, _ = call("/api/stormpics/rtc/host", {"id": "pcpcpc1", "name": "PC", "count": 1, "ver": "a"}, cookie=fr)
    check("a friend's PC offers to the friend only", st == 200 and call("/api/stormpics/rtc/hosts", cookie=fr)[1]["hosts"] and not call("/api/stormpics/rtc/hosts", cookie=me)[1]["hosts"])
    k = app.auth.new_api_key(OWNER, "HA", "control")
    _ak = call("/api/stormpics/rtc/hosts", key=k)
    check("API keys can't use the go-between", _ak[0] in (401, 403), _ak)

    st, r = call("/api/stormpics/delete", {"id": pid}, cookie=me)
    check("owner deletes; its file is gone", st == 200 and r["pics"] == [] and call(f, cookie=me)[0] == 404, (st, r))
    srv.shutdown()

# ---------------------------------------------------------------- the web side, by its words
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sw = open(os.path.join(here, "static", "sw.js"), encoding="utf-8").read()
check("sw.js: the pages' scripts in the shell, pictures kept in their own cache",
      '"/stormpics.js"' in sw and '"/stormpicsui.js"' in sw and 'PICS = "ppe-stormpics"' in sw)
cs = open(os.path.join(here, "windows", "StormAmpPlayer", "StormPics.cs"), encoding="utf-8").read()
check("Windows app: only bare names in the linked folder are served", 'name.Contains("..")' in cs and "GetInvalidFileNameChars" in cs and "GetDirectoryName(full)" in cs)
aihelp.URLS.clear()
aihelp.URLS.update(was_urls)
fake.shutdown()

# the Windows app: a bridge call only reaches the page when MainForm.cs Inject names it (27 Dec 2026: none of these were)
pc = os.path.join(here, "windows", "StormAmpPlayer")
bridge = open(os.path.join(pc, "Bridge.cs"), encoding="utf-8").read()
inject = open(os.path.join(pc, "MainForm.cs"), encoding="utf-8").read().split("static string Inject(", 1)[1].split("Object.freeze(o)", 1)[0]
calls = re.findall(r"^    public \w+\?? (\w+)\(", bridge, re.M)
missing = [c for c in calls if f'"{c}"' not in inject]
check("Windows app: every call the bridge has is given to the page", len(calls) > 20 and not missing, missing)

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
