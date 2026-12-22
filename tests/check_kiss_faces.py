"""The KISS theme's faces (the Starchild, the Demon, the Spaceman, the Catman) and its logo are never distorted.

The user, 2026-11-25: "The KISS faces in the KISS theme should never be distorted." They may move, turn as a whole,
grow or shrink evenly, fade and glow; never stretch, bend, morph or have a part move on its own.

Runs check_kiss_faces.js through node: the real vizset.js, vizshapes.js, vizflow.js and vizmesh.js with a stand-in
WebGL that keeps what's drawn, driven frame by frame on its own clock with made-up music. Flow: the face as sent to
the GPU, in pixels, at phone, desktop and TV sizes and through every motion, is the face at rest moved, turned and
scaled evenly (a similarity fit; distances between key points kept in proportion), and the field the trails are
warped through is a similarity too while a face is up and until its last trail has gone. Waves: each face is one
rigid piece in the model whatever the music, changing shape never blends it with the other shape, and the same frame
at every screen size is only scaled. No Plex, no server, no browser.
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

r = subprocess.run([node, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_kiss_faces.js")],
                   capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=420)   # (420 since 2026-12-10: the new kinds of motion checked too)
try:
    got = json.loads((r.stdout or "").strip().splitlines()[-1])
except (ValueError, IndexError):
    print("FAIL  check_kiss_faces.js said nothing readable: " + ((r.stdout or "") + (r.stderr or ""))[-600:])
    sys.exit(1)
for p in got["problems"]:
    print("FAIL  " + p)
w = got["worst"]
print("KISS faces: %d Flow frames, %d Waves checks; worst: Flow %.1e off (key points %.1e), trails %.1e; Waves rigid %.1e, "
      "change of shape %.1e / %.1e, sizes %.1e%s" % (got["flowFrames"], got["wavesFrames"], w["flowFit"], w["flowKeys"], w["flowTrails"],
                                                     w["wavesRigid"], w["wavesSwap"], w["wavesBlend"], w["wavesSizes"], " - ok" if got["ok"] else ""))
if got["ok"] and (got["flowFrames"] < 1000 or got["wavesFrames"] < 500):
    print("FAIL  too little was measured to say")
    sys.exit(1)
sys.exit(0 if got["ok"] else 1)
