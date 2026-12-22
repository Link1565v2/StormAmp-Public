r"""Sync on a playlist's edit page (static/plsync.js), 2026-12-18.

Stand-ins only: no browser, no network, no server. Runs check_plsync.js through node, which loads the real
static/plsync.js with a fake api() and dialog().

What it checks: how a playlist syncs is read from each service's status; the directions offered follow the service
page's rules (smart and shared playlists, another service writing into it); changes are held until Save and nothing is
sent before; what has to be asked is asked when chosen and No leaves it; Save sends the service page's own calls with
lists read fresh and a new playlist's id; one service failing is said and the rest still go.
Since the 18 Dec 2026 audit the fake server keeps what's saved and refuses as the real one does (one service writes
into a Plex playlist; a Both Ways link stopped with a sync first is still there when its call answers), and it checks
two services' changes in one Apply: a pair the server would refuse is never offered or held, a held change is looked at
again when the other service's changes, stops are sent before starts, and the playlist never ends synced with neither
unsaid. app.js's own Apply to Plex and Cancel handlers (and isDirty) are cut out of app.js and run too.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_plsync.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_plsync.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_plsync.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the edit page's Sync section doesn't work as it should")
    sys.exit(1)
print("\nPASS  the edit page's Sync section: held until Save, the service page's rules and calls")
