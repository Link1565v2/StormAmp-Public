r"""The music taken away, not paused (static/player.js), with stand-ins only: no browser, no network.

Runs check_taken_away.js through node. That harness cuts the real taken-away block out of
static/player.js and replays the iPhone's log of 19 Nov 2026, when a phone call stopped the music
with the phone locked and the lock screen's play then did nothing: the page was frozen by Safari
within seconds of the sound stopping, and every timer in it stopped for 18 min 34 s.

What it checks: an interruption starts the music again while the page still runs; opening StormAmp
afterwards starts it again by itself; a pause the page asked for (the lock screen's pause, a tap)
is left alone; it gives up after a few goes instead of fighting Safari; and it keeps out of the way
of a music video, another player, a handover and the end of a song.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_taken_away.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_taken_away.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_taken_away.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the replay of 19 Nov 2026 didn't come out right")
    sys.exit(1)
print("\nPASS  the phone call of 19 Nov 2026 replays as it should")
