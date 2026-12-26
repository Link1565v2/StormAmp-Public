r"""Bouncing Logo (2026-12-26): the DVD-screensaver visualiser (static/vizbounce.js, 2D, handed its frames by vizscene.js).

Runs check_vizbounce.js through node: the real vizset.js, vizbounce.js, vizscene.js and vizclassic.js in a vm, with
stand-in canvases. Checks it stays on the screen at 45 degrees at the reference video's speed, a new colour (60 degrees
away at least) only at a wall, the music at most 30% quicker and eased, the corner celebration (none of its sparks with
Reduce Motion or with it off), the logos and the next-shape button, little made each frame, and its wiring (lists,
Settings, the menu, viz.js, the TV, sw.js).

  python tests\check_vizbounce.py
"""
import json
import os
import shutil
import subprocess
import sys

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1)")
    sys.exit(1)

r = subprocess.run([node, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_vizbounce.js")],
                   capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240)
try:
    got = json.loads((r.stdout or "").strip().splitlines()[-1])
except (ValueError, IndexError):
    print("FAIL  check_vizbounce.js said nothing readable: " + ((r.stdout or "") + (r.stderr or ""))[-800:])
    sys.exit(1)
for p in got["problems"]:
    print("FAIL  " + p)
print("Bouncing Logo: %s; %s" % ("ok" if got["ok"] else "%d problems" % len(got["problems"]), json.dumps(got["notes"])))
sys.exit(0 if got["ok"] else 1)
