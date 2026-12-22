r"""Music videos and the app put away (static/mv.js, static/native.js's part, static/tvmv.js), with stand-ins
only: no browser, no network.

Runs check_mv_away.js through node. That harness runs the whole of mv.js with a fake page around it, and
puts the app away and back as each platform does: Android's WebView pausing the video just after the page
is hidden (as the emulator showed, 2026-11-23), Safari pausing it just before, the Android app saying
nothing while it's in the background, the network not back yet, Plex's conversion (HLS) gone, and
picture-in-picture. Also the TV's put-away block, cut out of tvmv.js.

  python tests\check_mvaway.py
  node tests\check_mv_away.js rollback\mv.js.before-mv-background-2026-11-23     (the old one: fails)

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_mv_away.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_mv_away.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_mv_away.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

# The Android app answers the page's requests from the home address (HomeRoute.kt). The WebView skips to a Range's
# start in the stream it's handed, which already starts there: without AlreadyThere a far jump in a video hangs
# (reproduced on the emulator, 2026-11-23; there's no JVM test setup here, so this checks it's still wired in).
kt = open(os.path.join(HERE, "..", "android", "app", "src", "main", "java", "io", "github", "stormamp", "HomeRoute.kt"), encoding="utf-8").read()
if "if (code == 206) rangeStart(headers)" not in kt or "if (from > 0) AlreadyThere(stream, from)" not in kt:
    print("FAIL  HomeRoute.kt no longer keeps the WebView from skipping a Range twice")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  a music video doesn't survive the app being put away")
    sys.exit(1)
print("\nPASS  music videos carry on through the app being put away and back")
