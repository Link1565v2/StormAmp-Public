r"""The visualisers' performance fixes (2026-11-27 audit, L29): static/viz.js, vizflow.js, vizmesh.js, vizpipes.js,
vizvapor.js, vizpsalm.js.

Stand-ins only: no browser, no GPU. Runs check_viz_perf.js through node: Flow, Waves and Pipes made only while they
show and let go otherwise, WebGL lost and given back, free() deleting all each made on the GPU, Waves' frame arrays made
once (the same numbers), Vaporwave's mountains drawn once a size and two window pictures a building (the same pixels as
the files before, where their rollback copies are kept), and Psalms not making its pictures every frame while the size
keeps changing. And viz.js whole (the review of those, the same day): none of the six files read after launch asked
for at launch, one that fails leaving Bars in its place and tried again when Now Playing next opens, the wait for them
ending, and the WebGL visualiser that showed last kept (one at most). STORMAMP_STATIC=<folder> runs it on other copies
of the files (the ones before the fixes fail it).

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is set: then it
says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_viz_perf.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_viz_perf.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_viz_perf.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=600)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the visualisers' performance fixes aren't as they should be")
    sys.exit(1)
print("\nPASS  only the WebGL visualiser showing is kept, lost WebGL comes back, and Waves, Vaporwave and Psalms do less each frame")
