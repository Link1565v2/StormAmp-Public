r"""No play counted for the song you jump to from past halfway of another (static/player.js, audit 2026-11-27 H3).

Stand-ins only: no browser, no network. Runs check_play_count.js through node.

Jumping from past halfway of one song to another gave the new song a play at once (and another when it really
passed halfway): the pause fires a timeupdate while prepare() waits for the new song's details, and the deck said
"new song" with the old song's clock still in its <audio>. The harness cuts the real prepare(), countPlay(),
position() and length() out of player.js and replays the jump with a fake <audio> that fires timeupdate on pause,
through the code as it is now and as it was before the fix, recording every play sent.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is set: then it
says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_play_count.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_play_count.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_play_count.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  a jump to another song isn't counted as it should be")
    sys.exit(1)
print("\nPASS  a jump to another song gets its play only when it passes halfway")
