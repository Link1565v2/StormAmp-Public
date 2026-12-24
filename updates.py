"""The server updating itself from releases (2026-11-13), like Plex's server on Windows: whoever runs StormAmp hosts it,
and new versions come from the project's releases on GitHub.

- A release is a GitHub release (tag v1.2.3; a "pre-release" is a beta) with three files, made by installer\\release.ps1:
    StormAmpServerSetup-1.2.3.exe    the installer (with the phone, watch and Windows apps of that version inside)
    stormamp-release.json            {"version", "installer", "size", "sha256", "notes"}
    stormamp-release.json.sig        its Ed25519 signature (base64), made with the project's private key
  Only a release signed with that key is taken (PUBLIC_KEY below); the installer must then match its size and SHA-256.
- The owner chooses (Settings > Server Updates): Off, Tell Me (only says), Download and Ask (the default: fetched and
  checked, then installed when the owner says), or Automatic (installed as soon as the server's been idle 15 minutes:
  nothing played, transcribed or busy). Stable or Beta; a version can be skipped.
- Installing is the tray app's (StormAmp.exe, tools\\tray): this writes updates\\apply.json in the data folder; the
  tray sees it, stops the server, copies the program folder to updates\\previous, runs the installer silently, starts
  the new version and checks it answers. If it doesn't, the copy is put back. It leaves updates\\result.json. Roll Back
  puts updates\\previous back the same way.
- Check for Updates in the tray menu (2026-11-18) uses that same shared folder the other way round: the tray leaves
  updates\\check-now.json, this checks within a couple of seconds and answers in updates\\check-result.json, which
  the tray reads to say what it found. Updates are still managed in the app (Settings > Server Updates), as Plex
  does it; the tray only asks for the look. Nothing is signed in and no port is opened, so it works for whoever
  hosts the server, not only the person who built it.
- Only a copy installed by the installer updates (it has unins000.exe); a git checkout (development) never looks.

The release address (FEED) is the public repository's releases (Link1565v2/StormAmp-Public, 2026-12-23); STORMAMP_UPDATE_FEED
overrides it (tests: a fake feed on this PC).

Two pathways (2026-11-18):
- Release: a signed GitHub release, for everyone hosting a server. installer\\release.ps1 makes one.
- Development, so the person building StormAmp doesn't publish a release and fetch it back to their own PC:
  installer\\dev-release.ps1 builds a signed release into installer\\dist\\local-feed and points a server on this
  PC at it (updates\\feed.txt in its data folder, a file:// URL). It then shows in Settings > Server Updates and
  installs exactly as a real release does, so the pathway everyone else gets is the one that was tried here.
  installer\\dev-install.ps1 is the short way when none of that is wanted: build, and install it straight away.
  A development build's installer never replaces this copy's own files (the .py, static\\): on that PC they are
  put straight on as they're committed and are newer than any build, so each file has one writer. Such a build
  says keepsServerFiles in its signed list; one that doesn't, and is older than those files, is held back
  (why_stale)."""
import base64
import hashlib
import http.client
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import jsonstore

FEED = "https://api.github.com/repos/Link1565v2/StormAmp-Public/releases"   # (the public repository, 2026-12-23)
PUBLIC_KEY = "UAIe4P0CE0sQY6+/Yv86X87ZzhCmyQaEHBpi3E8HiZE="      # (Ed25519; private\release-signing has the private half)
MODES = ("off", "tell", "ask", "auto")
# (Linux, 23 Dec 2026: a release's installer is a Windows program, so it's never fetched there. A new version is
# told of, with how to get it: status()'s "how".)
IN_DOCKER = os.name != "nt" and os.environ.get("STORMAMP_DOCKER") == "1"
PUBLISHED = os.environ.get("STORMAMP_IMAGE") == "published"     # (a ready-made image; else it was built from the source)
HOW = None if os.name == "nt" else {
    "docker": IN_DOCKER,
    "text": ("Run these in the folder with StormAmp's compose file, on the machine it runs on. Your settings, sign-ins and "
             "playlists are in the data folder, so they stay." if IN_DOCKER else
             "Fetch the new files where StormAmp is, then restart it. Your settings, sign-ins and playlists are in the "
             "data folder, so they stay."),
    "commands": (["docker compose pull", "docker compose up -d"] if PUBLISHED else
                 ["git pull", "docker compose up -d --build"]) if IN_DOCKER else ["git pull"]}
CHANNELS = ("stable", "beta")
ZONE_SLACK = 26 * 3600           # s: the most two clocks' time zones can differ by (see older_build)
IDLE_S = 15 * 60                 # Automatic: nothing played (or busy) for this long
CHECK_EVERY = 6 * 3600
MANIFEST, SIGNATURE = "stormamp-release.json", "stormamp-release.json.sig"
# Developer Mode (2026-11-20; Settings > Server Updates, the owner's, off unless turned on). For whoever is changing
# StormAmp's own code - the project's author, or someone with a fork of it. On: their own files go straight onto
# this server as they're committed (tools\deploy_local.ps1, which only writes to a server with this on), and
# StormAmp's releases are no longer looked for or installed, since an update would replace that work with the
# release's files. Keeping up with new versions is then theirs to do. Off: releases again, as for everyone else,
# and the next one installed replaces this server's files with its own. Kept in updates\prefs.json ("developer"),
# where the deploy script reads it. A server of the developer's own builds (feed.txt) still looks there.
DEV_MODE = ("Developer Mode is on: this server changes with your own work, so StormAmp's releases aren't looked for "
            "or installed (an update would replace your work). Turn it off to update from releases again.")


class UpdateError(Exception):
    pass


def vtuple(v):
    """"v1.2.3" / "1.2.3" -> (1, 2, 3); None if it isn't a plain version."""
    m = re.fullmatch(r"v?(\d{1,6}(?:\.\d{1,6}){0,3})", str(v or "").strip())
    return tuple(int(x) for x in m.group(1).split(".")) if m else None


def verify(data, sig_b64, key_b64=None):
    """Was `data` signed with the project's key (PUBLIC_KEY)? (Ed25519)"""
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
    try:
        Ed25519PublicKey.from_public_bytes(base64.b64decode(key_b64 or PUBLIC_KEY)).verify(base64.b64decode(sig_b64.strip()), data)
        return True
    except (InvalidSignature, ValueError):
        return False


def _read(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def _read_state(path):
    """state.json: damaged, the copy before it (state.json.prev), not quietly the defaults (audit 2026-12-11, item 33)."""
    try:
        s = jsonstore.load(path, {})
    except OSError:
        return {}
    return s if isinstance(s, dict) else {}


def _plain(text):
    """A release's notes as plain text: a string, no control characters but line breaks and tabs (L11)."""
    return re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", "", text if isinstance(text, str) else "")


def _read_prefs(path):
    """prefs.json (the owner's choices, Developer Mode among them: the deploy script and the tray read it too).
    Damaged: the copy before it (prefs.json.prev); none either: None, the damaged one kept beside it as
    prefs.json.damaged-<when> and said in the log - not quietly taken as the defaults (audit 2026-11-27 L10)."""
    def damaged(p, e):
        kept = f"{p}.damaged-{time.strftime('%Y%m%d-%H%M%S')}"
        try:
            os.replace(p, kept)
        except OSError:
            kept = p
        print(f"Updates: {os.path.basename(p)} couldn't be read (damaged: {e}) and there's no copy before it. Kept as "
              f"{os.path.basename(kept)}; Server Updates is on its usual settings until they're chosen again", flush=True)
        return None
    try:
        return jsonstore.load_strict(path, {}, damaged)
    except OSError:
        return {}


def _write(path, obj):
    # (every file through jsonstore: fsync, the copy before kept as .prev, and asked again while Windows has the file
    # open elsewhere - the tray reads apply.json and check-result.json. Only prefs.json was, L10; the same JSON as
    # before. Audit 2026-12-11, item 33. apply.json and result.json are still read without the .prev: one the tray
    # took away on purpose mustn't come back)
    jsonstore.save(path, obj, indent=1)


def _sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


class Updates:
    def __init__(self, data_dir, here, version, busy, played_at, tray):
        """busy(): what's going on, in words ([] = nothing); played_at(): when something last played (epoch);
        tray(): is the server running under the tray app (which does the installing)?"""
        self.dir = os.path.join(data_dir, "updates")
        os.makedirs(self.dir, exist_ok=True)
        self.here, self.version = here, version
        self.busy, self.played_at, self.tray = busy, played_at, tray
        self.feed = self._feed()
        self._feed_at = time.time()
        self.lock = threading.RLock()
        pending = _read(self._p("apply.json"), {})
        self._pending_installer = pending.get("installer") if isinstance(pending, dict) else None
        p = _read_prefs(self._p("prefs.json"))
        prefs_lost = p is None
        p = p if isinstance(p, dict) else {}
        self.prefs = {"mode": p.get("mode") if p.get("mode") in MODES else "ask",
                      "channel": p.get("channel") if p.get("channel") in CHANNELS else "stable",
                      "skip": str(p.get("skip") or "")}
        # (not chosen either way yet: a server that had files put straight onto it before the switch existed
        # is a developer's, and stays one - turning it off is then a choice, not something that happened to it)
        dev = p.get("developer")
        self.prefs["developer"] = dev if isinstance(dev, bool) else self._was_deployed_to()
        s = _read_state(self._p("state.json"))
        self.last_check = float(s.get("lastCheck") or 0)
        self.available = s.get("available") if isinstance(s.get("available"), dict) else None
        if self.available and (vtuple(self.available.get("version")) or ()) <= (vtuple(version) or ()):
            self.available = None                       # (installed since)
        if self.available and self.older_build(self.available):
            self.available = None                       # (a build from before the one that's installed)
        if self.available and not self.available.get("manifest"):
            self.available = None                       # (found before the tray checked the signed list too: looked for again)
        if not self.available:
            self._clear_downloads()                     # (an installer that's been installed, or is no longer wanted)
        self.checking = False
        self.error = ("Server Updates' settings couldn't be read (the file was damaged), so they're back to the usual "
                      "ones: check them here. The damaged file is kept beside it (prefs.json.damaged-…).") if prefs_lost else ""
        self.progress = None                           # [done, total] while downloading
        self.applying = bool(pending)
        self._applied_at = time.time() if pending else 0.0
        r = _read(self._p("result.json"), None)
        if r:
            print(f"Updates: last {'roll back' if r.get('rollback') else 'update'}: "
                  f"{'done' if r.get('ok') else 'failed'} ({r.get('message', '')})", flush=True)
        # (an install that was handed to the tray and didn't take: that version isn't installed by Automatic again -
        # it put the old one back, and would have tried again 15 quiet minutes later, for ever, audit 2026-11-27. Install
        # Now still can: the owner asking. A newer version is offered as ever.)
        t = s.get("tried") if isinstance(s.get("tried"), dict) else None
        self.tried, self.failed = t, str(s.get("failed") or "")
        self._how_tried_went()
        if self.failed and vtuple(self.failed) and (vtuple(self.failed) <= (vtuple(version) or ())):
            self.failed = ""                            # (that one or a later one is installed since)
        if (self.prefs["developer"] and not isinstance(dev, bool)) or t != self.tried or str(s.get("failed") or "") != self.failed:
            self._save()                                # (said in the file too, where the deploy script reads it)
        threading.Thread(target=self._loop, daemon=True, name="updates").start()

    def _how_tried_went(self):
        """(holding the lock, or starting) The install last handed to the tray (`tried`), looked up in the tray's
        result.json: one that didn't take is `failed` from then on. True if that changed anything. Asked at the start
        and again before each Automatic install (review 2026-11-27): the updater starts the old version again and
        only writes result.json once that answers, so at the start the file wasn't there yet - and nothing looked
        again, so Automatic put the same version on every 15 quiet minutes after all."""
        t = self.tried
        r = _read(self._p("result.json"), None)
        # (a failed install that names its version, newer than this one: not again, whether or not `tried` still
        # stands. The new version may have started far enough to clear it - "I'm the one running" - before it failed
        # to answer and the old one was put back, which then knew nothing. Second review, 27 Nov)
        named = str(r.get("tried") or "") if isinstance(r, dict) and not r.get("ok") and not r.get("rollback") else ""
        if named and named != self.failed and vtuple(named) and vtuple(named) > (vtuple(self.version) or ()):
            self.failed = named
            if t and str(t.get("version") or "") == named:
                self.tried = None
            print(f"Updates: {named} didn't install, so Automatic won't try it again (Install Now still can)", flush=True)
            return True
        if not t:
            return False
        try:
            tv, tat = str(t.get("version") or ""), float(t.get("at") or 0)
        except (TypeError, ValueError):
            tv, tat = "", 0.0
        if tv == self.version:
            self.tried = None                           # (it's the one running: it took)
            return True
        try:
            didnt = (isinstance(r, dict) and not r.get("ok") and not r.get("rollback") and float(r.get("at") or 0) >= tat
                     and str(r.get("tried") or tv) == tv)      # (one that names another version isn't about this one)
        except (TypeError, ValueError):
            didnt = False
        if not didnt:
            return False
        self.tried, self.failed = None, tv
        print(f"Updates: {tv} didn't install, so Automatic won't try it again (Install Now still can)", flush=True)
        return True

    def _was_deployed_to(self):
        return any(os.path.isfile(os.path.join(self.here, n)) for n in ("deployed-at.txt", "deployed-from.txt"))

    def set_developer(self, on):
        """Developer Mode on or off (see DEV_MODE). On: a release found before is let go, with its installer. Off:
        releases are looked for again, soon."""
        if not isinstance(on, bool):
            raise UpdateError("On or off")
        with self.lock:
            if on != self.prefs["developer"]:
                self.prefs["developer"] = on
                self.last_check = 0
                self._feed_fresh()
                if on and not self.own_feed:
                    self.available = None
                    self._clear_downloads()
                print(f"Updates: Developer Mode turned {'on' if on else 'off'}", flush=True)
            self._save()
        return self.status()

    def _p(self, name):
        return os.path.join(self.dir, name)

    def _feed(self):
        """Where this server looks for releases. Normally the project's GitHub releases (FEED); a server set
        to a feed of its own uses that instead - updates\\feed.txt in the data folder, one line, a URL.
        That's the development pathway (2026-11-18): installer\\dev-release.ps1 builds a signed release into a
        folder on this PC and writes a file:// feed for it, so a build made here is offered to this server
        without going out to GitHub and back. Nothing is loosened by it: the release list must still be signed
        with the project's key, and the installer must still match the size and SHA-256 that list gives."""
        env = os.environ.get("STORMAMP_UPDATE_FEED")
        if env:
            return env
        try:
            with open(self._p("feed.txt"), encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line and not line.startswith("#"):
                        return line
        except OSError:
            pass
        return FEED

    def _feed_fresh(self):
        """feed.txt is written while the server is running (dev-release.ps1 writes it after building), so it's
        read again rather than only at startup - but not on every ask, since an open page asks for the status
        often and this is a file read."""
        if time.time() - self._feed_at > 5:
            self._feed_at = time.time()
            self.feed = self._feed()
        return self.feed

    @property
    def own_feed(self):
        """Is this server looking somewhere of its own, rather than at the project's releases?"""
        return self.feed != FEED

    def _url_ok(self, url):
        """May a release's file be fetched from here? https only (L11: the release list isn't signed, so an
        address in it could have been anything urllib opens - file:, ftp:, plain http). A feed of this server's
        own (feed.txt, the owner's on this PC: dev-release.ps1's file: one, a test's on 127.0.0.1) may also use
        its own kind of address."""
        scheme = urllib.parse.urlsplit(str(url or "")).scheme.lower()
        if scheme == "https":
            return True
        return self.own_feed and scheme in ("http", "file") and scheme == urllib.parse.urlsplit(self.feed).scheme.lower()

    def _installed_build_at(self):
        """When the build installed here was made: the time on its VERSION and installed-from.txt files, the
        earlier of the two. The build stamps them and the installer keeps their time; the deploy never touches
        them, and Roll Back puts them back with the time they had. 0 if it can't be told."""
        at = []
        for name in ("VERSION", "installed-from.txt"):
            try:
                at.append(os.path.getmtime(os.path.join(self.here, name)))
            except OSError:
                pass
        return min(at) if at else 0.0

    def older_build(self, a):
        """Was this build made before the one installed here? Such a build is never offered, on any server,
        whatever its version number says (2026-11-20: a test build of two days before, numbered 1.0.0.2, was
        offered over that day's own build, which was numbered 1.0.0). Builds are told apart by when they were
        made (signed in the release's list) as well as by number. One that doesn't say when it was built isn't
        held back for it, nor is anything when this copy's own time can't be told."""
        # (ZONE_SLACK: the installer puts those files' times back as the clock time they had where the build was
        # made, so on a PC in another time zone they read up to a day out. A build is only "older" when it's older
        # by more than that could account for: a release made a few hours after the one installed was hidden from
        # anyone west of where it was built, deep review 2026-11-21.)
        built, at = (a or {}).get("built") or 0, self._installed_build_at()
        return bool(built and at and built < at - ZONE_SLACK)

    def _save(self):
        _write(self._p("prefs.json"), self.prefs)
        _write(self._p("state.json"), {"lastCheck": self.last_check, "available": self.available,
                                       "tried": getattr(self, "tried", None), "failed": getattr(self, "failed", "")})

    # ------------------------------------------------------------ what this copy may do
    def why_no_check(self):
        self._feed_fresh()                              # (pointed somewhere else since this started: seen here)
        if os.path.isdir(os.path.join(self.here, ".git")):
            return "This is a development copy (a git checkout): it changes with your commits, not with releases."
        if self.prefs["developer"] and not self.own_feed:
            return DEV_MODE
        if "/OWNER/REPO/" in self.feed:
            return "There's no release address yet: StormAmp hasn't been published."
        return ""

    def why_no_install(self):
        return self.why_no_check() or self._why_not_here() or self.why_stale()

    def _deployed_at(self):
        """The time of the commit whose files were last copied straight onto this copy
        (tools\\deploy_local.ps1 writes deployed-at.txt beside the program files). 0 on a server nobody does
        that to, which is everyone but whoever is building StormAmp."""
        try:
            with open(os.path.join(self.here, "deployed-at.txt"), encoding="ascii") as f:
                return float(f.read().strip())
        except (OSError, ValueError):
            return 0.0

    def why_stale(self, a=None):
        """An installer carries the files of the commit it was built from. On a copy that also has files put
        straight onto it, a build from an earlier commit would take them back - which it did once, quietly, on
        18 Nov 2026. So it isn't installed, and says why.

        Both sides are commit times, not when the build ran or the files were copied: a build takes minutes, and
        a commit landing while it ran is in neither its files nor its finishing time. (A release gives its
        commit's time in the list signed with the project's key, so this can't be fiddled with; one that doesn't
        give it isn't held back.)"""
        a = self.available if a is None else a
        # (only in Developer Mode: with it off the owner has chosen releases, files and all)
        if not self.prefs["developer"]:
            return ""
        # A development build (installer\\dev-release.ps1) doesn't replace the server's own files at all - on
        # this PC they're the deploy's, and its installer only fills in ones that are missing - so it can't
        # take them back however old it is, and isn't held up. It says so in the signed list. This is then
        # only the backstop, for an installer that WOULD replace them: a published release, on the one PC
        # that has newer files than any release.
        if (a or {}).get("keepsServerFiles") is True:
            return ""
        made = (a or {}).get("commitAt") or 0
        at = self._deployed_at()
        if not at:
            return ""
        if not made:
            # (2026-11-21: one that doesn't say which commit it was built from can't be told apart from one that
            # would take those files back - an 18 Nov test build, 1.0.0.1, was offered on this PC in Developer
            # Mode for that reason. Held back rather than given the benefit of the doubt.)
            return ("This version doesn't say which commit it was built from, and its installer replaces the files "
                    "already put straight onto this server: installing it could take them back. On this PC, install "
                    "a development build instead (installer\\dev-release.ps1), which leaves them alone.")
        if made >= at:
            return ""
        return (f"This version is of an older commit than the files already put straight onto this server "
                f"({time.strftime('%d %b %Y %H:%M', time.localtime(at))}), and its installer replaces them: "
                f"installing it would take them back. On this PC, install a development build instead "
                f"(installer\\dev-release.ps1), which leaves them alone.")

    def _why_not_here(self):
        """(what installing or rolling back needs of this copy itself)"""
        if HOW:                     # (first: on Linux a git checkout is how it's installed without Docker)
            return ("StormAmp in Docker is updated by fetching its new image." if IN_DOCKER else
                    "On Linux, StormAmp is updated by fetching its new files.")
        if os.path.isdir(os.path.join(self.here, ".git")):
            return "This is a development copy (a git checkout): it changes with your commits, not with releases."
        if not os.path.isfile(os.path.join(self.here, "unins000.exe")):
            return "This StormAmp wasn't installed with its installer, so it can't update itself: install it with that."
        if not self.tray():
            return "StormAmp isn't running from its tray app (StormAmp.exe), which does the installing: start it from that."
        return ""

    def previous(self):
        """The version Roll Back would put back, or None."""
        p = _read(self._p("previous.json"), None)
        ok = p and os.path.isfile(os.path.join(self.dir, "previous", "app.py"))
        return p.get("version") if ok else None

    def status(self):
        with self.lock:
            a = dict(self.available) if self.available else None
            if a:
                for k in ("url", "manifest", "signature"):
                    a.pop(k, None)
            linux = {"how": HOW, "mode": "off" if self.prefs["mode"] == "off" else "tell"} if HOW else {}
            return {"version": self.version, **self.prefs, **linux, "checking": self.checking, "lastCheck": self.last_check,
                    "error": self.error, "available": a, "progress": self.progress, "applying": self._waiting_for_tray(),
                    "cantCheck": self.why_no_check(), "cantInstall": self.why_no_install(),
                    "previous": self.previous(), "result": _read(self._p("result.json"), None), "failed": self.failed,
                    "feed": self.feed if self.own_feed else ""}   # (set to a feed of its own: said in Settings)

    def set_prefs(self, mode=None, channel=None):
        with self.lock:
            if mode is not None:
                if mode not in MODES:
                    raise UpdateError("Not a choice: " + str(mode))
                self.prefs["mode"] = mode
            if channel is not None:
                if channel not in CHANNELS:
                    raise UpdateError("Not a choice: " + str(channel))
                if channel != self.prefs["channel"]:
                    self.last_check = 0                   # (look again at the other kind)
                    self.available = None
                self.prefs["channel"] = channel
            self._save()
        return self.status()

    def skip(self, version):
        with self.lock:
            self.prefs["skip"] = str(version)
            if self.available and self.available.get("version") == str(version):
                self.available = None
                self._clear_downloads()
            self._save()
        return self.status()

    # ------------------------------------------------------------ looking
    def _get(self, url, limit, accept="application/json"):
        req = urllib.request.Request(url, headers={"User-Agent": f"StormAmp-Server/{self.version}", "Accept": accept})
        with urllib.request.urlopen(req, timeout=30) as r:
            data = r.read(limit + 1)
        if len(data) > limit:
            raise UpdateError("The release server sent more than expected")
        return data

    def check_soon(self):
        """Check now, in the background (Check Now)."""
        if self.why_no_check():
            raise UpdateError(self.why_no_check())
        threading.Thread(target=self.check, daemon=True).start()
        return {"checking": True}

    def check(self):
        with self.lock:
            if self.checking:
                return
            self.checking, self.error = True, ""
        try:
            self._check()
        except (UpdateError, OSError, ValueError, urllib.error.URLError, http.client.HTTPException, KeyError, TypeError, AttributeError) as e:
            self.error = f"Couldn't check for updates: {e}"
            print("Updates: " + self.error, flush=True)
        finally:
            with self.lock:
                self.checking = False
                self.last_check = time.time()
                self._save()

    def _check(self):
        rels = json.loads(self._get(self._feed_fresh(), 4 << 20))
        if not isinstance(rels, list):
            raise UpdateError("The release list isn't one")
        mine, beta = vtuple(self.version) or (0,), self.prefs["channel"] == "beta"
        newer = []
        for r in rels:
            v = vtuple(r.get("tag_name"))
            if not v or r.get("draft") or (r.get("prerelease") and not beta) or v <= mine:
                continue
            newer.append((v, r))
        # (the highest first; one that turns out to have been built before what's installed is passed over for
        # the next, 2026-11-21: it was the only one looked at, so it hid a good update numbered below it)
        wrong = None
        for v, r in sorted(newer, key=lambda x: x[0], reverse=True):
            try:
                taken = self._offer(v, r)
            except UpdateError as e:
                # (a release that can't be taken - unsigned, its files not as listed - doesn't hide a good one
                # below it: logged, and said in Settings only if nothing else can be offered, deep review 2026-11-21)
                print(f"Updates: {e}", flush=True)
                wrong = wrong or e
                continue
            if taken:
                # (fetched out here: a fetch that goes wrong is said, not taken as a reason to offer an older one)
                if self.available and self.prefs["mode"] in ("ask", "auto") and not HOW:
                    self.download()
                return
        if wrong:
            with self.lock:
                self.available = None
                self._clear_downloads()
                self._save()
            raise wrong
        with self.lock:
            self.available = None
            self._clear_downloads()
            self._save()

    def _offer(self, v, r):
        """Take this release as the one on offer, if it may be. False: built before what's installed - look at
        the next one down. (One being skipped ends the looking, as before: True, with nothing on offer.)"""
        ver = ".".join(map(str, v))
        if ver == self.prefs["skip"]:
            with self.lock:
                self.available = None
            return True
        assets = {a.get("name"): a for a in r.get("assets") or [] if isinstance(a, dict)}
        if MANIFEST not in assets or SIGNATURE not in assets:
            raise UpdateError(f"Release {ver} has no {MANIFEST} and signature")
        # (the release list itself isn't signed, only stormamp-release.json is: what it says is taken carefully -
        # its files only from https addresses, audit 2026-11-27 L11)
        if not all(self._url_ok(assets[n].get("browser_download_url")) for n in (MANIFEST, SIGNATURE)):
            raise UpdateError(f"Release {ver}'s files aren't at https addresses: not taken")
        man = self._get(assets[MANIFEST]["browser_download_url"], 64 << 10, "application/octet-stream")
        sig = self._get(assets[SIGNATURE]["browser_download_url"], 4 << 10, "application/octet-stream").decode("ascii", "replace")
        if not verify(man, sig):
            raise UpdateError(f"Release {ver} isn't signed with StormAmp's key: not taken")
        m = json.loads(man)
        inst = assets.get(m.get("installer"))
        if m.get("version") != ver or not inst or inst.get("size") != m.get("size") \
                or not re.fullmatch(r"[0-9a-f]{64}", str(m.get("sha256", ""))):
            raise UpdateError(f"Release {ver}'s files don't agree with its signed list: not taken")
        if not self._url_ok(inst.get("browser_download_url")):
            raise UpdateError(f"Release {ver}'s installer isn't at an https address: not taken")
        # (a beta or not: the signed list's word when it says ("beta"); else the release list's, which can only
        # hold one back from Stable, never offer one there that the signed list calls a beta. L11)
        beta = m["beta"] if isinstance(m.get("beta"), bool) else bool(r.get("prerelease"))
        if beta and self.prefs["channel"] != "beta":
            print(f"Updates: {ver} is a beta (its signed list says so): not offered on Stable", flush=True)
            return False
        # (the commit it was built from and that commit's time: signed with the rest, so why_stale can trust
        # them. Older releases don't give them, and aren't held back for it.)
        num = lambda k: m.get(k) if isinstance(m.get(k), (int, float)) and not isinstance(m.get(k), bool) and m.get(k) > 0 else 0
        if self.older_build({"built": num("built")}):
            print(f"Updates: {ver} was built before what's installed here: not offered", flush=True)
            return False
        # (in Developer Mode, one that would take back the files put straight onto this server isn't offered at
        # all - nor fetched - rather than offered and then refused at Install Now, 2026-11-21)
        if self.why_stale({"commitAt": num("commitAt"), "keepsServerFiles": m.get("keepsServerFiles") is True}):
            print(f"Updates: {ver} would take back the files put straight onto this server: not offered", flush=True)
            return False
        with self.lock:
            same = self.available and self.available.get("version") == ver
            # (the notes: the signed list's only - the release list's own text isn't signed - and as plain text, L11)
            self.available = {"version": ver, "beta": beta, "notes": _plain(m.get("notes"))[:6000],
                              "size": m["size"], "sha256": m["sha256"], "url": inst["browser_download_url"],
                              "published": r.get("published_at") or "", "ready": bool(same and self.available.get("ready")),
                              "built": num("built"), "commitAt": num("commitAt"), "commit": str(m.get("commit") or "")[:40],
                              "keepsServerFiles": m.get("keepsServerFiles") is True,
                              # (the signed list itself, as it came: handed to the tray, which checks it again,
                              # tools\tray\Release.cs - audit 2026-11-27)
                              "manifest": base64.b64encode(man).decode("ascii"), "signature": sig.strip()}
            self._save()
        print(f"Updates: StormAmp {ver} is out (this is {self.version})", flush=True)
        return True

    # ------------------------------------------------------------ fetching
    def _installer_path(self, a):
        return os.path.join(self.dir, f"StormAmpServerSetup-{a['version']}.exe")

    APPLY_WAIT = 300    # s the tray app has to take an install or roll back up, and to be seen doing it

    def _waiting_for_tray(self):
        """(holding the lock) Is an install or roll back still with the tray app? While apply.json is there, yes;
        and for APPLY_WAIT after it was asked, since the tray takes the file as it starts and stops this server
        soon after. Past that with no file, the tray couldn't start it (it says so, and removes the file): asking
        again is allowed, rather than refused until the server's next restart (review 2026-11-21)."""
        if self.applying and not os.path.isfile(self._p("apply.json")) and time.time() - self._applied_at > self.APPLY_WAIT:
            self.applying, self._pending_installer = False, None
        return self.applying

    def _clear_downloads(self, keep=None):
        with self.lock:
            for n in os.listdir(self.dir):
                path = os.path.join(self.dir, n)
                if n.startswith("StormAmpServerSetup-") and path not in (keep, self._pending_installer):
                    try:
                        os.remove(path)
                    except OSError:
                        pass

    def download(self):
        """Fetch the available version's installer and check it (to updates\\StormAmpServerSetup-<v>.exe)."""
        if HOW:
            raise UpdateError(self._why_not_here())
        with self.lock:
            a = dict(self.available) if self.available else None
        if not a:
            raise UpdateError("There's no newer version to fetch")
        path = self._installer_path(a)
        if os.path.isfile(path) and os.path.getsize(path) == a["size"] and _sha256(path) == a["sha256"]:
            with self.lock:
                if self.available and self.available["sha256"] == a["sha256"]:
                    self.available["ready"] = True
                    self._save()
            return path
        if not self._url_ok(a.get("url")):         # (one found before L11, kept in state.json: looked at again here)
            raise UpdateError(f"StormAmp {a.get('version')}'s installer isn't at an https address: not fetched")
        with self.lock:
            if self.progress is not None:
                raise UpdateError("It's being fetched already")
            self.progress = [0, a["size"]]
        try:
            self._clear_downloads()
        except OSError:
            self.progress = None
            raise
        part = path + ".part"
        try:
            req = urllib.request.Request(a["url"], headers={"User-Agent": f"StormAmp-Server/{self.version}", "Accept": "application/octet-stream"})
            h = hashlib.sha256()
            with urllib.request.urlopen(req, timeout=60) as r, open(part, "wb") as f:
                while True:
                    b = r.read(1 << 20)
                    if not b:
                        break
                    f.write(b)
                    h.update(b)
                    self.progress[0] += len(b)
                    if self.progress[0] > a["size"]:
                        raise UpdateError("The installer is bigger than its release says")
            if self.progress[0] != a["size"] or h.hexdigest() != a["sha256"]:
                raise UpdateError("The installer that came isn't the one the release signed: deleted")
            with self.lock:
                if path == self._pending_installer:
                    raise UpdateError("This installer is waiting for the tray")
                os.replace(part, path)
        except BaseException:
            try:
                os.remove(part)
            except OSError:
                pass
            raise
        finally:
            self.progress = None
        with self.lock:
            if self.available and self.available.get("version") == a["version"]:
                self.available["ready"] = True
                self._save()
        print(f"Updates: StormAmp {a['version']} is fetched and checked, ready to install", flush=True)
        return path

    def download_soon(self):
        threading.Thread(target=self._quiet(self.download), daemon=True).start()
        return {"downloading": True}

    def _quiet(self, f):
        def run():
            try:
                f()
            except (UpdateError, OSError, urllib.error.URLError, http.client.HTTPException, KeyError, TypeError, AttributeError) as e:
                self.error = f"Couldn't fetch the update: {e}"
                print("Updates: " + self.error, flush=True)
        return run

    # ------------------------------------------------------------ installing (the tray does it)
    def install(self, who):
        why = self.why_no_install()
        if why:
            raise UpdateError(why)
        with self.lock:
            a = dict(self.available) if self.available else None
            if not a or not a.get("ready"):
                raise UpdateError("The update isn't fetched yet")
            path = self._installer_path(a)
            if not os.path.isfile(path) or _sha256(path) != a["sha256"]:
                self.available["ready"] = False
                self._save()
                raise UpdateError("The fetched installer changed since it was checked: fetch it again")
            if self._waiting_for_tray():
                raise UpdateError("An update is waiting for the tray")
            _write(self._p("apply.json"), {"version": a["version"], "installer": path, "sha256": a["sha256"],
                                           "manifest": a.get("manifest", ""), "signature": a.get("signature", ""),
                                           "from": self.version, "asked": who, "at": time.time()})
            self._pending_installer = path
            self.applying, self._applied_at = True, time.time()
            self.tried = {"version": a["version"], "at": time.time()}   # (how it went: seen at the next start)
            self._save()
        print(f"Updates: installing StormAmp {a['version']} (asked for by {who}): the tray app takes it from here", flush=True)
        return {"installing": a["version"]}

    def roll_back(self, who):
        why = self._why_not_here()
        if why:
            raise UpdateError(why)
        prev = self.previous()
        if not prev:
            raise UpdateError("There's no earlier version kept to go back to")
        with self.lock:
            if self._waiting_for_tray():
                raise UpdateError("An update is waiting for the tray")
            _write(self._p("apply.json"), {"rollback": True, "version": prev, "from": self.version, "asked": who, "at": time.time()})
            self.applying, self._applied_at = True, time.time()
            # (the version gone back from is skipped: else Automatic put it straight back on, audit 2026-11-27.
            # Not skipped any more once a newer one is out, or when Settings unskips it)
            self.prefs["skip"] = self.version
            self._save()
        print(f"Updates: rolling back to StormAmp {prev} (asked for by {who})", flush=True)
        return {"rollingBack": prev}

    def idle(self):
        return not self.busy() and time.time() - (self.played_at() or 0) > IDLE_S

    def auto_now(self):
        """Automatic: install what's on offer now? Fetched, quiet, and not a version that didn't install before."""
        with self.lock:
            if self._how_tried_went():                  # (the tray's answer may have come since this started)
                self._save()
        a = self.available
        return bool(self.prefs["mode"] == "auto" and a and a.get("ready") and a.get("version") != self.failed
                    and not self._waiting_for_tray() and not self.why_no_install() and self.idle())

    def asked_from_tray(self):
        """Check for Updates in the tray menu (2026-11-18). The tray leaves updates\\check-now.json
        in the data folder, as it watches for apply.json there; this answers in check-result.json,
        which the tray reads to say what was found. No sign-in and no open port: it's the folder the
        two of them already share, on the host's own PC, so it works for whoever hosts the server."""
        ask = self._p("check-now.json")
        if not os.path.exists(ask):
            return
        try:
            os.remove(ask)                             # (taken, so a check that fails isn't retried for ever)
        except OSError:
            return
        print("Updates: checking, asked for from the tray", flush=True)
        why = self.why_no_check()
        if not why:
            self.check()
        a = self.available
        _write(self._p("check-result.json"), {
            "at": time.time(), "ok": not why and not self.error,
            "message": why or self.error or (f"StormAmp {a['version']} is ready to install." if a and a.get("ready")
                                             else f"StormAmp {a['version']} is available." if a
                                             else "StormAmp is up to date."),
            "version": self.version, "available": (a or {}).get("version") or "",
        })

    def _loop(self):
        time.sleep(float(os.environ.get("STORMAMP_UPDATE_FIRST_WAIT", "90")))
        slow = 0.0
        while True:
            try:
                self.asked_from_tray()                 # (every couple of seconds: the tray is waiting on it)
                if time.time() - slow >= 60:
                    slow = time.time()
                    mode = self.prefs["mode"]
                    if mode != "off" and not self.why_no_check() and time.time() - self.last_check > CHECK_EVERY:
                        self.check()
                    a = self.available
                    if mode in ("ask", "auto") and a and not a.get("ready") and self.progress is None and not self.error:
                        self._quiet(self.download)()
                    if self.auto_now():
                        self.install("automatic updates")
            except Exception as e:                     # (never the end of the checking: audit 2026-11-17)
                print(f"Updates: {e}", flush=True)
            time.sleep(2)
