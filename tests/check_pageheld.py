r"""What the page is holding (static/player.js), with stand-ins only: no browser, no network.

Runs check_pageheld.js through node. Safari kills the iPhone's web app after about sixty songs
played in one page (63 on 18 Nov 2026, 64 on 19 Nov; the most any page has survived is 54), and
nothing in the page is known to hold a song once it's done. So the page now says what it holds
every two minutes - songs played, MB made into copies, copy URLs open, the queue's length, how
many elements, how long it's been up - and the next kill can be read instead of guessed at.

What it checks: the line reads right on a fresh page; a copy read into memory is counted with its
size and its URL still comes back; letting a copy go is counted; and the 19 November page replays
to the numbers its own log shows (64 songs, 1851 MB, 236 minutes), with the same song starting
again not counted as a new one.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_pageheld.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_pageheld.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_pageheld.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the counts didn't come out right")
    sys.exit(1)
print("\nPASS  the page says what it holds")
