r"""Repeat sent with a queue to a controlled player (audit 18 Dec 2026), with stand-ins only: no browser, no TV, no
network. Runs check_remote_repeat.js through node.

What it checks: the TV page sets Repeat from a queue ("load") sent with one (the ★ Favourite from a phone: shuffled and
repeating; a book: off) and leaves it alone when none is sent; the controller (static/remote.js) follows such a queue
with the Repeat command, for players that don't read it from the queue (an Android app from before this), but not for
a Chromecast, nor when the queue didn't get there; and on the web player the two together change Repeat once, never
stepping it on.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_remote_repeat.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_remote_repeat.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_remote_repeat.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  Repeat sent with a queue to another player didn't come out right")
    sys.exit(1)
print("\nPASS  Repeat sent with a queue reaches the player it's sent to")
