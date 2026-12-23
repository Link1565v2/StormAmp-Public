"""Plex's paths as this PC sees them (Settings › Folders).

Plex tells StormAmp where a song's file is in *its* world: `D:\\Music\\...` on the same PC,
but `/data/music/...` from a Plex in Docker, or `/volume1/Music/...` from a NAS. StormAmp
needs the folder itself for the things that change files - moving a music video into place,
making an Atmos song stereo, downloads, deleting - so when the paths don't match, those switch
off. Playing still works (the file is passed through from Plex: app.py _relay_part), and what
only reads a file borrows a copy from Plex (plexfile.py).

A prefix pair says "where Plex says /data/music, this PC has M:\\Music". Each path Plex
reports is checked against the pairs, longest first; the first one that matches at a folder
boundary is swapped, and the rest of the path is kept. Anything that matches nothing is left
as it is, so a Plex on the same PC needs no pairs at all.

Both sides may be Windows paths (`M:\\Music`), network paths (`\\\\nas\\Music`, or
`//nas/Music`) or Unix paths (`/data/music`): the separators are compared either
way, and the swapped path comes out in the style of the side it's going to. Matching ignores
case, as Windows and SMB do.
"""
import os
import re

# a path that starts somewhere definite: a drive (M:\...), a network share (\\host\share) or
# a Unix path (/data/...). Checked here rather than with os.path.isabs, which only knows the
# PC's own kind of path - Plex's side may be a Unix path while StormAmp is on Windows.
_DRIVE = re.compile(r"^[A-Za-z]:[\\/]")


def is_abs(p):
    p = (p or "").strip()
    return bool(_DRIVE.match(p)) or p.startswith(("\\\\", "//", "/")) or bool(re.match(r"^[A-Za-z]:$", p))


def unc(p):
    """Is it a network path (\\\\host\\share or //host/share)?"""
    p = (p or "").strip()
    return p.startswith(("\\\\", "//")) and not p.startswith(("///", "\\\\\\"))


def clean(p):
    """A path as typed, tidied: no quotes, no spare space, no trailing separator (a drive or a
    share's root keeps one, since C:\\ and \\\\host\\share\\ are the folder)."""
    p = (p or "").strip().strip('"').strip()
    if not p:
        return ""
    keep = _DRIVE.match(p) and len(p) == 3
    was = p
    p = p.rstrip("\\/") if not keep else p
    if not p and was.startswith("/"):
        return "/"          # (a Unix root: a container whose whole root is the music, audit 2026-11-20)
    return p or ("/" if unc(p) else p)


def _cmp(p):
    """A path in one shape for comparing: separators as /, no trailing /, lower case."""
    p = clean(p).replace("\\", "/")
    p = re.sub(r"(?<!^)/{2,}", "/", p)        # (a network path keeps its leading //)
    return p.rstrip("/").lower() or "/"


def _sep(p):
    """The separator the given side is written with (a Windows or network path: \\)."""
    return "\\" if _DRIVE.match(p or "") or (p or "").startswith("\\\\") or ("\\" in (p or "") and "/" not in (p or "")) else "/"


def pairs_from(saved):
    """The pairs as kept in settings: [{"from", "to"}], the usable ones only."""
    out = []
    for x in saved or []:
        if not isinstance(x, dict):
            continue
        a, b = clean(x.get("from")), clean(x.get("to"))
        if a and b:
            out.append({"from": a, "to": b})
    return out


def local(p, pairs):
    """`p` as this PC sees it: the first pair that matches the start of it, longest first.
    Nothing matching (or no pairs): `p` unchanged."""
    if not p or not pairs:
        return p
    want = _cmp(p)
    for pair in sorted(pairs, key=lambda x: len(_cmp(x["from"])), reverse=True):
        a = _cmp(pair["from"])
        if want != a and not want.startswith(a.rstrip("/") + "/"):
            continue                           # (a folder boundary: /data/music isn't /data/musicvideos)
        rest = clean(p).replace("\\", "/")[len(clean(pair["from"]).replace("\\", "/")):]
        rest = rest.strip("/")
        to = clean(pair["to"])
        if not rest:
            return to
        sep = _sep(to)
        return to.rstrip("\\/") + sep + rest.replace("/", sep)
    return p


def reachable(p, want_dir=None):
    """Is it there from here? (want_dir True: a folder, False: a file, None: either.)"""
    p = clean(p)
    if not p:
        return False
    try:
        if want_dir is True:
            return os.path.isdir(p)
        if want_dir is False:
            return os.path.isfile(p)
        return os.path.exists(p)
    except OSError:                            # (a network path no one can reach can raise)
        return False
