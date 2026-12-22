r"""Settings > Genres' page (static/genres.js): runs check_genres_ui.js through node (audit 2026-12-11, 31).

Stand-ins only: no browser, no network. Put Back for the last Remove: shown only when there is one, asked first,
one POST, a toast of what went back; and after a Remove, how many artists kept the genre.

With no node on the machine it fails, unless STORMAMP_ALLOW_NO_NODE=1 is set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_genres_ui.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_genres_ui.js can't run")
    sys.exit(1)
r = subprocess.run([node, os.path.join(HERE, "check_genres_ui.js")], capture_output=True, text=True, encoding="utf-8",
                   errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  Settings > Genres' Put Back doesn't work as it should")
    sys.exit(1)
print("\nPASS  Settings > Genres' Put Back")
