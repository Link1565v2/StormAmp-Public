r"""Performance fixes: the app's files at launch, the filter boxes, the phone's diagnostics timer (static/sw.js, app.js, viz.js).

Stand-ins only: no browser, no network. Runs check_perf_batch.js through node.

From the 2026-11-27 audit (M18, M20, M21): the service worker asked for each of the app's ~35 files again on every
launch; the playlist view's and editor's filter boxes rebuilt every row on each key (and typing the name did too);
and a 25 ms diagnostics timer ran forever on every phone. The harness cuts the real code out of the three files and
checks each against stand-ins, and the service worker against the code before (its rollback copy, when it's there).

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is set: then it
says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_perf_batch.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_perf_batch.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_perf_batch.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the performance fixes aren't as they should be")
    sys.exit(1)
print("\nPASS  versioned files come from the kept copy, long lists wait for a pause in typing, and the timer runs only while it's needed")
