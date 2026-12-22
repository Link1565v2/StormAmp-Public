r"""Songs kept ahead on an iPhone (static/offline.js <ahead-cap>), with stand-ins only: no browser, no network.

Runs check_ahead_cap.js through node. On 3 Dec 2026 the iPhone app kept reloading itself: "Sultans of Swing"
(228 MB of Apple Lossless) was being kept ahead, Safari's storage gave out writing it, and it was tried again
every 30-60 s until Safari closed the page. Now on an iPhone or iPad a song's sound is written in 8 MB pieces as
it downloads (so neither the page nor the storage holds it whole), a song over 400 MB isn't kept ahead (it streams
when it's reached), and one whose storing broke the storage isn't tried again on that page. Also checked: pieces
play back byte for byte, older copies (kept whole, or as a Blob) still play, a cut-off download leaves nothing
behind. Android and desktop browsers are unchanged.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_ahead_cap.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_ahead_cap.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_ahead_cap.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  songs kept ahead on an iPhone aren't held to their size limit")
    sys.exit(1)
print("\nPASS  songs kept ahead on an iPhone are held to their size limit")
