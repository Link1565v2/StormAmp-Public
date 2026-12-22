"""Offline: opening with no server says so.

The Windows app (and a phone, and a plain browser) opens from the copy the service worker keeps,
so the page itself comes back even with the server off: nothing fails, no "can't be reached" page.
On 18 November 2026 the app opened that way and said nothing at all - it looked like an ordinary
app with an empty library, because start() only switched to offline mode if something had been
downloaded, and this person has no downloads. So:

  - any answerless /api/session at start goes to offline mode, downloads or not;
  - the bar that says so is shown and hidden in one place (offBar), and sits under the header
    rather than in the playlist list, which a phone doesn't always show;
  - it says the right thing with downloads and without, and offers Try Again, plus the server's
    address in the Windows app;
  - it's hidden again when the server answers;
  - and [hidden] still hides it, now that it's laid out with display: flex.

The Windows download migration also runs against an IndexedDB stand-in under Node."""
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC = os.path.join(ROOT, "static")
fails = 0


def text(name):
    with open(os.path.join(STATIC, name), encoding="utf-8") as f:
        return f.read()


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


app = text("app.js")
html = text("index.html")
css = text("style.css")

# ---------------------------------------------------------------- start(): no answer -> offline mode
# (start() is a wrapper that never runs two at once, audit 2026-11-20: the work is in startOnce())
start = re.search(r"\nasync function startOnce\(\).*?\n\}", app, re.S)
check("app.js has start()", bool(start))
catch = re.search(r"catch \(e\) \{(.*?)\n  \}", start.group(0), re.S).group(1) if start else ""
check("no answer at start switches to offline mode",
      re.search(r"if \(!e\.status\) \{.*return goOffline\(\);", catch) is not None)
check("it no longer waits for a download first",
      "Offline.lists().length" not in catch,
      "(that's what hid it from anyone with nothing downloaded)")

# ---------------------------------------------------------------- the bar itself
check("the bar is in index.html", 'id="offlineNote"' in html)
for part in ('id="offText"', 'id="btnRetry"', 'id="btnOffServer"'):
    check(f"the bar has {part}", part in html)
before_layout = html.split('<div class="layout">')[0]
check("the bar is under the header, not in the playlist list",
      'id="offlineNote"' in before_layout,
      "(the playlist list isn't always shown on a phone)")
check("Try Again and Change Server… are Title Case",
      ">Try Again<" in html and ">Change Server…<" in html)

# ---------------------------------------------------------------- shown and hidden in one place
check("offBar() is the only place the bar is shown or hidden",
      app.count("offBar(") >= 4 and not re.search(r'\$\("#offlineNote"\)\.hidden\s*=', app))
off = re.search(r"\nfunction offBar\(on\) \{.*?\n\}", app, re.S)
check("app.js has offBar()", bool(off))
body = off.group(0) if off else ""
check("it says something different with downloads and without",
      body.count("StormAmp can't be reached.") == 2 and "Offline.lists().length" in body)
check("Change Server… is only offered in the Windows app",
      "window.StormAmpPC?.changeServer" in body)
check("the bar goes once the server answers",
      "offBar(false)" in app and "offBar(false)" in (start.group(0) if start else ""))
check("Try Again asks the server again", '$("#btnRetry").onclick = () => start();' in app)

# ---------------------------------------------------------------- the style
note = [l for l in css.splitlines() if l.strip().startswith(".offline-note")]
check("the bar is styled", any(".offline-note {" in l for l in note))
check("[hidden] still hides it", any(".offline-note[hidden]" in l and "display: none" in l for l in note),
      "(display: flex beats [hidden] on its own)")

# ---------------------------------------------------------------- the kept copy is asked for afresh
cache = re.search(r'const CACHE = "ppe-shell-(\d+)"', text("sw.js"))
vers = set(re.findall(r"\?v=(\d+)", html))
check("sw.js has one cache name", bool(cache))
check("index.html asks for one version of everything", len(vers) == 1, f"(found {sorted(vers)})")

node = shutil.which("node")
if node or os.environ.get("STORMAMP_ALLOW_NO_NODE") != "1":
    check("Windows migration retries incomplete reads and preserves finished downloads",
          node and subprocess.run([node, os.path.join(ROOT, "tests", "check_download_claim.js")]).returncode == 0)

print(f"\n{'FAILED' if fails else 'All good'}: offline startup and download migration")
sys.exit(1 if fails else 0)
