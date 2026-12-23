"""Flow can keep to lines and motion, with no real-world objects (2026-12-20): Real-World Objects,
Patterns And Solids, Theme Shapes In Flow.

The user: "flow has too many real world objects. It's supposed to be abstract - motion based". Before this, an object (a
kite, a piano, a planet, a fern) was on screen 60% of the time with no theme on. Then: "don't remove any old ones
without approval": so every old shape still comes up unless told otherwise, and "add option to make the real world object less
frequent. This however would not apply to theme specific shapes".

Runs check_flow_abstract.js through node: the real vizset.js, vizshapes.js and vizflow.js with a stand-in WebGL, driven
for simulated minutes on made-up music. Nothing is drawn, no Plex, no server. STORMAMP_STATIC=<folder> runs it on other
copies of the files.
"""
import json
import os
import shutil
import subprocess
import sys

node = shutil.which("node")
if not node:
    print("FAIL  node isn't on this machine")
    sys.exit(1)
# (600 s: some 5 minutes on this PC since Flow's 513 shapes, 2026-12-23; a plain FAIL line when it runs out, not a traceback)
try:
    r = subprocess.run([node, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_flow_abstract.js")],
                       capture_output=True, text=True, encoding="utf-8", timeout=600)
except subprocess.TimeoutExpired:
    print("FAIL  check_flow_abstract.js hadn't finished after 600 s (stopped)")
    sys.exit(1)
try:
    out = json.loads(r.stdout.strip().splitlines()[-1])
except (ValueError, IndexError):
    print("FAIL  check_flow_abstract.js gave no result")
    print(r.stdout[-2000:], r.stderr[-2000:])
    sys.exit(1)
for p in out["problems"]:
    print("FAIL ", p)
print(json.dumps(out["notes"]))
print("PASS  Flow keeps to lines and motion" if out["ok"] else "FAILED")
sys.exit(0 if out["ok"] else 1)
