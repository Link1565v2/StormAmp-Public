r"""StormAmp server: the music player's web app, for this PC and the local network.

    python app.py                 -> listens on the LAN, Sign in with Plex required
    python app.py --local         -> this PC only (127.0.0.1), no sign-in
    python app.py --forget-server -> go back to the Plex server on this PC (or to setup)
    python app.py --log           -> no console: output goes to logs\server.log (how
                                     StormAmp.exe runs it)
    python app.py --public music.example.com --proxy 192.168.1.20
                                  -> also allow that address through the reverse proxy
                                     at that IP (--public off to stop), then exit

The Plex server is the one on this PC (its token read from the registry), or one chosen in
the app's setup, like Tautulli: sign in with Plex, then pick the server or type its address.
Browsers never see its token. Everyone signs in with their Plex account (plexauth.py): the server
owner, and other people the server is shared with, whose playlists, plays and ratings go
through their own access.
"""
import jsonstore
import argparse
import base64
import collections
import csv
import glob
import gzip
import hashlib
import hmac
import http.cookies
import ipaddress
import html
import itertools
import json
import socket
import subprocess
import tempfile
import mimetypes
import os
import re
import secrets
import shutil
import sqlite3
import sys
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import plexauth
from auth import COOKIE, KEY_LOCK_DAYS, OWNER, SESSION_DAYS, Auth, Homes, Prefs, Users
from browse import Browser, merge_artists
from matcher import Library, WithRest, artists_agree, clean, core, find_duplicates, norm, primary_artist, same_title
from parsers import parse_backup_filename, parse_file
import audiobooks
import audible
import playlistbackup
import playlistwatch
import shares as sharesmod
import foryou
import yearvideo
import follows as followsmod
import readalong
import recent as recentmod
import shuffle_rule
import updates as updatesmod
import dupes
import deleted as deletedmod
import keyplay
import push as pushmod
import dashboard as dash_mod
import lyricsfind
import remuxed
import plexfile
import videos
import converted
import remote as remote_mod
import party as party_mod
import queues as queues_mod
import lastplace
import tvlook
import textsearch
import toptracks
import topcache
import lent as lent_mod
import recognise as recog
import dpapi
import tidal
import tidalmirror
import tidarr
import artistdl
import mvmove
import ytmfind
import ytdl
import ytmusic
import ytvideo
import ripcd
import tvinstall
import samsungtv
import tvrelay
import mvalign
import atmosconv
import netfs
import netfolder as netfolder_mod
import paths as pathmap
import moving
import transfer
import stormpics
import aihelp
import ytmpeople
import infoproviders
import metaedit
from plex import PLEX_URL, Plex, PlexError, database_path, play_on, read_token
from plex import identity as plex_identity

HERE = os.path.dirname(os.path.abspath(__file__))
# this release's version (the VERSION file beside app.py: the release script sets it; updates compare it)
try:
    VERSION = open(os.path.join(HERE, "VERSION"), encoding="utf-8").read().strip() or "0"
except OSError:
    VERSION = "0"


def _data_dir():
    r"""Where this server keeps its data (2026-11-13): settings, people, sign-ins, caches, logs, backups. Apart from
    the program (this folder), so an update can replace the program and leave the data alone. Asked in this order:
    --data <folder> on the command line; STORMAMP_DATA; data-folder.txt beside app.py (one line: the folder; the
    installer writes it, and always asks where); this folder itself if its settings.json is here (as it was before);
    else %LOCALAPPDATA%\StormAmp (~/.local/share/stormamp elsewhere)."""
    argv = sys.argv[1:]
    for i, v in enumerate(argv):
        if v == "--data" and i + 1 < len(argv):
            return os.path.abspath(argv[i + 1])
        if v.startswith("--data="):
            return os.path.abspath(v[len("--data="):])
    if os.environ.get("STORMAMP_DATA"):
        return os.path.abspath(os.environ["STORMAMP_DATA"])
    try:
        with open(os.path.join(HERE, "data-folder.txt"), encoding="utf-8-sig") as f:
            d = f.readline().strip().strip('"')
        if d:
            return os.path.abspath(os.path.expandvars(d))
    except OSError:
        pass
    if os.path.isfile(os.path.join(HERE, "settings.json")):
        return HERE
    base = os.environ.get("LOCALAPPDATA")
    return os.path.join(base, "StormAmp") if base else os.path.join(os.path.expanduser("~"), ".local", "share", "stormamp")


DATA = _data_dir()
# (Settings › Move StormAmp: a move of the data folder is finished here, before anything in it is opened. What it says
# is kept for the log, which isn't open yet: main)
_move_said = []
_data_fixed = any(v == "--data" or v.startswith("--data=") for v in sys.argv[1:]) or bool(os.environ.get("STORMAMP_DATA"))
if __name__ == "__main__" and not _data_fixed:
    try:
        DATA = moving.at_start(HERE, DATA, _move_said.append)
    except Exception as _e:         # (its notes couldn't be written, say: whatever data-folder.txt names now is used)
        _move_said.append(f"Move StormAmp: {type(_e).__name__}: {_e}")
        DATA = _data_dir()
if __name__ == "__main__":          # (...and what came from another computer is put in place)
    transfer.at_start(DATA, _move_said.append)
os.makedirs(DATA, exist_ok=True)
dpapi.use_folder(DATA)      # (Linux keeps its secret key here: keyfile.py; nothing on Windows)
APK_DIR = os.path.join(HERE, "apk")   # the Android app, as `gradlew publishApk` left it (android/app/build.gradle.kts)
_apk_seen = [None, None]


def _when(v):
    """A device's "when" (ms since 1970) on a report it kept while it had no connection; None
    if there isn't one (or it's nonsense). Not later than now (a phone's clock running fast)."""
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v <= 1_500_000_000_000:
        return None
    return min(int(v), int(time.time() * 1000))


def android_release():
    """The published Android app's version, size and SHA-256 (StormAmp.json beside its APK),
    or None. The app's updater (Updater.kt) asks for it."""
    path = os.path.join(APK_DIR, "StormAmp.json")
    try:
        stamp = (os.path.getmtime(path), os.path.getsize(os.path.join(APK_DIR, "StormAmp.apk")))
    except OSError:
        return None
    if _apk_seen[0] != stamp:
        try:
            with open(path, encoding="utf-8") as f:
                info = json.load(f)
            ok = isinstance(info.get("versionCode"), int) and info.get("size") == stamp[1]
            _apk_seen[:] = [stamp, info if ok else None]
        except (OSError, ValueError):
            return None
    return _apk_seen[1]


_watch_seen = [None, None]


def watch_release():
    """The published watch app's version, size and SHA-256 (StormAmpWatch.json beside its APK, from
    `gradlew :wear:publishWearApk`), or None (2026-11-13). Watches don't update from here by themselves:
    Settings › Devices › Watch App offers it, with how to put it on the watch."""
    path = os.path.join(APK_DIR, "StormAmpWatch.json")
    try:
        stamp = (os.path.getmtime(path), os.path.getsize(os.path.join(APK_DIR, "StormAmpWatch.apk")))
    except OSError:
        return None
    if _watch_seen[0] != stamp:
        try:
            with open(path, encoding="utf-8") as f:
                info = json.load(f)
            ok = isinstance(info.get("versionCode"), int) and info.get("size") == stamp[1]
            _watch_seen[:] = [stamp, info if ok else None]
        except (OSError, ValueError):
            return None
    return _watch_seen[1]


PCAPP_DIR = os.path.join(HERE, "pcapp")   # the Windows app, as windows\publish.ps1 left it (StormAmpPlayer.exe + .json)
_pcapp_seen = [None, None]


def windows_release():
    """The published Windows app's version, size and SHA-256 (StormAmpPlayer.json beside its exe), or None.
    The app's updater (windows/StormAmpPlayer/Updater.cs) asks for it."""
    path = os.path.join(PCAPP_DIR, "StormAmpPlayer.json")
    try:
        stamp = (os.path.getmtime(path), os.path.getsize(os.path.join(PCAPP_DIR, "StormAmpPlayer.exe")))
    except OSError:
        return None
    if _pcapp_seen[0] != stamp:
        try:
            with open(path, encoding="utf-8") as f:
                info = json.load(f)
            ok = isinstance(info.get("version"), str) and re.fullmatch(r"\d+(\.\d+){1,3}", info["version"]) and info.get("size") == stamp[1]
            _pcapp_seen[:] = [stamp, info if ok else None]
        except (OSError, ValueError):
            return None
    return _pcapp_seen[1]


LINUXAPP_DIR = os.path.join(HERE, "linuxapp")   # the Linux app, as linux/publish.py left it (packages + StormAmpPlayer-linux.json)
LINUX_PACKAGES = {           # its packages, by "kind-arch" (the kind the app was installed as; Node's name for the arch)
    f"{kind}-{arch}": (f"StormAmpPlayer-{arch}{ext}", ctype)
    for kind, ext, ctype in (("appimage", ".AppImage", "application/vnd.appimage"),
                             ("deb", ".deb", "application/vnd.debian.binary-package"),
                             ("pacman", ".pkg.tar.xz", "application/x-xz"))
    for arch in ("x64", "arm64")}
_linuxapp_seen = [None, None]


def linux_release():
    """The published Linux app (linux/StormAmpPlayer): {version, packages: {"appimage-x64": {size, sha256, signature},
    ...}}, only the packages whose file is there at the size it says, or None if there are none. The app's updater
    (linux/StormAmpPlayer/src/updater.js) asks for it, and checks each package's signature itself."""
    path = os.path.join(LINUXAPP_DIR, "StormAmpPlayer-linux.json")
    try:
        sizes = {k: os.path.getsize(os.path.join(LINUXAPP_DIR, f)) for k, (f, _) in LINUX_PACKAGES.items()
                 if os.path.isfile(os.path.join(LINUXAPP_DIR, f))}
        stamp = (os.path.getmtime(path), tuple(sorted(sizes.items())))
    except OSError:
        return None
    if _linuxapp_seen[0] != stamp:
        try:
            with open(path, encoding="utf-8") as f:
                info = json.load(f)
            ver = info.get("version") if isinstance(info, dict) else None
            pk = info.get("packages") if isinstance(info, dict) else None
            ok = isinstance(ver, str) and re.fullmatch(r"\d+(\.\d+){1,3}", ver) and isinstance(pk, dict)
            have = {k: {"size": v["size"], "sha256": str(v.get("sha256", "")), "signature": str(v.get("signature", ""))}
                    for k, v in (pk.items() if ok else ())
                    if k in sizes and isinstance(v, dict) and v.get("size") == sizes[k]}
            _linuxapp_seen[:] = [stamp, {"version": ver, "packages": have} if ok and have else None]
        except (OSError, ValueError):
            return None
    return _linuxapp_seen[1]


APK_GETS_PER_DAY = 12   # downloads of the Android app a day, each person (not the owner; a resumed download's later parts don't count)
_apk_gets = {}


def apk_allowed(uid, owner, rng, release=None):
    """The Android app is only for people the Plex server's music is shared with (2026-11-10: the
    server is on the internet). Signed in already means that, as of the last check (USER_RECHECK);
    the APK itself checks with Plex again now, and a person may only fetch it so often.
    (The Windows app and the watch app the same, 2026-11-13: release=windows_release / watch_release; one count
    of downloads for all.)"""
    if not (release or android_release)():
        raise ApiError(404, {None: "No Android app published here yet (gradlew publishApk)",
                             windows_release: "No Windows app published here yet (windows\\publish.ps1)",
                             watch_release: "No watch app published here yet (gradlew :wear:publishWearApk)",
                             linux_release: "No Linux app published here yet (linux/publish.py)"}.get(release, "Not published here"))
    if plex is None:
        raise plex_unavailable()
    if not music_keys(plex):
        raise ApiError(404, "There's no music library on this Plex server.")
    if owner or rng is None:
        return
    plex_for(uid, force=True)                       # (no access now: signed out, 401)
    if re.fullmatch(r"bytes=0-\d*", rng or "") or not rng:   # (from its start; not "bytes=-N", its end)
        now = time.time()
        recent = [t for t in _apk_gets.get(uid, []) if t > now - 86400]
        if len(recent) >= APK_GETS_PER_DAY:
            raise ApiError(429, "That's enough downloads of the app for today. Try again tomorrow.")
        _apk_gets[uid] = recent + [now]
STATIC = os.path.join(HERE, "static")
CACHE = os.path.join(DATA, "cache", "library.json")
found_lyrics = lyricsfind.Store(os.path.join(DATA, "cache", "lyrics"))  # from LRCLIB, for songs Plex has none for
mv_maps = mvalign.Store(os.path.join(DATA, "cache", "mvalign"))  # where songs are in their music videos (mvalign.py)


def lyrics_for(rk):
    """A track's lyrics: none when they were removed ("Remove Lyrics"); ones found online and
    picked over Plex's ("Find New Lyrics"), else Plex's, else ones found online; with "plexToo"
    when Plex has its own besides. None: none. (lyricsfind.shown)"""
    return lyricsfind.shown(found_lyrics.get(rk), lambda: plex.lyrics(rk))
MP3_KBPS = (320, 256, 192, 128, 96)   # the MP3 qualities offered (Settings: streaming, downloads)
VIZ_RATE = 44100                      # the TV visualiser's sound (/api/vizpcm): samples a second
VIZ_RATES = (22050, 32000, 44100, 48000)   # (the ones it may ask for)
OPEN_BODY = 64 * 1024                 # most a request with no one signed in may send (_body)
VIZ_FFMPEG, VIZ_FFMPEG_WAIT = 3, 20        # visualiser sound pieces made at once (an ffmpeg each), s one waits
_viz_ffmpeg = threading.BoundedSemaphore(VIZ_FFMPEG)
CONVERTED = os.path.join(DATA, "cache", "converted")  # tracks converted to MP3, kept whole (converted.py)
REMUXED = os.path.join(DATA, "cache", "remuxed")  # fragmented MP4s copied so they can be seeked in (remuxed.py)
PLEXFILES = os.path.join(DATA, "cache", "plexfiles")  # songs' files borrowed from Plex when its folder isn't here (plexfile.py)
SNAPSHOTS = os.path.join(DATA, "backups")  # default for Editor snapshots
# The nightly playlist backups' folders until others are chosen (Settings), each with a folder
# per PC: <root>\PlexPlaylistCSVs and <root>\PlexPlaylistM3Us (PPE_BACKUP_ROOT: another root)
_OLD_BACKUP_ROOT = os.environ.get("PPE_BACKUP_ROOT", os.path.join(DATA, "playlist-backups"))
DEFAULT_BACKUPS = [os.path.join(_OLD_BACKUP_ROOT, "PlexPlaylistCSVs"), os.path.join(_OLD_BACKUP_ROOT, "PlexPlaylistM3Us")]
PORT = int(os.environ.get("PPE_PORT", "8765"))
SETTINGS = os.path.join(DATA, "settings.json")
LOG = os.path.join(DATA, "logs", "server.log")

LAN = False  # set by main()
auth = Auth(SETTINGS)
# Install on Android TV (27 Dec 2026, tvinstall.py): the owner's, through Google's adb; the adb path the owner chose
# is settings.json "adbPath"
tvi = tvinstall.TvInstall(DATA, os.path.join(APK_DIR, "StormAmp.apk"), lambda: auth.settings.get("adbPath") or "",
                          lambda v: auth.save_setting("adbPath", v or None))
# The Samsung TV app from the server (27 Dec 2026, samsungtv.py): the owner's certificates (only their passwords kept,
# encrypted) and TVs, in settings.json "samsungTv"; signed and installed with Samsung's Tizen tools in the background
stv = samsungtv.SamsungTv(DATA, os.path.join(HERE, "tizen"), lambda: auth.settings.get("samsungTv") or {},
                          lambda v: auth.save_setting("samsungTv", v), dpapi.protect, dpapi.unprotect,
                          lambda: any(d.get("kind") == "tv" and (d.get("state") or {}).get("playing")
                                      for d in remote.playing()))
# ... and from the StormAmp app on each person's own computer (tvrelay.py, tvsign/): their certificates stay there
tvr = tvrelay.TvRelay()
remote = remote_mod.Remote()   # "Play on…": each person's players (remote.py)
parties = party_mod.Parties()  # parties: friends adding to what one player is playing (party.py)
queues = queues_mod.Queues(os.path.join(DATA, "queues.json"))   # recent queues, to get one back (queues.py)
places = lastplace.Places(os.path.join(DATA, "lastplace.json"))   # each player's last place, to carry on from (lastplace.py)
tvlooks = tvlook.TvLooks(os.path.join(DATA, "tvlook.json"))   # who last listened on each TV app, for its splash (tvlook.py)
# songs lent from a phone to another player through the server (lent.py, 5 Dec 2026): never kept, never in a backup
# (keep_state_copy takes only the *.json at the top of DATA), emptied at start (main) and when its person signs out
lent = lent_mod.Lent(os.path.join(DATA, "lent"), log=lambda m: print(m, flush=True))
LENT_PATH = re.compile(r"/api/lent/([A-Za-z0-9_-]{22,64})")
users = Users(os.path.join(DATA, "users.json"))
homes = Homes(os.path.join(DATA, "homes.json"))   # Plex Home sign-ins kept on devices, to switch user (plex_home_pick)
prefs = Prefs(os.path.join(DATA, "prefs.json"))
shares = sharesmod.Shares(os.path.join(DATA, "shares.json"))   # (playlists shared between people: shares.py)
storm_pics = stormpics.Pics(DATA)   # Thunderstorm's Custom pictures, the owner's (stormpics.py, 26 Dec 2026)
ai_helper = aihelp.AiHelper(DATA)   # the AI helper the owner links (aihelp.py)
storm_rtc = stormpics.Rtc()         # the Windows app's linked folder: a person's devices finding it (stormpics.py)
PL_SONGS = {}   # Add to Playlist's ticks: playlist id -> ((updatedAt, count), its songs' ratingKeys)


class LinkPreviews:
    """The songs, albums and artists someone made a share link for (Share…): only their links show what
    they are (title, who by, cover) to anyone, e.g. a chat app's preview. {"album:123": when made, ...} in a
    file (it was a list). Each shows for PREVIEW_DAYS after its link was last made, then not (audit 2026-11-20:
    they never stopped), and at most PREVIEW_MAX are kept, the oldest let go first."""
    PREVIEW_DAYS, PREVIEW_MAX = 365, 20000

    def __init__(self, path):
        self.path, self._lock = path, threading.Lock()
        d = jsonstore.load(path, {}) or {}
        now = time.time()
        self._d = {str(k): now for k in d} if isinstance(d, list) else \
            {str(k): float(v) for k, v in d.items() if isinstance(v, (int, float))}

    def has(self, kind, key):
        at = self._d.get(f"{kind}:{key}")
        return at is not None and time.time() - at < self.PREVIEW_DAYS * 86400

    def add(self, kind, key):
        with self._lock:
            now = time.time()
            k = f"{kind}:{key}"
            if k in self._d and now - self._d[k] < 86400:
                return
            self._d[k] = now
            old = now - self.PREVIEW_DAYS * 86400
            self._d = {x: t for x, t in self._d.items() if t > old}
            if len(self._d) > self.PREVIEW_MAX:
                self._d = dict(sorted(self._d.items(), key=lambda kv: kv[1])[-self.PREVIEW_MAX:])
            jsonstore.save(self.path, self._d)


link_previews = LinkPreviews(os.path.join(DATA, "link-previews.json"))

# What's This Song? (recognise.py, 9 Dec 2026): each person's choice and Recognised list; two named at once at most
recog_history = recog.History(os.path.join(DATA, "recognised.json"))
_recog_at_once = threading.BoundedSemaphore(2)
RECOG_MOST = ((6, 60), (60, 3600))      # (recordings named per person: so many a minute, and an hour; audit 2026-12-11)
_recog_asks, _recog_asks_h = {}, {}
# The library's copy of each song named (recog.in_library: up to two searches each), kept until the library is read
# again: opening Identify Song looked up all 60 of the list each time, in the request - about a second at 20,000 songs,
# nearly five at 60,000 - and the page asks again after every match (audit 2026-12-11). {"at", "rk": {key: rk|None}}
_recog_lib = {"at": None, "rk": {}}
_recog_lib_lock = threading.Lock()


def recog_in_library(lib, e):
    """recog.in_library(lib, e), kept by (title, artist, album) while the library is the same one (its loadedAt)."""
    if lib is None:
        return None
    key = (e.get("title"), e.get("artist"), e.get("album"))
    at = (_lib.get("loadedAt"), id(lib))
    with _recog_lib_lock:
        if _recog_lib["at"] != at or len(_recog_lib["rk"]) > 5000:
            _recog_lib.update(at=at, rk={})
        if key in _recog_lib["rk"]:
            rk = _recog_lib["rk"][key]
            return lib.get(rk) if rk else None
    t = recog.in_library(lib, e)
    with _recog_lib_lock:
        if _recog_lib["at"] == at:
            _recog_lib["rk"][key] = t["ratingKey"] if t else None
    return t


def plex_config():
    """The Plex server chosen in setup: {"url", "token" (DPAPI), "machineId", "name"}, or
    None for the one on this PC."""
    return auth.settings.get("plexServer")


def connect_plex():
    cfg = plex_config()
    if cfg:
        return Plex(cfg["url"], dpapi.unprotect(cfg["token"]))
    return Plex()  # this PC's, token from the registry


try:
    # (STORMAMP_NO_PLEX: tests/run_all.py's checks never reach a real Plex, audit 2026-11-20)
    plex = None if __name__ == "__main__" or os.environ.get("STORMAMP_NO_PLEX") else connect_plex()
except (PlexError, OSError):
    plex = None  # Plex isn't up yet (e.g. just after logging in), or not set up: see wait_for_plex
_plex_lock = threading.Lock()
_plex_state = {"error": None}  # why Plex can't be reached
_lib = {"lib": None, "browse": None, "loadedAt": None, "marks": None, "loading": False, "error": None,
        "off": frozenset(), "rest": None, "songs": {}}     # (unticked music libraries: used_sections, _unticked)
CACHE_VERSION = 2
_lib_lock = threading.Lock()
_dupes = {"for": None, "data": None}    # duplicate songs (dupes.py), for the library they were found in
_dupes_lock = threading.Lock()
_write_lock = threading.Lock()  # one playlist write at a time


# ---------------------------------------------------------------- library
PLAYS_SEEN, PLAYS_DAYS = 20000, 60
PLAYS_FILE = os.path.join(DATA, "plays-seen.json")
_plays_now = set()      # "uid|id" being counted this moment
# "uid|a play's id" -> when it was counted: kept in a file too, so a play sent again after a restart is still known
_plays_seen, _plays_lock = {}, threading.Lock()
try:
    _plays_seen.update({str(k): float(v) for k, v in (jsonstore.load(PLAYS_FILE, {}) or {}).items()
                        if isinstance(v, (int, float))})
except Exception:
    traceback.print_exc()


_plays_write = {"at": 0.0, "due": False}


def _plays_keep(eid):
    now = time.time()
    with _plays_lock:
        _plays_seen[eid] = now
        if len(_plays_seen) > PLAYS_SEEN or next(iter(_plays_seen.values()), now) < now - PLAYS_DAYS * 86400:
            keep = sorted(((t, k) for k, t in _plays_seen.items() if t > now - PLAYS_DAYS * 86400))[-PLAYS_SEEN:]
            _plays_seen.clear()
            _plays_seen.update({k: t for t, k in keep})
        # (written straight away if it hasn't been for a few seconds, else once in a few seconds' time: a phone
        # sending a long run of kept plays doesn't write the whole file out for each, deep review 2026-11-21)
        if now - _plays_write["at"] >= 5:
            _plays_write["at"] = now
            _plays_store()
        elif not _plays_write["due"]:
            _plays_write["due"] = True
            threading.Timer(5, _plays_later).start()


def _plays_later():
    with _plays_lock:
        _plays_write.update(at=time.time(), due=False)
        _plays_store()


def _plays_store():
    """(holding _plays_lock)"""
    try:
        jsonstore.save(PLAYS_FILE, dict(_plays_seen))
    except OSError as e:
        print(f"Plays: couldn't keep which have been counted ({e})", flush=True)
_party_part = {}    # (uid, party code) -> a playlist Plex made for Save but didn't finish (_party_save)
_lib_gen = 0    # goes up when the Plex server changes (adopt_plex): a read begun before isn't the new one's
_switching = False  # while one Plex server is being let go and another taken up (adopt_plex)


def plex_switching():
    """Is the Plex server being changed this moment? No sync is let in till it's done: what it reads - the
    chosen playlists, the server itself - is half the old one's and half the new (third follow-up audit
    2026-11-21)."""
    return _switching


def plex_generation():
    """A number that changes whenever the Plex server does: taken with something read for one server (playlist
    numbers), and checked when it's used."""
    return _lib_gen


def _reload_after_switch():
    """A library read that turned out to be for a server since replaced: once the change is done (adopt_plex holds
    _plex_lock), read the new one's - whether or not its own read was turned away meanwhile."""
    with _plex_lock:
        pass
    if plex is not None:
        _load_library()


_atmos_peeked = {}      # (file, size, mtime) -> codec atmosconv.peek found, for songs Plex hadn't analysed when read


def _mark_atmos(tracks):
    """Songs made stereo from Dolby Atmos (atmosconv.py's atmos.json) flagged "atmos": "stereo" (Plex's own Atmos files: True,
    (plex.track_from_meta: by codec), so the page can show them (4 Dec 2026: the user wants to tell them apart).
    An .m4a Plex hasn't analysed yet (_noCodec: a fresh download, for a few minutes) is looked at here: only one song
    of an Atmos album was flagged otherwise, Plex analysing the rest later without the library being read again."""
    for t in tracks:
        if t.get("_noCodec") and not t.get("atmos"):
            f = t.get("file") or ""
            try:
                st = os.stat(f)
            except OSError:
                continue
            k = (f, st.st_size, st.st_mtime)
            if k not in _atmos_peeked:
                _atmos_peeked[k] = atmosconv.peek(f)
            if _atmos_peeked[k]:
                t["atmos"] = True
    try:
        st = jsonstore.load(os.path.join(DATA, "atmos.json"), {}) or {}
        done = {os.path.normcase(str(d.get("to") or "")) for d in st.get("done") or []}
        done |= {os.path.normcase(str(p or "")) for p in st.get("made") or []}   # (all of them: "done" is the last 300)
    except Exception:
        return
    done.discard(os.path.normcase(""))
    done |= {os.path.normcase(plex_path(p)) for p in done}      # (the songs' paths are Plex's, these are this server's)
    for t in tracks:
        if done and os.path.normcase(t.get("file") or "") in done:
            t["atmos"] = "stereo"     # (made from Atmos: the page says so)


def _load_library(force=False, touched=False):
    """touched: read again for something StormAmp did itself (a song deleted, deleted.py), so it counts as a new read."""
    with _lib_lock:
        if _lib["loading"]:
            return
        _lib["loading"], _lib["error"] = True, None
        # (the server this read is for, and its generation, taken together: one switched to meanwhile isn't given
        # this library, audit 2026-11-20; nor while the switch is still being made, follow-up audit)
        gen, px = _lib_gen, plex
    try:
        c = None
        if not force and os.path.exists(CACHE):
            try:
                with open(CACHE, encoding="utf-8") as f:
                    c = json.load(f)
            except ValueError:
                c = None    # (a damaged copy: read from Plex again, never stuck without a library, audit 2026-11-20)
            if not isinstance(c, dict):
                c = None    # (nor one that reads but isn't a library at all)
            if c is not None and (c.get("version") != CACHE_VERSION or c.get("machineId", px.machine_id) != px.machine_id):
                c = None  # older layout (no artists/albums), or another server: read it all again
            if c is not None and len(c.get("marks") or {}) > 1 and "sections" not in c:
                c = None  # (several music libraries, from before each one's part was kept, 24 Dec 2026)
        if c is None:
            sec = px.music_sections()
            if not sec:
                raise PlexError("No music library found on the Plex server")
            c = {"version": CACHE_VERSION, "machineId": px.machine_id, "tracks": [], "artists": [], "albums": [],
                 # before reading, so a change made while reading shows up at the next check
                 "marks": {s["key"]: px.library_marks(s["key"]) for s in sec}}
            c["sections"] = []      # (each library's part of the lists: [key, songs, artists, albums])
            for s in sec:
                got = px.all_tracks(s["key"]), px.all_artists(s["key"]), px.all_albums(s["key"])
                for k, x in zip(("tracks", "artists", "albums"), got):
                    c[k] += x
                c["sections"].append([str(s["key"]), *map(len, got)])
            c["loadedAt"] = time.time()
            if _lib_gen != gen:
                return              # (another server since: this read is thrown away, and that one read)
            os.makedirs(os.path.dirname(CACHE), exist_ok=True)
            tmp = CACHE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(c, f)
            os.replace(tmp, CACHE)
        # (without the songs the owner deleted here: Plex can list them a while longer, or for good - deleted.py)
        # (and without the libraries unticked in Settings › Library › Music Libraries, kept aside in "rest")
        off, parts, aside = music_off(px), [], []
        for key, part in _library_parts(c):
            (aside if key in off else parts).append((key, dsongs.hides_from(part) if dsongs else
                                                     (part["tracks"], part["artists"], part["albums"])))
        if not parts:
            raise PlexError(NONE_TICKED)
        tracks, artists, albums, same = merge_artists([p for _, p in parts])
        _mark_atmos(tracks)
        lib = Library(tracks)
        br = Browser(artists, albums, tracks, same)
        rest = _unticked(aside)
        with _lib_lock:
            if _lib_gen != gen:
                return
            _lib.update(lib=lib, browse=br, loadedAt=time.time() if touched else c["loadedAt"], marks=c.get("marks"),
                        off=frozenset(off), rest=rest, songs={k: len(p[0]) for k, p in parts + aside if k is not None})
    except Exception as e:  # surfaced through /api/status
        if _lib_gen == gen:
            _lib["error"] = str(e)
        traceback.print_exc()
    finally:
        with _lib_lock:
            _lib["loading"] = False
            stale = _lib_gen != gen
        if stale:       # (however this read ended - done, thrown away or failed - the new server's is read)
            threading.Thread(target=_reload_after_switch, daemon=True).start()


def _library_parts(c):
    """The library as read, each Plex music library's part by itself: [(its key, {"tracks", "artists", "albums"})]. One
    kept from before the parts were (a single library): [(None or its key, all of it)]."""
    if "sections" not in c:
        return [(next(iter(c.get("marks") or {}), None), c)]
    out, at = [], [0, 0, 0]
    for key, *n in c["sections"]:
        out.append((key, {k: c[k][a:a + x] for k, a, x in zip(("tracks", "artists", "albums"), at, n)}))
        at = [a + x for a, x in zip(at, n)]
    return out


# ---- which of Plex's music libraries StormAmp uses (Settings › Library › Music Libraries, 24 Dec 2026). All of them unless
# the owner unticks some; the unticked are what's kept, so one made in Plex later is used, as ever.
NONE_TICKED = "None of the music libraries ticked in Settings › Library › Music Libraries is on the Plex server now"


def music_off(px):
    """The keys of this Plex server's music libraries the owner unticked (another server's don't count here)."""
    s = auth.settings.get("musicOff")
    if not isinstance(s, dict) or s.get("server") != getattr(px, "machine_id", None):
        return set()
    return {str(k) for k in s.get("keys") or []}


def used_sections(px):
    """Plex's music libraries, those StormAmp uses (as plex.music_sections)."""
    sec, off = px.music_sections(), music_off(px)
    out = [s for s in sec if str(s["key"]) not in off]
    if sec and not out:
        raise PlexError(NONE_TICKED)
    return out


def _unticked(aside):
    """What's kept of the unticked libraries (aside: [(key, (tracks, artists, albums))]), or None: their songs as a
    Library, and which library each song, album and artist is in. Never shown or searched: it's for the playlists that
    have their songs (sync_library, and Handler._music)."""
    if not aside:
        return None
    of = {str(x[f]): key for key, part in aside for xs, f in zip(part, ("ratingKey", "key", "key")) for x in xs}
    return {"keys": frozenset(k for k, _ in aside), "of": of, "lib": Library([t for _, p in aside for t in p[0]]), "some": {}}


_reach = {}         # (Plex server, person) -> (when asked, the keys of the music libraries shared with them)


def unticked_for(uid):
    """The unticked music libraries this person has in Plex: all the owner's; anyone else's, those shared with them."""
    rest = _lib.get("rest")
    if not rest:
        return frozenset()
    if uid in (None, OWNER):
        return rest["keys"]
    token, px = users.token(uid), plex
    if not token or px is None:
        return frozenset()
    at, keys = _reach.get((px.machine_id, uid), (0, frozenset()))
    if time.time() - at > USER_RECHECK:
        keys = frozenset(str(s["key"]) for s in px.as_user(token).music_sections())
        _reach[(px.machine_id, uid)] = (time.time(), keys)
    return rest["keys"] & keys


def sync_library(uid):
    """The library for this person's playlist syncs. An unticked music library's songs are still in Plex, and in the
    playlists that have them: taken as gone, a sync would take them out of the playlists, and Find Missing Songs would
    download them again. So a song the library hasn't is looked for in those as well (matcher.WithRest, in_library);
    only in the ones this person has in Plex."""
    lib, rest = library(), _lib.get("rest")
    keys = unticked_for(uid) if rest else None
    if not keys:
        return lib
    more = rest["lib"]
    if keys != rest["keys"]:
        more = rest["some"].get(keys)
        if more is None:
            more = rest["some"][keys] = Library([dict(t) for t in rest["lib"].tracks if rest["of"].get(str(t["ratingKey"])) in keys])
    return WithRest(lib, more)


def music_libraries():
    """For Settings › Library › Music Libraries (the owner's): each of Plex's, ticked or not."""
    px = owner_plex()
    off, n = music_off(px), _lib.get("songs") or {}
    return {"libraries": [{"key": str(s["key"]), "title": s.get("title") or "", "paths": s.get("paths") or [],
                           "on": str(s["key"]) not in off, "songs": n.get(str(s["key"]))} for s in px.music_sections()],
            "loading": bool(_lib["loading"])}


def save_music_libraries(body):
    """{"on": [keys], "sure": true?}. Ticking one that isn't shared with someone who uses StormAmp would sign them out (all
    the ticked ones must be theirs: plex_for), so that's asked first: {"ask": [their names]}, nothing saved."""
    px, on = owner_plex(), body.get("on")
    if not isinstance(on, list) or not all(isinstance(k, str) for k in on):
        raise ApiError(400, "Which music libraries?")
    have = {str(s["key"]) for s in px.music_sections()}
    if set(on) - have:
        raise ApiError(409, "Plex's music libraries have changed: close this and open it again")
    if not on:
        raise ApiError(400, "Tick at least one music library")
    was, off = music_off(px) & have, have - set(on)
    if off == was:
        return music_libraries()
    added = was - off
    if added and body.get("sure") is not True:
        lose = []
        for u in users.people():
            token = users.token(u["id"])
            if not token:
                continue
            try:
                theirs = {str(s["key"]) for s in px.as_user(token).music_sections()}
            except PlexError as e:
                if e.status not in (401, 403):
                    raise ApiError(502, f"Plex couldn't say what's shared with {u['name']} ({e}). Nothing was changed.") from None
                continue            # (their access has ended already, whatever's ticked)
            if added - theirs and not (have - was) - theirs:
                lose.append(u["name"])
        if lose:
            return {**music_libraries(), "ask": lose}
    auth.save_setting("musicOff", {"server": px.machine_id, "keys": sorted(off)} if off else None)
    _checked.clear()                # (everyone's access looked at again, by what's ticked now)
    print(f"Music libraries: {len(on)} of {len(have)} used now", flush=True)
    library_again()
    return music_libraries()


def library_again():
    """The library made again from the copy kept, now that songs were deleted or put back here (deleted.py): at once,
    without waiting for Plex to notice."""
    def go():
        for _ in range(600):
            if not _lib["loading"]:
                break
            time.sleep(0.2)             # (a read that's going: it may have begun before)
        _load_library(touched=True)
    threading.Thread(target=go, daemon=True).start()


# Re-reading the library when it changes in Plex (a song added, a tag fixed, an album
# removed). Plex's live feed says when it scans or changes something; WATCH_QUIET seconds
# after the last of a burst (or WATCH_BUSY into a long one), check_library compares a few
# counts and dates with those of the read and re-reads only if they differ. It also checks
# on connecting and every WATCH_EVERY, in case the feed missed something.
WATCH_QUIET, WATCH_BUSY, WATCH_EVERY = 15, 120, 900


def check_library(why):
    """Read the library again if Plex's music has changed since it was read."""
    p = plex
    if p is None or _lib["lib"] is None or _lib["loading"]:
        return
    sec = p.music_sections()
    if any(s["scanning"] for s in sec):
        return  # Plex is part way through a scan: its end brings another event
    marks = {s["key"]: p.library_marks(s["key"]) for s in sec}
    if marks != _lib["marks"]:
        print(f"Music changed in Plex ({why}): reading the library again", flush=True)
        _load_library(force=True)


def watch_library():
    last_error = None
    while True:
        p = plex
        if p is None or _lib["lib"] is None:
            time.sleep(5)
            continue
        try:
            with p.notifications(timeout=45) as feed:
                check_library("on connecting")
                last_error, checked, first, latest = None, time.time(), None, None
                while plex is p:
                    line = feed.readline()
                    if not line:
                        raise OSError("Plex closed the connection")
                    if line.startswith(b"event:") and line[6:].strip() != b"ping":
                        latest = time.time()
                        first = first or latest
                    now = time.time()
                    if first and (now - latest >= WATCH_QUIET or now - first >= WATCH_BUSY):
                        first = None
                        checked = now
                        check_library("after a scan or change")
                    elif now - checked >= WATCH_EVERY:
                        checked = now
                        check_library("regular check")
        except (PlexError, OSError, ValueError) as e:
            if str(e) != last_error:  # once, not every retry
                print(f"Watching Plex for library changes: {e} (trying again)", flush=True)
                last_error = str(e)
            time.sleep(30)


def library():
    lib = _lib["lib"]
    if lib is None:
        raise ApiError(503, "Library is still loading, try again in a moment")
    return lib


def browser():
    library()
    return _lib["browse"]


def file_name(path):
    """The last part of a path on the Plex server (Windows or not): what people other than the
    owner see of where a file is, so the server's folders stay the owner's business."""
    return re.split(r"[\\/]", path or "")[-1]


def _slim_track(t):
    """A song as an API key sees it in a playlist: its id and names (not where its file is, or plays)."""
    return {"ratingKey": str(t.get("ratingKey")), "title": t.get("title") or "", "artist": t.get("artist") or "",
            "album": t.get("album") or "", "albumKey": str(t.get("albumKey") or ""), "duration": t.get("duration")}


def public_track(t, owner=True):
    """A library track for the browser. The library index holds the owner's play counts
    and ratings, so for anyone else those are left out (theirs come from Plex per track),
    and so is where the file is on the server (just its name)."""
    out = {k: v for k, v in t.items() if not k.startswith("_")}
    if not owner:
        out.update(plays=None, lastPlayed=None, rating=None, file=file_name(out.get("file")))
    return out


_party_add_lock = threading.Lock()


def _host_tidal(uid):
    """Can this host lend Tidal to their party's guests? Only if they can search and play it."""
    return bool(uid and may(uid, "tidal.search") and may(uid, "tidal.play"))


def _party_queued(code, host_uid, did):
    """The keys of the songs in a party's queue that can't be added again: the one playing and
    those still to come on the host's player, and those on their way to it (not picked up yet,
    held while it was away, or just added). One that has already played can be added again."""
    q = ((remote.device(host_uid, did) or {}).get("queue")) or {}
    tracks = q.get("tracks") or []
    keys = [str((t or {}).get("ratingKey") or "") for t in tracks]
    at = max(0, min(int(q.get("index") or 0), len(keys)))
    sent = {str((t or {}).get("ratingKey") or "") for a in remote.pending(host_uid, did)
            for t in ((a or {}).get("tracks") or [])}
    return set(keys[at:]) | sent | parties.on_the_way(code)


def _party_track(t):
    """A song as a party page sees it: enough to show it and to queue it, and nothing else - no
    file names, no play counts, no ratings (a party may have guests with no account here)."""
    out = {"ratingKey": str(t.get("ratingKey") or ""), "title": t.get("title") or "",
           "artist": t.get("artist") or "", "album": t.get("album") or "",
           "albumKey": t.get("albumKey") or None, "duration": int(t.get("duration") or 0)}
    for k in ("tidal", "image", "albumId", "artistId"):
        if t.get(k):
            out[k] = t[k]
    return out


def _party_state(st):
    """The host player's state as a party page sees it: only what it shows - playing or paused, and the song (as
    _party_track has it). Audit 2026-12-11: it was the whole object the player reports, a field the apps fill freely,
    so anything a player's status gained later would have reached every guest with the link."""
    st = st if isinstance(st, dict) else {}
    t = st.get("track")
    return {**({"playing": st["playing"]} if isinstance(st.get("playing"), bool) else {}),
            "track": _party_track(t) if isinstance(t, dict) else None}


def _party_by(add):
    """Who added this song, as the party page shows it: its name, and whether it was the person
    looking (so only they are offered the ✕ that takes it back)."""
    return ({"by": add["name"], "mine": add["mine"], **({"byPic": add["pic"]} if add.get("pic") else {})}
            if add else {"by": None, "mine": False})


# ---- people's pictures (parties): the Plex account picture, fetched here so a party page - a
# guest's especially - never gets a plex.tv address. Only from plex.tv, only an image, kept a while.
_faces, _faces_lock = {}, threading.Lock()
FACE_KEEP, FACE_MISS, FACE_MAX = 6 * 3600, 600, 512 * 1024


def _face_url(uid):
    if uid != OWNER:
        return users.thumb(uid)
    url = auth.settings.get("ownerThumb")
    if not url and plex is not None:
        # (the owner signed in before pictures were kept: asked of plex.tv once, then kept)
        try:
            url = plexauth.account(plex_client_id(), plex.owner_token()).get("thumb")
        except Exception:                                   # noqa: BLE001
            url = None
        if url:
            auth.save_setting("ownerThumb", url)
    return url


def _face_fetch(url):
    """(bytes, content type) of a picture on plex.tv, or None."""
    req = urllib.request.Request(url, headers={"Accept": "image/*", "User-Agent": "StormAmp"})
    with urllib.request.urlopen(req, timeout=8) as r:
        ctype = (r.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        data = r.read(FACE_MAX + 1)
    if ctype in ("image/jpeg", "image/png", "image/webp", "image/gif") and 0 < len(data) <= FACE_MAX:
        return data, ctype
    return None


def face_image(uid):
    """(bytes, content type) of this account's picture, or None (no picture: the page shows the
    letter instead)."""
    now = time.time()
    with _faces_lock:
        got = _faces.get(uid)
        if got and now - got[0] < (FACE_KEEP if got[1] else FACE_MISS):
            return got[1]
    out = None
    url = _face_url(uid)
    host = (urllib.parse.urlsplit(url).hostname or "") if isinstance(url, str) else ""
    if url and url.startswith("https://") and (host == "plex.tv" or host.endswith(".plex.tv")):
        try:
            out = _face_fetch(url)
        except Exception:                                   # noqa: BLE001
            out = None
    with _faces_lock:
        _faces[uid] = (now, out)
    return out


def _party_tidal(t):
    """A Tidal song as a queue track (static/tidal.js tdrQueueTrack), from what the page sent."""
    sid = str(t.get("id") or "")
    if not sid.isdigit():
        raise ApiError(400, "That isn't a song on Tidal")
    text = lambda k, n=300: str(t.get(k) or "")[:n] or None   # noqa: E731
    d = t.get("duration")
    return {"ratingKey": "tidal-" + sid, "tidal": sid, "title": text("title") or "", "artist": text("artist") or "",
            "album": text("album") or "", "albumKey": None,
            "duration": int(d) if isinstance(d, (int, float)) and 0 <= d < 24 * 3600 * 1000 else 0,
            "albumId": text("albumId", 32), "artistId": text("artistId", 32), "image": text("image", 400)}


def item_info(m, kids, owner):
    """Get Info for a track or an album, from Plex's metadata (plex.details) as the person
    asking has it (their plays and rating). Full paths are for the owner; others get names."""
    tags = lambda k: [g.get("tag") for g in m.get(k) or [] if g.get("tag")]
    where = (lambda p: p or None) if owner else (lambda p: file_name(p) or None)
    common = {"ratingKey": str(m["ratingKey"]), "title": m.get("title", ""), "rating": m.get("userRating"),
              "plays": int(m.get("viewCount") or 0), "lastPlayed": m.get("lastViewedAt"), "added": m.get("addedAt"),
              "updated": m.get("updatedAt"), "genres": tags("Genre"), "moods": tags("Mood"), "styles": tags("Style")}
    if m.get("type") == "track":
        md = (m.get("Media") or [{}])[0]
        part = (md.get("Part") or [{}])[0]
        streams = part.get("Stream") or []
        audio = next((s for s in streams if s.get("streamType") == 2), {})
        lyr = [s for s in streams if s.get("streamType") == 4]
        return {**common, "type": "track", "artist": m.get("originalTitle") or m.get("grandparentTitle", ""),
                "albumArtist": m.get("grandparentTitle", ""), "album": m.get("parentTitle", ""),
                "albumKey": str(m.get("parentRatingKey", "")), "artistKey": str(m.get("grandparentRatingKey", "")),
                "year": m.get("parentYear") or m.get("year"), "track": m.get("index"), "disc": m.get("parentIndex"),
                "duration": int(m.get("duration") or 0), "skips": m.get("skipCount"),
                "file": {"path": where(part.get("file")), "size": part.get("size"),
                         "container": part.get("container") or md.get("container"),
                         "codec": audio.get("codec") or md.get("audioCodec"), "bitrate": audio.get("bitrate") or md.get("bitrate"),
                         "channels": audio.get("channels") or md.get("audioChannels"), "bitDepth": audio.get("bitDepth"),
                         "samplingRate": audio.get("samplingRate"), "gain": audio.get("gain"),
                         "albumGain": audio.get("albumGain"), "peak": audio.get("peak"), "loudness": audio.get("loudness"),
                         "lyrics": "timed" if any(s.get("timed") for s in lyr) else "plain" if lyr else None}}
    parts = [((k.get("Media") or [{}])[0], ((k.get("Media") or [{}])[0].get("Part") or [{}])[0]) for k in kids or []]
    files = [p.get("file") for _, p in parts if p.get("file")]
    folder = os.path.dirname(os.path.commonprefix([f.replace("\\", "/") for f in files]) + "x") if files else ""
    if folder and "\\" in files[0]:
        folder = folder.replace("/", "\\")
    fmts = collections.Counter(" ".join(dict.fromkeys(str(x).upper() for x in (md.get("container"), md.get("audioCodec")) if x))
                               for md, _ in parts)
    return {**common, "type": "album", "artist": m.get("parentTitle", ""), "artistKey": str(m.get("parentRatingKey", "")),
            "year": m.get("year"), "released": m.get("originallyAvailableAt"), "label": m.get("studio"),
            "summary": m.get("summary") or "", "formats": tags("Format") + tags("Subformat"),
            "tracks": len(kids or []), "played": sum(1 for k in kids or [] if k.get("viewCount")),
            "duration": sum(int(k.get("duration") or 0) for k in kids or []),
            "file": {"folder": where(folder.rstrip("\\/")), "size": sum(int(p.get("size") or 0) for _, p in parts) or None,
                     "kinds": [f"{k} ×{n}" if len(fmts) > 1 else k for k, n in fmts.most_common() if k],
                     "bitrate": round(sum(int(md.get("bitrate") or 0) for md, _ in parts) / len(parts)) if parts else None}}


def in_music(key):
    """Is this a track, album or artist of the music library? (What people other than the
    owner may reach through the shared endpoints.)"""
    br = browser()
    return bool(library().get(key) or key in br.albums or key in br.artist_by_key)


# ---------------------------------------------------------------- Edit Info (the owner only)
# Editing a song's, album's or artist's details without going to Plex (metaedit.py), with
# details looked up from providers besides Plex's own agents (infoproviders.py). Every route
# below is owner-only in API_ROUTES as well as in the page, and an API key never reaches them
# (a key only ever reaches API_KEY_PATHS).
def _provider_keys():
    return auth.settings.get("infoProviderKeys") or {}


def provider_key(pid):
    """The owner's key for one information provider, or None. Typed in by them, kept
    encrypted with Windows DPAPI like the other keys here, and only ever sent to the
    provider it belongs to."""
    k = _provider_keys().get(pid)
    try:
        return dpapi.unprotect(k) if k else None
    except (OSError, ValueError):
        return None


def save_provider_key(pid, text):
    """Keep (or with "" forget) a provider's key."""
    if pid not in infoproviders.BY_ID or not infoproviders.BY_ID[pid]["key"]:
        raise ApiError(400, f"There's no key to keep for {pid}")
    keys = dict(_provider_keys())
    text = (text or "").strip()
    if len(text) > 200:
        raise ApiError(400, "That key is too long")
    if text:
        keys[pid] = dpapi.protect(text)
    else:
        keys.pop(pid, None)
    auth.save_setting("infoProviderKeys", keys or None)


def provider_tidal():
    """The owner's Tidal, for the provider that uses it (None if they aren't signed in)."""
    svc = SERVICES["tidal"]
    return svc.connect() if svc.signed_in() else None


def provider_list():
    """Every information provider, whether it's ready (its key is in, or Tidal is signed in)
    and whether Look Up uses it. No key is ever sent back, only whether there is one."""
    chosen = auth.settings.get("infoProvidersOn")
    out = []
    for p in infoproviders.PROVIDERS:
        ready = (SERVICES["tidal"].signed_in() if p["key"] == "owner" else bool(provider_key(p["id"]))) if p["key"] else True
        out.append({**p, "kinds": list(p["kinds"]), "ready": ready,
                    "hasKey": bool(provider_key(p["id"])) if p["key"] and p["key"] != "owner" else None,
                    "on": bool(ready and (p["id"] in chosen if chosen is not None else True))})
    return out


def provider_image(u):
    """A picture from one of the providers, fetched by the server: the page may only load
    images from StormAmp itself (the Content-Security-Policy), and only the providers' own
    image addresses are ever asked for (infoproviders.IMAGE_URL), here and after a redirect."""
    if not infoproviders.IMAGE_URL.fullmatch(str(u or "")):
        print(f"Edit Info: refused a picture address: {str(u)[:200]}", flush=True)
        raise ApiError(400, "That isn't a picture from one of the information providers")
    try:
        with _image_opener(infoproviders.IMAGE_URL.pattern).open(
                urllib.request.Request(u, headers={"User-Agent": infoproviders.AGENT}), timeout=20) as r:
            data, ctype = r.read(12_000_000), r.headers.get("Content-Type") or "image/jpeg"
    except (urllib.error.URLError, OSError) as e:
        raise ApiError(502, f"Couldn't fetch that picture ({getattr(e, 'code', None) or getattr(e, 'reason', e)})") from None
    if ctype.split(";")[0].strip().lower() not in IMAGE_TYPES:
        raise ApiError(502, "That address isn't a picture")
    return data, ctype


def edit_item_state(rating_key):
    """What the editor opens with: the fields this kind of thing has, what Plex holds now, and
    which of them Plex has locked."""
    m, kids = owner_plex().details(rating_key)
    kind = metaedit.kind_of(m.get("type"))
    cur = metaedit.current(m, kind)
    return {"ratingKey": str(rating_key), "kind": kind, "fields": metaedit.spec()[kind],
            "values": cur["values"], "locked": metaedit.locks(kind, cur["locked"]), "thumb": cur["thumb"],
            "hints": cur.get("hints") or {},
            # a song's album, for the editor to show and open: in Plex the album and its artist are
            # the song's parent and grandparent, not words on the song
            "album": {"ratingKey": str(m.get("parentRatingKey") or ""), "title": m.get("parentTitle") or "",
                      "artist": m.get("grandparentTitle") or "",
                      "artistKey": str(m.get("grandparentRatingKey") or "")} if kind == "song" else None,
            "itemTitle": cur["title"], "itemArtist": cur["artist"],
            "tracks": [{"ratingKey": str(k.get("ratingKey")), "title": k.get("title") or "",
                        "artist": k.get("originalTitle") or "", "track": k.get("index"),
                        "disc": k.get("parentIndex")} for k in kids or []] if kind == "album" else None}


def edit_query(cur, kind, given=None):
    """The words Look Up searches with: what Plex holds now, or what the owner typed instead."""
    v = cur["values"]
    q = {"title": v.get("title") or "", "artist": "", "album": ""}
    if kind == "song":
        q["artist"], q["album"] = v.get("artist") or cur["artist"] or "", v.get("album") or ""
    elif kind == "album":
        q["artist"], q["album"] = v.get("albumArtist") or "", v.get("title") or ""
    else:
        q["artist"] = v.get("title") or ""
    for k in ("title", "artist", "album"):
        if isinstance((given or {}).get(k), str):
            q[k] = re.sub(r"\s+", " ", given[k]).strip()[:200]
    return q


def edit_look_up(rating_key, want_providers, given=None):
    """Ask the chosen providers about this item, all of them at once (each keeps to its own
    pace inside infoproviders), and give back their matches beside what Plex holds now."""
    m, _ = owner_plex().details(rating_key)
    kind = metaedit.kind_of(m.get("type"))
    cur = metaedit.current(m, kind)
    q = edit_query(cur, kind, given)
    ready = {p["id"] for p in provider_list() if p["ready"]}
    asked = [p["id"] for p in infoproviders.PROVIDERS
             if p["id"] in (want_providers or []) and kind in p["kinds"]]
    if not asked:
        raise ApiError(400, "Choose an information provider that knows about this first "
                            "(Settings \u203a Information Providers)")
    found, errors, lock = {}, [], threading.Lock()

    def ask(pid):
        name = infoproviders.BY_ID[pid]["name"]
        try:
            if pid not in ready:
                raise infoproviders.LookupError_(
                    f"{name} isn't set up yet" + (" (sign in with Tidal)" if infoproviders.BY_ID[pid]["key"] == "owner"
                                                  else " (add its key in Settings)"), 400)
            res = infoproviders.look_up(pid, kind, q, provider_key(pid),
                                        provider_tidal() if pid == "tidal" else None)
        except (infoproviders.LookupError_, tidal.TidalError, PlexError, OSError, ValueError) as e:
            with lock:
                errors.append({"provider": pid, "name": name, "error": str(e)})
            return
        except Exception as e:   # (an answer of a shape not expected: said, not silently missing)
            print(f"Edit Info: {name} look-up failed: {type(e).__name__}: {e}", flush=True)
            with lock:
                errors.append({"provider": pid, "name": name, "error": f"{name} gave an answer that couldn't be read"})
            return
        with lock:
            found[pid] = res

    threads = [threading.Thread(target=ask, args=(pid,), daemon=True) for pid in asked]
    for t in threads:
        t.start()
    for t in threads:
        t.join(90)
    return {"ratingKey": str(rating_key), "kind": kind, "query": q, "asked": asked,
            "values": cur["values"], "matches": [x for pid in asked for x in found.get(pid) or []],
            "errors": errors}


def _change(kind, key, now, new):
    """One row of a preview, or None when Plex has that already."""
    f = metaedit.field(kind, key)
    same = (metaedit.same_tags(now, new) if f["type"] == "tags"
            else now == new or (now in (None, "") and new in (None, "")))
    return None if same else {"key": key, "label": f["label"], "from": now, "to": new}


def edit_bulk_preview(rating_key, pid, match_id, fields, art_url=None, tracks_too=True):
    """"Fix the Whole Album" (or artist): every change one provider match would make - to the
    album or artist itself, and where the provider has a running order to each of its songs,
    lined up by disc and track number. Nothing is written: the editor shows this list with a
    tick box on every row and sends back the ones that are ticked (edit_apply)."""
    m, kids = owner_plex().details(rating_key)
    kind = metaedit.kind_of(m.get("type"))
    if kind == "song":
        raise ApiError(400, "Whole-album changes start from an album or an artist")
    if pid not in infoproviders.BY_ID:
        raise ApiError(404, f"There's no provider called \u201c{pid}\u201d")
    cur = metaedit.current(m, kind)
    label, items, notes, want = cur["title"] or f"this {kind}", [], [], {}
    for key, val in (fields or {}).items():
        try:
            new = metaedit.clean(kind, key, val)
        except metaedit.EditError:
            continue                                        # (a field this kind hasn't got, or a value it won't take)
        ch = _change(kind, key, cur["values"].get(key), new)
        if ch:
            want[key] = new
            items.append({"ratingKey": str(rating_key), "kind": kind, "label": label, "what": "the " + kind,
                          "changes": [ch], "want": {key: new}})
    if art_url:
        art_field = next((f for f in metaedit.FIELDS[kind] if f["type"] == "art"), None)
        if art_field:
            items.append({"ratingKey": str(rating_key), "kind": kind, "label": label, "what": "the " + kind,
                          "art": {"url": art_url}, "want": {},
                          "changes": [{"key": art_field["key"], "label": art_field["label"], "from": None,
                                       "to": "the picture from " + infoproviders.BY_ID[pid]["name"]}]})
    if kind == "album" and tracks_too:
        name = infoproviders.BY_ID[pid]["name"]
        try:
            order = infoproviders.tracklist(pid, match_id, provider_key(pid),
                                            provider_tidal() if pid == "tidal" else None, len(kids or []))
        except (infoproviders.LookupError_, tidal.TidalError) as e:
            order = None
            notes.append(str(e))
        if order is None:
            notes.append(f"{name} gives no track list for this one, so only the album itself changes.")
        else:
            by_pos = {(int(t.get("disc") or 1), int(t.get("track") or 0)): t for t in order}
            matched = 0
            for k in kids or []:
                pos = (int(k.get("parentIndex") or 1), int(k.get("index") or 0))
                t = by_pos.get(pos) or (by_pos.get((1, pos[1])) if pos[0] == 1 else None)
                if not t:
                    continue
                matched += 1
                now, chs, w = metaedit.current(k, "song"), [], {}
                album_date = want.get("released", cur["values"].get("released")) or ""
                album_year = int(album_date[:4]) if album_date[:4].isdigit() else None
                for key, new in (("title", t.get("title") or ""), ("year", album_year)):
                    if new in (None, ""):
                        continue
                    try:
                        new = metaedit.clean("song", key, new)
                    except metaedit.EditError:
                        continue   # (one odd value from the provider: that row, not the whole preview)
                    ch = _change("song", key, now["values"].get(key), new)
                    if ch:
                        chs.append(ch)
                        w[key] = new
                if chs:
                    items.append({"ratingKey": str(k.get("ratingKey")), "kind": "song", "what": "a song",
                                  "label": f"{pos[1] or '?'}. {k.get('title') or ''}", "changes": chs, "want": w})
            missed = len(kids or []) - matched
            if missed:
                notes.append(f"{missed} of the {len(kids or [])} songs here {'has' if missed == 1 else 'have'} no place "
                             f"in {name}'s running order (the disc and track numbers don't line up), so "
                             f"{'it is' if missed == 1 else 'they are'} left alone.")
    return {"ratingKey": str(rating_key), "kind": kind, "provider": pid,
            "providerName": infoproviders.BY_ID[pid]["name"], "items": items, "notes": notes}


def edit_apply(changes, log=None):
    """Save the rows the owner ticked in a preview. Rows about the same thing are put together
    first, so each song, album or artist is written to Plex once however many of its fields
    changed. Each one's result, or what went wrong with it, is reported: one that fails
    doesn't stop the rest."""
    px = owner_plex()
    together, failed = {}, []
    for c in changes or []:
        rk = str((c or {}).get("ratingKey") or "")
        if not re.fullmatch(r"\d{1,15}", rk):
            failed.append({"ratingKey": rk[:40], "error": "That isn't a Plex id"})
            continue
        one = together.setdefault(rk, {"want": {}, "art": None, "unlock": []})
        one["want"].update((c or {}).get("want") or {})
        one["art"] = (c or {}).get("art") or one["art"]
        one["unlock"] += list((c or {}).get("unlock") or ())
    done = []
    for rk, one in together.items():
        try:
            done.append(edit_save(px, rk, one["want"], one["art"], one["unlock"], log))
        except (metaedit.EditError, PlexError) as e:
            failed.append({"ratingKey": rk, "error": str(e)})
    for r in done:
        edit_refresh(r)
    return {"saved": done, "failed": failed}


def edit_save(px, rk, want, art=None, unlock=(), log=None, arts=None):
    """metaedit.save, and an artist's new name given to them in the other music libraries as well: they're shown as one by
    their name (browse.merge_artists), and renamed in one library only they'd come apart."""
    others = artist_keys(rk)[1:]
    res = metaedit.save(px, rk, want, art, unlock, log, arts)
    name = (res.get("values") or {}).get("title")
    if name and others and res["kind"] == "artist" and any(c.get("key") == "title" for c in res.get("changed") or []):
        for k in others:
            try:
                metaedit.save(px, k, {"title": name}, None, (), log)
            except (metaedit.EditError, PlexError) as e:
                print(f"Edit Info: {name} couldn't be renamed in the other music library: {e}", flush=True)
    return res


def edit_refresh(result):
    """After an edit: the change shows in the library that's already read, straight away, and
    the whole library is read again in the background so search and sorting catch up (Plex's
    own live feed would bring that about anyway, a little later)."""
    br, lib = _lib.get("browse"), _lib.get("lib")
    rk, vals, kind, thumb = result["ratingKey"], result.get("values") or {}, result["kind"], result.get("thumb")
    try:
        if kind == "album" and br and rk in br.albums:
            a = br.albums[rk]
            a["title"] = vals.get("title") or a["title"]
            a["date"] = vals.get("released") or ""
            a["year"] = int(a["date"][:4]) if a["date"][:4].isdigit() else None
            if thumb:
                a["thumb"] = thumb
            if vals.get("albumArtist"):
                a["artist"] = vals["albumArtist"]
            for t in br.tracks_by_album.get(rk) or []:
                t["album"] = a["title"]
                if vals.get("albumArtist"):
                    t["albumArtist"] = vals["albumArtist"]
        elif kind == "artist" and br and rk in br.artist_by_key:
            art = br.artist_by_key[rk]
            art["title"] = vals.get("title") or art["title"]
            if thumb:
                art["thumb"] = thumb
            if vals.get("title"):
                for a in br.albums_by_artist.get(rk) or []:
                    a["artist"] = vals["title"]
        elif kind == "song" and lib:
            t = lib.get(rk)
            if t:
                t["title"] = vals.get("title") or t["title"]
                if vals.get("artist"):
                    t["artist"] = vals["artist"]
                for k in ("track", "disc", "year"):
                    if vals.get(k) is not None:
                        t[k] = vals[k]
    except Exception:                                       # noqa: BLE001  (a tidy-up: never the reason a save fails)
        traceback.print_exc()
    threading.Thread(target=_load_library, kwargs={"force": True}, daemon=True).start()


# ---------------------------------------------------------------- hidden duplicates
def plex_db_elsewhere():
    """Whether Plex's database can't be read here: a server chosen in setup is taken to be another machine's, except
    on Linux with Plex's data folder given to StormAmp (STORMAMP_PLEX_DATA). In Docker every Plex is one chosen in
    setup, on the same machine or not. Which Plex the folder is from is checked by hidden_duplicates."""
    return bool(plex_config()) and (os.name == "nt" or not os.environ.get("STORMAMP_PLEX_DATA"))


def db_playlist_rows(pid):
    """(itemId, ratingKey) for every row of the playlist, straight from the Plex DB (read-only).

    Plex's /items endpoint shows each track only once, so a track added twice has a
    second row that the API never returns. Returns None if the DB can't be read.
    """
    db = plex_db()
    if plex_db_elsewhere() or not os.path.exists(db):
        return None  # only for the Plex server on this machine
    try:
        con = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=5)
        try:
            rows = con.execute('select id, metadata_item_id from play_queue_generators '
                               'where playlist_id = ? order by "order"', (int(pid),)).fetchall()
        finally:
            con.close()
    except sqlite3.Error:
        return None
    return [(str(i), str(m)) for i, m in rows]


def hidden_duplicates(pid, visible_items):
    rows = db_playlist_rows(pid)
    if rows is None:
        return None
    if plex_config():
        # A folder from some other Plex would have different entries under this playlist's number, and these can be
        # removed: so every entry Plex lists has to be in it, for the same song.
        listed = {(str(t["itemId"]), str(t["ratingKey"])) for t in visible_items}
        if not listed <= set(rows) or (rows and not listed):
            return None
    seen = {t["itemId"] for t in visible_items}
    return [{"itemId": i, "ratingKey": k} for i, k in rows if i not in seen]


# ---------------------------------------------------------------- folders
# The owner can change these in Settings > Folders (settings.json "folders"); left empty,
# each uses its default. (Import's backups: the Playlist Backups folders, below.)
def _folders():
    return auth.settings.get("folders") or {}


BACKUP_EXTS = {"csv": (".csv",), "m3u": (".m3u", ".m3u8")}


def backup_folders_of(kind):
    """Where Import looks for playlist backups, with its subfolders: "csv" (its CSV files) or
    "m3u" (its M3U files). The nightly backups' own folders (Settings › Playlist Backups), each
    person's in a subfolder."""
    d = pbk_cfg()[kind]
    return [d] if os.path.isdir(d) else []


def backup_folders():
    """All the backup folders, CSV and M3U (once each)."""
    out = []
    for d in backup_folders_of("csv") + backup_folders_of("m3u"):
        if d not in out:
            out.append(d)
    return out


def snapshots_root():
    return _folders().get("snapshots") or SNAPSHOTS


def plex_db():
    return _folders().get("plexDb") or database_path()


# Where Plex's files are from here (paths.py). Plex says where a song's file is in its own
# world - the same PC, a Docker container (/data/music), a NAS - and StormAmp needs the file
# itself for the things Plex can't do for it (the visualiser's spectrum, the Apple Lossless
# copy, moving a music video, making an Atmos song stereo). Playing doesn't need it: a file
# that isn't here is passed through from Plex instead (_relay_part).
def path_pairs():
    return pathmap.pairs_from(_folders().get("pathMap"))


def map_path(p):
    """A path as Plex reports it, as this PC sees it: the prefix pairs, then any folder the
    owner has pointed somewhere by hand (folderFor, keyed by Plex's own path)."""
    if not p:
        return p
    # (what's in such a folder goes there too, 24 Dec 2026: only the folder itself did)
    own = pathmap.pairs_from([{"from": k, "to": v} for k, v in (_folders().get("folderFor") or {}).items()])
    here = pathmap.local(p, own)
    return here if here != p else pathmap.local(p, path_pairs())


def plex_path(here):
    """The other way: a path as this StormAmp has it, as Plex knows it (what Plex is asked to look at)."""
    back = [{"from": v, "to": k} for k, v in (_folders().get("folderFor") or {}).items()] + [{"from": x["to"], "to": x["from"]} for x in path_pairs()]
    return pathmap.local(here, pathmap.pairs_from(back))


def file_here(path, part, opener=None):
    """A file of Plex's to read, never to change: `path` (as Plex says it) if this StormAmp can see it, else a copy
    borrowed from Plex (plexfile.py: in Docker, or with Plex elsewhere). None if there's neither."""
    here = map_path(path)
    if here and os.path.isfile(here):
        return here
    try:
        return plexfile.get(PLEXFILES, part, opener or plex.open_part)
    except (PlexError, OSError) as e:
        print(f"Couldn't borrow a song's file from Plex: {e}", flush=True)
        return None


def music_folders():
    """Plex's music folders, and where each one is from here: [{key, name, plex, path, ok, seen, write, net}].
    ok: any feature may use it as an ordinary folder. seen: it's there from here. write: its files may be changed (False
    only for a network folder the owner hasn't allowed it for). net: only netfs.py's functions can use it (Linux).
    (Plex unreachable: empty, as before.)"""
    out = []
    try:
        sections = used_sections(owner_plex())
    except (PlexError, ApiError, OSError):
        return out
    for s in sections:
        for p in s.get("paths") or []:
            here = map_path(p)
            out.append({"key": s.get("key"), "name": s.get("title") or "", "plex": p, "path": here, **folder_state(here)})
    return out


def folder_state(here):
    write, net = netfs.may_change(here), netfs.is_net(here)
    seen = netfs.seen(pathmap.clean(here)) if net or netfs.ours(here) else pathmap.reachable(here, True)
    return {"ok": seen and write and not net, "seen": seen, "write": write, "net": net}


def folder_trouble(otherwise, folders=None):
    """Why Plex's folder can't be used by something that changes files, when the reason's known (Settings › Folders ›
    Network Folder); else `otherwise`. Each says where to put it right, which the page makes a button."""
    where = "Settings › Folders › Network Folder"
    for f in music_folders() if folders is None else folders:
        if f["ok"]:
            continue
        if f["seen"] and not f["write"]:
            return f"StormAmp can see that folder, but isn't allowed to change files in it yet. Turn on Let StormAmp Change Files in {where}"
        if f["seen"] and f["net"]:
            return "That doesn't work in a network folder on a Linux server yet. The folder has to be given to the server itself (docker/README.md)"
        if not f["seen"] and netfs.ours(f["path"]):
            return f"StormAmp can't get to that folder just now: {netfs.trouble(f['path'])}. See {where}"
    return otherwise


def mv_place():
    """Where music videos go (Settings › Folders › Music Videos, 27 Dec 2026: mvmove.py): "folder", Plex's music videos
    folder (the default, as it always was), or "alongside", in the music library beside their songs. Setup on Linux
    can set it for the server (STORMAMP_MV_PLACE): then that's it, and Settings says so."""
    env = (os.environ.get("STORMAMP_MV_PLACE") or "").strip().lower()
    if env in mvmove.PLACES:
        return env
    p = _folders().get("mvPlace")
    return p if p in mvmove.PLACES else "folder"


def mv_also_look():
    """More folders Tidarr's videos may land in (Docker: Setup's "Tidarr Saves Videos In", STORMAMP_TIDARR_VIDEOS,
    folders with ":" or "," between them), looked through as the music folders are."""
    raw = os.environ.get("STORMAMP_TIDARR_VIDEOS") or ""
    return [x.strip() for x in re.split(r"[,:]" if os.name != "nt" else r"[,;]", raw) if x.strip()]


def video_folder():
    """Plex's music videos folder (Settings > Extras), and where it is from here."""
    try:
        v = owner_plex().pref("GlobalMusicVideoPath") or ""
    except (PlexError, ApiError, OSError):
        v = ""
    here = map_path(v) if v else ""
    return {"plex": v, "path": here, **folder_state(here)}


def folder_settings():
    f = _folders()
    music = music_folders()
    video = video_folder()
    return {"snapshots": f.get("snapshots") or "", "plexDb": f.get("plexDb") or "",
            "defaults": {"snapshots": SNAPSHOTS, "plexDb": database_path()},
            "plexDbFound": os.path.isfile(plex_db()), "plexElsewhere": plex_db_elsewhere(),
            "pathMap": path_pairs(), "folderFor": f.get("folderFor") or {},
            "music": music, "video": video,
            # (where music videos go: mv_place. placeFixed: Setup set it for this server, so it's changed there)
            "mvPlace": mv_place(), "mvPlaceFixed": (os.environ.get("STORMAMP_MV_PLACE") or "").strip().lower() in mvmove.PLACES,
            # (what the pairs and the overrides are for: these are the parts that need the files)
            # (what only reads a file borrows it from Plex without them: file_here)
            "needsFiles": ["making Atmos songs stereo", "moving music videos into place", "downloads into your library",
                           "deleting songs"]}


def save_folders(body):
    """Check and save the owner's folder choices. Paths must be full paths; a chosen Plex
    database must exist; the snapshots folder is made if needed. (The backups Import offers
    are in the Playlist Backups folders: pbk_save.)"""
    def full(p, what):
        p = os.path.normpath(os.path.expandvars(p.strip().strip('"')))
        if not os.path.isabs(p):
            raise ApiError(400, f"{what}: use a full path, like D:\\Backups (not {p})")
        return p
    snaps = (body.get("snapshots") or "").strip()
    if snaps:
        snaps = full(snaps, "Snapshots folder")
        try:
            os.makedirs(snaps, exist_ok=True)
        except OSError as e:
            raise ApiError(400, f"Can't use {snaps} for snapshots ({e.strerror})")
    db = (body.get("plexDb") or "").strip()
    if db:
        db = full(db, "Plex database")
        if not os.path.isfile(db):
            raise ApiError(400, f"Plex database not found: {db}")
    # Where Plex's files are from here: prefix pairs, and folders pointed somewhere by hand.
    # Both sides may be a drive, a network path or a Unix path (Plex's side is Plex's world,
    # which may be a container's), so they're only checked for being full paths - not for
    # being there, since a share may be down for a minute without the setting being wrong.
    pairs = []
    for x in (body.get("pathMap") if isinstance(body.get("pathMap"), list) else [])[:50]:
        if not isinstance(x, dict):
            continue
        a, b = pathmap.clean(x.get("from")), pathmap.clean(x.get("to"))
        if not a and not b:
            continue
        if not a or not b:
            raise ApiError(400, "Each pair needs both sides: where Plex says it is, and where it is here")
        for side, what in ((a, "Plex's path"), (b, "the path here")):
            if not pathmap.is_abs(side):
                raise ApiError(400, f"{what} must be a full path, like M:\\Music, \\\\server\\Music "
                                    f"or /data/music (not {side})")
        pairs.append({"from": a, "to": b})
    over = {}
    raw_over = body.get("folderFor") if isinstance(body.get("folderFor"), dict) else {}
    for plexp, herep in list(raw_over.items())[:200]:
        plexp, herep = pathmap.clean(plexp), pathmap.clean(herep if isinstance(herep, str) else "")
        if not plexp or not herep:
            continue
        if not pathmap.is_abs(herep):
            raise ApiError(400, f"A folder must be a full path, like M:\\Music or \\\\server\\Music (not {herep})")
        over[plexp] = herep
    place = body.get("mvPlace", _folders().get("mvPlace"))
    if place not in (None, *mvmove.PLACES):
        raise ApiError(400, "Music videos go in a separate folder or alongside the music")
    auth.save_setting("folders", {"snapshots": snaps or None, "plexDb": db or None,
                                  "pathMap": pairs or None, "folderFor": over or None,
                                  "mvPlace": None if place in (None, "folder") else place})
    return folder_settings()


# ---------------------------------------------------------------- playlist backups
# Each night, the owner's playlists and those of whoever they allow ("backups"), as CSV and
# M3U files in <folder>\<person> (playlistbackup.py: the nightly backups).
pbk = None                  # playlistbackup.Backups (made in main)
netfold = netfolder_mod.NetFolders(sys.modules[__name__], os.path.join(DATA, "cache", "network"))   # (Settings › Folders › Network Folder)
dsongs = None               # deleted.Deleted: songs the owner deleted from the library, and their files' trash (made in main)
pw = None                   # playlistwatch.Watch: songs Plex drops from playlists by itself (made in main)
top_kept = None             # topcache.TopCache: each library artist's Top Tracks from Tidal, found in the background (made in main)
fol = None                  # followsmod.Follows: artists each person follows, their new releases (made in main)
# (in Docker the machine's name is the container's id, another one after every update: one fixed name instead)
IN_DOCKER = os.name != "nt" and os.environ.get("STORMAMP_DOCKER") == "1"
PBK_DEFAULTS = [os.path.join(d, "StormAmp" if IN_DOCKER else os.environ.get("COMPUTERNAME") or socket.gethostname()) for d in DEFAULT_BACKUPS]


def pbk_cfg():
    c = auth.settings.get("playlistBackups") or {}
    # (on by default only for the real server, on 8765: a test copy on another port, with
    # settings of its own, would otherwise write a second set into the real backup folders)
    return {"csv": c.get("csv") or PBK_DEFAULTS[0], "m3u": c.get("m3u") or PBK_DEFAULTS[1],
            "on": c.get("on", PORT == 8765)}


def pbk_people():
    """Whose playlists are backed up, by Plex username (their folders' names): the owner,
    then the others allowed. (Their shown name, if no username was kept.)"""
    owner = auth.settings.get("ownerUsername") or user_info(OWNER)["name"]
    return [(OWNER, owner)] + [(u["id"], users.username(u["id"])) for u in users.people() if may(u["id"], "backups")]


def pbk_plex(uid):
    if plex is None:
        raise playlistbackup.BackupError("Plex isn't available", 502)
    if uid == OWNER:
        return plex
    token = users.token(uid)
    if not token:
        raise playlistbackup.BackupError("They've signed out of StormAmp", 404)
    return plex.as_user(token)


def pbk_settings():
    return {**pbk_cfg(), "defaults": {"csv": PBK_DEFAULTS[0], "m3u": PBK_DEFAULTS[1]}, "hour": playlistbackup.HOUR,
            **pbk.view()}


def pbk_save(body):
    """The owner's choices: the two folders (full paths; made if need be) and on or off."""
    out = dict(auth.settings.get("playlistBackups") or {})
    for k, what in (("csv", "CSV folder"), ("m3u", "M3U folder")):
        if k in body:
            p = (body.get(k) or "").strip().strip('"')
            if p:
                p = os.path.normpath(os.path.expandvars(p))
                if not os.path.isabs(p):
                    raise ApiError(400, f"{what}: use a full path, like {'D:' + chr(92) + 'Backups' if os.name == 'nt' else '/backups'} (not {p})")
                try:
                    os.makedirs(p, exist_ok=True)
                except OSError as e:
                    raise ApiError(400, f"Can't use {p} for the {what} ({e.strerror})" + (
                        ". In Docker, add the folder under volumes in the compose file first, then use its path in the container"
                        if IN_DOCKER else ""))
            out[k] = p or None
    if "on" in body:
        if not isinstance(body["on"], bool):
            raise ApiError(400, "on: true or false")
        out["on"] = body["on"]
    auth.save_setting("playlistBackups", out)
    return pbk_settings()


# ---------------------------------------------------------------- Tidal and YouTube Music
# (musicservices.py: Service, TidalService, YTMusicService and their uploads, moved out on
# 2026-11-09; it reads this module's settings, Plex and library through musicservices.app)
import musicservices  # noqa: E402
musicservices.app = sys.modules[__name__]
from musicservices import SERVICES, owner_plex  # noqa: E402
import direction  # noqa: E402  (no two services writing one Plex playlist: /from/playlists, /from/sync)


# ---------------------------------------------------------------- Audiobookshelf
# settings.json "audiobookshelf": {"url"}, the owner's; each person's own sign-in is in
# books.json (audiobooks.py).
def books_url():
    return (auth.settings.get("audiobookshelf") or {}).get("url") or ""


def books_setup(body):
    url = audiobooks.check_url(body.get("url"))
    try:
        req = urllib.request.Request(url + "/status", headers={"Accept": "application/json", "User-Agent": "StormAmp"})
        with urllib.request.urlopen(req, timeout=10) as r:
            st = json.loads(r.read() or b"{}")
    except (urllib.error.URLError, OSError, ValueError) as e:
        raise ApiError(400, f"Couldn't reach Audiobookshelf at {url} ({getattr(e, 'reason', e)})") from None
    if not isinstance(st, dict) or not ("serverVersion" in st or "isInit" in st):
        raise ApiError(400, f"{url} doesn't look like Audiobookshelf")
    if url != books_url():
        books.forget_all()                          # (another server: everyone signs in to it)
    auth.save_setting("audiobookshelf", {"url": url})
    return st.get("serverVersion") or ""


# ---------------------------------------------------------------- read-along text
# settings.json "transcriber": {"url", "key" (DPAPI)}: where audiobooks' read-along text is made
# (transcriber/server.py). See readalong.py.
# (the services kept as settings.json <name>: {"url", "key" (DPAPI)}: the transcriber, the
# Libation helper and Tidarr)
HOST_URL = r"https?://[A-Za-z0-9.\-\[\]:]+"
SERVICE_KEY = r"[A-Za-z0-9_-]{20,100}"


def keyed_cfg(name):
    """Its address and key (unprotected), or None if either is missing or the key can't be read."""
    c = auth.settings.get(name) or {}
    if not c.get("url") or not c.get("key"):
        return None
    try:
        return {"url": c["url"], "key": dpapi.unprotect(c["key"])}
    except Exception:
        return None


def keyed_setup(name, body, *, url_re, bad_url, need_key, key_re, bad_key, check, errors):
    """Check a new address (and key: none keeps the saved one) with `check(url, key)`, which raises
    one of `errors` if it won't do; then keep them."""
    url = str(body.get("url", "")).strip().rstrip("/")
    key = str(body.get("key", "")).strip()
    if not re.fullmatch(url_re, url):
        raise ApiError(400, bad_url)
    c = auth.settings.get(name) or {}
    if not key and not c.get("key"):
        raise ApiError(400, need_key)
    if key and not re.fullmatch(key_re, key):
        raise ApiError(400, bad_key(key) if callable(bad_key) else bad_key)
    if not key and url.lower() != str(c.get("url") or "").rstrip("/").lower() and body.get("keepKey") is not True:
        # (only the address changed: the saved key isn't sent to a new address to check it - which would hand it
        # to whatever answers there - unless the owner says to (keepKey: true). Audit 2026-11-27 L12)
        raise ApiError(400, "That's a different address from the saved one, so the saved key wasn't sent there. "
                            "Paste the key again to use it at the new address")
    try:
        check(url, key or dpapi.unprotect(c["key"]))
    except errors as e:
        raise ApiError(400, str(e))
    auth.save_setting(name, {"url": url, "key": dpapi.protect(key) if key else c["key"]})
    if plain_http_warning(url):
        print(f"Self-hosted services: {name} is at {url}: {plain_http_warning(url)}", flush=True)


def plain_http_warning(url):
    """A warning when a service's address is plain http:// to somewhere outside the home network (its key would
    cross the internet readable), else None. http:// at home - this PC, the home network, Tailscale, a plain
    machine name - is how these services are usually run, and isn't warned about (L12)."""
    parts = urllib.parse.urlsplit(str(url or ""))
    if parts.scheme.lower() != "http" or not parts.hostname:
        return None
    host = parts.hostname
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or any(ip in n for n in _TAILNETS):
            return None
    except ValueError:
        if "." not in host or host.lower().endswith((".local", ".lan", ".home", ".internal", ".home.arpa", ".ts.net")):
            return None
    return "plain http:// to an address outside the home network: its key is sent unencrypted. Use https:// there"


def transcriber_cfg():
    return keyed_cfg("transcriber")


def transcriber_status():
    c = auth.settings.get("transcriber") or {}
    out = {"url": c.get("url") or "", "hasKey": bool(c.get("key")), "ok": False, "error": None}
    cfg = transcriber_cfg()
    if cfg:
        try:
            h = readalong.Transcriber(cfg["url"], cfg["key"]).health()
            out.update(ok=True, model=h.get("model"))
        except readalong.ReadAlongError as e:
            out["error"] = str(e)
    return out


# ---------------------------------------------------------------- what other people may do
# settings.json "grants": {uid: [permissions]}: what the owner lets each other person do (the
# owner can do everything). Set in Settings › People (and read-along's in its own dialog).
#   books           Books at all: audiobooks and ebooks from Audiobookshelf (signing in to it
#                   with their own account, playing, reading, their progress). Without it,
#                   nothing of Books, and no read-along either
#   readalong       make audiobooks' read-along text (books in their own Audiobookshelf), and
#                   stop what they started; removing it stays the owner's
#   tidal           Tidal at all: the owner's On Tidal playlists (to look at and play from the
#                   library), Tidal's artist and album pages. Each of these needs it too:
#   tidal.search    Tidal's results when searching the library
#   tidal.play      play songs from Tidal (through Tidarr's player)
#   tidal.download  download songs, albums and music videos with Tidarr
#   tidal.atmos     (4 Dec 2026) download Tidal's Dolby Atmos-only editions. A release with stereo as well isn't one:
#                   tiddl takes the stream Tidal gives a plain request, stereo. Off unless ticked; it means nothing
#                   without tidal.download. Checked in tidarr_download (_atmos_refused)
# Setting up Tidal and Tidarr, syncing the copies, adding to the owner's Tidal playlists and
# the music video folder's upkeep stay the owner's.
# (Tidal, for the others: Search (Tidal's results in the library's search, and the Tidal artist and
# album pages and following that come with them), Play (whole songs, through Tidarr) and Download,
# each on its own. The owner's Tidal playlists are the owner's only.)
#   ytm             YouTube Music at all (2026-11-14): sign in to their own account (Google, by a code
#                   on another device), choose their own playlists to copy there and keep them up.
#                   The owner's YouTube Music, and setting up the Google Cloud client everyone's
#                   sign-in goes through, stay the owner's
#   ytm.upload      upload songs YouTube Music doesn't have, to their own account. Needs the web
#                   sign-in (the Android app's), since Google only takes uploads from one
#   ytm.search      YouTube Music's results when searching the library (2026-11-28), and its preview
#                   screen (YouTube's own player). Searched signed out: nobody's YouTube sign-in is used
#   ytm.download    download songs from those results with yt-dlp, into the music folder (ytdl.py).
#                   Installing yt-dlp, and its format and folder, stay the owner's
#   apikeys         make API keys (Settings > API Keys) for Home Assistant and the like (2026-11-13). Taken
#                   away, their keys are locked for auth.KEY_LOCK_DAYS, then deleted; the owner can delete them at once.
#   tidal.sync      their own Tidal (2026-11-15): sign in to their own Tidal account (through the
#                   owner's Tidal app), choose their own playlists to copy there and keep them up.
#                   Setting up the Tidal app (its client ID) stays the owner's
#   spotify         their own Spotify (2026-11-15): as tidal.sync, through the owner's Spotify app.
#                   Spotify itself only lets in the people added to that app (5 at most)
#   rip             rip audio CDs in the Windows app (18 Dec 2026, ripcd.py): look a disc up (MusicBrainz,
#                   gnudb) and get its cover. Means nothing without one of these two:
#   rip.library     put what they rip into one of Plex's music folders (their choice of which)
#   rip.folder      keep what they rip in a folder on their own PC; FLAC is made there, any other
#                   format by the server's ffmpeg
#   tvapp           put StormAmp on their own Samsung TVs with the StormAmp app on their own computer (27 Dec 2026,
#                   tvrelay.py, tvsign/): signed with their own Samsung certificates, kept on that computer. The
#                   server only hands out the TV app's files, and passes on an update asked for with their key
GRANTS = ("books", "readalong", "audible", "tidal.search", "tidal.play", "tidal.download", "tidal.atmos", "tidal.sync", "ytm", "ytm.upload",
          "ytm.search", "ytm.download", "spotify", "backups", "apikeys", "rip", "rip.library", "rip.folder",
          "tvapp")


def ticked(uid):
    """What's ticked for someone."""
    g = set((auth.settings.get("grants") or {}).get(uid) or [])
    if uid in (auth.settings.get("readalongBy") or []):   # (before grants: read-along's own list)
        g.add("readalong")
    return g & set(GRANTS)


def grants_of(uid):
    """What someone may do now."""
    if uid == OWNER:
        return set(GRANTS)
    if not users.name(uid):                         # (signed out for good: nothing)
        return set()
    g = ticked(uid)
    if "books" not in g:
        g -= {"readalong", "audible"}               # (read-along and Audible are part of Books)
    if "ytm.search" not in g:
        g -= {"ytm.download"}                       # (downloads are from YouTube Music's search results)
    if "tidal.download" not in g:
        g -= {"tidal.atmos"}                        # (Atmos is a kind of download)
    if "rip" not in g:
        g -= {"rip.library", "rip.folder"}          # (ripping CDs at all, then where to)
    return g


def grants_tidal_once():
    """When Tidal's grants became Search, Play and Download on their own (there was "Tidal" itself,
    the owner's playlists and Tidal's pages, with those three under it): each is kept for those who
    had it with "Tidal" ticked; "Tidal" goes (once)."""
    if auth.settings.get("grantsTidal2"):
        return
    allg, changed = dict(auth.settings.get("grants") or {}), []
    for uid, g in list(allg.items()):
        g = set(g or [])
        new = {x for x in g if not x.startswith("tidal")} | ({"tidal.search", "tidal.play", "tidal.download"} & g if "tidal" in g else set())
        if new != g:
            allg[uid] = sorted(new)
            if not allg[uid]:
                del allg[uid]
            changed.append(f"{users.name(uid) or uid}: {', '.join(sorted(new & {'tidal.search', 'tidal.play', 'tidal.download'})) or 'no Tidal'}")
    if changed:
        auth.save_setting("grants", allg)
        print(f"People: Tidal is now Search, Play and Download, each on its own ({'; '.join(changed)})", flush=True)
    auth.save_setting("grantsTidal2", True)


def grant_books_once():
    """When Books became something to allow: everyone already signed in to Audiobookshelf
    through StormAmp keeps it (once; after that it's the owner's choice in Settings › People)."""
    if auth.settings.get("booksGranted"):
        return
    allg = dict(auth.settings.get("grants") or {})
    kept = []
    for u in users.people():
        if books.status(u["id"])["on"] and "books" not in (allg.get(u["id"]) or []):
            allg[u["id"]] = sorted(set(allg.get(u["id"]) or []) | {"books"})
            kept.append(u["name"])
    if kept:
        auth.save_setting("grants", allg)
        print(f"People: Books is now something to allow; kept for {', '.join(kept)} (signed in to Audiobookshelf)", flush=True)
    auth.save_setting("booksGranted", True)


def grant_apikeys_once():
    """When API keys became something to allow: everyone who already has a key keeps it (once; after that it's
    the owner's choice in Settings > People)."""
    if auth.settings.get("apikeysGranted"):
        return
    allg = dict(auth.settings.get("grants") or {})
    kept = []
    for u in users.people():
        if auth.api_keys_of(u["id"]) and "apikeys" not in (allg.get(u["id"]) or []):
            allg[u["id"]] = sorted(set(allg.get(u["id"]) or []) | {"apikeys"})
            kept.append(u["name"])
    if kept:
        auth.save_setting("grants", allg)
        print(f"People: API keys are now something to allow; kept for {', '.join(kept)} (they have keys)", flush=True)
    auth.save_setting("apikeysGranted", True)


def can_books(uid):
    return may(uid, "books")


def may(uid, what):
    return what in grants_of(uid)


DIAG_POSTS, DIAG_LINES = 10, 3000     # /api/diag, for each person: posts a minute, lines an hour
_diag_seen, _diag_lock = {}, threading.Lock()
_grants_lock = threading.RLock()     # (who may do what: one change at a time, never one lost, audit 2026-11-20)


def _one_at_a_time(fn):
    def wrapped(*a, **k):
        with _grants_lock:
            return fn(*a, **k)
    wrapped.__name__, wrapped.__doc__ = fn.__name__, fn.__doc__
    return wrapped


@_one_at_a_time
def set_grants(uid, what):
    if not isinstance(uid, str):
        raise ApiError(404, "That person hasn't signed in to StormAmp")
    if not isinstance(what, list) or not all(isinstance(x, str) and x in GRANTS for x in what):
        raise ApiError(400, "Not something that can be allowed")
    # Someone Plex says the server is shared with, who has never signed in: kept under who they
    # are until they do (take_waiting_grants), since the id plex.tv gives isn't the one they'll
    # arrive with.
    if not users.name(uid):
        p = plex_person(uid)
        if not p:
            raise ApiError(404, "That person hasn't signed in to StormAmp, and Plex doesn't say your "
                                "server is shared with them")
        waiting = dict(auth.settings.get("grantsWaiting") or {})
        key = waiting_key(p)
        if what:
            waiting[key] = sorted(set(what))
        else:
            waiting.pop(key, None)
        auth.save_setting("grantsWaiting", waiting or None)
        print(f"People: {p['name']} may: {', '.join(sorted(set(what))) or 'nothing extra'} "
              f"(waiting for their first sign-in)", flush=True)
        return
    had = may(uid, "apikeys")
    allg = dict(auth.settings.get("grants") or {})
    allg[uid] = sorted(set(what))
    if not allg[uid]:
        del allg[uid]
    auth.save_setting("grants", allg)
    if had and "apikeys" not in what:
        n = auth.lock_api_keys(uid)
        if n:
            print(f"People: {person_name(uid)}'s {n} API key{'s' if n != 1 else ''} locked; deleted in "
                  f"{KEY_LOCK_DAYS} days unless allowed again", flush=True)
    elif "apikeys" in what and not had:
        n = auth.unlock_api_keys(uid)
        if n:
            print(f"People: {person_name(uid)}'s {n} locked API key{'s work' if n != 1 else ' works'} again", flush=True)
    by = [u for u in auth.settings.get("readalongBy") or [] if u != uid]
    if by != (auth.settings.get("readalongBy") or []):
        auth.save_setting("readalongBy", by or None)
    print(f"People: {person_name(uid)} may now: {', '.join(sorted(set(what))) or 'nothing extra'}", flush=True)


@_one_at_a_time
def drop_grants(uid):
    """Everything someone was let do, taken away (their access to the Plex server has ended: plex_for)."""
    if uid == OWNER:
        return
    allg = dict(auth.settings.get("grants") or {})
    by = [u for u in auth.settings.get("readalongBy") or [] if u != uid]
    if uid in allg:
        del allg[uid]
        auth.save_setting("grants", allg)
    if by != (auth.settings.get("readalongBy") or []):
        auth.save_setting("readalongBy", by or None)


# Who the Plex server is shared with, as plex.tv has it (plexauth.shared_people). Asked for
# at most every PLEX_PEOPLE_FOR seconds: it's for a dialog, and plex.tv needn't hear from us
# more often than that. Nobody is let in by this - it only means the owner can allow things
# before someone's first sign-in, instead of waiting for them to turn up.
PLEX_PEOPLE_FOR = 600
_plex_people = {"at": 0, "list": [], "error": None, "asking": False}


def _ask_plex_people():
    """Ask plex.tv. Sets what came back, or what went wrong; never raises."""
    try:
        token = plex.owner_token() if plex and hasattr(plex, "owner_token") else None
        if not token:
            raise plexauth.PlexAuthError("StormAmp hasn't a Plex token to ask with")
        got = plexauth.shared_people(plex_client_id(), plex.owner_token(), current_server_id())
        _plex_people.update(list=got, error=None)
    except plexauth.PlexAuthError as e:
        _plex_people.update(error=str(e))            # (the list we had, if any, stays)
    except Exception as e:                           # (never take the dialog down with it)
        _plex_people.update(error=f"Couldn't ask plex.tv: {type(e).__name__}")
    finally:
        _plex_people.update(at=time.time(), asking=False)


def plex_people(force=False):
    """[{"id", "name", ...}] of everyone the server is shared with, and what went wrong if
    anything. Only Check Again waits for plex.tv (force): otherwise a stale answer is handed
    back at once and a fresh one fetched behind it, so a slow or unreachable plex.tv can't
    hold up the People dialog."""
    fresh = _plex_people["at"] and time.time() - _plex_people["at"] < PLEX_PEOPLE_FOR
    if force:
        _ask_plex_people()
    elif not fresh and not _plex_people["asking"]:
        _plex_people["asking"] = True
        th = threading.Thread(target=_ask_plex_people, daemon=True)
        th.start()
        if not _plex_people["at"]:
            th.join(3)                               # (never asked: worth a moment, not a wait)
    return _plex_people["list"], _plex_people["error"]


def _share_gone(uid):
    """True only when plex.tv, asked just now, answered, and the server isn't shared with this person (signed in here
    as uid) any more. Couldn't ask, or an error: False - nothing is taken away on a guess (review 2026-12-11)."""
    try:
        _ask_plex_people()
        if _plex_people["error"]:
            return False
        return not any(signed_in_as(p) == uid for p in _plex_people["list"])
    except Exception:       # noqa: BLE001 (never a reason to take anything away)
        return False


def plex_person(uid):
    """What Plex says about someone the server is shared with, if anything."""
    return next((p for p in _plex_people["list"] if p["id"] == uid), None)


# plex.tv's id for someone the server is shared with is NOT the id they sign in here as
# (2026-11-16: the owner saw everyone who had already signed in listed twice). So people are
# matched by who they are - their Plex username, e-mail or name - and anything the owner
# allows before a first sign-in waits under that, not under an id that won't come back.
def _names_of(*bits):
    return {b.strip().lower() for b in bits if b and b.strip()}


def plex_names(p):
    """What a person from plex.tv can be recognised by."""
    return _names_of(p.get("username"), p.get("email"), p.get("name"))


def signed_in_as(p):
    """The uid of the person who signed in as this Plex person, or None."""
    for u in users.people():
        if u["id"] == p["id"] or (plex_names(p) & _names_of(users.username(u["id"]), users.name(u["id"]))):
            return u["id"]
    return None


def person_gone(uid, names):
    """Is this server no longer shared with this person at all? True only when plex.tv's own list of who it's
    shared with has just been read without trouble and nobody in it is them, by id or by any of `names` (their Plex
    username and name, as they were when they were signed in here). Not known, not read, or read a while ago: False.
    An EMPTY list is "can't tell" as well, never "everyone has gone": plex.tv answering with nobody and no error
    made every signed-out owner's waiting songs go (second review, 30 Nov).
    For tidalwait.py, which lets a waiting song go only on a True: a sign-in here that has merely ended isn't it.
    It asks every HOLD while such a song waits, so plex.tv is asked on one person's account at most once in
    GONE_ASK_EVERY; a list read lately for anything else (the People dialog) is used without asking."""
    if uid == OWNER or not names:
        return False
    now = time.time()
    if not (_plex_people["at"] and now - _plex_people["at"] < PLEX_PEOPLE_FOR):
        if now - _gone_asked.get(uid, 0) < GONE_ASK_EVERY:
            return False
        _gone_asked[uid] = now
        plex_people(force=True)
    people, why, at = _plex_people["list"], _plex_people["error"], _plex_people["at"]
    if why or not people or not at or time.time() - at > PLEX_PEOPLE_FOR:
        return False
    return not any(p["id"] == uid or (plex_names(p) & set(names)) for p in people)


GONE_ASK_EVERY = 6 * 3600   # s between asks of plex.tv on one person's account, for person_gone
_gone_asked = {}            # uid -> when plex.tv was last asked on their account


def waiting_key(p):
    """What grants set before a first sign-in are kept under: their Plex username, else their
    e-mail, else their name - whichever they'll sign in with."""
    return (p.get("username") or p.get("email") or p.get("name") or "").strip().lower()


def waiting_grants(key):
    return sorted(set((auth.settings.get("grantsWaiting") or {}).get(key) or []) & set(GRANTS))


@_one_at_a_time
def take_waiting_grants(uid, acct):
    """Someone has just signed in: anything the owner allowed them beforehand becomes theirs."""
    waiting = dict(auth.settings.get("grantsWaiting") or {})
    if not waiting:
        return
    mine = _names_of(acct.get("username"), acct.get("email"))
    key = next((k for k in waiting if k in mine), None)
    if not key:
        # (by display name, for someone Plex gives no username or e-mail for: waiting_key. A display name is free
        # text, so never when it's the username or e-mail of someone else the library is shared with - whoever
        # knew a pending username could have named themselves that and taken its grants: audit 4 Dec. Plex not
        # saying who's shared with: not by name this time; it's looked at again at their next sign-in)
        shared, why = plex_people()
        taken = set() if why else {n for p in shared for n in _names_of(p.get("username"), p.get("email"))}
        named = _names_of(acct.get("name"))
        key = None if why else next((k for k in waiting if k in named and k not in taken), None)
    if not key:
        return
    what = sorted(set(waiting.pop(key) or []) & set(GRANTS))
    auth.save_setting("grantsWaiting", waiting or None)
    if not what:
        return
    allg = dict(auth.settings.get("grants") or {})
    allg[uid] = sorted(set(allg.get(uid) or []) | set(what))
    auth.save_setting("grants", allg)
    print(f"People: {acct.get('name') or uid} signed in and may now: {', '.join(allg[uid])} "
          f"(set before they ever opened StormAmp)", flush=True)


def person_name(uid):
    """Their name: StormAmp's if they've signed in, else Plex's."""
    return users.name(uid) or (plex_person(uid) or {}).get("name") or "Someone"


def people_grants():
    """Settings › People: everyone the library is shared with - those who have signed in, and
    those who haven't yet, so what each may do can be set before they ever open StormAmp."""
    def keys(uid):
        ks = auth.api_keys_of(uid)
        locked = [k for k in ks if k.get("locked")]
        return {"count": len(ks), "locked": len(locked), "deleteAt": min((k["deleteAt"] for k in locked), default=None)}
    shared, why = plex_people()
    owner_names = _names_of(auth.settings.get("ownerUsername"), auth.settings.get("ownerName"))
    rows = [{**u, "signedIn": True} for u in users.people()]
    # Anyone Plex says the server is shared with who hasn't signed in here. Matched by name
    # rather than by id, since plex.tv's id isn't the one they sign in as; the owner is in
    # Plex's list as themselves, and can already do everything.
    rows += [{"id": p["id"], "name": p["name"], "signedIn": False, "waiting": waiting_key(p)}
             for p in shared
             if not signed_in_as(p) and p["id"] != OWNER and not (plex_names(p) & owner_names)]
    rows.sort(key=lambda u: (not u["signedIn"], u["name"].lower()))
    return {"people": [{**u, "grants": sorted(ticked(u["id"])) if u["signedIn"] else waiting_grants(u["waiting"]),
                        "keys": keys(u["id"])} for u in rows],
            "grants": list(GRANTS), "tidarr": bool(tidarr_cfg().get("key")), "libation": bool(libation_cfg()),
            "plexError": why}


def can_info(uid):
    """What the apps should offer this person (the owner: everything that's set up)."""
    g, tdr = grants_of(uid), bool(tidarr_cfg().get("key"))
    # (tidal: may look at Tidal (its pages, following), with Search)
    return {"apikeys": "apikeys" in g, "books": "books" in g, "readalong": "readalong" in g, "audible": "audible" in g, "tidal": "tidal.search" in g,
            "tidalSearch": "tidal.search" in g and tdr, "tidalPlay": "tidal.play" in g and tdr,
            "tidalDownload": "tidal.download" in g and tdr,
            "tidalAtmos": "tidal.atmos" in g and "tidal.download" in g and tdr,   # (Dolby Atmos downloads: tidal.js tdrNoGet)
            # their own Tidal (2026-11-15): copying their playlists to their own Tidal account
            "tidalSync": "tidal.sync" in g,
            # their own YouTube Music (2026-11-14): copying their playlists there, and uploading
            # songs it doesn't have (which needs the web sign-in: the Android app's)
            "ytm": "ytm" in g, "ytmUpload": "ytm.upload" in g,
            # YouTube Music's results in the library's search, and downloading them with yt-dlp (2026-11-28;
            # Download only once yt-dlp is installed)
            "ytmSearch": "ytm.search" in g, "ytmDownload": "ytm.download" in g and bool(_ytdl_tools.ytdlp()),
            # their own Spotify (2026-11-15): copying their playlists to their own Spotify account
            "spotify": "spotify" in g,
            # ripping CDs in the Windows app (18 Dec 2026, ripcd.py): at all, into the library, into a folder of theirs
            "rip": "rip" in g and ("rip.library" in g or "rip.folder" in g),
            "ripLibrary": "rip.library" in g, "ripFolder": "rip.folder" in g,
            # their own Samsung TVs, from the StormAmp app on their computer (27 Dec 2026, tvrelay.py)
            "tvApp": "tvapp" in g}


# YouTube Music paths that are the owner's whoever asks: the Google Cloud client everyone's
# sign-in goes through, and the sign-in window that opens a browser on the StormAmp PC (other
# people sign in for uploads in the Android app instead).
OWNER_YTM = {"/client", "/window/start", "/window/renew", "/window/signout"}


def can_readalong(uid):
    return may(uid, "readalong")


def readalong_by():
    return [u["id"] for u in users.people() if may(u["id"], "readalong")]


def readalong_allow(uids):
    if not isinstance(uids, list) or not all(isinstance(u, str) for u in uids):
        raise ApiError(400, "Who can make read-along text: a list of people")
    for u in users.people():
        g, want = ticked(u["id"]), u["id"] in uids
        if want != ("readalong" in g):
            set_grants(u["id"], sorted((g | {"readalong"}) if want else (g - {"readalong"})))


def transcriber_setup(body):
    keyed_setup("transcriber", body, url_re=HOST_URL, key_re=SERVICE_KEY,
                bad_url="Type the transcriber's address, like http://192.168.1.20:9300",
                need_key="Paste the transcriber's key too (the file \"key\" in its folder)",
                bad_key="That isn't the transcriber's key: it's one line of letters, digits, - and _ (the file \"key\" in its folder)",
                check=lambda url, key: readalong.Transcriber(url, key).health(), errors=readalong.ReadAlongError)


# ---------------------------------------------------------------- Audible (through Libation)
# settings.json "libation": {"url", "key" (DPAPI)}: StormAmp's Libation helper
# (libation-helper/helper.py). See audible.py.
aud = None                  # audible.Audible (made in main)
ytm_people = None           # ytmpeople.People: everyone else's YouTube Music sign-ins (made in main)
_ytm_theirs = {}            # uid -> their own YouTube Music (musicservices.YTMusicService), made as needed
_ytm_theirs_lock = threading.Lock()


tidal_people = None         # ytmpeople.People: everyone else's Tidal sign-ins (made in main)
_tidal_theirs = {}          # uid -> their own Tidal (musicservices.TidalService), made as needed
spotify_people = None       # ytmpeople.People: everyone else's Spotify sign-ins (made in main)
_spotify_theirs = {}        # uid -> their own Spotify (musicservices.SpotifyService), made as needed


def _down_activity(s, now):
    """A service's playlists being brought back to Plex (downsync.py), for Activity."""
    out = []
    for d, kind in ((s.down, "down"), (s.both, "both")):     # (and Both Ways: twoway.py)
        if d is None:
            continue
        if d.running:
            pr = d.progress or {}
            out.append({"svc": s.key, "name": s.name, kind: True, "running": True,
                        "progress": {"title": pr.get("title") or "", "index": pr.get("index", 0), "count": pr.get("count", 0),
                                     "done": 0, "total": 0}})
        elif d.last and now - d.last["at"] < RECENT:
            out.append({"svc": s.key, "name": s.name, kind: True, "running": False, **d.last})
    f = getattr(s, "_find", None)               # (Find Missing Songs, findmissing.py: only once it's been made)
    if f is not None:
        if f.running:
            pr = f.progress or {}
            out.append({"svc": s.key, "name": s.name, "find": True, "running": True,
                        "progress": {"title": pr.get("title") or "", "index": 0, "count": 1,
                                     "done": pr.get("done", 0), "total": pr.get("total", 0), "step": "Finding missing songs"}})
        elif f.last and now - f.last["at"] < RECENT:
            out.append({"svc": s.key, "name": s.name, "find": True, "running": False, **f.last})
    return out


def tidal_for(uid):
    """Someone's own Tidal: the owner's is SERVICES["tidal"], everyone else's is their own, with
    their sign-in, their Plex and their own copies (tidal.<uid>.json)."""
    if uid == OWNER or uid is None:
        return SERVICES["tidal"]
    with _ytm_theirs_lock:
        svc = _tidal_theirs.get(uid)
        if svc is None:
            svc = musicservices.TidalService(uid)
            safe = re.sub(r"[^\w.-]", "_", uid)[:60]
            svc.backup = tidal.Backup(os.path.join(DATA, f"tidal.{safe}.json"), svc.connect, svc.plex, svc.name)
            _tidal_theirs[uid] = svc
        return svc


def _mirror_tidal_id(rk, t, slow):
    """Pay Back on Tidal (tidalmirror.py): the owner's Tidal song for library song `rk`, as the Tidal sync matched it -
    only a sure match ("auto", or the owner's own "manual"). slow=False: only what's known already ((None, None) when it
    would have to be looked up); slow=True: looked up on Tidal with the owner's sign-in, and kept like a sync's.
    With stand-ins on, a song with none (not found, or waiting in Review; not one the owner skipped) gets one of the
    same artist's songs instead: (tidal id, why the song itself isn't played, the stand-in's title)."""
    svc = SERVICES["tidal"]
    b = svc.backup
    unsure = "Its Tidal match isn't sure: check it on the Tidal page"
    with b._lock:
        m = dict(b.state["matches"].get(str(rk)) or {})
    known = bool(m) and m.get("fp") == tidal.fingerprint(t)
    why = None
    if known:
        if m.get("status") in ("auto", "manual") and m.get("id"):
            return str(m["id"]), None
        if m.get("status") == "skip":
            return None, "You left this song off Tidal (the Tidal page's matches)"
        why = unsure if m.get("status") == "review" else "Not found on Tidal"
        if not mirror.standin:
            return None, why
    if not svc.signed_in():
        return None, "Tidal isn't signed in (Settings › Services › Tidal)"
    if not slow:
        return None, None
    td = svc.connect()
    if not known:
        m = b.match_for(td, {**t, "ratingKey": str(rk)})
        b.save()
        if m.get("status") in ("auto", "manual") and m.get("id"):
            return str(m["id"]), None
        why = unsure if m.get("status") == "review" else "Not found on Tidal"
        if not mirror.standin:
            return None, why
    c, whynot = mirror_standins.pick(td, t)
    if not c:
        return None, f"{why}: {whynot}"
    return str(c["ratingKey"]), why, f"{c['title']} · {c['artist']}"


mirror = tidalmirror.Mirror(DATA, _mirror_tidal_id, lastfm_key=lambda: provider_key("lastfm"))
mirror_standins = tidalmirror.StandIns()
# (the helper's own endpoints: no sign-in, only this PC, with the key in the data folder: Handler._mirror_helper)
MIRROR_API = {"/api/tidalmirror/next", "/api/tidalmirror/said", "/api/tidalmirror/beat", "/api/tidalmirror/show",
              "/api/tidalmirror/resume"}


def spotify_for(uid):
    """Someone's own Spotify, as tidal_for: the owner's is SERVICES["spotify"], everyone else's
    their own (spotify.<uid>.json)."""
    if uid == OWNER or uid is None:
        return SERVICES["spotify"]
    with _ytm_theirs_lock:
        svc = _spotify_theirs.get(uid)
        if svc is None:
            svc = musicservices.SpotifyService(uid)
            safe = re.sub(r"[^\w.-]", "_", uid)[:60]
            svc.backup = tidal.Backup(os.path.join(DATA, f"spotify.{safe}.json"), svc.connect, svc.plex, svc.name)
            _spotify_theirs[uid] = svc
        return svc


def ytm_for(uid):
    """Someone's own YouTube Music: the owner's is SERVICES["ytm"] as it always was, everyone
    else's is their own, with their sign-in, their Plex and their own copies (ytmusic.<uid>.json)."""
    if uid == OWNER:
        return SERVICES["ytm"]
    with _ytm_theirs_lock:
        svc = _ytm_theirs.get(uid)
        if svc is None:
            svc = musicservices.YTMusicService(uid)
            safe = re.sub(r"[^\w.-]", "_", uid)[:60]
            svc.backup = tidal.Backup(os.path.join(DATA, f"ytmusic.{safe}.json"), svc.connect, svc.plex, svc.name)
            _ytm_theirs[uid] = svc
        return svc


def libation_cfg():
    return keyed_cfg("libation")


def libation_status():
    c = auth.settings.get("libation") or {}
    out = {"url": c.get("url") or "", "hasKey": bool(c.get("key")), "ok": False, "error": None, "version": None}
    cfg = libation_cfg()
    if cfg:
        try:
            out.update(ok=True, version=audible.Helper(cfg["url"], cfg["key"]).health().get("version"))
        except audible.AudibleError as e:
            out["error"] = str(e)
    return out


def libation_setup(body):
    keyed_setup("libation", body, url_re=HOST_URL, key_re=SERVICE_KEY,
                bad_url="Type the Libation helper's address, like http://192.168.1.30:9310",
                need_key="Paste the helper's key too (the file helper-key/key in /opt/libation)",
                bad_key="That isn't the helper's key: it's one line of letters, digits, - and _ (the file helper-key/key)",
                check=lambda url, key: audible.Helper(url, key).health(), errors=audible.AudibleError)


def audible_downloaded():
    """The Libation helper has downloaded more books: Audiobookshelf scans for them now (as the
    owner, if they're an Audiobookshelf admin signed in to Books; else its own folder watching
    or schedule finds them)."""
    try:
        libs = (books.req(OWNER, "GET", "/api/libraries", timeout=10) or {}).get("libraries") or []
        for lb in libs:
            if lb.get("mediaType", "book") == "book" and lb.get("id"):
                books.scan(OWNER, lb["id"])
                print(f"Audible: new books downloaded; Audiobookshelf is scanning {lb.get('name') or lb['id']}", flush=True)
    except audiobooks.BooksError as e:
        print(f"Audible: new books downloaded; couldn't have Audiobookshelf scan ({e})", flush=True)


# A book Libation downloads for someone goes in their My Books, once Audiobookshelf has it: found
# by its ASIN (Libation puts it in the folder's name, "Title [B0…]"; Audiobookshelf may have it
# in the book's details too).
_ASIN_IN = re.compile(r"\[([A-Za-z0-9]{10})\]")


def _abs_asins(uid):
    """{ASIN: item id} of every book in Audiobookshelf's book libraries, as uid sees them."""
    out = {}
    libs = (books.req(uid, "GET", "/api/libraries", timeout=10) or {}).get("libraries") or []
    for lb in libs:
        if lb.get("mediaType", "book") != "book" or not lb.get("id"):
            continue
        for page in range(200):
            r = books.req(uid, "GET", f"/api/libraries/{lb['id']}/items?limit=500&page={page}&minified=1", timeout=30) or {}
            got = r.get("results") or []
            for it in got:
                meta = (it.get("media") or {}).get("metadata") or {}
                found = set(_ASIN_IN.findall(it.get("relPath") or "") + _ASIN_IN.findall(it.get("path") or ""))
                if meta.get("asin"):
                    found.add(str(meta["asin"]))
                for a in found:
                    out.setdefault(a.upper(), it.get("id"))
            if len(got) < 500:
                break
    return out


def audible_to_shelf():
    """Lately downloaded Audible books into their owners' My Books (each once)."""
    pending, gone = aud.new_downloads()
    for p in gone:
        print(f"Audible: “{p['title']}” wasn't found in Audiobookshelf within 2 days, so it isn't in "
              f"{user_info(p['uid'])['name']}'s My Books", flush=True)
    if not pending:
        return
    asins = None
    for asker in [OWNER] + sorted({p["uid"] for p in pending}):   # (anyone signed in to Audiobookshelf)
        try:
            asins = _abs_asins(asker)
            break
        except audiobooks.BooksError:
            continue
    if asins is None:
        return
    for p in pending:
        iid = asins.get(p["asin"].upper())
        if not iid:
            continue                                 # (not scanned in yet: next time)
        if may(p["uid"], "books"):
            try:
                prefs.shelf_set_many(p["uid"], [iid], True)
                print(f"Audible: “{p['title']}” put in {user_info(p['uid'])['name']}'s My Books", flush=True)
            except ValueError as e:
                print(f"Audible: “{p['title']}” not put in {user_info(p['uid'])['name']}'s My Books ({e})", flush=True)
        aud.shelved(p["uid"], p["asin"])


def audible_shelf_watch():
    while True:
        time.sleep(60)
        try:
            if libation_cfg():
                audible_to_shelf()
        except Exception:
            traceback.print_exc()


# ---------------------------------------------------------------- Tidarr
# settings.json "tidarr": {"url", "key" (DPAPI)}. See tidarr.py.
def tidarr_cfg():
    return auth.settings.get("tidarr") or {}


def tidarr_client():
    c = tidarr_cfg()
    if not c.get("url") or not c.get("key"):
        raise ApiError(400, "Set up Tidarr first (Services › Tidarr)")
    return tidarr.Tidarr(c["url"], dpapi.unprotect(c["key"]))


def tidarr_status():
    c = tidarr_cfg()
    out = {"url": c.get("url") or "", "hasKey": bool(c.get("key")), "ok": False, "error": None}
    if c.get("url") and c.get("key"):
        try:
            tidarr_client().check()
            out["ok"] = True
        except tidarr.TidarrError as e:
            out["error"] = str(e)
    return out


def tidarr_setup(body):
    keyed_setup("tidarr", body, url_re=HOST_URL + r"(/[A-Za-z0-9._~/-]*)?",   # (Tidarr may be under a path)
                key_re=r"[0-9a-fA-F]{64}",                                    # (Tidarr makes 32 random bytes, in hex)
                bad_url="Type Tidarr's address, like http://192.168.1.20:8484",
                need_key="Paste Tidarr's API key too (in Tidarr: Settings)",
                bad_key=lambda key: f"That isn't a whole Tidarr API key: they're 64 characters of 0–9 and a–f, and what was "
                                    f"pasted is {len(key)} characters{'' if re.fullmatch(r'[0-9a-fA-F]*', key) else ', with others in it'}. "
                                    "Tidarr's Copy button doesn't work on a plain http:// address: select the key and press Ctrl+C instead.",
                check=lambda url, key: tidarr.Tidarr(url, key).check(), errors=tidarr.TidarrError)


# Services › Tidarr › Find On Network (the owner's, 23 Dec 2026): the Tidarrs on the server's own home network.
# Only the private IPv4 subnets this server is on (each taken as its /24, at most 4 of them) are looked through,
# one look at a time, for at most 12 seconds; asked again within 20 seconds, the last answer is given again.
_tidarr_scan_lock = threading.Lock()
_tidarr_scan_last = {"at": 0.0, "got": None}


def tidarr_scan_subnets():
    nets = []
    for a in lan_addresses():
        try:
            ip = ipaddress.ip_address(a)
        except ValueError:
            continue
        if ip.version != 4 or not ip.is_private or ip.is_loopback or ip.is_link_local:
            continue
        n = ipaddress.ip_network(f"{a}/24", strict=False)
        if n not in nets:
            nets.append(n)
    return nets[:4]


def tidarr_scan():
    if time.time() - _tidarr_scan_last["at"] < 20 and _tidarr_scan_last["got"] is not None:
        return _tidarr_scan_last["got"]
    if not _tidarr_scan_lock.acquire(blocking=False):
        raise ApiError(429, "Already looking: give it a few seconds")
    try:
        nets = tidarr_scan_subnets()
        if not nets:
            raise ApiError(400, "This server isn't on a home network StormAmp can look through")
        found = tidarr.find_on_network([str(h) for n in nets for h in n.hosts()])
        saved = (tidarr_cfg().get("url") or "").rstrip("/").lower()
        for f in found:
            f["saved"] = f["url"].lower() == saved
        got = {"found": found, "looked": [str(n) for n in nets], "ports": list(tidarr.SCAN_PORTS)}
        _tidarr_scan_last.update(at=time.time(), got=got)
        return got
    finally:
        _tidarr_scan_lock.release()


# ---------------------------------------------------------------- self-hosted services, together
# Settings › Self-Hosted Services (the owner): Tidarr, Audiobookshelf, the read-along transcriber
# and the Libation helper, each one's address (and key) in one place, each as its own set-up
# checks it (tidarr_setup, books_setup, transcriber_setup, libation_setup).
def books_status():
    url = books_url()
    out = {"url": url, "hasKey": False, "ok": False, "error": None, "version": None}
    if url:
        try:
            req = urllib.request.Request(url + "/status", headers={"Accept": "application/json", "User-Agent": "StormAmp"})
            with urllib.request.urlopen(req, timeout=6) as r:
                st = json.loads(r.read() or b"{}")
            out.update(ok=True, version=st.get("serverVersion"))
        except (urllib.error.URLError, OSError, ValueError) as e:
            out["error"] = f"Couldn't reach it ({getattr(e, 'reason', e)})"
    return out


SERVICES_SET = {
    "tidarr": (tidarr_status, tidarr_setup, lambda: auth.save_setting("tidarr", None)),
    "audiobookshelf": (books_status, books_setup, lambda: (auth.save_setting("audiobookshelf", None), books.forget_all())),
    "transcriber": (transcriber_status, transcriber_setup, lambda: auth.save_setting("transcriber", None)),
    "libation": (libation_status, libation_setup, lambda: auth.save_setting("libation", None)),
}


def services_status():
    """Each service's {url, hasKey, ok, error, ...}, all checked at once (each up to a few seconds)."""
    out = {}

    def one(name):
        try:
            out[name] = SERVICES_SET[name][0]()
        except Exception as e:                      # (one that fails to answer oddly doesn't stop the rest)
            out[name] = {"url": "", "hasKey": False, "ok": False, "error": str(e)}
    ts = [threading.Thread(target=one, args=(n,), daemon=True) for n in SERVICES_SET]
    for t in ts:
        t.start()
    for t in ts:
        t.join(15)
    got = {n: out.get(n) or {"url": "", "hasKey": False, "ok": False, "error": "No answer in time"} for n in SERVICES_SET}
    for v in got.values():                          # (L12: plain http:// to outside the home network, said)
        v["warning"] = plain_http_warning(v.get("url")) if v.get("hasKey") else None
    return got


def services_change(body):
    name = body.get("service")
    if name not in SERVICES_SET:
        raise ApiError(400, "Expected service: " + ", ".join(SERVICES_SET))
    _, setup, forget = SERVICES_SET[name]
    if body.get("forget") is True:
        forget()
    else:
        setup({"url": body.get("url"), "key": body.get("key") or ""})
    got = SERVICES_SET[name][0]()
    got["warning"] = plain_http_warning(got.get("url")) if got.get("hasKey") else None     # (as the list says it, L12)
    return got


class TidarrGot:
    """What's been downloaded with Tidarr (2026-11-16): each Tidal song, by its own id, with the
    download it came in (the song itself, or an album it's on), kept DAYS in tidarr-got.json. A song
    is the same song whether asked for alone or on its album (a single is an album to Tidal), and
    Tidal gives each a different id, so Tidarr's own queue (by id) didn't see the second as the same:
    Guest had "Would You Come Home" as the single, then as the song, a minute apart."""
    DAYS = 60
    ASKS = 3            # times a download that keeps failing is asked of Tidarr without a person saying "again"

    def __init__(self, path):
        self.path, self._lock = path, threading.Lock()
        self._wlock = threading.Lock()   # (one write at a time)
        try:
            with open(path, encoding="utf-8") as f:
                d = json.load(f)
        except (OSError, ValueError):
            d = {}
        self._d = {str(k): v for k, v in (d.items() if isinstance(d, dict) else []) if isinstance(v, dict)}

    def _fresh(self, key):
        r = self._d.get(key)
        return r if r and time.time() - (r.get("at") or 0) < self.DAYS * 86400 else None

    def had(self, kind, tid, songs, q):
        """The earlier download that already brought this (track, or album: all its songs), or None.
        Not if that one failed in Tidarr (it's tried again) - failed as its queue says now, or as it was seen to
        before the list was cleared (saw()). But only ASKS times in all: after that a failed one is "had" too, left
        out with "failed" said, until a person asks for it again on purpose (force)."""
        def ok(key):
            r = self._fresh(key)
            if not r:
                # (never kept as asked for, yet asked for ASKS times: every ask went wrong before Tidarr took it.
                # That is enough of those, too)
                c = self._fresh("asks:" + key)
                return {"kind": kind, "at": c.get("at"), "failed": True} if c and (c.get("n") or 0) >= self.ASKS else None
            failed = r.get("failed") or (q.get(str(r.get("from"))) or {}).get("state") == "error"
            return None if failed and self._asks(key) < self.ASKS else r
        with self._lock:
            if kind == "track":
                return ok(tid)
            r = ok("album:" + tid)
            if r:
                return r
            rs = [ok(str(t)) for t in songs or []]
            return rs[0] if songs and all(rs) else None

    def _asks(self, key):
        c = self._fresh("asks:" + key)
        return (c.get("n") or 0) if c else (1 if self._fresh(key) else 0)

    def asks(self, tid):
        """How many times this song's download has been asked of Tidarr (see count)."""
        with self._lock:
            return self._asks(str(tid))

    def count(self, kind, tid, songs):
        """Note that this is about to be asked of Tidarr: one more ask, whoever asks and however (a download, a
        song added to a playlist, the minute check trying a failed one again). BEFORE it's sent, so an ask Tidarr
        refuses, or takes but never answers, counts as well: counted only once Tidarr had answered, one whose
        answer timed out each time was sent 35 times and counted once, and one refused outright was sent every
        half hour for good (second review, 30 Nov). Kept in the file beside the downloads ("asks:<id>": {"n",
        "at"}), so it counts across restarts; a download kept from before this has been asked for once."""
        now = int(time.time())
        with self._lock:
            for key in ([tid] if kind == "track" else ["album:" + tid] + [str(s) for s in songs or []]):
                self._d["asks:" + key] = {"n": self._asks(key) + 1, "at": now}
        self._write(None)

    def saw(self, q):
        """Keep how Tidarr says each download kept here went (q: its queue, whenever StormAmp has just read it):
        "failed" for one in error, "done" for one finished. A download is kept from the moment it's asked for,
        and Tidarr's list is cleared now and then, so without this one that failed counted as downloaded for
        DAYS once it was off the list: left out as a repeat, and a song waiting for a playlist never came
        (audit 2026-11-30, 7). One never seen either way (the list cleared first) stays as it was: had."""
        changed = False
        with self._lock:
            for r in self._d.values():
                st = (q.get(str(r.get("from"))) or {}).get("state")
                if st == "error" and not r.get("failed"):
                    r["failed"] = True
                    r.pop("done", None)
                elif st == "finished" and (r.get("failed") or not r.get("done")):
                    r["done"] = True
                    r.pop("failed", None)
                elif st and st not in ("error", "finished") and r.get("failed"):
                    r.pop("failed")         # (going again in Tidarr)
                else:
                    continue
                changed = True
        if changed:
            self._write(None)

    def of(self, tid):
        """What's kept of a song's download ({"at", "failed" or "done", ..., "asks": see count}), or None."""
        with self._lock:
            r = self._fresh(str(tid))
            return {**r, "asks": self._asks(str(tid))} if r else None

    def got(self, kind, tid, songs, by):
        now = int(time.time())

        def rec(key, as_kind):
            return {"from": tid, "kind": as_kind, "at": now, "by": by}
        with self._lock:
            if kind == "track":
                self._d[tid] = rec(tid, "track")
            else:
                self._d["album:" + tid] = rec("album:" + tid, "album")
                for t in songs or []:
                    self._d[str(t)] = rec(str(t), "album")
            old = [k for k in self._d if now - (self._d[k].get("at") or 0) > self.DAYS * 86400]
            for k in old:
                del self._d[k]
            data = json.dumps(self._d)
        self._write(data)

    def add_songs(self, tid, songs, by):
        """An album kept with no songs (got(..., None): looked up after it was sent, _tidarr_songs_later): its songs
        kept as brought by it, from when it was asked for. A song kept already (its own download) is left as it is."""
        with self._lock:
            r = self._d.get("album:" + str(tid))
            if not r:
                return
            for t in songs:
                self._d.setdefault(str(t), {"from": str(tid), "kind": "album", "at": r.get("at"), "by": by})
        self._write(None)

    def _write(self, data):
        # (written as it is now, one write at a time: two at once could put the older one in place last, audit
        # 2026-11-20; `data` is no longer used)
        with self._wlock:
            with self._lock:
                text = json.dumps(self._d)
            try:
                jsonstore.save(self.path, None, text=text)
            except OSError as e:
                print(f"Tidarr: couldn't keep what's been downloaded: {e}", flush=True)

    def name(self, kind, tid, title, artist):
        """Keep what Tidarr calls a download (2026-11-17), so Recently Downloaded (recent.py)
        still reads properly long after Tidarr's own queue is cleared. Only ever adds a name to
        an entry already kept; a download is never held up by this."""
        key = ("album:" + str(tid)) if kind == "album" else str(tid)
        title, artist = str(title or "")[:300], str(artist or "")[:300]
        if not title and not artist:
            return
        with self._lock:
            rec = self._d.get(key)
            if not rec or (rec.get("title") == title and rec.get("artist") == artist):
                return
            rec["title"], rec["artist"] = title, artist
            data = json.dumps(self._d)
        self._write(data)

    def all(self):
        """A copy of everything kept, for Recently Downloaded (recent.py)."""
        with self._lock:
            return {k: dict(v) for k, v in self._d.items()}


tidarr_got = TidarrGot(os.path.join(DATA, "tidarr-got.json"))
# Two requests at once for the same song both read Tidarr's queue before either had asked, and both queued it
# (audit 2026-11-30, 7). So what a request is about to ask for is put down here first, under the lock, and a second
# request finds it there. Only that is done under the lock - deciding, and putting it down: Tidarr and Tidal are
# asked outside it (the first try held it across both queue reads, 20 s each at worst, the album lookups and every
# download, so each request and the minute check waited for the one before: its review, 30 Nov).
# Once it has been asked for it's kept in tidarr_got, which the next request reads under the same lock, and it's
# taken off here. (A second "again" on purpose, sent in the same moment, can still ask twice: that is what was said.)
_tidarr_asking = threading.Lock()
_tidarr_asked = set()       # ids being asked for this moment (a song's or video's; "album:<id>", and its songs')
ALBUM_LOOKUPS = 20          # an album's songs asked of Tidal for at most this many albums a request


def _album_songs(aid):
    """A Tidal album's songs' ids, or None if Tidal can't say (not signed in, not answering)."""
    try:
        a = SERVICES["tidal"].connect().album(aid) if SERVICES["tidal"].signed_in() else None
    except Exception as e:                       # (only for telling a repeat: never stops the download)
        print(f"Tidarr: album {aid}'s songs not known ({e})", flush=True)
        return None
    return [str(t["ratingKey"]) for t in (a or {}).get("items") or []] if a else None


def _atmos_refused(want, uid):
    """The ids among want ({id: "track"|"album"|"video"}) that are Dolby Atmos-only editions, which uid may not
    download (no tidal.atmos; the owner always may). Each song or album is looked up on Tidal. One with stereo as
    well is let through: tiddl asks Tidal for its usual stream and only skips what isn't wanted, it never asks for
    Atmos (atmos_filter "allow" just doesn't skip an Atmos answer; tiddl downloader.py, read 4 Dec 2026), and
    Tidal's usual answer for those is stereo. Tidal not answering refuses them all (nothing let through on a guess)."""
    if not uid or may(uid, "tidal.atmos"):
        return set()
    gets = tidarr_atmos()
    if gets == "none":
        return set()        # (Tidarr gets no Atmos at all: an Atmos-only edition just fails there, as for anyone)
    tracks = [i for i, k in want.items() if k == "track"]
    albums = [i for i, k in want.items() if k == "album"]
    try:
        found = (_tidal_ask("song", "tracks", tracks) if tracks else []) + (_tidal_ask("album", "albums", albums) if albums else [])
    except ApiError as e:
        # (still nothing let through on a guess, but said as it is: "That's a Dolby Atmos edition" was said of a plain
        # song whenever Tidal was down or busy, audit 4 Dec)
        print(f"Tidarr: couldn't tell which of {len(tracks) + len(albums)} are Dolby Atmos ({e})", flush=True)
        raise ApiError(502, "Tidal isn't answering, so StormAmp can't tell whether that's a Dolby Atmos edition. Try again in a bit")
    return {str(x.get("ratingKey") or x.get("id")) for x in found if x.get("atmos")}


TIDARR_SONGS_PACE = 0.5     # (s between those look-ups: Download Releases can leave ~180, review 2026-12-11)


def _tidarr_songs_later(albums, by):
    """Albums sent to Tidarr with their songs not known: looked up one at a time and kept song by song (tidarr_got).
    Paced (TIDARR_SONGS_PACE), so a long list isn't put to Tidal all at once."""
    for n, aid in enumerate(albums):
        if n:
            time.sleep(TIDARR_SONGS_PACE)
        songs = _album_songs(aid)
        if songs:
            tidarr_got.add_songs(aid, songs, by)


RELOOK_AFTER = 3600         # (a download from before this long ago that the library hasn't got is fetched again: relook)


def _gone_from_library(cands):
    """These Tidal ids ({id: "track"|"album"}) sorted three ways: (gone, there, maybe). there: the library has it,
    matched as the Tidal pages mark them (_tidal_marked). gone: it surely hasn't. maybe: not matched, but the library
    has something of that name by that artist - "not matched" isn't "not there" (Plex naming it another way, credits
    that disagree), and fetching those again unasked at every press doubled songs: audit 4 Dec. Those are asked about.
    One Tidal didn't answer for is in none of them; Tidal not answering at all: all empty (each asked about, as before)."""
    tracks = [i for i, k in cands.items() if k == "track"]
    albums = [i for i, k in cands.items() if k == "album"]
    try:
        tr, al = _tidal_marked(_tidal_ask("song", "tracks", tracks) if tracks else [],
                               _tidal_ask("album", "albums", albums) if albums else [])
        songs, albs = set(), {}
        for x in library().tracks:
            for w in {x.get("artist") or "", x.get("albumArtist") or ""}:
                songs.add((core(x.get("title")), primary_artist(w)))
                albs.setdefault(primary_artist(w), set()).add(album_core(x.get("album")))
    except Exception as e:      # (only for telling: never stops the download)
        print(f"Tidarr: couldn't tell if the library has {len(cands)} downloaded before ({e})", flush=True)
        return set(), set(), set()
    gone, there, maybe = set(), set(), set()
    for x in tr:
        loose = (core(x.get("title")), primary_artist(x.get("artist"))) in songs
        (there if x.get("inLibrary") else maybe if loose else gone).add(str(x.get("id") or x.get("ratingKey")))
    for a in al:
        want = album_core(a.get("title"))
        loose = bool(want) and any(c and (c.startswith(want) or want.startswith(c)) for c in albs.get(primary_artist(a.get("artist")), ()))
        (there if a.get("inLibrary") else maybe if loose else gone).add(str(a.get("id") or a.get("ratingKey")))
    return gone, there, maybe


def tidarr_download(items, force=False, by=None, relook=False):
    """Queue these ({"kind": "track"|"album"|"video", "id"}) in Tidarr: {"queued", "already",
    "states", "repeats"}. One already waiting or downloading is left be; one that failed is tried
    again. One downloaded before (tidarr_got: the same song, alone or on an album, or all of an
    album's songs) is left out and listed in "repeats" ({id, kind, at, as}), unless force. relook (a person pressing
    Download): one of those the library hasn't got any more (deleted since; matched as the Tidal pages mark them) is
    downloaded again without asking, listed in "again", unless it was downloaded under RELOOK_AFTER ago (Plex may
    not have read it in yet: asked, as before). Those left out still are "inLibrary" in their repeat.
    A video has its "title", "artist" (the library's name), "album" and "year" too: the mover
    (mvmove.py) looks out for it, to move it to the music videos folder."""
    want, meta = {}, {}
    if not isinstance(items, list) or not all(isinstance(x, dict) for x in items):
        raise ApiError(400, "Not a Tidal song, album or video")
    for x in items or []:
        kind, tid = str(x.get("kind", "")), str(x.get("id", ""))
        if kind not in ("track", "album", "video") or not re.fullmatch(r"[0-9]{1,15}", tid):
            raise ApiError(400, "Not a Tidal song, album or video")
        want[tid] = kind
        if kind == "video":
            if not str(x.get("title") or "").strip() or not str(x.get("artist") or "").strip():
                raise ApiError(400, "A video needs its title and artist")
            meta[tid] = {k: str(x.get(k) or "")[:300] or None for k in ("title", "artist", "album", "year")}
    if not want:
        raise ApiError(400, "Nothing to download")
    atmos = _atmos_refused(want, by)
    if atmos:
        for tid in atmos:
            want.pop(tid, None)
        print(f"Tidarr: {user_info(by)['name']} may not download Dolby Atmos: {len(atmos)} left out", flush=True)
        if not want:
            raise ApiError(403, "That's a Dolby Atmos edition, and the owner hasn't let you download Dolby Atmos: look for its stereo edition")
    t = tidarr_client()
    # (expected first: Tidarr may get it even if its answer here goes wrong)
    for tid, m in meta.items():
        mover().expect(tid, m)
    mine = []                   # (what this request has put down as being asked for)
    fresh, songs = [], {}       # (what was sent, and the songs known for it: the look-ups after, in the finally)
    try:
        q = t.queue()
        tidarr_got.saw(q)
        queued = already = 0
        repeats, looked, todo, via = [], 0, [], {}

        gone, cands_seen, maybe, sent = set(), set(), set(), set()
        if relook and not force:
            # (4 Dec: deleted from the library to be fetched again, these were only said as downloaded before. Looked up
            # here, before _tidarr_asking: nothing is asked of Tidal in there)
            cands = {}
            for tid, kind in want.items():
                st = (q.get(tid) or {}).get("state")
                if kind == "video" or (st and st not in ("finished", "error")):
                    continue
                was = tidarr_got.had(kind, tid, None, q)
                if (st == "finished" or was) and time.time() - ((was or {}).get("at") or 0) > RELOOK_AFTER:
                    cands[tid] = kind
            # (cands_seen: looked up, and the library has them. maybe: it may, under another name: asked about)
            gone, cands_seen, maybe = _gone_from_library(cands) if cands else (set(), set(), set())
            for tid in sorted(gone):
                print(f"Tidarr: {want[tid]} {tid} was downloaded before but isn't in the library now: downloaded again", flush=True)

        def clears(st, tid=None):
            # (asked again on purpose, for one Tidarr still lists as finished: that entry cleared and
            # downloaded again; without "again" it's left be, as before, audit 2026-11-17. Or not in the library now: gone)
            return st == "error" or (st == "finished" and (force or tid in gone))
        for tid, kind in want.items():
            st = (q.get(tid) or {}).get("state")
            if kind == "album" and (not st or clears(st, tid)) and looked < ALBUM_LOOKUPS:
                looked += 1
                songs[tid] = _album_songs(tid)
        with _tidarr_asking:            # (decided and put down: nothing is asked of anyone in here)
            for tid, kind in want.items():
                st = (q.get(tid) or {}).get("state")
                if st == "finished" and not force and tid not in gone:
                    # (Tidarr keeps its finished downloads listed until its list is cleared: one of them is a download
                    # from before, said so and Download Again offered, not "already in Tidarr's queue", which it isn't.
                    # Found 4 Dec: songs deleted from the library to be fetched again in stereo couldn't be)
                    was = tidarr_got.had(kind, tid, songs.get(tid), q) if kind != "video" else None
                    repeats.append({"id": tid, "kind": kind, "at": (was or {}).get("at"), "as": (was or {}).get("kind") or kind,
                                    **({"inLibrary": True} if relook and tid in cands_seen else {}),
                                    **({"maybe": True} if tid in maybe else {})})
                    continue
                if st and not clears(st, tid):
                    already += 1
                    continue
                if kind != "video" and not force and tid not in gone:
                    was = tidarr_got.had(kind, tid, songs.get(tid), q)
                    # (brought by a download Tidarr still lists, and not failed: the song pressed Download on came
                    # as its single, an album to Tidal, then added to a playlist. That download is joined, said as
                    # "already" with its state, not as one from before that might never come in: 4 Dec)
                    src = str((was or {}).get("from") or "")
                    if was and src and src != tid and (q.get(src) or {}).get("state") not in (None, "error"):
                        via[tid] = src
                        already += 1
                        continue
                    if was:
                        repeats.append({"id": tid, "kind": kind, "at": was.get("at"), "as": was.get("kind"),
                                        **({"failed": True} if was.get("failed") or st == "error" else {}),
                                        **({"inLibrary": True} if relook and tid in cands_seen else {}),
                                        **({"maybe": True} if tid in maybe else {})})
                        continue
                keys = ["album:" + tid] + [str(s) for s in songs.get(tid) or []] if kind == "album" else [tid]
                if any(k in _tidarr_asked for k in keys):
                    already += 1        # (another request is asking for it this very moment)
                    continue
                _tidarr_asked.update(keys)
                mine += keys
                todo.append((tid, kind, keys, bool(st)))
        for tid, kind, keys, listed in todo:
            if kind != "video":
                tidarr_got.count(kind, tid, songs.get(tid))     # (counted before it's sent: see count)
            if listed:
                t.req("DELETE", "/api/remove", {"id": tid})
            if by:
                # (who asked, for their phone's notifications and Activity: notify_jobs only tells a person of their
                # own. Kept here, so every way in has it: Download Releases on an artist's page had none, 8 Dec 2026.
                # Only for what this request really sends: one already waiting in Tidarr, or a repeat, stays the
                # first asker's - set for every id asked, it took their notification, audit 2026-12-11)
                _tidarr_by[tid] = by
                while len(_tidarr_by) > 5000:
                    _tidarr_by.pop(next(iter(_tidarr_by)))
            t.download(kind, tid)
            queued += 1
            sent.add(tid)
            if kind != "video":
                tidarr_got.got(kind, tid, songs.get(tid), by)
                fresh.append((kind, tid))
            with _tidarr_asking:        # (asked for, and kept in tidarr_got: the next request finds it there)
                _tidarr_asked.difference_update(keys)
                mine = [k for k in mine if k not in keys]
        q = t.queue()
        # what Tidarr calls each one, kept with it for Recently Downloaded (recent.py): Tidarr's
        # own queue is cleared now and then, and the page shouldn't lose the name with it
        for kind, tid in fresh:
            e = q.get(tid) or {}
            tidarr_got.name(kind, tid, e.get("title"), e.get("artist"))
    except tidarr.TidarrError as e:
        raise ApiError(502, str(e))
    finally:
        with _tidarr_asking:            # (any it didn't get to ask for after all: free for the next request)
            _tidarr_asked.difference_update(mine)
        later = [tid for kind, tid in fresh if kind == "album" and not songs.get(tid)]
        if later:
            # (albums past the ALBUM_LOOKUPS looked up before sending - Download Releases sends up to 200 - or whose
            # songs Tidal didn't say then: their songs looked up now, one at a time, after the answer, and kept song by
            # song, so a later Download of one of them, or of another edition, is known as a repeat: audit 2026-12-11.
            # Whatever happened after they were sent - Tidarr's queue not read back, a later send failing - those
            # sent still are: review 2026-12-11)
            threading.Thread(target=_tidarr_songs_later, args=(later, by), daemon=True, name="tidarr-songs").start()
    return {"queued": queued, "already": already, "repeats": repeats, "atmos": sorted(atmos),   # (left out: Dolby Atmos)
            "again": sorted(gone & sent),                           # (downloaded before, not in the library now: fetched again)
            "states": {tid: (q.get(via.get(tid, tid)) or {}).get("state") for tid in want}}


def in_library(lib, t):
    """The library track that's surely this song from a service (its ratingKey), or None. (A sync's library: one of an
    unticked music library if the library itself hasn't it, sync_library.)"""
    rk = _in_library(lib, t)
    rest = getattr(lib, "rest", None) if rk is None else None
    return _in_library(rest, t) if rest is not None else rk


def _in_library(lib, t):
    m = lib.match({k: t[k] for k in ("title", "artist", "album", "duration")})
    if not m or m["status"] in ("exact", "high"):
        return m["ratingKey"] if m else None
    if m["status"] != "review":
        return None

    def same(c):
        # The matcher is wary of live albums: the same title, album and length is the song. Not when it's
        # somebody else's, though: those three alone took Wilson Phillips' "Hold On" on "Greatest Hits" for
        # Santana's (audit 2026-11-30, 5). "Somebody else" needs BOTH: the two credits clearly disagree
        # (artists_agree), AND the library has the service's artist as an artist in their own right
        # (knows_artist), which is what shows they're another act and not another name for this one. Without the
        # second, acts that changed their name stopped being found - Cat Stevens asked for as Yusuf, Kanye West as
        # Ye, Mos Def as Yasiin Bey - and Back to Plex takes out of a playlist what this stops finding (second
        # review, 30 Nov). Nor is it somebody else when the library itself puts the two names together (linked):
        # it has "Flowers" on Icehouse's albums and "Tubeway Army" on Gary Numan's, each an artist in their own
        # right there, and Icehouse asked for as Flowers was lost all the same, on the real library. STILL
        # ACCEPTED, as it always was: a different artist the library has no songs by at all, with the same
        # title, album name and length.
        who = t.get("artist")
        # (the title by matcher.same_title: norm() leaves only "live" of "メギツネ (Live)", so any two non-Latin
        # live songs on one album of one length were the same song: audit 2026-12-11, 3a)
        return (same_title(c["title"], t["title"]) and norm(c["album"]) == norm(t["album"])
                and (artists_agree(c, who) or not lib.knows_artist(who) or lib.linked(c, who)))
    # Every one of the matcher's choices that would do: its first if it's sure but for the library having the song
    # on several albums (0.95: any will do) or is the same song as above; any other that is the same song as above
    # (the same recording on two albums under two credits, "Tubeway Army featuring Gary Numan" on one and "Gary
    # Numan / Tubeway Army" on another, where the other album's copy scores a little higher and the one asked for
    # comes second: review, 30 Nov). Of those, the nearest in length, the matcher's order between equals: it took
    # the first, and gave another night's "Roundabout", 1.25 s out, for the one asked for (second review).
    found = None
    for n, c in enumerate(m.get("candidates") or [{"ratingKey": m.get("ratingKey")}]):
        c = lib.get(c["ratingKey"]) if c.get("ratingKey") else None
        out = abs((c["duration"] or 0) - t["duration"]) if c else None
        if c and out <= 3000 and ((n == 0 and m["score"] >= 0.95) or same(c)) and (found is None or out < found[0]):
            found = (out, c["ratingKey"])
    return found[1] if found else None


def _credits_agree(mine, t):
    """Is the library's track a recording of this one, as far as who's on it goes? The
    matcher looks past a featured artist (Plex often drops one), which makes a collaboration
    look like the original - so a song of yours that names someone this one names nowhere
    (not in its title, not among its artists) isn't it. Only that way round: a service
    naming someone Plex doesn't is the everyday case, and still counts as yours."""
    if not mine:
        return False
    extra = (tidal.credited(mine.get("title"), mine.get("artist"))
             - tidal.credited(t.get("title"), t.get("artist")))
    # (someone the service names in its title's brackets as "(with Bravo)" is named too: credited() leaves
    # "with" out, as "Dancing With Myself" names nobody, but in brackets it's a credit, audit 2026-11-30, 6)
    for who in _WITH.findall(t.get("title") or "") if extra else ():
        extra = extra - tidal.credited("", who)
    if extra:
        # (and a credit written with nothing round its "+" or "/", which is left whole as "AC/DC" is: "Queen+Paul
        # Rodgers" names Queen and Paul Rodgers all the same, if their names stand in it as whole words. This
        # only ever lets more through, review 30 Nov)
        said = " " + tidal.skey(t.get("artist") or "") + " "
        extra = {n for n in extra if f" {n} " not in said}
    return not extra


_WITH = re.compile(r"[\(\[]\s*with\s+([^\)\]]+)[\)\]]", re.I)


# An album's name for "you have it" (an edition after a colon or dash doesn't count): tidal.album_core
album_core = tidal.album_core


# the library's albums and artists by name, to mark Tidal's as "you have it" and to open
# your own copy (rebuilt whenever the library has been read again)
_lib_albums = {"at": None, "keys": {}}
_lib_artists = {"at": None, "keys": {}}


def _lib_album_keys():
    """{(album_core(album), primary_artist(albumArtist), tidal.credited(album, albumArtist)):
    {"key": the Plex album's ratingKey, "title"}}. Who the release names counts: "Hey There
    Delilah feat. LØLØ" (2026) isn't the "Hey There Delilah" of 2006, either way round."""
    if _lib_albums["at"] != _lib["loadedAt"]:
        tracks = library().tracks
        # (audit 2026-12-11: of two library albums with one key - the album and its same-named single - the one with
        # the most songs, as tidal.releases_missing counts: the single met first made the whole album read "1 of 10"
        # in Download Releases, and be fetched again. Ties: the first met, as before)
        size = collections.Counter(str(t.get("albumKey") or "") for t in tracks)
        keys = {}
        for t in tracks:
            who = t.get("albumArtist") or t.get("artist")
            row = {"key": str(t.get("albumKey") or ""), "title": t.get("album") or ""}
            # the album's own artist first, then the song's: Plex names only the lead as a
            # collaboration's album artist ("Bullet for My Valentine") where Tidal names
            # everyone ("Bullet For My Valentine, Will Ramos, Lorna Shore"), so a single you
            # already have would otherwise look like a release you haven't (2026-11-17)
            for w in (who, t.get("artist") or who):
                k = (album_core(t.get("album")), primary_artist(w), tidal.credited(t.get("album"), w))
                if k not in keys or size[row["key"]] > size[keys[k]["key"]]:
                    keys[k] = row
        _lib_albums.update(at=_lib["loadedAt"], keys=keys)
    return _lib_albums["keys"]


def _lib_artist_keys():
    """{videos.key(name): {"key": the Plex artist's ratingKey, "title"}} (as _artist_rk, all at once)."""
    if _lib_artists["at"] != _lib["loadedAt"]:
        _lib_artists.update(at=_lib["loadedAt"], keys={} if _lib["lib"] is None else {
            videos.key(a.get("title")): {"key": rk, "title": a.get("title") or ""}
            for rk, a in browser().artist_by_key.items() if videos.key(a.get("title"))})
    return _lib_artists["keys"]


def tidal_artist_mark(a):
    """A Tidal artist (a search result, or their page) marked with the library's own artist of
    that name: "inLibrary" their ratingKey (to open yours), "libTitle" how the library writes it."""
    mine = _lib_artist_keys().get(videos.key(a.get("name") or ""))
    return {**a, "inLibrary": mine["key"] if mine else None, **({"libTitle": mine["title"]} if mine else {})}


def _tidal_ask(what, fn, *args):
    """Ask the owner's Tidal (to browse it, to download with Tidarr)."""
    svc = SERVICES["tidal"]
    if not svc.signed_in():
        raise ApiError(400, "Sign in to Tidal first (Tidal Integration page) to search it here")
    try:
        return getattr(svc.connect(), fn)(*args)
    except tidal.TidalError as e:
        raise ApiError(502, f"Tidal {what}: {e}")


def _tidal_marked(tracks, albums):
    """Tidal's tracks and albums as the page shows them, each marked if the library has it
    already: songs matched as for Import, albums by title and artist (an edition in brackets
    doesn't count)."""
    lib = library()
    mine = _lib_album_keys()
    out = []
    for t in tracks:
        rk = in_library(lib, t)
        if rk and not _credits_agree(lib.get(rk), t):
            rk = None       # yours features someone this one doesn't: another recording of it
        out.append({"id": t["ratingKey"], "title": t["title"], "artist": t["artist"], "album": t["album"],
                    "albumId": t.get("albumId"), "artistId": t.get("artistId"), "duration": t["duration"],
                    "explicit": t["explicit"], "atmos": bool(t.get("atmos")), "hasAtmos": bool(t.get("hasAtmos")),
                    **({"disc": t["disc"], "number": t["number"]} if "number" in t else {}),
                    "inLibrary": rk, "lib": public_track(lib.get(rk), True) if rk else None})   # (to play it from the library)
    tracks = out
    # (inLibrary: the Plex album's ratingKey, so the page can open your own copy of it)
    out = []
    for a in albums:
        got = mine.get((album_core(a["title"]), primary_artist(a["artist"]), tidal.credited(a["title"], a["artist"])))
        out.append({**a, "inLibrary": got["key"] if got else None, **({"libTitle": got["title"]} if got else {})})
    return tracks, out


# ---------------------------------------------------------------- Tidal songs added to a Plex playlist
# (2026-11-28, tidalwait.py): downloaded with Tidarr, kept waiting beside the playlist, put in once Plex has them
def tidal_in_library(lib, t):
    """The library song that is surely this Tidal song (as Tidal's "you have it" mark), or None."""
    t = {k: t.get(k) or (0 if k == "duration" else "") for k in ("title", "artist", "album", "duration")}
    rk = in_library(lib, t)
    return str(rk) if rk and _credits_agree(lib.get(rk), t) else None


def brought_back(pid, uid):
    """The name of the service this person's Plex playlist is brought back from (downsync.py: the service is its
    master, so a song added in Plex comes off again at its next sync), or None."""
    for make in (tidal_for, ytm_for, spotify_for):
        try:
            svc = make(uid)
            down = getattr(svc, "down", None)
            if down is not None and str(pid) in down.plex_copies():
                return svc.name
        except Exception as e:  # (one service's files unreadable: the others still count)
            print(f"Couldn't tell if playlist {pid} is brought back from a service ({e})", flush=True)
    return None


def syncing_for(uid):
    """Is one of this person's syncs going now? (A song put in a playlist mid-sync would only make it stop.)"""
    for make in (tidal_for, ytm_for, spotify_for):
        try:
            svc = make(uid)
            if getattr(svc, "syncing", False) or getattr(svc, "all_running", False) or (
                    getattr(svc, "both", None) is not None and svc.both.busy()):
                return True
        except Exception:
            pass
    return False


import tidalwait  # noqa: E402
tidalwait.app = sys.modules[__name__]
tidal_waiting = tidalwait.TidalWait(os.path.join(DATA, "tidal-waiting.json"))


def tidal_wait_add(uid, px, pid, body):
    """Add a Tidal song to a Plex playlist (POST /api/playlists/<pid>/tidal {"id", "end": true | "after": ratingKey or
    "t:<waiting id>", "index"}): one the library has goes straight in; one it hasn't is downloaded with Tidarr and waits.
    {"added", "verified"} | {"already"} | {"waiting": item, "download": tidarr_download's answer}; each with "title"."""
    if not (may(uid, "tidal.search") or may(uid, "tidal.download")):
        raise ApiError(403, "The owner hasn't let you look up songs on Tidal")
    tid = str(body.get("id") or "")
    if not re.fullmatch(r"[0-9]{1,15}", tid):
        raise ApiError(400, "Not a Tidal song")
    info, owner = _wait_playlist(uid, px, pid)
    got = _tidal_ask("song", "tracks", [tid])
    t = next((x for x in got or [] if str(x.get("ratingKey")) == tid), None)
    if not t:
        raise ApiError(404, "Tidal doesn't have that song")
    t = {"id": tid, **{k: t.get(k) for k in ("title", "artist", "album", "duration")}}

    def fetch():
        if not may(uid, "tidal.download"):
            raise ApiError(403, "You don't have that song, and the owner hasn't let you download from Tidal")
        if not tidarr_cfg().get("key"):
            raise ApiError(400, "You don't have that song, and Tidarr isn't set up to download it")

    def start():
        # (never forced from here. One downloaded before that the library hasn't got is left out as a repeat, as
        # anywhere else: Tidarr may well have it, under a name the library's song isn't matched by, and a second
        # copy costs the owner disk and a doubled song. Only one Tidarr itself said failed is asked for again,
        # TidarrGot.ASKS times in all (had()). The first try at this forced any repeat older than six hours, each
        # time it was added: its review, 30 Nov. The waiting song says so instead: tidalwait.downloads)
        return tidarr_download([{"kind": "track", "id": tid}], by=uid)     # (who asked: kept there, if it's sent)
    return _wait_add(uid, px, str(pid), body, info, owner, t, fetch, start)


def ytm_wait_add(uid, px, pid, body):
    """Add a YouTube Music song (one of its search results: ytmfind.py) to a Plex playlist (POST
    /api/playlists/<pid>/ytm {"song": {...}, "end": true | "after", "index"}), as tidal_wait_add: one the library
    has goes straight in; one it hasn't is downloaded with yt-dlp (ytdl.py) and waits, its waiting id "y:<videoId>"
    (2026-11-28). Who may: those allowed YouTube Music downloads (which needs its search)."""
    if not may(uid, "ytm.download"):
        raise ApiError(403, "The owner hasn't let you download from YouTube Music")
    song = body.get("song")
    if not isinstance(song, dict) or not ytdl.VIDEO_ID.fullmatch(str(song.get("id") or "")):
        raise ApiError(400, "Not a YouTube Music song")
    info, owner = _wait_playlist(uid, px, pid)
    keep = ("id", "title", "artist", "artists", "album", "albumId", "image", "duration", "number", "year", "explicit")
    song = {k: song[k] for k in keep if k in song}
    for k in ("title", "artist", "album"):
        song[k] = str(song.get(k) or "")[:300]
    if not song["title"]:
        raise ApiError(400, "Not a YouTube Music song")
    song["duration"] = song["duration"] if isinstance(song.get("duration"), int) and song["duration"] >= 0 else 0
    try:
        full = _ytm_find.details(song)       # (tagged from its album, so matched as it will be in Plex)
    except Exception:
        full = song
    t = {"id": "y:" + song["id"], **{k: full.get(k) for k in ("title", "artist", "album", "duration")}}

    def start():
        try:
            return ytdl_job().request([full], look=True)
        except ytdl.DownloadError as e:
            raise ApiError(e.status, str(e)) from None
    return _wait_add(uid, px, str(pid), body, info, owner, t, lambda: None, start)


SYNC_DOWNLOAD_MOST = 200    # songs one press may send to download (yt-dlp's own limit for one request)


def sync_download(uid, svc, where, pid, ids):
    """Download the songs a sync into Plex leaves out because the library hasn't got them (2026-11-30, the reverse
    of Upload Missing): POST /api/<svc>/from/download (Back to Plex, pid the service playlist) or /both/download
    (Both Ways, pid the link) {"id", "songs": [service song ids]}. Tidal's with Tidarr, YouTube Music's own version
    with yt-dlp, each as allowed in Settings › People (tidal.download / ytm.download): nobody new may download.
    Only a song that's ✗ not in the library now, by the syncs' own strict matcher, is sent: one to review (?),
    left off, unavailable or in the library is skipped, so nothing Plex has is ever downloaded again. The sync is
    then told to wait for them, and it puts each in its place once the library has it."""
    if svc.key not in ("tidal", "ytm"):
        raise ApiError(400, f"Songs can't be downloaded from {svc.name}")
    if svc.key == "tidal" and not (may(uid, "tidal.download") and tidarr_cfg().get("key")):
        raise ApiError(403, "The owner hasn't let you download with Tidarr")
    if svc.key == "ytm" and not may(uid, "ytm.download"):
        raise ApiError(403, "The owner hasn't let you download from YouTube Music")
    if not isinstance(ids, list) or not ids or not all(isinstance(x, str) for x in ids):
        raise ApiError(400, "Which songs?")
    ids = list(dict.fromkeys(ids))
    if len(ids) > SYNC_DOWNLOAD_MOST:
        raise ApiError(400, f"{SYNC_DOWNLOAD_MOST} songs at most at once")
    off = (svc.down if where == "from" else svc.both).paused(pid)
    if off:                         # (into someone else's playlist: it doesn't sync, so nothing would go in)
        raise ApiError(403, off["why"])
    lib = library()
    if where == "from":
        miss = {s["id"]: s for s in svc.down.songs(pid)["songs"] if s["state"] == "none"}     # (as read just now)
    else:
        L = svc.both._get(pid)
        paired = svc.down._paired(lib)
        # (only on the service at the last sync, and still not in the library by the matcher now)
        miss = {s["sid"]: s for s in L.get("svcOnly") or [] if s.get("sid") and s.get("why") == "none"
                and svc.down.match({"ratingKey": s["sid"], **{k: s.get(k) for k in ("title", "artist", "album", "duration")}},
                                   lib, paired)["state"] == "none"}
    ok = re.compile(r"[0-9]{1,15}") if svc.key == "tidal" else ytdl.VIDEO_ID
    go = [i for i in ids if i in miss and ok.fullmatch(i)]
    skipped = len(ids) - len(go)
    if not go:
        return {"asked": 0, "skipped": skipped, "queued": 0, "already": 0, "repeats": [], "waits": False}
    deleted_allow(svc.key, [{**miss[i], "sid": i} for i in go])     # (asked for by hand: one deleted may come back)
    if svc.key == "tidal":
        r = tidarr_download([{"kind": "track", "id": i} for i in go], by=uid)    # (who asked: kept there, for what's sent)
    else:
        songs = []
        for i in go:
            s = miss[i]
            d = s.get("duration")
            songs.append({"id": i, "title": str(s.get("title") or ""), "artist": str(s.get("artist") or ""),
                          "album": str(s.get("album") or ""),
                          **({"duration": int(d)} if isinstance(d, (int, float)) and not isinstance(d, bool) and d > 0 else {})})
        try:
            r = ytdl_job().request(songs, look=True)
        except ytdl.DownloadError as e:
            raise ApiError(e.status, str(e)) from None
        r = {**r, "repeats": []}
        # (as ytdl files them: an album-less song under its own title)
        svc.down.note_fetched({s["id"]: {**s, "album": s["album"] or s["title"]} for s in songs})
    try:
        # (one Tidarr left out as downloaded before isn't coming: not counted as on its way)
        # (nor one left out as Dolby Atmos, which sat as "getting" for two days: audit 4 Dec. But one Tidarr lists as
        # finished IS coming, though it's said as a repeat since 4 Dec: Plex may just not have read it in yet)
        st = r.get("states") or {}
        # (review 5 Dec 2026: only one finished under RELOOK_AFTER ago. One finished days ago and still not in the
        # library isn't coming, and sat as "getting" for two days)
        new = lambda x: st.get(str(x.get("id"))) == "finished" and time.time() - (x.get("at") or 0) <= RELOOK_AFTER
        rep = {str(x.get("id")) for x in r.get("repeats") or [] if isinstance(x, dict) and not new(x)}
        rep |= {str(i) for i in r.get("atmos") or []}
        (svc.down if where == "from" else svc.both).wait_for_downloads(pid, [i for i in go if i not in rep])
        waits = True
    except ApiError:
        waits = False               # (a playlist not brought back yet: it goes in once it is, at its first sync)
    who = "" if uid == OWNER else f" for {user_info(uid)['name']}"
    print(f"{svc.name} -> Plex{who}: {len(go)} song(s) sent to {'Tidarr' if svc.key == 'tidal' else 'yt-dlp'}"
          f", {skipped} skipped", flush=True)
    return {"asked": len(go), "skipped": skipped, "queued": r.get("queued", 0), "already": r.get("already", 0),
            "repeats": r.get("repeats") or [], "states": r.get("states") or {}, "waits": waits}


# ---- Find Missing Songs (findmissing.py, 2026-12-18): a sync into Plex's ✗ songs looked up and downloaded, per playlist
def find_sources(uid, svc):
    """{"tidal": bool, "ytm": bool}: where this person may find and download a sync's missing songs, as the owner
    allows in Settings › People (tidal.download / ytm.download) and as set up. Nothing is widened here."""
    tidal_ok = (may(uid, "tidal.download") and bool(tidarr_cfg().get("key"))
                and (svc.key == "tidal" or SERVICES["tidal"].signed_in()))    # (the lookups use the owner's Tidal)
    ytm_ok = may(uid, "ytm.download") and bool(_ytdl_tools.ytdlp())
    return {"tidal": bool(tidal_ok), "ytm": bool(ytm_ok)}


def find_id_ok(src, sid):
    """A service's own song id, downloadable as it is (a Tidal song with Tidarr, a YouTube Music one with yt-dlp)?"""
    return bool(re.fullmatch(r"[0-9]{1,15}", sid or "")) if src == "tidal" else bool(ytdl.VIDEO_ID.fullmatch(sid or ""))


def _find_song(s):
    d = s.get("duration")
    return {"title": str(s.get("title") or "")[:300], "artist": str(s.get("artist") or "")[:300],
            "album": str(s.get("album") or "")[:300],
            "duration": int(d) if isinstance(d, (int, float)) and not isinstance(d, bool) and 0 < d < 24 * 3600 * 1000 else 0}


def find_missing_on(src, s):
    """A song from a service looked up on Tidal or YouTube Music, as strictly as the copies to Tidal match songs
    (tidal.choose: artist, title and length): {"status": "auto" (surely this one) | "review" | "none", "id", "tags"}.
    Only "auto" is ever downloaded. A Dolby Atmos-only Tidal edition is "review" (Tidarr can't get those)."""
    t = _find_song(s)
    if not t["title"]:
        return {"status": "none"}
    if src == "tidal":
        r = tidal_match(t)
        if r.get("status") != "auto" or not r.get("id"):
            return {"status": "review" if r.get("status") == "review" else "none"}
        c = next((c for c in r.get("cands") or [] if str(c.get("id")) == str(r["id"])), None)
        if not c or c.get("atmos"):
            return {"status": "review"}
        return {"status": "auto", "id": str(c["id"]), "tags": _find_song(c)}
    cands, seen = [], set()
    for q in dict.fromkeys([tidal.query_for(t), core(t["title"])]):
        if not q:
            continue
        try:
            found = _ytm_find.search(q).get("songs") or []
        except ytmfind.FindError as e:
            raise ApiError(e.status, str(e)) from None
        for x in found:
            if x.get("id") and x["id"] not in seen and ytdl.VIDEO_ID.fullmatch(x["id"]) and x.get("duration"):
                seen.add(x["id"])
                cands.append({"ratingKey": x["id"], "title": x.get("title") or "", "artist": x.get("artist") or "",
                              "albumArtist": x.get("artist") or "", "album": x.get("album") or "",
                              "duration": int(x["duration"]), "explicit": bool(x.get("explicit")), "file": ""})
        r = tidal.choose(t, cands)
        if r["status"] == "auto" and r.get("id"):
            c = next(c for c in cands if c["ratingKey"] == r["id"])
            return {"status": "auto", "id": r["id"], "tags": _find_song(c)}
    r = tidal.choose(t, cands)
    return {"status": "review" if r["status"] == "review" else "none"}


def find_download(src, items, uid):
    """Send a sync's found songs to download: Tidal ids to Tidarr, YouTube Music songs ({id, title, artist, album,
    duration}) to yt-dlp, for this person. {"queued", "already", "skip": [ids not coming - downloaded before, or
    refused as Dolby Atmos]}."""
    if src == "tidal":
        r = tidarr_download([{"kind": "track", "id": i} for i in items], by=uid)
        st = r.get("states") or {}
        # (as sync_download: one downloaded before isn't coming unless it finished under RELOOK_AFTER ago)
        new = lambda x: st.get(str(x.get("id"))) == "finished" and time.time() - (x.get("at") or 0) <= RELOOK_AFTER
        skip = {str(x.get("id")) for x in r.get("repeats") or [] if isinstance(x, dict) and not new(x)}
        skip |= {str(i) for i in r.get("atmos") or []}
        return {"queued": r.get("queued", 0), "already": r.get("already", 0), "skip": sorted(skip)}
    try:
        r = ytdl_job().request(items, look=True, by=uid)
    except ytdl.DownloadError as e:
        raise ApiError(e.status, str(e)) from None
    return {"queued": r.get("queued", 0), "already": r.get("already", 0), "skip": []}


def _wait_playlist(uid, px, pid):
    """The playlist a song is added to, and whose it is: refused if smart, or brought back from a service."""
    info = px.playlist(str(pid))
    if info["smart"]:
        raise ApiError(400, "Smart playlists are built from rules and can't be edited here")
    owner = shares.owner(str(pid)) if shares.mode(str(pid), uid) else uid
    back = brought_back(str(pid), owner)
    if back:
        raise ApiError(400, f"“{info['title']}” is brought back from {back}, so {back} decides what's in it: add the "
                            f"song to it on {back}, and it comes into Plex once it's downloaded")
    return info, owner


WAIT_ANCHOR = re.compile(r"[0-9]{1,15}|t:[0-9]{1,15}|t:y:[A-Za-z0-9_-]{11}")


def _wait_add(uid, px, pid, body, info, owner, t, fetch, start):
    """The library has it: in now. Else (fetch(): may they, can it be) it waits, and start() downloads it."""
    after = body.get("after")
    after = str(after) if after not in (None, "") else None
    if after is not None and not WAIT_ANCHOR.fullmatch(after):
        raise ApiError(400, "Where in the playlist?")
    live = px.playlist_items(pid)
    rks = [str(x["ratingKey"]) for x in live]
    index = body.get("index")
    index = index if isinstance(index, int) and not isinstance(index, bool) and 0 <= index <= len(rks) else len(rks)
    if body.get("end") is True or "after" not in body:    # (to the end: after the last song, or the last one waiting)
        last = tidal_waiting.for_playlist(pid)
        after, index = (f"t:{last[-1]['tid']}" if last else (rks[-1] if rks else None)), len(rks)
    rk = tidal_in_library(library(), t)
    if rk:                                  # (the library has it: as Add to Playlist, now)
        if rk in rks:
            return {"added": False, "already": True, "title": info["title"]}
        at = tidal_waiting.place(rks, tidal_waiting.anchor({"pid": pid, "after": after, "index": index}, set(rks)))
        desired = [{"itemId": x["itemId"], "ratingKey": x["ratingKey"]} for x in live]
        desired.insert(at, {"ratingKey": rk})
        r = apply_changes({"playlistId": pid, "title": info["title"], "desired": desired,
                           "expected": [x["itemId"] for x in live]}, px, snapshot_dir(owner))
        PL_SONGS.pop(pid, None)
        return {"added": True, "verified": r["verified"], "title": info["title"]}
    fetch()
    item = tidal_waiting.add(uid, pid, t, after, index)
    try:
        dl = start()
    except ApiError:
        tidal_waiting.remove(item["id"], pid)     # (not asked for: not left waiting for nothing)
        raise
    return {"waiting": waiting_public([item])[0], "download": dl, "title": info["title"]}


def waiting_public(items):
    out = [{k: x.get(k) for k in ("id", "tid", "title", "artist", "album", "duration", "after", "index", "at", "late", "error")}
           for x in items]
    for src, x in zip(items, out):  # (a YouTube Music one: its yt-dlp download's trouble, if it had any)
        if str(x["tid"] or "").startswith("y:") and not x["error"] and _ytdl is not None:
            s = _ytdl.state_of(x["tid"][2:]) or {}
            if s.get("state") == "failed":
                x["error"] = "Couldn't download it: " + str(s.get("error") or "yt-dlp failed")[:240]
        elif not x["error"] and src.get("dlError"):     # (a Tidal one Tidarr couldn't download: tidalwait.downloads)
            x["error"] = str(src["dlError"])[:300]
    return out


# ---------------------------------------------------------------- Recently Downloaded (the owner's)
# recent.py: what StormAmp has had Tidarr download lately, newest first, each with a way straight
# into Edit Info to fix its details. Only the library index and what TidarrGot kept are read; Tidarr
# is asked for its queue as well (a name not kept, and how one Plex hasn't got yet is going), and
# that's allowed to fail - the list still shows without it.
def _recent_album(title, artist):
    """What the library made of an album download: its Plex album, matched as Tidal's own marks
    match them (_lib_album_keys), or None if Plex hasn't got it."""
    if not core(title):             # (nothing to search by: a nameless download matches nothing)
        return None
    got = _lib_album_keys().get((album_core(title), primary_artist(artist), tidal.credited(title, artist)))
    if not got or not got.get("key"):
        return None
    br, key = browser(), got["key"]
    a = br.albums.get(key) or {}
    ts = br.tracks_by_album.get(key) or []
    return {"key": key, "editKind": "album", "title": a.get("title") or got.get("title") or title,
            "artist": a.get("artist") or artist, "artistKey": a.get("artistKey") or None,
            "art": bool(a.get("thumb")), "thumb": a.get("thumb"), "year": a.get("year"), "tracks": len(ts),
            "albumKey": key,
            "albumArtist": next((t.get("albumArtist") for t in ts if t.get("albumArtist")), "")}


def _recent_track(title, artist):
    """What the library made of a song download: its Plex track (the newest added where several
    share the name, a download being the latest in), or None. The index only, no call to Plex."""
    if not core(clean(title or "")):    # (nothing to search by: a nameless download matches nothing)
        return None
    lib = library()
    rows = lib.by_core.get(core(clean(title))) or []
    who, first = norm(artist or ""), primary_artist(artist or "")
    best = None
    for i in rows:
        t = lib.tracks[i]
        if who and who not in (t.get("_artist"), t.get("_aartist")) and first != t.get("_partist"):
            continue
        if best is None or (t.get("addedAt") or 0) > (best.get("addedAt") or 0):
            best = t
    if best is None:
        return None
    alb = browser().albums.get(best.get("albumKey")) or {}
    return {"key": best["ratingKey"], "editKind": "track", "title": best.get("title") or "",
            "artist": best.get("artist") or "", "artistKey": best.get("artistKey") or None,
            "art": bool(alb.get("thumb")), "thumb": alb.get("thumb"),
            "year": best.get("year") or alb.get("year"), "album": best.get("album") or "",
            "albumKey": str(best.get("albumKey") or "") or None,
            "albumArtist": best.get("albumArtist") or "", "tracks": None}


_recent_noname = set()          # (downloads Tidal doesn't know either: not asked about again)


def _recent_names(rows):
    """What Tidal calls downloads kept with no name of their own, by their Tidal id:
    {(kind, id): {"title", "artist"}}. Downloads from before names were kept with them
    (2026-11-17) have only an id, and Tidarr's queue forgets them, so without this an older
    row reads as "Tidal album 65089317" and is matched to nothing in the library. Asked once:
    what comes back is kept with the download (TidarrGot.name)."""
    rows = [r for r in rows if (r["kind"], r["id"]) not in _recent_noname][:60]
    if not rows or not SERVICES["tidal"].signed_in():
        return {}
    out = {}
    for kind, fn in (("album", "albums"), ("track", "tracks")):
        ids = [r["id"] for r in rows if r["kind"] == kind]
        if not ids:
            continue
        try:
            got = getattr(SERVICES["tidal"].connect(), fn)(ids)
        except tidal.TidalError:
            continue            # (Tidal out of reach: the rows stay as they are, and we ask again)
        for x in got:
            tid = str(x.get("id") or x.get("ratingKey") or "")
            title, artist = str(x.get("title") or ""), str(x.get("artist") or "")
            if tid and (title or artist):
                out[(kind, tid)] = {"title": title, "artist": artist}
                tidarr_got.name(kind, tid, title, artist)
        _recent_noname.update((kind, i) for i in ids if (kind, i) not in out)
    return out


def recent_downloads(days=None):
    """Recently Downloaded for the page (/api/recent): recent.py's list of the downloads, each
    matched to what the library made of it and marked with anything its details are missing."""
    keep = TidarrGot.DAYS
    try:
        days = recentmod.DEFAULT_DAYS if days in (None, "") else max(1, min(int(days), keep))
    except (TypeError, ValueError):
        raise ApiError(400, "days must be a number of days")
    rows = recentmod.groups(tidarr_got.all(), days=days, keep_days=keep)
    q = {}
    if rows and tidarr_cfg().get("key"):
        try:
            q = tidarr_client().queue(timeout=8)
        except (tidarr.TidarrError, ApiError):
            q = {}                  # (Tidarr off or not set up: the list still shows)

    names = _recent_names([r for r in rows
                           if not r["title"] and not (q.get(r["id"]) or {}).get("title")])

    def find(r):
        return _recent_album(r["title"], r["artist"]) if r["kind"] == "album" else _recent_track(r["title"], r["artist"])
    out = recentmod.build(rows, find, queue=q, names=names, days=days, keep_days=keep)
    for it in out["items"]:
        it["by"] = user_info(it["by"])["name"] if it["by"] else None
    out["tidarr"] = bool(tidarr_cfg().get("key"))
    return out


def tidal_match(body):
    """A song from somewhere else (a YouTube Music playlist brought back to Plex, not in the
    library) looked up on Tidal to download it, as strictly as the copies to Tidal look songs
    up (tidal.find: artist and title, scored on title, artist, album and length): {"status":
    "auto" (surely this one) | "review" | "none", "id", "cands"}. Kept a day."""
    t = {}
    for k in ("title", "artist", "album"):
        v = body.get(k)
        if (v is not None and not isinstance(v, str)) or len(v or "") > 300:
            raise ApiError(400, "Not a song")
        t[k] = (v or "").strip()
    d = body.get("duration")
    if not t["title"] or (d is not None and (not isinstance(d, (int, float)) or not 0 <= d < 24 * 3600 * 1000)):
        raise ApiError(400, "Not a song")
    t["duration"] = int(d or 0)
    if not SERVICES["tidal"].signed_in():
        raise ApiError(400, "Finding songs on Tidal needs the owner signed in to Tidal in StormAmp (the Tidal page)")
    key = ("match", tidal.query_for(t), t["album"].lower(), round(t["duration"] / 1000))
    return _td_kept_or(key, 86400, lambda: _tidal_match(t))


def _tidal_match(t):
    try:
        r = tidal.find(SERVICES["tidal"].connect(), t)
    except tidal.TidalError as e:
        raise ApiError(502, f"Tidal lookup: {e}")
    return {"status": r["status"], "id": r.get("id"), "cands": r.get("cands") or []}


def tidal_find(q):
    """Search Tidal for artists, albums and songs to download (with Tidarr)."""
    r = _tidal_ask("search", "search_all", q)
    tracks, albums = _tidal_marked(r["tracks"], r["albums"])
    return {"tracks": tracks, "albums": albums, "artists": [tidal_artist_mark(a) for a in r.get("artists") or []]}


def tidal_for_person(d, owner):
    """Tidal's songs (search, artist and album pages) for someone other than the owner: the
    library's copy of each (its "lib") without the owner's plays, ratings and paths."""
    if owner:
        return d
    return {**d, **{k: [{**t, "lib": public_track(t["lib"], False) if t.get("lib") else None} for t in d[k]]
                    for k in ("tracks", "top", "items") if isinstance(d.get(k), list)}}


def tidal_artist(aid):
    """A Tidal artist's page: their albums and most popular songs."""
    a = _tidal_ask("artist", "artist", aid)
    if not a:
        raise ApiError(404, "Tidal hasn't got that artist")
    a["top"], a["albums"] = _tidal_marked(a["top"], a["albums"])
    return tidal_artist_mark(a)


def tidal_find_in(aid, q):
    """Only one Tidal artist's songs and albums with every word of q (their page's search box, 2026-12-27): all their
    releases, their popular songs, and what a search for them and q brings that credits them by id."""
    # (their page: kept as Top Tracks keeps it)
    a = _td_kept_or(("artist", aid), 6 * 3600, lambda: _tidal_ask("artist", "artist", aid))
    if not a:
        _td_kept.pop(("artist", aid), None)
        raise ApiError(404, "Tidal hasn't got that artist")
    r = _tidal_ask("search", "search_all", f"{a.get('name') or ''} {q}", 40)
    by = lambda rows, k: list({x[k]: x for x in rows}.values())
    songs = by([*a["top"], *(t for t in r["tracks"] if aid in (t.get("artistIds") or [t.get("artistId")]))], "ratingKey")
    albums = by([*a["albums"], *(x for x in r["albums"] if aid in (x.get("artistIds") or [x.get("artistId")]))], "id")
    tracks, albums = _tidal_marked(textsearch.best(songs, q, lambda t: [t["title"], t["album"]])[:60],
                                   textsearch.best(albums, q, lambda x: [x["title"]])[:40])
    return {"tracks": tracks, "albums": albums}


_by_album = {"at": None, "keys": {}}


def _songs_by_album():
    """{album_core(album): [the library's songs on it]} (rebuilt whenever the library has been read again)."""
    lib = library()
    stamp = (_lib["loadedAt"], id(lib))
    if _by_album["at"] != stamp:
        keys = {}
        for x in lib.tracks:
            keys.setdefault(album_core(x.get("album")), []).append(x)
        _by_album.update(at=stamp, keys=keys)
    return _by_album["keys"]


def _same_album(items, title):
    """An album page's songs, each ticked only for a library copy on this same album (2026-12-04): the
    matcher finds a song wherever the library has it, so "Sad In Carolina" on Western Space Grunge was
    ticked for the single "Sad In Carolina" alone, and Download wasn't offered for the album's. A song
    whose copy is on another release takes the library's copy on this one if it has one (the same title
    and credits, within 3 s); otherwise it isn't ticked, and says where yours is ("elsewhere"). And
    "single": the library also has the song on a single of its own (a release named as the song, by the
    same artists), whatever its length (a single's edit counts), so the page can say so."""
    by = _songs_by_album()
    want = album_core(title)
    here = by.get(want, [])
    out = []
    for t in items:
        got = t.get("lib")
        if got and album_core(got.get("album")) != want:
            alt = [x for x in here if norm(x.get("title")) == norm(t["title"]) and _credits_agree(x, t)
                   and abs((x.get("duration") or 0) - (t.get("duration") or 0)) <= 3000]
            alt.sort(key=lambda x: abs((x.get("duration") or 0) - (t.get("duration") or 0)))
            t = ({**t, "inLibrary": alt[0]["ratingKey"], "lib": public_track(alt[0], True)} if alt
                 else {**t, "inLibrary": None, "lib": None, "elsewhere": got.get("album") or ""})
        own = album_core(t["title"])
        if own != want and any(core(x.get("title")) == core(t["title"]) and _credits_agree(x, t)
                               for x in by.get(own, [])):
            t = {**t, "single": True}
        out.append(t)
    return out


def tidal_album(aid):
    """A Tidal album's page: its songs."""
    a = _tidal_ask("album", "album", aid)
    if not a:
        raise ApiError(404, "Tidal hasn't got that album")
    a["items"], [mine] = _tidal_marked(a["items"], [a])
    a["items"] = _same_album(a["items"], a["title"])
    a["inLibrary"] = mine["inLibrary"]            # (the Plex album's ratingKey, or None)
    if mine.get("libTitle"):
        a["libTitle"] = mine["libTitle"]
    return a


# ---- an artist's releases downloaded from their page (2026-12-07, artistdl.py: the rules). The person picks All
# Releases or Studio Albums Only, and Skip Acoustic, sees what will be queued, then confirms. Who may: as any
# Tidarr download (tidal.download, checked in _api_tidarr). Queued with tidarr_download, so what was downloaded
# before and Dolby Atmos they may not have are still left out there too.
def _album_titles(aid):
    """A Tidal release's song titles (with Tidal's version in brackets), kept six hours; None if Tidal didn't answer
    (not kept: asked again next time)."""
    def look():
        try:
            a = _tidal_ask("album", "album", aid)
        except Exception as e:
            print(f"Tidarr: couldn't read the songs of album {aid} ({e})", flush=True)
            return None
        return [t.get("title") or "" for t in (a or {}).get("items") or []]
    v = _td_kept_or(("albumsongs", aid), 6 * 3600, look)
    if v is None:
        _td_kept.pop(("albumsongs", aid), None)
    return v


def _album_live(aid):
    """A release whose title only might be live ("Live After Death", "Long Live"): its songs say (artistdl.songs_live).
    Tidal not answering: taken as not live, as the title alone says (it shows in the list before Download)."""
    return artistdl.songs_live(_album_titles(aid) or [])


def _albums_titles(ids):
    """{id: _album_titles(id)}, four asked at a time (the first look at an artist's albums; kept after)."""
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(4) as ex:
        return dict(zip(ids, ex.map(_album_titles, ids)))


def _lib_album_counts():
    """{the library album's ratingKey: how many songs it has}, read again as the library is."""
    if _lib_counts["at"] != _lib["loadedAt"]:
        n = {}
        for t in library().tracks:
            k = str(t.get("albumKey") or "")
            n[k] = n.get(k, 0) + 1
        _lib_counts.update(at=_lib["loadedAt"], n=n)
    return _lib_counts["n"]


_lib_counts = {"at": None, "n": {}}


def _lib_album_sizes(songs):
    """((album title, its artist), how many songs the library's album has) for the albums these songs are on (an
    artist's page: tidal.releases_missing's lib_counts), each album by its own artist and by its songs' as
    _lib_album_keys reads it."""
    n, out = _lib_album_counts(), {}
    for t in songs:
        k = str(t.get("albumKey") or "")
        if not k or not t.get("album"):
            continue
        for who in {t.get("albumArtist") or t.get("artist") or "", t.get("artist") or ""}:
            out[(t["album"], who)] = max(out.get((t["album"], who), 0), n.get(k, 0))
    return sorted(out.items())


def tidal_artist_dl(b, uid):
    """{"artist", "get": [...], "skipped": [...]} (artistdl.plan), and with "go": what tidarr_download said, of
    queuing those of "get" that are among "ids" (what the person was shown: nothing new is queued unseen)."""
    aid = str(b.get("id") or "")
    if not re.fullmatch(r"[0-9]{1,15}", aid):
        raise ApiError(400, "Not a Tidal artist")
    choice = b.get("choice") or "all"
    if choice not in artistdl.CHOICES:
        raise ApiError(400, "Choose All Releases or Studio Albums Only")
    if b.get("go") is True:
        key = (uid, aid)
        with _adl_lock:
            if key in _adl_going:
                raise ApiError(409, "Still queuing this artist's releases: they'll show in Tidarr in a moment")
            _adl_going.add(key)
        try:
            return _artist_dl(b, uid, aid, choice)
        finally:
            with _adl_lock:
                _adl_going.discard(key)
    return _artist_dl(b, uid, aid, choice)


_adl_lock, _adl_going = threading.Lock(), set()     # (person, artist) whose Download is being queued now


def _artist_dl(b, uid, aid, choice):
    a = tidal_artist(aid)
    t = tidarr_client()
    try:
        q = t.queue(timeout=8)
    except tidarr.TidarrError as e:
        raise ApiError(502, str(e))
    states = {k: (v or {}).get("state") for k, v in q.items()}
    atmos_ok = may(uid, "tidal.atmos") and tidarr_atmos() != "none"
    inc = b.get("include") or []
    if not isinstance(inc, list) or any(x not in artistdl.INCLUDES for x in inc):
        raise ApiError(400, "Include only singles, EPs or compilations")
    def had(i):
        # (one that failed as often as it's tried is "had" by tidarr_got, to be left out: said as failed, not as
        # downloaded before - audit 2026-12-11)
        r = tidarr_got.had("album", i, None, q)
        if not r:
            return False
        return "failed" if r.get("failed") or (q.get(str(r.get("from"))) or {}).get("state") == "error" else True
    get, skipped = artistdl.plan(a.get("albums") or [], aid, choice, b.get("acoustic") is True, states,
                                 had, atmos_ok, tuple(inc), _album_live,
                                 lambda k: _lib_album_counts().get(str(k)), _albums_titles)
    out = {"artist": {"id": aid, "name": a.get("name") or ""}, "get": get, "skipped": skipped}
    if b.get("go") is True:
        shown = {str(x) for x in b.get("ids") or [] if isinstance(x, (str, int))}
        go = [x for x in get if x["id"] in shown]
        if not go:
            # Shown, but queued meanwhile (a first Download still going, or another device): said so, not an error
            had = [x for x in skipped if x["id"] in shown and x.get("why") in ("Already in Tidarr", "Downloaded before")]
            if not had:
                raise ApiError(400, "Nothing to download")
            out["download"] = {"queued": 0, "already": len(had), "repeats": [], "atmos": [], "states": {}}
            return out
        print(f"Tidarr: {user_info(uid)['name']} asked for {len(go)} release(s) by {out['artist']['name']} ({choice}"
              f"{' + ' + ', '.join(inc) if inc and choice == 'studio' else ''}{', no acoustic' if b.get('acoustic') is True else ''})", flush=True)
        out["download"] = tidarr_download([{"kind": "album", "id": x["id"]} for x in go], by=uid)
    return out


# ---------------------------------------------------------------- music videos from Tidal
# The owner finds an artist's or a song's videos on Tidal and Tidarr downloads them; Tidarr
# can only save into the music folder, so mvmove.py moves them to Plex's music videos folder.
_mover = None
_mv_scan = {"running": False, "at": None, "found": None, "error": None}
_start_lock = threading.Lock()      # (a background job's "already running?" and "now it is", together)


def mover():
    if _mover is None:
        raise ApiError(503, "Starting up: try again in a moment")
    return _mover


def mv_locate():
    """(Plex's music folders, its music videos folder), as this PC sees them (Settings ›
    Folders: the prefix pairs and any folder pointed somewhere by hand). With music videos kept alongside the music
    (mv_place), the music videos folder isn't needed: None."""
    if mv_place() == "alongside":
        roots = [f["path"] for f in music_folders() if f["ok"]]
        if not roots:
            raise mvmove.MoveError(folder_trouble("Plex's music folder isn't reachable from here, and music videos go "
                                                  "alongside the music: find it in Settings › Folders › Network Folder"))
        return roots, None
    video = video_folder()
    if not video["plex"]:
        raise mvmove.MoveError("Plex has no music videos folder: set one in Plex (Settings › Extras, "
                               "“Global music videos path”), or keep music videos alongside the music in Settings › Folders")
    if not video["ok"]:
        raise mvmove.MoveError(folder_trouble(f"Plex's music videos folder ({_where_says(video)}) isn't reachable from here: "
                                              "say where it is in Settings › Folders", [video]))
    roots = [f["path"] for f in music_folders() if f["ok"]]
    if not roots:
        raise mvmove.MoveError(folder_trouble("Plex's music folder isn't reachable from here: find it in "
                                              "Settings › Folders › Network Folder"))
    return roots, video["path"]


def _where_says(f):
    """"/data/music" or "/data/music → M:\\Music", for a message about a folder."""
    return f["plex"] if not f["path"] or f["path"] == f["plex"] else f"{f['plex']} → {f['path']}"


def artist_keys(rk):
    """An artist's keys in every music library that has them (browse.merge_artists), the one StormAmp uses first. One it
    doesn't know, or that's in one library: just that."""
    by = getattr(_lib.get("browse"), "artist_by_key", None)
    same = getattr(by, "same", None) or {}
    main = same.get(str(rk), str(rk))
    return [main] + [k for k, m in same.items() if m == main]


def artist_plex_videos(px, rk):
    """An artist's music videos in Plex, from each music library that has them (the same file in two: once)."""
    out, seen = [], set()
    for k in artist_keys(rk):
        for v in px.music_videos(k):
            if v.get("file") and v["file"] in seen:
                continue
            seen.add(v.get("file"))
            out.append(v)
    return out


def _artist_rk(name):
    """The library's artist with this name (however it's written): its ratingKey, or None."""
    k = videos.key(name)
    if not k or _lib["lib"] is None:
        return None
    return next((rk for rk, a in browser().artist_by_key.items() if videos.key(a.get("title")) == k), None)


def mv_artist_name(name):
    rk = _artist_rk(name)
    return browser().artist_by_key[rk]["title"] if rk else name


# artist ratingKey -> when Plex last took in a change to their videos: pages are told (in
# /api/status and /api/activity) and look at that artist's videos again
_mv_changed = {}


def mv_changed():
    cutoff = time.time() - 86400
    return {k: v for k, v in list(_mv_changed.items()) if v > cutoff}


def _mv_forget(rk):
    with video_cache.lock:
        for k in [k for k in video_cache.data if k[1] == str(rk)]:
            del video_cache.data[k]


def mv_refresh(name):
    """Plex: look at the artist's videos again (the library's artist of this name)."""
    rk = _artist_rk(name)
    if rk:
        mv_refresh_rk(rk)


def mv_refresh_rk(rk):
    """Plex: look at the artist's videos again. This app forgets what it had of them, and once
    Plex has taken the change in, forgets again and tells the pages (_mv_settle)."""
    px, rk = owner_plex(), artist_keys(rk)[0]
    try:
        before = {v.get("file") for v in artist_plex_videos(px, rk)}
    except (PlexError, OSError):
        before = None
    for k in artist_keys(rk):
        px.refresh_item(k)
    _mv_forget(rk)
    threading.Thread(target=_mv_settle, args=(rk, before), daemon=True).start()


def _mv_settle(rk, before, wait=180, every=5):
    """Plex takes a moment to look at an artist's videos: watch till its list of them changes
    (or `wait` s, for a change that leaves the list as it was, a file replaced), then this app
    forgets what it had of them and the pages are told to look again."""
    end = time.time() + wait
    while time.time() < end:
        time.sleep(every)
        try:
            now = {v.get("file") for v in artist_plex_videos(owner_plex(), rk)}
        except (PlexError, OSError):
            continue
        if before is None or now != before:
            break
    _mv_forget(rk)
    _mv_songs_artist(rk)                # (the lists' TV icon: before the pages are told, so they get it)
    for k in artist_keys(rk):
        _mv_changed[k] = time.time()


def mv_plex_files(name):
    """The files of the music videos Plex has for the library's artist of this name, or None
    (no such artist)."""
    rk = _artist_rk(name)
    if not rk:
        return None
    return [v.get("file") for v in artist_plex_videos(owner_plex(), rk)]


def mv_catch_up():
    """Now and then (each 10 minutes): videos in Plex's music videos folder that it hasn't taken
    in (put there by hand, say) get it to look at their artist again (mvmove.Mover.catch_up)."""
    time.sleep(120)
    while True:
        try:
            if plex is not None and _lib["lib"] is not None:
                mover().catch_up(mv_plex_files)
        except (mvmove.MoveError, ApiError):
            pass                                # (no music videos folder here: nothing to do)
        except Exception as e:
            print(f"Music videos: {e}", flush=True)
        time.sleep(600)


def mv_song_info(artist, title, memo=None):
    """The library's song a music video is of (the artist's song with that title, from its
    first release): {"title", "album", "year"}, or None. memo: a dict the caller keeps for one piece of work (a
    list of videos being marked), so each artist's songs are gathered once in it, not once a video (audit 18 Dec:
    artist_songs goes over every track in the library)."""
    rk = _artist_rk(artist)
    if not rk:
        return None
    name = browser().artist_by_key[rk]["title"]
    keys = videos.video_keys(title, name) or [videos.song_key(title)]
    if memo is None:
        theirs = artist_songs(rk, name)
    else:
        if rk not in memo:
            memo[rk] = artist_songs(rk, name)
        theirs = memo[rk]
    songs = [t for t in theirs if videos.song_key(t.get("title")) in keys]
    if not songs:
        return None
    first = min(songs, key=lambda t: (int(t.get("year") or 9999), len(t.get("title") or "")))
    return {"title": re.sub(r"\s*[\(\[][^\)\]]*(?:remaster|version|edit|mix)[^\)\]]*[\)\]]\s*$", "", first["title"], flags=re.I).strip(),
            "album": first.get("album") or None, "year": first.get("year") or None,
            # (where its file is from here: a video kept alongside the music goes beside it, mvmove.Mover.target)
            "file": map_path(first.get("file")) or None}


def artist_songs(artist_rk, name):
    """An artist's songs: their albums' and their credits on others'."""
    b = browser()
    albums = {a["key"] for a in b.albums_by_artist.get(artist_rk, [])}
    songs = [t for k in albums for t in b.tracks_by_album.get(k, [])]
    if name:
        pat = re.compile(r"(^|\W)" + re.escape(norm(name)) + r"($|\W)")
        songs += [t for t in b._track_list if t.get("albumKey") not in albums and pat.search(norm(t.get("artist") or ""))]
    return songs


def _tidal_video_marks(vids, name, have_videos, songs):
    """Tidal's videos marked: "song" (the library's song it's of), "have" (the artist has
    that video already: the same version, live or not), "haveOther" (a video of the song,
    another version: a live one, say), "coming" (asked for, not moved yet). Songs in the
    library first. have_videos: the artist's videos ({"title", "live"})."""
    have, have_song = set(), set()
    for x in have_videos:
        for k in videos.video_keys(x["title"], name):
            have.add((k, bool(x.get("live"))))
            have_song.add(k)
    by_song = {}
    for t in songs:
        by_song.setdefault(videos.song_key(t.get("title")), t["ratingKey"])
    expected = _mover.expected() if _mover else {}
    for v in vids:
        ks = videos.video_keys(v["title"], name) or [videos.song_key(v["title"])]
        v["song"] = next((by_song[k] for k in ks if k in by_song), None)
        live = bool(videos.LIVE.search(f'{v.get("title") or ""} {v.get("album") or ""}'))
        v["have"] = any((k, live) in have for k in ks)
        v["haveOther"] = not v["have"] and any(k in have_song for k in ks)
        v["coming"] = v["id"] in expected
        v["k"] = ytvideo.match_key(name, v.get("title"), v.get("album") or "")   # (one list with YouTube Music's: ytvideo.js)
    vids.sort(key=lambda v: (v["have"], not v["song"], v["title"].lower()))
    return vids


def _tidal_lib_artist(artist_rk, name, fresh=False):
    """A library artist's Tidal artist ({"id", "name"}), or None when which one isn't sure: the same name, and Tidal's
    albums or popular songs for them that the library has (toptracks.pick_artist; an artist someone follows wins a
    tie). Kept a day, and each candidate's page six hours as tidal_lib_artist keeps it. (2026-12-16, the user: Top
    Tracks showed unrelated artists. It was the first of Tidal's search results with the name, _tidal_artist_named.)
    The background pass's answer (top_kept) is used when there is one; fresh: Tidal asked again (that pass)."""
    e = top_kept.get(artist_rk) if top_kept and not fresh else None
    if e and not e.get("err"):
        return {"id": e["aid"], "name": e.get("name") or name} if e.get("aid") else None

    def find():
        found = _tidal_ask("artist search", "search_artists", name)
        songs = artist_songs(artist_rk, name)
        albums = [x.get("title") or "" for x in browser().albums_by_artist.get(artist_rk, [])]
        page = lambda aid: _td_kept_or(("artist", aid), 6 * 3600, lambda: _tidal_ask("artist", "artist", aid))
        a, why = toptracks.pick_artist(name, found, page, albums, [t.get("title") or "" for t in songs],
                                       fol.tidal_artists() if fol else [])
        if not a:
            print(f"Tidal's {name}: none sure ({why}), so not shown", flush=True)
        return {"id": a["id"], "name": a.get("name") or name} if a else None
    if fresh:
        _td_kept.pop(("libartist", artist_rk), None)
    return _td_kept_or(("libartist", artist_rk), 86400, find)


def top_refresh(artist_rk):
    """For topcache (the background pass): a library artist's Tidal artist, their popular songs crediting them and
    their own releases' ids; None if they're no longer in the library. Raises ApiError when Tidal can't be asked."""
    art = browser().artist_by_key.get(artist_rk)
    if not art:
        return None
    a = _tidal_lib_artist(artist_rk, art["title"], fresh=True)
    d = a and _td_kept_or(("artist", a["id"]), 6 * 3600, lambda: _tidal_ask("artist", "artist", a["id"]))
    if not d:
        return {"aid": None, "why": "notFound" if not a else "gone"}
    return {"aid": a["id"], "name": a["name"], "top": toptracks.own_tracks(d.get("top") or [], a["id"]),
            "own": [x["id"] for x in d.get("albums") or [] if x.get("artistId") == a["id"] and x.get("id")]}


def top_artists():
    """Every library artist's key (topcache's weekly run), the most played by anyone first (16 Dec, the user:
    "Prioritise actually played"; foryou.py's plays, a song counted for its album's artist and its own), or None
    while the library isn't read."""
    lib = _lib["lib"]
    if lib is None:
        return None
    b = browser()

    def artists_of(rk):
        t = lib.get(rk) or {}
        al = b.albums.get(str(t.get("albumKey") or ""))
        return {str(k) for k in ((al or {}).get("artistKey"), t.get("artistKey")) if k and str(k) in b.artist_by_key}
    return toptracks.played_first(b.artist_by_key, fy_plays.rows, artists_of)


# Tidal's answers for library artists' pages, kept a while (an artist's page asks Tidal a lot,
# and they're opened again and again): key -> (when, answer)
_td_kept = {}


def _td_kept_or(key, secs, fn):
    got = _td_kept.get(key)
    if got and time.time() - got[0] < secs:
        return got[1]
    v = fn()
    _td_kept[key] = (time.time(), v)
    if len(_td_kept) > 400:
        for k in sorted(_td_kept, key=lambda k: _td_kept[k][0])[:100]:
            _td_kept.pop(k, None)
    return v


def follow_fetch_ytm(name):
    """A followed artist's albums on YouTube Music, by name, for followsmod (raises when it can't be asked)."""
    return _ytm_find.artist(name)["albums"]


def follow_fetch(aid):
    """A followed artist's releases on Tidal, for followsmod (kept for their pages too)."""
    a = SERVICES["tidal"].connect().artist(aid)
    _td_kept[("artist", aid)] = (time.time(), a)
    return a["albums"] if a else None


def follow_info(uid):
    """Their followed artists and New Releases, without the ones Plex has already (2026-12-24, the user: "hide new releases
    already in a plex library"; YouTube Music's since 2026-12-15, Tidal's were listed with a tick until now). A Tidal
    release Plex has only some of is still listed, marked (release_owned). One left out is noted as seen: no app or page
    tells of it while the library isn't read yet, when nothing can be left out."""
    d = fol.get(uid)
    try:
        news = _tidal_marked([], d["news"])[1]
        rels = _release_sets(uid)
        d["news"] = [x for x in news if not ((x.get("src") == "ytm" and x.get("inLibrary")) or release_owned(x, rels))]
        shown = {id(x) for x in d["news"]}
        for x in news:
            if id(x) not in shown and not x.get("seen"):
                fol.seen(uid, x["id"])
        d["unseen"] = sum(not x.get("seen") for x in d["news"])
        d["untold"] = sum(not x.get("seen") and not x.get("told") for x in d["news"])
    except ApiError:                        # (the library not read yet)
        pass
    return d


# What YouTube Music adds to a name that the library's copy hasn't: "(Official Audio)" and the like, "X - Single",
# and "Artist - Topic" (its auto-made channels). Editions, featured artists and punctuation are album_core's and
# tidal._release_key's, as for Tidal.
_YTM_NOISE = re.compile(r"\s*[\(\[]\s*(?:official\s+)?(?:audio|(?:hd\s+)?(?:music\s+)?video|lyric\s+video|lyrics?|"
                        r"visuali[sz]er|official)\s*[\)\]]", re.I)
_YTM_KIND = re.compile(r"\s+[-–—]\s+(?:single|ep)\s*$", re.I)
_YTM_TOPIC = re.compile(r"\s+-\s+topic\s*$", re.I)
_lib_rel = {"at": None, "albums": {}, "songs": set()}


def _release_keys(tracks):
    """(albums, songs): every album of these tracks (its key -> its songs' titles) and every song as a release
    (tidal._release_key: title's core, live/remix/acoustic..., everyone named), by its own artist and its album's, as
    _lib_album_keys reads them. Album keys here keep "(Live)" apart, which _lib_album_keys' album_core doesn't. (Titles,
    not a count of one Plex album's songs: Plex can have an album as two, and it can be in two libraries.)"""
    albums, songs = {}, set()
    for t in tracks:
        for w in {t.get("artist") or "", t.get("albumArtist") or ""} - {""}:
            songs.add(tidal._release_key(t.get("title"), w))
            if t.get("album"):
                albums.setdefault(tidal._release_key(t.get("album"), w), set()).add((t.get("title") or "").strip().lower())
    return albums, songs


def _lib_release_keys():
    """The library's (_release_keys), kept until it's read again."""
    if _lib_rel["at"] != _lib["loadedAt"] or _lib["lib"] is None:
        albums, songs = _release_keys(library().tracks)
        _lib_rel.update(at=_lib["loadedAt"], albums=albums, songs=songs)
    return _lib_rel["albums"], _lib_rel["songs"]


def _release_sets(uid):
    """[(albums, songs)] of all this person has in Plex: the library's, and each music library's the owner unticked
    (Settings › Library › Music Libraries) that's shared with them. Raises ApiError when the library isn't read yet."""
    out, rest = [_lib_release_keys()], _lib.get("rest")
    if rest:
        try:
            keys = unticked_for(uid)
        except PlexError:               # (Plex can't say what's shared with them just now: only the library's)
            keys = ()
        if keys:
            rel = rest.get("rel")
            if rel is None:
                by = {}
                for t in rest["lib"].tracks:
                    by.setdefault(rest["of"].get(str(t["ratingKey"])), []).append(t)
                rel = rest["rel"] = {k: _release_keys(ts) for k, ts in by.items()}
            out += [rel[k] for k in keys if k in rel]
    return out


def release_owned(r, sets):
    """Does Plex (_release_sets) have this New Release? YouTube Music's: ytm_release_owned. Tidal's: a single, that song
    on any album of theirs or a single of that name; an album or EP, one of that name with as many songs as Tidal's, so
    one that was only part out, or whose title song came first as a single, isn't taken for the whole album."""
    if r.get("src") == "ytm":
        return any(ytm_release_owned(r, s) for s in sets)
    if not (r.get("title") or "").strip() or not (r.get("artist") or "").strip():
        return False
    k = tidal._release_key(r["title"], r["artist"])
    if r.get("type") == "SINGLE" and any(k in songs for _, songs in sets):
        return True
    have = set().union(*(albums.get(k, ()) for albums, _ in sets))
    return bool(have) and len(have) >= (r.get("tracks") or 0)


def ytm_release_owned(r, keys=None):
    """Does the library have this YouTube Music release ({"title", "artist", "type": "SINGLE"/"EP"/"ALBUM" or
    YouTube Music's own word})? An album (or EP) of that name by them, as Tidal's are marked; a single, that or the
    song itself on any album of theirs. Live, remix, acoustic... and a collaboration stay releases of their own.
    keys: (albums, songs) to look in (_release_keys), else the library's. Raises ApiError when the library isn't read yet."""
    title = _YTM_KIND.sub("", _YTM_NOISE.sub("", r.get("title") or "")).strip() or (r.get("title") or "")
    artist = ", ".join(_YTM_TOPIC.sub("", n).strip() for n in str(r.get("artist") or "").split(", "))
    if not title.strip() or not artist.strip():
        return False
    albums, songs = keys or _lib_release_keys()
    k = tidal._release_key(title, artist)
    return k in albums or (str(r.get("type") or "").upper() == "SINGLE" and k in songs)


def follow_ytm_owned(r):
    """For followsmod: a YouTube Music release the library has isn't news (False when it can't tell yet)."""
    try:
        return ytm_release_owned(r)
    except ApiError:
        return False


def tidal_lib_artist(artist_rk, uid=None):
    """A library artist on Tidal, for their page: their releases there that the library hasn't
    (tidal.releases_missing: newest first, "new" if out in the last year), and how many it has.
    Tidal's artist is found by name (kept a day) and their releases kept six hours; what the
    library has is checked each time (so a download shows once Plex has it)."""
    art = browser().artist_by_key.get(artist_rk)
    if not art:
        raise ApiError(404, "That artist isn't in the library")
    name = art["title"]
    none = {"artist": None, "missing": [], "have": 0, "total": 0}
    a = _tidal_lib_artist(artist_rk, name)
    if not a:
        return none
    d = _td_kept_or(("artist", a["id"]), 6 * 3600, lambda: _tidal_ask("artist", "artist", a["id"]))
    if not d:
        return none
    b = browser()
    lib_albums = [(x.get("title") or "", x.get("artist") or "") for x in b.albums_by_artist.get(artist_rk, [])]
    songs = artist_songs(artist_rk, name)
    lib_songs = [(t.get("title") or "", t.get("artist") or "") for t in songs]
    # (and each album by its songs' artists too, as _lib_album_keys does: Plex names only the lead as
    # album artist, Tidal everyone on a collaboration - an EP you have would show as missing)
    lib_albums += sorted({(t.get("album") or "", t.get("artist") or "") for t in songs if t.get("album")})
    missing, have, total = tidal.releases_missing(d["albums"], a["id"], lib_albums, lib_songs, lib_counts=_lib_album_sizes(songs))
    return {"artist": {"id": a["id"], "name": a["name"]}, "missing": missing, "have": have, "total": total,
            "following": bool(uid and fol and fol.following(uid, a["id"]))}


def artist_top(artist_rk, uid, owner):
    """Top Tracks on a library artist's page (2026-12-12, toptracks.py): Tidal's popular songs for them (if this
    person may browse Tidal and the owner's Tidal is signed in; Tidal's artist and page kept as tidal_lib_artist
    keeps them), then the library's by Plex's popularity, then by this person's own plays (foryou.py's history:
    never anyone else's). Tidal away or refusing: the library's alone, and "tidal" says why."""
    b = browser()
    art = b.artist_by_key.get(artist_rk)
    if not art:
        raise ApiError(404, "That artist isn't in the library")
    artist_rk = art["key"]                       # (asked for by its key in another library: merge_artists)
    songs = artist_songs(artist_rk, art["title"])
    top, said = [], None
    if may(uid, "tidal.search") and SERVICES["tidal"].signed_in() and top_kept:
        # (16 Dec: from the background pass's answer, never Tidal while the page waits; none yet: the library's list
        # now, "pending", and this artist next - the page asks again)
        e = top_kept.get(artist_rk)
        if e is None:
            top_kept.want(artist_rk)
            said = "pending"
        elif e.get("err"):
            said = "failed"
        elif not e.get("aid"):
            said = "notFound"
        else:
            titles = [t.get("title") or "" for t in songs]
            top, _ = _tidal_marked(e.get("top") or [], [])
            top = toptracks.on_own_releases(top, {"albums": [{"id": i, "artistId": e["aid"]} for i in e.get("own") or []]},
                                            e["aid"], titles)
    elif may(uid, "tidal.search") and SERVICES["tidal"].signed_in():
        try:
            a = _tidal_lib_artist(artist_rk, art["title"])
            d = a and _td_kept_or(("artist", a["id"]), 6 * 3600, lambda: _tidal_ask("artist", "artist", a["id"]))
            if d:                                # (only the songs crediting them: 16 Dec)
                top, _ = _tidal_marked(toptracks.own_tracks(d.get("top") or [], a["id"]), [])
                top = toptracks.on_own_releases(top, d, a["id"], [t.get("title") or "" for t in songs])   # (and on their own releases)
            else:
                said = "notFound"
        except ApiError as e:
            said = "failed"
            print(f"Top Tracks: Tidal for {art['title']}: {e}", flush=True)
    fy_touch()                                   # (the plays topped up for next time: never waited on here)
    mine = fy_accounts(uid)
    plays = collections.Counter(str(r[1]) for r in (fy_plays.rows or []) if r[2] in mine) if mine else {}
    items = toptracks.rank(top, songs, plays)
    for x in items:
        if x.get("lib"):
            x["lib"] = public_track(x["lib"], owner)
    return {"artist": {"key": art["key"], "title": art["title"]}, "items": items, "tidal": said}


# ---- share links (2026-11-10): where a StormAmp link goes, and the same song, album or artist on Tidal
def link_place(kind, key):
    """Where a StormAmp link (?song=, ?album=, ?artist=) opens: a library page
    {"view", "key", "label"[, "focus": the song]}, or None if the library hasn't it."""
    b = browser()
    if kind == "artist":
        a = b.artist_by_key.get(key)
        return {"view": "artist", "key": key, "label": a["title"]} if a else None
    if kind == "album":
        a = b.albums.get(key)
        return {"view": "album", "key": key, "label": a["title"]} if a else None
    t = library().get(key)
    ak = str((t or {}).get("albumKey") or "")
    return {"view": "album", "key": ak, "label": t.get("album") or b.albums[ak]["title"], "focus": key} if ak in b.albums else None


# ---- made for you (2026-11-10): radio, each person's mixes and their year in review (foryou.py). From the
# library, Plex's similar artists and everyone's plays (Plex's history, kept in cache/foryou-plays.json)
def _fy_library():
    """The library as foryou.py takes it (the tracks by key worked out once per reading of the library)."""
    lib, br = library(), browser()
    if _fy["libFor"] is not lib:
        _fy["lib"] = {"tracks": {t["ratingKey"]: t for t in lib.tracks}, "artists": br.artist_by_key, "albums": br.albums}
        _fy["libFor"] = lib
    return _fy["lib"]


def _fy_similar(key):
    mc = owner_plex()._req("GET", f"/library/metadata/{key}/similar", {"limit": 20}, timeout=30).get("MediaContainer", {})
    return [str(m["ratingKey"]) for m in mc.get("Metadata", []) or [] if m.get("ratingKey")]


_fy = {"lib": None, "libFor": None, "busy": False, "done": threading.Event()}
fy_plays = foryou.Plays(os.path.join(DATA, "cache", "foryou-plays.json"),
                        lambda since, after: owner_plex().history(since, after=after))


class _FySimilar(foryou.Similar):
    """Plex's similar artists as the library has them: one that's in several music libraries by its main key."""

    def get(self, key):
        got, same = super().get(key), getattr(browser().artist_by_key, "same", None)
        return got if not same else [k for k in dict.fromkeys(same.get(k, k) for k in got) if k != str(key)]


fy = foryou.ForYou(_fy_library, fy_plays, _FySimilar(os.path.join(DATA, "cache", "foryou-similar.json"), _fy_similar))


def fy_touch():
    """Top up the plays from Plex in the background (all of them the first time: half a minute or so)."""
    if _fy["busy"] or (fy_plays.ready() and time.time() - fy_plays.at < foryou.PLAYS_FOR):
        return
    _fy["busy"] = True

    def run():
        try:
            fy_plays.refresh()
        except Exception as e:  # noqa: BLE001  (Plex away: kept as it was, tried again next time)
            print(f"Made for you: couldn't read the play history: {e}", flush=True)
        finally:
            _fy["busy"] = False
            _fy["done"].set()
    threading.Thread(target=run, daemon=True).start()


def fy_ready(wait=15):
    """The plays, read (waiting a while for the first reading)."""
    fy_touch()
    if not fy_plays.ready():
        _fy["done"].wait(wait)
    return fy_plays.ready()


# ---- the year as a video (2026-12-07, yearvideo.py): made here with ffmpeg, one at a time, kept in
# cache/yearvideo until that year's numbers change. Each person's own: by who's signed in, never an API key's
YV_DIR = os.path.join(DATA, "cache", "yearvideo")
YV_VERSION = 5                      # (a change to how they're drawn: everyone's shows as out of date. 2: 10 s slides; 3: the logo;
                                    # 4: Top Genres, a 7 s opening; 5: Top Genres taken out again, the user's choice 7 Dec)
YV_GENRES_FOR = 86400               # (the albums' genres, read from Plex, kept this long: Settings › Genres)
_yv = {"jobs": {}, "lock": threading.Lock(), "one": threading.Semaphore(1)}


def _yv_name(uid, y):
    return os.path.join(YV_DIR, f"{hashlib.sha256(str(uid).encode()).hexdigest()[:16]}-{int(y)}")


def _yv_sig(d):
    return hashlib.sha256(json.dumps([YV_VERSION, d], sort_keys=True, default=str).encode()).hexdigest()[:20]


def _yv_read(uid, y):
    """(the numbers' signature, the video's path) as kept for them of year y, or None. The .sig file names the video:
    each new one is made under a name of its own and then pointed to (audit 2026-12-11: replacing the one being
    watched or saved fails on Windows, and the new video was thrown away). Older ones name none: <base>.mp4."""
    base = _yv_name(uid, y)
    try:
        with open(base + ".sig", encoding="utf-8") as f:
            lines = f.read().split()
    except OSError:
        return None
    if not lines:
        return None
    name = lines[1] if len(lines) > 1 and re.fullmatch(r"[0-9a-f]{16}-\d{1,4}(\.[0-9a-f]{8})?\.mp4", lines[1]) else None
    return lines[0], os.path.join(YV_DIR, name) if name else base + ".mp4"


def _yv_kept(uid, y):
    """The video kept for them of year y: (the numbers' signature it was made from, when it was made), or None."""
    r = _yv_read(uid, y)
    try:
        return (r[0], os.path.getmtime(r[1])) if r else None
    except OSError:
        return None


def _yv_switch(uid, y, sig, path):
    """The new video `path` made the one kept (its .sig names it), then the older ones taken away - any still being
    read (open on someone's screen) is left, and taken at the next one made."""
    base = _yv_name(uid, y)
    with open(base + ".sig.tmp", "w", encoding="utf-8") as f:
        f.write(sig + " " + os.path.basename(path))
    for i in range(10):
        try:
            os.replace(base + ".sig.tmp", base + ".sig")
            break
        except PermissionError:             # (being read this very moment: it's read and closed at once)
            if i == 9:
                raise
            time.sleep(0.2)
    for old in [base + ".mp4", *glob.glob(glob.escape(base) + ".*.mp4")]:
        if os.path.normcase(old) != os.path.normcase(path):
            try:
                os.remove(old)
            except OSError:
                pass                        # (gone already, or open: taken next time)


GENRES_FILE = os.path.join(DATA, "cache", "album-genres.json")
_genres_lock = threading.RLock()


def _genres_kept():
    try:
        with open(GENRES_FILE, encoding="utf-8") as f:
            kept = json.load(f)
        return kept if isinstance(kept.get("albums"), dict) else None
    except (OSError, ValueError, AttributeError):
        return None


def _genres_save(kept):
    os.makedirs(os.path.dirname(GENRES_FILE), exist_ok=True)
    with open(GENRES_FILE + ".tmp", "w", encoding="utf-8") as f:
        json.dump(kept, f)
    os.replace(GENRES_FILE + ".tmp", GENRES_FILE)


def genres_read(fresh=False):
    """{"at", "albums": {album key: [genres]}, "sec": {album key: its library section}}, from Plex (every music
    library), kept a day in cache/album-genres.json (fresh: read again now). For Settings › Genres."""
    with _genres_lock:
        kept = _genres_kept()
        off = sorted(music_off(plex))
        if kept and not fresh and isinstance(kept.get("sec"), dict) and (kept.get("off") or []) == off and time.time() - kept.get("at", 0) < YV_GENRES_FOR:
            return kept
        px, albums, sec_of = owner_plex(), {}, {}
        for sec in used_sections(px):
            got = px.album_genres(sec["key"])
            albums.update(got)
            sec_of.update({k: str(sec["key"]) for k in got})
        kept = {"at": time.time(), "albums": albums, "sec": sec_of, "off": off}
        _genres_save(kept)
        return kept


GENRES_TAKEN = os.path.join(DATA, "genre-removals.json")     # (what each Remove took off: genre_remove, genre_put_back)
GENRES_TAKEN_KEEP = 20


def _genres_taken():
    got = jsonstore.load(GENRES_TAKEN, [])
    return [r for r in got if isinstance(r, dict) and isinstance(r.get("albums"), dict)] if isinstance(got, list) else []


def genre_remove(genre, album_keys, artists_too=False, progress=None):
    """Take `genre` off these albums in Plex (Settings › Genres, the owner's), locking each one's genres so Plex's
    next refresh doesn't put it back; artists_too: off their artists as well, where they have it. Only albums
    known to have it (genres_read) are touched. Returns {"albums", "artists": how many, "artistsKept": how many
    artists kept it, "failed": [{title, error}]}.
    (audit 2026-12-11) What was taken off is kept in GENRES_TAKEN - each album's and artist's genres before - so it
    can be put back (genre_put_back, the last one). And an artist loses it only when every album of theirs that has
    it lost it here: one of theirs left unticked "should keep it", and so should they (it was: any one ticked)."""
    with _genres_lock:
        kept = genres_read()
        albums, sec_of = kept["albums"], kept["sec"]
        lib_albums = browser().albums
        keys = [k for k in dict.fromkeys(str(x) for x in album_keys) if genre in (albums.get(k) or [])]
        px, done, failed, artists = owner_plex(), [], [], {}
        # (the album's artist in its own library, not the one it's shown under: browse.merge_artists)
        own = lambda a: str(a.get("ownArtistKey") or a.get("artistKey") or "")
        rec = {"id": secrets.token_hex(6), "at": int(time.time()), "genre": genre, "albums": {}, "artists": {}}
        for i, k in enumerate(keys):
            if progress:
                progress(i, len(keys))
            a = lib_albums.get(k) or {}
            try:
                px.edit_item(sec_of[k], "album", k, tags={"genre": {"remove": [genre], "locked": True}})
                done.append(k)
                rec["albums"][k] = {"sec": sec_of[k], "before": list(albums.get(k) or []),
                                    "title": f"{a.get('artist', '')} - {a.get('title', k)}"}
                if artists_too and own(a):
                    artists.setdefault(own(a), (sec_of[k], a.get("artist") or ""))
            except (PlexError, KeyError, OSError) as e:
                failed.append({"title": f"{a.get('artist', '')} - {a.get('title', k)}", "error": str(e)})
        n_art = n_kept = 0
        for ak, (sec, name) in artists.items():
            others = [k for k, gs in albums.items() if genre in (gs or []) and k not in done
                      and own(lib_albums.get(k) or {}) == ak]
            if others:
                n_kept += 1             # (an album of theirs keeps it: so do they)
                continue
            try:
                m, _ = px.details(ak)
                before = [g.get("tag") for g in m.get("Genre") or [] if g.get("tag")]
                if genre in before:
                    px.edit_item(sec, "artist", ak, tags={"genre": {"remove": [genre], "locked": True}})
                    rec["artists"][ak] = {"sec": sec, "before": before, "title": name}
                    n_art += 1
            except (PlexError, OSError) as e:
                failed.append({"title": name or ak, "error": str(e)})
        for k in done:
            albums[k] = [g for g in albums.get(k) or [] if g != genre]
        _genres_save(kept)
        if rec["albums"] or rec["artists"]:
            jsonstore.save(GENRES_TAKEN, ([rec] + _genres_taken())[:GENRES_TAKEN_KEEP])
            print(f"Genres: {genre} taken off {len(rec['albums'])} album(s) and {len(rec['artists'])} artist(s); "
                  f"kept in {os.path.basename(GENRES_TAKEN)} to put back", flush=True)
        return {"albums": len(done), "artists": n_art, "artistsKept": n_kept, "failed": failed}


def genre_last_removal():
    """The last Remove not yet put back: {"id", "at", "genre", "albums", "artists": how many}, or None."""
    for r in _genres_taken():
        if not r.get("putBack"):
            return {"id": r.get("id") or "", "at": r.get("at"), "genre": r.get("genre"), "albums": len(r["albums"]),
                    "artists": len(r.get("artists") or {})}
    return None


def genre_put_back(at=None, genre=None, rid=""):
    """Put Back the last Remove: each album's and artist's genres as they were before it (sent as they were: Plex adds
    those it hasn't; the genres stay locked, as Remove left them). Returns {"genre", "albums", "artists", "failed"}.
    at, genre, rid: the removal the page showed (genre_last_removal's; its id tells apart two in the same second); if it
    isn't the last one now (another Remove or Put Back since, from another window), nothing is done: 409 (audit
    2026-12-11 review). Marked put back only when everything went back: any that failed stay in it (only those), so
    Put Back can be pressed again for them, and "left" says how many (it was marked done even when every edit failed,
    and the next Put Back then put back an older removal: review 2026-12-11)."""
    with _genres_lock:
        taken = _genres_taken()
        rec = next((r for r in taken if not r.get("putBack")), None)
        if rec is None:
            raise ApiError(404, "There's no removed genre to put back")
        if at != rec.get("at") or genre != rec.get("genre") or (rid or "") != (rec.get("id") or ""):
            raise ApiError(409, "That was changed since: reload")
        genre, px, failed, n_al, n_art = rec.get("genre"), owner_plex(), [], 0, 0
        kept = genres_read()
        done = []
        for kind, items in (("album", rec["albums"]), ("artist", rec.get("artists") or {})):
            for k, x in items.items():
                try:
                    px.edit_item(x["sec"], kind, k, tags={"genre": {"add": list(x.get("before") or [genre]), "locked": True}})
                    done.append((kind, k))
                    if kind == "album":
                        n_al += 1
                        kept["albums"][k] = list(dict.fromkeys([*(kept["albums"].get(k) or []), genre]))
                        kept["sec"].setdefault(k, x["sec"])
                    else:
                        n_art += 1
                except (PlexError, KeyError, OSError) as e:
                    failed.append({"title": x.get("title") or k, "error": str(e)})
        _genres_save(kept)
        for kind, k in done:                     # (what went back is done; what didn't stays, to try again)
            (rec["albums"] if kind == "album" else rec.setdefault("artists", {})).pop(k, None)
        left = len(rec["albums"]) + len(rec.get("artists") or {})
        if not left:
            rec["putBack"] = int(time.time())
        jsonstore.save(GENRES_TAKEN, taken)
        print(f"Genres: {genre} put back on {n_al} album(s) and {n_art} artist(s)"
              + (f"; {left} couldn't be, kept to try again" if left else ""), flush=True)
        return {"genre": genre, "albums": n_al, "artists": n_art, "failed": failed, "left": left}


def _yv_song(t):
    """The top song's file on this PC and its length (s), or None (the video goes without music)."""
    try:
        _, _, path, part = plex.media(t["ratingKey"])
        path = file_here(path, part)
    except Exception:  # noqa: BLE001
        return None
    if not path or not os.path.isfile(path):
        return None
    return path, (t.get("duration") or 0) / 1000


def yv_start(uid, d, told=True):
    """Make this person's video of year d["year"] in the background (a new one, replacing the one kept, once it's
    made), unless one is being made for them already. told=False: not listed as their job (the 1 December run
    tells of it itself, at its own time: yv_auto)."""
    d = json.loads(json.dumps(d, default=str))      # (its own copy: covers are added to it below)
    y, sig = d["year"], _yv_sig(d)
    key = (uid, y)
    with _yv["lock"]:
        job = _yv["jobs"].get(key)
        if job and job["state"] in ("waiting", "making"):
            return job
        job = _yv["jobs"][key] = {"state": "waiting", "sig": sig, "step": "Waiting for another video to finish", "error": "",
                                  "made": told, "endedAt": 0}

    def say(msg):
        job["step"] = msg

    def run():
        with _yv["one"]:
            job["state"], job["step"] = "making", "Starting"
            base = _yv_name(uid, y)
            work = base + ".work"
            out = f"{base}.{secrets.token_hex(4)}.mp4"      # (a name of its own: _yv_switch)
            try:
                shutil.rmtree(work, ignore_errors=True)
                albums = browser().albums
                for t in [*(d.get("topSongs") or []), *([d["first"]] if d.get("first") else [])]:
                    t.setdefault("thumb", (albums.get(t.get("albumKey")) or {}).get("thumb"))
                yearvideo.make(d, out, mvmove.tool("ffmpeg"), lambda th: plex.thumb(th, 640)[0], _yv_song, work,
                               progress=say, logo=os.path.join(STATIC, "icons", "splash-logo.png"))
                _yv_switch(uid, y, sig, out)
                job["state"], job["step"], job["endedAt"] = "ready", "", time.time()
            except Exception as e:  # noqa: BLE001
                print(f"Year video ({y}): {e}", flush=True)
                job["endedAt"] = time.time()
                job["state"], job["error"] = "failed", "Couldn't make the video" + (
                    ": ffmpeg isn't installed on the StormAmp PC" if not mvmove.tool("ffmpeg") else "")
            finally:
                shutil.rmtree(work, ignore_errors=True)
    threading.Thread(target=run, daemon=True, name="yearvideo").start()
    return job


# ---- everyone's year video, made once a year for 1 December (2026-12-07, the owner: "once a year, to prepare
# for the first of december, auto generate videos for anyone with listen time ... and send a push notification").
# From midnight on 1 December (or the first time the server's up by the 3rd), one at a time, for every Plex account
# with at least YV_AUTO_MIN plays this year (signed in to StormAmp or not: theirs is waiting when they do); each is
# told at YV_AUTO_TELL o'clock on the 1st (at once, if made later), as a "yearvideo" job, so phones with Year videos
# on get a notification. What's done is kept in cache/yearvideo/auto.json, so a restart carries on, never twice a year.
YV_AUTO_FILE = os.path.join(YV_DIR, "auto.json")
YV_AUTO_MIN = 20                    # (plays this year, at least)
YV_AUTO_TELL = 9                    # (o'clock on 1 December)
YV_AUTO_DAYS = 3                    # (1 to 3 December: a server off all that time makes none that year)
YV_AUTO_SHOW = 12 * 3600            # (told this long after: a phone off at 9 is still told when it's back)
_yva = {"lock": threading.RLock(), "running": False}


def fy_year_for(uid, y):
    """Someone's year y (None: this one), as /api/foryou/year gives it: also for the 1 December run."""
    lib = library()
    if not fy_ready():
        raise ApiError(503, "Reading the play history: a moment")
    try:
        y = int(y or datetime.now().year)
    except (TypeError, ValueError):
        raise ApiError(400, "Which year?") from None
    if not 1971 <= y <= datetime.now().year + 1:      # (audit 2026-12-11: ?y=0 or 1960 was a 500 - datetime refused it)
        raise ApiError(400, "Which year?")
    acc, owner = fy_accounts(uid), uid == OWNER
    d = fy.year(acc, y)
    d["years"] = fy.years(acc)
    d["topSongs"] = [{**public_track(lib.get(k), owner), "yearPlays": d["songPlays"][k]} for k in d["topSongs"] if lib.get(k)]
    del d["songPlays"]
    if d["first"]:
        t = lib.get(d["first"]["ratingKey"])
        d["first"] = {**public_track(t, owner), "at": d["first"]["at"]} if t else None
    return d


def fy_year_notice(uid, now=None):
    """December's "Your Year Is Ready" (static/foryou.js; 29 Dec 2026, the owner: not on every new device or sign-in,
    and only in December): by the server's date, December only; once a year per person, kept in prefs.json, and
    counted as told as soon as it's shown (not only once answered), so no other device asks again. {"show": False}
    otherwise, or when they've no plays this year (not counted then: they may have some later in the month)."""
    now = now or datetime.now()
    if now.month != 12:
        return {"show": False}
    d = fy_year_for(uid, now.year)
    if not d.get("plays") or not prefs.year_told(uid, now.year):
        return {"show": False}
    top = (d.get("topArtists") or [None])[0]
    return {"show": True, "year": now.year, "plays": d["plays"], "minutes": d.get("minutes") or 0,
            "topArtist": top.get("title") if isinstance(top, dict) else None}


def yv_auto_on():
    return auth.settings.get("yearVideosAuto") is not False


def _yva_state():
    """This year's run as kept (read from the file once; after that the copy here: notify_jobs asks often, and a
    file being read can't be replaced on Windows)."""
    with _yva["lock"]:
        if "st" not in _yva:
            try:
                with open(YV_AUTO_FILE, encoding="utf-8") as f:
                    st = json.load(f)
            except (OSError, ValueError):
                st = {}
            _yva["st"] = st if isinstance(st, dict) and isinstance(st.get("made"), dict) else {}
        return _yva["st"]


def _yva_save(st):
    with _yva["lock"]:
        _yva["st"] = st
        os.makedirs(YV_DIR, exist_ok=True)
        with open(YV_AUTO_FILE + ".tmp", "w", encoding="utf-8") as f:
            json.dump(st, f)
        for i in range(5):
            try:
                os.replace(YV_AUTO_FILE + ".tmp", YV_AUTO_FILE)
                return
            except PermissionError:             # (a virus scanner or backup holding it a moment)
                if i == 4:
                    raise
                time.sleep(0.2)


def yv_auto_people(y):
    """Who listened this year enough for a video: {uid: plays}, most first (the owner's own accounts as one)."""
    start, end = datetime(y, 1, 1).timestamp(), datetime(y + 1, 1, 1).timestamp()
    own = fy_accounts(OWNER)
    c = collections.Counter()
    for r in fy_plays.refresh() or []:
        if start <= r[0] < end and r[2]:
            c[OWNER if r[2] in own else "plex:" + r[2]] += 1
    return {u: n for u, n in c.most_common() if n >= YV_AUTO_MIN}


YV_AUTO_TRIES = 3                   # (audit 2026-12-11: one person's video tried this many times at most in the 1 December
YV_AUTO_AGAIN = 3600                # run, again on a later pass up to the 3rd, an hour after the last pass at the soonest)


def _yva_again(st, now):
    """Who of a finished 1 December run is to be tried again now: failed, tried fewer than YV_AUTO_TRIES times, and the
    last pass at least YV_AUTO_AGAIN ago."""
    if st.get("manual") or "endedAt" not in st or now < st["endedAt"] + YV_AUTO_AGAIN:
        return []
    tries = st.get("tries") or {}
    return [u for u in st.get("failed") or {} if tries.get(u, 1) < YV_AUTO_TRIES]


def yv_auto_start(y, tell_at, fresh=False, now=None):
    """Start (or carry on with) year y's run for everyone. tell_at: when they're told (0: as each is made).
    fresh: a new run even if this year's has been (Make Everyone's Now): marked "manual", so it is told apart from the
    1 December one (audit 2026-12-11): pressed before December it doesn't stand for that year's run, and one pressed
    after keeps "autoDone" (the year whose 1 December run has finished), so that run isn't made twice.
    A finished 1 December run with people who failed: those tried again (yv_auto_due says when), the rest kept."""
    with _yva["lock"]:
        if _yva["running"]:
            return False
        st = _yva_state()
        done = {"autoDone": st["autoDone"]} if st.get("autoDone") else {}
        if fresh:
            st = {"year": y, "manual": True, "startedAt": time.time(), "tellAt": tell_at, "todo": list(yv_auto_people(y)),
                  "made": {}, "failed": {}, **done}
        elif st.get("year") == y and "endedAt" not in st:
            pass                                # (carried on: the server stopped part way, or the library wasn't read)
        elif st.get("year") == y and not st.get("manual") and "endedAt" in st:
            again = _yva_again(st, now or time.time())
            if not again:
                return False
            st = {**st, "failed": {u: e for u, e in st["failed"].items() if u not in again}}
            st.pop("endedAt")
            print(f"Year videos ({y}): trying {len(again)} again", flush=True)
        else:
            st = {"year": y, "startedAt": time.time(), "tellAt": tell_at, "todo": list(yv_auto_people(y)), "made": {},
                  "failed": {}, **done}
        _yva_save(st)
        _yva["running"] = True
    threading.Thread(target=_yv_auto_run, args=(st,), daemon=True, name="yearvideo-auto").start()
    return True


def _yv_auto_run(st):
    y = st["year"]
    try:
        tries = st.setdefault("tries", {})
        for uid in st["todo"]:
            if uid in st["made"] or uid in st["failed"]:
                continue
            tries[uid] = tries.get(uid, 0) + 1
            try:
                try:
                    d = fy_year_for(uid, y)
                except ApiError as e:
                    if e.status == 503:
                        # (audit 2026-12-11: the library or the play history not read yet - just after a restart - is
                        # no one's failure: the run stops here unfinished and the next look carries on, once it's read)
                        tries[uid] -= 1
                        print(f"Year videos ({y}): waiting for the library ({e}); carried on at the next look", flush=True)
                        return
                    raise
                d.pop("years", None)
                kept = _yv_kept(uid, y)
                if kept and kept[0] == _yv_sig(d):
                    ok = True                   # (theirs is up to date already: told all the same)
                else:
                    job = yv_start(uid, d, told=False)
                    while job["state"] in ("waiting", "making"):
                        time.sleep(2)
                    ok = job["state"] == "ready"
                    if not ok:
                        st["failed"][uid] = job.get("error") or "Couldn't make the video"
            except Exception as e:  # noqa: BLE001
                traceback.print_exc()
                ok, st["failed"][uid] = False, str(e) or "Couldn't make the video"
            if ok:
                st["made"][uid] = time.time()
                st["failed"].pop(uid, None)
            _yva_save(st)
        st["endedAt"] = time.time()
        if not st.get("manual"):
            st["autoDone"] = y
        _yva_save(st)
        print(f"Year videos ({y}): {len(st['made'])} made, {len(st['failed'])} couldn't be", flush=True)
    except Exception:  # noqa: BLE001  (left unfinished: carried on at the next look)
        traceback.print_exc()
    finally:
        _yva["running"] = False


def yv_auto_due(now, st):
    """Whether this year's run should start (1 to 3 December, not done yet), carry on (the server stopped part way, or
    the library wasn't read yet), or try again those who failed (to the 3rd, YV_AUTO_TRIES each). Make Everyone's Now
    (a "manual" run) doesn't stand for the 1 December one, unless that has been already this year (autoDone)."""
    if not yv_auto_on():
        return False
    window = now.month == 12 and now.day <= YV_AUTO_DAYS
    if st.get("year") == now.year:
        if "endedAt" not in st:
            return True
        if not st.get("manual"):
            return window and bool(_yva_again(st, now.timestamp()))
        if st.get("autoDone") == now.year:
            return False
    return window


def yv_auto_tick(now):
    """One look of yv_auto_watch: start, carry on or try again this year's run when it's due, and only once the
    library and the play history are read (audit 2026-12-11: straight after a restart the plays are read from their
    file at once, the library a while later, and everyone left was failed for the year with "Library is still
    loading")."""
    if _yva["running"] or _lib["lib"] is None or not yv_auto_due(now, _yva_state()) or not fy_ready():
        return False
    tell = datetime(now.year, 12, 1, YV_AUTO_TELL).timestamp()
    return yv_auto_start(now.year, tell if tell > now.timestamp() else 0, now=now.timestamp())


def yv_auto_watch():
    """Every 10 minutes: on 1 December (to the 3rd), this year's run for everyone, once, if it's on."""
    while True:
        try:
            yv_auto_tick(datetime.now())
        except Exception:
            traceback.print_exc()
        time.sleep(600)


def yv_auto_jobs(uid, now):
    """Their "your year video is ready" from the 1 December run, from its told time for YV_AUTO_SHOW: [(id, y, at)]."""
    st = _yva_state()
    made = st.get("made", {}).get(uid)
    if not made:
        return []
    at = max(made, st.get("tellAt") or 0)
    return [(f"yv:{st['year']}:auto", st["year"], int(at))] if at <= now < at + YV_AUTO_SHOW else []


def fy_accounts(uid):
    """The Plex accounts someone's plays are by (the owner's is 1)."""
    if uid == OWNER:
        return {"1", str(auth.settings.get("ownerPlexId") or "1")}
    return {uid[5:]} if uid and uid.startswith("plex:") else set()


def _fy_warm():
    """Once the library's read: the plays too, so the first look at Made for You needn't wait."""
    while _lib["lib"] is None:
        time.sleep(5)
    fy_touch()


def link_info(kind, key):
    """A share link's preview: {"title", "desc", "thumb": Plex's cover path or None}, or None."""
    b = browser()
    if kind == "artist":
        a = b.artist_by_key.get(key)
        return a and {"title": a["title"], "desc": "Artist", "thumb": a.get("thumb")}
    if kind == "album":
        a = b.albums.get(key)
        return a and {"title": a["title"], "desc": " · ".join(x for x in ("Album", a.get("artist"), str(a.get("year") or "")) if x),
                      "thumb": a.get("thumb")}
    t = library().get(key)
    if not t:
        return None
    al = b.albums.get(str(t.get("albumKey") or "")) or {}
    return {"title": t["title"], "desc": " · ".join(x for x in ("Song", t.get("artist"), t.get("album")) if x), "thumb": al.get("thumb")}


def tidal_link(kind, key):
    """A library song, album or artist's tidal.com link, or None when Tidal hasn't got it (or
    which one isn't clear). Kept a day."""
    return _td_kept_or(("link", kind, key), 86400, lambda: _tidal_link(kind, key))


def _tidal_link(kind, key):
    b = browser()
    if kind == "artist":                    # (as its page finds it: by name)
        art = b.artist_by_key.get(key)
        if not art:
            raise ApiError(404, "That artist isn't in the library")
        a = _tidal_lib_artist(key, art["title"])
        return f"https://tidal.com/browse/artist/{a['id']}" if a else None
    if kind == "album":                     # by its title and artist; the edition with as many songs, then the same year
        al = b.albums.get(key)
        if not al:
            raise ApiError(404, "That album isn't in the library")
        who = videos.key(primary_artist(al["artist"]))
        found = _tidal_ask("search", "search_all", f"{primary_artist(al['artist'])} {core(al['title'])}")["albums"]
        same = [x for x in found if core(x["title"]) == core(al["title"]) and who and who in videos.key(x["artist"])]
        n, year = len(b.tracks_by_album.get(key, [])), str(al.get("year") or "")
        same.sort(key=lambda x: (x["tracks"] != n, str(x["year"]) != year, bool(x.get("atmos"))))
        return f"https://tidal.com/browse/album/{same[0]['id']}" if same else None
    t = library().get(key)                  # a song: as the Tidal backup matched it, else matched the same way (not saved there)
    if not t:
        raise ApiError(404, "That song isn't in the library")
    svc = SERVICES["tidal"]
    if not svc.signed_in():
        raise ApiError(400, "Sign in to Tidal first (Tidal Integration page)")
    m = (svc.backup.state["matches"].get(key) if svc.backup else None) or {}
    tid = m.get("id") if m.get("status") in ("auto", "manual") else None
    if not tid:
        try:
            r = tidal.find(svc.connect(), t)
        except tidal.TidalError as e:
            raise ApiError(502, f"Tidal search: {e}")
        tid = r["id"] if r["status"] == "auto" else None
    return f"https://tidal.com/browse/track/{tid}" if tid else None


def _tidal_artist_for_lib(artist_rk, name):
    """Tidal's artist for a library artist, for their videos (16 Dec 2026, after "Rocket" brought another band's):
    of Tidal's artists with exactly that name, the one whose albums and top songs share the most titles with the
    library's of theirs. (artist, note): several of that name and none sharing any, none is guessed at."""
    found = _tidal_ask("artist search", "search_artists", name)
    k = videos.key(name)
    bare = lambda s: s[3:] if s.startswith("the") else s
    cands = [x for x in found if videos.key(x["name"]) == k] or [x for x in found if bare(videos.key(x["name"])) == bare(k)]
    cands = cands[:4]
    if len(cands) <= 1:
        return (cands[0] if cands else None), None
    b = browser()
    known = {ytmfind.song_key(t) for t in [a.get("title") or "" for a in b.albums_by_artist.get(artist_rk, [])]
             + [t.get("title") or "" for t in artist_songs(artist_rk, name)]} - {""}
    scored = []
    for c in cands:
        d = _td_kept_or(("artist", c["id"]), 6 * 3600, lambda c=c: _tidal_ask("artist", "artist", c["id"])) or {}
        theirs = {ytmfind.song_key(x.get("title")) for x in (d.get("albums") or []) + (d.get("top") or [])} - {""}
        scored.append((len(theirs & known), c))
    best = max(scored, key=lambda x: x[0])               # (the first of equals: Tidal's best match)
    if best[0]:
        return best[1], None
    return None, f"Tidal has {len(cands)} artists called {name}, and none of them has a song or album you have, so none was guessed at"


def tidal_videos_artist(px, artist_rk):
    """A library artist's videos on Tidal: {"artist": {"id", "name", "library"}, "videos": [...]}."""
    art = browser().artist_by_key.get(artist_rk)
    if not art:
        raise ApiError(404, "That artist isn't in the library")
    name = art["title"]
    a, note = _tidal_artist_for_lib(artist_rk, name)
    if not a:
        raise ApiError(404, note or f"Tidal hasn't got {name}")
    vids = _tidal_ask("videos", "artist_videos", a["id"]) or []
    have = artist_videos(px, artist_rk)["videos"]
    return {"artist": {"id": a["id"], "name": a["name"], "library": name},
            "videos": _tidal_video_marks(vids, name, have, artist_songs(artist_rk, name)), "mvPlace": mv_place()}


def tidal_videos_tidal(aid):
    """A Tidal artist's videos by their Tidal id: Download All Videos on their Tidal page, for an artist the library
    hasn't got (one it has goes by the library's artist, tidal_videos_artist, as their library page does). 30 Dec 2026.
    Nothing of theirs is had, so what's marked is only what's already on its way."""
    a = _td_kept_or(("artist", aid), 6 * 3600, lambda: _tidal_ask("artist", "artist", aid))
    if not a:
        _td_kept.pop(("artist", aid), None)
        raise ApiError(404, "Tidal hasn't got that artist")
    name = a.get("name") or ""
    vids = _tidal_ask("videos", "artist_videos", aid) or []
    return {"artist": {"id": aid, "name": name, "library": None}, "videos": _tidal_video_marks(vids, name, [], []),
            "mvPlace": mv_place()}


def tidal_videos_track(px, rk):
    """A library song's videos on Tidal (Tidal's search for it: the ones of this song by
    this artist): {"track": {...}, "videos": [...], "have": n}."""
    t = library().get(rk)
    if not t:
        raise ApiError(404, "That song isn't in the library (refresh the page)")
    art_rk = str(t.get("artistKey") or "") or _artist_rk(t.get("albumArtist") or t.get("artist"))
    name = (browser().artist_by_key.get(art_rk) or {}).get("title") or primary_artist(t.get("artist") or "")
    who = primary_artist(t.get("artist") or name)
    vids = _tidal_ask("search", "search_videos", f"{who} {re.sub(r'[(\[].*', '', t['title']).strip()}")
    want, ak = videos.song_key(t["title"]), videos.key(who)
    vids = [v for v in vids if want in (videos.video_keys(v["title"], name) or [videos.song_key(v["title"])])
            and (ak in videos.key(v["artist"]) or videos.key(name) in videos.key(v["artist"]))]
    mine = artist_videos(px, art_rk) if art_rk else {"videos": [], "tracks": {}}
    have = [v for v in mine["videos"] if v["ratingKey"] in mine["tracks"].get(rk, [])]
    return {"track": {"ratingKey": rk, "title": t["title"], "artist": name, "album": t.get("album"),
                      "year": t.get("year")},
            "videos": _tidal_video_marks(vids, name, have, [t]), "have": len(have), "mvPlace": mv_place()}


def mv_found(v):
    return {"path": v["path"], "name": os.path.basename(v["path"]), "size": v["size"], "artist": v["meta"]["artist"],
            "title": v["meta"]["title"], "album": v["meta"].get("album"), "have": v["have"],
            "expected": bool(v["meta"].get("tidal")), "failed": v["failed"]}


def mv_scan_start():
    """Look through the whole music folder for videos (in the background: it takes a while)."""
    with _start_lock:               # (two clicks at once start one scan)
        if _mv_scan["running"]:
            return
        _mv_scan.update(running=True, error=None)

    def run():
        try:
            _mv_scan["found"] = [mv_found(v) for v in mover().found(full=True)]
            _mv_scan["at"] = time.time()
        except (mvmove.MoveError, ApiError, OSError) as e:
            _mv_scan["error"] = str(e)
        finally:
            _mv_scan["running"] = False
    threading.Thread(target=run, daemon=True).start()


def mv_status():
    try:
        mv_locate()
        problem = None
    except (mvmove.MoveError, ApiError) as e:
        problem = str(e)
    return {**mover().status(), "problem": problem, "ffmpeg": bool(mvmove.tool("ffmpeg")), "mvPlace": mv_place(),
            "scan": {k: _mv_scan[k] for k in ("running", "at", "found", "error")}}


# ---- Dolby Atmos songs (Tidarr's, with tiddl's atmos_filter "allow") made stereo FLAC: atmosconv.py
_atmos = None
_atmos_run = {"running": False, "at": None, "result": None, "error": None}


def atmos_locate():
    """[(Plex music section key, its folder)], as this PC sees them."""
    folders = music_folders()
    out = [(f["key"], f["path"]) for f in folders if f["seen"] and f["write"]]      # (a network folder too: netfs.py)
    if not out:
        raise atmosconv.ConvError(folder_trouble(
            "StormAmp can't see Plex's music folder from here, and making songs stereo changes the files in it. Playing them "
            "isn't affected. Find the folder in Settings › Folders › Network Folder", folders))
    return out


def atmos_on():
    return auth.settings.get("atmosStereo") is not False        # (on unless turned off)


def atmos_loud():
    """How loud the stereo copies are made (atmosconv.LOUD_MODES): "match" (as loud as stereo releases, with a
    limiter) unless the owner chose otherwise (4 Dec 2026)."""
    v = auth.settings.get("atmosLoud")
    return v if v in atmosconv.LOUD_MODES else "match"


# ---------------------------------------------------------------- YouTube Music: search and downloads
# (2026-11-28) "On YouTube Music" in the library's search (ytmfind.py: searched signed out), a preview in
# YouTube's own player (the page), and downloads with yt-dlp into the music folder (ytdl.py), as Tidarr's land.
_ytm_find = ytmfind.Finder()
_ytdl_tools = ytdl.Tools(os.path.join(DATA, "tools"))
_ytdl = None
_ytdl_vers = {}         # exe -> (mtime, version), so the page asking doesn't run them each time
_ytdl_install = {"error": None}


def ytdl_settings():
    s = auth.settings.get("ytdl") if isinstance(auth.settings.get("ytdl"), dict) else {}
    return {"format": s.get("format") if s.get("format") in ytdl.FORMATS else "original",
            "channel": s.get("channel") if s.get("channel") in ytdl.CHANNELS else "nightly",
            "folder": s.get("folder") if isinstance(s.get("folder"), str) else None,
            # (music videos' quality, 16 Dec 2026: ytvideo.QUALITIES, H.264 up to 1080p by default for the TVs)
            "video": s.get("video") if s.get("video") in ytvideo.QUALITIES else "h264"}


def ytdl_save(b):
    if not isinstance(b, dict):
        raise ApiError(400, "Expected the settings")
    s = ytdl_settings()
    if "format" in b:
        if b["format"] not in ytdl.FORMATS:
            raise ApiError(400, "The format must be original or flac")
        s["format"] = b["format"]
    if "channel" in b:
        if b["channel"] not in ytdl.CHANNELS:
            raise ApiError(400, "The channel must be nightly or stable")
        s["channel"] = b["channel"]
    if "video" in b:
        if b["video"] not in ytvideo.QUALITIES:
            raise ApiError(400, "The video quality must be h264, h264-720 or best")
        s["video"] = b["video"]
    if "folder" in b:
        f = b["folder"]
        if f is not None and f not in [x["path"] for x in music_folders() if x["ok"]]:
            raise ApiError(400, "That isn't one of Plex's music folders")
        s["folder"] = f
    auth.save_setting("ytdl", s)


# The spare Google account downloads may use when YouTube refuses without one (30 Dec 2026, the owner's ask;
# ytdl.Login): settings.json "ytdlLogin" {"session": DPAPI, "user": {"name", "handle"}, "at", "problem", "ended"}.
# Never the account the playlists sync with, and never sent back, printed or logged.
_ytdl_login_lock = threading.Lock()


def ytdl_login_cfg():
    c = auth.settings.get("ytdlLogin")
    return c if isinstance(c, dict) and c.get("session") else {}


def ytdl_login_load():
    c = ytdl_login_cfg()
    if not c or c.get("ended"):
        return None
    try:
        return {"cookie": dpapi.unprotect(c["session"]), "at": c.get("at")}
    except Exception as e:                      # noqa: BLE001 (another PC's, or damaged: as if there were none)
        print(f"YouTube Music downloads: the spare account's sign-in couldn't be read ({type(e).__name__})", flush=True)
        return None


def _ytdl_login_change(at, **k):
    """Changes to the sign-in made at `at`: nothing if it's been replaced or forgotten since."""
    with _ytdl_login_lock:
        c = ytdl_login_cfg()
        if c and c.get("at") == at and any(c.get(x) != v for x, v in k.items()):
            auth.save_setting("ytdlLogin", {**c, **k})


def ytdl_login_trouble(text, at):
    _ytdl_login_change(at, problem=text, ended=bool(text and "has ended" in text))


def ytdl_login_save(b):
    """The spare account's sign-in, copied from a browser (the page's tdCookieFrom), checked with YouTube Music and
    kept; {"forget": true} takes it off."""
    if b.get("forget") is True:
        with _ytdl_login_lock:
            auth.save_setting("ytdlLogin", None)
        return
    cookie = b.get("cookie") if isinstance(b.get("cookie"), str) else ""
    cookie = ytmusic.only_needed(cookie.strip())
    if any(not ytmusic.cookies_of(cookie).get(n) for n in ("SAPISID", "__Secure-3PAPISID")):
        raise ApiError(400, "That isn't a signed-in YouTube Music page's. Check the spare account is signed in there, then copy it again")
    if str(b.get("authuser") or "0") != "0" or b.get("pageid"):
        raise ApiError(400, "That was copied with more than one account signed in. Use a private window with only the spare account signed in, then copy it again")
    if (why := ytmusic.available()):
        raise ApiError(400, why)
    try:
        who = ytmusic.YTMusic(session=ytmusic.session_headers(cookie)).session_me()
    except tidal.TidalError as e:
        raise ApiError(400, "YouTube Music treated that sign-in as signed out. Copy it again from a new private window"
                       if e.status == 401 else f"YouTube Music didn't take that sign-in: {e}") from None
    except Exception as e:                      # noqa: BLE001 (ytmusicapi has its own complaints about a cookie)
        raise ApiError(400, f"YouTube Music didn't take that sign-in ({type(e).__name__})") from None
    if not (who.get("name") or who.get("handle")):
        raise ApiError(400, "That sign-in isn't signed in to YouTube Music")
    main = SERVICES["ytm"].cfg().get("sessionUser")
    main = main if isinstance(main, dict) else {}
    # (by its handle, which is one account's alone; by name only where either has no handle)
    k = "handle" if who.get("handle") and main.get("handle") else "name"
    if who.get(k) and who[k] == main.get(k):
        raise ApiError(400, "That's the account StormAmp syncs your playlists with. Downloads can get an account banned, so use a spare one")
    with _ytdl_login_lock:
        auth.save_setting("ytdlLogin", {"session": dpapi.protect(cookie), "user": who, "at": time.time(),
                                        "problem": None, "ended": False})
    print("YouTube Music downloads: a spare account's sign-in was added", flush=True)


def ytdl_login_status():
    c = ytdl_login_cfg()
    u = c.get("user") if isinstance(c.get("user"), dict) else {}
    return {"on": bool(c), "user": u.get("handle") or u.get("name") or "", "at": c.get("at"), "problem": c.get("problem")}


def ytdl_root():
    """The music folder downloads go in: the one chosen, else Plex's first that's reachable from here."""
    folders = [f for f in music_folders() if f["ok"]]
    if not folders:
        raise ytdl.DownloadError(folder_trouble("Plex's music folder isn't reachable from here: find it in Settings › Folders › Network Folder"), 409)
    want = ytdl_settings()["folder"]
    return next((f for f in folders if want and os.path.normcase(f["path"]) == os.path.normcase(want)), folders[0])["path"]


def ytdl_refresh(path):
    """Have Plex look at a new download's folder now (rather than at its next scan)."""
    for f in music_folders():
        if f["ok"] and os.path.normcase(path).startswith(os.path.normcase(f["path"].rstrip("\\/")) + os.sep):
            owner_plex().scan_folder(f["key"], plex_path(os.path.dirname(path)))
            return


# (18 Dec 2026) Ripping CDs in the Windows app (ripcd.py): the disc looked up, its cover, and each ripped track (a FLAC
# the app made) put into one of Plex's music folders or made into another format for a folder on their PC
_rip_covers = collections.OrderedDict()     # (release, group) -> ((bytes, mime) or None, good until or None): the last few
RIP_WORK = os.path.join(DATA, "rip-work")
RIP_DISCS = os.path.join(DATA, "rip-discs.json")       # (the discs ripped into the library before: ripcd.remember)


RIP_COVER_RETRY = 120       # (s: a cover that couldn't be asked for isn't asked for again within this)
RIP_STALE = 3600            # (s: a rip-work file older than this at start-up is a stopped upload's)
RIP_LET_GO = 120            # (s: the most a refused track is read off the connection for, so its answer arrives)


# (28 Dec 2026) a cover of the person's own, chosen in the panel: kept here (never on disk) for the app to put in the
# files and for the album's folder; only for the person who sent it
_rip_own = collections.OrderedDict()        # token -> (uid, bytes, mime)
_rip_own_lock = threading.Lock()
RIP_OWN_EACH, RIP_OWN_ALL = 4, 24


# (28 Dec 2026) the tracks ripped into the library lately: what was put where, by whom and how it was left. The app is
# given the token, and may send a better read of that track to take its place: that file only, and only untouched
_rip_put = collections.OrderedDict()        # token -> (uid, path, ripcd.stamp)
_rip_put_lock = threading.Lock()
RIP_PUT_ALL = 500


def rip_put_add(uid, dest):
    token = secrets.token_hex(16)
    with _rip_put_lock:
        _rip_put[token] = (uid, dest, ripcd.stamp(dest))
        while len(_rip_put) > RIP_PUT_ALL:
            _rip_put.popitem(last=False)
    return token


def rip_put_of(uid, token, dest):
    """The file as that rip left it, to be replaced; anything that isn't theirs, or isn't that place, is refused."""
    with _rip_put_lock:
        got = _rip_put.get(token)
    if not got or got[0] != uid or got[1] != dest or not got[2]:
        raise ripcd.RipError("The server can't tell any more that this file is from that rip, so it was left: delete it, then rip the track again", 409)
    return got[2]


def rip_own_add(uid, b64):
    data, mime = ripcd.own_cover(b64)
    token = secrets.token_hex(16)
    with _rip_own_lock:
        _rip_own[token] = (uid, data, mime)
        mine = [k for k, v in _rip_own.items() if v[0] == uid]
        for k in mine[:-RIP_OWN_EACH]:
            del _rip_own[k]
        while len(_rip_own) > RIP_OWN_ALL:
            _rip_own.popitem(last=False)
    return token


def rip_own_get(uid, token):
    """(bytes, mime), or None: gone (the server restarted, or later ones came), or somebody else's."""
    with _rip_own_lock:
        got = _rip_own.get(token) if ripcd.OWN_COVER.fullmatch(token or "") else None
    return got[1:] if got and got[0] == uid else None


def rip_cover(release, group):
    """(bytes, mime) or None, the last few kept. A cover the Cover Art Archive couldn't be asked for (a timeout, an
    error of its own) is only "none" for RIP_COVER_RETRY seconds, then asked for again (audit 18 Dec: it was kept
    as "no cover" till eight other releases had been asked for, so every track of that rip went without)."""
    k = (release or "", group or "")
    hit = _rip_covers.get(k)
    if hit and (hit[1] is None or time.time() < hit[1]):
        return hit[0]
    problems = []
    got = ripcd.cover(release, group, problems=problems)
    if problems and not got:
        print(f"Rip CD: the cover couldn't be asked for ({'; '.join(problems)[:200]}): asked again in a while", flush=True)
    _rip_covers[k] = (got, time.time() + RIP_COVER_RETRY if problems and not got else None)
    _rip_covers.move_to_end(k)
    while len(_rip_covers) > 8:
        _rip_covers.popitem(last=False)
    return got


def rip_sweep(now=None):
    """(audit 18 Dec) At start-up: what a stopped upload or conversion left in rip-work (up to 1 GB a track; the
    request's own tidying never ran when the server stopped under it). Only that folder's own files, named as
    _rip_body names them (rip-...), and only ones older than RIP_STALE. Returns how many went."""
    now, gone = now or time.time(), 0
    try:
        with os.scandir(RIP_WORK) as it:
            old = [e.path for e in it if e.name.startswith("rip-") and e.is_file(follow_symlinks=False)
                   and now - e.stat(follow_symlinks=False).st_mtime > RIP_STALE]
    except OSError:
        return 0
    for p in old:
        try:
            os.remove(p)
            gone += 1
        except OSError:
            pass
    if gone:
        print(f"Rip CD: {gone} unfinished upload{'' if gone == 1 else 's'} cleared from rip-work", flush=True)
    return gone


def rip_folders(owner):
    """Plex's music folders a rip can go in, by number (the order music_folders gives): the owner sees where each
    is, everyone else its library's name and the folder's own."""
    out = []
    for i, f in enumerate(music_folders()):
        if f["ok"]:
            out.append({"id": i, "name": f["path"] if owner else f"{f['name']} › {os.path.basename(f['path'].rstrip(chr(92) + '/')) or f['name']}"})
    return out


def rip_root(i):
    folders = music_folders()
    if not isinstance(i, int) or not 0 <= i < len(folders) or not folders[i]["ok"]:
        raise ripcd.RipError("That music folder isn't reachable from here: choose another", 409)
    return folders[i]["path"]


_rip_ar = collections.OrderedDict()         # an AccurateRip entry's path -> what it said: the last few, not asked twice


def rip_accuraterip(tracks, id1, id2, cddb):
    """The disc's AccurateRip entry (ripcd.accuraterip), the last few kept: the panel asks before the rip, the app again."""
    path = ripcd.ar_path(tracks, id1, id2, cddb)
    if path in _rip_ar:
        return _rip_ar[path]
    got = ripcd.accuraterip(tracks, id1, id2, cddb)
    _rip_ar[path] = got
    while len(_rip_ar) > 8:
        _rip_ar.popitem(last=False)
    return got


def rip_owned(artist, album):
    """Does the library have this album already, by the strict release match New Releases uses (tidal._release_key:
    live, remix, deluxe... and a collaboration stay releases of their own)?"""
    artist, album = str(artist or "").strip(), str(album or "").strip()
    if not artist or not album:
        return False
    albums, _songs = _lib_release_keys()
    return any(tidal._release_key(album, a) in albums for a in {artist, artist.split(",")[0].strip()} if a)


def ytdl_job():
    if _ytdl is None:
        raise ApiError(503, "Starting up: try again in a moment")
    return _ytdl


# (16 Dec 2026) YouTube Music's music videos, downloaded with yt-dlp into Plex's music videos folder as Tidal's are
# filed (ytvideo.py): one, from the search or a song's menu, or all of an artist's at once (Download All Videos)
_ytv = None


def ytv_job():
    if _ytv is None:
        raise ApiError(503, "Starting up: try again in a moment")
    return _ytv


def ytv_song_title(artist, title):
    info = mv_song_info(artist, title)
    return info.get("title") if info else None


def ytv_song_titles():
    """A song-title lookup for one list of videos (ytvideo's mark and request: audit 18 Dec), which gathers each
    artist's songs once however many of their videos it's asked about. The same answers as ytv_song_title."""
    memo = {}

    def look(artist, title):
        info = mv_song_info(artist, title, memo)
        return info.get("title") if info else None
    return look


def ytv_marked(vids):
    """Videos marked for the page (ytvideo.VideoDownloader.mark): {"videos", "problem"}. No music videos folder here:
    the videos unmarked, and why."""
    try:
        return {"videos": ytv_job().mark(vids), "problem": None, "mvPlace": mv_place()}
    except ytdl.DownloadError as e:
        return {"videos": vids, "problem": str(e), "mvPlace": mv_place()}


def _lib_titles(rk, name):
    """(albums, songs): the titles the library has of an artist's, to tell YouTube Music's artists of one name apart."""
    return ([a.get("title") or "" for a in browser().albums_by_artist.get(rk, [])],
            [t.get("title") or "" for t in artist_songs(rk, name)])


def ytm_lib_artist(rk, name):
    """What YouTube Music has of a library artist's, from their own page there (ytmfind.artist_page)."""
    albums, songs = _lib_titles(rk, name)
    return _ytm_find.artist_page(name, albums + songs, albums)


def ytv_artist(name, library=None, artist_rk=None, channel=None):
    """Every music video YouTube Music lists for an artist, marked: {"artist": {"name", "library"}, "videos", "problem"}.
    A library artist's songs and albums tell YouTube Music's artists of the same name apart (ytmfind.artist_videos)."""
    rk = artist_rk or (_artist_rk(name) if library else None)
    d = _ytm_find.artist_videos(name, sum(_lib_titles(rk, name), []) if rk else [], channel=channel)
    out = {"artist": {"name": d["name"], "library": library}, **ytv_marked(d["videos"])}
    if d.get("note"):
        out["problem"] = "; ".join(x for x in (out.get("problem"), d["note"]) if x)
    return out


def ytv_song(artist, title):
    """YouTube Music's videos of a song by an artist (one of its search's songs: its ⋮ menu), the same song only, marked."""
    artist, title = str(artist or "").strip()[:200], str(title or "").strip()[:300]
    if not artist or not title:
        raise ApiError(400, "Expected the song's artist and title")
    vids = [v for v in _ytm_find.song_videos(artist, re.sub(r"\s*[(\[].*", "", title).strip() or title)
            if ytvideo.same_song(ytvideo.clean_title(v["title"], artist), title, artist)]
    vids.sort(key=lambda v: not v.get("official"))
    return {"track": {"title": title, "artist": artist}, **ytv_marked(vids)}


def ytv_track(rk):
    """YouTube Music's videos of a library song (the same song, strictly: ytvideo.same_song), marked."""
    t = library().get(rk)
    if not t:
        raise ApiError(404, "That song isn't in the library (refresh the page)")
    art_rk = str(t.get("artistKey") or "") or _artist_rk(t.get("albumArtist") or t.get("artist"))
    name = (browser().artist_by_key.get(art_rk) or {}).get("title") or primary_artist(t.get("artist") or "")
    vids = [v for v in _ytm_find.song_videos(name, re.sub(r"\s*[(\[].*", "", t["title"]).strip() or t["title"])
            if ytvideo.same_song(ytvideo.clean_title(v["title"], name), t["title"], name)]
    vids.sort(key=lambda v: not v.get("official"))
    return {"track": {"ratingKey": rk, "title": t["title"], "artist": name}, **ytv_marked(vids)}


def _ytdl_version(exe):
    if not exe:
        return None
    try:
        mt = os.path.getmtime(exe)
    except OSError:
        return None
    hit = _ytdl_vers.get(exe)
    if not hit or hit[0] != mt:
        hit = _ytdl_vers[exe] = (mt, _ytdl_tools.version(exe))
    return hit[1]


def ytdl_status():
    return {"ytdlp": _ytdl_version(_ytdl_tools.ytdlp()), "deno": _ytdl_version(_ytdl_tools.deno()),
            "installing": _ytdl_tools.busy, "installError": _ytdl_install.get("error"),
            "ffmpeg": bool(mvmove.tool("ffmpeg")), "settings": ytdl_settings(), "mvPlace": mv_place(), "login": ytdl_login_status(),
            "folders": [{"path": f["path"], "name": f["name"]} for f in music_folders() if f["ok"]],
            **(_ytdl.status() if _ytdl else {}),
            "videos": ({"queue": len(_ytv.queue), "recent": _ytv.status()["recent"]} if _ytv else None)}


def ytdl_install(which):
    """Fetch yt-dlp or Deno (or both, "all") in the background; the page asks how it's going."""
    if _ytdl_tools.busy:
        raise ApiError(409, "Already installing: wait for it to finish")
    todo = ["ytdlp", "deno"] if which == "all" else [which]
    if not all(w in ("ytdlp", "deno") for w in todo):
        raise ApiError(400, "Not one of the tools")

    def go():
        _ytdl_install["error"] = None
        try:
            for w in todo:
                try:
                    print(f"YouTube Music downloads: installing {w}", flush=True)
                    _ytdl_tools.install(w)
                    print(f"YouTube Music downloads: {w} installed", flush=True)
                except Exception as e:
                    _ytdl_install["error"] = f"{'yt-dlp' if w == 'ytdlp' else 'Deno'}: {e}"
                    print(f"YouTube Music downloads: installing {w} failed: {e!r}", flush=True)
                    return
        finally:
            _ytdl_tools.busy = None
    _ytdl_tools.busy = todo[0]          # (said at once, before the thread has started)
    threading.Thread(target=go, name="ytdl-install", daemon=True).start()


def ytm_artist_mark(a, titles=None, alone=True):
    """A YouTube Music artist marked with the library's own of that name ("inLibrary" their ratingKey, "libTitle"), as
    tidal_artist_mark - but several there can share a name, so only the one that's theirs: the page the library's artist
    was found to have (ytmfind.artist_page), else one with a song or album you have (`titles`: their page's), else, not
    known yet, the only one of the name listed (`alone`)."""
    mine = _lib_artist_keys().get(videos.key(a.get("name") or ""))
    if mine:
        home = _ytm_find.home_of(mine["title"])
        if home:
            ok = home == a["id"]
        elif titles is None:
            ok = alone
        else:
            ok = bool({ytmfind.song_key(t) for t in sum(_lib_titles(mine["key"], mine["title"]), [])}
                      & {ytmfind.song_key(t) for t in titles} - {""})
        mine = mine if ok else None
    return {**a, "inLibrary": mine["key"] if mine else None, **({"libTitle": mine["title"]} if mine else {})}


def ytm_artists_marked(arts):
    """A search's artists, marked (ytm_artist_mark)."""
    names = [ytmfind.artist_key(a["name"]) for a in arts]
    return [ytm_artist_mark(a, alone=names.count(n) == 1) for a, n in zip(arts, names)]


def ytm_profile(cid, owner):
    """A YouTube Music artist's page (ytmfind.profile), its songs, albums and videos marked with what the library has."""
    d = ytm_find_marked(_ytm_find.profile(cid), owner)
    v = ytv_marked([dict(x) for x in d["videos"]])
    return ytm_artist_mark({**d, "videos": v["videos"]}, [x["title"] for x in [*d["songs"], *d["albums"]]])


def ytm_within(cid, q, owner):
    """One YouTube Music artist's own songs, albums and videos for q (ytmfind.within), marked."""
    d = ytm_find_marked(_ytm_find.within(cid, q), owner)
    return {**d, "videos": ytv_marked([dict(x) for x in d["videos"]])["videos"]}


YTM_INCOMPLETE_LOOK = 12     # (albums you have whose songs are counted on YouTube Music: each one asked, kept after)


def ytm_incomplete(d):
    """A library artist's albums on YouTube Music (ytm_find_marked's), those you have marked "incomplete" with
    "libTracks" and "of" where your copy has fewer songs than YouTube Music's (2026-12-09, the user: the artist page
    should show incomplete albums, as On Tidal does). Their songs are read from YouTube Music (ytmfind.album, kept);
    one it doesn't answer for isn't marked."""
    n = _lib_album_counts()
    for a in [a for a in d.get("albums") or [] if a.get("inLibrary")][:YTM_INCOMPLETE_LOOK]:
        got = n.get(str(a["inLibrary"]))
        try:
            of = len(_ytm_find.album(a["id"]).get("tracks") or [])
        except Exception:
            continue
        if got and of and got < of:
            a.update(incomplete=True, libTracks=got, of=of)
    return d


def ytm_find_marked(d, owner):
    """YouTube Music's songs and albums as the page shows them, each marked if the library has it
    (as Tidal's: _tidal_marked)."""
    lib = library()
    mine = _lib_album_keys()
    key = "tracks" if "tracks" in d else "songs"
    songs = []
    for t in d.get(key) or []:
        probe = {"title": t["title"], "artist": t["artist"], "album": t["album"], "duration": t["duration"]}
        rk = in_library(lib, probe)
        if rk and not _credits_agree(lib.get(rk), probe):
            rk = None
        songs.append({**t, "inLibrary": rk, "lib": public_track(lib.get(rk), owner) if rk else None})
    out = {**d, key: songs}
    if "albums" in d:
        out["albums"] = []
        for a in d["albums"]:
            got = mine.get((album_core(a["title"]), primary_artist(a["artist"]), tidal.credited(a["title"], a["artist"])))
            out["albums"].append({**a, "inLibrary": got["key"] if got else None})
    return out


# Tidarr's own Dolby Atmos setting (tiddl's atmos_filter): asked now and then, in the background
_tdr_atmos = {"filter": None, "at": 0, "asking": False}


def tidarr_atmos(fresh=False):
    """"none", "allow", "only" or None (not known: no Tidarr, an older one, or not asked yet)."""
    if not tidarr_cfg().get("key"):
        return None
    if (fresh or time.time() - _tdr_atmos["at"] > 600) and not _tdr_atmos["asking"]:
        _tdr_atmos["asking"] = True

        def ask():
            try:
                _tdr_atmos["filter"] = tidarr_client().atmos_filter()
            except (tidarr.TidarrError, ApiError):
                pass                            # (as it was: asked again later)
            finally:
                _tdr_atmos.update(at=time.time(), asking=False)
        threading.Thread(target=ask, daemon=True).start()
    return _tdr_atmos["filter"]


def atmos_info():
    """For the pages: whether Tidarr gets Dolby Atmos editions, and whether they're made stereo here."""
    return {"tidarr": tidarr_atmos(), "stereo": atmos_on()}


def atmos_status():
    if _atmos is None:
        raise ApiError(503, "Starting up: try again in a moment")
    try:
        atmos_locate()
        problem = None
    except (atmosconv.ConvError, ApiError, PlexError, OSError) as e:
        problem = str(e)
    return {**_atmos.status(), "on": atmos_on(), "problem": problem, "ffmpeg": bool(mvmove.tool("ffmpeg")),
            "run": dict(_atmos_run)}


def atmos_put_back(held):
    """An Atmos original kept in .atmos-originals, back in its album in place of its stereo copy (the owner's)."""
    if _atmos is None:
        raise ApiError(503, "Starting up: try again in a moment")
    try:
        _atmos.put_back(str(held or ""))
    except (atmosconv.ConvError, netfs.NetError) as e:
        raise ApiError(409, str(e))


def atmos_run_start():
    """Convert Now: the whole music folder, in the background (Atmos songs from before too)."""
    if _atmos is None:
        raise ApiError(503, "Starting up: try again in a moment")
    with _start_lock:               # (two clicks at once start one run)
        if _atmos_run["running"]:
            return
        _atmos_run.update(running=True, error=None)

    def go():
        try:
            r = _atmos.run(full=True)
            _atmos_run.update(result={"done": len(r["done"]), "failed": len(r["failed"]), "waiting": r["waiting"]}, error=r["cut"])
        except Exception as e:
            _atmos_run.update(result=None, error=str(e))
        finally:
            _atmos_run.update(running=False, at=time.time())
    threading.Thread(target=go, daemon=True).start()


def mv_move(paths):
    """Move these (found by a scan), whether or not the artist has their video already: in
    the background (each is made an .mp4 and checked), what's left showing in the scan's list."""
    if not isinstance(paths, list) or not paths:
        raise ApiError(400, "Nothing to move")
    try:
        mv_locate()
    except mvmove.MoveError as e:
        raise ApiError(400, str(e))
    paths = [str(p) for p in paths[:500]]

    def run():
        try:
            r = mover().run(paths=paths)
        except (mvmove.MoveError, ApiError) as e:
            _mv_scan["error"] = str(e)
            return
        moved, failed = {x["from"] for x in r["moved"]}, {x["path"]: x["error"] for x in r["failed"]}
        if _mv_scan["found"] is not None:
            _mv_scan["found"] = [{**x, "failed": failed.get(x["path"], x["failed"])}
                                 for x in _mv_scan["found"] if x["path"] not in moved]
    threading.Thread(target=run, daemon=True).start()
    return {"started": len(paths)}


# ---------------------------------------------------------------- restarting
# The owner can restart the server from Settings (from anywhere: after changing its files, or
# when something's stuck). Run by StormAmp.exe, it just stops: the tray app starts it again
# after 5 s (as when it stops by itself). Run another way (run.bat, a console), it starts a
# new copy of itself, with the same arguments, once it has let go of the port.
STARTED = time.time()
_server = None
_restarting = False


def under_tray():
    """Was the server started by StormAmp.exe (the tray app, which restarts it)?"""
    if os.name != "nt":
        # (Linux: the Docker image, or systemd, sets STORMAMP_SUPERVISED=1 - it starts the server again when it
        # stops, as the tray app does)
        return os.environ.get("STORMAMP_SUPERVISED") == "1"
    try:
        out = subprocess.run(["tasklist", "/FI", f"PID eq {os.getppid()}", "/FO", "CSV", "/NH"], capture_output=True,
                             text=True, timeout=15, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout
        return '"stormamp.exe"' in out.lower() or '"stormampservice.exe"' in out.lower()
    except (OSError, subprocess.SubprocessError):
        return False


def under_service():
    """Is the server run by the Windows service (StormAmpService.exe)? There's no desktop then: nobody to show a
    window to, even when the person browsing is at this PC."""
    return os.environ.get("STORMAMP_SERVICE") == "1"


def clean_stop(why):
    """Save what's only in memory, then stop. Every other state file is written as it changes (jsonstore)."""
    print(f"Stopping cleanly ({why})", flush=True)
    try:
        places.save()
    except Exception:       # (never in the way of stopping)
        traceback.print_exc()
    for f in (sys.stdout, sys.stderr):
        try:
            f.flush()
        except (OSError, ValueError, AttributeError):
            pass
    os._exit(0)


def watch_stop_event():
    """Under the service: it sets this named event to ask for a clean stop (it ends the server if that takes too long)."""
    name = os.environ.get("STORMAMP_STOP_EVENT")
    if not name or os.name != "nt":
        return
    import ctypes
    from ctypes import wintypes
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.OpenEventW.restype = wintypes.HANDLE
    k32.OpenEventW.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.LPCWSTR)
    k32.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD)
    h = k32.OpenEventW(0x00100000, False, name)         # (SYNCHRONIZE)
    if not h:
        print(f"Couldn't open the service's stop signal ({ctypes.get_last_error()})", flush=True)
        return
    k32.WaitForSingleObject(h, 0xFFFFFFFF)
    clean_stop("the service asked")


def busy_now():
    """What a restart would cut short, in words."""
    out = []
    if _lib["loading"]:
        out.append("reading the music library")
    for svc in SERVICES.values():
        if svc.syncing or svc.backup.running:
            out.append(f"a {svc.name} sync")
        job = getattr(svc, "upload_job", None)
        if job and job.get("running"):
            out.append(f"uploading songs to {svc.name}")
    if _mover and _mover.busy:
        out.append(f"moving a music video ({_mover.busy})")
    if _atmos and _atmos.busy:
        out.append(f"making a Dolby Atmos song stereo ({_atmos.busy})")
    return out


_tray_cached = []
_played_at = [0.0]          # (when a song or book last streamed: Automatic updates wait for 15 minutes of quiet)


def under_tray_once():
    """under_tray(), asked once (the parent doesn't change while running)."""
    if not _tray_cached:
        _tray_cached.append(under_tray())
    return _tray_cached[0]


def busy_for_update():
    """busy_now() and the read-along transcriber's work: what an update would cut short."""
    out = busy_now()
    if reading and (reading.now or reading.queue):
        out.append("making read-along text")
    if data_mover.job:
        out.append("copying its data folder")
    return out


# ---------------------------------------------------------------- Settings › Move StormAmp (moving.py, transfer.py)
def _update_going():
    """An update or roll back being carried out, or waiting for the tray app?"""
    if not upd:
        return False
    flag = os.path.join(DATA, "updates", "updating.flag")
    return bool(upd.status()["applying"]) or os.path.isfile(os.path.join(DATA, "updates", "apply.json")) or \
        os.path.isfile(flag) and time.time() - os.path.getmtime(flag) < 1800


# (not "mover": that's the music videos', above)
data_mover = moving.Mover(HERE, DATA, "This StormAmp is told where its data is as it starts, so it's changed there: "
                          + ("in Docker, stop StormAmp, move the folder on the left of /data in its compose file, change it there and start it again "
                             "(StormAmp Server Setup has it too)." if IN_DOCKER else "the --data option, or STORMAMP_DATA.") if _data_fixed else None,
                          _update_going)


def busy_for_move():
    """What a move would cut short or hold up, in words: the page says so, and the owner may go on."""
    out = busy_for_update()
    if time.time() - _played_at[0] < 180:
        out.append("playing something")
    for d, what in ((_ytdl, "songs"), (_ytv, "music videos")):
        if d and (getattr(d, "current", None) or getattr(d, "queue", None)):
            out.append(f"downloading {what} from YouTube Music")
    return out


def fresh_server():
    """Nobody has set this StormAmp up or signed in to it: another's data may be put here."""
    return bool(auth and users) and not (auth.settings.get("plexServer") or auth.settings.get("ownerName") or auth.has_sessions() or users.people())


def plex_from_elsewhere():
    """The Plex server on this PC, as another computer would reach it (transfer.py): None if StormAmp uses another."""
    if plex_config():
        return None
    try:
        token, mid = read_token(), plex_identity(PLEX_URL)
    except (OSError, PlexError):
        return None                 # (none here, or it's off: chosen again on the new computer)
    ips = lan_addresses()
    return {"url": f"http://{ips[0]}:32400", "token": token, "machineId": mid, "name": f"Plex on {socket.gethostname()}"} if ips and token else None


arriving = transfer.Arriving(DATA, VERSION, fresh_server, lambda: restart_server("Move StormAmp"))


def after_arriving():
    """Once, on the new computer: if the same Plex server has moved here too, it's used as the one on this PC."""
    a = moving._read(os.path.join(DATA, transfer.ARRIVED))
    cfg = plex_config()
    if not a or a.get("settled"):
        return
    try:
        if a.get("plexHere") and cfg and cfg.get("machineId") and cfg["machineId"] == local_server_id():
            read_token()
            auth.save_setting("plexServer", None)
    except OSError:
        pass
    jsonstore.save(os.path.join(DATA, transfer.ARRIVED), {**a, "settled": True})


# (saved folders the page looks for after a move to another computer: what they're called, and where they're set)
def _saved_folders():
    f, s = _folders(), auth.settings
    out = [("Editor snapshots", f.get("snapshots"), "folders"), ("Plex database", f.get("plexDb"), "folders"),
           ("Playlist backups (CSV)", (s.get("playlistBackups") or {}).get("csv"), "backups"),
           ("Playlist backups (M3U)", (s.get("playlistBackups") or {}).get("m3u"), "backups"),
           ("YouTube Music downloads", (s.get("ytdl") or {}).get("folder"), "ytdl"),
           ("Samsung TV tools", (s.get("samsungTv") or {}).get("tizenPath"), "samsung")]
    out += [("Where Plex's files are", x.get("to"), "folders") for x in f.get("pathMap") or [] if isinstance(x, dict)]
    out += [("Where Plex's files are", x, "folders") for x in (f.get("folderFor") or {}).values()]
    if not f.get("pathMap") and plex:           # (Plex's own music folders, when they're used as Plex names them)
        try:
            out += [("Your music, as Plex has it", x, "folders") for x in {p for sec in plex.music_sections() for p in sec.get("paths") or []}
                    if x not in (f.get("folderFor") or {})]
        except Exception:                       # noqa: BLE001 (Plex isn't answering: that's said by itself)
            pass
    return [(a, b, c) for a, b, c in out if isinstance(b, str) and b]


def arrival_check():
    """After a move to another computer: each saved folder and each sign-in, tried."""
    folders = [{"name": n, "path": p, "ok": os.path.exists(p), "at": at} for n, p, at in _saved_folders()]
    signins = []

    def one(row, f):
        try:
            f()
            row["ok"] = True
        except Exception as e:                  # noqa: BLE001 (whatever it says is what's shown)
            row["error"] = str(e) or type(e).__name__
    jobs = []
    for key, svc in SERVICES.items():
        try:
            on = svc.signed_in()
        except Exception:                       # noqa: BLE001
            on = True
        if on:
            row = {"name": svc.name, "ok": False, "error": None, "at": key}
            signins.append(row)
            jobs.append((row, lambda svc=svc: (lambda c: c.session_me() if hasattr(c, "session_me") else c.me())(svc.connect())))
    for name, st in services_status().items():
        if st.get("hasKey"):
            signins.append({"name": {"tidarr": "Tidarr", "audiobookshelf": "Audiobookshelf", "transcriber": "Read-along transcriber",
                                     "libation": "Libation helper"}.get(name, name), "ok": bool(st.get("ok")), "error": st.get("error"), "at": "services"})
    ts = [threading.Thread(target=one, args=j, daemon=True) for j in jobs]
    for t in ts:
        t.start()
    for t in ts:
        t.join(30)
    for row, _ in jobs:
        if not row["ok"] and not row["error"]:
            row["error"] = "No answer in time"
    return {"folders": folders, "signins": signins}


def move_status():
    old_program = moving.old_program(HERE, DATA)
    return {**data_mover.status(), "docker": IN_DOCKER, "windows": os.name == "nt", "here": socket.gethostname(), "busy": busy_for_move(),
            "arrived": moving._read(os.path.join(DATA, transfer.ARRIVED)) or None,
            "failed": moving._read(os.path.join(DATA, transfer.FAILED)) or None, "oldProgram": old_program,
            "minPass": transfer.MIN_PASS, "started": STARTED}


def restart_info():
    return {"started": STARTED, "tray": under_tray(), "busy": busy_now()}


def restart_server(who):
    """Restart, a moment from now (so the answer gets out first)."""
    global _restarting
    if _restarting:
        return {"restarting": True}
    _restarting = True
    tray = under_tray()
    print(f"Restarting the server (asked for by {who}{', from the tray app' if tray else ''})", flush=True)

    def go():
        time.sleep(1.5)
        for f in (sys.stdout, sys.stderr):
            try:
                f.flush()
            except (OSError, ValueError, AttributeError):
                pass
        if not tray:
            try:
                if _server:
                    _server.server_close()          # (the new copy needs the port)
                subprocess.Popen([sys.executable] + sys.argv, cwd=os.getcwd())
            except OSError as e:
                print(f"Couldn't start the server again: {e}", flush=True)
                global _restarting
                _restarting = False
                return
        os._exit(0)
    threading.Thread(target=go, daemon=True).start()
    return {"restarting": True, "tray": tray, "started": STARTED}


def tidarr_states(ids):
    """{id: state in Tidarr's queue, or None if it isn't there}."""
    try:
        q = tidarr_client().queue()
    except tidarr.TidarrError as e:
        raise ApiError(502, str(e))
    return {str(i): (q.get(str(i)) or {}).get("state") for i in (ids or [])[:2000]}


# ---------------------------------------------------------------- activity
# What's going on (the header's Activity): music playing anywhere on the Plex server, and
# what StormAmp's players have on that Plex doesn't hear of (books, Tidal songs), syncs,
# uploads, Tidarr's downloads, read-along text, a library re-read. Kept a few seconds, as
# every open page asks; Plex or Tidarr not answering is shown, and Tidarr is left alone a
# minute then. The owner sees everyone's, with whose it is; everyone else their own (see
# activity_for).
RECENT = 15 * 60            # finished things stay listed this long
_act = {"at": 0, "data": None, "tidarrDown": 0, "tidarrError": None}
_tidarr_by = {}             # Tidal id -> who asked Tidarr for it (since StormAmp started): their Activity
_act_lock = threading.Lock()


def activity():
    with _act_lock:
        if _act["data"] and time.time() - _act["at"] < 3:
            return _act["data"]
        now = time.time()
        out = {"at": now, "library": bool(_lib["loading"]), "playing": [], "playingError": None,
               "syncs": [], "uploads": None, "downloads": [], "downloadsError": None, "readalong": None, "scans": [],
               "audible": None, "ytdl": []}
        try:                            # (YouTube Music's songs and music videos downloading with yt-dlp, 16 Dec 2026)
            out["ytdl"] = [{**x, "who": user_info(x["by"])["name"] if x.get("by") else ""}
                           for x in ytvideo.activity((("song", _ytdl), ("video", _ytv)), now - RECENT)]
        except Exception:
            traceback.print_exc()
        try:
            au = aud.activity(RECENT) if aud else None              # (Audible downloads, through Libation)
            if au:
                if au["job"]:
                    au["job"]["who"] = ", ".join(user_info(u)["name"] for u in au["job"]["uids"])
                for x in au["recent"]:
                    x["who"] = user_info(x["uid"])["name"] if x["uid"] else ""
            out["audible"] = au
        except Exception:
            traceback.print_exc()
        try:
            out["readalong"] = reading.activity(RECENT) if reading else None    # (audiobooks' read-along text)
        except Exception:
            traceback.print_exc()
        try:
            out["playing"] = [{**x, "uid": _plex_uid(x.get("userId"), x.get("user"))} for x in owner_plex().sessions()]
        except (PlexError, ApiError, OSError, ValueError) as e:
            out["playingError"] = str(e)
        try:
            out["playing"] += _players_playing(out["playing"], now)
        except Exception:
            traceback.print_exc()
        try:
            b = globals().get("books")
            out["scans"] = [{**x, "who": user_info(x["by"])["name"] if x["by"] else ""}
                            for x in (b.scans(OWNER, RECENT) if b else [])]     # (Audiobookshelf's library scans)
        except Exception:
            traceback.print_exc()
        if out["readalong"]:
            for x in out["readalong"]["going"] + out["readalong"]["ended"]:
                x["who"] = user_info(x["by"])["name"] if x.get("by") else ""
        for s in SERVICES.values():
            b, last = s.backup, s.last_sync
            if s.syncing or (b and b.running):
                out["syncs"].append({"svc": s.key, "name": s.name, "running": True, "progress": (b and b.progress) or s.preparing})
            elif last and now - last["at"] < RECENT:
                out["syncs"].append({"svc": s.key, "name": s.name, "running": False, **last})
            out["syncs"] += _down_activity(s, now)
        u = SERVICES["ytm"].upload_job
        if u and (u["running"] or now - (u.get("endedAt") or 0) < RECENT):
            out["uploads"] = dict(u, errors=list(u["errors"]))
        for x in out["syncs"]:
            x["uid"] = OWNER
        # each person's YouTube Music: their syncs, and their uploads - the server's, or the
        # ones the app on their own computer does and reports (client_progress)
        out["ytmUploads"] = []
        with _ytm_theirs_lock:
            theirs = list(_ytm_theirs.items()) + list(_tidal_theirs.items()) + list(_spotify_theirs.items())
        for uid, s in [(OWNER, SERVICES["ytm"])] + theirs:
            try:
                who = user_info(uid)["name"]
                if uid != OWNER:
                    b, last = s.backup, s.last_sync
                    if s.syncing or (b and b.running):
                        out["syncs"].append({"svc": s.key, "name": s.name, "running": True, "uid": uid, "who": who,
                                             "progress": (b and b.progress) or s.preparing})
                    elif last and now - last["at"] < RECENT:
                        out["syncs"].append({"svc": s.key, "name": s.name, "running": False, "uid": uid, "who": who, **last})
                    out["syncs"] += [{**x, "uid": uid, "who": who} for x in _down_activity(s, now)]
                if s.key != "ytm":
                    continue
                for j, here in ((s.upload_job, True), (s.client_job_now(), False)):
                    if j and (j["running"] or now - (j.get("endedAt") or 0) < RECENT):
                        out["ytmUploads"].append(dict(j, errors=list(j["errors"]), here=here, uid=uid, who=who))
            except Exception:
                traceback.print_exc()
        c = tidarr_cfg()
        if c.get("url") and c.get("key"):
            if now - _act["tidarrDown"] < 60:
                out["downloadsError"] = _act["tidarrError"]
            else:
                try:
                    q = tidarr_client().queue(timeout=5)
                    tidarr_got.saw(q)
                    out["downloads"] = [{"id": i, **x, "by": _tidarr_by.get(str(i)),
                                         "who": user_info(_tidarr_by[str(i)])["name"] if _tidarr_by.get(str(i)) else ""}
                                        for i, x in q.items() if x["state"] != "finished"][:100]
                except (tidarr.TidarrError, OSError) as e:
                    out["downloadsError"] = _act["tidarrError"] = str(e)
                    _act["tidarrDown"] = now
        _act.update(at=now, data=out)
        return out


# ---------------------------------------------------------------- the owner's dashboard
# static/dashboard.html (dashboard.py): the PC StormAmp's on, the library in numbers, everyone's
# plays from Plex's history, the people and their players, and how the services are doing.
# Plex's history (and its accounts' and devices' names) is read again at most every DASH_FOR s;
# the services (other machines, some slow to answer) every DASH_SERVICES_FOR s. Only reads.
DASH_FOR, DASH_SERVICES_FOR = 60, 60
_dash = {"hist": None, "at": 0, "since": 0, "accounts": {}, "devices": {}, "plex": None, "svc": None, "svcAt": 0}
_dash_lock = threading.Lock()
_dash_read = threading.Lock()           # (one read of Plex's history at a time)


def _dash_history(since):
    """Plex's plays from `since`, newest first. What's been read is kept: after that only the
    plays since the newest are read (a longer period than was read: all of it again)."""
    with _dash_read:
        h = _dash["hist"]
        if h is not None and _dash["since"] <= since and time.time() - _dash["at"] < DASH_FOR:
            return h
        px = owner_plex()
        if h is not None and _dash["since"] <= since:
            newest = h[0]["at"] if h else _dash["since"] - 1
            h = px.history(_dash["since"], after=newest) + h
            since = _dash["since"]
        else:
            h = px.history(since)
        for k, fn in (("accounts", px.accounts), ("devices", px.devices)):
            try:
                _dash[k] = fn()
            except PlexError:
                pass
        try:
            mc = px._req("GET", "/", timeout=10).get("MediaContainer", {})
            _dash["plex"] = {"name": mc.get("friendlyName") or "", "version": mc.get("version") or "",
                             "platform": " ".join(x for x in (mc.get("platform"), mc.get("platformVersion")) if x)}
        except PlexError:
            pass
        _dash.update(hist=h, at=time.time(), since=since)
        return h


def _dash_who(account_id):
    """(StormAmp uid or None, name) of the Plex account a play was by."""
    name = _dash["accounts"].get(str(account_id))
    uid = _plex_uid(account_id, name)
    return (uid, user_info(uid)["name"]) if uid else (None, name or "Someone")


def dashboard_data(days):
    days = days if days in (1, 7, 30, 90, 365) else 30
    now = time.time()
    since = (datetime.now().replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=days - 1)).timestamp()
    lib, br = _lib["lib"], _lib["browse"]
    tracks = lib.tracks if lib else []
    # (the drives: StormAmp's, the backups', the music's where this PC can see its files)
    paths = [("StormAmp", DATA), ("Snapshots", snapshots_root())] + [("Backups", b) for b in backup_folders()]
    music = {}
    for t in tracks:
        fp = t.get("file") or ""
        d = os.path.splitdrive(fp)[0].upper()
        if d and d not in music:
            music[d] = fp
    paths += [("Music", fp) for fp in music.values() if os.path.exists(fp)]
    out = {"at": now, "days": days, "since": since,
           "server": {"started": STARTED, "machine": dash_mod.machine(paths), "plex": None, "plexError": None,
                      "libraryReadAt": _lib.get("loadedAt"), "libraryLoading": bool(_lib["loading"]),
                      "libraryError": _lib.get("error")},
           "library": dash_mod.library_stats(tracks, list(br.albums.values()) if br else [], now) if lib else None,
           "plays": None, "playsError": None, "people": []}
    try:
        h = _dash_history(since)
        for x in h:
            x["device"] = _dash["devices"].get(x.get("deviceId")) or ""
            t = lib.get(x["ratingKey"]) if lib and x.get("ratingKey") else None
            if t:                                  # (Plex's history leaves out the album's key)
                x["albumKey"] = x.get("albumKey") or t.get("albumKey") or ""
                x["albumArtist"] = t.get("albumArtist") or x.get("albumArtist") or ""
        out["plays"] = dash_mod.plays(h, since, _dash_who, days)
    except (PlexError, ApiError, OSError, ValueError) as e:
        out["playsError"] = out["server"]["plexError"] = str(e)
    out["server"]["plex"] = _dash["plex"]
    stats = {p["id"]: p for p in (out["plays"] or {}).get("people", [])}
    for uid, name, owner in [(OWNER, user_info(OWNER)["name"], True)] + [(u["id"], u["name"], False) for u in users.people()]:
        st = stats.get(uid) or {}
        devs = [{"name": d["name"], "kind": d["kind"], "live": d["live"], "at": d["at"],
                 "playing": bool((d.get("state") or {}).get("playing")),
                 "track": ((d.get("state") or {}).get("track") or {}).get("title") if isinstance((d.get("state") or {}).get("track"), dict) else None}
                for d in remote._locked_list(uid)]
        out["people"].append({"id": uid, "name": name, "owner": owner, "since": users.since(uid) if not owner else None,
                              "plays": st.get("plays", 0), "last": st.get("last") or None, "devices": devs,
                              "grants": [] if owner else sorted(grants_of(uid))})
    return out


def dashboard_services():
    """How each service StormAmp uses is doing: [{"name", "state": "ok" | "error" | "off", "detail"}]."""
    with _dash_lock:
        if _dash["svc"] is not None and time.time() - _dash["svcAt"] < DASH_SERVICES_FOR:
            return _dash["svc"]
    out = [{"name": "Plex", "state": "ok" if plex is not None else "error",
            "detail": (server_info().get("name") or "") if plex is not None else str(plex_unavailable())}]
    for s in SERVICES.values():
        try:
            on = s.signed_in()
        except Exception as e:
            out.append({"name": s.name, "state": "error", "detail": str(e)})
            continue
        last = s.last_sync or {}
        out.append({"name": s.name, "state": "off" if not on else "error" if last.get("error") else "ok",
                    "detail": ("Not signed in" if not on else f"Last sync: {last.get('error')}" if last.get("error")
                               else "Signed in" + (f"; last synced {datetime.fromtimestamp(last['at']):%d %b %H:%M}" if last.get("at") else ""))})
    t = tidarr_cfg()
    if t.get("url") and t.get("key"):
        st = tidarr_status()
        out.append({"name": "Tidarr", "state": "ok" if st["ok"] else "error", "detail": st["url"] if st["ok"] else st["error"]})
    else:
        out.append({"name": "Tidarr", "state": "off", "detail": "Not set up"})
    out.append({"name": "Audiobookshelf", "state": "ok" if books_url() else "off", "detail": books_url() or "Not set up"})
    if libation_cfg():
        st = libation_status()
        out.append({"name": "Libation (Audible)", "state": "ok" if st["ok"] else "error",
                    "detail": f"{st.get('version') or 'Answering'}; {len(aud.links) if aud else 0} linked" if st["ok"] else st["error"]})
    else:
        out.append({"name": "Libation (Audible)", "state": "off", "detail": "Not set up"})
    if transcriber_cfg():
        st = transcriber_status()
        out.append({"name": "Read-along", "state": "ok" if st["ok"] else "error",
                    "detail": (st.get("model") or "Answering") if st["ok"] else st["error"]})
    else:
        out.append({"name": "Read-along", "state": "off", "detail": "Not set up"})
    with _dash_lock:
        _dash.update(svc=out, svcAt=time.time())
    return out


def _plex_uid(user_id, name):
    """Whose a Plex session is, as a StormAmp user (None: someone who doesn't use StormAmp)."""
    user_id = str(user_id or "")
    if user_id and users.name("plex:" + user_id) is not None:
        return "plex:" + user_id
    if user_id and user_id in ("1", auth.settings.get("ownerPlexId")):    # (Plex's own sessions: the owner is 1)
        return OWNER
    if name and name == auth.settings.get("ownerName"):
        return OWNER
    return None


def _players_playing(sessions, now):
    """What StormAmp's players have on that Plex's sessions don't already show (books, Tidal
    songs, and anything when Report to Plex is off), from their remote-control reports."""
    seen = {(x.get("uid"), x.get("ratingKey")) for x in sessions} | {(x.get("user"), x.get("ratingKey")) for x in sessions}
    out = []
    # Which Plex row is which player's (2026-11-16): two of a person's players on the same song
    # (the Fold paused on it, the iPhone playing it) are two rows, and each must be its own player's,
    # or one gets both players' Control and the other none. A StormAmp player reports to Plex as
    # "playlists-<its device id>" (_api_timeline); its remote id is that id, or that id and ".<tab>"
    # (a browser tab). Those rows are matched first; the rest (a Chromecast's, fetched through the
    # server) go to the first row of that song not already some player's.
    players = remote.playing(RECENT)
    claimed = {}
    for p in players:
        cid = "playlists-" + str(p["id"]).split(".")[0]
        rk = str((p["state"]["track"] or {}).get("ratingKey") or "")
        for x in sessions:
            if x.get("client") == cid and str(x.get("ratingKey") or "") == rk and id(x) not in claimed.values():
                claimed[p["id"]] = id(x)
                break
    for p in players:
        st, t = p["state"], p["state"]["track"]
        rk, who = str(t.get("ratingKey") or ""), user_info(p["uid"])["name"]
        if not rk:
            continue
        if (p["uid"], rk) in seen or (who, rk) in seen:
            # Plex already shows this song for them, so there's one row, not two: a Chromecast
            # fetches its songs through StormAmp, which Plex sees as a session of its own. Say
            # which player it is (the speaker's name beats Plex's idea of the client) and let
            # Activity offer Control on it.
            own = claimed.get(p["id"])
            for x in sorted(sessions, key=lambda x: id(x) != own):
                if own is not None and id(x) != own:
                    break                                   # (its own row, found above)
                if own is None and id(x) in claimed.values():
                    continue                                # (another player's row)
                if str(x.get("ratingKey") or "") != rk or (x.get("uid") != p["uid"] and x.get("user") != who):
                    continue
                if own is None:
                    claimed[p["id"]] = id(x)
                if p["kind"] == "cast":
                    # the speaker's own account of it beats Plex's: Plex is watching StormAmp fetch
                    # the song, which runs ahead of what the Chromecast has actually played
                    pos = float(st.get("pos") or 0) + (now - p["at"] if st.get("playing") else 0)
                    dur = float(st.get("dur") or 0) * 1000 or float(t.get("duration") or 0)
                    x.update(playerId=p["id"], canControl=bool(p["listed"]), cast=True,
                             player=p["device"], product="StormAmp",
                             state="playing" if st.get("playing") else "paused",
                             offset=int(min(pos * 1000, dur or pos * 1000)), duration=int(dur))
                else:
                    x.setdefault("playerId", p["id"])
                    x.setdefault("canControl", bool(p["listed"]))
                    x.setdefault("cast", False)
                    if own is not None:
                        # (its own row for certain: the name the person's apps know it by, not
                        # Plex's "StormAmp on <phone model>")
                        x["player"], x["product"] = p["device"], "StormAmp"
                x.setdefault("playerKind", p["kind"])
                break
            continue
        playing = bool(st.get("playing"))
        pos = float(st.get("pos") or 0) + (now - p["at"] if playing else 0)
        dur = float(st.get("dur") or 0) * 1000 or float(t.get("duration") or 0)
        out.append({"ratingKey": rk, "title": str(t.get("title") or ""), "artist": str(t.get("artist") or ""),
                    "album": str(t.get("album") or ""), "albumKey": str(t.get("albumKey") or ""),
                    "image": t["image"] if isinstance(t.get("image"), str) and t["image"].startswith("/api/") else None,
                    "kind": "book" if rk.startswith("abs-") else "tidal" if t.get("tidal") else "track",
                    "user": who, "uid": p["uid"], "player": p["device"], "product": "StormAmp", "playerKind": p["kind"],
                    # which player it is, for Activity's Control (a Chromecast: only the page
                    # casting to it can, so it says so with "listed": remote.py)
                    "playerId": p["id"], "canControl": bool(p["listed"]), "cast": p["kind"] == "cast",
                    "state": "playing" if playing else "paused", "offset": int(min(pos * 1000, dur or pos * 1000)),
                    "duration": int(dur)})
        seen.add((p["uid"], rk))
    for x in sessions:
        x.pop("client", None)                               # (a device's id at Plex: not for the page)
    return out


def pw_people():
    """Whose playlists are watched for songs Plex drops (playlistwatch.py): the owner, and everyone else signed in."""
    owner = auth.settings.get("ownerUsername") or user_info(OWNER)["name"]
    return [(OWNER, owner)] + [(u["id"], user_info(u["id"])["name"]) for u in users.people() if users.token(u["id"])]


def pw_find(song):
    """The library's song that is surely this dropped one (a re-download, a FLAC in place of an M4A), or None."""
    if _lib["lib"] is None:
        return None
    return tidal_in_library(library(), song)


# ---- songs deleted from the library by the owner (deleted.py, 2026-12-19): what the syncs and the downloads ask
deletedmod.app = sys.modules[__name__]


def song_deleted(rk, uid):
    """Both Ways: did the owner delete this song here (so it goes from the other side too)? Never for anyone else's."""
    return bool(dsongs) and dsongs.taken_out(rk, uid)


def deleted_due(svc, sid, rows):
    return dsongs.due(svc, sid, rows) if dsongs else []


def deleted_done(svc, sid, due, error):
    if dsongs:
        dsongs.done(svc, sid, due, error)


def deleted_blocks(svc_key, sid, t):
    """Find Missing Songs: was it deleted on purpose, so it isn't downloaded again by itself?"""
    return bool(dsongs) and dsongs.blocked(svc_key, sid, t)


def deleted_allow(svc_key, songs):
    """Its Download was pressed: it may come back."""
    if dsongs:
        dsongs.allow(svc_key, songs)


def drops_for(uid):
    return pw.view(uid) if pw else []


def activity_for(uid):
    """Activity as `uid` sees it: the owner, everything (whose each is: "uid" and "user" or
    "who"); anyone else, only their own playing, read-along text, Tidarr downloads and the
    library scans they asked for."""
    a = activity()
    if uid == OWNER:
        return {**a, "everyone": True, "drops": drops_for(uid)}
    ra, au = a["readalong"], a.get("audible")
    return {"at": a["at"], "library": False, "playing": [x for x in a["playing"] if x.get("uid") == uid],
            "playingError": None, "uploads": None, "downloadsError": None,
            # their own YouTube Music syncs and uploads (not the owner's, nor Tidal's)
            "syncs": [x for x in a["syncs"] if x.get("uid") == uid],
            "ytmUploads": [x for x in a.get("ytmUploads") or [] if x.get("uid") == uid],
            "downloads": [x for x in a["downloads"] if x.get("by") == uid],
            "ytdl": [x for x in a.get("ytdl") or [] if x.get("by") == uid],
            "readalong": {"going": [x for x in ra["going"] if x.get("by") == uid],
                          "ended": [x for x in ra["ended"] if x.get("by") == uid]} if ra else None,
            "scans": [x for x in a.get("scans") or [] if x.get("by") == uid],
            "audible": {"job": au["job"] if au["job"] and uid in au["job"]["uids"] else None,
                        "recent": [x for x in au["recent"] if x["uid"] == uid], "error": None}
                       if au and may(uid, "audible") else None,
            "everyone": False, "drops": drops_for(uid)}


STATE_COPIES = 7     # days of the data folder's state files kept (backups\state\)


_state_copy = {"tried": 0.0}


def keep_state_copy(now=None):
    """Once a day, before anything syncs: the data folder's own state files (*.json at its top: people, shares,
    the services' copies and links, queues...) zipped into backups\\state\\state-<day>.zip, the last
    STATE_COPIES days kept. Not the caches, logs or snapshots (audit 2026-11-20: there was no copy of them)."""
    import zipfile
    now = now or datetime.now()
    folder = os.path.join(DATA, "backups", "state")
    dest = os.path.join(folder, f"state-{now.strftime('%Y-%m-%d')}.zip")
    if os.path.exists(dest) or time.time() - _state_copy["tried"] < 3600:
        return None             # (made today; or it couldn't be a moment ago: tried again in an hour, not a minute)
    _state_copy["tried"] = time.time()
    os.makedirs(folder, exist_ok=True)
    tmp = dest + ".tmp"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        for name in sorted(os.listdir(DATA)):
            full = os.path.join(DATA, name)
            if name.endswith(".json") and os.path.isfile(full):
                try:
                    z.write(full, name)
                except OSError:
                    pass                # (being replaced just then: tomorrow's has it)
    os.replace(tmp, dest)
    old = sorted(f for f in os.listdir(folder) if re.fullmatch(r"state-\d{4}-\d{2}-\d{2}\.zip", f))
    for f in old[:-STATE_COPIES]:
        try:
            os.remove(os.path.join(folder, f))
        except OSError:
            pass
    return dest


def services_nightly():
    """Once a day, after NIGHTLY_HOUR: sync each service's chosen playlists - the owner's, and
    everyone else's own YouTube Music (their playlists, their copies, their sign-in)."""
    while True:
        time.sleep(60)
        try:
            keep_state_copy()
        except Exception:
            traceback.print_exc()
        if plex is not None and not _switching and shares._server is None:
            bind_shares(plex.machine_id)        # (couldn't be taken up when the server was: tried again)
        try:
            if not _switching:
                tidal_waiting.tick()            # (Tidal songs downloaded for a playlist: in, once Plex has them)
        except Exception:
            traceback.print_exc()
        for s in SERVICES.values():
            # (each on its own: one going wrong doesn't stop the other)
            for step in (lambda: s.nightly(datetime.now()), getattr(s, "keep_alive", None), lambda: s.down.tick(datetime.now()),
                         lambda: s.both.tick(datetime.now())):
                try:
                    if step:
                        step()
                except Exception:
                    traceback.print_exc()
        for uid in (tidal_people.uids() if tidal_people else []):
            if not may(uid, "tidal.sync"):      # (it was taken away: their copies stay, nothing runs)
                continue
            for step in (lambda: tidal_for(uid).nightly(datetime.now()), lambda: tidal_for(uid).down.tick(datetime.now()),
                         lambda: tidal_for(uid).both.tick(datetime.now())):
                try:
                    step()
                except Exception:
                    traceback.print_exc()
        for uid in (spotify_people.uids() if spotify_people else []):
            if not may(uid, "spotify"):         # (it was taken away: their copies stay, nothing runs)
                continue
            for step in (lambda: spotify_for(uid).nightly(datetime.now()), lambda: spotify_for(uid).down.tick(datetime.now()),
                         lambda: spotify_for(uid).both.tick(datetime.now())):
                try:
                    step()
                except Exception:
                    traceback.print_exc()
        for uid in (ytm_people.uids() if ytm_people else []):
            if not may(uid, "ytm"):             # (it was taken away: their copies stay, nothing runs)
                continue
            theirs = ytm_for(uid)
            for step in (lambda: theirs.nightly(datetime.now()), theirs.keep_alive, lambda: theirs.down.tick(datetime.now()),
                         lambda: theirs.both.tick(datetime.now())):
                try:
                    step()
                except Exception:
                    traceback.print_exc()


# ---------------------------------------------------------------- snapshots
def _safe_name(s):
    return re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", s).strip(" .") or "playlist"


def snapshot_dir(uid):
    r"""The owner's snapshots are in backups\, everyone else's in backups\users\<id>\."""
    root = snapshots_root()
    return root if uid == OWNER else os.path.join(root, "users", _safe_name(uid.replace(":", "-")))


def snapshot(title, items, reason, folder=None):
    """Write the playlist's current contents in the backup-CSV format (UTF-8)."""
    folder = folder or snapshots_root()
    os.makedirs(folder, exist_ok=True)
    # Same-second collisions bump the timestamp, so the name part stays the playlist title
    when = datetime.now()
    while True:
        stamp = when.strftime("%Y-%m-%d_%H%M%S")
        path = os.path.join(folder, f"{stamp}_{_safe_name(title)}.csv")
        if not os.path.exists(path):
            break
        when += timedelta(seconds=1)
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["playlist_order", "metadata_id", "title", "metadata_type", "duration_ms", "file_path"])
        for i, t in enumerate(items, 1):
            w.writerow([i, t["ratingKey"], t["title"], "track", t["duration"], t["file"]])
    with open(os.path.join(folder, "log.txt"), "a", encoding="utf-8") as f:
        f.write(f"{stamp}\t{reason}\t{title}\t{len(items)} tracks\t{os.path.basename(path)}\n")
    return path


# ---------------------------------------------------------------- apply
def _n(n, word):
    return f"{n} {word}" + ("" if n == 1 else "s")


def _lis_keep(seq):
    """Indices (into seq) of one longest strictly increasing subsequence."""
    import bisect
    tails, tails_idx, prev = [], [], [-1] * len(seq)
    for i, v in enumerate(seq):
        j = bisect.bisect_left(tails, v)
        if j == len(tails):
            tails.append(v)
            tails_idx.append(i)
        else:
            tails[j], tails_idx[j] = v, i
        prev[i] = tails_idx[j - 1] if j else -1
    keep, k = set(), tails_idx[-1] if tails_idx else -1
    while k != -1:
        keep.add(k)
        k = prev[k]
    return keep


def _name_cap(pid, uid):
    """musicservices.name_limit for a playlist being saved: None for a new one (nothing keeps it in step yet), or
    if it can't be told (the rename isn't refused for that; the next sync still cuts it)."""
    if not pid:
        return None
    try:
        return musicservices.name_limit(pid, uid)
    except Exception as e:
        print(f"Couldn't tell the name limit for playlist {pid}: {e}", flush=True)
        return None


def _apply_expected(body):
    """/api/apply on an existing playlist must say what the page last saw ("expected"), audit 2026-12-11: without it
    the "changed in Plex since you opened it" check in apply_changes was skipped, so a hand-made or old client's edit
    could undo someone else's. Every page that changes a playlist sends it; the server's own writers (syncs, waiting
    songs) call apply_changes directly, having just read the playlist."""
    if body.get("playlistId") and not isinstance(body.get("expected"), list):
        raise ApiError(400, "This page is out of date: reload it, then make the change again")


def apply_changes(body, plex, folder=None, name_cap=None):
    """Make a playlist match `desired` exactly, then read it back to verify. `plex` acts as
    the person editing (their playlists); the snapshot goes in their `folder`. `name_cap`:
    (characters, service's name) when the playlist is kept in step with a service
    (musicservices.name_limit): a new name longer than that is refused, nothing changed.

    body: {playlistId|null, title, desired:[{itemId|null, ratingKey}], expected:[itemId,...]}
    """
    desired = body.get("desired") or []
    title = (body.get("title") or "").strip()
    pid = body.get("playlistId")
    lib = library()
    for d in desired:
        # (one already in the playlist (its itemId) stays even if the library doesn't know it: one
        # added in Plex since the library was read, say - 2026-11-15 audit; it's checked against
        # what's there below)
        if not lib.get(d["ratingKey"]) and not d.get("itemId"):
            raise ApiError(400, f"Track {d['ratingKey']} is not in the library")
    want_keys = [str(d["ratingKey"]) for d in desired]
    if len(set(want_keys)) != len(want_keys):
        raise ApiError(400, "The same track is in the list more than once. Plex hides repeat entries, "
                            "so remove the duplicates first.")
    remove_hidden = [str(x) for x in body.get("removeHidden") or []]
    log = []

    with _write_lock:
        if not pid:
            if not title:
                raise ApiError(400, "A new playlist needs a name")
            if not desired:
                raise ApiError(400, "A new playlist needs at least one track")
            try:
                pid = plex.create_playlist(title, want_keys)
            except PlexError as e:
                if not getattr(e, "playlistId", None):
                    raise
                # (made, but some songs didn't go in: its id is handed back, so the next try finishes this one
                # instead of making another, audit 2026-11-20)
                print(f"Plex made playlist {title!r} ({e.playlistId}) but not all its songs went in: {e}", flush=True)
                return {"playlistId": e.playlistId, "verified": False, "log": log, "snapshot": None, "liveCount": None}
            log.append(f"created playlist {title!r} with {len(want_keys)} tracks")
            try:
                live = plex.playlist_items(pid)
            except PlexError:
                return {"playlistId": pid, "verified": False, "log": log, "snapshot": None, "liveCount": None}
            got = [t["ratingKey"] for t in live]
            return {"playlistId": pid, "verified": got == want_keys, "log": log, "snapshot": None,
                    "liveCount": len(got)}

        info = plex.playlist(pid)
        if info["smart"]:
            raise ApiError(400, "Smart playlists are built from rules and can't be edited here")
        if name_cap and title and title != info["title"] and len(title) > name_cap[0]:
            # (the lowest limit of the services keeping it in step wins, so the name is the same everywhere;
            # one already longer, from Plex itself, isn't refused here: its next sync cuts it - 2026-11-21)
            raise ApiError(400, f"“{info['title']}” is kept in step with {name_cap[1]}, which takes names of up to "
                                f"{name_cap[0]} characters, and the new name has {len(title)}. Make it shorter")
        live = plex.playlist_items(pid)
        live_ids = [t["itemId"] for t in live]
        if body.get("expected") is not None and [str(x) for x in body["expected"]] != live_ids:
            raise ApiError(409, "This playlist changed in Plex since you opened it. Reload it and redo your edits.")
        keep_ids = [str(d["itemId"]) for d in desired if d.get("itemId")]
        if len(set(keep_ids)) != len(keep_ids) or not set(keep_ids) <= set(live_ids):
            raise ApiError(400, "Edit state is inconsistent with the live playlist; reload it")
        snap = snapshot(info["title"], live, "before-apply", folder)
        log.append(f"snapshot saved: {os.path.basename(snap)}")

        if remove_hidden:
            hidden = {h["itemId"] for h in (hidden_duplicates(pid, live) or [])}
            if not set(remove_hidden) <= hidden:
                raise ApiError(409, "Hidden duplicate list is out of date; reload the playlist")
            for i in remove_hidden:
                plex.remove_item(pid, i)
            log.append(f"removed {len(remove_hidden)} hidden duplicate entr" + ("y" if len(remove_hidden) == 1 else "ies"))

        # (Plex failing part-way, or holding an entry this didn't expect: said with the snapshot that puts it
        # back, audit 2026-11-17)
        try:
            # 1. remove
            removed = [i for i in live_ids if i not in set(keep_ids)]
            for i in removed:
                plex.remove_item(pid, i)
            if removed:
                log.append(f"removed {_n(len(removed), 'track')}")

            # 2. add (Plex appends to the end, in request order)
            new_pos = [n for n, d in enumerate(desired) if not d.get("itemId")]
            target = [str(d["itemId"]) if d.get("itemId") else None for d in desired]
            if new_pos:
                before = set(keep_ids)
                plex.add_items(pid, [want_keys[n] for n in new_pos])
                fresh = [t for t in plex.playlist_items(pid) if t["itemId"] not in before]
                if [t["ratingKey"] for t in fresh] != [want_keys[n] for n in new_pos]:
                    raise ApiError(500, "Plex didn't add the tracks as expected. Nothing else was changed after "
                                        "the add; restore from snapshot " + os.path.basename(snap))
                for n, t in zip(new_pos, fresh):
                    target[n] = t["itemId"]
                log.append(f"added {_n(len(new_pos), 'track')}")

            # 3. reorder with the fewest moves (keep a longest in-order run, move the rest)
            current = [t["itemId"] for t in plex.playlist_items(pid)]
            rank = {iid: n for n, iid in enumerate(target)}
            keep = {current[k] for k in _lis_keep([rank[i] for i in current])}
            moves = 0
            for n, iid in enumerate(target):
                if iid not in keep:
                    plex.move_item(pid, iid, target[n - 1] if n else None)
                    moves += 1
            if moves:
                log.append(f"moved {_n(moves, 'track')}")

            if title and title != info["title"]:
                plex.rename_playlist(pid, title)
                log.append(f"renamed to {title!r}")

            final = plex.playlist_items(pid)
        except (PlexError, KeyError) as e:
            raise ApiError(502, f"Plex stopped part-way through the changes ({e}). Restore from snapshot "
                                f"{os.path.basename(snap)} if the playlist isn't right") from None
        verified = [t["itemId"] for t in final] == target and [t["ratingKey"] for t in final] == want_keys
        if title and title != info["title"]:
            verified = verified and plex.playlist(pid)["title"] == title
        left = hidden_duplicates(pid, final)
        if remove_hidden and left is not None:
            verified = verified and not (set(remove_hidden) & {h["itemId"] for h in left})
        return {"playlistId": pid, "verified": verified, "log": log, "snapshot": snap, "liveCount": len(final),
                "hiddenDuplicates": left}


def playlist_details(plex, pid, body):
    """Change a playlist's description and/or poster, then read it back to check. The
    poster comes as base64 JPEG or PNG (the page shrinks it first); "collage" goes back
    to Plex's collage of the playlist's covers."""
    summary, poster, collage = body.get("summary"), body.get("poster"), body.get("collage")
    if summary is not None and (not isinstance(summary, str) or len(summary) > 10000):
        raise ApiError(400, "The description is too long")
    data = ctype = None
    if poster is not None:
        try:
            data = base64.b64decode(poster, validate=True)
        except (ValueError, TypeError):
            raise ApiError(400, "That image couldn't be read") from None
        ctype = ("image/jpeg" if data[:3] == b"\xff\xd8\xff" else
                 "image/png" if data[:8] == b"\x89PNG\r\n\x1a\n" else None)
        if not ctype:
            raise ApiError(400, "The poster has to be a JPEG or PNG image")
        if len(data) > 10 * 1024 * 1024:
            raise ApiError(413, "The image is too large (10 MB at most)")
    with _write_lock:
        before = plex.playlist(pid)
        if summary is not None and summary != before["summary"]:
            plex.set_summary(pid, summary)
        if data:
            plex.upload_poster(pid, data, ctype)
        elif collage:
            plex.use_collage(pid)
        after = plex.playlist(pid)
        chosen = plex.chosen_poster(pid) if data or collage else None
    # an uploaded poster is known by the SHA-1 of its file
    verified = (summary is None or after["summary"] == summary) and \
               (not data or chosen == "upload://posters/" + hashlib.sha1(data).hexdigest()) and \
               (not collage or bool(data) or chosen == "default://")
    return {"playlist": after, "verified": verified}


def playlist_artists(items, by_key, most=24):
    """The artists of these songs that have a picture, as [{key, title, songs, thumb}]: the most songs first, ties
    in the order first heard; at most `most`. (A song's artist key is its album artist's, as Plex's.)"""
    seen = {}
    for t in items:
        a = by_key.get(t.get("artistKey") or "")
        k = (a or {}).get("key") or t.get("artistKey") or ""       # (one artist in several libraries: once)
        if not a or not re.fullmatch(r"/library/metadata/\d+/thumb/\d+", a.get("thumb") or ""):
            continue
        if k not in seen:
            seen[k] = {"key": k, "title": a.get("title") or t.get("albumArtist") or "", "songs": 0,
                       "thumb": a["thumb"], "_at": len(seen)}
        seen[k]["songs"] += 1
    out = sorted(seen.values(), key=lambda x: (-x["songs"], x["_at"]))[:most]
    for x in out:
        del x["_at"]
    return out


# ---------------------------------------------------------------- deleting on both sides (2026-12-18)
# A Plex playlist deleted together with its copies on the services ticked: each service's half first
# (musicservices.Service.delete_synced), then Plex's. Run as a job so nothing waits on the page's
# connection (the first real try, with Spotify, showed only "the server's out of reach" on the phone and
# left nothing in the log): each step is printed, a failure is kept with its reason for the page, and a
# service gets SERVICE_DELETE_WAIT seconds - one that hasn't answered by then is said, and Plex's
# playlist is kept (its own call may still finish on the service; then it's no longer synced either).
DELETE_JOBS = {}                    # job id -> {uid, pid, title, state: running|done|failed, step, done, error, snapshot, at}
SERVICE_DELETE_WAIT = 60
_delete_jobs_lock = threading.Lock()


def stop_syncing(pid, svcs):
    """The Plex playlist deleted: these services' copies left as they are, no longer synced (Service.stop_synced). One
    whose sync is running now finds it deleted itself and does the same."""
    for svc in svcs:
        try:
            svc.stop_synced(pid)
        except Exception:  # noqa: BLE001 (the delete's done; said in the log)
            traceback.print_exc()


def delete_both_check(pid, svcs):
    """(audit 18 Dec) Before anything is deleted: can every service ticked do its half? What can be known without
    asking the service - it isn't synced there, YouTube Music goes through the app on their own computer (which
    never deletes a playlist), a sync of it is running, they aren't signed in - is asked of all of them first, so
    the first one's playlist isn't deleted (no backup of it) for a request that could never have finished. Only
    reads (Service.sync_of, own_pc, signed_in, direction._busy); delete_synced still checks for itself as it goes."""
    for svc in svcs:
        how = svc.sync_of(pid)
        if not how:
            why = f"It isn't synced with {svc.name}: refresh the page"
        elif getattr(svc, "own_pc", None) and svc.own_pc():
            why = (f"Your {svc.name} syncs through the app on your computer, which never deletes a playlist: delete "
                   f"it on {svc.name} yourself (or untick it)")
        elif direction._busy(svc):
            why = f"A {svc.name} sync is running: try again once it's done"
        elif how[2] and not svc.signed_in():
            why = f"You aren't signed in to {svc.name}: sign in first (or untick it)"
        else:
            continue
        raise ApiError(400 if not how else 409, why + ". Nothing was deleted")


def delete_both_start(uid, pid, px, svcs, folder, keep=()):
    with _delete_jobs_lock:
        now = time.time()
        for k in [k for k, j in DELETE_JOBS.items() if j["state"] != "running" and now - j["at"] > 3600]:
            DELETE_JOBS.pop(k)
        if any(j["pid"] == pid and j["state"] == "running" for j in DELETE_JOBS.values()):
            raise ApiError(409, "That playlist is being deleted already: wait for it to finish")
        delete_both_check(pid, svcs)        # (audit 18 Dec: every ticked service asked before the first is deleted)
        jid = secrets.token_hex(6)
        title = (px.playlist(pid) or {}).get("title") or pid
        job = DELETE_JOBS[jid] = {"uid": uid, "pid": pid, "title": title, "state": "running", "step": "Starting…",
                                  "done": [], "error": None, "snapshot": None, "at": now}
    threading.Thread(target=_delete_both, args=(job, px, svcs, folder, keep), daemon=True, name=f"delete-{pid}").start()
    return {"job": jid, "state": "running", "step": job["step"]}


def _delete_both(job, px, svcs, folder, keep=()):
    pid, who = job["pid"], user_info(job["uid"])["name"]

    def say(msg):
        print(f"Delete on both sides ({who}): “{job['title']}” ({pid}): {msg}", flush=True)

    say("started, on " + " and ".join(s.name for s in svcs) + ", then Plex")
    where = None
    # (audit 18 Dec: the job's error is shown to whoever started it, so it follows _route's rule - an ApiError's own
    # words (its plain ones for anyone but the owner) and a service's (TidalError) are theirs; anything else, Plex's
    # words with its request in them or an exception's, is the owner's and the log's)
    owner = job["uid"] == OWNER

    def told(e):
        if isinstance(e, ApiError):
            return str(e) if owner else getattr(e, "plain", None) or str(e)
        if isinstance(e, tidal.TidalError):
            return str(e)
        return f"{type(e).__name__}: {e}" if owner else None
    try:
        for svc in svcs:
            where = svc.name
            job["step"] = f"Deleting on {svc.name}…"
            say(job["step"])
            box = {}

            def one(svc=svc, box=box):
                try:
                    box["sid"] = svc.delete_synced(pid)
                except Exception as e:  # noqa: BLE001 (kept, said below)
                    box["error"] = e
                    if not isinstance(e, ApiError):
                        traceback.print_exc()
            t = threading.Thread(target=one, daemon=True, name=f"delete-{pid}-{svc.key}")
            t.start()
            t.join(SERVICE_DELETE_WAIT)
            if t.is_alive():
                raise ApiError(504, f"{svc.name} didn't answer within {SERVICE_DELETE_WAIT} seconds (it may still finish "
                                    f"there, and then stop syncing)")
            if "error" in box:
                e = box["error"]
                if not isinstance(e, ApiError) and not owner:
                    say(f"FAILED on {svc.name}: {type(e).__name__}: {e}")
                why = told(e) or "the owner can see why in the server's log"
                raise ApiError(getattr(e, "status", None) or 502, why if isinstance(e, ApiError)
                               else f"Couldn't delete it on {svc.name} ({why})")
            job["done"].append(svc.name)
            say(f"deleted on {svc.name} ({box.get('sid') or 'nothing there yet'}), no longer synced")
        where = "Plex"
        job["step"] = "Deleting in Plex…"
        say(job["step"])
        r = delete_playlist(px, pid, folder)
        stop_syncing(pid, keep)
        tidal_waiting.drop_playlist(pid)
        if shares.owner(pid) == job["uid"]:
            shares.drop(pid)
        job.update(state="done", step="Done", snapshot=shown_path(r.get("snapshot"), job["uid"]))
        say(f"deleted in Plex, its songs saved first in {r.get('snapshot')}")
    except Exception as e:  # noqa: BLE001 (a job: kept for the page and printed, never raised)
        if not isinstance(e, ApiError):
            traceback.print_exc()
        why = told(e)
        if why is None:
            say(f"FAILED ({where or 'starting'}): {type(e).__name__}: {e}")
        if where == "Plex":
            why = f"Couldn't delete it in Plex: {why}" if why else \
                "Couldn't delete it in Plex just now (the owner can see why in the server's log)"
        elif why is None:
            why = "Something went wrong on the server (it's in its log)"
        msg = why + (". The Plex playlist wasn't deleted" if where != "Plex" else "")
        if job["done"]:
            msg = f"Deleted on {' and '.join(job['done'])}, but " + msg[0].lower() + msg[1:]
        job.update(state="failed", step="Failed", error=msg)
        say("FAILED: " + msg)


def delete_playlist(plex, pid, folder=None):
    with _write_lock:
        info = plex.playlist(pid)
        snap = snapshot(info["title"], [] if info["smart"] else plex.playlist_items(pid), "before-delete", folder)
        plex.delete_playlist(pid)
        return {"deleted": pid, "snapshot": snap}


# ---------------------------------------------------------------- backups listing
def backup_sources(uid=OWNER):
    every = BACKUP_EXTS["csv"] + BACKUP_EXTS["m3u"]
    if uid == OWNER:
        # (the Playlist Backups folders: CSV files from the CSV one, M3U from the M3U one; the
        # same folder for both: one group, both kinds)
        csv, m3u = backup_folders_of("csv"), backup_folders_of("m3u")
        if csv and csv == m3u:
            roots = [("Backups", csv[0], every)]
        else:
            roots = [("CSV Backups", d, BACKUP_EXTS["csv"]) for d in csv] + [("M3U Backups", d, BACKUP_EXTS["m3u"]) for d in m3u]
        roots.append(("Editor snapshots", snapshots_root(), every))
    else:
        roots = [("Editor snapshots", snapshot_dir(uid), every)]
    out = []
    for label, root, kinds in roots:
        if not os.path.isdir(root):
            continue
        groups = {}
        for dirpath, dirs, files in os.walk(root):
            if dirpath == root and root == snapshots_root() and "users" in dirs:
                dirs.remove("users")  # other people's snapshots
            for f in files:
                if os.path.splitext(f)[1].lower() not in kinds:
                    continue
                ts, name = parse_backup_filename(f)
                groups.setdefault(name, []).append(
                    {"path": shown_path(os.path.join(dirpath, f), uid), "ts": ts.isoformat(sep=" ") if ts else None})
        for g in groups.values():
            g.sort(key=lambda s: s["ts"] or "", reverse=True)
        out.append({"label": label, "playlists": [{"name": n, "snapshots": s}
                                                  for n, s in sorted(groups.items(), key=lambda x: x[0].lower())]})
    return out


def shown_path(path, uid):
    r"""A snapshot's path as this person is shown it: the owner, in full; anyone else, only within their own
    snapshots folder (users\<id>\ under it: "Playlist 2026-11-27.csv"), never the server's folders (audit
    2026-11-27 L6). import_parse takes it back the same way. One outside their folder (a shared playlist's, kept
    in its owner's): just its name."""
    if not path or uid == OWNER:
        return path
    mine = os.path.normcase(os.path.normpath(os.path.abspath(snapshot_dir(uid))))
    full = os.path.normcase(os.path.normpath(os.path.abspath(path)))
    try:
        if os.path.commonpath([full, mine]) == mine:
            return os.path.relpath(os.path.abspath(path), os.path.abspath(snapshot_dir(uid)))
    except ValueError:
        pass
    return os.path.basename(path)


def _allowed_file(path, uid=OWNER):
    """Whether a typed path is a file under one of the person's own folders. Compared as text
    first (abspath and normpath never touch the disk), so a path anywhere else - a network path
    above all, which made realpath connect out to that computer with the account's login - is
    refused without being opened; only one already inside a folder is then resolved, to catch a
    link leading out of it (audit 2026-11-17)."""
    if not isinstance(path, str) or not path or "\x00" in path:
        return False
    roots = (*backup_folders(), snapshots_root()) if uid == OWNER else (snapshot_dir(uid),)

    def inside(p, r):
        try:
            return os.path.commonpath([p, r]) == r
        except ValueError:  # different drives
            return False
    t = os.path.normcase(os.path.normpath(os.path.abspath(path)))
    for root in roots:
        if not root:
            continue
        r = os.path.normcase(os.path.normpath(os.path.abspath(root)))
        if inside(t, r):
            return inside(os.path.normcase(os.path.realpath(path)), os.path.normcase(os.path.realpath(root)))
    return False


def import_parse(body, uid=OWNER):
    if body.get("path"):
        path = body["path"]
        if not isinstance(path, str):
            raise ApiError(400, "Which file?")
        if uid != OWNER and path and not os.path.isabs(path) and not path.startswith(("\\", "/")):
            path = os.path.join(snapshot_dir(uid), path)     # (as /api/backups shows it them: shown_path)
        if not _allowed_file(path, uid):
            raise ApiError(403, "Only files under the backup folders can be opened by path; upload others")
        with open(path, "rb") as f:
            data = f.read()
        filename = path
    else:
        filename = str(body.get("filename") or "upload.csv")
        try:
            data = base64.b64decode(str(body.get("data") or ""))
        except ValueError:
            raise ApiError(400, "The file didn't arrive whole: try again") from None
    kind, entries = parse_file(filename, data)
    lib = library()
    results, tracks = [], {}
    for e in entries:
        r = lib.match(e)
        results.append(r)
        for k in [r["ratingKey"]] + [c["ratingKey"] for c in r["candidates"]]:
            if k and k not in tracks:
                tracks[k] = public_track(lib.get(k), uid == OWNER)
    _, name = parse_backup_filename(filename)
    return {"kind": kind, "name": name, "entries": entries, "results": results, "tracks": tracks}


# ---------------------------------------------------------------- notifications on the phone (push.py)
# Each person's jobs, as their phone shows them: {"id", "kind" (pushmod.KINDS), "title", "text", "done", "total"
# (0: no telling how far), "state": "running" | "done" | "failed", "at"}. One going has a fixed id ("upload",
# "ra:<book>"); one that's ended has its time in its id, so a phone tells of it once. Only their own: a
# download, a book's text or an Audible book is whoever asked for it's; syncs and uploads are the owner's;
# a playlist backup is each person's who's backed up. Ended ones stay listed for RECENT.
push = None
upd = None          # (updates.Updates: the server updating itself; main() starts it)
_njobs = {"tdrAt": 0, "tdr": [], "at": 0, "snap": None}
_nended, _ntdr = {}, {}                 # uid -> [ended jobs]; uid -> {Tidarr id: failed?} of the downloads going
_ntdr_at = {}                           # uid -> when their downloads going were first seen (for the Atmos count at the end)
_njobs_lock = threading.Lock()


def _firebase_key():
    k = auth.settings.get("firebaseKey")
    try:
        return dpapi.unprotect(k) if k else None
    except (OSError, ValueError):
        return None


def notify_kinds(uid):
    """The kinds of job this person can have at all (their phone's switches)."""
    if uid == OWNER:
        return list(pushmod.KINDS)
    return ["yearvideo"] + [k for k, ok in (("tidarr", may(uid, "tidal.download")), ("backup", may(uid, "backups")),
                            ("audible", may(uid, "audible")), ("readalong", can_readalong(uid))) if ok]


def jobs_snapshot():
    """What's going on that a phone could be told of (not who's playing what: that asks Plex). Tidarr's
    queue is asked every 4 s while it has something, else every 20 s; the whole thing at most every 2 s."""
    with _njobs_lock:
        now = time.time()
        if _njobs["snap"] and now - _njobs["at"] < 2:
            return _njobs["snap"]
        out = {"at": now, "syncs": [], "uploads": None, "downloads": [], "readalong": None, "audible": None, "backup": None,
               "tidalpay": mirror.alert()}
        for key, fn in (("audible", lambda: aud.activity(RECENT) if aud else None),
                        ("readalong", lambda: reading.activity(RECENT) if reading else None),
                        ("backup", lambda: pbk.view() if pbk else None)):
            try:
                out[key] = fn()
            except Exception:
                traceback.print_exc()
        for sv in SERVICES.values():
            b, last = sv.backup, sv.last_sync
            if sv.syncing or (b and b.running):
                out["syncs"].append({"svc": sv.key, "name": sv.name, "running": True, "progress": (b and b.progress) or sv.preparing})
            elif last and now - last["at"] < RECENT:
                out["syncs"].append({"svc": sv.key, "name": sv.name, "running": False, **last})
        u = SERVICES["ytm"].upload_job
        if u and (u["running"] or now - (u.get("endedAt") or 0) < RECENT):
            out["uploads"] = dict(u, errors=list(u["errors"]))
        c = tidarr_cfg()
        if c.get("url") and c.get("key") and now - _njobs["tdrAt"] >= (4 if _njobs["tdr"] else 20):
            _njobs["tdrAt"] = now
            try:
                q = tidarr_client().queue(timeout=5)
                tidarr_got.saw(q)
                _njobs["tdr"] = [{"id": i, **x, "by": _tidarr_by.get(str(i))} for i, x in q.items() if x["state"] != "finished"][:100]
            except (tidarr.TidarrError, OSError):
                pass
        out["downloads"] = _njobs["tdr"]
        _njobs.update(at=now, snap=out)
        return out


def notify_jobs(uid, s):
    jobs, own, now = [], uid == OWNER, s["at"]

    def J(**k):
        jobs.append({"done": 0, "total": 0, "state": "running", "text": "", "at": int(now), **k})
    if own:
        for x in s["syncs"]:
            if x.get("running"):
                p = x.get("progress") or {}
                counting = bool(p.get("total")) and str(p.get("step") or "").startswith("Finding")
                J(id="sync:" + x["svc"], kind="sync", title=f"Syncing to {x['name']}",
                  text=f"{p.get('title') or ''} ({p.get('index', 0) + 1} of {p.get('count', 1)}): {p.get('step') or ''}" if p else "Starting…",
                  done=int(p.get("done") or 0) if counting else 0, total=int(p.get("total") or 0) if counting else 0)
            else:
                J(id=f"sync:{x['svc']}:{int(x.get('at') or 0)}", kind="sync", state="failed" if x.get("error") else "done",
                  title=f"{x['name']} sync finished", at=int(x.get("at") or now),
                  text=_n(x.get("count") or 0, "playlist") + (f", {x['failed']} failed" if x.get("failed") else "")
                  + (f": {x['error']}" if x.get("error") else ""))
        u = s["uploads"]
        if u and u.get("running"):
            sending = (u.get("done") or 0) < (u.get("total") or 0)
            J(id="upload", kind="upload", title="Uploading to YouTube Music",
              text=(f"{u['done'] + 1} of {u['total']}" + (f", “{u['title']}”" if u.get("title") else "")) if sending else str(u.get("step") or ""),
              done=int(u.get("done") or 0) if sending else 0, total=int(u.get("total") or 0) if sending else 0)
        elif u:
            bad = len(u.get("errors") or [])
            J(id=f"upload:{int(u.get('endedAt') or 0)}", kind="upload", state="failed" if bad else "done", title="Uploads finished",
              at=int(u.get("endedAt") or now), text=_n(u.get("found") or 0, "upload") + " ready and used" + (f", {bad} failed" if bad else ""))
    going = [x for x in s["downloads"] if x.get("by") == uid and not x.get("error")]
    if going:
        x, pr = going[0], going[0].get("progress")
        one = len(going) == 1 and pr and len(pr) == 2 and pr[1]
        J(id="tidarr", kind="tidarr", title="Downloading from Tidal",
          text=(x.get("title") or "A download") + (f" · and {len(going) - 1} more" if len(going) > 1 else ""),
          done=int(pr[0]) if one else 0, total=int(pr[1]) if one else 0)
    jobs.extend(_nended.get(uid) or [])
    ra = s["readalong"]
    if ra:
        for x in ra.get("going") or []:
            if x.get("by") == uid:
                first = x.get("place") == 0
                J(id="ra:" + str(x.get("iid")), kind="readalong", title=x.get("title") or "A book",
                  text="Making its read-along text" if first else "Waiting its turn for read-along text",
                  done=int((x.get("progress") or 0) * 1000) if first else 0, total=1000 if first else 0)
        for x in ra.get("ended") or []:
            if x.get("by") == uid and x.get("result") in ("done", "failed"):
                J(id=f"ra:{x.get('iid')}:{int(x.get('at') or 0)}", kind="readalong", state=x["result"], title=x.get("title") or "A book",
                  at=int(x.get("at") or now), text="Read-along text made" if x["result"] == "done" else f"Read-along text failed: {x.get('error') or ''}")
    au = s["audible"]
    if au and (own or may(uid, "audible")):
        j = au.get("job")
        if j and uid in (j.get("uids") or []):
            dl = j.get("phase") == "downloading"
            J(id="audible", kind="audible", title=(j.get("title") or "A book") if dl else "Looking in Audible for new books",
              text=("Downloading from Audible" + (f" · {j.get('n')} of {j.get('of')}" if (j.get("of") or 0) > 1 else "")) if dl else "")
        for x in au.get("recent") or []:
            if x.get("uid") == uid:
                J(id=f"audible:{x.get('asin')}:{int(x.get('at') or 0)}", kind="audible", state="done" if x.get("ok") else "failed",
                  title=x.get("title") or x.get("asin") or "A book", at=int(x.get("at") or now),
                  text="Downloaded from Audible" if x.get("ok") else f"Couldn't download: {x.get('error') or ''}")
    b = s["backup"]
    if b and (own or may(uid, "backups")):
        j = b.get("job")
        if j and uid in j["uids"] and uid not in j["done"]:
            J(id="backup", kind="backup", title="Backing up your playlists", text="Under way" if j.get("now") == uid else "Waiting its turn")
        last = next((p.get("last") for p in b.get("people") or [] if p["uid"] == uid), None)
        if last and now - (last.get("at") or 0) < RECENT and not (j and uid in j["uids"] and uid not in j["done"]):
            J(id=f"backup:{int(last['at'])}", kind="backup", state="done" if last.get("ok") else "failed", at=int(last["at"]),
              title="Playlists backed up" if last.get("ok") else "Playlist backup failed",
              text=f"{_n(last.get('playlists') or 0, 'playlist')}, {_n(last.get('songs') or 0, 'song')}" if last.get("ok") else str(last.get("error") or ""))
    for (who, y), x in list(_yv["jobs"].items()):
        # (their year as a video, being made in the background: told when it's ready)
        if who != uid or not x.get("made"):
            continue
        if x["state"] in ("waiting", "making"):
            J(id=f"yv:{y}", kind="yearvideo", title=f"Making your {y} video", text=x.get("step") or "")
        elif now - (x.get("endedAt") or 0) < RECENT:
            ok = x["state"] == "ready"
            J(id=f"yv:{y}:{int(x['endedAt'])}", kind="yearvideo", state="done" if ok else "failed", at=int(x["endedAt"]),
              title=f"Your {y} video is ready" if ok else f"Couldn't make your {y} video",
              text=f"Library › Made for You › {y} › Share as a Video" if ok else (x.get("error") or ""))
    for jid, y, at in yv_auto_jobs(uid, now):
        J(id=jid, kind="yearvideo", state="done", at=at, title=f"Your {y} in music is ready",
          text=f"Your year as a video: Library › Made for You › {y} › Share as a Video")
    tp = s.get("tidalpay")
    if own and tp and now - tp["at"] < RECENT:
        # (Pay Back on Tidal's Live Check: Tidal not playing along with the owner, even after trying again)
        J(id=tp["id"], kind="tidalpay", state="failed", at=int(tp["at"]), title="Not playing on Tidal",
          text=f"{tp['why']}: {tp['song']}")
    an = ai_helper.note() if own else None
    if an and now - an["at"] < RECENT:
        # (the AI helper's model retired, about to be, or switched: aihelp.py check, once a day)
        J(id=f"aihelper:{int(an['at'])}", kind="aihelper", state="done" if an["moved"] else "failed", at=int(an["at"]),
          title="AI Helper switched models" if an["moved"] else "AI Helper needs another model", text=an["text"])
    allowed = notify_kinds(uid)
    return [j for j in jobs if j["kind"] in allowed]


def _atmos_said(since):
    """For the end of a person's downloads: whether they came in Dolby Atmos (songs in it in the music folder since
    they started, still Atmos or made stereo here) or stereo (4 Dec 2026: the user wants to know). Said only when
    looked at; someone else's download at the same time could be counted too."""
    # (the music folder is walked for it, in whoever's request it is: given 4 s, and the note goes without it if a
    # big or sleepy drive takes longer: audit 4 Dec)
    box = []

    def look():
        try:
            box.append(_atmos.atmos_since(since) if _atmos is not None and atmos_locate() else None)
        except Exception as e:          # (the note goes without it)
            print(f"Couldn't count Dolby Atmos downloads ({e})", flush=True)
    th = threading.Thread(target=look, daemon=True)
    th.start()
    th.join(4)
    n = box[0] if box else None
    if n is None:
        return ""
    if not n:
        return " · stereo"
    return f" · Dolby Atmos ({_n(n, 'song')}{', being made stereo' if atmos_on() else ', left as Atmos'})"


def _notify_tidarr_ends(uid, s):
    """A person's Tidarr downloads all done (none of theirs left going): one ended job for the lot."""
    now, mine = s["at"], {str(x["id"]): bool(x.get("error")) for x in s["downloads"] if x.get("by") == uid}
    was = _ntdr.setdefault(uid, {})
    if not was and mine:
        _ntdr_at[uid] = now
    for k, bad in mine.items():             # (only ones seen going: one that failed long ago and sits in the queue isn't news)
        if not bad:
            was[k] = False
        elif k in was:
            was[k] = True
    ended = [j for j in _nended.get(uid) or [] if now - j["at"] < RECENT]
    if was and not any(not bad for bad in mine.values()):
        failed = sum(1 for bad in was.values() if bad)
        ended.append({"id": f"tidarr:{int(now)}", "kind": "tidarr", "state": "failed" if failed else "done", "done": 0, "total": 0, "at": int(now),
                      "title": "Tidal downloads finished", "text": _n(len(was) - failed, "download") + (f", {failed} failed" if failed else "")
                      + (_atmos_said(_ntdr_at.get(uid) or now) if len(was) > failed else "")})
        was.clear()
        _ntdr_at.pop(uid, None)
    _nended[uid] = ended


def notify_watch():
    """Nudges each person's phones when their jobs change: at once when one starts, ends or goes (urgent),
    and as one moves on (a twentieth further, or its line changed) at most every 15 s. Asks nothing while
    no phone is registered or push isn't set up."""
    seen, soft_at = {}, {}
    while True:
        busy = False
        try:
            ppl = push.people() if push and push.app_config() else {}
            if ppl:
                s = jobs_snapshot()
                for uid, kinds in ppl.items():
                    _notify_tidarr_ends(uid, s)
                    jobs = [j for j in notify_jobs(uid, s) if j["kind"] in kinds]
                    busy = busy or any(j["state"] == "running" for j in jobs)
                    hard = {(j["id"], j["state"], j["kind"]) for j in jobs}
                    soft = {(j["id"], (j["done"] * 20 // j["total"]) if j["total"] else j["text"], j["kind"]) for j in jobs if j["state"] == "running"}
                    old = seen.get(uid)
                    seen[uid] = (hard, soft)
                    if old is None:                     # (the first look, after a restart: only what's going now)
                        old = (hard - {h for h in hard if h[1] == "running"}, soft)
                    if hard != old[0]:
                        push.nudge(uid, {h[2] for h in hard ^ old[0]}, urgent=True)
                        soft_at[uid] = time.time()
                    elif soft != old[1]:
                        if time.time() - soft_at.get(uid, 0) >= 15:
                            push.nudge(uid, {x[2] for x in soft ^ old[1]})
                            soft_at[uid] = time.time()
                        else:
                            seen[uid] = (hard, old[1])   # (told later: the change isn't forgotten)
                for uid in [u for u in seen if u not in ppl]:
                    seen.pop(uid, None)
        except Exception:
            traceback.print_exc()
        time.sleep(4 if busy else 20)


# ---------------------------------------------------------------- HTTP
class ApiError(Exception):
    def __init__(self, status, msg, plain=None):
        """plain: what anyone but the owner is told instead of msg, when msg names what's the owner's to see
        (a folder on the server, Plex's or ffmpeg's own error text, an address inside the home network). The
        owner gets msg; the log has it too (audit 2026-11-27 L6, L7, L13)."""
        super().__init__(msg)
        self.status, self.plain = status, plain


def public():
    """{"host": public name, "proxy": IP of the reverse proxy}, or {} when not set up."""
    p = auth.settings.get("public") or {}
    return p if p.get("host") and p.get("proxy") else {}


# (Docker, 23 Dec 2026: the port people reach it on may not be the one it listens on - "8775:8765" - and the
# machine's name isn't the container's. STORMAMP_HOST_PORTS / STORMAMP_HOST_NAMES add those, comma-separated.
# Never set on Windows: nothing changes there.)
_HOST_PORTS = {p.strip() for p in os.environ.get("STORMAMP_HOST_PORTS", "").split(",") if p.strip()}
_HOST_NAMES = {n.strip().lower() for n in os.environ.get("STORMAMP_HOST_NAMES", "").split(",") if n.strip()}


def host_ok(header, via_proxy=False):
    """Accept the Host header only for names that really are this machine.

    IP literals, localhost and this PC's own name are fine. Any other name could be a
    DNS-rebinding attack (an outside site pointing its domain at this IP), so refuse it.
    Requests through the reverse proxy must be for the public name, and only that.
    """
    h = (header or "").strip().lower()
    if via_proxy:
        return h == public()["host"]
    if h.startswith("["):  # [::1]:8765
        host, _, port = h[1:].partition("]")
        port = port.lstrip(":")
    else:
        host, _, port = h.partition(":")
    if port != str(PORT) and port not in _HOST_PORTS:
        return False
    try:
        ip = ipaddress.ip_address(host)
        return LAN or ip.is_loopback
    except ValueError:
        pass
    if host == "localhost":
        return True
    name = socket.gethostname().lower()
    return LAN and host in {name, f"{name}.local", f"{name}.lan", f"{name}.home", socket.getfqdn().lower()} | _HOST_NAMES


def lan_addresses():
    ips = set()
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 9))  # no packet is sent; just picks the outgoing interface
            ips.add(s.getsockname()[0])
    except OSError:
        pass
    try:
        ips.update(a for a in socket.gethostbyname_ex(socket.gethostname())[2] if not a.startswith("127."))
    except OSError:
        pass
    return sorted(ips)


_command_id = itertools.count(1)


def plexamp_for(ip):
    """The Plexamp running on the device at `ip`, as Plex lists it, or None."""
    own = set(lan_addresses())
    local = ipaddress.ip_address(ip).is_loopback or ip in own
    for c in plex.clients():
        if c.get("product") == "Plexamp" and c.get("address") in (own if local else {ip}):
            return {**c, "address": "127.0.0.1"} if local else c
    return None


def play_track(ip, rating_key):
    if not re.fullmatch(r"\d+", str(rating_key)):
        raise ApiError(400, "Bad track id")
    player = plexamp_for(ip)
    if not player:
        raise ApiError(404, "Plexamp isn't running on this device")
    play_on(player, plex.machine_id, rating_key, next(_command_id))
    return {"player": player.get("name")}


# ---------------------------------------------------------------- Sign in with Plex
USER_RECHECK = 600     # s between checks that someone still has access to the Plex server
PIN_COOKIE = "ppe_pin"
_pins, _pin_starts, _checked = {}, {}, {}
_pin_lock = threading.Lock()


def plex_client_id():
    """This app's own id at plex.tv (made once)."""
    cid = auth.settings.get("plexClientId")
    if not cid:
        cid = "playlists-" + secrets.token_hex(12)
        auth.save_setting("plexClientId", cid)
    return cid


def music_keys(px):
    return {s["key"] for s in px.music_sections()}


def music_needed():
    """The music libraries someone must have in Plex to use StormAmp: every one it uses. One just unticked counts until its
    songs are out of the library here, so nobody sees them who hasn't got them in Plex."""
    keys, off = music_keys(plex), music_off(plex)
    if _lib["lib"] is not None:
        off = off & _lib.get("off", frozenset())
    need = {k for k in keys if str(k) not in off}
    if keys and not need:
        raise PlexError(NONE_TICKED)
    return need


PINS_PER_IP = 5
_proof_asks, _party_asks, _watch_asks = {}, {}, {}
# party guests (audit 2026-11-27 L5): joins from one address, searches and adds by each guest. What a guest can do
# is as it was; only how often (party.py has how many from one address, and how many songs in one go)
_party_guest_joins, _party_guest_finds, _party_guest_adds = {}, {}, {}
PARTY_GUEST_JOINS = (30, 600)      # guest joins from one address, in s (a houseful shares one: party.py GUESTS_PER_IP)
PARTY_GUEST_FINDS = (30, 60)       # searches by one guest, in s
PARTY_GUEST_ADDS = (30, 600)       # songs added by one guest, in s


def _under(seen, key, most, secs):
    """Fewer than `most` noted for `key` in the last `secs` seconds? (Looked at only: _within(seen, key, 1 << 30,
    secs) notes one. For limits on what went wrong - a wrong PIN, a code that's no party - so that doing it right,
    however often, is never what gets someone turned away: deep review 2026-11-21.)"""
    now = time.time()
    with _pin_lock:
        return len([t for t in seen.get(key, []) if t > now - secs]) < most


_TAILNETS = (ipaddress.ip_network("100.64.0.0/10"), ipaddress.ip_network("fd7a:115c:a1e0::/48"))


def _tailnet(addr):
    """Is this a Tailscale address (what a request straight over its encrypted link comes from)?"""
    try:
        a = ipaddress.ip_address(str(addr).split("%")[0])
    except ValueError:
        return False
    if a.version == 6 and a.ipv4_mapped:
        a = a.ipv4_mapped
    return any(a.version == n.version and a in n for n in _TAILNETS)


def _within(seen, key, most, secs):
    """Fewer than `most` asks from `key` in the last `secs` seconds (and this one counted)?"""
    now = time.time()
    with _pin_lock:
        recent = [t for t in seen.get(key, []) if t > now - secs]
        if len(recent) >= most:
            seen[key] = recent
            return False
        seen[key] = recent + [now]
        if len(seen) > 5000:
            for k in [k for k, v in seen.items() if not v or v[-1] < now - secs]:
                del seen[k]
        return True


NOTFOUND_LINES = 5          # POSTs turned away (no one signed in: 401; not there: 404), logged a minute, of each
_notfound_log = {c: {"at": 0.0, "n": 0, "skipped": 0} for c in ("401", "404")}
_notfound_lock = threading.Lock()


def _notfound_log_ok(code="404"):
    """May this turned-away request go in the log? NOTFOUND_LINES a minute of each kind; the first after a minute
    that had more says how many weren't logged."""
    now = time.time()
    with _notfound_lock:
        s = _notfound_log[code]
        if now - s["at"] >= 60:
            if s["skipped"]:
                sys.stderr.write(f"({s['skipped']} more requests turned away ({'not signed in' if code == '401' else 'not there'})"
                                 f" weren't logged)\n")
            s.update(at=now, n=0, skipped=0)
        if s["n"] >= NOTFOUND_LINES:
            s["skipped"] += 1
            return False
        s["n"] += 1
        return True


# Owner PIN (audit 2026-11-20): optional, off until the owner sets one (Settings > Owner PIN). Kept as a salted
# PBKDF2 hash in settings, never the PIN itself. Since 27 November 2026 anyone can set one of their own (Settings >
# Profile PIN, audit M12): the owner's still in "ownerPin", everyone else's in "profilePins" by who they are. Each
# person's wrong tries are counted apart, so someone guessing at one person's can't lock another out.
OWNER_PIN_TRIES = 5            # wrong tries from one address in 15 minutes (at one person's PIN)
OWNER_PIN_ALL = 30             # wrong tries from everywhere in an hour (addresses can be changed: 10,000 PINs can't be gone through)


def _pin_key(uid, ip):
    return ip if uid == OWNER else f"{uid}|{ip}"


def owner_pin_tries_left(ip, uid=OWNER):
    return (_under(_owner_pin_tries, _pin_key(uid, ip), OWNER_PIN_TRIES, 900)
            and _under(_owner_pin_tries, _pin_key(uid, "*"), OWNER_PIN_ALL, 3600))


def owner_pin_wrong(ip, uid=OWNER):
    _within(_owner_pin_tries, _pin_key(uid, ip), 1 << 30, 900)
    _within(_owner_pin_tries, _pin_key(uid, "*"), 1 << 30, 3600)
_owner_pin_tries = {}
_pin_try_lock = threading.Lock()


def owner_pin_try(pin, ip, uid=OWNER):
    """One try at this person's PIN: True, False (counted), or None - too many wrong ones. One at a time: tries
    sent together were each looked at, then slowly checked, and only then counted, so 9 got through a limit of 5
    (audit 4 Dec)."""
    with _pin_try_lock:
        if not owner_pin_tries_left(ip, uid):
            return None
        ok = owner_pin_ok(pin, uid)
        if not ok:
            owner_pin_wrong(ip, uid)     # (only wrong ones count: the right one never locks anyone out)
        return ok


def _pin_of(uid):
    if uid == OWNER:
        return auth.settings.get("ownerPin") or {}
    return (auth.settings.get("profilePins") or {}).get(uid) or {}


def _save_pin(uid, rec):
    """This person's PIN record ({"salt", "hash"}), or None: none."""
    if uid == OWNER:
        return auth.save_setting("ownerPin", rec)
    pins = {k: v for k, v in (auth.settings.get("profilePins") or {}).items() if k != uid}
    if rec:
        pins[uid] = rec
    auth.save_setting("profilePins", pins or None)


def owner_pin_set(uid=OWNER):
    return bool(_pin_of(uid).get("hash"))


def _pin_hash(pin, salt):
    return hashlib.pbkdf2_hmac("sha256", pin.encode(), bytes.fromhex(salt), 200_000).hex()


# ---- setting up a TV from a phone (audit 2026-11-27, M15; tizen/launcher.js, app.js tvSetupDialog)
# The TV makes up a code, shown on its screen as ABC-DEF-GHJ, which only the screen and whoever types it in on a phone
# (claim) ever see. How it goes since 30 Nov 2026 (audit 2026-11-30, finding 10: before, the first three characters
# were the TV's name for this and went to everything that answered as StormAmp, and what was signed said nothing of
# WHICH server was answering, so something on the network that the TV found first could take the TV's place here,
# pass the TV's questions on, show it this server's own proof, and keep the ticket):
# - no part of the code is ever sent. Both ends make a key from all nine characters (tv_key: slowly, so that trying
#   every code against something overheard takes years, not minutes), and everything below is signed with that;
# - the TV tells each StormAmp it finds a name made from the key AND the address it found that one at (wait). So what
#   it tells one is no use at another: a name passed on to here from somewhere else never fits a code typed here,
#   and nothing else can take the TV's place. Getting in its way is another matter, and only made hard: every ask
#   says in its Accept header which address the TV meant it for (_tv_meant), so an ask the TV was sent on to here
#   with by a redirect is left alone; each TV address has its own places, one for each of this server's addresses
#   it found, and its own allowance, so nothing at another address can use them up; and a TV whose code has been
#   typed in keeps its place whatever is said afterwards; and one TV address has four places at most (TV_PLACES).
#   What's left: twenty different addresses can still hold every place (TV_WAITING_MAX), for as long as they go
#   on saying they're waiting, and the address is then typed on the TV instead;
# - this server only ever speaks for its OWN address: the one the TV's connection really arrived at (_tv_own: not
#   the Host it was called by, which whoever passes a question on can write as they like). The code typed in is
#   tried against the waiting TVs with that address (claim); the proof it then gives the TV (done) signs it too,
#   and the TV checks it against the address it is talking to. A proof passed on by something in between is for the
#   wrong address, and it is only given to the TV's own address anyway;
# - the TV, satisfied, proves it has the code too (ticket) and gets a one-time ticket sealed with the key, which
#   nothing but the TV can open; its page here (tv.html) swaps it for a sign-in (finish), from the TV's address only.
# A mistyped code fits no waiting TV: the phone's told at once. A TV app from before this asks the old way (no v=2):
# it's never answered the old way, see _tv_setup_open.
TV_CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
TV_WAIT_SECS = 900          # a waiting TV is forgotten this long after it last said so
TV_WAITING_MAX = 20         # TVs waiting at once
# (of this server's own addresses, how many one TV address may be waiting at. A TV needs one for each address of the
# server it can reach: one, or two on a PC with two network cards. Four leaves room; without a limit, one program on
# the server's own PC, where every 127.x.x.x address is the server's, could hold all twenty places from one address)
TV_PLACES = 4
TV_TICKET_SECS = 300
TV_WRONG_MOST = 10          # wrong codes from one person in 15 minutes
TV_KEY_ROUNDS = 10_000      # (as tizen/setup.js ROUNDS and SALT: the two must agree. 16 ms in this PC's browser
TV_KEY_SALT = b"StormAmp TV set-up 2"   # engine, not yet timed on a real TV; GPU-years to try every code)
_tv_waiting, _tv_tickets, _tv_results = {}, {}, {}
_tv_lock = threading.Lock()
_tv_wait_asks, _tv_wrong, _tv_old_said = {}, {}, {}


def tv_code(code):
    """(its first three, the rest) from a code as typed (dashes, spaces and case don't matter), or None."""
    c = re.sub(r"[\s-]", "", str(code or "")).upper()
    return (c[:3], c[3:]) if len(c) == 9 and all(ch in TV_CODE_CHARS for ch in c) else None


def tv_key(code):
    """The key both ends make from a TV's whole code (nine characters, no dashes): 64 hex."""
    return hashlib.pbkdf2_hmac("sha256", code.encode("ascii"), TV_KEY_SALT, TV_KEY_ROUNDS).hex()


def tv_mac(secret, what):
    return hmac.new(secret.encode("ascii"), what.encode("ascii"), hashlib.sha256).hexdigest()


def tv_handle(key, own):
    """A waiting TV's name at the StormAmp it found at `own` (address:port): only the code's key makes it."""
    return tv_mac(key, f"wait|{own}")[:32]


def tv_seal(key, own, h, n, ticket):
    """A ticket sealed for the TV: each of its bytes mixed with a pad made from the key and the two numbers for this
    ask (n: the TV's and, after a "|", this server's for this typing-in of the code. One ticket is given for each
    typing-in, so no pad is ever used twice), and a signature over the result."""
    pad = bytes.fromhex(tv_mac(key, f"seal|{own}|{h}|{n}"))
    raw = ticket.encode("ascii")
    if len(raw) > len(pad):
        raise ValueError("a ticket longer than its pad")
    sealed = bytes(a ^ b for a, b in zip(raw, pad)).hex()
    return {"sealed": sealed, "tag": tv_mac(key, f"sealed|{own}|{h}|{n}|{sealed}")}


def _tv_tidy(now):
    for k in [k for k, w in _tv_waiting.items() if w["seen"] < now - TV_WAIT_SECS]:
        del _tv_waiting[k]
    for k in [k for k, t in _tv_tickets.items() if t["exp"] < now]:
        del _tv_tickets[k]
    for k in [k for k, r in _tv_results.items() if r["at"] < now - TV_WAIT_SECS]:
        del _tv_results[k]


def owner_pin_ok(pin, uid=OWNER):
    c = _pin_of(uid)
    return bool(c.get("hash")) and secrets.compare_digest(_pin_hash(str(pin), c.get("salt", "")), c["hash"])


PINS_STARTS = 10           # sign-ins started from one network in 15 minutes
OUTSIDE_STARTS = 60        # sign-ins started from outside the home network in a minute, in all
PIN_CAP = 2000             # sign-ins in progress at once (more than OUTSIDE_STARTS x 15 minutes can make)


def signin_net(ip):
    """What a sign-in's limits go by: the address, or for IPv6 its /64 (a device chooses the rest itself)."""
    try:
        a = ipaddress.ip_address(str(ip))
        if a.version == 6 and a.ipv4_mapped:
            a = a.ipv4_mapped
        return str(a) if a.version == 4 else str(ipaddress.ip_network((a, 64), strict=False))
    except ValueError:
        return str(ip)


def ytm_plain_http():
    """May a YouTube sign-in be handed over on the plain http address, at home? {"on"}, or None on Windows, where
    it's never offered: a browser on the StormAmp PC itself, or its sign-in window, does there. A Linux server often
    has neither, nor an https address, so its owner can choose to (off unless they do, 23 Dec 2026)."""
    return None if os.name == "nt" else {"on": auth.settings.get("ytmPlainHttp") is True}


def signin_home(ip):
    """An address on the home network (or this PC): its sign-ins aren't held up by a flood from outside."""
    try:
        a = ipaddress.ip_address(str(ip))
        if a.version == 6 and a.ipv4_mapped:
            a = a.ipv4_mapped
        return a.is_private or a.is_loopback or a.is_link_local
    except ValueError:
        return False


def start_plex_signin(ip, forward_url, link=False):
    """A new sign-in: (nonce for the browser's cookie, Plex's sign-in page URL), or with
    `link` (a TV) the short code to type in at plex.tv/link in place of the URL."""
    # Nobody's sign-in in progress is ever pushed out by other people starting theirs (2026-11-21). Three limits:
    #  - by network (signin_net: an address, or an IPv6 /64 - one device has as many IPv6 addresses as it likes):
    #    PINS_STARTS starts in 15 minutes, and PINS_PER_IP in progress, its own oldest let go for a new one;
    #  - from outside the home network, OUTSIDE_STARTS a minute in all. Past that a new one from outside waits
    #    (429); ones from home are never held up by it;
    #  - PIN_CAP in progress altogether. With a sign-in lasting 15 minutes, OUTSIDE_STARTS a minute can never
    #    reach it, so room never has to be made by letting someone else's go. (It was 200, with room made by
    #    letting the oldest go: enough addresses - an IPv6 device alone - kept everyone's from finishing.)
    now = time.time()
    net = signin_net(ip)
    with _pin_lock:
        recent = [t for t in _pin_starts.get(net, []) if t > now - 900]
        if len(recent) >= PINS_STARTS:
            raise ApiError(429, "Too many sign-in attempts. Try again in a few minutes.")
        outside = None
        if not signin_home(ip):
            outside = [t for t in _pin_starts.get("*outside", []) if t > now - 60]
            if len(outside) >= OUTSIDE_STARTS:
                raise ApiError(429, "A lot of people are signing in just now. Try again in a minute.")
            _pin_starts["*outside"] = outside + [now]
        _pin_starts[net] = recent + [now]
        if len(_pin_starts) > 5000:         # (the starts of networks not seen for 15 minutes: forgotten)
            for k in [k for k, v in _pin_starts.items() if not v or v[-1] < now - 900]:
                del _pin_starts[k]
        for k in [k for k, v in _pins.items() if v["exp"] < now]:
            del _pins[k]
        mine = sorted((v["exp"], k) for k, v in _pins.items() if v.get("ip") == net)
        for _, k in mine[:max(0, len(mine) - PINS_PER_IP + 1)]:
            del _pins[k]
        if len(_pins) >= PIN_CAP:           # (not reachable from outside: see above. From home alone, then: refused)
            raise ApiError(429, "A lot of people are signing in just now. Try again in a minute.")
    ip = net
    cid = plex_client_id()
    try:
        pin = plexauth.new_pin(cid, strong=not link)
    except plexauth.PlexAuthError as e:
        raise ApiError(502, str(e))
    nonce = secrets.token_urlsafe(24)
    with _pin_lock:
        _pins[nonce] = {"id": pin["id"], "exp": now + 900, "ip": ip}
    return nonce, pin["code"] if link else plexauth.auth_url(cid, pin["code"], forward_url)


def finish_plex_signin(nonce, home=False):
    """(user id, name) once the person has signed in on Plex's page. Only accounts the
    Plex server is shared with (including its music) get in. With `home` (a page that can show Select User): an
    account in a Plex Home gives ("home", the device's new home key, its users) instead, for them to pick from."""
    with _pin_lock:
        pending = _pins.get(nonce or "")
    if not pending or pending["exp"] < time.time():
        raise ApiError(400, "The Plex sign-in expired. Try again.")
    cid = plex_client_id()
    try:
        token = plexauth.pin_token(cid, pending["id"])
    except plexauth.PlexAuthError as e:
        raise ApiError(502, str(e))
    if not token:
        raise ApiError(401, "The Plex sign-in wasn't finished. Try again.")

    def checked():
        with _pin_lock:
            _pins.pop(nonce, None)
    if home:
        h = plex_home_start(token)
        if h:
            checked()
            return ("home",) + h
    return plex_token_signin(token, checked)


# ---------------------------------------------------------------- Plex Home: Select User (26 Dec 2026)
# An account in a Plex Home can be any of its users, managed ones too, as in Plex's own apps: after Plex's sign-in,
# Select User (the PIN asked for in StormAmp when they have a Home PIN), with "Always use this account" (the device's
# choice, kept in the page); then Switch User in Activity, from whoever's in. The account's plex.tv token is kept for
# that, encrypted, with the device (auth.Homes, its key in the HOME_COOKIE): the user's choice, switching instant as
# in Plex. Only someone signed in on that device through it can switch (a device signed out from Signed-In Devices
# can't come back in this way), and only for SESSION_DAYS unused. A StormAmp Profile PIN is asked for too, when the
# Home user has no Home PIN (but not for the account itself, picked straight after its own sign-in): a Home user can become the owner, as in Plex, and that's
# what the owner's PIN is for.
HOME_COOKIE = "ppe_home"
HOME_WRONG = 5                 # wrong Home PINs from one device in 15 minutes
_home_wrongs = {}              # home key's hash -> times of wrong Home PINs
_home_people = {}              # home key's hash -> its users as plex.tv last gave them (their pictures)


def _hk(key):
    return hashlib.sha256((key or "").encode()).hexdigest()


def home_uid(u):
    """The StormAmp person a Home user signs in as: the owner's Plex account is the owner."""
    return OWNER if str(u["id"]) == str(auth.settings.get("ownerPlexId") or "") else "plex:" + str(u["id"])


def plex_home_start(token):
    """Just signed in with Plex: (the device's new home key, the Home's users) when the account is in a Plex Home of
    two or more, else None - signed in as the account, as always. A Home plex.tv won't list isn't a reason to stop."""
    cid = plex_client_id()
    try:
        people = plexauth.home_users(cid, token)
    except plexauth.PlexAuthError as e:
        print(f"Plex Home: couldn't list its users ({e}): signing in as the account", flush=True)
        return None
    if len(people) < 2:
        return None
    try:
        acct = plexauth.account(cid, token)
    except plexauth.PlexAuthError as e:
        raise ApiError(502, str(e))
    key = homes.add(acct["id"], token)
    _home_people[_hk(key)] = people
    return key, people


def _home_pin_needed(u, h, caller):
    """"plex" (their Home PIN), "stormamp" (their Profile PIN here) or None, to pick this Home user from here."""
    target = home_uid(u)
    if target == caller:
        return None
    if u.get("protected"):
        return "plex"
    # (the account itself, picked just after its own sign-in, has proved who it is: not once someone else is in)
    if not (caller is None and str(u["id"]) == str(h.get("acct"))) and owner_pin_set(target):
        return "stormamp"
    return None


def home_view(people, h, caller):
    """The Home's users for Select User: no plex.tv addresses, no tokens."""
    return [{"id": u["id"], "name": u["name"], "admin": bool(u.get("admin")), "managed": bool(u.get("restricted")),
             "face": bool(u.get("thumb")), "current": bool(caller) and home_uid(u) == caller,
             "pin": _home_pin_needed(u, h, caller)} for u in people]


def plex_home_users(key, caller):
    """(entry, its plex.tv token, the Home's users, asked of plex.tv now)."""
    if not homes.can(key, caller):
        raise ApiError(404, "Sign in with Plex to pick from your Plex Home.")
    h, tok = homes.get(key)
    if not h:
        raise ApiError(404, "Sign in with Plex to pick from your Plex Home.")
    try:
        people = plexauth.home_users(plex_client_id(), tok)
    except plexauth.PlexAuthError as e:
        if getattr(e, "status", None) in (401, 403):
            homes.drop(key)
            raise ApiError(401, "Plex has signed this device out of your Plex Home. Sign in with Plex again.")
        raise ApiError(502, str(e))
    _home_people[_hk(key)] = people
    return h, tok, people


def plex_home_pick(key, caller, user_id, pin, ip, check=False):
    """Become this Home user: their StormAmp user id, or {"pin": "plex"|"stormamp", "error"} when a PIN is needed
    (or was wrong). `check`: only whether it would work, PIN and all - nothing signed in."""
    h, tok, people = plex_home_users(key, caller)
    u = next((p for p in people if p["id"] == str(user_id or "")), None)
    if not u:
        raise ApiError(404, "They aren't in this Plex Home now.")
    need, pin = _home_pin_needed(u, h, caller), str(pin or "").strip()
    if need and not pin:
        return {"pin": need, "error": f"Enter {u['name']}'s {'Plex Home PIN' if need == 'plex' else 'PIN'}"}
    if need == "stormamp":
        ok = owner_pin_try(pin, ip, home_uid(u))
        if ok is None:
            raise ApiError(429, "Too many wrong PINs. Try again later")
        if not ok:
            return {"pin": need, "error": "That's not the PIN"}
    kh, now = _hk(key), time.time()
    if need == "plex":
        with _pin_lock:
            wrong = [t for t in _home_wrongs.get(kh, []) if t > now - 900]
            _home_wrongs[kh] = wrong
        if len(wrong) >= HOME_WRONG:
            raise ApiError(429, "Too many wrong PINs. Try again later")
    if check and need != "plex":
        return home_uid(u)
    cid = plex_client_id()
    try:
        utok = plexauth.switch_home_user(cid, tok, u["id"], pin if need == "plex" else None)
    except plexauth.PlexAuthError as e:
        # (the account's token was taken just now, listing the Home: plex.tv turning the switch down is the PIN.
        # Which code it gives a wrong one isn't known for sure without a real Home PIN: these four are taken as that)
        if need == "plex" and getattr(e, "status", None) in (400, 401, 403, 422):
            with _pin_lock:
                _home_wrongs.setdefault(kh, []).append(now)
            return {"pin": need, "error": "That's not their Plex Home PIN"}
        if getattr(e, "status", None) in (401, 403):
            homes.drop(key)
            raise ApiError(401, "Plex has signed this device out of your Plex Home. Sign in with Plex again.")
        raise ApiError(502, str(e))
    if check:
        return home_uid(u)
    uid, _ = plex_token_signin(utok)
    utok = None
    homes.used(key, uid)
    print(f"Plex Home: {u['name']} picked on a device", flush=True)
    return uid


def plex_token_signin(token, checked=None):
    """(user id, name) for a Plex account token: the PIN sign-in's (finish_plex_signin) and StormLight's
    (stormlight_signin, 2026-12-22). Only accounts the Plex server is shared with (including its music) get in.
    `checked` is called once plex.tv has answered, before the checks that turn someone away."""
    cid = plex_client_id()
    try:
        acct = plexauth.account(cid, token)
        if plex is None:
            raise plex_unavailable()
        access = plexauth.server_access(cid, token, plex.machine_id)
    except plexauth.PlexAuthError as e:
        raise ApiError(502, str(e))
    finally:
        token = None  # the account token is only needed for the calls above
    if checked:
        checked()
    if not access or not access.get("token"):
        raise ApiError(403, f"The Plex account “{acct['name']}” doesn't have access to this Plex server.")
    if access["owned"]:
        auth.save_setting("ownerName", acct["name"])
        auth.save_setting("ownerThumb", acct.get("thumb") or None)   # (their picture, in a party)
        with _faces_lock:
            _faces.pop(OWNER, None)
        if acct.get("username"):
            auth.save_setting("ownerUsername", acct["username"])
        if auth.settings.get("ownerPlexId") != str(acct["id"]):
            auth.save_setting("ownerPlexId", str(acct["id"]))      # (Activity: which Plex sessions are the owner's)
        return OWNER, acct["name"]
    uid = "plex:" + acct["id"]
    try:
        theirs = music_keys(plex.as_user(access["token"]))
    except PlexError as e:
        if e.status not in (401, 403):
            raise
        theirs = set()  # Plex turned their access away
    if music_needed() - theirs:
        raise ApiError(403, f"The Plex account “{acct['name']}” doesn't have the music library on this Plex server.")
    first = not users.name(uid)
    users.save(uid, acct["name"], acct.get("thumb"), access["token"], acct.get("username"))
    with _faces_lock:
        _faces.pop(uid, None)                    # (a new picture shows at once)
    if first:
        take_waiting_grants(uid, acct)
    _checked[uid] = time.time()
    return uid, acct["name"]


# ---------------------------------------------------------------- StormLight (2026-12-22)
# (called Marquee VR until 24 Dec 2026: the settings kept under its old name, marqueeOn, marqueeBlocked and
# marqueeSeats, stay so nobody's switch, block or sign-in is lost; its old addresses, /api/marquee and
# /api/marquee/signin, and its old device names (auth.RENAMED) are still taken, for a copy from before)
# StormLight, the Plex cinema for VR headsets, opens StormAmp on its screen. It has already signed in to
# Plex, so it hands StormAmp that Plex token once, after asking the person in the headset: the same checks
# as the PIN sign-in (plex_token_signin), then a session of its own, named for the headset or PC, and the
# token dropped. The owner sees them in Services › StormLight, can sign each out, and can turn it off.
# Off until the owner turns it on. (Review, 22 Dec: Disconnect also stops that person signing in from it again
# until the owner says Allow Again, since StormLight keeps the Plex token and the yes; a headset's own id,
# when it sends one, has its new sign-in replace its last; the last checks and the switch share a lock;
# an overall limit from outside, as the PIN sign-in has.)
STORMLIGHT_DEVICES = ("StormLight on Quest", "StormLight on PC")
_stormlight_asks, _stormlight_outside = {}, {}
_stormlight_lock = threading.Lock()


def stormlight_allowed():
    return bool(auth.settings.get("marqueeOn"))


def stormlight_blocked(uid):
    return uid in (auth.settings.get("marqueeBlocked") or {})


def stormlight_signin(token, device, ip, secure, home, device_id=None):
    """(user id, session token) for StormLight's Plex token. Over https, or from the home network only (`home`:
    the handler's say, which never takes the proxy's own address for the asker's). `device_id`: the headset's
    or PC's own id, if it sends one; its new sign-in replaces its last (that person's, on that headset)."""
    if not stormlight_allowed():
        raise ApiError(403, "Signing in from StormLight is turned off in StormAmp (Services › StormLight).")
    if not secure and not home:
        raise ApiError(403, "StormLight signs in over https from outside the home network.")
    # (30 from the home network, 26 Dec 2026: a family switching who's watching in StormLight signs in each time; 10
    # from outside, as before)
    if not _within(_stormlight_asks, signin_net(ip), 30 if home else 10, 900):
        raise ApiError(429, "Too many sign-in attempts. Try again in a few minutes.")
    if not home and not _within(_stormlight_outside, "*", 60, 60):
        raise ApiError(429, "A lot of people are signing in just now. Try again in a minute.")
    if not isinstance(token, str) or not re.fullmatch(r"[\w.~+/=-]{8,200}", token):
        raise ApiError(400, "Expected a Plex token")
    if device_id is not None and not (isinstance(device_id, str) and re.fullmatch(r"[\w-]{8,64}", device_id)):
        raise ApiError(400, "Expected a device id of 8 to 64 letters, numbers, - or _")
    device = Auth.RENAMED.get(device, device)
    dev = device if device in STORMLIGHT_DEVICES else "StormLight"
    uid, _ = plex_token_signin(token)
    token = None
    with _stormlight_lock:      # (asked again: the switch or Disconnect may have come while plex.tv was asked)
        if not stormlight_allowed():
            raise ApiError(403, "Signing in from StormLight is turned off in StormAmp (Services › StormLight).")
        if stormlight_blocked(uid):
            raise ApiError(403, "This StormAmp's owner disconnected your StormLight. Ask them to allow it again.")
        session = auth.new_session(uid, dev)
        if device_id:
            live = {(c["uid"], c["id"]) for c in stormlight_connections()}
            seats = {k: v for k, v in (auth.settings.get("marqueeSeats") or {}).items()
                     if (v.get("uid"), v.get("sid")) in live}
            seat = hashlib.sha256(f"{uid}\0{device_id}".encode()).hexdigest()[:24]
            if seat in seats:
                auth.end_session(uid, seats[seat]["sid"])
            seats[seat] = {"uid": uid, "sid": auth.sessions_of(uid, session)[0]["id"]}
            auth.save_setting("marqueeSeats", seats)
    return uid, session


def stormlight_status():
    blocked = auth.settings.get("marqueeBlocked") or {}
    return {"allowed": stormlight_allowed(), "connections": stormlight_connections(),
            "blocked": sorted(({"uid": u, "name": user_info(u)["name"], "at": at} for u, at in blocked.items()),
                              key=lambda x: -x["at"])}


def stormlight_connections():
    """Everyone's StormLight sign-ins: [{id, uid, name, device, since, seen}], the latest used first."""
    out = []
    for uid in [OWNER] + [u["id"] for u in users.people()]:
        for s in auth.sessions_of(uid):
            if s["device"] == "StormLight" or s["device"] in STORMLIGHT_DEVICES:
                out.append({"id": s["id"], "uid": uid, "name": user_info(uid)["name"], "device": s["device"],
                            "since": s["since"], "seen": s["seen"]})
    return sorted(out, key=lambda x: -(x["seen"] or 0))


def stormlight_change(body):
    """Services › StormLight: {allow: bool} (off signs them all out too), {disconnect: id, uid} (signs out that
    person's StormLights and stops them signing in from it again) or {unblock: uid} (Allow Again)."""
    with _stormlight_lock:
        if isinstance(body.get("allow"), bool):
            auth.save_setting("marqueeOn", True if body["allow"] else None)
            if not body["allow"]:
                for c in stormlight_connections():
                    auth.end_session(c["uid"], c["id"])
                auth.save_setting("marqueeSeats", None)
        elif isinstance(body.get("disconnect"), str):
            uid = body.get("uid")
            mine = [c for c in stormlight_connections() if c["uid"] == uid]
            if not any(c["id"] == body["disconnect"] for c in mine):
                raise ApiError(404, "That StormLight isn't signed in")
            for c in mine:
                auth.end_session(uid, c["id"])
            auth.save_setting("marqueeBlocked", {**(auth.settings.get("marqueeBlocked") or {}), uid: int(time.time())})
        elif isinstance(body.get("unblock"), str):
            blocked = dict(auth.settings.get("marqueeBlocked") or {})
            if blocked.pop(body["unblock"], None) is None:
                raise ApiError(404, "That person isn't disconnected")
            auth.save_setting("marqueeBlocked", blocked or None)
        else:
            raise ApiError(400, "Expected allow, disconnect or unblock")
    return stormlight_status()


# ---------------------------------------------------------------- choosing the Plex server
def needs_setup():
    """No Plex server chosen and none on this PC: the app has to be set up first."""
    if plex is not None or plex_config():
        return False
    try:
        read_token()
        return False
    except OSError:
        return True


def plex_unavailable():
    if needs_setup():
        return ApiError(503, "No Plex server is set up yet.")
    where = (plex_config() or {}).get("name") or "on this PC"
    # (why, in Plex's own words, is the owner's: anyone else is told only that it can't be reached, L7)
    return ApiError(503, f"Can't reach the Plex server ({where}): {_plex_state['error'] or 'starting up'}",
                    plain="Can't reach the Plex server just now" if _plex_state["error"] else "The Plex server is starting up")


def _plex_why(owner):
    """Why Plex can't be used now, as plex_unavailable says it: in full for the owner, plainly for anyone else."""
    e = plex_unavailable()
    return str(e) if owner else e.plain or str(e)


# ---- while Plex is off (2026-11-23: the server now outlives a sign-out, and Plex may not). What doesn't need Plex
# carries on for whoever's already signed in. This is a list of what may, so anything not named here (and anything
# added later) still waits for Plex. Syncs are not on it: they must never run on a Plex they can't read.
PLEX_FREE = {"_api_status", "_api_stormpics", "_api_stormpics_upload", "_api_stormpics_edit", "_api_stormpics_ai",
             "_api_stormpics_rtc", "_api_aihelper", "_api_services", "_api_server_restart", "_api_server_update", "_api_move", "_api_prefs",
             "_api_push_config", "_api_push_register", "_api_push_forget", "_api_notify", "_api_sessions",
             "_api_sessions_end", "_api_queues_forget", "_api_queues_keep", "_api_queues_list", "_api_queues_one",
             "_api_streamkey", "_api_home_secret", "_api_book_stream", "_api_book_track", "_api_thumb_book",
             "_api_books", "_api_diag", "_api_activity", "_api_dashboard", "_api_dashboard_services", "_api_guide",
             "_api_follow"}
PLEX_FREE_TIDARR = re.compile(r"/api/tidarr(/(search|artist|album|states|download|play/\d{1,15}))?")
PLEX_FREE_SERVICE = re.compile(r"|/client|/start|/signout|/lists|/lists/[A-Za-z0-9_-]{1,64}|/img")
PLEX_OFF_CHECK = 10     # s between asking whether a Plex that was connected still answers
_plex_off = {"at": 0, "off": False, "asking": False}
_plex_off_lock = threading.Lock()


def plex_free(method, path, query):
    """Does this API request work with Plex off? (The first route that fits, as _route picks it.)"""
    q = urllib.parse.parse_qs(query)
    for m, test, name, *_ in API_ROUTES:
        if m and m != method:
            continue
        hit = (path == test) if isinstance(test, str) else test.fullmatch(path) if isinstance(test, re.Pattern) else test(path, q)
        if hit:
            if name == "_api_tidarr":
                return bool(PLEX_FREE_TIDARR.fullmatch(path))
            if name == "_api_service":
                return bool(PLEX_FREE_SERVICE.fullmatch(path[len(hit.key) + 5:]))
            return name in PLEX_FREE
    return False


def plex_if_up(uid):
    """plex_for, for a request that doesn't need Plex: None if Plex isn't answering, and nobody is signed out for
    that. (If Plex answers and says their access has ended, plex_for signs them out as usual.)"""
    if plex is None:
        return None
    try:
        return plex_for(uid)
    except PlexError:
        return None


def plex_off():
    """Is the Plex server off right now? Asked at most every PLEX_OFF_CHECK s, briefly, and by one request at a time."""
    px = plex
    if px is None:
        return not needs_setup()
    with _plex_off_lock:
        if _plex_off["asking"] or time.time() - _plex_off["at"] < PLEX_OFF_CHECK:
            return _plex_off["off"]
        _plex_off["asking"] = True
    off = False
    try:
        plex_identity(px.url, timeout=2)
    except PlexError as e:
        off = e.status is None              # (it answered, even with an error: it's on)
    with _plex_off_lock:
        _plex_off.update(at=time.time(), off=off, asking=False)
    return off


def current_server_id():
    """The server the app uses (or last used, if it can't be reached now)."""
    return plex.machine_id if plex else auth.settings.get("serverId")


def local_server_id():
    try:
        return plex_identity(PLEX_URL, timeout=2)
    except PlexError:
        return None


def forget_old_server(old):
    """Another Plex server from now on: what's kept by the old one's playlist numbers is let go, since the same
    number is another playlist there (audit 2026-11-20) - shares, the copies to and from the services, Both Ways
    links, and the playlists chosen to copy. Each file is kept as it was, as <file>.server-<old id>-<when>."""
    why = f"server-{re.sub(r'[^A-Za-z0-9]', '', str(old))[:8]}-{time.strftime('%Y%m%d-%H%M%S')}"
    _party_part.clear()         # (half-made party playlists: the old server's numbers)
    try:
        shares.forget_plex(why)
    except Exception:           # (couldn't be written: they're let go in memory all the same, and bind_shares
        traceback.print_exc()   # only ever takes up a file that says it's for the server in use)
    parts = []
    svcs = list(SERVICES.values())
    for people, make in ((tidal_people, tidal_for), (spotify_people, spotify_for), (ytm_people, ytm_for)):
        for uid in (people.uids() if people else []):
            try:
                svcs.append(make(uid))
            except Exception:
                traceback.print_exc()
    for svc in svcs:
        parts += [x for x in (svc.backup, getattr(svc, "down", None), getattr(svc, "both", None)) if x is not None]
    parts.append(tidal_waiting)     # (Tidal songs waiting for a playlist: tidalwait.py)
    if pw:
        parts.append(pw)            # (the playlist watch's copies and drops: playlistwatch.py, audit 4 Dec)
    if dsongs:
        parts.append(dsongs)        # (the deleted songs' numbers: deleted.py)
    for x in parts:
        try:
            x.forget_plex(why)
        except Exception:
            traceback.print_exc()
    for svc in svcs:
        try:
            svc.save(playlists=[])
        except Exception:
            traceback.print_exc()
    print(f"Plex server changed: shares, service copies and links of the old one's playlists let go (kept as *.{why})",
          flush=True)


def bind_shares(machine, legacy=None):
    """The shared playlists taken up for the Plex server in use (shares.py bind). If their file can't be read or
    written just now, they stay off - nothing is shared, which is the safe way round - and it's tried again each
    minute (services_nightly), rather than the whole server not being taken up: that left the server with no
    Plex at all until it was restarted (deep review 2026-11-21). Later tries never take up a file that doesn't
    say whose it is."""
    try:
        shares.bind(machine, legacy_machine=legacy)
        return True
    except Exception as e:
        print(f"Shares: couldn't be taken up for this Plex server ({e}): off until they can be", flush=True)
        return False


def adopt_plex(p):
    """Use this Plex server (call with _plex_lock held). A different server from last time:
    everyone signs in again (their access was to the old one) and the library is read afresh."""
    global plex, _lib_gen, _switching
    old = auth.settings.get("serverId")
    try:
        _adopt(p, old)
    except Exception:
        # (not taken up - the shares couldn't be let go, say: the server there was stays in use. Its library was
        # emptied on the way, and nothing else would read it again, review 2026-11-21)
        if plex is not None and plex is not p and _lib["lib"] is None:
            threading.Thread(target=_load_library, daemon=True).start()
        raise
    finally:
        _switching = False


def _adopt(p, old):
    global plex, _lib_gen, _switching
    if old != p.machine_id:
        if old:
            _switching = True           # (no sync let in from here till the new server's in place)
            auth.clear_sessions()
            for who in list(lent.people):       # (everyone's signed out: their lent songs go, lent.py)
                lent.drop_person(who)
            users.clear()
            homes.clear()                       # (the old server's Plex Home sign-ins)
            _checked.clear()
            auth.save_setting("ownerName", None)
            auth.save_setting("ownerPin", None)     # (the old server's owner's: the new one sets their own)
            auth.save_setting("profilePins", None)  # (and the old server's people's)
            with _lib_lock:     # (the index emptied and its generation moved on together: a read still going for
                _lib_gen += 1   # the old server can't put its library back, follow-up audit 2026-11-20)
                _lib.update(lib=None, browse=None, loadedAt=None, error=None)
            try:
                os.remove(CACHE)
            except FileNotFoundError:
                pass
            forget_old_server(old)
    bind_shares(p.machine_id, old)
    if old != p.machine_id:
        auth.save_setting("serverId", p.machine_id)
    with _lib_lock:     # (and again as the new server takes over: a read begun during the change had the old one,
        if plex is not p:   # and one that began and ended inside it has put the old library back - emptied again
            _lib_gen += 1   # here, in the same step, second follow-up audit 2026-11-20)
        if old and old != p.machine_id:
            _lib.update(lib=None, browse=None, loadedAt=None, error=None)
        plex = p
    _plex_state["error"] = None


def _host(address):
    return f"[{address}]" if ":" in address else address


def server_addresses(s):
    seen = []
    for c in sorted((c for c in s["connections"] if not c["relay"] and c["address"]), key=lambda c: not c["local"]):
        a = f"{c['address']}:{c['port']}"
        if a not in seen:
            seen.append(a)
    return seen


def server_urls(s):
    """Ways to reach one of the account's servers, best first: home network before
    outside, encrypted (plex.direct) before plain http."""
    urls = []
    for c in sorted((c for c in s["connections"] if not c["relay"]), key=lambda c: (not c["local"], c["protocol"] != "https")):
        urls.append(c["uri"])
        if c["local"] and c["address"] and c["port"]:
            urls.append(f"http://{_host(c['address'])}:{c['port']}")
    return list(dict.fromkeys(urls))


def address_urls(text):
    """URLs to try for an address typed in setup: 192.168.1.5, 192.168.1.5:32400, http://nas:32400 ..."""
    t = (text or "").strip()
    if not t:
        raise ApiError(400, "Type the Plex server's address, or pick a server")
    u = urllib.parse.urlsplit(t if "://" in t else "//" + t)
    try:
        port = u.port or 32400
    except ValueError:
        raise ApiError(400, "That port isn't a number") from None
    if u.scheme not in ("", "http", "https") or not u.hostname or u.path.strip("/"):
        raise ApiError(400, "That doesn't look like a server address (e.g. 192.168.1.20 or 192.168.1.20:32400)")
    schemes = [u.scheme] if u.scheme else ["https", "http"]
    return [f"{sc}://{_host(u.hostname)}:{port}" for sc in schemes], u.hostname, port


def _setup_pending(nonce):
    with _pin_lock:
        pending = _pins.get(nonce or "")
    if not pending or pending["exp"] < time.time():
        raise ApiError(400, "The Plex sign-in expired. Try again.")
    return pending


def setup_servers(nonce, via_proxy):
    """After signing in with Plex for setup: the servers this account owns. Only the owner
    of the current server may change it; the very first setup only from the home network."""
    pending = _setup_pending(nonce)
    st = pending.get("setup")
    if not st:
        cid = plex_client_id()
        try:
            token = plexauth.pin_token(cid, pending["id"])
            if not token:
                raise ApiError(401, "The Plex sign-in wasn't finished. Try again.")
            acct = plexauth.account(cid, token)
            servers = plexauth.owned_servers(cid, token)
        except plexauth.PlexAuthError as e:
            raise ApiError(502, str(e))
        finally:
            token = None  # each server's own access is all that's needed from here
        cur = current_server_id()
        if cur and cur not in {s["id"] for s in servers}:
            raise ApiError(403, f"Only the owner of the current Plex server can change it, "
                                f"and the Plex account “{acct['name']}” isn't.")
        if not cur and via_proxy:
            raise ApiError(403, "Set up the Plex server from your home network.")
        if not servers:
            raise ApiError(403, f"The Plex account “{acct['name']}” doesn't own a Plex server.")
        # ("cur": the server it was allowed against; setup_connect goes ahead only while that's still the one)
        st = {"name": acct["name"], "username": acct.get("username"), "servers": servers, "cur": cur}
        with _pin_lock:
            pending["setup"] = st  # kept in memory only, until the sign-in expires
    cur, here = current_server_id(), local_server_id()
    return {"account": st["name"], "servers": [
        {"id": s["id"], "name": s["name"], "thisPC": s["id"] == here, "current": s["id"] == cur,
         "addresses": server_addresses(s)} for s in st["servers"]]}


def setup_connect(nonce, body):
    """Connect to the server picked (or typed) in setup, and make it the app's server."""
    st = _setup_pending(nonce).get("setup")
    if not st:
        raise ApiError(400, "The Plex sign-in expired. Try again.")
    owned = {s["id"]: s for s in st["servers"]}
    typed = str(body.get("address") or "").strip()
    if typed:
        urls, host, port = address_urls(typed)
    else:
        if body.get("id") not in owned:
            raise ApiError(400, "Pick a server")
        urls = server_urls(owned[body["id"]])
    tried, found, mid = [], None, None
    for url in urls:
        try:
            mid = plex_identity(url)
        except PlexError as e:
            tried.append(f"{url} ({e})")
            continue
        if mid not in owned or (not typed and mid != body["id"]):
            if typed:
                raise ApiError(403, f"The Plex server at {typed} isn't one the Plex account “{st['name']}” owns.")
            tried.append(f"{url} (a different server)")
            continue
        found = url
        break
    if not found:
        raise ApiError(502, "Couldn't reach the Plex server. Tried: " + "; ".join(tried))
    srv = owned[mid]
    if typed and found.startswith("http:"):
        # the same server's encrypted address (plex.direct) for that IP, when it works
        for c in srv["connections"]:
            if c["protocol"] == "https" and c["address"] == host and str(c["port"]) == str(port):
                try:
                    if plex_identity(c["uri"]) == mid:
                        found = c["uri"]
                        break
                except PlexError:
                    pass
    new, cfg = None, None
    try:
        if mid == local_server_id():
            try:
                read_token()
                new = Plex()  # the server on this PC: no setting needed
            except OSError:
                found = PLEX_URL  # on this PC, but its token can't be read from here
        if new is None:
            new = Plex(found, srv["token"])
            cfg = {"url": found, "token": dpapi.protect(srv["token"]), "machineId": mid, "name": srv["name"]}
        if not new.music_sections():
            raise ApiError(400, f"“{srv['name']}” has no music library.")
    except PlexError as e:
        raise ApiError(502, f"“{srv['name']}” didn't answer ({e})")
    with _plex_lock:
        # (2026-11-20: asked again here, and the sign-in used up, in one go. The go-ahead was only looked at
        # when the servers were listed, so two first setups going at once could both finish: the second
        # replaced the first's server and was made its owner)
        with _pin_lock:
            live = _pins.get(nonce or "")
            if live is None or live.get("setup") is not st:
                raise ApiError(400, "The Plex sign-in expired. Try again.")
            if current_server_id() != st.get("cur"):
                raise ApiError(409, "The Plex server was changed while this was being set up. Start again.")
            _pins.pop(nonce, None)
        auth.save_setting("plexServer", cfg)
        adopt_plex(new)
    auth.save_setting("ownerName", st["name"])
    if st.get("username"):
        auth.save_setting("ownerUsername", st["username"])
    with _pin_lock:
        _pins.pop(nonce, None)
    if _lib["lib"] is None:
        threading.Thread(target=_load_library, daemon=True).start()
    return {"name": srv["name"], "url": new.url}


def server_info():
    """For the owner's settings: which Plex server the app uses."""
    cfg = plex_config()
    return {"name": cfg["name"] if cfg else "This PC", "url": cfg["url"] if cfg else PLEX_URL,
            "ok": plex is not None, "error": None if plex else str(plex_unavailable()),
            "tidarr": bool(tidarr_cfg().get("key")), "books": books_url(), "version": VERSION}


def plex_for(uid, force=False):
    """The Plex server acting as this person. Every USER_RECHECK s (or when forced) it
    checks the server is still shared with them; if not, they're signed out everywhere."""
    if uid == OWNER:
        return plex
    token = users.token(uid)
    px = plex.as_user(token) if token else None
    ended = False       # (sure their access has ended: only then are their grants dropped, review 2026-12-11)
    if px and (force or time.time() - _checked.get(uid, 0) > USER_RECHECK):
        try:
            ok = not (music_needed() - music_keys(px))
            ended = not ok      # (Plex answered for them: the owner's music isn't all shared with them now)
        except PlexError as e:
            if e.status not in (401, 403):
                raise  # Plex itself isn't answering: not a reason to sign them out
            ok = False
            # (their token refused: revoked, or signed out on plex.tv - not by itself an unshare. plex.tv's
            # list of who the server is shared with says which; asked and answered, or they keep their grants)
            ended = _share_gone(uid)
        if ok:
            _checked[uid] = time.time()
        else:
            px = None
    if px is None:
        # Their access has ended (the server isn't shared with them now). Gone: their sign-ins and API keys, their
        # users.json entry, recent queues, last places, lent songs - and (audit 2026-12-11) what the owner had let
        # them do: the id is their Plex account's own, so a later re-share brought every old permission back with no
        # one ticking it. The owner ticks again in Settings › People if they want. Kept on purpose, as theirs and
        # nothing they can do anything with while away: their prefs, follows and new-release list, Recognised list,
        # year videos, push registration and Profile PIN - all back as they were if the library is shared again.
        # Grants only when that's known (ended): no token here (none, or one this PC can't read, or the people
        # cleared by a change of Plex server), or a refused token plex.tv couldn't explain - signed out, as before,
        # but what the owner let them do stays for when they sign in again (review 2026-12-11).
        auth.end_user(uid)
        if ended:
            drop_grants(uid)
        users.remove(uid)
        homes.drop_uid(uid)             # (no switching back in through a Plex Home either)
        queues.drop_person(uid)
        places.drop_person(uid)
        lent.drop_person(uid)
        _checked.pop(uid, None)
        raise ApiError(401, "Your access to this Plex server has ended. Sign in again.")
    return px


def _ids(v):
    """A request's list of ids, as strings: none given is []; anything but a list of ids (a number,
    a string, which would be read a letter at a time) a 400, not a 500 (2026-11-15 audit)."""
    if v in (None, "", []):
        return []
    if not isinstance(v, list) or len(v) > 5000 or not all(isinstance(x, (str, int)) and not isinstance(x, bool) for x in v):
        raise ApiError(400, "ids must be a list of ids")
    return [str(x) for x in v]


def user_info(uid):
    if uid == OWNER:
        return {"id": uid, "name": auth.settings.get("ownerName") or "Owner", "owner": True}
    return {"id": uid, "name": users.name(uid) or "Plex user", "owner": False}


# ---- playlists shared between people (2026-11-10; shares.py)
def share_fields(pid, uid):
    """What a playlist's entry says about sharing, for this person: shared with them ("shared":
    whose and how, "readOnly" if only to listen to), or theirs and shared ("sharedWith": how many)."""
    mode = shares.mode(pid, uid)
    if mode:
        return {"shared": {"from": user_info(shares.owner(pid))["name"], "mode": mode}, "readOnly": mode == "read"}
    n = len(shares.shared_with(pid)) if shares.owner(pid) == uid else 0
    return {"sharedWith": n} if n else {}


def shared_playlists(uid):
    """The playlists shared with this person, as their owners' Plex has them (each owner asked
    once). One whose owner no longer has access, or that's gone, is left out."""
    by = {}
    for pid, owner, mode in shares.for_person(uid):
        by.setdefault(owner, []).append(pid)
    out = []
    for owner, pids in by.items():
        try:
            theirs = {p["id"]: p for p in plex_for(owner).playlists()}
        except (ApiError, PlexError) as e:
            print(f"Shared playlists: {user_info(owner)['name']}'s couldn't be read for {user_info(uid)['name']}: {e}", flush=True)
            continue
        out += [{**theirs[pid], **share_fields(pid, uid)} for pid in pids if pid in theirs]
    return out


def share_people(uid):
    """Who a person can share with: everyone else who uses StormAmp, the owner first."""
    everyone = [{"id": OWNER, "name": user_info(OWNER)["name"]}] + users.people()
    return [p for p in everyone if p["id"] != uid]


SECURITY_HEADERS = {
    "Content-Security-Policy": "default-src 'self'; script-src 'self' https://www.gstatic.com; "   # (Google's Cast library: static/cast.js)
                               "style-src 'self' 'unsafe-inline' blob:; img-src 'self' data: blob:; media-src 'self' blob:; "
                               "font-src 'self' data: blob:; "   # (an ebook's own styles and fonts, in the reader: static/reader.js)
                               "object-src 'self' blob:; "   # (a downloaded PDF, opened with no connection: static/reader.js)
                               "frame-src https://embed.tidal.com https://www.youtube-nocookie.com; "   # (Tidal's own player: static/tidal.js; YouTube's: static/ytmfind.js)
                               "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
}
# What an API key (auth.py) may reach (2026-11-12): "read", a person's players and what's on them (and its cover);
# "control", that and the remote's commands, only those in API_KEY_COMMANDS (not loading or adding music, renaming a
# player or a TV's visualiser). "play" (2026-11-13), that and choosing what plays: their playlists' names and songs, a
# library search (song, artist and album names) and playing a playlist or a song by its id, the server building the
# queue (keyplay.py, _remote_play). Never settings, sign-in, changing playlists or the keys themselves.
API_KEY_PATHS = {"read": {("GET", "/api/remote/devices"), ("GET", "/api/remote/queue"), ("GET", "/api/thumb"),
                          # Recently Downloaded (2026-11-17, the owner's ask): still owner-only, so
                          # only the owner's own key sees it (anyone else's gets the 403)
                          ("GET", "/api/recent")}}
API_KEY_PATHS["control"] = API_KEY_PATHS["read"] | {("POST", "/api/remote/command")}
API_KEY_PATHS["play"] = API_KEY_PATHS["control"] | {("GET", "/api/remote/playlists"), ("GET", "/api/remote/playlist"),
                                                    ("GET", "/api/remote/find"), ("POST", "/api/remote/play")}
# "tvapps" (27 Dec 2026, the owner's own keys only): the Samsung TV app page's state, checking the TVs and updating
# them (samsungtv.py), so Home Assistant or a script can start an update. Nothing else: not the certificates or TVs.
API_KEY_PATHS["tvapps"] = {("GET", "/api/samsungtv"), ("POST", "/api/samsungtv/update"), ("POST", "/api/samsungtv/check")}
API_KEY_COMMANDS = {"play", "pause", "toggle", "next", "prev", "seek", "jump", "shuffle", "repeat", "volume", "stop"}
def ha_integration_zip():
    """The Home Assistant integration (homeassistant/custom_components/stormamp and the README) as a zip: made
    afresh each time (a few KB), so it's always the one in the folder. No tests, caches or compiled files."""
    import io
    import zipfile
    root = os.path.join(HERE, "homeassistant")
    src = os.path.join(root, "custom_components", "stormamp")
    if not os.path.isfile(os.path.join(src, "manifest.json")):
        raise ApiError(404, "The Home Assistant integration isn't on this server")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for d, dirs, files in os.walk(src):
            dirs[:] = sorted(x for x in dirs if x != "__pycache__")
            for f in sorted(files):
                if f.endswith((".py", ".json")):
                    full = os.path.join(d, f)
                    z.write(full, "custom_components/stormamp/" + os.path.relpath(full, src).replace(os.sep, "/"))
        readme = os.path.join(root, "README.md")
        if os.path.isfile(readme):
            z.write(readme, "README.md")
    return buf.getvalue()


# The pictures in the guide page's documents (2026-12-26: they were only on GitHub)
GUIDE_PICS = os.path.join(HERE, "docs", "screenshots")


def guide_pictures():
    """{name: [width, height]} of the guides' PNGs that this server has. The sizes are for the page to keep each
    one's place before it has loaded, so a link to a part of the guide lands on it."""
    found = {}
    try:
        names = sorted(os.listdir(GUIDE_PICS))
    except OSError:
        return found                 # (none here: the guide shows its words alone)
    for name in names:
        if not re.fullmatch(r"[a-z0-9-]+\.png", name):
            continue
        try:
            with open(os.path.join(GUIDE_PICS, name), "rb") as f:
                head = f.read(24)
        except OSError:
            continue
        if len(head) == 24 and head.startswith(b"\x89PNG\r\n\x1a\n"):
            found[name] = [int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")]
    return found


# The guide page's documents (guide.html, /api/guide?doc=): the README and the others it links to, by their paths
# in the program folder. Nothing else is ever read for it. (installer/build.ps1 keeps these in the installer.)
GUIDE_DOCS = {"README.md": "StormAmp", "CHANGELOG.md": "What's New", "docker/README.md": "Linux and Docker", "linux-installer/README.md": "StormAmp Server Setup for Linux", "android/README.md": "Android app", "android/wear/README.md": "Watch app",
              "windows/README.md": "Windows app", "linux/README.md": "Linux app", "tizen/README.md": "Samsung TVs",
              "homeassistant/README.md": "Home Assistant",
              "ytmclient/README.md": "YouTube Music uploads from your own computer",
              "libation-helper/README.md": "Libation helper (Audible)", "transcriber/README.md": "Read-along transcriber"}

OPEN_API = {"/api/session", "/api/find", "/api/home/proof", "/api/logout", "/api/plex/start", "/api/plex/tvstart", "/api/plex/finish",
            "/api/plex/home", "/api/plex/home/face", "/api/plex/home/pick",     # (Select User, just after Plex's sign-in)
            "/api/stormlight/signin", "/api/marquee/signin",
            "/api/profiles", "/api/profiles/switch", "/api/profiles/forget",
            "/api/setup/start", "/api/setup/servers", "/api/setup/connect",
            "/api/setup/restore", "/api/setup/restore/upload",
            # (a TV being set up from a phone: the TV's own asks, and its page swapping its ticket for a sign-in)
            "/api/tvsetup/wait", "/api/tvsetup/done", "/api/tvsetup/ticket", "/api/tvsetup/wrong", "/api/tvsetup/finish",
            "/api/tvlook"}    # (a TV app's launch screen asking for its last listener's accent colour: tvlook.py)
# A device (a browser, the Android app, a TV) can keep several people signed in, like Plex's
# profiles ("Who's listening?" in app.js and tv.js): each person's own session, in its own
# HttpOnly cookie named for them, beside the usual session cookie, which holds whoever's
# listening now. Switching copies one into the other, so the page never sees a session, and
# it can only switch to people who signed in on that device.
PROFILE = "ppe_prof_"
PARTY_COOKIE = "ppe_party"
# A party's own endpoints (party.py). PARTY_OPEN needs nobody signed in (joining by link, and what
# the party is before you join); PARTY_GUEST is all a guest's party sign-in ever reaches - no
# streaming, no playlists, no library browsing, no settings. Everything else needs a Plex sign-in.
PARTY_OPEN = {("POST", "/api/party/join"), ("GET", "/api/party/at")}
PARTY_GUEST = PARTY_OPEN | {("GET", "/api/party/view"), ("GET", "/api/party/poll"),
                            ("GET", "/api/party/search"), ("GET", "/api/party/cover"), ("GET", "/api/party/face"),
                            ("POST", "/api/party/add"), ("POST", "/api/party/remove"),
                            ("POST", "/api/party/leave")}
MAX_PROFILES = 8


def device_label(ua):
    """What a session's on, in a few words, from its User-Agent: "Chrome on Windows", "Safari on iPhone",
    "StormAmp app on Pixel 7", "Samsung TV" ("" if it sent none). For Settings > Signed-In Devices."""
    ua = str(ua or "")
    if not ua:
        return ""
    if "Tizen" in ua or "SMART-TV" in ua:
        return "Samsung TV"
    tv = "Android" in ua and any(x in ua for x in ("Android TV", "BRAVIA", "AFT", "SHIELD", " TV ", "TV)", "BPTV"))
    os_ = ("iPhone" if "iPhone" in ua else "iPad" if "iPad" in ua else "Android TV" if tv else "Android" if "Android" in ua
           else "Windows" if "Windows" in ua else "Mac" if "Macintosh" in ua else "ChromeOS" if "CrOS" in ua
           else "Linux" if "Linux" in ua else "")
    if "StormAmpApp" in ua or "PlaylistsApp" in ua:   # (the second: an app from before 26 Dec 2026)
        m = re.search(r"Android [\d.]+; ([^;)]{2,40}?)(?: Build|[;)])", ua)       # (the phone's model, where it says)
        model = m.group(1).strip() if m and m.group(1).strip() not in ("K", "wv") else ""
        return ("StormAmp app on " + (model or os_ or "Android"))[:80]
    br = ("Edge" if "Edg/" in ua or "EdgA/" in ua or "EdgiOS/" in ua else "Firefox" if "Firefox/" in ua or "FxiOS/" in ua
          else "Chrome" if "Chrome/" in ua or "CriOS/" in ua else "Safari" if "Safari/" in ua else "Browser")
    return (br + (" on " + os_ if os_ else ""))[:80]


def profile_slot(uid):
    return hashlib.sha256(uid.encode("utf-8")).hexdigest()[:12]

# (Plex container, codec) -> Content-Type, for what Chrome/Edge/Firefox play natively
# ---------------------------------------------------------------- music videos (videos.py)
VIDEO_TYPES = {"mp4": "video/mp4", "m4v": "video/mp4", "mov": "video/quicktime", "webm": "video/webm",
               "mkv": "video/x-matroska", "mpegts": "video/mp2t", "ts": "video/mp2t"}
video_cache = videos.Cache()


def artist_videos(px, artist_rk):
    """An artist's music videos, and which of the artist's songs each is of:
    {"videos": [...], "tracks": {track ratingKey: [video ratingKey, ...]}}. The songs are the
    artist's albums' and their credits on others' ("Appears On"). Plex asked at most every
    10 minutes an artist."""
    artist_rk = artist_keys(artist_rk)[0]

    def fetch():
        vs = artist_plex_videos(px, artist_rk)
        # a video Plex still lists whose file is gone (deleted or renamed) can't play: left out,
        # and Plex asked to look at the artist again. Only where the folder it should be in can
        # be seen from here, so a share that's down doesn't look like a missing file.
        gone = [v for v in vs if v.get("file") and (h := map_path(v["file"]))
                and os.path.isdir(os.path.dirname(h)) and not os.path.isfile(h)]
        if gone:
            vs = [v for v in vs if v not in gone]
            _mv_gone(artist_rk, gone)
        if not vs:
            return {"videos": [], "tracks": {}}
        b = browser()
        art = b.artist_by_key.get(artist_rk)
        name = art["title"] if art else ""
        albums = {a["key"] for a in b.albums_by_artist.get(artist_rk, [])}
        songs = [t for k in albums for t in b.tracks_by_album.get(k, [])]
        if name:
            pat = re.compile(r"(^|\W)" + re.escape(norm(name)) + r"($|\W)")
            songs += [t for t in b._track_list if t.get("albumKey") not in albums and pat.search(norm(t.get("artist") or ""))]
        for v in vs:                            # (its .nfo: its album and year, to tell its version)
            h = map_path(v.get("file"))
            v["nfo"] = videos.nfo(h) if h and os.path.isfile(h) else {}
        found = videos.match(vs, songs, name)
        for v in vs:
            d = videos.describe(v, name)
            v.update(variant=d["variant"], live=d["live"], year=d["year"],
                     song=(videos.video_keys(v.get("title"), name) or [videos.song_key(v.get("title"))])[0])
        return {"videos": vs, "tracks": {rk: [v["ratingKey"] for v in l] for rk, l in found.items()}}
    return video_cache.get((current_server_id(), str(artist_rk)), fetch)


# ---- which songs have a music video (4 Dec 2026): the TV icon in the song lists. One set for the library, made in the
# background from artist_videos (the same matching as Now Playing's) for each artist with a folder (or a loose
# "Artist - Song" file) in Plex's music videos folder, and any whose videos were looked at here since. A page asks for
# it once (/api/videos/songs) and again when an artist's videos change (videosChanged), never a song at a time.
mv_songs = videos.SongSet()
MV_SONGS_EVERY = 1800           # (made again when it's older than this and a page asks: artist_videos keeps 10 min)
_mv_songs_busy = threading.Lock()
# A server that can't see that folder (a Linux one with no folders given, Plex on another computer), or that keeps
# videos beside the songs, has no folder to say which artists have one: Plex is asked about every artist instead
# (31 Dec 2026), a small question each, at most this often; in between, the artists found to have videos.
MV_SONGS_ALL_EVERY = 12 * 3600
_mv_all = {"server": None, "at": 0.0, "have": set()}    # (have: the artists that walk found with a video)


def _mv_all_due():
    """Is it time to ask Plex about every artist's videos?"""
    if _mv_all["server"] != current_server_id():
        _mv_all.update(server=current_server_id(), at=0.0, have=set())
    return ((not _mv_all["at"] or time.time() - _mv_all["at"] > MV_SONGS_ALL_EVERY)
            and (mv_place() == "alongside" or not video_folder()["ok"]))


def _mv_song_artists():
    """The library artists to look at: the music videos folder's, and those already known to have one."""
    keys = _lib_artist_keys()
    f = video_folder()
    names = set()
    if f["ok"]:
        try:
            with os.scandir(f["path"]) as it:
                names = videos.folder_artists([(e.name, e.is_dir()) for e in it])
        except OSError:
            names = set()
    return {str(keys[n]["key"]) for n in names if n in keys} | {artist_keys(k)[0] for k in mv_songs.artists()} | (
        {k for k in _mv_all["have"] if k in browser().artist_by_key} if _mv_all["server"] == current_server_id() else set())


def mv_songs_build():
    """(In the background, one at a time.) Each of those artists' songs with a video, again; every artist's, when the
    folder can't say whose they are (_mv_all_due)."""
    if not _mv_songs_busy.acquire(blocking=False):
        return
    try:
        if _lib["lib"] is None:
            return
        mv_songs.for_server(current_server_id())
        px, have, failed = owner_plex(), browser().artist_by_key, 0
        look, every, row = _mv_song_artists(), _mv_all_due(), 0
        if every:
            look |= {artist_keys(k)[0] for k in have}
        for rk in sorted(look):
            if rk not in have:                  # (gone from the library)
                mv_songs.put(rk, {})
                continue
            try:
                d = artist_videos(px, rk)
                mv_songs.put(rk, d["tracks"])
                (_mv_all["have"].add if d["videos"] else _mv_all["have"].discard)(rk)
                row = 0
            except (PlexError, ApiError, OSError):
                failed += 1                     # (what was known of them stays)
                row += 1
                if every and row >= 5:          # (Plex isn't answering: not a thousand more questions; the next time)
                    break
        if every and row < 5:
            _mv_all["at"] = time.time()
        mv_songs.at = time.time()
        if failed:
            print(f"Music videos: {failed} artist(s) couldn't be asked about for the lists' TV icon", flush=True)
    except (PlexError, ApiError, OSError) as e:
        print(f"Music videos: couldn't list the songs with one ({e})", flush=True)
    finally:
        _mv_songs_busy.release()


def mv_songs_now():
    """{"songs": [ratingKey, ...] with a music video, "ready": made at least once}; made again in the background
    when it's old (asked while it's being made: as it is so far)."""
    if time.time() - mv_songs.at > MV_SONGS_EVERY and _lib["lib"] is not None and not _mv_songs_busy.locked():
        threading.Thread(target=mv_songs_build, daemon=True).start()
    return {"songs": mv_songs.songs(), "ready": mv_songs.at > 0}


def mv_songs_where():
    """{"albums": [...], "artists": [...]}: the library's albums with a song that has a music video, and those albums'
    artists (their keys as the library's pages have them), for Only Songs With Videos (30 Dec 2026)."""
    if _lib["lib"] is None:
        return {}
    albums, artists = browser()._with_songs(set(mv_songs.songs()))
    return {"albums": sorted(map(str, albums)), "artists": sorted(map(str, artists))}


def _mv_only(q):
    """A library search's "mv=1" (Only Songs With Videos): the songs to keep it to, or None for all."""
    return set(mv_songs_now()["songs"]) if q.get("mv", [""])[0] == "1" else None


VIDEOS_ALL_PAGE, VIDEOS_ALL_MAX = 1000, 2000


def all_videos(uid, offset=0, limit=VIDEOS_ALL_PAGE):
    """Every music video in the library at once (/api/videos/all, 24 Dec 2026: StormLight's own StormAmp screen, a
    list to pick from for its cinema screen). Only from what's kept: each artist's from artist_videos' cache however
    old, for the artists mv_songs_build walks (the music videos folder's, and those known to have one), so Plex is
    never asked here; that walk (at most every MV_SONGS_EVERY) keeps them fresh. "ready": walked at least once, so
    the list is all of them; "missing": artists not looked at yet. Each as /api/videos/<artistKey> has it, plus
    artistKey and artist, to play at /api/video/<artistKey>/<ratingKey>; by artist, then title. Someone other
    than the owner: only the music library's artists (as _music). Pages: `offset`, `limit` (at most VIDEOS_ALL_MAX)."""
    if _lib["lib"] is None:
        return {"ready": False, "missing": 0, "total": 0, "offset": 0, "next": None, "videos": []}
    mv_songs_now()                              # (starts the walk when it's old or never done)
    sid, have = current_server_id(), browser().artist_by_key
    out, missing = [], 0
    for rk in _mv_song_artists():
        art = have.get(rk)
        if not art or (uid != OWNER and not in_music(rk)):
            continue
        d = video_cache.peek((sid, rk))
        if d is None:
            missing += 1
            continue
        out += [{"artistKey": rk, "artist": art.get("title") or "", **public_video(v)} for v in d["videos"]]
    out.sort(key=lambda v: (norm(v["artist"]), norm(v["title"] or ""), v["ratingKey"]))
    offset, limit = max(0, offset), max(1, min(VIDEOS_ALL_MAX, limit))
    return {"ready": mv_songs.at > 0 and mv_songs.server == sid, "missing": missing, "total": len(out),
            "offset": offset, "next": offset + limit if offset + limit < len(out) else None,
            "videos": out[offset:offset + limit]}


def _mv_songs_artist(rk):
    """One artist's videos changed: their part of the set, now."""
    try:
        mv_songs.put(rk, artist_videos(owner_plex(), rk)["tracks"])
    except (PlexError, ApiError, OSError):
        pass


_mv_gone_asked = {}     # artist ratingKey -> when Plex was asked to look again for a video that's gone


def _mv_gone(artist_rk, gone):
    """Videos Plex lists for the artist whose files are gone: Plex is asked to look at the
    artist again (in the background; at most once in 10 minutes an artist)."""
    rk = str(artist_rk)
    if time.time() - _mv_gone_asked.get(rk, 0) < 600:
        return
    _mv_gone_asked[rk] = time.time()
    files = ", ".join(os.path.basename(v["file"]) for v in gone)

    def run():
        try:
            mv_refresh_rk(rk)
            print(f"Music videos: Plex still listed {files} (artist {rk}), gone: asked it to look again", flush=True)
        except Exception as e:          # (asked again the next time they're looked at)
            _mv_gone_asked.pop(rk, None)
            print(f"Music videos: couldn't ask Plex to look at artist {rk} again ({e})", flush=True)
    threading.Thread(target=run, daemon=True).start()


_mv_hls = {}        # a converted music video's session (MusicVideo HLS): its id -> {uid, rk, at}


def hls_rewrite(text, base, key=None):
    """An HLS playlist from Plex's video transcoder, its addresses made this server's (`base`: the
    video's /hls/ folder here). Relative ones already are, as the folders match Plex's; absolute
    ones (and any http://plex...) are put under `base`; Plex's token is taken out of all of them.
    `key`: the stream key the playlist was fetched with (a TV's media player, which has no sign-in,
    2026-11-25), put on every address in it, as an address's query isn't carried on to the next."""
    plex_dir = "/video/:/transcode/universal/"

    def fix(u):
        u = re.sub(r"^https?://[^/]+", "", u.strip())
        if u.startswith(plex_dir):
            u = base + u[len(plex_dir):]
        elif u.startswith("/"):
            return ""                                   # (anything else of Plex's: not handed on)
        path, _, query = u.partition("?")
        query = "&".join(x for x in query.split("&") if x and not x.lower().startswith(("x-plex-token=", "k=")))
        if key:
            query += ("&" if query else "") + "k=" + urllib.parse.quote(key, safe="")
        return path + ("?" + query if query else "")

    out = []
    for line in text.splitlines():
        if line.startswith("#"):
            line = re.sub(r'URI="([^"]*)"', lambda mm: f'URI="{fix(mm.group(1))}"', line)
        elif line.strip():
            line = fix(line)
            if not line:
                while out and out[-1].startswith("#EXTINF"):   # (and the length said of it)
                    out.pop()
                continue
        out.append(line)
    return "\n".join(out) + "\n"


def public_video(v):
    return {k: v.get(k) for k in ("ratingKey", "title", "duration", "resolution", "width", "height", "container", "videoCodec", "audioCodec",
                                  "variant", "live", "year", "song")} |         {"thumb": bool(v.get("thumb"))}


BROWSER_AUDIO = {
    ("flac", "flac"): "audio/flac", ("mp3", "mp3"): "audio/mpeg", ("mp4", "aac"): "audio/mp4",
    ("mp4", "flac"): "audio/mp4", ("ogg", "vorbis"): "audio/ogg", ("ogg", "opus"): "audio/ogg",
    ("wav", "pcm"): "audio/wav",
}


# a phone browser's visualiser (viz.js): the song's levels, worked out here (2026-11-11: instead of the sound itself,
# about 20 times smaller, so a phone doesn't fetch the song a second time). The same as viz.js measured on the phone:
# the FFT samples (32 kHz, mono) before each moment, Blackman-windowed, in dB, the loudest in each of 64 bands (40 Hz to
# 16 kHz, evenly in pitch), -83.5 dB and less 0, -13.5 and more 1; FPS moments a second, a byte (0-255) a band
VIZ_LEV_RATE, VIZ_LEV_FFT, VIZ_LEV_BANDS, VIZ_LEV_FPS = 32000, 4096, 64, 50


def viz_levels(pcm16, pre, frames):
    """The levels (bytes: frames x 64) of 16-bit mono sound at VIZ_LEV_RATE: the first moment `pre` samples in, the
    rest one 1/VIZ_LEV_FPS s apart (past its end: silence). NumPy (ImportError without it)."""
    import numpy as np
    N, hop = VIZ_LEV_FFT, VIZ_LEV_RATE // VIZ_LEV_FPS
    x = np.frombuffer(pcm16[: len(pcm16) // 2 * 2], "<i2").astype(np.float32) / 32768
    x = np.concatenate([np.zeros(N, np.float32), x, np.zeros(max(0, pre + frames * hop - len(x)), np.float32)])
    ends = N + pre + np.arange(frames) * hop                       # (each moment: the N samples before it)
    win = np.lib.stride_tricks.sliding_window_view(x, N)[ends - N]
    i = np.arange(N)
    blackman = (0.42 - 0.5 * np.cos(2 * np.pi * i / N) + 0.08 * np.cos(4 * np.pi * i / N)).astype(np.float32)
    mag = np.abs(np.fft.rfft(win * blackman, axis=1))[:, : N // 2] / N
    edges = [min(N // 2, max(1, int(40 * (16000 / 40) ** (b / VIZ_LEV_BANDS) * N / VIZ_LEV_RATE))) for b in range(VIZ_LEV_BANDS + 1)]
    top = np.maximum.reduceat(mag[:, : edges[-1]], edges[:-1], axis=1)   # (a band's loudest; one too narrow: its first)
    db = 20 * np.log10(np.maximum(1e-10, top))
    return np.round(np.clip((db + 13.5 + 70) / 70, 0, 1) * 255).astype(np.uint8).tobytes()


class Handler(BaseHTTPRequestHandler):
    server_version = "PlexPlaylistEditor"
    _by_key = None          # (the stream key this request came in by, if it did: _guard)

    # A device that connects and says nothing (or stops part way through its request) held a thread for ever.
    # Now it has HEAD_WAIT s to send the request's first line and headers, and BODY_WAIT s for what it posts;
    # nothing limits the answer (a paused player leaves its song's stream unread for as long as it likes).
    HEAD_WAIT, BODY_WAIT = 30, 120

    def handle_one_request(self):
        try:
            self.connection.settimeout(self.HEAD_WAIT)
        except OSError:
            pass
        super().handle_one_request()

    def log_message(self, fmt, *args):
        # (a connection let go before it asked for anything has no path or command yet: nothing to log)
        # (nor the app on someone's computer answering their YouTube Music calls: a sync is
        # thousands of those, and each is only half of a call this server made itself)
        path = getattr(self, "path", "")
        if "/api/" in path and getattr(self, "command", "GET") != "GET" and not path.startswith(("/api/ytm/relay/", "/api/tvapp/relay/")):
            # (turned away - not signed in, or an address that isn't there: an old TV page's /api/tv/diag, or anyone
            # at all making them up - is logged NOTFOUND_LINES a minute at most of each, then how many weren't: anyone
            # could fill the log with them otherwise. Audit 2026-11-27 L24)
            if len(args) > 1 and str(args[1]) in ("401", "404") and not _notfound_log_ok(str(args[1])):
                return
            sys.stderr.write("%s%s %s %s\n" % (self._ip(), " (outside)" if self._via_proxy() else "", self.command,
                                               self.path[:300]))

    # Requests from outside arrive through the reverse proxy (e.g. nginx on another machine), which
    # passes on the real address. Only the proxy's own requests are trusted for that.
    def _via_proxy(self):
        p = public()
        return bool(p) and self.client_address[0] == p["proxy"]

    def _ip(self):
        if self._via_proxy():
            try:
                return str(ipaddress.ip_address((self.headers.get("X-Real-IP") or "").strip()))
            except ValueError:
                pass
        return self.client_address[0]

    def _https(self):
        return self._via_proxy() and self.headers.get("X-Forwarded-Proto") == "https"

    def _page_base(self):
        """The address the page asking is open at, for links that come back to it (sign-ins' return
        addresses). The phone and Windows apps send a page's requests to the home address while it
        answers, the page still open at the web one (2026-11-15): they say so (X-StormAmp-Origin),
        taken only when it's this server's own public address."""
        o = (self.headers.get("X-StormAmp-Origin") or "").strip().rstrip("/")
        p = public()
        if p and o.lower() == f"https://{p['host']}":
            return o
        return f"{'https' if self._https() else 'http'}://{self.headers.get('Host')}"

    def _plain_http_ok(self):
        """The owner lets YouTube sign-ins come over plain http (ytm_plain_http), and this one is from the home
        network straight to here: not through any proxy, whose asker could be anywhere."""
        return bool((ytm_plain_http() or {}).get("on")) and not self._via_proxy() and signin_home(self.client_address[0]) \
            and not any(self.headers.get(h) for h in ("X-Forwarded-For", "X-Real-IP", "Forwarded"))

    def _here(self):
        """Is this request from a browser on this PC itself (not another device, not outside)?"""
        if self._via_proxy():
            return False
        ip = self.client_address[0]
        try:
            if ipaddress.ip_address(ip).is_loopback:
                return True
        except ValueError:
            return False
        return ip in lan_addresses()

    def _cookie(self, value, max_age, name=COOKIE, same_site="Strict"):
        secure = "; Secure" if self._https() else ""
        return f"{name}={value}; Path=/; HttpOnly; SameSite={same_site}; Max-Age={max_age}{secure}"

    @staticmethod
    def _theirs(headers):
        """An answer the browser may keep for a while ("private, max-age") is kept as that sign-in's
        (2026-11-20): Vary: Cookie has the browser ask again when the cookies aren't the ones it was
        fetched with. Without it, after switching who's listening or logging out on a shared browser, a
        book's ebook or audio, a playlist's poster and the like could be handed over from the browser's
        own copy, the server never asked whether this person may have it."""
        cc = headers.get("Cache-Control") or ""
        if cc.startswith("private") and "max-age" in cc and "cookie" not in (headers.get("Vary") or "").lower():
            headers["Vary"] = f"{headers['Vary']}, Cookie" if headers.get("Vary") else "Cookie"

    def _drain(self):
        # (a request answered before its body was read - turned away, or a route that needs none: a small body is
        # read first. Otherwise the connection closes with it unread, and Windows then resets it, so the asker can
        # lose the answer itself ("connection aborted"). A big one isn't waited for: OPEN_BODY. 2026-11-27)
        if self.command not in ("POST", "PUT", "PATCH", "DELETE") or getattr(self, "_body_read", None) is not None:
            return
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return
        if 0 < n <= OPEN_BODY:
            # (a few seconds at most: one that says it's sending and doesn't mustn't hold the answer, or a thread)
            try:
                self.connection.settimeout(5)
                self._body_read = self.rfile.read(n)
                if len(self._body_read) < n:
                    self.close_connection = True
            except OSError:
                self._body_read = b""
                self.close_connection = True
            finally:
                try:
                    self.connection.settimeout(None)
                except OSError:
                    pass

    def _send(self, status, body, ctype="application/json; charset=utf-8", headers=None):
        self._drain()
        data = body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")
        headers = {"Cache-Control": "no-store", **SECURITY_HEADERS, **(headers or {})}
        # (JSON and text, compressed for those who take it: a big playlist is a lot on mobile
        # data, sent as it is. Audio and pictures are already as small as they get)
        if (len(data) >= 2048 and ctype.startswith(("application/json", "text/")) and "Content-Encoding" not in headers
                and "gzip" in (self.headers.get("Accept-Encoding") or "").lower()):
            data = gzip.compress(data, compresslevel=5)
            headers["Content-Encoding"] = "gzip"
            headers["Vary"] = "Accept-Encoding"
        self._theirs(headers)
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        if getattr(self, "_renew", None) and "Set-Cookie" not in headers:
            headers["Set-Cookie"] = self._renew  # the session was extended: so is the cookie
        for k, v in headers.items():
            for one in v if isinstance(v, list) else [v]:  # a list: several Set-Cookie
                self.send_header(k, one)
        self.end_headers()
        self.wfile.write(data)

    def _body(self):
        """The request's JSON object ({} when there's none). A length that isn't a plain number
        (a negative one would wait for the connection to close), a body that isn't JSON or isn't
        an object ({...}): 400."""
        raw = (self.headers.get("Content-Length") or "0").strip()
        if not raw.isdigit():
            self.close_connection = True       # (what's left of it can't be told from the next request)
            raise ApiError(400, "Bad Content-Length")
        n = int(raw)
        # (a backup file to import, a playlist's poster: up to 50 MB; anything else is a few kB, a big
        # queue or playlist a few MB: 16 MB)
        big = urllib.parse.urlparse(self.path).path in ("/api/import", "/api/playlists/details")
        if not getattr(self, "uid", None) and n > OPEN_BODY:
            # (no one signed in - signing in, setting up, a profile switch, a party guest - sends a few hundred
            # bytes: a big body isn't read before anyone's known, audit 2026-11-27 L8)
            self.close_connection = True
            raise ApiError(413, "Too much sent")
        if n > (50 if big else 16) * 1024 * 1024:
            self.close_connection = True
            raise ApiError(413, "File too large" if big else "Too much sent")
        if getattr(self, "_body_read", None) is None:
            try:
                self.connection.settimeout(self.BODY_WAIT)
                self._body_read = self.rfile.read(n)     # (once: some routes ask again)
            finally:
                self.connection.settimeout(None)
            if len(self._body_read) < n:               # (it stopped part way)
                self.close_connection = True
                raise ApiError(400, "The request was cut short")
        try:
            b = json.loads(self._body_read or b"{}")
        except ValueError:
            raise ApiError(400, "The request isn't JSON") from None
        if not isinstance(b, dict):
            raise ApiError(400, "Expected a JSON object")
        return b

    def _stream_track(self, rk, offset=0, mp3=False, whole=False, kbps=320, alac=False):
        """Audio for the in-app player. Files browsers can play are sent from disk (with
        Range, so seeking works); other formats go through Plex's MP3 conversion, which
        has no length, so the player seeks by asking again from `offset` seconds.
        `mp3` converts any track (smaller: downloads, and streaming on mobile data), at about
        `kbps` (MP3_KBPS; formats browsers can't play are converted at the best, 320).
        `whole` waits for the whole conversion and sends it as a file, so it can be seeked
        in (see converted.py); not for long tracks (mixes), which would take Plex minutes
        to convert, longer than players wait: they stream as they're converted.
        `alac` (Apple's players, which can't seek in FLAC): a FLAC sent as Apple Lossless
        instead, the same audio (remuxed.py)."""
        t0 = time.monotonic()
        container, codec, path, part = plex.media(rk)
        path = map_path(path)                       # (Plex's path as this PC sees it: Settings › Folders)
        took = lambda how: None     # (the per-song timing line, 2026-11-10, taken out: audit 2026-11-20)
        ctype = None if mp3 else BROWSER_AUDIO.get((container, codec))
        kbps = kbps if mp3 and kbps in MP3_KBPS else 320
        t = library().get(rk) or {}
        if not ctype and whole and ((t.get("duration") or 0) <= 15 * 60000 or converted.kept(CONVERTED, rk, part, kbps)):
            try:
                kept = converted.get(CONVERTED, rk, part, lambda: plex.transcode_mp3(rk, f"ppe-{rk}-{time.time():.0f}", 0, kbps),
                                     (t.get("duration") or 0) / 1000, kbps)
            except (OSError, PlexError) as e:
                raise ApiError(502, f"Plex couldn't convert the track: {e}") from None
            return self._send_file(kept, "audio/mpeg")
        if not ctype:
            with plex.transcode_mp3(rk, f"ppe-{rk}-{time.time():.0f}", offset, kbps) as r:
                self._send_unsized(r, {"Content-Type": "audio/mpeg", "Cache-Control": "no-store", **SECURITY_HEADERS})
            return
        if alac and codec == "flac" and not (path and os.path.isfile(path)):
            path = file_here(None, part)            # (an iPhone's Apple Lossless copy is made from a file: borrowed)
        if not path or not os.path.isfile(path):
            # not here (Plex elsewhere, a path that doesn't match, a share that's down):
            # Plex sends the file instead, wherever it runs - slower to start, same bytes
            took("from Plex")
            try:
                return self._relay_part(part, ctype)
            except PlexError as e:
                raise ApiError(404, f"The track's file isn't here and Plex couldn't send it: {e}") from None
        # (an MP4 in pieces with no index, as Tidal's come: players can't seek in it, so a
        # plain copy of it, the same audio: remuxed.py)
        if alac and codec == "flac":
            ff = mvmove.tool("ffmpeg")
            apple = remuxed.get(REMUXED, path, ff, alac=True) if ff else None
            if apple:
                took("Apple Lossless copy")
                return self._send_file(apple, "audio/mp4")
            took("Apple Lossless copy failed: the FLAC")
        if (container == "mp4" or path.lower().endswith((".m4a", ".mp4"))) and remuxed.fragmented(path):
            ff = mvmove.tool("ffmpeg")
            plain = remuxed.get(REMUXED, path, ff) if ff else None
            if plain:
                path = plain
        if not (alac and codec == "flac"):
            took("the file")
        self._send_file(path, ctype)

    def _viz_pcm(self, rk, q):
        """`len` seconds (at most 60) of a song from `from` seconds, as raw mono sound (no
        header, little-endian), made by ffmpeg from the song's file: `rate` samples a second
        (VIZ_RATES; VIZ_RATE if not said), as 16-bit numbers, or with fmt=f32 32-bit floats
        (ready for Web Audio as they are: nothing for a slow TV to convert). For the Samsung
        TVs' visualiser (tvviz.js): their <audio> plays where Web Audio can't hear it, so the
        visualiser plays this silently in step with the song, and listens to that."""
        try:
            start = max(0.0, min(86400.0, float(q.get("from", ["0"])[0])))
            secs = max(1.0, min(60.0, float(q.get("len", ["20"])[0])))
            rate = int(q.get("rate", [str(VIZ_RATE)])[0])
        except ValueError:
            raise ApiError(400, "from and len are seconds, rate samples a second") from None
        if rate not in VIZ_RATES:
            raise ApiError(400, "rate: one of " + ", ".join(map(str, VIZ_RATES)))
        f32 = q.get("fmt") == ["f32"]
        return self._send(200, self._viz_sound(rk, start, secs, rate, f32), "application/octet-stream",
                          headers={"Cache-Control": "private, max-age=3600", "X-Viz-Rate": str(rate)})

    def _viz_levels(self, rk, q):
        """`len` seconds (at most 60) of a song's levels from `from` seconds, for a phone browser's visualiser (viz.js;
        viz_levels): VIZ_LEV_FPS moments a second, 64 bytes each. 404 without NumPy (viz.js: the sound instead)."""
        try:
            start = max(0.0, min(86400.0, float(q.get("from", ["0"])[0])))
            secs = max(1.0, min(60.0, float(q.get("len", ["20"])[0])))
        except ValueError:
            raise ApiError(400, "from and len are seconds") from None
        try:
            import numpy  # noqa: F401  (viz_levels's)
        except ImportError:
            raise ApiError(404, "NumPy isn't installed on the StormAmp PC (pip install numpy)") from None
        frames, pre = round(secs * VIZ_LEV_FPS), min(VIZ_LEV_FFT, round(start * VIZ_LEV_RATE))   # (the sound before it too)
        pcm = self._viz_sound(rk, start - pre / VIZ_LEV_RATE, secs + pre / VIZ_LEV_RATE, VIZ_LEV_RATE, False)
        return self._send(200, viz_levels(pcm, pre, frames), "application/octet-stream",
                          headers={"Cache-Control": "private, max-age=3600", "X-Viz-Fps": str(VIZ_LEV_FPS)})

    def _viz_sound(self, rk, start, secs, rate, f32):
        """A song's sound, `secs` seconds from `start`, mono, `rate` samples a second, 16-bit (or 32-bit floats), by ffmpeg."""
        ff = mvmove.tool("ffmpeg")
        if not ff:
            raise ApiError(404, "ffmpeg isn't installed on the StormAmp PC (winget install Gyan.FFmpeg)")
        try:
            _, _, path, part = plex.media(rk)
        except (PlexError, KeyError, IndexError, ValueError):
            raise ApiError(404, "No such song") from None
        path = file_here(path, part)
        if not path:
            raise ApiError(404, "The song's file isn't here, and Plex couldn't send it")
        # (one ffmpeg a piece, each a few seconds of a song: at most VIZ_FFMPEG at once, so a visualiser asking for
        # many - or several - can't start dozens on the server; one that waits too long is told to ask again. The
        # pieces themselves are kept by the device an hour: Cache-Control. Audit 2026-11-27 L29)
        if not _viz_ffmpeg.acquire(timeout=VIZ_FFMPEG_WAIT):
            raise ApiError(503, "The server is busy making visualiser sound: ask again in a moment")
        try:
            r = subprocess.run([ff, "-nostdin", "-v", "error", "-ss", f"{start:.3f}", "-t", f"{secs:.3f}", "-i", path,
                                "-vn", "-ac", "1", "-ar", str(rate), "-f", "f32le" if f32 else "s16le", "-"],
                               capture_output=True, timeout=60, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except (OSError, subprocess.TimeoutExpired) as e:
            # (ffmpeg's words name the song's file on the server: the owner's, L6)
            raise ApiError(502, f"ffmpeg: {e}", plain="Couldn't read the song for the visualiser") from None
        finally:
            _viz_ffmpeg.release()
        if r.returncode:
            raise ApiError(502, "ffmpeg couldn't read the song: " + r.stderr.decode("utf-8", "replace").strip()[-200:],
                           plain="Couldn't read the song for the visualiser")
        return r.stdout

    def _send_file(self, path, ctype, extra=None):
        """A file, honouring Range (players seek with it). extra: headers of its own (replacing these)."""
        size = os.path.getsize(path)
        start, end, status = 0, size - 1, 200
        m = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range") or "")
        if m and (m.group(1) or m.group(2)):
            if m.group(1):
                start = int(m.group(1))
                end = min(int(m.group(2)), size - 1) if m.group(2) else size - 1
            else:
                start = max(size - int(m.group(2)), 0)
            if start > end:
                return self._send(416, b"", "text/plain", headers={"Content-Range": f"bytes */{size}"})
            status = 206
        self.send_response(status)
        headers = {"Content-Type": ctype, "Content-Length": str(end - start + 1), "Accept-Ranges": "bytes",
                   "Cache-Control": "private, max-age=3600", **SECURITY_HEADERS, **(extra or {})}
        if status == 206:
            headers["Content-Range"] = f"bytes {start}-{end}/{size}"
        self._theirs(headers)
        for k, v in headers.items():
            self.send_header(k, v)
        self.end_headers()
        try:
            with open(path, "rb") as f:
                f.seek(start)
                left = end - start + 1
                while left > 0 and (chunk := f.read(min(256 * 1024, left))):
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (ConnectionError, OSError):
            pass  # the browser often drops a range request it no longer needs

    def _send_unsized(self, r, headers):
        """Send a stream with no length known (`r`: Plex converting a song as it goes), status 200.

        As it always was, for players: no Content-Length, and it ends when the connection does. A download can't
        tell that from Plex's stream breaking part way, or the server stopping: either way the connection just
        closes, and the app kept the cut-short file as the whole song (audit 2026-11-30, 8). So one that asks
        (the request header X-StormAmp-Whole: 1, and HTTP/1.1) gets it in chunks (Transfer-Encoding: chunked, the
        header echoed back so it knows), and the chunk that says "that's all" is sent only when reading Plex's
        stream ended without an error. An error reading it, and the connection is closed without that chunk: the
        app sees a broken answer, not a short song. This server answers as HTTP/1.0 otherwise, where chunks don't
        exist, so this one answer goes out as HTTP/1.1, with Connection: close as every answer here ends.

        A KNOWN LIMIT, not solved here: "without an error" is only as good as what Plex's own answer lets Python
        see (plex.py transcode_mp3: urllib, so http.client). If Plex sends the conversion in chunks, a cut is an
        IncompleteRead and is caught. If Plex states a length, a short one reads as a plain end, so what's left of
        that length is looked at below. But if Plex sends neither (the stream simply ends when it closes the
        connection), a conversion that dies and closes cleanly looks exactly like one that finished, and the last
        chunk IS sent: nothing on this side can tell them apart. Which of the three Plex does has not been looked
        at on a real server. What this does cover for certain: this server stopping or failing mid-song."""
        whole = self.headers.get("X-StormAmp-Whole") == "1" and self.request_version == "HTTP/1.1"
        if whole:
            self.protocol_version = "HTTP/1.1"      # (this request's answer only: the connection closes after it)
            headers = {**headers, "Transfer-Encoding": "chunked", "X-StormAmp-Whole": "1", "Connection": "close"}
        self.send_response(200)
        for k, v in headers.items():
            self.send_header(k, v)
        self.end_headers()
        self.close_connection = True  # no length known: the stream ends when the connection does
        try:
            while chunk := r.read(64 * 1024):
                self.wfile.write(b"%x\r\n%s\r\n" % (len(chunk), chunk) if whole else chunk)
            if whole and not getattr(r, "length", None):    # (a stated length with some of it still to come: cut short)
                self.wfile.write(b"0\r\n\r\n")       # (read to its end with no error: see the limit above)
        except (ConnectionError, OSError):
            pass  # player skipped or closed (or Plex's stream dropped: nothing more to send either way)
        except Exception as e:
            # (Plex's stream cut short is an http.client.IncompleteRead, which isn't an OSError. Asked for whole:
            # the answer just stops, with no last chunk. Not asked: as it was before)
            if not whole:
                raise
            print(f"A converted song's stream from Plex broke part way ({type(e).__name__}: {e}): not sent as whole", flush=True)

    def _pipe(self, r, headers):
        """Send an upstream response `r` (Plex, Tidarr, Audiobookshelf) on to the player: its
        status is already sent; `headers` are ours, plus its length and range. Without a length,
        it ends when the connection does."""
        for h in ("Content-Length", "Content-Range"):
            if r.headers.get(h):
                headers[h] = r.headers[h]
        self._theirs(headers)
        for k, v in headers.items():
            self.send_header(k, v)
        self.end_headers()
        self.close_connection = "Content-Length" not in headers
        try:
            while chunk := r.read(256 * 1024):
                self.wfile.write(chunk)
        except (ConnectionError, OSError):
            pass  # the player skipped, seeked or closed

    def _tidarr_play(self, tid, check=False):
        """A whole Tidal song for the in-app player, through Tidarr's own player (Tidarr streams
        it from Tidal with its sign-in), Range and all. `check`: just whether it would play,
        and if not why, as JSON (an audio element can't say)."""
        rng = self.headers.get("Range")
        try:
            r = tidarr_client().open_play(tid, "bytes=0-1" if check else rng)
        except tidarr.TidarrError as e:
            print(f"Tidal song {tid} won't stream: {e}")       # (the log says why, whatever the player shows)
            if check:
                return self._send(200, {"ok": False, "error": str(e)})
            raise ApiError(e.status if e.status in (400, 404, 416) else 502, str(e)) from None
        with r:
            if not check and rng in (None, "bytes=0-"):        # a song starting (not each seek)
                print(f"Tidal song {tid}: {r.status} {r.headers.get('Content-Type')} {r.headers.get('Content-Length') or 'no length'}")
            if check:
                return self._send(200, {"ok": True, "type": r.headers.get("Content-Type") or ""})
            self.send_response(r.status)
            headers = {"Content-Type": r.headers.get("Content-Type") or "audio/flac", "Accept-Ranges": "bytes",
                       "Cache-Control": "no-store", **SECURITY_HEADERS}
            self._pipe(r, headers)

    def _relay_part(self, key, ctype):
        """Pass a track's original file through from the Plex server, Range and all."""
        with plex.open_part(key, self.headers.get("Range")) as r:
            self.send_response(r.status)
            headers = {"Content-Type": ctype, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600",
                       **SECURITY_HEADERS}
            self._pipe(r, headers)

    def _home_face(self, key, caller):
        """A Plex Home user's picture, for Select User: from plex.tv's own addresses only, as for parties."""
        if not homes.can(key, caller):
            raise ApiError(404, "No picture")
        uid = str(urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).get("id", [""])[0])
        u = next((x for x in _home_people.get(_hk(key)) or [] if x["id"] == uid), None)
        url = (u or {}).get("thumb") or ""
        host = urllib.parse.urlsplit(url).hostname or ""
        got = None
        if url.startswith("https://") and (host == "plex.tv" or host.endswith(".plex.tv")):
            fk = "home:" + uid
            with _faces_lock:
                kept = _faces.get(fk)
            if kept and time.time() - kept[0] < (FACE_KEEP if kept[1] else FACE_MISS):
                got = kept[1]
            else:
                try:
                    got = _face_fetch(url)
                except Exception:                                   # noqa: BLE001
                    got = None
                with _faces_lock:
                    _faces[fk] = (time.time(), got)
        if not got:
            raise ApiError(404, "No picture")
        return self._send(200, got[0], got[1], headers={"Cache-Control": "private, max-age=21600"})

    def _profiles(self):
        """The people signed in on this device: {slot: session token}."""
        c = http.cookies.SimpleCookie()
        try:
            c.load(self.headers.get("Cookie") or "")
        except http.cookies.CookieError:
            return {}
        return {k[len(PROFILE):]: m.value for k, m in c.items()
                if k.startswith(PROFILE) and re.fullmatch(r"[0-9a-f]{12}", k[len(PROFILE):])}

    def _profile_routes(self, p):
        if not LAN:  # (no sign-in: there's only the owner)
            if p == "/api/profiles":
                return self._send(200, {"authRequired": False, "profiles": [], "current": None})
            raise ApiError(400, "Nobody signs in on this server")
        slots, cookies = self._profiles(), []
        if p == "/api/profiles":
            # whoever's signed in now joins the TV's people (a new sign-in, or a TV from before)
            token = self._token()
            uid = auth.user(token)
            if uid and slots.get(profile_slot(uid)) != token:
                old = slots.get(profile_slot(uid))
                if old:
                    auth.logout(old)  # (they signed in again: the new session replaces it)
                if profile_slot(uid) in slots or len(slots) < MAX_PROFILES:
                    slots[profile_slot(uid)] = token
                    cookies.append(self._cookie(token, SESSION_DAYS * 86400, PROFILE + profile_slot(uid)))
            people = []
            for slot, tok in slots.items():
                who = auth.user(tok)
                if not who or profile_slot(who) != slot:  # ended (signed out, or not used for SESSION_DAYS)
                    cookies.append(self._cookie("", 0, PROFILE + slot))
                    continue
                # ("pin": switching to them from here asks for their PIN - asked before anything is stopped)
                people.append({**user_info(who), "slot": slot,
                               **({"pin": True} if who != uid and owner_pin_set(who) else {})})
            people.sort(key=lambda u: (not u["owner"], u["name"].lower()))
            return self._send(200, {"authRequired": True, "profiles": people, "current": profile_slot(uid) if uid else None,
                                    "max": MAX_PROFILES}, headers={"Set-Cookie": cookies} if cookies else None)
        slot = str(self._body().get("slot") or "")
        token = slots.get(slot)
        uid = auth.user(token)
        if p == "/api/profiles/switch" and self.command == "POST":
            if not uid or profile_slot(uid) != slot:
                return self._send(401, {"error": "That person isn't signed in on this device any more."},
                                  headers={"Set-Cookie": self._cookie("", 0, PROFILE + slot)} if token else None)
            if owner_pin_set(uid) and auth.user(self._token()) != uid:
                # Owner PIN (audit 2026-11-20), and anyone's own since 27 Nov (M12): once someone has set one, anyone
                # else on this device needs it to become them (a shared TV or tablet keeps everyone's sign-in). Tries
                # are limited: OWNER_PIN_TRIES in 15 minutes, for each person's PIN apart.
                pin = str(self._body().get("pin") or "")
                if not pin:
                    return self._send(403, {"error": f"Enter {user_info(uid)['name']}'s PIN", "pin": True})
                ok = owner_pin_try(pin, self._ip(), uid)
                if ok is None:
                    raise ApiError(429, "Too many wrong PINs. Try again later")
                if not ok:
                    return self._send(403, {"error": "That's not the PIN", "pin": True})
            if self._body().get("check") is True:
                # (asked before the page lets go of whoever's listening: is this switch going to work? Nothing
                # changes. Deep review 2026-11-21: the PIN was only asked for once their music had been stopped.)
                return self._send(200, {"ok": True})
            auth.refresh(token)
            return self._send(200, {"user": user_info(uid)}, headers={"Set-Cookie": [
                self._cookie(token, SESSION_DAYS * 86400), self._cookie(token, SESSION_DAYS * 86400, PROFILE + slot)]})
        if p == "/api/profiles/forget" and self.command == "POST":
            if not token:
                raise ApiError(404, "That person isn't signed in on this device.")
            cookies.append(self._cookie("", 0, PROFILE + slot))
            if self._token() == token:
                cookies.append(self._cookie("", 0))
            self._lent_out(auth.user(token))
            auth.logout(token)  # (signs them out of this device only)
            return self._send(200, {"ok": True}, headers={"Set-Cookie": cookies})
        raise ApiError(404, "Not found")

    def _token(self, name=COOKIE):
        c = http.cookies.SimpleCookie()
        try:
            c.load(self.headers.get("Cookie") or "")
        except http.cookies.CookieError:
            return None
        return c[name].value if name in c else None

    def _guard(self, path):
        # Block DNS-rebinding and cross-site requests: right Host, and writes need a
        # custom header, which browsers won't send cross-origin without a CORS preflight.
        self._renew = None
        self._body_read = None                 # (this request's body, once read: _body)
        try:
            self.connection.settimeout(None)   # (the request's here: no limit on answering it; see HEAD_WAIT)
        except OSError:
            pass
        self.uid, self.px, self.api_scope, self.guest = None, None, None, None
        self._by_key = None                    # (one connection carries many requests: each says for itself)
        if not host_ok(self.headers.get("Host"), self._via_proxy()):
            raise ApiError(403, "Bad host")
        bearer = (self.headers.get("Authorization") or "").strip()
        if bearer[:7].lower() == "bearer " and path.startswith("/api/"):
            # an API key (Home Assistant and the like; auth.py): a browser never sends one by itself, so it needs no
            # X-PPE header; it reaches only API_KEY_PATHS, as the person who made it
            if plex is None:
                raise plex_unavailable()
            got = auth.api_key(bearer[7:].strip())
            locked = None if got else auth.api_key_locked(bearer[7:].strip())
            if locked or (got and not may(got[0], "apikeys") and users.name(got[0])):
                when = datetime.fromtimestamp((locked or time.time()) + KEY_LOCK_DAYS * 86400).strftime("%d %b %Y")
                raise ApiError(401, f"That API key is locked: API keys have been turned off for its person. "
                                    f"It's deleted on {when} unless they're turned back on")
            if not got or not (got[0] == OWNER or users.name(got[0])):
                raise ApiError(401, "That API key isn't valid (revoked, or mistyped)")
            if (self.command, path) not in API_KEY_PATHS[got[1]]:
                if got[1] == "tvapps":
                    raise ApiError(403, "This key can only update the Samsung TV app")
                raise ApiError(403, "This key can only see what's playing, not control it" if (self.command, path) in
                               API_KEY_PATHS["control"] else "This key can't choose what plays (make a Control and "
                               "Choose Music key for that)" if (self.command, path) in API_KEY_PATHS["play"]
                               else "An API key can't reach that")
            if path == "/api/thumb":   # (an album's cover, by its key: not a playlist's or a book's)
                qs = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
                if set(qs) - {"a", "s"} or not re.fullmatch(r"\d{1,15}", qs.get("a", [""])[0]):
                    raise ApiError(403, "An API key can't reach that")
            self.uid, self.api_scope = got
            self.px = plex_for(self.uid)
            if not self.px:
                raise ApiError(401, "That API key's person can't reach this server any more")
            return
        if self.command != "GET" and self.headers.get("X-PPE") != "1":
            raise ApiError(403, "Missing X-PPE header")
        if path.startswith("/api/party/"):
            return self._party_guard(path)
        if path in MIRROR_API:
            return                              # (the Tidal helper: proves itself with its key, _mirror_helper)
        if path.startswith("/api/") and path not in OPEN_API:
            free = plex_free(self.command, path, urllib.parse.urlparse(self.path).query)
            if plex is None and not free:
                raise plex_unavailable()
            if LAN:  # --local (this PC only) needs no sign-in
                token = self._token()
                self.uid = auth.user(token)
                if not self.uid and (re.fullmatch(r"/api/stream/(\d+|abs-[\w-]+)", path) or path == "/api/thumb"
                                     # (a lent song's stream, lent.py: reading it only, never uploading or withdrawing)
                                     or (self.command == "GET" and LENT_PATH.fullmatch(path))
                                     or re.fullmatch(r"/api/video/\d+/\d+", path)
                                     or re.fullmatch(r"/api/video/\d+/\d+/hls/(start\.m3u8|stop|session/[\w/.-]{1,120})", path)):
                    # a TV's own media player, or a Chromecast (songs and their covers, and the
                    # TV's music videos, as they are or as Plex converts them: 2026-11-25, the 2019
                    # Samsung can't play AV1), with the page's stream key (auth.stream_key)
                    qs = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
                    k = qs.get("k", [""])[0]
                    if path == "/api/thumb" and (set(qs) - {"a", "s", "k"} or not re.fullmatch(r"\d{1,15}", qs.get("a", [""])[0])):
                        raise ApiError(401, "Please log in")   # (a cover by its key only: not a playlist's or a book's, audit 2026-11-20)
                    who = auth.stream_user(k)
                    if who and (who == OWNER or users.name(who)):
                        self.uid = who
                        self._by_key = k            # (a converted video's playlists hand it on: _api_video_hls)
                        self.px = plex_if_up(self.uid) if free else plex_for(self.uid)
                        return
                if not self.uid:
                    raise ApiError(401, "Please log in")
                seen_as = self.headers.get("X-PPE-Uid")
                if self.command != "GET" and seen_as and seen_as != str(self.uid):
                    # (the page still shows someone else: the browser's sign-in changed under it, audit 2026-11-20)
                    raise ApiError(409, "This page is signed in as someone else now: reload it")
                auth.touch(token, device_label(self.headers.get("User-Agent")), self._via_proxy())   # (Signed-In Devices)
                if auth.refresh(token):
                    self._renew = self._cookie(token, SESSION_DAYS * 86400)
            else:
                self.uid = OWNER
            self.px = plex_if_up(self.uid) if free else plex_for(self.uid)  # their playlists, plays and ratings

    def _party_guard(self, path):
        """A party's endpoints (party.py): whoever's signed in, or a guest of a "link" party with
        the party cookie. A guest is never anyone on this server: self.uid stays None, self.guest
        holds (code, member), and PARTY_GUEST is every path that cookie reaches."""
        if plex is None:
            raise plex_unavailable()
        here = (self.command, path)
        if here not in PARTY_GUEST and here not in {("POST", "/api/party/start"), ("POST", "/api/party/end"),
                                                    ("POST", "/api/party/device"), ("POST", "/api/party/save"),
                                                    ("POST", "/api/party/settings"), ("POST", "/api/party/kick"),
                                                    ("GET", "/api/party/list")}:
            raise ApiError(404, "Not found")
        token = self._token() if LAN else None
        self.uid = auth.user(token) if LAN else OWNER
        if self.uid:
            auth.touch(token, device_label(self.headers.get("User-Agent")), self._via_proxy())
            if auth.refresh(token):
                self._renew = self._cookie(token, SESSION_DAYS * 86400)
            self.px = plex_for(self.uid)
            return
        self.guest = parties.guest(self._token(PARTY_COOKIE))
        if self.guest:
            if here not in PARTY_GUEST:
                raise ApiError(403, "A party guest can't do that")
            return
        if here not in PARTY_OPEN:
            raise ApiError(401, "Please log in")

    @property
    def owner(self):
        return self.uid == OWNER

    def _books_ok(self):
        if not can_books(self.uid):
            raise ApiError(403, "Books isn't turned on for you. Ask the server's owner.")

    def _owner_only(self):
        if not self.owner:
            raise ApiError(403, "Only the owner of the Plex server can do that")

    def _said(self, e):
        """An error's words for whoever asked: its plain ones (e.plain) for anyone but the owner, when it has them;
        what was hidden goes in the log (audit 2026-11-27 L6, L7, L13)."""
        plain = getattr(e, "plain", None)
        if not plain or plain == str(e) or getattr(self, "uid", None) == OWNER:
            return str(e)
        if getattr(e, "status", None) != 503:       # (Plex off or starting: its log says so already, once)
            print(f"Error told plainly to {user_info(self.uid)['name'] if getattr(self, 'uid', None) else 'someone not signed in'}"
                  f" ({self.path.split('?')[0]}): {e}", flush=True)
        return plain

    def _music(self, key):
        """Others may only reach the music library through the shared endpoints."""
        if self.owner or in_music(str(key)):
            return
        # (a song, album or artist of an unticked music library that's shared with them in Plex: in a playlist of theirs)
        sec = ((_lib.get("rest") or {}).get("of") or {}).get(str(key))
        try:
            if sec is not None and sec in unticked_for(self.uid):
                return
        except PlexError:
            pass
        raise ApiError(404, "Not in the music library")

    def _session_routes(self, p):
        if p == "/api/profiles" or p.startswith("/api/profiles/"):
            return self._profile_routes(p)
        if p == "/api/find":
            # a TV looking for StormAmp on the home network (tizen/launcher.js, Android's Find.kt):
            # that this is it, and its web address (the public name, when there is one). Open to
            # any page (the Samsung launcher isn't one of this server's), and nothing private.
            pub = public()
            return self._send(200, {"app": "StormAmp", "web": f"https://{pub['host']}" if pub else None},
                              headers={"Access-Control-Allow-Origin": "*"})
        if p == "/api/home/proof":
            # an app asking the home address to prove it's this server, before it sends it a sign-in
            # (auth.home_secret). Never through the proxy: only the server itself, on the home network,
            # answers - or something elsewhere pretending to be it could pass the question on to the web
            # address and hand back the answer
            qs = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            sid, n = qs.get("sid", [""])[0], qs.get("n", [""])[0]
            if self._via_proxy() or not re.fullmatch(r"[0-9a-f]{16}", sid) or not re.fullmatch(r"[0-9a-f]{32}", n):
                raise ApiError(404, "Not found")
            if not _within(_proof_asks, self._ip(), 30, 60) or not auth.live_sid(sid):
                raise ApiError(404, "Not found")     # (only a sign-in that's still good, audit 2026-11-20)
            return self._send(200, {"proof": auth.home_proof(sid, n)})
        if p == "/api/tvlook":
            # the TV app's launch screen (tizen/launcher.js): the accent colour of whoever last listened on it, by the
            # random id it made for itself (tvlook.py). Open to any page (the launcher isn't one of this server's); only
            # the colour goes out, to whoever has the id
            if self.command != "GET":
                raise ApiError(405, "Method not allowed")
            uid = tvlooks.owner(urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).get("id", [""])[0])
            accent = prefs.accent_for(uid, "tv") if uid and users.name(uid) else None   # (the TV's own, if it has one)
            return self._send(200, {"accent": accent}, headers={"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"})
        if p.startswith("/api/tvsetup/") and p in OPEN_API:
            return self._tv_setup_open(p)
        if p == "/api/session":
            uid = auth.user(self._token()) if LAN else OWNER
            return self._send(200, {"authRequired": LAN, "loggedIn": bool(uid),
                                    "user": user_info(uid) if uid else None,
                                    # (the Plex server's id only for someone signed in, and why it can't be reached
                                    # in Plex's own words only for the owner: audit 2026-11-27 L7)
                                    "plex": {"ok": plex is not None, "setup": needs_setup(),
                                             "id": current_server_id() if uid else None, "off": plex_off(),
                                             "error": None if plex else _plex_why(uid == OWNER)},
                                    "server": server_info() if uid == OWNER else None,
                                    "restore": not uid and not self._via_proxy() and fresh_server(),   # (Bring StormAmp From Another Computer)
                                    "arrived": uid == OWNER and os.path.isfile(os.path.join(DATA, transfer.ARRIVED)),
                                    "can": can_info(uid) if uid else None, "atmos": atmos_info() if uid else None,
                                    "version": VERSION if uid else None,    # (Settings › About, for everyone)
                                    # (Switch User in Activity: this device keeps a Plex Home sign-in they came in by)
                                    "plexHome": bool(uid) and LAN and homes.can(self._token(HOME_COOKIE), uid)})
        if p in ("/api/setup/restore", "/api/setup/restore/upload"):
            return self._setup_restore(p)
        if p == "/api/setup/start" and self.command == "POST":
            if not current_server_id() and self._via_proxy():
                raise ApiError(403, "Set up the Plex server from your home network.")
            back = f"{self._page_base()}/?plexsetup=1"
            nonce, url = start_plex_signin(self._ip(), back)
            return self._send(200, {"url": url}, headers={"Set-Cookie": self._cookie(nonce, 900, PIN_COOKIE, "Lax")})
        if p == "/api/setup/servers" and self.command == "POST":
            return self._send(200, setup_servers(self._token(PIN_COOKIE), self._via_proxy()))
        if p == "/api/setup/connect" and self.command == "POST":
            info = setup_connect(self._token(PIN_COOKIE), self._body())
            token = auth.new_session(OWNER, device_label(self.headers.get("User-Agent")))  # whoever set it up owns that server
            return self._send(200, {**info, "user": user_info(OWNER)}, headers={"Set-Cookie": [
                self._cookie(token, SESSION_DAYS * 86400), self._cookie("", 0, PIN_COOKIE, "Lax")]})
        if p == "/api/plex/start" and self.command == "POST":
            # Plex's page sends the browser back here when done (the Host was checked by _guard)
            back = f"{self._page_base()}/?plexlogin=1"
            nonce, url = start_plex_signin(self._ip(), back)
            return self._send(200, {"url": url}, headers={"Set-Cookie": self._cookie(nonce, 900, PIN_COOKIE, "Lax")})
        if p == "/api/plex/tvstart" and self.command == "POST":
            # the TV app (static/tv.html), and Add someone in the web app: a code to type in at
            # plex.tv/link on a phone; then /api/plex/finish, asked every few seconds, signs
            # the device in once that's done
            nonce, code = start_plex_signin(self._ip(), None, link=True)
            return self._send(200, {"code": code}, headers={"Set-Cookie": self._cookie(nonce, 900, PIN_COOKIE, "Lax")})
        if p == "/api/plex/finish" and self.command == "POST":
            b = self._body()
            got = finish_plex_signin(self._token(PIN_COOKIE), home=b.get("home") is True)
            if got[0] == "home":
                # (an account in a Plex Home: Select User next. "always": the Home user this device always uses,
                # picked at once when no PIN's needed for them)
                _, key, people = got
                h, _ = homes.get(key)
                cookies = [self._cookie(key, SESSION_DAYS * 86400, HOME_COOKIE), self._cookie("", 0, PIN_COOKIE, "Lax")]
                want = next((u for u in people if u["id"] == str(b.get("always") or "")), None)
                if not (want and h and not _home_pin_needed(want, h, None)):
                    return self._send(200, {"pick": True, "users": home_view(people, h or {}, None),
                                            "ask": want["id"] if want else None}, headers={"Set-Cookie": cookies})
                uid = plex_home_pick(key, None, want["id"], None, self._ip())
            else:
                uid, cookies = got[0], [self._cookie("", 0, PIN_COOKIE, "Lax")]
            token = auth.new_session(uid, device_label(self.headers.get("User-Agent")))
            return self._send(200, {"loggedIn": True, "user": user_info(uid)}, headers={"Set-Cookie": [
                self._cookie(token, SESSION_DAYS * 86400), *cookies]})
        if p == "/api/plex/home" and self.command == "GET":
            caller = auth.user(self._token())
            key = self._token(HOME_COOKIE)
            h, _, people = plex_home_users(key, caller)
            return self._send(200, {"users": home_view(people, h, caller)})
        if p == "/api/plex/home/face" and self.command == "GET":
            return self._home_face(self._token(HOME_COOKIE), auth.user(self._token()))
        if p == "/api/plex/home/pick" and self.command == "POST":
            b, caller, key = self._body(), auth.user(self._token()), self._token(HOME_COOKIE)
            got = plex_home_pick(key, caller, b.get("id"), b.get("pin"), self._ip(), check=b.get("check") is True)
            if isinstance(got, dict):
                return self._send(403, got)
            if b.get("check") is True:
                return self._send(200, {"ok": True})
            token = auth.new_session(got, device_label(self.headers.get("User-Agent")))
            return self._send(200, {"loggedIn": True, "user": user_info(got), "slot": profile_slot(got)},
                              headers={"Set-Cookie": self._cookie(token, SESSION_DAYS * 86400)})
        if p in ("/api/stormlight/signin", "/api/marquee/signin") and self.command == "POST":
            # StormLight (stormlight_signin): no cookie of its own, the session's cookie handed back for its
            # built-in browser to keep, which then opens StormAmp's pages signed in
            b, ip = self._body(), self._ip()
            # (from the proxy with no real address passed on, the proxy's own home address isn't the asker's)
            home = signin_home(ip) and not (self._via_proxy() and ip == self.client_address[0])
            uid, session = stormlight_signin(b.get("token"), str(b.get("device") or ""), ip, self._https(), home,
                                          b.get("deviceId") or None)
            return self._send(200, {"loggedIn": True, "user": user_info(uid),
                                    "cookie": self._cookie(session, SESSION_DAYS * 86400)})
        if p == "/api/logout" and self.command == "POST":
            self._lent_out(auth.user(self._token()) if LAN else None)
            auth.logout(self._token())
            cookies = [self._cookie("", 0)]
            if LAN and self._token(HOME_COOKIE) and not any(auth.user(t) for t in self._profiles().values()):
                # (nobody left signed in on this device: its Plex Home sign-in goes with them)
                homes.drop(self._token(HOME_COOKIE))
                cookies.append(self._cookie("", 0, HOME_COOKIE))
            return self._send(200, {"loggedIn": False}, headers={"Set-Cookie": cookies})
        raise ApiError(404, "Not found")

    def _mirror_status(self, body):
        """Pay Back on Tidal from a player's Play On status (tidalmirror.Mirror.report, soft): the player's own song
        while it plays, so Tidal keeps following a page whose play reports got stuck (5 Dec 2026). Only a player's
        own (not a Chromecast it drives), only library songs. Never in the way of the status itself."""
        try:
            st = body.get("state") if isinstance(body.get("state"), dict) else {}
            tr = st.get("track") if isinstance(st.get("track"), dict) else None
            dev = str(body.get("id") or "")
            if body.get("kind") == "cast" or not re.fullmatch(r"[\w.-]{8,80}", dev):
                return
            if tr is None:
                return mirror.report(None, "stopped", 0, dev, None, soft=True)
            rk = str(tr.get("ratingKey") or "")
            pos = st.get("pos")
            if not re.fullmatch(r"\d+", rk) or not isinstance(pos, (int, float)) or pos < 0:
                return
            lib = _lib["lib"]
            mirror.report(rk, "playing" if st.get("playing") else "paused", int(pos * 1000), dev,
                          lib.get(rk) if lib else None, soft=True)
        except Exception as e:
            print(f"Pay Back on Tidal: {type(e).__name__}: {e}", flush=True)

    def _remote_routes(self, p, q):
        """Remote control between one person's players (remote.py)."""
        one = lambda k, d="": q.get(k, [d])[0]
        try:
            if p == "/api/remote/state" and self.command == "POST":
                body = self._body()
                r = remote.state(self.uid, body, self._ip())    # (where from: its `net`, for lent songs)
                if not self.api_scope:
                    places.heard(self.uid, body)          # (kept to carry on from elsewhere: lastplace.py)
                if self.owner and mirror.on and not self.api_scope:
                    self._mirror_status(body)
                return self._send(200, r)
            # Continue where you left off: the person's other devices' last places, and carrying on
            # from one (it's paused there if it's still playing). Not for an API key.
            if p.startswith("/api/remote/continue"):
                if self.api_scope:
                    raise ApiError(403, "Not with an API key")
                if p == "/api/remote/continue" and self.command == "GET":
                    out = places.listing(self.uid, one("id") or None)
                    now_ = time.time()
                    for x in out:
                        d = remote.device(self.uid, x["id"])
                        x["live"] = bool(d)
                        x["playing"] = bool(d and (d.get("state") or {}).get("playing"))
                        if x["playing"]:
                            x["at"] = now_                  # (being listened to right now: the newest)
                    out.sort(key=lambda x: -(x["at"] or 0))
                    return self._send(200, {"places": out, "mine": places.at(self.uid, one("id")), "now": time.time()})
                if p == "/api/remote/continue" and self.command == "POST":
                    body = self._body()
                    src = str(body.get("from") or "")
                    place = places.get(self.uid, src)
                    d = remote.device(self.uid, src)
                    if d and (d.get("state") or {}).get("playing") and src != str(body.get("id") or ""):
                        try:
                            remote.command(self.uid, {"to": src, "cmd": "pause"})
                        except (LookupError, ValueError):
                            pass                            # (gone meanwhile: nothing to pause)
                        # (and what it says now, if it's newer: the song it's on, from where it is)
                        st = d.get("state") or {}
                        if (st.get("track") or {}).get("ratingKey") == place["track"]["ratingKey"]:
                            place["at"] = float(st.get("pos") or place["at"]) + max(0, time.time() - d.get("at", time.time()))
                    return self._send(200, place)
                if p == "/api/remote/continue/forget" and self.command == "POST":
                    places.forget(self.uid, str(self._body().get("from") or ""))
                    return self._send(200, {"ok": True})
            if p == "/api/remote/bye" and self.command == "POST":
                return self._send(200, remote.bye(self.uid, self._body()))
            if p == "/api/remote/wait":
                return self._send(200, remote.wait(self.uid, one("id"), int(one("after", "-1") or -1)))
            if p == "/api/remote/poll":
                return self._send(200, remote.poll(self.uid, one("id") or None, int(one("after", "-1") or -1),
                                                   int(one("v", "-1") or -1)))
            if p == "/api/remote/devices":
                r = remote.devices(self.uid, int(one("v", "-1") or -1))
                if self.api_scope:   # (an API key: what it may do, so Home Assistant offers only those controls)
                    r["scope"] = self.api_scope
                    # (whose key it is, as a stable id that isn't the account's own: Home Assistant's reauth refuses
                    # another person's key with it, homeassistant config_flow.py)
                    r["person"] = hashlib.sha256(("person:" + str(self.uid)).encode()).hexdigest()[:16]
                return self._send(200, r)
            if p == "/api/remote/queue":
                return self._send(200, remote.queue(self.uid, one("id")))
            if p == "/api/remote/command" and self.command == "POST":
                body = self._body()
                if self.api_scope and (not isinstance(body, dict) or body.get("cmd") not in API_KEY_COMMANDS):
                    raise ApiError(403, "An API key can only play, pause, skip, seek and set the volume, shuffle and repeat")
                return self._send(200, remote.command(self.uid, body))
            # choosing what plays (a "play" API key, or the app): by name, their playlists, and playing by id
            if p == "/api/remote/playlists":
                return self._send(200, {"playlists": [{k: x.get(k) for k in ("id", "title", "count", "smart")}
                                                      for x in self._remote_playlists()]})
            if p == "/api/remote/playlist":
                pl = self._remote_playlist(one("id"))
                return self._send(200, {"playlist": {k: pl.get(k) for k in ("id", "title", "count", "smart")},
                                        "items": [_slim_track(t) for t in self._pl(pl["id"]).playlist_items(pl["id"])]})
            if p == "/api/remote/find":
                pls, items = self._remote_playlists(), {}

                def items_of(pl):
                    if pl["id"] not in items:
                        items[pl["id"]] = self._pl(pl["id"]).playlist_items(pl["id"])
                    return items[pl["id"]]
                return self._send(200, {"results": keyplay.find(one("q")[:200], pls, items_of,
                                                                lambda s: library().search(s, 10))})
            if p == "/api/remote/play" and self.command == "POST":
                return self._send(200, self._remote_play(self._body()))
        except LookupError as e:
            raise ApiError(404, str(e))
        except ValueError as e:
            raise ApiError(400, str(e))
        raise ApiError(404, "Not found")

    # ---------------------------------------------------------------- recent queues (queues.py)
    # Getting a play queue back after it's lost. The player keeps a copy just before a queue is
    # replaced, cleared or stopped - on the device (Undo, and offline) and here, so a queue lost
    # on one device can be brought back from another.
    def _api_queues_keep(self, p, q, m):
        try:
            return self._send(200, queues.keep(self.uid, self._body()))
        except ValueError as e:
            raise ApiError(400, str(e))

    def _api_queues_list(self, p, q, m):
        return self._send(200, {"queues": queues.listing(self.uid)})

    def _api_queues_one(self, p, q, m):
        try:
            return self._send(200, queues.get(self.uid, m.group(1)))
        except LookupError as e:
            raise ApiError(404, str(e))

    def _api_queues_forget(self, p, q, m):
        want = self._body().get("id")
        try:
            return self._send(200, queues.forget(self.uid, str(want) if want else None))
        except LookupError as e:
            raise ApiError(404, str(e))

    # ---------------------------------------------------------------- parties (party.py)
    def _party_me(self, code):
        """(code, member) for whoever is asking about this party: a signed-in person is their own
        uid; a guest is the member their party cookie stands for, and only in that party."""
        code = str(code or "").strip().upper()
        if not code:
            raise ApiError(400, "Which party? Its code")
        if self.guest:
            if self.guest[0] != code:
                raise ApiError(403, "That guest link is for another party")
            return self.guest
        return code, self.uid

    def _party_tidal_ok(self, code):
        """May whoever's asking search Tidal in this party? A person: if the owner lets them (Settings
        › People). A guest: if the host has let this party's guests - nothing else of Tidal's."""
        if self.guest:
            # (and only while the host has Tidal themself: the owner may have taken it away since)
            return parties.guest_tidal(code) and _host_tidal(parties.host_of(code, self.guest[1])[0])
        return bool(self.uid and may(self.uid, "tidal.search"))

    def _party_guest_tidal(self, want):
        """The host letting their party's guests search Tidal: only a host who can search and play
        Tidal themself can lend it (the page doesn't offer it otherwise)."""
        if want and not _host_tidal(self.uid):
            raise ApiError(403, "You can't search and play Tidal yourself, so you can't let guests")
        return bool(want)

    def _party_name(self):
        return "Guest" if self.guest else user_info(self.uid)["name"]

    def _party_view(self, code, mid):
        """The party, plus what the host's player is playing and its queue with who added what.
        The queue is the one that player already tells the server (remote.py): none is kept here."""
        host_uid, did = parties.host_of(code, mid)
        d = remote.device(host_uid, did)
        if d and d["live"]:
            self._party_flush(code, host_uid, did)   # (songs added while it was away: send them now)
        snap = parties.snapshot(code, mid)
        adds, q = snap.pop("adds", {}), (d or {}).get("queue") or {}
        tracks = q.get("tracks") or []
        # Added, but not in what that player says it's playing: it hasn't picked them up yet
        # (asleep, in the background, off the network). They aren't lost - remote.py holds a
        # queue's adds for SLOW - and saying so beats a song quietly going nowhere.
        have = {str(t.get("ratingKey") or "") for t in tracks}
        now = time.time()
        waiting = [{"ratingKey": k, "title": a["title"], "artist": a["artist"], "by": a["name"],
                    "mine": a["mine"], "at": a["at"]}
                   for k, a in adds.items() if k not in have and now - a["at"] < party_mod.WAITING]
        return {**snap, "waiting": sorted(waiting, key=lambda x: x["at"]), "mayTidal": self._party_tidal_ok(code),
                "player": {"name": (d or {}).get("name") or snap["device"], "live": bool(d and d["live"]),
                                   "state": _party_state((d or {}).get("state")), "at": (d or {}).get("at") or 0},
                "queue": {"index": int(q.get("index") or 0), "from": q.get("from") or "",
                          "tracks": [{**_party_track(t), **_party_by(adds.get(str(t.get("ratingKey") or "")))}
                                     for t in tracks]},
                "remoteVer": remote.version(host_uid), "now": time.time()}

    def _party_flush(self, code, host_uid, did):
        """A player that had gone is back: give it the songs added while it was away."""
        held = parties.take_held(code)
        if not held:
            return
        try:
            remote.command(host_uid, {"to": did, "cmd": "add", "arg": {"tracks": held, "next": False}})
        except (LookupError, ValueError):
            parties.hold(code, held)                 # (gone again: keep holding them)

    def _party_routes(self, p, q):
        """A party: the people the host invited add to what the host's player is playing."""
        one = lambda k, d="": q.get(k, [d])[0]   # noqa: E731
        post = self.command == "POST"
        b = self._body() if post else {}
        if post and not isinstance(b, dict):
            raise ApiError(400, "Expected an object")
        try:
            if p in ("/api/party/at", "/api/party/join") and self.uid is None and not _under(_party_asks, self._ip(), 20, 60):
                # (someone not signed in, trying codes: only the ones that led nowhere count, below - a houseful of
                # guests opening the right link from one address is never turned away, deep review 2026-11-21)
                raise ApiError(429, "Too many tries just now. Wait a minute and try again")
            if p == "/api/party/at":
                # Where a link leads, before joining: its name and who is hosting, nothing else
                # (and only for a party that takes guests).
                return self._send(200, parties.at(one("code"), self.uid is not None))
            if p == "/api/party/join" and post:
                if self.uid is None and not _within(_party_guest_joins, self._ip(), *PARTY_GUEST_JOINS):
                    raise ApiError(429, "Too many guests joined from here just now. Wait a few minutes and try again")
                party, mid, token = parties.join(str(b.get("code") or ""), self.uid,
                                                 b.get("name") if self.uid is None else self._party_name(),
                                                 ip=self._ip() if self.uid is None else None)
                head = {"Set-Cookie": self._cookie(token, party_mod.GUEST_SECS, PARTY_COOKIE, "Lax")} if token else None
                if token:
                    self.guest = (party["code"], mid)
                return self._send(200, self._party_view(party["code"], mid), headers=head)
            if p == "/api/party/view":
                return self._send(200, self._party_view(*self._party_me(one("code"))))
            if p == "/api/party/poll":
                code, mid = self._party_me(one("code"))
                host_uid, _ = parties.host_of(code, mid)
                r = parties.poll(code, mid, int(one("v", "-1") or -1), lambda: remote.version(host_uid),
                                 int(one("rv", "-1") or -1))
                if not r["ended"]:
                    r["view"] = self._party_view(code, mid)
                return self._send(200, r)
            if p == "/api/party/leave" and post:
                code, mid = self._party_me(b.get("code"))
                r = parties.leave(code, mid)
                head = {"Set-Cookie": self._cookie("", 0, PARTY_COOKIE, "Lax")} if self.guest else None
                return self._send(200, r, headers=head)
            if p == "/api/party/search":
                code, mid = self._party_me(one("code"))
                parties.host_of(code, mid)              # (in this party, and it is still on)
                text = one("q").strip()[:200]
                if len(text) < 2:
                    raise ApiError(400, "Type at least 2 characters")
                if self.guest and not _within(_party_guest_finds, f"{code}|{mid}", *PARTY_GUEST_FINDS):
                    raise ApiError(429, "That's a lot of searching: wait a moment and try again")
                out = {"tracks": [_party_track(t) for t in library().search(text, 25)], "tidal": []}
                # Tidal as well, for a person the owner lets search it, or a guest when the host
                # has let this party's guests (the host's choice, for this party only). Adding one
                # also needs the host able to play Tidal: _party_add.
                if self._party_tidal_ok(code):
                    try:
                        out["tidal"] = [_party_tidal(t) for t in (tidal_find(text).get("tracks") or [])[:25]]
                    except (ApiError, tidal.TidalError) as e:
                        out["tidalError"] = str(e)
                return self._send(200, out)
            if p == "/api/party/add" and post:
                return self._send(200, self._party_add(b))
            if p == "/api/party/remove" and post:
                code, mid = self._party_me(b.get("code"))
                key = str(b.get("key") or "")
                if not parties.added_by(code, mid, key):
                    raise ApiError(403, "You can only take out songs you added yourself")
                host_uid, did = parties.host_of(code, mid)
                # A song still waiting for the player can be taken back too: if the party is holding
                # it (the player had gone), it's simply dropped; if its "add" is queued for the player,
                # this "remove" follows it there, in order, so the two cancel out.
                held = parties.unhold(code, key)
                try:
                    remote.command(host_uid, {"to": did, "cmd": "remove", "arg": {"ratingKey": key}})
                except LookupError:
                    if not held:
                        raise ApiError(409, "The player hosting isn't answering just now, so that song "
                                            "can't be taken out yet. Try again when it's back")
                parties.drop_add(code, key)
                return self._send(200, self._party_view(code, mid))
            if p == "/api/party/face":
                # Someone's picture, for a party's page (a guest's too): by the key the party gave
                # it, for someone with an account in this party - nothing else, and no address.
                code, mid = self._party_me(one("code"))
                uid = parties.face_of(code, mid, str(one("k") or ""))
                got = face_image(uid) if uid else None
                if not got:
                    raise ApiError(404, "No picture")
                return self._send(200, got[0], got[1], headers={"Cache-Control": "private, max-age=21600"})
            if p == "/api/party/cover":
                # A cover for a party page (a guest's too): an album of the library by its key, or
                # a song from Tidal by the address of its cover there. Nothing else.
                code, mid = self._party_me(one("code"))
                parties.host_of(code, mid)
                return self._party_cover(one("a"), one("s", "120"), one("u"))
            # ---- the host's own
            if p == "/api/party/list":
                return self._send(200, {"parties": parties.listing(self.uid),
                                        "players": [{"id": d["id"], "name": d["name"], "kind": d["kind"],
                                                     "playing": bool((d["state"] or {}).get("track"))}
                                                    for d in remote._locked_list(self.uid)]})
            if p == "/api/party/start" and post:
                did = str(b.get("device") or "")
                d = next((x for x in remote._locked_list(self.uid) if x["id"] == did), None)
                if not d:
                    raise ApiError(404, "That player of yours isn't open any more")
                # Made out of something they already have: with `playlist`, that playlist is put on
                # the player first (the same load Play on… sends, built here from its id), so the
                # party opens with it playing instead of needing it started by hand first. The
                # page does the same for its own queue, which only it has, before asking for this.
                title, pid = b.get("title"), str(b.get("playlist") or "")
                if pid:
                    pl = self._remote_playlist(pid)
                    self._remote_play({"to": did, "playlist": pid, "shuffle": bool(b.get("shuffle"))})
                    title = title or pl["title"]
                party = parties.start(self.uid, user_info(self.uid)["name"], did, d["name"],
                                      title, str(b.get("who") or "server"), str(b.get("next") or "host"),
                                      str(b.get("adders") or "all"), self._party_guest_tidal(b.get("guestTidal")))
                print(f"Party: {user_info(self.uid)['name']} started {party['title']} ({party['code']}) on "
                      f"{d['name']}, {'anyone with the link' if party['who'] == 'link' else 'this server only'}",
                      flush=True)
                return self._send(200, self._party_view(party["code"], self.uid))
            if p == "/api/party/end" and post:
                code = str(b.get("code") or "")
                self._party_kept(code)      # (its queue, so the host can bring it back)
                return self._send(200, parties.end(code, self.uid))
            if p == "/api/party/device" and post:
                # The host moved what they are playing to another of their players (Bring Here,
                # Play on...'s move): the party follows. Only to a player of theirs that's there
                # (not a Chromecast: it can't take a party's adds).
                did = str(b.get("device") or "")
                d = remote.device(self.uid, did) if did else None
                if not d or not d["live"] or d.get("kind") == "cast":
                    raise ApiError(404, "That player isn't one of yours that's open just now")
                code = parties.host_device_changed(self.uid, did, d["name"])
                if not code:
                    raise ApiError(404, "You aren't hosting a party")
                print(f"Party: {code} moved to {d['name']}", flush=True)
                return self._send(200, self._party_view(code, self.uid))
            if p == "/api/party/kick" and post:
                # The host takes someone out of the party (party.py kick)
                code = str(b.get("code") or "")
                name = parties.kick(code, self.uid, str(b.get("member") or ""))
                print(f"Party: {code.upper()} - {name} taken out by the host", flush=True)
                return self._send(200, {**self._party_view(code.strip().upper(), self.uid), "out": name})
            if p == "/api/party/settings" and post:
                # The host changes their party while it's on: its name, who can join, who can
                # add, who can play next, whether guests may search Tidal. Only what's sent changes.
                code = str(b.get("code") or "")
                text = lambda k: str(b[k]) if b.get(k) is not None else None   # noqa: E731
                party, out = parties.settings(code, self.uid, title=text("title"), who=text("who"),
                                              nexts=text("next"), adders=text("adders"),
                                              guest_tidal=self._party_guest_tidal(b.get("guestTidal")) if "guestTidal" in b else None)
                return self._send(200, {**self._party_view(party["code"], self.uid), "guestsOut": out})
            if p == "/api/party/save" and post:
                return self._send(200, self._party_save(b))
        except party_mod.PartyError as e:
            if e.status == 404 and self.uid is None and p in ("/api/party/at", "/api/party/join"):
                _within(_party_asks, self._ip(), 1 << 30, 60)
            raise ApiError(e.status, str(e))
        except LookupError as e:
            raise ApiError(404, str(e))
        except ValueError as e:           # (a playlist to start from that isn't one)
            raise ApiError(400, str(e))
        raise ApiError(404, "Not found")

    def _party_kept(self, code):
        """A party ending: its queue goes into the host's recent queues, so they can bring it back
        even if they never saved it as a playlist (queues.py). Never a reason to fail the ending."""
        try:
            host_uid, did = parties.host_of(code)
            if host_uid != self.uid:
                return
            d = remote.device(host_uid, did)
            qq = (d or {}).get("queue") or {}
            if qq.get("tracks"):
                queues.keep(host_uid, {"tracks": qq["tracks"], "index": qq.get("index") or 0, "why": "party",
                                       "from": parties.snapshot(code, host_uid)["title"],
                                       "device": (d or {}).get("name") or ""})
        except (party_mod.PartyError, ValueError, LookupError, OSError) as e:
            print(f"Party: couldn't keep its queue ({e})", flush=True)

    def _party_add(self, b):
        """Songs added to the party, which reach the host's player as the remote's "add" command.
        A song of the library is taken from the library itself, by its key, so what the page sent
        can't be anything else; a Tidal song is taken as the page has it, as Tidal songs always are."""
        code, mid = self._party_me(b.get("code"))
        host_uid, did = parties.host_of(code, mid)
        want = b.get("tracks")
        if not isinstance(want, list) or not want or len(want) > 50:
            raise ApiError(400, "Which songs? (up to 50 at a time)")
        if self.guest:
            # (a guest: a few at a time, and so many in ten minutes - the guest page adds one at a time; L5)
            if len(want) > party_mod.GUEST_ADD_MAX:
                raise ApiError(400, f"A guest adds up to {party_mod.GUEST_ADD_MAX} songs at a time")
            if not _under(_party_guest_adds, f"{code}|{mid}", PARTY_GUEST_ADDS[0] - len(want) + 1, PARTY_GUEST_ADDS[1]):
                raise ApiError(429, "You've added a lot of songs just now: let the party catch up, then add more")
        tracks = []
        for x in want:
            key = str((x or {}).get("ratingKey") or "") if isinstance(x, dict) else ""
            if key.isdigit():
                t = library().get(key)
                if not t or not in_music(key):
                    raise ApiError(404, "That song isn't in the music library any more")
                tracks.append(_party_track(t))
            elif re.fullmatch(r"tidal-\d{1,15}", key):
                if not self._party_tidal_ok(code):
                    raise ApiError(403, "Songs from Tidal aren't yours to add")
                if not may(host_uid, "tidal.play"):
                    raise ApiError(403, "The player hosting this party can't play songs from Tidal")
                tracks.append(_party_tidal({**{k: x.get(k) for k in ("title", "artist", "album", "duration",
                                                                     "albumId", "artistId", "image")},
                                            "id": key[len("tidal-"):]}))
            else:
                raise ApiError(400, "That isn't a song")
        nxt = bool(b.get("next"))
        if not parties.may_add(code, mid):
            raise ApiError(403, "Only the person hosting is adding songs to this party just now")
        if nxt and not parties.may_next(code, mid):
            raise ApiError(403, "Only the person hosting can put a song in next in this party")
        with _party_add_lock:                        # (two people adding the same song at once: one gets it)
            # A song goes in once: not if it's playing, still to come, or on its way to the player
            there = _party_queued(code, host_uid, did)
            fresh, skipped = [], []
            for t in tracks:
                k = t["ratingKey"]
                (skipped if k in there else fresh).append(t)
                there.add(k)
            if not fresh:
                one = skipped[0]["title"] or "That song"
                raise ApiError(409, f"“{one}” is already in the party's queue" if len(skipped) == 1
                               else "Those songs are already in the party's queue")
            try:
                remote.command(host_uid, {"to": did, "cmd": "add", "arg": {"tracks": fresh, "next": nxt}})
            except LookupError:
                # That player isn't there to take them this second (closed, asleep, off the network).
                # The party holds them and gives them to it when it's back; the page shows them
                # waiting in the meantime, so nobody's song quietly goes nowhere.
                parties.hold(code, fresh)
            parties.note_adds(code, mid, fresh)
            if self.guest:
                for _ in fresh:
                    _within(_party_guest_adds, f"{code}|{mid}", 1 << 30, PARTY_GUEST_ADDS[1])
        return {**self._party_view(code, mid), "added": len(fresh),
                "skipped": [t["title"] for t in skipped]}

    def _party_save(self, b):
        """The host keeps the party as a Plex playlist of their own: the songs in its queue, in
        order, each once. The library's songs only (a Tidal song isn't in Plex to put in one)."""
        code = str(b.get("code") or "").strip().upper()
        host_uid, did = parties.host_of(code)
        if host_uid != self.uid:
            raise ApiError(403, "Only the person hosting can save a party as a playlist")
        d = remote.device(host_uid, did)
        keys, seen = [], set()
        for t in ((d or {}).get("queue") or {}).get("tracks") or []:
            k = str((t or {}).get("ratingKey") or "")
            if k.isdigit() and k not in seen and library().get(k):
                seen.add(k)
                keys.append(k)
        if not keys:
            raise ApiError(400, "There are no songs from your library in the party's queue to save")
        title = party_mod.clean_name(b.get("title"), parties.snapshot(code, host_uid)["title"])[:party_mod.TITLE_MAX]
        # (one Plex only half made at the last Save - made, but not all its songs in: this Save finishes that
        # one, never a second playlist, follow-up audit 2026-11-20)
        # (kept with the Plex server it was made on: after a change of server that number is another playlist,
        # third follow-up 2026-11-20)
        # (2026-11-21: the server this request is acting on, not whichever is current by now - and a request
        # that began on a server since replaced does nothing)
        mine = getattr(self.px, "machine_id", None)

        def still():
            if mine != getattr(plex, "machine_id", None):
                raise ApiError(409, "The Plex server changed: try again")
        still()
        pkey = (self.uid, code, mine)
        part = _party_part.get(pkey)
        if part:
            try:
                live = self.px.playlist_items(part)
            except PlexError as e:
                if e.status != 404:         # (Plex not answering isn't the playlist gone: it'd be made twice)
                    raise ApiError(502, "Plex isn't answering just now. Save again to finish the playlist")
                live = None                 # (deleted since: made afresh)
            except (KeyError, IndexError):
                live = None
            if live is not None:
                free = {}
                for t in live:
                    free.setdefault(t["ratingKey"], []).append(t["itemId"])
                r = apply_changes({"playlistId": part, "title": title, "expected": [t["itemId"] for t in live],
                                   "desired": [{"itemId": free[k].pop(0) if free.get(k) else None, "ratingKey": k} for k in keys]},
                                  self.px, snapshot_dir(self.uid))
                if not r.get("verified"):
                    raise ApiError(502, "Plex didn't take all of the party's songs. Save again to finish the playlist")
                _party_part.pop(pkey, None)
                return {"id": str(part), "title": title, "count": len(keys)}
            _party_part.pop(pkey, None)
        try:
            pid = self.px.create_playlist(title, keys)
        except PlexError as e:
            if not getattr(e, "playlistId", None):
                raise
            still()                     # (made on a server that's gone meanwhile: not remembered for this one)
            _party_part[pkey] = str(e.playlistId)
            if len(_party_part) > 500:
                _party_part.pop(next(iter(_party_part)))
            raise ApiError(502, "Plex made the playlist but not all its songs went in. Save again to finish it")
        return {"id": str(pid), "title": title, "count": len(keys)}

    def _party_cover(self, key, size, url=""):
        if size not in ("60", "120", "240", "480"):
            raise ApiError(400, "Bad image request")
        if url:
            # A song from Tidal in the party's queue (or playing): its cover lives on Tidal, and a
            # party page - a guest's especially - can't reach /api/tidal/img, which is the owner's.
            svc = image_service(url)
            if not svc:
                raise ApiError(400, "Not a music service's image")
            data, ctype = service_image(svc, url)
            return self._send(200, data, ctype, headers={"Cache-Control": "private, max-age=604800"})
        alb = browser().albums.get(str(key or "")) if re.fullmatch(r"\d{1,15}", str(key or "")) else None
        if not alb or not alb.get("thumb"):
            raise ApiError(404, "No artwork")
        data, ctype = plex.thumb(alb["thumb"], int(size))
        return self._send(200, data, ctype, headers={"Cache-Control": "private, max-age=604800"})

    def _remote_playlists(self):
        """This person's playlists: their own and those shared with them."""
        return [{**x, **share_fields(x["id"], self.uid)} for x in self.px.playlists()] + shared_playlists(self.uid)

    def _remote_playlist(self, pid):
        pid = str(pid or "")
        pl = next((x for x in self._remote_playlists() if x["id"] == pid), None) if pid.isdigit() else None
        if not pl:
            raise LookupError("No playlist of yours has that id")
        return pl

    def _remote_play(self, b):
        """Play a playlist (from one of its songs, if `track`), or a song from the library, on one of this person's
        players: {to, playlist?, track?, shuffle?}. The queue is made here, from ids, as the app would make it."""
        b = b if isinstance(b, dict) else {}
        pid, rk, shuffle = str(b.get("playlist") or ""), str(b.get("track") or ""), bool(b.get("shuffle"))
        if pid:
            pl = self._remote_playlist(pid)
            px = self._pl(pid)
            tracks = px.playlist_items(pid)
            if not tracks:
                raise LookupError(f"{pl['title']} has no songs")
            if px is not self.px:   # (a shared one, read as its owner: not their plays and ratings, audit 4 Dec)
                for t in tracks:
                    t.update(plays=None, lastPlayed=None, rating=None)
            i = next((n for n, t in enumerate(tracks) if str(t["ratingKey"]) == rk), None) if rk else 0
            if i is None:
                raise LookupError(f"That song isn't in {pl['title']}")
            if not self.owner:
                for t in tracks:
                    t["file"] = file_name(t.get("file"))
            src = f"Playlist: {pl['title']}"
        elif rk.isdigit():
            t = library().get(rk)
            if not t:
                raise LookupError("That song isn't in the library")
            tracks, i, src = [public_track(t, self.owner)], 0, "Search"
        else:
            raise ValueError("Which playlist or song?")
        if shuffle and len(tracks) > 1:   # (the chosen song first, then the rest shuffled, as the app does)
            # with the playlist's Shuffle Settings (theirs: shuffle_rule.py, as the app's shuffle.js has it)
            sets = (prefs.get(self.uid).get("shuffle") or {}).get(pid) if pid else None
            rng = secrets.SystemRandom()
            order = shuffle_rule.order(tracks, sets, rng.random, i if rk else -1)
            tracks, i = [dict(tracks[n]) for n in order], 0
        a = max(0, i - 50)                 # (the part around it, as remote.js sends a queue)
        remote.command(self.uid, {"to": b.get("to"), "cmd": "load", "arg": {
            "tracks": tracks[a:i + 1000], "index": i - a, "from": src, "shuffled": shuffle, "at": 0, "play": True}})
        t = tracks[i]
        return {"ok": True, "title": t.get("title"), "artist": t.get("artist"),
                "playlist": src[len("Playlist: "):] if pid else None}

    def do_GET(self):
        self._route()

    def do_POST(self):
        self._route()

    def do_DELETE(self):
        # (5 Dec 2026: only a lent song being withdrawn, /api/lent/<id>. Anything else is answered as it
        # always was, when there was no do_DELETE at all)
        if not LENT_PATH.fullmatch(urllib.parse.urlparse(self.path).path):
            return self.send_error(501, "Unsupported method (%r)" % self.command)
        self._route()

    def _route(self):
        try:
            u = urllib.parse.urlparse(self.path)
            q = urllib.parse.parse_qs(u.query)
            p = u.path
            self._guard(p)
            if p in ("/tidal/callback", "/spotify/callback"):   # back from signing in with Tidal or Spotify
                return self._signin_back(p.split("/")[1], q)
            m_link = re.fullmatch(r"/link/(song|album|artist)/(\d{1,15})(/cover)?", p)
            if m_link:                                # a share link: a page that goes on to it (and its preview)
                return self._link_page(m_link[1], m_link[2], cover=bool(m_link[3]))
            m_np = re.fullmatch(r"/nowart/([A-Za-z0-9_-]{4,400}\.\d{10,12}\.[0-9a-f]{32})", p)
            if m_np:                                  # a now-playing cover (Show On Discord): signed, one cover
                return self._now_cover(m_np[1])
            m_party = re.fullmatch(r"/party/([A-Za-z0-9]{%d})" % party_mod.CODE_LEN, p)
            if m_party:                               # a party's link: the party page (party.html)
                # ...unless this browser is signed in to StormAmp already: then the full app, which
                # joins them as themself (static/app.js linkKeep), not the guest's page
                if auth.user(self._token()):
                    return self._send(302, b"", "text/plain", headers={
                        "Location": f"/?party={m_party[1].upper()}", "Cache-Control": "no-store"})
                return self._static("/party.html")
            m_sp = re.fullmatch(r"/stormpics/([0-9a-f]{10}-[0-9a-f]{10}(?:-s)?\.webp)", p)
            if m_sp:                                  # a Thunderstorm Custom picture (stormpics.py): signed in only
                return self._storm_pic_file(m_sp[1])
            if not p.startswith("/api/"):
                return self._static(p)
            if p.startswith("/api/party/"):
                return self._party_routes(p, q)
            if p in OPEN_API:
                return self._session_routes(p)
            if p in MIRROR_API:
                return self._mirror_helper(p, q)
            if p.startswith("/api/remote/"):
                return self._remote_routes(p, q)
            for method, test, name, *owner in API_ROUTES:   # (the first that fits: order matters)
                if method and self.command != method:
                    continue
                mt = (p == test) if isinstance(test, str) else test.fullmatch(p) if isinstance(test, re.Pattern) else test(p, q)
                if mt:
                    if owner:
                        self._owner_only()
                    return getattr(self, name)(p, q, mt)
            raise ApiError(404, "Not found")
        except ApiError as e:
            self._send(e.status, {"error": self._said(e)})
        except (stormpics.PicError, aihelp.AiError) as e:
            self._send(e.status, {"error": str(e)})
        except readalong.ReadAlongError as e:
            self._send(e.status if e.status in (400, 403, 404, 409) else 502, {"error": str(e)})
        except audible.AudibleError as e:
            self._send(e.status if e.status in (400, 403, 404, 409) else 502, {"error": self._said(e), **e.extra})
        except audiobooks.BooksError as e:
            # (401 is the page's "sign in to Plex": Audiobookshelf's sign-in says so instead)
            self._send(400 if e.status == 401 else e.status if e.status in (400, 403, 404, 416, 429) else 502,
                       {"error": self._said(e), **({"books": "signin"} if e.status == 401 else {})})
        except metaedit.EditError as e:
            self._send(e.status if e.status in (400, 403, 404, 409) else 400, {"error": str(e)})
        except infoproviders.LookupError_ as e:
            self._send(e.status if e.status in (400, 403, 404) else 502, {"error": str(e)})
        except tidal.TidalError as e:
            # (401 is the page's "sign in to Plex": Tidal's sign-in is a 400 here)
            self._send(400 if e.status == 401 else e.status if e.status in (400, 404, 409) else 502, {"error": str(e)})
        except PlexError as e:
            if getattr(self, "uid", None) and not self.owner and e.status in (401, 403):
                # Plex refused this person: either it isn't theirs (e.g. someone else's
                # playlist), or their access has just been removed (that signs them out)
                try:
                    plex_for(self.uid, force=True)
                    return self._send(404, {"error": "Not found in your Plex account"})
                except ApiError as e2:
                    return self._send(e2.status, {"error": self._said(e2)})
            if e.status is None and getattr(e, "unsure", None) is False:
                # (Plex was never reached - not started, off, asleep: plex.py's `unsure`. "Not just now", 503, which
                # the page's offline changes wait out however long it lasts; a 502 counts against them, and a
                # morning without Plex threw them away. Second review, 27 Nov)
                if getattr(self, "uid", None) != OWNER:
                    print(f"Plex not reached ({self.path.split('?')[0]}): {e}", flush=True)
                return self._send(503, {"error": f"Plex: {e}" if getattr(self, "uid", None) == OWNER
                                        else "Plex isn't answering just now (the owner can see why in the server's log)"})
            if e.status == 404:
                # (not there in Plex any more, e.g. a playlist deleted since: a 404 to the page too, which then drops
                # an offline change to it at once instead of asking again for an hour. Review 2026-11-27)
                return self._send(404, {"error": f"Plex: {e}" if getattr(self, "uid", None) == OWNER else "That isn't in Plex any more"})
            if getattr(self, "uid", None) == OWNER:
                return self._send(502, {"error": f"Plex: {e}"})
            # (Plex's own words name its requests and addresses: the owner's, and the log's, L6/L7)
            print(f"Plex error for {user_info(self.uid)['name'] if getattr(self, 'uid', None) else 'someone not signed in'}"
                  f" ({self.path.split('?')[0]}): {e}", flush=True)
            self._send(502, {"error": "Plex couldn't do that just now (the owner can see why in the server's log)"})
        except (ConnectionError, TimeoutError):
            self.close_connection = True       # (the device hung up mid-answer: nothing to send, nothing to log)
        except AttributeError as e:
            if plex is not None and (not getattr(self, "uid", None) or getattr(self, "px", None) is not None):
                traceback.print_exc()
                return self._send(500, {"error": "Something went wrong on the server (it's in its log)"})
            self._send(503, {"error": self._said(plex_unavailable()) if plex is None else "Can't reach the Plex server"})   # (a part that needed Plex after all)
        except Exception as e:
            traceback.print_exc()
            # (what went wrong inside is the owner's to see; anyone else is told only that it did: it's in the log)
            mine = getattr(self, "uid", None) == OWNER
            self._send(500, {"error": f"{type(e).__name__}: {e}" if mine else "Something went wrong on the server (it's in its log)"})

    # ---- the API's routes (API_ROUTES, below the class): each one's own
    def _api_services(self, p, q, m):
        if self.command == "POST":
            return self._send(200, services_change(self._body()))
        return self._send(200, services_status())

    def _api_stormlight(self, p, q, m):
        # (the owner's: Services › StormLight, its sign-ins and its switch)
        if self.command == "POST":
            return self._send(200, stormlight_change(self._body()))
        return self._send(200, stormlight_status())

    def _api_status(self, p, q, m):
        lib = _lib["lib"]
        return self._send(200, {"machineId": current_server_id(), "plexOff": plex_off(), "loading": _lib["loading"],
                                # (Plex's own words - addresses and all - are the owner's: audit 4 Dec)
                                "error": _lib["error"] if self.owner or not _lib["error"] else "The library couldn't be read from Plex",
                                "tracks": len(lib.tracks) if lib else 0,
                                "loadedAt": _lib["loadedAt"], "user": user_info(self.uid), "started": STARTED,
                                "publicUrl": f"https://{public()['host']}" if public() else None,   # (for share links)
                                "backupRoot": backup_folders() if self.owner else None,
                                "snapshotDir": snapshots_root() if self.owner else None,
                                "videosChanged": mv_changed()})

    def _api_server_update(self, p, q, m):
        # (the owner's: Settings > Server Updates; updates.py) GET: where it's at. POST {action: check | download |
        # install | skip | rollback | prefs, mode, channel, version}
        if upd is None:
            raise ApiError(503, "Updates aren't running")
        if self.command != "POST":
            return self._send(200, upd.status())
        b = self._body()
        act, who = b.get("action"), user_info(self.uid).get("name") or "the owner"
        try:
            if act == "check":
                upd.check_soon()
            elif act == "download":
                upd.download_soon()
            elif act in ("install", "rollback") and data_mover.job:
                raise ApiError(409, "StormAmp is copying its data folder: wait until that's done (Settings › Move StormAmp)")
            elif act == "install":
                upd.install(who)
            elif act == "skip":
                upd.skip(str(b.get("version") or ""))
            elif act == "rollback":
                upd.roll_back(who)
            elif act == "prefs":
                upd.set_prefs(mode=b.get("mode"), channel=b.get("channel"))
            elif act == "developer":                    # (Developer Mode: updates.py DEV_MODE)
                upd.set_developer(b.get("on"))
            else:
                raise ApiError(400, "No such action")
        except updatesmod.UpdateError as e:
            raise ApiError(409, str(e))
        return self._send(200, upd.status())

    def _api_move(self, p, q, m):
        # (the owner's: Settings › Move StormAmp)
        if self.command != "POST":
            return self._send(200, arrival_check() if p.endswith("/check") else transfer.sizes(DATA) if p.endswith("/sizes") else move_status())
        b, who = self._body(), user_info(self.uid).get("name") or "the owner"
        act = b.get("action")
        try:
            if act == "look":
                return self._send(200, data_mover.look(b.get("to")))
            if act == "start":
                data_mover.start(b.get("to"), lambda: restart_server("Move StormAmp"))
                print(f"Move StormAmp: {who} is moving the data folder to {data_mover.job and data_mover.job['to']}", flush=True)
            elif act == "stop":
                data_mover.stop()
            elif act == "removeOld":
                got = data_mover.remove_old()
                print(f"Move StormAmp: {who} removed the old data folder {got['folder']}", flush=True)
                return self._send(200, {**move_status(), "removed": got})
            elif act == "removeProgram":
                got = moving.remove_old_program(HERE, DATA)
                print(f"Move StormAmp: {who} removed the old program folder {got['folder']}", flush=True)
                return self._send(200, {**move_status(), "removed": got})
            elif act == "transfer":
                if data_mover.job or _update_going():
                    raise moving.MoveError("StormAmp is busy with a move or an update: try again when that's done")
                folder = transfer.ready_to_make(DATA, HERE, b.get("folder"), b.get("copies") is True)
                transfer.ask_to_sleep(DATA, folder, b.get("passphrase"), b.get("copies") is True, who)
                print(f"Move StormAmp: {who} is making a transfer file in {folder}", flush=True)
                return self._send(202, restart_server(who))
            elif act == "seen":                 # (what it said about the last move, read)
                for x in (transfer.ARRIVED, transfer.FAILED):
                    transfer._forget(os.path.join(DATA, x))
            else:
                raise ApiError(400, "No such action")
        except moving.MoveError as e:
            raise ApiError(409, str(e))
        return self._send(200, move_status())

    def _setup_restore(self, p):
        """A StormAmp nobody has set up: bring another computer's here (transfer.py). Its file is put in the data folder,
        or sent from a browser on this computer itself; its passphrase opens it. Never from outside the home network."""
        if self._via_proxy():
            raise ApiError(403, "Do this from your home network.")
        if not fresh_server():
            raise ApiError(409, "This StormAmp has been set up already.")
        if p.endswith("/upload"):
            if self.command != "POST" or not self._here():
                raise ApiError(403, "A file can only be sent from the StormAmp computer itself. From here, copy it into StormAmp's data folder.")
            return self._send(200, self._restore_upload())
        if self.command == "POST":
            if not _within(_restore_tries, self._ip(), 10, 300):
                raise ApiError(429, "Too many tries: wait a few minutes")
            b = self._body()
            try:
                arriving.start(b.get("file"), b.get("passphrase"))
            except moving.MoveError as e:
                raise ApiError(409, str(e))
        st = arriving.status()
        return self._send(200, {**st, "folder": st["folder"] if self._here() else None, "here": self._here(), "started": STARTED})

    def _restore_upload(self):
        raw = (self.headers.get("Content-Length") or "").strip()
        if self.headers.get("Transfer-Encoding") or not (raw.isascii() and raw.isdigit()) or len(raw) > 13:
            self.close_connection = True
            raise ApiError(411, "Content-Length is needed")
        n, folder = int(raw), os.path.join(DATA, "transfer")
        os.makedirs(folder, exist_ok=True)
        if shutil.disk_usage(folder).free < n * 2.2 + 100_000_000:
            self.close_connection = True
            raise ApiError(409, "There isn't enough room in the data folder for that file and what's in it")
        path = transfer.new_name(folder)
        self._body_read = b""
        try:
            self.connection.settimeout(self.BODY_WAIT)
            with open(path + ".part", "xb") as f:
                while n:
                    c = self.rfile.read(min(n, 1 << 20))
                    if not c:
                        raise ApiError(400, "The file didn't all arrive: try again")
                    f.write(c)
                    n -= len(c)
            os.replace(path + ".part", path)
        except BaseException:
            self.close_connection = True
            try:
                os.remove(path + ".part")
            except OSError:
                pass
            raise
        finally:
            self.connection.settimeout(None)
        return {"file": os.path.relpath(path, DATA)}

    def _api_server_restart(self, p, q, m):
        if self.command == "POST":
            return self._send(202, restart_server(user_info(self.uid).get("name") or "the owner"))
        return self._send(200, restart_info())

    def _api_library_duplicates(self, p, q, m):
        # (the owner's: songs in the library more than once; dupes.py. Worked out from the
        # library as read, once each time it's read)
        lib = _lib["lib"]
        if lib is None:
            raise ApiError(503, "The library is still being read from Plex: try again in a moment")
        with _dupes_lock:
            if _dupes["for"] is not lib:
                _dupes.update({"for": lib, "data": dupes.find(lib.tracks)})
            return self._send(200, {**_dupes["data"], "loadedAt": _lib["loadedAt"], "tracks": len(lib.tracks),
                                    "reveal": os.name == "nt" and self._here(), "copyPath": os.name != "nt"})

    def _api_library_reveal(self, p, q, m):
        # (the owner, browsing on this PC: a library track's file, shown in File Explorer.
        # Only a file Plex has in the library, never any path asked for)
        if os.name != "nt" or not self._here():
            raise ApiError(403, "Files can only be shown in Explorer when browsing on the StormAmp PC itself")
        f = str(self._body().get("file") or "")
        lib = _lib["lib"]
        if lib is None:
            raise ApiError(503, "The library is still being read from Plex: try again in a moment")
        if not f or not any(t.get("file") == f for t in lib.tracks):
            raise ApiError(404, "That isn't a file in the music library")
        if not os.path.isfile(f):
            raise ApiError(404, "That file isn't on this PC (or its drive isn't connected): " + f)
        if under_service():
            raise ApiError(409, "StormAmp is running as a Windows service, so it can't open a window on this PC. The file is: " + f)
        subprocess.Popen(f'explorer.exe /select,"{f}"')
        return self._send(200, {"shown": f})

    def _api_library_delete(self, p, q, m):
        """Songs deleted from the library (deleted.py; the owner's only: API_ROUTES, and asked again here, as this is
        the one thing here that moves music files). look: what would go; then the delete itself, for exactly that;
        deleted: the Deleted Songs page - the list, Put Back, Delete Now, Allow Downloads and how long they're kept."""
        self._owner_only()
        if not dsongs or _lib["lib"] is None:
            raise ApiError(503, "The library is still being read from Plex: try again in a moment")
        try:
            if p == "/api/library/deleted" and self.command == "GET":
                return self._send(200, dsongs.view())
            b = self._body()
            if not isinstance(b, dict):
                raise ApiError(400, "Expected an object")
            if p == "/api/library/delete/look":
                return self._send(200, dsongs.look(b.get("ids")))
            if p == "/api/library/delete":
                return self._send(202, dsongs.start(b.get("ids"), b.get("sig"), b.get("swap")))
            a, r = b.get("action"), {}
            if a == "back":
                r = dsongs.put_back(b.get("ids"))
            elif a == "purge":
                r = dsongs.purge(b.get("ids") if isinstance(b.get("ids"), list) else [])
            elif a == "allow":
                r = {"allowed": dsongs.allow_again(b.get("ids"))}
            elif a == "keep":
                dsongs.set_keep(b.get("days"))
            else:
                raise ApiError(400, "Do what?")
            return self._send(200, {**dsongs.view(), "did": r})
        except deletedmod.DeleteError as e:
            raise ApiError(e.status, str(e)) from None

    def _api_library_refresh(self, p, q, m):
        # (anyone may: it re-reads the owner's library from Plex, one at a time, so a
        # second ask while it's reading does nothing)
        if not self.owner:
            print(f"Library: {user_info(self.uid)['name']} asked for it to be read again from Plex", flush=True)
        threading.Thread(target=_load_library, kwargs={"force": True}, daemon=True).start()
        return self._send(202, {"started": True})

    def _api_playlists(self, p, q, m):
        # (their own, and those shared with them: shares.py)
        mine = [{**pl, **share_fields(pl["id"], self.uid)} for pl in self.px.playlists()]
        playlists = mine + shared_playlists(self.uid)
        machine = getattr(self.px, "machine_id", None)
        return self._send(200, [{**pl, "machineId": machine} for pl in playlists])

    def _pl(self, pid, write=False):
        """The Plex to read (write: change) this playlist as: their own, as them; one shared with
        them, as its owner, and only as far as it's shared (shares.py)."""
        mode = shares.mode(pid, self.uid)
        if not mode:
            return self.px
        if write and mode == "read":
            raise ApiError(403, "It's shared with you to listen to, not to change")
        owner = shares.owner(pid)
        try:
            return plex_for(owner)
        except ApiError:
            raise ApiError(404, f"{user_info(owner)['name']} no longer has access to this server, so their playlist can't be opened")

    def _not_shared_in(self, pid, what):
        # (one shared with them with full rights: as its owner)
        if shares.mode(pid, self.uid) not in (None, "full"):
            raise ApiError(403, f"It's {user_info(shares.owner(pid))['name']}'s playlist: only they can {what}")

    def _own_playlist(self, pid):
        pid = str(pid or "")
        if not pid.isdigit():
            raise ApiError(400, "Which playlist?")
        pl = next((x for x in self.px.playlists() if x["id"] == pid), None)
        if not pl:
            raise ApiError(404, "You can only share your own playlists")
        return pl

    def _api_radio(self, p, q, m):
        # more like these: the queue running out (the player, or the app's), or Start Radio (foryou.py)
        b = self._body()
        digits = lambda xs, most: [str(x) for x in (xs if isinstance(xs, list) else []) if str(x).isdigit()][-most:]  # noqa: E731
        try:
            n = max(1, min(int(b.get("n") or 20), 50))
        except (TypeError, ValueError):
            n = 20
        artist = str(b.get("artist") or "")
        lib = library()
        fy_touch()
        keys = fy.radio(seeds=digits(b.get("seeds"), 5), artists=[artist] if artist.isdigit() else [],
                        exclude=digits(b.get("exclude"), 3000), accounts=fy_accounts(self.uid), n=n)
        return self._send(200, {"tracks": [public_track(lib.get(k), self.owner) for k in keys if lib.get(k)]})

    def _api_recent(self, p, q, m):
        # Library › Recently Downloaded (the owner's only; recent.py). An API key reaches this as
        # the person who made it, so only the owner's own Read key sees it.
        library()
        return self._send(200, recent_downloads(q.get("days", [""])[0]))

    # ---- What's This Song? (recognise.py): a few seconds through the microphone, named by Shazam
    def _recog_mine(self):
        # (each person's own, signed in: never an API key's, 9 Dec 2026)
        if getattr(self, "api_scope", None) or not self.uid:
            raise ApiError(403, "Not available here")

    def _recog_entry(self, e, lib):
        """A Recognised entry (or a fresh match) for the page, with the library's copy if it has one."""
        t = recog_in_library(lib, e)
        # (the library's cover: Shazam's own comes from Apple's site, which the page's rules don't load)
        cover = (link_info("song", t["ratingKey"]) or {}).get("thumb") if t and _lib.get("loadedAt") else None
        return {**e, "track": public_track(t, self.owner) if t else None, "cover": cover}

    def _api_recognise_get(self, p, q, m):
        self._recog_mine()
        ok, why = recog.available()
        lib = _lib["lib"]
        return self._send(200, {"ready": ok, "why": why, "on": recog_history.is_on(self.uid),
                                "history": [self._recog_entry(e, lib) for e in recog_history.list(self.uid)[:60]]})

    def _api_recognise_on(self, p, q, m):
        self._recog_mine()
        recog_history.set_on(self.uid, bool(self._body().get("on")))
        return self._send(200, {"on": recog_history.is_on(self.uid)})

    def _api_recognise_forget(self, p, q, m):
        self._recog_mine()
        b = self._body()
        ids = b.get("ids")
        if not b.get("all") and not (isinstance(ids, list) and all(isinstance(i, str) for i in ids)):
            raise ApiError(400, "Expected ids: a list, or all: true")
        return self._send(200, {"gone": recog_history.forget(self.uid, None if b.get("all") else ids)})

    def _api_recognise(self, p, q, m):
        """The page's recording ({"audio": base64}), named. It's held in memory only, never saved or logged."""
        self._recog_mine()
        if not recog_history.is_on(self.uid):
            raise ApiError(403, "Turn on Identify Song first")
        # (each person RECOG_MOST a minute and an hour at most: every one is one to three asks of Shazam from the
        # owner's address, and Shazam turning it away stops Identify Song for everyone - audit 2026-12-11)
        if not _within(_recog_asks, self.uid, *RECOG_MOST[0]) or not _within(_recog_asks_h, self.uid, *RECOG_MOST[1]):
            raise ApiError(429, "That's a lot of songs to name in a short time. Wait a minute, then try again")
        try:
            found, silent = self._recog_name(recog.name_it)
        except recog.RecogniseError as e:
            raise ApiError(e.status, str(e)) from None
        if not found:
            return self._send(200, {"match": None, "silent": silent})
        e = recog_history.add(self.uid, found)
        return self._send(200, {"match": self._recog_entry(e, _lib["lib"]), "silent": False})

    def _recog_name(self, name):
        """The request's {"audio": base64}, named: the answer of recog.name_it (Identify Song's) or recog.name_cd (Rip
        CD's Find's). RecogniseError for what's to be said."""
        ok, why = recog.available()
        if not ok:
            raise ApiError(503, why)
        left = recog.PACE.left()        # (too soon for Shazam: said before the recording's made ready for it)
        if left > 0:
            self._body()
            raise recog.too_soon(left)
        try:
            data = base64.b64decode(str(self._body().get("audio") or ""), validate=True)
        except ValueError:
            raise ApiError(400, "That recording couldn't be read") from None
        if not _recog_at_once.acquire(timeout=20):
            raise ApiError(503, "Busy naming other songs: try again in a moment")
        try:
            return name(data, mvmove.tool("ffmpeg"))
        finally:
            _recog_at_once.release()
            data = None

    def _api_foryou(self, p, q, m):
        # Library › Made for You: this person's mixes (today's), and the years they can look back on
        library()
        if not fy_ready():
            raise ApiError(503, "Reading the play history: a moment")
        acc = fy_accounts(self.uid)
        d = fy.mixes(self.uid, acc)
        arts = browser().artist_by_key
        return self._send(200, {"basis": d["basis"], "years": fy.years(acc),
                                "mixes": [{"id": x["id"], "title": x["title"], "subtitle": x["subtitle"], "count": len(x["tracks"]),
                                           "thumb": (arts.get(x["artist"]) or {}).get("thumb")} for x in d["mixes"]]})

    def _api_foryou_mix(self, p, q, m):
        lib = library()
        if not fy_ready():
            raise ApiError(503, "Reading the play history: a moment")
        mix = next((x for x in fy.mixes(self.uid, fy_accounts(self.uid))["mixes"] if x["id"] == q.get("id", [""])[0]), None)
        if not mix:
            raise ApiError(404, "That mix isn't there today")
        thumb = (browser().artist_by_key.get(mix["artist"]) or {}).get("thumb")
        return self._send(200, {"mix": {"id": mix["id"], "title": mix["title"], "subtitle": mix["subtitle"], "thumb": thumb},
                                "tracks": [public_track(lib.get(k), self.owner) for k in mix["tracks"] if lib.get(k)]})

    def _api_foryou_year(self, p, q, m):
        return self._send(200, self._fy_year(q.get("y", [""])[0]))

    def _fy_year(self, y):
        return fy_year_for(self.uid, y)

    def _api_foryou_yeartold(self, p, q, m):
        # December's "Your Year Is Ready", asked for once a page: {"show": true, ...} only the first time this year,
        # for this person (fy_year_notice)
        return self._send(200, fy_year_notice(self.uid))

    def _api_foryou_video(self, p, q, m):
        # the year as a video (yearvideo.py): POST {y} makes one if they haven't one (POST {y, again: true}: a new one,
        # Make a New One), GET ?y= says how it's going. One made is kept, and shown, until they ask for a new one;
        # "stale": their numbers have changed since (or how they're drawn: YV_VERSION).
        # (self.command, not m: a route for any method is handed whether it matched, not the method)
        post = self.command == "POST"
        b = self._body() if post else {}
        d = self._fy_year(b.get("y") if post else q.get("y", [""])[0])
        d.pop("years", None)
        if not d.get("plays"):
            raise ApiError(404, f"No plays in {d['year']}")
        y, sig = d["year"], _yv_sig(d)
        job, kept = _yv["jobs"].get((self.uid, y)), _yv_kept(self.uid, y)
        going = bool(job) and job["state"] in ("waiting", "making")
        if post and not going and (b.get("again") is True or not kept):
            job, going = yv_start(self.uid, d), True
        failed = job["error"] if job and job["state"] == "failed" and job.get("endedAt", 0) > (kept[1] if kept else 0) else ""
        if going:
            out = {"state": job["state"], "step": job["step"], "error": ""}
        elif kept:
            out = {"state": "ready", "step": "", "error": failed, "url": f"/api/foryou/video/file?y={y}&v={kept[0][:8]}",
                   "madeAt": int(kept[1]), "stale": kept[0] != sig}
        else:
            out = {"state": "failed" if failed else "none", "step": "", "error": failed}
        return self._send(200, out)

    def _api_genres(self, p, q, m):
        # Settings › Genres (the owner's): every genre Plex has on the library's albums, how many albums each
        kept = genres_read(fresh=q.get("fresh") == ["1"])
        c = collections.Counter(g for gs in kept["albums"].values() for g in set(gs))
        return self._send(200, {"at": int(kept["at"]), "genres": [{"title": g, "albums": n} for g, n in sorted(c.items(), key=lambda x: (-x[1], x[0].lower()))],
                                "lastRemoval": genre_last_removal()})     # (what Put Back would put back, or None)

    def _api_genres_albums(self, p, q, m):
        g = q.get("g", [""])[0]
        kept, lib = genres_read(), browser().albums
        out = []
        for k, gs in kept["albums"].items():
            if g in gs:
                a = lib.get(k) or {}
                out.append({"key": k, "title": a.get("title") or "", "artist": a.get("artist") or "", "artistKey": a.get("artistKey") or "",
                            "thumb": a.get("thumb"), "year": a.get("year"), "genres": gs})
        out.sort(key=lambda a: (a["artist"].lower(), a["year"] or 0, a["title"].lower()))
        return self._send(200, {"genre": g, "albums": out})

    def _api_genres_remove(self, p, q, m):
        b = self._body()
        g, keys = b.get("genre"), b.get("albums")
        if not isinstance(g, str) or not g or not isinstance(keys, list) or not keys or len(keys) > 2000:
            raise ApiError(400, "Which genre, off which albums?")
        try:
            return self._send(200, genre_remove(g, keys, artists_too=b.get("artists") is True))
        except PlexError as e:
            raise ApiError(502, f"Plex: {e}") from None

    def _api_genres_putback(self, p, q, m):
        # (the last Remove put back, as it was before it: genre_put_back, audit 2026-12-11. {at, genre}: the one the page
        # showed, so a stale page can't put back a different one)
        b = self._body()
        at, g, rid = b.get("at"), b.get("genre"), b.get("id", "")
        if not isinstance(at, int) or isinstance(at, bool) or not isinstance(g, str) or not g or not isinstance(rid, str):
            raise ApiError(400, "Which removal? (id, at, genre)")
        try:
            return self._send(200, genre_put_back(at, g, rid))
        except PlexError as e:
            raise ApiError(502, f"Plex: {e}") from None

    def _api_foryou_auto(self, p, q, m):
        # Settings › People › Year Videos For Everyone (the owner's): the 1 December run, on or off, how it went,
        # and Make Everyone's Now (this year's, told as each is ready). Says who only by how many.
        if self.command == "POST":
            b = self._body()
            if isinstance(b.get("on"), bool):
                auth.save_setting("yearVideosAuto", b["on"])
            if b.get("now") is True:
                if not fy_ready():
                    raise ApiError(503, "Reading the play history: a moment")
                if not yv_auto_start(datetime.now().year, 0, fresh=True):
                    raise ApiError(409, "They're being made already")
        st = _yva_state()
        return self._send(200, {"on": yv_auto_on(), "running": _yva["running"], "year": st.get("year"),
                                "people": len(st.get("todo") or []), "made": len(st.get("made") or {}),
                                "failed": len(st.get("failed") or {}), "startedAt": int(st.get("startedAt") or 0),
                                "endedAt": int(st.get("endedAt") or 0), "tellAt": int(st.get("tellAt") or 0),
                                "min": YV_AUTO_MIN, "tellHour": YV_AUTO_TELL})

    def _api_foryou_video_file(self, p, q, m):
        try:
            y = int(q.get("y", [""])[0])
        except ValueError:
            raise ApiError(400, "Which year?") from None
        r = _yv_read(self.uid, y)
        path = r[1] if r else None
        if not path or not os.path.isfile(path):
            raise ApiError(404, "That video isn't made yet")
        return self._send_file(path, "video/mp4")

    def _api_link_place(self, p, q, m):
        # (a StormAmp link opened: which library page)
        kind, key = q.get("kind", [""])[0], q.get("key", [""])[0]
        if kind not in ("song", "album", "artist") or not key.isdigit():
            raise ApiError(400, "Which song, album or artist?")
        place = link_place(kind, key)
        if not place:
            raise ApiError(404, f"That {kind} isn't in the library any more")
        return self._send(200, place)

    def _api_tidal_link(self, p, q, m):
        # (the same song, album or artist on Tidal, to share: the owner's Tidal searched)
        if not may(self.uid, "tidal.search"):
            raise ApiError(403, "The owner hasn't let you search Tidal")
        kind, key = q.get("kind", [""])[0], q.get("key", [""])[0]
        if kind not in ("song", "album", "artist") or not key.isdigit():
            raise ApiError(400, "Which song, album or artist?")
        url = tidal_link("track" if kind == "song" else kind, key)
        if not url:
            raise ApiError(404, f"Couldn't find this {kind} on Tidal")
        return self._send(200, {"url": url})

    def _api_shares_get(self, p, q, m):
        # (one of their playlists: who it's shared with, and who it could be)
        pl = self._own_playlist(q.get("playlistId", [""])[0])
        return self._send(200, {"people": share_people(self.uid), "with": shares.shared_with(pl["id"]), "smart": pl["smart"]})

    def _api_shares_set(self, p, q, m):
        b = self._body()
        pl = self._own_playlist(b.get("playlistId"))
        want = b.get("with")
        if not isinstance(want, dict):
            raise ApiError(400, "Expected with: {person: read or edit}")
        known = {x["id"] for x in share_people(self.uid)}
        people = {}
        for u, mode in want.items():
            if u not in known or mode not in sharesmod.MODES:
                raise ApiError(400, "Not someone it can be shared with")
            people[u] = "read" if pl["smart"] and mode == "edit" else mode    # (a smart playlist's songs come from its rules)
        shares.set(pl["id"], self.uid, people)
        who = ", ".join(f"{user_info(u)['name']} ({mode})" for u, mode in people.items()) or "nobody"
        print(f"Shared playlists: {user_info(self.uid)['name']} shares {pl['title']!r} with {who}", flush=True)
        return self._send(200, {"people": share_people(self.uid), "with": shares.shared_with(pl["id"]), "smart": pl["smart"]})

    def _api_shares_leave(self, p, q, m):
        pid = str(self._body().get("playlistId") or "")
        if not shares.mode(pid, self.uid):
            raise ApiError(404, "It isn't shared with you")
        shares.leave(pid, self.uid)
        print(f"Shared playlists: {user_info(self.uid)['name']} took playlist {pid} off their list", flush=True)
        return self._send(200, {"ok": True})

    def _api_nowart(self, p, q, m):
        """Where this song's cover can be fetched from without signing in, for Show On Discord (the
        Windows app puts its server's public address in front of the path). {"path": None} when the
        song has no cover. A month's worth of key, for that one cover."""
        # (while the library is still being read there is nothing to look in: no cover, not an error -
        # the page asks again for the next song, as _link_page does for a share link's preview)
        info = link_info("song", m[1]) if _lib.get("loadedAt") else None
        thumb = (info or {}).get("thumb")
        if not thumb or not re.fullmatch(r"/library/metadata/\d+/thumb/\d+", thumb):
            return self._send(200, {"path": None})
        return self._send(200, {"path": "/nowart/" + auth.cover_key(thumb)})

    # Settings > Profile PIN (Owner PIN, audit 2026-11-20; anyone's own since 27 Nov, M12): this person's own, signed
    # in (not by an API key). Setting a new one or turning it off needs the current one when there is one.
    # /api/owner-pin stays, the owner's only, for a page from before.
    def _api_owner_pin(self, p, q, m):
        if self.uid != OWNER or not LAN:
            raise ApiError(403, "Only the owner can do this")
        return self._api_my_pin(p, q, m)

    def _api_my_pin(self, p, q, m):
        if not LAN:
            raise ApiError(403, "Nobody signs in on this server")
        uid = self.uid
        if self.command == "GET":
            return self._send(200, {"set": owner_pin_set(uid)})
        b = self._body()
        if owner_pin_set(uid):
            ok = owner_pin_try(str(b.get("current") or ""), self._ip(), uid)
            if ok is None:
                raise ApiError(429, "Too many wrong PINs. Try again later")
            if not ok:
                raise ApiError(403, "The current PIN isn't right")
        new = b.get("pin")
        if new in (None, ""):
            _save_pin(uid, None)
            return self._send(200, {"set": False})
        new = str(new)
        if not re.fullmatch(r"\d{4,12}", new):
            raise ApiError(400, "A PIN is 4 to 12 digits")
        salt = secrets.token_hex(16)
        _save_pin(uid, {"salt": salt, "hash": _pin_hash(new, salt)})
        return self._send(200, {"set": True})

    def _api_sessions(self, p, q, m):
        # Settings > Signed-In Devices: where this person's signed in (their own only)
        return self._send(200, {"sessions": auth.sessions_of(self.uid, self._token()) if LAN else []})

    # Settings > API Keys (2026-11-12): this person's own keys (auth.py). Made and revoked only when signed in (an
    # API key can't reach these); the key itself is shown once, when it's made.
    def _api_apikeys(self, p, q, m):
        return self._send(200, {"keys": auth.api_keys_of(self.uid)})

    def _api_apikeys_new(self, p, q, m):
        if not may(self.uid, "apikeys"):
            raise ApiError(403, "The owner hasn't let you make API keys")
        b = self._body()
        if b.get("scope") == "tvapps" and not may(self.uid, "tvapp"):
            raise ApiError(403, "The owner hasn't let you put StormAmp on your Samsung TVs")
        try:
            key = auth.new_api_key(self.uid, b.get("name"), b.get("scope"))
        except ValueError as e:
            raise ApiError(400, str(e))
        return self._send(200, {"key": key, "keys": auth.api_keys_of(self.uid)}, headers={"Cache-Control": "no-store"})

    def _api_apikeys_revoke(self, p, q, m):
        if not auth.revoke_api_key(self.uid, str(self._body().get("id") or "")):
            raise ApiError(404, "That key has already gone")
        return self._send(200, {"keys": auth.api_keys_of(self.uid)})

    def _api_apikeys_ha_zip(self, p, q, m):
        # Settings > API Keys > Download for Home Assistant (2026-11-12): the integration (homeassistant/), zipped as
        # it's unpacked into Home Assistant's config folder: custom_components/stormamp/..., and its README. For
        # anyone allowed to make a key; never by a key itself (API_KEY_PATHS)
        if not may(self.uid, "apikeys"):
            raise ApiError(403, "The owner hasn't let you make API keys")
        return self._send(200, ha_integration_zip(), "application/zip",
                          headers={"Content-Disposition": 'attachment; filename="stormamp-home-assistant.zip"'})

    # ---- setting up a TV from a phone (see TV_CODE_CHARS above). The TV's own asks: GETs, open to any page (the
    # Samsung launcher isn't one of this server's), from the home network only, and after the first only from the
    # TV's own address.
    def _tv_own(self):
        """This server's own address for this ask, as address:port: where the connection really arrived. (Not the
        Host header: whatever passes a TV's question on writes that as it likes. The TV signs the address it is
        talking to, so only what is asked of this server directly ever fits.)
        Where that isn't the address the TV used (the server in a Docker bridge network, behind a forwarded port or
        any other address translation), no TV's name ever fits a code typed here and set-up from a phone can't work:
        the phone is told to type the address on the TV instead (claim), and the TV says the same after a while."""
        try:
            a = self.connection.getsockname()
            return f"{a[0]}:{int(a[1])}"
        except (OSError, ValueError, IndexError, TypeError):
            return ""

    def _tv_meant(self, own):
        """Was this ask meant for this server's own address? The TV app says which address it is asking in its
        Accept header (tv-to=10.0.0.4_8765: a header the TV's page may set without asking leave, and one that goes
        with the ask wherever it's sent on to). Something the TV took for a StormAmp can answer "ask over there
        instead" (a redirect) with an address and a name of its choosing, and the TV's browser goes, from the TV's
        own address: but still saying where it first meant to ask, which isn't here. Such an ask changes nothing."""
        m = re.search(r"(?:^|[;,\s])tv-to=([0-9A-Za-z.]+_\d+)(?=$|[;,\s])", self.headers.get("Accept") or "")
        return bool(m) and m[1] == own.replace(":", "_")

    def _tv_setup_open(self, p):
        # (The TV's asks come from the TV app's own page, not one of this server's, so its browser only lets it read
        # an answer that says any page may: the refusals too, or "Not found" from here would look like no answer
        # at all and the TV could never say "an older version" or wait out "too many". Not the sign-in swap
        # (finish): that's asked by this server's own TV page.)
        try:
            return self._tv_setup_asks(p)
        except ApiError as e:
            if self.command != "GET" or p == "/api/tvsetup/finish":
                raise
            return self._send(e.status, {"error": str(e)}, headers={"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"})

    def _tv_setup_asks(self, p):
        qs =urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        arg = lambda k: qs.get(k, [""])[0]
        cors = {"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"}
        ip, now = self.client_address[0], time.time()
        if p == "/api/tvsetup/finish":
            # (the TV's page here, tv.html#tvsetup=..., swapping its one-time ticket for a sign-in. From the TV's
            # own address only, and asked from anywhere else the ticket isn't used up: the TV can still use it)
            if self.command != "POST":
                raise ApiError(404, "Not found")
            t = str(self._body().get("ticket") or "")
            with _tv_lock:
                _tv_tidy(now)
                got = _tv_tickets.get(t) if re.fullmatch(r"[A-Za-z0-9_-]{20,64}", t) else None
                if got and (self._via_proxy() or got["ip"] != ip):
                    got = None
                if got:
                    del _tv_tickets[t]
            if not got:
                raise ApiError(404, "That setup has run out. Start again on the TV.")
            token = auth.new_session(got["uid"], (got["name"] or "TV") + " (set up from a phone)")
            print(f"TV setup: {user_info(got['uid'])['name']} set up {got['name'] or 'a TV'}", flush=True)
            return self._send(200, {"user": user_info(got["uid"])},
                              headers={"Set-Cookie": self._cookie(token, SESSION_DAYS * 86400)})
        if self._via_proxy() or self.command != "GET":
            raise ApiError(404, "Not found")
        if arg("v") != "2":
            # A TV app from before 30 Nov 2026, asking the old way (id=, the code's first three). Never answered the
            # old way: that was the weaker check. All that app does with an answer here is make a new code when its
            # code is "taken", and after three of those stop asking this server and have the address typed instead
            # ("This TV couldn't be set up from a phone just now. Type StormAmp's address."): so that is what it's
            # told, at once, rather than left showing a code that can never work. Typing the address still works.
            tid = arg("id")
            if p == "/api/tvsetup/wait" and len(tid) == 3 and all(ch in TV_CODE_CHARS for ch in tid):
                if _within(_tv_old_said, ip, 1, 900):
                    print(f"TV setup: the TV at {ip} has an older StormAmp TV app, which can't be set up from a phone "
                          "any more. Install the new TV app on it, or type this server's address on the TV.", flush=True)
                return self._send(409, {"error": "This TV's StormAmp app is too old to be set up from a phone. "
                                                 "Install the new one, or type StormAmp's address on the TV.",
                                        "taken": True, "old": True}, headers=cors)
            raise ApiError(404, "Not found")
        h, own = arg("h"), self._tv_own()
        if not re.fullmatch(r"[0-9a-f]{32}", h) or not own or p == "/api/tvsetup/wrong" or not self._tv_meant(own):
            raise ApiError(404, "Not found")
        with _tv_lock:
            _tv_tidy(now)
            w = _tv_waiting.get(h)
            if p == "/api/tvsetup/wait":
                if w and w["ip"] != ip:
                    # (can't happen by chance, and nothing else can make the TV's name here before the TV has)
                    return self._send(409, {"error": "Another TV has that code", "taken": True}, headers=cors)
                if w and w["own"] != own:
                    raise ApiError(404, "Not found")
                if not w:
                    # A place for each (the TV's address, the address of this server it asked): a server with two
                    # addresses on the TV's network is found twice, and the TV's name is different at each, so the two
                    # mustn't push each other out (they did, 30 Nov 2026: the first day of this). A new name at the
                    # same two addresses is the TV showing a new code: it takes the place of the last one, unless that
                    # one's code has been typed in (that stays till it's set up or forgotten). The limits are looked
                    # at before anything is changed, and a name that's already waiting (above) never counts.
                    spot = f"{ip}|{own}"
                    last = [k for k, x in _tv_waiting.items() if x["ip"] == ip and x["own"] == own and not x["claim"]]
                    owns = {x["own"] for x in _tv_waiting.values() if x["ip"] == ip} | {own}
                    if not _under(_tv_wait_asks, spot, 20, 900) or len(_tv_waiting) - len(last) >= TV_WAITING_MAX \
                            or len(owns) > TV_PLACES:
                        raise ApiError(429, "Too many TVs waiting just now")
                    _within(_tv_wait_asks, spot, 1 << 30, 900)
                    for k in last:
                        del _tv_waiting[k]
                    name = re.sub(r"[^A-Za-z0-9 .'()_-]", "", arg("name"))[:40].strip()
                    # ("own": this server's address as the TV reached it, which the code typed in is tried with;
                    # "pid": what the phone calls this TV, nothing to do with the code, and the same for every place
                    # the TV's address has, so the phone is offered one TV, not one for each address it found)
                    pid = next((x["pid"] for x in _tv_waiting.values() if x["ip"] == ip), None) or secrets.token_hex(6)
                    w = _tv_waiting[h] = {"ip": ip, "own": own, "name": name, "since": now, "claim": None, "pid": pid}
                w["seen"] = now
                return self._send(200, {"ok": True, "v": 2}, headers=cors)
            if not w or w["ip"] != ip or w["own"] != own:
                raise ApiError(404, "Not found")
            w["seen"] = now
            c = w["claim"]
            n = arg("n")
            if p == "/api/tvsetup/done":
                if not re.fullmatch(r"[0-9a-f]{32}", n):
                    raise ApiError(404, "Not found")
                if not c:
                    return self._send(200, {"waiting": True}, headers=cors)
                # ("sn": this server's own number for this typing-in of the code, which the TV's answer must sign:
                # an answer overheard from one set-up is no use in another, even with the same code)
                return self._send(200, {"proof": tv_mac(c["key"], f"server|{own}|{h}|{n}|{c['sn']}"), "sn": c["sn"]}, headers=cors)
            if not c or p != "/api/tvsetup/ticket":
                raise ApiError(404, "Not found")
            if re.fullmatch(r"[0-9a-f]{32}", n) and hmac.compare_digest(tv_mac(c["key"], f"tv|{own}|{h}|{n}|{c['sn']}"), arg("auth")):
                t = secrets.token_urlsafe(24)
                _tv_tickets[t] = {"uid": c["uid"], "name": w["name"], "exp": now + TV_TICKET_SECS, "ip": ip}
                _tv_results[w["pid"] + c["uid"]] = {"state": "done", "at": now}
                # (set up: every place this TV's address had goes, the ones at this server's other addresses too)
                for k in [k for k, x in _tv_waiting.items() if x["ip"] == ip]:
                    del _tv_waiting[k]
                return self._send(200, tv_seal(c["key"], own, h, f"{n}|{c['sn']}", t), headers=cors)
            # (a ticket asked for without the code's key: whatever is at the TV's address isn't the TV)
            _within(_tv_wrong, c["uid"], 1 << 30, 900)
            _tv_results[w["pid"] + c["uid"]] = {"state": "wrong", "at": now}
            w["claim"] = None
            return self._send(200, {"ok": True}, headers=cors)

    # ...and the phone's: which TVs are waiting (the pop-up), a code typed in, and how it went
    def _api_tvsetup_waiting(self, p, q, m):
        now = time.time()
        with _tv_lock:
            _tv_tidy(now)
            # (one line for each TV, however many of this server's addresses it found; none once its code's typed in)
            taken = {w["pid"] for w in _tv_waiting.values() if w["claim"]}
            tvs = {w["pid"]: {"id": w["pid"], "name": w["name"], "since": int(w["since"])} for w in _tv_waiting.values()
                   if w["pid"] not in taken and w["seen"] > now - 120}
        return self._send(200, {"tvs": list(tvs.values())})

    def _api_tvsetup_claim(self, p, q, m):
        if not LAN:
            raise ApiError(403, "Nobody signs in on this server")
        code = tv_code(self._body().get("code"))
        if not code:
            raise ApiError(400, "A TV's code is nine letters and numbers, like ABC-DEF-GHJ")
        if not _under(_tv_wrong, self.uid, TV_WRONG_MOST, 900):
            raise ApiError(429, "Too many wrong codes. Try again later")
        key = tv_key(code[0] + code[1])       # (a few thousandths of a second here; not while holding the lock)
        now = time.time()
        with _tv_lock:
            _tv_tidy(now)
            # the TV showing this code: the one whose name is what this code makes at the address it reached this
            # server on. (A name passed on from somewhere else was made for that address: it fits no code.)
            # (Every place it fits: a TV that found this server at two addresses is waiting at both, and is set up
            # at whichever it asks first; the other goes with it then.)
            ws = [x for h, x in _tv_waiting.items() if hmac.compare_digest(tv_handle(key, x["own"]), h)]
            if not ws or any(x["claim"] and x["claim"]["uid"] != self.uid for x in ws):
                _within(_tv_wrong, self.uid, 1 << 30, 900)
                # (the last sentence is for a server the TV reaches at an address that isn't the server's own: see
                # _tv_own. Nothing here can tell that from a mistyped code)
                raise ApiError(404, "No TV is showing that code just now. Check it, or start again on the TV. "
                                    "If it's right and still isn't taken, choose Type the Address Instead on the TV.")
            for x in ws:
                # (typed in again by the same person: the same numbers, or a TV in the middle of answering would
                # find its answer no longer fitted)
                if not (x["claim"] and x["claim"]["key"] == key):
                    x["claim"] = {"uid": self.uid, "key": key, "at": now, "sn": secrets.token_hex(16)}
            w = ws[0]
            _tv_results.pop(w["pid"] + self.uid, None)
        return self._send(200, {"id": w["pid"], "name": w["name"]})

    def _api_tvsetup_status(self, p, q, m):
        tid = str(q.get("id", [""])[0])
        with _tv_lock:
            _tv_tidy(time.time())
            r = _tv_results.get(tid + self.uid)
            mine = any(w["pid"] == tid and w["claim"] and w["claim"]["uid"] == self.uid for w in _tv_waiting.values())
        return self._send(200, {"state": r["state"] if r else "waiting" if mine else "gone"})

    def _api_tvlook_set(self, p, q, m):
        # the TV page (static/tv.js): this person is listening on the TV app with this id, for its launch screen's
        # colour next time (tvlook.py)
        try:
            tvlooks.set(self._body().get("id"), self.uid)
        except ValueError as e:
            raise ApiError(400, str(e))
        return self._send(200, {"ok": True})

    def _api_watch_session(self, p, q, m):
        # StormAmp's watch app (android/wear, 2026-11-11): a sign-in of its own, as the person signed in on the phone
        # that asks for it, which hands it to the watch over their link (WearLink.kt). Signed-In Devices shows it as
        # the watch, and can sign it out.
        # Only the phone app's own code asks (Server.postObject, which sends none of these); a script in a page, the
        # app's WebView included, always does, and can't leave them out. So a page can't mint a sign-in that outlives
        # its own and read it back (audit 2026-11-27, M13).
        if any(self.headers.get(h) for h in ("Origin", "Sec-Fetch-Mode", "Sec-Fetch-Site", "Sec-Fetch-Dest")):
            raise ApiError(403, "Only the StormAmp app on your phone can sign a watch in")
        if not _within(_watch_asks, self.uid, 5, 3600):
            # (a new sign-in is handed out a few times an hour at most: audit 2026-11-20)
            raise ApiError(429, "Too many watch sign-ins just now. Try again in an hour")
        model = re.sub(r"[^A-Za-z0-9 .+()_-]", "", str(self._body().get("model") or ""))[:40].strip()
        # (the same watch signing in again replaces its older sign-ins: reinstalled, it can't sign those out itself)
        device = "StormAmp watch app" + (" on " + model if model else "")
        gone = auth.end_device(self.uid, device) if model else 0
        token = auth.new_session(self.uid, device)
        print(f"Watch app: {user_info(self.uid)['name']} signed in a watch ({model or 'no model given'})"
              + (f", replacing {gone} older sign-in{'s' if gone != 1 else ''}" if gone else ""), flush=True)
        return self._send(200, {"token": token, "cookie": COOKIE})

    def _api_sessions_end(self, p, q, m):
        # ...and signing one of them out, or every other one ({"others": true}); never this one (that's Log Out)
        b, tok = self._body(), self._token()
        if b.get("others") is True:
            n = auth.end_session(self.uid, None, tok)
        else:
            sid = str(b.get("id") or "")
            if not re.fullmatch(r"[0-9a-f]{16}", sid):
                raise ApiError(400, "Which device?")
            n = auth.end_session(self.uid, sid, tok)
            if not n:
                raise ApiError(404, "That device isn't signed in any more")
        print(f"Signed-in devices: {user_info(self.uid)['name']} signed out {n} of their devices", flush=True)
        if n:
            self._lent_out(self.uid)     # (one of them may be the phone that lent them: lent.py)
        return self._send(200, {"ended": n, "sessions": auth.sessions_of(self.uid, tok)})

    def _api_push_config(self, p, q, m):
        # the app, starting Google's push with the owner's Firebase project (push.py); null: not set up
        cfg = push.app_config() if push else None
        return self._send(200, {"config": cfg if cfg and push.configured() else None, "kinds": notify_kinds(self.uid)})

    def _api_push_register(self, p, q, m):
        b = self._body()
        try:
            kinds = [k for k in (b.get("kinds") if isinstance(b.get("kinds"), list) else []) if k in notify_kinds(self.uid)]
            push.register(self.uid, b.get("device"), b.get("token"), kinds)
        except ValueError as e:
            raise ApiError(400, str(e))
        return self._send(200, {"ok": True, "kinds": kinds})

    def _api_push_forget(self, p, q, m):
        d = self._body().get("device")
        return self._send(200, {"forgot": push.forget(self.uid, device=d if isinstance(d, str) else None)})

    def _api_push_setup(self, p, q, m):
        # Settings › Services › Push Notifications (the owner's, 2026-12-23): the two Firebase files picked in the
        # page instead of copied into private/ (push.py set_app/set_key), a check that Google gives the key a
        # pass, and Turn Off. Only which project each is from comes back, never the key.
        said = ""
        if self.command == "POST":
            b = self._body()
            try:
                if isinstance(b.get("app"), str):
                    said = f"App details saved (project {push.set_app(b['app'][:200000])})"
                elif isinstance(b.get("key"), str):
                    pid = push.set_key(b["key"][:200000])
                    try:
                        push.check()
                        said = f"Server key saved (project {pid}), and Google accepts it"
                    except pushmod.PushError as e:
                        said = f"Server key saved (project {pid}), but {e}"
                elif b.get("check") is True:
                    if not push.configured():
                        raise ValueError("Both files are needed first")
                    push.check()
                    said = "Google accepts the server key"
                elif b.get("off") is True:
                    auth.save_setting("firebaseKey", None)
                    push.forgot_key()
                    push.remove_app()
                    said = "Push notifications turned off: both files removed"
                else:
                    raise ValueError("What should be done?")
            except ValueError as e:
                raise ApiError(400, str(e))
            except pushmod.PushError as e:
                raise ApiError(502, str(e))
            print(f"Push set-up: {said}", flush=True)
        st = push.setup_state()
        st["ready"] = bool(push.configured())
        st["said"] = said
        return self._send(200, st)

    def _api_notify(self, p, q, m):
        # this person's jobs, as their phone shows them (asked when it's nudged)
        s = jobs_snapshot()
        _notify_tidarr_ends(self.uid, s)        # (the Windows app asks for itself, no phone registered: worked out here too)
        return self._send(200, {"jobs": notify_jobs(self.uid, s), "kinds": notify_kinds(self.uid)})

    def _api_prefs(self, p, q, m):
        # (each person's own: pinned playlists, the favourite, the accent colour)
        if self.command == "POST":
            try:
                return self._send(200, prefs.update(self.uid, self._body()))
            except ValueError as e:
                raise ApiError(400, str(e))
        return self._send(200, prefs.get(self.uid))

    def _api_playlist(self, p, q, m):
        px = self._pl(m.group(1))
        pl, items = {**px.playlist(m.group(1)), **share_fields(m.group(1), self.uid)}, px.playlist_items(m.group(1))
        if not self.owner:          # (where the files are on the server is the owner's business)
            for t in items:
                t["file"] = file_name(t.get("file"))
        if px is not self.px:       # (read as its owner, a shared one: their plays and ratings aren't shown, audit 4 Dec)
            for t in items:
                t.update(plays=None, lastPlayed=None, rating=None)
        return self._send(200, {"playlist": pl, "items": items,
                                "hiddenDuplicates": [] if pl["smart"] else hidden_duplicates(m.group(1), items),
                                "waiting": waiting_public(tidal_waiting.for_playlist(m.group(1)))})

    def _api_playlist_tidal(self, p, q, m):
        """Add a Tidal song to a Plex playlist (tidal_wait_add), as the person adding to it: their own, or one
        shared with them to change (as its owner)."""
        pid = m.group(1)
        return self._send(200, tidal_wait_add(self.uid, self._pl(pid, write=True), pid, self._body()))

    def _api_playlist_ytm(self, p, q, m):
        """Add a YouTube Music song to a Plex playlist (ytm_wait_add), as _api_playlist_tidal."""
        pid = m.group(1)
        return self._send(200, ytm_wait_add(self.uid, self._pl(pid, write=True), pid, self._body()))

    def _api_playlist_tidal_remove(self, p, q, m):
        """Let go of a Tidal song waiting to go in a playlist (its download, if any, carries on)."""
        pid = m.group(1)
        # Only someone who could change it. _pl alone doesn't say so: for a playlist not shared with them it
        # hands back their own Plex without asking it anything, so anyone signed in who had seen a waiting id
        # (through a listen-only share, say) could remove another person's waiting song (audit 2026-11-30, 15).
        # So Plex is asked for the playlist as them (or as its owner, if it's shared with them to change), as
        # adding one does (_wait_playlist): not theirs is Plex's own "not found".
        # Or the person who added it ("uid", kept with every waiting song since the first): theirs to take back
        # whatever has become of the playlist since - deleted, no longer shared with them, Plex not answering -
        # or nobody could remove one whose playlist had gone (review, 30 Nov).
        wid = str(self._body().get("id") or "")
        if not any(x["id"] == wid and x.get("uid") == self.uid for x in tidal_waiting.for_playlist(pid)):
            self._pl(pid, write=True).playlist(pid)
        tidal_waiting.remove(str(self._body().get("id") or ""), pid)
        return self._send(200, {"waiting": waiting_public(tidal_waiting.for_playlist(pid))})

    def _api_playlist_details(self, p, q, m):
        b = self._body()
        pid = str(b.get("playlistId") or "")
        if not pid.isdigit():
            raise ApiError(400, "Which playlist?")
        self._not_shared_in(pid, "change its name, description or poster")
        return self._send(200, playlist_details(self._pl(pid, write=True), pid, b))

    def _api_playlist_artists(self, p, q, m):
        """Poster & Blurb's artist pictures (2026-12-08): the artists of a playlist's songs with a picture in Plex,
        the most songs first (then the first heard), as Plex's own collage is drawn from its artists' pictures.
        Read as whoever may open the playlist; the pictures come through /api/thumb?u=."""
        pid = m.group(1)
        items = self._pl(pid).playlist_items(pid)
        return self._send(200, {"artists": playlist_artists(items, browser().artist_by_key)})

    def _own_service(self, key):
        """This person's own copy of a service, chosen as _service_routes chooses it: the owner's for the owner, their
        own for anyone allowed it (Settings › People), and refused for anyone else (2026-12-18)."""
        svc = SERVICES.get(key)
        if svc is None:
            raise ApiError(400, "Which service?")
        if self.owner:
            return svc
        if key == "tidal" and may(self.uid, "tidal.sync"):
            return tidal_for(self.uid)
        if key == "ytm" and may(self.uid, "ytm"):
            return ytm_for(self.uid)
        if key == "spotify" and may(self.uid, "spotify"):
            return spotify_for(self.uid)
        raise ApiError(403, f"The owner hasn't let you sync with {svc.name}")

    def _synced_services(self, pid):
        """This person's own services that sync this Plex playlist (one way or both)."""
        out = []
        for k in SERVICES:
            try:
                svc = self._own_service(k)
                if svc.sync_of(pid):
                    out.append(svc)
            except Exception:  # noqa: BLE001 (not theirs, or not set up: not synced there)
                pass
        return out

    def _api_playlist_delete(self, p, q, m):
        pid = str(self._body().get("playlistId") or "")
        if not pid.isdigit():
            raise ApiError(400, "Which playlist?")
        if shares.mode(pid, self.uid):     # (shared with them, even with full rights: only its owner deletes it)
            raise ApiError(403, f"It's {user_info(shares.owner(pid))['name']}'s playlist: only they can delete it. "
                                "Remove From My Playlists takes it off yours")
        # (2026-12-18, the owner's ask: "an option to delete a playlist on both sides") the services ticked: each one's
        # playlist deleted and its sync stopped first (Service.delete_synced), through this person's own copy of each
        # (_own_service: the services they may sync with, nothing wider). If one can't, the Plex playlist isn't
        # deleted - the ones done are said - so it's never gone from Plex while still on a service they asked to clear.
        keys = self._body().get("services") or []
        # (audit 18 Dec: a list holding a list or an object was a 500 - it can't be looked up - not this 400)
        if not isinstance(keys, list) or not all(isinstance(k, str) and k in SERVICES for k in keys):
            raise ApiError(400, "Which services?")
        px = self._pl(pid, write=True)
        px.playlist(pid)                    # (there to delete, before anything's deleted on a service)
        # (2026-12-18, the owner's ask: "If I delete on one side only - the sync should set itself to not synced". The
        # services not ticked: their copies are left as they are and they stop syncing, once the Plex playlist's gone)
        keep = [s for s in self._synced_services(pid) if s.key not in keys]
        if keys:
            # (2026-12-18, after the first real try - a Spotify one - showed the phone only "the server's out of reach" and
            # nothing in the log: run as a job, each step logged, every failure kept with its reason for the page to show,
            # and a time limit on each service. GET /api/playlists/delete/<job> follows it.)
            svcs = [self._own_service(k) for k in dict.fromkeys(keys)]
            return self._send(202, delete_both_start(self.uid, pid, px, svcs, snapshot_dir(self.uid), keep))
        r = delete_playlist(px, pid, snapshot_dir(self.uid))
        stop_syncing(pid, keep)
        tidal_waiting.drop_playlist(pid)    # (songs still waiting to go in it: nowhere to go now)
        if shares.owner(pid) == self.uid:   # (shared: gone from the others' lists too; only ever by its owner)
            shares.drop(pid)
        return self._send(200, {**r, "snapshot": shown_path(r.get("snapshot"), self.uid)})   # (L6)

    def _api_playlist_delete_job(self, p, q, m):
        job = DELETE_JOBS.get(m.group(1))
        if not job or job["uid"] != self.uid:
            raise ApiError(404, "That delete isn't known here (the server may have restarted): look at the playlists")
        return self._send(200, {k: v for k, v in job.items() if k != "uid"})

    def _api_playlists_having(self, p, q, m):
        """Add to Playlist's ticks (2026-11-16): of the playlists this person can add to (their own, and
        those shared with them to change), which have these songs, and how many of them. Each playlist's
        songs are read from Plex once and kept while it's unchanged there (its updatedAt and count)."""
        body = self._body()
        keys = {str(k) for k in (body.get("ratingKeys") or []) if str(k).isdigit()}
        if not keys or len(keys) > 2000:
            raise ApiError(400, "Which songs?")
        # (listen: Play From... (2026-11-20) - those shared with them only to listen to as well, and each one's name)
        listen = body.get("listen") is True
        mine = [(pl, self.px) for pl in self.px.playlists() if not pl["smart"] and not shares.mode(pl["id"], self.uid)]
        for pl in shared_playlists(self.uid):
            if not pl.get("smart") and (listen or not pl.get("readOnly")):
                try:
                    mine.append((pl, self._pl(pl["id"], write=not listen)))
                except ApiError:
                    pass
        def has(pair):
            pl, px = pair
            stamp = (pl.get("updatedAt"), pl.get("count"))
            got = PL_SONGS.get(pl["id"])
            if not got or got[0] != stamp:
                try:
                    got = (stamp, frozenset(str(t["ratingKey"]) for t in px.playlist_items(pl["id"])))
                except PlexError:
                    return pl["id"], None
                PL_SONGS[pl["id"]] = got
            return pl["id"], len(keys & got[1])
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(6) as ex:
            out = dict(ex.map(has, mine))
        got = {"having": {k: v for k, v in out.items() if v is not None}, "of": len(keys),
               "unknown": [k for k, v in out.items() if v is None]}
        if listen:
            got["titles"] = {pl["id"]: pl["title"] for pl, _ in mine}
        return self._send(200, got)

    def _api_search(self, p, q, m):
        return self._send(200, [public_track(t, self.owner) for t in library().search(q.get("q", [""])[0])])

    def _api_duplicates(self, p, q, m):
        b = self._body()
        tracks = b.get("tracks")
        if not isinstance(tracks, list) or not all(isinstance(t, dict) for t in tracks):
            raise ApiError(400, "Expected tracks: a list of songs")
        return self._send(200, find_duplicates(tracks, b.get("sameSong", True)))

    def _api_music_libraries(self, p, q, m):
        # Settings › Library › Music Libraries: which of Plex's StormAmp uses (the owner's)
        try:
            return self._send(200, save_music_libraries(self._body()) if self.command == "POST" else music_libraries())
        except PlexError as e:
            raise ApiError(502, f"Plex: {e}") from None

    def _api_folders(self, p, q, m):
        return self._send(200, save_folders(self._body()) if self.command == "POST" else folder_settings())

    def _api_netfolder(self, p, q, m):
        # Settings › Folders › Network Folder (netfolder.py): the owner's. The password's never in an answer.
        return self._send(200, netfold.do(self._body()) if self.command == "POST" else netfold.status())

    def _api_playlist_backups(self, p, q, m):
        return self._send(200, pbk_save(self._body()) if self.command == "POST" else pbk_settings())

    def _api_playlist_backups_run(self, p, q, m):
        who = self._body().get("uid")
        try:
            started = pbk.run(None if who is None else [who])
        except playlistbackup.BackupError as e:
            raise ApiError(e.status, str(e))
        return self._send(200, {"started": started, **pbk_settings()})

    def _api_backups(self, p, q, m):
        return self._send(200, backup_sources(self.uid))

    def _api_import_(self, p, q, m):
        return self._send(200, import_parse(self._body(), self.uid))

    def _api_app_android(self, p, q, m):
        # the Android app's newest version (its updater; the web page's offer of it): only with a music library
        if not android_release():                   # (none published: nothing newer, as the updater sees it)
            return self._send(200, {"versionCode": 0})
        apk_allowed(self.uid, self.owner, None)
        return self._send(200, android_release())

    def _api_app_android_apk(self, p, q, m):
        apk_allowed(self.uid, self.owner, self.headers.get("Range") or "")
        return self._send_file(os.path.join(APK_DIR, "StormAmp.apk"), "application/vnd.android.package-archive", {"Cache-Control": "private, no-store", "Content-Disposition": 'attachment; filename="StormAmp.apk"'})

    def _api_app_watch(self, p, q, m):
        # the watch app's newest version (Settings › Devices › Watch App): as the Android app's
        if not watch_release():
            return self._send(200, {"versionCode": 0})
        apk_allowed(self.uid, self.owner, None, watch_release)
        return self._send(200, watch_release())

    def _api_app_watch_apk(self, p, q, m):
        apk_allowed(self.uid, self.owner, self.headers.get("Range") or "", watch_release)
        return self._send_file(os.path.join(APK_DIR, "StormAmpWatch.apk"), "application/vnd.android.package-archive",
                               {"Cache-Control": "private, no-store", "Content-Disposition": 'attachment; filename="StormAmpWatch.apk"'})

    def _api_tvinstall(self, p, q, m):
        # Install on Android TV (owner only, as the route says): where it's at, and the adb it uses
        return self._send(200, tvi.info())

    def _api_tvinstall_do(self, p, q, m):
        what, b = m.group(1), self._body()
        try:
            if what == "find":
                tvi.find()
            elif what == "pair":
                tvi.pair(b.get("host"), b.get("port"), b.get("code"))
            elif what == "install":
                tvi.install(b.get("host"), b.get("port"))
            elif what == "adb":
                tvi.fetch()
            elif what == "adbremove":
                tvi.remove_fetched()
            else:                                   # (adbpath: the owner's own adb, or "" to look for one again)
                path = str(b.get("path") or "").strip().strip('"')
                if path and (len(path) > 400 or not os.path.isfile(path)
                             or os.path.basename(path).lower() not in ("adb", "adb.exe")):
                    raise ApiError(400, "That isn't an adb on the server: give the full path to adb" + (".exe" if os.name == "nt" else ""))
                auth.save_setting("adbPath", path or None)
        except tvinstall.TvInstallError as e:
            raise ApiError(e.status, str(e))
        return self._send(200, tvi.info())

    def _tv_relayed(self):
        """A "tvapps" key's ask goes to its person's StormAmp app (tvrelay.py) when that's open, and always for
        anyone but the owner; the owner's, with the app closed, to this server's own signing (samsungtv.py)."""
        if not self.api_scope:
            if not self.owner:
                raise ApiError(403, "The Samsung TV app page is in the StormAmp app on your computer")
            return False
        if not may(self.uid, "tvapp"):
            raise ApiError(403, "The owner hasn't let you put StormAmp on your Samsung TVs")
        return tvr.online(self.uid) or not self.owner

    def _api_samsungtv(self, p, q, m):
        # The Samsung TV app: the owner's page here (Tizen's tools, the saved certificates (never their passwords),
        # the TVs, the job going on), or for a "tvapps" key how things stand in its person's StormAmp app
        if self._tv_relayed():
            return self._send(200, tvr.info(self.uid))
        return self._send(200, stv.info())

    def _api_samsungtv_ask(self, p, q, m):
        # a "tvapps" key (or the owner's page): update or check the TVs
        what, b = m.group(1), self._body()
        if self._tv_relayed():
            try:
                job = tvr.ask(self.uid, what, tvs=b.get("tvs"), tv=b.get("tv"))
            except tvrelay.Offline as e:
                raise ApiError(503, str(e))
            return self._send(202, {"job": job, **tvr.info(self.uid)})
        return self._api_samsungtv_do(p, q, m)

    def _api_tvapp_launcher(self, p, q, m):
        # the TV app's own files, for the StormAmp app on someone's computer to sign with their certificates
        if not may(self.uid, "tvapp"):
            raise ApiError(403, "The owner hasn't let you put StormAmp on your Samsung TVs")
        files = {}
        for f in samsungtv.APP_FILES + tuple(samsungtv.ICONS.values()):
            try:
                with open(os.path.join(stv.app, f), "rb") as fh:
                    files[f] = base64.b64encode(fh.read()).decode("ascii")
            except OSError:
                raise ApiError(503, "This server hasn't got the TV app's files (its tizen folder)")
        return self._send(200, {"version": stv.app_version(), "files": files, "playing": bool(stv.tv_playing())},
                          headers={"Cache-Control": "private, no-store"})

    def _api_tvapp_relay(self, p, q, m):
        # the StormAmp app on someone's computer: "anything for me?" (held open) and how things stand there
        if not may(self.uid, "tvapp"):
            raise ApiError(403, "The owner hasn't let you put StormAmp on your Samsung TVs")
        if m.group(1) == "next":
            if self.command != "GET":
                raise ApiError(405, "GET only")
            return self._send(200, {"job": tvr.next(self.uid)})
        if self.command != "POST":
            raise ApiError(405, "POST only")
        return self._send(200, tvr.say(self.uid, self._body()))

    def _api_samsungtv_do(self, p, q, m):
        what, b = m.group(1), self._body()
        if self.api_scope and what not in ("update", "check"):
            raise ApiError(403, "An API key can't reach that")
        try:
            if what == "update":
                ids = b.get("tvs")
                stv.update([str(i) for i in ids] if isinstance(ids, list) else None,
                           by="key" if self.api_scope else "owner")
            elif what == "check":
                stv.check(str(b["tv"]) if b.get("tv") else None)
            elif what == "find":
                stv.find()
            elif what == "findstop":
                stv.stop_find()
            elif what == "tizen":
                stv.fetch()
            elif what == "tizenremove":
                stv.remove_fetched()
            elif what == "tizenpath":
                stv.set_path(b.get("path"))
            elif what == "certs":
                return self._send(200, {"found": stv.detect_certs()})
            elif what == "profile":
                stv.save_profile(b.get("name"), b.get("folder"), b.get("author"), b.get("distributor"))
            elif what == "forgetprofile":
                stv.forget_profile(b.get("name"))
            elif what == "addtv":
                stv.add_tv(b.get("host"), b.get("name"))
            elif what == "edittv":
                stv.edit_tv(str(b.get("tv") or ""), b.get("name"), b.get("host"), b.get("profile"))
            elif what == "removetv":
                stv.remove_tv(str(b.get("tv") or ""))
            elif what == "auto":
                stv.set_auto(bool(b.get("on")))
        except samsungtv.SamsungTvError as e:
            raise ApiError(e.status, str(e))
        return self._send(200, stv.info())

    def _api_app_windows(self, p, q, m):
        # the Windows app's newest version (its updater): as the Android app's
        if not windows_release():
            return self._send(200, {"version": "0"})
        apk_allowed(self.uid, self.owner, None, windows_release)
        return self._send(200, windows_release())

    def _api_app_windows_setup(self, p, q, m):
        # the Windows app's installer (windows\setup.iss), for a PC that hasn't the app yet: as the APK
        apk_allowed(self.uid, self.owner, self.headers.get("Range") or "", windows_release)
        path = os.path.join(PCAPP_DIR, "StormAmpSetup.exe")
        if not os.path.isfile(path):
            raise ApiError(404, "No Windows installer published here yet (windows\\publish.ps1)")
        return self._send_file(path, "application/vnd.microsoft.portable-executable",
                               {"Cache-Control": "private, no-store", "Content-Disposition": 'attachment; filename="StormAmpPlayerSetup.exe"'})

    def _api_app_windows_exe(self, p, q, m):
        apk_allowed(self.uid, self.owner, self.headers.get("Range") or "", windows_release)
        return self._send_file(os.path.join(PCAPP_DIR, "StormAmpPlayer.exe"), "application/vnd.microsoft.portable-executable",
                               {"Cache-Control": "private, no-store", "Content-Disposition": 'attachment; filename="StormAmpPlayer.exe"'})

    def _api_app_linux(self, p, q, m):
        # the Linux app's newest version and its packages (its updater, and the page offering it to a Linux browser)
        if not linux_release():
            return self._send(200, {"version": "0", "packages": {}})
        apk_allowed(self.uid, self.owner, None, linux_release)
        return self._send(200, linux_release())

    def _api_app_linux_package(self, p, q, m):
        # one package ("appimage-x64", "deb-arm64", ...): for the updater, and for a computer that hasn't the app yet
        kind = m.group(1)
        apk_allowed(self.uid, self.owner, self.headers.get("Range") or "", linux_release)
        if kind not in (linux_release() or {}).get("packages", {}):
            raise ApiError(404, "That package of the Linux app isn't published here")
        name, ctype = LINUX_PACKAGES[kind]
        ver = linux_release()["version"]
        return self._send_file(os.path.join(LINUXAPP_DIR, name), ctype,
                               {"Cache-Control": "private, no-store",
                                "Content-Disposition": f'attachment; filename="{name.replace("StormAmpPlayer-", f"StormAmpPlayer-{ver}-")}"'})

    def _api_browse_artists(self, p, q, m):
        return self._send(200, browser().artist_list())

    def _api_browse_search(self, p, q, m):
        # (audit 2026-12-11: a huge query stopped here, before textsearch, which caps its words itself)
        res = browser().search(q.get("q", [""])[0][:500], only=_mv_only(q))
        res["tracks"] = [public_track(t, self.owner) for t in res["tracks"]]
        return self._send(200, res)

    def _api_browse_one(self, p, q, m):
        bm = m
        res = getattr(browser(), bm.group(1))(bm.group(2))
        if res is None:
            raise ApiError(404, f"No such {bm.group(1)} (try Refresh library)")
        if "tracks" in res:
            res["tracks"] = [public_track(t, self.owner) for t in res["tracks"]]
        return self._send(200, res)

    def _api_browse_within(self, p, q, m):         # (an artist's page: only their music searched, browse.within)
        res = browser().within(m.group(1), q.get("q", [""])[0][:200], only=_mv_only(q))
        if res is None:
            raise ApiError(404, "No such artist (try Refresh library)")
        res["tracks"] = [public_track(t, self.owner) for t in res["tracks"]]
        return self._send(200, res)

    def _api_browse_top(self, p, q, m):            # (Top Tracks on an artist's page: artist_top)
        return self._send(200, artist_top(m.group(1), self.uid, self.owner))

    # ---- Edit Info (the owner only: API_ROUTES marks each of these owner-only, and an API
    # key can't reach them at all). The work itself is in metaedit.py and infoproviders.py.
    def _api_edit_providers(self, p, q, m):
        if self.command == "POST":
            body = self._body()
            keys = body.get("keys") or {}
            if not isinstance(keys, dict):
                raise ApiError(400, "Bad keys")
            for pid, text in keys.items():
                if not isinstance(text, str):
                    raise ApiError(400, "A key has to be text")
                save_provider_key(pid, text)
            if isinstance(body.get("on"), list):
                auth.save_setting("infoProvidersOn", [x["id"] for x in infoproviders.PROVIDERS
                                                      if x["id"] in body["on"]])
            return self._send(200, {"providers": provider_list()})
        return self._send(200, {"providers": provider_list(), "fields": metaedit.spec()})

    def _api_edit_item(self, p, q, m):
        # GET: what Plex has now, and which fields it has locked. POST: save
        # {"values": {...}, "art": {...}, "unlock": [...]} and say what went in.
        rk = m.group(1)
        if self.command != "POST":
            return self._send(200, edit_item_state(rk))
        body = self._body()
        res = edit_save(owner_plex(), rk, body.get("values") or {}, body.get("art"),
                        body.get("unlock") or (), lambda t: print(t, flush=True), body.get("arts"))
        edit_refresh(res)
        return self._send(200, res)

    def _api_edit_lookup(self, p, q, m):
        body = self._body()
        want = body.get("providers")
        if not isinstance(want, list):
            want = [x["id"] for x in provider_list() if x["on"]]
        return self._send(200, edit_look_up(m.group(1), want, body.get("query")))

    def _api_edit_bulk(self, p, q, m):
        # {"apply": [...]}: save the rows the owner ticked. Otherwise: the preview.
        body = self._body()
        if isinstance(body.get("apply"), list):
            return self._send(200, edit_apply(body["apply"], lambda t: print(t, flush=True)))
        return self._send(200, edit_bulk_preview(m.group(1), str(body.get("provider") or ""), body.get("matchId"),
                                                 body.get("fields") or {}, body.get("art"),
                                                 body.get("tracks", True) is not False))

    def _api_edit_image(self, p, q, m):
        # a provider's picture, fetched by the server (the page may only load images from here)
        u = q.get("u", [""])[0]
        svc = image_service(u)
        data, ctype = service_image(svc, u) if svc else provider_image(u)
        return self._send(200, data, ctype, headers={"Cache-Control": "private, max-age=3600"})

    def _api_home_secret(self, p, q, m):
        # (see auth.home_secret) Only over the web address: at the home address it would go in the clear. Over https,
        # or straight from a Tailscale address (100.64/10, fd7a:115c:a1e0::/48), which only its own encrypted link
        # can send from: a web address that's plain http over Tailscale has the apps check home this way too
        # (audit 2026-11-27, M14). Plain http any other way: refused, so the apps keep to the web address.
        if not LAN or not (self._https() or _tailnet(self.client_address[0]) and not self._via_proxy()):
            raise ApiError(403, "Only over the web address")
        sid, secret = auth.home_secret(self._token())
        return self._send(200, {"sid": sid, "secret": secret})

    # ---- lent songs (lent.py, 5 Dec 2026): a song that's only on the person's phone, uploaded here for another of
    # their players and deleted afterwards. Only the person's own sign-in: never an API key (_guard: not in
    # API_KEY_PATHS), never a party guest or a share link (neither is anyone signed in). Nothing about the song is
    # known here, and the log says only "a lent song".
    def _lent_mine(self, key_ok=False):
        if not self.uid or self.api_scope or self.guest or (self._by_key and not key_ok):
            raise ApiError(404, "Not found")

    @staticmethod
    def _lent_out(uid):
        """Someone signed out (or signed a device of theirs out): what they'd lent goes."""
        if not uid:
            return
        try:
            n, files = lent.drop_person(uid)
        except Exception:               # (never in the way of signing out)
            traceback.print_exc()
            return
        if files:
            print(f"Lent songs: {user_info(uid)['name']} signed out: {files} lent song{'s' if files != 1 else ''} deleted", flush=True)

    def _api_lent_offer(self, p, q, m):
        self._lent_mine()
        try:
            return self._send(200, lent.offer(self.uid, self._body().get("ids")))
        except lent_mod.LentError as e:
            raise ApiError(e.status, str(e)) from None

    def _api_lent_done(self, p, q, m):
        self._lent_mine()
        b = self._body()
        try:
            return self._send(200, lent.done(self.uid, b.get("ids"), everything=b.get("all") is True))
        except lent_mod.LentError as e:
            raise ApiError(e.status, str(e)) from None

    def _api_lent_delete(self, p, q, m):
        self._lent_mine()
        return self._send(200, lent.done(self.uid, [m.group(1)]))

    def _api_lent_wanted(self, p, q, m):
        self._lent_mine()
        w = q.get("wait", [str(lent_mod.WAIT)])[0]
        return self._send(200, lent.wanted(self.uid, int(w) if w.isascii() and w.isdigit() and len(w) < 4 else 0))

    def _api_lent_get(self, p, q, m):
        # the player's stream (with Range). Not here yet but on offer: held while the phone uploads it
        self._lent_mine(key_ok=True)
        _played_at[0] = time.time()
        got = lent.open(self.uid, m.group(1))
        if not got:
            raise ApiError(404, "That song isn't here")
        try:
            return self._send_file(got[0], got[1], {"Cache-Control": "no-store"})
        except FileNotFoundError:       # (withdrawn in that moment)
            raise ApiError(404, "That song isn't here") from None
        finally:
            lent.tidy()                 # (one withdrawn while it was being sent: deleted now)

    # ---- Thunderstorm's own pictures (stormpics.py, 26 Dec 2026, the user's): the owner's Custom pictures (anyone
    # signed in sees them), the AI helper that can suggest their strike points (aihelp.py, the owner's), and the go-
    # between for the Windows app's linked folder (stormpics.Rtc: only the messages that start a link, never a picture)
    def _api_stormpics(self, p, q, m):
        return self._send(200, storm_pics.listing(), headers={"Cache-Control": "no-store"})

    def _raw_upload(self, limit):
        """A request's body as it came (a picture), its length said and within limit."""
        raw = (self.headers.get("Content-Length") or "").strip()
        if self.headers.get("Transfer-Encoding") or not (raw.isascii() and raw.isdigit()) or len(raw) > 12:
            self.close_connection = True
            raise ApiError(411, "Content-Length is needed")
        n = int(raw)
        if n > limit:
            self.close_connection = True        # (what it's sending isn't read)
            raise ApiError(413, f"That picture is over {limit // (1024 * 1024)} MB")
        try:
            self.connection.settimeout(self.BODY_WAIT)
            data = self.rfile.read(n)
        finally:
            self.connection.settimeout(None)
        self._body_read = b""                   # (read here, not by _body or _drain)
        if len(data) < n:
            self.close_connection = True
            raise ApiError(400, "The picture didn't all arrive")
        return data

    def _api_stormpics_upload(self, p, q, m):
        one = lambda k: q.get(k, [""])[0]
        data = self._raw_upload(stormpics.MAX_BYTES)
        if p.endswith("/replace"):
            return self._send(200, storm_pics.replace(one("id"), data))
        return self._send(200, storm_pics.add(data, one("name")))

    def _api_stormpics_edit(self, p, q, m):
        body = self._body()
        if p.endswith("/order"):
            storm_pics.order(body.get("ids"))
        elif p.endswith("/delete"):
            storm_pics.delete(str(body.get("id") or ""))
        else:
            return self._send(200, storm_pics.edit(str(body.get("id") or ""), body))
        return self._send(200, storm_pics.listing())

    def _api_stormpics_ai(self, p, q, m):
        body = self._body()
        if not ai_helper.status()["strikes"]:
            raise ApiError(400, "Strike points from the AI helper are switched off: Settings › Services › AI Helper")
        path, _ = storm_pics.big_path(str(body.get("id") or ""))
        text = ai_helper.ask(stormpics.AI_PROMPT, stormpics.jpeg_for_ai(path))
        return self._send(200, {"sites": stormpics.ai_sites(text)})

    def _api_stormpics_rtc(self, p, q, m):
        if self.api_scope:
            raise ApiError(403, "Not with an API key")
        one = lambda k, d="": q.get(k, [d])[0]
        if p.endswith("/hosts"):
            return self._send(200, storm_rtc.listing(self.uid), headers={"Cache-Control": "no-store"})
        if p.endswith("/inbox"):
            try:
                after, wait = int(one("after", "0")), float(one("wait", "0"))
            except ValueError:
                raise ApiError(400, "Bad numbers") from None
            return self._send(200, storm_rtc.inbox(self.uid, one("id"), after, wait), headers={"Cache-Control": "no-store"})
        body = self._body()
        if p.endswith("/host"):
            return self._send(200, storm_rtc.host(self.uid, body))
        if p.endswith("/bye"):
            return self._send(200, storm_rtc.bye(self.uid, body))
        return self._send(200, storm_rtc.send(self.uid, body))

    def _api_aihelper(self, p, q, m):
        if p.endswith("/test"):
            return self._send(200, ai_helper.test())
        if p.endswith("/forget"):
            return self._send(200, ai_helper.forget())
        if p.endswith("/models"):                    # (POST: a key typed but not saved yet goes in the body, never the address)
            return self._send(200, {"models": ai_helper.models(self._body())})
        if p.endswith("/check"):
            return self._send(200, ai_helper.check())
        if p.endswith("/switch"):
            return self._send(200, ai_helper.switch(self._body().get("model")))
        if p.endswith("/seen"):
            return self._send(200, ai_helper.seen())
        if self.command == "POST":
            return self._send(200, ai_helper.save(self._body()))
        return self._send(200, ai_helper.status())

    def _storm_pic_file(self, name):
        """/stormpics/<id>-<v>[-s].webp: kept by a browser for good (a picture replaced is a new name)."""
        if LAN and not auth.user(self._token()):
            raise ApiError(401, "Please log in")
        f = storm_pics.file(name)
        if not f:
            raise ApiError(404, "Not found")
        with open(f, "rb") as fh:
            data = fh.read()
        return self._send(200, data, "image/webp", headers={"Cache-Control": "private, max-age=31536000, immutable"})

    def _api_lent_put(self, p, q, m):
        """The phone uploads a lent song: straight to disk a piece at a time, never whole in memory. The length
        must be said, and is checked against the limits before anything is read; no more than it is ever read."""
        self._lent_mine()
        raw = (self.headers.get("Content-Length") or "").strip()
        if self.headers.get("Transfer-Encoding") or not (raw.isascii() and raw.isdigit()) or len(raw) > 12:
            self.close_connection = True
            raise ApiError(411, "Content-Length is needed")
        n = int(raw)
        try:
            up = lent.begin(self.uid, m.group(1), n, self.headers.get("Content-Type"))
        except lent_mod.LentError as e:
            self.close_connection = True        # (what it's sending isn't read)
            raise ApiError(e.status, str(e)) from None
        self._body_read = b""                   # (the body is read here, not by _body or _drain)
        left = n
        try:
            self.connection.settimeout(self.BODY_WAIT)
            while left > 0:
                chunk = self.rfile.read(min(256 * 1024, left))
                if not chunk:
                    break
                left -= len(chunk)
                if up is not None:
                    up.write(chunk)
            if up is None:                      # (here already: what it sent again is let go)
                if left:
                    self.close_connection = True
                return self._send(200, {"ok": True})
            up.commit()                         # (cut short: refused, and its part deleted)
            up = None
        except lent_mod.LentError as e:
            self.close_connection = True
            raise ApiError(e.status, str(e)) from None
        except OSError as e:
            self.close_connection = True
            if isinstance(e, (ConnectionError, TimeoutError)):
                raise                           # (the phone hung up, or stopped sending)
            print(f"Lent songs: a lent song couldn't be written ({type(e).__name__})", flush=True)
            raise ApiError(507, "The server couldn't keep that song") from None
        finally:
            if up is not None:
                up.abort()
            try:
                self.connection.settimeout(None)
            except OSError:
                pass
        h = lent.held(self.uid)
        print(f"Lent songs: {user_info(self.uid)['name']} uploaded a lent song ({n / 1048576:.1f} MB); "
              f"{h['files']} of theirs here now ({h['bytes'] / 1048576:.0f} MB)", flush=True)
        return self._send(200, {"ok": True})

    def _api_streamkey(self, p, q, m):
        # (see auth.stream_key: for the TV's media player)
        key, exp = auth.stream_key(self.uid, self._token() if LAN else None)
        return self._send(200, {"key": key, "exp": exp})

    def _api_book_stream(self, p, q, m):
        _played_at[0] = time.time()
        bm2 = m
        self._books_ok()
        return self._book_stream(bm2.group(2), bm2.group(1))

    def _api_book_track(self, p, q, m):
        self._books_ok()
        return self._send(200, {"gain": 0, "albumGain": 0, "book": True})   # (no Plex levelling: as it is)

    def _api_vizpcm(self, p, q, m):
        # a piece of a song as plain sound, for the TV's visualiser
        vp = m
        self._music(vp.group(1))
        return self._viz_pcm(vp.group(1), q)

    def _api_vizlevels(self, p, q, m):
        # a piece of a song's levels, for a phone browser's visualiser
        self._music(m.group(1))
        return self._viz_levels(m.group(1), q)

    def _api_stream(self, p, q, m):
        _played_at[0] = time.time()
        sm = m
        if _lib["lib"] is None:
            # (just started, reading the library: the players hold the song till it's
            # done, and don't skip it: player.js holdSong, tv.js, Hub.kt)
            return self._send(503, {"error": "StormAmp is reading the library from Plex: the song plays once that's done",
                                    "loading": True}, headers={"Retry-After": "5"})
        self._music(sm.group(1))
        t = q.get("t", ["0"])[0]
        kb = q.get("kbps", ["320"])[0]
        return self._stream_track(sm.group(1), int(t) if t.isascii() and t.isdigit() else 0, q.get("fmt") == ["mp3"],
                                  q.get("whole") == ["1"], int(kb) if kb.isascii() and kb.isdigit() else 320,
                                  q.get("alac") == ["1"])

    def _api_videos(self, p, q, m):
        # an artist's music videos, and which songs they're of
        vm = m
        self._music(vm.group(1))
        d = artist_videos(self.px, vm.group(1))
        if mv_songs.server == current_server_id():
            mv_songs.put(vm.group(1), d["tracks"])      # (the lists' TV icon, kept in step)
        # (not kept by the browser: this server keeps them, and forgets an artist's
        # as soon as it asks Plex to look at them again, so a new video shows at once)
        return self._send(200, {"videos": [public_video(v) for v in d["videos"]], "tracks": d["tracks"]},
                          headers={"Cache-Control": "private, no-cache"})

    def _api_video_songs(self, p, q, m):
        # which of the library's songs have a music video (mv_songs_now): the TV icon in the lists, asked once a page
        return self._send(200, {**mv_songs_now(), **mv_songs_where()}, headers={"Cache-Control": "private, no-cache"})

    def _api_videos_all(self, p, q, m):
        # every music video at once, from what's kept (all_videos): StormLight's list to pick from
        def num(name, default):
            s = q.get(name, [""])[0]
            return int(s) if s.isascii() and s.isdigit() and len(s) < 8 else default
        return self._send(200, all_videos(self.uid, num("offset", 0), num("limit", VIDEOS_ALL_PAGE)),
                          headers={"Cache-Control": "private, no-cache"})

    def _api_video(self, p, q, m):
        # one of them: the file (Range and all), or its picture
        vm = m
        self._music(vm.group(1))
        v = next((v for v in artist_videos(self.px, vm.group(1))["videos"] if v["ratingKey"] == vm.group(2)), None)
        if not v:
            raise ApiError(404, "No such music video")
        if vm.group(3):
            size = q.get("s", ["240"])[0]
            if not v.get("thumb") or size not in ("120", "240", "480"):
                raise ApiError(404, "No picture")
            data, ctype = self.px.thumb(v["thumb"], int(size))
            return self._send(200, data, ctype, headers={"Cache-Control": "private, max-age=604800"})
        ctype = VIDEO_TYPES.get((v.get("container") or "").lower(), "video/mp4")
        here = map_path(v.get("file"))              # (Settings › Folders, as for songs)
        if here and os.path.isfile(here):
            return self._send_file(here, ctype)
        try:
            return self._relay_part(v["part"], ctype)   # (not here: Plex sends it instead)
        except PlexError as e:
            raise ApiError(404, f"The video's file isn't here and Plex couldn't send it: {e}") from None

    def _api_video_align(self, p, q, m):
        # where the song is in its music video (mvalign.py, 2026-11-23): Now Playing's seek bar goes by the
        # video while it plays, and the lyrics stay timed to it. Worked out once (a second or two) and kept.
        artist, vrk, srk = m.groups()
        self._music(artist); self._music(srk)
        v = next((v for v in artist_videos(self.px, artist)["videos"] if v["ratingKey"] == vrk), None)
        if not v:
            raise ApiError(404, "No such music video")
        ff = mvmove.tool("ffmpeg")
        if not ff:
            raise ApiError(404, "ffmpeg isn't installed on the StormAmp PC (winget install Gyan.FFmpeg)")
        try:
            _, _, spath, spart = plex.media(srk)
        except (PlexError, KeyError, IndexError, ValueError):
            raise ApiError(404, "No such song") from None
        vpath = file_here(v.get("file"), v.get("part"))
        spath = vpath and file_here(spath, spart)
        if not vpath or not spath:
            raise ApiError(404, "The song's or the video's file isn't here, and Plex couldn't send it")
        try:
            got = mv_maps.get(srk, vrk, spath, vpath, ff)
        except ImportError:
            raise ApiError(404, "NumPy isn't installed on the StormAmp PC (pip install numpy)") from None
        except (OSError, RuntimeError, subprocess.TimeoutExpired) as e:
            print(f"music video {vrk} and song {srk}: couldn't match them: {e}", flush=True)
            raise ApiError(502, "Couldn't read the song or the video") from None
        return self._send(200, got, headers={"Cache-Control": "private, max-age=86400"})

    def _api_video_hls(self, p, q, m):
        # a music video converted by Plex as it goes (HLS), for a device that can't play its file as it
        # is (AV1 or Opus on an iPhone, 2026-11-16): Plex's playlists and segments passed through, its
        # addresses made this server's, never its token. ?s= names the session (the page's own); only
        # whoever started one reaches its parts, and only for that video. "stop": Plex stops converting.
        artist, rk, rel = m.groups()
        self._music(artist)
        if not any(v["ratingKey"] == rk for v in artist_videos(self.px, artist)["videos"]):
            raise ApiError(404, "No such music video")
        now, who = time.time(), str(self.uid)
        for k in [k for k, s in _mv_hls.items() if now - s["at"] > 6 * 3600]:
            _mv_hls.pop(k, None)
        if rel in ("start.m3u8", "stop"):
            sid = q.get("s", [""])[0]
            if not re.fullmatch(r"[0-9a-f]{16,32}", sid):
                raise ApiError(400, "Which session?")
            mine = _mv_hls.get(sid)
            if mine and (mine["uid"], mine["rk"]) != (who, rk):
                raise ApiError(404, "Not found")
            if rel == "stop":
                if _mv_hls.pop(sid, None):
                    self.px.video_hls_stop(sid)
                return self._send(200, {"ok": True})
            _mv_hls[sid] = {"uid": who, "rk": rk, "at": now}
            off = q.get("t", ["0"])[0]
            offset = int(float(off)) if re.fullmatch(r"\d{1,5}(\.\d+)?", off) else 0
        else:
            sid = rel.split("/")[1] if rel.startswith("session/") and rel.count("/") >= 2 else ""
            mine = _mv_hls.get(sid)
            if not mine or (mine["uid"], mine["rk"]) != (who, rk):
                raise ApiError(404, "Not found")
            mine["at"], offset = now, 0
        try:
            r = self.px.video_hls(rel, sid, rk, offset)
        except PlexError as e:
            print(f"music video {rk} through Plex's converter: {e}")
            raise ApiError(502, "Plex couldn't convert this video") from None
        with r:
            ctype = r.headers.get("Content-Type") or ""
            if rel.endswith(".m3u8") or "mpegurl" in ctype.lower():
                body = hls_rewrite(r.read().decode("utf-8", "replace"), f"/api/video/{artist}/{rk}/hls/", self._by_key)
                return self._send(200, body.encode(), "application/vnd.apple.mpegurl",
                                  headers={"Cache-Control": "no-store"})
            self.send_response(r.status)
            self._pipe(r, {"Content-Type": ctype or "video/mp2t", "Cache-Control": "private, max-age=3600",
                           **SECURITY_HEADERS})

    def _api_info(self, p, q, m):
        # Get Info: a track's or an album's details, as Plex has them
        im = m
        self._music(im.group(1))
        try:
            m, kids = self.px.details(im.group(1))
        except PlexError as e:
            if e.status != 404:
                raise
            raise ApiError(404, "Plex has nothing with that id (try Refresh library)") from None
        if m.get("type") not in ("track", "album"):
            raise ApiError(404, "Only tracks and albums have info here")
        return self._send(200, item_info(m, kids, self.owner))

    def _api_lyrics_find(self, p, q, m):
        # the Lyrics tab's "Find Lyrics Online" (lyricsfind.py). {"again": true}: its "Find New
        # Lyrics": other ones than those shown (and than any LRCLIB gave before), kept instead,
        # over Plex's too. {"plex": true}: back to Plex's own. {"remove": true}: its "Remove Lyrics":
        # the song shows none (Plex's neither; nothing in Plex or the file is touched), for everyone,
        # and the same ones never come back from a search. {"back": true}: "Put Lyrics Back".
        # The rules are lyricsfind.change. Answers the lyrics now shown, or {"removed": true}, or {}.
        fm = m
        rk = fm.group(1)
        self._music(rk)
        body = self._body()
        found = found_lyrics.get(rk)
        searched = not any(body.get(k) for k in ("remove", "back", "plex"))
        m = {}
        try:
            song = ()
            if searched and (body.get("again") or not lyrics_for(rk)):
                m, _ = self.px.details(rk)
                song = (m.get("title") or "", m.get("originalTitle") or m.get("grandparentTitle") or "",
                        m.get("parentTitle") or "", (m.get("duration") or 0) / 1000)
            new = lyricsfind.change(found, body, lambda: plex.lyrics(rk), song)
        except lyricsfind.NoneFound as e:
            raise ApiError(404, f"{lyricsfind.SOURCE} doesn't have {'any other' if e.other else ''} lyrics for this song".replace("  ", " ")) from None
        except (OSError, ValueError) as e:
            raise ApiError(502, f"Couldn't reach {lyricsfind.SOURCE}: {e}") from None
        if new is not None:
            found_lyrics.put(rk, new)
            what = "removed" if body.get("remove") else "put back" if body.get("back") else "back to Plex's" if body.get("plex") else f"found on {lyricsfind.SOURCE}"
            print(f"Lyrics for {rk}{' (' + m['title'] + ')' if m.get('title') else ''} {what}", flush=True)
        if lyricsfind.off(found_lyrics.get(rk)):
            return self._send(200, {"removed": True})
        return self._send(200, lyrics_for(rk) or {})

    def _api_track(self, p, q, m):
        tm = m
        self._music(tm.group(2))
        # their own rating and play count; lyrics are the same for everyone (Plex's,
        # else ones found online)
        if tm.group(1) == "track":
            res = self.px.track_info(tm.group(2))
            f = found_lyrics.get(tm.group(2))
            if lyricsfind.off(f):                 # (Remove Lyrics: none shown, Plex's neither)
                res["lyrics"], res["lyricsOff"] = None, True
            elif lyricsfind.has(f) and (f.get("chosen") or not res.get("lyrics")):
                res["lyrics"] = "timed" if f.get("timed") else "plain"
            if f:
                res["lv"] = found_lyrics.stamp(tm.group(2))   # (their version: ?v= on /api/lyrics, which is cached a day)
        else:
            res = lyrics_for(tm.group(2))
        if res is None:
            raise ApiError(404, "No lyrics for this track")
        return self._send(200, res, headers={"Cache-Control": "private, max-age=86400"} if tm.group(1) == "lyrics" else None)

    def _api_scrobble_rate(self, p, q, m):
        b = self._body()
        rk = str(b.get("ratingKey", ""))
        if not re.fullmatch(r"\d+", rk):
            raise ApiError(400, "Bad track id")
        self._music(rk)
        if p == "/api/scrobble":
            # (a play kept while offline carries an id: sent again because the answer was lost, it's counted once,
            # second follow-up audit 2026-11-20. Remembered until a restart, the last PLAYS_SEEN of them.)
            eid = b.get("id")
            eid = f"{self.uid}|{eid}" if isinstance(eid, str) and 0 < len(eid) <= 80 else None
            with _plays_lock:
                again = bool(eid and eid in _plays_seen)
                if not again and eid and eid in _plays_now:
                    # (the same play being counted this moment, from another tab: this one is told to keep it
                    # and ask again, when it'll hear it's been counted - never both counted, third follow-up)
                    raise ApiError(409, "That play is being counted just now")
                if eid and not again:
                    _plays_now.add(eid)
            if again:                   # (answered with the lock let go: a slow connection holds nobody else up)
                return self._send(200, {"ok": True, "again": True})
            try:
                try:
                    self.px.scrobble(rk)
                except PlexError as e:
                    # (Plex may have counted it and its answer been lost - a timeout, a connection dropped part
                    # way: taken as counted, so asking again can't count it twice. A play is never counted twice;
                    # at worst, in that one case, it isn't counted. Plex refusing, or not there at all: not
                    # counted, and it's sent again. 2026-11-21)
                    if eid and e.status is None and getattr(e, "unsure", False):
                        _plays_keep(eid)
                    raise
                if eid:
                    _plays_keep(eid)
            finally:
                if eid:
                    with _plays_lock:
                        _plays_now.discard(eid)
        else:
            r = b.get("rating")
            if not isinstance(r, int) or not -1 <= r <= 10:
                raise ApiError(400, "Rating must be 0-10, or -1 to clear")
            self.px.rate(rk, r)
        return self._send(200, {"ok": True})

    def _api_diag(self, p, q, m):
        # Playback Logging (Settings, off by default): a device's player events, to find why music stops or glitches
        # (with the phone locked, in the car: Mark Glitch). Kept to DIAG_POSTS a minute and
        # DIAG_LINES an hour for each person, and plain text only, so nobody can fill the log and roll its history
        # away (audit 2026-11-20)
        b = self._body()
        lines = b.get("lines") if isinstance(b.get("lines"), list) else []
        now = time.time()
        with _diag_lock:
            mine = _diag_seen.setdefault(self.uid or self._ip(), {"posts": [], "lines": []})
            mine["posts"] = [t for t in mine["posts"] if now - t < 60]
            mine["lines"] = [x for x in mine["lines"] if now - x[0] < 3600]
            room = DIAG_LINES - sum(n for _, n in mine["lines"])
            if len(mine["posts"]) >= DIAG_POSTS or room <= 0:
                return self._send(429, {"ok": False, "error": "Too many diagnostics just now"})
            take = lines[:min(150, room)]
            mine["posts"].append(now)
            mine["lines"].append((now, len(take)))
        for line in take:
            text = re.sub(r"[\x00-\x1f\x7f]", " ", " ".join(str(line)[:300].splitlines()))
            print(f"diag {self._ip()}: {text}", flush=True)
        return self._send(200, {"ok": True})

    def _api_timeline(self, p, q, m):
        b = self._body()
        rk, state, dev = str(b.get("ratingKey", "")), b.get("state"), str(b.get("device", ""))
        if rk.startswith("abs-"):           # a book's: where they're up to goes to Audiobookshelf
            self._books_ok()
            t = b.get("time")
            try:
                ok = isinstance(t, int) and t >= 0 and books.report(self.uid, rk, state, t, b.get("duration"),
                                                                     _when(b.get("when")))
            except audiobooks.BooksError as e:
                # (a place kept with no connection that couldn't go now: 503 has the device keep
                # it to send again; a book that isn't there any more, 400: it stops trying)
                raise ApiError(400 if e.status in (400, 404) else 503, str(e)) from None
            if not ok:
                raise ApiError(400, "Bad timeline report")
            return self._send(200, {"ok": True})
        t, dur = b.get("time"), b.get("duration")
        if (not re.fullmatch(r"\d+", rk) or state not in ("playing", "paused", "stopped")
                or not re.fullmatch(r"[A-Za-z0-9-]{8,64}", dev)
                or not isinstance(t, int) or not isinstance(dur, int) or t < 0 or dur <= 0):
            raise ApiError(400, "Bad timeline report")
        self._music(rk)
        name = re.sub(r"[^\w .()-]", "", str(b.get("name", "")))[:60] or "StormAmp"
        platform = re.sub(r"[^\w .-]", "", str(b.get("platform", "")))[:30] or "Web"
        if self.owner and mirror.on and b.get("when") is None:
            # (Pay Back on Tidal: the same song on Tidal while it plays here. Never a play sent late from a
            # device that was offline ("when"): only a listen happening now)
            try:
                lib = _lib["lib"]
                mirror.report(rk, state, t, dev, lib.get(rk) if lib else None)
            except Exception as e:
                print(f"Pay Back on Tidal: {type(e).__name__}: {e}", flush=True)
        self.px.timeline(rk, state, t, dur, "playlists-" + dev, name, platform)
        return self._send(200, {"ok": True})

    def _api_tidalmirror(self, p, q, m):
        # (the owner's: Settings › Services › Pay Back on Tidal. GET: how it's going; POST {on}, {standin},
        # {resumeAfter: minutes}, {lastfmUser: name}, {lastfmCheck: true}, {notify}, {resume: true} or {show: true})
        if self.command == "POST":
            b = self._body()
            if b.get("on") and not tidalmirror.SUPPORTED:
                raise ApiError(400, "Pay Back on Tidal needs StormAmp's server on a Windows PC")
            if "on" in b:
                mirror.set_on(bool(b.get("on")))
                print(f"Pay Back on Tidal turned {'on' if mirror.on else 'off'}", flush=True)
            if "standin" in b:
                mirror.set_standin(bool(b.get("standin")))
                print(f"Pay Back on Tidal stand-ins turned {'on' if mirror.standin else 'off'}", flush=True)
            if "resumeAfter" in b:
                try:
                    mirror.set_resume_after(b.get("resumeAfter"))
                except (TypeError, ValueError):
                    raise ApiError(400, "Resume After needs a number of minutes")
                print(f"Pay Back on Tidal: Resume After set to {mirror.resume_after} minutes", flush=True)
            if "lastfmUser" in b:
                try:
                    mirror.set_lastfm_user(b.get("lastfmUser"))
                except ValueError as e:
                    raise ApiError(400, str(e))
                print(f"Pay Back on Tidal: Seen on Last.fm {'set up' if mirror.lastfm_user else 'turned off'}",
                      flush=True)
                mirror.check_lastfm(force=True)
            if b.get("lastfmCheck"):
                mirror.check_lastfm(force=True)
            if "notify" in b:
                mirror.set_notify(b.get("notify") is True)
            if b.get("resume") and mirror.resume():
                print("Pay Back on Tidal resumed (Settings)", flush=True)
            if b.get("show"):
                mirror.show_window()
        else:
            mirror.check_lastfm()           # (Settings open: Seen on Last.fm checked every couple of minutes)
        return self._send(200, mirror.status())

    def _mirror_helper(self, p, q):
        """The Tidal helper (windows/TidalMirror) asking what to play, or saying how it went: only from this PC
        itself (never through the proxy, never another device), with the key in the data folder."""
        try:
            # (a reverse proxy on this same PC: only what it forwards counts as through it, as it names the asker in
            # X-Real-IP; the helper's own calls name nobody. The key is asked for all the same, 2026-12-11)
            proxied = self._via_proxy() and bool(self.headers.get("X-Real-IP") or self.headers.get("X-Forwarded-For"))
            here = not proxied and ipaddress.ip_address(self.client_address[0]).is_loopback
        except ValueError:
            here = False
        if not here or not mirror.key_ok(self.headers.get("X-StormAmp-Mirror")):
            raise ApiError(403, "Not allowed")
        if p in ("/api/tidalmirror/said", "/api/tidalmirror/beat"):
            if self.command != "POST":
                raise ApiError(405, "POST only")
            b = self._body()
            mirror.beat(b) if p.endswith("/beat") else mirror.helper_says(b)
            return self._send(200, {"ok": True})
        if p in ("/api/tidalmirror/show", "/api/tidalmirror/resume"):
            # (the tray icon's Show Tidal Window and Resume Pay Back on Tidal: the same as Settings' buttons)
            if self.command != "POST":
                raise ApiError(405, "POST only")
            if not mirror.on:
                raise ApiError(409, "Pay Back on Tidal is off. Turn it on in StormAmp's Settings › Services first.")
            if p.endswith("/resume"):
                was = mirror.resume()
                if was:
                    print("Pay Back on Tidal resumed (the tray)", flush=True)
                return self._send(200, {"ok": True, "resumed": was})
            mirror.show_window()
            return self._send(200, {"ok": True})
        v = q.get("v", [""])[0]
        return self._send(200, mirror.next(int(v) if v.isdigit() else None))

    def _api_thumb_playlist(self, p, q, m):
        # a playlist's poster: looked up and fetched as the person signed in, so Plex
        # only shows them their own playlists' (v= is the poster's version, for caching)
        pid, size = q["p"][0], q.get("s", ["120"])[0]
        if not pid.isdigit() or size not in ("60", "120", "240", "480", "1000"):   # (1000: Adjust Current Picture)
            raise ApiError(400, "Bad image request")
        px = self._pl(pid)                  # (one shared with them: its owner's)
        path = px.playlist(pid).get("thumb") or ""
        pm = re.fullmatch(r"/library/metadata/(\d+)/thumb/\d+|/playlists/(\d+)/composite/\d+", path)
        if not pm or (pm.group(1) or pm.group(2)) != pid:
            raise ApiError(404, "No poster")
        data, ctype = px.thumb(path, int(size), whole=size == "1000")   # (1000: the crop, all of the picture)
        return self._send(200, data, ctype, headers={"Cache-Control": "private, max-age=604800"})

    def _api_thumb_book(self, p, q, m):
        self._books_ok()
        size = q.get("s", ["120"])[0]
        if size not in ("60", "120", "240", "480"):
            raise ApiError(400, "Bad image request")
        data, ctype = books.cover(self.uid, q["a"][0][4:], int(size))
        return self._send(200, data, ctype, headers={"Cache-Control": "private, max-age=86400"})

    def _api_thumb(self, p, q, m):
        path, size = q.get("u", [""])[0], q.get("s", ["120"])[0]
        if q.get("a"):  # by album key, for the player (tracks don't carry a thumb path)
            alb = browser().albums.get(q["a"][0])
            if not alb or not alb.get("thumb"):
                raise ApiError(404, "No artwork")
            path = alb["thumb"]
        tm2 = re.fullmatch(r"/library/metadata/(\d+)/(thumb|art)/\d+", path)
        if not tm2 or size not in ("60", "120", "240", "480", "1000"):   # (1000: a poster's crop, Poster & Blurb)
            raise ApiError(400, "Bad image request")
        self._music(tm2.group(1))
        data, ctype = plex.thumb(path, int(size), whole=size == "1000")   # (1000: the crop, all of the picture)
        # the path carries Plex's version stamp, so a changed cover gets a new URL
        return self._send(200, data, ctype, headers={"Cache-Control": "private, max-age=604800"})

    def _api_player(self, p, q, m):
        pa = None if self._via_proxy() or not self.owner else plexamp_for(self._ip())
        return self._send(200, {"plexamp": pa.get("name") if pa else None})

    def _api_play(self, p, q, m):
        if self._via_proxy():
            raise ApiError(404, "Plexamp can only be started from the home network")
        return self._send(200, play_track(self._ip(), self._body().get("ratingKey")))

    def _api_activity(self, p, q, m):
        return self._send(200, {**activity_for(self.uid), "videosChanged": mv_changed(),
                                **({"aiNote": ai_helper.note()} if self.uid == OWNER else {})})

    def _api_guide(self, p, q, m):
        # (guide.html, the README as a searchable page: whoever's signed in, 2026-11-13)
        # ?doc= one of the other READMEs it links to (only these: GUIDE_DOCS; the installer keeps them)
        # ?picture= one of the pictures in them (docs/screenshots, by its name: only what guide_pictures lists)
        pics = guide_pictures()
        if "picture" in q:
            name = q["picture"][0]
            if name not in pics:
                raise ApiError(404, "The guide has no such picture")
            with open(os.path.join(GUIDE_PICS, name), "rb") as f:
                return self._send(200, f.read(), "image/png", headers={"Cache-Control": "private, max-age=3600"})
        doc = (q.get("doc", ["README.md"])[0] or "README.md")
        if doc not in GUIDE_DOCS:
            raise ApiError(404, "The guide has no such page")
        try:
            with open(os.path.join(HERE, *doc.split("/")), encoding="utf-8") as f:
                text = f.read()
        except OSError:
            raise ApiError(404, f"This StormAmp has no {doc}")
        return self._send(200, {"markdown": text, "doc": doc, "title": GUIDE_DOCS[doc], "version": VERSION,
                                "pictures": pics}, headers={"Cache-Control": "no-store"})

    def _api_dashboard(self, p, q, m):
        try:
            days = int(q.get("days", ["30"])[0])
        except ValueError:
            days = 30
        return self._send(200, dashboard_data(days))

    def _api_dashboard_services(self, p, q, m):
        return self._send(200, dashboard_services())

    def _api_books(self, p, q, m):
        return self._books_routes(p, q)

    def _api_people(self, p, q, m):
        # Settings › People: what each other person may do (GRANTS); and deleting someone's API keys at once
        if p == "/api/people/refresh":               # (ask plex.tv again: someone just shared with)
            plex_people(force=True)
            return self._send(200, people_grants())
        if p == "/api/people/apikeys/wipe":
            uid = str(self._body().get("id") or "")
            if not users.name(uid):
                raise ApiError(404, "That person hasn't signed in to StormAmp")
            n = auth.wipe_api_keys(uid)
            print(f"People: {person_name(uid)}'s {n} API key{'s' if n != 1 else ''} deleted", flush=True)
            return self._send(200, people_grants())
        if self.command == "POST":
            b = self._body()
            set_grants(b.get("id"), b.get("grants"))
        return self._send(200, people_grants())

    def _api_drops(self, p, q, m):
        # songs Plex dropped from their playlists by itself (playlistwatch.py): seen, cleared, or put back
        if not pw:
            raise ApiError(503, "Not ready yet")
        b = self._body()
        if p == "/api/drops/seen":
            pw.seen(self.uid)
        elif p == "/api/drops/clear":
            pw.clear(self.uid, str(b["id"]) if b.get("id") else None)
        elif p == "/api/drops/putback":
            d = pw.get(self.uid, str(b.get("id") or ""))
            if not d or d["state"] not in ("new", "seen"):
                raise ApiError(404, "That one's already dealt with")
            svc_name = brought_back(d["pid"], self.uid)
            if svc_name:
                # (its next sync would take the song out again, with the drop already closed: audit 4 Dec)
                raise ApiError(409, f"That playlist is brought back from {svc_name}, which decides what's in it: add the song there instead")
            rk = d.get("match") or pw_find(d["song"])
            if not rk:
                raise ApiError(409, "That song isn't in the library now, so it can't go back yet")
            rk = str(rk)
            px = self.px
            items = px.playlist_items(d["pid"])
            if rk in {str(t["ratingKey"]) for t in items}:
                pw.put_back_done(self.uid, d["id"], rk)          # (it's there already: put back by hand)
                return self._send(200, {"ok": True, "already": True, "drops": drops_for(self.uid)})
            keys = [str(t["ratingKey"]) for t in items]
            at = keys.index(d["after"]) + 1 if d.get("after") in keys else min(d.get("pos") or 0, len(keys))
            desired = [{"itemId": t["itemId"], "ratingKey": t["ratingKey"]} for t in items]
            desired.insert(at, {"ratingKey": rk})
            PL_SONGS.pop(str(d["pid"]), None)
            r = apply_changes({"playlistId": d["pid"], "title": px.playlist(d["pid"])["title"], "desired": desired,
                               "expected": [t["itemId"] for t in items], "removeHidden": []},
                              px, snapshot_dir(self.uid), name_cap=_name_cap(d["pid"], self.uid))
            pw.put_back_done(self.uid, d["id"], rk)
            print(f"Playlist watch: put {d['song']['title']!r} back in {d['playlist']!r} for {self.uid}", flush=True)
            return self._send(200, {"ok": True, "verified": r.get("verified"), "drops": drops_for(self.uid)})
        else:
            raise ApiError(404, "Not found")
        return self._send(200, {"ok": True, "drops": drops_for(self.uid)})

    def _api_follow(self, p, q, m):
        # following artists: their new releases on Tidal and YouTube Music (follows.py), for anyone who may
        # browse Tidal or search YouTube Music (2026-12-09: one Follow for both, Tidal's first)
        if not (may(self.uid, "tidal.search") or may(self.uid, "ytm.search")):
            raise ApiError(403, "The owner hasn't let you search Tidal or YouTube Music")
        post = self.command == "POST"
        try:
            if p == "/api/follow" and not post:
                return self._send(200, follow_info(self.uid))
            if p == "/api/follow" and post:
                # (id "ytm": by name on YouTube Music, for one Tidal hasn't got or someone who may not browse Tidal)
                b = self._body()
                aid, on = b.get("id"), b.get("on")
                if aid == "ytm":
                    aid = followsmod.ytm_id(b.get("name")) if isinstance(b.get("name"), str) else None
                if isinstance(aid, str) and aid.startswith("y:"):
                    if on is True and not may(self.uid, "ytm.search"):
                        raise ApiError(403, "The owner hasn't let you search YouTube Music")
                elif on is True and not may(self.uid, "tidal.search"):
                    raise ApiError(403, "The owner hasn't let you search Tidal")
                # (from their YouTube Music page: "home" says which of the name they are)
                aid = fol.follow(self.uid, aid, b.get("name"), on, b.get("home"))["id"]
                return self._send(200, {**follow_info(self.uid), "id": aid})
            if p == "/api/follow/seen" and post:
                rid = self._body().get("id")
                fol.seen(self.uid, str(rid) if rid else None)
                return self._send(200, follow_info(self.uid))
            if p == "/api/follow/told" and post:
                # (the page's new-releases toast dismissed: not toasted again, on any device of theirs)
                ids = self._body().get("ids")
                fol.told(self.uid, [str(i) for i in ids] if isinstance(ids, list) else ids)
                return self._send(200, follow_info(self.uid))
            if p == "/api/follow/services" and post:
                # (Settings › New Releases: which services tell them, and which comes first - follows.py, 2026-12-18)
                b = self._body()
                fol.set_services(self.uid, b.get("order"), b.get("on"))
                return self._send(200, follow_info(self.uid))
            if p == "/api/follow/forget" and post:
                fol.forget(self.uid, str(self._body().get("id") or ""))
                return self._send(200, follow_info(self.uid))
        except ValueError as e:
            raise ApiError(400, str(e))
        raise ApiError(404, "Not found")

    def _api_ytmfind(self, p, q, m):
        # YouTube Music's results in the library's search, and an album's songs (2026-11-28)
        if not may(self.uid, "ytm.search"):
            raise ApiError(403, "The owner hasn't let you search YouTube Music")
        try:
            if p == "/api/ytmfind" and self.command == "GET":
                d = ytm_find_marked(_ytm_find.search(q.get("q", [""])[0]), self.owner)
                if d.get("videos"):             # (a copy: the search's answer is kept, unmarked)
                    d = {**d, "videos": ytv_marked([dict(v) for v in d["videos"]])["videos"]}
                if d.get("artists"):
                    d = {**d, "artists": ytm_artists_marked(d["artists"])}
                return self._send(200, d)
            # music videos (16 Dec 2026): all of a library artist's, all of an artist's by name, a library song's
            mv = re.fullmatch(r"/api/ytmfind/videos/artist/(\d{1,15})", p)
            if mv and self.command == "GET":
                art = browser().artist_by_key.get(mv.group(1))
                if not art:
                    raise ApiError(404, "That artist isn't in the library")
                return self._send(200, ytv_artist(art["title"], art["title"], mv.group(1)))
            # (their YouTube Music page, 30 Dec 2026: that very artist's, known by their page's id)
            mch = re.fullmatch(r"/api/ytmfind/videos/channel/(UC[A-Za-z0-9_-]{22})", p)
            if mch and self.command == "GET":
                name = q.get("n", [""])[0].strip() or (_ytm_find.profile(mch.group(1)) or {}).get("name") or ""
                if not name:
                    raise ApiError(400, "Expected the artist's name")
                return self._send(200, ytv_artist(name, None, None, mch.group(1)))
            if p == "/api/ytmfind/videos/name" and self.command == "GET":
                name = q.get("n", [""])[0].strip()
                if not name:
                    raise ApiError(400, "Expected the artist's name")
                return self._send(200, ytv_artist(name, mv_artist_name(name) if _artist_rk(name) else None))
            if p == "/api/ytmfind/videos/song" and self.command == "GET":
                return self._send(200, ytv_song(q.get("a", [""])[0], q.get("t", [""])[0]))
            mt = re.fullmatch(r"/api/ytmfind/videos/track/(\d{1,15})", p)
            if mt and self.command == "GET":
                return self._send(200, ytv_track(mt.group(1)))
            ma = re.fullmatch(r"/api/ytmfind/artist/(\d{1,15})", p)
            if ma and self.command == "GET":       # (a library artist's page: what YouTube Music has of theirs)
                art = browser().artist_by_key.get(ma.group(1))
                if not art:
                    raise ApiError(404, "That artist isn't in the library")
                return self._send(200, {"name": art["title"], **ytm_incomplete(ytm_find_marked(ytm_lib_artist(ma.group(1), art["title"]), self.owner))})
            # (an artist's own page there, and only their music searched: 2026-12-27)
            mc = re.fullmatch(r"/api/ytmfind/channel/(UC[A-Za-z0-9_-]{22})(/find)?", p)
            if mc and self.command == "GET":
                return self._send(200, ytm_within(mc.group(1), q.get("q", [""])[0], self.owner) if mc.group(2)
                                  else ytm_profile(mc.group(1), self.owner))
            mm = re.fullmatch(r"/api/ytmfind/album/(MPREb_[A-Za-z0-9_-]{6,40})", p)
            if mm and self.command == "GET":
                return self._send(200, ytm_find_marked(_ytm_find.album(mm.group(1)), self.owner))
        except ytmfind.FindError as e:
            raise ApiError(e.status, str(e))
        raise ApiError(404, "Not found")

    def _api_ytdl(self, p, q, m):
        # downloading YouTube Music's songs with yt-dlp (ytdl.py): who may, as allowed in Settings › People;
        # installing yt-dlp, the format and the folder are the owner's
        post = self.command == "POST"
        if p in ("/api/ytdl/download", "/api/ytdl/states", "/api/ytdl/videos"):
            if not may(self.uid, "ytm.download"):
                raise ApiError(403, "The owner hasn't let you download from YouTube Music")
        else:
            self._owner_only()
        try:
            if p == "/api/ytdl" and not post:
                return self._send(200, ytdl_status())
            if p == "/api/ytdl/settings" and post:
                ytdl_save(self._body())
                return self._send(200, ytdl_status())
            if p == "/api/ytdl/login" and post:           # (the spare account: ytdl_login_save)
                b = self._body()
                if not isinstance(b, dict):
                    raise ApiError(400, "Expected the sign-in")
                # (as a YouTube Music sign-in for uploads: never in the clear over a network)
                if b.get("forget") is not True and not (self._https() or self._here() or self._plain_http_ok()):
                    raise ApiError(400, "Open StormAmp at its https address to hand over a sign-in: on the plain http "
                                        "address it would cross your network in the open")
                ytdl_login_save(b)
                return self._send(200, ytdl_status())
            if p == "/api/ytdl/install" and post:
                ytdl_install(str(self._body().get("which") or ""))
                return self._send(200, ytdl_status())
            if p == "/api/ytdl/update" and post:
                said = _ytdl_tools.update(ytdl_settings()["channel"])
                _ytdl_vers.clear()
                return self._send(200, {**ytdl_status(), "said": said})
            if p == "/api/ytdl/download" and post:
                b = self._body()
                songs = b.get("songs")
                if b.get("album"):
                    songs = _ytm_find.album(str(b["album"]))["tracks"]
                if not self.owner:
                    print(f"YouTube Music downloads: {user_info(self.uid)['name']} asked for {len(songs or [])}", flush=True)
                return self._send(200, ytdl_job().request(songs, again=b.get("again") is True, by=self.uid))
            if p == "/api/ytdl/videos" and post:          # (music videos: ytvideo.py)
                b = self._body()
                vids = b.get("videos")
                if not self.owner:
                    print(f"YouTube Music videos: {user_info(self.uid)['name']} asked for {len(vids or []) if isinstance(vids, list) else 0}", flush=True)
                return self._send(200, ytv_job().request(vids, by=self.uid, batch=b.get("batch"), again=b.get("again") is True))
            if p == "/api/ytdl/states" and post:
                b = self._body()
                ids = b.get("ids")
                if not isinstance(ids, list) or len(ids) > 500:
                    raise ApiError(400, "Expected the songs' ids (500 at most)")
                return self._send(200, (ytv_job() if b.get("videos") is True else ytdl_job()).states_for(ids))
        except ytdl.DownloadError as e:
            raise ApiError(e.status, str(e))
        except ytmfind.FindError as e:
            raise ApiError(e.status, str(e))
        raise ApiError(404, "Not found")

    def _rip_body(self, limit):
        """A ripped track the app sends (a FLAC), written to a file of its own in RIP_WORK a piece at a time: its path.
        The length must be said, and no more than it is ever read."""
        raw = (self.headers.get("Content-Length") or "").strip()
        if self.headers.get("Transfer-Encoding") or not (raw.isascii() and raw.isdigit()) or len(raw) > 12:
            self.close_connection = True
            raise ApiError(411, "Content-Length is needed")
        n = int(raw)
        if not 0 < n <= limit:
            self.close_connection = True
            raise ApiError(413, "That track is too big to be a CD's")
        self._body_read = b""
        os.makedirs(RIP_WORK, exist_ok=True)
        fd, path = tempfile.mkstemp(prefix="rip-", suffix=".flac", dir=RIP_WORK)
        ok = False
        try:
            with os.fdopen(fd, "wb") as f:
                self.connection.settimeout(self.BODY_WAIT)
                left = n
                while left > 0:
                    chunk = self.rfile.read(min(256 * 1024, left))
                    if not chunk:
                        break
                    left -= len(chunk)
                    f.write(chunk)
            if left:
                self.close_connection = True
                raise ApiError(400, "The track was cut short")
            with open(path, "rb") as f:
                if f.read(4) != b"fLaC":
                    raise ApiError(400, "That isn't a FLAC")
            ok = True
            return path
        finally:
            try:
                self.connection.settimeout(None)
            except OSError:
                pass
            if not ok:
                try:
                    os.remove(path)
                except OSError:
                    pass

    def _rip_let_go(self):
        """(audit 18 Dec) A track refused before it was read (no leave to rip there, details that make no place, a
        music folder out of reach): what the app is sending is read and dropped first, as _drain does for a small
        body and _api_lent_put for a song that's here already - otherwise the connection closes on hundreds of MB
        unread, Windows resets it, and the app can lose the answer that says why. Only for someone allowed to rip,
        only a length a track may have, and for RIP_LET_GO seconds at most (then it closes as before)."""
        raw = (self.headers.get("Content-Length") or "").strip()
        if getattr(self, "_body_read", None) is not None or self.headers.get("Transfer-Encoding") \
                or not (raw.isascii() and raw.isdigit()) or len(raw) > 12 or int(raw) > ripcd.TRACK_LIMIT:
            return
        self._body_read = b""
        left, until = int(raw), time.time() + RIP_LET_GO
        try:
            self.connection.settimeout(15)
            while left > 0 and time.time() < until:
                chunk = self.rfile.read(min(256 * 1024, left))
                if not chunk:
                    break
                left -= len(chunk)
        except OSError:
            pass
        finally:
            try:
                self.connection.settimeout(None)
            except OSError:
                pass
        if left:
            self.close_connection = True

    def _api_rip(self, p, q, m):
        # ripping CDs in the Windows app (ripcd.py): who may, as allowed in Settings › People (rip, then rip.library
        # and rip.folder for where to); the owner always
        g = grants_of(self.uid)
        if "rip" not in g or not ({"rip.library", "rip.folder"} & g):
            raise ApiError(403, "The owner hasn't let you rip CDs")
        post = self.command == "POST"
        one = lambda k: (q.get(k) or [""])[0]
        try:
            if p == "/api/rip" and not post:
                return self._send(200, {"formats": [{"key": k, "label": v[0]} for k, v in ripcd.FORMATS.items()],
                                        "ffmpeg": bool(mvmove.tool("ffmpeg")), "library": "rip.library" in g, "folder": "rip.folder" in g,
                                        "folders": rip_folders(self.owner) if "rip.library" in g else []})
            if p == "/api/rip/lookup" and post:
                b = self._body()
                return self._send(200, ripcd.lookup(b.get("toc")))
            if p == "/api/rip/search" and post:         # (28 Dec 2026: what's like these words, closest first)
                b, n = self._body(), None
                if isinstance(b.get("tracks"), int) and 1 <= b["tracks"] <= 99:
                    n = int(b["tracks"])
                return self._send(200, {"matches": ripcd.close_matches(str(b.get("artist") or "")[:200], str(b.get("album") or "")[:200], n)})
            if p == "/api/rip/release" and post:        # (...and the one picked, with its tracks)
                b = self._body()
                return self._send(200, {"release": ripcd.release(b.get("id"), b.get("toc"))})
            if p == "/api/rip/tracks" and post:         # (28 Dec 2026: one track by itself, for a mixtape)
                b = self._body()
                n = b.get("secs")
                n = float(n) if isinstance(n, (int, float)) and not isinstance(n, bool) and 0 < n < 6000 else None
                return self._send(200, {"matches": ripcd.track_matches(str(b.get("title") or "")[:200], str(b.get("artist") or "")[:200], n)})
            if p == "/api/rip/name" and post:           # (...or by its sound: a few seconds of it, as Identify Song's)
                try:
                    found, silent = self._recog_name(recog.name_cd)
                except recog.RecogniseError as e:       # (wait: the page asks again by itself in that many seconds)
                    return self._send(e.status, {"error": str(e), "wait": e.wait})
                return self._send(200, {"match": {k: found[k] for k in ("title", "artist", "album", "year", "sure", "speed")} if found else None, "silent": silent})
            if p == "/api/rip/accuraterip" and not post:
                n = one("tracks")
                return self._send(200, rip_accuraterip(int(n) if n.isdigit() and len(n) < 3 else -1, one("id1"), one("id2"), one("cddb")))
            if p == "/api/rip/offset" and not post:
                return self._send(200, ripcd.drive_offset(one("model")[:120], os.path.join(DATA, "accuraterip-drives.json")))
            if p == "/api/rip/owned" and post:
                b = self._body()
                return self._send(200, {"owned": rip_owned(b.get("artist"), b.get("album"))})
            if p == "/api/rip/there" and post:          # (28 Dec 2026: ripped before? asked about before anything's read)
                if "rip.library" not in g:
                    raise ApiError(403, "The owner hasn't let you rip into the library")
                b = self._body()
                ts = b.get("tracks")
                if not isinstance(ts, list) or not 0 < len(ts) < 100 or not all(isinstance(t, dict) for t in ts) or not isinstance(b.get("album"), dict):
                    raise ApiError(400, "Expected the album and its tracks")
                root = rip_root(b.get("folder"))
                got = ripcd.there(root, [ripcd.meta_of(json.dumps({**b["album"], "number": t.get("number"), "title": t.get("title")})) for t in ts])
                return self._send(200, {**got, "replace": bool(self.owner)})
            if p == "/api/rip/ripped" and not post:     # (...and by the disc itself, as it's put in: whatever it was called)
                if "rip.library" not in g:
                    raise ApiError(403, "The owner hasn't let you rip into the library")
                fs = music_folders()
                return self._send(200, {"places": ripcd.ripped(RIP_DISCS, one("discid")[:40], [{**f, "path": fs[f["id"]]["path"]} for f in rip_folders(self.owner)])})
            if p == "/api/rip/cover" and post:
                return self._send(200, {"own": rip_own_add(self.uid, self._body().get("data"))})
            if p == "/api/rip/cover" and not post:
                got = rip_own_get(self.uid, one("own")) if one("own") else rip_cover(one("release"), one("group"))
                if not got:
                    kept = _rip_covers.get((one("release"), one("group"))) if not one("own") else None
                    if kept and kept[1] is not None:        # (not "none": the Cover Art Archive couldn't be asked)
                        raise ApiError(503, "The Cover Art Archive couldn't be reached")
                    raise ApiError(404, "No cover for that one")
                return self._send(200, got[0], got[1], headers={"Cache-Control": "private, max-age=86400"})
            if p == "/api/rip/track" and post:
                if "rip.library" not in g:
                    self._rip_let_go()
                    raise ApiError(403, "The owner hasn't let you rip into the library")
                try:
                    meta = ripcd.meta_of(one("meta"))
                    root = rip_root(int(one("folder")) if one("folder").isdigit() else -1)
                    dest = ripcd.place(root, meta)
                    over = rip_put_of(self.uid, one("replace"), dest) if one("replace") else None
                    old = []
                    if one("clash") == "replace" and not over:      # (Replace Files: the owner only, as deleting is)
                        if not self.owner:
                            raise ripcd.RipError("Only the owner can replace files in the library", 403)
                        over, old = ripcd.stamp(dest), [f for f in ripcd.same_name(dest) if os.path.normcase(f) != os.path.normcase(dest)]
                except (ripcd.RipError, ytdl.DownloadError):
                    self._rip_let_go()      # (refused before the track was read: audit 18 Dec)
                    raise
                src = self._rip_body(ripcd.TRACK_LIMIT)
                try:
                    tags = ripcd.flac_tags(src)
                    ripcd.convert(mvmove.tool("ffmpeg"), src, dest, meta["format"], over=over)
                finally:
                    try:
                        os.remove(src)
                    except OSError:
                        pass
                note = ""
                for f in old:                   # (the same track in another format, once the new one's in its place)
                    try:
                        os.remove(f)
                    except OSError:
                        note = f"The old {os.path.splitext(f)[1][1:].upper()} file couldn't be removed"
                try:
                    ripcd.remember(RIP_DISCS, tags, meta, root, dest, own=bool(one("own")))
                except OSError as e:            # (the track's in; only the remembering was missed)
                    print(f"Rip CD: the disc couldn't be remembered ({type(e).__name__})", flush=True)
                if one("own"):
                    ripcd.keep_cover(os.path.dirname(dest), (rip_own_get(self.uid, one("own")) or (None,))[0])
                elif one("release") or one("group"):
                    ripcd.keep_cover(os.path.dirname(dest), (rip_cover(one("release"), one("group")) or (None,))[0])
                if one("scan") == "1":
                    try:
                        ytdl_refresh(dest)
                    except (PlexError, ApiError, OSError) as e:
                        print(f"Rip CD: Plex wasn't asked to look ({type(e).__name__})", flush=True)
                print(f"Rip CD: {user_info(self.uid)['name']} {'replaced a track in' if over else 'ripped a track into'} the library ({ripcd.FORMATS[meta['format']][0]})", flush=True)
                return self._send(200, {"ok": True, "name": os.path.relpath(dest, root), "put": rip_put_add(self.uid, dest), "note": note})
            if p == "/api/rip/convert" and post:
                if "rip.folder" not in g:
                    self._rip_let_go()
                    raise ApiError(403, "The owner hasn't let you rip into a folder")
                fmt = one("format")
                if fmt not in ripcd.FORMATS or fmt == "flac":
                    self._rip_let_go()
                    raise ApiError(400, "That isn't a format StormAmp makes")
                src = self._rip_body(ripcd.TRACK_LIMIT)
                out = src[:-5] + "." + ripcd.FORMATS[fmt][1]
                try:
                    ripcd.convert(mvmove.tool("ffmpeg"), src, out, fmt)
                    return self._send_file(out, mimetypes.guess_type(out)[0] or "application/octet-stream", {"Cache-Control": "no-store"})
                finally:
                    for f in (src, out):
                        try:
                            os.remove(f)
                        except OSError:
                            pass
        except ripcd.RipError as e:
            raise ApiError(e.status, str(e))
        except ytdl.DownloadError as e:
            raise ApiError(e.status, str(e))
        except infoproviders.LookupError_ as e:
            raise ApiError(e.status, str(e))
        except (ConnectionError, TimeoutError):
            raise                           # (the app hung up or stopped sending: _route's, nothing to say)
        except OSError as e:
            # (audit 18 Dec: the music folder full, gone or refusing - told plainly, no folder of the server's in it;
            # the log has the whole of it. Before, a raw "PermissionError: [WinError 32] ...path..." for the owner)
            traceback.print_exc()
            raise ApiError(500, ytdl.plain_error(e)) from None
        raise ApiError(404, "Not found")

    def _api_tidarr(self, p, q, m):
        post = self.command == "POST"
        # (who may: the owner, or as allowed in Settings › People; setting up and the
        # music video folder's upkeep are the owner's)
        need = ("tidal.download" if p in ("/api/tidarr/download", "/api/tidarr/match", "/api/tidarr/artistdl") or p.startswith("/api/tidarr/videos/artist/")
                or p.startswith("/api/tidarr/videos/track/") or p.startswith("/api/tidarr/videos/tidal/") or p == "/api/tidarr/states"
                else "tidal.search" if p == "/api/tidarr/search"
                else "tidal.play" if p.startswith("/api/tidarr/play/")
                else "tidal.search" if p in ("/api/tidarr/artist", "/api/tidarr/album", "/api/tidarr/artistfind") or p.startswith("/api/tidarr/libartist/")
                else None)
        if need is None:
            self._owner_only()
        elif not may(self.uid, need):
            raise ApiError(403, "The owner hasn't let you do that with Tidal")
        if p == "/api/tidarr" and not post:
            return self._send(200, tidarr_status())
        if p == "/api/tidarr/setup" and post:
            tidarr_setup(self._body())
            return self._send(200, tidarr_status())
        if p == "/api/tidarr/forget" and post:
            auth.save_setting("tidarr", None)
            return self._send(200, tidarr_status())
        if p == "/api/tidarr/scan" and post:          # (Find On Network: the owner's, as setting up is - need is None)
            return self._send(200, tidarr_scan())
        if p == "/api/tidarr/download" and post:
            b = self._body()
            items = b.get("items")
            if not self.owner:
                print(f"Tidarr: {user_info(self.uid)['name']} asked for {len(items or [])} download(s)", flush=True)
            r = tidarr_download(items, force=b.get("again") is True, by=self.uid, relook=True)
            if r["repeats"]:
                print(f"Tidarr: {user_info(self.uid)['name']}'s {len(r['repeats'])} downloaded before, left out", flush=True)
            # (who asked: kept by tidarr_download, for what it sent - not for one already waiting: audit 2026-12-11)
            return self._send(200, r)
        if p == "/api/tidarr/artistdl" and post:      # (an artist's releases, from their page: tidal_artist_dl)
            return self._send(200, tidal_artist_dl(self._body(), self.uid))
        if p == "/api/tidarr/match" and post:          # (a song from elsewhere, to download: tidal_match)
            return self._send(200, tidal_match(self._body()))
        if p == "/api/tidarr/search" and not post:
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).get("q", [""])[0].strip()
            if len(q) < 2:
                raise ApiError(400, "Type at least 2 characters")
            return self._send(200, tidal_for_person(tidal_find(q), self.owner))
        pm = re.fullmatch(r"/api/tidarr/play/([0-9]{1,15})", p)
        if pm and not post:
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            return self._tidarr_play(pm.group(1), q.get("check") == ["1"])
        if p in ("/api/tidarr/artist", "/api/tidarr/album") and not post:
            aid = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).get("id", [""])[0]
            if not re.fullmatch(r"[0-9]{1,15}", aid):
                raise ApiError(400, "Not a Tidal id")
            d = tidal_for_person((tidal_artist if p.endswith("artist") else tidal_album)(aid), self.owner)
            if p.endswith("artist"):
                d = {**d, "following": fol.following(self.uid, aid)}
            return self._send(200, d)
        if p == "/api/tidarr/artistfind" and not post:     # (a Tidal artist's page: only their music searched)
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            aid, words = q.get("id", [""])[0], q.get("q", [""])[0].strip()[:200]
            if not re.fullmatch(r"[0-9]{1,15}", aid):
                raise ApiError(400, "Not a Tidal id")
            if len(words) < 2:
                raise ApiError(400, "Type at least 2 characters")
            return self._send(200, tidal_for_person(tidal_find_in(aid, words), self.owner))
        la = re.fullmatch(r"/api/tidarr/libartist/(\d{1,15})", p)
        if la and not post:                 # (a library artist's page: what Tidal has that it hasn't)
            return self._send(200, tidal_lib_artist(la.group(1), self.uid))
        if p == "/api/tidarr/states" and post:
            return self._send(200, tidarr_states(self._body().get("ids")))
        vm = re.fullmatch(r"/api/tidarr/videos/(artist|track)/(\d+)", p)
        if vm and not post:
            fn = tidal_videos_artist if vm.group(1) == "artist" else tidal_videos_track
            return self._send(200, fn(self.px, vm.group(2)))
        vt = re.fullmatch(r"/api/tidarr/videos/tidal/(\d{1,15})", p)
        if vt and not post:                 # (a Tidal artist the library hasn't got: their own page's Download All Videos)
            return self._send(200, tidal_videos_tidal(vt.group(1)))
        if p == "/api/tidarr/videos/status" and not post:
            return self._send(200, mv_status())
        if p == "/api/tidarr/videos/scan" and post:
            mv_scan_start()
            return self._send(202, mv_status())
        if p == "/api/tidarr/videos/nfo":
            try:
                if post:
                    return self._send(200, mover().write_nfos(self._body().get("paths")))
                return self._send(200, {"wanted": mover().nfo_wanted()})
            except mvmove.MoveError as e:
                raise ApiError(400, str(e))
        if p == "/api/tidarr/atmos" and not post:
            tidarr_atmos(fresh=True)
            return self._send(200, {**atmos_status(), "tidarr": _tdr_atmos["filter"]})
        if p == "/api/tidarr/atmos" and post:
            b = self._body()
            if "on" in b:
                auth.save_setting("atmosStereo", bool(b.get("on")))
            if "loud" in b:
                if b["loud"] not in atmosconv.LOUD_MODES:
                    raise ApiError(400, "Louder must be off, peak or match")
                auth.save_setting("atmosLoud", b["loud"])
            return self._send(200, atmos_status())
        if p == "/api/tidarr/atmos/putback" and post:
            atmos_put_back(self._body().get("held"))
            return self._send(200, atmos_status())
        if p == "/api/tidarr/atmos/run" and post:
            atmos_run_start()
            return self._send(202, atmos_status())
        if p == "/api/tidarr/videos/move" and post:
            return self._send(200, mv_move(self._body().get("paths")))
        raise ApiError(404, "Not found")

    def _api_service(self, p, q, m):
        svc = m
        return self._service_routes(svc, p[len(svc.key) + 5:])

    def _api_apply(self, p, q, m):
        b = self._body()
        pid = str(b.get("playlistId") or "")
        PL_SONGS.pop(pid, None)                  # (Add to Playlist's ticks: read again next time)
        if pid and shares.mode(pid, self.uid):
            # one shared with them to change: its songs, as its owner (its name stays theirs, unless
            # full rights), the backup first in its owner's folder
            owner = shares.owner(pid)
            px = self._pl(pid, write=True)
            if shares.mode(pid, self.uid) != "full" or not str(b.get("title") or "").strip():
                b["title"] = px.playlist(pid)["title"]
            _apply_expected(b)
            r = apply_changes(b, px, snapshot_dir(owner), name_cap=_name_cap(pid, owner))
            print(f"Shared playlists: {user_info(self.uid)['name']} changed {user_info(owner)['name']}'s {b['title']!r}", flush=True)
            return self._send(200, {**r, "snapshot": shown_path(r.get("snapshot"), self.uid)})
        _apply_expected(b)
        r = apply_changes(b, self.px, snapshot_dir(self.uid), name_cap=_name_cap(pid, self.uid))
        return self._send(200, {**r, "snapshot": shown_path(r.get("snapshot"), self.uid)})   # (L6)

    def _books_routes(self, p, q):
        """/api/books...: Audiobookshelf, as the person signed in (audiobooks.py)."""
        post = self.command == "POST"
        one = lambda k, d="": q.get(k, [d])[0]
        if not can_books(self.uid):                 # (Books is the owner's to allow: Settings › People)
            if p == "/api/books" and not post:
                return self._send(200, {"url": books_url(), "on": False, "user": "", "owner": False, "allowed": False})
            raise ApiError(403, "Books isn't turned on for you. Ask the server's owner.")
        if p == "/api/books" and not post:
            return self._send(200, {**books.status(self.uid), "owner": self.owner, "allowed": True,
                                    "audible": bool(libation_cfg()) and may(self.uid, "audible")})
        if p == "/api/books/setup" and post:
            self._owner_only()
            version = books_setup(self._body())
            return self._send(200, {**books.status(self.uid), "owner": True, "version": version})
        if p == "/api/books/forget" and post:
            self._owner_only()
            auth.save_setting("audiobookshelf", None)
            books.forget_all()
            return self._send(200, {**books.status(self.uid), "owner": True})
        if p == "/api/books/signin" and post:
            b = self._body()
            return self._send(200, {**books.signin(self.uid, b.get("username"), b.get("password")), "owner": self.owner})
        if p == "/api/books/signout" and post:
            books.signout(self.uid)
            return self._send(200, {**books.status(self.uid), "owner": self.owner})
        if p == "/api/books/home" and not post:
            return self._send(200, books.home(self.uid))
        lm = re.fullmatch(r"/api/books/library/([\w-]{1,64})", p)
        if lm and not post:
            pg = one("page", "0")
            return self._send(200, books.library(self.uid, lm.group(1), int(pg) if pg.isascii() and pg.isdigit() else 0,
                                                 one("sort", "title"), one("view", "books")))
        fm = re.fullmatch(r"/api/books/search/([\w-]{1,64})", p)
        if fm and not post:
            sq = one("q").strip()[:100]
            if len(sq) < 2:
                raise ApiError(400, "Type at least 2 characters")
            return self._send(200, books.search(self.uid, fm.group(1), sq))
        sm2 = re.fullmatch(r"/api/books/series/([\w-]{1,64})/([\w-]{1,64})", p)
        if sm2 and not post:
            return self._send(200, books.series(self.uid, sm2.group(1), sm2.group(2)))
        im = re.fullmatch(r"/api/books/item/([\w-]{1,64})", p)
        if im and not post:
            return self._send(200, {**books.item(self.uid, im.group(1)), "mine": im.group(1) in prefs.shelf(self.uid)})
        if p == "/api/books/shelf":
            # My books: each person's own picks from the shared library (prefs.json)
            if post:
                b = self._body()
                try:
                    ids = (prefs.shelf_set_many(self.uid, b.get("ids"), b.get("on")) if "ids" in b
                           else prefs.shelf_set(self.uid, b.get("id"), b.get("on")))
                except ValueError as e:
                    raise ApiError(400, str(e))
                return self._send(200, {"ids": ids})
            if one("ids") == "1":                   # (just which: the stars on the lists)
                return self._send(200, {"ids": prefs.shelf(self.uid)})
            return self._send(200, books.shelf(self.uid, prefs.shelf(self.uid)))
        nm = re.fullmatch(r"/api/books/near/([\w-]{1,64})", p)
        if nm and not post:
            return self._send(200, books.near(self.uid, nm.group(1)))
        eb = re.fullmatch(r"/api/books/ebook/([\w-]{1,64})", p)
        if eb and not post:
            return self._ebook_stream(eb.group(1), one("dl") == "1")
        ep = re.fullmatch(r"/api/books/ebookplace/([\w-]{1,64})", p)
        if ep and post:
            b = self._body()
            when = _when(b.get("when"))
            try:
                return self._send(200, books.ebook_place(self.uid, ep.group(1), b.get("at"), b.get("progress"), when))
            except audiobooks.BooksError as e:
                if when is None:
                    raise
                # (kept with no connection, and couldn't go now: as for a listening place, /api/timeline)
                raise ApiError(400 if e.status in (400, 404) else 503, str(e)) from None
        sc = re.fullmatch(r"/api/books/scan/([\w-]{1,64})", p)
        if sc:
            if post:
                return self._send(200, books.scan(self.uid, sc.group(1)))
            return self._send(200, {"scanning": books.scanning(self.uid, sc.group(1))})
        fm2 = re.fullmatch(r"/api/books/finished/([\w-]{1,64})", p)
        if fm2 and post:
            return self._send(200, books.finish(self.uid, fm2.group(1), bool(self._body().get("finished"))))
        # read-along text (readalong.py): how a book's stands, for anyone; making it, the owner's
        # and those they've let (readalong_by); stopping, theirs for what they asked for
        ra = re.fullmatch(r"/api/books/readalong/([\w-]{1,64})", p)
        def ra_view(st):
            # (who asked isn't said, only whether it was them)
            can = can_readalong(self.uid)
            mine = st.pop("by", None) == self.uid
            return {**st, "owner": self.owner, "can": can, "mine": mine,
                    "setUp": bool(transcriber_cfg()) if can else None}
        if ra and not post:
            # (2026-11-20: only for a book they can see in Audiobookshelf now. The text is kept here, so
            # Audiobookshelf never got to say no: anyone with Books on who knew a book's id could ask)
            books.has_file(self.uid, ra.group(1))
            st = reading.status(ra.group(1))
            if st["state"] == "none" and reading.adopt(self.uid, ra.group(1)):   # (re-added in Audiobookshelf)
                st = reading.status(ra.group(1))
            if st["state"] in ("done", "partial"):
                # (only said to be there when it's for the book's files as Audiobookshelf has them now: moved to
                # them if they'd got new ids; text for other files isn't this book's, so there's none)
                chk = reading.check(self.uid, ra.group(1))
                if chk == "moved":
                    st = reading.status(ra.group(1))
                elif chk == "mismatch":
                    st.update(state="none", done=0, progress=0.0, ebook=None, stale=True)
                st["checked"] = chk != "unknown"
            if st["state"] in ("done", "partial") and not (st.get("ebook") or {}).get("state"):
                reading.ensure_ebook(self.uid, ra.group(1))     # (one made before ebooks: lined up now)
                st["ebook"] = reading.ebook_info(ra.group(1))
            return self._send(200, ra_view(st))
        if ra and post:
            iid, do = ra.group(1), self._body().get("do")
            if do == "start":
                if not can_readalong(self.uid):
                    raise ApiError(403, "Only the owner, and people they choose, can make read-along text")
                reading.start(self.uid, iid)
            elif do == "stop":
                if not self.owner and reading.asked_by(iid) != self.uid:
                    raise ApiError(403, "Only whoever asked for it, or the owner, can stop it")
                reading.stop(iid)
            elif do == "remove":
                self._owner_only()
                reading.remove(iid)
            else:
                raise ApiError(400, "Start, stop or remove")
            return self._send(200, ra_view(reading.status(iid)))
        tm = re.fullmatch(r"/api/books/text/abs-(\d{1,24})-([\w-]{1,64})", p)
        if tm and not post:
            try:                                # (their book, and one of its files: as its audio would be)
                theirs = books.has_file(self.uid, tm.group(2), tm.group(1))
            except audiobooks.BooksError as e:
                if e.status not in (400, 403, 404):
                    raise
                theirs = False
            t = theirs and reading.text(tm.group(2), tm.group(1), self.uid, one("w"))
            if not t:
                raise ApiError(404, "No read-along text for this book")
            return self._send(200, t)
        if p.startswith("/api/books/audible") and not may(self.uid, "audible"):
            raise ApiError(403, "Audible isn't turned on for you. Ask the server's owner.")
        if p == "/api/books/audible":
            # Audible, through Libation (audible.py): linking their own account, their books
            if post:
                self._owner_only()
                b = self._body()
                if b.get("forget"):
                    auth.save_setting("libation", None)
                else:
                    libation_setup(b)
            out = aud.view(self.uid, self.owner)
            if self.owner:
                out["helper"] = libation_status() if post or one("helper") == "1" else None
                out["links"] = aud.links_view(lambda u: user_info(u)["name"])
                out["unclaimed"] = aud.unclaimed()
                # (who an account Libation has could be linked to: Books allowed, nothing linked yet)
                out["people"] = [{"uid": u["id"], "name": u["name"]}
                                 for u in [user_info(OWNER)] + users.people()
                                 if may(u["id"], "audible") and not aud.link_of(u["id"])]
            return self._send(200, out)
        if p == "/api/books/audible/link" and post:
            b = self._body()
            do = b.get("do")
            if do == "start":
                return self._send(200, aud.link_start(self.uid, self.owner, b.get("account"), b.get("locale")))
            if do == "finish":
                return self._send(200, aud.link_finish(self.uid, b.get("id"), b.get("url")))
            if do == "cancel":
                return self._send(200, aud.link_cancel(self.uid, b.get("id")))
            if do == "assign":                      # (the owner: an account Libation has, to someone)
                self._owner_only()
                who = b.get("uid")
                if not isinstance(who, str) or not (who == OWNER or users.name(who)):
                    raise ApiError(404, "That person hasn't signed in to StormAmp")
                if not may(who, "audible"):
                    raise ApiError(409, "They need Audible first (Settings › People)")
                return self._send(200, aud.assign(who, b.get("account")))
            raise ApiError(400, "Expected do: start, finish, cancel or assign")
        if p == "/api/books/audible/check" and post:
            if self._body().get("all") is True:     # (the owner: everyone's)
                self._owner_only()
                return self._send(200, aud.check_all())
            return self._send(200, aud.check(self.uid))
        if p == "/api/books/audible/unlink" and post:
            who = self._body().get("uid") or self.uid
            if who != self.uid:
                self._owner_only()              # (the owner may unlink anyone)
            return self._send(200, aud.unlink(who))
        if p == "/api/books/transcriber":
            self._owner_only()
            if post:
                b = self._body()
                if "allow" in b:
                    readalong_allow(b["allow"])
                elif b.get("forget"):
                    auth.save_setting("transcriber", None)
                else:
                    transcriber_setup(b)
            return self._send(200, {**transcriber_status(), "allowed": readalong_by(), "people": users.people()})
        raise ApiError(404, "Not found")

    EBOOK_TYPES = {"epub": "application/epub+zip", "pdf": "application/pdf"}

    def _ebook_stream(self, iid, download=False):
        """A book's ebook file from Audiobookshelf, as the person reading. Only EPUB and PDF are
        shown as themselves (the reader, the browser's PDF viewer); anything else, and a
        download, comes as a file to save. Never as a page."""
        rng = self.headers.get("Range")
        with books.open_ebook(self.uid, iid, rng) as r:
            name = ""
            m = re.search(r"filename\*?=(?:UTF-8'')?\"?([^\";]+)", r.headers.get("Content-Disposition") or "")
            if m:
                name = urllib.parse.unquote(m.group(1))
            if not name:                        # (Audiobookshelf sends the file without its name)
                try:
                    name = (books.item(self.uid, iid).get("ebookFile") or {}).get("name") or ""
                except audiobooks.BooksError:
                    pass
            name = os.path.basename(name.replace("\\", "/"))
            ext = os.path.splitext(name)[1].lstrip(".").lower()
            ctype = self.EBOOK_TYPES.get(ext) or next((v for v in self.EBOOK_TYPES.values()
                                                       if (r.headers.get("Content-Type") or "").startswith(v)), "")
            safe = re.sub(r"[^\w .()&,'-]", "_", name)[:150] or "ebook"
            inline = bool(ctype) and not download
            self.send_response(r.status)
            headers = {"Content-Type": ctype or "application/octet-stream", "Accept-Ranges": "bytes",
                       "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff",
                       "Referrer-Policy": "no-referrer",
                       # (only StormAmp's own reader may show it in a frame, audit 2026-11-20)
                       "Content-Security-Policy": "frame-ancestors 'self'", "X-Frame-Options": "SAMEORIGIN",
                       "Content-Disposition": f"{'inline' if inline else 'attachment'}; filename=\"{safe}\"; "
                                              f"filename*=UTF-8''{urllib.parse.quote(name or safe)}"}
            self._pipe(r, headers)

    def _book_stream(self, iid, ino):
        """A book's audio file from Audiobookshelf, as the person listening, Range and all."""
        rng = self.headers.get("Range")
        with books.open_file(self.uid, iid, ino, rng) as r:
            ctype = r.headers.get("Content-Type") or ""
            if not ctype.startswith("audio/"):
                ctype = mimetypes.guess_type("x." + (r.headers.get("X-Ext") or ""))[0] or "audio/mp4"
            self.send_response(r.status)
            headers = {"Content-Type": ctype, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600",
                       **SECURITY_HEADERS}
            self._pipe(r, headers)

    def _check_sync_machine(self, selection=None):
        machine = getattr(self.px, "machine_id", None)
        if selection is not None and not selection.get("machineId"):
            # (a page from before it said which server it was showing: nothing's changed but the page)
            raise ApiError(409, "This page is out of date: reload it, then try again")
        if not machine or machine != getattr(plex, "machine_id", None) or (selection is not None and selection.get("machineId") != machine):
            raise ApiError(409, "The Plex server changed: reopen the playlist and try again")

    def _service_routes(self, svc, p):
        """/api/<service>...: `p` is the rest ("", "/sync", "/lists/<id>" ...)."""
        post = self.command == "POST"
        if svc.key == "ytm" and not self.owner and may(self.uid, "ytm"):
            # Their own YouTube Music: their sign-in, their playlists, their copies (ytm_for).
            # Everything below then works on theirs, since it all goes through `svc`.
            if p in OWNER_YTM:
                raise ApiError(403, "Only the owner sets up the Google client YouTube Music sign-ins go "
                                    "through, and the sign-in window on the StormAmp PC")
            # uploading at all, whichever way they do it (here, or in the app on their own
            # computer), needs the grant for it. Where their YouTube sign-in is kept (/way,
            # /session, /relay/) doesn't: it's what syncing needs, uploads or not - a Google
            # sign-in isn't used any more (YouTube Music refuses one from StormAmp)
            if (p == "/upload" or p.startswith("/client/")) and not may(self.uid, "ytm.upload"):
                raise ApiError(403, "The owner hasn't let you upload songs to YouTube Music")
            svc = ytm_for(self.uid)
        elif svc.key == "tidal" and not self.owner and may(self.uid, "tidal.sync"):
            # Their own Tidal: their sign-in, their playlists, their copies (tidal_for). Setting
            # up the Tidal app everyone signs in through is the owner's
            if p == "/client":
                raise ApiError(403, "Only the owner sets up the Tidal app everyone signs in through")
            svc = tidal_for(self.uid)
        elif svc.key == "spotify" and not self.owner and may(self.uid, "spotify"):
            # Their own Spotify, as their own Tidal - but through a Spotify app of their own if they
            # set one up (the owner's needs the owner to have Premium, and takes only 5 people)
            svc = spotify_for(self.uid)
            if p == "/client" and post:
                cid = str(self._body().get("clientId", "")).strip()
                if cid and not re.fullmatch(r"[0-9a-fA-F]{32}", cid):
                    raise ApiError(400, "That doesn't look like a Spotify client ID")
                svc.set_own_client(cid)
                redirect = f"{self._page_base()}/spotify/callback"
                return self._send(200, svc.status_for(redirect))
        # (the owner's own: their Tidal playlists aren't shown to anyone else. Others allowed to
        # search Tidal get its covers, for the results)
        elif not (svc.key == "tidal" and not post and p == "/img" and may(self.uid, "tidal.search")) and \
                not (svc.key == "ytm" and not post and p == "/img" and may(self.uid, "ytm.search")):
            self._owner_only()
        if svc.key in ("tidal", "spotify"):
            # Tidal (and Spotify) send the browser back to the address it's using now (each one
            # used must be added to the app's redirect URIs; its page shows which)
            redirect = f"{self._page_base()}/{svc.key}/callback"
            if p == "" and not post:
                return self._send(200, svc.status_for(redirect))
            if p == "/client" and post:
                cid = str(self._body().get("clientId", "")).strip()
                if not re.fullmatch(r"[0-9a-fA-F]{32}" if svc.key == "spotify" else r"[A-Za-z0-9_-]{8,100}", cid):
                    raise ApiError(400, f"That doesn't look like a {svc.name} client ID")
                if cid != svc.cfg().get("clientId"):
                    svc.save(clientId=cid, access=None, refresh=None, user=None)  # another app: sign in again
                    people = globals()[svc.people_store]
                    for uid in people.uids():                                   # (everyone: theirs went through the old one)
                        if svc.key == "spotify" and people.record(uid).get("clientId"):
                            continue                                            # (but not their own app's)
                        people.save(uid, access=None, refresh=None, user=None)
                return self._send(200, svc.status_for(redirect))
            if p == "/start" and post:              # (and a cookie: this browser started it, /<key>/callback)
                url, bind = svc.start_bound(redirect)
                return self._send(200, {"url": url}, headers={"Set-Cookie": self._cookie(bind, 900, f"ppe_{svc.key}_bind", "Lax")})
            if p == "/signout" and post:
                svc.save(access=None, refresh=None, user=None)
                return self._send(200, svc.status_for(redirect))
        else:
            if p == "" and not post:
                return self._send(200, svc.status_for())
            if p == "/window/start" and post:
                svc.window_start()
                return self._send(200, svc.status_for())
            if p == "/window/renew" and post:       # (renew the uploads sign-in now: works from anywhere, Edge runs hidden on the PC)
                if not svc.cfg().get("session"):
                    raise ApiError(400, "Sign in for uploads first")
                if svc.window and svc.window.get("state") == "open":
                    raise ApiError(409, "The sign-in window is open on the StormAmp PC: finish there first")
                if not svc.check(force=True, renew=True):
                    raise ApiError(409, "StormAmp is busy with YouTube Music (a sync or a backup): try again once it's done")
                return self._send(202, svc.status_for())
            if p == "/window/signout" and post:
                svc.save(session=None, sessionUser=None, sessionLapsed=None, sessionBrowser=None)
                svc.window = None
                return self._send(200, svc.status_for())
            if p == "/plainhttp" and post:      # (Linux servers: ytm_plain_http)
                self._owner_only()
                if os.name == "nt":
                    raise ApiError(400, "Not needed on Windows: sign in on the StormAmp PC itself, or at the https address")
                auth.save_setting("ytmPlainHttp", self._body().get("on") is True)
                print(f"YouTube Music sign-ins over plain http at home turned {'on' if ytm_plain_http()['on'] else 'off'}", flush=True)
                return self._send(200, svc.status_for())
            if p == "/session" and post:
                # A Google session is as good as the account: never over a connection anyone on
                # the way could read it on. The https address is fine from anywhere; the plain
                # http one only from this PC itself (the owner, at the machine).
                if not (self._https() or self._here() or self._plain_http_ok()):
                    raise ApiError(400, "Open StormAmp at its https address to hand over a YouTube Music "
                                        "sign-in: on the plain http address it would cross your network "
                                        "in the open, and a Google sign-in is worth more than that")
                # A YouTube Music web session signed in in a StormAmp app (Android: a sign-in
                # page of its own, whose cookies it sends here). Uploads need one - Google only
                # takes uploads from a signed-in web session - and it's the same way in for
                # everybody, the owner included. The cookies are kept as every other secret is
                # (DPAPI) and never printed or sent back.
                if not (self.owner or may(self.uid, "ytm.upload")):
                    raise ApiError(403, "The owner hasn't let you upload songs to YouTube Music")
                b = self._body()
                return self._send(200, svc.take_session(b.get("cookie"), b.get("authuser"), b.get("pageid")))
            if p == "/upload" and post:
                added = svc.upload(self._body().get("ratingKeys") or [])
                return self._send(202, {**svc.status_for(), "added": added})
            # ---- which way this person's uploads work, and the app on their own computer
            # (ytmclient/). The grant for uploads is checked above, for anyone but the owner.
            if p == "/way" and post:
                return self._send(200, svc.set_way(str(self._body().get("way", ""))))
            # ---- the app on their own computer making their YouTube Music calls (ytmrelay): it
            # asks for the next one (held open until there is one) and hands back each answer
            if p in ("/relay/next", "/relay/answer"):
                if not svc.own_pc():
                    raise ApiError(409, "You haven't chosen On This Computer for uploads (YouTube Music page, "
                                        "Uploads), so your playlists don't sync through this app")
                if p == "/relay/next" and not post:
                    # (?take=uploads: an app that also collects uploads asked for from a phone)
                    takes = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("take") == ["uploads"]
                    job = svc.relay().next(takes=takes)
                    out = {"job": job}
                    if takes and job is None:
                        out["upload"] = svc.relay().take_upload()
                    return self._send(200, out)
                if p == "/relay/answer" and post:
                    return self._send(200, {"ok": svc.relay().answer(self._body())})
            if p == "/client/pending" and not post:
                return self._send(200, svc.client_pending())
            cf = re.fullmatch(r"/client/file/(\d{1,12})", p)
            if cf and not post:
                # the file for one song, ready to upload. Made here (converted if YouTube Music
                # wouldn't take its format), sent once, and a copy made only for this is deleted
                # straight afterwards: the person's computer isn't where their library lives.
                path, temp, headers = svc.client_file(cf.group(1))
                try:
                    return self._send_file(path, "application/octet-stream",
                                           {"Cache-Control": "private, no-store", **headers})
                finally:
                    if temp:
                        musicservices.remove_upload_copy(path, cf.group(1))
            if p == "/client/done" and post:
                return self._send(200, svc.client_done(self._body()))
            if p == "/client/failed" and post:
                return self._send(200, svc.client_failed(self._body()))
            if p == "/client/ask" and post:
                b = self._body()
                return self._send(200, svc.client_ask(None if b.get("all") else b.get("ratingKeys") or []))
            if p == "/client/want" and post:
                return self._send(200, svc.client_want(self._body()))
            if p == "/client/progress" and post:
                return self._send(200, svc.client_progress(self._body()))
        if p == "/playlists" and post:
            b = self._body()
            ids = [x for x in _ids(b.get("ids")) if x.isdigit()]
            with _plex_lock:
                self._check_sync_machine(b)
                # (brought back from the service, or synced both ways: never copied to it as well)
                back = set(svc.down.plex_copies()) | svc.both.plex_ids()
                for x in set(ids) - {str(i) for i in svc.cfg().get("playlists") or []}:
                    # (newly chosen, and someone else's: only while it's shared with them)
                    gone = direction.paused(svc, x)
                    if gone and not gone["shared"]:
                        raise ApiError(403, f"{gone['from']} doesn't share that playlist with you any more: refresh the page")
                svc.save(playlists=[x for x in dict.fromkeys(ids) if x not in back], nightly=bool(b.get("nightly", True)))
            return self._send(200, {"ok": True})
        # Their playlists on the service, brought back to Plex (downsync.py)
        if p == "/from" and not post:
            return self._send(200, svc.down.status())
        if p == "/refresh":                         # (every playlist it syncs, read now: a pull on its list - started, then
            return self._send(200, svc.refresh_start() if post else svc.refresh_state())   # followed as it goes)
        if p == "/plexgone" and post:               # (a copied Plex playlist deleted in Plex: stop, or bring it back)
            b = self._body()
            return self._send(200, svc.plex_gone(str(b.get("id") or ""), b.get("then")))
        if p == "/from/playlists" and post:
            b = self._body()
            mine = {x["id"]: x for x in svc.lists(force=True)}
            ids = _ids(b.get("ids"))
            if any(i not in mine for i in ids):
                raise ApiError(400, f"That isn't one of your playlists on {svc.name}: refresh the page")
            if any(mine[i].get("copyOf") for i in ids):
                raise ApiError(400, f"That's the {svc.name} copy of a Plex playlist: it's already in Plex")
            if set(ids) & svc.both.svc_ids():
                raise ApiError(400, "That playlist syncs both ways already")
            # (audit 2026-12-11: one ticked again keeps the Plex playlist it went into before; if another service
            # writes that one now - Both Ways with it, made while this was Not Synced - refused: no two writers)
            direction.app = direction.app or musicservices.app
            was = set(svc.down.chosen())
            for i in dict.fromkeys(ids):
                if i not in was:
                    svc.down.forget_others(i)       # (it went into someone else's once: one of their own from now on)
                    direction.refuse_rewriter(svc, i, mine[i].get("name"))
            for i in was - set(ids):
                svc.down.forget_others(i)           # (a paused one turned off, 2026-12-20)
            svc.save(fromService=list(dict.fromkeys(ids)), fromNightly=bool(b.get("nightly", True)))
            return self._send(200, svc.down.status())
        if p == "/from/sync" and post:
            b = self._body()
            asked = _ids(b.get("ids"))
            ids = asked or [str(x) for x in svc.down.chosen()]
            if not ids or any(i not in svc.down.chosen() for i in ids):
                raise ApiError(400, f"Choose the playlists to bring back from {svc.name} first")
            direction.app = direction.app or musicservices.app
            # (audit 2026-12-11: never into a Plex playlist another service writes now. The ones asked for by name:
            # refused here, said at once. Sync All (no ids): the sync itself skips just that one, its error on it,
            # and brings the rest in - downsync._one asks the same, review 2026-12-11)
            for i in asked:
                direction.refuse_into(svc, (svc.down.state["playlists"].get(i) or {}).get("plexId"))
                direction.refuse_rewriter(svc, i)
            svc.connect()  # signed in?
            # (force: Sync Anyway on one held back - with what the page showed, so only that much is let through)
            # (2026-11-21: with no note of what was shown - an older page - nothing is let through: held again)
            held = b.get("held") if isinstance(b.get("held"), dict) else None
            svc.down.sync(ids, force=held if b.get("force") and held else False)
            return self._send(202, svc.down.status())
        fm = re.fullmatch(r"/from/songs/([A-Za-z0-9_-]{1,64})", p)
        if fm and not post:
            return self._send(200, svc.down.songs(fm.group(1)))
        if p == "/from/choose" and post:
            return self._send(200, svc.down.choose(self._body()))
        if p == "/from/waiting" and post:
            return self._send(200, svc.down.wait_for_downloads(str(self._body().get("id") or "")))
        if p in ("/from/download", "/both/download") and post:    # (Download Missing: sync_download)
            b = self._body()
            return self._send(200, sync_download(self.uid, svc, p.split("/")[1], str(b.get("id") or ""), b.get("songs")))
        # Find Missing Songs (findmissing.py): per playlist synced into Plex, for those allowed to download
        if p == "/find" and not post:
            return self._send(200, svc.find.status())
        if p == "/find" and post:                   # {"key": "from:<id>" | "both:<id>", "source": null | "tidal" | ...}
            b = self._body()
            src = b.get("source")
            return self._send(200, svc.find.set(str(b.get("key") or ""), src if isinstance(src, str) else None))
        if p == "/find/now" and post:
            key = str(self._body().get("key") or "")
            if key not in svc.find.settings():
                raise ApiError(400, "Turn Find Missing Songs on for that playlist first")
            svc.find.start([key], "asked")
            return self._send(202, svc.find.status())
        if p == "/find/download" and post:          # (songs found on another service: only ever downloaded when pressed)
            b = self._body()
            r = svc.find.download_found(str(b.get("key") or ""), b.get("songs"))
            return self._send(200, {**r, "find": svc.find.status()})
        # Both Ways (twoway.py): a Plex playlist and one on the service, edited on either side
        if p == "/both" and not post:
            return self._send(200, svc.both.status())
        if p == "/both/link" and post:
            b = self._body()
            pid, sid = b.get("plexId"), b.get("svcId")
            if (pid is not None and not re.fullmatch(r"\d{1,12}", str(pid))) or (sid is not None and not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", str(sid))):
                raise ApiError(400, "Which playlist?")
            svc.connect()  # signed in?
            lid = svc.both.link(plex_id=pid, svc_id=sid)
            try:
                svc.both.sync([lid], why="linked")      # (the first: the two put together)
            except ApiError:
                pass                                    # (another sync is running: the next one does it)
            return self._send(200, {**svc.both.status(), "id": lid})
        if p == "/both/new" and post:                # (a new, empty playlist on both sides)
            lid = svc.both.new(self._body().get("name"))
            return self._send(200, {**svc.both.status(), "id": lid})
        if p == "/both/unlink" and post:
            b = self._body()
            # (then: "copy" or "back" - kept one way, the same pair: twoway.TwoWay.unlink, 2026-11-21)
            # (origin, 2026-11-25: the side it counts as coming from from then on, their choice; none: as it was)
            origin = b.get("origin") if b.get("then") else None
            if b.get("syncFirst") is True:          # (one more sync both ways first, so the two match)
                svc.connect()  # signed in?
                svc.both.switch_after_sync(str(b.get("id") or ""), then=b.get("then") or None, origin=origin)
            else:
                svc.both.unlink(str(b.get("id") or ""), then=b.get("then") or None, origin=origin)
            return self._send(200, svc.both.status())
        # Turning a one-way sync round (direction.py, 2026-11-25): mode "copy" (a Plex playlist copied to the
        # service) or "back" (one of theirs brought back to Plex), id that playlist's
        if p == "/direction/preview" and post:      # (only reads: what would come off and go on)
            b = self._body()
            return self._send(200, svc.direction_preview(str(b.get("mode") or ""), str(b.get("id") or "")))
        if p == "/direction" and post:
            b = self._body()
            self._check_sync_machine(b)             # (Plex playlist ids are one server's)
            if b.get("origin") not in (None, "plex", "service") or not isinstance(b.get("merge", True), bool):
                raise ApiError(400, "Merge first or not, and which side it comes from")
            svc.connect()  # signed in?
            r = svc.direction_turn(str(b.get("mode") or ""), str(b.get("id") or ""), merge=b.get("merge", True),
                                   origin=b.get("origin"))
            return self._send(200, r)
        if p == "/syncall" and post:                 # (Sync Now for all three ways, one after another)
            gen = plex_generation()
            svc.connect()  # signed in?
            svc.sync_all(gen)
            return self._send(202, {"started": True})
        if p == "/both/sync" and post:
            b = self._body()
            ids = _ids(b.get("ids")) or list(svc.both.links)
            if not ids or any(i not in svc.both.links for i in ids):
                raise ApiError(400, "No playlists sync both ways yet")
            svc.connect()
            # (Sync Anyway: with the hold as the page showed it, so only that is let through, 2026-11-21)
            svc.both.sync(ids, force=b["held"] if b.get("force") is True and isinstance(b.get("held"), dict) else False)
            return self._send(202, svc.both.status())
        if p == "/both/wins" and post:               # (which side wins a tie, for one playlist)
            b = self._body()
            return self._send(200, svc.both.set_wins(str(b.get("id") or ""), b.get("wins")))
        if p == "/both/guard" and post:              # (their own deletion guard)
            b = self._body()
            return self._send(200, svc.both.set_guard(b.get("share"), b.get("songs")))
        if p == "/both/nightly" and post:
            svc.save(bothNightly=bool(self._body().get("nightly", True)))
            return self._send(200, svc.both.status())
        bm = re.fullmatch(r"/both/songs/([A-Za-z0-9_-]{1,64})", p)
        if bm and not post:                         # (a link's songs, for its page's list)
            return self._send(200, svc.both.songs(bm.group(1), live=bool(urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).get("live"))))
        if p == "/both/waiting" and post:
            return self._send(200, svc.both.wait_for_downloads(str(self._body().get("id") or "")))
        if p == "/sync" and post:
            gen = plex_generation()     # (before the playlists are read: another server since, and it isn't run)
            body = self._body()
            ids = _ids(body.get("ids"))
            self._check_sync_machine(body if ids else None)
            ids = ids or [str(x) for x in svc.cfg().get("playlists") or []]
            if not ids:
                raise ApiError(400, f"Choose the playlists to keep on {svc.name} first")
            if svc.syncing or svc.backup.running:
                raise ApiError(409, f"A {svc.name} sync is already running")
            svc.connect()  # signed in?
            # (Sync Anyway on a held copy: with the hold as the page showed it, so only that is let through, 2026-11-21)
            held = body.get("held") if body.get("force") is True and isinstance(body.get("held"), dict) else None
            svc.sync(ids, gen, let_through={ids[0]: str(held.get("sig") or "")} if held and len(ids) == 1 else None)
            return self._send(202, {"started": True})
        if p == "/choose" and post:
            return self._send(200, svc.choose(self._body()))
        if p == "/accept" and post:
            return self._send(200, {"accepted": svc.backup.accept_all([str(x) for x in self._body().get("ratingKeys") or []])})
        sm = re.fullmatch(r"/songs/(\d{1,12})", p)
        if sm and not post:
            return self._send(200, svc.songs(sm.group(1), check=bool(urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).get("check"))))
        if p == "/lookup" and post:
            return self._send(200, svc.lookup(self._body(), self.px))
        if p == "/lists" and not post:              # (fresh: read from the service now - a pull to refresh)
            fresh = urllib.parse.parse_qs(urllib.parse.urlparse(getattr(self, "path", "")).query).get("fresh")
            return self._send(200, svc.lists(force=True) if fresh else svc.lists())
        am = re.fullmatch(r"/lists/([A-Za-z0-9_-]{1,64})/add", p)
        if am and post:
            return self._send(200, svc.add(am.group(1), self._body()))
        lm = re.fullmatch(r"/lists/([A-Za-z0-9_-]{1,64})", p)
        if lm and not post:
            d = svc.list(lm.group(1))
            if not self.owner:                      # (the owner's plays, ratings and paths aren't theirs)
                d = {**d, "tracks": [public_track(t, False) for t in d["tracks"]]}
            return self._send(200, d)
        if p == "/img" and not post:
            # the service's covers, passed through: the page may only load images from here
            u = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).get("u", [""])[0]
            data, ctype = service_image(svc, u)
            return self._send(200, data, ctype, headers={"Cache-Control": "private, max-age=604800"})
        raise ApiError(404, "Not found")

    def _link_page(self, kind, key, cover=False):
        # A share link opened: a page that goes straight on to /?<kind>=<key> (linkgo.js), and for chat
        # apps (which don't run it), what it is: title, who by, cover. Only for what someone made a link
        # for (LinkPreviews): anything else is just "StormAmp", so the library can't be read through here.
        info = link_info(kind, key) if link_previews.has(kind, key) and _lib.get("loadedAt") else None
        if cover:
            if not info or not info["thumb"] or not re.fullmatch(r"/library/metadata/\d+/thumb/\d+", info["thumb"]):
                raise ApiError(404, "No cover")
            data, ctype = plex.thumb(info["thumb"], 480)
            return self._send(200, data, ctype, headers={"Cache-Control": "public, max-age=86400"})
        e = lambda x: html.escape(str(x), quote=True)  # noqa: E731
        here = f"{'https' if self._https() else 'http'}://{self.headers.get('Host')}"
        title, desc = (info["title"], info["desc"]) if info else ("StormAmp", "Open it in StormAmp")
        img = f'<meta property="og:image" content="{e(here)}/link/{kind}/{key}/cover">\n' if info and info["thumb"] else ""
        page = (f'<!doctype html>\n<html lang="en"><head><meta charset="utf-8">\n'
                f'<meta name="viewport" content="width=device-width, initial-scale=1">\n'
                f"<title>{e(title)}</title>\n"
                f'<meta property="og:site_name" content="StormAmp">\n<meta property="og:type" content="website">\n'
                f'<meta property="og:title" content="{e(title)}">\n<meta property="og:description" content="{e(desc)}">\n'
                f'<meta property="og:url" content="{e(here)}/link/{kind}/{key}">\n{img}'
                f'<meta name="twitter:card" content="summary">\n<meta name="robots" content="noindex">\n'
                f'<script src="/linkgo.js"></script>\n</head>\n'
                f'<body style="background:#151515;color:#eee;font:16px system-ui,sans-serif;padding:24px">'
                f'<p><a style="color:#e8a317" href="/?{kind}={key}">Open {e(title)} in StormAmp</a></p></body></html>\n')
        return self._send(200, page.encode("utf-8"), "text/html; charset=utf-8")

    def _now_cover(self, key):
        """One Plex cover, for a now-playing picture. Discord fetches the picture itself, from its own
        servers, so the address can't ask anyone to sign in. The key is this server's own signature over
        that one cover (auth.cover_key), handed out to the person playing it and good for a month, so the
        library can't be read through here and the Plex token never leaves the server."""
        thumb = auth.cover_thumb(key)
        if not thumb or not re.fullmatch(r"/library/metadata/\d+/thumb/\d+", thumb):
            raise ApiError(404, "No cover")
        data, ctype = plex.thumb(thumb, 480)
        return self._send(200, data, ctype, headers={"Cache-Control": "public, max-age=86400"})

    def _signin_back(self, key, q):
        """Tidal's or Spotify's sign-in page sent a browser back. Finished at once in the browser
        that started it (its bind cookie); anywhere else, a page saying whose StormAmp sign-in it
        is and what account, to finish or not (musicservices.TidalService.finish)."""
        cls = musicservices.SpotifyService if key == "spotify" else musicservices.TidalService
        if "confirm" in q or "cancel" in q:
            r = cls.confirm((q.get("confirm") or q.get("cancel"))[0], keep="confirm" in q)
        else:
            r = cls.finish_any(q, self._token(f"ppe_{key}_bind"))
        gone = self._cookie("", 0, f"ppe_{key}_bind", "Lax")
        if not isinstance(r, dict):
            return self._send(303, b"", "text/plain", headers={"Location": f"/?{key}=" + urllib.parse.quote(r or "ok"), "Set-Cookie": gone})
        e = lambda x: html.escape(str(x), quote=True)  # noqa: E731
        name = cls.name
        acct = f" as <b>{e(r['user'])}</b>" if r["user"] else ""
        go = f"/{key}/callback?confirm={urllib.parse.quote(r['confirm'])}"
        no = f"/{key}/callback?cancel={urllib.parse.quote(r['confirm'])}"
        btn = "display:inline-block;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600;margin:6px 8px 0 0"
        page = (f'<!doctype html>\n<html lang="en"><head><meta charset="utf-8">\n'
                f'<meta name="viewport" content="width=device-width, initial-scale=1">\n'
                f'<meta name="robots" content="noindex"><title>Finish Signing In to {e(name)}</title></head>\n'
                f'<body style="background:#151515;color:#eee;font:16px system-ui,sans-serif;padding:24px;max-width:560px">'
                f'<h2>Finish signing in to {e(name)}?</h2>'
                f'<p>You signed in to {e(name)}{acct}.</p>'
                f'<p>This sign-in was started in StormAmp by <b>{e(r["starter"])}</b>. Finishing it lets them use '
                f'this {e(name)} account in StormAmp: its playlists, to read and change.</p>'
                f"<p style=\"color:#bbb\">Only finish if that's you, or you meant to. If someone sent you this link, press Cancel.</p>"
                f'<p><a style="{btn};background:#e8a317;color:#111" href="{e(go)}">Finish Signing In</a>'
                f'<a style="{btn};border:1px solid #555;color:#eee" href="{e(no)}">Cancel</a></p></body></html>\n')
        return self._send(200, page.encode("utf-8"), "text/html; charset=utf-8", headers={"Set-Cookie": gone})

    def _api_link_preview(self, p, q, m):
        # Share… opened: this song, album or artist's link may show what it is (LinkPreviews)
        b = self._body()
        kind, key = str(b.get("kind") or ""), str(b.get("key") or "")
        if kind not in ("song", "album", "artist") or not key.isdigit() or not link_place(kind, key):
            raise ApiError(400, "Which song, album or artist?")
        link_previews.add(kind, key)
        return self._send(200, {"ok": True})

    def _static(self, p):
        rel = "index.html" if p in ("", "/") else p.lstrip("/")
        # (no backslashes or colons: \\host\share made realpath reach out to that host over SMB before the
        # check below, and C:/x was a 500, audit 2026-11-17)
        if "\\" in rel or ":" in rel or rel.startswith("/"):
            raise ApiError(404, "Not found")
        full = os.path.realpath(os.path.join(STATIC, rel))
        try:
            inside = os.path.commonpath([full, os.path.realpath(STATIC)]) == os.path.realpath(STATIC)
        except ValueError:      # (e.g. /.../x: Windows gave back a \\?\ path, audit 2026-11-20 - a 404, not a 500)
            inside = False
        if not inside or not os.path.isfile(full):
            raise ApiError(404, "Not found")
        ctype = "application/manifest+json" if full.endswith(".webmanifest") else mimetypes.guess_type(full)[0]
        ctype = (ctype or "application/octet-stream") + ("; charset=utf-8" if full.endswith((".html", ".js", ".css", ".webmanifest")) else "")
        # (2026-11-11: every open of the app fetched all of it again, 1.6 MB, compressed afresh each time. Now each
        # file has an ETag (its time and size), the browser asks "changed?" every time (no-cache: an edit still
        # shows at once), and one that hasn't gets a 304 with nothing after it; its compressed copy is kept)
        st = os.stat(full)
        etag = f'W/"{st.st_mtime_ns:x}-{st.st_size:x}"'
        # (no-store, as before that day: with "no-cache" Cloudflare, in front of the public address, kept the files
        # itself and told browsers to keep them 4 hours ("max-age=14400"), so an edit took hours to show. The app's
        # own kept copy (static/sw.js) does the asking instead, with the ETag: a 304 still saves the download)
        cache = {"Cache-Control": "no-store", "ETag": etag}
        if etag in [t.strip() for t in (self.headers.get("If-None-Match") or "").split(",")]:
            self.send_response(304)
            for k, v in {**SECURITY_HEADERS, **cache}.items():
                self.send_header(k, v)
            self.end_headers()
            return
        gz_ok = ctype.startswith(("application/json", "text/")) and st.st_size >= 2048
        with _static_lock:
            kept = _static_kept.get(full)
        if not kept or kept[0] != etag:
            with open(full, "rb") as f:
                data = f.read()
            kept = (etag, data, gzip.compress(data, compresslevel=6) if gz_ok else None)
            with _static_lock:
                _static_kept[full] = kept
        if kept[2] is not None and "gzip" in (self.headers.get("Accept-Encoding") or "").lower():
            return self._send(200, kept[2], ctype, headers={**cache, "Content-Encoding": "gzip", "Vary": "Accept-Encoding"})
        self._send(200, kept[1], ctype, headers={**cache, **({"Vary": "Accept-Encoding"} if gz_ok else {})})


IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"}   # (not SVG: that's a document)


def service_image(svc, u):
    """One of a music service's covers, fetched by the server. The page is only allowed to load
    images from here (the Content-Security-Policy), and only addresses the service itself uses are
    ever asked for, so a cover's address can't be turned into a way of reaching somewhere else."""
    if not svc.images or not re.fullmatch(svc.images, str(u or "")):
        print(f"{svc.name}: refused an image address: {str(u)[:200]}")
        raise ApiError(400, f"Not a {svc.name} image")
    try:
        with _image_opener(svc.images).open(urllib.request.Request(u, headers={"User-Agent": "StormAmp"}), timeout=20) as r:
            data, ctype = r.read(5_000_000), r.headers.get("Content-Type") or "image/jpeg"
    except (urllib.error.URLError, OSError) as e:
        print(f"{svc.name}: couldn't fetch an image ({getattr(e, 'code', None) or getattr(e, 'reason', e)}): {u[:200]}")
        raise ApiError(502, f"{svc.name} image: {getattr(e, 'reason', e)}")
    if ctype.split(";")[0].strip().lower() not in IMAGE_TYPES:
        raise ApiError(502, f"{svc.name} image: not an image")
    return data, ctype


def image_service(u):
    """Whose cover address this is (tidal, spotify, ytmusic), or None if it's nobody's."""
    return next((s for s in SERVICES.values() if s.images and re.fullmatch(s.images, str(u or ""))), None)


def _image_opener(pattern):
    """Fetches a service's cover, following a redirect only to another of its own image addresses."""
    class Same(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            if not re.fullmatch(pattern, newurl):
                raise urllib.error.HTTPError(newurl, code, "sent on to somewhere else", headers, fp)
            return super().redirect_request(req, fp, code, msg, headers, newurl)
    return urllib.request.build_opener(Same)


_static_kept, _static_lock = {}, threading.Lock()   # (the app's own files as last read: path -> (ETag, bytes, gzipped or None))

# ---------------------------------------------------------------- the API's routes
# (method or None for any, test, Handler method[, True: the owner's only]); the first that fits
# is used, so order matters (e.g. /api/stream/abs-... before /api/stream/<id>; the three
# /api/thumb ones). test: a path, a compiled pattern (the whole path), or f(p, q) -> truthy.
# Before these: /tidal/callback, the static files, OPEN_API (_session_routes), /api/remote/.
API_ROUTES = [
    (None, "/api/services", "_api_services", True),
    (None, "/api/stormlight", "_api_stormlight", True),
    (None, "/api/marquee", "_api_stormlight", True),      # (its old name)
    (None, "/api/status", "_api_status"),
    (None, "/api/server/restart", "_api_server_restart", True),
    (None, "/api/server/update", "_api_server_update", True),
    (None, "/api/move", "_api_move", True),
    ("GET", "/api/move/sizes", "_api_move", True),
    ("GET", "/api/move/check", "_api_move", True),
    ("GET", "/api/library/duplicates", "_api_library_duplicates", True),
    ("POST", "/api/library/reveal", "_api_library_reveal", True),
    ("POST", "/api/library/delete/look", "_api_library_delete", True),
    ("POST", "/api/library/delete", "_api_library_delete", True),
    ("GET", "/api/library/deleted", "_api_library_delete", True),
    ("POST", "/api/library/deleted", "_api_library_delete", True),
    ("POST", "/api/library/refresh", "_api_library_refresh"),
    ("GET", "/api/playlists", "_api_playlists"),
    ("GET", "/api/stormpics", "_api_stormpics"),
    ("POST", "/api/stormpics/upload", "_api_stormpics_upload", True),
    ("POST", "/api/stormpics/replace", "_api_stormpics_upload", True),
    ("POST", "/api/stormpics/edit", "_api_stormpics_edit", True),
    ("POST", "/api/stormpics/order", "_api_stormpics_edit", True),
    ("POST", "/api/stormpics/delete", "_api_stormpics_edit", True),
    ("POST", "/api/stormpics/ai", "_api_stormpics_ai", True),
    ("GET", "/api/stormpics/rtc/hosts", "_api_stormpics_rtc"),
    ("GET", "/api/stormpics/rtc/inbox", "_api_stormpics_rtc"),
    ("POST", "/api/stormpics/rtc/host", "_api_stormpics_rtc"),
    ("POST", "/api/stormpics/rtc/bye", "_api_stormpics_rtc"),
    ("POST", "/api/stormpics/rtc/send", "_api_stormpics_rtc"),
    (None, "/api/aihelper", "_api_aihelper", True),
    ("POST", "/api/aihelper/test", "_api_aihelper", True),
    ("POST", "/api/aihelper/forget", "_api_aihelper", True),
    ("POST", "/api/aihelper/models", "_api_aihelper", True),
    ("POST", "/api/aihelper/check", "_api_aihelper", True),
    ("POST", "/api/aihelper/switch", "_api_aihelper", True),
    ("POST", "/api/aihelper/seen", "_api_aihelper", True),
    (None, "/api/prefs", "_api_prefs"),
    ("GET", "/api/push/config", "_api_push_config"),
    ("POST", "/api/push/register", "_api_push_register"),
    ("POST", "/api/push/forget", "_api_push_forget"),
    ("GET", "/api/push/setup", "_api_push_setup", True),
    ("POST", "/api/push/setup", "_api_push_setup", True),
    ("GET", "/api/notify", "_api_notify"),
    ("GET", re.compile(r"/api/nowart/(\d{1,15})"), "_api_nowart"),
    ("GET", "/api/sessions", "_api_sessions"),
    (None, "/api/owner-pin", "_api_owner_pin", True),
    (None, "/api/my-pin", "_api_my_pin"),
    ("GET", "/api/tvsetup/waiting", "_api_tvsetup_waiting"),
    ("POST", "/api/tvsetup/claim", "_api_tvsetup_claim"),
    ("GET", "/api/tvsetup/status", "_api_tvsetup_status"),
    ("POST", "/api/tvlook/set", "_api_tvlook_set"),
    ("GET", "/api/apikeys", "_api_apikeys"),
    ("POST", "/api/apikeys", "_api_apikeys_new"),
    ("POST", "/api/apikeys/revoke", "_api_apikeys_revoke"),
    ("GET", "/api/apikeys/homeassistant.zip", "_api_apikeys_ha_zip"),
    ("POST", "/api/sessions/end", "_api_sessions_end"),
    ("POST", "/api/watch/session", "_api_watch_session"),
    ("GET", re.compile(r"/api/playlists/(\d+)"), "_api_playlist"),
    ("POST", re.compile(r"/api/playlists/(\d+)/tidal"), "_api_playlist_tidal"),
    ("POST", re.compile(r"/api/playlists/(\d+)/tidal/remove"), "_api_playlist_tidal_remove"),
    ("POST", re.compile(r"/api/playlists/(\d+)/ytm"), "_api_playlist_ytm"),
    ("GET", re.compile(r"/api/playlists/(\d+)/artists"), "_api_playlist_artists"),
    ("POST", "/api/playlists/details", "_api_playlist_details"),
    ("POST", "/api/playlists/delete", "_api_playlist_delete"),
    ("GET", re.compile(r"/api/playlists/delete/([0-9a-f]{12})"), "_api_playlist_delete_job"),
    ("POST", "/api/playlists/having", "_api_playlists_having"),
    ("POST", "/api/queues/forget", "_api_queues_forget"),
    ("POST", "/api/queues", "_api_queues_keep"),
    ("GET", "/api/queues", "_api_queues_list"),
    ("GET", re.compile(r"/api/queues/(q[0-9a-f]{1,20})"), "_api_queues_one"),
    ("GET", "/api/shares", "_api_shares_get"),
    ("GET", "/api/link-place", "_api_link_place"),
    ("POST", "/api/link-preview", "_api_link_preview"),
    ("POST", "/api/radio", "_api_radio"),
    ("GET", "/api/recent", "_api_recent", True),
    ("GET", "/api/recognise", "_api_recognise_get"),
    ("POST", "/api/recognise", "_api_recognise"),
    ("POST", "/api/recognise/on", "_api_recognise_on"),
    ("POST", "/api/recognise/forget", "_api_recognise_forget"),
    ("GET", "/api/foryou", "_api_foryou"),
    ("GET", "/api/foryou/mix", "_api_foryou_mix"),
    ("GET", "/api/foryou/year", "_api_foryou_year"),
    ("POST", "/api/foryou/yeartold", "_api_foryou_yeartold"),
    (None, "/api/foryou/video", "_api_foryou_video"),
    ("GET", "/api/foryou/video/file", "_api_foryou_video_file"),
    ("GET", "/api/genres", "_api_genres", True),
    ("GET", "/api/foryou/auto", "_api_foryou_auto", True),
    ("POST", "/api/foryou/auto", "_api_foryou_auto", True),
    ("GET", "/api/genres/albums", "_api_genres_albums", True),
    ("POST", "/api/genres/remove", "_api_genres_remove", True),
    ("POST", "/api/genres/putback", "_api_genres_putback", True),
    ("GET", "/api/tidal-link", "_api_tidal_link"),
    ("POST", "/api/shares", "_api_shares_set"),
    ("POST", "/api/shares/leave", "_api_shares_leave"),
    (None, "/api/search", "_api_search"),
    ("POST", "/api/duplicates", "_api_duplicates"),
    (None, "/api/folders", "_api_folders", True),
    (None, "/api/musiclibraries", "_api_music_libraries", True),
    (None, "/api/netfolder", "_api_netfolder", True),
    (None, "/api/playlist-backups", "_api_playlist_backups", True),
    ("POST", "/api/playlist-backups/run", "_api_playlist_backups_run", True),
    (None, "/api/backups", "_api_backups"),
    ("POST", "/api/import", "_api_import_"),
    (None, "/api/app/android", "_api_app_android"),
    (None, "/api/app/android.apk", "_api_app_android_apk"),
    (None, "/api/app/watch", "_api_app_watch"),
    (None, "/api/app/watch.apk", "_api_app_watch_apk"),
    ("GET", "/api/tvinstall", "_api_tvinstall", True),
    ("POST", re.compile(r"/api/tvinstall/(find|pair|install|adb|adbpath|adbremove)"), "_api_tvinstall_do", True),
    ("GET", "/api/samsungtv", "_api_samsungtv"),
    ("POST", re.compile(r"/api/samsungtv/(update|check)"), "_api_samsungtv_ask"),
    ("POST", re.compile(r"/api/samsungtv/(find|findstop|tizen|tizenremove|tizenpath|certs|profile|forgetprofile|addtv|edittv|removetv|auto)"),
     "_api_samsungtv_do", True),
    ("GET", "/api/tvapp/launcher", "_api_tvapp_launcher"),
    ("GET", re.compile(r"/api/tvapp/relay/(next)"), "_api_tvapp_relay"),
    ("POST", re.compile(r"/api/tvapp/relay/(state)"), "_api_tvapp_relay"),
    (None, "/api/app/windows", "_api_app_windows"),
    (None, "/api/app/windows.exe", "_api_app_windows_exe"),
    (None, "/api/app/windows-setup.exe", "_api_app_windows_setup"),
    (None, "/api/app/linux", "_api_app_linux"),
    (None, re.compile(r"/api/app/linux/((?:appimage|deb|pacman)-(?:x64|arm64))"), "_api_app_linux_package"),
    (None, "/api/browse/artists", "_api_browse_artists"),
    (None, "/api/browse/search", "_api_browse_search"),
    (None, re.compile(r"/api/browse/(artist|album)/(\d+)"), "_api_browse_one"),
    ("GET", re.compile(r"/api/browse/artist/(\d{1,15})/top"), "_api_browse_top"),
    ("GET", re.compile(r"/api/browse/artist/(\d{1,15})/find"), "_api_browse_within"),
    ("GET", "/api/edit/image", "_api_edit_image", True),
    (None, "/api/edit/providers", "_api_edit_providers", True),
    ("POST", re.compile(r"/api/edit/lookup/(\d+)"), "_api_edit_lookup", True),
    ("POST", re.compile(r"/api/edit/bulk/(\d+)"), "_api_edit_bulk", True),
    (None, re.compile(r"/api/edit/item/(\d+)"), "_api_edit_item", True),
    (None, "/api/streamkey", "_api_streamkey"),
    # lent songs (lent.py): the three plain paths are shorter than any id, so can't be taken for one
    ("POST", "/api/lent/offer", "_api_lent_offer"),
    ("POST", "/api/lent/done", "_api_lent_done"),
    ("GET", "/api/lent/wanted", "_api_lent_wanted"),
    ("GET", LENT_PATH, "_api_lent_get"),
    ("POST", LENT_PATH, "_api_lent_put"),
    ("DELETE", LENT_PATH, "_api_lent_delete"),
    ("GET", "/api/home/secret", "_api_home_secret"),
    (None, lambda p, q: audiobooks.RK.fullmatch(p[len("/api/stream/"):]) if p.startswith("/api/stream/abs-") else None, "_api_book_stream"),
    (None, lambda p, q: p.startswith("/api/track/abs-") and audiobooks.RK.fullmatch(p[len("/api/track/"):]), "_api_book_track"),
    (None, re.compile(r"/api/vizpcm/(\d+)"), "_api_vizpcm"),
    (None, re.compile(r"/api/vizlevels/(\d+)"), "_api_vizlevels"),
    (None, re.compile(r"/api/stream/(\d+)"), "_api_stream"),
    ("GET", "/api/videos/songs", "_api_video_songs"),
    ("GET", "/api/videos/all", "_api_videos_all"),
    (None, re.compile(r"/api/videos/(\d+)"), "_api_videos"),
    ("GET", re.compile(r"/api/video/(\d+)/(\d+)/align/(\d+)"), "_api_video_align"),
    (None, re.compile(r"/api/video/(\d+)/(\d+)/hls/(start\.m3u8|stop|session/[\w/.-]{1,120})"), "_api_video_hls"),
    (None, re.compile(r"/api/video/(\d+)/(\d+)(/thumb)?"), "_api_video"),
    (None, re.compile(r"/api/info/(\d+)"), "_api_info"),
    ("POST", re.compile(r"/api/lyrics/(\d+)/find"), "_api_lyrics_find"),
    (None, re.compile(r"/api/(track|lyrics)/(\d+)"), "_api_track"),
    ("POST", re.compile(r"/api/(scrobble|rate)"), "_api_scrobble_rate"),
    ("POST", "/api/diag", "_api_diag"),
    ("POST", "/api/timeline", "_api_timeline"),
    (None, "/api/tidalmirror", "_api_tidalmirror", True),
    (None, lambda p, q: p == "/api/thumb" and q.get("p"), "_api_thumb_playlist"),
    (None, lambda p, q: p == "/api/thumb" and audiobooks.ALBUM.fullmatch(q.get("a", [""])[0]) and q["a"][0].startswith("abs-"), "_api_thumb_book"),
    (None, "/api/thumb", "_api_thumb"),
    (None, "/api/player", "_api_player"),
    ("POST", "/api/play", "_api_play", True),
    (None, "/api/activity", "_api_activity"),
    ("POST", lambda p, q: p.startswith("/api/drops/"), "_api_drops"),
    (None, "/api/dashboard", "_api_dashboard", True),
    ("GET", "/api/guide", "_api_guide"),
    (None, "/api/dashboard/services", "_api_dashboard_services", True),
    (None, lambda p, q: p == "/api/books" or p.startswith("/api/books/"), "_api_books"),
    ("POST", "/api/people/refresh", "_api_people", True),
    ("POST", "/api/people/apikeys/wipe", "_api_people", True),
    (None, "/api/people", "_api_people", True),
    (None, lambda p, q: p == "/api/follow" or p.startswith("/api/follow/"), "_api_follow"),
    (None, lambda p, q: p == "/api/tidarr" or p.startswith("/api/tidarr/"), "_api_tidarr"),
    (None, lambda p, q: p == "/api/ytmfind" or p.startswith("/api/ytmfind/"), "_api_ytmfind"),
    (None, lambda p, q: p == "/api/ytdl" or p.startswith("/api/ytdl/"), "_api_ytdl"),
    (None, lambda p, q: p == "/api/rip" or p.startswith("/api/rip/"), "_api_rip"),
    (None, lambda p, q: SERVICES.get(p.split("/")[2]) if p.count("/") >= 2 else None, "_api_service"),
    ("POST", "/api/apply", "_api_apply"),
]


class AsleepHandler(Handler):
    """This StormAmp has gone to another computer (transfer.py): it says so, hands the owner their transfer file, and
    wakes if the owner asks. Nothing else runs."""

    def _route(self):
        try:
            p = urllib.parse.urlparse(self.path).path
            self._body_read = None
            self.uid = None
            if not host_ok(self.headers.get("Host"), self._via_proxy()):
                raise ApiError(403, "Bad host")
            if self.command != "GET" and self.headers.get("X-PPE") != "1":
                raise ApiError(403, "Missing X-PPE header")
            owner = auth.user(self._token()) == OWNER or self._here()
            if p == "/api/asleep":
                if self.command == "POST":
                    if not owner:
                        raise ApiError(403, "Only the owner can do that: sign in as them on this device, or use the StormAmp computer itself")
                    if self._body().get("action") != "wake" or _sleeper.s.get("stage") != "asleep":
                        raise ApiError(409, "It can't be woken just now")
                    self._send(200, {"waking": True})
                    return _sleeper.wake()
                return self._send(200, {**_sleeper.status(owner), "started": STARTED})
            if p == "/api/asleep/file":
                f = _sleeper.s.get("file")
                if not owner or not f or not os.path.isfile(f):
                    raise ApiError(404, "Not found")
                with open(f, "rb") as g:
                    self.send_response(200)
                    for k, v in {**SECURITY_HEADERS, "Content-Type": "application/octet-stream", "Cache-Control": "no-store",
                                 "Content-Length": str(os.fstat(g.fileno()).st_size),
                                 "Content-Disposition": f'attachment; filename="{os.path.basename(f)}"'}.items():
                        self.send_header(k, v)
                    self.end_headers()
                    shutil.copyfileobj(g, self.wfile, 1 << 20)
                return
            if p.startswith("/api/"):
                return self._send(503, {"error": "This StormAmp has moved to another computer. Open StormAmp at its new address.", "asleep": True})
            return self._static("/asleep.html" if p in ("/", "/index.html") else p)
        except ApiError as e:
            self._send(e.status, {"error": str(e)})
        except (ConnectionError, TimeoutError):
            self.close_connection = True


_sleeper = None
_restore_tries = {}


def sleep_here():
    """Run asleep: only the page that says so (and first, the transfer file, if it's still to be made)."""
    global _server, _sleeper
    _sleeper = transfer.Sleeper(DATA, VERSION, plex_from_elsewhere, lambda: restart_server("Move StormAmp"), lambda m: print(m, flush=True))
    try:
        _server = Server(("0.0.0.0" if LAN else "127.0.0.1", PORT), AsleepHandler)
    except OSError:
        sys.exit(f"Port {PORT} is in use: StormAmp is probably already running")
    threading.Thread(target=watch_stop_event, daemon=True).start()
    if os.name != "nt":
        import signal
        signal.signal(signal.SIGTERM, lambda *_: os._exit(0))
    threading.Thread(target=_sleeper.begin, daemon=True).start()
    print("StormAmp is asleep on this computer: it has been moved to another (Settings › Move StormAmp)", flush=True)
    try:
        _server.serve_forever()
    except KeyboardInterrupt:
        pass


def _move_settled():
    """The server answers from its data folder: a move of it is done (moving.py)."""
    for _ in range(30):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/find", timeout=5) as r:
                if r.status == 200:
                    moving.settled(HERE, DATA)
                    data_mover.asked(lambda: restart_server("Move StormAmp"), lambda m: print(m, flush=True))
                    return
        except OSError:
            time.sleep(1)


class Server(ThreadingHTTPServer):
    # Windows lets a second program bind a port already in use when SO_REUSEADDR is set
    # (the default here), and the two would then share requests. Refuse instead, so a
    # second copy of the app stops with "already running".
    # (Linux doesn't, and without it a restart fails for a minute after a connection was open: Move StormAmp, 30 Dec 2026)
    allow_reuse_address = os.name != "nt"

    def handle_error(self, request, client_address):
        # (a device hanging up mid-answer, wherever it was caught: 127 tracebacks in two days were all
        # this, burying real errors. 2026-11-11)
        if isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            return
        super().handle_error(request, client_address)


class _Log:
    r"""Console output for --log: timestamped lines in logs\server.log, which starts
    again (keeping one old copy) once it passes LIMIT: at start-up, and while running (checked
    at the start of a line; 2026-11-11: it was 2 MB and only at start-up)."""
    LIMIT = 10_000_000

    def __init__(self, path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        self.path = path
        self.lock = threading.Lock()
        if os.path.exists(path) and os.path.getsize(path) > self.LIMIT:
            os.replace(path, path + ".1")
        self.f = open(path, "a", encoding="utf-8", buffering=1)
        self.size = os.path.getsize(path)
        self.start = True

    def _roll(self):
        try:
            self.f.close()
            os.replace(self.path, self.path + ".1")
        except OSError:
            pass                               # (the old copy held open by something: carry on in this one)
        self.f = open(self.path, "a", encoding="utf-8", buffering=1)
        self.size = os.path.getsize(self.path)

    def write(self, text):
        with self.lock:
            for part in text.splitlines(keepends=True):
                if self.start:
                    if self.size > self.LIMIT:
                        self._roll()
                    part = datetime.now().strftime("%Y-%m-%d %H:%M:%S  ") + part
                self.f.write(part)
                self.size += len(part.encode("utf-8", "replace"))
                self.start = part.endswith("\n")
        return len(text)

    def flush(self):
        self.f.flush()


def wait_for_plex():
    """Connect to the Plex server (retrying while it's down or not set up yet), then read
    the library. Setup may connect first, in which case this just stops."""
    p = plex
    while p is None:
        try:
            p = connect_plex()
        except (PlexError, OSError) as e:
            _plex_state["error"] = str(e)
            print("Waiting to be set up: open the app and choose the Plex server" if needs_setup()
                  else f"Waiting for Plex Media Server ({e})")
            for _ in range(15):
                time.sleep(1)
                if plex is not None:
                    return
    while True:
        try:
            with _plex_lock:
                if plex is not None and plex is not p:
                    return
                adopt_plex(p)
            break
        except Exception as e:      # (something couldn't be written: said, and tried again - never left with no Plex
            traceback.print_exc()   # until a restart, deep review 2026-11-21)
            _plex_state["error"] = f"Couldn't take up the Plex server: {e}"
            time.sleep(15)
    _load_library()


def main():
    global LAN, auth, users, prefs, backup, books, reading, aud, pbk, shares, link_previews
    ap = argparse.ArgumentParser(description="StormAmp server")
    ap.add_argument("--local", action="store_true", help="only this PC (127.0.0.1), not the local network")
    ap.add_argument("--forget-server", action="store_true", help="use the Plex server on this PC again (or set up afresh)")
    ap.add_argument("--log", action="store_true", help=r"no console: write output to logs\server.log")
    ap.add_argument("--public", metavar="HOST", help="public address served by a reverse proxy, or 'off'")
    ap.add_argument("--proxy", metavar="IP", help="the reverse proxy's IP address (with --public)")
    ap.add_argument("--data", metavar="FOLDER", help="where the data is kept (else data-folder.txt beside app.py)")   # (read by _data_dir)
    ap.add_argument("--settings", default=SETTINGS, help=argparse.SUPPRESS)  # alternate settings file (tests)
    a = ap.parse_args()
    if a.log or sys.stderr is None:  # pythonw has no console at all
        sys.stdout = sys.stderr = _Log(LOG)
    for said in _move_said:
        print(said, flush=True)
    auth = Auth(a.settings)
    if transfer.asleep(DATA) and not (a.public or a.forget_server):
        LAN = not a.local
        return sleep_here()
    after_arriving()
    shutil.rmtree(netfold.work, ignore_errors=True)     # (copies ffmpeg was working on when StormAmp last stopped)
    netfold.load()
    users = Users(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "users.json"))
    prefs = Prefs(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "prefs.json"))
    shares = sharesmod.Shares(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "shares.json"))
    link_previews = LinkPreviews(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "link-previews.json"))
    books = audiobooks.Books(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "books.json"), books_url)
    global ytm_people, tidal_people, spotify_people
    ytm_people = ytmpeople.People(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "ytm-people.json"))
    tidal_people = ytmpeople.People(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "tidal-people.json"))
    spotify_people = ytmpeople.People(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "spotify-people.json"))
    global storm_pics, ai_helper
    storm_pics = stormpics.Pics(os.path.dirname(os.path.abspath(a.settings)))
    ai_helper = aihelp.AiHelper(os.path.dirname(os.path.abspath(a.settings)))
    musicservices.forget_google()   # (the old Google client and sign-ins: not used since August 2025)
    reading = readalong.ReadAlong(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "readalong"), books, transcriber_cfg)
    global upd
    upd = updatesmod.Updates(DATA, HERE, VERSION, busy_for_update, lambda: _played_at[0], under_tray_once)
    global push
    push = pushmod.Push(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "push.json"), os.path.join(DATA, "private"),
                        _firebase_key, lambda text: auth.save_setting("firebaseKey", dpapi.protect(text)))
    grant_books_once()
    grant_apikeys_once()
    grants_tidal_once()
    aud = audible.Audible(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "audible.json"), libation_cfg, audible_downloaded)
    global fol
    fol = followsmod.Follows(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "follows.json"),
                             follow_fetch, can=lambda uid: may(uid, "tidal.search"),
                             ytm_fetch=follow_fetch_ytm, can_ytm=lambda uid: may(uid, "ytm.search"),
                             ytm_owned=follow_ytm_owned, ytm_credits=lambda rid: _ytm_find.album(rid)["credits"],
                             tidal_find=lambda q: SERVICES["tidal"].connect().search_all(q)["albums"],
                             ytm_find=lambda q: _ytm_find.search(q)["albums"], ytm=_ytm_find)
    global dsongs
    dsongs = deletedmod.Deleted(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "deleted-songs.json"))
    global pw
    pw = playlistwatch.Watch(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "playlist-watch.json"), pw_people,
                             plex_for, lambda t: playlistbackup.sanitise(t).lower() in playlistbackup.IGNORE, pw_find,
                             server=lambda: getattr(plex, "machine_id", None),     # (the Plex server in use now)
                             mine=dsongs.knows)                                    # (songs the owner deleted here)
    pbk = playlistbackup.Backups(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "playlistbackups.json"),
                                 pbk_cfg, pbk_people, pbk_plex)
    for svc in SERVICES.values():
        svc.backup = tidal.Backup(os.path.join(os.path.dirname(os.path.abspath(a.settings)), svc.state_file),
                                  svc.connect, owner_plex, svc.name)

    if a.public:
        if a.public.lower() == "off":
            auth.save_setting("public", None)
            print("Public address removed; only this PC and the local network can connect.")
            return
        try:
            ipaddress.ip_address(a.proxy or "")
        except ValueError:
            sys.exit("--public needs --proxy with the reverse proxy's IP address")
        auth.save_setting("public", {"host": a.public.strip().lower(), "proxy": a.proxy})
        print(f"Saved: https://{a.public} through the proxy at {a.proxy}. Restart the app to use it.")
        return

    if a.forget_server:
        auth.save_setting("plexServer", None)
        print("Forgot the chosen Plex server. Restart the app: it uses the Plex server on this PC, "
              "or asks to be set up.")
        return
    LAN = not a.local
    if auth.settings.get("password"):  # the old app password: sign-in is with Plex now
        auth.save_setting("password", None)

    try:
        srv = Server(("0.0.0.0" if LAN else "127.0.0.1", PORT), Handler)
        global _server
        _server = srv
    except OSError:
        sys.exit(f"Port {PORT} is in use: the app is probably already running (look for StormAmp in the system tray, "
                 "or the StormAmp Server service).")
    try:
        lent.clean_start()      # (lent songs left by the server that ran before: this one has the port, so it's gone)
    except Exception:
        traceback.print_exc()
    threading.Thread(target=lent.watch, daemon=True).start()
    threading.Thread(target=watch_stop_event, daemon=True).start()
    if os.name != "nt":
        # (Linux: Docker and systemd ask a program to stop with SIGTERM - stop cleanly then, as for the Windows
        # service's stop signal, so what's only in memory is saved. In a thread: never in the server's way.)
        import signal
        signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=clean_stop, args=("asked to stop",)).start())
    threading.Thread(target=_move_settled, daemon=True).start()
    threading.Thread(target=wait_for_plex, daemon=True).start()
    threading.Thread(target=_fy_warm, daemon=True).start()
    threading.Thread(target=services_nightly, daemon=True).start()
    threading.Thread(target=watch_library, daemon=True).start()
    threading.Thread(target=aud.watch, daemon=True).start()
    threading.Thread(target=audible_shelf_watch, daemon=True).start()
    threading.Thread(target=pbk.watch, daemon=True).start()
    threading.Thread(target=pw.watch, daemon=True).start()
    threading.Thread(target=dsongs.watch, daemon=True).start()
    threading.Thread(target=notify_watch, daemon=True).start()
    threading.Thread(target=yv_auto_watch, daemon=True).start()
    threading.Thread(target=ai_helper.watch, daemon=True, name="aihelper-models").start()
    threading.Thread(target=fol.watch, args=(lambda: SERVICES["tidal"].signed_in(),), daemon=True).start()
    global top_kept
    top_kept = topcache.TopCache(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "top-tidal.json"),
                                 top_refresh, top_artists, ready=lambda: SERVICES["tidal"].signed_in())
    threading.Thread(target=top_kept.watch, daemon=True).start()
    global _mover
    _mover = mvmove.Mover(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "mvdl.json"),
                          lambda: mv_locate(), mv_artist_name, mv_refresh, song_info=lambda a, t: mv_song_info(a, t),
                          place=mv_place, also_look=mv_also_look)
    threading.Thread(target=_mover.watch, args=(lambda: plex is not None and bool(tidarr_cfg().get("key")),),
                     daemon=True).start()
    threading.Thread(target=mv_catch_up, daemon=True).start()
    rip_sweep()                             # (audit 18 Dec: what a rip stopped by the last shutdown left in rip-work)
    global _ytdl
    spare = ytdl.Login(os.path.join(DATA, "cache", "ytdl-login"), ytdl_login_load,
                       lambda cookie, at: _ytdl_login_change(at, session=dpapi.protect(cookie)), ytdl_login_trouble,
                       ytmusic.only_needed)
    _ytdl = ytdl.Downloader(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "ytdl.json"), _ytdl_tools,
                            ytdl_settings, ytdl_root, _ytm_find.details, lambda: mvmove.tool("ffmpeg"),
                            lambda u: service_image(SERVICES["ytm"], u)[0], ytdl_refresh, login=spare,
                            log=lambda m: print(m, flush=True))
    _ytdl.start()
    global _ytv
    _ytv = ytvideo.VideoDownloader(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "ytvideo.json"), _ytdl_tools,
                                   ytdl_settings, mv_locate, _mover, lambda: mvmove.tool("ffmpeg"), mv_refresh,
                                   song_title=ytv_song_title, song_titles=ytv_song_titles, login=spare,
                                   # (Docker: Setup's Video Downloads folder, where yt-dlp works; else the data folder's cache)
                                   work=os.path.join(os.environ["STORMAMP_VIDEO_WORK"].strip(), "stormamp-ytvideo")
                                   if (os.environ.get("STORMAMP_VIDEO_WORK") or "").strip() else None,   # (a folder of its own in it: what's left there is cleared at start)
                                   log=lambda m: print(m, flush=True))
    _ytv.start()
    global _atmos
    _atmos = atmosconv.Converter(os.path.join(os.path.dirname(os.path.abspath(a.settings)), "atmos.json"),
                                 atmos_locate, lambda k, f: owner_plex().scan_folder(k, plex_path(f)),
                                 lambda: plex is not None and atmos_on(), log=lambda m: print(m, flush=True), loud=atmos_loud)
    threading.Thread(target=_atmos.watch, daemon=True).start()
    stv.start_auto()            # (the Samsung TV app's automatic updates, when the owner has them on: samsungtv.py)
    print(f"StormAmp{'' if a.log else ' (Ctrl+C to stop)'}\n  this PC:  http://127.0.0.1:{PORT}")
    if LAN:
        for ip in lan_addresses():
            print(f"  network:  http://{ip}:{PORT}")
        print(f"  or        http://{socket.gethostname()}:{PORT}")
        if public():
            print(f"  outside:  https://{public()['host']}  (through {public()['proxy']})")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
