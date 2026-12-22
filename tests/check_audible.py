"""audible.py (Books › Audible) against libation-helper/helper.py running on tests/fake_libationcli.py:
linking (and who may link what), people's books, Check now, Activity, unlinking, and the
"downloaded" call that has Audiobookshelf scan. Offline, no Audible.

  python tests\\check_audible.py            (about 20 s)
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request


def _free_port():
    import socket
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, HERE)
import audible        # noqa: E402
import check_libation as cl   # noqa: E402  (its fake Audible and helper set-up)

PORT = _free_port()   # (the helper's: a free one, audit 2026-11-20)
fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def raises(f, status):
    try:
        f()
    except audible.AudibleError as e:
        return e.status == status and str(e)
    return False


def not_helper():
    """Audit 2026-12-11 L8: an answer that isn't the helper's (a wrong address: a web page, or a JSON list) is a
    plain "couldn't reach", never a 500 from view() or activity()."""
    import http.server
    import threading
    bodies = {"/html": (b"<html>a router's page</html>", "text/html"), "/list": (b"[1, 2]", "application/json")}

    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            body, ctype = bodies.get(self.path.split("?")[0].replace("/status", "").replace("/health", "") or "/html",
                                     bodies["/html"])
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    try:
        for kind in ("html", "list"):
            h = audible.Helper(f"{base}/{kind}", "k" * 40)
            said = raises(h.health, 502)
            ok(bool(said) and "didn't answer as it should" in said, f"not the helper ({kind}): said plainly, as a 502")
            d = tempfile.mkdtemp(prefix="audible-nothelper-")
            try:
                A = audible.Audible(os.path.join(d, "audible.json"), lambda: {"url": f"{base}/{kind}", "key": "k" * 40},
                                    lambda: None)
                try:
                    st = A.status(fresh=True)
                    ok(bool(st.get("error")) or st.get("data") is None, f"not the helper ({kind}): Activity says it can't be had")
                except audible.AudibleError as e:
                    ok(e.status == 502, f"not the helper ({kind}): Activity says it can't be had")
                try:
                    A.view("plex:2", False)
                    ok(True, f"not the helper ({kind}): the Audible page still opens")
                except audible.AudibleError as e:
                    ok(e.status == 502, f"not the helper ({kind}): the Audible page says it can't be reached")
            finally:
                shutil.rmtree(d, ignore_errors=True)
    finally:
        srv.shutdown()


def main():
    d = tempfile.mkdtemp(prefix="audible-check-")
    files = cl.setup(d)
    env = {**os.environ, "LIBATION_CLI": f"{sys.executable} {os.path.join(HERE, 'fake_libationcli.py')}",
           "LIBATION_FILES": files, "HELPER_KEY_FILE": os.path.join(d, "key"), "HELPER_PORT": str(PORT),
           "HELPER_HOST": "127.0.0.1", "CHECK_EVERY": "0", "PYTHONUNBUFFERED": "1"}
    log = open(os.path.join(d, "helper.log"), "w")
    p = subprocess.Popen([sys.executable, os.path.join(ROOT, "libation-helper", "helper.py")], env=env, stdout=log, stderr=subprocess.STDOUT)
    cfg = {"v": {"url": f"http://127.0.0.1:{PORT}", "key": cl.KEY}}
    scans = []
    A = audible.Audible(os.path.join(d, "audible.json"), lambda: cfg["v"], lambda: scans.append(time.time()))
    idle = lambda: (lambda s: s and not s.get("job") and not s.get("queued"))(A.status(fresh=True)["data"])
    try:
        t = time.time()
        while time.time() - t < 15:
            try:
                audible.Helper(cfg["v"]["url"], cfg["v"]["key"]).health()
                break
            except audible.AudibleError:
                time.sleep(0.3)
        ok(raises(lambda: audible.Helper(cfg["v"]["url"], "wrong").health(), 502) and "key is wrong" in raises(lambda: audible.Helper(cfg["v"]["url"], "wrong").health(), 502),
           "a wrong key: said so")
        not_helper()
        v = A.view("plex:2", False)
        ok(v["setUp"] and v["link"] is None and "au" in v["locales"], "bob's page: set up, not linked")

        # bob links his account
        r = A.link_start("plex:2", False, "bob@example.com", "au")
        ok(r.get("url", "").startswith("https://") and r.get("id"), "bob starts: Amazon's page")
        ok(raises(lambda: A.link_finish("plex:3", r["id"], "https://x/?openid.oa2.authorization_code=1"), 404), "someone else can't finish bob's sign-in")
        ok(raises(lambda: A.link_finish("plex:2", r["id"], "http://not-https"), 400), "an address that isn't https: refused here")
        got = A.link_finish("plex:2", r["id"], "https://www.amazon.com.au/ap/maplanding?openid.oa2.authorization_code=B")
        ok(got["done"] and got["link"]["account"] == "bob@example.com", "bob is linked")
        ok(json.load(open(os.path.join(d, "audible.json")))["plex:2"]["account"] == "bob@example.com", "kept in audible.json")
        ok(raises(lambda: A.link_start("plex:2", False, "bob2@example.com", "au"), 409), "bob can't link a second account")
        ok(raises(lambda: A.link_start("plex:3", False, "BOB@example.com", "au"), 409), "carol can't link bob's account")
        ok(raises(lambda: A.link_start("plex:3", False, "x y", "au"), 400) and raises(lambda: A.link_start("plex:3", False, "c@x.com", "zz"), 400),
           "a bad account or store: refused")

        t = time.time()
        while time.time() - t < 20 and not (idle() and A.status(fresh=True)["data"]["last"]):
            time.sleep(0.3)
        v = A.view("plex:2", False)
        st = {b["asin"]: b["state"] for b in v["books"] or []}
        ok(st.get("B0000BOB01") == "downloaded" and "B000BADBAD" in st, f"bob's books, from the helper ({st})")
        ok(v["signedIn"] is True and v["last"] and v["last"]["at"], "signed in, last checked")

        # Libation has alice signed in already (set up by hand): only the owner may claim it
        r = audible.Helper(cfg["v"]["url"], cfg["v"]["key"]).call("POST", "/login/start", {"account": "alice@example.com", "locale": "au"})
        audible.Helper(cfg["v"]["url"], cfg["v"]["key"]).call("POST", "/login/finish", {"id": r["id"], "url": "https://a/?openid.oa2.authorization_code=A"})
        e = raises(lambda: A.link_start("plex:3", False, "alice@example.com", "au"), 403)
        ok(bool(e) and "owner" in e, f"carol can't claim an account Libation has already ({e})")
        ok("plex:3" not in A.links, "and isn't linked")

        # the owner links it to someone (Link To…): no signing in again
        A.view("owner", True)                       # (as the app: the page first, then what's unclaimed)
        un = A.unclaimed()
        ok([x["account"] for x in un] == ["alice@example.com"] and un[0]["signedIn"] and un[0]["locale"] in audible.LOCALES,
           f"unclaimed: alice's, not bob's ({un})")
        ok(raises(lambda: A.assign("plex:3", "nobody@example.com"), 404), "an account Libation hasn't: refused")
        ok(raises(lambda: A.assign("plex:2", "alice@example.com"), 409), "bob (linked already): refused")
        got = A.assign("plex:3", "ALICE@example.com")
        ok(got["ok"] and A.link_of("plex:3")["account"] == "alice@example.com", "linked to carol")
        ok(not any(x["account"] == "alice@example.com" for x in A.unclaimed()), "and not unclaimed now")
        ok(raises(lambda: A.assign("plex:4", "alice@example.com"), 409), "and not to a second person")
        vc = A.view("plex:3", False)
        ok(vc["link"]["account"] == "alice@example.com" and vc["signedIn"] is True and vc["books"] is not None,
           f"carol's page: alice's account, signed in, its books ({len(vc['books'] or [])})")
        with A._lock:                               # (as it was, for the owner's claim below)
            A.links.pop("plex:3")
            A._save()

        got = A.link_start("owner", True, "alice@example.com", "au")
        ok(got.get("done") and A.link_of("owner")["account"] == "alice@example.com", "the owner can")

        # check now; downloaded -> Audiobookshelf scans (the watcher)
        t = time.time()         # (alice's sign-in queued a check of hers: the helper does one at a time,
        while time.time() - t < 30 and not idle():     # so it's let finish first, or bob's waits behind it)
            time.sleep(0.3)
        A._seq = A.status(fresh=True)["data"]["seq"]
        dd = json.load(open(os.path.join(files, "fake_audible.json")))
        dd["bob@example.com"].append({"asin": "B0000BOB02", "title": "Bob Two", "author": "B"})
        dd["_slow"] = 2
        json.dump(dd, open(os.path.join(files, "fake_audible.json"), "w"))
        ok(raises(lambda: A.check("plex:3"), 409), "Check now without a link: refused")
        A.check("plex:2")
        t = time.time()
        job = None
        while time.time() - t < 15 and not job:
            A.status(fresh=True)    # (activity() uses a status up to 5 s old: a 2 s download could be missed)
            a = A.activity(900)
            job = a["job"] if a["job"] and a["job"].get("title") == "Bob Two" else None
            vo = A.view("owner", True) if job else None
            time.sleep(0.3)
        ok(job and job["uids"] == ["plex:2"] and job["title"] == "Bob Two", f"Activity: bob's download, as his ({job})")
        vc = A.view("plex:3", False)
        ok(vo["job"] and vo["job"]["title"] == "Bob Two", "the owner sees what's downloading")
        ok(vc["job"] is None, "carol (not linked) doesn't")
        # (2026-11-20) a check bob's account is part of, busy with someone else's book: he's told it's busy, not
        # with what; the author the helper still has after it isn't his to see either
        bobs, real_status = A.link_of("plex:2")["account"], A.status
        busy = {"phase": "downloading", "title": "Alice's Secret", "author": "A. Nother", "account": "someone@else.example",
                "accounts": [bobs.upper(), "someone@else.example"], "n": 1, "of": 2, "started": 5, "bookStarted": 6}
        A.status = lambda fresh=False: {"data": {"job": dict(busy)}, "error": None}
        try:
            vb = A.view("plex:2", False)["job"]
            ok(vb == {"phase": "others", "started": 5}, f"someone else's book in bob's check: busy, no title ({vb})")
            ok(A.view("owner", True)["job"]["title"] == "Alice's Secret", "...the owner still sees which")
            busy.update(phase="reading", title=None)
            vb = A.view("plex:2", False)["job"]
            ok(vb == {"phase": "reading", "started": 5}, f"...and no author left over after it ({vb})")
            busy.update(phase="downloading", title="Bob Three", account=bobs)
            ok(A.view("plex:2", False)["job"]["title"] == "Bob Three", "his own book: he sees which")
        finally:
            A.status = real_status
        t = time.time()
        while time.time() - t < 20 and not idle():
            time.sleep(0.3)
        import threading
        threading.Thread(target=A.watch, daemon=True).start()
        time.sleep(1.5)
        ok(len(scans) == 1, f"more downloaded: Audiobookshelf is asked to scan ({len(scans)})")
        rec = A.activity(900)["recent"]
        ok(any(x["title"] == "Bob Two" and x["ok"] and x["uid"] == "plex:2" for x in rec), "Activity: done, as bob's")
        ok(any(x["asin"] == "B000BADBAD" and not x["ok"] and x["error"] for x in rec), "and his failed one, with why")

        # the owner: everyone's, at once
        asked = time.time()
        ok(A.check_all() == {"queued": True}, "the owner's Check Everyone: queued")
        t = time.time()
        lst = {}
        while time.time() - t < 20:
            lst = (A.status(fresh=True)["data"] or {}).get("last") or {}
            if lst.get("at", 0) > asked and idle():
                break
            time.sleep(0.3)
        ok(lst.get("at", 0) > asked and lst.get("accounts", "x") is None and not lst.get("error"),
           f"and it checked every account ({lst})")

        # unlink
        A.unlink("plex:2")
        ok(A.link_of("plex:2") is None, "bob unlinked")
        accs = [x["AccountId"] for x in json.load(open(os.path.join(files, "AccountsSettings.json")))["Accounts"]]
        ok("bob@example.com" not in accs, "and Libation forgot him")
        ok(A.unlink("plex:2") == {"ok": True}, "unlinking again is fine")
        cfg["v"] = None
        ok(raises(lambda: A.link_start("plex:3", False, "c@x.com", "au"), 409) and A.view("plex:3", False)["setUp"] is False,
           "not set up: said so")
    finally:
        p.terminate()
        p.wait(10)
        log.close()
        if fails:
            print("\n--- helper log ---\n" + open(os.path.join(d, "helper.log")).read()[-3000:])
        shutil.rmtree(d, ignore_errors=True)
    print(f"\n{'ALL OK' if not fails else str(len(fails)) + ' FAILED'}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
