"""Audible, through Libation (Books › Audible): people with Books link their own Audible account,
and their Audible books download into the one shared audiobooks folder Audiobookshelf watches.

The downloading is done by StormAmp's Libation helper (libation-helper/helper.py, in Docker
beside Libation, e.g. on a home server), over HTTP with its key. This keeps who here is which Audible
account, and passes the helper's sign-in page and the address it lands on between the person
and the helper. No Audible password comes through StormAmp: the person signs in on Amazon's
own page. What the person pastes back (the landing address) goes to the helper and isn't kept.

settings.json "libation": {"url", "key" (DPAPI)}: the owner's (Books › Audible › Set up).
Kept, beside settings.json:
  audible.json   {"<uid>": {"account", "locale", "since"}}: whose Audible account is whose
  audible-shelf.json  {"pending", "done"}: their downloaded books going in their My Books

Rules: an Audible account is linked to one person here. One Libation already has signed in
(set up there by hand) can be linked by the owner only (no one else can say it's theirs
without signing in). Unlinking has Libation forget the account; its books stay downloaded.
"""
import jsonstore
import json
import os
import re
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request

ACCOUNT = re.compile(r"[^\s\x00-\x1f]{3,200}")
LOCALES = {"au": "Australia", "us": "United States", "uk": "United Kingdom", "ca": "Canada", "de": "Germany",
           "fr": "France", "it": "Italy", "es": "Spain", "jp": "Japan", "in": "India", "br": "Brazil"}
POLL = 60              # seconds between asking the helper how it's going (for Activity, and to scan Audiobookshelf)
LOGIN_FOR = 600
SHELF_FOR = 2 * 86400   # s a downloaded book is looked for in Audiobookshelf, to go in its owner's My Books
ANSWER_MAX = 64_000_000  # bytes read of one answer from the helper (its book lists are the big ones)


class AudibleError(Exception):
    def __init__(self, msg, status=400, plain=None, **extra):
        """plain: what anyone but the owner is told, when msg names the helper's address inside the home network
        (app.py _said, and view below; audit 2026-11-27 L13)."""
        super().__init__(msg)
        self.status, self.extra, self.plain = status, extra, plain


def _write(path, data):
    jsonstore.save(path, data, indent=1, ensure_ascii=False)


class Helper:
    """libation-helper/helper.py, over HTTP."""

    def __init__(self, url, key):
        self.url, self.key = url.rstrip("/"), key

    def call(self, method, path, body=None, timeout=30):
        h = {"Authorization": "Bearer " + self.key}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            h["Content-Type"] = "application/json"
        req = urllib.request.Request(self.url + path, data=data, headers=h, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read(ANSWER_MAX + 1)
            # (an answer that isn't the helper's - a wrong address, a proxy's page, a JSON list - is said plainly as
            # one, not a 500: audit 2026-12-11 L8)
            try:
                got = json.loads(raw or b"{}") if len(raw) <= ANSWER_MAX else None
            except ValueError:
                got = None
            if not isinstance(got, dict):
                raise AudibleError(f"The Libation helper at {self.url} didn't answer as it should (is that its address?)",
                                   502, plain="Couldn't reach the Libation helper just now")
            return got
        except urllib.error.HTTPError as e:
            try:
                got = json.loads(e.read(ANSWER_MAX) or b"{}")
            except ValueError:
                got = {}
            if not isinstance(got, dict):
                got = {}
            if e.code == 401:
                raise AudibleError("The Libation helper: the key is wrong", 502) from None
            msg = str(got.get("error") or e.reason)
            if e.code == 409 and got.get("busy"):
                # (the helper names the book it's downloading, which may be someone else's: never passed on, audit
                # 2026-11-20)
                msg = "The Libation helper is busy downloading: it'll be free after that"
            raise AudibleError(msg, e.code if e.code in (400, 404, 409) else 502,
                               **({"busy": got["busy"]} if got.get("busy") else {})) from None
        except (urllib.error.URLError, OSError) as e:
            raise AudibleError(f"Couldn't reach the Libation helper at {self.url} ({getattr(e, 'reason', e)})", 502,
                               plain="Couldn't reach the Libation helper just now") from None

    def health(self):
        return self.call("GET", "/health", timeout=8)


class Audible:
    def __init__(self, path, config, downloaded=None):
        """path: audible.json; config(): {"url", "key"} or None; downloaded(): called (in the
        background) when the helper has downloaded more books (to have Audiobookshelf scan)."""
        self.path, self.config, self.downloaded = path, config, downloaded
        self._lock = threading.Lock()
        self.links = jsonstore.load(path, {}) or {}
        self._logins = {}                    # helper's sign-in id -> {"uid", "account", "locale", "at"}
        self._st = {"at": 0, "data": None, "error": None}
        self._seq = None
        # books downloaded for someone here, waiting to be found in Audiobookshelf so they go in
        # that person's My Books (audible-shelf.json): "pending" [{"uid", "asin", "title", "at"}],
        # "done" {"<uid>|<asin>": when} (so each goes in once, and stays out if they take it off)
        self.shelf_path = os.path.splitext(path)[0] + "-shelf.json"
        self.shelf = jsonstore.load(self.shelf_path, {}) or {}
        self.shelf.setdefault("pending", [])
        self.shelf.setdefault("done", {})

    def helper(self):
        c = self.config()
        if not c:
            raise AudibleError("Audible downloads aren't set up here (the owner sets them up)", 409)
        return Helper(c["url"], c["key"])

    # ------------------------------------------------------------ how the helper's doing
    def status(self, fresh=False):
        """The helper's /status, as lately asked ({"data", "error"})."""
        if not self.config():
            return {"data": None, "error": None}
        with self._lock:
            if not fresh and time.time() - self._st["at"] < 5:
                return dict(self._st)
        try:
            d, err, plain = self.helper().call("GET", "/status", timeout=10), None, None
        except AudibleError as e:
            d, err, plain = None, str(e), e.plain or str(e)
        with self._lock:
            self._st.update(at=time.time(), data=d, error=err, plain=plain)
            return dict(self._st)

    def watch(self):
        """In the background: ask how it's going; more books downloaded -> downloaded()."""
        while True:
            try:
                if self.config():
                    d = self.status(fresh=True)["data"]
                    if d and isinstance(d.get("seq"), int):
                        if self._seq is not None and d["seq"] > self._seq and self.downloaded:
                            self.downloaded()
                        self._seq = d["seq"]
            except Exception:
                traceback.print_exc()
            time.sleep(POLL)

    # ------------------------------------------------------------ into My Books
    def new_downloads(self):
        """Books downloaded for someone linked here, not in their My Books yet: (pending,
        given_up). Every book of theirs Libation has downloaded counts, from before they linked
        too (each linked account's book list), and the helper's latest downloads for speed.
        Each is kept from when it's first seen until shelved(), or SHELF_FOR."""
        d = self.status()["data"] or {}
        with self._lock:
            links = {u: l["account"] for u, l in self.links.items()}
        found = []                              # (uid, asin, title)
        for x in d.get("recent") or []:
            uid = self._owner_of(x["account"]) if x.get("ok") and x.get("asin") and x.get("account") else None
            if uid:
                found.append((uid, x["asin"], x.get("title")))
        if links:
            for uid, account in links.items():
                try:
                    bs = self.helper().call("GET", "/books?account=" + urllib.parse.quote(account, safe=""))["books"]
                except (AudibleError, KeyError, TypeError):
                    continue                    # (next time)
                found += [(uid, b["asin"], b.get("title")) for b in bs or [] if b.get("state") == "downloaded" and b.get("asin")]
        now = time.time()
        changed = False
        with self._lock:
            sh = self.shelf
            have = {(p["uid"], p["asin"]) for p in sh["pending"]}
            for uid, asin, title in found:
                if uid not in self.links or f"{uid}|{asin}" in sh["done"] or (uid, asin) in have:
                    continue
                sh["pending"].append({"uid": uid, "asin": asin, "title": title or asin, "at": now})
                have.add((uid, asin))
                changed = True
            gone = [p for p in sh["pending"] if now - p["at"] > SHELF_FOR]
            if gone:
                sh["pending"] = [p for p in sh["pending"] if p not in gone]
                for p in gone:
                    sh["done"][f"{p['uid']}|{p['asin']}"] = now
                changed = True
            if changed:
                _write(self.shelf_path, sh)
            return [dict(p) for p in sh["pending"]], gone

    def shelved(self, uid, asin):
        """That one's dealt with (in their My Books, or not to be)."""
        with self._lock:
            self.shelf["pending"] = [p for p in self.shelf["pending"] if not (p["uid"] == uid and p["asin"] == asin)]
            self.shelf["done"][f"{uid}|{asin}"] = time.time()
            _write(self.shelf_path, self.shelf)

    # ------------------------------------------------------------ whose is whose
    def link_of(self, uid):
        return self.links.get(uid)

    def _save(self):
        _write(self.path, self.links)

    def _owner_of(self, account):
        a = account.lower()
        return next((u for u, l in self.links.items() if l["account"].lower() == a), None)

    def view(self, uid, owner):
        """Books › Audible, as they see it."""
        set_up = bool(self.config())
        link = self.link_of(uid)
        out = {"setUp": set_up, "owner": owner, "link": link, "locales": LOCALES, "books": None, "error": None,
               "job": None, "last": None, "next": None, "every": None}
        if not set_up:
            return out
        st = self.status(fresh=True)            # (the page: as it is now, beside its books)
        d = st["data"] or {}
        out["error"] = st["error"] if owner else st.get("plain")     # (the helper's address: the owner's, L13)
        job = d.get("job")
        acc = link["account"].lower() if link else None
        mine = bool(job) and acc is not None and (job.get("account") or "").lower() == acc
        batch = bool(job) and acc is not None and acc in [str(a).lower() for a in job.get("accounts") or []]
        if job and (owner or mine):
            out["job"] = {k: job.get(k) for k in ("phase", "title", "author", "n", "of", "started", "bookStarted")}
        elif batch:
            # (2026-11-20) a check their account is part of, busy with someone else's book: that it's busy, not
            # which book. It was all given, so they saw the other person's title and author (the author even
            # after: the helper keeps the last one until the check ends)
            out["job"] = {"phase": "others" if job.get("phase") == "downloading" else job.get("phase"), "started": job.get("started")}
        out["next"], out["every"], out["queued"] = d.get("next"), d.get("every"), d.get("queued") or 0
        if link:
            acc = next((a for a in d.get("accounts") or [] if a["id"].lower() == link["account"].lower()), None)
            out["signedIn"] = bool(acc and acc.get("authenticated")) if d else None
            last = d.get("last") or {}
            if last and (last.get("accounts") is None or link["account"] in last.get("accounts") or []):
                out["last"] = {k: last.get(k) for k in ("at", "error")}
            try:
                out["books"] = self.helper().call("GET", "/books?account=" + urllib.parse.quote(link["account"], safe=""))["books"]
            except AudibleError as e:
                out["error"] = out["error"] or (str(e) if owner else e.plain or str(e))
        return out

    @staticmethod
    def _locale(name):
        """Libation's name for a store ("australia", "us") as ours ("au"); unknown: as it is."""
        n = (name or "").strip().lower()
        if n in LOCALES:
            return n
        return next((k for k, v in LOCALES.items() if v.lower() == n), n or "au")

    def unclaimed(self):
        """For the owner: the Audible accounts Libation has that no one here is linked to
        (signed in there by hand): [{"account", "name", "locale", "signedIn"}]."""
        if not self.config():
            return []
        d = self.status()["data"] or {}
        return [{"account": a["id"], "name": a.get("name") or "", "locale": self._locale(a.get("locale")),
                 "signedIn": bool(a.get("authenticated"))}
                for a in d.get("accounts") or [] if a.get("id") and not self._owner_of(a["id"])]

    def assign(self, uid, account):
        """(The owner) an account Libation already has, linked to someone here: theirs from now
        on (no signing in again; its books are already Libation's)."""
        if not isinstance(account, str) or not account.strip():
            raise AudibleError("Choose the Audible account")
        if self.link_of(uid):
            raise AudibleError("They've linked an Audible account already: unlink it first", 409)
        d = self.status(fresh=True)["data"]
        if d is None:
            raise AudibleError("Couldn't reach the Libation helper", 502)
        acc = next((a for a in d.get("accounts") or [] if a.get("id", "").lower() == account.strip().lower()), None)
        if not acc:
            raise AudibleError("Libation isn't signed in to that Audible account", 404)
        self._linked(uid, acc["id"], self._locale(acc.get("locale")))
        return {"ok": True, "link": self.link_of(uid)}

    def links_view(self, names):
        """For the owner: who's linked."""
        return [{"uid": u, "name": names(u), **l} for u, l in sorted(self.links.items(), key=lambda x: x[1].get("since") or 0)]

    # ------------------------------------------------------------ linking
    def link_start(self, uid, owner, account, locale):
        if not (isinstance(account, str) and ACCOUNT.fullmatch(account.strip())):
            raise AudibleError("Type the email (or phone number) you sign in to Audible with")
        account = account.strip()
        if locale not in LOCALES:
            raise AudibleError("Choose the country of your Audible store")
        if self.link_of(uid):
            raise AudibleError("You've linked an Audible account already: unlink it first", 409)
        other = self._owner_of(account)
        if other and other != uid:
            raise AudibleError("That Audible account is linked to someone else here", 409)
        r = self.helper().call("POST", "/login/start", {"account": account, "locale": locale}, timeout=90)
        if r.get("already"):
            if not owner:
                raise AudibleError("That Audible account is signed in at Libation already (set up there by hand), "
                                   "so it can only be linked by the server's owner", 403)
            self._linked(uid, r.get("account") or account, locale)
            return {"done": True, "link": self.link_of(uid)}
        with self._lock:
            now = time.time()
            for k in [k for k, v in self._logins.items() if now - v["at"] > LOGIN_FOR]:
                del self._logins[k]
            self._logins[r["id"]] = {"uid": uid, "account": account, "locale": locale, "at": now}
        return {"id": r["id"], "url": r["url"]}

    def _login(self, uid, lid):
        with self._lock:
            lg = self._logins.get(lid) if isinstance(lid, str) else None
        if not lg or lg["uid"] != uid:
            raise AudibleError("That Audible sign-in isn't going any more: start again", 404)
        return lg

    def link_finish(self, uid, lid, url):
        lg = self._login(uid, lid)
        if not isinstance(url, str) or not url.strip().startswith("https://"):
            raise AudibleError("Paste the whole address the Amazon page ended up on (it starts https://)")
        try:
            r = self.helper().call("POST", "/login/finish", {"id": lid, "url": url.strip()}, timeout=180)
        finally:
            with self._lock:
                self._logins.pop(lid, None)
        self._linked(uid, r.get("account") or lg["account"], lg["locale"])
        return {"done": True, "link": self.link_of(uid)}

    def link_cancel(self, uid, lid):
        self._login(uid, lid)
        with self._lock:
            self._logins.pop(lid, None)
        try:
            self.helper().call("POST", "/login/cancel", {"id": lid})
        except AudibleError as e:
            if e.status != 404:
                raise
        return {"ok": True}

    def _linked(self, uid, account, locale):
        with self._lock:
            other = self._owner_of(account)
            if other and other != uid:
                raise AudibleError("That Audible account is linked to someone else here", 409)
            self.links[uid] = {"account": account, "locale": locale, "since": time.time()}
            self._save()
        self.status(fresh=True)

    def check(self, uid):
        link = self.link_of(uid)
        if not link:
            raise AudibleError("Link your Audible account first", 409)
        self.helper().call("POST", "/check", {"account": link["account"]})
        return {"queued": True}

    def check_all(self):
        """(The owner) every Audible account Libation is signed in to, now; failed books again."""
        self.helper().call("POST", "/check", {})
        return {"queued": True}

    def unlink(self, uid):
        """Libation forgets their account (its books stay); then it's not theirs here."""
        link = self.link_of(uid)
        if not link:
            return {"ok": True}
        if self.config():
            self.helper().call("POST", "/unlink", {"account": link["account"]}, timeout=90)
        with self._lock:
            self.links.pop(uid, None)
            self._save()
        return {"ok": True}

    # ------------------------------------------------------------ Activity
    def activity(self, recent):
        """{"job", "recent"} for Activity, each with "uid" (whose; None: no one here's)."""
        if not self.config():
            return None
        st = self.status()
        d = st["data"]
        if not d:
            return {"job": None, "recent": [], "error": st["error"]}
        who = lambda acc: self._owner_of(acc) if acc else None
        job = d.get("job")
        if job:
            accs = [job["account"]] if job.get("account") else job.get("accounts") or []
            job = {**{k: job.get(k) for k in ("phase", "title", "author", "n", "of", "started", "bookStarted", "asin")},
                   "uids": [u for u in (who(a) for a in accs) if u]}
        now = time.time()
        rec = [{**{k: x.get(k) for k in ("asin", "title", "author", "at", "ok", "error")}, "uid": who(x.get("account"))}
               for x in d.get("recent") or [] if now - (x.get("at") or 0) < recent]
        return {"job": job, "recent": rec, "error": None}
