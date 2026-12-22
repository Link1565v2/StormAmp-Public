r"""The queue keeps itself filled (static/queuefill.js, android .../QueueFill.kt), 2026-11-25.

The user: "repeating lists only store 500 songs and go down to 0 before refresh. Ideally it would dynamically
refill itself on the fly." Stand-ins only: no browser, no network, no Plex, no phone.

1. check_queuefill.js through node: the rule played through with stand-in songs. A repeating list longer than
   Queue Size (3,000 songs, queue 500) played 10,000 songs on never empties, never holds more than 500 or more
   than 50 before the song playing, and goes round the whole list in order; shuffled, each time round is a new
   order with every song once and never the same song twice in a row; a 25-song playlist is 25 songs with Repeat
   off and 25 to come with Repeat all (not 500, since 14 Dec; one song on repeat: once); Repeat off takes the times round still to come away; Keep Playing fills
   only the room and goes when Repeat all comes on; the settings and their bounds; Shuffle on and off mid-list;
   songs added by hand play once. It also checks the Android app's cases file is what queuefill.js gives now.
2. The Android app's copy, QueueFill.kt: QueueFillTest (a plain JVM test, gradlew testDebugUnitTest) replays
   those steps and wants the same queue after every one, the songs marked as added by hand too (the review of
   27 Nov: one of a long list's own songs, added to the queue, was cut straight back out). Run when Android Studio's Java is on this PC;
   otherwise it says so (and passes only with STORMAMP_ALLOW_NO_JAVA=1).

With no node on the machine it fails, unless STORMAMP_ALLOW_NO_NODE=1 is set: then it says so and passes.
"""
import glob
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
HARNESS = os.path.join(HERE, "check_queuefill.js")

node = shutil.which("node")
if not node:
    if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
        print("SKIP  no node on this machine: check_queuefill.js not run (STORMAMP_ALLOW_NO_NODE=1)")
        sys.exit(0)
    print("FAIL  no node on this machine: check_queuefill.js can't run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    sys.exit(1)

r = subprocess.run([node, HARNESS], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
print((r.stdout or "") + (r.stderr or ""), end="")
if r.returncode:
    print("\nFAIL  the queue doesn't fill itself as it should (queuefill.js)")
    sys.exit(1)

# ---- the Android app's copy
java = os.environ.get("JAVA_HOME") or ""
if not java or not os.path.exists(os.path.join(java, "bin", "java.exe" if os.name == "nt" else "java")):
    java = next((d for d in [r"C:\Program Files\Android\Android Studio\jbr"] if os.path.exists(os.path.join(d, "bin", "java.exe"))), "")
android = os.path.join(ROOT, "android")
gradlew = os.path.join(android, "gradlew.bat" if os.name == "nt" else "gradlew")
if not java or not os.path.exists(gradlew):
    if os.environ.get("STORMAMP_ALLOW_NO_JAVA") == "1":
        print("SKIP  no Android Studio Java here: QueueFill.kt not checked (STORMAMP_ALLOW_NO_JAVA=1)")
        print("\nPASS  the queue fills itself (queuefill.js); the Android app's copy not checked")
        sys.exit(0)
    print("FAIL  no Android Studio Java here: QueueFill.kt can't be checked (set STORMAMP_ALLOW_NO_JAVA=1 to skip it)")
    sys.exit(1)
env = dict(os.environ, JAVA_HOME=java)
for f in glob.glob(os.path.join(android, "app", "build", "test-results", "testDebugUnitTest", "TEST-*QueueFillTest.xml")):
    os.remove(f)                       # (so an old result can't pass for a new run)
try:
    g = subprocess.run([gradlew, "--offline", "-q", ":app:testDebugUnitTest", "--tests", "io.github.stormamp.QueueFillTest"], cwd=android, env=env,
                       capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240, shell=os.name == "nt")
except subprocess.TimeoutExpired:
    print("FAIL  the Android app's QueueFillTest took more than 4 minutes")
    sys.exit(1)
res = glob.glob(os.path.join(android, "app", "build", "test-results", "testDebugUnitTest", "TEST-*QueueFillTest.xml"))
xml = open(res[0], encoding="utf-8").read() if res else ""
if g.returncode or not xml or 'failures="0"' not in xml or 'errors="0"' not in xml or 'tests="5"' not in xml:
    print(((g.stdout or "") + (g.stderr or ""))[-3000:])
    print("\nFAIL  the Android app's QueueFill.kt doesn't give what queuefill.js gives (QueueFillTest)")
    sys.exit(1)
print("PASS  QueueFillTest: the Android app's QueueFill.kt gives the same queue as queuefill.js after all 5,000 steps, a song in a list twice, and one of the list's own added by hand (5 tests)")
print("\nPASS  the queue fills itself: a repeating list longer than Queue Size never runs out, on the web, TV and Android rule alike")
