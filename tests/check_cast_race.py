r"""Chromecast (static/cast.js), with a pretend Chromecast only. Runs check_cast_race.js through node.

What it checks (audit 11 Dec 2026, L32): a new queue given while the next songs were still being added to the
old one is still topped up near its end; a new queue the Chromecast refuses leaves the old one (still playing
there) as it was, topped up as before.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_cast_race.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_cast_race.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_cast_race.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the Chromecast's queue top-up didn't come out right")
    sys.exit(1)
print("\nPASS  the Chromecast's queue is topped up after a new one, or a refused one")
