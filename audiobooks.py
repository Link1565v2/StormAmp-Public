"""Audiobookshelf (audiobookshelf.org): audiobooks, played in StormAmp.

The owner gives the Audiobookshelf server's address once (settings.json "audiobookshelf":
{"url"}); then each person signs in to it with their own Audiobookshelf account, so their
books, where they're up to and what they've finished are their own. The password is used
once, to sign in, and never kept: what's kept (books.json, by StormAmp user) is the sign-in
Audiobookshelf hands back, encrypted (dpapi.py). Audiobookshelf 2.26 and later give a short
access token and a refresh token, renewed as it's used (a person who doesn't listen for
longer than the refresh token lasts, a week or a month by the server's setting, signs in
again); older ones give a lasting token.

A book plays as queue tracks, one per audio file, so every StormAmp player (the web app, the
TV, a Chromecast, the Android app) plays it as it does a song:
  ratingKey "abs-<ino>-<item id>"   /api/stream/<it>: the file through this server, Range and all
  albumKey  "abs-<item id>"         /api/thumb?a=<it>: its cover
Where it's up to goes back to Audiobookshelf from the players' Now Playing reports
(/api/timeline): see report().
"""
import base64
import concurrent.futures
import json
import os
import queue
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import dpapi
import jsonstore

CLIENT = "StormAmp"
RK = re.compile(r"abs-(\d{1,24})-([A-Za-z0-9_-]{1,64})")      # a book's audio file, as a queue track
ALBUM = re.compile(r"abs-([A-Za-z0-9_-]{1,64})")              # a book, for its cover
ITEM = re.compile(r"[A-Za-z0-9_-]{1,64}")
ALL = "all"     # as a library: every book library of theirs as one ("All Libraries" on the Books page)
URL = re.compile(r"https?://[A-Za-z0-9.\-\[\]:]+(/[A-Za-z0-9._~/-]*)?")
SYNC_EVERY = 8           # seconds between progress updates while playing (pauses and stops: at once; players report every 10)
FINISHED = 10            # this close to the end (seconds) and it's finished
SETTLING = 3             # seconds into a file before its position counts (see report)
HOLD_MIN = SETTLING      # marked finished less than this far in (seconds, so never started): not held (see finish)


CAN_SECS = 300      # how long "they can see this book" is believed before Audiobookshelf is asked again (has_file)


class BooksError(Exception):
    def __init__(self, msg, status=None, plain=None):
        """plain: what anyone but the owner is told, when msg names Audiobookshelf's address inside the home
        network (app.py _said; audit 2026-11-27 L13)."""
        super().__init__(msg)
        self.status, self.plain = status, plain


def _said(e):
    """What an error answer says, briefly."""
    try:
        raw = e.read(2000).decode("utf-8", "replace").strip()
    except OSError:
        return ""
    try:
        d = json.loads(raw)
        raw = str(d.get("error") or d.get("message") or raw) if isinstance(d, dict) else raw
    except ValueError:
        raw = " ".join(raw.split())
    return raw[:150]


def _read(path):
    """The file; damaged → the copy before it (.prev), else no one signed in (the damaged one kept aside, said
    in the log): jsonstore, audit 2026-11-27 L10. Before, a damaged file stopped the server starting."""
    d = jsonstore.load(path, {})
    return d if isinstance(d, dict) else {}


def _write(path, data):
    jsonstore.save(path, data, indent=1)      # (fsync, and the copy before kept as .prev)


def check_url(url):
    url = str(url or "").strip().rstrip("/")
    if not URL.fullmatch(url):
        raise BooksError("Type Audiobookshelf's address, like http://192.168.1.20:13378", 400)
    return url


def _meta(it):
    m = it.get("media") or {}
    return m, m.get("metadata") or {}


def card(it, progress=None):
    """A book as the Books pages list it."""
    m, md = _meta(it)
    p = progress or it.get("userMediaProgress") or {}
    ebook = m.get("ebookFormat") or (m.get("ebookFile") or {}).get("ebookFormat") or ""
    audio = bool(m.get("numTracks") or m.get("tracks") or m.get("duration"))
    return {"id": it.get("id"), "title": md.get("title") or "Untitled", "author": md.get("authorName") or "",
            "narrator": md.get("narratorName") or "", "series": md.get("seriesName") or "",
            "duration": m.get("duration") or 0, "progress": p.get("progress") or 0, "at": p.get("currentTime") or 0,
            "finished": bool(p.get("isFinished")), "audio": audio, "ebook": str(ebook).lower(),
            "ebookProgress": p.get("ebookProgress") or 0}


def _sequence(it, sid):
    """Where a book comes in a series ("2", "1.5"), or ""."""
    if it.get("sequence") not in (None, ""):                    # (a series' own list has it here)
        return str(it["sequence"])
    md = _meta(it)[1]
    for x in md.get("series") or []:
        if isinstance(x, dict) and x.get("id") == sid and x.get("sequence") not in (None, ""):
            return str(x["sequence"])
    m = re.search(r"#\s*([\w.]+)\s*$", (md.get("seriesName") or "").split(",")[0])
    return m.group(1) if m else ""


class Books:
    """Everyone's Audiobookshelf sign-ins, and talking to Audiobookshelf as each of them."""

    def __init__(self, path, server_url):
        self.path = path
        self.server_url = server_url        # () -> the owner's Audiobookshelf address, or ""
        self._lock = threading.Lock()
        self._people = _read(path)          # uid -> {"user", "url", "access", "refresh" | "token" (dpapi)}
        self._plain = {}                    # uid -> {"access", "refresh"} decrypted
        self._renewing = {}                 # uid -> lock: one refresh at a time (the refresh token changes)
        self._items = {}                    # (uid, item) -> (when, {ino: start}, duration): for reports
        self._mine = {}                     # uid -> (when, {item: progress}): what they're up to
        self._sent = {}                     # (uid, item) -> when its progress was last sent
        self._held = {}                     # (uid, item) -> where it was marked finished (see finish)
        self._kind = {}                     # uid -> their Audiobookshelf account type ("root", "admin", "user"...)
        self._scans = {}                    # library -> its scan going or lately done (see scans)
        self._libs = {}                     # uid -> (when, [their book libraries' ids])
        self._all = {}                      # (uid, view) -> (when, everything): All Libraries' list
        self._gen = {}                      # uid -> which sign-in of theirs this is (see _new_login)
        self._can = {}                      # (uid, item) -> (when, {ino}): a book they could see (see has_file)
        self._scan_lock = threading.Lock()
        self._q = queue.Queue()
        threading.Thread(target=self._reporter, daemon=True).start()

    # ------------------------------------------------------------ signing in
    def status(self, uid):
        p = self._people.get(uid) or {}
        url = self.server_url()
        return {"url": url, "on": bool(url and p.get("url") == url and (p.get("access") or p.get("token"))),
                "user": p.get("user") or ""}

    def signin(self, uid, username, password):
        url = self.server_url()
        if not url:
            raise BooksError("Audiobookshelf isn't set up on this StormAmp yet", 400)
        username, password = str(username or "").strip(), str(password or "")
        if not username or not password:
            raise BooksError("Type your Audiobookshelf user name and password", 400)
        r = self._http(url, "POST", "/login", {"username": username, "password": password},
                       {"x-return-tokens": "true"}, signin=True)
        u = (r or {}).get("user") or {}
        access, refresh, token = u.get("accessToken"), u.get("refreshToken"), u.get("token")
        if not (access or token):
            raise BooksError(f"{url} didn't sign in (is it Audiobookshelf?)", 502,
                             plain="Audiobookshelf didn't sign you in (it may not be set up right: tell the owner)")
        rec = {"user": u.get("username") or username, "url": url, "since": int(time.time())}
        kind = u.get("type")
        plain = {}
        if access and refresh:              # 2.26+: renewed as it's used
            rec["access"], rec["refresh"] = dpapi.protect(access), dpapi.protect(refresh)
            plain = {"access": access, "refresh": refresh}
        else:                               # older: one lasting token
            rec["token"] = dpapi.protect(access or token)
            plain = {"access": access or token}
        with self._lock:
            self._people[uid] = rec
            self._plain[uid] = plain
            self._new_login(uid)
            if kind:
                self._kind[uid] = kind      # (after _new_login, which lets the old account's go)
            _write(self.path, self._people)
        return self.status(uid)

    def _new_login(self, uid):
        """(holding the lock) They've signed in or out (2026-11-20): what was kept as the account before goes -
        their lists, their books, what they could see - and anything still being asked as that account is left
        out when it answers (_renew, _library_all, has_file look at _gen)."""
        self._gen[uid] = self._gen.get(uid, 0) + 1
        self._mine.pop(uid, None)
        self._libs.pop(uid, None)
        self._kind.pop(uid, None)           # (an admin before isn't one now: audit 2026-11-20)
        # (and books held as finished, and when each was last sent: another account's reports for the same book
        # were sent as finished, audit 2026-12-11 L5)
        for kept in (self._all, self._items, self._can, self._held, self._sent):
            for k in [k for k in kept if k[0] == uid]:
                kept.pop(k, None)

    def signout(self, uid):
        with self._lock:
            p = self._people.pop(uid, None)
            plain = self._plain.pop(uid, None) or {}
            self._new_login(uid)
            _write(self.path, self._people)
            jsonstore.forget_prev(self.path)     # (signed out: not back from the copy before if this file is damaged later)
        if p and plain.get("refresh"):      # (and Audiobookshelf forgets that sign-in)
            try:
                self._http(p["url"], "POST", "/logout", None, {"x-refresh-token": plain["refresh"]}, timeout=5)
            except BooksError:
                pass

    def forget_all(self):
        """The owner changed the address: everyone signs in again."""
        with self._lock:
            for uid in set(self._people) | set(self._gen):
                self._new_login(uid)
            self._people, self._plain, self._mine, self._items = {}, {}, {}, {}
            _write(self.path, self._people)
            jsonstore.forget_prev(self.path)

    def _tokens(self, uid):
        p = self._people.get(uid)
        if not p or p.get("url") != self.server_url():
            raise BooksError("Sign in to Audiobookshelf first (Books)", 401)
        with self._lock:
            if uid not in self._plain:
                try:
                    self._plain[uid] = ({"access": dpapi.unprotect(p["access"]), "refresh": dpapi.unprotect(p["refresh"])}
                                        if p.get("access") else {"access": dpapi.unprotect(p["token"])})
                except (OSError, KeyError, ValueError):
                    raise BooksError("Sign in to Audiobookshelf again (Books)", 401) from None
            return p["url"], self._plain[uid]

    def _renew(self, uid, stale):
        """A new access token (the old one ran out). Raises if the sign-in itself has ended."""
        with self._lock:
            lk = self._renewing.setdefault(uid, threading.Lock())
        with lk:
            with self._lock:
                gen = self._gen.get(uid, 0)
            url, t = self._tokens(uid)
            if t["access"] != stale:
                return                      # (another request renewed it meanwhile)
            if not t.get("refresh"):
                raise BooksError("Audiobookshelf signed you out: sign in again (Books)", 401)
            try:
                r = self._http(url, "POST", "/auth/refresh", None, {"x-refresh-token": t["refresh"]})
            except BooksError as e:
                if e.status == 401:         # the sign-in's over (not used for too long, or signed out there)
                    with self._lock:
                        if self._gen.get(uid, 0) != gen:
                            return          # (they've signed in again since: that sign-in stays, 2026-11-20)
                        p = self._people.get(uid)
                        if p:
                            p.pop("access", None); p.pop("refresh", None); p.pop("token", None)
                            _write(self.path, self._people)
                        self._plain.pop(uid, None)
                    raise BooksError("Audiobookshelf signed you out: sign in again (Books)", 401) from None
                raise
            u = (r or {}).get("user") or {}
            if not u.get("accessToken"):
                raise BooksError("Audiobookshelf didn't renew the sign-in", 502)
            plain = {"access": u["accessToken"], "refresh": u.get("refreshToken") or t["refresh"]}
            with self._lock:
                if self._gen.get(uid, 0) != gen:
                    return                  # (signed in again since, perhaps as someone else: not put back)
                p = self._people.get(uid)
                if p:
                    p["access"], p["refresh"] = dpapi.protect(plain["access"]), dpapi.protect(plain["refresh"])
                    _write(self.path, self._people)
                self._plain[uid] = plain

    # ------------------------------------------------------------ talking to it
    def _open(self, url, method, path, body=None, headers=None, timeout=20):
        data = json.dumps(body).encode() if body is not None else None
        r = urllib.request.Request(url + path, data=data, method=method, headers={
            "Accept": "application/json", "User-Agent": CLIENT, **({"Content-Type": "application/json"} if data else {}),
            **(headers or {})})
        try:
            return urllib.request.urlopen(r, timeout=timeout)
        except urllib.error.HTTPError as e:
            said = _said(e)
            if e.code in (401, 403):
                raise BooksError(f"Refused (HTTP {e.code}{f': {said}' if said else ''})", 401 if e.code == 401 else 403) from None
            if e.code == 429:
                raise BooksError("Audiobookshelf says too many sign-ins: wait a few minutes", 429) from None
            raise BooksError(f"Audiobookshelf said {e.code} {e.reason}{f': {said}' if said else ''}",
                             e.code if e.code in (400, 404, 416) else 502) from None
        except (urllib.error.URLError, OSError) as e:
            raise BooksError(f"Couldn't reach Audiobookshelf at {url} ({getattr(e, 'reason', e)})", 502,
                             plain="Couldn't reach Audiobookshelf just now") from None

    def _http(self, url, method, path, body=None, headers=None, timeout=20, signin=False):
        try:
            with self._open(url, method, path, body, headers, timeout) as resp:
                raw = resp.read()
        except BooksError as e:
            if signin and e.status == 401:
                raise BooksError("Audiobookshelf didn't accept that user name and password", 400) from None
            raise
        try:
            return json.loads(raw) if raw.strip() else None
        except ValueError:
            if method != "GET":             # (a change it took answers just "OK")
                return None
            raise BooksError(f"{url} doesn't look like Audiobookshelf (not a JSON answer)", 502,
                             plain="Audiobookshelf didn't answer as it should (tell the owner)") from None

    def req(self, uid, method, path, body=None, timeout=20, raw=False, headers=None):
        """Ask Audiobookshelf as this person (renewing their sign-in when it's run out).
        raw: the open response (a file, a cover), for the caller to read and close."""
        for attempt in (0, 1):
            url, t = self._tokens(uid)
            h = {"Authorization": "Bearer " + t["access"], **(headers or {})}
            try:
                if raw:
                    return self._open(url, method, path, body, h, timeout)
                return self._http(url, method, path, body, h, timeout)
            except BooksError as e:
                if e.status != 401 or attempt:
                    raise
                self._renew(uid, t["access"])

    # ------------------------------------------------------------ their books
    def _progress(self, uid, fresh=False):
        """{item id: their progress}: from /api/me, kept half a minute."""
        got = self._mine.get(uid)
        if got and not fresh and time.time() - got[0] < 30:
            return got[1]
        gen = self._gen.get(uid, 0)
        me = self.req(uid, "GET", "/api/me") or {}
        mine = {p.get("libraryItemId"): p for p in me.get("mediaProgress") or [] if not p.get("episodeId")}
        with self._lock:
            if self._gen.get(uid, 0) == gen:  # (not kept if they signed in again while it was asked: audit 2026-11-20)
                if me.get("type"):
                    self._kind[uid] = me["type"]
                self._mine[uid] = (time.time(), mine)
        return mine

    def home(self, uid):
        """Their book libraries and what they're part way through."""
        libs = [{"id": lb.get("id"), "name": lb.get("name") or "Books"}
                for lb in (self.req(uid, "GET", "/api/libraries") or {}).get("libraries") or []
                if lb.get("mediaType", "book") == "book"]
        prog = self._progress(uid, fresh=True)
        going = [card(it, prog.get(it.get("id"))) for it in
                 (self.req(uid, "GET", "/api/me/items-in-progress?limit=20") or {}).get("libraryItems") or []
                 if it.get("mediaType", "book") == "book"]
        return {"libraries": libs, "going": going, "user": self.status(uid)["user"], "admin": self.admin(uid)}

    # ------------------------------------------------------------ refreshing a library
    def admin(self, uid):
        """Are they an Audiobookshelf admin (who may scan its libraries)?"""
        return self._kind.get(uid) in ("root", "admin")

    def scanning(self, uid, lib):
        """Is Audiobookshelf scanning that library now? (its "library-scan" task, unfinished)"""
        if not ITEM.fullmatch(str(lib)):
            raise BooksError("Bad library", 400)
        libs = set(self._book_libs(uid)) if lib == ALL else {lib}     # (All Libraries: any of them)
        tasks = (self.req(uid, "GET", "/api/tasks") or {}).get("tasks") or []
        return any(t.get("action") == "library-scan" and (t.get("data") or {}).get("libraryId") in libs
                   and not t.get("isFinished") for t in tasks)

    def scan(self, uid, lib):
        """Have Audiobookshelf look in a library's folders for new books (and ones gone or
        changed), as it does on its own schedule. Admins only (Audiobookshelf's rule). It
        answers at once and scans on; scanning() says when it's done."""
        if not ITEM.fullmatch(str(lib)):
            raise BooksError("Bad library", 400)
        if lib == ALL:                          # (every one of them)
            for lb in self._book_libs(uid):
                self.scan(uid, lb)
            return {"scanning": True}
        with self._scan_lock:
            s = self._scans.get(lib)
            fresh = not s or s.get("end")
            if fresh:                           # (one going already: theirs stays as it is)
                self._scans[lib] = {"lib": lib, "name": "", "by": uid, "start": time.time(), "before": self._total(uid, lib)}
        try:
            self.req(uid, "POST", f"/api/libraries/{lib}/scan")
        except BooksError as e:
            if fresh:
                with self._scan_lock:
                    self._scans.pop(lib, None)
            if e.status == 403:
                self._kind[uid] = "user"        # (no longer an admin, then)
                raise BooksError("Only an Audiobookshelf admin can refresh the library", 403) from None
            raise
        return {"scanning": True}

    def _total(self, uid, lib):
        """How many books a library has (None: couldn't tell)."""
        try:
            r = self.req(uid, "GET", f"/api/libraries/{lib}/items?limit=1&page=0&minified=1", timeout=10) or {}
            return int(r.get("total") or 0)
        except (BooksError, ValueError, TypeError):
            return None

    def scans(self, prefer=None, recent=900):
        """Library scans going and lately done, for Activity: [{"lib", "name", "by" (who asked
        for it here; None: Audiobookshelf's own, on its schedule or seeing a folder change),
        "going", "start", "end", "added" (books more than before, or None)}].
        From Audiobookshelf's tasks, which anyone signed in there may see: asked as `prefer`
        (the owner) if they're signed in, else anyone who is. It drops a task once it's
        finished, so a scan gone from them is done."""
        url = self.server_url()
        signed = [u for u, p in list(self._people.items()) if url and p.get("url") == url]
        asker = prefer if prefer in signed else (signed[0] if signed else None)
        now = time.time()
        with self._scan_lock:
            tasks = None
            if asker:
                try:
                    tasks = (self.req(asker, "GET", "/api/tasks", timeout=5) or {}).get("tasks") or []
                except BooksError:
                    pass
            if tasks is not None:
                running = {}
                for t in tasks:
                    d = t.get("data") or {}
                    if t.get("action") == "library-scan" and d.get("libraryId") and not t.get("isFinished"):
                        running[str(d["libraryId"])] = d.get("libraryName") or ""
                for lib, name in running.items():
                    s = self._scans.get(lib)
                    if not s or s.get("end"):   # (one Audiobookshelf started itself)
                        s = self._scans[lib] = {"lib": lib, "name": "", "by": None, "start": now,
                                                "before": self._total(asker, lib) if ITEM.fullmatch(lib) else None}
                    s["name"] = name or s["name"]
                    s["seen"] = True
                for lib, s in self._scans.items():
                    # (gone: done; one asked for here and never seen going was a quick one)
                    if not s.get("end") and lib not in running and (s.get("seen") or now - s["start"] > 3):
                        s["end"] = now
                        after = self._total(asker, lib)
                        s["added"] = after - s["before"] if after is not None and s.get("before") is not None else None
            for lib in [k for k, s in self._scans.items() if s.get("end") and now - s["end"] > recent]:
                del self._scans[lib]
            return [{"lib": s["lib"], "name": s["name"] or "Library", "by": s["by"], "going": not s.get("end"),
                     "start": s["start"], "end": s.get("end"), "added": s.get("added")}
                    for s in sorted(self._scans.values(), key=lambda s: -s["start"])]

    def _book_libs(self, uid):
        """Their book libraries' ids, in Audiobookshelf's order (kept a minute)."""
        got = self._libs.get(uid)
        if got and time.time() - got[0] < 60:
            return got[1]
        gen = self._gen.get(uid, 0)
        ids = [lb["id"] for lb in (self.req(uid, "GET", "/api/libraries") or {}).get("libraries") or []
               if lb.get("mediaType", "book") == "book" and ITEM.fullmatch(str(lb.get("id") or ""))]
        with self._lock:
            if self._gen.get(uid, 0) == gen:  # (as _progress)
                self._libs[uid] = (time.time(), ids)
        return ids

    def _every(self, uid, lib, what, sort):
        """A library's whole list of items or series (500 at a time)."""
        out, page = [], 0
        while page < 200:
            r = self.req(uid, "GET", f"/api/libraries/{lib}/{what}?limit=500&page={page}&sort={sort}&minified=1", timeout=60) or {}
            got = r.get("results") or []
            out += got
            page += 1
            if not got or len(out) >= int(r.get("total") or 0):
                break
        return out

    def _library_all(self, uid, page, sort, view):
        """All Libraries: every book library's books (or series) as one list, sorted here. The
        whole of it is read for the first page and kept for the pages after (and ten minutes)."""
        prog = self._progress(uid)
        n = 60
        gen = self._gen.get(uid, 0)
        got = self._all.get((uid, view))
        if page == 0 or not got or time.time() - got[0] > 600:
            every = {}
            for lb in self._book_libs(uid):
                if view == "series":            # (a series is a library's own: by its id)
                    for s in self._every(uid, lb, "series", "name"):
                        k = s.get("id") or s.get("name")
                        if k in every:
                            have = {b.get("id") for b in every[k]["books"]}
                            every[k]["books"] += [b for b in s.get("books") or [] if b.get("id") not in have]
                        else:
                            every[k] = {**s, "books": list(s.get("books") or [])}
                else:
                    for it in self._every(uid, lb, "items", "media.metadata.title"):
                        every.setdefault(it.get("id"), it)
            got = (time.time(), list(every.values()))
            with self._lock:
                if self._gen.get(uid, 0) == gen:
                    self._all[(uid, view)] = got
        rows = got[1]

        def low(v):
            return str(v or "").casefold()
        if view == "series":
            def last(s):
                return max([b.get("addedAt") or 0 for b in s["books"]] or [0])
            key = {"added": lambda s: -(s.get("addedAt") or 0), "recent": lambda s: -last(s)}.get(
                sort, lambda s: (low(s.get("nameIgnorePrefix") or s.get("name")), low(s.get("name"))))
            rows = sorted(rows, key=key)[page * n:(page + 1) * n]
            return {"series": [self._series_card(s, s["books"], prog) for s in rows],
                    "total": len(got[1]), "page": page, "per": n}

        def md(it):
            return _meta(it)[1]
        key = {"author": lambda it: (low(md(it).get("authorName")), low(md(it).get("title"))),
               "added": lambda it: -(it.get("addedAt") or 0)}.get(sort, lambda it: (low(md(it).get("title")), low(md(it).get("authorName"))))
        rows = sorted(rows, key=key)[page * n:(page + 1) * n]
        return {"books": [card(it, prog.get(it.get("id"))) for it in rows], "total": len(got[1]), "page": page, "per": n}

    def library(self, uid, lib, page=0, sort="title", view="books"):
        """A page of their library: its books, or (view "series") its series."""
        if lib == ALL:
            return self._library_all(uid, int(page), sort, view)
        if not ITEM.fullmatch(str(lib)):
            raise BooksError("Bad library", 400)
        prog = self._progress(uid)
        n = 60
        if view == "series":
            by = {"added": "addedAt&desc=1", "recent": "lastBookAdded&desc=1"}.get(sort, "name")
            r = self.req(uid, "GET", f"/api/libraries/{lib}/series?limit={n}&page={int(page)}&sort={by}&minified=1") or {}
            return {"series": [self._series_card(s, s.get("books") or [], prog) for s in r.get("results") or []],
                    "total": r.get("total") or 0, "page": int(page), "per": n}
        by = {"title": "media.metadata.title", "author": "media.metadata.authorName", "added": "addedAt&desc=1"}.get(sort, "media.metadata.title")
        r = self.req(uid, "GET", f"/api/libraries/{lib}/items?limit={n}&page={int(page)}&sort={by}&minified=1") or {}
        return {"books": [card(it, prog.get(it.get("id"))) for it in r.get("results") or []],
                "total": r.get("total") or 0, "page": int(page), "per": n}

    @staticmethod
    def _series_card(s, books, prog):
        cards = [card(b, prog.get(b.get("id"))) for b in books]
        return {"id": s.get("id"), "name": s.get("name") or "", "count": len(cards) or s.get("numBooks") or 0,
                "cover": cards[0]["id"] if cards else None, "done": sum(c["finished"] for c in cards),
                "going": any(c["at"] > 0 and not c["finished"] for c in cards),
                "duration": sum(c["duration"] or 0 for c in cards),
                "books": [c["id"] for c in cards if c.get("id")]}

    def _filtered(self, uid, lib, group, value, sort="media.metadata.title", limit=100):
        """Books in the library by an author's id, a series' id or a narrator's name."""
        f = urllib.parse.quote(base64.b64encode(str(value).encode()).decode(), safe="")
        r = self.req(uid, "GET", f"/api/libraries/{lib}/items?limit={limit}&page=0&sort={sort}&minified=1&filter={group}.{f}") or {}
        return r.get("results") or []

    def series(self, uid, lib, sid):
        """A series' books, in order (with their place in it)."""
        if not ITEM.fullmatch(str(lib)) or not ITEM.fullmatch(str(sid)):
            raise BooksError("Bad series", 400)
        prog = self._progress(uid)
        if lib == ALL:                          # (All Libraries: whichever has it)
            items, seen = [], set()
            for lb in self._book_libs(uid):
                for it in self._filtered(uid, lb, "series", sid, "sequence", 200):
                    if it.get("id") not in seen:
                        seen.add(it.get("id"))
                        items.append(it)
        else:
            items = self._filtered(uid, lib, "series", sid, "sequence", 200)
        name = ""
        books = []
        for it in items:
            c = card(it, prog.get(it.get("id")))
            c["seq"] = _sequence(it, sid)
            for x in (_meta(it)[1].get("series") or []):
                if isinstance(x, dict) and x.get("id") == sid:
                    name = name or x.get("name") or ""
            books.append(c)
        if not name and books:                  # (minified: "Name #2, Other #5")
            name = re.sub(r"\s+#[^,]*$", "", (books[0]["series"] or "").split(",")[0]).strip()
        return {"id": sid, "name": name, "books": books, "duration": sum(b["duration"] or 0 for b in books)}

    def search(self, uid, lib, q):
        """Books by title, and by author, narrator or series: Audiobookshelf's search finds
        those as authors, narrators and series, so their books are looked up too."""
        if lib == ALL:
            return self._search_all(uid, q)
        if not ITEM.fullmatch(str(lib)):
            raise BooksError("Bad library", 400)
        prog = self._progress(uid)
        r = self.req(uid, "GET", f"/api/libraries/{lib}/search?q={urllib.parse.quote(q)}&limit=12") or {}
        out = {"q": q, "books": [card(b.get("libraryItem") or b, prog.get((b.get("libraryItem") or b).get("id")))
                                 for b in r.get("book") or []],
               "series": [self._series_card(s.get("series") or {}, s.get("books") or [], prog) for s in r.get("series") or []],
               "authors": [], "narrators": []}
        for key, group, find in (("authors", "authors", lambda a: a.get("id")), ("narrators", "narrators", lambda a: a.get("name"))):
            for a in (r.get(key) or [])[:3]:
                v = find(a) if isinstance(a, dict) else None
                if not v:
                    continue
                try:
                    books = [card(it, prog.get(it.get("id"))) for it in self._filtered(uid, lib, group, v, limit=40)]
                except BooksError:
                    continue                    # (that one's books: left out, not the whole search)
                if books:
                    out[key].append({"name": a.get("name") or v, "books": books})
        return out

    def _search_all(self, uid, q):
        """A search of every book library, as one (a library that can't be searched is left out)."""
        found, err = [], None
        for lb in self._book_libs(uid):
            try:
                found.append(self.search(uid, lb, q))
            except BooksError as e:
                err = e
        if not found and err:
            raise err
        out = {"q": q, "books": [], "series": [], "authors": [], "narrators": []}
        seen = set()
        for r in found:
            for b in r["books"]:
                if b["id"] not in seen:
                    seen.add(b["id"])
                    out["books"].append(b)
            for sr in r["series"]:
                have = next((x for x in out["series"] if x["id"] == sr["id"]), None)
                if not have:
                    out["series"].append(sr)
                    continue
                new = [i for i in sr["books"] if i not in have["books"]]
                have["books"] += new
                have["count"] += len(new)
                have["done"] += sr["done"] if new else 0
                have["going"] = have["going"] or sr["going"]
                have["duration"] += sr["duration"] if new else 0
            for key in ("authors", "narrators"):
                for a in r[key]:
                    have = next((x for x in out[key] if x["name"] == a["name"]), None)
                    if have:
                        ids = {b["id"] for b in have["books"]}
                        have["books"] += [b for b in a["books"] if b["id"] not in ids]
                    else:
                        out[key].append(a)
        return out

    def item(self, uid, iid):
        """A book: about it, its chapters, where they're up to, and its queue tracks."""
        if not ITEM.fullmatch(str(iid)):
            raise BooksError("Bad book", 400)
        it = self.req(uid, "GET", f"/api/items/{iid}?expanded=1&include=progress") or {}
        m, md = _meta(it)
        files = m.get("tracks") or []
        ebook = m.get("ebookFile") or {}
        if it.get("mediaType", "book") != "book" or not (files or ebook):
            raise BooksError("That book has no audio to play", 404)
        title, n = md.get("title") or "Untitled", len(files)
        tracks, starts = [], {}
        # (its series' names, for the visualiser's themes: a book of a series brings the series' theme,
        # viztheme.js song(); "The Empyrean", not "The Empyrean #2")
        names = ([str(x.get("name") or "").strip() for x in md.get("series") or [] if isinstance(x, dict)]
                 or [re.sub(r"\s+#[\w.]+$", "", s.strip()) for s in str(md.get("seriesName") or "").split(", ")])
        series = ", ".join(dict.fromkeys(s for s in names if s))
        for k, f in enumerate(files):
            ino = str(f.get("ino") or "")
            if not re.fullmatch(r"\d{1,24}", ino):
                raise BooksError("Audiobookshelf gave a file StormAmp can't play", 502)
            start, dur = float(f.get("startOffset") or 0), float(f.get("duration") or 0)
            starts[ino] = start
            name = ((f.get("metaTags") or {}).get("tagTitle") or "").strip()
            tracks.append({"ratingKey": f"abs-{ino}-{iid}", "title": title if n == 1 else (name if name and name != title else f"Part {k + 1} of {n}"),
                           "artist": md.get("authorName") or "", "album": title, "albumKey": f"abs-{iid}",
                           "duration": round(dur * 1000), "file": (f.get("metadata") or {}).get("filename") or "",
                           "book": iid, "start": start, **({"series": series} if series else {})})
        duration = float(m.get("duration") or sum(t["duration"] for t in tracks) / 1000)
        self._items[(uid, iid)] = (time.time(), starts, duration)
        out = card(it)
        out.update({"libraryId": it.get("libraryId") or "",
                    "inSeries": [{"id": x.get("id"), "name": x.get("name") or ""} for x in md.get("series") or []
                                 if isinstance(x, dict) and ITEM.fullmatch(str(x.get("id") or ""))],
                    "description": md.get("descriptionPlain") or "", "year": md.get("publishedYear") or "",
                    "duration": duration, "tracks": tracks,
                    "ebookFile": {"format": str(ebook.get("ebookFormat") or "").lower(),
                                  "size": (ebook.get("metadata") or {}).get("size") or 0,
                                  "name": (ebook.get("metadata") or {}).get("filename") or "",
                                  # (when the file last changed: a damaged EPUB is tried again only once it has)
                                  "changed": (ebook.get("metadata") or {}).get("mtimeMs") or 0} if ebook else None,
                    "ebookAt": (it.get("userMediaProgress") or {}).get("ebookLocation") or "",
                    "chapters": [{"title": c.get("title") or "", "start": float(c.get("start") or 0)} for c in m.get("chapters") or []]})
        return out

    def has_file(self, uid, iid, ino=None):
        """Whether this person can see this book in Audiobookshelf now and, with `ino`, that it's one of its
        audio files (2026-11-20, for read-along text: that's kept here, so Audiobookshelf isn't asked for it and
        never got to say no). Asked of Audiobookshelf as them and kept CAN_SECS; raises as item does when they're
        signed out or it isn't theirs to see. With Audiobookshelf out of reach, what it last said stands."""
        if not ITEM.fullmatch(str(iid)):
            raise BooksError("Bad book", 400)
        self._tokens(uid)                       # (signed out: no)
        with self._lock:
            gen, got = self._gen.get(uid, 0), self._can.get((uid, iid))
        if not got or time.time() - got[0] > CAN_SECS or (ino is not None and str(ino) not in got[1]):
            try:
                it = self.item(uid, iid)
            except BooksError as e:
                if not got or e.status in (400, 401, 403, 404):
                    raise
            else:
                got = (time.time(), {t["ratingKey"].split("-")[1] for t in it["tracks"]})
                with self._lock:
                    if self._gen.get(uid, 0) == gen:
                        self._can[(uid, iid)] = got
        return ino is None or str(ino) in got[1]

    def shelf(self, uid, ids):
        """Their My books (StormAmp's, kept in prefs.json: books they've picked from the shared
        library), as the Books pages list them, with where they're up to: {"books", "gone"}
        (gone: ones Audiobookshelf hasn't got any more)."""
        ids = [i for i in ids if ITEM.fullmatch(str(i))][:500]
        prog = self._progress(uid)

        def one(iid):
            try:
                return iid, self.req(uid, "GET", f"/api/items/{iid}") or {}
            except BooksError as e:
                if e.status == 404:
                    return iid, None
                if e.status == 401:             # (signed out: the whole page says so)
                    raise
                return iid, e                   # (this one only: left out, the rest shown, audit 2026-12-11 L6)
        with concurrent.futures.ThreadPoolExecutor(6) as ex:
            got = list(ex.map(one, ids))
        bad = [(iid, it) for iid, it in got if isinstance(it, BooksError)]
        if bad and len(bad) == len(got):        # (none could be had: Audiobookshelf itself is the trouble)
            raise bad[0][1]
        for iid, e in bad:
            print(f"Audiobookshelf: {uid}'s My Books: {iid} left out ({e.status}: {e})", flush=True)
        books = [card(it, prog.get(iid)) for iid, it in got
                 if isinstance(it, dict) and it and it.get("mediaType", "book") == "book"]
        return {"books": books, "gone": [iid for iid, it in got if it is None]}

    def near(self, uid, iid):
        """The books either side of this one in its series (its first, if it's in more than
        one): {"prev", "next"}, each {"id", "title"} or None. Not in a series: both None."""
        b = self.item(uid, iid)
        if not b["inSeries"] or not ITEM.fullmatch(str(b["libraryId"])):
            return {"prev": None, "next": None, "series": ""}
        s = self.series(uid, b["libraryId"], b["inSeries"][0]["id"])
        ids = [x["id"] for x in s["books"]]
        k = ids.index(iid) if iid in ids else -1
        one = lambda j: {"id": s["books"][j]["id"], "title": s["books"][j]["title"]} if k >= 0 and 0 <= j < len(ids) else None
        return {"prev": one(k - 1), "next": one(k + 1), "series": s["name"]}

    def finish(self, uid, iid, done):
        """Mark a book finished (or not) in Audiobookshelf, keeping where they're up to. Marked
        finished, it stays so while they listen on from there (a player's reports would
        otherwise say it isn't): going back, or starting it again, unmarks it."""
        if not ITEM.fullmatch(str(iid)):
            raise BooksError("Bad book", 400)
        b = self.item(uid, iid)
        p = self._progress(uid, fresh=True).get(iid) or {}
        at, duration = float(p.get("currentTime") or b["at"] or 0), float(b["duration"] or 0)
        self.req(uid, "PATCH", f"/api/me/progress/{iid}", {
            "currentTime": at, "duration": duration, "isFinished": bool(done),
            "progress": 1 if done else ((at / duration) if duration else 0)})
        if done and at >= HOLD_MIN:
            self._held[(uid, iid)] = at
        else:
            # (marked finished before it was started, or near its start: not held, so listening to it is starting it,
            # which unmarks it. Held at 0, every later report kept it finished, audit 2026-12-11 L5)
            self._held.pop((uid, iid), None)
        mine = self._mine.get(uid)
        if mine:
            mine[1][iid] = {**mine[1].get(iid, {}), "libraryItemId": iid, "currentTime": at, "isFinished": bool(done),
                            "progress": 1 if done else ((at / duration) if duration else 0)}
        return {"id": iid, "finished": bool(done), "at": at}

    # ------------------------------------------------------------ ebooks
    def open_ebook(self, uid, iid, rng=None):
        """A book's ebook file (EPUB, PDF...), Range and all (the caller reads and closes it)."""
        if not ITEM.fullmatch(str(iid)):
            raise BooksError("Bad book", 400)
        return self.req(uid, "GET", f"/api/items/{iid}/ebook", raw=True, timeout=60,
                        headers={"Range": rng} if rng else None)

    def _newer_there(self, uid, iid, when):
        """A place saved on a device while it had no connection (`when`: then, in ms) is older
        than what Audiobookshelf has now (saved since, on another device, say): so it's left."""
        if when is None:
            return False
        p = self._progress(uid, fresh=True).get(iid) or {}
        return (p.get("lastUpdate") or 0) > when

    def ebook_place(self, uid, iid, location, progress, when=None):
        """Where they're up to in a book's ebook (an EPUB CFI, as Audiobookshelf's own reader
        keeps it, and how far through), kept in Audiobookshelf; their listening place stays.
        `when` (ms): saved then on a device with no connection, sent now: not if Audiobookshelf
        has a newer place for it ({"skipped": True})."""
        if not ITEM.fullmatch(str(iid)):
            raise BooksError("Bad book", 400)
        location = str(location or "")
        if len(location) > 1000 or (location and not location.startswith("epubcfi(")):
            raise BooksError("That isn't a place in an ebook", 400)
        try:
            progress = min(1.0, max(0.0, float(progress or 0)))
        except (TypeError, ValueError):
            raise BooksError("That isn't a place in an ebook", 400) from None
        if self._newer_there(uid, iid, when):
            return {"id": iid, "skipped": True}
        self.req(uid, "PATCH", f"/api/me/progress/{iid}", {"ebookLocation": location, "ebookProgress": progress})
        mine = self._mine.get(uid)
        if mine:
            mine[1][iid] = {**mine[1].get(iid, {}), "libraryItemId": iid, "ebookLocation": location, "ebookProgress": progress}
        return {"id": iid, "at": location, "progress": progress}

    def cover(self, uid, iid, size):
        with self.req(uid, "GET", f"/api/items/{iid}/cover?width={int(size)}&format=jpeg", raw=True, timeout=15) as r:
            return r.read(), r.headers.get("Content-Type") or "image/jpeg"

    def open_file(self, uid, iid, ino, rng=None):
        """A book's audio file, Range and all (the caller reads and closes it)."""
        return self.req(uid, "GET", f"/api/items/{iid}/file/{ino}", raw=True, timeout=30,
                        headers={"Range": rng} if rng else None)

    # ------------------------------------------------------------ where they're up to
    def report(self, uid, rk, state, ms, dur_ms, when=None):
        """A player's Now Playing report for a book's file (playing / paused / stopped, how far
        in): Audiobookshelf hears where they're up to in the book. Positions in a file's first
        few seconds don't count: a player starting a file (a book, the next part, a resume
        that seeks on once loaded) reports from 0 before it's where it's going.
        `when` (ms): a report a device kept while it had no connection, sent now: it goes in
        only if Audiobookshelf hasn't a newer place for the book (from another device since).
        That's done before answering (raising BooksError if it can't be), so the device keeps
        it to send again rather than it being lost (Audiobookshelf away, say)."""
        m = RK.fullmatch(str(rk))
        if not m or state not in ("playing", "paused", "stopped"):
            return False
        if ms < SETTLING * 1000:
            return True
        if when is not None:
            iid = m.group(2)
            if self._newer_there(uid, iid, when):
                print(f"Audiobookshelf: a place {uid} saved in {iid} with no connection is older than "
                      f"where they're up to now: left as it is", flush=True)
                return True
            self._send(uid, iid, m.group(1), ms / 1000)
            self._sent[(uid, iid)] = time.time()
            return True
        self._q.put((uid, m.group(2), m.group(1), state, ms / 1000, None))
        return True

    def _reporter(self):
        while True:
            uid, iid, ino, state, sec, when = self._q.get()
            key = (uid, iid)
            if when is None and state == "playing" and time.time() - self._sent.get(key, 0) < SYNC_EVERY:
                continue
            try:
                if self._newer_there(uid, iid, when):
                    print(f"Audiobookshelf: a place {uid} saved in {iid} with no connection is older than "
                          f"where they're up to now: left as it is", flush=True)
                    continue
                self._send(uid, iid, ino, sec)
                self._sent[key] = time.time()
            except BooksError as e:
                print(f"Audiobookshelf: couldn't save where {uid} is up to in {iid}: {e}")
            except Exception as e:      # (never let the reporter stop)
                print(f"Audiobookshelf: progress update failed: {e!r}")

    def _send(self, uid, iid, ino, sec):
        got = self._items.get((uid, iid))
        if not got or ino not in got[1] or time.time() - got[0] > 6 * 3600:
            self.item(uid, iid)
            got = self._items.get((uid, iid))
        if not got or ino not in got[1]:
            return
        _, starts, duration = got
        at = min(starts[ino] + sec, duration) if duration else starts[ino] + sec
        done = bool(duration) and at >= duration - FINISHED
        held = self._held.get((uid, iid))
        if held is not None:                    # (marked finished: so it stays, unless they've gone back)
            if at >= held - 30:
                done = True
            else:
                self._held.pop((uid, iid), None)
        if done and duration and at >= duration - FINISHED:
            self._held[(uid, iid)] = at         # (listened to the end: the reports after it don't unmark it)
        self.req(uid, "PATCH", f"/api/me/progress/{iid}", {
            "currentTime": at, "duration": duration, "progress": (at / duration) if duration else 0, "isFinished": done})
        mine = self._mine.get(uid)
        if mine:
            mine[1][iid] = {**mine[1].get(iid, {}), "libraryItemId": iid, "currentTime": at,
                            "progress": (at / duration) if duration else 0, "isFinished": done}

    def wait_idle(self, secs=5):
        """(tests) until the reports so far have gone."""
        until = time.time() + secs
        while not self._q.empty() and time.time() < until:
            time.sleep(0.05)
        time.sleep(0.2)
