"""Install on Android TV (tvinstall.py, 27 Dec 2026), with a stand-in adb (no real device, no network):
- the owner-only routes; finding boxes from `adb mdns services`
- waiting while the box asks "Allow USB debugging?", then installing, the appops for self-update, opening it
- a phone refused (nothing installed); a downgrade and a different key said plainly
- addresses checked; pairing codes checked; its own adb server port (5038)
"""
import os
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import _isolate  # noqa: F401,E402  (keeps the real data folder out of it)
import tvinstall  # noqa: E402

FAKE = r'''
import json, os, sys
d = os.environ["FAKE_ADB_DIR"]
a = sys.argv[1:]
log = os.path.join(d, "calls.txt")
with open(log, "a", encoding="utf-8") as f:
    f.write(json.dumps([os.environ.get("ANDROID_ADB_SERVER_PORT")] + a) + "\n")
mode = open(os.path.join(d, "mode.txt")).read().strip()
n = sum(1 for _ in open(log))
if a[:1] == ["version"]:
    print("Android Debug Bridge version 1.0.41\nVersion 37.0.1-test"); sys.exit(0)
if a[:2] == ["mdns", "services"]:
    print("List of discovered mdns services\nadb-AAA111-x1\t_adb._tcp\t10.1.1.5:5555\nadb-BBB-y\t_adb-tls-pairing._tcp\t10.1.1.6:41000")
    sys.exit(0)
if a[:1] == ["connect"]:
    print("connected to " + a[1]); sys.exit(0)
if a[:1] == ["pair"]:
    print("Successfully paired to " + a[1]); sys.exit(0)
if "get-state" in a:
    c = os.path.join(d, "states.txt")
    k = int(open(c).read()) if os.path.exists(c) else 0
    open(c, "w").write(str(k + 1))
    if k < 2:
        print("error: device unauthorized.", file=sys.stderr); sys.exit(1)
    print("device"); sys.exit(0)
if "shell" in a:
    cmd = a[a.index("shell") + 1]
    if cmd == "getprop ro.product.model": print("PHONE1" if mode == "phone" else "BOX9")
    elif cmd == "getprop ro.build.characteristics": print("nosdcard" if mode == "phone" else "tv")
    elif cmd == "pm list features": print("feature:android.hardware.touchscreen" if mode == "phone" else "feature:android.software.leanback")
    elif cmd.startswith("dumpsys package"): print("    versionName=1.2.3")
    sys.exit(0)
if "install" in a:
    if mode == "downgrade": print("Failure [INSTALL_FAILED_VERSION_DOWNGRADE]"); sys.exit(1)
    if mode == "key": print("Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: signatures do not match]"); sys.exit(1)
    print("Performing Streamed Install\nSuccess"); sys.exit(0)
sys.exit(0)
'''


def main():
    fails = []
    ok = lambda c, what: c or fails.append(what)

    import app
    owner_only = {r[2]: (len(r) > 3 and r[3]) for r in app.API_ROUTES}
    ok(owner_only.get("_api_tvinstall") and owner_only.get("_api_tvinstall_do"), "the TV install routes are owner-only")

    d = tempfile.mkdtemp(prefix="tvi-")
    py = os.path.join(d, "fakeadb.py")
    open(py, "w", encoding="utf-8").write(FAKE)
    if os.name == "nt":
        exe = os.path.join(d, "adb.cmd")
        open(exe, "w").write(f'@"{sys.executable}" "{py}" %*\n')
    else:
        exe = os.path.join(d, "adb")
        open(exe, "w").write(f'#!/bin/sh\nexec "{sys.executable}" "{py}" "$@"\n')
        os.chmod(exe, 0o755)
    os.environ["FAKE_ADB_DIR"] = d
    apk = os.path.join(d, "StormAmp.apk")
    open(apk, "wb").write(b"PK fake")

    def fresh(mode):
        open(os.path.join(d, "mode.txt"), "w").write(mode)
        for f in ("calls.txt", "states.txt"):
            try:
                os.remove(os.path.join(d, f))
            except OSError:
                pass
        return tvinstall.TvInstall(os.path.join(d, "data"), apk, lambda: exe)

    def wait(t, seen=None):
        end = time.time() + 60
        while t.busy and time.time() < end:
            if seen is not None:
                seen.add(t.state["phase"])
            time.sleep(0.05)
        return t.state

    calls = lambda: [__import__("json").loads(x) for x in open(os.path.join(d, "calls.txt"), encoding="utf-8")]

    t = fresh("tv")
    i = t.info()
    ok(i["adb"] == exe and i["adbFrom"] == "chosen" and i["version"] == "37.0.1-test", f"uses the chosen adb: {i}")
    t.find()
    wait(t)
    f = t.info()["found"]
    ok([x["kind"] for x in f] == ["classic", "pair"] and f[0]["host"] == "10.1.1.5" and f[0]["port"] == 5555, f"found: {f}")

    t = fresh("tv")
    seen = set()
    t.install("10.1.1.5", 5555)
    st = wait(t, seen)
    ok(st["phase"] == "done" and st["installed"] == "1.2.3" and st["device"] == "BOX9", f"installed on a TV: {st}")
    ok("allow" in seen, f"said to allow it on the TV while unauthorized: {seen}")
    c = calls()
    ok(all(x[0] == "5038" for x in c), "every adb call on its own server port, 5038")
    ok(any(x[1:] == ["-s", "10.1.1.5:5555", "install", "-r", apk] for x in c), "adb install -r with the server's APK")
    ok(sum(1 for x in c if "shell" in x and "REQUEST_INSTALL_PACKAGES" in x[-1]) == 2, "appops for self-update, twice")
    ok(any("shell" in x and x[-1].startswith("monkey -p io.github.stormamp") for x in c), "opened on the TV")
    ok(c[-1][1:] == ["kill-server"], "its adb server stopped afterwards")

    t = fresh("phone")
    t.install("10.1.1.7", None)
    st = wait(t)
    ok(st["phase"] == "error" and "isn't an Android TV" in st["error"], f"a phone refused: {st}")
    ok(not any("install" in x for x in calls()), "nothing installed on a phone")

    for mode, words in (("downgrade", "newer StormAmp"), ("key", "different key")):
        t = fresh(mode)
        t.install("10.1.1.5", "5555")
        st = wait(t)
        ok(st["phase"] == "error" and words in st["error"], f"{mode}: {st}")

    t = fresh("tv")
    for host, port in (("-s", 5555), ("a b", 5555), ("", 5555), ("10.0.0.1", 70000), ("10.0.0.1", "x")):
        try:
            t.install(host, port)
            fails.append(f"accepted {host!r}:{port!r}")
        except tvinstall.TvInstallError:
            pass
    for code in ("12345", "abcdef", ""):
        try:
            t.pair("10.1.1.6", 41000, code)
            fails.append(f"accepted code {code!r}")
        except tvinstall.TvInstallError:
            pass
    t.pair("10.1.1.6", 41000, "123 456")
    st = wait(t)
    ok(st["phase"] == "paired" and any(x[1:] == ["pair", "10.1.1.6:41000", "123456"] for x in calls()), f"paired: {st}")
    ok(tvinstall.TvInstall._hp("fe80::1", 5555) == "[fe80::1]:5555", "IPv6 in brackets")

    t2 = tvinstall.TvInstall(os.path.join(d, "data"), os.path.join(d, "none.apk"), lambda: exe)
    try:
        t2.install("10.1.1.5", 5555)
        fails.append("installed with no APK published")
    except tvinstall.TvInstallError as e:
        ok(e.status == 409, "no APK: 409")

    t3 = tvinstall.TvInstall(os.path.join(d, "data"), apk, lambda: os.path.join(d, "missing", "adb"))
    ok(t3.adb() == (None, "chosen-missing"), "a chosen adb that's gone isn't swapped for another unasked")

    if fails:
        print("FAIL:\n  " + "\n  ".join(map(str, fails)))
        sys.exit(1)
    print("ok: tvinstall")


if __name__ == "__main__":
    main()
