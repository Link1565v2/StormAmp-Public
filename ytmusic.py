"""YouTube Music for StormAmp: the same calls as tidal.Tidal (search, playlists, adding,
removing, moving), so tidal.Backup and the matching work on it unchanged, plus uploads.

There's no official YouTube Music API: this goes through ytmusicapi (pip), which speaks
YouTube Music's own web API, signed in with a browser session (a Google sign-in through a
Google Cloud client isn't used: YouTube Music has refused those from apps like StormAmp since
August 2025, and that code is gone, 2026-11-17). StormAmp opens a sign-in window of the default browser if it can (Brave,
  Chrome, Chromium, Edge or Firefox; else Edge, or whichever of them is installed), in a
  profile of StormAmp's own (cache/ytm-signin for Edge, cache/ytm-brave, ...: never the
  owner's everyday profile); once the owner has signed in there and closed it, it keeps that
  profile's YouTube cookies (DPAPI-encrypted). Google renews these cookies as they're used in a browser, so a kept copy goes stale: it's
  renewed from the profile (BrowserSignIn.renew), every few hours and whenever YouTube Music
  treats StormAmp as signed out.
Errors are tidal.TidalError, as for Tidal (status 401: sign in again).
"""
import base64
import json
import os
import re
import socket
import struct
import subprocess
import threading
import time
import urllib.parse
import urllib.request

from tidal import TidalError
from tidal import create_once
from tidal import names as tidal_names

ORIGIN = "https://music.youtube.com"
# what the renewal fetch says it is (a current desktop browser: YouTube serves the signed-in
# page to it, and it matches what the sign-in window would have reported)
AGENT = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
         "Chrome/131.0.0.0 Safari/537.36")
SIGNIN_URL = "https://accounts.google.com/ServiceLogin?service=youtube&continue=" + urllib.parse.quote(ORIGIN + "/")
WINDOWS = os.name == "nt"
NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)       # (no console window flashing up; Windows only)
_PF, _PF86, _LAD = (os.environ.get(k, "") for k in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"))

# The browsers the sign-in window can be. StormAmp reads the cookies through the Chromium
# ones' DevTools protocol, and Firefox's WebDriver BiDi ("engine"). "dir": its profile in
# cache/; "progid": the start of its Windows ProgId (the default browser's, in the
# registry); "desktop": its Linux .desktop names.
BROWSERS = {
    "edge": {"name": "Microsoft Edge", "exe": "msedge.exe", "dir": "ytm-signin", "progid": "MSEdge", "token": "Edg",
             "paths": [rf"{_PF86}\Microsoft\Edge\Application\msedge.exe", rf"{_PF}\Microsoft\Edge\Application\msedge.exe"],
             "linux": ["microsoft-edge", "microsoft-edge-stable"], "desktop": ["microsoft-edge"]},
    "brave": {"name": "Brave", "exe": "brave.exe", "dir": "ytm-brave", "progid": "Brave", "token": None,
              "paths": [rf"{_PF}\BraveSoftware\Brave-Browser\Application\brave.exe",
                        rf"{_PF86}\BraveSoftware\Brave-Browser\Application\brave.exe",
                        rf"{_LAD}\BraveSoftware\Brave-Browser\Application\brave.exe"],
              "linux": ["brave-browser", "brave"], "desktop": ["brave-browser", "brave"]},
    "chrome": {"name": "Google Chrome", "exe": "chrome.exe", "dir": "ytm-chrome", "progid": "ChromeHTML", "token": None,
               "paths": [rf"{_PF}\Google\Chrome\Application\chrome.exe", rf"{_PF86}\Google\Chrome\Application\chrome.exe",
                         rf"{_LAD}\Google\Chrome\Application\chrome.exe"],
               "linux": ["google-chrome", "google-chrome-stable"], "desktop": ["google-chrome"]},
    "chromium": {"name": "Chromium", "exe": "chrome.exe", "dir": "ytm-chromium", "progid": "Chromium", "token": None,
                 "paths": [rf"{_LAD}\Chromium\Application\chrome.exe"],
                 "linux": ["chromium", "chromium-browser"], "desktop": ["chromium", "chromium-browser"]},
    "firefox": {"name": "Firefox", "exe": "firefox.exe", "dir": "ytm-firefox", "progid": "FirefoxURL", "token": None,
                "engine": "firefox",
                "paths": [rf"{_PF}\Mozilla Firefox\firefox.exe", rf"{_PF86}\Mozilla Firefox\firefox.exe",
                          rf"{_LAD}\Mozilla Firefox\firefox.exe"],
                "linux": ["firefox", "firefox-esr"], "desktop": ["firefox", "firefox-esr", "org.mozilla.firefox"]},
}
FALLBACK = ["edge", "chrome", "brave", "chromium", "firefox"]      # (when the default browser isn't one of them)
OTHER = {"Opera": "Opera", "opera": "Opera", "Vivaldi": "Vivaldi", "vivaldi": "Vivaldi",
         "Safari": "Safari"}       # (known, but not usable for the sign-in window)
# Firefox's sign-in profile: no first-run pages or default-browser question (it's StormAmp's own)
FIREFOX_PREFS = """user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("browser.aboutwelcome.enabled", false);
user_pref("datareporting.policy.dataSubmissionPolicyBypassNotification", true);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
user_pref("browser.tabs.warnOnClose", false);
"""


def default_browser():
    """The default web browser: (kind in BROWSERS, or None; its name, or None if unknown)."""
    if WINDOWS:
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                                r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice") as k:
                pid = winreg.QueryValueEx(k, "ProgId")[0]
        except OSError:
            return None, None
        for kind, b in BROWSERS.items():
            if pid.startswith(b["progid"]):
                return kind, b["name"]
        return None, next((n for k, n in OTHER.items() if pid.startswith(k)), pid)
    try:
        d = subprocess.run(["xdg-settings", "get", "default-web-browser"], capture_output=True, text=True, timeout=10).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        return None, None
    d = d[:-len(".desktop")] if d.endswith(".desktop") else d
    for kind, b in BROWSERS.items():
        if d in b["desktop"]:
            return kind, b["name"]
    return None, next((n for k, n in OTHER.items() if k.lower() in d.lower()), d or None)


def browser_path(kind):
    """Where `kind`'s program is, or None if it isn't installed."""
    b = BROWSERS[kind]
    if WINDOWS:
        return next((p for p in b["paths"] if p and os.path.isfile(p)), None)
    import shutil
    return next((p for p in map(shutil.which, b["linux"]) if p), None)


def pick_browser():
    """The browser for a new sign-in window: the default one if it can be, else the first
    installed of FALLBACK. (kind or None, why: a note when it isn't the default)."""
    kind, name = default_browser()
    if kind and browser_path(kind):
        return kind, None
    other = next((k for k in FALLBACK if browser_path(k)), None)
    if not other:
        return None, None
    why = (f"{name}, your default browser, can't be used for it yet" if name and not kind else
           f"{name}, your default browser, isn't where StormAmp looks for it" if kind else None)
    return other, why
UPLOAD_TYPES = ("mp3", "m4a", "wma", "flac", "ogg")
UPLOAD_LIMIT = 300 * 1024 * 1024
SPECIAL = {"LM", "SE"}           # Liked Music and saved episodes: not playlists of the owner's


def available():
    """None if ytmusicapi is installed, else what to do."""
    try:
        import ytmusicapi  # noqa: F401
        return None
    except ImportError:
        return "ytmusicapi isn't installed: run  python -m pip install --user ytmusicapi  then restart StormAmp"


def _status(e):
    m = re.search(r"HTTP (\d{3})", str(e))
    return int(m.group(1)) if m else None


def _signin_trouble(e):
    """An error that means this sign-in isn't accepted (try the other one)."""
    return _status(e) in (400, 401, 403) or "oauth" in str(e).lower() or "invalid_grant" in str(e)


def _lapsed(e):
    """An error that means YouTube Music has signed this sign-in out (not a bad request or a
    network hiccup): shown on the owner's page as signed out."""
    return _status(e) in (401, 403) or "oauth" in str(e).lower() or "invalid_grant" in str(e) or _blank(e)


def _blank(e):
    """A page with nothing on it (YouTube Music's answer to a half-lapsed sign-in: it still
    lists the library, but a playlist reads as a bare page), or the account menu with no
    account in it (signed out)."""
    return isinstance(e, KeyError) and ("Unable to find 'contents'" in str(e) or "activeAccountHeaderRenderer" in str(e))


def _offline(e):
    """The app on their computer, which their calls go through, isn't there or wouldn't make
    the call (ytmrelay): said as it is, and not asked again."""
    return type(e).__module__ == "ytmrelay" and type(e).__name__ in ("Offline", "Refused")


def _passing(e):
    """Worth asking again: the network, YouTube's own trouble (5xx), or an empty or
    garbled answer (which YouTube Music sends now and then; the next one is fine)."""
    return isinstance(e, (OSError, ValueError)) or (_status(e) or 0) >= 500


def _song(r, uploaded=False):
    """A YouTube Music song (search result, playlist entry or upload) shaped like the library's tracks."""
    artists = [a.get("name") or "" for a in r.get("artists") or [] if a]
    album = r.get("album")
    secs = r.get("duration_seconds")
    if secs is None and r.get("duration"):
        parts = [int(x) for x in str(r["duration"]).split(":") if x.isdigit()]
        secs = sum(p * 60 ** i for i, p in enumerate(reversed(parts)))
    return {"ratingKey": r.get("videoId") or "", "title": r.get("title") or "",
            "artist": ", ".join(a for a in artists if a), "albumArtist": artists[0] if artists else "",
            "album": (album.get("name") if isinstance(album, dict) else album) or "", "albumType": None,
            "duration": int((secs or 0) * 1000), "explicit": bool(r.get("isExplicit")), "file": "",
            **({"uploaded": True} if uploaded else {})}


def _entry_name(r):
    """A playlist entry's "Title – Artist", for a message ("" if YouTube Music gave neither)."""
    artists = ", ".join(a.get("name") or "" for a in r.get("artists") or [] if a and a.get("name"))
    return " – ".join(x for x in (r.get("title") or "", artists) if x)


# ---------------------------------------------------------------- browser session (uploads)
# ---------------------------------------------------------------- staying signed in
# Google rotates a few of a web session's cookies as it's used, and a kept copy that never
# changes goes stale (2 to 4 hours). A browser does it by being open; StormAmp did it by
# opening music.youtube.com in its own browser profile every hour (BrowserSignIn.renew), which
# only the owner, on the StormAmp PC, can do. Asking for the same page over HTTP hands back the
# same cookies - the three that rotate - so anybody's session can be kept alive from the
# server. (tools/dev/ytm_renew_probe.py: the API calls themselves renew nothing; it has to be the
# page. tools/dev/ytm_renew_diff.py: the browser renewal changes those three and nothing else.)
ROTATE = ("SIDCC", "__Secure-1PSIDCC", "__Secure-3PSIDCC")
# What a signed-in session is made of: what ytmusicapi signs its requests with, what keeps it
# signed in, and the few YouTube wants alongside. Anything else a browser sent (what you last
# searched for, your settings, the ads cookies) is left behind rather than kept here.
KEEP = ("SID", "HSID", "SSID", "APISID", "SAPISID", "LOGIN_INFO",
        "__Secure-1PAPISID", "__Secure-3PAPISID", "__Secure-1PSID", "__Secure-3PSID",
        "__Secure-1PSIDTS", "__Secure-3PSIDTS", "VISITOR_INFO1_LIVE", "YSC") + ROTATE


def only_needed(header):
    """The sign-in cookies out of a whole browser's worth, in the order they came."""
    got = cookies_of(header)
    # (and any newer __Secure-1P/3P...SID... one: Google adds to those, and a sign-in without it is refused)
    return "; ".join(f"{k}={v}" for k, v in got.items()
                     if k in KEEP or (k.startswith(("__Secure-1P", "__Secure-3P")) and "SID" in k))


# Which of the browser's Google accounts a session is for (2026-12-23): its place among them, and the
# channel's id if it's a channel of its own (a brand account). YouTube Music's own requests say so in
# headers, and without them it answers for the first account, or as signed out. Kept in the one saved
# string with the cookies, under names no cookie can have, and taken out again before anything's sent.
ACCOUNT = {"@authuser": "x-goog-authuser", "@pageid": "x-goog-pageid"}


def for_account(cookie, authuser=None, pageid=None):
    """The session's string, marked as for that account (0 and no channel: as it is)."""
    user, page = str(authuser if authuser is not None else ""), str(pageid or "")
    marks = ([f"@authuser={user}"] if re.fullmatch(r"[1-9]\d?", user) else []) \
        + ([f"@pageid={page}"] if re.fullmatch(r"\d{5,30}", page) else [])
    return "; ".join([cookie, *marks])


def split_account(cookie):
    """(the cookies alone, the headers saying which account they're for)"""
    got = cookies_of(cookie)
    if not any(k in got for k in ACCOUNT):
        return cookie, {"x-goog-authuser": "0"}
    return ("; ".join(f"{k}={v}" for k, v in got.items() if k not in ACCOUNT),
            {"x-goog-authuser": "0", **{h: got[k] for k, h in ACCOUNT.items() if k in got}})


def cookies_of(header):
    """A cookie header as {name: value}, in the order it was written."""
    out = {}
    for kv in (header or "").split(";"):
        if "=" in kv:
            name, value = kv.split("=", 1)
            if name.strip():
                out[name.strip()] = value.strip()
    return out


def merge_cookies(header, fresh):
    """The session's cookies with the renewed ones in: the old order kept, new names added at
    the end, and anything Google didn't mention left as it was."""
    got = cookies_of(header)
    for name, value in (fresh or {}).items():
        if name and value:
            got[name] = value
    return "; ".join(f"{k}={v}" for k, v in got.items())


def renew_fetch(cookie, timeout=30):
    """A session's cookies after asking YouTube Music for its page: the renewed cookie header,
    or None if nothing came back to renew (which is how a lapsed sign-in looks here - the page
    is served to anyone, signed in or not, so what tells them apart is whether Google bothers
    to rotate anything). Only reads: it asks for a page, nothing else."""
    import requests
    s = requests.Session()
    try:
        r = s.get(ORIGIN + "/", headers={"cookie": split_account(cookie)[0], "user-agent": AGENT,
                                         "accept-language": "en-US,en;q=0.9"}, timeout=timeout)
    except requests.RequestException as e:
        raise TidalError(f"Couldn't reach YouTube Music to renew the sign-in: {e}", 502) from None
    if r.status_code != 200:
        raise TidalError(f"YouTube Music answered {r.status_code} when renewing the sign-in", 502)
    fresh = {c.name: c.value for c in s.cookies}
    if not any(n in fresh for n in ROTATE):
        return None                        # (nothing rotated: it isn't a signed-in session any more)
    return merge_cookies(cookie, fresh)


def session_headers(cookie):
    """The request headers ytmusicapi uses for a signed-in web session, from its cookies."""
    from ytmusicapi.helpers import initialize_headers
    h = dict(initialize_headers())
    cookie, account = split_account(cookie)
    h.update({"cookie": cookie, **account, "origin": ORIGIN, "x-origin": ORIGIN,
              "authorization": "SAPISIDHASH 0_0"})  # worked out afresh for each request
    return h


class _WS:
    """Just enough of a WebSocket client for a Chromium browser's DevTools protocol, and
    Firefox's WebDriver BiDi (the same shape of messages)."""

    def __init__(self, url):
        u = urllib.parse.urlparse(url)
        self.s = socket.create_connection((u.hostname, u.port), timeout=15)
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((f"GET {u.path} HTTP/1.1\r\nHost: {u.hostname}:{u.port}\r\nUpgrade: websocket\r\n"
                        f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.s.recv(4096)
            if not chunk:
                raise OSError("DevTools closed the connection")
            head += chunk
        if b" 101 " not in head.split(b"\r\n")[0]:
            raise OSError("DevTools refused the connection")
        self.buf = head.split(b"\r\n\r\n", 1)[1]
        self.n = 0

    def _read(self, n):
        while len(self.buf) < n:
            chunk = self.s.recv(65536)
            if not chunk:
                raise OSError("DevTools closed the connection")
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def _send(self, opcode, data):
        mask = os.urandom(4)
        n = len(data)
        head = bytes([0x80 | opcode]) + (bytes([0x80 | n]) if n < 126 else
                                         bytes([0x80 | 126]) + struct.pack(">H", n) if n < 65536 else
                                         bytes([0x80 | 127]) + struct.pack(">Q", n))
        self.s.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def _message(self):
        data = b""
        while True:
            b0, b1 = self._read(2)
            n = b1 & 0x7F
            if n == 126:
                n = struct.unpack(">H", self._read(2))[0]
            elif n == 127:
                n = struct.unpack(">Q", self._read(8))[0]
            payload = self._read(n)
            op = b0 & 0x0F
            if op == 8:
                raise OSError("DevTools closed the connection")
            if op == 9:
                self._send(10, payload)
                continue
            if op in (0, 1, 2):
                data += payload
                if b0 & 0x80:
                    return data

    def call(self, method, params=None):
        self.n += 1
        self._send(1, json.dumps({"id": self.n, "method": method, "params": params or {}}).encode())
        while True:
            msg = json.loads(self._message())
            if msg.get("id") == self.n:
                if "error" in msg:
                    e = msg["error"]        # (DevTools: {"message"}; WebDriver BiDi: a code, with "message" beside it)
                    raise OSError(e.get("message") if isinstance(e, dict) else f"{e}: {msg.get('message', '')}")
                return msg.get("result") or {}

    def close(self):
        try:
            self.s.close()
        except OSError:
            pass


class _NoBiDi(Exception):
    """Firefox didn't say where its WebDriver BiDi is."""


# held while StormAmp has its own hidden browser on a sign-in profile (renewing, or reading
# the cookies), so opening the sign-in window then doesn't close it partway through
_reading = threading.Lock()


class BrowserSignIn:
    """A sign-in window (a Chromium browser, `kind` in BROWSERS: by default pick_browser()'s,
    in a profile of its own in `folder`) on this PC. The owner signs in to YouTube Music there
    themself, then closes it. Google refuses sign-in in a browser that's being
    remote-controlled, so the window is the plain browser; once it's closed, the browser is
    started again on the same profile, hidden and with its debugging port on, only to read
    the cookies it kept (no page is loaded)."""

    def __init__(self, folder, kind=None):
        self.kind, self.why = (kind, None) if kind else pick_browser()
        b = BROWSERS[self.kind or "edge"]
        self.name, self.exe_name, self.engine = b["name"], b["exe"], b.get("engine", "chromium")
        self.profile = os.path.join(folder, b["dir"])
        self.edge = browser_path(self.kind) if self.kind else None     # (the browser's program; the name is from when it was Edge only)

    def _in_use(self):
        """Is the browser running on the profile? (on Windows it holds its lockfile open while
        it is; elsewhere it leaves a SingletonLock link)"""
        fx = self.engine == "firefox"
        if not WINDOWS:
            return os.path.lexists(os.path.join(self.profile, "lock" if fx else "SingletonLock"))
        try:
            with open(os.path.join(self.profile, "parent.lock" if fx else "lockfile"), "a"):
                return False
        except FileNotFoundError:
            return False
        except PermissionError:
            return True

    def _processes(self, hidden_only):
        """The ids of the browser's main processes on this profile (only the hidden ones, if
        `hidden_only`)."""
        # (a helper process, not the browser; and the hidden ones are told by their debugging
        # port, which the sign-in window never has: Firefox drops -headless from its own)
        child = "-contentproc" if self.engine == "firefox" else "--type="
        try:
            if not WINDOWS:
                out = subprocess.run(["pgrep", "-af", "--", self.profile], capture_output=True, text=True, timeout=30).stdout.splitlines()
                return [ln.split()[0] for ln in out if ln.strip() and child not in ln and (not hidden_only or "remote-debugging-port" in ln)]
            ps = (f"Get-CimInstance Win32_Process -Filter \"Name='{self.exe_name}'\" | Where-Object {{ $_.CommandLine -like '*"
                  + self.profile.replace("'", "''") + f"*' -and $_.CommandLine -notlike '*{child}*'"
                  + (" -and $_.CommandLine -like '*remote-debugging-port*'" if hidden_only else "") + " } | ForEach-Object { $_.ProcessId }")
            return subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=30,
                                  creationflags=NOWIN).stdout.split()
        except (OSError, subprocess.TimeoutExpired):
            return []

    def _kill(self, pids, force):
        for pid in pids:
            if WINDOWS:
                subprocess.run(["taskkill", "/PID", pid, *(["/T", "/F"] if force else [])], capture_output=True, creationflags=NOWIN)
            else:
                import signal
                try:
                    os.kill(int(pid), signal.SIGKILL if force else signal.SIGTERM)
                except (OSError, ValueError):
                    pass

    def _leftovers(self):
        """Hidden browsers StormAmp started on the profile (to read or renew its cookies) and
        never closed (StormAmp was stopped partway through): their main processes' ids. Not
        the sign-in window itself, which isn't hidden."""
        return self._processes(hidden_only=True)

    def free(self):
        """Is the profile free (no Edge on it)? A hidden Edge left on it is closed first (one
        left running meant every renewal gave up, "the sign-in window is open", until the
        kept sign-in lapsed). False while the sign-in window itself is open."""
        if not self._in_use():
            return True
        pids = self._leftovers()
        self._kill(pids, force=True)
        if pids:
            print(f"YouTube Music: closed {len(pids)} hidden {self.name} left on the sign-in profile", flush=True)
        for _ in range(50):
            if not self._in_use():
                return True
            time.sleep(0.2)
        return False

    def open(self):
        if not self.edge:
            raise TidalError("The sign-in window needs Brave, Chrome, Chromium, Edge or Firefox on the StormAmp PC, and none is installed")
        if _reading.locked():
            raise TidalError("StormAmp is renewing the sign-in right now (about 20 seconds): try again in a moment", 409)
        if not self.free():
            raise TidalError("The sign-in window is already open on the StormAmp PC", 409)
        os.makedirs(self.profile, exist_ok=True)
        if self.engine == "firefox":
            self._firefox_prefs()
            args = [self.edge, "-profile", self.profile, "-no-remote", "-new-window", SIGNIN_URL]
        else:
            args = [self.edge, f"--user-data-dir={self.profile}", "--no-first-run", "--no-default-browser-check",
                    "--disable-background-mode", "--window-size=520,760", f"--app={SIGNIN_URL}"]
        subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            time.sleep(0.2)
            if self._in_use():
                return
        raise TidalError("The sign-in window didn't start")

    def cookie(self):
        """None while the window is open; once it's closed, the YouTube cookie header."""
        if self._in_use():
            return None
        with _reading:
            return self._header(self._read())

    @staticmethod
    def _header(all_cookies):
        cookies = [c for c in all_cookies if c.get("domain", "").lstrip(".") in ("youtube.com", "music.youtube.com")]
        if not {"__Secure-3PAPISID", "SAPISID"} <= {c["name"] for c in cookies}:
            raise TidalError("The sign-in window was closed without signing in to YouTube Music", 400)
        return "; ".join(f"{c['name']}={c['value']}" for c in cookies)

    def renew(self, wait=20):
        """The profile's YouTube cookie header once Google has renewed it: YouTube Music is
        opened in the profile, unseen, for `wait` seconds (as an open tab, which is what
        renews them), then its cookies read. None if the sign-in window is open (or there's
        no profile); TidalError (400) if the profile isn't signed in any more."""
        if not self.edge or not os.path.isdir(self.profile):
            return None
        with _reading:
            if not self.free():
                return None
            return self._header(self._read(ORIGIN + "/", wait))

    def _version(self):
        """The browser's version ("130.0.6723.92"): from its version folder (Windows), or
        from what it says (`--version`), or a likely one. (Brave's version
        folder starts with its Chromium's major number: "157.1.99.55".)"""
        try:
            vs = [d for d in os.listdir(os.path.dirname(self.edge)) if re.fullmatch(r"\d+\.\d+\.\d+\.\d+", d)]
            if vs:
                return max(vs, key=lambda d: tuple(int(x) for x in d.split(".")))
        except OSError:
            pass
        if not WINDOWS:
            try:
                m = re.search(r"(\d+\.\d+\.\d+\.\d+)", subprocess.run([self.edge, "--version"], capture_output=True,
                                                                     text=True, timeout=15).stdout)
                if m:
                    return m.group(1)
            except (OSError, subprocess.TimeoutExpired):
                pass
        return "130.0.0.0"

    def _agent(self):
        """The browser's own user agent (a hidden one says it's "Headless", which Google may
        not like): Chrome's, plus Edge's "Edg/" for Edge. Brave says it's Chrome."""
        v = self._version()
        major = v.split(".")[0]
        system = "Windows NT 10.0; Win64; x64" if WINDOWS else "X11; Linux x86_64"
        token = BROWSERS[self.kind or "edge"]["token"]
        return (f"Mozilla/5.0 ({system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{major}.0.0.0 Safari/537.36"
                + (f" {token}/{v}" if token else ""))

    def _firefox_prefs(self):
        p = os.path.join(self.profile, "user.js")
        if not os.path.exists(p):
            with open(p, "w", encoding="utf-8") as f:
                f.write(FIREFOX_PREFS)

    def _settle(self):
        """Once the hidden browser is told to close: wait for the profile to be let go of
        (or close what's left)."""
        for _ in range(50):
            if not self._in_use():
                return
            time.sleep(0.2)
        self.free()      # (still there: the browser itself outlived the process started)

    def _read_firefox(self, url, wait, again=True):
        """_read, for Firefox: started hidden with WebDriver BiDi on (it says on stderr where),
        a session opened, its cookies listed, then closed through it. Once, on a first run,
        Firefox handed itself off to a new process that said nothing: then what it left is
        closed and it's tried once more."""
        try:
            return self._read_firefox1(url, wait)
        except _NoBiDi:
            if not again:
                raise TidalError("Couldn't read the sign-in window's cookies (Firefox didn't start)") from None
            print("YouTube Music: Firefox didn't say where WebDriver BiDi was: trying again", flush=True)
            self.free()
            return self._read_firefox(url, wait, again=False)

    def _read_firefox1(self, url, wait):
        import queue
        os.makedirs(self.profile, exist_ok=True)
        self._firefox_prefs()
        proc = subprocess.Popen([self.edge, "-profile", self.profile, "-no-remote", "-headless", "-wait-for-browser",
                                 "--remote-debugging-port", "0", url],
                                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, errors="replace", creationflags=NOWIN)
        lines = queue.Queue()
        threading.Thread(target=lambda: [lines.put(ln) for ln in proc.stderr], daemon=True).start()
        ws = None
        try:
            until = time.time() + 30
            while not ws and time.time() < until:
                try:
                    m = re.search(r"WebDriver BiDi listening on (ws://\S+)", lines.get(timeout=1))
                except queue.Empty:
                    if proc.poll() is not None:
                        break
                    continue
                if m:
                    ws = _WS(m.group(1).rstrip("/") + "/session")
            if not ws:
                raise _NoBiDi()
            ws.call("session.new", {"capabilities": {}})
            time.sleep(wait)
            out = []
            for c in ws.call("storage.getCookies", {}).get("cookies") or []:
                v = c.get("value")
                out.append({**c, "value": v.get("value", "") if isinstance(v, dict) else v})
            return out
        finally:
            if ws:
                try:
                    ws.call("browser.close")
                except OSError:
                    pass
                ws.close()
            try:
                proc.wait(15)
            except subprocess.TimeoutExpired:
                proc.kill()
            self._settle()

    def _read(self, url="about:blank", wait=0):
        """All the profile's cookies, from the browser started hidden on it (on `url`, for
        `wait` seconds first)."""
        if self.engine == "firefox":
            return self._read_firefox(url, wait)
        port_file = os.path.join(self.profile, "DevToolsActivePort")
        if os.path.exists(port_file):
            os.remove(port_file)
        page = [f"--user-agent={self._agent()}", "--window-size=1280,900"] if wait else []
        proc = subprocess.Popen([self.edge, f"--user-data-dir={self.profile}", "--headless=new", "--remote-debugging-port=0",
                                 "--no-first-run", "--disable-background-mode", *page, url],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        ws = None
        try:
            for _ in range(100):  # the browser writes the port it took once it's ready
                time.sleep(0.2)
                try:
                    with open(port_file, encoding="utf-8") as f:
                        port, path = f.read().split()[:2]
                    ws = _WS(f"ws://127.0.0.1:{port}{path}")
                    break
                except (OSError, ValueError):
                    continue
            if not ws:
                raise TidalError(f"Couldn't read the sign-in window's cookies ({self.name} didn't start)")
            time.sleep(wait)
            return ws.call("Storage.getCookies").get("cookies") or []
        finally:
            if ws:
                try:
                    ws.call("Browser.close")
                except OSError:
                    pass
                ws.close()
            try:
                proc.wait(15)
            except subprocess.TimeoutExpired:
                proc.kill()
            self._settle()      # (the profile is let go of a moment later)

    def close(self):
        """Close the window if it's still open (given up waiting)."""
        if not self._in_use():
            return
        self._kill(self._processes(hidden_only=False), force=False)


# ---------------------------------------------------------------- API
class YTMusic:
    """Someone's YouTube Music: `session` is the browser session's headers, or `relay` the
    app on their own computer that signs and sends the calls."""

    def __init__(self, session=None, renew=None, on_auth=None, relay=None):
        from ytmusicapi import YTMusic as Api
        if relay is not None:
            # their session is on their own computer (ytmrelay): the calls go there to be
            # signed and sent, and ytmusicapi is handed a session-shaped stand-in to work with
            import ytmrelay
            try:        # (ytmusicapi asks YouTube Music for a visitor id there and then)
                self.session = Api(session_headers(ytmrelay.STANDIN_COOKIE), requests_session=ytmrelay.Session(relay))
            except ytmrelay.Offline as e:
                raise TidalError(str(e), 503) from None
            renew = None            # (keeping it alive is the app's job, there)
        else:
            self.session = Api(dict(session)) if session else None
        self._seen = {}      # videoId -> song, from searches and playlists
        self._withdrawn = {}  # playlist id -> its entries with no video any more, when last read (withdrawn)
        self._locks = {id(x): threading.Lock() for x in (self.session,) if x}  # ytmusicapi isn't thread-safe
        # renew(): the browser session's headers renewed (from the sign-in window's profile),
        # or None if that can't be done now
        self.renew = renew
        # on_auth("session", None | the error, the call's name): each time YouTube
        # Music takes or refuses the sign-in, so the owner's page can say which works
        self.on_auth = on_auth

    def _auth(self, api, err, name=None):
        if self.on_auth and api is not None:
            try:
                self.on_auth("session", err, name)
            except Exception as e:      # (never in the way of the call itself)
                print(f"YouTube Music: noting the sign-in failed: {e!r}", flush=True)

    def check(self):
        """Try the sign-in (reported to on_auth): {"session": None or the error}, or {} without one."""
        out = {}
        for api in [x for x in (self.session,) if x]:
            try:
                with self._locks[id(api)]:
                    api.get_account_info()
                self._auth(api, None, "get_account_info")
                out["session"] = None
            except Exception as e:
                if _lapsed(e):
                    self._auth(api, e, "get_account_info")
                out["session"] = e
        return out

    def _renewed(self):
        """Swap in a renewed browser session: True if there is one."""
        if not (self.session and self.renew):
            return False
        headers = self.renew()
        if not headers:
            return False
        from ytmusicapi import YTMusic as Api
        api = Api(dict(headers))
        self._locks[id(api)] = threading.Lock()
        self.session = api
        return True

    def _call(self, name, *a, uploads=False, once=False, **k):
        """once: a call that mustn't be made twice (adding songs: made again after an answer that was only lost
        or garbled, the songs went in twice - audit 2026-11-27). Its error is said instead, and the next sync
        reads what's there and adds only what's missing. (Signed out is still tried again: nothing was done.)"""
        try:
            return self._call1(name, *a, uploads=uploads, once=once, **k)
        except TidalError as e:
            # the browser session refused: renew it and try again, once
            if e.status != 401 or not self._renewed():
                raise
            return self._call1(name, *a, uploads=uploads, once=once, **k)

    def _call1(self, name, *a, uploads=False, once=False, **k):
        apis = [x for x in (self.session,) if x]
        if not apis:
            raise TidalError("Sign in to YouTube Music first" if not uploads else
                             "Uploads need the YouTube Music sign-in window (Set Up › Sign in for uploads)", 401)
        first = None        # (the first sign-in's error is the one reported)
        for api in apis:
            for attempt in range(3):
                try:
                    with self._locks[id(api)]:
                        out = getattr(api, name)(*a, **k)
                    self._auth(api, None, name)
                    return out
                except Exception as e:
                    last = e
                    # (the app on their computer being closed isn't worth asking again about)
                    if _signin_trouble(e) or attempt == 2 or not _passing(e) or _offline(e) or once:
                        break
                    time.sleep(2 * (attempt + 1))
            if _lapsed(last):
                self._auth(api, last, name)
            first = first or last
            # whatever went wrong, the other sign-in (if there is one) is tried
        if _blank(first):
            # taken as signed out, so the browser session is renewed and the call tried again
            raise TidalError("YouTube Music sent back an empty page: its sign-in has lapsed", 401) from None
        if _offline(first):
            # said as it is: it's the whole of what's wrong, and what to do about it
            raise TidalError(str(first), first.status) from None
        status = _status(first)
        print(f"YouTube Music: {name} failed: {first!r}", flush=True)
        if isinstance(first, ValueError) and not status:     # (json's "Expecting value": a page that isn't an answer)
            raise TidalError(f"YouTube Music sent back something that isn't an answer ({name.replace('_', ' ')}), "
                             f"{'so it was left at that' if once else 'three times'}: try again in a minute ({first})") from None
        raise TidalError(f"YouTube Music: {first}", 401 if status in (401, 403) else status) from None

    def _keep(self, song):
        if song["ratingKey"]:
            self._seen[song["ratingKey"]] = song
        return song

    # ---- account
    def me(self):
        info = self._call("get_account_info")
        return {"name": info.get("accountName") or "", "handle": info.get("channelHandle") or ""}

    def session_me(self):
        info = self._call("get_account_info", uploads=True)
        return {"name": info.get("accountName") or "", "handle": info.get("channelHandle") or ""}

    # ---- catalogue
    def search(self, query, limit=10):
        """Song ids for a search, best first: YouTube Music's songs, then the owner's uploads."""
        ids = [self._keep(_song(r))["ratingKey"] for r in self._call("search", query[:200], filter="songs", limit=limit)
               if r.get("videoId")][:limit]
        if self.session:
            try:
                ids += [self._keep(_song(r, True))["ratingKey"] for r in self._call("search", query[:200], scope="uploads", limit=5, uploads=True)
                        if r.get("videoId")][:5]
            except TidalError:
                pass  # uploads are a bonus here
        return list(dict.fromkeys(ids))

    def tracks(self, ids):
        out = []
        for i in ids:
            if i not in self._seen:
                try:
                    d = self._call("get_song", i).get("videoDetails") or {}
                except TidalError:
                    continue
                if d.get("videoId"):
                    self._keep({"ratingKey": d["videoId"], "title": d.get("title") or "", "artist": d.get("author") or "",
                                "albumArtist": d.get("author") or "", "album": "", "albumType": None,
                                "duration": int(d.get("lengthSeconds") or 0) * 1000, "explicit": False, "file": ""})
            if i in self._seen:
                out.append(dict(self._seen[i]))
        return out

    # ---- playlists
    def my_playlists(self, renewed=None):
        """The owner's YouTube Music playlists: [{"id", "name", "description", "count", "modified", "image"}]."""
        out = []
        for p in self._call("get_library_playlists", limit=None):
            if p.get("playlistId") in SPECIAL or not p.get("playlistId"):
                continue
            count = re.sub(r"\D", "", str(p.get("count") or "0")) or "0"
            thumbs = p.get("thumbnails") or []
            # ("countKnown": YouTube Music gave a count; without one, the 0 here is a guess, and Both
            # Ways mustn't take the playlist as empty from it, audit 2026-11-17)
            out.append({"id": p["playlistId"], "name": p.get("title") or "", "description": p.get("description") or "",
                        "count": int(count), "countKnown": bool(re.search(r"\d", str(p.get("count") or ""))),
                        "modified": None, "image": thumbs[-1]["url"] if thumbs else None})
        if not out:
            # A signed-out sign-in reads as an empty library (no error), which would look like
            # every playlist had gone (and a sync would make them again): make sure it's real.
            try:
                self.me()
            except TidalError:
                if renewed is None and self._renewed():      # (a stale copy of the browser's sign-in)
                    return self.my_playlists(renewed=True)
                raise TidalError("YouTube Music has signed StormAmp out, and the sign-in window's session couldn't "
                                 "be renewed. Sign in again in the YT Music tab (Uploads: Sign out, then Sign in for uploads)", 401) from None
        return out

    # (said with a playlist that can't be told gone from still there, for when it was deleted on purpose)
    UNSURE = "If you deleted it on YouTube Music yourself, stop syncing this playlist, then set it up again"

    def playlist(self, pid):
        """{"id", "name", "description"}, or None if it's gone. Gone means YouTube Music itself says there's no
        such playlist (a failed read isn't taken as gone: a sync would make it again).
        (audit 4 Dec: it was "not among the owner's playlists", and that list can come back short with no error -
        ytmusicapi stops at a page with nothing on it - so a copy that was still there read as deleted, and the
        nightly sync made a second playlist of the same name. Now one that isn't listed is asked for itself: only
        its own "not found" is gone; found, it's there, whatever the list said; any other answer isn't known, and
        is an error, so that playlist's sync is left for this time and nothing is made.)"""
        listed = pid in {p["id"] for p in self.my_playlists()}
        try:
            p = self._call("get_playlist", pid, limit=1)
        except TidalError as e:
            if listed:
                raise
            if e.status == 404:
                return None             # (not listed, and no such playlist: deleted)
            if e.status == 401:
                # (signed out - or only this playlist's page that's bare? The account is asked: signed out, it's
                # said as that; signed in, it's this playlist that isn't known)
                self.me()
            print(f"YouTube Music: a playlist ({pid}) wasn't among those listed, and asking for it failed ({e}): "
                  "not taken as deleted, left as it is until the next sync", flush=True)
            raise TidalError("YouTube Music didn't list this playlist, and couldn't say whether it's still there "
                             f"({e}): it's left as it is, and looked at again at the next sync. " + self.UNSURE, 503) from None
        if not listed:
            if not isinstance(p, dict) or not (p.get("title") or p.get("id") in (pid, "VL" + pid)):
                print(f"YouTube Music: a playlist ({pid}) wasn't among those listed, and asking for it gave no clear "
                      "answer: not taken as deleted, left as it is until the next sync", flush=True)
                raise TidalError("YouTube Music didn't list this playlist, and gave no clear answer when asked for it: "
                                 "it's left as it is, and looked at again at the next sync. " + self.UNSURE, 503)
            print(f"YouTube Music: “{p.get('title') or pid}” wasn't among the playlists listed just now, but it's "
                  "still there (the list came back short): nothing is made again", flush=True)
        return {"id": pid, "name": p.get("title") or "", "description": p.get("description") or ""}

    def create_playlist(self, name, desc):
        # (sent once, and looked for after an answer that never came: tidal.create_once)
        r = create_once(self, name[:150], lambda: self._call("create_playlist", name[:150], desc[:5000],
                                                             privacy_status="PRIVATE", once=True))
        if not isinstance(r, str):
            raise TidalError(f"YouTube Music didn't make the playlist: {str(r)[:200]}")
        return r

    def delete_playlist(self, pid):
        """(2026-12-18) One of their playlists deleted on YouTube Music (musicservices.Service.delete_synced).
        Never through the app on someone's own computer: it refuses deleting a playlist (ytmclient/Relay.cs), so
        YTMusicService.delete_synced refuses first."""
        self._call("delete_playlist", pid, once=True)

    def update_playlist(self, pid, name, desc):
        self._call("edit_playlist", pid, title=name[:150], description=desc[:5000])

    READS = 3           # (times a playlist is read, at most, to be sure of it: see _entries)

    def _entries(self, pid):
        """Every entry of a playlist, or an error: never a part of it taken for the whole (30 Nov 2026).
        ytmusicapi reads a long playlist a page at a time and stops, with no error, at a page that comes back
        with nothing on it, so a read can be short without saying so - and Both Ways took the songs not read as
        taken out there, and took them out of Plex. A read is believed when it has as many entries as the
        playlist's own page says it holds. With fewer (or no count given), it's read again and believed only
        once two reads running give the very same entries: YouTube Music's count can't be the test alone, as it
        may count entries it doesn't list (ytmusicapi itself leaves out a "Song deleted" one), and such a
        playlist would never read at all."""
        last = sizes = None
        for _ in range(self.READS):
            p = self._call("get_playlist", pid, limit=None)
            tracks, stated = p.get("tracks") or [], p.get("trackCount")
            count = stated if isinstance(stated, int) and not isinstance(stated, bool) else None
            now = [(t.get("videoId"), t.get("setVideoId")) for t in tracks]
            if (count is not None and len(tracks) >= count) or now == last:
                return tracks
            last, sizes = now, (sizes or []) + [len(tracks)]
        raise TidalError("YouTube Music gave this playlist differently each time it was read ("
                         + ", then ".join(str(n) for n in sizes) + " songs), so it may not have been read in full: "
                         "it's left as it is, and read again at the next sync")

    def playlist_tracks(self, pid):
        """A playlist's songs in order, shaped like tracks(). One YouTube Music won't play is "unavailable", under
        its own video id still. One it lists with no video at all (taken down: withdrawn) has no id to go by, so
        it's given none ("ratingKey": "") and noted for withdrawn_ids(). It was given its entry's id instead, which
        made it another song: the one it had been looked taken out, and went from Plex too (30 Nov 2026)."""
        out, gone, alive = [], [], []
        for t in self._entries(pid):
            s = self._keep(_song(t))
            if t.get("videoId") and t.get("setVideoId"):
                alive.append(t["setVideoId"])
            if not t.get("videoId"):
                # (its entry's own id; one with not even that: which of those it is, in order. A known limit, looked
                # at and left - fourth review 30 Nov 2026: such an entry is only told from another by its place among
                # them, so one cleared out as another appears can't be told from the same one still there)
                gone.append(t.get("setVideoId") or f"no-id-{sum(1 for g in gone if g.startswith('no-id-')) + 1}")
                s.update(ratingKey="", unavailable=True)
            elif t.get("isAvailable") is False:
                s.update(unavailable=True)
            out.append(s)
        self.__dict__.setdefault("_withdrawn", {})[pid] = gone
        self.__dict__.setdefault("_alive", {})[pid] = alive
        return out

    def alive_ids(self, pid):
        """The entries of a playlist that had a video when playlist_tracks last read it, by the same entry ids as
        withdrawn_ids(): one that was withdrawn and has its video back is a song again, and its next going is new."""
        return list(self.__dict__.get("_alive", {}).get(pid, []))

    def withdrawn_ids(self, pid):
        """The entries of a playlist that had no video any more when playlist_tracks last read it, each by its
        entry's own id (which stays the same for as long as the entry is there): songs YouTube Music has
        withdrawn, not ones the person took out. Both Ways keeps which of them it has seen, so only an entry
        that's new can stand for a song that's just gone (review 30 Nov 2026: a count of them couldn't tell an old
        one from a new one). A "Song deleted" entry isn't among them: ytmusicapi leaves it out of the list
        altogether, and the playlist's own count is too unsteady a sign of one to go by, so that song reads as
        taken out by hand."""
        return list(self.__dict__.get("_withdrawn", {}).get(pid, []))

    def withdrawn(self, pid):
        """How many entries withdrawn_ids() has (as spotify.Spotify.withdrawn)."""
        return len(self.withdrawn_ids(pid))

    def items(self, pid):
        """[{"type", "id", "itemId", "name"}] in playlist order (itemId: the entry's setVideoId; name: its title and
        artist, for a message that has to say which song)."""
        return [{"type": "tracks" if t.get("videoId") else "unavailable", "id": t.get("videoId") or t.get("setVideoId"),
                 "itemId": t.get("setVideoId"), "name": _entry_name(t)} for t in self._entries(pid)]

    # (seconds before a playlist is read again when it doesn't yet show a change just made: YouTube Music
    # can answer with the playlist as it was a moment ago, 21 Nov 2026)
    READBACK_PAUSE = 5

    SWAPS = True        # (add() can say which songs YouTube Music put in as another video: see add)

    def add(self, pid, ids, swapped=None):
        """Add songs at the end, in order. Returns the ids that didn't go in (YouTube Music
        drops ones it won't play without saying: the playlist is read back to see).
        `swapped` (a dict, if given) is filled with {id asked for: video id that went in instead}: YouTube Music
        can put a song in as another video of it, and that song isn't "not added". Found by the entry it says it
        made for each one (its setVideoId), never by guessing from names - 22 Nov 2026: "Smoko" asked for as one
        video went in as another, so every night it was taken off, added again, and the copy called wrong."""
        if not ids:
            return []
        made = []           # (asked for, setVideoId of the entry made for it), when YouTube Music says
        for i in range(0, len(ids), 50):
            part = ids[i:i + 50]
            r = self._call("add_playlist_items", pid, part, duplicates=True, once=True)
            if isinstance(r, dict) and r.get("status") not in (None, "STATUS_SUCCEEDED"):
                raise TidalError(f"YouTube Music didn't add the songs: {r.get('status')}")
            res = r.get("playlistEditResults") if isinstance(r, dict) else None
            if isinstance(res, list) and len(res) == len(part):
                # (one result per song asked for, in order. One missing or extra and none are paired: a wrong
                # pairing would take one song for another)
                made += [(a, x.get("setVideoId")) for a, x in zip(part, res) if isinstance(x, dict) and x.get("setVideoId")]

        def read():
            entries = self.items(pid)
            have = {x["id"] for x in entries}
            by_item = {x["itemId"]: x for x in entries if x.get("itemId") and x["type"] == "tracks"}
            subs = {a: by_item[s]["id"] for a, s in made if a not in have and s in by_item and by_item[s]["id"] != a}
            return have, subs

        have, subs = read()
        if any(i not in have and i not in subs for i in ids):
            # (not there yet may only be a read too soon after the add: once more after a pause, before any is
            # taken as one YouTube Music won't play)
            time.sleep(self.READBACK_PAUSE)
            have, subs = read()
        if swapped is not None:
            swapped.update(subs)
        return [i for i in ids if i not in have and i not in subs]

    def greyed(self, pid):
        """(18 Dec 2026) YouTube Music's own view of a playlist: its privacy, and the entries it marks as won't play
        (isAvailable false: greyed out in the app), as items() gives them. One read."""
        p = self._call("get_playlist", pid, limit=None)
        bad = [{"type": "tracks", "id": t["videoId"], "itemId": t.get("setVideoId"), "name": _entry_name(t)}
               for t in p.get("tracks") or [] if t.get("videoId") and t.get("isAvailable") is False]
        return {"privacy": p.get("privacy"), "entries": bad, "count": len(p.get("tracks") or [])}

    def remove(self, pid, items):
        """Take entries off. YouTube Music says whether it did with a status, not an error, so the status is
        looked at: one it turned down went unnoticed until the read-back, which only said the copy had a song
        too many - every night from 17 Nov 2026 for one playlist."""
        stuck = [x for x in items if not x.get("itemId")]
        if stuck:
            # (an entry with no ids of its own, such as a song taken down on YouTube: there's nothing to ask
            # YouTube Music to remove, so nothing is sent)
            raise TidalError(f"YouTube Music's copy has {tidal_names(stuck)}, which StormAmp can't take off (it may "
                             "be greyed out there): take it off the playlist in YouTube Music itself")
        for i in range(0, len(items), 50):
            part = items[i:i + 50]
            r = self._call("remove_playlist_items", pid, [{"videoId": x["id"], "setVideoId": x["itemId"]} for x in part])
            status = r if isinstance(r, str) else r.get("status") if isinstance(r, dict) else None
            if status and status != "STATUS_SUCCEEDED":
                raise TidalError(f"YouTube Music wouldn't take {tidal_names(part)} off the playlist ({status}). "
                                 "If it's still there at the next sync, take it off in YouTube Music itself")

    def move(self, pid, items, before=None):
        """Move items (in this order) to just before the item `before`, or to the end."""
        for x in items:
            self._call("edit_playlist", pid, moveItem=(x["itemId"], before) if before else x["itemId"])

    # ---- uploads
    def upload(self, path):
        r = self._call("upload_song", path, uploads=True)
        if str(getattr(r, "value", r)) not in ("STATUS_SUCCEEDED",):
            code = getattr(r, "status_code", None)
            if code == 409:     # (the very same file is among the owner's uploads already)
                raise TidalError("YouTube Music has this file already", 409)
            raise TidalError(f"YouTube Music didn't take the upload (HTTP {code or '?'})")

    # ways to read the uploads list, best first: YouTube Music has answered some with an empty
    # page (the sort order, or reading past the first page, may be what it won't take)
    UPLOAD_LISTS = ({"limit": None, "order": "recently_added"}, {"limit": None}, {"limit": 100, "order": "recently_added"}, {"limit": 100})

    def uploaded_songs(self):
        """The owner's uploads (newest first where it can), shaped like tracks, with lengths
        (which a search of the uploads may not give). The first way of reading them that works
        is kept to."""
        ways = self.UPLOAD_LISTS
        start = getattr(self, "_upload_list", 0)
        err = None
        for n in list(range(start, len(ways))) + list(range(start)):
            try:
                rows = self._call("get_library_upload_songs", uploads=True, **ways[n])
            except TidalError as e:
                if e.status == 401:
                    raise
                err = err or e
                continue
            if n != start:
                print(f"YouTube Music: uploads list read as {ways[n]}", flush=True)
            self._upload_list = n
            # (audit 18 Dec: read by a `limit` way and that many came back: maybe only the newest of them, so a
            # caller asking "is this upload still there?" must not take a missing one for gone - check_uploads)
            self.uploads_short = bool(ways[n].get("limit")) and len(rows) >= ways[n]["limit"]
            return [self._keep(_song(r, True)) for r in rows if r.get("videoId")]
        raise err

    def length(self, video_id):
        """A song's length in ms from YouTube Music itself (0 if it won't say): for an upload
        whose search result has none."""
        d = self._call("get_song", video_id, uploads=True).get("videoDetails") or {}
        return int(d.get("lengthSeconds") or 0) * 1000

    def find_upload(self, query):
        """The owner's uploads matching a search, shaped like tracks."""
        return [self._keep(_song(r, True)) for r in self._call("search", query[:200], scope="uploads", limit=10, uploads=True)
                if r.get("videoId")]
