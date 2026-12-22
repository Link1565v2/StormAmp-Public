"""Checks readalong.py (audiobooks' read-along text) against tests/fake_abs.py and
tests/fake_transcriber.py: nothing real is used. Both stand-ins are on free ports, every wait is for
what's being waited for (with a time limit), and the temp folder is removed at the end (audit 2026-11-20).

  python tests/check_readalong.py
"""
import atexit
import json
import os
import shutil
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import audiobooks        # noqa: E402
import fake_abs          # noqa: E402
import fake_transcriber  # noqa: E402
import readalong         # noqa: E402

readalong.POLL = 0.1
readalong.RETRY_WAIT = 0.1

tmp = tempfile.mkdtemp(prefix="readalong-check-")
atexit.register(shutil.rmtree, tmp, True)          # (a failed assert ends it the usual way; "ALL OK" removes it itself)
asrv = fake_abs.start(0, os.path.join(tmp, "audio"))
APORT = asrv.server_address[1]
KEY = "k" * 40
tsrv = fake_transcriber.start(0, KEY, secs=0.6)
TPORT = tsrv.server_address[1]
ts = tsrv.state
B = audiobooks.Books(os.path.join(tmp, "books.json"), lambda: f"http://127.0.0.1:{APORT}")
B.signin("owner", "alice", fake_abs.PEOPLE["alice"])
B1, B2 = "3f9c2a1e-0b7d-4c55-9a10-aa01b2c3d4e5", "li_short02"
CFG = {"v": {"url": f"http://127.0.0.1:{TPORT}", "key": KEY}}
folder = os.path.join(tmp, "readalong")
R = readalong.ReadAlong(folder, B, lambda: CFG["v"])


def raises(f, status):
    try:
        f()
    except readalong.ReadAlongError as e:
        assert e.status == status, (e.status, str(e))
        return str(e)
    raise AssertionError("didn't raise")


def wait(iid, states, secs=20):
    end = time.time() + secs
    while time.time() < end:
        s = R.status(iid)
        if s["state"] in states:
            return s
        time.sleep(0.05)
    raise AssertionError(f"{iid} stuck at {R.status(iid)}")


def until(what, cond, secs=20):
    """Waits for cond() to be true (instead of a fixed sleep), failing with `what` after secs."""
    end = time.time() + secs
    while time.time() < end:
        if cond():
            return
        time.sleep(0.02)
    raise AssertionError(f"waited {secs} s for {what}")


def busy_with(iid):
    return any(q["iid"] == iid for q in R.queue) or bool(R.now and R.now.get("iid") == iid)


# ---- the transcriber's own checks
tr = readalong.Transcriber(CFG["v"]["url"], KEY)
assert tr.health()["ok"]
print("  wrong key:", raises(lambda: readalong.Transcriber(CFG["v"]["url"], "x" * 40).health(), 401))
print("  nowhere:", raises(lambda: readalong.Transcriber("http://127.0.0.1:1", KEY).health(), 502))

# ---- bad ids, nothing yet
for bad in ("../x", "", "a/b", "x" * 65):
    raises(lambda: R.status(bad), 400)
assert R.status(B1)["state"] == "none" and R.text(B1, "1001") is None

# ---- not set up
CFG["v"], keep = None, CFG["v"]
print("  not set up:", raises(lambda: R.start("owner", B1), 400))
CFG["v"] = keep

# ---- make one: making -> done; each file sent whole, its text kept
s = R.start("owner", B1)
assert s["state"] == "making" and s["files"] == 2, s
mid = wait(B1, {"making"})
seen_progress = False
end = time.time() + 20
while R.status(B1)["state"] == "making" and time.time() < end:
    p = R.status(B1)["progress"]
    seen_progress |= 0 < p < 1
    time.sleep(0.05)
s = wait(B1, {"done"})
s.pop("ebook", None)
s.pop("stage", None)    # (for a moment after the last file, the transcriber's last stage: "done")
assert s == {"files": 2, "done": 2, "progress": 1.0, "error": None, "state": "done"}, s
assert seen_progress, "progress never showed"
sizes = sorted(j["bytes"] for j in ts.jobs.values())
want = sorted(os.path.getsize(os.path.join(tmp, "audio", f)) for f in os.listdir(os.path.join(tmp, "audio")) if f.startswith(("1001", "1002")))
assert sizes == want and all(sizes), (sizes, want)
t = R.text(B1, "1001")
assert t["timed"] and t["book"] and len(t["lines"]) == 12 and t["lines"][1] == {"t": 5.0, "text": t["lines"][1]["text"]}, t
assert R.text(B1, "9999") is None
saved = json.load(open(os.path.join(folder, B1 + ".json"), encoding="utf-8"))
assert saved["inos"] == ["1001", "1002"] and saved["title"] and set(saved["files"]) == {"1001", "1002"}
assert json.load(open(os.path.join(folder, "queue.json"))) == []
print("made ok")

# ---- asking again when done: nothing's sent again
n = len(ts.jobs)
R.start("owner", B1)
wait(B1, {"done"})
until("the worker to let it go", lambda: not busy_with(B1))   # (were it sent again, that job would be in ts.jobs by now)
assert len(ts.jobs) == n, "sent again"

# ---- two at once: the second waits its turn
R.remove(B1)
assert R.status(B1)["state"] == "none" and not os.path.exists(os.path.join(folder, B1 + ".json"))
R.start("owner", B1)
s2 = R.start("owner", B2)
assert s2["state"] == "queued" and s2["place"] == 1, s2
wait(B1, {"done"})
wait(B2, {"done"})
print("queue ok")

# ---- stop part way: what's done is kept, the job's stopped there; carry on finishes it
R.remove(B1)
n0 = len(ts.jobs)
R.start("owner", B1)
wait(B1, {"making"})
until("the first file to be done", lambda: R.status(B1)["done"] >= 1)
ts.secs = 60                                     # (the second file: still going when it's stopped, however busy this PC is)
until("the second file to be sent", lambda: len(ts.jobs) >= n0 + 2)
d = len(ts.deleted)
s = R.stop(B1)
until("the stop to land", lambda: R.status(B1)["state"] != "making" and len(ts.deleted) > d)
s = R.status(B1)
assert s["state"] == "partial" and s["done"] == 1 and s["error"] is None, s
assert len(ts.deleted) == d + 1, "the job wasn't stopped at the transcriber"
ts.secs = 0.6
R.start("owner", B1)
wait(B1, {"done"})
print("stop ok")

# ---- a failure: tried again (TRIES), then shown as failed; trying again clears it
R.remove(B1)
ts.fail = 1                                      # (one failure: the retry gets it)
R.start("owner", B1)
assert wait(B1, {"done", "failed"})["state"] == "done"
R.remove(B1)
ts.fail = readalong.TRIES
R.start("owner", B1)
s = wait(B1, {"failed", "partial", "done"})
assert s["state"] == "failed" and "Pretend failure" in s["error"], s
print("  failed:", s["error"])
R.start("owner", B1)
assert R.status(B1)["error"] is None
wait(B1, {"done"})
print("failure ok")

# ---- a wrong key: not tried again
R.remove(B1)
CFG["v"] = {"url": keep["url"], "key": "w" * 40}
n = len(ts.jobs)
R.start("owner", B1)
s = wait(B1, {"failed"})
assert "key is wrong" in s["error"] and len(ts.jobs) == n, s
CFG["v"] = keep

# ---- not signed in to Books: said so
R.remove(B1)
B.signout("owner") if hasattr(B, "signout") else None
try:
    R.start("owner", B1)
    s = wait(B1, {"failed"})
    print("  signed out:", s["error"])
except (audiobooks.BooksError, readalong.ReadAlongError) as e:
    print("  signed out (refused at start):", e)
B.signin("owner", "alice", fake_abs.PEOPLE["alice"])

# ---- a restart carries on: a queued book is made by the next ReadAlong
R.remove(B1)
R.remove(B2)
with open(os.path.join(folder, "queue.json"), "w") as f:
    json.dump([{"iid": B2, "uid": "owner", "title": "x"}], f)
with open(os.path.join(folder, B2 + ".json"), "w") as f:
    json.dump({"title": "x", "inos": ["2001"], "durations": {"2001": 90}, "files": {}}, f)
R2 = readalong.ReadAlong(folder, B, lambda: CFG["v"])
R = R2
wait(B2, {"done"})
print("restart ok")

# ---- in the ebook's words: a book with an EPUB (and a narrator's intro), one with a PDF,
# one whose ebook isn't the same text; the choice of Whisper's words
fake_abs.add_ebooks()
fake_abs.EBOOKS[B1] = ("epub", fake_abs.make_epub())
words = [w.strip(".,()") for t, _ in readalong.ebooktext.paragraphs(fake_abs.EBOOKS[B1][1]) for w in t.split()]
size = {os.path.getsize(os.path.join(tmp, "audio", f"{i}.m4b")): i for i in ("1001", "1002", "2001")}
half = len(words) // 2


def heard(j, wrong=False):
    ino = size.get(j["bytes"])
    part = (["This", "is", "a", "fake", "recording", "read", "by", "nobody", "at", "all"] + words[:half]) if ino == "1001" else words[half:]
    if wrong:
        part = [f"other{k % 97}" for k in range(len(part))]
    return [(k * 0.3, k * 0.3 + 2.4, " ".join(part[k:k + 8])) for k in range(0, len(part), 8)]


ts.say = heard
R.remove(B1)
R.start("owner", B1)
wait(B1, {"done"})
end = time.time() + 20
while (R.status(B1).get("ebook") or {}).get("state") in (None, "making") and time.time() < end:
    time.sleep(0.05)
e = R.status(B1)["ebook"]
assert e["state"] == "ok" and e["matched"] > 0.9, e
t = R.text(B1, "1001", "owner")
assert t["ebook"] and t["matched"] == e["matched"], t
assert t["lines"][0]["w"] and "fake recording" in t["lines"][0]["text"], t["lines"][:2]       # (the intro: Whisper's)
assert any(x.get("h") and x["text"] == "Low Tide" for x in t["lines"]), "the chapter heading"
assert all(a["t"] <= b["t"] for a, b in zip(t["lines"], t["lines"][1:])), "not in time order"
t2 = R.text(B1, "1002", "owner")
assert t2["ebook"] and any(x["text"].startswith("Morning") or x.get("h") for x in t2["lines"]), t2["lines"][:3]
w = R.text(B1, "1001", "owner", "whisper")
assert not w["ebook"] and w["ebookState"] == "ok" and w["lines"][0]["text"].startswith("This is a fake"), w["lines"][:1]
print("  ebook words:", e, "|", t["lines"][2]["text"][:60])
# (a PDF: Whisper's words, said why)
R.remove(B2)
ts.say = None
R.start("owner", B2)
wait(B2, {"done"})
end = time.time() + 20
while (R.status(B2).get("ebook") or {}).get("state") in (None, "making") and time.time() < end:
    time.sleep(0.05)
assert R.status(B2)["ebook"]["state"] == "none" and R.text(B2, "2001", "owner")["ebook"] is False
# (another text: not used)
ts.say = lambda j: heard(j, wrong=True)
R.remove(B1)
assert not os.path.exists(os.path.join(folder, B1 + ".ebook.json")), "removing kept the ebook's words"
R.start("owner", B1)
wait(B1, {"done"})
end = time.time() + 20
while (R.status(B1).get("ebook") or {}).get("state") in (None, "making") and time.time() < end:
    time.sleep(0.05)
e = R.status(B1)["ebook"]
assert e["state"] == "poor" and e["matched"] < 0.2, e
assert R.text(B1, "1001", "owner")["ebook"] is False and R.text(B1, "1001", "owner")["ebookState"] == "poor"
print("ebook words ok")

# ---- the book's files moved (Audiobookshelf re-scanned them: same book, new file ids): its text follows them
def moved(iid, files):
    t, a, _, ch = fake_abs.BOOKS[iid]
    fake_abs.BOOKS[iid] = (t, a, files, ch)
moved(B2, [("2501", 90, 550)])
assert R.text(B2, "2501") is None, "moved without asking Audiobookshelf"
t = R.text(B2, "2501", "owner")
assert t and t["lines"], t
assert R.text(B2, "2001", "owner") is None and R.status(B2)["state"] == "done"
bj = json.load(open(os.path.join(folder, B2 + ".json"), encoding="utf-8"))
assert bj["inos"] == ["2501"] and list(bj["files"]) == ["2501"] and list(bj["durations"]) == ["2501"], bj["inos"]
assert R.text(B2, "7777", "owner") is None, "another book's file"
# (the ebook's words follow too: not lined up again)
moved(B1, [("1101", 60, 330), ("1102", 60, 440)])
before = json.load(open(os.path.join(folder, B1 + ".ebook.json"), encoding="utf-8"))
t = R.text(B1, "1102", "owner")
ej = json.load(open(os.path.join(folder, B1 + ".ebook.json"), encoding="utf-8"))
assert t and t["ebookState"] == "poor" and ej["key"] == ["1101", "1102"] and set(ej["files"]) == ({"1101", "1102"} if before.get("files") else set()), (ej["key"], list(ej["files"]))
assert ej["made"] == before["made"], "lined up with the ebook again"
assert R.text(B1, "1101", "owner")["lines"], "the other file"
# (not sure it's the same files: a different length, or a file more: left alone)
moved(B1, [("1201", 60, 330), ("1202", 75, 440)])
assert R.text(B1, "1201", "owner") is None and R.text(B1, "1101", "owner") is not None
moved(B1, [("1301", 60, 330), ("1302", 60, 440), ("1303", 30, 500)])
assert R.text(B1, "1301", "owner") is None
assert json.load(open(os.path.join(folder, B1 + ".json"), encoding="utf-8"))["inos"] == ["1101", "1102"]
print("moved files ok")

# ---- the book re-added under a new id (the old one gone): its text is adopted, once it's asked for
readalong.ADOPT_AGAIN = 0
NEW = "li_short09"
fake_abs.BOOKS[NEW] = fake_abs.BOOKS[B2]; fake_abs.META[NEW] = fake_abs.META[B2]
assert R.status(NEW)["state"] == "none"
assert not R.adopt("owner", NEW), "adopted while the old book's still there (two copies)"
assert os.path.exists(os.path.join(folder, B2 + ".json"))
fake_abs.BOOKS[NEW] = ("Short Stories", "B. Author", [("2901", 90, 550)], fake_abs.BOOKS[B2][3])
del fake_abs.BOOKS[B2]
assert R.adopt("owner", "li_other77") is False                     # (not a book there)
assert R.text(NEW, "2901") is None, "adopted without asking Audiobookshelf"
t = R.text(NEW, "2901", "owner")
assert t and t["lines"], t
assert R.status(NEW)["state"] == "done" and R.status(B2)["state"] == "none"
assert not os.path.exists(os.path.join(folder, B2 + ".json")) and not os.path.exists(os.path.join(folder, B2 + ".ebook.json"))
assert json.load(open(os.path.join(folder, NEW + ".json"), encoding="utf-8"))["inos"] == ["2901"]
assert R.status(NEW)["ebook"]["state"] == "none", R.status(NEW)["ebook"]                     # (its ebook state came too)
# (a different book with the same title, or one of another length: not adopted)
B3 = "li_back03"
R.start("owner", B3); wait(B3, {"done"})
fake_abs.BOOKS["li_back88"] = ("The Road Back", "A. Writer", [("3801", 45, 660)], [("Home", 0, 30)]); fake_abs.META["li_back88"] = fake_abs.META[B3]
del fake_abs.BOOKS[B3]
assert not R.adopt("owner", "li_back88") and os.path.exists(os.path.join(folder, B3 + ".json"))
print("re-added books ok")

# ---- the book page's "done" is checked against the book's files as Audiobookshelf has them now
assert R.check("owner", NEW) == "ok"
assert R.check("owner", "li_nothing1") == "none"
fake_abs.BOOKS[NEW] = ("Short Stories", "B. Author", [("2951", 90, 550)], fake_abs.BOOKS[NEW][3])
assert R.check("owner", NEW) == "moved" and R.check("owner", NEW) == "ok"
assert R.text(NEW, "2951")["lines"], "not moved to the new file"
fake_abs.BOOKS[NEW] = ("Short Stories", "B. Author", [("3001", 30, 660)], fake_abs.BOOKS[NEW][3])   # (another edition: another length)
assert R.check("owner", NEW) == "mismatch"
assert json.load(open(os.path.join(folder, NEW + ".json"), encoding="utf-8"))["inos"] == ["2951"], "changed on a mismatch"
assert R.text(NEW, "3001", "owner") is None
real = R.books
R.books = audiobooks.Books(os.path.join(tmp, "nobody.json"), lambda: "http://127.0.0.1:1")
assert R.check("owner", NEW) == "unknown"
R.books = real
R.start("owner", NEW); wait(NEW, {"done"})                       # (made again, for the files it has now)
bj = json.load(open(os.path.join(folder, NEW + ".json"), encoding="utf-8"))
assert bj["inos"] == ["3001"] and list(bj["files"]) == ["3001"], (bj["inos"], list(bj["files"]))
assert R.check("owner", NEW) == "ok"
print("checked against the files ok")

# ---- stopped and asked for again straight away (2026-11-20): the new asking is its own, not wiped out by the old
for _ in range(3):
    R.remove(NEW)
    ts.secs = 60                                    # (still going when it's stopped, however busy this PC is)
    R.start("owner", NEW)
    end = time.time() + 10
    while not (R.now and R.now.get("job")) and time.time() < end:
        time.sleep(0.02)
    old = R.now["run"]
    R.stop(NEW); R.start("owner", NEW)
    # (the old run may already be gone from R.cancel by now - the worker drops it as it stops - so what's checked is
    # what matters: the new asking is queued as a run of its own, follow-up audit 2026-11-20)
    assert [q["run"] for q in R.queue if q["iid"] == NEW] not in ([], [old]), (R.cancel, R.queue)
    ts.secs = 0.6                                   # (the new asking's own job: quick)
    s = wait(NEW, {"done", "failed", "none", "partial"})
    assert s["state"] == "done" and not s["error"], s
    assert [f["result"] for f in R.finished if f["iid"] == NEW] == ["done"], R.finished
    assert not R.cancel, R.cancel
print("stop then start ok")

# ---- audit 2026-12-11 M3: queue.json is never read as a book, and "queue" (or a device name) is never a book's id
with open(os.path.join(folder, "queue.json"), "w") as f:     # (a book waiting: the line isn't empty)
    json.dump([{"iid": "li_waiting1", "uid": "owner", "title": "x", "run": "r1"}], f)
index = R._saved_index()
assert "queue" not in index, list(index)
assert R.adopt("owner", "li_nobook01") is False                  # (crashed: 'list' object has no attribute 'get')
for bad in ("queue", "QUEUE", "con", "nul", "com1"):
    raises(lambda: R.remove(bad), 400)
    raises(lambda: R.status(bad), 400)
assert os.path.exists(os.path.join(folder, "queue.json")), "the line itself was removed"
with R.lock:
    R._save_queue()
print("reserved names ok")

# ---- audit 2026-12-11 L10: saves of the line that fail never end the worker
real_save = R._save_queue
said_saves = []


def save_fails():
    said_saves.append(1)
    raise OSError(28, "No space left on device")


R.remove(NEW)
R.start("owner", NEW)
R._save_queue = save_fails
s = wait(NEW, {"done", "failed"})
until("the worker to let it go", lambda: not busy_with(NEW))
assert s["state"] == "done" and said_saves, (s, said_saves)
R._save_queue = real_save
R.remove(NEW)
R.start("owner", NEW)                                       # (with the worker gone, this waited for ever)
assert wait(NEW, {"done", "failed"})["state"] == "done"
print("worker keeps going ok")

# ---- audit 2026-12-11 L16: who asked is read with the line, not after the lock is let go
R3 = readalong.ReadAlong(os.path.join(tmp, "readalong3"), B, lambda: None)
R3.queue = [{"iid": "li_first001", "uid": "owner", "title": "a", "run": "x1"},
            {"iid": "li_second01", "uid": "bob", "title": "b", "run": "x2"}]   # (no notify: its worker sleeps on)


class Shrinks:
    """The lock; as it's let go, another thread shortens the line."""
    def __init__(self, real):
        self.real, self.armed = real, True

    def __enter__(self):
        return self.real.__enter__()

    def __exit__(self, *a):
        r = self.real.__exit__(*a)
        if self.armed:
            self.armed = False
            R3.queue = R3.queue[:1]
        return r


R3.lock = Shrinks(R3.lock)
s3 = R3.status("li_second01")
assert s3["state"] == "queued" and s3["by"] == "bob", s3
print("status under the lock ok")

# ---- audit 2026-12-11 L11: a damaged EPUB is kept as failed, not fetched again on every ask, until it changes
import io        # noqa: E402
import zipfile   # noqa: E402
good = fake_abs.make_epub()
zin, buf = zipfile.ZipFile(io.BytesIO(good)), io.BytesIO()
with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as zout:
    for n in zin.namelist():
        zout.writestr(n, zin.read(n))
raw = bytearray(buf.getvalue())
spot = raw.find(b"<p>")
raw[spot + 3] ^= 0x20                                        # (one letter changed: its CRC no longer matches)
fake_abs.EBOOKS[NEW] = ("epub", bytes(raw))
fetched = []
real_open = R.books.open_ebook
R.books.open_ebook = lambda *a, **k: (fetched.append(1), real_open(*a, **k))[1]
ts.say = None
try:
    ep = os.path.join(folder, NEW + ".ebook.json")
    until("the worker to let it go", lambda: not busy_with(NEW))      # (it lines a finished book up itself)
    until("no lining up", lambda: not R.ebook_busy)
    if os.path.exists(ep):                                   # (lined up when it was made, before it had an EPUB)
        os.remove(ep)
    R.text(NEW, "3001", "owner")
    until("the EPUB to be tried", lambda: (R.status(NEW).get("ebook") or {}).get("state") not in (None, "making"))
    e = R.status(NEW)["ebook"]
    assert e["state"] == "failed" and "damaged" in (e.get("error") or ""), e
    for _ in range(3):
        R.text(NEW, "3001", "owner")
        until("no lining up", lambda: not R.ebook_busy)
    assert len(fetched) == 1, (f"fetched {len(fetched)} times", e, open(ep, encoding="utf-8").read()[:300], json.load(open(os.path.join(folder, NEW + ".json"), encoding="utf-8"))["inos"])
    # (more of the book's text made: looked at again, but the same EPUB isn't fetched again)
    ej = json.load(open(ep, encoding="utf-8")); ej["key"] = []; json.dump(ej, open(ep, "w", encoding="utf-8"))
    R.text(NEW, "3001", "owner")
    until("no lining up", lambda: not R.ebook_busy)
    assert len(fetched) == 1 and R.status(NEW)["ebook"]["state"] == "failed", (len(fetched), R.status(NEW)["ebook"])
    # (the EPUB changed: tried again)
    fake_abs.EBOOKS[NEW] = ("epub", good)
    ej = json.load(open(ep, encoding="utf-8")); ej["key"] = []; json.dump(ej, open(ep, "w", encoding="utf-8"))
    R.text(NEW, "3001", "owner")
    until("no lining up", lambda: not R.ebook_busy)
    assert len(fetched) == 2 and R.status(NEW)["ebook"]["state"] != "failed", (len(fetched), R.status(NEW)["ebook"])
finally:
    R.books.open_ebook = real_open
print("damaged EPUB ok")

print("ALL OK")
for srv in (asrv, tsrv):
    srv.shutdown()
shutil.rmtree(tmp, ignore_errors=True)
sys.stdout.flush()
os._exit(0)
