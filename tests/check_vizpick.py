r"""The visualiser menu (static/vizpick.js, 2026-11-30): sub-menus for each visualiser's scenes or shapes, and the themes.

Stand-ins only: no browser, no network. Runs check_vizpick.js through node.

What the owner asked for on 30 Nov 2026: sub-menus in the visualiser drop-down to pick the custom themes and the
individual scenes, like the Windows Start menu on a PC and a touch-friendly equivalent on a phone (they chose pages
that slide in, with Back). The menu reads the lists the visualisers use, so a new scene, shape or theme shows in it
by itself.

What it checks, with the real vizset.js, viztheme.js and vizpick.js: every visualiser on, in order; each one's scenes or
shapes under it (Take Turns or Any Shape first, the one set ticked); Flow's usual shapes listed in vizset.js are
exactly Flow's own (the real vizflow.js); every theme under Theme once, in its group, greyed when Off; a theme
picked is the one on (over a song's), not while it's Off, and Auto goes back. The cascade and sheet themselves
(mouse, keys, touch) are checked in a browser, not here.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HARNESS = os.path.join(HERE, "check_vizpick.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_vizpick.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_vizpick.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the visualiser menu doesn't match the visualisers' own scenes, shapes or themes")
    sys.exit(1)
print("\nPASS  the visualiser menu lists every scene, shape and theme the visualisers have, and a picked theme holds")
