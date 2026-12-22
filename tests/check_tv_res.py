r"""How finely the visualisers are drawn, and how often (static/vizqual.js, 19 Dec 2026; the TVs' sharpness ladder in
tvviz.js before that), with made-up devices only: no browser, no TV. Runs check_tv_res.js through node.

What it checks: strong PCs and phones get up to their screens' own pixels and no further (an iPhone 1920, for Safari's
memory); the TV box and a 2019 Samsung an even 30, sharper where there's room; no hunting up and down, and the next time
it opens where it settled; a size down that helps nothing is taken back; a warm phone comes down a little and isn't held
to it for days; Battery Saver, Balanced and Sharpest; each visualiser its own.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_tv_res.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_tv_res.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_tv_res.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the visualisers' quality didn't come out right")
    sys.exit(1)
print("\nPASS  the visualisers' quality holds")
