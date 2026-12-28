"""Install on Android TV (27 Dec 2026): the server puts the StormAmp Android app on an Android TV box over the
box's debugging, so nobody needs a computer with adb. It's the owner's (Settings › Devices › Android TV App, owner
only), from any page: a browser, the phone app, the Windows or Linux app.

It uses Google's adb (Android's platform tools), which StormAmp can't carry with it (Google's SDK licence doesn't
let anyone hand it on). So it's found where it already is (the owner's choice of path, the copy StormAmp fetched,
PATH, an Android Studio SDK) or, when the owner asks (Get adb), fetched from Google into the data folder
(platform-tools-latest-<os>.zip, Windows / Linux x64 / macOS). On 64-bit ARM Linux Google has none: with apt and
root, StormAmp runs `apt-get install -y adb` itself; otherwise the page shows the command.

adb runs with its own server port (5038, so a developer's own adb on 5037 is left alone). Its key (the one a box
allows) is adb's own: in the data folder's adb-home on Linux and macOS (HOME); on Windows adb keeps it in the profile
of the account the server runs as (.android). The adb server is stopped again after each job.

The box's side, either:
- Network debugging (most Android TV boxes, Nvidia Shield, Chromecast with Google TV's "USB debugging"): port 5555.
  The box asks "Allow USB debugging?" on its screen the first time; tick Always allow.
- Wireless debugging (Android 11 and later, Google TV): pair once with the code from its Pair device screen, then
  install through the port the Wireless debugging screen shows.

Found on the network with `adb mdns services` where mDNS reaches (not from Docker's bridge network: type the
address there). Before installing, the device must say it's a TV (leanback or ro.build.characteristics tv):
phones and tablets get the app from their own browser.
"""
import os
import platform
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import zipfile

PACKAGE = "io.github.stormamp"
ADB_PORT = "5038"
ZIPS = {"win32": "windows", "linux": "linux", "darwin": "darwin"}
LICENCE = "https://developer.android.com/studio/releases/platform-tools"
_NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)
HOSTRE = re.compile(r"^[A-Za-z0-9.\-]{1,253}$|^\[?[0-9A-Fa-f:]{2,39}\]?$")


class TvInstallError(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


class TvInstall:
    def __init__(self, data_dir, apk_path, settings_get=None, settings_set=None):
        self.data = data_dir
        self.apk = apk_path
        self.home = os.path.join(data_dir, "adb-home")
        self.own = os.path.join(data_dir, "platform-tools")
        self._get = settings_get or (lambda: "")
        self._set = settings_set or (lambda v: None)
        self.lock = threading.Lock()
        self.busy = False
        self.state = {"phase": "idle", "detail": "", "error": "", "device": "", "installed": "", "progress": 0}
        self.found = []          # [{name, kind: pair|connect|classic, host, port}]

    # ---- adb itself ----
    def _exe(self):
        return "adb.exe" if sys.platform == "win32" else "adb"

    def candidates(self):
        out = []
        chosen = (self._get() or "").strip()
        if chosen:
            out.append(("chosen", chosen))
        out.append(("fetched", os.path.join(self.own, self._exe())))
        w = shutil.which("adb")
        if w:
            out.append(("path", w))
        if sys.platform == "win32":
            roots = [os.environ.get("LOCALAPPDATA", "")]
            users = os.path.join(os.environ.get("SystemDrive", "C:") + os.sep, "Users")
            try:
                roots += [os.path.join(users, u, "AppData", "Local") for u in os.listdir(users)]
            except OSError:
                pass
            for r in roots:
                if r:
                    out.append(("sdk", os.path.join(r, "Android", "Sdk", "platform-tools", "adb.exe")))
            for pf in (os.environ.get("ProgramFiles"), os.environ.get("ProgramFiles(x86)")):
                if pf:
                    out.append(("sdk", os.path.join(pf, "Android", "platform-tools", "adb.exe")))
        else:
            home = os.path.expanduser("~")
            out += [("sdk", os.path.join(home, "Android", "Sdk", "platform-tools", "adb")),
                    ("sdk", os.path.join(home, "Library", "Android", "sdk", "platform-tools", "adb")),
                    ("path", "/usr/bin/adb"), ("path", "/usr/local/bin/adb"), ("path", "/opt/homebrew/bin/adb")]
        return out

    def adb(self):
        """The adb to use: (path, where) or (None, None)."""
        seen = set()
        for where, p in self.candidates():
            if p in seen:
                continue
            seen.add(p)
            if os.path.isfile(p) and (sys.platform == "win32" or os.access(p, os.X_OK)):
                return p, where
            if where == "chosen":
                return None, "chosen-missing"
        return None, None

    def _env(self):
        os.makedirs(self.home, exist_ok=True)
        e = dict(os.environ)
        e.update({"ANDROID_ADB_SERVER_PORT": ADB_PORT, "ANDROID_USER_HOME": os.path.join(self.home, ".android"),
                  "ANDROID_SDK_HOME": self.home, "HOME": self.home, "USERPROFILE": self.home,
                  "ADB_MDNS_OPENSCREEN": "1"})
        return e

    def run(self, *args, timeout=30):
        exe, _ = self.adb()
        if not exe:
            raise TvInstallError("adb isn't on this server yet: choose Get adb first", 409)
        try:
            r = subprocess.run([exe, *args], capture_output=True, text=True, timeout=timeout, env=self._env(),
                               stdin=subprocess.DEVNULL, creationflags=_NOWIN, encoding="utf-8", errors="replace")
        except subprocess.TimeoutExpired:
            raise TvInstallError("adb didn't answer in time (" + " ".join(args[:3]) + ")", 504)
        except OSError as e:
            raise TvInstallError(f"adb wouldn't start: {e}", 500)
        return r.returncode, (r.stdout or "") + (r.stderr or "")

    def version(self):
        exe, _ = self.adb()
        try:
            key = (exe, os.path.getmtime(exe))
        except (OSError, TypeError):
            return ""
        if getattr(self, "_ver", (None, ""))[0] == key:
            return self._ver[1]
        try:
            code, out = self.run("version", timeout=10)
        except TvInstallError:
            return ""
        m = re.search(r"Version ([\w.\-]+)", out)
        self._ver = (key, m.group(1) if m else "")
        return self._ver[1]

    def info(self):
        exe, where = self.adb()
        arch = platform.machine().lower()
        can_fetch = sys.platform in ZIPS and not (sys.platform == "linux" and arch in ("aarch64", "arm64", "armv7l"))
        apt = sys.platform == "linux" and not can_fetch and bool(shutil.which("apt-get")) and hasattr(os, "geteuid") and os.geteuid() == 0
        docker = os.path.exists("/.dockerenv")
        with self.lock:
            st = dict(self.state)
            found = list(self.found)
        return {**st, "busy": self.busy, "adb": exe or "", "adbFrom": where or "", "version": self.version() if exe else "",
                "chosen": self._get() or "", "canFetch": can_fetch, "canApt": apt, "docker": docker,
                "command": "" if (can_fetch or apt) else ("sudo apt install adb" if sys.platform == "linux" else ""),
                "licence": LICENCE, "found": found, "apk": os.path.isfile(self.apk)}

    def _say(self, phase, detail="", error="", **kw):
        with self.lock:
            self.state.update(phase=phase, detail=detail, error=error, **kw)

    def _job(self, fn, *a):
        with self.lock:
            if self.busy:
                raise TvInstallError("Still busy with the last one: wait for it to finish", 409)
            self.busy = True
            self.state.update(phase="working", detail="", error="", progress=0)

        def go():
            try:
                fn(*a)
            except TvInstallError as e:
                self._say("error", error=str(e))
            except Exception as e:          # (anything else: said, not lost)
                self._say("error", error=f"{type(e).__name__}: {e}")
            finally:
                if fn != self._fetch:
                    try:
                        self.run("kill-server", timeout=10)   # (ours only: port 5038)
                    except TvInstallError:
                        pass
                with self.lock:
                    self.busy = False
        threading.Thread(target=go, daemon=True, name="tvinstall").start()

    # ---- getting adb ----
    def fetch(self):
        self._job(self._fetch)

    def _fetch(self):
        arch = platform.machine().lower()
        if sys.platform == "linux" and arch in ("aarch64", "arm64", "armv7l"):
            if shutil.which("apt-get") and hasattr(os, "geteuid") and os.geteuid() == 0:
                self._say("fetching", "Installing adb with apt-get…")
                env = dict(os.environ, DEBIAN_FRONTEND="noninteractive")
                for cmd in (["apt-get", "update"], ["apt-get", "install", "-y", "adb"]):
                    r = subprocess.run(cmd, capture_output=True, text=True, timeout=600, env=env, stdin=subprocess.DEVNULL)
                    if r.returncode:
                        raise TvInstallError("apt-get couldn't install adb: " + (r.stderr or r.stdout).strip()[-300:], 502)
                return self._say("fetched", "adb installed")
            raise TvInstallError("Google has no adb for this kind of computer: install it with  sudo apt install adb", 409)
        name = ZIPS.get(sys.platform)
        if not name:
            raise TvInstallError("Google has no adb for this system", 409)
        url = f"https://dl.google.com/android/repository/platform-tools-latest-{name}.zip"
        os.makedirs(self.data, exist_ok=True)
        part = os.path.join(self.data, "platform-tools.zip.part")
        self._say("fetching", "Getting Android's platform tools from Google…", progress=0)
        req = urllib.request.Request(url, headers={"User-Agent": "StormAmp"})
        with urllib.request.urlopen(req, timeout=60) as r, open(part, "wb") as f:
            total = int(r.headers.get("Content-Length") or 0)
            got = 0
            while True:
                b = r.read(1 << 16)
                if not b:
                    break
                f.write(b)
                got += len(b)
                if got > 200 << 20:
                    raise TvInstallError("That download was far bigger than adb should be: stopped", 502)
                if total:
                    with self.lock:
                        self.state["progress"] = int(got * 100 / total)
        if total and got != total:
            raise TvInstallError("The download from Google stopped short: try again", 502)
        tmp = self.own + ".new"
        shutil.rmtree(tmp, ignore_errors=True)
        try:
            with zipfile.ZipFile(part) as z:
                for m in z.infolist():
                    # (the zip's own folder, platform-tools/, taken off; nothing outside it)
                    rel = m.filename.split("/", 1)[1] if "/" in m.filename else ""
                    if not rel or rel.endswith("/"):
                        continue
                    dest = os.path.normpath(os.path.join(tmp, rel))
                    if not dest.startswith(os.path.normpath(tmp) + os.sep):
                        continue
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    with z.open(m) as src, open(dest, "wb") as out:
                        shutil.copyfileobj(src, out)
                    mode = (m.external_attr >> 16) & 0o777
                    if mode and sys.platform != "win32":
                        os.chmod(dest, mode | 0o400)
        except zipfile.BadZipFile:
            raise TvInstallError("Google's download wasn't a zip: try again", 502)
        finally:
            try:
                os.remove(part)
            except OSError:
                pass
        if not os.path.isfile(os.path.join(tmp, self._exe())):
            shutil.rmtree(tmp, ignore_errors=True)
            raise TvInstallError("There was no adb in Google's download", 502)
        try:
            self.run("kill-server", timeout=10)
        except TvInstallError:
            pass
        shutil.rmtree(self.own, ignore_errors=True)
        os.replace(tmp, self.own)
        self._say("fetched", "adb is ready")

    def remove_fetched(self):
        if self.busy:
            raise TvInstallError("Still busy: wait for it to finish", 409)
        try:
            self.run("kill-server", timeout=10)
        except TvInstallError:
            pass
        shutil.rmtree(self.own, ignore_errors=True)

    # ---- finding boxes ----
    def find(self):
        self._job(self._find)

    def _find(self):
        self._say("looking", "Looking on the network…")
        self.run("start-server", timeout=20)
        time.sleep(3)                     # (mDNS answers come in over a moment)
        _, out = self.run("mdns", "services", timeout=20)
        kinds = {"_adb-tls-pairing._tcp": "pair", "_adb-tls-connect._tcp": "connect", "_adb._tcp": "classic"}
        found = []
        for line in out.splitlines():
            m = re.match(r"\s*(\S+)\s+(_adb(?:-tls-pairing|-tls-connect)?\._tcp)\.?\s+([0-9.]+):(\d+)", line)
            if m:
                found.append({"name": m.group(1), "kind": kinds[m.group(2)], "host": m.group(3), "port": int(m.group(4))})
        with self.lock:
            self.found = found
        self._say("found", f"{len(found)} found" if found else "")

    # ---- pairing (Wireless debugging) ----
    def pair(self, host, port, code):
        host, port = self._check(host, port)
        code = re.sub(r"\s", "", str(code or ""))
        if not re.fullmatch(r"\d{6}", code):
            raise TvInstallError("The pairing code is the six digits the TV shows")
        self._job(self._pair, host, port, code)

    def _pair(self, host, port, code):
        self._say("pairing", "Pairing…")
        rc, out = self.run("pair", f"{self._hp(host, port)}", code, timeout=40)
        if rc or "Successfully paired" not in out:
            raise TvInstallError("Couldn't pair: " + (out.strip().splitlines() or ["no answer"])[-1] +
                                 ". Open Pair device with pairing code on the TV again and type the new code.", 502)
        self._say("paired", "Paired ✓ Now Install, with the address and port the Wireless debugging screen shows.")

    # ---- installing ----
    def install(self, host, port):
        host, port = self._check(host, port)
        if not os.path.isfile(self.apk):
            raise TvInstallError("There's no Android app published on this StormAmp yet", 409)
        self._job(self._install, host, port)

    @staticmethod
    def _hp(host, port):
        return f"[{host.strip('[]')}]:{port}" if ":" in host.strip("[]") else f"{host}:{port}"

    @staticmethod
    def _check(host, port):
        host = str(host or "").strip()
        if not host or not HOSTRE.match(host) or host.startswith("-"):
            raise TvInstallError("Type the TV's address, such as 192.168.1.50")
        try:
            port = int(port or 5555)
        except (TypeError, ValueError):
            raise TvInstallError("The port is a number, such as 5555")
        if not 1 <= port <= 65535:
            raise TvInstallError("The port is a number, such as 5555")
        return host, port

    def _install(self, host, port):
        serial = self._hp(host, port)
        self._say("connecting", f"Connecting to {serial}…", device="", installed="")
        self.run("start-server", timeout=20)
        rc, out = self.run("connect", serial, timeout=30)
        low = out.lower()
        if "connected to" not in low and "already connected" not in low:
            raise TvInstallError(f"Couldn't reach the TV at {serial}: " + (out.strip().splitlines() or ["no answer"])[-1] +
                                 ". Check its address, and that Network debugging (or Wireless debugging) is on.", 502)
        # (the box asks "Allow USB debugging?" the first time: wait for the owner to say yes there)
        deadline = time.time() + 120
        while True:
            rc, st = self.run("-s", serial, "get-state", timeout=15)
            st = st.strip().lower()
            if rc == 0 and st.endswith("device"):
                break
            if "unauthorized" in st or "authorizing" in st:
                self._say("allow", "On the TV: Allow USB debugging? Tick Always allow from this computer, then OK.")
            elif "offline" in st or rc:
                self.run("connect", serial, timeout=20)
            if time.time() > deadline:
                raise TvInstallError("The TV didn't allow it in time. Try again and choose Allow on the TV.", 504)
            time.sleep(2)
        self._say("checking", "Checking it's a TV…")
        sh = lambda cmd, t=30: self.run("-s", serial, "shell", cmd, timeout=t)[1].strip()
        model = sh("getprop ro.product.model")
        kind = sh("getprop ro.build.characteristics")
        feats = sh("pm list features")
        tv = "tv" in kind.split(",") or "android.software.leanback" in feats or "android.hardware.type.television" in feats
        with self.lock:
            self.state["device"] = model
        if not tv:
            raise TvInstallError(f"{model or 'That device'} isn't an Android TV (it says \"{kind}\"): nothing was installed. "
                                 "Phones and tablets get the app from their own browser.", 409)
        self._say("installing", "Installing StormAmp on the TV… (this takes a minute)")
        rc, out = self.run("-s", serial, "install", "-r", self.apk, timeout=600)
        if rc or "Success" not in out:
            m = out.strip().splitlines()[-1] if out.strip() else "no answer"
            if "VERSION_DOWNGRADE" in out:
                raise TvInstallError("The TV has a newer StormAmp than this server's: nothing was changed", 409)
            if "UPDATE_INCOMPATIBLE" in out or "SIGNATURES" in out:
                raise TvInstallError("The TV's StormAmp was signed with a different key. Uninstall it on the TV first, then try again.", 409)
            raise TvInstallError("Installing didn't work: " + m, 502)
        # (so it can update itself later without anyone going to Settings: some boxes' Install unknown apps screen
        # sets it for the wrong user. Best effort.)
        for u in ("", "--user 0 "):
            sh(f"appops set {u}{PACKAGE} REQUEST_INSTALL_PACKAGES allow")
        dump = sh(f"dumpsys package {PACKAGE}", 60)
        v = re.search(r"versionName=(\S+)", dump)
        sh(f"monkey -p {PACKAGE} -c android.intent.category.LEANBACK_LAUNCHER 1")
        try:
            self.run("disconnect", serial, timeout=15)
        except TvInstallError:
            pass
        self._say("done", f"StormAmp {v.group(1) if v else ''} is on {model or 'the TV'} and opening there.".replace("  ", " "),
                  installed=v.group(1) if v else "")
