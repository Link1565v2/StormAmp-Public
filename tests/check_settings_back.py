"""Every page opened from Settings can go back to it (the user's rule, 27 Dec 2026).

Read from the code, no browser (it was tried in one when it was made):

  - in Settings (player.js playerSettings), a button that closes Settings and opens something else goes through
    sub(...), which gives the page "‹ Settings". The only ones that don't open a page of Settings at all: whole
    screens of the app (Tidal, YouTube Music, Tidarr, Devices, Who's Listening), signing out, the server's setup
    and the apps' own Change Server screens;
  - a page that closes and opens itself again (or its next step) keeps its way back with keepBack (app.js).
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC = os.path.join(ROOT, "static")
fails = 0


def text(name):
    with open(os.path.join(STATIC, name), encoding="utf-8") as f:
        return f.read()


def check(what, ok, more=""):
    global fails
    print(("ok   " if ok else "FAIL ") + what + (f" {more}" if more and not ok else ""))
    if not ok:
        fails += 1


pj = text("player.js")
start = pj.index("async function playerSettings")
end = pj.index("  if (!body) return;", start)
s = pj[start:end]
# (screens of the app, not pages of Settings: they have the app's own Back)
SCREENS = ("tidalDialog", "tidarrDialog", "ppeRemote", "openWho", "btnLogout", "startSetup", "LocalUI", "changeServer")
bad = []
for ln in s.splitlines():
    if '$("#dlg").close()' in ln and "const sub" not in ln and not any(k in ln for k in SCREENS):
        bad.append(ln.strip())
check("Settings' buttons open their pages through sub()", not bad, "\n      " + "\n      ".join(bad))
for b in ("dSamsungTv", "dTvApp", "dGetWatch", "dGetPc"):
    check(f"#{b} goes through sub()", re.search(r"\b\w+\.onclick = sub\(", s[s.find(f'"#{b}"'):][:200]) is not None)

aj = text("app.js")
check("dialog() remembers its way back", "dlgOn = from ?" in aj and "function keepBack(" in aj)
check("Set Up a TV asks again with its way back", "keepBack(() => tvSetupDialog(" in aj
      and not re.search(r"return tvSetupDialog\(typed", aj))
check("Install on Watch keeps the way back", "keepBack(watchInstallDialog)" in aj)
check("People's Check Again keeps the way back", "keepBack(peopleDialog)" in text("tidal.js"))
check("Information Providers' Forget keeps the way back", "keepBack(providersDialog)" in text("editinfo.js"))

print("ok settings back" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
