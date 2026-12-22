"""Read-only: list what find_duplicates() reports for every playlist.

    python tests\\check_duplicates.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
from matcher import find_duplicates  # noqa: E402
from plex import Plex  # noqa: E402

# Unit cases: two tracks by the same artist -> which sections flag them ("" = none)
CASES = [
    (("Numb", "", "Numb", ""), "song"),
    (("Numb", "", "Numb (Redbird remix)", ""), "version"),
    (("Numb", "", "Numb - Remastered 2011", ""), "version"),
    (("Hell March", "Red Alert", "Hell March (remastered)", "Red Alert (Remastered)"), "version"),
    (("Hell March (remastered)", "", "Hell March (2020 remaster)", ""), "song"),
    (("Tears Don't Fall", "The Poison", "Tears Don't Fall (Part 2)", "Temper Temper"), ""),
    (("Oh Well, Pt. 1", "Then Play On", "Oh Well (Part I)", "Best Of"), "song"),
    (("Oh Well, Pt. 1", "", "Oh Well, Pt. 2", ""), ""),
    (("The Middle", "Covers, Vol. 2", "The Middle", "Covers, Vol. 7"), ""),
    (("The Middle", "Covers, Vol. 2", "The Middle", "Greatest Hits"), "song"),
    (("Part of Me", "", "Part of Me", ""), "song"),
    (("Numb", "", "Numb (Explicit)", ""), "song"),
    (("Numb (remix)", "", "Numb (Remix)", ""), "song"),
    (("Numb", "", "Numb (feat. Jay-Z)", ""), "song"),
    (("Telescreen (Vampires Early Demo)", "", "Telescreen", ""), "version"),
    (("Convenient", "", "Convenient (acoustic)", ""), "version"),
    (("War Pigs", "", "War Pigs (Full Version)", ""), "version"),
    (("Numb", "", "Numb (live in Texas)", ""), "live"),
    (("Numb", "Meteora", "Numb", "Live in Texas"), "live"),
    (("Voices", "Past Lives", "Voices", "Voices (Stripped Live)"), "live"),
    (("Creep", "Pablo Honey", "Creep", "MTV Unplugged"), "live"),
    (("Doll Parts", "Live Through This", "Doll Parts", "My Body, the Hand Grenade"), "song"),
    (("Numb (live)", "", "Numb (Live)", ""), "song"),
    (("Numb (live)", "", "Numb (live remix)", ""), "version"),
    (("Numb (remix)", "", "Numb (acoustic)", ""), ""),  # no original present
]
fails = 0
for (ta, aa, tb, ab), want in CASES:
    tracks = [{"ratingKey": "1", "artist": "X", "title": ta, "album": aa, "file": ""},
              {"ratingKey": "2", "artist": "X", "title": tb, "album": ab, "file": ""}]
    got = "+".join(sorted({g["kind"] for g in find_duplicates(tracks)}))
    fails += got != want
    print(f"{'PASS' if got == want else 'FAIL'}  {ta!r} [{aa}] vs {tb!r} [{ab}] -> {got or '-'}")

plex = Plex()
totals = {"song": 0, "live": 0, "version": 0}
for pl in plex.playlists():
    if pl["smart"]:
        continue
    items = plex.playlist_items(pl["id"])
    groups = [g for g in find_duplicates(items) if g["kind"] in totals]
    if not groups:
        continue
    print(f"\n== {pl['title']}")
    for g in groups:
        totals[g["kind"]] += 1
        tags = g.get("labels") or ["live" if x else "" for x in g.get("live", [])] or [""] * len(g["positions"])
        print(f"   {g['kind']:4}  " + "  ||  ".join(
            f"{(lv.upper() + " ") if lv else ""}{items[p]['title']} [{items[p]['album']}]" for p, lv in zip(g["positions"], tags)))
print(f"\n{totals['song']} duplicate groups, {totals['live']} live/studio groups, "
      f"{totals['version']} version groups, {fails} unit failures")
sys.exit(1 if fails else 0)     # (audit 2026-12-11: it printed its failures and always exited 0)
