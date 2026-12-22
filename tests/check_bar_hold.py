r"""The player bar holding a remembered place when the app is reopened (static/player.js).

Stand-ins only: no browser, no network. Runs check_bar_hold.js through node.

What the owner saw on 19 Nov 2026: closing the app and opening it again, the song and the place in
it come back and play on, but the bar and the time beside it drop to 0:00 for a moment and jump
back. The harness cuts the real position(), onTime(), seekWhenReady(), seekTo() and showTrack()'s
bar check out of static/player.js and replays the reopening - the place remembered, play pressed,
the deck reading the song with its own clock still at 0, the seek landing - recording every value
the bar and the time are given, through the code as it is now and as it was before the fix.

What it checks: the old code showed the start of the song and the new never leaves the remembered
place; the mini player bar and Now Playing both show it; a converted (ALAC) stream, which restarts
at an offset, comes out the same; dragging the bar by hand still wins over the remembered place;
and a copy read again part way through a song (the iPhone's stopped reads) no longer dips to 0:00.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_bar_hold.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_bar_hold.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_bar_hold.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the bar doesn't hold the remembered place through a reopening")
    sys.exit(1)
print("\nPASS  the bar holds the remembered place through a reopening")
