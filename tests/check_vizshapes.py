"""The visualisers' shape names (vizset.js VIZ_NAMES) against the shapes themselves.

Waves' usual shapes are named twice: in `meshes` (Settings > Visualisers > Waves > Shape, in
VizMesh's USUAL order) and in `waveShapes` (every Waves shape, in vizmesh.js's SHAPES order, said
when the back or next button changes it). Flow's are in `shapes`, in vizflow.js's SHAPES order.
A shape added without its name lands in the wrong slot and Settings holds the wrong one, so:
every usual Waves shape is named in both lists, and the shapes added at the end of each file are
named at the end of the matching list (no counting of the lists by hand).

Then (audit 2026-11-20) check_vizshapes.js, through node, loads the real vizset.js, vizshapes.js, vizflow.js and
vizmesh.js with a stand-in canvas and WebGL, and has every shape VIZ_NAMES names draw itself: each has to give
geometry (numbers, not all in one spot), and each list has to name exactly as many shapes as its file has. With no
node on the machine that part fails, unless STORMAMP_ALLOW_NO_NODE=1 is set (then it's skipped, said so).
"""
import json
import os
import re
import shutil
import subprocess
import sys

STATIC = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static")
bad = []


def read(name):
    return open(os.path.join(STATIC, name), encoding="utf-8").read()


def names(src, key):
    m = re.search(r"\b%s: \[" % key, src)
    if not m:
        return None
    i, depth = m.end() - 1, 0
    while i < len(src):
        if src[i] == "[":
            depth += 1
        elif src[i] == "]":
            depth -= 1
            if depth == 0:
                break
        i += 1
    return re.findall(r'"((?:[^"\\]|\\.)*)"', src[m.end():i])


vset, vmesh, vflow = read("vizset.js"), read("vizmesh.js"), read("vizflow.js")
meshes, wave, flow = names(vset, "meshes"), names(vset, "waveShapes"), names(vset, "shapes")
for key, got in (("meshes", meshes), ("waveShapes", wave), ("shapes", flow)):
    if not got:
        bad.append("vizset.js: VIZ_NAMES.%s not found" % key)
if bad:
    print("\n".join(bad))
    sys.exit(1)

# every usual Waves shape is named in the whole list too
for n in meshes:
    if n not in wave:
        bad.append("VIZ_NAMES.meshes has %r, which VIZ_NAMES.waveShapes doesn't" % n)
# no name twice over among Waves' usual shapes: Settings would show the same one twice. (Flow's
# whole list does have a few, a theme's shape named as a usual one is: those are different shapes.)
twice = {n for n in meshes if meshes.count(n) > 1}
if twice:
    bad.append("VIZ_NAMES.meshes names twice over: %s" % ", ".join(sorted(twice)))
# space (2026-11-16): the four are usual shapes of both visualisers, so they are named in all three
# lists, and in Waves at the end of both (they were added at the end of vizmesh.js's SHAPES); the twelve after
# WhiteCap (2026-12-10) come after them in meshes, and at the very end of SHAPES (192 on)
SPACE = ["Saturn", "Jupiter", "Black Hole", "Galaxy"]
if meshes[11:15] != SPACE:
    bad.append("VIZ_NAMES.meshes has moved the space shapes from 11-14: %s" % meshes[11:15])
# (and the 41 more of 2026-12-12, after them at 226 on: WhiteCap's 90 usual shapes in all; and 20 more after watching
# it, 2026-12-21, at 267 on: every one of the usual ones since 192 is at the very end of SHAPES, in meshes' order)
if meshes[15:] != wave[192:]:
    bad.append("VIZ_NAMES.meshes' last ones aren't waveShapes 192 on: %s" % meshes[15:])
if wave[156:160] != SPACE:
    bad.append("VIZ_NAMES.waveShapes has moved the space shapes from their IDs: %s" % wave[156:160])
if flow[162:166] != SPACE:
    bad.append("VIZ_NAMES.shapes has moved the space shapes from their saved IDs: %s" % flow[162:166])
if "SATURN, JUPITER, BLACK_HOLE, GALAXY," not in vmesh:
    bad.append("vizmesh.js: the space shapes aren't pushed at the end of the usual ones")
if "flowSaturn, flowJupiter, flowBlackHole, flowGalaxy," not in vflow:
    bad.append("vizflow.js: the space shapes aren't grouped in SHAPES")
if "const SPACE = [flowSaturn, flowJupiter, flowBlackHole, flowGalaxy]" not in vflow:
    bad.append("vizflow.js: the space shapes aren't kept out of SOLO (they are usual shapes: they can share the screen)")

# ---------------------------------------------------------------- the shapes themselves, through node
node = shutil.which("node")
if node:
    r = subprocess.run([node, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_vizshapes.js")],
                       capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
    try:
        got = json.loads((r.stdout or "").strip().splitlines()[-1])
    except (ValueError, IndexError):
        got = {"ok": False, "problems": ["check_vizshapes.js said nothing readable: " + ((r.stdout or "") + (r.stderr or ""))[-600:]]}
    bad += got["problems"]
    if got.get("ok"):
        print("drawn: %d Waves shapes and %d Flow shapes, each with geometry" % (got["waves"], got["flow"]))
elif os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
    print("SKIP  no node on this machine: the shapes weren't drawn (STORMAMP_ALLOW_NO_NODE=1)")
else:
    bad.append("no node on this machine: the shapes can't be drawn (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1)")

for b in bad:
    print(b)
print("%d Waves shapes named, %d of them usual; %d Flow shapes named%s" % (len(wave), len(meshes), len(flow), "" if bad else " - ok"))
sys.exit(1 if bad else 0)
