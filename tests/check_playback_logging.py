r"""Playback Logging on iPhones, touchscreen browsers and the Windows app (static/player.js), with
stand-ins only: no browser, no network.

Runs check_playback_logging.js through node. It checks which devices have the switch; that it's off
on a new device and then nothing is kept or sent; that turning it off drops what was waiting; and
that no line carries a device song's name, an address or a file path.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_playback_logging.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_playback_logging.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_playback_logging.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  Playback Logging didn't behave")
    sys.exit(1)
print("\nPASS  Playback Logging is off unless turned on, and keeps personal details out")
