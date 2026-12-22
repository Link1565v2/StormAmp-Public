r"""Music videos on the TV (static/tvmv.js), with stand-ins only: no browser, no TV, no Plex.

Runs check_tv_mv.js through node. On 25 November 2026 the 2019 Samsung (RU7100) said "This music video won't
play on the TV" for each video: nearly all the music videos are AV1 with Opus, which it can't decode. Now a
video the TV says it can't play goes to Plex's conversion (HLS, as the web app's mv.js), a file that errors
anyway gets it once, the conversion is stopped when the video goes, and each way is told to the server's log.

What it checks: AV1 on a TV with HLS goes straight to the conversion with the stream key, logged, and is
stopped when put away; a file that fails goes to the conversion once, then the toast, the stop and the log;
an H.264 video plays as it is with nothing to stop; with no HLS said, the file and then the conversion once.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_tv_mv.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_tv_mv.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_tv_mv.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the TV's music video choices didn't come out right")
    sys.exit(1)
print("\nPASS  the TV converts the music videos it can't play")
