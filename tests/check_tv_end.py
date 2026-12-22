r"""A song's end the TV's player doesn't tell of (static/tv.js), with stand-ins only: no browser, no TV,
no network.

Runs check_tv_end.js through node. On 25 November 2026 the Samsung RU7100 sat silent at the end of
"Barely Breathing" (a FLAC in MP4 from Tidal) for a minute: its <audio> still said "playing" (the
10-second reports to the server carried on) and no "ended" came, and tv.js only went on to the next
song on "ended". Now a check once a second goes on from a song stuck at its end, or running on past its
length, or ended without saying so, and tells the server's log how (event=end-missed).

What it checks: the rule on its own (a song playing on, a stall mid-song, a stream with no length are
never cut short; stuck at the end, past the length, ended unsaid are, after their wait); the 25
November case replayed, going on once, a few seconds after the place stopped, with the log line; the
player's own "ended" and the check never both going on; paused, seeking, Repeat One, and the end of
the queue.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_tv_end.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_tv_end.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_tv_end.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the TV's end-of-song check didn't come out right")
    sys.exit(1)
print("\nPASS  the TV goes on from a song whose end its player doesn't tell of")
