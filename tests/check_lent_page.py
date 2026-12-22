r"""Play Phone Songs On Other Devices, the web page's part (static/remote.js, player.js, tv.js), with stand-ins only:
no browser, no phone, no network.

Runs check_lent_page.js through node (audit 2026-12-11: nothing ran it, so run_all.py never did). What it checks is
in that file's first lines: with the setting Off, or in an app without it, what's sent to another player is exactly
what it was before; with it On, a lent song's addresses, and the TV page's part.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is set: then it says
so and passes.
"""
import os
import shutil
import subprocess
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")    # (its output has symbols a console's code page lacks)
HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_lent_page.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_lent_page.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_lent_page.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the web page's part of lending phone songs didn't come out right")
    sys.exit(1)
print("\nPASS  the web page's part of lending phone songs")
