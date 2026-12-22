r"""The Android app's spare wake lock for downloads (Downloads.kt SpareHold; review 2026-11-27).

When Android won't let the download service be a foreground one, a run of downloads has a wake lock of its own.
Two things went wrong with it: taken after the run had already ended, nothing ever let it go (six hours awake
with nothing downloading); and a run that started just as the last one ended could lose the one it had just taken.

1. SpareHoldTest (a plain JVM test, gradlew :app:testDebugUnitTest, stand-ins only: no phone): the rule itself.
2. That DownloadService uses that rule and nothing else for its spare wake lock (read from the source).

With no Android Studio Java on this PC it fails, unless STORMAMP_ALLOW_NO_JAVA=1 (as check_shuffle.py).
"""
import glob
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ANDROID = os.path.join(ROOT, "android")
RESULTS = os.path.join(ANDROID, "app", "build", "test-results", "testDebugUnitTest")
TESTS = {"notTakenWhenTheRunHasAlreadyEnded", "takenOnceForARunAndLetGoAtItsEnd", "oneThatRanOutIsTakenAgain",
         "aRunStartingAsTheLastOneEndsKeepsItsOwn"}
fails = 0


def check(what, ok, extra=""):
    global fails
    fails += 0 if ok else 1
    print(("PASS  " if ok else "FAIL  ") + what + (f" {extra}" if extra and not ok else ""))


# ---- the service uses the rule
with open(os.path.join(ANDROID, "app", "src", "main", "java", "io", "github", "stormamp", "Downloads.kt"), encoding="utf-8") as f:
    src = f.read()
svc = src[src.index("class DownloadService"):]
check("the spare wake lock is taken only while something's left to fetch (SpareHold, asked of Downloads.progress)",
      "private val spare = SpareHold<PowerManager.WakeLock>(" in svc and "left = { Downloads.progress().second }" in svc)
check("...and nowhere else in the service", len(re.findall(r'"StormAmp:downloads-spare"', src)) == 1
      and "private fun holdSpare() = spare.hold()" in svc and "private fun dropSpare() = spare.drop()" in svc)
stop = svc[svc.index("fun stop()"):svc.index("private val main")]
check("the end of a run lets it go in one step with \"nothing left?\" (endOfRun), not a look and then a drop",
      "else spare.endOfRun()" in stop and "dropSpare()" not in stop and "progress()" not in stop, stop)

# ---- the rule itself
java = os.environ.get("JAVA_HOME") or ""
if not java or not os.path.exists(os.path.join(java, "bin", "java.exe" if os.name == "nt" else "java")):
    java = next((d for d in [r"C:\Program Files\Android\Android Studio\jbr"] if os.path.exists(os.path.join(d, "bin", "java.exe"))), "")
gradlew = os.path.join(ANDROID, "gradlew.bat" if os.name == "nt" else "gradlew")
if not java or not os.path.exists(gradlew):
    if os.environ.get("STORMAMP_ALLOW_NO_JAVA") == "1" and not fails:
        print("SKIP  no Android Studio Java here: SpareHoldTest not run (STORMAMP_ALLOW_NO_JAVA=1)")
        sys.exit(0)
    print("FAIL  no Android Studio Java here: SpareHoldTest can't be run (set STORMAMP_ALLOW_NO_JAVA=1 to skip it)")
    sys.exit(1)
for f in glob.glob(os.path.join(RESULTS, "TEST-*SpareHoldTest.xml")):
    os.remove(f)                       # (so an old result can't pass for a new run)
try:
    g = subprocess.run([gradlew, "--offline", "-q", ":app:testDebugUnitTest", "--tests", "io.github.stormamp.SpareHoldTest"], cwd=ANDROID,
                       env=dict(os.environ, JAVA_HOME=java), capture_output=True, text=True, encoding="utf-8", errors="replace",
                       timeout=280, shell=os.name == "nt")
except subprocess.TimeoutExpired:
    print("FAIL  SpareHoldTest took more than 280 seconds")
    sys.exit(1)
ran = set()
for path in glob.glob(os.path.join(RESULTS, "TEST-*SpareHoldTest.xml")):
    for case in ET.parse(path).getroot().iter("testcase"):
        name = case.get("name", "")
        if case.find("skipped") is not None:
            print("SKIP  SpareHoldTest." + name)
            continue
        ran.add(name)
        bad = case.find("failure")
        if bad is None:
            bad = case.find("error")
        check("SpareHoldTest." + name, bad is None, "" if bad is None else (bad.get("message") or bad.get("type") or "")[:300])
check(f"all {len(TESTS)} of SpareHoldTest's tests ran", ran == TESTS, f"(not run: {sorted(TESTS - ran)}; not expected: {sorted(ran - TESTS)})")
if g.returncode:
    check(f"gradlew :app:testDebugUnitTest stopped with {g.returncode}", False)
    print(((g.stdout or "") + (g.stderr or ""))[-3000:])
print("\n" + (f"{fails} failed" if fails else "all passed"))
sys.exit(1 if fails else 0)
