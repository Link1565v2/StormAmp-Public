"""Settings › Folders › Network Folder (netfolder.py): finding, signing in, linking, the switch. With a throwaway share to
try (check_netfs.py: STORMAMP_SMB_TEST) it's real throughout; without, against a made-up computer."""
import json
import os
import re
import sys
import types

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import dpapi  # noqa: E402
import netfolder  # noqa: E402
import netfs  # noqa: E402
import paths  # noqa: E402

if os.name != "nt":
    import tempfile
    dpapi.use_folder(tempfile.mkdtemp())
bad = []


def check(what, ok, got=""):
    print(("PASS  " if ok else "FAIL  ") + what + ("" if ok else f"  ({got!r})"))
    if not ok:
        bad.append(what)


class ApiError(Exception):
    def __init__(self, status, msg):
        super().__init__(msg)
        self.status = status


spec = os.environ.get("STORMAMP_SMB_TEST", "").split()
host, user, pw, ruser, rpw = spec or ["nas", "tester", "t3st-Pass", "reader", "r3ad-Pass"]
SONGS = [f"Band {i}/Album/0{i}. Song.flac" for i in range(1, 7)]
FILES = {("Media", "Music", *s.split("/")) for s in SONGS}
if not spec:
    class Fake:
        """The throwaway share's stand-in."""
        def __init__(self, h, u="", p=""):
            if not netfs.HOST.fullmatch(h or ""):
                raise netfs.NetError("Type the computer's name")
            self.host, self.login = h, types.SimpleNamespace(user=u, password=p)

        def sign_in(self):
            if {user: pw, ruser: rpw}.get(self.login.user) != self.login.password:
                raise netfs.NetError(f"{self.host} didn't take that username and password", "signin")

        def shares(self):
            return ["Media", "Other"]

        def path(self, parts):
            return netfs.join(self.host, *netfs.check_parts(parts))

        def folders(self, parts):
            n = len(parts)
            got = sorted({f[n] for f in FILES if f[:n] == tuple(parts) and len(f) > n + 1})
            if not got and parts != ["Other"]:
                raise netfs.NetError("That folder isn't there", "missing")
            return got

        def has(self, p):
            return tuple(re.split(r"[\\/]+", p.strip("\\/"))[1:]) in FILES

        def try_write(self, p):
            if self.login.user == ruser:
                raise netfs.NetError("reads but not changes", "denied")

        def close(self):
            pass
    netfs.Visit = Fake
    netfs.seen = lambda p: bool(netfs.ours(p))

settings = {"folders": {"pathMap": [{"from": "D:\\Else", "to": "/else"}, {"from": "l:/music/", "to": "/old"}], "snapshots": None}}
PLEX = "L:\\Music"
app = types.SimpleNamespace(ApiError=ApiError, auth=types.SimpleNamespace(settings=settings, save_setting=lambda k, v: settings.__setitem__(k, v)))
app.library = lambda: types.SimpleNamespace(tracks=[{"file": PLEX + "\\" + s.replace("/", "\\")} for s in SONGS] + [{"file": "L:\\MusicOther\\x.flac"}, {"file": None}])
app.map_path = lambda p: paths.local(p, paths.pairs_from((settings.get("folders") or {}).get("pathMap")))
app.music_folders = lambda: [{"key": "5", "name": "Music", "plex": PLEX, "path": app.map_path(PLEX), "seen": netfs.seen(app.map_path(PLEX)), "ok": False}]
app.video_folder = lambda: {"plex": "", "path": "", "seen": False}
app.plex_config = lambda: {"url": "http://192.168.7.4:32400"}
app.tidarr_cfg = lambda: {"url": "https://tidarr.example.com"}
app.lan_addresses = lambda: ["172.24.0.2"]
n = netfolder.NetFolders(app, None)


def do(**b):
    try:
        return n.do(b)
    except ApiError as e:
        return f"{e.status} {e}"


made = []
if spec:                                        # (the songs, as empty files, on the throwaway share)
    netfs.setup([{"host": host, "user": user, "password": pw}], [{"path": netfs.join(host, "Media"), "write": True}])
    for f in FILES:
        p = netfs.join(host, *f)
        netfs.makedirs(p.rsplit("/", 1)[0])
        with netfs._open(p, "wb") as x:
            x.write(b"x")
        made.append(p)
    netfs.setup([], [])
try:
    check("the networks looked through are Plex's too, not only Docker's own", (n.near_by()[0], [str(x) for x in n.near_by()[1]]) ==
          (["192.168.7.4", "tidarr.example.com"], ["192.168.7.0/24", "172.24.0.0/24"]), n.near_by())
    check("a song in a folder with a longer name isn't one of this one's", sorted("/".join(s) for s in n.samples(PLEX)) == sorted(SONGS), n.samples(PLEX))
    r = do(do="connect", host=host, user=user, password="no")
    check("a wrong password is said", "409" in r and "didn't take" in r, r)
    check("nothing's kept of it", "netFolders" not in settings and not n.visits)
    check("nor can it be browsed with", "Connect again" in do(do="folders", host=host, parts=["Media"]))
    r = do(do="connect", host=host, user=user, password=pw)
    check("signed in: its shares", [s for s in r["shares"] if s != "Open"] == ["Media", "Other"], r)
    check("and the music's found by itself, a folder down", r["found"] == [{"plex": PLEX, "parts": ["Media", "Music"], "hits": 6, "of": 6}], r["found"])
    check("still nothing saved", "netFolders" not in settings)
    check("browsing", "Music" in do(do="folders", host=host, parts=["Media"])["folders"])
    for parts in ([".."], ["Media", "..", "x"], "x", None):
        r = do(do="check", host=host, parts=parts, plex=PLEX)
        check(f"not to {parts!r}", isinstance(r, str) and r.startswith("409"), r)
    r = do(do="link", host=host, parts=["Media"], plex=PLEX)
    check("the wrong folder isn't taken", "None of the songs" in r and "netFolders" not in settings, r)
    check("nor one Plex hasn't got", "409" in do(do="link", host=host, parts=["Media", "Music"], plex="Z:\\"))
    r = do(do="link", host=host, parts=["Media", "Music"], plex=PLEX)
    root = netfs.join(host, "Media", "Music")
    check("the right one is: the switch off to begin with", r["targets"][0]["net"] == {"host": host, "write": False, "trouble": ""} and r["targets"][0]["seen"], r)
    check("the pair's changed, the others left", settings["folders"]["pathMap"] == [{"from": "D:\\Else", "to": "/else"}, {"from": PLEX, "to": root}], settings["folders"])
    check("the password isn't kept as it is, nor given back", pw not in json.dumps(settings) and pw not in json.dumps(n.status()) and "key" not in json.dumps(n.status()["logins"]), "")
    check("a song's path goes there", app.map_path(PLEX + "\\Band 1\\x.flac") == root + root[0] + "Band 1" + root[0] + "x.flac", app.map_path(PLEX + "\\Band 1\\x.flac"))
    check("its files may not be changed", netfs.may_change(root + "/x") is False)
    r = do(do="connect", host=host, user=user, password="")
    check("the saved password's used when none is typed", isinstance(r, dict), r)
    r = do(do="connect", host=host, user=ruser, password="")
    check("but not for another account", isinstance(r, str), r)
    r = do(do="connect", host="other-pc.invalid", user=user, password="")
    check("nor another computer", isinstance(r, str), r)
    r = do(do="write", plex=PLEX, on=True)
    check("the switch, once a small file could be made there", r["targets"][0]["net"]["write"] is True and netfs.may_change(root + "/x"), r)
    do(do="connect", host=host, user=ruser, password=rpw)
    r = do(do="link", host=host, parts=["Media", "Music"], plex=PLEX)
    check("linked again as someone else: off again", r["targets"][0]["net"]["write"] is False, r)
    r = do(do="write", plex=PLEX, on=True)
    check("an account that may only read: said, and it stays off", isinstance(r, str) and "chang" in r and n.targets()[0]["net"]["write"] is False, r)
    n2 = netfolder.NetFolders(app, None)
    netfs.setup([], [])
    n2.load()
    check("after a restart it's there", n2.targets()[0]["seen"] and n2.targets()[0]["net"]["write"] is False, n2.targets())
    r = do(do="forget", plex=PLEX)
    check("disconnected: the sign-in and the pair are gone", settings["netFolders"] is None and settings["folders"]["pathMap"] == [{"from": "D:\\Else", "to": "/else"}] and r["targets"][0]["net"] is None, settings)
    check("anything else is refused", do(do="rm").startswith("400"))
finally:
    if made:
        netfs.setup([{"host": host, "user": user, "password": pw}], [{"path": netfs.join(host, "Media"), "write": True}])
        for p in made:
            netfs.remove(p)
            for q in (p.rsplit("/", 1)[0], p.rsplit("/", 2)[0]):
                netfs._run(q, lambda smb, kw: smb.rmdir(netfs._unc(q), **kw))
print(f"\n{len(bad)} failed" if bad else "\nall passed")
sys.exit(1 if bad else 0)
