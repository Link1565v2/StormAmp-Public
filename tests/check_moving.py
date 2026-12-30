"""Offline: Settings › Move StormAmp, the data folder (moving.py), in temp folders with made-up data. A whole move, and
every way it can go wrong: no room, a bad folder, stopped or cut off at each step, a server that won't start from the
new folder, moving back, Roll Back's kept copy, and Remove Old Folder.

    python -I tests\\check_moving.py
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import moving  # noqa: E402

fails = 0
top = os.path.realpath(tempfile.mkdtemp(prefix="stormamp-moving-"))


LINE = "utf-8-sig" if os.name == "nt" else "utf-8"     # (how moving.py writes data-folder.txt)


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


def put(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(text if isinstance(text, bytes) else text.encode())


def get(path):
    with open(path, encoding="utf-8-sig") as f:
        return f.read()


n = 0


def fresh():
    """A made-up program folder and data folder: (here, data, new)."""
    global n
    n += 1
    base = os.path.join(top, str(n))
    here, data = os.path.join(base, "Server"), os.path.join(base, "Old Data")
    put(os.path.join(here, "app.py"), "app")
    put(os.path.join(data, "settings.json"), json.dumps({"adbPath": os.path.join(data, "tools", "adb.exe"), "other": data + " 2", "music": "M:\\Music"}))
    put(os.path.join(data, "users.json"), '{"a": 1}')
    put(os.path.join(data, "cache", "remuxed", "x.m4a"), os.urandom(3_000_000))
    put(os.path.join(data, "backups", "Música", "a list.csv"), "songs")
    put(os.path.join(data, "updates", "previous", "data-folder.txt"), data + "\r\n")
    os.makedirs(os.path.join(data, "adb-home"))
    put(os.path.join(here, "previous-files.sha256"), hashlib.sha256((data + "\r\n").encode()).hexdigest() + " data-folder.txt\r\n" + "0" * 64 + " app.py\r\n")
    moving.point_at(here, data)
    return here, data, os.path.join(base, "New", "StormAmp Data")


def refused(m, to, word):
    try:
        m.look(to)
    except moving.MoveError as e:
        return word in str(e) or print("   said:", e)
    return False


def run(m, to):
    """The first pass; True if it asked for the restart."""
    asked, m.job = [], None             # (a new start of the server has no job)
    m.start(to, lambda: asked.append(1))
    t = time.time()
    while not asked and m.job and time.time() - t < 30:
        time.sleep(0.02)
    return bool(asked)


def folder(here):
    return get(os.path.join(here, "data-folder.txt")).strip()


said = []
start = lambda here: moving.at_start(here, folder(here), said.append)

try:
    # ---- what it turns down
    here, data, new = fresh()
    m = moving.Mover(here, data)
    check("a folder in the program folder is refused", refused(m, os.path.join(here, "data"), "program folder"))
    check("...and one that holds it", refused(m, os.path.dirname(here), "program folder"))
    check("a folder in the data folder is refused", refused(m, os.path.join(data, "x"), "inside the one"))
    check("the folder it's in already is refused", refused(m, data, "already"))
    check("part of a path is refused", refused(m, "StormAmp Data", "in full"))
    check("nothing typed is refused", refused(m, "  ", "Say which"))
    put(os.path.join(top, "full", "holiday.jpg"), "x")
    check("a folder with other things in it is refused", refused(m, os.path.join(top, "full"), "other things"))
    put(os.path.join(top, "afile"), "x")
    if os.name == "nt":
        check("Windows' own folder is refused", refused(m, os.path.join(os.environ["SystemRoot"], "StormAmp Data"), "Windows' own"))
        moving.open = lambda *a, **k: (_ for _ in ()).throw(PermissionError(13, "Permission denied"))
        check("a folder StormAmp can't write in is refused at the check", refused(m, os.path.join(top, "New One"), "can't write"))
        del moving.open
    check("a file is refused", refused(m, os.path.join(top, "afile"), "a file"))
    if os.name == "nt":
        gone = next(f"{c}:\\" for c in "QXYZWVUT" if not os.path.exists(f"{c}:\\"))
        check("a drive that isn't there is refused", refused(m, gone + "StormAmp Data", "isn't there"))
        check("a whole drive is refused", refused(m, gone, "whole drive"))
    check("Docker or --data says so", refused(moving.Mover(here, data, "Set in Docker"), new, "Set in Docker"))
    check("not during an update", refused(moving.Mover(here, data, None, lambda: True), new, "updated"))
    real = shutil.disk_usage
    shutil.disk_usage = lambda p: type("U", (), {"free": 1_000_000})()
    check("not enough room is said", refused(m, new, "enough room"))
    shutil.disk_usage = real
    check("none of that made or changed anything", not os.path.exists(os.path.dirname(new)) and not m.state() and folder(here) == data)

    # ---- a whole move
    got = m.look(new)
    check("it says how much there is", got["files"] == 5 and got["bytes"] > 3_000_000, got)
    check("the first pass finishes and asks for a restart", run(m, new) and m.state()["stage"] == "switch", m.state())
    check("nothing is switched yet", folder(here) == data)
    put(os.path.join(data, "users.json"), '{"a": 2}')           # (StormAmp was still running)
    put(os.path.join(data, "late.json"), '{"late": true}')
    os.remove(os.path.join(data, "backups", "Música", "a list.csv"))
    check("the next start uses the new folder", start(here) == new and folder(here) == new, said)
    check("a change since the first pass came too", get(os.path.join(new, "users.json")) == '{"a": 2}' and os.path.isfile(os.path.join(new, "late.json")))
    check("a file deleted since is gone there", not os.path.exists(os.path.join(new, "backups", "Música", "a list.csv")))
    s = json.loads(get(os.path.join(new, "settings.json")))
    check("a path in the data folder follows it", s["adbPath"] == os.path.join(new, "tools", "adb.exe"), s)
    check("...and nothing else is changed", s["other"] == data + " 2" and s["music"] == "M:\\Music", s)
    check("the old folder is as it was", json.loads(get(os.path.join(data, "settings.json")))["adbPath"].startswith(data))
    check("empty folders come too", os.path.isdir(os.path.join(new, "adb-home")))
    kept = os.path.join(new, "updates", "previous", "data-folder.txt")
    lines = get(os.path.join(here, "previous-files.sha256")).splitlines()
    with open(kept, "rb") as f:
        h = hashlib.sha256(f.read()).hexdigest()
    check("Roll Back's copy names the new folder, and still passes its check", get(kept).strip() == new and lines[0] == h + " data-folder.txt" and len(lines) == 2, lines)
    check("it isn't done until the server answers", m.state()["stage"] == "trying" and moving.Mover(here, new).status()["old"] is None)
    check("answering settles it", moving.settled(here, new, said.append) and m.state()["stage"] == "done")
    check("the next start is an ordinary one", start(here) == new and m.state()["stage"] == "done")
    m2 = moving.Mover(here, new)
    check("the old folder is offered for removal", m2.status()["old"] == data)

    # ---- moving back, then for good
    put(os.path.join(new, "users.json"), '{"a": 3}')
    check("it can move back into the old folder", run(m2, data) and start(here) == data and moving.settled(here, data, said.append))
    check("...with what's changed since", get(os.path.join(data, "users.json")) == '{"a": 3}')
    check("...and its paths", json.loads(get(os.path.join(data, "settings.json")))["adbPath"] == os.path.join(data, "tools", "adb.exe"))
    m3 = moving.Mover(here, data)
    put(os.path.join(new, "mine.txt"), "not StormAmp's")
    r = m3.remove_old()
    check("Remove Old Folder leaves what isn't StormAmp's, and names it", r["left"] == ["mine.txt"] and os.listdir(new) == ["mine.txt"], r)
    os.remove(os.path.join(new, "mine.txt"))
    check("...and takes the folder when there's nothing else", m3.remove_old()["left"] == [] and not os.path.exists(new))
    check("the folder in use is still whole", os.path.isfile(os.path.join(data, "cache", "remuxed", "x.m4a")))

    # ---- cut off, at each step
    here, data, new = fresh()
    m = moving.Mover(here, data)
    jobs = []
    real_mirror = moving.mirror
    moving.mirror = lambda *a, **k: (_ for _ in ()).throw(OSError(28, "No space left on device"))
    check("the drive filling up stops it", not run(m, new) and m.state()["stage"] == "failed" and "Nothing was changed" in m.state()["message"], m.state())
    moving.mirror = real_mirror
    moving.jsonstore.save(m.path, {"stage": "copying", "from": data, "to": new})
    check("stopped in the first pass: still the old folder", start(here) == data and m.state()["stage"] == "failed")
    check("the half-made copy is taken up again", run(m, new))
    real_point = moving.point_at
    moving.point_at = lambda *a: (_ for _ in ()).throw(KeyboardInterrupt())     # (the power goes, at the worst moment)
    try:
        start(here)
    except KeyboardInterrupt:
        pass
    moving.point_at = real_point
    check("cut off at the switch: the next start finishes it", start(here) == new and folder(here) == new and get(os.path.join(new, "users.json")) == '{"a": 1}', m.state())
    check("...with Roll Back's list right for it", get(os.path.join(here, "previous-files.sha256")).startswith(hashlib.sha256((new + "\r\n").encode(LINE)).hexdigest()))

    here, data, new = fresh()
    m = moving.Mover(here, data)
    run(m, new)
    real_copy = moving._repoint_files
    moving._repoint_files = lambda *a: (_ for _ in ()).throw(OSError(5, "Input/output error"))
    check("a fault in the last part: the old folder", start(here) == data and folder(here) == data and "still using" in m.state()["message"], m.state())
    moving._repoint_files = real_copy
    check("...and it can be tried again", run(m, new) and start(here) == new)
    check("a server that never answers there gets a few tries", start(here) == new and start(here) == new)
    check("...then goes back to the old folder", start(here) == data and folder(here) == data and "didn't start" in m.state()["message"], m.state())
    check("...with Roll Back's list right for it", get(os.path.join(here, "previous-files.sha256")).startswith(hashlib.sha256((data + "\r\n").encode()).hexdigest()))
    check("...and the old folder untouched", json.loads(get(os.path.join(data, "settings.json")))["adbPath"].startswith(data))
    check("nothing is offered for removal then", m.status()["old"] is None)

    # ---- a file that can't be read
    here, data, new = fresh()
    m = moving.Mover(here, data)
    real_file = moving.copy_file

    def locked(src, dst):
        if os.path.basename(src) in busy:
            raise PermissionError(13, "in use", src)
        real_file(src, dst)
    moving.copy_file = locked
    busy = {"x.m4a"}
    check("a cached copy that can't be read is left out", run(m, new))
    busy = {"users.json"}
    shutil.rmtree(new)
    check("anything else that can't be stops it", not run(m, new) and "users.json" in m.state()["message"], m.state())
    moving.copy_file = real_file
    put(os.path.join(data, "updates", "previous", "data-folder.txt"), "C:\\elsewhere")
    run(m, new)
    start(here)
    check("a changed kept copy is left for Roll Back to refuse", get(os.path.join(new, "updates", "previous", "data-folder.txt")) == "C:\\elsewhere")

    # ---- asked for by Setup: python moving.py --setup-move, then the server that starts after it
    here, data, new = fresh()
    shutil.copy2(os.path.join(ROOT, "moving.py"), here)
    shutil.copy2(os.path.join(ROOT, "jsonstore.py"), here)
    why = os.path.join(top, "why.txt")

    def setup(to):
        return subprocess.run([sys.executable, os.path.join(here, "moving.py"), "--setup-move", to, why]).returncode
    check("Setup: a folder that won't do is said", setup(data) == 1 and "already" in open(why, encoding="utf-8-sig").read())
    m, said = moving.Mover(here, data), []
    m.asked(lambda: None, said.append)
    check("...and nothing is left for the server to do", not said and not m.state())
    check("Setup: a good one is left for the server", setup(new) == 0 and folder(here) == data)
    m.asked(lambda: None, said.append)
    for _ in range(200):
        if m.state().get("stage") == "switch":
            break
        time.sleep(0.05)
    check("...which moves it", start(here) == new and folder(here) == new and "as Setup was asked" in said[0], (said, m.state()))
    m2 = moving.Mover(here, new)
    m2.asked(lambda: None, said.append)
    check("...once only", sum("Setup was asked" in x for x in said) == 1 and not m2.job, (said, os.listdir(here)))
    here, data, new = fresh()
    put(os.path.join(here, moving.ASKED), json.dumps({"to": os.path.join(data, "x")}))
    m = moving.Mover(here, data)
    m.asked(lambda: None, said.append)
    check("one that can't be done by then is said on the page", m.state()["stage"] == "failed" and "Nothing was changed" in m.state()["message"], m.state())
finally:
    shutil.rmtree(top, ignore_errors=True)
print("ALL PASSED" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
