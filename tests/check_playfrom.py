r"""Play From... (static/playfrom.js, 2026-11-20), with stand-ins only: no browser, no network, no Plex.

Runs check_playfrom.js through node: which playlists a song's menu offers (Plex ones the server says
have it, the phone's own that have it, mixed phone and library playlists, a song in none), and that
picking one queues that playlist from the song's first place with the songs after it in order (or,
Shuffle the Rest, the song first and the others once each), using the app's own pvPlayFrom and
playQueue. The server's side (/api/playlists/having with listen) is in check_shares.py.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_playfrom.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_playfrom.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_playfrom.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  Play From didn't come out right")
    sys.exit(1)
print("\nPASS  Play From offers the right playlists and plays from the song")
