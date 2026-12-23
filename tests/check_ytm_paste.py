r"""The YouTube Music sign-in pasted from a browser (static/tidal.js tdCookieFrom), 2026-12-23.

Made-up cookies only: no browser, no network, no server. Runs check_ytm_paste.js through node, which cuts
tdCookieFrom out of the real static/tidal.js and gives it what Chrome, Edge and Firefox copy.

What it checks: Copy as cURL (bash and cmd, odd characters too), Copy request headers, Copy as fetch (Node.js), the Headers panel
selected by hand, the cookie line and Cookie-Editor's Header String all give the same cookies, and nothing else that
was pasted; a paste with no cookie, or one that isn't signed in, says what to do and never repeats what was pasted.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_ytm_paste.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_ytm_paste.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_ytm_paste.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  a pasted YouTube Music sign-in isn't read as it should be")
    sys.exit(1)
print("\nPASS  a pasted YouTube Music sign-in: every browser's copy read, nothing else kept")
