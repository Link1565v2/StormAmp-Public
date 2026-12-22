r"""The watch app's rules (android/wear, audit 2026-11-27, M24): its plain JVM tests, run on this PC.

Stand-ins only: no watch, no phone, no network. `gradlew --offline :wear:testDebugUnitTest` runs the tests in
android/wear/src/test (StoreRulesTest, WatchUpdateRulesTest, AccountRulesTest, PlayerRulesTest: what the watch
keeps and removes, update versions and the APK's hash, the home address's proof and Sign Out's addresses, the
phone's position and queue, Repeat, the bezel's volume steps, covers' ids), and each test's result is said here.

Then that the other sides still do what those tests take for granted: the phone's cover ids (WearLibrary.thumbId,
WearLink's art id), the phone's queue window (WearLink.queueJson) and the server's home proof (auth.py).

With no Android Studio Java on this PC it fails, unless STORMAMP_ALLOW_NO_JAVA=1 (as check_shuffle.py).
"""
import glob
import os
import subprocess
import sys
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ANDROID = os.path.join(ROOT, "android")
RESULTS = os.path.join(ANDROID, "wear", "build", "test-results", "testDebugUnitTest")
PHONE = os.path.join(ANDROID, "app", "src", "main", "java", "io", "github", "stormamp")
# (each must have run: with "any tests at all" a class that stopped being compiled, or was all skipped, still passed)
CLASSES = ["StoreRulesTest", "WatchUpdateRulesTest", "AccountRulesTest", "PlayerRulesTest"]

fails = []


def check(ok, what):
    print(("PASS  " if ok else "FAIL  ") + what)
    if not ok:
        fails.append(what)


def read(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read()
    except OSError:
        return ""


def java_home():
    java = os.environ.get("JAVA_HOME") or ""
    if not java or not os.path.exists(os.path.join(java, "bin", "java.exe" if os.name == "nt" else "java")):
        java = next((d for d in [r"C:\Program Files\Android\Android Studio\jbr"] if os.path.exists(os.path.join(d, "bin", "java.exe"))), "")
    return java


def jvm_tests():
    java = java_home()
    gradlew = os.path.join(ANDROID, "gradlew.bat" if os.name == "nt" else "gradlew")
    if not java or not os.path.exists(gradlew):
        if os.environ.get("STORMAMP_ALLOW_NO_JAVA") == "1":
            print("SKIP  no Android Studio Java here: the watch app's tests not run (STORMAMP_ALLOW_NO_JAVA=1)")
            return
        check(False, "no Android Studio Java here: the watch app's tests can't be run (set STORMAMP_ALLOW_NO_JAVA=1 to skip them)")
        return
    for f in glob.glob(os.path.join(RESULTS, "TEST-*.xml")):
        os.remove(f)                       # (so an old result can't pass for a new run)
    try:
        g = subprocess.run([gradlew, "--offline", "-q", ":wear:testDebugUnitTest"], cwd=ANDROID,
                           env=dict(os.environ, JAVA_HOME=java), capture_output=True, text=True, encoding="utf-8",
                           errors="replace", timeout=290, shell=os.name == "nt")
    except subprocess.TimeoutExpired:
        check(False, ":wear:testDebugUnitTest took more than 290 seconds")
        return
    ran, by_class, skipped = 0, {}, {}
    for path in sorted(glob.glob(os.path.join(RESULTS, "TEST-*.xml"))):
        try:
            suite = ET.parse(path).getroot()
        except ET.ParseError as e:
            check(False, f"{os.path.basename(path)} can't be read: {e}")
            continue
        for case in suite.iter("testcase"):
            cls = case.get("classname", "").rsplit(".", 1)[-1]
            name = cls + "." + case.get("name", "")
            if case.find("skipped") is not None:
                print("SKIP  " + name)
                skipped[cls] = skipped.get(cls, 0) + 1
                continue
            ran += 1
            by_class[cls] = by_class.get(cls, 0) + 1
            bad = case.find("failure")
            if bad is None:
                bad = case.find("error")
            check(bad is None, name + ("" if bad is None else ": " + (bad.get("message") or bad.get("type") or "")[:300]))
    if g.returncode and not fails:
        check(False, f"gradlew :wear:testDebugUnitTest stopped with {g.returncode}")
    if g.returncode or not ran:
        print(((g.stdout or "") + (g.stderr or ""))[-3000:])
    for c in CLASSES:
        check(by_class.get(c, 0) > 0, f"{c} ran ({by_class.get(c, 0)} tests)"
              + (f": all {skipped[c]} of its tests were skipped" if skipped.get(c) and not by_class.get(c) else ""))
    extra = sorted(set(by_class) - set(CLASSES))
    if extra:
        print(f"NOTE  test classes this check doesn't name (add them to CLASSES): {', '.join(extra)}")
    check(ran > 0, f"the watch app's JVM tests ran ({ran}" + (f"; {sum(skipped.values())} skipped" if skipped else "") + ")")


def other_sides():
    lib = read(os.path.join(PHONE, "WearLibrary.kt"))
    link = read(os.path.join(PHONE, "WearLink.kt"))
    auth = read(os.path.join(ROOT, "auth.py"))
    check("fun thumbId(u: String) = u.hashCode().toUInt().toString(16)" in lib,
          "the phone's cover ids (WearLibrary.thumbId) are the watch's thumbId")
    check("val id = art.hashCode().toUInt().toString(16)" in link and '"/stormamp/art/$id"' in link,
          "the phone's now-playing cover id (WearLink) is the watch's thumbId")
    check("val from = (p.currentMediaItemIndex - 20).coerceAtLeast(0)" in link and "val to = (from + 300).coerceAtMost(p.mediaItemCount)" in link,
          "the phone's queue (WearLink.queueJson) is the same window as the watch's queueWindow")
    check('hmac.new(self._home_secret(sid).encode("ascii"), nonce.encode("ascii"), hashlib.sha256).hexdigest()' in auth,
          "the server's home proof (auth.py home_proof) is the HMAC the watch checks (homeProof)")
    # (2026-11-27: the phone hands the watch its own sign-in's home secret with the sign-in, as the watch keeps it)
    srv = read(os.path.join(PHONE, "Server.kt"))
    acct = read(os.path.join(ROOT, "android", "wear", "src", "main", "java", "io", "github", "stormamp", "wear", "Account.kt"))
    check('Server.homeSecretOf(r.getString("cookie") + "=" + r.getString("token"))' in lib
          and 'o.put("homeSid", it.first).put("homeSecret", it.second)' in lib,
          "the phone asks for the watch's own home secret, with the watch's sign-in, and hands it over (WearLibrary.signIn)")
    check('text("$base/api/home/secret", cookie, 5000, 8000)' in srv, "...asked of the web address only (Server.homeSecretOf)")
    check('handedHomeSecret(o.optString("homeSid"), o.optString("homeSecret"), base)' in acct
          and 'e.remove("homeSid").remove("homeSecret").remove("homeSecretFor")' in acct,
          "the watch keeps the one handed over, and drops the last sign-in's when none is (Account.received)")
    check('fun cookie(c: Context) = prefs(c).getString("cookie", "ppe_session") + "=" + prefs(c).getString("token", "")' in acct,
          "...and the watch's cookie is put together the same way the phone asks with")


def main():
    jvm_tests()
    other_sides()
    if fails:
        print(f"\n{len(fails)} failed")
        sys.exit(1)
    print("\nall passed")


if __name__ == "__main__":
    main()
