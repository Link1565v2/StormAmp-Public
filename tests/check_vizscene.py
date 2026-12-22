r"""The basic visualisers (2026-11-26): Thunderstorm, Starfield, Oscilloscope and Lava Lamp (static/vizscene.js, 2D,
handed their frames by vizclassic.js) and Pipes (static/vizpipes.js, WebGL).

Runs check_vizscene.js through node: the real vizset.js, vizscene.js, vizclassic.js and vizpipes.js in a vm, with
stand-in canvases and a stand-in WebGL, on their own clock, fed made-up music. Checks:
- Thunderstorm has no landscape (the user's: a dark starry night).
- Thunderstorm's lightning for photosensitivity: never two strikes within 1.5 s (so never more than one a second;
  the guideline allows three), each flash eased in from nothing and out over about a second, at most a quarter of the
  way to white, a small change each frame; none at all with Reduce Motion on or Flash Brightness at 0.
- The rain gets heavier as the music gets louder.
- Every one draws at phone, desktop, square and TV sizes, the TVs' lite way too, every Oscilloscope shape.
- Pipes: never into a taken cell, out of the grid or back on itself; a pipe heading for the next screen gets there; grows faster when louder; once a screen is
  full one pipe heads up, down, left or right into the next and the camera pans after it (never turning; jumping with
  Reduce Motion), never straight back, at most 2 screens across and 1 up or down; the oldest pieces go as new ones
  grow (never a fade and fresh start), never more than a screen and a half kept, no two pieces in
  one cell, every draw inside its ring buffer; never writes past its buffer; the camera never turns; its fragment
  shader is highp where it can be and has no sin() hash or big numbers (16-bit phones, 1ddb347).
- The wiring: the lists, each one's settings page, Title Case labels, index.html, tv.html and sw.js, viz.js and
  tvviz.js giving Pipes its own canvas (full screen, tap, long press), nothing the TVs' Chrome 63 can't run.
No browser, no server, no Plex: it can't show how they look, or how smoothly a real phone or TV draws them.

  python tests\check_vizscene.py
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

# (audit 18 Dec: it gave the node half 240 s and let the timeout fly as a traceback. The whole of check_vizscene.js now
# takes some 25 minutes on this PC (Thunderstorm's pictures, Vaporwave, Psalms and Pipes at every size), so it could only
# ever fail. 40 minutes, STORMAMP_VIZSCENE_LIMIT (seconds) for a slower machine, and a plain FAIL line when it runs out.
# run_all.py stops any check it hasn't a longer limit for at 300 s: this one needs its own there, above this one's)
LIMIT = int(os.environ.get("STORMAMP_VIZSCENE_LIMIT") or 2400)
try:
    r = subprocess.run([node, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_vizscene.js")],
                       capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=LIMIT)
except subprocess.TimeoutExpired:
    print("FAIL  check_vizscene.js hadn't finished after %d s (stopped; set STORMAMP_VIZSCENE_LIMIT for longer)" % LIMIT)
    sys.exit(1)
try:
    got = json.loads((r.stdout or "").strip().splitlines()[-1])
except (ValueError, IndexError):
    print("FAIL  check_vizscene.js said nothing readable: " + ((r.stdout or "") + (r.stderr or ""))[-800:])
    sys.exit(1)
for p in got["problems"]:
    print("FAIL  " + p)
print("Basic visualisers: %s; %s" % ("ok" if got["ok"] else "%d problems" % len(got["problems"]), json.dumps(got["notes"])))
sys.exit(0 if got["ok"] else 1)
