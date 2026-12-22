r"""The web app's fixes from the 11 Dec 2026 audit (items 38 and 25): runs check_web_1211.js through node.

Stand-ins only: no browser, no network. The real code is cut out of static/app.js, foryou.js, native.js and
activity.js and run against fakes: a song waiting for its download read into the open playlist, the year video
paused when its box closes or another opens over it, "told when your video is ready" not given up while a box is
open, Android Back ending a selection first, a failed Dashboard/Guide stylesheet asked for again, Title Case menus.

With no node on the machine it fails, unless STORMAMP_ALLOW_NO_NODE=1 is set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_web_1211.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_web_1211.js can't run")
    sys.exit(1)
r = subprocess.run([node, os.path.join(HERE, "check_web_1211.js")], capture_output=True, text=True, encoding="utf-8",
                   errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the 11 Dec web fixes don't hold")
    sys.exit(1)
print("\nPASS  the 11 Dec web fixes hold")
