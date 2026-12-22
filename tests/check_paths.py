"""Offline: Plex's paths as this PC sees them (paths.py). Prefix pairs, network paths, the
styles they can be written in, and what doesn't match. Nothing on disk is touched."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import paths as P

bad = []


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


# ---------------------------------------------------------------- what counts as a full path
for p in (r"M:\Music", "M:/Music", r"\\nas\Music", "//nas/Music", "/data/music", "C:\\"):
    is_(f"{p} is a full path", P.is_abs(p), True)
for p in ("Music", r"..\Music", "", None, "music/flac"):
    is_(f"{p!r} isn't a full path", P.is_abs(p), False)
is_("a network path is one", P.unc(r"\\nas\Music"), True)
is_("so is // ", P.unc("//nas/Music"), True)
is_("a drive isn't", P.unc(r"M:\Music"), False)

# ---------------------------------------------------------------- tidying what's typed
is_("quotes and space go", P.clean('  "M:\\Music\\"  '), r"M:\Music")
is_("a trailing slash goes", P.clean("/data/music/"), "/data/music")
is_("a drive keeps its slash", P.clean("C:\\"), "C:\\")

# ---------------------------------------------------------------- Plex in Docker -> this PC
docker = P.pairs_from([{"from": "/data/music", "to": r"M:\Music"}])
is_("a song under it", P.local("/data/music/Deftones/Ohms/01 Ohms.flac", docker), r"M:\Music\Deftones\Ohms\01 Ohms.flac")
is_("the folder itself", P.local("/data/music", docker), r"M:\Music")
is_("a trailing slash", P.local("/data/music/", docker), r"M:\Music")
is_("case is ignored", P.local("/DATA/Music/x.flac", docker), r"M:\Music\x.flac")
is_("a folder boundary, not any old prefix", P.local("/data/musicvideos/x.mp4", docker), "/data/musicvideos/x.mp4")
is_("nothing matching is left alone", P.local("/other/x.flac", docker), "/other/x.flac")

# ---------------------------------------------------------------- network paths, both ways
nas = P.pairs_from([{"from": "/volume1/Music", "to": r"\\nas\Music"}])
is_("to a network path", P.local("/volume1/Music/KISS/Alive!/01.flac", nas),
    r"\\nas\Music\KISS\Alive!\01.flac")
back = P.pairs_from([{"from": r"\\plexbox\Media\Music", "to": "/mnt/music"}])
is_("from a network path", P.local(r"\\plexbox\Media\Music\a\b.flac", back), "/mnt/music/a/b.flac")
is_("written with the other slashes", P.local("//plexbox/Media/Music/a/b.flac", back), "/mnt/music/a/b.flac")
mixed = P.pairs_from([{"from": "//plexbox/Media/Music", "to": "//nas/Music"}])
# (each side keeps the slashes it was written with)
is_("network to network", P.local(r"\\plexbox\Media\Music\a.flac", mixed), "//nas/Music/a.flac")
is_("and with backslashes typed", P.local("//plexbox/Media/Music/a.flac",
    P.pairs_from([{"from": "//plexbox/Media/Music", "to": r"\\nas\Music"}])),
    r"\\nas\Music\a.flac")

# ---------------------------------------------------------------- Windows to Windows
win = P.pairs_from([{"from": r"D:\Media\Music", "to": r"M:\Music"}])
is_("drive to drive", P.local(r"D:\Media\Music\a\b.flac", win), r"M:\Music\a\b.flac")
is_("slashes as Plex sometimes writes them", P.local("D:/Media/Music/a/b.flac", win), r"M:\Music\a\b.flac")

# ---------------------------------------------------------------- the longest pair wins
many = P.pairs_from([{"from": "/data", "to": r"X:\All"},
                     {"from": "/data/music", "to": r"M:\Music"},
                     {"from": "/data/music/live", "to": r"L:\Live"}])
is_("the most exact one", P.local("/data/music/live/a.flac", many), r"L:\Live\a.flac")
is_("the next one down", P.local("/data/music/a.flac", many), r"M:\Music\a.flac")
is_("the widest one", P.local("/data/video/a.mp4", many), r"X:\All\video\a.mp4")

# ---------------------------------------------------------------- what's kept and what isn't
is_("a pair with a side missing is dropped", P.pairs_from([{"from": "/data", "to": ""}, {"from": "", "to": "M:\\"}]), [])
is_("rubbish is dropped", P.pairs_from(["x", None, 3]), [])
is_("no pairs: unchanged", P.local("/data/music/a.flac", []), "/data/music/a.flac")
is_("nothing to map", P.local("", docker), "")

# ---------------------------------------------------------------- reachable, on this PC
here = os.path.dirname(os.path.abspath(__file__))
is_("this folder is there", P.reachable(here, True), True)
is_("this file is there", P.reachable(os.path.abspath(__file__), False), True)
is_("a folder isn't a file", P.reachable(here, False), False)
is_("made-up isn't there", P.reachable(r"Z:\no\such\folder", True), False)
is_("a network path no one answers isn't", P.reachable(r"\\no-such-host-here\share", True), False)

print("paths ok" if not bad else "FAILED:\n" + "\n".join(bad))
sys.exit(1 if bad else 0)
