"""A refresh comes back to the page that was open (app.js navRestore, 2026-12-04).

Read from the code, no browser (it was tried in one, against a stand-in server, when it was made: an album, a
playlist and how far down, a search, Made for You, Books, the services' pages and playlists, Settings on its tab,
a phone's width, and the pages that had gone since):

  - starting up takes the page from the browser's own history entry (which a reload keeps), not from the address;
  - a share link, a notification's address or someone else signed in means the start page as usual;
  - the device's kept copy is only for the apps, and only for a short while;
  - nothing is recorded as a new page while it finds its way back, and a page that can't be opened says nothing;
  - every kind of page navPlace makes is one navRestore1 knows."""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
fails = 0


def check(what, ok, more=""):
    global fails
    print(("ok   " if ok else "FAIL ") + what + (f" {more}" if more and not ok else ""))
    if not ok:
        fails += 1


with open(os.path.join(ROOT, "static", "app.js"), encoding="utf-8") as f:
    app = f.read()


def fn(name):
    m = re.search(rf"\n(?:async )?function {name}\([^)]*\) \{{\n(.*?)\n\}}\n", app, re.S)
    return m.group(1) if m else ""


take, restore, restore1, record, keep, start = (fn(n) for n in ("navBootTake", "navRestore", "navRestore1", "navRecord", "navKeep", "startOnce"))
for n, body in (("navBootTake", take), ("navRestore", restore), ("navRestore1", restore1), ("navRecord", record), ("navKeep", keep), ("startOnce", start)):
    check(f"{n} is there", bool(body))

check("the entry is read as the page loads", "const navLoaded = history.state;" in app)
check("it's taken once", "navBootUsed = true" in take)
check("an address with something in it (a link, a notification) isn't overridden", "location.search" in take and 'sstore.get("ppe.link")' in take)
check("someone else's page isn't opened", "b.who !== navWho()" in take)
check("the kept copy is the apps' only", re.search(r"if \(!b && navApp\(\)\)", take) is not None and "!navApp()" in keep)
ms = re.search(r"NAV_KEPT_MS = (\d+) \* 60000", app)
check("the kept copy is short-lived (an hour at most)", bool(ms) and 1 <= int(ms.group(1)) <= 60, ms and ms.group(1))
check("nothing of it goes in the address", not re.search(r"(pushState|replaceState)\(navSt\([^;]*,\s*\"[^\"]", app)
      and all(c.rstrip().endswith('""') for c in re.findall(r"history\.(?:pushState|replaceState)\((navSt\(.*?\), \"\")\)", app)))
check("nothing's recorded while it finds its way back", "nav.hold" in record.split("\n")[0] and "nav.hold = true" in restore and "nav.hold = false" in restore)
check("startup holds before the start page is drawn", start.index("if (boot) nav.hold = true;") < start.index('if (!back) setView("viewEmpty");') < start.index("if (boot) navRestore(boot);"))
check("not when coming back online, nor with Plex away", "back || pxOff ? null : navBootTake()" in start)
check("a page that can't be opened: the start page", "navHome(p)" in restore and "console.error" in restore)
check("...and nothing said", "nav.quiet = true" in restore and "nav.quiet = false" in restore and app.count("navSay(") >= 5)
check("a slow server doesn't hold it for ever", "Promise.race" in restore)
check("Settings is opened again", 'b.over === "settings"' in restore and "playerSettings()" in restore
      and 'navOver(title === "Settings" || from ? "settings" : null)' in app)

place = fn("navPlace")
kinds = set(re.findall(r'kind: "(\w+)"', place))
known = re.search(r"if \(!\[(.*?)\]\.includes\(p\.kind\)\) return false;", restore1)
known = set(re.findall(r'"(\w+)"', known.group(1))) if known else set()
check("every kind of page is one it can come back to", bool(kinds) and kinds == known, f"{sorted(kinds)} / {sorted(known)}")

print(f"\n{'FAILED' if fails else 'All good'}: a refresh comes back to the page that was open")
sys.exit(1 if fails else 0)
