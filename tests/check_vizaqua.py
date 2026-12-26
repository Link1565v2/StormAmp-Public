r"""Aquarium (2026-12-26): the reef tank visualiser (static/vizaqua.js, 2D, handed its frames by vizscene.js).

Runs check_vizaqua.js through node: the real vizset.js, vizaqua.js, vizscene.js and vizclassic.js in a vm, with
stand-in canvases, on their own clock, fed made-up music. Checks:
- The light on the beat, for photosensitivity: eased in and out, at most VIZ_AQUA_GLOW brighter, a small change each
  frame, swells at least VIZ_AQUA_BEAT_GAP apart; none with Reduce Motion or Follow The Music at 0.
- The fish: there, quicker when it's louder, never a jump in pace; slower with Reduce Motion; Fish (Few to Lots)
  changes how many, the tank staying. Bubbles and Light Rays off: none.
- The 3D fish: three and the clownfish pair, near and far, never lost out of the tank; nothing made again frame by
  frame. With no WebGL (softDraw): the same fish in the same places, each with a picture of its own; on a slow device
  they take turns at being drawn afresh.
- Themes left off it unless its Themes switch is on.
- The picture: the tank's picture and the fish sheet asked for (nothing broken while they aren't there); no canvas
  made frame by frame, nor for vizqual.js's steps (a size down or up, lite on and off); an upright screen keeps the
  tank's foot and its left heap, water carried on above.
- Light Rays: off to start with; on, five beams and the ripples (lite: two beams, no ripples).
- The next-shape button: a dip to dark and a new set of fish.
- The wiring: the lists (A to Z), its settings page and Title Case labels, viz.js reading the file when it's wanted,
  tv.html, viz.html, sw.js, the next-shape buttons and the TV remote; no other maker's names in it.
No browser, no server, no Plex: it can't show how it looks, or how smoothly a real phone or TV draws it.

  python tests\check_vizaqua.py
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

r = subprocess.run([node, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_vizaqua.js")],
                   capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240)
try:
    got = json.loads((r.stdout or "").strip().splitlines()[-1])
except (ValueError, IndexError):
    print("FAIL  check_vizaqua.js said nothing readable: " + ((r.stdout or "") + (r.stderr or ""))[-800:])
    sys.exit(1)
for p in got["problems"]:
    print("FAIL  " + p)
print("Aquarium: %s; %s" % ("ok" if got["ok"] else "%d problems" % len(got["problems"]), json.dumps(got["notes"])))
sys.exit(0 if got["ok"] else 1)
