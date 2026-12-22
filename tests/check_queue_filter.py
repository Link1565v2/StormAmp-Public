r"""Up Next's filter (static/player.js qFilteredHtml, static/remote.js upNext), 2026-11-25.

Stand-ins only: no browser, no network, no Plex. Runs check_queue_filter.js through node, which cuts the real
code out of static/player.js and drives it with a fake queue.

What it checks: matching ignores case and accents and needs every word; a song in the queue twice shows twice,
and a tap (or its ⤒ / ✕) acts on the copy tapped; the song playing stays drawn in its place; songs already
played are searched too; the count; a 20,000-song queue stays quick with at most 300 matches drawn; the queue,
its shuffle order and index never change; clearing puts the scroll back; another player's Up Next uses it too.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_queue_filter.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_queue_filter.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_queue_filter.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  Up Next's filter doesn't work as it should")
    sys.exit(1)
print("\nPASS  Up Next's filter: finds songs, plays the copy tapped, never changes the queue")
