"""Thunderstorm's own pictures (26 Dec 2026, the user's): the owner's Custom pictures, kept on the server.

The owner uploads a picture (Settings › Visualisers › Thunderstorm › Your Pictures). The server checks it is
really a JPEG, PNG, WebP or GIF (by its first bytes, never its name: no SVG, nothing with script in it), no
bigger than MAX_BYTES and MAX_SIDE, then has the bundled ffmpeg (mvmove.tool) make two WebP copies of it: one
fitting BIG (what the visualiser shows) and one fitting SMALL (TVs and weak devices, vizqual's lighter way).
Making them anew drops everything else the file carried (EXIF, GPS, comments); the upload itself isn't kept.

Each picture has the built-in pictures' strike places (vizscene.js VIZ_STORM_PIC: `sites`, [from x, y, to x, y]
in percent of the picture), its framing (`keep`, `fx`) and `plain` (no places: bolts anywhere, top to bottom).
The page guesses the places (stormpics.js) and the owner moves them; or the AI helper suggests them (aihelp.py).

Kept in <data>/storm-custom/: custom.json and the WebP files, named <id>-<v>.webp and <id>-<v>-s.webp, where v
changes with the picture, so a browser may keep each one for good (a replaced one is a new name).

Also here: Rtc, the go-between for the Windows app's linked folder (stormpics.js): a person's devices find the
Windows app and swap the few messages a WebRTC link needs to start. Pictures never come through here: once
linked, they go straight between the devices on the home network. Nothing of it is written to disk.
"""
import collections
import hashlib
import json
import os
import re
import secrets
import shutil
import struct
import subprocess
import tempfile
import threading
import time

import jsonstore
import mvmove

MAX_BYTES = 25 * 1024 * 1024        # an upload
MAX_PICS = 40
MAX_SIDE = 12000                    # either side, in pixels
MAX_PIXELS = 100_000_000
MIN_SIDE = 200
BIG = (1920, 1440)
SMALL = (960, 720)
NAME_MAX = 60
MAX_SITES = 24
TIMEOUT = 90                        # seconds ffmpeg may take over one picture

_ID = re.compile(r"[0-9a-f]{10}")
_FILE = re.compile(r"([0-9a-f]{10})-([0-9a-f]{10})(-s)?\.webp")


class PicError(Exception):
    def __init__(self, status, msg):
        super().__init__(msg)
        self.status = status


def kind_of(data):
    """The picture's real kind from its first bytes ("jpeg", "png", "webp", "gif"), or None."""
    if data[:3] == b"\xff\xd8\xff":
        return "jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    return None


# ffmpeg's reader for each: only that kind, so a file that only starts like one is refused by it
_DEMUX = {"jpeg": "jpeg_pipe", "png": "png_pipe", "webp": "webp_pipe", "gif": "gif"}


def jpeg_orientation(data):
    """A JPEG's EXIF orientation (1-8; 1 when it has none). Phones save upright photos sideways with this set."""
    try:
        i = 2
        while i + 4 <= len(data) and data[i] == 0xFF:
            marker, size = data[i + 1], struct.unpack(">H", data[i + 2:i + 4])[0]
            if marker == 0xDA:                      # (the picture itself: no EXIF after this)
                break
            if marker == 0xE1 and data[i + 4:i + 10] == b"Exif\0\0":
                t = data[i + 10:i + 2 + size]
                le = t[:2] == b"II"
                u16 = lambda o: struct.unpack("<H" if le else ">H", t[o:o + 2])[0]
                u32 = lambda o: struct.unpack("<I" if le else ">I", t[o:o + 4])[0]
                ifd = u32(4)
                for n in range(u16(ifd)):
                    e = ifd + 2 + n * 12
                    if u16(e) == 0x0112:
                        v = u16(e + 8)
                        return v if 1 <= v <= 8 else 1
                break
            i += 2 + size
    except (struct.error, IndexError):
        pass
    return 1


# ffmpeg filters putting each orientation upright
_UPRIGHT = {2: "hflip", 3: "hflip,vflip", 4: "vflip", 5: "transpose=0", 6: "transpose=1", 7: "transpose=3", 8: "transpose=2"}


def _ff(name):
    exe = mvmove.tool(name)
    if not exe:
        raise PicError(503, "ffmpeg isn't on the StormAmp server, so pictures can't be converted")
    return exe


def _run(args, what):
    try:
        r = subprocess.run(args, capture_output=True, timeout=TIMEOUT,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired:
        raise PicError(400, f"That picture took too long to {what}") from None
    except OSError as e:
        raise PicError(500, f"ffmpeg couldn't run: {e}") from None
    if r.returncode != 0:
        last = (r.stderr.decode("utf-8", "replace").strip().splitlines() or ["failed"])[-1][:200]
        print(f"Thunderstorm picture: ffmpeg couldn't {what}: {last}", flush=True)
        raise PicError(400, "That file couldn't be read as a picture (it may be damaged, or an animated WebP)")
    return r.stdout


def probe(path, kind):
    """(width, height) of the picture, read by ffprobe with only that kind's reader and only local files."""
    out = _run([_ff("ffprobe"), "-v", "error", "-protocol_whitelist", "file", "-f", _DEMUX[kind], "-i", path,
                "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json"], "read")
    try:
        s = json.loads(out.decode("utf-8"))["streams"][0]
        w, h = int(s["width"]), int(s["height"])
        if w > 0 and h > 0:
            return w, h
    except (ValueError, KeyError, IndexError, TypeError):
        pass
    raise PicError(400, "That file couldn't be read as a picture")


def convert(data):
    """The upload checked and made into (big webp bytes, small webp bytes, width, height). PicError if it isn't a
    picture this takes."""
    if len(data) > MAX_BYTES:
        raise PicError(413, f"That picture is over {MAX_BYTES // (1024 * 1024)} MB")
    kind = kind_of(data)
    if not kind:
        raise PicError(400, "Only JPEG, PNG, WebP or GIF pictures (no SVG or other files)")
    tmp = tempfile.mkdtemp(prefix="stormpic-")
    try:
        src = os.path.join(tmp, "in." + kind)
        with open(src, "wb") as f:
            f.write(data)
        w, h = probe(src, kind)
        if w > MAX_SIDE or h > MAX_SIDE or w * h > MAX_PIXELS:
            raise PicError(400, f"That picture is too big ({w} x {h}): {MAX_SIDE} pixels a side at most")
        if w < MIN_SIDE or h < MIN_SIDE:
            raise PicError(400, f"That picture is too small ({w} x {h}): at least {MIN_SIDE} pixels a side")
        turn = _UPRIGHT.get(jpeg_orientation(data)) if kind == "jpeg" else None
        outs = []
        for (bw, bh), q, tag in ((BIG, 82, "b"), (SMALL, 78, "s")):
            dst = os.path.join(tmp, tag + ".webp")
            vf = (turn + "," if turn else "") + \
                f"scale=w='min(iw,{bw})':h='min(ih,{bh})':force_original_aspect_ratio=decrease"
            _run([_ff("ffmpeg"), "-v", "error", "-nostdin", "-y", "-protocol_whitelist", "file",
                  "-noautorotate", "-f", _DEMUX[kind], "-i", src, "-frames:v", "1", "-map_metadata", "-1",
                  "-vf", vf, "-c:v", "libwebp", "-quality", str(q), "-compression_level", "4", dst], "convert")
            with open(dst, "rb") as f:
                outs.append(f.read())
        ow, oh = probe(os.path.join(tmp, "b.webp"), "webp")
        return outs[0], outs[1], ow, oh
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def jpeg_for_ai(path, side=1024):
    """A JPEG copy of a stored picture, at most `side` across, for the AI helper (every provider reads JPEG)."""
    return _run([_ff("ffmpeg"), "-v", "error", "-nostdin", "-protocol_whitelist", "file", "-f", "webp_pipe", "-i", path,
                 "-frames:v", "1", "-map_metadata", "-1", "-vf", f"scale=w='min(iw,{side})':h=-2",
                 "-q:v", "4", "-f", "mjpeg", "pipe:1"], "convert")


def clean_name(name):
    name = re.sub(r"\s+", " ", str(name or "")).strip()
    name = "".join(c for c in name if c.isprintable())
    if not name:
        raise PicError(400, "The picture needs a name")
    if len(name) > NAME_MAX:
        raise PicError(400, f"A name can be {NAME_MAX} characters at most")
    return name


def clean_sites(sites):
    """The strike places checked: at most MAX_SITES of [from x, from y, to x, to y], each 0-100, one decimal."""
    if not isinstance(sites, list) or len(sites) > MAX_SITES:
        raise PicError(400, f"At most {MAX_SITES} strike points")
    out = []
    for s in sites:
        if not isinstance(s, list) or len(s) != 4 or not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in s):
            raise PicError(400, "A strike point isn't four numbers")
        out.append([round(min(100.0, max(0.0, float(v))), 1) for v in s])
    return out


def clean_keep(keep):
    if keep is None:
        return None
    if not (isinstance(keep, list) and len(keep) == 2 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in keep)):
        raise PicError(400, "Bad framing")
    a, b = (round(min(100.0, max(0.0, float(v))), 1) for v in keep)
    if b - a < 10:
        raise PicError(400, "Bad framing")
    return [a, b]


class Pics:
    """The owner's Custom pictures."""

    def __init__(self, data_dir):
        self.dir = os.path.join(data_dir, "storm-custom")
        self.path = os.path.join(self.dir, "custom.json")
        self.lock = threading.RLock()
        self.list = []
        got = jsonstore.load(self.path, {"pics": []})
        self.list = [p for p in (got.get("pics") if isinstance(got, dict) else []) or []
                     if isinstance(p, dict) and _ID.fullmatch(str(p.get("id", "")))]

    def _save(self):
        os.makedirs(self.dir, exist_ok=True)
        jsonstore.save(self.path, {"pics": self.list}, indent=1)

    @staticmethod
    def public(p):
        base = f"/stormpics/{p['id']}-{p['v']}"
        return {"id": p["id"], "name": p["name"], "v": p["v"], "w": p["w"], "h": p["h"], "sites": p.get("sites") or [],
                "plain": bool(p.get("plain", True)), "keep": p.get("keep"), "fx": p.get("fx"),
                "file": base + ".webp", "small": base + "-s.webp", "bytes": p.get("bytes", 0)}

    def listing(self):
        with self.lock:
            pics = [self.public(p) for p in self.list]
        ver = hashlib.sha1(json.dumps(pics, sort_keys=True).encode()).hexdigest()[:12]
        return {"pics": pics, "v": ver, "max": MAX_PICS, "maxBytes": MAX_BYTES}

    def _find(self, pid):
        for p in self.list:
            if p["id"] == pid:
                return p
        raise PicError(404, "That picture isn't there any more")

    def _write(self, pid, big, small):
        v = hashlib.sha1(big).hexdigest()[:10]
        os.makedirs(self.dir, exist_ok=True)
        for data, tail in ((big, ".webp"), (small, "-s.webp")):
            f = os.path.join(self.dir, f"{pid}-{v}{tail}")
            with open(f + ".tmp", "wb") as fh:
                fh.write(data)
            os.replace(f + ".tmp", f)
        return v

    def _drop_files(self, pid, v):
        for tail in (".webp", "-s.webp"):
            try:
                os.remove(os.path.join(self.dir, f"{pid}-{v}{tail}"))
            except OSError:
                pass

    def add(self, data, name):
        name = clean_name(name)
        with self.lock:
            if len(self.list) >= MAX_PICS:
                raise PicError(400, f"There are {MAX_PICS} pictures already: delete one first")
        big, small, w, h = convert(data)              # (outside the lock: it takes a moment)
        with self.lock:
            if len(self.list) >= MAX_PICS:
                raise PicError(400, f"There are {MAX_PICS} pictures already: delete one first")
            pid = secrets.token_hex(5)
            v = self._write(pid, big, small)
            p = {"id": pid, "name": name, "v": v, "w": w, "h": h, "sites": [], "plain": True, "keep": None, "fx": None,
                 "bytes": len(big) + len(small), "added": int(time.time())}
            self.list.append(p)
            self._save()
            return self.public(p)

    def replace(self, pid, data):
        with self.lock:
            self._find(pid)
        big, small, w, h = convert(data)
        with self.lock:
            p = self._find(pid)
            old = p["v"]
            v = self._write(pid, big, small)
            same_shape = abs(w / h - p["w"] / p["h"]) < 0.02
            p.update({"v": v, "w": w, "h": h, "bytes": len(big) + len(small)})
            if not same_shape:                       # (the places were for another shape: plain bolts until edited)
                p.update({"sites": [], "plain": True, "keep": None, "fx": None})
            self._save()
            if old != v:
                self._drop_files(pid, old)
            return dict(self.public(p), kept=same_shape)

    def edit(self, pid, body):
        with self.lock:
            p = self._find(pid)
            ch = {}
            if "name" in body:
                ch["name"] = clean_name(body["name"])
            if "sites" in body:
                ch["sites"] = clean_sites(body["sites"])
            if "plain" in body:
                ch["plain"] = bool(body["plain"])
            if "keep" in body:
                ch["keep"] = clean_keep(body["keep"])
            if "fx" in body:
                fx = body["fx"]
                if fx is not None and not (isinstance(fx, (int, float)) and not isinstance(fx, bool)):
                    raise PicError(400, "Bad framing")
                ch["fx"] = None if fx is None else round(min(100.0, max(0.0, float(fx))), 1)
            p.update(ch)
            self._save()
            return self.public(p)

    def order(self, ids):
        with self.lock:
            if not isinstance(ids, list) or sorted(map(str, ids)) != sorted(p["id"] for p in self.list):
                raise PicError(409, "The pictures changed meanwhile: look again")
            by = {p["id"]: p for p in self.list}
            self.list = [by[str(i)] for i in ids]
            self._save()

    def delete(self, pid):
        with self.lock:
            p = self._find(pid)
            self.list.remove(p)
            self._save()
            self._drop_files(pid, p["v"])

    def file(self, name):
        """The path of /stormpics/<name>, if it's one of the pictures now (else None)."""
        m = _FILE.fullmatch(name or "")
        if not m:
            return None
        with self.lock:
            if not any(p["id"] == m[1] and p["v"] == m[2] for p in self.list):
                return None
        f = os.path.join(self.dir, name)
        return f if os.path.isfile(f) else None

    def big_path(self, pid):
        with self.lock:
            p = self._find(pid)
            return os.path.join(self.dir, f"{pid}-{p['v']}.webp"), p


# ---- what the AI helper is asked, and its answer read
AI_PROMPT = (
    "This picture will have animated lightning strikes drawn over it. Pick up to 10 places where a lightning bolt "
    "would strike: the tops of the tallest things against the sky, such as mountain peaks, towers, spires, antennas, "
    "rooftops, tall trees on the skyline or ridges. Never pick people, faces, characters or animals, and never "
    "anything in the near foreground. Spread them across the picture. For each, also give where the bolt starts: "
    "in the sky or clouds above it, usually a little above and to one side, near the top of the picture. "
    "Coordinates are percent of the picture's width (x, 0 = left edge, 100 = right edge) and height (y, 0 = top, "
    "100 = bottom). Answer with JSON only, no other words, in exactly this shape: "
    '{"strikes": [{"cloud": [x, y], "ground": [x, y]}]}. If there is no sky or nothing a bolt could strike, answer '
    '{"strikes": []}.')


def ai_sites(text):
    """The AI's answer read as strike places ([from x, from y, to x, to y]); PicError if it isn't readable."""
    s = str(text or "")
    a, b = s.find("{"), s.rfind("}")
    try:
        got = json.loads(s[a:b + 1]) if a >= 0 and b > a else None
    except ValueError:
        got = None
    if not isinstance(got, dict) or not isinstance(got.get("strikes"), list):
        raise PicError(502, "The AI's answer couldn't be read as strike points: try again, or place them yourself")
    out = []
    for st in got["strikes"][:MAX_SITES]:
        try:
            c, g = st["cloud"], st["ground"]
            x0, y0, x1, y1 = (min(100.0, max(0.0, float(v))) for v in (c[0], c[1], g[0], g[1]))
        except (KeyError, IndexError, TypeError, ValueError):
            continue
        if y1 - y0 < 3:                              # (a bolt that doesn't go down: its start lifted above)
            y0 = max(0.0, y1 - 15)
        out.append([round(x0, 1), round(y0, 1), round(x1, 1), round(y1, 1)])
    return out


class Rtc:
    """The go-between for the Windows app's linked folder: hosts (the Windows apps offering one) and each device's
    mailbox for the messages that start a WebRTC link. Per person (uid): a device sees only its own person's."""
    HOST_GONE = 75          # seconds a host not heard from is gone (it says again every 30)
    MAX_MSG = 64 * 1024
    MAX_BOX = 200
    WAIT = 20
    _PEER = re.compile(r"[A-Za-z0-9_-]{6,40}")

    def __init__(self):
        self.cond = threading.Condition()
        self.hosts = {}          # uid -> {id: {id, name, count, ver, at}}
        self.boxes = {}          # (uid, peer) -> deque of (n, msg)
        self.n = 0

    def _peer(self, v):
        v = str(v or "")
        if not self._PEER.fullmatch(v):
            raise PicError(400, "Bad device id")
        return v

    def host(self, uid, body):
        hid = self._peer(body.get("id"))
        name = str(body.get("name") or "PC")[:60]
        count = body.get("count") if isinstance(body.get("count"), int) else 0
        ver = str(body.get("ver") or "")[:40]
        with self.cond:
            mine = self.hosts.setdefault(uid, {})
            if hid not in mine and len(mine) >= 8:
                raise PicError(400, "Too many PCs offering pictures")
            mine[hid] = {"id": hid, "name": name, "count": max(0, min(count, 10000)), "ver": ver, "at": time.time()}
        return {"ok": True}

    def bye(self, uid, body):
        hid = self._peer(body.get("id"))
        with self.cond:
            (self.hosts.get(uid) or {}).pop(hid, None)
            self.boxes.pop((uid, hid), None)
        return {"ok": True}

    def listing(self, uid):
        now = time.time()
        with self.cond:
            mine = self.hosts.get(uid) or {}
            for k in [k for k, h in mine.items() if now - h["at"] > self.HOST_GONE]:
                mine.pop(k, None)
            return {"hosts": [{k: h[k] for k in ("id", "name", "count", "ver")} for h in mine.values()]}

    def send(self, uid, body):
        frm, to = self._peer(body.get("from")), self._peer(body.get("to"))
        msg = body.get("msg")
        if len(json.dumps(msg)) > self.MAX_MSG:
            raise PicError(413, "Too much sent")
        with self.cond:
            box = self.boxes.setdefault((uid, to), collections.deque(maxlen=self.MAX_BOX))
            self.n += 1
            box.append((self.n, {"from": frm, "msg": msg, "at": time.time()}))
            self.cond.notify_all()
        return {"ok": True}

    def inbox(self, uid, peer, after, wait):
        peer = self._peer(peer)
        end = time.time() + max(0.0, min(float(wait or 0), self.WAIT))
        with self.cond:
            while True:
                now = time.time()
                box = self.boxes.get((uid, peer))
                if box:
                    while box and now - box[0][1]["at"] > 120:        # (two minutes old: that link has gone)
                        box.popleft()
                got = [dict(m, n=n) for n, m in (box or ()) if n > after]
                if got or now >= end:
                    return {"msgs": [{"n": m["n"], "from": m["from"], "msg": m["msg"]} for m in got], "last": self.n}
                self.cond.wait(end - now)
