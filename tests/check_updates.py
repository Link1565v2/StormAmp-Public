"""Offline: the server updating itself (updates.py) against a fake release feed on 127.0.0.1, with a test key
made here (never the project's). Looks, signatures, betas, skipping, fetching and checking the installer, and what
it hands the tray app (apply.json). The tray's own part is tested by installing (installer\\build.ps1 -TestTray).

    python -I tests\\check_updates.py
"""
import base64
import hashlib
import http.server
import json
import os
import shutil
import sys
import tempfile
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
os.environ["STORMAMP_UPDATE_FIRST_WAIT"] = "100000"      # (the background loop never runs here)
import updates  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey  # noqa: E402
from cryptography.hazmat.primitives import serialization  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


key = Ed25519PrivateKey.generate()
updates.PUBLIC_KEY = base64.b64encode(key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)).decode()
other = Ed25519PrivateKey.generate()

FILES = {}          # path -> bytes the fake GitHub serves
RELEASES = []


def release(ver, pre=False, draft=False, signer=key, serve=None, size=None):
    exe = (f"installer {ver} " * 5000).encode()
    name = f"StormAmpServerSetup-{ver}.exe"
    man = json.dumps({"version": ver, "installer": name, "size": size or len(exe),
                      "sha256": hashlib.sha256(exe).hexdigest(), "notes": f"What's new in {ver}"}).encode()
    FILES[f"/d/{ver}/{name}"] = serve if serve is not None else exe
    FILES[f"/d/{ver}/m"] = man
    FILES[f"/d/{ver}/s"] = base64.b64encode(signer.sign(man))
    RELEASES.append({"tag_name": "v" + ver, "prerelease": pre, "draft": draft, "body": "", "assets": [
        {"name": name, "size": size or len(exe), "browser_download_url": f"{BASE}/d/{ver}/{name}"},
        {"name": "stormamp-release.json", "size": len(man), "browser_download_url": f"{BASE}/d/{ver}/m"},
        {"name": "stormamp-release.json.sig", "size": 1, "browser_download_url": f"{BASE}/d/{ver}/s"}]})
    return exe


class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps(RELEASES).encode() if self.path == "/releases" else FILES.get(self.path)
        if body is None:
            self.send_response(404); self.end_headers(); return
        self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
BASE = f"http://127.0.0.1:{srv.server_address[1]}"
threading.Thread(target=srv.serve_forever, daemon=True).start()
os.environ["STORMAMP_UPDATE_FEED"] = BASE + "/releases"

root = tempfile.mkdtemp(prefix="stormamp-updtest-")
here, data = os.path.join(root, "app"), os.path.join(root, "data")
os.makedirs(here)
open(os.path.join(here, "unins000.exe"), "wb").close()
busy, played = [], [0.0]


def make(version="1.0.0"):
    return updates.Updates(data, here, version, lambda: list(busy), lambda: played[0], lambda: True)


try:
    # --- what a copy may do
    os.makedirs(os.path.join(here, ".git"))
    u = make()
    check("a git checkout never looks", "development copy" in u.why_no_check())
    os.rmdir(os.path.join(here, ".git"))
    os.environ["STORMAMP_UPDATE_FEED"] = "https://api.github.com/repos/OWNER/REPO/releases"   # (a copy with no address)
    check("no release address yet: says so", "no release address" in make().why_no_check())
    os.environ["STORMAMP_UPDATE_FEED"] = BASE + "/releases"
    u = make()
    check("an installed copy under the tray may install", u.why_no_install() == "" or os.name != "nt", u.why_no_install())
    check("the default is Download and Ask, Stable", (u.prefs["mode"], u.prefs["channel"]) == ("ask", "stable"))

    # --- Developer Mode (2026-11-20): off unless turned on; on, StormAmp's releases stop
    check("Developer Mode is off by default, and Settings is told", u.prefs["developer"] is False and u.status()["developer"] is False)
    os.environ["STORMAMP_UPDATE_FEED"] = updates.FEED               # (looking at the project's own releases)
    d = make()
    d.set_developer(True)
    check("on: StormAmp's releases aren't looked for, and it says why", "Developer Mode is on" in d.why_no_check(), d.why_no_check())
    check("...nor installed", "Developer Mode is on" in d.why_no_install())
    try:
        d.check_soon(); asked = "it looked anyway"
    except updates.UpdateError as e:
        asked = "Developer Mode" in str(e)
    check("...and Check Now is refused, saying so", asked is True, asked)
    check("...kept where the deploy script reads it", json.load(open(os.path.join(data, "updates", "prefs.json")))["developer"] is True)
    check("...and it's still on after a restart", make().prefs["developer"] is True)
    try:
        d.set_developer("yes"); took = True
    except updates.UpdateError:
        took = False
    check("...only on or off", took is False)
    d.set_developer(False)
    check("off: releases again", d.why_no_check() == "" and make().prefs["developer"] is False, d.why_no_check())
    os.environ["STORMAMP_UPDATE_FEED"] = BASE + "/releases"         # (builds of its own: the developer's)
    d = make(); d.set_developer(True)
    check("on, with builds of its own to look at: those are still looked for", d.why_no_check() == "", d.why_no_check())
    d.set_developer(False)
    # (a server from before the switch that had files put straight onto it: a developer's, until turned off)
    data2 = os.path.join(root, "data2")
    open(os.path.join(here, "deployed-from.txt"), "w").close()
    old = updates.Updates(data2, here, "1.0.0", lambda: [], lambda: 0.0, lambda: True)
    check("not chosen yet, but deployed to before: taken as on, and written down",
          old.prefs["developer"] is True and json.load(open(os.path.join(data2, "updates", "prefs.json")))["developer"] is True)
    old.set_developer(False)
    check("...and once turned off it stays off, whatever was put on it",
          updates.Updates(data2, here, "1.0.0", lambda: [], lambda: 0.0, lambda: True).prefs["developer"] is False)
    os.remove(os.path.join(here, "deployed-from.txt"))
    u = make()

    # --- nothing newer
    release("0.9.0")
    u.check()
    check("an older release isn't offered", u.available is None and not u.error, u.error)

    # --- a newer one: fetched and checked (Download and Ask)
    exe = release("1.0.1")
    release("1.0.2", draft=True)
    release("1.1.0", pre=True)
    u.check()
    a = u.available
    check("the newest stable is offered (not the draft or the beta)", a and a["version"] == "1.0.1", a)
    check("its notes come from the signed list", a and a["notes"] == "What's new in 1.0.1")
    p = os.path.join(data, "updates", "StormAmpServerSetup-1.0.1.exe")
    check("Download and Ask fetches it", a and a.get("ready") and open(p, "rb").read() == exe)
    check("state is kept for a restart", make().available["version"] == "1.0.1")
    st = u.status()
    check("status has no download address", "url" not in (st["available"] or {}))

    # --- installing: apply.json for the tray
    r = u.install("the owner")
    job = json.load(open(os.path.join(data, "updates", "apply.json")))
    check("install hands the tray the checked installer", r == {"installing": "1.0.1"} and job["installer"] == p
          and job["sha256"] == hashlib.sha256(exe).hexdigest() and job["from"] == "1.0.0", job)
    # (audit 2026-11-27: and the release's signed list with it, for the tray to check again - tools\tray\Release.cs)
    signed = base64.b64decode(job.get("manifest") or "")
    check("...with the release's signed list and signature, as they came", signed == FILES["/d/1.0.1/m"]
          and updates.verify(signed, job.get("signature") or "") and json.loads(signed)["sha256"] == job["sha256"])
    check("...which Settings isn't sent", not {"manifest", "signature"} & set(u.status()["available"] or {}))
    u.skip("1.0.1")
    check("feed cleanup preserves a pending installer", open(job["installer"], "rb").read() == exe)
    restarted = make()
    check("startup cleanup preserves the tray handoff", restarted.applying and open(p, "rb").read() == exe)
    os.remove(os.path.join(data, "updates", "apply.json"))
    # (review 2026-11-21) the tray couldn't start it and took the file away: after a while, asking again is allowed
    with restarted.lock:
        still = restarted._waiting_for_tray()
        restarted._applied_at -= restarted.APPLY_WAIT + 1
        check("a handoff the tray has just taken still counts as going on; one long gone doesn't",
              still is True and restarted._waiting_for_tray() is False and restarted._pending_installer is None)
    check("...and Settings is told the same (it isn't shown as installing for good)", restarted.status()["applying"] is False)
    u = make()
    u.skip("")
    u.check()
    with open(p, "ab") as f:
        f.write(b"x")
    try:
        u.install("the owner"); ok = False
    except updates.UpdateError as e:
        ok = "changed" in str(e)
    check("a fetched installer that's changed since isn't installed", ok and not os.path.exists(os.path.join(data, "updates", "apply.json")))

    # --- Beta takes the pre-release
    u.set_prefs(channel="beta")
    u.check()
    check("Beta offers the pre-release", u.available and u.available["version"] == "1.1.0" and u.available["beta"], u.available)
    u.set_prefs(channel="stable")

    # --- skipping
    u.check()
    u.skip("1.0.1")
    u.check()
    check("a skipped version isn't offered again", u.available is None)
    check("its fetched installer is deleted", not os.path.exists(p))
    release("1.0.3")
    u.check()
    check("a newer one than the skipped is", u.available and u.available["version"] == "1.0.3")

    # --- Tell Me doesn't fetch
    u.set_prefs(mode="tell")
    release("1.0.4")
    u.check()
    check("Tell Me only says", u.available["version"] == "1.0.4" and not u.available["ready"]
          and not os.path.exists(os.path.join(data, "updates", "StormAmpServerSetup-1.0.4.exe")))
    # (one fetch at a time: Download pressed while the loop's fetching made both fail, audit 2026-11-17)
    u.progress = [5, 10]
    try:
        u.download()
        check("a second fetch while one's going is refused", False)
    except updates.UpdateError as e:
        check("a second fetch while one's going is refused", "already" in str(e), e)
    check("...and the first one's progress is left be", u.progress == [5, 10])
    u.progress = None
    u.download()
    check("...and Download fetches it then", u.available["ready"])
    u.set_prefs(mode="ask")

    # --- not ours, or not what it says
    release("1.0.5", signer=other)
    u.check()
    # (2026-11-21: nor does it hide the good one below it - it's logged, and that one stays on offer)
    check("a release signed with another key isn't taken", u.error == "" and u.available["version"] == "1.0.4", (u.error, u.available))
    RELEASES.pop()
    release("1.0.6", serve=b"something else entirely" * 1000)
    u.check()
    check("an installer that isn't the signed one is refused and deleted",
          "isn't the one" in u.error or "bigger" in u.error, u.error)
    check("...and nothing half-fetched is left", not any(n.endswith(".part") or "1.0.6" in n for n in os.listdir(os.path.join(data, "updates"))))
    RELEASES.pop()

    # --- Automatic waits for quiet
    played[0] = time.time()
    check("not idle right after a song", not u.idle())
    played[0] = time.time() - updates.IDLE_S - 5
    busy.append("a Tidal sync")
    check("not idle while busy", not u.idle())
    busy.clear()
    check("idle after 15 quiet minutes", u.idle())

    # --- Roll Back
    try:
        u.roll_back("the owner"); ok = False
    except updates.UpdateError as e:
        ok = "no earlier version" in str(e)
    check("Roll Back with nothing kept says so", ok)
    prev = os.path.join(data, "updates", "previous")
    os.makedirs(prev)
    open(os.path.join(prev, "app.py"), "w").close()
    json.dump({"version": "0.9.9"}, open(os.path.join(data, "updates", "previous.json"), "w"))
    u.roll_back("the owner")
    job = json.load(open(os.path.join(data, "updates", "apply.json")))
    check("Roll Back hands the tray the kept version", job.get("rollback") is True and job["version"] == "0.9.9", job)

    # --- (audit 2026-11-27) Automatic doesn't put a version on again and again that didn't install, nor one rolled back
    data3 = os.path.join(root, "data3")
    apply3, result3 = os.path.join(data3, "updates", "apply.json"), os.path.join(data3, "updates", "result.json")
    mk3 = lambda v="1.0.0": updates.Updates(data3, here, v, lambda: [], lambda: 0.0, lambda: True)

    def tray_did(ok, on):
        """What the tray's updater leaves (tools\\tray\\StormAmp.cs Result): apply.json taken, result.json written."""
        os.remove(apply3)
        json.dump({"ok": ok, "version": on, "message": "as the tray says", "at": time.time() + 1}, open(result3, "w"))

    a3 = mk3()
    a3.set_prefs(mode="auto")
    a3.check()
    want = (a3.available or {}).get("version")
    check("Automatic, fetched and quiet: it would install", want == "1.0.4" and a3.auto_now(), (want, a3.why_no_install()))
    a3.install("automatic updates")
    tray_did(False, "1.0.0")                          # (it didn't take: the old version put back)
    b3 = mk3()
    check("a version that didn't install: Automatic doesn't try it again", b3.failed == "1.0.4" and b3.available
          and b3.available["version"] == "1.0.4" and not b3.auto_now(), (b3.failed, b3.available))
    check("...Settings is told", b3.status()["failed"] == "1.0.4")
    check("...still so after another restart", mk3().failed == "1.0.4")
    check("...and Install Now still can (the owner asking)", b3.install("the owner") == {"installing": "1.0.4"})
    os.remove(apply3)
    b3 = mk3()                                        # (the tray stops and starts the server: a new one)
    release("1.0.7")
    b3.check()
    check("a newer one: Automatic as ever", b3.available and b3.available["version"] == "1.0.7" and b3.auto_now(), b3.available)
    b3.install("automatic updates")
    tray_did(True, "1.0.7")
    c3 = mk3("1.0.7")
    check("one that went in: nothing held back", c3.failed == "" and c3.tried is None, (c3.failed, c3.tried))
    os.makedirs(os.path.join(data3, "updates", "previous"))
    open(os.path.join(data3, "updates", "previous", "app.py"), "w").close()
    json.dump({"version": "1.0.4"}, open(os.path.join(data3, "updates", "previous.json"), "w"))
    c3.roll_back("the owner")
    check("Roll Back skips the version gone back from", c3.prefs["skip"] == "1.0.7")
    tray_did(True, "1.0.4")
    d3 = mk3("1.0.4")
    d3.check()
    check("...so back on the older one, Automatic doesn't put it straight back", d3.available is None and not d3.auto_now(), d3.available)
    RELEASES.pop()

    # --- (review 2026-11-27) ...in the order it really happens: the updater puts the old version back and starts it,
    # and its result.json comes after that server is up. So the server that has to hold the version back started
    # before the file was there, and has to look again
    data4 = os.path.join(root, "data4")
    apply4, result4 = os.path.join(data4, "updates", "apply.json"), os.path.join(data4, "updates", "result.json")
    mk4 = lambda: updates.Updates(data4, here, "1.0.0", lambda: [], lambda: 0.0, lambda: True)
    a4 = mk4()
    a4.set_prefs(mode="auto")
    a4.check()
    a4.install("automatic updates")
    os.remove(apply4)                                 # (the tray took it; the install fails; the old one is put back...)
    b4 = mk4()                                        # (...and started: no result.json yet)
    check("the old version started again before the tray's answer: nothing known yet",
          b4.failed == "" and (b4.tried or {}).get("version") == "1.0.4" and not os.path.exists(result4), (b4.failed, b4.tried))
    json.dump({"ok": False, "version": "1.0.0", "message": "as the tray says", "at": time.time() + 1}, open(result4, "w"))
    check("...the answer comes after: Automatic still doesn't try that version again",
          not b4.auto_now() and b4.failed == "1.0.4" and b4.tried is None, (b4.failed, b4.tried))
    check("...Settings is told, and it's kept for the next start", b4.status()["failed"] == "1.0.4" and mk4().failed == "1.0.4")
    check("...and Install Now still can", b4.install("the owner") == {"installing": "1.0.4"})
    os.remove(apply4)
    c4 = mk4()                                        # (an older answer than the asking doesn't count against the new try)
    json.dump({"ok": False, "version": "1.0.0", "message": "an old one", "at": time.time() - 3600}, open(result4, "w"))
    c4.tried = {"version": "1.0.4", "at": time.time()}
    c4.failed = ""
    c4.auto_now()
    check("an answer from before the asking isn't taken as this try's", c4.failed == "" and c4.tried is not None, (c4.failed, c4.tried))

    # --- (second review 2026-11-27) the installer ended well, the NEW version started far enough to say "I'm the one
    # running" (which forgets the try), then didn't answer: the updater put the old one back. Its answer names the
    # version tried, so the old one, with no try on record, still holds it back
    data5 = os.path.join(root, "data5")
    apply5, result5 = os.path.join(data5, "updates", "apply.json"), os.path.join(data5, "updates", "result.json")
    mk5 = lambda v="1.0.0": updates.Updates(data5, here, v, lambda: [], lambda: 0.0, lambda: True)
    a5 = mk5()
    a5.set_prefs(mode="auto")
    a5.check()
    a5.install("automatic updates")
    os.remove(apply5)
    new5 = mk5("1.0.4")                               # (the new version, started: the try is forgotten)
    check("the new version starting forgets the try", new5.tried is None and mk5().tried is None)
    json.dump({"ok": False, "version": "1.0.0", "tried": "1.0.4", "message": "1.0.4 didn't start properly",
               "at": time.time()}, open(result5, "w"))
    b5 = mk5()                                        # (the old one, put back)
    b5.check()
    check("...the old one put back still doesn't try it again (the answer names the version)",
          b5.failed == "1.0.4" and not b5.auto_now(), (b5.failed, b5.tried))
    check("...kept for the next start, and Install Now still can", mk5().failed == "1.0.4" and b5.install("the owner") == {"installing": "1.0.4"})
    os.remove(apply5)
    check("...and once that version is the one running, it's forgotten", mk5("1.0.4").failed == "")

    # --- versions
    check("versions compare as numbers", updates.vtuple("v1.10.0") > updates.vtuple("1.9.9") and updates.vtuple("1.0") < updates.vtuple("1.0.1"))
    check("odd tags aren't versions", updates.vtuple("latest") is None and updates.vtuple("v1.0-rc1") is None)

    # --- Check for Updates, asked for from the tray (2026-11-18): the tray leaves check-now.json in the
    # data folder and reads the answer from check-result.json, as it already does with apply.json
    ask = os.path.join(data, "updates", "check-now.json")
    answer = os.path.join(data, "updates", "check-result.json")
    for p in (ask, answer):
        if os.path.exists(p):
            os.remove(p)
    u = make()
    u.asked_from_tray()
    check("nothing asked for: no answer written", not os.path.exists(answer))

    RELEASES.clear()
    release("1.0.0")                                    # (the version it's on: nothing newer)
    u = make()
    open(ask, "w").close()
    u.asked_from_tray()
    r = json.load(open(answer))
    check("asked from the tray: it looks and says it's up to date", r["ok"] and "up to date" in r["message"], r)
    check("...and the asking file is taken, so it looks once", not os.path.exists(ask), os.path.exists(ask))

    release("1.4.0")
    os.remove(answer)
    open(ask, "w").close()
    u.asked_from_tray()
    r = json.load(open(answer))
    check("a newer one: the tray is told which", r["ok"] and r["available"] == "1.4.0" and "1.4.0" in r["message"], r)

    # a copy that may not look at all (a git checkout, or no release address): the reason, not an error
    os.makedirs(os.path.join(here, ".git"))
    u2 = make()
    os.remove(answer)
    open(ask, "w").close()
    u2.asked_from_tray()
    r = json.load(open(answer))
    check("a copy that can't look says why, and isn't counted as ok", not r["ok"] and "development copy" in r["message"], r)
    os.rmdir(os.path.join(here, ".git"))

    # --- the development pathway (2026-11-18): a release folder on this PC, offered to a server here
    # without going out to GitHub and back. installer\dev-release.ps1 writes exactly this: a releases.json
    # in the shape GitHub serves, with file:// addresses, signed with the project's key as a real one is.
    feed_dir = os.path.join(root, "local-feed")
    os.makedirs(feed_dir, exist_ok=True)
    dev_ver = "1.0.0.7"
    dev_exe = os.path.join(feed_dir, f"StormAmpServerSetup-{dev_ver}.exe")
    with open(dev_exe, "wb") as f:
        f.write((f"a development build {dev_ver} " * 3000).encode())
    body = open(dev_exe, "rb").read()
    dev_man = json.dumps({"version": dev_ver, "installer": os.path.basename(dev_exe), "size": len(body),
                          "sha256": hashlib.sha256(body).hexdigest(), "notes": "A development build.",
                          "built": int(time.time()), "commitAt": int(time.time()), "commit": "a" * 40}).encode()
    man_path = os.path.join(feed_dir, f"stormamp-release-{dev_ver}.json")
    with open(man_path, "wb") as f:
        f.write(dev_man)
    with open(man_path + ".sig", "wb") as f:
        f.write(base64.b64encode(key.sign(dev_man)))

    def as_url(p):
        return "file:///" + os.path.abspath(p).replace("\\", "/").lstrip("/")

    def asset(p, name):
        return {"name": name, "size": os.path.getsize(p), "browser_download_url": as_url(p)}

    feed_path = os.path.join(feed_dir, "releases.json")
    with open(feed_path, "w", encoding="utf-8") as f:
        json.dump([{"tag_name": "v" + dev_ver, "draft": False, "prerelease": False, "body": "A development build.",
                    "published_at": "2026-11-18T00:00:00Z",
                    "assets": [asset(dev_exe, os.path.basename(dev_exe)),
                               asset(man_path, "stormamp-release.json"),
                               asset(man_path + ".sig", "stormamp-release.json.sig")]}], f)

    # the server is pointed at it by one line in its data folder, as dev-release.ps1 writes it
    del os.environ["STORMAMP_UPDATE_FEED"]
    with open(os.path.join(data, "updates", "feed.txt"), "w", encoding="utf-8") as f:
        f.write(as_url(feed_path) + "\n")
    shutil.rmtree(os.path.join(data, "updates", "previous"), ignore_errors=True)
    u3 = make()
    check("a server set to a feed of its own uses it", u3.feed == as_url(feed_path) and u3.own_feed, u3.feed)
    # (dev-release.ps1 writes feed.txt while the server is running, so it mustn't need a restart to be seen)
    started_on = make()
    os.remove(os.path.join(data, "updates", "feed.txt"))
    started_on._feed_at = 0
    check("a feed taken away while it runs: back to the project's releases", not started_on.why_no_check() or "no release address" in started_on.why_no_check())
    with open(os.path.join(data, "updates", "feed.txt"), "w", encoding="utf-8") as f:
        f.write(as_url(feed_path) + "\n")
    started_on._feed_at = 0
    started_on.why_no_check()
    check("...and pointed at one while it runs: seen without a restart", started_on.feed == as_url(feed_path), started_on.feed)
    check("...and says so to Settings, which the project's own releases don't", u3.status()["feed"] == u3.feed)
    check("...and it may still look (it isn't the placeholder)", u3.why_no_check() == "", u3.why_no_check())
    u3.check()
    check("a development build in a local folder is found", (u3.available or {}).get("version") == dev_ver, u3.error or u3.available)
    got = u3.download()
    check("...fetched from the folder and checked against its signed list", os.path.getsize(got) == len(body), got)
    check("...and it's ready to install, the same as a published one", u3.available.get("ready") is True, u3.available)

    # --- a build made before the one installed isn't offered, whatever its number, on any server (2026-11-20)
    ver_file = os.path.join(here, "VERSION")
    had_version = os.path.exists(ver_file)
    if not had_version:
        with open(ver_file, "w", encoding="ascii") as f:
            f.write("1.0.0")
    later = time.time() + 3 * 86400                                 # (what's installed was built days after that build:
    os.utime(ver_file, (later, later))                              # more than a clock in another time zone accounts for)
    check("a build a few hours before the one installed isn't called older (the clocks may be in different zones)",
          u3.older_build({"built": later - 12 * 3600}) is False and u3.older_build({"built": later - 30 * 3600}) is True)
    check("a build made before the one installed is known as older (Developer Mode off)", u3.older_build(u3.available) is True)
    check("...one that doesn't say when it was built isn't held back", u3.older_build({"version": "9.9.9"}) is False)
    u3.check()
    check("...and isn't offered", u3.available is None and u3.error == "", (u3.available, u3.error))
    check("...nor is its installer kept", not [n for n in os.listdir(os.path.join(data, "updates")) if n.startswith("StormAmpServerSetup-")])
    u3.set_developer(True)
    u3.check()
    check("...nor in Developer Mode", u3.available is None and u3.error == "", (u3.available, u3.error))
    u3.set_developer(False)
    os.utime(ver_file, (time.time() - 600, time.time() - 600))      # (built before it: a build made since)
    u3.check()
    check("a build made since the one installed is offered", (u3.available or {}).get("version") == dev_ver, u3.error or u3.available)
    u3.download()
    # (2026-11-21) a higher number built before what's installed doesn't hide a lower one built since
    old_ver = "1.0.0.9"
    old_exe = os.path.join(feed_dir, f"StormAmpServerSetup-{old_ver}.exe")
    with open(old_exe, "wb") as f:
        f.write((f"an older build {old_ver} " * 3000).encode())
    old_body = open(old_exe, "rb").read()
    old_man = json.dumps({"version": old_ver, "installer": os.path.basename(old_exe), "size": len(old_body),
                          "sha256": hashlib.sha256(old_body).hexdigest(), "notes": "An older build, numbered higher.",
                          "built": int(time.time()) - 5 * 86400, "commitAt": int(time.time()) - 5 * 86400, "commit": "b" * 40}).encode()
    old_path = os.path.join(feed_dir, f"stormamp-release-{old_ver}.json")
    with open(old_path, "wb") as f:
        f.write(old_man)
    with open(old_path + ".sig", "wb") as f:
        f.write(base64.b64encode(key.sign(old_man)))
    both_feeds = json.load(open(feed_path, encoding="utf-8"))
    with open(feed_path, "w", encoding="utf-8") as f:
        json.dump(both_feeds + [{"tag_name": "v" + old_ver, "draft": False, "prerelease": False, "body": "", "published_at": "2026-11-17T00:00:00Z",
                                 "assets": [asset(old_exe, os.path.basename(old_exe)), asset(old_path, "stormamp-release.json"),
                                            asset(old_path + ".sig", "stormamp-release.json.sig")]}], f)
    u3.check()
    check("a higher number built before what's installed is passed over for the one built since",
          (u3.available or {}).get("version") == dev_ver and u3.error == "", (u3.available, u3.error))
    os.utime(ver_file, (time.time() - 9 * 86400, time.time() - 9 * 86400))  # (installed long ago: both were built since)
    u3.check()
    check("...and when both were built since, the higher number is the one offered", (u3.available or {}).get("version") == old_ver, u3.available)
    with open(feed_path, "w", encoding="utf-8") as f:
        json.dump(both_feeds, f)
    os.utime(ver_file, (time.time() - 600, time.time() - 600))
    u3.check()
    u3.download()
    if not had_version:
        os.remove(ver_file)

    # --- a build older than files put straight onto this server isn't installed (2026-11-18): installing it
    # would take them back, which is what happened once, quietly. deploy_local.ps1 leaves deployed-at.txt.
    check("nothing put straight onto it: nothing to be stale against", u3.why_stale() == "", u3.why_stale())
    deployed_at = os.path.join(here, "deployed-at.txt")
    with open(deployed_at, "w", encoding="ascii") as f:
        f.write(str(int(time.time()) + 300))            # (a later commit's files copied straight on)
    check("with Developer Mode off the owner has chosen releases, files and all: not held back", u3.why_stale() == "", u3.why_stale())
    u3.set_developer(True)
    check("a build of an older commit than those files is held back", "older commit" in u3.why_stale(), u3.why_stale())
    check("...so Settings says so and Install Now is off", "older commit" in u3.why_no_install(), u3.why_no_install())
    try:
        u3.install("the owner"); installed = "it installed anyway"
    except updates.UpdateError as e:
        installed = "older commit" in str(e)
    check("...and asking to install it is refused", installed is True, installed)
    check("...but Roll Back still works, which is meant to go back", u3._why_not_here() == "" or os.name != "nt")
    # a development build leaves the server's own files alone (server.iss, DevKeep), and says so in the signed
    # list: it can't take them back however old it is, so it isn't held up - else a busy day could never install
    kept = dict(u3.available, keepsServerFiles=True)
    check("a build that leaves the server's files alone isn't held back, however old", u3.why_stale(kept) == "", u3.why_stale(kept))
    check("...only one that says exactly that (not just anything truthy)", "older commit" in u3.why_stale(dict(u3.available, keepsServerFiles="yes")))
    check("...and the test release, which doesn't say it, carries that as False", u3.available.get("keepsServerFiles") is False, u3.available)
    with open(deployed_at, "w", encoding="ascii") as f:
        f.write(str(int(time.time()) - 300))            # (an earlier commit's, so this build is ahead)
    check("a build newer than them is fine", u3.why_stale() == "", u3.why_stale())
    # (2026-11-21) a release that doesn't say which commit it was built from can't be told apart from one that
    # would take those files back: on this PC an 18 Nov test build, 1.0.0.1, was offered in Developer Mode
    check("a release that doesn't give its commit's time is held back while files are put straight on",
          "doesn't say" in u3.why_stale({"version": "9.9.9"}), u3.why_stale({"version": "9.9.9"}))
    check("...unless it leaves the server's files alone", u3.why_stale({"version": "9.9.9", "keepsServerFiles": True}) == "")
    nc_ver = "1.0.0.10"
    nc_exe = os.path.join(feed_dir, f"StormAmpServerSetup-{nc_ver}.exe")
    with open(nc_exe, "wb") as f:
        f.write((f"a build that doesn't say its commit {nc_ver} " * 3000).encode())
    nc_body = open(nc_exe, "rb").read()
    nc_man = json.dumps({"version": nc_ver, "installer": os.path.basename(nc_exe), "size": len(nc_body),
                         "sha256": hashlib.sha256(nc_body).hexdigest(), "notes": "Built before commits were signed in."}).encode()
    nc_path = os.path.join(feed_dir, f"stormamp-release-{nc_ver}.json")
    with open(nc_path, "wb") as f:
        f.write(nc_man)
    with open(nc_path + ".sig", "wb") as f:
        f.write(base64.b64encode(key.sign(nc_man)))
    with open(feed_path, "w", encoding="utf-8") as f:
        json.dump(both_feeds + [{"tag_name": "v" + nc_ver, "draft": False, "prerelease": False, "body": "", "published_at": "2026-11-18T00:00:00Z",
                                 "assets": [asset(nc_exe, os.path.basename(nc_exe)), asset(nc_path, "stormamp-release.json"),
                                            asset(nc_path + ".sig", "stormamp-release.json.sig")]}], f)
    u3.check()
    check("...and isn't offered: the next one down that says its commit is",
          (u3.available or {}).get("version") == dev_ver and u3.error == "", (u3.available, u3.error))
    check("...nor is its installer fetched", not os.path.exists(os.path.join(data, "updates", f"StormAmpServerSetup-{nc_ver}.exe")))
    os.remove(deployed_at)
    check("with nothing put straight onto this server, it isn't held back", u3.why_stale({"version": "9.9.9"}) == "")
    u3.check()
    check("...and is offered", (u3.available or {}).get("version") == nc_ver, (u3.available, u3.error))
    with open(feed_path, "w", encoding="utf-8") as f:
        json.dump(both_feeds, f)
    u3.check()
    u3.set_developer(False)

    # a local feed is no way round the signing: the key is still the only thing that counts
    bad_man = json.dumps({"version": "1.0.0.8", "installer": os.path.basename(dev_exe), "size": len(body),
                          "sha256": hashlib.sha256(body).hexdigest(), "notes": "Not ours."}).encode()
    bad_path = os.path.join(feed_dir, "stormamp-release-1.0.0.8.json")
    with open(bad_path, "wb") as f:
        f.write(bad_man)
    with open(bad_path + ".sig", "wb") as f:
        f.write(base64.b64encode(other.sign(bad_man)))       # (signed with another key)
    feed = json.load(open(feed_path))
    feed.insert(0, {"tag_name": "v1.0.0.8", "draft": False, "prerelease": False, "body": "", "published_at": "",
                    "assets": [asset(dev_exe, os.path.basename(dev_exe)), asset(bad_path, "stormamp-release.json"),
                               asset(bad_path + ".sig", "stormamp-release.json.sig")]})
    with open(feed_path, "w", encoding="utf-8") as f:
        json.dump(feed, f)
    u3.check()
    check("a local release signed with another key is refused too (the good one below it stays on offer)",
          u3.error == "" and (u3.available or {}).get("version") == dev_ver, (u3.error, u3.available))
    with open(feed_path, "w", encoding="utf-8") as f:
        json.dump(feed[:1], f)                          # (only the one that isn't ours)
    u3.check()
    check("...and with nothing else to offer, it's said why", "isn't signed" in u3.error and u3.available is None, (u3.error, u3.available))
    os.environ["STORMAMP_UPDATE_FEED"] = BASE + "/releases"
    os.remove(os.path.join(data, "updates", "feed.txt"))
finally:
    srv.shutdown()
    shutil.rmtree(root, ignore_errors=True)

print("All passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
