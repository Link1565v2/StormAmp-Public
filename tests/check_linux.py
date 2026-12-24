"""What the server does differently on Linux (docker/README.md), on made-up files: the dashboard's figures, Plex's
own token, the secrets' key file, Server Updates, Pay Back on Tidal, and YouTube sign-ins over plain http. Runs on
Windows (with Linux's answers stood in) and on Linux itself.

    python tests/run_all.py linux
"""
import os
import shutil
import sys
import tempfile

sys.path.append(os.path.dirname(os.path.abspath(__file__)))    # (the installer's own Python doesn't look there by itself)
import _isolate  # noqa: E402,F401
sys.path.insert(0, _isolate.ROOT)
import app  # noqa: E402
import dashboard  # noqa: E402
import keyfile  # noqa: E402
import plex  # noqa: E402
import tidalmirror  # noqa: E402
import updates  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


def put(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


T = tempfile.mkdtemp(prefix="stormamp-linux-")
try:
    # ---- memory: the machine's, or the container's limit
    proc, cg = os.path.join(T, "proc"), os.path.join(T, "cg")
    put(os.path.join(proc, "meminfo"), "MemTotal:       8000 kB\nMemFree:        1000 kB\nMemAvailable:   5000 kB\n")
    put(os.path.join(proc, "self", "status"), "Name:\tpython\nVmRSS:\t     300 kB\n")
    m = dashboard._linux_memory(proc, cg)
    check("memory: the machine's, and StormAmp's own", m == {"total": 8000 * 1024, "used": 3000 * 1024, "stormamp": 300 * 1024}, m)
    put(os.path.join(cg, "memory.max"), "max\n")
    put(os.path.join(cg, "memory.current"), "2048000\n")
    check("...no limit on the container: still the machine's", dashboard._linux_memory(proc, cg)["total"] == 8000 * 1024)
    put(os.path.join(cg, "memory.max"), "4096000\n")
    put(os.path.join(cg, "memory.stat"), "anon 5\ninactive_file 48000\n")
    m = dashboard._linux_memory(proc, cg)
    check("...a limit: that, less files it could let go of", (m["total"], m["used"]) == (4096000, 2000000), m)
    check("...none to read: None, not an error", dashboard._linux_memory(os.path.join(T, "no")) is None)
    d = dashboard._mounts([("StormAmp", T), ("Snapshots", T), ("Backups", os.path.join(T, "gone")), ("Music", None)])
    check("disks: each once, with everything on it", len(d) == 1 and d[0]["what"] == ["StormAmp", "Snapshots"] and d[0]["total"] > 0, d)
    if sys.platform.startswith("linux"):
        c, m = dashboard.cpu_percent(), dashboard.memory()
        check("on this Linux machine: real figures", c is not None and 0 <= c <= 100 and m["total"] > m["used"] > 0 and m["stormamp"] > 0, (c, m))

    # ---- Plex's token, from its own settings file
    for k in ("STORMAMP_DOCKER", "STORMAMP_PLEX_URL"):
        os.environ.pop(k, None)
    os.environ["STORMAMP_PLEX_DATA"] = os.path.join(T, "plexdata")

    def token():
        try:
            return plex._linux_token()
        except OSError:
            return None
    check("no Plex here: none", token() is None)
    pf = os.path.join(T, "plexdata", "Plex Media Server", "Preferences.xml")
    put(pf, '<?xml version="1.0"?>\n<Preferences FriendlyName="x"/>')
    check("Plex not signed in: none", token() is None)
    put(pf, '<?xml version="1.0"?>\n<Preferences NotPlexOnlineToken="no" PlexOnlineToken="made-up" FriendlyName="x"/>')
    check("Plex signed in: its token", token() == "made-up")
    os.environ["STORMAMP_DOCKER"] = "1"
    check("in Docker without Plex's address: none, so setup is offered", token() is None)
    os.environ["STORMAMP_PLEX_URL"] = "http://192.0.2.1:32400"
    check("...with it: its token", token() == "made-up")

    # ---- the key file
    k1 = os.path.join(T, "k1")
    os.makedirs(k1)
    keyfile.use_folder(k1)
    s = keyfile.protect("made-up secret")
    check("a secret kept and read back, not in the clear", keyfile.unprotect(s) == "made-up secret" and "made-up" not in str(s))
    os.rename(os.path.join(k1, "secret.key"), os.path.join(T, "old.key"))
    keyfile._key.clear()                # (as a server started again: it reads the key once)
    try:
        keyfile.unprotect(s)
        check("another key: refused", False)
    except OSError:
        check("another key: refused", True)

    # ---- Server Updates: told of, never fetched
    data = os.path.join(T, "data")
    os.makedirs(data)
    real = updates.HOW
    updates.HOW = {"docker": True, "text": "x", "commands": ["y"]}
    try:
        cls = next(c for c in vars(updates).values() if isinstance(c, type) and hasattr(c, "why_no_install"))
        u = cls.__new__(cls)
        try:
            u.download()
            check("the Windows installer is never fetched on Linux", False)
        except updates.UpdateError as e:
            check("the Windows installer is never fetched on Linux", "Linux" in str(e) or "Docker" in str(e), e)
    finally:
        updates.HOW = real
    check("on Windows Server Updates is as it was", (updates.HOW is None) == (os.name == "nt"))

    # ---- Pay Back on Tidal: only on a Windows server
    was = tidalmirror.SUPPORTED
    tidalmirror.SUPPORTED = False
    try:
        mi = tidalmirror.Mirror(data, lambda *a: (None, None))
        mi.set_on(True)
        check("Pay Back on Tidal can't be turned on there", mi.on is False and mi.status()["supported"] is False)
    finally:
        tidalmirror.SUPPORTED = was

    # ---- YouTube sign-ins over plain http: the owner's choice, and only from home
    class H:
        headers = {}
        client_address = ("192.168.1.5", 1)
        proxied = False

        def _via_proxy(self):
            return self.proxied
    h, ok = H(), app.Handler._plain_http_ok
    real_f = app.ytm_plain_http
    try:
        check("Windows never offers it", (real_f() is None) == (os.name == "nt"))
        app.ytm_plain_http = lambda: None
        check("not offered: refused", not ok(h))
        app.ytm_plain_http = lambda: {"on": False}
        check("off: refused", not ok(h))
        app.ytm_plain_http = lambda: {"on": True}
        check("on, from home: taken", ok(h))
        h.client_address = ("8.8.8.8", 1)
        check("on, from the internet: refused", not ok(h))
        h.client_address, h.headers = ("192.168.1.5", 1), {"X-Forwarded-For": "8.8.8.8"}
        check("on, through some proxy at home: refused", not ok(h))
        h.headers, h.proxied = {}, True
        check("on, through the proxy set up here: refused", not ok(h))
    finally:
        app.ytm_plain_http = real_f
finally:
    shutil.rmtree(T, ignore_errors=True)

print("All passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
