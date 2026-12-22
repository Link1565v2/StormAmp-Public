"""Bullet For My Valentine's and Three Days Grace's Waves shapes are solid 3D, never flat and never reliefs.

The user: Waves shapes are solid 3D renders (a slab or a built model), never flat reliefs; and 2026-11-25, "Logos to
be 3d as previous" (a copy of vizmesh.js had made the logos flat line drawings, and the gun and hearts were reliefs).

Runs check_band_solids.js through node: the real vizset.js, vizshapes.js and vizmesh.js with a stand-in WebGL. Every
Waves shape of the two themes, at 24 moments with made-up music: its points reach at least 0.05 deep, and it isn't a
height field over the grid (a relief). The logos (BFMV, the One-X wordmark, 2018, 2024) are logoSolid's solids of their
simplified outlines, as before. No Plex, no server, no browser.

    python tests\\check_band_solids.py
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

r = subprocess.run([node, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_band_solids.js")],
                   capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=200)
try:
    got = json.loads((r.stdout or "").strip().splitlines()[-1])
except (ValueError, IndexError):
    print("FAIL  check_band_solids.js said nothing readable: " + ((r.stdout or "") + (r.stderr or ""))[-600:])
    sys.exit(1)
for p in got["problems"]:
    print("FAIL  " + p)
if got["ok"] and got["checked"] < 200:
    print("FAIL  too little was measured to say (%d)" % got["checked"])
    sys.exit(1)
print("BFMV and Three Days Grace Waves shapes: %d checks%s" % (got["checked"], " - ok" if got["ok"] else ""))
sys.exit(0 if got["ok"] else 1)
