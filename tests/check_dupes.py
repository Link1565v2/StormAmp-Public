"""Offline: the library duplicate checker's kinds (dupes.find), from made-up tracks.

    python tests\\check_dupes.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import dupes  # noqa: E402

n = 0


def tr(title, album, key, file, dur=200000, artist="Band"):
    global n
    n += 1
    return {"ratingKey": str(n), "title": title, "artist": artist, "album": album, "albumKey": key,
            "duration": dur, "file": file}


A = "M:\\Music\\Band\\"
tracks = [
    # a FLAC and an M4A side by side in one album's folder
    tr("Song", "Album", "a1", A + "Album\\01 Song.flac"), tr("Song", "Album", "a1", A + "Album\\01 Song.m4a"),
    # a copy in the same folder, same format
    tr("Copy", "Album", "a1", A + "Album\\02 Copy.flac"), tr("Copy", "Album", "a1", A + "Album\\02 Copy (1).flac"),
    # the single and the album, in different formats
    tr("Thing", "Album", "a1", A + "Album\\03 Thing.flac"), tr("Thing", "Thing", "s1", A + "Thing\\01 Thing.mp3"),
    # the single and the album, both FLAC
    tr("Hit", "Album", "a1", A + "Album\\04 Hit.flac"), tr("Hit", "Hit", "s2", A + "Hit\\01 Hit.flac"),
    # one album with the song twice, in two discs' folders
    tr("Twice", "Album", "a1", A + "Album\\CD1\\05 Twice.flac"), tr("Twice", "Album", "a1", A + "Album\\CD2\\05 Twice.flac"),
    # Plex has one file twice
    tr("Same", "Album", "a1", A + "Album\\06 Same.flac"), tr("Same", "Album", "a1", A + "album\\06 same.FLAC"),
    # lengths too far apart: not a duplicate
    tr("Long", "Album", "a1", A + "Album\\07 Long.flac"), tr("Long", "Live", "l1", A + "Live\\07 Long.flac", dur=400000),
]
d = dupes.find(tracks)
got = {g["title"]: g["kinds"] for g in d["groups"]}
want = {
    "Song": ["same-folder", "formats", "same-album"],
    "Copy": ["same-folder", "same-album"],
    "Thing": ["formats", "albums"],
    "Hit": ["albums"],
    "Twice": ["same-album"],
    "Same": ["same-file"],
}
bad = 0
for k, v in want.items():
    ok = got.get(k) == v
    bad += not ok
    print(("ok  " if ok else "BAD ") + f"{k:6} {got.get(k)}" + ("" if ok else f"  (wanted {v})"))
if "Long" in got:
    bad += 1
    print("BAD  Long: 3+ minutes apart, but called a duplicate")
for g in d["groups"]:
    assert g["kind"] == g["kinds"][0], g
want_counts = {k: sum(k in v for v in want.values()) for k in dupes.KINDS}
if d["counts"] != want_counts:
    bad += 1
    print("BAD counts", d["counts"], "wanted", want_counts)
fmt = {t["format"] for g in d["groups"] if g["title"] == "Song" for t in g["tracks"]}
assert fmt == {"FLAC", "M4A"}, fmt
print("ALL OK" if not bad else f"{bad} wrong")
sys.exit(1 if bad else 0)
