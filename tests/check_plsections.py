"""Offline checks for the playlist list's sections: their order and the hidden ones.

Stand-ins only: a temporary prefs.json, and static/app.js read as text. Your real settings
and prefs are not touched, and nothing talks to Plex.

    python tests\\check_plsections.py
"""
import json
import os
import re
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from auth import Prefs  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ME = "u1"
fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


def bad(p, body, name):
    try:
        p.update(ME, body)
    except ValueError:
        check(name, True)
        return
    check(name, False, "(it was taken)")


# ---------------------------------------------------------------- the server's side (prefs.json)
with tempfile.TemporaryDirectory() as d:
    path = os.path.join(d, "prefs.json")
    p = Prefs(path)

    got = p.get(ME)
    check("nothing arranged yet: the usual order", got["plGroups"] is None and got["plGroupsOff"] is None)

    order = ["albums", "pinned", "plex", "smart"]
    got = p.update(ME, {"plGroups": order, "plGroupsOff": ["smart"]})
    check("an order and a hidden section are kept", got["plGroups"] == order and got["plGroupsOff"] == ["smart"])
    check("kept across a restart", Prefs(path).get(ME)["plGroups"] == order)
    check("it's this person's own", Prefs(path).get("u2")["plGroups"] is None)

    # a section StormAmp doesn't know yet (one added in a later version, arranged on a newer
    # device): kept as given, so the order survives the trip
    got = p.update(ME, {"plGroups": ["pinned", "podcasts", "plex"]})
    check("an unknown section keeps its place", got["plGroups"] == ["pinned", "podcasts", "plex"])

    got = p.update(ME, {"plGroups": ["plex", "plex", "pinned"]})
    check("the same one twice is only there once", got["plGroups"] == ["plex", "pinned"])

    got = p.update(ME, {"plGroups": [], "plGroupsOff": []})
    check("emptied: back to the usual order, nothing hidden", got["plGroups"] is None and got["plGroupsOff"] is None)

    p.update(ME, {"plGroups": order, "plGroupsOff": ["smart"]})
    got = p.update(ME, {"plGroups": None, "plGroupsOff": None})
    check("null clears them", got["plGroups"] is None and got["plGroupsOff"] is None)

    # the hidden ones are separate from the order: hiding one doesn't take it out
    got = p.update(ME, {"plGroups": order})
    got = p.update(ME, {"plGroupsOff": ["albums", "smart"]})
    check("hiding doesn't change the order", got["plGroups"] == order and got["plGroupsOff"] == ["albums", "smart"])

    # the pins, favourite and tabs still come back beside them
    p.update(ME, {"pins": ["12345"], "favourite": "12345"})
    got = p.get(ME)
    check("the other prefs are untouched", got["pins"] == ["12345"] and got["favourite"] == "12345"
          and got["plGroups"] == order)

    bad(p, {"plGroups": "plex"}, "a string instead of a list is refused")
    bad(p, {"plGroups": ["plex", 7]}, "a number in the list is refused")
    bad(p, {"plGroups": ["Plex"]}, "a capital letter is refused")
    bad(p, {"plGroups": ["on tidal"]}, "a space is refused")
    bad(p, {"plGroups": ["x" * 40]}, "too long a name is refused")
    bad(p, {"plGroups": [f"g{i}" for i in range(Prefs.MAX_GROUPS + 1)]}, "too many sections are refused")
    bad(p, {"plGroupsOff": ["../plex"]}, "a name with punctuation is refused")
    check("nothing a refused change said got in", p.get(ME)["plGroups"] == order)

    # where Plex's results are folded away (31 Dec 2026, app.js PlexFold): kept the same way
    check("Plex's results: open everywhere to begin with", p.get(ME)["plexShut"] is None)
    got = p.update(ME, {"plexShut": ["search"]})
    check("folded in the search: kept, across a restart, and theirs alone", got["plexShut"] == ["search"]
          and Prefs(path).get(ME)["plexShut"] == ["search"] and Prefs(path).get("u2")["plexShut"] is None)
    bad(p, {"plexShut": "search"}, "a word instead of a list is refused")
    check("opened again", p.update(ME, {"plexShut": None})["plexShut"] is None and p.get(ME)["plGroups"] == order)

    # a refused change leaves the file alone (it's only written when something changed)
    on_disk = json.load(open(path, encoding="utf-8"))
    check("the file has what get() says", on_disk[ME]["plGroups"] == order and on_disk[ME]["plGroupsOff"] == ["albums", "smart"])

# ---------------------------------------------------------------- the page's side (static/app.js)
js = open(os.path.join(ROOT, "static", "app.js"), encoding="utf-8").read()
m = re.search(r"const PL_GROUPS = \[(.*?)\];", js)
check("app.js has the usual order", bool(m))
keys = re.findall(r'"([^"]+)"', m.group(1)) if m else []
check("every section is in it", set(keys) >= {"pinned", "plex", "smart", "shared", "tidal", "ytm", "spotify", "phone", "albums"},
      f"({', '.join(keys)})")
names = re.search(r"const PL_GROUP_NAMES = \{(.*?)\n\};", js, re.S)
check("every section has a name to show", bool(names) and all(re.search(rf"\b{k}:", names.group(1)) for k in keys))
check("each one the server would take", all(Prefs.GROUP.fullmatch(k) for k in keys))
check("the sections are drawn in the person's order", "inOrder(parts)" in js and "Groups.full()" in js)
check("the hidden ones can be brought back", "pl-hid" in js and "plSectionsDialog" in js)
check("a StormAmp from before the sections doesn't wipe this device's own",
      "p.plGroups !== undefined || p.plGroupsOff !== undefined" in js)

# the same walk the page does: a section it doesn't have saved falls in at its usual place,
# and one that's gone keeps its spot
def full(order, groups=keys):
    out = [k for i, k in enumerate(order) if order.index(k) == i]
    for g in groups:
        if g in out:
            continue
        before = [x for x in groups[:groups.index(g)] if x in out]
        out.insert(max(out.index(x) for x in before) + 1 if before else 0, g)
    return out


check("nothing saved: the usual order", full([]) == keys)
check("a new section falls in after the one before it",
      full(["pinned", "plex", "shared"]) == ["pinned", "plex", "smart", "shared", "tidal", "ytm", "spotify", "phone", "albums"],
      f"({full(['pinned', 'plex', 'shared'])})")
check("a new first section comes first", full(["plex", "smart", "shared", "tidal", "ytm", "spotify", "phone", "albums"])[0] == "pinned")
check("an order of their own is kept", full(["albums", "phone", "pinned"])[:3] == ["albums", "phone", "pinned"])
check("a new section goes in after all the ones usually before it",
      full(["smart", "plex"]) == ["pinned", "smart", "plex"] + [k for k in keys if k not in ("pinned", "smart", "plex")],
      f"({full(['smart', 'plex'])})")
check("one missing from a saved order falls in at its usual place",
      full([k for k in keys if k != "spotify"]) == keys)
check("a section that's gone doesn't break it (it keeps its spot)",
      full(["podcasts", "plex", "pinned"])[0] == "podcasts" and set(full(["podcasts", "plex", "pinned"])) == set(keys) | {"podcasts"})
check("every section still comes out once", sorted(set(full(["albums", "pinned"]))) == sorted(keys))

print("\n" + ("All passed" if not fails else f"{fails} FAILED"))
sys.exit(1 if fails else 0)
