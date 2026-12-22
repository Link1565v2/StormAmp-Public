r"""Swipe left on a playlist's song to remove it (static/app.js swipeToRemove, static/local.js), 2026-11-22.

Stand-ins only: no browser, no network, no Plex. Runs check_swipe.js through node, which cuts the real code out of
static/app.js and static/local.js and drives it with fake touches on fake rows.

What it checks: a scroll never removes a song (straight, drifting sideways, turning sideways later, a short swipe,
a swipe right, two fingers, a touch at the screen's edge or on a drag handle, a row that can't be changed); a
swipe past the threshold asks first, and Cancel removes nothing; and Undo puts the song back where it was in a
Plex playlist (online, and offline through the Later queue), in Edit Mode (an unsaved change) and in a Phone
Playlist.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_swipe.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_swipe.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_swipe.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  swipe to remove doesn't work as it should")
    sys.exit(1)
print("\nPASS  swipe to remove: a scroll never removes, it asks first, and Undo puts the song back")
