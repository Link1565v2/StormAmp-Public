"""Each song theme comes on for its own music, not for a word that merely contains or shares its keyword.

Runs check_theme_words.js through node: the real static/viztheme.js, asked about made-up track data
(Vegetables isn't Dragon Ball, Luigi Boccherini isn't Mario; Run Rudolph Run is Christmas). No Plex, no server.
"""
import json
import os
import shutil
import subprocess
import sys

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1)")
    sys.exit(1)

r = subprocess.run([node, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_theme_words.js")],
                   capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)
try:
    got = json.loads((r.stdout or "").strip().splitlines()[-1])
except (ValueError, IndexError):
    print("FAIL  check_theme_words.js said nothing readable: " + ((r.stdout or "") + (r.stderr or ""))[-600:])
    sys.exit(1)
for p in got["problems"]:
    print("FAIL  " + p)
if got["ok"]:
    print("Theme words: %d tracks match their theme, %d others don't - ok" % (got["yes"], got["no"]))
sys.exit(0 if got["ok"] else 1)
