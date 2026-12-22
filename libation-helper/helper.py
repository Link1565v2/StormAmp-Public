"""StormAmp's Libation helper: Audible books downloaded for the people StormAmp allows.

It runs in Libation's own Docker image (Dockerfile beside this), in place of the image's own
scan-and-download loop, and drives LibationCli for StormAmp (audible.py): signing in to
Audible (each person their own account), scanning their Audible libraries, downloading what
isn't downloaded yet into the books folder Audiobookshelf watches, and saying how it's going.
Only StormAmp uses it. It keeps no Audible password: Libation keeps its own sign-in tokens in
its config (/config), as it does when it's set up by hand.

Every request needs the key (the file at HELPER_KEY_FILE, made at setup): Authorization: Bearer <key>.
  GET  /health                {"ok", "version"}
  GET  /status                {"accounts": [{"id", "name", "locale", "authenticated"}], "job" (its
                               "phase": starting, scanning, reading or downloading), "last",
                               "next", "seq" (books downloaded since it started counting), "recent": [...],
                               "login": an Audible sign-in under way or not}
  GET  /books?account=<id>    {"books": [{"asin", "title", "author", "series", "added", "state":
                               downloaded | waiting | downloading | failed | gone, "error", "at"}], "at"}
  POST /check {"account"?}    scan (that account, or all) and download what's new, soon
  POST /login/start {"account", "locale"}  -> {"id", "url"} (open it, sign in, paste back where it
                               ends up) | {"done": true, "already": true} | 409 {"busy"}: try again shortly
  POST /login/finish {"id", "url"}  -> {"done": true, "account"}
  POST /login/cancel {"id"}
  POST /unlink {"account"}    Libation forgets that account (its sign-in); its books stay downloaded

One thing at a time runs LibationCli (its files aren't made for two at once): a scan, one book's
download, a sign-in, an unlink. Books download one at a time, so a sign-in waits at most for
the book that's downloading. On its own it checks every CHECK_EVERY seconds.
"""
import hmac
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

CLI = shlex.split(os.environ.get("LIBATION_CLI", "/libation/LibationCli"), posix=os.name != "nt")
FILES = os.environ.get("LIBATION_FILES", "/config")             # Libation's own files (its settings, sign-ins, database)
KEY_FILE = os.environ.get("HELPER_KEY_FILE", "/helper/key")
STATE = os.environ.get("HELPER_STATE", os.path.join(FILES, "stormamp-helper"))
PORT = int(os.environ.get("HELPER_PORT", "9310"))
HOST = os.environ.get("HELPER_HOST", "0.0.0.0")
EVERY = int(os.environ.get("CHECK_EVERY", "1800"))              # seconds between its own checks (0: only when asked)
TRIES = 3                     # a book that fails this many times waits for someone's Check now
LOGIN_FOR = 600               # seconds a sign-in may take before it's dropped
BOOK_FOR = 4 * 3600           # the longest one book's download may take
SCAN_FOR = 1800
RECENT = 40                   # downloads remembered for /status
ACCOUNT = re.compile(r"[^\s\x00-\x1f]{1,200}")
LOCALE = re.compile(r"[A-Za-z ]{2,30}")
ASIN = re.compile(r"[A-Za-z0-9]{6,20}")

cli_lock = threading.Lock()   # whoever runs LibationCli (but for reading: list-accounts, version)
cv = threading.Condition()
state = {"job": None, "last": None, "next": None, "queue": [], "login": None, "waiting_login": 0}
saved = {"seq": 0, "fails": {}, "recent": []}     # kept in STATE/state.json
books_cache = {"at": None, "list": []}
acc_cache = {"at": 0, "list": [], "error": None}
version = ""


def log(*a):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), *a, flush=True)


def key():
    with open(KEY_FILE, encoding="utf-8") as f:
        return f.read().strip()


def _write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def save():
    _write(os.path.join(STATE, "state.json"), saved)


def load():
    try:
        with open(os.path.join(STATE, "state.json"), encoding="utf-8") as f:
            d = json.load(f)
        saved.update({k: d[k] for k in ("seq", "fails", "recent") if k in d})
    except (OSError, ValueError):
        pass
    try:
        with open(os.path.join(STATE, "books.json"), encoding="utf-8") as f:
            books_cache.update(json.load(f))
    except (OSError, ValueError):
        pass


# ---------------------------------------------------------------- LibationCli
def run(verb, *args, timeout=600):
    """LibationCli <verb> --libationFiles FILES <args>: (exit code, its output, stderr)."""
    cmd = CLI + [verb, "--libationFiles", FILES, *args]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace",
                           timeout=timeout, stdin=subprocess.DEVNULL)
        return p.returncode, p.stdout, p.stderr
    except subprocess.TimeoutExpired as e:
        return -1, e.stdout or "", f"LibationCli {verb} took longer than {timeout} s and was stopped"
    except OSError as e:
        return -1, "", f"Couldn't run LibationCli ({e})"


def last_line(*texts):
    lines = [x.strip() for t in texts for x in (t or "").splitlines() if x.strip()]
    return lines[-1][:400] if lines else ""


def why(err, out, rc):
    """What went wrong, from LibationCli's errors (else its output)."""
    noise = ("This book will be tried again", "See log for more details")
    lines = [x.strip() for x in (err or "").splitlines() if x.strip() and not x.strip().startswith(noise)]
    return (lines[0][:400] if lines else "") or last_line(err, out) or f"exit {rc}"


def accounts():
    """Libation's accounts: [{"id", "name", "locale", "authenticated"}] (list-accounts --bare)."""
    rc, out, err = run("list-accounts", "--bare", timeout=120)
    if rc != 0:
        raise RuntimeError("list-accounts: " + (last_line(err, out) or f"exit {rc}"))
    got = []
    for ln in out.splitlines():
        f = ln.rstrip("\r\n").split("\t")
        if len(f) >= 5 and f[0].strip():
            got.append({"id": f[0], "name": f[1], "locale": f[2], "scans": f[3] == "yes", "authenticated": f[4] == "yes"})
    acc_cache.update(at=time.time(), list=got, error=None)
    return got


def export():
    """Every book Libation knows of (export --json), as it has them."""
    d = tempfile.mkdtemp(prefix="stormamp-")
    try:
        p = os.path.join(d, "library.json")
        rc, out, err = run("export", "--path", p, "--json", timeout=600)
        if rc != 0 or not os.path.exists(p):
            if rc == 0:                     # (nothing in the library: no file)
                return []
            raise RuntimeError("export: " + (last_line(err, out) or f"exit {rc}"))
        with open(p, encoding="utf-8-sig") as f:
            return json.load(f) or []
    finally:
        shutil.rmtree(d, ignore_errors=True)


def refresh_books():
    rows = export()
    out = []
    for b in rows:
        if not isinstance(b, dict) or not b.get("AudibleProductId") or b.get("ContentType") == "Parent":
            continue
        out.append({"asin": b["AudibleProductId"], "account": b.get("Account") or "", "title": b.get("Title") or "",
                    "author": b.get("AuthorNames") or "", "series": b.get("SeriesNames") or "",
                    "seriesOrder": b.get("SeriesOrder") or "", "status": b.get("BookStatus") or "",
                    "absent": bool(b.get("AbsentFromLastScan")), "added": b.get("DateAdded"),
                    "downloaded": b.get("LastDownloaded"), "minutes": b.get("LengthInMinutes") or 0})
    books_cache.update(at=time.time(), list=out)
    _write(os.path.join(STATE, "books.json"), books_cache)
    return out


# ---------------------------------------------------------------- the checks
def _set_job(**kw):
    with cv:
        state["job"] = {**(state["job"] or {}), **kw} if kw else None
        cv.notify_all()


def _yield_to_login():
    """Before each next step: a sign-in waiting goes first."""
    with cv:
        while state["waiting_login"] or state["login"]:
            cv.wait(5)


def check(want, by_hand):
    """Scan `want` (account ids; None: every signed-in one), then download what isn't yet,
    theirs first. `by_hand`: someone asked (their failed books are tried again)."""
    started = time.time()
    got, failed = 0, 0
    err = None
    try:
        _yield_to_login()
        with cli_lock:
            accs = [a for a in accounts() if a["authenticated"]]
        ids = [a["id"] for a in accs]
        targets = ids if want is None else [i for i in ids if i.lower() in {w.lower() for w in want}]
        if targets:
            _yield_to_login()
            with cli_lock:
                _set_job(phase="scanning", accounts=targets, started=started, title=None, asin=None)
                log("scanning", ", ".join(targets))
                rc, out, e = run("scan", *targets, timeout=SCAN_FOR)
                if rc != 0:
                    raise RuntimeError("scan: " + (last_line(e, out) or f"exit {rc}"))
                _set_job(phase="reading")
                books = refresh_books()
        else:
            books = books_cache["list"]
        first = {t.lower() for t in targets} if want is not None else set()
        signed = {i.lower() for i in ids}
        if by_hand:
            for b in books:
                if b["account"].lower() in first:
                    saved["fails"].pop(b["asin"], None)
        todo = [b for b in books if b["status"] != "Liberated" and not b["absent"] and b["account"].lower() in signed
                and (saved["fails"].get(b["asin"], {}).get("n", 0) < TRIES)]
        todo.sort(key=lambda b: (b["account"].lower() not in first, str(b.get("added") or "")))
        for i, b in enumerate(todo):
            _yield_to_login()
            with cli_lock:
                _set_job(phase="downloading", title=b["title"], asin=b["asin"], account=b["account"], author=b["author"],
                         n=i + 1, of=len(todo), bookStarted=time.time())
                log("downloading", b["asin"], b["title"])
                rc, out, e = run("liberate", b["asin"], timeout=BOOK_FOR)
            ok = rc == 0 and "Completed" in out and "Begin" in out
            rec = {"asin": b["asin"], "title": b["title"], "author": b["author"], "account": b["account"],
                   "at": time.time(), "ok": ok, "error": None if ok else why(e, out, rc)}
            if ok:
                got += 1
                b["status"] = "Liberated"
                saved["fails"].pop(b["asin"], None)
                saved["seq"] += 1
            else:
                failed += 1
                f = saved["fails"].setdefault(b["asin"], {"n": 0})
                f.update(n=f["n"] + 1, error=rec["error"], at=rec["at"])
                log("failed", b["asin"], rec["error"])
            saved["recent"] = ([rec] + saved["recent"])[:RECENT]
            save()
        if todo:
            with cli_lock:
                _set_job(phase="reading", title=None, asin=None)
                refresh_books()
    except Exception as e:
        err = str(e) or type(e).__name__
        log("check failed:", err)
        traceback.print_exc()
    finally:
        _set_job()
    with cv:
        state["last"] = {"at": time.time(), "started": started, "downloaded": got, "failed": failed, "error": err,
                         "accounts": want}
    save()


def worker():
    while True:
        with cv:
            while not state["queue"]:
                if EVERY and state["next"] and time.time() >= state["next"]:
                    state["queue"].append({"accounts": None, "byHand": False})
                    break
                cv.wait(30)
            job = state["queue"].pop(0)
            state["next"] = time.time() + EVERY if EVERY else None
            # taken off the queue and said so in the same breath: between the two, /status
            # would have shown no job and nothing queued, which reads as "finished" to
            # whoever is watching (StormAmp's Books page and Activity). check() takes it
            # from here (phase "scanning"), and clears it when it's done.
            state["job"] = {"phase": "starting", "started": time.time(), "title": None, "asin": None}
            cv.notify_all()
        check(job["accounts"], job["byHand"])


def queue_check(account=None):
    with cv:
        q = state["queue"]
        for j in q:
            if j["accounts"] is None or (account and account in j["accounts"]):
                j["byHand"] = True
                return
        q.append({"accounts": None if account is None else [account], "byHand": True})
        cv.notify_all()


# ---------------------------------------------------------------- signing in to Audible
class Login:
    """LibationCli login-external, kept going while the person signs in: it prints the Amazon
    page to open, and reads back where that ended up. Its input is a terminal (it won't read
    from anything else), its output a pipe."""

    def __init__(self, account, locale, fresh):
        self.id, self.account, self.locale, self.fresh = uuid.uuid4().hex, account, locale, fresh
        self.started = time.time()
        self.out = []
        self.done = threading.Event()
        self.ended = False
        self.url = None
        self.master = None
        cmd = CLI + ["login-external", "--libationFiles", FILES, "--account", account, "--locale", locale]
        if os.name == "posix":
            import pty
            import tty
            self.master, slave = pty.openpty()
            tty.setraw(slave)
            self.p = subprocess.Popen(cmd, stdin=slave, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, close_fds=True,
                                      env={**os.environ, "TERM": "dumb"})
            os.close(slave)
        else:                                   # (the tests on Windows: the fake LibationCli reads a pipe)
            self.p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        buf = b""
        while True:
            c = self.p.stdout.read1(4096) if hasattr(self.p.stdout, "read1") else self.p.stdout.read(1)
            if not c:
                break
            buf += c
            *lines, buf = buf.split(b"\n")
            for ln in lines:
                t = ln.decode("utf-8", "replace").strip()
                self.out.append(t)
                if self.url is None and re.match(r"https://\S+$", t):
                    self.url = t
        if buf.strip():
            self.out.append(buf.decode("utf-8", "replace").strip())
        self.p.wait()
        self.done.set()

    def text(self):
        return "\n".join(self.out)

    def answer(self, url):
        data = (url + "\r\n").encode()
        if self.master is not None:
            os.write(self.master, data)
        else:
            self.p.stdin.write(data)
            self.p.stdin.flush()

    def stop(self):
        try:
            self.p.kill()
        except OSError:
            pass
        self.done.wait(10)
        if self.master is not None:
            try:
                os.close(self.master)
            except OSError:
                pass
            self.master = None


def _accounts_file():
    return os.path.join(FILES, "AccountsSettings.json")


def forget_account(account):
    """Take an account out of Libation's AccountsSettings.json (a copy of the file as it was is
    kept beside it). Its books stay in Libation's database and on disk. True if it was there."""
    p = _accounts_file()
    with open(p, encoding="utf-8-sig") as f:
        d = json.load(f)
    accs = d.get("Accounts") if isinstance(d, dict) else None
    if not isinstance(accs, list):
        raise RuntimeError("Libation's AccountsSettings.json isn't as expected (no Accounts list)")
    keep = [a for a in accs if str((a or {}).get("AccountId") or "").lower() != account.lower()]
    if len(keep) == len(accs):
        return False
    shutil.copy2(p, p + ".before-unlink")
    d["Accounts"] = keep
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, indent=2)
    os.replace(tmp, p)
    return True


def _end_login(lg, ok):
    """A sign-in's over: if it didn't work, an account it added is taken out again. (Once.)"""
    with cv:
        if lg.ended:
            return
        lg.ended = True
    lg.stop()
    try:
        if not ok and lg.fresh and not any(a["id"].lower() == lg.account.lower() and a["authenticated"] for a in accounts()):
            forget_account(lg.account)
        accounts()                              # (status: as they are now)
    except Exception as e:
        log("couldn't tidy after a sign-in:", e)
    with cv:
        if state["login"] is lg:
            state["login"] = None
        cv.notify_all()
    cli_lock.release()


def login_start(account, locale):
    with cv:
        cur = state["login"]
    if cur and time.time() - cur.started > LOGIN_FOR:
        _end_login(cur, False)
        cur = None
    if cur:
        raise HttpError(409, "Someone's signing in to Audible here already: try again in a few minutes", busy="login")
    with cv:
        state["waiting_login"] += 1
    try:
        if not cli_lock.acquire(timeout=20):
            j = state["job"] or {}
            raise HttpError(409, "Busy " + (f"downloading “{j.get('title')}”" if j.get("title") else j.get("phase") or "")
                            + ": it'll be free after that", busy=j.get("phase") or "busy")
    finally:
        with cv:
            state["waiting_login"] -= 1
    try:
        before = accounts()
        known = next((a for a in before if a["id"].lower() == account.lower()), None)
        if known and known["authenticated"]:
            cli_lock.release()
            return {"done": True, "already": True, "account": known["id"]}
        lg = Login(account, locale, fresh=known is None)
    except Exception:
        cli_lock.release()
        raise
    with cv:
        state["login"] = lg
    t0 = time.time()
    while time.time() - t0 < 60 and lg.url is None and not lg.done.is_set():
        time.sleep(0.2)
    if lg.url is None:
        msg = last_line(lg.text()) or "LibationCli didn't give a page to sign in on"
        _end_login(lg, "already authenticated" in lg.text().lower())
        if "already authenticated" in lg.text().lower():
            return {"done": True, "already": True, "account": account}
        raise HttpError(502, "Libation: " + msg)
    threading.Timer(LOGIN_FOR, lambda: _end_login(lg, False)).start()      # (does nothing if it's over already)
    return {"id": lg.id, "url": lg.url}


def _this_login(lid):
    with cv:
        lg = state["login"]
    if not lg or lg.id != lid:
        raise HttpError(404, "That Audible sign-in isn't going any more: start again")
    return lg


def login_finish(lid, url):
    lg = _this_login(lid)
    if not isinstance(url, str) or not re.fullmatch(r"https://\S{10,20000}", url.strip()):
        raise HttpError(400, "Paste the whole address the Amazon page ended up on (it starts https://)")
    lg.answer(url.strip())
    lg.done.wait(120)
    out = lg.text()
    ok = lg.done.is_set() and "successfully authenticated" in out.lower()
    _end_login(lg, ok)
    if not ok:
        raise HttpError(400, "Audible didn't take it: " + (last_line(out) or "no answer from Libation"))
    log("signed in:", lg.account)
    queue_check(lg.account)
    return {"done": True, "account": lg.account}


def login_cancel(lid):
    lg = _this_login(lid)
    _end_login(lg, False)
    return {"ok": True}


def unlink(account):
    with cv:
        state["waiting_login"] += 1
    try:
        if not cli_lock.acquire(timeout=60):
            raise HttpError(409, "Busy downloading a book: try again once it's done", busy="downloading")
    finally:
        with cv:
            state["waiting_login"] -= 1
    try:
        gone = forget_account(account)
        try:
            accounts()
        except Exception:
            pass
    finally:
        cli_lock.release()
    log("unlinked:", account, "" if gone else "(wasn't there)")
    return {"ok": True, "was": gone}


# ---------------------------------------------------------------- what it says
def _iso(x):
    return x if isinstance(x, str) else None


def books_of(account):
    job = state["job"] or {}
    out = []
    for b in books_cache["list"]:
        if b["account"].lower() != account.lower():
            continue
        f = saved["fails"].get(b["asin"])
        st = ("downloaded" if b["status"] == "Liberated" else "downloading" if job.get("asin") == b["asin"]
              else "gone" if b["absent"] else "failed" if f and f.get("n", 0) >= TRIES else "waiting")
        out.append({"asin": b["asin"], "title": b["title"], "author": b["author"], "series": b["series"],
                    "seriesOrder": b["seriesOrder"], "added": _iso(b["added"]), "downloaded": _iso(b["downloaded"]),
                    "minutes": b["minutes"], "state": st, "error": (f or {}).get("error"), "tries": (f or {}).get("n", 0)})
    out.sort(key=lambda b: str(b["added"] or ""), reverse=True)
    return {"books": out, "at": books_cache["at"]}


def status():
    if time.time() - acc_cache["at"] > 300 and cli_lock.acquire(blocking=False):   # (else as last read)
        try:
            accounts()
        except Exception as e:
            acc_cache.update(at=time.time(), error=str(e))
        finally:
            cli_lock.release()
    accs, aerr = acc_cache["list"], acc_cache["error"]
    with cv:
        return {"ok": True, "version": version, "accounts": accs, "accountsError": aerr, "job": state["job"],
                "last": state["last"], "next": state["next"], "queued": len(state["queue"]), "seq": saved["seq"],
                "recent": saved["recent"], "login": bool(state["login"]), "every": EVERY}


class HttpError(Exception):
    def __init__(self, status, msg, **extra):
        super().__init__(msg)
        self.status, self.extra = status, extra


class Handler(BaseHTTPRequestHandler):
    server_version = "StormAmpLibation/1"

    def log_message(self, fmt, *a):
        pass

    def _send(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _go(self, post):
        try:
            got = self.headers.get("Authorization", "")
            if not got.startswith("Bearer ") or not hmac.compare_digest(got[7:].strip().encode(), key().encode()):
                raise HttpError(401, "Wrong key")
            body = {}
            if post:
                n = int(self.headers.get("Content-Length") or 0)
                if n > 100_000:
                    raise HttpError(413, "Too big")
                body = json.loads(self.rfile.read(n) or b"{}") if n else {}
                if not isinstance(body, dict):
                    raise HttpError(400, "Expected a JSON object")
            path, _, qs = self.path.partition("?")
            q = dict(x.split("=", 1) for x in qs.split("&") if "=" in x)
            from urllib.parse import unquote
            q = {k: unquote(v) for k, v in q.items()}
            acc = body.get("account") if post else q.get("account")
            if acc is not None and not (isinstance(acc, str) and ACCOUNT.fullmatch(acc)):
                raise HttpError(400, "Bad account")
            if not post and path == "/health":
                return self._send(200, {"ok": True, "version": version})
            if not post and path == "/status":
                return self._send(200, status())
            if not post and path == "/books":
                if not acc:
                    raise HttpError(400, "Which account?")
                return self._send(200, books_of(acc))
            if post and path == "/check":
                queue_check(acc or None)
                return self._send(200, {"queued": True})
            if post and path == "/login/start":
                loc = body.get("locale")
                if not acc or not (isinstance(loc, str) and LOCALE.fullmatch(loc)):
                    raise HttpError(400, "Give the Audible account (its email) and the country (like au)")
                return self._send(200, login_start(acc, loc.strip()))
            if post and path == "/login/finish":
                return self._send(200, login_finish(str(body.get("id") or ""), body.get("url")))
            if post and path == "/login/cancel":
                return self._send(200, login_cancel(str(body.get("id") or "")))
            if post and path == "/unlink":
                if not acc:
                    raise HttpError(400, "Which account?")
                return self._send(200, unlink(acc))
            raise HttpError(404, "Not found")
        except HttpError as e:
            self._send(e.status, {"error": str(e), **e.extra})
        except (ValueError, OSError) as e:
            self._send(400 if isinstance(e, ValueError) else 500, {"error": str(e)})
        except Exception as e:
            traceback.print_exc()
            self._send(500, {"error": str(e) or type(e).__name__})

    def do_GET(self):
        self._go(False)

    def do_POST(self):
        self._go(True)


def main():
    global version
    load()
    key()                                       # (no key file: stop now, saying so)
    rc, out, err = run("version", timeout=60)
    version = last_line(out) if rc == 0 else ""
    log(f"StormAmp's Libation helper on port {PORT}; LibationCli {version or '(version unknown)'}; files {FILES};",
        f"checking every {EVERY} s" if EVERY else "checking only when asked")
    state["next"] = time.time() + 20 if EVERY else None     # (a first check soon after starting)
    threading.Thread(target=worker, daemon=True).start()
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()


if __name__ == "__main__":
    try:
        main()
    except FileNotFoundError as e:
        sys.exit(f"Missing: {e.filename} (see README.md)")
