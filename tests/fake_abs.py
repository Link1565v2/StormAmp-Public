"""A stand-in Audiobookshelf server, for testing StormAmp's Books (audiobooks.py) without a
real one: the parts of its API StormAmp uses, shaped as Audiobookshelf's own source has them
(server/routers/ApiRouter.js, controllers, Auth.js, models/Book.js), with two people (test
accounts made up here) and two books of generated audio (ffmpeg: tones, AAC in .m4b).

  python tests/fake_abs.py PORT AUDIO_DIR [--access-ttl SECONDS] [--ebooks] [--two-libs]

Or from a test: start(port, audio_dir, access_ttl) -> the server (.state holds what it saw).
"""
import base64
import io
import json
import os
import re
import secrets
import subprocess
import sys
import threading
import time
import urllib.parse
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PEOPLE = {"alice": "test-pass-a", "bob": "test-pass-b"}     # (test accounts: only here)
KIND = {"alice": "root", "bob": "user"}                     # (Audiobookshelf's account types)
SCAN_SECS = 1.5                                             # how long a library scan takes here
# id -> title, author, files [(ino, seconds, tone Hz)], chapters [(title, start, end)]
BOOKS = {
    "3f9c2a1e-0b7d-4c55-9a10-aa01b2c3d4e5": ("The Long Road", "A. Writer",
                                             [("1001", 60, 330), ("1002", 60, 440)],
                                             [("Opening", 0, 40), ("The Middle", 40, 90), ("The End", 90, 120)]),
    "li_short02": ("Short Stories", "B. Author", [("2001", 90, 550)],
                   [("One", 0, 30), ("Two", 30, 60), ("Three", 60, 90)]),
    "li_back03": ("The Road Back", "A. Writer", [("3001", 30, 660)], [("Home", 0, 30)]),
}
# id -> author id, narrator, (series id, series name, sequence) or None
META = {"3f9c2a1e-0b7d-4c55-9a10-aa01b2c3d4e5": ("aut-1", "N. Reader", ("ser-road", "Road Saga", "1")),
        "li_short02": ("aut-2", "N. Reader", None),
        "li_back03": ("aut-1", "Q. Voice", ("ser-road", "Road Saga", "2"))}
AUTHORS = {"aut-1": "A. Writer", "aut-2": "B. Author"}
# books Libation downloaded: their ASIN in the folder's name (as Libation names it), or in the
# book's details (as Audiobookshelf may have it)
ASIN_IN_FOLDER = {"li_back03": "B0BACK0003", "3f9c2a1e-0b7d-4c55-9a10-aa01b2c3d4e5": "B0LONG0001"}
ASIN_IN_DETAILS = {"li_short02": "B0SHORT002"}
LIB = "lib-books-1"
LIB2 = "lib-books-2"    # with start(two_libs=True): a second book library ("More Books") with these
SECOND = set()


def lib_of(iid):
    return LIB2 if iid in SECOND else LIB


def in_lib(lib):
    return [i for i in BOOKS if lib_of(i) == lib]
EBOOKS = {}     # id -> (format, file bytes): with start(ebooks=True), an ebook-only book and a PDF
PAPER = "li_paper04"


def make_epub():
    """A small EPUB 3 (three chapters, a stylesheet), made here."""
    words = ("The paper moon hung over the harbour while the town slept and the tide came in slowly "
             "across the flats, lifting the little boats one by one. ").split()
    def chapter(n, title):
        paras = "".join(f"<p>{' '.join(words[(k * 7) % len(words):] + words[:(k * 7) % len(words)])} ({title}, paragraph {k + 1}.)</p>"
                        for k in range(40))
        return (f'<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>{title}</title>'
                f'<link rel="stylesheet" type="text/css" href="style.css"/></head><body><h1 class="ch">{title}</h1>{paras}</body></html>')
    chapters = [("ch1", "Low Tide"), ("ch2", "The Lantern"), ("ch3", "Morning")]
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip")          # (first, not compressed)
        z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                   '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
                   zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/content.opf", '<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">'
                   '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">fake-paper-moons</dc:identifier>'
                   '<dc:title>Paper Moons</dc:title><dc:language>en</dc:language><dc:creator>C. Penner</dc:creator>'
                   '<meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata><manifest>'
                   '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
                   '<item id="css" href="style.css" media-type="text/css"/>'
                   + "".join(f'<item id="{i}" href="{i}.xhtml" media-type="application/xhtml+xml"/>' for i, _ in chapters)
                   + '</manifest><spine>' + "".join(f'<itemref idref="{i}"/>' for i, _ in chapters) + '</spine></package>',
                   zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/nav.xhtml", '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">'
                   '<head><title>Contents</title></head><body><nav epub:type="toc"><ol>'
                   + "".join(f'<li><a href="{i}.xhtml">{t}</a></li>' for i, t in chapters) + '</ol></nav></body></html>', zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/style.css", "h1.ch { color: rgb(178, 34, 34); }", zipfile.ZIP_DEFLATED)
        for i, t in chapters:
            z.writestr(f"OEBPS/{i}.xhtml", chapter(i, t), zipfile.ZIP_DEFLATED)
    return buf.getvalue()


def make_pdf():
    """A one-page PDF saying its title, made here."""
    text = b"BT /F1 24 Tf 72 720 Td (Short Stories: the PDF) Tj ET"
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            b"<< /Length " + str(len(text)).encode() + b" >>\nstream\n" + text + b"\nendstream",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out, offs = bytearray(b"%PDF-1.4\n"), []
    for k, o in enumerate(objs, 1):
        offs.append(len(out))
        out += f"{k} 0 obj\n".encode() + o + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{x:010d} 00000 n \n".encode() for x in offs)
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


def add_ebooks():
    BOOKS[PAPER] = ("Paper Moons", "C. Penner", [], [])
    META[PAPER] = ("aut-3", "", None)
    AUTHORS["aut-3"] = "C. Penner"
    EBOOKS[PAPER] = ("epub", make_epub())
    EBOOKS["li_short02"] = ("pdf", make_pdf())


def make_audio(audio_dir):
    os.makedirs(audio_dir, exist_ok=True)
    for _, (_, _, files, _) in BOOKS.items():
        for ino, secs, hz in files:
            p = os.path.join(audio_dir, ino + ".m4b")
            if not os.path.exists(p):
                subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"sine=frequency={hz}:duration={secs}",
                                "-c:a", "aac", "-b:a", "48k", "-f", "mp4", p], check=True)


PNG = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201"
                    "a3c2b0e90000000049454e44ae426082")


class State:
    def __init__(self, access_ttl):
        self.ttl = access_ttl
        self.access = {}        # token -> (user, expires)
        self.refresh = {}       # token -> user
        self.progress = {u: {} for u in PEOPLE}   # user -> item -> {...}
        self.patches = []       # (user, item, body)
        self.files = []         # (user, item, ino, Range)
        self.logins = 0
        self.refreshes = 0
        self.scans = []         # (user, library, started, finishes)
        self.unscanned = set()  # books in the folders it hasn't found yet: listed after the next scan
        self._scanned = 0

    def settle(self):
        """A scan that's finished has found the books it hadn't."""
        done = sum(1 for s in self.scans if s[3] <= time.time())
        if done > self._scanned:
            self._scanned = done
            self.unscanned.clear()

    def tokens(self, user):
        a, r = secrets.token_hex(16), secrets.token_hex(16)
        self.access[a] = (user, time.time() + self.ttl)
        self.refresh[r] = user
        return a, r


def minified(iid, user, st):
    title, author, files, chapters = BOOKS[iid]
    _, narrator, ser = META[iid]
    folder = f"{title} [{ASIN_IN_FOLDER[iid]}]" if iid in ASIN_IN_FOLDER else title
    return {"id": iid, "libraryId": lib_of(iid), "mediaType": "book", "path": "/audiobooks/" + folder, "relPath": folder,
            "media": {"id": "m-" + iid, "metadata": {"title": title, "authorName": author, "narratorName": narrator,
                                                     "seriesName": f"{ser[1]} #{ser[2]}" if ser else "", "description": "<p>About it.</p>",
                                                     "asin": ASIN_IN_DETAILS.get(iid)},
                      "numTracks": len(files), "numChapters": len(chapters), "duration": float(sum(f[1] for f in files)),
                      "ebookFormat": EBOOKS[iid][0] if iid in EBOOKS else None}}


def expanded(iid, user, st):
    it = minified(iid, user, st)
    _, _, files, chapters = BOOKS[iid]
    tracks, start = [], 0.0
    for k, (ino, secs, _) in enumerate(files):
        tracks.append({"index": k + 1, "ino": ino, "duration": float(secs), "startOffset": start, "title": f"{ino}.m4b",
                       "contentUrl": f"/api/items/{iid}/file/{ino}", "mimeType": "audio/mp4",
                       "metadata": {"filename": f"{ino}.m4b", "ext": ".m4b"}, "metaTags": {"tagTitle": f"Track {k + 1}"}})
        start += secs
    it["media"]["tracks"] = tracks
    it["media"]["audioFiles"] = tracks
    it["media"]["chapters"] = [{"id": k, "start": float(a), "end": float(b), "title": t} for k, (t, a, b) in enumerate(chapters)]
    it["media"]["metadata"]["descriptionPlain"] = "About it."
    it["media"]["ebookFile"] = ({"ino": "9" + str(len(iid)), "ebookFormat": EBOOKS[iid][0],
                                 "metadata": {"filename": f"{BOOKS[iid][0]}.{EBOOKS[iid][0]}", "ext": "." + EBOOKS[iid][0],
                                              "size": len(EBOOKS[iid][1])}} if iid in EBOOKS else None)
    ser = META[iid][2]
    it["media"]["metadata"]["series"] = [{"id": ser[0], "name": ser[1], "sequence": ser[2]}] if ser else []
    return it


def handler(st, audio_dir):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def send(self, code, body=None, ctype="application/json"):
            data = body if isinstance(body, bytes) else json.dumps(body).encode() if body is not None else b""
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def body(self):
            n = int(self.headers.get("Content-Length") or 0)
            return json.loads(self.rfile.read(n) or b"{}")

        def who(self):
            a = (self.headers.get("Authorization") or "").removeprefix("Bearer ")
            got = st.access.get(a)
            if not got or got[1] < time.time():
                return None
            return got[0]

        def do_POST(self):
            p = self.path.split("?")[0]
            if p == "/login":
                b = self.body()
                if PEOPLE.get(b.get("username")) != b.get("password"):
                    return self.send(401, b"Unauthorized", "text/plain")
                st.logins += 1
                a, r = st.tokens(b["username"])
                ret = self.headers.get("x-return-tokens") == "true"
                return self.send(200, {"user": {"id": "u-" + b["username"], "username": b["username"], "type": KIND[b["username"]], "accessToken": a,
                                                "refreshToken": r if ret else None}, "userDefaultLibraryId": LIB})
            if p == "/auth/refresh":
                r = self.headers.get("x-refresh-token") or ""
                user = st.refresh.pop(r, None)        # (used once: a new one comes back)
                if not user:
                    return self.send(401, {"error": "Invalid refresh token"})
                st.refreshes += 1
                a, r2 = st.tokens(user)
                return self.send(200, {"user": {"id": "u-" + user, "username": user, "accessToken": a, "refreshToken": r2}})
            m = re.fullmatch(r"/api/libraries/([\w-]+)/scan", p)
            if m:                                   # (LibraryController.scan: admins; answers, then scans)
                user = self.who()
                if not user:
                    return self.send(401, b"Unauthorized", "text/plain")
                if m.group(1) not in ((LIB, LIB2) if SECOND else (LIB,)):
                    return self.send(404, b"Not found", "text/plain")
                if KIND[user] not in ("root", "admin"):
                    return self.send(403, b"Forbidden", "text/plain")
                now = time.time()
                if not any(s[1] == m.group(1) and s[3] > now for s in st.scans):   # (one at a time, like LibraryScanner)
                    st.scans.append((user, m.group(1), now, now + SCAN_SECS))
                return self.send(200, b"OK", "text/plain")
            if p == "/logout":
                st.refresh.pop(self.headers.get("x-refresh-token") or "", None)
                return self.send(200, {})
            return self.send(404, b"Not found", "text/plain")

        def do_PATCH(self):
            user = self.who()
            if not user:
                return self.send(401, b"Unauthorized", "text/plain")
            m = re.fullmatch(r"/api/me/progress/([\w-]+)", self.path)
            if not m or m.group(1) not in BOOKS:
                return self.send(404, b"Not found", "text/plain")
            b = self.body()
            st.patches.append((user, m.group(1), b))
            # (MediaProgress.applyProgressUpdate: what's sent is set, the rest stays)
            old = st.progress[user].get(m.group(1)) or {"libraryItemId": m.group(1), "episodeId": None, "currentTime": 0,
                                                        "duration": 0, "progress": 0, "isFinished": False,
                                                        "ebookLocation": None, "ebookProgress": None}
            old.update({k: v for k, v in b.items() if k in ("currentTime", "duration", "progress", "isFinished", "ebookLocation", "ebookProgress")})
            old["isFinished"] = bool(old["isFinished"])
            old["lastUpdate"] = int(time.time() * 1000)
            st.progress[user][m.group(1)] = old
            return self.send(200, b"OK", "text/plain")

        def do_GET(self):
            u = urllib.parse.urlparse(self.path)
            p, q = u.path, urllib.parse.parse_qs(u.query)
            if p == "/status":
                return self.send(200, {"isInit": True, "serverVersion": "2.30.0", "authMethods": ["local"]})
            user = self.who()
            if not user:
                return self.send(401, b"Unauthorized", "text/plain")
            if p == "/api/me":
                return self.send(200, {"id": "u-" + user, "username": user, "type": KIND[user], "mediaProgress": list(st.progress[user].values())})
            if p == "/api/tasks":                   # (MiscController.getTasks: anyone; TaskManager drops finished ones)
                now = time.time()
                return self.send(200, {"tasks": [{"id": f"task-{k}", "action": "library-scan", "data": {"libraryId": lib, "libraryName": "Audiobooks", "libraryMediaType": "book"},
                                                  "title": 'Scanning "Audiobooks"', "isFailed": False, "isFinished": False,
                                                  "startedAt": int(start * 1000), "finishedAt": None}
                                                 for k, (_, lib, start, end) in enumerate(st.scans) if end > now]})
            if p == "/api/libraries":
                return self.send(200, {"libraries": [{"id": LIB, "name": "Audiobooks", "mediaType": "book"},
                                                     {"id": "lib-pod", "name": "Podcasts", "mediaType": "podcast"}]
                                                    + ([{"id": LIB2, "name": "More Books", "mediaType": "book"}] if SECOND else [])})
            lp = re.fullmatch(r"/api/libraries/([\w-]+)/(items|series|search)", p)
            plib = lp.group(1) if lp and lp.group(1) in ((LIB, LIB2) if SECOND else (LIB,)) else None
            pool = in_lib(plib) if plib else []
            if plib and lp.group(2) == "items":
                st.settle()
                items = sorted((i for i in pool if i not in st.unscanned), key=lambda i: BOOKS[i][0])
                f = q.get("filter", [""])[0]
                if f:                                   # (as Audiobookshelf: group.base64(value))
                    group, _, enc = f.partition(".")
                    v = base64.b64decode(urllib.parse.unquote(enc)).decode()
                    items = [i for i in items if (group == "authors" and META[i][0] == v) or (group == "narrators" and META[i][1] == v)
                             or (group == "series" and META[i][2] and META[i][2][0] == v)]
                    if group == "series" and q.get("sort") == ["sequence"]:
                        items.sort(key=lambda i: float(META[i][2][2]))
                res = [minified(i, user, st) for i in items]
                if f.startswith("series."):
                    for r in res:
                        r["sequence"] = META[r["id"]][2][2]
                return self.send(200, {"results": res, "total": len(items),
                                       "limit": int(q.get("limit", ["0"])[0]), "page": int(q.get("page", ["0"])[0])})
            if plib and lp.group(2) == "series":
                ser = {}
                for i in pool:
                    if META[i][2]:
                        ser.setdefault(META[i][2][:2], []).append(i)
                out = [{"id": sid, "name": name, "nameIgnorePrefix": name,
                        "books": [minified(i, user, st) for i in sorted(b, key=lambda i: float(META[i][2][2]))]}
                       for (sid, name), b in sorted(ser.items(), key=lambda x: x[0][1])]
                return self.send(200, {"results": out, "total": len(out)})
            if plib and lp.group(2) == "search":
                s = q.get("q", [""])[0].lower()
                sers = {META[i][2][:2] for i in pool if META[i][2] and s in META[i][2][1].lower()}
                narr = sorted({META[i][1] for i in pool if s in META[i][1].lower()})
                return self.send(200, {"book": [{"libraryItem": expanded(i, user, st)} for i in pool if s in BOOKS[i][0].lower()],
                                       "authors": [{"id": a, "name": n, "numBooks": 1} for a, n in AUTHORS.items() if s in n.lower()],
                                       "narrators": [{"name": n, "numBooks": 1} for n in narr], "tags": [], "genres": [],
                                       "series": [{"series": {"id": sid, "name": name},
                                                   "books": [{**minified(i, user, st)} for i in pool if META[i][2] and META[i][2][0] == sid]}
                                                  for sid, name in sers]})
            if p == "/api/me/items-in-progress":
                got = [(v["lastUpdate"], i) for i, v in st.progress[user].items() if not v["isFinished"] and (v["currentTime"] or v.get("ebookProgress"))]
                return self.send(200, {"libraryItems": [{**minified(i, user, st), "progressLastUpdate": t} for t, i in sorted(got, reverse=True)]})
            m = re.fullmatch(r"/api/items/([\w-]+)(/cover|/file/(\d+)|/ebook)?", p)
            if not m or m.group(1) not in BOOKS:
                return self.send(404, b"Not found", "text/plain")
            iid = m.group(1)
            if m.group(2) == "/cover":
                return self.send(200, PNG, "image/png")
            if m.group(2) == "/ebook":                  # (LibraryItemController.getEBookFile: res.sendFile, no name)
                if iid not in EBOOKS:
                    return self.send(404, b"Not found", "text/plain")
                fmt, data = EBOOKS[iid]
                st.files.append((user, iid, "ebook", self.headers.get("Range")))
                return self.send(200, data, {"epub": "application/epub+zip", "pdf": "application/pdf"}[fmt])
            if m.group(3):
                ino = m.group(3)
                st.files.append((user, iid, ino, self.headers.get("Range")))
                path = os.path.join(audio_dir, ino + ".m4b")
                data = open(path, "rb").read()
                size, start, end, code = len(data), 0, len(data) - 1, 200
                rm = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range") or "")
                if rm and (rm.group(1) or rm.group(2)):
                    start = int(rm.group(1) or 0)
                    end = min(int(rm.group(2)), size - 1) if rm.group(2) else size - 1
                    code = 206
                self.send_response(code)
                self.send_header("Content-Type", "audio/mp4")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Length", str(end - start + 1))
                if code == 206:
                    self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
                self.end_headers()
                try:
                    self.wfile.write(data[start:end + 1])
                except OSError:
                    pass
                return
            it = expanded(iid, user, st) if q.get("expanded") == ["1"] else minified(iid, user, st)
            if "progress" in (q.get("include", [""])[0]).split(","):
                it["userMediaProgress"] = st.progress[user].get(iid)
            return self.send(200, it)
    return H


def start(port, audio_dir, access_ttl=3600, ebooks=False, two_libs=False):
    if ebooks:
        add_ebooks()
    if two_libs:                                # (the second book of Road Saga in the other library, too)
        SECOND.update({"li_back03"} | ({PAPER} if ebooks else set()))
    make_audio(audio_dir)
    st = State(access_ttl)
    srv = ThreadingHTTPServer(("127.0.0.1", port), handler(st, audio_dir))
    srv.state = st
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


if __name__ == "__main__":
    ttl = int(sys.argv[sys.argv.index("--access-ttl") + 1]) if "--access-ttl" in sys.argv else 3600
    srv = start(int(sys.argv[1]), sys.argv[2], ttl, ebooks="--ebooks" in sys.argv, two_libs="--two-libs" in sys.argv)
    print(f"fake Audiobookshelf on http://127.0.0.1:{sys.argv[1]}", flush=True)
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        pass
