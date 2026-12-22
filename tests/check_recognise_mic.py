r"""Identify Song's microphone (static/recognise.js), with stand-ins for the page. Runs check_recognise_mic.js through node.

What it checks (audit 11 Dec 2026, 41): the box closed while Android or the browser is still asking for the
microphone lets the microphone go as soon as the answer comes, and records nothing (it was left recording 12 s with
nothing on screen); with the box open it records as before.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_recognise_mic.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_recognise_mic.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_recognise_mic.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  Identify Song's microphone wasn't let go as it should be")
    sys.exit(1)
print("\nPASS  Identify Song lets the microphone go when the box is closed during the permission question")
