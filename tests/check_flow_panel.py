"""Flow's Control Panel and its held parts, the crosshairs as Command & Conquer's only, and the too-full guard (2026-12-11).

The user: "I would like to be able to select the sub shapes etc in flow. Like the G-Force control panel", and, with
screenshots of the screen washed near white, "This is one of those ugly full screen effects I was talking about".

Runs check_flow_panel.js through node: the real vizset.js, vizshapes.js and vizflow.js with a stand-in WebGL, driven
frame by frame on its own clock with made-up music. Each part held stays held; let go it changes again; None is none;
the crosshairs never without Command & Conquer; read full, the trails fade faster and the shapes dim; the panel's rows
are Flow's settings. No Plex, no server, no browser.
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

r = subprocess.run([node, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_flow_panel.js")],
                   capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=420)
try:
    out = json.loads(r.stdout.strip().splitlines()[-1])
except Exception:
    print("FAIL  check_flow_panel.js gave no result")
    print(r.stdout[-3000:], r.stderr[-3000:])
    sys.exit(1)
for p in out["problems"]:
    print("FAIL ", p)
print(json.dumps(out.get("notes", {})))
print("ok" if out["ok"] else "FAILED")
sys.exit(0 if out["ok"] else 1)
