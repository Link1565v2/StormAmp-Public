r"""Maze (2026-12-05): the first-person maze visualiser (static/vizmaze.js, 2D, handed its frames by vizscene.js).

Runs check_vizmaze.js through node: the real vizset.js, vizmaze.js, vizscene.js and vizclassic.js in a vm, with
stand-in canvases, on their own clock, fed made-up music. Checks:
- The mazes: closed round the edge, every cell reachable, at every size.
- The walker: never through a wall, always finds the way out, in at most two steps a cell.
- The light on the beat, for photosensitivity: eased in and out, at most 18% brighter, a small change each frame,
  swells at least half a second apart; none with Reduce Motion or Light On The Beat at 0.
- The walk: only between cells that are open to each other, straight or a quarter or half turn; a little quicker when
  louder, never a jump in pace; a new maze once the way out's found, with the next-shape button, and on a new size.
- The picture: every size and the TVs' lite way draw without a gap, at no more than 60,000 pixels (26,000 on a TV),
  its buffers made once for a size (none made per frame).
- Upside-Down Flips turn it over smoothly; never with it off or with Reduce Motion. Floating Objects off: only the way
  out. The five looks, Take Turns never the same twice running; a palette picked, and a theme's under By The Theme.
- The wiring: the lists (A to Z), its settings page and Title Case labels, the menu, viz.js reading the file when it's
  wanted, tv.html, sw.js, the next-shape buttons and the TV remote; no other maker's names in it.
(Its JavaScript for the 2019 TVs' Chrome 63 is looked at by check_vizscene.py, with every script tv.html loads.)
No browser, no server, no Plex: it can't show how it looks, or how smoothly a real phone or TV draws it.

  python tests\check_vizmaze.py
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

r = subprocess.run([node, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_vizmaze.js")],
                   capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240)
try:
    got = json.loads((r.stdout or "").strip().splitlines()[-1])
except (ValueError, IndexError):
    print("FAIL  check_vizmaze.js said nothing readable: " + ((r.stdout or "") + (r.stderr or ""))[-800:])
    sys.exit(1)
for p in got["problems"]:
    print("FAIL  " + p)
print("Maze: %s; %s" % ("ok" if got["ok"] else "%d problems" % len(got["problems"]), json.dumps(got["notes"])))
sys.exit(0 if got["ok"] else 1)
