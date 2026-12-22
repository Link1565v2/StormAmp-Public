r"""The play queue panel's "From …" link when the panel came from Now Playing (static/player.js npPutAway), 2026-11-26.

Stand-ins only: no browser, no network, no Plex. Runs check_np_from_link.js through node, which cuts the real
code out of static/player.js and static/playfrom.js and drives it with stand-in page elements.

What it checks: the link puts Now Playing and the panel away and doesn't open Now Playing again (it did, so the
player stayed full screen over the playlist); the playlist opens once, after the player is away, and isn't drawn
again if it's already open; Play From… does the same; a phone's playlist rows off screen aren't laid out at once.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_np_from_link.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_np_from_link.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_np_from_link.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the queue panel's playlist link doesn't put the player away as it should")
    sys.exit(1)
print("\nPASS  the queue panel's playlist link: the player put away, the playlist opened once")
