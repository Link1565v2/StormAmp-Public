# REAL SERVICES: run only on purpose (it uses the real sign-ins, Plex or YouTube Music; moved from tests/ by the 2026-11-20 audit)
"""Show non-exact match decisions for one file, with top candidates.

    python tools\\dev\\explain.py <file> [max_rows] [--compare-playlist "Title"]
"""
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
from matcher import Library  # noqa: E402
from parsers import parse_file  # noqa: E402
from plex import Plex  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("file")
ap.add_argument("max_rows", nargs="?", type=int, default=15)
ap.add_argument("--compare-playlist")
ap.add_argument("--status", default="high,review,none")
a = ap.parse_args()

plex = Plex()
lib = Library(plex.all_tracks(plex.music_sections()[0]["key"]))
with open(a.file, "rb") as f:
    kind, entries = parse_file(a.file, f.read())
res = [lib.match(e) for e in entries]


def fmt(t):
    return f"{t['artist']} - {t['title']} [{t['album']} {t['year']}] {t['duration'] // 1000}s  {t['file'][-60:]}"


shown = 0
for e, r in zip(entries, res):
    if r["status"] not in a.status.split(",") or r["method"] == "path-norm" or shown >= a.max_rows:
        continue
    shown += 1
    d = f"{e['duration'] // 1000}s" if e.get("duration") else "-"
    print(f"\n[{r['status']} {r['method']} {r['score']}] {e['display']} | album={e['album']!r} dur={d} id={e['idHint']}")
    if e["file"]:
        print(f"    file: {e['file'][-90:]}")
    if e["idHint"] and lib.get(e["idHint"]):
        print(f"    id->  {fmt(lib.get(e['idHint']))}")
    for c in r["candidates"][:4]:
        print(f"    {c['score']:.3f} {fmt(lib.get(c['ratingKey']))}")

if a.compare_playlist:
    pl = next(p for p in plex.playlists() if p["title"] == a.compare_playlist)
    live = plex.playlist_items(pl["id"])
    lk, gk = [t["ratingKey"] for t in live], [r["ratingKey"] for r in res]
    print(f"\nlive={len(lk)} file={len(gk)}")
    for k in set(lk) - set(gk):
        print("  only in live:", fmt(lib.get(k)))
    for e, r in zip(entries, res):
        if r["ratingKey"] not in set(lk):
            t = lib.get(r["ratingKey"]) if r["ratingKey"] else None
            print(f"  only in file: {e['display']} [{r['status']}/{r['method']}] -> {fmt(t) if t else None}")
