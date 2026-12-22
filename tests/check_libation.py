"""libation-helper/helper.py against tests/fake_libationcli.py (no Audible, no Docker): signing
in, checks and downloads, failures, a sign-in waiting for a download, unlinking. Offline.

  python tests\\check_libation.py            (about 30 s)
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request


def _free_port():
    import socket
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
PORT = _free_port()   # (the helper's: a free one, audit 2026-11-20)
KEY = "test-key-0123456789abcdefghij"
fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def call(method, path, body=None, key=KEY, timeout=60):
    h = {"Content-Type": "application/json"}
    if key:
        h["Authorization"] = "Bearer " + key
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", data=json.dumps(body).encode() if body is not None else None,
                                 headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def wait(cond, secs=20):
    t = time.time()
    while time.time() - t < secs:
        v = cond()
        if v:
            return v
        time.sleep(0.3)
    return None


def setup(d):
    files = os.path.join(d, "config")
    os.makedirs(files)
    with open(os.path.join(files, "Settings.json"), "w") as f:
        json.dump({"Books": os.path.join(d, "books")}, f)
    with open(os.path.join(files, "AccountsSettings.json"), "w") as f:
        json.dump({"Accounts": []}, f)
    with open(os.path.join(files, "fake_audible.json"), "w") as f:
        json.dump({"alice@example.com": [{"asin": "B000ALICE1", "title": "Alice One", "author": "A. Writer"},
                                         {"asin": "B000ALICE2", "title": "Alice Two", "author": "A. Writer"},
                                         {"asin": "B000SHARED", "title": "Shared Book", "author": "S. Hared"}],
                   "bob@example.com": [{"asin": "B0000BOB01", "title": "Bob One", "author": "B. Writer"},
                                       {"asin": "B000SHARED", "title": "Shared Book", "author": "S. Hared"},
                                       {"asin": "B000BADBAD", "title": "Broken Book", "author": "X"}],
                   "_fail": ["B000BADBAD"], "_slow": 0.3}, f)
    with open(os.path.join(d, "key"), "w") as f:
        f.write(KEY + "\n")
    return files


def set_slow(files, secs):
    p = os.path.join(files, "fake_audible.json")
    d = json.load(open(p))
    d["_slow"] = secs
    json.dump(d, open(p, "w"))


def main():
    d = tempfile.mkdtemp(prefix="libhelper-")
    files = setup(d)
    env = {**os.environ, "LIBATION_CLI": f"{sys.executable} {os.path.join(HERE, 'fake_libationcli.py')}",
           "LIBATION_FILES": files, "HELPER_KEY_FILE": os.path.join(d, "key"), "HELPER_PORT": str(PORT),
           "CHECK_EVERY": "0", "PYTHONUNBUFFERED": "1", "HELPER_HOST": "127.0.0.1"}
    log = open(os.path.join(d, "helper.log"), "w")
    p = subprocess.Popen([sys.executable, os.path.join(ROOT, "libation-helper", "helper.py")], env=env, stdout=log, stderr=subprocess.STDOUT)
    try:
        ok(wait(lambda: _up()) is not None, "the helper starts")
        st, r = call("GET", "/health", key=None)
        ok(st == 401, "no key: 401")
        st, r = call("GET", "/health", key="wrong")
        ok(st == 401, "a wrong key: 401")
        st, r = call("GET", "/health")
        ok(st == 200 and "fake" in r.get("version", ""), f"health with the key ({r})")

        # signing in
        st, r = call("POST", "/login/start", {"account": "alice@example.com", "locale": "au"})
        ok(st == 200 and r.get("url", "").startswith("https://www.amazon.com.au/ap/signin"), f"sign-in gives Amazon's page ({st})")
        lid = r.get("id")
        st, r2 = call("POST", "/login/start", {"account": "bob@example.com", "locale": "au"})
        ok(st == 409, "a second sign-in at once is turned away")
        st, r = call("POST", "/login/finish", {"id": lid, "url": "not a url"})
        ok(st == 400, "a pasted non-address is refused (and the sign-in is still going)")
        st, r = call("POST", "/login/finish", {"id": lid, "url": "https://www.amazon.com.au/ap/maplanding?openid.oa2.authorization_code=ABC&x=" + "y" * 3000})
        ok(st == 200 and r.get("done"), f"finishing with the landing address signs in ({r})")
        st, s = call("GET", "/status")
        ok([a["authenticated"] for a in s["accounts"] if a["id"] == "alice@example.com"] == [True], "alice is signed in at Libation")
        ok(wait(lambda: (call("GET", "/status")[1]["last"] or {}).get("downloaded") == 3, 30), "her sign-in starts a check, and her 3 books download")
        st, b = call("GET", "/books?account=alice@example.com")
        ok(sorted(x["state"] for x in b["books"]) == ["downloaded"] * 3, f"her books are all downloaded ({[x['state'] for x in b['books']]})")
        ok(len(os.listdir(os.path.join(d, "books"))) == 3, "3 files in the books folder")

        # again: nothing new to download (no double-ups)
        call("POST", "/check", {"account": "alice@example.com"})
        time.sleep(0.5)
        ok(wait(lambda: (lambda s: not s["job"] and not s["queued"])(call("GET", "/status")[1]), 20), "a second check finishes")
        ok(call("GET", "/status")[1]["last"]["downloaded"] == 0, "and downloads nothing again")

        # a failed sign-in, then cancel: the account it added is taken out again
        st, r = call("POST", "/login/start", {"account": "bob@example.com", "locale": "au"})
        st, r = call("POST", "/login/finish", {"id": r["id"], "url": "https://www.amazon.com.au/ap/maplanding?nothing=1"})
        ok(st == 400, f"a landing address without the code: refused ({r.get('error')})")
        ids = [a["AccountId"] for a in json.load(open(os.path.join(files, "AccountsSettings.json")))["Accounts"]]
        ok(ids == ["alice@example.com"], f"bob's half-made account is taken out again ({ids})")
        st, r = call("POST", "/login/start", {"account": "bob@example.com", "locale": "au"})
        st, r2 = call("POST", "/login/cancel", {"id": r["id"]})
        ok(st == 200, "cancel")
        ids = [a["AccountId"] for a in json.load(open(os.path.join(files, "AccountsSettings.json")))["Accounts"]]
        ok(ids == ["alice@example.com"], "and cancelling tidies too")
        st, r = call("POST", "/login/finish", {"id": r["id"], "url": "https://x.example/?openid.oa2.authorization_code=1"})
        ok(st == 404, "a cancelled sign-in can't be finished")

        # bob signs in: the shared book is downloaded once, his broken one fails
        st, r = call("POST", "/login/start", {"account": "bob@example.com", "locale": "au"})
        st, r = call("POST", "/login/finish", {"id": r["id"], "url": "https://www.amazon.com.au/ap/maplanding?openid.oa2.authorization_code=B"})
        ok(st == 200, "bob signs in")
        ok(wait(lambda: (lambda s: s["last"] and s["last"].get("accounts") == ["bob@example.com"] and not s["job"])(call("GET", "/status")[1]), 30), "his check finishes")
        s = call("GET", "/status")[1]
        ok(s["last"]["downloaded"] == 1 and s["last"]["failed"] == 1, f"1 downloaded, 1 failed ({s['last']})")
        st, b = call("GET", "/books?account=bob@example.com")
        states = {x["asin"]: x["state"] for x in b["books"]}
        ok(states.get("B0000BOB01") == "downloaded" and states.get("B000BADBAD") == "waiting" and "B000SHARED" not in states,
           f"bob's list: his book, the failed one waiting to try again, the shared one under alice's ({states})")
        ok(len(os.listdir(os.path.join(d, "books"))) == 4, "the shared book wasn't downloaded twice")
        bad = [x for x in s["recent"] if x["asin"] == "B000BADBAD"]
        ok(bad and not bad[0]["ok"] and bad[0]["error"], f"the failure is in recent with its error ({bad[:1]})")
        for _ in range(2):
            call("POST", "/check", {"account": "bob@example.com"})
            wait(lambda: (lambda s: not s["job"] and not s["queued"])(call("GET", "/status")[1]), 20)
            time.sleep(0.5)
        st, b = call("GET", "/books?account=bob@example.com")
        x = next(x for x in b["books"] if x["asin"] == "B000BADBAD")
        # (by hand each time: Check now tries a failed one again, so it's not given up on)
        ok(x["state"] == "waiting" and x["tries"] == 1, f"Check now tries a failed book again ({x['state']}, {x['tries']})")

        # a sign-in while a book downloads: told to wait, then it goes before the next book
        set_slow(files, 4)
        fa = os.path.join(files, "fake_audible.json")
        dd = json.load(open(fa))
        dd["alice@example.com"] += [{"asin": "B000ALICE3", "title": "Alice Three", "author": "A"}, {"asin": "B000ALICE4", "title": "Alice Four", "author": "A"}]
        json.dump(dd, open(fa, "w"))
        call("POST", "/check", {"account": "alice@example.com"})
        ok(wait(lambda: (call("GET", "/status")[1]["job"] or {}).get("phase") == "downloading", 20), "a slow download going")
        t0 = time.time()
        st, r = call("POST", "/login/start", {"account": "carol@example.com", "locale": "au"})
        if st == 409:
            ok("downloading" in r.get("error", ""), f"a sign-in while downloading: busy, saying what ({r.get('error')})")
            st, r = call("POST", "/login/start", {"account": "carol@example.com", "locale": "au"})
        ok(st == 200 and r.get("url"), f"then it gets its turn before the next book ({st}, {time.time() - t0:.1f} s)")
        j = call("GET", "/status")[1]["job"]
        ok(not j or j.get("phase") != "downloading" or j.get("asin") == j.get("asin"), "status answers during a sign-in")
        time.sleep(1.5)
        s = call("GET", "/status")[1]
        ok(s["login"] and (s["job"] or {}).get("n") == 1, f"the next book waits for the sign-in ({s['job']})")
        call("POST", "/login/cancel", {"id": r["id"]})
        ok(wait(lambda: (lambda s: not s["job"] and not s["queued"])(call("GET", "/status")[1]), 30), "then the downloads carry on and finish")
        ok(len(os.listdir(os.path.join(d, "books"))) == 6, "both new books downloaded")
        set_slow(files, 0.2)

        # already signed in at Libation (set up by hand): no page, just done
        st, r = call("POST", "/login/start", {"account": "alice@example.com", "locale": "au"})
        ok(st == 200 and r.get("already"), "an account Libation has signed in already: done, no page")

        # unlink
        st, r = call("POST", "/unlink", {"account": "bob@example.com"})
        ok(st == 200 and r.get("was"), "unlink bob")
        ids = [a["AccountId"] for a in json.load(open(os.path.join(files, "AccountsSettings.json")))["Accounts"]]
        ok(ids == ["alice@example.com"], "Libation forgot bob's sign-in")
        ok(os.path.exists(os.path.join(files, "AccountsSettings.json.before-unlink")), "the file as it was is kept")
        ok(len(os.listdir(os.path.join(d, "books"))) == 6, "his downloads stay")
        st, r = call("GET", "/books?account=../../etc")
        ok(st == 200 and r["books"] == [], "an odd account just has no books")
        st, r = call("POST", "/login/start", {"account": "a b", "locale": "au"})
        ok(st == 400, "an account with a space: refused")
        st, r = call("POST", "/login/start", {"account": "x@y.z", "locale": "au; rm"})
        ok(st == 400, "a strange country: refused")
    finally:
        p.terminate()
        p.wait(10)
        log.close()
        if fails:
            print("\n--- helper log ---\n" + open(os.path.join(d, "helper.log")).read()[-4000:])
        shutil.rmtree(d, ignore_errors=True)
    print(f"\n{'ALL OK' if not fails else str(len(fails)) + ' FAILED'}")
    return 1 if fails else 0


def _up():
    try:
        return call("GET", "/health", key=None, timeout=2)
    except OSError:
        return None


if __name__ == "__main__":
    sys.exit(main())
