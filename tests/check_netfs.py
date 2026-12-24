"""Network folders (netfs.py). Without a share to try, only what can be told on its own; with one made for it:

    STORMAMP_SMB_TEST="host user password reader-user reader-password" python tests/check_netfs.py

The share must be a throwaway one called Media (with folders Music and Films in it), beside Other, Open (guests allowed)
and hidden$; "reader" may read but not write. This writes to it and deletes what it wrote. Never a real music folder.
"""
import os
import struct
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import netfs  # noqa: E402

bad = []


def check(what, ok, got=""):
    print(("PASS  " if ok else "FAIL  ") + what + ("" if ok else f"  ({got!r})"))
    if not ok:
        bad.append(what)


def refused(fn, kind=None):
    try:
        fn()
    except netfs.NetError as e:
        return kind is None or e.kind == kind or f"{e.kind}: {e}"
    except Exception as e:
        return f"{type(e).__name__}: {e}"
    return "it went through"


# ---- names from the page
for parts in (["Media", ".."], ["Media", "a/b"], ["Media", "a\\b"], ["."], [""], "Media", [1], ["x\0"]):
    check(f"a folder can't be named {parts!r}", refused(lambda: netfs.check_parts(parts)) is True, refused(lambda: netfs.check_parts(parts)))
check("an ordinary one can", netfs.check_parts(["Media", "Rock & Roll (90's)"]) == ["Media", "Rock & Roll (90's)"])
for h in ("a b", "nas/x", "\\\\nas", "", "-x", "nas:445"):
    check(f"a computer can't be called {h!r}", refused(lambda: netfs.Visit(h)) is True)

# ---- the share list's answer, made by hand as a server would
def nd(s):
    b = (s + "\0").encode("utf-16-le")
    return struct.pack("<III", len(b) // 2, 0, len(b) // 2) + b + b"\0" * (-len(b) % 4)


stub = struct.pack("<IIIII", 1, 1, 2, 2, 3) + struct.pack("<I", 2) + struct.pack("<IIIIII", 4, 0, 5, 6, 0x80000003, 0) + nd("Music") + nd("a remark") + nd("IPC$")
check("a share list is read", netfs._shares_in(stub) == [("Music", 0), ("IPC$", 0x80000003)], netfs._shares_in(stub))


class Pipe:
    def __init__(self, bits):
        self.bits = bits

    def read(self, n):
        return self.bits.pop(0) if self.bits else b""


def frag(body, flags):
    b = struct.pack("<IHH", 0, 0, 0) + body
    return struct.pack("<BBBBIHHI", 5, 0, 2, flags, 0x10, 16 + len(b), 0, 2) + b


whole = frag(stub[:30], 1) + frag(stub[30:], 2)
check("in pieces, cut anywhere", netfs._read_pdu(Pipe([whole[:7], whole[7:60], whole[60:]])) == (2, stub))
check("an answer cut short is said", isinstance(refused(lambda: netfs._read_pdu(Pipe([whole[:40]]))), str))

# ---- what may be changed
netfs.setup([], [{"path": r"\\nas\Music", "write": False}, {"path": "//nas/Films", "write": True}])
check("a folder without the switch may not be changed", netfs.may_change("//NAS/music/x.flac") is False)
check("one beside it with a longer name isn't it", netfs.ours("//nas/Music2/x") is None)
check("one with it may", netfs.may_change(r"\\nas\Films\x") is True)
check("a folder of this machine's own isn't in question", netfs.may_change(__file__) is True)
for name, fn in (("made", lambda: netfs.makedirs("//nas/Music/a")), ("renamed", lambda: netfs.rename("//nas/Music/a", "//nas/Music/b")),
                 ("moved out", lambda: netfs.rename("//nas/Music/a", "//nas/Films/b")),
                 ("removed", lambda: netfs.remove("//nas/Music/a")), ("written", lambda: netfs.store(__file__, "//nas/Music/a"))):
    check(f"nothing is {name} there", refused(fn, "off") is True, refused(fn, "off"))

# ---- os's own, for a local path
with tempfile.TemporaryDirectory() as d:
    a, b = os.path.join(d, "a.txt"), os.path.join(d, "b.txt")
    open(a, "w").write("a")
    open(b, "w").write("b")
    check("a local file is never renamed over another", refused(lambda: netfs.rename(a, b)).startswith("FileExistsError") and open(b).read() == "b")
    with netfs.near(a) as n:
        check("a local file is used where it is", n == a)
    check("a local walk is os's", [x[2] for x in netfs.walk(d)] == [["a.txt", "b.txt"]])

# ---- a real (throwaway) share
spec = os.environ.get("STORMAMP_SMB_TEST", "").split()
if spec:
    host, user, pw, ruser, rpw = spec
    v = netfs.Visit(host, user, "wrong-one")
    check("a wrong password is refused, and said so", refused(v.sign_in, "signin") is True, refused(v.sign_in, "signin"))
    v = netfs.Visit(host, user, pw)
    v.sign_in()
    print("      shares:", v.shares())
    check("its shares are listed, the hidden ones left out", [s for s in v.shares() if s != "Open"] == ["Media", "Other"], v.shares())
    check("and the folders in one", v.folders(["Media"]) == ["Films", "Music"], v.folders(["Media"]))
    check("a folder that isn't there is said", refused(lambda: v.folders(["Media", "Nope"]), "missing") is True, refused(lambda: v.folders(["Media", "Nope"])))
    check("a share that isn't there is said", refused(lambda: v.folders(["Nope"]), "missing") is True, refused(lambda: v.folders(["Nope"])))
    root = v.path(["Media", "Music"])
    v.try_write(root)
    r = netfs.Visit(host, ruser, rpw)
    r.sign_in()
    check("an account that may only read is told so", refused(lambda: r.try_write(root), "denied") is True, refused(lambda: r.try_write(root)))
    if not netfs.WINDOWS:
        check("a name's asked for", refused(netfs.Visit(host).sign_in, "signin") is True)
        g = netfs.Visit(host, "nobody-here", "x")
        said = refused(lambda: (g.sign_in(), g.folders(["Open"])), "signin")
        check("let in only as a guest: refused, and said", said is True, said)
        g.close()
    t0 = time.time()
    far = netfs.Visit("192.0.2.1", user, pw)
    check("a computer that isn't there is said, soon", refused(far.sign_in, "away") is True and time.time() - t0 < 30, (refused(far.sign_in), time.time() - t0))
    login = [{"host": host, "user": user, "password": pw}]
    netfs.setup(login, [{"path": root, "write": False}])
    check("it's seen", netfs.seen(root) and netfs.trouble(root) == "", netfs.trouble(root))
    album = netfs.join(host, "Media", "Music", "Bändname", "Al’bum")
    check("nothing's made with the switch off", refused(lambda: netfs.makedirs(album), "off") is True and not netfs.exists(album))
    netfs.setup(login, [{"path": root, "write": True}])
    netfs.makedirs(album)
    sep = "\\" if netfs.WINDOWS else "/"
    f = album + sep + "01. Sóng.bin"
    data = os.urandom(3 * 1024 * 1024 + 17)
    with tempfile.TemporaryDirectory() as d:
        loc = os.path.join(d, "x.bin")
        open(loc, "wb").write(data)
        netfs.store(loc, f)
        check("a file is put there", netfs.isfile(f) and abs(netfs.getmtime(f) - time.time()) < 120)
        check("never over one that's there", isinstance(refused(lambda: netfs.store(loc, f)), str), refused(lambda: netfs.store(loc, f)))
        check("nor leaving its part behind", [e.name for e in netfs.scandir(album)] == ["01. Sóng.bin"], [e.name for e in netfs.scandir(album)])
        with netfs.near(f) as n:
            check("and read back the same", open(n, "rb").read() == data)
        if not netfs.WINDOWS:
            check("the copy's gone afterwards", not os.path.exists(n))
        head, tail = netfs.ends(f, 1000)
        check("its two ends are read", (head, tail) == (data[:1000], data[-1000:]))
        netfs.rename(f, f + "2")
        check("renamed", netfs.isfile(f + "2") and not netfs.exists(f))
    got = [(p.replace("\\", "/").split("/Media/")[1], dirs, files) for p, dirs, files in netfs.walk(root)]
    check("walked", got == [("Music", ["Bändname"], []), ("Music/Bändname", ["Al’bum"], []), ("Music/Bändname/Al’bum", [], ["01. Sóng.bin2"])], got)
    netfs.remove(f + "2")
    if not netfs.WINDOWS:
        import smbclient
        for p in (album, album.rsplit("/", 1)[0]):
            netfs._run(p, lambda smb, kw: smb.rmdir(netfs._unc(p), **kw))
    netfs.setup([{"host": host, "user": user, "password": "changed"}], [{"path": root, "write": True}])
    check("after a password change it's not seen, and why is said", not netfs.seen(root) and "didn't take" in netfs.trouble(root), netfs.trouble(root))
    check("asking whether a file's there then is an error, never 'no'", refused(lambda: netfs.exists(root), "signin") is True)
    v.close(), r.close()

print(f"\n{len(bad)} failed" if bad else "\nall passed")
sys.exit(1 if bad else 0)
