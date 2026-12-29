#!/usr/bin/env python3
"""Gives StormAmp's TV app (StrmAmpTV1.StormAmp) a mark in CleanFrame, in the style of its
others: stormamp.svg (StormAmp's speaker, white: the circle with the S and its bolt cut out,
drawn by StormAmp's tools/make_icons.py) with its measurements, as scripts/build-icon-metrics.mjs
takes them. Where an older StormAmp mark is there already (the plain S, before 29 Dec 2026), it
replaces it, its measurements and its source note.

On the machine CleanFrame is built on, with this folder copied there:
    python3 add-stormamp-icon.py ~/Projects/CleanFrame

Each change is checked against the text it expects first; if CleanFrame has changed, it
stops before writing anything. Running it again does nothing. Then check, package, sign
and install CleanFrame as usual (and the RU7100 build, dist/ru7100).
"""
import json
import os
import re
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
root = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/Projects/CleanFrame")
app = os.path.join(root, "app")
METRICS = {"n": 240, "x": 0, "y": 0, "w": 240, "h": 240, "fill": 0.4914153038619086}
ID = "StrmAmpTV1.StormAmp"


def read(rel):
    with open(os.path.join(root, rel), encoding="utf-8", newline="") as f:
        return f.read()


edits = {}      # rel path -> new text

dev = read("app/device.js")
if ID not in dev:
    a = "'GHI3a0zMSx.XboxGamePass': 'xbox'};"
    assert dev.count(a) == 1, "app/device.js: EXTRA_BRANDS isn't as expected"
    edits["app/device.js"] = dev.replace(a, "'GHI3a0zMSx.XboxGamePass': 'xbox', '" + ID + "': 'stormamp'};")

main = read("app/main.js")
if "'stormamp'" not in main:
    a = "['hbomax', 'spotify', 'tubi', 'plex', 'ninenow', 'xbox', 'livetv', 'hdmi'].indexOf(brand)"
    assert main.count(a) == 1, "app/main.js: the list of marks kept isn't as expected"
    edits["app/main.js"] = main.replace(a, "['hbomax', 'spotify', 'tubi', 'plex', 'ninenow', 'xbox', 'livetv', 'hdmi', 'stormamp'].indexOf(brand)")

met = read("app/assets/icons/metrics.js")
mine = '"stormamp":' + json.dumps(METRICS, separators=(",", ":"))
if '"stormamp"' not in met:
    assert met.rstrip().endswith("}};") or met.rstrip().endswith("};"), "app/assets/icons/metrics.js isn't as expected"
    i = met.rstrip().rfind("}")          # the end of FrameIconMetrics
    edits["app/assets/icons/metrics.js"] = met[:i] + "," + mine + met[i:]
elif mine not in met:                    # the old mark's measurements
    old = re.findall(r'"stormamp":\{[^{}]*\}', met)
    assert len(old) == 1, "app/assets/icons/metrics.js: StormAmp's measurements aren't as expected"
    edits["app/assets/icons/metrics.js"] = met.replace(old[0], mine)

src = read("app/assets/icons/ADDITIONAL-SOURCES.json")
NOTE = {"icon": "stormamp", "source": "StormAmp's own logo (tools\\logo-amp.svg, drawn by tools\\make_icons.py)",
        "licence": "StormAmp (the owner's own app)",
        "note": "The logo's speaker as one white shape, the S and its bolt cut out of the circle (the bolt's gap kept), for StormAmp's TV app " + ID + "."}
lst = json.loads(src)
if NOTE not in lst:
    lst = [e for e in lst if e.get("icon") != "stormamp"] + [NOTE]      # (the old mark's note goes)
    edits["app/assets/icons/ADDITIONAL-SOURCES.json"] = json.dumps(lst, indent=2, ensure_ascii=False) + "\n"

chk = read("scripts/check.py")
if "'stormamp'" not in chk:
    a = "'plex', 'ninenow', 'xbox']:"
    assert chk.count(a) == 1, "scripts/check.py: the icon list isn't as expected"
    edits["scripts/check.py"] = chk.replace(a, "'plex', 'ninenow', 'xbox', 'stormamp']:")

svg = os.path.join(app, "assets/icons/stormamp.svg")
with open(os.path.join(HERE, "stormamp.svg"), "rb") as f:
    want = f.read()
new_svg = not os.path.exists(svg) or open(svg, "rb").read() != want      # (missing, or the old mark)

# (everything checked: now write)
if new_svg:
    shutil.copyfile(os.path.join(HERE, "stormamp.svg"), svg)
for rel, text in edits.items():
    with open(os.path.join(root, rel), "w", encoding="utf-8", newline="") as f:
        f.write(text)
done = (["app/assets/icons/stormamp.svg"] if new_svg else []) + list(edits)
print("Changed: " + ", ".join(done) if done else "Already done: nothing changed.")
