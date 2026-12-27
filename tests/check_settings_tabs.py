"""Settings in tabs, its search, and Check For Updates at its foot (player.js playerSettings, 2026-12-04).

Read from the code, no browser (it was tried in one, at phone and computer widths, when it was made):

  - Search looks inside Visualisers, Themes and Notifications by building them with their dialog() caught
    (scrapeDialog). That only works for a window that builds its page straight away: one that waits for
    something first would call dialog() after it's been put back, and open for real. So each one named in
    SET_DEEP must reach `await dialog(` with no `await` before it, and the button that opens it must exist;
  - the tabs come from Settings' section headings, so each is a plain heading followed by its card, and
    each heading is in Title Case (they're the tab names);
  - Check For Updates is in the foot, in Title Case, and About's row no longer has a button of its own
    (two with the same id would leave one dead);
  - the foot is greyed out with the rest offline (needs-net)."""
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


js = {n: text(n) for n in os.listdir(STATIC) if n.endswith(".js")}
player = js["player.js"]

deep = re.search(r"const SET_DEEP = \[(.*?)\];", player)
check("SET_DEEP is there", bool(deep))
pairs = re.findall(r'\["(\w+)", "(\w+)"\]', deep.group(1) if deep else "")
check("it names windows", len(pairs) >= 3, pairs)
for btn, fn in pairs:
    # (async, or a plain one that returns its async part: vizSettings since its "html"-only call, 10 Dec)
    where = [n for n, s in js.items() if re.search(rf"\b(?:async )?function {fn}\(", s)]
    check(f"{fn} is defined once", len(where) == 1, where)
    if len(where) != 1:
        continue
    s = js[where[0]]
    start = re.search(rf"\b(?:async )?function {fn}\(", s).start()
    first = s.find("dialog(", start)
    body = s[start:first].rstrip()
    body = body[:-5] if body.endswith("await") else body      # (the await of the dialog itself)
    check(f"{fn} builds its page before anything is awaited", "await" not in body.replace(f"async function {fn}(", "").replace(f"function {fn}(", ""),
          "(an await before its dialog(): Settings' search can't look inside it)")
    check(f"Settings has the button that opens {fn} (#{btn})", f'id="{btn}"' in player)

settings = player[player.index("async function playerSettings("):player.index("// Settings' App version")]
heads = re.findall(r'<h4 class="set-h"(?: data-group="server")?>([^<$]+)</h4>\s*<div class="set-card', settings) + \
    re.findall(r'<h4 class="set-h">([^<$]+)</h4>\s*<div class="set-card', player[player.index("function diagSettings("):player.index("window.ppeCarHelp")])
check("the sections are found", len(heads) >= 10, heads)
small = {"and", "or", "of", "to", "the", "a", "on", "in", "for"}
for h in heads:
    words = h.split()
    check(f"tab \"{h}\" is in Title Case", all(w[0].isupper() or (i and w in small) for i, w in enumerate(words)))

# (27 Dec 2026, "sort the settings menu better": everyone's tabs first in the page's order, not A to Z, then the
# owner's server tabs, all four inside one S.server, after everyone's (About last of those))
srv = re.search(r'\$\{S\.server \? `<h4 class="set-h" data-group="server">Library</h4>(.*?)</div>` : ""\}', settings, re.S)
check("the server tabs are only there for the owner", bool(srv))
srv_tabs = re.findall(r'<h4 class="set-h" data-group="server">([^<]+)</h4>', settings)
check("the server tabs are Library, Services, People, Server", srv_tabs == ["Library", "Services", "People", "Server"], srv_tabs)
check("every server tab is inside the owner's part", bool(srv) and all(f'data-group="server">{t}</h4>' in srv.group(0) for t in srv_tabs))
check("the server tabs come after About", settings.index('<h4 class="set-h">About</h4>') < settings.index('data-group="server">Library'))
check("tabs are no longer sorted A to Z", "names.sort(" not in settings)
check("the strip has the Server divider", 'class="set-tabsep"' in settings)
about = settings[settings.index('<h4 class="set-h">About</h4>'):settings.index('data-group="server">Library')]
for i in ("dGuide", "dNews"):
    check(f"#{i} is under About, once", f'id="{i}"' in about and settings.count(f'id="{i}"') == 1)
check("a tab kept by its old name opens the new one", 'StormAmp: "Server", App: "This App"' in settings
      and '"Streaming and Data": "Streaming and Downloads", Plex: "Library", "Music Services": "Services"' in settings)
app_js = js["app.js"]
check("Open buttons know the new tab names", "(?:Library|Services|People|Server|Plex) › " in app_js)

check("Check For Updates is in Title Case", "Check for Updates</button>" not in player and player.count(">Check For Updates</button>") == 2)
foot = re.search(r"function setFoot\(\) \{(.*?)\n\}", player, re.S)
check("the foot has it", bool(foot) and "Check For Updates" in foot.group(1))
check("only the foot has #dUpdCheck", player.count('id="dUpdCheck"') == 1)
check("the foot greys out offline", bool(foot) and "needs-net" in foot.group(1))
check("the foot's in the page", "${setFoot()}" in settings)

css = text("style.css")
check("tabs not showing are hidden", ".settings.set-tabbed:not(.set-searching) > [data-tab]:not(.set-on) { display: none; }" in css)
check("the foot is pinned", re.search(r"\.set-foot \{[^}]*position: sticky; bottom:", css) is not None)

print(f"\n{'FAILED' if fails else 'All good'}: Settings' tabs, search and Check For Updates")
sys.exit(1 if fails else 0)
