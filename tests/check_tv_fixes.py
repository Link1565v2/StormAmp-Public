r"""The TV page's fixes from the 11 Dec 2026 audit (static/tv.js, static/tvviz.js), with stand-ins only: no browser,
no TV, no network. Runs check_tv_fixes.js through node.

What it checks: a failed song's delayed skip skips only that song (L25); the visualiser opened from the phone
over a music video puts the video away first (L27); Stop closes the visualiser (L28); Back to the list screen
shows the list that was there, as far down and on the song it was (L29); the stream key is tried again a
minute after a failed fetch, on coming back to the app, and once for a song that won't load (L30); a queue
sent from the phone keeps a Recent Queues copy only when it will replace this one (L31).

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_tv_fixes.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_tv_fixes.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_tv_fixes.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the TV page's 11 Dec fixes didn't come out right")
    sys.exit(1)
print("\nPASS  the TV page's 11 Dec fixes hold")
