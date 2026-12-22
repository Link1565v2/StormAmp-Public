r"""The web pages' own logic (audit 2026-11-27, M24: 13 of static/*.js had no check at all), one harness each:
tests/page_<file>.js, run through node. Each cuts the real code out of its static file and runs it against
stand-ins (a fake page, a fake server): no browser, no network.

With no node on the machine it fails (it can't check anything), unless STORMAMP_ALLOW_NO_NODE=1 is set: then it
says so and passes.
"""
import glob
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.stdout.reconfigure(errors="replace")          # (the checks print arrows etc.; a Windows console may not have them)

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: the page checks not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: the page checks can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

files = sorted(glob.glob(os.path.join(HERE, "page_*.js")))
bad = []
for f in files:
    name = os.path.basename(f)
    try:
        r = subprocess.run([node, f], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
        out, code = (r.stdout or "") + (r.stderr or ""), r.returncode
    except subprocess.TimeoutExpired:
        out, code = "(took more than 2 minutes)\n", 1
    print(f"== {name}")
    print(out, end="" if out.endswith("\n") else "\n")
    if code:
        bad.append(name)
if not files:
    print("FAIL  no tests/page_*.js found")
    sys.exit(1)
if bad:
    print(f"\nFAIL  {len(bad)} of {len(files)} page checks: {', '.join(bad)}")
    sys.exit(1)
print(f"\nPASS  {len(files)} page checks")
