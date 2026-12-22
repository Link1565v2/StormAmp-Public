r"""The play queue's smaller fixes from the 2026-11-27 audit (L18-L22, L29), with stand-ins only: no Plex, no browser,
no network, nothing written outside a temporary folder.

  - L18: the Windows app's "A song on this PC" stand-in is never kept by the server as a song, in a player's last
    place (lastplace.py) or a recent queue (queues.py): marked `local` as it's sent now, or with no mark (an older
    page's), by its key; nor the phone's own songs by theirs (lcl_/lcd_).
  - The rest are the web page's (static/player.js, remote.js, app.js): check_low_queue.js cuts the real code out
    and runs it through node, against the code as it was before (rollback copies, when they're there) to show each
    failed then. L19: a folder or search name of the device's own never goes to the server as the queue's `from`,
    even once its songs have left the queue. L20: restoring an archived queue archives the one playing first. L21:
    an open ⋮ menu acts on its own song after a refill cut. L22: the timeline, diag and "bye" posts say who the
    page is; storage full in the offline changes isn't said to be kept. L29: the time and seek bars on each
    timeupdate without four whole-page queries, and the same on screen.
  - From the review of 27 Nov: L19 also for an archived queue put back on another player (its device-only name goes
    as "Queue"); L21 also in the Android app, where the queue's songs are new objects each time the app says what's
    in it (the nearest place with that song then).

With no node on the machine the page part fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is set:
then it says so and only the server part counts.
"""
import os
import shutil
import subprocess
import sys
sys.stdout.reconfigure(errors="replace")   # (the checks print ⋮ etc.; a Windows console may not have them)
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path[:0] = [HERE, ROOT]
import _isolate  # noqa: E402,F401  (a temp data folder: tests/_isolate.py)
import lastplace  # noqa: E402
import queues as queuesmod  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


def song(rk, title="Song"):
    return {"ratingKey": rk, "title": title, "artist": "A", "album": "Album", "albumKey": "900", "duration": 200000}


PC_NOW = {"ratingKey": "pc", "local": True, "title": "A song on this PC", "artist": "", "album": "", "duration": 1000}
PC_OLD = {k: v for k, v in PC_NOW.items() if k != "local"}      # (an older page's: no mark)

TMP = tempfile.mkdtemp(prefix="lowqueue-test-")
try:
    # ---------------------------------------------------------------- queues.py
    check("the stand-in, marked local, isn't kept as a song", queuesmod.slim(PC_NOW) is None)
    check("...nor with no mark (an older page's)", queuesmod.slim(PC_OLD) is None)
    check("...nor the phone's own songs by their keys", queuesmod.slim(song("lcl_42")) is None and queuesmod.slim(song("lcd_7")) is None)
    check("a library song still is", (queuesmod.slim(song("123")) or {}).get("ratingKey") == "123")
    check("...and a Tidal one", (queuesmod.slim(song("tidal-55")) or {}).get("ratingKey") == "tidal-55")
    Q = queuesmod.Queues(os.path.join(TMP, "queues.json"))
    head = Q.keep("u1", {"tracks": [song("1", "One"), PC_OLD, song("2", "Two")], "index": 2, "from": "This PC", "why": "replaced"})
    got = Q.get("u1", head["id"])
    check("a recent queue with the old stand-in in it keeps only the library's songs",
          [t["ratingKey"] for t in got["tracks"]] == ["1", "2"] and got["index"] == 1, got)
    check("...says one was left out, and no folder name", got["left"] == 1 and got["from"] == "On the device", got)

    # ---------------------------------------------------------------- lastplace.py
    P = lastplace.Places(os.path.join(TMP, "lastplace.json"))
    P.heard("u1", {"id": "pc1", "name": "Windows", "kind": "web",
                   "state": {"track": song("1", "One"), "pos": 30, "playing": True},
                   "queue": {"tracks": [song("1", "One"), song("2", "Two")], "index": 0, "from": "Friday"}}, now=1000)
    for stand_in, what in ((PC_NOW, "marked local"), (PC_OLD, "with no mark")):
        P.heard("u1", {"id": "pc1", "name": "Windows", "kind": "web",
                       "state": {"track": stand_in, "pos": 5, "playing": True},
                       "queue": {"tracks": [song("1", "One"), stand_in, song("2", "Two")], "index": 1, "from": "This PC"}}, now=1100)
        p = P.get("u1", "pc1")
        check(f"last place: the stand-in {what} playing isn't taken as the song there", p["track"]["ratingKey"] == "1", p["track"])
        check(f"...and isn't in its queue ({what})", [t["ratingKey"] for t in p["tracks"]] == ["1", "2"], p["tracks"])
    P.save()
finally:
    shutil.rmtree(TMP, ignore_errors=True)

# ---------------------------------------------------------------- the page's part
node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_low_queue.js not run (STORMAMP_ALLOW_NO_NODE=1)")
    else:
        print("FAIL  no node on this machine: check_low_queue.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
        fails += 1
else:
    r = subprocess.run([node, os.path.join(HERE, "check_low_queue.js")], capture_output=True, text=True,
                       encoding="utf-8", errors="replace", timeout=120)
    print((r.stdout or "") + (r.stderr or ""), end="")
    check("the page's part (check_low_queue.js)", r.returncode == 0)

print(f"\n{'All passed' if not fails else f'{fails} failed'}")
sys.exit(1 if fails else 0)
