r"""The Android app's tests that need a phone but no real server, run on this PC's emulator (audit 2026-11-27, M24:
13 device test classes, none of them run by anything). Only with `python tests\run_all.py --android` (or named:
`run_all.py android_device`): it starts an emulator, which takes a few minutes and a lot of the PC.

Runs the seven classes that need only stand-ins:
    ArtTest, CarLinkTest, PlayLogTest, ShuffleRuleTest, SettingsMoveTest   (no server, or one each makes itself)
    DownloadQueueTest                                    (tests\dropper.py on 8770)
    WatchPlayIdleTest                                    (tests\watchsrv.py on 8772)
The other seven (AutoBrowse, Controlling, Download, Remote, Retry, Stream, Tidal) need a real StormAmp with a real
Plex on 8766 (android\README.md, "Testing"): never run here.

Only ever on an emulator, never a plugged-in phone: the tests install a debug build and its test app. One already
running is used as it is; otherwise the first AVD (or STORMAMP_AVD) is started without a window and shut down at
the end. JAVA_HOME: Android Studio's own, if not set. With no Android SDK or AVD here it fails, unless
STORMAMP_ALLOW_NO_ANDROID=1.
"""
import glob
import os
import shutil
import socket
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ANDROID = os.path.join(ROOT, "android")
CLASSES = ["ArtTest", "CarLinkTest", "PlayLogTest", "ShuffleRuleTest", "SettingsMoveTest", "DownloadQueueTest", "WatchPlayIdleTest"]
STANDINS = [("dropper.py", 8770), ("watchsrv.py", 8772)]
PKG = "io.github.stormamp"


def say(m):
    print(m, flush=True)


def give_up(why):
    if os.environ.get("STORMAMP_ALLOW_NO_ANDROID") == "1":
        say(f"SKIP  {why} (STORMAMP_ALLOW_NO_ANDROID=1)")
        sys.exit(0)
    say(f"FAIL  {why} (set STORMAMP_ALLOW_NO_ANDROID=1 to skip it)")
    sys.exit(1)


sdk = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT") or os.path.join(os.environ.get("LOCALAPPDATA", ""), "Android", "Sdk")
exe = ".exe" if os.name == "nt" else ""
adb = os.path.join(sdk, "platform-tools", "adb" + exe)
emulator = os.path.join(sdk, "emulator", "emulator" + exe)
java = os.environ.get("JAVA_HOME") or ""
if not java or not os.path.exists(os.path.join(java, "bin", "java" + exe)):
    java = next((d for d in [r"C:\Program Files\Android\Android Studio\jbr"] if os.path.exists(os.path.join(d, "bin", "java.exe"))), "")
gradlew = os.path.join(ANDROID, "gradlew.bat" if os.name == "nt" else "gradlew")
if not (os.path.exists(adb) and os.path.exists(emulator) and java and os.path.exists(gradlew)):
    give_up("no Android SDK, emulator or Android Studio Java here")


def adb_(*a, serial=None, timeout=60):
    cmd = [adb] + (["-s", serial] if serial else []) + list(a)
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)


def emulators():
    out = adb_("devices").stdout.splitlines()[1:]
    return [l.split()[0] for l in out if l.strip().endswith("device") and l.startswith("emulator-")]


def port_up(port, secs):
    end = time.time() + secs
    while time.time() < end:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=1):
                return True
        except OSError:
            time.sleep(0.3)
    return False


def port_free(port):
    """Nothing's listening there (a stand-in left over from a run that was killed would be: the tests would then run
    against that old one, whatever this run's does)."""
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=1):
            return False
    except OSError:
        return True


def in_use(script, port):
    say(f"FAIL  port {port} is already in use, so the stand-in {script} can't be started on it. A stand-in left over "
        f"from an earlier run that was stopped part way? Close whatever has the port (netstat -ano | findstr :{port} "
        "names its process), then run this again")
    sys.exit(1)


for script_, port_ in STANDINS:                  # (before the emulator's started: that takes minutes)
    if not port_free(port_):
        in_use(script_, port_)

started_emu, procs, serial, reversed_ = None, [], None, []
try:
    have = emulators()
    if have:
        serial = have[0]
        say(f"(an emulator already running: {serial}, used as it is)")
    else:
        avds = subprocess.run([emulator, "-list-avds"], capture_output=True, text=True, timeout=60).stdout.split()
        avd = os.environ.get("STORMAMP_AVD") or (avds[0] if avds else "")
        if not avd:
            give_up("no Android emulator (AVD) set up here")
        say(f"(starting the emulator {avd}, no window: a few minutes)")
        started_emu = subprocess.Popen([emulator, "-avd", avd, "-no-window", "-no-audio", "-no-snapshot-save", "-no-boot-anim"],
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        end = time.time() + 420
        while time.time() < end and not serial:
            have = emulators()
            if have and adb_("shell", "getprop", "sys.boot_completed", serial=have[0]).stdout.strip() == "1":
                serial = have[0]
            else:
                time.sleep(3)
        if not serial:
            say("FAIL  the emulator didn't finish starting in 7 minutes")
            sys.exit(1)
    if not serial.startswith("emulator-"):
        say("FAIL  not an emulator: these tests are never run on a real phone")
        sys.exit(1)

    for script, port in STANDINS:
        if not port_free(port):
            in_use(script, port)
        procs.append(subprocess.Popen([sys.executable, "-I", os.path.join(HERE, script)], cwd=ROOT,
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        if not port_up(port, 20) or procs[-1].poll() is not None:
            # (the port answering isn't enough: it must be this run's stand-in that's answering)
            say(f"FAIL  the stand-in {script} didn't start on {port}")
            sys.exit(1)
        adb_("reverse", f"tcp:{port}", f"tcp:{port}", serial=serial)
        reversed_.append(port)

    results = os.path.join(ANDROID, "app", "build", "outputs", "androidTest-results", "connected")
    shutil.rmtree(results, ignore_errors=True)          # (so an old result can't pass for a new run)
    env = dict(os.environ, JAVA_HOME=java, ANDROID_SERIAL=serial)
    say(f"(running {len(CLASSES)} test classes on {serial}, one at a time)")
    # (one gradle run each: gradlew.bat loses a class list after its first comma, however it's quoted)
    import xml.etree.ElementTree as ET
    ran, gradle_said, began = {}, [], time.time()
    for c in CLASSES:
        shutil.rmtree(results, ignore_errors=True)      # (so an old result can't pass for a new run)
        try:
            g = subprocess.run([gradlew, "--offline", "-q", "connectedDebugAndroidTest", f"-Pandroid.testInstrumentationRunnerArguments.class={PKG}.{c}"],
                               cwd=ANDROID, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace",
                               timeout=max(60, 1500 - (time.time() - began)), shell=os.name == "nt")
        except subprocess.TimeoutExpired:
            say("FAIL  the device tests took more than 25 minutes")
            sys.exit(1)
        if g.returncode:
            gradle_said.append(f"{c}: " + ((g.stdout or "") + (g.stderr or ""))[-1500:])
        for f in glob.glob(os.path.join(results, "**", "TEST-*.xml"), recursive=True):
            for tc in ET.parse(f).getroot().iter("testcase"):
                cls = tc.get("classname", "").rsplit(".", 1)[-1]
                bad = tc.find("failure") is not None or tc.find("error") is not None
                # (a test the device skipped, an assumption that didn't hold: not run, so not a pass)
                how = "FAIL" if bad else "SKIP" if tc.find("skipped") is not None else "PASS"
                ran.setdefault(cls, []).append((tc.get("name"), how, (tc.findtext("failure") or tc.findtext("error") or "")[:300]))
    g = type("G", (), {"returncode": 1 if gradle_said else 0, "stdout": "\n".join(gradle_said), "stderr": ""})
    fails, passed, skipped, none_run = 0, 0, [], []
    for c in CLASSES:
        cases = ran.get(c, [])
        if not cases:
            fails += 1
            say(f"FAIL  {c}: didn't run")
            continue
        for name, how, why in cases:
            fails += how == "FAIL"
            passed += how == "PASS"
            if how == "SKIP":
                skipped.append(f"{c}.{name}")
            say(f"{how}  {c}.{name}" + (f"\n      {why.splitlines()[0] if why else ''}" if how == "FAIL" else ""))
        if all(how == "SKIP" for _, how, _ in cases):
            none_run.append(c)
            say(f"SKIP  {c}: all {len(cases)} of its tests were skipped, so nothing of it was checked")
    if g.returncode and not fails:
        fails += 1
        say("FAIL  gradle reported a problem:\n" + ((g.stdout or "") + (g.stderr or ""))[-2000:])
    if fails:
        say(f"\nFAIL  {fails} of the Android app's device tests (on the emulator)")
        sys.exit(1)
    say(f"\nPASS  the Android app's device tests that need no real server: {passed} tests in {len(CLASSES) - len(none_run)} classes, on the emulator"
        + (f"\nSKIP  {len(skipped)} not run (skipped on the device): {', '.join(skipped)}" if skipped else "")
        + (f"\nSKIP  nothing at all was run of: {', '.join(none_run)}" if none_run else ""))
finally:
    for port in reversed_:
        try:
            adb_("reverse", "--remove", f"tcp:{port}", serial=serial)
        except Exception:
            pass
    for p in procs:
        p.terminate()
    if started_emu:
        try:
            adb_("emu", "kill", serial=serial)
        except Exception:
            pass
        try:
            started_emu.wait(60)
        except subprocess.TimeoutExpired:
            started_emu.kill()
