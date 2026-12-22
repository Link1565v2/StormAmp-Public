r"""Saving the queue on the device without writing the whole list each time (static/player.js, static/tv.js).

Stand-ins only: no browser, no network. Runs check_queue_save.js through node.

From the 2026-11-27 audit: the web player wrote the list the queue fills from (it can be thousands of songs) to
localStorage on every song change, and the TV wrote its whole queue every 5 s while playing. Now the web's list has
its own key, written only when it's another list, and the TV writes just the place in the song every 5 s. The
harness cuts the real code out of both files, counts what a fake localStorage is given, against the code as it was
(rollback copies, when they're there), and checks everything saved comes back: the queue, its list, the place,
a queue saved the old way, and a list key that's someone else's not taken. And with Shuffle on (the review of
27 Nov): the order before shuffling, which is that whole list again, is saved as places in the list's own key, not
song by song with every song change; it comes back whole, songs added by hand (and their mark) with it.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is set: then it
says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_queue_save.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_queue_save.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_queue_save.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  saving the queue on the device isn't as it should be")
    sys.exit(1)
print("\nPASS  the queue is saved without the whole list each time, and comes back")
