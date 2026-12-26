r"""Neon Slice (2026-12-26): the neon cube-slicing visualiser (static/vizslice.js, 2D, handed its frames by vizscene.js).

Runs check_vizslice.js through node: the real vizset.js, vizslice.js, vizscene.js and vizclassic.js in a vm, with
stand-in canvases, on their own clock, fed made-up music. Checks:
- In time: the tempo learned from the beats, the cubes cut on the beat, every cube cut, each blade at its cube as it's
  cut; beats missed now and then don't throw it; no music, no cubes.
- The lights on the beat, for photosensitivity: eased in and out, at most VIZ_SLICE_PULSE brighter, a small change each
  frame, swells at least VIZ_SLICE_BEAT_GAP apart; none with Reduce Motion (no sparks either) or Follow The Music at 0.
- The stages: a picked one shows, a change goes through the dark, Take Turns moves on with the button and in time;
  lite draws less; odd screen sizes draw no broken numbers; no canvas made frame by frame.
- The wiring: the lists (A to Z), its settings page and Title Case labels, viz.js reading it when wanted, tv.html,
  viz.html, sw.js, the menu's stages, the next-shape buttons and the TV remote; no game's names in it.
No browser, no server, no Plex: it can't show how it looks, or how smoothly a real phone or TV draws it.

  python tests\check_vizslice.py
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

r = subprocess.run([node, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_vizslice.js")],
                   capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240)
try:
    got = json.loads((r.stdout or "").strip().splitlines()[-1])
except (ValueError, IndexError):
    print("FAIL  check_vizslice.js said nothing readable: " + ((r.stdout or "") + (r.stderr or ""))[-800:])
    sys.exit(1)
for p in got["problems"]:
    print("FAIL  " + p)
print("Neon Slice: %s; %s" % ("ok" if got["ok"] else "%d problems" % len(got["problems"]), json.dumps(got["notes"])))
sys.exit(0 if got["ok"] else 1)
