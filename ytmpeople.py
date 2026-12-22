"""Everyone's own YouTube Music sign-in (not only the owner's).

The owner's stays where it was (settings.json "ytmusic"). Everyone else's lives here, one file, each person's tokens
and cookies DPAPI-encrypted as the owner's are:

    uid -> {"user", "since",
            "session": their YouTube Music web session's cookie header (dpapi), which uploads
                       need - Google only takes uploads from a signed-in web session
            "sessionAt": when those cookies were last renewed, "sessionUser": whose they are,
            "playlists", "nightly", "lastRun": their own copies and when they're kept up}

A web session is kept alive by asking for music.youtube.com now and then with its cookies:
Google hands back renewed ones (SIDCC, __Secure-1PSIDCC, __Secure-3PSIDCC), which is the
whole of what the owner's hourly browser-profile renewal changes as well (tools/dev/
ytm_renew_diff.py showed those three and nothing else). So nobody needs a browser on the
StormAmp PC to stay signed in - only to sign in the first time.

Secrets are kept as the owner's are - DPAPI-protected by musicservices before they get here,
so one piece of code reads both. status() is what the page may see: names and times, never a
token or a cookie.
"""
import jsonstore
import json
import os
import threading
import time


def _read(path):
    out = jsonstore.load(path, {})       # (damaged: kept aside, the copy before used, audit 2026-11-20)
    return out if isinstance(out, dict) else {}


def _write(path, data):
    jsonstore.save(path, data, indent=1)


class People:
    """Everyone else's YouTube Music sign-ins (the owner's is in settings.json)."""

    def __init__(self, path):
        self.path = path
        self._lock = threading.Lock()
        self._people = _read(path)
        self._renewing = {}                 # uid -> lock: one renewal at a time

    # ------------------------------------------------------------ reading
    def uids(self):
        with self._lock:
            return sorted(self._people)

    def has(self, uid):
        p = self._people.get(uid) or {}
        return bool(p.get("oauth") or p.get("session"))

    def status(self, uid):
        """What the page may know: names and times, never a token or a cookie."""
        p = self._people.get(uid) or {}
        return {"user": p.get("user") or "", "since": p.get("since") or 0,
                "google": bool(p.get("oauth")),
                "session": bool(p.get("session")), "sessionAt": p.get("sessionAt") or 0,
                "sessionUser": p.get("sessionUser") or "", "sessionLapsed": p.get("sessionLapsed") or 0,
                "nightly": bool(p.get("nightly")), "lastRun": p.get("lastRun") or 0,
                "playlists": list(p.get("playlists") or [])}

    def record(self, uid):
        """Their record as kept, secrets still protected - the same shape the owner's has in
        settings.json, so musicservices reads both the same way."""
        return dict(self._people.get(uid) or {})

    # ------------------------------------------------------------ writing
    def save(self, uid, **changes):
        """Change what's kept for someone. Secrets ("oauth", "session") must already be
        DPAPI-protected by the caller, as the owner's are in settings.json; None forgets one."""
        with self._lock:
            p = dict(self._people.get(uid) or {})
            p.update({k: v for k, v in changes.items() if v is not None})
            for k, v in changes.items():
                if v is None:
                    p.pop(k, None)
            p.setdefault("since", int(time.time()))
            self._people[uid] = p
            _write(self.path, self._people)

    def forget(self, uid):
        """They sign out: everything of theirs goes."""
        with self._lock:
            self._people.pop(uid, None)
            _write(self.path, self._people)

    def renewing(self, uid):
        """A lock, so one renewal of their session runs at a time."""
        with self._lock:
            return self._renewing.setdefault(uid, threading.Lock())
