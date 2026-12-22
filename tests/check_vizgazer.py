r"""Star Gazer (2026-12-19): the night sky as an overnight timelapse (static/vizgazer.js, WebGL).

Runs check_vizgazer.js through node: the real vizset.js and vizgazer.js in a vm on a stand-in WebGL that keeps what
it's told, on its own clock. Checks:
- The sky: every star on the dome, six or seven draws a frame, nothing made or sent while it runs, at most about 5 MB of
  pictures; the Southern Cross as high as it really gets from Brisbane.
- Calm: no jump in 25 minutes at any size, the view never far from the pole.
- The music: eased even on a hard on-off (photosensitivity); Follow The Music at 0 does nothing.
- The shooting stars: small, short, never two within 4 seconds, none at 0.
- Dusk To Dawn smooth round its end too; Reduce Motion; the choices; a weak device's fewer stars; let go cleanly.
- The wiring: the lists, its settings, viz.js, tvviz.js, tv.html, sw.js, and nothing Chrome 63 can't read.
No browser, no graphics card, no server, no Plex: it can't show how it looks, or how smoothly a real phone or TV draws it.

  python tests\check_vizgazer.py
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

r = subprocess.run([node, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_vizgazer.js")],
                   capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240)
try:
    got = json.loads((r.stdout or "").strip().splitlines()[-1])
except (ValueError, IndexError):
    print("FAIL  check_vizgazer.js said nothing readable: " + ((r.stdout or "") + (r.stderr or ""))[-800:])
    sys.exit(1)
for p in got["problems"]:
    print("FAIL  " + p)
print("Star Gazer: %s; %s" % ("ok" if got["ok"] else "%d problems" % len(got["problems"]), json.dumps(got["notes"])))
sys.exit(0 if got["ok"] else 1)
