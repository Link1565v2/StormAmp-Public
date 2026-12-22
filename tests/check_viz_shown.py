r"""Visualisers To Show: each visualiser can be turned off in Settings › Visualisers (static/vizset.js).

Stand-ins only: no browser, no network. Runs check_viz_shown.js through node.

What the owner asked for on 26 Nov 2026: every visualiser can be turned off; one turned off is hidden
from the visualiser dropdown and the tap changer. The harness runs the real vizset.js and cuts the
real dropdown and tap code out of viz.js and the TV's OK code out of tvviz.js.

What it checks: a switch for every visualiser in VIZ_STYLES (one added later gets one, on); settings
saved before the switches leave all on; one turned off isn't listed and taps, Next and Previous
Visualiser and the TV's OK pass it over; the one in use turned off (here or on another device) moves
on to the next one on; never are they all off.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_viz_shown.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_viz_shown.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_viz_shown.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  a visualiser turned off still shows, or none is left on")
    sys.exit(1)
print("\nPASS  visualisers turned off are hidden from the dropdown and the taps, and one always stays on")
