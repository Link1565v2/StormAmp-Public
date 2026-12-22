r"""Selecting several songs at once (static/multisel.js), 2026-12-08.

Stand-ins only: no browser, no network, no Plex, Tidal or YouTube. Runs check_multisel.js through node, which runs
the real static/multisel.js with a stand-in page around it.

What it checks: which songs each action takes (a playlist: library songs, your copy of a Tidal or YouTube Music
song, phone songs to the phone's playlists, never a book; Get From Tidal / YouTube Music: only songs you haven't got,
only with that grant, never offline, never sent to the other service; Download: only library songs not on the
device; Play Next: only what can play here, offline only what's downloaded), and Remove From This Playlist's one
write (the copy at its place, both copies when both are picked, the nearest copy when the playlist moved
meanwhile, no write when none are left). Also that the page loads the file and the offline copy keeps it.
Since the 11 Dec 2026 audit (9, 10) it also runs the selection itself on a stand-in playlist page: ticks stay on
the same songs (and the same copy of a song) when the playlist is read again, a ticked song gone from it loses its
tick, and songs ticked then hidden by Find stay ticked and are done too (since 18 Dec 2026; Only Showing leaves them
out) - the bar and the Remove question say how many are hidden.
Since the 18 Dec 2026 audit it also runs it on a stand-in library browser (search results): a phone or PC song
ticked stays ticked, counted and acted on once across new searches (keyed by its own id, with local.js's own
`repeated` for a list that holds a song twice); a closed album's ticked song counts as hidden; and a YouTube Music
video's row is never ticked or sent as a song (with ytmfind.js's own YtmSel, cut out of the file).
(node tests/check_multisel.js <old copy of multisel.js> runs the checks on another copy, to see them fail.)

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is
set: then it says so and passes.
"""
import os
import re
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(HERE, "..", "static")
HARNESS = os.path.join(HERE, "check_multisel.js")

html = open(os.path.join(STATIC, "index.html"), encoding="utf-8").read()
sw = open(os.path.join(STATIC, "sw.js"), encoding="utf-8").read()
m = re.search(r'<script src="multisel\.js\?v=(\d+)"></script>', html)
v = set(re.findall(r'\?v=(\d+)"', html))
if not m or len(v) != 1:
    print("FAIL  index.html doesn't load multisel.js with the same ?v= as the rest")
    sys.exit(1)
if html.index("multisel.js") < html.index("ytmfind.js") or html.index("multisel.js") < html.index("local.js"):
    print("FAIL  multisel.js must load after local.js and ytmfind.js")
    sys.exit(1)
if '"/multisel.js"' not in sw:
    print("FAIL  sw.js doesn't keep multisel.js for offline")
    sys.exit(1)
print("ok   index.html loads multisel.js, sw.js keeps it")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_multisel.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_multisel.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  selecting several songs doesn't work as it should")
    sys.exit(1)
print("\nPASS  selecting several songs: each action takes the right songs, one write to remove them")
