r"""Turning a synced playlist round on the service's page (static/tidalback.js tdWays, tdTurn), 2026-11-25.

Stand-ins only: no browser, no network, no server. Runs check_direction_page.js through node, which cuts the real code
out of static/tidalback.js and drives it with a fake preview and a fake dialog.

What it checks: each row's menu offers the other direction for a playlist synced either way (never for a smart one or
one shared with them, greyed with why); turning round reads the preview first and shows what comes off and goes on,
the hold-back and the merge (ticked); Cancel changes nothing; Change sends the choices made.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_direction_page.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_direction_page.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_direction_page.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  turning a playlist round doesn't work on its page as it should")
    sys.exit(1)
print("\nPASS  turning a playlist round: both directions offered, previewed and asked first")
