"""Audiobooks' read-along text: a book's words with their times, shown in Now Playing's Lyrics
tab as it's read (highlighted, scrolling along, a tap goes there).

Made on request (the owner, on a book's page) by a transcriber elsewhere on the network:
transcriber/server.py (faster-whisper on a machine with a GPU). This sends it the book's audio
files one at a time, as they come from Audiobookshelf (as the owner), asks how each is going,
and keeps what comes back. Books wait their turn, one at a time, in the order asked for; a
restart carries on where it was (the file it was on starts again).

settings.json "transcriber": {"url", "key" (DPAPI)}: the owner's (Settings, on a book's page).
Kept, beside settings.json:
  readalong/<item id>.json   {"title", "files": {"<ino>": {"lines": [{"t", "end", "text"}], "duration"}},
                              "inos": [the book's files in order], "made"}: what's done so far
  readalong/queue.json       [{"iid", "uid", "title"}]: books waiting (the first one is being made)
  readalong/<item id>.ebook.json  {"key": [files lined up], "state": ok | poor | none | failed,
                              "matched", "files": {"<ino>": [lines]}}: the text in the ebook's
                              words (ebooktext.py), when the book has an EPUB
The text is the book's, not anyone's: everyone who plays that book sees it. In the ebook's
words when there's an EPUB that matches the narration (unless they choose Whisper's).
"""
import jsonstore
import json
import os
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import audiobooks
import ebooktext

ITEM = re.compile(r"[A-Za-z0-9_-]{1,64}")
ADOPT_AGAIN = 600     # seconds before a book with no text is looked for again under an old id (adopt)
POLL = 2             # seconds between asking the transcriber how a file's going
TRIES = 3            # a file that fails this many times stops the book (the error's shown)
RETRY_WAIT = 10      # seconds before trying a failed file again (times the try)
EBOOK_MAX = 100_000_000    # an EPUB bigger than this isn't read for its words
# ids that name a file of the folder's own, or one Windows keeps for a device: never a book (audit 2026-12-11 M3:
# "queue" read queue.json as a book, and an owner's remove of "queue" deleted the line itself)
RESERVED = {"queue", "con", "prn", "aux", "nul", *(f"com{i}" for i in range(10)), *(f"lpt{i}" for i in range(10))}


class ReadAlongError(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def _read(path, default):
    # (a file Windows has open elsewhere for a moment is asked again, not taken as no file - that threw away a book's
    # finished text; a damaged one is kept aside, audit 2026-11-20)
    try:
        return jsonstore.load(path, default)
    except OSError:
        return default


def _write(path, data):
    # (its own .tmp: a book's file is written by the one making it and by a request asking for it again)
    tmp = f"{path}.{threading.get_ident()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    # On Windows a file can't be put in place while something has it open, and a book's file is read whenever
    # a page asks how it's coming along: every couple of seconds while it's being made. That read lasts a moment,
    # so the save waits for it (2026-11-20: it didn't, and now and then a book stopped as failed, PermissionError).
    for attempt in range(40):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if attempt == 39:
                try:
                    os.remove(tmp)
                except OSError:
                    pass
                raise
            time.sleep(0.05)


class Transcriber:
    """transcriber/server.py, over HTTP."""

    def __init__(self, url, key):
        self.url, self.key = url.rstrip("/"), key

    def call(self, method, path, data=None, length=None, timeout=30):
        h = {"Authorization": "Bearer " + self.key}
        if length is not None:
            h["Content-Length"] = str(length)
            h["Content-Type"] = "application/octet-stream"
        req = urllib.request.Request(self.url + path, data=data, headers=h, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            try:
                msg = json.loads(e.read() or b"{}").get("error") or e.reason
            except ValueError:
                msg = e.reason
            raise ReadAlongError("The transcriber: " + ("the key is wrong" if e.code == 401 else str(msg)), e.code) from None
        except (urllib.error.URLError, OSError) as e:
            err = ReadAlongError(f"Couldn't reach the transcriber at {self.url} ({getattr(e, 'reason', e)})", 502)
            err.unreachable = True          # (its job, if it has one, may well still be going)
            raise err from None

    def health(self):
        return self.call("GET", "/health", timeout=8)


class ReadAlong:
    def __init__(self, folder, books, config):
        """books: audiobooks.Books (the audio, as whoever asked); config(): {"url", "key"} or None."""
        self.dir, self.books, self.config = folder, books, config
        os.makedirs(folder, exist_ok=True)
        self.lock = threading.Condition()
        self.queue = [q for q in _read(self._qpath(), []) if isinstance(q, dict) and ITEM.fullmatch(str(q.get("iid", "")))]
        for q in self.queue:     # (kept from before each asking had its own name)
            q.setdefault("run", secrets.token_hex(8))
        self.now = None          # the book being made: {"iid", "file": k of n, "at": seconds in, "dur", "job"}
        self.errors = {}         # iid -> why it stopped (until it's asked for again)
        # askings to stop, by their own name ("run"). 2026-11-20: it was by book, so stopping one and asking again
        # straight away shared the mark: the new asking wiped it, and the old one, ending, took the new one out
        # of the line and called it failed
        self.cancel = set()
        self.finished = []       # lately ended, newest last (Activity): {"iid", "title", "at", "result": done | failed | stopped, "error"}
        self.ebook_busy = set()  # books being lined up with their ebook
        self._adopt_tried = {}   # book id -> when its old text was last looked for (adopt)
        self._index = {}         # book id -> (mtime, (title, inos, durations)) of the text saved for it
        threading.Thread(target=self._worker, daemon=True).start()

    # ------------------------------------------------------------ files
    def _qpath(self):
        return os.path.join(self.dir, "queue.json")

    def _bpath(self, iid):
        return os.path.join(self.dir, iid + ".json")

    def _epath(self, iid):
        return os.path.join(self.dir, iid + ".ebook.json")

    def _save_queue(self):
        _write(self._qpath(), self.queue)

    def _check(self, iid):
        if not ITEM.fullmatch(str(iid)) or str(iid).casefold() in RESERVED:
            raise ReadAlongError("Bad book", 400)
        return str(iid)

    # ------------------------------------------------------------ what's asked
    def status(self, iid):
        """How a book's read-along text stands: state none | queued | making | done | partial
        | failed; files done of all; progress 0..1 (by length); place in line."""
        iid = self._check(iid)
        b = _read(self._bpath(iid), None)
        inos = (b or {}).get("inos") or []
        files = (b or {}).get("files") or {}
        done = [i for i in inos if i in files]
        out = {"files": len(inos), "done": len(done), "progress": 0.0, "error": self.errors.get(iid)}
        with self.lock:
            waiting = [q["iid"] for q in self.queue]
            # (who asked, read with the line it's from: read after the lock was let go, a shorter line gave an
            # IndexError or the wrong person, audit 2026-12-11 L16)
            by = next((q.get("uid") for q in self.queue if q["iid"] == iid), None)
            now = dict(self.now) if self.now and self.now["iid"] == iid else None
        total = sum(float((b or {}).get("durations", {}).get(i) or 0) for i in inos) or 0
        had = sum(float(files[i].get("duration") or 0) for i in done)
        if now:
            had += now.get("at") or 0
            out["stage"] = now.get("stage")      # sending | queued (behind another at the transcriber) | starting | running
        if total:
            out["progress"] = round(min(1.0, had / total), 4)
        elif inos:
            out["progress"] = round(len(done) / len(inos), 4)
        if iid in waiting:
            out["state"] = "making" if waiting.index(iid) == 0 else "queued"
            out["place"] = waiting.index(iid)
            out["by"] = by                                         # (who asked: they can stop it)
        elif inos and len(done) == len(inos):
            out["state"], out["progress"] = "done", 1.0
        elif out["error"]:
            out["state"] = "failed"
        elif done:
            out["state"] = "partial"
        else:
            out["state"] = "none"
        out["ebook"] = self.ebook_info(iid)
        return out

    def start(self, uid, iid):
        """Make (or carry on making) a book's text: it joins the line. uid: who asked (the audio
        comes from Audiobookshelf as them)."""
        iid = self._check(iid)
        cfg = self.config()
        if not cfg:
            raise ReadAlongError("Set up the transcriber first (on a book's page: Read-along text › Set up)")
        it = self.books.item(uid, iid)                      # (the book's files, as the owner sees them)
        if not it["tracks"]:
            raise ReadAlongError("That book is an ebook only: there's no audio to make text from")
        inos = [t["ratingKey"].split("-")[1] for t in it["tracks"]]
        b = _read(self._bpath(iid), None) or {"files": {}}
        b["files"] = {k: v for k, v in (b.get("files") or {}).items() if k in inos}   # (text for files it hasn't now: gone)
        b.update({"title": it.get("title") or "", "inos": inos,
                  "durations": {t["ratingKey"].split("-")[1]: round(t["duration"] / 1000, 2) for t in it["tracks"]}})
        _write(self._bpath(iid), b)
        with self.lock:
            self.errors.pop(iid, None)
            if not any(q["iid"] == iid for q in self.queue):
                self.queue.append({"iid": iid, "uid": uid, "title": b["title"], "run": secrets.token_hex(8)})
                self._save_queue_said()
            self.lock.notify_all()
        return self.status(iid)

    def activity(self, recent):
        """For the header's Activity: the books being made or waiting (in line order, with how far
        along), and those that ended in the last `recent` seconds."""
        with self.lock:
            line = [dict(q) for q in self.queue]
            ended = [dict(f) for f in self.finished if time.time() - f["at"] < recent]
        going = []
        for k, q in enumerate(line):
            try:
                st = self.status(q["iid"])
            except ReadAlongError:
                continue
            going.append({"iid": q["iid"], "title": q.get("title") or "", "by": q.get("uid"), "state": st["state"], "place": k, "stage": st.get("stage"),
                          "progress": st["progress"], "files": st["files"], "done": st["done"]})
        return {"going": going, "ended": ended[::-1]}

    def _ended(self, q, result, error=None):
        # (with self.lock held)
        self.finished = [f for f in self.finished if f["iid"] != q["iid"]][-19:]
        self.finished.append({"iid": q["iid"], "title": q.get("title") or "", "by": q.get("uid"), "at": time.time(), "result": result, "error": error})

    def asked_by(self, iid):
        """Who asked for a book that's waiting or being made (None if it isn't)."""
        with self.lock:
            return next((q["uid"] for q in self.queue if q["iid"] == iid), None)

    def stop(self, iid):
        """Stop making it (what's done so far is kept)."""
        iid = self._check(iid)
        with self.lock:
            self.queue = [q for q in self.queue if q["iid"] != iid]
            self._save_queue_said()
            if self.now and self.now["iid"] == iid:
                self.cancel.add(self.now["run"])
        return self.status(iid)

    def remove(self, iid):
        """Stop, and forget its text."""
        iid = self._check(iid)
        self.stop(iid)
        with self.lock:
            self.errors.pop(iid, None)
        for path in (self._bpath(iid), self._epath(iid)):
            try:
                os.remove(path)
            except OSError:
                pass
        return self.status(iid)

    def text(self, iid, ino, uid=None, words=None):
        """A book file's text, as Now Playing's timed lyrics: {"timed", "lines": [{"t", "text",
        "p"?, "h"?, "w"?}], "from", "ebook"}. In the ebook's words if it has an EPUB that
        matches (lined up the first time it's asked, as `uid`), unless words is "whisper"."""
        iid = self._check(iid)
        f = (_read(self._bpath(iid), None) or {}).get("files", {}).get(str(ino))
        if not f and uid and not os.path.exists(self._bpath(iid)) and self.adopt(uid, iid):
            f = (_read(self._bpath(iid), None) or {}).get("files", {}).get(str(ino))
        if not f and uid:
            f = self._moved(uid, iid, str(ino))
        if not f:
            return None
        if uid:
            self.ensure_ebook(uid, iid)
        info = self.ebook_info(iid)
        if words != "whisper" and info and info["state"] == "ok":
            e = _read(self._epath(iid), None) or {}
            lines = (e.get("files") or {}).get(str(ino))
            if lines is not None:
                return {"timed": True, "book": True, "ebook": True, "ebookState": "ok", "matched": e.get("matched"),
                        "from": "the ebook's words, timed by the read-along text", "lines": lines}
        return {"timed": True, "book": True, "ebook": False, "from": "the book's read-along text (Whisper)",
                "ebookState": info["state"] if info else None, "matched": info.get("matched") if info else None,
                "lines": [{"t": l["t"], "text": l["text"]} for l in f.get("lines") or []]}

    def adopt(self, uid, iid):
        """A book with no text that Audiobookshelf re-added under a new id (2026-11-12: its folder copied or
        moved, and re-scanned): the text made for it under its old id is moved to the new, when the old book is
        gone (Audiobookshelf says 404) and it's the same book: the same title, and the same files in the same
        order, each within 2 s of its length. Whether it did. Asked as `uid`, who can see the book."""
        iid = self._check(iid)
        if os.path.exists(self._bpath(iid)) or time.time() - self._adopt_tried.get(iid, 0) < ADOPT_AGAIN:
            return False
        self._adopt_tried[iid] = time.time()               # (a book with no text: Audiobookshelf asked once in a while)
        index = self._saved_index()
        if not index:
            return False
        try:
            it = self.books.item(uid, iid)
        except Exception:
            return False
        title = (it.get("title") or "").strip().casefold()
        new = [(t["ratingKey"].split("-")[1], (t.get("duration") or 0) / 1000) for t in it.get("tracks") or []]
        if not title or not new:
            return False
        with self.lock:
            busy = {q["iid"] for q in self.queue} | ({self.now["iid"]} if self.now else set())
        for old, (t, inos, durs) in index.items():
            if old == iid or old in busy or t != title or len(inos) != len(new) \
                    or not all(abs(float(durs.get(o) or 0) - d) <= 2 for o, (_, d) in zip(inos, new)):
                continue
            try:
                self.books.item(uid, old)
                continue                                     # (both are there: two copies, each its own)
            except audiobooks.BooksError as e:
                if e.status != 404:
                    continue                                 # (not sure it's gone)
            except Exception:
                continue
            to = {o: n for o, (n, _) in zip(inos, new)}
            with self.lock:
                if os.path.exists(self._bpath(iid)):
                    return True
                b = _read(self._bpath(old), None)
                if not b:
                    continue
                files = b.get("files") or {}
                b.update(inos=[to[o] for o in inos], files={to.get(o, o): v for o, v in files.items()},
                         durations={to.get(o, o): v for o, v in durs.items()}, title=it.get("title") or b.get("title") or "")
                _write(self._bpath(iid), b)
                e = _read(self._epath(old), None)
                if e:
                    e["files"] = {to.get(o, o): v for o, v in (e.get("files") or {}).items()}
                    e["key"] = [to.get(o, o) for o in e.get("key") or []]
                    _write(self._epath(iid), e)
                for path in (self._bpath(old), self._epath(old)):
                    try:
                        os.remove(path)
                    except OSError:
                        pass
                self.errors.pop(old, None)
            return True
        return False

    def _saved_index(self):
        """Each book with text: old id -> (title, folded; its file ids; their lengths), read again only when
        its file changes (they're big)."""
        out = {}
        try:
            names = os.listdir(self.dir)
        except OSError:
            return out
        for name in names:
            iid = name[:-5]
            if not name.endswith(".json") or name.endswith(".ebook.json") or not ITEM.fullmatch(iid) \
                    or iid.casefold() in RESERVED:              # (queue.json is the line, not a book: M3)
                continue
            try:
                mt = os.path.getmtime(self._bpath(iid))
            except OSError:
                continue
            got = self._index.get(iid)
            if not got or got[0] != mt:
                b = _read(self._bpath(iid), None)
                if not isinstance(b, dict):                     # (never a book's: passed over, never a crash)
                    b = {}
                inos, durs = b.get("inos"), b.get("durations")
                got = (mt, (str(b.get("title") or "").strip().casefold(), inos if isinstance(inos, list) else [],
                            durs if isinstance(durs, dict) else {}))
                self._index[iid] = got
            out[iid] = got[1]
        return out

    def check(self, uid, iid, it=None):
        """Is the saved text still for the book's files as Audiobookshelf has them now (asked as `uid`; `it`, the
        book, when it's been fetched already)? "ok": the same files; "moved": they'd got new ids (2026-11-12: files
        moved or copied and re-scanned; the book keeps its id, each file gets a new "ino"), and the text has been
        moved to them, matched by place in the book and length within 2 s; "mismatch": other files (the text's
        for something else); "unknown": Audiobookshelf didn't say; "none": no text saved."""
        if not os.path.exists(self._bpath(iid)):
            return "none"
        if it is None:
            try:
                it = self.books.item(uid, iid)
            except Exception:                                # (Audiobookshelf out of reach, or not theirs)
                return "unknown"
        new = [(t["ratingKey"].split("-")[1], (t.get("duration") or 0) / 1000) for t in it.get("tracks") or []]
        with self.lock:
            b = _read(self._bpath(iid), None)
            if not b:
                return "none"
            old, files, durs = b.get("inos") or [], b.get("files") or {}, b.get("durations") or {}
            if old == [n for n, _ in new]:
                return "ok"
            if (not old or len(old) != len(new) or any(n in files for n, _ in new)
                    or not all(abs(float(durs.get(o) or 0) - d) <= 2 for o, (_, d) in zip(old, new))):
                return "mismatch"
            to = {o: n for o, (n, _) in zip(old, new)}
            b["inos"] = [to[o] for o in old]
            b["files"] = {to.get(o, o): v for o, v in files.items()}
            b["durations"] = {to.get(o, o): v for o, v in durs.items()}
            _write(self._bpath(iid), b)
            e = _read(self._epath(iid), None)
            if e:
                e["files"] = {to.get(o, o): v for o, v in (e.get("files") or {}).items()}
                e["key"] = [to.get(o, o) for o in e.get("key") or []]
                _write(self._epath(iid), e)
        return "moved"

    def _moved(self, uid, iid, ino):
        """A file's text asked for by an id it wasn't saved under: moved to the book's current files if they're
        the ones it was made for (check). The file's text then, or None."""
        if self.check(uid, iid) not in ("moved", "ok"):     # ("ok": moved meanwhile, by another ask)
            return None
        return ((_read(self._bpath(iid), None) or {}).get("files") or {}).get(ino)

    # ------------------------------------------------------------ in the ebook's words
    def ebook_info(self, iid):
        """How the book's text in its ebook's words stands: {"state": making | ok | poor |
        none (no EPUB) | failed, "matched", "error"}, or None (not tried yet)."""
        with self.lock:
            busy = iid in self.ebook_busy
        if busy:
            return {"state": "making"}
        e = _read(self._epath(iid), None)
        if not e:
            return None
        return {"state": e.get("state"), "matched": e.get("matched"), "error": e.get("error")}

    def ensure_ebook(self, uid, iid):
        """Line the book's text up with its ebook (in the background, as `uid`, who can see the
        book), if it hasn't been for the files done so far."""
        b = _read(self._bpath(iid), None)
        if not b:
            return
        done = [i for i in b.get("inos") or [] if i in (b.get("files") or {})]
        if not done:
            return
        e = _read(self._epath(iid), None)
        if e and e.get("key") == done:
            return
        with self.lock:
            if iid in self.ebook_busy:
                return
            self.ebook_busy.add(iid)
        threading.Thread(target=self._ebook_build, args=(uid, iid, done), daemon=True).start()

    def _ebook_build(self, uid, iid, done):
        try:
            res = {"key": done, "made": time.time()}
            try:
                it = self.books.item(uid, iid)
                eb = it.get("ebookFile") or {}
                # (the EPUB as it is now: one that failed is kept as failed until this changes, not fetched again -
                # up to 100 MB - each time the text is asked for, audit 2026-12-11 L11)
                sig = [eb.get("name") or "", eb.get("size") or 0, eb.get("changed") or 0]
                was = _read(self._epath(iid), None)
                if eb.get("format") != "epub":
                    res.update(state="none", format=eb.get("format") or None)
                elif isinstance(was, dict) and was.get("state") == "failed" and was.get("sig") == sig:
                    res.update(state="failed", error=was.get("error"), sig=sig)
                else:
                    res["sig"] = sig
                    with self.books.open_ebook(uid, iid) as r:
                        data = r.read(EBOOK_MAX + 1)
                    if len(data) > EBOOK_MAX:
                        raise ebooktext.EbookError("The EPUB is too big to read its words")
                    b = _read(self._bpath(iid), None)
                    if not b:
                        return
                    files = [(ino, b["files"][ino].get("lines") or []) for ino in done if ino in b["files"]]
                    try:
                        got = ebooktext.build(ebooktext.paragraphs(data), files)
                    except ebooktext.EbookError:
                        raise
                    except Exception as e:      # noqa: BLE001 (anything else wrong with the EPUB is a failure kept)
                        raise ebooktext.EbookError(f"The EPUB couldn't be read ({type(e).__name__})") from None
                    ok = got["matched"] >= ebooktext.MATCH_MIN
                    res.update(state="ok" if ok else "poor", matched=got["matched"], used=got["used"],
                               name=eb.get("name") or "", files=got["files"] if ok else {})
            except ebooktext.EbookError as e:
                res.update(state="failed", error=str(e))
            except audiobooks.BooksError as e:
                print(f"Read-along: couldn't get {iid}'s ebook from Audiobookshelf: {e}", flush=True)
                return                          # (not kept: tried again next time it's asked for)
            if os.path.exists(self._bpath(iid)):    # (not if it was removed meanwhile)
                _write(self._epath(iid), res)
        except Exception:
            import traceback
            traceback.print_exc()
        finally:
            with self.lock:
                self.ebook_busy.discard(iid)

    # ------------------------------------------------------------ making it
    def _save_queue_said(self):
        """_save_queue, a failure said in the log: the line in memory is the one that counts (with self.lock
        held). Audit 2026-12-11 L10: two failed writes in a row ended the worker for good."""
        try:
            self._save_queue()
        except Exception as e:                   # noqa: BLE001
            print(f"Read-along text: couldn't save the line of books ({e!r}); kept in memory", flush=True)

    def _worker(self):
        while True:                              # (never ends: anything that goes wrong is said, and it carries on)
            try:
                self._work_one()
            except Exception:                    # noqa: BLE001
                import traceback
                traceback.print_exc()
                time.sleep(5)

    def _work_one(self):
        with self.lock:
            while not self.queue:
                self.lock.wait()
            self.queue[0].setdefault("run", secrets.token_hex(8))
            q = dict(self.queue[0])
            run = q["run"]
            self.now = {"iid": q["iid"], "at": 0, "run": run}
        try:
            self._make(q)
            with self.lock:
                self._ended(q, "stopped" if run in self.cancel else "done")
                self.queue = [x for x in self.queue if x.get("run") != run]
                self._save_queue_said()
            try:
                self.ensure_ebook(q["uid"], q["iid"])     # (in the ebook's words too, if there's one)
            except Exception as e:                       # noqa: BLE001
                print(f"Read-along text: couldn't start lining up {q['iid']}'s ebook ({e!r})", flush=True)
        except ReadAlongError as e:
            with self.lock:
                if run not in self.cancel:
                    self.errors[q["iid"]] = str(e)
                self._ended(q, "stopped" if run in self.cancel else "failed", None if run in self.cancel else str(e))
                self.queue = [x for x in self.queue if x.get("run") != run]
                self._save_queue_said()
        except Exception as e:               # (anything else: said, and on to the next book)
            import traceback
            traceback.print_exc()
            with self.lock:
                self.errors[q["iid"]] = f"{type(e).__name__}: {e}"
                self._ended(q, "failed", self.errors[q["iid"]])
                self.queue = [x for x in self.queue if x.get("run") != run]
                self._save_queue_said()
        finally:
            with self.lock:
                self.now = None
                self.cancel.discard(run)

    def _make(self, q):
        iid, uid, run = q["iid"], q["uid"], q["run"]
        b = _read(self._bpath(iid), None)
        if not b:
            return
        for ino in b["inos"]:
            if ino in b["files"]:
                continue
            for attempt in range(1, TRIES + 1):
                try:
                    lines, dur = self._one(iid, uid, ino, b.get("title") or "", run)
                    break
                except ReadAlongError as e:
                    if run in self.cancel or attempt == TRIES or e.status == 401:
                        raise
                    time.sleep(RETRY_WAIT * attempt)
            b = _read(self._bpath(iid), None)
            if not b:                                      # (removed meanwhile)
                return
            b["files"][ino] = {"lines": lines, "duration": dur}
            b["made"] = time.time()
            b.pop("job", None)
            _write(self._bpath(iid), b)
            with self.lock:
                if self.now:
                    self.now["at"] = 0

    def _stage(self, stage):
        with self.lock:
            if self.now:
                self.now["stage"] = stage

    def _keep_job(self, iid, job):
        """Note (or forget, job None) the transcriber's job for the file being made, in the book's
        file: so after a restart it's carried on with."""
        b = _read(self._bpath(iid), None)
        if not b:
            return
        if job:
            b["job"] = job
        else:
            b.pop("job", None)
        _write(self._bpath(iid), b)

    def _job_kept(self, tr, cfg, iid, ino):
        """The transcriber's job for this file, kept from before, if it still has it."""
        j = (_read(self._bpath(iid), None) or {}).get("job")
        if not isinstance(j, dict) or j.get("ino") != ino or j.get("url") != cfg["url"]:
            return None
        try:
            tr.call("GET", f"/jobs/{j['id']}")
        except ReadAlongError as e:
            if e.status != 404:
                raise
            self._keep_job(iid, None)        # (it restarted, or let it go: sent again)
            return None
        print(f"Read-along text: carrying on with the transcriber's job for {(_read(self._bpath(iid), None) or {}).get('title') or iid}", flush=True)
        return j["id"]

    def _one(self, iid, uid, ino, title, run=None):
        """One audio file: sent, waited for, its lines back."""
        cfg = self.config()
        if not cfg:
            raise ReadAlongError("The transcriber isn't set up any more")
        tr = Transcriber(cfg["url"], cfg["key"])
        tr.health()            # (a wrong key, said as such: refused uploads just drop the connection)
        # the transcriber's job for this file, if it was sent before StormAmp restarted (or lost
        # touch with it): carried on with, not sent again
        jid = self._job_kept(tr, cfg, iid, ino)
        if not jid:
            self._stage("sending")
            try:
                with self.books.open_file(uid, iid, ino) as r:
                    n = r.headers.get("Content-Length")
                    if not n or not n.isdigit():
                        raise ReadAlongError("Audiobookshelf didn't say how big the file is", 502)
                    name = urllib.parse.quote(title[:80])
                    jid = tr.call("POST", f"/jobs?name={name}", data=r, length=int(n), timeout=600)["id"]
            except audiobooks.BooksError as e:
                raise ReadAlongError("Audiobookshelf: " + str(e) + (" (sign in to Books again)" if e.status == 401 else ""),
                                     401 if e.status == 401 else 502) from None
            self._keep_job(iid, {"ino": ino, "id": jid, "url": cfg["url"]})
        with self.lock:
            if self.now:
                self.now["job"] = jid
        try:
            while True:
                if run in self.cancel:
                    raise ReadAlongError("Stopped", 499)
                time.sleep(POLL)
                s = tr.call("GET", f"/jobs/{jid}")
                with self.lock:
                    if self.now:
                        self.now["at"] = float(s.get("done") or 0)
                        self.now["stage"] = "starting" if s["state"] == "running" and not s.get("done") else s["state"]
                if s["state"] == "failed":
                    raise ReadAlongError("The transcriber: " + (s.get("error") or "it failed"), 502)
                if s["state"] == "done":
                    res = tr.call("GET", f"/jobs/{jid}/result", timeout=120)
                    lines = [{"t": float(x["start"]), "end": float(x["end"]), "text": str(x["text"])}
                             for x in res.get("segments") or []]
                    return lines, float(res.get("duration") or 0)
        except ReadAlongError as e:
            if getattr(e, "unreachable", False) and run not in self.cancel:
                raise                    # (kept: tried again, the job's asked after rather than the file sent again)
            try:
                tr.call("DELETE", f"/jobs/{jid}")
            except ReadAlongError:
                pass
            self._keep_job(iid, None)
            raise

