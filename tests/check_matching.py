"""Read-only check: match real backup files against the live library.

For each current non-smart playlist, its newest CSV and M3U backups must match
back to exactly the ratingKeys Plex holds now (same order). Also reports how
old-format and foreign files fare. Nothing is written to Plex.

    python tests\\check_matching.py [backup_root] [pc] [person]

backup_root: as Settings has it (by default StormAmp's playlist-backups folder), holding
PlexPlaylistCSVs and PlexPlaylistM3Us; pc: the folder for the PC (this one's name if left
out); person: the folder for whose playlists (the only one there if left out).
"""
import collections
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from matcher import Library  # noqa: E402
from parsers import parse_backup_filename, parse_file  # noqa: E402
from plex import Plex  # noqa: E402

ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "playlist-backups")
PC = sys.argv[2] if len(sys.argv) > 2 else (os.environ.get("COMPUTERNAME") or __import__("socket").gethostname())
if len(sys.argv) > 3:
    WHO = sys.argv[3]
else:
    _there = os.listdir(os.path.join(ROOT, "PlexPlaylistCSVs", PC))
    if len(_there) != 1:
        sys.exit(f"Whose playlists? Give the person's folder: one of {_there}")
    WHO = _there[0]
DIRS = {"csv": os.path.join(ROOT, "PlexPlaylistCSVs", PC, WHO),
        "m3u": os.path.join(ROOT, "PlexPlaylistM3Us", PC, WHO)}


def newest(folder, name):
    best = None
    for f in os.listdir(folder):
        ts, n = parse_backup_filename(f)
        if ts and n == name and (best is None or ts > best[0]):
            best = (ts, f)
    return best


def run(lib, path):
    with open(path, "rb") as fh:
        kind, entries = parse_file(path, fh.read())
    t = time.time()
    res = [lib.match(e) for e in entries]
    return kind, entries, res, time.time() - t


def summary(res):
    c = collections.Counter((r["status"], r["method"]) for r in res)
    return ", ".join(f"{s}/{m}={n}" for (s, m), n in sorted(c.items()))


def main():
    plex = Plex()
    sec = plex.music_sections()[0]["key"]
    t = time.time()
    lib = Library(plex.all_tracks(sec))
    print(f"library: {len(lib.tracks)} tracks loaded+indexed in {time.time() - t:.1f}s\n")

    failures = 0
    for pl in plex.playlists():
        if pl["smart"]:
            continue
        live = [i["ratingKey"] for i in plex.playlist_items(pl["id"])]
        for kind, folder in DIRS.items():
            nb = newest(folder, pl["title"])
            if not nb:
                print(f"  {pl['title']!r}: no {kind} backup")
                continue
            ts, fname = nb
            _, entries, res, secs = run(lib, os.path.join(folder, fname))
            got = [r["ratingKey"] for r in res]
            ok = got == live
            # Backups are taken at 04:00; a playlist edited since then legitimately differs.
            note = "" if ok else f"  DIFF live={len(live)} file={len(got)} " \
                f"missing={len(set(live) - set(got))} extra={len(set(got) - set(live) - {None})}"
            failures += 0 if ok else 1
            print(f"{'OK ' if ok else 'XX '}{pl['title'][:28]:28} {kind} {ts:%Y-%m-%d} n={len(entries):5} "
                  f"{secs:5.2f}s  {summary(res)}{note}")

    print("\n--- harder files ---")
    extra = [os.path.join(DIRS["csv"], "2025-10-09_155402_Can't Stump The Trump.csv"),
             os.path.join(DIRS["m3u"], "2025-10-31_183548_Can't Stump The Trump.m3u"),
             os.path.join(DIRS["csv"], "Cant Stump The Trump plex.csv"),
             os.path.join(DIRS["csv"], "Cant Stump The Trump yt.csv")]
    for p in extra:
        kind, entries, res, secs = run(lib, p)
        print(f"{os.path.basename(p)[:48]:48} {kind:13} n={len(entries):5} {secs:6.2f}s\n    {summary(res)}")
        shown = 0
        for e, r in zip(entries, res):
            if r["status"] in ("high", "review", "none") and r["method"] != "path-norm" and shown < 6:
                t = lib.get(r["ratingKey"]) if r["ratingKey"] else None
                got = f"{t['artist']} - {t['title']} [{t['album']}]" if t else "-"
                print(f"    {r['status']:6} {r['score']:.2f}  {e['display'][:45]:45} -> {got[:70]}")
                shown += 1
    print(f"\n{failures} playlist/file pairs differ from live Plex")


if __name__ == "__main__":
    main()
