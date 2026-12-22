r"""The iPhone's storage giving out mid-song (static/offline.js and static/player.js), with stand-ins only: no browser, no network.

Runs check_storage_lost.js through node. That harness cuts the real <storage-lost> block out of
static/offline.js and the <copy-lost> block out of static/player.js and replays the iPhone's log of
24 Nov 2026, when "Sometimes" went silent with its clock running after Safari's storage gave out
("An internal error was encountered in the Indexed Database server", then "The database connection
is closing" until the page was reloaded).

What it checks: the storage is opened again after it gives out and player.js is told once; the copy
playing then is streamed from where it was (read afresh when offline), a paused one only once it's
played, and a readied next one once it's reached; streams, music videos and other devices are left
alone. Also that the log says what started each song (loadCurrent's callers), in Safari's and
Chrome's forms.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_storage_lost.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_storage_lost.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_storage_lost.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the storage giving out on 24 Nov 2026 didn't replay right")
    sys.exit(1)
print("\nPASS  the storage giving out on 24 Nov 2026 replays as it should")
