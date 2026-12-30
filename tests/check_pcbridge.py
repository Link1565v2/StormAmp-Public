"""Offline: the Windows app's bridge and the pages agree on what it can do.

The app's calls live in two places that have to match by hand: Bridge.cs, which is what the app
can actually do, and the list in MainForm.Inject, which is what gets copied onto
window.StormAmpPC for the pages to call. A call missing from that list is the worst kind of
mistake: everything builds, nothing complains, and the page quietly behaves as though the app
weren't there at all (it happened on 15 November 2026 with the YouTube Music uploads - the app
told you to open the app). So: every call the app has is handed over, and every call a page
makes exists. Nothing is run; the sources are only read."""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "windows", "StormAmpPlayer")
bad = []


def text(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


# ---------------------------------------------------------------- what the app can do
# (the constructor isn't a call, and chooseDownloadFolder is handed over as a promise, below)
bridge = {m for m in re.findall(r"^\s*public\s+[\w<>?\[\], .]+?\s+(\w+)\s*\(", text(os.path.join(APP, "Bridge.cs")), re.M)
          if m != "Bridge"}
if len(bridge) < 20:
    bad.append(f"Bridge.cs: only {len(bridge)} calls found - has the file moved or changed shape?")

# ---------------------------------------------------------------- what the pages are handed
main = text(os.path.join(APP, "MainForm.cs"))
block = re.search(r"const M = \[(.*?)\];", main, re.S)
listed = set(re.findall(r'"(\w+)"', block.group(1))) if block else set()
if not listed:
    bad.append("MainForm.cs: couldn't find the list of calls copied onto window.StormAmpPC")
# the slow ones are added by hand afterwards, as promises: o.<name> = later("<name>")
listed |= set(re.findall(r'o\.(\w+)\s*=\s*later\("(?:\w+)"\)', main))
# and a couple are worked out in the page itself, with nothing behind them in the app
made_up = set(re.findall(r"o\.(\w+)\s*=\s*\((?!\s*\)\s*=>\s*new Promise)", main))
listed |= made_up

for m in sorted(bridge - listed):
    bad.append(f"the app can {m}() but the pages are never handed it (MainForm.cs, const M)")
for m in sorted(listed - bridge - made_up):
    bad.append(f"the pages are handed {m}() but the app hasn't got it (Bridge.cs)")

# ---------------------------------------------------------------- what the pages ask for
asked = {}
static = os.path.join(ROOT, "static")
for name in sorted(os.listdir(static)):
    if not name.endswith(".js"):
        continue
    for m in re.findall(r"StormAmpPC\s*(?:\?\.|\.)\s*(\w+)", text(os.path.join(static, name))):
        asked.setdefault(m, name)
LINUX_ONLY = {"platform"}      # (only the Linux app says which it is: app.js pcOS asks for it with care)
for m, where in sorted(asked.items()):
    if m not in listed | LINUX_ONLY:
        bad.append(f"static/{where} calls StormAmpPC.{m}(), which the app never hands over")

if bad:
    print("The Windows app's bridge and the pages don't agree:")
    for b in bad:
        print(" -", b)
    sys.exit(1)
print(f"ok: {len(bridge)} app calls, all handed to the pages; {len(asked)} of them used by static/*.js")
