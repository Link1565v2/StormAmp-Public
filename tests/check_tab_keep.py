"""Searches and find boxes survive switching tabs (app.js tabKeep / navFindPut, tidal.js tidalRender; 2026-12-05).

Read from the code, no browser (it was tried in one against a stand-in server when it was made: a search typed on the
Playlists page, then Books and back to Library; a playlist's Find box, then Library, Services and back to Playlists;
Escape, the close button, picking a result and back, tapping the Library tab while on it; a phone's width):

  - each tab's place is kept as pages change (navRecord), not only when a tab's button is pressed;
  - a search typed on another tab keeps that tab's place before going to the library;
  - from the Playlists page across the window, the top search goes to the library (it drew out of sight before);
  - a playlist's place carries its Find box, and opening it again puts it back; the box isn't part of navKey;
  - a service playlist's Find a song box is kept when its page is drawn again;
  - tapping the tab you're on still goes to its front page with the search cleared."""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
fails = 0


def check(what, ok):
    global fails
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails += 1


def read(name):
    with open(os.path.join(ROOT, "static", name), encoding="utf-8") as f:
        return f.read()


app, tidal = read("app.js"), read("tidal.js")


def fn(src, name):
    m = re.search(rf"\n(?:async )?function {name}\(.*?\) \{{\n(.*?)\n\}}\n", src, re.S)
    return m.group(1) if m else ""


keep, record, switched, top, front, place, go1, put = (fn(app, n) for n in (
    "tabKeep", "navRecord", "modeSwitched", "topSearch", "tabFront", "navPlace", "navGo1", "navFindPut"))
render = fn(tidal, "tidalRender")
for n, b in (("tabKeep", keep), ("navRecord", record), ("modeSwitched", switched), ("topSearch", top), ("tabFront", front),
             ("navPlace", place), ("navGo1", go1), ("navFindPut", put), ("tidalRender", render)):
    check(f"{n} is there", bool(b))

check("tabKeep files the place under the tab that's showing", "const t = curTab();" in keep and "S.tabPlace[t] =" in keep)
check("tabKeep leaves back/forward and a refresh's way back alone", "nav.going || nav.hold" in keep)
check("navRecord keeps the tab's place current", "tabKeep(p);" in record)
check("modeSwitched still keeps the place it leaves", "S.tabPlace[from] =" in switched)
check("a search from another tab keeps that tab's place first", top.find("tabKeep();") != -1 and top.find("tabKeep();") < top.find("goLibrary()"))
check("the Playlists page across the window isn't searched in place", "!plFull()" in top)
check("tapping the Library tab you're on still clears the search", '$("#brFilter").value = ""' in front and "delete S.tabPlace[t]" in front)
check("a playlist's place carries its Find box", place.count('fd($("#pvFilter").value)') == 2 and 'fd($("#rowFilter").value)' in place)
check("a service playlist's place carries its find box", "S.td.q" in place)
check("navKey leaves the find box out", re.search(r"const navKey = .*find: undefined", app) is not None)
check("opening a playlist again puts its Find box back", go1.count("navFindPut(p)") == 2)
check("navFindPut fills the box and draws the list again", "renderPv()" in put and "renderEditor()" in put)
check("a service page going back gets its find box", "S.tdFindNext = p.find" in go1)
check("tidalRender keeps the find box for the same playlist", "S.tdFindNext ??" in render and "same ? S.td.q" in render)
check("the find box is drawn with its words", 'id="tdFind"' in tidal and 'value="${esc(S.td.q || "")}"' in tidal)

print("\n" + ("all ok" if not fails else f"{fails} failed"))
sys.exit(1 if fails else 0)
