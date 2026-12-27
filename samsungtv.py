"""Samsung TV app from the server (27 Dec 2026): the owner's page (Settings › Devices › Samsung TV App) signs the
StormAmp launcher (tizen/) with the owner's own Samsung certificates and installs it on their Samsung TVs over the
TVs' Developer Mode, in the background, with nobody typing a password each time. An API key with the "Update TV
Apps" permission can start the same update (Home Assistant, a script, an AI helper).

Samsung's side:
- Each TV's Developer Mode trusts one computer: Apps, then 1 2 3 4 5 (newer TVs: Apps › App Settings, then
  1 2 3 4 5 on the on-screen 123 pad), Developer mode On, Host PC IP = this server's address, then restart the TV.
- The app must be signed with a Samsung certificate profile (author.p12 + distributor.p12, made with Tizen
  Studio's Certificate Manager) whose distributor certificate lists the TV (its DUID).
- Samsung's tools do the signing and installing: Tizen Studio's command line tools (`tizen`, `sdb`). StormAmp
  finds them where they are, or fetches Samsung's installer when the owner asks (Get Tizen CLI) into the data
  folder. Its own installer is checked against the SHA-256 written here, so a changed file is never run.

The certificates are never copied: the owner points StormAmp at the folder they're in (or one it found). Only the
two passwords are kept, encrypted for this server (dpapi.py: Windows DPAPI; keyfile.py on Linux), and given to
Samsung's packager only while it signs:
- Windows: as Tizen's own password files (.pwd: a 4-byte length, then the password and a 0 byte encrypted with
  DPAPI for this account, as `tizen security-profiles add` writes them) in a temporary folder of this server's.
- Linux and macOS: typed into the packager's own password prompt through a pseudo-terminal (never on a command
  line, which any user on the computer could read).
Tizen's `default.profiles.path` (tools/.tizen-cli-config) is pointed at a temporary profile while it signs and put
back byte for byte afterwards, even if signing fails.

Two builds, by Tizen version (`sdb capability`): Tizen 6 and later (2021-) take the square icon.png; Tizen 5.x and
earlier (2019-2020 TVs, whose app bar tiles are 512 x 423) take icon-ru7100.png as their icon.png. Builds are kept,
by what went into them, so updating several TVs signs each kind once.

Automatic updates (the owner's switch): when the server's TV app is newer than what a TV last got from here, it's
installed on the TVs that answer, checked every 30 minutes; never while a TV player is playing (it would close
StormAmp on that TV mid-song).
"""
import hashlib
import ipaddress
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import uuid
import zipfile
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

APP_ID = "StrmAmpTV1.StormAmp"
APP_FILES = ("config.xml", "index.html", "launcher.js", "setup.js", "launcher.css",
             "logo.png", "logo-ink.png", "logo-accent.png")
ICONS = {"square": "icon.png", "wide": "icon-ru7100.png"}
SDB_PORT = 26101
TIZEN_VERSION = "6.1"
# Samsung's command line installers (download.tizen.org), and their size and SHA-256 as fetched on 27 Dec 2026: anything
# else is never run. Windows' is also signed by Samsung (Authenticode). None for ARM: Samsung makes no Tizen Studio for it.
INSTALLERS = {
    "win32": ("web-cli_Tizen_Studio_6.1_windows-64.exe", 295377744,
              "4055f0e4a30f34fd60b66b85aad4179d563b852419a8bdaea7cb924a040d0043"),
    "linux": ("web-cli_Tizen_Studio_6.1_ubuntu-64.bin", 280379318,
              "7f33fe09eda4eb5d50463cf997e8f676d455060720470070ae1932994413aaf4"),
}
INSTALLER_BASE = "https://download.tizen.org/sdk/Installer/tizen-studio_6.1/"
LICENCE = "https://developer.tizen.org/development/tizen-studio/download"
PROFILE = "StormAmpSign"              # (the temporary profile's name: never one of the owner's)
AUTO_EVERY = 30 * 60
_NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)
HOSTRE = re.compile(r"^[A-Za-z0-9.\-]{1,253}$")
NAMERE = re.compile(r"^[\w .,'()&+\-]{1,40}$")


class SamsungTvError(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


# ---- Windows DPAPI, as Tizen's own password files have it (no extra entropy, this account) ----
if os.name == "nt":
    import ctypes
    from ctypes import wintypes

    class _Blob(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    def _tizen_pwd(password):
        data = password.encode("utf-8") + b"\0"
        buf = ctypes.create_string_buffer(data, len(data))
        inp, out = _Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), _Blob()
        if not ctypes.windll.crypt32.CryptProtectData(ctypes.byref(inp), None, None, None, None, 0x1, ctypes.byref(out)):
            raise SamsungTvError("Windows couldn't encrypt the password for Samsung's packager", 500)
        try:
            blob = ctypes.string_at(out.pbData, out.cbData)
        finally:
            ctypes.windll.kernel32.LocalFree(out.pbData)
        return len(blob).to_bytes(4, "little") + blob


def _version_tuple(v):
    return tuple(int(x) for x in re.findall(r"\d+", str(v or ""))[:4]) or (0,)


class SamsungTv:
    def __init__(self, data_dir, app_dir, settings_get, settings_set, protect, unprotect, tv_playing=None):
        self.data = data_dir
        self.app = app_dir                       # (the launcher's files: the server's tizen/ folder)
        self.own = os.path.join(data_dir, "tizen-studio")
        self.builds = os.path.join(data_dir, "samsungtv-builds")
        self._get = settings_get                 # () -> dict (settings.json "samsungTv")
        self._set = settings_set                 # (dict) -> None
        self.protect, self.unprotect = protect, unprotect
        self.tv_playing = tv_playing or (lambda: False)
        self.lock = threading.Lock()
        self.sign_lock = threading.Lock()
        self._stop_find = threading.Event()
        self.busy = False
        self.state = {"phase": "idle", "detail": "", "error": "", "progress": 0, "results": [], "by": "", "at": 0}
        self.found = []                          # TVs seen on the network: [{host, name, model}]
        self._auto = None

    # ---------------------------------------------------------------- settings
    def conf(self):
        c = self._get() or {}
        return {"tizenPath": c.get("tizenPath") or "", "profiles": dict(c.get("profiles") or {}),
                "tvs": [dict(t) for t in (c.get("tvs") or [])], "auto": bool(c.get("auto"))}

    def _save(self, c):
        self._set(c)

    # ---------------------------------------------------------------- Tizen's tools
    @staticmethod
    def _tools(root):
        if not root:
            return None
        win = sys.platform == "win32"
        tizen = os.path.join(root, "tools", "ide", "bin", "tizen.bat" if win else "tizen")
        sdb = os.path.join(root, "tools", "sdb.exe" if win else "sdb")
        return (tizen, sdb) if os.path.isfile(tizen) and os.path.isfile(sdb) else None

    def candidates(self):
        out = []
        chosen = self.conf()["tizenPath"].strip()
        if chosen:
            out.append(("chosen", chosen))
        out.append(("fetched", self.own))
        if sys.platform == "win32":
            homes = [os.path.expanduser("~")]
            users = os.path.join(os.environ.get("SystemDrive", "C:") + os.sep, "Users")
            try:
                homes += [os.path.join(users, u) for u in os.listdir(users)]
            except OSError:
                pass
            out += [("found", os.path.join(h, "tizen-studio")) for h in homes]
            for letter in "CDEFGHIJKLMNOPQRSTUVWXYZAB":
                drive = letter + ":\\"
                if os.path.isdir(drive):
                    out += [("found", drive + "tizen-studio"), ("found", drive + "Tools\\tizen-studio"),
                            ("found", drive + "Tizen\\tizen-studio")]
        else:
            out += [("found", os.path.expanduser("~/tizen-studio")), ("found", "/opt/tizen-studio")]
            try:
                out += [("found", os.path.join("/home", u, "tizen-studio")) for u in os.listdir("/home")]
            except OSError:
                pass
        return out

    def tizen(self):
        """(root, tizen, sdb, where) of the Tizen tools to use, or (None, None, None, why)."""
        seen = set()
        for where, root in self.candidates():
            key = os.path.normcase(os.path.normpath(root))
            if key in seen:
                continue
            seen.add(key)
            t = self._tools(root)
            if t:
                return root, t[0], t[1], where
            if where == "chosen":
                return None, None, None, "chosen-missing"
        return None, None, None, None

    def _run(self, exe, *args, timeout=60, env=None):
        try:
            r = subprocess.run([exe, *args], capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL,
                               creationflags=_NOWIN, encoding="utf-8", errors="replace", env=env)
        except subprocess.TimeoutExpired:
            raise SamsungTvError(f"Samsung's {os.path.basename(exe)} didn't answer in time ({' '.join(args[:2])})", 504)
        except OSError as e:
            raise SamsungTvError(f"Samsung's {os.path.basename(exe)} wouldn't start: {e}", 500)
        return r.returncode, (r.stdout or "") + (r.stderr or "")

    def sdb(self, *args, timeout=40):
        _, _, sdb, _ = self.tizen()
        if not sdb:
            raise SamsungTvError("Samsung's Tizen tools aren't on this server yet: choose Get Tizen CLI first", 409)
        return self._run(sdb, *args, timeout=timeout)

    # ---------------------------------------------------------------- certificates
    @staticmethod
    def _cert_folder(folder):
        """A folder with the two certificates: {folder, name, duids} or None."""
        try:
            names = {n.lower(): n for n in os.listdir(folder)}
        except OSError:
            return None
        if "author.p12" not in names or "distributor.p12" not in names:
            return None
        duids = []
        dp = names.get("device-profile.xml")
        if dp:
            try:
                root = ET.parse(os.path.join(folder, dp)).getroot()
                duids = [e.text.strip() for e in root.iter("TestDevice") if e.text and e.text.strip()][:50]
            except (ET.ParseError, OSError):
                pass
        return {"folder": os.path.normpath(folder), "name": os.path.basename(os.path.normpath(folder))[:40] or "Samsung",
                "duids": duids}

    def detect_certs(self):
        """Certificate folders StormAmp can see: Samsung Certificate Manager's own place (SamsungCertificate in a
        home folder), those Tizen Studio's profiles point at, and a "Signing Keys" folder at the top of a drive."""
        look = []
        homes = [os.path.expanduser("~")]
        if sys.platform == "win32":
            users = os.path.join(os.environ.get("SystemDrive", "C:") + os.sep, "Users")
            try:
                homes += [os.path.join(users, u) for u in os.listdir(users)]
            except OSError:
                pass
        else:
            try:
                homes += [os.path.join("/home", u) for u in os.listdir("/home")]
            except OSError:
                pass
        for h in homes:
            sc = os.path.join(h, "SamsungCertificate")
            try:
                look += [os.path.join(sc, d) for d in os.listdir(sc)]
            except OSError:
                pass
        # (Tizen Studio's own profiles: where the owner's certificates already are, wherever that is)
        roots = {r for _, r in self.candidates() if self._tools(r)}
        for r in roots:
            data = self._data_dir(r)
            try:
                for item in ET.parse(os.path.join(data, "profile", "profiles.xml")).getroot().iter("profileitem"):
                    k = item.get("key") or ""
                    if k.lower().endswith("author.p12") or k.lower().endswith("distributor.p12"):
                        look.append(os.path.dirname(k))
            except (ET.ParseError, OSError):
                pass
        if sys.platform == "win32":
            for letter in "CDEFGHIJKLMNOPQRSTUVWXYZAB":
                top = letter + ":\\Signing Keys"
                if os.path.isdir(top):
                    for a, dirs, _ in os.walk(top):
                        if a.count(os.sep) - top.count(os.sep) >= 2:
                            dirs[:] = []
                        look.append(a)
        out, seen = [], set()
        for f in look:
            key = os.path.normcase(os.path.normpath(f))
            if key in seen:
                continue
            seen.add(key)
            c = self._cert_folder(f)
            if c:
                out.append(c)
        return out[:20]

    @staticmethod
    def _opens(path, password):
        """True/False whether the password opens this .p12, or None if it can't be told here."""
        try:
            from cryptography.hazmat.primitives.serialization import pkcs12
        except ImportError:
            return None
        try:
            with open(path, "rb") as f:
                pkcs12.load_key_and_certificates(f.read(), password.encode("utf-8"))
            return True
        except ValueError:
            return False
        except Exception:
            return None

    def save_profile(self, name, folder, author_pw, dist_pw):
        name = re.sub(r"\s+", " ", str(name or "")).strip()
        folder = str(folder or "").strip().strip('"')
        if not NAMERE.match(name):
            raise SamsungTvError("Give the certificates a short name (letters, numbers and spaces)")
        c = self._cert_folder(folder) if folder and len(folder) < 400 else None
        if not c:
            raise SamsungTvError("That folder needs author.p12 and distributor.p12 in it (as Samsung's Certificate "
                                 "Manager makes them)")
        author_pw, dist_pw = str(author_pw or ""), str(dist_pw or "")
        old = self.conf()["profiles"].get(name) or {}
        if not author_pw and old.get("folder") == c["folder"]:
            author_pw = self.unprotect(old["author"])         # (keeping the saved one)
        if not dist_pw and old.get("folder") == c["folder"]:
            dist_pw = self.unprotect(old["dist"])
        if not author_pw or not dist_pw:
            raise SamsungTvError("Type both passwords: the author certificate's and the distributor certificate's")
        for which, f, pw in (("author", "author.p12", author_pw), ("distributor", "distributor.p12", dist_pw)):
            if self._opens(os.path.join(c["folder"], f), pw) is False:
                raise SamsungTvError(f"That password doesn't open the {which} certificate ({f})")
        conf = self.conf()
        conf["profiles"][name] = {"folder": c["folder"], "author": self.protect(author_pw), "dist": self.protect(dist_pw),
                                  "duids": c["duids"], "since": int(time.time())}
        for t in conf["tvs"]:
            if not t.get("profile"):
                t["profile"] = name
        self._save(conf)
        self._forget_builds()

    def forget_profile(self, name):
        conf = self.conf()
        if conf["profiles"].pop(str(name or ""), None) is None:
            raise SamsungTvError("Those certificates aren't saved", 404)
        for t in conf["tvs"]:
            if t.get("profile") == name:
                t["profile"] = next(iter(conf["profiles"]), "")
        self._save(conf)
        self._forget_builds()

    # ---------------------------------------------------------------- TVs
    @staticmethod
    def _host(host):
        host = str(host or "").strip()
        if host.endswith(f":{SDB_PORT}"):
            host = host[: -len(str(SDB_PORT)) - 1]
        if not host or not HOSTRE.match(host) or host.startswith("-") or host.startswith("."):
            raise SamsungTvError("Type the TV's address, such as 192.168.1.40")
        return host

    def add_tv(self, host, name=""):
        host = self._host(host)
        conf = self.conf()
        if any(t["host"] == host for t in conf["tvs"]):
            raise SamsungTvError("That TV is on the list already")
        if len(conf["tvs"]) >= 20:
            raise SamsungTvError("That's 20 TVs: remove one first")
        info = self._tv_info(host) or {}
        name = re.sub(r"\s+", " ", str(name or info.get("name") or "")).strip()[:40] or f"Samsung TV {host}"
        conf["tvs"].append({"id": uuid.uuid4().hex[:10], "host": host, "name": name, "model": info.get("model", ""),
                            "profile": next(iter(conf["profiles"]), ""), "installed": "", "at": 0, "tizen": ""})
        self._save(conf)

    def edit_tv(self, tid, name=None, host=None, profile=None):
        conf = self.conf()
        t = next((t for t in conf["tvs"] if t["id"] == tid), None)
        if not t:
            raise SamsungTvError("That TV isn't on the list", 404)
        if name is not None:
            n = re.sub(r"\s+", " ", str(name)).strip()[:40]
            if n:
                t["name"] = n
        if host is not None:
            t["host"] = self._host(host)
        if profile is not None:
            if profile and profile not in conf["profiles"]:
                raise SamsungTvError("Those certificates aren't saved")
            t["profile"] = profile
        self._save(conf)

    def remove_tv(self, tid):
        conf = self.conf()
        n = len(conf["tvs"])
        conf["tvs"] = [t for t in conf["tvs"] if t["id"] != tid]
        if len(conf["tvs"]) == n:
            raise SamsungTvError("That TV isn't on the list", 404)
        self._save(conf)

    @staticmethod
    def _tv_info(host, timeout=2.5):
        """Samsung's own device info (port 8001, open on the network): {name, model, devIp, devMode, os} or None."""
        try:
            with urllib.request.urlopen(f"http://{host}:8001/api/v2/", timeout=timeout) as r:
                d = json.loads(r.read(200_000).decode("utf-8", "replace")).get("device") or {}
        except Exception:
            return None
        if not d:
            return None
        name = re.sub(r"^\[TV\]\s*", "", str(d.get("name") or "")).strip()
        return {"name": name[:40], "model": str(d.get("modelName") or "")[:40], "os": str(d.get("OS") or ""),
                "devMode": str(d.get("developerMode") or "") == "1", "devIp": str(d.get("developerIP") or "")[:45]}

    @staticmethod
    def own_addresses():
        """This server's home-network addresses, the one its traffic leaves by first."""
        first, ips = "", set()
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(("192.0.2.1", 9))          # (no packet goes anywhere: it only picks the address to the LAN)
            first = s.getsockname()[0]
            s.close()
        except OSError:
            pass
        try:
            for _, _, _, _, sa in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
                ips.add(sa[0])
        except OSError:
            pass
        ok = lambda ip: ipaddress.ip_address(ip).is_private and not ip.startswith(("127.", "169.254."))
        rest = sorted(ip for ip in ips if ok(ip) and ip != first)
        return ([first] if first and ok(first) else []) + rest

    def find(self):
        self._stop_find.clear()
        self._job(self._find, "find")

    def stop_find(self):
        """Cancel on Look on the Network: what's found so far is kept."""
        self._stop_find.set()

    def _find(self):
        self._say("looking", "Looking for Samsung TVs on the network…")
        nets = []
        for ip in self.own_addresses():
            n = ipaddress.ip_network(f"{ip}/24", strict=False)
            if n not in nets:
                nets.append(n)
        hosts = [str(h) for n in nets[:4] for h in n.hosts()]
        found, done = [], [0]

        def one(h):
            if self._stop_find.is_set():
                return
            i = self._tv_info(h, timeout=1.2)
            if i and ("tizen" in i["os"].lower() or i["model"]):
                found.append({"host": h, **i})
            with self.lock:
                done[0] += 1
                self.state["progress"] = done[0] * 100 // max(1, len(hosts))
        with ThreadPoolExecutor(48) as ex:
            list(ex.map(one, hosts))
        found.sort(key=lambda f: tuple(int(x) for x in f["host"].split(".")))
        with self.lock:
            self.found = found
        if self._stop_find.is_set():
            return self._say("found", f"Stopped looking: {len(found)} Samsung TV{'s' if len(found) != 1 else ''} found so far")
        self._say("found", f"{len(found)} Samsung TV{'s' if len(found) != 1 else ''} found" if found else
                  "No Samsung TVs answered. Type a TV's address instead (on the TV: Settings › General › Network › "
                  "Network Status › IP Settings).")

    def _connect(self, host):
        target = f"{host}:{SDB_PORT}"
        rc, out = self.sdb("connect", target, timeout=40)
        low = out.lower()
        # ("connected to …", or "… is already connected" when sdb already has it: both are connected)
        if not ("connected to" in low or "already connected" in low) or "failed" in low or "unable" in low:
            via = self.address_for(host)
            raise SamsungTvError("Couldn't reach it. Check it's switched on, and that its Developer Mode Host PC IP is "
                                 + (f"{via}, the address this server reaches it from" if via else
                                    "this server's address (" + (", ".join(self.own_addresses()) or "this server") + ")"), 502)
        return target

    @staticmethod
    def address_for(host):
        """This computer's own address that the TV sees it come from (the one its Developer Mode must trust): the one
        the system routes to it by. A computer with several on one network (a virtual switch, say) has one of them."""
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.connect((host, SDB_PORT))           # (nothing is sent: this only picks the route)
                return s.getsockname()[0]
        except OSError:
            return ""

    def _capability(self, target):
        _, out = self.sdb("-s", target, "capability", timeout=30)
        m = re.search(r"platform_version:([\d.]+)", out)
        return m.group(1) if m else ""

    def check(self, tid=None):
        self._job(self._check, "check", tid)

    def _check(self, tid):
        conf = self.conf()
        tvs = [t for t in conf["tvs"] if tid in (None, t["id"])]
        results = []
        for t in tvs:
            self._say("checking", f"{t['name']}: checking…")
            r = {"id": t["id"], "name": t["name"], "ok": False, "msg": ""}
            info = self._tv_info(t["host"])
            try:
                target = self._connect(t["host"])
                ver = self._capability(target)
                _, apps = self.sdb("-s", target, "shell", "0", "applist", timeout=40)
                has = APP_ID in apps
                t["tizen"] = ver or t.get("tizen", "")
                if info and info.get("model"):
                    t["model"] = info["model"]
                r.update(ok=True, tizen=ver, has=has,
                         msg=f"Reached ✓ Tizen {ver or '?'}, " + ("StormAmp is on it" if has else "StormAmp isn't on it yet"))
            except SamsungTvError as e:
                r["msg"] = str(e) if info else "Not answering: it may be off, or at another address now"
            results.append(r)
        self._store_tv_fields(tvs)
        self._say("checked", "", results=results)

    def _store_tv_fields(self, tvs):
        conf = self.conf()
        by = {t["id"]: t for t in tvs}
        for t in conf["tvs"]:
            if t["id"] in by:
                for k in ("tizen", "model", "installed", "at"):
                    t[k] = by[t["id"]].get(k, t.get(k))
        self._save(conf)

    # ---------------------------------------------------------------- the launcher, and signing it
    def app_version(self):
        try:
            return ET.parse(os.path.join(self.app, "config.xml")).getroot().get("version") or ""
        except (ET.ParseError, OSError):
            return ""

    def _app_ok(self):
        return all(os.path.isfile(os.path.join(self.app, f)) for f in APP_FILES + tuple(ICONS.values()))

    def _forget_builds(self):
        shutil.rmtree(self.builds, ignore_errors=True)

    def _build_key(self, profile, variant):
        p = self.conf()["profiles"][profile]
        h = hashlib.sha256(f"{profile}|{variant}|{p['folder']}|{p.get('since')}".encode())
        for f in APP_FILES + (ICONS[variant],):
            with open(os.path.join(self.app, f), "rb") as fh:
                h.update(f.encode() + b"\0" + hashlib.sha256(fh.read()).digest())
        for f in ("author.p12", "distributor.p12"):
            try:
                st = os.stat(os.path.join(p["folder"], f))
                h.update(f"{f}{st.st_size}{int(st.st_mtime)}".encode())
            except OSError:
                pass
        return h.hexdigest()[:20]

    def build(self, profile, variant):
        """The signed .wgt for this profile and kind of TV (made now if it isn't already)."""
        if not self._app_ok():
            raise SamsungTvError("This server hasn't got the TV app's files (its tizen folder)", 409)
        conf = self.conf()
        if profile not in conf["profiles"]:
            raise SamsungTvError("Save the signing certificates first (Signing, above)", 409)
        key = self._build_key(profile, variant)
        wgt = os.path.join(self.builds, key, "StormAmp.wgt")
        if os.path.isfile(wgt):
            return wgt
        self._say("signing", f"Signing the TV app ({'Tizen 6 and later' if variant == 'square' else 'Tizen 5'})…")
        out = self._sign(conf["profiles"][profile], variant)
        os.makedirs(os.path.dirname(wgt), exist_ok=True)
        shutil.move(out, wgt)
        shutil.rmtree(os.path.dirname(out), ignore_errors=True)
        return wgt

    def _sign(self, prof, variant, passwords=None):
        root, tizen, _, _ = self.tizen()
        if not tizen:
            raise SamsungTvError("Samsung's Tizen tools aren't on this server yet: choose Get Tizen CLI first", 409)
        folder = prof["folder"]
        for f in ("author.p12", "distributor.p12"):
            if not os.path.isfile(os.path.join(folder, f)):
                raise SamsungTvError(f"{f} isn't in {folder} any more: choose the certificates' folder again", 409)
        apw, dpw = passwords or (self.unprotect(prof["author"]), self.unprotect(prof["dist"]))
        tmp = tempfile.mkdtemp(prefix="stormamp-tvsign-")
        try:
            if os.name != "nt":
                os.chmod(tmp, 0o700)
            stage, out = os.path.join(tmp, "app"), os.path.join(tmp, "out")
            os.makedirs(stage)
            os.makedirs(out)
            for f in APP_FILES:
                shutil.copy2(os.path.join(self.app, f), stage)
            shutil.copy2(os.path.join(self.app, ICONS[variant]), os.path.join(stage, "icon.png"))
            pw = ['', '']
            if os.name == "nt":
                for i, (n, p) in enumerate((("author.pwd", apw), ("distributor.pwd", dpw))):
                    path = os.path.join(tmp, n)
                    with open(path, "wb") as f:
                        f.write(_tizen_pwd(p))
                    pw[i] = path
            q = lambda s: s.replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;")
            xml = ('<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n'
                   f'<profiles active="{PROFILE}" version="3.1">\n<profile name="{PROFILE}">\n'
                   f'<profileitem ca="" distributor="0" key="{q(os.path.join(folder, "author.p12"))}" password="{q(pw[0])}" rootca=""/>\n'
                   f'<profileitem ca="" distributor="1" key="{q(os.path.join(folder, "distributor.p12"))}" password="{q(pw[1])}" rootca=""/>\n'
                   '<profileitem ca="" distributor="2" key="" password="" rootca=""/>\n</profile>\n</profiles>\n')
            with open(os.path.join(tmp, "profiles.xml"), "w", encoding="utf-8") as f:
                f.write(xml)
            args = ["package", "-t", "wgt", "-s", PROFILE, "-o", out, "--", stage]
            clilog = os.path.join(self._data_dir(root), "cli", "logs", "cli.log")
            try:
                logged = os.path.getsize(clilog)
            except OSError:
                logged = 0
            with self.sign_lock, self._profiles_path(root, os.path.join(tmp, "profiles.xml")):
                if os.name == "nt":
                    rc, text = self._run(tizen, *args, timeout=300)
                else:
                    rc, text = self._run_pty(tizen, args, apw, dpw, timeout=300)
            for secret in (apw, dpw):            # (a terminal can say back what was typed: never in a message)
                if secret:
                    text = text.replace(secret, "•••")
            wgt = os.path.join(out, "StormAmp.wgt")
            signed = False
            if not rc and os.path.isfile(wgt):
                # (Samsung's packager makes an unsigned package, and says it went well, when it can't use the
                # profile: a TV refuses that, so it's never kept)
                try:
                    with zipfile.ZipFile(wgt) as z:
                        signed = {"author-signature.xml", "signature1.xml"} <= set(z.namelist())
                except zipfile.BadZipFile:
                    signed = False
                if not signed:
                    raise SamsungTvError("Samsung's packager didn't sign it (it couldn't use the certificates): "
                                         "check the certificates' folder, and save the passwords again", 502)
            if rc or not signed:
                try:                              # (what it wrote to its own log meanwhile: "An error has occurred" says little)
                    with open(clilog, "rb") as f:
                        f.seek(logged if os.path.getsize(clilog) >= logged else 0)
                        text += "\n" + f.read(200_000).decode("utf-8", "replace")
                except OSError:
                    pass
                for secret in (apw, dpw):
                    if secret:
                        text = text.replace(secret, "•••")
                low = text.lower()
                if "invaild password" in low or "invalid password" in low:
                    raise SamsungTvError("Samsung's packager says a certificate password is wrong: save them again "
                                         "(Signing, above)", 409)
                m = re.search(r"CertificationException: ([^\r\n]{1,160})", text)
                if m:
                    raise SamsungTvError("Samsung's packager couldn't use the certificates: " + m.group(1), 409)
                if "password" in low and ("invalid" in low or "incorrect" in low or "wrong" in low or "mac" in low):
                    raise SamsungTvError("Samsung's packager says a certificate password is wrong: save them again "
                                         "(Signing, above)", 409)
                tail = [l for l in text.strip().splitlines() if l.strip()][-1:] or ["no answer"]
                raise SamsungTvError("Signing didn't work: " + tail[0][:200], 502)
            keep = tempfile.mkdtemp(prefix="stormamp-tvwgt-")
            shutil.move(wgt, os.path.join(keep, "StormAmp.wgt"))
            return os.path.join(keep, "StormAmp.wgt")
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    @staticmethod
    def _data_dir(root):
        """The Tizen tools' own data folder, as their sdk.info names it (else "<folder>-data" beside them)."""
        try:
            with open(os.path.join(root, "sdk.info"), encoding="utf-8", errors="replace") as f:
                m = re.search(r"TIZEN_SDK_DATA_PATH=(.+)", f.read())
                if m:
                    return m.group(1).strip()
        except OSError:
            pass
        return root.rstrip("\\/") + "-data"

    class _profiles_path:
        """Tizen's default.profiles.path (tools/.tizen-cli-config, a Java properties file) pointed at `path` for the
        time being, and put back byte for byte after, as was."""
        def __init__(self, root, path):
            self.file = os.path.join(root, "tools", ".tizen-cli-config")
            self.path = path

        def __enter__(self):
            try:
                with open(self.file, "rb") as f:
                    self.was = f.read()
            except FileNotFoundError:
                self.was = None
            # (a file without Tizen's own first line is ignored, and replaced with its defaults: so one made here has it)
            text = (self.was or b"").decode("latin-1") or "#This is generated by Tizen CLI! (1.2)\n"
            esc = self.path.replace("\\", "\\\\").replace(":", "\\:").replace("=", "\\=")
            esc = "".join(c if ord(c) < 128 else f"\\u{ord(c):04x}" for c in esc)   # (Java's own way for other letters)
            line = f"default.profiles.path={esc}"
            text = re.sub(r"(?m)^default\.profiles\.path=.*$", lambda _: line, text) if \
                re.search(r"(?m)^default\.profiles\.path=", text) else text + ("" if text.endswith("\n") else "\n") + line + "\n"
            with open(self.file, "wb") as f:
                f.write(text.encode("latin-1", "replace"))
            return self

        def __exit__(self, *exc):
            if self.was is None:
                try:
                    os.remove(self.file)
                except OSError:
                    pass
            else:
                with open(self.file, "wb") as f:
                    f.write(self.was)

    def _run_pty(self, exe, args, apw, dpw, timeout=300):
        """Run Samsung's packager under a pseudo-terminal, answering its password prompts (Linux, macOS)."""
        import pty
        import select
        import termios
        master, slave = pty.openpty()
        try:                                    # (no echo: what's typed isn't said back)
            attrs = termios.tcgetattr(slave)
            attrs[3] &= ~termios.ECHO
            termios.tcsetattr(slave, termios.TCSANOW, attrs)
        except termios.error:
            pass
        try:
            p = subprocess.Popen([exe, *args], stdin=slave, stdout=slave, stderr=slave, close_fds=True,
                                 start_new_session=True)
        except OSError as e:
            os.close(master)
            os.close(slave)
            raise SamsungTvError(f"Samsung's tizen wouldn't start: {e}", 500)
        os.close(slave)
        buf, said, end = "", 0, time.time() + timeout
        try:
            while True:
                if time.time() > end:
                    p.kill()
                    raise SamsungTvError("Samsung's packager didn't finish in time", 504)
                r, _, _ = select.select([master], [], [], 0.5)
                if r:
                    try:
                        chunk = os.read(master, 4096).decode("utf-8", "replace")
                    except OSError:
                        chunk = ""
                    if not chunk:
                        break
                    buf += chunk
                    tail = buf[said:].lower()
                    if re.search(r"author password:\s*$", tail):
                        os.write(master, (apw + "\n").encode())
                        said = len(buf)
                    elif re.search(r"distributor\d? password:\s*$", tail):
                        os.write(master, (dpw + "\n").encode())
                        said = len(buf)
                    elif re.search(r"\(n\)\s*\?\s*$", tail):
                        os.write(master, b"n\n")
                        said = len(buf)
                elif p.poll() is not None:
                    break
            p.wait(timeout=30)
        finally:
            os.close(master)
        return p.returncode, buf

    # ---------------------------------------------------------------- installing
    def update(self, ids=None, by="owner"):
        conf = self.conf()
        tvs = [t for t in conf["tvs"] if not ids or t["id"] in ids]
        if not tvs:
            raise SamsungTvError("Add a TV first" if not conf["tvs"] else "None of those TVs are on the list", 409)
        if not conf["profiles"]:
            raise SamsungTvError("Save the signing certificates first (Signing, above)", 409)
        self._job(self._update, by, [t["id"] for t in tvs], by)

    def _update(self, ids, by):
        version = self.app_version()
        results = []
        conf = self.conf()
        tvs = [t for t in conf["tvs"] if t["id"] in ids]
        for t in tvs:
            r = {"id": t["id"], "name": t["name"], "ok": False, "msg": ""}
            try:
                self._say("connecting", f"{t['name']}: connecting…", results=results)
                target = self._connect(t["host"])
                ver = self._capability(target)
                t["tizen"] = ver or t.get("tizen", "")
                variant = "wide" if ver and _version_tuple(ver) < (6,) else "square"
                profile = t.get("profile") or next(iter(conf["profiles"]), "")
                wgt = self.build(profile, variant)
                self._say("installing", f"{t['name']}: installing StormAmp {version}…", results=results)
                _, tizen, _, _ = self.tizen()
                rc, out = self._run(tizen, "install", "-n", "StormAmp.wgt", "-s", target, "--", os.path.dirname(wgt),
                                    timeout=300)
                low = out.lower()
                if "install completed" not in low and "successfully installed" not in low:
                    if "download failed[116]" in low or "[116]" in low:
                        raise SamsungTvError("The TV's storage is full: remove an app on it, then try again", 507)
                    if "certificate" in low or "signature" in low or "author" in low:
                        raise SamsungTvError("The TV refused the signature: its DUID may not be in these certificates "
                                             "(make them again in Certificate Manager with this TV connected)", 409)
                    tail = [l for l in out.strip().splitlines() if l.strip()][-1:] or ["no answer"]
                    raise SamsungTvError("Installing didn't work: " + tail[0][:200], 502)
                t["installed"], t["at"] = version, int(time.time())
                r.update(ok=True, msg=f"StormAmp {version} installed ✓")
            except SamsungTvError as e:
                r["msg"] = str(e)
            results.append(r)
        self._store_tv_fields(tvs)
        ok = sum(1 for r in results if r["ok"])
        self._say("done" if ok == len(results) else "partly",
                  f"Updated {ok} of {len(results)} TV{'s' if len(results) != 1 else ''}", results=results, by=by,
                  at=int(time.time()))

    # ---------------------------------------------------------------- getting Tizen's tools
    def fetch(self):
        if sys.platform not in INSTALLERS:
            raise SamsungTvError("Samsung has no Tizen command line tools for this kind of computer", 409)
        self._job(self._fetch, "fetch")

    def _fetch(self):
        name, size, sha = INSTALLERS[sys.platform]
        os.makedirs(self.data, exist_ok=True)
        part = os.path.join(self.data, name + ".part")
        self._say("fetching", "Getting Samsung's Tizen command line tools…", progress=0)
        req = urllib.request.Request(INSTALLER_BASE + name, headers={"User-Agent": "StormAmp"})
        h = hashlib.sha256()
        with urllib.request.urlopen(req, timeout=60) as r, open(part, "wb") as f:
            total = int(r.headers.get("Content-Length") or 0)
            got = 0
            while True:
                b = r.read(1 << 16)
                if not b:
                    break
                f.write(b)
                h.update(b)
                got += len(b)
                if got > size + (1 << 20):
                    raise SamsungTvError("That download was bigger than Samsung's installer should be: stopped", 502)
                if total:
                    with self.lock:
                        self.state["progress"] = int(got * 90 / total)
        if got != size or h.hexdigest() != sha:
            os.remove(part)
            raise SamsungTvError("Samsung's installer wasn't the file StormAmp expects (its size or SHA-256): "
                                 "nothing was run", 502)
        inst = part[:-5]
        os.replace(part, inst)
        if os.name != "nt":
            os.chmod(inst, 0o700)
        self._say("fetching", "Installing Samsung's Tizen command line tools (a few minutes)…", progress=92)
        tmp = self.own + ".new"
        shutil.rmtree(tmp, ignore_errors=True)
        shutil.rmtree(tmp + "-data", ignore_errors=True)
        env = dict(os.environ)
        if os.name == "nt":
            env["__COMPAT_LAYER"] = "RunAsInvoker"    # (its own folder only: no administrator needed)
        try:
            p = subprocess.run([inst, "--accept-license", tmp], input="\n\n", capture_output=True, text=True,
                               timeout=1800, env=env, creationflags=_NOWIN, encoding="utf-8", errors="replace")
        except subprocess.TimeoutExpired:
            raise SamsungTvError("Samsung's installer didn't finish in half an hour: stopped", 504)
        finally:
            try:
                os.remove(inst)
            except OSError:
                pass
        if not self._tools(tmp):
            shutil.rmtree(tmp, ignore_errors=True)
            tail = [l for l in (p.stdout + p.stderr).strip().splitlines() if l.strip()][-1:] or ["no answer"]
            raise SamsungTvError("Samsung's installer didn't finish: " + tail[0][:200], 502)
        # (its own data folder sits beside it as "<folder>-data", which sdk.info names: moved along with it)
        shutil.rmtree(self.own, ignore_errors=True)
        shutil.rmtree(self.own + "-data", ignore_errors=True)
        os.replace(tmp, self.own)
        if os.path.isdir(tmp + "-data"):
            os.replace(tmp + "-data", self.own + "-data")
        info = os.path.join(self.own, "sdk.info")
        try:
            with open(info, encoding="utf-8") as f:
                text = f.read()
            text = text.replace(tmp + "-data", self.own + "-data").replace(tmp, self.own)
            with open(info, "w", encoding="utf-8") as f:
                f.write(text)
        except OSError:
            pass
        self._say("fetched", "Samsung's Tizen tools are ready")

    def remove_fetched(self):
        if self.busy:
            raise SamsungTvError("Still busy: wait for it to finish", 409)
        shutil.rmtree(self.own, ignore_errors=True)
        shutil.rmtree(self.own + "-data", ignore_errors=True)

    def set_path(self, path):
        path = str(path or "").strip().strip('"')
        if path:
            if len(path) > 400:
                raise SamsungTvError("That path is too long")
            if os.path.basename(path).lower() in ("tizen", "tizen.bat", "sdb", "sdb.exe"):
                # (the tool itself given: its tizen-studio folder)
                path = os.path.dirname(path)
                while path and os.path.basename(path).lower() in ("bin", "ide", "tools"):
                    path = os.path.dirname(path)
            if not self._tools(path):
                raise SamsungTvError("There's no Tizen Studio there: give the tizen-studio folder (with tools\\sdb in it)")
        conf = self.conf()
        conf["tizenPath"] = path
        self._save(conf)

    def set_auto(self, on):
        conf = self.conf()
        conf["auto"] = bool(on)
        self._save(conf)

    # ---------------------------------------------------------------- the job, and where it's at
    def _say(self, phase, detail="", error="", **kw):
        with self.lock:
            self.state.update(phase=phase, detail=detail, error=error, **kw)

    def _job(self, fn, what, *a):
        with self.lock:
            if self.busy:
                raise SamsungTvError("Still busy with the last one: wait for it to finish", 409)
            self.busy = True
            self.state.update(phase="working", detail="", error="", progress=0, job=what)
            if what not in ("check", "find"):
                self.state["results"] = []

        def go():
            try:
                fn(*a)
            except SamsungTvError as e:
                self._say("error", error=str(e))
            except Exception as e:          # (anything else: said, not lost)
                self._say("error", error=f"{type(e).__name__}: {e}")
            finally:
                with self.lock:
                    self.busy = False
        threading.Thread(target=go, daemon=True, name="samsungtv").start()

    def info(self):
        root, _, _, where = self.tizen()
        conf = self.conf()
        version = self.app_version()
        with self.lock:
            st = dict(self.state)
            found = list(self.found)
        listed = {t["host"] for t in conf["tvs"]}
        return {**st, "busy": self.busy, "tizen": root or "", "tizenFrom": where or "", "chosen": conf["tizenPath"],
                "canFetch": sys.platform in INSTALLERS and not platform.machine().lower().startswith(("aarch", "arm")),
                "fetchMB": INSTALLERS.get(sys.platform, ("", 0, ""))[1] // (1 << 20), "licence": LICENCE,
                "docker": os.path.exists("/.dockerenv"), "app": version, "appOk": self._app_ok(),
                "addresses": self.own_addresses(), "auto": conf["auto"],
                "profiles": [{"name": n, "folder": p["folder"], "duids": len(p.get("duids") or []), "since": p.get("since")}
                             for n, p in conf["profiles"].items()],
                "tvs": [{k: t.get(k, "") for k in ("id", "name", "host", "model", "profile", "installed", "at", "tizen")}
                        | {"behind": bool(version) and _version_tuple(t.get("installed")) < _version_tuple(version)}
                        for t in conf["tvs"]],
                "found": [f for f in found if f["host"] not in listed]}

    # ---------------------------------------------------------------- automatic updates
    def start_auto(self):
        if self._auto:
            return
        self._auto = threading.Thread(target=self._auto_loop, daemon=True, name="samsungtv-auto")
        self._auto.start()

    def _auto_loop(self):
        time.sleep(120)
        while True:
            try:
                self.auto_once()
            except Exception:
                pass
            time.sleep(AUTO_EVERY)

    def auto_once(self):
        """One look: the TVs behind this server's TV app, updated if they answer and nothing's playing on a TV."""
        conf = self.conf()
        if not conf["auto"] or not conf["profiles"] or self.busy or not self.tizen()[0] or not self._app_ok():
            return False
        version = _version_tuple(self.app_version())
        behind = [t for t in conf["tvs"] if _version_tuple(t.get("installed")) < version]
        if not behind or self.tv_playing():
            return False
        # (only those answering now: one switched off waits for the next look)
        up = [t["id"] for t in behind if self._tv_info(t["host"], timeout=2)]
        if not up:
            return False
        try:
            self._job(self._update, "auto", up, "auto")
        except SamsungTvError:
            return False
        return True
