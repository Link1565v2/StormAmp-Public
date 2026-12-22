r"""Changes made offline, and the queues kept on a device (static/app.js, static/player.js).

Stand-ins only: no browser, no network. Runs check_later_queues.js through node.

From the 2026-11-27 audit (M5, M6): the Later queue threw away every offline change StormAmp answered with an error,
even a passing one, and its playlist changes didn't say which Plex server they were for; Recent Queues were one list
for everyone on the device, and a Plex server change cleared only the signed-in person's saved queue. The harness
cuts the real code out of both files and checks: passing errors keep the changes (and try again), final ones drop
them, another server's changes aren't made, Recent Queues are per person and per server, the old shared list moves
to one person, and a server change clears everyone's saved queues and nothing else. And (the review of 27 Nov) a
"not yet" that never ends - StormAmp says 502 for a playlist deleted in Plex too - doesn't hold up the next playlist's
changes, is said once rather than every minute, and after five tries and an hour is taken as final.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is set: then it
says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_later_queues.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_later_queues.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_later_queues.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  offline changes or kept queues aren't as they should be")
    sys.exit(1)
print("\nPASS  offline changes are kept through passing errors, and kept queues are each person's and each server's")
