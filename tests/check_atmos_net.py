"""Dolby Atmos songs made stereo in a network folder (atmosconv.py through netfs.py), on a throwaway share only: see
check_netfs.py for STORMAMP_SMB_TEST and what the share must be. Without it, there's nothing to try."""
import os
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import atmosconv  # noqa: E402
import netfs  # noqa: E402

spec = os.environ.get("STORMAMP_SMB_TEST", "").split()
if not spec:
    print("skipped: no throwaway share to try (STORMAMP_SMB_TEST)")
    sys.exit(0)
bad = []


def check(what, ok, got=""):
    print(("PASS  " if ok else "FAIL  ") + what + ("" if ok else f"  ({got!r})"))
    if not ok:
        bad.append(what)


host, user, pw = spec[:3]
root = netfs.join(host, "Media", "Music")
sep = "\\" if netfs.WINDOWS else "/"
d = tempfile.mkdtemp()
netfs.setup([{"host": host, "user": user, "password": pw}], [{"path": root, "write": True}], os.path.join(d, "work"))


def song(name, freq):
    out = os.path.join(d, name)
    subprocess.run([atmosconv.tool("ffmpeg"), "-v", "error", "-y", "-f", "lavfi", "-i", f"sine={freq}:d=8", "-ac", "6", "-c:a", "eac3",
                    "-b:a", "384k", "-metadata", "title=" + name[4:-4], "-f", "mp4", out], check=True)
    return out


def left(folder):
    return sorted(e.name for e in netfs.scandir(folder))


album = root + sep + "Net Band" + sep + "[2026] Album"
netfs.makedirs(album)
one, two = song("01. One Söng.m4a", 440), song("02. Two.m4a", 550)
a1, a2 = album + sep + "01. One Söng.m4a", album + sep + "02. Two.m4a"
netfs.store(one, a1), netfs.store(two, a2)
orig = open(one, "rb").read()
scans, log = [], []
atmosconv.STEADY = -100000                      # (nothing's still arriving here)
c = atmosconv.Converter(os.path.join(d, "atmos.json"), lambda: [("5", root)], lambda k, f: scans.append((k, f)), lambda: True, log.append, lambda: "match")
hold = root + sep + atmosconv.HOLD
try:
    netfs.setup([{"host": host, "user": user, "password": pw}], [{"path": root, "write": False}])
    r = c.run(full=True)
    check("with the switch off nothing's changed", left(album) == ["01. One Söng.m4a", "02. Two.m4a"] and not r["done"], (left(album), r))
    netfs.setup([{"host": host, "user": user, "password": pw}], [{"path": root, "write": True}])

    # the computer goes away once the first song's done
    real, n = atmosconv.convert, []

    def dying(*a, **k):
        if n:
            raise netfs.NetError("Couldn't reach it", "away")
        n.append(1)
        return real(*a, **k)
    atmosconv.convert = dying
    before = c.state["scanned"]
    r = c.run(full=True)
    atmosconv.convert = real
    check("cut off part way: what's done is done, the rest isn't called failed", (len(r["done"]), r["failed"], r["cut"]) == (1, [], "Couldn't reach it"), r)
    check("and it's looked at again next time", c.state["scanned"] == before and c.busy is None)
    check("the album has each song once", sorted(x[:2] + x[-4:] for x in left(album)) in (["01flac", "02.m4a"], ["01.m4a", "02flac"]), left(album))
    r = c.run(full=True)
    check("the next look does the rest", (len(r["done"]), r["cut"]) == (1, None) and left(album) == ["01. One Söng.flac", "02. Two.flac"], (r, left(album)))
    with netfs.near(album + sep + "01. One Söng.flac") as p:
        got = atmosconv.probe(p)
    check("a stereo FLAC with its title", (got["codec"], got["channels"], got["title"]) == ("flac", 2, "One Söng"), got)
    check("Plex is asked to look at its folder", scans == [("5", album)] * 2, scans)
    held = hold + sep + "Net Band" + sep + "[2026] Album"
    check("the originals are kept", left(held) == ["01. One Söng.m4a", "02. Two.m4a"], left(held))
    if hasattr(c, "put_back"):
        back = c.put_back(next(k["path"] for k in c.kept() if "One" in k["path"]))
        with netfs.near(back) as p:
            check("Put Back brings the very same file back", open(p, "rb").read() == orig and left(album) == ["01. One Söng.m4a", "02. Two.flac"], left(album))
    c.purge(now=__import__("time").time() + 40 * 86400)
    check("and what's kept goes after its 30 days", left(held) == [], left(held))
    if not netfs.WINDOWS:
        check("no copies are left here", os.listdir(os.path.join(d, "work")) == [])
finally:
    netfs.setup([{"host": host, "user": user, "password": pw}], [{"path": root, "write": True}])
    tops = [p for p in (root + sep + "Net Band", hold) if netfs.isdir(p)]      # (only what this made: the share is a throwaway)
    for top in tops:
        for p, dirs, files in list(netfs.walk(top))[::-1]:
            for f in files:
                netfs.remove(p + sep + f)
            (os.rmdir(p) if netfs.WINDOWS else netfs._run(p, lambda smb, kw: smb.rmdir(netfs._unc(p), **kw)))
print(f"\n{len(bad)} failed" if bad else "\nall passed")
sys.exit(1 if bad else 0)
