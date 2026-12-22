"""Flow: which shapes share the screen, no mirror on a theme's own shapes, and how they move (2026-11-25).

The user: "The flow viz needs to be more thoughtful on which objects appear together. Some clash and just look messy.
Also the custom theme shapes shouldn't have the half mirror thing applied to them. The custom theme shapes can be a bit
more chaotic in motion where it makes sense." They chose curated pairs, no mirror or kaleidoscope on theme shapes, faces
and logos wandering, objects pulsing with a burst from behind.

Runs check_flow_pairs.js through node: the real vizset.js, vizshapes.js and vizflow.js with a stand-in WebGL, driven
frame by frame on its own clock with made-up music. Never more than two shapes at once, a second only with one it's
paired with, no two busy ones cross-faded; mirror and kaleidoscope 0 whenever a theme's own shape is drawn (the usual
shapes keep them); faces and logos wander but no further off the screen than before, objects burst, Off is off.
The KISS faces' and instruments' exact shape: check_kiss_faces.py. No Plex, no server, no browser.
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

r = subprocess.run([node, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_flow_pairs.js")],
                   capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=460)
try:
    got = json.loads((r.stdout or "").strip().splitlines()[-1])
except (ValueError, IndexError):
    print("FAIL  check_flow_pairs.js said nothing readable: " + ((r.stdout or "") + (r.stderr or ""))[-600:])
    sys.exit(1)
for p in got["problems"]:
    print("FAIL  " + p)
print("Flow pairs: %d frames; %d second shapes (%d frames), %d frames of theme shapes with no mirror, %d theme shapes moved%s"
      % (got["frames"], got["pairs"], got["pairFrames"], got["mirrorFrames"], got["moved"], " - ok" if got["ok"] else ""))
if got["ok"] and (got["frames"] < 40000 or got["mirrorFrames"] < 5000 or got["moved"] < 70):
    print("FAIL  too little was measured to say")
    sys.exit(1)
sys.exit(0 if got["ok"] else 1)
