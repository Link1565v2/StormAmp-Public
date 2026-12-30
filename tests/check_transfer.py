"""Offline: Settings › Move StormAmp, the transfer file (transfer.py), in temp folders with made-up data and secrets. What
goes and what doesn't, that nothing is ever on disk unlocked, a file that's been changed or cut short, a wrong passphrase,
and arriving: put in place, cut off part way, put back.

    python -I tests\\check_transfer.py
"""
import base64
import hashlib
import json
import os
import shutil
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import dpapi  # noqa: E402
import moving  # noqa: E402
import transfer  # noqa: E402

transfer.SCRYPT = {"n": 1 << 12, "r": 8, "p": 1}       # (quick: the real one is meant to be slow)
fails = 0
top = os.path.realpath(tempfile.mkdtemp(prefix="stormamp-transfer-"))
PASS = "correct horse battery"
SECRET = "made-up-refresh-token-0123456789"


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


def put(folder, rel, body):
    p = os.path.join(folder, *rel.split("/"))
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "wb") as f:
        f.write(body if isinstance(body, bytes) else (body if isinstance(body, str) else json.dumps(body)).encode())
    return p


def load(folder, rel):
    with open(os.path.join(folder, *rel.split("/")), encoding="utf-8-sig") as f:
        return json.load(f)


def everything(folder):
    return {os.path.relpath(os.path.join(d, f), folder).replace(os.sep, "/") for d, _, fs in os.walk(folder) for f in fs}


def on_disk(folder, *words):
    """Is any of these words in any file under the folder?"""
    for d, _, fs in os.walk(folder):
        for f in fs:
            with open(os.path.join(d, f), "rb") as g:
                b = g.read()
            if any(w.encode() in b for w in words):
                return f
    return None


def error(f):
    try:
        f()
    except moving.MoveError as e:
        return str(e)
    return ""


try:
    old, new, usb = (os.path.join(top, x) for x in ("Old Data", "New Data", "usb"))
    for x in (old, new, usb):
        os.makedirs(x)
    dpapi.use_folder(old)
    foreign = base64.b64encode(base64.b64decode(transfer.DPAPI_START + "=") + b"\x01\0\0\0" + os.urandom(87)).decode()
    put(old, "settings.json", {"tidal": {"refresh": dpapi.protect(SECRET), "clientId": "abc"}, "serverId": "plex1", "broken": {"key": foreign},
                               "adbPath": os.path.join(old, "tools", "adb.exe"), "name": "Ünï"})
    put(old, "settings.json.prev", {"tidal": 1})
    put(old, "users.json", {"plex:5": {"name": "Sam", "token": dpapi.protect(SECRET + "-sam")}})
    put(old, "sessions.json", {"hash": {"exp": 1, "uid": "owner"}})
    put(old, "damaged.json", "{not json")
    put(old, "something-new.json", {"later": [dpapi.protect(SECRET + "-later")]})
    put(old, "secret.key", "k") if os.name == "nt" else None
    put(old, "tidalmirror.key", "k")
    put(old, "logs/server.log", "log")
    put(old, "tools/yt-dlp.exe", b"x" * 1000)
    put(old, "updates/prefs.json", {"mode": "ask", "developer": True})
    put(old, "updates/previous/app.py", "x")
    put(old, "backups/2026 a.csv", "song")
    put(old, "backups/state/state-1.zip", "zip")
    put(old, "cache/remuxed/a.m4a", os.urandom(2_500_000))
    put(old, "cache/ytm-signin/Cookies", "browser")
    put(old, "cache/lyrics/1.json", {"words": "la"})
    put(old, "readalong/queue.json", [])
    put(old, "private/google-services.json", {"project": 1})
    put(old, "private/firebase-service-account.json", {"private_key": "k"})

    # ---- the file
    f1 = os.path.join(usb, "a.stormamp")
    seen = []
    plex = {"url": "http://192.168.1.9:32400", "token": "plex-" + SECRET, "machineId": "plex1", "name": "Plex on OLD"}
    got = transfer.make(old, f1, PASS, "1.2.0", False, plex, seen.append)
    check("the file is made", os.path.getsize(f1) > 500 and got["files"] == 10 and seen, got)
    check("a sign-in that can't be read even here is named, not fatal", got["locked"] == ["settings.json: broken.key"], got["locked"])
    check("nothing in it can be read without the passphrase", not on_disk(usb, SECRET, "Sam", "Old Data", "clientId"))
    check("nothing unlocked was written beside it", os.listdir(usb) == ["a.stormamp"] and not on_disk(top, SECRET))
    check("the old folder wasn't changed", "plexServer" not in load(old, "settings.json"))
    f2 = os.path.join(usb, "b.stormamp")
    big = transfer.make(old, f2, PASS, "1.2.0", True)
    check("Playback Copies go when they're ticked", big["bytes"] > 2_500_000 and big["files"] == 11, big)
    z = transfer.sizes(old)
    check("the page's sizes agree", z["copies"] == 2_500_000 and 0 < z["always"] < 20_000 and z["left"] > 1000, z)

    # ---- opened wrongly
    check("a wrong passphrase is said", "doesn't open" in error(lambda: transfer.open_file(new, f1, "wrong horse battery", "1.2.0")))
    check("a file that isn't one is said", "isn't a StormAmp" in error(lambda: transfer.open_file(new, put(top, "x.stormamp", "hello"), PASS, "1.2.0")))
    check("an older StormAmp is told to update", "update StormAmp here first" in error(lambda: transfer.open_file(new, f1, PASS, "1.1.9")))
    with open(f2, "rb") as f:
        b = f.read()
    bad = {"changed": b[:1_500_000] + bytes([b[1_500_000] ^ 1]) + b[1_500_001:], "cut short": b[:-40], "missing its last piece": b[:1_100_000],
           "added to": b + b"more"}
    for k, v in bad.items():
        said = error(lambda: transfer.open_file(new, put(top, "bad.stormamp", v), PASS, "1.2.0"))
        check(f"a file that's been {k} is refused", "copy it here again" in said, said)
    # (whole pieces swapped: each is good by itself)
    h = len(transfer.MAGIC) + 4 + int.from_bytes(b[len(transfer.MAGIC):len(transfer.MAGIC) + 4], "big")
    p = 4 + transfer.PIECE + 16
    said = error(lambda: transfer.open_file(new, put(top, "bad.stormamp", b[:h] + b[h + p:h + 2 * p] + b[h:h + p] + b[h + 2 * p:]), PASS, "1.2.0"))
    check("one with its pieces in another order is refused", bool(said), said)
    check("none of those left anything behind", everything(new) == set(), everything(new))
    real = shutil.disk_usage
    shutil.disk_usage = lambda p: type("U", (), {"free": 1000})()
    check("no room is said", "enough room" in error(lambda: transfer.open_file(new, f1, PASS, "1.2.0")))
    shutil.disk_usage = real
    for x in ("../x", "a/../../x", "/x", "a//b", ""):
        check(f"a name that leads out is refused: {x!r}", error(lambda: transfer.safe_rel(x)))
    if os.name == "nt":
        check("a Linux name Windows can't have is made one it can", transfer.safe_rel("a/b: c\\..\\d?.csv") == os.path.join("a", "b_ c_.._d_.csv") and transfer.safe_rel("nul.txt") == "_nul.txt")

    # ---- arriving, on a computer with a key of its own
    if os.name != "nt":
        import keyfile
        keyfile._key.clear()
        dpapi.use_folder(new)
    put(new, "settings.json", {"serverId": "other", "fresh": True})
    put(new, "queues.json", {"mine": 1})
    n = transfer.open_file(new, f1, PASS, "1.3.0")
    check("a good one opens", n["files"] == 10, n)
    check("nothing is in place yet", load(new, "settings.json").get("fresh") and not os.path.exists(os.path.join(new, "users.json")))
    check("nothing unlocked is on the disk", not on_disk(top, SECRET), on_disk(top, SECRET))
    # (cut off part way: two files in place, then the power goes)
    real, count = transfer._shift, []

    def cut(a, b):
        count.append(1)
        if len(count) > 5:
            raise KeyboardInterrupt
        real(a, b)
    transfer._shift = cut
    try:
        transfer.at_start(new)
    except KeyboardInterrupt:
        pass
    transfer._shift = real
    check("cut off part way, the next start finishes it", transfer.at_start(new, lambda m: None) is True)
    s = load(new, "settings.json")
    check("the sign-ins open here", dpapi.unprotect(s["tidal"]["refresh"]) == SECRET and dpapi.unprotect(load(new, "users.json")["plex:5"]["token"]) == SECRET + "-sam")
    check("...in a file StormAmp only started keeping later, too", dpapi.unprotect(load(new, "something-new.json")["later"][0]) == SECRET + "-later")
    check("the old computer's Plex is named by its address", s["plexServer"]["url"] == plex["url"] and dpapi.unprotect(s["plexServer"]["token"]) == plex["token"], s)
    check("the one that couldn't be read is as it was", s["broken"]["key"] == foreign)
    check("a path in the old data folder is in this one", s["adbPath"] == os.path.join(new, "tools", "adb.exe"), s["adbPath"])
    check("Developer Mode stays behind", load(new, "updates/prefs.json") == {"mode": "ask"})
    here = everything(new)
    check("people stay signed in, backups and lyrics come", {"sessions.json", "backups/2026 a.csv", "cache/lyrics/1.json", "readalong/queue.json", "private/google-services.json", "damaged.json"} <= here, here)
    check("logs, tools, keys, browser profiles and copies don't", not [x for x in here if x.startswith(("logs", "tools", "updates/previous", "cache/ytm", "cache/remuxed", "backups/state"))
          or x in ("secret.key" if os.name == "nt" else "", "tidalmirror.key", "private/firebase-service-account.json", "restore.json")], here)
    check("this one's own files are kept aside, not mixed in", load(new, "before-restore/queues.json") == {"mine": 1} and "queues.json" not in here and load(new, "before-restore/settings.json")["fresh"])
    a = load(new, "arrived.json")
    check("it says where it's from", a["locked"] == ["settings.json: broken.key"] and a["plexHere"] and not a["crossed"], a)
    check("the next start is an ordinary one", transfer.at_start(new) is False)

    # ---- it can't be put in place: as it was
    new2 = os.path.join(top, "New 2")
    put(new2, "settings.json", {"fresh": 2})
    if os.name != "nt":
        keyfile._key.clear()
        dpapi.use_folder(new2)
    transfer.open_file(new2, f1, PASS, "1.2.0")
    stuck = []

    def fault(a, b):
        if "restore" + os.sep in a and "before-restore" not in a and len(stuck) < 5:
            stuck.append(1)
            raise OSError(5, "Input/output error")
        real(a, b)
    transfer._shift = fault
    for _ in range(5):
        try:
            transfer.at_start(new2)
        except OSError:
            pass
    check("after five tries it's put back as it was", transfer.at_start(new2) is False and load(new2, "settings.json") == {"fresh": 2} and "couldn't" in load(new2, "transfer-failed.json")["message"], everything(new2))
    transfer._shift = real

    # ---- asleep: the file is made, and only then
    if os.name != "nt":
        keyfile._key.clear()
        dpapi.use_folder(old)
    check("a short passphrase is refused", "longer" in error(lambda: transfer.ask_to_sleep(old, usb, "short", False, "me")) and not transfer.asleep(old))
    check("the program folder is refused for the file", "program folder" in error(lambda: transfer.ready_to_make(old, usb, os.path.join(usb, "x"), False)))
    check("inside the data folder is refused", "data folder" in error(lambda: transfer.ready_to_make(old, top + "x", os.path.join(old, "cache"), False)))
    transfer.ask_to_sleep(old, transfer.ready_to_make(old, top + "x", "", False), PASS, False, "me")
    check("the passphrase isn't on the disk in the open", not on_disk(old, PASS))
    woken = []
    z = transfer.Sleeper(old, "1.2.0", lambda: None, lambda: woken.append(1), lambda m: None)
    z.begin()
    check("it makes the file and stays asleep", z.status(True)["there"] and transfer.asleep(old)["stage"] == "asleep" and not woken, z.s)
    check("the passphrase is gone from the disk", "pass" not in transfer.asleep(old) and not os.path.exists(os.path.join(old, "asleep.json.prev")) or "pass" not in open(os.path.join(old, "asleep.json.prev")).read())
    check("anyone else isn't told where it is", "file" not in z.status(False))
    again = transfer.Sleeper(old, "1.2.0", lambda: None, lambda: woken.append(1))
    again.begin()
    check("started again, it's still asleep and makes nothing more", len(os.listdir(os.path.join(old, "transfer"))) == 1 and not woken)
    again.wake()
    check("woken, it's an ordinary server again", woken and not transfer.asleep(old))
    transfer.ask_to_sleep(old, os.path.join(top, "gone", "away"), PASS, False, "me")
    z = transfer.Sleeper(old, "1.2.0", lambda: None, lambda: woken.append(2), lambda m: None)
    z.begin()
    check("the file can't be made: it wakes and says why", woken[-1] == 2 and not transfer.asleep(old) and load(old, "transfer-failed.json")["message"])
    transfer.jsonstore.save(os.path.join(old, "asleep.json"), {"stage": "making", "folder": usb})
    z = transfer.Sleeper(old, "1.2.0", lambda: None, lambda: woken.append(3), lambda m: None)
    z.begin()
    check("stopped while making it: it wakes and says so", woken[-1] == 3 and "stopped" in load(old, "transfer-failed.json")["message"])

    # ---- the new computer's page
    n3 = os.path.join(top, "New 3")
    put(n3, "transfer/a.stormamp", open(f1, "rb").read())
    if os.name != "nt":
        keyfile._key.clear()
        dpapi.use_folder(n3)
    fresh, asked = [True], []
    ar = transfer.Arriving(n3, "1.2.0", lambda: fresh[0], lambda: asked.append(1))
    name = os.path.join("transfer", "a.stormamp")
    check("a file put in the data folder is found", ar.status()["files"] == [name])
    check("only a file that's there can be named", "isn't there" in error(lambda: ar.start("..\\..\\x", PASS)))
    check("a wrong passphrase is said at once", "doesn't open" in error(lambda: ar.start(name, "nope nope nope")) and not ar.job)
    fresh[0] = False
    check("not over a StormAmp that's been set up", "set up already" in error(lambda: ar.start(name, PASS)))
    fresh[0] = True
    ar.start(name, PASS)
    t = time.time()
    while not asked and not ar.error and time.time() - t < 20:
        time.sleep(0.02)
    check("it opens and asks for a restart", asked and transfer.at_start(n3, lambda m: None) and load(n3, "users.json"), ar.error)

    # ---- between Windows and Linux: paths
    if os.name == "nt":
        check("a Linux data folder's paths become Windows ones", moving.repoint("/data/tools/adb", "/data", "D:\\SA") == "D:\\SA\\tools\\adb" and moving.repoint("/database/x", "/data", "D:\\SA") == "/database/x")
    else:
        check("a Windows data folder's paths become Linux ones", moving.repoint("B:\\SA Data\\tools\\adb", "b:\\SA Data", "/data") == "/data/tools/adb")
finally:
    shutil.rmtree(top, ignore_errors=True)
print("ALL PASSED" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
