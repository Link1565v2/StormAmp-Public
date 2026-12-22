r"""Web app fixes from the 18 Dec 2026 audit (static/app.js, dashboard.js, rip.js, activity.js).

Stand-ins only: no browser, no network, no server. Runs check_webui_fixes.js through node, which cuts the real
functions out of the files and runs them.

What it checks: the ★ Favourite while controlling another player leaves this device's own Repeat alone (and still
sends the queue with Repeat All); "Loading playlist…" clears itself when the playlist has loaded, though a toast's
text now ends with its ✕ button's, while a failure's message stays up; a cover that doesn't load becomes the
dashboard's plain tile or Rip CD's "No cover" by an "error" listener, and no page or page script writes an inline
event handler (on…=) - the server's Content-Security-Policy (app.py SECURITY_HEADERS, read here: script-src without
'unsafe-inline', sent with every page) never runs one.
(node tests/check_webui_fixes.js <an older copy of static/> runs the checks on that copy, to see them fail.)

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import re
import shutil
import subprocess
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")   # (the lines below hold a star and a cross: any console)
HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_webui_fixes.js")

# (why inline handlers can't be relied on: the policy every page is sent with. If it ever allows them, say so here)
app = open(os.path.join(HERE, "..", "app.py"), encoding="utf-8").read()
m = re.search(r'"Content-Security-Policy":\s*"([^"]*)"', app[app.index("SECURITY_HEADERS = {"):])
src = re.search(r"script-src ([^;]*)", m.group(1) if m else "")
if not src or "'unsafe-inline'" in src.group(1) or "'self'" not in src.group(1):
    print("FAIL  app.py's Content-Security-Policy isn't script-src 'self' without 'unsafe-inline' any more: this check's reason has changed")
    sys.exit(1)
print("ok   the pages' Content-Security-Policy runs no inline script (script-src %s)" % src.group(1).strip())

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_webui_fixes.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_webui_fixes.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  one of the web app's audit fixes doesn't hold")
    sys.exit(1)
print("\nPASS  the web app's 18 Dec audit fixes: Favourite's Repeat, the loading toast, covers that don't load")
