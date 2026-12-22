"""The visualisers' settings (static/vizset.js VIZ_DEFAULTS, as VizCfg keeps them) are ones the server takes
(auth.py Prefs._viz_ok, MAX_VIZ), 2026-12-02: Thunderstorm's framing by picture (storm.frame, lists two levels in)
had every save turned down since it came. Also the lists ticked and saved in the visualiser menu (pool, saved), full.
Prints "ok ..." / "FAIL ..." lines, then "all passed" or "N failed"."""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
from auth import Prefs  # noqa: E402

bad = 0


def ok(cond, what):
    global bad
    print(("ok    " if cond else "FAIL  ") + what)
    if not cond:
        bad += 1


JS = r"""
const fs = require("fs"), vm = require("vm"), path = require("path");
const z = { console, JSON, Math, localStorage: { getItem: () => null, setItem() {} } };
vm.createContext(z);
vm.runInContext(fs.readFileSync(path.join(process.argv[1], "static", "vizset.js"), "utf8") + ";globalThis.out = { d: VIZ_DEFAULTS, pooled: VIZ_POOLED, max: VIZ_SAVED_MAX };", z);
process.stdout.write(JSON.stringify(z.out));
"""
r = subprocess.run(["node", "-e", JS, ROOT], capture_output=True, text=True, encoding="utf-8")
if r.returncode:
    print(r.stderr)
    sys.exit(1)
got = json.loads(r.stdout)
d, pooled, most = got["d"], got["pooled"], got["max"]

ok(Prefs._viz_ok(d) and len(json.dumps(d)) <= Prefs.MAX_VIZ, f"the defaults are taken ({len(json.dumps(d))} characters)")
d["storm"]["frame"] = {f"pic{i}|wide": [0.123, -0.456, 1.25] for i in range(40)}
ok(Prefs._viz_ok(d), "Thunderstorm's framing for 40 pictures (lists, two levels in)")
# (audit 4 Dec: every picture, its Christmas version and each screen shape is some 450 framings; the 61st turned
# every visualiser save down)
d["storm"]["frame"] = {f"picture number {i} xmas|{s}": [0.123, -0.456, 1.25] for i in range(150) for s in ("wide", "tall", "square")}
ok(len(d["storm"]["frame"]) == 450 and Prefs._viz_ok(d), "...and for every picture in every shape (450)")
ok(not Prefs._viz_ok({**d, "storm": {"frame": {f"p{i}": [0, 0, 1] for i in range(601)}}}), "...but not without end (601)")
ok(not Prefs._viz_ok({f"style{i}": {} for i in range(61)}), "the settings themselves: still 60 at most")
d["storm"]["frame"] = {f"pic{i}|wide": [0.123, -0.456, 1.25] for i in range(40)}
for v in pooled:
    d[v]["pool"] = list(range(200)) if v in ("flow", "waves") else [f"scene{i}" for i in range(30)]
    d[v]["saved"] = {f"A List Named Thirty Characters{i:02d}"[:40]: list(range(1000, 1060)) for i in range(most)}
    # (Flow's and Waves' Saved Lists keep a look by the same name, 2026-12-10; audit 11 Dec: checked here too)
    if isinstance(d[v].get("looks"), dict):
        d[v]["looks"] = {n: ([31, 27, "intense", "alternate"] if v == "flow" else [15, 0.88, "theme", 40, "both", "track"]) for n in d[v]["saved"]}
ok(sorted(v for v in pooled if isinstance(d[v].get("looks"), dict)) == ["flow", "waves"], "Flow's and Waves' defaults keep looks (a map by name)")
ok(Prefs._viz_ok(d), f"every one's ticked list long and {most} lists saved, Flow's and Waves' with their looks")
ok(len(json.dumps(d)) <= Prefs.MAX_VIZ, f"...all of it under MAX_VIZ ({len(json.dumps(d))} of {Prefs.MAX_VIZ} characters)")
ok(not Prefs._viz_ok({"flow": {"pool": [[1]]}}) and not Prefs._viz_ok({"flow": {"pool": [{"a": 1}]}}), "not lists in lists, or names in lists")
ok(not Prefs._viz_ok({"flow": {"pool": list(range(Prefs.MAX_VIZ_LIST + 1))}}), f"not a list over {Prefs.MAX_VIZ_LIST}")
ok(not Prefs._viz_ok({"a": {"b": {"c": {"d": 1}}}}), "not three levels in")
ok(not Prefs._viz_ok({"flow": {"pool": ["x" * 41]}}), "not a long word in a list")

print("all passed" if not bad else f"{bad} failed")
sys.exit(1 if bad else 0)
